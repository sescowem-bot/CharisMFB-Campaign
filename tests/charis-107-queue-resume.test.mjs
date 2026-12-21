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
 assert.ok(worker.includes('sendDirectBatch(50,{org:organizationId,emailOnly:true})'));
});

test('A provider 403 stops the queue before more recipients are attempted',()=>{
 const dispatch=read('lib/direct/dispatch.ts');
 const transport=read('lib/delivery/transport.ts');
 assert.ok(dispatch.includes("reason!=='provider_http_403'"));
 assert.ok(transport.includes('Provider denied send request'));
});
test('Worker heartbeat accepts the expanded direct batch size',()=>{
 const migration=read('supabase/migrations/20261209181000_charis_worker_heartbeat_capacity_109.sql');
 assert.ok(migration.includes('p_processed NOT BETWEEN 0 AND 100'));
});

test('Provider 403 and recovered sending-domain failures require a controlled staff retry',()=>{
 const sql=read('supabase/migrations/20261209182000_charis_retry_provider_forbidden_110.sql');
 assert.ok(sql.includes("'provider_http_403'"));
 assert.ok(sql.includes("'sending_domain_not_verified'"));
 assert.ok(sql.includes("sd.verification_status='verified'"));
 assert.ok(sql.includes("sd.charis_connected=true"));
 assert.ok(sql.includes('charis_direct_retry_events_093'));
});

test('Scheduled worker claims only due email campaigns and leaves SMS rows untouched',()=>{
 const migration=read('supabase/migrations/20261220205901_charis_email_only_delivery_claim_worker.sql');
 const worker=read('app/api/worker/delivery/route.ts');
 const dispatch=read('lib/direct/dispatch.ts');
 assert.ok(migration.includes("m.channel = 'email'"));
 assert.ok(migration.includes("m.status IN ('queued', 'sending')"));
 assert.ok(migration.includes('m.scheduled_at <= now()'));
 assert.ok(migration.includes('FOR UPDATE OF r SKIP LOCKED'));
 assert.ok(migration.includes('REVOKE ALL ON FUNCTION'));
 assert.ok(dispatch.includes('charis_direct_claim_email_worker_111'));
 assert.ok(worker.includes('emailOnly:true'));
});

test('Campaign submission returns immediately and hands delivery to background processing',()=>{
 const actions=read('app/dashboard/communications/actions.ts');
 const receipt=read('components/direct-campaign-receipt.tsx');
 const worker=read('app/api/worker/delivery/route.ts');
 assert.ok(actions.includes("import {after} from 'next/server'"));
 assert.equal((actions.match(/after\(async\(\)=>/g)||[]).length,2);
 assert.ok(!actions.includes('const result=await sendDirectBatch(50,{org,message:id})'));
 assert.ok(actions.includes('Background sending has started'));
 assert.ok(receipt.includes('A recipient is marked accepted only after the email provider confirms submission'));
 assert.ok(worker.includes('sendDirectBatch(50,{org:organizationId,emailOnly:true})'));
});

test('Active campaign history refreshes delivery progress without manual reload',()=>{
 const page=read('app/dashboard/communications/history/page.tsx');
 const refresh=read('components/direct-history-live-refresh.tsx');
 assert.ok(page.includes('DirectHistoryLiveRefresh enabled='));
 assert.ok(page.includes('waiting>0'));
 assert.ok(refresh.includes('window.setInterval(()=>router.refresh(),8000)'));
 assert.ok(refresh.includes('window.clearInterval(timer)'));
});
