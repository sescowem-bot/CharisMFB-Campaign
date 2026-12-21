'use client';
import {useActionState,useCallback,useEffect,useMemo,useRef,useState} from 'react';
import Link from 'next/link';
import {Check,MessageSquareText,UsersRound,Eye,ArrowRight,ArrowLeft,Info,ClipboardCheck,Undo2,Redo2,Mail,Smartphone,Paperclip,X} from 'lucide-react';
import './direct-campaign-wizard.css';
import {createDirectMessage} from '@/app/dashboard/communications/actions';
import {designSchema,resolveBrandLinks,type EmailDesign} from '@/lib/campaign/design';
import {legacyDesignToPigeon} from '@/lib/campaign/pigeon-adapter';
import {LitPigeonCanvas} from '@/components/lit-pigeon-editor';
import {GrapesEmailEditor} from '@/components/grapes-email-editor';
import {createDefaultDocument,type PigeonDocument} from '@lit-pigeon/core';
import {renderDirectEmailPreview} from '@/lib/direct/preview';
import {DirectEmailPreview} from '@/components/direct-email-preview';
import {campaignParagraphs,checkDirectDesign} from '@/lib/direct/campaign-design';
import {customerFieldOptions} from '@/lib/campaign/customer-fields';
import {makeSimpleEmailDesign,simpleEmailStyles,type SimpleEmailStyle} from '@/lib/direct/simple-email';
import {DirectCampaignReceipt} from '@/components/direct-campaign-receipt';
import {ContactImportWizard} from '@/components/contact-import-wizard';
import {campaignDraftKey,readCampaignDraft,storeCampaignDraft,discardCampaignDraft,type CampaignDraft} from '@/lib/direct/browser-draft';

