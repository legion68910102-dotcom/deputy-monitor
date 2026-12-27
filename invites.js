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
export function addInvites(bytes,read,inviteAuth){
 const hero=document.querySelector('.hero');
 if(!hero||document.querySelector('#dmShare'))return;
 const issue=document.createElement('button');issue.id='dmShare';issue.type='button';
 issue.textContent='Поделиться на 24 часа';issue.style.cssText='display:block;background:#345ec9;color:white;font:600 14px system-ui;border:0;border-radius:12px;padding:12px 16px;margin-top:12px;cursor:pointer';hero.append(issue);
 const box=document.createElement('dialog');
 box.style.cssText='max-width:min(420px,90vw);width:100%;border:0;border-radius:20px;padding:22px;box-sizing:border-box;color:#19294a;font:15px/1.45 system-ui;';
 box.innerHTML='<style>#dmPass::backdrop{background:#101b337d}#dmPass button{padding:10px 12px;border:0;border-radius:10px;font:600 14px system-ui;color:#194da4;background:#ecf2ff;cursor:pointer}#dmPass p{color:#40516d;margin:12px 0}#dmPass input{width:100%;box-sizing:border-box;font-size:16px;margin:10px 0;padding:8px}#dmPass summary{cursor:pointer}</style><button style="float:right" data-close>Закрыть</button><strong style="font-size:19px">Гостевой доступ</strong><p>Открытые публикации и сводка на момент приглашения. Активировать ссылку можно в течение суток. После входа — 24 часа просмотра в одном браузере.</p><button data-new style="background:#275bc9;color:white">Создать приглашение</button><div hidden data-link><input readonly aria-label="Гостевая ссылка"><button data-copy>Скопировать</button> <button data-send>Отправить</button></div><p role="status"></p><details open><summary>Действующие приглашения</summary><div data-list style="max-height:28vh;overflow:auto"></div></details>';
 box.id='dmPass';document.body.append(box);
 const q=s=>box.querySelector(s),msg=q('[role=status]'),field=q('input'),panel=q('[data-link]');
 const auth=inviteAuth||digest(new Uint8Array([...utf('dm-guest-issuer-v1'),...bytes])).then(hex);
 const send=async data=>request({...data,auth:await auth});
 const warn=()=>msg.textContent='Не удалось связаться с сервером приглашений. Повторите попытку.';
 async function list(){
 const rows=await send({action:'list'}),root=q('[data-list]');root.textContent=rows.length?'':'Нет активных ссылок';
 for(const item of rows){
 const row=document.createElement('p'),btn=document.createElement('button');
 row.textContent='№ '+item.id.slice(0,6)+' · '+(item.until?'Доступ до '+fmt(item.until):'Вход до '+fmt(Date.parse(item.issued)+86400000))+' ';
 btn.textContent='Отозвать';btn.style.color='#a51e37';
 btn.onclick=async()=>{try{await send({action:'revoke',id:item.id});if(panel.dataset.id===item.id){panel.hidden=true;field.value=''}msg.textContent='Доступ отозван.';await list()}catch{warn()}};
 row.append(btn);root.append(row);
 }}
 issue.onclick=()=>{box.showModal();list().catch(warn)};
 q('[data-close]').onclick=()=>box.close();
 box.onclose=()=>{field.value='';panel.hidden=true;msg.textContent=''};
 q('[data-new]').onclick=async e=>{
 const btn=e.currentTarget;btn.disabled=true;msg.textContent='Создаём приглашение…';panel.hidden=true;
 try{
 const key=random(),iv=crypto.getRandomValues(new Uint8Array(12)),id=hex(await digest(key));
 const snap=read(),data={at:snap.generated_at,rows:Object.entries(snap.profiles).map(([h,v])=>[h,v.status==='success',v.posts_count||0])};
 const k=await crypto.subtle.importKey('raw',key,'AES-GCM',false,['encrypt']);
 const body=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},k,utf(JSON.stringify(data))));
 const payload=btoa(String.fromCharCode(...iv,...body));
 await send({action:'issue',id,payload});
 field.value=new URL('./guest.html#'+hex(key),location.href).href;
 panel.hidden=false;panel.dataset.id=id;msg.textContent='Приглашение № '+id.slice(0,6)+' готово. Отправьте его одному человеку.';
 await list();
 }catch{warn()}finally{btn.disabled=false}
 };
 q('[data-copy]').onclick=async()=>{try{await navigator.clipboard.writeText(field.value);msg.textContent='Ссылка скопирована.'}catch{field.select();msg.textContent='Скопируйте выделенную ссылку.'}};
 q('[data-send]').hidden=!navigator.share;
 q('[data-send]').onclick=()=>navigator.share({title:'Мониторинг ЮАО · 24 часа',url:field.value}).catch(()=>{});
}