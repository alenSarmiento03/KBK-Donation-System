const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const status = { textContent: '' };
const button = { disabled: false };
const toggles = Object.fromEntries(['show_quick_actions', 'show_how_it_works', 'show_need_progress', 'show_latest_update', 'show_trust_section'].map(key => [key, { checked: true }]));
const form = { elements: toggles, querySelector: () => button };
let savedRow = null;
let reply = null;
const context = vm.createContext({
  console,
  document: { body: { dataset: { content: 'landing' } }, getElementById: id => id === 'landingSaveStatus' ? status : null },
  FormData: class { constructor() { return [['heading', 'New heading'], ['introduction', 'New intro'], ['featured_event', ''], ['featured_media', '']][Symbol.iterator](); } },
  supabaseClient: { from: () => ({ upsert: row => { savedRow = row; return { select: () => ({ maybeSingle: async () => reply }) }; } }) },
  logActivity() {}, alert() {},
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../javascript/content-management.js'), 'utf8'), context);
context.form = form;
const save = () => vm.runInContext('saveContentForm({ preventDefault() {}, currentTarget: form })', context);
(async () => {
  reply = { data: null, error: null };
  await save();
  assert.match(status.textContent, /not confirmed/);
  assert.equal(button.disabled, false);
  reply = { data: { id: 1, heading: 'New heading' }, error: null };
  await save();
  assert.match(status.textContent, /Homepage saved/);
  assert.equal(savedRow.heading, 'New heading');
  assert.equal(savedRow.featured_media, null);
  assert.equal(button.disabled, false);
  assert.equal(vm.runInContext('kbkHome.heading', context), 'New heading');
  console.log('PASS: homepage save requires a confirmed result and reports success or failure.');
})().catch(error => { console.error(error); process.exitCode = 1; });
