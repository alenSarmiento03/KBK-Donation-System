const assert = require('node:assert/strict');
const fs = require('node:fs');
const ids = ['pickupPanel','pickupStatus','pickupVideo','pickupStopCamera','pickupCamera','pickupRequest','pickupDistribution','pickupRequestError','pickupDistributionError','pickupDistributionHint','pickupRefresh','pickupIssue','pickupIssued','pickupQr','pickupDownload','pickupToken','pickupScanCode','pickupScanCodeError','pickupDetails','pickupInspect','pickupDescription','pickupConfirm'];
const elements = Object.fromEntries(ids.map(id => [id, {
  id, value: '', textContent: '', hidden: false, disabled: false, options: [], dataset: {}, handlers: {},
  addEventListener(type, fn) { this.handlers[type] = fn; }, setAttribute(key, value) { this[key] = value; }, focus() { this.focused = true; },
  replaceChildren(...options) { this.options = options; this.value = ''; }, add(option) { this.options.push(option); },
  get selectedOptions() { return this.options.filter(option => option.value === this.value); },
  querySelector() { return { src: 'data:image/gif;base64,example' }; },
}]));
const calls = [];
const client = { functions: { invoke: async (_name, { body }) => {
  calls.push(body);
  if (body.action === 'issue') return { data: { token: 'a'.repeat(64), expiresAt: '2030-01-01T00:00:00Z' } };
  if (body.action === 'inspect') return { data: { requester: 'Test', kind: 'in-kind', itemQuantity: 2, itemUnit: 'packs', itemName: 'Rice', expiresAt: '2030-01-01T00:00:00Z' } };
  return { data: { ok: true } };
} } };
const requests = [{ id: 5, name: 'Test', type: 'Food', quantity: '2 packs', status: 'Approved' }];
const windowStub = { confirm: () => true, addEventListener() {}, KBKPickupQr: async () => 'data:image/png;base64,example' };
const doc = { getElementById: id => elements[id], createElement: () => ({}) };
const option = function (text, value) { this.textContent = text; this.value = value; };
const qr = () => ({ addData() {}, make() {}, createImgTag() { return '<img>'; } });
new Function('document','window','navigator','Option','supabaseClient','supabaseUser','getUserRole','loadAdminAssistanceRequests','remoteAssistanceRequests','getDistributions','qrcode', fs.readFileSync('javascript/pickup-admin.js','utf8'))(
  doc, windowStub, {}, option, client, { id: 'admin' }, () => 'admin', async () => {}, requests,
  () => [{ id: 7, assistanceRequestId: 5, status: 'Planned', beneficiaryName: 'Test', kind: 'in-kind', itemQuantity: 2, itemUnit: 'packs', itemName: 'Rice' }], qr,
);
const click = async id => elements[id].handlers.click({ currentTarget: elements[id] });
(async () => {
  await click('pickupIssue'); assert.match(elements.pickupRequestError.textContent, /Select/); assert.equal(calls.length, 0);
  await click('pickupRefresh'); assert.equal(elements.pickupRequest.options.length, 2);
  elements.pickupRequest.value = '5'; elements.pickupRequest.handlers.change();
  assert.equal(elements.pickupDistribution.disabled, false); elements.pickupDistribution.value = '7';
  await click('pickupIssue'); assert.equal(calls[0].action, 'issue'); assert.equal(elements.pickupIssued.hidden, false);
  await click('pickupInspect'); assert.match(elements.pickupScanCodeError.textContent, /Enter or scan/); assert.equal(calls.length, 1);
  elements.pickupScanCode.value = 'a'.repeat(64); await click('pickupInspect'); assert.equal(elements.pickupDetails.hidden, false);
  await click('pickupConfirm'); assert.equal(calls.at(-1).action, 'confirm'); assert.equal(elements.pickupDetails.hidden, true);
  await click('pickupCamera'); assert.match(elements.pickupStatus.textContent, /unavailable/);
  await click('pickupStopCamera'); assert.equal(elements.pickupVideo.hidden, true);
  assert.match(elements.pickupDownload.href, /^data:image\/png/);
  console.log('Pickup controls, input validation, QR download, and review-before-confirm passed with mocked services.');
})().catch(error => { console.error(error); process.exitCode = 1; });
