const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const elements = new Map();
function element(id) {
  if (!elements.has(id)) elements.set(id, { value: '', textContent: '', dataset: {}, hidden: false, disabled: false, listeners: {}, addEventListener(name, fn) { this.listeners[name] = fn; } });
  return elements.get(id);
}
let invoked = false;
const user = { user_metadata: { full_name: 'Test Donor' } };
const auth = { onAuthStateChange() {}, getSession: async () => ({ data: { session: { user } }, error: null }) };
const context = { document: { getElementById: element }, window: { KBK_SUPABASE_CONFIG: { url: 'https://example.test', anonKey: 'test' }, supabase: { createClient: () => ({ auth, functions: { invoke() { invoked = true; } } }) } } };
vm.runInNewContext(fs.readFileSync('javascript/donation-submit.js', 'utf8'), context);
setImmediate(async () => {
  assert.equal(element('onlineDonationForm').hidden, true);
  assert.match(element('submissionAccess').textContent, /not available yet/i);
  await element('onlineDonationForm').listeners.submit({ preventDefault() {} });
  assert.equal(invoked, false);
  console.log('Disabled donation upload gate passed.');
});
