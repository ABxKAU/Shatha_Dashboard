'use strict';
// Shatha Market - research dashboard
// The only setting: the web app link of the Google Apps Script (the same link the store uses).
const API = 'https://script.google.com/macros/s/AKfycbzuFfXTZ-ET-AzyjvJOxf7Mq8fykui1gpF0dqOsjzMjEqwNCw6AlSyX7q3VcOUIXqTF/exec';

const $ = s => document.querySelector(s);
const esc = v => String(v === null || v === undefined ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const COLORS = {1: '#4f6bed', 2: '#16a34a', 3: '#d97706', 4: '#9333ea', 5: '#0891b2', all: '#334155'};
const gColor = g => COLORS[g] || '#64748b';
const GRADE_SCORE = {A: 1, B: 2, C: 3, D: 4, E: 5};
const GRADE_COLOR = {A: '#1a7f37', B: '#7cb342', C: '#f6c000', D: '#f08c00', E: '#d92d20'};
const store = {
  get(k, d) { try { const v = localStorage.getItem('dash_' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('dash_' + k, JSON.stringify(v)); } catch (e) {} }
};

let TOKEN = '';
try { TOKEN = sessionStorage.getItem('dash_token') || ''; } catch (e) {}
let D = null;            // everything loaded from the server
let PAGE = store.get('page', 'live');
let timer = null;
const UI = {resSearch: '', resGroup: 'all', resSort: {key: 'timestamp', dir: -1}, resPage: 0, prodSection: '', surveyMode: 'pct',
            evType: '', evGroup: '', evSearch: ''};

// ============================================================================ server

async function call(op, extra) {
  const body = Object.assign({action: 'admin', op: op, token: TOKEN}, extra || {});
  let r;
  try {
    r = await fetch(API, {method: 'POST', headers: {'Content-Type': 'text/plain'}, body: JSON.stringify(body)});
  } catch (e) { throw new Error('Cannot reach the server. Check your internet connection.'); }
  let j;
  try { j = await r.json(); } catch (e) { throw new Error('The server sent an unexpected answer. Is the Apps Script deployed?'); }
  if (j.login) { logout(true); throw new Error('Please log in again.'); }
  if (j.status !== 'ok') throw new Error(j.msg || 'Something went wrong.');
  return j;
}

async function load(quiet) {
  try {
    D = await call('data');
    prepare();
    $('#lastLoad').textContent = 'Updated ' + new Date().toLocaleTimeString();
    render();
  } catch (e) {
    if (!quiet) toast(e.message);
  }
}

function startTimer() {
  clearInterval(timer);
  const s = Number(store.get('refresh', 30));
  if (s > 0) timer = setInterval(() => { if (document.visibilityState === 'visible' && !$('#modal').innerHTML) load(true); }, s * 1000);
}

// ============================================================================ login

$('#loginForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  $('#loginErr').textContent = '';
  $('#loginBtn').disabled = true;
  $('#loginBtn').textContent = 'Checking...';
  try {
    const j = await call('login', {user: $('#user').value.trim(), pass: $('#pass').value});
    TOKEN = j.token;
    try { sessionStorage.setItem('dash_token', TOKEN); } catch (e) {}
    $('#pass').value = '';
    enter();
  } catch (e) { $('#loginErr').textContent = e.message; }
  $('#loginBtn').disabled = false;
  $('#loginBtn').textContent = 'Log in';
});

function enter() {
  $('#login').classList.add('hidden');
  $('#app').classList.remove('hidden');
  $('#main').innerHTML = '<p class="muted">Loading...</p>';
  load();
  startTimer();
}

function logout(silent) {
  if (!silent && TOKEN) call('logout').catch(() => {});
  TOKEN = '';
  try { sessionStorage.removeItem('dash_token'); } catch (e) {}
  clearInterval(timer);
  D = null;
  $('#app').classList.add('hidden');
  $('#login').classList.remove('hidden');
}
$('#logoutBtn').addEventListener('click', () => logout(false));

// ============================================================================ preparing the data

const num = v => { const n = parseFloat(String(v).replace(',', '.')); return isNaN(n) ? null : n; };
const toNumAr = v => num(String(v === null || v === undefined ? '' : v).replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x0660).replace(/[٫،]/g, '.'));
const dt = v => (v ? new Date(v) : null);
const groupsList = () => { const a = []; for (let g = 1; g <= D.fixed.GROUPS; g++) a.push(g); return a; };

function prepare() {
  const cols = D.responses.columns;
  D.cols = cols.map((c, i) => ({key: c.key || ('title:' + c.title), title: c.title || c.key, i: i, rawKey: c.key}));
  D.R = D.responses.rows.map(row => {
    const o = {_row: row};
    D.cols.forEach(c => { o[c.key] = row[c.i]; });
    o.group = Number(o.group || o['title:Group']) || 0;
    o.token = String(o.token || o['title:Token'] || '');
    o.total = num(o.total !== undefined ? o.total : o['title:Total']);
    o.seconds = num(o.seconds !== undefined ? o.seconds : o['title:Seconds']);
    o.bmiN = num(o.bmi !== undefined ? o.bmi : o['title:BMI']);
    o.time = dt(o.timestamp || o['title:Timestamp']);
    o.items = [];
    for (let i = 1; i <= D.fixed.MAX_ITEMS; i++) {
      const cat = o['item' + i + '_cat'] || o['title:Cat ' + i] || '';
      const name = o['item' + i + '_name'] || o['title:Name ' + i] || '';
      if (!cat && !name) continue;
      const key = cat + '||' + name;
      o.items.push({cat, name, price: num(o['item' + i + '_price'] || o['title:Price ' + i]), key, grade: D.grades[key] || ''});
    }
    const sc = o.items.map(x => GRADE_SCORE[x.grade]).filter(x => x);
    o.eco = sc.length ? sc.reduce((a, b) => a + b, 0) / sc.length : null;
    return o;
  });
  // places
  const now = D.now, win = D.config.WINDOW_MIN * 60000;
  D.A = D.assign.map(r => ({token: String(r[0]), time: dt(r[1]), group: Number(r[2]), done: String(r[3]).toUpperCase() === 'YES'}));
  D.groupStat = {};
  groupsList().forEach(g => {
    const a = D.A.filter(x => x.group === g);
    const done = a.filter(x => x.done).length;
    const going = a.filter(x => !x.done && x.time && now - x.time.getTime() < win).length;
    D.groupStat[g] = {done, going, taken: done + going, left: Math.max(0, D.config.PER_GROUP - done - going),
                      abandoned: a.filter(x => !x.done && x.time && now - x.time.getTime() >= win).length,
                      responses: D.R.filter(r => r.group === g).length,
                      open: D.config.STUDY_OPEN !== false && (D.config.GROUP_OPEN || {})[g] !== false && done + going < D.config.PER_GROUP};
  });
  D.E = D.events.map(r => ({t: dt(r[0]), vid: String(r[1]), token: String(r[2]), group: Number(r[3]) || 0, ev: String(r[4]), detail: String(r[5])}));
  D.online = Object.keys(D.online || {}).map(k => ({vid: k, t: D.online[k][0], stage: D.online[k][1], group: D.online[k][2]}))
    .filter(x => now - x.t < 5 * 60000);
  D.productByKey = {};
  D.products.forEach(p => { D.productByKey[p.key] = p; });
}

// ============================================================================ statistics

const mean = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const sd = a => { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / (a.length - 1)); };
const median = a => { if (!a.length) return null; const b = a.slice().sort((x, y) => x - y); const h = Math.floor(b.length / 2); return b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2; };
const f2 = (v, d) => (v === null || v === undefined || isNaN(v) ? '-' : Number(v).toFixed(d === undefined ? 2 : d));
const pct = (a, b) => (b ? (100 * a / b).toFixed(1) + '%' : '-');

