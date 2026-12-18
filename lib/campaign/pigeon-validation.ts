import {validateDocument,type PigeonDocument} from '@lit-pigeon/core';

const allowedMergeTag=/^(first_name|last_name|email|company_name|unsubscribe_url|view_in_browser_url|attributes\.[a-z][a-z0-9_]{0,39})$/;
function isRecord(value:unknown):value is Record<string,unknown>{return Boolean(value)&&typeof value==='object'&&!Array.isArray(value);}
function assertSafeRichText(content:string):void{
 const allowedTags=new Set(['p','span','strong','b','em','i','u','s','br','h1','h2','h3','h4','h5','h6','ul','ol','li','a','blockquote','div','sub','sup','code','table','thead','tbody','tr','td','th']);
 for(const match of content.matchAll(/<\/?([a-zA-Z0-9-]+)/g)){
  if(!allowedTags.has(match[1].toLowerCase()))throw new Error('The email text contains an unsupported HTML element.');
 }
 if(/<!--|\son[a-z]+\s*=|\bsrc\s*=|javascript:|vbscript:|data:text\/html|expression\s*\(|url\s*\(|@import|behavior\s*:/i.test(content))
  throw new Error('The email text contains unsafe markup or styling.');
 for(const match of content.matchAll(/style\s*=\s*["']([^"']*)["']/gi)){
  if(/url\s*\(|expression\s*\(|javascript:|@import|behavior\s*:|position\s*:|z-index\s*:|display\s*:\s*none|visibility\s*:\s*hidden|pointer-events\s*:|filter\s*:|transform\s*:|-moz-binding/i.test(match[1]))throw new Error('The email text contains unsafe styling.');
 }
}
function assertHttps(value:unknown,label:string):void{
 if(typeof value==='string'&&/^\{\{(?:unsubscribe_url|view_in_browser_url)\}\}$/.test(value))return;
 if(typeof value!=='string'||value.length>1800)throw new Error(label+' must be a valid HTTPS link.');
 try{const url=new URL(value),host=url.hostname.toLowerCase();if(url.protocol!=='https:'||url.username||url.password||host==='example.com'||host.endsWith('.example.com')||host.endsWith('.example.net')||host.endsWith('.example.org')||host.endsWith('.invalid'))throw new Error();}catch{throw new Error(label+' must be a valid HTTPS link.');}
}

/** Validates the Lit Pigeon model before it can be stored or sent. */
export function parseSafePigeonDocument(value:unknown):PigeonDocument{
 const json=JSON.stringify(value);
 if(!json||json.length>150000)throw new Error('The email design is too large. Reduce its content or images.');
 const validation=validateDocument(value);
 if(validation.length)throw new Error('The Lit Pigeon design is invalid. Review the email blocks and try again.');
 if(!isRecord(value)||value.version!=='1.0'||!isRecord(value.body)||!Array.isArray(value.body.rows)||value.body.rows.length<1||value.body.rows.length>40)
  throw new Error('The Lit Pigeon design must contain between 1 and 40 email rows.');
 let blockCount=0;
 for(const row of value.body.rows){
  if(!isRecord(row)||!Array.isArray(row.columns)||row.columns.length<1||row.columns.length>6)throw new Error('An email row has an invalid column layout.');
  if(isRecord(row.attributes)&&(row.attributes.condition||row.attributes.repeat))throw new Error('Conditional and repeating email rows are not enabled for Charis campaigns.');
  if(isRecord(row.attributes)&&row.attributes.backgroundImage)assertHttps(row.attributes.backgroundImage,'Row background image');
  for(const column of row.columns){
   if(!isRecord(column)||!Array.isArray(column.blocks))throw new Error('An email column contains invalid content.');
   for(const block of column.blocks){
    if(++blockCount>250)throw new Error('The email design contains too many content blocks.');
    if(!isRecord(block)||!isRecord(block.values))throw new Error('An email block is invalid.');
    const values=block.values;
    if(values.condition)throw new Error('Conditional email blocks are not enabled for Charis campaigns.');
    if(block.type==='html')throw new Error('Raw HTML blocks are not enabled for Charis campaign emails.');
    if(block.type==='image'){assertHttps(values.src,'Email image');if(values.href)assertHttps(values.href,'Image destination');}
    if(block.type==='hero'&&values.backgroundUrl)assertHttps(values.backgroundUrl,'Hero background image');
    if(block.type==='button')assertHttps(values.href,'Button destination');
    if(block.type==='navbar'&&Array.isArray(values.links))for(const link of values.links){if(isRecord(link))assertHttps(link.href,'Navigation destination');}
    if(block.type==='social'&&Array.isArray(values.icons))for(const icon of values.icons){if(isRecord(icon))assertHttps(icon.href,'Social media destination');}
    if(typeof values.content==='string'){
     assertSafeRichText(values.content);
     const hrefs=[...values.content.matchAll(/\bhref\s*=\s*["']([^"']+)["']/gi)];
     for(const match of hrefs)assertHttps(match[1],'Text link');
    }
   }
  }
 }
 const tags=[...json.matchAll(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g)].map(match=>match[1]);
 if(tags.some(tag=>!allowedMergeTag.test(tag)))throw new Error('The design contains a customer field that Charis does not support.');
 return value as unknown as PigeonDocument;
}
