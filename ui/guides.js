/* Le Manuel : les guides, leurs images et les produits. Fait par printforge-maquettes/refonte/vers-app.mjs : ne pas modifier ici. */
const MANUEL = {
 "guides": [
  {
   "id": "installation",
   "titre": "Première installation du firmware",
   "categorie": "Firmware",
   "quand": "Une seule fois",
   "image": "<span class=\"schema\"><img src=\"img/inst-zone.webp\" alt=\"Carte xBuddy entière, sceau entouré\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><circle cx=\"37.8\" cy=\"20.3\" r=\"4.2\"/><path d=\"M33.8 18.8 15.0 12.0\"/><path d=\"M35.1 22.4 15.0 25.5\"/><path d=\"M35.0 27.0 15.0 42.0\"/><path d=\"M45.5 26.7 86.0 25.0\"/></svg><b style=\"left:15.0%;top:19.2%\">Sceau</b><b style=\"left:15.0%;top:40.8%\">Capteur de porte</b><b style=\"left:15.0%;top:67.2%\">Port USB-C</b><b style=\"left:86.0%;top:40.0%\">Grosse puce</b></span>",
   "faits": [
    [
     "Fréquence",
     "Une seule fois"
    ],
    [
     "Pièce",
     "Sceau de la carte xBuddy"
    ],
    [
     "Imprimante",
     "Éteinte et débranchée"
    ]
   ],
   "titresMateriel": [
    "Pour ouvrir",
    "Pour le sceau",
    "Pour installer"
   ],
   "materiel": [
    "<span data-pour=\"one plus gen2\">Clé Torx T10</span><span data-pour=\"l lplus\">Clé Torx T10 et clé Allen 2,5 mm</span>",
    "Petit tournevis plat ou pince fine",
    "Clé USB en FAT32, schéma MBR"
   ],
   "avant": "<p class=\"att\"><strong>C’est irréversible et c’est votre décision.</strong> Sans ce geste, l’imprimante refuse tout firmware non officiel. Prusa indique que casser le sceau n’annule pas la garantie, mais décline toute responsabilité pour les dommages que l’imprimante pourrait ensuite causer. Les firmwares officiels s’installent sans y toucher.</p><div class=\"ligne\"><span>Images pour :</span><b data-modele></b><button type=\"button\" class=\"lien\" data-ouvrir=\"reglages\">Changer de modèle</button></div>",
   "voir": [],
   "etapes": [
    {
     "titre": "Mettre le firmware sur la clé USB",
     "image": "<span class=\"schema\"><img src=\"img/inst-cle.webp\" alt=\"Clé USB\" width=\"1000\" height=\"625\"></span>",
     "points": [],
     "cle": true
    },
    {
     "titre": "Éteindre et débrancher",
     "image": "<span class=\"schema\"><img src=\"img/inst-debrancher.webp\" alt=\"Prise secteur à l’arrière de l’imprimante\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><path d=\"M49.3 40.4 64.0 54.0\"/></svg><b style=\"left:64.0%;top:86.4%\">Prise secteur</b></span>",
     "points": [
      "Éteignez l’imprimante, puis débranchez le câble secteur, à l’arrière.",
      "Attendez au moins 10 minutes, imprimante froide."
     ],
     "attention": "N’ouvrez jamais le boîtier avec l’imprimante branchée.",
     "pour": "one plus gen2"
    },
    {
     "titre": "Éteindre et débrancher",
     "image": "<span class=\"schema\"><img src=\"img/l-debr.webp\" alt=\"Arrière de la CORE One L\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><path d=\"M50.7 25.6 72.0 47.0\"/></svg><b style=\"left:72.0%;top:75.2%\">Prise secteur</b></span>",
     "points": [
      "Éteignez l’imprimante, puis débranchez le câble secteur, à l’arrière.",
      "Attendez au moins 10 minutes, imprimante froide."
     ],
     "attention": "N’ouvrez jamais le boîtier avec l’imprimante branchée.",
     "pour": "l lplus"
    },
    {
     "titre": "Trouver le boîtier de l’électronique",
     "image": "<span class=\"schema\"><img src=\"img/inst-boitier.webp\" alt=\"Boîtier de l’électronique, à l’arrière\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><path d=\"M59.2 36.7 73.5 7.0\"/></svg><b style=\"left:73.5%;top:11.2%\">Boîtier de l’électronique</b></span>",
     "points": [
      "Placez-vous derrière l’imprimante.",
      "C’est le boîtier de droite. Celui de gauche est l’alimentation : ne l’ouvrez pas."
     ],
     "attention": "L’alimentation peut rester dangereuse même débranchée.",
     "pour": "one plus gen2"
    },
    {
     "titre": "Retirer les 6 vis",
     "image": "<span class=\"schema\"><img src=\"img/inst-vis.webp\" alt=\"Les 6 vis du couvercle, en orange\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"></svg><b style=\"left:15.0%;top:14.4%\">6 vis</b></span>",
     "points": [
      "Utilisez la clé Torx T10 : trois vis de chaque côté.",
      "Gardez-les dans une petite boîte."
     ],
     "pour": "one plus gen2"
    },
    {
     "titre": "Ouvrir le couvercle",
     "image": "<span class=\"schema\"><img src=\"img/inst-ouvert.webp\" alt=\"Couvercle retiré, carte xBuddy visible\" width=\"1000\" height=\"625\"></span>",
     "points": [
      "Retirez-le doucement, sans tirer sur les câbles.",
      "Touchez une partie métallique du châssis avant la carte, pour vous décharger de l’électricité statique."
     ],
     "pour": "one plus gen2"
    },
    {
     "titre": "Retirer le module Wi-Fi",
     "image": "<span class=\"schema\"><img src=\"img/l-wifi.webp\" alt=\"Module Wi-Fi de la CORE One L\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><path d=\"M52.1 35.7 25.0 52.0\"/></svg><b style=\"left:25.0%;top:83.2%\">Module Wi-Fi</b></span>",
     "points": [
      "À l’arrière, retirez sa vis avec la clé Allen 2,5 mm.",
      "Tirez le module tout droit vers le bas : il est branché par huit petites broches."
     ],
     "pour": "l lplus"
    },
    {
     "titre": "Retirer les deux vis du capot",
     "image": "<span class=\"schema\"><img src=\"img/l-vis.webp\" alt=\"Les deux vis, vues de l’intérieur\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><circle cx=\"21.3\" cy=\"32.0\" r=\"2.4\"/><path d=\"M21.1 34.4 20.0 56.0\"/><circle cx=\"52.8\" cy=\"32.0\" r=\"2.4\"/><path d=\"M54.5 33.7 76.0 56.0\"/></svg><b style=\"left:20.0%;top:89.6%\">Vis 1</b><b style=\"left:76.0%;top:89.6%\">Vis 2</b></span>",
     "points": [
      "Elles sont à l’intérieur de l’imprimante, sur la paroi du fond.",
      "Retirez-les avec la clé Torx T10."
     ],
     "attention": "Ne touchez pas à la vis placée juste sous celle de droite.",
     "pour": "l lplus"
    },
    {
     "titre": "Retirer le capot arrière",
     "image": "<span class=\"schema\"><img src=\"img/l-capot.webp\" alt=\"Capot arrière de la CORE One L\" width=\"1000\" height=\"625\"></span>",
     "points": [
      "Faites-le glisser vers le bas, pour libérer ses quatre languettes en haut.",
      "Tirez ensuite le bas vers vous.",
      "Touchez une partie métallique du châssis avant la carte, pour vous décharger de l’électricité statique."
     ],
     "pour": "l lplus"
    },
    {
     "titre": "Repérer la bonne carte",
     "image": "<span class=\"schema\"><img src=\"img/inst-carte.webp\" alt=\"Boîtier ouvert, avec les deux cartes\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><path d=\"M46.0 13.8 30.0 7.0\"/><path d=\"M50.2 38.2 84.0 42.0\"/></svg><b style=\"left:30.0%;top:11.2%\">Petite carte : ne pas toucher</b><b style=\"left:84.0%;top:67.2%\">Carte xBuddy</b></span>",
     "points": [
      "Il y a deux cartes. La carte xBuddy est la grande, en bas.",
      "Des câbles passent devant : écartez-les doucement, sans les débrancher."
     ],
     "pour": "one plus gen2"
    },
    {
     "titre": "Repérer la bonne carte",
     "image": "<span class=\"schema\"><img src=\"img/l-carte.webp\" alt=\"Les deux cartes de la CORE One L\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><path d=\"M41.8 25.5 30.0 8.0\"/><path d=\"M64.2 26.9 86.0 9.0\"/></svg><b style=\"left:30.0%;top:12.8%\">Petite carte : ne pas toucher</b><b style=\"left:86.0%;top:14.4%\">Carte xBuddy</b></span>",
     "points": [
      "Il y a deux cartes. La carte xBuddy est la grande, à droite.",
      "Des câbles passent devant : écartez-les doucement, sans les débrancher."
     ],
     "pour": "l lplus"
    },
    {
     "titre": "Repérer l’endroit du sceau",
     "image": "<span class=\"schema\"><img src=\"img/inst-zone.webp\" alt=\"Carte xBuddy entière, sceau entouré\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><circle cx=\"37.8\" cy=\"20.3\" r=\"4.2\"/><path d=\"M33.8 18.8 15.0 12.0\"/><path d=\"M35.1 22.4 15.0 25.5\"/><path d=\"M35.0 27.0 15.0 42.0\"/><path d=\"M45.5 26.7 86.0 25.0\"/></svg><b style=\"left:15.0%;top:19.2%\">Sceau</b><b style=\"left:15.0%;top:40.8%\">Capteur de porte</b><b style=\"left:15.0%;top:67.2%\">Port USB-C</b><b style=\"left:86.0%;top:40.0%\">Grosse puce</b></span>",
     "points": [
      "Regardez le bord gauche de la carte, vers le haut.",
      "Trouvez la prise blanche du capteur de porte, au-dessus du port USB-C : le sceau est juste à côté, un peu plus haut.",
      "Il est tout petit : environ 7 mm. Une lampe aide beaucoup."
     ],
     "pour": "one plus gen2"
    },
    {
     "titre": "Repérer l’endroit du sceau",
     "image": "<span class=\"schema\"><img src=\"img/l-zone.webp\" alt=\"Carte xBuddy de la CORE One L, sceau entouré\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><circle cx=\"38.0\" cy=\"45.2\" r=\"4.2\"/><path d=\"M34.1 46.7 14.0 54.4\"/><path d=\"M40.5 48.7 35.0 58.8\"/><path d=\"M45.6 49.5 66.0 56.3\"/><path d=\"M46.1 34.6 84.0 20.0\"/></svg><b style=\"left:14.0%;top:87.0%\">Sceau</b><b style=\"left:35.0%;top:94.0%\">Capteur de porte</b><b style=\"left:66.0%;top:90.0%\">Port USB-C</b><b style=\"left:84.0%;top:32.0%\">Grosse puce</b></span>",
     "points": [
      "La carte est couchée. Regardez son bord du bas, vers la gauche.",
      "Trouvez la prise blanche du capteur de porte, à gauche du port USB-C : le sceau est juste à côté, un peu plus à gauche.",
      "Il est tout petit : environ 7 mm. Une lampe aide beaucoup."
     ],
     "pour": "l lplus"
    },
    {
     "titre": "Reconnaître le sceau",
     "image": "<span class=\"schema\"><img src=\"img/inst-sceau.webp\" alt=\"Le sceau « ! » sur la carte\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><circle cx=\"34.8\" cy=\"24.5\" r=\"6.2\"/><path d=\"M40.9 25.9 72.0 33.0\"/><path d=\"M14.9 29.2 19.0 56.0\"/></svg><b style=\"left:72.0%;top:52.8%\">Sceau « ! »</b><b style=\"left:19.0%;top:89.6%\">Capteur de porte</b></span>",
     "points": [
      "C’est une petite languette marquée « ! », entre deux fentes, au-dessus d’un trou rond.",
      "Juste à côté, la prise blanche est celle du capteur de porte (« Door Sensor » chez Prusa). Elle est marquée A_TEMP.",
      "<span data-pour=\"l lplus\">Sur votre modèle, l’image est tournée d’un quart de tour.</span>"
     ]
    },
    {
     "titre": "Casser la partie centrale",
     "image": "<span class=\"schema\"><img src=\"img/inst-casser.webp\" alt=\"Tournevis plat sur la partie centrale du sceau\" width=\"1000\" height=\"625\"></span>",
     "points": [
      "Glissez la pointe du tournevis dans une fente.",
      "Faites levier doucement, jusqu’à ce que la languette casse."
     ],
     "attention": "Ne prenez pas appui sur les composants voisins et ne laissez pas glisser le tournevis."
    },
    {
     "titre": "Contrôler et refermer",
     "image": "<span class=\"schema\"><img src=\"img/inst-casse.webp\" alt=\"Le sceau sans sa partie centrale\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><circle cx=\"34.8\" cy=\"24.5\" r=\"6.2\"/><path d=\"M40.9 25.9 72.0 33.0\"/></svg><b style=\"left:72.0%;top:52.8%\">Partie centrale retirée</b></span>",
     "points": [
      "Retirez le morceau cassé : rien ne doit rester dans le boîtier.",
      "<span data-pour=\"one plus gen2\">Remettez le couvercle et ses 6 vis.</span><span data-pour=\"l lplus\">Remettez le capot, ses deux vis, puis le module Wi-Fi et sa vis.</span>",
      "Rebranchez, puis allumez l’imprimante."
     ]
    },
    {
     "titre": "L’imprimante démarre comme avant",
     "image": "<span class=\"schema plat\"><img src=\"img/fw/fr-prusa.webp\" data-fw=\"prusa\" alt=\"Accueil du firmware Prusa\" width=\"960\" height=\"640\"></span>",
     "points": [
      "Le firmware de Prusa est toujours là : c’est normal."
     ]
    },
    {
     "titre": "Brancher la clé sur l’imprimante",
     "image": "<span class=\"schema\"><img src=\"img/fw/fr-inst-usb.webp\" data-fw=\"inst-usb\" alt=\"Clé USB devant la fente à droite de l’écran\" width=\"1000\" height=\"625\"></span>",
     "points": [
      "La fente est sur le côté droit de l’écran."
     ]
    },
    {
     "titre": "Appuyer sur reset",
     "image": "<span class=\"schema\"><img src=\"img/fw/fr-inst-reset.webp\" data-fw=\"inst-reset\" alt=\"Bouton reset sous la molette\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><circle cx=\"66.9\" cy=\"42.0\" r=\"5.2\"/><path d=\"M63.7 46.1 56.0 56.0\"/><path d=\"M68.2 27.7 82.0 6.0\"/></svg><b style=\"left:56.0%;top:89.6%\">Reset</b><b style=\"left:82.0%;top:9.6%\">Molette</b></span>",
     "points": [
      "Le bouton est sous la molette.",
      "Si l’imprimante ne propose rien : appuyez encore sur reset puis, dès que le logo apparaît, une fois sur la molette."
     ]
    },
    {
     "titre": "Choisir FLASH",
     "image": "<span class=\"schema plat\"><img src=\"img/fw/boot-nouveau.webp\" alt=\"Écran « New firmware »\" width=\"960\" height=\"640\"><i class=\"ici\" style=\"left:1.6666666666666667%;top:84.0625%;width:47.91666666666667%;height:13.125%\"></i></span>",
     "points": [
      "L’imprimante a trouvé le nouveau firmware. Vous avez 30 secondes, sinon elle redémarre comme avant.",
      "FLASH est déjà choisi, en orange : appuyez sur la molette.",
      "« Verifying firmware » s’affiche : attendez l’écran suivant."
     ]
    },
    {
     "titre": "Choisir IGNORE",
     "image": "<span data-pour=\"one plus gen2\"><span class=\"schema plat alerte\"><img src=\"img/fw/boot-alerte.webp\" alt=\"Écran « Warning! »\" width=\"960\" height=\"640\"><i class=\"ici\" style=\"left:1.6666666666666667%;top:84.0625%;width:47.91666666666667%;height:13.125%\"></i></span></span><span data-pour=\"l lplus\"><span class=\"schema plat alerte\"><img src=\"img/fw/boot-alerte-l.webp\" alt=\"Écran « Warning! »\" width=\"960\" height=\"640\"><i class=\"ici\" style=\"left:1.6666666666666667%;top:84.0625%;width:47.91666666666667%;height:13.125%\"></i></span></span>",
     "points": [
      "L’écran devient orange : ce firmware n’est pas signé par Prusa. C’est normal, c’est le nôtre.",
      "CANCEL est choisi au départ. Tournez la molette : quand IGNORE devient blanc, appuyez dessus.",
      "S’il n’y a pas de choix IGNORE, le sceau n’est pas bien cassé : éteignez, débranchez et recontrôlez-le."
     ],
     "attention": "N’ignorez ce message que pour un fichier préparé par PrintForge."
    },
    {
     "titre": "Attendre",
     "image": "<span class=\"schema plat\"><img src=\"img/fw/boot-ecriture.webp\" alt=\"Écran « Flashing firmware »\" width=\"960\" height=\"640\"></span>",
     "points": [
      "L’installation dure quelques minutes, puis l’imprimante redémarre seule."
     ],
     "attention": "N’éteignez pas l’imprimante et ne retirez pas la clé."
    },
    {
     "titre": "C’est installé",
     "image": "<span class=\"schema plat\"><img src=\"img/fw/fr-accueil.webp\" data-fw=\"accueil\" alt=\"Accueil du firmware PrintForge OS\" width=\"960\" height=\"640\"></span>",
     "points": [
      "Le nouvel accueil s’affiche.",
      "La version est dans Info › Infos Version."
     ]
    }
   ]
  },
  {
   "id": "rail-x",
   "titre": "Graisser le rail linéaire X",
   "categorie": "Axes",
   "quand": "Tous les 3 à 6 mois",
   "image": "<span class=\"schema\"><img src=\"img/trou.webp\" alt=\"Trou de graissage, au bout du chariot\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><circle cx=\"58.1\" cy=\"36.3\" r=\"2.4\"/><path d=\"M58.6 33.9 64.0 7.5\"/></svg><b style=\"left:64.0%;top:12.0%\">Trou de graissage</b></span>",
   "faits": [
    [
     "Fréquence",
     "3 à 6 mois"
    ],
    [
     "Pièce",
     "Rail linéaire de l’axe X"
    ],
    [
     "Imprimante",
     "Froide, moteurs désactivés"
    ]
   ],
   "materiel": [
    "Graisse Microlube GL 261, cartouche, aiguille, gants (kit de lubrification)",
    "La même GL 261, vendue ailleurs. À défaut, SKF LGEP 2 : non validée par Prusa",
    "Chiffon propre non pelucheux, film plastique, carton"
   ],
   "voir": [
    "lithium",
    "produits"
   ],
   "etapes": [
    {
     "titre": "Repérer le rail X",
     "image": "<span class=\"schema\"><img src=\"img/rail-ou.webp\" alt=\"Place du rail X dans l’imprimante\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><path d=\"M60.4 27.1 80.0 9.0\"/></svg><b style=\"left:80.0%;top:14.4%\">Rail X</b></span>",
     "points": [
      "C’est le rail en acier sur lequel la tête glisse de gauche à droite.",
      "La tête est fixée au chariot : c’est lui qu’on graisse."
     ]
    },
    {
     "titre": "Préparer l’imprimante",
     "image": "<span class=\"schema plat\"><img src=\"img/fw/fr-controle.webp\" data-fw=\"controle\" alt=\"Menu Contrôle sur l’écran de l’imprimante\" width=\"960\" height=\"640\"><i class=\"ici\" style=\"left:1.25%;top:40%;width:96.25%;height:12.5%\"></i></span>",
     "points": [
      "Vérifiez que l’imprimante est froide.",
      "Sur l’écran, ouvrez Contrôle : touchez « Prendre l’origine », puis « Couper les moteurs ».",
      "Couvrez le plateau avec un carton ou une serviette."
     ]
    },
    {
     "titre": "Essuyer le rail",
     "image": "<span class=\"schema\"><img src=\"img/essuyer.webp\" alt=\"Chiffon qui essuie le rail X\" width=\"1000\" height=\"625\"></span>",
     "points": [
      "Passez un chiffon propre et sec sur toute la longueur du rail.",
      "Déplacez le chariot à la main pour atteindre les deux côtés."
     ],
     "attention": "Pas d’alcool, de dégraissant ni de Prusa Lubricant sur ce rail."
    },
    {
     "titre": "Préparer la graisse",
     "image": "<span class=\"schema\"><img src=\"img/seringue.webp\" alt=\"Seringue remplie de graisse\" width=\"1000\" height=\"625\"></span>",
     "points": [
      "Mettez les gants : la graisse ne doit pas toucher la peau.",
      "Remplissez la cartouche de GL 261, puis vissez l’aiguille.",
      "Pressez doucement pour chasser l’air."
     ]
    },
    {
     "titre": "Trouver le trou de graissage",
     "image": "<span class=\"schema\"><img src=\"img/trou.webp\" alt=\"Trou de graissage, au bout du chariot\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><circle cx=\"58.1\" cy=\"36.3\" r=\"2.4\"/><path d=\"M58.6 33.9 64.0 7.5\"/></svg><b style=\"left:64.0%;top:12.0%\">Trou de graissage</b></span>",
     "points": [
      "Protégez les courroies avec du film plastique.",
      "Cherchez le petit trou au bout du chariot, sur la face tournée vers le côté de l’imprimante. Il est derrière les courroies.",
      "Retirez le capot supérieur si l’accès est difficile.<span data-pour=\"gen2\"> Sur une Gen 2 d’usine, il est clipsé : pas besoin d’outil.</span>"
     ]
    },
    {
     "titre": "Injecter la graisse",
     "image": "<span class=\"schema\"><img src=\"img/injecter.webp\" alt=\"Aiguille dans le trou de graissage, 0,1 ml\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"></svg><b style=\"left:84.0%;top:15.2%\">0,1 ml</b></span>",
     "points": [
      "Injectez environ 0,1 ml.",
      "Ce repère vient du guide de la Prusa XL. Prusa ne donne pas de quantité pour la CORE One."
     ]
    },
    {
     "titre": "Répartir et essuyer",
     "image": "<span class=\"schema\"><img src=\"img/glisser.webp\" alt=\"Chariot déplacé des deux côtés\" width=\"1000\" height=\"625\"></span>",
     "points": [
      "Faites glisser le chariot à la main sur toute sa course.",
      "Essuyez la graisse qui dépasse et retirez les protections."
     ],
     "attention": "Si le chariot accroche, grince ou a du jeu, arrêtez d’imprimer et contactez le support Prusa."
    }
   ]
  },
  {
   "id": "axes",
   "titre": "Contrôler les axes X et Y",
   "categorie": "Axes",
   "quand": "Toutes les 200 h",
   "image": "<span class=\"schema\"><img src=\"img/essuyer.webp\" alt=\"Chiffon qui essuie le rail X\" width=\"1000\" height=\"625\"></span>",
   "faits": [
    [
     "Fréquence",
     "Toutes les 200 h"
    ],
    [
     "Pièces",
     "Rail X et tiges Y"
    ],
    [
     "Imprimante",
     "Froide, moteurs désactivés"
    ]
   ],
   "materiel": [
    "Prusa Lubricant, pour les tiges Y seulement",
    "SKF LGMT 2 pour les tiges Y : non validée par Prusa",
    "Chiffon propre non pelucheux et essuie-tout"
   ],
   "voir": [
    "rail-x",
    "courroies",
    "extrudeur"
   ],
   "etapes": [
    {
     "titre": "Essuyer le rail X à sec",
     "image": "<span class=\"schema\"><img src=\"img/essuyer.webp\" alt=\"Chiffon qui essuie le rail X\" width=\"1000\" height=\"625\"></span>",
     "points": [
      "Passez un chiffon propre et sec sur toute la longueur du rail.",
      "Déplacez le chariot à la main : il doit glisser sans accrocher."
     ],
     "attention": "Ne graissez pas le rail X maintenant : c’est un entretien à part, tous les 3 à 6 mois. Ni alcool, ni dégraissant, ni Prusa Lubricant."
    },
    {
     "titre": "Repérer les tiges Y",
     "image": "<span class=\"schema\"><img src=\"img/tiges.webp\" alt=\"Place des deux tiges Y\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><path d=\"M21.0 32.4 13.0 11.0\"/><path d=\"M69.0 46.6 88.0 56.0\"/></svg><b style=\"left:13.0%;top:17.6%\">Tige Y</b><b style=\"left:88.0%;top:89.6%\">Tige Y</b></span>",
     "points": [
      "Ce sont les deux tiges rondes, à gauche et à droite.",
      "Elles portent le rail X d’avant en arrière."
     ]
    },
    {
     "titre": "Nettoyer et lubrifier les tiges Y",
     "image": "<span class=\"schema\"><img src=\"img/tige-pres.webp\" alt=\"Chiffon sur une tige Y\" width=\"1000\" height=\"625\"></span>",
     "points": [
      "Essuyez les deux tiges avec un essuie-tout propre.",
      "Mettez une petite quantité de lubrifiant.",
      "Déplacez l’axe à la main pour le répartir."
     ]
    }
   ]
  },
  {
   "id": "lithium",
   "titre": "Autre graisse déjà mise sur le rail X",
   "categorie": "Axes",
   "quand": "Lithium, alcool : que faire",
   "image": "<span class=\"schema\"><img src=\"img/glisser.webp\" alt=\"Chariot déplacé des deux côtés\" width=\"1000\" height=\"625\"></span>",
   "faits": [
    [
     "Quand",
     "Une seule fois"
    ],
    [
     "Pièce",
     "Rail linéaire de l’axe X"
    ],
    [
     "Imprimante",
     "Froide, moteurs désactivés"
    ]
   ],
   "intro": "Une graisse à roulement au lithium simple n’est pas alarmante si le chariot glisse bien. Il vaut mieux revenir à la GL 261. Ce conseil vient de nous, pas de Prusa.",
   "voir": [
    "rail-x",
    "produits"
   ],
   "etapes": [
    {
     "titre": "Lire l’étiquette de la graisse",
     "image": "<span class=\"schema\"><img src=\"img/seringue.webp\" alt=\"Seringue remplie de graisse\" width=\"1000\" height=\"625\"></span>",
     "points": [
      "Si elle contient du graphite, du MoS2 ou du PTFE, changez-la sans attendre.",
      "Ne remettez plus d’alcool isopropylique sur ce rail."
     ]
    },
    {
     "titre": "Retirer l’ancienne graisse",
     "image": "<span class=\"schema\"><img src=\"img/essuyer.webp\" alt=\"Chiffon qui essuie le rail X\" width=\"1000\" height=\"625\"></span>",
     "points": [
      "Essuyez le plus possible avec un chiffon sec non pelucheux.",
      "Déplacez le chariot à la main pour atteindre toute la course."
     ]
    },
    {
     "titre": "Remettre de la GL 261",
     "image": "<span class=\"schema\"><img src=\"img/injecter.webp\" alt=\"Aiguille dans le trou de graissage, 0,1 ml\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"></svg><b style=\"left:84.0%;top:15.2%\">0,1 ml</b></span>",
     "points": [
      "Suivez le guide « Graisser le rail linéaire X ».",
      "Essuyez encore l’excédent après quelques impressions."
     ],
     "attention": "Si le chariot accroche, grince ou a du jeu, arrêtez d’imprimer et contactez le support Prusa."
    }
   ]
  },
  {
   "id": "vis-z",
   "titre": "Vis de l’axe Z",
   "categorie": "Axes",
   "quand": "Seulement si ça grince",
   "image": "<span class=\"schema\"><img src=\"img/visz.webp\" alt=\"Vis de l’axe Z autour du plateau\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><circle cx=\"22.3\" cy=\"21.1\" r=\"2.2\"/><path d=\"M23.6 19.4 33.0 7.0\"/></svg><b style=\"left:33.0%;top:11.2%\">Vis Z</b></span>",
   "faits": [
    [
     "Quand",
     "En cas de bruit"
    ],
    [
     "Pièce",
     "Vis de l’axe Z"
    ]
   ],
   "intro": "Prusa ne dit rien sur ces vis et les avis des utilisateurs se contredisent. Si l’axe est silencieux et régulier, ne mettez rien.",
   "voir": [
    "axes"
   ],
   "etapes": [
    {
     "titre": "Si l’axe grince",
     "image": "<span class=\"schema\"><img src=\"img/visz.webp\" alt=\"Vis de l’axe Z autour du plateau\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><circle cx=\"22.3\" cy=\"21.1\" r=\"2.2\"/><path d=\"M23.6 19.4 33.0 7.0\"/></svg><b style=\"left:33.0%;top:11.2%\">Vis Z</b></span>",
     "points": [
      "Desserrez puis resserrez les vis de fixation des écrous : selon le forum, cela peut suffire.",
      "Sinon, demandez au support Prusa avant de mettre un film très fin de graisse au lithium.",
      "Une vis graissée retient la poussière : essuyez-la régulièrement."
     ]
    }
   ]
  },
  {
   "id": "plateau",
   "titre": "Nettoyer la plaque d’impression",
   "categorie": "Plateau",
   "quand": "Lisse, satinée, texturée, PA Nylon",
   "image": "<span class=\"schema\"><img src=\"img/plaque.webp\" alt=\"Chiffon sur la plaque d’impression\" width=\"1000\" height=\"625\"></span>",
   "faits": [
    [
     "Fréquence",
     "Régulièrement"
    ],
    [
     "Pièce",
     "Plaque d’impression"
    ],
    [
     "Imprimante",
     "Plaque froide"
    ]
   ],
   "avant": "<section><h2>Quel produit pour quelle plaque</h2><div class=\"defile\"><table><tr><th>Plaque</th><th>Nettoyage courant</th><th>Si ça n’adhère plus</th><th>Interdit</th></tr><tr><td><b>Lisse</b></td><td>Alcool isopropylique à 90 % environ</td><td>Acétone, 1 à 2 fois par mois au plus</td><td>Produits pour la peau</td></tr><tr><td><b>Satinée</b></td><td>Alcool isopropylique à 90 % environ</td><td>Liquide vaisselle, puis bien sécher</td><td>Acétone</td></tr><tr><td><b>Texturée</b></td><td>Alcool isopropylique à 90 % environ</td><td>Eau tiède et un peu de liquide vaisselle, rarement</td><td>Acétone</td></tr><tr><td><b>PA Nylon</b></td><td colspan=\"2\"><a href=\"https://help.prusa3d.com/article/special-pa-nylon-steel-sheet_341570\">Voir la page de Prusa</a></td><td>Acétone, alcool, nettoyant pour vitres</td></tr></table></div></section>",
   "voir": [
    "produits"
   ],
   "etapes": [
    {
     "titre": "Essuyer la surface",
     "image": "<span class=\"schema\"><img src=\"img/plaque.webp\" alt=\"Chiffon sur la plaque d’impression\" width=\"1000\" height=\"625\"></span>",
     "points": [
      "Attendez que la plaque soit froide.",
      "Mettez le produit adapté sur un essuie-tout propre, sans parfum.",
      "Essuyez toute la surface, puis laissez sécher."
     ],
     "attention": "L’acétone abîme les plaques satinées et texturées."
    }
   ]
  },
  {
   "id": "buse",
   "titre": "Nettoyer la buse",
   "categorie": "Buse et extrudeur",
   "quand": "Dès que du plastique colle",
   "image": "<span class=\"schema\"><img src=\"img/buse.webp\" alt=\"Brosse en laiton à manche en bois, sous la buse\" width=\"1000\" height=\"625\"></span>",
   "faits": [
    [
     "Fréquence",
     "Régulièrement"
    ],
    [
     "Pièce",
     "Buse et bloc de chauffe"
    ],
    [
     "Imprimante",
     "Buse à 250 °C"
    ]
   ],
   "voir": [
    "extrudeur",
    "produits"
   ],
   "etapes": [
    {
     "titre": "Chauffer la buse",
     "image": "<span class=\"schema plat\"><img src=\"img/fw/fr-temperatures.webp\" data-fw=\"temperatures\" alt=\"Écran Températures de l’imprimante\" width=\"960\" height=\"640\"></span>",
     "points": [
      "Sur l’écran, ouvrez Températures et chauffez la buse à 250 °C.",
      "Attendez 3 à 5 minutes."
     ],
     "attention": "La buse brûle : ne la touchez pas."
    },
    {
     "titre": "Brosser le plastique",
     "image": "<span class=\"schema\"><img src=\"img/buse.webp\" alt=\"Brosse en laiton à manche en bois, sous la buse\" width=\"1000\" height=\"625\"></span>",
     "points": [
      "Retirez le plastique avec une petite brosse en laiton.",
      "Ne touchez pas les câbles : risque de court-circuit."
     ]
    },
    {
     "titre": "Nettoyer l’essuie-buse",
     "image": "<span data-pour=\"gen2\"><span class=\"schema\"><img src=\"img/essuie.webp\" alt=\"Essuie-buse gris, devant le plateau à droite\" width=\"1000\" height=\"625\"></span></span><span data-pour=\"lplus\"><span class=\"schema\"><img src=\"img/l-essuie.webp\" alt=\"Essuie-buse gris, devant le plateau à droite\" width=\"1000\" height=\"625\"></span></span>",
     "points": [
      "Il est devant le plateau, à droite.",
      "Retirez le plastique resté entre les picots gris.",
      "C’est une pièce d’usure : remplacez-la quand les picots sont abîmés."
     ],
     "pour": "gen2 lplus"
    },
    {
     "titre": "Laisser refroidir",
     "image": "<span class=\"schema plat\"><img src=\"img/fw/fr-temperatures.webp\" data-fw=\"temperatures\" alt=\"Écran Températures de l’imprimante\" width=\"960\" height=\"640\"></span>",
     "points": [
      "Attendez environ 10 minutes.",
      "Vérifiez la température à l’écran avant de toucher."
     ]
    }
   ]
  },
  {
   "id": "extrudeur",
   "titre": "Nettoyer l’extrudeur",
   "categorie": "Buse et extrudeur",
   "quand": "Contrôle toutes les 200 h",
   "image": "<span class=\"schema\"><img src=\"img/extrudeur.webp\" alt=\"Extrudeur vu de côté\" width=\"1000\" height=\"625\"></span>",
   "faits": [
    [
     "Fréquence",
     "Contrôle toutes les 200 h"
    ],
    [
     "Pièce",
     "Engrenage du Nextruder"
    ],
    [
     "Imprimante",
     "Froide"
    ]
   ],
   "voir": [
    "buse"
   ],
   "etapes": [
    {
     "titre": "Nettoyer l’engrenage",
     "image": "<span class=\"schema\"><img src=\"img/extrudeur.webp\" alt=\"Extrudeur vu de côté\" width=\"1000\" height=\"625\"></span>",
     "points": [
      "Passez par l’ouverture sur le côté.",
      "Nettoyez les rainures à l’air comprimé, à la brosse en laiton ou au cure-dent."
     ],
     "attention": "Ne graissez ni l’engrenage principal ni les roulements du galet. N’ouvrez pas le réducteur sans l’adaptateur de montage."
    }
   ]
  },
  {
   "id": "courroies",
   "titre": "Contrôler les courroies",
   "categorie": "Courroies et machine",
   "quand": "Toutes les 200 h",
   "image": "<span class=\"schema\"><img src=\"img/tendeurs.webp\" alt=\"Les deux tendeurs de courroie, à l’avant\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><path d=\"M13.2 35.7 15.0 15.0\"/><path d=\"M71.2 50.6 56.0 58.5\"/></svg><b style=\"left:15.0%;top:24.0%\">Tendeur</b><b style=\"left:56.0%;top:93.6%\">Tendeur</b></span>",
   "faits": [
    [
     "Fréquence",
     "Toutes les 200 h"
    ],
    [
     "Pièces",
     "Les deux courroies"
    ],
    [
     "Imprimante",
     "Au repos"
    ]
   ],
   "voir": [
    "axes"
   ],
   "etapes": [
    {
     "titre": "Imprimer un objet rond",
     "image": "<span class=\"schema\"><img src=\"img/anneaux.webp\" alt=\"Un anneau rond et un anneau déformé\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"></svg><b style=\"left:25.0%;top:12.0%\">Bon</b><b style=\"left:75.0%;top:12.0%\">À régler</b></span>",
     "points": [
      "Imprimez un anneau.",
      "S’il n’est pas bien rond, réglez la tension."
     ]
    },
    {
     "titre": "Régler la tension",
     "image": "<span class=\"schema\"><img src=\"img/tendeurs.webp\" alt=\"Les deux tendeurs de courroie, à l’avant\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><path d=\"M13.2 35.7 15.0 15.0\"/><path d=\"M71.2 50.6 56.0 58.5\"/></svg><b style=\"left:15.0%;top:24.0%\">Tendeur</b><b style=\"left:56.0%;top:93.6%\">Tendeur</b></span>",
     "points": [
      "Mesurez avec l’assistant de l’imprimante ou l’application Prusa.",
      "<span data-pour=\"gen2 lplus\">Votre modèle a des courroies 1,5GT : gardez ce choix dans Réglages › Matériel › Modèle.</span>",
      "Tournez les deux vis de la même façon, un demi-tour à la fois."
     ]
    }
   ]
  },
  {
   "id": "ventilateurs",
   "titre": "Dépoussiérer les ventilateurs",
   "categorie": "Courroies et machine",
   "quand": "Toutes les quelques centaines d’heures",
   "image": "<span class=\"schema\"><img src=\"img/ventilos.webp\" alt=\"Les deux ventilateurs de la tête, en orange\" width=\"1000\" height=\"625\"></span>",
   "faits": [
    [
     "Fréquence",
     "Quelques centaines d’heures"
    ],
    [
     "Pièces",
     "Les deux ventilateurs"
    ],
    [
     "Imprimante",
     "Éteinte"
    ]
   ],
   "voir": [
    "panneaux"
   ],
   "etapes": [
    {
     "titre": "Retirer la poussière",
     "image": "<span class=\"schema\"><img src=\"img/ventilos.webp\" alt=\"Les deux ventilateurs de la tête, en orange\" width=\"1000\" height=\"625\"></span>",
     "points": [
      "Soufflez la poussière à l’air comprimé.",
      "Retirez les fils de plastique à la pince à épiler."
     ],
     "attention": "Ne soufflez jamais sur un ventilateur qui tourne."
    }
   ]
  },
  {
   "id": "panneaux",
   "titre": "Nettoyer les panneaux",
   "categorie": "Courroies et machine",
   "quand": "Contrôle toutes les 200 h",
   "image": "<span class=\"schema\"><img src=\"img/panneaux.webp\" alt=\"Panneaux transparents, en orange\" width=\"1000\" height=\"625\"></span>",
   "faits": [
    [
     "Fréquence",
     "Contrôle toutes les 200 h"
    ],
    [
     "Pièces",
     "Panneaux et porte"
    ]
   ],
   "voir": [
    "ventilateurs"
   ],
   "etapes": [
    {
     "titre": "Laver sans alcool",
     "image": "<span class=\"schema\"><img src=\"img/panneaux.webp\" alt=\"Panneaux transparents, en orange\" width=\"1000\" height=\"625\"></span>",
     "points": [
      "Utilisez de l’eau savonneuse ou un nettoyant sans alcool.",
      "Essuyez avec un chiffon doux."
     ],
     "attention": "L’alcool, même isopropylique, rend les panneaux cassants à la longue."
    }
   ]
  },
  {
   "id": "connecteurs",
   "titre": "Contrôler les connecteurs",
   "categorie": "Courroies et machine",
   "quand": "600 à 800 h, ou une fois par an",
   "image": "<span class=\"schema\"><img src=\"img/connecteurs.webp\" alt=\"Arrière de l’imprimante ouvert\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><path d=\"M50.2 38.2 84.0 42.0\"/></svg><b style=\"left:84.0%;top:67.2%\">Carte xBuddy</b></span>",
   "faits": [
    [
     "Fréquence",
     "600 à 800 h, ou une fois par an"
    ],
    [
     "Imprimante",
     "Éteinte et débranchée"
    ]
   ],
   "voir": [],
   "etapes": [
    {
     "titre": "Vérifier chaque connecteur",
     "image": "<span class=\"schema\"><img src=\"img/connecteurs.webp\" alt=\"Arrière de l’imprimante ouvert\" width=\"1000\" height=\"625\"><svg viewBox=\"0 0 100 62.5\" aria-hidden=\"true\"><path d=\"M50.2 38.2 84.0 42.0\"/></svg><b style=\"left:84.0%;top:67.2%\">Carte xBuddy</b></span>",
     "points": [
      "Éteignez et débranchez l’imprimante.",
      "Contrôlez la carte xBuddy, la LoveBoard, le plateau, l’alimentation et l’écran.",
      "Resserrez ceux qui sont vissés et enfoncez les autres à fond.",
      "Pour débrancher un connecteur Molex, appuyez d’abord sur son loquet."
     ],
     "attention": "Ne travaillez jamais avec l’imprimante branchée."
    }
   ]
  }
 ],
 "categories": {
  "Axes": "Nettoyage et entretien des axes",
  "Plateau": "Nettoyage du plateau",
  "Buse et extrudeur": "Buse et extrudeur",
  "Courroies et machine": "Courroies, ventilateurs, panneaux, connecteurs",
  "Firmware": "Firmware"
 },
 "produits": [
  [
   "Microlube GL 261, 40 g",
   "Rail X",
   "16,06 €",
   "Euro Industry, port 15,05 €",
   "https://euro-industry.com/main.php?index=details&cat=1792&prod=23205600&lang=en"
  ],
  [
   "Microlube GL 261, 40 g",
   "Rail X",
   "25,90 €",
   "Pneumatik-Shop24, livraison en France à vérifier",
   "https://www.pneumatik-shop24.com/p/klueber-microlube-gl-261-spezial-schmierfett-40-g"
  ],
  [
   "Kit Prusa : GL 261 20 g, aiguille, cartouche, gants",
   "Rail X",
   "8,29 $",
   "Hors port. Annoncé incompatible avec la CORE One+ Gen 2",
   "https://www.prusa3d.com/fr/produit/lubrication-set/"
  ],
  [
   "SKF LGMT 2, 35 g",
   "Tiges Y",
   "6,09 €",
   "Le Bon Roulement. Non validée par Prusa",
   "https://www.lebonroulement.com/graisse/153432-graisse-lgmt2-35g-skf-7316571391878.html"
  ],
  [
   "Seringues 1 ml, boîte de 100",
   "Doser 0,1 ml",
   "5,29 €",
   "Stock à vérifier",
   "https://www.pharma-gdd.com/fr/seringue-3-pieces-tuberculine"
  ],
  [
   "Brosses, dont une en laiton",
   "Buse, engrenage",
   "6,60 €",
   "N’utiliser que celle en laiton",
   "https://filament2print.com/fr/maintenance-outils-fdm/922-brosses-nettoyage.html"
  ],
  [
   "Alcool isopropylique, 1 l",
   "Plaques",
   "10,99 €",
   "Jamais sur le rail X ni les panneaux",
   "https://www.leroymerlin.fr/produits/alcool-isopropylique-onyx-ipa-1l-70695317.html"
  ]
 ],
 "pieces": [
  [
   "essuie",
   "Essuie-buse",
   "Il nettoie la buse avant l’impression.",
   "gen2 lplus"
  ],
  [
   "courroies",
   "Courroies 1,5GT",
   "Leurs dents plus fines laissent moins de traces sur les grandes surfaces.",
   "gen2 lplus"
  ],
  [
   "joints",
   "Joints du plateau",
   "Le plateau chauffe en restant plat : plus d’attente jusqu’à 85 °C.",
   "gen2"
  ],
  [
   "capot",
   "Capot sans outil",
   "Il se retire à la main, sans outil.",
   "gen2 l lplus"
  ],
  [
   "aeration",
   "Aération automatique",
   "La grille du haut s’ouvre et se ferme toute seule.",
   "plus gen2 l lplus"
  ],
  [
   "bobine",
   "Porte-bobine",
   "Il se fixe d’un quart de tour.",
   "plus gen2 l lplus"
  ],
  [
   "filtre",
   "Filtre à air",
   "Il retient les particules et les odeurs.",
   "one plus gen2 l lplus"
  ]
 ]
};