function gammaln(x) {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x, tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) ser += c[j] / ++y;
  return -tmp + Math.log(2.5066282746310005 * ser / x);
}
function gammq(a, x) {             // upper regularized incomplete gamma Q(a, x)
  if (x <= 0) return 1;
  if (x < a + 1) {
    let sum = 1 / a, del = sum, ap = a;
    for (let n = 0; n < 500; n++) { ap++; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-14) break; }
    return 1 - sum * Math.exp(-x + a * Math.log(x) - gammaln(a));
  }
  let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i < 500; i++) {
    const an = -i * (i - a); b += 2;
    d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-14) break;
  }
  return Math.exp(-x + a * Math.log(x) - gammaln(a)) * h;
}
function betacf(a, b, x) {
  let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - qab * x / qap;
  if (Math.abs(d) < 1e-300) d = 1e-300;
  d = 1 / d; let h = d;
  for (let m = 1; m <= 500; m++) {
    const m2 = 2 * m;
    let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300; c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; h *= d * c;
    aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300; c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d;
    const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-14) break;
  }
  return h;
}
function betai(a, b, x) {          // regularized incomplete beta I_x(a, b)
  if (x <= 0) return 0; if (x >= 1) return 1;
  const bt = Math.exp(gammaln(a + b) - gammaln(a) - gammaln(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b;
}
// one-way ANOVA; groups = arrays of numbers
function anova(groups) {
  const gs = groups.filter(g => g.length > 0);
  const N = gs.reduce((s, g) => s + g.length, 0), k = gs.length;
  if (k < 2 || N - k < 1) return null;
  const all = [].concat(...gs), gm = mean(all);
  const ssb = gs.reduce((s, g) => s + g.length * Math.pow(mean(g) - gm, 2), 0);
  const ssw = gs.reduce((s, g) => { const m = mean(g); return s + g.reduce((t, x) => t + (x - m) * (x - m), 0); }, 0);
  const d1 = k - 1, d2 = N - k;
  if (ssw === 0) return {F: Infinity, p: ssb > 0 ? 0 : 1, d1, d2};
  const F = (ssb / d1) / (ssw / d2);
  return {F, p: betai(d2 / 2, d1 / 2, d2 / (d2 + d1 * F)), d1, d2};
}
// chi-square test of independence; table = rows x columns of counts
function chi2(table) {
  let t = table.filter(r => r.reduce((a, b) => a + b, 0) > 0);
  if (!t.length) return null;
  const keep = t[0].map((_, j) => t.reduce((s, r) => s + r[j], 0) > 0);
  t = t.map(r => r.filter((_, j) => keep[j]));
  const R = t.length, C = t[0].length;
  if (R < 2 || C < 2) return null;
  const rs = t.map(r => r.reduce((a, b) => a + b, 0)), cs = t[0].map((_, j) => t.reduce((s, r) => s + r[j], 0));
  const N = rs.reduce((a, b) => a + b, 0);
  let x = 0, small = 0;
  for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) {
    const e = rs[i] * cs[j] / N; if (e < 5) small++;
    x += (t[i][j] - e) * (t[i][j] - e) / e;
  }
  const df = (R - 1) * (C - 1);
  return {x, df, p: gammq(df / 2, x / 2), smallShare: small / (R * C)};
}
const pFmt = r => {
  if (!r) return '<span class="muted">-</span>';
  const p = r.p, s = p < 0.001 ? 'p < 0.001' : 'p = ' + p.toFixed(3);
  const warn = r.smallShare > 0.2 ? ' <span class="muted" title="More than 20% of expected counts are below 5, so treat this with care">*</span>' : '';
  return (p < 0.05 ? '<b>' + s + '</b>' : s) + warn;
};

// ============================================================================ small drawing helpers

function hbars(items, opt) {          // items: {label, value, color, text}
  opt = opt || {};
  const max = opt.max || Math.max(1, ...items.map(i => i.value || 0));
  return '<div>' + items.map(i => `<div style="display:grid;grid-template-columns:${opt.labelW || '42%'} 1fr ${opt.valW || '70px'};gap:8px;align-items:center;margin:4px 0">
     <div class="${opt.ar ? 'ar' : ''}" style="font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(i.label)}">${esc(i.label)}</div>
     <div class="bar"><span style="width:${Math.max(0, 100 * (i.value || 0) / max)}%;background:${i.color || '#64748b'}"></span></div>
     <div class="n" style="font-size:13px;text-align:right">${i.text !== undefined ? i.text : esc(i.value)}</div></div>`).join('') + '</div>';
}

function columns(series, labels, opt) {   // vertical bars: series = [{name,color,values[]}]
  opt = opt || {};
  const H = opt.h || 160, n = labels.length, sN = series.length;
  const max = Math.max(1, ...series.map(s => Math.max(0, ...s.values.map(v => v || 0))));
  const gap = n > 16 ? 4 : 12, bw = Math.max(4, Math.min(26, (opt.w || 520) / n / sN - gap / sN - 2));
  let x = 36, out = '';
  labels.forEach((lab, i) => {
    series.forEach((s, k) => {
      const v = s.values[i] || 0, h = (H - 30) * v / max;
      out += `<rect x="${x + k * (bw + 2)}" y="${H - 20 - h}" width="${bw}" height="${h}" fill="${s.color}" rx="2"><title>${esc(s.name)} - ${esc(lab)}: ${esc(opt.fmt ? opt.fmt(v) : v)}</title></rect>`;
    });
    const cx = x + (sN * (bw + 2)) / 2;
    if (n <= 40 || i % Math.ceil(n / 40) === 0) out += `<text x="${cx}" y="${H - 6}" font-size="10" text-anchor="middle" fill="#6b7280">${esc(lab)}</text>`;
    x += sN * (bw + 2) + gap;
  });
  out += `<text x="2" y="12" font-size="10" fill="#6b7280">${esc(opt.fmt ? opt.fmt(max) : max)}</text><line x1="32" x2="${x}" y1="${H - 20}" y2="${H - 20}" stroke="#e5e7eb"/>`;
  const legend = sN > 1 ? '<div class="legend">' + series.map(s => `<span><span class="dot" style="background:${s.color}"></span>${esc(s.name)}</span>`).join('') + '</div>' : '';
  return legend + `<div style="overflow-x:auto"><svg width="${x + 10}" height="${H}" role="img">${out}</svg></div>`;
}

function stacked(rows) {               // rows: {label, parts:[{value,color,name}]}
  return rows.map(r => {
    const t = r.parts.reduce((s, p) => s + p.value, 0) || 1;
    return `<div style="display:grid;grid-template-columns:90px 1fr 50px;gap:8px;align-items:center;margin:5px 0">
      <div style="font-size:13px">${esc(r.label)}</div>
      <div style="display:flex;height:18px;border-radius:6px;overflow:hidden;background:#f3f4f6">${r.parts.map(p => p.value ? `<span title="${esc(p.name)}: ${p.value} (${pct(p.value, t)})" style="width:${100 * p.value / t}%;background:${p.color};color:#fff;font-size:11px;text-align:center;line-height:18px">${p.value / t > 0.08 ? esc(p.name) : ''}</span>` : '').join('')}</div>
      <div class="n" style="font-size:12px">${r.parts.reduce((s, p) => s + p.value, 0)}</div></div>`;
  }).join('');
}

function toast(msg) {
  const d = document.createElement('div');
  d.className = 'toast'; d.textContent = msg; document.body.appendChild(d);
  setTimeout(() => d.remove(), 4000);
}

function modal(html, onOk, okText, danger) {
  $('#modal').innerHTML = `<div class="modal-bg"><div class="modal">${html}
    <div class="acts"><button class="btn sec" data-m="x">${onOk ? 'Cancel' : 'Close'}</button>${onOk ? `<button class="btn ${danger ? 'danger' : ''}" data-m="ok">${esc(okText || 'OK')}</button>` : ''}</div></div></div>`;
  $('#modal').querySelector('[data-m=x]').onclick = () => { $('#modal').innerHTML = ''; };
  $('#modal .modal-bg').addEventListener('click', e => { if (e.target.classList.contains('modal-bg')) $('#modal').innerHTML = ''; });
  if (onOk) $('#modal').querySelector('[data-m=ok]').onclick = async e => {
    e.target.disabled = true; e.target.textContent = 'Working...';
    try { const keep = await onOk(); if (!keep) $('#modal').innerHTML = ''; }
    catch (err) { toast(err.message); e.target.disabled = false; e.target.textContent = okText || 'OK'; }
  };
}

const ago = ms => { const s = Math.round(ms / 1000); if (s < 60) return s + 's ago'; if (s < 3600) return Math.round(s / 60) + ' min ago'; if (s < 86400) return Math.round(s / 3600) + ' h ago'; return Math.round(s / 86400) + ' days ago'; };
const fmtTime = d => (d ? d.toLocaleString() : '-');
const gLabel = g => (g ? 'Group ' + g : '-');

// ============================================================================ pages

const PAGES = {live, results, products, survey, behaviour, responses, activity, settings, data};
const TITLES = {live: 'Live', results: 'Results by group', products: 'Products', survey: 'Survey answers', behaviour: 'Behaviour',
                responses: 'Responses', activity: 'Activity log', settings: 'Settings', data: 'Data management'};

function render() {
  if (!D) return;
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.dataset.page === PAGE));
  const y = window.scrollY;
  $('#main').innerHTML = `<div class="top"><button class="btn sec small hidden" id="menuBtn">☰</button><h1>${esc(TITLES[PAGE])}</h1>
     <span class="meta">${esc(D.file.name)}</span><button class="btn sec small" id="reloadBtn">Refresh</button></div>` +
    (D.responses.columns.length && !D.responses.tidy && PAGE !== 'data' ? `<div class="note">The Responses tab still uses the old, untidy layout, so some numbers may be incomplete. Go to <a href="#" data-go="data">Data management</a> and press <b>Tidy up Responses</b>.</div>` : '') +
    (!D.fixed.validation ? `<div class="note">Validation.gs is not in the Apps Script project yet, so submissions are only partly checked and the survey pages cannot list the questions. Paste it in (see the instructions).</div>` : '') +
    PAGES[PAGE]();
  window.scrollTo(0, y);
}

