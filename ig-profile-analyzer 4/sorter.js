/* sorter.js — (1) pure sort modes over normalized posts, (2) in-place reordering of Instagram's
 * ORIGINAL profile grid. Existing thumbnail nodes are MOVED, never rebuilt. Captured posts that
 * Instagram has not rendered yet can optionally be added as thumbnails built from their captured
 * image URLs (marked data-iga-synthetic). */
(function (root) {
  'use strict';
  const NS = root.IGA = root.IGA || {};

  /* ======================= pure sorting ======================= */
  const MODE_LIST = [
    { key: 'mostLiked', label: 'Most Liked' },
    { key: 'leastLiked', label: 'Least Liked' },
    { key: 'mostViralReel', label: 'Most Viral Reel' },
    { key: 'mostComments', label: 'Most Comments' },
    { key: 'lowestComments', label: 'Zero / Low Comments' },
    { key: 'oldest', label: 'First-Ever / Oldest' },
    { key: 'newest', label: 'Default / Newest First' }
  ];

  function tieNewest(a, b) {
    const d = (b.timestamp || 0) - (a.timestamp || 0);
    return d !== 0 ? d : String(a.shortcode).localeCompare(String(b.shortcode));
  }
  // Known values first (ordered), unavailable (null) always after known values — never ranked as zero.
  function metricCmp(key, dir) {
    return function (a, b) {
      const x = a[key], y = b[key];
      if (x == null && y == null) return tieNewest(a, b);
      if (x == null) return 1;
      if (y == null) return -1;
      if (x !== y) return dir === 'desc' ? y - x : x - y;
      return tieNewest(a, b);
    };
  }
  function timeCmp(dir) {
    return function (a, b) {
      const x = a.timestamp, y = b.timestamp;
      if (x == null && y == null) return String(a.shortcode).localeCompare(String(b.shortcode));
      if (x == null) return 1;
      if (y == null) return -1;
      if (x !== y) return dir === 'asc' ? x - y : y - x;
      return String(a.shortcode).localeCompare(String(b.shortcode));
    };
  }

  /** Returns {mode, ordered, ranks:Map(shortcode->rank|null), rankedCount}. Input array is never mutated. */
  function sortPosts(posts, mode) {
    let list = posts.slice();
    let rankedFilter = null;
    switch (mode) {
      case 'mostLiked': list.sort(metricCmp('likes', 'desc')); break;
      case 'leastLiked': list.sort(metricCmp('likes', 'asc')); break;
      case 'mostComments': list.sort(metricCmp('comments', 'desc')); break;
      case 'lowestComments': list.sort(metricCmp('comments', 'asc')); break;
      case 'oldest': list.sort(timeCmp('asc')); break;
      case 'newest': list.sort(timeCmp('desc')); break;
      case 'mostViralReel': {
        rankedFilter = (p) => p.type === 'REEL' && p.views != null;
        const ranked = list.filter(rankedFilter).sort(metricCmp('views', 'desc'));
        const rest = list.filter((p) => !rankedFilter(p)).sort(timeCmp('desc'));
        list = ranked.concat(rest);
        break;
      }
      default: list.sort(timeCmp('desc'));
    }
    const ranks = new Map();
    let rankedCount = 0;
    list.forEach((p, i) => {
      if (rankedFilter && !rankedFilter(p)) ranks.set(p.shortcode, null);
      else { ranks.set(p.shortcode, i + 1); rankedCount++; }
    });
    return { mode: mode, ordered: list, ranks: ranks, rankedCount: rankedCount };
  }
  const api = {
    MODE_LIST, sortPosts,
    sortMostLiked: (p) => sortPosts(p, 'mostLiked'),
    sortLeastLiked: (p) => sortPosts(p, 'leastLiked'),
    sortMostViralReel: (p) => sortPosts(p, 'mostViralReel'),
    sortMostComments: (p) => sortPosts(p, 'mostComments'),
    sortLowestComments: (p) => sortPosts(p, 'lowestComments'),
    sortOldest: (p) => sortPosts(p, 'oldest'),
    sortNewest: (p) => sortPosts(p, 'newest')
  };

  /* ======================= grid view =======================
 * Instagram's React grid is virtualized/managed; moving its nodes fights React (slow, black screen).
 * So the sorted view is a CSS-grid mirror (#iga-grid) placed where the native grid is. The native grid
 * is only hidden via an attribute, never modified. "Restore native grid" removes the mirror. */
  const THUMB_SEL = 'a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"], a[href*="/tv/"]';
  const CODE_RE = /\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{5,24})(?:[/?#]|$)/;

  function codeOf(a) {
    const m = CODE_RE.exec(a.getAttribute('href') || '');
    return m ? m[1] : null;
  }
  function inMirror(el) { return !!(el.closest && el.closest('#iga-grid')); }
  function isThumb(a) {
    if (document.querySelector('main, [role="main"]') && !a.closest('main, [role="main"]')) return false;
    if (a.closest('nav, [role="navigation"], [role="dialog"]')) return false;
    if (!codeOf(a)) return false;
    return !!a.querySelector('img');
  }
  function commonRoot(anchors) {
    let r = anchors[0].parentElement;
    for (const a of anchors) { while (r && !r.contains(a)) r = r.parentElement; }
    return r;
  }

  function createGrid() {
    const st = { cells: new Map(), mirror: null, root: null, geom: null, obs: null, obsTarget: null, suppressed: false, timer: null, cb: null };

    function suppress(fn) {
      st.suppressed = true;
      try { return fn(); } finally {
        try { if (st.obs) st.obs.takeRecords(); } catch (e) { /* ignore */ }
        st.suppressed = false;
      }
    }
    function nativeAnchors() {
      const seen = new Set(), out = [];
      document.querySelectorAll(THUMB_SEL).forEach((a) => {
        if (inMirror(a) || !isThumb(a)) return;
        const c = codeOf(a);
        if (seen.has(c)) return;
        seen.add(c); out.push(a);
      });
      return out;
    }
    function measure(anchors) {
      const d = { cols: 3, gap: 2, ar: 4 / 3 };
      try {
        const r0 = anchors[0].getBoundingClientRect();
        if (r0.width < 50) return st.geom || d;
        let cols = 1;
        for (let i = 1; i < anchors.length; i++) { if (Math.abs(anchors[i].getBoundingClientRect().top - r0.top) < 2) cols++; else break; }
        d.cols = Math.min(6, Math.max(2, cols));
        if (cols > 1) d.gap = Math.round(anchors[1].getBoundingClientRect().left - r0.right);
        d.gap = Math.min(12, Math.max(0, d.gap));
        d.ar = Math.min(2, Math.max(0.5, r0.height / r0.width));
      } catch (e) { /* defaults */ }
      return d;
    }
    function makeCell(code, post, natA) {
      const a = document.createElement('a');
      a.className = 'iga-cell';
      a.setAttribute('href', (post && post.type === 'REEL' ? '/reel/' : '/p/') + code + '/');
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
      a.setAttribute('data-iga-code', code);
      const img = document.createElement('img');
      img.loading = 'lazy'; img.decoding = 'async'; img.alt = post && post.caption ? post.caption.slice(0, 100) : 'Instagram post';
      const natImg = natA && natA.querySelector('img');
      const srcs = [natImg && (natImg.currentSrc || natImg.src), post && post.thumbnailUrl].filter(Boolean);
      let i = 0;
      const next = () => { if (i < srcs.length) img.src = srcs[i++]; else a.classList.add('iga-nothumb'); };
      img.addEventListener('error', next);
      next();
      a.appendChild(img);
      return a;
    }

    /** Show the sorted view. */
    function applySort(result, fill) {
      return suppress(function () {
        const nat = nativeAnchors();
        const root = nat.length ? commonRoot(nat) : (st.root && st.root.isConnected ? st.root : null);
        if (!root || !root.parentNode) return { collected: result.ordered.length, rendered: 0, matched: 0, synthetic: 0, shown: 0, moved: 0, notShown: result.ordered.length, ok: false };
        if (!st.mirror || !st.mirror.isConnected) {
          if (!st.geom || nat.length) st.geom = measure(nat.length ? nat : []) ;
          st.mirror = document.createElement('div');
          st.mirror.id = 'iga-grid';
          root.parentNode.insertBefore(st.mirror, root);
        } else if (st.root && st.root !== root && st.root.isConnected) st.root.removeAttribute('data-iga-hidden');
        st.root = root;
        root.setAttribute('data-iga-hidden', '1');
        const g = st.geom || { cols: 3, gap: 2, ar: 4 / 3 };
        st.mirror.style.setProperty('--iga-cols', String(g.cols));
        st.mirror.style.setProperty('--iga-gap', g.gap + 'px');
        st.mirror.style.setProperty('--iga-ar', String(g.ar));

        const natByCode = new Map(nat.map((a, i) => [codeOf(a), { a: a, i: i }]));
        const frag = document.createDocumentFragment();
        const order = [];
        const seen = new Set();
        for (const p of result.ordered) {
          if (!fill && !natByCode.has(p.shortcode)) continue;
          order.push({ code: p.shortcode, post: p }); seen.add(p.shortcode);
        }
        for (const a of nat) { const c = codeOf(a); if (!seen.has(c)) order.push({ code: c, post: null }); }
        const keep = new Set();
        let moved = 0, synthetic = 0, matched = 0;
        order.forEach((o, idx) => {
          const n = natByCode.get(o.code);
          let cell = st.cells.get(o.code);
          if (!cell) { cell = makeCell(o.code, o.post, n && n.a); st.cells.set(o.code, cell); }
          keep.add(o.code);
          frag.appendChild(cell);
          if (n) { matched += o.post ? 1 : 0; if (n.i !== idx) moved++; } else synthetic++;
        });
        st.cells.forEach((_, code) => { if (!keep.has(code)) st.cells.delete(code); });
        st.mirror.replaceChildren(frag);
        return {
          collected: result.ordered.length, rendered: nat.length, matched: matched, synthetic: synthetic, shown: order.length,
          moved: moved, notShown: fill ? 0 : result.ordered.length - matched, ok: true
        };
      });
    }

    /** Bring Instagram's native grid back untouched. */
    function restore() {
      suppress(function () {
        document.querySelectorAll('[data-iga-hidden]').forEach((n) => n.removeAttribute('data-iga-hidden'));
        if (st.mirror && st.mirror.parentNode) st.mirror.parentNode.removeChild(st.mirror);
        st.mirror = null; st.cells.clear(); st.root = null;
      });
    }
    function reset() { restore(); st.geom = null; }
    function isActive() { return !!(st.mirror && st.mirror.isConnected); }
    function rootAlive() { return !st.root || st.root.isConnected; }
    function hasNewReal() {
      if (!isActive()) return false;
      return nativeAnchors().some((a) => !st.cells.has(codeOf(a)));
    }
    function thumbs() {
      if (isActive()) return Array.from(st.mirror.querySelectorAll('a.iga-cell'));
      return nativeAnchors();
    }
    function firstRoot() {
      const nat = nativeAnchors();
      return nat.length ? commonRoot(nat) : (st.root && st.root.isConnected ? st.root : null);
    }

    function relevant(records) {
      for (const r of records) {
        if (!r.addedNodes || !r.addedNodes.length) continue;
        const t = r.target;
        if (t && t.closest && t.closest('#iga-host, #iga-grid, #iga-diag')) continue;
        return true;
      }
      return false;
    }
    function observe(cb) {
      const target = document.querySelector('main, [role="main"]') || document.body;
      if (!target) return;
      if (st.obs && st.obsTarget === target) { st.cb = cb; return; }
      disconnect();
      st.cb = cb; st.obsTarget = target;
      st.obs = new MutationObserver(function (records) {
        if (st.suppressed || st.timer || !relevant(records)) return;
        st.timer = setTimeout(function () { st.timer = null; if (st.cb && !st.suppressed) st.cb(); }, 400);
      });
      st.obs.observe(target, { childList: true, subtree: true });
    }
    function disconnect() {
      if (st.obs) { try { st.obs.disconnect(); } catch (e) { /* ignore */ } }
      st.obs = null; st.obsTarget = null;
      if (st.timer) { clearTimeout(st.timer); st.timer = null; }
    }

    return { applySort, restore, reset, observe, disconnect, suppress, thumbs, hasNewReal, firstRoot, rootAlive, codeOf, isActive };
  }

  api.createGrid = createGrid;
  api.codeOf = codeOf;
  NS.Sorter = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
