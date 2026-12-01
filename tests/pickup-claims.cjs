const assert = require('node:assert/strict');
const fs = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const source = fs.readFileSync('supabase/functions/pickup-claims/index.ts', 'utf8').replace(/^import .*;\r?\n/gm, '');
const code = stripTypeScriptTypes(source);
let handler, profile = { role: 'admin', active: true }, rpcCalls = [], ownerFilter = null, allowedIds = null;
const client = {
  auth: { getUser: async (token) => ({ data: { user: token === 'valid' ? { id: 'admin-id' } : null } }) },
  from: table => ({ select: () => {
    if (table === 'kbk_assistance_requests') return { eq(column, value) { if (column === 'owner_user_id') ownerFilter = value; return this; }, limit: async () => ({ data: ownerFilter === 'admin-id' ? [{ id: 5, status: 'Approved' }] : [] }) };
    if (table === 'kbk_pickup_claims') return { in(column, ids) { if (column === 'request_id') allowedIds = ids; return this; }, limit: async () => ({ data: [{ id: 'claim-id', request_id: 5, status: 'ready', token_hash: 'b'.repeat(64), expires_at: '2030-01-01', distribution_snapshot: { kind: 'in-kind', itemName: 'Rice', itemQuantity: 2, itemUnit: 'packs', beneficiaryName: 'private field' } }] }) };
    return { eq: () => ({ maybeSingle: async () => ({ data: profile }) }) };
  } }),
  rpc: async (name, args) => { rpcCalls.push({ name, args }); return { error: null }; },
};
const env = { get: (key) => key === 'KBK_PICKUP_TOKEN_SECRET' ? 's'.repeat(32) : 'configured' };
new Function('Deno', 'createClient', 'derivePickupToken', 'digestPickupToken', code)(
  { env, serve: fn => { handler = fn; } }, () => client, async () => 'a'.repeat(64), async value => value === 'a'.repeat(64) ? 'b'.repeat(64) : '',
);
async function send(body, token = 'valid') {
  return handler(new Request('https://example.invalid', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
}
(async () => {
  assert.equal((await send({ action: 'issue', requestId: 1, distributionId: 2 }, 'invalid')).status, 401);
  profile = { role: 'donor', active: true };
  assert.equal((await send({ action: 'issue', requestId: 1, distributionId: 2 })).status, 403);
  profile = { role: 'admin', active: true };
  assert.equal((await send({ action: 'issue', requestId: -1, distributionId: 2 })).status, 400);
  const issued = await send({ action: 'issue', requestId: 1, distributionId: 2 });
  assert.equal(issued.status, 200);
  assert.equal((await issued.json()).token, 'a'.repeat(64));
  assert.equal(rpcCalls[0].args.p_token_hash, 'b'.repeat(64));
  assert.equal(JSON.stringify(rpcCalls[0]).includes('a'.repeat(64)), false);
  assert.equal((await send({ action: 'confirm', token: 'invalid' })).status, 400);
  assert.equal((await send({ action: 'confirm', token: 'a'.repeat(64) })).status, 200);
  assert.equal(rpcCalls[1].name, 'kbk_confirm_pickup');
  profile = { role: 'donor', active: true };
  const owned = await send({ action: 'my-pickups' });
  const body = await owned.json();
  assert.equal(owned.status, 200); assert.equal(ownerFilter, 'admin-id'); assert.deepEqual(allowedIds, [5]);
  assert.equal(body.pickups[0].token, 'a'.repeat(64));
  assert.equal(body.pickups[0].support.beneficiaryName, undefined);
  console.log('Pickup admin authorization, token hashing and confirmation delegation passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
