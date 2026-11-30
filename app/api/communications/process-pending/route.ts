import {sameOrigin} from '@/lib/security/request';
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
  if(!sameOrigin(request))return NextResponse.json({error:'Cross-origin requests are not allowed'},{status:403});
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
  let processed=0,batches=0,needsReview=false,disabled=false;
  const outcomes:Record<string,number>={};
  for(let index=0;index<10;index++){
    let result;
    try{result=await sendDirectBatch(6,{org:account.workspace.id,message:input.messageId});}
    catch{return NextResponse.json({error:'The delivery worker stopped. Refresh campaign history before continuing.',processed,batches,outcomes},{status:503});}
    processed+=result.processed;batches++;
    for(const [key,value] of Object.entries(result.outcomes))outcomes[key]=(outcomes[key]||0)+Number(value||0);
    const {error:heartbeatError}=await service.rpc('charis_worker_heartbeat_060',{
      p_processed:result.processed,p_legacy:0
    });
    if(heartbeatError)return NextResponse.json({error:'A batch was processed but worker health could not be recorded. Refresh campaign history before continuing.',processed,batches,outcomes},{status:503});
    if(result.outcomes.disabled){disabled=true;break;}
    if((result.outcomes.unknown||0)>0){needsReview=true;break;}
    if(result.processed<6)break;
  }
  if(disabled&&processed===0)return NextResponse.json({error:'Email delivery is currently disabled by the production sending controls.'},{status:409});
  return NextResponse.json({processed,batches,outcomes,needsReview,disabled,moreMayRemain:processed===60});
}
