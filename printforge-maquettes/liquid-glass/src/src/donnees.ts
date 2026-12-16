// Données de démonstration de la maquette : une carte de vœux à trois stylos sur deux plateaux, l'imprimante, les
// firmwares, les thèmes. Les réglages et leurs valeurs sont ceux de la vraie interface (inventaire du 15/12).
import traits from './traits.json'

export const T = traits as any

export type Stylo = { n: number; nom: string; couleur: string; type: string; pression: number; vitesse: number; pointe: number }
export const STYLOS: Stylo[] = [
  { n: 1, nom: 'Noir', couleur: '#17181c', type: 'Feutre fin', pression: 80, vitesse: 50, pointe: 0.5 },
  { n: 2, nom: 'Bleu nuit', couleur: '#1f4fa8', type: 'Stylo bille', pression: 80, vitesse: 40, pointe: 0.4 },
  { n: 3, nom: 'Orange', couleur: '#e8631a', type: 'Feutre large', pression: 80, vitesse: 60, pointe: 1.2 },
]
export const TYPES_STYLO = ['Stylo bille', 'Feutre fin', 'Feutre large', 'Marqueur', 'Crayon', 'Pointe fine', 'Mon feutre']

export type Objet = {
  id: string; nom: string; type: 'texte' | 'forme' | 'icone' | 'image' | 'svg'; icone: string; stylo: number
  x: number; y: number; l: number; h: number; angle?: number; visible?: boolean; verrou?: boolean
}
// x, y : le centre, en mm, origine en bas à gauche comme dans PrintForge (zone utile X 6–142, Y 6–170)
export const PLATEAUX: { nom: string; duree: string; objets: Objet[] }[] = [
  {
    nom: 'Carte de vœux', duree: '7 min',
    objets: [
      { id: 'bonne', nom: 'Bonne année', type: 'texte', icone: 'texte', stylo: 2, x: 74, y: 68, l: T.textes.bonneAnnee.l, h: T.textes.bonneAnnee.h },
      { id: 'annee', nom: '2027', type: 'texte', icone: 'texte', stylo: 3, x: 74, y: 44, l: T.textes.annee.l, h: T.textes.annee.h },
      { id: 'soleil', nom: 'Soleil', type: 'forme', icone: 'forme', stylo: 3, x: 106, y: 136, l: 34, h: 34 },
      { id: 'flocon', nom: 'Flocon', type: 'icone', icone: 'icone', stylo: 2, x: 34, y: 144, l: 14, h: 14 },
      { id: 'sapin', nom: 'sapin.svg', type: 'svg', icone: 'svg', stylo: 1, x: 120, y: 28, l: 16, h: 16 },
      { id: 'montagnes', nom: 'montagnes.jpg', type: 'image', icone: 'image', stylo: 1, x: 74, y: 107, l: 112, h: 38 },
      { id: 'cadre', nom: 'Cadre', type: 'forme', icone: 'forme', stylo: 1, x: 74, y: 88, l: 124, h: 148 },
    ],
  },
  {
    nom: 'Verso', duree: '2 min',
    objets: [
      { id: 'verso', nom: 'Que 2027 vous apporte…', type: 'texte', icone: 'texte', stylo: 2, x: 74, y: 104, l: Math.max(T.textes.verso1.l, T.textes.verso2.l), h: 22 },
      { id: 'signature', nom: 'Léa et Malo', type: 'texte', icone: 'texte', stylo: 2, x: 92, y: 70, l: T.textes.signature.l, h: T.textes.signature.h },
      { id: 'coeur', nom: 'Cœur', type: 'forme', icone: 'forme', stylo: 3, x: 40, y: 70, l: 14, h: 13 },
    ],
  },
]

// les 13 façons de tracer une image (StyloModes), dans l'ordre de la vraie grille
export const MODES = ['Trait', 'Contours', 'Hachures', 'Contour et hachures', 'Remplissage concentrique', 'Hachures croisées', 'Lignes ondulées', 'Spirale',
  'Trait continu', 'Pointillisme', 'Courbes de niveau', 'Plusieurs couleurs', 'Photo en couleurs (CMJN)']

