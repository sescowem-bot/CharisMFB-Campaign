import 'server-only';
import {emailServiceDb} from '@/lib/email/server';
import {validateEmailAddresses} from '@/lib/email/address-check';
import type {supabaseServer} from '@/lib/supabase/server';

type Db=Awaited<ReturnType<typeof supabaseServer>>;
type Audience='selected'|'list'|'all';
export type RecipientCheck={id:string;name:string;email:string;status:'valid'|'invalid'|'unknown'|'duplicate'|'suppressed'|'missing';reason:string};
export type AudienceValidation={
 total:number;limit:number;valid:number;invalid:number;unknown:number;duplicates:number;
 suppressed:number;missing:number;unavailable:number;overLimit:boolean;
 recipients:RecipientCheck[];validIds:string[];
};

export async function validateDirectAudience(db:Db,org:string,audience:Audience,contactIds:string[],listId:string|null):Promise<AudienceValidation>{
 const {data:settings,error:settingsError}=await db.from('charis_direct_settings').select('max_recipients').eq('organization_id',org).maybeSingle();
 if(settingsError||!settings)throw new Error('Campaign recipient settings are unavailable.');
 const limit=Math.min(Math.max(Number(settings.max_recipients)||1,1),10000);
 let requestedIds:string[]|null=null,overLimit=false,unavailable=0;
 if(audience==='selected'){
  requestedIds=[...new Set(contactIds)];
  if(!requestedIds.length||requestedIds.length>limit)throw new Error(`Select between 1 and ${limit} customers.`);
  unavailable=contactIds.length-requestedIds.length;
 }else{
  const {data:bankWide,error:scopeError}=await db.rpc('charis_is_bankwide',{p_org:org});
  if(scopeError||bankWide!==true)throw new Error('Only authorised bank-wide staff can send to a group or all customers.');
  if(audience==='list'){
   if(!listId)throw new Error('Choose a customer group.');
   const {data:list,error:listError}=await db.from('contact_lists').select('id').eq('organization_id',org).eq('id',listId).maybeSingle();
   if(listError||!list)throw new Error('The selected customer group is unavailable.');
   const {data:members,error:membersError}=await db.from('contact_list_members').select('contact_id').eq('organization_id',org).eq('list_id',listId).limit(limit+1);
   if(membersError)throw new Error('The selected customer group could not be checked.');
   requestedIds=(members||[]).map(x=>x.contact_id);
   overLimit=requestedIds.length>limit;
  }else{
   const {data:rows,error:rowsError}=await db.from('contacts').select('id').eq('organization_id',org).is('archived_at',null).order('created_at',{ascending:false}).limit(limit+1);
   if(rowsError)throw new Error('The customer directory could not be checked.');
   requestedIds=(rows||[]).map(x=>x.id);
   overLimit=requestedIds.length>limit;
  }
 }
 if(overLimit) return {total:requestedIds?.length||0,limit,valid:0,invalid:0,unknown:0,duplicates:0,suppressed:0,missing:0,unavailable:0,overLimit:true,recipients:[],validIds:[]};
 const ids=requestedIds||[];
 if(!ids.length) return {total:0,limit,valid:0,invalid:0,unknown:0,duplicates:0,suppressed:0,missing:0,unavailable,overLimit:false,recipients:[],validIds:[]};
 const {data:contacts,error:contactsError}=await db.from('contacts').select('id,first_name,last_name,email').eq('organization_id',org).is('archived_at',null).in('id',ids);
 if(contactsError)throw new Error('Customer email addresses could not be loaded for validation.');
 const rows=contacts||[];
 if(audience==='selected')unavailable+=ids.length-rows.length;
 const normalized=rows.map(row=>({id:row.id,name:[row.first_name,row.last_name].filter(Boolean).join(' ')||'Customer',email:String(row.email||'').trim().toLowerCase()}));
 const addresses=[...new Set(normalized.map(x=>x.email).filter(Boolean))];
 const checks=await validateEmailAddresses(addresses);
 const checkMap=new Map(checks.map(x=>[x.email,x]));
 const duplicateIds=new Set<string>();
 const seen=new Set<string>();
 for(const row of normalized){
  if(!row.email)continue;
  if(seen.has(row.email))duplicateIds.add(row.id);
  else seen.add(row.email);
 }
 const {data:suppressionRows,error:suppressionError}=addresses.length
  ?await emailServiceDb().from('email_suppressions').select('email,reason').eq('organization_id',org).in('email',addresses)
  :{data:[],error:null};
 if(suppressionError)throw new Error('Suppression records could not be checked. Please try again.');
 const suppressedSet=new Set((suppressionRows||[]).map(x=>String(x.email).toLowerCase()));
 const recipients:RecipientCheck[]=normalized.map(row=>{
  if(!row.email)return {...row,status:'missing',reason:'No email address is saved for this customer.'};
  if(duplicateIds.has(row.id))return {...row,status:'duplicate',reason:'Another selected customer record already uses this email address; only the first record will receive the message.'};
  if(suppressedSet.has(row.email))return {...row,status:'suppressed',reason:'This address is suppressed because of a previous bounce, complaint, block or opt-out.'};
  const check=checkMap.get(row.email);
  if(!check)return {...row,status:'unknown',reason:'The address could not be checked. Please validate it again.'};
  if(check.status==='invalid')return {...row,status:'invalid',reason:check.reason==='invalid_email_syntax'?'The email address format is invalid.':check.reason==='domain_publishes_null_mx'?'The domain does not accept email.':'The domain has no working mail route.'};
  if(check.status==='unknown')return {...row,status:'unknown',reason:'The domain mail check was inconclusive. Try again later.'};
  return {...row,status:'valid',reason:'Email format and domain mail routing checks passed.'};
 });
 const count=(status:RecipientCheck['status'])=>recipients.filter(x=>x.status===status).length;
 const validIds=recipients.filter(x=>x.status==='valid').map(x=>x.id);
 return {total:recipients.length+unavailable,limit,valid:count('valid'),invalid:count('invalid'),unknown:count('unknown'),duplicates:count('duplicate'),suppressed:count('suppressed'),missing:count('missing'),unavailable,overLimit:false,recipients,validIds};
}
