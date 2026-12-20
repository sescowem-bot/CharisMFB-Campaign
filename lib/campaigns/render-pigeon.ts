import {renderDocument,applyMergeTags} from '@lit-pigeon/ssr';
import {escapeHtml} from '@/lib/email/validation';
import {safeCustomerAttribute,safeCustomerAttributeValue} from '@/lib/campaign/customer-fields';
import {parseSafePigeonDocument} from '@/lib/campaign/pigeon-validation';
import {personalize,type PreviewContact} from '@/lib/campaigns/render';
import type {EmailFooter} from '@/lib/campaign/design';

export async function renderPigeonCampaign(input:{
 document:unknown;subject:string;company:string;address:string;color?:string;
 contact?:PreviewContact;unsubscribeUrl?:string;testPreview?:boolean;
 preferenceLabel?:string;showCompanyHeader?:boolean;footer?:EmailFooter;socialLinks?:Record<string,string>;footerProfile?:{company_name?:string;address?:string;contact_email?:string;website_url?:string;disclaimer?:string;social_platforms?:string[]};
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
 const footerSettings=input.footer||{};
 const profile=input.footerProfile||{};
 const footerCompany=profile.company_name?.trim()||input.company;
 const address=escapeHtml(footerSettings.address??profile.address??input.address??'');
 const footerBg=footerSettings.backgroundColor||'#f8fafc';
 const footerColor=footerSettings.textColor||'#64748b';
 const footerAlign=footerSettings.alignment||'center';
 const preference=input.unsubscribeUrl||'';
 if(preference&&!/^https:\/\//.test(preference))throw new Error('Unsubscribe link must use HTTPS.');
 const unsubscribe=input.testPreview?'Unsubscribe is inactive in this test preview.':preference?'<a href="'+escapeHtml(preference)+'" style="color:'+footerColor+'">'+escapeHtml(input.preferenceLabel||'Unsubscribe')+'</a>':'';
 const websiteCandidate=footerSettings.website||profile.website_url||'';
 let website='';try{const parsed=new URL(websiteCandidate);if(parsed.protocol==='https:'&&!parsed.username&&!parsed.password)website=parsed.href;}catch{}
 const platformNames=['facebook','whatsapp','instagram','linkedin','x','youtube','tiktok'];
 const socialName:Record<string,string>={facebook:'Facebook',whatsapp:'WhatsApp',instagram:'Instagram',x:'X',linkedin:'LinkedIn',youtube:'YouTube',tiktok:'TikTok'};
 const profileSocial=Array.isArray(profile.social_platforms)?profile.social_platforms:platformNames;
 const socials=(footerSettings.social?.length?footerSettings.social:profileSocial.flatMap(platform=>{const url=input.socialLinks?.[platform]||'';try{const parsed=new URL(url);return parsed.protocol==='https:'&&!parsed.username&&!parsed.password?[{platform,url:parsed.href}]:[];}catch{return [];}})).map(item=>'<a href="'+escapeHtml(item.url)+'" style="display:inline-block;margin:4px 6px 4px 0;padding:7px 10px;border-radius:18px;background:#ffffff;border:1px solid #e2e8f0;color:'+footerColor+';text-decoration:none;font-weight:700;font-size:12px">'+escapeHtml(socialName[item.platform]||item.platform)+'</a>').join('');
 const safeEmail=typeof profile.contact_email==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.contact_email)?profile.contact_email:'';
 const contactEmail=safeEmail?'<br><a href="mailto:'+escapeHtml(safeEmail)+'" style="color:'+footerColor+'">'+escapeHtml(safeEmail)+'</a>':'';
 const disclaimer=profile.disclaimer?'<div style="padding-top:12px">'+escapeHtml(profile.disclaimer)+'</div>':'';
 const footer='<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:22px 24px;background:'+footerBg+';color:'+footerColor+';font:12px/1.7 Arial,sans-serif;text-align:'+footerAlign+'">'+(footerSettings.showCompany===false?'':'<strong>'+escapeHtml(footerCompany)+'</strong><br>')+address+contactEmail+(website?'<br><a href="'+escapeHtml(website)+'" style="color:'+footerColor+'">'+escapeHtml(website.replace('https://',''))+'</a>':'')+(socials?'<div style="padding-top:12px">'+socials+'</div>':'')+disclaimer+(unsubscribe?'<div style="padding-top:12px">'+unsubscribe+'</div>':'')+'</td></tr></table>';
 let html=applyMergeTags(rendered.html,{unsubscribe_url:input.unsubscribeUrl||'',view_in_browser_url:''},{fallback:''});
 html=html.replace(/<body([^>]*)>/i,'<body$1>'+header);
 html=html.replace(/<\/body>/i,footer+'</body>');
 return {subject,html};
}
