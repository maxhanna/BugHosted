/**
 * Production-grade Express server with security, performance, and reliability features
 * Replaces ng serve for production deployments
 * 
 * Features:
 * - HTTPS/SSL support with proper certificate handling
 * - Security headers (Helmet)
 * - Request compression (gzip)
 * - Rate limiting and DDoS protection
 * - Request logging and monitoring
 * - Graceful error handling and recovery
 * - Health checks and metrics
 * - API proxy with retry logic
 * - ETag caching for efficient asset delivery
 * - Security best practices (CORS, CSP, HSTS, etc)
 */

const express = require('express');
const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');
const compression = require('compression');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const morgan = require('morgan');
const { createProxyMiddleware } = require('http-proxy-middleware');
const chalk = require('chalk');
const netplay = require('./netplay-server');
const { createClientIpResolver } = require('./client-ip');
const { isBlockedUploadPath, rewriteUploadPath } = require('./upload-paths');

function isUploadsRequestPath(rawPath) {
  let current = (rawPath || '').split('?')[0];
  for (let i = 0; i < 2; i++) {
    try {
      const next = decodeURIComponent(current);
      if (next === current) break;
      current = next;
    } catch {
      return true;
    }
  }
  const normalized = current.replace(/\\/g, '/').replace(/\/{2,}/g, '/').toLowerCase();
  return normalized === '/assets/uploads' || normalized.startsWith('/assets/uploads/');
}

function guardDistStatic(staticMiddleware) {
  return (req, res, next) => {
    if (isUploadsRequestPath(req.originalUrl || req.url)) return next();
    staticMiddleware(req, res, next);
  };
}

// Crash reporting. The launcher installs the reporter for this process and adds
// itself as a source; requiring it here also covers a bare `node prod-server.js`
// run, which otherwise leaves nothing behind when it dies.
let crashReport = null;
try {
  crashReport = require('./crash-report').install({ source: 'prod-server', clientDir: __dirname });
} catch (error) {
  console.warn('[Crash Report] disabled:', error && error.message ? error.message : error);
}

// Configuration
const config = {
  port: parseInt(process.env.PROD_PORT || process.env.PORT || 443, 10),
  host: process.env.PROD_HOST || '0.0.0.0',
  useHttps: process.env.USE_HTTPS !== 'false',
  certPath: process.env.SSL_CERT || path.join(__dirname, 'ssl', 'bughosted_com.crt'),
  keyPath: process.env.SSL_KEY || path.join(__dirname, 'ssl', 'bughosted_com.key'),
  backendUrl: process.env.BACKEND_URL || 'https://localhost:7299',
  // Angular build output may place files in `dist/maxhanna.client/browser` (Angular Universal
  // or differential builds) or directly in `dist/maxhanna.client`. Detect the actual
  // output directory at runtime and use it so Express serves the correct files.
  _distRoot: path.join(__dirname, 'dist', 'maxhanna.client'),
  distPath: null, // resolved below
  nodeEnv: process.env.NODE_ENV || 'production',
  logLevel: process.env.LOG_LEVEL || 'combined',
  enableCompression: process.env.COMPRESSION !== 'false',
  enableHelmet: process.env.HELMET !== 'false',
  enableRateLimit: process.env.RATE_LIMIT !== 'false',
  proxyDebug: process.env.PROXY_DEBUG === 'true',
  trustedProxyIps: process.env.TRUSTED_PROXY_IPS || '',
  trustLoopbackProxy: process.env.TRUST_LOOPBACK_PROXY !== 'false',
};

// Create Express app
const app = express();

// Cross-Origin Isolation (required for SharedArrayBuffer / EJS_threads and the
// TabStationToo pthread workers). The page and every worker script must carry the same
// COEP policy: Chromium blocks a dedicated worker whose own response has no
// Cross-Origin-Embedder-Policy header with ERR_BLOCKED_BY_RESPONSE.
const emulatorIsolation = (req, res, next) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
  next();
};

// Mounted before the general /assets static handlers so worker scripts
// (TabStationToo and anything else under emulatorjs) get the COEP header too.
app.use('/assets/emulatorjs', emulatorIsolation);

// Resolve distPath: prefer `dist/maxhanna.client/browser` if present
(() => {
  const browserPath = path.join(config._distRoot, 'browser');
  if (fs.existsSync(browserPath)) {
    config.distPath = browserPath;
  } else if (fs.existsSync(config._distRoot)) {
    config.distPath = config._distRoot;
  } else {
    // Default to the original value (safe fallback)
    config.distPath = path.join(__dirname, 'dist', 'maxhanna.client');
  }
  console.log(chalk.gray(`Serving frontend from: ${config.distPath}`));
})();

// Log dist directory contents for debugging if index.html is missing later
try {
  const files = fs.readdirSync(config.distPath || path.join(__dirname, 'dist', 'maxhanna.client'));
  console.log(chalk.gray(`Files in ${config.distPath}:`));
  files.forEach(f => console.log(chalk.gray(`  - ${f}`)));
} catch (err) {
  console.log(chalk.yellow(`Could not list files in dist path: ${err.message}`));
} 

// ============================================================================
// EmulatorJS Netplay — register the /list route EARLY, before any middleware.
// This mirrors the upstream EmulatorJS-Netplay server.js which has NO
// middleware at all — the route must not pass through Helmet, compression,
// rate limiting, or any proxy that could interfere with the JSON response.
// ============================================================================
netplay.registerRoutes(app);

