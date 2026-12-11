/* Module StyloVignette de l’onglet Stylo : l’image d’illustration du fichier stylo (plan « PLAN_2026-12-11_printforge_atelier.md »
   §7, chantier C), sans DOM (page et fil de calcul). Contrat des blocs : doc/od3d/STYLO.md §1.3 du firmware.

   API
   - StyloVignette.rendre(dessin, W, H, { trait = 1 } = {}) → { w: W, h: H, rgba: Uint8ClampedArray(W × H × 4) }
       dessin = { orientation: 'portrait' | 'paysage', stylos: [{ couleur: 'RRGGBB', largeur: mm, traits: [{ points: [[x, y], …] }] }] },
       points sur la feuille posée, comme ceux de fichier() (mm, origine au coin bas gauche, y vers le fond).
       Cadrée sur le dessin : la boîte de ses traits (pointes comprises) agrandie de 8 % de chaque côté, étendue aux
       proportions de l’image et gardée dans la feuille A5 si elle y tient ; un dessin vide ou d’un seul point : la feuille
       entière. La feuille est blanche, dans le sens du dessin (paysage : le dessin à l’endroit) ; au-delà, transparent.
       Chaque trait à la couleur et à la largeur de la pointe du stylo (« trait » pixels au moins), lissé ; les encres se
       superposent par multiplication, dans l’ordre des stylos. Quelques millisecondes pour 313 × 173. Dans la page :
       ctx.putImageData(new ImageData(img.rgba, img.w, img.h), x, y).
   - StyloVignette.depuisPlan(orientation, plan.stylos) → dessin : les traits vraiment tracés (plan de fichier(), d’un
       résultat de composer()) ; pour une vignette de plateau : rendre(depuisPlan(orientation, resultat.plan.stylos), W, H).
   - StyloVignette.qoi(img), StyloVignette.png(img) → Uint8Array ; StyloVignette.base64(octets) → texte.
   - StyloVignette.TAILLES, StyloVignette.blocs(dessin) → les lignes des blocs du fichier, au format de PrusaSlicer
       (« ; thumbnail_QOI begin 313x173 <caractères> », lignes « ; » de 78 caractères, « ; thumbnail_QOI end »). */
