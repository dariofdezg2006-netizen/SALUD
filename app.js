'use strict';
/* Salud: tracker diario para boxeo. Todo se guarda en el móvil (localStorage + IndexedDB para fotos). */

// ---------- Datos ----------
const KEY = 'salud.v1';
const DEF = { entries: [], water: {}, settings: { categoria: '', fightDate: '', nombre: '' } };
let db = load();

function load() {
  try { return Object.assign(structuredClone(DEF), JSON.parse(localStorage.getItem(KEY)) || {}); }
  catch { return structuredClone(DEF); }
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {} }
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// Fotos en IndexedDB (localStorage se queda corto)
const idb = new Promise((res, rej) => {
  let r; try { r = indexedDB.open('salud-fotos', 1); } catch (e) { return rej(e); }
  r.onupgradeneeded = () => r.result.createObjectStore('fotos');
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const memFotos = new Map();
async function photoPut(id, blob) {
  const d = await idb.catch(() => null); if (!d) { memFotos.set(id, blob); return; }
  return new Promise((res, rej) => { const t = d.transaction('fotos', 'readwrite'); t.objectStore('fotos').put(blob, id); t.oncomplete = res; t.onerror = rej; });
}
async function photoGet(id) {
  const d = await idb.catch(() => null); if (!d) return memFotos.get(id) || null;
  return new Promise(res => { const q = d.transaction('fotos').objectStore('fotos').get(id); q.onsuccess = () => res(q.result); q.onerror = () => res(null); });
}
async function photoDel(id) {
  const d = await idb.catch(() => null); if (!d) { memFotos.delete(id); return; }
  d.transaction('fotos', 'readwrite').objectStore('fotos').delete(id);
}
// Reduce la foto a 1024px JPEG para que ocupe poco
function shrink(file) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 1024 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(b => { URL.revokeObjectURL(img.src); res(b); }, 'image/jpeg', 0.75);
    };
    img.onerror = rej;
    img.src = URL.createObjectURL(file);
  });
}

// ---------- Fechas ----------
const pad = n => String(n).padStart(2, '0');
const dkey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseD = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (k, n) => { const d = parseD(k); d.setDate(d.getDate() + n); return dkey(d); };
const fmtDay = k => { const t = parseD(k).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }); return t[0].toUpperCase() + t.slice(1); };
const fmtShort = k => parseD(k).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
const hhmm = ts => new Date(ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
const today = () => dkey();
const daysBetween = (a, b) => Math.round((parseD(b) - parseD(a)) / 864e5);

// ---------- Tipos de registro ----------
const SESIONES = ['Sombra', 'Saco', 'Manoplas', 'Sparring', 'Técnica', 'Físico', 'Carrera', 'Comba', 'Otro'];
const MOMENTOS = ['Desayuno', 'Comida', 'Merienda', 'Cena', 'Snack'];
const SINTOMAS = ['Dolor de cabeza', 'Mareo', 'Niebla mental', 'Náuseas', 'Visión borrosa', 'Sensible a luz/ruido', 'Más irritable', 'Somnolencia'];
const ALARMAS = ['Vómitos', 'Confusión / desorientación', 'Visión doble', 'Perdí el conocimiento', 'Dolor que va a más', 'Debilidad u hormigueo'];

const IC = {
  papelera: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  cerrar: '<path d="M6 6l12 12M18 6L6 18"/>',
  sol: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  bateria: '<rect x="3" y="7" width="16" height="10" rx="3"/><path d="M21 10.5v3"/><path d="M10.5 9l-2 3h4l-2 3"/>',
  mas: '<path d="M12 5v14M5 12h14"/>',
  copiar: '<rect x="8" y="8" width="12" height="12" rx="3"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  lista: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  sueno: '<path d="M19 14.5A7.5 7.5 0 1 1 9.5 5a6 6 0 0 0 9.5 9.5z"/><path d="M17 2.5v3M15.5 4h3"/><path d="M21 8v2M20 9h2"/>',
  entreno: '<path d="M7 12V8.5A5.5 5.5 0 0 1 12.5 3h.5a5 5 0 0 1 5 5v5.5a3.5 3.5 0 0 1-3.5 3.5H10a3 3 0 0 1-3-3"/><path d="M7 13.5a2.5 2.5 0 0 1-.5-5h3.5a2 2 0 0 1 0 4H8.5"/><path d="M8.5 17v3.5h8.5V17"/><path d="M12 6.5h3"/>',
  comida: '<circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="2.8"/><path d="M3 4v4.5a1.5 1.5 0 0 0 3 0V4M4.5 9v11"/><path d="M21 20V4c-1.6 1-2.5 3-2.5 6v3H21"/>',
  peso: '<path d="M6 5h12a2 2 0 0 1 2 1.8l1 12a2 2 0 0 1-2 2.2H5a2 2 0 0 1-2-2.2l1-12A2 2 0 0 1 6 5z"/><path d="M8.5 12.5a3.5 3.5 0 0 1 7 0"/><path d="M12 12.5l1.8-2"/>',
  estado: '<path d="M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.4 4.2 4.2 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/><path d="M6 12.5h3l1.3-2.5 2 4.5 1.4-2h4.3"/>',
  cabeza: '<path d="M15 21v-3h2a2 2 0 0 0 2-2v-2l2-1-2-3.5A7.5 7.5 0 1 0 7 15.5V21"/><path d="M9 9.8a2 2 0 0 1 3-1.6 2 2 0 0 1 3 1.6 1.8 1.8 0 0 1-.6 3.2 2 2 0 0 1-2.4 1 2 2 0 0 1-2.4-1A1.8 1.8 0 0 1 9 9.8z"/><path d="M12 8.2v5.6"/>',
  agua: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
  hoy: '<path d="M12 2l8.5 5v10L12 22l-8.5-5V7z"/><circle cx="12" cy="12" r="3"/>',
  historial: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  progreso: '<path d="M3 20h18"/><path d="M5 16l4-5 4 3 6-8"/>',
  ajustes: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  camara: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
};
const icon = (k, cls = 'ic') => `<svg class="${cls}" viewBox="0 0 24 24">${IC[k]}</svg>`;

const TYPES = {
  sueno:  { em: icon('sueno'), lb: 'Sueño' },
  entreno:{ em: icon('entreno'), lb: 'Entreno' },
  comida: { em: icon('comida'), lb: 'Comida' },
  peso:   { em: icon('peso'), lb: 'Peso' },
  estado: { em: icon('estado'), lb: 'Cómo estoy' },
  cabeza: { em: icon('cabeza'), lb: 'Cabeza' },
};

const byDay = k => db.entries.filter(e => e.date === k).sort((a, b) => a.ts - b.ts);
const ofType = (t) => db.entries.filter(e => e.type === t);
const lastOf = (t, k) => byDay(k).filter(e => e.type === t).pop();

function sleepHours(d) {
  if (!d.acostarse || !d.levantarse) return 0;
  const [h1, m1] = d.acostarse.split(':').map(Number), [h2, m2] = d.levantarse.split(':').map(Number);
  let m = (h2 * 60 + m2) - (h1 * 60 + m1); if (m <= 0) m += 1440;
  return Math.round(m / 6) / 10;
}
const carga = d => (Number(d.minutos) || 0) * (Number(d.rpe) || 0);

function summary(e) {
  const d = e.data;
  switch (e.type) {
    case 'sueno': return `${sleepHours(d)} h · calidad ${d.calidad || '?'}/5`;
    case 'entreno': {
      const r = d.asaltos ? ` · ${d.asaltos}×${d.minAsalto}′` : '';
      return `${(d.tipos || []).join(', ') || 'Entreno'} · ${d.minutos || 0} min${r} · RPE ${d.rpe || '?'} · carga ${carga(d)}`;
    }
    case 'comida': return `${d.momento || ''}${d.desc ? ' · ' + d.desc : ''}${d.calidad ? ' · ' + ['', 'limpia', 'normal', 'mala'][d.calidad] : ''}`;
    case 'peso': return `${d.kg} kg${d.ayunas ? ' (ayunas)' : ''}`;
    case 'estado': return `Ánimo ${d.animo || '?'} · Energía ${d.energia || '?'} · Estrés ${d.estres || '?'}${d.manos && d.manos !== 'Bien' ? ' · Manos: ' + d.manos : ''}`;
    case 'cabeza': {
      const s = [...(d.sintomas || []), ...(d.alarmas || [])];
      return s.length ? s.join(', ') : 'Sin síntomas';
    }
  }
  return '';
}

// ---------- UI helpers ----------
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 1800); }
const vib = () => navigator.vibrate && navigator.vibrate(10);

