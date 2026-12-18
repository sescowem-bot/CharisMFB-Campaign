'use client';

import {useEffect,useState} from 'react';
import type {PigeonDocument} from '@lit-pigeon/core';
import {Eye,Maximize2,Minimize2,RotateCcw,Save} from 'lucide-react';
import {LitPigeonCanvas} from '@/components/lit-pigeon-editor';

function starterDocument():PigeonDocument{
 const doc={
  version:'1.0' as const,
  metadata:{name:'Charis campaign email',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),previewText:'A sample Charis customer update'},
  body:{attributes:{width:600,backgroundColor:'#f5f6fa',fontFamily:'Arial, Helvetica, sans-serif',contentAlignment:'center' as const},rows:[]}
 };
 return doc;
}

export function LitPigeonPreview({org,availableFields=[]}:{org:string;availableFields?:string[]}){
 const [initialDocument,setInitialDocument]=useState<PigeonDocument>(()=>starterDocument());
 const [emailDocument,setEmailDocument]=useState<PigeonDocument>(initialDocument);
 const [editorKey,setEditorKey]=useState(0);
 const [focus,setFocus]=useState(false);
 const [preview,setPreview]=useState('');
 const [previewError,setPreviewError]=useState('');
 const [previewBusy,setPreviewBusy]=useState(false);
 const [dirty,setDirty]=useState(false);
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
  <div className="lit-pigeon-note"><strong>Shared Charis data:</strong> the main editor will use the same customer records, merge fields, approved media library, brand settings and campaign details as the campaign composer. This page is a safe design preview only.</div>
  <div className="lit-pigeon-canvas">
   <LitPigeonCanvas org={org} initialDocument={initialDocument} editorKey={editorKey} availableFields={availableFields}
    onChange={doc=>{setEmailDocument(doc);if(JSON.stringify(doc)!==JSON.stringify(initialDocument))setDirty(true);}}/>
  </div>
  <div className="lit-pigeon-footer"><span>{dirty?'Unsaved preview changes':'Sample design loaded'} · Changes on this page are not stored.</span><span><Save size={14}/> Save and campaign integration will be enabled in the main editor.</span></div>
  {previewError&&<p className="feedback-error" role="alert">{previewError}</p>}
  {preview&&<div className="charis-preview-overlay" onMouseDown={event=>{if(event.target===event.currentTarget)setPreview('');}}><section className="charis-preview-modal" role="dialog" aria-modal="true" aria-label="Rendered Lit Pigeon email preview"><div className="charis-preview-header"><div><h3>Rendered email preview</h3><p className="muted">Sample recipient: Ada Lovelace. No email is sent.</p></div><button type="button" onClick={()=>setPreview('')}>Close ✕</button></div><div className="charis-preview-body"><iframe title="Lit Pigeon email preview" sandbox="" srcDoc={preview} style={{width:'100%',maxWidth:720}}/></div></section></div>}
 </section>;
}
