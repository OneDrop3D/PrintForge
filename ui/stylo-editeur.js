/* La feuille interactive de l'onglet Stylo : un <canvas> où l'on choisit un objet d'un clic, le déplace en le tirant,
   le redimensionne par ses coins (proportions gardées), le pivote par la poignée du dessus. Molette ou pincement :
   zoom ; tirer le vide : déplacer la vue. Tout est en mm du cadre (la feuille dans le sens du dessin, y vers le haut).
   Les calculs sont dans stylo-geo.js ; l'état (objets, formes, stylos) et l'annulation sont dans stylo.js, qui donne
   « api » : cadre(), objets(), forme(id), choisi(), choisir(id), couleur(objet, couleur d'origine), image(objet) (l'image
   à montrer dessous, ou null), changer(id, valeurs) pendant un geste, fin(genre) à la fin d'un geste, ecrire(id) au
   double-clic d'un texte. Un objet verrouillé (o.bloque) n'est ni choisi ni déplacé sur la feuille : on le choisit dans la
   scène, son cadre est alors gris et sans poignées. */
globalThis.StyloEditeur = function StyloEditeur(canvas, api) {
  const G = StyloGeo, x = canvas.getContext('2d');
  const POIGNEE = 9, TOURNE = 30, ACCROCHE = 1; // px, px, mm
  let dpr = 1, k = 1, ox = 0, oy = 0, ajuste = true, geste = null, guides = [];
  const chemins = new WeakMap(); // forme → Map(couleur d'origine → Path2D) : redessiner sans recalculer

  /* ---------- Vue : mm du cadre ↔ pixels du canvas ---------- */
  const versEcran = ([a, b]) => [ox + a * k, oy - b * k];
  const versCadre = ([a, b]) => [(a - ox) / k, (oy - b) / k];
  function ajuster() {
    const c = api.cadre(), w = canvas.width, h = canvas.height, marge = 24 * dpr;
    k = Math.min((w - 2 * marge) / c.l, (h - 2 * marge) / c.h);
    ox = (w - c.l * k) / 2;
    oy = (h + c.h * k) / 2;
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
    // repères d'accroche pendant un geste
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.strokeStyle = '#0097d4';
    x.lineWidth = 1 * dpr;
    for (const [a, b] of guides) { const p = versEcran(a), q = versEcran(b); x.beginPath(); x.moveTo(p[0], p[1]); x.lineTo(q[0], q[1]); x.stroke(); }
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
    const o = api.objets().find((v) => v.id === api.choisi()), f = o && api.forme(o.id);
    if (o && f && !o.cache && !o.bloque) {
      if (Math.hypot(...poigneeRotation(o, f)[1].map((v, i) => v - p[i])) <= POIGNEE * dpr) return { o, quoi: 'tourner' };
      if (G.coinsObjet(o, f).map(versEcran).some((c) => Math.hypot(c[0] - p[0], c[1] - p[1]) <= POIGNEE * dpr)) return { o, quoi: 'taille' };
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
  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus();
    const p = point(e), t = cible(p);
    canvas.setPointerCapture(e.pointerId);
    if (!t) { api.choisir(null); geste = { quoi: 'vue', p, ox, oy }; return; }
    if (t.o.id !== api.choisi()) api.choisir(t.o.id);
    if (t.o.bloque) { geste = null; return; }
    const f = api.forme(t.o.id), centre = versEcran([t.o.x, t.o.y]);
    geste = { ...t, p, depart: { x: t.o.x, y: t.o.y, echelle: t.o.echelle, angle: t.o.angle || 0, hauteur: t.o.hauteur }, f, centre, bouge: false };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!geste) { const t = cible(point(e)); canvas.style.cursor = !t ? 'default' : t.quoi === 'tourner' ? 'grab' : t.quoi === 'taille' ? 'nwse-resize' : 'move'; return; }
    const p = point(e), d = geste.depart;
    if (geste.quoi === 'vue') { ox = geste.ox + p[0] - geste.p[0]; oy = geste.oy + p[1] - geste.p[1]; ajuste = false; dessiner(); return; }
    geste.bouge = true;
    if (geste.quoi === 'deplacer') {
      const o = { ...geste.o, x: d.x + (p[0] - geste.p[0]) / k, y: d.y - (p[1] - geste.p[1]) / k };
      const [ax, ay] = accrocher(o, geste.f);
      api.changer(geste.o.id, { x: o.x + ax, y: o.y + ay });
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
  const finir = () => {
    if (geste && geste.bouge && geste.quoi !== 'vue') api.fin(geste.quoi);
    geste = null;
    guides = [];
    dessiner();
  };
  canvas.addEventListener('pointerup', finir);
  canvas.addEventListener('pointercancel', finir);
  canvas.addEventListener('dblclick', (e) => { const t = cible(point(e)); if (t && t.o.type === 'texte') api.ecrire(t.o.id); });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoomer(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), point(e)); }, { passive: false });

  return { dessiner, ajuster, zoomer, oublier: (f) => chemins.delete(f) };
};
