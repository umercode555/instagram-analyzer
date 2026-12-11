/* guard.js — first isolated script. Records load errors so the toolbar icon can report them. */
(function () {
  'use strict';
  self.__IGA_ERRS = [];
  const rec = (m) => { try { self.__IGA_ERRS.push(String(m).slice(0, 300)); } catch (e) { /* ignore */ } };
  window.addEventListener('error', (e) => { if (e && e.filename && e.filename.indexOf('chrome-extension://') === 0) rec(e.filename.split('/').pop() + ':' + e.lineno + ' ' + e.message); });
  window.addEventListener('unhandledrejection', (e) => { const st = e && e.reason && e.reason.stack; if (st && st.indexOf('chrome-extension://') !== -1) rec('promise: ' + (e.reason.message || e.reason)); });
})();