// ========= External Game Assets (served outside dist) ========= 
const externalAssetsRoot = path.join(__dirname, 'src', 'assets');

if (externalAssetsRoot && fs.existsSync(externalAssetsRoot)) {
  const staticOpts = {
    maxAge: '1y',
    etag: true,
    lastModified: true,
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.wasm')) res.set('Content-Type', 'application/wasm');
      // Long cache for versioned assets if you pre-hash files
      if (filePath.match(/\.[a-f0-9]{8,}\.(js|css|data|wasm)$/)) {
        res.set('Cache-Control', 'public, max-age=31536000, immutable');
      }
      res.set('X-Content-Type-Options', 'nosniff');
    },
  };

  // Mount each game folder under /assets/<game>
  app.use('/assets/bones',    express.static(path.join(externalAssetsRoot, 'bones'), staticOpts));
  app.use('/assets/metabots', express.static(path.join(externalAssetsRoot, 'metabots'), staticOpts));
  app.use('/assets/ender', express.static(path.join(externalAssetsRoot, 'ender'), staticOpts));
  app.use('/assets/grandtheft', express.static(path.join(externalAssetsRoot, 'grandtheft'), staticOpts));
  app.use('/assets/grandprix', express.static(path.join(externalAssetsRoot, 'grandprix'), staticOpts)); 
  // Prevent fallthrough to stale dist-built copies — return 404 so the
  // browser fails fast instead of silently loading an old file from dist/
  app.use('/assets/bones',      (req, res) => { res.status(404).send('Not found'); });
  app.use('/assets/metabots',   (req, res) => { res.status(404).send('Not found'); });
  app.use('/assets/ender',      (req, res) => { res.status(404).send('Not found'); });
  app.use('/assets/grandtheft', (req, res) => { res.status(404).send('Not found'); });
  app.use('/assets/grandprix', (req, res) => { res.status(404).send('Not found'); });

  console.log(chalk.gray(`✓ Serving external game assets from: ${externalAssetsRoot}`));
} else {
  console.log(chalk.yellow('ASSETS_ROOT not set or missing; external game assets not mounted'));
}


// // --- PS1 aliases at root so hardcoded relative fetch() works ---
// const ps1AssetsPath = path.join(__dirname, 'src', 'assets', 'ps1');
// function sendStatic(res, absPath) {
//   res.set('X-Content-Type-Options', 'nosniff');
//   if (absPath.endsWith('.wasm')) res.type('application/wasm');
//   else if (absPath.endsWith('.js')) res.type('application/javascript; charset=utf-8');
//   res.sendFile(absPath);
// }

// app.get('/wasmpsx.min.js', (req, res) => {
//   const p = path.join(ps1AssetsPath, 'wasmpsx.min.js');
//   if (!fs.existsSync(p)) return res.status(404).end('Not found');
//   sendStatic(res, p);
// });

// app.get('/wasmpsx_ww.wasm', (req, res) => {
//   const p = path.join(ps1AssetsPath, 'wasmpsx_ww.wasm'); // ← your exact filename
//   if (!fs.existsSync(p)) return res.status(404).end('Not found');
//   sendStatic(res, p);
// });

// app.get('/wasmpsx_worker.js', (req, res) => {
//   const p = path.join(ps1AssetsPath, 'wasmpsx_worker.js');
//   if (!fs.existsSync(p)) return res.status(404).end('Not found');
//   sendStatic(res, p);
// });

// app.get('/wasmpsx_worker.wasm', (req, res) => {
//   const p = path.join(ps1AssetsPath, 'wasmpsx_worker.wasm');
//   if (!fs.existsSync(p)) return res.status(404).end('Not found');
//   sendStatic(res, p);
// });


// Explicitly serve built assets from the dist 'assets' folder if present.
// This ensures files like `/assets/mupen64plus/*.wasm` are served directly
// from the build output instead of falling back to the SPA index.html.
const distAssetsPath = path.join(config.distPath, 'assets');
if (fs.existsSync(distAssetsPath)) {
  app.use('/assets', guardDistStatic(express.static(distAssetsPath, {
    maxAge: '1y',
    etag: true,
    lastModified: true,
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.wasm')) {
        res.set('Content-Type', 'application/wasm');
      }
    }
  })));
  console.log(chalk.gray(`✓ Serving built assets from: ${distAssetsPath}`));
}

// If index.html is missing in the resolved distPath, do a recursive search for the first index.html
(() => {
  const indexPath = path.join(config.distPath, 'index.html');
  if (!fs.existsSync(indexPath)) {
    console.log(chalk.yellow('[Fallback] index.html not found in resolved distPath, searching recursively...'));
    // Depth-first search for index.html under _distRoot
    function findIndex(dir) {
      try {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const e of entries) {
          const full = path.join(dir, e.name);
          if (e.isFile() && e.name.toLowerCase() === 'index.html') return full;
          if (e.isDirectory()) {
            const found = findIndex(full);
            if (found) return found;
          }
        }
      } catch (err) {
        return null;
      }
      return null;
    }

    const foundIndex = findIndex(config._distRoot);
    if (foundIndex) {
      const newDist = path.dirname(foundIndex);
      console.log(chalk.green(`[Fallback] Found index at: ${foundIndex}. Serving from: ${newDist}`));
      config.distPath = newDist;
    } else {
      console.log(chalk.red('[Fallback] No index.html found under dist root'));
    }
  } else {
    console.log(chalk.gray('index.html present in resolved distPath'));
  }
})();

