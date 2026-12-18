'use client';

import dynamic from 'next/dynamic';
import {useMemo} from 'react';
import type {Asset,AssetListFilter,AssetStorage,EditorConfig,MergeTag,PigeonDocument} from '@lit-pigeon/core';
import {uploadCharisMedia} from '@/app/dashboard/branding/media-actions';
import './template-studio-premium.css';

const EMPTY_FIELDS:string[]=[];\nconst EMPTY_ASSETS:{id:string;file_name:string;public_url:string}[]=[];\n\nconst PigeonEditor=dynamic(()=>import('@lit-pigeon/react').then(module=>module.PigeonEditor),{
 ssr:false,
 loading:()=> <div className="lit-pigeon-loading" role="status">Loading the email designer…</div>
});

export function LitPigeonCanvas({org,initialDocument,editorKey,availableFields=EMPTY_FIELDS,fallbackAssets=EMPTY_ASSETS,onChange}:{org:string;initialDocument:PigeonDocument;editorKey:number;availableFields?:string[];fallbackAssets?:{id:string;file_name:string;public_url:string}[];onChange:(document:PigeonDocument)=>void}){
 const assetStorage=useMemo<AssetStorage>(()=>({
  async list(filter:AssetListFilter={}):Promise<Asset[]>{
   const params=new URLSearchParams();
   if(filter.search)params.set('search',filter.search);
   const response=await fetch('/api/email/assets?'+params.toString(),{cache:'no-store'});
   const result=await response.json().catch(()=>({}));
   if(!response.ok||!Array.isArray(result.assets))return fallbackAssets.map(item=>({id:item.id,name:item.file_name,src:item.public_url,alt:item.file_name,createdAt:new Date(0).toISOString(),updatedAt:new Date(0).toISOString()}));
   return result.assets as Asset[];
  },
  async get(id:string):Promise<Asset|null>{
   const response=await fetch('/api/email/assets?id='+encodeURIComponent(id),{cache:'no-store'});
   if(!response.ok){const item=fallbackAssets.find(asset=>asset.id===id);return item?{id:item.id,name:item.file_name,src:item.public_url,alt:item.file_name,createdAt:new Date(0).toISOString(),updatedAt:new Date(0).toISOString()}:null;}
   return await response.json().catch(()=>null) as Asset|null;
  },
  async save(asset:Asset):Promise<void>{
   const response=await fetch('/api/email/assets',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:asset.id,name:asset.name})});
   if(!response.ok){const result=await response.json().catch(()=>({}));throw new Error(result.error||'The media details could not be saved.');}
  },
  async delete():Promise<void>{throw new Error('Remove media from Charis Brand & Media so existing templates are not affected.');},
  async listFolders():Promise<string[]>{return [];}
 }),[fallbackAssets]);
 const tags=useMemo<MergeTag[]>(()=>[
  {name:'{{first_name}}',label:'First name',category:'Customer details',sample:'Ada'},
  {name:'{{last_name}}',label:'Last name',category:'Customer details',sample:'Lovelace'},
  {name:'{{email}}',label:'Email address',category:'Customer details',sample:'ada@example.com'},
  {name:'{{company_name}}',label:'Bank name',category:'Bank details',sample:'Charis Microfinance Bank'},
  {name:'{{unsubscribe_url}}',label:'Unsubscribe link',category:'System links',sample:'Customer unsubscribe link'},
  ...availableFields.filter(key=>/^[a-z][a-z0-9_]{0,39}$/i.test(key)).map(key=>({name:'{{attributes.'+key+'}}',label:key.replace(/_/g,' '),category:'Imported customer fields',sample:'Customer detail'}))
 ],[availableFields]);
 const config=useMemo<Partial<EditorConfig>>(()=>({
  locale:'en',
  blocks:['text','image','button','divider','spacer','social','hero','navbar'],
  mergeTags:{tags},
  assetStorage,
  assetManager:{
   acceptedTypes:['image/png','image/jpeg','image/webp'],
   maxFileSize:2*1024*1024,
   uploadHandler:async(file:File)=>{
    const form=new FormData();
    form.append('organization_id',org);form.append('kind','media');form.append('crop','none');form.append('asset',file,file.name);
    const result=await uploadCharisMedia({},form);
    if(result.error||!result.url)throw new Error(result.error||'The image could not be added to Charis media.');
    return result.url;
   }
  }
 }),[org,tags,assetStorage]);
 return <PigeonEditor key={editorKey} document={initialDocument} config={config} theme="light"
  themeOverrides={{'--pigeon-primary':'#40239a','--pigeon-ring':'#9b85db'}}
  onChange={event=>onChange(event.detail.document)}
  style={{display:'block',width:'100%',height:'100%',minHeight:'620px'}}/>;
}
