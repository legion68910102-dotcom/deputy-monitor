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
async function openOwner(portable){
 if(window.top!==window.self)throw Error('device');
 const device=portable||await monitorDevice();
 const get=window.fetch.bind(window);
 const file='owner-vk-'+device.id+'.dat';
 let snapshot;
 async function readArchive(){
 let missing=0;
 for(const base of ['./','https://raw.githubusercontent.com/legion68910102-dotcom/deputy-monitor/main/']){
   try{
     stage='загрузка архива';
     const res=await get(base+file+'?v='+Math.floor(Date.now()/300000),{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(60000)});
     if(!res.ok){if(res.status===404)missing++;throw Error('HTTP '+res.status)}
     const next=await decryptSnapshot(device.bytes,await res.arrayBuffer());
     if(!next.profiles||!Array.isArray(next.posts)||!Number.isFinite(Date.parse(next.generated_at))||snapshot&&Date.parse(next.generated_at)<Date.parse(snapshot.generated_at))throw Error('archive');
     snapshot=next;
     return;
   }catch(e){
     if(stage!=='загрузка архива')throw e;
     const code=/^HTTP \d+$/.test(e.message)?e.message:e.name;
     if(base==='./')sourceError=code;
     else throw missing===2?Error('pending'):e;
   }
 }
 }
 await readArchive();
 stage='открытие интерфейса';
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
 const page=await get('./index.html?v=release1',{cache:'no-cache'});
 if(!page.ok)throw Error('html');
 const html=(await page.text()).replace('async function dmWriteSnapshot(data){','async function dmWriteSnapshot(data){return;').replace('async function dmReadSnapshot(){','async function dmReadSnapshot(){return null;').replaceAll('dm_vk_posts','dm_owner_volatile').replaceAll('sessionStorage.setItem("dm_owner_volatile",JSON.stringify(j.posts))','void 0').replaceAll('sessionStorage.setItem("dm_owner_volatile",JSON.stringify(data.posts))','void 0');
 document.open();
 let loaded=Date.now(),firstLoad=true;
 window.dmRefreshArchive=async manual=>{
   if(firstLoad){firstLoad=false;return}
   if(!manual&&Date.now()-loaded<60000)return;
   try{await readArchive();loaded=Date.now();window.dmArchiveFailed=false}
   catch{window.dmArchiveFailed=true}
 };
 window.fetch=async (arg,opts)=>{
   const u=new URL(arg.url||arg,location.href);
   const response=await get(arg,opts);
   if(!response.ok||u.origin!==location.origin||!/^\/deputy-monitor\/(vk-posts|monitor-status)\.json$/.test(u.pathname))return response;
   const data=mergeOwner(await response.json(),snapshot,u.pathname.endsWith('monitor-status.json'));
   response.json=async()=>data;return response;
 };
 const remap=()=>{
   for(const a of document.querySelectorAll('a[href]')){
     const url=new URL(a.href,location.href);
     if(!['vk.com','vk.ru'].includes(url.hostname))continue;
     const id=snapshot.aliases[url.pathname.slice(1)];
     if(Number.isSafeInteger(id))a.href='https://vk.ru/id'+id;
   }
 };
 document.write(html);
 document.close();
 import("./invites.js?v=1").then(m=>m.addInvites(device.bytes,()=>snapshot));
 remap();
 let scheduled=false;
 new MutationObserver(()=>{if(!scheduled){scheduled=true;requestAnimationFrame(()=>{scheduled=false;remap()})}}).observe(document.documentElement,{childList:true,subtree:true});
}

async function unlock(pass){
 stage='загрузка файла входа';
 const response=await fetch('./owner-access.json?t='+Date.now(),{cache:'no-store',credentials:'omit'});
 if(!response.ok)throw Error(response.status===404?'setup':'download');
 const envelope=await response.json();
 const decode=s=>Uint8Array.from(atob(s),v=>v.charCodeAt(0));
 stage='проверка пароля';
 const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(pass.trim().normalize('NFC')),'PBKDF2',false,['deriveKey']);
 const key=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:decode(envelope.salt),iterations:1000000},material,{name:'AES-GCM',length:256},false,['decrypt']);
 const bytes=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(envelope.iv)},key,decode(envelope.body)).catch(()=>{throw Error('password')}));
 const id=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).slice(0,12).map(v=>v.toString(16).padStart(2,'0')).join('');
 return {bytes,id};
}
if(typeof window!=='undefined'&&window.top===window.self){
 const form=document.querySelector('form'),info=document.querySelector('#info');
 function fail(e){
   form.hidden=false;
   form.querySelector('button').disabled=false;
   info.textContent=({device:'Введите пароль мониторинга. Код 01.',pending:'Архив для ключа этого браузера не найден. Введите пароль мониторинга. Код 02.',setup:'Пароль ещё не подключён. Выполните настройку в GitHub.',password:'Не удалось проверить пароль. Проверьте ввод.'})[e.message]||'Ошибка на этапе «'+stage+'» ('+e.name+'). Повторите попытку.';
 }
 form.onsubmit=async e=>{
   e.preventDefault();
   const field=form.elements.pass;
   form.querySelector('button').disabled=true;
   info.textContent='Открываем защищённый архив…';
   try{const device=await unlock(field.value);field.value='';await openOwner(device)}catch(err){fail(err)}
 };
 if(location.pathname.endsWith('/access.html')){form.hidden=false;info.textContent='Введите личный пароль мониторинга.'}
 else openOwner().catch(fail);
}
