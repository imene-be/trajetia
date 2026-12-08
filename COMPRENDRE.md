# Comprendre TrajetIA

TrajetIA calcule avec le réseau Ilévia. Il sert à savoir quel départ prendre et à comparer les options si l’itinéraire prévu devient indisponible.

## Transport

1. Le frontend choisit une station GTFS identifiée de manière stable, ou une adresse reliée aux quais accessibles à pied.
2. `server/providers/gtfs.js` télécharge et valide les horaires théoriques. Il construit un index de connexions par journée de service.
3. `server/providers/gtfs-temps-reel.js` associe les mises à jour fraîches aux courses, valide leur chronologie et applique les annulations et arrêts non desservis. Sans estimation fiable, l’horaire est indiqué comme prévu.
4. Les itinéraires d’une même journée de service sont calculés localement. Les premiers départs après minuit tiennent aussi compte des courses de la veille. Le moteur ne compose pas de correspondance entre deux journées de service distinctes.
5. Le frontend affiche départ, direction, arrivée et source. Une course impraticable n’a pas d’ETA ni d’action de suivi. Une alternative praticable peut être expliquée par des règles ou par un modèle facultatif.

Le GTFS Ilévia ne garantit pas la couverture temps réel de toutes les lignes. Le calcul piéton est une estimation géométrique. L’info trafic complète reste disponible auprès de l’opérateur.

## Comptes et alertes

La recherche fonctionne sans compte. Les favoris de trajets sont côté serveur et la surveillance est activée séparément. Les favoris d’arrêts restent dans le navigateur. Les anciens favoris par nom sont résolus lorsqu’ils désignent une station unique et peuvent être corrigés depuis l’édition des favoris.

Le serveur recalcule les trajets surveillés dans les deux heures avant l’heure d’arrivée et déduplique les alertes par trajet, jour et type. Le Web Push nécessite un abonnement navigateur et des réglages VAPID. Une notification ouvre le favori concerné dans les alertes quand la session est disponible.

La mesure d’audience est désactivée par défaut. Les nouveaux événements ne sont plus associés au compte. Pour une mise en service publique, valider la durée de conservation et la configuration des services choisis.

## Démarrage et validation

`server/index.js` démarre un serveur permanent et renouvelle les horaires. La fonction Vercel assemble les mêmes routes et charge les horaires lorsqu’une route de transport en a besoin. PostgreSQL est utilisé avec un serveur distant en production ou PGlite en local.

Les tests isolent les données de démonstration du chemin de production. Les deux tests réseau publics sont optionnels et s’exécutent séparément avec `npm run test:live`. Voir le [README](README.md) pour les commandes, les variables et les points d’entrée.
