import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from "node:zlib";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const redirect = 'https://legion68910102-dotcom.github.io/deputy-monitor/vk-login.html';
const repo = 'legion68910102-dotcom/deputy-monitor';
const stateFile = 'session.bin';
const random = () => randomBytes(32).toString('base64url');

export function seal(key, refresh) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const body = Buffer.concat([cipher.update(refresh, 'utf8'), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]);
}

export function unseal(key, bytes) {
  const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8');
}

async function post(url, params) {
  const response = await fetch(url, {
    method: 'POST', body: new URLSearchParams(params), redirect: 'error',
    signal: AbortSignal.timeout(25000)
  });
  if (!response.ok) {console.log('VK HTTP ' + response.status); throw new Error('HTTP failure');}
  return response.json();
}

export async function renew(device, refresh) {
  const state = random();
  const query = new URLSearchParams({
    grant_type: 'refresh_token', client_id: '54913726', device_id: device,
    redirect_uri: redirect, state
  });
  const result = await post('https://id.vk.ru/oauth2/auth?' + query, {refresh_token: refresh});
  if (result.error) console.log('VK refresh error: ' + (['invalid_grant','invalid_client','invalid_request','invalid_token','access_denied','invalid_refresh_token'].includes(result.error) ? result.error : 'other'));
  if (result.error || result.state !== state || !result.access_token || !result.refresh_token)
    throw new Error('Invalid VK ID response');
  return result;
}

