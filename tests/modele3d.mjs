// Modèles 3D (ui/stylo-3d.js) : lire un STL ou un 3MF, en faire une image, sans navigateur. Lancer : node tests/modele3d.mjs
// BASE = un STL à regarder (lecture seule ; par défaut la base de l'utilisateur, essai sauté s'il manque) ;
// PLANCHE = dossier des planches PNG (par défaut ~/Desktop/Prusa Firmware/maquettes/printforge-atelier/modele3d ; « non » : aucune).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ici = path.dirname(fileURLToPath(import.meta.url)), ui = path.join(ici, '..', 'ui');
for (const f of ['stylo-police.js', 'stylo-geo.js', 'stylo-3d.js']) vm.runInThisContext(fs.readFileSync(path.join(ui, f), 'utf8'), { filename: f });
const G = globalThis.StyloGeo, S = globalThis.Stylo3D;
const BASE = process.env.BASE || path.join(os.homedir(), 'Documents/core one Ecriture/outils palteau/Base plateau.stl');
const PLANCHE = process.env.PLANCHE || path.join(os.homedir(), 'Desktop/Prusa Firmware/maquettes/printforge-atelier/modele3d');

const resultats = [];
function essai(nom, f) { f(); resultats.push(nom); console.log('ok  ' + nom); }
const proche = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b}`);
const chrono = (f) => { const t = performance.now(), r = f(); return [r, performance.now() - t]; };
const mesures = [];
const mesurer = (nom, ms) => { mesures.push(`${nom} : ${ms.toFixed(0)} ms`); return ms; };

/* ---------- Fabriquer des modèles ---------- */
// Un relief en cases carrées de c mm : H[j][i] (lignes depuis le haut, y vers le haut) monte de 0 à H mm. Maillage fermé,
// triangles dans le sens direct vus de dehors : dessus, dessous, et des murs là où la hauteur baisse.
function relief(H, c = 0.25) {
  const nl = H.length, nc = H[0].length, t = [], ht = (i, j) => (i < 0 || j < 0 || i >= nc || j >= nl ? 0 : H[j][i]);
  const quad = (a, b, d, e) => t.push([a, b, d], [a, d, e]);
  for (let j = 0; j < nl; j++) for (let i = 0; i < nc; i++) {
    const z = ht(i, j);
    if (!z) continue;
    const x0 = i * c, x1 = x0 + c, y1 = (nl - j) * c, y0 = y1 - c;
    quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);
    quad([x0, y0, 0], [x0, y1, 0], [x1, y1, 0], [x1, y0, 0]);
    const e = ht(i + 1, j), o = ht(i - 1, j), n = ht(i, j - 1), s = ht(i, j + 1);
    if (e < z) quad([x1, y0, e], [x1, y1, e], [x1, y1, z], [x1, y0, z]);
    if (o < z) quad([x0, y1, o], [x0, y0, o], [x0, y0, z], [x0, y1, z]);
    if (n < z) quad([x1, y1, n], [x0, y1, n], [x0, y1, z], [x1, y1, z]);
    if (s < z) quad([x0, y0, s], [x1, y0, s], [x1, y0, z], [x0, y0, z]);
  }
  return t;
}
const grille = (nc, nl, f) => Array.from({ length: nl }, (_, j) => Array.from({ length: nc }, (_, i) => f(i, j)));
const deplacer = (tris, [dx, dy, dz]) => tris.map((t) => t.map(([x, y, z]) => [x + dx, y + dy, z + dz]));
const retourner = (tris) => tris.map(([a, b, c]) => [a, c, b]);
// Une boîte fermée (x0 y0 z0 → x1 y1 z1)
const boite = (x0, y0, z0, x1, y1, z1) => deplacer(relief([[z1 - z0]], 1).map((t) => t.map(([x, y, z]) => [x * (x1 - x0), y * (y1 - y0), z])), [x0, y0, z0]);

// Ma silhouette de voiture : des traits (milieux, en mm, y vers le haut), de 2 mm de large, en relief de 3 mm (cases de 0,25)
const cercle = (cx, cy, r, a0 = 0, a1 = 360, n = 48) => Array.from({ length: n + 1 }, (_, k) => { const a = (a0 + (a1 - a0) * k / n) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
const VOITURE = [
  [[18, 8], [2, 8], [1, 13], [6, 16], [30, 20], [52, 24], [70, 37], [92, 37], [112, 28], [134, 21], [141, 15], [141, 8], [122, 8]],
  cercle(110, 10, 12, 0, 180, 24), [[98, 8], [42, 8]], cercle(30, 10, 12, 0, 180, 24),
  [[58, 25], [73, 34], [90, 34], [106, 27], [58, 25]], [[64, 9], [64, 24]],
  cercle(30, 10, 8.5), cercle(110, 10, 8.5), cercle(30, 10, 2.5, 0, 360, 16), cercle(110, 10, 2.5, 0, 360, 16),
];
function distanceTraits(p, lignes) {
  let d = Infinity;
  for (const l of lignes) for (let k = 1; k < l.length; k++) {
    const [ax, ay] = l[k - 1], [bx, by] = l[k], vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
    const t = l2 ? Math.max(0, Math.min(1, ((p[0] - ax) * vx + (p[1] - ay) * vy) / l2)) : 0;
    d = Math.min(d, Math.hypot(ax + t * vx - p[0], ay + t * vy - p[1]));
  }
  return d;
}
const C_VOITURE = 0.25, X0V = -1, Y0V = -2; // les cases de la voiture partent de (−1 ; −2)
const masqueVoiture = grille(Math.ceil(146 / C_VOITURE), Math.ceil(44 / C_VOITURE), (i, j, nl = Math.ceil(44 / C_VOITURE)) =>
  (distanceTraits([X0V + (i + 0.5) * C_VOITURE, Y0V + (nl - j - 0.5) * C_VOITURE], VOITURE) <= 1 ? 3 : 0));
const voiture = deplacer(relief(masqueVoiture, C_VOITURE), [X0V, Y0V, 0]);

/* ---------- Écrire les fichiers ---------- */
function stlBinaire(tris, { entete = 'PrintForge essai', normales = 'justes', annonce = tris.length, fin = 0 } = {}) {
  const b = Buffer.alloc(84 + 50 * tris.length + fin);
  b.write(entete.slice(0, 80), 0, 'latin1');
  b.writeUInt32LE(annonce, 80);
  tris.forEach((t, i) => {
    const p = 84 + 50 * i, n = normales === 'fausses' ? [Math.sin(i), 7, -3] : normales === 'nulles' ? [0, 0, 0] : normale(t);
    n.forEach((v, k) => b.writeFloatLE(v, p + 4 * k));
    t.flat().forEach((v, k) => b.writeFloatLE(v, p + 12 + 4 * k));
    b.writeUInt16LE(0x7fff, p + 48); // couleur VisCAM : ignorée
  });
  return b;
}
function normale([a, b, c]) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1;
  return n.map((x) => x / l);
}
// STL texte : plusieurs « solid », fins de ligne Windows, exposants, espaces en trop ; un polygone à 4 sommets
function stlTexte(tris, { solides = 1, crlf = false, exposants = false } = {}) {
  const nl = crlf ? '\r\n' : '\n', f = (v) => (exposants ? v.toExponential(6) : String(v)), parts = [];
  const par = Math.ceil(tris.length / solides);
  for (let s = 0; s < solides; s++) {
    parts.push(`solid piece_${s}`);
    for (const t of tris.slice(s * par, (s + 1) * par)) {
      parts.push(`  facet normal ${normale(t).map(f).join(' ')}`, '    outer loop', ...t.map((p) => `      vertex   ${p.map(f).join('  ')}`), '    endloop', '  endfacet');
    }
    parts.push(`endsolid piece_${s}`);
  }
  return Buffer.from(parts.join(nl) + nl);
}
// Un fichier .model : objets ({ id, nom, type, pid, pindex, tris, props (attributs en plus par triangle), composants }),
// éléments de <build> ({ id, transform, path })
function modeleXml({ unite = 'millimeter', objets = [], items = [], ressources = '', prefixe = '' }) {
  const lignes = [`<?xml version="1.0" encoding="UTF-8"?>`, `<!-- écrit par l'essai -->`,
    `<${prefixe}model unit="${unite}" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06">`,
    ` <metadata name="Title">Essai &amp; &lt;voiture&gt;</metadata>`, ` <${prefixe}resources>`, ressources];
  for (const o of objets) {
    const at = [`id="${o.id}"`, o.nom !== undefined && `name="${o.nom}"`, o.type && `type="${o.type}"`, o.pid !== undefined && `pid="${o.pid}"`, o.pindex !== undefined && `pindex="${o.pindex}"`].filter(Boolean);
    lignes.push(`  <${prefixe}object ${at.join(' ')}>`);
    if (o.tris) {
      const cles = new Map(), sommets = [], idx = (p) => { const k = p.join(','); if (!cles.has(k)) { cles.set(k, cles.size); sommets.push(p); } return cles.get(k); };
      const tri = o.tris.map((t, i) => `<${prefixe}triangle v1="${idx(t[0])}" v2="${idx(t[1])}" v3="${idx(t[2])}"${o.props ? ' ' + o.props(i) : ''}/>`);
      lignes.push(`   <${prefixe}mesh>`, `    <${prefixe}vertices>`);
      for (const [x, y, z] of sommets) lignes.push(`<${prefixe}vertex x="${x}" y="${y}" z="${z}"/>`);
      lignes.push(`    </${prefixe}vertices>`, `    <${prefixe}triangles>`);
      for (const t of tri) lignes.push(t);
      lignes.push(`    </${prefixe}triangles>`, `   </${prefixe}mesh>`);
    }
    if (o.composants) lignes.push(`   <${prefixe}components>`, ...o.composants.map((c) => `    <${prefixe}component objectid="${c.id}"${c.transform ? ` transform="${c.transform}"` : ''}${c.path ? ` p:path="${c.path}"` : ''}/>`), `   </${prefixe}components>`);
    lignes.push(`  </${prefixe}object>`);
  }
  lignes.push(` </${prefixe}resources>`, ` <${prefixe}build>`, ...items.map((it) => `  <${prefixe}item objectid="${it.id}"${it.transform ? ` transform='${it.transform}'` : ''}${it.path ? ` p:path="${it.path}"` : ''} printable="1"/>`), ` </${prefixe}build>`, `</${prefixe}model>`);
  return lignes.join('\n');
}
const RELS = `<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`;
const TYPES = `<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`;
// Un ZIP : entrées { nom, donnees, methode (0 : stockée, 8 : deflate), zip64, descripteur (tailles après les données),
// chiffre } ; zip64Fin : le répertoire décrit par l'enregistrement ZIP64
function zip(entrees, { zip64Fin = false } = {}) {
  const parts = [], centre = [];
  let pos = 0;
  const u16 = (v) => { const b = Buffer.alloc(2); b.writeUInt16LE(v); return b; }, u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0); return b; };
  const u64 = (v) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); return b; };
  for (const e of entrees) {
    const d = Buffer.from(e.donnees), methode = e.methode ?? 8, comp = methode === 8 ? zlib.deflateRawSync(d, { level: e.niveau ?? 6 }) : d;
    const crc = e.crc ?? zlib.crc32(d), nom = Buffer.from(e.nom), drapeaux = (e.descripteur ? 8 : 0) | (e.chiffre ? 1 : 0) | 0x800;
    const x64 = e.zip64 ? Buffer.concat([u16(1), u16(16), u64(d.length), u64(comp.length)]) : Buffer.alloc(0);
    const local = Buffer.concat([u32(0x04034b50), u16(e.zip64 ? 45 : 20), u16(drapeaux), u16(methode), u16(0), u16(0x5821),
      u32(e.descripteur ? 0 : crc), u32(e.descripteur ? 0 : e.zip64 ? 0xffffffff : comp.length), u32(e.descripteur ? 0 : e.zip64 ? 0xffffffff : d.length), u16(nom.length), u16(x64.length), nom, x64]);
    const desc = e.descripteur ? Buffer.concat([u32(0x08074b50), u32(crc), u32(comp.length), u32(d.length)]) : Buffer.alloc(0);
    const c64 = e.zip64 ? Buffer.concat([u16(1), u16(24), u64(d.length), u64(comp.length), u64(pos)]) : Buffer.alloc(0);
    centre.push(Buffer.concat([u32(0x02014b50), u16(e.zip64 ? 45 : 20), u16(e.zip64 ? 45 : 20), u16(drapeaux), u16(methode), u16(0), u16(0x5821), u32(crc),
      u32(e.zip64 ? 0xffffffff : comp.length), u32(e.zip64 ? 0xffffffff : d.length), u16(nom.length), u16(c64.length), u16(0), u16(0), u16(0), u32(0),
      u32(e.zip64 ? 0xffffffff : pos), nom, c64]));
    parts.push(local, comp, desc);
    pos += local.length + comp.length + desc.length;
  }
  const cd = Buffer.concat(centre), n = entrees.length;
  const fin = [];
  if (zip64Fin) {
    const rec = Buffer.concat([u32(0x06064b50), u64(44), u16(45), u16(45), u32(0), u32(0), u64(n), u64(n), u64(cd.length), u64(pos)]);
    fin.push(rec, u32(0x07064b50), u32(0), u64(pos + cd.length), u32(1));
  }
  fin.push(u32(0x06054b50), u16(0), u16(0), u16(zip64Fin ? 0xffff : n), u16(zip64Fin ? 0xffff : n), u32(zip64Fin ? 0xffffffff : cd.length), u32(zip64Fin ? 0xffffffff : pos), u16(0));
  return Buffer.concat([...parts, cd, ...fin]);
}
const troisMf = (modele, autres = [], opts = {}) => zip([{ nom: '[Content_Types].xml', donnees: TYPES }, { nom: '_rels/.rels', donnees: RELS },
  { nom: '3D/3dmodel.model', donnees: modele, ...opts }, ...autres], opts);

