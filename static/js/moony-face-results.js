// Shared by both tests. No dependency on either the home or the SGT comment loader.
(() => {
  'use strict';
  if (window.MoonyFaceResults) return;
  const languages = {
    kpopface: 'ko en de es fr id ja nl pl pt ru tr uk vi zh'.split(' '),
    'sanggyeonrye-test': 'ko en ja zh vi id'.split(' ')
  };
  const types = {kpopface: ['sm','jyp','yg'], 'sanggyeonrye-test': ['freepass','reject']};
  const pageKey = 'moony.login-page.v1';
  const key = test => 'moony.face.v1.' + test;
  const ttl = 10 * 60 * 1000;
  const slots = new Map(), retired = new Set(), listeners = new Set();
  const ownTab = () => window === window.top && !window.opener && !document.wasDiscarded;
  const pathFor = (test, lang) => '/' + test + '/' + (lang === 'ko' ? '' : lang + '/');
  function locale(test) {
    if (!Object.hasOwn(languages, test)) return;
    return languages[test].find(lang => {
      const path = pathFor(test, lang);
      return [path, path + 'index.html'].includes(location.pathname);
    });
  }
  // Monotonic UUIDv7 even for two results completed within one millisecond.
  // Only the database supplies a display date.
  let last = 0;
  function createCompletionId() {
    last = Math.max(Date.now(), last + 1);
    const time = last.toString(16).padStart(12, '0');
    return time.slice(0,8) + '-' + time.slice(8) + '-7' + crypto.randomUUID().slice(15);
  }
  function valid(r) {
    return r && typeof r === 'object' && Object.keys(r).sort().join() === 'completionId,displayName,resultType,testId' &&
      typeof r.testId === 'string' && Object.hasOwn(types, r.testId) && types[r.testId].includes(r.resultType) &&
      typeof r.displayName === 'string' && /^[\p{L}\p{M} ]{1,100}$/u.test(r.displayName) &&
      typeof r.completionId === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-7[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(r.completionId);
  }
  function read(test) {
    try { return JSON.parse(sessionStorage.getItem(key(test))); } catch { return null; }
  }
  function remove(test, id) {
    try {
      const entry = read(test);
      if (!entry || entry.completionId !== id) return;
      sessionStorage.removeItem(key(test));
      if (entry.id && JSON.parse(sessionStorage.getItem(pageKey))?.id === entry.id)
        sessionStorage.removeItem(pageKey);
    } catch { /* Storage may be unavailable. */ }
  }
  function discard(test, id) {
    if (!Object.hasOwn(types, test) || typeof id !== 'string') return;
    if (slots.get(test)?.id === id) {
      slots.delete(test);
      retired.add(id);
    }
    remove(test, id);
  }
  let version, generation = 0;
  // A different tab may have changed the cookie before the first save.
  // Use the header only as a veto. The server always determines ownership.
  let viewer;
  window.MoonyAuth?.subscribe?.(({user}) => {
    viewer = user?.id ?? null;
    // The header may publish a temporary guest before the next member.
    // Keep the first identity and retire the result synchronously on switch.
    if (!viewer) return;
    for (const slot of slots.values()) {
      if (slot.viewer && slot.viewer !== viewer) { clear(); return; }
      if (slot.viewer === undefined) slot.viewer = viewer;
    }
  });
  function clear() {
    generation++;
    version = undefined;
    for (const [test, slot] of slots) discard(test, slot.id);
    for (const test of Object.keys(types)) {
      const item = read(test);
      if (item) remove(test, item.completionId);
    }
    clearScreen();
  }
  function clearScreen() {
    for (const fn of listeners) try { fn(); } catch { /* Isolate subscribers. */ }
  }
  function onClear(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }
  const options = {
    mode: 'same-origin', credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer'
  };
  async function session(returnProof, slot) {
    const turn = generation;
    const headers = returnProof ? {'X-Moony-Face-Return':returnProof} : {};
    const response = await fetch('/auth/session', {...options, headers, signal: AbortSignal.timeout(12000)});
    if (turn !== generation) return;
    if (response.status === 403 && returnProof) { clear(); return; }
    if (!response.ok) throw Error();
    const {user} = await response.json();
    const revision = user === null ? null : response.headers.get('X-Moony-Session');
    if (user !== null && (!user?.id || !revision)) throw Error();
    if (turn !== generation) return;
    if (slot && slots.get(slot.test) !== slot) return;
    if (slot?.origin === 'auto' && !slot.revision &&
        [slot.viewer, viewer].some(id => id !== undefined && id !== (user?.id ?? null))) {
      clear();
      return;
    }
    const unknown = [...slots.values()].some(slot => slot.unknown);
    if ((revision && unknown) ||
        (version !== undefined && version !== revision && !(version === null && returnProof))) {
      clear();
      return;
    }
    if (slot && user) slot.viewer = user.id;
    version = revision;
    return revision;
  }
  // Only a short-lived guest login can carry plain result fields. Pending
  // member writes are sealed to the current session. No UID, version, bearer,
  // photo or score is stored in the tab or included in a URL.
  const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
  const decode = text => Uint8Array.from(atob(text), ch => ch.charCodeAt(0));
  async function cipher(revision) {
    const bytes = new TextEncoder().encode('moony.face.v1:' + revision);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt','decrypt']);
  }
  async function remember(slot, result, revision) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new TextEncoder().encode(JSON.stringify({result, proof:slot.proof}));
    const sealed = await crypto.subtle.encrypt({name:'AES-GCM', iv}, await cipher(revision), data);
    if (slots.get(result.testId) !== slot || slot.suspended || version !== revision) return;
    sessionStorage.setItem(key(result.testId), JSON.stringify({
      completionId:slot.id, expires:slot.expires, origin:slot.origin, lang:slot.lang, iv:encode(iv), sealed:encode(sealed)
    }));
  }
  async function unseal(item, revision) {
    const plain = await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(item.iv)}, await cipher(revision), decode(item.sealed));
    return JSON.parse(new TextDecoder().decode(plain));
  }
  function begin(result, item) {
    const {testId:test, completionId:id} = result;
    const current = slots.get(test);
    if (current?.id === id && !item) return current;
    if (current && current.id > id) return;
    if (current && current.id !== id) discard(test, current.id);
    const slot = {id, test, viewer, lang:locale(test), origin:item?.origin || 'auto', expires:item?.expires || Date.now()+ttl};
    slots.set(test, slot);
    return slot;
  }
  const state = status => ({status});
  async function submit(result, slot) {
    const {testId:test, completionId:id} = result;
    const active = () => slots.get(test) === slot && !slot.suspended;
    const interrupted = () => state(retired.has(id) && slots.has(test) ? 'stale' : 'changed');
    try {
      // A previous successful lookup lets us survive a reload even while
      // rechecking the session. Unknown ownership must never rebind to a member.
      const known = version;
      if (known) {
        slot.revision ||= known;
        try { await remember(slot,result,known); } catch { /* Online writes still work. */ }
        if (!active()) return interrupted();
      }
      const revision = await session(undefined,slot);
      if (!active() || revision === undefined) return interrupted();
      if (revision === null) { slot.unknown = false; return state('guest'); }
      if (slot.unknown || (slot.revision && slot.revision !== revision)) { clear(); return state('changed'); }
      slot.revision = revision;
      if (!known) try { await remember(slot,result,revision); } catch { /* Still allow an online write. */ }
      if (!active() || version !== revision) return interrupted();
      const headers = {'Content-Type':'application/json', 'X-Moony-Session':revision};
      if (slot.proof) headers['X-Moony-Face-Return'] = slot.proof;
      const response = await fetch('/auth/face-results', {
        ...options, method:'POST', headers, body:JSON.stringify(result), signal:AbortSignal.timeout(12000)
      });
      if (!active()) return interrupted();
      if ([401,403].includes(response.status)) { clear(); return state('changed'); }
      if (response.status === 400) { remove(test,id); return state('invalid'); }
      if (!response.ok || response.headers.get('X-Moony-Session') !== revision) throw Error();
      const data = await response.json();
      if (!active()) return interrupted();
      if (data.status !== 'stale' && (data.status !== 'saved' || !Number.isFinite(Date.parse(data.savedAt)))) throw Error();
      if (await session() !== revision || !active()) return interrupted();
      remove(test,id);
      slot.saved = data.status === 'saved';
      return data.status === 'saved' ? {status:'saved',savedAt:data.savedAt} : state('stale');
    } catch {
      if (!slot.revision && version === undefined) slot.unknown = true;
      return active() ? state('failed') : interrupted();
    }
  }
  async function save(input) {
    if (!valid(input)) return state('invalid');
    const result = {...input};
    if (retired.has(result.completionId)) return state('changed');
    const slot = begin(result);
    if (!slot) return state('stale');
    if (!slot.pending) slot.pending = submit(result,slot).finally(() => { slot.pending = null; });
    return slot.pending;
  }
  async function login(input) {
    if (!valid(input) || !locale(input.testId)) return state('invalid');
    if (!ownTab()) return state('failed');
    const result = {...input};
    const {testId:test,completionId} = result;
    if (retired.has(completionId)) return state('changed');
    const slot = begin(result);
    if (!slot) return state('stale');
    try {
      const revision = await session();
      if (revision !== null || slots.get(test) !== slot) return state('changed');
      const id = crypto.randomUUID(), expires = Date.now()+ttl, lang = slot.lang;
      sessionStorage.setItem(key(test),JSON.stringify({id,expires,lang,origin:'login',completionId,result}));
      sessionStorage.setItem(pageKey,JSON.stringify({id,expires,lang,app:'face-'+test,path:pathFor(test,lang)}));
      location.assign('/login/?v=face161#'+id);
    } catch {
      remove(test,completionId);
      return state('failed');
    }
  }
  async function resumeSaved(test, slot) {
    const changed = {origin:'auto',status:'changed'};
    try {
      const revision = await session();
      if (!revision || revision !== slot.revision || slots.get(test) !== slot) return changed;
      const response = await fetch('/auth/face-results', {
        ...options, headers:{'X-Moony-Session':revision}, signal:AbortSignal.timeout(12000)
      });
      if ([401,403].includes(response.status)) { clear(); return changed; }
      if (!response.ok || response.headers.get('X-Moony-Session') !== revision) throw Error();
      const {results} = await response.json();
      const row = results.find(item => item.testId === test && item.completionId === slot.id);
      if (!row || await session() !== revision || slots.get(test) !== slot) return changed;
      const {savedAt,...result} = row;
      if (!valid(result)) return changed;
      slot.suspended = false;
      return {origin:'auto',status:'saved',result,savedAt};
    } catch { return {origin:'auto',status:'failed'}; }
  }
  async function resume(test) {
    const item = read(test);
    const previous = slots.get(test);
    if (!item && previous?.suspended && previous.saved) return resumeSaved(test,previous);
    if (!item || !ownTab() || !locale(test) || item.lang !== locale(test)) return null;
    const {origin,completionId:id,expires} = item;
    if (!Number.isSafeInteger(expires) || expires <= Date.now() || expires > Date.now()+ttl ||
        !['auto','login'].includes(origin) || retired.has(id)) {
      remove(test,id);
      return null;
    }
    const changed = () => ({origin,status:'changed'});
    let revision;
    const approval = !item.sealed && origin === 'login' && /^[\w-]{43}$/.test(item.attempt)
      ? test + ':' + item.lang + ':' + item.attempt : undefined;
    try { revision = await session(approval); } catch {
      // A failed session lookup is neither a guest nor proof of ownership.
      return {origin,status:'failed'};
    }
    if (revision === undefined || read(test)?.completionId !== id) return changed();
    let result, proof;
    if (item.sealed) {
      if (!revision) { clear(); return changed(); }
      try { ({result,proof} = await unseal(item,revision)); }
      catch { clear(); return changed(); }
    } else if (origin === 'login') {
      result = item.result;
      if (revision) {
        if (!/^[\w-]{43}$/.test(item.attempt)) { clear(); return changed(); }
        proof = item.lang + ':' + item.attempt;
      }
    }
    if (!valid(result) || result.testId !== test || result.completionId !== id ||
        read(test)?.completionId !== id || version !== revision) {
      remove(test,id);
      return changed();
    }
    const slot = begin(result,item);
    if (!slot) return {origin,status:'stale'};
    if (!revision) {
      remove(test,id);
      return {origin,result,status:'cancelled'};
    }
    slot.revision = revision;
    slot.proof = proof;
    const response = await save(result);
    if (response.status === 'changed' || slots.get(test) !== slot) return changed();
    return {origin,result,...response};
  }
  function recheck() {
    // Let resume prove the login before accepting or rejecting a guest to
    // member transition. pageshow and focus can both fire before the app runs.
    if (version === null && [...slots.keys()].some(test => read(test)?.attempt)) return;
    if (version !== undefined || slots.size) session().catch(() => {});
  }
  try {
    const channel = new BroadcastChannel('moony-session');
    channel.onmessage = event => {
      if (event.data === 'invalidate' && version) clear();
      else recheck();
    };
  } catch { /* Recheck on foreground and before every save. */ }
  window.addEventListener('moony:logout',clear);
  window.addEventListener('pagehide',() => {
    // The first lookup might still be pending. Its response cannot identify
    // the viewer after navigation, even if no request error has arrived yet.
    if (version === undefined && slots.size) {
      generation++;
      for (const [test, slot] of slots) discard(test, slot.id);
      clearScreen();
      return;
    }
    if (!version) return;
    // Browser history must not paint another member's result before the
    // session check. Keep only the completion ID and a session-bound retry.
    generation++;
    for (const slot of slots.values()) slot.suspended = true;
    clearScreen();
  });
  window.addEventListener('focus',recheck);
  window.addEventListener('pageshow',recheck);
  document.addEventListener('visibilitychange',() => { if (!document.hidden) recheck(); });
  setInterval(() => { if (!document.hidden) recheck(); },60000);
  window.MoonyFaceResults = Object.freeze({createCompletionId, save, login, resume, discard, onClear});
})();
