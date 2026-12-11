/* Module StyloCouleurs de l’onglet Stylo : plusieurs couleurs dans une image, et le choix des stylos. Chantier B, plan
   « PLAN_2026-12-11_printforge_atelier.md » §6 (B4). Sans DOM : page et fil de calcul (stylo-calcul.js) ; se sert de
   StyloGeo.hex à l’appel.

   API (une couleur : 'RRGGBB', majuscules, sans dièse ; '#' et 3 chiffres acceptés en entrée) :
   - lab(hex) → [L, a, b] : la couleur dans l’espace CIELAB (blanc D65) ; L de 0 (noir) à 100 (blanc).
   - deltaE(a, b) → l’écart CIEDE2000 entre deux couleurs (hex ou [L, a, b]) : 1, à peine visible ; plus de 10, nettement
     différentes.
   - plusProche(hex, stylos) → l’id du stylo dont la couleur est la plus proche (deltaE) ; stylos : [{ id, couleur }] ;
     null s’il n’y en a pas.
   - ordreClairFonce(stylos) → les ids, du plus clair au plus foncé (L) : les encres claires d’abord, la noire en dernier.
   - gris(img) → { w, h, gris } : une image en couleurs en niveaux de gris (comme la page : 0,299 R + 0,587 V + 0,114 B, la
     transparence lue comme du blanc) ; une image grise est rendue telle quelle. mmParPx est gardé.
   - separer(img, { n: 'auto' | 2…8, papier: true }) → { couleurs: [{ hex, part }], papier: { hex, part } | null,
     couches: [{ hex, part, img: { w, h, gris } }] } :
     k-moyennes dans l’espace Lab (déterministes : même image, même résultat), puis les mélanges du bord des formes et les
     couleurs presque pareilles fondus, les petites taches rendues à leurs voisines. papier : la couleur claire et peu
     colorée qui touche le plus le bord de l’image, écartée (pas de couche) ; papier: false la garde. n : le nombre de
     couleurs tracées (sans le papier) ; 'auto' : trouvé d’après l’image (8 au plus). part : la part de l’image (0 → 1).
     Couches et couleurs rangées du plus clair au plus foncé ; img.gris : 0 là où est la couleur, 255 ailleurs (ce qui
     est caché par une forme du dessus n’y est pas). img : { w, h, rgba } (ou { w, h, gris }) ; plus de 1 000 px de
     côté, elle est d’abord réduite à 1 000 px (moyenne) : les couches ont cette taille (img.w, img.h de chaque couche).
     Résultat gardé pour la même image et les mêmes options.
   - cmjn(img) → { couches: [{ hex, nom: [fr, en], angle, part, img: { w, h, gris } }] } : cyan, magenta, jaune, noir
     (le noir prend tout le gris : la photo ne s’assombrit pas en brun) ; img.gris : 0 = pleine encre ; angle : celui des
     hachures conseillé (15°, 75°, 0°, 45°). Résultat gardé pour la même image.
   - REGLAGES : le schéma (plan §4) des réglages « Plusieurs couleurs » d’une image : nbCouleurs ('auto' ou 2 à 8) et
     papier (case). Les réglages de chaque couche : voir StyloGeo.formePhoto (mode 'couleurs' ou 'cmjn').
   Une image en couleurs : { w, h, rgba: Uint8ClampedArray } (4 octets par pixel, ligne par ligne). */
