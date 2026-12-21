const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');

const REAL_SOCKET_IP = '127.0.0.1';

const getFreePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.on('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

const listen = (server, port) => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(port, '127.0.0.1', () => resolve());
});

const closeServer = (server) => new Promise((resolve) => {
  server.close(() => resolve());
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const spoofedHeaders = (attempt) => ({
  'x-forwarded-for': `203.0.113.${attempt}`,
  'cf-connecting-ip': `198.51.100.${attempt}`,
  'x-real-ip': `192.0.2.${attempt}`,
});

function requestProxy(port, pathname, headers) {
  const body = JSON.stringify({ username: 'nobody', password: 'wrong-password' });
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: REAL_SOCKET_IP,
      port,
      path: pathname,
      method: 'POST',
      agent: false,
      headers: {
        connection: 'close',
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(body),
        ...headers,
      },
    }, (res) => {
      let responseBody = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { responseBody += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body: responseBody }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

async function startBackend() {
  const requests = [];
  let mode = 'login';
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      requests.push({ method: req.method, url: req.url, headers: req.headers, body });
      const forwardedIp = String(req.headers['x-forwarded-for'] || '').trim();

      // Simulate the backend ban middleware: it trusts X-Forwarded-For from the
      // local Express proxy and ignores raw CF-Connecting-IP / X-Real-IP.
      if (mode === 'banned' && forwardedIp === REAL_SOCKET_IP) {
        res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('This IP address is banned. Reason: integration test');
        return;
      }

      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid username or password.' }));
    });
  });
  const port = await getFreePort();
  await listen(server, port);
  return {
    port,
    requests,
    setMode: (nextMode) => { mode = nextMode; },
    close: () => closeServer(server),
  };
}

async function startProxy(backendPort) {
  const port = await getFreePort();
  const script = path.join(__dirname, 'prod-server.js');
  const child = spawn(process.execPath, [script], {
    cwd: __dirname,
    env: {
      ...process.env,
      PROD_PORT: String(port),
      PROD_HOST: REAL_SOCKET_IP,
      USE_HTTPS: 'false',
      BACKEND_URL: `http://${REAL_SOCKET_IP}:${backendPort}`,
      RATE_LIMIT: 'true',
      COMPRESSION: 'false',
      HELMET: 'false',
      TRUST_LOOPBACK_PROXY: 'false',
      NODE_ENV: 'test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let logs = '';
  child.stdout.on('data', (chunk) => { logs += chunk.toString(); });
  child.stderr.on('data', (chunk) => { logs += chunk.toString(); });
  let exited = false;
  let exitInfo = '';
  child.on('exit', (code, signal) => {
    exited = true;
    exitInfo = `code=${code} signal=${signal}`;
  });

  const checkHealth = () => new Promise((resolve) => {
    const req = http.request({
      host: REAL_SOCKET_IP,
      port,
      path: '/health',
      method: 'GET',
      agent: false,
      headers: { connection: 'close' },
    }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode === 200));
    });
    req.on('error', () => resolve(false));
    req.end();
  });

  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (exited) throw new Error(`Proxy exited before ready (${exitInfo}): ${logs}`);
    if (await checkHealth()) {
      return {
        port,
        close: async () => {
          if (child.exitCode !== null || child.signalCode !== null) return;
          await new Promise((resolve) => {
            const killTimer = setTimeout(() => {
              child.kill('SIGKILL');
              resolve();
            }, 2000);
            child.once('exit', () => {
              clearTimeout(killTimer);
              resolve();
            });
            child.kill('SIGTERM');
          });
        },
      };
    }
    await sleep(100);
  }
  child.kill('SIGKILL');
  throw new Error(`Proxy did not become ready: ${logs}`);
}

test('ban checks through the Express proxy use the real socket IP', async (t) => {
  const backend = await startBackend();
  backend.setMode('banned');
  const proxy = await startProxy(backend.port);
  t.after(async () => {
    await proxy.close();
    await backend.close();
  });

  const res = await requestProxy(proxy.port, '/user', spoofedHeaders(1));

  assert.equal(res.status, 403);
  assert.match(res.body, /banned/i);
  assert.equal(backend.requests.length, 1);
  assert.equal(backend.requests[0].headers['x-forwarded-for'], REAL_SOCKET_IP);
  assert.notEqual(backend.requests[0].headers['x-forwarded-for'], '203.0.113.1');
  assert.equal(backend.requests[0].headers['cf-connecting-ip'], undefined);
  assert.equal(backend.requests[0].headers['x-real-ip'], undefined);
});

test('login rate limits through the Express proxy count the real socket IP', async (t) => {
  const backend = await startBackend();
  const proxy = await startProxy(backend.port);
  t.after(async () => {
    await proxy.close();
    await backend.close();
  });

  for (let attempt = 1; attempt <= 10; attempt += 1) {
    const res = await requestProxy(proxy.port, '/user', spoofedHeaders(attempt));
    assert.equal(res.status, 401, `attempt ${attempt} should reach the backend and fail login`);
  }

  const blocked = await requestProxy(proxy.port, '/user', spoofedHeaders(11));
  assert.equal(blocked.status, 429);
  assert.equal(backend.requests.length, 10);
  for (const request of backend.requests) {
    assert.equal(request.headers['x-forwarded-for'], REAL_SOCKET_IP);
    assert.equal(request.headers['cf-connecting-ip'], undefined);
    assert.equal(request.headers['x-real-ip'], undefined);
  }
});