/* ---------- Ce qu'on attend ---------- */
// L'image attendue d'un relief (cases c mm partant de (ox ; oy) en bas à gauche) vu de dessus : pixel (i, j) à son centre,
// dans le cadre de image() (boîte du modèle et 2 pixels de marge). dedans(hauteur) : la case compte-t-elle ?
function attendue(H, c, [ox, oy], img, boiteModele, dedans = (z) => z > 0) {
  const nl = H.length, nc = H[0].length, k = 1 / img.mmParPx, g = new Uint8Array(img.w * img.h).fill(255);
  for (let j = 0; j < img.h; j++) for (let i = 0; i < img.w; i++) {
    const x = boiteModele.x0 - 2 / k + (i + 0.5) / k, y = boiteModele.y1 + 2 / k - (j + 0.5) / k;
    const ci = Math.floor((x - ox) / c), cj = nl - 1 - Math.floor((y - oy) / c);
    if (ci >= 0 && cj >= 0 && ci < nc && cj < nl && dedans(H[cj][ci])) g[j * img.w + i] = 0;
  }
  return g;
}
const differents = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; };
const encre = (g) => g.reduce((n, v) => n + (v < 128), 0);
const miroir = (img) => { const g = new Uint8Array(img.gris.length); for (let j = 0; j < img.h; j++) for (let i = 0; i < img.w; i++) g[j * img.w + i] = img.gris[j * img.w + img.w - 1 - i]; return g; };

