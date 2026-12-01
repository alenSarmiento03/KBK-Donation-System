const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const els = new Map();
function el(id) { if (!els.has(id)) els.set(id,{value:'',textContent:'',dataset:{},hidden:false,disabled:false,files:[],listeners:{},addEventListener(n,f){this.listeners[n]=f;},dispatchEvent(){},videoWidth:640,videoHeight:480}); return els.get(id); }
let stopped=0, authHandler, blank=true;
const track={stop(){stopped++;}};
const stream={getTracks(){return [track];}};
const auth={onAuthStateChange(cb){authHandler=cb;},getSession:async()=>({data:{session:{user:{user_metadata:{}}}}})};
const context={document:{getElementById:el,createElement(){return {getContext(){return {drawImage(){},getImageData(){return {data: new Uint8Array(32*32*4).fill(blank?0:180)};}}},toBlob(cb){cb({size:100});}}}},navigator:{mediaDevices:{getUserMedia:async()=>stream}},window:{KBK_SUPABASE_CONFIG:{url:'https://example.test',anonKey:'test',onlineDonationEnabled:true},supabase:{createClient:()=>({auth})},addEventListener(){}},File:class{constructor(parts,name,opts){this.size=parts[0].size;this.name=name;this.type=opts.type;}},console};
vm.runInNewContext(fs.readFileSync('javascript/donation-submit.js','utf8'),context);
setImmediate(async()=>{try{
  await el('openSelfieCamera').listeners.click();
  assert.equal(el('selfieCameraPreview').hidden,false);
  el('captureSelfie').listeners.click();
  assert.match(el('selfieCameraStatus').textContent,/appears blank/);
  assert.equal(stopped,0);
  blank=false;
  el('captureSelfie').listeners.click();
  assert.match(el('selfieCameraStatus').textContent,/Selfie captured/);
  assert.equal(stopped,1);
  await el('openSelfieCamera').listeners.click();
  authHandler('SIGNED_OUT',null);
  assert.equal(stopped,2);
  assert.equal(el('onlineDonationForm').hidden,true);
  console.log('Camera opens only on request, captures, and stops on sign-out.');
}catch(e){console.error(e);process.exitCode=1;}});