let tab = 'hoy';
let viewDate = today();
let showDay = false;

function setTab(t) {
  if (t === tab) return;
  tab = t;
  const v = $('#view'); v.classList.remove('fadein'); void v.offsetWidth; v.classList.add('fadein');
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  render(true);
  window.scrollTo(0, 0);
}
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => setTab(b.dataset.tab));
document.querySelectorAll('[data-ic]').forEach(e => e.innerHTML = icon(e.dataset.ic));

function render(anim = false) {
  document.body.classList.toggle('on-hoy', tab === 'hoy');
  $('#view').classList.toggle('still', !anim);
  ({ hoy: renderHoy, historial: renderHist, progreso: renderProg, ajustes: renderAjustes })[tab]();
}

// ---------- HOY: núcleo central ----------
const ORDER = ['sueno', 'entreno', 'comida', 'peso', 'estado', 'cabeza'];
let reactorOpen = false, rot = 0;

function arc(r, a0, a1) {
  const p = a => [150 + r * Math.cos(a * Math.PI / 180), 150 + r * Math.sin(a * Math.PI / 180)];
  const [x0, y0] = p(a0), [x1, y1] = p(a1);
  return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${r} ${r} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
}
function mini(ic, val, color) {
  return `<div class="mini" style="--mc:${color}">${icon(ic)}<b>${val}</b></div>`;
}

function renderHoy() {
  const k = viewDate, isToday = k === today();
  const s = db.settings;
  const dias = s.fightDate ? daysBetween(today(), s.fightDate) : null;
  $('#title').textContent = isToday ? 'Hoy' : fmtShort(k);
  $('#subtitle').innerHTML = isToday ? '' : '<a href="#" id="go-today">volver a hoy</a>';

  const items = byDay(k);
  const has = t => items.some(e => e.type === t);
  const hadSparring = items.some(e => e.type === 'entreno' && (e.data.tipos || []).includes('Sparring'));
  const headSymptoms = items.some(e => e.type === 'cabeza' && ((e.data.sintomas || []).length || (e.data.alarmas || []).length));
  const state = t => t === 'cabeza' && ((hadSparring && !has('cabeza')) || headSymptoms) ? 'alert' : has(t) ? 'done' : '';
  const done = ORDER.filter(t => state(t) === 'done').length;

  // datos rápidos
  const pesoUlt = ofType('peso').sort((a, b) => b.ts - a.ts)[0];
  const cat = Number(s.categoria);
  const pc = !pesoUlt ? 'var(--muted)' : !cat ? 'var(--c)' : pesoUlt.data.kg <= cat ? 'var(--ok)' : pesoUlt.data.kg - cat > 3 ? 'var(--bad)' : 'var(--warn)';
  const sl = ofType('sueno').sort((a, b) => b.ts - a.ts)[0];
  const h = sl ? sleepHours(sl.data) : null;
  const hc = h == null ? 'var(--muted)' : h >= 7.5 ? 'var(--ok)' : h >= 6.5 ? 'var(--c)' : 'var(--warn)';
  const ac = acwr(today()), wl = weekLoad(today());

  const segs = ORDER.map((t, i) => { const a = -90 + i * 60; return `<path class="seg ${state(t)}" d="${arc(140, a - 22, a + 22)}"/>`; }).join('');
  const links = ORDER.map((t, i) => { const a = (-90 + i * 60) * Math.PI / 180;
    return `<line class="link ${state(t)}" x1="${150 + 52 * Math.cos(a)}" y1="${150 + 52 * Math.sin(a)}" x2="${150 + 84 * Math.cos(a)}" y2="${150 + 84 * Math.sin(a)}"/>`; }).join('');
  const pips = ORDER.map((t, i) => { const a = (-90 + i * 60) * Math.PI / 180;
    return `<circle class="pip ${state(t)}" cx="${150 + 30 * Math.cos(a)}" cy="${150 + 30 * Math.sin(a)}" r="3"/>`; }).join('');

  const w = db.water[k] || 0;
  $('#view').innerHTML = `
    <div class="reactor ${reactorOpen ? 'open' : ''}" id="reactor">
      <svg viewBox="0 0 300 300" class="rings layer spin-cw"><circle class="r-tick" cx="150" cy="150" r="146" stroke-dasharray="1 4.1"/></svg>
      <svg viewBox="0 0 300 300" class="rings layer spin-ccw"><circle class="r-dash" cx="150" cy="150" r="118" stroke-dasharray="22 6 4 6"/></svg>
      <svg viewBox="0 0 300 300" class="rings layer spin-cw2"><circle class="r-seg" cx="150" cy="150" r="58" stroke-dasharray="40 8"/></svg>
      <svg viewBox="0 0 300 300" class="rings layer spin-ccw2"><circle class="r-dash" cx="150" cy="150" r="40" stroke-dasharray="2 3"/></svg>
      <div class="glow"></div><div class="shock"></div>
      <svg viewBox="0 0 300 300" class="rings layer" id="rot-svg" style="transform:rotate(${rot}deg)">${segs}${links}</svg>
      <svg viewBox="0 0 300 300" class="rings layer">
        <circle class="r-thin" cx="150" cy="150" r="126"/>
        <circle class="r-thin" cx="150" cy="150" r="66"/>
        <circle class="r-core" cx="150" cy="150" r="46"/>
        ${pips}
      </svg>
      <svg viewBox="0 0 300 300" class="rings layer plus"><path d="M150 138v24M138 150h24"/></svg>
      <button class="core-hit" id="core" aria-label="Registrar"></button>
      ${ORDER.map((t, i) => `<button class="node ${state(t)}" data-type="${t}" data-i="${i}" aria-label="${TYPES[t].lb}" style="--d:${i * 35}ms">${TYPES[t].em}</button>`).join('')}
    </div>
    <div class="card water">
      <div class="row"><span class="wi">${icon('agua')}</span>
        <div class="cells">${Array.from({ length: 10 }, (_, j) => `<i class="${j < w ? 'on' : ''}"></i>`).join('')}</div></div>
      <div class="row"><button class="pill small round" id="w-sub">−</button><button class="pill primary round" id="w-add">+</button></div>
    </div>
    <div class="row between">
      <button class="pill small round" id="d-prev">‹</button>
      <button class="toggle" id="show-day">${icon('lista')}</button>
      <button class="pill small round" id="d-next" ${isToday ? 'disabled style="opacity:.25"' : ''}>›</button>
    </div>
    <div class="card" id="day-list" ${showDay ? '' : 'hidden'} style="margin-top:10px">${items.length ? '' : '<div class="muted">Sin registros.</div>'}</div>`;
  fillEntries($('#day-list'), items);
  placeNodes();
  wireReactor();

  const setW = v => { db.water[k] = Math.max(0, v); save(); vib();
    document.querySelectorAll('.cells i').forEach((c, j) => c.classList.toggle('on', j < db.water[k])); };
  $('#w-add').onclick = () => setW((db.water[k] || 0) + 1);
  $('#w-sub').onclick = () => setW((db.water[k] || 0) - 1);
  $('#show-day').onclick = () => { showDay = !showDay; $('#day-list').hidden = !showDay; };
  $('#d-prev').onclick = () => { viewDate = addDays(viewDate, -1); render(); };
  $('#d-next').onclick = () => { if (!isToday) { viewDate = addDays(viewDate, 1); render(); } };
  const gt = $('#go-today'); if (gt) gt.onclick = ev => { ev.preventDefault(); viewDate = today(); render(); };
}

