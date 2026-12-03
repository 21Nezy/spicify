# Studio 7.00

## Point de restauration

La branche locale `studio-700-snapshot` conserve le commit `2c2b8b8`, qui correspond à la 7.00 publique. Pour examiner cet état ou préparer un retour arrière, créer une branche à partir de ce point dans une copie de travail séparée. Le serveur stocke les préférences Studio dans le document Connect existant, sans migration. Le retour arrière du code ne demande aucune restauration de la base ni des fichiers audio.

## État du Studio

- Le Studio propose onze thèmes, des profils personnalisés, une finition mate, verre ou adaptative, un réglage de l’intensité des couleurs de pochette et un rapport de contraste du texte.
- Les dispositions règlent la largeur des panneaux, la densité des listes, la taille du lecteur et des pochettes. L’accueil mobile peut garder ses propres réglages. Le Studio peut enregistrer jusqu’à douze dispositions nommées.
- L’accueil peut réorganiser ou masquer six sections, épingler des albums et artistes et ajouter jusqu’à trois widgets. Le catalogue et les playlists restent accessibles par leur navigation habituelle.
- Les douze visualisations réutilisent le signal de l’Audio Lab. L’utilisateur peut régler la fréquence d’affichage, la sensibilité et les paramètres de l’effet, puis enregistrer des profils. Le mode à animations réduites limite le mouvement et le visualiseur s’arrête quand l’onglet est masqué.
- L’éditeur de pochettes accepte jusqu’à quatre images locales, avec collage, rotation, recadrage, texte, export JPEG et enregistrement dans la playlist.
- Les raccourcis personnalisés utilisent Alt + Maj et une lettre. Ctrl + K ouvre la palette avec recherche de commandes, morceaux, artistes, albums et playlists.
- Le plein écran Focus garde la pochette, les commandes et la progression. Le minuteur propose une durée personnalisée et un fondu facultatif. Sur iOS, le fondu nécessite que le moteur audio soit actif.
- La synchronisation Studio est facultative dans le compte Connect. Le navigateur et le serveur utilisent le même schéma strict. Une sauvegarde de profil inclut les préférences Studio et la restauration conserve les valeurs locales déjà présentes.

## Vérifications effectuées

- Edge a vérifié les onze thèmes, les douze visualisations avec le signal de référence à 440 Hz, l’import d’une pochette, les widgets, les profils PC et mobile, un conflit de raccourcis et l’arrêt avec fondu. Le Studio tient dans huit tailles de fenêtre testées, en incluant le portrait et le paysage mobiles simulés.
- Le parcours Edge a exécuté cinquante pauses et reprises à vitesse 1. Il a aussi vérifié le cache du service worker. Dans la dernière exécution, une liste fictive de 5 000 morceaux a affiché 17 lignes, avec 19 ms pour le rendu de la liste et 49 ms pour une recherche dans la palette sur le PC de test.
- Le serveur local a vérifié le refus des données invalides, l’isolation des comptes, la synchronisation entre deux appareils et le transfert avec confirmation. Un parcours Edge séparé a vérifié l’application du thème à l’activation de Connect et la désactivation du réglage.
- L’exécutable Electron de la candidate a passé le contrôle de lecture en ligne, du mini-lecteur, du Studio, de la navigation et des favoris.

## Limites de validation

- Safari et la PWA sur un iPhone physique, la lecture en arrière-plan et le transfert audio PC vers iPhone sont à vérifier sur les appareils concernés. Le test du protocole Connect a tourné sur une base SQLite temporaire. Supabase et Render restent à valider lors du déploiement autorisé.
- La palette couvre les commandes et le catalogue. La recherche d’appareils et l’historique des commandes restent à ajouter. L’éditeur d’accueil propose quatre widgets, avec une sélection maximale de trois.
- Le test audio complet a franchi les pauses et reprises, les changements rapides, le préchargement, l’enchaînement sans coupure et l’aléatoire. Il a dépassé le délai DevTools à l’étape d’annulation du fondu. Un test isolé a ensuite réussi l’annulation, y compris quand le morceau choisi était celui qui entrait dans le fondu. Le scénario complet reste à valider.