document.addEventListener('click', e => {
  const a = e.target.closest('[data-page]');
  if (a) { PAGE = a.dataset.page; store.set('page', PAGE); $('#nav').classList.remove('open'); window.scrollTo(0, 0); render(); return; }
  const go = e.target.closest('[data-go]');
  if (go) { e.preventDefault(); PAGE = go.dataset.go; store.set('page', PAGE); render(); return; }
  if (e.target.id === 'reloadBtn') { load(); return; }
  if (e.target.id === 'menuBtn') { $('#nav').classList.toggle('open'); return; }
  const act = e.target.closest('[data-act]');
  if (act && ACTIONS[act.dataset.act]) ACTIONS[act.dataset.act](act, e);
});
document.addEventListener('change', e => {
  const act = e.target.closest('[data-chg]');
  if (act && CHANGES[act.dataset.chg]) CHANGES[act.dataset.chg](e.target);
});
document.addEventListener('input', e => {
  const act = e.target.closest('[data-inp]');
  if (act && INPUTS[act.dataset.inp]) INPUTS[act.dataset.inp](e.target);
});

// ---------------------------------------------------------------------------- Live

function live() {
  const c = D.config, now = D.now, gs = groupsList();
  const done = gs.reduce((s, g) => s + D.groupStat[g].done, 0), going = gs.reduce((s, g) => s + D.groupStat[g].going, 0);
  const target = c.PER_GROUP * gs.length;
  const byStage = {};
  D.online.forEach(o => { byStage[o.stage] = (byStage[o.stage] || 0) + 1; });
  const active = D.online.filter(o => ['welcome', 'pre', 'intro', 'shop', 'post'].indexOf(o.stage) >= 0);
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const visitsToday = new Set(D.E.filter(e => e.ev === 'visit' && e.t >= today).map(e => e.vid)).size;
  const subToday = D.R.filter(r => r.time && r.time >= today).length;
  const last = D.R.map(r => r.time).filter(Boolean).sort((a, b) => b - a)[0];
  const rej24 = D.rejected.filter(r => now - new Date(r[0]).getTime() < 86400000).length;
  const studyPill = c.STUDY_OPEN === false ? '<span class="pill no">Paused by you</span>' :
    (gs.some(g => D.groupStat[g].open) ? '<span class="pill ok">Open</span>' : '<span class="pill mid">Full - showing the closing message</span>');
  const stageNames = {welcome: 'Welcome page', pre: 'First survey', intro: 'Shopping instructions', shop: 'Shopping', post: 'After-survey'};
  return `<div class="grid g4">
    <div class="card kpi"><div class="l">Study status</div><div class="v" style="font-size:20px;margin:6px 0">${studyPill}</div><div class="s">${esc(c.PER_GROUP)} places per group, ${gs.length} groups</div></div>
    <div class="card kpi"><div class="l">On the website now</div><div class="v">${active.length}</div><div class="s">seen in the last 5 minutes${c.TRACKING === false ? ' - tracking is off' : ''}</div></div>
    <div class="card kpi"><div class="l">Shopping or answering now</div><div class="v">${going}</div><div class="s">have a group and have not finished</div></div>
    <div class="card kpi"><div class="l">Completed</div><div class="v">${done} <span style="font-size:15px" class="muted">/ ${target}</span></div><div class="bar" style="margin-top:8px"><span style="width:${Math.min(100, 100 * done / target)}%;background:var(--hi)"></span></div></div>
    <div class="card kpi"><div class="l">Today</div><div class="v">${subToday}</div><div class="s">completed today, ${visitsToday} visits</div></div>
    <div class="card kpi"><div class="l">Last completed</div><div class="v" style="font-size:18px;margin-top:6px">${last ? esc(ago(now - last.getTime())) : '-'}</div><div class="s">${last ? esc(fmtTime(last)) : 'no responses yet'}</div></div>
    <div class="card kpi"><div class="l">Rejected (24 h)</div><div class="v" style="color:${rej24 ? 'var(--warn)' : 'inherit'}">${rej24}</div><div class="s"><a href="#" data-go="activity">see the reasons</a></div></div>
    <div class="card kpi"><div class="l">Abandoned</div><div class="v">${gs.reduce((s, g) => s + D.groupStat[g].abandoned, 0)}</div><div class="s">got a group but left without finishing</div></div>
  </div>
  <div class="grid g2" style="margin-top:14px">
    <div class="card"><h2>Groups</h2><table><tr><th>Group</th><th class="n">Completed</th><th class="n">In progress</th><th class="n">Places left</th><th>Progress</th><th>New people</th></tr>
      ${gs.map(g => { const s = D.groupStat[g]; return `<tr><td><span class="dot" style="background:${gColor(g)}"></span>Group ${g}</td><td class="n">${s.done}</td><td class="n">${s.going}</td><td class="n">${s.left}</td>
        <td style="min-width:120px"><div class="bar"><span style="width:${Math.min(100, 100 * s.done / c.PER_GROUP)}%;background:${gColor(g)}"></span></div></td>
        <td>${s.open ? '<span class="pill ok">accepted</span>' : (c.STUDY_OPEN === false || (c.GROUP_OPEN || {})[g] === false ? '<span class="pill no">paused</span>' : '<span class="pill mid">full</span>')}</td></tr>`; }).join('')}
      </table><p class="muted" style="margin:10px 0 0;font-size:12px">"In progress" places are held for ${esc(c.WINDOW_MIN)} minutes. Responses in the sheet: ${D.R.length}.</p></div>
    <div class="card"><h2>Where visitors are right now</h2>
      ${active.length ? hbars(Object.keys(stageNames).map(k => ({label: stageNames[k], value: byStage[k] || 0, color: '#16a34a'}))) : '<p class="muted">Nobody is on the website right now.</p>'}
      ${active.filter(o => o.group).length ? '<h3>With a group</h3>' + hbars(gs.map(g => ({label: 'Group ' + g, value: active.filter(o => o.group === g).length, color: gColor(g)}))) : ''}</div>
  </div>
  <div class="grid g2" style="margin-top:14px">
    <div class="card"><h2>Completed per day</h2>${perDay()}</div>
    <div class="card"><h2>Latest activity</h2><div class="feed">${D.E.slice(-40).reverse().map(e => `<div><span class="muted">${esc(e.t ? e.t.toLocaleTimeString() : '')}</span> ${e.group ? `<span class="dot" style="background:${gColor(e.group)}"></span>` : ''}<b>${esc(EV_NAMES[e.ev] || e.ev)}</b> <span class="ar">${esc(e.detail)}</span> <span class="muted">${esc(e.vid.slice(0, 6))}</span></div>`).join('') || '<p class="muted">No activity recorded yet.</p>'}</div></div>
  </div>`;
}

function perDay() {
  const days = {};
  D.R.forEach(r => { if (!r.time) return; const k = r.time.toISOString().slice(0, 10); days[k] = days[k] || {}; days[k][r.group] = (days[k][r.group] || 0) + 1; });
  const keys = Object.keys(days).sort();
  if (!keys.length) return '<p class="muted">No responses yet.</p>';
  return columns(groupsList().map(g => ({name: 'Group ' + g, color: gColor(g), values: keys.map(k => days[k][g] || 0)})), keys.map(k => k.slice(5)));
}

const EV_NAMES = {visit: 'Visit', consent: 'Agreed to take part', decline: 'Declined', pre_done: 'Finished first survey', screened_out: 'Screened out (not the buyer)',
  assigned: 'Got a group', shop_start: 'Started shopping', intro_back: 'Went back from the instructions', section: 'Opened section', add: 'Added', remove: 'Removed',
  cart_view: 'Opened basket', shop_done: 'Finished shopping', post_page: 'After-survey page done', submitted: 'Submitted', rejected: 'Rejected', error: 'Error',
  closed_seen: 'Saw "study closed"'};

// ---------------------------------------------------------------------------- Results