(() => {
  'use strict';

  // Ce que lit le firmware OneDrop3D (vérifié dans son code, doc/od3d/STYLO.md §1.3), dans l’ordre du fichier : 313 × 173 QOI,
  // ses écrans (grille Imprimer ÷ 3, accueil × 3/5, Avant l’impression ÷ 5, Impression ÷ 2) ; 16 × 16 PNG, l’icône de
  // PrusaLink ; 380 × 285 PNG, l’image de PrusaLink et de Prusa Connect (le premier PNG de 17 × 17 ou plus). Pas de 480 × 240
  // ni de 440 × 240 : seul l’écran Impression de Prusa, remplacé par le nôtre, les lit. trait : la 313 × 173 n’est vue que
  // réduite, un trait d’un pixel y deviendrait gris pâle (1,5 : net et noir à l’écran Impression, regardé contre 1 et 2).
  const TAILLES = [{ w: 313, h: 173, format: 'QOI', trait: 1.5 }, { w: 16, h: 16, format: 'PNG', trait: 1 }, { w: 380, h: 285, format: 'PNG', trait: 1 }];
  const FEUILLE = { l: 148, h: 210 }; // A5 portrait, comme StyloGeo.FEUILLE (ce module peut se charger sans lui)
  const LIGNE = 78; // caractères de base64 par ligne : « ; » + 78 = 80, la ligne que lit le firmware (GcodeBuffer)

  /* ---------- Image ---------- */
  const MARGE = 0.08, CADRE_MIN = 10; // de chaque côté du dessin ; le plus petit cadre (mm), pour qu’un dessin minuscule ne soit pas qu’une tache
  function rendre({ orientation, stylos = [] }, W, H, { trait = 1 } = {}) {
    const paysage = orientation === 'paysage', L = paysage ? FEUILLE.h : FEUILLE.l, Hs = paysage ? FEUILLE.l : FEUILLE.h;
    // repère de l’image, en mm : la feuille dans le sens du dessin, x vers la droite, y vers le bas ; paysage : un point (u ; v)
    // du dessin est posé en (x ; y) = (v ; 210 − u), donc u = 210 − y, v = x
    const mm = paysage ? ([x, y]) => [FEUILLE.h - y, Hs - x] : ([x, y]) => [x, Hs - y];
    const [x0, y0, k] = cadre(stylos, mm, L, Hs, W, H), px = (p) => { const [x, y] = mm(p); return [(x - x0) * k, (y - y0) * k]; };
    const rgba = new Uint8ClampedArray(W * H * 4), papier = new Float32Array(W * H * 3).fill(1), cov = new Float32Array(W * H);
    for (const s of stylos) {
      const r = Math.max(trait, (Number(s.largeur) || 0) * k) / 2, c = parseInt(/^[0-9a-f]{6}$/i.test(s.couleur) ? s.couleur : '000000', 16);
      cov.fill(0);
      for (const t of s.traits || []) {
        const p = t.points.map(px);
        for (let i = 0; i < p.length; i++) segment(cov, W, H, p[i ? i - 1 : 0], p[i], r);
      }
      const encre = [(c >> 16) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
      for (let i = 0; i < cov.length; i++) if (cov[i] > 0) for (let j = 0; j < 3; j++) papier[3 * i + j] *= 1 - cov[i] * (1 - encre[j]);
    }
    // la feuille : la part de chaque pixel qu’elle couvre (bords lissés) ; au-delà, transparent
    const part = (a, b, d0, d1) => Math.min(1, Math.max(0, Math.min(b, d1) - Math.max(a, d0)));
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const a = part(y, y + 1, -y0 * k, (Hs - y0) * k) * part(x, x + 1, -x0 * k, (L - x0) * k), i = y * W + x, o = i * 4;
      if (a > 0) { rgba[o] = papier[3 * i] * 255; rgba[o + 1] = papier[3 * i + 1] * 255; rgba[o + 2] = papier[3 * i + 2] * 255; rgba[o + 3] = a * 255; } // arrondi par Uint8ClampedArray
    }
    return { w: W, h: H, rgba };
  }
  // Le cadre de l’image dans son repère (mm) : [x0, y0, pixels par mm]. La boîte des traits et des demi-pointes, plus 8 % de
  // sa taille de chaque côté, étendue aux proportions W × H ; gardée dans la feuille si elle y tient, sinon centrée sur elle
  function cadre(stylos, mm, L, Hs, W, H) {
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity, demi = 0;
    for (const s of stylos) {
      for (const t of s.traits || []) for (const p of t.points) {
        const [x, y] = mm(p);
        if (x < bx0) bx0 = x;
        if (x > bx1) bx1 = x;
        if (y < by0) by0 = y;
        if (y > by1) by1 = y;
      }
      demi = Math.max(demi, (Number(s.largeur) || 0) / 2);
    }
    let x0 = 0, y0 = 0, w = L, h = Hs; // vide, ou un seul point : la feuille entière
    if (bx1 - bx0 > 0.01 || by1 - by0 > 0.01) {
      const mx = (bx1 - bx0) * MARGE + demi, my = (by1 - by0) * MARGE + demi, g = Math.max(1, CADRE_MIN / Math.max(bx1 - bx0 + 2 * mx, by1 - by0 + 2 * my));
      w = (bx1 - bx0 + 2 * mx) * g; h = (by1 - by0 + 2 * my) * g;
      x0 = (bx0 + bx1 - w) / 2; y0 = (by0 + by1 - h) / 2;
    }
    if (w * H < h * W) { x0 -= (h * W / H - w) / 2; w = h * W / H; } else { y0 -= (w * H / W - h) / 2; h = w * H / W; }
    const garder = (a, n, max) => (n <= max ? Math.min(Math.max(a, 0), max - n) : (max - n) / 2);
    return [garder(x0, w, L), garder(y0, h, Hs), W / w];
  }
  // Un segment épais de demi-largeur r (pixels) : la part couverte de chaque pixel, d’après la distance de son centre (bord
  // lissé sur un pixel) ; le maximum, pour que deux segments d’un même stylo ne s’assombrissent pas là où ils se touchent
  function segment(cov, W, H, [x0, y0], [x1, y1], r) {
    const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy, m = r + 0.5;
    const xa = Math.max(0, Math.floor(Math.min(x0, x1) - m)), xb = Math.min(W - 1, Math.ceil(Math.max(x0, x1) + m));
    const ya = Math.max(0, Math.floor(Math.min(y0, y1) - m)), yb = Math.min(H - 1, Math.ceil(Math.max(y0, y1) + m));
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
      const cx = x + 0.5 - x0, cy = y + 0.5 - y0, t = l2 ? Math.min(1, Math.max(0, (cx * dx + cy * dy) / l2)) : 0;
      const v = m - Math.hypot(cx - t * dx, cy - t * dy), i = y * W + x;
      if (v > cov[i]) cov[i] = v > 1 ? 1 : v;
    }
  }
  /** Les traits vraiment tracés d’un plan (mouvements « trace » qui se suivent), par stylo, avec sa couleur et sa pointe. */
  function depuisPlan(orientation, stylos = []) {
    return { orientation, stylos: stylos.map((s) => {
      const traits = [];
      let t = null;
      for (const m of s.mouvements || []) {
        if (!m.trace) { t = null; continue; }
        if (!t) traits.push(t = { points: [m.de] });
        t.points.push(m.a);
      }
      return { couleur: s.couleur, largeur: s.largeur, traits };
    }) };
  }

  /* ---------- QOI (spécification 1.0, qoiformat.org) ---------- */
  function qoi({ w, h, rgba }) {
    const o = new Uint8Array(14 + w * h * 5 + 8), v = new DataView(o.buffer), index = new Uint32Array(64);
    o.set([113, 111, 105, 102]); // « qoif »
    v.setUint32(4, w); v.setUint32(8, h); o[12] = 4; o[13] = 0;
    let n = 14, run = 0, pr = 0, pg = 0, pb = 0, pa = 255;
    for (let i = 0; i < w * h * 4; i += 4) {
      const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2], a = rgba[i + 3];
      if (r === pr && g === pg && b === pb && a === pa) {
        if (++run === 62) { o[n++] = 0xC0 | 61; run = 0; }
        continue;
      }
      if (run) { o[n++] = 0xC0 | (run - 1); run = 0; }
      const k = (r * 3 + g * 5 + b * 7 + a * 11) % 64, px = ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
      if (index[k] === px) o[n++] = k;
      else {
        index[k] = px;
        const vr = ((r - pr + 384) & 255) - 128, vg = ((g - pg + 384) & 255) - 128, vb = ((b - pb + 384) & 255) - 128;
        if (a !== pa) o.set([0xFF, r, g, b, a], (n += 5) - 5);
        else if (vr >= -2 && vr <= 1 && vg >= -2 && vg <= 1 && vb >= -2 && vb <= 1) o[n++] = 0x40 | ((vr + 2) << 4) | ((vg + 2) << 2) | (vb + 2);
        else if (vg >= -32 && vg <= 31 && vr - vg >= -8 && vr - vg <= 7 && vb - vg >= -8 && vb - vg <= 7) { o[n++] = 0x80 | (vg + 32); o[n++] = ((vr - vg + 8) << 4) | (vb - vg + 8); }
        else o.set([0xFE, r, g, b], (n += 4) - 4);
      }
      [pr, pg, pb, pa] = [r, g, b, a];
    }
    if (run) o[n++] = 0xC0 | (run - 1);
    o.set([0, 0, 0, 0, 0, 0, 0, 1], n);
    return o.slice(0, n + 8);
  }

  /* ---------- PNG : RGBA 8 bits, zlib avec un deflate écrit ici (LZ77 et codes de Huffman) ---------- */
  const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc32 = (d) => { let c = 0xFFFFFFFF; for (const x of d) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function png({ w, h, rgba }) {
    // lignes sans filtre (octet 0 devant chacune) : sur une feuille blanche et des traits fins, mesuré plus petit que les
    // filtres de PNG choisis ligne par ligne (6,1 Ko contre 7,5 pour 380 × 285 avec zlib)
    const ligne = w * 4, brut = new Uint8Array(h * (ligne + 1));
    for (let y = 0; y < h; y++) brut.set(rgba.subarray(y * ligne, (y + 1) * ligne), y * (ligne + 1) + 1);
    const z = deflate(brut), idat = new Uint8Array(z.length + 6);
    idat.set([0x78, 0x01]); idat.set(z, 2);
    let s1 = 1, s2 = 0;
    for (const x of brut) { s1 = (s1 + x) % 65521; s2 = (s2 + s1) % 65521; }
    new DataView(idat.buffer).setUint32(z.length + 2, ((s2 << 16) | s1) >>> 0);
    const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer);
    dv.setUint32(0, w); dv.setUint32(4, h); ihdr.set([8, 6, 0, 0, 0], 8);
    const morceaux = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)];
    for (const [type, d] of [['IHDR', ihdr], ['IDAT', idat], ['IEND', new Uint8Array(0)]]) {
      const m = new Uint8Array(d.length + 12), mv = new DataView(m.buffer);
      mv.setUint32(0, d.length); m.set([...type].map((ch) => ch.charCodeAt(0)), 4); m.set(d, 8);
      mv.setUint32(d.length + 8, crc32(m.subarray(4, d.length + 8)));
      morceaux.push(m);
    }
    const o = new Uint8Array(morceaux.reduce((n, m) => n + m.length, 0));
    morceaux.reduce((n, m) => (o.set(m, n), n + m.length), 0);
    return o;
  }

  // Deflate (RFC 1951) en un seul bloc, codes de Huffman calculés sur les données (un quart de moins que les codes fixes, mesuré
  // sur des vignettes) ; LZ77 sur 32 Ko, chaînes de hachage de 3 octets (64 essais au plus)
  const LONG_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LONG_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const DIST_BITS = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const ORDRE_CL = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]; // ordre des longueurs du code des longueurs
  const cherche = (table, v) => { let i = table.length - 1; while (table[i] > v) i--; return i; };
  // Longueurs d’un code de Huffman (max bits au plus) : arbre à deux files ; trop profond, les fréquences sont tassées et on
  // recommence. Deux symboles au moins (un code d’un seul symbole n’est pas complet)
  function longueurs(freq, max) {
    const f = Array.from(freq);
    for (let s = 0; f.filter(Boolean).length < 2; s++) f[s] ||= 1;
    for (;;) {
      const feuilles = f.flatMap((x, s) => (x ? [{ f: x, s }] : [])).sort((a, b) => a.f - b.f || a.s - b.s), noeuds = [];
      const plusPetit = () => (noeuds.length && (!feuilles.length || noeuds[0].f < feuilles[0].f) ? noeuds.shift() : feuilles.shift());
      while (feuilles.length + noeuds.length > 1) { const a = plusPetit(), b = plusPetit(); noeuds.push({ f: a.f + b.f, fils: [a, b] }); }
      const L = new Uint8Array(f.length), pile = [[noeuds[0], 0]];
      while (pile.length) { const [n, p] = pile.pop(); if (n.fils) n.fils.forEach((x) => pile.push([x, p + 1])); else L[n.s] = p; }
      if (Math.max(...L) <= max) return L;
      f.forEach((x, s) => { f[s] = x && Math.max(1, x >> 1); });
    }
  }
  // Codes canoniques (RFC 1951 §3.2.2)
  function codes(L) {
    const nb = new Uint16Array(16), suivant = new Uint16Array(16);
    for (const l of L) if (l) nb[l]++;
    for (let b = 1, c = 0; b < 16; b++) suivant[b] = c = (c + nb[b - 1]) << 1;
    return Array.from(L, (l) => (l ? suivant[l]++ : 0));
  }
  function deflate(d) {
    // LZ77 : [symbole de 0 à 285, bits en plus, leur nombre, symbole de distance, bits en plus, leur nombre]
    const jetons = [], fl = new Uint32Array(286), fd = new Uint32Array(30);
    const tete = new Int32Array(1 << 15).fill(-1), avant = new Int32Array(d.length), cle = (i) => ((d[i] << 10) ^ (d[i + 1] << 5) ^ d[i + 2]) & 0x7FFF;
    for (let i = 0; i < d.length;) {
      let long = 0, dist = 0;
      if (i + 2 < d.length) {
        for (let j = tete[cle(i)], essais = 64; j >= 0 && i - j <= 32768 && essais--; j = avant[j]) {
          let n = 0;
          while (n < 258 && i + n < d.length && d[j + n] === d[i + n]) n++;
          if (n > long) { long = n; dist = i - j; if (n === 258) break; }
        }
      }
      const pas = long >= 3 ? long : 1;
      for (let q = i; q < i + pas && q + 2 < d.length; q++) { const k = cle(q); avant[q] = tete[k]; tete[k] = q; }
      if (long >= 3) {
        const l = cherche(LONG_BASE, long), c = cherche(DIST_BASE, dist);
        jetons.push([257 + l, long - LONG_BASE[l], LONG_BITS[l], c, dist - DIST_BASE[c], DIST_BITS[c]]);
        fd[c]++;
      } else jetons.push([d[i], 0, 0, -1]);
      fl[jetons.at(-1)[0]]++;
      i += pas;
    }
    jetons.push([256, 0, 0, -1]);
    fl[256]++;
    const Ll = longueurs(fl, 15), Ld = longueurs(fd, 15), Cl = codes(Ll), Cd = codes(Ld);
    const hlit = Math.max(257, Ll.findLastIndex(Boolean) + 1), hdist = Math.max(1, Ld.findLastIndex(Boolean) + 1);
    // les longueurs des deux codes, à la suite, en répétitions (16 : la précédente 3 à 6 fois ; 17, 18 : 3 à 10, 11 à 138 zéros)
    const tout = [...Ll.subarray(0, hlit), ...Ld.subarray(0, hdist)], rle = [], fc = new Uint32Array(19);
    for (let i = 0; i < tout.length;) {
      const v = tout[i];
      let n = 1;
      while (i + n < tout.length && tout[i + n] === v) n++;
      let reste = n;
      if (v === 0) {
        while (reste >= 11) { const k = Math.min(138, reste); rle.push([18, k - 11, 7]); reste -= k; }
        if (reste >= 3) { rle.push([17, reste - 3, 3]); reste = 0; }
      } else {
        rle.push([v, 0, 0]); reste--;
        while (reste >= 3) { const k = Math.min(6, reste); rle.push([16, k - 3, 2]); reste -= k; }
      }
      while (reste--) rle.push([v, 0, 0]);
      i += n;
    }
    for (const [s] of rle) fc[s]++;
    const Lc = longueurs(fc, 7), Cc = codes(Lc), hclen = Math.max(4, ORDRE_CL.findLastIndex((s) => Lc[s]) + 1);
    // l’écriture : bits de poids faible d’abord ; un code de Huffman, son bit de poids fort d’abord
    const sortie = [];
    let acc = 0, nb = 0;
    const bits = (v, n) => { acc |= v << nb; nb += n; while (nb >= 8) { sortie.push(acc & 255); acc >>>= 8; nb -= 8; } };
    const huff = (code, n) => { let r = 0; for (let i = 0; i < n; i++) r = (r << 1) | ((code >> i) & 1); bits(r, n); };
    bits(1, 1); bits(2, 2); bits(hlit - 257, 5); bits(hdist - 1, 5); bits(hclen - 4, 4); // dernier bloc, codes calculés
    for (let i = 0; i < hclen; i++) bits(Lc[ORDRE_CL[i]], 3);
    for (const [s, v, n] of rle) { huff(Cc[s], Lc[s]); bits(v, n); }
    for (const [s, v, n, c, w, m] of jetons) {
      huff(Cl[s], Ll[s]); bits(v, n);
      if (c >= 0) { huff(Cd[c], Ld[c]); bits(w, m); }
    }
    if (nb) sortie.push(acc & 255);
    return Uint8Array.from(sortie);
  }

  /* ---------- Base64 et blocs du fichier ---------- */
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function base64(o) {
    let t = '';
    for (let i = 0; i < o.length; i += 3) {
      const n = (o[i] << 16) | ((o[i + 1] || 0) << 8) | (o[i + 2] || 0);
      t += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < o.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < o.length ? B64[n & 63] : '=');
    }
    return t;
  }
  /** Les blocs de vignettes du fichier (doc/od3d/STYLO.md §1.3), entre l’en-tête et M862.3 : des commentaires. */
  function blocs(dessin) {
    return TAILLES.flatMap(({ w, h, format, trait }) => {
      const img = rendre(dessin, w, h, { trait }), t = base64(format === 'QOI' ? qoi(img) : png(img)), mot = format === 'QOI' ? 'thumbnail_QOI' : 'thumbnail';
      const lignes = [`; ${mot} begin ${w}x${h} ${t.length}`];
      for (let i = 0; i < t.length; i += LIGNE) lignes.push('; ' + t.slice(i, i + LIGNE));
      return [...lignes, `; ${mot} end`];
    });
  }

  globalThis.StyloVignette = { TAILLES, rendre, depuisPlan, qoi, png, base64, blocs };
})();
