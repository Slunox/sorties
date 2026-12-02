// Vue « Mon calendrier » : le mois, les sorties de chaque jour, et une recherche pour en ajouter à la date voulue
// (clic sur un résultat, ou glisser-déposer sur un jour). Les sorties déjà au calendrier se déplacent aussi en
// les glissant sur un autre jour.
//
// Ne fait pas les ajouts elle-même : elle appelle les actions de main.js (ctx), qui s'occupent aussi de Google.
import { PLATFORMS, platInfo } from './platforms.js';
import { esc, today, addDays, fold, load, save } from './util.js';
import * as agenda from './agenda.js';

const $ = sel => document.querySelector(sel);
const POSTER = 'https://image.tmdb.org/t/p/w92';
const MONTH_FMT = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });
const DAY_FMT = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const SHORT_FMT = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const WD_FMT = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' });
const POSTER_BIG = 'https://image.tmdb.org/t/p/w185';
const fmt = (f, iso) => f.format(new Date(iso + 'T12:00:00'));
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

let ctx = null;
let month = today().slice(0, 7); // AAAA-MM affiché (mode mois)
let selected = today(); // jour choisi ; en mode semaine, la semaine qui le contient
// Affichage : 'month' (grille du mois), 'week' (les 7 jours de la semaine), 'day' (un jour). Mémorisé.
const K_MODE = 'sorties.calMode';
let mode = ['month', 'week', 'day'].includes(load(K_MODE, 'month')) ? load(K_MODE, 'month') : 'month';
const monday = d => addDays(d, -((new Date(d + 'T12:00:00').getDay() + 6) % 7));

// ctx : { items() : toutes les sorties ; add(item | entrée manuelle, date) ; move(id, date) ; remove(id) ;
//         needsClick() : vrai si l'action doit venir d'un clic (fenêtre Google à ouvrir) }
export function initCalendar(context) {
  ctx = context;
  $('#calq').addEventListener('input', renderResults);
  $('#cal').addEventListener('click', onClick);
  $('#cal').addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const day = e.target.closest?.('.day');
    const open = e.target.matches?.('[data-open]') && e.target;
    const goday = e.target.matches?.('[data-goday]') && e.target;
    if (open) { e.preventDefault(); openSheet(open.dataset.open); }
    else if (goday) { e.preventDefault(); setMode('day', goday.dataset.goday); }
    else if (day) { e.preventDefault(); select(day.dataset.date); }
  });
  setupDrag();
  setupDialog();
  setupSheet();
  setupSwipe($('#grid'));
  setupSwipe($('#period'));
}

export function renderCalendar() {
  if (!ctx) return;
  renderView();
  renderResults();
}

