# Social & Community 7.10

## Sauvegarde

Le point de restauration `studio-700-verified` contient la 7.00 vérifiée localement. La branche `social-710` part de ce point. Elle ajoute une table de relations avec suppressions en cascade lors de la suppression d’un compte et un champ social facultatif dans le document de compte. Le retour au code 7.00 peut conserver ces données.

## Premier lot

Les profils sont privés à la création. La recherche par pseudonyme exact exige une activation volontaire. Les profils découverts affichent uniquement le pseudonyme. Le nom, la bio et la couleur sont visibles par les amis dont la demande a été acceptée. Une personne peut refuser ou annuler une demande, retirer un ami ou bloquer son compte.

Le partage d’activité reste facultatif. Seuls les amis autorisés reçoivent le morceau en cours et seulement quand il correspond au catalogue disponible. La session privée coupe cet affichage. Les transitions de relation sont atomiques. L’activité utilise le titre officiel du catalogue. Les avatars et bannières sont recadrés et compressés par l’interface et se chargent dans la fiche d’un ami.

## Suite de la 7.10

Les playlists collaboratives privées sont accessibles depuis Communauté. Le propriétaire gère les invitations et les rôles. Les administrateurs peuvent gérer les contributeurs, les éditeurs peuvent modifier les morceaux et les lecteurs peuvent écouter. Les invitations sont réservées aux amis et nécessitent une acceptation. Les morceaux proviennent du catalogue partagé. Lors de modifications simultanées, le serveur refuse une version périmée pour éviter d’écraser la première modification.

Jam permet à l’hôte d’inviter des amis, de partager une position de lecture, de gérer la file et de transférer le rôle d’hôte. Les invités rejoignent volontairement la session et peuvent ajouter des titres du catalogue ou voter. La lecture suivie estime le délai réseau et corrige les écarts de position. Les sessions restent en mémoire, expirent après deux heures sans modification et disparaissent au redémarrage du serveur. L’hôte publie ses changements depuis la fenêtre Jam.

Blend exige une amitié acceptée et le consentement des deux personnes. Le score compare les ensembles de morceaux, d’artistes et de genres connus. La sélection alterne les titres des deux personnes, en donnant du poids aux favoris et à l’historique synchronisés. Seuls les morceaux du catalogue partagé sont inclus. Avec trop peu de données, l’interface affiche que la comparaison est indisponible.

Le centre de notifications regroupe les demandes d’amis et les invitations aux playlists et aux Jams. Les catégories et l’état de lecture sont mémorisés sur cet appareil, pour chaque compte. Les références aux morceaux, albums et artistes partent du catalogue. Les liens de profil et de playlist conservent les autorisations du destinataire.

Les signalements de profil utilisent des motifs prédéfinis et une limite par profil. L’administration bibliothèque permet de les consulter, de les traiter et de suspendre ou rétablir les fonctions sociales d’un compte signalé. La restriction est calculée depuis le journal horodaté des décisions. Le compte conserve l’accès à Connect et au lecteur. L’identité de la personne qui signale reste absente de la liste de modération.

La pause volontaire dans Communauté masque le profil, bloque les actions sociales et conserve les données jusqu’à ce que le titulaire les réactive.

Le profil peut mettre en avant trois titres du catalogue, avec leurs artistes et albums. Deux compteurs facultatifs indiquent aux amis le nombre de favoris du catalogue et de titres distincts dans l’historique récent.

Le propriétaire peut mettre en avant jusqu’à trois playlists collaboratives. Seuls les amis dont l’invitation a déjà été acceptée voient ces playlists dans sa fiche.

Les membres ayant accepté l’invitation disposent d’un historique des trente dernières modifications de titres. Le propriétaire peut restaurer la liste de titres précédente. Les titres retirés du catalogue ne sont plus affichés dans l’historique.

Wrapped peut publier un lien privé après un aperçu du mois ou de l’année. Le lien expose les deux compteurs présentés par le navigateur qui mesure l’écoute. L’amitié est vérifiée à chaque ouverture et le remplacement ou la désactivation invalide l’ancien lien. Les administrateurs peuvent annuler les invitations en attente et fermer une session Jam depuis Modération.

## Validation locale

Le parcours Communauté a passé les mêmes contrôles sur SQLite et via node-postgres avec PGlite Socket, sur une instance PostgreSQL embarquée. Pour rejouer ce second parcours, installer `@electric-sql/pglite` et `@electric-sql/pglite-socket` dans un dossier de test, ajouter leurs modules à `NODE_PATH` et lancer `tests/social.e2e.cjs` avec `SPICIFY_TEST_SOCIAL_PG=1`. Edge a vérifié la création et la révocation d’un lien depuis Wrapped.

La 7.10 est candidate locale. La validation sur Supabase et la lecture Jam simultanée sur deux appareils physiques restent à faire. La restauration couvre la dernière modification des titres, et le journal horodaté couvre les restrictions de compte.