// Coloca los iconos alrededor del núcleo (36% del tamaño = radio 108 de 300)
function placeNodes() {
  const r = $('#reactor'); if (!r) return;
  const R = r.clientWidth * 0.36;
  r.querySelectorAll('.node').forEach(n => {
    const a = (-90 + n.dataset.i * 60 + rot) * Math.PI / 180;
    n.style.setProperty('--tx', (reactorOpen ? R * Math.cos(a) : 0).toFixed(1) + 'px');
    n.style.setProperty('--ty', (reactorOpen ? R * Math.sin(a) : 0).toFixed(1) + 'px');
  });
  const g = $('#rot-svg'); if (g) g.style.transform = `rotate(${rot}deg)`;
}

// Toca el núcleo para desplegar; arrastra en círculo para girar; toca un icono para registrar
function wireReactor() {
  const r = $('#reactor');
  let down = null, raf = 0;
  const angle = e => { const b = r.getBoundingClientRect(); return Math.atan2(e.clientY - (b.top + b.height / 2), e.clientX - (b.left + b.width / 2)) * 180 / Math.PI; };
  r.onpointerdown = e => { down = { x: e.clientX, y: e.clientY, a: angle(e), rot, target: e.target, moved: false }; };
  r.onpointermove = e => {
    if (!down || !reactorOpen) return;
    if (!down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) { down.moved = true; r.classList.add('dragging'); try { r.setPointerCapture(e.pointerId); } catch {} }
    if (down.moved) { rot = down.rot + angle(e) - down.a; if (!raf) raf = requestAnimationFrame(() => { raf = 0; placeNodes(); }); }
  };
  const up = () => {
    if (!down) return;
    const d = down; down = null; r.classList.remove('dragging');
    if (d.moved) return;
    const node = d.target.closest && d.target.closest('.node');
    if (node && reactorOpen) { vib(); openForm(node.dataset.type, null, node); return; }
    if (d.target.closest && d.target.closest('#core')) { reactorOpen = !reactorOpen; vib(); r.classList.toggle('open', reactorOpen); r.classList.remove('burst'); void r.offsetWidth; r.classList.add('burst'); placeNodes(); }
  };
  r.onpointerup = up; r.onpointercancel = () => { down = null; r.classList.remove('dragging'); };
}

function fillEntries(el, items) {
  items.forEach(e => {
    const div = document.createElement('div');
    div.className = 'entry';
    div.innerHTML = `<span class="em">${TYPES[e.type].em}</span>
      <div class="tx">${esc(summary(e))}<small>${hhmm(e.ts)}${e.data.notas ? ' · ' + esc(e.data.notas) : ''}</small></div>`;
    if (e.photo) {
      const img = document.createElement('img'); img.className = 'thumb';
      photoGet(e.photo).then(b => { if (b) img.src = URL.createObjectURL(b); });
      div.appendChild(img);
    }
    div.onclick = () => openForm(e.type, e, div);
    el.appendChild(div);
  });
}

// ---------- Formularios (panel a pantalla completa) ----------
let form = null; // {type, data, photoBlob, photoId, editing, origin}

function openForm(type, entry, originEl) {
  const data = entry ? structuredClone(entry.data) : defaults(type);
  let ox = innerWidth / 2, oy = innerHeight - 40;
  if (originEl) { const b = originEl.getBoundingClientRect(); ox = b.left + b.width / 2; oy = b.top + b.height / 2; }
  form = { type, data, editing: entry, photoId: entry?.photo || null, photoBlob: null, removePhoto: false, origin: [ox, oy], originEl };
  const sh = $('#sheet');
  drawForm();
  sh.style.setProperty('--ox', ox + 'px'); sh.style.setProperty('--oy', oy + 'px');
  sh.classList.remove('closing'); sh.hidden = false; sh.scrollTop = 0;
  sh.classList.remove('opened'); void sh.offsetWidth; sh.classList.add('opened');
}
function closeForm(saved) {
  const sh = $('#sheet'), f = form; form = null;
  sh.classList.remove('opened'); sh.classList.add('closing');
  setTimeout(() => { sh.hidden = true; sh.classList.remove('closing'); }, 300);
  if (saved && f) ping(f.type);
}
// Onda de confirmación en el icono que se acaba de registrar
function ping(type) {
  setTimeout(() => {
    const n = document.querySelector(`.node[data-type="${type}"]`);
    if (n) { n.classList.remove('ping'); void n.offsetWidth; n.classList.add('ping'); }
    const r = $('#reactor'); if (r) { r.classList.remove('flash'); void r.offsetWidth; r.classList.add('flash'); }
  }, 120);
}

function defaults(type) {
  const prev = t => ofType(t).sort((a, b) => b.ts - a.ts)[0]?.data;
  switch (type) {
    case 'sueno': { const p = prev('sueno'); return { acostarse: p?.acostarse || '23:30', levantarse: p?.levantarse || '07:30', calidad: 0, notas: '' }; }
    case 'entreno': return { tipos: [], minutos: 60, asaltos: '', minAsalto: 3, descanso: 1, rpe: 0, intensidad: '', golpesCabeza: '', companero: '', notas: '' };
    case 'comida': { const h = new Date().getHours(); return { momento: h < 11 ? 'Desayuno' : h < 16 ? 'Comida' : h < 19 ? 'Merienda' : 'Cena', desc: '', proteina: '', calidad: 0 }; }
    case 'peso': { const p = prev('peso'); return { kg: p?.kg || 70, ayunas: new Date().getHours() < 12 }; }
    case 'estado': return { animo: 0, energia: 0, estres: 0, agujetas: 0, manos: 'Bien', molestias: '' };
    case 'cabeza': return { sintomas: [], alarmas: [], notas: '' };
  }
}

// --- piezas ---
const chips = (key, opts, multi, cls = '') => `<div class="chips ${cls}" data-key="${key}" data-multi="${multi ? 1 : 0}">${opts.map(o =>
  `<button type="button" class="chip ${(multi ? (form.data[key] || []).includes(o) : form.data[key] === o) ? 'on' : ''}" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
// nivel con puntos: se iluminan del 1 al valor elegido
const dots = (key, n = 5, colors) => `<div class="dots" data-key="${key}" data-n="${n}">${Array.from({ length: n }, (_, i) =>
  `<button type="button" class="dotb ${form.data[key] > i ? 'on' : ''}" data-v="${i + 1}" ${colors ? `style="--dc:${colors[i]}"` : ''}><i></i></button>`).join('')}</div>`;
const cap = (a, b) => `<div class="scale-cap"><span>${a}</span><span>${b}</span></div>`;
const sec = (ic, label, inner) => `<div class="sec"><div class="sec-h">${ic ? icon(ic) : ''}<span>${label}</span></div>${inner}</div>`;
const photoBtn = () => `<label class="photo-round" id="ph-wrap">${icon('camara')}<input type="file" accept="image/*" capture="environment" id="ph" hidden><img id="ph-img" hidden></label>
  <button type="button" class="link-btn" id="ph-x" hidden>quitar foto</button>`;
const ministep = (key, step, unit) => `<div class="minist"><button type="button" data-step="${key}" data-d="${-step}">−</button>
  <div><b data-out="${key}">${form.data[key] === '' ? '—' : form.data[key]}</b><small>${unit}</small></div><button type="button" data-step="${key}" data-d="${step}">+</button></div>`;
const more = (id, inner) => `<button type="button" class="link-btn more" data-more="${id}">+ notas</button><div class="more-box" id="${id}" hidden>${inner}</div>`;

