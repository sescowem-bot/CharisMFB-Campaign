import test from 'node:test';
import assert from 'node:assert/strict';
import {sendQueuedEmail} from '../lib/delivery/transport.ts';
import {designSchema} from '../lib/campaign/design.ts';
import {bearerMatches,brevoEvent,resendEvent,sendbyteEvent} from '../lib/delivery/events.ts';
import {createHmac} from 'node:crypto';
import {Webhook} from 'svix';
const input={provider:'resend',key:'private-secret',id:'40000000-0000-4000-8000-000000000001',name:'Example',from:'hello@mail.example.com',replyTo:'reply@example.com',domain:'mail.example.com',to:'recipient@example.com',subject:'Update',html:'<p>Update</p>',unsubscribe:'https://app.example.com/api/email/unsubscribe?token=token'};
test('queued send carries stable idempotency and one-click unsubscribe headers',async()=>{
 let request;const result=await sendQueuedEmail(input,async(url,options)=>{request={url,options};return Response.json({id:'message-id'});});
 assert.equal(result.status,'accepted');assert.equal(request.options.headers['Idempotency-Key'],'charis-campaign-'+input.id+'-0');
 const body=JSON.parse(request.options.body);assert.equal(body.headers['List-Unsubscribe-Post'],'List-Unsubscribe=One-Click');assert.deepEqual(body.to,['recipient@example.com']);
});
test('only an explicit 429 retries; timeouts and 5xx are unknown without blind retries',async()=>{
 let calls=0;
 for(const [status,expected] of [[429,'retry'],[400,'failed'],[401,'failed'],[408,'unknown'],[500,'unknown']]){
  const result=await sendQueuedEmail(input,async()=>{calls++;return Response.json({message:'private-secret'},{status});});assert.equal(result.status,expected);assert.ok(!result.reason.includes('private-secret'));
 }
 assert.equal(calls,5);assert.equal((await sendQueuedEmail(input,async()=>{throw new Error('Timeout');})).status,'unknown');
});
test('Brevo delivery uses one recipient, normalized message ID and fixed endpoint',async()=>{
 let body;const result=await sendQueuedEmail({...input,provider:'brevo'},async(url,options)=>{assert.equal(url,'https://api.brevo.com/v3/smtp/email');body=JSON.parse(options.body);return Response.json({messageId:'<brevo-id>'});});
 assert.equal(result.message,'brevo-id');assert.equal(body.headers['X-Mailin-custom'],'charis_delivery='+input.id);
});
test('worker and Brevo bearer secrets reject missing and incorrect values',()=>{
 const secret='s'.repeat(40);assert.ok(bearerMatches('Bearer '+secret,secret));assert.equal(bearerMatches('Bearer wrong',secret),false);assert.equal(bearerMatches(null,secret),false);assert.equal(bearerMatches('Bearer short','short'),false);
});
test('Brevo normalizes event names and replay keys',()=>{
 const payload=JSON.stringify({event:'hard_bounce','message-id':'<message>',ts_event:1700000000});const event=brevoEvent(payload);
 assert.equal(event.type,'bounce');assert.equal(event.message,'message');assert.equal(event.key,brevoEvent(payload).key);assert.equal(brevoEvent(JSON.stringify({event:'unsupported','message-id':'message',ts:1700000000})),null);
});
test('Resend verifies original signed bytes and rejects tampering',()=>{
 const secret='whsec_'+Buffer.from('secret-for-webhook-test-32-bytes!!').toString('base64');const webhook=new Webhook(secret);const id='msg_test';const time=new Date();
 const raw=JSON.stringify({type:'email.delivered',created_at:time.toISOString(),data:{email_id:'email-id'}});const signature=webhook.sign(id,time,raw);
 const headers=new Headers({'svix-id':id,'svix-timestamp':String(Math.floor(time.getTime()/1000)),'svix-signature':signature});
 assert.equal(resendEvent(raw,headers,secret).type,'delivered');assert.throws(()=>resendEvent(raw+' ',headers,secret));
});

