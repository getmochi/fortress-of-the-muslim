'use strict';
/* Fortress of the Muslim — UI */
const TOKEN = new URLSearchParams(location.search).get('t') || '';
const $ = (s, el = document) => el.querySelector(s);

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(9)) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
// DESKTOP = running inside the Windows app (it passes a token). Otherwise it's the web/phone version.
const DESKTOP = !!TOKEN;
const LS_KEY = 'fortress-state';
const api = (path, body) => !DESKTOP ? webApi(path, body) : fetch('/api/' + path, {
  method: body ? 'POST' : 'GET', headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
}).then(r => { if (!r.ok) throw new Error(path + ' ' + r.status); return r.json(); });

// Web version: progress and settings stay on the phone (browser storage), links open in a new tab.
async function webApi(path, body) {
  if (path === 'state') {
    if (body) { localStorage.setItem(LS_KEY, JSON.stringify(body)); return { ok: true }; }   // throws if storage is full/blocked → save() reports it
    const raw = localStorage.getItem(LS_KEY);
    try { return JSON.parse(raw || '{}'); }
    catch { try { localStorage.setItem(LS_KEY + '-bad', raw); } catch { /* nothing more we can do */ } return {}; }
  }
  if (path === 'open') { window.open(body.url, '_blank', 'noopener'); return { ok: true }; }
  if (path === 'window') return { phone: false };
  return {};
}

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), msg.length > 40 ? 4500 : 1800);
}

function gradTitle(t) {
  const i = t.lastIndexOf(' ');
  return i < 0 ? h('h1', null, h('span', { class: 'g' }, t)) : h('h1', null, t.slice(0, i + 1), h('span', { class: 'g' }, t.slice(i + 1)));
}

/* ---------------- state ---------------- */
let DATA = { adhkar: [], skipped: [] };
const DEFAULTS = { arSize: 34, showEn: true, showVirtue: true, autoNext: true, theme: 'light', tahlilCount: 10 };
const SESSIONS = ['morning', 'evening'];
let S = { settings: { ...DEFAULTS }, progress: {} };
let PHONE = false; // Phone view (the window is phone-sized), desktop app only
async function setPhone(on) {
  PHONE = on; render();                       // update the screen straight away
  try { PHONE = (await api('window', { phone: on })).phone; } catch { /* the window didn't answer; keep what we showed */ }
  render();
}
// Maximized or stretched the window while in Phone view → that ends Phone view.
let phoneResizeT;
window.addEventListener('resize', () => {
  clearTimeout(phoneResizeT);
  phoneResizeT = setTimeout(() => { if (PHONE && window.innerWidth > 760) setPhone(false); }, 300);
});

// Whatever was stored (or hand-edited) is brought back to a known-good shape, so a bad file can't break the page.
function cleanState(raw) {
  const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
  const st = { ...DEFAULTS }, r = isObj(raw) && isObj(raw.settings) ? raw.settings : {};
  if (Number.isFinite(+r.arSize)) st.arSize = Math.max(24, Math.min(56, Math.round(+r.arSize)));
  for (const k of ['showEn', 'showVirtue', 'autoNext']) if (typeof r[k] === 'boolean') st[k] = r[k];
  if (['light', 'dark', 'system'].includes(r.theme)) st.theme = r.theme;
  if (Number.isInteger(r.tahlilCount) && r.tahlilCount > 0) st.tahlilCount = r.tahlilCount;
  const progress = {};
  if (isObj(raw) && isObj(raw.progress)) for (const [day, v] of Object.entries(raw.progress)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !isObj(v)) continue;
    const d = {};
    for (const ses of SESSIONS) {
      if (!isObj(v[ses])) continue;
      const c = {};
      for (const [id, n] of Object.entries(v[ses])) if (Number.isInteger(n) && n > 0) c[id] = n;
      if (Object.keys(c).length) d[ses] = c;
    }
    if (Object.keys(d).length) progress[day] = d;
  }
  return { settings: st, progress };
}

