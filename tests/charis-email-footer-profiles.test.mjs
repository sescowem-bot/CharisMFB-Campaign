import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {designSchema} from '../lib/campaign/design.ts';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('campaign schema persists the selected reusable footer profile ID',()=>{
 const id='123e4567-e89b-42d3-a456-426614174000';
 const design=designSchema.parse({version:'1',footerId:id,blocks:[{type:'paragraph',text:'Hello'}]});
 assert.equal(design.footerId,id);
});
test('campaign composer loads footer profiles and submits the selected profile',()=>{
 const page=read('app/dashboard/communications/new/page.tsx');
 const compose=read('components/direct-compose.tsx');
 assert.match(page,/from\('email_footers'\)/);
 assert.match(page,/footers=\{footerOptions\}/);
 assert.match(compose,/Saved footer profile/);
 assert.match(compose,/footerId:selectedFooterId/);
 assert.match(compose,/footer_id:current.footerId/);
 assert.match(compose,/setSelectedFooterId\(typeof saved.footer_id/);
});
test('delivery and both preview renderers use the selected reusable footer',()=>{
 const dispatch=read('lib/direct/dispatch.ts');
 const preview=read('lib/direct/preview.ts');
 const legacy=read('lib/campaigns/render.ts');
 const pigeon=read('lib/campaigns/render-pigeon.ts');
 assert.match(dispatch,/from\('email_footers'\)/);
 assert.match(dispatch,/requestedFooterId/);
 assert.match(dispatch,/footerProfile/);
 assert.match(preview,/footerProfile/);
 assert.match(legacy,/profile\.disclaimer/);
 assert.match(legacy,/profile\.contact_email/);
 assert.match(pigeon,/profile\.disclaimer/);
 assert.match(pigeon,/profile\.contact_email/);
});
test('footer editing supports create, edit and selected social channels',()=>{
 const page=read('app/dashboard/footers/page.tsx');
 const editor=read('components/company-footer-editor.tsx');
 const actions=read('app/dashboard/actions.ts');
 const draftRoute=read('app/api/direct/drafts/route.ts');
 const draftMigration=read('supabase/migrations/20261220214500_charis_shared_draft_footer_profile.sql');
 assert.match(page,/Edit footer/);
 assert.match(editor,/initial\?\.id/);
 assert.match(editor,/social_platforms/);
 assert.match(actions,/save_email_footer/);
 assert.match(actions,/Footer website must be a valid HTTPS URL/);
 assert.match(draftRoute,/charis_shared_campaign_draft_save_with_footer_116/);
 assert.match(draftMigration,/ADD COLUMN IF NOT EXISTS footer_id/);
 assert.match(draftMigration,/p_footer_id/);
});
test('editor choice is centrally managed and the campaign page stays uncluttered',()=>{
 const compose=read('components/direct-compose.tsx');
 const settings=read('components/direct-admin-forms.tsx');
 const editor=read('components/grapes-email-editor.tsx');
 assert.doesNotMatch(compose,/charis-editor-mode-picker|Choose campaign design editor|No code is required/);
 assert.match(settings,/Campaign design workspace/);
 assert.match(settings,/Lit Pigeon visual designer/);
 assert.match(settings,/Classic visual editor/);
 assert.match(editor,/aria-label="Bold"/);
 assert.match(editor,/aria-label="Italic"/);
 assert.match(editor,/aria-label="Text alignment"/);
 assert.match(editor,/Paragraph spacing/);
});

test('disabled preliminary validation and hidden provider choice leave no removed-feature notices',()=>{
 const compose=read('components/direct-compose.tsx');
 assert.match(compose,/emailPreflightRequired&&/);
 assert.doesNotMatch(compose,/Preliminary validation is optional|Email is sent through the bank/);
 assert.doesNotMatch(compose,/Choose email provider|Choose sending provider|Provider not configured/);
});
