import Link from 'next/link';
import {redirect} from 'next/navigation';
import {z} from 'zod';
import {WorkspaceShell} from '@/components/workspace-shell';
import {currentAccount} from '@/lib/auth/account';
import {supabaseServer} from '@/lib/supabase/server';
import {DirectHistoryActions} from '@/components/direct-history-actions';
import {CancelScheduledCampaign} from '@/components/direct-cancel-scheduled';
import {designSchema} from '@/lib/campaign/design';
import {renderCampaign} from '@/lib/campaigns/render';
import {messageStatusLabel,deliverySummaryText} from '@/lib/direct/delivery-view';
import {DirectRecipientOutcomes} from '@/components/direct-recipient-outcomes';
import {getRetryEligibleIds} from '@/lib/direct/retry-eligibility';
import {DirectHistoryLiveRefresh} from '@/components/direct-history-live-refresh';
import {DirectDeliveryRecoveryActions} from '@/components/direct-delivery-recovery-actions';
import {DirectStopControls} from '@/components/direct-stop-controls';
import {Clock3,Mail,UsersRound,RefreshCcw,Copy} from 'lucide-react';
export const dynamic='force-dynamic';
export default async function DirectHistory({searchParams}:{searchParams:Promise<{id?:string}>}){
 const account=await currentAccount();if(!account)redirect('/login');const db=await supabaseServer(),org=account.workspace.id,params=await searchParams,id=z.uuid().safeParse(params.id);
 if(!id.success)redirect('/dashboard/communications');
 const [{data:canManage},{data:isAdmin},{data:message}]=await Promise.all([db.rpc('charis_direct_can_manage_history',{p_org:org}),db.rpc('charis_direct_is_admin',{p_org:org}),db.from('charis_direct_messages').select('id,title,subject,body,channel,purpose,product,status,recipient_count,created_at,archived_at,design,scheduled_at,created_by,preferred_provider').eq('organization_id',org).eq('id',id.data).maybeSingle()]);
 if(!message)redirect('/dashboard/communications');
 const engagementFrom=new Date(Math.max(Date.now()-365*86400000,new Date(message.created_at).getTime())).toISOString();
 const {data:reportDetail}=message.channel==='email'?await db.rpc('charis_campaign_report_detail_096',{p_org:org,p_from:engagementFrom,p_until:new Date(Date.now()+60000).toISOString(),p_run:id.data}):{data:null};
 const engagement=(reportDetail?.engagement||{}) as {unique_openers?:number;unique_clickers?:number;open_events?:number;click_events?:number};
 let {data:rows,error}=await db.from('charis_direct_recipients')
  .select('id,recipient_email,provider_message_id,status,provider,error_code,updated_at,delivery_batch,retry_attempts')
  .eq('organization_id',org).eq('message_id',id.data).order('delivery_batch',{ascending:true}).order('updated_at',{ascending:true});
 if(error&&['42703','PGRST204'].includes(error.code||'')){
  const legacy=await db.from('charis_direct_recipients')
   .select('id,recipient_email,provider_message_id,status,provider,error_code,updated_at')
   .eq('organization_id',org).eq('message_id',id.data);
  rows=(legacy.data||[]).map(x=>({...x,delivery_batch:null,retry_attempts:0}));
  error=legacy.error;
 }
 const {data:branding}=message.design?await db.from('organization_branding').select('display_name,postal_address,primary_color').eq('organization_id',org).maybeSingle():{data:null};
 const storedDesign=designSchema.safeParse(message.design);
 let visualPreview='';
 if(storedDesign.success){try{visualPreview=renderCampaign({design:storedDesign.data,subject:message.subject,company:branding?.display_name||'Charis Microfinance Bank',address:branding?.postal_address||'',color:branding?.primary_color||'#40239a',testPreview:true,contact:{first_name:'Customer',last_name:'Example'}}).html;}catch{visualPreview='';}}
 const retryEligibleIds=canManage===true&&message.channel==='email'&&!error?await getRetryEligibleIds({
  organizationId:org,messageId:id.data,preferredProvider:message.preferred_provider||null,campaignStatus:message.status,
  hasUnresolvedOutcome:(rows||[]).some(row=>['sending','unknown'].includes(row.status))
 }):[];
 const phases=Array.from(new Set((rows||[]).map(r=>r.delivery_batch).filter((n):n is number=>typeof n==='number'))).sort((a,b)=>a-b);
 const totals=(rows||[]).reduce((all,row)=>({...all,[row.status]:(all[row.status]||0)+1}),{} as Record<string,number>);
 const waiting=(totals.pending||0)+(totals.sending||0);
 const attention=['failed','unknown','bounced','complained','blocked'].reduce((n,v)=>n+(totals[v]||0),0);
 return <WorkspaceShell title="Campaign delivery details" actions={<Link href="/dashboard/communications" className="btn secondary">Back to campaigns</Link>}>
 <section className="panel">
  <div className="charis-delivery-top">
   <h2>{message.title}</h2>
   <span className={'charis-history-status charis-history-status-'+(['queued','pending_approval','sending'].includes(message.status)?'pending':message.status==='completed'?'done':'review')}>{messageStatusLabel(message.status,message.scheduled_at)}</span>
   <div className="charis-delivery-meta">
    <span><Mail size={15}/>{message.channel.toUpperCase()}</span>
    <span><UsersRound size={15}/>{message.recipient_count} selected recipients</span>
    <span><Clock3 size={15}/>{new Date(message.created_at).toLocaleString('en-NG',{timeZone:'Africa/Lagos',dateStyle:'medium',timeStyle:'short'})} WAT</span>
   </div>
   <p className="charis-delivery-subject"><strong>Subject:</strong> {message.subject}</p>
   <p className="muted">Message type: {message.purpose.replaceAll('_',' ')} · Product: {message.product.replaceAll('_',' ')}</p>
   {message.scheduled_at&&<p className="muted">Scheduled for {new Date(message.scheduled_at).toLocaleString('en-NG',{timeZone:'Africa/Lagos',dateStyle:'medium',timeStyle:'short'})} WAT</p>}
   {message.scheduled_at&&new Date(message.scheduled_at).getTime()>Date.now()&&['queued','pending_approval'].includes(message.status)&&(message.created_by===account.id||isAdmin===true)&&<CancelScheduledCampaign id={message.id}/>}
   {canManage===true&&['queued','sending'].includes(message.status)&&<DirectStopControls messageId={message.id}/>}
   <div className="actions">{['completed','cancelled'].includes(message.status)&&message.channel==='email'&&<Link className="btn secondary" href={"/dashboard/communications/new?copy="+message.id}><Copy size={15}/> Edit as new</Link>}{canManage===true&&<DirectHistoryActions id={message.id} status={message.status} archived={Boolean(message.archived_at)}/>}</div>
  </div>
  <details className="charis-delivery-preview"><summary>View message content and email preview</summary>
   {visualPreview?<iframe title="Sent email design preview" sandbox="" referrerPolicy="no-referrer" loading="lazy" srcDoc={visualPreview} style={{width:'100%',height:530}}/>:<p style={{whiteSpace:'pre-wrap'}}>{message.body}</p>}
  </details>
 </section>
 <section className="panel">
  <div className="workspace-heading"><h2>Delivery results</h2><Link className="inline-link" href={'/dashboard/communications/history?id='+message.id}><RefreshCcw size={15}/> Refresh results</Link></div>
  <p role="status" className="charis-delivery-summary">{deliverySummaryText(totals)}</p>
  <DirectHistoryLiveRefresh enabled={['queued','sending'].includes(message.status)||waiting>0}/>
  {canManage===true&&message.channel==='email'&&<DirectDeliveryRecoveryActions messageId={message.id} showReconcile pendingCount={0}/>}
  {phases.length>0&&<div className="charis-batch-list" aria-label="Delivery groups of up to 50 recipients">
   <h3>Sending batches</h3>
   <p className="muted">Each group contains up to 50 customers. The system processes up to eight recipients at a time and moves to the next group only when earlier groups no longer have recipients waiting or sending.</p>
   {phases.map(phase=>{
    const items=(rows||[]).filter(r=>r.delivery_batch===phase);
    const count=(status:string)=>items.filter(r=>r.status===status).length;
    const pending=count('pending'),sending=count('sending'),delivered=count('delivered'),accepted=count('accepted');
    const failed=count('failed'),bounced=count('bounced'),unknown=count('unknown');
    const blocked=count('blocked'),complained=count('complained'),skipped=count('skipped'),unsubscribed=count('unsubscribed');
    const attention=failed+bounced+unknown+blocked+complained;
    const completed=items.length-pending-sending;
    const retried=items.some(r=>(r.retry_attempts||0)>0);
    const status=sending?'Sending':pending&&completed?'Partially processed':pending&&retried?'Retry queued':pending?'Not started / waiting':attention?'Completed · review outcomes':'Completed';
    const tone=sending||pending?'pending':attention?'review':'done';
    const lastUpdate=items.reduce((latest,r)=>Math.max(latest,new Date(r.updated_at).getTime()||0),0);
    return <article className="charis-batch-card" key={phase}>
     <div className="charis-batch-heading">
      <div><span className="charis-batch-eyebrow">Delivery group {phase}</span><h4>{items.length} recipients</h4></div>
      <span className={'charis-history-status charis-history-status-'+tone}>{status}</span>
     </div>
     <div className="charis-batch-counts">
      <div><strong>{delivered}</strong><span>Delivered</span></div>
      <div><strong>{accepted}</strong><span>Sent · Accepted by provider</span></div>
      <div><strong>{pending}</strong><span>Not sent yet</span></div>
      <div><strong>{sending}</strong><span>Sending now</span></div>
      <div><strong>{failed}</strong><span>Failed</span></div>
      <div><strong>{bounced}</strong><span>Bounced</span></div>
      <div><strong>{unknown}</strong><span>Needs review</span></div>
      <div><strong>{blocked+complained}</strong><span>Blocked / complaint</span></div>
      <div><strong>{skipped+unsubscribed}</strong><span>Skipped / unsubscribed</span></div>
     </div>
     <p className="charis-batch-footnote">{completed} of {items.length} recipients have a recorded outcome. Sent means accepted by the provider; it is not the same as delivered.{lastUpdate?' Last recipient update: '+new Date(lastUpdate).toLocaleString('en-NG',{timeZone:'Africa/Lagos',dateStyle:'medium',timeStyle:'short'})+' WAT.':''}</p>
     {pending>0&&<div className="charis-batch-action">
      {canManage===true&&message.channel==='email'&&<DirectStopControls messageId={message.id} batchNumber={phase}/>}
      {sending>0?<p className="muted">This group has a recipient recorded as sending. Wait for its outcome or reconcile with the provider before starting another retry.</p>:
       canManage===true&&message.channel==='email'&&<DirectDeliveryRecoveryActions messageId={message.id} batchNumber={phase} pendingCount={pending} showReconcile={false}/>}
     </div>}
    </article>;
   })}
  </div>}
  {phases.length===0&&canManage===true&&message.channel==='email'&&<DirectDeliveryRecoveryActions messageId={message.id} pendingCount={totals.pending||0}/>}
  <div className="charis-delivery-kpis">
   <div><span>Delivered</span><strong>{totals.delivered||0}</strong><small>Provider-confirmed delivery</small></div>
   <div><span>Sent</span><strong>{totals.accepted||0}</strong><small>Accepted by the email provider</small></div>
   <div><span>Not sent yet</span><strong>{totals.pending||0}</strong><small>Still waiting in the queue</small></div>
   <div><span>Sending now</span><strong>{totals.sending||0}</strong><small>Currently being processed</small></div>
   <div><span>Needs attention</span><strong>{attention}</strong><small>Failed, bounced, blocked or unknown</small></div>
   <div><span>Skipped / unsubscribed</span><strong>{(totals.skipped||0)+(totals.unsubscribed||0)}</strong><small>Held back and not submitted</small></div>
   <div><span>Opened</span><strong>{engagement.unique_openers||0}</strong><small>Unique recipients who opened</small></div>
   <div><span>Clicked</span><strong>{engagement.unique_clickers||0}</strong><small>Unique recipients who clicked</small></div>
   <div><span>Recorded outcomes</span><strong>{(rows||[]).length}</strong><small>Individual recipient records</small></div>
  </div>
  <p className="charis-delivery-explain"><strong>How to interpret these figures:</strong> Sent means the email provider accepted the request. It does not prove inbox delivery or that the customer read the message. Delivered is shown only when the provider reports it. Not all providers report delivery events.</p>
  {error?<p className="feedback-error" role="alert">Unable to load recipient outcomes. Refresh this page or contact your administrator.</p>:
   <DirectRecipientOutcomes rows={rows||[]} messageId={message.id} canManage={canManage===true} retryEligibleIds={retryEligibleIds}/>}
 </section>
 </WorkspaceShell>;
}
