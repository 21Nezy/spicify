# Social & Community 7.10

## Sauvegarde

Le point de restauration `studio-700-verified` contient la 7.00 vérifiée localement. La branche `social-710` part de ce point. Elle ajoute une table de relations avec suppressions en cascade lors de la suppression d’un compte et un champ social facultatif dans le document de compte. Le retour au code 7.00 peut conserver ces données.

## Premier lot

Les profils sont privés à la création. La recherche par pseudonyme exact exige une activation volontaire. Les profils découverts affichent uniquement le pseudonyme. Le nom, la bio et la couleur sont visibles par les amis dont la demande a été acceptée. Une personne peut refuser ou annuler une demande, retirer un ami ou bloquer son compte.

Le partage d’activité reste facultatif. Seuls les amis autorisés reçoivent le morceau en cours et seulement quand il correspond au catalogue disponible. La session privée coupe cet affichage. Les transitions de relation sont atomiques. L’activité utilise le titre officiel du catalogue. Les avatars et bannières sont recadrés et compressés par l’interface et se chargent dans la fiche d’un ami.

## Suite de la 7.10

Les playlists collaboratives privées sont accessibles depuis Communauté. Le propriétaire gère les invitations et les rôles. Les administrateurs peuvent gérer les contributeurs, les éditeurs peuvent modifier les morceaux et les lecteurs peuvent écouter. Les invitations sont réservées aux amis et nécessitent une acceptation. Les morceaux proviennent du catalogue partagé. Lors de modifications simultanées, le serveur refuse une version périmée pour éviter d’écraser la première modification.

La 7.10 reste en développement. Il reste les sélections et statistiques du profil, Jam, Blend, le partage et les notifications sociales, les outils de modération et l’administration. Les essais de cette étape utilisent SQLite. Le scénario PostgreSQL devra être vérifié avant livraison.
