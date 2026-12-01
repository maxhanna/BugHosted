#!/usr/bin/env node
'use strict';

/**
 * Crash reporting for the BugHosted frontend launcher.
 *
 * The launcher window can disappear with no dump: the build child is killed, the
 * Node process dies on an uncaught error, the console window is closed, or the
 * machine restarts. Nothing is written anywhere, so there is no evidence left.
 *
 * This module makes every one of those leave a .txt file in
 *
 *   <repo root>/Crash Reports/
 *
 * (repo root = the folder that holds maxhanna.client; override with
 * CRASH_REPORTS_DIR). It catches what a process can catch (uncaught exceptions,
 * unhandled rejections, exit codes, console-window signals), keeps a live session
 * log next to the reports, and recovers sessions that died too hard to run any
 * handler (killed process, power loss) the next time the launcher starts.
 *
 * CLI, used by start-server.cmd:
 *   node crash-report.js --source start-server.cmd --reason "..." [--exit-code N]
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_DIR_NAME = 'Crash Reports';
const MAX_LOG_LINES = 400;
const MAX_ENTRY_CHARS = 4000;
const REPORT_TAIL_LINES = 150;
const MAX_SESSION_LOG_BYTES = 512 * 1024;

function sanitize(value) {
  return String(value || 'unknown')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'unknown';
}

function stamp(date) {
  const pad = (n, width = 2) => String(n).padStart(width, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_`
    + `${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}-`
    + `${pad(date.getMilliseconds(), 3)}`;
}

function describeError(err, depth = 0) {
  if (err === null || err === undefined) return '  (no error object)';
  if (depth > 5) return '  (cause chain too deep to print)';
  if (typeof err !== 'object') return `  ${typeof err}: ${String(err)}`;
  const lines = [];
  const name = err.name || 'Error';
  const message = err.message !== undefined ? err.message : String(err);
  lines.push(`  ${name}: ${message}`);
  const stack = typeof err.stack === 'string' ? err.stack : '';
  const body = stack.split('\n').slice(1).join('\n');
  if (body.trim()) lines.push(body);
  const extraKeys = Object.keys(err).filter((key) => !['name', 'message', 'stack', 'cause'].includes(key));
  if (extraKeys.length) {
    const extra = {};
    for (const key of extraKeys) extra[key] = err[key];
    lines.push(`  properties: ${safeJson(extra)}`);
  }
  if (err.cause !== undefined) {
    lines.push('  caused by:');
    lines.push(describeError(err.cause, depth + 1));
  }
  return lines.join('\n');
}

function safeJson(value) {
  try {
    const seen = new WeakSet();
    return JSON.stringify(value, (key, item) => {
      if (typeof item === 'object' && item !== null) {
        if (seen.has(item)) return '[circular]';
        seen.add(item);
      }
      if (typeof item === 'bigint') return `${item}n`;
      if (typeof item === 'function') return `[function ${item.name || 'anonymous'}]`;
      return item;
    });
  } catch (error) {
    return `[unserializable: ${error && error.message ? error.message : error}]`;
  }
}

function tailFile(file, lines) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    const split = text.split(/\r?\n/);
    return split.slice(-lines).join('\n');
  } catch (error) {
    return `(could not read ${file}: ${error && error.message ? error.message : error})`;
  }
}

class CrashReporter {
  constructor(options = {}) {
    this.clientDir = path.resolve(options.clientDir || __dirname);
    this.reportDir = process.env.CRASH_REPORTS_DIR
      ? path.resolve(process.env.CRASH_REPORTS_DIR)
      : path.join(path.dirname(this.clientDir), DEFAULT_DIR_NAME);
    this.sources = new Set();
    this.addSource(options.source);
    this.startedAt = new Date();
    this.logLines = [];
    this.sessionLogPath = null;
    this.markerPath = null;
    this.sessionLogBytes = 0;
    this.reported = false;
    this.started = false;
    this.cleanExit = false;
  }

  addSource(source) {
    if (source) this.sources.add(String(source));
  }

  get sourceLabel() {
    return [...this.sources].join(' + ');
  }

  /** Create the folder, recover dead sessions, then start this session's marker. */
  start() {
    if (this.started) return this;
    this.started = true;
    try {
      fs.mkdirSync(this.reportDir, { recursive: true });
    } catch (error) {
      // Without the folder there is nothing to write to; keep the launcher alive.
      console.error(`[crash-report] could not create ${this.reportDir}:`, error && error.message ? error.message : error);
      return this;
    }
    try {
      this.recoverPreviousSessions();
    } catch (error) {
      console.error('[crash-report] could not read earlier sessions:', error && error.message ? error.message : error);
    }
    this.openSessionLog();
    this.installProcessHandlers();
    return this;
  }

  openSessionLog() {
    const base = `.session-${process.pid}`;
    this.sessionLogPath = path.join(this.reportDir, `${base}.log`);
    this.markerPath = path.join(this.reportDir, `${base}.json`);
    try {
      this.sessionLogBytes = fs.existsSync(this.sessionLogPath) ? fs.statSync(this.sessionLogPath).size : 0;
      fs.writeFileSync(this.sessionLogPath, '', { flag: 'a' });
      fs.writeFileSync(this.markerPath, JSON.stringify({
        pid: process.pid,
        sources: [...this.sources],
        startedAt: this.startedAt.toISOString(),
        cwd: process.cwd(),
        script: process.argv[1] || null,
        node: process.version,
        log: path.basename(this.sessionLogPath),
      }, null, 2), 'utf8');
    } catch (error) {
      this.markerPath = null;
      console.error('[crash-report] could not start the session marker:', error && error.message ? error.message : error);
    }
  }

  endSession() {
    for (const file of [this.markerPath, this.sessionLogPath]) {
      if (!file) continue;
      try { fs.unlinkSync(file); } catch { /* already gone */ }
    }
    this.markerPath = null;
    this.sessionLogPath = null;
  }

  /**
   * Any marker left behind by a process that is no longer running means that
   * session never shut down: window closed, process killed, machine restarted.
   * Turn it into a report with the tail of that session's own log, which is the
   * only record of what it was doing.
   */
  recoverPreviousSessions() {
    let entries = [];
    try {
      entries = fs.readdirSync(this.reportDir);
    } catch {
      return;
    }
    for (const name of entries) {
      if (!name.startsWith('.session-') || !name.endsWith('.json')) continue;
      if (this.markerPath && name === path.basename(this.markerPath)) continue;
      const markerPath = path.join(this.reportDir, name);
      let marker = null;
      try {
        marker = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
      } catch {
        marker = null;
      }
      const pid = marker && Number(marker.pid);
      if (pid && pid !== process.pid && this.isProcessAlive(pid)) continue; // another launcher is running
      const logPath = marker && marker.log ? path.join(this.reportDir, marker.log) : null;
      const tail = logPath ? tailFile(logPath, REPORT_TAIL_LINES) : '(no session log was kept)';
      const startedAt = marker && marker.startedAt ? marker.startedAt : 'unknown start';
      this.writeReport({
        kind: 'previous session ended unexpectedly',
        reason: `The launcher that started at ${startedAt} (pid ${pid || '?'}) stopped without shutting down. `
          + 'The console window was closed, the process was killed, or the machine restarted. '
          + 'The tail of its session log is below.',
        extra: [
          `Previous session marker: ${name}`,
          `Previous session sources: ${marker && Array.isArray(marker.sources) ? marker.sources.join(', ') : 'unknown'}`,
          `Previous session command: ${marker && marker.script ? marker.script : 'unknown'}`,
          `Previous session node: ${marker && marker.node ? marker.node : 'unknown'}`,
        ],
        tail,
      });
      try { fs.unlinkSync(markerPath); } catch { /* best effort */ }
      if (logPath) { try { fs.unlinkSync(logPath); } catch { /* best effort */ } }
    }
  }

  isProcessAlive(pid) {
    try {
      process.kill(pid, 0);
      return true;
    } catch (error) {
      return error && error.code === 'EPERM';
    }
  }

  /** Mirror console output into memory (for reports) and onto disk (for hard kills). */
  log(...parts) {
    let line;
    try {
      line = parts.map((part) => (typeof part === 'string' ? part : safeJson(part))).join(' ');
    } catch {
      line = '(unprintable log line)';
    }
    if (line.length > MAX_ENTRY_CHARS) line = `${line.slice(0, MAX_ENTRY_CHARS)}… [truncated ${line.length - MAX_ENTRY_CHARS} chars]`;
    const stamped = `${new Date().toISOString()} ${line}`;
    this.logLines.push(stamped);
    if (this.logLines.length > MAX_LOG_LINES) this.logLines.splice(0, this.logLines.length - MAX_LOG_LINES);
    this.appendToSessionLog(stamped);
    return line;
  }

  appendToSessionLog(line) {
    if (!this.sessionLogPath) return;
    try {
      if (this.sessionLogBytes > MAX_SESSION_LOG_BYTES) {
        // Keep the most recent half rather than growing without bound.
        const kept = this.logLines.slice(-Math.floor(MAX_LOG_LINES / 2)).join(os.EOL);
        fs.writeFileSync(this.sessionLogPath, `${kept}${os.EOL}`, 'utf8');
        this.sessionLogBytes = Buffer.byteLength(kept, 'utf8');
      }
      fs.appendFileSync(this.sessionLogPath, `${line}${os.EOL}`, 'utf8');
      this.sessionLogBytes += Buffer.byteLength(line, 'utf8') + os.EOL.length;
    } catch {
      // Logging must never take the launcher down.
    }
  }

  installProcessHandlers() {
    process.on('uncaughtException', (error) => {
      this.report('crash', 'Uncaught exception stopped the launcher.', error);
      // Another handler in this process (prod-server.js) decides the exit code.
    });

    process.on('unhandledRejection', (reason) => {
      this.report('crash', 'Unhandled promise rejection.', reason);
    });

    // Closing the console window, Ctrl+Break and taskkill all land here.
    for (const [signal, reason] of [
      ['SIGHUP', 'The console window was closed (SIGHUP).'],
      ['SIGBREAK', 'Ctrl+Break was pressed (SIGBREAK).'],
      ['SIGTERM', 'The process was terminated (SIGTERM).'],
    ]) {
      try {
        process.on(signal, () => {
          this.report('terminated', reason, null, [`Signal: ${signal}`]);
          this.cleanExit = true; // the report above already covers this exit
          process.exit(1);
        });
      } catch {
        // Not every platform supports every signal.
      }
    }

    process.on('exit', (code) => {
      if (this.cleanExit) {
        this.endSession();
        return;
      }
      if (code === 0) {
        this.endSession();
        return;
      }
      this.report('exit', `The launcher exited with code ${code}.`, null, [`Exit code: ${code}`]);
      this.endSession();
    });
  }

  /** Write a report and exit; used for fatal, already-understood failures. */
  fatal(reason, error) {
    this.report('fatal', reason, error);
    this.cleanExit = true;
    process.exit(1);
  }

  /** Reports that may repeat (a live server rejecting several promises). Capped. */
  reportAlways(kind, reason, error, extra) {
    this.repeatReports = (this.repeatReports || 0) + 1;
    if (this.repeatReports > 20) return null;
    return this.writeReport({ kind, reason, error, extra });
  }

  report(kind, reason, error, extra) {
    if (this.reported) return null;
    this.reported = true;
    return this.writeReport({ kind, reason, error, extra });
  }

  writeReport({ kind, reason, error = null, extra = [], tail = null }) {
    const now = new Date();
    const fileName = `crash-${stamp(now)}-${sanitize([...this.sources][0] || 'launcher')}.txt`;
    const filePath = path.join(this.reportDir, fileName);
    const memory = process.memoryUsage();
    const sections = [];

    sections.push('=== BugHosted crash report ===');
    sections.push(`Kind:         ${kind}`);
    sections.push(`Reason:       ${reason}`);
    sections.push(`Source:       ${this.sourceLabel}`);
    sections.push(`Written:      ${now.toISOString()}`);
    sections.push(`Report file:  ${fileName}`);
    sections.push('');
    sections.push('--- process ---');
    sections.push(`PID:          ${process.pid}`);
    sections.push(`Node:         ${process.version} (${process.platform} ${process.arch})`);
    sections.push(`Executable:   ${process.execPath}`);
    sections.push(`Script:       ${process.argv[1] || '(none)'}`);
    sections.push(`Arguments:    ${process.argv.slice(2).join(' ') || '(none)'}`);
    sections.push(`Cwd:          ${process.cwd()}`);
    sections.push(`Launcher dir: ${this.clientDir}`);
    sections.push(`Started:      ${this.startedAt.toISOString()} (uptime ${Math.round(process.uptime())}s)`);
    sections.push(`Memory:       rss ${Math.round(memory.rss / 1048576)} MB, heapUsed ${Math.round(memory.heapUsed / 1048576)} MB`);
    sections.push('');
    sections.push('--- settings ---');
    for (const key of ['NODE_ENV', 'FRONTEND_PORT', 'PROD_PORT', 'PORT', 'USE_HTTPS', 'BACKEND_URL',
      'FRONTEND_BUILD_TIMEOUT_MS', 'SKIP_DEV_SERVER', 'CRASH_REPORTS_DIR']) {
      if (process.env[key] !== undefined) sections.push(`${key}=${process.env[key]}`);
    }
    if (!sections[sections.length - 1].includes('=')) sections.push('(no launcher settings in the environment)');
    if (extra.length) {
      sections.push('');
      sections.push('--- details ---');
      sections.push(...extra);
    }
    sections.push('');
    sections.push('--- error ---');
    sections.push(error ? describeError(error) : '  (none captured)');
    sections.push('');
    sections.push('--- recent output ---');
    const logTail = tail === null
      ? (this.logLines.length ? this.logLines.slice(-REPORT_TAIL_LINES).join('\n') : '(no output was logged)')
      : tail;
    sections.push(logTail);
    sections.push('');
    sections.push('=== end of report ===');

    const text = `${sections.join(os.EOL)}${os.EOL}`;
    try {
      fs.mkdirSync(this.reportDir, { recursive: true });
      fs.writeFileSync(filePath, text, 'utf8');
      console.error(`[crash-report] wrote ${filePath}`);
      return filePath;
    } catch (writeError) {
      console.error(`[crash-report] could not write ${filePath}:`, writeError && writeError.message ? writeError.message : writeError);
      console.error(text);
      return null;
    }
  }
}

