/* Module StyloFormes de l’onglet Stylo (chantier D, plan « PLAN_2026-12-11_printforge_atelier.md » §8) : formes
   paramétriques, dessinées en traits pour le stylo. Sans DOM (page et fil de calcul) ; demande StyloGeo (stylo-geo.js).

   API (unités : mm ; une « forme » est celle du plan §4 : { traits: [{ points: [[x, y], …], ferme }], l, h }, centrée
   sur (0 ; 0), y vers le haut ; un trait fermé finit sur son premier point et porte ferme: true, prêt pour le
   remplissage de StyloModes.remplir) :
   - CATEGORIES : [{ id, nom: [fr, en] }] (base, lignes, decor, fetes).
   - TYPES : [{ id, nom: [fr, en], categorie, reglages: [schéma du plan §4…] }] ; les id des réglages sont les champs
     de valeurs (largeur, hauteur… en mm, angles en degrés, nombres de branches…).
   - defauts(type) → { réglage: valeur } d’origine.
   - forme(type, valeurs) → forme ; une valeur absente ou hors bornes prend la valeur d’origine ou la borne ; un type
     inconnu lève une Error.
   - svg(forme, { epaisseur = 1 }) → chaîne SVG (traits en currentColor, en mm), pour une palette ou un aperçu.
   - apercu(type, valeurs) → svg(forme(type, valeurs)). */
