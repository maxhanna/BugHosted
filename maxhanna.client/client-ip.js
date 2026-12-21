/**
 * Resolve the real client IP without letting a direct caller spoof proxy headers.
 * Cloudflare edge ranges and loopback proxies are trusted by default. Add extra
 * reverse proxy IPs or CIDR blocks with TRUSTED_PROXY_IPS.
 */
const net = require('net');

const CLOUDFLARE_IPV4 = [
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22',
];

const CLOUDFLARE_IPV6 = [
  '2400:cb00::/32',
  '2606:4700::/32',
  '2803:f800::/32',
  '2405:b500::/32',
  '2405:8100::/32',
  '2a06:98c0::/29',
  '2c0f:f248::/32',
];

const normalizeIp = (value) => {
  if (typeof value !== 'string') return '';
  const ip = value.trim();
  if (ip.toLowerCase().startsWith('::ffff:')) return ip.slice(7);
  return ip;
};

const addProxyEntry = (list, raw) => {
  const entry = String(raw || '').trim();
  if (!entry) return;
  const [addressRaw, prefixRaw] = entry.split('/');
  const address = normalizeIp(addressRaw);
  const family = net.isIP(address);
  if (!family) return;
  const type = family === 4 ? 'ipv4' : 'ipv6';
  if (prefixRaw === undefined || prefixRaw === '') {
    list.addAddress(address, type);
    return;
  }
  const prefix = Number(prefixRaw);
  const maxPrefix = family === 4 ? 32 : 128;
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > maxPrefix) return;
  list.addSubnet(address, prefix, type);
};

const containsAddress = (list, value) => {
  const ip = normalizeIp(value);
  const family = net.isIP(ip);
  if (family === 4) return list.check(ip, 'ipv4');
  if (family === 6) return list.check(ip, 'ipv6');
  return false;
};

function createClientIpResolver(extraTrustedProxyIps = '', options = {}) {
  const trustedProxies = new net.BlockList();
  if (options.trustLoopback !== false) {
    addProxyEntry(trustedProxies, '127.0.0.0/8');
    addProxyEntry(trustedProxies, '::1/128');
  }
  const cloudflareProxies = new net.BlockList();
  for (const cidr of [...CLOUDFLARE_IPV4, ...CLOUDFLARE_IPV6]) {
    addProxyEntry(trustedProxies, cidr);
    addProxyEntry(cloudflareProxies, cidr);
  }
  for (const entry of String(extraTrustedProxyIps || '').split(',')) {
    addProxyEntry(trustedProxies, entry);
  }

  const isTrustedProxy = (value) => containsAddress(trustedProxies, value);
  const isCloudflareProxy = (value) => containsAddress(cloudflareProxies, value);
  const trustProxy = (address) => isTrustedProxy(address);

  const resolveForwardedFor = (headers) => {
    const raw = headers['x-forwarded-for'];
    if (typeof raw !== 'string' || !raw.trim()) return '';
    const hops = raw.split(',');
    // Walk from the closest proxy to the client. Ignore entries added by the
    // caller to the left of the first untrusted hop.
    for (let i = hops.length - 1; i >= 0; i -= 1) {
      const candidate = normalizeIp(hops[i]);
      if (!net.isIP(candidate)) continue;
      if (!isTrustedProxy(candidate)) return candidate;
    }
    return '';
  };

  const clientIp = (req) => {
    const headers = req?.headers || {};
    const socketIp = normalizeIp(req?.socket?.remoteAddress || req?.connection?.remoteAddress || '');
    if (!isTrustedProxy(socketIp)) {
      return net.isIP(socketIp) ? socketIp : '';
    }

    // Express has already resolved X-Forwarded-For through the trustProxy
    // function above. Use its result when it is a real client address.
    const resolved = normalizeIp(req?.ip || '');
    if (net.isIP(resolved) && !isTrustedProxy(resolved)) return resolved;

    // Socket.IO handshakes do not go through Express's req.ip resolution, so
    // resolve raw X-Forwarded-For here when the peer is a trusted proxy.
    const forwarded = resolveForwardedFor(headers);
    if (forwarded) return forwarded;

    // Some proxies set only their own client header. Trust it only because the
    // socket peer is in our trusted proxy list. Prefer the header that belongs
    // to that proxy: Cloudflare sets CF-Connecting-IP; a local reverse proxy
    // sets X-Real-IP and may forward an attacker-supplied CF-Connecting-IP.
    const headerNames = isCloudflareProxy(socketIp)
      ? ['cf-connecting-ip', 'x-real-ip']
      : ['x-real-ip', 'cf-connecting-ip'];
    for (const name of headerNames) {
      const candidate = normalizeIp(headers[name]);
      if (candidate && net.isIP(candidate)) return candidate;
    }
    if (net.isIP(resolved)) return resolved;
    return net.isIP(socketIp) ? socketIp : '';
  };

  return { isTrustedProxy, trustProxy, clientIp };
}

module.exports = {
  CLOUDFLARE_IPV4,
  CLOUDFLARE_IPV6,
  normalizeIp,
  createClientIpResolver,
};