// Dial de esfuerzo: 10 segmentos en arco de 240°
function rpeDial() {
  const d = form.data, seg = [];
  const col = i => i < 4 ? '#00d4ff' : i < 7 ? '#00ffa3' : i < 9 ? '#ffb020' : '#ff3b5c';
  for (let i = 0; i < 10; i++) {
    const a0 = 150 + i * 24 + 2, a1 = a0 + 20;
    const p = (a, r) => [100 + r * Math.cos(a * Math.PI / 180), 100 + r * Math.sin(a * Math.PI / 180)];
    const [x0, y0] = p(a0, 82), [x1, y1] = p(a1, 82), [x2, y2] = p(a1, 62), [x3, y3] = p(a0, 62);
    seg.push(`<path class="rseg ${d.rpe > i ? 'on' : ''}" data-v="${i + 1}" style="--sc:${col(i)}" d="M${x0} ${y0}A82 82 0 0 1 ${x1} ${y1}L${x2} ${y2}A62 62 0 0 0 ${x3} ${y3}Z"/>`);
  }
  return `<div class="dial" id="rpe-dial"><svg viewBox="0 0 200 170">${seg.join('')}
    <text x="100" y="104" class="dial-v" id="rpe-v">${d.rpe || '–'}</text><text x="100" y="124" class="dial-u">RPE</text>
    <text x="100" y="160" class="dial-u" id="calc-load">${carga(d) ? 'carga ' + carga(d) : ''}</text></svg></div>`;
}
// Reloj de 24 h con el arco de sueño
function sleepClock() {
  return `<div class="dial"><svg viewBox="0 0 200 200" id="sleep-clock">
    <circle cx="100" cy="100" r="80" class="ck-bg"/>
    ${Array.from({ length: 24 }, (_, h) => { const a = (h * 15 - 90) * Math.PI / 180, r1 = h % 6 ? 86 : 84, r2 = 92;
      return `<line class="ck-t ${h % 6 ? '' : 'big'}" x1="${100 + r1 * Math.cos(a)}" y1="${100 + r1 * Math.sin(a)}" x2="${100 + r2 * Math.cos(a)}" y2="${100 + r2 * Math.sin(a)}"/>`; }).join('')}
    <path id="sleep-arc" class="ck-arc"/>
    <text x="100" y="104" class="dial-v" id="calc-sleep"></text><text x="100" y="124" class="dial-u">HORAS</text></svg></div>`;
}
function drawSleepArc() {
  const d = form.data, p = $('#sleep-arc'); if (!p) return;
  const toA = t => { const [h, m] = t.split(':').map(Number); return (h + m / 60) * 15 - 90; };
  const a0 = toA(d.acostarse), hrs = sleepHours(d), a1 = a0 + hrs * 15;
  const pt = a => `${100 + 80 * Math.cos(a * Math.PI / 180)} ${100 + 80 * Math.sin(a * Math.PI / 180)}`;
  p.setAttribute('d', hrs ? `M${pt(a0)}A80 80 0 ${hrs > 12 ? 1 : 0} 1 ${pt(a1)}` : '');
  $('#calc-sleep').textContent = hrs || '–';
}
// Dial de peso: arrastra en horizontal o usa − / +
function weightDial() {
  return `<div class="wdial" id="wdial"><svg viewBox="0 0 200 200">
      <circle cx="100" cy="100" r="92" class="w-ring"/><circle cx="100" cy="100" r="64" class="w-ring"/>
      <g id="w-ticks">${Array.from({ length: 60 }, (_, i) => { const a = i * 6 * Math.PI / 180, r1 = i % 5 ? 78 : 70;
        return `<line class="ck-t ${i % 5 ? '' : 'big'}" x1="${(100 + r1 * Math.cos(a)).toFixed(1)}" y1="${(100 + r1 * Math.sin(a)).toFixed(1)}" x2="${(100 + 86 * Math.cos(a)).toFixed(1)}" y2="${(100 + 86 * Math.sin(a)).toFixed(1)}"/>`; }).join('')}</g>
      <path d="M100 6l5 9h-10z" class="w-mark"/>
      <text x="100" y="108" class="dial-v big" id="w-v"></text><text x="100" y="132" class="dial-u" id="calc-cat"></text></svg>
    <button type="button" class="wbtn l" data-step="kg" data-d="-0.1">−</button><button type="button" class="wbtn r" data-step="kg" data-d="0.1">+</button></div>`;
}

function drawForm() {
  const { type, data: d } = form;
  let body = '';
  switch (type) {
    case 'sueno':
      body = sleepClock() +
        `<div class="times"><label>${icon('sueno')}<input type="time" data-in="acostarse" value="${d.acostarse}"></label>
          <label>${icon('sol')}<input type="time" data-in="levantarse" value="${d.levantarse}"></label></div>` +
        sec('', 'Calidad', dots('calidad', 5) + cap('fatal', 'perfecto')) +
        more('m-notas', `<input type="text" data-in="notas" value="${esc(d.notas)}" placeholder="Notas">`);
      break;
    case 'entreno': {
      const sp = (d.tipos || []).includes('Sparring');
      body = chips('tipos', SESIONES, true, 'center') + rpeDial() +
        `<div class="ministrip">${ministep("minutos", 5, "min")}${ministep("asaltos", 1, "asaltos")}</div>` +
        `<div class="sp-box ${sp ? '' : 'off'}" id="sp-box">
          ${sec('cabeza', 'Sparring', `<div class="sp-row"><span>intensidad</span>${dots('intLvl', 3, ['#00d4ff', '#ffb020', '#ff3b5c'])}</div>
            <div class="sp-row"><span>golpes cabeza</span>${dots('golpesLvl', 3, ['#00d4ff', '#ffb020', '#ff3b5c'])}</div>`)}
        </div>` +
        `<div class="row center">${photoBtn()}</div>` +
        more('m-notas', `<textarea data-in="notas" placeholder="Notas técnicas">${esc(d.notas)}</textarea>
          <input type="text" data-in="companero" value="${esc(d.companero)}" placeholder="Compañero de sparring" style="margin-top:8px">`);
      break;
    }
    case 'comida':
      body = `<div class="row center">${photoBtn()}</div>` +
        chips('momento', MOMENTOS, false, 'center') +
        sec('', 'Proteína', chips('proteina', ['Sí', 'Poca', 'No'], false, 'center')) +
        sec('', 'Calidad', dots('calidad', 3, ['#00ffa3', '#ffb020', '#ff3b5c']) + cap('limpia', 'mala')) +
        more('m-notas', `<input type="text" data-in="desc" value="${esc(d.desc)}" placeholder="Qué era">`);
      break;
    case 'peso':
      body = weightDial() +
        `<div class="chips center"><button type="button" class="chip ${d.ayunas ? 'on' : ''}" id="ayunas">en ayunas</button></div>` +
        `<div class="row center">${photoBtn()}</div>`;
      break;
    case 'estado':
      body = sec('estado', 'Ánimo', dots('animo', 5)) + sec('bateria', 'Energía', dots('energia', 5)) +
        sec('', 'Estrés', dots('estres', 5)) + sec('', 'Agujetas', dots('agujetas', 5)) +
        sec('', 'Manos', chips('manos', ['Bien', 'Molestia', 'Dolor'], false, 'center')) +
        more('m-notas', `<input type="text" data-in="molestias" value="${esc(d.molestias)}" placeholder="Molestias (zona)">`);
      break;
    case 'cabeza':
      body = chips('sintomas', SINTOMAS, true, 'center') +
        sec('', 'Alarma', chips('alarmas', ALARMAS, true, 'center red')) +
        `<div id="head-msg"></div>`;
      break;
  }
  $('#sheet').innerHTML = `
    <div class="f-top">
      <button class="iconbtn" id="f-cancel" aria-label="Cerrar">${icon('cerrar')}</button>
      <div class="f-badge">${TYPES[type].em}</div>
      ${form.editing ? `<button class="iconbtn danger" id="f-del" aria-label="Borrar">${icon('papelera')}</button>` : '<span class="iconbtn ghost"></span>'}
    </div>
    <div class="f-body">${body}</div>
    <div class="f-foot"><button class="savebtn" id="f-save" aria-label="Guardar">${icon('check')}</button></div>`;
  wireForm();
}

// sparring: niveles a texto (compatibilidad con informe)
const LVL = { intLvl: ['intensidad', ['Suave', 'Media', 'Dura']], golpesLvl: ['golpesCabeza', ['Pocos', 'Algunos', 'Muchos']] };

