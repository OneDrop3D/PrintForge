/* Les polices de l'ordinateur, pour l'onglet Stylo : ce qui demande le canvas de la page. Les polices au trait, faites pour
   le stylo (StyloPolices.LISTE, REGLAGES, formeTexte, apercu), sont dans le moteur (moteur/src/polices.rs).
   - COURANTES : les familles que l'on cherche (Mac, Windows, Linux, Android, lisibles pour les dys).
   - policesOrdinateur(liste = COURANTES) → [famille] : celles installées (mesure dans un canvas).
   - imageTexte(chaine, { famille, graisse = 'normal' | 'bold', italique, hauteur = 10, interligne = 1.6,
     alignement = 'gauche', pxParMm = 10 }) → { w, h, gris: Uint8Array (0 noir, 255 blanc), mmParPx } : le texte
     écrit par l'ordinateur, capitales de « hauteur » mm, prêt pour les modes de StyloModes (Trait pour une police fine,
     Contours ou un remplissage pour une grasse). 4 millions de pixels et 16 384 px de côté au plus (pxParMm baissé, dit par mmParPx). */
(() => {
  'use strict';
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

  Object.assign(StyloPolices, { COURANTES, policesOrdinateur, imageTexte });
})();
