import 'server-only';
import {resolveMx,resolve4,resolve6} from 'node:dns/promises';
import {mailbox} from '@/lib/email/validation';

export type EmailAddressCheck={
  email:string;
  status:'valid'|'invalid'|'unknown';
  reason:string;
  validated_at:string;
};
type DomainCheck={status:'valid'|'invalid'|'unknown';reason:string};
const permanentDnsCodes=new Set(['ENOTFOUND','ENODATA','ENONAME','EAI_NONAME']);
const transientDnsCodes=new Set(['EAI_AGAIN','ETIMEOUT','ESERVFAIL','ECONNREFUSED','ECONNRESET']);

function withDnsTimeout<T>(promise:Promise<T>,milliseconds=2000):Promise<T>{
  return new Promise<T>((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Object.assign(new Error('DNS lookup timed out'),{code:'ETIMEOUT'})),milliseconds);
    promise.then(value=>{clearTimeout(timer);resolve(value)},error=>{clearTimeout(timer);reject(error)});
  });
}

async function hasAddressRecord(domain:string):Promise<boolean>{
  const results=await Promise.allSettled([withDnsTimeout(resolve4(domain),1500),withDnsTimeout(resolve6(domain),1500)]);
  return results.some(result=>result.status==='fulfilled'&&result.value.length>0);
}

async function validateDomain(domain:string):Promise<DomainCheck>{
  try{
    const records=await withDnsTimeout(resolveMx(domain));
    if(records.some(record=>record.exchange&&record.exchange!=='.')){
      return {status:'valid',reason:'mx_record_found'};
    }
    if(records.some(record=>record.exchange==='.')){
      return {status:'invalid',reason:'domain_publishes_null_mx'};
    }
    if(await hasAddressRecord(domain)){
      return {status:'valid',reason:'implicit_mx_address_record'};
    }
    return {status:'invalid',reason:'domain_has_no_mail_route'};
  }catch(error){
    const code=error&&typeof error==='object'&&'code' in error?String(error.code):'';
    if(permanentDnsCodes.has(code)){
      if(await hasAddressRecord(domain))return {status:'valid',reason:'implicit_mx_address_record'};
      return {status:'invalid',reason:'domain_not_found_or_no_mail_route'};
    }
    if(transientDnsCodes.has(code))return {status:'unknown',reason:'dns_temporarily_unavailable'};
    return {status:'unknown',reason:'dns_check_inconclusive'};
  }
}

export async function validateEmailAddress(value:string,domainCache=new Map<string,Promise<DomainCheck>>()):Promise<EmailAddressCheck>{
  const validated_at=new Date().toISOString();
  let email:string;
  try{
    email=mailbox(value);
    const local=email.slice(0,email.lastIndexOf('@'));
    if(local.length>64||local.startsWith('.')||local.endsWith('.')||local.includes('..'))throw new Error('Invalid local part');
  }catch{return {email:String(value||'').trim().toLowerCase(),status:'invalid',reason:'invalid_email_syntax',validated_at};}
  const domain=email.slice(email.lastIndexOf('@')+1);
  let pending=domainCache.get(domain);
  if(!pending){pending=validateDomain(domain);domainCache.set(domain,pending);}
  const result=await pending;
  return {email,...result,validated_at};
}

export async function validateEmailAddresses(values:string[]):Promise<EmailAddressCheck[]>{
  const unique=[...new Set(values.map(value=>String(value||'').trim().toLowerCase()).filter(Boolean))];
  const domainCache=new Map<string,Promise<DomainCheck>>();
  const results:EmailAddressCheck[]=[];
  for(let i=0;i<unique.length;i+=20){
    const batch=await Promise.all(unique.slice(i,i+20).map(value=>validateEmailAddress(value,domainCache)));
    results.push(...batch);
  }
  return results;
}