function wireForm() {
  const sh = $('#sheet'), d = form.data;
  for (const [k, [src, opts]] of Object.entries(LVL)) if (form.type === 'entreno') d[k] = opts.indexOf(d[src]) + 1;
  sh.querySelectorAll('.chips[data-key]').forEach(g => {
    g.querySelectorAll('.chip').forEach(c => c.onclick = () => {
      const k = g.dataset.key, v = c.dataset.v;
      if (g.dataset.multi === '1') { const a = d[k] || (d[k] = []); a.includes(v) ? a.splice(a.indexOf(v), 1) : a.push(v); }
      else d[k] = d[k] === v ? '' : v;
      vib(); pop(c);
      g.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', g.dataset.multi === '1' ? d[k].includes(x.dataset.v) : d[k] === x.dataset.v));
      if (k === 'tipos') $('#sp-box').classList.toggle('off', !d.tipos.includes('Sparring'));
      updateCalcs();
    });
  });
  sh.querySelectorAll('.dots').forEach(g => {
    g.querySelectorAll('.dotb').forEach(b => b.onclick = () => {
      const k = g.dataset.key, v = Number(b.dataset.v);
      d[k] = d[k] === v ? 0 : v; vib(); pop(b);
      g.querySelectorAll('.dotb').forEach(x => x.classList.toggle('on', Number(x.dataset.v) <= d[k]));
      if (LVL[k]) d[LVL[k][0]] = LVL[k][1][d[k] - 1] || '';
    });
  });
  sh.querySelectorAll('.rseg').forEach(p => p.onclick = () => {
    const v = Number(p.dataset.v); d.rpe = d.rpe === v ? 0 : v; vib(); pop($('#rpe-v'));
    sh.querySelectorAll('.rseg').forEach(x => x.classList.toggle('on', Number(x.dataset.v) <= d.rpe));
    updateCalcs();
  });
  sh.querySelectorAll('[data-in]').forEach(i => i.oninput = () => { d[i.dataset.in] = i.value; updateCalcs(); });
  sh.querySelectorAll('[data-step]').forEach(b => b.onclick = () => {
    const k = b.dataset.step, step = Number(b.dataset.d);
    let v = (Number(d[k]) || 0) + step; v = Math.max(0, Math.round(v * 10) / 10);
    d[k] = k === 'asaltos' && v === 0 ? '' : v;
    vib(); updateCalcs();
  });
  sh.querySelectorAll('[data-more]').forEach(b => b.onclick = () => { const x = $('#' + b.dataset.more); x.hidden = !x.hidden; b.textContent = x.hidden ? '+ notas' : '− notas'; });
  const ay = $('#ayunas'); if (ay) ay.onclick = () => { d.ayunas = !d.ayunas; ay.classList.toggle('on', d.ayunas); vib(); };
  // arrastre del dial de peso
  const wd = $('#wdial');
  if (wd) {
    let st = null;
    const svg = wd.querySelector('svg');
    svg.onpointerdown = e => { st = { x: e.clientX, kg: Number(d.kg) || 0 }; try { svg.setPointerCapture(e.pointerId); } catch {} };
    svg.onpointermove = e => { if (!st) return; const kg = Math.max(30, Math.round((st.kg + (e.clientX - st.x) / 12 * 0.1) * 10) / 10);
      if (kg !== d.kg) { d.kg = kg; if (Math.round(kg * 10) % 5 === 0) vib(); updateCalcs(); } };
    svg.onpointerup = svg.onpointercancel = () => { st = null; };
  }
  const ph = $('#ph');
  if (ph) {
    ph.onchange = async () => { if (!ph.files[0]) return; form.photoBlob = await shrink(ph.files[0]); form.removePhoto = false; showPrev(URL.createObjectURL(form.photoBlob)); };
    if (form.photoId && !form.removePhoto) photoGet(form.photoId).then(b => b && showPrev(URL.createObjectURL(b)));
    $('#ph-x').onclick = () => { form.photoBlob = null; form.removePhoto = true; $('#ph-img').hidden = true; $('#ph-wrap').classList.remove('has'); $('#ph-x').hidden = true; };
  }
  $('#f-cancel').onclick = () => closeForm();
  $('#f-save').onclick = saveForm;
  const del = $('#f-del');
  if (del) del.onclick = () => {
    if (!del.classList.contains('armed')) { del.classList.add('armed'); toast('Toca otra vez para borrar'); return; }
    const e = form.editing; if (e.photo) photoDel(e.photo);
    db.entries = db.entries.filter(x => x.id !== e.id); save(); closeForm(); render(); toast('Borrado');
  };
  updateCalcs();
}
function pop(el) { if (!el) return; el.classList.remove('pop'); void el.getBoundingClientRect(); el.classList.add('pop'); }
function showPrev(url) { const i = $('#ph-img'); i.src = url; i.hidden = false; $('#ph-wrap').classList.add('has'); $('#ph-x').hidden = false; }

function updateCalcs() {
  const d = form.data;
  if (form.type === 'sueno') drawSleepArc();
  const l = $('#calc-load'); if (l) l.textContent = carga(d) ? 'carga ' + carga(d) : '';
  const rv = $('#rpe-v'); if (rv) rv.textContent = d.rpe || '–';
  document.querySelectorAll('[data-out]').forEach(o => o.textContent = d[o.dataset.out] === '' ? '—' : d[o.dataset.out]);
  const wv = $('#w-v');
  if (wv) {
    wv.textContent = Number(d.kg).toFixed(1);
    $('#w-ticks').setAttribute('transform', `rotate(${(-d.kg * 60) % 360} 100 100)`);
    const c = $('#calc-cat'), cat = Number(db.settings.categoria);
    if (cat) { const diff = d.kg - cat; c.textContent = diff > 0 ? `+${diff.toFixed(1)} · ${cat}` : `OK · ${cat}`; c.style.fill = diff > 0 ? 'var(--warn)' : 'var(--ok)'; }
    else c.textContent = 'KG';
  }
  const h = $('#head-msg');
  if (h) {
    h.innerHTML = d.alarmas.length ? `<div class="note red"><b>Ve a urgencias o llama al 112.</b> No conduzcas y no te quedes solo.</div>`
      : d.sintomas.length ? `<div class="note">Nada de sparring hasta estar bien. Coméntalo con un médico.</div>`
      : '';
  }
}

async function saveForm() {
  const f = form, d = f.data;
  if (f.type === 'peso' && !(d.kg > 20)) return toast('Pon un peso válido');
  if (f.type === 'entreno' && !d.tipos.length) return toast('Elige qué has hecho');
  delete d.intLvl; delete d.golpesLvl;
  const sb = $('#f-save'); sb.classList.add('done'); sb.disabled = true; vib();
  await new Promise(r => setTimeout(r, 320));
  let photo = f.photoId;
  if (f.removePhoto && photo) { photoDel(photo); photo = null; }
  if (f.photoBlob) { if (photo) photoDel(photo); photo = uid(); await photoPut(photo, f.photoBlob); }
  if (f.editing) Object.assign(f.editing, { data: d, photo });
  else {
    const date = viewDate;
    const now = new Date(), ts = date === today() ? now.getTime() : parseD(date).setHours(now.getHours(), now.getMinutes());
    db.entries.push({ id: uid(), type: f.type, date, ts, data: d, photo });
  }
  save(); vib(); render(); closeForm(true);
}

// ---------- HISTORIAL ----------
function renderHist() {
  $('#title').textContent = 'Historial';
  $('#subtitle').textContent = `${db.entries.length} registros`;
  const days = [...new Set(db.entries.map(e => e.date))].sort().reverse();
  $('#view').innerHTML = days.length ? '' : '<div class="card muted">Aún no hay nada. Empieza desde la pestaña Hoy.</div>';
  days.slice(0, 60).forEach((k, n) => {
    const h = document.createElement('div'); h.className = 'day-h'; h.textContent = fmtDay(k) + (db.water[k] ? ` · agua ${db.water[k]}` : '');
    const c = document.createElement('div'); c.className = 'card rise'; c.style.setProperty('--i', n); h.className += ' rise'; h.style.setProperty('--i', n);
    fillEntries(c, byDay(k));
    h.onclick = () => { viewDate = k; setTab('hoy'); };
    $('#view').append(h, c);
  });
}