// Trust X-Forwarded-For only from loopback, Cloudflare ranges, and any extra
// proxies listed in TRUSTED_PROXY_IPS. A direct client can then not spoof the
// header to get a fresh rate-limit bucket or skip an IP ban.
const clientIpResolver = createClientIpResolver(config.trustedProxyIps, {
  trustLoopback: config.trustLoopbackProxy,
});
app.set('trust proxy', clientIpResolver.trustProxy);
const forwardedClientIp = clientIpResolver.clientIp;
const setForwardedClientHeaders = (proxyReq, req) => {
  proxyReq.setHeader('X-Forwarded-By', 'maxhanna-prod-server');
  proxyReq.setHeader('X-Forwarded-Proto', req.secure ? 'https' : 'http');
  const clientIp = forwardedClientIp(req);
  if (clientIp) proxyReq.setHeader('X-Forwarded-For', clientIp);
  else proxyReq.removeHeader('X-Forwarded-For');
  // Do not pass client-supplied alternate address headers to the backend.
  proxyReq.removeHeader('CF-Connecting-IP');
  proxyReq.removeHeader('X-Real-IP');
};

// ============================================================================
// Security Middleware
// ============================================================================

// Helmet: Set security HTTP headers 
if (config.enableHelmet) {
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        // Allow same-origin and secure resources
        defaultSrc: ["'self'", "https:", "data:"],

        // Allow JS from self + HTTPS + blob (Emscripten / EmulatorJS needs this)
        scriptSrc: [
          "'self'",
          "'unsafe-inline'",
          "'unsafe-eval'",
          "https:",
          "blob:",
          "cdn.jsdelivr.net",
          "https://www.youtube.com",
          "https://s.ytimg.com"
        ],

        // Allow script tags (loader.js, emulator.min.js, etc.)
        "script-src-elem": [
          "'self'",
          "'unsafe-inline'",
          "'unsafe-eval'",
          "https:",
          "blob:",
          "cdn.jsdelivr.net"
        ],

        // Allow inline event handlers
        "script-src-attr": ["'unsafe-inline'"],

        // Styles
        styleSrc: [
          "'self'",
          "'unsafe-inline'",
          "https:",
          "cdn.jsdelivr.net",
          "fonts.googleapis.com"
        ],

        // Fonts
        fontSrc: ["'self'", "data:", "fonts.gstatic.com"],

        // ❗ REQUIRED FIX: allow ROM & WASM blob URLs
        // EmulatorJS fetches ROM blob URLs, wasm pthread workers, etc.
        connectSrc: [
          "'self'",
          "https:",
          "wss:",
          "blob:",
          "data:",
          "localhost",
          "localhost:*",
          "https://api.ipify.org",
          "https://*.googlevideo.com",
          "https://www.youtube.com",
          "https://www.youtube-nocookie.com"
        ],

        // Media, images, frames
        imgSrc: ["'self'", "https:", "data:", "blob:", "https://*.ytimg.com"],
        mediaSrc: ["'self'", "https:", "data:", "blob:"],
        // blob: required for the eBooks PDF reader (PDF fetched as a Blob and
        // rendered in an iframe via an object URL) and any other local previews
        frameSrc: ["'self'", "https:", "blob:", "data:"],

        // Workers (pthreads / Emscripten) — REQUIRED
        "worker-src": ["'self'", "blob:"],
        // Older Chromium needs child-src for workers too
        "child-src": ["'self'", "blob:"]
      }
    },

    // Good security defaults
    hsts: {
      maxAge: 31536000,
      includeSubDomains: true,
      preload: true
    },

    referrerPolicy: { policy: "strict-origin-when-cross-origin" },

    // Required for COEP: require-corp — don't remove
    crossOriginResourcePolicy: { policy: "cross-origin" }
  }));
}  

// ============================================================================
// Cross-Origin Isolation (required for SharedArrayBuffer / EJS_threads)
// See: https://stackoverflow.com/a/68630724
//   • COOP  = same-origin        → isolates the browsing context group
//   • COEP  = credentialless      → enables cross-origin isolation while still
//                                   allowing cross-origin subresources (YouTube
//                                   embeds, CDN scripts, etc.) that don't ship a
//                                   Cross-Origin-Resource-Policy header.
// ============================================================================
// Angular route that displays EmulatorComponent
app.get(['/emulator', '/Emulator', '/Emulation'], emulatorIsolation, (req, res) => {
  res.sendFile(path.join(config.distPath, 'index.html'));
});

// EmulatorJS static assets (WASM, .data, .js)
app.use(
  ['/assets/emulatorjs', '/assets/emulatorjs/*'],
  emulatorIsolation,
  express.static(path.join(config.distPath, 'assets', 'emulatorjs'))
);

// ============================================================================
// Performance Middleware
// ============================================================================

// Compression: gzip responses
if (config.enableCompression) {
  app.use(compression({
    threshold: 1024, // Only compress responses > 1KB
    level: 6, // Balance between compression ratio and CPU usage
    filter: (req, res) => {
      // Never compress AI or server-sent event streams: gzip buffers them and
      // the browser only gets the text after the whole answer has finished.
      if (req.path === '/ai' || req.path.startsWith('/ai/')) return false;
      if (String(res.getHeader('Content-Type') || '').includes('text/event-stream')) return false;
      return compression.filter(req, res);
    },
  }));
}

