const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const elements = new Map();
const context = vm.createContext({
    console, URL, URLSearchParams,
    document: { addEventListener() {}, getElementById: id => elements.get(id) || null },
    window: {}, sessionStorage: { getItem: () => null }
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../javascript/script.js'), 'utf8'), context);
const run = code => vm.runInContext(code, context);
const payload = '\"><img src=x onerror=alert(1)><svg onload=alert(2)>';
context.attack = payload;
const table = { innerHTML: '', querySelectorAll: () => [] };
elements.set('adminTableBody', table);
run(`getUserRole = () => 'admin'; getDonationDonorName = d => d.donor;
renderAdminTable([{id: attack, donor: attack, type: 'cash', amount: 10,
date: '2026-11-07', category: attack, status: 'verified', proof: {dataUrl: 'javascript:alert(1)'}}]);`);
assert(!table.innerHTML.includes('<img'));
assert(!table.innerHTML.includes('<svg'));
assert(!table.innerHTML.includes('javascript:'));
assert(table.innerHTML.includes('&lt;img'));
assert(table.innerHTML.includes('DON-INVALID'));
elements.set('publicCampaignProgress', table);
run(`getProjects = () => [{id: 1, name: attack, description: attack, status: 'Active', budget: 100}];
renderPublicCampaignProgress([]);`);
assert(!table.innerHTML.includes('<img'));
assert(table.innerHTML.includes('&lt;img'));
elements.set('publicFeedbackTableBody', table);
run(`remoteFeedbackMessages = [{id: 1, name: attack, contact: 'test@example.com', subject: attack, message: attack, status: 'New'}]; renderPublicFeedback();`);
assert(!table.innerHTML.includes('<img'));
assert(table.innerHTML.includes('&lt;img'));
for (const value of ['javascript:alert(1)', 'data:text/html;base64,PHNjcmlwdD4=', 'data:image/svg+xml;base64,PHN2Zz4=', 'https://example.com/proof.html']) {
    context.url = value;
    assert.equal(run('safeLegacyReceiptUrl(url)'), '');
}
context.url = 'data:image/png;base64,aGVsbG8=';
assert.equal(run('safeLegacyReceiptUrl(url)'), context.url);
context.url = "' OR 1=1 --";
assert.equal(run('donationReference(url)'), 'DON-INVALID');
assert.equal(run('donationReference(42)'), 'DON-0042');
console.log('PASS: admin donation, public campaign, inbox XSS rendering; dangerous receipt URLs; malformed IDs.');