// ---------- PROGRESO ----------
function loadOn(k) { return byDay(k).filter(e => e.type === 'entreno').reduce((s, e) => s + carga(e.data), 0); }
function weekLoad(end) { let s = 0; for (let i = 0; i < 7; i++) s += loadOn(addDays(end, -i)); return s; }
function acwr(end) {
  const first = db.entries.filter(e => e.type === 'entreno').map(e => e.date).sort()[0];
  if (!first || daysBetween(first, end) < 20) return { ratio: null, color: 'var(--muted)', txt: 'Necesito ~3 semanas de entrenos para calcularlo.' };
  const acute = weekLoad(end);
  const chronic = (weekLoad(end) + weekLoad(addDays(end, -7)) + weekLoad(addDays(end, -14)) + weekLoad(addDays(end, -21))) / 4;
  if (!chronic) return { ratio: null, color: 'var(--muted)', txt: '' };
  const r = Math.round(acute / chronic * 100) / 100;
  const [color, txt] = r > 1.5 ? ['var(--bad)', 'Has subido mucho la carga de golpe. Riesgo alto de lesión o sobreentreno: baja un poco.']
    : r > 1.3 ? ['var(--warn)', 'Carga subiendo rápido. Vigila sueño y molestias.']
    : r < 0.8 ? ['var(--blue)', 'Semana suave respecto a lo habitual (bien si es descarga o semana de combate).']
    : ['var(--ok)', 'Zona buena: carga estable.'];
  return { ratio: r, color, txt };
}

function series(type, fn, n) {
  const out = []; const t = today();
  for (let i = n - 1; i >= 0; i--) {
    const k = addDays(t, -i);
    const es = byDay(k).filter(e => e.type === type);
    out.push({ k, v: es.length ? fn(es) : null });
  }
  return out;
}

function lineChart(pts, { ref, unit = '' } = {}) {
  const vals = pts.filter(p => p.v != null).map(p => p.v);
  if (vals.length < 2) return '<div class="muted">Apunta al menos 2 días para ver la gráfica.</div>';
  const W = 340, H = 150, P = 6;
  let lo = Math.min(...vals, ref ?? Infinity), hi = Math.max(...vals, ref ?? -Infinity);
  if (hi - lo < 1) { hi += .5; lo -= .5; }
  const x = i => P + i * (W - P - 6) / (pts.length - 1), y = v => H - 18 - (v - lo) / (hi - lo) * (H - 30);
  let path = '', area = '', last = null, firstX = null;
  pts.forEach((p, i) => { if (p.v == null) return; const c = x(i).toFixed(1) + ' ' + y(p.v).toFixed(1);
    path += (path ? 'L' : 'M') + c; if (firstX == null) firstX = x(i); last = [x(i), y(p.v)]; });
  area = path + `L${last[0]} ${H - 18}L${firstX} ${H - 18}Z`;
  const grid = [0].map(f => { const yy = H - 18 - f * (H - 30); return `<line class="grid-l" x1="${P}" x2="${W - 6}" y1="${yy}" y2="${yy}"/>`; }).join('');
  const refL = ref ? `<line x1="${P}" x2="${W - 6}" y1="${y(ref)}" y2="${y(ref)}" stroke="var(--ok)" stroke-dasharray="4 4"/><text x="${W - 8}" y="${y(ref) - 4}" text-anchor="end" style="fill:var(--ok)">${ref}${unit}</text>` : '';
  return `<svg class="chart" viewBox="0 0 ${W} ${H}"><defs><linearGradient id="ag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#00d4ff" stop-opacity=".15"/><stop offset="1" stop-color="#00d4ff" stop-opacity="0"/></linearGradient></defs>
    ${grid}
    ${refL}<path d="${area}" fill="url(#ag)" style="animation:fade 1.6s both"/><path class="ln" d="${path}" fill="none" stroke-width="2"/>
    <circle cx="${last[0]}" cy="${last[1]}" r="4" fill="#000" stroke="var(--c)" stroke-width="2" style="filter:drop-shadow(0 0 4px var(--c))"/>
    <text x="${P}" y="${H - 2}">${fmtShort(pts[0].k)}</text><text x="${W - 6}" y="${H - 2}" text-anchor="end">hoy</text></svg>`;
}
function barChart(pts, { ref, color = 'var(--c)', label = p => '' } = {}) {
  const vals = pts.map(p => p.v || 0);
  if (!vals.some(Boolean)) return '<div class="muted">Sin datos todavía.</div>';
  const W = 340, H = 150, hi = Math.max(...vals, ref || 0) || 1, bw = (W - 10) / pts.length;
  const grid = [0].map(f => { const yy = H - 18 - f * (H - 34); return `<line class="grid-l" x1="5" x2="${W - 5}" y1="${yy}" y2="${yy}"/>`; }).join('');
  const bars = pts.map((p, i) => { const h = (p.v || 0) / hi * (H - 34); return `<rect class="bar" style="animation-delay:${i * 40}ms" x="${5 + i * bw + 2}" y="${H - 18 - h}" width="${bw - 4}" height="${h}" fill="${color}" fill-opacity=".08" stroke="${color}" stroke-width="1"/>` +
    (h ? `<rect class="bar" style="animation-delay:${i * 40}ms" x="${5 + i * bw + 2}" y="${H - 18 - h}" width="${bw - 4}" height="2" fill="${color}"/>` : '') +
    (label(p, i) ? `<text x="${5 + i * bw + bw / 2}" y="${H - 4}" text-anchor="middle">${label(p, i)}</text>` : ''); }).join('');
  const r = ref ? `<line x1="5" x2="${W - 5}" y1="${H - 18 - ref / hi * (H - 34)}" y2="${H - 18 - ref / hi * (H - 34)}" stroke="var(--ok)" stroke-dasharray="4 4"/>` : '';
  return `<svg class="chart" viewBox="0 0 ${W} ${H}">${grid}${bars}${r}</svg>`;
}

function weeklyReport() {
  const t = today(), wk = i => Array.from({ length: 7 }, (_, j) => addDays(t, -j - 7 * i));
  const stats = days => {
    const es = days.flatMap(byDay);
    const sl = es.filter(e => e.type === 'sueno').map(e => sleepHours(e.data));
    const tr = es.filter(e => e.type === 'entreno');
    const pw = es.filter(e => e.type === 'peso').sort((a, b) => a.ts - b.ts);
    const est = es.filter(e => e.type === 'estado');
    const fo = es.filter(e => e.type === 'comida');
    return {
      sueno: sl.length ? sl.reduce((a, b) => a + b) / sl.length : null, noches: sl.length,
      sesiones: tr.length, carga: tr.reduce((s, e) => s + carga(e.data), 0),
      sparring: tr.filter(e => (e.data.tipos || []).includes('Sparring')).length,
      duros: tr.filter(e => e.data.intensidad === 'Dura' || e.data.golpesCabeza === 'Muchos').length,
      peso: pw.length ? pw[pw.length - 1].data.kg : null,
      cabeza: es.filter(e => e.type === 'cabeza' && ((e.data.sintomas || []).length || (e.data.alarmas || []).length)).length,
      energia: est.length ? est.reduce((s, e) => s + (e.data.energia || 0), 0) / est.length : null,
      comidas: fo.length, malas: fo.filter(e => e.data.calidad === 3).length, sinProt: fo.filter(e => e.data.proteina === 'No').length,
      agua: days.reduce((s, k) => s + (db.water[k] || 0), 0) / 7,
    };
  };
  const a = stats(wk(0)), b = stats(wk(1));
  const L = [];
  L.push(`// SEMANA ${fmtShort(addDays(t, -6))} – ${fmtShort(t)}`);
  L.push(`SUEÑO     ${a.sueno ? a.sueno.toFixed(1) + ' h/noche' : 'sin datos'} (${a.noches} noches)${b.sueno && a.sueno ? ` · antes ${b.sueno.toFixed(1)} h` : ''}`);
  L.push(`ENTRENOS  ${a.sesiones} · carga ${a.carga}${b.carga ? ` (${a.carga >= b.carga ? '+' : ''}${Math.round((a.carga - b.carga) / b.carga * 100)}% vs semana anterior)` : ''}`);
  if (a.sparring) L.push(`SPARRING  ${a.sparring} sesión(es), ${a.duros} dura(s)`);
  if (a.peso) L.push(`PESO      ${a.peso} kg${b.peso ? ` (${a.peso - b.peso >= 0 ? '+' : ''}${(a.peso - b.peso).toFixed(1)})` : ''}${db.settings.categoria ? ` · categoría ${db.settings.categoria}` : ''}`);
  if (a.comidas) L.push(`COMIDAS   ${a.comidas} (${a.malas} malas, ${a.sinProt} sin proteína)`);
  L.push(`AGUA      ${a.agua.toFixed(1)} vasos/día`);
  const tips = [];
  if (a.sueno && a.sueno < 7) tips.push('Duermes menos de 7 h: es lo primero que mejoraría tu rendimiento y recuperación.');
  if (a.cabeza) tips.push(`Has tenido síntomas en la cabeza ${a.cabeza} día(s). Nada de sparring hasta estar bien y consúltalo con un médico.`);
  if (a.duros >= 2) tips.push('Dos o más sparrings duros en una semana es mucho castigo: mete más técnico o suave.');
  const ac = acwr(t); if (ac.ratio && (ac.ratio > 1.3 || ac.ratio < 0.8)) tips.push(ac.txt);
  if (a.sinProt >= 3) tips.push('Varias comidas sin proteína: intenta meter algo de proteína en cada comida.');
  if (a.agua < 6 && a.agua > 0) tips.push('Bebes poco: apunta a 8 vasos o más, sobre todo los días de entreno.');
  if (db.settings.fightDate && a.peso && db.settings.categoria) {
    const dd = daysBetween(t, db.settings.fightDate), diff = a.peso - db.settings.categoria;
    if (dd > 0 && diff > 0) tips.push(`Te quedan ${diff.toFixed(1)} kg en ${dd} días (${(diff / dd * 7).toFixed(2)} kg/semana). Más de ~1% del peso por semana ya es agresivo.`);
  }
  if (!tips.length) tips.push('Semana estable. Sigue así y no dejes de apuntar.');
  weeklyReport.tips = tips;
  return L.join('\n') + '\n\n» ' + tips.join('\n» ');
}

