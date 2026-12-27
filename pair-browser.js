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
const approvals={"01e68850fd2f0609fa883374":"jc2c7lR2x9RB2GNOY1Ob6mxlQBpMy0Q+GcT+Wrz7XEjaavvp+Of5x6l+aAdPFvV5NsG2sOo3kYOY2UwPYXLPUD04slX31EpR2a/2teCpODf5blrDbCFYdgGh3vm1FmvGQ08EpSjnnEggm7G5D3n/V3Ydp7xNrOp+sE48tpxcSRGUqRKdtgsWXVP78eb8KmS31X9xXlFG3Zs4CjGBRbhAoaniE/yiKqjoosjVBx5rtcR28sgEgmTA1trm2Vp57dG+EKuIs9zCusXZlE1BQl2Y/rGcjaIj6cZfeI/oEQxg3vrOQtJ24qoQDElcT3ZyUsQyfgbGxdc5bPC1gLSB5ZAKqeyQ1AtudzTzAd1sMuND1hgU5oP3p5MVyTXqAOeCHiYRIoU3JNXBa0TeZY0bX1puYEiHP/MqNFNr9t3JMw+Tm4TQOmYTQtySJOVGJM7/jVrVpSAh3HFYZwoDaDmiMNLQzGdUPA+PeqpYow6reU+h5WVOZwQG7UdUasfRSVcqaAAl","de995c9d15feea6f155ec24b":"PF93zS8v4aEOelXvb6XUF0MDIUVmSBACYt/EJ2m8VodM+HbyqJu5UcRDCdqS48qMBdE41C0TaF3fJ3zO1qPtFjEUj1m1BLNEZlxkudWAMR5cqyiCkofek/eyb76HJfl69LLMpIHqDV7psQyUTP89dISPtdGN+Sxj/tKv+S7/I7x9SQMy7B4n1PRwjrRnLuZMws0Y3HZCxx/mrR34STj2nngJfwyg1jm3jawvURDAOIEPqk513wiKMCEWaKBlsZ+tXQK5GuMotPhdSh7+YP54PdxZTZARNm+9hN48hb4rcEohP+SwHPsYJ9tsZckwGaf4bO4AVQl+7iHk1E4GUnc9XnwFHVYPbDmEk6Cw+I/HvAhHhBrI9tqH8H+vUyYSyCon4SuKM+SHPDefn/GwSiWItJ0QUykb4zZF5Fmf7rnRCZFKREmMykKdeFSaMpsMFubvDUPO5rLOoqHltqktjP0aZ0h1JBD2mtBYLrdSRv+JzHXkUlwih5cNF0iUoBFWYcTv"};
async function openReceipt(record,wrapped){
 const encrypted=Uint8Array.from(atob(wrapped),c=>c.charCodeAt(0));
 const bytes=new Uint8Array(await crypto.subtle.decrypt({name:'RSA-OAEP'},record.pair.privateKey,encrypted));
 if(bytes.length!==32)throw Error('invalid');
 return {bytes,id:await pairingId(bytes)};
}
async function pairedMonitor(strict=false){
 let missing=0,invalid=false;
 const record=await pairingRecord();
 if(!record)return null;
 if(approvals[record.id]){
  try{return await openReceipt(record,approvals[record.id])}catch{invalid=true}
 }
 for(const base of ['./','https://raw.githubusercontent.com/legion68910102-dotcom/deputy-monitor/main/']){
  try{
   const r=await fetch(base+'paired/'+record.id+'.json?t='+Date.now(),{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(10000)});
   if(r.status===404)missing++;
   if(!r.ok)continue;
   const receipt=await r.json();
   invalid=true;return await openReceipt(record,receipt.wrapped);
  }catch{}
 }
 if(strict)throw Error(invalid?'invalid':missing===2?'missing':'network');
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
    const btn=byId('check'),out=byId('feedback');
    btn.disabled=true;btn.textContent='Проверяем подключение…';
    out.textContent='Запрашиваем подтверждение браузера…';
    let timer;
    try{
     const device=await Promise.race([pairedMonitor(true),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('network')),24000)})]);
     if(!device)throw Error('absent');
     btn.textContent='Открываем мониторинг…';
     out.textContent='Браузер подтверждён. Загружаем архив…';
     await openOwner(device);
    }catch(e){
     out.textContent=({invalid:'Браузер не смог прочитать подтверждение.',missing:'Подтверждение не найдено. Код этого браузера — '+r.id.slice(0,8)+'. Подтверждён — '+Object.keys(approvals).map(id=>id.slice(0,8)).join(', ')+'.',network:'Нет ответа от сервера. Повторите проверку.',absent:'Ключ не найден. Вернитесь в браузер, где копировали код.',pending:'Подключение подтверждено, но архив пока недоступен.'})[e.message]||'Ошибка на этапе «'+stage+'». Повторите проверку.';
     out.scrollIntoView({block:'nearest'});
    }finally{clearTimeout(timer);btn.disabled=false;btn.textContent='Проверить подключение'}
   };
   document.addEventListener('visibilitychange',()=>{
    if(!document.hidden&&byId('check')&&!byId('check').disabled)byId('check').click();
   });
   byId('check').scrollIntoView({block:'nearest'});
  }catch{info.textContent='Не удалось сохранить ключ. Откройте ссылку в обычной вкладке браузера.';byId('prepare').disabled=false}
 }
 const saved=await pairingRecord().catch(()=>null);
 if(saved&&!approvals[saved.id]){
  info.textContent='Подтверждение '+Object.keys(approvals).map(id=>id.slice(0,8)).join(', ')+' выдано другому ключу. Код этого браузера — '+saved.id.slice(0,8)+'.';
  byId('prepare').textContent='Подключить другой браузер';
  return;
 }
 if(saved){
  byId('prepare').click();
  info.textContent='Код браузера сохранён. Если запуск GitHub завершился, нажмите «Проверить подключение».';
 }
}