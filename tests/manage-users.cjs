const assert = require('node:assert/strict');
const fs = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
let handler, role = 'admin', targetRole = null, deleted = false, created = null, sent = false;
const targetId = '00000000-0000-4000-8000-000000000001';
const service = {
  auth: { getUser: async () => ({ data: { user: { id: 'actor' } } }), resend: async () => { sent = true; return { error: null }; }, admin: {
    createUser: async (input) => { created = input; return { data: { user: { id: targetId, email_confirmed_at: null } }, error: null }; },
    listUsers: async () => ({ data: { users: [{ id: targetId, email: 'user@example.test', user_metadata: { full_name: '<test>' }, created_at: '2026-01-01' }] } }),
    deleteUser: async () => { deleted = true; return {}; },
    getUserById: async () => ({ data: { user: { user_metadata: {} } } }),
    updateUserById: async () => ({})
  } },
  from: () => ({ select() { return this; }, eq(key) { this.key = key; return this; }, async maybeSingle() { return this.key === 'user_id' && !this.seen++ ? { data: { role, active: true } } : { data: targetRole ? { role: targetRole } : null }; }, async in() { return { data: [], error: null }; }, seen: 0 })
};
// Actor and target lookups use separate builders.
let queryCount = 0;
service.from = () => ({ select() { return this; }, eq() { return this; }, async maybeSingle() { return ++queryCount % 2 ? { data: { role, active: true } } : { data: targetRole ? { role: targetRole } : null }; }, async in() { return { data: [], error: null }; } });
const code = stripTypeScriptTypes(fs.readFileSync('supabase/functions/manage-users/index.ts', 'utf8')).replace(/^import .*;$/m, '');
new Function('Deno', 'createClient', code)({ env: { get: () => 'configured' }, serve: fn => { handler = fn; } }, () => service);
async function request(body) { queryCount = 0; const r = await handler(new Request('https://example.test', { method: 'POST', headers: { authorization: 'Bearer x' }, body: JSON.stringify(body) })); return [r.status, await r.json()]; }
(async () => {
  role = 'staff'; assert.equal((await request({ action: 'list' }))[0], 403);
  assert.equal((await request({ action: 'create', name: 'Sample Person', phone: '09171234567', email: 'user@example.test', password: 'validpass', consent: true }))[0], 403); assert.equal(created, null);
  role = 'admin'; let [status, result] = await request({ action: 'list' }); assert.equal(status, 200); assert.equal(result.users[0].role, 'donor');
  assert.equal((await request({ action: 'create', name: 'Sample Person', phone: '09171234567', email: 'user@example.test', password: 'validpass', consent: false }))[0], 400); assert.equal(created, null);
  [status, result] = await request({ action: 'create', name: 'Sample Person', phone: '09171234567', email: 'user@example.test', password: 'validpass', consent: true });
  assert.equal(status, 201); assert.equal(result.confirmation_sent, true); assert.equal(created.email_confirm, false); assert.equal(sent, true);
  targetRole = 'admin'; assert.equal((await request({ action: 'delete', id: targetId }))[0], 403); assert.equal(deleted, false);
  targetRole = null; assert.equal((await request({ action: 'edit', id: targetId, name: 'A', email: 'bad', phone: '1' }))[0], 400);
  assert.equal((await request({ action: 'delete', id: targetId }))[0], 200); assert.equal(deleted, true);
  console.log('User management authorization, role protection and validation passed.');
})().catch(e => { console.error(e); process.exitCode = 1; });
