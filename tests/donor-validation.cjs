const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const elements = new Map();
function element(id) { if (!elements.has(id)) elements.set(id,{value:'',textContent:'',dataset:{},listeners:{},hidden:false,addEventListener(n,f){this.listeners[n]=f;},setAttribute(){},removeAttribute(){},focus(){}});return elements.get(id); }
let calls=0;
const auth={onAuthStateChange(){},getSession:async()=>({data:{session:null}}),signUp:async()=>{calls++;return {data:{session:null}};},updateUser:async()=>{calls++;return {error:null};}};
const context={document:{getElementById:element},window:{KBK_SUPABASE_CONFIG:{url:'https://example.test',anonKey:'test'},supabase:{createClient:()=>({auth})}},location:{href:'https://example.test/donor-account.html'},URL};
vm.runInNewContext(fs.readFileSync('javascript/donor-account.js','utf8'),context);
(async()=>{
 element('signUpTab').listeners.click();
 element('signupName').value='123'; element('signupPhone').value='abc'; element('accountEmail').value='bad'; element('accountPassword').value='short';
 await element('accountForm').listeners.submit({preventDefault(){}});
 assert.equal(calls,0); assert.match(element('signupNameError').textContent,/letters/); assert.match(element('signupPhoneError').textContent,/valid phone/); assert.match(element('accountEmailError').textContent,/valid email/); assert.match(element('accountPasswordError').textContent,/8 characters/);
 element('signupName').value='José Dela Cruz'; element('signupPhone').value='+63 917 123 4567'; element('accountEmail').value='donor@example.org'; element('accountPassword').value='correct-password';
 await element('accountForm').listeners.submit({preventDefault(){}}); assert.equal(calls,1);
 element('profileName').value=''; element('profilePhone').value='123'; await element('profileForm').listeners.submit({preventDefault(){}}); assert.equal(calls,1); assert.match(element('profileMessage').textContent,/correct/);
 console.log('Donor signup and profile validation passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
