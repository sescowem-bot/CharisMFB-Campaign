import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import path from 'node:path';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const css=read('app/charis-claude-faithful.css');
const shell=read('components/workspace-shell.tsx');
const compose=read('components/direct-compose.tsx');
const studio=read('components/template-studio.tsx');

test('workspace Focus Mode overrides the desktop grid and keeps the content column fluid',()=>{
 assert.match(css,/body\.charis-premium\.charis-focus-mode \.app\s*\{[^}]*grid-template-columns:minmax\(0,1fr\)!important/s);
 assert.match(css,/body\.charis-premium\.charis-focus-mode \.sidebar\s*\{[^}]*display:none!important/s);
 assert.match(css,/body\.charis-premium\.charis-focus-mode \.main\s*\{[^}]*min-width:0/s);
 assert.match(css,/@media\(max-width:760px\)/);
 assert.match(css,/\.page\s*\{[^}]*box-sizing:border-box/s);
 assert.doesNotMatch(read('components/template-studio-premium.css'),/charis-editor-focus/);
});
test('all campaign and template pages use the single shared Focus Mode control',()=>{
 assert.match(shell,/<SidebarFocusToggle\/>/);
 assert.doesNotMatch(compose,/charis-editor-focus|setFocusMode/);
 assert.doesNotMatch(studio,/charis-editor-focus|setFocusMode/);
});

function pageFiles(directory){
 return readdirSync(directory,{withFileTypes:true}).flatMap(entry=>{
  const full=path.join(directory,entry.name);
  return entry.isDirectory()?pageFiles(full):entry.isFile()&&entry.name==='page.tsx'?[full]:[];
 });
}
test('every dashboard and admin page uses the shared workspace shell or redirects canonically',()=>{
 const areas=[
  {directory:'app/dashboard',minimum:30,allowRedirect:true},
  {directory:'app/admin',minimum:8,allowRedirect:false}
 ];
 for(const area of areas){
  const pages=pageFiles(new URL('../'+area.directory,import.meta.url).pathname);
  assert.ok(pages.length>=area.minimum,area.directory+' page inventory unexpectedly shrank');
  for(const file of pages){
   const source=readFileSync(file,'utf8');
   const canonicalRedirect=area.allowRedirect&&(source.includes("redirect('/dashboard/tasks")||source.includes("redirect(`/dashboard/tasks")||source.includes("redirect('/admin/providers'"));
   if(!canonicalRedirect)assert.match(source,/WorkspaceShell/,file+' must use the shared workspace shell');
  }
 }
});
