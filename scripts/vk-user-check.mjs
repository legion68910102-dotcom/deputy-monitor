import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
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
  const response = await fetch('https://api.github.com/repos/' + repo + '/actions/artifacts?name=' + name, {
    headers: {Authorization: 'Bearer ' + process.env.GH_TOKEN},
    redirect: 'error', signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error('Artifact lookup failed');
  const {artifacts} = await response.json();
  const latest = artifacts.filter(a => a.name === name && !a.expired &&
    a.workflow_run?.head_branch === 'main').sort((a, b) => b.id - a.id)[0];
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

async function check() {
  const status = JSON.parse(readFileSync('monitor-status.json', 'utf8'));
  const domains = Object.entries(status.profiles)
    .filter(([name, row]) => /^vk_api_error_(15|30|100)$/.test(row.reason) && /^[a-z0-9._]+$/i.test(name))
    .map(([name]) => name);
  const token = readFileSync(process.env.RUNNER_TEMP + '/vk-user-access', 'utf8');
  const roster=JSON.parse(readFileSync('deputies.json')).deputies;
  async function api(method,params,key=token){
    await pause(500);
    const r=await post('https://api.vk.ru/method/'+method,{...params,v:'5.199',access_token:key});
    return r.response??r.error?.error_code;
  }
  for(const handle of domains){
    const person=roster.find(d=>d.handle===handle);
    const [last,first]=person.name.split(' ');
    const match=u=>u?.last_name===last && (u.first_name===first || (first==='Артем'&&u.first_name==='Артём'));
    const candidates=[handle,...({anisim_svet:['666985163','anisimova_svetlanaa'],kostina1920:['10930023']}[handle]||[])];
    for(const id of candidates){
      const users=await api('users.get',{user_ids:id,fields:'screen_name'});
      const u=users?.[0];
      if(!u||!match(u)||u.deactivated){console.log('VERIFY',id,typeof users==='number'?users:u?'mismatch':'missing');continue}
      const pub=await api('wall.get',{owner_id:u.id,count:1,filter:'owner'},process.env.VK_TOKEN);
      const user=await api('wall.get',{owner_id:u.id,count:1,filter:'owner'});
      console.log('VERIFY',id,u.is_closed?'closed':'open',pub?.items?.length??Number(pub),user?.items?.length??Number(user),u.is_closed?'':u.id);
    }
    if(status.profiles[handle].reason==='vk_api_error_100'){
      const res=await api('users.search',{q:first+' '+last,city:1,count:100,fields:'screen_name,occupation'});
      const found=res?.items?.filter(u=>match(u)&&!u.deactivated&&!u.is_closed&&/депутат|муниципаль/i.test(u.occupation?.name||''));
      console.log('SEARCH',handle,res?.count??Number(res),found?.map(u=>u.id));
    }
  }
  return;
  const report = ['## Проверка VK ID', 'Последний обычный сбор (UTC) ' + status.generated_at,
    '', '| Профиль | Результат |', '|---|---|'];
  for (const name of new Set(['aabulatov', ...domains])) {
    let result;
    try {
      result = await probe(name, token);
    } catch {
      result = 'Ответ не получен';
    }
    console.log('VK probe #' + (report.length - 4) + ' ' + (result === 'Получено записей: 0' ? 'EMPTY' : result.startsWith('Получено') ? 'OK' : result));
    report.push('| ' + name + ' | ' + result + ' |');
    await pause(500);
  }
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, report.join('\n') + '\n');
  if (report.some(line => /Ответ не получен|Ошибка VK (5|27|111|29) \|/.test(line)))
    throw new Error('Incomplete check');
}

async function main(mode) {
  if (mode === 'check') return check();
  const session = JSON.parse(process.env.VK_USER_SESSION);
  const key = Buffer.from(session.key, 'base64url');
  if (key.length !== 32 || !session.device || !session.refresh) throw new Error('Missing session');
  if (mode === 'locate') return locate(key);
  if (mode !== 'renew') throw new Error('Unknown mode');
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
