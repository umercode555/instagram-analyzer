/* injected.js — runs in the page (MAIN world).
 * 1. Observes Instagram's own fetch/XHR traffic (never consumes or alters it).
 * 2. Extracts profile timeline posts + cursors with parser.js.
 * 3. Replays the OBSERVED timeline request with the next cursor (same session, same headers
 *    Instagram itself used). Auth material stays in this closure and is never posted anywhere.
 */
(function () {
  'use strict';
  const P = window.__IGA_PARSER__;
  if (!P || window.__IGA_INJECTED__) return;
  try { Object.defineProperty(window, '__IGA_INJECTED__', { value: true }); } catch (e) { return; }

  const CH = 'IGA_BRIDGE_V1';
  const MAX_BUFFER = 6000;
  const MAX_RETRY = 3;
  const MAX_EMPTY_PAGES = 3;
  const TEMPLATE_WAIT_MS = 90000;

  const templates = new Map();   // username -> {url, method, headers, body, kind}
  const cursors = new Map();     // username -> {next, hasNext}
  const buffer = new Map();      // username -> Map(shortcode -> post)
  const sigs = new Map();        // username -> Map(shortcode -> signature)
  let run = null;

  const origFetch = window.fetch;
  const XO = XMLHttpRequest.prototype;
  const origOpen = XO.open, origSend = XO.send, origSetHeader = XO.setRequestHeader;

  /* ---------- bridge ---------- */
  function send(type, payload) {
    try { window.postMessage({ channel: CH, dir: 'main', type: type, payload: payload }, location.origin); } catch (e) { /* ignore */ }
  }
  // Diagnostics: never includes header values, cookies, tokens or request body values.
  function log(level, msg, data) { send('log', { level: level, msg: String(msg).slice(0, 600), data: data === undefined ? null : data }); }
  function descUrl(u) {
    try { const x = new URL(u, location.href); const names = []; x.searchParams.forEach(function (_, k) { names.push(k); }); return x.pathname + (names.length ? ' ?' + names.join('&') : ''); } catch (e) { return String(u).slice(0, 80); }
  }
  function descBody(b) {
    if (b == null) return null;
    try {
      if (b.trim()[0] === '{') return 'json keys: ' + Object.keys(JSON.parse(b)).join(',');
      const ps = new URLSearchParams(b), names = [];
      ps.forEach(function (_, k) { names.push(k); });
      let v = '';
      if (ps.get('variables')) { try { v = ' | variables keys: ' + Object.keys(JSON.parse(ps.get('variables'))).join(','); } catch (e) { v = ' | variables unparsable'; } }
      return 'form keys: ' + names.join(',') + v;
    } catch (e) { return 'unparsable body'; }
  }
  window.addEventListener('error', function (ev) { if (ev && ev.filename && /injected\.js|parser\.js/.test(ev.filename)) log('error', 'uncaught: ' + ev.message, { line: ev.lineno }); });
  const USER_RE = /^[a-z0-9._]{1,30}$/;
  function validUser(u) { return typeof u === 'string' && USER_RE.test(u); }
  function currentUser() { return P.profileUsername(location.pathname); }

  window.addEventListener('message', function (e) {
    if (e.source !== window || e.origin !== location.origin) return;
    const d = e.data;
    if (!d || typeof d !== 'object' || d.channel !== CH || d.dir !== 'content') return;
    const pl = d.payload;
    if (!pl || typeof pl !== 'object') return;
    if (d.type === 'start') onStart(pl);
    else if (d.type === 'cancel') onCancel(pl);
    else if (d.type === 'sync') onSync(pl);
  });

  /* ---------- helpers ---------- */
  function interesting(u) {
    try {
      const x = new URL(u, location.href);
      return /(^|\.)instagram\.com$/.test(x.hostname) && /^\/(api\/v1\/|graphql\/|api\/graphql)/.test(x.pathname);
    } catch (e) { return false; }
  }
  function absUrl(u) { try { return new URL(u, location.href).toString(); } catch (e) { return String(u); } }
  function headersToObj(h) {
    const o = {};
    try {
      if (!h) return o;
      if (typeof h.forEach === 'function' && !Array.isArray(h)) h.forEach(function (v, k) { o[String(k).toLowerCase()] = String(v); });
      else if (Array.isArray(h)) h.forEach(function (kv) { if (kv && kv.length === 2) o[String(kv[0]).toLowerCase()] = String(kv[1]); });
      else Object.keys(h).forEach(function (k) { o[k.toLowerCase()] = String(h[k]); });
    } catch (e) { /* ignore */ }
    return o;
  }
  function bodyToString(b) {
    if (b == null) return null;
    if (typeof b === 'string') return b;
    if (typeof URLSearchParams !== 'undefined' && b instanceof URLSearchParams) return b.toString();
    return null;
  }
  function stripPrefix(t) { return t.replace(/^for\s*\(;;\);/, ''); }
  function sleep(ms, signal) {
    return new Promise(function (resolve, reject) {
      if (signal && signal.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
      const onAbort = function () { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')); };
      const t = setTimeout(function () { if (signal) signal.removeEventListener('abort', onAbort); resolve(); }, ms);
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  /* ---------- ingestion ---------- */
  function bufFor(u) {
    if (!buffer.has(u)) {
      if (buffer.size >= 3) buffer.delete(buffer.keys().next().value);
      buffer.set(u, new Map());
      sigs.set(u, new Map());
    }
    return buffer.get(u);
  }
  function signature(p) { return [p.likes, p.comments, p.views, p.shares, p.timestamp, p.thumbnailUrl ? 1 : 0, p.type].join('|'); }

  function emitPosts(username, posts, source, cursor) {
    for (let i = 0; i < posts.length; i += 50) {
      send('posts', { username: username, source: source, posts: posts.slice(i, i + 50), cursor: cursor || null });
    }
    if (!posts.length && cursor) send('posts', { username: username, source: source, posts: [], cursor: cursor });
  }

  const profileIds = new Map();
  let viewDbg = false, ignoredLogged = 0;

  /** Who was this request for? Read from the request itself (URL path or variables), never guessed. */
  function requestUser(url, body) {
    const out = {};
    try {
      const u = new URL(url, location.href);
      const m = /^\/api\/v1\/feed\/user\/([^/]+)\/(username\/)?/.exec(u.pathname);
      if (m) { if (m[2]) out.username = decodeURIComponent(m[1]).toLowerCase(); else out.id = m[1]; }
      let vars = null;
      const vq = u.searchParams.get('variables');
      if (vq) vars = JSON.parse(vq);
      else if (body) {
        if (body.trim()[0] === '{') { const o = JSON.parse(body); vars = typeof o.variables === 'string' ? JSON.parse(o.variables) : (o.variables || o); }
        else {
          const ps = new URLSearchParams(body);
          if (ps.get('variables')) vars = JSON.parse(ps.get('variables'));
          if (ps.get('target_user_id')) out.id = ps.get('target_user_id');
        }
      }
      if (vars && typeof vars === 'object') {
        if (typeof vars.username === 'string') out.username = vars.username.toLowerCase();
        const id = vars.id || vars.user_id || vars.target_user_id || vars.userID;
        if (id) out.id = String(id);
      }
    } catch (e) { /* unknown request shape */ }
    return out;
  }

  /** Parse a decoded JSON value. Returns {t, accepted} or null if it was not this profile's timeline.
   *  Every post in this profile's timeline belongs to it, including collab and pinned posts owned by other accounts. */
  function ingest(json, url, source, meta, reqMeta) {
    const uname = currentUser();
    if (!uname) return null;
    const t = P.extractTimeline(json, url, source === 'pagination' ? 'pagination' : 'profile_timeline');
    if (!t.isTimeline) return null;
    if (t.viewDebug && !viewDbg) { viewDbg = true; log('info', 'reel without view count; candidate fields', { fields: t.viewDebug }); }
    const rm = meta || reqMeta || null;
    const ru = requestUser(url, rm && rm.body);
    let why = null;
    if (ru.username && ru.username !== uname) why = 'request is for @' + ru.username;
    else if (ru.id && profileIds.get(uname) && profileIds.get(uname) !== ru.id) why = 'request is for another user id';
    else if (!ru.username && !ru.id) {
      const owners = t.posts.filter(function (p) { return p.username; });
      if (owners.length && !owners.some(function (p) { return p.username.toLowerCase() === uname; })) why = 'no post owned by @' + uname + ' and request user unknown';
    }
    if (why) {
      if (ignoredLogged++ < 5) log('info', 'ignored timeline response: ' + why);
      return null;
    }
    for (const p of t.posts) if (p.username && p.username.toLowerCase() === uname && p.userId) profileIds.set(uname, p.userId);
    if (!t.posts.length && source !== 'pagination') return null;
    const accepted = t.posts;
    for (const p of accepted) { p.owner = p.username && p.username.toLowerCase() !== uname ? p.username : null; p.username = uname; }

    const buf = bufFor(uname), sg = sigs.get(uname);
    const fresh = [];
    for (const p of accepted) {
      const sig = signature(p);
      if (sg.get(p.shortcode) === sig) continue;
      sg.set(p.shortcode, sig);
      buf.set(p.shortcode, buf.has(p.shortcode) ? P.mergePost(buf.get(p.shortcode), p) : p);
      fresh.push(buf.get(p.shortcode));
    }
    while (buf.size > MAX_BUFFER) buf.delete(buf.keys().next().value);

    const cur = { next: t.next, hasNext: t.hasNext };
    if (source === 'network') {
      cursors.set(uname, cur);
      if (meta && (t.next || t.hasNext !== null)) {
        const hadTpl = templates.has(uname);
        templates.set(uname, { url: meta.url, method: meta.method, headers: meta.headers, body: meta.body, kind: t.kind });
        if (!hadTpl) log('info', 'timeline request template captured', { kind: t.kind, method: meta.method, url: descUrl(meta.url), body: descBody(meta.body), headerNames: Object.keys(meta.headers || {}), nextCursor: t.next ? String(t.next).slice(0, 12) + '...' : null, hasNext: t.hasNext, posts: t.posts.length, requestUser: ru });
        if (run && !run.started && run.username === uname) { clearTimeout(run.waitTimer); startLoop(); }
      }
    }
    emitPosts(uname, fresh, source, cur);
    return { t: t, accepted: accepted, uname: uname };
  }

  function handleText(text, meta) {
    if (!text || text.length > 12e6) return;
    // cheap pre-filter: skip parsing anything that cannot be a profile timeline
    let hit = P.isRestTimelineUrl(meta.url);
    if (!hit) for (let i = 0; i < P.TIMELINE_KEYS.length; i++) if (text.indexOf(P.TIMELINE_KEYS[i]) !== -1) { hit = true; break; }
    if (!hit) return;
    text = stripPrefix(text);
    let json = null;
    try { json = JSON.parse(text); } catch (e) {
      // streamed / newline-delimited GraphQL payloads
      if (text.indexOf('\n') !== -1) {
        text.split('\n').forEach(function (line) {
          line = line.trim();
          if (!line || line[0] !== '{') return;
          try { ingest(JSON.parse(line), meta.url, 'network', meta); } catch (e2) { log('error', 'ingest(line) failed: ' + (e2 && e2.stack || e2)); }
        });
      }
      return;
    }
    try { ingest(json, meta.url, 'network', meta); } catch (e) { log('error', 'ingest failed: ' + (e && e.stack || e), { url: descUrl(meta.url) }); }
  }

  /* ---------- fetch interception ---------- */
  function wrappedFetch(input, init) {
    let meta = null;
    try {
      let url = null, method = 'GET', headers = {}, body = null, bodyP = null;
      if (typeof input === 'string' || (typeof URL !== 'undefined' && input instanceof URL)) url = String(input);
      else if (input && typeof input.url === 'string') {
        url = input.url; method = input.method || 'GET'; headers = headersToObj(input.headers);
        if (method !== 'GET' && method !== 'HEAD') bodyP = input.clone().text().catch(function () { return null; });
      }
      if (init) {
        if (init.method) method = init.method;
        if (init.headers) headers = Object.assign(headers, headersToObj(init.headers));
        if (init.body != null) body = bodyToString(init.body);
      }
      if (url && interesting(url)) meta = { url: absUrl(url), method: String(method).toUpperCase(), headers: headers, body: body, bodyP: bodyP };
    } catch (e) { meta = null; }
    const p = origFetch.apply(this, arguments);
    if (meta) {
      p.then(function (res) {
        try {
          const clone = res.clone();
          Promise.resolve(meta.bodyP).then(function (b) {
            if (b != null) meta.body = b;
            return clone.text();
          }).then(function (t) { handleText(t, meta); }).catch(function () { /* ignore */ });
        } catch (e) { /* ignore */ }
      }, function () { /* original promise rejection is handled by the caller */ });
    }
    return p;
  }
  try { Object.defineProperty(wrappedFetch, 'toString', { value: function () { return origFetch.toString(); } }); } catch (e) { /* ignore */ }
  window.fetch = wrappedFetch;

  /* ---------- XHR interception ---------- */
  const xhrMeta = new WeakMap();
  XO.open = function (method, url) {
    try { xhrMeta.set(this, { method: String(method || 'GET').toUpperCase(), url: absUrl(url), headers: {}, body: null }); } catch (e) { /* ignore */ }
    return origOpen.apply(this, arguments);
  };
  XO.setRequestHeader = function (k, v) {
    try { const m = xhrMeta.get(this); if (m) m.headers[String(k).toLowerCase()] = String(v); } catch (e) { /* ignore */ }
    return origSetHeader.apply(this, arguments);
  };
  XO.send = function (body) {
    try {
      const m = xhrMeta.get(this);
      if (m && interesting(m.url)) {
        m.body = bodyToString(body);
        const xhr = this;
        this.addEventListener('load', function () {
          try {
            let text = null;
            if (xhr.responseType === '' || xhr.responseType === 'text') text = xhr.responseText;
            else if (xhr.responseType === 'json' && xhr.response) text = JSON.stringify(xhr.response);
            if (text) handleText(text, m);
          } catch (e) { /* ignore */ }
        });
      }
    } catch (e) { /* ignore */ }
    return origSend.apply(this, arguments);
  };

  /* ---------- pagination (replays the observed request) ---------- */
  function setCursorInVars(v, cursor) {
    const KEYS = ['after', 'max_id', 'cursor', 'end_cursor'];
    let done = false;
    (function rec(o, d) {
      if (done || !o || typeof o !== 'object' || d > 4) return;
      const ks = Object.keys(o);
      for (let i = 0; i < ks.length; i++) {
        if (KEYS.indexOf(ks[i]) !== -1 && (o[ks[i]] === null || typeof o[ks[i]] === 'string')) { o[ks[i]] = cursor; done = true; return; }
      }
      for (let j = 0; j < ks.length; j++) if (o[ks[j]] && typeof o[ks[j]] === 'object') rec(o[ks[j]], d + 1);
    })(v, 0);
    if (!done) v.after = cursor;
    return v;
  }

  function buildRequest(tpl, cursor) {
    const u = new URL(tpl.url, location.href);
    let body = tpl.body;
    const method = tpl.method;
    const isGet = method === 'GET' || method === 'HEAD';
    if (tpl.kind === 'graphql') {
      if (isGet) {
        const v = u.searchParams.get('variables');
        if (!v) return null;
        u.searchParams.set('variables', JSON.stringify(setCursorInVars(JSON.parse(v), cursor)));
      } else {
        if (body == null) return null;
        if (body.trim()[0] === '{') {
          const o = JSON.parse(body);
          if (typeof o.variables === 'string') o.variables = JSON.stringify(setCursorInVars(JSON.parse(o.variables), cursor));
          else if (o.variables && typeof o.variables === 'object') setCursorInVars(o.variables, cursor);
          else return null;
          body = JSON.stringify(o);
        } else {
          const ps = new URLSearchParams(body);
          const v = ps.get('variables');
          if (!v) return null;
          ps.set('variables', JSON.stringify(setCursorInVars(JSON.parse(v), cursor)));
          body = ps.toString();
        }
      }
    } else if (isGet) {
      u.searchParams.set('max_id', cursor);
    } else {
      if (body == null) return null;
      if (body.trim()[0] === '{') { const o = JSON.parse(body); o.max_id = cursor; body = JSON.stringify(o); }
      else { const ps = new URLSearchParams(body); ps.set('max_id', cursor); body = ps.toString(); }
    }
    const headers = Object.assign({}, tpl.headers);
    if (!isGet && !headers['content-type']) headers['content-type'] = body && body.trim()[0] === '{' ? 'application/json' : 'application/x-www-form-urlencoded';
    return { url: u.toString(), init: { method: method, headers: headers, body: isGet ? undefined : body, credentials: 'include' } };
  }

  function classifyFailure(status, text) {
    let msg = '';
    try { const j = JSON.parse(stripPrefix(text)); msg = String((j && (j.message || j.error_type || j.status)) || ''); } catch (e) { msg = ''; }
    if (status === 429 || /wait a few minutes|rate.?limit|too many|try again later|spam/i.test(msg)) return 'rate_limited';
    if (status === 401 || /login_required|checkpoint|challenge|consent_required/i.test(msg)) return 'session_expired';
    if (status === 403) return /login|session/i.test(msg) ? 'session_expired' : 'rate_limited';
    return null;
  }

  async function paginate(r) {
    const username = r.username;
    const emit = function (state, extra) {
      send('status', Object.assign({ runId: r.id, username: username, state: state, count: r.seen.size }, extra || {}));
    };
    const bad = function (state, reason, extra) { log(state === 'error' ? 'error' : 'warn', 'run ended: ' + state + ' | ' + reason, extra || null); emit(state, extra); };
    const usedCursors = new Set();
    let pageNo = 0;
    log('info', 'run started', { limit: r.limit, known: r.seen.size, resume: !!r.resume });
    let cursor = r.resume || (cursors.get(username) || {}).next || null;
    let hasNext = r.resume ? true : (cursors.get(username) || {}).hasNext !== false;
    let emptyPages = 0, first = true;
    emit('running');
    try {
      for (;;) {
        if (r.cancelled) { emit('stopped'); return; }
        if (currentUser() !== username) { emit('profile_changed'); return; }
        if (r.limit > 0 && r.seen.size >= r.limit) { emit('done_limit', { cursor: { next: cursor, hasNext: hasNext } }); return; }
        if (!hasNext || !cursor || usedCursors.has(cursor)) { emit('done_end', { cursor: { next: null, hasNext: false } }); return; }
        usedCursors.add(cursor);
        const tpl = templates.get(username);
        if (!tpl) { bad('unsupported', 'no request template stored'); return; }
        if (!first) await sleep(1400 + Math.random() * 1100, r.ac.signal);
        first = false;

        let req;
        try { req = buildRequest(tpl, cursor); } catch (e) { req = null; }
        if (!req) { bad('unsupported', 'could not rebuild request: kind=' + tpl.kind + ' method=' + tpl.method + ' url=' + descUrl(tpl.url) + ' body=' + descBody(tpl.body)); return; }

        let res = null, text = '', attempt = 0;
        for (;;) {
          try {
            res = await origFetch.call(window, req.url, Object.assign({ signal: r.ac.signal }, req.init));
            text = await res.text();
          } catch (e) {
            if (r.cancelled || (e && e.name === 'AbortError')) { emit('stopped'); return; }
            res = null;
          }
          if (res && res.status === 429) { bad('rate_limited', 'HTTP 429'); return; }
          if (!res || res.status >= 500) {
            log('warn', 'transient failure, attempt ' + (attempt + 1) + ' status=' + (res ? res.status : 'network error'));
            if (++attempt > MAX_RETRY) { bad('error', 'network failure after retries', { message: 'Network failure after retries. Captured data preserved.' }); return; }
            await sleep(1500 * Math.pow(2, attempt), r.ac.signal);
            continue;
          }
          break;
        }
        if (!res.ok) {
          const cls = classifyFailure(res.status, text);
          if (cls) { bad(cls, 'HTTP ' + res.status + ' body: ' + text.slice(0, 300)); return; }
          if (res.status === 400 && r.resume && cursor === r.resume && !r.resumeFailed) {
            r.resumeFailed = true; r.resume = null;
            cursor = (cursors.get(username) || {}).next || null;
            hasNext = !!cursor; first = true;
            continue;
          }
          bad(res.status === 400 ? 'unsupported' : 'error', 'HTTP ' + res.status + ' for ' + descUrl(req.url) + ' body: ' + text.slice(0, 300), { message: 'HTTP ' + res.status });
          return;
        }
        let json;
        try { json = JSON.parse(stripPrefix(text)); } catch (e) { bad('unsupported', 'response not JSON: ' + text.slice(0, 200)); return; }
        if (json && json.status === 'fail') {
          const cls = classifyFailure(res.status, text);
          if (cls) { bad(cls, 'json status fail: ' + String(json.message || '').slice(0, 200)); return; }
          bad('error', 'json status fail: ' + String(json.message || ''), { message: String(json.message || 'Instagram returned a failure response.').slice(0, 200) });
          return;
        }
        const out = ingest(json, req.url, 'pagination', null, { body: req.init.body });
        if (!out) { bad('unsupported', 'response not recognized as this profile timeline. top keys: ' + Object.keys(json || {}).join(',') + ' | data keys: ' + Object.keys((json && json.data) || {}).join(',')); return; }
        pageNo++;
        log('info', 'page ' + pageNo + ' ok', { http: res.status, accepted: out.accepted.length, next: out.t.next ? String(out.t.next).slice(0, 12) + '...' : null, hasNext: out.t.hasNext, total: r.seen.size + out.accepted.length });
        out.accepted.forEach(function (p) { r.seen.add(p.shortcode); });
        emptyPages = out.accepted.length ? 0 : emptyPages + 1;
        cursor = out.t.next;
        hasNext = out.t.hasNext !== false && !!out.t.next;
        cursors.set(username, { next: out.t.next, hasNext: out.t.hasNext });
        if (emptyPages >= MAX_EMPTY_PAGES) { emit('done_end', { cursor: { next: cursor, hasNext: hasNext } }); return; }
        emit('running', { cursor: { next: cursor, hasNext: hasNext } });
      }
    } catch (e) {
      if (r.cancelled || (e && e.name === 'AbortError')) emit('stopped');
      else bad('error', 'exception: ' + (e && e.stack || e), { message: String(e && e.message || e).slice(0, 200) });
    }
  }

  function startLoop() {
    if (!run || run.started) return;
    const r = run;
    r.started = true;
    paginate(r).then(function () { if (run === r) run = null; }, function () { if (run === r) run = null; });
  }

  /* ---------- commands from the content script ---------- */
  function onStart(pl) {
    if (run) return;
    const username = pl.username;
    const limit = pl.limit;
    if (!validUser(username) || typeof pl.runId !== 'string' || pl.runId.length > 40) return;
    if (!Number.isInteger(limit) || limit < 0 || limit > 100000) return;
    if (currentUser() !== username) return;
    const have = Array.isArray(pl.have) ? pl.have.slice(0, 6000).filter(function (c) { return typeof c === 'string' && c.length < 30; }) : [];
    const seen = new Set(have);
    (buffer.get(username) || new Map()).forEach(function (_, k) { seen.add(k); });
    const resume = typeof pl.resumeCursor === 'string' && pl.resumeCursor.length > 0 && pl.resumeCursor.length < 600 ? pl.resumeCursor : null;
    run = { id: pl.runId, username: username, limit: limit, ac: new AbortController(), cancelled: false, started: false, seen: seen, resume: resume, waitTimer: null };
    if (!templates.has(username)) {
      log('info', 'no request template yet; waiting for Instagram own timeline request (scroll grid slightly)');
      send('status', { runId: run.id, username: username, state: 'waiting_template', count: seen.size });
      const mine = run;
      run.waitTimer = setTimeout(function () {
        if (run === mine && !mine.started) {
          log('warn', 'timed out waiting for a timeline request template');
          send('status', { runId: mine.id, username: username, state: 'unsupported', count: mine.seen.size });
          run = null;
        }
      }, TEMPLATE_WAIT_MS);
      return;
    }
    startLoop();
  }

  function onCancel() {
    if (!run) return;
    run.cancelled = true;
    try { run.ac.abort(); } catch (e) { /* ignore */ }
    clearTimeout(run.waitTimer);
    if (!run.started) { send('status', { runId: run.id, username: run.username, state: 'stopped', count: run.seen.size }); run = null; }
  }

  function onSync(pl) {
    const username = pl.username;
    if (!validUser(username)) return;
    const buf = buffer.get(username);
    const cur = cursors.get(username) || null;
    log('info', 'sync', { templateReady: templates.has(username), buffered: buf ? buf.size : 0, cursor: cur && cur.next ? String(cur.next).slice(0, 12) + '...' : null });
    send('state', { username: username, templateReady: templates.has(username), cursor: cur, running: !!run });
    if (buf && buf.size) emitPosts(username, Array.from(buf.values()), 'buffer', cur);
  }

  /* ---------- navigation signal ---------- */
  ['pushState', 'replaceState'].forEach(function (m) {
    const o = history[m];
    history[m] = function () {
      const r = o.apply(this, arguments);
      setTimeout(function () { send('nav', { path: location.pathname }); }, 0);
      return r;
    };
  });
  window.addEventListener('popstate', function () { send('nav', { path: location.pathname }); });

  send('ready', { v: 1 });
})();
