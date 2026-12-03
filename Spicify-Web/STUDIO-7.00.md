# Studio 7.00

## Point de restauration

La branche locale `studio-700-snapshot` conserve le commit `2c2b8b8`, qui correspond à la 7.00 publiée. Pour examiner cet état ou préparer un retour arrière, créer une branche à partir de ce point dans une copie de travail séparée. Les changements sont limités aux ressources d’interface. Le retour arrière du code ne demande aucune restauration de base de données ni de fichiers audio.

## État du Studio

- La base 7.00 comprend déjà le Studio de thèmes, le minuteur, la palette de commandes et un éditeur de pochettes pour les playlists.
- Le Studio propose maintenant cinq dispositions de panneaux sur grand écran, un réglage des deux largeurs et un ordre personnalisable pour six sections d’accueil. Sur mobile, seules les commandes d’organisation de l’accueil sont affichées.
- Les dimensions passent par les limites de largeur du lecteur. L’organisation de l’accueil déplace les sections existantes et laisse leurs contenus, leurs commandes et leurs règles d’affichage intacts. Les préférences supplémentaires sont bornées et enregistrées sur l’appareil.
- L’accueil mobile peut garder ses propres réglages. Il reprend la disposition existante jusqu’à la première personnalisation. Le Studio peut enregistrer et rappeler jusqu’à douze profils nommés.
- Le visualiseur réutilise le signal de l’Audio Lab. Il propose spectre, forme d’onde, spectre circulaire et onde minimale, avec couleur, sensibilité et limite de fréquence d’affichage. Il affiche moins d’images quand les animations sont réduites.
- Le test Edge vérifie la séparation PC/mobile, l’application d’un profil et la réponse du spectre circulaire à un fichier de référence de 440 Hz.

## Validation restante avant la 7.10

- Achever la disposition du lecteur et des listes, les widgets et l’épinglage d’artistes et d’albums.
- Vérifier le Studio de pochettes existant, ajouter les visualisations et réglages restants, et compléter les raccourcis et la synchronisation des personnalisations.
- Vérifier les thèmes, la navigation au clavier, le transfert Connect, la lecture en arrière-plan sur iPhone et mesurer les performances du Studio.
- Conserver un point de restauration après validation de la 7.00 avant de commencer la 7.10.
