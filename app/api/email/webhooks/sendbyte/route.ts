import {NextResponse} from 'next/server';
import {boundedText,bodyErrorResponse} from '@/lib/security/request';
import {sendbyteEvent,type DeliveryEvent} from '@/lib/delivery/events';
import {recordProviderEvent} from '@/lib/delivery/record-events';
export const runtime='nodejs';
export async function POST(request:Request){
 const secret=process.env.SENDBYTE_WEBHOOK_SECRET||'';
 if(secret.length<32)return NextResponse.json({error:'Webhook unavailable'},{status:503});
 let raw:string;
 try{raw=await boundedText(request,64000);}
 catch(error){const rejected=bodyErrorResponse(error);return rejected||NextResponse.json({error:'Invalid webhook body'},{status:400});}
 let event:DeliveryEvent|null;
 try{event=sendbyteEvent(raw,request.headers,secret);}
 catch{return NextResponse.json({error:'Invalid SendByte webhook signature or payload'},{status:401});}
 if(!event)return NextResponse.json({received:true});
 try{
  await recordProviderEvent('sendbyte',event);
  return NextResponse.json({received:true});
 }catch{
  // Return a retryable server error when the provider event could not be saved.
  // SendByte can then retry instead of treating a database outage as bad auth.
  return NextResponse.json({error:'Delivery event could not be persisted; retry required'},{status:503});
 }
}
