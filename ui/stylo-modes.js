/* Module StyloModes de l’onglet Stylo : toutes les façons de tracer une image, et le remplissage des formes fermées.
   Chantier B, plan « PLAN_2026-12-11_printforge_atelier.md » §6 (B1 à B3). Sans DOM : page et fil de calcul
   (stylo-calcul.js) ; se sert de StyloGeo (stylo-geo.js, chargé avant) et, à l’appel, de StyloCouleurs.gris.

   API
   - MODES : les modes, dans l’ordre où les montrer : [{ id, nom: [fr, en], aide: [fr, en], pour, echelle, reglages }].
       id : trait, contours, hachures (ceux de la 0.1.16 : mêmes traits), contourHachures, concentrique, croisees, ondulees,
       spirale, continu, pointillisme, niveaux. « auto » n’en est pas un : StyloGeo.formePhoto le résout (StyloGeo.modeAuto :
       trait, contours, ou croisees pour une photo).
       pour : les images qui lui vont : 'image' (dessin au trait), 'aplat' (formes pleines), 'photo' (des tons).
       echelle : quand refaire le tracé si l’objet change de taille : 'exacte' (un écart ou une taille en mm sur la
       feuille : à chaque échelle), 'palier' (la précision : quand StyloGeo.plafondEchelle(echelle) change), null (jamais).
       reglages : leur schéma (plan §4 : id, nom, type, unite, min, max, pas, defaut, niveau, aide, bornes, choix, si) ;
       leurs valeurs sont rangées sur l’objet sous leur id. Le même id veut dire la même chose dans tous les modes.
   - REMPLIR : le schéma du remplissage d’une forme (SVG, forme, icône) : remplissage, ecart, angle. Dans « si »,
     « vaut » est une valeur ou une liste de valeurs (montré si le réglage vaut l’une d’elles).
   - tracer(mode, img, valeurs, { mmParPx, echelle }) → [{ points: [[x, y], …], ferme, pose? }] : les traits du mode en
     pixels de l’image (x vers la droite, y vers le bas, pixels à leur centre en +0,5). img : { w, h, gris } ou
     { w, h, rgba } ; valeurs : celles du schéma, sous leur id (manquantes : d’origine ; hors bornes : ramenées dedans), et
     precision (mm, celle du tracé) ; mmParPx : mm par pixel à l’échelle 1 (d’office StyloGeo.PHOTO_COTE pour le grand
     côté) ; echelle : celle de l’objet (les écarts et tailles valent sur la feuille). pose : un point du pointillisme de
     taille 0 (deux fois le même point : le stylo se pose ; StyloGeo.composer en fait la plus petite marque que le fichier
     garde). Lève StyloGeo.Limite au-delà de StyloGeo.LIMITES (traits, points) ; un mode inconnu : Error.
     La porte d’entrée d’une image reste StyloGeo.formePhoto (mm, centrée, « auto », plusieurs couleurs) : préférer elle.
   - Image à plusieurs couches (StyloGeo.formePhoto) : un seul format d’entrée, celui de Stylo3D.image,
     { w, h, couches: [{ couleur: 'RRGGBB' | null, gris }] } (mêmes w et h ; null : pas de couleur, le stylo de l’objet),
     ou les modes « couleurs » (StyloCouleurs.separer) et « cmjn » (StyloCouleurs.cmjn) qui les trouvent dans une image
     { w, h, rgba }. Chaque couche est tracée à part, ses traits marqués de sa couleur ; réglages propres d’une couche :
     reglages.couches[couleur] (null : 'null'), { mode, …, ignorer } ; fusion : reglages.fusion = { couleur: couleur cible }.
     La forme rendue a en plus couleurs (tracées) et couches ([{ couleur, part, mode }]).
   - Taille : formePhoto met toujours StyloGeo.PHOTO_COTE mm au grand côté à l’échelle 1 (img.mmParPx n’y change rien) ; une
     taille réelle passe par l’échelle de l’objet, max(w, h) × mmParPx ÷ PHOTO_COTE (voir Stylo3D). tracer, appelé seul,
     prend mmParPx tel quel.
   - remplir(forme, { remplissage: 'aucun' | 'hachures' | 'croisees' | 'concentrique', ecart (mm), angle (degrés, sens
     des aiguilles d’une montre depuis l’horizontale, comme les hachures d’une image) }) → la forme (§4 : mm, y vers le
     haut) avec, après ses traits, ceux qui remplissent ses traits fermés (règle pair-impair, couleur par couleur : un
     trait de remplissage porte la couleur de sa forme). Lève StyloGeo.Limite au-delà de StyloGeo.LIMITES.traits.
   Durées (tests/modes.mjs) : moins de 2 s pour une image de 1 000 px, chaque mode. Tout est déterministe : la même image et
   les mêmes réglages donnent les mêmes traits. */
