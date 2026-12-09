# TrajetIA

TrajetIA prépare les déplacements sur le réseau Ilévia dans la métropole lilloise. La recherche d’itinéraires et les prochains départs sont disponibles sans compte. Les résultats distinguent les horaires prévus, les estimations disponibles et les passages indisponibles.

## Démarrer en local

Prérequis: Node.js 24 et npm. Depuis le dossier du projet:

```sh
npm ci
npm run dev
```

Ouvrez l’URL affichée par Vite, habituellement `http://localhost:5173`. Le serveur écoute par défaut sur la boucle locale au port 3001. Au premier démarrage il télécharge les horaires publics Ilévia. La base PostgreSQL embarquée PGlite est créée dans `data/pgdata`.

La recherche d’adresse utilise la Géoplateforme IGN. La carte facultative utilise des tuiles OpenStreetMap et dessine des liaisons indicatives entre les arrêts. Le calcul de marche reste estimé. La présence d’estimations varie par mode et par course.

Pour la présentation, lancez `npm run presentation` après `npm ci`. Recherchez **Gare Lille Flandres → Euratechnologies** avec le filtre **Tous**. Ce lancement local active le scénario sur ce trajet. Les recommandations et les explications chiffrées fonctionnent sur Windows, Linux et macOS sans modèle configuré. Un modèle externe compatible peut être branché côté serveur avec `AI_BASE_URL` et `AI_MODEL`.

## Tests

```sh
npm test                 # tests moteur et HTTP isolés
npm run test:complet     # build et parcours Chrome avec serveur et base temporaires
npm run test:dev         # même parcours via Vite et son proxy
npm run test:live        # vérification séparée avec les flux publics Ilévia
npm audit                # avis liés au lockfile
```

Les tests Chrome cherchent un navigateur installé. Définissez `CHROME` si nécessaire. Ils ne chargent pas vos clés et bloquent les requêtes applicatives vers des hôtes tiers. Le rapport d’école et ses captures dans `docs/captures/` décrivent une version antérieure.

## Configuration et exploitation

[Voir les variables disponibles](.env.example). Laisser l’IA externe et les notifications désactivées tant que leur configuration n’est pas validée. En production, renseigner un secret de session, les origines publiques et un dossier GTFS inscriptible. Utiliser PostgreSQL distant si le disque de l’instance n’est pas persistant.

Pour un serveur permanent, `npm start` construit et sert l’application. Le Dockerfile et la fonction Vercel représentent deux modes de déploiement. Valider les variables, la fraîcheur des données, les sauvegardes et la disponibilité des notifications dans l’environnement choisi. Les cadences de surveillance dépendent de l’hébergement et des tâches planifiées.

- `src/` contient les écrans React et la carte Leaflet chargée à la demande.
- `server/` contient l’API Express, les comptes, les favoris, la surveillance et le moteur Ilévia.
- `server/tests/` contient les scénarios locaux et les deux tests des données ouvertes.
- `api/index.js` adapte l’API à Vercel.
- `public/sw.js` reçoit le push sur les appareils abonnés.
- `public/stats.html` affiche les agrégats de la campagne QR. La mesure d’audience est facultative.
