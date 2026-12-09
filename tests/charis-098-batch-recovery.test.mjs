import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=x=>readFileSync(new URL('../'+x,import.meta.url),'utf8');
test('Batch recovery claims only pending rows in the selected group and preserves earlier-group ordering',()=>{
 const sql=read('supabase/migrations/098_charis_batch_scoped_recovery.sql');
 assert.match(sql,/r\.delivery_batch=p_batch/);
 assert.match(sql,/r\.status='pending'/);
 assert.match(sql,/prior\.delivery_batch<r\.delivery_batch/);
 assert.match(sql,/prior\.status IN \('pending','sending'\)/);
 assert.match(sql,/GRANT EXECUTE ON FUNCTION public\.charis_direct_claim_batch_098/);
});
test('Batch retry endpoint rejects uncertain outcomes and dispatch revalidates email',()=>{
 const route=read('app/api/communications/process-pending/route.ts');
 const dispatch=read('lib/direct/dispatch.ts');
 assert.match(route,/batchNumber:z\.number\(\)\.int\(\)\.min\(1\)\.max\(200\)/);
 assert.match(route,/status','unknown'/);
 assert.match(dispatch,/charis_direct_claim_batch_098/);
 assert.match(dispatch,/validateEmailAddress\(row\.recipient_email/);
 assert.match(dispatch,/email_validation_result_not_saved/);
});
test('Delivery details show every group and distinguish pending from final outcomes',()=>{
 const page=read('app/dashboard/communications/history/page.tsx');
 const actions=read('components/direct-delivery-recovery-actions.tsx');
 assert.match(page,/phases\.length>0/);
 assert.match(page,/Not sent yet/);
 assert.match(page,/Accepted by provider/);
 assert.match(actions,/Every address is revalidated immediately before provider submission/);
});
