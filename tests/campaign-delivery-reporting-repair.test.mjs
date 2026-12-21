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

test('management report is concise, bank-branded and exports a real PDF',()=>{
 const view=read('components/campaign-report.tsx');
 const action=read('components/report-export-actions.tsx');
 const page=read('app/dashboard/reports/page.tsx');
 const pdfRoute=read('app/api/reports/campaigns/pdf/route.ts');
 const pdf=read('lib/analytics/report-pdf.ts');
 const css=read('app/globals.css');
 assert.ok(view.includes('/charis-official-logo.png'));
 assert.ok(view.includes('Sent successfully'));
 assert.ok(view.includes('Total link clicks'));
 assert.ok(view.includes('Failed and bounced emails'));
 assert.ok(view.includes('No specific cause was recorded for this preparation failure'));
 assert.doesNotMatch(view,/Audience query|campaign runs|MANAGEMENT COMMENTARY|Individual campaign assessment|provider name/i);
 assert.ok(!action.includes('window.print'));
 assert.ok(action.includes('Download PDF'));
 assert.ok(action.includes('href'));
 assert.ok(page.includes('charis_campaign_report_detail_096'));
 assert.ok(pdfRoute.includes('application/pdf'));
 assert.ok(pdfRoute.includes('charis-official-logo.png'));
 assert.ok(pdf.includes('buildCampaignReportPdf'));
 assert.ok(pdf.includes('CHARIS MICROFINANCE BANK LTD'));
 assert.ok(pdf.includes('No specific cause was recorded for this preparation failure'));
 assert.ok(css.includes('Concise Charis management report'));
 assert.ok(css.includes('report-brand-lockup img'));
});
test('report detail migration counts click events separately from unique clickers',()=>{
 const sql=read('supabase/migrations/096_charis_professional_campaign_reporting.sql');
 assert.ok(sql.includes("count(*) FILTER (WHERE event_type='clicked')"));
 assert.ok(sql.includes("count(DISTINCT recipient_key) FILTER (WHERE event_type='clicked')"));
 assert.ok(sql.includes('failure_reasons'));
 assert.ok(sql.includes('is_organization_member'));
 assert.doesNotMatch(sql,/DELETE FROM|TRUNCATE|DROP TABLE/i);
});
test('SendByte click variants are accepted by webhooks and reconciliation',()=>{
 const events=read('lib/delivery/events.ts');
 const reconcile=read('app/api/communications/reconcile/route.ts');
 assert.ok(events.includes("'email.click':'clicked'"));
 assert.ok(events.includes("'email.link.clicked':'clicked'"));
 assert.ok(reconcile.includes("'email.click':'clicked'"));
 assert.ok(reconcile.includes("'click':'clicked'"));
});
test('report activity sync retrieves SendByte timelines in controlled batches',()=>{
 const route=read('app/api/reports/campaigns/sync/route.ts');
 const action=read('components/report-export-actions.tsx');
 const view=read('components/campaign-report.tsx');
 assert.ok(route.includes('api.sendbyte.africa/v1/emails/'));
 assert.ok(route.includes('recordProviderEvent'));
 assert.ok(route.includes('email.clicked'));
 assert.ok(route.includes('range(input.offset,input.offset+39)'));
 assert.ok(route.includes('sameOrigin'));
 assert.ok(action.includes('Sync activity'));
 assert.ok(view.includes('ReportSyncAction'));
});
test('Supabase Cron drives the SendByte worker with server-side send gates',()=>{
 const cron=read('supabase/migrations/20261209180000_charis_supabase_delivery_worker_cron_108.sql');
 const route=read('app/api/worker/delivery/route.ts');
 assert.ok(cron.includes("'* * * * *'"));
 assert.ok(cron.includes('vault.decrypted_secrets'));
 assert.ok(cron.includes('net.http_post'));
 assert.match(route,/sendDirectBatch\(50,\{org:organizationId,emailOnly:true\}\)/);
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
 assert.match(dispatch,/routeFailureReason='sender_identity_unavailable'/);
 assert.match(dispatch,/sending_domain_dns_check_failed/);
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

test('campaign report uses clear send, delivery, failure and engagement labels',()=>{
 const view=read('components/campaign-report.tsx');
 const pdf=read('lib/analytics/report-pdf.ts');
 assert.match(view,/Sent successfully/);
 assert.match(view,/Delivered/);
 assert.match(view,/Failed/);
 assert.match(view,/Bounced/);
 assert.match(view,/Total link clicks/);
 assert.match(view,/unique clickers/);
 assert.doesNotMatch(view,/Audience query|Individual campaign assessment|MANAGEMENT COMMENTARY|provider name/i);
 assert.match(pdf,/SENT SUCCESSFULLY/);
 assert.match(pdf,/LINK CLICKS/);
});
test('report detail migration deduplicates the legacy and direct event ledgers',()=>{
 const sql=read('supabase/migrations/097_charis_campaign_reporting_dedup.sql');
 assert.match(sql,/DISTINCT ON\(provider,event_key\)/);
 assert.match(sql,/failure_key/);
 assert.match(sql,/No reason recorded/);
 assert.doesNotMatch(sql,/DELETE FROM|TRUNCATE|DROP TABLE/i);
});


test('pre-send validation checks the selected audience and excludes addresses that do not pass',()=>{
 const helper=read('lib/direct/recipient-validation.ts');
 const route=read('app/api/direct/validate-recipients/route.ts');
 const action=read('app/dashboard/communications/actions.ts');
 const composer=read('components/direct-compose.tsx');
 assert.match(helper,/validateEmailAddresses/);
 assert.match(helper,/email_suppressions/);
 assert.match(helper,/status:'duplicate'/);
 assert.match(helper,/status:'suppressed'/);
 assert.match(route,/charis_direct_can_send/);
 assert.match(action,/email_preflight_confirmed/);
 assert.match(action,/finalAudience='selected'/);
 assert.match(action,/finalRecipients=validation.validIds/);
 assert.match(composer,/Pre-send email validation/);
 assert.match(composer,/Validate recipient emails/);
 assert.match(composer,/Only addresses that pass validation will be included/);
 assert.match(composer,/email_preflight_confirmed/);
});

test('delivery exception reasons are explained in staff-friendly language',()=>{
 const view=read('components/direct-recipient-outcomes.tsx');
 assert.match(view,/email address or domain failed validation/i);
 assert.match(view,/The domain mail check was inconclusive/);
 assert.match(view,/customer or campaign record could not be found/i);
 assert.match(view,/email service response was unclear/i);
});
