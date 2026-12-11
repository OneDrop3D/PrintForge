<!--
  NOUVEAUTÉS À PUBLIER — fichier lu par le Publieur OneDrop3D.
  POUR L'IA DE CODE : quand tu termines des modifications sur cette application, ajoute ici,
  sous ce commentaire, une ligne par point visible par l'utilisateur (Markdown, en français,
  ex. « - **Réglages** : le thème sombre s'applique aussi à la fenêtre d'aide »).
  Mets aussi à jour le README / la documentation si une fonction change.
  Ne mets pas de numéro de version : le Publieur le gère. Il vide ce fichier après la publication.
-->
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
