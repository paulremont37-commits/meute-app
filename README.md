# La Meute · web app

Web app (PWA) de l'équipe com' de La Meute Gourmande : avis Google et Instagram des restos, avec notifications.
À ouvrir sur iPhone dans Safari, puis Partager > Sur l'écran d'accueil.

- Interface : `index.html`, `app.css`, `app.js`, `sw.js` (hébergée sur GitHub Pages)
- Données et actions : Supabase (projet avis-restos) : tables `avis_negatifs`, `app_avis_auto`, `app_fil`, `insta_*` ; fonctions `avis-bot` (route `/app`), `meute-app` (notifs, Insta, cron)
- Publication des réponses Google : scénario Make « Publication réponse avis »
