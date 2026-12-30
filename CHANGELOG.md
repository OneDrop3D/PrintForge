# Journal des versions

## Version 0.1.38

- **Erreurs de l'imprimante** : quand le firmware a planté, PrintForge le dit dans un bandeau, avec le code, ce que c'est et quoi faire. « Copier » copie le rapport, « Envoyer le rapport » le montre en entier avant de l'envoyer.
- **Rapports d'erreur** : rien ne part sans votre accord. Les rapports acceptés sont publics (GitHub, OneDrop3D/erreurs-firmware) ; les suivants partent alors seuls, et cela s'arrête dans Réglages.

---

## Version 0.1.37

- **Grandes fenêtres** : les pages prennent toute la largeur, sans vide à droite. Sur un très grand écran, le texte et les images grandissent aussi.
- **PrintForge OS** : c’est le nouveau nom du firmware OneDrop3D pour l’imprimante. L’écran de l’imprimante l’affichera avec une prochaine version du firmware.

---

## Version 0.1.36

- **Vos pièces** : dans Réglages, activez ou désactivez ce que possède chaque imprimante (essuie-buse, courroies, joints, capot, aération, filtre). L’image 3D suit. Une CORE One simple peut recevoir les pièces de la Gen 2.
- **Barre de gauche** : elle a maintenant la même largeur sur toutes les pages.

---

## Version 0.1.35

- **Nouvelle interface** : les pages sont rangées dans une barre à gauche (en bas sur téléphone), avec un accueil qui montre votre imprimante en 3D, son état et la suite.
- **Plusieurs imprimantes** : ajoutez-en autant que vous voulez, donnez-leur un nom et un groupe, choisissez leur modèle, leur porte-bobine et leur filtre à air, dans Réglages.
- **Envoyer** : un G-code peut partir vers une imprimante, un groupe ou toutes, l'une après l'autre.
- **Manuel** : 12 guides en images, dont la première installation du firmware avec la clé USB préparée sur place.
- **Entretien** : ce qu'il faut contrôler et quand, pour chaque imprimante, avec un rappel sur l'accueil.
- **Langues** : l'accueil, le manuel, l'entretien et les réglages existent aussi en tchèque, allemand, espagnol, italien et polonais.

---

## Version 0.1.33

- **Interface refaite, sur ordinateur, tablette et téléphone** : l'ardoise pour ce qui vient de l'imprimante, le papier pour vos réglages, et une goutte de filament sous l'onglet ouvert. Claire ou sombre, dans une police faite pour rester lisible (Atkinson Hyperlegible).
- **Imprimante** : trois cadrans (buse, plateau, impression) et un dessin de l'imprimante où la pièce monte avec l'impression.
- **Grand écran** : deux colonnes qui remplissent la fenêtre. Dans l'éditeur de thème, l'aperçu reste en vue pendant que vous réglez les couleurs.
- **Moins de texte** : les longues explications sont rangées sous « Comment la relier », « Les étapes », « Ce que fait PrintForge »… : un clic les ouvre.
- **Stylo** : plus rien ne couvre la feuille. Les outils, le zoom et la légende sont à côté d'elle ; l'action principale est « Ajouter » tant que la feuille est vide, puis « Envoyer ».
- **Téléphone et pliant** : l'atelier Stylo prend tout l'écran, ses commandes tiennent dans une bande, les fenêtres montent du bas et les pages de réglages se suivent côte à côte.
- **Calcul plus rapide** : le tracé, les images, les modèles 3D et les thèmes sont maintenant calculés par un moteur écrit en Rust.

---

## Version 0.1.30