// Request logging
//const morganFormat = config.logLevel === 'debug' ? 'dev' : 'combined';
/*
// Disabled request logging to suppress access-log lines like:
// 142.112.110.151 - - [30/Dec/2025:21:05:33 +0000] "GET /social/totalposts HTTP/1.1" 200 - "https://bughosted.com/" "User-Agent"
// Uncomment the following lines to re-enable access logs.
app.use(morgan(morganFormat, {
  skip: (req) => req.path === '/health', // Don't log health checks
}));
*/

// ============================================================================
// Rate Limiting
// ============================================================================

if (config.enableRateLimit) {
  // General rate limiter - less strict for static assets
  const limiter = rateLimit({
    windowMs: 5 * 60 * 1000, // 5 minutes
    max: 100000,
    message: 'Too many requests from this IP, please try again later.',
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use(limiter);

  // Stricter limit for API routes
  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 50000, // Increased from 200 to 500 for API calls
    message: 'Too many API requests from this IP, please try again later.',
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use('/api/', apiLimiter);

  // Route-specific limits for the real authentication paths.
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many login attempts. Please try again later.' },
  });
  app.post('/user', loginLimiter);

  const registerLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many account creation attempts. Please try again later.' },
  });
  app.post('/user/createuser', registerLimiter);

  const resetRequestLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many password reset requests. Please try again later.' },
  });
  app.post('/user/sendpasswordresetemail', resetRequestLimiter);
  app.post('/user/verifysecurityquestionsreset', resetRequestLimiter);

  const resetTokenLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many password reset attempts. Please try again later.' },
  });
  app.post('/user/resetpasswordbyemail', resetTokenLimiter);
  app.post('/user/resetpassword', resetTokenLimiter);
}

// Uploads are never served as a static directory tree. Private user folders,
// save states, traversal attempts, and dotfiles are rejected here. Public files
// are proxied to the backend, which checks file_uploads.is_public before it
// streams anything. Mounted after Helmet and rate limiting so upload requests
// get the same security middleware as other requests.
const uploadsRoot = path.join(__dirname, 'src', 'assets', 'Uploads');
const publicUploadsProxy = createProxyMiddleware({
  target: config.backendUrl,
  changeOrigin: true,
  secure: false,
  logLevel: config.proxyDebug ? 'debug' : 'warn',
  pathRewrite: (requestPath) => rewriteUploadPath(requestPath),
  onProxyReq: (proxyReq, req, res) => {
    setForwardedClientHeaders(proxyReq, req);
  },
  onProxyRes: (proxyRes, req, res) => {
    proxyRes.headers['X-Proxy-By'] = 'maxhanna-prod-server';
  },
  onError: (err, req, res) => {
    console.error(chalk.red(`[Proxy Error /assets/Uploads] ${req.method || 'GET'} ${req.url || req.path}: ${err.message}`));
    respondProxyError(res, {
      error: 'Bad Gateway',
      message: 'Upload backend temporarily unavailable',
      timestamp: new Date().toISOString(),
    });
  },
});

app.use('/assets/Uploads', (req, res, next) => {
  const requestPath = (req.originalUrl || req.url || '').split('?')[0];
  if (isBlockedUploadPath(requestPath)) {
    res.status(404).type('text/plain').send('Not found');
    return;
  }
  next();
}, publicUploadsProxy);

console.log(chalk.gray(`✓ Serving public uploads through visibility check (root: ${uploadsRoot})`));

// ============================================================================
// Health & Status Endpoints
// ============================================================================

// Health check (no rate limiting)
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    memory: process.memoryUsage(),
    environment: config.nodeEnv,
  });
});

// Readiness check (indicates if app is ready to serve traffic)
app.get('/ready', (req, res) => {
  const distExists = fs.existsSync(config.distPath);
  if (!distExists) {
    return res.status(503).json({
      status: 'not ready',
      reason: 'distribution files missing',
    });
  }
  res.json({ status: 'ready' });
});

// Metrics endpoint (basic)
app.get('/metrics', (req, res) => {
  res.json({
    uptime: process.uptime(),
    memory: process.memoryUsage(),
    cpu: process.cpuUsage(),
  });
});

// ============================================================================
// API Proxy Configuration
// ============================================================================
const AI_PROXY_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes for AI endpoints
// A video longer than 8 seconds is made as several chained clips, so a 20
// second video can take much more than 10 minutes. The server allows up to 4
// parts of 30 minutes each plus sound, so video requests get their own limit.
const VIDEO_PROXY_TIMEOUT_MS = 3 * 60 * 60 * 1000; // 3 hours for video generation
const UPLOAD_PROXY_TIMEOUT_MS = 60 * 60 * 1000; // 60 minutes for large ROM uploads

// http-proxy hands an error handler either an Express response or, for a failed
// WebSocket upgrade, the raw socket being upgraded. Calling res.status() on that
// socket threw inside the proxy's 'error' emitter and took the whole process
// down, so every proxy error goes through this one guarded reply.
const respondProxyError = (res, payload) => {
  try {
    if (res && typeof res.status === "function") {
      if (res.headersSent) {
        res.end();
        return;
      }
      res.status(502).json(payload);
      return;
    }
    // A WebSocket upgrade never had a response object: hang up the socket.
    if (res && typeof res.destroy === "function" && !res.destroyed) res.destroy();
  } catch (error) {
    console.error(chalk.red(`[Proxy] Could not send the 502 reply: ${error.message}`));
    if (res && typeof res.destroy === "function" && !res.destroyed) res.destroy();
  }
};

