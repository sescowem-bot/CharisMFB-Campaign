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

test('SendByte reconciliation checks provider message IDs and records signed provider events',()=>{
 const route=read('app/api/communications/reconcile/route.ts');
 assert.match(route,/api\.sendbyte\.africa\/v1\/emails/);
 assert.match(route,/charis_direct_event_060/);
 assert.match(route,/charis_direct_can_manage_history/);
 assert.match(route,/status',\['accepted','unknown'\]/);
});

test('pending processing never resets accepted or unknown provider outcomes',()=>{
 const route=read('app/api/communications/process-pending/route.ts');
 assert.match(route,/eq\('status','failed'\)/);
 assert.match(route,/is\('provider_message_id',null\)/);
 assert.match(route,/charis_direct_can_manage_history/);
 assert.match(route,/sendDirectBatch\(6/);
});

test('campaign dashboard offers print-to-PDF and spreadsheet export',()=>{
 const view=read('components/campaign-report.tsx');
 const action=read('components/report-export-actions.tsx');
 const css=read('app/globals.css');
 assert.match(view,/ReportExportActions/);
 assert.match(view,/Export CSV/);
 assert.match(action,/window\.print\(\)/);
 assert.match(css,/@media print/);
});

test('SendByte worker runs on schedule and relies on server-side send gates',()=>{
 const workflow=read('.github/workflows/charis-delivery-worker.yml');
 const route=read('app/api/worker/delivery/route.ts');
 assert.match(workflow,/cron: '\*\/5 \* \* \* \*'/);
 assert.doesNotMatch(workflow,/CHARIS_EMAIL_WORKER_ENABLED/);
 assert.match(route,/sendDirectBatch\(6\)/);
});
