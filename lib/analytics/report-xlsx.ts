import {deflateRawSync} from 'node:zlib';
import type {CampaignReport} from './report';

type Detail={engagement:{open_events:number;unique_openers:number;click_events:number;unique_clickers:number};failure_reasons:{outcome:string;reason:string;count:number}[]};
type Cell={value:string|number|null|undefined;style?:number};
const cell=(value:Cell['value'],style=0):Cell=>({value,style});
function xml(value:string){return value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&apos;");}
function columnName(n:number){let out='';while(n){const r=(n-1)%26;out=String.fromCharCode(65+r)+out;n=Math.floor((n-1)/26);}return out;}
function sheetXml(rows:Cell[][],widths:number[],options:{freeze?:boolean;filter?:boolean;merges?:string[]}={}){
 const last=columnName(widths.length),lastRow=Math.max(1,rows.length);
 const cols=widths.map((width,i)=>`<col min="${i+1}" max="${i+1}" width="${width}" customWidth="1"/>`).join('');
 const rowXml=rows.map((row,i)=>{
  const items=row.map((item,j)=>{
   if(item?.value===null||item?.value===undefined)return '';
   const ref=columnName(j+1)+(i+1),style=item.style??0;
   if(typeof item.value==='number'&&Number.isFinite(item.value))return `<c r="${ref}" s="${style}"><v>${item.value}</v></c>`;
   const value=xml(String(item.value));
   return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${value}</t></is></c>`;
  }).join('');
  return `<row r="${i+1}">${items}</row>`;
 }).join('');
 const pane=options.freeze?'<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>':'';
 const filter=options.filter?`<autoFilter ref="A1:${last}${lastRow}"/>`:'';
 const merges=options.merges?.length?`<mergeCells count="${options.merges.length}">${options.merges.map(ref=>`<mergeCell ref="${ref}"/>`).join('')}</mergeCells>`:'';
 return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="19"/><cols>${cols}</cols><sheetData>${rowXml}</sheetData>${filter}${merges}<pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>
</worksheet>`;
}
function crc32(data:Buffer){let crc=0xffffffff;for(const byte of data){crc^=byte;for(let i=0;i<8;i++)crc=(crc&1)?(0xedb88320^(crc>>>1)):(crc>>>1);}return (crc^0xffffffff)>>>0;}
function zip(entries:{name:string;content:string}[]){
 const locals:Buffer[]=[],centrals:Buffer[]=[];let offset=0;
 for(const entry of entries){
  const name=Buffer.from(entry.name,'utf8'),data=Buffer.from(entry.content,'utf8'),compressed=deflateRawSync(data),crc=crc32(data);
  const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(0,6);local.writeUInt16LE(8,8);local.writeUInt16LE(0,10);local.writeUInt16LE(0,12);local.writeUInt32LE(crc,14);local.writeUInt32LE(compressed.length,18);local.writeUInt32LE(data.length,22);local.writeUInt16LE(name.length,26);local.writeUInt16LE(0,28);
  locals.push(local,name,compressed);
  const central=Buffer.alloc(46);central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt16LE(0,8);central.writeUInt16LE(8,10);central.writeUInt16LE(0,12);central.writeUInt16LE(0,14);central.writeUInt32LE(crc,16);central.writeUInt32LE(compressed.length,20);central.writeUInt32LE(data.length,24);central.writeUInt16LE(name.length,28);central.writeUInt16LE(0,30);central.writeUInt16LE(0,32);central.writeUInt16LE(0,34);central.writeUInt16LE(0,36);central.writeUInt32LE(0,38);central.writeUInt32LE(offset,42);
  centrals.push(central,name);offset+=local.length+name.length+compressed.length;
 }
 const centralSize=centrals.reduce((sum,item)=>sum+item.length,0),end=Buffer.alloc(22);
 end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(0,4);end.writeUInt16LE(0,6);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(centralSize,12);end.writeUInt32LE(offset,16);end.writeUInt16LE(0,20);
 return Buffer.concat([...locals,...centrals,end]);
}
const styles=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="4">
<font><sz val="10"/><color rgb="FF263247"/><name val="Aptos"/></font>
<font><b/><sz val="17"/><color rgb="FFFFFFFF"/><name val="Aptos Display"/></font>
<font><i/><sz val="10"/><color rgb="FF64748B"/><name val="Aptos"/></font>
<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Aptos"/></font>
</fonts>
<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1E2F5B"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF315B9A"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF0F4FA"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFE3E8F0"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="8">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="3" fillId="3" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="3" fontId="0" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>
</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
function metricRows(report:CampaignReport){
 const labels:[keyof CampaignReport['totals'],string][]=[
  ['recipients','Recipients'],['attempts','Delivery attempts'],['submitted','Submitted'],['accepted','Provider accepted'],
  ['delivered','Delivered'],['opened','Opens'],['clicked','Clicks'],['bounced','Bounced'],
  ['complained','Complaints'],['unsubscribed','Unsubscribed'],['failed','Failed'],['unknown','Outcome unknown'],['skipped','Skipped'],['waiting','Waiting']
 ];
 return labels.map(([key,label])=>[cell(label,6),cell(report.totals[key],5)] as Cell[]);
}
export function buildCampaignReportXlsx(report:CampaignReport,detail:Detail,period:string){
 const summary:Cell[][]=[
  [cell('CHARIS MICROFINANCE BANK · CAMPAIGN REPORT',1)],
  [cell('Management performance workbook',2)],
  [cell('Reporting period'),cell(period)],
  [cell('Generated at'),cell(new Date(report.generated_at).toLocaleString('en-NG',{timeZone:'Africa/Lagos'}))],
  [],
  [cell('DELIVERY PERFORMANCE',3)],
  [cell('Metric',4),cell('Total',4)],
  ...metricRows(report),
  [],
  [cell('ENGAGEMENT',3)],
  [cell('Metric',4),cell('Total',4)],
  [cell('Open events',6),cell(detail.engagement.open_events,5)],
  [cell('Unique openers',6),cell(detail.engagement.unique_openers,5)],
  [cell('Click events',6),cell(detail.engagement.click_events,5)],
  [cell('Unique clickers',6),cell(detail.engagement.unique_clickers,5)],
  [],
  [cell('FAILURE REASONS',3)],
  [cell('Outcome',4),cell('Reason',4),cell('Count',4)],
  ...detail.failure_reasons.map(row=>[cell(row.outcome,6),cell(row.reason,6),cell(row.count,5)]),
  [],
  [cell('REPORT NOTES',3)],
  [cell('Provider accepted means the provider acknowledged the send request. Delivered means a delivery event was recorded. Opens and clicks depend on recipient privacy settings and email-client behaviour.',7)]
 ];
 const headers=['Campaign ID','Campaign','Provider','Status','Created at','Scheduled at','Recipients','Attempts','Submitted','Accepted','Delivered','Opens','Clicks','Bounced','Complaints','Unsubscribed','Failed','Unknown','Skipped','Waiting'];
 const details:Cell[][]=[headers.map(value=>cell(value,4)),...report.runs.map(run=>[
  cell(run.id,6),cell(run.name||'Untitled campaign',6),cell(run.provider,6),cell(run.status,6),
  cell(run.created_at,6),cell(run.scheduled_at||'—',6),
  ...(['recipients','attempts','submitted','accepted','delivered','opened','clicked','bounced','complained','unsubscribed','failed','unknown','skipped','waiting'] as const).map(key=>cell(run[key],5))
 ])];
 const daily:Cell[][]=[
  ['Date','Campaigns','Recipients','Submitted','Delivered'].map(value=>cell(value,4)),
  ...report.daily.map(row=>[cell(row.day,6),cell(row.runs,5),cell(row.recipients,5),cell(row.submitted,5),cell(row.delivered,5)])
 ];
 const workbook=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Management Summary" sheetId="1" r:id="rId1"/><sheet name="Campaign Details" sheetId="2" r:id="rId2"/><sheet name="Daily Trend" sheetId="3" r:id="rId3"/></sheets><calcPr calcId="191029"/></workbook>`;
 const rels=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
 const contentTypes=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`;
 const rootRels=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`;
 const core=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Charis Campaign Performance Report</dc:title><dc:creator>Charis Microfinance Bank</dc:creator><cp:keywords>campaign performance, delivery, engagement</cp:keywords></cp:coreProperties>`;
 const app=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>Charis Campaign Centre</Application></Properties>`;
 return zip([
  {name:'[Content_Types].xml',content:contentTypes},
  {name:'_rels/.rels',content:rootRels},
  {name:'docProps/core.xml',content:core},
  {name:'docProps/app.xml',content:app},
  {name:'xl/workbook.xml',content:workbook},
  {name:'xl/_rels/workbook.xml.rels',content:rels},
  {name:'xl/styles.xml',content:styles},
  {name:'xl/worksheets/sheet1.xml',content:sheetXml(summary,[34,25,22,22,22],{merges:['A1:E1','A2:E2',`A${summary.length}:E${summary.length}`]})},
  {name:'xl/worksheets/sheet2.xml',content:sheetXml(details,[38,28,14,18,23,23,...Array(14).fill(14)],{freeze:true,filter:true})},
  {name:'xl/worksheets/sheet3.xml',content:sheetXml(daily,[18,14,16,16,16],{freeze:true,filter:true})}
 ]);
}