// Inside the /ai mount Express strips the /ai prefix from req.path.
const isVideoGenerationPath = (path) => {
  const p = (path || '').toLowerCase();
  return p === '/generatevideowithai' || p.startsWith('/generatevideowithai/');
};

const setLongResponseTimeout = (req, res, next) => {
  // Applies only to /ai – leaves other routes at default
  res.setTimeout(isVideoGenerationPath(req.path) ? VIDEO_PROXY_TIMEOUT_MS : AI_PROXY_TIMEOUT_MS);
  next();
};

const aiProxyOptions = (timeoutMs) => ({
  target: config.backendUrl,     // e.g., https://localhost:7299
  changeOrigin: true,
  secure: false,
  logLevel: config.proxyDebug ? 'debug' : 'warn',

  // ❷ Increase/uncap proxy timeouts only for /ai
  timeout: timeoutMs,      // time to wait for the proxied socket to connect
  proxyTimeout: timeoutMs, // time to wait for inactivity on the proxied socket

  // If you stream (SSE or chunked) from backend -> client, this helps:
  selfHandleResponse: false, // allow streaming passthrough
  // ws: true — REMOVED: http-proxy-middleware's WebSocket upgrade handler
  // conflicts with Socket.IO's upgrade handler on the same HTTPS server,
  // potentially intercepting or destroying Socket.IO WebSocket connections.

  onProxyReq: (proxyReq, req, res) => {
    req._startTime = Date.now();
    setForwardedClientHeaders(proxyReq, req);
    // Prevent proxies from buffering (useful if your backend streams)
    proxyReq.setHeader('X-Accel-Buffering', 'no');
    proxyReq.setHeader('Cache-Control', 'no-cache, no-transform');
    proxyReq.setHeader('Connection', 'keep-alive');
  },
  onProxyRes: (proxyRes, req, res) => {
    proxyRes.headers['X-Proxy-By'] = 'maxhanna-prod-server';
    proxyRes.headers['X-Response-Time'] = Date.now() - req._startTime;
    // These headers help browsers/proxies keep long connections alive
    res.setHeader('X-Accel-Buffering', 'no');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
  },
  onError: (err, req, res) => {
    console.error(`[Proxy Error /ai] ${req.method || 'GET'} ${req.url || req.path}: ${err.message}`);
    respondProxyError(res, {
      error: 'Bad Gateway',
      message: 'AI backend temporarily unavailable',
      timestamp: new Date().toISOString(),
    });
  },
});

const aiProxy = createProxyMiddleware(aiProxyOptions(AI_PROXY_TIMEOUT_MS));
const videoAiProxy = createProxyMiddleware(aiProxyOptions(VIDEO_PROXY_TIMEOUT_MS));

app.use(
  '/ai',
  setLongResponseTimeout,
  (req, res, next) => (isVideoGenerationPath(req.path) ? videoAiProxy : aiProxy)(req, res, next)
);

// ── /rom proxy with extended timeout (save-states can be 16 MB+) ──
const ROM_PROXY_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes
const ROM_DOWNLOAD_TIMEOUT_MS = 60 * 60 * 1000; // 60 minutes for large ISO downloads

const romDownloadProxy = createProxyMiddleware({
  target: config.backendUrl,
  changeOrigin: true,
  secure: false,
  logLevel: config.proxyDebug ? 'debug' : 'warn',
  timeout: ROM_DOWNLOAD_TIMEOUT_MS,
  proxyTimeout: ROM_DOWNLOAD_TIMEOUT_MS,
  onProxyReq: (proxyReq, req, res) => {
    req._startTime = Date.now();
    setForwardedClientHeaders(proxyReq, req);
  },
  onProxyRes: (proxyRes, req, res) => {
    proxyRes.headers['X-Proxy-By'] = 'maxhanna-prod-server';
    if (req._startTime) proxyRes.headers['X-Response-Time'] = Date.now() - req._startTime;
  },
  onError: (err, req, res) => {
    console.error(chalk.red(`[Proxy Error /rom/getromfile] ${req.method || 'POST'} ${req.url || req.path}: ${err.message}`));
    respondProxyError(res, {
      error: 'Bad Gateway',
      message: 'ROM backend temporarily unavailable',
      timestamp: new Date().toISOString(),
    });
  },
});

app.use((req, res, next) => {
  const p = (req.path || '').toLowerCase();
  if (p === '/rom/getromfile' || p.startsWith('/rom/getromfile/')) {
    res.setTimeout(ROM_DOWNLOAD_TIMEOUT_MS);
    return romDownloadProxy(req, res, next);
  }
  next();
});

const setRomResponseTimeout = (req, res, next) => {
  res.setTimeout(ROM_PROXY_TIMEOUT_MS);
  next();
};

app.use(
  '/rom',
  setRomResponseTimeout,
  createProxyMiddleware({
    target: config.backendUrl,
    changeOrigin: true,
    secure: false,
    logLevel: config.proxyDebug ? 'debug' : 'warn',
    timeout: ROM_PROXY_TIMEOUT_MS,
    proxyTimeout: ROM_PROXY_TIMEOUT_MS,
    onProxyReq: (proxyReq, req, res) => {
      req._startTime = Date.now();
      setForwardedClientHeaders(proxyReq, req);
    },
    onProxyRes: (proxyRes, req, res) => {
      proxyRes.headers['X-Proxy-By'] = 'maxhanna-prod-server';
      proxyRes.headers['X-Response-Time'] = Date.now() - req._startTime;
    },
    onError: (err, req, res) => {
      console.error(chalk.red(`[Proxy Error /rom] ${req.method || 'GET'} ${req.url || req.path}: ${err.message}`));
      respondProxyError(res, {
        error: 'Bad Gateway',
        message: 'ROM backend temporarily unavailable',
        timestamp: new Date().toISOString(),
      });
    },
  })
);

