const assert = require('node:assert/strict');
const fs = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const { webcrypto } = require('node:crypto');
let handler, inserted = [], validAuth = false;
const values = { TURNSTILE_SECRET_KEY: 'secret', KBK_TURNSTILE_HOSTNAMES: 'example.test', SUPABASE_URL: 'https://supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'secret' };
async function fakeFetch(url, options) {
  if (url.endsWith('/auth/v1/user')) return validAuth ? Response.json({ id: 'user-123', is_anonymous: false }) : new Response('{}', { status: 401 });
  if (url.includes('siteverify')) return Response.json({ success: true, hostname: 'example.test' });
  if (url.includes('kbk_consume_submission_limit')) return Response.json(true);
  if (url.includes('/rest/v1/kbk_assistance_requests')) { inserted.push(JSON.parse(options.body)); return new Response(null, { status: 201 }); }
  throw new Error('Unexpected request');
}
const source = stripTypeScriptTypes(fs.readFileSync('supabase/functions/public-submit/index.ts', 'utf8'));
new Function('Deno', 'fetch', 'crypto', source)({ env: { get: key => values[key] }, serve: fn => { handler = fn; } }, fakeFetch, webcrypto);
const payload = { type: 'assistance', token: 'challenge', request: { requester_name: 'LGU Office', contact: 'office@example.test', assistance_type: 'Food', quantity: '2 packs', description: 'Please provide food packs.', lgu_attestation: true, owner_user_id: 'forged-user' } };
async function submit(account) { return handler(new Request('https://example.test', { method: 'POST', headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '192.0.2.1', Authorization: 'Bearer sample' }, body: JSON.stringify({ ...payload, account_required: account }) })); }
(async () => {
  assert.equal((await submit(false)).status, 200); assert.equal(inserted[0].owner_user_id, undefined);
  assert.equal((await submit(true)).status, 401); assert.equal(inserted.length, 1);
  validAuth = true; assert.equal((await submit(true)).status, 200); assert.equal(inserted[1].owner_user_id, 'user-123');
  console.log('Public submissions preserve guest access, reject invalid account tokens, and use the verified owner.');
})().catch(error => { console.error(error); process.exitCode = 1; });