/* ---------- PNG et planches ---------- */
function png(w, h, rgb) {
  const brut = Buffer.alloc((3 * w + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, rgb.byteOffset + 3 * y * w, 3 * w).copy(brut, y * (3 * w + 1) + 1);
  const bloc = (t, d) => { const l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(t), d]))); return Buffer.concat([l, Buffer.from(t), d, c]); };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloc('IHDR', ihdr), bloc('IDAT', zlib.deflateSync(brut)), bloc('IEND', Buffer.alloc(0))]);
}
const rvb = (hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
class Planche {
  constructor(colonnes, lignes, case_ = 560, haut = 430) {
    Object.assign(this, { case_, haut, colonnes, w: colonnes * case_, h: lignes * (haut + 60) + 70 });
    this.rgb = new Uint8Array(3 * this.w * this.h).fill(255);
  }
  point(x, y, [r, g, b], dur = false) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const p = 3 * (y * this.w + x);
    if (dur) { this.rgb[p] = r; this.rgb[p + 1] = g; this.rgb[p + 2] = b; return; }
    this.rgb[p] = this.rgb[p] * r / 255; this.rgb[p + 1] = this.rgb[p + 1] * g / 255; this.rgb[p + 2] = this.rgb[p + 2] * b / 255; // encres qui se superposent
  }
  ligne([x0, y0], [x1, y1], c, e = 1) {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
    for (let k = 0; k <= n; k++) for (let a = -e + 1; a < e; a++) for (let b = -e + 1; b < e; b++) this.point(x0 + (x1 - x0) * k / n + a * 0.5, y0 + (y1 - y0) * k / n + b * 0.5, c, true);
  }
  texte(t, x, y, h = 16) {
    const f = G.formeTexte(t, { hauteur: h * 0.7 });
    for (const tr of f.traits) for (let k = 1; k < tr.points.length; k++) this.ligne([x + tr.points[k - 1][0] + f.l / 2, y - tr.points[k - 1][1]], [x + tr.points[k][0] + f.l / 2, y - tr.points[k][1]], [40, 40, 40]);
  }
  titre(t) { this.texte(t, 20, 40, 26); }
  // une image (ou ses couches en couleur) dans la case (c, l), réduite pour tenir, avec sa légende
  image(c, l, img, legende, { fond = null } = {}) {
    const x0 = c * this.case_ + 10, y0 = 70 + l * (this.haut + 60), s = Math.min((this.case_ - 20) / img.w, this.haut / img.h);
    const couches = img.couches ? img.couches.map((k) => [k.gris, rvb(k.couleur || '303030')]) : [[img.gris, fond || [20, 20, 20]]];
    for (let y = 0; y < Math.floor(img.h * s); y++) for (let x = 0; x < Math.floor(img.w * s); x++) {
      const q = Math.floor(y / s) * img.w + Math.floor(x / s);
      this.point(x0 + x, y0 + y, [236, 236, 236], true);
      for (const [g, col] of couches) if (g[q] < 128) this.point(x0 + x, y0 + y, col, true);
    }
    this.texte(legende, x0, y0 + this.haut + 36, 15);
    return { x0, y0, s };
  }
  // des traits en mm (y vers le haut) sur une case déjà remplie : centre (cx ; cy) en pixels, s pixels par mm
  traits(traits, cx, cy, s, couleur = [220, 30, 30]) {
    for (const t of traits) for (let k = 1; k < t.points.length; k++) this.ligne([cx + t.points[k - 1][0] * s, cy - t.points[k - 1][1] * s], [cx + t.points[k][0] * s, cy - t.points[k][1] * s], couleur, 2);
  }
  ecrire(nom) { if (PLANCHE === 'non') return; fs.mkdirSync(PLANCHE, { recursive: true }); fs.writeFileSync(path.join(PLANCHE, nom), png(this.w, this.h, this.rgb)); }
}

/* ========== Essais ========== */
essai('Inflate : identique à zlib (niveaux 0 à 9, stratégies, fenêtres, données de toutes sortes)', () => {
  const alea = (n, graine = 1) => { const b = Buffer.alloc(n); let s = graine; for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; b[i] = s >> 16; } return b; };
  const xml = Buffer.from(modeleXml({ objets: [{ id: 1, tris: relief(grille(40, 30, (i, j) => ((i * j) % 7 ? 2 : 0))) }], items: [{ id: 1 }] }));
  const donnees = [Buffer.alloc(0), Buffer.from('a'), alea(300000), Buffer.alloc(200000), Buffer.from('abc'.repeat(70000)), xml,
    Buffer.concat([alea(5000, 7), Buffer.alloc(40000, 9), alea(70000, 3), Buffer.from('fin '.repeat(9000))])];
  const C = zlib.constants;
  let n = 0;
  for (const d of donnees) for (const opts of [{ level: 0 }, { level: 1 }, { level: 6 }, { level: 9 }, { strategy: C.Z_FILTERED }, { strategy: C.Z_HUFFMAN_ONLY },
    { strategy: C.Z_RLE }, { strategy: C.Z_FIXED }, { windowBits: 9, memLevel: 1 }, { level: 9, windowBits: 15, memLevel: 9 }]) {
    const z = zlib.deflateRawSync(d, opts);
    assert.ok(Buffer.from(S.inflate(z, d.length)).equals(d), JSON.stringify(opts) + ' ' + d.length);
    n++;
  }
  assert.equal(n, 70);
  // tronqué, taille annoncée fausse, octets au hasard : une erreur, jamais une boucle sans fin
  const z = zlib.deflateRawSync(xml);
  assert.throws(() => S.inflate(z.subarray(0, z.length >> 1), xml.length), /deflate/);
  assert.throws(() => S.inflate(z, xml.length - 1), /deflate/);
  assert.throws(() => S.inflate(z, xml.length + 1), /deflate/);
  for (let g = 1; g <= 200; g++) { try { S.inflate(alea(64 + g, g), 5000); } catch (e) { assert.match(e.message, /deflate/); } }
  const d = alea(1 << 20, 5);
  assert.equal(S.crc32(d), zlib.crc32(d));
  assert.equal(S.crc32(xml), zlib.crc32(xml));
});

essai('XML sans DOM : préfixes, guillemets simples, entités, commentaires, CDATA, instructions ; XML coupé refusé', () => {
  const vus = [];
  S.lireXml(`<?xml version="1.0"?><!-- <faux a="1"/> --><a:racine xmlns:a="u" b = 'x &amp; &lt;y&gt; &#233;&#x41;'><![CDATA[<pas une="balise"/>]]>
    <enfant v="1"/><autre p:path="/3D/a.model">texte > encore</autre></a:racine>`,
  (n, a) => vus.push(['<', n, { ...a }]), (n) => vus.push(['>', n]));
  assert.deepEqual(vus, [['<', 'racine', { a: 'u', b: 'x & <y> éA' }], ['<', 'enfant', { v: '1' }], ['>', 'enfant'], ['<', 'autre', { path: '/3D/a.model' }], ['>', 'autre'], ['>', 'racine']]);
  for (const coupe of ['<a b="1', '<a b="1"', '<a/', '<!-- sans fin', '<a b=1/>']) assert.throws(() => S.lireXml(coupe, () => {}), /XML/, coupe);
});

// Le relief « base » : une plaque de 5 mm avec une poche traversante, un pion de 11 mm, une marche, en cases de 0,5 mm
const C_BASE = 0.5;
const H_BASE = grille(80, 60, (i, j) => {
  if (i >= 10 && i < 30 && j >= 10 && j < 40) return 0; // la poche (traverse)
  if ((i - 55) ** 2 + (j - 30) ** 2 <= 49) return 11; // le pion
  return i >= 70 ? 7 : 5; // une marche à droite
});
const BASE_TRIS = relief(H_BASE, C_BASE);

essai('STL binaire : relu tel quel, boîte, nom, une pièce ; « solid » en tête, normales fausses ou nulles, octets en trop, nombre faux', () => {
  const m = S.lire(stlBinaire(BASE_TRIS), 'dossier/Base essai.stl');
  assert.equal(m.format, 'stl');
  assert.equal(m.nom, 'Base essai');
  assert.equal(m.pieces.length, 1);
  assert.deepEqual([m.pieces[0].id, m.pieces[0].nom, m.pieces[0].couleur], ['p1', 'Base essai', null]);
  assert.equal(m.pieces[0].triangles.length, 9 * BASE_TRIS.length);
  assert.deepEqual(m.boite, { x0: 0, y0: 0, z0: 0, x1: 40, y1: 30, z1: 11 });
  assert.deepEqual([...m.pieces[0].triangles.subarray(0, 9)], BASE_TRIS[0].flat());
  const ref = S.image(m, {}, { pxParMm: 8 }).gris;
  for (const variante of [stlBinaire(BASE_TRIS, { entete: 'solid SolidWorks export' }), stlBinaire(BASE_TRIS, { normales: 'fausses' }), stlBinaire(BASE_TRIS, { normales: 'nulles' }),
    stlBinaire(BASE_TRIS, { annonce: 0 }), stlBinaire(BASE_TRIS, { annonce: 123456789 }), stlBinaire(BASE_TRIS, { fin: 17 }), stlBinaire(BASE_TRIS, { entete: 'solid x', fin: 3 })]) {
    const v = S.lire(variante, 'b.stl');
    assert.equal(v.pieces[0].triangles.length, 9 * BASE_TRIS.length);
    assert.equal(differents(S.image(v, {}, { pxParMm: 8 }).gris, ref), 0);
  }
  // triangles illisibles (NaN, infini, au-delà d'un km) ôtés, les autres gardés
  const abime = stlBinaire(BASE_TRIS);
  abime.writeFloatLE(NaN, 84 + 12); abime.writeFloatLE(Infinity, 84 + 50 + 20); abime.writeFloatLE(3e9, 84 + 100 + 40);
  assert.equal(S.lire(abime, 'n.stl').pieces[0].triangles.length, 9 * (BASE_TRIS.length - 3));
});

