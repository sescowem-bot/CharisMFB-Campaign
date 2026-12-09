import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/migrations/20261209140500_charis_existing_contact_group_membership_fix_105.sql', import.meta.url), 'utf8');

test('re-importing an existing active contact adds it to the selected group', () => {
  assert.match(migration, /v_reason='existing_email' AND p_list IS NOT NULL/);
  assert.match(migration, /INSERT INTO public\.contact_list_members\(organization_id,list_id,contact_id\)/);
  assert.match(migration, /ON CONFLICT\(list_id,contact_id\) DO NOTHING/);
});

test('existing-contact membership repair never restores archived or suppressed contacts', () => {
  assert.match(migration, /c\.archived_at IS NULL/);
  assert.match(migration, /FROM public\.email_suppressions s/);
  assert.match(migration, /s\.email=v_email/);
});

test('migration fails safely if the expected import function block is not found', () => {
  assert.match(migration, /Could not locate existing-email detection; migration stopped safely/);
  assert.match(migration, /Could not locate duplicate-handling block; migration stopped safely/);
});
