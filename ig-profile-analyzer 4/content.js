/* content.js — isolated-world orchestrator.
 * Bridge (validated) ⇄ injected.js · storage · analytics · grid sorter · overlays · control bar. */
(function () {
  'use strict';
  const P = self.__IGA_PARSER__, NS = self.IGA;
  if (!P || !NS || !NS.UI || self.__IGA_CONTENT__) return;
  self.__IGA_CONTENT__ = true;

  const { Analytics: A, Sorter, Overlay, UI, Report } = NS;
  const CH = 'IGA_BRIDGE_V1';
  const grid = Sorter.createGrid();
  const LIMITS = { '200': 200, '500': 500, '1500': 1500, 'all': 0 };

  /* ---------------- diagnostic log ---------------- */
  const LOG = { items: [], errors: 0, timer: null };
  function ts() { const d = new Date(); return d.toTimeString().slice(0, 8) + '.' + String(d.getMilliseconds()).padStart(3, '0'); }
  function addLog(level, src, msg, data) {
    let line = '[' + ts() + '] ' + String(level).toUpperCase().padEnd(5) + ' ' + src + ': ' + String(msg).slice(0, 1500);
    if (data !== undefined && data !== null) { try { line += ' | ' + JSON.stringify(data).slice(0, 800); } catch (e) { /* ignore */ } }
    LOG.items.push(line);
    if (level === 'error') { LOG.errors++; if (S.prefs.collapsed.log) { S.prefs.collapsed.log = false; } }
    if (LOG.items.length > 500) LOG.items.splice(0, LOG.items.length - 500);
    if (!LOG.timer) LOG.timer = setTimeout(() => { LOG.timer = null; store.set('iga:log', LOG.items.slice(-300)); scheduleRender(); }, 1200);
  }
  window.addEventListener('error', (ev) => {
    if (ev && ev.filename && ev.filename.indexOf('chrome-extension://') === 0) addLog('error', 'window', ev.message, { file: ev.filename.split('/').pop(), line: ev.lineno, col: ev.colno, stack: ev.error && ev.error.stack && ev.error.stack.slice(0, 500) });
  });
  window.addEventListener('unhandledrejection', (ev) => {
    const st = ev && ev.reason && ev.reason.stack;
    if (st && st.indexOf('chrome-extension://') !== -1) addLog('error', 'promise', String(ev.reason && ev.reason.message || ev.reason), { stack: st.slice(0, 500) });
  });
  function describeEl(el) {
    if (!el) return 'null';
    const parts = [];
    for (let n = el, i = 0; n && i < 4; n = n.parentElement, i++) parts.push(n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') + (n.className && typeof n.className === 'string' ? '.' + n.className.trim().split(/\s+/).slice(0, 2).join('.') : ''));
    return parts.join(' < ');
  }
  function diagnostics() {
    const out = [];
    const add = (k, v) => out.push(k + ': ' + v);
    let ver = '?'; try { ver = chrome.runtime.getManifest().version; } catch (e) { /* ignore */ }
    out.push('=== IG PROFILE ANALYZER DIAGNOSTICS ===');
    add('Extension version', ver); add('Time', new Date().toString()); add('User agent', navigator.userAgent);
    add('Page path', location.pathname); add('Username', S.username); add('Viewport', window.innerWidth + 'x' + window.innerHeight);
    add('Run state', S.run.state + ' | ' + S.run.message);
    add('Captured posts', S.posts.size); add('Timeline end reached', S.profile.endReached);
    add('Resume cursor', S.profile.cursor ? S.profile.cursor.slice(0, 12) + '...' : 'none');
    add('Fetch limit', S.prefs.limit); add('Fill grid', S.prefs.fill); add('Sort mode', S.sortMode || 'native');
    add('Grid stats', JSON.stringify(S.gridStats));
    try {
      const th = grid.thumbs(); const r = grid.firstRoot();
      add('Rendered thumbnails (incl. added)', th.length);
      add('Grid root', describeEl(r)); add('Grid root child count', r ? r.children.length : 'n/a');
      add('First thumbnail', th[0] ? describeEl(th[0]) + ' href=' + th[0].getAttribute('href') : 'none');
      add('Control bar mounted', UI.isMounted()); add('Control bar parent', UI.host ? describeEl(UI.host.parentElement) : 'n/a');
      add('main present', !!document.querySelector('main')); add('tablist present', !!document.querySelector('main [role="tablist"]'));
      add('Embedded JSON scripts', document.querySelectorAll('script[type="application/json"]').length);
    } catch (e) { out.push('diagnostics error: ' + e.message); }
    try { const sm = summary(); add('Coverage', JSON.stringify(sm.coverage)); } catch (e) { /* ignore */ }
    out.push('=== EVENT LOG (oldest first) ===');
    return out.join('\n');
  }
  function getLogText() { return diagnostics() + '\n' + (LOG.items.length ? LOG.items.join('\n') : '(no events yet)') + '\n=== END ==='; }

  const S = {
    username: null, path: null, posts: new Map(), ver: 0,
    prefs: { limit: '200', fill: true, chartMode: 'monthly', collapsed: { analytics: false, chart: true, log: true } },
    run: { state: 'idle', message: '', runId: null },
    profile: { collectedAt: null, endReached: false, cursor: null, lastStatus: '', lastLimit: '200' },
    sortMode: null, ranks: null, gridStats: null, clearArmed: false, clearTimer: null,
    setupAt: 0, summary: null, summaryVer: -1, renderQueued: false, persistTimer: null, loaded: false
  };

  /* ---------------- storage ---------------- */
  const store = {
    get(key) { return new Promise((res) => { try { chrome.storage.local.get(key, (o) => res(o && o[key])); } catch (e) { res(null); } }); },
    set(key, val) { try { chrome.storage.local.set({ [key]: val }); } catch (e) { /* extension reloaded */ } },
    del(key) { try { chrome.storage.local.remove(key); } catch (e) { /* ignore */ } }
  };
  const pKey = (u) => 'iga:p:' + u;

  function persistSoon() {
    if (S.persistTimer) return;
    S.persistTimer = setTimeout(() => {
      S.persistTimer = null;
      if (!S.username) return;
      store.set(pKey(S.username), {
        v: 1, username: S.username, posts: Array.from(S.posts.values()),
        collectedAt: S.profile.collectedAt, endReached: S.profile.endReached, cursor: S.profile.cursor,
        lastStatus: S.profile.lastStatus, lastLimit: S.profile.lastLimit
      });
    }, 1500);
  }
  function savePrefs() { store.set('iga:prefs', S.prefs); }

  /* ---------------- bridge ---------------- */
  function sendMain(type, payload) {
    try { window.postMessage({ channel: CH, dir: 'content', type: type, payload: payload }, location.origin); } catch (e) { /* ignore */ }
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const d = e.data;
    if (!d || typeof d !== 'object' || d.channel !== CH || d.dir !== 'main' || typeof d.type !== 'string') return;
    const pl = d.payload;
    if (!pl || typeof pl !== 'object') return;
    try {
      if (d.type === 'posts') onPosts(pl);
      else if (d.type === 'status') onStatus(pl);
      else if (d.type === 'state') onState(pl);
      else if (d.type === 'ready') { if (S.username) sendMain('sync', { username: S.username }); }
      else if (d.type === 'nav') tick();
      else if (d.type === 'log') onLog(pl);
    } catch (err) { addLog('error', 'bridge', 'handler failed for "' + d.type + '": ' + (err && err.stack || err)); }
  });

  function onLog(pl) {
    const lv = pl.level === 'error' ? 'error' : pl.level === 'warn' ? 'warn' : 'info';
    addLog(lv, 'page', typeof pl.msg === 'string' ? pl.msg : '', pl.data && typeof pl.data === 'object' ? pl.data : null);
  }

  function onPosts(pl) {
    if (typeof pl.username !== 'string' || pl.username !== S.username) return;
    if (!Array.isArray(pl.posts) || pl.posts.length > 100) return;
    const clean = [];
    for (const raw of pl.posts) { const v = P.validatePost(raw); if (v) clean.push(v); }
    addPosts(clean);
    if (pl.cursor && typeof pl.cursor === 'object') {
      if (pl.cursor.hasNext === false) S.profile.endReached = true;
      else if (pl.cursor.hasNext === true) S.profile.endReached = false;
      if (typeof pl.cursor.next === 'string' && pl.cursor.next.length < 600) S.profile.cursor = pl.cursor.next;
    }
  }

  const STATE_MSG = {
    waiting_template: "Waiting for Instagram's own timeline request. Scroll down a little (one batch only) to begin.",
    done_end: 'Reached the end of the accessible timeline.',
    stopped: 'Collection stopped by user.',
    rate_limited: 'Instagram rate limit detected. Collection has been paused. Your captured data has been preserved.',
    session_expired: 'Instagram session expired or login required. Your captured data has been preserved.',
    unsupported: 'Pagination unavailable. Using captured network history.',
    profile_changed: 'Profile changed. Collection cancelled.'
  };

  function runMessage(state, count, extra) {
    const limit = LIMITS[S.prefs.limit];
    const n = A.fmtNum(count);
    if (state === 'running') return limit ? 'Collected ' + n + ' / ' + A.fmtNum(limit) + ' posts' : 'Collected ' + n + ' posts \u2014 continuing...';
    if (state === 'done_limit') return 'Collected ' + n + ' / ' + A.fmtNum(limit) + ' posts. Limit reached.';
    if (state === 'done_end') return STATE_MSG.done_end + (limit && count < limit ? ' Only ' + n + ' posts were accessible.' : ' ' + n + ' posts captured.');
    if (state === 'error') return (extra && extra.message) || 'Collection failed. Captured data preserved.';
    return STATE_MSG[state] || '';
  }

  function onStatus(pl) {
    if (pl.username !== S.username || typeof pl.state !== 'string') return;
    if (S.run.runId && pl.runId !== S.run.runId) return;
    if (!S.run.runId && (pl.state === 'running' || pl.state === 'waiting_template')) return;
    const count = Number.isFinite(pl.count) ? pl.count : S.posts.size;
    const state = pl.state;
    addLog('info', 'status', state + ' count=' + count);
    S.run.state = state;
    S.run.message = runMessage(state, S.posts.size || count, pl);
    if (pl.cursor && typeof pl.cursor === 'object') {
      if (pl.cursor.hasNext === false) S.profile.endReached = true;
      if (typeof pl.cursor.next === 'string' && pl.cursor.next.length < 600) S.profile.cursor = pl.cursor.next;
    }
    const terminal = !(state === 'running' || state === 'waiting_template');
    if (terminal) {
      S.profile.collectedAt = Date.now();
      S.profile.lastStatus = S.run.message;
      S.run.runId = null;
      persistSoon();
    }
    scheduleRender();
  }
  function onState() { /* informational */ }

  /* ---------------- data ---------------- */
  function addPosts(list) {
    let changed = false;
    for (const p of list) {
      p.username = S.username;
      const old = S.posts.get(p.shortcode);
      S.posts.set(p.shortcode, old ? P.mergePost(old, p) : p);
      changed = true;
    }
    if (!changed) return;
    S.ver++;
    if (!S.profile.collectedAt) S.profile.collectedAt = Date.now();
    persistSoon();
    try { chrome.runtime.sendMessage({ type: 'iga_badge', count: S.posts.size }); } catch (e) { /* ignore */ }
    if (S.run.state === 'running' || S.run.state === 'waiting_template') S.run.message = runMessage('running', S.posts.size);
    scheduleRender();
    scheduleGridSync();
  }

  function scanEmbedded() {
    if (!S.username) return;
    document.querySelectorAll('script[type="application/json"]').forEach((sc) => {
      const t = sc.textContent;
      if (!t || t.length > 8e6) return;
      if (t.indexOf('xdt_api__v1__feed__user_timeline_graphql_connection') === -1 && t.indexOf('edge_owner_to_timeline_media') === -1) return;
      try {
        const out = P.extractTimeline(JSON.parse(t), '', 'embedded_json');
        if (out.isTimeline && out.posts.length) {
          addPosts(out.posts.map((p) => P.validatePost(p)).filter(Boolean));
        }
      } catch (e) { /* not parseable, ignore */ }
    });
  }

  function summary() {
    if (S.summaryVer !== S.ver || !S.summary) {
      S.summary = A.summarize(Array.from(S.posts.values()), { complete: S.profile.endReached });
      S.summaryVer = S.ver;
    }
    return S.summary;
  }

  /* ---------------- grid ---------------- */
  let syncQueued = false;
  function scheduleGridSync() {
    if (syncQueued) return;
    syncQueued = true;
    setTimeout(() => { syncQueued = false; gridSync(); }, 250);
  }

  function refreshOverlays() {
    if (!S.username) return;
    grid.suppress(() => {
      const anchors = grid.thumbs();
      anchors.forEach((a, i) => {
        const code = Sorter.codeOf(a);
        const post = S.posts.get(code) || null;
        let rank = null;
        if (post) rank = S.sortMode && S.ranks ? (S.ranks.has(code) ? S.ranks.get(code) : null) : i + 1;
        Overlay.attach(a, post, rank);
      });
    });
  }

  function gridInfoText() {
    const g = S.gridStats;
    if (!S.sortMode || !g) {
      const n = grid.thumbs().length;
      return S.posts.size ? 'Native grid: ' + n + ' thumbnails rendered \u00B7 ' + A.fmtNum(S.posts.size) + ' captured posts. Overlays show captured data.' : '';
    }
    if (!g.ok) return 'Instagram has not rendered the grid yet. Wait a moment, then sort again.';
    let t = 'Sorted view: ' + A.fmtNum(g.shown) + ' shown \u00B7 captured ' + A.fmtNum(g.collected) + ' \u00B7 Instagram-rendered ' + A.fmtNum(g.rendered) + ' \u00B7 repositioned ' + A.fmtNum(g.moved);
    if (g.synthetic) t += ' \u00B7 added from captured thumbnails ' + A.fmtNum(g.synthetic);
    if (g.notShown) t += ' \u00B7 hidden (not rendered natively) ' + A.fmtNum(g.notShown);
    return t + '. Native grid is hidden, not modified.';
  }

  function applyCurrentSort() {
    if (!S.sortMode) return;
    const res = Sorter.sortPosts(Array.from(S.posts.values()), S.sortMode);
    S.ranks = res.ranks;
    S.gridStats = grid.applySort(res, S.prefs.fill);
    addLog('info', 'grid', 'sort ' + S.sortMode, S.gridStats);
    refreshOverlays();
  }

  function gridSync() {
    if (!S.username) return;
    try {
      if (S.sortMode && S.posts.size) {
        if (!grid.rootAlive()) { grid.restore(); applyCurrentSort(); }
        else if (grid.hasNewReal() || (S.gridStats && S.gridStats.collected !== S.posts.size)) applyCurrentSort();
      }
      refreshOverlays();
      ensureObserver();
      scheduleRender();
    } catch (e) { addLog('error', 'gridSync', e && e.stack || e); }
  }

  function ensureObserver() { grid.observe(() => scheduleGridSync()); }

  /* ---------------- actions ---------------- */
  const H = {
    onCollect() {
      if (S.run.state === 'running' || S.run.state === 'waiting_template') return;
      scanEmbedded();
      addLog('info', 'ui', 'Collect clicked', { limit: S.prefs.limit, known: S.posts.size });
      const runId = Math.random().toString(36).slice(2) + Date.now().toString(36);
      S.run = { state: 'running', message: 'Starting collection...', runId: runId };
      S.profile.lastLimit = S.prefs.limit;
      sendMain('start', {
        runId: runId, username: S.username, limit: LIMITS[S.prefs.limit],
        have: Array.from(S.posts.keys()).slice(0, 6000), resumeCursor: S.profile.cursor && !S.profile.endReached ? S.profile.cursor : null
      });
      scheduleRender();
    },
    onStop() {
      sendMain('cancel', { runId: S.run.runId });
      S.run.state = 'stopped'; S.run.message = STATE_MSG.stopped; S.run.runId = null;
      scheduleRender();
    },
    onLimit(v) { if (LIMITS[v] === undefined) return; S.prefs.limit = v; savePrefs(); scheduleRender(); },
    onSort(mode) {
      if (!S.posts.size) return;
      S.sortMode = mode;
      applyCurrentSort();
      scheduleRender();
    },
    onRestore() {
      grid.restore();
      S.sortMode = null; S.ranks = null; S.gridStats = null;
      refreshOverlays();
      scheduleRender();
    },
    onFill(v) { S.prefs.fill = !!v; savePrefs(); if (S.sortMode) applyCurrentSort(); scheduleRender(); },
    onChartMode(m) { S.prefs.chartMode = m === 'weekly' ? 'weekly' : 'monthly'; savePrefs(); scheduleRender(); },
    onCollapse(name, closed) { if (name in S.prefs.collapsed) { S.prefs.collapsed[name] = !!closed; savePrefs(); scheduleRender(); } },
    onOpenLog() { S.prefs.collapsed.log = false; scheduleRender(); },
    getLog() { return getLogText(); },
    onClearLog() { LOG.items = []; LOG.errors = 0; store.del('iga:log'); scheduleRender(); },
    onClear() {
      if (!S.clearArmed) {
        S.clearArmed = true;
        clearTimeout(S.clearTimer);
        S.clearTimer = setTimeout(() => { S.clearArmed = false; scheduleRender(); }, 3500);
        scheduleRender();
        return;
      }
      S.clearArmed = false;
      sendMain('cancel', { runId: S.run.runId });
      grid.restore();
      Overlay.clearAll();
      S.posts.clear(); S.ver++; S.sortMode = null; S.ranks = null; S.gridStats = null;
      S.profile = { collectedAt: null, endReached: false, cursor: null, lastStatus: '', lastLimit: S.prefs.limit };
      S.run = { state: 'idle', message: 'Profile data cleared.', runId: null };
      store.del(pKey(S.username));
      try { chrome.runtime.sendMessage({ type: 'iga_badge', count: 0 }); } catch (e) { /* ignore */ }
      scheduleRender();
    },
    onReport() {
      if (!S.posts.size) return;
      const posts = Array.from(S.posts.values());
      const text = Report.build({
        username: S.username, posts: posts, summary: summary(), collectedAt: S.profile.collectedAt,
        statusText: S.profile.lastStatus || S.run.message || 'N/A', endReached: S.profile.endReached,
        generatedAt: new Date(), limitLabel: S.profile.lastLimit === 'all' ? 'All Available' : A.fmtNum(Number(S.profile.lastLimit)) + ' posts'
      });
      const d = new Date();
      const stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') + '-' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0');
      const filename = 'ig-analysis-' + S.username + '-' + stamp + '.txt';
      try {
        const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
        const a = document.createElement('a');
        a.href = url; a.download = filename; a.style.display = 'none';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      } catch (e) {
        try { chrome.runtime.sendMessage({ type: 'iga_download', filename: filename, text: text }); } catch (e2) { /* ignore */ }
      }
    }
  };
  Object.keys(H).forEach((k) => {
    const fn = H[k];
    H[k] = function () { try { return fn.apply(this, arguments); } catch (e) { addLog('error', 'ui:' + k, e && e.stack || e); } };
  });
  UI.init(H);

  /* ---------------- render ---------------- */
  function scheduleRender() {
    if (S.renderQueued) return;
    S.renderQueued = true;
    requestAnimationFrame(() => {
      S.renderQueued = false;
      if (!S.username || !UI.isMounted()) return;
      try {
        UI.render({
          username: S.username, run: S.run, total: S.posts.size, limit: S.prefs.limit, lastCollected: S.profile.collectedAt,
          sortMode: S.sortMode, summary: summary(), summaryKey: S.summaryVer + ':' + S.profile.endReached,
          gridInfo: gridInfoText(), gridActive: grid.isActive(), fill: S.prefs.fill, chartMode: S.prefs.chartMode,
          collapsed: S.prefs.collapsed, clearArmed: S.clearArmed, endReached: S.profile.endReached,
          logCount: LOG.items.length, logErrors: LOG.errors
        });
      } catch (e) { addLog('error', 'render', e && e.stack || e); }
    });
  }

  /* ---------------- mounting ---------------- */
  function isRowOrGrid(el) {
    try {
      const cs = getComputedStyle(el);
      return cs.display === 'grid' || cs.display === 'inline-grid' || ((cs.display === 'flex' || cs.display === 'inline-flex') && cs.flexDirection.indexOf('row') === 0);
    } catch (e) { return false; }
  }
  function findMountRef() {
    const main = document.querySelector('main, [role="main"]') || document.body;
    if (!main) return null;
    const rootEl = grid.firstRoot();
    if (rootEl && rootEl.parentElement) {
      let ref = rootEl;
      while (ref.parentElement && ref.parentElement !== main && isRowOrGrid(ref.parentElement)) ref = ref.parentElement;
      if (ref.parentElement) return { parent: ref.parentElement, before: ref };
    }
    const tl = main.querySelector('[role="tablist"]');
    if (tl && tl.parentElement) return { parent: tl.parentElement, before: tl.nextSibling };
    if (Date.now() - S.setupAt > 3500) {
      const header = main.querySelector('header');
      if (header && header.parentElement) return { parent: header.parentElement, before: header.nextSibling };
      return { parent: main, before: main.firstChild };
    }
    return null;
  }

  function floatBar() {
    if (!UI.host) UI.build();
    UI.host.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);width:min(980px,96vw);max-height:85vh;overflow:auto;z-index:2147483000;margin:0';
    UI.host.setAttribute('data-floating', '1');
    if (!UI.isMounted()) document.body.appendChild(UI.host);
    addLog('warn', 'ui', 'inline mount point not found; showing floating control bar');
    scheduleRender();
  }
  function ensureMounted() {
    if (!S.username) return;
    if (UI.isMounted()) {
      if (UI.host.getAttribute('data-floating')) {
        const r = findMountRef();
        if (r && r.before && r.before.isConnected && r.parent !== document.body) {
          UI.host.removeAttribute('data-floating'); UI.host.style.cssText = '';
          if (UI.mount(r)) addLog('info', 'ui', 'moved control bar inline above grid');
        }
      }
      return;
    }
    const ref = findMountRef();
    if (!ref && Date.now() - S.setupAt > 5000) { floatBar(); return; }
    if (ref && UI.mount(ref)) { addLog('info', 'ui', 'control bar mounted above ' + describeEl(ref.before) + ' in ' + describeEl(ref.parent)); scheduleRender(); }
    else if (!ref && Date.now() - S.setupAt > 4000 && !S.warnedMount) { S.warnedMount = true; addLog('warn', 'ui', 'no mount point found (grid/tablist/header/main missing)'); }
  }

  /* ---------------- lifecycle ---------------- */
  function teardown() {
    if (S.run.state === 'running' || S.run.state === 'waiting_template') sendMain('cancel', { runId: S.run.runId });
    try { grid.disconnect(); } catch (e) { /* ignore */ }
    try { grid.restore(); } catch (e) { grid.reset(); }
    try { Overlay.clearAll(); } catch (e) { /* ignore */ }
    UI.unmount();
    try { chrome.runtime.sendMessage({ type: 'iga_badge', count: 0 }); } catch (e) { /* ignore */ }
  }

  async function setup(username) {
    S.username = username;
    S.posts = new Map(); S.ver++; S.sortMode = null; S.ranks = null; S.gridStats = null; S.loaded = false;
    S.run = { state: 'idle', message: '', runId: null };
    S.profile = { collectedAt: null, endReached: false, cursor: null, lastStatus: '', lastLimit: S.prefs.limit };
    S.setupAt = Date.now(); S.warnedMount = false;
    addLog('info', 'setup', 'profile ' + username + ' at ' + location.pathname);
    const saved = await store.get(pKey(username));
    if (S.username !== username) return;
    if (saved && Array.isArray(saved.posts)) {
      for (const raw of saved.posts) { const v = P.validatePost(raw); if (v) S.posts.set(v.shortcode, v); }
      S.profile.collectedAt = saved.collectedAt || null;
      S.profile.endReached = !!saved.endReached;
      S.profile.cursor = typeof saved.cursor === 'string' ? saved.cursor : null;
      S.profile.lastStatus = saved.lastStatus || '';
      S.profile.lastLimit = saved.lastLimit || S.prefs.limit;
      S.ver++;
      if (S.posts.size) {
        S.run.message = 'Loaded ' + A.fmtNum(S.posts.size) + ' stored posts. ' + (S.profile.lastStatus || '');
        try { chrome.runtime.sendMessage({ type: 'iga_badge', count: S.posts.size }); } catch (e) { /* ignore */ }
      }
    }
    S.loaded = true;
    sendMain('sync', { username: username });
    scanEmbedded();
    setTimeout(scanEmbedded, 1500);
    scheduleRender();
    scheduleGridSync();
  }

  function tick() {
    try {
      const u = P.profileUsername(location.pathname);
      const key = u ? location.pathname : null;
      if (key !== S.path) {
        const prevUser = S.username;
        S.path = key;
        if (prevUser) { teardown(); S.username = null; }
        if (u) setup(u);
        return;
      }
      if (!S.username || !document.body) return;
      ensureMounted();
      if (UI.isMounted()) { ensureObserver(); }
      if (S.loaded && S.posts.size && S.sortMode && grid.hasNewReal()) scheduleGridSync();
    } catch (e) { addLog('error', 'tick', e && e.stack || e); }
  }

  try {
    chrome.runtime.onMessage.addListener((msg, _s, reply) => {
      if (msg && msg.type === 'iga_focus') {
        addLog('info', 'ui', 'toolbar icon clicked', { username: S.username, mounted: UI.isMounted() });
        if (!S.username) { reply({ ok: false, reason: 'not a profile page' }); return; }
        if (!UI.isMounted()) floatBar();
        S.prefs.collapsed.log = false;
        scheduleRender();
        try { UI.host.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { /* ignore */ }
        reply({ ok: true });
      }
    });
  } catch (e) { /* ignore */ }
  addLog('info', 'content', 'content script loaded at ' + location.pathname);

  function boot() {
    store.get('iga:log').then((l) => { if (Array.isArray(l)) LOG.items = l.filter((x) => typeof x === 'string').slice(-300).concat('--- page reloaded ---'); });
    store.get('iga:prefs').then((p) => {
      if (p && typeof p === 'object') {
        if (LIMITS[p.limit] !== undefined) S.prefs.limit = p.limit;
        if (typeof p.fill === 'boolean') S.prefs.fill = p.fill;
        if (p.chartMode === 'weekly' || p.chartMode === 'monthly') S.prefs.chartMode = p.chartMode;
        if (p.collapsed && typeof p.collapsed === 'object') {
          S.prefs.collapsed.analytics = !!p.collapsed.analytics;
          S.prefs.collapsed.chart = p.collapsed.chart !== false;
          S.prefs.collapsed.log = p.collapsed.log !== false;
        }
      }
      tick();
      setInterval(tick, 900);
    });
  }

  // Start listening for bridge messages immediately (document_start); build DOM once it exists.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
