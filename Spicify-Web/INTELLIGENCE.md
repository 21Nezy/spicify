# Spicify V5.90

Ouvre **Spicify Intelligence** depuis la bibliothèque. **Pour toi** s’affiche aussi sur l’accueil. Les mixes suivent la bibliothèque et l’historique, et le bouton **Enregistrer le mix** permet d’en conserver une sélection dans une playlist classique.

## Mises à jour

Sur Windows, lance **Spicify.exe** dans le dossier `spicify-v5`. Sur Render, extrais le ZIP de mise à jour par-dessus le dossier `Spicify-Web` du dépôt puis redéploie. Le ZIP contient le lecteur et le serveur, sans morceaux ni fichiers de configuration secrets. Garde ton dossier `public-music` existant.

## Historique et statistiques

- Insights et Wrapped lisent le temps d’écoute enregistré dans le profil du navigateur ou de l’application Windows. L’historique daté déjà mesuré reste disponible. Les heures de la journée et les passages rapides au titre suivant sont mesurés à partir de la V5.90.
- Les données détaillées d’Intelligence restent locales. La sauvegarde de profil permet d’exporter les règles, les mesures audio et les statistiques.
- Dans le DJ, la file d’attente et les mixes lancés restent prioritaires. Le BPM et une tonalité identique peuvent favoriser un titre. Le DJ utilise le fondu choisi dans tes réglages et conserve le tempo et la hauteur d’origine.

## Analyse musicale

Le navigateur peut analyser à la demande les 90 premières secondes d’un titre. Le worker mesure le niveau RMS, la crête et leur écart, et estime le BPM quand un rythme ressort suffisamment. Le serveur lit le BPM, le genre et la tonalité inscrits dans les métadonnées des fichiers indexés. Les résultats d’analyse restent sur l’appareil.

Pour une analyse plus poussée, Essentia fournit des algorithmes de détection du tempo, de la tonalité et de la dynamique ainsi que des modèles de classification. Une intégration possible serait un outil Windows lancé à la demande qui écrit des résultats séparés avec leur origine et leur indice de confiance. Cela évite de déployer le calcul sur l’instance Render. La classification automatique, l’estimation de tonalité et le calage sur les temps restent à évaluer sur des extraits de référence. [Documentation Essentia](https://essentia.upf.edu/algorithms_overview.html) · [Extracteur musical](https://essentia.upf.edu/streaming_extractor_music.html)
