const assert = require('node:assert/strict');
const fs = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');

async function run(action, configured, providerStatus = 200) {
  let handler, status = 'pending', sent = [];
  const env = { SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'service', ...(configured ? { RESEND_API_KEY: 'key', KBK_NOTIFICATION_FROM: 'KBK <donations@example.test>' } : {}) };
  const service = {
    auth: { getUser: async () => ({ data: { user: { id: 'admin' } } }), admin: { getUserById: async () => ({ data: { user: { email: 'donor@example.test', email_confirmed_at: '2026-01-01' } } }) } },
    from(table) {
      const chain = { select() { return this; }, eq() { return this; }, is() { return this; }, update(row) { status = row.status; return this; },
        async maybeSingle() { return table === 'kbk_profiles' ? { data: { role: 'admin', active: true } } : status === 'pending' ? { data: { id: '00000000-0000-4000-8000-000000000001', user_id: 'donor', status, donation_type: 'in-kind' } } : { data: { id: 'saved' } }; } };
      return chain;
    }
  };
  const code = stripTypeScriptTypes(fs.readFileSync('supabase/functions/online-donation-review/index.ts', 'utf8')).replace(/^import .*;$/m, '');
  new Function('Deno', 'createClient', 'fetch', code)(
    { env: { get: key => env[key] }, serve: fn => { handler = fn; } }, () => service,
    async (url, options) => { sent.push(JSON.parse(options.body)); return new Response('', { status: providerStatus }); }
  );
  const response = await handler(new Request('https://example.test', { method: 'POST', headers: { authorization: 'Bearer admin' }, body: JSON.stringify({ id: '00000000-0000-4000-8000-000000000001', action }) }));
  return { response, data: await response.json(), sent, status };
}
(async () => {
  let result = await run('approve', true);
  assert.equal(result.status, 'reviewing'); assert.equal(result.data.notification, 'sent');
  assert.match(result.sent[0].text, /does not yet mean/);
  result = await run('reject', true);
  assert.equal(result.status, 'rejected'); assert.equal(result.data.notification, 'sent');
  assert.match(result.sent[0].text, /could not approve/);
  result = await run('approve', false);
  assert.equal(result.status, 'reviewing'); assert.equal(result.data.notification, 'not_sent'); assert.equal(result.sent.length, 0);
  result = await run('reject', true, 500);
  assert.equal(result.status, 'rejected'); assert.equal(result.data.notification, 'not_sent');
  console.log('Donation review notifications: approve, reject and provider failures passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
