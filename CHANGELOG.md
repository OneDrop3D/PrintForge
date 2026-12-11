# Journal des versions

## Version 0.1.14

- **Stylo** : nouvel onglet (CORE One seulement) pour tracer au stylo sur une feuille A5. Importez un dessin SVG ou écrivez un texte (accents compris). Une couleur = un stylo, chacun avec son profil (stylo bille, feutre, marqueur, crayon ou personnalisé). L'aperçu rejoue le tracé ; « Envoyer et tracer » l'envoie à l'imprimante, qui vous guide pas à pas. Il faut un firmware OneDrop3D avec le mode stylo ; sinon, « Enregistrer le fichier… ».

---

## Version 0.1.13

- **Versions bêta** : sous « Mises à jour », la case « Recevoir les versions bêta » (décochée au départ) propose les nouvelles versions avant les autres, pour les essayer ; elles sont marquées « (bêta) » et peuvent contenir des erreurs.
- **Firmware** : nouvelle case « Autoriser les versions bêta » sous la liste des versions (décochée au départ). Décochée, PrintForge ne propose que les firmwares normaux, de l'imprimante comme du MMU ; cochée, les firmwares bêta apparaissent aussi, marqués « (bêta) ».
- **Imprimante** : « Chercher sur le réseau » trouve aussi l'imprimante quand elle ne s'annonce pas (PrusaLink activé après son démarrage, Wi-Fi qui filtre Bonjour), en interrogeant les appareils du réseau de l'ordinateur ; si rien n'est trouvé, le message montre le réseau de l'ordinateur (par exemple 192.168.1.x) pour le comparer à l'adresse de l'imprimante, et place le curseur dans le champ de l'adresse.
- **Thèmes** : nouvel onglet pour créer vos thèmes d'écran : nom, catégorie, couleurs, image de fond, image de démarrage, sons et couleur des LED, avec l'aperçu de l'accueil de l'imprimante en taille réelle. Vos thèmes sont gardés sur cet ordinateur, rangés par catégories que vous créez et renommez ; chacun se modifie, se duplique, se supprime, s'exporte ou s'importe en fichier `.od3t`.
- **Thèmes, couleurs** : l'éditeur montre en direct si le texte reste lisible (4,5:1 au moins, la règle de l'imprimante) et propose « Corriger les couleurs » avant que l'imprimante ne refuse le thème.
- **Thèmes, images** : glissez votre image, puis cadrez-la et zoomez ; sous les textes de l'accueil, elle est assombrie juste assez pour qu'ils restent lisibles (« Montrer les zones calmes » les fait voir). La vignette du thème en est tirée toute seule.
- **Thèmes, sons** : une mélodie par moment (démarrage, confirmation, retour, erreur, alerte, impression terminée, calibration réussie, toucher), parmi des mélodies toutes faites ou note par note, à écouter sur l'ordinateur.
- **Thèmes, modèles à compléter** : un modèle par écurie et par pilote de F1, et pour les équipes de France de football et de rugby, avec leurs couleurs et leurs sons. « Chercher une image » ouvre une recherche d'images dans votre navigateur : vous choisissez et téléchargez vous-même l'image, PrintForge n'en télécharge jamais.
- **Thèmes, vers l'imprimante** : par le réseau, la liste des thèmes de l'imprimante et sa place libre, l'envoi et le retrait d'un thème, et « Synchroniser », qui envoie ce qui manque ; ou sur une clé USB, dans le dossier `OD3D_THEMES`, à importer depuis Réglages › Écran › Thème. Il faut un firmware OneDrop3D qui connaît les thèmes personnels : sinon, PrintForge le dit.
- **Linux** : PrintForge existe aussi pour Linux (PC 64 bits ; Ubuntu 22.04, Debian 12, Fedora 36 ou plus récents), en paquet `.deb`, `.rpm` ou AppImage. Tout y marche comme sur Mac et Windows : la clé USB est reconnue, son format vérifié (FAT32, MBR) puis elle est éjectée ; les mises à jour s'installent depuis l'application (une AppImage se remplace elle-même et redémarre). Pour le firmware du MMU3, le compte doit avoir accès aux ports série (groupe `dialout`) : PrintForge explique quoi faire s'il ne l'a pas.

