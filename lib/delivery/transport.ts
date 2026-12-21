import type {Provider} from '../email/validation.ts';
import {mailbox,senderName,matchesDomain} from '../email/validation.ts';
export type SendResult={status:'accepted'|'failed'|'unknown'|'retry';message?:string;reason:string};
export async function sendQueuedEmail(input:{provider:Provider;key:string;campaignId?:string;id:string;name:string;from:string;replyTo:string;domain:string;to:string;cc?:string[];bcc?:string[];subject:string;html:string;attachments?:{filename:string;content:string;content_type:string}[];unsubscribe?:string;attempt?:number},transport:typeof fetch=fetch):Promise<SendResult>{
 if(!input.key)throw new Error('Provider key missing');
 if(!matchesDomain(input.from,input.domain))throw new Error('Sender domain mismatch');
 const name=senderName(input.name),from=mailbox(input.from),to=mailbox(input.to),replyTo=mailbox(input.replyTo);
 if(!input.subject.trim()||input.subject.length>200||/[\r\n]/.test(input.subject))throw new Error('Invalid subject');
 const cc=(input.cc||[]).map(mailbox),bcc=(input.bcc||[]).map(mailbox);
 const unsubscribe=input.unsubscribe?new URL(input.unsubscribe):null;
 if(unsubscribe&&unsubscribe.protocol!=='https:')throw new Error('HTTPS unsubscribe URL required');
 const attempt=Math.max(0,Math.floor(input.attempt||0));
 const idempotencyKey=`charis-campaign-${input.id}-${attempt}`;
 const attachments=input.attachments||[];
 const body=input.provider==='sendbyte'?{from:`${name} <${from}>`,to:[to],...(cc.length?{cc}:{}),...(bcc.length?{bcc}:{}),reply_to:[replyTo],subject:input.subject,html:input.html,...(attachments.length?{attachments:attachments.map(file=>({filename:file.filename,content:file.content,content_type:file.content_type}))}:{}),tracking:{opens:true,clicks:true},idempotency_key:idempotencyKey,tags:['charis-campaign',input.campaignId||input.id],...(unsubscribe?{list_unsubscribe:{url:unsubscribe.href}}:{})}
 :input.provider==='resend'?{from:`${name} <${from}>`,to:[to],...(cc.length?{cc}:{}),...(bcc.length?{bcc}:{}),reply_to:replyTo,subject:input.subject,html:input.html,...(attachments.length?{attachments:attachments.map(file=>({filename:file.filename,content:file.content}))}:{}),headers:unsubscribe?{'List-Unsubscribe':`<${unsubscribe.href}>`,'List-Unsubscribe-Post':'List-Unsubscribe=One-Click'}:{},tags:[{name:'delivery_id',value:input.id}]}
 :{sender:{name,email:from},to:[{email:to}],...(cc.length?{cc:cc.map(email=>({email}))}:{}),...(bcc.length?{bcc:bcc.map(email=>({email}))}:{}),replyTo:{email:replyTo},subject:input.subject,htmlContent:input.html,...(attachments.length?{attachment:attachments.map(file=>({name:file.filename,content:file.content}))}:{}),headers:{...(unsubscribe?{'List-Unsubscribe':`<${unsubscribe.href}>`,'List-Unsubscribe-Post':'List-Unsubscribe=One-Click'}:{}),'X-Mailin-custom':`charis_delivery=${input.id}`}};
 const endpoint=input.provider==='sendbyte'?'https://api.sendbyte.africa/v1/emails':input.provider==='resend'?'https://api.resend.com/emails':'https://api.brevo.com/v3/smtp/email';
 const headers:Record<string,string>={'Content-Type':'application/json'};
 if(input.provider==='brevo')headers['api-key']=input.key;else headers.Authorization=`Bearer ${input.key}`;
 if(input.provider==='resend')headers['Idempotency-Key']=idempotencyKey;
 let response:Response;
 try{response=await transport(endpoint,{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(20000),cache:'no-store'});}catch{return {status:'unknown',reason:'network_outcome_unconfirmed'};}
 if(response.status===429)return {status:'retry',reason:'provider_rate_limit'};
 if(!response.ok){
  const failure=await response.json().catch(()=>null);
  const code=String(failure?.error?.code||'');
  if(response.status===403){
   console.error('[Charis delivery] Provider denied send request',{provider:input.provider,code:code||'unknown'});
   return {status:'failed',reason:'provider_http_403'};
  }
  if(code==='suppressed_recipient')return {status:'failed',reason:'provider_suppressed_recipient'};
  if(code==='validation_error')return {status:'failed',reason:'provider_validation_error'};
  if(code==='rate_limit_exceeded')return {status:'retry',reason:'provider_rate_limit'};
  if(code==='domain_not_verified')return {status:'failed',reason:'provider_domain_not_verified'};
  return {status:response.status>=500||response.status===408?'unknown':'failed',reason:`provider_http_${response.status}`};
 }
 const rawResult=await response.json().catch(()=>null),result=rawResult?.data??rawResult,message=String(result?.id??result?.messageId??'').replace(/^<|>$/g,'');
 if(!message||message.length>300)return {status:'unknown',reason:'acknowledgement_missing'};
 return {status:'accepted',message,reason:'provider_acknowledged'};
}
