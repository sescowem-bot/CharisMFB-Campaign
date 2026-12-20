import test from 'node:test';
import assert from 'node:assert/strict';
import {personalize,renderCampaign} from '../lib/campaigns/render.ts';
const design={version:'1',blocks:[{type:'heading',text:'Hello {{first_name}}'},{type:'paragraph',text:'Welcome to {{company_name}}. {{attributes.account_ref}}'},{type:'button',text:'Learn more',url:'https://charismfb.com/'}]};
test('personalization supports company and custom fields with missing-name fallback',()=>{
 assert.equal(personalize('Hello {{first_name}}, {{company_name}} {{attributes.account_ref}}',{attributes:{account_ref:'REF123'}},'Example'),'Hello Customer, Example •••• 123');
});
test('unsupported and malformed variables are rejected',()=>{
 for(const value of ['{{password}}','{{attributes.constructor}}','{{first_name','{{ first_name }} }}','{{attributes.__proto__}}'])assert.throws(()=>personalize(value,{},'Company'));
});
test('recipient text is escaped and never reinterpreted as a variable',()=>{
 const preview=renderCampaign({design,subject:'Welcome',company:'Company',address:'12 Main Street',contact:{first_name:'<img src=x onerror=alert(1)> {{email}}'}});
 assert.ok(preview.html.includes('&lt;img src=x'));assert.ok(preview.html.includes('{{email}}'));assert.ok(!preview.html.includes('<img'));
});
test('unsafe button URLs and empty designs cannot be rendered',()=>{
 for(const url of ['javascript:alert(1)','http://example.com','https://example.com','data:text/html,hello'])assert.throws(()=>renderCampaign({design:{version:'1',blocks:[{type:'button',text:'Click',url}]},subject:'Test',company:'Company',address:'Address'}));
 assert.throws(()=>renderCampaign({design:{version:'1',blocks:[]},subject:'Test',company:'Company',address:'Address'}));
});
test('email rendering includes fixed footer, HTTPS unsubscribe and a safe color',()=>{
 const preview=renderCampaign({design,subject:'Hi {{first_name}}',preheader:'A preview',company:'Company',address:'12 Main Street',color:'red; background:url(x)',contact:{first_name:'Alex'}});
 assert.equal(preview.subject,'Hi Alex');assert.ok(preview.html.includes('12 Main Street'));assert.ok(preview.html.includes('example.invalid/unsubscribe-preview'));assert.ok(preview.html.includes('background:#40239a'));assert.ok(preview.html.includes('A preview'));assert.ok(preview.html.includes('role="presentation"'));
});
test('rendered subjects reject line breaks introduced by personalization',()=>{
 assert.throws(()=>renderCampaign({design,subject:'Hello {{first_name}}',company:'Company',address:'Address',contact:{first_name:'Name\r\nBcc: other@example.com'}}),/line breaks/);
});

test('inline selected-word formatting is safely rendered and personalized',()=>{
 const rich={version:'1',blocks:[{type:'paragraph',text:'Hello Alex, your update is ready.',richText:[{text:'Hello '},{text:'Alex',bold:true,italic:true},{text:', your update is ready.'}]}]};
 const preview=renderCampaign({design:rich,subject:'Update',company:'Charis',address:'Address',contact:{}});
 assert.ok(preview.html.includes('<span style="font-weight:700;font-style:italic;">Alex</span>'));
 assert.ok(preview.html.includes('Hello '));
});

test('reusable footer profile renders safe bank contact details and chosen social links',()=>{
 const profile={company_name:'Charis MFB',address:'12 Bank Road',contact_email:'help@charismfb.com',website_url:'https://charismfb.com/',disclaimer:'Official customer communication',social_platforms:['facebook','whatsapp','instagram']};
 const rendered=renderCampaign({design,subject:'Service update',company:'Charis Microfinance Bank',address:'Main address',socialLinks:{facebook:'https://facebook.com/charis',whatsapp:'https://wa.me/2348000000000',instagram:'javascript:alert(1)'},footerProfile:profile,testPreview:true});
 assert.ok(rendered.html.includes('Charis MFB'));
 assert.ok(rendered.html.includes('12 Bank Road'));
 assert.ok(rendered.html.includes('help@charismfb.com'));
 assert.ok(rendered.html.includes('charismfb.com'));
 assert.ok(rendered.html.includes('Official customer communication'));
 assert.ok(rendered.html.includes('Facebook'));
 assert.ok(rendered.html.includes('WhatsApp'));
 assert.ok(!rendered.html.includes('javascript:alert'));
});

test('bold, italic, justification and paragraph spacing survive final email rendering',()=>{
 const rich={version:'1',blocks:[{type:'paragraph',text:'Important campaign message',format:{bold:true,italic:true,underline:true,align:'justify',marginTop:8,marginBottom:28,marginLeft:12,marginRight:16,lineHeight:1.9}}]};
 const preview=renderCampaign({design:rich,subject:'Formatting check',company:'Charis',address:'Address'});
 assert.match(preview.html,/font-weight:700/);
 assert.match(preview.html,/font-style:italic/);
 assert.match(preview.html,/text-decoration:underline/);
 assert.match(preview.html,/text-align:justify/);
 assert.match(preview.html,/margin:0 16px 28px 12px/);
 assert.match(preview.html,/line-height:1.9/);
});
