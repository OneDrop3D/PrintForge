/* La feuille interactive de l'onglet Stylo : un <canvas> où l'on choisit un objet d'un clic, le déplace en le tirant,
   le redimensionne par ses coins (proportions gardées), le pivote par la poignée du dessus. Molette ou pincement :
   zoom ; tirer le vide : déplacer la vue. Tout est en mm du cadre (la feuille dans le sens du dessin, y vers le haut).
   Les calculs sont dans stylo-geo.js ; l'état (objets, formes, stylos) et l'annulation sont dans stylo.js, qui donne
   « api » : cadre(), objets(), forme(id), choisi(), choisir(id), couleur(objet, couleur d'origine), image(objet) (l'image
   à montrer dessous, ou null), changer(id, valeurs) pendant un geste, fin(genre) à la fin d'un geste, ecrire(id) au
   double-clic d'un texte. Un objet verrouillé (o.bloque) n'est ni choisi ni déplacé sur la feuille : on le choisit dans la
   scène, son cadre est alors gris et sans poignées.
   Lot A5 : plusieurs objets choisis (api.choisis() ; Maj + clic : choisir(id, { ajouter: true }) ; Maj + tirer le vide :
   un rectangle, choisirZone(ids)), déplacés ensemble ; un outil actif (api.outil() : remplir, pinceau, gomme, crayon)
   reçoit les gestes : survol(point) et clic(point) pour le Remplissage intelligent, trait(points, mm par pixel) au bout
   d'un geste de pinceau, de gomme ou de crayon (sa trace montrée pendant le geste : api.trace() → { largeur, couleur }) ;
   le bouton du milieu déplace la vue ; api.dessus(ctx) dessine par-dessus les objets (repère du cadre) ; api.curseur() ;
   une gomme (forme.gomme) est montrée en zone grise, jamais comme de l'encre.
   Au doigt (§4.6) : pincer zoome, glisser à deux doigts déplace la vue ; un appui long sur un objet appelle api.menu(id, x,
   y) (pixels de la page) ; api.plusieurs() vrai vaut la touche Maj (« Choisir plusieurs ») ; poignées de 44 px. */