- **Stylo, tester un stylo** : dans Ma trousse, « Tester ce stylo » trace 6 essais numérotés en gros : pointe (remplissage), appui, vitesse ou écriture. Choisissez le plus beau numéro : le réglage va dans le stylo, avec Annuler. Quatre tests tiennent sur une feuille.
- **Stylo, Mes profils** : un profil de stylo à vous garde aussi ses réglages des ronds (accélération dans les courbes, coupe des ronds et des longs traits) quand PrintForge redémarre.
- **Stylo, vitesses** : plus de plafond logiciel. Le tracé et le stylo levé vont jusqu'à 350 mm/s, la limite de l'imprimante (au-dessus de 150 mm/s, il faut le firmware od3d-9.1.0.52 ou plus récent ; en mode silencieux, l'imprimante plafonne à 160 mm/s et 2 500 mm/s²). Chaque stylo a aussi son accélération (500 à 10 000 mm/s², 1 500 d'office), écrite dans le fichier ; la durée annoncée en tient compte.
- **Stylo, tester un stylo** : le test de vitesse trace six traits sur toute la largeur de la feuille, assez longs pour que chaque vitesse soit vraiment atteinte (de la moitié au triple de celle du stylo, jusqu'à 350 mm/s). Nouveau test d'accélération : six zigzags à angles vifs, de 1 000 à 10 000 mm/s². Pour ces deux tests, la question devient « Quel est le plus rapide encore beau ? », et la fenêtre d'envoi dit si le firmware de l'imprimante plafonne encore à 150 mm/s.
- **Stylo, régler un stylo** : dans Ma trousse, « Régler ce stylo » règle tout ce qui se juge sur le papier, en deux feuilles de 4 bandes : vitesse, appui, pointe et levée, puis accélération, ronds, attente à la pose et écriture (la 2e feuille est tracée avec vos réponses de la 1re, l'accélération à la vitesse choisie). Les essais de vitesse et d'accélération restent en haut de la feuille, loin de la vitre. Une question par bande, six gros boutons, « Arrêter là » garde les réponses déjà données, Annuler. À la fin, le stylo prend les valeurs et un profil à son nom est enregistré dans « Mes profils ». La force du calage dépend du type de stylo choisi. Un test ou un réglage en cours est gardé (changement de langue, redémarrage) : en commencer un autre demande d'abord s'il faut l'abandonner. « Tester ce stylo » propose aussi les nouveaux tests seuls (ronds, attente, levée).
- **Stylo, ajouter un stylo** : « Ajouter un stylo » demande « Quel stylo ? » en trois grands choix : Feutre, Stylo bille (Bic) ou Autre (feutre large, marqueur, crayon, pointe fine, et vos profils). Le nom et la couleur sont déjà remplis. Puis « Régler ce stylo maintenant ? » : Oui trace les feuilles de réglage, Plus tard dit où les retrouver.
- **Android** : PrintForge existe pour les téléphones et tablettes Android (fichier .apk), avec les mêmes fonctions que sur ordinateur. La clé USB et le câble du MMU demandent un ordinateur : l’application le dit en une ligne, à leur place. « Ouvrir avec » aussi : sur Android, un projet s’ouvre par Projet › Ouvrir…, et une imprimante qui change d’adresse se relie de nouveau par son code.
- **Téléphone et pliant** : sur téléphone (Z Flip 8, Z Fold 8 fermé), les onglets passent en bas, la feuille du Stylo prend toute la largeur, la scène et les réglages s’ouvrent en tiroirs par deux boutons. Sur un pliant ouvert (Z Fold 8 et 8 Ultra) ou une petite tablette, la feuille et les réglages sont côte à côte, et à demi plié chacun a son pan.
- **Au doigt** : pincer pour zoomer et glisser à deux doigts, sur la feuille et dans l’aperçu ; appui long sur un objet pour son menu ⋯ ; « Choisir plusieurs » pour aligner, répartir et grouper sans touche Maj ; boutons et poignées de 44 px. Sur Android, la touche Retour ferme d’abord le tiroir, le menu ou la fenêtre ouverts.
- **Envoyer par Prusa Connect** : dans le menu Envoyer du Stylo, et proposé quand l’imprimante ne répond pas (vous êtes sur un autre réseau). Le fichier est enregistré, puis Prusa Connect s’ouvre : choisissez l’imprimante et ce fichier. C’est Prusa qui chiffre l’envoi.
- **Windows et Linux** : un projet ouvert par « Ouvrir avec » pendant que PrintForge tourne va dans l’application déjà ouverte, au lieu d’en lancer une seconde.
- **Raccourcis, pour le ClickDeck** : Cmd/Ctrl + 1 à 5 ouvrent les onglets. Dans l'atelier Stylo, Cmd/Ctrl + T ajoute un texte, Cmd/Ctrl + Entrée ouvre l'envoi de la feuille, Cmd/Ctrl + = et − zooment, Cmd/Ctrl + 0 ajuste. Les infobulles les montrent.

---

## Version 0.1.19

- **Stylo, calage sur la feuille** : chaque stylo indique à l'imprimante où il commence son dessin. Avec le firmware od3d-9.1.0.51 ou plus récent, elle y touche la feuille pour régler la hauteur de la pointe, et le petit point du toucher est recouvert par le trait (avant, et avec un firmware plus ancien : dans la poche de la base). La durée annoncée compte ce toucher, environ 5 s par stylo.

---

## Version 0.1.18

- **Stylo, outils de peinture** : une barre « Outils » à gauche de la feuille. **Remplir** : survolez une zone fermée par des traits pour la voir, cliquez pour la remplir au stylo choisi (plein, hachures, hachures croisées ou tours) ; une zone ouverte est montrée en rouge, avec l'endroit par où elle s'échappe et la tolérance qui la fermerait ; la zone peut aussi venir des couleurs d'une image. **Pinceau** pour peindre une zone, **Gomme** pour effacer les objets placés dessous, **Crayon** pour dessiner à main levée (le tremblement est lissé, les angles restent). Échap revient à la sélection.
- **Stylo, miroir** : un objet se retourne de gauche à droite ou de haut en bas.
- **Stylo, plusieurs objets** : Maj + clic, ou Maj + glisser un rectangle, pour en choisir plusieurs ; on les déplace ensemble, on les aligne (gauche, centre, droite, haut, milieu, bas), on les répartit, on les groupe.

---

## Version 0.1.17

- **Stylo, atelier** : l'onglet Stylo est rangé comme PrusaSlicer. Les outils sont en haut (Projet, Annuler, Rétablir, Ajouter, Dupliquer, Supprimer, Centrer, Réglages) ; la scène (le plateau et ses objets) à gauche ; la feuille ou l'aperçu en grand au centre ; les réglages du plateau ou de l'objet choisi à droite, avec l'estimation et « Envoyer » en bas.
- **Stylo, aperçu en grand** : « Préparer | Aperçu » bascule la grande vue du centre (ou la touche Tab). Un curseur vertical montre les stylos dans l'ordre, un curseur horizontal l'avancement dans le stylo ; « Lire » avec la vitesse. La légende donne chaque stylo et sa durée, avec une case pour le cacher. Les encres qui se superposent foncent comme sur le papier.
- **Stylo, panneaux réglables** : la scène et le panneau des réglages se règlent en largeur (glisser la poignée, double-clic pour revenir) et se replient ; les largeurs sont gardées.
- **Stylo, retirer un stylo** : chaque stylo du plateau a son bouton « Retirer ». Un profil de stylo à soi a sa poubelle « Supprimer ce profil » à côté de son type. Les deux se défont avec « Annuler ».
- **Stylo, scène** : chaque objet a son icône, ses stylos, un œil (cacher), un cadenas (il n'est plus ni choisi ni déplacé sur la feuille) et un menu ⋯ (Renommer, Dupliquer, Monter, Descendre, Supprimer). On change l'ordre en glissant.
- **Stylo, projet** : le nom du projet et « modifié » sont dans la barre. Le menu Projet donne Nouveau, Ouvrir, Enregistrer, Enregistrer sous et Exporter.
- **Stylo, image du dessin** : le fichier à tracer contient maintenant une image du dessin, cadrée sur lui (chaque trait à la couleur et à l'épaisseur de son stylo). L'imprimante la montre dans l'onglet Imprimer, sur l'accueil et dans « Avant l'impression » ; PrusaLink et Prusa Connect aussi. Pendant le tracé, il faudra le prochain firmware OneDrop3D.
- **Stylo, plateaux** : un projet peut avoir plusieurs plateaux (une feuille chacun). « + » en ajoute un, qui reprend les stylos et le tracé du plateau choisi ; le menu ⋯ d'un plateau le renomme, le duplique, le monte, le descend ou le supprime. La bande des plateaux, sous la feuille, montre chacun avec son image et sa durée.
- **Stylo, d'un plateau à l'autre** : un objet passe sur un autre plateau en le glissant (dans la scène ou sur la bande), ou par ⋯ › Déplacer vers ; Cmd+C et Cmd+V copient un objet.
- **Stylo, envoyer** : « Envoyer ▾ » envoie ce plateau ou tous les plateaux (un fichier par plateau, le premier lancé si on le veut), ou les exporte dans un dossier. Avant l'envoi, une fenêtre montre chaque plateau, les stylos à préparer dans l'ordre, la durée, le fichier et l'imprimante. Après un tracé, « Tracer le plateau suivant ».
- **Projet** : Nouveau, Ouvrir, Enregistrer et Enregistrer sous passent par les fenêtres du système (Cmd+N, Cmd+O, Cmd+S, Maj+Cmd+S) ; les 10 derniers projets sont dans « Récents ». Un double-clic sur un fichier `.pfstylo` l'ouvre dans PrintForge, un projet glissé sur la fenêtre aussi.
- **Projet, sauvegarde** : le projet est sauvegardé tout seul quelques secondes après chaque changement ; après un arrêt imprévu, PrintForge propose de le reprendre. Avant de fermer, il demande s'il faut enregistrer les changements (la fenêtre se ferme toujours : sans réponse en 3 secondes, ou à une deuxième demande). Les projets de la 0.1.16 s'ouvrent en un seul plateau.
- **Stylo, réglages comme PrusaSlicer** : « Réglages » (ou « Tous les réglages… ») ouvre des pages rangées par famille : **Tracé** (Vitesses, Chemin, Courbes, Images), **Stylos** (Ma trousse, Pointe et pression, Vitesse, Levée et pose), **Feuille** (Format, Marges, Limites de l'imprimante). Chaque réglage a son unité, sa phrase d'aide, et une flèche orange qui remet la valeur du profil. Le panneau de droite ne garde que l'essentiel.
- **Stylo, niveaux** : Simple, Avancé et Expert, chacun avec sa pastille de couleur et son nom.
- **Stylo, recherche** : Cmd+F cherche un réglage ; un clic ouvre sa page et le montre.
- **Stylo, favoris** : une étoile met un réglage dans le panneau de droite ; « Ranger » change leur ordre.
- **Stylo, profils** : en haut du Tracé et des Stylos, le profil choisi (avec un cadenas s'il est d'origine), et Enregistrer sous, Renommer, Supprimer. **Ma trousse** rassemble tous vos profils de stylo : renommer, dupliquer, supprimer.
- **Stylo, 11 façons de tracer une image**, choisies dans une grille de petites images : Trait, Contours, Hachures, Contour et hachures, Remplissage concentrique, Hachures croisées, Lignes ondulées, Spirale, Trait continu, Pointillisme, Courbes de niveau. Une photo est reconnue toute seule et part en hachures croisées. Le mode Trait garde la taille des petits cercles et des croisements nets.
- **Stylo, plusieurs couleurs** : une image est séparée en couleurs, et chaque couleur va au stylo le plus proche ; on peut la changer, la fondre dans une autre ou ne pas la tracer ; « Créer les stylos de ces couleurs » les ajoute d'un coup. **Photo en couleurs (CMJN)** : quatre stylos, cyan, magenta, jaune et noir.
- **Stylo, polices** : 6 polices faites pour le stylo, avec tous les accents (Bâton, Attachée, Manuscrite, Classique, Gothique, Moderne), chacune montrée dans sa police, et les polices de l'ordinateur.
- **Stylo, formes et icônes** : « Ajouter » donne des formes (cœurs, étoiles, bulles de BD, cadres, flèches, spirale… et un gâteau d'anniversaire avec ses bougies) et 318 icônes au trait en 12 catégories, avec une recherche en français. Une forme, une icône ou un SVG peut se remplir de hachures, de hachures croisées ou de tours.
- **Stylo, modèles 3D** : ouvrez un STL ou un 3MF (une silhouette murale de Printables, par exemple) : il arrive à sa taille réelle, vu de dessus, de devant ou de côté, en silhouette, en arêtes ou en coupe ; chaque pièce colorée d'un 3MF a son stylo, et peut être cachée.
- **Stylo, durée de la séance** : le temps annoncé suit les vraies accélérations de l'imprimante et compte les calages, l'origine et la mesure du plateau ; vos changements de stylo sont en plus. L'écran de l'imprimante annonce une fin juste.
- **Stylo à bille** : il ralentit de lui-même dans les courbes serrées, et un long rond est coupé à chaque tour (le stylo se lève et reprend 1 mm en arrière). Réglable pour chaque stylo (Stylos › Vitesse, niveau Avancé).

---

## Version 0.1.16

- **Stylo, tracé « Trait »** : le milieu des traits d'une image est maintenant net et d'un seul geste. Plus de lignes qui tremblent, de barbes, de petites boucles aux croisements ni de lignes coupées ; une longue ligne passe d'un trait à travers ses croisements ; les zones pleines sont tracées par leur tour ; les angles vifs restent vifs. L'image de travail est mise à la taille qui convient à l'épaisseur de ses traits.
- **Stylo, réglages** : tout ce qui change le tracé est maintenant un réglage, rangé comme dans PrusaSlicer en trois parties : Tracé, Stylos, Feuille. « Simple » montre l'essentiel ; « Tous les réglages » montre le reste (vitesses stylo levé et de pose, raccord des traits proches, traits trop courts, précision des courbes, ordre du tracé, marges…), chacun avec son unité et une phrase d'aide.
- **Stylo, profils** : enregistrez vos réglages de tracé et vos stylos sous un nom, puis renommez-les ou supprimez-les. Un réglage changé montre une petite flèche qui remet la valeur du profil, et le profil dit « modifié ». Un projet rouvert garde ses valeurs, même si le profil a changé ou n'existe plus.
- **Stylo, pointe fine** : nouveau type de stylo pour les pointes fragiles (porte-mine, feutre très fin) : 20 g, vitesse et appui doux. La pression va maintenant de 10 à 200 g.
- **Stylo, limites** : une valeur au-delà de ce que l'imprimante accepte est refusée, avec la raison (« limite de l'imprimante »).
- **Stylo, images** : chaque image a son lissage (doux ou fidèle) et « Retirer les barbes ». En mode Trait, une ligne qui s'arrête juste à côté d'une autre la rejoint.
- **Stylo, fichier** : le fichier à tracer note en commentaire les réglages utilisés.
- **Imprimante, adresse qui change** : si la box donne une autre adresse à l'imprimante, PrintForge la retrouve tout seul sur le réseau, sans redemander le code, et le dit (« Imprimante retrouvée à … »). Pas retrouvée : un bouton « Chercher encore ». La clé n'est envoyée qu'à cette imprimante-là, reconnue par son adresse matérielle.
- **Stylo, réglages** : « Distance de raccord » est grisée quand « Raccorder les traits proches » est décoché.
- **Mises à jour** : comme Multibook, plus besoin de glisser l'application : « Mettre à jour » télécharge la nouvelle version avec une barre de progression, la vérifie, puis OneDrop PrintForge se ferme et se rouvre tout seul dans la nouvelle version. Cela vaut à partir de la mise à jour suivante : celle-ci s'installe encore comme avant.

---

## Version 0.1.15

- **Stylo, éditeur de feuille** : posez des images et des blocs de texte sur la feuille, puis déplacez-les, tournez-les, agrandissez-les, à la souris ou au clavier. Annuler et rétablir. Ce que vous voyez est ce qui sera tracé ; ce qui sort de la zone est en rouge.
- **Stylo, images** : glissez une image (PNG, JPEG ou SVG) sur la feuille, ou utilisez « Image » : elle arrive au centre, déjà choisie. Le clair est retiré tout seul ; un curseur « Garder plus / Garder moins » ajuste. Trois façons de la tracer : Trait (un seul passage au milieu de chaque trait, choisi tout seul pour un dessin), Contours, Hachures.
- **Stylo, pression** : chaque stylo a une pression en grammes (80 g par défaut), envoyée à l'imprimante ; un firmware qui ne la connaît pas l'ignore.
- **Stylo, dessins au trait** : un dessin dont les traits sont des formes pleines (souvent les SVG vectorisés) est tracé d'un seul passage au milieu de chaque trait, et non plus des deux côtés. Les courbes tirées d'une image sont lissées ; les traits plus courts que la pointe sont ôtés, et les traits qui se touchent s'enchaînent sans lever le stylo : moins de pâtés.
- **Stylo, vitesses** : chaque stylo a sa vitesse de tracé, de stylo levé, de pose et de levée, et trois allures en un clic : Soigné, Normal, Rapide.
- **Stylo, enchaîner** : « Tracer encore » renvoie le même fichier pour la feuille suivante.
- **Stylo, projets** : « Enregistrer le projet… » et « Ouvrir un projet… » (fichier `.pfstylo`, images comprises).
- **Stylo, zone** : la bande du haut que le stylo n'atteint pas passe à 40 mm, pour qu'un gros stylo atteigne tout le dessin.
- **Lisibilité** : texte plus grand (16 px), lignes plus courtes, interligne plus aéré, dans tous les onglets.
- **Imprimante** : la clé de l'imprimante est rangée dans le trousseau de l'ordinateur, et ne sert qu'à l'adresse où vous l'avez saisie. Une nouvelle adresse demande le code ou le mot de passe.
- **Clé USB** : PrintForge vous demande votre accord avant d'écrire sur une clé (firmware, musique, thèmes), avec le nom de la clé et ce qui sera écrit.
- **Stylo** : un dessin trop gros ou piégé ne fige plus l'application : il est arrêté, avec la raison. Le tracé est calculé en arrière-plan.
- **Stylo** : changer de langue garde le dessin, les stylos et les réglages ; ils sont aussi retrouvés à la prochaine ouverture.
- **Mises à jour** : l'application n'installe que des fichiers des publications OneDrop3D.
- **Stylo** : nouvel onglet (CORE One seulement) pour tracer au stylo sur une feuille A5. Importez un dessin SVG ou écrivez un texte (accents compris). Une couleur = un stylo, chacun avec son profil (stylo bille, feutre, marqueur, crayon ou personnalisé). L'aperçu rejoue le tracé ; « Envoyer et tracer » l'envoie à l'imprimante, qui vous guide pas à pas. Il faut un firmware OneDrop3D avec le mode stylo ; sinon, « Enregistrer le fichier… ».

---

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
