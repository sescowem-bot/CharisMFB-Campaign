import {redirect} from 'next/navigation';
import {WorkspaceShell} from '@/components/workspace-shell';
import {EmailDeliverabilityReport,type EmailDeliverabilityItem} from '@/components/email-deliverability-report';
import {currentAccount} from '@/lib/auth/account';
import {emailServiceDb} from '@/lib/email/server';
export const dynamic='force-dynamic';

type RecipientRecord={id:string;recipient_email:string|null;status:string;error_code:string|null;updated_at:string;message_id:string};
type ContactRecord={email:string|null;email_validation_reason:string|null};
type SuppressionRecord={email:string;reason:string;created_at:string};
type MessageRecord={id:string;title:string;created_at:string};

export default async function DeliverabilityPage(){
 const account=await currentAccount();if(!account)redirect('/login');
 if(!account.owner&&!account.permissions.includes('customers.manage'))redirect('/dashboard');
 const org=account.workspace.id,db=emailServiceDb();
 const [suppressionsResult,invalidResult,notCheckedResult,validResult,recipientsResult]=await Promise.all([
  db.from('email_suppressions').select('email,reason,created_at').eq('organization_id',org).order('created_at',{ascending:false}).limit(5000),
  db.from('contacts').select('email,email_validation_reason').eq('organization_id',org).eq('email_validation_status','invalid').is('archived_at',null).not('email','is',null).limit(5000),
  db.from('contacts').select('id',{count:'exact',head:true}).eq('organization_id',org).eq('email_validation_status','not_checked').is('archived_at',null).not('email','is',null),
  db.from('contacts').select('id',{count:'exact',head:true}).eq('organization_id',org).eq('email_validation_status','valid').is('archived_at',null).not('email','is',null),
  db.from('charis_direct_recipients').select('id,recipient_email,status,error_code,updated_at,message_id').eq('organization_id',org).in('status',['bounced','failed','complained','blocked']).order('updated_at',{ascending:false}).limit(5000)
 ]);
 if(suppressionsResult.error||invalidResult.error||notCheckedResult.error||validResult.error||recipientsResult.error)
  return <WorkspaceShell title="Email deliverability"><section className="panel"><h2>Deliverability report unavailable</h2><p>Charis could not load the email exception records. No customer records have been changed. Refresh the page or contact an administrator.</p></section></WorkspaceShell>;
 const suppressions=(suppressionsResult.data||[]) as SuppressionRecord[];
 const invalidContacts=(invalidResult.data||[]) as ContactRecord[];
 const recipients=(recipientsResult.data||[]) as RecipientRecord[];
 const messageIds=Array.from(new Set(recipients.map(row=>row.message_id).filter(Boolean)));
 const messagesResult=messageIds.length?await db.from('charis_direct_messages').select('id,title,created_at').eq('organization_id',org).in('id',messageIds):{data:[],error:null};
 if(messagesResult.error)return <WorkspaceShell title="Email deliverability"><section className="panel"><h2>Campaign details unavailable</h2><p>The email exceptions were found, but their campaign names could not be loaded.</p></section></WorkspaceShell>;
 const messages=new Map(((messagesResult.data||[]) as MessageRecord[]).map(row=>[row.id,row.title]));
 const latestRecipientAt=new Map<string,number>();
 const byEmail=new Map<string,EmailDeliverabilityItem>();
 const ensure=(raw:string|null):EmailDeliverabilityItem|null=>{
  const email=(raw||'').trim().toLowerCase();if(!email||email.length>254)return null;
  const existing=byEmail.get(email);if(existing)return existing;
  const created:EmailDeliverabilityItem={email,category:'failed',labels:[],reason:'No additional reason was recorded.',campaign:'',lastActivity:null,attempts:0,suppressed:false};
  byEmail.set(email,created);return created;
 };
 const addLabel=(row:EmailDeliverabilityItem,label:EmailDeliverabilityItem['category'])=>{
  if(!row.labels.includes(label))row.labels.push(label);
  const priority:EmailDeliverabilityItem['category'][]=['bounced','complaint','blocked','invalid','preparation_failed','failed'];
  row.category=priority.find(value=>row.labels.includes(value))||label;
 };
 for(const item of suppressions){
  const row=ensure(item.email);if(!row)continue;
  row.suppressed=true;row.lastActivity=!row.lastActivity||new Date(item.created_at).getTime()>new Date(row.lastActivity).getTime()?item.created_at:row.lastActivity;
  const reason=item.reason.toLowerCase();
  if(reason==='bounce'){addLabel(row,'bounced');row.reason='SendByte reported a bounce. This address is on the suppression list and will not be sent to again.';}
  else if(reason==='complaint'){addLabel(row,'complaint');row.reason='The address was marked as a spam complaint and is suppressed from future sends.';}
  else if(reason==='blocked'){addLabel(row,'blocked');row.reason='The provider or administrator blocked this address from future sends.';}
  else{addLabel(row,'failed');row.reason='Suppressed: '+item.reason.replaceAll('_',' ')+'.';}
 }
 for(const item of invalidContacts){
  const row=ensure(item.email);if(!row)continue;
  addLabel(row,'invalid');row.reason=item.email_validation_reason||'Email validation marked this address invalid. Correct it and validate it again before sending.';
 }
 for(const item of recipients){
  const row=ensure(item.recipient_email);if(!row)continue;
  row.attempts++;
  const updatedAt=new Date(item.updated_at).getTime()||0;
  row.lastActivity=!row.lastActivity||updatedAt>new Date(row.lastActivity).getTime()?item.updated_at:row.lastActivity;
  const label=item.status==='bounced'?'bounced':item.status==='complained'?'complaint':item.status==='blocked'?'blocked':item.error_code==='preparation_failed'||item.error_code?.includes('preparation')?'preparation_failed':'failed';
  addLabel(row,label);
  if(updatedAt>=(latestRecipientAt.get(row.email)||0)){
   latestRecipientAt.set(row.email,updatedAt);
   if(item.status==='bounced'&&!row.suppressed)row.reason='The provider reported a bounce, but no matching suppression record was found. Review before sending again.';
   else if(label==='preparation_failed'&&item.error_code==='preparation_failed')row.reason='No specific cause was recorded for this historical preparation failure. The email was not confirmed as submitted to the provider.';
   else if(label==='preparation_failed')row.reason='Email preparation failed: '+(item.error_code||'no reason recorded').replaceAll('_',' ')+'.';
   else if(label==='failed')row.reason='Delivery failed: '+(item.error_code||'no reason recorded').replaceAll('_',' ')+'.';
   const campaign=messages.get(item.message_id);if(campaign)row.campaign=campaign;
  }
 }
 const items=Array.from(byEmail.values()).sort((a,b)=>(b.lastActivity||'').localeCompare(a.lastActivity||'')||a.email.localeCompare(b.email));
 const count=(label:string)=>items.filter(row=>row.labels.includes(label)).length;
 const summary={bounced:count('bounced'),invalid:count('invalid'),preparationFailed:count('preparation_failed'),complaints:count('complaint'),blocked:count('blocked'),notChecked:notCheckedResult.count||0,valid:validResult.count||0,suppressed:new Set(suppressions.map(row=>row.email.toLowerCase())).size};
 return <WorkspaceShell title="Email deliverability" subtitle="Bounced, invalid and failed email addresses — tracked separately so they do not keep entering future campaigns.">
  <EmailDeliverabilityReport items={items} summary={summary} generatedAt={new Date().toISOString()}/>
 </WorkspaceShell>;
}
