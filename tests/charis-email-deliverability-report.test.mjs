import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=x=>readFileSync(new URL('../'+x,import.meta.url),'utf8');
test('Deliverability report is restricted to contact managers and reads the workspace suppression ledger',()=>{
 const page=read('app/dashboard/reports/deliverability/page.tsx');
 assert.match(page,/customers\.manage/);
 assert.match(page,/emailServiceDb\(\)/);
 assert.match(page,/email_suppressions/);
 assert.match(page,/email_validation_status','invalid'/);
 assert.match(page,/charis_direct_recipients/);
 assert.match(page,/organization_id',org/);
});
test('Deliverability report deduplicates by normalized email and distinguishes bounce from preparation failure',()=>{
 const page=read('app/dashboard/reports/deliverability/page.tsx');
 const component=read('components/email-deliverability-report.tsx');
 assert.match(page,/new Map<string,EmailDeliverabilityItem>/);
 assert.match(page,/toLowerCase\(\)/);
 assert.match(page,/preparation_failed/);
 assert.match(page,/SendByte reported a bounce/);
 assert.match(component,/One row per email address/);
 assert.match(component,/Preparation failures/);
 assert.match(component,/Export CSV/);
});
test('Email deliverability is discoverable only within contact management navigation',()=>{
 const shell=read('components/workspace-shell.tsx');
 assert.match(shell,/Email deliverability/);
 assert.match(shell,/customers\.manage/);
});
