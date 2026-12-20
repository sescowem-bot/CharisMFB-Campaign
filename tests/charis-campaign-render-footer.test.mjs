import test from 'node:test';
import assert from 'node:assert/strict';
import {renderCampaign} from '../lib/campaigns/render.ts';
import {designSchema} from '../lib/campaign/design.ts';

const design={version:'1',blocks:[{type:'paragraph',text:'Campaign message'}]};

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

test('selected reusable footer identifier is accepted by campaign design schema',()=>{
 const id='123e4567-e89b-42d3-a456-426614174000';
 const parsed=designSchema.parse({version:'1',footerId:id,blocks:[{type:'paragraph',text:'Hello'}]});
 assert.equal(parsed.footerId,id);
});
