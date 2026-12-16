/* L'aperçu du tracé, en grand au centre de l'atelier (plan « atelier » A1), comme celui de PrusaSlicer :
   - la feuille posée (fond de l'imprimante en haut), le tracé réel : couleur et largeur de chaque pointe, encres qui se
     superposent (multiplication), trajets stylo levé en gris, l'image d'origine dessous si on le demande ;
   - un curseur vertical à droite : les stylos dans l'ordre du tracé (les couches de PrusaSlicer) ; un curseur horizontal :
     l'avancement dans le stylo ; lecture, pause, vitesse, « 12 min sur 25 min » ; flèches du clavier sur les curseurs ;
   - la légende : pour chaque stylo, pastille, nom, longueur, durée, nombre de poses, et une case pour le montrer.
   - au doigt (§4.6) : pincer zoome, glisser à deux doigts (ou à un, une fois zoomé) déplace la vue ; « Ajuster » revient.
   Page seulement (DOM). api : resultat() (celui de StyloGeo.composer), zone() (mm de la feuille posée), images() →
   [{ image, matrice, l, h }] (matrice vers la feuille posée), mm(longueur). Utilise $, L et duree de app.js. */
globalThis.StyloApercu = function StyloApercu(api) {
  const G = StyloGeo, cv = $('#styloApercu'), x = cv.getContext('2d'), F = G.FEUILLE;
  const couche = $('#styloCouche'), curseur = $('#styloCurseur'), lire = $('#styloLire');
  const lecture = { t: 0, joue: false, avant: 0 };
  const caches = new Set(); // les stylos décochés dans la légende (leur rang)
  let dpr = 1, plan = null, chemins = [];
  const zoom = { z: 1, dx: 0, dy: 0 }; // la vue au doigt, par-dessus la feuille ajustée (pixels de la toile)

  /* ---------- Le tracé de chaque stylo, préparé une fois par résultat ---------- */
  // pour chaque stylo : ses traits et ses trajets entiers (Path2D), son début et sa fin dans le temps, ses poses
  function preparer() {
    [plan, chemins] = cheminsDe(api.resultat());
    for (const i of [...caches]) if (i >= chemins.length) caches.delete(i);
  }
  function cheminsDe(r) {
    const plan = r ? r.plan : null, chemins = [];
    let debut = 0;
    for (const s of plan ? plan.stylos : []) {
      const traits = new Path2D(), trajets = new Path2D(), reprises = new Path2D();
      let poses = 0, reprise = false;
      for (const m of s.mouvements) {
        if (m.z != null) { if (!m.leve) poses++; continue; }
        if (m.attente) continue;
        const p = m.trace ? traits : trajets;
        p.moveTo(m.de[0], m.de[1]);
        p.lineTo(m.a[0], m.a[1]);
        // un long rond coupé (chantier G) : le trajet qui le reprend 1 mm en arrière, marqué d'un point orange
        if (m.reprise) { reprises.moveTo(m.a[0] + 0.8, m.a[1]); reprises.arc(m.a[0], m.a[1], 0.8, 0, 2 * Math.PI); reprise = true; }
      }
      chemins.push({ s, traits, trajets, reprises: reprise && reprises, debut, fin: debut + s.duree, poses });
      debut += s.duree;
    }
    return [plan, chemins];
  }
  const total = () => (plan ? plan.duree : 0);
  // le stylo en cours à l'instant t (le dernier si t est au bout)
  const rang = (t) => Math.max(0, chemins.findIndex((c) => t <= c.fin + 1e-9));

  /* ---------- Dessin ---------- */
  // la feuille posée, ajustée dans w × h pixels : rend la transformation (mm → pixels, y vers le haut)
  // cadre : la partie de la toile où poser la feuille (pixels), toute la toile sinon
  function peindre(ctx, w, h, { t = Infinity, tete = false, trajets = false, images = [], marge = 18, cadre = { x0: 0, y0: 0, x1: w, y1: h }, vue = null } = {}) {
    let [k, ox, oy] = poser(cadre, marge);
    if (vue) [k, ox, oy] = [k * vue.z, ox * vue.z + vue.dx, oy * vue.z + vue.dy];
    const Z = api.zone();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.setTransform(k, 0, 0, -k, ox, oy);
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
    ctx.shadowBlur = 8;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, F.l, F.h);
    ctx.restore();
    // hors d'atteinte du stylo : teinté, sans pointillés ; puis le cadre de la zone
    ctx.fillStyle = 'rgba(250, 104, 49, 0.14)';
    ctx.beginPath();
    ctx.rect(0, 0, F.l, F.h);
    ctx.rect(Z.x0, Z.y0, Z.x1 - Z.x0, Z.y1 - Z.y0);
    ctx.fill('evenodd');
    ctx.strokeStyle = '#857f74';
    ctx.lineWidth = 1 / k;
    ctx.strokeRect(Z.x0, Z.y0, Z.x1 - Z.x0, Z.y1 - Z.y0);
    for (const { image, matrice: m, l, h: hh } of images) {
      ctx.save();
      ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
      ctx.transform(1, 0, 0, -1, 0, 0); // l'image a y vers le bas
      ctx.globalAlpha = 0.3;
      ctx.drawImage(image, -l / 2, -hh / 2, l, hh);
      ctx.restore();
    }
    if (!plan) return k;
    ctx.lineCap = ctx.lineJoin = 'round';
    let point = null;
    chemins.forEach((c, i) => {
      if (caches.has(i) || t <= c.debut) return;
      let traits = c.traits, aller = c.trajets;
      if (t < c.fin) [traits, aller, point] = partiel(c, t - c.debut);
      if (trajets) { ctx.globalCompositeOperation = 'source-over'; ctx.strokeStyle = 'rgba(110, 110, 110, 0.5)'; ctx.lineWidth = Math.max(0.2, 1 / k); ctx.stroke(aller); }
      // l'encre réelle : la largeur de la pointe (au moins un pixel), les couleurs qui se superposent s'assombrissent
      ctx.globalCompositeOperation = 'multiply';
      ctx.strokeStyle = '#' + c.s.couleur;
      ctx.lineWidth = Math.max(c.s.largeur || 0.5, 1.2 / k);
      ctx.stroke(traits);
      if (c.reprises && t >= c.fin) { ctx.globalCompositeOperation = 'source-over'; ctx.strokeStyle = '#fa6831'; ctx.lineWidth = Math.max(0.3, 1.5 / k); ctx.stroke(c.reprises); }
    });
    ctx.globalCompositeOperation = 'source-over';
    if (tete && point) {
      ctx.beginPath();
      ctx.arc(point[0], point[1], 2, 0, 2 * Math.PI);
      ctx.strokeStyle = '#0097d4';
      ctx.lineWidth = 2.5 / k;
      ctx.stroke();
    }
    return k;
  }
  // ce que le stylo a tracé au bout de `reste` secondes, et où est sa pointe
  function partiel(c, reste) {
    const traits = new Path2D(), aller = new Path2D();
    let point = c.s.mouvements[0]?.de || null;
    for (const m of c.s.mouvements) {
      if (reste <= 0) break;
      const f = m.duree > 0 ? Math.min(1, reste / m.duree) : 1;
      reste -= m.duree;
      point = [m.de[0] + (m.a[0] - m.de[0]) * f, m.de[1] + (m.a[1] - m.de[1]) * f];
      if (m.z != null || m.attente) continue;
      const p = m.trace ? traits : aller;
      p.moveTo(m.de[0], m.de[1]);
      p.lineTo(point[0], point[1]);
    }
    return [traits, aller, point];
  }
  // la feuille ajustée dans un cadre : [échelle, x et y de son coin bas gauche]
  function poser({ x0, y0, x1, y1 }, marge) {
    const k = Math.max(0.01, Math.min((x1 - x0 - 2 * marge) / F.l, (y1 - y0 - 2 * marge) / F.h));
    return [k, x0 + (x1 - x0 - F.l * k) / 2, y0 + (y1 - y0 + F.h * k) / 2];
  }
  // Le dessin entier reste visible : la feuille se pose dans toute la vue si la légende ne la touche pas, sinon à droite
  // ou au-dessous de la légende, là où elle est la plus grande
  function cadreLibre(marge) {
    const plein = { x0: 0, y0: 0, x1: cv.width, y1: cv.height }, lg = $('#styloLegende').getBoundingClientRect(), c = cv.getBoundingClientRect();
    if (!lg.width || !lg.height) return plein;
    const o = { x0: (lg.left - c.left) * dpr, y0: (lg.top - c.top) * dpr, x1: (lg.right - c.left) * dpr, y1: (lg.bottom - c.top) * dpr };
    // ce qui ne doit pas être caché : la zone que le stylo atteint (la bande du haut, sans tracé, peut l'être)
    const Z = api.zone(), feuille = (cadre) => { const [k, ox, oy] = poser(cadre, marge); return { x0: ox + Z.x0 * k, y0: oy - Z.y1 * k, x1: ox + Z.x1 * k, y1: oy - Z.y0 * k, k }; };
    const touche = (f) => f.x0 < o.x1 && f.x1 > o.x0 && f.y0 < o.y1 && f.y1 > o.y0;
    const essais = [plein, { ...plein, x0: o.x1 }, { ...plein, y0: o.y1 }].filter((cadre) => !touche(feuille(cadre)));
    return essais.reduce((a, b) => (feuille(b).k > feuille(a).k ? b : a), essais[essais.length - 1] || plein);
  }
  function dessiner() {
    if (!cv.width || !cv.height) return;
    const marge = 24 * dpr;
    peindre(x, cv.width, cv.height, { t: lecture.t, tete: lecture.t < total(), trajets: $('#styloTrajets').checked,
      images: $('#styloImageDessous').checked ? api.images() : [], marge, cadre: cadreLibre(marge), vue: zoom });
    $('#styloApercuAjuster').hidden = zoom.z === 1 && !zoom.dx && !zoom.dy;
  }

  /* ---------- Au doigt : pincer, glisser ---------- */
  const doigts = new Map();
  let depart = null; // la vue et les doigts au début du geste
  const ici = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr]; };
  function milieu() {
    const p = [...doigts.values()], m = [p.reduce((a, q) => a + q[0], 0) / p.length, p.reduce((a, q) => a + q[1], 0) / p.length];
    return { m, d: p.length > 1 ? Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]) || 1 : 0 };
  }
  const repartir = () => { depart = { ...milieu(), ...zoom }; };
  cv.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    cv.setPointerCapture(e.pointerId);
    doigts.set(e.pointerId, ici(e));
    repartir();
  });
  cv.addEventListener('pointermove', (e) => {
    if (!doigts.has(e.pointerId)) return;
    doigts.set(e.pointerId, ici(e));
    const { m, d } = milieu();
    if (doigts.size === 1 && depart.z === 1) return; // un doigt ne déplace qu'une vue zoomée
    const z = doigts.size > 1 && depart.d ? Math.min(20, Math.max(0.5, depart.z * d / depart.d)) : depart.z;
    // le point qui était sous les doigts y reste
    zoom.z = z;
    zoom.dx = m[0] - (depart.m[0] - depart.dx) / depart.z * z;
    zoom.dy = m[1] - (depart.m[1] - depart.dy) / depart.z * z;
    dessiner();
  });
  const lever = (e) => { if (doigts.delete(e.pointerId) && doigts.size) repartir(); };
  cv.addEventListener('pointerup', lever);
  cv.addEventListener('pointercancel', lever);
  $('#styloApercuAjuster').onclick = () => { Object.assign(zoom, { z: 1, dx: 0, dy: 0 }); dessiner(); };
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
      const r = cv.getBoundingClientRect();
      if (!r.width || !r.height) return;
      cv.width = Math.round(r.width * dpr);
      cv.height = Math.round(r.height * dpr);
      dessiner();
    });
  }).observe(cv);

  /* ---------- Curseurs, lecture, temps ---------- */
  function suivre() {
    const n = chemins.length, i = rang(lecture.t), c = chemins[i];
    couche.max = Math.max(1, n);
    couche.value = n ? i + 1 : 1;
    couche.disabled = curseur.disabled = lire.disabled = !n;
    curseur.value = c && c.s.duree > 0 ? Math.round((lecture.t - c.debut) / c.s.duree * 1000) : 1000;
    couche.setAttribute('aria-valuetext', c ? L(`Stylo ${i + 1} sur ${n} : ${c.s.nom}`, `Pen ${i + 1} of ${n}: ${c.s.nom}`) : '');
    $('#styloCoucheNom').textContent = c ? L(`Stylo ${i + 1} / ${n} · ${c.s.nom}`, `Pen ${i + 1} / ${n} · ${c.s.nom}`) : '';
    $('#styloTemps').textContent = plan ? L(`${duree(lecture.t)} sur ${duree(total())}`, `${duree(lecture.t)} of ${duree(total())}`) : '';
  }
  function arreter() {
    lecture.joue = false;
    lire.replaceChildren(StyloAtelier.icone('lire'), L('Lire', 'Play'));
  }
  function image(maintenant) {
    if (!lecture.joue || !plan) return;
    lecture.t = Math.min(total(), lecture.t + (maintenant - lecture.avant) / 1000 * Number($('#styloVitesse').value));
    lecture.avant = maintenant;
    if (lecture.t >= total()) arreter();
    suivre();
    dessiner();
    if (lecture.joue) requestAnimationFrame(image);
  }
  lire.onclick = () => {
    if (!plan) return;
    if (lecture.joue) return arreter();
    if (lecture.t >= total()) lecture.t = 0;
    lecture.joue = true;
    lecture.avant = performance.now();
    lire.replaceChildren(StyloAtelier.icone('pause'), L('Pause', 'Pause'));
    requestAnimationFrame(image);
  };
  // le curseur vertical montre les stylos jusqu'à celui-ci, en entier ; l'horizontal avance dans ce stylo
  couche.oninput = () => {
    if (!plan) return;
    arreter();
    lecture.t = chemins[Number(couche.value) - 1].fin;
    suivre();
    dessiner();
  };
  curseur.oninput = () => {
    if (!plan) return;
    arreter();
    const c = chemins[Number(couche.value) - 1];
    lecture.t = c.debut + Number(curseur.value) / 1000 * c.s.duree;
    suivre();
    dessiner();
  };
  $('#styloTrajets').onchange = dessiner;
  // la légende : repliée d'office dans une fenêtre de moins de 1 200 px ; le choix de l'utilisateur est gardé
  const legendeOuverte = memoire.lire('pf-stylo-legende');
  $('#styloLegende').open = legendeOuverte ? legendeOuverte === 'oui' : window.innerWidth >= 1200;
  $('#styloLegende').addEventListener('toggle', () => { memoire.ecrire('pf-stylo-legende', $('#styloLegende').open ? 'oui' : 'non'); dessiner(); });
  $('#styloImageDessous').onchange = dessiner;

  /* ---------- Légende ---------- */
  // Comme PrusaSlicer : une ligne par stylo (case, pastille, nom, durée), le détail en info-bulle, le total sur une ligne
  function legende() {
    const ul = $('#styloBilan'), li = (props, ...enfants) => { const e = Object.assign(document.createElement('li'), props); e.append(...enfants); return e; };
    if (!plan) { ul.replaceChildren(li({ className: 'total', textContent: L('Rien à tracer.', 'Nothing to draw.') })); return; }
    ul.replaceChildren(...chemins.map((c, i) => {
      const caseVoir = Object.assign(document.createElement('input'), { type: 'checkbox', checked: !caches.has(i) });
      caseVoir.setAttribute('aria-label', L(`Montrer le stylo ${i + 1} : ${c.s.nom}`, `Show pen ${i + 1}: ${c.s.nom}`));
      caseVoir.onchange = () => { if (caseVoir.checked) caches.delete(i); else caches.add(i); dessiner(); };
      const p = Object.assign(document.createElement('span'), { className: 'pastille' });
      p.style.background = '#' + c.s.couleur;
      const label = Object.assign(document.createElement('label'), { textContent: `${i + 1}. ${c.s.nom}` });
      label.prepend(caseVoir, p);
      return li({ title: `${i + 1}. ${c.s.nom}${L(' : ', ': ')}${api.mm(c.s.longueur)} · ${duree(c.s.duree)} · ${L(`${c.poses} pose${c.poses > 1 ? 's' : ''}`, `${c.poses} pen-down${c.poses > 1 ? 's' : ''}`)}` },
        label, Object.assign(document.createElement('span'), { className: 'duree', textContent: duree(c.s.duree) }));
    }), li({ className: 'total', title: L('Sans les calages sur l’imprimante.', 'Without the setting steps on the printer.'),
      textContent: `${L('Total', 'Total')}${L(' : ', ': ')}${duree(plan.duree)} · ${api.mm(plan.longueur)}` }));
  }

  /** Un nouveau résultat : tout le tracé montré, la lecture arrêtée. */
  function montrer() {
    Object.assign(zoom, { z: 1, dx: 0, dy: 0 });
    preparer();
    arreter();
    lecture.t = total();
    suivre();
    legende();
    dessiner();
  }
  /** La vignette d'un plateau : son tracé entier, sans rien autour ; resultat : celui d'un autre plateau (A2). */
  function vignette(c, resultat) {
    const d = Math.max(1, window.devicePixelRatio || 1), r = c.getBoundingClientRect(), garde = [plan, chemins, [...caches]];
    if (resultat !== undefined) { [plan, chemins] = cheminsDe(resultat); caches.clear(); }
    c.width = Math.round((r.width || 54) * d);
    c.height = Math.round((r.height || 76) * d);
    peindre(c.getContext('2d'), c.width, c.height, { marge: 0 });
    [plan, chemins] = garde;
    for (const i of garde[2]) caches.add(i);
  }
  return { montrer, dessiner, vignette, arreter, poses: () => chemins.reduce((a, c) => a + c.poses, 0) };
};
