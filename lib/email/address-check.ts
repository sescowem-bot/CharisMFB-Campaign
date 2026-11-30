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

async function hasAddressRecord(domain:string):Promise<boolean>{
  const results=await Promise.allSettled([resolve4(domain),resolve6(domain)]);
  return results.some(result=>result.status==='fulfilled'&&result.value.length>0);
}

export async function validateEmailAddress(value:string):Promise<EmailAddressCheck>{
  const validated_at=new Date().toISOString();
  let email:string;
  try{email=mailbox(value);}
  catch{return {email:String(value||'').trim().toLowerCase(),status:'invalid',reason:'invalid_email_syntax',validated_at};}
  const domain=email.slice(email.lastIndexOf('@')+1);
  try{
    const records=await resolveMx(domain);
    if(records.some(record=>record.exchange&&record.exchange!=='.')){
      return {email,status:'valid',reason:'mx_record_found',validated_at};
    }
    if(records.some(record=>record.exchange==='.')&&!await hasAddressRecord(domain)){
      return {email,status:'invalid',reason:'domain_has_no_mail_route',validated_at};
    }
    if(await hasAddressRecord(domain)){
      return {email,status:'valid',reason:'implicit_mx_address_record',validated_at};
    }
    return {email,status:'invalid',reason:'domain_has_no_mail_route',validated_at};
  }catch(error){
    const code=error&&typeof error==='object'&&'code' in error?String(error.code):'';
    if(permanentDnsCodes.has(code)){
      if(await hasAddressRecord(domain))return {email,status:'valid',reason:'implicit_mx_address_record',validated_at};
      return {email,status:'invalid',reason:'domain_not_found_or_no_mail_route',validated_at};
    }
    if(transientDnsCodes.has(code))return {email,status:'unknown',reason:'dns_temporarily_unavailable',validated_at};
    return {email,status:'unknown',reason:'dns_check_inconclusive',validated_at};
  }
}

export async function validateEmailAddresses(values:string[]):Promise<EmailAddressCheck[]>{
  const unique=[...new Set(values.map(value=>String(value||'').trim().toLowerCase()).filter(Boolean))];
  const results:EmailAddressCheck[]=[];
  for(let i=0;i<unique.length;i+=10){
    const batch=await Promise.all(unique.slice(i,i+10).map(validateEmailAddress));
    results.push(...batch);
  }
  return results;
}
