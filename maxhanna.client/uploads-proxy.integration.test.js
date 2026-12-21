const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');

const HOST = '127.0.0.1';

const getFreePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.on('error', reject);
  server.listen(0, HOST, () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

const listen = (server, port) => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(port, HOST, () => resolve());
});

const closeServer = (server) => new Promise((resolve) => {
  server.close(() => resolve());
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function request(port, pathname) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: HOST,
      port,
      path: pathname,
      method: 'GET',
      agent: false,
      headers: { connection: 'close' },
    }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function startBackend() {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push({ method: req.method, url: req.url, headers: req.headers });
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('stub upload');
  });
  const port = await getFreePort();
  await listen(server, port);
  return {
    port,
    requests,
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
      PROD_HOST: HOST,
      USE_HTTPS: 'false',
      BACKEND_URL: `http://${HOST}:${backendPort}`,
      RATE_LIMIT: 'false',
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
      host: HOST,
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

test('uploads guard blocks private paths and proxies public paths', async (t) => {
  const backend = await startBackend();
  const proxy = await startProxy(backend.port);
  t.after(async () => {
    await proxy.close();
    await backend.close();
  });

  const privatePaths = [
    '/assets/Uploads/Users/Max/private.png',
    '/assets/Uploads/users/Max/private.png',
    '/assets/Uploads/RomSaveFiles/save.state',
    '/assets/Uploads/Meme/.private',
    '/assets/Uploads/%55sers/Max/private.png',
    '/assets/Uploads/Meme/%2e%2e/Users/Max/private.png',
  ];

  for (const pathname of privatePaths) {
    const res = await request(proxy.port, pathname);
    assert.equal(res.status, 404, `${pathname} should return 404`);
    assert.equal(res.body, 'Not found');
  }
  assert.equal(backend.requests.length, 0, 'private paths must not reach the backend');

  const res = await request(proxy.port, '/assets/Uploads/Meme/public.png');
  assert.equal(res.status, 200);
  assert.equal(backend.requests.length, 1);
  assert.equal(backend.requests[0].method, 'GET');
  assert.equal(backend.requests[0].url, '/File/GetPublicFile/Meme/public.png');
});
