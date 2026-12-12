// Tirage au sort : un film ou une série à regarder maintenant, parmi le catalogue des plateformes suivies
// (data/catalog.json, préparé chaque nuit). « Déjà vu » le met de côté pour les tirages suivants.
import { PLATFORMS, PLATFORM } from './platforms.js';
import { esc, load, save } from './util.js';

const $ = sel => document.querySelector(sel);
const K_FILTERS = 'sorties.draw';
const K_SEEN = 'sorties.seen';
const POSTER = 'https://image.tmdb.org/t/p/w342';
const DECADES = [[0, 'Avant 1980'], [1980, 'Années 80'], [1990, 'Années 90'], [2000, 'Années 2000'], [2010, 'Années 2010'], [2020, 'Depuis 2020']];
const decadeOf = y => (y < 1980 ? 0 : Math.min(2020, Math.floor(y / 10) * 10));
const DEFAULT = { type: 'all', decades: [], genres: [], platforms: [], good: false };

let ctx = null;
let catalog = null; // null : pas encore chargé ; [] : chargement impossible
let loading = null;
let filters = { ...DEFAULT, ...load(K_FILTERS, {}) };
let seen = new Set(load(K_SEEN, []));
let pick = null;
let recent = []; // derniers tirés : pas tout de suite à nouveau

// ctx.add(item) : ouvre l'ajout au calendrier.
export function initDraw(c) {
  ctx = c;
  $('#draw').addEventListener('click', onClick);
  $('#drawGood').addEventListener('change', e => setFilters({ good: e.target.checked }));
}

// Appelé à chaque ouverture de l'onglet : le catalogue n'est chargé qu'à la première.
export function showDraw() {
  if (catalog) return render();
  $('#drawRes').innerHTML = '<p class="empty">Chargement du catalogue…</p>';
  loading ||= fetch('data/catalog.json')
    .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(d => { catalog = d.items; })
    .catch(() => { catalog = []; })
    .finally(() => { loading = null; render(); });
}

function pool() {
  return catalog.filter(it =>
    (filters.type === 'all' || it.kind === filters.type) &&
    (!filters.decades.length || filters.decades.includes(decadeOf(it.year))) &&
    (!filters.genres.length || it.genres.some(g => filters.genres.includes(g))) &&
    (!filters.platforms.length || it.platforms.some(p => filters.platforms.includes(p))) &&
    (!filters.good || it.vote >= 7));
}

function render(animate) {
  if (!catalog) return;
  $('#drawType').innerHTML = [['all', 'Tout'], ['film', 'Films'], ['serie', 'Séries']]
    .map(([v, l]) => `<button data-dtype="${v}" aria-pressed="${filters.type === v}">${l}</button>`).join('');
  $('#drawYears').innerHTML = DECADES
    .map(([v, l]) => `<button class="chip" data-decade="${v}" aria-pressed="${filters.decades.includes(v)}">${l}</button>`).join('');
  const genres = [...new Set(catalog.flatMap(it => it.genres))].sort((a, b) => a.localeCompare(b, 'fr'));
  $('#drawGenres').innerHTML = genres
    .map(g => `<button class="chip" data-dgenre="${esc(g)}" aria-pressed="${filters.genres.includes(g)}">${esc(g)}</button>`).join('');
  $('#drawPlats').innerHTML = PLATFORMS.filter(p => catalog.some(it => it.platforms.includes(p.key)))
    .map(p => `<button class="chip" data-dplat="${p.key}" aria-pressed="${filters.platforms.includes(p.key)}" style="--c:${p.color}"><i></i>${esc(p.label)}</button>`).join('');
  $('#drawGood').checked = filters.good;
  const all = pool();
  const left = all.filter(it => !seen.has(it.id)).length;
  const seenHere = all.length - left;
  $('#drawCount').innerHTML = `${left} titre${left > 1 ? 's' : ''} à tirer` +
    (seenHere ? ` · ${seenHere} déjà vu${seenHere > 1 ? 's' : ''}` : '') +
    (seen.size ? ` · <button class="link" data-dreset>Oublier les déjà vus</button>` : '');
  $('#drawBtn').disabled = !left;
  renderPick(animate);
}