essai('STL texte : comme le binaire (plusieurs « solid », CRLF, exposants, polygone à 4 sommets coupé en deux)', () => {
  const bin = S.lire(stlBinaire(BASE_TRIS), 'b.stl').pieces[0].triangles;
  for (const opts of [{}, { solides: 3, crlf: true }, { exposants: true }]) {
    const m = S.lire(stlTexte(BASE_TRIS, opts), 't.stl');
    assert.equal(m.pieces.length, 1);
    assert.deepEqual(m.pieces[0].triangles, bin, JSON.stringify(opts));
  }
  const quad = Buffer.from('solid q\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 10 0 0\nvertex 10 10 0\nvertex 0 10 0\nendloop\nendfacet\nendsolid q\n');
  assert.deepEqual([...S.lire(quad, 'q.stl').pieces[0].triangles], [0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 0, 0, 10, 10, 0, 0, 10, 0]);
});

essai('Silhouette de dessus : exactement les cases du relief, à 0,05 mm par pixel par défaut ; taille réelle', () => {
  const m = S.lire(stlBinaire(BASE_TRIS), 'b.stl'), [img, ms] = chrono(() => S.image(m));
  proche(img.mmParPx, 0.05, 1e-12);
  assert.deepEqual([img.w, img.h], [40 / 0.05 + 4, 30 / 0.05 + 4]);
  assert.equal(differents(img.gris, attendue(H_BASE, C_BASE, [0, 0], img, m.boite)), 0);
  assert.equal(img.couches, undefined);
  assert.equal(img.mode, 'contours'); // une plaque pleine
  mesurer(`silhouette de la base d'essai (${img.w} × ${img.h} px)`, ms);
});

essai('Coupe : les cases plus hautes que la coupe ; en %, du fond (0) au côté de la vue (100) ; hauteur rendue en mm', () => {
  const m = S.lire(stlBinaire(BASE_TRIS), 'b.stl');
  for (const [pct, mm] of [[50, 5.5], [20, 2.2], [60, 6.6], [90, 9.9], [0, 0], [100, 11]]) {
    const img = S.image(m, { methode: 'coupe', hauteur: pct });
    proche(img.hauteur, mm, 1e-9);
    const z = Math.min(Math.max(mm, 1e-3), 11 - 1e-3);
    assert.equal(differents(img.gris, attendue(H_BASE, C_BASE, [0, 0], img, m.boite, (h) => h > z)), 0, `${pct} %`);
  }
  // vue de dessous : 100 % est le bas ; la coupe à 20 % de dessous = celle à 80 % de dessus, retournée
  const d = S.image(m, { vue: 'dessous', methode: 'coupe', hauteur: 20 }), h = S.image(m, { methode: 'coupe', hauteur: 80 });
  assert.equal(differents(d.gris, miroir(h)), 0);
  assert.ok(encre(h.gris) > 0);
});

essai('Vues : dessous = dessus retourné ; devant, derrière, gauche, droite : le profil, à la bonne place', () => {
  // un « L » en relief : la barre du bas monte à 4 mm, la colonne de gauche à 2 mm
  const H = grille(20, 30, (i, j) => (j >= 24 ? 4 : i < 6 ? 2 : 0)), m = S.lire(stlBinaire(relief(H, 1)), 'L.stl');
  const dessus = S.image(m, {}, { pxParMm: 4 }), dessous = S.image(m, { vue: 'dessous' }, { pxParMm: 4 });
  assert.equal(differents(dessous.gris, miroir(dessus)), 0);
  assert.equal(dessus.gris[(dessus.h - 4) * dessus.w + 4], 0); // en bas à gauche : la barre
  assert.equal(dessus.gris[4 * dessus.w + dessus.w - 5], 255); // en haut à droite : rien
  // de devant (u = x, v = z) : 20 mm de large, 4 mm de haut ; la colonne de 2 mm à gauche, la barre de 4 mm partout
  const devant = S.image(m, { vue: 'devant' }, { pxParMm: 4 });
  assert.deepEqual([devant.w, devant.h], [84, 20]);
  assert.equal(encre(devant.gris), 80 * 16);
  const derriere = S.image(m, { vue: 'derriere' }, { pxParMm: 4 });
  assert.equal(differents(derriere.gris, miroir(devant)), 0);
  // de gauche (u = −y) : la barre (y de 0 à 6) est à droite de l'image, à 4 mm ; la colonne (y de 0 à 30) à 2 mm
  const gauche = S.image(m, { vue: 'gauche' }, { pxParMm: 4 }), droite = S.image(m, { vue: 'droite' }, { pxParMm: 4 });
  assert.deepEqual([gauche.w, gauche.h], [124, 20]);
  const px = (img, i, j) => img.gris[j * img.w + i];
  assert.equal(px(gauche, 120, 3), 0); // haut de la barre, à droite
  assert.equal(px(gauche, 4, 3), 255); // à gauche, seulement 2 mm
  assert.equal(px(gauche, 4, 12), 0);
  assert.equal(differents(droite.gris, miroir(gauche)), 0);
});

essai('Coques qui se chevauchent, coque retournée, maillage ouvert : la coupe reste juste', () => {
  const a = boite(0, 0, 0, 20, 10, 6), b = boite(10, 4, 0, 30, 14, 6), c = retourner(boite(40, 0, 0, 50, 10, 6));
  const m = S.lire(stlBinaire([...a, ...b, ...c]), 'coques.stl'), img = S.image(m, { methode: 'coupe' }, { pxParMm: 10 });
  // attendu : les deux boîtes réunies, et la troisième pleine aussi
  const H = grille(50, 14, (i, j) => { const y = 14 - j - 0.5, x = i + 0.5; return (x < 20 && y < 10) || (x > 10 && x < 30 && y > 4) || (x > 40 && y < 10) ? 1 : 0; });
  assert.equal(differents(img.gris, attendue(H, 1, [0, 0], img, m.boite)), 0);
  // un maillage ouvert (le dessus d'une boîte ôté) : la coupe se remplit quand même, sans traînée hors de la pièce
  const ouvert = boite(0, 0, 0, 20, 10, 6).filter((t) => !t.every((p) => p[2] === 6));
  const o = S.image(S.lire(stlBinaire(ouvert), 'o.stl'), { methode: 'coupe' }, { pxParMm: 10 });
  assert.equal(encre(o.gris), 200 * 100);
});

essai('Arêtes de dessus : le tour, le pion, la marche et la poche, en traits fins ; le plat entre eux reste blanc', () => {
  const m = S.lire(stlBinaire(BASE_TRIS), 'b.stl'), img = S.image(m, { methode: 'aretes' }, { pxParMm: 10 });
  assert.equal(img.mode, 'trait');
  const px = (x, y) => img.gris[Math.floor((30.2 - y) * 10) * img.w + Math.floor((x + 0.2) * 10)]; // (x ; y) en mm, y vers le haut
  assert.equal(px(31.45, 14.75), 0); // le bord du pion (cases de 0,5 mm, centre 27,75 ; 14,75, rayon 3,5 + ½ case)
  assert.equal(px(27.75, 14.75), 255); // le dessus du pion
  assert.equal(px(35.05, 10), 0); // la marche de 5 à 7 mm, en x = 35, du côté haut
  assert.equal(px(4.95, 17), 0); // le bord de la poche (x de 5 à 15)
  assert.equal(px(20, 27.5), 255); // le plat
  assert.equal(px(10, 17), 255); // dans la poche : rien
  // une pyramide : ses arêtes vives se voient de dessus (35° et plus entre deux faces)
  const s = [10, 10, 8], c = [[0, 0, 0], [20, 0, 0], [20, 20, 0], [0, 20, 0]], pyr = [];
  for (let k = 0; k < 4; k++) pyr.push([c[k], c[(k + 1) % 4], s]);
  pyr.push([c[0], c[2], c[1]], [c[0], c[3], c[2]]);
  const p = S.image(S.lire(stlBinaire(pyr), 'p.stl'), { methode: 'aretes' }, { pxParMm: 10 });
  assert.equal(p.gris[(2 + 50) * p.w + 2 + 50], 0); // sur la diagonale, à mi-chemin du sommet
  assert.equal(p.gris[(2 + 100) * p.w + 2 + 50], 255); // au milieu d'une face
});

