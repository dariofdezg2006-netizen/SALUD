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
  tab = t;
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  render(true);
  window.scrollTo(0, 0);
}
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => setTab(b.dataset.tab));
document.querySelectorAll('[data-ic]').forEach(e => e.innerHTML = icon(e.dataset.ic));

function render(anim = false) {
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
  $('#subtitle').innerHTML = fmtDay(k) + (dias !== null && dias >= 0 ? ` · <span style="color:var(--warn)">T-${dias}</span>` : '') +
    (isToday ? '' : ' · <a href="#" id="go-today">hoy</a>');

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
      <svg viewBox="0 0 300 300" class="rings">
        <circle class="r-tick spin-cw" cx="150" cy="150" r="146" stroke-dasharray="1 4.1"/>
        <g id="rot-g" transform="rotate(${rot} 150 150)">${segs}${links}</g>
        <circle class="r-thin" cx="150" cy="150" r="126"/>
        <circle class="r-dash spin-ccw" cx="150" cy="150" r="118" stroke-dasharray="22 6 4 6"/>
        <circle class="r-thin" cx="150" cy="150" r="66"/>
        <circle class="r-seg spin-cw2" cx="150" cy="150" r="58" stroke-dasharray="40 8"/>
        <circle class="r-core" cx="150" cy="150" r="46"/>
        <circle class="r-dash spin-ccw" cx="150" cy="150" r="40" stroke-dasharray="2 3"/>
        ${pips}
        <g class="plus"><path d="M150 138v24M138 150h24"/></g>
      </svg>
      <button class="core-hit" id="core" aria-label="Registrar"></button>
      ${ORDER.map((t, i) => `<button class="node ${state(t)}" data-type="${t}" data-i="${i}" aria-label="${TYPES[t].lb}" style="--d:${i * 35}ms">${TYPES[t].em}</button>`).join('')}
    </div>
    <div class="minis">
      ${mini('peso', pesoUlt ? pesoUlt.data.kg : '--', pc)}
      ${mini('sueno', h ?? '--', hc)}
      ${mini('entreno', wl, ac.ratio ? ac.color : 'var(--c)')}
      ${mini('lista', done + '/6', done === 6 ? 'var(--ok)' : 'var(--c)')}
    </div>
    <div class="card water">
      <div class="row"><span class="wi">${icon('agua')}</span>
        <div class="cells">${Array.from({ length: 10 }, (_, j) => `<i class="${j < w ? 'on' : ''}"></i>`).join('')}</div></div>
      <div class="row"><button class="pill small round" id="w-sub">−</button><button class="pill primary round" id="w-add">+</button></div>
    </div>
    <div class="row between">
      <button class="pill small round" id="d-prev">‹</button>
      <button class="toggle" id="show-day">${icon('lista')}<span>${items.length}</span></button>
      <button class="pill small round" id="d-next" ${isToday ? 'disabled style="opacity:.25"' : ''}>›</button>
    </div>
    <div class="card" id="day-list" ${showDay ? '' : 'hidden'} style="margin-top:10px">${items.length ? '' : '<div class="muted">Sin registros.</div>'}</div>`;
  fillEntries($('#day-list'), items);
  placeNodes();
  wireReactor();

  $('#w-add').onclick = () => { db.water[k] = w + 1; save(); vib(); render(); };
  $('#w-sub').onclick = () => { db.water[k] = Math.max(0, w - 1); save(); render(); };
  $('#show-day').onclick = () => { showDay = !showDay; render(); };
  $('#d-prev').onclick = () => { viewDate = addDays(viewDate, -1); render(); };
  $('#d-next').onclick = () => { if (!isToday) { viewDate = addDays(viewDate, 1); render(); } };
  const gt = $('#go-today'); if (gt) gt.onclick = ev => { ev.preventDefault(); viewDate = today(); render(); };
}

// Coloca los iconos alrededor del núcleo (36% del tamaño = radio 108 de 300)
function placeNodes() {
  const r = $('#reactor'); if (!r) return;
  r.querySelectorAll('.node').forEach(n => {
    const a = (-90 + n.dataset.i * 60 + rot) * Math.PI / 180;
    n.style.left = reactorOpen ? `${50 + 36 * Math.cos(a)}%` : '50%';
    n.style.top = reactorOpen ? `${50 + 36 * Math.sin(a)}%` : '50%';
  });
  const g = $('#rot-g'); if (g) g.setAttribute('transform', `rotate(${rot} 150 150)`);
}

// Toca el núcleo para desplegar; arrastra en círculo para girar; toca un icono para registrar
function wireReactor() {
  const r = $('#reactor');
  let down = null;
  const angle = e => { const b = r.getBoundingClientRect(); return Math.atan2(e.clientY - (b.top + b.height / 2), e.clientX - (b.left + b.width / 2)) * 180 / Math.PI; };
  r.onpointerdown = e => { down = { x: e.clientX, y: e.clientY, a: angle(e), rot, target: e.target, moved: false }; };
  r.onpointermove = e => {
    if (!down || !reactorOpen) return;
    if (!down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) { down.moved = true; r.classList.add('dragging'); try { r.setPointerCapture(e.pointerId); } catch {} }
    if (down.moved) { let d = angle(e) - down.a; rot = down.rot + d; placeNodes(); }
  };
  const up = () => {
    if (!down) return;
    const d = down; down = null; r.classList.remove('dragging');
    if (d.moved) return;
    const node = d.target.closest && d.target.closest('.node');
    if (node && reactorOpen) { vib(); openForm(node.dataset.type); return; }
    if (d.target.closest && d.target.closest('#core')) { reactorOpen = !reactorOpen; vib(); r.classList.toggle('open', reactorOpen); placeNodes(); }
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
    div.onclick = () => openForm(e.type, e);
    el.appendChild(div);
  });
}

// ---------- Formularios (hoja inferior) ----------
let form = null; // {type, data, photoBlob, photoId, editing}

function openForm(type, entry) {
  const data = entry ? structuredClone(entry.data) : defaults(type);
  form = { type, data, editing: entry, photoId: entry?.photo || null, photoBlob: null, removePhoto: false };
  $('#sheet').classList.remove('static');
  drawForm();
  $('#sheet-bg').hidden = false; $('#sheet').hidden = false;
  $('#sheet').scrollTop = 0;
}
function closeForm() { $('#sheet-bg').hidden = true; $('#sheet').hidden = true; form = null; }
$('#sheet-bg').onclick = closeForm;

function defaults(type) {
  const prev = t => ofType(t).sort((a, b) => b.ts - a.ts)[0]?.data;
  switch (type) {
    case 'sueno': { const p = prev('sueno'); return { acostarse: p?.acostarse || '23:30', levantarse: p?.levantarse || '07:30', calidad: 0 }; }
    case 'entreno': return { tipos: [], minutos: 60, asaltos: '', minAsalto: 3, descanso: 1, rpe: 0, intensidad: '', golpesCabeza: '', companero: '', notas: '' };
    case 'comida': { const h = new Date().getHours(); return { momento: h < 11 ? 'Desayuno' : h < 16 ? 'Comida' : h < 19 ? 'Merienda' : 'Cena', desc: '', proteina: '', calidad: 0 }; }
    case 'peso': { const p = prev('peso'); return { kg: p?.kg || 70, ayunas: new Date().getHours() < 12 }; }
    case 'estado': return { animo: 0, energia: 0, estres: 0, agujetas: 0, manos: 'Bien', molestias: '' };
    case 'cabeza': return { sintomas: [], alarmas: [], notas: '' };
  }
}

const chips = (key, opts, multi) => `<div class="chips" data-key="${key}" data-multi="${multi ? 1 : 0}">${opts.map(o =>
  `<button type="button" class="chip ${(multi ? (form.data[key] || []).includes(o) : form.data[key] === o) ? 'on' : ''}" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
const scale = (key, n = 5, labels) => `<div class="chips scale" data-key="${key}" data-num="1">${Array.from({ length: n }, (_, i) => i + 1).map(v =>
  `<button type="button" class="chip ${form.data[key] === v ? 'on' : ''}" data-v="${v}">${labels ? labels[v - 1] : v}</button>`).join('')}</div>`;
const cap = (a, b) => `<div class="scale-cap"><span>${a}</span><span>${b}</span></div>`;
const field = (label, inner) => `<div class="field"><label>${label}</label>${inner}</div>`;
const photoField = (hint) => field('Foto (opcional)', `
  <label class="photo-btn">${icon('camara')} <span>${hint}</span><input type="file" accept="image/*" capture="environment" id="ph" hidden></label>
  <div id="ph-prev"></div>`);

function drawForm() {
  const { type, data: d } = form;
  let body = '';
  switch (type) {
    case 'sueno':
      body = `<div class="row">${field('Me acosté', `<input type="time" data-in="acostarse" value="${d.acostarse}">`)}${field('Me levanté', `<input type="time" data-in="levantarse" value="${d.levantarse}">`)}</div>
        <div class="calc">Total: <b id="calc-sleep">${sleepHours(d)} h</b></div><br>
        ${field('¿Qué tal dormiste?', scale('calidad', 5) + cap('Fatal', 'Perfecto'))}
        ${field('Notas', `<input type="text" data-in="notas" value="${esc(d.notas)}" placeholder="Me desperté varias veces…">`)}`;
      break;
    case 'entreno': {
      const sp = (d.tipos || []).includes('Sparring');
      body = field('Qué has hecho', chips('tipos', SESIONES, true)) +
        field('Duración total (min)', stepper('minutos', 5)) +
        `<div class="row">${field('Asaltos', `<input type="number" inputmode="numeric" data-in="asaltos" value="${d.asaltos}" placeholder="—">`)}
          ${field('Min/asalto', `<input type="number" inputmode="decimal" data-in="minAsalto" value="${d.minAsalto}">`)}
          ${field('Descanso', `<input type="number" inputmode="decimal" data-in="descanso" value="${d.descanso}">`)}</div>` +
        field('Esfuerzo (RPE)', scale('rpe', 10) + cap('Paseo', 'A muerte')) +
        `<div class="calc">Carga de la sesión: <b id="calc-load">${carga(d)}</b> (RPE × minutos)</div><br>` +
        (sp ? `<div class="card" style="background:var(--card2)">
          ${field('Sparring: intensidad', chips('intensidad', ['Suave', 'Media', 'Dura']))}
          ${field('Golpes recibidos en la cabeza', chips('golpesCabeza', ['Pocos', 'Algunos', 'Muchos']))}
          ${field('Compañero', `<input type="text" data-in="companero" value="${esc(d.companero)}" placeholder="Nombre / peso">`)}</div>` : '') +
        field('Notas técnicas', `<textarea data-in="notas" placeholder="Qué salió bien, qué corregir…">${esc(d.notas)}</textarea>`) +
        photoField('Foto de la pizarra / app del gym');
      break;
    }
    case 'comida':
      body = photoField('Hacer foto al plato') +
        field('Momento', chips('momento', MOMENTOS)) +
        field('Qué era (opcional)', `<input type="text" data-in="desc" value="${esc(d.desc)}" placeholder="Pollo con arroz…">`) +
        field('¿Llevaba proteína?', chips('proteina', ['Sí', 'Poca', 'No'])) +
        field('¿Cómo de limpia?', scale('calidad', 3, ['Limpia', 'Normal', 'Mala']));
      break;
    case 'peso':
      body = field('Peso (kg)', stepper('kg', 0.1, true)) +
        field('', `<div class="chips"><button type="button" class="chip ${d.ayunas ? 'on' : ''}" id="ayunas">En ayunas</button></div>`) +
        (db.settings.categoria ? `<div class="calc" id="calc-cat"></div><br>` : '') +
        photoField('Foto a la báscula');
      break;
    case 'estado':
      body = field('Ánimo', scale('animo', 5) + cap('Hundido', 'A tope')) +
        field('Energía', scale('energia', 5) + cap('Vacío', 'Lleno')) +
        field('Estrés', scale('estres', 5) + cap('Nada', 'Máximo')) +
        field('Agujetas', scale('agujetas', 5) + cap('Ninguna', 'Muchas')) +
        field('Manos / nudillos', chips('manos', ['Bien', 'Molestia', 'Dolor'])) +
        field('Molestias (zona)', `<input type="text" data-in="molestias" value="${esc(d.molestias)}" placeholder="Hombro dcho., costillas…">`);
      break;
    case 'cabeza':
      body = `<div class="muted" style="margin-bottom:12px">Marca lo que notes ahora o desde el último sparring. Si no notas nada, guarda sin marcar.</div>` +
        field('Síntomas', chips('sintomas', SINTOMAS, true)) +
        field('Señales de alarma', chips('alarmas', ALARMAS, true)) +
        `<div id="head-msg"></div>` +
        field('Notas', `<input type="text" data-in="notas" value="${esc(d.notas)}">`);
      break;
  }
  $('#sheet').innerHTML = `<div class="grab"></div>
    <h2>${TYPES[type].em} ${TYPES[type].lb}</h2>${body}
    <div class="actions">
      ${form.editing ? '<button class="pill" id="f-del" style="flex:0 0 auto"><span class="danger">Borrar</span></button>' : ''}
      <button class="pill" id="f-cancel">Cancelar</button><button class="pill primary" id="f-save">Guardar</button>
    </div>`;
  wireForm();
}

function stepper(key, step, decimal) {
  return `<div class="stepper"><button type="button" data-step="${key}" data-d="${-step}">−</button>
    <input class="bigin" type="number" inputmode="${decimal ? 'decimal' : 'numeric'}" step="${step}" data-in="${key}" value="${form.data[key]}">
    <button type="button" data-step="${key}" data-d="${step}">+</button></div>`;
}

function wireForm() {
  const sh = $('#sheet'), d = form.data;
  sh.querySelectorAll('.chips[data-key]').forEach(g => {
    g.querySelectorAll('.chip').forEach(c => c.onclick = () => {
      const k = g.dataset.key, v = g.dataset.num === '1' ? Number(c.dataset.v) : c.dataset.v;
      if (g.dataset.multi === '1') {
        const a = d[k] || (d[k] = []);
        a.includes(v) ? a.splice(a.indexOf(v), 1) : a.push(v);
      } else d[k] = d[k] === v ? (typeof v === 'number' ? 0 : '') : v;
      vib();
      if (k === 'tipos') { keepScroll(drawForm); return; }
      g.querySelectorAll('.chip').forEach(x => {
        const xv = g.dataset.num === '1' ? Number(x.dataset.v) : x.dataset.v;
        x.classList.toggle('on', g.dataset.multi === '1' ? d[k].includes(xv) : d[k] === xv);
      });
      updateCalcs();
    });
  });
  sh.querySelectorAll('[data-in]').forEach(i => i.oninput = () => {
    d[i.dataset.in] = i.type === 'number' ? (i.value === '' ? '' : Number(i.value)) : i.value;
    if (form.type === 'entreno' && (i.dataset.in === 'asaltos' || i.dataset.in === 'minAsalto' || i.dataset.in === 'descanso') && d.asaltos) {
      d.minutos = Math.round(d.asaltos * (Number(d.minAsalto) || 0) + Math.max(0, d.asaltos - 1) * (Number(d.descanso) || 0));
      const m = sh.querySelector('[data-in=minutos]'); if (m) m.value = d.minutos;
    }
    updateCalcs();
  });
  sh.querySelectorAll('[data-step]').forEach(b => b.onclick = () => {
    const k = b.dataset.step; d[k] = Math.max(0, Math.round(((Number(d[k]) || 0) + Number(b.dataset.d)) * 10) / 10);
    sh.querySelector(`[data-in=${k}]`).value = d[k]; vib(); updateCalcs();
  });
  const ay = $('#ayunas'); if (ay) ay.onclick = () => { d.ayunas = !d.ayunas; ay.classList.toggle('on', d.ayunas); };
  const ph = $('#ph');
  if (ph) {
    ph.onchange = async () => {
      if (!ph.files[0]) return;
      form.photoBlob = await shrink(ph.files[0]); form.removePhoto = false;
      showPrev(URL.createObjectURL(form.photoBlob));
    };
    if (form.photoId && !form.removePhoto) photoGet(form.photoId).then(b => b && showPrev(URL.createObjectURL(b)));
    else if (form.photoBlob) showPrev(URL.createObjectURL(form.photoBlob));
  }
  $('#f-cancel').onclick = closeForm;
  $('#f-save').onclick = saveForm;
  const del = $('#f-del');
  if (del) del.onclick = () => {
    if (!confirm('¿Borrar este registro?')) return;
    const e = form.editing; if (e.photo) photoDel(e.photo);
    db.entries = db.entries.filter(x => x.id !== e.id); save(); closeForm(); render(); toast('Borrado');
  };
  updateCalcs();
}
function showPrev(url) {
  $('#ph-prev').innerHTML = `<img class="photo-prev" src="${url}"><button type="button" class="pill small" id="ph-x" style="margin-top:6px">Quitar foto</button>`;
  $('#ph-x').onclick = () => { form.photoBlob = null; form.removePhoto = true; $('#ph-prev').innerHTML = ''; };
}
function keepScroll(fn) { $('#sheet').classList.add('static'); const y = $('#sheet').scrollTop; fn(); $('#sheet').scrollTop = y; }

function updateCalcs() {
  const d = form.data;
  const s = $('#calc-sleep'); if (s) s.textContent = sleepHours(d) + ' h';
  const l = $('#calc-load'); if (l) l.textContent = carga(d);
  const c = $('#calc-cat');
  if (c) { const diff = d.kg - Number(db.settings.categoria); c.innerHTML = diff > 0 ? `<b>${diff.toFixed(1)} kg</b> por encima de ${db.settings.categoria}` : `Dentro de ${db.settings.categoria} kg`; }
  const h = $('#head-msg');
  if (h) {
    h.innerHTML = d.alarmas.length ? `<div class="note red"><b>Ve a urgencias o llama al 112.</b> Estas señales tras un golpe en la cabeza hay que mirarlas ya. No conduzcas y no te quedes solo.</div>`
      : d.sintomas.length ? `<div class="note">Con síntomas, nada de sparring ni golpes en la cabeza hasta estar totalmente bien, y coméntalo con un médico antes de volver. Vuelve a hacer el chequeo mañana.</div>`
      : '';
  }
}

async function saveForm() {
  const f = form, d = f.data;
  if (f.type === 'peso' && !(d.kg > 20)) return toast('Pon un peso válido');
  if (f.type === 'entreno' && !d.tipos.length) return toast('Elige qué has hecho');
  let photo = f.photoId;
  if (f.removePhoto && photo) { photoDel(photo); photo = null; }
  if (f.photoBlob) { if (photo) photoDel(photo); photo = uid(); await photoPut(photo, f.photoBlob); }
  if (f.editing) {
    Object.assign(f.editing, { data: d, photo });
  } else {
    const date = viewDate;
    const now = new Date(), ts = date === today() ? now.getTime() : parseD(date).setHours(now.getHours(), now.getMinutes());
    db.entries.push({ id: uid(), type: f.type, date, ts, data: d, photo });
  }
  save(); closeForm(); render(); toast('Registro guardado');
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

function renderProg() {
  $('#title').textContent = 'Progreso';
  $('#subtitle').textContent = '';
  const cat = Number(db.settings.categoria) || null;
  const peso = series('peso', es => es[es.length - 1].data.kg, 60);
  const sueno = series('sueno', es => sleepHours(es[es.length - 1].data), 14);
  const weeks = Array.from({ length: 8 }, (_, i) => { const end = addDays(today(), -7 * (7 - i)); return { k: end, v: weekLoad(end) }; });
  const ac = acwr(today());
  $('#view').innerHTML = `
    <div class="card rise" style="--i:0"><div class="row between"><h2>${icon('estado')}</h2><button class="pill small round" id="copy">${icon('copiar')}</button></div>
      <div class="tips">${weeklyTips().map(t => `<p>${esc(t)}</p>`).join('')}</div>
      <button class="toggle" id="more">+ detalle</button><div id="rep-wrap" hidden>
      <div class="report" id="rep">${esc(weeklyReport()).replace(/^(\/\/.*|[A-ZÑ]+ )/gm, '<span class="k">$1</span>').replace(/^(» .*)$/gm, '<span class="tip">$1</span>')}</div></div></div>
    <div class="card rise" style="--i:1"><h2>${icon('peso')}</h2>${lineChart(peso, { ref: cat, unit: ' kg' })}</div>
    <div class="card rise" style="--i:2"><h2>${icon('sueno')}</h2>${barChart(sueno, { ref: 8, color: 'var(--c2)', label: (p, i) => i === 13 ? 'hoy' : '' })}</div>
    <div class="card rise" style="--i:3"><h2>${icon('entreno')}</h2>${barChart(weeks, { color: 'var(--c)', label: (p, i) => i === 7 ? 'esta' : '' })}</div>
    <div class="card rise" style="--i:4"><h2>${icon('bateria')}</h2>
      <div class="row"><b class="big-num" style="color:${ac.color};text-shadow:0 0 12px ${ac.color}">${ac.ratio ?? '—'}</b><div class="muted grow">${ac.txt}</div></div>
      </div>`;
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
