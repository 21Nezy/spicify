# Spicify V7.30 — Expérience immersive

- **Cinéma** masque les commandes après quelques secondes. Un mouvement, un toucher ou la navigation clavier les ramène. La fermeture reste disponible en permanence. Sur un navigateur qui refuse le plein écran natif, le lecteur remplit la fenêtre.
- **Ambiance** affiche un fond animé, le titre et une horloge facultative. Le mode OLED assombrit la scène et retire l’horloge. Les animations suivent les préférences de mouvement et se mettent en pause quand la fenêtre est masquée.
- **Vinyle** utilise la pochette comme étiquette et tourne pendant la lecture. Cette animation est indépendante du moteur audio.
- **Audiophile** affiche les caractéristiques disponibles du flux et les réglages de traitement. Les valeurs inconnues sont omises. Le visualiseur de l’Audio Lab possède un mode projection et peut choisir un effet selon le genre indiqué dans les métadonnées.
- **Éditeur LRC** se trouve dans les réglages des paroles. Il importe un fichier local, ajuste le décalage, cale une ligne sur la lecture, permet d’annuler ou rétablir les modifications et exporte le fichier fourni par l’utilisateur. Le brouillon et les paroles enregistrées restent sur cet appareil.
- **Albums et artistes** affichent les disques, la durée mesurable, les albums associés et les crédits communs. Les titres les plus joués proviennent du profil actif. L’index local récupère les informations de disque, de piste et d’année à partir des tags lors du prochain passage.
- **Écran secondaire Windows** utilise une fenêtre indépendante et une session Electron isolée. Il reçoit uniquement l’état de lecture et les extraits affichés. Il ne contient aucun lecteur audio. Son visualiseur dispose d’un signal lorsque l’analyseur du lecteur est actif. Les réglages permettent de choisir un écran et de masquer les commandes.

## Vérification et retour arrière

Edge a validé le lecteur immersif, la projection, les visualiseurs, les pages de collection, l’éditeur LRC et les parcours audio existants sur des fichiers de test. L’application Windows compilée est testée avec un profil temporaire. La comparaison avant/après utilise le même extrait WAV et les mêmes paroles de test.

L’écran secondaire a été ouvert et commandé sur la machine Windows de test. Le déplacement sur un second moniteur physique, Safari sur iPhone et les sessions de plusieurs heures restent à vérifier.

Pour revenir en arrière en développement, crée une branche depuis `intelligence-720-verified` ou utilise l’installateur 7.20 local. La migration SQLite ajoute un champ de métadonnées et préserve les fichiers, les identifiants, les comptes et les bibliothèques. La production reste hors de ce cycle de validation locale.
