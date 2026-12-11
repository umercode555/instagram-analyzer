'use strict';
// Service worker: badge counter + download fallback. No network access, no secrets.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  try {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'iga_badge' && sender.tab && sender.tab.id != null) {
      const n = Number(msg.count) || 0;
      chrome.action.setBadgeBackgroundColor({ tabId: sender.tab.id, color: '#3b6cff' });
      chrome.action.setBadgeText({ tabId: sender.tab.id, text: n > 0 ? (n > 9999 ? '9k+' : String(n)) : '' });
    } else if (msg.type === 'iga_download' && typeof msg.text === 'string' && typeof msg.filename === 'string') {
      const safe = msg.filename.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120) || 'report.txt';
      const url = 'data:text/plain;charset=utf-8,' + encodeURIComponent(msg.text);
      chrome.downloads.download({ url, filename: safe, saveAs: false }, (id) => {
        sendResponse({ ok: !chrome.runtime.lastError && id != null, error: chrome.runtime.lastError && chrome.runtime.lastError.message });
      });
      return true;
    }
  } catch (e) { try { sendResponse({ ok: false, error: String(e) }); } catch (_) {} }
});

// Toolbar icon: reveal the control bar. If the page script is missing or broken, show an on-page diagnostic.
function diagFn(note) {
  const g = self;
  const info = {
    note: note, url: location.href, time: new Date().toString(),
    parser: !!g.__IGA_PARSER__, namespace: !!g.IGA, modules: g.IGA ? Object.keys(g.IGA) : [],
    contentScriptRan: !!g.__IGA_CONTENT__, loadErrors: g.__IGA_ERRS || 'guard.js not loaded (script not injected)',
    barInPage: !!document.getElementById('iga-host'), hasMain: !!document.querySelector('main, [role="main"]'),
    userAgent: navigator.userAgent
  };
  const old = document.getElementById('iga-diag'); if (old) old.remove();
  const box = document.createElement('div');
  box.id = 'iga-diag';
  box.style.cssText = 'position:fixed;top:10px;right:10px;z-index:2147483647;background:#111;color:#fff;border:2px solid #f55;border-radius:10px;padding:10px;width:440px;font:12px monospace';
  const t = document.createElement('div'); t.textContent = 'IG Profile Analyzer diagnostic (copy and send)'; t.style.cssText = 'font-weight:700;margin-bottom:6px';
  const ta = document.createElement('textarea'); ta.value = JSON.stringify(info, null, 2); ta.readOnly = true;
  ta.style.cssText = 'width:100%;height:220px;background:#000;color:#9f9;border:1px solid #333;font:11px monospace';
  const cp = document.createElement('button'); cp.textContent = 'Copy';
  cp.onclick = () => { ta.select(); try { document.execCommand('copy'); cp.textContent = 'Copied'; } catch (e) { cp.textContent = 'Press Ctrl+C'; } };
  const x = document.createElement('button'); x.textContent = 'Close'; x.onclick = () => box.remove();
  cp.style.cssText = x.style.cssText = 'margin:6px 6px 0 0;padding:4px 10px;cursor:pointer';
  box.append(t, ta, cp, x); document.body.appendChild(box);
  return info;
}
const FILES = ['guard.js', 'parser.js', 'analytics.js', 'report.js', 'sorter.js', 'overlay.js', 'ui.js', 'content.js'];
async function showDiag(tabId, note) {
  try { await chrome.scripting.executeScript({ target: { tabId: tabId }, world: 'ISOLATED', func: diagFn, args: [note] }); }
  catch (e) { chrome.action.setBadgeText({ tabId: tabId, text: 'ERR' }); }
}
chrome.action.onClicked.addListener((tab) => {
  if (!tab || tab.id == null) return;
  chrome.tabs.sendMessage(tab.id, { type: 'iga_focus' }, async (res) => {
    if (!chrome.runtime.lastError) {
      if (res && res.ok === false) await showDiag(tab.id, 'content script alive but page is not a profile: ' + res.reason);
      return;
    }
    // Content script did not answer. Try injecting it now, then report what happened.
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', files: ['parser.js', 'injected.js'] });
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'ISOLATED', files: FILES });
    } catch (e) { await showDiag(tab.id, 'manual injection failed: ' + (e && e.message)); return; }
    setTimeout(() => showDiag(tab.id, 'content script had not answered; injected manually (reload page afterwards)'), 1200);
  });
});
