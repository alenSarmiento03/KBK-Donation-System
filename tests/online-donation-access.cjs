const assert = require('node:assert/strict');
const fs = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const { webcrypto } = require('node:crypto');

function handlerFor(path, env) {
  let handler;
  const source = stripTypeScriptTypes(fs.readFileSync(path, 'utf8')).replace(/^import .*;$/m, '');
  const deno = { env: { get: (key) => env[key] }, serve: (fn) => { handler = fn; } };
  const createClient = () => ({ auth: { getUser: async () => ({ data: { user: null }, error: new Error('invalid') }) } });
  new Function('Deno', 'createClient', 'crypto', source)(deno, createClient, webcrypto);
  return handler;
}

(async () => {
  const url = 'https://example.test';
  const submit = handlerFor('supabase/functions/online-donation-submit/index.ts', { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: 'test' });
  assert.equal((await submit(new Request(url, { method: 'POST' }))).status, 503);
  const enabled = handlerFor('supabase/functions/online-donation-submit/index.ts', { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: 'test', ONLINE_DONATION_SUBMISSION_ENABLED: 'true' });
  assert.equal((await enabled(new Request(url, { method: 'POST' }))).status, 401);
  assert.equal((await enabled(new Request(url, { method: 'POST', headers: { authorization: 'Bearer invalid' } }))).status, 401);
  const review = handlerFor('supabase/functions/online-donation-review/index.ts', { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: 'test' });
  assert.equal((await review(new Request(url, { method: 'POST' }))).status, 401);
  assert.equal((await review(new Request(url, { method: 'POST', headers: { authorization: 'Bearer invalid' } }))).status, 401);
  const cleanup = handlerFor('supabase/functions/online-donation-cleanup/index.ts', { ONLINE_DONATION_CLEANUP_SECRET: 'secret' });
  assert.equal((await cleanup(new Request(url, { method: 'POST', headers: { 'x-cleanup-secret': 'wrong' } }))).status, 401);
  console.log('Online donation access checks passed.');
})().catch((error) => { console.error(error); process.exitCode = 1; });
