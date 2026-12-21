import 'server-only';
import {emailServiceDb,providerFor,refreshDomain} from '@/lib/email/server';
import {escapeHtml,mailbox} from '@/lib/email/validation';
import {sendQueuedEmail} from '@/lib/delivery/transport';
import type {Provider} from '@/lib/email/validation';
import {reservePreferenceLink} from '@/lib/preferences/tokens';
import {renderCampaign} from '@/lib/campaigns/render';
import {renderPigeonCampaign} from '@/lib/campaigns/render-pigeon';
import {parseSafePigeonDocument} from '@/lib/campaign/pigeon-validation';
import {assertApprovedPigeonImages} from '@/lib/campaign/approved-media';
import {directEmailReadiness} from '@/lib/direct/readiness';
import {isCharisSenderDomain,isCharisSenderEmail} from '@/lib/email/charis-sender';
import {validateEmailAddress} from '@/lib/email/address-check';

type Item={id:string;organization_id:string;message_id:string;contact_id:string;recipient_email:string|null;recipient_phone:string|null;retry_attempts:number};
type Message={id:string;organization_id:string;subject:string;body:string;design:unknown|null;channel:'email'|'sms';purpose:string;status:string;cc_emails?:string[];bcc_emails?:string[]};
type ProviderAttachment={filename:string;content:string;content_type:string};
async function loadDirectAttachments(db:ReturnType<typeof emailServiceDb>,org:string,design:unknown):Promise<ProviderAttachment[]>{
 const raw=design&&typeof design==='object'&&!Array.isArray(design)?(design as {attachments?:unknown}).attachments:undefined;
 if(raw===undefined)return [];
 if(!Array.isArray(raw)||raw.length>3)throw Error('campaign_attachment_metadata_invalid');
 const ids=raw.map(item=>item&&typeof item==='object'&&!Array.isArray(item)?String((item as {id?:unknown}).id||''):'');
 if(ids.some(id=>!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))||new Set(ids).size!==ids.length)
  throw Error('campaign_attachment_metadata_invalid');
 const {data:files,error}=await db.from('charis_campaign_attachments')
  .select('id,object_path,file_name,mime_type,byte_size').eq('organization_id',org).in('id',ids);
 if(error||!files||files.length!==ids.length)throw Error('campaign_attachment_missing');
 const total=files.reduce((sum,file)=>sum+Number(file.byte_size||0),0);
 if(total>5*1024*1024||files.some(file=>Number(file.byte_size)<1||Number(file.byte_size)>2*1024*1024))
  throw Error('campaign_attachment_size_invalid');
 const refs=new Map(raw.map(item=>[(item as {id:string}).id,item as {id:string;file_name:string;mime_type:string;bytes:number}]));
 const attachments:ProviderAttachment[]=[];
 for(const file of files){
  const ref=refs.get(file.id);
  if(!ref||ref.file_name!==file.file_name||ref.mime_type!==file.mime_type||ref.bytes!==file.byte_size)
   throw Error('campaign_attachment_metadata_mismatch');
  const {data,error:downloadError}=await db.storage.from('charis-email-attachments').download(file.object_path);
  if(downloadError||!data)throw Error('campaign_attachment_download_failed');
  const buffer=Buffer.from(await data.arrayBuffer());
  if(buffer.byteLength!==file.byte_size)throw Error('campaign_attachment_integrity_failed');
  attachments.push({filename:file.file_name,content:buffer.toString('base64'),content_type:file.mime_type});
 }
 return attachments;
}

