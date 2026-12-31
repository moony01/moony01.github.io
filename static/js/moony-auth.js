(() => {
  'use strict';
  if (window.MoonyAuth) return;
  const app = 'home';
  const kpopLanguages = 'ko en de es fr id ja nl pl pt ru tr uk vi zh'.split(' ');
  const languages = {
    home: ['ko', 'en'],
    kpopface: kpopLanguages,
    'face-kpopface': kpopLanguages,
    'face-sanggyeonrye-test': 'ko en ja zh vi id'.split(' ')
  };
  const folder = location.pathname.split('/')[1];
  // Use a fresh document as well as a fresh script for the two test handoffs.
  const testLogin = '/login/?v=face161';
  const loginPage = ['/login/', '/login/index.html'].includes(location.pathname);
  const intermediate = folder === 'auth' || loginPage;
  const pageKey = 'moony.login-page.v1';
  const ttl = 10 * 60 * 1000;
  const pathFor = (target, language) => target === 'home' ? '/' :
    '/' + target.replace(/^face-/, '') + '/' + (language === 'ko' ? '' : language + '/');
  // Account sign-in returns to the localized test without a save handoff.
  const kpopLang = folder === 'kpopface' && document.querySelector('[data-moony-auth="kpopface"]') &&
    kpopLanguages.find(language => {
      const path = pathFor('kpopface', language);
      return location.pathname === path || location.pathname === path + 'index.html';
    });
  const validId = id => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id);
  const fresh = expires => Number.isSafeInteger(expires) && expires > Date.now() && expires <= Date.now() + ttl;
  const ownTab = () => window === window.top && !window.opener && !document.wasDiscarded;

  // Only a short-lived navigation id crosses the document boundary. Move it
  // into this history entry so reload works but a pasted /login/ starts fresh.
  function pageContext() {
    try {
      if (!ownTab() || (location.search && location.pathname + location.search !== testLogin)) return;
      const id = location.hash ? location.hash.slice(1) : window.history.state?.moonyLogin;
      if (!validId(id)) return;
      const entry = JSON.parse(window.sessionStorage.getItem(pageKey));
      if (entry?.id !== id || typeof entry.app !== 'string' || !Object.hasOwn(languages, entry.app) ||
          !languages[entry.app].includes(entry.lang) || pathFor(entry.app, entry.lang) !== entry.path ||
          !fresh(entry.expires) || (location.search && entry.app === app)) return;
      if (location.hash) window.history.replaceState({moonyLogin: id}, '', location.search ? testLogin : '/login/');
      return entry;
    } catch { /* No matching tab or storage. */ }
  }
  const entry = loginPage ? pageContext() : undefined;
  const faceLogin = entry?.app.startsWith('face-');
  const lang = entry ? (entry.lang === 'ko' ? 'ko' : 'en') : (document.documentElement.lang === 'en' ? 'en' : 'ko');
  const listeners = new Set();
  const guest = Object.freeze({user: null});
  let current = guest, version, pending, generation = 0, known = false;
  const returnKey = 'moony.reply-return.v1';
  const validAttempt = value => typeof value === 'string' && /^[\w-]{43}$/.test(value);
  let returning = false;
  function takeReturn() {
    const previous = sessionStorage.getItem(pageKey);
    sessionStorage.removeItem(pageKey);
    sessionStorage.removeItem(returnKey);
    const from = JSON.parse(previous);
    returning = from?.app === app && from.path === '/' && fresh(from.expires);
  }
  if (!intermediate) try { takeReturn(); } catch { /* Optional tab hints. */ }
  let channel;
  try { channel = new BroadcastChannel('moony-session'); } catch { /* Recheck on return. */ }

  async function request(route, data, revision) {
    const headers = {};
    if (data) headers['Content-Type'] = 'application/json';
    if (revision) headers['X-Moony-Session'] = revision;
    const response = await fetch('/auth/' + route, {
      method: data ? 'POST' : 'GET', headers, body: JSON.stringify(data),
      mode: 'same-origin', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw Object.assign(Error('Moony request failed'), {status: response.status});
    return {data: await response.json(), revision: response.headers.get('X-Moony-Session')};
  }

  function publish(user, revision, name) {
    const nickname = typeof name === 'string' && name ? name : null;
    const replaced = known && (current.user?.id !== user?.id || version !== revision);
    const changed = !known || replaced || (user && current.nickname !== nickname);
    const notify = () => listeners.forEach(fn => { try { fn(current); } catch { /* Isolate subscribers. */ } });
    if (replaced && current.user && user) {
      // Even the same member may have a new approval. Drop old drafts first.
      current = guest;
      version = undefined;
      notify();
    }
    known = true;
    current = user ? Object.freeze({user: Object.freeze({id: user.id}), nickname}) : guest;
    version = revision;
    if (changed) notify();
    return current;
  }

  function session() {
    if (pending) return pending;
    const turn = generation;
    pending = request('session').then(({data, revision}) => {
      if (turn !== generation) return guest;
      if (data.user !== null && (!revision || typeof data.user?.id !== 'string' || !data.user.id)) throw Error();
      return publish(data.user, revision || undefined, data.nickname);
    }).catch(() => {
      if (turn !== generation) return guest;
      return publish(null);
    })
      .finally(() => { if (turn === generation) pending = null; });
    return pending;
  }

  function reset() {
    if (current.user) try {
      for (const id of ['kpopface','sanggyeonrye-test']) sessionStorage.removeItem('moony.face.v1.' + id);
    } catch { /* Storage is optional. */ }
    generation++;
    pending = null;
    publish(null);
  }

  function changed() {
    reset();
    channel?.postMessage('invalidate');
  }

  let leaving = false;
  function openLogin(provider) {
    if (leaving || current.user || loginPage) return;
    leaving = true;
    let target = kpopLang ? testLogin : '/login/';
    try {
      const id = crypto.randomUUID();
      const expires = Date.now() + ttl;
      window.sessionStorage.setItem(pageKey, JSON.stringify({id, app: kpopLang ? 'kpopface' : app,
        lang: kpopLang || lang, path: kpopLang ? pathFor('kpopface', kpopLang) : '/', provider, expires}));
      target += '#' + id;
    } catch { /* The sign-in page can also start directly. */ }
    location.assign(target);
  }

  async function login({provider, app: target, lang: language}) {
    if (!['google', 'kakao'].includes(provider) || target !== app || language !== lang)
      throw Error('Invalid login destination');
    if (!loginPage) return openLogin(provider);
    if (leaving || current.user || document.getElementById?.(provider)?.disabled) throw Error('Login unavailable');
    leaving = true;
    try {
      const {data} = await request('login', entry ?
        {provider, app: entry.app, lang: entry.lang} : {provider, app, lang});
      if (data.url !== '/auth/oauth/start') throw Error('Unexpected issuer');
      if (faceLogin) {
        // Keep this tab's result separate from the SGT reply handoff. Only
        // the standard setup hint needs to reach the first-time editor.
        const key = 'moony.face.v1.' + entry.app.slice(5);
        const record = JSON.parse(sessionStorage.getItem(key));
        if (record?.id !== entry.id || !fresh(record.expires) || !validAttempt(data.attempt) || !ownTab())
          throw Error('Expired result');
        sessionStorage.setItem(key, JSON.stringify({...record, attempt: data.attempt}));
        sessionStorage.setItem(returnKey, JSON.stringify({app, lang, attempt: data.attempt}));
        sessionStorage.removeItem(pageKey);
      } else try {
        window.sessionStorage.removeItem(returnKey);
        if (validAttempt(data.attempt) && ownTab()) {
          window.sessionStorage.setItem(returnKey, JSON.stringify({app, lang, attempt: data.attempt}));
        }
      } catch { /* An unavailable reply hint must not block login. */ }
      changed();
      location.replace(data.url);
    } catch (error) {
      leaving = false;
      throw error;
    }
  }

  async function logout() {
    const previous = version;
    reset();
    try { await request('logout', {}, previous); }
    finally { changed(); }
    return guest;
  }

  function subscribe(fn) {
    listeners.add(fn);
    if (known) fn(current);
    return () => listeners.delete(fn);
  }
  window.MoonyAuth = Object.freeze({session, login, logout, subscribe});
  const recheck = () => { if (!loginPage || current.user) void session(); };
  if (channel) channel.onmessage = event => {
    if (event.data === 'invalidate') {
      reset();
    }
    else { generation++; pending = null; }
    void session();
  };
  window.addEventListener('pageshow', event => {
    if (event.persisted) {
      generation++;
      pending = null;
      if (!intermediate) try { takeReturn(); } catch { /* Optional tab hints. */ }
      leaving = false;
    }
    recheck();
    if (!loginPage) channel?.postMessage('check');
  });
  window.addEventListener('pagehide', () => {
    generation++;
    pending = undefined;
  });
  window.addEventListener('focus', recheck);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) recheck(); });
  setInterval(() => { if (!document.hidden) recheck(); }, 60000);
  recheck();

  const ko = lang === 'ko';
  const text = (kr, en) => ko ? kr : en;
  const labels = {
    ko: ['로그인', '내 정보', '로그아웃', '로그아웃하시겠어요?'],
    en: ['Sign in', 'My profile', 'Sign out', 'Sign out?'],
  };
  const [signIn, myProfile, signOut, confirmSignOut] = labels[lang] || labels.en;
  const retry = text('처리하지 못했습니다. 연결을 확인하고 다시 시도하세요.', 'Check your connection and try again.');
  function mountLogin() {
    const doc = document;
    const get = id => doc.getElementById(id);
    doc.documentElement.lang = lang;
    doc.documentElement.dataset.moonyApp = app;
    doc.title = signIn + ' · Moony01';
    get('login-title').textContent = signIn;
    if (!ko) {
      const brand = doc.querySelector('.home-header__brand');
      brand.lang = 'en';
      brand.setAttribute('aria-label', brand.dataset.labelEn);
    }
    const cancel = get('cancel');
    cancel.textContent = text('돌아가기', 'Back');
    cancel.hidden = false;
    cancel.onclick = () => {
      if (leaving) return;
      if (entry) {
        try { sessionStorage.removeItem(pageKey); } catch { /* App checks expiry. */ }
        location.replace(entry.path);
      } else location.replace('/');
    };
    doc.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !event.isComposing) cancel.click();
    });
    get('google').querySelector('span').textContent = text('Google로 로그인', 'Sign in with Google');
    get('kakao').querySelector('span').textContent = text('카카오 로그인', 'Login with Kakao');
    get('kakao').querySelector('img').src = '/static/img/login/kakao_login_' + (ko ? 'kr' : 'en') + '_medium.svg';
    for (const image of doc.querySelectorAll('.provider img')) {
      const fallback = () => {
        image.hidden = true;
        image.nextElementSibling.classList.remove('sr-only');
      };
      image.addEventListener('error', fallback, {once: true});
      if (image.complete && !image.naturalWidth) fallback();
    }
    const providers = doc.querySelector('.providers');
    const alert = get('failure');
    const recovery = get('recovery');
    const pendingLabel = get('pending');
    const controls = providers.querySelectorAll('button');
    function sync(busy) {
      doc.querySelector('.panel').setAttribute('aria-busy', String(busy));
      cancel.disabled = busy;
      controls.forEach(button => { button.disabled = busy; });
    }
    for (const control of controls) {
      control.onclick = async () => {
        if (leaving || current.user || control.disabled) return;
        alert.textContent = '';
        recovery.hidden = true;
        const provider = control.id;
        const name = provider === 'google' ? 'Google' : text('카카오', 'Kakao');
        pendingLabel.textContent = text(name + ' 로그인 화면을 여는 중…', 'Opening ' + name + ' sign-in…');
        const attempt = login({provider, app, lang});
        sync(true);
        try { await attempt; }
        catch {
          await session();
          pendingLabel.textContent = '';
          sync(false);
          if (current.user) return;
          alert.textContent = retry;
          recovery.textContent = text('기존 계정에 접근할 수 없다면 제공자에서 계정을 복구한 후 다시 로그인하세요.',
            'If you lose access, recover your account with your original provider and sign in again.');
          recovery.hidden = false;
          control.focus();
        }
      };
    }
    publish(null);
    subscribe(({user}) => {
      providers.hidden = !!user;
      get('login-title').textContent = user ? myProfile : signIn;
      if (user) {
        alert.textContent = pendingLabel.textContent = '';
        recovery.hidden = true;
        sync(false);
        cancel.focus();
      }
    });
    const preferred = ['google','kakao'].includes(entry?.provider) && get(entry.provider);
    (preferred && !preferred.disabled ? preferred :
      providers.querySelector('input:checked:enabled,button:enabled') || cancel).focus({preventScroll:true});
  }
  if (loginPage && document.getElementById?.('login-title')) mountLogin();

  // Shared account controls on the home and blog pages.
  if (!window.customElements || customElements.get('moony-account')) return;
  customElements.define('moony-account', class extends HTMLElement {
    connectedCallback() {
      if (this.shadowRoot) { this.unsubscribe = subscribe(this.render); return; }
      const root = this.attachShadow({mode: 'open'});
      root.innerHTML = `
        <style>
          :host{display:block;position:relative;font:500 14px/1.55 system-ui,sans-serif;color:#171b22}
          button{font:inherit;font-weight:600;cursor:pointer;min-height:44px;padding:0 14px;
            border:1px solid #d2d7df;border-radius:8px;color:#182942;background:white;white-space:nowrap}
          button:hover{background:#eef4fb}
          :focus-visible{outline:3px solid #245cb5;outline-offset:3px}
          .actions{display:flex;gap:8px;margin-inline-start:8px}
          .actions button{min-width:44px}
          .actions :focus-visible{outline-offset:1px}
          @media(max-width:480px){
            .actions{gap:6px}
            .actions button{padding-inline:8px;font-size:13px}}
          @media(max-width:360px){
            .actions button{padding-inline:4px;font-size:12px}}
          #error:not(:empty){position:absolute;z-index:1;right:0;top:100%;box-sizing:border-box;
            width:min(288px,calc(100vw - 40px));margin:0;padding:8px;background:white;
            border:1px solid currentColor;border-radius:8px;white-space:normal;overflow-wrap:anywhere}
          [hidden],p:empty{display:none!important}
          [role=alert]{color:#942237}
          .sr-only{position:absolute;inline-size:1px;block-size:1px;min-height:0;padding:0;border:0;
            overflow:hidden;clip-path:inset(50%);white-space:nowrap}
          @media(forced-colors:active){:focus-visible{outline-color:Highlight}}
        </style>
        <button type="button" id="account" hidden>${signIn}</button>
        <div class="actions" hidden>
          <button type="button" id="profile">${myProfile}</button>
          <button type="button" id="logout" aria-describedby="scope">${signOut}</button>
          <span class="sr-only" id="scope">${text('이 브라우저에서만 Moony01에서 로그아웃합니다. 다른 기기와 Google, 카카오, GitHub 로그인은 유지됩니다.',
            'Sign out of Moony01 on this browser only. Other devices, Google, Kakao and GitHub stay signed in.')}</span>
        </div>
        <p id="error" role="alert"></p>`;
      const button = root.getElementById('account');
      const error = root.getElementById('error');
      const profile = root.getElementById('profile');
      const signout = root.getElementById('logout');
      const actions = root.querySelector('.actions');
      let busy = false;
      function clearError() { error.textContent = ''; }
      button.onclick = () => openLogin();
      const focusEntry = () => (current.user ? profile : loginPage ? document.getElementById('google') : button).focus({preventScroll: true});
      signout.onclick = async () => {
        const revision = version;
        if (busy || !revision) return;
        // Only this explicit action asks. Never apply an answer to another approval.
        busy = true;
        let confirmed = false;
        try { confirmed = window.confirm(confirmSignOut); }
        catch { /* An unavailable dialog is a cancellation. */ }
        if (!confirmed || revision !== version || !this.isConnected) {
          // Ignore duplicate handlers in this turn, but allow the next tap immediately.
          queueMicrotask(() => { busy = false; });
          if (revision === version) signout.focus({preventScroll: true});
          return;
        }
        clearError();
        button.disabled = true;
        try {
          await logout();
        } catch {
          await session();
          error.textContent = retry;
        } finally {
          // Also clear protected fields without BroadcastChannel, including a lost response.
          if (!current.user) window.dispatchEvent(new CustomEvent('moony:logout'));
          busy = button.disabled = false;
          if (document.activeElement === document.body || root.activeElement)
            (current.user ? signout : button).focus({preventScroll: true});
        }
      };
      profile.onclick = async () => {
        const revision = version;
        if (busy || !revision) return;
        const editor = document.querySelector('[data-moony-editor]');
        if (editor) {
          editor.shadowRoot.querySelector('h1').focus();
          return;
        }
        clearError();
        busy = true;
        try {
          const {openProfile} = await import('/auth/profile.js');
          if (!this.isConnected || revision !== version) return;
          openProfile({lang, revision, restore: () => {
            generation++;
            pending = null;
            recheck();
            focusEntry();
          }});
        } catch {
          if (revision === version)
            error.textContent = text('내 정보를 열지 못했습니다. 다시 시도하세요.', 'Could not open your profile. Please try again.');
        } finally { busy = false; }
      };
      this.render = ({user}) => {
        const moveFocus = !!root.activeElement && button.hidden !== !!user;
        button.hidden = loginPage || !!user;
        actions.hidden = !user;
        clearError();
        if (moveFocus || (returning && document.activeElement === document.body)) focusEntry();
        returning = false;
      };
      this.unsubscribe = subscribe(this.render);
    }
    disconnectedCallback() { this.unsubscribe?.(); }
  });
})();
