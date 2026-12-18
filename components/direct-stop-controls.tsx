'use client';
import {useActionState} from 'react';
import {stopDirectBatch,stopDirectCampaign} from '@/app/dashboard/communications/history/actions';

export function DirectStopControls({messageId,batchNumber}:{messageId:string;batchNumber?:number}){
 const [campaignState,campaignAction,campaignPending]=useActionState(stopDirectCampaign,{});
 const [batchState,batchAction,batchPending]=useActionState(stopDirectBatch,{});
 if(batchNumber!==undefined)return <form action={batchAction} className="actions"
  onSubmit={e=>{if(!window.confirm(`Stop batch ${batchNumber}? Waiting recipients in this batch will not be sent. Emails already being submitted may still complete.`))e.preventDefault();}}>
  <input type="hidden" name="id" value={messageId}/><input type="hidden" name="batch" value={batchNumber}/>
  <button type="submit" className="btn secondary" disabled={batchPending}>{batchPending?'Stopping…':`Stop batch ${batchNumber}`}</button>
  {batchState.error&&<p role="alert" className="feedback-error">{batchState.error}</p>}
  {batchState.success&&<p role="status" className="feedback-success">{batchState.success}</p>}
 </form>;
 return <form action={campaignAction} className="actions"
  onSubmit={e=>{if(!window.confirm('Stop this campaign now? All waiting recipients across its batches will be held. An email already being submitted to the provider may still complete.'))e.preventDefault();}}>
  <input type="hidden" name="id" value={messageId}/>
  <button type="submit" className="btn secondary" disabled={campaignPending}>{campaignPending?'Stopping…':'Stop campaign'}</button>
  {campaignState.error&&<p role="alert" className="feedback-error">{campaignState.error}</p>}
  {campaignState.success&&<p role="status" className="feedback-success">{campaignState.success}</p>}
 </form>;
}