/* ---------- 3MF ---------- */
const deuxCouleurs = () => modeleXml({
  ressources: `  <basematerials id="5">\n   <base name="Rouge" displaycolor="#E0201CFF"/>\n   <base name="Bleu" displaycolor="#1C4FE0"/>\n  </basematerials>`,
  objets: [{ id: 1, nom: 'Carrosserie', pid: 5, pindex: 0, tris: boite(0, 0, 0, 20, 10, 3) }, { id: 2, nom: 'Roues', pid: 5, pindex: 1, tris: boite(5, -4, 0, 15, 4, 5) }],
  items: [{ id: 1 }, { id: 2 }],
});
essai('3MF : deux pièces de deux couleurs (basematerials) ; compressé ou non, ZIP64, descripteurs : le même modèle', () => {
  const ref = S.lire(troisMf(deuxCouleurs()), 'deux.3mf');
  assert.equal(ref.format, '3mf');
  assert.deepEqual(ref.pieces.map((p) => [p.id, p.nom, p.couleur, p.triangles.length / 9]), [['p1', 'Carrosserie', 'E0201C', 12], ['p2', 'Roues', '1C4FE0', 12]]);
  assert.deepEqual(ref.boite, { x0: 0, y0: -4, z0: 0, x1: 20, y1: 10, z1: 5 });
  for (const opts of [{ methode: 0 }, { zip64: true }, { descripteur: true }, { zip64Fin: true }, { niveau: 9 }]) {
    const m = S.lire(troisMf(deuxCouleurs(), [], opts), 'x.3mf');
    assert.deepEqual(m.pieces.map((p) => [...p.triangles]), ref.pieces.map((p) => [...p.triangles]), JSON.stringify(opts));
  }
  // l'image : une couche par couleur ; de dessus, les roues (plus hautes) cachent la carrosserie
  const img = S.image(ref, {}, { pxParMm: 10 });
  assert.deepEqual(img.couches.map((c) => c.couleur), ['E0201C', '1C4FE0']);
  const at = (g, x, y) => g[Math.round(img.h - 2 - (y + 4) * 10) * img.w + Math.round(2 + x * 10)];
  assert.equal(at(img.couches[1].gris, 10, 2), 0); // les roues dessus
  assert.equal(at(img.couches[0].gris, 10, 2), 255); // la carrosserie cachée là
  assert.equal(at(img.couches[0].gris, 18, 8), 0);
  assert.equal(encre(img.gris), encre(img.couches[0].gris) + encre(img.couches[1].gris));
  // en coupe à 2 mm : chaque couleur sa coupe (elles se chevauchent sous les roues)
  const coupe = S.image(ref, { methode: 'coupe', hauteur: 40 }, { pxParMm: 10 });
  assert.equal(at(coupe.couches[0].gris, 10, 2), 0);
  assert.equal(at(coupe.couches[1].gris, 10, 2), 0);
  // une pièce cachée : sa couche disparaît, le cadre reste celui du modèle entier
  const sans = S.image(ref, { cachees: ['p2'] }, { pxParMm: 10 });
  assert.deepEqual([sans.w, sans.h, sans.couches], [img.w, img.h, undefined]);
});

essai('3MF : couleurs par triangle (colorgroup, pid et p1) → une pièce par couleur ; au-delà de 16 couleurs, une seule', () => {
  const tris = boite(0, 0, 0, 10, 10, 2);
  const xml = modeleXml({ ressources: '<m:colorgroup id="7"><m:color color="#00AA00"/><m:color color="#AA00AAFF"/></m:colorgroup>',
    objets: [{ id: 3, nom: 'Cube', tris, props: (i) => (i < 4 ? 'pid="7" p1="1" p2="1" p3="1"' : '') , pid: 7, pindex: 0 }], items: [{ id: 3 }] });
  const m = S.lire(troisMf(xml), 'c.3mf');
  assert.deepEqual(m.pieces.map((p) => [p.nom, p.couleur, p.triangles.length / 9]), [['Cube — #00AA00', '00AA00', 8], ['Cube — #AA00AA', 'AA00AA', 4]]);
  const n = 20, beaucoup = modeleXml({ ressources: `<m:colorgroup id="7">${Array.from({ length: n }, (_, k) => `<m:color color="#${(k * 12).toString(16).padStart(2, '0')}0000"/>`).join('')}</m:colorgroup>`,
    objets: [{ id: 3, tris: relief(grille(n, 1, () => 1), 1), props: (i) => `pid="7" p1="${i % n}"`, pid: 7, pindex: 3 }], items: [{ id: 3 }] });
  const b = S.lire(troisMf(beaucoup), 'beaucoup.3mf');
  assert.deepEqual(b.pieces.map((p) => [p.nom, p.couleur]), [['beaucoup', '240000']]);
  // 20 objets de 20 couleurs : 20 pièces, mais l'image n'a pas de couches (au-delà de 16)
  const vingt = modeleXml({ ressources: `<m:colorgroup id="7">${Array.from({ length: n }, (_, k) => `<m:color color="#${(k * 12).toString(16).padStart(2, '0')}0000"/>`).join('')}</m:colorgroup>`,
    objets: Array.from({ length: n }, (_, k) => ({ id: k + 1, pid: 7, pindex: k, tris: boite(2 * k, 0, 0, 2 * k + 1, 1, 1) })), items: Array.from({ length: n }, (_, k) => ({ id: k + 1, transform: ' ' })) });
  const v = S.lire(troisMf(vingt), 'vingt.3mf'), iv = S.image(v, {}, { pxParMm: 4 });
  assert.equal(v.pieces.length, 20);
  assert.equal(iv.couches, undefined);
  assert.equal(encre(iv.gris), 20 * 4 * 4);
});

essai('3MF : composant déplacé, élément de <build> tourné, objet réutilisé, unité en pouces ; supports ignorés', () => {
  const xml = modeleXml({ unite: 'inch', objets: [
    { id: 1, nom: 'Brique', tris: boite(0, 0, 0, 2, 1, 0.5) },
    { id: 2, nom: 'Assemblage', composants: [{ id: 1 }, { id: 1, transform: '1 0 0 0 1 0 0 0 1 3 0 0' }] },
    { id: 9, nom: 'Support', type: 'support', tris: boite(0, 0, 0, 9, 9, 9) },
  ], items: [{ id: 2, transform: '0 1 0 -1 0 0 0 0 1 10 0 0' }, { id: 9 }] });
  const m = S.lire(troisMf(xml), 'pouces.3mf');
  // Brique : x 0→2 et 3→5, y 0→1 ; tournée de 90° (x' = −y + 10, y' = x), puis en mm
  assert.deepEqual(m.pieces.map((p) => p.nom), ['Brique', 'Brique (2)']);
  const b = m.boite, i = 25.4;
  for (const [k, v] of Object.entries({ x0: 9 * i, x1: 10 * i, y0: 0, y1: 5 * i, z0: 0, z1: 0.5 * i })) proche(b[k], v, 1e-4);
  proche(m.pieces[1].boite.y0, 3 * i, 1e-4);
  const img = S.image(m, {}, { pxParMm: 2 });
  assert.equal(img.gris[Math.round(img.h / 2) * img.w + Math.round(img.w / 2)], 255); // l'écart entre les deux briques
});