// Tout sauf les résultats de recherche.
function renderView() {
  for (const b of document.querySelectorAll('#calMode [data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  const isMonth = mode === 'month';
  for (const id of ['#grid', '#calDay', '#calList', '#calNext']) $(id).hidden = !isMonth;
  $('#period').hidden = isMonth;
  if (isMonth) { renderGrid(); renderDay(); renderNext(); } else renderPeriod();
}

function setMode(m, date = selected) {
  mode = m;
  save(K_MODE, m);
  selected = date;
  month = date.slice(0, 7);
  renderView();
}

function select(date) {
  selected = date;
  if (date.slice(0, 7) !== month) month = date.slice(0, 7);
  renderView();
}

// ---------- Mois ----------
function renderGrid() {
  $('#month').textContent = cap(MONTH_FMT.format(new Date(month + '-15T12:00:00')));
  const first = month + '-01';
  const weekday = (new Date(first + 'T12:00:00').getDay() + 6) % 7; // lundi = 0
  const start = addDays(first, -weekday);
  const t = today();
  const byDay = new Map();
  for (const e of agenda.all()) byDay.set(e.date, [...(byDay.get(e.date) || []), e]);
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = addDays(start, i);
    if (i === 35 && d.slice(0, 7) !== month) break; // 5 semaines suffisent
    const list = (byDay.get(d) || []).sort((a, b) => a.title.localeCompare(b.title, 'fr'));
    const cls = ['day', d.slice(0, 7) !== month && 'out', d === t && 'today', d === selected && 'sel', list.length && 'has'].filter(Boolean).join(' ');
    cells.push(`<div class="${cls}" data-date="${d}" role="button" tabindex="0" aria-label="${esc(fmt(DAY_FMT, d))}${list.length ? `, ${list.length} sortie${list.length > 1 ? 's' : ''}` : ''}">
      <span class="num">${+d.slice(8)}</span>
      ${list.slice(0, 3).map(e => `<span class="ev" draggable="true" data-entry="${esc(e.id)}" style="--c:${platInfo(e.platform).color}" title="${esc(e.title)}">${esc(e.title)}</span>`).join('')}
      ${list.length > 3 ? `<span class="plus">+${list.length - 3}</span>` : ''}
    </div>`);
  }
  $('#grid').innerHTML = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'].map(d => `<span class="wd">${d}</span>`).join('') + cells.join('');
}

// ---------- Jour choisi ----------
function renderDay() {
  const list = agenda.onDay(selected).sort((a, b) => a.title.localeCompare(b.title, 'fr'));
  const t = today();
  $('#calDay').textContent = selected === t ? 'Aujourd’hui' : cap(fmt(DAY_FMT, selected));
  $('#calList').innerHTML = list.length ? list.map(e => row(e, false)).join('')
    : `<p class="hint">Rien ce jour-là. Cherche une sortie ci-dessus pour l’ajouter${matchMedia('(pointer: fine)').matches ? ', ou glisse-la sur un jour' : ''}.</p>`;
}

// ---------- Semaine et jour : les jours les uns sous les autres, avec leurs sorties ----------
function renderPeriod() {
  const t = today();
  const days = mode === 'week' ? Array.from({ length: 7 }, (_, i) => addDays(monday(selected), i)) : [selected];
  if (mode === 'week') {
    const [a, b] = [days[0], days[6]];
    const sameMonth = a.slice(0, 7) === b.slice(0, 7);
    $('#month').textContent = `${sameMonth ? +a.slice(8) : fmt(SHORT_FMT, a)} – ${fmt(SHORT_FMT, b)} ${b.slice(0, 4)}`;
  } else {
    $('#month').textContent = cap(fmt(DAY_FMT, selected));
  }
  $('#period').innerHTML = days.map(d => {
    const list = agenda.onDay(d).sort((a, b) => a.title.localeCompare(b.title, 'fr'));
    const label = mode === 'week' ? cap(fmt(DAY_FMT, d)) : (d === t ? 'Aujourd’hui' : '');
    // En semaine, le titre du jour ouvre ce jour.
    const head = mode === 'week'
      ? `<h2 data-goday="${d}" role="button" tabindex="0">${esc(label)}${d === t ? ' <em>Aujourd’hui</em>' : ''} <small>${list.length || ''}</small></h2>`
      : (label ? `<h2>${esc(label)}</h2>` : '');
    const empty = mode === 'day'
      ? `<p class="hint">Rien ce jour-là. Cherche une sortie ci-dessus pour l’ajouter${matchMedia('(pointer: fine)').matches ? ', ou glisse-la ici' : ''}.</p>`
      : '<p class="none">—</p>';
    return `<section class="pday dropzone${d === t ? ' today' : ''}" data-date="${d}">${head}
      ${list.length ? `<div class="clist">${list.map(e => row(e, false)).join('')}</div>` : empty}</section>`;
  }).join('');
}

// Une sortie du calendrier ; un clic dessus ouvre sa fiche (où sont « Changer la date » et « Retirer »).
// withDate : la date en tête (liste « À venir »).
function row(e, withDate) {
  const it = itemOf(e.id);
  const moved = it && it.date !== e.date ? `Sortie le ${fmt(SHORT_FMT, it.date)}` : '';
  const meta = [it?.label, e.network, moved, e.eventId ? '' : 'Sur cet appareil'].filter(Boolean).map(esc).join(' · ');
  const p = platInfo(e.platform);
  return `<div class="crow" data-entry="${esc(e.id)}" data-open="${esc(e.id)}" draggable="true" role="button" tabindex="0">
    ${withDate ? `<span class="when"><b>${esc(fmt(WD_FMT, e.date))}</b>${+e.date.slice(8)}</span>` : ''}
    ${thumb(e)}
    <span class="txt"><span class="badge" style="--c:${p.color}">${esc(p.label)}</span>
      <strong>${esc(e.title)}</strong>${meta ? `<span class="meta">${meta}</span>` : ''}</span>
  </div>`;
}
const itemOf = id => ctx.items().find(it => it.id === id);

// ---------- À venir : les prochaines sorties du calendrier, sans avoir à parcourir les mois ----------
const NEXT_MAX = 30;
function renderNext() {
  const t = today();
  const week = addDays(t, 6);
  const list = agenda.all().filter(e => e.date >= t).sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, 'fr'));
  if (!list.length) {
    $('#calNext').innerHTML = `<h2>À venir</h2><p class="hint">Rien de prévu. Ajoute des sorties depuis la liste ou avec la recherche ci-dessus.</p>`;
    return;
  }
  const soon = list.filter(e => e.date <= week);
  const later = list.filter(e => e.date > week).slice(0, Math.max(0, NEXT_MAX - soon.length));
  const rest = list.length - soon.length - later.length;
  $('#calNext').innerHTML =
    (soon.length ? `<h2>Cette semaine <small>${soon.length}</small></h2><div class="clist">${soon.map(e => row(e, true)).join('')}</div>` : '') +
    (later.length ? `<h2>Plus tard <small>${list.length - soon.length}</small></h2><div class="clist">${later.map(e => row(e, true)).join('')}</div>` : '') +
    (rest > 0 ? `<p class="hint">Et ${rest} autre${rest > 1 ? 's' : ''} : parcours les mois pour les voir.</p>` : '');
}

