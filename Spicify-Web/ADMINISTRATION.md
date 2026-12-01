# Spicify V5.70 — gestion du catalogue

Sur Windows, ouvre **Bibliothèque → Gérer la bibliothèque**. Le serveur n’accepte que les connexions depuis ce PC. Les imports restent sur le disque du PC. Retirer un titre du catalogue l’envoie dans **Archives**, d’où tu peux le restaurer.

## Activer l’administration sur le site Render

1. Crée un bucket **R2 Standard privé**. Laisse l’accès public au bucket désactivé. Crée une clé d’API limitée à la lecture et à l’écriture de ce bucket.
2. Prépare une base PostgreSQL persistante et une chaîne de connexion TLS. Elle contient les imports, l’état de publication et les modifications du catalogue. Render Free PostgreSQL expire après 30 jours et ne convient pas à la conservation à long terme.
3. Dans **Render → Environment**, saisis les variables suivantes. Ton mot de passe, les clés R2 et la chaîne PostgreSQL restent dans Render.

| Variable | Valeur |
|---|---|
| SPICIFY_PUBLIC_ORIGIN | Adresse HTTPS exacte du site Render, sans chemin |
| SPICIFY_ADMIN_PASSWORD | Mot de passe administrateur de 16 caractères minimum |
| SPICIFY_ADMIN_SECRET | Secret aléatoire distinct de 32 caractères minimum |
| SPICIFY_DATABASE_URL | Connexion PostgreSQL avec TLS, par exemple avec sslmode=require selon ton fournisseur |
| SPICIFY_R2_ACCOUNT_ID | Identifiant du compte Cloudflare R2 |
| SPICIFY_R2_BUCKET | Nom du bucket privé |
| SPICIFY_R2_ACCESS_KEY_ID | Identifiant de la clé R2 |
| SPICIFY_R2_SECRET_ACCESS_KEY | Secret de la clé R2 |
| SPICIFY_LIBRARY_QUOTA_BYTES | Limite facultative des imports, 8 Go par défaut |

4. Déploie les fichiers V5.70. Ouvre **Gérer la bibliothèque**, connecte-toi puis glisse les fichiers que tu as l’autorisation d’héberger et de diffuser. Les imports sont privés par défaut. **Publier** permet ensuite aux visiteurs du site d’écouter le titre via Spicify. Supprimer la publication bloque les nouvelles lectures côté serveur, mais une copie déjà téléchargée sur un appareil y reste.

Les nouveaux fichiers sont transmis à R2. Les fichiers temporaires de Render servent uniquement à valider l’audio et à extraire les tags. Une fois la mise à jour déployée et les services connectés, ajouter un titre ne demande aucun commit ni redéploiement.

Le budget affiché dans Spicify couvre les imports et leurs pochettes, y compris les morceaux archivés. Le tableau Cloudflare indique la consommation totale du compte et les opérations. L’offre Standard inclut actuellement 10 Go-mois de stockage. Les opérations ont leurs propres limites et les dépassements peuvent être facturés.

## Données personnelles et sauvegardes

Les profils, favoris, préférences et historiques du site public restent dans le navigateur qui les a créés. Ils peuvent être exportés et fusionnés avec une autre installation depuis **Paramètres → Stockage**. Un déploiement sur la même adresse conserve ces données. Dans Windows, la sauvegarde inclut les playlists, favoris et historiques du profil serveur courant. Les métadonnées éditées s’exportent séparément depuis le gestionnaire. Les fichiers audio et les clés serveur ne sont jamais intégrés aux sauvegardes de profil.

Une future synchronisation entre appareils peut ajouter des comptes visiteurs et des lignes PostgreSQL propriétaires, avec un identifiant par compte et une vérification d’accès pour chaque lecture ou écriture de profil. Le site V5.70 n’a pas encore ces comptes. L’administration dispose de sa propre session signée.

- [Accès S3 de Cloudflare R2](https://developers.cloudflare.com/r2/get-started/s3/)
- [Tarifs et limites R2](https://developers.cloudflare.com/r2/pricing/)
- [Stockage et PostgreSQL sur Render Free](https://render.com/docs/free)
