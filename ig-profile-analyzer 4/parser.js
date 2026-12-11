/* parser.js — centralized, defensive normalization of Instagram timeline responses.
 * Loaded in BOTH worlds (MAIN for interception/pagination, isolated for storage/UI). */
(function (root) {
  'use strict';

  const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const TIMELINE_KEYS = [
    'xdt_api__v1__feed__user_timeline_graphql_connection',
    'edge_owner_to_timeline_media',
    'xdt_api__v1__clips__user__connection_v2',
    'edge_felix_video_timeline'
  ];
  const MAX_DEPTH = 16;
  const MAX_NODES = 80000;
  const TYPES = ['REEL', 'CAROUSEL', 'PHOTO', 'UNKNOWN'];
  const REST_TIMELINE_PATH = /^\/api\/v1\/(?:feed\/user\/[^/]+(?:\/username)?|clips\/user)\/?$/;
  const RESERVED = new Set(['explore', 'reels', 'reel', 'p', 'tv', 'stories', 'direct', 'accounts', 'about', 'legal',
    'developers', 'directory', 'web', 'api', 'challenge', 'emails', 'nametag', 'session', 'oauth', 'privacy', 'terms',
    'press', 'download', 'lite', 'graphql', 'ajax', 'static', 'video', 'video_feed', 'tags', 'locations', 'topics',
    'notifications', 'your_activity', 'ads', 'business', 'create', 'settings', 'login', 'signup']);

  function pad(n) { return String(n).padStart(2, '0'); }

  function toNum(v) {
    if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.floor(v) : null;
    if (typeof v === 'string' && /^\d{1,15}$/.test(v.trim())) return Number(v.trim());
    return null;
  }
  function firstNum(list) {
    for (const v of list) { const n = toNum(v); if (n !== null) return n; }
    return null;
  }

  function pkToShortcode(pk) {
    try {
      let n = BigInt(pk);
      if (n <= 0n) return null;
      let s = '';
      while (n > 0n) { s = ALPHA[Number(n % 64n)] + s; n /= 64n; }
      return s;
    } catch (e) { return null; }
  }

  // Returns Unix seconds. Handles seconds, milliseconds and microseconds.
  function normalizeTs(v) {
    let n = toNum(v);
    if (n === null || n === 0) return null;
    if (n > 1e14) n = Math.floor(n / 1e6);
    else if (n > 1e11) n = Math.floor(n / 1e3);
    const min = 1262304000; // 2010-01-01
    const max = Math.floor(Date.now() / 1000) + 86400;
    return n >= min && n <= max ? n : null;
  }

  function formatDateTime(ts) {
    if (ts == null) return null;
    const d = new Date(ts * 1000);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function classify(n) {
    const tn = String(n.__typename || '');
    const pt = n.product_type;
    const mt = n.media_type;
    if (pt === 'clips' || pt === 'reels') return 'REEL';
    if (mt === 8 || n.carousel_media || n.edge_sidecar_to_children || n.sidecar_children || /Sidecar/i.test(tn) ||
      (toNum(n.carousel_media_count) || 0) > 1 || pt === 'carousel_container') return 'CAROUSEL';
    if (mt === 2 || n.is_video === true || /Video/i.test(tn) || pt === 'igtv') return 'REEL';
    if (mt === 1 || n.is_video === false || /Image/i.test(tn)) return 'PHOTO';
    return 'UNKNOWN';
  }

  function captionOf(n) {
    let c = null;
    if (n.caption) {
      if (typeof n.caption === 'string') c = n.caption;
      else if (typeof n.caption.text === 'string') c = n.caption.text;
    }
    if (c == null) {
      const e = n.edge_media_to_caption && n.edge_media_to_caption.edges;
      if (Array.isArray(e) && e[0] && e[0].node && typeof e[0].node.text === 'string') c = e[0].node.text;
    }
    return c == null ? null : c.slice(0, 600);
  }

  function thumbOf(n) {
    const pickFrom = (cands) => {
      if (!Array.isArray(cands)) return null;
      const valid = cands.filter((c) => c && typeof c.url === 'string');
      if (!valid.length) return null;
      const big = valid.filter((c) => (c.width || 0) >= 320).sort((a, b) => (a.width || 0) - (b.width || 0));
      return (big[0] || valid.slice().sort((a, b) => (b.width || 0) - (a.width || 0))[0]).url;
    };
    let u = pickFrom(n.image_versions2 && n.image_versions2.candidates);
    if (!u && Array.isArray(n.carousel_media) && n.carousel_media[0]) {
      u = pickFrom(n.carousel_media[0].image_versions2 && n.carousel_media[0].image_versions2.candidates);
    }
    if (!u && Array.isArray(n.thumbnail_resources)) {
      const r = n.thumbnail_resources.filter((x) => x && typeof x.src === 'string');
      const big = r.filter((x) => (x.config_width || 0) >= 320).sort((a, b) => a.config_width - b.config_width);
      const pick = big[0] || r.slice().sort((a, b) => (b.config_width || 0) - (a.config_width || 0))[0];
      if (pick) u = pick.src;
    }
    if (!u) u = typeof n.thumbnail_src === 'string' ? n.thumbnail_src : (typeof n.display_url === 'string' ? n.display_url : null);
    return u && /^https:\/\//.test(u) && u.length < 2000 ? u : null;
  }

  const VIEW_KEY = /(^|_)(play|view)s?(_count)?$/i;
  function viewsOf(n) {
    const direct = firstNum([n.play_count, n.ig_play_count, n.video_play_count, n.view_count, n.video_view_count, n.fb_play_count]);
    if (direct !== null) return direct;
    const pools = [n.clips_metadata, n.media_overlay_info, n.feed_item, n.video_versions && n.video_versions[0]];
    for (const pool of pools) {
      if (!pool || typeof pool !== 'object') continue;
      for (const k of Object.keys(pool)) {
        if (VIEW_KEY.test(k)) { const v = toNum(pool[k]); if (v !== null) return v; }
      }
    }
    return null;
  }
  function debugFields(n) {
    const out = [];
    const scan = (o, prefix) => {
      if (!o || typeof o !== 'object') return;
      for (const k of Object.keys(o)) {
        if (/count|play|view|impression|metric|insight|hidden|disabled/i.test(k)) {
          const v = o[k];
          out.push(prefix + k + '=' + (v === null || typeof v !== 'object' ? String(v).slice(0, 30) : 'object'));
        }
      }
    };
    scan(n, ''); scan(n.clips_metadata, 'clips_metadata.');
    return out.slice(0, 40);
  }

  function availability(p) {
    return { likes: p.likes !== null, comments: p.comments !== null, views: p.views !== null, shares: p.shares !== null };
  }

  /** Convert one raw media object to the normalized schema. Never throws. */
  function normalizeMedia(raw, source) {
    try {
      if (!raw || typeof raw !== 'object') return null;
      const n = raw.media && typeof raw.media === 'object' && !raw.code && !raw.shortcode ? raw.media : raw;
      const idRaw = n.pk != null ? n.pk : (n.id != null ? n.id : n.media_id);
      let id = idRaw != null ? String(idRaw).split('_')[0] : null;
      if (id && !/^\d+$/.test(id)) id = null;
      let shortcode = typeof n.code === 'string' ? n.code : (typeof n.shortcode === 'string' ? n.shortcode : null);
      if (!shortcode && id && ['feed', 'clips', 'carousel_container', 'igtv', 'reels'].includes(n.product_type)) {
        shortcode = pkToShortcode(id);
      }
      if (!shortcode || !/^[A-Za-z0-9_-]{5,24}$/.test(shortcode)) return null;

      const type = classify(n);
      const hideCounts = n.like_and_view_counts_disabled === true;
      const likes = hideCounts ? null : firstNum([
        n.like_count, n.edge_liked_by && n.edge_liked_by.count, n.edge_media_preview_like && n.edge_media_preview_like.count]);
      let comments = firstNum([
        n.comment_count, n.edge_media_to_comment && n.edge_media_to_comment.count,
        n.edge_media_to_parent_comment && n.edge_media_to_parent_comment.count]);
      if (n.comments_disabled === true && !comments) comments = null;
      const views = (type === 'REEL' || type === 'UNKNOWN') ? viewsOf(n) : null;
      const shares = firstNum([n.share_count, n.reshare_count, n.direct_share_count]);
      let ts = null;
      for (const c of [n.taken_at, n.taken_at_timestamp, n.device_timestamp, n.created_at, n.caption && n.caption.created_at]) {
        ts = normalizeTs(c);
        if (ts !== null) break;
      }
      const user = n.user || n.owner || null;
      const p = {
        id: id,
        shortcode: shortcode,
        username: user && typeof user.username === 'string' ? user.username : null,
        userId: user && (user.pk != null || user.id != null) ? String(user.pk != null ? user.pk : user.id) : null,
        url: 'https://www.instagram.com/p/' + shortcode + '/',
        type: type,
        timestamp: ts,
        dateTime: formatDateTime(ts),
        likes: likes,
        comments: comments,
        views: views,
        shares: shares,
        caption: captionOf(n),
        thumbnailUrl: thumbOf(n),
        collectionSource: source || 'profile_timeline',
        pinned: Array.isArray(n.timeline_pinned_user_ids) && n.timeline_pinned_user_ids.length > 0
      };
      p.metricsAvailable = availability(p);
      return p;
    } catch (e) { return null; }
  }

  /** Iterative bounded traversal: collect values stored under any of the given keys. */
  function findKeys(obj, keys, out) {
    const stack = [[obj, 0]];
    let visited = 0;
    while (stack.length) {
      const [cur, depth] = stack.pop();
      if (!cur || typeof cur !== 'object' || depth > MAX_DEPTH) continue;
      if (++visited > MAX_NODES) break;
      if (Array.isArray(cur)) {
        for (let i = 0; i < cur.length; i++) if (cur[i] && typeof cur[i] === 'object') stack.push([cur[i], depth + 1]);
        continue;
      }
      for (const k of Object.keys(cur)) {
        const v = cur[k];
        if (!v || typeof v !== 'object') continue;
        if (keys.indexOf(k) !== -1 && !Array.isArray(v)) out.push({ key: k, val: v });
        else stack.push([v, depth + 1]);
      }
    }
  }

  function isRestTimelineUrl(url) {
    try { return REST_TIMELINE_PATH.test(new URL(url, 'https://www.instagram.com').pathname); } catch (e) { return false; }
  }

  /** Detect a profile timeline response and pull posts + pagination info out of it. */
  function extractTimeline(json, url, source) {
    const out = { isTimeline: false, kind: null, posts: [], next: null, hasNext: null, ownerHint: null };
    if (!json || typeof json !== 'object') return out;
    const seen = new Set();
    const push = (node) => {
      const m = normalizeMedia(node, source);
      if (m && !seen.has(m.shortcode)) {
        seen.add(m.shortcode); out.posts.push(m);
        if (m.type === 'REEL' && m.views === null && !out.viewDebug) out.viewDebug = debugFields(node && node.media && !node.code ? node.media : node);
      }
    };
    const conns = [];
    findKeys(json, TIMELINE_KEYS, conns);
    if (conns.length) {
      out.isTimeline = true;
      out.kind = 'graphql';
      conns.sort((a, b) => TIMELINE_KEYS.indexOf(a.key) - TIMELINE_KEYS.indexOf(b.key));
      let pageInfoTaken = false;
      for (const c of conns) {
        const v = c.val;
        if (Array.isArray(v.edges)) for (const e of v.edges) { if (e && typeof e === 'object') push(e.node && (e.node.media || e.node) || e); }
        if (Array.isArray(v.items)) for (const it of v.items) push(it && (it.media || it));
        const pi = v.page_info;
        if (!pageInfoTaken && pi && typeof pi === 'object') {
          pageInfoTaken = true;
          out.next = typeof pi.end_cursor === 'string' && pi.end_cursor ? pi.end_cursor : null;
          out.hasNext = typeof pi.has_next_page === 'boolean' ? pi.has_next_page : null;
        }
      }
    } else if (Array.isArray(json.items) && isRestTimelineUrl(url)) {
      out.isTimeline = true;
      out.kind = 'rest';
      for (const it of json.items) push(it && (it.media || it));
      const pg = json.paging_info || {};
      const nx = json.next_max_id != null ? json.next_max_id : pg.max_id;
      out.next = nx != null && nx !== '' ? String(nx) : null;
      const more = typeof json.more_available === 'boolean' ? json.more_available : (typeof pg.more_available === 'boolean' ? pg.more_available : null);
      out.hasNext = more !== null ? more : (out.next ? true : false);
      if (json.user && typeof json.user.username === 'string') out.ownerHint = json.user.username;
    }
    if (!out.ownerHint && out.posts.length && out.posts[0].username) out.ownerHint = out.posts[0].username;
    return out;
  }

  function profileUsername(pathname) {
    const m = /^\/([A-Za-z0-9._]{1,30})(?:\/|\/reels\/?)?$/.exec(pathname || '');
    if (!m) return null;
    const u = m[1].toLowerCase();
    return RESERVED.has(u) ? null : u;
  }

  /** Merge a fresher observation into an existing record; never replace a known value with null. */
  function mergePost(a, b) {
    const out = Object.assign({}, a);
    for (const k of ['likes', 'comments', 'views', 'shares', 'caption', 'thumbnailUrl', 'username', 'userId', 'id']) {
      if (b[k] !== null && b[k] !== undefined) out[k] = b[k];
    }
    if (b.timestamp != null) { out.timestamp = b.timestamp; out.dateTime = b.dateTime; }
    if (b.type && b.type !== 'UNKNOWN') out.type = b.type;
    if (b.pinned) out.pinned = true;
    out.metricsAvailable = availability(out);
    return out;
  }

  /** Validate a post that crossed the MAIN→isolated bridge or came from storage. */
  function validatePost(p) {
    if (!p || typeof p !== 'object') return null;
    if (typeof p.shortcode !== 'string' || !/^[A-Za-z0-9_-]{5,24}$/.test(p.shortcode)) return null;
    const s = (v, max) => (typeof v === 'string' ? v.slice(0, max) : null);
    const n = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);
    const ts = n(p.timestamp);
    const out = {
      id: s(p.id, 32), shortcode: p.shortcode, username: s(p.username, 40), owner: s(p.owner, 40), userId: s(p.userId, 32),
      url: 'https://www.instagram.com/p/' + p.shortcode + '/',
      type: TYPES.indexOf(p.type) !== -1 ? p.type : 'UNKNOWN',
      timestamp: ts, dateTime: formatDateTime(ts),
      likes: n(p.likes), comments: n(p.comments), views: n(p.views), shares: n(p.shares),
      caption: s(p.caption, 600),
      thumbnailUrl: typeof p.thumbnailUrl === 'string' && /^https:\/\//.test(p.thumbnailUrl) && p.thumbnailUrl.length < 2000 ? p.thumbnailUrl : null,
      collectionSource: s(p.collectionSource, 30) || 'profile_timeline',
      pinned: p.pinned === true
    };
    out.metricsAvailable = availability(out);
    return out;
  }

  const api = {
    TIMELINE_KEYS, normalizeMedia, extractTimeline, isRestTimelineUrl, profileUsername, mergePost, validatePost,
    formatDateTime, normalizeTs, toNum, pkToShortcode
  };
  try { Object.defineProperty(root, '__IGA_PARSER__', { value: api, enumerable: false, configurable: true }); } catch (e) { /* ignore */ }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
