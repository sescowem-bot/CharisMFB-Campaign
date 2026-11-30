import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';

const port=Number(process.env.SMOKE_PORT||3107);
const base=`http://127.0.0.1:${port}`;
const server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',String(port)],{
 stdio:'pipe',
 env:{
  ...process.env,
  SINGLE_COMPANY_ORG_ID:'20000000-0000-4000-8000-000000000001',
  NEXT_PUBLIC_SUPABASE_URL:'',
  NEXT_PUBLIC_SUPABASE_ANON_KEY:'',
  NEXT_TELEMETRY_DISABLED:'1'
 }
});
let logs='';
server.stdout.on('data',b=>logs+=b);
server.stderr.on('data',b=>logs+=b);

try {
 let ready=false;
 for(let i=0;i<100;i++){
  try{const response=await fetch(base+'/api/health');if(response.ok){ready=true;break;}}catch{}
  await new Promise(resolve=>setTimeout(resolve,200));
 }
 assert.ok(ready,'Production server did not start: '+logs);

 const security=await fetch(base+'/');
 const policy=security.headers.get('content-security-policy')||'';
 const nonce=policy.match(/'nonce-([^']+)'/)?.[1];
 assert.ok(nonce,'CSP nonce is present');
 assert.ok(!policy.includes('unsafe-eval'),'CSP does not allow unsafe eval');
 assert.equal(security.headers.get('x-content-type-options'),'nosniff');
 assert.equal(security.headers.get('x-frame-options'),'DENY');
 assert.equal(security.headers.get('referrer-policy'),'no-referrer');
 assert.equal(security.headers.get('x-powered-by'),null);
 const html=await security.text();
 assert.ok(html.includes('nonce="'+nonce+'"'),'Server scripts use the request nonce');
 for(const tag of html.matchAll(/<script\\b([^>]*)>/g))assert.ok(tag[1].includes('nonce="'+nonce+'"'),'Every initial server script is nonced');
 const second=await fetch(base+'/');
 assert.notEqual(second.headers.get('content-security-policy'),policy,'Nonce changes per request');

 const publicPaths=['/','/login','/privacy','/terms','/cookies','/acceptable-use','/faq','/unsubscribe','/setup-required'];
 for(const path of publicPaths){
  const response=await fetch(base+path);
  assert.equal(response.status,200,path);
 }
 for(const path of ['/dashboard','/dashboard/communications/history','/admin','/admin/providers']){
  const response=await fetch(base+path,{redirect:'manual'});
  assert.equal(response.status,307,path);
  assert.ok(response.headers.get('location').includes('/setup-required'),path+' is safely gated until Supabase is configured');
 }
 const health=await fetch(base+'/api/health');
 assert.equal(health.status,200);
 assert.equal((await health.json()).status,'ok');
 const worker=await fetch(base+'/api/worker/delivery',{method:'POST'});
 assert.equal(worker.status,401,'Delivery worker rejects unauthenticated requests');
 const invalid=await fetch(base+'/api/email/unsubscribe?token=invalid',{method:'POST'});
 assert.equal(invalid.status,400,'Invalid unsubscribe tokens are rejected');
 const report=await fetch(base+'/api/reports/campaigns');
 assert.ok([401,503].includes(report.status),'Campaign reports fail closed without a verified staff session or Supabase configuration');
 assert.equal(report.headers.get('cache-control'),'private, no-store');
 console.log(`${publicPaths.length} current public/setup routes passed; 4 protected pages safely gated; worker auth, unsubscribe validation, report access, CSP and security headers passed.`);
} finally {
 server.kill('SIGTERM');
}