export const OUTILS = [
  { id: 'selection', nom: 'Sélection' }, { id: 'remplir', nom: 'Remplir' }, { id: 'pinceau', nom: 'Pinceau' },
  { id: 'gomme', nom: 'Gomme' }, { id: 'crayon', nom: 'Crayon' },
]
export const OUTILS_DETAIL: Record<string, { nom: string; aide: string; reglages: Champ[] }> = {
  remplir: {
    nom: 'Remplissage intelligent', aide: 'Un clic dans une zone fermée par des traits la remplit au stylo choisi. Le survol montre la zone.',
    reglages: [
      { nom: 'Chercher la zone dans', choix: ['Les traits', 'Les couleurs de l’image'], valeur: 'Les traits', aide: 'Les traits de la feuille, ou les couleurs de l’image sous le clic (une photo, un dessin posé).' },
      { nom: 'Fermer les petits trous', unite: 'mm', valeur: '1', aide: 'Un trait qui ne ferme pas tout à fait la zone : les trous jusqu’à cette largeur sont fermés. 0 : aucun.' },
      { nom: 'Remplissage', choix: ['Plein', 'Hachures', 'Concentrique'], valeur: 'Plein' },
      { nom: 'Angle des lignes', unite: '°', valeur: '45' },
    ],
  },
  pinceau: { nom: 'Pinceau', aide: 'Peignez une surface : elle est remplie au stylo choisi.', reglages: [
    { nom: 'Taille du pinceau', unite: 'mm', valeur: '5' }, { nom: 'Remplissage', choix: ['Plein', 'Hachures', 'Concentrique'], valeur: 'Plein' }, { nom: 'Angle des lignes', unite: '°', valeur: '45' }] },
  gomme: { nom: 'Gomme', aide: 'Ce que la gomme couvre n’est pas tracé. Elle reste un objet : la retirer rend les traits.', reglages: [{ nom: 'Taille de la gomme', unite: 'mm', valeur: '6' }] },
  crayon: { nom: 'Crayon', aide: 'Un trait à main levée, lissé, au stylo choisi.', reglages: [{ nom: 'Lissage', unite: '', valeur: '3' }] },
}

export type Champ = { nom: string; unite?: string; valeur: string; choix?: string[]; aide?: string; case?: boolean; curseur?: [string, string]; niveau?: 'simple' | 'avance' | 'expert'; favori?: boolean }
export type Page = { id: string; nom: string; famille: string; icone: string; niveau: 'simple' | 'avance' | 'expert'; groupes: { nom: string; champs: Champ[] }[]; stylo?: boolean; profil?: boolean }

