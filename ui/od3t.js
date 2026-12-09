/* Thèmes personnels de l’imprimante (firmware OneDrop3D) : fabrique et relit un fichier .od3t à l’octet près, comme
   l’outil de référence du firmware (utils/od3d/theme_perso.py ; contrat : doc/od3d/THEME_PERSO.md). Sans DOM : la page
   lui donne des pixels RGBA de 480 × 320, et les tests le chargent tel quel. L’imprimante a le dernier mot. */
'use strict';
(() => {
  const W = 480, H = 320, TILE_W = 220, TILE_H = 94, HEADER = 128, MAX_FILE = 409600;
  const CUES = ['boot', 'confirm', 'back', 'error', 'alert', 'print_done', 'calib_done', 'tap']; // ordre du fichier (§ 2.3)
  const COLORS = ['accent', 'page_top', 'page_bottom', 'surface', 'tab_bar'];
  const TEXT = 0xF2F2F2, TEXT_MUTED = 0xA9ADB3, TEXT_SOFT = 0xC9CCD0;
  const TEXTS = [TEXT, 0xFFFFFF, TEXT_MUTED, TEXT_SOFT, 0x6B6F75, 0xF2C14E, 0xE74626]; // style_od3d.hpp
  const GLASS = 150, TABS = 160;
  // Textes posés sur l’image de l’accueil (ZONES de utils/od3d/themes_od3d.py) : x0, y0, x1, y1 exclus, couche, encre, contraste
  const ZONES = [
    [8, 4, 225, 37, 'canvas', TEXT_SOFT, 4.5], [231, 7, 405, 34, 'glass', TEXT, 4.5], [408, 4, 473, 37, 'canvas', TEXT_MUTED, 4.5],
    [8, 80, 473, 103, 'glass', TEXT_SOFT, 4.5], [8, 80, 473, 103, 'glass', 'accent', 3.0], [205, 112, 471, 158, 'glass', TEXT_MUTED, 4.5],
    [36, 226, 473, 273, 'glass', TEXT_MUTED, 4.5],
    [231, 7, 405, 34, 'focus', TEXT, 4.5], [8, 80, 473, 103, 'focus', TEXT_SOFT, 4.5], [8, 80, 473, 103, 'focus', 'accent', 3.0],
    [36, 226, 473, 273, 'focus', TEXT_MUTED, 4.5],
    [0, 299, 480, 317, 'tabs', TEXT_MUTED, 4.5], [0, 299, 480, 317, 'tabs', 'accent', 3.0],
  ];
  const WIN = [12, 112, 187, 103]; // la case d’aperçu de l’accueil, d’où vient la vignette
  const KEYS = ['canvas', 'glass', 'glass_focus', 'tab_bar', 'screen'];
  const ROLES = ['screen', 'tab_bar', 'surface', 'secondary', 'tile', 'line', 'thumb_back', 'accent', 'on_accent', 'accent_focus',
    'choice', 'grid', 'crosshair', 'veil', 'canvas', 'glass', 'glass_focus'];

  /** Un refus, avec le code de PrusaLink (§ 5) */
  class Refus extends Error {
    constructor(code, detail = '') { super(detail ? `${code}: ${detail}` : code); this.code = code; }
  }

  // ---- Couleurs (entiers 0xRRGGBB), comme themes_od3d.py et l’imprimante ----
  // luminance WCAG d’un canal tel que l’écran le montre (6 bits par canal)
  const LIN = Float64Array.from({ length: 256 }, (_, c) => { const v = (c & 0xFC) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  const lum = (c) => 0.2126 * LIN[(c >> 16) & 0xFF] + 0.7152 * LIN[(c >> 8) & 0xFF] + 0.0722 * LIN[c & 0xFF];
  function contraste(a, b) { let x = lum(a), y = lum(b); if (x < y) [x, y] = [y, x]; return (x + 0.05) / (y + 0.05); }
  const borne = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
  const add = (c, dr, dg, db) => (borne(((c >> 16) & 0xFF) + dr) << 16) | (borne(((c >> 8) & 0xFF) + dg) << 8) | borne((c & 0xFF) + db);
  function mix(a, b, w) {
    w = Math.max(0, Math.min(256, w));
    let out = 0;
    for (const s of [16, 8, 0]) { const ca = (a >> s) & 0xFF, cb = (b >> s) & 0xFF; out |= ((ca + (((cb - ca) * w) >> 8)) & 0xFF) << s; }
    return out;
  }
  const cle = (c) => { const b = c & 0xFF; return (c & 0xFFFF00) | (b <= 251 ? b + 4 : b - 4); };
  const plusClair = (c) => add(c, 14, 15, 17);
  const noirSur = (accent) => contraste(0, accent) >= contraste(0xFFFFFF, accent);

  function palette(c) {
    const screen = mix(c.page_top, c.page_bottom, 128), surface = c.surface, accent = c.accent, thumb_back = mix(screen, surface, 140);
    return { screen, tab_bar: c.tab_bar, surface, secondary: add(surface, 10, 11, 12), tile: add(surface, 14, 15, 17),
      line: add(surface, 20, 21, 23), thumb_back, accent, on_accent: noirSur(accent) ? 0 : 0xFFFFFF, accent_focus: mix(accent, 0xFFFFFF, 64),
      choice: mix(screen, accent, 36), grid: add(thumb_back, 10, 12, 12), crosshair: mix(thumb_back, accent, 115), veil: mix(0, screen, 115),
      canvas: cle(screen), glass: cle(surface), glass_focus: cle(plusClair(surface)) };
  }

  /** Les couleurs clés qui se confondent avec une autre couleur de l’écran (règle 3 du § 3.3) */
  function collisions(p) {
    const six = (k) => p[k] & 0xFCFCFC;
    const autres = ROLES.filter((r) => !KEYS.includes(r)).map(six).concat(TEXTS.map((t) => t & 0xFCFCFC));
    return KEYS.filter((k) => autres.includes(six(k)) || KEYS.some((j) => j !== k && six(j) === six(k)));
  }

  /** Les règles de lisibilité de l’imprimante (§ 3.3, 1 à 3) : [{ cle, rapport, ok }] */
  function regles(c) {
    const p = palette(c), m = TEXT_MUTED;
    const r = [['muet_haut', m, c.page_top], ['muet_bas', m, c.page_bottom], ['muet_cartes', m, p.surface], ['muet_onglets', m, p.tab_bar],
      ['accent_cartes', p.accent, p.surface], ['accent_haut', p.accent, c.page_top], ['sur_accent', p.on_accent, p.accent]]
      .map(([nom, a, b]) => { const rapport = contraste(a, b); return { cle: nom, rapport, ok: rapport >= 4.5 }; });
    r.push({ cle: 'distinctes', rapport: 0, ok: collisions(p).length === 0 });
    return r;
  }

  function verifierCouleurs(c) {
    for (const r of regles(c)) if (!r.ok) throw new Refus(r.cle === 'distinctes' ? 'bad_colors' : 'low_contrast', r.cle);
  }

  /** Des couleurs proches de c que l’imprimante accepte : fonds assombris, accent éclairci (4,6:1, comme nos thèmes),
   *  couleurs clés écartées d’un pas de bleu ; en dernier recours, les gris de nos thèmes d’écuries avec l’accent. */
  function corriger(c0) {
    const c = { ...c0 };
    const fonds = () => {
      for (const k of ['page_top', 'page_bottom', 'surface', 'tab_bar'])
        for (let i = 0; i < 40 && contraste(TEXT_MUTED, c[k]) < 4.6; i++) c[k] = mix(c[k], 0, 32);
    };
    const accent = () => {
      const base = c.accent;
      for (let w = 0; w <= 256; w += 4) {
        c.accent = mix(base, 0xFFFFFF, w);
        const sur = noirSur(c.accent) ? 0 : 0xFFFFFF;
        if (Math.min(contraste(c.accent, c.surface), contraste(c.accent, c.page_top), contraste(sur, c.accent)) >= 4.6) return;
      }
    };
    const ecarter = () => {
      const pas = (x) => add(x, 0, 0, (x & 0xFF) > 200 ? -4 : 4);
      for (let i = 0; i < 64; i++) {
        const k = collisions(palette(c));
        if (!k.length) return;
        if (k.includes('tab_bar')) c.tab_bar = pas(c.tab_bar);
        else if (k.includes('screen') || k.includes('canvas')) { c.page_top = pas(c.page_top); c.page_bottom = pas(c.page_bottom); }
        else c.surface = pas(c.surface);
      }
    };
    fonds(); accent(); ecarter(); fonds(); accent();
    if (regles(c).every((r) => r.ok)) return c;
    Object.assign(c, { page_top: 0x16171B, page_bottom: 0x060708, surface: 0x292B2F, tab_bar: 0x090A0B, accent: c0.accent });
    accent();
    return c;
  }

  // ---- Images ----
  /** Couleurs réduites sans tramage par coupe médiane, sur les couleurs à 6 bits par canal (ce que l’écran montre) ;
   *  px : RGB ; { pal: [r, g, b, …], idx } avec max couleurs au plus */
  function quantifier(px, max) {
    const n = px.length / 3, code = new Uint32Array(n), compte = new Uint32Array(1 << 18);
    for (let i = 0; i < n; i++) {
      const c = ((px[3 * i] >> 2) << 12) | ((px[3 * i + 1] >> 2) << 6) | (px[3 * i + 2] >> 2);
      code[i] = c; compte[c]++;
    }
    let m = 0;
    for (let c = 0; c < compte.length; c++) if (compte[c]) m++;
    const liste = new Uint32Array(m);
    m = 0;
    for (let c = 0; c < compte.length; c++) if (compte[c]) liste[m++] = c;
    const axe = (c, a) => (c >> (12 - 6 * a)) & 63;
    const boite = (debut, fin) => {
      let total = 0; const s = [0, 0, 0], s2 = [0, 0, 0];
      for (let i = debut; i < fin; i++) {
        const c = liste[i], w = compte[c];
        total += w;
        for (let a = 0; a < 3; a++) { const v = axe(c, a); s[a] += w * v; s2[a] += w * v * v; }
      }
      // l’axe le plus étalé, et la somme des écarts au carré le long de cet axe : la boîte la plus mal rendue est coupée
      let meilleur = 0, ecart = -1;
      for (let a = 0; a < 3; a++) { const e = s2[a] - s[a] * s[a] / total; if (e > ecart) { ecart = e; meilleur = a; } }
      return { debut, fin, total, s, axe: meilleur, ecart: fin - debut > 1 ? ecart : 0 };
    };
    const boites = m ? [boite(0, m)] : [];
    while (boites.length < max) {
      let k = 0;
      for (let i = 1; i < boites.length; i++) if (boites[i].ecart > boites[k].ecart) k = i;
      const b = boites[k];
      if (!b || !(b.ecart > 0)) break;
      liste.subarray(b.debut, b.fin).sort((x, y) => axe(x, b.axe) - axe(y, b.axe));
      let cumul = 0, j = b.debut;
      for (; j < b.fin - 1; j++) { cumul += compte[liste[j]]; if (cumul * 2 >= b.total) break; }
      const coupe = Math.min(j + 1, b.fin - 1);
      boites.splice(k, 1, boite(b.debut, coupe), boite(coupe, b.fin));
    }
    const pal = [], lut = new Uint8Array(1 << 18);
    boites.forEach((b, k) => {
      for (let a = 0; a < 3; a++) pal.push(Math.min(255, Math.round((b.s[a] / b.total) * 255 / 63)));
      for (let i = b.debut; i < b.fin; i++) lut[liste[i]] = k;
    });
    const idx = new Uint8Array(n);
    for (let i = 0; i < n; i++) idx[i] = lut[code[i]];
    return { pal, idx };
  }

  // la couche d’une zone : la couleur mélangée à l’image et son poids (le verre et la barre d’onglets, § 3.2)
  const coucheDe = (p, couche) => (couche === 'glass' ? [p.surface, GLASS] : couche === 'focus' ? [plusClair(p.surface), GLASS]
    : couche === 'tabs' ? [p.tab_bar, TABS] : [null, 0]);
  const couleurDe = (pal, k) => (3 * k + 2 < pal.length ? (pal[3 * k] << 16) | (pal[3 * k + 1] << 8) | pal[3 * k + 2]
    : (pal[0] << 16) | (pal[1] << 8) | pal[2]);
  const vue = (c, dessous, poids) => (dessous === null ? c : mix(c, dessous, poids));
  const encreDe = (p, encre) => lum(encre === 'accent' ? p.accent : encre);

  // 9 × 9 : le minimum de chaque point et de ses voisins (MinFilter(9) de Pillow)
  function minimum(f, r) {
    const t = new Float32Array(f.length), o = new Float32Array(f.length);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let v = 1;
      for (let d = Math.max(0, x - r); d <= Math.min(W - 1, x + r); d++) v = Math.min(v, f[y * W + d]);
      t[y * W + x] = v;
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let v = 1;
      for (let d = Math.max(0, y - r); d <= Math.min(H - 1, y + r); d++) v = Math.min(v, t[d * W + x]);
      o[y * W + x] = v;
    }
    return o;
  }
  // trois flous en boîte de rayon r : un flou gaussien d’écart-type r (GaussianBlur(7) de Pillow, à peu près)
  function flou(f, r) {
    let a = Float32Array.from(f), b = new Float32Array(f.length);
    const passe = (src, dst, horizontal) => {
      const [n, m] = horizontal ? [H, W] : [W, H];
      for (let i = 0; i < n; i++) {
        const at = (j) => (horizontal ? i * W + Math.min(m - 1, Math.max(0, j)) : Math.min(m - 1, Math.max(0, j)) * W + i);
        let s = 0;
        for (let j = -r; j <= r; j++) s += src[at(j)];
        for (let j = 0; j < m; j++) { dst[horizontal ? i * W + j : j * W + i] = s / (2 * r + 1); s += src[at(j + r + 1)] - src[at(j - r)]; }
      }
    };
    for (let k = 0; k < 3; k++) { passe(a, b, true); passe(b, a, false); }
    return a;
  }

  /** Le fond tel que l’imprimante le montrera : l’image RGBA assombrie en douceur sous les textes de l’accueil (zones
   *  calmes, calm_image() de themes_od3d.py), en 256 couleurs sans tramage ; { pal, idx }. Les points qui restent trop
   *  clairs prennent la couleur la plus proche qui garde le texte lisible : le noir, en tête de palette, le garde toujours. */
  function calmer(rgba, c) {
    const p = palette(c), n = W * H, base = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) base[3 * i + k] = rgba[4 * i + k];
    const facteur = new Float32Array(n).fill(1), COEF = [0.2126, 0.7152, 0.0722];
    for (const [x0, y0, x1, y1, couche, encre, besoin] of ZONES) {
      const cible = (encreDe(p, encre) + 0.05) / (besoin * 1.06) - 0.05, [dessous, poids] = coucheDe(p, couche);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = y * W + x;
        let l = 0;
        for (let k = 0; k < 3; k++) {
          let v = base[3 * i + k];
          if (dessous !== null) v += (((dessous >> (16 - 8 * k)) & 0xFF) - v) * (poids / 256);
          l += COEF[k] * LIN[Math.floor(v)];
        }
        if (l > cible) facteur[i] = Math.min(facteur[i], Math.min(1, Math.max(0.04, (cible / Math.max(l, 1e-6)) ** (1 / 2.2))));
      }
    }
    const doux = flou(minimum(facteur, 4), 7), px = new Uint8Array(n * 3);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) px[3 * i + k] = Math.min(255, Math.floor(base[3 * i + k] * doux[i] + 0.5));
    const q = quantifier(px, 255), pal = [0, 0, 0, ...q.pal], idx = q.idx.map((v) => v + 1);
    nettoyer(pal, idx, p);
    return { pal, idx };
  }

  function nettoyer(pal, idx, p) {
    const masque = new Uint16Array(W * H), nb = pal.length / 3;
    ZONES.forEach(([x0, y0, x1, y1], z) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) masque[y * W + x] |= 1 << z; });
    // marge de 1 % sur le calcul de l’imprimante, qui peut arrondir autrement
    const oks = ZONES.map(([, , , , couche, encre, besoin]) => {
      const [dessous, poids] = coucheDe(p, couche), e = encreDe(p, encre);
      return Array.from({ length: nb }, (_, k) => (e + 0.05) / (lum(vue(couleurDe(pal, k), dessous, poids)) + 0.05) >= besoin * 1.01);
    });
    const remplacants = new Map();
    for (let i = 0; i < W * H; i++) {
      const m = masque[i];
      if (!m) continue;
      let r = remplacants.get(m);
      if (!r) {
        const ok = Array.from({ length: nb }, (_, k) => ZONES.every((_z, z) => !((m >> z) & 1) || oks[z][k]));
        if (!ok.some(Boolean)) throw new Refus('low_contrast_image', 'aucune couleur ne garde le texte lisible');
        r = Uint8Array.from({ length: nb }, (_, k) => {
          if (ok[k]) return k;
          let meilleur = -1, d = Infinity;
          for (let j = 0; j < nb; j++) {
            if (!ok[j]) continue;
            const e = (pal[3 * j] - pal[3 * k]) ** 2 + (pal[3 * j + 1] - pal[3 * k + 1]) ** 2 + (pal[3 * j + 2] - pal[3 * k + 2]) ** 2;
            if (e < d) { d = e; meilleur = j; }
          }
          return meilleur;
        });
        remplacants.set(m, r);
      }
      idx[i] = r[idx[i]];
    }
  }

  /** RGBA d’une image en palette (pour l’aperçu, et pour garder la source d’un thème importé) */
  function rgbaDe(pal, idx) {
    const o = new Uint8ClampedArray(idx.length * 4);
    for (let i = 0; i < idx.length; i++) {
      const c = couleurDe(pal, idx[i]);
      o[4 * i] = c >> 16; o[4 * i + 1] = (c >> 8) & 0xFF; o[4 * i + 2] = c & 0xFF; o[4 * i + 3] = 255;
    }
    return o;
  }

  // Vignette du choix du thème : la case d’aperçu de l’accueil mise à 220 de large, le haut gardé (tile_of() du firmware)
  function vignette(rgba) {
    const [wx, wy, ww, wh] = WIN, kx = TILE_W / ww, ky = Math.round(wh * kx) / wh, out = new Uint8Array(TILE_W * TILE_H * 3);
    for (let y = 0; y < TILE_H; y++) for (let x = 0; x < TILE_W; x++) {
      const sx = Math.min(ww - 1, Math.max(0, (x + 0.5) / kx - 0.5)), sy = Math.min(wh - 1, Math.max(0, (y + 0.5) / ky - 0.5));
      const x0 = Math.floor(sx), y0 = Math.floor(sy), x1 = Math.min(x0 + 1, ww - 1), y1 = Math.min(y0 + 1, wh - 1), fx = sx - x0, fy = sy - y0;
      for (let k = 0; k < 3; k++) {
        const v = (X, Y) => rgba[4 * ((wy + Y) * W + wx + X) + k];
        out[3 * (y * TILE_W + x) + k] = Math.round(v(x0, y0) * (1 - fx) * (1 - fy) + v(x1, y0) * fx * (1 - fy) + v(x0, y1) * (1 - fx) * fy + v(x1, y1) * fx * fy);
      }
    }
    const q = quantifier(out, 256);
    return art(q.idx, TILE_W, TILE_H, q.pal);
  }

  // Plages répétées dès 3 points seulement : une ligne fait alors au plus w + ⌈w / 128⌉ octets (484), la borne de
  // l’imprimante ; des plages de 2 entre des points isolés la dépassaient sur une image bruitée.
  function packbits(row) {
    const out = [], lit = [];
    const vider = () => { while (lit.length) { const k = Math.min(lit.length, 128); out.push(k - 1, ...lit.splice(0, k)); } };
    for (let i = 0; i < row.length;) {
      let j = i;
      while (j < row.length && row[j] === row[i] && j - i < 128) j++;
      if (j - i >= 3) { vider(); out.push(0x80 | (j - i - 1), row[i]); i = j; } else { lit.push(row[i]); i++; }
    }
    vider();
    return out;
  }

  /** Une image .art version 2 (§ 2.2) */
  function art(idx, w, h, pal) {
    const lignes = [];
    for (let y = 0; y < h; y++) lignes.push(packbits(idx.subarray(y * w, (y + 1) * w)));
    const n = pal.length / 3, table = 12 + 3 * n, debut = table + 4 * (h + 1);
    const o = new Uint8Array(debut + lignes.reduce((s, l) => s + l.length, 0)), v = new DataView(o.buffer);
    o.set([0x4F, 0x44, 0x33, 0x41, 2, 8]);
    v.setUint16(6, w, true); v.setUint16(8, h, true); v.setUint16(10, n, true);
    o.set(pal, 12);
    let at = 0;
    lignes.forEach((l, y) => { v.setUint32(table + 4 * y, at, true); o.set(l, debut + at); at += l.length; });
    v.setUint32(table + 4 * h, at, true);
    return o;
  }

  function decoderLigne(d, w, out) {
    let o = 0, litteral = 0, repete = 0;
    for (const c of d) {
      if (o >= w) break;
      if (litteral) { out[o++] = c; litteral--; }
      else if (repete) { const k = Math.min(repete, w - o); out.fill(c, o, o + k); o += k; repete = 0; }
      else if (c & 0x80) repete = (c & 0x7F) + 1;
      else litteral = c + 1;
    }
  }

  /** Relit une image .art comme l’imprimante (check_art) : { w, h, pal, idx } */
  function lireArt(d, w, h, quoi) {
    if (d.length < 12 || d[0] !== 0x4F || d[1] !== 0x44 || d[2] !== 0x33 || d[3] !== 0x41) throw new Refus(`bad_${quoi}`, 'pas une image .art');
    const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
    const version = d[4], bpp = d[5], aw = v.getUint16(6, true), ah = v.getUint16(8, true), n = v.getUint16(10, true);
    const table = 12 + 3 * n, debut = table + 4 * (h + 1);
    if (version !== 2 || bpp !== 8 || aw !== w || ah !== h || n < 1 || n > 256 || debut > d.length)
      throw new Refus(`bad_${quoi}`, `en-tête : version ${version}, ${aw} × ${ah}, ${n} couleurs`);
    const pos = Array.from({ length: h + 1 }, (_, y) => v.getUint32(table + 4 * y, true)), max = w + Math.ceil(w / 128);
    if (pos[0] !== 0 || pos.some((b, y) => y && (b < pos[y - 1] || b - pos[y - 1] > max)) || debut + pos[h] !== d.length)
      throw new Refus(`bad_${quoi}`, 'table des lignes');
    const idx = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) decoderLigne(d.subarray(debut + pos[y], debut + pos[y + 1]), w, idx.subarray(y * w, (y + 1) * w));
    return { w, h, pal: Array.from(d.subarray(12, table)), idx };
  }

  /** Les textes de l’accueil sur le fond, calcul de l’imprimante (check_zones de theme_perso.py) */
  function verifierZones(im, c) {
    const p = palette(c);
    for (const [x0, y0, x1, y1, couche, encre, besoin] of ZONES) {
      const [dessous, poids] = coucheDe(p, couche), vus = new Uint8Array(256);
      let pire = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const k = im.idx[y * W + x];
        if (vus[k]) continue;
        vus[k] = 1;
        pire = Math.max(pire, lum(vue(couleurDe(im.pal, k), dessous, poids)));
      }
      if ((encreDe(p, encre) + 0.05) / (pire + 0.05) < besoin) throw new Refus('low_contrast_image', `zone ${x0},${y0} (${couche})`);
    }
  }

  // ---- Sons (§ 2.3) ----
  function octetsSons(sons) {
    const out = [];
    for (const cue of CUES) {
      const notes = sons[cue] || [];
      if (notes.length > 255) throw new Refus('bad_sounds', `${cue} : trop de notes`);
      out.push(notes.length);
      for (const [hz, ms] of notes) {
        if (!Number.isInteger(hz) || !Number.isInteger(ms) || hz < 0 || ms < 0 || hz > 65535 || ms > 65535) throw new Refus('bad_sounds', `${cue} : note ${hz} Hz ${ms} ms`);
        out.push(hz & 0xFF, hz >> 8, ms & 0xFF, ms >> 8);
      }
    }
    const o = Uint8Array.from(out);
    lireSons(o); // mêmes bornes que l’imprimante
    return o;
  }

  function lireSons(d) {
    let p = 0, total = 0;
    const out = {};
    for (const cue of CUES) {
      if (p >= d.length) throw new Refus('bad_sounds', 'trop court');
      const n = d[p++];
      total += n;
      if (n > 16 || total > 64 || d.length - p < 4 * n) throw new Refus('bad_sounds', `${cue} : trop de notes`);
      const notes = [];
      for (let k = 0; k < n; k++, p += 4) notes.push([d[p] | (d[p + 1] << 8), d[p + 2] | (d[p + 3] << 8)]);
      for (const [hz, ms] of notes)
        if ((hz && (hz < 100 || hz > 8000)) || ms < 1 || ms > 2000) throw new Refus('bad_sounds', `${cue} : note ${hz} Hz ${ms} ms hors bornes`);
      if (notes.reduce((s, [, ms]) => s + ms, 0) > 4000) throw new Refus('bad_sounds', `${cue} : 4 s au plus`);
      if (notes.length) out[cue] = notes;
    }
    if (p !== d.length) throw new Refus('bad_sounds', 'octets en trop');
    return out;
  }

  // ---- Textes, somme, fichier ----
  const utf8 = (t) => new TextEncoder().encode(t);
  const controle = (t) => /[\u0000-\u001F\u007F]/.test(t);
  function texte(t, taille, vide, quoi) {
    const b = utf8(t);
    if (b.length >= taille) throw new Refus(`bad_${quoi}`, `${taille - 1} octets UTF-8 au plus`);
    if ((!vide && !b.length) || controle(t)) throw new Refus(`bad_${quoi}`, 'vide ou caractère de contrôle');
    const o = new Uint8Array(taille);
    o.set(b);
    return o;
  }
  function lireTexte(raw, vide, quoi) {
    const fin = raw.indexOf(0);
    if (fin < 0 || raw.subarray(fin).some((x) => x) || (fin === 0 && !vide)) throw new Refus(`bad_${quoi}`, 'texte terminé par 0 puis des 0');
    let t;
    try { t = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw.subarray(0, fin)); }
    catch { throw new Refus(`bad_${quoi}`, 'UTF-8'); }
    if (controle(t)) throw new Refus(`bad_${quoi}`, 'caractère de contrôle');
    return t;
  }

  const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  function crc32(d) { let c = 0xFFFFFFFF; for (const x of d) c = TABLE[(c ^ x) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  const hex8 = (n) => n.toString(16).padStart(8, '0');
  /** L’identifiant d’un thème sur l’imprimante (§ 2.1) : même nom et même catégorie = même thème */
  function identifiant(nom, categorie) { const a = utf8(nom), b = utf8(categorie), o = new Uint8Array(a.length + 1 + b.length); o.set(a); o.set(b, a.length + 1); return hex8(crc32(o)); }

  function assembler(t, sections) {
    const corps = ['art', 'tile', 'boot', 'sounds'].map((k) => sections[k] || new Uint8Array(0));
    const taille = HEADER + corps.reduce((s, b) => s + b.length, 0);
    if (taille > MAX_FILE) throw new Refus('too_big', `${taille} octets, ${MAX_FILE} au plus`);
    const o = new Uint8Array(taille), v = new DataView(o.buffer);
    o.set([0x4F, 0x44, 0x33, 0x54, 1]);
    v.setUint16(6, HEADER, true); v.setUint32(8, taille, true);
    o.set(texte(t.nom, 32, false, 'name'), 16);
    o.set(texte(t.categorie || '', 24, true, 'category'), 48);
    COLORS.forEach((k, i) => o.set([(t.couleurs[k] >> 16) & 0xFF, (t.couleurs[k] >> 8) & 0xFF, t.couleurs[k] & 0xFF], 72 + 3 * i));
    if (t.led != null) { o[87] = 1; o.set([(t.led >> 16) & 0xFF, (t.led >> 8) & 0xFF, t.led & 0xFF], 88); }
    let at = HEADER;
    corps.forEach((b, i) => {
      if (!b.length) return;
      v.setUint32(96 + 8 * i, at, true); v.setUint32(100 + 8 * i, b.length, true);
      o.set(b, at);
      at += b.length;
    });
    v.setUint32(12, crc32(o.subarray(16)), true);
    return o;
  }

  /** Un fichier .od3t ; t = { nom, categorie, couleurs: { accent, page_top, … } (entiers), led (entier ou null),
   *  fond et demarrage (RGBA 480 × 320, ou null), sons ({ boot: [[hz, ms], …], … }) }. Relu comme l’imprimante avant
   *  d’être rendu : { octets, resume, fond: { pal, idx } (l’image telle que l’imprimante la montrera) }. */
  function fabriquer(t) {
    verifierCouleurs(t.couleurs);
    const sections = {};
    let fond = null;
    if (t.fond) {
      fond = calmer(t.fond, t.couleurs);
      sections.art = art(fond.idx, W, H, fond.pal);
      sections.tile = vignette(rgbaDe(fond.pal, fond.idx));
    }
    if (t.demarrage) {
      // les 44 lignes du bas sont la bande de la progression (§ 2.2) : noires, elles ne coûtent presque rien
      const px = new Uint8Array(W * H * 3);
      for (let i = 0; i < W * 276; i++) for (let k = 0; k < 3; k++) px[3 * i + k] = t.demarrage[4 * i + k];
      const q = quantifier(px, 256);
      sections.boot = art(q.idx, W, H, q.pal);
    }
    if (CUES.some((c) => (t.sons?.[c] || []).length)) sections.sounds = octetsSons(t.sons);
    const octets = assembler(t, sections);
    return { octets, resume: lire(octets), fond };
  }

  /** Vérifie un fichier .od3t comme l’imprimante, sans jamais lire hors de ses bornes ; son résumé, avec ses images
   *  décodées. Un fichier refusé lève un Refus avec le code de PrusaLink. */
  function lire(d) {
    if (!(d instanceof Uint8Array)) d = new Uint8Array(d);
    if (d.length < HEADER) throw new Refus('too_small');
    if (d.length > MAX_FILE) throw new Refus('too_big');
    if (d[0] !== 0x4F || d[1] !== 0x44 || d[2] !== 0x33 || d[3] !== 0x54) throw new Refus('bad_magic');
    if (d[4] !== 1) throw new Refus('bad_version', String(d[4]));
    const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
    const crc = v.getUint32(12, true);
    if (v.getUint32(8, true) !== d.length || v.getUint16(6, true) !== HEADER) throw new Refus('bad_size');
    const nom = lireTexte(d.subarray(16, 48), false, 'name'), categorie = lireTexte(d.subarray(48, 72), true, 'category');
    const couleurs = {};
    COLORS.forEach((k, i) => { couleurs[k] = (d[72 + 3 * i] << 16) | (d[73 + 3 * i] << 8) | d[74 + 3 * i]; });
    const options = d[87];
    if (d[5] || options & ~1 || d.subarray(91, 96).some((x) => x) || (!(options & 1) && d.subarray(88, 91).some((x) => x)))
      throw new Refus('bad_layout', 'octets réservés');
    const sections = {};
    ['art', 'tile', 'boot', 'sounds'].forEach((k, i) => {
      const a = v.getUint32(96 + 8 * i, true), n = v.getUint32(100 + 8 * i, true);
      if ((n === 0 && a !== 0) || (n && (a < HEADER || a > d.length || n > d.length - a))) throw new Refus('bad_layout', k);
      for (const [autre, [oa, on]] of Object.entries(sections)) if (n && on && a < oa + on && oa < a + n) throw new Refus('bad_layout', `${k} chevauche ${autre}`);
      sections[k] = [a, n];
    });
    if (crc32(d.subarray(16)) !== crc) throw new Refus('bad_crc');
    verifierCouleurs(couleurs);
    const resume = { nom, categorie, id: identifiant(nom, categorie), taille: d.length, crc: hex8(crc), couleurs,
      led: options & 1 ? (d[88] << 16) | (d[89] << 8) | d[90] : null, sections: {}, images: {}, sons: {} };
    for (const [k, [, n]] of Object.entries(sections)) if (n) resume.sections[k] = n;
    const part = (k) => d.subarray(sections[k][0], sections[k][0] + sections[k][1]);
    if (sections.art[1]) { resume.images.art = lireArt(part('art'), W, H, 'art'); verifierZones(resume.images.art, couleurs); }
    if (sections.tile[1]) {
      if (sections.tile[1] > 32 * 1024) throw new Refus('bad_tile', '32 Ko au plus');
      resume.images.tile = lireArt(part('tile'), TILE_W, TILE_H, 'tile');
    }
    if (sections.boot[1]) resume.images.boot = lireArt(part('boot'), W, H, 'boot');
    if (sections.sounds[1]) resume.sons = lireSons(part('sounds'));
    return resume;
  }

  /** Le même thème sous un autre nom ou une autre catégorie : seul l’en-tête change (les images ne dépendent que des couleurs) */
  function renommer(octets, nom, categorie) {
    const o = Uint8Array.from(octets);
    o.set(texte(nom, 32, false, 'name'), 16);
    o.set(texte(categorie, 24, true, 'category'), 48);
    new DataView(o.buffer).setUint32(12, crc32(o.subarray(16)), true);
    return { octets: o, resume: lire(o) };
  }

  globalThis.OD3T = { W, H, MAX_FILE, CUES, COLORS, ZONES, WIN, TEXT, TEXT_SOFT, TEXT_MUTED, GLASS, TABS, Refus, contraste, palette,
    regles, corriger, calmer, rgbaDe, fabriquer, lire, renommer, identifiant, assembler, crc32 };
})();