function results() {
  const gs = groupsList(), R = D.R;
  if (!R.length) return '<div class="card"><p class="muted">No responses yet.</p></div>';
  const by = g => R.filter(r => r.group === g);
  const hasGrades = Object.keys(D.grades).length > 0;
  const metric = (label, f, d, unit) => {
    const vals = gs.map(g => by(g).map(f).filter(v => v !== null && !isNaN(v)));
    const all = [].concat(...vals);
    const cell = a => (a.length ? `${f2(mean(a), d)}${unit || ''} <span class="muted">(${f2(sd(a), d)})</span><br><span class="muted" style="font-size:12px">median ${f2(median(a), d)} · n ${a.length}</span>` : '-');
    return `<tr><td>${esc(label)}</td>${vals.map(a => `<td class="n">${cell(a)}</td>`).join('')}<td class="n">${cell(all)}</td><td class="n">${pFmt(anova(vals))}</td></tr>`;
  };
  // grade shares (product level)
  const gradeCount = g => { const c = {A: 0, B: 0, C: 0, D: 0, E: 0, '?': 0}; (g ? by(g) : R).forEach(r => r.items.forEach(i => { c[i.grade || '?']++; })); return c; };
  const gc = gs.map(gradeCount);
  const abShare = gs.map((g, i) => { const c = gc[i], t = c.A + c.B + c.C + c.D + c.E; return [c.A + c.B, t - c.A - c.B]; });
  return `<div class="card"><h2>Comparison of groups</h2>
    <p class="muted" style="margin-top:0">Mean (standard deviation). The last column tests whether the groups differ (one-way ANOVA; p &lt; 0.05 is shown in bold). Use it as a quick guide; do the final analysis in your statistics program.</p>
    <div class="tw" style="max-height:none"><table><tr><th>Measure</th>${gs.map(g => `<th class="n"><span class="dot" style="background:${gColor(g)}"></span>Group ${g}</th>`).join('')}<th class="n">All</th><th class="n">Groups differ?</th></tr>
    <tr><td>Participants</td>${gs.map(g => `<td class="n">${by(g).length}</td>`).join('')}<td class="n">${R.length}</td><td></td></tr>
    ${metric('Basket total (riyals)', r => r.total, 2)}
    ${metric('Shopping time (minutes)', r => (r.seconds === null ? null : r.seconds / 60), 1)}
    ${metric('BMI', r => r.bmiN, 1)}
    ${hasGrades ? metric('Eco-label score of basket (A=1 … E=5, lower is better)', r => r.eco, 2) : ''}
    ${hasGrades ? `<tr><td>Products graded A or B</td>${gs.map((g, i) => { const t = abShare[i][0] + abShare[i][1]; return `<td class="n">${pct(abShare[i][0], t)} <span class="muted">(${abShare[i][0]}/${t})</span></td>`; }).join('')}
       <td class="n">${(() => { const a = abShare.reduce((s, x) => s + x[0], 0), t = abShare.reduce((s, x) => s + x[0] + x[1], 0); return pct(a, t); })()}</td><td class="n">${pFmt(chi2(abShare))}</td></tr>` : ''}
    </table></div>
    ${hasGrades ? '' : `<p class="note" style="margin-top:12px">Add the eco-label grade (A–E) of each product under <a href="#" data-go="settings">Settings → Eco-label grades</a> to see the eco-label score of each group's baskets. That is usually the main outcome of a study like this.</p>`}</div>
  <div class="grid g2" style="margin-top:14px">
    <div class="card"><h2>Average basket total</h2>${columns([{name: 'Mean', color: '#16a34a', values: gs.map(g => mean(by(g).map(r => r.total).filter(v => v !== null)) || 0)}], gs.map(g => 'Group ' + g), {fmt: v => f2(v)})}</div>
    <div class="card"><h2>Eco-label grades of chosen products</h2>${hasGrades ? stacked(gs.map((g, i) => ({label: 'Group ' + g, parts: 'ABCDE'.split('').map(k => ({name: k, value: gc[i][k], color: GRADE_COLOR[k]}))}))) + (gc.some(c => c['?']) ? `<p class="muted" style="font-size:12px">${gc.reduce((s, c) => s + c['?'], 0)} chosen products have no grade yet.</p>` : '') : '<p class="muted">Add the grades in Settings first.</p>'}</div>
    <div class="card"><h2>Shopping time (minutes)</h2>${histogram(gs.map(g => ({g, values: by(g).filter(r => r.seconds !== null).map(r => r.seconds / 60)})), 1)}</div>
    <div class="card"><h2>Basket total (riyals)</h2>${histogram(gs.map(g => ({g, values: by(g).map(r => r.total).filter(v => v !== null)})), 20)}</div>
  </div>`;
}

function histogram(sets, step) {
  const all = [].concat(...sets.map(s => s.values));
  if (!all.length) return '<p class="muted">No data.</p>';
  const max = Math.max(...all), bins = Math.max(1, Math.ceil((max + 0.0001) / step));
  const labels = []; for (let i = 0; i < Math.min(bins, 30); i++) labels.push((i * step) + '–' + ((i + 1) * step));
  return columns(sets.map(s => ({name: 'Group ' + s.g, color: gColor(s.g), values: labels.map((_, i) => s.values.filter(v => Math.min(Math.floor(v / step), labels.length - 1) === i).length)})), labels);
}

// ---------------------------------------------------------------------------- Products

function products() {
  const gs = groupsList(), R = D.R;
  const sections = [...new Set(D.products.map(p => p.section).concat(...R.map(r => r.items.map(i => i.cat))))];
  if (!UI.prodSection || sections.indexOf(UI.prodSection) < 0) UI.prodSection = sections[0] || '';
  const count = {};      // key -> group -> n
  R.forEach(r => r.items.forEach(i => { count[i.key] = count[i.key] || {}; count[i.key][r.group] = (count[i.key][r.group] || 0) + 1; }));
  const nG = g => R.filter(r => r.group === g).length;
  const list = D.products.filter(p => p.section === UI.prodSection);
  R.forEach(r => r.items.forEach(i => { if (i.cat === UI.prodSection && !list.some(p => p.key === i.key)) list.push({key: i.key, section: i.cat, name: i.name, price: i.price}); }));
  list.forEach(p => { p.tot = gs.reduce((s, g) => s + ((count[p.key] || {})[g] || 0), 0); });
  list.sort((a, b) => b.tot - a.tot);
  const secShare = sections.map(s => ({s, v: gs.map(g => R.filter(r => r.group === g && r.items.some(i => i.cat === s)).length)}));
  return `<div class="card"><h2>How often each section was in the basket</h2>
     <p class="muted" style="margin-top:0">Share of participants in each group who picked a product from the section (each person picks ${D.fixed.MAX_ITEMS} sections).</p>
     <table><tr><th>Section</th>${gs.map(g => `<th class="n">Group ${g}</th>`).join('')}<th class="n">Groups differ?</th></tr>
     ${secShare.map(x => `<tr><td class="ar">${esc(x.s)}</td>${x.v.map((v, i) => `<td class="n">${pct(v, nG(gs[i]))} <span class="muted">(${v})</span></td>`).join('')}<td class="n">${pFmt(chi2(gs.map((g, i) => [x.v[i], nG(g) - x.v[i]])))}</td></tr>`).join('')}</table></div>
   <div class="card" style="margin-top:14px"><h2>Products chosen</h2>
     <div class="row chips" style="margin-bottom:10px">${sections.map(s => `<button class="${s === UI.prodSection ? 'on' : ''}" data-act="prodSec" data-v="${esc(s)}">${esc(s)}</button>`).join('')}</div>
     <div class="tw" style="max-height:none"><table><tr><th>Product</th><th>Grade</th><th class="n">Price</th>${gs.map(g => `<th class="n">Group ${g}</th>`).join('')}<th class="n">All</th><th style="width:30%">Share of group's choices in this section</th></tr>
     ${list.map(p => { const c = count[p.key] || {}; const g = D.grades[p.key];
        const secTot = g2 => R.filter(r => r.group === g2 && r.items.some(i => i.cat === UI.prodSection)).length;
        return `<tr><td class="ar">${esc(p.name)}</td><td>${g ? `<span class="grade g${g}">${g}</span>` : '<span class="muted">-</span>'}</td><td class="n">${f2(p.price)}</td>
        ${gs.map(g2 => `<td class="n">${c[g2] || 0}</td>`).join('')}<td class="n"><b>${p.tot}</b></td>
        <td>${gs.map(g2 => `<div class="bar" style="margin:3px 0" title="Group ${g2}: ${pct(c[g2] || 0, secTot(g2))}"><span style="width:${secTot(g2) ? 100 * (c[g2] || 0) / secTot(g2) : 0}%;background:${gColor(g2)}"></span></div>`).join('')}</td></tr>`; }).join('')}
     </table></div></div>`;
}

// ---------------------------------------------------------------------------- Survey

function survey() {
  if (!D.survey) return '<div class="card"><p class="muted">Paste Validation.gs into the Apps Script project to see the questions here.</p></div>';
  const gs = groupsList(), R = D.R;
  const block = (kind, list) => list.map((q, i) => {
    const key = kind + '_' + (i + 1);
    const answeredBy = gs.filter(g => R.some(r => r.group === g && r[key] !== undefined && r[key] !== ''));
    let body;
    const opts = q.opts || [];
    const vals = g => R.filter(r => r.group === g).map(r => r[key]).filter(v => v !== undefined && v !== '');
    if (!answeredBy.length) body = '<p class="muted">No answers yet.</p>';
    else if (q.open) {
      const nums = g => vals(g).map(toNumAr).filter(v => v !== null);
      const numeric = answeredBy.every(g => vals(g).length === 0 || nums(g).length / vals(g).length > 0.8);
      if (numeric) {
        body = `<table><tr><th></th>${answeredBy.map(g => `<th class="n">Group ${g}</th>`).join('')}<th class="n">All</th><th class="n">Groups differ?</th></tr>
          ${[['Mean (SD)', a => f2(mean(a), 1) + ' <span class="muted">(' + f2(sd(a), 1) + ')</span>'], ['Median', a => f2(median(a), 1)], ['Min – max', a => (a.length ? f2(Math.min(...a), 0) + ' – ' + f2(Math.max(...a), 0) : '-')], ['Answers', a => a.length]]
            .map(([l, f], k) => `<tr><td>${l}</td>${answeredBy.map(g => `<td class="n">${f(nums(g))}</td>`).join('')}<td class="n">${f([].concat(...answeredBy.map(nums)))}</td><td class="n">${k === 0 ? pFmt(anova(answeredBy.map(nums))) : ''}</td></tr>`).join('')}</table>`;
      } else {
        const c = {}; answeredBy.forEach(g => vals(g).forEach(v => { const k = String(v).trim(); c[k] = c[k] || {}; c[k][g] = (c[k][g] || 0) + 1; }));
        const keys = Object.keys(c).sort((a, b) => answeredBy.reduce((s, g) => s + (c[b][g] || 0), 0) - answeredBy.reduce((s, g) => s + (c[a][g] || 0), 0));
        body = `<div class="tw" style="max-height:260px"><table><tr><th>Answer (free text)</th>${answeredBy.map(g => `<th class="n">Group ${g}</th>`).join('')}</tr>${keys.map(k => `<tr><td class="ar">${esc(k)}</td>${answeredBy.map(g => `<td class="n">${c[k][g] || ''}</td>`).join('')}</tr>`).join('')}</table></div>`;
      }
    } else {
      const table = opts.map(o => answeredBy.map(g => vals(g).filter(v => v === o).length));
      const tot = answeredBy.map(g => vals(g).length);
      const show = (v, t) => (UI.surveyMode === 'pct' ? `${pct(v, t)} <span class="muted">(${v})</span>` : v);
      body = `<table><tr><th>Answer</th>${answeredBy.map(g => `<th class="n"><span class="dot" style="background:${gColor(g)}"></span>Group ${g}</th>`).join('')}<th class="n">All</th></tr>
        ${opts.map((o, k) => `<tr><td class="ar">${esc(o)}</td>${table[k].map((v, j) => `<td class="n">${show(v, tot[j])}</td>`).join('')}<td class="n">${show(table[k].reduce((a, b) => a + b, 0), tot.reduce((a, b) => a + b, 0))}</td></tr>`).join('')}
        <tr><td class="muted">Answers</td>${tot.map(t => `<td class="n muted">${t}</td>`).join('')}<td class="n muted">${tot.reduce((a, b) => a + b, 0)}</td></tr></table>
        <div style="margin-top:6px;font-size:13px">Groups differ? ${answeredBy.length > 1 ? pFmt(chi2(table)) : '<span class="muted">only one group answers this</span>'}</div>`;
    }
    return `<div class="q"><h3 class="ar" style="margin-top:0">${esc(q.q || q)} <span class="muted" style="font-size:12px">(${kind === 'pre' ? 'Pre' : 'Post'} Q${i + 1})</span></h3>${body}</div>`;
  }).join('');
  const post = D.survey.post.map(t => { const all = D.survey.g23.concat(D.survey.g1); return all.find(x => x.q === t) || {q: t, opts: [], open: true}; });
  return `<div class="row chips" style="margin-bottom:12px"><span class="muted">Show:</span><button class="${UI.surveyMode === 'pct' ? 'on' : ''}" data-act="survMode" data-v="pct">percent</button><button class="${UI.surveyMode === 'n' ? 'on' : ''}" data-act="survMode" data-v="n">counts</button>
     <span class="muted" style="font-size:12px">"Groups differ?" uses a chi-square test (ANOVA for numbers). * means many small counts, so read it with care.</span></div>
    <div class="card"><h2>First survey (${esc(D.survey.pre.length)} questions)</h2>${block('pre', D.survey.pre)}</div>
    <div class="card" style="margin-top:14px"><h2>After-survey (${esc(post.length)} questions)</h2>${block('post', post)}</div>`;
}

// ---------------------------------------------------------------------------- Behaviour

function behaviour() {
  const gs = groupsList(), E = D.E;
  if (!E.length) return `<div class="card"><p class="muted">No activity recorded yet. Activity is recorded from the moment the updated website is online${D.config.TRACKING === false ? ' and tracking is switched on in Settings' : ''}.</p></div>`;
  const by = {};    // vid -> {events..., group, token}
  E.forEach(e => {
    const k = e.vid || ('t:' + e.token);
    if (!k || k === 't:') return;
    const v = by[k] = by[k] || {ev: {}, first: {}, n: {}, group: 0, list: []};
    v.list.push(e);
    v.n[e.ev] = (v.n[e.ev] || 0) + 1;
    if (!v.first[e.ev]) v.first[e.ev] = e.t;
    if (e.group) v.group = e.group;
  });
  const V = Object.values(by);
  const has = (v, ev) => !!v.n[ev];
  const steps = [['visit', 'Visited'], ['consent', 'Agreed to take part'], ['pre_done', 'Finished first survey'], ['assigned', 'Got a group'],
                 ['shop_start', 'Started shopping'], ['shop_done', 'Finished shopping'], ['submitted', 'Submitted']];
  const funnelRows = steps.map(([k, l]) => ({l, v: V.filter(v => has(v, k)).length}));
  const visits = funnelRows[0].v || 1;
  const declined = V.filter(v => has(v, 'decline')).length, screened = V.filter(v => has(v, 'screened_out')).length;
  const dur = (v, a, b) => (v.first[a] && v.first[b] ? (v.first[b] - v.first[a]) / 1000 : null);
  const stageTimes = [['First survey', 'consent', 'pre_done'], ['Reading the shopping instructions', 'assigned', 'shop_start'], ['Shopping', 'shop_start', 'shop_done'], ['After-survey', 'shop_done', 'submitted']];
  const inG = g => V.filter(v => v.group === g);
  const minutes = s => (s === null ? '-' : (s / 60).toFixed(1) + ' min');
  // where people stopped
  const order = ['visit', 'consent', 'pre_done', 'assigned', 'shop_start', 'section', 'add', 'shop_done', 'post_page', 'submitted'];
  const stopAt = {};
  V.filter(v => !has(v, 'submitted') && !has(v, 'decline') && !has(v, 'screened_out')).forEach(v => {
    let lastK = 'visit'; order.forEach(k => { if (has(v, k)) lastK = k; }); stopAt[lastK] = (stopAt[lastK] || 0) + 1;
  });
  const shoppers = g => inG(g).filter(v => has(v, 'shop_start'));
  const removedTop = {};
  E.filter(e => e.ev === 'remove').forEach(e => { removedTop[e.detail] = (removedTop[e.detail] || 0) + 1; });
  const hours = new Array(24).fill(0);
  E.filter(e => e.ev === 'visit' && e.t).forEach(e => { hours[e.t.getHours()]++; });
  return `<div class="grid g2">
    <div class="card"><h2>From visit to submission</h2>
      ${hbars(funnelRows.map((r, i) => ({label: r.l, value: r.v, color: '#16a34a', text: `${r.v} <span class="muted">${pct(r.v, visits)}</span>`})), {valW: '100px'})}
      <p class="muted" style="font-size:12px;margin-bottom:0">Each visit is one browser tab. Declined: <b>${declined}</b> (${pct(declined, visits)}) · Screened out as not the household's food buyer: <b>${screened}</b> (${pct(screened, funnelRows[2].v)} of those who finished the first survey).</p></div>
    <div class="card"><h2>Completion by group</h2><table><tr><th>Group</th><th class="n">Got a group</th><th class="n">Started shopping</th><th class="n">Finished shopping</th><th class="n">Submitted</th><th class="n">Completion</th></tr>
      ${gs.map(g => { const a = inG(g); const n = k => a.filter(v => has(v, k)).length; return `<tr><td><span class="dot" style="background:${gColor(g)}"></span>Group ${g}</td><td class="n">${n('assigned')}</td><td class="n">${n('shop_start')}</td><td class="n">${n('shop_done')}</td><td class="n">${n('submitted')}</td><td class="n"><b>${pct(n('submitted'), n('assigned'))}</b></td></tr>`; }).join('')}
      </table></div>
    <div class="card"><h2>Time spent on each part (median)</h2><table><tr><th>Part</th>${gs.map(g => `<th class="n">Group ${g}</th>`).join('')}<th class="n">All</th></tr>
      ${stageTimes.map(([l, a, b]) => `<tr><td>${l}</td>${gs.map(g => `<td class="n">${minutes(median(inG(g).map(v => dur(v, a, b)).filter(x => x !== null && x >= 0)))}</td>`).join('')}<td class="n">${minutes(median(V.map(v => dur(v, a, b)).filter(x => x !== null && x >= 0)))}</td></tr>`).join('')}</table>
      <p class="muted" style="font-size:12px;margin-bottom:0">The first survey is the same for everyone, so its time is shown under the group the person later got.</p></div>
    <div class="card"><h2>Shopping behaviour (per person who started shopping)</h2><table><tr><th></th>${gs.map(g => `<th class="n">Group ${g}</th>`).join('')}<th class="n">Groups differ?</th></tr>
      ${[['Sections opened', 'section'], ['Products added', 'add'], ['Products removed', 'remove'], ['Times the basket was opened', 'cart_view']].map(([l, k]) => {
        const sets = gs.map(g => shoppers(g).map(v => v.n[k] || 0));
        return `<tr><td>${l} (average)</td>${sets.map(a => `<td class="n">${f2(mean(a), 1)}</td>`).join('')}<td class="n">${pFmt(anova(sets))}</td></tr>`; }).join('')}
      <tr><td>Changed their mind at least once (removed a product)</td>${gs.map(g => { const s = shoppers(g); const r = s.filter(v => has(v, 'remove')).length; return `<td class="n">${pct(r, s.length)} <span class="muted">(${r})</span></td>`; }).join('')}
        <td class="n">${pFmt(chi2(gs.map(g => { const s = shoppers(g); const r = s.filter(v => has(v, 'remove')).length; return [r, s.length - r]; })))}</td></tr></table></div>
    <div class="card"><h2>Where people who left stopped</h2>${Object.keys(stopAt).length ? hbars(order.filter(k => stopAt[k]).map(k => ({label: 'After: ' + (EV_NAMES[k] || k), value: stopAt[k], color: '#b45309'}))) : '<p class="muted">Nobody has left part-way yet.</p>'}
      <p class="muted" style="font-size:12px;margin-bottom:0">Includes people who are still in progress right now.</p></div>
    <div class="card"><h2>Products most often removed from the basket</h2>${Object.keys(removedTop).length ? hbars(Object.keys(removedTop).sort((a, b) => removedTop[b] - removedTop[a]).slice(0, 12).map(k => ({label: k, value: removedTop[k], color: '#64748b'})), {ar: true, labelW: '55%'}) : '<p class="muted">No products removed yet.</p>'}</div>
    <div class="card"><h2>Visits by hour of the day</h2>${columns([{name: 'Visits', color: '#4f6bed', values: hours}], hours.map((_, i) => String(i)))}</div>
    <div class="card"><h2>Errors seen by participants</h2>${(() => { const er = E.filter(e => e.ev === 'error' || e.ev === 'rejected'); return er.length ? `<table><tr><th>Time</th><th>What</th><th>Group</th></tr>${er.slice(-20).reverse().map(e => `<tr><td>${esc(fmtTime(e.t))}</td><td>${esc(EV_NAMES[e.ev])}: ${esc(e.detail)}</td><td>${esc(gLabel(e.group))}</td></tr>`).join('')}</table>` : '<p class="muted">None.</p>'; })()}</div>
  </div>`;
}

// ---------------------------------------------------------------------------- Responses

function visibleCols() {
  const hidden = store.get('hiddenCols', []);
  return D.cols.filter(c => hidden.indexOf(c.key) < 0);
}

function filteredRows() {
  const q = UI.resSearch.trim().toLowerCase();
  let rows = D.R.filter(r => UI.resGroup === 'all' || r.group === Number(UI.resGroup));
  if (q) rows = rows.filter(r => r._row.some(v => String(v).toLowerCase().indexOf(q) >= 0));
  const s = UI.resSort;
  const col = D.cols.find(c => c.key === s.key);
  if (col) rows = rows.slice().sort((a, b) => {
    const x = a._row[col.i], y = b._row[col.i];
    const nx = num(x), ny = num(y);
    if (nx !== null && ny !== null && !/^\d{4}-/.test(String(x))) return (nx - ny) * s.dir;
    return String(x).localeCompare(String(y)) * s.dir;
  });
  return rows;
}

function cellText(c, v) {
  if (v === null || v === undefined) return '';
  if (/time|timestamp/i.test(c.key) && /^\d{4}-\d\d-\d\dT/.test(String(v))) return new Date(v).toLocaleString();
  return String(v);
}

function responses() {
  if (!D.cols.length) return '<div class="card"><p class="muted">No responses yet.</p></div>';
  const rows = filteredRows(), per = 50, pages = Math.max(1, Math.ceil(rows.length / per));
  UI.resPage = Math.min(UI.resPage, pages - 1);
  const shown = rows.slice(UI.resPage * per, UI.resPage * per + per), cols = visibleCols();
  return `<div class="row" style="margin-bottom:10px">
     <input type="text" placeholder="Search in all columns" style="max-width:260px" data-inp="resSearch" value="${esc(UI.resSearch)}" id="resSearch">
     <select style="max-width:140px" data-chg="resGroup"><option value="all">All groups</option>${groupsList().map(g => `<option value="${g}" ${UI.resGroup === String(g) ? 'selected' : ''}>Group ${g}</option>`).join('')}</select>
     <button class="btn sec small" data-act="colMenu">Columns (${cols.length}/${D.cols.length})</button>
     <button class="btn sec small" data-act="csv">Download CSV (${rows.length} rows)</button>
     <button class="btn small" data-act="xlsx">Download Excel (whole file)</button>
     <span class="muted">${rows.length} of ${D.R.length} responses · click a row for details · click a title to sort · ✎ renames a column</span></div>
   <div class="tw"><table><tr>${cols.map(c => `<th data-act="sort" data-k="${esc(c.key)}" title="${esc(c.title)}">${esc(c.title.length > 34 ? c.title.slice(0, 32) + '…' : c.title)}${UI.resSort.key === c.key ? (UI.resSort.dir > 0 ? ' ▲' : ' ▼') : ''} ${c.rawKey ? `<span data-act="renameCol" data-k="${esc(c.key)}" title="Rename this column" style="cursor:pointer">✎</span>` : ''}</th>`).join('')}</tr>
     ${shown.map(r => `<tr data-act="rowInfo" data-t="${esc(r.token)}" style="cursor:pointer">${cols.map(c => `<td class="${num(r._row[c.i]) !== null && !/^\d{4}-/.test(String(r._row[c.i])) ? 'n' : 'ar'}" style="white-space:nowrap;max-width:260px;overflow:hidden;text-overflow:ellipsis">${esc(cellText(c, r._row[c.i]))}</td>`).join('')}</tr>`).join('')}
   </table></div>
   ${pages > 1 ? `<div class="row" style="margin-top:8px"><button class="btn sec small" data-act="resPage" data-v="-1" ${UI.resPage ? '' : 'disabled'}>Previous</button><span>Page ${UI.resPage + 1} of ${pages}</span><button class="btn sec small" data-act="resPage" data-v="1" ${UI.resPage < pages - 1 ? '' : 'disabled'}>Next</button></div>` : ''}`;
}

// ---------------------------------------------------------------------------- Activity log

function activity() {
  const types = [...new Set(D.E.map(e => e.ev))];
  const q = UI.evSearch.trim().toLowerCase();
  const ev = D.E.filter(e => (!UI.evType || e.ev === UI.evType) && (!UI.evGroup || String(e.group) === UI.evGroup) &&
    (!q || (e.vid + ' ' + e.token + ' ' + e.detail).toLowerCase().indexOf(q) >= 0)).slice(-500).reverse();
  return `<div class="card"><h2>Rejected submissions (${D.rejected.length})</h2>
     <p class="muted" style="margin-top:0">Submissions that failed a check are kept here instead of in Responses. If a real participant shows up here (for example after a price change), click "View" and copy the answers.</p>
     ${D.rejected.length ? `<div class="tw" style="max-height:320px"><table><tr><th>Time</th><th>Group</th><th>Reason</th><th>Token</th><th></th></tr>${D.rejected.slice().reverse().map((r, i) => `<tr><td>${esc(fmtTime(dt(r[0])))}</td><td>${esc(gLabel(Number(r[2])))}</td><td>${esc(r[3])}</td><td class="muted">${esc(String(r[1]).slice(0, 8))}</td><td><button class="btn sec small" data-act="rejInfo" data-i="${D.rejected.length - 1 - i}">View</button></td></tr>`).join('')}</table></div>` : '<p class="good note" style="margin:0">Nothing rejected.</p>'}</div>
   <div class="card" style="margin-top:14px"><h2>Activity (${D.E.length} records, newest first)</h2>
     <div class="row" style="margin-bottom:10px"><select style="max-width:220px" data-chg="evType"><option value="">All kinds</option>${types.map(t => `<option value="${esc(t)}" ${UI.evType === t ? 'selected' : ''}>${esc(EV_NAMES[t] || t)}</option>`).join('')}</select>
       <select style="max-width:140px" data-chg="evGroup"><option value="">All groups</option><option value="0" ${UI.evGroup === '0' ? 'selected' : ''}>No group yet</option>${groupsList().map(g => `<option value="${g}" ${UI.evGroup === String(g) ? 'selected' : ''}>Group ${g}</option>`).join('')}</select>
       <input type="text" placeholder="Search visitor code, token or detail" style="max-width:280px" data-inp="evSearch" id="evSearch" value="${esc(UI.evSearch)}"><span class="muted">showing ${ev.length}${ev.length === 500 ? ' (latest 500)' : ''}</span></div>
     <div class="tw"><table><tr><th>Time</th><th>Visitor</th><th>Group</th><th>What</th><th>Detail</th></tr>${ev.map(e => `<tr><td style="white-space:nowrap">${esc(fmtTime(e.t))}</td><td class="muted">${esc(e.vid.slice(0, 8))}</td><td>${esc(gLabel(e.group))}</td><td>${esc(EV_NAMES[e.ev] || e.ev)}</td><td class="ar">${esc(e.detail)}</td></tr>`).join('')}</table></div></div>`;
}

// ---------------------------------------------------------------------------- Settings

const SETTING_INFO = [
  ['PER_GROUP', 'Participants per group', 'When a group reaches this number it stops taking new people. When every group is full, visitors see the closing message.'],
  ['WINDOW_MIN', 'Minutes a place is held', 'Someone who has started counts toward their group for this long. If they leave without finishing, the place opens again after this time.'],
  ['MIN_SECONDS', 'Shortest allowed time (seconds)', 'Submissions made faster than this after getting a group are refused (and kept in Rejected). 0 turns the check off.'],
  ['ASSIGN_PER_MIN', 'New participants per minute (limit)', 'Protects against a flood of fake visits. Real visitors over the limit see "try again".'],
  ['EVENTS_PER_MIN', 'Activity records per minute (limit)', 'Protects the Events tab from being flooded.']
];

function settings() {
  const c = D.config, gs = groupsList();
  const sections = [...new Set(D.products.map(p => p.section))];
  return `<div class="grid g2">
   <div class="card"><h2>Study</h2>
     <p><label class="switch"><input type="checkbox" id="setOpen" ${c.STUDY_OPEN !== false ? 'checked' : ''}> <b>Study open</b> - untick to pause; new visitors see the closing message</label></p>
     ${gs.map(g => `<p><label class="switch"><input type="checkbox" class="setGroup" data-g="${g}" ${(c.GROUP_OPEN || {})[g] !== false ? 'checked' : ''}> Group ${g} takes new participants</label></p>`).join('')}
     <p><label class="switch"><input type="checkbox" id="setTrack" ${c.TRACKING !== false ? 'checked' : ''}> Record anonymous activity (visits, clicks) for the Live and Behaviour pages</label></p>
     ${SETTING_INFO.map(([k, l, help]) => `<label class="f" for="set_${k}">${esc(l)} <span class="muted" style="font-weight:400">(default ${esc(D.defaults[k])})</span></label><input type="number" id="set_${k}" value="${esc(c[k])}" min="0"><div class="muted" style="font-size:12px">${esc(help)}</div>`).join('')}
     <div class="row" style="margin-top:14px"><button class="btn" data-act="saveCfg">Save settings</button><button class="btn sec" data-act="defaultsCfg">Back to defaults</button></div></div>
   <div class="card"><h2>Fixed by the website</h2>
     <p class="muted" style="margin-top:0">These are built into the store's pages (prices, pictures and instructions depend on them), so they are changed in <b>build_site.py</b> and published again, not here.</p>
     <table><tr><td>Groups</td><td class="n">${esc(D.fixed.GROUPS)}</td></tr><tr><td>Products per basket</td><td class="n">${esc(D.fixed.MAX_ITEMS)}</td></tr><tr><td>Budget (riyals)</td><td class="n">${esc(D.fixed.BUDGET)}</td></tr><tr><td>Products in the store</td><td class="n">${esc(D.fixed.products)}</td></tr>
     <tr><td>Validation.gs installed</td><td class="n">${D.fixed.validation ? '<span class="pill ok">yes</span>' : '<span class="pill no">no</span>'}</td></tr></table>
     <h3>Dashboard</h3>
     <label class="f" for="refreshSel">Refresh automatically</label>
     <select id="refreshSel" data-chg="refresh">${[[0, 'Off'], [15, 'Every 15 seconds'], [30, 'Every 30 seconds'], [60, 'Every minute'], [300, 'Every 5 minutes']].map(([v, l]) => `<option value="${v}" ${Number(store.get('refresh', 30)) === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
     <h3>Spreadsheet file name</h3>
     <div class="row"><input type="text" id="fileName" value="${esc(D.file.name)}" style="flex:1"><button class="btn sec" data-act="renameFile">Rename</button></div>
     <h3>Change password</h3>
     <input type="password" id="pwOld" placeholder="Current password" autocomplete="current-password" style="margin-bottom:6px">
     <input type="password" id="pwNew" placeholder="New password (at least 8 characters)" autocomplete="new-password" style="margin-bottom:6px">
     <button class="btn sec" data-act="changePw">Change password</button></div>
  </div>
  <div class="card" style="margin-top:14px"><h2>Eco-label grades</h2>
    <p class="muted" style="margin-top:0">Choose the grade shown on each product's label (the same in every group). The Results and Products pages use these to score each basket.</p>
    ${D.products.length ? sections.map(s => `<h3 class="ar">${esc(s)}</h3><div class="grid g4">${D.products.filter(p => p.section === s).map(p => `<label style="display:flex;gap:8px;align-items:center"><select class="gradeSel" data-k="${esc(p.key)}" style="width:64px">${['', 'A', 'B', 'C', 'D', 'E'].map(g => `<option value="${g}" ${D.grades[p.key] === g ? 'selected' : ''}>${g || '-'}</option>`).join('')}</select><span class="ar" style="font-size:13px">${esc(p.name)}</span></label>`).join('')}</div>`).join('') + '<div class="row" style="margin-top:14px"><button class="btn" data-act="saveGrades">Save grades</button></div>' : '<p class="muted">Paste Validation.gs into the Apps Script project to list the products here.</p>'}
  </div>`;
}

// ---------------------------------------------------------------------------- Data management

function data() {
  const tidy = D.responses.tidy || !D.responses.columns.length;
  return `<div class="grid g2">
   <div class="card"><h2>Download</h2><p class="muted" style="margin-top:0">The whole Google Sheet (every tab) as an Excel file.</p><button class="btn" data-act="xlsx">Download Excel</button>
     <h3>Tabs in the file</h3><p class="muted">${D.file.tabs.map(esc).join(' · ')}</p></div>
   <div class="card"><h2>Tidy up Responses</h2>
     ${tidy ? '<p class="note good" style="margin:0">The Responses tab already uses the tidy layout.</p>' : `<p>Merges duplicate and empty columns into one clean, ordered layout: Timestamp, Token, Group, Total, Seconds, BMI, the 4 products, then each question once. Group 1's after-survey answers go into the same columns as the same questions of groups 2 and 3.</p><p class="muted">The current tab is kept as "Responses (old …)", so nothing is lost.</p><button class="btn" data-act="cleanUp">Tidy up Responses</button>`}</div>
   <div class="card"><h2>Reset one group</h2><p class="muted" style="margin-top:0">Deletes the group's responses and frees its places, so it fills up again. A backup copy of each tab is made first.</p>
     <div class="row"><select id="resetG" style="max-width:140px">${groupsList().map(g => `<option value="${g}">Group ${g} (${D.groupStat[g].responses} responses)</option>`).join('')}</select>
     <label class="switch"><input type="checkbox" id="resetGEv"> also its activity records</label></div>
     <button class="btn danger" style="margin-top:10px" data-act="resetGroup">Reset group…</button></div>
   <div class="card"><h2>Delete everything</h2><p class="muted" style="margin-top:0">Deletes all responses and frees every place (for example after testing). Backups are made first.</p>
     <label class="switch"><input type="checkbox" id="resetEv"> also the activity log</label><br><label class="switch"><input type="checkbox" id="resetRej"> also the Rejected tab</label><br>
     <button class="btn danger" style="margin-top:10px" data-act="resetAll">Delete all responses…</button></div>
   <div class="card"><h2>Clear logs</h2><p class="muted" style="margin-top:0">Empties a log tab (a backup is kept).</p>
     <div class="row"><button class="btn sec" data-act="clearTab" data-v="Events">Clear activity log (${D.E.length})</button><button class="btn sec" data-act="clearTab" data-v="Rejected">Clear Rejected (${D.rejected.length})</button></div></div>
   <div class="card"><h2>Delete one response</h2><p class="muted" style="margin-top:0">Open <a href="#" data-go="responses">Responses</a>, click the row, then "Delete this response". Its place is freed too.</p>
     <h3>Rename a column</h3><p class="muted" style="margin:0">In <a href="#" data-go="responses">Responses</a>, click ✎ next to a column title. Renaming only changes the title; new answers still go to the right column.</p></div>
  </div>`;
}

// ============================================================================ buttons

const after = async (msg, reload) => { toast(msg); if (reload !== false) await load(true); };

const ACTIONS = {
  prodSec: b => { UI.prodSection = b.dataset.v; render(); },
  survMode: b => { UI.surveyMode = b.dataset.v; render(); },
  resPage: b => { UI.resPage += Number(b.dataset.v); render(); },
  sort: (b, e) => {
    if (e.target.dataset.act === 'renameCol') return;
    const k = b.dataset.k;
    UI.resSort = UI.resSort.key === k ? {key: k, dir: -UI.resSort.dir} : {key: k, dir: 1};
    render();
  },
  renameCol: (b, e) => {
    e.stopPropagation();
    const c = D.cols.find(x => x.key === b.dataset.k);
    modal(`<h2>Rename column</h2><p class="muted">Only the title in the sheet changes. New answers still go to this column.</p><input type="text" id="newTitle" value="${esc(c.title)}">`, async () => {
      await call('renameColumn', {key: c.rawKey, title: $('#newTitle').value});
      await after('Column renamed.');
    }, 'Rename');
  },
  rowInfo: b => {
    const r = D.R.find(x => x.token === b.dataset.t);
    if (!r) return;
    modal(`<h2>Response · ${esc(gLabel(r.group))}</h2><div class="kv">${D.cols.map(c => `<div>${esc(c.title)}</div><div class="ar">${esc(cellText(c, r._row[c.i]))}</div>`).join('')}</div>
      <div style="margin-top:14px"><button class="btn danger small" id="delResp">Delete this response…</button></div>`);
    $('#delResp').onclick = () => modal(`<h2>Delete this response?</h2><p>The response from ${esc(fmtTime(r.time))} (${esc(gLabel(r.group))}) is removed from the sheet and its place is freed. This cannot be undone.</p>`, async () => {
      const j = await call('deleteResponse', {rowToken: r.token});
      await after(j.removed ? 'Response deleted.' : 'Nothing was deleted.');
    }, 'Delete', true);
  },
  rejInfo: b => {
    const r = D.rejected[Number(b.dataset.i)];
    let pretty = String(r[4]);
    try {
      const o = JSON.parse(pretty);
      pretty = `<div class="kv"><div>Group</div><div>${esc(r[2])}</div><div>Total</div><div>${esc(o.total)}</div><div>Seconds</div><div>${esc(o.seconds)}</div>` +
        (o.items || []).map((it, i) => `<div>Product ${i + 1}</div><div class="ar">${esc(it.cat)} — ${esc(it.name)} (${esc(it.price)})</div>`).join('') +
        (o.pre || []).map((x, i) => `<div class="ar">Pre Q${i + 1} ${esc(x.q)}</div><div class="ar">${esc(x.a)}</div>`).join('') +
        (o.post || []).map((x, i) => `<div class="ar">Post Q${i + 1} ${esc(x.q)}</div><div class="ar">${esc(x.a)}</div>`).join('') + '</div>';
    } catch (e) { pretty = `<pre style="white-space:pre-wrap;font-size:12px">${esc(pretty)}</pre>`; }
    modal(`<h2>Rejected: ${esc(r[3])}</h2><p class="muted">${esc(fmtTime(dt(r[0])))} · token ${esc(r[1])}</p>${pretty}`);
  },
  colMenu: () => {
    const hidden = store.get('hiddenCols', []);
    modal(`<h2>Columns to show</h2><div class="row" style="margin-bottom:8px"><button class="btn sec small" id="colAll">All</button><button class="btn sec small" id="colNone">None</button><button class="btn sec small" id="colMain">Main only</button></div>
      <div class="colmenu">${D.cols.map(c => `<label><input type="checkbox" class="colChk" data-k="${esc(c.key)}" ${hidden.indexOf(c.key) < 0 ? 'checked' : ''}> ${esc(c.title)}</label>`).join('')}</div>`, () => {
      store.set('hiddenCols', [...document.querySelectorAll('.colChk')].filter(x => !x.checked).map(x => x.dataset.k));
      render();
    }, 'Apply');
    $('#colAll').onclick = () => document.querySelectorAll('.colChk').forEach(x => { x.checked = true; });
    $('#colNone').onclick = () => document.querySelectorAll('.colChk').forEach(x => { x.checked = false; });
    $('#colMain').onclick = () => document.querySelectorAll('.colChk').forEach(x => { x.checked = !/^(pre_|post_|title:Pre|title:Post)/.test(x.dataset.k); });
  },
  csv: () => {
    const cols = visibleCols(), rows = filteredRows();
    const q = v => '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"';
    const text = '﻿' + [cols.map(c => q(c.title)).join(',')].concat(rows.map(r => cols.map(c => q(cellText(c, r._row[c.i]))).join(','))).join('\r\n');
    download(new Blob([text], {type: 'text/csv;charset=utf-8'}), (D.file.name || 'responses') + '.csv');
  },
  xlsx: async b => {
    b.disabled = true; const t = b.textContent; b.textContent = 'Preparing…';
    try {
      const j = await call('export');
      const bin = atob(j.data), arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      download(new Blob([arr], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}), j.name);
    } catch (e) { toast(e.message); }
    b.disabled = false; b.textContent = t;
  },
  saveCfg: async b => {
    const cfg = {STUDY_OPEN: $('#setOpen').checked, TRACKING: $('#setTrack').checked, GROUP_OPEN: {}};
    document.querySelectorAll('.setGroup').forEach(x => { cfg.GROUP_OPEN[x.dataset.g] = x.checked; });
    SETTING_INFO.forEach(([k]) => { cfg[k] = Number($('#set_' + k).value); });
    b.disabled = true;
    try { await call('setConfig', {cfg}); await after('Settings saved. They apply to the website straight away.'); } catch (e) { toast(e.message); }
    b.disabled = false;
  },
  defaultsCfg: () => {
    SETTING_INFO.forEach(([k]) => { $('#set_' + k).value = D.defaults[k]; });
    toast('Default values filled in. Press "Save settings" to use them.');
  },
  saveGrades: async b => {
    const g = {};
    document.querySelectorAll('.gradeSel').forEach(s => { if (s.value) g[s.dataset.k] = s.value; });
    b.disabled = true;
    try { await call('setGrades', {grades: g}); await after('Grades saved.'); } catch (e) { toast(e.message); }
    b.disabled = false;
  },
  renameFile: async () => {
    try { const j = await call('renameFile', {name: $('#fileName').value}); await after('The spreadsheet is now called "' + j.name + '".'); } catch (e) { toast(e.message); }
  },
  changePw: async () => {
    try { await call('changePassword', {old: $('#pwOld').value, pass: $('#pwNew').value}); $('#pwOld').value = ''; $('#pwNew').value = ''; toast('Password changed. Use the new one next time you log in.'); } catch (e) { toast(e.message); }
  },
  cleanUp: () => modal(`<h2>Tidy up Responses?</h2><p>A new, tidy Responses tab is made from the current one. The current tab is kept as "Responses (old …)".</p>`, async () => {
    const j = await call('cleanUp');
    await after(`Done: ${j.rows} responses, ${j.before} columns → ${j.after}.${j.unmatched && j.unmatched.length ? ' Kept at the end (not recognised): ' + j.unmatched.join(', ') : ''}`);
  }, 'Tidy up'),
  resetGroup: () => {
    const g = Number($('#resetG').value), ev = $('#resetGEv').checked;
    modal(`<h2>Reset group ${g}?</h2><p>This deletes the <b>${D.groupStat[g].responses}</b> responses of group ${g} and frees its places${ev ? ', and deletes its activity records' : ''}. A backup copy of each tab is made first.</p><label class="f">Type <b>${g}</b> to confirm</label><input type="text" id="confirmTxt">`, async () => {
      if ($('#confirmTxt').value.trim() !== String(g)) { toast('Type the group number to confirm.'); return true; }
      const j = await call('resetGroup', {group: g, events: ev});
      await after(`Group ${g} reset: ${j.removed} responses removed. Backups: ${j.backups.join(', ') || 'none needed'}.`);
    }, 'Reset group', true);
  },
  resetAll: () => {
    const ev = $('#resetEv').checked, rej = $('#resetRej').checked;
    modal(`<h2>Delete all responses?</h2><p>This deletes all <b>${D.R.length}</b> responses and frees every place${ev ? ', clears the activity log' : ''}${rej ? ', clears Rejected' : ''}. Backups are made first.</p><label class="f">Type <b>DELETE</b> to confirm</label><input type="text" id="confirmTxt">`, async () => {
      if ($('#confirmTxt').value.trim() !== 'DELETE') { toast('Type DELETE to confirm.'); return true; }
      const j = await call('resetAll', {events: ev, rejected: rej});
      await after(`Deleted ${j.removed} responses. Backups: ${j.backups.join(', ') || 'none needed'}.`);
    }, 'Delete everything', true);
  },
  clearTab: b => modal(`<h2>Clear ${esc(b.dataset.v === 'Events' ? 'the activity log' : 'Rejected')}?</h2><p>A backup copy is kept in the spreadsheet.</p>`, async () => {
    const j = await call('clearTab', {tab: b.dataset.v});
    await after(`${j.removed} records cleared.`);
  }, 'Clear', true)
};

const CHANGES = {
  resGroup: el => { UI.resGroup = el.value; UI.resPage = 0; render(); },
  evType: el => { UI.evType = el.value; render(); },
  evGroup: el => { UI.evGroup = el.value; render(); },
  refresh: el => { store.set('refresh', Number(el.value)); startTimer(); toast('Saved.'); }
};
const INPUTS = {
  resSearch: el => { UI.resSearch = el.value; UI.resPage = 0; render(); const i = $('#resSearch'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); },
  evSearch: el => { UI.evSearch = el.value; render(); const i = $('#evSearch'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
};

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ============================================================================ start
if (TOKEN) enter();
