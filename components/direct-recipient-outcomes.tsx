'use client';
import {useMemo,useState} from 'react';
import {useRouter} from 'next/navigation';
import {Search,RefreshCcw,RotateCcw} from 'lucide-react';
import {recipientStatusLabel} from '@/lib/direct/delivery-view';
import './direct-delivery-history.css';

type Outcome={id:string;recipient_email:string|null;provider_message_id:string|null;status:string;provider:string|null;error_code:string|null;updated_at:string;retry_attempts:number};
const retryableReasons=new Set(['preparation_failed','sender_preparation_failed','provider_rate_limit','provider_http_429','soft_bounce','email_domain_validation_unknown']);
function maskEmail(value:string|null){
 if(!value)return 'Email unavailable';
 const [local,domain]=value.split('@');
 if(!domain)return value;
 return (local.length<3?local[0]+'*':local.slice(0,2)+'***')+'@'+domain;
}
function reasonLabel(value:string|null){
 if(!value)return 'No reason supplied';
 const labels:Record<string,string>={
  preparation_failed:'Email could not be prepared. The system could not complete the recipient or message preparation.',
  sender_preparation_failed:'The bank email sender could not be prepared for this message.',
  source_record_missing:'The customer or campaign record could not be found.',
  claimed_record_unavailable:'The reserved recipient record could not be loaded.',
  invalid_organization:'The recipient belongs to a different organisation.',
  message_not_active:'The campaign was no longer active when this recipient was processed.',
  customer_archived:'The customer was archived before this email could be sent.',
  email_destination_changed:'The customer email address changed after the campaign was created.',
  invalid_email_domain:'The email address or domain failed validation.',
  email_domain_validation_unknown:'The domain mail check was inconclusive. Validate the address again before retrying.',
  email_validation_result_not_saved:'The validation result could not be saved to the customer record.',
  suppression_check_unavailable:'The bank suppression list could not be checked.',
  email_suppressed:'The address is suppressed because of a previous bounce, complaint, block or opt-out.',
  optional_email_opted_out:'The customer opted out of optional email updates.',
  preference_check_unavailable:'The customer email preference could not be checked.',
  campaign_provider_preference_unavailable:'The campaign email route could not be loaded.',
  campaign_provider_required:'No email service was selected for this campaign.',
  selected_provider_unavailable:'The selected email service is not available.',
  bank_branding_unavailable:'The bank email branding could not be loaded.',
  provider_validation_error:'The email service rejected the message details. Review the sender, recipient and message content.',
  provider_failed:'The email service reported that this message failed.',
  network_outcome_unconfirmed:'The connection was interrupted and the sending result could not be confirmed.',
  provider_response_uncertain:'The email service response was unclear. Check delivery history before retrying.',
  provider_error_uncertain:'The email service returned an unclear result. Check delivery history before retrying.',
  provider_suppressed_recipient:'The email service rejected this address because it is suppressed.',
  provider_domain_not_verified:'The email service has not verified the sending domain.',
  provider_rate_limit:'The email service rate limit was reached. The message can be retried later.',
  provider_http_429:'The email service rate limit was reached. The message can be retried later.',
  email_sender_not_ready:'No active bank email sender was available for this recipient.',
  sender_identity_unavailable:'The configured bank sender identity is missing or inactive.',
  sending_domain_not_verified:'The sender domain is not verified or is no longer connected.',
  sending_domain_dns_check_failed:'The sender domain verification check did not pass.',
  provider_credentials_missing:'The email service credentials are not available.',
  provider_daily_limit_reached:'The configured daily sending limit has been reached.'
 };
 return labels[value]||value.replaceAll('_',' ').replaceAll('provider http','provider HTTP');
}
export function DirectRecipientOutcomes({rows,messageId,canManage=false}:{rows:Outcome[];messageId:string;canManage?:boolean}){
 const router=useRouter();
 const [filter,setFilter]=useState('all');
 const [search,setSearch]=useState('');
 const [busy,setBusy]=useState<string|null>(null);
 const [notice,setNotice]=useState('');
 const eligible=rows.filter(r=>r.status==='failed'&&retryableReasons.has(r.error_code||'')&&(!r.provider_message_id||r.error_code==='soft_bounce'));
 const outcomes=useMemo(()=>rows.filter(r=>{
  const statusOk=filter==='all'||r.status===filter;
  const searchOk=[r.recipient_email||'',r.provider||'',r.status,r.error_code||''].join(' ').toLowerCase().includes(search.toLowerCase());
  return statusOk&&searchOk;
 }),[rows,filter,search]);
 const options=[...new Set(rows.map(r=>r.status))].sort();
 async function retry(recipientIds?:string[]){
  const targetCount=recipientIds?.length||eligible.length;
  if(!window.confirm(`Queue ${targetCount} failed recipient(s) for a controlled retry? Accepted, uncertain, hard-bounced, invalid and suppressed addresses will not be resent.`))return;
  const key=recipientIds?.[0]||'all';
  setBusy(key);setNotice('');
  try{
   const response=await fetch('/api/communications/retry-recipient',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({messageId,...(recipientIds?{recipientIds}:{allEligible:true})}),cache:'no-store'});
   const data=await response.json().catch(()=>({}));
   if(!response.ok&&!(response.status===503&&data.queued))throw new Error(data.error||'The retry could not be queued.');
   setNotice(recipientIds?.length===1
    ?data.processed? 'Recipient retry processed. Refresh to see the provider result.': 'Recipient safely queued for retry; the worker will process it when eligible.'
    :`${data.requeued||0} eligible recipients queued for retry. Accepted, uncertain, invalid and suppressed addresses were excluded.`);
   router.refresh();
  }catch(error){setNotice(error instanceof Error?error.message:'Retry failed.');}
  finally{setBusy(null);}
 }
 return <div className="charis-outcomes">
  {canManage&&eligible.length>0&&<div className="charis-retry-toolbar">
   <div><strong>{eligible.length} safely retryable</strong><p className="muted">Only definite temporary or preparation failures can be retried. Accepted and hard-bounced emails are excluded.</p></div>
   <button className="btn secondary" type="button" disabled={busy!==null} onClick={()=>retry()}>
    <RotateCcw size={15}/>{busy==='all'?'Queueing…':'Retry all eligible'}
   </button>
  </div>}
  {notice&&<p className="muted" role="status">{notice}</p>}
  <div className="charis-history-tools">
   <label className="charis-history-search"><Search size={17}/><input aria-label="Search delivery outcomes" value={search} placeholder="Search email, status, provider or error…" onChange={e=>setSearch(e.target.value)}/></label>
   <label className="charis-history-filter">Status<select aria-label="Filter delivery outcomes" value={filter} onChange={e=>setFilter(e.target.value)}>
    <option value="all">All outcomes</option>{options.map(v=><option key={v} value={v}>{recipientStatusLabel(v)}</option>)}
   </select></label>
  </div>
  <p className="charis-history-count" role="status">{outcomes.length} of {rows.length} recipient outcomes shown. Refresh the page for the latest provider reports.</p>
  {outcomes.length?<div className="table-scroll"><table className="admin-table charis-history-table">
   <thead><tr><th>Customer email</th><th>Status</th><th>Provider</th><th>Reason</th><th>Retries</th><th>Last update (WAT)</th>{canManage&&<th>Action</th>}</tr></thead>
   <tbody>{outcomes.map(r=>{
    const canRetry=canManage&&r.status==='failed'&&retryableReasons.has(r.error_code||'')&&(!r.provider_message_id||r.error_code==='soft_bounce');
    return <tr key={r.id}><td>{maskEmail(r.recipient_email)}</td><td><span className={'charis-history-status charis-history-status-'+(['pending','sending'].includes(r.status)?'pending':['delivered','accepted'].includes(r.status)?'done':['failed','bounced','blocked','unknown','complained'].includes(r.status)?'review':'neutral')}>{recipientStatusLabel(r.status)}</span></td>
     <td>{r.provider||'Not assigned'}</td>
     <td>{['failed','unknown','skipped','bounced','complained','unsubscribed','blocked'].includes(r.status)?reasonLabel(r.error_code):'—'}</td>
     <td>{r.retry_attempts||0}</td>
     <td>{new Date(r.updated_at).toLocaleString('en-NG',{timeZone:'Africa/Lagos',dateStyle:'medium',timeStyle:'short'})}</td>
     {canManage&&<td>{canRetry?<button className="btn secondary" type="button" disabled={busy!==null} onClick={()=>retry([r.id])}><RotateCcw size={14}/>{busy===r.id?'Retrying…':'Retry'}</button>:<span className="muted">—</span>}</td>}
    </tr>;
   })}</tbody>
  </table></div>:<div className="charis-history-empty"><RefreshCcw size={22}/><strong>No matching delivery outcomes</strong><span>Try another status or search.</span><button type="button" onClick={()=>{setFilter('all');setSearch('');}}>Clear filters</button></div>}
 </div>;
}