// Saving: one save at a time, always of the newest state (so an older save can never land after a newer one),
// started straight away (so closing the app right after a tap doesn't lose it).
// LOADED stays false if the saved state could not be read: then nothing is saved, so defaults never replace real data.
let LOADED = false, saving = false, saveAgain = false, saveWarned = false;
async function save() {
  if (!LOADED) return;
  if (saving) { saveAgain = true; return; }
  saving = true;
  do {
    saveAgain = false;
    try { await api('state', S); saveWarned = false; }
    catch { if (!saveWarned) { saveWarned = true; toast(DESKTOP ? "Couldn't save your progress. Check the app's folder isn't read-only." : "Couldn't save on this device (storage is full or blocked)."); } }
  } while (saveAgain);
  saving = false;
}

function today() {
  // the "day" flips at Fajr-ish (3am), so evening adhkar after midnight still count for the same evening
  const d = new Date(Date.now() - 3 * 3600e3);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
const NONE = Object.freeze({});
// peek: today's counts for reading (never creates anything); prog: the same for writing.
function peek(session) { const day = S.progress[today()]; return (day && day[session]) || NONE; }
function prog(session) {
  const day = (S.progress[today()] ||= {});
  return (day[session] ||= {});
}
function pruneOld() {
  const keep = Object.keys(S.progress).sort().slice(-14);
  for (const k of Object.keys(S.progress)) if (!keep.includes(k)) delete S.progress[k];
}

// A new day (3am) while the app stays open — on a phone it can stay open for days:
// show the fresh day instead of yesterday's ticks, and drop days older than two weeks.
let shownDay = '';
function checkDay() {
  if (!shownDay || today() === shownDay) return;
  pruneOld();
  const r = route(), d = defaultSession();
  if (SESSIONS.includes(r) && r !== d) location.hash = '#/' + d;   // hashchange renders
  else render();
}
function armDayTimer() {
  const now = new Date(), next = new Date(now);
  next.setHours(3, 0, 5, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  setTimeout(() => { checkDay(); armDayTimer(); }, next - now);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDay(); });
window.addEventListener('focus', checkDay);

function listFor(session) {
  return DATA.adhkar.filter(a => a.when === 'both' || a.when === session || a.when === 'day');
}
function target(a) {
  if (a.counts) return a.counts.includes(S.settings.tahlilCount) ? S.settings.tahlilCount : a.count;
  return a.count;
}
function textFor(a, session) {
  const ev = session === 'evening';
  return { ar: (ev && a.ar_e) || a.ar, en: (ev && a.en_e) || a.en, other: a.ar_e ? (ev ? a.ar : a.ar_e) : null };
}
let CUR_SESSION = 'morning';
// Words that change between the morning and evening wording, marked so they stand out.
function diffWords(text, other, forced) {
  if (!other || other === text) return [text];
  const A = text.split(' '), B = other.split(' ');
  const n = A.length, m = B.length, L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const keep = new Array(n).fill(false);
  for (let i = 0, j = 0; i < n && j < m;) { if (A[i] === B[j]) { keep[i] = true; i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; }
  if (forced) keep.forEach((_, i) => (keep[i] = !forced.includes(i)));
  const out = [];
  A.forEach((w, i) => { if (i) out.push(' '); out.push(keep[i] ? w : h('span', { class: 'hl', title: 'Different in the ' + (CUR_SESSION === 'evening' ? 'morning' : 'evening') }, w)); });
  return out;
}
function stats(session) {
  const L = listFor(session), p = peek(session);
  const done = L.filter(a => (p[a.id] || 0) >= target(a)).length;
  return { done, total: L.length };
}

/* ---------------- appearance ---------------- */
function applySettings() {
  const r = document.documentElement, st = S.settings;
  const dark = st.theme === 'dark' || (st.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  r.dataset.theme = dark ? 'dark' : 'light';
  r.style.setProperty('--ar-size', st.arSize + 'px');
  document.body.classList.toggle('hide-en', !st.showEn);
  document.body.classList.toggle('hide-virtue', !st.showVirtue);
}

/* ---------------- routing ---------------- */
const NAV = [
  ['morning', '☀', 'Morning'],
  ['evening', '☾', 'Evening'],
  ['all', '▤', 'All adhkar'],
  ['settings', '⚙', 'Settings'],
];
function route() { return (location.hash.slice(2) || defaultSession()); }
const isSession = r => SESSIONS.includes(r);
function defaultSession() { const hr = new Date().getHours(); return hr >= 3 && hr < 14 ? 'morning' : 'evening'; }

function renderNav() {
  const r = route();
  $('#nav').replaceChildren(...NAV.map(([id, ico, label]) => {
    const st = isSession(id) ? stats(id) : null;
    return h('a', { class: r === id ? 'active' : '', href: '#/' + id },
      h('span', { class: 'ico' }, ico), label,
      st ? h('span', { class: 'cnt' }, st.done + '/' + st.total) : null);
  }));
  const row = (label, s) => [
    h('div', { class: 'sb-row' + (s.done === s.total ? ' done' : '') }, label, h('b', null, s.done === s.total ? '✓ Done' : s.done + ' / ' + s.total)),
    h('div', { class: 'minibar' }, h('i', { style: { width: (100 * s.done / s.total) + '%' } })),
  ];
  $('#bottomnav').replaceChildren(...NAV.map(([id, ico, label]) => {
    const st = isSession(id) ? stats(id) : null;
    return h('a', { class: r === id ? 'active' : '', href: '#/' + id },
      h('span', { class: 'ico' }, ico), h('span', { class: 'lb' }, label === 'All adhkar' ? 'All' : label),
      st ? h('span', { class: 'cnt' + (st.done === st.total ? ' done' : '') }, st.done === st.total ? '✓' : st.done + '/' + st.total) : null);
  }));
  $('#sbfoot').replaceChildren(
    !DESKTOP ? null : h('button', { class: 'sb-phone', title: 'See how it looks on a phone', onclick: () => setPhone(true) }, h('span', null, '📱'), 'Phone view'),
    h('div', { class: 'sb-card' },
    h('div', { class: 'sb-card-h' }, 'Today'),
    row('Morning', stats('morning')), row('Evening', stats('evening'))));
  document.body.classList.toggle('phone-mode', PHONE);
  let ex = $('#phone-exit');
  if (PHONE && !ex) document.body.append(h('button', { id: 'phone-exit', onclick: () => setPhone(false) }, '🖥 Exit phone view'));
  if (!PHONE && ex) ex.remove();
}

function render() {
  shownDay = today();
  applySettings();
  renderNav();
  const r = route(), v = $('#view');
  v.replaceChildren();
  if (isSession(r)) renderSession(v, r);
  else if (r === 'all') renderAll(v);
  else if (r === 'settings') renderSettings(v);
}
window.addEventListener('hashchange', () => { render(); $('#main').scrollTop = 0; });

/* ---------------- session page (morning / evening) ---------------- */
let current = null; // id of the dhikr the keyboard acts on

function renderSession(v, session) {
  CUR_SESSION = session;
  const L = listFor(session), p = peek(session), st = stats(session);
  const title = session === 'morning' ? 'Morning adhkar' : 'Evening adhkar';
  const sub = session === 'morning' ? 'From Fajr until sunrise · ' + L.length + ' adhkar' : 'From Asr until Maghrib · ' + L.length + ' adhkar';
  v.append(h('div', { class: 'page-head' },
    h('div', null, gradTitle(title), h('div', { class: 'sub' }, sub)),
    h('div', { class: 'actions' },
      h('button', { class: 'btn secondary small', onclick: () => {
        const day = S.progress[today()];
        if (!day || !day[session] || !Object.keys(day[session]).length) return;
        delete day[session];
        save(); render(); toast('Started over');
      } }, '↺ Start over'))));

  const complete = st.done === st.total;
  v.append(h('div', { class: 'progress' + (complete ? ' complete' : '') },
    h('span', { class: 'lbl' }, complete ? 'All done — BarakAllahu feek' : 'Progress'),
    h('div', { class: 'bar' }, h('i', { style: { width: (100 * st.done / st.total) + '%' } })),
    h('span', { class: 'num' }, st.done + ' / ' + st.total)));

  if (complete) v.append(h('div', { class: 'done-card' },
    h('div', { class: 'big' }, 'اَلۡحَمۡدُ لِلّٰهِ'),
    h('div', { class: 't' }, session === 'morning' ? 'Morning adhkar complete' : 'Evening adhkar complete'),
    h('div', { class: 's' }, 'Your progress resets on its own tomorrow.')));

  let dayLabel = false;
  L.forEach((a, i) => {
    if (a.when === 'day' && !dayLabel) { dayLabel = true; v.append(h('div', { class: 'section-label' }, 'Any time in the day')); }
    v.append(card(a, i + 1, session));
  });
  const cur = L.find(a => a.id === current);
  if (!cur || (p[cur.id] || 0) >= target(cur)) pickCurrent(session);
  markCurrent();
  v.append(h('div', { class: 'keys' }, h('kbd', null, 'Space'), ' count   ', h('kbd', null, 'Backspace'), ' undo   ', h('kbd', null, '↑'), ' ', h('kbd', null, '↓'), ' move'));
}

function ringSvg(n, t) {
  const R = 18, C = 2 * Math.PI * R, f = t ? Math.min(1, n / t) : 0;
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 42 42'); s.setAttribute('class', 'ring');
  s.innerHTML = `<circle class="bg" cx="21" cy="21" r="${R}"/><circle class="fg" cx="21" cy="21" r="${R}" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - f)}"/>`;
  return s;
}

function card(a, no, session) {
  const p = peek(session), n = p[a.id] || 0, t = target(a), done = n >= t;
  const tx = textFor(a, session);
  const chips = [];
  chips.push(h('span', { class: 'chip acc' }, t === 1 ? 'Once' : a.rounds ? t + ' rounds' : t + '×'));
  if (a.when === 'morning') chips.push(h('span', { class: 'chip' }, '☀ Morning only'));
  if (a.when === 'evening') chips.push(h('span', { class: 'chip' }, '☾ Evening only'));
  if (a.note) chips.push(h('span', { class: 'chip note' }, a.note));
  if (a.star) chips.push(h('span', { class: 'chip star' }, '★ V. important'));

  const el = h('div', { class: 'dhikr' + (done ? ' done' : ''), id: 'd-' + a.id, tabindex: '0',
      onclick: e => { if (!e.target.closest('button,a')) { current = a.id; markCurrent(); } } },
    h('div', { class: 'd-head' },
      h('span', { class: 'd-no' }, done ? '✓' : no),
      h('span', { class: 'd-title' }, a.title), chips,
      h('span', { class: 'd-grade' }, a.grade)),
    a.sections ? a.sections.map((sec, k) => h('div', { class: 'd-sec' },
        h('div', { class: 'd-sec-h' }, h('span', { class: 'd-sec-n' }, k + 1), sec.title),
        h('div', { class: 'd-pre' }, sec.pre),
        h('div', { class: 'd-ar', lang: 'ar' }, sec.ar),
        h('p', { class: 'd-en' }, sec.en))) : [
      a.pre ? h('div', { class: 'd-pre' }, a.pre) : null,
      h('div', { class: 'd-ar', lang: 'ar' }, diffWords(tx.ar, tx.other, a.hl_idx)),
      tx.other ? h('div', { class: 'd-hl-note' }, h('span', { class: 'hl-dot' }), (session === 'evening' ? 'Evening' : 'Morning') + ' wording — highlighted words change in the ' + (session === 'evening' ? 'morning' : 'evening')) : null,
      h('p', { class: 'd-en' }, tx.en)],
    a.virtues ? h('div', { class: 'd-virtue d-virtues' }, h('b', null, 'Virtue'),
        a.virtues.map(([head, txt]) => h('div', { class: 'vrow' }, h('div', { class: 'vh' }, head), h('div', null, txt))))
      : a.virtue ? h('div', { class: 'd-virtue' }, h('b', null, 'Virtue'), a.virtue) : null,
    h('div', { class: 'd-foot' },
      h('div', { class: 'refs' }, (a.refs || []).map(r => r.url
        ? h('a', { class: 'ref', title: 'Open on ' + new URL(r.url).host, onclick: () => api('open', { url: r.url }) }, r.label + ' ↗')
        : h('span', { class: 'ref' }, r.label))),
      a.counts ? h('div', { class: 'seg', title: 'How many times' }, a.counts.map(c =>
        h('button', { class: t === c ? 'on' : '', onclick: () => { S.settings.tahlilCount = c; save(); render(); } }, c + '×'))) : null,
      h('div', { class: 'counter' },
        n > 0 ? h('button', { class: 'undo', title: 'Undo one (Backspace)', onclick: () => count(a.id, session, -1) }, '↺') : null,
        t > 1 ? ringSvg(n, t) : null,
        h('button', { class: 'tap' + (done ? ' done' : ''), onclick: () => count(a.id, session, 1) },
          done ? '✓ Done' : t === 1 ? 'Mark as read' : [h('span', { class: 'left' }, t - n), h('span', { class: 'of' }, a.rounds ? (t - n === 1 ? 'round left' : 'rounds left') : 'left')]))));
  return el;
}

function count(id, session, d) {
  if (today() !== shownDay) { checkDay(); return; }            // the day rolled over since the page was drawn: show the new day first
  const L = listFor(session), idx = L.findIndex(x => x.id === id), a = L[idx]; if (!a) return;
  const p = prog(session), t = target(a), n = Math.min(p[id] || 0, t);   // min: the target can have been lowered (1× / 10× / 100×)
  if (d > 0 && n >= t) return;
  const now = Math.max(0, Math.min(t, n + d));
  if (now) p[id] = now; else delete p[id];
  current = id;
  save();
  const old = $('#d-' + id), hadFocus = !!old && old.contains(document.activeElement);
  if ((n >= t) !== (now >= t)) {
    // finished or un-finished: the progress bar, the menu counts and the "all done" card change too
    const y = $('#main').scrollTop;
    render();
    $('#main').scrollTop = y;
  } else if (old) {
    // a plain count: only this card changes, so only this card is redrawn
    old.replaceWith(card(a, idx + 1, session));
    markCurrent();
  }
  const el = $('#d-' + id);
  if (el && d > 0) el.classList.add('pop');
  // keep the keyboard on this card's button while it still has counts left; once it is finished,
  // let go so Space / Enter move on to the next card
  if (el && hadFocus && now < t) { const b = $('.tap', el); if (b) b.focus({ preventScroll: true }); }
  if (d > 0 && now === t && S.settings.autoNext) {
    const next = L.slice(idx + 1).concat(L.slice(0, idx)).find(x => (p[x.id] || 0) < target(x));
    if (next) { current = next.id; markCurrent(); scrollToCard(next.id); }
  }
}

function pickCurrent(session) {
  const L = listFor(session), p = peek(session);
  const next = L.find(x => (p[x.id] || 0) < target(x));
  current = next ? next.id : (L[0] && L[0].id);
}
function markCurrent() {
  document.querySelectorAll('.dhikr.current').forEach(e => e.classList.remove('current'));
  const el = current && $('#d-' + current); if (el) el.classList.add('current');
}
function scrollToCard(id) {
  const el = $('#d-' + id), m = $('#main'); if (!el) return;
  setTimeout(() => m.scrollTo({ top: el.offsetTop - 24, behavior: 'smooth' }), 120);
}

document.addEventListener('keydown', e => {
  const r = route();
  if (!isSession(r) || e.ctrlKey || e.altKey || e.metaKey) return;
  const tgt = e.target instanceof Element ? e.target : null;
  // a focused button or field handles its own keys (Space/Enter press the button); Enter on a link follows the link
  if (tgt && tgt.closest('button,input,textarea,select')) return;
  if (tgt && e.code === 'Enter' && tgt.closest('a[href]')) return;
  const L = listFor(r); if (!L.length) return;
  if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); if (current) count(current, r, 1); }
  else if (e.code === 'Backspace') { e.preventDefault(); if (current) count(current, r, -1); }
  else if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
    e.preventDefault();
    const i = L.findIndex(a => a.id === current);
    const j = Math.max(0, Math.min(L.length - 1, i + (e.code === 'ArrowDown' ? 1 : -1)));
    current = L[j].id; markCurrent(); scrollToCard(current);
  }
});