// ---------- Fiche d'une sortie du calendrier ----------
function openSheet(id) {
  const e = agenda.get(id);
  if (!e) return;
  const it = itemOf(id);
  const p = platInfo(e.platform);
  const img = e.poster ? POSTER_BIG + e.poster : (it?.poster ? POSTER_BIG + it.poster : e.posterUrl || it?.posterUrl);
  const meta = [it?.label, e.network, it?.genres?.slice(0, 3).join(', ')].filter(Boolean).map(esc).join(' · ');
  const now = (it?.now || []).filter(n => n !== p.label);
  const moved = it && it.date !== e.date ? ` · sortie le ${fmt(SHORT_FMT, it.date)}` : '';
  $('#sheetBody').innerHTML = `
    <div class="shead">
      ${img ? `<img src="${esc(img)}" alt="">` : `<span class="noimg">${e.kind === 'film' ? '🎬' : '📺'}</span>`}
      <div class="txt"><span class="badge" style="--c:${p.color}">${esc(p.label)}</span>
        <h3 id="sheetTitle">${esc(e.title)}</h3>${meta ? `<span class="meta">${meta}</span>` : ''}</div>
      <button class="x" data-close aria-label="Fermer">×</button>
    </div>
    <p class="sdate">📅 ${esc(cap(fmt(DAY_FMT, e.date)))}${esc(moved)}${e.eventId ? '' : ' · sur cet appareil'}</p>
    ${it?.original ? `<p class="orig">${esc(it.original)}</p>` : ''}
    ${it ? `<p>${esc(it.overview || 'Pas encore de résumé.')}</p>` : '<p class="hint">Sortie ajoutée à la main.</p>'}
    ${now.length ? `<p class="now">Disponible sur ${now.map(esc).join(', ')}</p>` : ''}
    ${it ? `<p class="links">${it.runtime ? `${Math.floor(it.runtime / 60)} h ${String(it.runtime % 60).padStart(2, '0')} · ` : ''}${it.trailer ? `<a href="https://www.youtube.com/watch?v=${encodeURIComponent(it.trailer)}" target="_blank" rel="noopener">▶ Bande-annonce</a> · ` : ''}<a href="${esc(it.url)}" target="_blank" rel="noopener">Voir la fiche</a></p>` : ''}
    <div class="actions">
      <button class="btn" data-remove="${esc(id)}">Retirer</button>
      <button class="btn primary" data-move="${esc(id)}">Changer la date</button>
    </div>`;
  $('#sheet').showModal();
}

function setupSheet() {
  const sheet = $('#sheet');
  sheet.addEventListener('click', e => {
    if (e.target === sheet || e.target.closest('[data-close]')) return sheet.close();
    const move = e.target.closest('[data-move]');
    const rm = e.target.closest('[data-remove]');
    if (move) { sheet.close(); openDialog({ entry: agenda.get(move.dataset.move) }); }
    if (rm) { sheet.close(); ctx.remove(rm.dataset.remove); }
  });
}

// ---------- Glisser le doigt : mois, semaine ou jour suivant ou précédent ----------
function setupSwipe(grid) {
  let start = null;
  grid.addEventListener('touchstart', e => {
    const t = e.touches[0];
    start = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, at: Date.now() } : null;
  }, { passive: true });
  grid.addEventListener('touchend', e => {
    if (!start) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x, dy = t.clientY - start.y;
    start = null;
    // Un geste franc et plutôt horizontal ; un défilement vertical de la page ne change pas de mois.
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    shift(dx < 0 ? 1 : -1);
  }, { passive: true });
}

function thumb(x) {
  const img = x.poster ? POSTER + x.poster : x.posterUrl;
  return img ? `<img src="${esc(img)}" alt="" loading="lazy">` : `<span class="noimg">${x.kind === 'film' ? '🎬' : '📺'}</span>`;
}

