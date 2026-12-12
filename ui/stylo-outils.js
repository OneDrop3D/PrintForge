/* Module StyloOutils de l’onglet Stylo : le moteur des outils de peinture (chantier H, plan
   « PLAN_2026-12-11_printforge_atelier.md » §12). Remplissage intelligent, pinceau, gomme, crayon (main levée) ; le
   miroir est dans StyloGeo.matriceObjet (o.miroir). Sans DOM : page et fil de calcul (stylo-calcul.js) ; se sert de
   StyloGeo (stylo-geo.js) et de StyloModes.remplir (stylo-modes.js), chargés avant lui.

   Repères. « Cadre » : la feuille dans le sens du dessin, en mm, y vers le haut (celui de l’éditeur et de composer).
   « Objet » : le repère propre d’un objet, centré sur (0 ; 0), y vers le haut ; StyloGeo.matriceObjet(o) le passe au
   cadre (miroir compris). Un polygone : [[x, y], …] (mm), fermé (le dernier point redit le premier) ; plusieurs
   polygones se lisent avec la règle pair-impair : un polygone dans un autre est un trou.

   API
   - OUTILS : [{ id, nom: [fr, en], aide: [fr, en], cree, reglages }], dans l’ordre de la barre : selection, remplir
     (Remplissage intelligent), pinceau, gomme, crayon. cree : le type d’objet que l’outil ajoute ('remplissage',
     'gomme', 'main' ; null pour la sélection). reglages : schéma du plan §4 ; leurs id sont ceux des options des
     fonctions ci-dessous et les champs des objets créés. Le stylo se choisit comme pour tout objet (hors du schéma).
   - OBJETS : { remplissage, gomme, main } → { nom: [fr, en], reglages } : le panneau d’un objet choisi de ce type.
   - traitsVus({ objets, attribution, stylos }, formes) → [{ points (cadre), largeur (mm) }] : ce que le plateau trace,
     chaque trait avec la largeur de la pointe de son stylo ; objets cachés sautés, gommes appliquées ; d’un remplissage,
     seul son bord compte (un trait fin), pas ses hachures. Même entrée que StyloGeo.composer (formes : id → forme).
   - region(traits, point, { tolerance = 1, pxParMm = 10, zone = StyloGeo.ZONE, largeur = 0.4 }) → { polygones,
     ouverte, fuite, fermeA, aire, tolerance, raison } : la zone fermée autour du point (cadre, mm). traits : ceux de
     traitsVus (largeur : celle d’un trait qui n’en dit pas) ; zone : la zone utile, StyloGeo.cadre(orientation,
     marges).zone ; tolerance : la largeur des trous fermés (mm, 0 → 5) ; pxParMm : la finesse (10 : 0,1 mm).
       polygones : le contour de la zone et ses trous, au bord de l’encre des traits (pair-impair) ;
       ouverte : la zone va jusqu’au bord de la zone utile (polygones la montrent, à ne pas remplir) ; fuite :
         { point, largeur } (mm) : l’ouverture par où elle s’échappe (le goulot du chemin le plus large vers le bord) ;
         fermeA : la tolérance qui la fermerait, ou null (plus de 5 mm : il faut fermer le trait) ;
       aire : mm² ; raison : null (zone trouvée), 'ouverte', 'trait' (le point est sur un trait), 'hors' (hors zone),
         'trop' (zone percée de plus de StyloGeo.LIMITES.traits îles, un pointillisme : pas de polygones).
     La carte (traits rendus, distances) est gardée tant que le même tableau traits revient avec les mêmes options :
     un survol ne paie que la diffusion. Un tableau changé doit être un nouveau tableau.
   - regionImage(img, point, { tolerance = 20 }) → { polygones, aire, raison } : la zone de couleur voisine (ΔE 1976,
     tolerance) d’une image { w, h, gris } ou { w, h, rgba }, autour de point ; point et polygones dans le repère de la
     forme de l’image (celui de StyloGeo.formePhoto : mm, centré, y vers le haut, PHOTO_COTE au grand côté) ; raison :
     null, 'hors' ou 'trop', comme region.
   - peindre(chemins, { pxParMm = 10 }) → polygones : la surface couverte par le pinceau, chemins = [{ points, rayon }]
     (mm, même repère en sortie).
   - remplir(polygones, { remplissage = 'plein', ecart = 1, angleHachures = 45, tour = false, largeur = 0.4,
     echelle = 1 }) → traits [{ points, ferme }] : de quoi remplir les polygones au stylo de pointe « largeur ». Les
     lignes s’arrêtent à une demi-pointe moins RECOUVREMENT du bord : l’encre couvre le papier jusqu’au trait voisin, le
     chevauche de 0,1 mm, et ne passe jamais de l’autre côté (si ce trait fait au moins 0,1 mm). 'plein' : hachures à
     0,85 pointe, reliées en zigzag là où le lien reste dedans, et leur tour ; 'hachures', 'croisees' : par
     StyloModes.remplir, à « ecart » mm ; 'concentrique' : des tours à « ecart » mm, depuis le bord. tour : tracer aussi
     le tour (toujours pour plein et concentrique). echelle : celle de l’objet (écart et pointe valent sur la feuille).
   - gommer(traits, masques, { largeur = 0 }) → traits : les traits coupés par les polygones de la gomme (pair-impair),
     en vecteurs ; un bout coupé recule d’une demi-pointe (largeur : mm, ou fonction du trait) pour que l’encre
     s’arrête au bord de la gomme ; un trait fermé coupé devient ouvert ; un trait non touché est rendu tel quel.
   - gommerSous(traits, o, stylos) → nombre de points : pour composer, efface en place les traits déjà posés (les
     objets placés sous la gomme o) ; largeur de chacun d’après son stylo.
   - lisserMain(points, { force = 50, fermer = true, ecran = 0.3 }) → { points, ferme, pose? } | null : un trait à main
     levée (points du pointeur dans le cadre, mm) sans tremblement, angles voulus gardés, simplifié. force : 0 → 100 ;
     ecran : mm par pixel de l’écran (le tremblement se mesure à l’écran) ; fermer : une fin qui revient près du début
     ferme le trait. Un seul point : une pose (pose: true).
   - objet(type, geometrie, valeurs) → les champs à garder dans le projet pour un nouvel objet (sans id, nom, stylo,
     cache, que la page ajoute) : geometrie dans le cadre (polygones ; traits pour 'main'), rangée dans le repère de
     l’objet, centrée sur sa boîte :
       remplissage : { type, x, y, echelle: 1, angle: 0, polygones, remplissage, ecart, angleHachures, tour } (+ stylo) ;
       gomme : { type, x, y, echelle: 1, angle: 0, polygones } (pas de stylo) ;
       main : { type, x, y, echelle: 1, angle: 0, traits: [{ points, ferme? , pose? }] } (+ stylo).
     Tout objet peut avoir miroir: { h, v } (booléens). Coordonnées arrondies au micromètre.
   - forme(o, { largeur = 0.4 }) → la forme (plan §4) de l’un de ces objets ; largeur : la pointe du stylo de l’objet
     (StyloGeo.reglages(stylo).largeur) ; à refaire si elle change, ou l’échelle. Celle d’une gomme a gomme: true et ses
     traits sont son bord : à montrer comme une zone effacée, jamais comme de l’encre (composer ne la trace pas).
   - valide(o) → booléen : la géométrie d’un objet de ces trois types est bien formée, et o.miroir, s’il y en a un (pour
     StyloGeo.lireProjet, qui contrôle déjà id, x, y, echelle, angle de tout objet).
   - versObjet(point, o), versCadre(polygones, o) : d’un repère à l’autre (o : l’objet, miroir compris).
   - retourner(o, 'h' | 'v') → { miroir, angle } à écrire dans l’objet : le bouton Miroir (gauche ↔ droite, haut ↔ bas),
     comme dans un logiciel de dessin : l’image à l’écran est retournée, même pour un objet tourné (son angle change de
     signe ; o.miroir seul retournerait l’objet dans son propre repère, de travers s’il est tourné).
   - message(resultat) → [fr, en] | null : ce qu’il faut dire après region (zone ouverte, clic sur un trait…).
   Mesures (tests/outils.mjs, feuille pleine de 107 000 points à 0,1 mm) : region, carte comprise, 190 ms dans Node et 90
   à 130 ms dans un fil de calcul de WebKit ; survol (carte gardée) 3 à 5 ms ; zone ouverte et sa fuite 140 à 220 ms ;
   remplir un cœur de 60 mm en plein, 50 ms ; lisser une signature, 5 ms. Tout est déterministe. */