function renderPick(animate) {
  const res = $('#drawRes');
  if (!catalog.length) { res.innerHTML = '<p class="empty">Impossible de charger le catalogue. Vérifie ta connexion et réessaie.</p>'; return; }
  if (!pick) {
    res.innerHTML = pool().some(it => !seen.has(it.id))
      ? '<p class="empty">Choisis tes filtres, puis tire au sort.</p>'
      : '<p class="empty">Plus rien à tirer avec ces filtres : élargis-les, ou oublie les déjà vus.</p>';
    return;
  }
  const it = pick;
  const meta = [it.kind === 'film' ? 'Film' : 'Série', it.year, it.genres.slice(0, 3).join(', '), it.vote ? `★ ${String(it.vote).replace('.', ',')}` : '']
    .filter(Boolean).map(esc).join(' · ');
  res.innerHTML = `<article class="pick${animate ? ' roll' : ''}">
    ${it.poster ? `<img src="${POSTER + esc(it.poster)}" alt="">` : `<span class="noimg">${it.kind === 'film' ? '🎬' : '📺'}</span>`}
    <div class="txt">
      <p class="badges">${it.platforms.map(k => `<span class="badge" style="--c:${PLATFORM[k].color}">${esc(PLATFORM[k].label)}</span>`).join('')}</p>
      <h3>${esc(it.title)}</h3>
      <p class="meta">${meta}</p>
      <p class="ov">${esc(it.overview || 'Pas de résumé.')}</p>
      <p class="links"><a href="${esc(it.url)}" target="_blank" rel="noopener">Voir la fiche</a> · <button class="link" data-dcal>Ajouter au calendrier</button></p>
    </div>
    <div class="actions">
      <button class="btn" data-dseen>Déjà vu, un autre</button>
      <button class="btn primary" data-dagain>Un autre</button>
    </div>
  </article>`;
}

function draw() {
  const all = pool().filter(it => !seen.has(it.id));
  if (!all.length) { pick = null; return render(); }
  // Évite de retomber tout de suite sur les derniers tirés, s'il reste d'autres titres.
  const fresh = all.filter(it => !recent.includes(it.id) && it.id !== pick?.id);
  const from = fresh.length ? fresh : all;
  pick = from[Math.floor(Math.random() * from.length)];
  recent = [pick.id, ...recent].slice(0, Math.min(20, Math.floor(all.length / 2)));
  render(true); // compteurs à jour, et le nouveau titre arrive animé
  // Sur un téléphone, le résultat est sous les filtres : on l'amène à l'écran.
  // L'en-tête est fixe : le haut du résultat s'arrête juste dessous.
  const top = $('#drawRes').getBoundingClientRect().top - $('.top').offsetHeight - 8;
  if (top > 0) scrollBy({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

function setFilters(patch) {
  filters = { ...filters, ...patch };
  save(K_FILTERS, filters);
  // Le titre tiré ne correspond plus aux filtres : on l'enlève.
  if (pick && !pool().includes(pick)) pick = null;
  render();
}
const toggle = (list, v) => list.includes(v) ? list.filter(x => x !== v) : [...list, v];

function onClick(e) {
  const t = e.target.closest('button');
  if (!t) return;
  const d = t.dataset;
  if (d.dtype) setFilters({ type: d.dtype });
  else if (d.decade !== undefined) setFilters({ decades: toggle(filters.decades, +d.decade) });
  else if (d.dgenre) setFilters({ genres: toggle(filters.genres, d.dgenre) });
  else if (d.dplat) setFilters({ platforms: toggle(filters.platforms, d.dplat) });
  else if (t.id === 'drawBtn' || d.dagain !== undefined) draw();
  else if (d.dseen !== undefined) {
    seen.add(pick.id);
    save(K_SEEN, [...seen]);
    draw();
  } else if (d.dreset !== undefined) {
    if (!confirm(`Oublier les ${seen.size} titres marqués déjà vus ? Ils pourront de nouveau être tirés.`)) return;
    seen = new Set();
    save(K_SEEN, []);
    render();
  } else if (d.dcal !== undefined) {
    const it = pick;
    ctx.add({
      id: it.id, kind: it.kind, title: it.title, platform: it.platforms[0], poster: it.poster,
      label: it.kind === 'film' ? 'Film' : 'Série', genres: it.genres, overview: it.overview, url: it.url,
    });
  }
}