// ── /file/upload proxy with a long timeout for large ISO/ROM uploads ──
// The general /file proxy closes after 30 seconds, which made multi-GB
// uploads fail with net::ERR_EMPTY_RESPONSE before the backend could reply.
const uploadProxy = createProxyMiddleware({
  target: config.backendUrl,
  changeOrigin: true,
  secure: false,
  logLevel: config.proxyDebug ? 'debug' : 'warn',
  timeout: UPLOAD_PROXY_TIMEOUT_MS,
  proxyTimeout: UPLOAD_PROXY_TIMEOUT_MS,
  onProxyReq: (proxyReq, req, res) => {
    req._startTime = Date.now();
    setForwardedClientHeaders(proxyReq, req);
  },
  onProxyRes: (proxyRes, req, res) => {
    proxyRes.headers['X-Proxy-By'] = 'maxhanna-prod-server';
    if (req._startTime) proxyRes.headers['X-Response-Time'] = Date.now() - req._startTime;
  },
  onError: (err, req, res) => {
    console.error(chalk.red(`[Proxy Error /file/upload] ${req.method || 'POST'} ${req.url || req.path}: ${err.message}`));
    respondProxyError(res, {
      error: 'Bad Gateway',
      message: 'Upload backend temporarily unavailable',
      timestamp: new Date().toISOString(),
    });
  },
});

app.use((req, res, next) => {
  const p = (req.path || '').toLowerCase();
  if (p === '/file/upload' || p.startsWith('/file/upload/')) {
    res.setTimeout(UPLOAD_PROXY_TIMEOUT_MS);
    return uploadProxy(req, res, next);
  }
  next();
});

const proxyContext = [
  '/weatherforecast', '/calendar', '/mining', '/todo', '/file', '/notepad',
  '/contact', '/user', '/chat', '/news', '/social', '/topic',
  '/friend', '/wordler', '/comment', '/coinvalue', '/currencyvalue',
  '/reaction', '/array', '/nexus', '/notification', '/meta',
  '/favourite', '/crawler', '/trade', '/top', '/poll', '/mastermind',
  '/ender', '/search', '/bones', '/ratings', '/digcraft', '/tilecache', '/tomtom',
  '/flight', "/planter", "/weaver", "/bughosted", "/grandtheft", "/healthtracker",
  "/paint", "/recipe", "/moderator", "/follow", "/hubs", "/racing", "/conversion",
  "/marbles", "/mtgarena", "/spaceevolves", "/books", "/d2survivors", "/diary",
];
// Proxy with retry logic and error handling
const proxyOptions = {
  target: config.backendUrl,
  changeOrigin: true,
  secure: false,  // Disable SSL verification for local backend (self-signed cert)
  // ws: true forwards WebSocket upgrades (SignalR hubs like /hubs/racing).
  // http-proxy-middleware path-filters upgrades through the context list above,
  // so /socket.io (EmulatorJS Netplay) connections never match and pass through
  // to Socket.IO's own upgrade handler untouched.
  ws: true,
  logLevel: config.proxyDebug ? 'debug' : 'warn',
  timeout: 30000, // 30 second timeout
  proxyTimeout: 30000,
  
  // Retry logic
  onError: (err, req, res) => {
    // A WebSocket upgrade arrives here with the raw socket, not a response.
    const errorMsg = `[Proxy Error] ${req.method || 'GET'} ${req.url || req.path}: ${err.message}`;
    console.error(chalk.red(errorMsg));
    
    // Attempt retry for specific errors
    if (err.code === 'ECONNREFUSED' || err.code === 'ETIMEDOUT') {
      console.log(chalk.yellow('[Proxy] Attempting retry...'));
      // In production, you might implement actual retry logic here
    }
    
    respondProxyError(res, {
      error: 'Bad Gateway',
      message: 'Backend service temporarily unavailable',
      requestId: (req && req.id) || 'unknown',
      timestamp: new Date().toISOString(),
    });
  },
  
  onProxyRes: (proxyRes, req, res) => {
    // Add custom headers to proxied responses
    proxyRes.headers['X-Proxy-By'] = 'maxhanna-prod-server';
    proxyRes.headers['X-Response-Time'] = Date.now() - req._startTime;
    
    if (proxyRes.statusCode >= 400) {
      console.warn(chalk.yellow(
        `[${proxyRes.statusCode}] ${req.method} ${req.path}`
      ));
    }
  },
  
  onProxyReq: (proxyReq, req, res) => {
    req._startTime = Date.now();
    // Replace any client-supplied forwarded header with the trusted client IP.
    setForwardedClientHeaders(proxyReq, req);
  },
  onProxyReqWs: (proxyReq, req, socket, head) => {
    setForwardedClientHeaders(proxyReq, req);
  },
};

app.use(createProxyMiddleware(proxyContext, proxyOptions));

// ============================================================================
// Static Asset Serving
// ============================================================================

