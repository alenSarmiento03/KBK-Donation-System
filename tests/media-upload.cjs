const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const status = { textContent: '' };
const button = { disabled: false };
const form = { querySelector: () => button };
let uploadError = null;
let inserted = null;
let refreshes = 0;
const context = vm.createContext({
  console, form,
  document: { body: { dataset: { content: 'media' } }, getElementById: id => id === 'mediaSaveStatus' ? status : null },
  FormData: class { constructor() { return [['title', ' Community event '], ['image', { type: 'image/png', size: 100 }]][Symbol.iterator](); } },
  MAX_UPLOAD_BYTES: 30000000,
  createImageBitmap: async () => ({ close() {} }),
  crypto: { randomUUID: () => 'f4a77a2b-bb2a-4727-a9b9-c3787c4f1111' },
  supabaseClient: {
    storage: { from: () => ({ upload: async () => ({ error: uploadError }), remove: async () => ({ error: null }) }) },
    from: () => ({ insert: async row => { inserted = row; return { error: null }; } }),
  },
  logActivity() {},
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../javascript/content-management.js'), 'utf8'), context);
context.refresh = () => { refreshes++; };
vm.runInContext('initializeContentManagement = async () => refresh()', context);
const save = () => vm.runInContext('saveContentForm({ preventDefault() {}, currentTarget: form })', context);
(async () => {
  uploadError = { message: 'Storage unavailable' };
  await save();
  assert.match(status.textContent, /Storage unavailable/);
  assert.equal(inserted, null);
  assert.equal(button.disabled, false);
  uploadError = null;
  await save();
  assert.equal(inserted.title, 'Community event');
  assert.equal(inserted.approved, false);
  assert.equal(refreshes, 1);
  assert.match(status.textContent, /private draft/);
  assert.equal(button.disabled, false);
  console.log('PASS: media upload reports errors and stores successful uploads as private drafts.');
})().catch(error => { console.error(error); process.exitCode = 1; });
