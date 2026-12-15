'use strict';
/* =====================================================================
   CORE · utilities, i18n, icons, permissions, store, UI kit, charts
   ===================================================================== */
const APP_VERSION = 3;
const STORE_KEY = 'amonra_smai_prototype_v' + APP_VERSION;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const attr = s => esc(s).replace(/`/g, '&#96;');
let LANG = 'ar';
const L = (ar, en) => LANG === 'ar' ? ar : (en ?? ar);
const LX = o => o ? (LANG === 'ar' ? o.ar : (o.en || o.ar)) : '';
const DAY = 864e5, HOUR = 36e5, MIN = 6e4;
const now = () => Date.now();
const uid = p => (p || 'id') + '_' + Math.random().toString(36).slice(2, 9);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sum = a => a.reduce((x, y) => x + (+y || 0), 0);
const avg = a => a.length ? sum(a) / a.length : 0;
const pick = (a, r = Math.random) => a[Math.floor(r() * a.length)];
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const startOfDay = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const pad = n => String(n).padStart(2, '0');
const fmtNum = (n, d = 0) => (n == null || isNaN(n)) ? '–' : Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtK = n => n >= 1e6 ? fmtNum(n / 1e6, 1) + 'M' : n >= 1e4 ? fmtNum(n / 1e3, 1) + 'K' : fmtNum(n);
const fmtMoney = (n, d = 0) => fmtNum(n, d) + ' ' + L('ج.م', 'EGP');
const fmtUSD = (n, d = 2) => '$' + fmtNum(n, d);
const fmtPct = (n, d = 1) => (n == null || isNaN(n) || !isFinite(n)) ? '–' : fmtNum(n, d) + '%';
const fmtDate = t => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const fmtTime = t => { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const fmtDT = t => fmtDate(t) + ' ' + fmtTime(t);
const fmtDur = sec => { if (sec == null || isNaN(sec)) return '–'; if (sec < 60) return Math.round(sec) + L('ث', 's'); const m = sec / 60; if (m < 60) return fmtNum(m, m < 10 ? 1 : 0) + L(' د', 'm'); return fmtNum(m / 60, 1) + L(' س', 'h'); };
function timeAgo(t) {
  const s = (now() - t) / 1000;
  if (s < 60) return L('الآن', 'now');
  if (s < 3600) return L('منذ ' + Math.floor(s / 60) + ' د', Math.floor(s / 60) + 'm ago');
  if (s < 86400) return L('منذ ' + Math.floor(s / 3600) + ' س', Math.floor(s / 3600) + 'h ago');
  if (s < 86400 * 7) return L('منذ ' + Math.floor(s / 86400) + ' يوم', Math.floor(s / 86400) + 'd ago');
  return fmtDate(t);
}
const DOW_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const DOW_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const MON_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dow = i => L(DOW_AR[i], DOW_EN[i]);
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const isArabic = s => /[؀-ۿ]/.test(s || '');
const stripEmoji = s => s.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}]️?/gu, '').replace(/ {2,}/g, ' ');
function download(name, content, mime) { const b = new Blob([content], { type: mime || 'text/plain' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
function toCSV(rows) { return '﻿' + rows.map(r => r.map(v => { v = String(v ?? ''); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(',')).join('\n'); }
async function copyText(t) { try { await navigator.clipboard.writeText(t); return true; } catch (e) { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (_) { } ta.remove(); return ok; } }

/* ---------- Icons (inline SVG, no external dependency) ---------- */
const IP = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  bot: '<rect x="3" y="8" width="18" height="12" rx="3"/><path d="M12 8V4"/><circle cx="12" cy="3" r="1"/><path d="M9 13v1M15 13v1"/><path d="M9.5 17h5"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
  comment: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
  megaphone: '<path d="m3 11 15-6v14L3 13v-2z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/><path d="M21 9v4"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  userplus: '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><path d="M20 8v6M23 11h-6"/>',
  target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 6-6"/>',
  bars: '<line x1="12" y1="20" x2="12" y2="10"/><line x1="18" y1="20" x2="18" y2="4"/><line x1="6" y1="20" x2="6" y2="16"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  shieldcheck: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  plug: '<path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  checkc: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  xc: '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6M9 9l6 6"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  minus: '<line x1="5" y1="12" x2="19" y2="12"/>',
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>',
  menu: '<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>',
  panel: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M15 3v18"/>',
  send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
  clip: '<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
  video: '<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/>',
  sparkles: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/><path d="M5 2l.6 1.4L7 4l-1.4.6L5 6l-.6-1.4L3 4l1.4-.6z"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  filter: '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  refresh: '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
  eyeoff: '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  ext: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  list: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
  columns: '<rect x="3" y="3" width="5" height="18" rx="1"/><rect x="10" y="3" width="5" height="12" rx="1"/><rect x="17" y="3" width="4" height="15" rx="1"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  pause: '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>',
  alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  tag: '<path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>',
  note: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
  swap: '<polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
  chevd: '<polyline points="6 9 12 15 18 9"/>',
  chevl: '<polyline points="15 18 9 12 15 6"/>',
  chevr: '<polyline points="9 18 15 12 9 6"/>',
  more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
  heart: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>',
  thumb: '<path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>',
  dollar: '<line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  trendup: '<polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/>',
  trenddown: '<polyline points="23 18 13.5 8.5 8.5 13.5 1 6"/><polyline points="17 18 23 18 23 12"/>',
  building: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01"/>',
  hand: '<path d="M18 11V6a2 2 0 0 0-4 0v5"/><path d="M14 10V4a2 2 0 0 0-4 0v6"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>',
  db: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>',
  key: '<path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4"/>',
  webhook: '<path d="M18 16.98h-5.99c-1.1 0-1.95.94-2.48 1.9A4 4 0 0 1 2 17c.01-.7.2-1.4.57-2"/><path d="m6 17 3.13-5.78c.53-.97.1-2.18-.5-3.1a4 4 0 1 1 6.89-4.06"/><path d="m12 6 3.13 5.73C15.66 12.7 16.9 13 18 13a4 4 0 0 1 0 8"/>',
  fb: '<path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>',
  ig: '<rect x="2" y="2" width="20" height="20" rx="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/>',
  messenger: '<path d="M12 2C6.5 2 2 6.1 2 11.2c0 2.9 1.4 5.4 3.7 7.1V22l3.4-1.9c.9.3 1.9.4 2.9.4 5.5 0 10-4.1 10-9.2S17.5 2 12 2z"/><path d="m7 13 3-3 3 2 4-4"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  grip: '<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>',
  history: '<path d="M3 3v5h5"/><path d="M3.05 13A9 9 0 1 0 6 5.3L3 8"/><path d="M12 7v5l4 2"/>',
  palette: '<circle cx="13.5" cy="6.5" r="1.5"/><circle cx="17.5" cy="10.5" r="1.5"/><circle cx="8.5" cy="7.5" r="1.5"/><circle cx="6.5" cy="12.5" r="1.5"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.5-.67 1.5-1.5 0-.39-.15-.74-.39-1.01-.23-.26-.38-.61-.38-.99 0-.83.67-1.5 1.5-1.5H16c3.31 0 6-2.69 6-6 0-4.96-4.49-9-10-9z"/>',
  lightbulb: '<path d="M9 18h6M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/>',
  wand: '<path d="m15 4-1 1 5 5 1-1a3.5 3.5 0 0 0-5-5z"/><path d="m14 5-11 11 5 5 11-11"/>',
  test: '<path d="M9 2v6L4 18a2 2 0 0 0 2 3h12a2 2 0 0 0 2-3l-5-10V2"/><path d="M8 2h8M7 14h10"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
};
const ic = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${IP[n] || IP.info}</svg>`;
const chIcon = ch => ch === 'instagram' ? `<span class="ch-ic ch-ig" title="Instagram">${ic('ig')}</span>` : `<span class="ch-ic ch-fb" title="${ch === 'messenger' ? 'Messenger' : 'Facebook'}">${ic(ch === 'messenger' ? 'messenger' : 'fb')}</span>`;
const AV_COLORS = ['#0093e9', '#31c860', '#f96a74', '#ff6a00', '#8b5cf6', '#2f6fed', '#14b8a6', '#e11d48', '#ca8a04', '#0891b2'];
const avColor = s => AV_COLORS[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % AV_COLORS.length];
const initials = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const avatar = (name, cls = '', ch) => `<span class="avatar ${cls}" style="background:${avColor(name)}">${esc(initials(name))}${ch ? chIcon(ch) : ''}</span>`;

/* ---------- Permissions model ---------- */
const MODULES = [
  { k: 'dashboard', ar: 'لوحة التحكم', en: 'Dashboard', acts: ['view'] },
  { k: 'inbox', ar: 'صندوق الرسائل', en: 'Unified Inbox', acts: ['view', 'reply', 'assign', 'ai_toggle', 'notes'] },
  { k: 'ai', ar: 'مساعد الذكاء الاصطناعي', en: 'AI Assistant', acts: ['view', 'edit', 'playground'] },
  { k: 'kb', ar: 'قاعدة المعرفة', en: 'Knowledge Base', acts: ['view', 'edit', 'approve'] },
  { k: 'comments', ar: 'التعليقات', en: 'Comments', acts: ['view', 'reply', 'hide', 'delete'] },
  { k: 'content', ar: 'المحتوى', en: 'Content', acts: ['view', 'create', 'approve', 'publish'] },
  { k: 'ads', ar: 'الحملات الإعلانية', en: 'Ads', acts: ['view', 'request', 'approve'] },
  { k: 'leads', ar: 'العملاء المحتملون', en: 'Leads', acts: ['view', 'edit', 'export'] },
  { k: 'automation', ar: 'الأتمتة', en: 'Automation', acts: ['view', 'edit'] },
  { k: 'reports', ar: 'التقارير', en: 'Reports', acts: ['view', 'export'] },
  { k: 'approvals', ar: 'مركز الموافقات', en: 'Approvals', acts: ['view'] },
  { k: 'users', ar: 'المستخدمون والصلاحيات', en: 'Users & Roles', acts: ['view', 'manage'] },
  { k: 'audit', ar: 'سجل التدقيق', en: 'Audit Log', acts: ['view'] },
  { k: 'integrations', ar: 'التكاملات', en: 'Integrations', acts: ['view', 'manage'] },
  { k: 'settings', ar: 'الإعدادات', en: 'Settings', acts: ['view', 'manage'] },
];
const ACTS = { view: ['عرض', 'View'], reply: ['رد', 'Reply'], assign: ['تعيين', 'Assign'], ai_toggle: ['تشغيل/إيقاف AI', 'Toggle AI'], notes: ['ملاحظات داخلية', 'Internal notes'], edit: ['تعديل', 'Edit'], playground: ['تجربة', 'Playground'], approve: ['اعتماد', 'Approve'], hide: ['إخفاء', 'Hide'], delete: ['حذف', 'Delete'], create: ['إنشاء', 'Create'], publish: ['نشر', 'Publish'], request: ['طلب تعديل', 'Request change'], export: ['تصدير', 'Export'], manage: ['إدارة', 'Manage'] };
const actLabel = a => L(ACTS[a][0], ACTS[a][1]);
function allPerms() { const o = {}; MODULES.forEach(m => m.acts.forEach(a => o[m.k + '.' + a] = true)); return o; }
function permsFrom(list) { const o = {}; list.forEach(p => { if (p.endsWith('.*')) { const m = MODULES.find(x => x.k === p.slice(0, -2)); m && m.acts.forEach(a => o[m.k + '.' + a] = true); } else o[p] = true; }); return o; }

let DB = null, CUR = null;
const UI = { route: 'dashboard', args: [], liveSim: false };
function can(p) { if (!CUR) return false; const r = DB.roles.find(x => x.id === CUR.roleId); return !!(r && (r.id === 'super_admin' || r.perms[p])); }
const dis = p => can(p) ? '' : ` disabled title="${attr(L('لا تملك صلاحية لهذا الإجراء', 'You do not have permission for this action'))}"`;
function need(p) { if (can(p)) return true; toast(L('غير مسموح: هذا الإجراء يتطلب صلاحية', 'Not allowed: requires permission') + ' «' + p + '»', 'danger'); return false; }
const userById = id => DB.users.find(u => u.id === id);
const roleById = id => DB.roles.find(r => r.id === id);
const userName = id => id === 'ai' ? L('المساعد الذكي', 'AI Assistant') : id === 'system' ? L('النظام', 'System') : (userById(id)?.name || L('غير معيّن', 'Unassigned'));
const pageById = id => DB.pages.find(p => p.id === id);
const campById = id => DB.campaigns.find(c => c.id === id);

/* ---------- Store ---------- */
function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(DB)); } catch (e) { toast(L('تعذّر الحفظ في LocalStorage (المساحة ممتلئة؟)', 'Could not save to LocalStorage (quota?)'), 'danger'); } }
function load() {
  let raw = null; try { raw = localStorage.getItem(STORE_KEY); } catch (e) { }
  if (raw) { try { DB = JSON.parse(raw); if (DB && DB.v === APP_VERSION) return; } catch (e) { } }
  DB = seed(); save();
}
function resetDemo() { confirmDlg(L('سيتم حذف كل التغييرات المحفوظة محلياً وإعادة تحميل البيانات التجريبية. متابعة؟', 'All local changes will be erased and demo data reloaded. Continue?'), () => { localStorage.removeItem(STORE_KEY); location.hash = '#/dashboard'; location.reload(); }, { danger: true, ok: L('إعادة الضبط', 'Reset') }); }
function audit(action, target, details) { DB.audit.unshift({ id: uid('au'), at: now(), user: CUR ? CUR.id : 'system', role: CUR ? CUR.roleId : '', action, target: target || '', details: details || '' }); if (DB.audit.length > 1500) DB.audit.length = 1500; }
function notify(text, link, kind) { DB.notifications.unshift({ id: uid('nt'), at: now(), text, link: link || '', kind: kind || 'info', read: false }); if (DB.notifications.length > 120) DB.notifications.length = 120; renderTopbar(); }

