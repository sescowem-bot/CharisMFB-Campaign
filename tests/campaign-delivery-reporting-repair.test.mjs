import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=(path)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('SendByte provider is allowed in direct delivery event storage',()=>{
 const sql=read('supabase/migrations/092_charis_sendbyte_delivery_reporting_repair.sql');
 assert.match(sql,/CHECK \(provider IN \('sendbyte','resend','brevo'\)\)/);
});

test('campaign analytics combines legacy and direct campaign recipient records',()=>{
 const sql=read('supabase/migrations/092_charis_sendbyte_delivery_reporting_repair.sql');
 assert.match(sql,/campaign_analytics_legacy_092/);
 assert.match(sql,/charis_direct_messages/);
 assert.match(sql,/charis_direct_recipients/);
 assert.match(sql,/AS accepted/);
 assert.match(sql,/AS delivered/);
});

test('SendByte reconciliation uses the Full Access key and records into both delivery models',()=>{
 const route=read('app/api/communications/reconcile/route.ts');
 const recorder=read('lib/delivery/record-events.ts');
 assert.match(route,/api\.sendbyte\.africa\/v1\/emails/);
 assert.match(route,/process\.env\.SENDBYTE_API_KEY/);
 assert.doesNotMatch(route,/SENDBYTE_READ_API_KEY/);
 assert.match(route,/recordProviderEvent\('sendbyte'/);
 assert.match(recorder,/delivery_event/);
 assert.match(recorder,/charis_direct_event_093/);
 assert.match(route,/status',\['accepted','delivered','unknown'\]/);
 assert.match(route,/limit\(500\)/);
 assert.match(route,/moreMayRemain/);
});

test('SendByte reconciliation maps documented bounce and delivery lifecycle events',()=>{
 const route=read('app/api/communications/reconcile/route.ts');
 assert.match(route,/'email\.delivered':'delivered'/);
 assert.match(route,/'email\.clicked':'clicked'/);
 assert.match(route,/rawType==='email\.bounced'/);
 assert.match(route,/bounceType==='soft'\?'soft_bounce':'bounce'/);
 assert.match(route,/created_at/);
});

test('pending processing is separate from failed-recipient retry',()=>{
 const route=read('app/api/communications/process-pending/route.ts');
 assert.match(route,/charis_direct_can_manage_history/);
 assert.match(route,/sendDirectBatch\(6/);
 assert.doesNotMatch(route,/\.from\('charis_direct_recipients'\)\.update/);
});

test('campaign dashboard offers print-to-PDF and spreadsheet export',()=>{
 const view=read('components/campaign-report.tsx');
 const action=read('components/report-export-actions.tsx');
 const css=read('app/globals.css');
 assert.match(view,/ReportExportActions/);
 assert.match(view,/Export CSV/);
 assert.match(view,/Recipient journey/);
 assert.match(view,/Engagement signals/);
 assert.match(view,/Campaign performance/);
 assert.match(view,/MANAGEMENT COMMENTARY/);
 assert.match(view,/What the results mean/);
 assert.match(view,/Recommended review/);
 assert.match(view,/Individual campaign assessment/);
 assert.match(view,/click activity is not evidenced/);
 assert.match(view,/How to read these figures/);
 assert.match(view,/CONFIDENTIAL · INTERNAL MANAGEMENT USE/);
 assert.match(action,/window\.print\(\)/);
 assert.match(css,/@media print/);
 assert.match(css,/Charis management-grade campaign intelligence dashboard/);
 assert.match(css,/report-exception-grid/);
 assert.match(css,/@page\{size:A4 landscape/);
});

test('SendByte worker runs on schedule and relies on server-side send gates',()=>{
 const workflow=read('.github/workflows/charis-delivery-worker.yml');
 const route=read('app/api/worker/delivery/route.ts');
 assert.match(workflow,/cron: '\*\/5 \* \* \* \*'/);
 assert.match(workflow,/CHARIS_EMAIL_WORKER_ENABLED == 'true'/);
 assert.match(route,/sendDirectBatch\(6\)/);
});

test('recipient retry is explicit, permission checked and restricted to safe failures',()=>{
 const route=read('app/api/communications/retry-recipient/route.ts');
 const sql=read('supabase/migrations/093_charis_retry_and_email_validation.sql');
 const view=read('components/direct-recipient-outcomes.tsx');
 assert.match(route,/charis_direct_can_manage_history/);
 assert.match(route,/charis_direct_requeue_093/);
 assert.match(route,/recipient:input\.recipientIds\[0\]/);
 assert.match(sql,/r\.status='failed'/);
 assert.match(sql,/r\.error_code IN/);
 assert.match(sql,/provider_message_id IS NULL OR r\.error_code='soft_bounce'/);
 assert.match(sql,/previous_provider_message_id/);
 assert.match(read('supabase/migrations/095_charis_revalidate_before_dns_retry.sql'),/email_validation_status='valid'/);
 assert.match(view,/Retry all eligible/);
 assert.match(view,/RotateCcw/);
});

test('SendByte soft bounces remain distinct from hard bounces and are not auto-suppressed',()=>{
 const events=read('lib/delivery/events.ts');
 const sql=read('supabase/migrations/093_charis_retry_and_email_validation.sql');
 const recorder=read('lib/delivery/record-events.ts');
 assert.match(events,/bounce_type/);
 assert.match(events,/soft_bounce/);
 assert.match(events,/'email\.clicked':'clicked'/);
 assert.match(sql,/event_type IN \([^)]*soft_bounce/);
 assert.match(sql,/error_code='soft_bounce'/);
 assert.match(sql,/charis_direct_event_060\(p_provider,p_key,p_message,p_type,p_time\)/);
 assert.match(recorder,/event\.type==='soft_bounce'\?'delayed'/);
});

test('customer email validation checks syntax and DNS mail routing before dispatch',()=>{
 const validation=read('lib/email/address-check.ts');
 const importRoute=read('app/api/contacts/import/route.ts');
 const contactTable=read('components/customer-table.tsx');
 const dispatch=read('lib/direct/dispatch.ts');
 const migration=read('supabase/migrations/093_charis_retry_and_email_validation.sql');
 assert.match(validation,/resolveMx/);
 assert.match(validation,/resolve4/);
 assert.match(validation,/resolve6/);
 assert.match(importRoute,/validateEmailAddresses/);
 assert.match(contactTable,/validate-emails/);
 assert.match(dispatch,/validateEmailAddress/);
 assert.match(dispatch,/invalid_email_domain/);
 assert.match(migration,/email_validation_status/);
});

test('retry attempts use a fresh provider idempotency key without replaying accepted requests',()=>{
 const transport=read('lib/delivery/transport.ts');
 const dispatch=read('lib/direct/dispatch.ts');
 const migration=read('supabase/migrations/093_charis_retry_and_email_validation.sql');
 assert.match(transport,/idempotency_key:idempotencyKey/);
 assert.match(transport,/charis-campaign-\$\{input\.id\}-\$\{attempt\}/);
 assert.match(dispatch,/retry_attempts/);
 assert.match(migration,/retry_attempts<5/);
});

test('provider-suppressed recipients are added to the local block list',()=>{
 const transport=read('lib/delivery/transport.ts');
 const dispatch=read('lib/direct/dispatch.ts');
 assert.match(transport,/suppressed_recipient/);
 assert.match(dispatch,/provider_suppressed_recipient/);
 assert.match(dispatch,/email_suppressions/);
 assert.match(dispatch,/reason:'blocked'/);
});

test('pending queue processing requires explicit confirmation and stops on uncertain outcomes',()=>{
 const route=read('app/api/communications/process-pending/route.ts');
 const action=read('components/direct-delivery-recovery-actions.tsx');
 assert.match(route,/index<10/);
 assert.match(route,/sendDirectBatch\(6/);
 assert.match(route,/outcomes\.unknown/);
 assert.match(action,/window\.confirm/);
 assert.match(action,/Accepted, uncertain, failed and suppressed recipients will not be resent/);
});

test('campaign report presents successful non-bounced sends and reconciles all recipient outcomes',()=>{
 const view=read('components/campaign-report.tsx');
 assert.match(view,/Successful sends/);
 assert.match(view,/Confirmed delivered/);
 assert.match(view,/Bounced/);
 assert.match(view,/Not successfully sent/);
 assert.match(view,/provider-accepted emails with no bounce recorded/);
 assert.match(view,/otherSubmitted/);
 assert.doesNotMatch(view,/Submitted and accepted by provider/);
 assert.doesNotMatch(view,/Accepted · awaiting delivery outcome/);
 assert.match(view,/Confirmed delivered is included within successful sends/);
 assert.match(view,/Pre-send email verification/);
 assert.match(view,/working mail route using DNS mail records/);
 assert.match(read('app/globals.css'),/report-track i\\.failed/);
 assert.match(read('app/globals.css'),/report-track i\\.bounced/);
 assert.doesNotMatch(view,/remaining \\{number\\(notConfirmed\\)\\} submissions/);
});
