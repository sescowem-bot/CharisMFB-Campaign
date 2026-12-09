import {sameOrigin} from '@/lib/security/request';
import {NextResponse} from 'next/server';
import {z} from 'zod';
import {currentAccount} from '@/lib/auth/account';
import {supabaseServer} from '@/lib/supabase/server';
import {emailServiceDb} from '@/lib/email/server';
import {sendDirectBatch} from '@/lib/direct/dispatch';

export const runtime='nodejs';
export const maxDuration=120;
const requestSchema=z.object({messageId:z.string().uuid(),batchNumber:z.number().int().min(1).max(200).optional()});

export async function POST(request:Request){
  if(!sameOrigin(request))return NextResponse.json({error:'Cross-origin requests are not allowed'},{status:403});
  const account=await currentAccount();
  if(!account)return NextResponse.json({error:'Verified staff sign-in required'},{status:401});
  const db=await supabaseServer();
  const {data:allowed,error:permissionError}=await db.rpc('charis_direct_can_manage_history',{p_org:account.workspace.id});
  if(permissionError||allowed!==true)return NextResponse.json({error:'Campaign delivery management access required'},{status:403});
  let input:z.infer<typeof requestSchema>;
  try{input=requestSchema.parse(await request.json());}
  catch{return NextResponse.json({error:'A valid campaign and delivery group are required'},{status:400});}
  const {data:campaign,error:campaignError}=await db.from('charis_direct_messages')
    .select('id,status,channel,scheduled_at').eq('organization_id',account.workspace.id)
    .eq('id',input.messageId).maybeSingle();
  if(campaignError||!campaign)return NextResponse.json({error:'Campaign not found'},{status:404});
  if(campaign.channel!=='email'||!['queued','sending','completed'].includes(campaign.status))
    return NextResponse.json({error:'Only queued or previously processed email campaigns with unsent recipients can be resumed.'},{status:409});
  if(campaign.scheduled_at&&new Date(campaign.scheduled_at).getTime()>Date.now())
    return NextResponse.json({error:'This campaign is scheduled for a later time. It cannot be started early.'},{status:409});

  const service=emailServiceDb();
  let pendingQuery=service.from('charis_direct_recipients').select('id',{count:'exact',head:true})
    .eq('organization_id',account.workspace.id).eq('message_id',input.messageId).eq('status','pending');
  if(input.batchNumber)pendingQuery=pendingQuery.eq('delivery_batch',input.batchNumber);
  const {count:pendingCount,error:pendingError}=await pendingQuery;
  if(pendingError)return NextResponse.json({error:'Unable to verify the pending recipients for this batch.'},{status:503});
  if(!pendingCount)return NextResponse.json({error:'This batch has no recipients waiting to be sent. Refresh the delivery results.'},{status:409});
  if(input.batchNumber){
    const {count:inFlightCount,error:inFlightError}=await service.from('charis_direct_recipients')
      .select('id',{count:'exact',head:true}).eq('organization_id',account.workspace.id)
      .eq('message_id',input.messageId).eq('delivery_batch',input.batchNumber).eq('status','sending');
    if(inFlightError)return NextResponse.json({error:'Unable to verify whether this batch is already sending.'},{status:503});
    if(inFlightCount)return NextResponse.json({error:'This batch already has a recipient sending. Wait for that result or reconcile before retrying.'},{status:409});
    if(input.batchNumber>1){
      const {count:priorWaiting,error:priorError}=await service.from('charis_direct_recipients')
        .select('id',{count:'exact',head:true}).eq('organization_id',account.workspace.id)
        .eq('message_id',input.messageId).lt('delivery_batch',input.batchNumber).in('status',['pending','sending']);
      if(priorError)return NextResponse.json({error:'Unable to verify earlier delivery groups.'},{status:503});
      if(priorWaiting)return NextResponse.json({error:'Complete the earlier delivery group before starting this one.'},{status:409});
    }
  }

  const {count:uncertainCount,error:uncertainError}=await service.from('charis_direct_recipients')
    .select('id',{count:'exact',head:true}).eq('organization_id',account.workspace.id)
    .eq('message_id',input.messageId).eq('status','unknown');
  if(uncertainError)return NextResponse.json({error:'Unable to check for uncertain provider outcomes. Reconcile before retrying.'},{status:503});
  if(uncertainCount)return NextResponse.json({error:'A previous email has an uncertain provider outcome. Reconcile with the provider before starting another batch; uncertain emails will not be resent.'},{status:409});

  if(campaign.status==='completed'){
    const {count:sendingCount,error:sendingError}=await service.from('charis_direct_recipients')
      .select('id',{count:'exact',head:true}).eq('organization_id',account.workspace.id)
      .eq('message_id',input.messageId).eq('status','sending');
    if(sendingError)return NextResponse.json({error:'Unable to verify active sending attempts. Refresh before continuing.'},{status:503});
    if(sendingCount)return NextResponse.json({error:'Some recipients are still recorded as sending. Reconcile their outcomes before resuming pending recipients.'},{status:409});
    const {error:reopenError}=await service.from('charis_direct_messages')
      .update({status:'sending',updated_at:new Date().toISOString()})
      .eq('organization_id',account.workspace.id).eq('id',input.messageId).eq('status','completed');
    if(reopenError)return NextResponse.json({error:'The campaign could not be safely reopened. Contact an administrator.'},{status:503});
  }

  let processed=0,batches=0,needsReview=false,disabled=false;
  const outcomes:Record<string,number>={};
  for(let index=0;index<10;index++){
    let result;
    try{result=await sendDirectBatch(6,{org:account.workspace.id,message:input.messageId,...(input.batchNumber?{batch:input.batchNumber}:{})});}
    catch{return NextResponse.json({error:'The delivery worker stopped. Refresh campaign history before continuing.',processed,batches,outcomes},{status:503});}
    processed+=result.processed;batches++;
    for(const [key,value] of Object.entries(result.outcomes))outcomes[key]=(outcomes[key]||0)+Number(value||0);
    const {error:heartbeatError}=await service.rpc('charis_worker_heartbeat_060',{p_processed:result.processed,p_legacy:0});
    if(heartbeatError)return NextResponse.json({error:'A batch was processed but worker health could not be recorded. Refresh campaign history before continuing.',processed,batches,outcomes},{status:503});
    if(result.outcomes.disabled){disabled=true;break;}
    if((result.outcomes.unknown||0)>0){needsReview=true;break;}
    if(result.processed<6)break;
  }
  if(disabled&&processed===0)return NextResponse.json({error:'Email delivery is currently disabled by the production sending controls.'},{status:409});
  let remainingQuery=service.from('charis_direct_recipients').select('id',{count:'exact',head:true})
    .eq('organization_id',account.workspace.id).eq('message_id',input.messageId).eq('status','pending');
  if(input.batchNumber)remainingQuery=remainingQuery.eq('delivery_batch',input.batchNumber);
  const {count:remaining}=await remainingQuery;
  return NextResponse.json({processed,batches,outcomes,needsReview,disabled,pendingRemaining:remaining||0,moreMayRemain:(remaining||0)>0});
}
