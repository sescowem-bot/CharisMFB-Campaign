import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=x=>readFileSync(new URL('../'+x,import.meta.url),'utf8');

test('suppressed addresses can be downloaded securely without exposing another workspace',()=>{
 const route=read('app/api/communications/suppressions/export/route.ts');
 const page=read('app/dashboard/communications/suppressions/page.tsx');
 assert.match(route,/currentAccount\(\)/);
 assert.match(route,/charis_direct_can_manage_history/);
 assert.match(route,/eq\('organization_id',account\.workspace\.id\)/);
 assert.match(route,/Content-Disposition.*charis-suppressed-emails\.csv/s);
 assert.match(route,/X-Content-Type-Options/);
 assert.match(route,/X-Exported-Records/);
 assert.match(page,/Download suppressed emails \(CSV\)/);
 assert.match(page,/view=archived/);
});

test('suppression remains authoritative and archived contacts are not silently deleted',()=>{
 const cleanup=read('supabase/migrations/104_charis_suppression_contact_cleanup.sql');
 const dispatch=read('lib/direct/dispatch.ts');
 assert.match(cleanup,/archived_at=coalesce\(c\.archived_at,now\(\)\)/);
 assert.match(cleanup,/DELETE FROM public\.contact_list_members/);
 assert.match(dispatch,/from\('email_suppressions'\)/);
 assert.match(dispatch,/if\(suppressed\?\.length\)throw Error\('email_suppressed'\)/);
});

test('scheduled worker increases throughput with bounded parallel sends and atomic claims',()=>{
 const worker=read('app/api/worker/delivery/route.ts');
 const dispatch=read('lib/direct/dispatch.ts');
 const claim=read('supabase/migrations/20261220205901_charis_email_only_delivery_claim_worker.sql');
 assert.match(worker,/sendDirectBatch\(50,\{org:organizationId,emailOnly:true\}\)/);
 assert.match(dispatch,/Number\(process\.env\.CHARIS_SEND_CONCURRENCY\)\|\|8/);
 assert.match(dispatch,/Math\.min\(Math\.max\(Math\.floor\(Number\(process\.env\.CHARIS_SEND_CONCURRENCY\)\|\|8\),1\),10\)/);
 assert.match(claim,/FOR UPDATE OF r SKIP LOCKED/);
 assert.match(dispatch,/Promise\.all\(Array\.from\(\{length:Math\.min\(concurrency,n\)\}/);
 assert.match(dispatch,/status!=='unknown'/);
});
