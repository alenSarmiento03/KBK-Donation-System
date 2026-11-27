const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { stripTypeScriptTypes } = require("node:module");

const source = stripTypeScriptTypes(
  fs.readFileSync("supabase/functions/notify-inbox/index.ts", "utf8"),
);
const secrets = {
  KBK_WEBHOOK_SECRET: "test-webhook-secret",
  RESEND_API_KEY: "test-provider-key",
  KBK_NOTIFICATION_EMAIL: "admin@example.test",
  KBK_NOTIFICATION_FROM: "KBK <notify@example.test>",
  KBK_INBOX_URL: "https://example.test/requests.html",
};
let handler;
let calls = [];
let providerStatus = 200;
let networkFailure = false;
const context = vm.createContext({
  Request,
  Response,
  URL,
  AbortSignal,
  console: { error() {} },
  Deno: {
    env: { get: (name) => secrets[name] },
    serve: (callback) => {
      handler = callback;
    },
  },
  fetch: async (url, options) => {
    calls.push({ url, options });
    if (networkFailure) throw new Error("network unavailable");
    return new Response("{}", { status: providerStatus });
  },
});
vm.runInContext(source, context);
const record = {
  id: 42,
  requester_name: "TEST LGU",
  contact: "test@example.test",
  assistance_type: "Food",
  quantity: "10 packs",
  description: "TEST ONLY assistance details",
  submitted_at: "2026-11-20T00:00:00Z",
};
const payload = { type: "INSERT", schema: "public", table: "kbk_assistance_requests", record };
const request = (body, secret = secrets.KBK_WEBHOOK_SECRET) =>
  new Request("https://example.test/notify-inbox", {
    method: "POST",
    headers: { "x-kbk-webhook-secret": secret, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
(async () => {
  assert.equal((await handler(new Request("https://example.test"))).status, 405);
  assert.equal((await handler(request(payload, "wrong-secret"))).status, 401);
  assert.equal(calls.length, 0);
  assert.equal((await handler(request(null))).status, 400);
  assert.equal((await handler(request({ ...payload, record: {} }))).status, 400);
  assert.equal((await handler(request({ ...payload, type: "UPDATE" }))).status, 200);
  assert.equal(calls.length, 0);
  assert.equal((await handler(request(payload))).status, 200);
  let email = JSON.parse(calls.at(-1).options.body);
  assert.equal(email.to[0], "admin@example.test");
  for (const value of Object.values(record))
    if (typeof value === "string") assert(email.text.includes(value));
  assert(email.text.includes(secrets.KBK_INBOX_URL));
  const key = calls.at(-1).options.headers["Idempotency-Key"];
  await handler(request(payload));
  assert.equal(calls.at(-1).options.headers["Idempotency-Key"], key);
  await handler(request({ ...payload, table: "kbk_public_feedback_messages" }));
  email = JSON.parse(calls.at(-1).options.body);
  assert(!email.text.includes(record.contact));
  assert(!email.text.includes(record.description));
  providerStatus = 429;
  assert.equal((await handler(request(payload))).status, 502);
  networkFailure = true;
  assert.equal((await handler(request(payload))).status, 503);
  delete secrets.RESEND_API_KEY;
  const count = calls.length;
  assert.equal((await handler(request(payload))).status, 500);
  assert.equal(calls.length, count);
  console.log(
    "PASS: notification authentication, payload checks, private recipient, assistance details, stable idempotency key, generic contact notices, provider failures, and missing configuration. No real emails sent.",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
