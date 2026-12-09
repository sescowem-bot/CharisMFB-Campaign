import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=x=>readFileSync(new URL('../'+x,import.meta.url),'utf8');

test('Unknown provider outcomes do not pause the whole campaign queue',()=>{
 const sql=read('supabase/migrations/20261209170000_charis_delivery_queue_resume_107.sql');
 assert.ok(sql.includes("status IN ('pending','sending')"));
 assert.ok(sql.includes("status='sending'"));
 assert.ok(!sql.includes("SET status='paused'"));
 assert.ok(sql.includes('Unknown recipients remain isolated'));
});

test('Staff can resume pending batches from a paused campaign without replaying unknown rows',()=>{
 const route=read('app/api/communications/process-pending/route.ts');
 const dispatch=read('lib/direct/dispatch.ts');
 assert.ok(route.includes("['queued','sending','completed','paused']"));
 assert.ok(route.includes(".in('status',['completed','paused'])"));
 assert.ok(!route.includes("if(uncertainCount)"));
 assert.ok(route.includes(".eq('status','unknown')"));
 assert.ok(dispatch.includes('charis_direct_claim_batch_098'));
});

test('Supabase Cron securely invokes the delivery worker every minute',()=>{
 const cron=read('supabase/migrations/20261209180000_charis_supabase_delivery_worker_cron_108.sql');
 const worker=read('app/api/worker/delivery/route.ts');
 assert.ok(cron.includes("cron.schedule("));
 assert.ok(cron.includes("'charis_campaign_delivery_worker'"));
 assert.ok(cron.includes("'* * * * *'"));
 assert.ok(cron.includes('vault.decrypted_secrets'));
 assert.ok(cron.includes('charis_delivery_worker_secret'));
 assert.ok(worker.includes('sendDirectBatch(20)'));
});
