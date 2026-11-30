import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('account aliases cannot be imported or exposed as campaign merge fields',()=>{
  const fields=read('lib/campaign/customer-fields.ts');
  const mapping=read('lib/contacts/import-mapping.mjs');
  const action=read('app/dashboard/contacts/actions.ts');
  const route=read('app/api/contacts/import/route.ts');
  assert.match(fields,/key==='account_type'/);
  assert.doesNotMatch(fields,/Account number \(full\)/);
  assert.match(mapping,/normalized\.startsWith\('account'\).*normalized!=='account_type'/);
  assert.match(action,/key\.startsWith\('account'\).*key!=='account_type'/);
  assert.match(route,/key==='account_type'/);
});

test('database migration masks old account references and protects contact saves and imports',()=>{
  const migration=read('supabase/migrations/096_charis_sensitive_account_data_campaign_guard.sql');
  assert.match(migration,/UPDATE public\.contacts/);
  assert.match(migration,/right\(regexp_replace/);
  assert.match(migration,/charis_save_contact_with_details/);
  assert.match(migration,/charis_import_consented_batch/);
  assert.match(migration,/item\.key LIKE 'account%'/);
  assert.match(migration,/a\.key LIKE 'account%'/);
  assert.match(migration,/account_type/);
  assert.match(migration,/Could not safely strengthen/);
});