export const FAMILLES = [
  { nom: 'Tracé', icone: 'trace' }, { nom: 'Stylos', icone: 'stylo' }, { nom: 'Feuille', icone: 'plateau' },
]
export const PAGES: Page[] = [
  { id: 'vitesses', nom: 'Vitesses', famille: 'Tracé', icone: 'vitesse', niveau: 'simple', profil: true, groupes: [
    { nom: 'Allure', champs: [{ nom: 'Allure', choix: ['Soigné', 'Normal', 'Rapide'], valeur: 'Normal', aide: 'L’allure règle d’un coup la vitesse de chaque stylo, du stylo levé, de la pose et de la levée.' }] },
    { nom: 'Déplacements', champs: [{ nom: 'Stylo levé', unite: 'mm/s', valeur: '150', niveau: 'avance' }, { nom: 'Pose et levée', unite: 'mm/s', valeur: '20', niveau: 'avance' }] }] },
  { id: 'chemin', nom: 'Chemin', famille: 'Tracé', icone: 'chemin', niveau: 'avance', profil: true, groupes: [
    { nom: 'Raccords', champs: [{ nom: 'Raccorder les traits proches', case: true, valeur: 'oui' }, { nom: 'Distance de raccord', unite: 'fois la pointe', valeur: '1' }] },
    { nom: 'Traits courts', champs: [{ nom: 'Ne pas tracer les traits plus courts que', unite: 'fois la pointe', valeur: '1' }] },
    { nom: 'Ordre', champs: [{ nom: 'Ordre du tracé', choix: ['Le plus court chemin', 'L’ordre des objets'], valeur: 'Le plus court chemin' }] }] },
  { id: 'courbes', nom: 'Courbes', famille: 'Tracé', icone: 'courbe', niveau: 'expert', profil: true, groupes: [
    { nom: 'Courbes', champs: [{ nom: 'Précision des courbes', unite: 'mm', valeur: '0,05' }] }] },
  { id: 'images', nom: 'Images', famille: 'Tracé', icone: 'image', niveau: 'avance', profil: true, groupes: [
    { nom: 'Pour les images ajoutées ensuite', champs: [{ nom: 'Lissage', curseur: ['Fidèle', 'Doux'], valeur: '50' }, { nom: 'Écart des hachures', unite: 'mm', valeur: '1' }, { nom: 'Angle des hachures', unite: '°', valeur: '45' }] },
    { nom: 'Dessins SVG', champs: [{ nom: 'SVG en formes pleines tracé au milieu, à partir de', unite: '%', valeur: '70' }] }] },
  { id: 'couleurs', nom: 'Couleurs', famille: 'Tracé', icone: 'couleurs', niveau: 'simple', profil: true, groupes: [
    { nom: 'Pour les images en plusieurs couleurs ajoutées ensuite', champs: [{ nom: 'Nombre de couleurs', choix: ['Trouvé tout seul', '2', '3', '4', '6', '8'], valeur: 'Trouvé tout seul' }, { nom: 'Ne pas tracer le papier', case: true, valeur: 'oui' }] }] },
  { id: 'texte', nom: 'Texte', famille: 'Tracé', icone: 'texte', niveau: 'simple', profil: true, groupes: [
    { nom: 'Pour les textes ajoutés ensuite', champs: [{ nom: 'Police', choix: ['Bâton', 'Attachée', 'Manuscrite', 'Classique', 'Gothique', 'Moderne'], valeur: 'Bâton' }, { nom: 'Hauteur des lettres', unite: 'mm', valeur: '10' }, { nom: 'Interligne', curseur: ['Serré', 'Aéré'], valeur: '1,6' }, { nom: 'Alignement', choix: ['À gauche', 'Au centre', 'À droite'], valeur: 'Au centre' }] }] },
  { id: '3d', nom: 'Modèles 3D', famille: 'Tracé', icone: 'cube', niveau: 'simple', profil: true, groupes: [
    { nom: 'Pour les modèles 3D ajoutés ensuite', champs: [{ nom: 'Vue', choix: ['Dessus', 'Face', 'Côté', 'Isométrique'], valeur: 'Dessus' }, { nom: 'Ce qui est dessiné', choix: ['Silhouette', 'Arêtes', 'Coupe'], valeur: 'Silhouette' }] }] },
  { id: 'trousse', nom: 'Ma trousse', famille: 'Stylos', icone: 'trousse', niveau: 'simple', groupes: [] },
  { id: 'pointe', nom: 'Pointe et pression', famille: 'Stylos', icone: 'pointe', niveau: 'simple', stylo: true, groupes: [
    { nom: 'Pression', champs: [{ nom: 'Pression', unite: 'g', valeur: '80', favori: true }] },
    { nom: 'Pointe', champs: [{ nom: 'Largeur de la pointe', unite: 'mm', valeur: '0,5' }] }] },
  { id: 'vitesse', nom: 'Vitesse', famille: 'Stylos', icone: 'vitesse', niveau: 'simple', stylo: true, groupes: [
    { nom: 'Tracé', champs: [{ nom: 'Tracé', unite: 'mm/s', valeur: '50', favori: true }] },
    { nom: 'Ronds et longs traits (stylo à bille)', champs: [{ nom: 'Accélération dans les courbes', unite: 'mm/s²', valeur: '0', niveau: 'avance' }, { nom: 'Couper les ronds après', unite: '°', valeur: '0', niveau: 'avance' }, { nom: 'Couper les traits plus longs que', unite: 'mm', valeur: '0', niveau: 'avance' }] }] },
  { id: 'levee', nom: 'Levée et pose', famille: 'Stylos', icone: 'monter', niveau: 'avance', stylo: true, groupes: [
    { nom: 'Levée', champs: [{ nom: 'Levée', unite: 'mm', valeur: '2' }] },
    { nom: 'Pose', champs: [{ nom: 'Appui', unite: 'mm', valeur: '0,1' }, { nom: 'Attente à la pose', unite: 'ms', valeur: '0' }] }] },
  { id: 'format', nom: 'Format', famille: 'Feuille', icone: 'plateau', niveau: 'simple', groupes: [
    { nom: 'Sens', champs: [{ nom: 'Sens', choix: ['Portrait', 'Paysage'], valeur: 'Portrait', aide: 'A5, toujours posée en hauteur sur la base. « Paysage » tourne le dessin.' }] }] },
  { id: 'marges', nom: 'Marges', famille: 'Feuille', icone: 'marges', niveau: 'avance', groupes: [
    { nom: 'Marges', champs: [{ nom: 'Marge des bords', unite: 'mm', valeur: '6' }, { nom: 'Marge du haut', unite: 'mm', valeur: '40' }] }] },
  { id: 'limites', nom: 'Limites de l’imprimante', famille: 'Feuille', icone: 'cadenas', niveau: 'simple', groupes: [] },
]
export const LIMITES = [['Feuille', 'A5, 148 × 210 mm'], ['Stylo levé', '150 mm/s au plus'], ['Tracé', '100 mm/s au plus'], ['Pose et levée', '20 mm/s au plus'],
  ['Pression', '10 à 200 g'], ['Marges', '5 mm au moins sur les bords, 30 mm en haut'], ['Stylos', '8 au plus']]

