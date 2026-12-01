import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=x=>readFileSync(new URL('../'+x,import.meta.url),'utf8');

test('Completed campaigns can only be reopened for eligible, definitive failures',()=>{
 const sql=read('supabase/migrations/099_charis_retry_completed_campaigns.sql');
 const route=read('app/api/communications/retry-recipient/route.ts');
 assert.match(sql,/v_status NOT IN \('queued','sending','completed'\)/);
 assert.match(sql,/v_status='completed' AND EXISTS/);
 assert.match(sql,/r\.status IN \('sending','unknown'\)/);
 assert.match(sql,/IF NOT v_has_eligible THEN RETURN 0/);
 assert.match(sql,/SET status='queued'/);
 assert.match(sql,/r\.retry_attempts<5/);
 assert.match(sql,/email_validation_status='valid'/);
 assert.match(sql,/GRANT EXECUTE ON FUNCTION public\.charis_direct_requeue_093/);
 assert.match(route,/\['sending','queued','completed'\]/);
});

test('Retry rules never replay accepted, uncertain, hard-bounced or suppressed addresses',()=>{
 const sql=read('supabase/migrations/099_charis_retry_completed_campaigns.sql');
 assert.match(sql,/r\.status='failed'/);
 assert.match(sql,/r\.error_code IN/);
 assert.match(sql,/r\.provider_message_id IS NULL OR r\.error_code='soft_bounce'/);
 assert.doesNotMatch(sql,/status='accepted'.*SET status='pending'/s);
});
