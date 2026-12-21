'use client';
import {useActionState,useEffect,useRef,useState} from 'react';
import {Undo2,Redo2,Eye,Save,Images,Maximize2,Minimize2} from 'lucide-react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {uploadCharisMedia} from '@/app/dashboard/branding/media-actions';
import {saveTemplate} from '@/app/dashboard/actions';
import {createStarterDesign,resolveBrandLinks,verifiedBrandWebsite,designSchema,type EmailDesign} from '@/lib/campaign/design';
import {legacyDesignToPigeon} from '@/lib/campaign/pigeon-adapter';
import type {PigeonDocument} from '@lit-pigeon/core';
import {charisTemplatePresets} from '@/lib/campaign/template-presets';
import {LitPigeonCanvas} from '@/components/lit-pigeon-editor';
import {GrapesEmailEditor} from '@/components/grapes-email-editor';
import {renderCampaign} from '@/lib/campaigns/render';
import {customerFieldOptions} from '@/lib/campaign/customer-fields';
import './email-design-canvas.css';
import './template-studio-premium.css';
type MediaAsset={id:string;file_name:string;public_url:string};
type PreviewState={html:string;subject?:string;error:string};
export function TemplateStudio({org,initial,brandName='Charis Microfinance Bank',brandColor='#40239a',websiteUrl='',brandAddress='',showCompanyHeader=false,assets=[],mode='create',newDesign,availableFields=[],savedTemplates=[]}:{org:string;brandName?:string;brandColor?:string;websiteUrl?:string;brandAddress?:string;showCompanyHeader?:boolean;assets?:MediaAsset[];mode?:'create'|'edit';newDesign?:EmailDesign;availableFields?:string[];savedTemplates?:{id:string;name:string;subject:string;design:EmailDesign}[];initial?:{id:string;name:string;subject:string;description:string;category:string;design:EmailDesign}}){
 const website=verifiedBrandWebsite(websiteUrl);
 const fields=customerFieldOptions(availableFields);
 const [fieldKey,setFieldKey]=useState('first_name');
 const imageLibraryRef=useRef<HTMLDetailsElement>(null);
 const router=useRouter();
 const [uploadResult,uploadAction,uploadPending]=useActionState(uploadCharisMedia,{});
 useEffect(()=>{if(uploadResult.success)router.refresh();},[uploadResult.success,router]);
 const [history,setHistory]=useState<{past:EmailDesign[];present:EmailDesign;future:EmailDesign[]}>(()=>{const base=resolveBrandLinks(initial?.design||newDesign||createStarterDesign(website),website);return {past:[],present:base,future:[]};});
 const design=history.present;
 const [name,setName]=useState(initial?.name||'Untitled email template');
 const [subject,setSubject]=useState(initial?.subject||'An update from Charis');
 const [category,setCategory]=useState(initial?.category||'general');
 const [description,setDescription]=useState(initial?.description||'');
 const [editorMode,setEditorMode]=useState<'legacy'|'lit-pigeon'>('lit-pigeon');
 const [pigeonInitialDoc,setPigeonInitialDoc]=useState<PigeonDocument>(()=>design.pigeonDocument&&typeof design.pigeonDocument==='object'?design.pigeonDocument as PigeonDocument:legacyDesignToPigeon(design,initial?.name||'Charis email template'));
 const [pigeonDoc,setPigeonDoc]=useState<PigeonDocument>(pigeonInitialDoc);
 const legacySnapshotRef=useRef(JSON.stringify(design.blocks));
 const [pigeonEditorKey,setPigeonEditorKey]=useState(0);
 const [focusMode,setFocusMode]=useState(false);
 useEffect(()=>{
  document.body.classList.toggle('charis-editor-focus',focusMode);
  return ()=>document.body.classList.remove('charis-editor-focus');
 },[focusMode]);
 function change(next:EmailDesign,resetPigeon=false){
  setHistory(h=>JSON.stringify(next)===JSON.stringify(h.present)?h:{past:[...h.past,h.present].slice(-80),present:next,future:[]});
  if(resetPigeon){
   const nextDocument=legacyDesignToPigeon(next,name);
   setPigeonInitialDoc(nextDocument);setPigeonDoc(nextDocument);setPigeonEditorKey(v=>v+1);
  }
 }
 function undo(){
  if(!history.past.length)return;
  const previous=history.past[history.past.length-1];
  setHistory({past:history.past.slice(0,-1),present:previous,future:[history.present,...history.future]});
  const nextDocument=legacyDesignToPigeon(previous,name);
  setPigeonInitialDoc(nextDocument);setPigeonDoc(nextDocument);setPigeonEditorKey(v=>v+1);
 }
 function redo(){
  if(!history.future.length)return;
  const next=history.future[0];
  setHistory({past:[...history.past,history.present],present:next,future:history.future.slice(1)});
  const nextDocument=legacyDesignToPigeon(next,name);
  setPigeonInitialDoc(nextDocument);setPigeonDoc(nextDocument);setPigeonEditorKey(v=>v+1);
 }
 function handlePigeonChange(nextDocument:PigeonDocument){
  if(JSON.stringify(nextDocument)===JSON.stringify(pigeonDoc))return;
  setPigeonDoc(nextDocument);
  change({...design,pigeonDocument:nextDocument});
 }
 const [state,action,pending]=useActionState(saveTemplate,{});
 const [savedId,setSavedId]=useState(initial?.id||'');
 useEffect(()=>{if(state.templateId)setSavedId(state.templateId);},[state.templateId]);
 useEffect(()=>{if(state.success&&state.templateId&&mode==='create')router.replace(`/dashboard/templates/${state.templateId}/edit`);},[state.success,state.templateId,mode,router]);
 const [presetId,setPresetId]=useState('');
 const draftKey=`charis-template-draft:${org}:${initial?.id||'new'}`;
 const [recovery,setRecovery]=useState<null|{name:string;subject:string;category:string;description:string;design:EmailDesign}>(null);
 const [draftStatus,setDraftStatus]=useState('');
 const [recoveryChecked,setRecoveryChecked]=useState(false);
 useEffect(()=>{
  try{
   const raw=localStorage.getItem(draftKey);
   if(raw){
    const value=JSON.parse(raw) as {name?:unknown;subject?:unknown;category?:unknown;description?:unknown;design?:unknown};
    const result=designSchema.safeParse(value.design);
    if(result.success&&typeof value.name==='string'&&typeof value.subject==='string'&&typeof value.category==='string'&&typeof value.description==='string')
     setRecovery({name:value.name,subject:value.subject,category:value.category,description:value.description,design:result.data});
   }
  }catch{/* Browser storage may be unavailable or a backup may be corrupt. */}
  setRecoveryChecked(true);
 },[draftKey]);
 useEffect(()=>{
  if(!recoveryChecked||recovery||state.success)return;
  const timer=setTimeout(()=>{
   try{
    localStorage.setItem(draftKey,JSON.stringify({name,subject,category,description,design}));
    setDraftStatus('Unsaved changes backed up on this browser.');
   }catch{setDraftStatus('Browser draft backup unavailable. Save the template to keep your changes.');}
  },1200);
  return ()=>clearTimeout(timer);
 },[draftKey,recoveryChecked,recovery,name,subject,category,description,design,state.success]);
 useEffect(()=>{
  if(!state.success)return;
  try{localStorage.removeItem(draftKey);}catch{/* Optional browser backup */}
  setDraftStatus('Saved to Template Library.');
 },[state.success,draftKey]);
 function restoreDraft(){
  if(!recovery)return;
  setName(recovery.name);setSubject(recovery.subject);setCategory(recovery.category);setDescription(recovery.description);
  change(recovery.design,true);setRecovery(null);setDraftStatus('Recovered your unsaved draft. Save it to the library.');
 }
 function discardDraft(){
  try{localStorage.removeItem(draftKey);}catch{/* Optional browser backup */}
  setRecovery(null);setDraftStatus('');
 }
 const [showRenderedPreview,setShowRenderedPreview]=useState(false);
 const [mobilePreview,setMobilePreview]=useState(false);
 const [preview,setPreview]=useState<PreviewState>({html:'',error:''});
 const [previewLoading,setPreviewLoading]=useState(false);
 useEffect(()=>{
  if(!showRenderedPreview)return;
  let active=true;
  async function renderPreview(){
   setPreviewLoading(true);setPreview({html:'',error:''});
   try{
    if(editorMode==='lit-pigeon'&&design.pigeonDocument!==undefined){
     const response=await fetch('/api/email/pigeon-preview',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      document:design.pigeonDocument,subject,company:brandName,address:brandAddress,color:brandColor,showCompanyHeader,footer:design.footer
     })});
     const result=await response.json().catch(()=>({}));
     if(!response.ok||typeof result.html!=='string')throw new Error(result.error||'Unable to render the Lit Pigeon design.');
     if(active)setPreview({html:result.html,subject:result.subject||'',error:''});
    }else{
     const result=renderCampaign({design,subject,company:brandName,address:brandAddress,color:brandColor,contact:{first_name:'Customer',last_name:'Example',email:'customer@example.com',attributes:Object.fromEntries(availableFields.map(k=>[k,k.includes('account')||k.startsWith('acct')?'1234':'Customer detail']))},testPreview:true});
     if(active)setPreview({html:result.html,subject:result.subject,error:''});
    }
   }catch(error){if(active)setPreview({html:'',error:error instanceof Error?error.message:'Unable to render this email.'});}
   finally{if(active)setPreviewLoading(false);}
  }
  void renderPreview();
  return ()=>{active=false;};
 },[showRenderedPreview,design,subject,brandName,brandColor,brandAddress,showCompanyHeader,availableFields]);
 function insertSubjectToken(){
  const token=fieldKey.startsWith('attributes.')?'{{'+fieldKey+'}}':'{{'+fieldKey+'}}';
  setSubject(value=>(value+' '+token).trim().slice(0,200));
 }
 function changeEditorMode(nextMode:'legacy'|'lit-pigeon'){
  if(nextMode===editorMode)return;
  if(nextMode==='lit-pigeon'){
   const legacyChanged=JSON.stringify(design.blocks)!==legacySnapshotRef.current;
   const nextDocument=design.pigeonDocument&&typeof design.pigeonDocument==='object'
    ?design.pigeonDocument as PigeonDocument:legacyChanged?legacyDesignToPigeon(design,name):pigeonDoc;
   setPigeonInitialDoc(nextDocument);setPigeonDoc(nextDocument);setPigeonEditorKey(v=>v+1);
   change({...design,pigeonDocument:nextDocument});
  }else{
   const {pigeonDocument:_pigeonDocument,...legacyDesign}=design;
   legacySnapshotRef.current=JSON.stringify(legacyDesign.blocks);
   change(legacyDesign);
  }
  setEditorMode(nextMode);
 }
 function applyPreset(){
  const [source,id]=presetId.split(':',2);
  const selected=source==='saved'?savedTemplates.find(item=>item.id===id):charisTemplatePresets.find(item=>item.id===id);
  if(!selected)return;
  const next=structuredClone(selected.design);
  if(source==='saved')setSubject(selected.subject);
  if(editorMode==='lit-pigeon'){
   const nextDocument=next.pigeonDocument&&typeof next.pigeonDocument==='object'
    ?next.pigeonDocument as PigeonDocument:legacyDesignToPigeon(next,name);
   setPigeonInitialDoc(nextDocument);setPigeonDoc(nextDocument);setPigeonEditorKey(v=>v+1);
   change({...next,pigeonDocument:nextDocument});
  }else change(next,true);
 }
 const blockCount=pigeonDoc.body.rows.reduce((total,row)=>total+row.columns.reduce((sum,column)=>sum+column.blocks.length,0),0);
 return <div className="template-studio-workspace charis-editor-shell">
  <form className="admin-form" action={action}>
   <input type="hidden" name="organization_id" value={org}/><input type="hidden" name="template_id" value={state.templateId||savedId}/><input type="hidden" name="design" value={JSON.stringify(design)}/>
   <div className="charis-editor-heading"><div><span className="charis-eyebrow">CHARIS TEMPLATE DESIGNER</span><h2>{mode==='edit'?'Edit template':'Create email template'}</h2><p>One shared template record · responsive email design · automatic draft recovery</p></div>
    <div className="charis-editor-actions charis-editor-top-actions">
     <div className="charis-editor-history-tools" role="group" aria-label="Undo and redo design changes">
      <button type="button" className="btn secondary" disabled={!history.past.length} onClick={undo} title="Undo last design change" aria-label="Undo last design change"><Undo2 size={17}/> Undo</button>
      <button type="button" className="btn secondary" disabled={!history.future.length} onClick={redo} title="Redo design change" aria-label="Redo design change"><Redo2 size={17}/> Redo</button>
     </div>
     <button type="button" className="btn secondary" onClick={()=>setFocusMode(v=>!v)}>{focusMode?<Minimize2 size={16}/>:<Maximize2 size={16}/>} {focusMode?'Exit focus mode':'Focus mode'}</button>
     <button type="button" className="btn secondary" onClick={()=>{if(imageLibraryRef.current){imageLibraryRef.current.open=true;imageLibraryRef.current.scrollIntoView({behavior:'smooth',block:'start'});}}}><Images size={16}/> Media</button>
     <button type="button" className="btn secondary" onClick={()=>setShowRenderedPreview(true)}><Eye size={16}/> Preview</button>
     <button type="submit" className="btn" disabled={pending}><Save size={16}/>{pending?'Saving…':mode==='edit'?'Save changes':'Save template'}</button>
    </div>
   </div>
   {recovery&&<div className="notice" role="status"><strong>Unsaved design found on this browser.</strong> Restore it or keep the current saved template. <button type="button" className="btn secondary" onClick={restoreDraft}>Restore draft</button> <button type="button" onClick={discardDraft}>Discard backup</button></div>}
   {draftStatus&&<p className="muted" role="status">{draftStatus}</p>}
   <section className="charis-editor-details"><h3>1. Template information</h3><div className="visual-template-details"><label>Template name<input name="name" value={name} onChange={e=>setName(e.target.value)} required maxLength={120}/></label><label>Subject line<input name="subject" value={subject} onChange={e=>setSubject(e.target.value)} maxLength={200}/></label><label>Category<select name="category" value={category} onChange={e=>setCategory(e.target.value)}><option value="general">General</option><option value="newsletter">Newsletter</option><option value="announcement">Announcement</option><option value="promotion">Promotion</option><option value="event">Event</option></select></label></div></section>
   <div className="charis-merge-picker" aria-label="Insert customer information">
    <div><strong>Personalise your message</strong><p>Use the <strong>Tag</strong> tool inside the editor to insert customer details into your email. You can also insert a detail into the subject line.</p></div>
    <label>Customer detail<select aria-label="Customer detail to insert into subject" value={fieldKey} onChange={e=>setFieldKey(e.target.value)}>{fields.map(field=><option key={field.key} value={field.key}>{field.label}</option>)}</select></label>
    <button type="button" className="btn secondary" onClick={insertSubjectToken}>Insert in subject</button>
   </div>
   <details className="visual-template-options"><summary>Footer settings · contact details, website and styling</summary><div className="visual-template-details">
    <label>Office / postal address<input maxLength={500} value={design.footer?.address??brandAddress} onChange={event=>change({...design,footer:{...design.footer,address:event.target.value}})}/></label>
    <label>Website URL<input type="url" maxLength={1800} value={design.footer?.website??website} onChange={event=>change({...design,footer:{...design.footer,website:event.target.value}})} placeholder="https://charismfb.com"/></label>
    <label>Footer alignment<select value={design.footer?.alignment||'center'} onChange={event=>change({...design,footer:{...design.footer,alignment:event.target.value as 'left'|'center'|'right'}})}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></label>
    <label>Footer background<input type="color" value={design.footer?.backgroundColor||'#f8fafc'} onChange={event=>change({...design,footer:{...design.footer,backgroundColor:event.target.value}})}/></label>
    <label>Footer text colour<input type="color" value={design.footer?.textColor||'#64748b'} onChange={event=>change({...design,footer:{...design.footer,textColor:event.target.value}})}/></label>
    <label className="inline-checkbox"><input type="checkbox" checked={design.footer?.showCompany!==false} onChange={event=>change({...design,footer:{...design.footer,showCompany:event.target.checked}})}/> Show bank name in footer</label>
   </div></details>
   <details className="visual-template-options"><summary>Template library & description</summary><div className="visual-template-details"><label>Description<input name="description" maxLength={500} value={description} onChange={e=>setDescription(e.target.value)}/></label><label>Starting design<select value={presetId} onChange={e=>setPresetId(e.target.value)}><option value="">Choose a saved template or starter design</option><optgroup label="Starter designs">{charisTemplatePresets.map(p=><option key={'preset:'+p.id} value={'preset:'+p.id}>{p.name}</option>)}</optgroup>{savedTemplates.length>0&&<optgroup label="Saved templates">{savedTemplates.map(t=><option key={'saved:'+t.id} value={'saved:'+t.id}>{t.name}</option>)}</optgroup>}</select></label><button type="button" disabled={!presetId} onClick={applyPreset}>Load selected template</button></div></details>
   <p className="charis-workflow-hint"><strong>2. Design your message</strong> · Choose the editor you want to use. Existing templates continue using the original visual editor unless Lit Pigeon is selected.</p>
   <div className="charis-editor-mode-picker">
    <label>Design editor<select aria-label="Choose email design editor" value={editorMode} onChange={event=>changeEditorMode(event.target.value as 'legacy'|'lit-pigeon')}>
     <option value="legacy">Classic visual editor</option><option value="lit-pigeon">Lit Pigeon editor</option>
    </select></label>
    <p className="muted">You can switch editors at any time. Your saved template and approved media remain in the same record.</p>
   </div>
   <p className="charis-editor-undo-tip" role="status">{editorMode==='lit-pigeon'?`${blockCount} design blocks · Use Lit Pigeon controls plus Undo / Redo above.`:`${design.blocks.length} design sections · Use the visual editor and its formatting controls.`} Draft recovery stays enabled.</p>
   {editorMode==='lit-pigeon'?<div className="lit-pigeon-canvas template-lit-pigeon-canvas">
    <LitPigeonCanvas org={org} initialDocument={pigeonInitialDoc} editorKey={pigeonEditorKey} availableFields={availableFields} fallbackAssets={assets} primaryColor={brandColor} onChange={handlePigeonChange}/>
   </div>:<GrapesEmailEditor design={design} onChange={next=>change(next)} assets={assets} brandName={brandName} brandColor={brandColor} websiteUrl={website} availableFields={availableFields}/>}
   {showRenderedPreview&&<div className="charis-preview-overlay" onMouseDown={event=>{if(event.target===event.currentTarget)setShowRenderedPreview(false);}}><section role="dialog" aria-modal="true" aria-label="Actual rendered email preview" className="charis-preview-modal">
    <div className="charis-preview-header"><div><h3>Final email preview</h3><p className="muted">Preview uses illustrative customer information. No email is sent.</p></div>
     <div className="charis-editor-actions"><button type="button" aria-pressed={!mobilePreview} onClick={()=>setMobilePreview(false)}>Desktop</button><button type="button" aria-pressed={mobilePreview} onClick={()=>setMobilePreview(true)}>Mobile</button><button type="button" onClick={()=>setShowRenderedPreview(false)}>Close ✕</button></div>
    </div>
    {previewLoading?<p className="muted" role="status">Rendering the email…</p>:preview.error?<p role="alert" className="feedback-error">{preview.error}</p>:<div className="charis-preview-body"><iframe key={mobilePreview?'mobile':'desktop'} title="Rendered email preview" sandbox="" srcDoc={preview.html} style={{width:mobilePreview?375:'100%',maxWidth:mobilePreview?375:720}}/></div>}
   </section></div>}
   {state.error&&<p role="alert" className="feedback-error">{state.error}</p>}{state.success&&<p role="status">{state.success}</p>}
  </form>
  <details ref={imageLibraryRef} className="visual-template-options"><summary>3. Charis media library · upload or manage approved images</summary><form action={uploadAction} className="admin-form"><input type="hidden" name="organization_id" value={org}/><input type="hidden" name="kind" value="media"/><label>Upload image · PNG, JPG or WebP, up to 2 MB<input type="file" name="asset" accept="image/png,image/jpeg,image/webp" required/></label><label>Image crop<select name="crop" defaultValue="none"><option value="none">Keep aspect ratio and optimise</option><option value="square">Crop square (1000 × 1000)</option><option value="banner">Crop banner (1200 × 600)</option></select></label><p className="muted">Images uploaded here appear in the Lit Pigeon Library tab. Uploads are optimised for email compatibility and stored in Charis media.</p><button className="btn secondary" disabled={uploadPending}>{uploadPending?'Uploading…':'Upload image'}</button>{uploadResult.error&&<p role="alert">{uploadResult.error}</p>}{uploadResult.success&&<p role="status">{uploadResult.success}</p>}</form><Link href={`/dashboard/branding?org=${org}`}>Manage media library</Link></details>
 </div>;
}