/* ---------------- all adhkar ---------------- */
let allFilter = 'all';
function renderAll(v) {
  v.append(h('div', { class: 'page-head' },
    h('div', null, gradTitle('All adhkar'), h('div', { class: 'sub' }, DATA.source)),
    h('div', { class: 'seg' }, [['all', 'All'], ['morning', 'Morning'], ['evening', 'Evening']].map(([k, l]) =>
      h('button', { class: allFilter === k ? 'on' : '', onclick: () => { allFilter = k; render(); } }, l)))));
  const L = allFilter === 'all' ? DATA.adhkar : listFor(allFilter);
  const when = a => ({ both: 'Morning & evening', morning: 'Morning', evening: 'Evening', day: 'Any time in the day' })[a.when];
  v.append(h('div', { class: 'panel' }, L.map((a, i) => h('div', { class: 'list-row', onclick: () => {
      const s = a.when === 'evening' ? 'evening' : a.when === 'morning' ? 'morning' : (allFilter === 'evening' ? 'evening' : 'morning');
      current = a.id; location.hash = '#/' + s; setTimeout(() => { markCurrent(); scrollToCard(a.id); }, 60);
    } },
    h('span', { class: 'd-no' }, i + 1),
    h('div', { class: 'lt' }, a.title, h('div', { class: 'd' , style: { fontWeight: 400, fontSize: '12.5px', color: 'var(--ink-3)' } },
      when(a) + ' · ' + (a.counts ? a.counts.join(' / ') + ' times' : a.rounds ? a.count + ' rounds' : a.count === 1 ? 'once' : a.count + ' times') + ' · ' + a.grade)),
    h('div', { class: 'la' }, a.ar || (a.sections && a.sections[0].ar))))));
  v.append(h('div', { class: 'panel' },
    h('h2', null, 'Left out'),
    h('p', { class: 'hint' }, 'In the book, but not included because they were marked weak in your copy.'),
    h('ul', { class: 'skipped' }, (DATA.skipped || []).map(s => h('li', null, 'No. ' + s.book + ' — ' + s.why)))));
}

