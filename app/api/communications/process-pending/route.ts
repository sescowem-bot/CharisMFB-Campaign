import {NextResponse} from 'next/server';
import {z} from 'zod';
import {currentAccount} from '@/lib/auth/account';
import {supabaseServer} from '@/lib/supabase/server';
import {emailServiceDb} from '@/lib/email/server';
import {sendDirectBatch} from '@/lib/direct/dispatch';

export const runtime='nodejs';
export const maxDuration=120;
const requestSchema=z.object({messageId:z.string().uuid()});

export async function POST(request:Request){
  const account=await currentAccount();
  if(!account)return NextResponse.json({error:'Verified staff sign-in required'},{status:401});
  const db=await supabaseServer();
  const {data:allowed,error:permissionError}=await db.rpc('charis_direct_can_manage_history',{p_org:account.workspace.id});
  if(permissionError||allowed!==true)return NextResponse.json({error:'Campaign delivery management access required'},{status:403});
  let input:z.infer<typeof requestSchema>;
  try{input=requestSchema.parse(await request.json());}
  catch{return NextResponse.json({error:'A valid campaign reference is required'},{status:400});}

  const {data:campaign,error:campaignError}=await db.from('charis_direct_messages')
    .select('id,status,channel')
    .eq('organization_id',account.workspace.id).eq('id',input.messageId).maybeSingle();
  if(campaignError||!campaign)return NextResponse.json({error:'Campaign not found'},{status:404});
  if(campaign.channel!=='email'||!['sending','queued'].includes(campaign.status)){
    return NextResponse.json({error:'Only active email campaigns can resume pending recipients'},{status:409});
  }

  const service=emailServiceDb();
  // A preparation failure with no provider message ID is safe to return to the
  // queue. Unknown/accepted requests are never reset or resent here.
  const {data:requeuedRows,error:requeueError}=await service.from('charis_direct_recipients')
    .update({status:'pending',provider:null,error_code:null,updated_at:new Date().toISOString()})
    .eq('organization_id',account.workspace.id).eq('message_id',input.messageId)
    .eq('status','failed').is('provider_message_id',null)
    .in('error_code',['preparation_failed','sender_preparation_failed'])
    .select('id');
  if(requeueError)return NextResponse.json({error:'Unable to safely requeue preparation failures'},{status:503});

  let result;
  try{result=await sendDirectBatch(6,{org:account.workspace.id,message:input.messageId});}
  catch{return NextResponse.json({error:'The delivery worker stopped. Check the campaign history before retrying.'},{status:503});}
  if(result.outcomes.disabled)return NextResponse.json({
    error:'Email delivery is currently disabled by the production sending controls.',
    requeued:(requeuedRows||[]).length
  },{status:409});
  const {error:heartbeatError}=await service.rpc('charis_worker_heartbeat_060',{
    p_processed:result.processed,p_legacy:0
  });
  if(heartbeatError)return NextResponse.json({error:'Batch was processed but worker health could not be recorded. Refresh campaign history before continuing.'},{status:503});
  return NextResponse.json({
    requeued:(requeuedRows||[]).length,
    processed:result.processed,
    outcomes:result.outcomes
  });
}
