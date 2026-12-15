'use strict';
async function monitorDevice(create=false){
  const db=await new Promise((resolve,reject)=>{
    const req=indexedDB.open('dm-device-v1',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('keys');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
  const candidate=create?await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256',length:256},false,['sign']):null;
  const seed=await new Promise((resolve,reject)=>{
    const tx=db.transaction('keys',create?'readwrite':'readonly');
    const store=tx.objectStore('keys');
    const req=store.get('owner');
    req.onsuccess=()=>{if(!req.result&&create)store.add(candidate,'owner')};
    tx.oncomplete=()=>resolve(req.result||candidate);
    tx.onabort=()=>reject(tx.error);
  });
  db.close();
  if(!seed)throw Error('device');
  const bytes=new Uint8Array(await crypto.subtle.sign('HMAC',seed,new TextEncoder().encode('deputy-monitor-v1')));
  const id=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).slice(0,12).map(v=>v.toString(16).padStart(2,'0')).join('');
  return {bytes,id};
}