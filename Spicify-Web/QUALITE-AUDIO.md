# Qualités audio dans Spicify V5.60

Spicify lit les originaux par défaut. Les copies préencodées sont facultatives et ne sont pas ajoutées comme titres dans le catalogue. Le serveur vérifie leur codec, leur débit nominal et leur durée avant de les proposer.

Pour un original `Album/Titre.mp3` dans le dossier du catalogue, place chaque copie que tu souhaites proposer dans ce même catalogue sous les chemins suivants :

| Qualité | Chemin relatif au catalogue |
|---|---|
| AAC 96 kb/s | `_spicify-quality/aac96/Album/Titre.mp3.m4a` |
| AAC 128 kb/s | `_spicify-quality/aac128/Album/Titre.mp3.m4a` |
| AAC 256 kb/s | `_spicify-quality/aac256/Album/Titre.mp3.m4a` |
| MP3 320 kb/s | `_spicify-quality/mp3320/Album/Titre.mp3.mp3` |

Choisis un titre puis ouvre **Paramètres → Qualité audio** pour voir les versions disponibles. Le choix s’applique à la prochaine lecture ou au prochain téléchargement. En cas de version indisponible, Spicify sert l’original. Une source sans perte conserve son format. Aucun transcodage n’est lancé sur Render.
