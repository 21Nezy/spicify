# Spicify Connect V5.80

## Préparer le site une fois

Déploie les fichiers V5.80 sur le même service Render. Le ZIP contient le frontend et le serveur Connect. Conserve les fichiers du catalogue et les variables d’administration déjà configurées.

Dans **Render → Environment**, renseigne **SPICIFY_DATABASE_URL** avec la connexion TLS à un PostgreSQL persistant et **SPICIFY_CONNECT_ORIGIN** avec l’adresse HTTPS exacte du site sans chemin. Si **SPICIFY_PUBLIC_ORIGIN** est déjà défini, cette adresse est utilisée aussi pour Connect. Le serveur crée sa table Connect et garde les comptes et les données de synchronisation dans PostgreSQL. Render Free PostgreSQL expire après 30 jours.

## Relier le PC et l’iPhone

1. Sur l’iPhone, ouvre ton site Spicify dans Safari ou depuis son icône installée. Clique sur **Connect → Créer un compte**. Choisis un mot de passe de 12 caractères minimum.
2. Sur Windows, ouvre le même site ou **Connect** dans Spicify.exe. Dans Spicify.exe, saisis l’adresse complète du site Render en `https://…onrender.com`. Connecte-toi au même compte.
3. Lance un titre sur un appareil, puis ouvre **Connect** sur l’autre. Sélectionne l’appareil actif pour le contrôler, ou clique sur **Transférer ici** à côté de la cible. Si la cible bloque la lecture, touche **Accepter la lecture** sur cet appareil.

## Ce qui se synchronise

Les favoris, playlists, l’historique des titres et les préférences compatibles sont associés au compte. La position et la file sont rattachées à son lecteur actif. Les réglages propres au matériel comme le volume et les profils audio restent locaux. La connexion locale à un compte sans URL sur Windows reste sur le PC et ne joint pas un iPhone distant.

Connect transmet les commandes. Chaque appareil lit lui-même les titres présents dans son catalogue ou enregistrés sur cet appareil. Si un morceau du PC n’existe pas côté iPhone, le transfert de ce morceau échoue. Pour utiliser le catalogue web à l’identique sur les deux appareils, ouvre le site sur les deux. Connect ne rend pas un fichier privé public.

Garde Spicify ouvert sur les appareils à contrôler. Les commandes expirent si la cible ne répond pas. Le mode arrière-plan dépend du système et du navigateur. Les appareils éteints restent hors ligne. La reconnexion se fait automatiquement au retour du réseau.

[Stockage temporaire et PostgreSQL dans Render Free](https://render.com/docs/free)
