import {renderDocument,applyMergeTags} from '@lit-pigeon/ssr';
import {escapeHtml} from '@/lib/email/validation';
import {safeCustomerAttribute,safeCustomerAttributeValue} from '@/lib/campaign/customer-fields';
import {parseSafePigeonDocument} from '@/lib/campaign/pigeon-validation';
import {personalize,type PreviewContact} from '@/lib/campaigns/render';

export async function renderPigeonCampaign(input:{
 document:unknown;subject:string;company:string;address:string;color?:string;
 contact?:PreviewContact;unsubscribeUrl?:string;testPreview?:boolean;
 preferenceLabel?:string;showCompanyHeader?:boolean;
}):Promise<{subject:string;html:string}>{
 const document=parseSafePigeonDocument(input.document);
 const contact=input.contact||{};
 const attributes=Object.fromEntries(Object.entries(contact.attributes||{}).filter(([key])=>safeCustomerAttribute(key)).map(([key,value])=>[key,safeCustomerAttributeValue(key,String(value||''))]));
 const rendered=await renderDocument(document,{outlookWorkarounds:true,mergeTags:{
  first_name:contact.first_name||'Customer',last_name:contact.last_name||'',email:contact.email||'',
  company_name:input.company,unsubscribe_url:input.unsubscribeUrl||'',view_in_browser_url:'',attributes
 }});
 if(rendered.errors.length||!rendered.html)throw new Error('The email design could not be rendered. Review the design blocks and links.');
 const subject=personalize(input.subject,contact,input.company);
 if(!subject.trim()||subject.length>200||/[\r\n]/.test(subject))throw new Error('Rendered subject must be 1 to 200 characters without line breaks.');
 const color=/^#[a-f0-9]{6}$/i.test(input.color||'')?input.color:'#40239a';
 const header=input.showCompanyHeader?'<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:18px 24px;background:'+color+';color:#ffffff;font-weight:700;font-family:Arial,sans-serif">'+escapeHtml(input.company)+'</td></tr></table>':'';
 const address=escapeHtml(input.address||'');
 const preference=input.unsubscribeUrl||'';
 if(preference&&!/^https:\/\//.test(preference))throw new Error('Unsubscribe link must use HTTPS.');
 const unsubscribe=input.testPreview?'Unsubscribe is inactive in this test preview.':preference?'<a href="'+escapeHtml(preference)+'" style="color:#64748b"> '+escapeHtml(input.preferenceLabel||'Unsubscribe')+'</a>':'';
 const footer='<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:22px 24px;background:#f8fafc;color:#64748b;font:12px/1.7 Arial,sans-serif;text-align:center"><strong>'+escapeHtml(input.company)+'</strong><br>'+address+(unsubscribe?'<br>'+unsubscribe:'')+'</td></tr></table>';
 let html=applyMergeTags(rendered.html,{unsubscribe_url:input.unsubscribeUrl||'',view_in_browser_url:''},{fallback:''});
 html=html.replace(/<body([^>]*)>/i,'<body$1>'+header);
 html=html.replace(/<\/body>/i,footer+'</body>');
 return {subject,html};
}
