const test = require('node:test');
const assert = require('node:assert/strict');
const { createClientIpResolver } = require('./client-ip');
const { resolveSocketClientIp } = require('./netplay-server');

const handshake = (address, headers = {}) => ({
  handshake: {
    address,
    headers: {
      'x-forwarded-for': '203.0.113.1',
      'cf-connecting-ip': '203.0.113.2',
      'x-real-ip': '203.0.113.3',
      ...headers,
    },
  },
});

test('netplay connection logs ignore spoofed headers from a direct client', () => {
  const resolver = createClientIpResolver();
  assert.equal(resolveSocketClientIp(resolver, handshake('198.51.100.50')), '198.51.100.50');
});

test('netplay connection logs ignore spoofed headers when loopback is untrusted', () => {
  const resolver = createClientIpResolver('', { trustLoopback: false });
  assert.equal(resolveSocketClientIp(resolver, handshake('127.0.0.1')), '127.0.0.1');
});

test('netplay connection logs use a client address set by a trusted proxy', () => {
  const resolver = createClientIpResolver();
  const socket = handshake('127.0.0.1', {
    'x-forwarded-for': '203.0.113.1, 198.51.100.20',
  });
  assert.equal(resolveSocketClientIp(resolver, socket), '198.51.100.20');
});
