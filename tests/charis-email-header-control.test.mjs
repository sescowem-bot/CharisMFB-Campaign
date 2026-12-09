import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderCampaign} from '../lib/campaigns/render.ts';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('bank email heading is optional and disabled by default',()=>{
 const sql=read('supabase/migrations/20261209153000_charis_shared_campaign_drafts_106.sql');
 const render=read('lib/campaigns/render.ts');
 assert.match(sql,/email_header_enabled boolean NOT NULL DEFAULT false/);
 assert.match(render,/showCompanyHeader\?:boolean/);
 assert.match(render,/input\.showCompanyHeader===true/);
 const design={version:'1',blocks:[{type:'paragraph',text:'A clear bank update.'}]};
 const hidden=renderCampaign({design,subject:'Update',company:'Charis Microfinance Bank',address:'Lagos'});
 const shown=renderCampaign({design,subject:'Update',company:'Charis Microfinance Bank',address:'Lagos',showCompanyHeader:true});
 assert.doesNotMatch(hidden.html,/font-weight:bold[^>]*>Charis Microfinance Bank/);
 assert.match(shown.html,/font-weight:bold[^>]*>Charis Microfinance Bank/);
});

test('staff can edit the display name and enable or disable the heading in Brand Settings',()=>{
 const editor=read('components/company-brand-editor.tsx');
 const action=read('app/dashboard/actions.ts');
 const page=read('app/dashboard/communications/new/page.tsx');
 const dispatch=read('lib/direct/dispatch.ts');
 assert.match(editor,/name="display_name"/);
 assert.match(editor,/name="email_header_enabled"/);
 assert.match(action,/charis_save_email_header_setting/);
 assert.match(page,/email_header_enabled/);
 assert.match(dispatch,/showCompanyHeader:brand\.email_header_enabled===true/);
 assert.doesNotMatch(dispatch,/<h2 style="color:#41259a;margin-top:0">Charis Microfinance Bank<\/h2>/);
});
