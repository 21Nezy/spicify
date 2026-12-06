# Spicify V7.50 — Version candidate

## Utiliser la version candidate

Le **Centre de contrôle** donne accès au thème, au volume, à l’égaliseur, à la qualité Wi-Fi, aux appareils, aux titres téléchargés, au minuteur, au plein écran et au visualiseur. Le réglage de session privée agit sur la visibilité de l’activité sociale du compte Connect. Le guide **Premiers pas** est facultatif. Il reprend à l’étape enregistrée lorsque tu le rouvres depuis l’aide.

Le centre d’aide est accessible depuis le menu du compte, les paramètres et la palette de commandes. La page `/about.html` présente le lecteur sans charger le catalogue. Elle montre une capture Windows réalisée avec une piste de test et vérifie la disponibilité d’un installateur publié avant d’afficher le téléchargement.

Dans Intelligence, **Insights** exporte une période au format JSON avec les durées, les classements et les heures comptabilisées sur le profil. Le bouton **Réessayer** relance le chargement après une erreur de connexion. Sur un profil qui avait déjà ouvert la bibliothèque, l’entrée hors ligne reste accessible.

## Architecture et restauration

Le Web et la PWA utilisent le serveur Node, le catalogue Render, PostgreSQL et les médias privés dans R2. Electron embarque la même interface et utilise les routes existantes du catalogue. Le bouton **Écran secondaire** pilote le lecteur principal. Aucun nouveau service ni aucune migration de base de données ne sont nécessaires pour la 7.50.

Les étapes précédentes sont conservées dans Git avec `intelligence-720-verified`, `immersive-730-verified` et `performance-740-verified`. Pour reproduire la version précédente, repars du point de restauration 7.40 et du paquet Windows `performance-740-rc1`. Conserve la base, les objets R2 et le profil utilisateur lors d’un retour à une version précédente.

Après validation et autorisation de publication, le candidat Web est déployable depuis `Spicify-Web` via la configuration Render existante. Le paquet Windows inclut l’installateur, le fichier de bloc et les métadonnées de mise à jour. La procédure de sauvegarde et le contexte Docker sont décrits dans [Performance et cloud](PERFORMANCE-7.40.md).

## Vérifications et limites

La suite Web a obtenu 19 résultats positifs dans Node et Edge. Elle couvre notamment la projection, les paroles, la recherche, la restauration de métadonnées, l’export Insights et une panne de connexion simulée suivie d’une reprise. Le test du moteur de lecture effectue 100 changements rapides et 50 pauses/reprises. Les quatre tests du candidat Windows incluent le centre de contrôle, le lecteur et l’écran secondaire. L’intégrité SHA-512 de l’installateur a été vérifiée. Le test séparé des autorisations Connect a été exécuté avec un PostgreSQL temporaire. Le contrôle automatisé de Docker vérifie le contexte et les fichiers requis.

Vérifications prioritaires avant la version stable

- Tester Safari sur un iPhone physique, notamment le verrouillage, la lecture en arrière-plan, les gestes et la reprise hors ligne.
- Vérifier le démarrage Docker et la compatibilité des services dans un environnement de déploiement autorisé.
- Mesurer la lecture continue sur plusieurs heures et les transferts sur des appareils physiques.
- Fusionner les durées d’écoute entre appareils dans Insights. Les statistiques exportées actuellement proviennent du profil local.

L’installateur candidat Windows n’est pas signé. Aucun déploiement ni publication GitHub n’est inclus dans cette validation locale.