/** True when a report was written this recently (the launcher explaining its own exit). */
function hasRecentReport(dir, seconds) {
  try {
    const cutoff = Date.now() - seconds * 1000;
    return fs.readdirSync(dir).some((name) => {
      if (!name.startsWith('crash-') || !name.endsWith('.txt')) return false;
      try { return fs.statSync(path.join(dir, name)).mtimeMs >= cutoff; } catch { return false; }
    });
  } catch {
    return false;
  }
}

let singleton = null;

/**
 * Install once per process; later calls only add a source name (the launcher and
 * prod-server.js share one process). Safe to call from a module that is required
 * in-process or run on its own.
 */
function install(options = {}) {
  if (singleton) {
    singleton.addSource(options.source);
    return singleton;
  }
  singleton = new CrashReporter(options);
  return singleton.start();
}

module.exports = {
  install,
  CrashReporter,
  defaultReportDir(clientDir) {
    return path.join(path.dirname(path.resolve(clientDir || __dirname)), DEFAULT_DIR_NAME);
  },
};

// ---------------------------------------------------------------------------
// CLI: node crash-report.js --source start-server.cmd --reason "..." --exit-code 1
// ---------------------------------------------------------------------------
if (require.main === module) {
  const args = process.argv.slice(2);
  const read = (flag, fallback = null) => {
    const index = args.indexOf(flag);
    return index >= 0 && args[index + 1] !== undefined ? args[index + 1] : fallback;
  };
  const reporter = new CrashReporter({
    source: read('--source', 'start-server.cmd'),
    clientDir: read('--client', __dirname),
  });
  reporter.startedAt = new Date();
  const exitCode = read('--exit-code', null);
  const skipRecent = Number(read('--skip-if-recent', '0')) || 0;
  if (skipRecent > 0 && hasRecentReport(reporter.reportDir, skipRecent)) {
    // The launcher already wrote its own report for this exit; do not duplicate it.
    console.log('[crash-report] a report for this exit already exists in ' + reporter.reportDir + '; not writing another.');
    process.exitCode = 0;
    return;
  }
  const file = reporter.writeReport({
    kind: read('--kind', 'exit'),
    reason: read('--reason', 'The launcher stopped unexpectedly (no reason was given).'),
    extra: [
      `Working directory: ${read('--cwd', process.cwd())}`,
      `Exit code: ${exitCode === null ? 'unknown' : exitCode}`,
      `Launcher folder: ${read('--client', __dirname)}`,
      ...(read('--note') ? [`Note: ${read('--note')}`] : []),
    ],
  });
  process.exitCode = file ? 0 : 1;
}
