import {emailServiceDb} from '@/lib/email/server';
import type {EmailDesign} from '@/lib/campaign/design';
/** Every remote image in a saved design must be in the bank-managed image library. */
export async function assertApprovedEmailImages(org:string,design:EmailDesign):Promise<void>{
 const urls=[...new Set(design.blocks.flatMap(b=>b.type==='image'?[b.url]:[]))];
 if(urls.length===0)return;
 const {data,error}=await emailServiceDb().from('charis_media_assets').select('public_url,mime_type').eq('organization_id',org).in('public_url',urls);
 if(error||!data||urls.some(url=>!data.some(row=>row.public_url===url&&['image/png','image/jpeg','image/webp'].includes(row.mime_type)))){
  throw new Error('Use an approved image from Charis Brand & media. Upload it there before adding it to the email.');
 }
}

/** Every image embedded in a Lit Pigeon document must be a bank-managed asset. */
export async function assertApprovedPigeonImages(org:string,document:import('@lit-pigeon/core').PigeonDocument):Promise<void>{
 const urls=new Set<string>();
 for(const row of document.body.rows){
  for(const column of row.columns){
   for(const block of column.blocks){
    if(block.type==='image'&&block.values.src)urls.add(block.values.src);
    if(block.type==='hero'&&block.values.backgroundUrl)urls.add(block.values.backgroundUrl);
   }
  }
  const background=row.attributes.backgroundImage;
  if(background)urls.add(background);
 }
 if(!urls.size)return;
 const values=[...urls];
 const {data,error}=await emailServiceDb().from('charis_media_assets').select('public_url,mime_type').eq('organization_id',org).in('public_url',values);
 if(error||!data||values.some(url=>!data.some(row=>row.public_url===url&&['image/png','image/jpeg','image/webp'].includes(row.mime_type)))){
  throw new Error('Use images from Charis Brand & media. Upload them to the approved media library before adding them to the email.');
 }
}
