# Sorties

Appli web (PWA) qui liste les prochaines sorties films et séries en France — cinéma, Netflix, Prime Video,
Disney+, Canal+, Apple TV, HBO Max, Paramount+, chaînes de télé — avec des filtres, et qui les ajoute à
Google Agenda dans un agenda dédié. Un calendrier dans l’appli reprend les sorties ajoutées, à la date de
sortie ou à une autre (une série sortie aux États-Unis le mois dernier, mise au jour où elle arrive en France).

## Fonctionnement

Les sorties ne sont pas demandées par chaque visiteur : un script les rassemble chaque nuit dans
`data/releases.json` (des 90 derniers jours aux 90 prochains), que l’appli lit. La clé TMDB reste ainsi secrète, et l'appli
s'ouvre instantanément, même hors ligne.

- **Films au cinéma** : TMDB, sorties en salle en France.
- **Films en streaming** : TMDB, sorties « digitales » en France, avec leur plateforme.
- **Séries** : nouvelles séries et nouvelles saisons, TMDB complété par le programme TVmaze.

## Organisation du code

```
index.html               Structure de la page
css/style.css            Styles (sombre, ou clair selon le réglage de l'appareil)
js/main.js               Point d'entrée : filtres, liste, ajouts au calendrier
js/platforms.js          Plateformes suivies : libellé, couleur, reconnaissance des noms (partagé avec le script)
js/calendar.js           Google Agenda : connexion, agenda dédié, ajout et retrait (ou lien prérempli)
js/agenda.js             Calendrier de l'appli : sorties ajoutées et leur date, synchro avec Google
js/calview.js            Vue « Mon calendrier » : mois, recherche, glisser-déposer, fenêtre d'ajout
js/config.js             Réglages : identifiant OAuth Google, nom de l'agenda
js/util.js               Petites fonctions sans dépendance
sw.js                    Service worker (mode hors ligne)
data/releases.json       Les sorties (90 jours passés et 90 à venir), régénérées chaque nuit
scripts/build-data.mjs   Préparation de data/releases.json depuis TMDB et TVmaze
scripts/serve.mjs        Serveur local pour essayer l'appli
.github/workflows/data.yml  Mise à jour nocturne des sorties
GOOGLE.md                Mise en place de la connexion Google Agenda
```

## En local

Mettre la clé TMDB dans un fichier `.env` (jamais versionné) : `TMDB_API_KEY=...`

```
node scripts/build-data.mjs     # met à jour les sorties (environ 2 minutes)
node scripts/serve.mjs          # http://localhost:8080
```

## Mise en ligne (GitHub Pages)

1. Pousser le dépôt sur GitHub, activer Pages (branche `main`, dossier racine).
2. Ajouter le secret `TMDB_API_KEY` (Settings > Secrets and variables > Actions).
3. Pour la connexion Google Agenda : voir [GOOGLE.md](GOOGLE.md).

Données [TMDB](https://www.themoviedb.org/) et [TVmaze](https://www.tvmaze.com/). Cette appli utilise
l'API TMDB sans être approuvée ni certifiée par TMDB.
