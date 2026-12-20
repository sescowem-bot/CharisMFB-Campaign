'use client';

import {useEffect,useMemo,useRef} from 'react';
import type {Asset,AssetListFilter,AssetStorage,EditorConfig,MergeTag,PigeonDocument} from '@lit-pigeon/core';
import {uploadCharisMedia} from '@/app/dashboard/branding/media-actions';
import './template-studio-premium.css';

const EMPTY_FIELDS:string[]=[];
const EMPTY_ASSETS:{id:string;file_name:string;public_url:string}[]=[];

export function LitPigeonCanvas({org,initialDocument,editorKey,availableFields=EMPTY_FIELDS,fallbackAssets=EMPTY_ASSETS,primaryColor='#40239a',onChange}:{org:string;initialDocument:PigeonDocument;editorKey:number;availableFields?:string[];fallbackAssets?:{id:string;file_name:string;public_url:string}[];primaryColor?:string;onChange:(document:PigeonDocument)=>void}){
 const hostRef=useRef<HTMLDivElement>(null);
 const onChangeRef=useRef(onChange);
 useEffect(()=>{onChangeRef.current=onChange;},[onChange]);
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
   const response=await fetch('/api/email/assets',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:asset.id,src:asset.src,name:asset.name})});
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
   enabled:true,
   acceptedTypes:['image/png','image/jpeg','image/webp'],
   maxFileSize:8*1024*1024,
   uploadHandler:async(file:File)=>{
    const form=new FormData();
    form.append('organization_id',org);form.append('kind','media');form.append('crop','none');form.append('asset',file,file.name);
    const result=await uploadCharisMedia({},form);
    if(result.error||!result.url)throw new Error(result.error||'The image could not be added to Charis media.');
    return result.url;
   }
  }
 }),[org,tags,assetStorage]);
 useEffect(()=>{
  let disposed=false;
  let element:(HTMLElement&{document:PigeonDocument;config:EditorConfig;theme:string;themeOverrides:Record<string,string>})|null=null;
  const host=hostRef.current;
  if(!host)return;
  void import('@lit-pigeon/editor').then(()=>{
   if(disposed||!hostRef.current)return;
   element=document.createElement('pigeon-editor') as typeof element;
   if(!element)return;
   element.document=initialDocument;
   element.config=config as EditorConfig;
   element.theme='light';
   const accent=/^#[0-9a-f]{6}$/i.test(primaryColor)?primaryColor:'#40239a';
   element.themeOverrides={'--pigeon-primary':accent,'--pigeon-ring':accent};
   element.style.display='block';element.style.width='100%';element.style.height='100%';element.style.minHeight='620px';
   const handleChange=(event:Event)=>{const detail=(event as CustomEvent<{document:PigeonDocument}>).detail;if(detail?.document)onChangeRef.current(detail.document);};
   element.addEventListener('pigeon:change',handleChange);
   host.replaceChildren(element);
   cleanup=()=>{element?.removeEventListener('pigeon:change',handleChange);element?.remove();};
  }).catch(()=>{if(!disposed&&hostRef.current)hostRef.current.textContent='The email designer could not be loaded. Refresh the page and try again.';});
  let cleanup=()=>{};
  return ()=>{disposed=true;cleanup();};
 },[initialDocument,config,editorKey,primaryColor]);
 return <div ref={hostRef} className="lit-pigeon-host" style={{display:'block',width:'100%',height:'100%',minHeight:'620px'}} role="region" aria-label="Lit Pigeon email designer"/>;
}
