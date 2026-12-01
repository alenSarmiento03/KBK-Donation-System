const assert = require('node:assert/strict');
const fs = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const { webcrypto } = require('node:crypto');

function buildHandler(path, env, service) {
  let handler;
  const code = stripTypeScriptTypes(fs.readFileSync(path, 'utf8')).replace(/^import .*;$/m, '');
  new Function('Deno', 'createClient', 'crypto', code)(
    { env: { get: (key) => env[key] }, serve: (fn) => { handler = fn; } },
    () => service, webcrypto,
  );
  return handler;
}

(async () => {
  const stored = [];
  const entries = [];
  const service = {
    auth: { getUser: async () => ({ data: { user: { id: 'user-1', email_confirmed_at: '2026-01-01' } }, error: null }) },
    rpc: async () => ({ data: true, error: null }),
    storage: { from: () => ({ upload: async (path) => { stored.push(path); return { error: null }; }, remove: async () => ({ error: null }) }) },
    from: (table) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { data: [{ id: 12, name: 'Active campaign', status: 'Active' }, { id: 13, status: 'Archived' }] }, error: null }) }) }),
      insert: async (row) => { entries.push({ table, row }); return { error: null }; },
      update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
    }),
  };
  const submit = buildHandler('supabase/functions/online-donation-submit/index.ts', { ONLINE_DONATION_SUBMISSION_ENABLED: 'true', SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'test' }, service);
  const form = new FormData();
  form.set('donor_name', 'Test Donor'); form.set('donation_type', 'cash'); form.set('amount', '50.00'); form.set('consent', 'yes');
  const image = new File([new Uint8Array([0xff, 0xd8, 0xff, 0x00])], 'test.jpg', { type: 'image/jpeg' });
  form.set('id_image', image); form.set('selfie', image); form.set('proof', image);
  const request = new Request('https://example.test', { method: 'POST', headers: { authorization: 'Bearer test' }, body: form });
  const response = await submit(request);
  assert.equal(response.status, 201);
  assert.equal(stored.length, 3);
  assert.equal(entries.filter((entry) => entry.table === 'kbk_online_donation_private_files').length, 3);
  assert.equal(entries[0].row.status, 'uploading');
  form.set('campaign_project_id', '12');
  assert.equal((await submit(new Request('https://example.test', { method: 'POST', headers: { authorization: 'Bearer test' }, body: form }))).status, 201);
  assert.equal(entries.filter(entry => entry.table === 'kbk_online_donation_submissions').at(-1).row.campaign_project_id, 12);
  form.set('campaign_project_id', '13');
  assert.equal((await submit(new Request('https://example.test', { method: 'POST', headers: { authorization: 'Bearer test' }, body: form }))).status, 400);
  form.set('campaign_project_id', 'invalid');
  assert.equal((await submit(new Request('https://example.test', { method: 'POST', headers: { authorization: 'Bearer test' }, body: form }))).status, 400);
  const invalid = new FormData();
  invalid.set('donor_name', 'Test Donor'); invalid.set('donation_type', 'cash'); invalid.set('amount', '50'); invalid.set('consent', 'yes');
  invalid.set('id_image', new File(['not an image'], 'test.jpg', { type: 'image/jpeg' })); invalid.set('selfie', image); invalid.set('proof', image);
  assert.equal((await submit(new Request('https://example.test', { method: 'POST', headers: { authorization: 'Bearer test' }, body: invalid }))).status, 400);
  const removed = [];
  const filters = [];
  const cleanupService = {
    storage: { from: () => ({ remove: async (paths) => { removed.push(...paths); return { error: null }; } }) },
    from: (table) => {
      const chain = { select() { return this; }, lt(key, value) { filters.push([key, value]); return this; }, is() { return this; }, eq() { return this; }, in() { return this; },
        limit: async () => ({ data: filters.length === 1 ? [{ id: 'reviewed-test' }] : [], error: null }),
        update() { return this; },
        then(resolve) { resolve(table === 'kbk_online_donation_private_files' ? { data: [{ kind: 'id', storage_path: 'test/id' }, { kind: 'selfie', storage_path: 'test/selfie' }], error: null } : { error: null }); },
      };
      return chain;
    },
  };
  const cleanup = buildHandler('supabase/functions/online-donation-cleanup/index.ts', { ONLINE_DONATION_CLEANUP_SECRET: 'secret', SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'test' }, cleanupService);
  const cleanResponse = await cleanup(new Request('https://example.test', { method: 'POST', headers: { 'x-cleanup-secret': 'secret' } }));
  assert.equal(cleanResponse.status, 200);
  assert.deepEqual(removed, ['test/id', 'test/selfie']);
  assert.equal(filters[0][0], 'reviewed_at');
  const cutoffAge = Date.now() - new Date(filters[0][1]).getTime();
  assert.ok(cutoffAge >= 30 * 86400 * 1000 && cutoffAge < 30 * 86400 * 1000 + 10000);
  console.log('Online donation submission checks passed.');
})().catch((error) => { console.error(error); process.exitCode = 1; });