// ---------- Recherche ----------
function renderResults() {
  const raw = $('#calq').value.trim();
  const q = fold(raw);
  if (q.length < 2) { $('#calres').innerHTML = ''; return; }
  const t = today();
  const found = ctx.items()
    .filter(it => fold(it.title).includes(q) || fold(it.original).includes(q))
    .sort((a, b) => (fold(b.title).startsWith(q) - fold(a.title).startsWith(q)) || b.popularity - a.popularity)
    .slice(0, 12);
  $('#calres').innerHTML = found.map(it => {
    const e = agenda.get(it.id);
    const when = `${it.date < t ? 'Sorti' : 'Sort'} le ${fmt(SHORT_FMT, it.date)}`;
    const meta = [it.label, it.network, when].filter(Boolean).map(esc).join(' · ');
    return `<button class="res" data-item="${esc(it.id)}" draggable="true">
      ${thumb(it)}
      <span class="txt"><span class="badge" style="--c:${platInfo(it.platform).color}">${esc(platInfo(it.platform).label)}</span>
        <strong>${esc(it.title)}</strong><span class="meta">${meta}</span>
        ${e ? `<span class="in">Dans ton calendrier le ${esc(fmt(SHORT_FMT, e.date))}</span>` : ''}</span>
    </button>`;
  }).join('') + `<button class="res manual" data-manual><span class="noimg">＋</span><span class="txt"><strong>Ajouter « ${esc(raw)} » à la main</strong>
    <span class="meta">${found.length ? 'Ce n’est pas dans la liste ?' : 'Introuvable dans les sorties de l’appli.'} Choisis la date et la plateforme.</span></span></button>`;
}

// ---------- Clics ----------
function onClick(e) {
  const t = e.target;
  if (t.closest('#prevMonth')) return shift(-1);
  if (t.closest('#nextMonth')) return shift(1);
  if (t.closest('#todayMonth')) return select(today());
  const m = t.closest('[data-mode]');
  if (m) return setMode(m.dataset.mode);
  const goday = t.closest('[data-goday]');
  if (goday) return setMode('day', goday.dataset.goday);
  const move = t.closest('[data-move]');
  if (move) return openDialog({ entry: agenda.get(move.dataset.move) });
  const rm = t.closest('[data-remove]');
  if (rm) return ctx.remove(rm.dataset.remove);
  const res = t.closest('[data-item]');
  if (res) return openDialog({ item: ctx.items().find(it => it.id === res.dataset.item), date: selected });
  if (t.closest('[data-manual]')) return openDialog({ manual: $('#calq').value.trim(), date: selected });
  const open = t.closest('[data-open]');
  if (open) return openSheet(open.dataset.open);
  // Titre dans une case du mois (ordinateur) : sa fiche. Sur téléphone ce sont des pastilles, le clic choisit le jour.
  const ev = t.closest('.ev');
  if (ev && matchMedia('(min-width: 561px)').matches) { select(ev.closest('.day').dataset.date); return openSheet(ev.dataset.entry); }
  const day = t.closest('.day');
  if (day) return select(day.dataset.date);
}

// Mois, semaine ou jour suivant (n = 1) ou précédent (n = -1).
function shift(n) {
  if (mode === 'month') {
    const d = new Date(month + '-15T12:00:00');
    d.setMonth(d.getMonth() + n);
    month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    renderGrid();
  } else {
    selected = addDays(selected, n * (mode === 'week' ? 7 : 1));
    month = selected.slice(0, 7);
    renderPeriod();
  }
  // Petit glissement dans le sens du changement.
  const grid = $(mode === 'month' ? '#grid' : '#period');
  grid.classList.remove('from-left', 'from-right');
  void grid.offsetWidth;
  grid.classList.add(n > 0 ? 'from-right' : 'from-left');
}

