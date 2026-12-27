'use strict';
let stage='ключ браузера', sourceError='';
async function decryptSnapshot(bytes,data){
 stage='расшифровка';
 const key=await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['decrypt']);
 const c=new Uint8Array(data),body=new Uint8Array(c.length-12);
 body.set(c.subarray(28));body.set(c.subarray(12,28),c.length-28);
 const compressed=await crypto.subtle.decrypt({name:'AES-GCM',iv:c.subarray(0,12)},key,body);
 stage='декодирование';
 const raw=new Uint8Array(compressed),zipped=new Uint8Array(Math.floor(raw.length/4)*3-(raw.at(-1)===61?1:0)-(raw.at(-2)===61?1:0));
 const decoder=new TextDecoder();
 for(let i=0,k=0;i<raw.length;i+=65536){
   const part=atob(decoder.decode(raw.subarray(i,i+65536)));
   for(let j=0;j<part.length;j++)zipped[k++]=part.charCodeAt(j);
 }
 stage='распаковка';
 return new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
}
function mergeOwner(data,snapshot,isStatus){
 if(isStatus){data.profiles={...snapshot.profiles};data.roster_size=Object.keys(data.profiles).length;}
 else{
   const keys=new Set(snapshot.posts.map(p=>p.profile+'|'+p.url));
   data.posts=snapshot.posts.concat(data.posts.filter(p=>!keys.has(p.profile+'|'+p.url))).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
 }
 const rows=Object.values(snapshot.profiles);
 const success=rows.filter(p=>p.status==='success').length;
 data.generated_at=data.vk_api_last_checked_at=snapshot.generated_at;
 data.vk_api_last_run={roster_size:rows.length,selected_profiles:rows.length,attempted_profiles:rows.length,successful_profiles:success,failed_profiles:rows.length-success,unattempted_profiles:0,stopped_reason:null,dry_run:false};
 return data;
}
async function openOwner(confirmed){
 if(window.top!==window.self)throw Error('device');
 const device=confirmed||await pairedMonitor()||await monitorDevice();
 const get=window.fetch.bind(window);
 const file=device.direct?'monitor-report.dat':'owner-vk-'+device.id+'.dat';
 let snapshot;
 async function readArchive(){
 let missing=0;
 for(const base of ['./','https://raw.githubusercontent.com/legion68910102-dotcom/deputy-monitor/main/']){
   try{
     stage='загрузка архива';
     const res=await get(base+file+'?rev=16&v='+Math.floor(Date.now()/300000),{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(60000)});
     if(!res.ok){if(res.status===404)missing++;throw Error('HTTP '+res.status)}
     const next=device.direct?await readDirect(device.direct,await res.arrayBuffer()):await decryptSnapshot(device.bytes,await res.arrayBuffer());
     if(!next.profiles||!Array.isArray(next.posts)||!Number.isFinite(Date.parse(next.generated_at))||snapshot&&Date.parse(next.generated_at)<Date.parse(snapshot.generated_at))throw Error('archive');
     snapshot=next;
     return;
   }catch(e){
     if(stage!=='загрузка архива')throw e;
     const code=/^HTTP \d+$/.test(e.message)?e.message:e.name;
     if(base==='./')sourceError=code;
     else throw missing>=1?Error('pending'):e;
   }
 }
 }
 const background=device.direct&&location.hash!=='#review';
 const ready=background?readArchive().catch(()=>{window.dmArchiveFailed=true}):null;
 if(!background)await readArchive();
 if(!background)stage='открытие интерфейса';
 if(location.hash==='#review'){
   const roster=await (await get('./deputies.json')).json();
   const el=document.getElementById('info');
   el.textContent='Последняя проверка '+new Date(snapshot.generated_at).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК. Возможные совпадения требуют проверки.';
   for(const p of roster.deputies){
     const result=snapshot.profiles[p.handle];
     if(result?.status==='success')continue;
     const row=document.createElement('p');
     row.textContent=p.name+' · '+p.district+' — '+(result?.reason||'нет данных');
     for(const id of snapshot.leads?.[p.handle]||[]){
       if(!Number.isSafeInteger(id))continue;
       const link=document.createElement('a');
       link.href='https://vk.ru/id'+id;link.textContent='Проверить возможное совпадение в ВК';link.rel='noreferrer';link.target='_blank';row.append(link);
     }
     el.append(row);
   }
   return;
 }
 const page=await get('./index.html?v=release1',{cache:'no-cache',signal:AbortSignal.timeout(20000)});
 if(!page.ok)throw Error('html');
 const html=(await page.text()).replace('</head>','<style>#vk-sync-banner[data-state="loading"]{display:none!important}</style></head>').replace('monitor-live.js?v=1','monitor-live.js?v=14').replace('async function dmWriteSnapshot(data){','async function dmWriteSnapshot(data){return;').replace('async function dmReadSnapshot(){','async function dmReadSnapshot(){return null;').replaceAll('dm_vk_posts','dm_owner_volatile').replaceAll('sessionStorage.setItem("dm_owner_volatile",JSON.stringify(j.posts))','void 0').replaceAll('sessionStorage.setItem("dm_owner_volatile",JSON.stringify(data.posts))','void 0');
 document.open();
 let loaded=Date.now(),firstLoad=true;
 window.dmRefreshArchive=async manual=>{
   if(firstLoad){firstLoad=false;return}
   await ready;
   if(!manual&&Date.now()-loaded<60000)return;
   try{await readArchive();if(device.direct)mountInvites();loaded=Date.now();window.dmArchiveFailed=false}
   catch{window.dmArchiveFailed=true}
 };
 window.fetch=async (arg,opts)=>{
   const u=new URL(arg.url||arg,location.href);
   const response=await get(arg,opts);
   if(!response.ok||u.origin!==location.origin||!/^\/deputy-monitor\/(vk-posts|monitor-status)\.json$/.test(u.pathname))return response;
   await ready;
   if(!snapshot)throw Error("Архив не загружен. Повторите обновление.");
   const data=mergeOwner(await response.json(),snapshot,u.pathname.endsWith('monitor-status.json'));
   response.json=async()=>data;return response;
 };
 const remap=()=>{
   for(const a of document.querySelectorAll('a[href]')){
     const url=new URL(a.href,location.href);
     if(!['vk.com','vk.ru'].includes(url.hostname))continue;
     const id=snapshot?.aliases?.[url.pathname.slice(1)];
     if(Number.isSafeInteger(id))a.href='https://vk.ru/id'+id;
   }
 };
 document.write(device.direct?html.replace('<link rel="manifest" href="./monitor.webmanifest">',''):html);
 document.close();
 const mountInvites=()=>{
  if(device.direct&&!/^[a-f0-9]{64}$/.test(snapshot?.inviteAuth||''))return;
  import("./invites.js?v=2").then(m=>m.addInvites(device.bytes,()=>snapshot,device.direct?snapshot.inviteAuth:null));
 };
 if(ready)ready.then(mountInvites);else mountInvites();
 if(ready)ready.then(remap);else remap();
 let scheduled=false;
 new MutationObserver(()=>{if(!scheduled){scheduled=true;requestAnimationFrame(()=>{scheduled=false;remap()})}}).observe(document.documentElement,{childList:true,subtree:true});
}