/* ---------------- settings ---------------- */
function renderSettings(v) {
  const st = S.settings;
  const set = (k, val) => { st[k] = val; save(); render(); };
  const sw = k => h('button', { class: 'switch' + (st[k] ? ' on' : ''), role: 'switch', 'aria-checked': String(!!st[k]), onclick: () => set(k, !st[k]) });
  const field = (l, d, ctl) => h('div', { class: 'field' }, h('div', null, h('div', { class: 'l' }, l), d ? h('div', { class: 'd' }, d) : null), ctl);
  v.append(h('div', { class: 'page-head' }, h('div', null, gradTitle('Settings'), h('div', { class: 'sub' }, DESKTOP ? 'Saved next to the app in Fortress-data' : 'Saved on this device'))));

  const range = h('input', { type: 'range', min: 24, max: 56, step: 1, value: st.arSize,
    oninput: e => { st.arSize = +e.target.value; document.documentElement.style.setProperty('--ar-size', st.arSize + 'px'); $('#arsz').textContent = st.arSize + 'px'; save(); } });
  v.append(h('div', { class: 'panel' },
    h('h2', null, 'Reading'),
    h('p', { class: 'hint' }, 'Arabic is shown in the Indo-Pak script, same font as quran.com.'),
    h('div', { class: 'preview-ar' }, 'بِسۡمِ اللّٰهِ الَّذِيۡ لَا يَضُرُّ مَعَ اسۡمِهٖ شَيۡءٌ'),
    field('Arabic size', null, h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } }, range, h('span', { id: 'arsz', style: { width: '42px', color: 'var(--ink-3)' } }, st.arSize + 'px'))),
    field('Show translation', 'English meaning under the Arabic', sw('showEn')),
    field('Show virtue', 'The reward or reason for each dhikr', sw('showVirtue')),
    field('Jump to the next one', 'When a dhikr is finished, scroll to the next one', sw('autoNext'))));

  if (DESKTOP) v.append(h('div', { class: 'panel' },
    h('h2', null, 'Phone view'),
    h('p', { class: 'hint' }, 'Shrinks the window to a phone screen so you can check the phone layout here on your PC.'),
    field('Phone view', PHONE ? 'On — the window is phone-sized' : 'Off', h('button', { class: 'switch' + (PHONE ? ' on' : ''), role: 'switch', onclick: () => setPhone(!PHONE) }))));

  v.append(h('div', { class: 'panel' },
    h('h2', null, 'Appearance'),
    field('Mode', null, h('div', { class: 'seg' }, [['light', 'Light'], ['dark', 'Dark'], ['system', 'Match Windows']].map(([k, l]) =>
      h('button', { class: st.theme === k ? 'on' : '', onclick: () => set('theme', k) }, l))))));

  v.append(h('div', { class: 'panel' },
    h('h2', null, 'Progress'),
    field('Clear today', 'Start both morning and evening again', h('button', { class: 'btn secondary small', onclick: () => { delete S.progress[today()]; save(); render(); toast('Today cleared'); } }, 'Clear'))));
}

