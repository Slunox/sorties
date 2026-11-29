// Point d'entrée : chargement des sorties, filtres, affichage et ajout à l'agenda.
import { PLATFORMS, PLATFORM } from './platforms.js';
import { esc, today, addDays, dayTitle, load, save, fold } from './util.js';
import * as cal from './calendar.js';
import { CONFIG } from './config.js';

const $ = sel => document.querySelector(sel);
const K_FILTERS = 'sorties.filters';
const K_ADDED = 'sorties.added';

// when : 'upcoming' (à venir) ou 'past' (déjà sortis). Non mémorisé : l'appli s'ouvre toujours sur « À venir ».
const DEFAULT_FILTERS = { type: 'all', when: 'upcoming', days: 30, platforms: [], genres: [], q: '', onlyAdded: false };
let filters = { ...DEFAULT_FILTERS, ...load(K_FILTERS, {}), q: '', when: 'upcoming' };
// Sorties ajoutées : id de la sortie -> id de l'événement Google (ou 'link' en mode sans connexion).
let added = load(K_ADDED, {});
let data = null;
let open = null; // sortie dépliée
let busy = new Set(); // sorties en cours d'ajout ou de retrait

const POSTER = 'https://image.tmdb.org/t/p/w185';

// ---------- Données ----------
async function loadData() {
  try {
    // Même requête que le <link rel="preload"> de la page, pour en reprendre le téléchargement.
    const res = await fetch('data/releases.json');
    if (!res.ok) throw new Error(res.status);
    data = await res.json();
  } catch {
    $('#list').innerHTML = `<p class="empty">Impossible de charger les sorties. Vérifie ta connexion et réessaie.</p>`;
    return;
  }
  renderFilters();
  render();
}

function visibleItems() {
  const t = today();
  const past = filters.when === 'past';
  const from = past ? addDays(t, -filters.days) : t;
  const to = past ? addDays(t, -1) : addDays(t, filters.days);
  const q = fold(filters.q.trim());
  const list = data.items.filter(it =>
    it.date >= from && it.date <= to &&
    (filters.type === 'all' || it.kind === filters.type) &&
    (!filters.platforms.length || filters.platforms.includes(it.platform)) &&
    (!filters.genres.length || it.genres.some(g => filters.genres.includes(g))) &&
    (!filters.onlyAdded || added[it.id]) &&
    (!q || fold(it.title).includes(q) || fold(it.original).includes(q))
  );
  // Déjà sortis : du plus récent au plus ancien (les plus connus d'abord dans chaque journée, comme à venir).
  return past ? list.sort((a, b) => b.date.localeCompare(a.date) || b.popularity - a.popularity) : list;
}

// ---------- Filtres ----------
function renderFilters() {
  $('#type').innerHTML = [['all', 'Tout'], ['film', 'Films'], ['serie', 'Séries']]
    .map(([v, l]) => `<button data-type="${v}" aria-pressed="${filters.type === v}">${l}</button>`).join('');
  $('#when').innerHTML = [['upcoming', 'À venir'], ['past', 'Déjà sortis']]
    .map(([v, l]) => `<button data-when="${v}" aria-pressed="${filters.when === v}">${l}</button>`).join('');
  $('#days').innerHTML = [[7, '7 jours'], [30, '1 mois'], [90, '3 mois']]
    .map(([v, l]) => `<button data-days="${v}" aria-pressed="${filters.days === v}">${l}</button>`).join('');
  $('#platforms').innerHTML = PLATFORMS
    .map(p => `<button class="chip" data-platform="${p.key}" aria-pressed="${filters.platforms.includes(p.key)}" style="--c:${p.color}"><i></i>${esc(p.label)}</button>`).join('');
  const genres = [...new Set(data.items.flatMap(it => it.genres))].sort((a, b) => a.localeCompare(b, 'fr'));
  $('#genres').innerHTML = genres
    .map(g => `<button class="chip" data-genre="${esc(g)}" aria-pressed="${filters.genres.includes(g)}">${esc(g)}</button>`).join('');
  $('#onlyAdded').checked = filters.onlyAdded;
  const n = filters.genres.length + (filters.onlyAdded ? 1 : 0);
  $('#more').textContent = n ? `Filtres (${n})` : 'Filtres';
  $('#more').classList.toggle('on', n > 0);
  $('#reset').hidden = JSON.stringify({ ...filters, q: '' }) === JSON.stringify(DEFAULT_FILTERS);
}

