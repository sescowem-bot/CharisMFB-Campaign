'use client';

import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {RefreshCcw,PlayCircle} from 'lucide-react';

export function DirectDeliveryRecoveryActions({messageId}:{messageId:string}){
  const router=useRouter();
  const [busy,setBusy]=useState<'reconcile'|'process'|null>(null);
  const [notice,setNotice]=useState('');
  async function run(action:'reconcile'|'process'){
    setBusy(action);setNotice('');
    try{
      const response=await fetch(action==='reconcile'?'/api/communications/reconcile':'/api/communications/process-pending',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({messageId}),cache:'no-store'
      });
      const data=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(data.error||'The requested delivery action could not be completed.');
      if(action==='reconcile'){
        setNotice(`Checked ${data.checked} SendByte messages; recorded ${data.eventsRecorded} delivery events; ${data.failed} lookups failed.`);
      }else{
        const outcomes=Object.entries(data.outcomes||{}).map(([key,value])=>key+': '+value).join(', ');
        setNotice(`Requeued ${data.requeued} safe preparation failures. Processed ${data.processed} recipients. ${outcomes||'No eligible recipients were processed'}.`);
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
      <button className="btn" type="button" disabled={busy!==null} onClick={()=>run('process')}>
        <PlayCircle size={15}/>{busy==='process'?'Processing batch…':'Process pending recipients'}
      </button>
    </div>
    {notice&&<p className="muted" role="status" aria-live="polite">{notice}</p>}
    <p className="muted">Reconciliation never sends another email. Processing handles up to six unassigned recipients and only requeues preparation failures with no provider message ID.</p>
  </div>;
}
