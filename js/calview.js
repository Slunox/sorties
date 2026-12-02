// Vue « Mon calendrier » : le mois, les sorties de chaque jour, et une recherche pour en ajouter à la date voulue
// (clic sur un résultat, ou glisser-déposer sur un jour). Les sorties déjà au calendrier se déplacent aussi en
// les glissant sur un autre jour.
//
// Ne fait pas les ajouts elle-même : elle appelle les actions de main.js (ctx), qui s'occupent aussi de Google.
import { PLATFORMS, platInfo } from './platforms.js';
import { esc, today, addDays, fold } from './util.js';
import * as agenda from './agenda.js';

const $ = sel => document.querySelector(sel);
const POSTER = 'https://image.tmdb.org/t/p/w92';
const MONTH_FMT = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });
const DAY_FMT = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const SHORT_FMT = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const fmt = (f, iso) => f.format(new Date(iso + 'T12:00:00'));
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

let ctx = null;
let month = today().slice(0, 7); // AAAA-MM affiché
let selected = today();

// ctx : { items() : toutes les sorties ; add(item | entrée manuelle, date) ; move(id, date) ; remove(id) ;
//         needsClick() : vrai si l'action doit venir d'un clic (fenêtre Google à ouvrir) }
export function initCalendar(context) {
  ctx = context;
  $('#calq').addEventListener('input', renderResults);
  $('#cal').addEventListener('click', onClick);
  $('#cal').addEventListener('keydown', e => {
    const day = e.target.closest?.('.day');
    if (day && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); select(day.dataset.date); }
  });
  setupDrag();
  setupDialog();
}

export function renderCalendar() {
  if (!ctx) return;
  renderGrid();
  renderDay();
  renderResults();
}

function select(date) {
  selected = date;
  if (date.slice(0, 7) !== month) month = date.slice(0, 7);
  renderGrid();
  renderDay();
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
  const items = new Map(ctx.items().map(it => [it.id, it]));
  $('#calList').innerHTML = list.length ? list.map(e => {
    const it = items.get(e.id);
    const moved = it && it.date !== e.date ? `Sortie le ${fmt(SHORT_FMT, it.date)}` : '';
    const meta = [it?.label, e.network, moved, e.eventId ? '' : 'Sur cet appareil'].filter(Boolean).map(esc).join(' · ');
    return `<div class="crow" data-entry="${esc(e.id)}" draggable="true">
      ${thumb(e)}
      <span class="txt"><span class="badge" style="--c:${platInfo(e.platform).color}">${esc(platInfo(e.platform).label)}</span>
        <strong>${esc(e.title)}</strong>${meta ? `<span class="meta">${meta}</span>` : ''}</span>
      <span class="acts"><button class="link" data-move="${esc(e.id)}">Changer la date</button><button class="link" data-remove="${esc(e.id)}">Retirer</button></span>
    </div>`;
  }).join('') : `<p class="hint">Rien ce jour-là. Cherche une sortie ci-dessus pour l’ajouter${matchMedia('(pointer: fine)').matches ? ', ou glisse-la sur un jour' : ''}.</p>`;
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
  if (t.closest('#prevMonth')) return shiftMonth(-1);
  if (t.closest('#nextMonth')) return shiftMonth(1);
  if (t.closest('#todayMonth')) return select(today());
  const move = t.closest('[data-move]');
  if (move) return openDialog({ entry: agenda.get(move.dataset.move) });
  const rm = t.closest('[data-remove]');
  if (rm) return ctx.remove(rm.dataset.remove);
  const res = t.closest('[data-item]');
  if (res) return openDialog({ item: ctx.items().find(it => it.id === res.dataset.item), date: selected });
  if (t.closest('[data-manual]')) return openDialog({ manual: $('#calq').value.trim(), date: selected });
  const day = t.closest('.day');
  if (day) return select(day.dataset.date);
}

function shiftMonth(n) {
  const d = new Date(month + '-15T12:00:00');
  d.setMonth(d.getMonth() + n);
  month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  renderGrid();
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
    const day = e.target.closest?.('.day');
    if (!day) return;
    e.preventDefault();
    if (!day.classList.contains('over')) { clearOver(); day.classList.add('over'); }
  });
  cal.addEventListener('drop', e => {
    const day = e.target.closest?.('.day');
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
function clearOver() { document.querySelectorAll('.day.over').forEach(d => d.classList.remove('over')); }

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
