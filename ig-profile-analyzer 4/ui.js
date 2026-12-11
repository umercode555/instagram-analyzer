/* ui.js — compact dark control bar injected above the profile grid. Shadow DOM isolates it from
 * Instagram's CSS. All text is set via textContent; no innerHTML anywhere. */
(function (root) {
  'use strict';
  const NS = root.IGA = root.IGA || {};
  const A = NS.Analytics;
  const SVGNS = 'http://www.w3.org/2000/svg';

  const CSS = `
:host{all:initial;display:block;margin:10px 0 14px;max-width:100%}
*{box-sizing:border-box}
.bar{font:13px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#e6e9ef;background:#12141a;border:1px solid #262b36;border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;gap:8px;max-width:100%}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0}
.hd{justify-content:space-between}
.ttl{font-weight:800;font-size:14px;letter-spacing:.2px}
.user{color:#8fa3c8;font-weight:600;margin-left:6px}
.chip{padding:2px 9px;border-radius:999px;font-size:11px;font-weight:700;background:#222836;color:#aab6d0;white-space:nowrap}
.chip.run{background:#1d3a78;color:#cfe0ff}.chip.ok{background:#16422b;color:#b8f0cf}.chip.warn{background:#4a3a12;color:#ffe3a0}.chip.err{background:#4a1c1c;color:#ffc4c4}
.lbl{color:#8a94aa;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-right:2px}
button{font:inherit;font-size:12px;font-weight:700;color:#e6e9ef;background:#1d222d;border:1px solid #2d3443;border-radius:8px;padding:5px 10px;cursor:pointer;white-space:nowrap}
button:hover:not(:disabled){background:#262d3c;border-color:#3a4358}
button:focus-visible,select:focus-visible,a:focus-visible,input:focus-visible{outline:2px solid #5b8cff;outline-offset:1px}
button:disabled{opacity:.45;cursor:not-allowed}
button.pri{background:#2f5fe0;border-color:#2f5fe0;color:#fff}button.pri:hover:not(:disabled){background:#3d6cf0}
button.act{background:#2a3a63;border-color:#4a6bd0;color:#fff}
button.danger{color:#ffb4b4}button.danger.armed{background:#5a1f1f;border-color:#a33}
button.ghost{background:transparent}
select{font:inherit;font-size:12px;color:#e6e9ef;background:#1d222d;border:1px solid #2d3443;border-radius:8px;padding:4px 6px}
.prog{display:flex;align-items:center;gap:8px;flex:1 1 220px;min-width:0}
.meter{flex:0 0 90px;height:6px;background:#242a37;border-radius:999px;overflow:hidden}
.meter i{display:block;height:100%;width:0;background:#4b7bff;transition:width .25s}
.meter.ind i{width:40%;animation:sl 1.1s infinite ease-in-out}
@keyframes sl{0%{margin-left:-40%}100%{margin-left:100%}}
.msg{color:#c9d2e6;font-size:12px;min-width:0;overflow-wrap:anywhere}
.meta{color:#7e889e;font-size:11px;white-space:nowrap}
.info{color:#9aa6bf;font-size:11px}
.sec>.sh{display:flex;align-items:center;gap:6px;cursor:pointer;user-select:none;color:#cdd6ea;font-weight:800;font-size:12px;background:none;border:none;padding:2px 0}
.sec>.sh:hover{color:#fff}
.sec .caret{display:inline-block;transition:transform .15s}.sec.closed .caret{transform:rotate(-90deg)}
.sec.closed>.sb{display:none}
.sb{margin-top:6px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:6px}
.tile{background:#181c25;border:1px solid #242a37;border-radius:9px;padding:6px 8px;min-width:0}
.tile .k{font-size:10px;font-weight:700;color:#7e889e;text-transform:uppercase;letter-spacing:.4px}
.tile .v{font-size:15px;font-weight:800;color:#f2f5fb;overflow-wrap:anywhere}
.tile .s{font-size:11px;color:#8a94aa;overflow-wrap:anywhere}
.tile a{color:#8fb2ff;text-decoration:none}.tile a:hover{text-decoration:underline}
.tile.up .v{color:#7be0a4}.tile.down .v{color:#ff9d9d}
ul.det{list-style:none;margin:8px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:3px 14px}
ul.det li{font-size:12px;color:#c3cce0;min-width:0;overflow-wrap:anywhere}
ul.det b{color:#8a94aa;font-weight:700}
ul.det a{color:#8fb2ff}
.logarea{width:100%;min-height:150px;resize:vertical;background:#0e1016;color:#c3cce0;border:1px solid #242a37;border-radius:8px;padding:6px;font:11px/1.4 ui-monospace,Menlo,Consolas,monospace;white-space:pre;overflow:auto}
button.chip{cursor:pointer;border:none;font:inherit;font-size:11px;font-weight:700}
.seg{display:inline-flex;gap:0}.seg button{border-radius:0}.seg button:first-child{border-radius:8px 0 0 8px}.seg button:last-child{border-radius:0 8px 8px 0}
.trend{font-weight:800;font-size:13px;margin:4px 0 2px}.trend.up{color:#7be0a4}.trend.down{color:#ff9d9d}
.tnote{color:#9aa6bf;font-size:12px;margin-bottom:6px}
.chart{overflow-x:auto;overflow-y:hidden;border:1px solid #242a37;border-radius:9px;background:#0e1016;padding:4px}
.chart svg text{fill:#8a94aa;font:10px -apple-system,Segoe UI,Roboto,sans-serif}
.chart svg .bar{fill:#4b7bff}.chart svg .grid{stroke:#232937;stroke-width:1}
label.chk{display:inline-flex;align-items:center;gap:5px;font-size:12px;color:#aab6d0;cursor:pointer}
@media (max-width:760px){.meter{flex-basis:60px}.tiles{grid-template-columns:repeat(2,1fr)}}
`;

  function h(tag, props, kids) {
    const e = document.createElement(tag);
    if (props) {
      for (const k of Object.keys(props)) {
        const v = props[k];
        if (v == null || v === false) continue;
        if (k === 'class') e.className = v;
        else if (k === 'text') e.textContent = v;
        else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
        else if (v === true) e.setAttribute(k, '');
        else e.setAttribute(k, v);
      }
    }
    (kids || []).forEach((c) => { if (c != null) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function s(tag, attrs, text) {
    const e = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach((k) => e.setAttribute(k, attrs[k]));
    if (text != null) e.textContent = text;
    return e;
  }

  const UI = { host: null, shadow: null, refs: {}, hd: {}, last: {}, built: false };

  UI.init = function (handlers) { UI.hd = handlers || {}; };

  UI.build = function () {
    if (UI.built) return;
    const R = UI.refs, H = UI.hd;
    UI.host = document.createElement('div');
    UI.host.id = 'iga-host';
    UI.shadow = UI.host.attachShadow({ mode: 'open' });
    UI.shadow.appendChild(h('style', { text: CSS }));

    R.title = h('span', { class: 'ttl', text: 'Profile Analyzer' });
    R.user = h('span', { class: 'user' });
    R.chip = h('span', { class: 'chip', text: 'Idle' });
    R.logChip = h('button', { class: 'chip', text: 'Log (0)', title: 'Open diagnostic log', onclick: () => H.onOpenLog && H.onOpenLog() });
    const hd = h('div', { class: 'row hd' }, [h('div', null, [R.title, R.user]), h('div', { class: 'row' }, [R.logChip, R.chip])]);

    R.collect = h('button', { class: 'pri', text: 'Collect History', onclick: () => H.onCollect && H.onCollect() });
    R.stop = h('button', { text: 'Stop', disabled: true, onclick: () => H.onStop && H.onStop() });
    R.limit = h('select', { 'aria-label': 'Fetch limit', onchange: (ev) => H.onLimit && H.onLimit(ev.target.value) });
    [['200', '200 posts'], ['500', '500 posts'], ['1500', '1,500 posts'], ['all', 'All Available']].forEach((o) => R.limit.appendChild(h('option', { value: o[0], text: o[1] })));
    R.meterFill = h('i');
    R.meter = h('div', { class: 'meter', role: 'progressbar' }, [R.meterFill]);
    R.msg = h('span', { class: 'msg', 'aria-live': 'polite', text: 'No data captured yet.' });
    R.last = h('span', { class: 'meta', text: 'Last collected: never' });
    R.clear = h('button', { class: 'danger ghost', text: 'Clear Profile Data', onclick: () => H.onClear && H.onClear() });
    const collectRow = h('div', { class: 'row' }, [
      R.collect, R.stop, h('span', { class: 'lbl', text: 'Limit' }), R.limit,
      h('div', { class: 'prog' }, [R.meter, R.msg]), R.last, R.clear]);

    R.sortBtns = {};
    const sortRow = h('div', { class: 'row' }, [h('span', { class: 'lbl', text: 'Sort grid' })]);
    NS.Sorter.MODE_LIST.forEach((m) => {
      const b = h('button', { text: m.label, onclick: () => H.onSort && H.onSort(m.key) });
      R.sortBtns[m.key] = b;
      sortRow.appendChild(b);
    });
    R.restore = h('button', { class: 'ghost', text: 'Restore native grid', onclick: () => H.onRestore && H.onRestore() });
    R.fill = h('input', { type: 'checkbox', onchange: (ev) => H.onFill && H.onFill(ev.target.checked) });
    sortRow.appendChild(R.restore);
    sortRow.appendChild(h('label', { class: 'chk', title: 'Unticked: show only posts Instagram has already rendered' }, [R.fill, 'Show all captured posts']));
    R.info = h('div', { class: 'info', text: '' });

    // analytics
    R.tiles = {};
    const tilesEl = h('div', { class: 'tiles' });
    [['total', 'Captured posts'], ['day', 'Avg posts / day'], ['week', 'Avg posts / week'], ['trend', 'Posting trend'], ['oldest', 'Oldest captured'], ['liked', 'Most liked']].forEach((t) => {
      const v = h('div', { class: 'v', text: '\u2014' }), sub = h('div', { class: 's' });
      R.tiles[t[0]] = { box: h('div', { class: 'tile' }, [h('div', { class: 'k', text: t[1] }), v, sub]), v: v, s: sub };
      tilesEl.appendChild(R.tiles[t[0]].box);
    });
    R.det = h('ul', { class: 'det' });
    R.anSec = section('Analytics', 'analytics', [tilesEl, R.det]);

    // chart
    R.cm = h('button', { text: 'Monthly', onclick: () => H.onChartMode && H.onChartMode('monthly') });
    R.cw = h('button', { text: 'Weekly', onclick: () => H.onChartMode && H.onChartMode('weekly') });
    R.trendHead = h('div', { class: 'trend', text: '' });
    R.trendNote = h('div', { class: 'tnote', text: '' });
    R.chart = h('div', { class: 'chart' });
    R.chSec = section('Posting frequency', 'chart', [
      h('div', { class: 'row' }, [h('div', { class: 'seg' }, [R.cm, R.cw])]), R.trendHead, R.trendNote, R.chart]);

    R.logArea = h('textarea', { class: 'logarea', readonly: true, spellcheck: 'false', 'aria-label': 'Diagnostic log' });
    R.logCopy = h('button', { class: 'pri', text: 'Copy full log', onclick: () => {
      const t = H.getLog ? H.getLog() : '';
      R.logArea.value = t;
      copyText(t).then((ok) => { R.logCopy.textContent = ok ? 'Copied!' : 'Copy failed: select text and press Ctrl+C'; setTimeout(() => { R.logCopy.textContent = 'Copy full log'; }, 2500); });
    } });
    R.logRefresh = h('button', { text: 'Refresh', onclick: () => { R.logArea.value = H.getLog ? H.getLog() : ''; } });
    R.logClear = h('button', { class: 'danger ghost', text: 'Clear log', onclick: () => H.onClearLog && H.onClearLog() });
    R.logSec = section('Error log (copy and send for fixes)', 'log', [h('div', { class: 'row' }, [R.logCopy, R.logRefresh, R.logClear]), R.logArea]);
    R.report = h('button', { class: 'pri', text: 'Download TXT Report', onclick: () => H.onReport && H.onReport() });
    const exportRow = h('div', { class: 'row' }, [R.report]);

    const bar = h('div', { class: 'bar', role: 'region', 'aria-label': 'Instagram profile analyzer' },
      [hd, collectRow, sortRow, R.info, R.anSec.box, R.chSec.box, R.logSec.box, exportRow]);
    UI.shadow.appendChild(bar);
    UI.built = true;

    function section(title, name, body) {
      const caret = h('span', { class: 'caret', text: '\u25BE' });
      const head = h('button', { class: 'sh', 'aria-expanded': 'true', onclick: () => {
        const closed = !box.classList.contains('closed');
        box.classList.toggle('closed', closed);
        head.setAttribute('aria-expanded', String(!closed));
        if (H.onCollapse) H.onCollapse(name, closed);
      } }, [caret, title]);
      const box = h('div', { class: 'sec' }, [head, h('div', { class: 'sb' }, body)]);
      return { box: box, head: head };
    }
  };

  function copyText(t) {
    const fb = () => { try { UI.refs.logArea.value = t; UI.refs.logArea.select(); return document.execCommand('copy'); } catch (e) { return false; } };
    try { if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t).then(() => true, () => fb()); } catch (e) { /* fall through */ }
    return Promise.resolve(fb());
  }

  UI.isMounted = function () { return !!(UI.host && UI.host.isConnected); };

  /** ref: {parent, before} — before may be null to append. */
  UI.mount = function (ref) {
    UI.build();
    if (!ref || !ref.parent) return false;
    ref.parent.insertBefore(UI.host, ref.before || null);
    return true;
  };
  UI.unmount = function () { if (UI.host && UI.host.parentNode) UI.host.parentNode.removeChild(UI.host); UI.last = {}; };

  function drawChart(host, series, mode) {
    host.textContent = '';
    const data = mode === 'weekly' ? series.weekly : series.monthly;
    if (!data.length) { host.appendChild(h('div', { class: 'info', text: 'No dated posts captured yet.' })); return; }
    const barW = mode === 'weekly' ? 7 : 22, gap = mode === 'weekly' ? 2 : 6;
    const mL = 36, mB = 22, mT = 10, H = 150, plotH = H - mB - mT;
    const W = mL + data.length * (barW + gap) + 8;
    const max = Math.max(1, ...data.map((d) => d.count));
    const svg = s('svg', { width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'Posts per ' + (mode === 'weekly' ? 'week' : 'month') });
    [0, 0.5, 1].forEach((f) => {
      const y = mT + plotH - f * plotH;
      svg.appendChild(s('line', { x1: mL - 4, x2: W - 4, y1: y, y2: y, class: 'grid' }));
      svg.appendChild(s('text', { x: mL - 8, y: y + 3, 'text-anchor': 'end' }, String(Math.round(max * f * 10) / 10)));
    });
    const step = Math.max(1, Math.ceil(56 / (barW + gap)));
    data.forEach((d, i) => {
      const bh = (d.count / max) * plotH, x = mL + i * (barW + gap);
      const r = s('rect', { x: x, y: mT + plotH - bh, width: barW, height: Math.max(bh, d.count ? 1 : 0), rx: 2, class: 'bar' });
      r.appendChild(s('title', null, (mode === 'weekly' ? 'Week of ' : '') + d.key + ': ' + d.count + (d.count === 1 ? ' post' : ' posts')));
      svg.appendChild(r);
      if (i % step === 0) svg.appendChild(s('text', { x: x + barW / 2, y: H - 7, 'text-anchor': 'middle' }, d.label));
    });
    host.appendChild(svg);
    host.scrollLeft = host.scrollWidth;
  }

  function li(label, value, url) {
    const e = h('li', null, [h('b', { text: label + ': ' }), url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: value }) : value]);
    return e;
  }
  function postLine(p, metric) {
    if (!p) return null;
    const v = metric === 'views' ? A.fmtNum(p.views) + ' views' : metric === 'comments' ? A.fmtNum(p.comments) + ' comments' : A.fmtNum(p.likes) + ' likes';
    return v + ' \u00B7 ' + (p.dateTime || 'N/A') + ' \u00B7 ' + p.type;
  }

  /** vm: see content.js. */
  UI.render = function (vm) {
    if (!UI.built) return;
    const R = UI.refs, S = vm.summary, run = vm.run;
    R.user.textContent = '@' + vm.username;
    const st = run.state;
    const active = st === 'running' || st === 'waiting_template';
    const chipMap = { idle: ['Idle', ''], running: ['Collecting', 'run'], waiting_template: ['Waiting', 'run'], done_end: ['Complete', 'ok'], done_limit: ['Limit reached', 'ok'], stopped: ['Stopped', 'warn'], rate_limited: ['Paused', 'warn'], session_expired: ['Login needed', 'err'], unsupported: ['Network only', 'warn'], profile_changed: ['Cancelled', 'warn'], error: ['Error', 'err'] };
    const c = chipMap[st] || chipMap.idle;
    R.chip.textContent = c[0]; R.chip.className = 'chip ' + c[1];
    R.collect.disabled = active; R.stop.disabled = !active; R.limit.disabled = active;
    if (R.limit.value !== vm.limit) R.limit.value = vm.limit;
    R.msg.textContent = run.message || (vm.total ? 'Captured ' + A.fmtNum(vm.total) + ' posts.' : 'No data captured yet.');
    const lim = vm.limit === 'all' ? 0 : Number(vm.limit);
    R.meter.className = 'meter' + (active && !lim ? ' ind' : '');
    R.meterFill.style.width = lim ? Math.min(100, (vm.total / lim) * 100) + '%' : (!active && vm.total ? '100%' : '');
    R.meter.setAttribute('aria-valuenow', String(Math.min(vm.total, lim || vm.total)));
    R.last.textContent = 'Last collected: ' + (vm.lastCollected ? A.fmtDT(Math.floor(vm.lastCollected / 1000)) : 'never');
    R.clear.textContent = vm.clearArmed ? 'Click again to confirm' : 'Clear Profile Data';
    R.clear.classList.toggle('armed', !!vm.clearArmed);
    R.clear.disabled = !vm.total && !vm.lastCollected;

    Object.keys(R.sortBtns).forEach((k) => {
      R.sortBtns[k].classList.toggle('act', vm.sortMode === k);
      R.sortBtns[k].disabled = !vm.total;
      R.sortBtns[k].setAttribute('aria-pressed', String(vm.sortMode === k));
    });
    R.restore.disabled = !vm.gridActive;
    R.fill.checked = !!vm.fill;
    R.info.textContent = vm.gridInfo || '';

    R.anSec.box.classList.toggle('closed', !!vm.collapsed.analytics);
    R.chSec.box.classList.toggle('closed', !!vm.collapsed.chart);
    R.cm.classList.toggle('act', vm.chartMode === 'monthly');
    R.cw.classList.toggle('act', vm.chartMode === 'weekly');
    R.report.disabled = !vm.total;
    R.logChip.textContent = 'Log (' + vm.logCount + (vm.logErrors ? ', ' + vm.logErrors + ' errors' : '') + ')';
    R.logChip.className = 'chip' + (vm.logErrors ? ' err' : '');
    R.logSec.box.classList.toggle('closed', !!vm.collapsed.log);
    if (vm.collapsed.log) UI.last.logKey = null;
    else if (UI.last.logKey !== vm.logCount) { UI.last.logKey = vm.logCount; R.logArea.value = UI.hd.getLog ? UI.hd.getLog() : ''; }

    const T = R.tiles, F = S.frequency, E = S.extremes;
    T.total.v.textContent = A.fmtNum(S.total);
    T.total.s.textContent = S.total ? S.counts.REEL + ' reels \u00B7 ' + S.counts.CAROUSEL + ' carousels \u00B7 ' + S.counts.PHOTO + ' photos' : 'Collect history to begin';
    T.day.v.textContent = F ? A.fmtDec(F.perCalendarDay, 2) : 'N/A';
    T.day.s.textContent = F ? 'over ' + A.fmtNum(F.calendarDays) + ' calendar days' : '';
    T.week.v.textContent = F ? A.fmtDec(F.perWeek, 2) : 'N/A';
    T.week.s.textContent = F ? A.fmtDec(F.perMonth, 1) + ' / month' : '';
    const tr = S.trend;
    T.trend.v.textContent = tr.direction === 'UP' ? 'UP \u2191' : tr.direction === 'DOWN' ? 'DOWN \u2193' : tr.direction === 'STABLE' ? 'STABLE' : 'Not enough data';
    T.trend.s.textContent = tr.reliable ? A.fmtDec(tr.firstAvg, 2) + ' \u2192 ' + A.fmtDec(tr.secondAvg, 2) + ' posts/week' : '';
    T.trend.box.className = 'tile' + (tr.direction === 'UP' ? ' up' : tr.direction === 'DOWN' ? ' down' : '');
    T.oldest.v.textContent = E.oldest ? E.oldest.dateTime : 'N/A';
    T.oldest.s.textContent = E.oldest ? E.oldest.type + (vm.endReached ? ' \u00B7 first available' : ' \u00B7 captured history') : '';
    T.liked.v.textContent = E.mostLiked ? A.fmtNum(E.mostLiked.likes) : 'N/A';
    T.liked.s.textContent = '';
    if (E.mostLiked) T.liked.s.appendChild(h('a', { href: E.mostLiked.url, target: '_blank', rel: 'noopener noreferrer', text: (E.mostLiked.dateTime || '') + ' \u00B7 open' }));

    const dk = vm.summaryKey;
    if (UI.last.det !== dk) {
      UI.last.det = dk;
      R.det.textContent = '';
      if (S.total) {
        R.det.appendChild(li('Most liked', postLine(E.mostLiked, 'likes') || 'N/A', E.mostLiked && E.mostLiked.url));
        R.det.appendChild(li('Least liked', postLine(E.leastLiked, 'likes') || 'N/A', E.leastLiked && E.leastLiked.url));
        R.det.appendChild(li('Most viral reel', E.mostViralReel ? postLine(E.mostViralReel, 'views') : 'No reel view data available.', E.mostViralReel && E.mostViralReel.url));
        R.det.appendChild(li('Most commented', postLine(E.mostCommented, 'comments') || 'N/A', E.mostCommented && E.mostCommented.url));
        R.det.appendChild(li('Zero-comment post', E.zeroComment ? postLine(E.zeroComment, 'comments') + ' (' + S.zeroCommentCount + ' total)' : 'None in captured data', E.zeroComment && E.zeroComment.url));
        if (F) {
          R.det.appendChild(li('Active posting days', A.fmtNum(F.activeDays) + ' of ' + A.fmtNum(F.calendarDays) + ' calendar days'));
          R.det.appendChild(li('Avg per active day', A.fmtDec(F.perActiveDay, 2)));
          R.det.appendChild(li('Longest gap', F.longestGap.from ? A.fmtDec(F.longestGap.days, 1) + ' days' : 'N/A'));
          R.det.appendChild(li('Most active month', F.mostActiveMonth ? F.mostActiveMonth.key + ' (' + F.mostActiveMonth.count + ')' : 'N/A'));
        }
      }
    }
    R.trendHead.textContent = tr.headline;
    R.trendHead.className = 'trend' + (tr.direction === 'UP' ? ' up' : tr.direction === 'DOWN' ? ' down' : '');
    R.trendNote.textContent = tr.note + (S.total ? ' Based on ' + tr.basis + '.' : '');
    const ck = dk + '|' + vm.chartMode;
    if (UI.last.chart !== ck) { UI.last.chart = ck; drawChart(R.chart, S.series, vm.chartMode); }
  };

  NS.UI = UI;
})(typeof window !== 'undefined' ? window : globalThis);
