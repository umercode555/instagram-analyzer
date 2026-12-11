/* report.js — builds the plain-text analysis report. */
(function (root) {
  'use strict';
  const NS = root.IGA = root.IGA || {};
  const A = NS.Analytics || (typeof require !== 'undefined' ? require('./analytics.js') : null);
  const { fmtDT, fmtNum, fmtDec } = A;
  const BAR = '='.repeat(50);

  function heading(t) { return '\n' + t + '\n' + '-'.repeat(t.length) + '\n'; }
  function snippet(c, n) {
    if (!c) return 'N/A';
    const s = c.replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n - 1) + '\u2026' : (s || 'N/A');
  }
  function line(k, v) { return k + ': ' + v + '\n'; }

  function postBlock(label, p, none) {
    if (!p) return label + ': ' + (none || 'Not available in captured data.') + '\n';
    let s = label + ':\n';
    s += '  Date/Time : ' + fmtDT(p.timestamp) + '\n';
    s += '  Type      : ' + p.type + '\n';
    s += '  Likes     : ' + fmtNum(p.likes) + '\n';
    s += '  Comments  : ' + fmtNum(p.comments) + '\n';
    s += '  Views     : ' + fmtNum(p.views) + '\n';
    s += '  Shares    : ' + fmtNum(p.shares) + '\n';
    s += '  Caption   : ' + snippet(p.caption, 160) + '\n';
    s += '  URL       : ' + p.url + '\n';
    return s;
  }

  function topList(posts, key, n, filter) {
    const list = posts.filter((p) => p[key] != null && (!filter || filter(p)))
      .sort((a, b) => b[key] - a[key] || (b.timestamp || 0) - (a.timestamp || 0)).slice(0, n);
    if (!list.length) return '  No posts with this metric available.\n';
    return list.map((p, i) => '  ' + String(i + 1).padStart(2, ' ') + '. ' + fmtNum(p[key]).padStart(12, ' ') + '  ' + fmtDT(p.timestamp) + '  ' + p.type.padEnd(8, ' ') + ' ' + p.url).join('\n') + '\n';
  }

  /** ctx: {username, posts, summary, collectedAt(ms|null), statusText, endReached, generatedAt(Date), limitLabel} */
  function build(ctx) {
    const S = ctx.summary, posts = ctx.posts, f = S.frequency, T = S.trend;
    const complete = !!ctx.endReached;
    let r = BAR + '\nINSTAGRAM PROFILE ANALYSIS REPORT\n' + BAR + '\n';

    r += heading('PROFILE INFORMATION');
    r += line('Username', '@' + ctx.username);
    r += line('Profile URL', 'https://www.instagram.com/' + ctx.username + '/');
    r += line('Report Generated', fmtDT(Math.floor(ctx.generatedAt.getTime() / 1000)));
    r += line('Collection Date', ctx.collectedAt ? fmtDT(Math.floor(ctx.collectedAt / 1000)) : 'N/A');
    r += line('Collection Status', ctx.statusText || 'N/A');
    r += line('Fetch Limit (last run)', ctx.limitLabel || 'N/A');
    r += line('Timeline Coverage', complete
      ? 'Reached the end of the accessible profile timeline.'
      : 'Partial. Analysis is based on captured history only.');

    r += heading('COLLECTION SUMMARY');
    r += line('Total Captured Posts', fmtNum(S.total));
    r += line('  Reels', fmtNum(S.counts.REEL));
    r += line('  Carousels', fmtNum(S.counts.CAROUSEL));
    r += line('  Photos', fmtNum(S.counts.PHOTO));
    r += line('  Unknown type', fmtNum(S.counts.UNKNOWN));
    r += line('Earliest Captured Post', fmtDT(S.earliest));
    r += line('Latest Captured Post', fmtDT(S.latest));
    r += line('Collection Period', S.periodDays ? fmtNum(S.periodDays) + ' calendar days' : 'N/A');
    r += line('Likes available for', fmtNum(S.coverage.likes) + ' of ' + fmtNum(S.total) + ' posts');
    r += line('Comments available for', fmtNum(S.coverage.comments) + ' of ' + fmtNum(S.total) + ' posts');
    r += line('Views available for', fmtNum(S.coverage.reelsWithViews) + ' of ' + fmtNum(S.coverage.reels) + ' reels');
    r += line('Shares available for', fmtNum(S.coverage.shares) + ' of ' + fmtNum(S.total) + ' posts');
    r += 'Note: N/A means Instagram did not expose that metric. It is never treated as zero.\n';

    r += heading('ENGAGEMENT EXTREMES');
    const E = S.extremes;
    r += postBlock('MOST LIKED POST', E.mostLiked, 'No like data available.') + '\n';
    r += postBlock('LEAST LIKED POST', E.leastLiked, 'No like data available.') + '\n';
    r += postBlock('MOST VIRAL REEL', E.mostViralReel, 'No reel view data available.') + '\n';
    r += postBlock('MOST COMMENTED POST', E.mostCommented, 'No comment data available.') + '\n';
    r += postBlock('ZERO-COMMENT POST (most recent)', E.zeroComment, 'No post with exactly zero comments in captured data.');
    if (S.zeroCommentCount) r += '  (' + fmtNum(S.zeroCommentCount) + ' captured posts have zero comments)\n';
    r += '\n' + postBlock('LOWEST-COMMENT POST', E.lowestComment, 'No comment data available.');

    r += heading('POSTING FREQUENCY');
    if (!f) r += 'Not enough dated posts to calculate frequency.\n';
    else {
      r += line('Calendar days covered', fmtNum(f.calendarDays));
      r += line('Active posting days', fmtNum(f.activeDays));
      r += line('Avg posts per calendar day', fmtDec(f.perCalendarDay, 2) + ' (across ' + fmtNum(f.calendarDays) + ' days)');
      r += line('Avg posts per active day', fmtDec(f.perActiveDay, 2) + ' (across ' + fmtNum(f.activeDays) + ' active days)');
      r += line('Avg posts per week', fmtDec(f.perWeek, 2));
      r += line('Avg posts per month', fmtDec(f.perMonth, 2));
      r += line('Longest gap between posts', f.longestGap.from ? fmtDec(f.longestGap.days, 1) + ' days (' + fmtDT(f.longestGap.from) + ' to ' + fmtDT(f.longestGap.to) + ')' : 'N/A');
      r += line('Most active month', f.mostActiveMonth ? f.mostActiveMonth.key + ' (' + f.mostActiveMonth.count + ' posts)' : 'N/A');
      r += line('Most active week', f.mostActiveWeek ? 'week of ' + f.mostActiveWeek.key + ' (' + f.mostActiveWeek.count + ' posts)' : 'N/A');
      if (S.daysSinceLatest != null) r += line('Days since latest captured post', fmtNum(S.daysSinceLatest));
    }

    r += heading('POSTING TREND');
    r += T.headline + '\n' + T.note + '\n';
    if (T.reliable) {
      r += line('First half average', fmtDec(T.firstAvg, 2) + ' posts/week');
      r += line('Second half average', fmtDec(T.secondAvg, 2) + ' posts/week');
      if (T.changePct != null) r += line('Change', (T.changePct >= 0 ? '+' : '') + fmtDec(T.changePct, 1) + '%');
      r += 'Method: captured date range split at its midpoint, posts per week compared.\n';
    }
    r += 'Basis: ' + T.basis + '.\n';

    r += heading('OLDEST CAPTURED POST');
    r += complete ? 'Timeline end was reached, so this is the first available post on the accessible timeline.\n'
      : 'Oldest post in the currently captured dataset. Earlier posts may exist.\n';
    r += postBlock('Oldest', E.oldest, 'No dated posts captured.');

    r += heading('MONTHLY POSTING HISTORY');
    if (!S.series.monthly.length) r += 'No dated posts.\n';
    else r += S.series.monthly.slice().reverse().map((m) => '  ' + m.key + '  ' + String(m.count).padStart(4, ' ') + '  ' + '#'.repeat(Math.min(m.count, 60))).join('\n') + '\n';

    r += heading('TOP 10 MOST ACTIVE WEEKS');
    const weeks = S.series.weekly.filter((w) => w.count > 0).sort((a, b) => b.count - a.count || (a.key < b.key ? 1 : -1)).slice(0, 10);
    r += weeks.length ? weeks.map((w) => '  week of ' + w.key + '  ' + w.count + ' posts').join('\n') + '\n' : 'No dated posts.\n';

    r += heading('TOP 25 MOST LIKED');
    r += topList(posts, 'likes', 25);
    r += heading('TOP 25 MOST VIRAL REELS (BY VIEWS)');
    r += topList(posts, 'views', 25, (p) => p.type === 'REEL');
    r += heading('TOP 25 MOST COMMENTED');
    r += topList(posts, 'comments', 25);

    r += heading('FULL POST LIST (NEWEST FIRST)');
    const all = posts.slice().sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    r += all.map((p, i) => String(i + 1).padStart(4, ' ') + '. ' + fmtDT(p.timestamp) + ' | ' + p.type.padEnd(8, ' ') +
      ' | likes ' + fmtNum(p.likes) + ' | comments ' + fmtNum(p.comments) + ' | views ' + fmtNum(p.views) +
      ' | shares ' + fmtNum(p.shares) + '\n      ' + p.url + '\n      ' + snippet(p.caption, 100)).join('\n') + '\n';

    r += heading('NOTES AND LIMITATIONS');
    r += '- Data comes from Instagram network responses seen in your own browser session.\n';
    r += '- Metrics Instagram hides (hidden likes, shares, reel views on non-reels) show N/A.\n';
    r += '- Only the accessible timeline can be collected. Archived or restricted posts are not included.\n';
    r += '- Trend and frequency figures describe captured history, not necessarily the whole account.\n';
    r += '\n' + BAR + '\nEND OF REPORT\n' + BAR + '\n';
    return r;
  }

  NS.Report = { build };
  if (typeof module !== 'undefined' && module.exports) module.exports = NS.Report;
})(typeof window !== 'undefined' ? window : globalThis);
