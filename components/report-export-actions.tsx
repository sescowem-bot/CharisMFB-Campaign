'use client';
import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {FileDown,FileSpreadsheet,FileText,RefreshCw} from 'lucide-react';
export function ReportExportActions({href,xlsxHref,csvHref}:{href:string;xlsxHref:string;csvHref:string}){return <div className="report-export-actions"><a className="btn secondary report-export-button" href={href} download><FileDown size={16}/> Download PDF</a><a className="btn secondary report-export-button" href={xlsxHref} download><FileSpreadsheet size={16}/> Excel workbook</a><a className="btn secondary report-export-button" href={csvHref} download><FileText size={16}/> CSV data</a></div>;}
export function ReportSyncAction({from,to}:{from:string;to:string}){
 const router=useRouter(),[offset,setOffset]=useState(0),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 async function sync(){
  setBusy(true);setNotice('');
  try{
   const response=await fetch('/api/reports/campaigns/sync',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({from,to,offset}),cache:'no-store'});
   const data=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(data.error||'Activity could not be refreshed.');
   const next=typeof data.nextOffset==='number'?data.nextOffset:offset;
   setOffset(next);
   setNotice(data.moreMayRemain?'Activity updated. Select Sync activity again to check the next group.':('Activity updated. '+(data.eventsRecorded||0)+' new events recorded.'));
   router.refresh();
  }catch(error){setNotice(error instanceof Error?error.message:'Activity could not be refreshed.');}
  finally{setBusy(false);}
 }
 return <div className="report-sync-wrap"><button className="btn secondary" type="button" onClick={sync} disabled={busy}><RefreshCw size={15}/>{busy?'Syncing…':'Sync activity'}</button>{notice&&<small role="status">{notice}</small>}</div>;
}
