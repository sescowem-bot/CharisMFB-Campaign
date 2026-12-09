import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=x=>readFileSync(new URL('../'+x,import.meta.url),'utf8');

test('campaign reservation deduplicates addresses and skips unusable or suppressed email records',()=>{
 const sql=read('supabase/migrations/102_charis_recipient_dedup_bounce_suppression_and_group_delete.sql');
 assert.match(sql,/row_number\(\) OVER\(PARTITION BY address_key ORDER BY created_at,id\)/);
 assert.match(sql,/email_suppressions es/);
 assert.match(sql,/No eligible recipients remain/);
 assert.doesNotMatch(sql,/Recipients exceed limit, include duplicate addresses/);
 assert.match(sql,/v_requested>v_max/);
 assert.match(sql,/configured daily sending limit of % recipients/);
});

test('SendByte bounce events become permanent suppressions and are not retryable',()=>{
 const sql=read('supabase/migrations/102_charis_recipient_dedup_bounce_suppression_and_group_delete.sql');
 const events=read('lib/delivery/events.ts');
 assert.match(events,/'email\.bounced'/);
 assert.match(events,/'soft_bounce':'soft_bounce'/);
 assert.match(sql,/p_provider='sendbyte'/);
 assert.match(sql,/INSERT INTO public\.email_suppressions/);
 assert.match(sql,/status='bounced',error_code='bounce'/);
 assert.match(sql,/charis_direct_requeue_093/);
 assert.match(sql,/error_code='soft_bounce' AND r\.provider IS DISTINCT FROM 'sendbyte'/);
 assert.match(sql,/error_code<>'soft_bounce' OR r\.provider IS DISTINCT FROM 'sendbyte'/);
 assert.match(sql,/e\.provider='sendbyte' AND e\.event_type IN \('bounce','soft_bounce'\)/);
});

test('campaign recipient search and draft restore hide suppressed addresses',()=>{
 const search=read('app/api/direct/contacts/route.ts');
 const restore=read('app/api/direct/contacts/restore/route.ts');
 assert.match(search,/from\('email_suppressions'\)/);
 assert.match(search,/suppressed\.has/);
 assert.match(restore,/from\('email_suppressions'\)/);
 assert.match(restore,/suppressed\.has/);
});

test('saved groups can be deleted and individual members removed without deleting customer records',()=>{
 const sql=read('supabase/migrations/102_charis_recipient_dedup_bounce_suppression_and_group_delete.sql');
 const action=read('app/dashboard/contacts/actions.ts');
 const page=read('app/dashboard/lists/page.tsx');
 const detail=read('app/dashboard/lists/[id]/page.tsx');
 assert.match(sql,/charis_contact_list_delete_102/);
 assert.match(sql,/DELETE FROM public\.contact_list_members/);
 assert.match(action,/charis_contact_list_delete_102/);
 assert.match(page,/DeleteContactListButton/);
 assert.match(detail,/RemoveGroupMemberButton/);
});


test('saved-list sending uses explicit bank-wide communications scope without changing selected-contact access',()=>{
 const sql=read('supabase/migrations/103_charis_saved_list_communications_scope.sql');
 assert.equal(sql.split("AND (p_audience IN ('list','all') OR public.charis_can_view_customer(p_org,c.id))").length-1,2);
 assert.ok(sql.includes("IF p_audience IN ('all','list') AND NOT public.charis_is_bankwide(p_org)"));
 assert.ok(sql.includes("IF NOT public.charis_direct_can_send(p_org)"));
});

test('suppression register archives matching contacts and removes saved-group memberships without deleting suppression evidence',()=>{
 const sql=read('supabase/migrations/104_charis_suppression_contact_cleanup.sql');
 assert.match(sql,/AFTER INSERT OR UPDATE ON public\.email_suppressions/);
 assert.match(sql,/UPDATE public\.contacts c/);
 assert.match(sql,/archived_at=coalesce\(c\.archived_at,now\(\)\)/);
 assert.match(sql,/DELETE FROM public\.contact_list_members/);
 assert.match(sql,/lower\(btrim\(s\.email\)\)=lower\(btrim\(c\.email\)\)/);
 const page=read('app/dashboard/communications/suppressions/page.tsx');
 assert.match(page,/from\('email_suppressions'\)/);
 assert.match(page,/Suppression register/);
});
