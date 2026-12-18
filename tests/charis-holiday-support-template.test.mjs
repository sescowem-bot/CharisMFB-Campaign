import test from 'node:test';
import assert from 'node:assert/strict';
import {charisTemplatePresets} from '../lib/campaign/template-presets.ts';
import {renderCampaign} from '../lib/campaigns/render.ts';

test('Holiday Service & Support Advisory is a reusable, responsive-safe Charis template',()=>{
 const preset=charisTemplatePresets.find(item=>item.id==='holiday-support-2026');
 assert.ok(preset,'holiday advisory preset is available');
 assert.equal(preset.name,'Holiday Service & Support Advisory 2026–2027');
 assert.equal(preset.subject,'Important Notice: Holiday Support Hours & End of Year Service Update');
 assert.equal(preset.category,'announcement');
 assert.ok(preset.design.blocks.length<=30);
 const html=renderCampaign({
  design:preset.design,subject:preset.subject,company:'Charis Microfinance Bank',
  address:'Charis Microfinance Bank',color:'#40239A',
  contact:{first_name:'Ada',last_name:'Customer',email:'ada@example.com'},
  testPreview:true
 }).html;
 for(const phrase of [
  'Hello Ada,','How to Reach Us','Banking &amp; Transaction Schedules',
  'Public Holidays &amp; Service Exceptions','Disputes &amp; Transaction Issues',
  'Weekend Enquiries','Etieno Udoh-Joseph','support@charismfb.com','+2349060003062'
 ]) assert.ok(html.includes(phrase),`rendered email includes ${phrase}`);
 assert.match(html,/HOLIDAY SERVICE ADVISORY/);
 assert.match(html,/width:100%/);
});

test('both holiday advisory designs render and keep bold headings and emphasis',()=>{
 for(const id of ['holiday-support-2026','holiday-support-editorial-2026']){
  const preset=charisTemplatePresets.find(item=>item.id===id);
  assert.ok(preset,`preset ${id} exists`);
  const html=renderCampaign({
   design:preset.design,subject:preset.subject,company:'Charis Microfinance Bank',
   address:'Charis Microfinance Bank',color:'#40239A',
   contact:{first_name:'Ada',last_name:'Customer',email:'ada@example.com'},testPreview:true
  }).html;
  assert.match(html,/font-weight:700/,`${id} preserves bold styling`);
  assert.ok(html.includes('Hello Ada,'),`${id} personalises greeting`);
 }
});