const charisOrg=()=>process.env.SINGLE_COMPANY_ORG_ID||'';
const preparedOrigin=()=>{const origin=new URL(process.env.NEXT_PUBLIC_APP_URL||'');if(origin.protocol!=='https:'||origin.pathname!=='/'||origin.username||origin.password||origin.search||origin.hash)throw Error('Set NEXT_PUBLIC_APP_URL to an HTTPS origin without a path');return origin;};
function smsRecipient(phone:string){const raw=phone.replace(/[^0-9]/g,'');const n=raw.startsWith('0')?'234'+raw.slice(1):raw;if(!/^234[789][0-9]{9}$/.test(n))throw Error('invalid_sms_destination');return n;}
export async function sendDirectSms(text:string,phone:string):Promise<{status:'accepted'|'failed'|'unknown';message?:string;reason:string}> {
 const apiKey=process.env.TERMII_API_KEY||'',sender=process.env.TERMII_SENDER_ID||'';
 if(process.env.CHARIS_CUSTOMER_SMS_ENABLED!=='true'||!apiKey||!/^[A-Za-z0-9 ]{3,11}$/.test(sender))return {status:'failed',reason:'sms_not_configured'};
 const base=process.env.TERMII_API_BASE_URL||'https://api.ng.termii.com';if(!/^https:\/\/[a-z0-9.-]+$/.test(base))return {status:'failed',reason:'invalid_sms_host'};
 const to=smsRecipient(phone);
 let response:Response;
 try{response=await fetch(base+'/api/sms/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({to,from:sender,sms:text,type:'plain',channel:'dnd',api_key:apiKey}),signal:AbortSignal.timeout(12000),cache:'no-store'});}catch{return {status:'unknown',reason:'sms_network_uncertain'};}
 if(!response.ok)return {status:response.status>=500||response.status===408?'unknown':'failed',reason:'sms_http_'+response.status};
 const json=await response.json().catch(()=>null);
 if(typeof json?.message_id!=='string'||!json.message_id)return {status:'unknown',reason:'sms_acknowledgement_missing'};
 return {status:'accepted',message:json.message_id,reason:'provider_acknowledged'};
}

/** Claims one recipient atomically. No replay of sending/unknown outcomes. */
export async function sendDirectBatch(limit=3,scope?:{org:string;message?:string;recipient?:string;batch?:number;emailOnly?:boolean}){
 const outcomes:Record<string,number>={};let processed=0;
 if(process.env.CHARIS_SIMPLE_SENDING_ENABLED!=='true'||process.env.EMAIL_DELIVERY_ENABLED!=='true')return {processed,outcomes:{disabled:1}};
 preparedOrigin();const db=emailServiceDb(),n=Math.min(Math.max(Math.floor(limit),1),100);
 const concurrency=Math.min(Math.max(Math.floor(Number(process.env.CHARIS_SEND_CONCURRENCY)||8),1),10);
 const checkedDomains=new Map<string,Promise<boolean>>();
 const approvedPigeonMedia=new Map<string,Promise<void>>();
 const campaignAttachmentCache=new Map<string,Promise<ProviderAttachment[]>>();
 const recipientDomainCache=new Map<string,Promise<{status:'valid'|'invalid'|'unknown';reason:string}>>();
 /** Processes one claimed recipient. Returns false when the run must stop (queue empty or uncertain outcome). */
 const runOne=async():Promise<boolean>=>{
  const claim=scope?.emailOnly
   ?await db.rpc('charis_direct_claim_email_worker_111',{p_org:scope.org})
   :scope?.recipient
    ?await db.rpc('charis_direct_claim_093',{p_org:scope.org,p_message:scope.message!,p_recipient:scope.recipient})
    :scope?.batch
     ?await db.rpc('charis_direct_claim_batch_098',{p_org:scope.org,p_message:scope.message!,p_batch:scope.batch})
     :await db.rpc('charis_direct_claim',{p_org:scope?.org||null,p_message:scope?.message||null});
  const claimed=claim.data;
  const claimError=claim.error;
  if(claimError)throw Error('Unable to claim communication safely: '+claimError.message);
  if(!claimed){outcomes.idle=(outcomes.idle||0)+1;return false;}
  processed++;
  const {data:item,error:itemError}=await db.from('charis_direct_recipients').select('id,organization_id,message_id,contact_id,recipient_email,recipient_phone,retry_attempts').eq('id',claimed).single();
  let provider='none',status:'accepted'|'failed'|'unknown'|'skipped'='failed',reason='preparation_failed',providerId:string|null=null;
  try{
   if(itemError||!item)throw Error('claimed_record_unavailable');
   const row=item as Item;
   if(row.organization_id!==charisOrg())throw Error('invalid_organization');
   const [{data:msg,error:msgError},{data:contact,error:contactError},{data:settings}]=await Promise.all([
    db.from('charis_direct_messages').select('id,organization_id,subject,body,design,channel,purpose,status,cc_emails,bcc_emails').eq('id',row.message_id).single(),
    db.from('contacts').select('id,email,phone,first_name,last_name,attributes,archived_at').eq('organization_id',row.organization_id).eq('id',row.contact_id).single(),
    db.from('charis_direct_settings').select('email_enabled,sms_enabled').eq('organization_id',row.organization_id).single()
   ]);
   if(msgError||!msg||contactError||!contact||!settings)throw Error('source_record_missing');
   const m=msg as Message;
   if(!['sending','queued'].includes(m.status))throw Error('message_not_active');
   if(contact.archived_at)throw Error('customer_archived');
   let campaignAttachments:ProviderAttachment[]=[];
   if(m.channel==='email'){
    let cachedAttachments=campaignAttachmentCache.get(row.message_id);
    if(!cachedAttachments){cachedAttachments=loadDirectAttachments(db,row.organization_id,m.design);campaignAttachmentCache.set(row.message_id,cachedAttachments);}
    campaignAttachments=await cachedAttachments;
   }
   if(m.channel==='email'){
    if(!settings.email_enabled||!row.recipient_email||contact.email?.toLowerCase()!==row.recipient_email.toLowerCase())throw Error('email_destination_changed');
    const addressCheck=await validateEmailAddress(row.recipient_email,recipientDomainCache);
    const {error:validationWriteError}=await db.from('contacts').update({email_validation_status:addressCheck.status,email_validation_reason:addressCheck.reason,email_validated_at:addressCheck.validated_at}).eq('organization_id',row.organization_id).eq('id',row.contact_id);
    if(validationWriteError)throw Error('email_validation_result_not_saved');
    if(addressCheck.status==='invalid')throw Error('invalid_email_domain');
    if(addressCheck.status==='unknown')throw Error('email_domain_validation_unknown');
    const {data:suppressed,error:suppError}=await db.from('email_suppressions').select('email,reason').eq('organization_id',row.organization_id).ilike('email',row.recipient_email).limit(1);
    if(suppError)throw Error('suppression_check_unavailable');
    // Respect all recorded opt-outs for manually composed Charis messages.
    // Essential notifications should use a separate tightly authorised event workflow.
    if(suppressed?.length)throw Error('email_suppressed');
    if(m.purpose==='general_notice'){
     const {data:optout,error:optoutError}=await db.from('charis_optional_email_optouts').select('email').eq('organization_id',row.organization_id).eq('email',row.recipient_email.toLowerCase()).maybeSingle();
     if(optoutError)throw Error('preference_check_unavailable');
     if(optout)throw Error('optional_email_opted_out');
    }
    const readiness=await directEmailReadiness(row.organization_id);
    // A provider choice is persisted on the campaign (SQL 075), not a per-request hint.
    const {data:policyPreference,error:policyError}=await db.from('charis_direct_messages')
     .select('preferred_provider')
     .eq('organization_id',row.organization_id).eq('id',row.message_id).maybeSingle();
    if(policyError)throw Error('campaign_provider_preference_unavailable');
    const selectedProvider=policyPreference?.preferred_provider||null;
    if(!selectedProvider||!['sendbyte','resend','brevo'].includes(selectedProvider))throw Error('campaign_provider_required');
    const prefs=readiness.providers.filter(pref=>pref.provider===selectedProvider);
    if(!prefs.length)throw Error('selected_provider_unavailable');
    // One-time, bank-hosted preference URL. No personal data in the URL or token.
    // All manually composed direct emails respect suppressions.
    // Bank-mandated account/security notifications belong to a separate event workflow.
    const preference=await reservePreferenceLink({org:row.organization_id,contact:row.contact_id,email:row.recipient_email});
    const preferenceFooter=`<p style="font-size:12px;color:#64748b"><a href="${escapeHtml(preference)}" style="color:#40239a">Unsubscribe from customer updates</a></p>`;
    const textBody=escapeHtml(m.body).replace(/\r?\n/g,'<br/>');
    const {data:brandRecord,error:brandError}=await db.from('organization_branding').select('display_name,postal_address,primary_color,email_header_enabled,social_links').eq('organization_id',row.organization_id).maybeSingle();
    if(brandError)throw Error('bank_branding_unavailable');
    const brand=brandRecord||{display_name:null,postal_address:'',primary_color:'#40239a',email_header_enabled:false,social_links:{}};
    const companyName=brand?.display_name||'Charis Microfinance Bank';
    const header=brand.email_header_enabled===true?`<h2 style="color:#41259a;margin-top:0">${escapeHtml(companyName)}</h2>`:'';
    let html=`<!doctype html><html><body style="margin:0;background:#f5f6fa;padding:28px;font-family:Arial,sans-serif"><main style="max-width:640px;margin:auto;background:white;border:1px solid #e4e8f2;padding:28px">${header}<div style="font-size:15px;line-height:1.7;color:#243047">${textBody}</div><hr style="border:0;border-top:1px solid #e5e7eb;margin-top:30px"><p style="font-size:12px;color:#64748b">This is an official bank service communication. Do not share your PIN, password or OTP by email.</p>${preferenceFooter}</main></body></html>`;
    let renderedSubject=m.subject;
    const requestedFooterId=m.design&&typeof m.design==='object'&&!Array.isArray(m.design)?(m.design as {footerId?:unknown}).footerId:null;
    let footerQuery=db.from('email_footers').select('design').eq('organization_id',row.organization_id);
    if(typeof requestedFooterId==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestedFooterId))footerQuery=footerQuery.eq('id',requestedFooterId);
    else footerQuery=footerQuery.eq('is_default',true);
    const {data:footerRecord,error:footerError}=await footerQuery.maybeSingle();
    if(footerError||(typeof requestedFooterId==='string'&&!footerRecord))throw Error('campaign_footer_unavailable');
    const footerProfile=(footerRecord?.design&&typeof footerRecord.design==='object'&&!Array.isArray(footerRecord.design)?footerRecord.design:{}) as {company_name?:string;address?:string;contact_email?:string;website_url?:string;disclaimer?:string;social_platforms?:string[]};
    const socialLinks=(brand.social_links&&typeof brand.social_links==='object'&&!Array.isArray(brand.social_links)?brand.social_links:{}) as Record<string,string>;
    if(m.design&&typeof m.design==='object'&&!Array.isArray(m.design)&&'pigeonDocument' in m.design&&(m.design as {pigeonDocument?:unknown}).pigeonDocument!==undefined){
     const pigeon=parseSafePigeonDocument((m.design as {pigeonDocument:unknown}).pigeonDocument);
     const mediaKey=row.organization_id+':'+m.id;
     let mediaCheck=approvedPigeonMedia.get(mediaKey);
     if(!mediaCheck){mediaCheck=assertApprovedPigeonImages(row.organization_id,pigeon);approvedPigeonMedia.set(mediaKey,mediaCheck);}
     await mediaCheck;
     const rendered=await renderPigeonCampaign({
      document:pigeon,subject:m.subject,company:companyName,address:brand.postal_address||'',
      color:brand.primary_color||'#40239a',socialLinks,footerProfile,
      contact:{first_name:contact.first_name||'Customer',last_name:contact.last_name||'',email:contact.email||'',attributes:(contact.attributes&&typeof contact.attributes==='object'&&!Array.isArray(contact.attributes)?contact.attributes:{} as Record<string,string>) as Record<string,string>},
      unsubscribeUrl:preference,preferenceLabel:'Unsubscribe from customer updates',
      showCompanyHeader:brand.email_header_enabled===true,
      footer:(m.design as {footer?:import('@/lib/campaign/design').EmailFooter}).footer
     });
     html=rendered.html;renderedSubject=rendered.subject;
    }else{
     const renderDesign=m.design||{version:'1',blocks:[{type:'paragraph',text:m.body}]};
     const rendered=renderCampaign({
      design:renderDesign,subject:m.subject,company:companyName,
      address:brand.postal_address||'',color:brand.primary_color||'#40239a',showCompanyHeader:brand.email_header_enabled===true,
      socialLinks,footerProfile,
      contact:{first_name:contact.first_name||'Customer',last_name:contact.last_name||'',email:contact.email||'',attributes:(contact.attributes&&typeof contact.attributes==='object'&&!Array.isArray(contact.attributes)?contact.attributes:{} as Record<string,string>) as Record<string,string>},
      unsubscribeUrl:preference,preferenceLabel:'Unsubscribe from customer updates'
     });
     html=rendered.html;renderedSubject=rendered.subject;
    }
    let routeFailureReason='email_sender_not_ready';
    for(const pref of prefs){
     provider=pref.provider;
     const {data:sender,error:senderError}=await db.from('sender_identities').select('id,domain_id,from_name,from_email,reply_to,is_active').eq('organization_id',row.organization_id).eq('id',pref.sender_id).single();
     if(senderError||!sender?.is_active||!isCharisSenderEmail(sender.from_email)){routeFailureReason='sender_identity_unavailable';continue;}
     const {data:domain,error:domainError}=await db.from('sending_domains').select('provider,verification_status,charis_connected,domain').eq('organization_id',row.organization_id).eq('id',sender.domain_id).single();
     if(domainError||!domain||!isCharisSenderDomain(domain.domain)||domain.provider!==provider||!domain.charis_connected||domain.verification_status!=='verified'){routeFailureReason='sending_domain_not_verified';continue;}
     let transportStarted=false;
     try{
      const domainKey=row.organization_id+':'+sender.domain_id;
      let verified=checkedDomains.get(domainKey);
      if(!verified){
       verified=refreshDomain(row.organization_id,sender.domain_id).then(result=>result.verified);
       checkedDomains.set(domainKey,verified);
      }
      if(!await verified){routeFailureReason='sending_domain_dns_check_failed';continue;}
      const key=process.env[provider==='sendbyte'?'SENDBYTE_API_KEY':provider==='resend'?'RESEND_API_KEY':'BREVO_API_KEY']||'';
      if(!key){routeFailureReason='provider_credentials_missing';continue;}
      await providerFor(provider as Provider);
      const {data:providerLimit,error:limitError}=await db.from('email_provider_settings').select('daily_limit').eq('provider',provider).maybeSingle();
      if(limitError)throw Error('provider_limit_configuration_unavailable');
      // A NULL daily_limit means no platform-imposed daily cap. A positive value
      // is an administrator-configured cap and remains enforced.
      if(providerLimit?.daily_limit!=null){
       const day=new Date().toISOString().slice(0,10)+'T00:00:00.000Z';
       const [{count:used},{count:legacyUsed}]=await Promise.all([db.from('charis_direct_recipients').select('id',{head:true,count:'exact'}).eq('provider',provider).in('status',['accepted','failed','unknown']).gte('updated_at',day),db.from('delivery_quota_reservations').select('id',{head:true,count:'exact'}).eq('provider',provider).gte('reserved_at',day)]);
       if((used||0)+(legacyUsed||0)>=providerLimit.daily_limit){routeFailureReason='provider_daily_limit_reached';continue;}
      }
      transportStarted=true;
      const result=await sendQueuedEmail({provider:provider as Provider,key,id:row.id,name:sender.from_name,from:sender.from_email,replyTo:sender.reply_to||sender.from_email,domain:mailbox(sender.from_email).split('@')[1],to:row.recipient_email,cc:m.cc_emails||[],bcc:m.bcc_emails||[],subject:renderedSubject,html,attachments:campaignAttachments,unsubscribe:preference.replace('/unsubscribe?','/api/preferences/unsubscribe?'),attempt:row.retry_attempts||0});
      status=result.status==='retry'?'failed':result.status;reason=result.reason;providerId=result.message||null;
      if(result.reason==='provider_suppressed_recipient'){
       const {error:suppressionWriteError}=await db.from('email_suppressions').insert({organization_id:row.organization_id,email:row.recipient_email.toLowerCase(),reason:'blocked'});
       if(suppressionWriteError&&suppressionWriteError.code!=='23505')throw Error('provider_suppression_sync_failed');
       status='skipped';reason='email_suppressed';
      }
      if(status==='accepted'||status==='unknown')break;
      // Definitive rejection only; never fail over after a potentially accepted submission.
     }catch(e){
      // A known preparation error happened before transport: try another configured route.
      // Once submission could have begun, stop rather than risk duplicating a message.
      if(!transportStarted){status='failed';reason='sender_preparation_failed';break;}
      status='unknown';reason=e instanceof Error?'provider_response_uncertain':'provider_error_uncertain';break;
     }
    }
    if(status==='failed'&&reason==='preparation_failed')reason=routeFailureReason;
   }else{
    if(!settings.sms_enabled||!row.recipient_phone||contact.phone!==row.recipient_phone)throw Error('sms_destination_changed');
    provider='termii';const r=await sendDirectSms(m.body,row.recipient_phone);status=r.status;reason=r.reason;providerId=r.message||null;
   }
  }catch(e){reason=e instanceof Error?e.message.slice(0,140):'unknown_preparation_error';status=['email_suppressed','optional_email_opted_out','customer_archived'].includes(reason)?'skipped':'failed';}
  const {error:finished}=await db.rpc('charis_direct_finish',{p_id:claimed,p_status:status,p_provider:provider,p_provider_id:providerId,p_error:reason});
  if(finished)throw Error('Delivery outcome was not saved. Reconcile with the provider before retrying.');
  // A verified webhook might arrive before the provider ID was saved; replay it now.
  if(providerId&&status==='accepted'){
   const {error:reconcileError}=await db.rpc('charis_direct_reconcile_060',{p_recipient:claimed});
   if(reconcileError)throw Error('Delivery event reconciliation unavailable. Check history before retrying.');
  }
  outcomes[status]=(outcomes[status]||0)+1;
  return status!=='unknown'&&reason!=='provider_http_403';
 };
 // Parallel workers: each claim is atomic in the database, so no recipient is sent twice.
 // An uncertain outcome or an empty queue stops every worker; nothing is replayed.
 let remaining=n,stop=false,fatal:unknown=null;
 const worker=async()=>{
  while(!stop&&remaining>0){
   remaining--;
   try{if(!await runOne())stop=true;}catch(e){fatal=fatal||e;stop=true;}
  }
 };
 await Promise.all(Array.from({length:Math.min(concurrency,n)},worker));
 if(fatal)throw fatal;
 return {processed,outcomes};
}