test('SendByte campaign delivery uses a stable idempotency key and unsubscribe URL',async()=>{
 const sendbyteInput={...input,provider:'sendbyte',key:'sendbyte-secret'};
 let req;const result=await sendQueuedEmail(sendbyteInput,async(url,options)=>{req={url,options};return Response.json({id:'sendbyte-message'});});
 assert.equal(result.status,'accepted');assert.equal(req.url,'https://api.sendbyte.africa/v1/emails');
 assert.equal(req.options.headers.Authorization,'Bearer sendbyte-secret');
 assert.equal(req.options.headers['X-SendByte-Idempotency-Key'],undefined);
 const body=JSON.parse(req.options.body);assert.deepEqual(body.to,[sendbyteInput.to]);assert.deepEqual(body.reply_to,[sendbyteInput.replyTo]);assert.equal(body.idempotency_key,'charis-campaign-'+sendbyteInput.id+'-0');assert.deepEqual(body.tracking,{opens:true,clicks:true});assert.equal(body.list_unsubscribe.url,sendbyteInput.unsubscribe);
});
test('SendByte webhook signatures authenticate the original body and reject tampering',()=>{
 const secret='sendbyte-webhook-secret-which-is-long-enough',timestamp=Math.floor(Date.now()/1000);
 const raw=JSON.stringify({id:'evt_1',type:'email.delivered',created_at:new Date().toISOString(),data:{email_id:'sendbyte-message'}});
 const signature=createHmac('sha256',secret).update(timestamp+'.'+raw).digest('hex');
 const headers=new Headers({'sendbyte-signature':`t=${timestamp},v1=${signature}`});
 assert.equal(sendbyteEvent(raw,headers,secret).type,'delivered');
 const clickRaw=JSON.stringify({id:'evt_click',type:'email.clicked',created_at:new Date().toISOString(),data:{email_id:'sendbyte-message',url:'https://example.com'}});
 const clickSignature=createHmac('sha256',secret).update(timestamp+'.'+clickRaw).digest('hex');
 assert.equal(sendbyteEvent(clickRaw,new Headers({'sendbyte-signature':`t=${timestamp},v1=${clickSignature}`}),secret).type,'clicked');
 assert.throws(()=>sendbyteEvent(raw+' ',headers,secret));
});

test('email attachments are encoded for SendByte, Resend and Brevo without exposing storage URLs',async()=>{
 const attachments=[{filename:'statement.pdf',content:Buffer.from('%PDF-test').toString('base64'),content_type:'application/pdf'}];
 for(const provider of ['sendbyte','resend','brevo']){
  let body;
  const result=await sendQueuedEmail({...input,provider,key:'provider-test-key',attachments},async(_url,options)=>{body=JSON.parse(options.body);return Response.json({id:'attachment-message'});});
  assert.equal(result.status,'accepted');
  const list=provider==='brevo'?body.attachment:body.attachments;
  assert.equal(list.length,1);
  assert.equal(provider==='brevo'?list[0].name:list[0].filename,'statement.pdf');
  assert.equal(list[0].content,attachments[0].content);
  assert.equal(JSON.stringify(body).includes('storage.googleapis.com'),false);
 }
});

test('campaign design validates attachment metadata and caps file count and size',()=>{
 const attachment={id:'40000000-0000-4000-8000-000000000002',file_name:'statement.pdf',mime_type:'application/pdf',bytes:1024};
 const design=designSchema.parse({version:'1',blocks:[{type:'paragraph',text:'A campaign message'}],attachments:[attachment]});
 assert.equal(design.attachments?.[0].file_name,'statement.pdf');
 assert.throws(()=>designSchema.parse({version:'1',blocks:[{type:'paragraph',text:'A campaign message'}],attachments:Array.from({length:4},(_,i)=>({...attachment,id:`40000000-0000-4000-8000-00000000000${i+2}`}))}));
 assert.throws(()=>designSchema.parse({version:'1',blocks:[{type:'paragraph',text:'A campaign message'}],attachments:[{...attachment,bytes:3*1024*1024}]}));
});
