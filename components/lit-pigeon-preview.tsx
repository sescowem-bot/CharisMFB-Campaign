'use client';

import dynamic from 'next/dynamic';
import {useEffect,useMemo,useState} from 'react';
import {createBlock,createColumn,createDefaultDocument,createRow,type PigeonDocument,type MergeTag} from '@lit-pigeon/core';
import {Eye,Maximize2,Minimize2,RotateCcw,Save} from 'lucide-react';

const PigeonEditor=dynamic(()=>import('@lit-pigeon/react').then(module=>module.PigeonEditor),{
 ssr:false,
 loading:()=> <div className="lit-pigeon-loading" role="status">Loading the Charis email designer…</div>
});

const tags:MergeTag[]=[
 {name:'{{first_name}}',label:'First name',category:'Customer details',sample:'Ada'},
 {name:'{{last_name}}',label:'Last name',category:'Customer details',sample:'Lovelace'},
 {name:'{{email}}',label:'Email address',category:'Customer details',sample:'ada@example.com'},
 {name:'{{company_name}}',label:'Bank name',category:'Bank details',sample:'Charis Microfinance Bank'}
];

function starterDocument():PigeonDocument{
 const doc=createDefaultDocument('Charis campaign email');
 doc.body.attributes.width=600;
 doc.body.attributes.backgroundColor='#f5f6fa';
 doc.body.attributes.fontFamily='Arial, Helvetica, sans-serif';
 doc.body.rows.push(createRow([
  createColumn([
   createBlock('text',{content:'<p style="font-size:12px;letter-spacing:2px;color:#6b5aa5;text-align:center"><strong>CHARIS MICROFINANCE BANK</strong></p>',padding:{top:16,right:20,bottom:8,left:20}}),
   createBlock('text',{content:'<h1 style="font-size:30px;line-height:1.2;color:#24164e;text-align:center">A clearer way to stay connected</h1>',padding:{top:12,right:24,bottom:8,left:24}}),
   createBlock('text',{content:'<p style="font-size:16px;line-height:1.7;color:#4b5563;text-align:center">Hello {{first_name}},</p><p style="font-size:15px;line-height:1.7;color:#4b5563;text-align:center">Use this space to create a beautiful, responsive email for your customers. Add your message, images, buttons and customer details from the editor.</p>',padding:{top:8,right:28,bottom:18,left:28}}),
   createBlock('button',{content:'<p>Learn more</p>',href:'https://charismfb.com',backgroundColor:'#40239a',textColor:'#ffffff',borderRadius:8,alignment:'center',fullWidth:false}),
   createBlock('divider',{borderColor:'#e6e1ef',borderWidth:1,padding:{top:20,right:24,bottom:16,left:24}}),
   createBlock('text',{content:'<p style="font-size:12px;line-height:1.6;color:#7b758d;text-align:center">Charis Microfinance Bank · Official customer communication</p>',padding:{top:8,right:24,bottom:18,left:24}})
  ])
 ]));
 return doc;
}

export function LitPigeonPreview(){
 const [initialDocument,setInitialDocument]=useState<PigeonDocument>(()=>starterDocument());
 const [emailDocument,setEmailDocument]=useState<PigeonDocument>(initialDocument);
 const [editorKey,setEditorKey]=useState(0);
 const [focus,setFocus]=useState(false);
 const [preview,setPreview]=useState('');
 const [previewError,setPreviewError]=useState('');
 const [previewBusy,setPreviewBusy]=useState(false);
 const [dirty,setDirty]=useState(false);
 const config=useMemo(()=>({
  mergeTags:{tags},
  blocks:['text','image','button','divider','spacer','social','hero','navbar','html'],
  locale:'en'
 }),[]);
 useEffect(()=>{
  document.body.classList.toggle('charis-editor-focus',focus);
  return ()=>document.body.classList.remove('charis-editor-focus');
 },[focus]);
 async function showPreview(){
  setPreviewBusy(true);setPreviewError('');
  try{
   const response=await fetch('/api/email/pigeon-preview',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({document:emailDocument})});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||typeof data.html!=='string'||!data.html)throw new Error(data.error||'The email preview could not be rendered.');
   setPreview(data.html);
  }catch(error){setPreviewError(error instanceof Error?error.message:'The email preview could not be rendered.');}
  finally{setPreviewBusy(false);}
 }
 function reset(){if(window.confirm('Reset this preview to the Charis sample design?')){const fresh=starterDocument();setInitialDocument(fresh);setEmailDocument(fresh);setEditorKey(v=>v+1);setDirty(false);setPreview('');}}
 return <section className="lit-pigeon-workspace">
  <div className="lit-pigeon-toolbar">
   <div><span className="charis-eyebrow">CHARIS EMAIL DESIGNER</span><h2>Lit Pigeon preview</h2><p>Try the editor with a sample Charis email. No campaign is sent or saved.</p></div>
   <div className="lit-pigeon-toolbar-actions">
    <button type="button" className="btn secondary" onClick={()=>setFocus(v=>!v)}>{focus?<Minimize2 size={16}/>:<Maximize2 size={16}/>} {focus?'Exit focus mode':'Focus mode'}</button>
    <button type="button" className="btn secondary" onClick={reset}><RotateCcw size={16}/> Reset sample</button>
    <button type="button" className="btn" onClick={showPreview} disabled={previewBusy}><Eye size={16}/>{previewBusy?'Rendering…':'Preview email'}</button>
   </div>
  </div>
  <div className="lit-pigeon-note"><strong>Shared Charis data:</strong> the production editor will use the same customer records, merge fields, approved media library, brand settings and campaign details as the campaign composer. This page is a safe design preview only.</div>
  <div className="lit-pigeon-canvas">
   <PigeonEditor key={editorKey} document={initialDocument} config={config} theme="light" themeOverrides={{'--pigeon-primary':'#40239a','--pigeon-ring':'#9b85db'}} onChange={(event)=>{setEmailDocument(event.detail.document);if(event.detail.document!==initialDocument)setDirty(true);}} style={{display:'block',width:'100%',height:'min(76vh,900px)',minHeight:'620px'}}/>
  </div>
  <div className="lit-pigeon-footer"><span>{dirty?'Unsaved preview changes':'Sample design loaded'} · Changes on this page are not stored.</span><span><Save size={14}/> Save and campaign integration will be enabled in the main editor.</span></div>
  {previewError&&<p className="feedback-error" role="alert">{previewError}</p>}
  {preview&&<div className="charis-preview-overlay" onMouseDown={event=>{if(event.target===event.currentTarget)setPreview('');}}><section className="charis-preview-modal" role="dialog" aria-modal="true" aria-label="Rendered Lit Pigeon email preview"><div className="charis-preview-header"><div><h3>Rendered email preview</h3><p className="muted">Sample recipient: Ada Lovelace. No email is sent.</p></div><button type="button" onClick={()=>setPreview('')}>Close ✕</button></div><div className="charis-preview-body"><iframe title="Lit Pigeon email preview" sandbox="" srcDoc={preview} style={{width:'100%',maxWidth:720}}/></div></section></div>}
 </section>;
}
