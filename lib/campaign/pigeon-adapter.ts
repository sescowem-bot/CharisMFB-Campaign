import {
 createBlock,createColumn,createDefaultDocument,createRow,
 type PigeonDocument,type ContentBlock,type SocialIcon
} from '@lit-pigeon/core';
import type {EmailDesign,EmailBlock} from '@/lib/campaign/design';

const safeColor=(value:string|undefined,fallback:string)=>value&&/^#[0-9a-f]{6}$/i.test(value)?value:fallback;
const esc=(value:string)=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const spacing=(top=8,right=20,bottom=8,left=20)=>({top,right,bottom,left});

function richContent(block:Extract<EmailBlock,{type:'heading'|'paragraph'}>):string{
 if(!block.richText?.length)return esc(block.text).replace(/\r?\n/g,'<br/>');
 return block.richText.map(run=>{
  const style=[run.bold?'font-weight:700':'',run.italic?'font-style:italic':'',run.underline?'text-decoration:underline':''].filter(Boolean).join(';');
  const value=esc(run.text).replace(/\r?\n/g,'<br/>');
  return style?'<span style="'+style+'">'+value+'</span>':value;
 }).join('');
}
function textStyle(block:Extract<EmailBlock,{type:'heading'|'paragraph'}>):string{
 const f=block.format||{};
 const parts=[
  'color:'+safeColor(f.color,'#243047'),
  f.backgroundColor?'background-color:'+safeColor(f.backgroundColor,'#ffffff'):'',
  f.fontSize?'font-size:'+f.fontSize+'px':'',
  f.fontFamily?'font-family:'+f.fontFamily+',Arial,sans-serif':'',
  f.align?'text-align:'+f.align:'',
  f.lineHeight?'line-height:'+f.lineHeight:'',
  f.bold?'font-weight:700':'',
  f.italic?'font-style:italic':'',
  f.underline?'text-decoration:underline':'',
  f.letterSpacing!==undefined?'letter-spacing:'+f.letterSpacing+'px':'',
  f.textIndent?'text-indent:'+f.textIndent+'px':''
 ];
 return parts.filter(Boolean).join(';');
}
function convertBlock(block:EmailBlock):ContentBlock{
 switch(block.type){
  case 'heading':return createBlock('text',{content:'<h1 style="'+textStyle(block)+'">'+richContent(block)+'</h1>',padding:spacing(block.format?.marginTop??10,block.format?.marginRight??20,block.format?.marginBottom??14,block.format?.marginLeft??20),lineHeight:String(block.format?.lineHeight??1.3),textAlign:block.format?.align==='right'?'right':block.format?.align==='center'?'center':'left'}) as ContentBlock;
  case 'paragraph':return createBlock('text',{content:'<p style="'+textStyle(block)+'">'+richContent(block)+'</p>',padding:spacing(block.format?.marginTop??4,block.format?.marginRight??20,block.format?.marginBottom??14,block.format?.marginLeft??20),lineHeight:String(block.format?.lineHeight??1.6),textAlign:block.format?.align==='right'?'right':block.format?.align==='center'?'center':'left'}) as ContentBlock;
  case 'button':return createBlock('button',{content:'<p>'+esc(block.text)+'</p>',href:block.url,backgroundColor:'#40239a',textColor:'#ffffff',borderRadius:8,alignment:'center',fullWidth:false}) as ContentBlock;
  case 'divider':return createBlock('divider',{borderColor:'#e2e8f0',borderWidth:1,padding:spacing(16,20,16,20),width:'100%'}) as ContentBlock;
  case 'image':return createBlock('image',{src:block.url,alt:block.text,width:block.width==='small'?180:block.width==='medium'?360:'auto',alignment:'center',padding:spacing(12,20,12,20)}) as ContentBlock;
  case 'shape':{
   const radius=block.shape==='pill'?999:block.shape==='circle'?'50%':block.shape==='panel'?12:block.shape==='rectangle'?0:4;
   const width=block.widthPercent??100;
   const style='display:block;width:'+width+'%;box-sizing:border-box;background:'+safeColor(block.color,'#40239a')+';color:'+safeColor(block.textColor,'#ffffff')+';padding:'+(block.padding??20)+'px;border-radius:'+radius+(block.shape==='circle'?'':'px')+';text-align:'+(block.align||'left')+';font-size:'+(block.fontSize??16)+'px;min-height:'+(block.minHeight??0)+'px;border:'+(block.borderWidth??0)+'px solid '+safeColor(block.borderColor,block.color||'#40239a')+';font-weight:600;line-height:1.5';
   return createBlock('text',{content:'<p style="'+style+'">'+esc(block.text)+'</p>',padding:spacing(8,20,8,20),lineHeight:'1.5',textAlign:'left'}) as ContentBlock;
  }
 }
}
function socialIcons(design:EmailDesign):SocialIcon[]{
 return (design.footer?.social||[]).map(item=>({type:(item.platform==='x'?'twitter':item.platform) as SocialIcon['type'],href:item.url,label:item.platform}));
}

/** Converts existing Charis block designs into the Lit Pigeon document model. */
export function legacyDesignToPigeon(design:EmailDesign,name='Charis email template'):PigeonDocument{
 if(design.pigeonDocument&&typeof design.pigeonDocument==='object'){
  const value=design.pigeonDocument as Partial<PigeonDocument>;
  if(value.version==='1.0'&&value.body?.rows)return structuredClone(value as PigeonDocument);
 }
 const doc=createDefaultDocument(name);
 const style=design.style||'classic';
 doc.body.attributes.backgroundColor=style==='minimal'?'#ffffff':style==='modern'?'#f7f6fc':style==='announcement'?'#f5f2fe':'#f1f5f9';
 const blocks:ContentBlock[]=design.blocks.map(convertBlock);
 const footer=design.footer;
 if(footer){
  const lines=[footer.showCompany===false?'':'<strong>Charis Microfinance Bank</strong>',footer.address||'',footer.website?'<a href="'+esc(footer.website)+'">'+esc(footer.website.replace(/^https:\/\//,''))+'</a>':''].filter(Boolean).join('<br/>');
  if(lines)blocks.push(createBlock('text',{content:'<p style="font-size:12px;line-height:1.7;color:'+safeColor(footer.textColor,'#64748b')+';text-align:'+(footer.alignment||'left')+'">'+lines+'</p>',padding:spacing(20,24,12,24),lineHeight:'1.6',textAlign:footer.alignment==='right'?'right':footer.alignment==='center'?'center':'left'}) as ContentBlock);
  const icons=socialIcons(design);
  if(icons.length)blocks.push(createBlock('social',{icons,iconSize:28,spacing:8,alignment:footer.alignment||'left',padding:spacing(4,24,16,24)}) as ContentBlock);
 }
 doc.body.rows.push(createRow([createColumn(blocks)]));
 return doc;
}
