/* analytics.js — pure functions over normalized posts. Local timezone throughout. */
(function (root) {
  'use strict';
  const NS = root.IGA = root.IGA || {};
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const ym = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1);
  const day0 = (ts) => { const d = new Date(ts * 1000); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
  const weekStart = (d) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
  const fmtDT = (ts) => {
    if (ts == null) return 'N/A';
    const d = new Date(ts * 1000);
    return ymd(d) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  };
  const fmtNum = (n) => (n == null ? 'N/A' : Number(n).toLocaleString('en-US'));
  const fmtDec = (n, p) => (n == null || !Number.isFinite(n) ? 'N/A' : n.toLocaleString('en-US', { maximumFractionDigits: p == null ? 2 : p, minimumFractionDigits: 0 }));

  function pickBy(list, key, dir) {
    let best = null;
    for (const p of list) {
      const v = p[key];
      if (v == null) continue;
      if (best == null) { best = p; continue; }
      const bv = best[key];
      if (dir === 'max' ? v > bv : v < bv) best = p;
      else if (v === bv && (p.timestamp || 0) > (best.timestamp || 0)) best = p;
    }
    return best;
  }

  function computeTrend(ts, complete) {
    const res = {
      direction: 'INSUFFICIENT', reliable: false, firstAvg: null, secondAvg: null, changePct: null,
      headline: 'POSTING TREND: INSUFFICIENT DATA',
      note: 'Not enough historical data to determine a reliable trend.',
      basis: complete ? 'full accessible timeline' : 'captured history'
    };
    const t = ts.slice().sort((a, b) => a - b);
    const n = t.length;
    if (n < 10) return res;
    const spanDays = (t[n - 1] - t[0]) / 86400;
    if (spanDays < 56) return res; // each half needs at least 4 weeks
    const mid = (t[0] + t[n - 1]) / 2;
    let a = 0, b = 0;
    for (const x of t) { if (x < mid) a++; else b++; }
    if (a < 3 && b < 3) return res;
    const halfWeeks = (spanDays / 2) / 7;
    const fa = a / halfWeeks, sb = b / halfWeeks;
    res.reliable = true;
    res.firstAvg = fa; res.secondAvg = sb;
    res.changePct = fa > 0 ? ((sb - fa) / fa) * 100 : null;
    if (sb > fa * 1.2 && sb - fa >= 0.1) {
      res.direction = 'UP'; res.headline = 'POSTING TREND: UP \u2191'; res.note = 'More posts recently compared with the earlier period.';
    } else if (sb < fa * 0.8 && fa - sb >= 0.1) {
      res.direction = 'DOWN'; res.headline = 'POSTING TREND: DOWN \u2193'; res.note = 'Posting frequency has decreased recently.';
    } else {
      res.direction = 'STABLE'; res.headline = 'POSTING TREND: STABLE'; res.note = 'Posting frequency is relatively consistent.';
    }
    return res;
  }

  function summarize(posts, opts) {
    opts = opts || {};
    const complete = !!opts.complete;
    const now = opts.now || Math.floor(Date.now() / 1000);
    const out = {
      total: posts.length,
      counts: { REEL: 0, CAROUSEL: 0, PHOTO: 0, UNKNOWN: 0 },
      coverage: { likes: 0, comments: 0, views: 0, shares: 0, dated: 0, reelsWithViews: 0, reels: 0 },
      earliest: null, latest: null, periodDays: 0, complete: complete,
      extremes: {}, frequency: null, trend: computeTrend([], complete), series: { monthly: [], weekly: [] },
      daysSinceLatest: null, zeroCommentCount: 0
    };
    for (const p of posts) {
      out.counts[p.type] = (out.counts[p.type] || 0) + 1;
      if (p.likes != null) out.coverage.likes++;
      if (p.comments != null) out.coverage.comments++;
      if (p.views != null) out.coverage.views++;
      if (p.shares != null) out.coverage.shares++;
      if (p.timestamp != null) out.coverage.dated++;
      if (p.type === 'REEL') { out.coverage.reels++; if (p.views != null) out.coverage.reelsWithViews++; }
      if (p.comments === 0) out.zeroCommentCount++;
    }
    const dated = posts.filter((p) => p.timestamp != null);
    const reels = posts.filter((p) => p.type === 'REEL');
    const zero = posts.filter((p) => p.comments === 0);
    out.extremes = {
      mostLiked: pickBy(posts, 'likes', 'max'),
      leastLiked: pickBy(posts, 'likes', 'min'),
      mostViralReel: pickBy(reels, 'views', 'max'),
      mostCommented: pickBy(posts, 'comments', 'max'),
      zeroComment: zero.length ? pickBy(zero, 'timestamp', 'max') : null,
      lowestComment: pickBy(posts, 'comments', 'min'),
      oldest: pickBy(dated, 'timestamp', 'min'),
      newest: pickBy(dated, 'timestamp', 'max')
    };
    // pickBy(...,'min') on timestamp breaks ties toward newer; oldest wants a stable pick:
    if (dated.length) out.extremes.oldest = dated.reduce((m, p) => (p.timestamp < m.timestamp ? p : m), dated[0]);
    if (!dated.length) return out;

    const ts = dated.map((p) => p.timestamp).sort((a, b) => a - b);
    out.earliest = ts[0]; out.latest = ts[ts.length - 1];
    out.daysSinceLatest = Math.max(0, Math.floor((now - out.latest) / 86400));
    const first = day0(out.earliest), last = day0(out.latest);
    const calendarDays = Math.round((last - first) / 86400000) + 1;
    out.periodDays = calendarDays;

    const activeSet = new Set(), mcount = new Map(), wcount = new Map();
    for (const t of ts) {
      const d = new Date(t * 1000);
      activeSet.add(ymd(d));
      mcount.set(ym(d), (mcount.get(ym(d)) || 0) + 1);
      const wk = ymd(weekStart(d));
      wcount.set(wk, (wcount.get(wk) || 0) + 1);
    }
    let longest = { days: 0, from: null, to: null };
    for (let i = 1; i < ts.length; i++) {
      const gap = (ts[i] - ts[i - 1]) / 86400;
      if (gap > longest.days) longest = { days: gap, from: ts[i - 1], to: ts[i] };
    }
    let topM = null, topW = null;
    mcount.forEach((v, k) => { if (!topM || v > topM.count) topM = { key: k, count: v }; });
    wcount.forEach((v, k) => { if (!topW || v > topW.count) topW = { key: k, count: v }; });
    const n = ts.length;
    out.frequency = {
      calendarDays: calendarDays,
      activeDays: activeSet.size,
      perCalendarDay: calendarDays > 0 ? n / calendarDays : null,
      perActiveDay: activeSet.size > 0 ? n / activeSet.size : null,
      perWeek: calendarDays > 0 ? n / (calendarDays / 7) : null,
      perMonth: calendarDays > 0 ? n / (calendarDays / 30.4375) : null,
      longestGap: longest, mostActiveMonth: topM, mostActiveWeek: topW
    };

    let cur = new Date(first.getFullYear(), first.getMonth(), 1);
    const endM = new Date(last.getFullYear(), last.getMonth(), 1);
    while (cur <= endM) {
      const key = ym(cur);
      out.series.monthly.push({ key: key, label: MON[cur.getMonth()] + ' ' + String(cur.getFullYear()).slice(2), count: mcount.get(key) || 0 });
      cur = new Date(cur.getFullYear(), cur.getMonth() + 1, 1);
    }
    let w = weekStart(first);
    const endW = weekStart(last);
    while (w <= endW) {
      const key = ymd(w);
      out.series.weekly.push({ key: key, label: pad(w.getMonth() + 1) + '/' + pad(w.getDate()), count: wcount.get(key) || 0 });
      w = new Date(w.getFullYear(), w.getMonth(), w.getDate() + 7);
    }
    out.trend = computeTrend(ts, complete);
    return out;
  }

  NS.Analytics = { summarize, computeTrend, fmtDT, fmtNum, fmtDec, pickBy };
  if (typeof module !== 'undefined' && module.exports) module.exports = NS.Analytics;
})(typeof window !== 'undefined' ? window : globalThis);
