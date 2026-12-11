/* Mode stylo : tout le calcul du tracé, sans DOM (testé par tests/stylo.mjs). Chemins SVG, matrices, aplatissement,
   police, mise en page du texte, placement sur la feuille, tri des traits, durée et écriture du fichier selon le
   contrat du firmware (doc/od3d/STYLO.md, recopié de PLAN_2026-12-10_stylo.md §1).
   Repère de la feuille : origine au coin bas gauche de la feuille posée, X vers la droite, Y vers le fond, en mm. */
(() => {
  'use strict';

  /* ---------- Cotes de la base et du porte-stylo (plan §0) : à changer ici seulement, si la pièce change ---------- */
  const FEUILLE = { nom: 'A5', l: 148, h: 210 };
  const MARGE = 6;       // les bords de la feuille, sous le cadre de la base
  const MARGE_HAUT = 35; // le stylo est tenu 36,5 mm devant la buse : le haut de la feuille est hors d'atteinte
  const ZONE = { x0: MARGE, y0: MARGE, x1: FEUILLE.l - MARGE, y1: FEUILLE.h - MARGE_HAUT }; // X 6 → 142, Y 6 → 175

  /* ---------- Contrat du fichier (plan §1) ---------- */
  const Z_PAPIER = 100;                  // Z du fichier = 100 + hauteur de la pointe au-dessus de la feuille
  const SURVOL = 14;                     // pointe laissée par M2021 au-dessus du coin (xmin ; ymin) de la boîte
  const Z_MIN = 99.4, Z_MAX = 114;
  const F_TRAJET = 9000, F_Z = 1200;     // 150 mm/s stylo levé, 20 mm/s en Z
  const STYLOS_MAX = 8;
  // Valeurs de départ, à ajuster après les essais T126 et T127 ; un profil connu impose les siennes
  const PROFILS = {
    bille: { vitesse: 40, levee: 2, appui: 0.25, attente: 0 },
    feutre_fin: { vitesse: 50, levee: 2, appui: 0.1, attente: 0 },
    feutre_large: { vitesse: 60, levee: 3, appui: 0.15, attente: 0 },
    marqueur: { vitesse: 60, levee: 4, appui: 0.2, attente: 50 },
    crayon: { vitesse: 30, levee: 2, appui: 0.3, attente: 0 },
    personnalise: { vitesse: 50, levee: 2, appui: 0.1, attente: 0 },
  };
  const BORNES = { vitesse: [5, 100], levee: [1, 10], appui: [-0.2, 0.5], attente: [0, 500] };
  // Le premier firmware qui a le mode stylo : [version de Prusa, numéro OneDrop3D].
  // shortcut: provisoire (la bêta od3d-9.1.0.47 ne l'a pas), à fixer à la publication du firmware au mode stylo
  const STYLO_FIRMWARE_MIN = [9, 1, 0, 48];
  const NOM_OCTETS = 23; // M2021 N"…" : le firmware lit 24 octets au plus et en montre 23 (M2020_od3d.cpp)

  const PX = 25.4 / 96; // un pixel CSS en mm
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const borner = (v, [a, b]) => Math.min(b, Math.max(a, v));
  const f2 = (v) => v.toFixed(2);

  /* ---------- Matrices (a b c d e f, comme SVG) ---------- */
  const I = [1, 0, 0, 1, 0, 0];
  const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  const appliquer = (m, p) => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
  const NOMBRES = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;

  /** L'attribut transform : matrix, translate, scale, rotate (avec ou sans centre), skewX, skewY, composés de gauche à droite. */
  function lireTransform(texte) {
    let m = I;
    for (const [, f, args] of String(texte || '').matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g)) {
      const v = (args.match(NOMBRES) || []).map(Number), deg = (v[0] || 0) * Math.PI / 180;
      let n = I;
      if (f === 'matrix' && v.length === 6) n = v;
      else if (f === 'translate') n = [1, 0, 0, 1, v[0] || 0, v[1] || 0];
      else if (f === 'scale') n = [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0];
      else if (f === 'rotate') {
        n = [Math.cos(deg), Math.sin(deg), -Math.sin(deg), Math.cos(deg), 0, 0];
        if (v.length >= 3) n = mul(mul([1, 0, 0, 1, v[1], v[2]], n), [1, 0, 0, 1, -v[1], -v[2]]);
      } else if (f === 'skewX') n = [1, 0, Math.tan(deg), 1, 0, 0];
      else if (f === 'skewY') n = [1, Math.tan(deg), 0, 1, 0, 0];
      m = mul(m, n);
    }
    return m;
  }

  /* ---------- Unités ---------- */
  const UNITES = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, px: PX, '': PX };
  /** Une longueur SVG en mm (sans unité : des pixels à 96 par pouce) ; null si absente ou en %. */
  function enMm(v) {
    const m = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*(mm|cm|in|pt|pc|px)?\s*$/i.exec(v ?? '');
    return m ? Number(m[1]) * UNITES[(m[2] || '').toLowerCase()] : null;
  }
  /** Du repère du fichier SVG aux mm : viewBox, width et height (preserveAspectRatio par défaut : centré, entier). */
  function matriceDocument(svg) {
    const vb = String(svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if (!(vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0)) return [PX, 0, 0, PX, 0, 0];
    let w = enMm(svg.getAttribute('width')), h = enMm(svg.getAttribute('height'));
    if (w == null && h == null) [w, h] = [vb[2] * PX, vb[3] * PX];
    else if (w == null) w = h * vb[2] / vb[3];
    else if (h == null) h = w * vb[3] / vb[2];
    // shortcut: tout preserveAspectRatio est lu comme celui par défaut ; à faire si un vrai fichier en demande un autre
    const s = Math.min(w / vb[2], h / vb[3]);
    return [s, 0, 0, s, (w - vb[2] * s) / 2 - vb[0] * s, (h - vb[3] * s) / 2 - vb[1] * s];
  }

  /* ---------- Chemins ---------- */
  const NOMBRE = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/y;
  /** Le « d » d'un chemin en sous-chemins { depart, segs, ferme } ; un seg est [x, y] (droite) ou [x1, y1, x2, y2, x, y]
      (cubique) : arcs et quadratiques deviennent des cubiques. Une erreur arrête la lecture, comme dans un navigateur. */
  function analyserD(d) {
    const s = String(d || ''), n = s.length, sortie = [];
    let i = 0, cmd = '', prec = '', x = 0, y = 0, cx = 0, cy = 0, sp = null;
    const blanc = () => { while (i < n && ' \t\r\n\f,'.includes(s[i])) i++; };
    const nb = () => { blanc(); NOMBRE.lastIndex = i; const m = NOMBRE.exec(s); if (!m) return NaN; i = NOMBRE.lastIndex; return Number(m[0]); };
    const drapeau = () => { blanc(); const c = s[i]; if (c !== '0' && c !== '1') return NaN; i++; return Number(c); };
    const lire = (...f) => { const v = f.map((g) => g()); return v.some(Number.isNaN) ? null : v; };
    const courbe = (c) => { sp.segs.push(c); [cx, cy, x, y] = [c[2], c[3], c[4], c[5]]; };
    for (;;) {
      blanc();
      if (i >= n) break;
      if ('MmZzLlHhVvCcSsQqTtAa'.includes(s[i])) cmd = s[i++];
      else if (!cmd || cmd === 'Z' || cmd === 'z') break;
      const rel = cmd >= 'a', C = cmd.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0;
      if (C === 'Z') {
        if (sp) { sp.ferme = true; [x, y] = sp.depart; }
        prec = C;
        continue;
      }
      if (C === 'M') {
        const v = lire(nb, nb);
        if (!v) break;
        [x, y] = [ox + v[0], oy + v[1]];
        sp = { depart: [x, y], segs: [], ferme: false };
        sortie.push(sp);
        cmd = rel ? 'l' : 'L'; // les paires suivantes sont des droites
        prec = C;
        continue;
      }
      // après un Z sans M, le sous-chemin suivant part du même point
      if (!sp || sp.ferme) { sp = { depart: [x, y], segs: [], ferme: false }; sortie.push(sp); }
      const reflet = (types) => (types.includes(prec) ? [2 * x - cx, 2 * y - cy] : [x, y]);
      let v;
      if (C === 'L' && (v = lire(nb, nb))) { [x, y] = [ox + v[0], oy + v[1]]; sp.segs.push([x, y]); }
      else if (C === 'H' && (v = lire(nb))) { x = ox + v[0]; sp.segs.push([x, y]); }
      else if (C === 'V' && (v = lire(nb))) { y = oy + v[0]; sp.segs.push([x, y]); }
      else if (C === 'C' && (v = lire(nb, nb, nb, nb, nb, nb))) courbe([ox + v[0], oy + v[1], ox + v[2], oy + v[3], ox + v[4], oy + v[5]]);
      else if (C === 'S' && (v = lire(nb, nb, nb, nb))) courbe([...reflet('CS'), ox + v[0], oy + v[1], ox + v[2], oy + v[3]]);
      else if ((C === 'Q' && (v = lire(nb, nb, nb, nb))) || (C === 'T' && (v = lire(nb, nb)))) {
        const q = C === 'Q' ? [ox + v[0], oy + v[1]] : reflet('QT'), e = C === 'Q' ? [ox + v[2], oy + v[3]] : [ox + v[0], oy + v[1]];
        sp.segs.push([x + 2 / 3 * (q[0] - x), y + 2 / 3 * (q[1] - y), e[0] + 2 / 3 * (q[0] - e[0]), e[1] + 2 / 3 * (q[1] - e[1]), e[0], e[1]]);
        [cx, cy, x, y] = [q[0], q[1], e[0], e[1]];
      } else if (C === 'A' && (v = lire(nb, nb, nb, drapeau, drapeau, nb, nb))) {
        const ex = ox + v[5], ey = oy + v[6];
        sp.segs.push(...arc(x, y, v[0], v[1], v[2], v[3], v[4], ex, ey));
        [x, y] = [ex, ey];
      } else break;
      prec = C;
    }
    return sortie;
  }

  /** Un arc elliptique de SVG (notes d'implémentation F.6.5) en cubiques de 45° au plus (écart < 5e-6 du rayon). */
  function arc(x1, y1, rx, ry, angle, grand, sens, x2, y2) {
    if (x1 === x2 && y1 === y2) return [];
    rx = Math.abs(rx); ry = Math.abs(ry);
    if (!rx || !ry) return [[x2, y2]];
    const phi = angle * Math.PI / 180, co = Math.cos(phi), si = Math.sin(phi);
    const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, xp = co * dx + si * dy, yp = -si * dx + co * dy;
    const l = xp * xp / (rx * rx) + yp * yp / (ry * ry);
    if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
    const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp, den = rx * rx * yp * yp + ry * ry * xp * xp;
    const k = (grand === sens ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
    const cxp = k * rx * yp / ry, cyp = -k * ry * xp / rx;
    const ccx = co * cxp - si * cyp + (x1 + x2) / 2, ccy = si * cxp + co * cyp + (y1 + y2) / 2;
    const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    const t1 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
    let dt = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
    if (!sens && dt > 0) dt -= 2 * Math.PI;
    else if (sens && dt < 0) dt += 2 * Math.PI;
    const parts = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 4) - 1e-9)), pas = dt / parts, h = 4 / 3 * Math.tan(pas / 4);
    const point = (t) => [ccx + rx * Math.cos(t) * co - ry * Math.sin(t) * si, ccy + rx * Math.cos(t) * si + ry * Math.sin(t) * co];
    const derivee = (t) => [-rx * Math.sin(t) * co - ry * Math.cos(t) * si, -rx * Math.sin(t) * si + ry * Math.cos(t) * co];
    const sortie = [];
    for (let j = 0; j < parts; j++) {
      const a = t1 + j * pas, b = a + pas, p0 = point(a), d0 = derivee(a), d1 = derivee(b);
      const p3 = j === parts - 1 ? [x2, y2] : point(b);
      sortie.push([p0[0] + h * d0[0], p0[1] + h * d0[1], p3[0] - h * d1[0], p3[1] - h * d1[1], p3[0], p3[1]]);
    }
    return sortie;
  }

  // distance du point p au segment ab
  function ecart(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
    const t = l ? borner(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l, [0, 1]) : 0;
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  }
  // La courbe reste dans l'enveloppe de ses points de contrôle : s'ils sont à moins de tol de la corde, elle aussi.
  function cubique(pts, p0, p1, p2, p3, tol, prof) {
    if (prof >= 16 || (ecart(p1, p0, p3) <= tol && ecart(p2, p0, p3) <= tol)) { pts.push(p3); return; }
    const m = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const a = m(p0, p1), b = m(p1, p2), c = m(p2, p3), ab = m(a, b), bc = m(b, c), milieu = m(ab, bc);
    cubique(pts, p0, a, ab, milieu, tol, prof + 1);
    cubique(pts, milieu, bc, c, p3, tol, prof + 1);
  }
  /** Les points à moins de d du précédent sont fusionnés ; le dernier reste, pour qu'un contour se referme. */
  function fusionner(pts, d) {
    const r = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      if (dist(pts[i], r[r.length - 1]) >= d) r.push(pts[i]);
      else if (i === pts.length - 1 && r.length > 1) r[r.length - 1] = pts[i];
    }
    return r;
  }
  /** Les sous-chemins en lignes brisées, dans le repère de m (mm), à tol près ({ points, ferme }). */
  function aplatir(sousChemins, m, tol) {
    const sortie = [];
    for (const sp of sousChemins) {
      let p = appliquer(m, sp.depart);
      const pts = [p];
      for (const g of sp.segs) {
        if (g.length === 2) { p = appliquer(m, g); pts.push(p); continue; }
        const e = appliquer(m, [g[4], g[5]]);
        cubique(pts, p, appliquer(m, [g[0], g[1]]), appliquer(m, [g[2], g[3]]), e, tol, 0);
        p = e;
      }
      if (sp.ferme) pts.push(pts[0]);
      const net = fusionner(pts, tol);
      if (net.length > 1) sortie.push({ points: net, ferme: sp.ferme && net.length > 2 });
    }
    return sortie;
  }

  /* ---------- Lecture d'un SVG (éléments avec localName, getAttribute, children, textContent : ceux de DOMParser) ---------- */
  const FORMES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);
  const GROUPES = new Set(['svg', 'g', 'a', 'switch']);
  const PROPRIETES = ['stroke', 'fill', 'color', 'display', 'visibility', 'opacity', 'clip-path', 'mask'];
  const HERITEES = ['stroke', 'fill', 'color', 'visibility'];

  function declarations(texte) {
    const r = Object.create(null);
    for (const d of String(texte || '').split(';')) {
      const k = d.indexOf(':');
      if (k > 0) r[d.slice(0, k).trim().toLowerCase()] = d.slice(k + 1).replace(/!important/i, '').trim();
    }
    return r;
  }
  // shortcut: seules les règles par classe (.a, .b { … }) sont lues ; un sélecteur plus riche est ignoré
  function lireFeuille(texte, feuille) {
    for (const [, sel, corps] of String(texte || '').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g))
      for (const s of sel.split(',')) {
        const m = /^\s*\.([\w-]+)\s*$/.exec(s);
        if (m) feuille.set(m[1], Object.assign(feuille.get(m[1]) || {}, declarations(corps)));
      }
  }
  // CSS : attribut de présentation < règle de la feuille < attribut style ; stroke, fill, color, visibility héritent
  function proprietes(e, feuille, parent) {
    const p = {};
    for (const k of HERITEES) p[k] = parent[k];
    const poser = (o) => { for (const k of PROPRIETES) if (o[k] != null && o[k] !== 'inherit') p[k] = String(o[k]).trim(); };
    poser(Object.fromEntries(PROPRIETES.map((k) => [k, e.getAttribute(k)])));
    for (const c of String(e.getAttribute('class') || '').split(/\s+/)) if (feuille.has(c)) poser(feuille.get(c));
    poser(declarations(e.getAttribute('style')));
    return p;
  }

  /** Une couleur SVG en RRGGBB ; null pour « none ». nommer(texte) traduit les noms (« navy ») : le canvas de la page. */
  function hex(v, nommer) {
    const c = String(v ?? '').trim().toLowerCase();
    if (!c || c === 'none' || c === 'transparent') return null;
    if (c.startsWith('url(')) return '000000'; // dégradé ou motif : tracé en noir
    let m = /^#([0-9a-f])([0-9a-f])([0-9a-f])[0-9a-f]?$/.exec(c);
    if (m) return (m[1] + m[1] + m[2] + m[2] + m[3] + m[3]).toUpperCase();
    if ((m = /^#?([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(c))) return m[1].toUpperCase(); // « # » facultatif : les stylos de la page
    if ((m = /^rgba?\(([^)]*)\)$/.exec(c)))
      return m[1].trim().split(/[\s,/]+/).slice(0, 3)
        .map((x) => Math.round(borner((x.endsWith('%') ? 2.55 : 1) * parseFloat(x) || 0, [0, 255])).toString(16).padStart(2, '0')).join('').toUpperCase();
    const nom = nommer && nommer(c);
    return nom && nom.toLowerCase() !== c ? hex(nom) : '000000';
  }

  // La forme d'un élément en sous-chemins, en unités du SVG (u : un attribut de longueur)
  function forme(e, u) {
    const nom = e.localName;
    const ellipse = (cx, cy, rx, ry) => (rx > 0 && ry > 0
      ? analyserD(`M${cx + rx} ${cy}A${rx} ${ry} 0 1 1 ${cx - rx} ${cy}A${rx} ${ry} 0 1 1 ${cx + rx} ${cy}Z`) : []);
    if (nom === 'path') return analyserD(e.getAttribute('d'));
    if (nom === 'circle') return ellipse(u('cx'), u('cy'), u('r'), u('r'));
    if (nom === 'ellipse') return ellipse(u('cx'), u('cy'), u('rx'), u('ry'));
    if (nom === 'line') return analyserD(`M${u('x1')} ${u('y1')}L${u('x2')} ${u('y2')}`);
    if (nom === 'polyline' || nom === 'polygon') {
      const v = String(e.getAttribute('points') || '').match(NOMBRES) || [];
      return v.length < 4 ? [] : analyserD('M' + v.slice(0, v.length - (v.length % 2)).join(' ') + (nom === 'polygon' ? 'Z' : ''));
    }
    if (nom !== 'rect') return [];
    const x = u('x'), y = u('y'), w = u('width'), h = u('height');
    if (!(w > 0 && h > 0)) return [];
    let rx = e.getAttribute('rx') == null ? null : u('rx'), ry = e.getAttribute('ry') == null ? null : u('ry');
    rx = borner(rx ?? ry ?? 0, [0, w / 2]); ry = borner(ry ?? rx, [0, h / 2]);
    if (!rx || !ry) return analyserD(`M${x} ${y}H${x + w}V${y + h}H${x}Z`);
    const a = `A${rx} ${ry} 0 0 1`;
    return analyserD(`M${x + rx} ${y}H${x + w - rx}${a} ${x + w} ${y + ry}V${y + h - ry}${a} ${x + w - rx} ${y + h}H${x + rx}${a} ${x} ${y + h - ry}V${y + ry}${a} ${x + rx} ${y}Z`);
  }

  /** Les traits d'un SVG, en mm, y vers le bas : { traits: [{ couleur, points, ferme }], couleurs (dans l'ordre
      d'apparition), messages (ce qui est ignoré : texte, image, defs, decoupe, cache) }. La couleur est celle du
      trait, sinon celle du remplissage (le contour est tracé). */
  function lireSvg(racine, { tolerance = 0.05, nommer } = {}) {
    const ids = new Map(), feuille = new Map(), messages = new Set(), traits = [], enCours = new Set();
    const tol = borner(Number(tolerance) || 0.05, [0.02, 0.2]);
    (function inventaire(e) {
      const id = e.getAttribute('id');
      if (id) ids.set(id, e);
      if (e.localName === 'style') lireFeuille(e.textContent, feuille);
      for (const c of e.children) inventaire(c);
    })(racine);
    function visiter(e, m, parent, racineSvg) {
      const nom = e.localName;
      if (nom === 'defs') {
        if ([...e.children].some((c) => FORMES.has(c.localName) || c.localName === 'g')) messages.add('defs');
        return;
      }
      if (!FORMES.has(nom) && !GROUPES.has(nom) && !['use', 'text', 'image'].includes(nom)) return; // style, symbol, dégradés…
      const p = proprietes(e, feuille, parent);
      if (p.display === 'none' || p.visibility === 'hidden' || p.visibility === 'collapse' || Number(p.opacity) === 0) { messages.add('cache'); return; }
      if (nom === 'text') { messages.add('texte'); return; }
      if (nom === 'image') { messages.add('image'); return; }
      if ((p['clip-path'] && p['clip-path'] !== 'none') || (p.mask && p.mask !== 'none')) messages.add('decoupe');
      if (e.getAttribute('transform')) m = mul(m, lireTransform(e.getAttribute('transform')));
      const u = (k) => (enMm(e.getAttribute(k)) ?? 0) / PX;
      if (GROUPES.has(nom)) {
        // shortcut: le viewBox d'un svg imbriqué est ignoré, seul son décalage x, y compte
        if (nom === 'svg' && !racineSvg) m = mul(m, [1, 0, 0, 1, u('x'), u('y')]);
        for (const c of e.children) visiter(c, m, p, false);
        return;
      }
      if (nom === 'use') {
        const ref = ids.get(String(e.getAttribute('href') ?? e.getAttribute('xlink:href') ?? '').replace(/^#/, ''));
        if (!ref || enCours.has(ref)) return;
        enCours.add(ref);
        const mu = mul(m, [1, 0, 0, 1, u('x'), u('y')]);
        if (ref.localName === 'symbol') for (const c of ref.children) visiter(c, mu, p, false);
        else visiter(ref, mu, p, false);
        enCours.delete(ref);
        return;
      }
      const actuelle = (v) => (String(v).toLowerCase() === 'currentcolor' ? p.color : v);
      const couleur = hex(actuelle(p.stroke), nommer) ?? hex(actuelle(p.fill), nommer);
      if (couleur) for (const t of aplatir(forme(e, u), m, tol)) traits.push({ couleur, ...t });
    }
    visiter(racine, matriceDocument(racine), { fill: 'black', stroke: 'none', color: 'black' }, true);
    return { traits, couleurs: [...new Set(traits.map((t) => t.couleur))], messages: [...messages] };
  }

  /* ---------- Feuille, zone et placement ---------- */
  /** La feuille vue dans le sens du dessin (paysage : 210 × 148), y vers le haut, et sa zone utile. */
  function cadre(orientation) {
    if (orientation !== 'paysage') return { l: FEUILLE.l, h: FEUILLE.h, zone: { ...ZONE } };
    return { l: FEUILLE.h, h: FEUILLE.l, zone: { x0: FEUILLE.h - ZONE.y1, y0: ZONE.x0, x1: FEUILLE.h - ZONE.y0, y1: ZONE.x1 } };
  }
  /** Un point du dessin sur la feuille posée en portrait (contrat §1.2) : paysage (u ; v) → (v ; 210 − u). */
  const versFeuille = (orientation, [u, v]) => (orientation === 'paysage' ? [v, FEUILLE.h - u] : [u, v]);

  function boite(traits) {
    let b = null;
    for (const t of traits) for (const [x, y] of t.points) {
      if (!b) b = { x0: x, y0: y, x1: x, y1: y };
      else { b.x0 = Math.min(b.x0, x); b.y0 = Math.min(b.y0, y); b.x1 = Math.max(b.x1, x); b.y1 = Math.max(b.y1, y); }
    }
    return b;
  }
  /** Les traits d'un dessin (mm, y vers le bas) dans la zone, y vers le haut, centrés : agrandis ou réduits pour la
      remplir (« ajuster »), ou à leur taille (« reel »). */
  function placer(traits, mode, z) {
    const b = boite(traits);
    if (!b) return [];
    const w = b.x1 - b.x0, h = b.y1 - b.y0;
    const s = mode === 'reel' ? 1 : Math.min(w > 0 ? (z.x1 - z.x0) / w : Infinity, h > 0 ? (z.y1 - z.y0) / h : Infinity);
    const k = Number.isFinite(s) ? s : 1, cx = (z.x0 + z.x1) / 2, cy = (z.y0 + z.y1) / 2, bx = (b.x0 + b.x1) / 2, by = (b.y0 + b.y1) / 2;
    return traits.map((t) => ({ ...t, points: t.points.map(([x, y]) => [cx + (x - bx) * k, cy - (y - by) * k]) }));
  }
  // Liang-Barsky : la part du segment pq dans la zone (agrandie de e), ou null
  function segment(p, q, z, e) {
    let t0 = 0, t1 = 1;
    const dx = q[0] - p[0], dy = q[1] - p[1];
    for (const [a, b] of [[-dx, p[0] - z.x0 + e], [dx, z.x1 + e - p[0]], [-dy, p[1] - z.y0 + e], [dy, z.y1 + e - p[1]]]) {
      if (a === 0) { if (b < 0) return null; continue; }
      const r = b / a;
      if (a < 0) { if (r > t1) return null; t0 = Math.max(t0, r); } else { if (r < t0) return null; t1 = Math.min(t1, r); }
    }
    if (t0 >= t1 && (dx || dy)) return null; // touche la zone en un seul point
    return { a: t0 > 0 ? [p[0] + t0 * dx, p[1] + t0 * dy] : p, b: t1 < 1 ? [p[0] + t1 * dx, p[1] + t1 * dy] : q, debut: t0 > 0, fin: t1 < 1 };
  }
  /** Les traits rognés à la zone : rien n'en sort, même en taille réelle. « coupe » : quelque chose a été rogné. */
  function couper(traits, z) {
    const sortie = [], dans = (p) => [borner(p[0], [z.x0, z.x1]), borner(p[1], [z.y0, z.y1])];
    let coupe = false;
    for (const t of traits) {
      const morceaux = [];
      let cour = null, entier = true;
      for (let i = 1; i < t.points.length; i++) {
        const s = segment(t.points[i - 1], t.points[i], z, 1e-6);
        if (!s) { entier = false; cour = null; continue; }
        if (s.debut || s.fin) entier = false;
        if (cour && !s.debut) cour.points.push(dans(s.b));
        else { cour = { ...t, points: [dans(s.a), dans(s.b)] }; morceaux.push(cour); }
        if (s.fin) cour = null;
      }
      if (!entier) { coupe = true; for (const k of morceaux) k.ferme = false; }
      sortie.push(...morceaux);
    }
    return { traits: sortie, coupe };
  }

  /* ---------- Texte (police Hershey de stylo-police.js) ---------- */
  const CAP = 21, HAUT = 28; // capitales, et place des accents au-dessus d'elles (unités de la police)
  const point = (x, y) => [[x, y + 1], [x - 1, y], [x, y - 1], [x + 1, y], [x, y + 1]];
  // Les 5 signes que la police n'a pas, posés au centre de la lettre ; montés de 7 sur une capitale (sauf la cédille)
  const MARQUES = {
    '\u0301': [[[-2, 16], [2, 20]]],             // aigu
    '\u0300': [[[-2, 20], [2, 16]]],             // grave
    '\u0302': [[[-3, 16], [0, 19], [3, 16]]],    // circonflexe
    '\u0308': [point(-3, 17), point(3, 17)],     // tréma
    '\u0327': [[[0, 0], [0, -2], [2, -3], [1, -5], [-1, -5]]], // cédille
  };
  const GUILLEMETS = {
    '«': { l: 15, traits: [[[7, 11], [3, 7], [7, 3]], [[12, 11], [8, 7], [12, 3]]] },
    '»': { l: 15, traits: [[[3, 11], [7, 7], [3, 3]], [[8, 11], [12, 7], [8, 3]]] },
  };
  const REMPLACER = { 'œ': 'oe', 'Œ': 'OE', 'æ': 'ae', 'Æ': 'AE', 'ß': 'ss', '’': "'", '‘': "'", '“': '"', '”': '"', '–': '-', '—': '-',
    '…': '...', '\u00a0': ' ', '\u202f': ' ', '\t': ' ' };
  const glyphes = new Map();
  // Un glyphe { l (chasse), traits, centre } ; « ı » est le i sans son point, pour î et ï
  function glyphe(c) {
    let g = glyphes.get(c);
    if (g) return g;
    if (GUILLEMETS[c]) g = { ...GUILLEMETS[c] };
    else {
      const d = globalThis.StyloPolice[(c === 'ı' ? 'i' : c).charCodeAt(0) - 32], traits = [[]];
      for (let i = 2; i < d.length; i += 2) if (d[i] === -1 && d[i + 1] === -1) traits.push([]); else traits[traits.length - 1].push([d[i], d[i + 1]]);
      g = { l: d[1], traits: traits.filter((t) => t.length).slice(c === 'ı' ? 1 : 0) };
    }
    const xs = g.traits.flat().map((p) => p[0]);
    g.centre = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : g.l / 2;
    glyphes.set(c, g);
    return g;
  }
  /** Les lettres à dessiner : [base, marque ou null] ; un caractère que la police n'a pas devient « ? ». */
  function lettres(texte) {
    const r = [];
    for (const c0 of String(texte)) {
      if (REMPLACER[c0]) { for (const c of REMPLACER[c0]) r.push([c, null]); continue; }
      if (GUILLEMETS[c0]) { r.push([c0, null]); continue; }
      const [base, ...signes] = c0.normalize('NFD'), code = base.codePointAt(0);
      if (code < 32 || code > 126) { r.push(['?', null]); continue; }
      const m = signes.find((s) => MARQUES[s]) || null;
      r.push([m && base === 'i' ? 'ı' : base, m]);
    }
    return r;
  }
  const chasse = (texte) => lettres(texte).reduce((s, [c]) => s + glyphe(c).l, 0);
  /** La largeur d'une ligne de texte en mm, pour des capitales de hauteur mm. */
  const largeurTexte = (texte, hauteur) => chasse(texte) * hauteur / CAP;

  /** Un texte en traits dans la zone (repère du cadre, y vers le haut) : hauteur des capitales en mm, interligne
      (× hauteur), alignement (gauche, centre, droite), décalage depuis le coin haut gauche de la zone ; retour à la
      ligne à la largeur de la zone. */
  function texte(chaine, { hauteur = 8, interligne = 1.6, alignement = 'gauche', dx = 0, dy = 0 } = {}, z = ZONE) {
    const s = hauteur / CAP, largeur = (z.x1 - z.x0 - dx) / s, lignes = [], traits = [];
    for (const para of String(chaine).split(/\r?\n/)) {
      let cour = '';
      for (const mot of para.split(' ')) {
        const essai = cour ? `${cour} ${mot}` : mot;
        if (cour && chasse(essai) > largeur) { lignes.push(cour); cour = mot; } else cour = essai;
      }
      lignes.push(cour);
    }
    lignes.forEach((ligne, i) => {
      const libre = Math.max(0, largeur - chasse(ligne));
      const x0 = z.x0 + dx + (alignement === 'droite' ? libre : alignement === 'centre' ? libre / 2 : 0) * s;
      const base = z.y1 - dy - (HAUT + i * interligne * CAP) * s;
      let x = 0;
      for (const [c, m] of lettres(ligne)) {
        const g = glyphe(c);
        const poser = (pts, ox, oy) => traits.push({
          points: pts.map(([a, b]) => [x0 + (x + ox + a) * s, base + (oy + b) * s]),
          ferme: pts.length > 2 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1],
        });
        for (const t of g.traits) poser(t, 0, 0);
        if (m) for (const t of MARQUES[m]) poser(t, g.centre, m !== '\u0327' && c >= 'A' && c <= 'Z' ? 7 : 0);
        x += g.l;
      }
    });
    return traits;
  }

  /* ---------- Tri, durée et fichier ---------- */
  /** Plus proche voisin depuis « depart » : un trait est retourné si son autre bout est plus près, un contour fermé
      commence à son sommet le plus proche. */
  function trier(traits, depart) {
    const reste = traits.filter((t) => t.points.length > 1).map((t) => ({ t, b: boite([t]) })), sortie = [];
    let p = depart;
    while (reste.length) {
      let meilleur = Infinity, k = 0, j = 0, inverse = false;
      reste.forEach(({ t, b }, i) => {
        if (Math.hypot(Math.max(b.x0 - p[0], 0, p[0] - b.x1), Math.max(b.y0 - p[1], 0, p[1] - b.y1)) >= meilleur) return;
        const pts = t.points;
        const voir = (d, jj, inv) => { if (d < meilleur) [meilleur, k, j, inverse] = [d, i, jj, inv]; };
        if (t.ferme) for (let q = 0; q < pts.length - 1; q++) voir(dist(p, pts[q]), q, false);
        else { voir(dist(p, pts[0]), 0, false); voir(dist(p, pts[pts.length - 1]), 0, true); }
      });
      const { t } = reste.splice(k, 1)[0];
      let pts = t.points;
      if (t.ferme && j) pts = [...pts.slice(j, -1), ...pts.slice(0, j), pts[j]];
      else if (inverse) pts = [...pts].reverse();
      sortie.push({ ...t, points: pts });
      p = pts[pts.length - 1];
    }
    return sortie;
  }

  /** Les réglages d'un stylo dans leurs bornes ; un profil connu impose ses valeurs. */
  function reglages(s) {
    const profil = PROFILS[s.profil] ? s.profil : 'personnalise', v = profil === 'personnalise' ? s : PROFILS[profil];
    const lire = (k, arrondi) => Math.round(borner(Number(v[k]) || 0, BORNES[k]) * arrondi) / arrondi;
    return { profil, vitesse: lire('vitesse', 1), levee: lire('levee', 100), appui: lire('appui', 100), attente: lire('attente', 1) };
  }
  /** Durée au format de PrusaSlicer, avec toujours les minutes, comme dans le contrat : « 1h 2m 3s », « 0m 9s ». */
  function dureeSlicer(secondes) {
    const s = Math.round(secondes), h = Math.floor(s / 3600);
    return (h ? `${h}h ` : '') + `${Math.floor((s % 3600) / 60)}m ${s % 60}s`;
  }
  function nomPropre(nom, i) {
    let r = '';
    for (const c of String(nom ?? '').replace(/["\\;\u0000-\u001f]/g, '').trim()) {
      if (new TextEncoder().encode(r + c).length > NOM_OCTETS) break; // jamais un caractère coupé en deux
      r += c;
    }
    return r.trim() || `Stylo ${i + 1}`;
  }

  /** Le fichier stylo (contrat §1) : { texte, plan } ou null s'il n'y a rien à tracer. Entrée : orientation,
      genere_par et les stylos dans l'ordre du tracé ({ nom, couleur, profil, vitesse, levee, appui, attente,
      traits: [{ points, ferme }] }, points sur la feuille). plan : boîte, et par stylo ses mouvements
      ({ de, a, trace, z, attente, duree, longueur }), sa longueur et sa durée ; la durée ne compte pas les calages. */
  function fichier({ orientation = 'portrait', genere_par = 'OneDrop PrintForge', stylos }) {
    const actifs = stylos.map((s) => ({ ...s, traits: (s.traits || []).filter((t) => t.points.length > 1) })).filter((s) => s.traits.length);
    if (!actifs.length) return null;
    if (actifs.length > STYLOS_MAX) throw new Error(`${STYLOS_MAX} stylos au plus`);
    const b = boite(actifs.flatMap((s) => s.traits)), depart = [b.x0, b.y0];
    const plan = actifs.map((s, i) => {
      const r = reglages(s), bas = borner(Z_PAPIER - r.appui, [Z_MIN, Z_MAX]), haut = borner(Z_PAPIER + r.levee, [Z_MIN, Z_MAX]);
      const mouvements = [];
      let pos = depart, z = Z_PAPIER + SURVOL;
      const aller = (a, trace) => {
        const d = dist(pos, a);
        mouvements.push({ de: pos, a, trace, duree: d / (trace ? r.vitesse : F_TRAJET / 60), longueur: trace ? d : 0 });
        pos = a;
      };
      const hauteur = (zz, leve) => { mouvements.push({ de: pos, a: pos, z: zz, leve, duree: Math.abs(zz - z) / (F_Z / 60), longueur: 0 }); z = zz; };
      for (const t of trier(s.traits, depart)) {
        aller(t.points[0], false);
        hauteur(bas, false);
        if (r.attente) mouvements.push({ de: pos, a: pos, attente: r.attente, duree: r.attente / 1000, longueur: 0 });
        for (const p of t.points.slice(1)) aller(p, true);
        hauteur(haut, true);
      }
      const somme = (k) => mouvements.reduce((x, m) => x + m[k], 0);
      return { ...r, nom: nomPropre(s.nom, i), couleur: hex(s.couleur) || '000000', mouvements, longueur: somme('longueur'), duree: somme('duree') };
    });
    const longueur = plan.reduce((x, s) => x + s.longueur, 0), duree = plan.reduce((x, s) => x + s.duree, 0), n = plan.length;
    if (!(longueur > 0)) return null;
    const lignes = ['; od3d-stylo 1', `; genere_par = ${genere_par}`, `; feuille = ${FEUILLE.nom}`, `; feuille_mm = ${f2(FEUILLE.l)} x ${f2(FEUILLE.h)}`,
      `; orientation = ${orientation === 'paysage' ? 'paysage' : 'portrait'}`, `; boite_mm = ${f2(b.x0)} ${f2(b.y0)} ${f2(b.x1)} ${f2(b.y1)}`, `; stylos = ${n}`,
      ...plan.map((s, i) => `; stylo_${i + 1} = ${s.nom} ; ${s.couleur} ; ${s.profil} ; vitesse ${s.vitesse} ; levee ${f2(s.levee)} ; appui ${f2(s.appui)}`),
      `; longueur_mm = ${Math.round(longueur)}`, `; estimated printing time (normal mode) = ${dureeSlicer(duree)}`,
      'M862.3 P "COREONE"', 'M862.6 P"OD3D Stylo"',
      `M2020 V1 W${f2(FEUILLE.l)} H${f2(FEUILLE.h)} X${f2(b.x0)} Y${f2(b.y0)} I${f2(b.x1)} J${f2(b.y1)} P${n}`];
    // M73 : à chaque stylo, et entre deux traits dès que la longueur tracée a avancé de 5 %
    let fait = 0, tempsFait = 0, dernier = 0;
    const pourcent = () => Math.round(fait / longueur * 100);
    const progres = () => { dernier = pourcent(); lignes.push(`M73 P${dernier} R${Math.max(0, Math.ceil((duree - tempsFait) / 60 - 1e-9))}`); };
    progres();
    plan.forEach((s, i) => {
      lignes.push(`M2021 S${i + 1} P${n} N"${s.nom}" C"${s.couleur}"`);
      let f = 0, ici = '';
      s.mouvements.forEach((m, k) => {
        tempsFait += m.duree;
        fait += m.longueur;
        if (m.attente) lignes.push(`G4 P${m.attente}`);
        else if (m.z != null) {
          lignes.push(`G1 Z${f2(m.z)} F${F_Z}`);
          f = F_Z;
          if (m.leve && k < s.mouvements.length - 1 && pourcent() >= dernier + 5) progres();
        } else {
          const xy = `X${f2(m.a[0])} Y${f2(m.a[1])}`, fv = s.vitesse * 60;
          if (!m.trace) { lignes.push(`G0 ${xy} F${F_TRAJET}`); f = F_TRAJET; }
          else if (xy !== ici) { lignes.push(`G1 ${xy}` + (f !== fv ? ` F${fv}` : '')); f = fv; }
          ici = xy;
        }
      });
      progres();
    });
    lignes.push('M2022');
    return { texte: lignes.join('\n') + '\n', plan: { boite: b, stylos: plan, longueur, duree } };
  }

  /** Le firmware relié a-t-il le mode stylo ? Lit « firmware » de /api/version (project_version_full) : une version
      publiée est « 9.1.0+17830.OD3D.46 » (tag od3d-9.1.0.46), une version d'essai, compilée hors tag, « 9.1.0+17900.OD3D »
      (.github/workflows/od3d.yml). Rend null : oui ; « essai » : version d'essai, envoi permis avec un avertissement ;
      « pas_od3d » ; « ancien » : version de Prusa plus ancienne, ou numéro OneDrop3D plus petit que STYLO_FIRMWARE_MIN. */
  function firmwareStylo(texte) {
    const t = String(texte || '');
    if (!/OD3D/i.test(t)) return 'pas_od3d';
    const base = (/^(\d+)\.(\d+)\.(\d+)/.exec(t) || [0, 0, 0, 0]).slice(1).map(Number), n = /OD3D[._-]?(\d+)/i.exec(t);
    for (let i = 0; i < 3; i++) if (base[i] !== STYLO_FIRMWARE_MIN[i]) { if (base[i] < STYLO_FIRMWARE_MIN[i]) return 'ancien'; break; }
    if (!n) return 'essai';
    return Number(n[1]) >= STYLO_FIRMWARE_MIN[3] ? null : 'ancien';
  }

  globalThis.StyloGeo = {
    FEUILLE, ZONE, MARGE, MARGE_HAUT, PROFILS, BORNES, STYLOS_MAX, STYLO_FIRMWARE_MIN, Z_MIN, Z_MAX, F_TRAJET, F_Z,
    mul, appliquer, lireTransform, enMm, matriceDocument, analyserD, aplatir, hex, lireSvg,
    cadre, versFeuille, boite, placer, couper, texte, largeurTexte, trier, reglages, dureeSlicer, fichier, firmwareStylo,
  };
})();
