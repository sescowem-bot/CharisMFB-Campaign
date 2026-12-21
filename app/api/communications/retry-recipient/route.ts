import {sameOrigin} from '@/lib/security/request';
import {NextResponse} from 'next/server';
import {z} from 'zod';
import {currentAccount} from '@/lib/auth/account';
import {supabaseServer} from '@/lib/supabase/server';
import {emailServiceDb} from '@/lib/email/server';
import {sendDirectBatch} from '@/lib/direct/dispatch';

export const runtime='nodejs';
export const maxDuration=120;
const schema=z.object({
  messageId:z.string().uuid(),
  recipientIds:z.array(z.string().uuid()).min(1).max(100).optional(),
  allEligible:z.boolean().optional()
}).refine(value=>(value.recipientIds?.length||0)>0||value.allEligible===true);

export async function POST(request:Request){
  if(!sameOrigin(request))return NextResponse.json({error:'Cross-origin requests are not allowed'},{status:403});
  const account=await currentAccount();
  if(!account)return NextResponse.json({error:'Verified staff sign-in required'},{status:401});
  const db=await supabaseServer();
  const {data:allowed,error:permissionError}=await db.rpc('charis_direct_can_manage_history',{p_org:account.workspace.id});
  if(permissionError||allowed!==true)return NextResponse.json({error:'Campaign delivery management access required'},{status:403});
  let input:z.infer<typeof schema>;
  try{input=schema.parse(await request.json());}
  catch{return NextResponse.json({error:'Select one or more eligible failed recipients.'},{status:400});}
  const {data:campaign,error:campaignError}=await db.from('charis_direct_messages')
    .select('id,status,channel')
    .eq('organization_id',account.workspace.id).eq('id',input.messageId).maybeSingle();
  if(campaignError||!campaign)return NextResponse.json({error:'Campaign not found'},{status:404});
  if(campaign.channel!=='email'||!['sending','queued','completed'].includes(campaign.status)){
    return NextResponse.json({error:'This campaign is not active. Reconcile uncertain provider outcomes before resuming it.'},{status:409});
  }
  const service=emailServiceDb();
  const {data:requeued,error:requeueError}=await service.rpc('charis_direct_requeue_093',{
    p_org:account.workspace.id,
    p_message:input.messageId,
    p_recipient_ids:input.allEligible?null:input.recipientIds,
    p_actor:account.id
  });
  if(requeueError)return NextResponse.json({error:'No selected recipient passed the current safety checks. A retry requires a recently validated email, active consent, no suppression and a verified sender domain where applicable.'},{status:409});

  let processed=0,outcomes:Record<string,number>={};
  // A single-recipient retry targets that exact row. Bulk retries are queued
  // for the scheduled worker; this avoids accidentally sending a different
  // pending recipient while claiming to retry the selected address.
  if(input.recipientIds?.length===1&&Number(requeued)>0){
    try{
      const result=await sendDirectBatch(1,{org:account.workspace.id,message:input.messageId,recipient:input.recipientIds[0]});
      processed=result.processed;outcomes=result.outcomes;
    }catch{
      return NextResponse.json({requeued:Number(requeued),processed:0,queued:true,error:'The recipient is safely queued, but immediate processing failed. The scheduled worker can continue later.'},{status:503});
    }
  }
  return NextResponse.json({
    requeued:Number(requeued)||0,
    processed,
    queued:!input.recipientIds||input.recipientIds.length!==1||processed===0,
    outcomes
  });
}