type Contact={id:string;first_name:string|null;last_name:string|null;email:string|null;phone:string|null;attributes?:Record<string,string>|null};
type Group={id:string;name:string};
type Template={id:string;name:string;subject:string;design:EmailDesign;source:'bank'|'starter'};
type MediaAsset={id:string;file_name:string;public_url:string};
type CampaignAttachment=NonNullable<EmailDesign['attachments']>[number];
type FooterOption={id:string;name:string;is_default:boolean;design:{company_name?:string;address?:string;contact_email?:string;website_url?:string;disclaimer?:string;social_platforms?:string[]}};
export function DirectCompose({token,userId,organizationId,contacts,groups,canBulk,emailEnabled,smsEnabled,maxRecipients,templates,assets,footers,defaultFooterId,templateStudioUrl,brand,schedulingEnabled,approvalRequired=false,emailPreflightRequired=false,customFields=[],readyEmailProviders=[],initialCampaign,fresh=false,resumeDraftId,editorPreference='lit-pigeon'}:{
 token:string;userId:string;organizationId:string;contacts:Contact[];groups:Group[];canBulk:boolean;emailEnabled:boolean;smsEnabled:boolean;maxRecipients:number;initialCampaign?:{subject:string;body:string;design:EmailDesign|null};fresh?:boolean;resumeDraftId?:string;
 templates:Template[];assets:MediaAsset[];footers:FooterOption[];defaultFooterId:string;templateStudioUrl:string;brand:{name:string;color:string;address:string;website:string;social?:Record<string,string>;showHeader?:boolean;footer?:FooterOption['design']};schedulingEnabled:boolean;approvalRequired?:boolean;emailPreflightRequired?:boolean;editorPreference?:'lit-pigeon'|'legacy';customFields?:string[];readyEmailProviders?:string[];
}){
 const [state,submit,pending]=useActionState(createDirectMessage,{});
 const [step,setStep]=useState(0);
 const [draftToken,setDraftToken]=useState(token);
 const [draftStatus,setDraftStatus]=useState('Checking draft…');
 const [draftReady,setDraftReady]=useState(false);
 const draftKey=campaignDraftKey(organizationId,userId);
 const lastSessionDraft=useRef<CampaignDraft|null>(null);
 const submissionFinished=useRef(false);
 const initialCampaignApplied=useRef(false);
 const [draftWarning,setDraftWarning]=useState('');
 const [sharedSaveStatus,setSharedSaveStatus]=useState('');
 const [loadingSharedDraft,setLoadingSharedDraft]=useState(false);
 const sharedSaveInFlight=useRef(false);
 const sharedSaveQueued=useRef(false);
 const sharedDraftIdRef=useRef<string|null>(null);
 const lastSharedSnapshot=useRef('');
 const [lastSavedAt,setLastSavedAt]=useState<string|null>(null);
 const [resumeLoaded,setResumeLoaded]=useState(!resumeDraftId);
 const saveSharedDraftRef=useRef<((force?:boolean)=>Promise<void>)|null>(null);
 const stepNavRef=useRef<HTMLElement|null>(null);
 useEffect(()=>{if(step>0)stepNavRef.current?.scrollIntoView({behavior:'smooth',block:'start'});},[step]);
 const [confirmed,setConfirmed]=useState(false);
 const [emailPreflight,setEmailPreflight]=useState<null|{total:number;limit:number;valid:number;invalid:number;unknown:number;duplicates:number;suppressed:number;missing:number;unavailable:number;overLimit:boolean;recipients:{id:string;name:string;email:string;status:string;reason:string}[]}>(null);
 const [validatingRecipients,setValidatingRecipients]=useState(false);
 const [preflightError,setPreflightError]=useState('');
 const defaultEmailProvider='sendbyte';
 const [emailProvider,setEmailProvider]=useState(defaultEmailProvider);
 const [channel,setChannel]=useState<'email'|'sms'>(emailEnabled?'email':'sms');
 const [purpose,setPurpose]=useState('general_notice');
 const [product,setProduct]=useState('general');
 const [showProduct,setShowProduct]=useState(false);
 const [audience,setAudience]=useState<'selected'|'list'|'all'>('selected');
 const [groupId,setGroupId]=useState('');
 const [chosen,setChosen]=useState<string[]>([]);
 const [query,setQuery]=useState('');const [body,setBody]=useState('');const [subject,setSubject]=useState('');
 const [ccEmails,setCcEmails]=useState('');const [bccEmails,setBccEmails]=useState('');
 const [design,setDesign]=useState<EmailDesign|null>(null);
 const [selectedFooterId,setSelectedFooterId]=useState(defaultFooterId);
 const [attachmentBusy,setAttachmentBusy]=useState(false);
 const [attachmentDragActive,setAttachmentDragActive]=useState(false);
 const [attachmentError,setAttachmentError]=useState('');
 const [editorMode]=useState<'legacy'|'lit-pigeon'>(editorPreference);
 const [pigeonInitialDoc,setPigeonInitialDoc]=useState<PigeonDocument>(()=>createDefaultDocument('Charis campaign email'));
 const [pigeonDoc,setPigeonDoc]=useState<PigeonDocument>(()=>createDefaultDocument('Charis campaign email'));
 const [pigeonEditorKey,setPigeonEditorKey]=useState(0);
 const lastPigeonDoc=useRef<PigeonDocument|null>(null);
 useEffect(()=>{
  if(!design){lastPigeonDoc.current=null;return;}
  if(editorMode!=='lit-pigeon')return;
  const stored=design.pigeonDocument;
  if(stored&&typeof stored==='object'&&stored===lastPigeonDoc.current)return;
  const next=legacyDesignToPigeon(design,'Charis campaign email');
  const storedIsValid=Boolean(stored&&typeof stored==='object'&&JSON.stringify(stored)===JSON.stringify(next));
  lastPigeonDoc.current=(storedIsValid?stored:next) as PigeonDocument;
  setPigeonInitialDoc(next);setPigeonDoc(next);setPigeonEditorKey(v=>v+1);
  if(!storedIsValid)setDesign({...design,pigeonDocument:next});
 },[design,editorMode]);
 function handlePigeonChange(next:PigeonDocument){
  if(JSON.stringify(next)===JSON.stringify(pigeonDoc))return;
  lastPigeonDoc.current=next;setPigeonDoc(next);
  setDesign(current=>current?{...current,pigeonDocument:next}:current);
 }
 function hydrateEditorDesign(next:EmailDesign|null){
  setDesign(next);
  const document=next?legacyDesignToPigeon(next,'Charis campaign email'):createDefaultDocument('Charis campaign email');
  setPigeonInitialDoc(document);setPigeonDoc(document);lastPigeonDoc.current=next?.pigeonDocument!==undefined?document:null;
  setPigeonEditorKey(value=>value+1);
 }
 const [templateId,setTemplateId]=useState('');
 const [simpleStyle,setSimpleStyle]=useState<SimpleEmailStyle>('classic');
 const [simpleGreeting,setSimpleGreeting]=useState('Hello {{first_name}},');
 type DraftSnapshot={subject:string;body:string;design:EmailDesign|null;templateId:string;simpleStyle:SimpleEmailStyle;simpleGreeting:string};
 const draftHistory=useRef<{past:DraftSnapshot[];future:DraftSnapshot[]}>({past:[],future:[]});
 const lastDraft=useRef<DraftSnapshot>({subject:'',body:'',design:null,templateId:'',simpleStyle:'classic',simpleGreeting:'Hello {{first_name}},'});
 const [historyCounts,setHistoryCounts]=useState({undo:0,redo:0});

 
 // Changes in the subject, message and visual design share one reversible history.
 // Delivery, recipient selection and approval are deliberately never undone.
 useEffect(()=>{
  const next={subject,body,design,templateId,simpleStyle,simpleGreeting};
  if(JSON.stringify(next)===JSON.stringify(lastDraft.current))return;
  draftHistory.current.past.push(lastDraft.current);
  if(draftHistory.current.past.length>80)draftHistory.current.past.shift();
  draftHistory.current.future=[];
  lastDraft.current=next;
  setHistoryCounts({undo:draftHistory.current.past.length,redo:0});
 },[subject,body,design,templateId,simpleStyle,simpleGreeting]);
 function restoreDraft(snapshot:DraftSnapshot){
  lastDraft.current=snapshot;
  setSubject(snapshot.subject);setBody(snapshot.body);hydrateEditorDesign(snapshot.design);setTemplateId(snapshot.templateId);
  setSimpleStyle(snapshot.simpleStyle);setSimpleGreeting(snapshot.simpleGreeting);
 }
 function undoDraft(){
  const h=draftHistory.current;
  const previous=h.past.pop();
  if(!previous)return;
  h.future.push(lastDraft.current);
  restoreDraft(previous);
  setHistoryCounts({undo:h.past.length,redo:h.future.length});
 }
 function redoDraft(){
  const h=draftHistory.current;
  const next=h.future.pop();
  if(!next)return;
  h.past.push(lastDraft.current);
  restoreDraft(next);
  setHistoryCounts({undo:h.past.length,redo:h.future.length});
 }

 const [variable,setVariable]=useState('first_name');
 const [newSocialPlatform,setNewSocialPlatform]=useState<'facebook'|'whatsapp'|'instagram'|'x'|'linkedin'|'youtube'|'tiktok'>('facebook');
 const [newSocialUrl,setNewSocialUrl]=useState('');
 const fieldChoices=customerFieldOptions(customFields);
 const [mode,setMode]=useState<'now'|'later'>('now');
 const [sendAt,setSendAt]=useState('');
 const [results,setResults]=useState<Contact[]>([]);
 const [selectedDetails,setSelectedDetails]=useState<Record<string,Contact>>({});
 const [searching,setSearching]=useState(false);const [searchError,setSearchError]=useState('');
 useEffect(()=>{
  let mounted=true;
  const saved=fresh||resumeDraftId?null:readCampaignDraft(draftKey);
  if(saved){
   setDraftToken(saved.token);setStep(saved.step);setCcEmails(saved.ccEmails||'');setBccEmails(saved.bccEmails||'');setSubject(saved.subject);
   setBody(saved.body);hydrateEditorDesign(saved.design);setSelectedFooterId(saved.footerId||saved.design?.footerId||defaultFooterId);setTemplateId(saved.templateId);
   setSimpleStyle(saved.simpleStyle);setSimpleGreeting(saved.simpleGreeting);
   setPurpose(saved.purpose);setProduct(saved.product);setShowProduct(saved.showProduct);
   setChannel(saved.channel==='sms'&&smsEnabled?'sms':emailEnabled?'email':'sms');
   setAudience(saved.audience!=='selected'&&!canBulk?'selected':saved.audience);
   setGroupId(groups.some(g=>g.id===saved.groupId)?saved.groupId:'');
   setChosen(saved.chosen.slice(0,maxRecipients));
   setMode(saved.mode==='later'&&schedulingEnabled?'later':'now');
   setSendAt(saved.sendAt);
   setEmailProvider(readyEmailProviders.includes(saved.emailProvider)?saved.emailProvider:defaultEmailProvider);
   lastDraft.current={subject:saved.subject,body:saved.body,design:saved.design,templateId:saved.templateId,simpleStyle:saved.simpleStyle,simpleGreeting:saved.simpleGreeting};
   draftHistory.current={past:[],future:[]};setHistoryCounts({undo:0,redo:0});
   setDraftStatus('Draft restored');
   if(saved.chosen.length){
    fetch('/api/direct/contacts/restore',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids:saved.chosen}),cache:'no-store'})
     .then(async response=>{if(!response.ok)throw Error('Unavailable');return response.json();})
     .then(data=>{if(!mounted)return;
      const contacts=Array.isArray(data.contacts)?data.contacts as Contact[]:[];
      const lookup=new Map(contacts.map(c=>[c.id,c]));
      const ids=saved.chosen.filter(id=>lookup.has(id)).slice(0,maxRecipients);
      setChosen(ids);setSelectedDetails(Object.fromEntries(ids.map(id=>[id,lookup.get(id)!])));
      if(ids.length!==saved.chosen.length)setDraftWarning('Some customers are no longer available. Review recipients before sending.');
     }).catch(()=>{if(mounted){setChosen([]);setSelectedDetails({});setDraftWarning('The message was restored. Please select recipients again.');}});
   }
  }else setDraftStatus('New draft');
  setDraftReady(true);
  return ()=>{mounted=false;};
 // Reload only when staff identity changes; this effect is a one-time restore.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[draftKey,fresh,resumeDraftId]);
 useEffect(()=>{
  if(!draftReady||!initialCampaign||initialCampaignApplied.current)return;
  initialCampaignApplied.current=true;
  setSubject(initialCampaign.subject);
  setBody(initialCampaign.body);
  hydrateEditorDesign(initialCampaign.design);
  setSelectedFooterId(initialCampaign.design?.footerId||defaultFooterId);
  setTemplateId('');
  setStep(0);
  setDraftStatus('New campaign copied from sent message');
 },[draftReady,initialCampaign,defaultFooterId]);
 const snapshot:CampaignDraft={version:1,savedAt:Date.now(),token:draftToken,step,subject,body,ccEmails,bccEmails,design,footerId:selectedFooterId,
  templateId,simpleStyle,simpleGreeting,purpose:purpose as CampaignDraft['purpose'],product:product as CampaignDraft['product'],showProduct,channel,audience,
  chosen:chosen.slice(0,maxRecipients),groupId,mode,sendAt,emailProvider:emailProvider as CampaignDraft['emailProvider']};
 lastSessionDraft.current=snapshot;
 useEffect(()=>{
  const flush=()=>{if(draftReady&&!submissionFinished.current&&lastSessionDraft.current)
   storeCampaignDraft(draftKey,{...lastSessionDraft.current,savedAt:Date.now()});
   if(resumeLoaded&&!submissionFinished.current)void saveSharedDraftRef.current?.();};
  window.addEventListener('pagehide',flush);
  return ()=>window.removeEventListener('pagehide',flush);
 },[draftReady,draftKey,resumeLoaded]);
 useEffect(()=>{
  if(!state.id)return;
  submissionFinished.current=true;discardCampaignDraft(draftKey);
  if(sharedDraftIdRef.current)void fetch('/api/direct/drafts',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:sharedDraftIdRef.current})}).catch(()=>{});
  sharedDraftIdRef.current=null;setSharedSaveStatus('Campaign submitted');setDraftStatus('Campaign submitted');
 },[state.id,draftKey]);
 const saveSharedDraft=useCallback(async(force=false)=>{
  if(sharedSaveInFlight.current){sharedSaveQueued.current=true;return;}
  const current=lastSessionDraft.current;
  if(!current){setSharedSaveStatus('Draft is not ready to save yet.');return;}
  const meaningful=Boolean(current.subject.trim()||current.body.trim()||current.design||current.chosen.length||current.groupId);
  if(!force&&!sharedDraftIdRef.current&&!meaningful)return;
  if(!sharedDraftIdRef.current)sharedDraftIdRef.current=crypto.randomUUID();
  sharedSaveInFlight.current=true;setSharedSaveStatus('Saving…');
  try{
   const response=await fetch('/api/direct/drafts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
    id:sharedDraftIdRef.current,subject:current.subject,body:current.body,design:current.design,footer_id:current.footerId||null,channel:current.channel,
    purpose:current.purpose,product:current.product,audience:current.audience,contact_ids:current.chosen,
    list_id:current.audience==='list'?(current.groupId||null):null,cc_emails:current.ccEmails.split(/[;,\\r\\n]/).map(v=>v.trim()).filter(Boolean),
    bcc_emails:current.bccEmails.split(/[;,\\r\\n]/).map(v=>v.trim()).filter(Boolean),step:current.step,mode:current.mode,
    send_at:current.sendAt,template_id:current.templateId,simple_style:current.simpleStyle,
    simple_greeting:current.simpleGreeting,show_product:current.showProduct,email_provider:current.emailProvider
   }),keepalive:true});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||!data.id)throw new Error(data.error||'Save failed');
   sharedDraftIdRef.current=data.id;
   lastSharedSnapshot.current=JSON.stringify(current);setLastSavedAt(new Date().toISOString());
   setSharedSaveStatus('Saved to shared drafts');
  }catch(error){setSharedSaveStatus(error instanceof Error?error.message:'Could not save. Your local recovery copy is retained.');}
  finally{sharedSaveInFlight.current=false;if(sharedSaveQueued.current){sharedSaveQueued.current=false;queueMicrotask(()=>{void saveSharedDraftRef.current?.();});}}
 },[]);
 saveSharedDraftRef.current=saveSharedDraft;
 const loadSharedDraft=useCallback(async(id:string)=>{
  if(!id)return;setLoadingSharedDraft(true);setDraftWarning('');
  try{
   const response=await fetch('/api/direct/drafts?id='+encodeURIComponent(id),{cache:'no-store'});
   const result=await response.json().catch(()=>({}));if(!response.ok||!result.draft)throw new Error(result.error||'Saved message unavailable');
   const saved=result.draft as Record<string,unknown>;
   const savedDesign=designSchema.safeParse(saved.design);
   sharedDraftIdRef.current=id;setDraftToken(crypto.randomUUID());setStep(Number(saved.step)||0);
   setSubject(String(saved.subject||''));setBody(String(saved.body||''));hydrateEditorDesign(savedDesign.success?savedDesign.data:null);setSelectedFooterId(typeof saved.footer_id==='string'?saved.footer_id:savedDesign.success?savedDesign.data.footerId||defaultFooterId:defaultFooterId);
   setTemplateId(String(saved.template_id||''));setSimpleStyle((saved.simple_style||'classic') as SimpleEmailStyle);
   setSimpleGreeting(String(saved.simple_greeting||'Hello {{first_name}},'));
   setPurpose(String(saved.purpose||'general_notice'));setProduct(String(saved.product||'general'));setShowProduct(saved.show_product===true);
   setChannel(saved.channel==='sms'&&smsEnabled?'sms':emailEnabled?'email':'sms');
   const savedAudience=String(saved.audience||'selected') as 'selected'|'list'|'all';
   setAudience(savedAudience!=='selected'&&!canBulk?'selected':savedAudience);
   setGroupId(String(saved.list_id||''));
   setChosen(Array.isArray(saved.contact_ids)?(saved.contact_ids as string[]).slice(0,maxRecipients):[]);
   setCcEmails(Array.isArray(saved.cc_emails)?(saved.cc_emails as string[]).join(', '):'');
   setBccEmails(Array.isArray(saved.bcc_emails)?(saved.bcc_emails as string[]).join(', '):'');
   setMode(saved.mode==='later'&&schedulingEnabled?'later':'now');setSendAt(String(saved.send_at||''));
   setEmailProvider(readyEmailProviders.includes(String(saved.email_provider||''))?String(saved.email_provider) as typeof emailProvider:defaultEmailProvider);
   setConfirmed(false);setEmailPreflight(null);setPreflightError('');setDraftToken(crypto.randomUUID());
   lastDraft.current={subject:String(saved.subject||''),body:String(saved.body||''),design:savedDesign.success?savedDesign.data:null,templateId:String(saved.template_id||''),simpleStyle:(saved.simple_style||'classic') as SimpleEmailStyle,simpleGreeting:String(saved.simple_greeting||'Hello {{first_name}},')};
   draftHistory.current={past:[],future:[]};setHistoryCounts({undo:0,redo:0});
   const ids=Array.isArray(saved.contact_ids)?(saved.contact_ids as string[]).slice(0,maxRecipients):[];
   if(ids.length){
    const restored=await fetch('/api/direct/contacts/restore',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids}),cache:'no-store'});
    const payload=await restored.json().catch(()=>({}));
    if(restored.ok&&Array.isArray(payload.contacts)){
     const lookup=new Map((payload.contacts as Contact[]).map(item=>[item.id,item]));const validIds=ids.filter(value=>lookup.has(value));
     setChosen(validIds);setSelectedDetails(Object.fromEntries(validIds.map(value=>[value,lookup.get(value)!])));
     if(validIds.length!==ids.length)setDraftWarning('Some saved recipients are no longer available. Review the audience before sending.');
    }else{setChosen([]);setSelectedDetails({});setDraftWarning('Message restored. Please select recipients again.');}
   }else{setSelectedDetails({});}
   lastSharedSnapshot.current='';setLastSavedAt(String(saved.updated_at||''));setDraftStatus('Shared draft loaded');setSharedSaveStatus('Loaded from the Charis workspace');
  }catch(error){setDraftWarning(error instanceof Error?error.message:'Unable to load saved message.');}
  finally{setLoadingSharedDraft(false);}
 },[smsEnabled,emailEnabled,canBulk,groups,maxRecipients,schedulingEnabled,defaultFooterId]);
 useEffect(()=>{
  if(!draftReady||!resumeDraftId||resumeLoaded)return;
  void loadSharedDraft(resumeDraftId).finally(()=>setResumeLoaded(true));
 },[draftReady,resumeDraftId,resumeLoaded,loadSharedDraft]);
 useEffect(()=>{
  if(!draftReady||!resumeLoaded||submissionFinished.current||state.id)return;
  const timer=window.setInterval(()=>{
   if(submissionFinished.current||!lastSessionDraft.current)return;
   const current=lastSessionDraft.current;
   storeCampaignDraft(draftKey,{...current,savedAt:Date.now()});
   if(JSON.stringify(current)!==lastSharedSnapshot.current)void saveSharedDraftRef.current?.();
  },600000);
  return ()=>window.clearInterval(timer);
 },[draftReady,resumeLoaded,draftKey,state.id]);
 function discardDraft(){
  if(!window.confirm('Discard this draft and its shared team copy, including recipient selections?'))return;
  if(sharedDraftIdRef.current)void fetch('/api/direct/drafts',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:sharedDraftIdRef.current})}).catch(()=>{});
  sharedDraftIdRef.current=null;lastSharedSnapshot.current='';setLastSavedAt(null);setSharedSaveStatus('');
  discardCampaignDraft(draftKey);
  setStep(0);setSubject('');setBody('');setCcEmails('');setBccEmails('');hydrateEditorDesign(null);setTemplateId('');setSelectedFooterId(defaultFooterId);
  setSimpleStyle('classic');setSimpleGreeting('Hello {{first_name}},');
  setPurpose('general_notice');setProduct('general');setShowProduct(false);
  setChannel(emailEnabled?'email':'sms');setAudience('selected');setChosen([]);setSelectedDetails({});
  setGroupId('');setQuery('');setResults([]);setMode('now');setSendAt('');
  setEmailProvider(defaultEmailProvider);
  setConfirmed(false);setDraftWarning('');
  draftHistory.current={past:[],future:[]};
  lastDraft.current={subject:'',body:'',design:null,templateId:'',simpleStyle:'classic',simpleGreeting:'Hello {{first_name}},'};
  setHistoryCounts({undo:0,redo:0});setDraftToken(crypto.randomUUID());
  setDraftStatus('New draft');
 }

 const search=query.trim();
 useEffect(()=>{
  if(search.length<2)return;
  const controller=new AbortController();
  const timer=setTimeout(async()=>{
   setSearching(true);setSearchError('');
   try{
    const response=await fetch('/api/direct/contacts?q='+encodeURIComponent(search),{cache:'no-store',signal:controller.signal});
    const payload=await response.json();
    if(!response.ok||!Array.isArray(payload.contacts))throw Error('Search unavailable');
    if(!controller.signal.aborted)setResults(payload.contacts as Contact[]);
   }catch(error){if(!controller.signal.aborted){setResults([]);setSearchError(error instanceof Error?error.message:'Search unavailable');}}
   finally{if(!controller.signal.aborted)setSearching(false);}
  },350);
  return ()=>{clearTimeout(timer);controller.abort();};
 },[search]);
 const filtered=(search.length<2?contacts:results).filter(c=>search.length<2||`${c.first_name||''} ${c.last_name||''} ${c.email||''} ${c.phone||''}`.toLowerCase().includes(search.toLowerCase())).slice(0,40);
 const richBody=design?campaignParagraphs(design):body;
 const effectiveDesign=useMemo(()=>{if(channel!=='email')return null;const base=design??makeSimpleEmailDesign(body,simpleGreeting,simpleStyle);const profile=footers.find(item=>item.id===selectedFooterId)?.design||brand.footer;const allowed=Array.isArray(profile?.social_platforms)?profile.social_platforms:['facebook','whatsapp','instagram','linkedin','x','youtube','tiktok'];const social=Object.entries(brand.social||{}).flatMap(([platform,url])=>allowed.includes(platform)&&['facebook','whatsapp','instagram','linkedin','x','youtube','tiktok'].includes(platform)&&url?[{platform:platform as 'facebook'|'whatsapp'|'instagram'|'linkedin'|'x'|'youtube'|'tiktok',url}]:[]);return {...base,footerId:selectedFooterId||null,footer:{...base.footer,address:base.footer?.address??profile?.address??brand.address,website:base.footer?.website??profile?.website_url??brand.website,social:base.footer?.social??social}};},[channel,design,body,simpleGreeting,simpleStyle,brand,footers,selectedFooterId]);

 const attachments=design?.attachments||[];
 async function uploadCampaignAttachments(files:FileList|null){
  if(!files?.length)return;
  setAttachmentError('');
  const selected=Array.from(files);
  const existing=design?.attachments||[];
  if(existing.length+selected.length>3){setAttachmentError('Attach up to 3 files to one campaign.');return;}
  const names=new Set(existing.map(item=>item.file_name.toLowerCase()));
  if(selected.some(file=>{const name=file.name.toLowerCase();if(names.has(name))return true;names.add(name);return false;})){setAttachmentError('Remove duplicate file names before uploading.');return;}
  const total=existing.reduce((sum,item)=>sum+item.bytes,0)+selected.reduce((sum,item)=>sum+item.size,0);
  if(total>5*1024*1024){setAttachmentError('Keep all campaign attachments together below 5 MB.');return;}
  setAttachmentBusy(true);
  const added:CampaignAttachment[]=[];
  try{
   for(const file of selected){
    if(file.size<1||file.size>2*1024*1024)throw new Error('Each attachment must be no larger than 2 MB.');
    const form=new FormData();form.append('file',file,file.name);
    const response=await fetch('/api/direct/attachments/upload',{method:'POST',body:form,cache:'no-store'});
    const result=await response.json().catch(()=>({}));
    if(!response.ok||!result.attachment)throw new Error(result.error||'The attachment could not be uploaded.');
    added.push(result.attachment as CampaignAttachment);
   }
  }catch(error){setAttachmentError(error instanceof Error?error.message:'The attachment could not be uploaded.');}
  finally{
   if(added.length)setDesign(current=>{const base=current||effectiveDesign||makeSimpleEmailDesign(body,simpleGreeting,simpleStyle);return {...base,attachments:[...(base.attachments||[]),...added]};});
   setAttachmentBusy(false);
  }
 }
 function removeCampaignAttachment(id:string){
  setDesign(current=>current?{...current,attachments:(current.attachments||[]).filter(item=>item.id!==id)}:current);
 }

 const composedBody=channel==='email'&&design?richBody:body.trim();
 // Keep typing responsive: render HTML for review/confirmation, not during editing.
 const designError=useMemo(()=>{
  if(!effectiveDesign||channel!=='email'||(!design&&body.trim().length<10))return '';
  try{checkDirectDesign(effectiveDesign,brand.website,subject);return '';}
  catch(e){return e instanceof Error?e.message:'Check the email design.';}
 },[effectiveDesign,design,body,brand.website,subject,channel]);
 const sampleContact=audience==='selected'?chosen.map(id=>selectedDetails[id]).find(Boolean):undefined;
 const [preview,setPreview]=useState<ReturnType<typeof renderDirectEmailPreview>>({html:'',subject:'',error:'',sampleName:'Sample customer'});
 useEffect(()=>{
  if(step<2||channel!=='email'){setPreview({html:'',subject,error:'',sampleName:'Sample customer'});return;}
  if(designError){setPreview({html:'',subject,error:designError,sampleName:'Sample customer'});return;}
  let active=true;
  const sampleName=[sampleContact?.first_name,sampleContact?.last_name].filter(Boolean).join(' ')||'Sample customer';
  async function buildPreview(){
   if(effectiveDesign?.pigeonDocument!==undefined){
    setPreview({html:'',subject,error:'',sampleName});
    try{
     const rawAttributes=sampleContact?.attributes||Object.fromEntries(customFields.map(key=>[key,key.includes('account')||key.startsWith('acct')?'1234':'Customer detail']));
     const attributes=Object.fromEntries(Object.entries(rawAttributes).map(([key,value])=>[key,String(value??'')]));
     const response=await fetch('/api/email/pigeon-preview',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      document:effectiveDesign.pigeonDocument,subject,company:brand.name,address:brand.address,color:brand.color,showCompanyHeader:brand.showHeader===true,footer:effectiveDesign.footer,footerProfile:footers.find(item=>item.id===selectedFooterId)?.design||brand.footer,socialLinks:brand.social||{},
      contact:{first_name:sampleContact?.first_name||'Ada',last_name:sampleContact?.last_name||'Lovelace',email:sampleContact?.email||'ada@example.com',attributes}
     })});
     const result=await response.json().catch(()=>({}));
     if(!response.ok||typeof result.html!=='string')throw new Error(result.error||'Unable to render the Lit Pigeon email.');
     if(active)setPreview({html:result.html,subject:result.subject||subject,error:'',sampleName});
    }catch(error){if(active)setPreview({html:'',subject,error:error instanceof Error?error.message:'Unable to render the Lit Pigeon email.',sampleName});}
   }else if(effectiveDesign){
    try{const result=renderDirectEmailPreview({design:effectiveDesign,subject,body,brand:{...brand,socialLinks:brand.social,footerProfile:footers.find(item=>item.id===selectedFooterId)?.design||brand.footer},contact:sampleContact,customFields});if(active)setPreview(result);}
    catch(error){if(active)setPreview({html:'',subject,error:error instanceof Error?error.message:'Unable to render email preview.',sampleName});}
   }
  }
  void buildPreview();
  return ()=>{active=false;};
 },[step,channel,effectiveDesign,subject,body,brand,designError,sampleContact,customFields,footers,selectedFooterId]);
 const messageReady=subject.trim().length>=3&&subject.trim().length<=180&&composedBody.trim().length>=10&&(channel!=='sms'||composedBody.trim().length<=480)&&!designError;
 const recipientsReady=audience==='selected'?chosen.length>0:audience==='list'?Boolean(groupId):canBulk;
 const recipientSelectionKey=chosen.join(',');
 useEffect(()=>{setEmailPreflight(null);setPreflightError('');setConfirmed(false);},[channel,audience,groupId,recipientSelectionKey]);
 async function runEmailPreflight(){
  setValidatingRecipients(true);setPreflightError('');setEmailPreflight(null);setConfirmed(false);
  try{
   const response=await fetch('/api/direct/validate-recipients',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({audience,contact_ids:chosen,list_id:audience==='list'?groupId:null}),cache:'no-store'});
   const result=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(result.error||'Email validation could not be completed.');
   setEmailPreflight(result);
  }catch(error){setPreflightError(error instanceof Error?error.message:'Email validation could not be completed.');}
  finally{setValidatingRecipients(false);}
 }
 const scheduleReady=mode==='now'||(schedulingEnabled&&sendAt.trim().length>0);
 const audienceLabel=audience==='selected'?chosen.length+' selected contact'+(chosen.length===1?'':'s'):
  audience==='list'?groups.find(g=>g.id===groupId)?.name||(groupId?'Imported recipient group':'No group chosen'):'All eligible contacts (within your limit)';
 const productLabel=({general:'General banking',savings:'Savings',current:'Current account',fixed_deposit:'Fixed deposit',loans:'Loans',mobile_app:'Mobile banking',other:'Other'} as Record<string,string>)[product]||'General banking';
 const steps=[{label:'Write message',icon:MessageSquareText},
              {label:'Recipients',icon:UsersRound},
              {label:'Preview',icon:Eye},
              {label:'Send',icon:ClipboardCheck}];

 function selectTemplate(id:string){
  setTemplateId(id);
  if(!id){const currentAttachments=design?.attachments||[];setBody(richBody||body);hydrateEditorDesign(null);if(currentAttachments.length)setDesign({...makeSimpleEmailDesign(richBody||body,simpleGreeting,simpleStyle),attachments:currentAttachments});return;}
  const t=templates.find(t=>t.id===id);
  if(!t)return;
  const safe=designSchema.safeParse(t.design);
  if(!safe.success)return;
  const copy=resolveBrandLinks(safe.data,brand.website);
  const footerId=copy.footerId||defaultFooterId;
  const profile=footers.find(item=>item.id===footerId)?.design||brand.footer;
  const allowed=Array.isArray(profile?.social_platforms)?profile.social_platforms:['facebook','whatsapp','instagram','linkedin','x','youtube','tiktok'];
  const social=Object.entries(brand.social||{}).flatMap(([platform,url])=>allowed.includes(platform)&&url?[{platform:platform as 'facebook'|'whatsapp'|'instagram'|'linkedin'|'x'|'youtube'|'tiktok',url}]:[]);
  const selectedDesign={...copy,attachments:design?.attachments||[],footerId:footerId||null,footer:{...copy.footer,address:profile?.address??copy.footer?.address??brand.address,website:profile?.website_url??copy.footer?.website??brand.website,social}};
  setSubject(t.subject);hydrateEditorDesign(selectedDesign);setSelectedFooterId(footerId);setBody(campaignParagraphs(selectedDesign));
 }
 function insertDetail(target:'subject'|'message'){
  if(channel!=='email')return;
  const token='{{'+variable+'}}';
  if(target==='subject'){setSubject(old=>(old+' '+token).trim().slice(0,180));return;}
  if(!design)setBody(old=>(old+' '+token).trim().slice(0,20000));
 }
 function updateFooter(update:Partial<NonNullable<EmailDesign['footer']>>){setDesign(current=>current?{...current,footer:{...current.footer,...update}}:current);}
 function selectFooterProfile(id:string){
  const profile=footers.find(item=>item.id===id)?.design||brand.footer;
  const allowed=Array.isArray(profile?.social_platforms)?profile.social_platforms:['facebook','whatsapp','instagram','linkedin','x','youtube','tiktok'];
  const social=Object.entries(brand.social||{}).flatMap(([platform,url])=>allowed.includes(platform)&&url?[{platform:platform as 'facebook'|'whatsapp'|'instagram'|'linkedin'|'x'|'youtube'|'tiktok',url}]:[]);
  setSelectedFooterId(id);
  setDesign(current=>current?{...current,footerId:id||null,footer:{...current.footer,address:profile?.address??brand.address,website:profile?.website_url??brand.website,social}}:current);
 }
 return <form action={submit} className="admin-form direct-composer direct-wizard charis-campaign-flow" style={{maxWidth:'none'}}
  onKeyDown={e=>{if(e.key==='Enter'&&['INPUT','SELECT'].includes((e.target as HTMLElement).tagName))e.preventDefault();}}
  onSubmit={e=>{
   const submitter=(e.nativeEvent as SubmitEvent).submitter;
   if(step!==3||!confirmed||!messageReady||!recipientsReady||!scheduleReady||(channel==='email'&&emailPreflightRequired&&(!emailPreflight||emailPreflight.overLimit||emailPreflight.valid===0))||pending||!!state.id||
      submitter?.getAttribute('name')!=='commit_send'||submitter?.getAttribute('value')!=='yes'){
    e.preventDefault();
   }
  }}>
  <input type="hidden" name="token" value={draftToken}/>
  <input type="hidden" name="subject" value={subject}/>
  <input type="hidden" name="cc_emails" value={ccEmails}/><input type="hidden" name="bcc_emails" value={bccEmails}/>
  <input type="hidden" name="body" value={composedBody}/>
  <input type="hidden" name="purpose" value={purpose}/>
  <input type="hidden" name="product" value={showProduct?product:'general'}/>
  <input type="hidden" name="channel" value={channel}/>
  <input type="hidden" name="send_provider" value="sendbyte"/>
  <input type="hidden" name="audience" value={audience}/>
  <input type="hidden" name="contact_ids" value={chosen.join(',')}/>
  <input type="hidden" name="list_id" value={audience==='list'?groupId:''}/>
  <input type="hidden" name="design" value={channel==='email'&&effectiveDesign?JSON.stringify({...effectiveDesign,footerId:selectedFooterId||null}):''}/>
  <input type="hidden" name="email_preflight_confirmed" value={channel!=='email'||!emailPreflightRequired||emailPreflight&&!emailPreflight.overLimit&&emailPreflight.valid>0?'yes':''}/>
  <input type="hidden" name="mode" value={mode}/>
  <input type="hidden" name="send_at" value={mode==='later'?sendAt:''}/>
  <div className="charis-flow-intro"><div><div className="charis-flow-eyebrow"><MessageSquareText size={15}/> CHARIS CAMPAIGN CENTRE</div>
   <h2>Create campaign</h2><p>Write your message, choose customers, preview it, then send.</p></div>
  </div>
  <div className="charis-draft-bar" role="status" aria-live="polite">
    <div><strong>{sharedSaveStatus||draftStatus}</strong><small>{lastSavedAt?'Last saved '+new Date(lastSavedAt).toLocaleString('en-NG',{dateStyle:'medium',timeStyle:'short'})+'. ':''}Automatic saving every 10 minutes. Saving never sends a campaign.</small></div>
    <div className="charis-shared-draft-actions">
     <Link className="btn secondary" href="/dashboard/communications/drafts">View drafts</Link>
     <button className="btn secondary" type="button" onClick={()=>void saveSharedDraft(true)} disabled={!draftReady||!resumeLoaded||pending||Boolean(state.id)||loadingSharedDraft}>Save Draft</button>
     <button className="btn secondary" type="button" onClick={discardDraft} disabled={!draftReady||pending||Boolean(state.id)}>Discard</button>
    </div>
   </div>
   {draftWarning&&<p role="status" className="charis-flow-guidance"><Info size={16}/>{draftWarning}</p>}
   <nav ref={stepNavRef} aria-label="Campaign steps" className="charis-wizard-progress">
   <ol>{steps.map((item,index)=><li key={item.label} className={step===index?'current':step>index?'complete':''} aria-current={step===index?'step':undefined}>
    <span className="charis-wizard-progress-number">{step>index?<Check size={16}/>:index+1}</span>
    <span className="charis-wizard-progress-label">{item.label}</span>
   </li>)}</ol>
  </nav>
  <section style={{display:step===0?'block':'none'}} aria-label="Create message" className="charis-flow-panel"><div className="charis-flow-panel-heading"><span className="charis-flow-panel-icon"><MessageSquareText size={21}/></span><div><h3>Write your message</h3><p>Write your message in plain language. Choose a design only if you need one.</p></div></div>
   <div className="charis-message-setup">
    <fieldset className="charis-channel-choice"><legend>Send by</legend>
     {emailEnabled&&<button type="button" aria-pressed={channel==='email'} onClick={()=>{setChannel('email');setChosen([]);setSelectedDetails({});setAudience('selected');}}><Mail size={17}/> Email</button>}
     {smsEnabled&&<button type="button" aria-pressed={channel==='sms'} onClick={()=>{if(design){setBody(richBody.replace(/\{\{[^}]*\}\}/g,'').trim());hydrateEditorDesign(null);setTemplateId('');}setChannel('sms');setCcEmails('');setBccEmails('');setChosen([]);setSelectedDetails({});setAudience('selected');}}><Smartphone size={17}/> SMS</button>}
    </fieldset>
   </div>
   {channel==='email'&&<details className="charis-template-choice" open={Boolean(templateId)}>
    <summary>{templateId?'Email design selected — change template':'Use a saved email design (optional)'}</summary>
    <div className="direct-layout-control"><label>Choose a design<select aria-label="Email layout" value={templateId} onChange={e=>selectTemplate(e.target.value)}>
     <option value="">Write a simple email</option>
     <optgroup label="Your saved designs">{templates.filter(t=>t.source==='bank').map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
     <optgroup label="Ready-made designs">{templates.filter(t=>t.source==='starter').map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
    </select></label>
    <Link href={templateStudioUrl} className="inline-link">Open Design Templates</Link></div>
    <p className="muted">A template controls how the email looks. It does not change who receives it or when it is sent.</p>
   </details>}
    {channel==='email'&&<label>Saved footer profile<select aria-label="Saved footer profile" value={selectedFooterId} onChange={e=>selectFooterProfile(e.target.value)}><option value="">Use default footer</option>{footers.map(item=><option key={item.id} value={item.id}>{item.name}{item.is_default?' · Default':''}</option>)}</select><small className="muted">Choose a reusable footer. You can still adjust this campaign’s footer below without changing the saved profile.</small></label>}
   <label>Subject<input value={subject} onChange={e=>setSubject(e.target.value)} maxLength={180} placeholder="Account service update"/></label>
   {channel==='email'&&<details className="charis-template-choice"><summary>Copy other email addresses (optional)</summary><p className="muted">Separate multiple addresses with commas. CC recipients are visible to other recipients; BCC recipients are hidden.</p><label>CC<input type="text" inputMode="email" autoComplete="off" value={ccEmails} onChange={e=>setCcEmails(e.target.value)} placeholder="colleague@charis.example"/></label><label>BCC<input type="text" inputMode="email" autoComplete="off" value={bccEmails} onChange={e=>setBccEmails(e.target.value)} placeholder="archive@charis.example"/></label></details>}
   {channel==='email'&&<div className="direct-editor charis-personalise-tools" aria-label="Customer detail tools">
    <strong>Insert customer details</strong>
    <p className="muted">Choose First name, Last name, Account (last four digits), or another available contact field. Each email uses the correct customer details automatically.</p>
    <div className="actions">
     <label>Customer detail<select aria-label="Customer detail" value={variable} onChange={e=>setVariable(e.target.value)}>
      {fieldChoices.map(f=><option key={f.key} value={f.key}>{f.label}</option>)}
     </select></label>
     <button type="button" className="btn secondary" onClick={()=>insertDetail('subject')}>Insert in subject</button>
     {design?<span className="muted">Use the Tag tool inside the Lit Pigeon editor to insert this detail in the message.</span>:<button type="button" className="btn secondary" onClick={()=>insertDetail('message')}>Insert in message</button>}
    </div>
   </div>}
   {channel==='email'&&!design&&<section className="charis-simple-email-options" aria-label="Simple email appearance">
    <div><strong>Choose your email look</strong><p>Charis colours and bank details are added automatically. No saved template is needed.</p></div>
    <fieldset aria-label="Email appearance" className="charis-simple-email-styles">
     {simpleEmailStyles.map(option=><button type="button" key={option.value} aria-pressed={simpleStyle===option.value} onClick={()=>setSimpleStyle(option.value)}>
      <span className={'charis-simple-style-swatch style-'+option.value}><i/></span><strong>{option.label}</strong><small>{option.description}</small></button>)}
    </fieldset>
    <label>Email greeting<input aria-label="Email greeting" maxLength={200} value={simpleGreeting} onChange={e=>setSimpleGreeting(e.target.value)} placeholder="Hello {{first_name}},"/></label>
   </section>}
   {!design||channel==='sms'?<label>Message<textarea rows={6} maxLength={channel==='sms'?480:20000} value={body} onChange={e=>setBody(e.target.value)} placeholder="Write a clear message. Never request a PIN, password or OTP."/><small className="muted charis-message-counter">{channel==='sms'?`${body.length}/480 characters`:`${body.length.toLocaleString()}/20,000 characters used`}</small></label>:
    <div className="direct-editor">
     {editorMode==='lit-pigeon'?<>
     <div className="charis-editor-commandbar" role="toolbar" aria-label="Lit Pigeon email editor actions">
      <div className="charis-editor-history-tools">
       <button type="button" className="btn secondary" onClick={undoDraft} disabled={!historyCounts.undo} title="Undo last campaign change"><Undo2 size={16}/> Undo</button>
       <button type="button" className="btn secondary" onClick={redoDraft} disabled={!historyCounts.redo} title="Redo campaign change"><Redo2 size={16}/> Redo</button>
      </div>
      <span className="charis-editor-commandbar-hint">The selected workspace editor is saved with your settings</span>
     </div>
     <div className="lit-pigeon-canvas direct-lit-pigeon-canvas">
      <LitPigeonCanvas org={organizationId} initialDocument={pigeonInitialDoc} editorKey={pigeonEditorKey} availableFields={customFields} fallbackAssets={assets} primaryColor={brand.color} onChange={handlePigeonChange}/>
     </div>
     {designError&&<p role="alert" className="feedback-error">{designError}</p>}
     <p className="muted">The same saved campaign, recipient details, customer fields and Charis media library are used here and at delivery. Full rendered preview is available in step 3.</p>
     </>:<GrapesEmailEditor design={design} onChange={next=>setDesign(current=>current?.attachments?.length?{...next,attachments:current.attachments}:next)} assets={assets} brandName={brand.name} brandColor={brand.color} websiteUrl={brand.website} availableFields={customFields}/ >}
    </div>}
   {channel==='email'&&<section className={attachmentDragActive?"charis-attachment-panel is-dragover":"charis-attachment-panel"} aria-label="Email file attachments" onDragEnter={event=>{event.preventDefault();setAttachmentDragActive(true);}} onDragOver={event=>event.preventDefault()} onDragLeave={()=>setAttachmentDragActive(false)} onDrop={event=>{event.preventDefault();setAttachmentDragActive(false);void uploadCampaignAttachments(event.dataTransfer.files);}}>
    <div className="charis-attachment-heading"><div><strong>File attachments</strong><p className="muted">Drop files here or attach up to 3 PDF, Word, Excel, CSV, TXT, JPG or PNG files. Maximum 2 MB each and 5 MB combined.</p></div>
     <label className="btn secondary charis-attachment-button"><Paperclip size={16}/>{attachmentBusy?'Uploading…':'Attach files'}<input type="file" multiple accept=".pdf,.docx,.xlsx,.csv,.txt,.jpg,.jpeg,.png,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/plain,image/jpeg,image/png" disabled={attachmentBusy||attachments.length>=3} onChange={event=>{void uploadCampaignAttachments(event.currentTarget.files);event.currentTarget.value='';}}/></label>
    </div>
    {attachmentError&&<p role="alert" className="feedback-error">{attachmentError}</p>}
    {attachments.length>0&&<ul className="charis-attachment-list">{attachments.map(file=><li key={file.id}><Paperclip size={15}/><span><strong>{file.file_name}</strong><small>{(file.bytes/1024).toFixed(0)} KB</small></span><button type="button" className="charis-attachment-remove" aria-label={'Remove '+file.file_name} onClick={()=>removeCampaignAttachment(file.id)}><X size={16}/></button></li>)}</ul>}
   </section>}
   {channel==='email'&&<section className="charis-campaign-footer-editor" aria-label="Campaign footer and social links">
    <h3>Email footer & social links</h3><p>These details apply to this campaign only. They will not change the bank’s saved brand settings.</p>
    <label>Contact / office address<textarea rows={2} maxLength={500} value={effectiveDesign?.footer?.address??brand.address} onChange={e=>updateFooter({address:e.target.value})}/></label>
    <label>Website URL<input type="url" value={effectiveDesign?.footer?.website??brand.website} onChange={e=>updateFooter({website:e.target.value})} placeholder="https://…"/></label>
    <strong>Social media profiles</strong>
    {(effectiveDesign?.footer?.social||[]).map((item,index)=><div className="charis-footer-social-row" key={item.platform}>
     <label>Platform<select value={item.platform} onChange={e=>updateFooter({social:(effectiveDesign?.footer?.social||[]).map((x,i)=>i===index?{...x,platform:e.target.value as typeof item.platform}:x)})}>{['facebook','whatsapp','instagram','x','linkedin','youtube','tiktok'].map(v=><option key={v} value={v}>{v}</option>)}</select></label>
     <label>Profile URL<input type="url" value={item.url} onChange={e=>updateFooter({social:(effectiveDesign?.footer?.social||[]).map((x,i)=>i===index?{...x,url:e.target.value}:x)})}/></label>
     <button type="button" className="btn secondary" aria-label="Move social link up" disabled={index===0} onClick={()=>{const items=[...(effectiveDesign?.footer?.social||[])];[items[index-1],items[index]]=[items[index],items[index-1]];updateFooter({social:items});}}>↑</button><button type="button" className="btn secondary" aria-label="Move social link down" disabled={index===(effectiveDesign?.footer?.social||[]).length-1} onClick={()=>{const items=[...(effectiveDesign?.footer?.social||[])];[items[index],items[index+1]]=[items[index+1],items[index]];updateFooter({social:items});}}>↓</button><button type="button" className="btn secondary" onClick={()=>updateFooter({social:(effectiveDesign?.footer?.social||[]).filter((_,i)=>i!==index)})}>Remove</button>
    </div>)}
    <div className="charis-footer-social-row"><label>New profile<select value={newSocialPlatform} onChange={e=>setNewSocialPlatform(e.target.value as typeof newSocialPlatform)}>{['facebook','instagram','x','linkedin','youtube','tiktok'].map(v=><option key={v} value={v}>{v}</option>)}</select></label><label>Profile URL<input type="url" value={newSocialUrl} onChange={e=>setNewSocialUrl(e.target.value)} placeholder="https://…"/></label><button type="button" className="btn secondary" disabled={!newSocialUrl.startsWith('https://')||(effectiveDesign?.footer?.social||[]).some(x=>x.platform===newSocialPlatform)||(effectiveDesign?.footer?.social||[]).length>=8} onClick={()=>{updateFooter({social:[...(effectiveDesign?.footer?.social||[]),{platform:newSocialPlatform,url:newSocialUrl}]});setNewSocialUrl('');}}>Add link</button></div>
    <div className="charis-footer-style-row"><label>Footer alignment<select value={effectiveDesign?.footer?.alignment||'left'} onChange={e=>updateFooter({alignment:e.target.value as 'left'|'center'|'right'})}><option value="left">Left</option><option value="center">Centre</option><option value="right">Right</option></select></label><label>Footer background<input type="color" value={effectiveDesign?.footer?.backgroundColor||'#f8fafc'} onChange={e=>updateFooter({backgroundColor:e.target.value})}/></label><label>Footer text colour<input type="color" value={effectiveDesign?.footer?.textColor||'#64748b'} onChange={e=>updateFooter({textColor:e.target.value})}/></label></div>
   </section>}
  </section>
  <section style={{display:step===1?'block':'none'}} aria-label="Choose recipients" className="charis-flow-panel"><div className="charis-flow-panel-heading"><span className="charis-flow-panel-icon"><UsersRound size={21}/></span><div><h3>Choose your recipients</h3><p>Find the customers who should receive this message. Only eligible recipients are included.</p></div></div>
   <div className="direct-audience-head"><h3>Recipients</h3><small className="muted">Maximum {maxRecipients} per campaign</small></div>
   <label>Send to<select value={audience} onChange={e=>{setAudience(e.target.value as 'selected'|'list'|'all');setChosen([]);setSelectedDetails({});}}>
    <option value="selected">Selected contacts</option>{canBulk&&<option value="list">Contact group</option>}{canBulk&&<option value="all">All accessible contacts (within limit)</option>}</select></label>
   {audience==='selected'&&<div className="direct-contact-panel"><input aria-label="Find customers" placeholder="Search by name, email or phone" value={query} onChange={e=>setQuery(e.target.value)} className="direct-search"/>
    <p className="muted" role="status" aria-live="polite">{searching?'Searching…':searchError?'Search unavailable':search.length<2?'Recent contacts · Type 2 characters to search all':`${filtered.length} matching contact${filtered.length===1?'':'s'}`}</p>
    {searchError&&<p role="alert" className="feedback-error">{searchError}</p>}
    {!searching&&!searchError&&filtered.filter(c=>channel==='email'?!!c.email:!!c.phone).length===0&&
     <p className="charis-flow-guidance" role="status"><Info size={16}/><span>{search.length>=2?'No matching customers with a valid contact address. Try another name, email or phone number.':'No recent customers available. Enter at least two characters to search the contact directory.'}</span></p>}
    <div className="direct-contact-list">{filtered.filter(c=>channel==='email'?!!c.email:!!c.phone).map(c=><label className="direct-contact-row" key={c.id}><input type="checkbox" checked={chosen.includes(c.id)} disabled={!chosen.includes(c.id)&&chosen.length>=maxRecipients} onChange={e=>{if(e.target.checked){setChosen(old=>old.length>=maxRecipients?old:[...old,c.id]);setSelectedDetails(old=>({...old,[c.id]:c}));}else{setChosen(old=>old.filter(id=>id!==c.id));setSelectedDetails(old=>{const updated={...old};delete updated[c.id];return updated;});}}}/><span><strong>{[c.first_name,c.last_name].filter(Boolean).join(' ')||'Customer'}</strong><small>{channel==='email'?c.email:c.phone}</small></span></label>)}</div>
    {chosen.length>0&&<div className="direct-selection-summary" aria-live="polite"><strong>{chosen.length} selected</strong>{chosen.map(id=><button key={id} type="button" className="direct-selection-chip" onClick={()=>{setChosen(old=>old.filter(x=>x!==id));setSelectedDetails(old=>{const updated={...old};delete updated[id];return updated;});}} aria-label={`Remove ${selectedDetails[id]?.first_name||'contact'}`}><span>{[selectedDetails[id]?.first_name,selectedDetails[id]?.last_name].filter(Boolean).join(' ')||selectedDetails[id]?.email||'Contact'}</span><span aria-hidden="true"> ×</span></button>)}</div>}
   </div>}
   {audience==='list'&&<label>Contact group<select value={groupId} onChange={e=>setGroupId(e.target.value)}><option value="">Choose group</option>{groupId&&!groups.some(g=>g.id===groupId)&&<option value={groupId}>Imported recipient group</option>}{groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
   {audience==='selected'&&<details className="charis-template-choice charis-recipient-upload"><summary>Upload a recipient spreadsheet</summary><p className="muted">Import a customer file here, review its columns and confirm existing marketing permission. Imported customers can be added to this campaign immediately.</p><ContactImportWizard org={organizationId} lists={groups} campaignMode onComplete={id=>{if(id){setGroupId(id);setAudience('list');setChosen([]);setSelectedDetails({});setDraftWarning('Imported group selected. Review the recipient group before continuing.');}}}/></details>}
   {audience==='all'&&<p className="muted">The system checks recipient eligibility and your access. If the audience exceeds {maxRecipients}, choose a smaller group.</p>}
  </section>
  <section style={{display:step===2?'block':'none'}} aria-label="Preview campaign" className="charis-flow-panel"><div className="charis-flow-panel-heading"><span className="charis-flow-panel-icon"><Eye size={21}/></span><div><h3>Review your message</h3><p>Read the email carefully and inspect how it appears on a computer or phone.</p></div></div>
   <h3>Preview campaign</h3>
   <p className="muted">Review the message and recipients. Nothing will be sent on this step.</p>
   <dl className="charis-flow-summary" aria-label="Campaign review summary">
    <div><dt>Channel</dt><dd>{channel==='email'?'Email':'SMS'}</dd></div>
    <div><dt>Subject</dt><dd>{subject}</dd></div>
    {channel==='email'&&ccEmails.trim()&&<div><dt>CC</dt><dd>{ccEmails}</dd></div>}{channel==='email'&&bccEmails.trim()&&<div><dt>BCC</dt><dd>{bccEmails}</dd></div>}
    <div><dt>Audience</dt><dd>{audienceLabel}</dd></div>
   </dl>
   {channel==='email'&&attachments.length>0&&<section className="charis-attachment-review" aria-label="Files attached to this campaign"><strong>Attachments ({attachments.length})</strong><ul>{attachments.map(file=><li key={file.id}><Paperclip size={14}/><span>{file.file_name}</span><small>{(file.bytes/1024).toFixed(0)} KB</small></li>)}</ul></section>}
   {audience==='selected'&&<details className="charis-flow-guidance"><summary>View selected recipients ({chosen.length})</summary><ul aria-label="Selected recipients">{chosen.slice(0,12).map(id=><li key={id}>{[selectedDetails[id]?.first_name,selectedDetails[id]?.last_name].filter(Boolean).join(' ')||selectedDetails[id]?.email||'Selected customer'}</li>)}{chosen.length>12&&<li>And {chosen.length-12} more</li>}</ul></details>}
   {channel==='email'?(step===2&&<DirectEmailPreview key="review" preview={preview}/>):
    <div className="direct-review" style={{background:'#fff',whiteSpace:'pre-wrap'}} aria-label="Message preview">
     <p>{composedBody}</p>
    </div>}
   <p className="muted">Use Back to make changes, or Continue to confirm.</p>
  </section>
  <section style={{display:step===3?'block':'none'}} aria-label="Confirm campaign" className="charis-flow-panel"><div className="charis-flow-panel-heading"><span className="charis-flow-panel-icon"><ClipboardCheck size={21}/></span><div><h3>Final check before sending</h3><p>Check the content and audience once more. No message is sent until you authorise it.</p></div></div>
   <h3>Confirm campaign</h3>
   <dl className="charis-flow-summary" aria-label="Final campaign summary">
    <div><dt>Subject</dt><dd>{subject}</dd></div>
    <div><dt>Recipients</dt><dd>{audienceLabel}</dd></div>
    {audience==='selected'&&<div><dt>Delivery groups</dt><dd>{Math.ceil(chosen.length/50)} group{Math.ceil(chosen.length/50)===1?'':'s'} of up to 50</dd></div>}
    <div><dt>Channel</dt><dd>{channel.toUpperCase()}</dd></div>
    {channel==='email'&&attachments.length>0&&<div><dt>Attachments</dt><dd>{attachments.map(file=>file.file_name).join(', ')}</dd></div>}
    {showProduct&&<div><dt>Product</dt><dd>{productLabel}</dd></div>}
   </dl>
   {channel==='email'?(step===3&&<DirectEmailPreview key="confirmation" preview={preview} finalReview/>):
    <div className="direct-review" style={{whiteSpace:'pre-wrap'}} aria-label="Final SMS preview">{composedBody}</div>}
   {channel==='email'&&emailPreflightRequired&&<section className="panel" aria-label="Pre-send email validation">
    <h3>Pre-send email validation</h3>
    <p className="muted">Check recipient addresses before sending. The system checks email format, domain mail routing and the bank suppression list. A domain check cannot guarantee that an individual mailbox exists.</p>
    <button type="button" className="btn secondary" onClick={runEmailPreflight} disabled={validatingRecipients||pending||!recipientsReady}>{validatingRecipients?'Checking recipient addresses…':'Validate recipient emails'}</button>
    {preflightError&&<p role="alert" className="feedback-error">{preflightError}</p>}
    {emailPreflight&&<>
     {emailPreflight.overLimit?<p role="alert" className="feedback-error">This audience exceeds the {emailPreflight.limit}-customer campaign limit. Choose a smaller group.</p>:<>
      <div className="audience-kpis">
       <div className="audience-kpi"><span>Ready to send</span><strong>{emailPreflight.valid}</strong></div>
       <div className="audience-kpi"><span>Invalid</span><strong>{emailPreflight.invalid}</strong></div>
       <div className="audience-kpi"><span>Needs review</span><strong>{emailPreflight.unknown}</strong></div>
       <div className="audience-kpi"><span>Held back</span><strong>{emailPreflight.duplicates+emailPreflight.suppressed+emailPreflight.missing+emailPreflight.unavailable}</strong></div>
      </div>
      <p className="muted">Duplicates: {emailPreflight.duplicates} · Suppressed: {emailPreflight.suppressed} · Missing email: {emailPreflight.missing} · Unavailable: {emailPreflight.unavailable}. Only addresses that pass validation will be included in this campaign.</p>
      <div className="table-scroll"><table className="admin-table"><thead><tr><th>Customer</th><th>Email address</th><th>Result</th><th>Reason</th></tr></thead><tbody>
       {emailPreflight.recipients.map(item=><tr key={item.id}><td>{item.name}</td><td>{item.email||'—'}</td><td><span className={item.status==='valid'?'status-chip status-valid':'status-chip status-denied'}>{item.status==='valid'?'Ready':item.status==='unknown'?'Review required':item.status==='suppressed'?'Suppressed':item.status==='duplicate'?'Duplicate':item.status==='missing'?'Missing email':'Invalid'}</span></td><td>{item.reason}</td></tr>)}
      </tbody></table></div>
      {emailPreflight.valid===0&&<p role="alert" className="feedback-error">No eligible email addresses remain. Correct the contact records or choose another audience.</p>}
      {emailPreflight.valid>0&&<p role="status" className="feedback-success">Validation complete. {emailPreflight.valid} address(es) are eligible; {emailPreflight.total-emailPreflight.valid} will be held back.</p>}
     </>}
    </>}
   </section>}

   <label>When to send<select value={mode} onChange={e=>{setConfirmed(false);setMode(e.target.value as 'now'|'later');}}><option value="now">Send now</option>{schedulingEnabled&&<option value="later">Schedule for later</option>}</select></label>
   {mode==='later'&&<label>Send on (Nigeria time · WAT)<input type="datetime-local" value={sendAt} onChange={e=>{setConfirmed(false);setSendAt(e.target.value);}}/></label>}
   <div className="charis-flow-guidance"><Info size={16}/><span>Review the message and recipient list before sending.</span></div>
   <label className="direct-send-confirm charis-flow-approval"><input type="checkbox" name="confirmed" value="yes" checked={confirmed} disabled={channel==='email'&&emailPreflightRequired&&(!emailPreflight||emailPreflight.overLimit||emailPreflight.valid===0)} onChange={e=>setConfirmed(e.target.checked)}/>
    I have reviewed the message and recipients, and I authorise this campaign to be {mode==='later'?'scheduled':'submitted'}.
   </label>
   <p className="muted">{approvalRequired?'The campaign will go for approval before sending.':mode==='later'?'It will be queued for your selected time.':'Messages will be submitted when you click Confirm & Send.'}</p>
  </section>
  {step===0&&!messageReady&&<p className="charis-flow-guidance" role="status"><Info size={16}/><span>To continue, enter a subject (3–180 characters) and a message (at least 10 characters; SMS is limited to 480), and resolve any design warnings.</span></p>}
  {step===1&&!recipientsReady&&<p className="charis-flow-guidance" role="status"><Info size={16}/><span>Select at least one customer or choose a contact group to continue.</span></p>}
  {step===2&&!!preview.error&&<p className="charis-flow-guidance" role="alert"><Info size={16}/><span>Fix the preview issue before continuing. Use Back to edit the message.</span></p>}
  <div className="direct-wizard-actions"><p className="charis-flow-navigation-note">Step {step+1} of 4 · You can go back without losing the message you have written.</p><div className="charis-flow-button-group">
   {step>0&&<button type="button" className="btn secondary" disabled={pending||!!state.id} onClick={()=>{setConfirmed(false);setStep(s=>s-1);}}><ArrowLeft size={15}/> Back</button>}
   {step<3?<button type="button" className="btn" disabled={pending||!!state.id||(step===0?!messageReady:step===1?!recipientsReady:!!preview.error)} onClick={()=>{setConfirmed(false);setStep(s=>Math.min(3,s+1));}} >{step===2?'Continue to confirmation':'Continue'} <ArrowRight size={15}/></button>:
    <button type="submit" name="commit_send" value="yes" className="btn" disabled={pending||!!state.id||!confirmed||!messageReady||!recipientsReady||!scheduleReady}>{pending?'Submitting…':approvalRequired?'Confirm & Submit for Approval':mode==='later'?'Confirm & Schedule':'Confirm & Send'}</button>}
   </div></div>
  {state.error&&<p role="alert" className="feedback-error">{state.error}</p>}
  {state.id&&<DirectCampaignReceipt id={state.id} outcome={state.outcome||'submitted'}/>}
 </form>;
}
