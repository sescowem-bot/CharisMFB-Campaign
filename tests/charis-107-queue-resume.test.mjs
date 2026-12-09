import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=x=>readFileSync(new URL('../'+x,import.meta.url),'utf8');

test('Unknown provider outcomes do not pause the whole campaign queue',()=>{
 const sql=read('supabase/migrations/20261209170000_charis_delivery_queue_resume_107.sql');
 assert.match(sql,/status IN \\('pending','sending'\\)/);
 assert.match(sql,/status='sending'/);
 assert.doesNotMatch(sql,/SET status='paused'/);
 assert.match(sql,/Unknown recipients remain isolated/);
});

test('Staff can resume pending batches from a paused campaign without replaying unknown rows',()=>{
 const route=read('app/api/communications/process-pending/route.ts');
 const dispatch=read('lib/direct/dispatch.ts');
 assert.match(route,/\\['queued','sending','completed','paused'\\]/);
 assert.match(route,/\\.in\\('status',\\['completed','paused'\\]\\)/);
 assert.doesNotMatch(route,/if\\(uncertainCount\\)/);
 assert.match(route,/eq\\('status','unknown'\\)/);
 assert.match(dispatch,/charis_direct_claim_batch_098/);
});

test('Scheduled worker is enabled and drains a useful number of queued recipients per run',()=>{
 const workflow=read('.github/workflows/charis-delivery-worker.yml');
 const worker=read('app/api/worker/delivery/route.ts');
 assert.doesNotMatch(workflow,/CHARIS_EMAIL_WORKER_ENABLED/);
 assert.match(workflow,/cron: '\\*\\/5 \\* \\* \\* \\*'/);
 assert.match(worker,/sendDirectBatch\\(20\\)/);
});
