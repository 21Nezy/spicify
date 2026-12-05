# Spicify V7.40 — Performance et cloud

## Comparaison locale

Le parcours `node tests/performance-catalogue.cjs` utilise le même processus Node et des données générées. Le serveur lit un double PostgreSQL et ne contacte ni Supabase ni Cloudflare. Les deux mesures ci-dessous comparent la 7.30 à la 7.40 sur la même machine. Les latences sur Render peuvent différer.

| Mesure | 7.30 | 7.40 |
|---|---:|---:|
| Catalogue synthétique | 5 000 titres | 5 000 titres |
| Première réponse complète du catalogue | 74,8 ms | 78,5 ms |
| Médiane des requêtes conditionnelles simultanées | 134 ms | 16,4 ms |
| Durée du lot de huit requêtes conditionnelles | 173,4 ms | 24,7 ms |
| Lectures de la table lors du scénario catalogue | 9 | 1 |
| Recherche à froid sur 5 000 titres | 19,8 ms | 9,7 ms |
| Recherche à froid sur 10 000 titres | 37,2 ms | 21,8 ms |
| Recherche à froid sur 50 000 titres | 179,2 ms | 76,6 ms |
| Recherche réchauffée sur 50 000 titres, médiane | 17 ms | 16,8 ms |

Le cache de quatre secondes mutualise les lectures du catalogue visible et son encodage JSON. Une écriture terminée invalide le cache immédiatement. Les réponses catalogues conservent une validation privée et les autorisations des médias passent toujours par le serveur. Le gestionnaire d’administration se charge à l’ouverture. Dans Electron, les messages de progression identiques sont écartés et la pochette du mini-lecteur se met à jour lorsqu’il est affiché.

## Administration

Dans **Bibliothèque Pro → État du serveur**, le tableau de bord affiche les temps de réponse observés, la mémoire du processus, le nombre de comptes et de sessions non expirées, les opérations de stockage ainsi que le journal des dernières erreurs HTTP du processus. Les métriques inconnues restent indisponibles. L’export des diagnostics exclut les adresses de connexion et les données de compte.

La vérification d’intégrité compare les références gérées à la taille des objets R2, par lots de 20 titres. La recherche d’objets sans référence traite une page de 100 objets et ignore les fichiers de moins d’une heure pour éviter de signaler un import en cours. Ces outils remontent des constats sans modifier les objets. La reprise d’une suppression précédemment confirmée et interrompue reste disponible en corbeille.

## Sauvegarde et restauration

1. Utilise **Exporter les métadonnées** et **Sauvegarder le profil** pour les données auxquelles tu as accès. L’export des métadonnées inclut une somme SHA-256 qui permet de détecter les altérations accidentelles.
2. À la restauration, vérifie l’aperçu. Il indique les titres restaurables, ignorés, absents et invalides. Tu peux limiter la fusion aux titres déjà sélectionnés dans le catalogue. Le serveur vérifie de nouveau le plan lors de la confirmation et préserve les champs déjà renseignés.
3. Pour une sauvegarde complète, exporte PostgreSQL à part avec l’outil officiel et conserve une copie privée indépendante des objets R2. Garde des archives chiffrées hors du dépôt Git et du disque temporaire Render. [Sauvegardes Supabase](https://supabase.com/docs/guides/platform/backups) · [Stockage éphémère Render](https://render.com/docs/free)
4. Répète une restauration complète dans une base de test et avec une copie privée des médias. Vérifie les comptes, les bibliothèques et les liens audio avant toute opération sur la production. [Restauration Supabase en local](https://supabase.com/docs/guides/local-development/restoring-downloaded-backup)

Le test local couvre l’aperçu, la fusion des champs manquants et le refus d’écraser des données existantes. L’export et la restauration complets d’une sauvegarde de production restent des opérations séparées avec les outils de la base et du stockage.

## Déploiement

Le contexte Docker inclut les modules JavaScript traçables du serveur et les ressources du lecteur. Les médias d’amorçage restent dans `public-music`. Docker embarque un contrôle de disponibilité sur `/api/health`. Le code existant utilise le numéro du paquet côté serveur et le commit Render facultatif dans le diagnostic privé. [Contrôles de santé Render](https://render.com/docs/health-checks) · [Variables natives Render](https://render.com/docs/environment-variables)

Le point Git `immersive-730-verified` et l’installateur 7.30 permettent de reproduire la version précédente. La 7.40 n’ajoute aucune migration destructrice. Docker, Render, Supabase et R2 de production restent à valider dans leur environnement. La consommation de batterie et la charge GPU ne sont pas mesurées ici.
