// Le calendrier de l'appli : les sorties ajoutées, chacune à la date choisie (sa date de sortie, ou une autre :
// une série sortie aux États-Unis le mois dernier peut être mise au jour où elle arrive en France).
//
// Gardé sur l'appareil. Quand Google Agenda est connecté, chaque ajout y est aussi fait (eventId), et le
// calendrier est relu depuis Google : il est alors le même sur tous les appareils.
//
// Une entrée : { id, date, title, kind, platform, network?, poster?, posterUrl?, eventId? }
// id : celui de la sortie (« m123-netflix »), ou « u… » pour une sortie saisie à la main.
import { load, save } from './util.js';

const K = 'sorties.agenda';
const K_OLD = 'sorties.added'; // ancienne version : id de la sortie -> id de l'événement Google

let entries = {};

// À appeler une fois les sorties chargées (pour reprendre les ajouts de l'ancienne version).
export function init(items) {
  const stored = load(K, null);
  if (stored) { entries = stored; return; }
  const old = load(K_OLD, {});
  const byId = new Map(items.map(it => [it.id, it]));
  for (const [id, ev] of Object.entries(old)) {
    const it = byId.get(id);
    if (it) entries[id] = { ...fromItem(it, it.date), ...(ev && ev !== 'link' ? { eventId: ev } : {}) };
  }
  persist();
}

function persist() { save(K, entries); }

export const get = id => entries[id];
export const all = () => Object.values(entries);
export const onDay = date => all().filter(e => e.date === date);

export function put(entry) { entries = { ...entries, [entry.id]: entry }; persist(); }
export function remove(id) { const { [id]: _, ...rest } = entries; entries = rest; persist(); }

// Entrée pour une sortie de la liste, à la date voulue.
export function fromItem(it, date) {
  return {
    id: it.id, date, title: it.title, kind: it.kind, platform: it.platform,
    ...(it.network ? { network: it.network } : {}),
    ...(it.poster ? { poster: it.poster } : it.posterUrl ? { posterUrl: it.posterUrl } : {}),
  };
}

// Remplace le calendrier par ce que contient Google Agenda (remote : id -> entrée lue dans l'agenda).
// On garde ce que Google ne peut pas savoir : les ajouts faits sur cet appareil sans connexion, et les
// entrées plus anciennes que la période relue (since). Une entrée qui était dans Google et n'y est plus a été
// supprimée dans Google Agenda : elle disparaît aussi ici.
export function mergeRemote(remote, since, keep = () => false) {
  const out = {};
  for (const [id, e] of Object.entries(entries)) {
    if (!e.eventId || e.date < since || keep(id)) out[id] = e;
  }
  for (const [id, e] of Object.entries(remote)) out[id] = { ...entries[id], ...e };
  entries = out;
  persist();
}