(() => {
  'use strict';
  const TOL = 0.02, TAU = 2 * Math.PI, I = [1, 0, 0, 1, 0, 0];
  const borner = (v, a, b) => Math.min(b, Math.max(a, v));
  const G = () => globalThis.StyloGeo;

  /* ---------- Réglages (schéma du plan §4) ---------- */
  const S = (id, nom, type, defaut, o = {}) => ({ id, nom, type, defaut, niveau: 'simple', ...o });
  const mm = (id, nom, defaut, min, max, aide, o) => S(id, nom, 'nombre', defaut, { unite: 'mm', min, max, pas: 1, aide, ...o });
  const LARGEUR = (d, min = 5) => mm('largeur', ['Largeur', 'Width'], d, min, 200, ['La largeur de la forme.', 'The width of the shape.']);
  const HAUTEUR = (d, min = 5) => mm('hauteur', ['Hauteur', 'Height'], d, min, 200, ['La hauteur de la forme.', 'The height of the shape.']);
  const choix = (...l) => l.map(([id, fr, en]) => ({ id, nom: [fr, en] }));

  const CATEGORIES = [
    { id: 'base', nom: ['Formes', 'Shapes'] },
    { id: 'lignes', nom: ['Lignes et flèches', 'Lines and arrows'] },
    { id: 'decor', nom: ['Bulles et cadres', 'Bubbles and frames'] },
    { id: 'fetes', nom: ['Fêtes', 'Celebrations'] },
  ];
  const TYPES = [
    { id: 'rectangle', nom: ['Rectangle', 'Rectangle'], categorie: 'base', reglages: [LARGEUR(60), HAUTEUR(40),
      mm('rayon', ['Coins arrondis', 'Rounded corners'], 0, 0, 100, ['Le rayon des coins ; 0 : des coins pointus.', 'The corner radius; 0: sharp corners.'])] },
    { id: 'ellipse', nom: ['Ellipse', 'Ellipse'], categorie: 'base', reglages: [LARGEUR(60), HAUTEUR(40)] },
    { id: 'cercle', nom: ['Cercle', 'Circle'], categorie: 'base', reglages: [mm('diametre', ['Diamètre', 'Diameter'], 50, 2, 200, ['La largeur du cercle.', 'The width of the circle.'])] },
    { id: 'triangle', nom: ['Triangle', 'Triangle'], categorie: 'base', reglages: [LARGEUR(60), HAUTEUR(52),
      S('sommet', ['Place du sommet', 'Top corner position'], 'curseur', 0, { min: -100, max: 100, pas: 1, unite: '%', bornes: [['À gauche', 'Left'], ['À droite', 'Right']],
        aide: ['0 : un triangle régulier ; tout à gauche : un triangle rectangle.', '0: an even triangle; far left: a right triangle.'] })] },
    { id: 'polygone', nom: ['Polygone', 'Polygon'], categorie: 'base', reglages: [
      S('cotes', ['Côtés', 'Sides'], 'nombre', 6, { min: 3, max: 12, pas: 1, aide: ['5 : un pentagone, 6 : un hexagone…', '5: a pentagon, 6: a hexagon…'] }),
      mm('taille', ['Taille', 'Size'], 50, 5, 200, ['La largeur du cercle qui passe par les coins.', 'The width of the circle through the corners.'])] },
    { id: 'etoile', nom: ['Étoile', 'Star'], categorie: 'base', reglages: [
      S('branches', ['Branches', 'Points'], 'nombre', 5, { min: 3, max: 20, pas: 1, aide: ['Le nombre de pointes.', 'The number of points.'] }),
      mm('taille', ['Taille', 'Size'], 60, 5, 200, ['La largeur du cercle qui passe par les pointes.', 'The width of the circle through the points.']),
      S('creux', ['Creux', 'Depth'], 'curseur', 38, { min: 15, max: 90, pas: 1, unite: '%', bornes: [['Pointue', 'Spiky'], ['Ronde', 'Round']],
        aide: ['Où s’arrête le creux entre deux branches, en part de la taille.', 'Where the dip between two points stops, as a share of the size.'] })] },
    { id: 'coeur', nom: ['Cœur', 'Heart'], categorie: 'base', reglages: [LARGEUR(60), HAUTEUR(55),
      S('modele', ['Dessin', 'Style'], 'choix', 'classique', { choix: choix(['classique', 'Classique', 'Classic'], ['rond', 'Tout rond', 'Round'], ['elance', 'Élancé', 'Slender']),
        aide: ['La forme du cœur.', 'The shape of the heart.'] })] },
    { id: 'goutte', nom: ['Goutte', 'Drop'], categorie: 'base', reglages: [LARGEUR(40), HAUTEUR(60)] },
    { id: 'eclair', nom: ['Éclair', 'Lightning'], categorie: 'base', reglages: [LARGEUR(40), HAUTEUR(70)] },
    { id: 'ligne', nom: ['Ligne', 'Line'], categorie: 'lignes', reglages: [mm('longueur', ['Longueur', 'Length'], 80, 2, 200, ['La longueur du trait.', 'The length of the line.'])] },
    { id: 'fleche', nom: ['Flèche', 'Arrow'], categorie: 'lignes', reglages: [
      S('modele', ['Sorte', 'Kind'], 'choix', 'simple', { choix: choix(['simple', 'Simple', 'Single'], ['double', 'Double', 'Double'], ['courbe', 'Courbe', 'Curved']),
        aide: ['Une pointe, une pointe à chaque bout, ou une flèche en arc.', 'One head, a head at each end, or a curved arrow.'] }),
      mm('longueur', ['Longueur', 'Length'], 80, 10, 200, ['D’un bout à l’autre.', 'From end to end.']),
      mm('epaisseur', ['Épaisseur', 'Thickness'], 8, 0, 40, ['La largeur du corps ; 0 : un simple trait.', 'The width of the body; 0: a single line.']),
      mm('pointe', ['Pointe', 'Head'], 16, 3, 60, ['La longueur de la pointe.', 'The length of the head.']),
      S('courbure', ['Courbure', 'Bend'], 'angle', 90, { unite: '°', min: 10, max: 300, pas: 5, si: { reglage: 'modele', vaut: 'courbe' },
        aide: ['L’angle de l’arc que suit la flèche.', 'The angle of the arc the arrow follows.'] })] },
    { id: 'spirale', nom: ['Spirale', 'Spiral'], categorie: 'lignes', reglages: [
      S('tours', ['Tours', 'Turns'], 'nombre', 4, { min: 1, max: 30, pas: 0.5, aide: ['Le nombre de tours depuis le centre.', 'The number of turns from the centre.'] }),
      mm('diametre', ['Diamètre', 'Diameter'], 60, 5, 200, ['La largeur du dernier tour.', 'The width of the last turn.']),
      S('sens', ['Sens', 'Direction'], 'choix', 'horaire', { choix: choix(['horaire', 'Comme une montre', 'Clockwise'], ['inverse', 'Sens inverse', 'Anticlockwise']),
        aide: ['Le sens dans lequel la spirale s’ouvre.', 'The way the spiral opens.'] })] },
    { id: 'vague', nom: ['Vague', 'Wave'], categorie: 'lignes', reglages: [mm('longueur', ['Longueur', 'Length'], 100, 5, 200, ['D’un bout à l’autre.', 'From end to end.']),
      mm('amplitude', ['Hauteur des vagues', 'Wave height'], 10, 1, 100, ['Du creux à la crête.', 'From trough to crest.']),
      S('vagues', ['Vagues', 'Waves'], 'nombre', 4, { min: 1, max: 40, pas: 0.5, aide: ['Le nombre de vagues.', 'The number of waves.'] })] },
    { id: 'zigzag', nom: ['Zigzag', 'Zigzag'], categorie: 'lignes', reglages: [mm('longueur', ['Longueur', 'Length'], 100, 5, 200, ['D’un bout à l’autre.', 'From end to end.']),
      mm('amplitude', ['Hauteur des dents', 'Tooth height'], 10, 1, 100, ['Du bas au haut d’une dent.', 'From the bottom to the top of a tooth.']),
      S('dents', ['Dents', 'Teeth'], 'nombre', 8, { min: 1, max: 60, pas: 1, aide: ['Le nombre de pointes vers le haut.', 'The number of upward points.'] })] },
    { id: 'nuage', nom: ['Nuage', 'Cloud'], categorie: 'decor', reglages: [LARGEUR(70, 10), HAUTEUR(34, 10),
      S('bosses', ['Bosses', 'Bumps'], 'nombre', 3, { min: 3, max: 8, pas: 1, aide: ['Le nombre de bosses sur le dessus.', 'The number of bumps on top.'] })] },
    { id: 'bulle', nom: ['Bulle de BD', 'Speech bubble'], categorie: 'decor', reglages: [LARGEUR(80, 10), HAUTEUR(50, 10),
      S('modele', ['Sorte', 'Kind'], 'choix', 'ronde', { choix: choix(['ronde', 'Ronde (parole)', 'Round (speech)'], ['carree', 'Carrée', 'Square'], ['pensee', 'Pensée', 'Thought']),
        aide: ['Une bulle de parole ronde ou carrée, ou une bulle de pensée.', 'A round or square speech bubble, or a thought bubble.'] }),
      S('queue', ['Place de la queue', 'Tail position'], 'curseur', -40, { min: -100, max: 100, pas: 1, unite: '%', bornes: [['À gauche', 'Left'], ['À droite', 'Right']],
        aide: ['Où part la queue, sous la bulle.', 'Where the tail starts, under the bubble.'] }),
      mm('longueurQueue', ['Longueur de la queue', 'Tail length'], 16, 0, 80, ['0 : sans queue.', '0: no tail.'])] },
    { id: 'cadre', nom: ['Cadre', 'Frame'], categorie: 'decor', reglages: [LARGEUR(120, 10), HAUTEUR(80, 10),
      S('modele', ['Sorte', 'Kind'], 'choix', 'double', { choix: choix(['simple', 'Simple', 'Plain'], ['double', 'Double', 'Double'], ['feston', 'Festonné', 'Scalloped'], ['coins', 'Coins ornés', 'Fancy corners']),
        aide: ['Un trait, deux traits, des festons ou des coins ornés.', 'One line, two lines, scallops or fancy corners.'] }),
      mm('ecart', ['Écart', 'Gap'], 3, 1, 20, ['L’écart entre les deux traits ; la taille des festons et des coins.', 'The gap between the two lines; the size of scallops and corners.'], { niveau: 'avance' })] },
    { id: 'gateau', nom: ['Gâteau d’anniversaire', 'Birthday cake'], categorie: 'fetes', reglages: [LARGEUR(70, 20),
      S('etages', ['Étages', 'Tiers'], 'nombre', 2, { min: 1, max: 3, pas: 1, aide: ['Le nombre d’étages du gâteau.', 'The number of tiers.'] }),
      S('bougies', ['Bougies', 'Candles'], 'nombre', 3, { min: 0, max: 12, pas: 1, aide: ['Les bougies allumées sur le dessus.', 'The lit candles on top.'] }),
      S('decor', ['Glaçage', 'Icing'], 'case', true, { aide: ['Une frise de glaçage en haut de chaque étage.', 'A frosting trim at the top of each tier.'] })] },
  ];
  const parId = new Map(TYPES.map((t) => [t.id, t]));
  for (const t of TYPES) for (const r of t.reglages) r.aide ||= [`${r.nom[0]}.`, `${r.nom[1]}.`];

  const defauts = (type) => Object.fromEntries(trouver(type).reglages.map((r) => [r.id, r.defaut]));
  function trouver(type) {
    const t = parId.get(type);
    if (!t) throw new Error(`forme inconnue : ${type}`);
    return t;
  }
  // les valeurs reçues (la page peut donner des chaînes), bornées ; sinon celles d’origine
  function lire(t, valeurs = {}) {
    const v = {};
    for (const r of t.reglages) {
      const x = valeurs[r.id];
      if (r.type === 'choix') v[r.id] = r.choix.some((c) => c.id === x) ? x : r.defaut;
      else if (r.type === 'case') v[r.id] = typeof x === 'boolean' ? x : r.defaut;
      else { const n = Number(x); v[r.id] = x !== '' && x != null && Number.isFinite(n) ? borner(n, r.min, r.max) : r.defaut; }
    }
    return v;
  }

  /* ---------- Outils de dessin (y vers le haut) ---------- */
  // un arc d’ellipse de a0 à a1 (radians, sens inverse des aiguilles quand a1 > a0), à TOL près ; ses points extrêmes
  // (angles multiples de 90°) en font partie : la forme garde sa largeur et sa hauteur exactes
  function arc(cx, cy, rx, ry, a0, a1) {
    const r = Math.max(rx, ry, TOL), pas = 2 * Math.acos(Math.max(-1, 1 - TOL / r)), n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / pas));
    const angles = Array.from({ length: n + 1 }, (_, i) => a0 + (a1 - a0) * i / n), [bas, haut] = a0 < a1 ? [a0, a1] : [a1, a0];
    for (let k = Math.ceil(bas / (TAU / 4)); k * TAU / 4 < haut; k++) if (k * TAU / 4 > bas) angles.push(k * TAU / 4);
    angles.sort((u, v) => (a1 > a0 ? u - v : v - u));
    return angles.map((a) => [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  // les points en double (bouts d’arcs qui se touchent) retirés
  const net = (pts) => pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1e-9);
  const ferme = (pts) => { const p = net(pts); if (p.length > 1 && Math.hypot(p[0][0] - p.at(-1)[0], p[0][1] - p.at(-1)[1]) < 1e-9) p.pop(); return { points: [...p, p[0]], ferme: true }; };
  const ouvert = (pts) => ({ points: net(pts), ferme: false });
  // un chemin SVG (y vers le haut) en traits, à TOL près
  const chemin = (d) => G().aplatir(G().analyserD(d), I, TOL).map((t) => (t.ferme ? ferme(t.points.slice(0, -1)) : t));
  // des traits mis à l’échelle d’une boîte l × h (l ou h nul : seulement l’autre) et centrés
  function ajuster(traits, l, h) {
    const b = G().boite(traits), sx = l && b.x1 > b.x0 ? l / (b.x1 - b.x0) : null, sy = h && b.y1 > b.y0 ? h / (b.y1 - b.y0) : null;
    const kx = sx ?? sy ?? 1, ky = sy ?? sx ?? 1, cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    return traits.map((t) => ({ ...t, points: t.points.map(([x, y]) => [(x - cx) * kx, (y - cy) * ky]) }));
  }
  function centree(traits) {
    const b = G().boite(traits);
    if (!b) return { traits: [], l: 0, h: 0 };
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    return { traits: traits.map((t) => ({ ...t, points: t.points.map(([x, y]) => [x - cx, y - cy]) })), l: b.x1 - b.x0, h: b.y1 - b.y0 };
  }
  // un rectangle à coins arrondis, centré en (cx ; cy)
  function rect(cx, cy, w, h, r = 0) {
    r = borner(r, 0, Math.min(w, h) / 2);
    const x = w / 2, y = h / 2;
    if (!r) return [[cx - x, cy - y], [cx + x, cy - y], [cx + x, cy + y], [cx - x, cy + y]];
    return [...arc(cx + x - r, cy - y + r, r, r, -TAU / 4, 0), ...arc(cx + x - r, cy + y - r, r, r, 0, TAU / 4),
      ...arc(cx - x + r, cy + y - r, r, r, TAU / 4, TAU / 2), ...arc(cx - x + r, cy - y + r, r, r, TAU / 2, 3 * TAU / 4)];
  }
  // une goutte (une flamme) : pointe en haut, ronde en bas ; courbe x = sin t · sin(t/2), y = cos t
  const goutte = (cx, cy, w, h) => Array.from({ length: 193 }, (_, i) => {
    const t = i / 192 * TAU;
    return [cx + Math.sin(t) * Math.sin(t / 2) * w / 1.5396, cy + Math.cos(t) * h / 2];
  }).slice(0, -1);

  // une bosse ronde de p à q, vers l’extérieur (gonfle 0 : un demi-cercle ; plus : plus qu’un demi-cercle) ; les ancres tournent
  // dans le sens inverse des aiguilles : l’intérieur est à gauche, la bosse tourne dans le même sens
  function bosse(p, q, gonfle = 0) {
    const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], r = Math.hypot(q[0] - p[0], q[1] - p[1]) / 2, u = [(q[0] - p[0]) / (2 * r), (q[1] - p[1]) / (2 * r)];
    const c = [m[0] - u[1] * r * gonfle, m[1] + u[0] * r * gonfle], R = Math.hypot(p[0] - c[0], p[1] - c[1]); // centre poussé vers l’intérieur (à gauche)
    const a0 = Math.atan2(p[1] - c[1], p[0] - c[0]);
    let a1 = Math.atan2(q[1] - c[1], q[0] - c[0]);
    while (a1 <= a0) a1 += TAU;
    const l = arc(c[0], c[1], R, R, a0, a1);
    l[l.length - 1] = q;
    return l;
  }
  // des bosses d’une ancre à la suivante (le premier point de chaque bosse, déjà posé, sauté)
  const bosses = (ancres, gonfle, boucle) => ancres.slice(0, boucle ? undefined : -1).flatMap((p, i) => bosse(p, ancres[(i + 1) % ancres.length], gonfle).slice(i || !boucle ? 1 : 0));

  /* ---------- Les dessins ---------- */
  const COEURS = { // y vers le haut, boîte 100 × 91 : pointe en bas, lobes, creux en haut
    classique: 'M50 0C44 10 4 36 2 62C0 80 13 92 28 91C40 90 48 81 50 72C52 81 60 90 72 91C87 92 100 80 98 62C96 36 56 10 50 0Z',
    rond: 'M50 0C38 14 0 38 0 64C0 80 12 90 26 90C38 90 46 82 50 74C54 82 62 90 74 90C88 90 100 80 100 64C100 38 62 14 50 0Z',
  };
  // une flèche le long de son axe (ax(s) → point, s de 0 à 1) : un contour fermé, ou un trait et ses pointes
  function fleche({ modele, longueur: L, epaisseur: e, pointe: p, courbure }) {
    const courbe = modele === 'courbe', th = borner(courbure, 10, 300) * Math.PI / 180, R = courbe ? L / (2 * Math.sin(Math.min(th, Math.PI) / 2)) : 0;
    const longAxe = courbe ? R * th : L; // la longueur de l’axe
    p = Math.min(p, longAxe * (modele === 'double' ? 0.45 : 0.9));
    const ax = (s) => (courbe ? [R * Math.cos(Math.PI / 2 + th / 2 - th * s), R * Math.sin(Math.PI / 2 + th / 2 - th * s)] : [-L / 2 + L * s, 0]);
    const tan = (s) => (courbe ? [Math.sin(Math.PI / 2 + th / 2 - th * s), -Math.cos(Math.PI / 2 + th / 2 - th * s)] : [1, 0]);
    const n = courbe ? Math.max(8, Math.ceil(th / (2 * Math.acos(Math.max(-1, 1 - TOL / R))))) : 1;
    const de = modele === 'double' ? p / longAxe : 0, a = 1 - p / longAxe; // le corps va de « de » à « a »
    const echantillons = (s0, s1) => { const k = Math.max(1, Math.ceil(n * (s1 - s0))); return Array.from({ length: k + 1 }, (_, i) => s0 + (s1 - s0) * i / k); };
    const decale = (s, d) => { const c = ax(s), t = tan(s); return [c[0] - t[1] * d, c[1] + t[0] * d]; };
    const demi = Math.max(e * 0.95, p * 0.55, e / 2 + 2); // la demi-largeur de la tête
    const tete = (s, sens) => { const c = ax(s), t = tan(s).map((v) => v * sens); return { c, t, bout: [c[0] + t[0] * p, c[1] + t[1] * p] }; };
    const fin = tete(a, 1), debut = modele === 'double' ? tete(de, -1) : null;
    const cote = (c, t, d) => [c[0] - t[1] * d, c[1] + t[0] * d];
    if (e <= 0) { // un simple trait et ses pointes en V, au bout de l’axe
      const v = (s, sens) => { const b = ax(s), t = tan(s).map((x) => x * sens), c = [b[0] - t[0] * p, b[1] - t[1] * p]; return ouvert([cote(c, t, p / 2), b, cote(c, t, -p / 2)]); };
      return [ouvert(echantillons(0, 1).map(ax)), v(1, 1), ...(modele === 'double' ? [v(0, -1)] : [])];
    }
    const gauche = echantillons(de, a).map((s) => decale(s, e / 2)), droite = echantillons(de, a).map((s) => decale(s, -e / 2)).reverse();
    const pts = [...gauche, cote(fin.c, fin.t, demi), fin.bout, cote(fin.c, fin.t, -demi), ...droite];
    if (debut) pts.push(cote(debut.c, debut.t, demi), debut.bout, cote(debut.c, debut.t, -demi));
    return [ferme(pts)];
  }

  const DESSINS = {
    rectangle: (v) => [ferme(rect(0, 0, v.largeur, v.hauteur, v.rayon))],
    ellipse: (v) => [ferme(arc(0, 0, v.largeur / 2, v.hauteur / 2, 0, TAU))],
    cercle: (v) => [ferme(arc(0, 0, v.diametre / 2, v.diametre / 2, 0, TAU))],
    triangle: (v) => [ferme([[-v.largeur / 2, -v.hauteur / 2], [v.largeur / 2, -v.hauteur / 2], [v.sommet / 100 * v.largeur / 2, v.hauteur / 2]])],
    polygone: (v) => { const n = Math.round(v.cotes), a0 = -TAU / 4 - Math.PI / n; return [ferme(Array.from({ length: n }, (_, i) => [Math.cos(a0 + i * TAU / n) * v.taille / 2, Math.sin(a0 + i * TAU / n) * v.taille / 2]))]; },
    etoile: (v) => {
      const n = Math.round(v.branches), R = v.taille / 2, r = R * v.creux / 100;
      return [ferme(Array.from({ length: 2 * n }, (_, i) => { const a = TAU / 4 + i * Math.PI / n, k = i % 2 ? r : R; return [Math.cos(a) * k, Math.sin(a) * k]; }))];
    },
    coeur: (v) => {
      const traits = v.modele === 'elance'
        ? [ferme(Array.from({ length: 720 }, (_, i) => { const t = i / 720 * TAU; return [16 * Math.sin(t) ** 3, 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)]; }))]
        : chemin(COEURS[v.modele] || COEURS.classique);
      return ajuster(traits, v.largeur, v.hauteur);
    },
    goutte: (v) => ajuster([ferme(goutte(0, 0, v.largeur, v.hauteur))], v.largeur, v.hauteur),
    eclair: (v) => ajuster([ferme([[0.56, 1], [0.16, 0.44], [0.47, 0.44], [0.3, 0], [0.86, 0.6], [0.54, 0.6], [0.82, 1]])], v.largeur, v.hauteur),
    ligne: (v) => [ouvert([[-v.longueur / 2, 0], [v.longueur / 2, 0]])],
    fleche,
    spirale: (v) => {
      const tours = v.tours, R = v.diametre / 2, fin = tours * TAU, b = R / fin, sens = v.sens === 'inverse' ? 1 : -1, pts = [[0, 0]];
      for (let a = 0; a < fin;) { a = Math.min(fin, a + Math.min(0.3, 2 * Math.sqrt(2 * TOL / Math.max(b * a, 0.05)))); pts.push([Math.cos(a) * b * a, sens * Math.sin(a) * b * a]); }
      return [ouvert(pts)];
    },
    vague: (v) => {
      const n = Math.ceil(v.vagues * 64), L = v.longueur;
      return [ouvert(Array.from({ length: n + 1 }, (_, i) => [-L / 2 + L * i / n, v.amplitude / 2 * Math.sin(TAU * v.vagues * i / n)]))];
    },
    zigzag: (v) => { const n = 2 * Math.round(v.dents), L = v.longueur; return [ouvert(Array.from({ length: n + 1 }, (_, i) => [-L / 2 + L * i / n, i % 2 ? v.amplitude / 2 : -v.amplitude / 2]))]; },
    nuage: (v) => ajuster([ferme(nuage(Math.round(v.bosses), v.largeur / 2))], v.largeur, v.hauteur),
    bulle,
    cadre,
    gateau,
  };

  // un nuage : une rangée de ronds qui se chevauchent, plus gros au milieu, posés sur un fond plat ; le contour suit le
  // haut de chaque rond jusqu’à sa rencontre avec le suivant (dessiné à la taille k, puis ajusté : arcs à TOL près)
  function nuage(n, k) {
    const pas = 1.3 * k / (n - 1), ronds = Array.from({ length: n }, (_, i) => { const u = 2 * i / (n - 1) - 1; return { x: u * 0.65 * k, r: pas * (0.64 + 0.4 * (1 - u * u)) }; });
    const r0 = Math.min(...ronds.map((c) => c.r));
    for (const c of ronds) c.y = (c.r - r0) * 1.3; // les ronds des bouts touchent le fond
    const haut = (a, b) => { // le point haut où deux ronds se coupent
      const d = Math.hypot(b.x - a.x, b.y - a.y), l = (a.r * a.r - b.r * b.r + d * d) / (2 * d), e = Math.sqrt(Math.max(0, a.r * a.r - l * l));
      return [a.x + (b.x - a.x) * l / d - (b.y - a.y) * e / d, a.y + (b.y - a.y) * l / d + (b.x - a.x) * e / d];
    };
    const angle = (c, p) => Math.atan2(p[1] - c.y, p[0] - c.x);
    return ronds.flatMap((c, i) => arc(c.x, c.y, c.r, c.r, i ? angle(c, haut(ronds[i - 1], c)) : Math.PI, i < n - 1 ? angle(c, haut(c, ronds[i + 1])) : 0).slice(i ? 1 : 0));
  }

  // une bulle de BD : ronde ou carrée avec sa queue, ou un nuage de pensée et ses petites bulles
  function bulle(v) {
    const w = v.largeur, h = v.hauteur, L = v.longueurQueue, q = v.queue / 100, traits = [];
    if (v.modele === 'pensee') {
      traits.push(...ajuster([ferme(nuagePensee(w / 2))], w, h));
      if (L > 0) {
        const x = q * w * 0.35, d = Math.max(2, Math.min(w, h) * 0.12);
        traits.push(ferme(arc(x + Math.sign(q || -1) * L * 0.35, -h / 2 - L * 0.35, d / 2, d / 2, 0, TAU)),
          ferme(arc(x + Math.sign(q || -1) * L * 0.8, -h / 2 - L * 0.85, d / 3.2, d / 3.2, 0, TAU)));
      }
      return traits;
    }
    const demi = Math.min(w * 0.08, 6), pied = borner(q * w * 0.3, -(w * 0.35 - demi), w * 0.35 - demi), bout = [pied + Math.sign(q || -1) * Math.max(L * 0.6, w * 0.08) * 1.2, -h / 2 - L];
    if (v.modele === 'carree') {
      const r = Math.min(w, h) * 0.15, x = w / 2, y = h / 2;
      const tour = [[pied + demi, -y], ...arc(x - r, -y + r, r, r, -TAU / 4, 0), ...arc(x - r, y - r, r, r, 0, TAU / 4), ...arc(-x + r, y - r, r, r, TAU / 4, TAU / 2), ...arc(-x + r, -y + r, r, r, TAU / 2, 3 * TAU / 4), [pied - demi, -y]];
      return [ferme(L > 0 ? [...tour, bout] : tour)];
    }
    const rx = w / 2, ry = h / 2, angle = (x) => -Math.acos(borner(x / rx, -1, 1)); // l’angle du bas de l’ellipse à l’abscisse x
    const a1 = angle(pied + demi), a2 = angle(pied - demi);
    const tour = arc(0, 0, rx, ry, a1, a2 + TAU);
    return [ferme(L > 0 ? [...tour, bout] : arc(0, 0, rx, ry, 0, TAU))];
  }
  // le nuage d’une bulle de pensée : des bosses tout autour d’une ellipse
  const nuagePensee = (k) => bosses(Array.from({ length: 9 }, (_, i) => { const a = TAU * i / 9 + 0.2; return [Math.cos(a) * k, Math.sin(a) * 0.62 * k]; }), 0.3, true);

  // un cadre : un trait, deux traits, des festons ou des coins ornés
  function cadre(v) {
    const w = v.largeur, h = v.hauteur, e = Math.min(v.ecart, Math.min(w, h) / 6);
    if (v.modele === 'simple') return [ferme(rect(0, 0, w, h))];
    if (v.modele === 'double') return [ferme(rect(0, 0, w, h)), ferme(rect(0, 0, w - 2 * e, h - 2 * e))];
    if (v.modele === 'feston') { // des demi-cercles vers l’extérieur, autant que la place en laisse, et un trait dedans
      const d = Math.max(3, e * 3), nx = Math.max(2, Math.round(w / d)), ny = Math.max(2, Math.round(h / d)), x = w / 2 - d / 4, y = h / 2 - d / 4;
      const cote = (a, b, n) => Array.from({ length: n }, (_, i) => [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]);
      const coins = [...cote([-x, -y], [x, -y], nx), ...cote([x, -y], [x, y], ny), ...cote([x, y], [-x, y], nx), ...cote([-x, y], [-x, -y], ny)];
      return ajuster([ferme(bosses(coins, 0, true)), ferme(rect(0, 0, 2 * x - d, 2 * y - d))], w, h);
    }
    // coins ornés : les coins creusés en quart de cercle, deux fois, et un rond dans chaque coin
    const r = Math.max(e * 3, Math.min(w, h) * 0.1), x = w / 2, y = h / 2;
    const creux = (rr, d) => [...arc(x, -y, rr, rr, TAU / 2 - d, TAU / 4 + d), ...arc(x, y, rr, rr, 3 * TAU / 4 - d, TAU / 2 + d),
      ...arc(-x, y, rr, rr, -d, -TAU / 4 + d), ...arc(-x, -y, rr, rr, TAU / 4 - d, d)];
    const ronds = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([sx, sy]) => ferme(arc(sx * (x - r * 0.3), sy * (y - r * 0.3), r * 0.16, r * 0.16, 0, TAU)));
    return [ferme(creux(r, 0)), ferme(creux(r + e, Math.asin(e / (r + e)))), ...ronds];
  }

  // un gâteau d’anniversaire : un plat, des étages, une frise de glaçage, des bougies et leurs flammes (cotes en parts de k)
  function gateau(v) {
    const k = v.largeur / 1.24, n = Math.round(v.etages), b = Math.round(v.bougies), traits = [ouvert([[-0.62 * k, 0], [0.62 * k, 0]])]; // le plat fait la largeur
    let y = 0.02 * k, w = k;
    for (let i = 0; i < n; i++) {
      const h = (0.36 - 0.05 * i) * k;
      traits.push(ferme(rect(0, y + h / 2, w, h, 0.035 * k)));
      if (v.decor) { // des gouttes de glaçage pendues sous le haut de l’étage
        const m = Math.max(3, Math.round(w / (0.11 * k))), pas = w / m, haut = y + h - 0.07 * k, pts = [];
        for (let j = 0; j < m; j++) pts.push(...arc(-w / 2 + pas * (j + 0.5), haut, pas / 2, pas * 0.42, TAU / 2, TAU).slice(j ? 1 : 0));
        traits.push(ouvert(pts));
      }
      y += h;
      if (i < n - 1) w -= 0.24 * k;
    }
    if (b > 0) {
      const pas = w / (b + 1), cw = Math.min(0.055 * k, pas * 0.45), ch = 0.2 * k, meche = 0.03 * k, fh = 0.15 * k;
      for (let j = 1; j <= b; j++) {
        const x = -w / 2 + pas * j;
        traits.push(ferme(rect(x, y + ch / 2, cw, ch)), ouvert([[x, y + ch], [x, y + ch + meche]]), ferme(goutte(x, y + ch + meche + fh / 2, Math.max(cw * 1.5, 0.05 * k), fh)));
      }
    }
    return traits;
  }

  /** La forme d’un type, pour des valeurs (bornées ; absentes : celles d’origine). */
  function forme(type, valeurs) {
    const t = trouver(type);
    return centree(DESSINS[t.id](lire(t, valeurs)).filter((x) => x.points.length > 1));
  }
  /** Une forme en SVG (y retourné, unités : mm), traits en currentColor : pour une palette ou un aperçu. */
  function svg(f, { epaisseur = 1 } = {}) {
    const m = epaisseur, x = -f.l / 2 - m, y = -f.h / 2 - m, n = (v) => +v.toFixed(2);
    const d = f.traits.map((t) => 'M' + t.points.map(([a, b]) => `${n(a)} ${n(-b)}`).join('L') + (t.ferme ? 'Z' : '')).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(x)} ${n(y)} ${n(f.l + 2 * m)} ${n(f.h + 2 * m)}" fill="none" stroke="currentColor" stroke-width="${epaisseur}" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
  }
  const apercu = (type, valeurs) => svg(forme(type, valeurs));

  globalThis.StyloFormes = { CATEGORIES, TYPES, defauts, forme, svg, apercu };
})();
