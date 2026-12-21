const BLOCKED_SEGMENTS = new Set(['users', 'romsavefiles', '.private']);

function decodeUploadPath(value) {
  let current = value || '';
  for (let i = 0; i < 2; i++) {
    try {
      const next = decodeURIComponent(current);
      if (next === current) break;
      current = next;
    } catch {
      return null;
    }
  }
  return current;
}

function isBlockedUploadPath(rawPath) {
  const decoded = decodeUploadPath(rawPath);
  if (decoded === null) return true;
  const normalized = decoded.replace(/\\/g, '/');
  if (normalized.includes('\0')) return true;

  const segments = normalized
    .split('/')
    .filter(Boolean)
    .map(segment => segment.toLowerCase());

  return segments.some(segment =>
    segment === '.' ||
    segment === '..' ||
    segment.startsWith('.') ||
    BLOCKED_SEGMENTS.has(segment)
  );
}

function rewriteUploadPath(path) {
  let current = (path || '').split('?')[0];
  if (current.toLowerCase().startsWith('/assets/uploads')) {
    current = current.slice('/assets/uploads'.length);
  }
  current = current.replace(/^\/+/, '');
  return '/File/GetPublicFile/' + current;
}

module.exports = {
  isBlockedUploadPath,
  rewriteUploadPath,
};