export const PROFILS_ORIGINE = [
  ['Stylo bille', '80 g · 40 mm/s · pointe 0,4 mm'], ['Feutre fin', '80 g · 50 mm/s · pointe 0,5 mm'], ['Feutre large', '80 g · 60 mm/s · pointe 1,2 mm'],
  ['Marqueur', '80 g · 60 mm/s · pointe 2 mm'], ['Crayon', '80 g · 30 mm/s · pointe 0,4 mm'], ['Pointe fine', '20 g · 25 mm/s · pointe 0,3 mm'],
]
export const TESTS = [
  { id: 'pointe', nom: 'Pointe', ligne: 'Remplir sans trou ni pâté.', icone: 'test-largeur', valeurs: ['0,3 mm', '0,4 mm', '0,5 mm', '0,6 mm', '0,7 mm', '0,8 mm'], actuel: 2, plage: 'De 0,3 mm à 0,8 mm.' },
  { id: 'appui', nom: 'Appui', ligne: 'Appuyer plus ou moins fort.', icone: 'test-appui', valeurs: ['−0,05 mm', '0 mm', '0,05 mm', '0,1 mm', '0,15 mm', '0,2 mm'], actuel: 3, plage: 'De −0,05 mm à 0,2 mm.' },
  { id: 'vitesse', nom: 'Vitesse', ligne: 'Tracer plus ou moins vite.', icone: 'test-vitesse', valeurs: ['25 mm/s', '35 mm/s', '50 mm/s', '65 mm/s', '80 mm/s', '100 mm/s'], actuel: 2, plage: 'De 25 mm/s à 100 mm/s.' },
  { id: 'ecriture', nom: 'Écriture', ligne: 'La taille des lettres.', icone: 'test-ecriture', valeurs: ['4 mm', '6 mm', '8 mm', '10 mm', '12 mm', '14 mm'], actuel: 3, plage: 'De 4 mm à 14 mm.' },
]

// les autres onglets
export const IMPRIMANTE = [['Nom', 'coreone-atelier'], ['Firmware', '9.1.0+18000.OD3D.48'], ['État', 'Impression en cours'], ['Buse', '215 °C → 215 °C'], ['Plateau', '59,9 °C → 60 °C'], ['Impression', '42 %, encore 1 h 05']]
export const VERSIONS = ['od3d-9.1.0.51 · OneDrop3D (bêta)', 'od3d-8.0.3.44 · OneDrop3D', 'v6.4.0 · Officiel Prusa']
export const MODELES = ['CORE One (One+, One+ Gen2)', 'CORE One L', 'CORE One INDX', 'CORE One L INDX']
export const VERSIONS_MMU = ['od3d-mmu-3.0.4+945 · OneDrop3D', 'v3.0.3 · Officiel Prusa']
export const THEMES = [
  { nom: 'Aube', categorie: 'Paysages', couleurs: ['#ff8a3d', '#2b1d3a', '#120c1c', '#3a2f4d', '#0d0a14'], etat: 'Sur l’imprimante, à jour' },
  { nom: 'Circuit de nuit', categorie: 'Mes thèmes', couleurs: ['#ff5764', '#16171b', '#060708', '#292b2f', '#090a0b'], etat: 'Sur l’imprimante, ancienne version' },
]
export const MODELES_THEMES = [
  { cat: 'Course', liste: [['Rouge course', '#ff2a2a'], ['Orange papaye', '#ff8000'], ['Bleu alpin', '#2b7bff'], ['Or champion', '#e6b84a']] },
  { cat: 'Supporters', liste: [['Bleu tribune', '#4f8dff'], ['Bleu ovale', '#7aa2ff']] },
  { cat: 'Nature', liste: [['Forêt', '#3fae6a'], ['Océan', '#1b9bd1'], ['Lavande', '#9a7bdc']] },
]
export const SONS = ['Démarrage', 'Confirmation', 'Retour', 'Erreur', 'Alerte', 'Impression terminée', 'Calibration réussie', 'Toucher l’écran']
