import 'server-only';
import {emailServiceDb} from '@/lib/email/server';
import type {DeliveryEvent} from '@/lib/delivery/events';

/** Persist in both data models; webhook requests must be retried if either fails. */
export async function recordProviderEvent(provider:'sendbyte'|'resend'|'brevo',event:DeliveryEvent,credit=false):Promise<void>{
 const db=emailServiceDb(),args={p_provider:provider,p_key:event.key,p_message:event.message,p_type:event.type,p_time:event.time};
 // The legacy delivery model has no soft-bounce subtype. Keep it as delayed
 // there while preserving the exact subtype in the direct Campaign Centre model.
 const legacyArgs={...args,p_type:event.type==='soft_bounce'?'delayed':event.type};
 const results=await Promise.all([
  db.rpc('delivery_event',legacyArgs),
  db.rpc('charis_direct_event_060',args),
  ...(credit?[db.rpc('charis_brevo_credit_event_043',{
   p_key:event.key,p_message:event.message,p_type:event.type,p_time:event.time})]:[])
 ]);
 if(results.some(result=>result.error))throw Error('One or more provider event stores could not be updated');
}
