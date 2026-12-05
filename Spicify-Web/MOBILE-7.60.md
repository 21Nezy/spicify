# Spicify V7.60 — Mobile Design Evolution

## Candidat mobile Web

Spicify partage le catalogue et le moteur audio entre les interfaces. Le téléphone utilise une navigation à quatre onglets, avec conservation du défilement et de la dernière vue de chaque onglet. Le profil donne accès au compte, aux réglages, à Studio, à Intelligence et au guide d’installation. La bibliothèque propose quatre présentations persistantes et des filtres rapides. Le lecteur mobile s’ouvre au toucher ou en balayant le mini-lecteur. Les gestes sur la pochette sont facultatifs.

La file peut être réordonnée avec ses boutons ou sa poignée, et le lecteur réutilise la même file que Connect. Le menu tactile donne accès aux actions d’un titre. Les albums, artistes, playlists, paroles et réglages audio réutilisent les données et commandes existantes. L’enregistrement hors ligne d’un album télécharge ses fichiers l’un après l’autre. Le retour haptique est facultatif et utilise les capacités du navigateur.

La 7.60.2 ajoute un sélecteur de playlists avec recherche et pochettes, l’enregistrement d’une playlist hors ligne et le menu du titre en cours sur tous les onglets. La recherche et les retours utilisent les identifiants des albums et artistes du catalogue, ce qui distingue les albums homonymes.

La 7.60.3 précise l’installation depuis Safari, Chrome et Edge et affiche l’état de préparation du cache. Sur un appareil ayant déjà ouvert la bibliothèque, Spicify affiche directement les téléchargements au démarrage sans réseau quand des titres sont disponibles. Le test Edge coupe le réseau, recharge la page et lit un titre depuis IndexedDB dans les formats téléphone et PC.

La 7.60.4 télécharge le fichier original lorsque la qualité demandée est absente. La commande indique quand le morceau est disponible dans les téléchargements. « En ligne » est retiré de la bibliothèque. L’administration Web reste accessible à l’adresse `/?admin=library` et exige la session administrateur existante. Le menu du profil vérifie cette autorisation avant d’afficher le raccourci.

## Fichiers et retour arrière

- `dist/mobile.js` et `dist/mobile.css` portent la navigation, la présentation et les actions tactiles.
- `dist/immersive.js` laisse la version mobile piloter ses gestes. Le chargement des scripts et le cache du service worker sont versionnés dans `dist/index.html` et `dist/sw.js`.
- `server/package.json` et `server/package-lock.json` identifient le serveur candidat en 7.60.4. La mise à jour ne requiert aucune migration de données.
- La branche locale `spicify-mobile-before-760`, au commit `46ccf6c`, permet de reconstruire le candidat précédent. Il suffit de redéployer le code correspondant pour revenir à cette version en conservant la base PostgreSQL, R2 et les profils.

## Vérifications

Le test mobile dans Edge a contrôlé les dimensions 320×568, 360×800, 390×844, 430×932, 480×900, 768×1024 et 844×390. Il a également vérifié la lecture, les quatre onglets, une recherche réelle dans le catalogue de test, la persistance de la présentation, la restauration du défilement, la réorganisation de la file et l’ouverture des réglages. Le test Studio a couvert les dispositions desktop et mobile, le cache PWA, le visualiseur et 50 pauses/reprises. Les tests Node de la recherche et du contexte Docker ont également passé.

Les captures ont été produites dans Edge avec un catalogue synthétique. Il reste à valider le clavier, les gestes, les vibrations et la lecture écran verrouillé sur des téléphones physiques. Les mesures de batterie et la validation avec VoiceOver et TalkBack restent à faire. La restauration des réglages par onglet est limitée à la navigation de la session en cours. Les contrôles natifs audio, notifications et stockage pour Capacitor appartiennent à la phase Android.