essai('3MF façon PrusaSlicer : volumes → pièces, couleurs des extrudeurs, modificateur ignoré, Metadata/ en plus', () => {
  // un objet, un maillage de trois volumes (comme PrusaSlicer : triangles mis bout à bout), placé par le <build>
  const corps = boite(0, 0, 0, 30, 20, 3), texte = boite(5, 5, 3, 25, 15, 4), modif = boite(-5, -5, -1, 40, 30, 6);
  const xml = modeleXml({ objets: [{ id: 1, tris: [...corps, ...texte, ...modif] }, { id: 2, tris: boite(0, 0, 0, 10, 10, 10) }],
    items: [{ id: 1, transform: '1 0 0 0 1 0 0 0 1 100 50 0' }, { id: 2, transform: '1 0 0 0 1 0 0 0 1 150 50 0' }] });
  const config = `<?xml version="1.0" encoding="UTF-8"?>
<config>
 <object id="1" instances_count="1">
  <metadata type="object" key="name" value="Plaque &quot;911&quot;"/>
  <metadata type="object" key="extruder" value="1"/>
  <volume firstid="0" lastid="11">
   <metadata type="volume" key="name" value="Corps"/>
   <metadata type="volume" key="volume_type" value="ModelPart"/>
   <metadata type="volume" key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>
   <mesh edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>
  </volume>
  <volume firstid="12" lastid="23">
   <metadata type="volume" key="name" value="Texte"/>
   <metadata type="volume" key="volume_type" value="ModelPart"/>
   <metadata type="volume" key="extruder" value="3"/>
  </volume>
  <volume firstid="24" lastid="35">
   <metadata type="volume" key="name" value="Modificateur"/>
   <metadata type="volume" key="modifier" value="1"/>
   <metadata type="volume" key="volume_type" value="ParameterModifier"/>
  </volume>
 </object>
 <object id="2" instances_count="1">
  <metadata type="object" key="name" value="Cube"/>
  <metadata type="object" key="extruder" value="2"/>
  <volume firstid="0" lastid="11"><metadata type="volume" key="volume_type" value="ModelPart"/></volume>
 </object>
</config>`;
  const reglages = '; generated by PrusaSlicer 2.9.2+MacOS-arm64 on 2026-12-01 at 10:00:00 UTC\n; extruder_colour = "";"#33CC33";""\n; filament_colour = #FF8000;#DB5182;#3EC0FF\n; layer_height = 0.2\n';
  const fichier = troisMf(xml, [{ nom: 'Metadata/Slic3r_PE.config', donnees: reglages }, { nom: 'Metadata/Slic3r_PE_model.config', donnees: config },
    { nom: 'Metadata/thumbnail.png', donnees: png(2, 2, new Uint8Array(12)), methode: 0 }, { nom: 'Metadata/Prusa_Slicer_sla_support_points.txt', donnees: 'support_points_format_version=1\n' }]);
  const m = S.lire(fichier, 'plaque.3mf');
  assert.deepEqual(m.pieces.map((p) => [p.nom, p.couleur, p.triangles.length / 9]), [['Corps', 'FF8000', 12], ['Texte', '3EC0FF', 12], ['Cube', '33CC33', 12]]);
  proche(m.pieces[0].boite.x0, 100); proche(m.pieces[2].boite.x0, 150);
  assert.deepEqual(S.image(m, {}, { pxParMm: 4 }).couches.map((c) => c.couleur), ['FF8000', '3EC0FF', '33CC33']);
});

essai('3MF avec l’extension Production (p:path, façon Bambu) : les maillages des autres fichiers .model', () => {
  const objetsXml = modeleXml({ objets: [{ id: 1, nom: 'piece', tris: boite(0, 0, 0, 10, 10, 2) }, { id: 2, tris: boite(0, 0, 2, 4, 4, 6) }] });
  const principal = modeleXml({ objets: [{ id: 5, nom: 'Plaque', composants: [{ id: 1, path: '/3D/Objects/object_1.model' }, { id: 2, path: '/3D/Objects/object_1.model', transform: '1 0 0 0 1 0 0 0 1 3 3 0' }] }],
    items: [{ id: 5, transform: '1 0 0 0 1 0 0 0 1 20 20 0' }] });
  const m = S.lire(troisMf(principal, [{ nom: '3D/Objects/object_1.model', donnees: objetsXml }]), 'bambu.3mf');
  // un nom de partie avec une espace, encodé dans le ZIP comme le veut OPC, ou écrit en clair
  for (const dansZip of ['3D/Objects/mon%20objet.model', '3D/Objects/mon objet.model']) {
    const p2 = principal.replaceAll('/3D/Objects/object_1.model', '/3D/Objects/mon%20objet.model');
    assert.equal(S.lire(troisMf(p2, [{ nom: dansZip, donnees: objetsXml }]), 'b.3mf').pieces.length, 2, dansZip);
  }
  assert.deepEqual(m.pieces.map((p) => p.nom), ['piece', 'Plaque']);
  assert.deepEqual(m.boite, { x0: 20, y0: 20, z0: 0, x1: 30, y1: 30, z1: 6 });
  proche(m.pieces[1].boite.x0, 23);
});

essai('Fichiers abîmés ou piégés : un message clair (fr, en), jamais de blocage', () => {
  const raison = (f, nom = 'x.3mf') => { try { S.lire(f, nom); } catch (e) { assert.ok(e instanceof S.Erreur, String(e)); assert.equal(e.raison.length, 2); return e.raison; } assert.fail('pas d’erreur'); };
  assert.match(raison(Buffer.alloc(0), 'vide.stl')[0], /« vide\.stl » n’est ni un STL ni un 3MF lisible/);
  assert.match(raison(Buffer.from('bonjour, ceci n’est pas un modèle'), 'texte.stl')[1], /“texte\.stl” is not a readable STL or 3MF file/);
  assert.match(raison(stlBinaire([]), 'zero.stl')[0], /ne contient aucun triangle/);
  const ok = troisMf(deuxCouleurs());
  assert.match(raison(ok.subarray(0, ok.length - 30))[0], /abîmé ou illisible \(ZIP\)/);
  assert.match(raison(troisMf(deuxCouleurs(), [], { crc: 1234 }))[0], /\(CRC\)/);
  assert.match(raison(troisMf(deuxCouleurs(), [], { chiffre: true }))[0], /est chiffré/);
  const bz = troisMf(deuxCouleurs(), [], { methode: 0 }), pos = bz.indexOf('3D/3dmodel.model');
  bz.writeUInt16LE(12, pos - 30 + 8); bz.writeUInt16LE(12, bz.lastIndexOf('3D/3dmodel.model') - 46 + 10);
  assert.match(raison(bz)[1], /unsupported compression \(method 12\)/);
  assert.match(raison(troisMf('<model unit="millimeter"><resources><object id="1"><mesh><vertices><vertex x="0" y="0" z="0"/'))[0], /\(XML\)/);
  assert.match(raison(troisMf(modeleXml({ objets: [], items: [{ id: 4 }] })))[0], /\(objectid 4\)/);
  assert.match(raison(troisMf(modeleXml({ unite: 'parsec', objets: [], items: [] })))[0], /\(unit parsec\)/);
  assert.match(raison(zip([{ nom: 'a.txt', donnees: 'rien' }]))[0], /n’a pas de modèle 3D/);
  // une boucle de composants, et un arbre de composants qui se multiplie
  const boucle = modeleXml({ objets: [{ id: 1, composants: [{ id: 2 }] }, { id: 2, composants: [{ id: 1 }] }], items: [{ id: 1 }] });
  assert.match(raison(troisMf(boucle))[0], /\(components\)/);
  const arbre = modeleXml({ objets: [{ id: 0, tris: boite(0, 0, 0, 1, 1, 1) }, ...Array.from({ length: 30 }, (_, k) => ({ id: k + 1, composants: [{ id: k }, { id: k }] }))], items: [{ id: 30 }] });
  assert.match(raison(troisMf(arbre))[0], /Modèle trop gros : [\d\s]+ objets placés, 100\s000 au plus/);
  // les limites : triangles, octets décompressés (une « bombe »), taille du fichier
  const L = { ...S.LIMITES };
  try {
    S.LIMITES.triangles = 100;
    assert.match(raison(stlBinaire(BASE_TRIS), 'gros.stl')[1], /Model too big: [\d,]+ triangles, 100 at most\./);
    assert.match(raison(stlTexte(BASE_TRIS), 'gros.stl')[0], /triangles, 100 au plus/);
    S.LIMITES.xml = 1000;
    assert.match(raison(troisMf(deuxCouleurs()))[0], /octets dans « 3D\/3dmodel\.model », 1\s000 au plus/);
    S.LIMITES.octets = 100;
    assert.match(raison(stlBinaire(BASE_TRIS), 'b.stl')[0], /« b\.stl » est trop gros/);
  } finally { Object.assign(S.LIMITES, L); }
});

