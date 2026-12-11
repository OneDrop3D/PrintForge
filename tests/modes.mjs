// Modes de tracé et couleurs (ui/stylo-modes.js, ui/stylo-couleurs.js ; formePhoto, modeAuto et composer de
// ui/stylo-geo.js), sans navigateur. Lancer : node tests/modes.mjs
// PLANCHES = dossier des planches PNG (d'office ~/Desktop/Prusa Firmware/maquettes/printforge-atelier/modes ; 0 : aucune).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ici = path.dirname(fileURLToPath(import.meta.url)), ui = path.join(ici, '..', 'ui');
for (const f of ['stylo-police.js', 'stylo-geo.js', 'stylo-temps.js', 'stylo-modes.js', 'stylo-couleurs.js']) vm.runInThisContext(fs.readFileSync(path.join(ui, f), 'utf8'), { filename: f });
const G = globalThis.StyloGeo, M = globalThis.StyloModes, C = globalThis.StyloCouleurs;

const resultats = [];
function essai(nom, f) { f(); resultats.push(nom); console.log('ok  ' + nom); }
const proche = (a, b, e) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b} (à ${e} près)`);
const longueur = (pts) => pts.reduce((a, p, i) => a + (i ? Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
const nbPoints = (traits) => traits.reduce((a, t) => a + t.points.length, 0);
const chrono = (f) => { const t0 = performance.now(), r = f(); return [r, performance.now() - t0]; };

/* ---------- Images fabriquées ---------- */
const lisse = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// un bruit lissé déterministe (valeurs au hasard sur une grille, interpolées), de 0 à 1
function bruit(graine) {
  const v = (i, j) => { let n = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(graine, 1013904223) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  return (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = lisse(0, 1, x - i), w = lisse(0, 1, y - j); return (v(i, j) * (1 - u) + v(i + 1, j) * u) * (1 - w) + (v(i, j + 1) * (1 - u) + v(i + 1, j + 1) * u) * w; };
}
// une image grise : f(u, v) de 0 (noir) à 1 (blanc), u et v de 0 à 1 ; ss × ss échantillons par pixel (bords adoucis)
function gris(w, h, f, ss = 1) {
  const g = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) s += Math.min(1, Math.max(0, f((x + (i + 0.5) / ss) / w, (y + (j + 0.5) / ss) / h)));
    g[y * w + x] = Math.round(255 * s / (ss * ss));
  }
  return { w, h, gris: g };
}
function couleurs(w, h, f, ss = 3) { // f(u, v) → [r, v, b] de 0 à 255
  const d = new Uint8ClampedArray(4 * w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = [0, 0, 0];
    for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) { const c = f((x + (i + 0.5) / ss) / w, (y + (j + 0.5) / ss) / h); s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; }
    d.set([s[0] / ss / ss, s[1] / ss / ss, s[2] / ss / ss, 255], 4 * (y * w + x));
  }
  return { w, h, rgba: d };
}
const degrade = (w = 1000, h = 400) => gris(w, h, (u) => 1 - u); // blanc à gauche, noir à droite
// un disque percé d'un trou décentré, et un anneau fin à côté (un trait)
const disque = (w = 1000, h = 700) => gris(w, h, (u, v) => {
  const x = u * w, y = v * h, d = Math.hypot(x - 350, y - 350), trou = Math.hypot(x - 400, y - 300) < 90, anneau = Math.abs(Math.hypot(x - 820, y - 350) - 110) < 4;
  return (d < 260 && !trou) || anneau ? 0.06 : 0.97;
}, 3);
// un portrait de synthèse : fond en dégradé, buste, cou, visage éclairé de gauche, cheveux, yeux, sourcils, nez, bouche
function portrait(w = 800, h = 1000) {
  const n = bruit(7), m = bruit(11), dans = (r, e = 0.04) => 1 - lisse(1 - e, 1 + e, r), el = (u, v, cx, cy, rx, ry) => ((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2;
  return gris(w, h, (u, v) => {
    let L = 0.93 - 0.3 * v + 0.05 * (m(u * 5, v * 5) - 0.5);
    const buste = el(u, v, 0.5, 1.12, 0.5, 0.36);
    L += (0.28 + 0.25 * lisse(0.2, 0.8, u) - L) * dans(buste, 0.02);
    L += (0.55 - 0.15 * lisse(0.45, 0.6, u) - L) * dans(el(u, v, 0.5, 0.78, 0.09, 0.14), 0.05);
    const tete = el(u, v, 0.5, 0.45, 0.21, 0.29);
    if (tete < 1.1) {
      const nx = (u - 0.5) / 0.21, ny = (v - 0.45) / 0.29, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      const eclaire = Math.max(0, -0.6 * nx - 0.35 * ny + 0.72 * nz);
      L += (0.32 + 0.6 * eclaire - L) * dans(tete, 0.03);
    }
    const cheveux = el(u, v, 0.5, 0.36, 0.25, 0.24);
    const front = v < 0.3 + 0.06 * Math.cos((u - 0.5) * 9) || Math.abs(u - 0.5) > 0.19;
    L += (0.1 + 0.18 * n(u * 40, v * 9) - L) * dans(cheveux, 0.03) * (front ? 1 : 0) * (v < 0.62 ? 1 : 1 - lisse(0.62, 0.7, v));
    for (const cx of [0.41, 0.59]) {
      L += (0.92 - L) * dans(el(u, v, cx, 0.45, 0.045, 0.018), 0.15);
      L += (0.12 - L) * dans(el(u, v, cx, 0.45, 0.017, 0.017), 0.15);
      L += (0.15 - L) * dans(el(u, v, cx, 0.395, 0.055, 0.009), 0.3);
    }
    L += (0.38 - L) * dans(el(u, v, 0.525, 0.52, 0.018, 0.06), 0.6) * 0.8;
    L += (0.25 - L) * dans(el(u, v, 0.5, 0.615, 0.075, 0.016), 0.2);
    return L;
  });
}
// une « photo » de bruit lissé, sur trois tailles
const photo = (w = 1000, h = 1000) => { const a = bruit(3), b = bruit(5), c = bruit(9); return gris(w, h, (u, v) => 0.08 + 0.84 * (0.55 * a(u * 4, v * 4) + 0.3 * b(u * 11, v * 11) + 0.15 * c(u * 30, v * 30))); };
// aplats colorés sur papier blanc : un disque rouge, un carré bleu posé dessus (il en cache une part), un triangle vert,
// cernés d'un trait noir de 6 px ; bords adoucis
const ROUGE = [229, 57, 53], BLEU = [30, 136, 229], VERT = [67, 160, 71];
function aplats(w = 900, h = 600) {
  return couleurs(w, h, (u, v) => {
    const x = u * w, y = v * h, carre = x > 380 && x < 620 && y > 180 && y < 420, disque = Math.hypot(x - 300, y - 260) < 170;
    const tri = y < 540 && y > 300 && Math.abs(x - 740) < (y - 300) * 0.55;
    const bord = (Math.abs(Math.hypot(x - 300, y - 260) - 170) < 3 && !carre) || (((Math.abs(x - 380) < 3 || Math.abs(x - 620) < 3) && y > 177 && y < 423) || ((Math.abs(y - 180) < 3 || Math.abs(y - 420) < 3) && x > 377 && x < 623));
    if (bord) return [20, 20, 20];
    if (carre) return BLEU;
    if (disque) return ROUGE;
    if (tri) return VERT;
    return [250, 250, 248];
  });
}
// une photo en couleurs (pour le CMJN) : ciel du bleu à l'orange, soleil, colline verte, boule rouge éclairée
function photoCouleur(w = 900, h = 600) {
  return couleurs(w, h, (u, v) => {
    let c = [70 + 180 * v, 120 + 60 * v, 220 - 150 * v];
    const soleil = Math.hypot(u - 0.75, v - 0.3);
    if (soleil < 0.08) c = [255, 220, 60];
    if (v > 0.62 + 0.08 * Math.sin(u * 5)) c = [40 + 40 * u, 120 + 50 * (1 - v), 40];
    const b = Math.hypot((u - 0.32) * 1.5, v - 0.62);
    if (b < 0.2) { const e = Math.max(0, 1 - Math.hypot((u - 0.28) * 1.5, v - 0.56) / 0.22); c = [140 + 115 * e, 20 + 110 * e * e, 20 + 90 * e * e]; }
    return c;
  }, 1);
}

/* ---------- Rendu au stylo, et PNG ---------- */
class Toile {
  constructor(w, h) { Object.assign(this, { w, h, rgb: new Float32Array(3 * w * h).fill(1) }); }
  // des traits (en px de la toile) à l'encre hex, pointe de rayon r px ; une même encre ne fonce pas où elle repasse,
  // deux encres se multiplient
  encre(traits, hex, r) {
    const { w, h } = this, cov = new Float32Array(w * h), c = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const capsule = (a, b) => {
      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - r - 1)), x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0]) + r + 1));
      const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - r - 1)), y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1]) + r + 1));
      const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5, t = l2 ? Math.min(1, Math.max(0, ((px - a[0]) * dx + (py - a[1]) * dy) / l2)) : 0;
        const v = Math.min(1, r + 0.5 - Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy));
        if (v > cov[y * w + x]) cov[y * w + x] = v;
      }
    };
    for (const t of traits) {
      const p = t.points;
      for (let i = 1; i < p.length; i++) { // les longs segments par bouts de 8 px : des boîtes petites
        const n = Math.max(1, Math.ceil(Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) / 8));
        for (let k = 0; k < n; k++) capsule([p[i - 1][0] + (p[i][0] - p[i - 1][0]) * k / n, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k / n], [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * (k + 1) / n, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * (k + 1) / n]);
      }
    }
    for (let i = 0; i < w * h; i++) if (cov[i] > 0) for (let k = 0; k < 3; k++) this.rgb[3 * i + k] *= 1 - cov[i] * (1 - c[k]);
  }
  // une image (gris ou rgba) posée dans le rectangle (x0 ; y0 ; l ; h) px, au plus proche
  image(img, x0, y0, l, hh) {
    for (let y = 0; y < hh; y++) for (let x = 0; x < l; x++) {
      const sx = Math.min(img.w - 1, Math.floor(x * img.w / l)), sy = Math.min(img.h - 1, Math.floor(y * img.h / hh)), i = sy * img.w + sx, j = 3 * ((y0 + y) * this.w + x0 + x);
      if (x0 + x < 0 || y0 + y < 0 || x0 + x >= this.w || y0 + y >= this.h) continue;
      for (let k = 0; k < 3; k++) this.rgb[j + k] = (img.rgba ? img.rgba[4 * i + k] : img.gris[i]) / 255;
    }
  }
  // une forme (mm, y vers le haut, centrée) au centre (cx ; cy) px, s px par mm, pointe de « pointe » mm ; encre : celle de chaque
  // trait (couleur), sinon « hex »
  forme(f, cx, cy, s, pointe = 0.5, hex = '1A1A1A') {
    const par = new Map();
    for (const t of f.traits) { const c = t.couleur || hex; if (!par.has(c)) par.set(c, []); par.get(c).push({ points: t.points.map(([x, y]) => [cx + x * s, cy - y * s]) }); }
    for (const [c, traits] of par) this.encre(traits, c, pointe * s / 2);
  }
  texte(chaine, cx, cy, hauteurPx) { this.forme(G.formeTexte(chaine, { hauteur: 10, alignement: 'centre' }), cx, cy, hauteurPx / 10, 0.9, '333333'); }
  cadre(x0, y0, l, hh) { this.encre([{ points: [[x0, y0], [x0 + l, y0], [x0 + l, y0 + hh], [x0, y0 + hh], [x0, y0]] }], 'C8C8C8', 0.5); }
  png() {
    const { w, h } = this, brut = Buffer.alloc((3 * w + 1) * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < 3 * w; x++) brut[y * (3 * w + 1) + 1 + x] = Math.round(255 * this.rgb[3 * y * w + x]);
    const bloc = (type, data) => { const t = Buffer.concat([Buffer.from(type), data]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(data.length); c.writeUInt32BE(zlib.crc32(t)); return Buffer.concat([l, t, c]); };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloc('IHDR', ihdr), bloc('IDAT', zlib.deflateSync(brut, { level: 6 })), bloc('IEND', Buffer.alloc(0))]);
  }
}
// le fichier tracé d'une forme posée au centre de la feuille, stylo feutre fin : poses (G0), longueur, durée
function tracerFichier(f, reglages = {}) {
  const stylos = [{ id: 1, nom: 'Noir', couleur: '000000', profil: 'feutre_fin', ...G.PROFILS.feutre_fin }];
  const { resultat } = G.composer({ orientation: 'portrait', objets: [{ id: 1, type: 'photo', x: 74, y: 88, echelle: 1, angle: 0, stylo: 1 }], stylos, genere_par: 'essai', reglages }, new Map([[1, f]]));
  return resultat ? { poses: (resultat.texte.match(/^G0 /gm) || []).length, longueur: resultat.plan.longueur, duree: resultat.plan.duree, texte: resultat.texte } : { poses: 0, longueur: 0, duree: 0, texte: '' };
}

/* ---------- Le schéma ---------- */
const TYPES = ['nombre', 'curseur', 'choix', 'case', 'angle', 'texte', 'couleur'], NIVEAUX = ['simple', 'avance', 'expert'];
const deuxLangues = (x) => Array.isArray(x) && x.length === 2 && x.every((s) => typeof s === 'string' && s.length > 0);
function schemaValide(r, ou) {
  assert.ok(typeof r.id === 'string' && r.id, ou);
  assert.ok(deuxLangues(r.nom) && deuxLangues(r.aide), `${ou} ${r.id} : nom et aide en français et en anglais`);
  assert.ok(TYPES.includes(r.type) && NIVEAUX.includes(r.niveau), `${ou} ${r.id} : type, niveau`);
  if (['nombre', 'curseur', 'angle'].includes(r.type)) assert.ok(r.min <= r.defaut && r.defaut <= r.max && r.pas > 0, `${ou} ${r.id} : bornes`);
  if (r.type === 'choix') assert.ok(r.choix.length > 1 && r.choix.every((c) => deuxLangues(c.nom)) && r.choix.some((c) => c.id === r.defaut), `${ou} ${r.id} : choix`);
  if (r.type === 'case') assert.equal(typeof r.defaut, 'boolean');
  if (r.bornes) assert.ok(r.bornes.length === 2 && r.bornes.every(deuxLangues), `${ou} ${r.id} : bornes`);
}

essai('Schéma : 11 modes dans l’ordre, chacun nommé, expliqué et réglé en français et en anglais ; un même id, un même sens', () => {
  assert.deepEqual(M.MODES.map((m) => m.id), ['trait', 'contours', 'hachures', 'contourHachures', 'concentrique', 'croisees', 'ondulees', 'spirale', 'continu', 'pointillisme', 'niveaux']);
  const vus = new Map();
  for (const m of M.MODES) {
    assert.ok(deuxLangues(m.nom) && deuxLangues(m.aide), m.id);
    assert.ok(m.pour.length && m.pour.every((p) => ['image', 'aplat', 'photo'].includes(p)), m.id);
    assert.ok(['exacte', 'palier', null].includes(m.echelle), m.id);
    for (const r of m.reglages) {
      schemaValide(r, m.id);
      if (vus.has(r.id)) assert.deepEqual(r, vus.get(r.id), `${r.id} pareil partout`);
      vus.set(r.id, r);
    }
  }
  // les réglages de la 0.1.16 gardent leur id (ceux des objets déjà enregistrés)
  for (const id of ['seuil', 'lissage', 'barbes', 'ecart', 'angleHachures']) assert.ok(vus.has(id), id);
  M.REMPLIR.forEach((r) => schemaValide(r, 'remplir'));
  C.REGLAGES.forEach((r) => schemaValide(r, 'couleurs'));
  assert.deepEqual(M.REMPLIR[1].si, { reglage: 'remplissage', vaut: ['hachures', 'croisees', 'concentrique'] });
});

essai('Les trois modes de la 0.1.16 : tracer rend les traits de formePhoto ; Contours et Hachures, ceux d’avant (tests/stylo.mjs)', () => {
  const img = disque(500, 350), k = G.PHOTO_COTE / 500;
  for (const [mode, valeurs, echelle] of [['trait', { seuil: 128 }, 1], ['contours', { seuil: 128, lissage: 30 }, 1.5], ['hachures', { seuil: 128, ecart: 2, angleHachures: 30 }, 0.7]]) {
    const f = G.formePhoto(img, { mode, ...valeurs }, echelle), t = M.tracer(mode, img, valeurs, { echelle });
    assert.equal(f.mode, mode);
    const enMm = t.map((x) => x.points.map(([a, b]) => [a * k - 50, 35 - b * k].map((v) => Math.round(v * 1e6))));
    assert.deepEqual(f.traits.map((x) => x.points.map((p) => p.map((v) => Math.round(v * 1e6)))), enMm, mode);
  }
  assert.throws(() => M.tracer('inconnu', img), /inconnu/);
  // un mode inconnu (un projet plus récent) : des contours, comme avant
  assert.equal(G.formePhoto(img, { mode: 'inconnu' }).traits.length, G.formePhoto(img, { mode: 'contours' }).traits.length);
});

/* ---------- Le mode Trait (retours du chantier E : petits cercles resserrés, croisements tordus) ---------- */
// des traits d'épaisseur e (px) le long de lignes brisées, bords adoucis
const traitsImage = (w, h, e, lignes) => gris(w, h, (u, v) => {
  const px = u * w, py = v * h;
  for (const l of lignes) for (let i = 1; i < l.length; i++) {
    const [a, b] = [l[i - 1], l[i]], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / L)) : 0;
    if (Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy) <= e / 2) return 0.08;
  }
  return 0.96;
}, 3);
const cercleL = (cx, cy, R, n = 120) => Array.from({ length: n + 1 }, (_, i) => [cx + R * Math.cos(2 * Math.PI * i / n), cy + R * Math.sin(2 * Math.PI * i / n)]);
const aDroite = (p, a, b) => Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]);

essai('Trait : un cercle garde son rayon, à 2 % près (un moyeu de 2,5 mm en traits de 2 mm compris)', () => {
  // (R, e) en px : le moyeu de la voiture de E à 0,05 mm/px (50, 40) et à 12 px par trait (15, 12) ; des cercles plus ordinaires
  for (const [R, e] of [[50, 40], [15, 12], [25, 10], [100, 12]]) {
    const W = Math.ceil(2 * R + 2 * e + 20), c = W / 2, t = G.traitsAuMilieu(traitsImage(W, W, e, [cercleL(c, c, R)]), 128, 0.05);
    assert.equal(t.length, 1, `R ${R}, e ${e}`);
    assert.ok(t[0].ferme);
    const r = t[0].points.reduce((a, p) => a + Math.hypot(p[0] - c, p[1] - c), 0) / t[0].points.length;
    proche(r, R, 0.02 * R);
    for (const p of t[0].points) proche(Math.hypot(p[0] - c, p[1] - c), R, Math.max(1, 0.03 * R)); // rond, pas seulement le bon rayon moyen
  }
});

essai('Trait : croisements en X (90°, 60°, 30°) et en T nets : position et angle à moins d’un demi-trait', () => {
  const centre = [300, 300];
  for (const [angle, e] of [[90, 12], [60, 12], [30, 12], [30, 40], ['T', 12], ['T', 40]]) {
    const T = angle === 'T', a = (T ? 90 : angle) * Math.PI / 180, L = 230;
    const barre = [[centre[0] - L, centre[1]], [centre[0] + L, centre[1]]];
    const autre = T ? [centre, [centre[0], centre[1] + L]] : [[centre[0] - L * Math.cos(a), centre[1] - L * Math.sin(a)], [centre[0] + L * Math.cos(a), centre[1] + L * Math.sin(a)]];
    const traits = G.traitsAuMilieu(traitsImage(600, 600, e, [barre, autre]), 128, 0.05), nom = `${T ? 'T' : 'X ' + angle + '°'}, trait de ${e} px`;
    assert.equal(traits.length, 2, nom);
    const dense = (t) => t.points.slice(1).flatMap((b, i) => { const a = t.points[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]))); return Array.from({ length: n }, (_, k) => [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); });
    // chaque ligne reste sur sa vraie droite près du croisement (à 4 traits autour) : elles ne se tordent pas l'une vers l'autre
    const [tb, ta] = [traits.find((t) => t.points.every((p) => aDroite(p, ...barre) < e)), traits.find((t) => t.points.some((p) => aDroite(p, ...barre) > 2 * e))];
    assert.ok(tb && ta, `${nom} : la barre et l’autre ligne`);
    for (const [t, d] of [[tb, barre], [ta, autre]]) for (const p of dense(t)) if (Math.hypot(p[0] - centre[0], p[1] - centre[1]) < 4 * e) assert.ok(aDroite(p, ...d) < e / 2, `${nom} : ${aDroite(p, ...d).toFixed(1)} px de sa droite`);
    // l'angle des deux lignes, lu entre 1 et 5 traits du croisement
    const direction = (t) => { const q = dense(t).filter((p) => { const r = Math.hypot(p[0] - centre[0], p[1] - centre[1]); return r > e && r < 5 * e; }); const [p0, p1] = [q[0], q[q.length - 1]]; return Math.atan2(p1[1] - p0[1], p1[0] - p0[0]); };
    let ecartAngle = Math.abs(((direction(ta) - direction(tb)) * 180 / Math.PI) % 180);
    if (ecartAngle > 90) ecartAngle = 180 - ecartAngle;
    assert.ok(Math.abs(ecartAngle - (T ? 90 : Math.min(angle, 180 - angle))) < 3, `${nom} : ${ecartAngle.toFixed(1)}°`);
    // le croisement (là où les deux lignes tracées se coupent), ou le bout du T, à moins d'un demi-trait de sa place
    let ici = null;
    if (T) ici = [ta.points[0], ta.points.at(-1)].reduce((m, p) => (p[1] < m[1] ? p : m));
    else for (let i = 1; i < ta.points.length && !ici; i++) for (let j = 1; j < tb.points.length && !ici; j++) {
      const [p, q, r, s] = [ta.points[i - 1], ta.points[i], tb.points[j - 1], tb.points[j]], d = (q[0] - p[0]) * (s[1] - r[1]) - (q[1] - p[1]) * (s[0] - r[0]);
      if (!d) continue;
      const u = ((r[0] - p[0]) * (s[1] - r[1]) - (r[1] - p[1]) * (s[0] - r[0])) / d, v = ((r[0] - p[0]) * (q[1] - p[1]) - (r[1] - p[1]) * (q[0] - p[0])) / d;
      if (u >= 0 && u <= 1 && v >= 0 && v <= 1) ici = [p[0] + u * (q[0] - p[0]), p[1] + u * (q[1] - p[1])];
    }
    assert.ok(ici && Math.hypot(ici[0] - centre[0], ici[1] - centre[1]) < e / 2, `${nom} : croisement en ${ici}`);
  }
});

essai('Réglages lus par le schéma : manquants d’origine, hors bornes ramenés dedans', () => {
  const img = degrade(300, 120), compte = (v) => M.tracer('croisees', img, v).length;
  assert.equal(compte({}), compte({ ton: 0, ecartTons: 1.2, directions: 4, angleHachures: 45 }));
  assert.equal(compte({ directions: 99 }), compte({ directions: 4 }));
  assert.equal(compte({ ecartTons: 0.01 }), compte({ ecartTons: 0.5 }));
  assert.equal(compte({ ecartTons: 'abc' }), compte({}));
});

/* ---------- Le mode automatique ---------- */
essai('Mode automatique : une photo (beaucoup de tons) → hachures croisées ; un dessin, des aplats → trait ou contours', () => {
  assert.equal(G.formePhoto(portrait(400, 500), { mode: 'auto', seuil: 128 }).mode, 'croisees');
  assert.equal(G.formePhoto(degrade(400, 200), { mode: 'auto', seuil: 128 }).mode, 'croisees');
  assert.equal(G.formePhoto(photo(300, 300), { mode: 'auto', seuil: 128 }).mode, 'croisees');
  // bords adoucis : des demi-teintes, mais seulement au bord des formes
  assert.equal(G.modeAuto(disque(500, 350), 128), 'contours');
  const anneau = gris(400, 400, (u, v) => (Math.abs(Math.hypot(u * 400 - 200, v * 400 - 200) - 150) < 3 ? 0.08 : 0.96), 3);
  assert.equal(G.modeAuto(anneau, 128), 'trait');
  // des aplats de couleur vus en gris : quelques tons seulement, pas une photo
  assert.equal(G.modeAuto(C.gris(aplats(450, 300)), 200), 'contours');
});

/* ---------- Chaque mode : bornes, limites, durée, même résultat d'une fois sur l'autre ---------- */
const PORTRAIT = portrait(), MESURES = [];
for (const m of M.MODES) essai(`Mode ${m.id} : une image de 1 000 px en moins de 2 s, dans les limites, le même tracé deux fois`, () => {
  const img = m.pour.includes('photo') ? PORTRAIT : disque();
  const [f, ms] = chrono(() => G.formePhoto(img, { mode: m.id, seuil: 128 }));
  assert.ok(ms < 2000, `${ms.toFixed(0)} ms`);
  assert.ok(f.traits.length > 0 && f.traits.length <= G.LIMITES.traits && nbPoints(f.traits) <= G.LIMITES.points);
  assert.equal(f.mode, m.id);
  for (const t of f.traits) for (const p of t.points) assert.ok(Math.abs(p[0]) <= f.l / 2 + 1e-6 && Math.abs(p[1]) <= f.h / 2 + 1e-6, `${m.id} : point hors du cadre ${p}`);
  assert.deepEqual(G.formePhoto(img, { mode: m.id, seuil: 128 }).traits, f.traits);
  const fi = tracerFichier(f);
  MESURES.push({ mode: m.id, image: m.pour.includes('photo') ? 'portrait 800×1000' : 'disque 1000×700', ms, traits: f.traits.length, points: nbPoints(f.traits), poses: fi.poses, metres: fi.longueur / 1000, minutes: fi.duree / 60 });
});

essai('Hachures croisées : rien sur le blanc, de plus en plus de lignes avec le sombre, toutes les directions dans le noir', () => {
  const img = degrade(1000, 400), traits = M.tracer('croisees', img, { directions: 4 });
  // l'encre par bande de 100 px, du blanc (gauche) au noir (droite)
  const bandes = new Array(10).fill(0);
  for (const t of traits) { const [a, b] = t.points, n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])); for (let i = 0; i < n; i++) bandes[Math.min(9, Math.floor((a[0] + (b[0] - a[0]) * (i + 0.5) / n) / 100))]++; }
  assert.ok(!traits.some((t) => t.points.some((p) => p[0] < 25)), 'rien dans le blanc (sombre sous 0,025)');
  for (let i = 1; i < 10; i++) assert.ok(bandes[i] >= bandes[i - 1] * 0.97, `de plus en plus d’encre : ${bandes}`);
  const angles = new Set(traits.filter((t) => Math.max(t.points[0][0], t.points[1][0]) > 950).map((t) => Math.round(Math.atan2(t.points[1][1] - t.points[0][1], t.points[1][0] - t.points[0][0]) * 180 / Math.PI + 360) % 180));
  assert.deepEqual([...angles].sort((a, b) => a - b), [0, 45, 90, 135]);
  // des traits droits, pas de miettes : au moins la moitié de l'écart (1,2 mm ; 0,1 mm par px)
  assert.ok(traits.every((t) => t.points.length === 2 && longueur(t.points) >= 5.9));
});

essai('Lignes ondulées et spirale : le papier reste blanc, la vague grandit avec le sombre', () => {
  const img = degrade(1000, 400), traits = M.tracer('ondulees', img, { angleHachures: 0, amplitude: 100 });
  // horizontales : l'écart à la ligne d'origine, mesuré sur chaque bande
  const ecartMax = new Array(10).fill(0);
  for (const t of traits) {
    const y0 = t.points.reduce((a, p) => a + p[1], 0) / t.points.length;
    for (const p of t.points) { const b = Math.min(9, Math.floor(p[0] / 100)); ecartMax[b] = Math.max(ecartMax[b], Math.abs(p[1] - y0)); }
    assert.ok(t.points[0][0] > 15, 'commence après le blanc');
  }
  assert.ok(ecartMax[9] > 6 && ecartMax[9] <= 7.6, `vague du noir : ${ecartMax[9].toFixed(1)} px (s/2 = 7,5)`);
  assert.ok(ecartMax[2] < ecartMax[5] && ecartMax[5] < ecartMax[9], ecartMax.map((v) => v.toFixed(1)).join(' '));
  // spirale sur une image toute grise : un seul trait, depuis le centre
  const gris50 = gris(600, 600, () => 0.5), s = M.tracer('spirale', gris50, {});
  assert.equal(s.length, 1);
  assert.ok(Math.hypot(s[0].points[0][0] - 300, s[0].points[0][1] - 300) < 3);
  assert.deepEqual(M.tracer('spirale', gris(300, 300, () => 1), {}), [], 'tout blanc : rien');
});

// deux segments [p, q] et [r, s] se coupent-ils (hors de leurs bouts) ?
const croisent = (p, q, r, s) => { const o = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])); return o(p, q, r) * o(p, q, s) < 0 && o(r, s, p) * o(r, s, q) < 0; };
essai('Trait continu : un seul trait par tous les points, plus serrés dans le sombre, sans croisement, en moins de 2 s pour 20 000 points', () => {
  const [t, ms] = chrono(() => M.tracer('continu', PORTRAIT, { points: 20000 }));
  assert.ok(ms < 2000, `${ms.toFixed(0)} ms`);
  assert.equal(t.length, 1);
  assert.ok(t[0].points.length > 19000 && t[0].points.length <= 20000, `${t[0].points.length} points`);
  // le chemin : pas d'arête qui en croise une autre (grille de cases pour ne comparer que les voisines)
  const p = t[0].points, cases = new Map(), c = 20;
  for (let i = 1; i < p.length; i++) { const k = Math.floor((p[i][0] + p[i - 1][0]) / 2 / c) + ',' + Math.floor((p[i][1] + p[i - 1][1]) / 2 / c); if (!cases.has(k)) cases.set(k, []); cases.get(k).push(i); }
  let croisements = 0, longues = 0;
  for (let i = 1; i < p.length; i++) {
    if (Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) > c) { longues++; continue; }
    const cx = Math.floor((p[i][0] + p[i - 1][0]) / 2 / c), cy = Math.floor((p[i][1] + p[i - 1][1]) / 2 / c);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) for (const j of cases.get((cx + dx) + ',' + (cy + dy)) || []) if (j > i + 1 && croisent(p[i - 1], p[i], p[j - 1], p[j])) croisements++;
  }
  assert.ok(croisements <= 0.002 * p.length, `${croisements} croisements, ${longues} longues arêtes`);
  // plus serrés dans le sombre : les cheveux (sombres) contre la joue éclairée
  const dans = (x0, y0, x1, y1) => p.filter(([x, y]) => x > x0 && x < x1 && y > y0 && y < y1).length;
  assert.ok(dans(300, 120, 500, 200) > 2 * dans(250, 420, 330, 500), `${dans(300, 120, 500, 200)} contre ${dans(250, 420, 330, 500)}`);
});

essai('Pointillisme : des points plus serrés dans le sombre ; taille 0 → une pose, gardée par le fichier quel que soit le stylo', () => {
  const img = degrade(1000, 400), f = G.formePhoto(img, { mode: 'pointillisme', points: 3000 });
  const sombre = f.traits.filter((t) => t.points[0][0] > 25).length, clair = f.traits.filter((t) => t.points[0][0] < -25).length;
  assert.ok(sombre > 2.5 * clair, `${sombre} contre ${clair}`);
  assert.ok(f.traits.every((t) => t.pose && t.points.length === 2));
  // feutre fin, trait minimal d'origine (1 pointe) : chaque pose devient un petit hexagone de 0,5 mm de tour, une pose
  // chacun ; deux points plus proches que la pointe sont raccordés (réglage du tracé)
  const fi = tracerFichier(f);
  assert.ok(fi.poses <= f.traits.length && fi.poses > 0.97 * f.traits.length, `${fi.poses} poses`);
  assert.equal(tracerFichier(f, { raccord: false }).poses, f.traits.length);
  // trait minimal 0 : presque une simple pose (descendre, 0,05 mm de tour, remonter)
  const nu = tracerFichier(f, { traitMinimal: 0, raccord: false }).texte;
  assert.equal((nu.match(/^G0 /gm) || []).length, f.traits.length);
  const pose = /^G0 X([\d.]+) Y([\d.]+) F9000\nG1 Z99\.90 F1200\n((?:G1 X[\d.]+ Y[\d.]+.*\n)*)G1 Z102\.00 F1200$/m.exec(nu);
  assert.ok(pose, 'une pose : aller, poser, lever');
  for (const [, x, y] of pose[3].matchAll(/X([\d.]+) Y([\d.]+)/g)) assert.ok(Math.hypot(x - pose[1], y - pose[2]) <= 0.021, 'sans bouger');
  // des ronds : taille en mm sur la feuille, à l'échelle de l'objet
  const ronds = G.formePhoto(img, { mode: 'pointillisme', points: 1000, taille: 1 }, 2);
  const r = ronds.traits[0].points.slice(0, -1), cx = r.reduce((a, q) => a + q[0], 0) / r.length, cy = r.reduce((a, q) => a + q[1], 0) / r.length;
  proche(Math.hypot(r[0][0] - cx, r[0][1] - cy) * 2, 0.5, 0.06); // 1 mm sur la feuille, à l'échelle 2 : 0,5 mm dans la forme
  assert.ok(ronds.traits.every((t) => t.ferme));
});

essai('Courbes de niveau : sur un dégradé, une courbe par niveau, à sa place ; le bord de l’image n’est pas tracé', () => {
  const img = degrade(1000, 300), traits = M.tracer('niveaux', img, { niveaux: 4, lissage: 0 });
  // les morceaux verticaux, à x = 1000 × k / 5 (le sombre monte de gauche à droite)
  const xs = traits.map((t) => t.points.reduce((a, p) => a + p[0], 0) / t.points.length).sort((a, b) => a - b);
  assert.equal(xs.length, 4);
  xs.forEach((x, i) => proche(x, 1000 * (i + 1) / 5, 15));
  const long = (a, b) => (a[0] < 1 && b[0] < 1) || (a[1] < 1 && b[1] < 1) || (a[0] > 999 && b[0] > 999) || (a[1] > 299 && b[1] > 299);
  for (const t of traits) t.points.slice(1).forEach((q, i) => assert.ok(!long(t.points[i], q), `le long du bord : ${t.points[i]} → ${q}`));
});

essai('Remplissage concentrique : le tour du disque, puis des tours tous les écarts vers l’intérieur ; une forme fine garde son tour', () => {
  const img = gris(1000, 1000, (u, v) => (Math.hypot(u - 0.5, v - 0.5) < 0.4 ? 0.05 : 0.97), 3), traits = M.tracer('concentrique', img, { ecart: 2, lissage: 0 });
  // 0,1 mm par px : écart 2 mm = 20 px ; rayon 400 px ; tours à 400 − 20 k
  const rayons = traits.map((t) => t.points.reduce((a, p) => a + Math.hypot(p[0] - 500, p[1] - 500), 0) / t.points.length).sort((a, b) => b - a);
  assert.equal(rayons.length, 20);
  rayons.forEach((r, k) => proche(r, 400 - 20 * k, 1.2));
  assert.ok(traits.every((t) => t.ferme));
  // l'anneau fin du disque (0,8 mm de large, moins que l'écart) : ses deux bords restent
  const fin = M.tracer('concentrique', disque(), { ecart: 1 }).filter((t) => Math.abs(Math.hypot(t.points[0][0] - 820, t.points[0][1] - 350) - 110) < 8);
  assert.equal(fin.length, 2);
});

essai('Contour et hachures : le tour, puis des hachures qui finissent sur lui, rien dans le trou', () => {
  const img = disque(), traits = M.tracer('contourHachures', img, { ecart: 1, angleHachures: 0 });
  const tours = traits.filter((t) => t.ferme), lignes = traits.filter((t) => !t.ferme);
  assert.equal(tours.length, 4, 'le disque, son trou, l’anneau dehors et dedans');
  const surTour = (p) => Math.min(...tours.flatMap((t) => t.points.slice(1).map((q, i) => G.ecartSegment(p, t.points[i], q))));
  for (const l of lignes.slice(0, 200)) for (const p of l.points) assert.ok(surTour(p) < 0.6, `bout à ${surTour(p).toFixed(2)} px du tour`);
  assert.ok(!lignes.some((l) => { const [a, b] = l.points; return Math.abs(a[1] - 300) < 80 && Math.min(a[0], b[0]) < 400 && Math.max(a[0], b[0]) > 400; }), 'rien dans le trou');
});

/* ---------- Remplir des formes fermées, en vecteurs ---------- */
essai('Remplir : hachures, croisées, concentrique ; règle pair-impair ; couleur par couleur ; « aucun » ne change rien', () => {
  const carre = (x0, y0, c, sens = 1) => { const p = [[x0, y0], [x0 + c, y0], [x0 + c, y0 + c], [x0, y0 + c], [x0, y0]]; return sens > 0 ? p : p.reverse(); };
  const forme = { traits: [{ points: carre(-20, -20, 40), ferme: true }, { points: carre(-5, -5, 10, -1), ferme: true }, { points: [[-30, 30], [30, 30]], ferme: false }], l: 60, h: 60 };
  assert.equal(M.remplir(forme, { remplissage: 'aucun' }), forme);
  const h = M.remplir(forme, { remplissage: 'hachures', ecart: 2, angle: 0 }), ajout = h.traits.slice(3);
  assert.equal(h.traits.length - 3, ajout.length);
  assert.equal(ajout.length, 20 + 5, '20 lignes, coupées en deux par le trou sur 5 d’entre elles');
  for (const t of ajout) { assert.equal(t.points[0][1], t.points[1][1]); assert.ok(!(Math.abs(t.points[0][1]) < 5 && Math.min(t.points[0][0], t.points[1][0]) < 0 && Math.max(t.points[0][0], t.points[1][0]) > 0), 'rien dans le trou'); }
  // le même sens qu'une image : 45° descend vers la droite (y vers le haut)
  const d = M.remplir(forme, { remplissage: 'hachures', ecart: 2, angle: 45 }).traits[3].points;
  assert.ok(Math.sign(d[1][0] - d[0][0]) === -Math.sign(d[1][1] - d[0][1]));
  const x = M.remplir(forme, { remplissage: 'croisees', ecart: 2, angle: 0 });
  assert.equal(x.traits.length - 3, 2 * ajout.length);
  const c = M.remplir({ traits: [{ points: carre(-20, -20, 40), ferme: true }], l: 40, h: 40 }, { remplissage: 'concentrique', ecart: 2 });
  assert.equal(c.traits.length - 1, 9, 'des carrés de plus en plus petits, le premier un écart dans le tour');
  proche(Math.max(...c.traits[1].points.map((p) => Math.abs(p[0]))), 18, 0.1);
  // deux couleurs : chacune remplie à part, ses lignes portent sa couleur
  const deux = M.remplir({ traits: [{ points: carre(-20, -20, 20), ferme: true, couleur: 'E53935' }, { points: carre(0, 0, 20), ferme: true, couleur: '1E88E5' }], l: 40, h: 40 }, { remplissage: 'hachures', ecart: 2, angle: 0 });
  assert.deepEqual([...new Set(deux.traits.slice(2).map((t) => t.couleur))].sort(), ['1E88E5', 'E53935']);
  assert.throws(() => M.remplir({ traits: [{ points: carre(-2000, -2000, 4000), ferme: true }], l: 4000, h: 4000 }, { remplissage: 'croisees', ecart: 0.3 }), (e) => e instanceof G.Limite);
});

/* ---------- Couleurs ---------- */
essai('Couleurs : Lab, CIEDE2000 (paires de Sharma, 2005), stylo le plus proche, du plus clair au plus foncé', () => {
  for (const [a, b, e] of [[[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425], [[50, 0, 0], [50, -1, 2], 2.3669], [[50, 2.49, -0.001], [50, -2.49, 0.0009], 7.1792],
    [[50, 2.49, -0.001], [50, -2.49, 0.0011], 7.2195], [[50, 2.5, 0], [73, 25, -18], 27.1492], [[50, 2.5, 0], [61, -5, 29], 22.8977], [[50, 2.5, 0], [56, -27, -3], 31.9030],
    [[50, 2.5, 0], [58, 24, 15], 19.4535], [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644]]) proche(C.deltaE(a, b), e, 5e-5);
  proche(C.deltaE('E53935', 'E53935'), 0, 1e-12);
  assert.deepEqual(C.lab('FFFFFF').map((v) => Math.round(v * 100) / 100 + 0), [100, 0, 0]);
  assert.deepEqual(C.lab('#ff0000').map((v) => Math.round(v * 100) / 100), [53.24, 80.09, 67.2]);
  const stylos = [{ id: 1, couleur: '000000' }, { id: 2, couleur: 'E53935' }, { id: 3, couleur: '1E88E5' }, { id: 4, couleur: 'FDD835' }];
  assert.equal(C.plusProche('C62828', stylos), 2);
  assert.equal(C.plusProche('#0D47A1', stylos), 3);
  assert.equal(C.plusProche('E53935', []), null);
  assert.deepEqual(C.ordreClairFonce(stylos), [4, 3, 2, 1]); // L : jaune 86, bleu 56, rouge 53, noir 0
});

essai('Séparer : trois couleurs et le papier trouvés, parts justes, le dessous caché n’est pas tracé, même résultat deux fois', () => {
  const img = aplats(), [s, ms] = chrono(() => C.separer(img, { n: 'auto' }));
  assert.ok(ms < 2000, `${ms.toFixed(0)} ms`);
  assert.equal(s.couleurs.length, 4, s.couleurs.map((c) => c.hex).join(' '));
  assert.ok(s.papier && C.deltaE(s.papier.hex, 'FAFAF8') < 2, JSON.stringify(s.papier));
  for (const vrai of [ROUGE, BLEU, VERT, [20, 20, 20]]) {
    const hex = vrai.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase(), c = s.couleurs.find((x) => C.deltaE(x.hex, hex) < 4);
    assert.ok(c, `${hex} parmi ${s.couleurs.map((x) => x.hex)}`);
  }
  // les parts : le carré bleu 240 × 240 sur 900 × 600 (cerne compris) ; rangées du plus clair au plus foncé
  proche(s.couleurs.find((x) => C.deltaE(x.hex, '1E88E5') < 4).part, 234 * 234 / 540000, 0.01);
  const L = s.couleurs.map((c) => C.lab(c.hex)[0]);
  assert.deepEqual(L, [...L].sort((a, b) => b - a));
  // sous le carré, le disque n'est pas rouge : la couche rouge n'y a rien
  const rouge = s.couches.find((x) => C.deltaE(x.hex, 'E53935') < 4).img.gris;
  assert.equal(rouge[300 * 900 + 450], 255);
  assert.equal(rouge[260 * 900 + 250], 0);
  // plus de mélanges : aucune couche n'est une couleur de bord (rose, violet…)
  assert.ok(s.couches.every((c) => c.part > 0.005));
  assert.equal(C.separer(img, { n: 'auto' }), s, 'gardé');
  assert.deepEqual(C.separer(aplats(), { n: 'auto' }).couleurs, s.couleurs, 'déterministe');
  // n imposé : 2 couleurs (les plus proches fondues), sans le papier ; papier gardé : une couche de plus
  assert.equal(C.separer(img, { n: 2 }).couches.length, 2);
  assert.equal(C.separer(img, { n: 'auto', papier: false }).couches.length, 5);
});

essai('CMJN : couleurs pures, gris, blanc ; quatre couches aux angles 15°, 75°, 0°, 45°', () => {
  const img = couleurs(4, 1, (u) => [[255, 0, 0], [0, 255, 255], [128, 128, 128], [255, 255, 255]][Math.floor(u * 4)], 1);
  const { couches } = C.cmjn(img), encre = (c, x) => 1 - couches[c].img.gris[x] / 255;
  assert.deepEqual(couches.map((c) => [c.hex, c.angle]), [['00AEEF', 15], ['EC008C', 75], ['FFF200', 0], ['000000', 45]]);
  assert.deepEqual([0, 1, 2, 3].map((c) => encre(c, 0)), [0, 1, 1, 0], 'rouge : magenta et jaune');
  assert.deepEqual([0, 1, 2, 3].map((c) => encre(c, 1)), [1, 0, 0, 0], 'cyan');
  assert.deepEqual([0, 1, 2, 3].map((c) => Math.round(encre(c, 2) * 100) / 100), [0, 0, 0, 0.5], 'gris : le noir seul');
  assert.deepEqual([0, 1, 2, 3].map((c) => encre(c, 3)), [0, 0, 0, 0], 'blanc : rien');
});

essai('Image en couleurs : traits marqués de leur couleur ; fusionner, ignorer ; composer choisit le stylo de chaque couleur', () => {
  const img = aplats(), f = G.formePhoto(img, { mode: 'couleurs' });
  assert.equal(f.mode, 'couleurs');
  assert.equal(f.couleurs.length, 4);
  assert.deepEqual(new Set(f.traits.map((t) => t.couleur)), new Set(f.couleurs));
  assert.deepEqual([f.l, f.h], [900 * (100 / 900), 600 * (100 / 900)], 'le cadre de l’image, comme une image grise');
  const noir = f.couches.find((c) => C.deltaE(c.couleur, '141414') < 5), rouge = f.couches.find((c) => C.deltaE(c.couleur, 'E53935') < 4), bleu = f.couches.find((c) => C.deltaE(c.couleur, '1E88E5') < 4);
  assert.equal(noir.mode, 'trait', 'le cerne fin : au trait');
  assert.equal(rouge.mode, 'contourHachures', 'un aplat : tour et hachures');
  // ignorer le noir ; fusionner le rouge dans le bleu ; un mode à soi pour le vert
  const vert = f.couches.find((c) => C.deltaE(c.couleur, '43A047') < 4);
  const g = G.formePhoto(img, { mode: 'couleurs', fusion: { [rouge.couleur]: bleu.couleur }, couches: { [noir.couleur]: { ignorer: true }, [vert.couleur]: { mode: 'contours' } } });
  assert.deepEqual(g.couleurs.sort(), [bleu.couleur, vert.couleur].sort());
  assert.equal(g.couches.find((c) => c.couleur === noir.couleur).mode, null);
  assert.equal(g.couches.find((c) => c.couleur === vert.couleur).mode, 'contours');
  proche(g.couches.find((c) => c.couleur === bleu.couleur).part, bleu.part + rouge.part, 1e-9);
  // composer : o.attribution, puis l'attribution du projet, puis o.stylo
  const stylos = [{ id: 1, nom: 'Noir', couleur: '000000', profil: 'feutre_fin' }, { id: 2, nom: 'Rouge', couleur: 'E53935', profil: 'feutre_fin' }, { id: 3, nom: 'Bleu', couleur: '1E88E5', profil: 'feutre_fin' }];
  const o = { id: 1, type: 'photo', x: 74, y: 90, echelle: 1, angle: 0, stylo: 1, attribution: { [rouge.couleur]: 2 } };
  const { resultat } = G.composer({ orientation: 'portrait', objets: [o], attribution: { [bleu.couleur]: 3 }, stylos, genere_par: 'essai' }, new Map([[1, f]]));
  const parStylo = resultat.plan.stylos.map((s) => s.nom);
  assert.deepEqual(parStylo, ['Noir', 'Rouge', 'Bleu']);
  // le rouge sur le stylo rouge : autant de traits que la couche rouge (raccords mis à part, ils ne font qu'en ôter)
  const longueurRouge = f.traits.filter((t) => t.couleur === rouge.couleur).reduce((a, t) => a + longueur(t.points), 0);
  proche(resultat.plan.stylos[1].longueur, longueurRouge, 0.02 * longueurRouge + 2);
  // l'en-tête : la façon de tracer chaque couche
  assert.match(resultat.texte, new RegExp(`^; reglage_image_1_mode = couleurs\n; reglage_image_1_couleur_${f.couleurs[0]} = `, 'm'));
  // CMJN : quatre couches en hachures croisées à une direction, aux angles d'imprimerie
  const p = G.formePhoto(photoCouleur(450, 300), { mode: 'cmjn' });
  assert.deepEqual(p.couches.map((c) => c.mode), ['croisees', 'croisees', 'croisees', 'croisees']);
  assert.deepEqual(p.couleurs, ['00AEEF', 'EC008C', 'FFF200', '000000']);
});

essai('Plusieurs couleurs : la couche noire (les contours du dessin) part au Trait, un seul passage par contour', () => {
  const img = aplats(), f = G.formePhoto(img, { mode: 'couleurs' }), noir = f.couches.find((c) => C.deltaE(c.couleur, '141414') < 5);
  assert.equal(noir.mode, 'trait', 'la règle de modeAuto : des traits fins');
  // les vrais contours : le carré (4 × 240 px) et l'arc du disque hors du carré (270° de 170 px de rayon) ; 100 mm pour 900 px
  const vrai = (4 * 240 + 170 * 1.5 * Math.PI) * 100 / 900, lg = (traits) => traits.reduce((a, t) => a + longueur(t.points), 0);
  proche(lg(f.traits.filter((t) => t.couleur === noir.couleur)), vrai, 0.08 * vrai);
  // en Contours, la même couche passerait deux fois : les deux bords de chaque trait
  const couche = C.separer(img, { n: 'auto' }).couches.find((c) => c.hex === noir.couleur).img;
  assert.ok(lg(G.formePhoto(couche, { mode: 'contours', seuil: 128 }).traits) > 1.8 * vrai);
});

essai('Couches données par l’image (format de Stylo3D.image) : une pièce rouge, une sans couleur (le stylo de l’objet)', () => {
  const w = 600, h = 400, rond = gris(w, h, (u, v) => (Math.hypot(u * w - 200, v * h - 200) < 120 ? 0.05 : 1)), anneau = gris(w, h, (u, v) => (Math.abs(Math.hypot(u * w - 430, v * h - 200) - 100) < 5 ? 0.05 : 1), 3);
  const union = Uint8Array.from(rond.gris, (v, i) => Math.min(v, anneau.gris[i]));
  const img = { w, h, gris: union, mmParPx: 0.05, couches: [{ couleur: 'E53935', gris: rond.gris }, { couleur: null, gris: anneau.gris }] };
  const f = G.formePhoto(img, { mode: 'auto' });
  assert.deepEqual(f.couches.map((c) => [c.couleur, c.mode]), [['E53935', 'contours'], [null, 'trait']]);
  assert.equal(f.mode, 'auto', 'deux modes différents');
  assert.deepEqual(f.couleurs, ['E53935']);
  assert.ok(f.traits.some((t) => t.couleur === 'E53935') && f.traits.some((t) => !('couleur' in t)));
  // la taille : comme une image grise (PHOTO_COTE au grand côté ; la taille réelle passe par l'échelle de l'objet)
  assert.deepEqual([f.l, f.h], [100, 400 * (100 / 600)]);
  const stylos = [{ id: 1, nom: 'Noir', couleur: '000000', profil: 'feutre_fin' }, { id: 2, nom: 'Rouge', couleur: 'E53935', profil: 'feutre_fin' }];
  const { resultat } = G.composer({ orientation: 'portrait', objets: [{ id: 1, type: '3d', x: 74, y: 90, echelle: 1, angle: 0, stylo: 1, attribution: { E53935: 2 } }], stylos }, new Map([[1, f]]));
  assert.deepEqual(resultat.plan.stylos.map((s) => s.nom), ['Noir', 'Rouge']);
  // un seul mode demandé : il vaut pour chaque pièce ; une pièce ignorée par sa couleur, celle sans couleur par « null »
  const g = G.formePhoto(img, { mode: 'contours', couches: { null: { ignorer: true } } });
  assert.deepEqual(g.couches.map((c) => c.mode), ['contours', null]);
  assert.equal(g.mode, 'contours');
});

essai('Composer : un nouveau mode écrit ses réglages dans l’en-tête ; les trois de la 0.1.16 écrivent les mêmes lignes qu’avant', () => {
  const f = G.formePhoto(degrade(300, 120), { mode: 'croisees', directions: 2 });
  const stylos = [{ id: 1, nom: 'x', couleur: '000000', profil: 'bille' }];
  const { resultat } = G.composer({ orientation: 'portrait', stylos, objets: [{ id: 1, type: 'photo', x: 74, y: 90, echelle: 1, angle: 0, mode: 'croisees', directions: 2, stylo: 1 }] }, new Map([[1, f]]));
  const lignes = resultat.texte.split('\n').filter((l) => l.startsWith('; reglage_image_1_'));
  assert.deepEqual(lignes, ['; reglage_image_1_mode = croisees', '; reglage_image_1_ton = 0', '; reglage_image_1_ecartTons = 1.2', '; reglage_image_1_directions = 2', '; reglage_image_1_angleHachures = 45']);
});

essai('Limites : un tracé trop chargé s’arrête avec la limite atteinte (traits, points)', () => {
  const img = gris(1000, 1000, (u, v) => 0.5 + 0.47 * Math.sin(u * 1000 / 7) * Math.cos(v * 1000 / 9)); // un motif serré
  assert.throws(() => G.formePhoto(img, { mode: 'croisees', ecartTons: 0.5, directions: 4 }, 4), (e) => e instanceof G.Limite && e.limite === 'traits');
  assert.throws(() => G.formePhoto(img, { mode: 'ondulees', ecartVagues: 0.5, onde: 0.5 }, 4), (e) => e instanceof G.Limite && e.limite === 'points');
});

/* ---------- Mesures et planches ---------- */
console.log('\n    mode             image               durée    traits   points   poses   longueur   tracé');
for (const x of MESURES) console.log(`    ${x.mode.padEnd(16)} ${x.image.padEnd(18)} ${x.ms.toFixed(0).padStart(5)} ms ${String(x.traits).padStart(8)} ${String(x.points).padStart(8)} ${String(x.poses).padStart(7)} ${x.metres.toFixed(1).padStart(7)} m ${x.minutes.toFixed(0).padStart(5)} min`);

const dossier = process.env.PLANCHES === '0' ? null : process.env.PLANCHES || path.join(os.homedir(), 'Desktop', 'Prusa Firmware', 'maquettes', 'printforge-atelier', 'modes');
if (dossier) {
  fs.mkdirSync(dossier, { recursive: true });
  const CASE = 470, TITRE = 46;
  /* Une planche, 4 cases de large : l'image d'origine, puis chaque forme, pointe de 0,5 mm. Chaque case est dessinée
     à part (rognée à son bord). s : px par mm (4 : une forme de 100 mm tient dans 400 px) ; centre : le point de la forme
     (mm) au milieu de la case, pour une vue agrandie. */
  const planche = (nom, img, cellules, { s = 4, centre = [0, 0] } = {}) => {
    const n = cellules.length + 1, cols = 4, toile = new Toile(cols * CASE, Math.ceil(n / cols) * (CASE + TITRE));
    const k = G.PHOTO_COTE / Math.max(img.w, img.h);
    const poser = (i, titre, dessin) => {
      const x0 = (i % cols) * CASE, y0 = Math.floor(i / cols) * (CASE + TITRE), c = new Toile(CASE - 8, CASE - 8);
      dessin(c, (CASE - 8) / 2 - centre[0] * s, (CASE - 8) / 2 + centre[1] * s);
      for (let y = 0; y < c.h; y++) toile.rgb.set(c.rgb.subarray(3 * y * c.w, 3 * (y + 1) * c.w), 3 * ((y0 + TITRE + y) * toile.w + x0 + 4));
      toile.cadre(x0 + 2, y0 + 2, CASE - 4, CASE + TITRE - 4);
      toile.texte(titre, x0 + CASE / 2, y0 + 24, Math.min(20, 20 * (CASE - 30) / G.largeurTexte(titre, 20))); // un titre trop long rétrécit
    };
    poser(0, 'Image d’origine', (c, cx, cy) => c.image(img, Math.round(cx - img.w * k * s / 2), Math.round(cy - img.h * k * s / 2), Math.round(img.w * k * s), Math.round(img.h * k * s)));
    cellules.forEach(([titre, f], i) => poser(i + 1, titre, (c, cx, cy) => c.forme(f, cx, cy, s)));
    fs.writeFileSync(path.join(dossier, nom), toile.png());
    console.log(`    planche : ${path.join(dossier, nom)}`);
  };
  const tous = (img, modes = M.MODES) => modes.map((m) => [m.nom[0], G.formePhoto(img, { mode: m.id, seuil: 128 })]);
  const tons = M.MODES.filter((m) => m.pour.includes('photo'));
  planche('modes-portrait.png', PORTRAIT, tous(PORTRAIT));
  // à l'échelle du stylo : 30 mm autour de l'œil gauche, 15 px par mm
  planche('modes-portrait-zoom.png', PORTRAIT, tous(PORTRAIT, tons), { s: 15, centre: [-6, 2] });
  planche('modes-degrade.png', degrade(), tous(degrade()));
  planche('modes-disque.png', disque(), tous(disque()));
  planche('modes-disque-zoom.png', disque(), tous(disque(), M.MODES.filter((m) => m.pour.includes('aplat'))), { s: 15, centre: [-15, 15] });
  const ap = aplats(), pc = photoCouleur();
  const fc = G.formePhoto(ap, { mode: 'couleurs' }), nomDe = (id) => M.MODES.find((m) => m.id === id).nom[0];
  planche('couleurs.png', ap, [
    ['Plusieurs couleurs', fc],
    // chaque couche telle qu'elle est tracée dans « Plusieurs couleurs », son mode dans le titre
    ...fc.couches.map((c) => [`${c.couleur}, ${Math.round(c.part * 100)} % : ${nomDe(c.mode)}`, { ...fc, traits: fc.traits.filter((t) => t.couleur === c.couleur) }]),
    ['CMJN (photo en couleurs)', G.formePhoto(pc, { mode: 'cmjn' })],
  ]);
  const seule = (hex) => G.formePhoto(pc, { mode: 'cmjn', couches: Object.fromEntries(C.ENCRES.filter((e) => e.hex !== hex).map((e) => [e.hex, { ignorer: true }])) });
  planche('cmjn.png', pc, [['CMJN, les quatre encres', G.formePhoto(pc, { mode: 'cmjn' })], ...C.cmjn(pc).couches.map((c) => [`${c.nom[0]}, ${c.angle} degrés`, seule(c.hex)])]);
  // remplir des formes en vecteurs : un carré percé et deux disques de couleur
  const carre = (x0, y0, c) => [[x0, y0], [x0 + c, y0], [x0 + c, y0 + c], [x0, y0 + c], [x0, y0]], rond = (cx, cy, r) => Array.from({ length: 73 }, (_, i) => [cx + r * Math.cos(i * Math.PI / 36), cy + r * Math.sin(i * Math.PI / 36)]);
  const vecteur = { traits: [{ points: carre(-40, -30, 50), ferme: true }, { points: rond(-15, -5, 12), ferme: true }, { points: rond(25, 20, 18), ferme: true, couleur: 'E53935' }, { points: rond(35, -20, 14), ferme: true, couleur: '1E88E5' }], l: 100, h: 80 };
  planche('remplir.png', { w: 1, h: 1, gris: new Uint8Array([255]) }, M.REMPLIR[0].choix.map((c) => [`Remplir : ${c.nom[0]}`, M.remplir(vecteur, { remplissage: c.id, ecart: 1.5, angle: 45 })]));

  /* Le mode Trait sur deux voitures : celle de l'utilisateur (son PNG, lu sans copie, préparé comme la page : fond blanc,
     seuil d'Otsu, recadrée, traits de ~12 px) et une silhouette murale refaite d'après la géométrie du chantier E (traits
     de 2 mm, 0,05 mm par pixel). Le tracé en rouge sur l'image pâlie. */
  const lirePng = (buf) => {
    let i = 8, w, h, type;
    const idat = [];
    while (i < buf.length) { const n = buf.readUInt32BE(i), t = buf.toString('latin1', i + 4, i + 8), d = buf.subarray(i + 8, i + 8 + n); if (t === 'IHDR') [w, h, type] = [d.readUInt32BE(0), d.readUInt32BE(4), d[9]]; else if (t === 'IDAT') idat.push(d); i += 12 + n; }
    const brut = zlib.inflateSync(Buffer.concat(idat)), o = { 0: 1, 2: 3, 4: 2, 6: 4 }[type], st = w * o, px = new Uint8Array(h * st), g = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0, f = brut[y * (st + 1)]; x < st; x++) {
      const a = x >= o ? px[y * st + x - o] : 0, b = y ? px[(y - 1) * st + x] : 0, c = x >= o && y ? px[(y - 1) * st + x - o] : 0, v = brut[y * (st + 1) + 1 + x];
      const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
      px[y * st + x] = (v + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]) & 255;
    }
    for (let k = 0; k < w * h; k++) { const q = (j) => px[k * o + Math.min(j, o - 1)], al = o === 4 ? px[k * 4 + 3] / 255 : o === 2 ? px[k * 2 + 1] / 255 : 1; g[k] = Math.round((0.299 * q(0) + 0.587 * q(1) + 0.114 * q(2)) * al + 255 * (1 - al)); }
    return { w, h, gris: g };
  };
  const commeLaPage = (img) => {
    const s = G.seuilAuto(img.gris), b = G.boiteEncre(img, s, Math.round(Math.max(img.w, img.h) * 0.01));
    const rendre = (cote) => {
      const k = cote / Math.max(b.w, b.h), W = Math.max(1, Math.round(b.w * k)), H = Math.max(1, Math.round(b.h * k)), g = new Uint8Array(W * H), v = (x, y) => img.gris[(b.y + y) * img.w + b.x + x];
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const fx = Math.min(b.w - 1.001, Math.max(0, (x + 0.5) / k - 0.5)), fy = Math.min(b.h - 1.001, Math.max(0, (y + 0.5) / k - 0.5)), x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0;
        g[y * W + x] = Math.round((v(x0, y0) * (1 - ax) + v(x0 + 1, y0) * ax) * (1 - ay) + (v(x0, y0 + 1) * (1 - ax) + v(x0 + 1, y0 + 1) * ax) * ay);
      }
      return { w: W, h: H, gris: g };
    };
    let cote = Math.min(1600, Math.max(b.w, b.h)), d = rendre(cote);
    const e = G.epaisseurTraits(d, s);
    if (e > 0 && (e < 10 || e > 14)) { const voulu = Math.round(Math.min(3200, Math.max(600, cote * 12 / e))); if (Math.abs(voulu - cote) > 40) d = rendre(voulu); }
    return [d, s];
  };
  // la silhouette de E : chaque segment posé en gélule de 1 mm de rayon, 0,05 mm par pixel
  const arc = (cx, cy, r, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
  const VOITURE_E = [[[18, 8], [2, 8], [1, 13], [6, 16], [30, 20], [52, 24], [70, 37], [92, 37], [112, 28], [134, 21], [141, 15], [141, 8], [122, 8]],
    arc(110, 10, 12, 0, 180, 24), [[98, 8], [42, 8]], arc(30, 10, 12, 0, 180, 24), [[58, 25], [73, 34], [90, 34], [106, 27], [58, 25]], [[64, 9], [64, 24]],
    arc(30, 10, 8.5, 0, 360, 48), arc(110, 10, 8.5, 0, 360, 48), arc(30, 10, 2.5, 0, 360, 16), arc(110, 10, 2.5, 0, 360, 16)];
  const silhouette = (() => {
    const mm = 0.05, W = Math.round(144 / mm), H = Math.round(40 / mm), g = new Uint8Array(W * H).fill(255), X = (x) => (x + 1) / mm, Y = (y) => (39 - y) / mm, r = 1 / mm;
    for (const l of VOITURE_E) for (let i = 1; i < l.length; i++) {
      const a = [X(l[i - 1][0]), Y(l[i - 1][1])], b = [X(l[i][0]), Y(l[i][1])], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
      for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1]) - r)); y <= Math.min(H - 1, Math.ceil(Math.max(a[1], b[1]) + r)); y++)
        for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0]) - r)); x <= Math.min(W - 1, Math.ceil(Math.max(a[0], b[0]) + r)); x++) {
          const t = L ? Math.max(0, Math.min(1, ((x + 0.5 - a[0]) * dx + (y + 0.5 - a[1]) * dy) / L)) : 0;
          if (Math.hypot(x + 0.5 - a[0] - t * dx, y + 0.5 - a[1] - t * dy) <= r) g[y * W + x] = 15;
        }
    }
    return { w: W, h: H, gris: g };
  })();
  const PNG_UTILISATEUR = path.join(os.homedir(), 'Downloads', 'screenshot-2023-06-11-143751.png'), voitures = [];
  if (fs.existsSync(PNG_UTILISATEUR)) voitures.push(['La voiture de l’utilisateur (son PNG)', ...commeLaPage(lirePng(fs.readFileSync(PNG_UTILISATEUR)))]);
  voitures.push(['Silhouette murale (géométrie du chantier E), traits de 2 mm', silhouette, 128]);
  const LV = 1500, HV = 520, tv = new Toile(LV, HV * voitures.length + HV);
  const sur = (img, f, x0, y0, l, h, s, cx, cy) => { // l'image pâlie, puis le tracé, dans le rectangle (x0 ; y0 ; l ; h) de la toile
    const c = new Toile(l, h), k = G.PHOTO_COTE / Math.max(img.w, img.h);
    for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) {
      const ix = Math.floor(((x - l / 2) / s + cx + img.w * k / 2) / k), iy = Math.floor((img.h * k / 2 - ((h / 2 - y) / s + cy)) / k);
      const v = ix >= 0 && iy >= 0 && ix < img.w && iy < img.h ? img.gris[iy * img.w + ix] / 255 : 1;
      c.rgb.fill(1 - (1 - v) * 0.28, 3 * (y * l + x), 3 * (y * l + x) + 3);
    }
    c.forme({ traits: f.traits.map((t) => ({ ...t, couleur: 'E53935' })) }, l / 2 - cx * s, h / 2 + cy * s, s, Math.max(0.25, 3 / s));
    for (let y = 0; y < h; y++) tv.rgb.set(c.rgb.subarray(3 * y * l, 3 * (y + 1) * l), 3 * ((y0 + y) * tv.w + x0));
  };
  voitures.forEach(([nom, img, seuil], i) => {
    const [f, ms] = chrono(() => G.formePhoto(img, { mode: 'trait', seuil })), fi = tracerFichier(f), s = Math.min((LV - 40) / f.l, (HV - 70) / f.h);
    sur(img, f, 20, i * HV + 50, LV - 40, HV - 60, s, 0, 0);
    tv.texte(`${nom} : ${f.traits.length} traits, ${fi.poses} poses, ${ms.toFixed(0)} ms`, LV / 2, i * HV + 26, 22);
  });
  // la silhouette de près : la roue avant (moyeu, pneu, arche, ligne de caisse), 24 px par mm du dessin
  const fe = G.formePhoto(silhouette, { mode: 'trait', seuil: 128 }), ke = 100 / 144, roue = [(30 + 1 - 72) * ke, (10 - 39 + 20) * ke];
  sur(silhouette, fe, 20, voitures.length * HV + 50, LV - 40, HV - 60, 24, roue[0] + 8, roue[1] + 1);
  tv.texte('De près : moyeu rond, croisements nets ; là où arche, caisse et pneu se fondent, le milieu de la tache', LV / 2, voitures.length * HV + 26, 20);
  fs.writeFileSync(path.join(dossier, 'trait-voitures.png'), tv.png());
  console.log(`    planche : ${path.join(dossier, 'trait-voitures.png')}`);
}

console.log(`\n${resultats.length} essais réussis.`);