globalThis.StyloEditeur = function StyloEditeur(canvas, api) {
  const G = StyloGeo, x = canvas.getContext('2d');
  // au doigt : poignées plus grandes, atteintes à 22 px (44 px de large), poignée de rotation plus loin du cadre
  const doigt = matchMedia('(pointer: coarse)').matches;
  const POIGNEE = doigt ? 14 : 9, ATTEINTE = doigt ? 22 : 9, TOURNE = doigt ? 44 : 30, ACCROCHE = 1; // px, px, px, mm
  let dpr = 1, k = 1, ox = 0, oy = 0, ajuste = true, geste = null, guides = [];
  const chemins = new WeakMap(); // forme → Map(couleur d'origine → Path2D) : redessiner sans recalculer

  /* ---------- Vue : mm du cadre ↔ pixels du canvas ---------- */
  const versEcran = ([a, b]) => [ox + a * k, oy - b * k];
  const versCadre = ([a, b]) => [(a - ox) / k, (oy - b) / k];
  function ajuster() {
    // gauche, bas : la place de la barre des outils posée sur la vue (pixels CSS ; en bas sur téléphone)
    const c = api.cadre(), w = canvas.width, h = canvas.height, marge = 24 * dpr, gauche = (api.gauche?.() || 0) * dpr, bas = (api.bas?.() || 0) * dpr;
    k = Math.min((w - gauche - 2 * marge) / c.l, (h - bas - 2 * marge) / c.h);
    ox = gauche + (w - gauche - c.l * k) / 2;
    oy = (h - bas + c.h * k) / 2;
    ajuste = true;
    dessiner();
  }
  function zoomer(f, centre = [canvas.width / 2, canvas.height / 2]) {
    const avant = versCadre(centre);
    k = Math.min(60 * dpr, Math.max(0.5 * dpr, k * f));
    ox = centre[0] - avant[0] * k;
    oy = centre[1] + avant[1] * k;
    ajuste = false;
    dessiner();
  }
  // La taille de la toile suit son cadre au prochain dessin, jamais pendant la notification du ResizeObserver : y
  // mesurer (getBoundingClientRect force la mise en page) et changer l'image pouvait faire changer de taille un autre
  // élément observé dans la même image, ce que WebKit dit « ResizeObserver loop completed with undelivered notifications »
  let tailleEnRoute = false;
  new ResizeObserver(() => {
    if (tailleEnRoute) return;
    tailleEnRoute = true;
    requestAnimationFrame(() => {
      tailleEnRoute = false;
      dpr = Math.max(1, window.devicePixelRatio || 1);
      const r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      if (ajuste) ajuster(); else dessiner();
    });
  }).observe(canvas);

  /* ---------- Dessin ---------- */
  function chemin(f) {
    if (!chemins.has(f)) {
      const parCouleur = new Map();
      for (const t of f.traits) {
        const c = t.couleur || '';
        if (!parCouleur.has(c)) parCouleur.set(c, new Path2D());
        const p = parCouleur.get(c);
        t.points.forEach(([a, b], i) => (i ? p.lineTo(a, b) : p.moveTo(a, b)));
      }
      chemins.set(f, parCouleur);
    }
    return chemins.get(f);
  }
  const vue = () => [k, 0, 0, -k, ox, oy];
  const appliquerMatrice = (m) => x.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
  function tracerObjets(rouge) {
    for (const o of api.objets()) {
      const f = api.forme(o.id);
      if (o.cache || !f) continue;
      const m = G.mul(vue(), G.matriceObjet(o));
      appliquerMatrice(m);
      // « Voir l'image » : l'image d'origine en transparence sous ses traits (le repère a y vers le haut : on le retourne)
      const im = !rouge && api.image(o);
      if (im) { x.save(); x.globalAlpha = 0.3; x.transform(1, 0, 0, -1, 0, 0); x.drawImage(im, -f.l / 2, -f.h / 2, f.l, f.h); x.restore(); appliquerMatrice(m); }
      x.lineWidth = 1.6 * dpr / (k * (Number(o.echelle) || 1));
      for (const [c, p] of chemin(f)) {
        // une gomme : la zone effacée, en gris clair (son bord), jamais à la couleur d'une encre
        if (f.gomme) { if (!rouge) { x.fillStyle = 'rgba(150, 150, 150, 0.28)'; x.fill(p, 'evenodd'); x.strokeStyle = 'rgba(120, 120, 120, 0.7)'; x.stroke(p); } continue; }
        x.strokeStyle = rouge || api.couleur(o, c);
        x.stroke(p);
      }
    }
  }
  function dessiner() {
    const c = api.cadre(), z = c.zone, sombre = matchMedia('(prefers-color-scheme: dark)').matches;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, canvas.width, canvas.height);
    appliquerMatrice(vue());
    // la feuille, la zone utile, et la bande que le stylo n'atteint pas
    x.fillStyle = '#ffffff';
    x.shadowColor = 'rgba(0, 0, 0, 0.25)';
    x.shadowBlur = 8 * dpr;
    x.fillRect(0, 0, c.l, c.h);
    x.shadowColor = 'transparent';
    x.fillStyle = 'rgba(250, 104, 49, 0.14)';
    x.beginPath();
    x.rect(0, 0, c.l, c.h);
    x.rect(z.x0, z.y0, z.x1 - z.x0, z.y1 - z.y0);
    x.fill('evenodd');
    x.strokeStyle = '#857f74';
    x.lineWidth = 1 * dpr / k;
    x.strokeRect(z.x0, z.y0, z.x1 - z.x0, z.y1 - z.y0);
    // le texte de la bande la plus large, hors d'atteinte du stylo
    const bandes = [[0, z.y1, c.l, c.h - z.y1], [0, 0, z.x0, c.h], [z.x1, 0, c.l - z.x1, c.h], [0, 0, c.l, z.y0]];
    const [bx, by, bw, bh] = bandes.reduce((a, b) => (b[2] * b[3] > a[2] * a[3] ? b : a));
    x.save();
    const centre = versEcran([bx + bw / 2, by + bh / 2]);
    // le haut de la vue est couvert (Préparer | Aperçu, sur téléphone et pliant : api.haut, en pixels CSS) : le texte
    // d'une bande couchée descend dessous, sans sortir de sa bande
    const couvert = (api.haut?.() || 0) * dpr;
    if (couvert && bh <= bw && centre[1] - 9 * dpr < couvert) centre[1] = Math.min(couvert + 9 * dpr, versEcran([0, by])[1] - 9 * dpr);
    x.setTransform(1, 0, 0, 1, centre[0], centre[1]);
    if (bh > bw) x.rotate(-Math.PI / 2);
    x.fillStyle = '#8a4020';
    x.font = `600 ${14 * dpr}px -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    if (Math.min(bw, bh) * k > 18 * dpr) x.fillText(L('Hors d’atteinte du stylo', 'Out of the pen’s reach'), 0, 0);
    x.restore();
    // les objets : ce qui sort de la zone en rouge, le reste à la couleur de son stylo
    x.save();
    appliquerMatrice(vue());
    x.beginPath();
    x.rect(-1e5, -1e5, 2e5, 2e5);
    x.rect(z.x0, z.y0, z.x1 - z.x0, z.y1 - z.y0);
    x.clip('evenodd');
    tracerObjets('#d32f2f');
    x.restore();
    x.save();
    appliquerMatrice(vue());
    x.beginPath();
    x.rect(z.x0, z.y0, z.x1 - z.x0, z.y1 - z.y0);
    x.clip();
    tracerObjets(null);
    x.restore();
    // ce que montre l'outil (la zone survolée, la trace du pinceau), dans le repère du cadre
    x.save();
    appliquerMatrice(vue());
    api.dessus?.(x, k / dpr);
    if (trace && trace.points.length) {
      const t = api.trace();
      x.lineCap = x.lineJoin = 'round';
      x.strokeStyle = t.couleur;
      x.lineWidth = Math.max(t.largeur, 1.5 * dpr / k);
      x.beginPath();
      trace.points.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
      if (trace.points.length === 1) x.lineTo(trace.points[0][0] + 0.01, trace.points[0][1]);
      x.stroke();
    }
    x.restore();
    // le rectangle de sélection (Maj + tirer le vide)
    if (geste?.quoi === 'zone') {
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.strokeStyle = '#0097d4';
      x.fillStyle = 'rgba(0, 151, 212, 0.08)';
      x.lineWidth = 1 * dpr;
      const [a, b] = [geste.p, geste.q || geste.p];
      x.fillRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
      x.strokeRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
    }
    // repères d'accroche pendant un geste
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.strokeStyle = '#0097d4';
    x.lineWidth = 1 * dpr;
    for (const [a, b] of guides) { const p = versEcran(a), q = versEcran(b); x.beginPath(); x.moveTo(p[0], p[1]); x.lineTo(q[0], q[1]); x.stroke(); }
    // plusieurs objets choisis : le cadre de chacun, sans poignées
    const choisis = api.choisis();
    if (choisis.length > 1) {
      x.strokeStyle = '#0097d4';
      x.lineWidth = 1.5 * dpr;
      for (const v of api.objets()) {
        const g = api.forme(v.id);
        if (!choisis.includes(v.id) || !g || v.cache) continue;
        const cs = G.coinsObjet(v, g).map(versEcran);
        x.beginPath();
        cs.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])));
        x.closePath();
        x.stroke();
      }
      return;
    }
    // l'objet choisi : son cadre, quatre coins, la poignée de rotation
    const o = api.objets().find((v) => v.id === api.choisi()), f = o && api.forme(o.id);
    if (!o || !f || o.cache) return;
    const coins = G.coinsObjet(o, f).map(versEcran), [haut, rot] = poigneeRotation(o, f);
    x.strokeStyle = o.bloque ? '#857f74' : '#0097d4';
    x.lineWidth = 1.5 * dpr;
    x.beginPath();
    coins.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])));
    x.closePath();
    x.stroke();
    if (o.bloque) return;
    x.beginPath();
    x.moveTo(haut[0], haut[1]);
    x.lineTo(rot[0], rot[1]);
    x.stroke();
    x.fillStyle = sombre ? '#252421' : '#ffffff';
    for (const p of coins) { x.fillRect(p[0] - POIGNEE * dpr / 2, p[1] - POIGNEE * dpr / 2, POIGNEE * dpr, POIGNEE * dpr); x.strokeRect(p[0] - POIGNEE * dpr / 2, p[1] - POIGNEE * dpr / 2, POIGNEE * dpr, POIGNEE * dpr); }
    x.beginPath();
    x.arc(rot[0], rot[1], POIGNEE * dpr / 1.6, 0, 2 * Math.PI);
    x.fill();
    x.stroke();
  }
  // le milieu du bord du haut, et la poignée de rotation au-dessus (pixels du canvas)
  function poigneeRotation(o, f) {
    const m = G.matriceObjet(o), haut = versEcran(G.appliquer(m, [0, f.h / 2])), centre = versEcran([o.x, o.y]);
    const d = Math.hypot(haut[0] - centre[0], haut[1] - centre[1]) || 1, a = (o.angle || 0) * Math.PI / 180;
    const dir = d > 1 ? [(haut[0] - centre[0]) / d, (haut[1] - centre[1]) / d] : [Math.sin(a), -Math.cos(a)];
    return [haut, [haut[0] + dir[0] * TOURNE * dpr, haut[1] + dir[1] * TOURNE * dpr]];
  }

  /* ---------- Gestes ---------- */
  const point = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr]; };
  // l'objet sous le point (le plus haut d'abord), ou une de ses poignées
  function cible(p) {
    const o = api.choisis().length < 2 && api.objets().find((v) => v.id === api.choisi()), f = o && api.forme(o.id);
    if (o && f && !o.cache && !o.bloque) {
      if (Math.hypot(...poigneeRotation(o, f)[1].map((v, i) => v - p[i])) <= ATTEINTE * dpr) return { o, quoi: 'tourner' };
      if (G.coinsObjet(o, f).map(versEcran).some((c) => Math.hypot(c[0] - p[0], c[1] - p[1]) <= ATTEINTE * dpr)) return { o, quoi: 'taille' };
    }
    const q = versCadre(p);
    for (const v of [...api.objets()].reverse()) {
      const g = api.forme(v.id);
      if (v.cache || v.bloque || !g) continue;
      const m = G.matriceObjet(v), det = m[0] * m[3] - m[1] * m[2], dx = q[0] - m[4], dy = q[1] - m[5];
      const lx = (m[3] * dx - m[2] * dy) / det, ly = (-m[1] * dx + m[0] * dy) / det, marge = 6 * dpr / (k * (Number(v.echelle) || 1));
      if (Math.abs(lx) <= g.l / 2 + marge && Math.abs(ly) <= g.h / 2 + marge) return { o: v, quoi: 'deplacer' };
    }
    return null;
  }
  // accroche au centre de la feuille et aux bords de la zone, à 1 mm près ; rend le déplacement corrigé
  function accrocher(o, f) {
    const c = api.cadre(), z = c.zone, b = G.boiteObjet(o, f);
    guides = [];
    let dx = 0, dy = 0;
    const essais = (valeurs, cibles) => { for (const v of valeurs) for (const t of cibles) if (Math.abs(t - v) < ACCROCHE) return [t - v, t]; return null; };
    const ex = essais([o.x, b.x0, b.x1], [c.l / 2, z.x0, z.x1]), ey = essais([o.y, b.y0, b.y1], [c.h / 2, z.y0, z.y1]);
    if (ex) { dx = ex[0]; guides.push([[ex[1], 0], [ex[1], c.h]]); }
    if (ey) { dy = ey[0]; guides.push([[0, ey[1]], [c.l, ey[1]]]); }
    return [dx, dy];
  }
  let trace = null; // le geste d'un outil qui trace (pinceau, gomme, crayon) : ses points, en mm du cadre
  /* au doigt : les doigts posés (pointerId → point), le pincement en cours, l'appui long qui attend */
  const doigts = new Map();
  let pince = null, apresPince = false, appui = 0, auDoigt = false;
  let avale = false; // le clic qui suit un appui long (certains Chromium l'envoient) ne ferme pas le menu qu'il a ouvert
  // le pincement part de l'écart et du milieu des deux doigts, et de la vue d'alors
  function pincer() {
    const [a, b] = [...doigts.values()];
    return { d: Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
  }
  function suivrePince() {
    const { d, m } = pincer();
    // le point de la feuille qui était sous le milieu des doigts reste sous leur milieu
    const cx = (pince.m[0] - pince.ox) / pince.k, cy = (pince.oy - pince.m[1]) / pince.k;
    k = Math.min(60 * dpr, Math.max(0.5 * dpr, pince.k * d / pince.d));
    ox = m[0] - cx * k;
    oy = m[1] + cy * k;
    ajuste = false;
    dessiner();
  }
  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus();
    const p = point(e), outil = api.outil?.() || 'selection';
    canvas.setPointerCapture(e.pointerId);
    auDoigt = e.pointerType === 'touch';
    avale = false;
    if (auDoigt) {
      doigts.set(e.pointerId, p);
      if (doigts.size >= 2) {
        // un deuxième doigt : le geste d'un doigt s'arrête là (un trait d'outil commencé n'est pas posé), la vue suit les deux
        clearTimeout(appui);
        finir(null);
        const { d, m } = pincer();
        pince = { d, m, k, ox, oy };
        return;
      }
      if (apresPince) return;
    }
    // le bouton du milieu déplace toujours la vue
    if (e.button === 1) { e.preventDefault(); geste = { quoi: 'vue', p, ox, oy }; return; }
    if (outil === 'remplir') { geste = { quoi: 'clic', p }; return; }
    if (outil !== 'selection') { trace = { points: [versCadre(p)] }; geste = { quoi: 'trace' }; dessiner(); return; }
    const t = cible(p);
    const ajouter = e.shiftKey || !!api.plusieurs?.();
    if (!t && e.shiftKey) { geste = { quoi: 'zone', p }; return; }
    if (!t) { if (!ajouter) api.choisir(null); geste = { quoi: 'vue', p, ox, oy }; return; }
    if (ajouter) { api.choisir(t.o.id, { ajouter: true }); geste = null; return; }
    if (!api.choisis().includes(t.o.id)) api.choisir(t.o.id);
    if (t.o.bloque) { geste = null; return; }
    const f = api.forme(t.o.id), centre = versEcran([t.o.x, t.o.y]);
    // plusieurs objets choisis : tous suivent celui qu'on tire
    const ensemble = api.choisis().length > 1 ? api.objets().filter((v) => api.choisis().includes(v.id) && !v.bloque).map((v) => ({ id: v.id, x: v.x, y: v.y })) : null;
    geste = { ...t, p, depart: { x: t.o.x, y: t.o.y, echelle: t.o.echelle, angle: t.o.angle || 0, hauteur: t.o.hauteur }, f, centre, bouge: false, ensemble };
    // appui long sur un objet (doigt immobile 0,55 s) : son menu ⋯, sous le doigt
    if (auDoigt && api.menu && t.quoi === 'deplacer') {
      const id = t.o.id, [x0, y0] = [e.clientX, e.clientY];
      appui = setTimeout(() => { appui = 0; if (geste && !geste.bouge && doigts.size === 1) { geste = null; avale = true; dessiner(); api.menu(id, x0, y0); } }, 550);
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const outil = api.outil?.() || 'selection';
    if (doigts.has(e.pointerId)) doigts.set(e.pointerId, point(e));
    if (pince) { if (doigts.size >= 2) suivrePince(); return; }
    if (apresPince) return; // le doigt resté après un pincement ne fait rien jusqu'à ce qu'on le lève
    // au doigt, un objet ne bouge qu'au-delà de 8 px : un appui long peut ainsi rester immobile
    if (appui && geste && Math.hypot(point(e)[0] - geste.p[0], point(e)[1] - geste.p[1]) < 8 * dpr) return;
    clearTimeout(appui);
    appui = 0;
    if (!geste) {
      if (outil !== 'selection') { canvas.style.cursor = api.curseur?.() || 'crosshair'; api.survol?.(versCadre(point(e))); return; }
      const t = cible(point(e)); canvas.style.cursor = !t ? 'default' : t.quoi === 'tourner' ? 'grab' : t.quoi === 'taille' ? 'nwse-resize' : 'move'; return;
    }
    const p = point(e), d = geste.depart;
    if (geste.quoi === 'vue') { ox = geste.ox + p[0] - geste.p[0]; oy = geste.oy + p[1] - geste.p[1]; ajuste = false; dessiner(); return; }
    if (geste.quoi === 'zone') { geste.q = p; dessiner(); return; }
    if (geste.quoi === 'clic') return;
    if (geste.quoi === 'trace') { trace.points.push(versCadre(p)); api.survol?.(versCadre(p)); dessiner(); return; }
    geste.bouge = true;
    if (geste.quoi === 'deplacer') {
      const o = { ...geste.o, x: d.x + (p[0] - geste.p[0]) / k, y: d.y - (p[1] - geste.p[1]) / k };
      const [ax, ay] = accrocher(o, geste.f);
      if (geste.ensemble) for (const v of geste.ensemble) api.changer(v.id, { x: v.x + o.x + ax - d.x, y: v.y + o.y + ay - d.y });
      else api.changer(geste.o.id, { x: o.x + ax, y: o.y + ay });
    } else if (geste.quoi === 'taille') {
      const f = Math.hypot(p[0] - geste.centre[0], p[1] - geste.centre[1]) / Math.max(1, Math.hypot(geste.p[0] - geste.centre[0], geste.p[1] - geste.centre[1]));
      api.changer(geste.o.id, geste.o.type === 'texte' ? { hauteur: Math.min(60, Math.max(2, d.hauteur * f)) } : { echelle: Math.max(0.01, d.echelle * f) });
    } else if (geste.quoi === 'tourner') {
      const a = (q) => Math.atan2(q[1] - geste.centre[1], q[0] - geste.centre[0]) * 180 / Math.PI;
      let angle = d.angle + a(p) - a(geste.p);
      angle = ((angle % 360) + 360) % 360;
      const droit = Math.round(angle / 90) * 90;
      if (Math.abs(angle - droit) < 3) angle = droit % 360; // droit à 3° près
      api.changer(geste.o.id, { angle: Math.round(angle * 10) / 10 });
    }
  });
  const finir = (e) => {
    if (geste?.quoi === 'clic' && e?.type === 'pointerup') api.clic?.(versCadre(geste.p));
    if (geste?.quoi === 'trace' && e?.type === 'pointerup' && trace) api.trait?.(trace.points, dpr / k);
    // le rectangle de sélection : les objets dont le centre est dedans
    if (geste?.quoi === 'zone' && geste.q) {
      const [a, b] = [versCadre(geste.p), versCadre(geste.q)], x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
      api.choisirZone?.(api.objets().filter((v) => !v.cache && !v.bloque && api.forme(v.id) && v.x >= x0 && v.x <= x1 && v.y >= y0 && v.y <= y1).map((v) => v.id));
    }
    if (geste && geste.bouge && !['vue', 'zone', 'clic', 'trace'].includes(geste.quoi)) api.fin(geste.quoi);
    geste = null;
    trace = null;
    guides = [];
    dessiner();
  };
  // un doigt levé : fin du pincement quand il en reste moins de deux, et plus rien jusqu'au dernier levé
  function lever(e) {
    clearTimeout(appui);
    appui = 0;
    doigts.delete(e.pointerId);
    if (pince || apresPince) {
      if (doigts.size < 2) pince = null;
      apresPince = doigts.size > 0;
      return;
    }
    finir(e);
  }
  canvas.addEventListener('pointerup', lever);
  canvas.addEventListener('pointercancel', lever);
  // l'appui long au doigt ne montre pas le menu du système
  canvas.addEventListener('contextmenu', (e) => { if (auDoigt) e.preventDefault(); });
  canvas.addEventListener('click', (e) => { if (avale) { avale = false; e.stopPropagation(); } });
  canvas.addEventListener('dblclick', (e) => { if ((api.outil?.() || 'selection') !== 'selection') return; const t = cible(point(e)); if (t && t.o.type === 'texte') api.ecrire(t.o.id); });
  canvas.addEventListener('pointerleave', () => { if (!geste) api.survol?.(null); });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoomer(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), point(e)); }, { passive: false });

  return { dessiner, ajuster, zoomer, oublier: (f) => chemins.delete(f) };
};