async function locate(key) {
  const id = createHash('sha256').update(key).digest('hex').slice(0, 32);
  const name = 'vk-session-' + id;
  const response = await fetch('https://api.github.com/repos/' + repo + '/actions/artifacts?per_page=100&name=' + name, {
    headers: {Authorization: 'Bearer ' + process.env.GH_TOKEN},
    redirect: 'error', signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error('Artifact lookup failed');
  const {artifacts} = await response.json();
  const latest = artifacts.filter(a => a.name === name && !a.expired &&
    a.workflow_run?.head_branch === 'main').sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.workflow_run.id - a.workflow_run.id)[0];
  appendFileSync(process.env.GITHUB_OUTPUT, 'name=' + name + '\nrun=' + (latest?.workflow_run.id ?? '') + '\n');
}

export async function probe(domain, token) {
  const result = await post('https://api.vk.ru/method/wall.get', {
    domain, count: 100, offset: 0, filter: 'owner', v: '5.199', access_token: token
  });
  if (Number.isInteger(result.error?.error_code)) return 'Ошибка VK ' + result.error.error_code;
  if (!Array.isArray(result.response?.items)) throw new Error('Missing items');
  return 'Получено записей: ' + result.response.items.length;
}

const aliases = {anisim_svet:666985163,kostina1920:10930023,semenovdmitry80:708608893};

function viewerKey(){
  const raw=JSON.parse(process.env.VK_USER_SESSION).view;
  if(!raw) throw Error('Reconnect VK ID on the device');
  const key=Buffer.from(raw,'base64url');
  if(key.length!==32)throw Error('Missing view key');
  return key;
}
export function encodeArchive(key, snapshot){
  return seal(key,gzipSync(JSON.stringify(snapshot)).toString('base64'));
}
export function decodeArchive(key, bytes){
  return JSON.parse(gunzipSync(Buffer.from(unseal(key,bytes),'base64')));
}
export function normalize(batch){
  const script="import json,sys;from collect_vk import normalize_post;print(json.dumps([r for h,items in json.load(sys.stdin).items() for p in items if (r:=normalize_post(p,h))],ensure_ascii=False))";
  const proc=spawnSync("python",["-c",script],{cwd:"scripts",input:JSON.stringify(batch),encoding:"utf8",maxBuffer:128*1024*1024,env:{PATH:process.env.PATH,PYTHONUTF8:"1"}});
  if(proc.status!==0)throw Error('Normalization failed');
  return JSON.parse(proc.stdout);
}
// An explicit district mention is a lead only. Do not attach an unverified namesake.
async function districtLeads(roster,profiles,batch,token){
  const sources={sitnikov_danilovskiy:'publicdanilovskiymo',sovchinnikova79:'publicorehovouznoe',korshunovane:'upravanz'};
  const leads={};
  for(const [h,domain] of Object.entries(sources)){
    if(profiles[h]?.reason!=='vk_api_error_100')continue;
    const person=roster.find(d=>d.handle===h);
    const [surname,first]=person.name.split(' ');
    const ids=new Set();
    function scan(items){
      for(const p of items)for(const m of (p.text||'').matchAll(/\[id(\d+)\|([^\]]{1,80})\]/g)){
        if(m[2].toLowerCase().includes(surname.toLowerCase().slice(0,-1)))ids.add(m[1]);
      }
    }
    for(const rows of Object.values(batch))scan(rows);
    try{
      for(let page=0;page<3;page++){
        await pause(600);
        const r=await post('https://api.vk.ru/method/wall.get',{domain,offset:page*100,count:100,filter:'owner',v:'5.199',access_token:token});
        if(!Array.isArray(r.response?.items))break;
        scan(r.response.items);
        if(r.response.items.length<100)break;
      }
      if(!ids.size)continue;
      await pause(600);
      const r=await post('https://api.vk.ru/method/users.get',{user_ids:[...ids].slice(0,100).join(','),v:'5.199',access_token:token});
      const verified=(r.response||[]).filter(u=>!u.deactivated&&u.first_name===first&&u.last_name===surname&&ids.has(String(u.id))).map(u=>u.id);
      if(verified.length){leads[h]=verified;console.log('STATUS',h,'review_candidates',verified.length)}
    }catch{console.log('STATUS',h,'reference_check_incomplete')}
  }
  return leads;
}
async function check(){
  const key=viewerKey();
  const keyId=createHash('sha256').update(key).digest('hex').slice(0,24);
  const out='owner-vk-'+keyId+'.dat';
  const prev=existsSync(out)?decodeArchive(key,readFileSync(out)):{posts:[],profiles:{}};
  const token=readFileSync(process.env.RUNNER_TEMP+'/vk-user-access','utf8');
  const roster=JSON.parse(readFileSync('deputies.json')).deputies;
  const status=JSON.parse(readFileSync('monitor-status.json')).profiles;
  const known=new Map();
  for(const p of [...prev.posts,...JSON.parse(readFileSync('vk-posts.json')).posts]){
    const id=Number(p.url?.match(/wall(-?\d+)_/)?.[1]);
    if(id&&!known.has(p.profile))known.set(p.profile,id);
  }
  const now=new Date().toISOString();
  const retry=process.env.GITHUB_EVENT_NAME==='push'&&Date.now()-Date.parse(prev.generated_at)<21600000&&roster.every(d=>prev.profiles[d.handle]);
  const profiles=retry?{...prev.profiles}:{},batch={};
  const clean=x=>String(x).toLowerCase().replaceAll('ё','е');
  async function identity(d,id,lead){
    await pause(500);
    const r=await post('https://api.vk.ru/method/users.get',{user_ids:lead?id:d.handle,fields:'screen_name,bdate',v:'5.199',access_token:token});
    const u=r.response?.[0], [last,first]=d.name.split(' ');
    if(!u||u.deactivated||id!==u.id||clean(first)!==clean(u.first_name)||clean(last)!==clean(u.last_name))return false;
    if(!lead)return true;
    const [day,month,year]=String(u.bdate||'').split('.').map(Number);
    return !!year&&d.birth_date===[year,String(month).padStart(2,'0'),String(day).padStart(2,'0')].join('-');
  }
  const leads={...prev.leads};
  const verified={...prev.verified};
  const refs={sitnikov_danilovskiy:['publicdanilovskiymo','upravadan'],korshunovane:['upravanz','nagatino_eto_mi','gboy_school_463'],sovchinnikova79:['publicorehovouznoe']};
  const archive=JSON.parse(readFileSync('vk-posts.json')).posts.concat(prev.posts);
  for(const d of roster.filter(x=>refs[x.handle])){
    const h=d.handle;
    if(verified[h]){aliases[h]=verified[h];continue}
    const [last,first]=d.name.split(' ').map(clean);
    if(h==='korshunovane'||h==='sitnikov_danilovskiy'){
      const address=h==='korshunovane'?'nekorshunova':'sitnikov_ivan1';
      await pause(500);
      const r=await post('https://api.vk.ru/method/users.get',{user_ids:address,fields:'screen_name,bdate',v:'5.199',access_token:token});
      const u=r.response?.[0];
      const [dd,mm,yy]=String(u?.bdate||'').split('.').map(Number);
      const [y,m,b]=d.birth_date.split('-').map(Number);
      const match=u&&!u.deactivated&&Number.isSafeInteger(u.id)&&u.id>0&&clean(u.screen_name)===address&&clean(u.last_name)===last&&(first==='иван'?[first,'ваня']:[first,'наталия','наташа']).includes(clean(u.first_name))&&(!dd||(dd===b&&mm===m&&(!yy||yy===y)));
      console.log('MATCH',h,match?'verified_link':u?'check_identity':'not_resolved');
      if(match){verified[h]=aliases[h]=u.id;delete leads[h];continue}
    }
    if(retry&&h==='sitnikov_danilovskiy')continue;
    const ids=new Set(leads[h]||[]),evidence=new Map();
    function scan(p,source){
      const t=clean(p.text||'');
      if(!t.includes(last.slice(0,-1)))return;
      for(const m of t.matchAll(/vk\.(?:ru|com)\/(?:id|wall)(\d+)/g))ids.add(Number(m[1]));
      if(p.signer_id>0)ids.add(p.signer_id);
      for(const c of p.copy_history||[])if(c.owner_id>0)ids.add(c.owner_id);
      for(const m of t.matchAll(/\[id(\d+)\|([^\]]+)\]/g)){
        if(!m[2].includes(last.slice(0,-1)))continue;
        const id=Number(m[1]);ids.add(id);
        if(/депутат/.test(t)&&source){
          if(!evidence.has(id))evidence.set(id,new Set());
          evidence.get(id).add(source);
        }
      }
      if(p.repost_source_url?.match(/wall(\d+)_/))ids.add(Number(p.repost_source_url.match(/wall(\d+)_/)[1]));
    }
    for(const p of archive)scan(p,roster.some(r=>r.handle===p.profile&&r.district===d.district)?p.profile:null);
    try{
      for(const domain of refs[h]){
        for(let i=0;i<(retry?12:3);i++){
          await pause(500);
          const r=await post('https://api.vk.ru/method/wall.get',{domain,offset:i*100,count:100,v:'5.199',access_token:token});
          if(!r.response?.items){console.log('SOURCE',domain,Number(r.error?.error_code));break}
          for(const p of r.response.items){
            scan(p,domain);
            for(const c of p.copy_history||[])scan(c,domain);
            if(p.signer_id>0)ids.add(p.signer_id);
            for(const c of p.copy_history||[])if(c.owner_id>0)ids.add(c.owner_id);
          }
          if(r.response.items.length<100)break;
        }
      }
      if(ids.size){
        await pause(500);
        const r=await post('https://api.vk.ru/method/users.get',{user_ids:[...ids].slice(0,200).join(','),fields:'bdate',v:'5.199',access_token:token});
        for(const u of r.response||[])if(!u.deactivated&&clean(u.last_name)===last)console.log('MATCH',h,'surname',clean(u.first_name)===first, String(u.bdate||'').split('.').map(Number).reverse().join('-')===d.birth_date.split('-').map(Number).join('-'));
        const found=(r.response||[]).filter(u=>!u.deactivated&&(clean(u.first_name)===first||(first==='наталья'&&['наташа','наталия'].includes(clean(u.first_name)))||(first==='иван'&&clean(u.first_name)==='ваня'))&&clean(u.last_name)===last);
        leads[h]=found.map(u=>u.id);
        for(const u of found){
          const [dd,mm,yy]=String(u.bdate||'').split('.').map(Number);
          const [y,m,b]=d.birth_date.split('-').map(Number);
          const match=dd===b&&mm===m&&(!yy||yy===y);
          const sources=evidence.get(u.id)?.size||0;
          console.log('MATCH',h,match?'date_match':dd?'conflict':'unknown',sources);
          if(found.length===1&&match&&(yy===y||sources>=1))verified[h]=aliases[h]=u.id;
        }
      }
      console.log('LEADS',h,ids.size,leads[h]?.length||0);
    }catch{console.log('STATUS',h,'lookup_incomplete')}
    const hits=leads[h]||[];
    if(hits.length===1&&Number.isSafeInteger(hits[0])&&await identity(d,hits[0],true))aliases[d.handle]=hits[0];
  }
  if(roster.length!==new Set(roster.map(d=>d.handle)).size||roster.length<1)throw Error('Invalid roster');
  let fatal=false,failures=0;
  for(const d of roster.sort((a,b)=>Number(status[a.handle]?.status==='success')-Number(status[b.handle]?.status==='success'))){
    const h=d.handle;
    if(retry&&profiles[h]?.status==='success')continue;
    let items=[],error='network';
    for(let i=0;i<2;i++){
      await pause(i?2000:480);
      try{
        const r=await post('https://api.vk.ru/method/wall.get',{domain:aliases[h]||h,count:100,filter:'owner',offset:0,v:'5.199',access_token:token});
        if(Array.isArray(r.response?.items)){
          items=r.response.items;
          const expected=aliases[h]||known.get(h)||items[0]?.owner_id;
          error=!items.length?'empty':(!Number.isSafeInteger(expected)||items.some(p=>p.owner_id!==expected))?'owner_mismatch':null;
          if(error==='owner_mismatch'&&!aliases[h]){
            await pause(500);
            const info=await post('https://api.vk.ru/method/users.get',{user_ids:h,v:'5.199',access_token:token});
            const u=info.response?.[0],[last,first]=d.name.split(' ');
            if(u&&!u.deactivated&&Number.isSafeInteger(u.id)&&clean(first)===clean(u.first_name)&&clean(last)===clean(u.last_name)){
              items=items.filter(p=>p.owner_id===u.id);
              if(items.length){error=null;console.log('STATUS',h,'confirmed_by_vk')}
              else console.log('STATUS',h,'no_matching_posts');
            }else console.log('STATUS',h,'identity_not_confirmed');
          }
          break;
        }
        const code=Number(r.error?.error_code);
        error='vk_api_error_'+code;
        fatal=[5,27,28,29,111,1051].includes(code);
        if(![6,9].includes(code))break;
      }catch{}
    }
    if(!error)batch[h]=items.map(({owner_id,id,date,from_id,text,is_deleted,marked_as_ads,post_type,copy_history,likes,comments,reposts,views})=>({owner_id,id,date,from_id,text,is_deleted,marked_as_ads,post_type,copy_history:copy_history?.map(({owner_id,id,text})=>({owner_id,id,text})),likes,comments,reposts,views}));
    else console.log('STATUS',h,error);
    failures=error==='network'?failures+1:0;
    profiles[h]={status:error?'checked_unavailable':'success',checked_at:now,reason:error||'VK ID',posts_count:null};
    if(fatal||failures>=5)break;
  }
  const fresh=normalize(batch);
  console.log('STATUS sitnikov eligible',fresh.filter(p=>p.profile==='sitnikov_danilovskiy').length);
  console.log('STATUS korshunovane eligible',fresh.filter(p=>p.profile==='korshunovane').length);
  const index=new Map(prev.posts.map(p=>[p.profile+'|'+p.url,p]));
  for(const p of fresh){
    const id=p.profile+'|'+p.url;
    index.set(id,{...index.get(id),...p});
    profiles[p.profile].posts_count++;
  }
  for(const p of Object.values(profiles))if(!p.posts_count&&p.status==='success'){p.status='checked_unavailable';p.reason='no_eligible_posts'}
  const ok=Object.values(profiles).filter(p=>p.status==='success').length;
  const count=Object.keys(profiles).length;
  console.log('COVERAGE',count,ok,roster.length);
  if(!ok||fatal||count!==roster.length)throw Error('Incomplete collection');
  if(!retry)Object.assign(leads,await districtLeads(roster,profiles,batch,token));
  const snapshot={verified,generated_at:retry?prev.generated_at:now,profiles,posts:[...index.values()],aliases,leads};
  const bytes=encodeArchive(key,snapshot);
  if(decodeArchive(key,bytes).posts.length!==index.size)throw Error('Archive check failed');
  writeFileSync(out,bytes);
  appendFileSync(process.env.GITHUB_OUTPUT,'archive='+out+'\n');
  appendFileSync(process.env.GITHUB_STEP_SUMMARY,'Проверено '+count+', получены записи по '+ok+' профилям. Остальные требуют проверки.\n');
}
async function main(mode) {
  if (mode === 'check') return check();
  const session = JSON.parse(process.env.VK_USER_SESSION);
  const key = Buffer.from(session.key, 'base64url');
  if (key.length !== 32 || !session.device || !session.refresh) throw new Error('Missing session');
  if (mode === 'locate') return locate(key);
  if (mode !== 'renew') throw new Error('Unknown mode');
  viewerKey();
  const refresh = process.env.PREVIOUS_RUN
    ? unseal(key, readFileSync('previous/' + stateFile)) : session.refresh;
  const data = await renew(session.device, refresh);
  writeFileSync(stateFile, seal(key, data.refresh_token), {mode: 0o600});
  writeFileSync(process.env.RUNNER_TEMP + '/vk-user-access', data.access_token, {mode: 0o600});
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2]).catch(() => {
    console.error('Проверка VK ID прервана. Проверьте шаг с ошибкой. При истечении сессии повторите вход.');
    process.exitCode = 1;
  });
}