/* ---------- UI kit: toast, modal, drawer, dropdown, confirm ---------- */
function toast(msg, type = '', ms = 2800) {
  const el = document.createElement('div'); el.className = 'toast ' + type;
  el.innerHTML = ic(type === 'success' ? 'checkc' : type === 'danger' ? 'alert' : type === 'ai' ? 'sparkles' : 'info') + '<span>' + esc(msg) + '</span>';
  $('#toasts').appendChild(el); setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = 0; setTimeout(() => el.remove(), 300); }, ms);
}
let MODALS = [];
function openModal({ title, body, footer, size = '', onClose, icon }) {
  const ov = document.createElement('div'); ov.className = 'overlay';
  ov.innerHTML = `<div class="modal ${size}" role="dialog" aria-modal="true"><div class="modal-h">${icon ? ic(icon) : ''}<h3>${title}</h3><button class="btn btn-ghost btn-sm btn-icon x" data-close aria-label="close">${ic('x')}</button></div><div class="modal-b">${body}</div>${footer !== false ? `<div class="modal-f">${footer || `<button class="btn" data-close>${L('إغلاق', 'Close')}</button>`}</div>` : ''}</div>`;
  ov.addEventListener('mousedown', e => { if (e.target === ov) closeModal(); });
  ov.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => closeModal()));
  $('#layer').appendChild(ov); MODALS.push({ ov, onClose });
  setTimeout(() => { const f = ov.querySelector('[autofocus],.modal-b input:not([type=checkbox]):not([type=radio]):not([type=file]),.modal-b textarea'); f && f.focus(); }, 50);
  return ov.querySelector('.modal');
}
function closeModal() { const m = MODALS.pop(); if (!m) return; m.ov.remove(); m.onClose && m.onClose(); }
function confirmDlg(msg, onYes, { danger, ok, title, extra } = {}) {
  const m = openModal({ title: title || L('تأكيد', 'Confirm'), size: 'sm', icon: danger ? 'alert' : 'info', body: `<div style="line-height:1.8">${msg}</div>${extra || ''}`, footer: `<button class="btn" data-close>${L('إلغاء', 'Cancel')}</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="cfYes">${ok || L('تأكيد', 'Confirm')}</button>` });
  m.querySelector('#cfYes').onclick = () => { const r = onYes(m); if (r !== false) closeModal(); };
}
let DRAWER = null;
function openDrawer({ title, body, footer, onClose }) {
  closeDrawer();
  const ov = document.createElement('div'); ov.className = 'drawer-ov'; ov.onclick = closeDrawer;
  const d = document.createElement('aside'); d.className = 'drawer';
  d.innerHTML = `<div class="drawer-h"><h3 class="grow">${title}</h3><button class="btn btn-ghost btn-sm btn-icon" onclick="closeDrawer()">${ic('x')}</button></div><div class="drawer-b">${body}</div>${footer ? `<div class="drawer-f">${footer}</div>` : ''}`;
  $('#layer').append(ov, d); DRAWER = { ov, d, onClose }; return d;
}
function closeDrawer() { if (!DRAWER) return; DRAWER.ov.remove(); DRAWER.d.remove(); const c = DRAWER.onClose; DRAWER = null; c && c(); }
let DD = null;
function openDropdown(anchor, html, { width, align } = {}) {
  closeDropdown();
  const r = anchor.getBoundingClientRect(); const d = document.createElement('div'); d.className = 'dropdown'; d.innerHTML = html;
  if (width) d.style.width = width + 'px';
  document.body.appendChild(d);
  const w = d.offsetWidth; let left = (LANG === 'ar' ? r.left : r.right - w); if (align === 'start') left = LANG === 'ar' ? r.right - w : r.left;
  left = clamp(left, 8, innerWidth - w - 8);
  let top = r.bottom + 6; if (top + d.offsetHeight > innerHeight - 8) top = Math.max(8, r.top - d.offsetHeight - 6);
  d.style.left = left + 'px'; d.style.top = top + 'px'; d.style.position = 'fixed';
  DD = d; setTimeout(() => document.addEventListener('mousedown', ddOutside), 0); return d;
}
function ddOutside(e) { if (DD && !DD.contains(e.target)) closeDropdown(); }
function closeDropdown() { if (DD) { DD.remove(); DD = null; document.removeEventListener('mousedown', ddOutside); } }
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (DD) closeDropdown(); else if (MODALS.length) closeModal(); else if (DRAWER) closeDrawer(); } });

