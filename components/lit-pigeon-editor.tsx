'use client';

import {useEffect,useMemo,useRef,useState} from 'react';
import {createBlock,createColumn,createRow} from '@lit-pigeon/core';
import type {Asset,AssetListFilter,AssetStorage,EditorConfig,MergeTag,PigeonDocument,Selection,TextBlock} from '@lit-pigeon/core';
import {uploadCharisMedia} from '@/app/dashboard/branding/media-actions';
import './template-studio-premium.css';

const EMPTY_FIELDS:string[]=[];
const EMPTY_ASSETS:{id:string;file_name:string;public_url:string}[]=[];

function selectedTextBlock(doc:PigeonDocument,selection:Selection|null):TextBlock|null{
 if(!selection||selection.type!=='block'||!selection.rowId||!selection.columnId||!selection.blockId)return null;
 const row=doc.body.rows.find(item=>item.id===selection.rowId);
 const column=row?.columns.find(item=>item.id===selection.columnId);
 const block=column?.blocks.find(item=>item.id===selection.blockId);
 return block?.type==='text'?block:null;
}

function hideRawHtmlField(editor:HTMLElement){
 const properties=editor.shadowRoot?.querySelector('pigeon-properties') as HTMLElement|null;
 const textPanel=properties?.shadowRoot?.querySelector('pigeon-text-panel') as HTMLElement|null;
 const panel=textPanel?.shadowRoot;
 if(!panel)return;
 const field=Array.from(panel.querySelectorAll<HTMLElement>('.field')).find(item=>item.querySelector('textarea'));
 field?.setAttribute('hidden','');
}

function styleTextContent(content:string,styles:Record<string,string>):string{
 const parsed=new DOMParser().parseFromString('<div id="charis-text-root">'+(content||'')+'</div>','text/html');
 const root=parsed.getElementById('charis-text-root');
 if(!root)return content;
 const cssNames:Record<string,string>={backgroundColor:'background-color',borderRadius:'border-radius',fontSize:'font-size',fontFamily:'font-family',fontWeight:'font-weight',fontStyle:'font-style',textDecoration:'text-decoration',textAlign:'text-align',lineHeight:'line-height'};
 const apply=(element:HTMLElement)=>{
  for(const [key,value] of Object.entries(styles)){
   const cssName=cssNames[key]||key.replace(/[A-Z]/g,letter=>'-'+letter.toLowerCase());
   element.style.setProperty(cssName,value);
  }
 };
 let elements=Array.from(root.children) as HTMLElement[];
 if(!elements.length){
  const paragraph=parsed.createElement('p');
  while(root.firstChild)paragraph.appendChild(root.firstChild);
  root.appendChild(paragraph);elements=[paragraph];
 }
 for(const element of elements)apply(element);
 return root.innerHTML;
}