function weeklyTips() { weeklyReport(); return weeklyReport.tips; }

let progRange = 30;
// Anillo de progreso grande con icono y valor
function pRing(ic, val, frac, color, sub) {
  const C = 2 * Math.PI * 40, f = Math.max(0.001, Math.min(1, frac || 0));
  return `<div class="pring" style="--pc:${color}"><svg viewBox="0 0 100 100">
    <circle cx="50" cy="50" r="47" class="pr-tick" stroke-dasharray="1 3.9"/>
    <circle cx="50" cy="50" r="40" class="pr-bg"/>
    <circle cx="50" cy="50" r="40" class="pr-fg" stroke-dasharray="${C.toFixed(1)}" style="--off:${(C * (1 - f)).toFixed(1)};--full:${C.toFixed(1)}" transform="rotate(-90 50 50)"/>
    <text x="50" y="54" class="pr-v">${val}</text></svg>
    <div class="pr-l">${icon(ic)}<span>${sub}</span></div></div>`;
}
// Cuadrícula semanal: qué apuntaste cada día
function weekGrid() {
  const t = today(), days = Array.from({ length: 7 }, (_, i) => addDays(t, i - 6));
  const L = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];
  return `<div class="wgrid">
    <div class="wg-col lab">${ORDER.map(o => `<i>${icon(o)}</i>`).join('')}</div>
    ${days.map((k, j) => { const it = byDay(k);
      return `<div class="wg-col ${k === t ? 'now' : ''}">${ORDER.map((o, r) => {
        const e = it.filter(x => x.type === o), on = e.length > 0;
        const bad = o === 'cabeza' && e.some(x => (x.data.sintomas || []).length || (x.data.alarmas || []).length);
        return `<b class="${on ? (bad ? 'bad' : 'on') : ''}" style="--dl:${(j * 6 + r) * 18}ms"></b>`; }).join('')}<span>${L[parseD(k).getDay()]}</span></div>`; }).join('')}
  </div>`;
}
// Curva suave (Catmull-Rom → Bézier)
function smooth(P) {
  if (P.length < 2) return '';
  let d = `M${P[0][0].toFixed(1)} ${P[0][1].toFixed(1)}`;
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[i - 1] || P[i], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}
function weightChart(n, cat) {
  const pts = series('peso', es => es[es.length - 1].data.kg, n);
  const vals = pts.filter(p => p.v != null);
  if (vals.length < 2) return '<div class="empty">Apunta tu peso 2 días para ver la curva</div>';
  const W = 340, H = 170, T = 16, B = 22;
  let lo = Math.min(...vals.map(p => p.v), cat || Infinity) - .4, hi = Math.max(...vals.map(p => p.v), cat || -Infinity) + .4;
  const x = i => 8 + i * (W - 16) / (n - 1), y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const P = pts.map((p, i) => p.v == null ? null : [x(i), y(p.v)]).filter(Boolean);
  const line = smooth(P), last = P[P.length - 1], lastV = vals[vals.length - 1].v, firstV = vals[0].v, diff = lastV - firstV;
  const area = `${line}L${last[0]} ${H - B}L${P[0][0]} ${H - B}Z`;
  const ref = cat ? `<line x1="8" x2="${W - 8}" y1="${y(cat)}" y2="${y(cat)}" class="refl"/><text x="${W - 8}" y="${y(cat) - 5}" class="reft" text-anchor="end">${cat}</text>` : '';
  return `<div class="wc-head"><b>${lastV.toFixed(1)}</b><span class="${diff > 0 ? 'up' : 'down'}">${diff > 0 ? '▲' : '▼'} ${Math.abs(diff).toFixed(1)}</span></div>
    <svg class="chart pchart" viewBox="0 0 ${W} ${H}"><defs><linearGradient id="wg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#00d4ff" stop-opacity=".22"/><stop offset="1" stop-color="#00d4ff" stop-opacity="0"/></linearGradient></defs>
    <path d="${area}" fill="url(#wg)" class="parea"/>${ref}
    <path d="${line}" class="pline" pathLength="1"/>
    <circle cx="${last[0]}" cy="${last[1]}" r="9" class="pdot-h"/><circle cx="${last[0]}" cy="${last[1]}" r="4" class="pdot"/>
    <text x="8" y="${H - 4}" class="axt">${fmtShort(pts[0].k)}</text><text x="${W - 8}" y="${H - 4}" class="axt" text-anchor="end">hoy</text></svg>`;
}
function sleepBars() {
  const pts = series('sueno', es => sleepHours(es[es.length - 1].data), 14);
  if (!pts.some(p => p.v)) return '<div class="empty">Sin noches apuntadas</div>';
  const vals = pts.filter(p => p.v).map(p => p.v), avg = vals.reduce((a, b) => a + b) / vals.length;
  return `<div class="wc-head"><b>${avg.toFixed(1)}</b><span class="unit">h de media</span></div>
    <div class="sbars">${pts.map((p, i) => { const h = Math.min(1, (p.v || 0) / 10);
      const c = !p.v ? '' : p.v >= 7.5 ? 'ok' : p.v >= 6.5 ? '' : 'low';
      return `<div class="sb"><i class="${c}" style="--h:${h};--dl:${i * 30}ms"></i></div>`; }).join('')}<div class="sb-ref" style="bottom:80%"></div></div>`;
}
function loadBars() {
  const weeks = Array.from({ length: 8 }, (_, i) => weekLoad(addDays(today(), -7 * (7 - i))));
  if (!weeks.some(Boolean)) return '<div class="empty">Sin entrenos todavía</div>';
  const hi = Math.max(...weeks);
  return `<div class="lbars">${weeks.map((v, i) => `<div class="lb ${i === 7 ? 'now' : ''}"><i style="--h:${v / hi};--dl:${i * 40}ms"></i></div>`).join('')}</div>`;
}
// Medidor semicircular de fatiga con aguja
function acwrGauge(ac) {
  const r = ac.ratio, ang = r == null ? -90 : -90 + Math.max(0, Math.min(2, r)) / 2 * 180;
  const arcP = (a0, a1, cls) => { const p = a => [100 + 80 * Math.cos((a - 180) * Math.PI / 180), 100 + 80 * Math.sin((a - 180) * Math.PI / 180)];
    const [x0, y0] = p(a0), [x1, y1] = p(a1); return `<path class="${cls}" d="M${x0.toFixed(1)} ${y0.toFixed(1)}A80 80 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}"/>`; };
  return `<div class="agauge"><svg viewBox="0 0 200 118">
    ${arcP(0, 72, 'z low')}${arcP(73, 117, 'z ok')}${arcP(118, 135, 'z mid')}${arcP(136, 180, 'z hi')}
    <g class="needle" style="--a:${ang}deg"><line x1="100" y1="100" x2="100" y2="34"/><circle cx="100" cy="100" r="6"/></g>
    </svg><div class="ag-num" style="color:${ac.color}">${r ?? '—'}</div>
    <div class="ag-txt" style="color:${ac.color}">${esc(ac.txt)}</div></div>`;
}

