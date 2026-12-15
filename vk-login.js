'use strict';
(() => {
  const redirect = 'https://legion68910102-dotcom.github.io/deputy-monitor/vk-login.html';
  const client = '54913726';
  const slot = 'deputy-vkid-login';
  const status = document.getElementById('status');
  const login = document.getElementById('login');
  const params = new URLSearchParams(location.search);
  const encode = bytes => btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));

  function failed() {
    status.textContent = 'Вход не завершён. Проверьте доверенный Redirect URL в VK ID и повторите вход в этой же вкладке.';
    login.hidden = false;
  }

  async function start() {
    login.hidden = true;
    const state = random();
    const verifier = random();
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    sessionStorage.setItem(slot, JSON.stringify({state, verifier, time: Date.now()}));
    const query = new URLSearchParams({
      response_type: 'code', client_id: client, redirect_uri: redirect, state,
      code_challenge: encode(new Uint8Array(hash)), code_challenge_method: 'S256'
    });
    location.assign('https://id.vk.ru/authorize?' + query);
  }

  async function finish() {
    history.replaceState(null, '', location.pathname);
    login.hidden = true;
    status.textContent = 'Проверяем ответ VK ID…';
    const pending = JSON.parse(sessionStorage.getItem(slot));
    sessionStorage.removeItem(slot);
    const device = params.get('device_id');
    const code = params.get('code');
    if (!pending || pending.state !== params.get('state') || !code || !device ||
        Date.now() - pending.time > 600000 || params.has('error')) return failed();
    const query = new URLSearchParams({
      grant_type: 'authorization_code', client_id: client, redirect_uri: redirect,
      code_verifier: pending.verifier, state: pending.state, device_id: device
    });
    const res = await fetch('https://id.vk.ru/oauth2/auth?' + query, {
      method: 'POST', body: new URLSearchParams({code}), credentials: 'omit',
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(25000)
    });
    const data = await res.json();
    if (!res.ok || data.error || !data.refresh_token || !data.access_token ||
        data.state !== pending.state) return failed();
    const view=encode((await monitorDevice(true)).bytes);
    const bundle = JSON.stringify({device, refresh: data.refresh_token, key: random(), view});
    status.textContent = 'Вход выполнен. Обновите секрет для сбора на этом устройстве.';
    document.getElementById('setup').hidden = false;
    document.getElementById('copy').onclick = async () => {
      try {
        await navigator.clipboard.writeText(bundle);
        status.textContent = 'Скопировано. Откройте GitHub и вставьте данные в поле Secret.';
      } catch {
        status.textContent = 'Браузер запретил копирование. Разрешите доступ к буферу обмена и повторите.';
      }
    };
  }

  if (location.origin + location.pathname !== redirect || window.top !== window.self) {
    login.hidden = true;
    status.textContent = 'Откройте страницу подключения на основном сайте проекта в отдельной вкладке.';
    return;
  }
  login.onclick = () => start().catch(failed);
  if (params.has('code') || params.has('error') || params.has('state')) finish().catch(failed);
})();
