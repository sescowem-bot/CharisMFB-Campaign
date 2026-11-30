'use client';

import {useEffect} from 'react';

/**
 * Updates the legacy Charis worker to a one-time neutralizer. The replacement
 * has no fetch handler, so it cannot intercept or replace application pages.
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
    await Promise.all(legacy.map(registration=>registration.update()));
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
