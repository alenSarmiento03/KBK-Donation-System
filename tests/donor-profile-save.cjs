const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const elements = new Map();
function element(id) {
  if (!elements.has(id)) elements.set(id, {
    value: '', textContent: '', dataset: {}, listeners: {},
    addEventListener(type, fn) { this.listeners[type] = fn; },
    setAttribute() {}, removeAttribute() {},
  });
  return elements.get(id);
}
let update = async () => ({ error: null });
const client = { auth: {
  updateUser: (payload) => update(payload),
  onAuthStateChange() {},
  getSession: async () => ({ data: { session: null }, error: null }),
} };
const context = {
  document: { getElementById: element },
  window: { KBK_SUPABASE_CONFIG: { url: 'https://example.test', anonKey: 'test' }, supabase: { createClient: () => client } },
};
vm.runInNewContext(fs.readFileSync('javascript/donor-account.js', 'utf8'), context);

(async () => {
  element('profileName').value = 'Test Donor';
  element('profilePhone').value = '09123456789';
  element('profileAddress').value = 'Sample barangay';
  element('profileCity').value = 'Sample city';
  element('profileOrganization').value = 'Sample group';
  let sent;
  update = async (payload) => { sent = payload; return { error: null }; };
  await element('profileForm').listeners.submit({ preventDefault() {} });
  assert.equal(sent.data.full_name, 'Test Donor');
  assert.equal(sent.data.contact_number, '09123456789');
  assert.equal(sent.data.address, 'Sample barangay');
  assert.equal(sent.data.city, 'Sample city');
  assert.equal(sent.data.organization, 'Sample group');
  assert.equal(element('profileMessage').textContent, 'Your details have been saved.');
  assert.equal(element('profileSubmit').disabled, false);
  update = async () => ({ error: new Error('Could not save') });
  await element('profileForm').listeners.submit({ preventDefault() {} });
  assert.equal(element('profileMessage').textContent, 'Could not save');
  assert.equal(element('profileMessage').dataset.error, 'true');
  assert.equal(element('profileSubmit').disabled, false);
  console.log('Donor profile save feedback checks passed.');
})().catch((error) => { console.error(error); process.exitCode = 1; });
