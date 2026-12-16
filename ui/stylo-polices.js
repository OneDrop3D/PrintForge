/* Module StyloPolices de l’onglet Stylo (chantier D, plan « PLAN_2026-12-11_printforge_atelier.md » §8) : les polices au
   trait, faites pour le stylo, et les polices de l’ordinateur. Sans DOM au chargement (page et fil de calcul).

   API (unités : mm ; une « forme » est celle du plan §4 : { traits: [{ points, ferme }], l, h }, centrée, y vers le haut) :
   - LISTE : [{ id, nom: [fr, en], style: [fr, en], licence, source }], la police d’origine (« baton ») en premier.
   - DEFAUT : 'baton'.
   - REGLAGES : les réglages d’un objet texte au format du schéma (§4) ; leurs id sont les champs de l’objet : police
     (un id de LISTE, ou 'ordinateur'), famille, graisse, italique (pour 'ordinateur'), hauteur, interligne, alignement.
   - formeTexte(chaine, { police, hauteur, interligne, alignement }) → forme : celle de StyloGeo.formeTexte (stylo-geo.js),
     qui lit aussi « police » ; un id inconnu ou absent : la police d’origine (un texte d’avant ne change pas d’un octet).
   - apercu(id, chaine = son nom, { hauteur = 10 }) → chaîne SVG (traits en currentColor) : le nom d’une police écrit
     dans cette police, pour le menu. Demande StyloFormes (stylo-formes.js), chargé avec ce module.
   - COURANTES : les familles de l’ordinateur que l’on cherche (Mac, Windows, Linux, Android, lisibles pour les dys).
   - policesOrdinateur(liste = COURANTES) → [famille] : celles installées. PAGE SEULEMENT (mesure dans un canvas).
   - imageTexte(chaine, { famille, graisse = 'normal' | 'bold', italique, hauteur = 10, interligne = 1.6,
     alignement = 'gauche', pxParMm = 10 }) → { w, h, gris: Uint8Array (0 noir, 255 blanc), mmParPx } : le texte
     écrit par l’ordinateur, capitales de « hauteur » mm, prêt pour les modes de StyloModes (Trait pour une police fine,
     Contours ou un remplissage pour une grasse). 4 millions de pixels et 16 384 px de côté au plus (pxParMm baissé, dit par mmParPx).
     PAGE SEULEMENT (canvas). */
