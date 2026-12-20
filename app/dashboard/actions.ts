'use server';
import {revalidatePath} from 'next/cache';
import {companyAccess} from '@/lib/campaign/access';
import {designSchema,assertNoDemoLinks,verifiedBrandWebsite} from '@/lib/campaign/design';
import {assertApprovedEmailImages,assertApprovedPigeonImages} from '@/lib/campaign/approved-media';
import {parseSafePigeonDocument} from '@/lib/campaign/pigeon-validation';
import {assertCustomerMergeText} from '@/lib/campaign/customer-fields';
import {z} from 'zod';
export type Result={error?:string;success?:string;templateId?:string};
const orgSchema=z.string().uuid();
export async function saveBrand(_:Result,form:FormData):Promise<Result>{
 try{
  const org=orgSchema.parse(form.get('organization_id'));const {db,canEdit}=await companyAccess(org);if(!canEdit)return {error:'Not authorized'};
  const links=Object.fromEntries(['facebook','whatsapp','instagram','linkedin','x','youtube','tiktok'].map(k=>[k,String(form.get(k)||'').trim()]).filter(([,v])=>v));
  for(const value of Object.values(links))if(!z.string().url().startsWith('https://').safeParse(value).success)return {error:'Social links must be HTTPS URLs'};
  const website=String(form.get('website_url')||'').trim();
  if(website&&!verifiedBrandWebsite(website))return {error:'Enter the bank-approved public HTTPS website address, not an example or staff dashboard URL.'};
  const {error}=await db.rpc('save_company_brand',{p_org:org,p_name:String(form.get('display_name')||''),p_tagline:String(form.get('tagline')||''),p_primary:String(form.get('primary_color')||''),p_secondary:String(form.get('secondary_color')||''),p_website:website,p_email:String(form.get('contact_email')||''),p_address:String(form.get('postal_address')||''),p_social:links});
  if(error)return {error:error.message};
  const {error:headerError}=await db.rpc('charis_save_email_header_setting',{p_org:org,p_enabled:form.get('email_header_enabled')==='on'});
  if(headerError)return {error:'Company branding was saved, but the email header setting could not be updated.'};
  revalidatePath('/dashboard/branding');revalidatePath('/dashboard/communications/new');return {success:'Company branding saved.'};
 }catch{return {error:'Invalid branding details'};}
}
export async function saveTemplate(_:Result,form:FormData):Promise<Result>{
 try{
  const org=orgSchema.parse(form.get('organization_id'));const {db,canEdit}=await companyAccess(org);if(!canEdit)return {error:'Not authorized'};
  const design=designSchema.parse(JSON.parse(String(form.get('design')||'')));
  assertNoDemoLinks(design);
  assertCustomerMergeText(String(form.get('subject')||''));
  design.blocks.forEach(b=>assertCustomerMergeText(b.text));
  await assertApprovedEmailImages(org,design);
  if(design.pigeonDocument!==undefined){
   const pigeon=parseSafePigeonDocument(design.pigeonDocument);
   await assertApprovedPigeonImages(org,pigeon);
  }
  const {data:templateId,error}=await db.rpc('save_email_template',{p_id:String(form.get('template_id')||'')||null,p_org:org,p_name:String(form.get('name')||''),p_subject:String(form.get('subject')||''),p_description:String(form.get('description')||''),p_category:String(form.get('category')||'general'),p_design:design});
  if(error)return {error:error.message};revalidatePath('/dashboard/templates');return {success:'Template saved.',templateId:String(templateId)};
 }catch(e){return {error:e instanceof Error?e.message:'Invalid template. Check the design and links.'};}
}
export async function saveFooter(_:Result,form:FormData):Promise<Result>{
 try{
  const org=orgSchema.parse(form.get('organization_id'));const {db,canEdit}=await companyAccess(org);if(!canEdit)return {error:'Not authorized'};
  const platforms=['facebook','whatsapp','instagram','linkedin','x','youtube','tiktok'];
  const name=String(form.get('name')||'').trim(),company_name=String(form.get('company_name')||'').trim(),address=String(form.get('address')||'').trim(),contact_email=String(form.get('contact_email')||'').trim(),website_url=String(form.get('website_url')||'').trim(),disclaimer=String(form.get('disclaimer')||'').trim();
  if(!name||name.length>100||!company_name||company_name.length>160||address.length>500||disclaimer.length>1200)return {error:'Check the footer name and content lengths.'};
  if(contact_email&&!z.string().email().max(254).safeParse(contact_email).success)return {error:'Enter a valid footer contact email.'};
  if(website_url&&!z.string().url().startsWith('https://').max(1800).safeParse(website_url).success)return {error:'Footer website must be a valid HTTPS URL.'};
  const design={company_name,address,contact_email,website_url,disclaimer,social_platforms:platforms.filter(key=>form.getAll('social_platforms').includes(key))};
  if(Object.values(design).some(v=>v.length>1200))return {error:'Footer content too long'};
  const {error}=await db.rpc('save_email_footer',{p_id:String(form.get('footer_id')||'')||null,p_org:org,p_name:String(form.get('name')||''),p_design:design,p_default:form.get('is_default')==='on'});
  if(error)return {error:error.message};revalidatePath('/dashboard/footers');revalidatePath('/dashboard/communications/new');return {success:'Footer saved.'};
 }catch{return {error:'Invalid footer details'};}
}
