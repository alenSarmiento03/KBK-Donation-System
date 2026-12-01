const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
let args, opened;
const context = vm.createContext({console, URL, URLSearchParams, document:{addEventListener(){},getElementById(){return null;}}, sessionStorage:{getItem(){return null;}}, window:{open(){return {opener: {}, location:{replace(url){opened=url;}}, close(){}};}}});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../javascript/script.js'), 'utf8'), context);
context.mockStorage = {storage:{from(){return {async createSignedUrl(...values){args=values;return {data:{signedUrl:'https://example.test/private'},error:null};}};}}};
vm.runInContext("getUserRole = () => 'admin'; supabaseClient = mockStorage", context);
(async () => {
  const receiptPath = 'expenses/5/12345678-1234-1234-1234-123456789abc.jpg';
  await vm.runInContext(`openExpenseReceipt('${receiptPath}')`, context);
  assert.equal(args[0], receiptPath);
  assert.equal(args[1], 60);
  assert.equal(args.length, 2, 'Viewing should not force a download');
  assert.equal(opened, 'https://example.test/private');
  await assert.rejects(vm.runInContext("openExpenseReceipt('expenses/5/not-a-receipt.jpg')", context));
  console.log('Expense receipt opens using an inline short-lived signed URL.');
})().catch(err => {console.error(err); process.exitCode=1;});
