'use client';

import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {RefreshCcw,PlayCircle} from 'lucide-react';

export function DirectDeliveryRecoveryActions({messageId,pendingCount=0,batchNumber,showReconcile=true}:{messageId:string;pendingCount?:number;batchNumber?:number;showReconcile?:boolean}){
  const router=useRouter();
  const [busy,setBusy]=useState<'reconcile'|'process'|null>(null);
  const [notice,setNotice]=useState('');
  async function run(action:'reconcile'|'process'){
    const label=batchNumber?'Group '+batchNumber:'campaign';
    if(action==='process'&&(!pendingCount||!window.confirm(
      'Resume '+label+': up to '+Math.min(pendingCount,batchNumber?50:60)+' of '+pendingCount+' pending customer emails will be checked again and submitted in controlled groups of six. Every address is revalidated immediately before provider submission. Accepted, uncertain, failed and suppressed recipients will not be resent. Delivered recipients are never replayed. Continue?'
    )))return;
    setBusy(action);setNotice('');
    try{
      const response=await fetch(action==='reconcile'?'/api/communications/reconcile':'/api/communications/process-pending',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({messageId,...(batchNumber?{batchNumber}:{})}),cache:'no-store'
      });
      const data=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(data.error||'The requested delivery action could not be completed.');
      if(action==='reconcile'){
        setNotice('Checked '+data.checked+' SendByte messages; recorded '+data.eventsRecorded+' delivery events; ignored '+(data.ignored||0)+' unsupported events; '+data.failed+' lookups failed.'+(data.moreMayRemain?' More than 500 messages may need reconciliation; run this action again after reviewing the updated results.':''));
      }else{
        const outcomes=Object.entries(data.outcomes||{}).map(([key,value])=>key+': '+value).join(', ');
        setNotice(label+': processed '+data.processed+' recipients. '+(data.pendingRemaining||0)+' still waiting. '+(outcomes||'No eligible recipients were processed')+'.'+(data.needsReview?' Processing stopped because an outcome needs provider review. Reconcile before continuing.':''));
      }
      router.refresh();
    }catch(error){
      setNotice(error instanceof Error?error.message:'Delivery action failed.');
    }finally{setBusy(null);}
  }
  return <div className="charis-delivery-recovery">
    <div className="actions">
      {showReconcile&&<button className="btn secondary" type="button" disabled={busy!==null} onClick={()=>run('reconcile')}>
        <RefreshCcw size={15}/>{busy==='reconcile'?'Checking SendByte…':'Reconcile with SendByte'}
      </button>}
      {pendingCount>0&&<button className="btn" type="button" disabled={busy!==null} onClick={()=>run('process')}>
        <PlayCircle size={15}/>{busy==='process'?'Processing…':batchNumber?'Retry pending in Group '+batchNumber+' ('+pendingCount+')':'Process pending ('+pendingCount+')'}
      </button>}
    </div>
    {notice&&<p className="muted" role="status" aria-live="polite">{notice}</p>}
    {showReconcile&&<p className="muted">Reconciliation checks SendByte records without sending another email.</p>}
    {pendingCount>0&&<p className="muted">Before every retry, the system checks the saved address again, including email format, domain mail routing and suppression/opt-out status. Addresses that fail are held back and their reason is recorded. Provider-accepted and uncertain emails are never replayed.</p>}
  </div>;
}
