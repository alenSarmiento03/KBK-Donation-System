const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const context = vm.createContext({ console, URL, URLSearchParams, document: { addEventListener() {} }, window: {}, sessionStorage: { getItem: () => null } });
vm.runInContext(fs.readFileSync('javascript/script.js', 'utf8'), context);
const balances = (donations, distributions) => context.calculateDonationBalances(donations, distributions);
const donations = [
  { type: 'cash', amount: 10000, status: 'verified', allocations: [{ amount: 3000 }] },
  { type: 'cash', amount: 1000, status: 'received' },
  { type: 'in-kind', item: 'Food packs', quantity: 100, unit: 'packs', status: 'completed' },
];
const distributions = [
  { kind: 'cash', cashAmount: 3000, status: 'Distributed' },
  { kind: 'cash', cashAmount: 2000, status: 'Planned' },
  { kind: 'in-kind', itemName: 'Food packs', itemUnit: 'packs', itemQuantity: 30, status: 'Completed' },
  { kind: 'in-kind', itemName: 'Food packs', itemUnit: 'packs', itemQuantity: 20, status: 'Planned' },
];
let result = balances(donations, distributions);
assert.equal(result.cashReceived, 10000);
assert.equal(result.cashDistributed, 3000);
assert.equal(result.cashPlanned, 2000);
assert.equal(result.cashAvailable, 7000);
assert.equal(result.items[0].available, 70);
assert.equal(result.items[0].planned, 20);
assert.equal(result.needsReview, false);
const separated = balances([
  { type: 'in-kind', item: 'Rice', quantity: 50, unit: 'packs', status: 'verified' },
  { type: 'in-kind', item: 'Vegetables', quantity: 50, unit: 'packs', status: 'verified' },
], [{ kind: 'in-kind', itemName: 'Vegetables', itemUnit: 'packs', itemQuantity: 20, status: 'Distributed' }]);
assert.equal(separated.items.find(item => item.name === 'Rice').available, 50);
assert.equal(separated.items.find(item => item.name === 'Vegetables').available, 30);
result = balances(donations, [{ status: 'Completed', itemAmount: 'unknown legacy value' }]);
assert.equal(result.needsReview, true);

(async () => {
  let saved = null;
  context.getDonations = () => donations;
  context.getDistributions = () => [];
  context.readStoredList = () => [];
  context.saveConfirmedList = async (_key, value) => { saved = value; };
  await context.saveDistributionRecords([{ kind: 'cash', cashAmount: 11000, status: 'Planned' }]);
  assert.equal(saved[0].status, 'Planned');
  await assert.rejects(context.saveDistributionRecords([{ kind: 'cash', cashAmount: 11000, status: 'Distributed' }]), /exceeds/);
  await assert.rejects(context.saveDistributionRecords([{ kind: 'in-kind', itemName: 'Food packs', itemUnit: 'packs', itemQuantity: 101, status: 'Completed' }]), /Not enough/);
  await context.saveDistributionRecords([{ kind: 'in-kind', itemName: 'Food packs', itemUnit: 'packs', itemQuantity: 30, status: 'Completed' }]);
  assert.equal(saved[0].itemQuantity, 30);
  console.log('Donation balance calculations and delivery validation passed.');
})().catch((error) => { console.error(error); process.exitCode = 1; });
