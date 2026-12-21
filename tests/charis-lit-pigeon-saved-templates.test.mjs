import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=(path)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const studio=read('components/template-studio.tsx');
const gallery=read('components/template-gallery.tsx');
const createPage=read('app/dashboard/templates/new/page.tsx');
const editPage=read('app/dashboard/templates/[id]/edit/page.tsx');

test('Lit Pigeon opens the saved Pigeon document instead of rebuilding the legacy layout',()=>{
 assert.match(studio,/design\.pigeonDocument&&typeof design\.pigeonDocument==='object'/);
 assert.match(studio,/setPigeonInitialDoc\(nextDocument\)/);
});

test('saved templates are available as starting designs in create and edit flows',()=>{
 assert.match(studio,/savedTemplates\.map/);
 assert.match(studio,/source==='saved'/);
 assert.match(studio,/Choose a saved template or starter design/);
 assert.match(createPage,/savedTemplates=\{savedTemplates\}/);
 assert.match(editPage,/savedTemplates=\{savedTemplates\}/);
});

test('template library opens on saved templates when saved designs exist',()=>{
 assert.match(gallery,/saved\.length\?'saved':'starters'/);
});
