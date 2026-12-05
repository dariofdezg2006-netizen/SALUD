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
function save() { localStorage.setItem(KEY, JSON.stringify(db)); }
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// Fotos en IndexedDB (localStorage se queda corto)
const idb = new Promise((res, rej) => {
  const r = indexedDB.open('salud-fotos', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('fotos');
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
async function photoPut(id, blob) {
  const d = await idb;
  return new Promise((res, rej) => { const t = d.transaction('fotos', 'readwrite'); t.objectStore('fotos').put(blob, id); t.oncomplete = res; t.onerror = rej; });
}
async function photoGet(id) {
  const d = await idb;
  return new Promise(res => { const q = d.transaction('fotos').objectStore('fotos').get(id); q.onsuccess = () => res(q.result); q.onerror = () => res(null); });
}
async function photoDel(id) {
  const d = await idb;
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

const TYPES = {
  sueno:  { em: '😴', lb: 'Sueño' },
  entreno:{ em: '🥊', lb: 'Entreno' },
  comida: { em: '🍽️', lb: 'Comida' },
  peso:   { em: '⚖️', lb: 'Peso' },
  estado: { em: '🙂', lb: 'Cómo estoy' },
  cabeza: { em: '🧠', lb: 'Cabeza' },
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
    case 'comida': return `${d.momento || ''}${d.desc ? ' · ' + d.desc : ''}${d.calidad ? ' · ' + ['', '🟢 bien', '🟡 normal', '🔴 mal'][d.calidad] : ''}`;
    case 'peso': return `${d.kg} kg${d.ayunas ? ' (ayunas)' : ''}`;
    case 'estado': return `Ánimo ${d.animo || '?'} · Energía ${d.energia || '?'} · Estrés ${d.estres || '?'}${d.manos && d.manos !== 'Bien' ? ' · Manos: ' + d.manos : ''}`;
    case 'cabeza': {
      const s = [...(d.sintomas || []), ...(d.alarmas || [])];
      return s.length ? s.join(', ') : 'Sin síntomas ✅';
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

function setTab(t) {
  tab = t;
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  render();
  window.scrollTo(0, 0);
}
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => setTab(b.dataset.tab));

function render() {
  ({ hoy: renderHoy, historial: renderHist, progreso: renderProg, ajustes: renderAjustes })[tab]();
}

// ---------- HOY ----------
function renderHoy() {
  const k = viewDate, isToday = k === today();
  $('#title').textContent = isToday ? 'Hoy' : fmtShort(k);
  $('#subtitle').innerHTML = `${fmtDay(k)}` + (isToday ? '' : ' · <a href="#" id="go-today" style="color:var(--blue)">volver a hoy</a>');

  const items = byDay(k);
  const has = t => items.some(e => e.type === t);
  const st = t => { const e = items.filter(x => x.type === t).pop(); return e ? summary(e) : 'Toca para apuntar'; };
  const hadSparring = items.some(e => e.type === 'entreno' && (e.data.tipos || []).includes('Sparring'));
  const headAlert = hadSparring && !has('cabeza');
  const comidas = items.filter(e => e.type === 'comida').length;
  const headSymptoms = items.some(e => e.type === 'cabeza' && ((e.data.sintomas || []).length || (e.data.alarmas || []).length));

  const s = db.settings;
  const pesoUlt = ofType('peso').sort((a, b) => b.ts - a.ts)[0];
  const cat = Number(s.categoria);
  let pesoStat = pesoUlt ? `${pesoUlt.data.kg}` : '—';
  let pesoSub = cat && pesoUlt ? (pesoUlt.data.kg - cat > 0 ? `+${(pesoUlt.data.kg - cat).toFixed(1)} sobre ${cat}` : `dentro de ${cat}`) : 'kg';
  const dias = s.fightDate ? daysBetween(today(), s.fightDate) : null;
  const ac = acwr(today());

  const w = db.water[k] || 0;
  $('#view').innerHTML = `
    <div class="stats">
      <div class="stat"><b>${pesoStat}</b><small>${esc(pesoSub)}</small></div>
      <div class="stat"><b>${weekLoad(today())}</b><small>carga 7 días</small></div>
      ${dias !== null && dias >= 0 ? `<div class="stat"><b>${dias}</b><small>días al combate</small></div>` :
        `<div class="stat"><b style="color:${ac.color}">${ac.ratio ?? '—'}</b><small>fatiga (A:C)</small></div>`}
    </div>
    ${headAlert ? `<div class="note">Has hecho sparring hoy. Haz el chequeo de 🧠 Cabeza, son 10 segundos.</div>` : ''}
    <div class="grid">
      ${big('sueno', has('sueno'), st('sueno'))}
      ${big('entreno', has('entreno'), has('entreno') ? items.filter(e => e.type === 'entreno').length + ' sesión(es) · ' + st('entreno') : 'Toca para apuntar')}
      ${big('comida', has('comida'), comidas ? comidas + ' registrada(s)' : 'Foto y listo')}
      ${big('peso', has('peso'), st('peso'))}
      ${big('estado', has('estado'), st('estado'))}
      ${big('cabeza', has('cabeza') && !headSymptoms, has('cabeza') ? st('cabeza') : 'Tras sparring', headAlert || headSymptoms)}
    </div>
    <div class="card water">
      <div><b>💧 Agua</b><div class="glasses">${'💧'.repeat(Math.min(w, 12)) || '<span class="muted">0 vasos</span>'}</div></div>
      <div class="row"><button class="pill small" id="w-sub">−</button><b>${w}</b><button class="pill primary" id="w-add">+ vaso</button></div>
    </div>
    <div class="card">
      <div class="row between"><h2>Registros del día</h2>
        <div class="row"><button class="pill small" id="d-prev">‹</button><button class="pill small" id="d-next" ${isToday ? 'disabled style="opacity:.3"' : ''}>›</button></div>
      </div>
      <div id="day-list">${items.length ? '' : '<div class="muted">Nada apuntado todavía.</div>'}</div>
    </div>`;
  fillEntries($('#day-list'), items);

  document.querySelectorAll('.big').forEach(b => b.onclick = () => openForm(b.dataset.type));
  $('#w-add').onclick = () => { db.water[k] = w + 1; save(); vib(); render(); };
  $('#w-sub').onclick = () => { db.water[k] = Math.max(0, w - 1); save(); render(); };
  $('#d-prev').onclick = () => { viewDate = addDays(viewDate, -1); render(); };
  $('#d-next').onclick = () => { if (!isToday) { viewDate = addDays(viewDate, 1); render(); } };
  const gt = $('#go-today'); if (gt) gt.onclick = ev => { ev.preventDefault(); viewDate = today(); render(); };
}
function big(t, done, st, alert) {
  return `<button class="big ${done ? 'done' : ''} ${alert ? 'alert' : ''}" data-type="${t}">
    <span class="em">${TYPES[t].em}</span><span><div class="lb">${TYPES[t].lb}</div><div class="st">${esc(st)}</div></span></button>`;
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
const field = (label, inner) => `<div class="field"><label>${label}</label>${inner}</div>`;
const photoField = (hint) => field('Foto (opcional)', `
  <label class="photo-btn">📷 <span>${hint}</span><input type="file" accept="image/*" capture="environment" id="ph" hidden></label>
  <div id="ph-prev"></div>`);

function drawForm() {
  const { type, data: d } = form;
  let body = '';
  switch (type) {
    case 'sueno':
      body = `<div class="row">${field('Me acosté', `<input type="time" data-in="acostarse" value="${d.acostarse}">`)}${field('Me levanté', `<input type="time" data-in="levantarse" value="${d.levantarse}">`)}</div>
        <div class="calc">Total: <b id="calc-sleep">${sleepHours(d)} h</b></div><br>
        ${field('¿Qué tal dormiste?', scale('calidad', 5, ['😫', '😕', '😐', '🙂', '😴']))}
        ${field('Notas', `<input type="text" data-in="notas" value="${esc(d.notas)}" placeholder="Me desperté varias veces…">`)}`;
      break;
    case 'entreno': {
      const sp = (d.tipos || []).includes('Sparring');
      body = field('Qué has hecho', chips('tipos', SESIONES, true)) +
        field('Duración total (min)', stepper('minutos', 5)) +
        `<div class="row">${field('Asaltos', `<input type="number" inputmode="numeric" data-in="asaltos" value="${d.asaltos}" placeholder="—">`)}
          ${field('Min/asalto', `<input type="number" inputmode="decimal" data-in="minAsalto" value="${d.minAsalto}">`)}
          ${field('Descanso', `<input type="number" inputmode="decimal" data-in="descanso" value="${d.descanso}">`)}</div>` +
        field('Esfuerzo (RPE): 1 = paseo, 10 = a muerte', scale('rpe', 10)) +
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
        field('¿Cómo de limpia?', scale('calidad', 3, ['🟢 Bien', '🟡 Normal', '🔴 Mal']));
      break;
    case 'peso':
      body = field('Peso (kg)', stepper('kg', 0.1, true)) +
        field('', `<div class="chips"><button type="button" class="chip ${d.ayunas ? 'on' : ''}" id="ayunas">En ayunas</button></div>`) +
        (db.settings.categoria ? `<div class="calc" id="calc-cat"></div><br>` : '') +
        photoField('Foto a la báscula');
      break;
    case 'estado':
      body = field('Ánimo', scale('animo', 5, ['😞', '😕', '😐', '🙂', '😄'])) +
        field('Energía', scale('energia', 5, ['🪫', '1/2', '😐', '⚡', '🔥'])) +
        field('Estrés', scale('estres', 5, ['Nada', 'Poco', 'Algo', 'Mucho', 'A tope'])) +
        field('Agujetas', scale('agujetas', 5, ['0', '1', '2', '3', '4'])) +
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
function keepScroll(fn) { const y = $('#sheet').scrollTop; fn(); $('#sheet').scrollTop = y; }

function updateCalcs() {
  const d = form.data;
  const s = $('#calc-sleep'); if (s) s.textContent = sleepHours(d) + ' h';
  const l = $('#calc-load'); if (l) l.textContent = carga(d);
  const c = $('#calc-cat');
  if (c) { const diff = d.kg - Number(db.settings.categoria); c.innerHTML = diff > 0 ? `<b>${diff.toFixed(1)} kg</b> por encima de ${db.settings.categoria}` : `Dentro de ${db.settings.categoria} kg ✅`; }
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
  save(); closeForm(); render(); toast('Guardado ✅');
}

// ---------- HISTORIAL ----------
function renderHist() {
  $('#title').textContent = 'Historial';
  $('#subtitle').textContent = `${db.entries.length} registros`;
  const days = [...new Set(db.entries.map(e => e.date))].sort().reverse();
  $('#view').innerHTML = days.length ? '' : '<div class="card muted">Aún no hay nada. Empieza desde la pestaña Hoy.</div>';
  days.slice(0, 60).forEach(k => {
    const h = document.createElement('div'); h.className = 'day-h'; h.textContent = fmtDay(k) + (db.water[k] ? ` · 💧${db.water[k]}` : '');
    const c = document.createElement('div'); c.className = 'card';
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
  const W = 340, H = 150, P = 26;
  let lo = Math.min(...vals, ref ?? Infinity), hi = Math.max(...vals, ref ?? -Infinity);
  if (hi - lo < 1) { hi += .5; lo -= .5; }
  const x = i => P + i * (W - P - 6) / (pts.length - 1), y = v => H - 18 - (v - lo) / (hi - lo) * (H - 30);
  let path = '', dots = '';
  pts.forEach((p, i) => { if (p.v == null) return; path += (path ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.v).toFixed(1); dots += `<circle cx="${x(i)}" cy="${y(p.v)}" r="2.5" fill="var(--accent)"/>`; });
  const refL = ref ? `<line x1="${P}" x2="${W - 6}" y1="${y(ref)}" y2="${y(ref)}" stroke="var(--ok)" stroke-dasharray="4 4"/><text x="${W - 8}" y="${y(ref) - 4}" text-anchor="end">${ref}${unit}</text>` : '';
  return `<svg class="chart" viewBox="0 0 ${W} ${H}">
    <text x="2" y="${y(hi) + 4}">${hi.toFixed(1)}</text><text x="2" y="${y(lo) + 4}">${lo.toFixed(1)}</text>
    ${refL}<path d="${path}" fill="none" stroke="var(--accent)" stroke-width="2"/>${dots}
    <text x="${P}" y="${H - 2}">${fmtShort(pts[0].k)}</text><text x="${W - 6}" y="${H - 2}" text-anchor="end">hoy</text></svg>`;
}
function barChart(pts, { ref, color = 'var(--blue)', label = p => '' } = {}) {
  const vals = pts.map(p => p.v || 0);
  if (!vals.some(Boolean)) return '<div class="muted">Sin datos todavía.</div>';
  const W = 340, H = 150, hi = Math.max(...vals, ref || 0) || 1, bw = (W - 10) / pts.length;
  const bars = pts.map((p, i) => { const h = (p.v || 0) / hi * (H - 34); return `<rect x="${5 + i * bw + 2}" y="${H - 18 - h}" width="${bw - 4}" height="${h}" rx="3" fill="${color}"/>` +
    (label(p, i) ? `<text x="${5 + i * bw + bw / 2}" y="${H - 4}" text-anchor="middle">${label(p, i)}</text>` : ''); }).join('');
  const r = ref ? `<line x1="5" x2="${W - 5}" y1="${H - 18 - ref / hi * (H - 34)}" y2="${H - 18 - ref / hi * (H - 34)}" stroke="var(--ok)" stroke-dasharray="4 4"/>` : '';
  return `<svg class="chart" viewBox="0 0 ${W} ${H}">${bars}${r}</svg>`;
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
  L.push(`📅 Semana ${fmtShort(addDays(t, -6))} – ${fmtShort(t)}`);
  L.push(`😴 Sueño: ${a.sueno ? a.sueno.toFixed(1) + ' h/noche' : 'sin datos'} (${a.noches} noches)${b.sueno && a.sueno ? ` · antes ${b.sueno.toFixed(1)} h` : ''}`);
  L.push(`🥊 Entrenos: ${a.sesiones} · carga ${a.carga}${b.carga ? ` (${a.carga >= b.carga ? '+' : ''}${Math.round((a.carga - b.carga) / b.carga * 100)}% vs semana anterior)` : ''}`);
  if (a.sparring) L.push(`🤜 Sparring: ${a.sparring} sesión(es), ${a.duros} dura(s)`);
  if (a.peso) L.push(`⚖️ Peso: ${a.peso} kg${b.peso ? ` (${a.peso - b.peso >= 0 ? '+' : ''}${(a.peso - b.peso).toFixed(1)})` : ''}${db.settings.categoria ? ` · categoría ${db.settings.categoria}` : ''}`);
  if (a.comidas) L.push(`🍽️ Comidas apuntadas: ${a.comidas} (${a.malas} malas, ${a.sinProt} sin proteína)`);
  L.push(`💧 Agua: ${a.agua.toFixed(1)} vasos/día`);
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
  return L.join('\n') + '\n\n💡 ' + tips.join('\n💡 ');
}

function renderProg() {
  $('#title').textContent = 'Progreso';
  $('#subtitle').textContent = 'Últimas semanas';
  const cat = Number(db.settings.categoria) || null;
  const peso = series('peso', es => es[es.length - 1].data.kg, 60);
  const sueno = series('sueno', es => sleepHours(es[es.length - 1].data), 14);
  const weeks = Array.from({ length: 8 }, (_, i) => { const end = addDays(today(), -7 * (7 - i)); return { k: end, v: weekLoad(end) }; });
  const ac = acwr(today());
  $('#view').innerHTML = `
    <div class="card"><div class="row between"><h2>📝 Informe semanal</h2><button class="pill small" id="copy">Copiar</button></div>
      <div class="report" id="rep">${esc(weeklyReport())}</div></div>
    <div class="card"><h2>⚖️ Peso (60 días)</h2>${lineChart(peso, { ref: cat, unit: ' kg' })}
      ${cat ? '<div class="legend">Línea verde: tu categoría</div>' : '<div class="legend">Pon tu categoría en Ajustes para ver la línea objetivo.</div>'}</div>
    <div class="card"><h2>😴 Sueño (14 días)</h2>${barChart(sueno, { ref: 8, color: 'var(--blue)', label: (p, i) => i % 2 ? '' : parseD(p.k).getDate() })}
      <div class="legend">Línea verde: 8 h</div></div>
    <div class="card"><h2>🥊 Carga semanal</h2>${barChart(weeks, { color: 'var(--accent)', label: (p, i) => i === 7 ? 'esta' : '' })}
      <div class="legend">Carga = RPE × minutos, sumada por semana (8 semanas).</div></div>
    <div class="card"><h2>🔋 Fatiga (carga aguda : crónica)</h2>
      <div class="row"><b style="font-size:30px;color:${ac.color}">${ac.ratio ?? '—'}</b><div class="muted grow">${ac.txt}</div></div>
      <div class="legend">Última semana frente a la media del último mes. Entre 0,8 y 1,3 es la zona segura.</div></div>`;
  $('#copy').onclick = async () => { try { await navigator.clipboard.writeText($('#rep').textContent); toast('Copiado'); } catch { toast('No se pudo copiar'); } };
}

// ---------- AJUSTES ----------
function renderAjustes() {
  $('#title').textContent = 'Ajustes';
  $('#subtitle').textContent = '';
  const s = db.settings;
  const cats = [60, 63.5, 65, 67, 70, 71, 75];
  $('#view').innerHTML = `
    <div class="card">
      <div class="field"><label>Mi categoría (límite en kg)</label>
        <div class="chips" id="cats">${cats.map(c => `<button class="chip ${Number(s.categoria) === c ? 'on' : ''}" data-c="${c}">${String(c).replace('.', ',')}</button>`).join('')}</div>
        <input type="number" inputmode="decimal" id="cat" value="${s.categoria}" placeholder="Otra…" style="margin-top:8px"></div>
      <div class="field"><label>Próximo combate (opcional)</label><input type="date" id="fight" value="${s.fightDate}"></div>
      ${s.fightDate ? '<button class="pill small" id="nofight">Quitar fecha</button>' : ''}
    </div>
    <div class="card">
      <h2>Copia de seguridad</h2>
      <div class="muted" style="margin-bottom:10px">Tus datos están solo en este móvil. Exporta de vez en cuando y guarda el archivo en iCloud/Drive.</div>
      <div class="row"><button class="pill grow" id="exp">⬇️ Exportar</button>
        <label class="pill grow" style="text-align:center">⬆️ Importar<input type="file" accept="application/json,.json" id="imp" hidden></label></div>
    </div>
    <div class="card">
      <h2>Instalar en el iPhone</h2>
      <div class="muted">Abre esta web en Safari → botón Compartir → <b>Añadir a pantalla de inicio</b>. Se abrirá a pantalla completa como una app y funciona sin conexión.</div>
    </div>
    <div class="card"><button class="pill" id="wipe"><span class="danger">Borrar todos los datos</span></button></div>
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
    db = structuredClone(DEF); save(); idb.then(d => d.transaction('fotos', 'readwrite').objectStore('fotos').clear()); toast('Datos borrados'); render();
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
    db = Object.assign(structuredClone(DEF), j.db); save(); toast('Importado ✅'); render();
  } catch { toast('Archivo no válido'); }
}

// ---------- Arranque ----------
// Al volver a la app otro día, la pantalla Hoy salta a la fecha nueva
let lastDay = today();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && today() !== lastDay) { if (viewDate === lastDay) viewDate = today(); lastDay = today(); if (!form) render(); }
});
if (navigator.storage?.persist) navigator.storage.persist();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
render();
