import {createHash} from 'node:crypto';
import {NextResponse} from 'next/server';
import {z} from 'zod';
import {sameOrigin} from '@/lib/security/request';
import {currentAccount} from '@/lib/auth/account';
import {emailServiceDb} from '@/lib/email/server';
import {reportFilters} from '@/lib/analytics/report';
import {recordProviderEvent} from '@/lib/delivery/record-events';
export const runtime='nodejs';
export const maxDuration=120;
const schema=z.object({from:z.string(),to:z.string(),offset:z.number().int().min(0).max(100000).default(0)});
type Event={type?:unknown;created_at?:unknown;payload?:unknown};
type EmailDetail={events?:Event[];data?:EmailDetail};
const eventTypes:Record<string,string>={'email.sent':'accepted','sent':'accepted','email.delivered':'delivered','delivered':'delivered','email.bounced':'bounce','email.complained':'complaint','email.failed':'failed','email.delivery_delayed':'delayed','email.opened':'opened','opened':'opened','email.clicked':'clicked','email.click':'clicked','email.link.clicked':'clicked','link.clicked':'clicked','click':'clicked','clicked':'clicked','email.unsubscribed':'unsubscribe','email.suppressed':'blocked'};
function mapEvent(event:Event,messageId:string,index:number){
 const raw=String(event.type||'').toLowerCase(),payload=event.payload&&typeof event.payload==='object'?event.payload as Record<string,unknown>:{};
 let type=eventTypes[raw];
 if(raw==='email.bounced')type=String(payload.bounce_type||'hard').toLowerCase()==='soft'?'soft_bounce':'bounce';
 const date=typeof event.created_at==='string'?new Date(event.created_at):null;
 if(!type||!date||Number.isNaN(date.getTime()))return null;
 const key=createHash('sha256').update(JSON.stringify([messageId,index,raw,event.created_at,event.payload||null])).digest('hex');
 return {key,message:messageId,type,time:date.toISOString()};
}
export async function POST(request:Request){
 if(!sameOrigin(request))return NextResponse.json({error:'Cross-origin requests are not allowed'},{status:403});
 const account=await currentAccount();
 if(!account)return NextResponse.json({error:'Verified staff sign-in required'},{status:401});
 if(!account.owner&&!account.permissions.includes('reports.view'))return NextResponse.json({error:'Reporting access denied'},{status:403});
 let input:z.infer<typeof schema>;
 try{input=schema.parse(await request.json());}catch{return NextResponse.json({error:'Choose a valid reporting period.'},{status:400});}
 let filters:ReturnType<typeof reportFilters>;
 try{filters=reportFilters(new URLSearchParams({org:account.workspace.id,from:input.from,to:input.to}));}catch{return NextResponse.json({error:'Choose a valid reporting period of up to 366 days.'},{status:400});}
 const apiKey=process.env.SENDBYTE_API_KEY||'';
 if(!apiKey)return NextResponse.json({error:'Activity refresh is not configured.'},{status:503});
 const db=emailServiceDb();
 const {data:messages,error:messageError}=await db.from('charis_direct_messages').select('id')
  .eq('organization_id',account.workspace.id).eq('channel','email')
  .gte('created_at',filters.p_from).lt('created_at',filters.p_until)
  .order('created_at',{ascending:false}).limit(1000);
 if(messageError)return NextResponse.json({error:'Campaign records could not be loaded.'},{status:503});
 const ids=(messages||[]).map(row=>row.id);
 if(!ids.length)return NextResponse.json({checked:0,eventsRecorded:0,failed:0,nextOffset:input.offset,moreMayRemain:false});
 const {data:recipients,error:recipientError}=await db.from('charis_direct_recipients')
  .select('provider_message_id').eq('organization_id',account.workspace.id).eq('provider','sendbyte')
  .in('message_id',ids).not('provider_message_id','is',null)
  .order('created_at',{ascending:true}).range(input.offset,input.offset+99);
 if(recipientError)return NextResponse.json({error:'Recipient records could not be loaded.'},{status:503});
 let checked=0,eventsRecorded=0,failed=0,ignored=0;
 const rows=recipients||[];
 for(let i=0;i<rows.length;i+=5){
  await Promise.all(rows.slice(i,i+5).map(async row=>{
   const messageId=String(row.provider_message_id||'');if(!messageId)return;
   try{
    const response=await fetch('https://api.sendbyte.africa/v1/emails/'+encodeURIComponent(messageId),{method:'GET',headers:{Authorization:'Bearer '+apiKey,Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw new Error('Email activity lookup failed');
    const body=await response.json() as EmailDetail,detail=body.data&&typeof body.data==='object'?body.data:body;
    checked++;
    const list=Array.isArray(detail.events)?detail.events:[];
    for(let index=0;index<list.length;index++){
     const mapped=mapEvent(list[index],messageId,index);if(!mapped){ignored++;continue;}
     await recordProviderEvent('sendbyte',mapped);eventsRecorded++;
    }
   }catch{failed++;}
  }));
 }
 return NextResponse.json({checked,eventsRecorded,failed,ignored,nextOffset:input.offset+rows.length,moreMayRemain:rows.length===100});
}
