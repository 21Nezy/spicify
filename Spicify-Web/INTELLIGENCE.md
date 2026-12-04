# Spicify V7.20 — Intelligence et recherche

Ouvre **Spicify Intelligence** depuis la bibliothèque. **Pour toi** s’affiche aussi sur l’accueil. Les mixes suivent la bibliothèque et l’historique, et le bouton **Enregistrer le mix** permet d’en conserver une sélection dans une playlist classique.

**Filtres** ouvre la recherche avancée. Les critères se combinent, par exemple `genre:jazz annee:2015..2020 bpm:>120`. `paroles:"extrait connu"` cherche dans les paroles importées ou déjà affichées depuis les fichiers de la bibliothèque. L’index local accepte une faute dans un extrait d’au moins trois mots. Les paroles du fournisseur externe restent hors de l’index.

**Explorer** ouvre des radios à partir des genres et des ambiances par tempo connus. Les radios ajoutent des morceaux par lots sans répéter les titres déjà sélectionnés. Les connexions entre artistes indiquent les crédits communs et les genres partagés. Les options de la page servent à masquer des titres, atténuer les suggestions d’un artiste ou désactiver la personnalisation et l’usage des mesures audio.

## Mise à jour locale et retour arrière

L’installateur Windows local se trouve dans `Spicify-Desktop/intelligence-720-rc1`. Il utilise le catalogue configuré dans l’application. La version Web et le cache Connect restent en validation locale avant déploiement.

Pour revenir en arrière en développement, utilise le point Git `social-710-verified` dans une nouvelle branche de travail. Côté Windows, conserve le profil de données et le paquet 7.10. Côté serveur, le cache ajoute un champ facultatif aux données privées du compte Connect dans PostgreSQL, sans modifier le schéma ni les fichiers audio. Le code 7.10 peut relire ces comptes et ignore ce champ.

## Historique et statistiques

- Insights et Wrapped lisent le temps d’écoute enregistré dans le profil du navigateur ou de l’application Windows. L’historique daté déjà mesuré reste disponible. Les heures de la journée et les passages rapides au titre suivant sont mesurés à partir de la V5.90.
- La sauvegarde de profil inclut les règles, les mesures audio locales et les statistiques. L’historique indique les premiers morceaux et artistes enregistrés ainsi que les titres réécoutés après 30 jours. L’indicateur de favoris compte ceux qui sont encore présents et dont la date d’ajout est connue.
- Dans le DJ, la file d’attente et les mixes lancés restent prioritaires. Le BPM et une tonalité identique peuvent favoriser un titre. Le DJ utilise le fondu choisi dans tes réglages et conserve le tempo et la hauteur d’origine.

## Analyse musicale

Le navigateur peut analyser à la demande les 90 premières secondes d’un titre, avec une limite de 48 Mio pour le fichier téléchargé et une durée maximale déclarée de 30 minutes. Le worker mesure le niveau RMS, la crête, la variation des niveaux, le centre spectral et la sonie intégrée approximative d’un signal mono ou stéréo. Les estimations de BPM et de tonalité s’affichent lorsque le signal permet une estimation. Les métadonnées du fichier restent identifiées séparément.

L’option **Réutiliser les mesures via mon compte Connect** est désactivée par défaut. Une fois activée, elle permet de retrouver ou enregistrer jusqu’à 120 résultats numériques de titres du catalogue. Le serveur valide le titre et sa taille. Le cache est privé par compte et suit sa suppression. Les fichiers audio personnels et les paroles restent hors du cache Connect.

La sonie de l’extrait suit la pondération et les seuils de la [recommandation UIT-R BS.1770](https://www.itu.int/rec/R-REC-BS.1770-5-202311-I) sur le signal rééchantillonné. Elle peut différer d’une mesure professionnelle sur le fichier intégral. Les profils tonals reposent sur la [comparaison des classes de hauteur](https://davidtemperley.com/wp-content/uploads/2015/11/temperley-mp99.pdf).

La recherche utilise l’index du catalogue chargé dans le navigateur. Les requêtes d’ambiance utilisent le tempo disponible, sans classification culturelle ni géographique. L’analyse structurelle par sections musicales et le calage des temps du DJ restent à approfondir. Le parcours a été testé avec Edge, le paquet Electron Windows et PostgreSQL en environnement temporaire. Safari sur iPhone et Supabase en production restent à vérifier.
