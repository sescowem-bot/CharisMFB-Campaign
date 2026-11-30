'use client';

import {useEffect} from 'react';

/**
 * Removes the legacy Charis offline service worker from browsers that used
 * an earlier release. The workspace is online-only and must never substitute
 * an offline page for a normal application response.
 */
export function LegacyServiceWorkerCleanup(){
 useEffect(()=>{
  if(!('serviceWorker' in navigator))return;
  void (async()=>{
   try{
    const registrations=await navigator.serviceWorker.getRegistrations();
    const legacy=registrations.filter(registration=>
     [registration.active,registration.waiting,registration.installing]
      .some(worker=>worker?.scriptURL&&new URL(worker.scriptURL).pathname==='/charis-sw.js')
    );
    await Promise.all(legacy.map(registration=>registration.unregister()));
    if('caches' in window){
     const keys=await caches.keys();
     await Promise.all(keys.filter(key=>key.startsWith('charis-static-offline-')).map(key=>caches.delete(key)));
    }
   }catch{
    // Cleanup is best-effort and must never block the authenticated workspace.
   }
  })();
 },[]);
 return null;
}
