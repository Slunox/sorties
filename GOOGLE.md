# Connexion à Google Agenda

Sans réglage, le bouton « Ajouter » ouvre Google Agenda avec l'événement prérempli : l'utilisateur choisit
l'agenda et enregistre. Pour que l'appli range elle-même les sorties dans un agenda « Sorties 🎬 » créé chez
chaque utilisateur, il faut un identifiant OAuth Google (gratuit) :

1. **Projet** : sur https://console.cloud.google.com, créer un projet (par exemple « Sorties »).
2. **API** : « API et services » > « Bibliothèque » > *Google Calendar API* > Activer.
3. **Écran de consentement** (« Google Auth Platform ») :
   - Type d'utilisateurs : *Externe*.
   - Nom de l'appli, adresse de contact, logo facultatif.
   - *Accès aux données* : ajouter les deux niveaux d'accès
     - `https://www.googleapis.com/auth/calendar.app.created`
       (« créer des agendas secondaires et gérer leurs événements ») : l'appli ne lit et ne modifie que
       les agendas qu'elle a créés, jamais les événements du reste de l'agenda de l'utilisateur ;
     - `https://www.googleapis.com/auth/calendar.calendarlist.readonly`
       (« voir la liste des agendas ») : pour retrouver l'agenda « Sorties » depuis un autre appareil.
   - *Audience* : tant que l'appli est « En test », ajouter les adresses Gmail des testeurs (100 au maximum).
4. **Identifiant** : « Clients » > Créer un client > *Application Web*.
   - *Origines JavaScript autorisées* : `http://localhost:8080` et l'adresse de l'appli en ligne
     (par exemple `https://slunox.github.io`).
   - Pas d'URI de redirection nécessaire.
5. Copier l'ID client (`xxxx.apps.googleusercontent.com`) dans `js/config.js`, champ `googleClientId`.
   Ce n'est pas un secret : il est fait pour être dans la page.

## Ouvrir l'appli à tout le monde

En mode « En test » : 100 testeurs déclarés au maximum, un écran « Google n'a pas validé cette appli »,
et une nouvelle autorisation à donner tous les 7 jours.

Pour lever ces limites : *Audience* > « Publier l'application », puis demander la validation. Google demande :
- un domaine vérifié dans la Search Console, sur lequel l'appli est servie ;
- une page d'accueil et une page de politique de confidentialité sur ce domaine ;
- pour chaque niveau d'accès sensible, une justification et une courte vidéo montrant son utilisation.

Compter de quelques jours à quelques semaines. Pas d'audit de sécurité payant pour Google Agenda
(il est réservé aux accès comme Gmail ou Drive complet).
