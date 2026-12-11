/* overlay.js — always-visible metadata overlay on each profile grid thumbnail.
 * Safe DOM construction only (textContent); overlay ignores pointer events except its link/badge. */
(function (root) {
  'use strict';
  const NS = root.IGA = root.IGA || {};
  const fmt = (n) => (n == null ? 'N/A' : Number(n).toLocaleString('en-US'));

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function findOverlay(anchor) {
    for (const c of anchor.children) if (c.classList && c.classList.contains('iga-ov')) return c;
    return null;
  }
  function tooltip(p, rank) {
    return [
      (rank ? '#' + rank + ' ' : '') + p.type,
      'Date: ' + (p.dateTime || 'N/A'),
      'Likes: ' + fmt(p.likes), 'Comments: ' + fmt(p.comments), 'Views: ' + fmt(p.views), 'Shares: ' + fmt(p.shares),
      p.caption ? 'Caption: ' + p.caption.replace(/\s+/g, ' ').slice(0, 120) : ''
    ].filter(Boolean).join('\n');
  }
  function openPost(url, ev) {
    ev.preventDefault(); ev.stopPropagation();
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  /** post may be null for thumbnails that were never captured. rank: number | null */
  function attach(anchor, post, rank) {
    const sig = post ? [rank, post.type, post.likes, post.comments, post.views, post.shares, post.dateTime].join('|') : 'none';
    let ov = findOverlay(anchor);
    if (ov && ov.getAttribute('data-sig') === sig) return;
    if (!ov) {
      const cs = getComputedStyle(anchor);
      if (cs.position === 'static') anchor.style.position = 'relative';
      if (cs.display === 'inline') anchor.style.display = 'block';
      ov = el('span', 'iga-ov');
      anchor.appendChild(ov);
    }
    ov.setAttribute('data-sig', sig);
    ov.textContent = '';
    if (!post) {
      const top = el('span', 'iga-top');
      top.appendChild(el('span', 'iga-type', 'NOT CAPTURED'));
      ov.appendChild(top);
      return;
    }
    const top = el('span', 'iga-top');
    const rk = el('span', 'iga-rank', rank ? '#' + rank : '\u2014');
    rk.title = tooltip(post, rank);
    top.appendChild(rk);
    top.appendChild(el('span', 'iga-type', post.type));
    const bot = el('span', 'iga-bot');
    const grid = el('span', 'iga-grid');
    grid.appendChild(el('span', 'iga-m', 'Likes: ' + fmt(post.likes)));
    grid.appendChild(el('span', 'iga-m', 'Comments: ' + fmt(post.comments)));
    grid.appendChild(el('span', 'iga-m', 'Views: ' + fmt(post.views)));
    grid.appendChild(el('span', 'iga-m', 'Shares: ' + fmt(post.shares)));
    bot.appendChild(grid);
    const foot = el('span', 'iga-foot');
    foot.appendChild(el('span', 'iga-date', post.dateTime || 'Date N/A'));
    const link = el('span', 'iga-link', 'Open post');
    link.setAttribute('role', 'link');
    link.setAttribute('tabindex', '0');
    link.setAttribute('aria-label', 'Open original post on Instagram');
    link.title = post.url;
    link.addEventListener('click', (ev) => openPost(post.url, ev));
    link.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') openPost(post.url, ev); });
    foot.appendChild(link);
    bot.appendChild(foot);
    ov.appendChild(top);
    ov.appendChild(bot);
  }

  function clearAll() {
    document.querySelectorAll('.iga-ov').forEach((n) => n.remove());
  }

  NS.Overlay = { attach, clearAll };
})(typeof window !== 'undefined' ? window : globalThis);