/* ---------- State helpers ---------- */
const emptyState = (icon, title, text, action = '') => `<div class="empty"><div class="e-ic">${ic(icon, 'xl')}</div><h4>${title}</h4>${text ? `<p>${text}</p>` : ''}${action ? `<div class="mt-8">${action}</div>` : ''}</div>`;
const errorState = (msg, retry) => `<div class="empty err-state"><div class="e-ic">${ic('alert', 'xl')}</div><h4>${L('حدث خطأ أثناء تحميل البيانات', 'Something went wrong while loading')}</h4><p>${esc(msg)}</p><div class="mt-8"><button class="btn btn-primary" onclick="${retry}">${ic('refresh')} ${L('إعادة المحاولة', 'Retry')}</button></div></div>`;
const skeleton = () => `<div class="page-head"><div><div class="skel" style="width:220px;height:24px"></div><div class="skel mt-8" style="width:320px;height:14px"></div></div></div><div class="kpis">${'<div class="skel" style="height:104px"></div>'.repeat(8)}</div><div class="grid g-2-1 mt-16"><div class="skel" style="height:300px"></div><div class="skel" style="height:300px"></div></div>`;
const badge = (txt, tone = 'gray', icon) => `<span class="badge b-${tone}">${icon ? ic(icon) : ''}${txt}</span>`;
const sw = (checked, onchange, disabled, id) => `<label class="switch"><input type="checkbox" ${id ? `id="${id}"` : ''} ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''} onchange="${onchange}"><span class="sl"></span></label>`;
const opt = (v, label, sel) => `<option value="${attr(v)}" ${String(sel) === String(v) ? 'selected' : ''}>${esc(label)}</option>`;
const deltaHtml = (cur, prev, invert) => { if (!prev) return `<span class="delta flat">–</span>`; const d = (cur - prev) / prev * 100; const good = invert ? d < 0 : d > 0; const cls = Math.abs(d) < 0.5 ? 'flat' : good ? 'up' : 'down'; return `<span class="delta ${cls}">${d > 0 ? '▲' : d < 0 ? '▼' : ''} ${fmtNum(Math.abs(d), 1)}%</span>`; };

