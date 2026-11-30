import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
const read=p=>readFileSync(resolve(process.cwd(),p),'utf8');

test('legacy offline service workers are removed on the next online visit',()=>{
 const cleanup=read('components/legacy-service-worker-cleanup.tsx');
 assert.match(cleanup,/getRegistrations\(\)/);
 assert.match(cleanup,/charis-sw\.js/);
 assert.match(cleanup,/unregister\(\)/);
 assert.match(cleanup,/charis-static-offline-/);
 assert.match(cleanup,/caches\.delete/);
 const layout=read('app/layout.tsx');
 assert.match(layout,/LegacyServiceWorkerCleanup/);
 assert.doesNotMatch(layout,/CharisPwaRegistration|manifest:/);
});

test('broken offline fallback and PWA install surfaces are removed',()=>{
 assert.equal(existsSync(resolve(process.cwd(),'public/charis-sw.js')),false);
 assert.equal(existsSync(resolve(process.cwd(),'public/charis-offline.html')),false);
 assert.equal(existsSync(resolve(process.cwd(),'app/manifest.ts')),false);
 assert.equal(existsSync(resolve(process.cwd(),'components/charis-pwa.tsx')),false);
 assert.equal(existsSync(resolve(process.cwd(),'app/dashboard/install/page.tsx')),false);
 const shell=read('components/workspace-shell.tsx');
 assert.doesNotMatch(shell,/dashboard\/install|charis-top-install|Install App/);
});