(() => {
  'use strict';
  const G = globalThis.StyloGeo;
  const borner = (v, a, b) => Math.min(b, Math.max(a, v));
  const longueur = (pts) => { let l = 0; for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return l; };
  function verifier(traits) {
    if (traits.length > G.LIMITES.traits) throw new G.Limite('traits');
    let n = 0;
    for (const t of traits) n += t.points.length;
    if (n > G.LIMITES.points) throw new G.Limite('points');
    return traits;
  }

  /* ---------- Les réglages (schéma du plan §4) ---------- */
  const R = {
    seuil: { id: 'seuil', nom: ['Garder', 'Keep'], type: 'curseur', min: 1, max: 254, pas: 1, defaut: 128, niveau: 'simple', bornes: [['moins', 'less'], ['plus', 'more']],
      aide: ['Ce qui est plus clair est du papier : rien n’y est tracé. Trouvé tout seul à l’ouverture de l’image.', 'Anything lighter is paper: nothing is drawn there. Found automatically when the image is opened.'] },
    lissage: { id: 'lissage', nom: ['Lissage', 'Smoothing'], type: 'curseur', min: 0, max: 100, pas: 5, defaut: 50, niveau: 'avance', bornes: [['fidèle', 'faithful'], ['doux', 'smooth']],
      aide: ['Adoucit les courbes. 0 : aucun lissage.', 'Softens the curves. 0: no smoothing.'] },
    barbes: { id: 'barbes', nom: ['Retirer les barbes', 'Remove the small barbs'], type: 'case', defaut: true, niveau: 'avance',
      aide: ['Enlève les petites pointes qui dépassent des traits.', 'Removes the small spikes sticking out of the lines.'] },
    ecart: { id: 'ecart', nom: ['Écart des lignes', 'Line gap'], type: 'nombre', unite: 'mm', min: 0.3, max: 10, pas: 0.1, defaut: 1, niveau: 'simple',
      aide: ['Distance entre deux lignes, sur la feuille. La largeur de la pointe : tout est rempli.', 'Distance between two lines, on the sheet. The tip width: everything is filled.'] },
    angleHachures: { id: 'angleHachures', nom: ['Angle des lignes', 'Line angle'], type: 'angle', unite: '°', min: -180, max: 180, pas: 5, defaut: 45, niveau: 'simple',
      aide: ['0° : lignes à l’horizontale.', '0°: horizontal lines.'] },
    ton: { id: 'ton', nom: ['Ton', 'Tone'], type: 'curseur', min: -100, max: 100, pas: 5, defaut: 0, niveau: 'simple', bornes: [['plus clair', 'lighter'], ['plus foncé', 'darker']],
      aide: ['Rend le dessin plus clair ou plus foncé. Le blanc de l’image reste blanc.', 'Makes the drawing lighter or darker. The white of the image stays white.'] },
    ecartTons: { id: 'ecartTons', nom: ['Écart des lignes', 'Line gap'], type: 'nombre', unite: 'mm', min: 0.5, max: 5, pas: 0.1, defaut: 1.2, niveau: 'simple',
      aide: ['Distance entre deux lignes d’une même direction. Environ 2 à 3 fois la pointe.', 'Distance between two lines of the same direction. About 2 to 3 times the tip width.'] },
    ecartVagues: { id: 'ecartVagues', nom: ['Écart des lignes', 'Line gap'], type: 'nombre', unite: 'mm', min: 0.5, max: 5, pas: 0.1, defaut: 1.5, niveau: 'simple',
      aide: ['Distance entre deux lignes, ou entre deux tours de la spirale. Environ 3 fois la pointe.', 'Distance between two lines, or between two turns of the spiral. About 3 times the tip width.'] },
    directions: { id: 'directions', nom: ['Directions', 'Directions'], type: 'nombre', min: 1, max: 4, pas: 1, defaut: 4, niveau: 'avance',
      aide: ['Le nombre de sens des lignes, là où c’est le plus sombre. Une ou deux : les lignes se serrent aussi avec le sombre.', 'How many line directions, where it is darkest. One or two: the lines also get closer with the dark.'] },
    amplitude: { id: 'amplitude', nom: ['Hauteur des vagues', 'Wave height'], type: 'curseur', unite: '%', min: 0, max: 100, pas: 5, defaut: 90, niveau: 'simple', bornes: [['plates', 'flat'], ['hautes', 'high']],
      aide: ['À 100 %, les vagues touchent les lignes voisines, là où c’est noir.', 'At 100%, the waves touch the next lines, where it is black.'] },
    onde: { id: 'onde', nom: ['Longueur des vagues', 'Wave length'], type: 'nombre', unite: 'mm', min: 0.5, max: 10, pas: 0.1, defaut: 1.2, niveau: 'avance',
      aide: ['La distance d’une vague à la suivante.', 'The distance from one wave to the next.'] },
    points: { id: 'points', nom: ['Nombre de points', 'Number of points'], type: 'nombre', min: 500, max: 20000, pas: 500, defaut: 5000, niveau: 'simple',
      aide: ['Plus de points : plus de détails, et plus long à tracer.', 'More points: more detail, and longer to draw.'] },
    taille: { id: 'taille', nom: ['Taille des points', 'Dot size'], type: 'nombre', unite: 'mm', min: 0, max: 3, pas: 0.1, defaut: 0, niveau: 'simple',
      aide: ['0 : le stylo se pose, sans dessiner de rond. Une pose par point : long à tracer.', '0: the pen only touches down, without drawing a circle. One touch per dot: slow to draw.'] },
    niveaux: { id: 'niveaux', nom: ['Nombre de niveaux', 'Number of levels'], type: 'nombre', min: 2, max: 12, pas: 1, defaut: 5, niveau: 'simple',
      aide: ['Une courbe par niveau de gris, comme les courbes d’une carte.', 'One line per grey level, like the lines of a map.'] },
  };
  const M = (id, nom, aide, pour, echelle, reglages) => ({ id, nom, aide, pour, echelle, reglages });
  const MODES = [
    M('trait', ['Trait', 'Line'], ['Suit le milieu de chaque trait du dessin : le stylo passe une seule fois.', 'Follows the middle of each line of the drawing: the pen passes only once.'],
      ['image'], 'palier', [R.seuil, R.lissage, R.barbes]),
    M('contours', ['Contours', 'Outlines'], ['Fait le tour des formes sombres.', 'Goes around the dark shapes.'], ['image', 'aplat'], 'palier', [R.seuil, R.lissage]),
    M('hachures', ['Hachures', 'Hatching'], ['Remplit les formes sombres de lignes parallèles.', 'Fills the dark shapes with parallel lines.'], ['aplat'], 'exacte',
      [R.seuil, R.ecart, R.angleHachures]),
    M('contourHachures', ['Contour et hachures', 'Outline and hatching'], ['Le tour des formes sombres, puis des lignes parallèles dedans.', 'The outline of the dark shapes, then parallel lines inside.'],
      ['aplat'], 'exacte', [R.seuil, R.ecart, R.angleHachures, R.lissage]),
    M('concentrique', ['Remplissage concentrique', 'Concentric fill'], ['Remplit les formes sombres de tours, de plus en plus petits.', 'Fills the dark shapes with smaller and smaller outlines.'],
      ['aplat'], 'exacte', [R.seuil, R.ecart, R.lissage]),
    M('croisees', ['Hachures croisées', 'Cross-hatching'], ['Pour une photo : des lignes plus serrées là où c’est sombre, qui se croisent dans le plus sombre.', 'For a photo: lines closer together where it is dark, crossing in the darkest areas.'],
      ['photo'], 'exacte', [R.ton, R.ecartTons, R.directions, R.angleHachures]),
    M('ondulees', ['Lignes ondulées', 'Wavy lines'], ['Pour une photo : des lignes parallèles qui ondulent plus fort là où c’est sombre.', 'For a photo: parallel lines that wave more where it is dark.'],
      ['photo'], 'exacte', [R.ton, R.ecartVagues, R.amplitude, R.onde, R.angleHachures]),
    M('spirale', ['Spirale', 'Spiral'], ['Pour une photo : une seule spirale depuis le centre, qui ondule là où c’est sombre. Ronde : elle tient dans le plus grand cercle de l’image.', 'For a photo: one spiral from the centre, waving where it is dark. Round: it fits in the largest circle of the image.'],
      ['photo'], 'exacte', [R.ton, R.ecartVagues, R.amplitude, R.onde]),
    M('continu', ['Trait continu', 'Single line'], ['Pour une photo : des points plus serrés là où c’est sombre, reliés par un seul trait. Le stylo ne se lève pas.', 'For a photo: points closer where it is dark, joined by one single line. The pen never lifts.'],
      ['photo'], null, [R.ton, R.points]),
    M('pointillisme', ['Pointillisme', 'Stippling'], ['Pour une photo : des points, plus serrés là où c’est sombre.', 'For a photo: dots, closer together where it is dark.'],
      ['photo'], 'exacte', [R.ton, R.points, R.taille]),
    M('niveaux', ['Courbes de niveau', 'Contour lines'], ['Le tour des zones de même ton, comme les courbes d’une carte.', 'The outline of areas of the same tone, like the lines of a map.'],
      ['photo', 'image'], 'palier', [R.ton, R.niveaux, R.lissage]),
  ];
  const REMPLIR = [
    { id: 'remplissage', nom: ['Remplissage', 'Fill'], type: 'choix', defaut: 'aucun', niveau: 'simple', aide: ['Remplit les formes fermées du dessin.', 'Fills the closed shapes of the drawing.'],
      choix: [{ id: 'aucun', nom: ['Aucun', 'None'] }, { id: 'hachures', nom: ['Hachures', 'Hatching'] }, { id: 'croisees', nom: ['Hachures croisées', 'Cross-hatching'] }, { id: 'concentrique', nom: ['Concentrique', 'Concentric'] }] },
    { ...R.ecart, si: { reglage: 'remplissage', vaut: ['hachures', 'croisees', 'concentrique'] } },
    { ...R.angleHachures, id: 'angle', si: { reglage: 'remplissage', vaut: ['hachures', 'croisees'] } },
  ];

  // Les valeurs d'un mode : celles données, ramenées dans leurs bornes ; sinon d'origine
  function lire(reglages, valeurs) {
    const v = {};
    for (const r of reglages) {
      const x = valeurs[r.id], n = Number(x);
      if (r.type === 'case') v[r.id] = x == null ? r.defaut : x !== false && x !== 'false' && x !== 0;
      else if (r.type === 'choix') v[r.id] = r.choix.some((c) => String(c.id) === String(x)) ? x : r.defaut;
      else v[r.id] = x == null || x === '' || !Number.isFinite(n) ? r.defaut : borner(n, r.min ?? -Infinity, r.max ?? Infinity);
    }
    return v;
  }

  /* ---------- Les tons d'une photo ---------- */
  // Le sombre de chaque pixel, de 0 (papier) à 1 (noir) : niveaux étirés (le 1 % le plus sombre devient noir, le 1 % le
  // plus clair blanc ; pas pour une image d'encre, img.encre : une couche CMJN dit la quantité d'encre elle-même), « ton »
  // (−100 → 100 : courbe des gris, plus clair ou plus foncé), adouci (deux flous de rayon r px)
  function tons(img, ton, r) {
    const { w, h, gris } = img, n = w * h, histo = new Float64Array(256);
    for (let i = 0; i < n; i++) histo[gris[i]]++;
    let bas = 0, haut = 255;
    for (let c = histo[0]; bas < 255 && c <= 0.01 * n; c += histo[++bas]);
    for (let c = histo[255]; haut > 0 && c <= 0.01 * n; c += histo[--haut]);
    if (haut - bas < 16 || img.encre) [bas, haut] = [0, 255]; // presque unie, ou de l'encre : rien à étirer
    const gamma = 2 ** (-ton / 50), table = new Float32Array(256);
    for (let v = 0; v < 256; v++) table[v] = borner((haut - v) / (haut - bas), 0, 1) ** gamma;
    let t = new Float32Array(n);
    for (let i = 0; i < n; i++) t[i] = table[gris[i]];
    if (r >= 1) t = flou(flou(t, w, h, r), w, h, r);
    return t;
  }
  // flou en boîte de rayon r, ligne puis colonne (les bords prolongés)
  function flou(t, w, h, r) {
    const a = new Float32Array(w * h), b = new Float32Array(w * h), k = 2 * r + 1;
    for (let y = 0; y < h; y++) {
      const o = y * w;
      let s = 0;
      for (let x = -r; x <= r; x++) s += t[o + borner(x, 0, w - 1)];
      for (let x = 0; x < w; x++) { a[o + x] = s / k; s += t[o + Math.min(w - 1, x + r + 1)] - t[o + Math.max(0, x - r)]; }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let y = -r; y <= r; y++) s += a[borner(y, 0, h - 1) * w + x];
      for (let y = 0; y < h; y++) { b[y * w + x] = s / k; s += a[Math.min(h - 1, y + r + 1) * w + x] - a[Math.max(0, y - r) * w + x]; }
    }
    return b;
  }
  // le sombre en (x ; y), entre les pixels (bilinéaire) ; 0 hors de l'image
  function sombre(t, w, h, x, y) {
    if (x < 0 || y < 0 || x > w || y > h) return 0;
    const fx = borner(x - 0.5, 0, w - 1), fy = borner(y - 0.5, 0, h - 1), x0 = Math.floor(fx), y0 = Math.floor(fy);
    const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), ax = fx - x0, ay = fy - y0;
    return (t[y0 * w + x0] * (1 - ax) + t[y0 * w + x1] * ax) * (1 - ay) + (t[y1 * w + x0] * (1 - ax) + t[y1 * w + x1] * ax) * ay;
  }
  const PAPIER = 0.03; // moins sombre que cela : le papier, où le stylo ne passe pas

  /* ---------- Lignes parallèles ---------- */
  // Les lignes d'écart s (px) et d'angle « angle » (degrés, y vers le bas) qui couvrent l'image, coupées à son cadre :
  // [{ j (rang de la ligne, 0 passe par le centre), o (début), d (direction), l (longueur) }]
  function lignes(w, h, s, angle) {
    const a = angle * Math.PI / 180, d = [Math.cos(a), Math.sin(a)], n = [-d[1], d[0]], R2 = Math.hypot(w, h) / 2, sortie = [];
    for (let j = -Math.ceil(R2 / s); j <= R2 / s; j++) {
      const p = [w / 2 + n[0] * j * s, h / 2 + n[1] * j * s];
      let u0 = -Infinity, u1 = Infinity;
      for (const [pi, di, max] of [[p[0], d[0], w], [p[1], d[1], h]]) {
        if (Math.abs(di) < 1e-12) { if (pi < 0 || pi > max) u1 = -Infinity; continue; }
        const ua = -pi / di, ub = (max - pi) / di;
        u0 = Math.max(u0, Math.min(ua, ub)); u1 = Math.min(u1, Math.max(ua, ub));
      }
      if (u1 - u0 > 1e-9) sortie.push({ j, o: [p[0] + d[0] * u0, p[1] + d[1] * u0], d, l: u1 - u0 });
    }
    return sortie;
  }
  // Les morceaux de la ligne L plus sombres que « seuil » ([u0, u1], bouts placés où le sombre croise le seuil) ; un
  // trou plus court que « pont » est comblé (le stylo ne se lève pas pour rien), un morceau plus court que « court » ôté
  function tirets(t, w, h, L, seuil, pas, pont, court) {
    const n = Math.max(1, Math.ceil(L.l / pas)), morceaux = [];
    let debut = null, ua = 0, va = 0;
    for (let i = 0; i <= n; i++) {
      const u = L.l * i / n, v = sombre(t, w, h, L.o[0] + L.d[0] * u, L.o[1] + L.d[1] * u), dedans = v > seuil;
      if (dedans && debut === null) debut = i ? ua + (u - ua) * (seuil - va) / (v - va) : 0;
      else if (!dedans && debut !== null) { morceaux.push([debut, ua + (u - ua) * (seuil - va) / (v - va)]); debut = null; }
      [ua, va] = [u, v];
    }
    if (debut !== null) morceaux.push([debut, L.l]);
    const r = [];
    for (const m of morceaux) { const der = r[r.length - 1]; if (der && m[0] - der[1] < pont) der[1] = m[1]; else r.push(m); }
    return r.filter((m) => m[1] - m[0] >= court);
  }
  // dans une direction, l'ordre où ses lignes apparaissent quand le sombre monte (m paliers) : 1 sur 4, 1 sur 2, toutes
  const RANG = { 1: [0], 2: [0, 1], 4: [0, 2, 1, 3] };
  const DECALAGES = [0, 90, 45, 135]; // les directions, depuis l'angle choisi : la croix d'abord, puis les diagonales

  /* Hachures croisées : la direction k (sur n) s'ajoute là où le sombre passe (k + ½) / n, des lignes entières, nettes.
     Avec une ou deux directions (le CMJN en a une par encre), il faut plus de tons : chaque direction a m paliers (4, 2),
     sa ligne j tracée là où le sombre passe (k + (rang(j) + ½) / m) / n ; les lignes se serrent avec le sombre. Un tiret
     d'une direction ajoutée fait au moins un écart : un détail fin (un sourcil) ne se couvre pas de petites croix. */
  function croisees(t, w, h, s, angle, directions, mm) {
    const pas = Math.max(0.5, 0.2 / mm), traits = [], m = directions === 1 ? 4 : directions === 2 ? 2 : 1;
    for (let k = 0; k < directions; k++) for (const L of lignes(w, h, s, angle + DECALAGES[k])) {
      const seuil = (k + (RANG[m][((L.j % m) + m) % m] + 0.5) / m) / directions;
      for (const [u0, u1] of tirets(t, w, h, L, seuil, pas, 0.35 * s, (k ? 1 : 0.5) * s))
        traits.push({ points: [[L.o[0] + L.d[0] * u0, L.o[1] + L.d[1] * u0], [L.o[0] + L.d[0] * u1, L.o[1] + L.d[1] * u1]], ferme: false });
      if (traits.length > G.LIMITES.traits) throw new G.Limite('traits');
    }
    return traits;
  }

  /* ---------- Vagues : lignes ondulées et spirale ---------- */
  // Une ligne qui ondule : base, 5 nombres par échantillon (x, y, normale x, normale y, abscisse u en px) ; la vague
  // (longueur onde, phase tenue par u) monte de 0 à A avec le sombre. Le stylo se lève où le papier dure plus d'une
  // vague ; un blanc plus court est tracé à plat. Les traits, simplifiés à tol px, vont dans « sortie ».
  function onduler(t, w, h, base, A, onde, tol, sortie) {
    let cour = [], attente = [], uDernier = 0;
    const finir = () => { if (cour.length > 1) { const net = G.simplifier(cour, tol); if (longueur(net) >= onde) sortie.push({ points: net, ferme: false }); } cour = []; };
    for (let i = 0; i < base.length; i += 5) {
      const x = base[i], y = base[i + 1], u = base[i + 4], v = sombre(t, w, h, x, y), e = A * v * Math.sin(2 * Math.PI * u / onde);
      const p = [borner(x + base[i + 2] * e, 0, w), borner(y + base[i + 3] * e, 0, h)]; // la vague reste dans le cadre
      if (v < PAPIER) { if (cour.length) attente.push(p); continue; }
      if (attente.length && u - uDernier > onde) finir(); else for (const q of attente) cour.push(q);
      attente = [];
      cour.push(p);
      uDernier = u;
    }
    finir();
    if (sortie.length > G.LIMITES.traits) throw new G.Limite('traits');
  }
  function ondulees(t, w, h, s, angle, A, onde, tol) {
    const pas = onde / 10, traits = [];
    for (const L of lignes(w, h, s, angle)) {
      const n = Math.ceil(L.l / pas), base = new Float64Array(5 * (n + 1)), u0 = L.o[0] * L.d[0] + L.o[1] * L.d[1];
      for (let i = 0; i <= n; i++) {
        const u = L.l * i / n;
        base[5 * i] = L.o[0] + L.d[0] * u; base[5 * i + 1] = L.o[1] + L.d[1] * u; base[5 * i + 2] = -L.d[1]; base[5 * i + 3] = L.d[0]; base[5 * i + 4] = u0 + u;
      }
      onduler(t, w, h, base, A, onde, tol, traits);
    }
    return traits;
  }
  // La spirale d'Archimède depuis le centre (s px entre deux tours), parcourue à pas réguliers, dans le plus grand cercle
  // de l'image : un seul trait (des coins, elle ne ferait que des arcs coupés)
  function spirale(t, w, h, s, A, onde, tol) {
    const b = s / (2 * Math.PI), R2 = Math.min(w, h) / 2 - A, pas = onde / 10, base = [], traits = [];
    for (let th = 0, u = 0; b * th <= R2; u += pas) {
      const r = b * th, c = Math.cos(th), si = Math.sin(th);
      base.push(w / 2 + r * c, h / 2 + r * si, c, si, u);
      th += pas / Math.hypot(r, b);
    }
    onduler(t, w, h, base, A, onde, tol, traits);
    return traits;
  }

  /* ---------- Des points répartis selon le sombre ---------- */
  const hasard = (graine) => () => { // mulberry32 : le même tirage à chaque fois
    graine = (graine + 0x6D2B79F5) | 0;
    let x = Math.imul(graine ^ (graine >>> 15), 1 | graine);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  /* n points, plus serrés là où c'est sombre : tirés selon le sombre, puis relaxation de Lloyd pondérée (chaque point va
     au centre de gravité, pesé par le sombre, de sa cellule de Voronoï), sur une grille réduite à ~60 cases par point.
     Rend [[x, y], …] en px de l'image ; un point dont la cellule est toute blanche est ôté. */
  function semer(t, w, h, n, passes) {
    const f = Math.max(1, Math.sqrt(w * h / Math.max(40000, 60 * n))), W = Math.max(1, Math.round(w / f)), H = Math.max(1, Math.round(h / f));
    const fx = w / W, fy = h / H, D = new Float32Array(W * H), nb = new Float32Array(W * H);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = Math.min(H - 1, Math.floor(y / fy)) * W + Math.min(W - 1, Math.floor(x / fx)); D[c] += t[y * w + x]; nb[c]++; }
    const cumul = new Float64Array(W * H);
    let total = 0;
    for (let i = 0; i < D.length; i++) { D[i] = nb[i] ? D[i] / nb[i] : 0; total += D[i]; cumul[i] = total; }
    if (!(total > 0)) return [];
    const alea = hasard(20261211), xs = new Float64Array(n), ys = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      const u = alea() * total;
      let a = 0, b = cumul.length - 1;
      while (a < b) { const m = (a + b) >> 1; if (cumul[m] > u) b = m; else a = m + 1; }
      xs[j] = (a % W) + alea(); ys[j] = Math.floor(a / W) + alea();
    }
    const sx = new Float64Array(n), sy = new Float64Array(n), sw = new Float64Array(n);
    for (let p = 0; p < passes; p++) {
      const cellule = voronoi(xs, ys, n, W, H);
      sx.fill(0); sy.fill(0); sw.fill(0);
      for (let i = 0; i < D.length; i++) {
        const d = D[i], j = cellule[i];
        if (!d || j < 0) continue;
        const x = i % W;
        sx[j] += d * (x + 0.5); sy[j] += d * ((i - x) / W + 0.5); sw[j] += d;
      }
      for (let j = 0; j < n; j++) if (sw[j] > 0) { xs[j] = sx[j] / sw[j]; ys[j] = sy[j] / sw[j]; } else { xs[j] = borner(xs[j] + alea() - 0.5, 0, W - 1e-6); ys[j] = borner(ys[j] + alea() - 0.5, 0, H - 1e-6); }
    }
    const sortie = [];
    for (let j = 0; j < n; j++) if (sw[j] > 0) sortie.push([xs[j] * fx, ys[j] * fy]);
    return sortie;
  }
  /* La cellule de Voronoï de chaque case (distance euclidienne exacte) : la transformée en distance de Felzenszwalb et
     Huttenlocher, qui garde le point le plus proche. Deux points dans la même case : le dernier la prend. */
  function voronoi(xs, ys, n, W, H) {
    const GRAND = 1e20, graine = new Int32Array(W * H).fill(-1), g = new Float64Array(W * H), id = new Int32Array(W * H).fill(-1);
    for (let j = 0; j < n; j++) graine[borner(Math.floor(ys[j]), 0, H - 1) * W + borner(Math.floor(xs[j]), 0, W - 1)] = j;
    for (let x = 0; x < W; x++) { // colonnes : le point le plus proche dans la même colonne
      let der = -1;
      for (let y = 0; y < H; y++) { const i = y * W + x; if (graine[i] >= 0) der = y; g[i] = der < 0 ? GRAND : (y - der) ** 2; id[i] = der < 0 ? -1 : graine[der * W + x]; }
      der = -1;
      for (let y = H - 1; y >= 0; y--) { const i = y * W + x; if (graine[i] >= 0) der = y; if (der >= 0 && (der - y) ** 2 < g[i]) { g[i] = (der - y) ** 2; id[i] = graine[der * W + x]; } }
    }
    const cellule = new Int32Array(W * H).fill(-1), v = new Int32Array(W), z = new Float64Array(W + 1);
    for (let y = 0; y < H; y++) { // lignes : l'enveloppe basse des paraboles (x − q)² + g(q)
      const o = y * W;
      let k = -1;
      for (let q = 0; q < W; q++) {
        if (g[o + q] >= GRAND) continue;
        if (k < 0) { k = 0; v[0] = q; z[0] = -Infinity; z[1] = Infinity; continue; }
        let s = (g[o + q] + q * q - g[o + v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]);
        while (s <= z[k]) { k--; s = (g[o + q] + q * q - g[o + v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]); }
        k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
      }
      if (k < 0) continue;
      for (let q = 0, j = 0; q < W; q++) { while (z[j + 1] < q) j++; cellule[o + q] = id[o + v[j]]; }
    }
    return cellule;
  }

  /* ---------- Un seul trait par tous les points ---------- */
  // Les K plus proches voisins de chaque point (grille de cases, anneau par anneau), du plus proche au plus loin
  function plusProches(xs, ys, n, K) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) { x0 = Math.min(x0, xs[i]); x1 = Math.max(x1, xs[i]); y0 = Math.min(y0, ys[i]); y1 = Math.max(y1, ys[i]); }
    const c = Math.max(1e-6, Math.sqrt(((x1 - x0) * (y1 - y0) || 1) / n) * 1.5), GX = Math.floor((x1 - x0) / c) + 1, GY = Math.floor((y1 - y0) / c) + 1;
    const caseDe = new Int32Array(n), debut = new Int32Array(GX * GY + 1), rang = new Int32Array(n);
    for (let i = 0; i < n; i++) { caseDe[i] = Math.floor((ys[i] - y0) / c) * GX + Math.floor((xs[i] - x0) / c); debut[caseDe[i] + 1]++; }
    for (let k = 0; k < GX * GY; k++) debut[k + 1] += debut[k];
    const place = debut.slice(0, GX * GY);
    for (let i = 0; i < n; i++) rang[place[caseDe[i]]++] = i;
    const V = new Int32Array(n * K).fill(-1), D = new Float64Array(K);
    for (let i = 0; i < n; i++) {
      const cx = caseDe[i] % GX, cy = (caseDe[i] - cx) / GX;
      let m = 0;
      for (let r = 0; r <= GX + GY && !(m === K && D[K - 1] <= ((r - 1) * c) ** 2); r++)
        for (let y = cy - r; y <= cy + r; y++) {
          if (y < 0 || y >= GY) continue;
          const bord = y === cy - r || y === cy + r;
          for (let x = cx - r; x <= cx + r; x += bord || r === 0 ? 1 : 2 * r) {
            if (x < 0 || x >= GX) continue;
            for (let q = debut[y * GX + x]; q < debut[y * GX + x + 1]; q++) {
              const j = rang[q];
              if (j === i) continue;
              const d = (xs[i] - xs[j]) ** 2 + (ys[i] - ys[j]) ** 2;
              if (m === K && d >= D[K - 1]) continue;
              let p = m < K ? m++ : K - 1;
              while (p > 0 && D[p - 1] > d) { D[p] = D[p - 1]; V[i * K + p] = V[i * K + p - 1]; p--; }
              D[p] = d; V[i * K + p] = j;
            }
          }
        }
    }
    return V;
  }
  /* Un chemin court qui passe une fois par chaque point : le plus proche voisin (StyloGeo.trier), puis le 2-opt sur les
     8 plus proches voisins de chaque point (deux arêtes qui se croisent sont décroisées), puis ouvert à sa plus longue
     arête. Rend les points dans l'ordre. */
  function tournee(pts) {
    const n = pts.length;
    if (n < 5) return pts;
    const tour = Int32Array.from(G.trier(pts.map((p, i) => ({ points: [p, p], i })), pts[0]).map((x) => x.i));
    const xs = Float64Array.from(pts, (p) => p[0]), ys = Float64Array.from(pts, (p) => p[1]), K = 8, V = plusProches(xs, ys, n, K);
    const pos = new Int32Array(n);
    for (let i = 0; i < n; i++) pos[tour[i]] = i;
    const d = (a, b) => Math.hypot(xs[a] - xs[b], ys[a] - ys[b]);
    const suiv = (c) => tour[pos[c] === n - 1 ? 0 : pos[c] + 1], prec = (c) => tour[pos[c] === 0 ? n - 1 : pos[c] - 1];
    const inverser = (i, j) => { // les places i à j (en tournant) à rebours ; le côté le plus court
      let l = (j - i + n) % n + 1;
      if (2 * l > n) { [i, j] = [(j + 1) % n, (i - 1 + n) % n]; l = n - l; }
      for (let s = 0; s < l >> 1; s++) {
        const a = tour[i], b = tour[j];
        tour[i] = b; pos[b] = i; tour[j] = a; pos[a] = j;
        i = i === n - 1 ? 0 : i + 1; j = j === 0 ? n - 1 : j - 1;
      }
    };
    const file = new Int32Array(n), dedans = new Uint8Array(n).fill(1);
    let tete = 0, queue = 0, taille = n;
    for (let i = 0; i < n; i++) file[i] = tour[i];
    const pousser = (c) => { if (!dedans[c]) { dedans[c] = 1; file[queue] = c; queue = (queue + 1) % n; taille++; } };
    while (taille) {
      const a = file[tete];
      tete = (tete + 1) % n; taille--; dedans[a] = 0;
      cherche: for (const avant of [true, false]) {
        const b = avant ? suiv(a) : prec(a), dab = d(a, b);
        for (let q = 0; q < K; q++) {
          const c = V[a * K + q];
          if (c < 0) break;
          const dac = d(a, c);
          if (dac >= dab) break;
          const e = avant ? suiv(c) : prec(c);
          if (c === b || e === a) continue;
          if (dab + d(c, e) - dac - d(b, e) > 1e-9) {
            if (avant) inverser(pos[b], pos[c]); else inverser(pos[a], pos[e]);
            for (const x of [a, b, c, e]) pousser(x);
            break cherche;
          }
        }
      }
    }
    let coupe = 0, max = -1;
    for (let i = 0; i < n; i++) { const l = d(tour[i], tour[(i + 1) % n]); if (l > max) [max, coupe] = [l, i]; }
    return Array.from({ length: n }, (_, i) => pts[tour[(coupe + 1 + i) % n]]);
  }
  // Pointillisme : un rond de rayon r px par point (assez de côtés pour la précision tol px), ou une pose (r = 0)
  function pointillisme(t, w, h, n, r, tol) {
    const pts = semer(t, w, h, n, 12);
    if (!(r > 0)) return pts.map((p) => ({ points: [p, [p[0], p[1]]], ferme: false, pose: true }));
    const c = borner(Math.ceil(Math.PI / Math.acos(Math.max(-1, 1 - tol / r))), 6, 32);
    return pts.map(([x, y]) => ({ points: Array.from({ length: c + 1 }, (_, i) => [x + r * Math.cos(2 * Math.PI * (i % c) / c), y + r * Math.sin(2 * Math.PI * (i % c) / c)]), ferme: true }));
  }

  /* ---------- Courbes et remplissages ---------- */
  // Courbes de niveau : le tour des zones plus sombres que k / (n + 1), pour k de 1 à n. Le cadre de l'image n'est pas
  // une courbe : les segments qui le longent (à moins d'un pixel) sont ôtés ; les courbes de moins de « court » px aussi.
  function niveaux(t, w, h, n, force, tol, court) {
    const g = new Uint8Array(w * h), img = { w, h, gris: g }, traits = [];
    const long = (a, b) => (a[0] < 1 && b[0] < 1) || (a[1] < 1 && b[1] < 1) || (a[0] > w - 1 && b[0] > w - 1) || (a[1] > h - 1 && b[1] > h - 1);
    const garder = (pts, ferme) => {
      if (longueur(pts) < court) return;
      traits.push({ points: pts, ferme });
      if (traits.length > G.LIMITES.traits) throw new G.Limite('traits');
    };
    for (let i = 0; i < g.length; i++) g[i] = Math.round(255 * (1 - t[i]));
    for (let k = 1; k <= n; k++) for (const tr of G.contours(img, Math.round(255 * (1 - k / (n + 1))), force, tol)) {
      const p = tr.points, m = p.length - 1, i0 = p.findIndex((q, i) => i < m && long(q, p[i + 1]));
      if (i0 < 0) { garder(p, tr.ferme); continue; }
      let cour = [];
      for (let j = 1; j <= m; j++) { // depuis un segment du bord, pour ne pas couper une courbe en deux
        const a = p[(i0 + j) % m], b = p[(i0 + j + 1) % m];
        if (long(a, b)) { if (cour.length > 1) garder(cour, false); cour = []; } else { if (!cour.length) cour.push(a); cour.push(b); }
      }
      if (cour.length > 1) garder(cour, false);
    }
    return traits;
  }
  // Les tours d'un masque (1 = encre), décalés vers l'intérieur tous les s px depuis « premier » px du bord (0 : le bord
  // lui-même, une forme plus fine que l'écart garde son tour) : lignes de niveau de la distance au bord, exacte
  function anneaux(m, w, h, s, force, tol, premier = 0) {
    const D = G.distances(m, w, h), neg = new Float32Array(D.length), img = { w, h, gris: neg }, traits = [];
    let max = 0;
    for (let i = 0; i < D.length; i++) { neg[i] = -D[i]; if (D[i] > max) max = D[i]; }
    for (let L = 0.5 + premier; L < max; L += s) for (const tr of G.contours(img, 0.5 - L, force, tol)) {
      traits.push(tr);
      if (traits.length > G.LIMITES.traits) throw new G.Limite('traits');
    }
    return traits;
  }
  /* Hachures dans des polygones fermés (règle pair-impair) : les lignes v = (k + ½) s, d'angle « angle » (degrés ; y vers
     le haut si yHaut : sens des aiguilles d'une montre à l'écran dans les deux cas) ; rend des traits de deux points, une
     ligne sur deux à rebours (le stylo va et vient). */
  function hachurer(polys, s, angle, yHaut = false) {
    const a = angle * Math.PI / 180, d = [Math.cos(a), yHaut ? -Math.sin(a) : Math.sin(a)], n = [-d[1], d[0]], coupes = new Map();
    for (const pts of polys) {
      const m = pts.length, ferme = m > 1 && pts[0][0] === pts[m - 1][0] && pts[0][1] === pts[m - 1][1];
      for (let i = 0; i < (ferme ? m - 1 : m); i++) {
        const p = pts[i], q = pts[(i + 1) % m], vp = p[0] * n[0] + p[1] * n[1], vq = q[0] * n[0] + q[1] * n[1];
        if (vp === vq) continue;
        const up = p[0] * d[0] + p[1] * d[1], uq = q[0] * d[0] + q[1] * d[1], hi = Math.max(vp, vq);
        for (let k = Math.ceil(Math.min(vp, vq) / s - 0.5); (k + 0.5) * s < hi; k++) {
          if (!coupes.has(k)) coupes.set(k, []);
          coupes.get(k).push(up + (uq - up) * ((k + 0.5) * s - vp) / (vq - vp));
        }
      }
    }
    const traits = [];
    for (const k of [...coupes.keys()].sort((x, y) => x - y)) {
      const us = coupes.get(k).sort((x, y) => x - y), v = (k + 0.5) * s;
      for (let i = 0; i + 1 < us.length; i += 2) {
        if (us[i + 1] - us[i] < 1e-9) continue;
        const p = [us[i] * d[0] + v * n[0], us[i] * d[1] + v * n[1]], q = [us[i + 1] * d[0] + v * n[0], us[i + 1] * d[1] + v * n[1]];
        traits.push({ points: k & 1 ? [q, p] : [p, q], ferme: false });
      }
      if (traits.length > G.LIMITES.traits) throw new G.Limite('traits');
    }
    return traits;
  }
  // Contour et hachures : le tour des formes, puis des hachures qui s'arrêtent juste sur lui
  function contourHachures(g, seuil, s, angle, force, tol) {
    const tour = G.contours(g, seuil, force, tol);
    return [...tour, ...hachurer(tour.map((t) => t.points), s, angle)];
  }
  // Concentrique, en vecteurs : les polygones (pair-impair) posés sur une grille fine (s / 8, 1 500 000 cases au plus),
  // puis leurs tours décalés ; rendu dans le repère des polygones
  function concentriqueVecteurs(polys, s, precision) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const pts of polys) for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    let px = s / 8;
    if ((x1 - x0) * (y1 - y0) / (px * px) > 1.5e6) px = Math.sqrt((x1 - x0) * (y1 - y0) / 1.5e6);
    const W = Math.ceil((x1 - x0) / px) + 4, H = Math.ceil((y1 - y0) / px) + 4, m = new Uint8Array(W * H);
    for (const t of hachurer(polys.map((pts) => pts.map(([x, y]) => [(x - x0) / px + 2, (y - y0) / px + 2])), 1, 0)) {
      const [a, b] = t.points, y = Math.floor(a[1]);
      for (let x = Math.max(0, Math.ceil(Math.min(a[0], b[0]) - 0.5)); x <= Math.min(W - 1, Math.floor(Math.max(a[0], b[0]) - 0.5)); x++) m[y * W + x] = 1;
    }
    // le tour de la forme est déjà tracé : les anneaux commencent un écart plus loin
    return anneaux(m, W, H, s / px, 1, Math.max(0.2, precision / px), s / px).map((t) => ({ ...t, points: t.points.map(([x, y]) => [(x - 2) * px + x0, (y - 2) * px + y0]) }));
  }

  function remplir(forme, { remplissage = 'aucun', ecart = 1, angle = 45 } = {}) {
    if (!forme || !Array.isArray(forme.traits) || !['hachures', 'croisees', 'concentrique'].includes(remplissage)) return forme;
    const s = borner(Number(ecart) || 1, 0.3, 10), a = Number.isFinite(Number(angle)) ? Number(angle) : 45, groupes = new Map();
    for (const t of forme.traits) {
      const p = t.points;
      if (!p || p.length < 3 || !(t.ferme || Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 1e-6)) continue;
      const c = t.couleur ?? null;
      if (!groupes.has(c)) groupes.set(c, []);
      groupes.get(c).push(p);
    }
    const ajout = [];
    for (const [couleur, polys] of groupes) {
      const traits = remplissage === 'concentrique' ? concentriqueVecteurs(polys, s, G.REGLAGES_TRACE.precision)
        : [...hachurer(polys, s, a, true), ...(remplissage === 'croisees' ? hachurer(polys, s, a + 90, true) : [])];
      for (const t of traits) ajout.push(couleur == null ? t : { ...t, couleur });
      if (forme.traits.length + ajout.length > G.LIMITES.traits) throw new G.Limite('traits');
    }
    return { ...forme, traits: [...forme.traits, ...ajout] };
  }

  /* ---------- La porte des modes ---------- */
  function tracer(mode, img, valeurs = {}, { mmParPx, echelle = 1 } = {}) {
    const def = MODES.find((m) => m.id === mode);
    if (!def) throw new Error(`mode de tracé inconnu : ${mode}`);
    const g = img.rgba && !img.gris ? globalThis.StyloCouleurs.gris(img) : img, { w, h } = g;
    if (!(w > 0 && h > 0)) return [];
    const k = mmParPx > 0 ? mmParPx : G.PHOTO_COTE / Math.max(w, h), e = Number(echelle) > 0 ? Number(echelle) : 1, mm = k * e, palier = k * G.plafondEchelle(e);
    const v = lire(def.reglages, valeurs || {}), precision = borner(Number(valeurs && valeurs.precision) || G.REGLAGES_TRACE.precision, ...G.BORNES.precision);
    const s = (v.ecartTons ?? v.ecartVagues ?? v.ecart) / mm, adouci = (r) => Math.max(1, Math.round(r / 4));
    switch (mode) {
      case 'trait': return G.traitsAuMilieu(g, v.seuil, palier, { lissage: v.lissage, barbes: v.barbes, precision });
      case 'contours': return G.contours(g, v.seuil, v.lissage / 50, precision / palier);
      case 'hachures': return G.hachures(g, v.seuil, Math.max(0.5, v.ecart / e / k), v.angleHachures);
      case 'contourHachures': return verifier(contourHachures(g, v.seuil, s, v.angleHachures, v.lissage / 50, precision / mm));
      case 'concentrique': {
        const m = new Uint8Array(w * h);
        for (let i = 0; i < m.length; i++) m[i] = g.gris[i] < v.seuil ? 1 : 0;
        return verifier(anneaux(m, w, h, s, v.lissage / 50, Math.max(0.2, precision / mm)));
      }
      case 'croisees': return verifier(croisees(tons(g, v.ton, adouci(s)), w, h, s, v.angleHachures, v.directions, mm));
      case 'ondulees': return verifier(ondulees(tons(g, v.ton, adouci(Math.min(s, v.onde / mm))), w, h, s, v.angleHachures, v.amplitude / 100 * s / 2, v.onde / mm, precision / mm));
      case 'spirale': return verifier(spirale(tons(g, v.ton, adouci(Math.min(s, v.onde / mm))), w, h, s, v.amplitude / 100 * s / 2, v.onde / mm, precision / mm));
      case 'continu': { // l'encre d'un chemin croît comme la racine du nombre de points : points au carré du sombre
        const t = tons(g, v.ton, 0);
        for (let i = 0; i < t.length; i++) t[i] *= t[i];
        const pts = semer(t, w, h, v.points, 8);
        return pts.length > 1 ? verifier([{ points: tournee(pts), ferme: false }]) : [];
      }
      case 'pointillisme': return verifier(pointillisme(tons(g, v.ton, 0), w, h, v.points, v.taille / 2 / mm, precision / mm));
      default: return verifier(niveaux(tons(g, v.ton, adouci(Math.min(w, h) / 60)), w, h, v.niveaux, v.lissage / 50, precision / palier, 1 / palier)); // niveaux
    }
  }

  globalThis.StyloModes = { MODES, REMPLIR, tracer, remplir };
})();
