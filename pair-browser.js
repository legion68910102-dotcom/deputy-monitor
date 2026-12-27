'use strict';
async function pairingRecord(create=false){
 const db=await new Promise((ok,no)=>{
  const req=indexedDB.open('dm-pair-v1',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('devices');
  req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error);
 });
 try{
 const candidate=create?await crypto.subtle.generateKey({name:'RSA-OAEP',modulusLength:3072,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},false,['encrypt','decrypt']):null;
 const pair=await new Promise((ok,no)=>{
  const tx=db.transaction('devices',create?'readwrite':'readonly'),store=tx.objectStore('devices'),req=store.get('current');
  req.onsuccess=()=>{if(!req.result&&candidate)store.add(candidate,'current')};
  tx.oncomplete=()=>ok(req.result||candidate);tx.onabort=()=>no(tx.error)
 });
 if(!pair)return null;
 const der=new Uint8Array(await crypto.subtle.exportKey('spki',pair.publicKey));
 const code=btoa(String.fromCharCode(...der)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
 return {pair,code,id:await pairingId(der)};
 }finally{db.close()}
}
async function pairingId(bytes){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).slice(0,12).map(v=>v.toString(16).padStart(2,'0')).join('');
}
async function pairedMonitor(){
 const record=await pairingRecord();
 if(!record)return null;
 for(const base of ['./','https://raw.githubusercontent.com/legion68910102-dotcom/deputy-monitor/main/']){
  try{
   const r=await fetch(base+'paired/'+record.id+'.json?t='+Date.now(),{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(10000)});
   if(!r.ok)continue;
   const encrypted=Uint8Array.from(atob((await r.json()).wrapped),c=>c.charCodeAt(0));
   const bytes=new Uint8Array(await crypto.subtle.decrypt({name:'RSA-OAEP'},record.pair.privateKey,encrypted));
   if(bytes.length===32)return {bytes,id:await pairingId(bytes)};
  }catch{}
 }
 return null;
}
async function offerPair(){
 const byId=id=>document.getElementById(id),info=byId('info');
 info.textContent='Для полной версии подключите этот браузер один раз. После этого вход будет автоматическим.';
 byId('pair').hidden=false;
 byId('prepare').onclick=async()=>{
  byId('prepare').disabled=true;
  try{
   const r=await pairingRecord(true);
   byId('code').value=r.code;byId('steps').hidden=false;byId('prepare').hidden=true;
   byId('copy').onclick=async()=>{
    try{await navigator.clipboard.writeText(r.code);byId('copy').textContent='Код скопирован'}catch{byId('code').select()}
   };
   byId('check').onclick=async()=>{
    byId('check').disabled=true;
    if(await pairedMonitor())location.reload();
    else{byId('check').disabled=false;info.textContent='Подтверждение пока не получено. Дождитесь завершения запуска в GitHub и повторите проверку.'}
   };
  }catch{info.textContent='Не удалось сохранить ключ. Откройте ссылку в обычной вкладке Safari.';byId('prepare').disabled=false}
 }
}