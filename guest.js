const endpoint='https://uao-guest-24.floot.app/_api/pass';
const hex=b=>Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join('');
const random=()=>crypto.getRandomValues(new Uint8Array(32));
const digest=b=>crypto.subtle.digest('SHA-256',b);
const utf=s=>new TextEncoder().encode(s);
async function request(data){
 const r=await fetch(endpoint,{method:'POST',body:JSON.stringify(data),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(16000)});
 if(!r.ok)throw Error(String(r.status));
 return r.json();
}
const fmt=t=>new Date(t).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'})+' МСК';
const q=s=>document.querySelector(s),button=q('#activate'),app=q('#app'),frame=q('iframe');
const token=location.hash.slice(1);
let timer,interval,active=false,busy=false,closed=false;
function stop(msg){
 closed=true;active=false;clearInterval(interval);clearTimeout(timer);
 frame.remove();app.remove();q('main').hidden=false;button.hidden=true;q('#note').textContent=msg;
}
if(!/^[a-f0-9]{64}$/.test(token)||window.top!==window.self)stop('Откройте полную ссылку из приглашения.');
function guestDocument(html,snap){
 const success=snap.rows.filter(x=>x[1]).length,total=snap.rows.length;
 const status={generated_at:snap.at,vk_api_last_checked_at:snap.at,roster_size:total,
 profiles:Object.fromEntries(snap.rows.map(([h,ok,n])=>[h,{status:ok?'success':'checked_unavailable',checked_at:snap.at,posts_count:n,reason:ok?'Публикаций в архиве на момент приглашения: '+n:'При сборе профиль был недоступен'}])),
 vk_api_last_run:{roster_size:total,successful_profiles:success,selected_profiles:total,attempted_profiles:total,failed_profiles:total-success,unattempted_profiles:0,stopped_reason:null,dry_run:false}};
 const safe=JSON.stringify(status).replaceAll('<','\\u003c');
 const source='<script>window.guestReport=JSON.parse('+JSON.stringify(safe)+');</script>';
 const doc=html.replace(/<script src="\.\/monitor-live\.js[^"]*"><\/script>/,()=>source)
 .replace('async function dmFetchPublishedJSON(filename){','async function dmFetchPublishedJSON(filename){if(filename==="monitor-status.json")return window.guestReport;')
 .replaceAll('summarize(monitor,posts)','summarize(monitor,null)').replaceAll('summarize(monitor,dmLastPostsSnapshot)','summarize(monitor,null)')
 .replace('async function dmReadSnapshot(){','async function dmReadSnapshot(){return null;')
 .replace('async function dmWriteSnapshot(data){','async function dmWriteSnapshot(data){return;')
 .replace('const monitoredProfiles=()=>{','const monitoredProfiles=()=>{return new Set(Object.keys(window.guestReport.profiles).filter(h=>window.guestReport.profiles[h].status==="success"));')
 .replaceAll('sessionStorage.setItem("dm_vk_monitoring",','void (')
 .replace('Проверяем данные ВК…','Сводка приглашения · '+success+' из '+total+' депутатов')
 .replace('window.dmLive?.(monitor,error);',`const pill=document.querySelector('.hero .pill');if(pill){
 pill.dataset.health=error?'error':window.guestReport.vk_api_last_run.failed_profiles?'warning':'ok';
 pill.querySelector('.dot').style.background=error?'#ff8080':pill.dataset.health==='ok'?'#61e1a3':'#ffce70';}`)
 .replace('const title=info?.headline||"VK: сведения о сборе недоступны";','const title="ВК · сводка на момент приглашения";')
 .replace('const message=info?.message||"Состояние серверного сбора не подтверждено.";','const message="Проверка "+info.dateLabel+". Прочитано "+info.successful+" из "+info.total+" профилей. В гостевой ленте и отчётах только открытые публикации.";')
 .replace(' В базе: ',' В открытом архиве: ')
 .replace('Повторная загрузка страницы проверяет опубликованный снимок, но сама не вызывает VK API.','Обновление ленты не меняет сводку приглашения.')
 .replace('Данные получены','Профиль прочитан при сборе')
 .replace('За последнюю попытку сбора','На момент приглашения');
 if(!doc.includes(source)||!doc.includes('return window.guestReport;')||!doc.includes('Сводка приглашения · '))throw Error('template');
 return doc;
}
async function start(){
 if(busy||closed)return;
 busy=true;button.disabled=true;
 try{
 const key=Uint8Array.from(token.match(/../g),n=>parseInt(n,16)),id=hex(await digest(key));
 const name='dm-guest-'+id;
 let device=localStorage.getItem(name);
 if(!device){device=hex(random());localStorage.setItem(name,device)}
 const before=performance.now();
 const data=await request({action:'open',id,device});
 if(closed)return;
 const left=Date.parse(data.until)-Date.parse(data.stamp)-(performance.now()-before);
 if(!(left>0&&left<=86400000))throw Error('403');
 clearTimeout(timer);timer=setTimeout(()=>stop('24 часа истекли. Запросите новое приглашение.'),left);
 if(active){app.style.visibility='visible';return}
 const bytes=Uint8Array.from(atob(data.payload),c=>c.charCodeAt(0));
 const k=await crypto.subtle.importKey('raw',key,'AES-GCM',false,['decrypt']);
 const snap=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12)},k,bytes.slice(12))));
 const [page,roster]=await Promise.all([fetch('./index.html',{cache:'no-cache'}),fetch('./deputies.json').then(r=>r.json())]);
 if(!page.ok)throw Error('load');
 const html=await page.text();
 if(closed)return;
 const names=new Map(roster.deputies.map(p=>[p.handle,p.name]));
 q('summary').textContent='Гость до '+fmt(data.until)+' · Сводка '+snap.rows.filter(r=>r[1]).length+' из '+snap.rows.length;
 q('#stats').textContent='Проверка ВК на '+fmt(snap.at)+'. Ниже в приложении доступны только открытые публикации.';
 for(const [h,ok,n] of snap.rows){
 const row=document.createElement('p');row.textContent=(names.get(h)||h)+' · '+(ok?'в архиве '+n:'нет доступа');q('#stats').append(row)
 }
 frame.srcdoc=guestDocument(html,snap).replace('</head>','<base href="'+new URL('./',location.href).href+'"><style>#sources,.district-assign,.district-manage,.photo-edit,.bio-edit,#archive-export-csv,#report-filtered-download,#ranking-print,.hero a[href*=access],a[download],a[href*="github.com"],.activity-excel-fold{display:none!important}</style></head>').replaceAll('target="_blank"','target="_blank" rel="noopener noreferrer"');
 q('main').hidden=true;app.hidden=false;active=true;interval=setInterval(start,30000);
 }catch(e){stop(e.message==='403'?'Приглашение истекло, отозвано или уже открыто в другом браузере.':'Не удалось проверить доступ. Проверьте сеть и обновите страницу в этом браузере.')}
 finally{busy=false}
}
button.onclick=start;
document.addEventListener('visibilitychange',()=>{if(active){if(document.hidden)app.style.visibility='hidden';else start()}});
window.addEventListener('pagehide',()=>{app.style.visibility='hidden'});
window.addEventListener('pageshow',e=>{if(e.persisted&&active)start()});