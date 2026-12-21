import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=(path)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const migration=read('supabase/migrations/20261221054320_charis_permanent_contact_profile_removal_112.sql');
const contactsPage=read('app/dashboard/contacts/page.tsx');
const actions=read('app/dashboard/contacts/actions.ts');
const rowActions=read('components/contact-row-actions.tsx');
const historyPage=read('app/dashboard/communications/history/page.tsx');
const deliveryView=read('lib/direct/delivery-view.ts');

test('permanent contact removal redacts the profile but preserves historical identity',()=>{
 assert.match(migration,/ADD COLUMN IF NOT EXISTS deleted_at/);
 assert.match(migration,/SET deleted_at=now\(\)/);
 assert.match(migration,/first_name=''/);
 assert.match(migration,/email=NULL/);
 assert.match(migration,/attributes='\{\}'::jsonb/);
 assert.doesNotMatch(migration,/DELETE FROM public\.contacts/i);
 assert.match(migration,/campaign_delivery_history_retained/);
 assert.match(migration,/consent_history_retained/);
 assert.match(migration,/suppression_records_retained/);
});

test('deletion protects bank records and keeps campaign, consent and suppression references',()=>{
 for(const table of ['charis_credit_auto_candidates_056','charis_credit_email_dispatches','charis_credit_followups','charis_credit_reminder_items','charis_loans','charis_service_notices'])assert.match(migration,new RegExp(table));
 assert.match(migration,/UPDATE public\.charis_email_preference_tokens/);
 assert.match(migration,/DELETE FROM public\.contact_list_members/);
 assert.match(migration,/DELETE FROM public\.charis_customer_locations/);
 assert.match(migration,/charis_guard_deleted_contact_profile_112/);
});

test('permanently removed profiles cannot reappear in active or archived contacts',()=>{
 assert.match(contactsPage,/is\('deleted_at',null\)/);
 assert.match(actions,/Customer profile permanently removed/);
 assert.match(rowActions,/Campaign, delivery, consent, audit and suppression history will be retained/);
});

test('campaign history separates sent from delivered and reports unique opens and clicks',()=>{
 assert.match(deliveryView,/accepted:'Sent'/);
 assert.match(historyPage,/unique_openers/);
 assert.match(historyPage,/unique_clickers/);
 assert.match(historyPage,/Sent · Accepted by provider/);
});