essai('Plafond de pixels : un grand modèle est rendu moins fin, jamais plus que le plafond ni plus de 8 000 px de côté', () => {
  const m = S.lire(stlBinaire(boite(0, 0, 0, 400, 300, 2)), 'grand.stl'), img = S.image(m);
  assert.ok(img.w * img.h <= S.LIMITES.pixels && img.mmParPx > 0.05, `${img.w} × ${img.h}`);
  proche(img.w * img.mmParPx, 400 + 4 * img.mmParPx, img.mmParPx); // la taille réelle reste lisible : w × mmParPx
  const fin = S.image(S.lire(stlBinaire(boite(0, 0, 0, 2000, 1, 1)), 'fin.stl'), {}, { plafond: 64e6 });
  assert.ok(Math.max(fin.w, fin.h) <= S.LIMITES.cote);
  const petit = S.image(m, {}, { pxParMm: 2, plafond: 1e5 });
  assert.ok(petit.w * petit.h <= 1e5);
});

essai('Schéma des réglages : forme du plan §4, deux langues, défauts valables', () => {
  assert.deepEqual(S.REGLAGES.map((r) => r.id), ['vue', 'methode', 'hauteur']);
  for (const r of S.REGLAGES) {
    assert.ok(['nombre', 'curseur', 'choix', 'case', 'angle', 'texte', 'couleur'].includes(r.type));
    assert.ok(['simple', 'avance', 'expert'].includes(r.niveau));
    for (const t of [r.nom, r.aide, ...(r.choix || []).map((c) => c.nom), ...(r.bornes || [])]) assert.ok(t.length === 2 && t.every((s) => typeof s === 'string' && s.length));
    if (r.choix) assert.ok(r.choix.some((c) => c.id === r.defaut));
  }
  assert.deepEqual(S.REGLAGES.find((r) => r.id === 'hauteur').si, { reglage: 'methode', vaut: 'coupe' });
});

/* ---------- La voiture, et ce qu'en fait le mode Trait ---------- */
let voitureImg, voitureForme, voitureEchelle;
essai('Silhouette murale (ma voiture) : image exacte, mode Trait conseillé, traits au milieu des traits, taille réelle gardée', () => {
  const m = S.lire(stlBinaire(voiture), 'Voiture 911.stl'), img = (voitureImg = S.image(m));
  assert.equal(differents(img.gris, attendue(masqueVoiture, C_VOITURE, [X0V, Y0V], img, m.boite)), 0);
  assert.equal(img.mode, 'trait');
  assert.ok(Math.abs(img.epaisseur - 2) < 0.5, `épaisseur ${img.epaisseur}`);
  // comme l'interface le fera : l'échelle de l'objet donne la taille réelle à formePhoto (qui met PHOTO_COTE mm au plus grand côté)
  const echelle = (voitureEchelle = Math.max(img.w, img.h) * img.mmParPx / G.PHOTO_COTE);
  const [f, ms] = chrono(() => G.formePhoto(img, { mode: 'trait' }, echelle));
  voitureForme = f;
  mesurer(`mode Trait de formePhoto sur la voiture (${img.w} × ${img.h} px, 0,05 mm/px)`, ms);
  proche(f.l * echelle, img.w * img.mmParPx, 1e-6);
  // chaque point tracé, remis en mm du modèle, est au milieu d'un trait de la voiture
  const cx = m.boite.x0 - 2 * img.mmParPx + img.w * img.mmParPx / 2, cy = m.boite.y1 + 2 * img.mmParPx - img.h * img.mmParPx / 2;
  const enMm = f.traits.map((t) => t.points.map(([x, y]) => [x * echelle + cx, y * echelle + cy]));
  const d = enMm.flat().map((p) => distanceTraits(p, VOITURE)).sort((a, b) => a - b);
  // (mesuré : médiane 0,16 mm, 95 % sous 0,52, au pire 0,82 ; ce qui reste vient du lissage du mode Trait : coins arrondis,
  // petites boucles des moyeux resserrées, croisements)
  const q = (f) => d[Math.floor(d.length * f)];
  assert.ok(q(0.5) < 0.2 && q(0.95) < 0.6 && d.at(-1) < 1, `écarts : médiane ${q(0.5)}, 95 % ${q(0.95)}, max ${d.at(-1)}`);
  // et le dessin est tracé presque partout (hors moyeux : 92 % à moins de 0,5 mm)
  const moyeu = (p) => Math.hypot(p[0] - 30, p[1] - 10) < 4 || Math.hypot(p[0] - 110, p[1] - 10) < 4;
  const sur = VOITURE.flatMap((l) => l.slice(1).flatMap((b, k) => Array.from({ length: 4 }, (_, s) => [l[k][0] + (b[0] - l[k][0]) * s / 4, l[k][1] + (b[1] - l[k][1]) * s / 4]))).filter((p) => !moyeu(p));
  const couvert = sur.filter((p) => distanceTraits(p, enMm) < 0.5).length / sur.length;
  assert.ok(couvert > 0.9, `couvert ${couvert}`);
});

essai('Taille réelle et place exactes : une plaque tracée en Contours (sans lissage) retombe à un demi-pixel de ses bords', () => {
  const m = S.lire(stlBinaire(boite(10.3, 20.7, 0, 40.3, 40.7, 2.5)), 'plaque.stl'), img = S.image(m), mm = img.mmParPx;
  const echelle = Math.max(img.w, img.h) * mm / G.PHOTO_COTE, f = G.formePhoto(img, { mode: 'contours', lissage: 0 }, echelle);
  const cx = m.boite.x0 - 2 * mm + img.w * mm / 2, cy = m.boite.y1 + 2 * mm - img.h * mm / 2;
  const pts = f.traits.flatMap((t) => t.points.map(([x, y]) => [x * echelle + cx, y * echelle + cy]));
  const bord = (p) => Math.min(Math.abs(p[0] - 10.3), Math.abs(p[0] - 40.3), Math.abs(p[1] - 20.7), Math.abs(p[1] - 40.7));
  assert.ok(pts.length >= 4 && pts.every((p) => bord(p) <= mm / 2 + 1e-6), `${Math.max(...pts.map(bord))} mm`);
  for (const [v, attendu] of [[Math.min(...pts.map((p) => p[0])), 10.3], [Math.max(...pts.map((p) => p[0])), 40.3], [Math.min(...pts.map((p) => p[1])), 20.7], [Math.max(...pts.map((p) => p[1])), 40.7]]) proche(v, attendu, mm / 2 + 1e-6);
});

/* ---------- Un million de triangles ---------- */
essai('Un million de triangles : STL binaire et 3MF lus, silhouette, coupe et arêtes, en quelques secondes', () => {
  // un relief de 500 × 500 cases de 0,25 mm, en terrasses (des murs entre elles)
  const H = grille(500, 500, (i, j) => 1 + (Math.floor(Math.hypot(i - 250, j - 250) / 40) % 4)), tris = relief(H);
  assert.ok(tris.length > 1e6, String(tris.length));
  const stl = stlBinaire(tris);
  const [m, tStl] = chrono(() => S.lire(stl, 'million.stl'));
  mesurer(`lire un STL binaire de ${(tris.length / 1e6).toFixed(2)} million de triangles (${(stl.length / 1e6).toFixed(0)} Mo)`, tStl);
  const xml = modeleXml({ objets: [{ id: 1, nom: 'Million', tris }], items: [{ id: 1 }] }), f3mf = troisMf(xml, [], { niveau: 1 });
  const [m3, t3mf] = chrono(() => S.lire(f3mf, 'million.3mf'));
  mesurer(`lire le même en 3MF (${(f3mf.length / 1e6).toFixed(0)} Mo compressé, ${(xml.length / 1e6).toFixed(0)} Mo de XML)`, t3mf);
  assert.deepEqual(m3.boite, m.boite);
  for (const v of [{}, { methode: 'coupe' }, { methode: 'aretes' }]) {
    const [img, t] = chrono(() => S.image(m, v));
    mesurer(`image ${v.methode || 'silhouette'} (${img.w} × ${img.h} px)`, t);
    assert.ok(t < 5000);
  }
  assert.ok(tStl < 3000 && t3mf < 15000, `${tStl} ${t3mf}`);
  const memoire = process.memoryUsage();
  mesures.push(`mémoire du processus après l'essai : ${(memoire.rss / 1e6).toFixed(0)} Mo (tas JS ${(memoire.heapUsed / 1e6).toFixed(0)} Mo)`);
});

