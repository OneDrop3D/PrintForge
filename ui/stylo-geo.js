/* Mode stylo : tout le calcul du tracé, sans DOM (testé par tests/stylo.mjs). Chemins SVG, matrices, aplatissement,
   police, mise en page du texte, placement sur la feuille, tri des traits, durée et écriture du fichier selon le
   contrat du firmware (doc/od3d/STYLO.md, recopié de PLAN_2026-12-10_stylo.md §1).
   Repère de la feuille : origine au coin bas gauche de la feuille posée, X vers la droite, Y vers le fond, en mm. */
(() => {
  'use strict';

  /* ---------- Cotes de la base et du porte-stylo (plan §0) : à changer ici seulement, si la pièce change ---------- */
  const FEUILLE = { nom: 'A5', l: 148, h: 210 };
  const MARGE = 6;       // les bords de la feuille, sous le cadre de la base
  // Le stylo est tenu devant la buse : le haut de la feuille est hors d'atteinte. 40 mm : un stylo de Ø 20 atteint
  // Y 175,6 seulement (contrat stylo-3 : zone conseillée Y ≤ 170). Ne la changer qu'ici : zone, aperçu, tests en découlent.
  const MARGE_HAUT = 40;
  const ZONE = { x0: MARGE, y0: MARGE, x1: FEUILLE.l - MARGE, y1: FEUILLE.h - MARGE_HAUT }; // X 6 → 142, Y 6 → 170

  /* ---------- Contrat du fichier (plan §1) ---------- */
  const Z_PAPIER = 100;                  // Z du fichier = 100 + hauteur de la pointe au-dessus de la feuille
  const SURVOL = 14;                     // pointe laissée par M2021 au-dessus du coin (xmin ; ymin) de la boîte
  const Z_MIN = 99.4, Z_MAX = 114;
  const F_TRAJET = 9000, F_Z = 1200;     // 150 mm/s stylo levé, 20 mm/s en Z
  const STYLOS_MAX = 8;
  // Valeurs de départ, à ajuster après les essais T126 et T127 ; un profil connu impose les siennes
  const PROFILS = {
    bille: { vitesse: 40, levee: 2, appui: 0.25, attente: 0, largeur: 0.4 },
    feutre_fin: { vitesse: 50, levee: 2, appui: 0.1, attente: 0, largeur: 0.5 },
    feutre_large: { vitesse: 60, levee: 3, appui: 0.15, attente: 0, largeur: 1.2 },
    marqueur: { vitesse: 60, levee: 4, appui: 0.2, attente: 50, largeur: 2 },
    crayon: { vitesse: 30, levee: 2, appui: 0.3, attente: 0, largeur: 0.4 },
    // porte-mine, feutre très fin : une pointe fragile, posée doucement
    pointe_fine: { vitesse: 25, levee: 2, appui: 0.05, attente: 0, largeur: 0.3 },
    personnalise: { vitesse: 50, levee: 2, appui: 0.1, attente: 0, largeur: 0.5 },
  };
  // largeur : le trait de la pointe (mm). Un trait plus court ne se voit pas, il ferait un pâté : il n'est pas tracé ;
  // deux traits dont les bouts sont plus près se suivent sans lever le stylo.
  const BORNES = { vitesse: [5, 100], levee: [1, 10], appui: [-0.2, 0.5], attente: [0, 500], pression: [10, 200], largeur: [0.1, 5],
    trajet: [10, F_TRAJET / 60], z: [1, F_Z / 60], distanceRaccord: [0, 5], traitMinimal: [0, 5], precision: [0.02, 0.2], lissage: [0, 100],
    hachuresEcart: [0.3, 10], hachuresAngle: [-180, 180], vectorise: [50, 100],
    // marges : 5 mm au moins sur les côtés (les barres du cadre, contrat §1.5) ; en haut, le stylo atteint Y 180,6 au mieux
    margeBords: [5, 40], margeHaut: [30, 100] };
  // Les plafonds qui viennent de l'imprimante (contrat §1.5, plan §0) : un champ refuse plus et dit « limite de l'imprimante »
  const PLAFONDS = { vitesse: 'max', trajet: 'max', z: 'max', pression: 'les deux', margeBords: 'min', margeHaut: 'min' };
  // Allures toutes faites : vitesse de tracé (× celle du profil), stylo levé et pose (mm/s) ; le contrat reste le plafond
  /* ---------- Réglages du tracé, pour toute la feuille (plan §10) ---------- */
  // distanceRaccord et traitMinimal : en largeurs de pointe (1 : la largeur de la pointe du stylo, comme avant le §10).
  // lissage (0 : aucun, 50 : d'origine, 100 : deux fois plus doux), hachures et vectorise : pour les images ajoutées ensuite.
  const REGLAGES_TRACE = { allure: 'normal', trajet: F_TRAJET / 60, z: F_Z / 60, raccord: true, distanceRaccord: 1, traitMinimal: 1, precision: 0.05,
    ordre: 'court', lissage: 50, hachuresEcart: 1, hachuresAngle: 45, vectorise: 70 };
  const MARGES = { bords: MARGE, haut: MARGE_HAUT };
  const ALLURES = { soigne: { tracé: 0.6, trajet: 80, z: 8 }, normal: { tracé: 1, trajet: 150, z: 20 }, rapide: { tracé: 1.5, trajet: 150, z: 20 } };
  const PRESSION = 80; // g : visée au calage Z par le capteur (M2021 Q) ; mesuré par l'utilisateur : 80 g, bon trait ; 230 g, trop
  // la pression d'origine de chaque type de stylo (à part de PROFILS : un stylo sans pression n'écrit pas de Q)
  const PRESSIONS = { bille: PRESSION, feutre_fin: PRESSION, feutre_large: PRESSION, marqueur: PRESSION, crayon: PRESSION, pointe_fine: 20, personnalise: PRESSION };
  // Le premier firmware qui a le mode stylo (bêta od3d-9.1.0.48) : [version de Prusa, numéro OneDrop3D]
  const STYLO_FIRMWARE_MIN = [9, 1, 0, 48];
  const NOM_OCTETS = 23; // M2021 N"…" : le firmware lit 24 octets au plus et en montre 23 (M2020_od3d.cpp)

  // Plafonds d'un dessin SVG : au-delà, la lecture s'arrête avec un message (un fichier énorme ou piégé gelait la page)
  const LIMITES = { octets: 10e6, elements: 100000, profondeur: 64, traits: 20000, points: 200000 };
  /** Une limite atteinte : « limite » dit laquelle (une clé de LIMITES). */
  class Limite extends Error {
    constructor(limite) { super(`SVG : limite « ${limite} » atteinte (${LIMITES[limite]})`); this.limite = limite; }
  }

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
  /** Les sous-chemins en lignes brisées, dans le repère de m (mm), à tol près ({ points, ferme }). « reste » : points
      encore permis ; au-delà, Limite (un seul chemin peut en donner des millions). Un point infini ôte son trait. */
  function aplatir(sousChemins, m, tol, reste = Infinity) {
    const sortie = [];
    for (const sp of sousChemins) {
      let p = appliquer(m, sp.depart);
      const pts = [p];
      for (const g of sp.segs) {
        if (g.length === 2) { p = appliquer(m, g); pts.push(p); }
        else {
          const e = appliquer(m, [g[4], g[5]]);
          cubique(pts, p, appliquer(m, [g[0], g[1]]), appliquer(m, [g[2], g[3]]), e, tol, 0);
          p = e;
        }
        if (pts.length > reste) throw new Limite('points');
      }
      if (sp.ferme) pts.push(pts[0]);
      const net = fusionner(pts, tol);
      if (net.length > 1 && net.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))) {
        sortie.push({ points: net, ferme: sp.ferme && net.length > 2 });
        reste -= net.length;
      }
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
      trait, sinon celle du remplissage (le contour est tracé). Lève Limite au-delà de LIMITES : éléments (copies
      par « use » comprises), profondeur des groupes et des « use », traits, points ; une référence circulaire est
      ignorée. */
  function lireSvg(racine, { tolerance = 0.05, nommer } = {}) {
    const ids = new Map(), feuille = new Map(), messages = new Set(), traits = [], enCours = new Set();
    const tol = borner(Number(tolerance) || 0.05, [0.02, 0.2]);
    let elements = 0, points = 0;
    const compter = () => { if (++elements > LIMITES.elements) throw new Limite('elements'); };
    (function inventaire(e, prof) {
      compter();
      if (prof > LIMITES.profondeur) throw new Limite('profondeur');
      const id = e.getAttribute('id');
      if (id) ids.set(id, e);
      if (e.localName === 'style') lireFeuille(e.textContent, feuille);
      for (const c of e.children) inventaire(c, prof + 1);
    })(racine, 0);
    elements = 0; // le parcours ci-dessous recompte, copies comprises
    function visiter(e, m, parent, racineSvg, prof) {
      const nom = e.localName;
      compter();
      if (prof > LIMITES.profondeur) throw new Limite('profondeur');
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
        for (const c of e.children) visiter(c, m, p, false, prof + 1);
        return;
      }
      if (nom === 'use') {
        const ref = ids.get(String(e.getAttribute('href') ?? e.getAttribute('xlink:href') ?? '').replace(/^#/, ''));
        if (!ref || enCours.has(ref)) return;
        enCours.add(ref);
        const mu = mul(m, [1, 0, 0, 1, u('x'), u('y')]);
        if (ref.localName === 'symbol') for (const c of ref.children) visiter(c, mu, p, false, prof + 1);
        else visiter(ref, mu, p, false, prof + 1);
        enCours.delete(ref);
        return;
      }
      const actuelle = (v) => (String(v).toLowerCase() === 'currentcolor' ? p.color : v);
      const trait = hex(actuelle(p.stroke), nommer), couleur = trait ?? hex(actuelle(p.fill), nommer);
      if (!couleur) return;
      for (const t of aplatir(forme(e, u), m, tol, LIMITES.points - points)) {
        traits.push(trait ? { couleur, ...t } : { couleur, plein: true, ...t }); // plein : le tour d'une forme remplie
        points += t.points.length;
        if (traits.length > LIMITES.traits) throw new Limite('traits');
      }
    }
    visiter(racine, matriceDocument(racine), { fill: 'black', stroke: 'none', color: 'black' }, true, 0);
    return { traits, couleurs: [...new Set(traits.map((t) => t.couleur))], messages: [...messages] };
  }

  /* ---------- Feuille, zone et placement ---------- */
  /** La feuille vue dans le sens du dessin (paysage : 210 × 148), y vers le haut, et sa zone utile. */
  function cadre(orientation, marges) {
    const Z = zoneDe(marges);
    if (orientation !== 'paysage') return { l: FEUILLE.l, h: FEUILLE.h, zone: { ...Z } };
    return { l: FEUILLE.h, h: FEUILLE.l, zone: { x0: FEUILLE.h - Z.y1, y0: Z.x0, x1: FEUILLE.h - Z.y0, y1: Z.x1 } };
  }
  /** La zone utile de la feuille posée pour des marges { bords, haut } (mm), dans les bornes de l'imprimante. */
  function zoneDe(m) {
    if (!m) return ZONE;
    const { bords, haut } = marges(m);
    return { x0: bords, y0: bords, x1: FEUILLE.l - bords, y1: FEUILLE.h - haut };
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
  function texte(chaine, { hauteur = 8, interligne = 1.6, alignement = 'gauche', dx = 0, dy = 0, sansRetour = false } = {}, z = ZONE) {
    const s = hauteur / CAP, paras = String(chaine).split(/\r?\n/), lignes = [], traits = [];
    // sans retour : les lignes tapées, alignées sur la plus longue
    const largeur = sansRetour ? Math.max(0, ...paras.map(chasse)) : (z.x1 - z.x0 - dx) / s;
    for (const para of paras) {
      if (sansRetour) { lignes.push(para); continue; }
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
      commence à son sommet le plus proche. Les départs possibles sont rangés dans une grille : on ne cherche qu'autour
      du point courant, d'anneau en anneau (20 000 traits en une fraction de seconde au lieu de plusieurs secondes). */
  function trier(traits, depart) {
    const liste = traits.filter((t) => t.points.length > 1), sortie = [];
    if (!liste.length) return sortie;
    const b = boite(liste), pas = Math.max(0.5, Math.sqrt(((b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1)) / liste.length));
    const nx = Math.floor((b.x1 - b.x0) / pas) + 1, ny = Math.floor((b.y1 - b.y0) / pas) + 1;
    const colonne = (x) => borner(Math.floor((x - b.x0) / pas), [0, nx - 1]), ligne = (y) => borner(Math.floor((y - b.y0) / pas), [0, ny - 1]);
    const grille = new Map(); // case → départs [trait, sommet, retourné]
    const ranger = (p, d) => { const k = ligne(p[1]) * nx + colonne(p[0]); if (!grille.has(k)) grille.set(k, []); grille.get(k).push(d); };
    liste.forEach((t, i) => {
      const pts = t.points;
      if (t.ferme) for (let q = 0; q < pts.length - 1; q++) ranger(pts[q], [i, q, false]);
      else { ranger(pts[0], [i, 0, false]); ranger(pts[pts.length - 1], [i, 0, true]); }
    });
    const pris = new Uint8Array(liste.length), point = ([i, q, inv]) => (inv ? liste[i].points[liste[i].points.length - 1] : liste[i].points[q]);
    let p = depart;
    for (let n = 0; n < liste.length; n++) {
      let meilleur = Infinity, choix = null;
      const cx = colonne(p[0]), cy = ligne(p[1]);
      // les cases de l'anneau r + 1 sont à r pas au moins : au-delà du meilleur trouvé, inutile de chercher
      for (let r = 0; r <= nx + ny && !(meilleur < (r - 1) * pas); r++)
        for (let y = cy - r; y <= cy + r; y++) {
          if (y < 0 || y >= ny) continue;
          const bord = y === cy - r || y === cy + r;
          for (let x = cx - r; x <= cx + r; x += bord || r === 0 ? 1 : 2 * r) {
            if (x < 0 || x >= nx) continue;
            for (const d of grille.get(y * nx + x) || []) {
              if (pris[d[0]]) continue;
              const e = dist(p, point(d));
              // à égalité, l'ordre de la liste : le résultat ne dépend pas de la grille
              if (e < meilleur || (e === meilleur && (d[0] < choix[0] || (d[0] === choix[0] && (d[1] < choix[1] || (d[1] === choix[1] && !d[2] && choix[2])))))) [meilleur, choix] = [e, d];
            }
          }
        }
      const [i, q, inverse] = choix, t = liste[i];
      pris[i] = 1;
      let pts = t.points;
      if (t.ferme && q) pts = [...pts.slice(q, -1), ...pts.slice(0, q), pts[q]];
      else if (inverse) pts = [...pts].reverse();
      sortie.push({ ...t, points: pts });
      p = pts[pts.length - 1];
    }
    return sortie;
  }

  const longueurDe = (pts) => pts.reduce((a, p, i) => a + (i ? dist(p, pts[i - 1]) : 0), 0);
  /** Des traits déjà dans l'ordre du tracé : un trait qui commence à moins de « tol » de la fin du précédent le
      prolonge, sans lever le stylo (moins de poses, moins de pâtés). */
  function raccorder(traits, tol) {
    const sortie = [];
    for (const t of traits) {
      const avant = sortie[sortie.length - 1];
      if (avant && dist(avant.points[avant.points.length - 1], t.points[0]) <= tol) avant.points = [...avant.points, ...t.points], avant.ferme = false;
      else sortie.push({ ...t, points: [...t.points] });
    }
    return sortie;
  }
  /** Les réglages d'un stylo dans leurs bornes : les siens ; ceux qui lui manquent, de son type (profil). */
  function reglages(s) {
    const profil = PROFILS[s.profil] ? s.profil : 'personnalise', base = PROFILS[profil];
    const lire = (k, arrondi, defaut = base[k]) => Math.round(borner(Number(s[k] ?? defaut) || 0, BORNES[k]) * arrondi) / arrondi;
    return { profil, vitesse: lire('vitesse', 1), levee: lire('levee', 100), appui: lire('appui', 100), attente: lire('attente', 1),
      largeur: lire('largeur', 100), trajet: lire('trajet', 1, F_TRAJET / 60), z: lire('z', 10, F_Z / 60) };
  }
  /** Les réglages du tracé dans leurs bornes ; ceux qui manquent, de leur allure (stylo levé, pose) ou d'origine. */
  function reglagesTrace(r = {}) {
    const allureNom = ALLURES[r.allure] ? r.allure : 'normal', v = { ...profilTrace(allureNom), ...r };
    const n = (k, arrondi = 100) => Math.round(borner(Number.isFinite(Number(v[k])) && v[k] !== '' && v[k] != null ? Number(v[k]) : REGLAGES_TRACE[k], BORNES[k]) * arrondi) / arrondi;
    return { allure: allureNom, trajet: n('trajet', 1), z: n('z', 10), raccord: v.raccord !== false, distanceRaccord: n('distanceRaccord'), traitMinimal: n('traitMinimal'),
      precision: n('precision'), ordre: v.ordre === 'dessin' ? 'dessin' : 'court', lissage: n('lissage', 1), hachuresEcart: n('hachuresEcart', 10),
      hachuresAngle: n('hachuresAngle', 1), vectorise: n('vectorise', 1) };
  }
  /** Un profil de tracé d'origine (Soigné, Normal, Rapide) : l'allure donne stylo levé et pose, le reste est d'origine. */
  const profilTrace = (nom) => ({ ...REGLAGES_TRACE, allure: nom, trajet: ALLURES[nom].trajet, z: ALLURES[nom].z });
  /** Les marges de la feuille dans leurs bornes. */
  const marges = (m = {}) => ({ bords: borner(Number(m.bords) || MARGE, BORNES.margeBords), haut: borner(Number(m.haut) || MARGE_HAUT, BORNES.margeHaut) });
  /** Les vitesses d'une allure pour un profil : { vitesse, trajet, z }. */
  // profil : un type de stylo, ou ses valeurs ({ vitesse }, la vitesse à l'allure normale)
  function allure(nom, profil) {
    const a = ALLURES[nom] || ALLURES.normal, base = (typeof profil === 'object' && profil ? profil : PROFILS[profil] || PROFILS.personnalise).vitesse;
    return { vitesse: Math.round(borner(base * a.tracé, BORNES.vitesse)), trajet: a.trajet, z: a.z };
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
  // reglages : ceux du tracé (reglagesTrace) ; donnés, stylo levé et pose valent pour tous les stylos. images : les
  // réglages de chaque image, pour l'en-tête. Sans eux : les valeurs d'origine, le fichier d'avant le §10.
  function fichier({ orientation = 'portrait', genere_par = 'OneDrop PrintForge', stylos, reglages: rf = {}, marges: mf, images = [] }) {
    const rt = reglagesTrace(rf);
    const actifs = stylos.map((s) => ({ ...s, traits: (s.traits || []).filter((t) => t.points.length > 1) })).filter((s) => s.traits.length);
    if (!actifs.length) return null;
    if (actifs.length > STYLOS_MAX) throw new Error(`${STYLOS_MAX} stylos au plus`);
    const b = boite(actifs.flatMap((s) => s.traits)), depart = [b.x0, b.y0];
    const plan = actifs.map((s, i) => {
      const r = reglages({ ...s, ...(rf.trajet != null && { trajet: rt.trajet }), ...(rf.z != null && { z: rt.z }) }), bas = borner(Z_PAPIER - r.appui, [Z_MIN, Z_MAX]), haut = borner(Z_PAPIER + r.levee, [Z_MIN, Z_MAX]);
      const fTrajet = Math.round(r.trajet * 60), fZ = Math.round(r.z * 60);
      const mouvements = [];
      let pos = depart, z = Z_PAPIER + SURVOL;
      const aller = (a, trace) => {
        const d = dist(pos, a);
        mouvements.push({ de: pos, a, trace, duree: d / (trace ? r.vitesse : r.trajet), longueur: trace ? d : 0 });
        pos = a;
      };
      const hauteur = (zz, leve) => { mouvements.push({ de: pos, a: pos, z: zz, leve, duree: Math.abs(zz - z) / r.z, longueur: 0 }); z = zz; };
      // les traits plus courts que le trait minimal ne sont pas tracés ; ordre : le plus court chemin, ou celui du dessin ;
      // deux traits dont les bouts sont à moins de la distance de raccord se suivent sans lever le stylo (en largeurs de pointe)
      const gardes = s.traits.filter((x) => longueurDe(x.points) >= rt.traitMinimal * r.largeur), ordonnes = rt.ordre === 'dessin' ? gardes : trier(gardes, depart);
      for (const t of rt.raccord ? raccorder(ordonnes, rt.distanceRaccord * r.largeur) : ordonnes) {
        aller(t.points[0], false);
        hauteur(bas, false);
        if (r.attente) mouvements.push({ de: pos, a: pos, attente: r.attente, duree: r.attente / 1000, longueur: 0 });
        for (const p of t.points.slice(1)) aller(p, true);
        hauteur(haut, true);
      }
      const somme = (k) => mouvements.reduce((x, m) => x + m[k], 0);
      // la pression n'est écrite que si le stylo en a une : un fichier sans Q marche comme avant (contrat §1.4)
      const pression = s.pression == null || s.pression === '' || !Number.isFinite(Number(s.pression)) ? null : Math.round(borner(Number(s.pression), BORNES.pression));
      return { ...r, fTrajet, fZ, nom: nomPropre(s.nom, i), profilNom: nomPropre(s.profilNom || r.profil, i), couleur: hex(s.couleur) || '000000', pression, mouvements, longueur: somme('longueur'), duree: somme('duree') };
    });
    const longueur = plan.reduce((x, s) => x + s.longueur, 0), duree = plan.reduce((x, s) => x + s.duree, 0), n = plan.length;
    if (!(longueur > 0)) return null;
    const lignes = ['; od3d-stylo 1', `; genere_par = ${genere_par}`, `; feuille = ${FEUILLE.nom}`, `; feuille_mm = ${f2(FEUILLE.l)} x ${f2(FEUILLE.h)}`,
      `; orientation = ${orientation === 'paysage' ? 'paysage' : 'portrait'}`, `; boite_mm = ${f2(b.x0)} ${f2(b.y0)} ${f2(b.x1)} ${f2(b.y1)}`, `; stylos = ${n}`,
      ...plan.map((s, i) => `; stylo_${i + 1} = ${s.nom} ; ${s.couleur} ; ${s.profil} ; vitesse ${s.vitesse} ; levee ${f2(s.levee)} ; appui ${f2(s.appui)}`),
      `; longueur_mm = ${Math.round(longueur)}`, `; estimated printing time (normal mode) = ${dureeSlicer(duree)}`,
      ...lignesReglages(rt, rf, plan, marges(mf), images),
      'M862.3 P "COREONE"', 'M862.6 P"OD3D Stylo"',
      `M2020 V1 W${f2(FEUILLE.l)} H${f2(FEUILLE.h)} X${f2(b.x0)} Y${f2(b.y0)} I${f2(b.x1)} J${f2(b.y1)} P${n}`];
    // M73 : à chaque stylo, et entre deux traits dès que la longueur tracée a avancé de 5 %
    let fait = 0, tempsFait = 0, dernier = 0;
    const pourcent = () => Math.round(fait / longueur * 100);
    const progres = () => { dernier = pourcent(); lignes.push(`M73 P${dernier} R${Math.max(0, Math.ceil((duree - tempsFait) / 60 - 1e-9))}`); };
    progres();
    plan.forEach((s, i) => {
      lignes.push(`M2021 S${i + 1} P${n} N"${s.nom}" C"${s.couleur}"` + (s.pression == null ? '' : ` Q${s.pression}`));
      let f = 0, ici = '';
      s.mouvements.forEach((m, k) => {
        tempsFait += m.duree;
        fait += m.longueur;
        if (m.attente) lignes.push(`G4 P${m.attente}`);
        else if (m.z != null) {
          lignes.push(`G1 Z${f2(m.z)} F${s.fZ}`);
          f = s.fZ;
          if (m.leve && k < s.mouvements.length - 1 && pourcent() >= dernier + 5) progres();
        } else {
          const xy = `X${f2(m.a[0])} Y${f2(m.a[1])}`, fv = s.vitesse * 60;
          if (!m.trace) { lignes.push(`G0 ${xy} F${s.fTrajet}`); f = s.fTrajet; }
          else if (xy !== ici) { lignes.push(`G1 ${xy}` + (f !== fv ? ` F${fv}` : '')); f = fv; }
          ici = xy;
        }
      });
      progres();
    });
    lignes.push('M2022');
    return { texte: lignes.join('\n') + '\n', plan: { boite: b, stylos: plan, longueur, duree } };
  }

  /* ---------- Objets de l'éditeur : bloc de texte, SVG, photo ---------- */
  // Un objet : { id, type, x, y (centre, mm du cadre), echelle, angle (degrés, sens des aiguilles d'une montre), stylo,
  // cache } ; sa forme : ses traits dans son propre repère (mm, y vers le haut, centrés), avec sa largeur et sa hauteur.

  /** Du repère de l'objet au cadre : échelle, rotation autour de son centre, déplacement. */
  function matriceObjet(o) {
    const a = -(Number(o.angle) || 0) * Math.PI / 180, e = Number(o.echelle) || 1;
    return [Math.cos(a) * e, Math.sin(a) * e, -Math.sin(a) * e, Math.cos(a) * e, Number(o.x) || 0, Number(o.y) || 0];
  }
  /** Les quatre coins de l'objet dans le cadre (bas gauche, bas droit, haut droit, haut gauche). */
  function coinsObjet(o, f) {
    const m = matriceObjet(o), l = f.l / 2, h = f.h / 2;
    return [[-l, -h], [l, -h], [l, h], [-l, h]].map((p) => appliquer(m, p));
  }
  /** La boîte de l'objet tourné, dans le cadre. */
  const boiteObjet = (o, f) => boite([{ points: coinsObjet(o, f) }]);
  /** L'objet tient-il dans la zone ? */
  const dansZone = (o, f, z) => { const b = boiteObjet(o, f); return b.x0 >= z.x0 - 1e-9 && b.y0 >= z.y0 - 1e-9 && b.x1 <= z.x1 + 1e-9 && b.y1 <= z.y1 + 1e-9; };

  // des traits mis au centre de leur boîte (ou de « boite »), y retourné s'il le faut
  function centrer(traits, retourner, b = boite(traits)) {
    if (!b) return { traits: [], l: 0, h: 0 };
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    return { traits: traits.map((t) => ({ ...t, points: t.points.map(([x, y]) => [x - cx, retourner ? cy - y : y - cy]) })), l: b.x1 - b.x0, h: b.y1 - b.y0 };
  }
  const compterPoints = (traits) => traits.reduce((n, t) => n + t.points.length, 0);
  function verifierLimites(traits) {
    if (traits.length > LIMITES.traits) throw new Limite('traits');
    if (compterPoints(traits) > LIMITES.points) throw new Limite('points');
  }
  /** La forme d'un SVG lu (lireSvg) : à sa taille réelle, couleurs gardées. */
  const formeSvg = (lu) => centrer(lu.traits, true);
  /** La forme d'un bloc de texte : les lignes tapées, la hauteur des capitales en mm. */
  function formeTexte(chaine, { hauteur = 8, interligne = 1.6, alignement = 'gauche' } = {}) {
    const traits = texte(chaine, { hauteur, interligne, alignement, sansRetour: true }, { x0: 0, y0: -1e6, x1: 1e6, y1: 0 });
    verifierLimites(traits);
    return centrer(traits, false);
  }

  /* Photo ou dessin (PNG, JPEG) en traits. img : { w, h, gris } (un octet par pixel, ligne par ligne, 0 = noir), déjà
     ramenée à 1 000 pixels de côté au plus par la page. */
  const PHOTO_COTE = 100; // mm du plus grand côté, avant l'échelle de l'objet

  // Carrés mobiles : contours fermés des zones plus sombres que le seuil, le point placé où le gris passe le seuil.
  // Les deux coins sombres d'un carré en diagonale restent séparés.
  const CAS = [[], [['L', 'B']], [['B', 'R']], [['L', 'R']], [['T', 'R']], [['L', 'B'], ['T', 'R']], [['T', 'B']], [['T', 'L']],
    [['L', 'T']], [['T', 'B']], [['L', 'T'], ['B', 'R']], [['T', 'R']], [['L', 'R']], [['B', 'R']], [['L', 'B']], []];
  function contours(img, seuil, force = 1, tol = 0.5) {
    const { w, h, gris } = img, W = w + 2, H = h + 2;
    const val = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 255 : gris[y * w + x]); // bord clair : tout se ferme
    const voisin1 = new Int32Array(2 * W * H).fill(-1), voisin2 = new Int32Array(2 * W * H).fill(-1);
    const cleH = (x, y) => 2 * ((y + 1) * W + x + 1), cleV = (x, y) => 2 * ((y + 1) * W + x + 1) + 1;
    const lier = (a, b) => {
      if (voisin1[a] < 0) voisin1[a] = b; else voisin2[a] = b;
      if (voisin1[b] < 0) voisin1[b] = a; else voisin2[b] = a;
    };
    for (let y = -1; y < h; y++) for (let x = -1; x < w; x++) {
      const cas = (val(x, y) < seuil) * 8 + (val(x + 1, y) < seuil) * 4 + (val(x + 1, y + 1) < seuil) * 2 + (val(x, y + 1) < seuil);
      if (cas === 0 || cas === 15) continue;
      const a = { T: cleH(x, y), B: cleH(x, y + 1), L: cleV(x, y), R: cleV(x + 1, y) };
      for (const [p, q] of CAS[cas]) lier(a[p], a[q]);
    }
    const point = (k) => {
      const v = k & 1, c = k >> 1, x = (c % W) - 1, y = Math.floor(c / W) - 1;
      const a = val(x, y), b = v ? val(x, y + 1) : val(x + 1, y), t = a === b ? 0.5 : borner((seuil - 0.5 - a) / (b - a), [0, 1]);
      return v ? [x + 0.5, y + t + 0.5] : [x + t + 0.5, y + 0.5]; // pixels à leur centre
    };
    const vu = new Uint8Array(2 * W * H), traits = [];
    let points = 0;
    for (let k0 = 0; k0 < voisin1.length; k0++) {
      if (voisin1[k0] < 0 || vu[k0]) continue;
      const pts = [];
      let avant = -1, k = k0;
      while (k >= 0 && !vu[k]) {
        vu[k] = 1;
        pts.push(point(k));
        const suite = voisin1[k] !== avant ? voisin1[k] : voisin2[k];
        [avant, k] = [k, suite];
      }
      pts.push(pts[0]);
      const net = simplifier(force > 0 ? lisser(pts, true, Math.max(1, Math.round(3 * force))) : pts, Math.max(0.2, tol)), b = boite([{ points: net }]);
      if (net.length < 4 || (b.x1 - b.x0 < 2 && b.y1 - b.y0 < 2)) continue; // une poussière
      traits.push({ points: net, ferme: true });
      points += net.length;
      if (traits.length > LIMITES.traits) throw new Limite('traits');
      if (points > LIMITES.points) throw new Limite('points');
    }
    return traits;
  }
  // Les points d'une image vont en escalier : une moyenne glissante sur rayon points les lisse, pour que le stylo suive
  // la courbe et pas les marches (les bouts d'une ligne ouverte restent : elle se raccorde à ses voisines)
  function lisser(pts, ferme, rayon = 2) {
    const n = ferme ? pts.length - 1 : pts.length;
    if (n < 5) return pts;
    const sortie = [];
    for (let i = 0; i < n; i++) {
      if (!ferme && (i === 0 || i === n - 1)) { sortie.push(pts[i]); continue; }
      let sx = 0, sy = 0, c = 0;
      for (let k = -rayon; k <= rayon; k++) {
        const j = ferme ? (i + k + n) % n : i + k;
        if (j < 0 || j >= n) continue;
        sx += pts[j][0]; sy += pts[j][1]; c++;
      }
      sortie.push([sx / c, sy / c]);
    }
    if (ferme) sortie.push(sortie[0]);
    return sortie;
  }
  // Douglas-Peucker : les points à moins de tol de la ligne qui les remplace sont ôtés
  function simplifier(pts, tol) {
    if (pts.length < 3) return pts;
    const garder = new Uint8Array(pts.length), pile = [[0, pts.length - 1]];
    garder[0] = garder[pts.length - 1] = 1;
    while (pile.length) {
      const [a, b] = pile.pop();
      let loin = -1, k = -1;
      for (let i = a + 1; i < b; i++) { const d = ecart(pts[i], pts[a], pts[b]); if (d > loin) [loin, k] = [d, i]; }
      if (loin > tol) { garder[k] = 1; pile.push([a, k], [k, b]); }
    }
    return pts.filter((_, i) => garder[i]);
  }
  // Hachures : lignes parallèles (angle en degrés, écart en pixels) là où l'image est plus sombre que le seuil
  function hachures(img, seuil, ecartPx, angle) {
    const { w, h, gris } = img, a = angle * Math.PI / 180, d = [Math.cos(a), Math.sin(a)], n = [-Math.sin(a), Math.cos(a)];
    const R = Math.hypot(w, h) / 2, pas = 0.5, traits = [];
    let points = 0;
    const noir = (x, y) => x >= 0 && y >= 0 && x < w && y < h && gris[Math.floor(y) * w + Math.floor(x)] < seuil;
    for (let k = -Math.floor(R / ecartPx); k <= R / ecartPx; k++) {
      let debut = null, avant = null;
      for (let u = -R; u <= R + pas; u += pas) {
        const p = [w / 2 + n[0] * k * ecartPx + d[0] * u, h / 2 + n[1] * k * ecartPx + d[1] * u], sombre = noir(p[0], p[1]);
        if (sombre && !debut) debut = p;
        if (!sombre && debut) { traits.push({ points: [debut, avant], ferme: false }); debut = null; points += 2; }
        avant = p;
      }
      if (traits.length > LIMITES.traits) throw new Limite('traits');
    }
    return traits.filter((t) => dist(t.points[0], t.points[1]) > 1e-9);
  }
  /* Détourage : le blanc (ou presque) du fond est retiré. Le seuil part de celui d'Otsu (il sépare le mieux le
     clair du sombre), borné pour qu'une page presque vide ne prenne pas son papier pour de l'encre. */
  function seuilAuto(gris) {
    const histo = new Float64Array(256);
    for (const v of gris) histo[v]++;
    let total = gris.length, somme = 0, sommeB = 0, poidsB = 0, meilleur = 0, seuil = 128;
    for (let v = 0; v < 256; v++) somme += v * histo[v];
    for (let v = 0; v < 256; v++) {
      poidsB += histo[v];
      if (!poidsB) continue;
      const poidsF = total - poidsB;
      if (!poidsF) break;
      sommeB += v * histo[v];
      const ecartV = poidsB * poidsF * (sommeB / poidsB - (somme - sommeB) / poidsF) ** 2;
      if (ecartV > meilleur) [meilleur, seuil] = [ecartV, v + 1];
    }
    return borner(seuil, [60, 230]);
  }
  /** La boîte de l'encre (pixels plus sombres que seuil), avec une marge : le fond autour est retiré. null : rien. */
  function boiteEncre(img, seuil, marge = 2) {
    let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
    for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) if (img.gris[y * img.w + x] < seuil) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (x1 < 0) return null;
    return { x: Math.max(0, x0 - marge), y: Math.max(0, y0 - marge), w: Math.min(img.w, x1 + marge + 1) - Math.max(0, x0 - marge), h: Math.min(img.h, y1 + marge + 1) - Math.max(0, y0 - marge) };
  }
  /** L'amincissement de Zhang et Suen : chaque trait d'encre réduit à une ligne d'un pixel, au milieu. Rend le
      squelette (1 = trait), sur l'image bordée d'un pixel blanc (largeur w + 2). */
  // les 8 voisins (N, NE, E, SE, S, SO, O, NO) et ceux qui se touchent entre eux
  const VOISINS = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
  const TOUCHE = VOISINS.map((a) => VOISINS.map((c) => Math.max(Math.abs(a[0] - c[0]), Math.abs(a[1] - c[1])) === 1));
  function unGroupe(presents) {
    const vu = new Set([presents[0]]), pile = [presents[0]];
    while (pile.length) { const a = pile.pop(); for (const c of presents) if (!vu.has(c) && TOUCHE[a][c]) { vu.add(c); pile.push(c); } }
    return vu.size === presents.length;
  }
  const masqueEncre = (img, seuil) => { const m = new Uint8Array(img.w * img.h); for (let i = 0; i < m.length; i++) m[i] = img.gris[i] < seuil ? 1 : 0; return m; };
  const squelette = (img, seuil) => amincir(masqueEncre(img, seuil), img.w, img.h);
  function amincir(m, w, h) {
    const W = w + 2, b = new Uint8Array(W * (h + 2));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b[(y + 1) * W + x + 1] = m[y * w + x];
    const V = [-W, -W + 1, 1, W + 1, W, W - 1, -1, -W - 1]; // p2 à p9, dans le sens des aiguilles d'une montre
    const peut = (i, passe) => {
      const p = V.map((d) => b[i + d]), n = p.reduce((a, v) => a + v, 0);
      if (n < 2 || n > 6) return false;
      let a = 0;
      for (let q = 0; q < 8; q++) if (!p[q] && p[(q + 1) % 8]) a++;
      if (a !== 1) return false;
      const [p2, , p4, , p6, , p8] = p;
      return passe ? !(p2 && p4 && p8) && !(p2 && p6 && p8) : !(p2 && p4 && p6) && !(p4 && p6 && p8);
    };
    const marque = new Uint8Array(b.length);
    let cand = [], passe = 0, vides = 0;
    for (let i = 0; i < b.length; i++) if (b[i] && (!b[i - W] || !b[i + 1] || !b[i + W] || !b[i - 1])) cand.push(i);
    while (vides < 2 && cand.length) {
      const retirer = cand.filter((i) => b[i] && peut(i, passe));
      for (const i of retirer) b[i] = 0;
      // à revoir : les candidats encore là, et l'encre que les pixels retirés viennent de découvrir
      const suite = [];
      for (const i of cand) if (b[i] && !marque[i]) { marque[i] = 1; suite.push(i); }
      for (const i of retirer) for (const d of V) { const j = i + d; if (b[j] && !marque[j]) { marque[j] = 1; suite.push(j); } }
      for (const i of suite) marque[i] = 0;
      vides = retirer.length ? 0 : vides + 1;
      passe ^= 1;
      cand = suite;
    }
    // les marches d'escalier : un pixel en coin (deux voisins à angle droit) dont les voisins restent reliés sans lui
    // est de trop ; il ferait croire à un croisement et couperait la ligne en miettes
    for (let i = 0; i < b.length; i++) {
      if (!b[i]) continue;
      const presents = [0, 1, 2, 3, 4, 5, 6, 7].filter((q) => b[i + V[q]]);
      if (presents.length >= 2 && [[0, 2], [2, 4], [4, 6], [6, 0]].some(([a, c]) => b[i + V[a]] && b[i + V[c]]) && unGroupe(presents)) b[i] = 0;
    }
    return { b, W };
  }
  // Le squelette en lignes : d'un bout ou d'un croisement à l'autre, puis les boucles qui restent
  function lignesDuSquelette({ b, W }) {
    const V = [-W, -W + 1, 1, W + 1, W, W - 1, -1, -W - 1];
    const degre = (i) => V.reduce((a, d) => a + b[i + d], 0), vu = new Uint8Array(b.length), faits = new Set(), lignes = [];
    const pt = (i) => [(i % W) - 1 + 0.5, Math.floor(i / W) - 1 + 0.5];
    const marcher = (depart, premier) => {
      const pts = [pt(depart)];
      let avant = depart, i = premier;
      for (;;) {
        pts.push(pt(i));
        if (degre(i) !== 2 || i === depart) break;
        vu[i] = 1;
        const suite = V.map((d) => i + d).find((j) => b[j] && j !== avant && (!vu[j] || j === depart));
        if (suite === undefined) break;
        [avant, i] = [i, suite];
      }
      return pts;
    };
    for (let n = 0; n < b.length; n++) {
      if (!b[n] || degre(n) === 2) continue;
      for (const d of V) {
        const q = n + d;
        if (!b[q] || vu[q]) continue;
        if (degre(q) !== 2) { const cle = Math.min(n, q) + ':' + Math.max(n, q); if (faits.has(cle)) continue; faits.add(cle); }
        lignes.push(marcher(n, q));
      }
    }
    for (let n = 0; n < b.length; n++) if (b[n] && !vu[n] && degre(n) === 2) {
      vu[n] = 1;
      const suite = V.map((d) => n + d).find((j) => b[j] && !vu[j]);
      if (suite !== undefined) { const pts = marcher(n, suite); pts.push(pts[0]); lignes.push(pts); }
    }
    return lignes;
  }
  function traitsDuSquelette(img, seuil) {
    const traits = [];
    let points = 0;
    for (const l of lignesDuSquelette(squelette(img, seuil))) {
      const boucle = l.length > 3 && l[0][0] === l[l.length - 1][0] && l[0][1] === l[l.length - 1][1];
      const net = simplifier(lisser(l, boucle, 5), 0.8), ferme = boucle; // 57 % des virages dans le bon sens sans lissage, 100 % ainsi
      if (net.reduce((a, p, i) => a + (i ? dist(p, net[i - 1]) : 0), 0) < 2) continue; // un brin de moins de 2 pixels
      traits.push({ points: net, ferme });
      points += net.length;
      if (traits.length > LIMITES.traits) throw new Limite('traits');
      if (points > LIMITES.points) throw new Limite('points');
    }
    return traits;
  }
  /* ---------- Le milieu des traits, net et d'un seul geste (mode « Trait », plan §11) ----------
     L'amincissement brut tremble, fait des barbes, des losanges aux croisements, coupe les lignes, et remplit les zones
     pleines de petits traits. Ici, tout se règle sur e, l'épaisseur des traits de l'image (pixels), mesurée sur elle :
     nettoyer l'encre, tracer les zones pleines par leur tour, amincir, faire un graphe (bouts et croisements), ébarber,
     recoudre, enchaîner à travers les croisements, puis lisser à l'échelle du trait en gardant les angles vifs. */

  // Distance de chaque pixel d'encre (m = 1) au fond le plus proche, exacte (Felzenszwalb et Huttenlocher), en pixels
  function distances(m, w, h) {
    const GRAND = 1e10, n = Math.max(w, h), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
    const g = new Float64Array(w * h);
    for (let i = 0; i < g.length; i++) g[i] = m[i] ? GRAND : 0;
    const une = (longueur, debut, pasI) => {
      for (let q = 0; q < longueur; q++) f[q] = g[debut + q * pasI];
      let k = 0;
      v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
      for (let q = 1; q < longueur; q++) {
        let s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]);
        while (s <= z[k]) { k--; s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]); }
        k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
      }
      k = 0;
      for (let q = 0; q < longueur; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) ** 2 + f[v[k]]; }
      for (let q = 0; q < longueur; q++) g[debut + q * pasI] = d[q];
    };
    for (let x = 0; x < w; x++) une(h, x, w);
    for (let y = 0; y < h; y++) une(w, y * w, 1);
    const r = new Float32Array(w * h);
    for (let i = 0; i < r.length; i++) r[i] = Math.sqrt(g[i]);
    return r;
  }
  // Les composantes des pixels égaux à « valeur » (huit voisins si huit, sinon quatre) : étiquette, surface, bord touché
  function composantes(m, w, h, valeur, huit) {
    const etiquette = new Int32Array(w * h).fill(-1), surfaces = [], bord = [], pile = new Int32Array(w * h);
    for (let i0 = 0; i0 < m.length; i0++) {
      if (m[i0] !== valeur || etiquette[i0] >= 0) continue;
      const id = surfaces.length;
      let haut = 0, n = 0, touche = false;
      pile[haut++] = i0; etiquette[i0] = id;
      while (haut) {
        const i = pile[--haut], x = i % w, y = (i - x) / w;
        n++;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touche = true;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if ((!dx && !dy) || (!huit && dx && dy)) continue;
          const xx = x + dx, yy = y + dy, j = yy * w + xx;
          if (xx >= 0 && yy >= 0 && xx < w && yy < h && m[j] === valeur && etiquette[j] < 0) { etiquette[j] = id; pile[haut++] = j; }
        }
      }
      surfaces.push(n); bord.push(touche);
    }
    return { etiquette, surfaces, bord };
  }
  // dilatation (un voisin d'encre suffit) et érosion (il faut tous les voisins) d'un pixel
  function morpho(m, w, h, dilater) {
    const r = new Uint8Array(m.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let n = 0, t = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; t++; if (xx >= 0 && yy >= 0 && xx < w && yy < h && m[yy * w + xx]) n++; }
      r[y * w + x] = dilater ? (n > 0 ? 1 : 0) : (n === t ? 1 : 0);
    }
    return r;
  }
  // L'épaisseur des traits : deux fois la médiane de la demi-largeur, lue sur leur milieu
  function epaisseurDe(m, w, h, dist) {
    const { b, W } = amincir(m, w, h), demi = [];
    for (let i = 0; i < b.length; i++) if (b[i]) { const x = (i % W) - 1, y = Math.floor(i / W) - 1; demi.push(dist[y * w + x]); }
    if (!demi.length) return 0;
    demi.sort((a, c) => a - c);
    return 2 * demi[demi.length >> 1];
  }
  /** L'épaisseur des traits d'une image, en pixels (0 : pas d'encre). */
  const epaisseurTraits = (img, seuil) => { const m = masqueEncre(img, seuil); return epaisseurDe(m, img.w, img.h, distances(m, img.w, img.h)); };

  // le point à « longueur » de chemin du bout de pts (pris depuis pts[0])
  function pointA(pts, longueur) {
    let reste = longueur;
    for (let i = 1; i < pts.length; i++) {
      const d = dist(pts[i - 1], pts[i]);
      if (d >= reste) { const t = d ? reste / d : 0; return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]; }
      reste -= d;
    }
    return pts[pts.length - 1];
  }
  // la direction d'un chemin quand on part de son début, lue sur « longueur »
  const depart = (pts, longueur) => { const q = pointA(pts, longueur), d = dist(pts[0], q) || 1; return [(q[0] - pts[0][0]) / d, (q[1] - pts[0][1]) / d]; };
  const angleEntre = (a, b) => Math.acos(borner(a[0] * b[0] + a[1] * b[1], [-1, 1])) * 180 / Math.PI;

  // Le graphe du milieu : nœuds (bouts, et croisements regroupés à moins de e/2 en un seul nœud, à leur centre : deux
  // traits épais qui se croisent ont leurs deux points de croisement à moins de e/2 ; deux lignes reliées par un pont,
  // plus loin, gardent chacune le leur et ne se croisent pas) et arêtes
  // (le chemin de pixels entre deux nœuds ; une boucle sans nœud est une arête fermée)
  function graphe({ b, W }, e) {
    const V = [-W, -W + 1, 1, W + 1, W, W - 1, -1, -W - 1];
    const degre = (i) => { let n = 0; for (const d of V) n += b[i + d]; return n; };
    const xy = (i) => [(i % W) - 1 + 0.5, Math.floor(i / W) - 1 + 0.5];
    const noeudDe = new Int32Array(b.length).fill(-1), noeuds = [];
    const croisements = [], bouts = [];
    for (let i = 0; i < b.length; i++) if (b[i]) { const d = degre(i); if (d >= 3) croisements.push(i); else if (d <= 1) bouts.push(i); }
    // regrouper les pixels de croisement proches (grille de cases de e pour ne comparer que les voisins)
    const parent = croisements.map((_, k) => k), racine = (k) => (parent[k] === k ? k : (parent[k] = racine(parent[k])));
    const cases = new Map(), taille = Math.max(1, e);
    croisements.forEach((i, k) => { const [x, y] = xy(i), c = Math.floor(x / taille) + ',' + Math.floor(y / taille); if (!cases.has(c)) cases.set(c, []); cases.get(c).push(k); });
    croisements.forEach((i, k) => {
      const [x, y] = xy(i), cx = Math.floor(x / taille), cy = Math.floor(y / taille);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) for (const k2 of cases.get((cx + dx) + ',' + (cy + dy)) || []) {
        if (k2 <= k) continue;
        const [x2, y2] = xy(croisements[k2]);
        if (Math.hypot(x2 - x, y2 - y) < e / 2) parent[racine(k2)] = racine(k);
      }
    });
    const groupes = new Map();
    croisements.forEach((i, k) => { const r = racine(k); if (!groupes.has(r)) groupes.set(r, []); groupes.get(r).push(i); });
    for (const pixels of groupes.values()) {
      const id = noeuds.length, c = pixels.map(xy);
      noeuds.push({ x: c.reduce((a, p) => a + p[0], 0) / c.length, y: c.reduce((a, p) => a + p[1], 0) / c.length });
      for (const i of pixels) noeudDe[i] = id;
    }
    for (const i of bouts) { const [x, y] = xy(i); noeudDe[i] = noeuds.length; noeuds.push({ x, y }); }
    const aretes = [], vu = new Uint8Array(b.length), paires = new Set();
    const ici = (n) => [noeuds[n].x, noeuds[n].y];
    for (let p = 0; p < b.length; p++) {
      const n = noeudDe[p];
      if (n < 0) continue;
      for (const d of V) {
        const q = p + d;
        if (!b[q] || noeudDe[q] === n) continue;
        if (noeudDe[q] >= 0) { // deux nœuds voisins : une arête courte
          const cle = Math.min(n, noeudDe[q]) + ':' + Math.max(n, noeudDe[q]);
          if (!paires.has(cle)) { paires.add(cle); aretes.push({ a: n, b: noeudDe[q], pts: [ici(n), ici(noeudDe[q])] }); }
          continue;
        }
        if (vu[q]) continue;
        const pts = [ici(n)];
        let avant = p, i = q, fin = -1;
        for (;;) {
          vu[i] = 1;
          pts.push(xy(i));
          const suivants = V.map((dd) => i + dd).filter((j) => b[j] && j !== avant && !vu[j] && (noeudDe[j] !== n || pts.length > 3));
          const vers = suivants.find((j) => noeudDe[j] >= 0) ?? suivants[0];
          if (vers === undefined) break;
          if (noeudDe[vers] >= 0) { fin = noeudDe[vers]; break; }
          [avant, i] = [i, vers];
        }
        if (fin < 0) { fin = noeuds.length; noeuds.push({ x: pts[pts.length - 1][0], y: pts[pts.length - 1][1] }); }
        pts.push(ici(fin));
        aretes.push({ a: n, b: fin, pts });
      }
    }
    // les boucles sans croisement ni bout
    for (let p = 0; p < b.length; p++) {
      if (!b[p] || vu[p] || noeudDe[p] >= 0) continue;
      const pts = [];
      let avant = -1, i = p;
      while (i !== undefined && !vu[i]) {
        vu[i] = 1;
        pts.push(xy(i));
        const ii = i;
        i = V.map((dd) => ii + dd).find((j) => b[j] && j !== avant && !vu[j]);
        avant = ii;
      }
      if (pts.length > 2) { pts.push(pts[0]); aretes.push({ a: -1, b: -1, pts, ferme: true }); }
    }
    return { noeuds, aretes };
  }

  // Ranger le graphe : losanges, boucles parasites, barbes, nœuds de passage
  function ranger(gr, e, demiLargeur, barbes = true) {
    const { noeuds } = gr;
    let aretes = gr.aretes;
    const longueur = (a) => longueurDe(a.pts);
    const fixerBouts = (a) => { if (a.a >= 0) a.pts[0] = [noeuds[a.a].x, noeuds[a.a].y]; if (a.b >= 0) a.pts[a.pts.length - 1] = [noeuds[a.b].x, noeuds[a.b].y]; };
    // 1. deux croisements reliés par moins de 3 e : un seul nœud quand c'est un X vu de près (deux traits qui se croisent
    // en biais, jusqu'à 30°, ont leurs deux points de croisement jusqu'à 2,5 e l'un de l'autre). Signe d'un X : à chacun
    // des deux points, les deux autres branches partent à l'opposé de l'autre point (une fourche, à moins de 60°). Un
    // barreau d'échelle, un pont entre deux lignes, une ligne qui passe ont une branche de travers : ils restent séparés.
    const degreDe = () => { const d = new Int32Array(noeuds.length); for (const a of aretes) { if (a.a >= 0) d[a.a]++; if (a.b >= 0) d[a.b]++; } return d; };
    let deg = degreDe();
    const autour = new Map(); // nœud → [{ arete, dir }] : les branches qui en partent
    for (const a of aretes) for (const debut of [true, false]) {
      const n = debut ? a.a : a.b;
      if (n < 0) continue;
      if (!autour.has(n)) autour.set(n, []);
      autour.get(n).push({ a, dir: depart(debut ? a.pts : [...a.pts].reverse(), 3 * e) });
    }
    const fourche = (n, milieu, versAutre) => (autour.get(n) || []).filter((x) => x.a !== milieu).every((x) => angleEntre(x.dir, [-versAutre[0], -versAutre[1]]) < 60);
    const parent = noeuds.map((_, k) => k), racine = (k) => (parent[k] === k ? k : (parent[k] = racine(parent[k])));
    for (const a of aretes) {
      if (!(a.a >= 0 && a.b >= 0 && a.a !== a.b && deg[a.a] >= 3 && deg[a.b] >= 3 && longueur(a) < 3 * e)) continue;
      const A = noeuds[a.a], B = noeuds[a.b], d = Math.hypot(B.x - A.x, B.y - A.y) || 1, ab = [(B.x - A.x) / d, (B.y - A.y) / d];
      if (fourche(a.a, a, ab) && fourche(a.b, a, [-ab[0], -ab[1]])) { a.mort = true; parent[racine(a.b)] = racine(a.a); }
    }
    const somme = new Map();
    noeuds.forEach((n, k) => { const r = racine(k); if (!somme.has(r)) somme.set(r, [0, 0, 0]); const s2 = somme.get(r); s2[0] += n.x; s2[1] += n.y; s2[2]++; });
    for (const [r, [x, y, c]] of somme) { noeuds[r].x = x / c; noeuds[r].y = y / c; }
    aretes = aretes.filter((a) => !a.mort);
    for (const a of aretes) { if (a.a >= 0) a.a = racine(a.a); if (a.b >= 0) a.b = racine(a.b); fixerBouts(a); }
    // 2. boucles d'un nœud sur lui-même de moins de 4e, et arêtes en double de moins de 4e (on garde la plus courte)
    aretes = aretes.filter((a) => !(a.a >= 0 && a.a === a.b && longueur(a) < 4 * e));
    const doubles = new Map();
    for (const a of aretes) if (a.a >= 0 && a.b >= 0 && a.a !== a.b && longueur(a) < 4 * e) {
      const cle = Math.min(a.a, a.b) + ':' + Math.max(a.a, a.b), autre = doubles.get(cle);
      if (!autre) doubles.set(cle, a); else if (longueur(a) < longueur(autre)) { autre.mort = true; doubles.set(cle, a); } else a.mort = true;
    }
    aretes = aretes.filter((a) => !a.mort);
    // 3. barbes : une branche terminale plus courte que 1,5 fois la largeur locale du trait, ôtée tant qu'il y en a ;
    // un brin isolé plus court que e aussi
    for (let change = barbes; change;) {
      change = false;
      deg = degreDe();
      for (const a of aretes) {
        if (a.ferme) continue;
        const l = longueur(a), da = a.a >= 0 ? deg[a.a] : 0, db = a.b >= 0 ? deg[a.b] : 0;
        const barbe = (da === 1 && db >= 3 && l < 1.5 * 2 * demiLargeur(noeuds[a.b])) || (db === 1 && da >= 3 && l < 1.5 * 2 * demiLargeur(noeuds[a.a]));
        if (barbe || (da <= 1 && db <= 1 && l < e)) { a.mort = true; change = true; if (a.a >= 0) deg[a.a]--; if (a.b >= 0) deg[a.b]--; }
      }
      aretes = aretes.filter((a) => !a.mort);
    }
    return fondre(noeuds, aretes);
  }
  // les nœuds de passage (deux arêtes) disparaissent : leurs deux arêtes n'en font qu'une
  function fondre(noeuds, aretes) {
    for (let change = true; change;) {
      change = false;
      const parNoeud = new Map();
      for (const a of aretes) for (const n of [a.a, a.b]) if (n >= 0) { if (!parNoeud.has(n)) parNoeud.set(n, []); parNoeud.get(n).push(a); }
      for (const [n, liste] of parNoeud) {
        if (liste.length !== 2 || liste[0].mort || liste[1].mort) continue;
        const [u, v] = liste;
        if (u === v) { u.a = u.b = -1; u.ferme = true; change = true; continue; } // une boucle qui ne passait que par lui
        const pu = u.b === n ? u.pts : [...u.pts].reverse(), pv = v.a === n ? v.pts : [...v.pts].reverse();
        u.pts = [...pu, ...pv.slice(1)];
        u.a = u.b === n ? u.a : u.b;
        u.b = v.a === n ? v.b : v.a;
        if (u.a === u.b && u.a >= 0 && parNoeud.get(u.a).length === 2) { u.a = u.b = -1; u.ferme = true; }
        v.mort = true;
        change = true;
        break; // les listes ont changé : on recommence
      }
      aretes = aretes.filter((a) => !a.mort);
    }
    return { noeuds, aretes };
  }
  // Recoudre : deux bouts à moins de 1,5 e qui se prolongent (moins de 30°) sont reliés
  function recoudre(gr, e) {
    const { noeuds } = gr, deg = new Int32Array(noeuds.length);
    for (const a of gr.aretes) { if (a.a >= 0) deg[a.a]++; if (a.b >= 0) deg[a.b]++; }
    const bouts = [];
    for (const a of gr.aretes) for (const [n, pts] of [[a.a, a.pts], [a.b, [...a.pts].reverse()]]) if (n >= 0 && deg[n] === 1) bouts.push({ n, dir: depart(pts, 3 * e) });
    const pris = new Set();
    for (const u of bouts) for (const v of bouts) {
      if (u.n >= v.n || pris.has(u.n) || pris.has(v.n)) continue;
      const A = noeuds[u.n], B = noeuds[v.n], d = Math.hypot(B.x - A.x, B.y - A.y);
      if (d > 1.5 * e || d < 1e-9) continue;
      const ab = [(B.x - A.x) / d, (B.y - A.y) / d];
      // la ligne sort de A vers -u.dir : elle doit filer vers B, et de B vers A
      if (angleEntre([-u.dir[0], -u.dir[1]], ab) < 30 && angleEntre([-v.dir[0], -v.dir[1]], [-ab[0], -ab[1]]) < 30) {
        gr.aretes.push({ a: u.n, b: v.n, pts: [[A.x, A.y], [B.x, B.y]] });
        pris.add(u.n); pris.add(v.n);
      }
    }
    // un bout qui finit à moins de 1,5 e d'une autre ligne, en allant vers elle (moins de 45°), la rejoint : un T
    for (const u of bouts) {
      if (pris.has(u.n)) continue;
      const A = noeuds[u.n], sortie = [-u.dir[0], -u.dir[1]];
      let meilleur = null;
      for (const a of gr.aretes) {
        if (a.a === u.n || a.b === u.n) continue;
        for (let i = 1; i < a.pts.length; i++) {
          const p = a.pts[i - 1], q = a.pts[i], dx = q[0] - p[0], dy = q[1] - p[1], l2 = dx * dx + dy * dy;
          const t = l2 ? borner(((A.x - p[0]) * dx + (A.y - p[1]) * dy) / l2, [0, 1]) : 0, P = [p[0] + t * dx, p[1] + t * dy], d = Math.hypot(P[0] - A.x, P[1] - A.y);
          if (d > 1.5 * e || (meilleur && d >= meilleur.d)) continue;
          if (d > e / 2 && angleEntre(sortie, [(P[0] - A.x) / d, (P[1] - A.y) / d]) > 45) continue;
          meilleur = { a, i, P, d };
        }
      }
      if (!meilleur) continue;
      // la ligne touchée est coupée à cet endroit, qui devient un croisement (un anneau s'y ouvre et s'y referme)
      const { a, i, P } = meilleur, n = noeuds.length;
      noeuds.push({ x: P[0], y: P[1] });
      if (a.a < 0) Object.assign(a, { a: n, b: n, ferme: false, pts: [P, ...a.pts.slice(i, -1), ...a.pts.slice(0, i), P] });
      else {
        gr.aretes.push({ a: n, b: a.b, pts: [P, ...a.pts.slice(i)] });
        a.pts = [...a.pts.slice(0, i), P];
        a.b = n;
      }
      gr.aretes.push({ a: u.n, b: n, pts: [[A.x, A.y], P] });
      pris.add(u.n);
    }
    return fondre(noeuds, gr.aretes);
  }
  // Enchaîner : à chaque croisement, les branches qui se prolongent le mieux (moins de 30°, lu sur 3e) sont appariées ;
  // une longue ligne devient un seul trait à travers ses croisements
  function enchainer({ noeuds, aretes }, e) {
    const bouts = new Map(); // nœud → [{ arete, debut (vrai : l'arête part de ce nœud), dir }]
    for (const a of aretes) for (const debut of [true, false]) {
      const n = debut ? a.a : a.b;
      if (n < 0) continue;
      if (!bouts.has(n)) bouts.set(n, []);
      bouts.get(n).push({ a, debut, dir: depart(debut ? a.pts : [...a.pts].reverse(), 3 * e) });
    }
    const partenaire = new Map(); // « id d'arête:début » → l'autre bout
    const cle = (x) => aretes.indexOf(x.a) + ':' + x.debut;
    for (const liste of bouts.values()) {
      const couples = [];
      for (let i = 0; i < liste.length; i++) for (let j = i + 1; j < liste.length; j++) {
        if (liste[i].a === liste[j].a) continue;
        const ecartAngle = angleEntre(liste[i].dir, [-liste[j].dir[0], -liste[j].dir[1]]);
        if (ecartAngle < 30) couples.push([ecartAngle, i, j]);
      }
      couples.sort((x, y) => x[0] - y[0]);
      const pris = new Set();
      for (const [, i, j] of couples) if (!pris.has(i) && !pris.has(j)) { pris.add(i); pris.add(j); partenaire.set(cle(liste[i]), liste[j]); partenaire.set(cle(liste[j]), liste[i]); }
    }
    // les chaînes : d'un bout sans partenaire, d'arête en arête par les partenaires
    const faite = new Set(), chaines = [];
    // une chaîne garde ses nœuds : ceux de ses bouts, et ceux qu'elle traverse (pour y reposer les branches, voir traitsAuMilieu)
    const suivre = (a0, debut0) => {
      let pts = [], a = a0, debut = debut0, ferme = false;
      const traverse = new Set();
      for (;;) {
        faite.add(a);
        const p = debut ? a.pts : [...a.pts].reverse();
        pts = pts.length ? [...pts, ...p.slice(1)] : [...p];
        const suite = partenaire.get(aretes.indexOf(a) + ':' + !debut);
        if (!suite) break;
        traverse.add(debut ? a.b : a.a);
        if (faite.has(suite.a)) { ferme = suite.a === a0; break; }
        [a, debut] = [suite.a, suite.debut];
      }
      chaines.push({ pts, ferme: ferme || a0.ferme, bouts: ferme || a0.ferme ? [] : [debut0 ? a0.a : a0.b, debut ? a.b : a.a], traverse });
    };
    for (const a of aretes) {
      if (faite.has(a)) continue;
      if (a.ferme) { faite.add(a); chaines.push({ pts: a.pts, ferme: true, bouts: [], traverse: new Set() }); continue; }
      // départ d'un bout libre si possible, pour ne pas couper une chaîne en deux
      if (!partenaire.has(aretes.indexOf(a) + ':true')) suivre(a, true);
      else if (!partenaire.has(aretes.indexOf(a) + ':false')) suivre(a, false);
    }
    for (const a of aretes) if (!faite.has(a)) suivre(a, true); // ce qui reste tourne en rond
    return chaines;
  }
  // Rééchantillonner à pas régulier
  function reechantillonner(pts, pas) {
    const r = [pts[0]];
    let reste = pas;
    for (let i = 1; i < pts.length; i++) {
      let a = pts[i - 1];
      const b = pts[i];
      let d = dist(a, b);
      while (d >= reste) {
        const t = reste / d, q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        r.push(q);
        a = q; d -= reste; reste = pas;
      }
      reste -= d;
    }
    if (dist(r[r.length - 1], pts[pts.length - 1]) > 1e-9) r.push(pts[pts.length - 1]);
    return r;
  }
  // Lisser un trait à l'échelle e : rééchantillonné (e/2), coupé à ses angles vifs (plus de 50° sur 2e), chaque morceau
  // lissé par une gaussienne d'écart-type e, ses bouts tenus
  function lisserTrait(pts, ferme, e) {
    const pas = Math.max(0.5, e / 2), q = reechantillonner(pts, pas), n = q.length;
    if (n < 5) return pts;
    const m = Math.max(1, Math.round(2 * e / pas)), virage = (i) => {
      const a = q[ferme ? (i - m + n - 1) % (n - 1) : Math.max(0, i - m)], c = q[ferme ? (i + m) % (n - 1) : Math.min(n - 1, i + m)], b = q[i];
      const u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]], lu = Math.hypot(...u) || 1, lv = Math.hypot(...v) || 1;
      return angleEntre([u[0] / lu, u[1] / lu], [v[0] / lv, v[1] / lv]);
    };
    const fixes = new Set(ferme ? [] : [0, n - 1]);
    const angles = q.map((_, i) => (ferme || (i > 0 && i < n - 1) ? virage(i) : 0));
    for (let i = 0; i < n; i++) if (angles[i] > 50 && angles.slice(Math.max(0, i - m), i + m + 1).every((v, k, l) => v <= angles[i] || k === i - Math.max(0, i - m))) fixes.add(i);
    const sigma = e / pas, rayon = Math.ceil(2.5 * sigma), poids = Array.from({ length: 2 * rayon + 1 }, (_, k) => Math.exp(-((k - rayon) ** 2) / (2 * sigma * sigma)));
    const sortie = q.map((p, i) => {
      if (fixes.has(i)) return p;
      // la gaussienne ne passe pas un point tenu
      let sx = 0, sy = 0, sw = 0;
      for (let k = -rayon; k <= rayon; k++) {
        let j = i + k;
        if (ferme) j = ((j % (n - 1)) + (n - 1)) % (n - 1); else if (j < 0 || j >= n) continue;
        const entre = [...fixes].some((f) => (k > 0 ? f > i && f < i + k : f < i && f > i + k) || (ferme && f === j && k !== 0));
        if (entre && !fixes.has(j)) continue;
        sx += q[j][0] * poids[k + rayon]; sy += q[j][1] * poids[k + rayon]; sw += poids[k + rayon];
      }
      return [sx / sw, sy / sw];
    });
    if (ferme) sortie[n - 1] = sortie[0];
    return sortie;
  }
  /** Le milieu des traits d'une image (px), net et d'un seul geste. k : mm par pixel (pour simplifier à 0,05 mm). */
  // options : lissage (0 : aucun ; 50 : d'origine, une gaussienne de largeur e ; 100 : deux fois plus doux), barbes (vrai :
  // retirées), precision (mm sur la feuille : écart permis entre le trait lissé et les segments qui le tracent)
  function traitsAuMilieu(img, seuil, k = 0.1, { lissage = 50, barbes = true, precision = REGLAGES_TRACE.precision } = {}) {
    const { w, h } = img;
    let m = masqueEncre(img, seuil);
    const e0 = epaisseurDe(m, w, h, distances(m, w, h));
    if (!e0) return [];
    const e = Math.max(2, e0);
    // 1. nettoyer : trous blancs plus petits que e × e bouchés, taches plus petites que e × e / 4 ôtées
    const trous = composantes(m, w, h, 0, false);
    for (let i = 0; i < m.length; i++) { const c = trous.etiquette[i]; if (c >= 0 && !trous.bord[c] && trous.surfaces[c] < e * e) m[i] = 1; }
    const taches = composantes(m, w, h, 1, true);
    for (let i = 0; i < m.length; i++) { const c = taches.etiquette[i]; if (c >= 0 && taches.surfaces[c] < e * e / 4) m[i] = 0; }
    // bord adouci (fermeture puis ouverture d'un pixel) : seulement si les traits passent 6 px, sinon ils casseraient
    if (e >= 6) m = morpho(morpho(morpho(morpho(m, w, h, true), w, h, false), w, h, false), w, h, true);
    const dist2 = distances(m, w, h), demi = epaisseurDe(m, w, h, dist2) / 2 || e / 2;
    // 2. zones pleines : là où la demi-largeur passe 3 fois celle des traits, sur plus de e × e : tracées par leur tour
    const coeur = new Uint8Array(m.length);
    for (let i = 0; i < m.length; i++) coeur[i] = dist2[i] > 3 * demi ? 1 : 0;
    const cc = composantes(coeur, w, h, 1, true);
    let zones = null;
    if (cc.surfaces.some((s2) => s2 >= e * e)) {
      for (let i = 0; i < coeur.length; i++) coeur[i] = cc.etiquette[i] >= 0 && cc.surfaces[cc.etiquette[i]] >= e * e ? 1 : 0;
      const loin = distances(coeur.map((v) => 1 - v), w, h); // distance au cœur le plus proche
      zones = new Uint8Array(m.length);
      for (let i = 0; i < m.length; i++) if (m[i] && loin[i] <= 3 * demi + 1) { zones[i] = 1; m[i] = 0; }
    }
    // 3. amincir, graphe, ranger, recoudre, enchaîner, lisser
    const demiLargeur = (n) => dist2[Math.min(h - 1, Math.max(0, Math.floor(n.y))) * w + Math.min(w - 1, Math.max(0, Math.floor(n.x)))] || demi;
    const gr = recoudre(ranger(graphe(amincir(m, w, h), e), e, demiLargeur, barbes), e);
    const tol = Math.max(0.2, precision / k), force = borner(Number(lissage), BORNES.lissage) / 50, traits = [];
    let points = 0;
    const chaines = enchainer(gr, e);
    for (const c of chaines) c.lisse = force > 0 ? lisserTrait(c.pts, c.ferme, e * force) : c.pts;
    // une branche qui s'arrête à un croisement que traverse une autre ligne : son bout est reposé sur cette ligne lissée
    // (le lissage l'écarte un peu du croisement ; sans cela, un T restait ouvert d'un demi-millimètre)
    for (const c of chaines) c.bouts.forEach((n, cote) => {
      if (n < 0) return;
      const i = cote ? c.lisse.length - 1 : 0, A = c.lisse[i];
      let meilleur = null, d = Infinity;
      for (const o of chaines) {
        if (o === c || !o.traverse.has(n)) continue;
        for (let j = 1; j < o.lisse.length; j++) {
          const p = o.lisse[j - 1], q = o.lisse[j], dx = q[0] - p[0], dy = q[1] - p[1], l2 = dx * dx + dy * dy;
          const t = l2 ? borner(((A[0] - p[0]) * dx + (A[1] - p[1]) * dy) / l2, [0, 1]) : 0, P = [p[0] + t * dx, p[1] + t * dy], dd = Math.hypot(P[0] - A[0], P[1] - A[1]);
          if (dd < d) [d, meilleur] = [dd, P];
        }
      }
      if (!meilleur || d >= e) return;
      // le décalage, entier au bout, s'éteint sur 2 e : la branche arrive en douceur
      const D = [meilleur[0] - A[0], meilleur[1] - A[1]], pas = cote ? -1 : 1, l = (c.lisse = [...c.lisse]);
      for (let j = i, s = 0; j >= 0 && j < l.length && s < 2 * e; j += pas) {
        if (j !== i) s += Math.hypot(l[j][0] - l[j - pas][0], l[j][1] - l[j - pas][1]);
        const f = Math.max(0, 1 - s / (2 * e));
        l[j] = [l[j][0] + D[0] * f, l[j][1] + D[1] * f];
      }
    });
    for (const c of chaines) {
      const net = simplifier(c.lisse, tol);
      if (longueurDe(net) < Math.max(2, e / 2)) continue;
      traits.push({ points: net, ferme: c.ferme && net.length > 2 });
      points += net.length;
      if (traits.length > LIMITES.traits) throw new Limite('traits');
      if (points > LIMITES.points) throw new Limite('points');
    }
    if (zones) for (const t of contours({ w, h, gris: zones.map((v) => (v ? 0 : 255)) }, 128)) {
      traits.push(t);
      if (traits.length > LIMITES.traits) throw new Limite('traits');
    }
    return traits;
  }

  /** La façon de tracer une image, choisie d'après l'épaisseur moyenne de son encre (surface ÷ longueur du milieu) :
      un dessin au trait (traits de 3 % de l'image au plus, 3 mm à la taille d'origine) est tracé par son milieu
      (« trait »), des formes pleines par leur tour (« contours »). */
  function modeAuto(img, seuil) {
    let encre = 0;
    for (const v of img.gris) if (v < seuil) encre++;
    const { b } = squelette(img, seuil), milieu = b.reduce((a, v) => a + v, 0);
    if (!milieu) return 'contours';
    const epaisseur = encre / milieu * PHOTO_COTE / Math.max(img.w, img.h);
    return epaisseur <= 3 ? 'trait' : 'contours';
  }
  /** La forme d'une image : { mode: trait, contours ou hachures (auto : choisi par modeAuto), seuil (0 à 255 : plus clair,
      c'est du fond), ecart (mm sur la feuille), angle des hachures (degrés) }, pour un objet d'échelle « echelle ».
      Son cadre est celui de l'image. Rend aussi le mode retenu. */
  // La précision vaut sur la feuille : les traits sont simplifiés pour la plus grande échelle de leur palier
  // (plafondEchelle), refaits seulement quand l'objet change de palier.
  /** Un SVG presque tout en formes pleines (un dessin vectorisé : chaque trait est une forme fine) : son contour passerait
      des deux côtés de chaque trait ; il est tracé comme une image, au milieu. seuil : la part des points, en %. */
  function vectorise(traits, seuil = REGLAGES_TRACE.vectorise) {
    const n = (l) => l.reduce((a, t) => a + t.points.length, 0), tout = n(traits);
    return tout > 0 && n(traits.filter((t) => t.plein)) >= borner(Number(seuil) || REGLAGES_TRACE.vectorise, BORNES.vectorise) / 100 * tout;
  }
  /** Le palier d'échelle d'une image : la puissance de 2 juste au-dessus (0,8 → 1 ; 1,1 → 2). */
  const plafondEchelle = (e) => 2 ** Math.ceil(Math.log2(Math.max(1 / 64, Number(e) || 1)));
  function formePhoto(img, { mode = 'auto', seuil = 128, ecart = 1, angleHachures = 45, lissage = REGLAGES_TRACE.lissage, barbes = true, precision = REGLAGES_TRACE.precision } = {}, echelle = 1) {
    if (!(img.w > 0 && img.h > 0)) return { traits: [], l: 0, h: 0, mode };
    const k = PHOTO_COTE / Math.max(img.w, img.h), s = borner(Number(seuil) || 128, [1, 255]); // mm par pixel, avant l'échelle
    const retenu = mode === 'auto' ? modeAuto(img, s) : mode, kf = k * plafondEchelle(echelle), p = borner(Number(precision) || REGLAGES_TRACE.precision, BORNES.precision);
    const traits = retenu === 'hachures' ? hachures(img, s, Math.max(0.5, borner(Number(ecart) || 1, [0.3, 10]) / echelle / k), Number(angleHachures) || 0)
      : retenu === 'trait' ? traitsAuMilieu(img, s, kf, { lissage, barbes, precision: p }) : contours(img, s, borner(Number(lissage), BORNES.lissage) / 50, p / kf);
    const enMm = traits.map((t) => ({ ...t, points: t.points.map(([x, y]) => [x * k, y * k]) }));
    return { ...centrer(enMm, true, { x0: 0, y0: 0, x1: img.w * k, y1: img.h * k }), mode: retenu };
  }

  /** Tout le tracé de la feuille, sans DOM : appelé par le fil de calcul (stylo-calcul.js) ou, sans lui, par la page.
      entree : orientation, objets (de l'éditeur, dans l'ordre des calques), attribution (couleur d'un SVG → id du
      stylo), stylos ({ id, nom, couleur, profil, vitesse, levee, appui, attente }), genere_par ; formes : id de
      l'objet → sa forme. Rend { resultat (celui de fichier), coupe, trop } ; trop : plus de points que LIMITES.points
      sur toute la feuille (rien n'est calculé). */
  function composer({ orientation, objets = [], attribution = {}, stylos, genere_par, reglages: rf, marges: mf }, formes) {
    const z = cadre(orientation, mf).zone, traits = [], ids = stylos.map((s) => s.id);
    const stylo = (id) => (ids.includes(id) ? id : ids[0]);
    let points = 0;
    for (const o of objets) {
      const f = formes.get(o.id);
      if (o.cache || !f) continue;
      const m = matriceObjet(o);
      for (const t of f.traits) {
        traits.push({ points: t.points.map((p) => appliquer(m, p)), ferme: t.ferme, stylo: stylo(o.type === 'svg' ? attribution[t.couleur] : o.stylo) });
        points += t.points.length;
      }
    }
    if (points > LIMITES.points) return { resultat: null, coupe: false, trop: true };
    const { traits: dedans, coupe } = couper(traits, z), par = new Map(ids.map((id) => [id, []]));
    for (const x of dedans) par.get(x.stylo).push({ points: x.points.map((q) => versFeuille(orientation, q)), ferme: x.ferme });
    const images = objets.filter((o) => o.type === 'photo' && !o.cache && formes.has(o.id))
      .map((o) => ({ mode: formes.get(o.id).mode || o.mode, seuil: o.seuil, lissage: o.lissage, barbes: o.barbes, ecart: o.ecart, angleHachures: o.angleHachures }));
    return { resultat: fichier({ orientation, genere_par, stylos: stylos.map((s) => ({ ...s, traits: par.get(s.id) })), reglages: rf, marges: mf, images }), coupe, trop: false };
  }

  /* ---------- Projet (.pfstylo, et l'état gardé dans la page) ---------- */
  const PROJET_VERSION = 1;
  /** Un projet relu (fichier ou état gardé), vérifié : JSON, format, version, objets et stylos bien formés. Rend le
      projet, ou lève une Error dont le message dit pourquoi (« format », « version », « contenu »). */
  function lireProjet(texteProjet) {
    let p;
    try { p = typeof texteProjet === 'string' ? JSON.parse(texteProjet) : texteProjet; } catch { throw new Error('format'); }
    if (!p || p.format !== 'pfstylo') throw new Error('format');
    if (p.version !== PROJET_VERSION) throw new Error('version');
    const nombre = (v) => Number.isFinite(v);
    const okObjet = (o) => o && ['texte', 'svg', 'photo'].includes(o.type) && nombre(o.id) && nombre(o.x) && nombre(o.y) && nombre(o.echelle) && o.echelle > 0 && nombre(o.angle)
      && (o.type === 'texte' ? typeof o.texte === 'string' : typeof o.contenu === 'string' && p.contenus && typeof p.contenus[o.contenu] === 'object');
    const okStylo = (s) => s && nombre(s.id) && typeof s.nom === 'string' && /^[0-9A-F]{6}$/i.test(s.couleur);
    if (!Array.isArray(p.objets) || !p.objets.every(okObjet) || !Array.isArray(p.stylos) || !p.stylos.length || p.stylos.length > STYLOS_MAX || !p.stylos.every(okStylo)) throw new Error('contenu');
    return { ...p, orientation: p.orientation === 'paysage' ? 'paysage' : 'portrait', attribution: p.attribution && typeof p.attribution === 'object' ? p.attribution : {}, contenus: p.contenus || {} };
  }

  // Une ligne de commentaire par réglage utilisé, après les lignes du contrat : on sait avec quoi un tracé a été fait.
  // Le firmware ne les lit pas (contrat §1.3 : il ne lit que les codes M).
  function lignesReglages(rt, rf, plan, m, images) {
    const l = (nom, v) => `; reglage_${nom} = ${v}`, oui = (b) => (b ? 'oui' : 'non');
    return [
      l('profil_trace', nomPropre(rf.profilNom || rt.allure, 0)), l('allure', rt.allure), l('raccord', oui(rt.raccord)), l('distance_raccord_pointes', f2(rt.distanceRaccord)),
      l('trait_minimal_pointes', f2(rt.traitMinimal)), l('precision_mm', f2(rt.precision)), l('ordre', rt.ordre === 'dessin' ? 'dessin' : 'plus_court_chemin'),
      l('marge_bords_mm', f2(m.bords)), l('marge_haut_mm', f2(m.haut)),
      ...plan.flatMap((s, i) => {
        const k = `stylo_${i + 1}_`;
        return [l(k + 'profil', s.profilNom), l(k + 'vitesse_mm_s', s.vitesse), l(k + 'vitesse_stylo_leve_mm_s', s.trajet), l(k + 'vitesse_pose_mm_s', s.z),
          l(k + 'levee_mm', f2(s.levee)), l(k + 'appui_mm', f2(s.appui)), l(k + 'attente_ms', s.attente), l(k + 'largeur_pointe_mm', f2(s.largeur)),
          l(k + 'pression_g', s.pression ?? 'celle_de_l_ecran')];
      }),
      ...images.flatMap((g, i) => {
        const k = `image_${i + 1}_`;
        return [l(k + 'mode', g.mode), l(k + 'clair', g.seuil), ...(g.mode === 'hachures' ? [l(k + 'hachures_ecart_mm', f2(g.ecart)), l(k + 'hachures_angle_deg', g.angleHachures)]
          : [l(k + 'lissage', g.lissage ?? REGLAGES_TRACE.lissage), ...(g.mode === 'trait' ? [l(k + 'retirer_barbes', oui(g.barbes !== false))] : [])])];
      }),
    ];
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
    FEUILLE, ZONE, MARGE, MARGE_HAUT, MARGES, PROFILS, PRESSIONS, BORNES, PLAFONDS, PRESSION, ALLURES, allure, raccorder, lisser, REGLAGES_TRACE, reglagesTrace,
    profilTrace, marges, zoneDe, plafondEchelle, simplifier, vectorise, ecartSegment: ecart, STYLOS_MAX, STYLO_FIRMWARE_MIN, Z_MIN, Z_MAX, F_TRAJET, F_Z, LIMITES, Limite, composer,
    matriceObjet, coinsObjet, boiteObjet, dansZone, formeSvg, formeTexte, formePhoto, contours, hachures, simplifier, lireProjet, PROJET_VERSION, PHOTO_COTE,
    seuilAuto, boiteEncre, squelette, modeAuto, epaisseurTraits, distances, traitsAuMilieu,
    mul, appliquer, lireTransform, enMm, matriceDocument, analyserD, aplatir, hex, lireSvg,
    cadre, versFeuille, boite, placer, couper, texte, largeurTexte, trier, reglages, dureeSlicer, fichier, firmwareStylo,
  };
})();