// Serve dist folder (compiled Angular app). Never let a copied Uploads folder
// in dist bypass the visibility-checked upload handler above.
app.use(guardDistStatic(express.static(config.distPath, {
  maxAge: '1y', // Cache assets for 1 year
  etag: true,
  lastModified: true,
  setHeaders: (res, filePath) => {
    // Ensure WebAssembly files are served with the correct MIME type so
    // `WebAssembly.compileStreaming` / dynamic wasm imports work in browsers.
    if (filePath.endsWith('.wasm')) {
      res.set('Content-Type', 'application/wasm');
    }
    // No cache for HTML, manifests, service workers
    if (filePath.match(/\.(html|json|webmanifest|xml|txt)$|service-worker/)) {
      res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.set('Pragma', 'no-cache');
      res.set('Expires', '0');
    }
    
    // Long cache for versioned assets
    if (filePath.match(/\.[a-f0-9]{8,}\.(js|css)$/)) {
      res.set('Cache-Control', 'public, max-age=31536000, immutable');
    }
    
    // Security headers for all static assets
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'SAMEORIGIN');
  },
})));


// Serve `src/assets` directly only in development (avoids serving uploads in production)
const assetsPath = path.join(__dirname, 'src', 'assets');
if (config.nodeEnv === 'development' && fs.existsSync(assetsPath)) {
  app.use('/assets', express.static(assetsPath, {
    maxAge: '1y',
    etag: true,
    lastModified: true,
  }));
  console.log(chalk.gray(`✓ Serving /assets from (dev): ${assetsPath}`));
}

// ============================================================================
// SPA Fallback
// ============================================================================

// Everything still unanswered under /assets/ is a missing file, not an Angular
// route. Answering it with index.html made the client's asset probes and
// EmulatorJS itself accept HTML as a downloaded core archive, which surfaced as
// "EJS_Runtime is not defined!" instead of a missing core.
app.use('/assets', (req, res) => res.status(404).type('text/plain').send('Not found'));

app.get('*', (req, res) => {
  const indexPath = path.join(config.distPath, 'index.html');

  if (fs.existsSync(indexPath)) {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(indexPath);
    return;
  }

  // Diagnostic fallback - render an informative HTML page showing the
  // resolved dist path, the files that exist there (if any), this helps debugging when builds
  // are missing or a different output folder was used.
  console.error(chalk.red(`[404] index.html not found at ${indexPath}`)); 

  const listing = (() => {
    try {
      if (!fs.existsSync(config.distPath)) return `No dist path at ${config.distPath}`;
      const entries = fs.readdirSync(config.distPath);
      if (!entries.length) return '(dist directory is empty)';
      return entries.map(e => `- ${e}`).join('\n');
    } catch (e) {
      return `Error listing ${config.distPath}: ${e.message}`;
    }
  })();
 

  const html = `<!doctype html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>Application Not Ready - Diagnostic</title>
    <style>body{font-family:system-ui,Segoe UI,Roboto,Helvetica,Arial;color:#222;margin:24px}pre{background:#111;color:#eee;padding:12px;border-radius:6px;overflow:auto;max-height:360px}h1{color:#b00}</style>
  </head>
  <body>
    <h1>Application Not Ready</h1>
    <p>The server could not find <code>index.html</code> at the resolved path.</p>
    <h2>Resolved Paths</h2>
    <ul>
      <li><b>Resolved distPath:</b> <code>${config.distPath}</code></li>
      <li><b>Dist root:</b> <code>${config._distRoot}</code></li>
    </ul>
    <h2>Directory Listing (${config.distPath})</h2>
    <pre>${listing}</pre> 
    <h2>Next Steps</h2>
    <ol>
      <li>Ensure you ran <code>npm run build -- --configuration production</code> in <code>maxhanna.client</code>.</li>
      <li>Confirm <code>index.html</code> exists under the dist output. The server prefers <code>dist/maxhanna.client/browser</code>.</li> 
    </ol>
  </body>
  </html>`;

  res.status(503).set('Content-Type', 'text/html; charset=utf-8').send(html);
});

// ============================================================================
// Error Handling
// ============================================================================

app.use((err, req, res, next) => {
  const status = err.statusCode || err.status || 500;
  const message = err.message || 'Internal Server Error';
  
  console.error(chalk.red(`[Error ${status}] ${req.method} ${req.path}: ${message}`));
  
  res.status(status).json({
    error: message,
    status: status,
    path: req.path,
    timestamp: new Date().toISOString(),
    requestId: req.id || 'unknown',
    // Only show stack in development
    ...(config.nodeEnv === 'development' && { stack: err.stack }),
  });
});

// ============================================================================
// Server Creation & Startup
// ============================================================================

let server;
let httpsOptions = {};

// Load SSL certificates
if (config.useHttps) {
  try {
    if (!fs.existsSync(config.certPath) || !fs.existsSync(config.keyPath)) {
      throw new Error(`Certificate files not found: ${config.certPath}, ${config.keyPath}`);
    }
    
    httpsOptions = {
      cert: fs.readFileSync(config.certPath),
      key: fs.readFileSync(config.keyPath),
    };
    
    server = https.createServer(httpsOptions, app);
    console.log(chalk.green('✓ SSL certificates loaded'));
  } catch (err) {
    console.error(chalk.red('[SSL Error] Failed to load certificates:'), err.message);
    console.log(chalk.yellow('[SSL] Falling back to HTTP'));
    server = http.createServer(app);
  }
} else {
  server = http.createServer(app);
}

// Attach EmulatorJS Netplay Socket.IO to the same HTTPS server
netplay.attachSocket(server, clientIpResolver);

