const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const fields = {
  donorSelection: { value: '__new__' },
  donationDonorSearch: { value: '  Juan Dela Cruz  ' },
  donorName: { value: '' },
  newDonorGroup: {},
  donorPublicRecognitionLabel: {},
  donorPublicRecognition: { checked: true },
};
const context = vm.createContext({
  console, URL, URLSearchParams,
  document: { addEventListener() {}, getElementById: id => fields[id] || null },
  window: {}, sessionStorage: { getItem: () => null },
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../javascript/script.js'), 'utf8'), context);
const choose = () => vm.runInContext('handleDonationDonorSelection()', context);

choose();
assert.equal(fields.donorName.value, 'Juan Dela Cruz');
assert.equal(fields.donationDonorSearch.value, '  Juan Dela Cruz  ');
assert.equal(fields.newDonorGroup.hidden, false);
assert.equal(fields.donorName.required, true);

fields.donorName.value = 'Juan Corrected';
fields.donorSelection.value = '__anonymous__';
choose();
assert.equal(fields.donationDonorSearch.value, '  Juan Dela Cruz  ');
assert.equal(fields.donorPublicRecognition.checked, false);
fields.donorSelection.value = '__new__';
choose();
assert.equal(fields.donorName.value, 'Juan Corrected');

fields.donorSelection.value = '12';
choose();
assert.equal(fields.donationDonorSearch.value, '  Juan Dela Cruz  ');
assert.equal(fields.newDonorGroup.hidden, true);
console.log('PASS: donor selection preserves the search and entered name.');
