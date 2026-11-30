'use client';

import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {RefreshCcw,PlayCircle} from 'lucide-react';

export function DirectDeliveryRecoveryActions({messageId,pendingCount=0}:{messageId:string;pendingCount?:number}){
  const router=useRouter();
  const [busy,setBusy]=useState<'reconcile'|'process'|null>(null);
  const [notice,setNotice]=useState('');
  async function run(action:'reconcile'|'process'){
    if(action==='process'&&(!pendingCount||!window.confirm(`This will submit up to ${Math.min(pendingCount,60)} of ${pendingCount} pending customer emails in controlled batches. Accepted, uncertain, failed and suppressed recipients will not be resent. Continue?`)))return;
    setBusy(action);setNotice('');
    try{
      const response=await fetch(action==='reconcile'?'/api/communications/reconcile':'/api/communications/process-pending',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({messageId}),cache:'no-store'
      });
      const data=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(data.error||'The requested delivery action could not be completed.');
      if(action==='reconcile'){
        setNotice(`Checked ${data.checked} SendByte messages; recorded ${data.eventsRecorded} delivery events; ignored ${data.ignored||0} unsupported events; ${data.failed} lookups failed.${data.moreMayRemain?' More than 500 messages may need reconciliation; run this action again after reviewing the updated results.':''}`);
      }else{
        const outcomes=Object.entries(data.outcomes||{}).map(([key,value])=>key+': '+value).join(', ');
        setNotice(`Processed ${data.processed} pending recipients across ${data.batches} batches. ${outcomes||'No eligible recipients were processed'}.${data.needsReview?' Processing stopped because an outcome needs provider review.':''}${data.moreMayRemain?' More pending recipients may remain; run the next batch when ready.':''}`);
      }
      router.refresh();
    }catch(error){
      setNotice(error instanceof Error?error.message:'Delivery action failed.');
    }finally{setBusy(null);}
  }
  return <div className="charis-delivery-recovery">
    <div className="actions">
      <button className="btn secondary" type="button" disabled={busy!==null} onClick={()=>run('reconcile')}>
        <RefreshCcw size={15}/>{busy==='reconcile'?'Checking SendByte…':'Reconcile with SendByte'}
      </button>
      <button className="btn" type="button" disabled={busy!==null||pendingCount===0} onClick={()=>run('process')}>
        <PlayCircle size={15}/>{busy==='process'?'Processing batch…':`Process pending (${pendingCount})`}
      </button>
    </div>
    {notice&&<p className="muted" role="status" aria-live="polite">{notice}</p>}
    <p className="muted">Reconciliation never sends another email. Processing requires confirmation and sends up to 60 pending recipients in batches of six. It stops on uncertain provider outcomes. It never resends accepted recipients or resets failed recipients.</p>
  </div>;
}