(() => {
  'use strict';
  const borner = (v, a, b) => Math.min(b, Math.max(a, v));
  const normal = (c) => (globalThis.StyloGeo ? globalThis.StyloGeo.hex(c) : String(c).replace('#', '').toUpperCase()) || '000000';
  const versHex = (r, g, b) => [r, g, b].map((v) => Math.round(borner(v, 0, 255)).toString(16).padStart(2, '0')).join('').toUpperCase();

  /* ---------- Lab et CIEDE2000 ---------- */
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  // sRGB (0 → 255) vers Lab, blanc D65
  function labRvb(r, g, b) {
    const R = lin(r / 255), V = lin(g / 255), B = lin(b / 255);
    const fx = f((0.4124564 * R + 0.3575761 * V + 0.1804375 * B) / 0.95047);
    const fy = f(0.2126729 * R + 0.7151522 * V + 0.0721750 * B);
    const fz = f((0.0193339 * R + 0.1191920 * V + 0.9503041 * B) / 1.08883);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }
  const rvb = (hex) => { const h = normal(hex); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
  const lab = (hex) => labRvb(...rvb(hex));

  /** CIEDE2000 (Sharma, Wu et Dalal, 2005), kL = kC = kH = 1. */
  function deltaE(c1, c2) {
    const [L1, a1, b1] = Array.isArray(c1) ? c1 : lab(c1), [L2, a2, b2] = Array.isArray(c2) ? c2 : lab(c2);
    const deg = Math.PI / 180, C7 = ((Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2) ** 7;
    const G = 0.5 * (1 - Math.sqrt(C7 / (C7 + 25 ** 7)));
    const a1p = (1 + G) * a1, a2p = (1 + G) * a2, C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
    const teinte = (b, a) => (b === 0 && a === 0 ? 0 : (Math.atan2(b, a) / deg + 360) % 360);
    const h1 = teinte(b1, a1p), h2 = teinte(b2, a2p), produit = C1p * C2p;
    let dh = 0, hm = h1 + h2;
    if (produit) {
      dh = h2 - h1;
      if (dh > 180) dh -= 360; else if (dh < -180) dh += 360;
      hm = Math.abs(h1 - h2) <= 180 ? (h1 + h2) / 2 : (h1 + h2 < 360 ? (h1 + h2 + 360) / 2 : (h1 + h2 - 360) / 2);
    }
    const dL = L2 - L1, dC = C2p - C1p, dH = 2 * Math.sqrt(produit) * Math.sin(dh * deg / 2);
    const Lm = (L1 + L2) / 2, Cm7 = ((C1p + C2p) / 2) ** 7, Cm = (C1p + C2p) / 2;
    const T = 1 - 0.17 * Math.cos((hm - 30) * deg) + 0.24 * Math.cos(2 * hm * deg) + 0.32 * Math.cos((3 * hm + 6) * deg) - 0.20 * Math.cos((4 * hm - 63) * deg);
    const SL = 1 + 0.015 * (Lm - 50) ** 2 / Math.sqrt(20 + (Lm - 50) ** 2), SC = 1 + 0.045 * Cm, SH = 1 + 0.015 * Cm * T;
    const RT = -2 * Math.sqrt(Cm7 / (Cm7 + 25 ** 7)) * Math.sin(60 * Math.exp(-(((hm - 275) / 25) ** 2)) * deg);
    return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH));
  }

  function plusProche(hex, stylos) {
    let meilleur = null, d = Infinity;
    for (const s of stylos || []) { const e = deltaE(hex, s.couleur); if (e < d) [d, meilleur] = [e, s.id]; }
    return meilleur;
  }
  const ordreClairFonce = (stylos) => (stylos || []).map((s, i) => [lab(s.couleur)[0], i, s.id]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((x) => x[2]);

  /* ---------- Images ---------- */
  // les octets R, V, B d'un pixel, la transparence posée sur du blanc
  const lecteur = (img) => (img.rgba
    ? (i, o) => { const d = img.rgba, a = d[4 * i + 3] / 255; o[0] = d[4 * i] * a + 255 * (1 - a); o[1] = d[4 * i + 1] * a + 255 * (1 - a); o[2] = d[4 * i + 2] * a + 255 * (1 - a); }
    : (i, o) => { o[0] = o[1] = o[2] = img.gris[i]; });
  const gardes = new WeakMap(); // image → { clé → résultat } : rien n'est refait pour la même image
  function garde(img, cle, calcul) {
    if (!gardes.has(img)) gardes.set(img, new Map());
    const m = gardes.get(img);
    if (!m.has(cle)) m.set(cle, calcul());
    return m.get(cle);
  }

  function gris(img) {
    if (!img.rgba) return img;
    return garde(img, 'gris', () => {
      const n = img.w * img.h, g = new Uint8Array(n), o = [0, 0, 0], lire = lecteur(img);
      for (let i = 0; i < n; i++) { lire(i, o); g[i] = Math.round(0.299 * o[0] + 0.587 * o[1] + 0.114 * o[2]); }
      return img.mmParPx ? { w: img.w, h: img.h, gris: g, mmParPx: img.mmParPx } : { w: img.w, h: img.h, gris: g };
    });
  }

  // k-moyennes pondérées sur des couleurs Lab (labs : 3 nombres par couleur ; poids : le nombre de pixels). Départ
  // déterministe : la couleur la plus présente, puis tour à tour celle qui pèse le plus loin des centres déjà pris.
  function kMoyennes(labs, poids, K) {
    const m = poids.length, centres = [], loin = new Float64Array(m).fill(Infinity), etiquette = new Int32Array(m);
    const d2 = (i, c) => (labs[3 * i] - c[0]) ** 2 + (labs[3 * i + 1] - c[1]) ** 2 + (labs[3 * i + 2] - c[2]) ** 2;
    let choix = 0;
    for (let i = 1; i < m; i++) if (poids[i] > poids[choix]) choix = i;
    while (centres.length < K) {
      const c = [labs[3 * choix], labs[3 * choix + 1], labs[3 * choix + 2]];
      centres.push(c);
      let meilleur = 0;
      choix = -1;
      for (let i = 0; i < m; i++) { loin[i] = Math.min(loin[i], d2(i, c)); const v = poids[i] * loin[i]; if (v > meilleur) [meilleur, choix] = [v, i]; }
      if (choix < 0) break; // moins de couleurs que K
    }
    for (let tour = 0; tour < 40; tour++) {
      let change = 0;
      for (let i = 0; i < m; i++) {
        let e = 0, d = Infinity;
        for (let k = 0; k < centres.length; k++) { const x = d2(i, centres[k]); if (x < d) [d, e] = [x, k]; }
        if (etiquette[i] !== e) { etiquette[i] = e; change++; }
      }
      if (tour && !change) break;
      const s = centres.map(() => [0, 0, 0, 0]);
      for (let i = 0; i < m; i++) { const t = s[etiquette[i]], p = poids[i]; t[0] += p * labs[3 * i]; t[1] += p * labs[3 * i + 1]; t[2] += p * labs[3 * i + 2]; t[3] += p; }
      s.forEach((t, k) => { if (t[3]) centres[k] = [t[0] / t[3], t[1] / t[3], t[2] / t[3]]; });
    }
    return { centres, etiquette };
  }

  /* Séparer les couleurs. Les pixels sont d'abord rangés par couleur à 6 bits par composante (262 144 cases) : les
     k-moyennes travaillent sur les couleurs présentes, pesées par leur nombre de pixels, puis chaque pixel prend la
     couleur de sa case (rapide même pour 2 500 000 pixels). */
  function separer(img, { n = 'auto', papier = true } = {}) {
    const voulu = n === 'auto' || n == null || n === '' ? 'auto' : borner(Math.round(Number(n)) || 2, 2, 8);
    return garde(img, `separer|${voulu}|${papier !== false}`, () => separation(reduite(img), voulu, papier !== false));
  }
  // Plus de 1 000 px de côté : l'image est réduite (moyenne des pixels) avant d'être séparée ; ses couches ont cette taille
  // (le tracé d'une couche de 2 500 000 pixels prendrait des secondes ; 0,1 mm par pixel suffit à la feuille)
  function reduite(img, cote = 1000) {
    const f = Math.max(img.w, img.h) / cote;
    if (f <= 1) return img;
    const W = Math.max(1, Math.round(img.w / f)), H = Math.max(1, Math.round(img.h / f)), lire = lecteur(img), o = [0, 0, 0], s = new Float64Array(4 * W * H), d = new Uint8ClampedArray(4 * W * H);
    for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
      const j = 4 * (Math.min(H - 1, Math.floor(y * H / img.h)) * W + Math.min(W - 1, Math.floor(x * W / img.w)));
      lire(y * img.w + x, o);
      s[j] += o[0]; s[j + 1] += o[1]; s[j + 2] += o[2]; s[j + 3]++;
    }
    for (let j = 0; j < s.length; j += 4) d.set([s[j] / s[j + 3], s[j + 1] / s[j + 3], s[j + 2] / s[j + 3], 255], j);
    return { w: W, h: H, rgba: d };
  }
  function separation(img, voulu, avecPapier) {
    const { w, h } = img, N = w * h, lire = lecteur(img), o = [0, 0, 0];
    const caseDe = new Int32Array(N), compte = new Float64Array(1 << 18), bord = new Float64Array(1 << 18);
    for (let i = 0; i < N; i++) {
      lire(i, o);
      const q = (Math.round(o[0]) >> 2) << 12 | (Math.round(o[1]) >> 2) << 6 | (Math.round(o[2]) >> 2);
      caseDe[i] = q; compte[q]++;
      const x = i % w, y = (i - x) / w;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) bord[q]++;
    }
    const presentes = [];
    for (let q = 0; q < compte.length; q++) if (compte[q]) presentes.push(q);
    const m = presentes.length, labs = new Float64Array(3 * m), poids = new Float64Array(m);
    presentes.forEach((q, i) => { const c = labRvb(((q >> 12) & 63) * 4 + 2, ((q >> 6) & 63) * 4 + 2, (q & 63) * 4 + 2); labs.set(c, 3 * i); poids[i] = compte[q]; });
    // plus de centres qu'il n'en faut : les mélanges du bord des formes en prennent ; ils sont fondus ensuite
    const K = voulu === 'auto' ? 10 : voulu + (avecPapier ? 1 : 0);
    const { centres, etiquette } = kMoyennes(labs, poids, K);
    let groupes = centres.map((c, k) => ({ c, poids: 0, bord: 0, membres: [k] }));
    presentes.forEach((q, i) => { const g = groupes[etiquette[i]]; g.poids += compte[q]; g.bord += bord[q]; });
    const fondre = (a, b) => { // a rejoint b
      b.c = b.c.map((v, j) => (v * b.poids + a.c[j] * a.poids) / (b.poids + a.poids || 1));
      b.poids += a.poids; b.bord += a.bord; b.membres.push(...a.membres);
      groupes = groupes.filter((g) => g !== a);
    };
    const proche = (g) => groupes.filter((x) => x !== g).reduce((m2, x) => (deltaE(g.c, x.c) < deltaE(g.c, m2.c) ? x : m2));
    groupes = groupes.filter((g) => g.poids > 0);
    if (voulu === 'auto') {
      // un mélange : un petit groupe posé entre deux plus grands (le bord anticrénelé de deux formes) ; une poussière : < 0,05 %
      for (let encore = true; encore && groupes.length > 1;) {
        encore = false;
        const tries = [...groupes].sort((a, b) => a.poids - b.poids);
        for (const g of tries) {
          if (g.poids > 0.03 * N) break;
          let melange = g.poids < 0.0005 * N;
          for (const a of groupes) for (const b of groupes) {
            if (melange || a === g || b === g || a === b || a.poids < g.poids || b.poids < g.poids) continue;
            const ab = [b.c[0] - a.c[0], b.c[1] - a.c[1], b.c[2] - a.c[2]], l2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
            const t = l2 ? borner(((g.c[0] - a.c[0]) * ab[0] + (g.c[1] - a.c[1]) * ab[1] + (g.c[2] - a.c[2]) * ab[2]) / l2, 0, 1) : 0;
            if (t > 0.05 && t < 0.95 && deltaE(g.c, [a.c[0] + t * ab[0], a.c[1] + t * ab[1], a.c[2] + t * ab[2]]) < 6) melange = true;
          }
          if (melange) { fondre(g, proche(g)); encore = true; break; }
        }
      }
      // deux couleurs presque pareilles n'en font qu'une
      for (let encore = true; encore && groupes.length > 1;) {
        encore = false;
        for (const a of groupes) { const b = proche(a); if (deltaE(a.c, b.c) < 12) { fondre(a.poids < b.poids ? a : b, a.poids < b.poids ? b : a); encore = true; break; } }
      }
    }
    // le papier : clair (L ≥ 75), peu coloré, et celui qui touche le plus le bord
    let feuille = null;
    if (avecPapier) for (const g of groupes) if (g.c[0] >= 75 && Math.hypot(g.c[1], g.c[2]) <= 25 && g.bord > 0 && (!feuille || g.bord > feuille.bord)) feuille = g;
    // n demandé et pas de papier : les deux plus proches fondus jusqu'à n
    if (voulu !== 'auto') while (groupes.filter((g) => g !== feuille).length > voulu) {
      let paire = null, d = Infinity;
      for (const a of groupes) for (const b of groupes) if (a !== b && a !== feuille && b !== feuille && deltaE(a.c, b.c) < d) [d, paire] = [deltaE(a.c, b.c), [a, b]];
      fondre(paire[0].poids < paire[1].poids ? paire[0] : paire[1], paire[0].poids < paire[1].poids ? paire[1] : paire[0]);
    }
    // chaque case de couleur → son groupe ; chaque pixel → le groupe de sa case
    const groupeDe = new Int32Array(K).fill(-1);
    groupes.forEach((g, k) => { for (const c of g.membres) groupeDe[c] = k; });
    const deCase = new Int8Array(1 << 18);
    presentes.forEach((q, i) => { deCase[q] = groupeDe[etiquette[i]]; });
    let lab8 = new Int8Array(N);
    for (let i = 0; i < N; i++) lab8[i] = deCase[caseDe[i]];
    lab8 = nettoyer(lab8, w, h, groupes.length);
    // les couches, leur couleur moyenne (sRGB) et leur part
    const somme = groupes.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < N; i++) { const s = somme[lab8[i]]; lire(i, o); s[0] += o[0]; s[1] += o[1]; s[2] += o[2]; s[3]++; }
    const infos = groupes.map((g, k) => ({ k, g, hex: versHex(somme[k][0] / (somme[k][3] || 1), somme[k][1] / (somme[k][3] || 1), somme[k][2] / (somme[k][3] || 1)), part: somme[k][3] / N }))
      .filter((x) => x.part > 0);
    // deux couches de même couleur moyenne (rare) : la seconde prend un octet de plus en bleu, pour rester distincte
    const vus = new Set();
    for (const x of infos) { while (vus.has(x.hex)) x.hex = versHex(...rvb(x.hex).map((v, j) => (j === 2 ? (v + 1) % 256 : v))); vus.add(x.hex); }
    const tracees = infos.filter((x) => x.g !== feuille).sort((a, b) => lab(b.hex)[0] - lab(a.hex)[0] || a.k - b.k);
    const couches = tracees.map((x) => {
      const g = new Uint8Array(N).fill(255);
      for (let i = 0; i < N; i++) if (lab8[i] === x.k) g[i] = 0;
      return { hex: x.hex, part: x.part, img: { w, h, gris: g } };
    });
    const p = infos.find((x) => x.g === feuille);
    return { couleurs: couches.map(({ hex, part }) => ({ hex, part })), papier: p ? { hex: p.hex, part: p.part } : null, couches };
  }

  /* Les petites taches : un pixel seul de sa couleur parmi ses huit voisins prend la plus fréquente autour (deux passes),
     puis une tache de moins de 1/20 000 de l'image (au moins 12 pixels) prend la couleur qui l'entoure le plus. */
  function nettoyer(lab8, w, h, k) {
    const compte = new Int32Array(k);
    for (let passe = 0; passe < 2; passe++) {
      const sortie = lab8.slice();
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const i = y * w + x, moi = lab8[i];
        compte.fill(0);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) compte[lab8[i + dy * w + dx]]++;
        if (compte[moi] > 2) continue;
        let m = moi;
        for (let c = 0; c < k; c++) if (compte[c] > compte[m]) m = c;
        sortie[i] = m;
      }
      lab8 = sortie;
    }
    const petit = Math.max(12, Math.floor(w * h / 20000)), vu = new Uint8Array(w * h), pile = new Int32Array(w * h), tache = [];
    for (let i0 = 0; i0 < lab8.length; i0++) {
      if (vu[i0]) continue;
      const moi = lab8[i0];
      let haut = 0, n = 0;
      pile[haut++] = i0; vu[i0] = 1; tache.length = 0;
      compte.fill(0);
      while (haut) {
        const i = pile[--haut], x = i % w, y = (i - x) / w;
        n++;
        if (n <= petit) tache.push(i);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if ((!dx && !dy) || xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const j = yy * w + xx;
          if (lab8[j] !== moi) compte[lab8[j]]++;
          else if (!vu[j]) { vu[j] = 1; pile[haut++] = j; }
        }
      }
      if (n >= petit) continue;
      let m = -1;
      for (let c = 0; c < k; c++) if (c !== moi && compte[c] && (m < 0 || compte[c] > compte[m])) m = c;
      if (m >= 0) for (const i of tache) lab8[i] = m;
    }
    return lab8;
  }

  /** CMJN : le noir prend le gris commun (1 − max(R, V, B)) d'autant plus que la couleur est grise (× 1 − saturation) :
      les gris au noir seul, les couleurs vives sans lignes noires ; cyan, magenta et jaune font le reste. */
  const ENCRES = [['00AEEF', ['Cyan', 'Cyan'], 15], ['EC008C', ['Magenta', 'Magenta'], 75], ['FFF200', ['Jaune', 'Yellow'], 0], ['000000', ['Noir', 'Black'], 45]];
  function cmjn(img) {
    return garde(img, 'cmjn', () => {
      const N = img.w * img.h, lire = lecteur(img), o = [0, 0, 0], g = ENCRES.map(() => new Uint8Array(N)), somme = [0, 0, 0, 0];
      for (let i = 0; i < N; i++) {
        lire(i, o);
        const r = o[0] / 255, v = o[1] / 255, b = o[2] / 255, max = Math.max(r, v, b), k = max > 0 ? (1 - max) * Math.min(r, v, b) / max : 1, reste = 1 - k;
        const e = reste > 1e-6 ? [(1 - r - k) / reste, (1 - v - k) / reste, (1 - b - k) / reste, k] : [0, 0, 0, 1];
        for (let c = 0; c < 4; c++) { g[c][i] = Math.round(255 * (1 - e[c])); somme[c] += e[c]; }
      }
      return { couches: ENCRES.map(([hex, nom, angle], c) => ({ hex, nom, angle, part: somme[c] / N, img: { w: img.w, h: img.h, gris: g[c] } })) };
    });
  }

  const REGLAGES = [
    { id: 'nbCouleurs', nom: ['Nombre de couleurs', 'Number of colours'], type: 'choix', defaut: 'auto', niveau: 'simple',
      choix: [{ id: 'auto', nom: ['Trouvé tout seul', 'Found automatically'] }, ...[2, 3, 4, 5, 6, 7, 8].map((k) => ({ id: k, nom: [String(k), String(k)] }))],
      aide: ['Les couleurs à tracer, sans compter le papier. Une couleur, un stylo.', 'The colours to draw, not counting the paper. One colour, one pen.'] },
    { id: 'papier', nom: ['Ne pas tracer le papier', 'Do not draw the paper'], type: 'case', defaut: true, niveau: 'avance',
      aide: ['La couleur claire du fond n’est pas tracée.', 'The light background colour is not drawn.'] },
  ];

  globalThis.StyloCouleurs = { lab, deltaE, plusProche, ordreClairFonce, gris, separer, cmjn, REGLAGES, ENCRES: ENCRES.map(([hex, nom, angle]) => ({ hex, nom, angle })) };
})();