// ---------- Glisser-déposer (souris) ----------
function setupDrag() {
  const cal = $('#cal');
  cal.addEventListener('dragstart', e => {
    const src = e.target.closest?.('[data-item], [data-entry]');
    if (!src) return;
    const what = src.dataset.item ? `item:${src.dataset.item}` : `entry:${src.dataset.entry}`;
    e.dataTransfer.setData('text/plain', what);
    e.dataTransfer.effectAllowed = 'copyMove';
    cal.classList.add('dragging');
  });
  cal.addEventListener('dragend', () => { cal.classList.remove('dragging'); clearOver(); });
  cal.addEventListener('dragover', e => {
    const day = e.target.closest?.('.day, .dropzone');
    if (!day) return;
    e.preventDefault();
    if (!day.classList.contains('over')) { clearOver(); day.classList.add('over'); }
  });
  cal.addEventListener('drop', e => {
    const day = e.target.closest?.('.day, .dropzone');
    clearOver();
    if (!day) return;
    e.preventDefault();
    const [kind, ...rest] = e.dataTransfer.getData('text/plain').split(':');
    const id = rest.join(':');
    const date = day.dataset.date;
    selected = date;
    if (kind === 'item') {
      const it = ctx.items().find(x => x.id === id);
      if (!it) return;
      // Un dépôt n'est pas un clic : s'il faut rouvrir la fenêtre Google, on passe par la fenêtre de confirmation.
      if (ctx.needsClick()) openDialog({ item: it, date }); else ctx.add(it, date);
    } else if (kind === 'entry' && agenda.get(id) && agenda.get(id).date !== date) {
      if (ctx.needsClick()) openDialog({ entry: agenda.get(id), date }); else ctx.move(id, date);
    } else renderCalendar();
  });
}
function clearOver() { document.querySelectorAll('.over').forEach(d => d.classList.remove('over')); }

// ---------- Fenêtre d'ajout / de changement de date ----------
// Ouverte aussi depuis la liste des sorties (« Ajouter à une autre date »).
let pending = null;
export function openDialog({ item, entry, manual, date }) {
  if (!ctx) return;
  const dlg = $('#dlg');
  const isManual = manual !== undefined;
  const base = entry || item;
  pending = { item, entry, isManual };
  $('#dlgHead').textContent = entry ? 'Changer la date' : 'Ajouter au calendrier';
  $('#dlgWhat').hidden = isManual;
  $('#dlgManual').hidden = !isManual;
  // Champs cachés désactivés : sinon le titre obligatoire, vide, bloque l'envoi.
  for (const el of $('#dlgManual').querySelectorAll('input, select')) el.disabled = !isManual;
  if (isManual) {
    $('#dlgName').value = manual;
    $('#dlgKind').value = 'serie';
    $('#dlgPlat').value = 'netflix';
  } else {
    const p = platInfo(base.platform);
    $('#dlgWhat').innerHTML = `${thumb(base)}<span class="txt"><span class="badge" style="--c:${p.color}">${esc(p.label)}</span><strong>${esc(base.title)}</strong></span>`;
  }
  const already = item && agenda.get(item.id);
  const start = date || entry?.date || item?.date || today();
  $('#dlgDate').value = start;
  // Raccourcis : aujourd'hui, le jour choisi dans le calendrier, la date de sortie.
  const releaseDate = (item || ctx.items().find(it => it.id === entry?.id))?.date;
  const quick = [['Aujourd’hui', today()], ['Jour choisi', selected], ['Date de sortie', releaseDate]]
    .filter(([, d], i, all) => d && all.findIndex(([, x]) => x === d) === i);
  $('#dlgQuick').innerHTML = quick.map(([l, d]) => `<button type="button" class="chip" data-date="${d}">${l} · ${esc(fmt(SHORT_FMT, d))}</button>`).join('');
  $('#dlgNote').textContent = already ? `Déjà dans ton calendrier le ${fmt(SHORT_FMT, already.date)} : elle sera déplacée.` : '';
  $('#dlgOk').textContent = entry || already ? 'Déplacer' : 'Ajouter';
  dlg.showModal();
}

function setupDialog() {
  const dlg = $('#dlg');
  $('#dlgPlat').innerHTML = [...PLATFORMS, platInfo('other')].map(p => `<option value="${p.key}">${esc(p.label)}</option>`).join('');
  $('#dlgQuick').addEventListener('click', e => {
    const b = e.target.closest('[data-date]');
    if (b) $('#dlgDate').value = b.dataset.date;
  });
  $('#dlgCancel').addEventListener('click', () => dlg.close());
  // Clic sur le fond : ferme.
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  $('#dlgForm').addEventListener('submit', e => {
    e.preventDefault();
    const date = $('#dlgDate').value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !pending) return;
    const { item, entry, isManual } = pending;
    pending = null;
    dlg.close();
    selected = date;
    if (entry || (item && agenda.get(item.id))) ctx.move((entry || item).id, date);
    else if (item) ctx.add(item, date);
    else if (isManual) {
      const title = $('#dlgName').value.trim();
      if (!title) return;
      ctx.add({ id: 'u' + Date.now().toString(36), title, kind: $('#dlgKind').value, platform: $('#dlgPlat').value, manual: true }, date);
      $('#calq').value = '';
    }
  });
}