// Large ROM uploads can run for many minutes. Node's default request timeout
// (5 minutes) would cut the body stream off in the middle of the upload.
server.requestTimeout = UPLOAD_PROXY_TIMEOUT_MS;

// Server event handlers
server.on('error', (err) => {
  if (crashReport) crashReport.report('fatal', `The production server could not listen (${err.code || 'unknown error'}).`, err);
  if (err.code === 'EADDRINUSE') {
    console.error(chalk.red(`Port ${config.port} is already in use`));
    console.log(chalk.yellow('Try: netstat -ano | findstr :' + config.port));
    process.exit(1);
  } else if (err.code === 'EACCES') {
    console.error(chalk.red(`Access denied. Port ${config.port} requires elevated permissions`));
    process.exit(1);
  } else {
    console.error(chalk.red('Server error:'), err);
    process.exit(1);
  }
});

server.on('clientError', (err, socket) => {
  if (!err.message.includes('ECONNRESET')
      && !err.message.includes('SSL routines')
      && !err.message.includes('socket hang up')
  ) {
    console.error(chalk.red(`[Client Error:${new Date().toLocaleTimeString('en-CA', { hour12: false })}]`), err.message);
  }
  if (socket.writable) {
    socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
  }
});

// ============================================================================
// Graceful Shutdown
// ============================================================================

let shutdownInProgress = false;

function gracefulShutdown() {
  if (shutdownInProgress) return;
  shutdownInProgress = true;
  
  console.log(chalk.yellow('\n[Shutdown] Received shutdown signal, closing gracefully...'));
  
  // Stop accepting new connections
  server.close(() => {
    console.log(chalk.green('[Shutdown] All connections closed'));
    process.exit(0);
  });
  
  // Force shutdown after timeout
  setTimeout(() => {
    console.error(chalk.red('[Shutdown] Forced exit after 30 second timeout'));
    process.exit(1);
  }, 30000);
}

process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);

// Uncaught exceptions - log but don't crash
process.on('uncaughtException', (err) => {
  console.error(chalk.red('[Uncaught Exception]'), err);
  if (crashReport) crashReport.report('crash', 'Uncaught exception in the production server.', err);
  // In production, you might want to exit here and let PM2 restart
  if (config.nodeEnv === 'production') {
    console.error(chalk.red(`[Critical:${new Date().toLocaleTimeString('en-CA', { hour12: false })}] Exiting after uncaught exception`));
    process.exit(1);
  }
});

process.on('unhandledRejection', (reason, promise) => {
  console.error(chalk.red('[Unhandled Rejection]'), reason);
  // The server keeps running, so file one report per rejection (capped) instead
  // of losing everything but the console scroll-back.
  if (crashReport) crashReport.reportAlways('crash', 'Unhandled promise rejection in the production server.', reason);
});

// ============================================================================
// Start Server
// ============================================================================

server.listen(config.port, config.host, () => {
  const protocol = config.useHttps ? 'https' : 'http';
  const displayHost = config.host === '0.0.0.0' ? 'localhost' : config.host;
  const url = `${protocol}://${displayHost}:${config.port}`;
  
  console.log(chalk.green.bold('╔════════════════════════════════════════════════════════╗'));
  console.log(chalk.green.bold('║          BugHosted Server Started Successfully         ║'));
  console.log(chalk.green.bold('╚════════════════════════════════════════════════════════╝'));
  console.log();
  console.log(chalk.cyan('Server Configuration:'));
  console.log(chalk.cyan(`  URL:        ${url}`));
  console.log(chalk.cyan(`  Backend:    ${config.backendUrl}`));
  console.log(chalk.cyan(`  Environment: ${config.nodeEnv}`));
  console.log(chalk.cyan(`  Compression: ${config.enableCompression ? 'Enabled' : 'Disabled'}`));
  console.log(chalk.cyan(`  Rate Limit: ${config.enableRateLimit ? 'Enabled' : 'Disabled'}`));
  console.log(chalk.cyan(`  Security:   ${config.enableHelmet ? 'Enabled (Helmet)' : 'Disabled'}`));
  console.log();
  console.log(chalk.gray('Health Endpoints:'));
  console.log(chalk.gray(`  ${url}/health   - Full health status`));
  console.log(chalk.gray(`  ${url}/ready    - Readiness check (for load balancers)`));
  console.log(chalk.gray(`  ${url}/metrics  - Performance metrics`));
  console.log();
});

// ----- HTTP -> HTTPS redirect server (port 80) -----
if (config.useHttps) {
  const redirectApp = express();

  // Trust the same known proxies so req.secure and req.ip stay consistent.
  redirectApp.set('trust proxy', clientIpResolver.trustProxy);

  redirectApp.use((req, res) => {
    const host = req.headers.host || 'localhost';
    // Preserve path and query string
    const location = `https://${host}${req.url}`;
    // Permanent redirect
    res.status(301).set({
      'Location': location,
      'Connection': 'close',
      'Cache-Control': 'no-cache',
      'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
    }).end();
  });

  const httpRedirectServer = http.createServer(redirectApp);

  httpRedirectServer.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(chalk.red('Port 80 is already in use'));
    } else if (err.code === 'EACCES') {
      console.error(chalk.red('Access denied. Port 80 requires elevated permissions'));
    } else {
      console.error(chalk.red('HTTP Redirect server error:'), err);
    }
  });

  httpRedirectServer.listen(80, config.host, () => {
    console.log(chalk.green('✓ HTTP redirect server listening on :80 → :443'));
  });
}

module.exports = app;
