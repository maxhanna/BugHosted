const test = require('node:test');
const assert = require('node:assert/strict');
const { isBlockedUploadPath, rewriteUploadPath } = require('./upload-paths');

test('blocks private user folders and reserved upload paths', () => {
  assert.equal(isBlockedUploadPath('/assets/Uploads/Users/Max/private.png'), true);
  assert.equal(isBlockedUploadPath('/assets/Uploads/users/Max/private.png'), true);
  assert.equal(isBlockedUploadPath('/assets/Uploads/RomSaveFiles/save.state'), true);
  assert.equal(isBlockedUploadPath('/assets/Uploads/Meme/.private'), true);
});

test('blocks encoded traversal and encoded folder names', () => {
  assert.equal(isBlockedUploadPath('/assets/Uploads/%55sers/Max/private.png'), true);
  assert.equal(isBlockedUploadPath('/assets/Uploads/Meme/%2e%2e/Users/Max/private.png'), true);
  assert.equal(isBlockedUploadPath('/assets/Uploads/Meme/%252e%252e/secret.png'), true);
  assert.equal(isBlockedUploadPath('/assets/Uploads/Meme/bad%00.png'), true);
  assert.equal(isBlockedUploadPath('/assets/Uploads/Meme/%E0%A4%A'), true);
});

test('allows normal public upload paths', () => {
  assert.equal(isBlockedUploadPath('/assets/Uploads/Meme/public.png'), false);
  assert.equal(isBlockedUploadPath('/assets/Uploads/Generated/video.mp4'), false);
});

test('rewrites upload requests to the visibility-checked backend route', () => {
  assert.equal(rewriteUploadPath('/Meme/public.png'), '/File/GetPublicFile/Meme/public.png');
  assert.equal(
    rewriteUploadPath('/assets/Uploads/Meme/public.png'),
    '/File/GetPublicFile/Meme/public.png'
  );
});
