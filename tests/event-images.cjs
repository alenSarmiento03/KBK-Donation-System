const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

let result = { data: [{ id: 'a', title: 'Community photo', approved: true }, { id: 'b', title: 'Private', approved: false }], error: null };
const select = { value: 'a', innerHTML: '' };
const message = { textContent: '' };
const context = vm.createContext({
  console, select, message,
  escapeHtml: value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
  supabaseClient: { from: () => ({ select: () => ({ eq: () => ({ order: async () => result }) }) }) },
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../javascript/content-management.js'), 'utf8'), context);
const refresh = () => vm.runInContext('refreshEventImages(select, message)', context);
(async () => {
  await refresh();
  assert.match(select.innerHTML, /Community photo/);
  assert.doesNotMatch(select.innerHTML, /Private/);
  assert.equal(select.value, 'a');
  result = { data: [], error: null };
  await refresh();
  assert.equal(select.value, '');
  assert.match(message.textContent, /no longer approved/);
  result = { data: null, error: { message: 'Network unavailable' } };
  await refresh();
  assert.match(message.textContent, /Network unavailable/);
  console.log('PASS: event image refresh includes approved images and reports removed images or errors.');
})().catch(error => { console.error(error); process.exitCode = 1; });