/* ---------- La base de l'utilisateur (lecture seule) ---------- */
let baseUtilisateur = null;
if (fs.existsSync(BASE)) essai('La base de l’utilisateur : lue, 189 × 161 × 11 mm ; de dessus, arêtes : le cadre, le rond de calage et la poche', () => {
  const [m, t] = chrono(() => S.lire(fs.readFileSync(BASE), path.basename(BASE)));
  mesurer(`lire « ${path.basename(BASE)} » (${m.pieces[0].triangles.length / 9} triangles)`, t);
  proche(m.boite.x1 - m.boite.x0, 189, 0.01); proche(m.boite.y1 - m.boite.y0, 161, 0.01); proche(m.boite.z1 - m.boite.z0, 11, 0.01);
  const vues = { silhouette: S.image(m), aretes: S.image(m, { methode: 'aretes' }), coupe: S.image(m, { methode: 'coupe' }) };
  // le rond de calage (pion de 6 mm sur la patte de gauche) : plein dans la coupe à mi-hauteur, tour visible dans les arêtes
  const c = vues.coupe, ix = [], iy = [];
  for (let j = 0; j < c.h; j++) for (let i = 0; i < c.w; i++) if (!c.gris[j * c.w + i]) { ix.push(i); iy.push(j); }
  const rayon = (Math.max(...ix) - Math.min(...ix)) / 2 * c.mmParPx, cx = (Math.max(...ix) + Math.min(...ix)) / 2, cy = (Math.max(...iy) + Math.min(...iy)) / 2;
  proche(rayon, 5, 0.1);
  const a = vues.aretes, r = (Math.max(...ix) - Math.min(...ix) + 1) / 2 - 1; // le trait est marqué du côté du pion (le plus haut)
  const tour = Array.from({ length: 36 }, (_, k) => a.gris[Math.round(cy + Math.sin(k / 36 * 2 * Math.PI) * r) * a.w + Math.round(cx + Math.cos(k / 36 * 2 * Math.PI) * r)]);
  assert.ok(tour.filter((v) => v === 0).length >= 34, 'le tour du rond de calage se voit dans les arêtes');
  assert.equal(a.gris[Math.round(cy) * a.w + Math.round(cx)], 255);
  assert.equal(vues.silhouette.gris[Math.round(cy) * a.w + Math.round(cx)], 0); // dans la silhouette, il se confond avec la patte
  baseUtilisateur = { m, vues };
});

/* ---------- Planches ---------- */
essai('Planches PNG (modèles fabriqués, base, voiture et son tracé au trait)', () => {
  const p = new Planche(3, 3);
  p.titre('Stylo3D : modeles fabriques, vus de dessus');
  const mb = S.lire(stlBinaire(BASE_TRIS), 'b.stl');
  p.image(0, 0, S.image(mb), 'Relief : silhouette');
  p.image(1, 0, S.image(mb, { methode: 'aretes' }), 'Relief : aretes');
  p.image(2, 0, S.image(mb, { methode: 'coupe', hauteur: 70 }), 'Relief : coupe a 70 %');
  const deux = S.lire(troisMf(deuxCouleurs()), 'deux.3mf');
  p.image(0, 1, S.image(deux, {}, { pxParMm: 10 }), '3MF deux couleurs : silhouette');
  p.image(1, 1, S.image(deux, { methode: 'coupe', hauteur: 40 }, { pxParMm: 10 }), '3MF deux couleurs : coupe a 2 mm');
  const L = S.lire(stlBinaire(relief(grille(20, 30, (i, j) => (j >= 24 ? 4 : i < 6 ? 2 : 0)), 1)), 'L.stl');
  p.image(2, 1, S.image(L, { vue: 'gauche' }, { pxParMm: 8 }), 'Un L, vu de gauche');
  const pouces = S.lire(troisMf(modeleXml({ unite: 'inch', objets: [{ id: 1, tris: boite(0, 0, 0, 2, 1, 0.5) }, { id: 2, composants: [{ id: 1 }, { id: 1, transform: '1 0 0 0 1 0 0 0 1 3 0 0' }] }],
    items: [{ id: 2, transform: '0 1 0 -1 0 0 0 0 1 10 0 0' }] })), 'pouces.3mf');
  p.image(0, 2, S.image(pouces, {}, { pxParMm: 4 }), 'Pouces, composant deplace');
  const pyr = [], s = [10, 10, 8], c = [[0, 0, 0], [20, 0, 0], [20, 20, 0], [0, 20, 0]];
  for (let k = 0; k < 4; k++) pyr.push([c[k], c[(k + 1) % 4], s]);
  pyr.push([c[0], c[2], c[1]], [c[0], c[3], c[2]]);
  p.image(1, 2, S.image(S.lire(stlBinaire(pyr), 'p.stl'), { methode: 'aretes' }, { pxParMm: 10 }), 'Pyramide : aretes vives');
  p.image(2, 2, S.image(mb, { vue: 'devant', methode: 'aretes' }, { pxParMm: 10 }), 'Relief vu de devant : aretes');
  p.ecrire('modeles-fabriques.png');

  const v = new Planche(2, 2, 820, 360);
  v.titre('Ma silhouette murale de voiture (STL en relief de 3 mm)');
  v.image(0, 0, voitureImg, 'Silhouette de dessus, 0,05 mm par pixel');
  v.image(1, 0, S.image(S.lire(stlBinaire(voiture), 'v.stl'), { methode: 'aretes' }), 'Aretes (le tour des traits)');
  const { x0, y0, s: sc } = v.image(0, 1, voitureImg, 'Mode Trait de formePhoto (rouge) sur la silhouette (gris)', { fond: [200, 200, 200] });
  v.traits(voitureForme.traits, x0 + voitureImg.w * sc / 2, y0 + voitureImg.h * sc / 2, sc / voitureImg.mmParPx * voitureEchelle);
  const { x0: x1, y0: y1, s: s1 } = v.image(1, 1, { w: voitureImg.w, h: voitureImg.h, gris: new Uint8Array(voitureImg.w * voitureImg.h).fill(255) }, 'Le trace seul, a taille reelle');
  v.traits(voitureForme.traits, x1 + voitureImg.w * s1 / 2, y1 + voitureImg.h * s1 / 2, s1 / voitureImg.mmParPx * voitureEchelle, [20, 20, 20]);
  v.ecrire('voiture-trait.png');

  if (baseUtilisateur) {
    const b = new Planche(3, 2, 600, 510), m = baseUtilisateur.m;
    b.titre('Base plateau.stl (lecture seule) : 189 x 161 x 11 mm, vue de dessus');
    b.image(0, 0, baseUtilisateur.vues.silhouette, 'Silhouette');
    b.image(1, 0, baseUtilisateur.vues.aretes, 'Aretes : cadre, rond de calage, poche');
    const ar = S.image(m, { methode: 'aretes' }, { pxParMm: 6 }), e = Math.max(ar.w, ar.h) * ar.mmParPx / G.PHOTO_COTE, tr = G.formePhoto(ar, { mode: 'trait' }, e);
    const { x0, y0, s: sc } = b.image(2, 0, ar, `Aretes en mode Trait : ${tr.traits.length} traits`, { fond: [205, 205, 205] });
    b.traits(tr.traits, x0 + ar.w * sc / 2, y0 + ar.h * sc / 2, sc / ar.mmParPx * e);
    b.image(0, 1, baseUtilisateur.vues.coupe, 'Coupe a mi-hauteur (5,5 mm) : le rond de calage');
    b.image(1, 1, S.image(m, { methode: 'coupe', hauteur: 25 }), 'Coupe a 2,75 mm');
    b.image(2, 1, S.image(m, { vue: 'devant', methode: 'aretes' }, { pxParMm: 6 }), 'Vue de devant : aretes');
    b.ecrire('base-plateau.png');
  }
});

console.log('\n' + mesures.map((m) => '    ' + m).join('\n'));
console.log(`\n${resultats.length} essais réussis.`);