(() => {
  'use strict';
  const LISTE = [
    { id: 'baton', nom: ['Bâton', 'Print'], style: ['Lettres simples d’un seul trait, très lisibles : la police d’origine', 'Simple single-stroke letters, very legible: the original font'], licence: 'Hershey', source: 'Hershey Roman Simplex' },
    { id: 'attachee', nom: ['Attachée', 'Cursive'], style: ['Écriture attachée et penchée, avec des boucles, comme à l’école', 'Joined-up slanted handwriting with loops, as taught at school'], licence: 'OFL 1.1', source: 'EMS Decorous Script' },
    { id: 'manuscrite', nom: ['Manuscrite', 'Handwritten'], style: ['Lettres détachées, écrites à la main', 'Hand-printed letters'], licence: 'OFL 1.1', source: 'EMS Tech' },
    { id: 'classique', nom: ['Classique', 'Classic'], style: ['Lettres à empattements, traits doublés comme une gravure', 'Serif letters with doubled strokes, like an engraving'], licence: 'Hershey', source: 'Hershey Serif medium' },
    { id: 'gothique', nom: ['Gothique', 'Gothic'], style: ['Lettres gothiques d’autrefois, pour un diplôme ou une fête', 'Old blackletter, for a certificate or a celebration'], licence: 'Hershey', source: 'Hershey Gothic English' },
    { id: 'moderne', nom: ['Moderne', 'Modern'], style: ['Lettres fines et régulières, la ligature Œ comprise', 'Thin, even letters, with the Œ ligature'], licence: 'OFL 1.1', source: 'Relief SingleLine' },
  ];
  const DEFAUT = 'baton', ORDINATEUR = 'ordinateur', SI_ORDI = { reglage: 'police', vaut: ORDINATEUR };
  const REGLAGES = [
    { id: 'police', nom: ['Police', 'Font'], type: 'choix', defaut: DEFAUT, niveau: 'simple',
      aide: ['La forme des lettres : une police au trait, faite pour le stylo, ou une police de l’ordinateur.', 'The shape of the letters: a single-stroke font made for the pen, or a computer font.'],
      choix: [...LISTE.map(({ id, nom }) => ({ id, nom })), { id: ORDINATEUR, nom: ['Police de l’ordinateur', 'Computer font'] }] },
    { id: 'famille', nom: ['Police de l’ordinateur', 'Computer font'], type: 'texte', defaut: '', niveau: 'simple', si: SI_ORDI,
      aide: ['Une police installée sur l’ordinateur (liste : policesOrdinateur). Ses lettres sont tracées comme une image.', 'A font installed on the computer. Its letters are drawn like a picture.'] },
    { id: 'graisse', nom: ['Épaisseur des lettres', 'Letter weight'], type: 'choix', defaut: 'normal', niveau: 'avance', si: SI_ORDI,
      aide: ['Grasse : des lettres épaisses, à remplir ou à contourner.', 'Bold: thick letters, to fill or to outline.'],
      choix: [{ id: 'normal', nom: ['Normale', 'Regular'] }, { id: 'bold', nom: ['Grasse', 'Bold'] }] },
    { id: 'italique', nom: ['Lettres penchées', 'Slanted letters'], type: 'case', defaut: false, niveau: 'avance', si: SI_ORDI,
      aide: ['L’italique de la police, si elle en a un.', 'The font’s italic, if it has one.'] },
    { id: 'hauteur', nom: ['Hauteur des lettres', 'Letter height'], type: 'nombre', unite: 'mm', min: 2, max: 60, pas: 0.5, defaut: 10, niveau: 'simple',
      aide: ['La hauteur des majuscules, la même dans toutes les polices.', 'The height of capital letters, the same in every font.'] },
    { id: 'interligne', nom: ['Interligne', 'Line spacing'], type: 'curseur', min: 1, max: 3, pas: 0.1, defaut: 1.6, niveau: 'simple',
      aide: ['L’écart entre deux lignes, en hauteurs de lettre.', 'The gap between two lines, in letter heights.'], bornes: [['Serré', 'Tight'], ['Aéré', 'Loose']] },
    { id: 'alignement', nom: ['Alignement', 'Alignment'], type: 'choix', defaut: 'centre', niveau: 'simple',
      aide: ['Où vont les lignes plus courtes que la plus longue.', 'Where lines shorter than the longest one go.'],
      choix: [{ id: 'gauche', nom: ['À gauche', 'Left'] }, { id: 'centre', nom: ['Au centre', 'Centre'] }, { id: 'droite', nom: ['À droite', 'Right'] }] },
  ];

  const formeTexte = (chaine, o = {}) => globalThis.StyloGeo.formeTexte(chaine, o);
  const apercu = (id, chaine, { hauteur = 10 } = {}) =>
    globalThis.StyloFormes.svg(formeTexte(chaine ?? (LISTE.find((p) => p.id === id) || LISTE[0]).nom[0], { police: id, hauteur }));

  const COURANTES = [
    // Mac
    'Helvetica Neue', 'Helvetica', 'Avenir', 'Avenir Next', 'Futura', 'Gill Sans', 'Optima', 'Verdana', 'Trebuchet MS', 'Georgia', 'Times New Roman',
    'Palatino', 'Baskerville', 'Didot', 'Bodoni 72', 'Big Caslon', 'Cochin', 'Hoefler Text', 'Iowan Old Style', 'Charter', 'American Typewriter',
    'Courier New', 'Menlo', 'Monaco', 'Rockwell', 'Copperplate', 'Impact', 'Arial', 'Arial Rounded MT Bold', 'Chalkboard', 'Chalkboard SE', 'Chalkduster',
    'Marker Felt', 'Noteworthy', 'Bradley Hand', 'Brush Script MT', 'Snell Roundhand', 'Savoye LET', 'Zapfino', 'Apple Chancery', 'Party LET', 'Papyrus',
    'Herculanum', 'Luminari', 'Trattatello', 'Phosphate', 'SignPainter', 'Skia', 'Comic Sans MS',
    // Windows
    'Segoe UI', 'Segoe Print', 'Segoe Script', 'Calibri', 'Cambria', 'Candara', 'Consolas', 'Constantia', 'Corbel', 'Bahnschrift', 'Gabriola', 'Ink Free',
    'Lucida Handwriting', 'MV Boli', 'Century Gothic', 'Garamond', 'Book Antiqua', 'Monotype Corsiva', 'Old English Text MT', 'Edwardian Script ITC',
    'Freestyle Script', 'French Script MT', 'Kristen ITC', 'Curlz MT', 'Jokerman', 'Chiller', 'Blackadder ITC', 'Vladimir Script',
    // Linux
    'DejaVu Sans', 'DejaVu Serif', 'Liberation Sans', 'Liberation Serif', 'Noto Sans', 'Noto Serif', 'Ubuntu', 'Cantarell',
    // Android (Noto Sans et Noto Serif sont plus haut)
    'Roboto', 'Roboto Condensed', 'Roboto Mono', 'Noto Sans Mono', 'Droid Sans Mono', 'Cutive Mono', 'Coming Soon', 'Dancing Script', 'Carrois Gothic SC', 'SamsungOne',
    // lisibles pour les dys
    'OpenDyslexic', 'Andika', 'Lexend', 'Atkinson Hyperlegible', 'Luciole',
  ];
  /** Les familles de « liste » installées : leur mesure diffère de celle d’au moins une famille générique. PAGE SEULEMENT. */
  function policesOrdinateur(liste = COURANTES) {
    const x = document.createElement('canvas').getContext('2d'), essai = 'mmmmmmmmmmlli WQ@ 0123 éàç';
    const largeur = (famille) => { x.font = `72px ${famille}`; return x.measureText(essai).width; };
    const generiques = ['monospace', 'serif', 'sans-serif'], ref = generiques.map(largeur);
    return liste.filter((nom) => generiques.some((g, i) => largeur(`"${nom.replace(/"/g, '')}", ${g}`) !== ref[i]));
  }

  /** Le texte écrit par l’ordinateur en niveaux de gris, à la taille réelle (mmParPx). PAGE SEULEMENT. */
  function imageTexte(chaine, { famille = 'sans-serif', graisse = 'normal', italique = false, hauteur = 10, interligne = 1.6, alignement = 'gauche', pxParMm = 10 } = {}) {
    const toile = document.createElement('canvas'), x = toile.getContext('2d', { willReadFrequently: true });
    const police = (px) => `${italique ? 'italic ' : ''}${graisse === 'bold' ? 'bold' : 'normal'} ${px}px "${String(famille).replace(/"/g, '')}", sans-serif`;
    x.font = police(100);
    const cap = x.measureText('H').actualBoundingBoxAscent || 70; // hauteur des capitales pour 100 px
    const lignes = String(chaine).split(/\r?\n/);
    const mesurer = (k) => { // k px par mm : tailles des lignes et de l’image
      x.font = police(100 * hauteur * k / cap);
      const m = lignes.map((l) => x.measureText(l)), pas = interligne * hauteur * k, marge = Math.ceil(hauteur * k * 0.3) + 2;
      const larg = Math.max(1, ...m.map((v) => v.actualBoundingBoxLeft + v.actualBoundingBoxRight));
      const haut = Math.max(hauteur * k, ...m.map((v) => v.actualBoundingBoxAscent)), bas = Math.max(0, ...m.map((v) => v.actualBoundingBoxDescent));
      return { m, pas, marge, larg, haut, w: Math.ceil(larg + 2 * marge), h: Math.ceil(haut + bas + pas * (lignes.length - 1) + 2 * marge) };
    };
    let k = Math.max(1, Number(pxParMm) || 10), t = mesurer(k);
    // trop de pixels, ou un côté plus long qu’un canvas ne le permet : l’échelle baisse (les marges ne suivent pas tout à fait)
    for (let i = 0; i < 10 && (t.w * t.h > 4e6 || Math.max(t.w, t.h) > 16384); i++) { k *= Math.min(Math.sqrt(4e6 / (t.w * t.h)), 16384 / Math.max(t.w, t.h)) * 0.97; t = mesurer(k); }
    Object.assign(toile, { width: t.w, height: t.h });
    x.fillStyle = '#fff';
    x.fillRect(0, 0, t.w, t.h);
    x.font = police(100 * hauteur * k / cap);
    x.fillStyle = '#000';
    x.textBaseline = 'alphabetic';
    lignes.forEach((l, i) => {
      const v = t.m[i], libre = t.larg - (v.actualBoundingBoxLeft + v.actualBoundingBoxRight);
      const dx = alignement === 'droite' ? libre : alignement === 'centre' ? libre / 2 : 0;
      x.fillText(l, t.marge + dx + v.actualBoundingBoxLeft, t.marge + t.haut + i * t.pas);
    });
    const rgba = x.getImageData(0, 0, t.w, t.h).data, gris = new Uint8Array(t.w * t.h);
    for (let i = 0; i < gris.length; i++) gris[i] = rgba[i * 4];
    return { w: t.w, h: t.h, gris, mmParPx: 1 / k };
  }

  globalThis.StyloPolices = { LISTE, DEFAUT, REGLAGES, formeTexte, apercu, COURANTES, policesOrdinateur, imageTexte };
})();