export function LitPigeonCanvas({org,initialDocument,editorKey,availableFields=EMPTY_FIELDS,fallbackAssets=EMPTY_ASSETS,primaryColor='#40239a',onChange,historyControls}:{org:string;initialDocument:PigeonDocument;editorKey:number;availableFields?:string[];fallbackAssets?:{id:string;file_name:string;public_url:string}[];primaryColor?:string;onChange:(document:PigeonDocument)=>void;historyControls?:{canUndo:boolean;canRedo:boolean;onUndo:()=>void;onRedo:()=>void}}){
 const hostRef=useRef<HTMLDivElement>(null);
 const onChangeRef=useRef(onChange);
 const editorRef=useRef<(HTMLElement&{document:PigeonDocument;applyDocument:(doc:PigeonDocument)=>void})|null>(null);
 const documentRef=useRef(initialDocument);
 const [currentDocument,setCurrentDocument]=useState(initialDocument);
 const [selection,setSelection]=useState<Selection|null>(null);
 const [fontSize,setFontSize]=useState('16px');
 const [fontFamily,setFontFamily]=useState('Arial, sans-serif');
 const [textColor,setTextColor]=useState('#243047');
 const [alignment,setAlignment]=useState<'left'|'center'|'right'|'justify'>('left');
 const [lineHeight,setLineHeight]=useState('1.5');
 const [spaceBefore,setSpaceBefore]=useState(8);
 const [spaceAfter,setSpaceAfter]=useState(8);
 const [boxFill,setBoxFill]=useState('#f1f5f9');
 const [boxBorder,setBoxBorder]=useState('#dbe3ef');
 const [boxBorderWidth,setBoxBorderWidth]=useState(1);
 const [boxRadius,setBoxRadius]=useState(12);
 const [boxPadding,setBoxPadding]=useState(18);
 const activeText=selectedTextBlock(currentDocument,selection);
 useEffect(()=>{onChangeRef.current=onChange;},[onChange]);
 useEffect(()=>{documentRef.current=initialDocument;setCurrentDocument(initialDocument);setSelection(null);},[initialDocument,editorKey]);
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
  let element:(HTMLElement&{document:PigeonDocument;config:EditorConfig;theme:string;themeOverrides:Record<string,string>;applyDocument:(doc:PigeonDocument)=>void})|null=null;
  const host=hostRef.current;
  if(!host)return;
  void import('@lit-pigeon/editor').then(()=>{
   if(disposed||!hostRef.current)return;
   element=document.createElement('pigeon-editor') as typeof element;
   if(!element)return;
   element.document=initialDocument;
   editorRef.current=element;
   element.config=config as EditorConfig;
   element.theme='light';
   const accent=/^#[0-9a-f]{6}$/i.test(primaryColor)?primaryColor:'#40239a';
   element.themeOverrides={'--pigeon-primary':accent,'--pigeon-ring':accent,'--pigeon-palette-width':'205px'};
   element.style.display='block';element.style.width='100%';element.style.height='100%';element.style.minHeight='620px';
   const handleChange=(event:Event)=>{const detail=(event as CustomEvent<{document:PigeonDocument}>).detail;if(detail?.document){documentRef.current=detail.document;setCurrentDocument(detail.document);onChangeRef.current(detail.document);}};
   const handleSelect=(event:Event)=>{
    const detail=(event as CustomEvent<{selection:Selection|null}>).detail;
    const nextSelection=detail?.selection??null;setSelection(nextSelection);
    requestAnimationFrame(()=>{if(element){hideRawHtmlField(element);}});
    const block=selectedTextBlock(documentRef.current,nextSelection);
    if(block){
     setLineHeight(block.values.lineHeight||'1.5');
     setAlignment(block.values.textAlign||'left');
     setSpaceBefore(block.values.padding?.top??8);setSpaceAfter(block.values.padding?.bottom??8);
     const content=block.values.content||'';
     setBoxFill('#ffffff');setBoxBorder('#dbe3ef');setBoxBorderWidth(0);setBoxRadius(0);setBoxPadding(0);
     const size=content.match(/font-size:\s*(\d+(?:\.\d+)?px)/i);if(size)setFontSize(size[1]);
     const family=content.match(/font-family:\s*([^;"']+)/i);if(family)setFontFamily(family[1].trim());
     const color=content.match(/color:\s*(#[0-9a-f]{6})/i);if(color)setTextColor(color[1]);
     const fill=content.match(/background-color:\s*(#[0-9a-f]{6})/i);if(fill)setBoxFill(fill[1]);
     const border=content.match(/border:\s*(\d+)px\s+solid\s+(#[0-9a-f]{6})/i);if(border){setBoxBorderWidth(Number(border[1]));setBoxBorder(border[2]);}
     const radius=content.match(/border-radius:\s*(\d+)px/i);if(radius)setBoxRadius(Number(radius[1]));
     const innerPadding=content.match(/padding:\s*(\d+)px/i);if(innerPadding)setBoxPadding(Number(innerPadding[1]));
    }
   };
   const handleWheel=(event:WheelEvent)=>{
    const delta=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?host.clientHeight:1);
    if(!delta)return;
    const path=event.composedPath();
    for(const target of path){
     if(!(target instanceof HTMLElement))continue;
     const overflow=getComputedStyle(target).overflowY;
     if(!/(auto|scroll|overlay)/.test(overflow)||target.scrollHeight<=target.clientHeight+1)continue;
     const canScroll=delta<0?target.scrollTop>0:target.scrollTop+target.clientHeight<target.scrollHeight-1;
     if(!canScroll)continue;
     event.preventDefault();
     target.scrollTop+=delta;
     return;
    }
   };
   element.addEventListener('pigeon:change',handleChange);
   element.addEventListener('pigeon:select',handleSelect);
   host.addEventListener('wheel',handleWheel,{capture:true,passive:false});
   host.replaceChildren(element);
   cleanup=()=>{element?.removeEventListener('pigeon:change',handleChange);element?.removeEventListener('pigeon:select',handleSelect);host.removeEventListener('wheel',handleWheel,true);editorRef.current=null;element?.remove();};
  }).catch(()=>{if(!disposed&&hostRef.current)hostRef.current.textContent='The email designer could not be loaded. Refresh the page and try again.';});
  let cleanup=()=>{};
  return ()=>{disposed=true;cleanup();};
 },[initialDocument,config,editorKey,primaryColor]);
 function updateSelectedText(update:(block:TextBlock)=>TextBlock){
  const selected=selection;
  if(!selected||selected.type!=='block'||!selected.rowId||!selected.columnId||!selected.blockId)return;
  const next:PigeonDocument={...documentRef.current,body:{...documentRef.current.body,rows:documentRef.current.body.rows.map(row=>row.id!==selected.rowId?row:{...row,columns:row.columns.map(column=>column.id!==selected.columnId?column:{...column,blocks:column.blocks.map(block=>block.id===selected.blockId&&block.type==='text'?update(block):block)})})}};
  documentRef.current=next;setCurrentDocument(next);
  if(editorRef.current)editorRef.current.applyDocument(next);
  onChangeRef.current(next);
 }
 function updateTextStyles(styles:Record<string,string>){
  updateSelectedText(block=>({...block,values:{...block.values,content:styleTextContent(block.values.content,styles)}}));
 }
 function addTextBox(){
  const block=createBlock('text',{content:'<p style="display:block;box-sizing:border-box;background-color:#f1f5f9;color:#243047;border:1px solid #dbe3ef;border-radius:12px;padding:18px;font-size:16px;line-height:1.5;text-align:left">Click here and type your text</p>',padding:{top:8,right:20,bottom:8,left:20},lineHeight:'1.5',textAlign:'left'});
  const column=createColumn([block]);
  const row=createRow([column]);
  const next:PigeonDocument={...documentRef.current,body:{...documentRef.current.body,rows:[...documentRef.current.body.rows,row]}};
  documentRef.current=next;setCurrentDocument(next);setSelection({type:'block',rowId:row.id,columnId:column.id,blockId:block.id} as Selection);
  setBoxFill('#f1f5f9');setBoxBorder('#dbe3ef');setBoxBorderWidth(1);setBoxRadius(12);setBoxPadding(18);
  if(editorRef.current)editorRef.current.applyDocument(next);
  onChangeRef.current(next);
 }
 function addNoticeBox(){
  const block=createBlock('text',{content:'<div style="display:block;box-sizing:border-box;background-color:#fff7ed;color:#7c2d12;border:1px solid #fed7aa;border-radius:12px;padding:16px;font-size:15px;line-height:1.55"><p><strong>Important notice</strong></p><p>Type the information you want customers to notice here.</p></div>',padding:{top:8,right:20,bottom:8,left:20},lineHeight:'1.5',textAlign:'left'});
  const column=createColumn([block]),row=createRow([column]);
  const next:PigeonDocument={...documentRef.current,body:{...documentRef.current.body,rows:[...documentRef.current.body.rows,row]}};
  documentRef.current=next;setCurrentDocument(next);setSelection({type:'block',rowId:row.id,columnId:column.id,blockId:block.id} as Selection);
  setBoxFill('#fff7ed');setBoxBorder('#fed7aa');setBoxBorderWidth(1);setBoxRadius(12);setBoxPadding(16);
  if(editorRef.current)editorRef.current.applyDocument(next);
  onChangeRef.current(next);
 }
 function updateBoxStyle(styles:Record<string,string>){updateTextStyles(styles);}
 function updateAlignment(value:'left'|'center'|'right'|'justify'){
  setAlignment(value);
  updateSelectedText(block=>({...block,values:{...block.values,textAlign:value==='justify'?'left':value,content:styleTextContent(block.values.content,{textAlign:value})}}));
 }
 function updateSpacing(which:'top'|'bottom',value:number){
  if(which==='top')setSpaceBefore(value);else setSpaceAfter(value);
  updateSelectedText(block=>({...block,values:{...block.values,padding:{...block.values.padding,[which]:value}}}));
 }
 function toggleTextStyle(property:'fontWeight'|'fontStyle'|'textDecoration'){
  if(!activeText)return;
  const content=activeText.values.content||'';
  const active=property==='fontWeight'?/font-weight:\s*(bold|[6-9]00)/i.test(content):property==='fontStyle'?/font-style:\s*italic/i.test(content):/text-decoration:\s*underline/i.test(content);
  const value=active?(property==='fontWeight'?'400':property==='fontStyle'?'normal':'none'):(property==='fontWeight'?'700':property==='fontStyle'?'italic':'underline');
  updateTextStyles({[property]:value});
 }
 const controlDisabled=!activeText;
 return <div className="charis-pigeon-editor-shell">
  <section className="charis-pigeon-formatbar" aria-label="Text formatting controls">
   <div className="charis-pigeon-main-tools">
    {historyControls&&<div className="charis-pigeon-history-tools" role="group" aria-label="Undo and redo design changes"><button type="button" disabled={!historyControls.canUndo} onClick={historyControls.onUndo} title="Undo last design change" aria-label="Undo last design change">↶ Undo</button><button type="button" disabled={!historyControls.canRedo} onClick={historyControls.onRedo} title="Redo design change" aria-label="Redo design change">↷ Redo</button></div>}
    <button type="button" className="charis-pigeon-add-box" onClick={addTextBox}>＋ Text box</button>
    <button type="button" disabled={controlDisabled} aria-label="Bold" title="Bold" onClick={()=>toggleTextStyle('fontWeight')}><b>B</b></button>
    <button type="button" disabled={controlDisabled} aria-label="Italic" title="Italic" onClick={()=>toggleTextStyle('fontStyle')}><i>I</i></button>
    <button type="button" disabled={controlDisabled} aria-label="Underline" title="Underline" onClick={()=>toggleTextStyle('textDecoration')}><u>U</u></button>
    <label>Size<select aria-label="Font size" disabled={controlDisabled} value={fontSize} onChange={e=>{setFontSize(e.target.value);updateTextStyles({fontSize:e.target.value});}}>{['12px','14px','16px','18px','20px','22px','24px','28px','32px','36px'].map(size=><option key={size}>{size}</option>)}</select></label>
    <label>Font<select aria-label="Font family" disabled={controlDisabled} value={fontFamily} onChange={e=>{setFontFamily(e.target.value);updateTextStyles({fontFamily:e.target.value});}}>{['Arial, sans-serif','Georgia, serif','Verdana, sans-serif','Tahoma, sans-serif','Trebuchet MS, sans-serif'].map(font=><option key={font}>{font}</option>)}</select></label>
    <label className="charis-pigeon-color">Text <input aria-label="Text colour" type="color" disabled={controlDisabled} value={textColor} onChange={e=>{setTextColor(e.target.value);updateTextStyles({color:e.target.value});}}/></label>
    <label>Align<select aria-label="Text alignment" disabled={controlDisabled} value={alignment} onChange={e=>updateAlignment(e.target.value as 'left'|'center'|'right'|'justify')}>{['left','center','right','justify'].map(value=><option key={value}>{value}</option>)}</select></label>
    <details className="charis-pigeon-more-tools">
     <summary>More tools</summary>
     <div className="charis-pigeon-more-panel">
      <div className="charis-pigeon-tool-group">
       <strong>Insert content</strong>
       <button type="button" className="charis-pigeon-insert-box" onClick={addNoticeBox}>＋ Add notice box</button>
       <small>Creates an editable coloured box with a heading and body text. Select it to change its background, border, corners and padding.</small>
      </div>
      <div className="charis-pigeon-tool-group">
       <strong>Text spacing</strong>
       <label>Line spacing<select aria-label="Line spacing" disabled={controlDisabled} value={lineHeight} onChange={e=>{setLineHeight(e.target.value);updateSelectedText(block=>({...block,values:{...block.values,lineHeight:e.target.value}}));}}>{['1','1.25','1.5','1.75','2','2.25','2.5'].map(value=><option key={value}>{value}</option>)}</select></label>
       <label>Space before <span>{spaceBefore}px</span><input aria-label="Space before paragraph" type="range" min="0" max="64" step="1" disabled={controlDisabled} value={spaceBefore} onChange={e=>updateSpacing('top',Number(e.target.value))}/></label>
       <label>Space after <span>{spaceAfter}px</span><input aria-label="Space after paragraph" type="range" min="0" max="64" step="1" disabled={controlDisabled} value={spaceAfter} onChange={e=>updateSpacing('bottom',Number(e.target.value))}/></label>
      </div>
      <div className="charis-pigeon-tool-group">
       <strong>Text box appearance</strong>
       {activeText?<><label>Background <input aria-label="Box background colour" type="color" value={boxFill} onChange={e=>{setBoxFill(e.target.value);updateBoxStyle({'background-color':e.target.value});}}/></label>
       <label>Border colour <input aria-label="Box border colour" type="color" value={boxBorder} onChange={e=>{setBoxBorder(e.target.value);updateBoxStyle({border:boxBorderWidth+'px solid '+e.target.value});}}/></label>
       <label>Border width <span>{boxBorderWidth}px</span><input aria-label="Box border width" type="range" min="0" max="8" value={boxBorderWidth} onChange={e=>{const value=Number(e.target.value);setBoxBorderWidth(value);updateBoxStyle({border:value+'px solid '+boxBorder});}}/></label>
       <label>Corner radius <span>{boxRadius}px</span><input aria-label="Box corner radius" type="range" min="0" max="48" value={boxRadius} onChange={e=>{const value=Number(e.target.value);setBoxRadius(value);updateBoxStyle({borderRadius:value+'px'});}}/></label>
       <label>Inner padding <span>{boxPadding}px</span><input aria-label="Box inner padding" type="range" min="4" max="48" value={boxPadding} onChange={e=>{const value=Number(e.target.value);setBoxPadding(value);updateBoxStyle({padding:value+'px'});}}/></label></>:<span>Select a text box to edit its appearance.</span>}
      </div>
     </div>
    </details>
   </div>
   <p className="charis-pigeon-selection-hint">{activeText?'Formatting the selected text block':'Select a text block on the canvas to format it'}</p>
  </section>
  <div ref={hostRef} className="lit-pigeon-host" style={{display:'block',width:'100%',height:'100%',minHeight:'620px'}} role="region" aria-label="Lit Pigeon email designer"/>
 </div>;
}