function renderProg() {
  $('#title').textContent = 'Progreso';
  $('#subtitle').textContent = '';
  const s = db.settings, cat = Number(s.categoria) || null;
  const pesoUlt = ofType('peso').sort((a, b) => b.ts - a.ts)[0];
  const kg = pesoUlt?.data.kg;
  const wFrac = !kg ? 0 : !cat ? 1 : kg <= cat ? 1 : Math.max(.05, 1 - (kg - cat) / 5);
  const wCol = !kg ? 'var(--muted)' : !cat || kg <= cat ? 'var(--ok)' : kg - cat > 3 ? 'var(--bad)' : 'var(--warn)';
  const sl = series('sueno', es => sleepHours(es[es.length - 1].data), 7).filter(p => p.v);
  const sAvg = sl.length ? sl.reduce((a, p) => a + p.v, 0) / sl.length : null;
  const ac = acwr(today()), wl = weekLoad(today());
  const tips = weeklyTips();
  $('#view').innerHTML = `
    <div class="prings">
      ${pRing('peso', kg ? kg.toFixed(1) : '--', wFrac, wCol, cat ? (kg > cat ? '+' + (kg - cat).toFixed(1) : 'OK') : 'kg')}
      ${pRing('sueno', sAvg ? sAvg.toFixed(1) : '--', (sAvg || 0) / 8, !sAvg ? 'var(--muted)' : sAvg >= 7.5 ? 'var(--ok)' : sAvg >= 6.5 ? 'var(--c)' : 'var(--warn)', 'h/noche')}
      ${pRing('entreno', wl, ac.ratio ? ac.ratio / 2 : Math.min(1, wl / 2500), ac.ratio ? ac.color : 'var(--c)', '7 días')}
    </div>
    <div class="card">${weekGrid()}</div>
    <div class="card tipcard">${tips.map(t => `<p>${esc(t)}</p>`).join('')}
      <div class="row between"><button class="toggle" id="more">+ detalle</button><button class="pill small round" id="copy">${icon('copiar')}</button></div>
      <div id="rep-wrap" hidden><div class="report" id="rep">${esc(weeklyReport()).replace(/^(\/\/.*|[A-ZÑ]+ )/gm, '<span class="k">$1</span>').replace(/^(» .*)$/gm, '<span class="tip">$1</span>')}</div></div></div>
    <div class="card"><div class="row between"><h2>${icon('peso')}</h2>
      <div class="seg-tog">${[30, 90].map(n => `<button data-r="${n}" class="${progRange === n ? 'on' : ''}">${n}d</button>`).join('')}</div></div>
      <div id="wchart">${weightChart(progRange, cat)}</div></div>
    <div class="card"><h2>${icon('sueno')}</h2>${sleepBars()}</div>
    <div class="card"><h2>${icon('entreno')}</h2>${loadBars()}${acwrGauge(ac)}</div>`;
  document.querySelectorAll('.seg-tog button').forEach(b => b.onclick = () => {
    progRange = Number(b.dataset.r); vib();
    document.querySelectorAll('.seg-tog button').forEach(x => x.classList.toggle('on', x === b));
    $('#wchart').innerHTML = weightChart(progRange, cat);
  });
  $('#more').onclick = e => { const w = $('#rep-wrap'); w.hidden = !w.hidden; e.currentTarget.textContent = w.hidden ? '+ detalle' : '− detalle'; };
  $('#copy').onclick = async () => { try { await navigator.clipboard.writeText($('#rep').textContent); toast('Copiado'); } catch { toast('No se pudo copiar'); } };
}

// ---------- AJUSTES ----------
function renderAjustes() {
  $('#title').textContent = 'Ajustes';
  $('#subtitle').textContent = '';
  const s = db.settings;
  const cats = [60, 63.5, 65, 67, 70, 71, 75];
  $('#view').innerHTML = `
    <div class="card rise" style="--i:0">
      <div class="field"><label>Mi categoría (límite en kg)</label>
        <div class="chips" id="cats">${cats.map(c => `<button class="chip ${Number(s.categoria) === c ? 'on' : ''}" data-c="${c}">${String(c).replace('.', ',')}</button>`).join('')}</div>
        <input type="number" inputmode="decimal" id="cat" value="${s.categoria}" placeholder="Otra…" style="margin-top:8px"></div>
      <div class="field"><label>Próximo combate (opcional)</label><input type="date" id="fight" value="${s.fightDate}"></div>
      ${s.fightDate ? '<button class="pill small" id="nofight">Quitar fecha</button>' : ''}
    </div>
    <div class="card rise" style="--i:1">
      <h2>Copia de seguridad</h2>
      <div class="muted" style="margin-bottom:10px">Tus datos están solo en este móvil. Exporta de vez en cuando y guarda el archivo en iCloud/Drive.</div>
      <div class="row"><button class="pill grow" id="exp">Exportar</button>
        <label class="pill grow" style="text-align:center">Importar<input type="file" accept="application/json,.json" id="imp" hidden></label></div>
    </div>
    <div class="card rise" style="--i:2">
      <h2>Instalar en el iPhone</h2>
      <div class="muted">Abre esta web en Safari → botón Compartir → <b>Añadir a pantalla de inicio</b>. Se abrirá a pantalla completa como una app y funciona sin conexión.</div>
    </div>
    <div class="card rise" style="--i:3"><button class="pill" id="wipe"><span class="danger">Borrar todos los datos</span></button></div>
    <div class="muted" style="text-align:center">Salud · v1</div>`;
  const setCat = v => { s.categoria = v === '' ? '' : Number(v); save(); renderAjustes(); };
  document.querySelectorAll('#cats .chip').forEach(c => c.onclick = () => setCat(Number(s.categoria) === Number(c.dataset.c) ? '' : c.dataset.c));
  $('#cat').onchange = e => setCat(e.target.value);
  $('#fight').onchange = e => { s.fightDate = e.target.value; save(); renderAjustes(); };
  const nf = $('#nofight'); if (nf) nf.onclick = () => { s.fightDate = ''; save(); renderAjustes(); };
  $('#exp').onclick = exportData;
  $('#imp').onchange = importData;
  $('#wipe').onclick = () => {
    if (!confirm('¿Seguro? Se borra todo lo apuntado en este móvil.')) return;
    if (!confirm('Última confirmación: ¿borrar todo?')) return;
    db = structuredClone(DEF); save(); idb.then(d => d.transaction('fotos', 'readwrite').objectStore('fotos').clear()).catch(() => {}); toast('Datos borrados'); render();
  };
}

async function blobToData(b) { return new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); }
async function exportData() {
  const fotos = {};
  for (const e of db.entries) if (e.photo) { const b = await photoGet(e.photo); if (b) fotos[e.photo] = await blobToData(b); }
  const blob = new Blob([JSON.stringify({ app: 'salud', v: 1, exported: new Date().toISOString(), db, fotos })], { type: 'application/json' });
  const name = `salud-${today()}.json`;
  const file = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Copia Salud' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
}
async function importData(ev) {
  const f = ev.target.files[0]; if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    if (j.app !== 'salud' || !j.db?.entries) throw 0;
    if (!confirm(`Importar ${j.db.entries.length} registros? Se sustituyen los datos actuales.`)) return;
    for (const [id, data] of Object.entries(j.fotos || {})) await photoPut(id, await (await fetch(data)).blob());
    db = Object.assign(structuredClone(DEF), j.db); save(); toast('Datos importados'); render();
  } catch { toast('Archivo no válido'); }
}

// ---------- Arranque ----------
// Al volver a la app otro día, la pantalla Hoy salta a la fecha nueva
let lastDay = today();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && today() !== lastDay) { if (viewDate === lastDay) viewDate = today(); lastDay = today(); if (!form) render(true); }
});
try { navigator.storage?.persist?.().catch(() => {}); } catch {}
try { if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {}); } catch {}
render(true);
const clock = () => { const c = $('#clock'); if (c) c.textContent = new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }); };
clock(); setInterval(clock, 15000);
