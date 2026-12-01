const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
function node() { return { children: [], hidden: false, textContent: '', setAttribute() {}, append(...nodes) { this.children.push(...nodes); }, after(child) { this.next = child; }, addEventListener(event, callback) { this[event] = callback; } }; }
const nav = node();
const link = node();
let authCallback;
let signOutArgs;
const auth = {
  onAuthStateChange(fn) { authCallback = fn; },
  getSession: async () => ({ data: { session: null }, error: null }),
  signOut: async (args) => { signOutArgs = args; return { error: null }; },
};
const context = { document: { querySelector: () => nav, createElement: node, getElementById: () => link }, window: { KBK_SUPABASE_CONFIG: { url: 'https://example.test', anonKey: 'test' }, supabase: { createClient: () => ({ auth }) } }, console };
vm.runInNewContext(fs.readFileSync('javascript/public-donor-session.js', 'utf8'), context);
context.initializePublicDonorSession();
setImmediate(async () => {
  const bar = nav.next;
  assert.equal(bar.hidden, true);
  authCallback('SIGNED_IN', { user: { email: 'donor@example.test', user_metadata: { full_name: 'Test Donor' } } });
  assert.equal(bar.hidden, false);
  assert.equal(bar.children[0].textContent, 'Signed in as Test Donor');
  assert.equal(link.textContent, 'Manage your account');
  await bar.children[2].click();
  assert.equal(signOutArgs.scope, 'local');
  assert.equal(bar.hidden, true);
  assert.equal(link.textContent, 'Create an account or sign in');
  console.log('Public donor session checks passed.');
});
