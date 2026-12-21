import {emailServiceDb} from '@/lib/email/server';
const retryableReasons=new Set([
 'preparation_failed','sender_preparation_failed','provider_rate_limit',
 'provider_http_429','soft_bounce','email_domain_validation_unknown','sending_domain_not_verified'
]);
type Recipient={id:string;contact_id:string|null;recipient_email:string|null;provider_message_id:string|null;error_code:string|null;retry_attempts:number};
export async function getRetryEligibleIds(input:{
 organizationId:string;messageId:string;preferredProvider:string|null;campaignStatus:string;
 hasUnresolvedOutcome:boolean;
}):Promise<string[]>{
 try{
  if(!['sendbyte','resend','brevo'].includes(input.preferredProvider||''))return [];
  if(!['queued','sending','completed'].includes(input.campaignStatus))return [];
  if(input.campaignStatus==='completed'&&input.hasUnresolvedOutcome)return [];
  const db=emailServiceDb();
  const {data:recipients,error}=await db.from('charis_direct_recipients')
   .select('id,contact_id,recipient_email,provider_message_id,error_code,retry_attempts')
   .eq('organization_id',input.organizationId).eq('message_id',input.messageId).eq('status','failed')
   .lt('retry_attempts',5).in('error_code',[...retryableReasons]);
  if(error||!recipients?.length)return [];
  const rows=recipients as Recipient[];
  const contactIds=[...new Set(rows.map(row=>row.contact_id).filter((id):id is string=>Boolean(id)))];
  const emails=[...new Set(rows.map(row=>row.recipient_email?.trim().toLowerCase()).filter((email):email is string=>Boolean(email)))];
  if(!contactIds.length||!emails.length)return [];
  const [{data:contacts,error:contactError},{data:suppressions,error:suppressionError}]=await Promise.all([
   db.from('contacts').select('id,email,email_validation_status,email_validated_at,consent_status,unsubscribed_at,archived_at,deleted_at')
    .eq('organization_id',input.organizationId).in('id',contactIds),
   db.from('email_suppressions').select('email').eq('organization_id',input.organizationId).in('email',emails)
  ]);
  if(contactError||suppressionError||!contacts)return [];
  const byContact=new Map(contacts.map(contact=>[contact.id,contact]));
  const suppressed=new Set((suppressions||[]).map(item=>String(item.email).toLowerCase()));
  const recentCutoff=Date.now()-24*60*60*1000;
  const validRows=rows.filter(row=>{
   const email=row.recipient_email?.trim().toLowerCase()||'';
   if(!email||suppressed.has(email)||(row.provider_message_id&&row.error_code!=='soft_bounce'))return false;
   const contact=row.contact_id?byContact.get(row.contact_id):null;
   if(!contact||contact.deleted_at||contact.archived_at||contact.unsubscribed_at||contact.consent_status!=='granted')return false;
   if(!contact.email||contact.email.trim().toLowerCase()!==email||contact.email_validation_status!=='valid')return false;
   const validatedAt=contact.email_validated_at?new Date(contact.email_validated_at).getTime():0;
   return Number.isFinite(validatedAt)&&validatedAt>=recentCutoff;
  });
  const needsVerifiedSender=validRows.some(row=>row.error_code==='sending_domain_not_verified');
  if(!needsVerifiedSender)return validRows.map(row=>row.id);
  const {data:senders,error:senderError}=await db.from('sender_identities')
   .select('from_email,domain_id').eq('organization_id',input.organizationId).eq('is_active',true);
  if(senderError||!senders?.length)return validRows.filter(row=>row.error_code!=='sending_domain_not_verified').map(row=>row.id);
  const domainIds=[...new Set(senders.map(sender=>sender.domain_id).filter(Boolean))];
  if(!domainIds.length)return validRows.filter(row=>row.error_code!=='sending_domain_not_verified').map(row=>row.id);
  const {data:domains,error:domainError}=await db.from('sending_domains')
   .select('id,domain,provider,verification_status,charis_connected')
   .eq('organization_id',input.organizationId).in('id',domainIds).eq('provider',input.preferredProvider)
   .eq('verification_status','verified').eq('charis_connected',true);
  if(domainError||!domains?.length)return validRows.filter(row=>row.error_code!=='sending_domain_not_verified').map(row=>row.id);
  const verifiedSender=senders.some(sender=>domains.some(domain=>domain.id===sender.domain_id&&
   typeof sender.from_email==='string'&&sender.from_email.toLowerCase().endsWith('@'+String(domain.domain).toLowerCase())));
  return validRows.filter(row=>row.error_code!=='sending_domain_not_verified'||verifiedSender).map(row=>row.id);
 }catch{return [];}
}
