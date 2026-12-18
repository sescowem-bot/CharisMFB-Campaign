import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('campaign drafts are stored in a shared organisation table with authenticated permission checks',()=>{
 const sql=read('supabase/migrations/20261209153000_charis_shared_campaign_drafts_106.sql');
 const api=read('app/api/direct/drafts/route.ts');
 assert.match(sql,/CREATE TABLE IF NOT EXISTS public\.charis_shared_campaign_drafts/);
 assert.match(sql,/ENABLE ROW LEVEL SECURITY/);
 assert.match(sql,/REVOKE ALL ON public\.charis_shared_campaign_drafts FROM PUBLIC, anon, authenticated/);
 assert.match(sql,/public\.charis_direct_can_send\(p_org\)/);
 assert.match(sql,/charis_shared_campaign_draft_list/);
 assert.match(sql,/charis_shared_campaign_draft_get/);
 assert.match(api,/currentAccount\(\)/);
 assert.match(api,/canSendDirect\(account\.workspace\.id\)/);
 assert.match(api,/Cache-Control/);
 assert.doesNotMatch(sql,/recipient_email|recipient_phone/);
});

test('composer saves shared drafts on a ten-minute interval and resumes stable draft IDs',()=>{
 const composer=read('components/direct-compose.tsx');
 const draftsPage=read('app/dashboard/communications/drafts/page.tsx');
 const entry=read('app/dashboard/communications/new/page.tsx');
 assert.match(composer,/fetch\('\/api\/direct\/drafts'/);
 assert.match(composer,/saveSharedDraft/);
 assert.match(composer,/600000/);
 assert.match(composer,/sharedDraftIdRef/);
 assert.match(composer,/loadSharedDraft/);
 assert.match(composer,/setStep\(Number\(saved\.step\)\|\|0\)/);
 assert.match(composer,/Automatic saving every 10 minutes/);
 assert.doesNotMatch(composer,/Open saved message/);
 assert.match(draftsPage,/SharedCampaignDrafts/);
 assert.match(entry,/Start a New Campaign/);
 assert.match(entry,/Continue an Existing Draft/);
});

test('saving a draft never invokes campaign delivery or sets send confirmation',()=>{
 const composer=read('components/direct-compose.tsx');
 const api=read('app/api/direct/drafts/route.ts');
 assert.match(composer,/Save Draft/);
 assert.match(composer,/saveSharedDraft\(true\)/);
 assert.doesNotMatch(api,/sendDirectBatch|commit_send|confirmed/);
});