/* ---------------- start ---------------- */
// Phone/web version: works offline through sw.js. When a new version has been downloaded it takes over:
// if you have only just opened the app and not touched it, the page refreshes itself; otherwise it shows next time.
let touched = false;
if (!DESKTOP && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  const hadWorker = !!navigator.serviceWorker.controller;
  addEventListener('pointerdown', () => { touched = true; }, { once: true });
  addEventListener('keydown', () => { touched = true; }, { once: true });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadWorker) return;                                   // first install, nothing to refresh
    let again = false;
    try { again = sessionStorage.getItem('fortress-reloaded') === '1'; sessionStorage.setItem('fortress-reloaded', '1'); } catch { again = true; }
    if (!touched && !again && performance.now() < 15000) location.reload();
    else toast('Updated. You will see the new version next time you open the app.');
  });
  navigator.serviceWorker.register('sw.js').catch(() => { /* offline support is optional */ });
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function loadState() {
  for (let i = 0; i < 3; i++) {
    try { const st = await api('state'); LOADED = true; return st; }
    catch { await sleep(300); }
  }
  return null;   // LOADED stays false → nothing gets saved over the real file
}
function fatal(msg) {
  $('#view').replaceChildren(h('div', { class: 'panel' },
    h('h2', null, "The app couldn't load"),
    h('p', { class: 'hint' }, msg),
    h('button', { class: 'btn', onclick: () => location.reload() }, 'Try again')));
}

(async function start() {
  try {
    const [data, state] = await Promise.all([
      fetch('adhkar.json').then(r => { if (!r.ok) throw new Error('adhkar.json ' + r.status); return r.json(); }),
      loadState()]);
    if (!data || !Array.isArray(data.adhkar) || !data.adhkar.length) throw new Error('the adhkar list is empty');
    DATA = data;
    S = cleanState(state);
    pruneOld();
    if (DESKTOP) { try { PHONE = (await api('window')).phone; } catch { /* stays off */ } }
    if (!location.hash) location.hash = '#/' + defaultSession();
    if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => S.settings.theme === 'system' && applySettings());
    // wait for the Arabic font so the text doesn't jump, but never more than 3 seconds
    await Promise.race([document.fonts.load('34px IndoPak').catch(() => {}), sleep(3000)]);
    render();
    armDayTimer();
    if (!LOADED) $('#notice').hidden = false;
  } catch (e) {
    fatal(String((e && e.message) || e));
  }
})();