---

## Version 0.1.12

- **Versions bêta** : sous « Mises à jour », la case « Recevoir les versions bêta » (décochée au départ) propose les nouvelles versions avant les autres, pour les essayer ; elles sont marquées « (bêta) » et peuvent contenir des erreurs.
- **Firmware** : nouvelle case « Autoriser les versions bêta » sous la liste des versions (décochée au départ). Décochée, PrintForge ne propose que les firmwares normaux, de l'imprimante comme du MMU ; cochée, les firmwares bêta apparaissent aussi, marqués « (bêta) ».

---

## Version 0.1.11

- **Musique** : le fichier MIDI est joué à trois voix (la mélodie et une 2e voix sur les deux moteurs du haut, la basse sur le plateau) au lieu d’une seule note sur l’axe X, et les accords de moins de 40 ms d’un morceau joué par un humain sont lissés : la mélodie se reconnaît bien mieux. Sur une clé USB, le fichier MIDI est copié à côté du G-code, pour l’écran Musique des moteurs de l’imprimante. L’imprimante n’affiche plus l’avertissement « pas tranché pour l’input shaping » en lançant la musique.

---

## Version 0.1.10

- **Firmware** : un choix « Imprimante » au-dessus de la liste des versions (CORE One, One+ et One+ Gen2 ; CORE One L ; CORE One INDX ; CORE One L INDX). Chaque modèle reçoit son propre firmware. L’imprimante reliée est reconnue toute seule, le choix est gardé pour préparer la clé d’une autre imprimante, et l’installation par le réseau refuse un firmware fait pour un autre modèle.
- **Anglais** : l’application existe aussi en anglais. Elle prend la langue de l’ordinateur (français sur un ordinateur en français, anglais sinon), et le bouton FR / EN de l’en-tête change de langue. Les messages d’erreur, la demande d’accès au réseau local sur Mac et l’installateur Windows suivent aussi la langue.

---

## Version 0.1.8

- **Firmware du MMU3** : sur CORE One, la carte indique d’activer d’abord « Préparer la mise à jour USB du MMU » sur l’imprimante (OneDrop3D 8.0.2.27 ou plus récent), puis de toucher « Terminer » après l’installation.
- **Firmware du MMU3** : l’installation n’échoue plus avec « Le MMU ne répond plus (Operation timed out) » : la présentation au chargeur du MMU suit celle d’avrdude (une commande à la fois, nouvel essai si le chargeur ne répond pas encore), et un message d’erreur nomme la commande restée sans réponse.
- **Firmware du MMU3** : un MMU que l’ordinateur ne voit pas s’installe quand même, comme dans PrusaSlicer : « Installer sur le MMU » demande d’appuyer sur le bouton reset du MMU et attend son mode de mise à jour 30 s.

---

## Version 0.1.7

- **Installation sur Mac** : le fichier .dmg montre l'application à côté d'un raccourci « Applications » ; il suffit de glisser l'une sur l'autre, sans ouvrir de Finder.
- **Firmware** : un bouton « Actualiser la liste » relit les versions de la CORE One et du MMU3 sur GitHub ; la liste se relit aussi toute seule en ouvrant l'onglet Firmware si elle a plus de 5 minutes.
- **Firmware du MMU3** : installation du firmware du MMU par le port USB de sa carte, version OneDrop3D ou officielle Prusa, vérifiée avant et après l'écriture.
- **Windows** : l'installeur Windows est de nouveau construit.

---

## Version 0.1.0
- Première version : connexion à l'imprimante par PrusaLink, liste et installation du firmware (réseau ou clé USB), envoi de G-code, musique MIDI jouée par les moteurs, mises à jour automatiques.