async function readDirect(d,buffer){
 const bytes=new Uint8Array(buffer);
 const b64=a=>btoa(String.fromCharCode(...a)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
 const options={name:'ECDH',namedCurve:'P-256'};
 const local=typeof d==='string'?await crypto.subtle.importKey('jwk',{kty:'EC',crv:'P-256',x:b64(bytes.slice(1,33)),y:b64(bytes.slice(33,65)),d},options,false,['deriveBits']):d;
 const peer=await crypto.subtle.importKey('raw',bytes.slice(65,130),options,false,[]);
 const shared=await crypto.subtle.deriveBits({name:'ECDH',public:peer},local,256);
 const result=await decryptSnapshot(new Uint8Array(await crypto.subtle.digest('SHA-256',shared)),buffer.slice(130));
 if(typeof d==='string'&&standalone()&&result.profiles)await installedKey(local).catch(()=>{});
 return result;
}
function standalone(){return navigator.standalone===true||matchMedia('(display-mode: standalone)').matches}
async function installedKey(key){
 return new Promise((ok,no)=>{
  const req=indexedDB.open('dm-home-v1',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('local');
  req.onerror=req.onblocked=()=>no(Error('storage'));
  req.onsuccess=()=>{
   const db=req.result,tx=db.transaction('local',key?'readwrite':'readonly'),store=tx.objectStore('local');
   const op=key?store.put(key,'report'):store.get('report');
   tx.oncomplete=()=>ok(op.result);tx.onabort=()=>no(Error('storage'));db.close()
  }
 })
}
function restoreHome(){
 const info=document.getElementById('info');
 info.textContent='Старый ярлык сохранил неполный адрес. Вставьте личную ссылку на мониторинг один раз.';
 const input=document.createElement('input');
 input.type='password';input.autocomplete='off';input.placeholder='Вставьте личную ссылку';
 input.oninput=()=>{
  const value=input.value.trim();
  try{
   const url=new URL(value);
   if(url.origin===location.origin&&url.pathname.endsWith('/deputy-monitor/access.html')&&/^#personal=[A-Za-z0-9_-]{43}$/.test(url.hash)){
    input.value='';location.replace('./access.html?v=14'+url.hash);return;
   }
  }catch{}
  info.textContent='Скопируйте личную ссылку целиком, включая часть после #.'
 };
 info.after(input)
}
if(typeof window!=='undefined'&&window.top===window.self){
 (async()=>{const direct=location.hash.match(/^#personal=([\w-]{43})$/)?.[1]||(standalone()?await installedKey().catch(()=>null):null);
 openOwner(direct?{direct}:null).catch(async e=>{
  if(direct){
   document.getElementById('info').textContent='Личный отчёт недоступен. Этап — '+stage+'. Проверьте, что ссылка открыта полностью.';
   return;
  }
  if(e.message==='device'||e.message==='pending'||stage==='ключ браузера'){
   if(standalone())restoreHome();else await offerPair();
   return;
  }
  const info=document.getElementById('info');
  if(info)info.textContent='Не удалось открыть архив. Этап — '+stage+'. Обновите страницу.';
 });
})();
}