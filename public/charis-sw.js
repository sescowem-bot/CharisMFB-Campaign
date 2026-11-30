/* One-time retirement of the former offline fallback worker. No fetch handler. */
self.addEventListener('install',event=>{
 event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{
  const keys=await caches.keys();
  await Promise.all(keys.filter(key=>key.startsWith('charis-static-offline-')).map(key=>caches.delete(key)));
  await self.registration.unregister();
  await self.clients.claim();
 })());
});
