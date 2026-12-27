(()=>{
const secure=/\/(access|owner)\.html$/.test(location.pathname);
let last,failed;
if(/^\/deputy-monitor\/(index\.html)?$/.test(location.pathname)&&!location.search&&!location.hash&&window.top===window.self){
 const script=document.createElement('script');
 script.src='./pair-browser.js?v=5';
 script.onload=async()=>{
  try{
   if(await pairedMonitor()){location.replace('./access.html');return}
   const legacy=document.createElement('script');
   legacy.src='./vk-device.js?v=2';
   legacy.onload=async()=>{
    try{
     const d=await monitorDevice();
     const res=await fetch('./owner-vk-'+d.id+'.dat',{method:'HEAD',cache:'no-store'});
     if(res.ok)location.replace('./access.html');
    }catch{}
   };
   document.head.append(legacy);
  }catch{}
 };
 document.head.append(script);
}
function status(m,err,now=Date.now()){
 const run=m?.vk_api_last_run||{},total=Number(run.roster_size||m?.roster_size||Object.keys(m?.profiles||{}).length);
 const count=Number(run.successful_profiles??Object.values(m?.profiles||{}).filter(x=>x?.status==='success').length);
 const age=now-Date.parse(m?.vk_api_last_checked_at||m?.generated_at);
 const label=count+' из '+total;
 if(navigator.onLine===false)return ['offline','Нет сети · показаны сохранённые данные'];
 if(err||window.dmArchiveFailed)return ['error','Ошибка обновления · повторите загрузку'];
 if(!total||!Number.isFinite(age)||age< -300000||!Number.isFinite(count)||count>total)return ['warning','Нет подтверждённых данных'];
 if(run.stopped_reason||!count)return ['error','Сбор прерван · '+label];
 if(age>(secure?8:36)*3600000)return ['warning','Данные устарели · '+label];
 if(count<total)return ['warning','Доступно '+label+' профилей'];
 return ['ok',(secure?'Мониторинг активен':'Открытые данные')+' · '+label+(secure?' депутатов':' профилей')];
}
function draw(){
 const pill=document.querySelector('.hero .pill');
 if(!pill||!last&&!failed)return;
 const [state,label]=status(last,failed);
 const dot=document.createElement('span');dot.className='dot';dot.style.cssText='flex:none;background:'+({ok:'#5fe1a2',error:'#ff8388'}[state]||'#ffcb69');
 pill.dataset.health=state;pill.setAttribute('role','status');
 pill.replaceChildren(dot,document.createTextNode(label));
 if(secure&&state!=='ok'){
 const heading=document.getElementById('vk-sync-heading');
 if(heading)heading.textContent='ВК · '+label;
 }
}
window.dmLive=(m,e)=>{last=m;failed=!!e;draw();queueMicrotask(draw)};
addEventListener('offline',draw);addEventListener('online',draw);setInterval(draw,60000);
addEventListener('DOMContentLoaded',()=>{
 const pill=document.querySelector('.hero .pill');
 if(!pill)return;
 const link=document.createElement('a');
 link.href=secure?'./?view=public':'./access.html';link.textContent=secure?'Открытая версия':'Версия владельца';
 if(!secure&&new URLSearchParams(location.search).get('view')==='public')return;
 link.style.cssText='display:inline-block;margin:12px 0 0 14px;color:#dce7ff;font-size:13px;padding:8px 0';
 if(secure)link.onclick=e=>{e.preventDefault();location.replace('./?view=public')};
 pill.after(link);
 draw();
});
if(secure)addEventListener('pageshow',e=>{if(e.persisted)location.replace('./access.html')});
})();