function setFilters(patch) {
  filters = { ...filters, ...patch };
  save(K_FILTERS, { ...filters, q: '', when: undefined });
  renderFilters();
  render();
}
const toggle = (list, v) => list.includes(v) ? list.filter(x => x !== v) : [...list, v];

// ---------- Liste ----------
function card(it) {
  const p = PLATFORM[it.platform];
  const img = it.poster ? POSTER + it.poster : it.posterUrl;
  const state = busy.has(it.id) ? 'busy' : added[it.id] ? 'added' : '';
  const meta = [it.label, it.network, it.genres.slice(0, 2).join(', ')].filter(Boolean).map(esc).join(' · ');
  const isOpen = open === it.id;
  // Où le voir maintenant, sans répéter la plateforme de la sortie elle-même.
  const now = (it.now || []).filter(n => n !== p.label);
  return `<article class="card${isOpen ? ' open' : ''}" data-id="${esc(it.id)}">
    <button class="main" data-toggle aria-expanded="${isOpen}">
      ${img ? `<img src="${esc(img)}" alt="" loading="lazy" crossorigin="anonymous">` : `<span class="noimg">${it.kind === 'film' ? '🎬' : '📺'}</span>`}
      <span class="txt">
        <span class="badge" style="--c:${p.color}">${esc(p.label)}</span>
        <strong>${esc(it.title)}</strong>
        <span class="meta">${meta}</span>
      </span>
    </button>
    <button class="add ${state}" data-add title="${state === 'added' ? 'Retirer de l’agenda' : 'Ajouter à l’agenda'}" aria-label="${state === 'added' ? 'Retirer de l’agenda' : 'Ajouter à l’agenda'}">
      ${state === 'added' ? ICON_CHECK : state === 'busy' ? '<span class="spin"></span>' : ICON_ADD}
    </button>
    ${isOpen ? `<div class="more">
      ${it.original ? `<p class="orig">${esc(it.original)}</p>` : ''}
      <p>${esc(it.overview || 'Pas encore de résumé.')}</p>
      ${now.length ? `<p class="now">Disponible sur ${now.map(esc).join(', ')}</p>` : ''}
      <p class="links">${it.runtime ? `${Math.floor(it.runtime / 60)} h ${String(it.runtime % 60).padStart(2, '0')} · ` : ''}${it.trailer ? `<a href="https://www.youtube.com/watch?v=${encodeURIComponent(it.trailer)}" target="_blank" rel="noopener">▶ Bande-annonce</a> · ` : ''}<a href="${esc(it.url)}" target="_blank" rel="noopener">Voir la fiche</a></p>
    </div>` : ''}
  </article>`;
}

const ICON_ADD = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4M12 12.5v5M9.5 15h5"/></svg>';
const ICON_CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4M9 15l2 2 4-4"/></svg>';

function render() {
  if (!data) return;
  const items = visibleItems();
  if (!items.length) {
    $('#list').innerHTML = `<p class="empty">${filters.onlyAdded ? 'Aucune sortie ajoutée à l’agenda pour cette période.' : 'Aucune sortie ne correspond à ces filtres.'}</p>`;
  } else {
    const days = new Map();
    for (const it of items) days.set(it.date, [...(days.get(it.date) || []), it]);
    $('#list').innerHTML = [...days].map(([d, list]) =>
      `<section><h2>${esc(dayTitle(d))} <small>${list.length}</small></h2>${list.map(card).join('')}</section>`).join('');
  }
  $('#count').textContent = `${items.length} sortie${items.length > 1 ? 's' : ''}`;
  const when = new Date(data.generated).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
  $('#updated').textContent = `Mis à jour le ${when}`;
  // La mise à jour de la nuit a échoué plusieurs fois : on le dit plutôt que de montrer une liste périmée sans prévenir.
  const stale = Date.now() - new Date(data.generated) > 2 * 864e5;
  $('#stale').hidden = !stale;
  if (stale) $('#stale').textContent = `Sorties du ${when}, pas à jour : de nouvelles sorties peuvent manquer.`;
}

function refreshCard(id) {
  const el = document.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
  const it = data.items.find(x => x.id === id);
  if (el && it) el.outerHTML = card(it);
}

