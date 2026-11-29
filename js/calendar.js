// Ajout des sorties à Google Agenda.
//
// Avec un identifiant OAuth (CONFIG.googleClientId) : l'utilisateur autorise l'appli une fois, et elle range
// les sorties dans un agenda à part (CONFIG.calendarName) qu'elle crée chez lui. L'autorisation demandée
// (calendar.app.created) ne donne accès qu'aux agendas créés par l'appli : jamais au reste de son agenda.
// Le jeton d'accès vient de Google Identity Services, sans serveur ; il dure une heure, puis est
// redemandé discrètement au clic suivant.
//
// Sans identifiant : le bouton ouvre Google Agenda avec l'événement prérempli, l'utilisateur l'enregistre.
import { CONFIG } from './config.js';
import { PLATFORM } from './platforms.js';
import { addDays, load, save } from './util.js';

const SCOPE = 'https://www.googleapis.com/auth/calendar.app.created';
const API = 'https://www.googleapis.com/calendar/v3';
const K_CAL = 'sorties.calendarId';
const K_CONSENT = 'sorties.googleConsent';

export const apiMode = () => !!CONFIG.googleClientId;

let token = null;
let tokenExp = 0;
let gisReady = null;

// Google Identity Services, chargé dès le démarrage : le clic qui ouvre la fenêtre Google doit
// la demander tout de suite, sinon le navigateur la bloque.
export function preload() {
  if (!apiMode() || gisReady) return gisReady;
  gisReady = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = resolve;
    s.onerror = () => { gisReady = null; reject(new Error('Impossible de joindre Google')); };
    document.head.appendChild(s);
  });
  return gisReady;
}

let onConnect = null;
let announced = false;
// fn est appelée à la première connexion de la visite.
export function whenConnected(fn) { onConnect = fn; }

export const isConnected = () => !!token && Date.now() < tokenExp - 60000;
export const hasConsented = () => load(K_CONSENT, false);

// Jeton d'accès, en demandant l'autorisation si besoin (à appeler depuis un clic).
export async function connect() {
  if (isConnected()) return token;
  await preload();
  return new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: CONFIG.googleClientId,
      scope: SCOPE,
      callback: r => {
        if (r.error || !google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) {
          reject(new Error(r.error === 'access_denied' || !r.error ? 'Accès à l’agenda refusé' : r.error));
          return;
        }
        token = r.access_token;
        tokenExp = Date.now() + r.expires_in * 1000;
        save(K_CONSENT, true);
        resolve(token);
        // Première connexion de la visite : l'appli relit ce qui est déjà dans l'agenda.
        if (!announced) { announced = true; setTimeout(() => onConnect?.(), 0); }
      },
      error_callback: e => reject(new Error(e.type === 'popup_closed' ? 'Fenêtre Google fermée' : 'Connexion Google impossible')),
    });
    client.requestAccessToken({ prompt: hasConsented() ? '' : 'consent' });
  });
}

export function disconnect() {
  if (token && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(token, () => {});
  token = null;
  tokenExp = 0;
  checkedCal = null;
  announced = false;
  save(K_CONSENT, false);
}

async function api(path, { method = 'GET', body } = {}, retry = true) {
  await connect();
  const res = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && retry) { token = null; return api(path, { method, body }, false); }
  if (res.status === 204 || res.status === 410) return null;
  if (!res.ok) { const e = new Error(`Google Agenda : erreur ${res.status}`); e.status = res.status; throw e; }
  return res.json();
}

// L'agenda des sorties : celui déjà connu sur cet appareil, sinon celui trouvé dans le compte, sinon un nouveau.
// Vérifié une fois par visite : un agenda supprimé par l'utilisateur entre-temps est recréé.
let checkedCal = null;
async function calendarId() {
  if (checkedCal) return checkedCal;
  checkedCal = await findOrCreateCalendar();
  return checkedCal;
}
async function findOrCreateCalendar() {
  const known = load(K_CAL, null);
  if (known) {
    try { await api(`/calendars/${encodeURIComponent(known)}`); return known; } catch (e) { if (e.status !== 404 && e.status !== 403) throw e; }
  }
  try {
    const list = await api('/users/me/calendarList?minAccessRole=owner');
    const found = list.items?.find(c => c.summary === CONFIG.calendarName);
    if (found) { save(K_CAL, found.id); return found.id; }
  } catch { /* liste inaccessible : on crée */ }
  const cal = await api('/calendars', { method: 'POST', body: { summary: CONFIG.calendarName, description: 'Sorties ajoutées depuis l’appli Sorties', timeZone: 'Europe/Paris' } });
  save(K_CAL, cal.id);
  return cal.id;
}

// « [Netflix] - Trinity (Série) » ; pour la télé, la chaîne : « [TF1] - Pyramide (Série) ».
// La saison est dans la description.
function eventTitle(item) {
  const where = item.network || PLATFORM[item.platform].label;
  return `[${where}] - ${item.title} (${item.kind === 'film' ? 'Film' : 'Série'})`;
}
function eventDetails(item) {
  return [item.label + (item.genres?.length ? ' · ' + item.genres.join(', ') : ''), item.overview, item.url].filter(Boolean).join('\n\n');
}

// Ajoute la sortie et renvoie l'identifiant de l'événement. Une sortie déjà présente n'est pas dupliquée.
export async function addEvent(item) {
  const cal = encodeURIComponent(await calendarId());
  const prop = encodeURIComponent(`sortiesId=${item.id}`);
  const existing = await api(`/calendars/${cal}/events?privateExtendedProperty=${prop}&maxResults=1`);
  if (existing.items?.length) return existing.items[0].id;
  const ev = await api(`/calendars/${cal}/events`, {
    method: 'POST',
    body: {
      summary: eventTitle(item),
      description: eventDetails(item),
      start: { date: item.date },
      end: { date: addDays(item.date, 1) },
      transparency: 'transparent', // ne marque pas la journée comme occupée
      reminders: { useDefault: false, overrides: [] }, // aucune notification
      colorId: PLATFORM[item.platform].gcal,
      source: { title: 'Sorties', url: item.url },
      extendedProperties: { private: { sortiesId: item.id } },
    },
  });
  return ev.id;
}

// Sorties présentes dans l'agenda (id de la sortie -> id de l'événement), quel que soit l'appareil qui les a
// ajoutées. Les événements supprimés à la main dans Google Agenda n'y sont plus.
export async function listAdded() {
  const cal = encodeURIComponent(await calendarId());
  const timeMin = encodeURIComponent(new Date(Date.now() - 864e5 * 30).toISOString());
  const out = {};
  let page = '';
  do {
    const r = await api(`/calendars/${cal}/events?maxResults=2500&timeMin=${timeMin}${page ? '&pageToken=' + encodeURIComponent(page) : ''}`);
    for (const e of r.items || []) {
      const id = e.extendedProperties?.private?.sortiesId;
      if (id) out[id] = e.id;
    }
    page = r.nextPageToken;
  } while (page);
  return out;
}

export async function removeEvent(eventId) {
  const cal = encodeURIComponent(await calendarId());
  await api(`/calendars/${cal}/events/${encodeURIComponent(eventId)}`, { method: 'DELETE' });
}

// Lien qui ouvre Google Agenda avec l'événement prérempli (mode sans connexion).
export function templateUrl(item) {
  const d = s => s.replaceAll('-', '');
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: eventTitle(item),
    dates: `${d(item.date)}/${d(addDays(item.date, 1))}`,
    details: eventDetails(item),
    ctz: 'Europe/Paris',
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}