/* ---------- Charts (lightweight SVG, interactive tooltips) ---------- */
let TIP = null;
function tipShow(html, x, y) { if (!TIP) { TIP = document.createElement('div'); TIP.className = 'tip'; document.body.appendChild(TIP); } TIP.innerHTML = html; TIP.style.display = 'block'; const w = TIP.offsetWidth, h = TIP.offsetHeight; TIP.style.left = clamp(x + 14, 6, innerWidth - w - 6) + 'px'; TIP.style.top = clamp(y - h - 10, 6, innerHeight - h - 6) + 'px'; }
function tipHide() { if (TIP) TIP.style.display = 'none'; }
function niceMax(v) { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }
const CHART_STATE = {};
function lineChart(el, { labels, series, height = 240, yFmt = fmtK, area = true, y2 }) {
  if (!el) return; const key = el.id; const hidden = CHART_STATE[key] || {};
  const W = Math.max(el.clientWidth, 280), H = height, P = { l: 44, r: y2 ? 44 : 12, t: 10, b: 26 };
  const vis = series.filter(s => !hidden[s.name]); const left = vis.filter(s => !s.right), right = vis.filter(s => s.right);
  const maxL = niceMax(Math.max(1, ...left.flatMap(s => s.data))); const maxR = niceMax(Math.max(1, ...right.flatMap(s => s.data)));
  const n = labels.length, iw = W - P.l - P.r, ih = H - P.t - P.b;
  const X = i => P.l + (n <= 1 ? iw / 2 : i * iw / (n - 1)); const Y = (v, r) => P.t + ih - v / (r ? maxR : maxL) * ih;
  let g = '';
  for (let k = 0; k <= 4; k++) { const v = maxL * k / 4, y = Y(v); g += `<line class="gridl" x1="${P.l}" x2="${W - P.r}" y1="${y}" y2="${y}"/><text x="${P.l - 6}" y="${y + 3}" text-anchor="end">${yFmt(v)}</text>`; if (y2 && right.length) g += `<text x="${W - P.r + 6}" y="${y + 3}">${y2(maxR * k / 4)}</text>`; }
  const step = Math.ceil(n / Math.max(2, Math.floor(iw / 70)));
  labels.forEach((l, i) => { if (i % step === 0 || i === n - 1) g += `<text x="${X(i)}" y="${H - 6}" text-anchor="middle">${esc(l)}</text>`; });
  vis.forEach(s => {
    const pts = s.data.map((v, i) => [X(i), Y(v, s.right)]);
    const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
    if (area && !s.dashed && !s.right) g += `<path d="${d} L${X(n - 1)} ${P.t + ih} L${X(0)} ${P.t + ih} Z" fill="${s.color}" opacity=".08"/>`;
    g += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.dashed ? 1.6 : 2.2}" ${s.dashed ? 'stroke-dasharray="5 4"' : ''} stroke-linejoin="round" stroke-linecap="round"/>`;
  });
  g += `<line id="${key}_vl" x1="0" x2="0" y1="${P.t}" y2="${P.t + ih}" stroke="var(--faint)" stroke-dasharray="3 3" style="display:none"/><g id="${key}_dots"></g><rect x="${P.l}" y="${P.t}" width="${iw}" height="${ih}" fill="transparent" id="${key}_hit"/>`;
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}">${g}</svg><div class="legend">${series.map(s => `<span class="${hidden[s.name] ? 'off' : ''}" data-s="${attr(s.name)}"><i style="background:${s.color}${s.dashed ? ';opacity:.5' : ''}"></i>${esc(s.name)}</span>`).join('')}</div>`;
  const hit = $('#' + key + '_hit', el), vl = $('#' + key + '_vl', el), dots = $('#' + key + '_dots', el), svg = $('svg', el);
  hit.addEventListener('mousemove', e => {
    const r = svg.getBoundingClientRect(); const x = (e.clientX - r.left) * W / r.width; const i = clamp(Math.round((x - P.l) / (iw / Math.max(1, n - 1))), 0, n - 1);
    vl.setAttribute('x1', X(i)); vl.setAttribute('x2', X(i)); vl.style.display = '';
    dots.innerHTML = vis.map(s => `<circle cx="${X(i)}" cy="${Y(s.data[i], s.right)}" r="3.5" fill="${s.color}" stroke="var(--surface)" stroke-width="2"/>`).join('');
    tipShow(`<div class="t-h">${esc(labels[i])}</div>` + vis.map(s => `<div class="t-r"><span><i class="dot" style="background:${s.color}"></i> ${esc(s.name)}</span><b>${(s.fmt || yFmt)(s.data[i])}</b></div>`).join(''), e.clientX, e.clientY);
  });
  hit.addEventListener('mouseleave', () => { vl.style.display = 'none'; dots.innerHTML = ''; tipHide(); });
  $$('.legend span', el).forEach(sp => sp.onclick = () => { CHART_STATE[key] = { ...hidden, [sp.dataset.s]: !hidden[sp.dataset.s] }; lineChart(el, { labels, series, height, yFmt, area, y2 }); });
}
function barChart(el, { labels, series, height = 240, yFmt = fmtK, stacked = false }) {
  if (!el) return; const W = Math.max(el.clientWidth, 280), H = height, P = { l: 44, r: 10, t: 10, b: 26 };
  const n = labels.length, iw = W - P.l - P.r, ih = H - P.t - P.b;
  const totals = labels.map((_, i) => stacked ? sum(series.map(s => s.data[i])) : Math.max(...series.map(s => s.data[i])));
  const max = niceMax(Math.max(1, ...totals)); const bw = iw / n; const gw = bw * .68; const sbw = stacked ? gw : gw / series.length;
  const Y = v => P.t + ih - v / max * ih; let g = '';
  for (let k = 0; k <= 4; k++) { const v = max * k / 4; g += `<line class="gridl" x1="${P.l}" x2="${W - P.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${P.l - 6}" y="${Y(v) + 3}" text-anchor="end">${yFmt(v)}</text>`; }
  const step = Math.ceil(n / Math.max(2, Math.floor(iw / 60)));
  labels.forEach((l, i) => {
    const x0 = P.l + i * bw + (bw - gw) / 2; let acc = 0;
    series.forEach((s, j) => { const v = s.data[i] || 0; const h = v / max * ih; const x = stacked ? x0 : x0 + j * sbw; const y = stacked ? Y(acc + v) : Y(v); acc += v; g += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(1, sbw - (stacked ? 0 : 2)).toFixed(1)}" height="${Math.max(0, h).toFixed(1)}" rx="3" fill="${s.color}" data-i="${i}" class="bar-r"/>`; });
    if (i % step === 0 || i === n - 1) g += `<text x="${P.l + i * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${esc(l)}</text>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}">${g}</svg>${series.length > 1 ? `<div class="legend">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>` : ''}`;
  $$('.bar-r', el).forEach(r => { r.addEventListener('mousemove', e => { const i = +r.dataset.i; tipShow(`<div class="t-h">${esc(labels[i])}</div>` + series.map(s => `<div class="t-r"><span><i class="dot" style="background:${s.color}"></i> ${esc(s.name)}</span><b>${(s.fmt || yFmt)(s.data[i])}</b></div>`).join(''), e.clientX, e.clientY); }); r.addEventListener('mouseleave', tipHide); });
}
function donut(el, { items, size = 168, center, fmt = fmtNum }) {
  if (!el) return; const total = sum(items.map(i => i.value)) || 1; const R = size / 2, r = R * .64; let a0 = -Math.PI / 2; let g = '';
  items.forEach((it, i) => {
    const a1 = a0 + it.value / total * Math.PI * 2 * .9999; const large = a1 - a0 > Math.PI ? 1 : 0;
    const p = (a, rr) => [R + rr * Math.cos(a), R + rr * Math.sin(a)];
    const [x1, y1] = p(a0, R), [x2, y2] = p(a1, R), [x3, y3] = p(a1, r), [x4, y4] = p(a0, r);
    if (it.value > 0) g += `<path d="M${x1} ${y1} A${R} ${R} 0 ${large} 1 ${x2} ${y2} L${x3} ${y3} A${r} ${r} 0 ${large} 0 ${x4} ${y4} Z" fill="${it.color}" data-i="${i}" class="dn-s" stroke="var(--surface)" stroke-width="2"/>`;
    a0 = a1;
  });
  el.innerHTML = `<div class="donut-wrap"><div style="position:relative;width:${size}px;height:${size}px;flex:none"><svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">${g}</svg><div style="position:absolute;inset:0;display:grid;place-items:center;text-align:center;pointer-events:none"><div><div style="font-size:20px;font-weight:700" class="tnum">${center ? center.value : fmt(total)}</div><div class="xs muted">${center ? center.label : L('الإجمالي', 'Total')}</div></div></div></div><div class="donut-legend">${items.map(i => `<div class="r"><i class="dot" style="background:${i.color}"></i><span>${esc(i.label)}</span><b>${fmt(i.value)} <span class="faint xs">(${fmtNum(i.value / total * 100, 0)}%)</span></b></div>`).join('')}</div></div>`;
  $$('.dn-s', el).forEach(s => { s.addEventListener('mousemove', e => { const it = items[+s.dataset.i]; tipShow(`<div class="t-r"><span><i class="dot" style="background:${it.color}"></i> ${esc(it.label)}</span><b>${fmt(it.value)}</b></div>`, e.clientX, e.clientY); }); s.addEventListener('mouseleave', tipHide); });
}
function hbars(items, fmt = fmtNum) { const max = Math.max(1, ...items.map(i => i.value)); return `<div class="hbar">${items.map(i => `<div class="r"><span class="ellipsis" title="${attr(i.label)}">${esc(i.label)}</span><div class="bar"><span style="width:${i.value / max * 100}%;background:${i.color || 'var(--accent)'}"></span></div><b class="tnum">${fmt(i.value)}</b></div>`).join('')}</div>`; }
function sparkline(data, color = '#2f6fed', w = 70, h = 24) { if (!data || !data.length) return ''; const mx = Math.max(...data), mn = Math.min(...data); const rg = mx - mn || 1; const pts = data.map((v, i) => `${(i / (data.length - 1) * w).toFixed(1)},${(h - 2 - (v - mn) / rg * (h - 4)).toFixed(1)}`).join(' '); return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="direction:ltr"><polyline vector-effect="non-scaling-stroke" points="${pts}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linejoin="round"/></svg>`; }