// ---------- Agenda ----------
function toast(msg, isError) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = isError ? 'show err' : 'show';
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.className = ''; }, 3500);
}

async function onAdd(it) {
  if (busy.has(it.id)) return;
  if (!cal.apiMode()) {
    // Sans connexion Google : Google Agenda s'ouvre avec l'événement prérempli.
    window.open(cal.templateUrl(it), '_blank', 'noopener');
    added = { ...added, [it.id]: 'link' };
    save(K_ADDED, added);
    refreshCard(it.id);
    return;
  }
  const eventId = added[it.id];
  if (eventId && eventId !== 'link' && !confirm(`Retirer « ${it.title} » de l’agenda ?`)) return;
  busy.add(it.id);
  refreshCard(it.id);
  try {
    if (eventId && eventId !== 'link') {
      await cal.removeEvent(eventId);
      const { [it.id]: _, ...rest } = added;
      added = rest;
      toast('Retiré de l’agenda');
    } else {
      added = { ...added, [it.id]: await cal.addEvent(it) };
      toast(`Ajouté à « ${CONFIG.calendarName} »`);
    }
    save(K_ADDED, added);
  } catch (e) {
    toast(e.message || 'Échec de l’ajout', true);
  } finally {
    busy.delete(it.id);
    // « Seulement les sorties ajoutées » : une sortie retirée quitte la liste.
    if (filters.onlyAdded && !added[it.id]) render(); else refreshCard(it.id);
    renderAccount();
  }
}

// Remet les boutons d'accord avec l'agenda : sorties ajoutées depuis un autre appareil, ou supprimées
// directement dans Google Agenda. Une sortie en cours d'ajout ou de retrait garde son état.
async function syncAdded() {
  try {
    const remote = await cal.listAdded({ silent: true });
    const pending = Object.fromEntries(Object.entries(added).filter(([id]) => busy.has(id)));
    added = { ...remote, ...pending };
    save(K_ADDED, added);
    render();
  } catch { /* on garde ce que l'on sait */ }
}
cal.whenConnected(syncAdded);

function renderAccount() {
  const b = $('#account');
  if (!cal.apiMode()) { b.hidden = true; return; }
  b.hidden = false;
  const on = cal.isConnected() || cal.hasConsented();
  b.textContent = on ? 'Agenda connecté' : 'Connecter Google Agenda';
  b.classList.toggle('on', on);
}

// ---------- Événements ----------
document.addEventListener('click', e => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.type) setFilters({ type: t.dataset.type });
  else if (t.dataset.when) { setFilters({ when: t.dataset.when }); window.scrollTo(0, 0); }
  else if (t.dataset.days) setFilters({ days: +t.dataset.days });
  else if (t.dataset.platform) setFilters({ platforms: toggle(filters.platforms, t.dataset.platform) });
  else if (t.dataset.genre) setFilters({ genres: toggle(filters.genres, t.dataset.genre) });
  else if (t.id === 'more') $('#panel').hidden = !$('#panel').hidden;
  else if (t.id === 'reset') { $('#q').value = ''; setFilters({ ...DEFAULT_FILTERS }); }
  else if (t.id === 'account') {
    // Déjà autorisé mais connexion expirée : le clic reconnecte (et relit l'agenda).
    if (cal.isConnected()) {
      if (confirm('Déconnecter Google Agenda ? Les sorties déjà ajoutées restent dans ton agenda.')) { cal.disconnect(); renderAccount(); }
    } else {
      cal.connect().then(() => toast('Google Agenda connecté'), err => toast(err.message, true)).finally(renderAccount);
    }
  } else if (t.dataset.toggle !== undefined || t.dataset.add !== undefined) {
    const id = t.closest('.card').dataset.id;
    const it = data.items.find(x => x.id === id);
    if (t.dataset.add !== undefined) onAdd(it);
    else { const prev = open; open = open === id ? null : id; if (prev) refreshCard(prev); refreshCard(id); }
  }
});
// Recherche : la liste est redessinée une fois la frappe posée, pas à chaque lettre.
let searchTimer;
$('#q').addEventListener('input', e => {
  filters.q = e.target.value;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(render, 150);
});
$('#onlyAdded').addEventListener('change', e => setFilters({ onlyAdded: e.target.checked }));

renderAccount();
cal.preload()?.catch(() => {});
loadData();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
