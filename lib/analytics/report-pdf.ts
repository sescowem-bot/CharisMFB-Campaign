import sharp from 'sharp';
import {deflateSync} from 'node:zlib';
import type {CampaignReport} from '@/lib/analytics/report';
type Detail={engagement:{open_events:number;unique_openers:number;click_events:number;unique_clickers:number};failure_reasons:{outcome:string;reason:string;count:number}[]};
type RGB=[number,number,number];
const ink:RGB=[.12,.15,.23],muted:RGB=[.39,.43,.52],blue:RGB=[.20,.16,.58],pale:RGB=[.96,.96,.985],green:RGB=[.12,.48,.34],red:RGB=[.70,.25,.25],amber:RGB=[.66,.43,.12];
const safe=(v:unknown)=>String(v??'').split('').map(ch=>{const n=ch.charCodeAt(0);return n>=32&&n<=126?ch:' ';}).join('').split(' ').filter(Boolean).join(' ');
const esc=(v:string)=>v.replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)');
const fmt=(n:number)=>Math.max(0,n).toLocaleString('en-NG');
const pct=(n:number,d:number)=>d?((100*n/d).toFixed(1)+'%'):'N/A';
const rgb=(c:RGB)=>c.map(v=>v.toFixed(3)).join(' ');
function label(commands:string[],x:number,y:number,size:number,value:unknown,color:RGB=ink,bold=false){
 const s=esc(safe(value));commands.push('BT /'+(bold?'F2':'F1')+' '+size+' Tf '+rgb(color)+' rg '+x+' '+y+' Td ('+s+') Tj ET');
}
function rect(commands:string[],x:number,y:number,w:number,h:number,color:RGB){commands.push(rgb(color)+' rg '+x+' '+y+' '+w+' '+h+' re f');}
function rule(commands:string[],x:number,y:number,w:number,color:RGB){commands.push(rgb(color)+' RG 0.7 w '+x+' '+y+' m '+(x+w)+' '+y+' l S');}
function reasonText(value:string){
 const map:Record<string,string>={provider_validation_error:'Email details were rejected',provider_domain_not_verified:'Sending domain is not verified',provider_suppressed_recipient:'Recipient address is suppressed',provider_rate_limit:'Temporary sending limit reached',provider_http_400:'Email details were rejected',provider_http_401:'Sending authorisation failed',provider_http_403:'Sending permission was rejected',provider_http_429:'Temporary sending limit reached',invalid_email:'Email address is invalid',email_domain_validation_failed:'Email domain could not receive mail',email_domain_validation_unknown:'Email domain could not be confirmed',preparation_failed:'No specific cause was recorded for this preparation failure',sender_preparation_failed:'The bank email sender could not be prepared',email_sender_not_ready:'No active bank email sender was available',sender_identity_unavailable:'The configured bank sender identity is missing or inactive',sending_domain_not_verified:'The sender domain is not verified or connected',sending_domain_dns_check_failed:'The sender domain verification check did not pass',provider_credentials_missing:'Email service credentials are unavailable',provider_daily_limit_reached:'The configured daily sending limit was reached',provider_failed:'Email delivery failed','No reason recorded':'No failure reason was recorded'};
 return map[value]||safe(value).replaceAll('_',' ');
}
export async function buildCampaignReportPdf(report:CampaignReport,detail:Detail,period:string,logoBytes:Buffer){
 const logo=await sharp(logoBytes).resize({width:300,height:110,fit:'inside'}).flatten({background:'#ffffff'}).removeAlpha().raw().toBuffer({resolveWithObject:true});
 const imageData=deflateSync(logo.data);
 const cmds:string[]=[];
 const t=report.totals,e=detail.engagement,sent=t.submitted,failed=t.failed;
 // Bank identity and report heading.
 cmds.push('q 122 0 0 45 40 526 cm /Im1 Do Q');
 label(cmds,185,553,9,'CHARIS MICROFINANCE BANK LTD',blue,true);
 label(cmds,185,536,8,'CAMPAIGN DELIVERY AND CUSTOMER ENGAGEMENT',muted);
 label(cmds,615,553,9,'CAMPAIGN PERFORMANCE',blue,true);
 label(cmds,615,536,8,period,muted);
 rule(cmds,40,516,762,blue);
 label(cmds,40,486,23,'Campaign performance report',ink,true);
 label(cmds,40,466,9,'A clear summary of sending results and customer response.',muted);
 // KPI cards, four across.
 const cards=[['RECIPIENTS',fmt(t.recipients)],['SENT SUCCESSFULLY',fmt(sent)],['DELIVERED',fmt(t.delivered)],['FAILED',fmt(failed)],['BOUNCED',fmt(t.bounced)],['OPENED',fmt(e.unique_openers)],['LINK CLICKS',fmt(e.click_events)]];
 const x0=40,w=180,gap=14;
 cards.forEach((c,i)=>{
  const row=Math.floor(i/4),col=i%4,x=x0+col*(w+gap),y=382-row*74;
  rect(cmds,x,y,w,62,pale);rect(cmds,x,y,3,62,i===3?red:i===4?amber:blue);
  label(cmds,x+12,y+43,7,c[0],muted,true);label(cmds,x+12,y+16,19,c[1],ink,true);
 });
 // Delivery pipeline.
 label(cmds,40,220,12,'Delivery pipeline',ink,true);
 const pipeline=[['Recipients',t.recipients,blue],['Sent successfully',sent,green],['Delivered',t.delivered,green],['Failed',failed,red],['Bounced',t.bounced,amber]] as [string,number,RGB][];
 pipeline.forEach((p,i)=>{
  const y=194-i*27;
  label(cmds,40,y,8,p[0],muted);label(cmds,185,y,8,fmt(p[1]),ink,true);
  rect(cmds,235,y-2,175,6,pale);if(t.recipients>0)rect(cmds,235,y-2,175*Math.min(1,p[1]/t.recipients),6,p[2]);
 });
 // Engagement panel.
 rect(cmds,445,92,357,127,pale);
 label(cmds,462,197,12,'Customer engagement',ink,true);
 label(cmds,462,174,8,'Unique recipients who opened',muted);
 label(cmds,750,174,12,fmt(e.unique_openers),ink,true);
 label(cmds,462,149,8,'Total link clicks',muted);
 label(cmds,750,149,12,fmt(e.click_events),ink,true);
 label(cmds,462,124,8,'Unique recipients who clicked',muted);
 label(cmds,750,124,12,fmt(e.unique_clickers),ink,true);
 label(cmds,462,102,8,'Delivery rate',muted);
 label(cmds,750,102,10,pct(t.delivered,sent),blue,true);
 // Failure reasons.
 rule(cmds,40,75,762,[.86,.86,.90]);
 label(cmds,40,57,10,'Failed and bounced email reasons',ink,true);
 const failures=detail.failure_reasons.filter(x=>x.count>0).sort((a,b)=>b.count-a.count).slice(0,3);
 if(failures.length){
  failures.forEach((f,i)=>label(cmds,40+i*255,38,7,(f.outcome+': '+reasonText(f.reason)+' ('+fmt(f.count)+')').slice(0,46),muted));
 }else label(cmds,40,38,8,'No failed or bounced email records for this period.',muted);
 label(cmds,40,18,7,'CONFIDENTIAL  |  INTERNAL MANAGEMENT REPORT',muted,true);
 // PDF object graph.
 const objects:Buffer[]=[];
 const put=(body:Buffer|string)=>{objects.push(Buffer.isBuffer(body)?body:Buffer.from(body,'binary'));return objects.length;};
 put('<< /Type /Catalog /Pages 2 0 R >>'); // 1
 put(''); // 2 pages tree filled below
 put('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'); // 3
 put('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'); // 4
 put(Buffer.concat([Buffer.from('<< /Type /XObject /Subtype /Image /Width '+logo.info.width+' /Height '+logo.info.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length '+imageData.length+' >>\nstream\n','binary'),imageData,Buffer.from('\nendstream','binary')])); // 5
 const stream=Buffer.from(cmds.join('\n'),'binary');
 const streamId=put(Buffer.concat([Buffer.from('<< /Length '+stream.length+' >>\nstream\n','binary'),stream,Buffer.from('\nendstream','binary')]));
 const pageId=put('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Im1 5 0 R >> >> /Contents '+streamId+' 0 R >>');
 objects[1]=Buffer.from('<< /Type /Pages /Kids ['+pageId+' 0 R] /Count 1 >>','binary');
 const header=Buffer.from('%PDF-1.4\n%CharisReport\n','binary');
 const chunks:Buffer<ArrayBufferLike>[]=[header];let offset=header.length;const offsets=[0];
 objects.forEach((obj,i)=>{offsets.push(offset);const head=Buffer.from((i+1)+' 0 obj\n','binary'),tail=Buffer.from('\nendobj\n','binary');chunks.push(head,obj,tail);offset+=head.length+obj.length+tail.length;});
 const xrefOffset=offset;
 let xref='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n';
 for(let i=1;i<offsets.length;i++)xref+=String(offsets[i]).padStart(10,'0')+' 00000 n \n';
 xref+='trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+xrefOffset+'\n%%EOF';
 chunks.push(Buffer.from(xref,'binary'));
 return Buffer.concat(chunks);
}
