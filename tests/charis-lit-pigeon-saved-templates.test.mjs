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

test('Lit Pigeon supports editable notice boxes and visual box styling',()=>{
 const editor=read('components/lit-pigeon-editor.tsx');
 assert.match(editor,/function addNoticeBox\(\)/);
 assert.match(editor,/Add notice box/);
 assert.match(editor,/Text box appearance/);
 assert.match(editor,/Box background colour/);
 assert.match(editor,/Box border colour/);
 assert.match(editor,/Box corner radius/);
 assert.match(editor,/Box inner padding/);
});

test('template designer uses the workspace editor preference without a local selector or second focus mode',()=>{
 const studio=read('components/template-studio.tsx');
 assert.match(studio,/editorPreference='lit-pigeon'/);
 assert.match(studio,/const editorMode=editorPreference/);
 assert.doesNotMatch(studio,/Choose email design editor|changeEditorMode|charis-editor-focus|setFocusMode/);
});

test('campaign attachments survive editor changes in both Classic and Lit Pigeon modes',()=>{
 const compose=read('components/direct-compose.tsx');
 assert.match(compose,/current\?\.attachments\?\.length\?\{\.\.\.next,attachments:current\.attachments\}:next/);
 assert.match(compose,/setDesign\(current=>current\?\{\.\.\.current,pigeonDocument:next\}:current\)/);
});
