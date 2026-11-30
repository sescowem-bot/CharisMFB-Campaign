import {sameOrigin} from '@/lib/security/request';
import {createHash} from 'node:crypto';
import {NextResponse} from 'next/server';
import {z} from 'zod';
import {currentAccount} from '@/lib/auth/account';
import {supabaseServer} from '@/lib/supabase/server';
import {emailServiceDb} from '@/lib/email/server';

export const runtime='nodejs';
export const maxDuration=120;

const requestSchema=z.object({messageId:z.string().uuid()});
const eventTypes:Record<string,string>={
  'email.sent':'accepted','sent':'accepted',
  'email.delivered':'delivered','delivered':'delivered',
  'bounced':'bounce','bounce':'bounce',
  'email.complained':'complaint','complained':'complaint','complaint':'complaint',
  'email.failed':'failed','failed':'failed',
  'email.delivery_delayed':'delayed','delivery_delayed':'delayed','delayed':'delayed',
  'email.opened':'opened','opened':'opened',
  'email.clicked':'clicked','clicked':'clicked',
  'email.unsubscribed':'unsubscribe','unsubscribed':'unsubscribe','unsubscribe':'unsubscribe',
  'email.suppressed':'blocked','suppressed':'blocked','blocked':'blocked'
};

type SendByteEvent={type?:unknown;created_at?:unknown;payload?:unknown};
type SendByteEmail={events?:SendByteEvent[];status?:unknown};

export async function POST(request:Request){
  if(!sameOrigin(request))return NextResponse.json({error:'Cross-origin requests are not allowed'},{status:403});
  const account=await currentAccount();
  if(!account)return NextResponse.json({error:'Verified staff sign-in required'},{status:401});
  const db=await supabaseServer();
  const {data:allowed,error:permissionError}=await db.rpc('charis_direct_can_manage_history',{p_org:account.workspace.id});
  if(permissionError||allowed!==true)return NextResponse.json({error:'Campaign delivery management access required'},{status:403});

  let parsed:z.infer<typeof requestSchema>;
  try{parsed=requestSchema.parse(await request.json());}
  catch{return NextResponse.json({error:'A valid campaign reference is required'},{status:400});}

  const apiKey=process.env.SENDBYTE_READ_API_KEY||process.env.SENDBYTE_API_KEY||'';
  if(!apiKey)return NextResponse.json({error:'SendByte API access is not configured'},{status:503});
  const service=emailServiceDb();
  const {data:recipients,error:queryError}=await service.from('charis_direct_recipients')
    .select('id,provider_message_id')
    .eq('organization_id',account.workspace.id)
    .eq('message_id',parsed.messageId)
    .eq('provider','sendbyte')
    .not('provider_message_id','is',null)
    .in('status',['accepted','unknown'])
    .limit(50);
  if(queryError)return NextResponse.json({error:'Unable to load provider message references'},{status:503});

  let checked=0,recorded=0,failed=0;
  for(let i=0;i<(recipients||[]).length;i+=5){
    const group=(recipients||[]).slice(i,i+5);
    await Promise.all(group.map(async recipient=>{
      try{
        const response=await fetch('https://api.sendbyte.africa/v1/emails/'+encodeURIComponent(recipient.provider_message_id),{
          method:'GET',headers:{Authorization:'Bearer '+apiKey,Accept:'application/json'},
          cache:'no-store',signal:AbortSignal.timeout(15000)
        });
        if(!response.ok)throw new Error('SendByte lookup failed');
        const body=await response.json() as SendByteEmail & {data?:SendByteEmail};
        const detail=(body.data&&typeof body.data==='object'?body.data:body) as SendByteEmail;
        checked++;
        for(const event of Array.isArray(detail.events)?detail.events:[]){
          const rawType=String(event.type||'').toLowerCase();
          const bounceType=event.payload&&typeof event.payload==='object'?String((event.payload as Record<string,unknown>).bounce_type||'').toLowerCase():'';
          const type=rawType==='email.bounced'?(bounceType==='soft'?'soft_bounce':'bounce'):eventTypes[rawType];
          const occurredAt=typeof event.created_at==='string'?new Date(event.created_at):null;
          if(!type||!occurredAt||Number.isNaN(occurredAt.getTime()))continue;
          const key=createHash('sha256').update(JSON.stringify([
            recipient.provider_message_id,event.type,event.created_at,event.payload||null
          ])).digest('hex');
          const {error}=await service.rpc('charis_direct_event_093',{
            p_provider:'sendbyte',p_key:key,p_message:recipient.provider_message_id,
            p_type:type,p_time:occurredAt.toISOString()
          });
          if(error)throw new Error('Delivery event could not be stored');
          recorded++;
        }
      }catch{failed++;}
    }));
  }
  return NextResponse.json({checked:checked,eventsRecorded:recorded,failed,remaining:Math.max(0,(recipients||[]).length-checked)});
}
