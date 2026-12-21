const test = require('node:test');
const assert = require('node:assert/strict');
const { createClientIpResolver, normalizeIp } = require('./client-ip');

test('normalizes IPv4-mapped IPv6 addresses', () => {
  assert.equal(normalizeIp('::ffff:203.0.113.9'), '203.0.113.9');
  assert.equal(normalizeIp('  2001:db8::1  '), '2001:db8::1');
});

test('trusts loopback, Cloudflare ranges, and configured proxy ranges only', () => {
  const resolver = createClientIpResolver('10.0.0.0/8, 192.0.2.10');
  assert.equal(resolver.isTrustedProxy('127.0.0.1'), true);
  assert.equal(resolver.isTrustedProxy('::1'), true);
  assert.equal(resolver.isTrustedProxy('173.245.48.10'), true);
  assert.equal(resolver.isTrustedProxy('2606:4700::1'), true);
  assert.equal(resolver.isTrustedProxy('10.1.2.3'), true);
  assert.equal(resolver.isTrustedProxy('192.0.2.10'), true);
  assert.equal(resolver.isTrustedProxy('203.0.113.50'), false);
});

test('ignores spoofed proxy headers from a direct client', () => {
  const resolver = createClientIpResolver();
  const req = {
    socket: { remoteAddress: '203.0.113.50' },
    ip: '203.0.113.50',
    headers: {
      'cf-connecting-ip': '198.51.100.1',
      'x-real-ip': '198.51.100.2',
      'x-forwarded-for': '198.51.100.3',
    },
  };
  assert.equal(resolver.clientIp(req), '203.0.113.50');
});

test('uses the address Express resolves from a trusted Cloudflare peer', () => {
  const resolver = createClientIpResolver();
  const req = {
    socket: { remoteAddress: '173.245.48.10' },
    ip: '198.51.100.20',
    headers: { 'cf-connecting-ip': '198.51.100.20' },
  };
  assert.equal(resolver.clientIp(req), '198.51.100.20');
});

test('uses CF-Connecting-IP from Cloudflare when Express has no resolved client', () => {
  const resolver = createClientIpResolver();
  const req = {
    socket: { remoteAddress: '::ffff:173.245.48.10' },
    ip: '173.245.48.10',
    headers: {
      'cf-connecting-ip': '198.51.100.21',
      'x-real-ip': '198.51.100.99',
    },
  };
  assert.equal(resolver.clientIp(req), '198.51.100.21');
});

test('uses X-Real-IP from a trusted local reverse proxy', () => {
  const resolver = createClientIpResolver();
  const req = {
    socket: { remoteAddress: '127.0.0.1' },
    ip: '127.0.0.1',
    headers: {
      'cf-connecting-ip': '198.51.100.99',
      'x-real-ip': '198.51.100.22',
    },
  };
  assert.equal(resolver.clientIp(req), '198.51.100.22');
});

test('can treat loopback as an untrusted direct client for local integration tests', () => {
  const resolver = createClientIpResolver('', { trustLoopback: false });
  assert.equal(resolver.isTrustedProxy('127.0.0.1'), false);
  const req = {
    socket: { remoteAddress: '127.0.0.1' },
    ip: '127.0.0.1',
    headers: {
      'cf-connecting-ip': '198.51.100.1',
      'x-real-ip': '198.51.100.2',
      'x-forwarded-for': '198.51.100.3',
    },
  };
  assert.equal(resolver.clientIp(req), '127.0.0.1');
});

test('ignores malformed client headers from a trusted proxy', () => {
  const resolver = createClientIpResolver();
  const req = {
    socket: { remoteAddress: '127.0.0.1' },
    ip: '127.0.0.1',
    headers: {
      'cf-connecting-ip': 'not-an-ip',
      'x-real-ip': '203.0.113.999',
    },
  };
  assert.equal(resolver.clientIp(req), '127.0.0.1');
});