(() => {
  'use strict';
  const G = globalThis.StyloGeo;
  const borner = (v, a, b) => Math.min(b, Math.max(a, v));
  const nombre = (v, d) => (v !== '' && v != null && Number.isFinite(Number(v)) ? Number(v) : d);
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const arrondi = (v) => Math.round(v * 1000) / 1000;
  const TOLERANCE_MAX = 5;   // mm : au-delà, ce n'est plus un petit trou, il faut fermer le trait
  const RECOUVREMENT = 0.1;  // mm : l'encre d'un remplissage chevauche le trait qui l'entoure (jamais de blanc entre eux)
  const PLEIN = 0.85;        // écart des passes du plein, en largeurs de pointe : pas de blanc même si la pointe est un peu fine

  /* ---------- Réglages (schéma du plan §4) ---------- */
  const DE_HACHURES = ['hachures', 'croisees', 'concentrique'];
  const R = {
    source: { id: 'source', nom: ['Chercher la zone dans', 'Find the area in'], type: 'choix', defaut: 'traits', niveau: 'avance',
      aide: ['Les traits de la feuille, ou les couleurs de l’image sous le clic (une photo, un dessin posé).', 'The lines on the sheet, or the colours of the picture under the click (a photo, a placed drawing).'],
      choix: [{ id: 'traits', nom: ['Les traits', 'The lines'] }, { id: 'image', nom: ['Les couleurs de l’image', 'The picture colours'] }] },
    tolerance: { id: 'tolerance', nom: ['Fermer les petits trous', 'Close small gaps'], type: 'nombre', unite: 'mm', min: 0, max: TOLERANCE_MAX, pas: 0.1, defaut: 1, niveau: 'simple',
      si: { reglage: 'source', vaut: 'traits' },
      aide: ['Un trait qui ne ferme pas tout à fait la zone : les trous jusqu’à cette largeur sont fermés. 0 : aucun.', 'A line that does not quite close the area: gaps up to this width are closed. 0: none.'] },
    toleranceCouleur: { id: 'toleranceCouleur', nom: ['Couleurs prises', 'Colours taken'], type: 'curseur', min: 1, max: 60, pas: 1, defaut: 20, niveau: 'simple',
      si: { reglage: 'source', vaut: 'image' }, bornes: [['la même', 'the same'], ['les voisines', 'similar ones']],
      aide: ['Jusqu’où une couleur de l’image peut s’écarter de celle du clic et rester dans la zone.', 'How far a colour of the picture may differ from the clicked one and still be in the area.'] },
    remplissage: { id: 'remplissage', nom: ['Remplissage', 'Fill'], type: 'choix', defaut: 'plein', niveau: 'simple',
      aide: ['Comment le stylo remplit la zone. Plein : des passes serrées, sans blanc.', 'How the pen fills the area. Solid: close passes, no white.'],
      choix: [{ id: 'plein', nom: ['Plein', 'Solid'] }, { id: 'hachures', nom: ['Hachures', 'Hatching'] }, { id: 'croisees', nom: ['Hachures croisées', 'Cross-hatching'] },
        { id: 'concentrique', nom: ['Concentrique', 'Concentric'] }] },
    ecart: { id: 'ecart', nom: ['Écart des lignes', 'Line gap'], type: 'nombre', unite: 'mm', min: 0.3, max: 10, pas: 0.1, defaut: 1, niveau: 'simple',
      si: { reglage: 'remplissage', vaut: DE_HACHURES },
      aide: ['Distance entre deux lignes, sur la feuille.', 'Distance between two lines, on the sheet.'] },
    angleHachures: { id: 'angleHachures', nom: ['Angle des lignes', 'Line angle'], type: 'angle', unite: '°', min: -180, max: 180, pas: 5, defaut: 45, niveau: 'simple',
      si: { reglage: 'remplissage', vaut: ['plein', 'hachures', 'croisees'] }, aide: ['0° : lignes à l’horizontale.', '0°: horizontal lines.'] },
    tour: { id: 'tour', nom: ['Tracer le tour', 'Draw the outline'], type: 'case', defaut: false, niveau: 'avance', si: { reglage: 'remplissage', vaut: ['hachures', 'croisees'] },
      aide: ['Un trait tout autour de la zone, où les lignes s’arrêtent.', 'A line all around the area, where the lines stop.'] },
    pinceau: { id: 'taille', nom: ['Taille du pinceau', 'Brush size'], type: 'nombre', unite: 'mm', min: 0.5, max: 40, pas: 0.5, defaut: 5, niveau: 'simple',
      aide: ['La largeur de la trace du pinceau, sur la feuille.', 'The width of the brush mark, on the sheet.'] },
    gomme: { id: 'taille', nom: ['Taille de la gomme', 'Eraser size'], type: 'nombre', unite: 'mm', min: 0.5, max: 40, pas: 0.5, defaut: 4, niveau: 'simple',
      aide: ['La largeur de la gomme, sur la feuille. Elle n’efface que les objets placés sous elle.', 'The width of the eraser, on the sheet. It only erases the objects placed under it.'] },
    lissage: { id: 'force', nom: ['Lissage', 'Smoothing'], type: 'curseur', min: 0, max: 100, pas: 5, defaut: 50, niveau: 'simple', bornes: [['fidèle', 'faithful'], ['doux', 'smooth']],
      aide: ['Efface le tremblement de la main. Les angles marqués restent.', 'Removes the shaking of the hand. Sharp corners stay.'] },
    fermer: { id: 'fermer', nom: ['Fermer les formes', 'Close the shapes'], type: 'case', defaut: true, niveau: 'avance',
      aide: ['Un trait qui finit près de son début est fermé : on peut le remplir.', 'A line that ends near its start is closed: it can be filled.'] },
  };
  const DE_REMPLISSAGE = [R.remplissage, R.ecart, R.angleHachures, R.tour];
  const OUTILS = [
    { id: 'selection', nom: ['Sélection', 'Select'], aide: ['Choisir, déplacer, tourner les objets.', 'Pick, move, turn the objects.'], cree: null, reglages: [] },
    { id: 'remplir', nom: ['Remplissage intelligent', 'Smart fill'], cree: 'remplissage', reglages: [R.source, R.tolerance, R.toleranceCouleur, ...DE_REMPLISSAGE],
      aide: ['Un clic dans une zone fermée par des traits la remplit au stylo choisi. Le survol montre la zone.', 'A click in an area closed by lines fills it with the chosen pen. Hovering shows the area.'] },
    { id: 'pinceau', nom: ['Pinceau', 'Brush'], cree: 'remplissage', reglages: [R.pinceau, ...DE_REMPLISSAGE],
      aide: ['Peindre une zone à la main ; elle se remplit au stylo choisi.', 'Paint an area by hand; it is filled with the chosen pen.'] },
    { id: 'gomme', nom: ['Gomme', 'Eraser'], cree: 'gomme', reglages: [R.gomme],
      aide: ['Efface les traits des objets placés sous la gomme, au trait près.', 'Erases the lines of the objects under the eraser, cleanly.'] },
    { id: 'crayon', nom: ['Crayon', 'Pencil'], cree: 'main', reglages: [R.lissage, R.fermer],
      aide: ['Dessiner à main levée ; le trait est lissé.', 'Draw freehand; the line is smoothed.'] },
  ];
  const OBJETS = {
    remplissage: { nom: ['Remplissage', 'Fill'], reglages: DE_REMPLISSAGE },
    gomme: { nom: ['Gomme', 'Eraser'], reglages: [] },
    main: { nom: ['Main levée', 'Freehand'], reglages: [] },
  };
  const MODES_REMPLIR = R.remplissage.choix.map((c) => c.id);

  /* ---------- Trames ---------- */
  // Les pixels dont le centre (i + 0,5 ; j + 0,5) est à moins de R du segment ab (en pixels), mis à 1 : un intervalle
  // par rangée (la capsule est convexe : l'union des deux disques et de la bande en donne les bouts)
  function capsule(m, W, H, ax, ay, bx, by, R) {
    const j0 = Math.max(0, Math.ceil(Math.min(ay, by) - R - 0.5)), j1 = Math.min(H - 1, Math.floor(Math.max(ay, by) + R - 0.5));
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy), ux = L ? dx / L : 0, uy = L ? dy / L : 0, R2 = R * R;
    for (let j = j0; j <= j1; j++) {
      const y = j + 0.5;
      let x0 = Infinity, x1 = -Infinity, e = R2 - (y - ay) * (y - ay);
      if (e >= 0) { e = Math.sqrt(e); x0 = ax - e; x1 = ax + e; }
      e = R2 - (y - by) * (y - by);
      if (e >= 0) { e = Math.sqrt(e); x0 = Math.min(x0, bx - e); x1 = Math.max(x1, bx + e); }
      if (L > 0) { // la bande : 0 ≤ (p − a)·u ≤ L et |(p − a)·n| ≤ R
        let lo = -Infinity, hi = Infinity;
        const c1 = (y - ay) * uy, c2 = (y - ay) * ux;
        if (Math.abs(ux) > 1e-12) { const t0 = ax - c1 / ux, t1 = ax + (L - c1) / ux; lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1)); } else if (c1 < 0 || c1 > L) lo = Infinity;
        if (Math.abs(uy) > 1e-12) { const t0 = ax + (c2 - R) / uy, t1 = ax + (c2 + R) / uy; lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1)); } else if (Math.abs(c2) > R) lo = Infinity;
        if (lo <= hi) { x0 = Math.min(x0, lo); x1 = Math.max(x1, hi); }
      }
      if (!(x0 <= x1)) continue;
      const i0 = Math.max(0, Math.ceil(x0 - 0.5)), i1 = Math.min(W - 1, Math.floor(x1 - 0.5));
      if (i0 <= i1) m.fill(1, j * W + i0, j * W + i1 + 1);
    }
  }
  // Des traits (mm) dans une trame { x0, y0, s (mm par pixel), W, H } : chacun à sa demi-largeur (« largeur » ou r(t)),
  // trois quarts de pixel au moins (un trait fin reste continu : la diffusion à quatre voisins ne le traverse pas)
  function encrer(m, t0, traits, rayon) {
    const { x0, y0, s, W, H } = t0;
    for (const t of traits) {
      const p = t && t.points;
      if (!p || !p.length) continue;
      const R = Math.max(0.75, rayon(t) / s);
      let ax = (p[0][0] - x0) / s, ay = (p[0][1] - y0) / s;
      if (p.length === 1) capsule(m, W, H, ax, ay, ax, ay, R);
      for (let i = 1; i < p.length; i++) {
        const bx = (p[i][0] - x0) / s, by = (p[i][1] - y0) / s;
        capsule(m, W, H, ax, ay, bx, by, R);
        ax = bx; ay = by;
      }
    }
  }
  // Une trame couvrant la boîte b (mm) plus « marge » pixels, de pas s (agrandi pour rester sous « plafond » pixels)
  function trame(b, s, marge, plafond) {
    const l = b.x1 - b.x0, h = b.y1 - b.y0;
    s = Math.max(s, Math.sqrt(Math.max(1e-12, l * h) / plafond));
    const W = Math.ceil(l / s) + 2 * marge, H = Math.ceil(h / s) + 2 * marge;
    return { x0: b.x0 - marge * s, y0: b.y0 - marge * s, s, W, H };
  }
  // Le contour (mm) des pixels où « dedans » vaut vrai, dans la fenêtre [ex0, ex1] × [ey0, ey1] de la trame : carrés
  // mobiles de StyloGeo.contours, lissés (rayon de 2 pixels) puis simplifiés à un tiers de pixel. Une limite atteinte : rien.
  function contourMasque(t0, ex0, ey0, ex1, ey1, dedans) {
    const cw = ex1 - ex0 + 1, ch = ey1 - ey0 + 1, g = new Uint8Array(cw * ch).fill(255);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if (dedans((ey0 + y) * t0.W + ex0 + x)) g[y * cw + x] = 0;
    const traits = contoursSurs({ w: cw, h: ch, gris: g }, 0.7, 0.35);
    return traits && enMm(t0, ex0, ey0, traits);
  }
  // null : plus de contours que StyloGeo.LIMITES (une zone percée de milliers d'îles, un pointillisme)
  function contoursSurs(img, force, tol) {
    try { return G.contours(img, 128, force, tol); } catch (e) { if (e instanceof G.Limite) return null; throw e; }
  }
  const enMm = (t0, ex0, ey0, traits) => traits.map((t) => t.points.map(([u, v]) => [arrondi(t0.x0 + (ex0 + u) * t0.s), arrondi(t0.y0 + (ey0 + v) * t0.s)]));

  /* ---------- Les traits que montre un plateau ---------- */
  function traitsVus({ objets = [], attribution = {}, stylos = [] } = {}, formes = new Map()) {
    const ids = stylos.map((s) => s.id), largeurs = new Map(stylos.map((s) => [s.id, G.reglages(s).largeur])), traits = [];
    for (const o of objets) {
      if (!o || o.cache) continue;
      if (o.type === 'gomme') { const r = gommer(traits, versCadre(o.polygones || [], o), { largeur: (t) => t.largeur }); traits.length = 0; for (const t of r) traits.push(t); continue; }
      const m = G.matriceObjet(o);
      if (o.type === 'remplissage') { for (const p of o.polygones || []) traits.push({ points: p.map((q) => G.appliquer(m, q)), largeur: 0 }); continue; }
      const f = formes.get(o.id), propre = o.attribution || {};
      if (!f) continue;
      for (const t of f.traits) {
        const id = t.couleur == null ? o.stylo : propre[t.couleur] ?? attribution[t.couleur] ?? o.stylo;
        traits.push({ points: t.points.map((p) => G.appliquer(m, p)), largeur: largeurs.get(ids.includes(id) ? id : ids[0]) ?? 0.4 });
      }
    }
    return traits;
  }

  /* ---------- Remplissage intelligent ---------- */
  /* La carte d'un plateau : ses traits rendus à leur largeur dans la zone (pas s), puis la distance exacte de chaque pixel
     de papier à l'encre (StyloGeo.distances, en pixels, de centre à centre). Gardée pour le même tableau de traits. */
  let gardee = null;
  function carte(traits, { pxParMm = 10, zone = G.ZONE, largeur = 0.4 } = {}) {
    const z = zone || G.ZONE, n = borner(nombre(pxParMm, 10), 1, 40), l = nombre(largeur, 0.4), cle = [n, z.x0, z.y0, z.x1, z.y1, l].join();
    if (gardee && gardee.traits === traits && gardee.cle === cle) return gardee;
    const t0 = trame(z, 1 / n, 0, 8e6), encre = new Uint8Array(t0.W * t0.H);
    encrer(encre, t0, traits || [], (t) => nombre(t.largeur, l) / 2);
    for (let i = 0; i < encre.length; i++) encre[i] ^= 1; // 1 : le papier
    gardee = { traits, cle, ...t0, D: G.distances(encre, t0.W, t0.H), etat: new Uint8Array(t0.W * t0.H), file: new Int32Array(t0.W * t0.H) };
    return gardee;
  }
  // Monter la pente des distances depuis p (au voisin le plus éloigné de l'encre) jusqu'à passer T, ou au sommet
  function monter({ D, W, H }, p, T) {
    for (;;) {
      const x = p % W, y = (p - x) / W;
      let haut = p;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy, q = yy * W + xx;
        if (xx >= 0 && yy >= 0 && xx < W && yy < H && D[q] > D[haut]) haut = q;
      }
      if (haut === p || D[haut] > T) return haut;
      p = haut;
    }
  }
  function region(traits, point, o = {}) {
    const c = carte(traits, o), { W, H, D, s, x0, y0, etat, file } = c, tol = borner(nombre(o.tolerance, 1), 0, TOLERANCE_MAX);
    const rien = (raison) => ({ polygones: [], ouverte: false, fuite: null, fermeA: null, aire: 0, tolerance: tol, raison });
    if (!Array.isArray(point)) return rien('hors');
    const i0 = Math.floor((point[0] - x0) / s), j0 = Math.floor((point[1] - y0) / s);
    if (!(i0 >= 0 && j0 >= 0 && i0 < W && j0 < H)) return rien('hors');
    let p = j0 * W + i0;
    if (D[p] === 0) return rien('trait');
    // Le cœur : les pixels à plus de tol / 2 de l'encre (centre à plus de T des centres d'encre, qui sont à ½ pixel du
    // bord du trait) : un trou plus étroit que tol est fermé. Un clic près d'un trait monte d'abord vers le large ; une
    // zone plus étroite que tol garde la moitié de sa largeur comme tolérance.
    let T = tol / 2 / s + 0.5;
    if (D[p] <= T) { p = monter(c, p, T); if (D[p] <= T) T = Math.max(0.5, D[p] / 2); }
    etat.fill(0);
    let a = 0, b = 0, touche = false, bx0 = W, by0 = H, bx1 = -1, by1 = -1;
    etat[p] = 1; file[b++] = p;
    while (a < b) { // diffusion à quatre voisins
      const q = file[a++], x = q % W, y = (q - x) / W;
      if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
      if (x > 0) { if (!etat[q - 1] && D[q - 1] > T) { etat[q - 1] = 1; file[b++] = q - 1; } } else touche = true;
      if (x < W - 1) { if (!etat[q + 1] && D[q + 1] > T) { etat[q + 1] = 1; file[b++] = q + 1; } } else touche = true;
      if (y > 0) { if (!etat[q - W] && D[q - W] > T) { etat[q - W] = 1; file[b++] = q - W; } } else touche = true;
      if (y < H - 1) { if (!etat[q + W] && D[q + W] > T) { etat[q + W] = 1; file[b++] = q + W; } } else touche = true;
    }
    /* Retour jusqu'à l'encre : chaque pixel de la bande (à moins de T) suit la pente la plus raide vers le large ; il est
       de la zone si elle mène au cœur. Les coins aigus reviennent ; l'autre côté d'un trou fermé, non (sa pente mène
       ailleurs). Dans l'ordre des distances décroissantes : le voisin suivi est toujours déjà classé. */
    const m = Math.ceil(T) + 2, ex0 = Math.max(0, bx0 - m), ey0 = Math.max(0, by0 - m), ex1 = Math.min(W - 1, bx1 + m), ey1 = Math.min(H - 1, by1 + m);
    const K = Math.floor(T * T + 1e-6), debut = new Int32Array(K + 2);
    for (let y = ey0; y <= ey1; y++) for (let x = ex0, q = y * W + ex0; x <= ex1; x++, q++) { const d = D[q]; if (d > 0 && d <= T && !etat[q]) debut[K - Math.round(d * d) + 1]++; }
    for (let k = 1; k <= K + 1; k++) debut[k] += debut[k - 1];
    const ordre = new Int32Array(debut[K + 1]);
    for (let y = ey0; y <= ey1; y++) for (let x = ex0, q = y * W + ex0; x <= ex1; x++, q++) { const d = D[q]; if (d > 0 && d <= T && !etat[q]) ordre[debut[K - Math.round(d * d)]++] = q; }
    for (let k = 0; k < ordre.length; k++) {
      const q = ordre[k], x = q % W, y = (q - x) / W, d = D[q];
      let suivi = -1, pente = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if ((!dx && !dy) || xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const r = yy * W + xx, e = (D[r] - d) * (dx && dy ? Math.SQRT1_2 : 1);
        if (e > pente) { pente = e; suivi = r; }
      }
      etat[q] = suivi >= 0 && (etat[suivi] === 1 || etat[suivi] === 2) ? 2 : 3;
    }
    let n = 0;
    for (let y = ey0; y <= ey1; y++) for (let x = ex0, q = y * W + ex0; x <= ex1; x++, q++) if (etat[q] === 1 || etat[q] === 2) n++;
    const polygones = contourMasque(c, ex0, ey0, ex1, ey1, (q) => etat[q] === 1 || etat[q] === 2);
    if (!polygones && !touche) return { ...rien('trop'), aire: n * s * s };
    const r = { polygones: polygones || [], ouverte: touche, fuite: null, fermeA: null, aire: n * s * s, tolerance: tol, raison: touche ? 'ouverte' : null };
    if (touche) {
      r.fuite = fuite(c, p);
      const f = Math.ceil((r.fuite.largeur + s) * 10) / 10; // un pixel de marge : la largeur est lue au pixel près
      r.fermeA = f <= TOLERANCE_MAX ? f : null;
    }
    return r;
  }
  /* La fuite : du point au bord par le chemin le plus large (inondation par le haut, files par quart de pixel, chaque
     pixel retient d'où il vient) ; son goulot, le pixel le plus proche de l'encre sur ce chemin (le premier en venant
     du bord), est l'ouverture. Largeur : deux fois sa distance au trait. */
  function fuite(c, p) {
    const { W, H, D, s, x0, y0, file: suite, etat: venu } = c, NB = 16384, tete = new Int32Array(NB).fill(-1), PAS = [0, 1, -1, W, -W];
    const cle = (q) => Math.min(NB - 1, Math.floor(D[q] * 4));
    venu.fill(0);
    let haut = cle(p), bord = p;
    venu[p] = 5; suite[p] = -1; tete[haut] = p;
    // venu : 1 à 4, le pas vers le pixel d'où il a été atteint ; 5, le départ
    const pousser = (r, d) => { if (!venu[r] && D[r] > 0) { venu[r] = d; const k = cle(r); suite[r] = tete[k]; tete[k] = r; if (k > haut) haut = k; } };
    for (;;) {
      while (haut >= 0 && tete[haut] < 0) haut--;
      if (haut < 0) break;
      const q = tete[haut], x = q % W, y = (q - x) / W;
      tete[haut] = suite[q];
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) { bord = q; break; }
      pousser(q - 1, 1); pousser(q + 1, 2); pousser(q - W, 3); pousser(q + W, 4);
    }
    let goulot = bord, niveau = D[bord];
    for (let q = bord; venu[q] !== 5;) { q += PAS[venu[q]]; if (D[q] < niveau) { niveau = D[q]; goulot = q; } }
    // le chemin, de pixel en pixel, passe à un pixel près du col : 2 × niveau (et non 2 × (niveau − ½)) donne la largeur du
    // trou à 0,05 mm près (mesuré sur des trous de 0,3 à 6 mm)
    const x = goulot % W, y = (goulot - x) / W;
    return { point: [arrondi(x0 + (x + 0.5) * s), arrondi(y0 + (y + 0.5) * s)], largeur: arrondi(2 * niveau * s) };
  }

  /* ---------- Une zone de couleur dans une image ---------- */
  const LIN = Float32Array.from({ length: 256 }, (_, v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const fLab = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  function regionImage(img, point, { tolerance = 20 } = {}) {
    const w = img && img.w, h = img && img.h, rien = (raison) => ({ polygones: [], aire: 0, raison });
    if (!(w > 0 && h > 0) || !Array.isArray(point)) return rien('hors');
    const k = G.PHOTO_COTE / Math.max(w, h), i0 = Math.floor(point[0] / k + w / 2), j0 = Math.floor(h / 2 - point[1] / k);
    if (!(i0 >= 0 && j0 >= 0 && i0 < w && j0 < h)) return rien('hors');
    const N = w * h, L = new Float32Array(N), A = new Float32Array(N), B = new Float32Array(N);
    for (let i = 0; i < N; i++) { // CIELAB, blanc D65
      if (!img.rgba) { L[i] = 116 * fLab(LIN[img.gris[i]]) - 16; continue; }
      const r = LIN[img.rgba[4 * i]], g = LIN[img.rgba[4 * i + 1]], bl = LIN[img.rgba[4 * i + 2]];
      const fx = fLab((0.4124 * r + 0.3576 * g + 0.1805 * bl) / 0.95047), fy = fLab(0.2126 * r + 0.7152 * g + 0.0722 * bl), fz = fLab((0.0193 * r + 0.1192 * g + 0.9505 * bl) / 1.08883);
      L[i] = 116 * fy - 16; A[i] = 500 * (fx - fy); B[i] = 200 * (fy - fz);
    }
    const p = j0 * w + i0, t2 = borner(nombre(tolerance, 20), 0, 100) ** 2, dedans = new Uint8Array(N), file = new Int32Array(N);
    const proche = (q) => (L[q] - L[p]) ** 2 + (A[q] - A[p]) ** 2 + (B[q] - B[p]) ** 2 <= t2;
    let a = 0, b = 0;
    dedans[p] = 1; file[b++] = p;
    while (a < b) {
      const q = file[a++], x = q % w;
      if (x > 0 && !dedans[q - 1] && proche(q - 1)) { dedans[q - 1] = 1; file[b++] = q - 1; }
      if (x < w - 1 && !dedans[q + 1] && proche(q + 1)) { dedans[q + 1] = 1; file[b++] = q + 1; }
      if (q >= w && !dedans[q - w] && proche(q - w)) { dedans[q - w] = 1; file[b++] = q - w; }
      if (q < N - w && !dedans[q + w] && proche(q + w)) { dedans[q + w] = 1; file[b++] = q + w; }
    }
    const g = new Uint8Array(N);
    for (let i = 0; i < N; i++) g[i] = dedans[i] ? 0 : 255;
    const traits = contoursSurs({ w, h, gris: g }, 0.7, 0.35);
    if (!traits) return { ...rien('trop'), aire: b * k * k };
    return { polygones: traits.map((t) => t.points.map(([u, v]) => [arrondi(u * k - w * k / 2), arrondi(h * k / 2 - v * k)])), aire: b * k * k, raison: null };
  }

  /* ---------- Pinceau ---------- */
  function peindre(chemins, { pxParMm = 10 } = {}) {
    const liste = (chemins || []).filter((c) => c && Array.isArray(c.points) && c.points.length && nombre(c.rayon, 0) > 0);
    if (!liste.length) return [];
    let b = null;
    for (const c of liste) for (const [x, y] of c.points) {
      const r = Number(c.rayon);
      if (!b) b = { x0: x - r, y0: y - r, x1: x + r, y1: y + r };
      else { b.x0 = Math.min(b.x0, x - r); b.y0 = Math.min(b.y0, y - r); b.x1 = Math.max(b.x1, x + r); b.y1 = Math.max(b.y1, y + r); }
    }
    const t0 = trame(b, 1 / borner(nombre(pxParMm, 10), 1, 40), 2, 4e6), m = new Uint8Array(t0.W * t0.H);
    encrer(m, t0, liste, (c) => Number(c.rayon));
    return contourMasque(t0, 0, 0, t0.W - 1, t0.H - 1, (q) => m[q] === 1) || [];
  }

  /* ---------- Remplir des polygones au stylo ---------- */
  const anneauFerme = (p) => Array.isArray(p) && p.length >= 3;
  const fermer = (p) => (dist(p[0], p[p.length - 1]) < 1e-9 ? p : [...p, p[0]]);
  // Les polygones rentrés de d (pair-impair) : posés sur une trame fine, distance de chaque pixel au bord, contour à d
  function retrait(polys, d, pas) {
    const b = G.boite(polys.map((points) => ({ points }))), t0 = trame(b, pas, 3, 2e6), { W, H, s } = t0, m = new Uint8Array(W * H);
    const rangs = new Map();
    for (const p of polys) for (let i = 1; i < p.length; i++) { // remplissage pair-impair, rangée par rangée
      const ay = (p[i - 1][1] - t0.y0) / s - 0.5, by = (p[i][1] - t0.y0) / s - 0.5, ax = (p[i - 1][0] - t0.x0) / s - 0.5, bx = (p[i][0] - t0.x0) / s - 0.5;
      if (ay === by) continue;
      for (let j = Math.ceil(Math.min(ay, by)); j < Math.max(ay, by); j++) {
        if (!rangs.has(j)) rangs.set(j, []);
        rangs.get(j).push(ax + (bx - ax) * (j - ay) / (by - ay));
      }
    }
    for (const [j, xs] of rangs) {
      if (j < 0 || j >= H) continue;
      xs.sort((u, v) => u - v);
      for (let k = 0; k + 1 < xs.length; k += 2) { const i0 = Math.max(0, Math.ceil(xs[k])), i1 = Math.min(W - 1, Math.floor(xs[k + 1])); if (i0 <= i1) m.fill(1, j * W + i0, j * W + i1 + 1); }
    }
    const D = G.distances(m, W, H), seuil = d / s + 0.5, g = new Float32Array(W * H);
    for (let i = 0; i < g.length; i++) g[i] = 127.5 + (seuil - D[i]) * 8; // le contour passe où D vaut seuil, au dixième de pixel
    // loin(p) : p est à d du bord au moins, à 1,5 pixel près (de quoi accepter un point posé sur le contour rentré)
    const loin = ([x, y]) => { const i = Math.floor((x - t0.x0) / s), j = Math.floor((y - t0.y0) / s); return i >= 0 && j >= 0 && i < W && j < H && D[j * W + i] >= seuil - 1.5; };
    return { polys: enMm(t0, 0, 0, contoursSurs({ w: W, h: H, gris: g }, 0.35, 0.25) || []), loin, pas: s };
  }
  // StyloModes.remplir dans un repère où l'écart vaut 1 (ses bornes ne gênent ni un plein fin ni une grande échelle)
  function parModes(polys, s, remplissage, angle) {
    const f = globalThis.StyloModes.remplir({ traits: polys.map((p) => ({ points: p.map(([x, y]) => [x / s, y / s]), ferme: true })) }, { remplissage, ecart: 1, angle });
    return f.traits.slice(polys.length).map((t) => ({ points: t.points.map(([x, y]) => [x * s, y * s]), ferme: !!t.ferme }));
  }
  function remplir(polygones, { remplissage = 'plein', ecart = 1, angleHachures = 45, tour = false, largeur = 0.4, echelle = 1 } = {}) {
    const polys = (polygones || []).filter(anneauFerme).map(fermer);
    if (!polys.length) return [];
    const e = nombre(echelle, 1) > 0 ? nombre(echelle, 1) : 1, w = borner(nombre(largeur, 0.4), 0.05, 5), mode = MODES_REMPLIR.includes(remplissage) ? remplissage : 'plein';
    const d = Math.max(0, w / 2 - RECOUVREMENT) / e, s = (mode === 'plein' ? PLEIN * w : borner(nombre(ecart, 1), 0.3, 10)) / e, angle = nombre(angleHachures, 45);
    const r = retrait(polys, d, 0.05 / e), dedans = r.polys;
    if (!dedans.length) return []; // plus étroit que la pointe : rien ne tient dedans
    const traits = mode === 'plein' || mode === 'concentrique' || tour ? dedans.map((points) => ({ points, ferme: true })) : [];
    if (mode === 'concentrique') traits.push(...parModes(dedans, s, 'concentrique', 0));
    else if (mode === 'plein') traits.push(...relier(parModes(dedans, s, 'hachures', angle), s, angle, r));
    else traits.push(...parModes(dedans, s, mode, angle));
    if (traits.length > G.LIMITES.traits) throw new G.Limite('traits');
    if (traits.reduce((a, t) => a + t.points.length, 0) > G.LIMITES.points) throw new G.Limite('points');
    return traits;
  }

  /* Les arêtes de polygones, rangées dans une grille : coupes d'un segment, point dedans (pair-impair) */
  function aretes(polys) {
    const A = [];
    for (const p of polys) for (let i = 1; i < p.length; i++) if (dist(p[i - 1], p[i]) > 0) A.push([p[i - 1][0], p[i - 1][1], p[i][0], p[i][1]]);
    const b = G.boite(polys.map((points) => ({ points }))), c = Math.max(0.2, Math.sqrt(Math.max(1e-9, (b.x1 - b.x0) * (b.y1 - b.y0)) / Math.max(1, A.length)) * 2);
    const nx = Math.max(1, Math.ceil((b.x1 - b.x0) / c) + 1), ny = Math.max(1, Math.ceil((b.y1 - b.y0) / c) + 1), cases = new Map(), bandes = Array.from({ length: ny }, () => []);
    const cx = (x) => borner(Math.floor((x - b.x0) / c), 0, nx - 1), cy = (y) => borner(Math.floor((y - b.y0) / c), 0, ny - 1);
    A.forEach((a, k) => {
      for (let y = cy(Math.min(a[1], a[3])); y <= cy(Math.max(a[1], a[3])); y++) {
        bandes[y].push(k);
        for (let x = cx(Math.min(a[0], a[2])); x <= cx(Math.max(a[0], a[2])); x++) { const n = y * nx + x; if (!cases.has(n)) cases.set(n, []); cases.get(n).push(k); }
      }
    });
    const vu = new Int32Array(A.length).fill(-1);
    let tour = 0;
    return {
      b,
      // les paramètres t (0 < t < 1) où le segment pq croise une arête
      coupes(p, q) {
        const ts = [];
        if (Math.max(p[0], q[0]) < b.x0 || Math.min(p[0], q[0]) > b.x1 || Math.max(p[1], q[1]) < b.y0 || Math.min(p[1], q[1]) > b.y1) return ts;
        tour++;
        const rx = q[0] - p[0], ry = q[1] - p[1];
        for (let y = cy(Math.min(p[1], q[1])); y <= cy(Math.max(p[1], q[1])); y++) for (let x = cx(Math.min(p[0], q[0])); x <= cx(Math.max(p[0], q[0])); x++) {
          for (const k of cases.get(y * nx + x) || []) {
            if (vu[k] === tour) continue;
            vu[k] = tour;
            const [ax, ay, bx, by] = A[k], sx = bx - ax, sy = by - ay, den = rx * sy - ry * sx;
            if (Math.abs(den) < 1e-15) continue;
            const t = ((ax - p[0]) * sy - (ay - p[1]) * sx) / den, u = ((ax - p[0]) * ry - (ay - p[1]) * rx) / den;
            if (t > 1e-9 && t < 1 - 1e-9 && u >= 0 && u < 1) ts.push(t);
          }
        }
        return ts.sort((u, v) => u - v);
      },
      dedans([x, y]) {
        if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) return false;
        let n = 0;
        for (const k of bandes[cy(y)]) { const [ax, ay, bx, by] = A[k]; if ((ay > y) !== (by > y) && ax + (y - ay) * (bx - ax) / (by - ay) > x) n++; }
        return (n & 1) === 1;
      },
    };
  }
  // Le plein : chaque passe prolonge celle de la rangée d'avant quand le lien reste dans la zone rentrée (chacun de ses
  // points, tous les pixels de la trame du retrait) : un zigzag, sans lever le stylo à chaque passe
  function relier(passes, s, angle, { loin, pas }) {
    const a = angle * Math.PI / 180, n = [Math.sin(a), Math.cos(a)], chaines = [];
    const rang = (p) => Math.round((p[0] * n[0] + p[1] * n[1]) / s - 0.5);
    const lienDedans = (p, q) => { const k = Math.ceil(dist(p, q) / pas); for (let i = 1; i < k; i++) if (!loin([p[0] + (q[0] - p[0]) * i / k, p[1] + (q[1] - p[1]) * i / k])) return false; return true; };
    let prec = [], cour = [], avant = null; // les chaînes finies sur la rangée d'avant, celles de la rangée en cours
    for (const t of passes) {
      const k = rang(t.points[0]), debut = t.points[0];
      if (k !== avant) { prec = avant !== null && k === avant + 1 ? cour : []; cour = []; avant = k; }
      let ch = null;
      for (let i = 0; i < prec.length && !ch; i++) {
        const fin = prec[i] && prec[i].points[prec[i].points.length - 1];
        if (fin && dist(fin, debut) <= 12 * s && lienDedans(fin, debut)) { ch = prec[i]; prec[i] = null; }
      }
      if (ch) ch.points.push(...t.points);
      else { ch = { points: [...t.points], ferme: false }; chaines.push(ch); }
      cour.push(ch);
    }
    return chaines;
  }

  /* ---------- Gomme ---------- */
  // Raccourcir un morceau de « recul » (mm) au début (debut) et/ou à la fin (fin) ; null s'il n'en reste rien
  function reculer(pts, recul, debut, fin) {
    let p = pts;
    const couper = (q) => { // ôter « recul » au début de q
      let reste = recul;
      for (let i = 1; i < q.length; i++) {
        const l = dist(q[i - 1], q[i]);
        if (l > reste) { const t = reste / l; return [[q[i - 1][0] + (q[i][0] - q[i - 1][0]) * t, q[i - 1][1] + (q[i][1] - q[i - 1][1]) * t], ...q.slice(i)]; }
        reste -= l;
      }
      return null;
    };
    if (recul > 0 && debut) p = couper(p);
    if (p && recul > 0 && fin) { p = couper([...p].reverse()); if (p) p.reverse(); }
    return p;
  }
  function gommer(traits, masques, { largeur = 0 } = {}) {
    const polys = (masques || []).filter(anneauFerme).map(fermer);
    if (!polys.length) return traits;
    const idx = aretes(polys), { b } = idx, sortie = [];
    for (const t of traits) {
      const p = t && t.points;
      if (!p || !p.length) continue;
      const bt = G.boite([t]);
      if (bt.x1 < b.x0 || bt.x0 > b.x1 || bt.y1 < b.y0 || bt.y0 > b.y1) { sortie.push(t); continue; }
      if (p.length === 1 || p.every((q) => dist(q, p[0]) < 1e-9)) { if (!idx.dedans(p[0])) sortie.push(t); continue; }
      // les morceaux hors de la gomme, dans l'ordre du trait ; coupe : un bout qui n'est pas celui du trait
      const morceaux = [];
      let cour = null;
      for (let i = 1; i < p.length; i++) {
        const a = p[i - 1], c = p[i], ts = [0, ...idx.coupes(a, c), 1];
        for (let k = 1; k < ts.length; k++) {
          if (ts[k] - ts[k - 1] < 1e-12) continue;
          const pt = (u) => [a[0] + (c[0] - a[0]) * u, a[1] + (c[1] - a[1]) * u];
          if (idx.dedans(pt((ts[k - 1] + ts[k]) / 2))) { cour = null; continue; }
          if (!cour) { cour = { points: [pt(ts[k - 1])], debut: i === 1 && k === 1 }; morceaux.push(cour); }
          cour.points.push(ts[k] === 1 ? c : pt(ts[k]));
          cour.fin = i === p.length - 1 && ts[k] === 1;
        }
      }
      if (morceaux.length === 1 && morceaux[0].debut && morceaux[0].fin) { sortie.push(t); continue; } // pas touché
      const ferme = t.ferme || dist(p[0], p[p.length - 1]) < 1e-9;
      if (ferme && morceaux.length > 1 && morceaux[0].debut && morceaux[morceaux.length - 1].fin) { // le tour passe par le début
        const der = morceaux.pop();
        morceaux[0] = { points: [...der.points, ...morceaux[0].points.slice(1)], debut: false, fin: false };
      }
      const recul = (typeof largeur === 'function' ? nombre(largeur(t), 0) : nombre(largeur, 0)) / 2;
      for (const m of morceaux) {
        const pts = reculer(m.points, recul, !m.debut, !m.fin);
        if (pts && pts.length > 1) sortie.push({ ...t, points: pts, ferme: false });
      }
    }
    return sortie;
  }
  function gommerSous(traits, o, stylos = []) {
    const largeurs = new Map(stylos.map((s) => [s.id, G.reglages(s).largeur]));
    const r = gommer(traits, versCadre(o.polygones || [], o), { largeur: (t) => largeurs.get(t.stylo) || 0 });
    let n = 0;
    traits.length = 0;
    for (const t of r) { traits.push(t); n += t.points.length; }
    return n;
  }

  /* ---------- Crayon : lisser une main qui tremble ---------- */
  const longueur = (p) => { let l = 0; for (let i = 1; i < p.length; i++) l += dist(p[i - 1], p[i]); return l; };
  // des points tous les h mm le long de p (le dernier gardé)
  function reechantillonner(p, h) {
    const r = [p[0]];
    let reste = h;
    for (let i = 1; i < p.length; i++) {
      const l = dist(p[i - 1], p[i]);
      while (reste <= l) { const t = reste / l; r.push([p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t]); reste += h; }
      reste -= l;
    }
    if (r.length > 1 && dist(r[r.length - 1], p[p.length - 1]) < h * 0.25) r.pop(); // le vrai bout, pas un échantillon tout près
    r.push(p[p.length - 1]);
    return r;
  }
  // Moyenne gaussienne (écart-type ss points) ; bouts tenus, prolongés en miroir autour d'eux (une droite reste droite)
  function gauss(Q, ss, boucle) {
    const k = Q.length - 1, K = Math.ceil(3 * ss), wt = Array.from({ length: 2 * K + 1 }, (_, j) => Math.exp(-((j - K) ** 2) / (2 * ss * ss)));
    const somme = wt.reduce((a, v) => a + v, 0), N = Q.length;
    const at = (j) => {
      if (boucle) return Q[((j % N) + N) % N];
      if (j < 0) { const r = Q[Math.min(k, -j)]; return [2 * Q[0][0] - r[0], 2 * Q[0][1] - r[1]]; }
      if (j > k) { const r = Q[Math.max(0, 2 * k - j)]; return [2 * Q[k][0] - r[0], 2 * Q[k][1] - r[1]]; }
      return Q[j];
    };
    return Q.map((q, i) => {
      if (!boucle && (i === 0 || i === k)) return q;
      let x = 0, y = 0;
      for (let j = -K; j <= K; j++) { const r = at(i + j); x += wt[j + K] * r[0]; y += wt[j + K] * r[1]; }
      return [x / somme, y / somme];
    });
  }
  const ANGLE_VIF = 60 * Math.PI / 180; // un tournant plus marqué, sur 2,5 fois la portée du lissage : un angle voulu
  function lisserMain(points, { force = 50, fermer: fermerForme = true, ecran = 0.3 } = {}) {
    const pts = [];
    for (const p of Array.isArray(points) ? points : []) {
      if (!Array.isArray(p) || !Number.isFinite(Number(p[0])) || !Number.isFinite(Number(p[1]))) continue;
      const q = [Number(p[0]), Number(p[1])];
      if (!pts.length || dist(q, pts[pts.length - 1]) > 1e-3) pts.push(q);
    }
    if (!pts.length) return null;
    if (pts.length === 1) return { points: [pts[0], [...pts[0]]], ferme: false, pose: true };
    const px = borner(nombre(ecran, 0.3), 0.005, 5), sigma = borner(nombre(force, 50), 0, 100) / 50 * 3 * px;
    const bout = dist(pts[0], pts[pts.length - 1]), ferme = fermerForme !== false && pts.length > 3 && bout <= 8 * px && longueur(pts) >= 48 * px;
    if (ferme) pts.push([...pts[0]]);
    let net = pts;
    if (sigma > 0.005) {
      const h = Math.max(0.02, sigma / 4), Q = reechantillonner(pts, h);
      if (ferme && Q.length > 2 && dist(Q[0], Q[Q.length - 1]) < h * 0.75) Q.pop();
      const N = Q.length, m = Math.max(2, Math.round(2.5 * sigma / h)), theta = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        if (!ferme && (i < m || i + m >= N)) continue;
        const a = Q[(i - m + N) % N], b = Q[i], c = Q[(i + m) % N], u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]];
        theta[i] = Math.abs(Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]));
      }
      // la pointe d'un angle trouvé : dans sa fenêtre [a, c], le point le plus loin de a et de c ensemble (la somme de
      // ses distances croît tout le long de chaque branche jusqu'au coin, quel que soit l'angle, même en épingle, où le
      // tournant reste au plus haut sur toute la fenêtre)
      const pointe = (i) => {
        const a = Q[(i - m + N) % N], c = Q[(i + m) % N];
        let meilleur = i, loin = -1;
        for (let j = -m; j <= m; j++) {
          const q = ferme ? (i + j + N) % N : i + j;
          if (q <= 0 || q >= N - 1) continue;
          const d = dist(Q[q], a) + dist(Q[q], c);
          if (d > loin) { loin = d; meilleur = q; }
        }
        return meilleur;
      };
      let coins = [];
      for (let i = 0; i < N; i++) {
        if (theta[i] < ANGLE_VIF) continue;
        let haut = true;
        for (let j = -m; j <= m && haut; j++) { const q = ferme ? (i + j + N) % N : i + j; if (j && q >= 0 && q < N && (theta[q] > theta[i] || (theta[q] === theta[i] && j < 0))) haut = false; }
        if (haut) coins.push(pointe(i));
      }
      coins = [...new Set(coins)].sort((u, v) => u - v);
      const ss = sigma / h;
      if (ferme && !coins.length) { net = gauss(Q, ss, true); net.push([...net[0]]); }
      else { // de coin en coin (et des bouts), chaque morceau lissé à part, ses deux bouts tenus
        const bornes = ferme ? coins : [0, ...coins.filter((i) => i > 0 && i < N - 1), N - 1];
        net = [];
        for (let k = 0; k < bornes.length - (ferme ? 0 : 1); k++) {
          const i = bornes[k], j = bornes[(k + 1) % bornes.length], piece = [Q[i]];
          for (let q = (i + 1) % N; ; q = (q + 1) % N) { piece.push(Q[q]); if (q === j) break; }
          const lisse = gauss(piece, ss, false);
          net.push(...(net.length ? lisse.slice(1) : lisse));
        }
      }
    }
    const sortie = G.simplifier(net, Math.min(0.05, Math.max(0.01, sigma / 15)));
    return { points: sortie.map(([x, y]) => [arrondi(x), arrondi(y)]), ferme };
  }

  /* ---------- Objets du projet ---------- */
  function versObjet([x, y], o) {
    const m = G.matriceObjet(o), det = m[0] * m[3] - m[1] * m[2], dx = x - m[4], dy = y - m[5];
    return [(m[3] * dx - m[2] * dy) / det, (-m[1] * dx + m[0] * dy) / det];
  }
  const versCadre = (polygones, o) => { const m = G.matriceObjet(o); return (polygones || []).map((p) => p.map((q) => G.appliquer(m, q))); };
  // retourner à l'écran : H·Rot(θ) = Rot(−θ)·H, le miroir de l'objet basculé et son angle changé de signe
  const retourner = (o, sens) => ({ miroir: { ...(o.miroir || {}), [sens]: !(o.miroir || {})[sens] }, angle: ((-(Number(o.angle) || 0) % 360) + 360) % 360 });
  function objet(type, geometrie, valeurs = {}) {
    if (!['remplissage', 'gomme', 'main'].includes(type)) throw new Error(`type d’objet inconnu : ${type}`);
    const listes = type === 'main' ? (geometrie || []).map((t) => t.points) : geometrie || [], b = G.boite(listes.map((points) => ({ points })));
    const cx = b ? arrondi((b.x0 + b.x1) / 2) : 0, cy = b ? arrondi((b.y0 + b.y1) / 2) : 0, dep = (p) => [arrondi(p[0] - cx), arrondi(p[1] - cy)];
    const o = { type, x: cx, y: cy, echelle: 1, angle: 0 };
    if (type === 'main') return { ...o, traits: (geometrie || []).map((t) => ({ points: t.points.map(dep), ...(t.ferme && { ferme: true }), ...(t.pose && { pose: true }) })) };
    o.polygones = listes.map((p) => p.map(dep));
    if (type === 'remplissage') for (const r of OBJETS.remplissage.reglages) o[r.id] = valeurs[r.id] ?? r.defaut;
    return o;
  }
  // la boîte symétrique autour de (0 ; 0) : l'objet est centré à sa création
  function cote(listes) {
    let l = 0, h = 0;
    for (const p of listes) for (const [x, y] of p) { l = Math.max(l, Math.abs(x)); h = Math.max(h, Math.abs(y)); }
    return { l: 2 * l, h: 2 * h };
  }
  function forme(o, { largeur = 0.4 } = {}) {
    if (o.type === 'main') {
      const traits = (o.traits || []).filter((t) => t && Array.isArray(t.points) && t.points.length).map((t) => ({ points: t.points, ferme: !!t.ferme, ...(t.pose && { pose: true }) }));
      return { traits, ...cote(traits.map((t) => t.points)) };
    }
    const polys = (o.polygones || []).filter(anneauFerme).map(fermer);
    if (o.type === 'gomme') return { traits: polys.map((points) => ({ points, ferme: true })), ...cote(polys), gomme: true };
    return { traits: remplir(polys, { remplissage: o.remplissage, ecart: o.ecart, angleHachures: o.angleHachures, tour: o.tour, largeur, echelle: o.echelle }), ...cote(polys) };
  }
  const pointOk = (p) => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);
  function valide(o) {
    if (!o || (o.miroir != null && typeof o.miroir !== 'object')) return false;
    if (o.type === 'remplissage' || o.type === 'gomme') return Array.isArray(o.polygones) && o.polygones.length <= G.LIMITES.traits && o.polygones.every((p) => Array.isArray(p) && p.length >= 3 && p.every(pointOk));
    if (o.type === 'main') return Array.isArray(o.traits) && o.traits.length <= G.LIMITES.traits && o.traits.every((t) => t && Array.isArray(t.points) && t.points.length >= 1 && t.points.every(pointOk));
    return false;
  }

  /* ---------- Ce qu'il faut dire ---------- */
  const fr = (v) => String(v).replace('.', ',');
  function message(r) {
    if (!r || !r.raison) return null;
    if (r.raison === 'trait') return ['Ce point est sur un trait : cliquez dans la zone à remplir.', 'This point is on a line: click inside the area to fill.'];
    if (r.raison === 'hors') return ['Ce point est hors de la zone que le stylo atteint.', 'This point is outside the area the pen can reach.'];
    if (r.raison === 'trop') return ['Cette zone est trop découpée pour être remplie : elle a des milliers de petits morceaux.', 'This area is too broken up to be filled: it has thousands of small pieces.'];
    const l = r.fuite ? Math.max(0.1, Math.round(r.fuite.largeur * 10) / 10) : 0;
    if (r.fermeA != null) return [`Cette zone n’est pas fermée : elle s’échappe par une ouverture de ${fr(l)} mm, montrée en rouge. Fermez le trait, ou réglez « Fermer les petits trous » à ${fr(r.fermeA)} mm.`,
      `This area is not closed: it leaks through a ${l} mm gap, shown in red. Close the line, or set “Close small gaps” to ${r.fermeA} mm.`];
    // une ouverture de plus de 30 mm n'est plus un trou dans un trait : la zone n'a pas de trait autour
    if (l <= 30) return [`Cette zone n’est pas fermée : elle s’échappe par une ouverture de ${fr(Math.round(l))} mm, montrée en rouge. Fermez le trait pour la remplir.`,
      `This area is not closed: it leaks through a ${Math.round(l)} mm gap, shown in red. Close the line to fill it.`];
    return ['Cette zone n’est pas fermée par un trait : elle va jusqu’au bord de la zone de tracé.', 'This area is not closed by a line: it reaches the edge of the drawing area.'];
  }

  globalThis.StyloOutils = { OUTILS, OBJETS, RECOUVREMENT, TOLERANCE_MAX, traitsVus, region, regionImage, peindre, remplir, gommer, gommerSous, lisserMain,
    objet, forme, valide, versObjet, versCadre, retourner, message };
})();
