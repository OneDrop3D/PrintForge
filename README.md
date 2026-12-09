# OneDrop PrintForge — pour Prusa CORE One

Application gratuite pour les propriétaires d'une Prusa CORE One qui utilisent le **firmware OneDrop3D** ([OneDrop3D/Prusa-Firmware-Buddy](https://github.com/OneDrop3D/Prusa-Firmware-Buddy)). Ce n'est pas un produit Prusa Research.

- **Imprimante** : trouve l'imprimante sur le réseau local (annonce Bonjour de PrusaLink, sinon interrogation des appareils du même réseau) et affiche son état. Si l'imprimante est sur un autre réseau, saisissez son adresse.
- **Firmware** : liste les versions OneDrop3D et officielles de votre imprimante (CORE One, One+ et One+ Gen2, CORE One L, et leurs versions INDX ; l’imprimante reliée est reconnue toute seule), puis les installe par le réseau (firmware OneDrop3D 8.0.2.2 ou plus récent) ou en préparant une clé USB toute seule.
- **Envoyer** : envoie un G-code et lance l'impression ; transforme un fichier MIDI en musique jouée par les moteurs.
- **Thèmes** : vos thèmes pour l'écran de l'imprimante (firmware OneDrop3D avec les thèmes personnels), rangés par catégories que vous créez et renommez, et gardés sur cet ordinateur. L'éditeur règle le nom, la catégorie, les couleurs (avec le contrôle de lisibilité de l'imprimante et une correction en un clic), l'image de fond (glissée, cadrée, zoomée), l'image de démarrage, une mélodie par moment (toutes faites ou note par note, écoutées sur l'ordinateur) et la couleur des LED, avec l'aperçu de l'accueil en taille réelle (480 × 320). Des modèles à compléter (écuries et pilotes de F1, équipes de France) ont les couleurs et les sons, sans image : « Chercher une image » ouvre une recherche dans votre navigateur, et c'est vous qui téléchargez l'image. Les thèmes partent à l'imprimante par le réseau (liste, envoi, retrait, place libre, « Synchroniser ») ou sur une clé USB (dossier `OD3D_THEMES`), et s'exportent ou s'importent en fichiers `.od3t`. Format : `doc/od3d/THEME_PERSO.md` du firmware.
- **Firmwares bêta** : la case « Autoriser les versions bêta » de l'onglet Firmware ajoute à la liste les firmwares publiés en bêta (pas encore essayés sur une imprimante) ; décochée, seuls les firmwares normaux sont proposés.
- **Mises à jour** : l'application se met à jour elle-même ; avec « Recevoir les versions bêta », elle propose aussi les versions bêta, avant les autres.
- **Langues** : français ou anglais, selon la langue de l'ordinateur ; le bouton FR / EN de l'en-tête change de langue.
- **Systèmes** : Mac (Apple Silicon), Windows (64 bits) et Linux (PC 64 bits).

Le premier firmware OneDrop3D s'installe à la main : il faut casser une fois l'« appendice » de la carte xBuddy (geste irréversible, voir l'article de Prusa).

## Nouveautés de la version 0.1.0
- Première version : imprimante, firmware, envoi de fichiers et musique.

## Linux
Paquets pour PC 64 bits, Ubuntu 22.04, Debian 12, Fedora 36 ou plus récents :
- **.deb** (Ubuntu, Debian, Mint…) : `sudo apt install "./OneDrop PrintForge_<version>_amd64.deb"`
- **.rpm** (Fedora, openSUSE…) : `sudo dnf install "./OneDrop PrintForge-<version>-1.x86_64.rpm"`
- **AppImage** (toutes) : rendez le fichier exécutable (`chmod +x`), puis lancez-le. Ses mises à jour le remplacent sur place.

La clé USB est trouvée par `lsblk` et éjectée par `udisksctl` (présents sur les bureaux courants ; sans udisks, éjectez-la vous-même). Pour le firmware du MMU3, le compte doit avoir accès aux ports série : `sudo usermod -aG dialout $USER` (`uucp` sur Arch), puis fermer la session et la rouvrir.

## Construire
`./build.sh` (Mac, application signée), `./build.sh mac` (installeur .dmg dans `dist/`). Windows et Linux : workflow GitHub `build.yml` (entrée `systemes`, par exemple `windows,linux`) ; Linux donne le .deb, le .rpm et l'AppImage dans une release provisoire `ci-<run>-printforge-linux`, que le Publieur récupère.
