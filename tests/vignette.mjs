// Image d'illustration du fichier stylo (ui/stylo-vignette.js), sans navigateur. Lancer : node tests/vignette.mjs
// PLANCHE=<dossier> : écrit aussi les planches (un dessin à 3 stylos ; avec PLANCHE_SVG=<un SVG>, ce SVG passé dans la vraie
// page comme le fait tests/ui.mjs, avec le banc Playwright de OneDrop3D) : les vignettes du fichier, et ce que l'imprimante en
// montre (réduites comme le firmware, sur le fond des vignettes du thème Classique).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ici = path.dirname(fileURLToPath(import.meta.url)), ui = path.join(ici, '..', 'ui');
for (const f of ['stylo-police.js', 'stylo-geo.js', 'stylo-vignette.js']) vm.runInThisContext(fs.readFileSync(path.join(ui, f), 'utf8'), { filename: f });
const G = globalThis.StyloGeo, V = globalThis.StyloVignette;

const resultats = [];
function essai(nom, f) { f(); resultats.push(nom); console.log('ok  ' + nom); }

/* ---------- Relecteurs indépendants ---------- */
// QOI, écrit d'après la spécification 1.0 (qoiformat.org), pas d'après l'encodeur
function lireQoi(o) {
  assert.equal(String.fromCharCode(...o.subarray(0, 4)), 'qoif');
  const v = new DataView(o.buffer, o.byteOffset), w = v.getUint32(4), h = v.getUint32(8);
  assert.equal(o[12], 4, 'quatre canaux');
  const rgba = new Uint8ClampedArray(w * h * 4), index = Array.from({ length: 64 }, () => [0, 0, 0, 0]);
  let p = [0, 0, 0, 255], n = 14, run = 0;
  for (let i = 0; i < w * h; i++) {
    if (run) run--;
    else {
      const b = o[n++];
      if (b === 0xFE) p = [o[n++], o[n++], o[n++], p[3]];
      else if (b === 0xFF) p = [o[n++], o[n++], o[n++], o[n++]];
      else if (b >> 6 === 0) p = [...index[b]];
      else if (b >> 6 === 1) p = [(p[0] + ((b >> 4) & 3) - 2) & 255, (p[1] + ((b >> 2) & 3) - 2) & 255, (p[2] + (b & 3) - 2) & 255, p[3]];
      else if (b >> 6 === 2) {
        const vg = (b & 63) - 32, c = o[n++];
        p = [(p[0] + vg + (c >> 4) - 8) & 255, (p[1] + vg) & 255, (p[2] + vg + (c & 15) - 8) & 255, p[3]];
      } else run = b & 63;
      index[(p[0] * 3 + p[1] * 5 + p[2] * 7 + p[3] * 11) % 64] = [...p];
    }
    rgba.set(p, i * 4);
  }
  assert.deepEqual([...o.subarray(n)], [0, 0, 0, 0, 0, 0, 0, 1], 'fin du flux');
  return { w, h, rgba };
}
// PNG relu avec zlib de Node : signature, CRC de chaque morceau, en-tête, données (lignes sans filtre)
function lirePng(o) {
  const b = Buffer.from(o);
  assert.deepEqual([...b.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  let n = 8, w, h;
  const idat = [];
  while (n < b.length) {
    const l = b.readUInt32BE(n), type = b.toString('latin1', n + 4, n + 8);
    assert.equal(b.readUInt32BE(n + 8 + l), zlib.crc32(b.subarray(n + 4, n + 8 + l)), `CRC de ${type}`);
    if (type === 'IHDR') { w = b.readUInt32BE(n + 8); h = b.readUInt32BE(n + 12); assert.deepEqual([...b.subarray(n + 16, n + 21)], [8, 6, 0, 0, 0]); }
    if (type === 'IDAT') idat.push(b.subarray(n + 8, n + 8 + l));
    n += 12 + l;
  }
  const brut = zlib.inflateSync(Buffer.concat(idat)), rgba = new Uint8ClampedArray(w * h * 4);
  assert.equal(brut.length, h * (w * 4 + 1));
  for (let y = 0; y < h; y++) {
    assert.equal(brut[y * (w * 4 + 1)], 0, 'ligne sans filtre');
    rgba.set(brut.subarray(y * (w * 4 + 1) + 1, (y + 1) * (w * 4 + 1)), y * w * 4);
  }
  return { w, h, rgba };
}
// Les blocs de vignettes d'un fichier : { format, w, h, octets, debut, fin } (lignes de début et de fin)
function blocsDe(texte) {
  const l = texte.split('\n'), out = [];
  for (let i = 0; i < l.length; i++) {
    const m = /^; (thumbnail|thumbnail_QOI) begin (\d+)x(\d+) (\d+)$/.exec(l[i]);
    if (!m) continue;
    const fin = l.indexOf(`; ${m[1]} end`, i), donnees = l.slice(i + 1, fin);
    assert.ok(donnees.every((x) => /^; [A-Za-z0-9+/=]{1,78}$/.test(x)), 'des lignes « ; » de 78 caractères de base64 au plus');
    assert.ok(donnees.slice(0, -1).every((x) => x.length === 80));
    const b64 = donnees.map((x) => x.slice(2)).join('');
    assert.equal(b64.length, Number(m[4]), 'la taille annoncée : les caractères de base64');
    out.push({ format: m[1] === 'thumbnail' ? 'PNG' : 'QOI', w: Number(m[2]), h: Number(m[3]), octets: Buffer.from(b64, 'base64'), caracteres: b64.length, debut: i, fin });
    i = fin;
  }
  return out;
}
const lire = (b) => (b.format === 'QOI' ? lireQoi(b.octets) : lirePng(b.octets));
const px = (img, x, y) => [...img.rgba.subarray((y * img.w + x) * 4, (y * img.w + x) * 4 + 4)];
// la feuille sur une ligne et une colonne de l'image, en pixels (bords lissés comptés pour leur part)
const feuilleLigne = (img, y) => { let n = 0; for (let x = 0; x < img.w; x++) n += px(img, x, y)[3] / 255; return n; };
const feuilleColonne = (img, x) => { let n = 0; for (let y = 0; y < img.h; y++) n += px(img, x, y)[3] / 255; return n; };
// la boîte de l'encre (pixels plus sombres que 200 sur un canal) : [x0, y0, x1, y1]
function boiteEncre(img) {
  let b = null;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const [r, g, bl, a] = px(img, x, y);
    if (a === 255 && Math.min(r, g, bl) < 200) b = b ? [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)] : [x, y, x, y];
  }
  return b;
}
const proche = (a, b, e) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b} (± ${e})`);

/* ---------- Dessins d'essai ---------- */
const P = G.PROFILS;
const cercle = (cx, cy, r, n = 60) => Array.from({ length: n + 1 }, (_, i) => [cx + r * Math.cos(i / n * 2 * Math.PI), cy + r * Math.sin(i / n * 2 * Math.PI)]);
// trois stylos : un cadre noir fin, « Bonjour » au marqueur rouge, un cercle au feutre large bleu (en mm sur la feuille)
const TROIS = [
  { nom: 'Noir', couleur: '000000', profil: 'feutre_fin', ...P.feutre_fin, traits: [{ points: [[20, 40], [128, 40], [128, 140], [20, 140], [20, 40]], ferme: true }] },
  { nom: 'Rouge', couleur: 'E53935', profil: 'marqueur', ...P.marqueur, traits: G.texte('Bonjour', { hauteur: 16 }, { x0: 22, y0: 146, x1: 126, y1: 168 }) },
  { nom: 'Bleu', couleur: '1E5BD6', profil: 'feutre_large', ...P.feutre_large, traits: [{ points: cercle(74, 90, 38) }] },
];

/* ---------- Essais ---------- */
essai('Rendu : un dessin vide ou d’un seul point, la feuille A5 entière, centrée, transparente autour (portrait et paysage)', () => {
  const p = V.rendre({ orientation: 'portrait', stylos: [] }, 313, 173);
  assert.equal(p.rgba.length, 313 * 173 * 4);
  assert.deepEqual(px(p, 0, 86), [0, 0, 0, 0]);
  assert.deepEqual(px(p, 156, 86), [255, 255, 255, 255]);
  proche(feuilleLigne(p, 86), 148 * 173 / 210, 0.01); // 121,9 pixels : 148 × 210 ramené à 173 de haut, bords lissés
  proche(feuilleColonne(p, 156), 173, 0);
  const l = V.rendre({ orientation: 'paysage', stylos: [] }, 313, 173);
  proche(feuilleLigne(l, 86), 210 * 173 / 148, 0.01);
  const c = V.rendre({ orientation: 'paysage', stylos: [] }, 380, 285); // plus large que la feuille : des bandes en haut et en bas
  proche(feuilleLigne(c, 142), 380, 0);
  proche(feuilleColonne(c, 190), 148 * 380 / 210, 0.01);
  // un seul point : la feuille entière aussi (son point dessiné à sa place)
  const point = V.rendre({ orientation: 'portrait', stylos: [{ couleur: '000000', largeur: 1, traits: [{ points: [[74, 105], [74, 105]] }] }] }, 313, 173);
  assert.deepEqual(point.rgba.filter((_, i) => i % 4 === 3), p.rgba.filter((_, i) => i % 4 === 3));
  assert.ok(px(point, 156, 86)[0] < 100, 'le point au milieu');
});

essai('Rendu : cadré sur le dessin, 8 % de chaque côté, aux proportions de l’image, dans la feuille', () => {
  // un trait de 100 mm, pointe de 0,1 mm : cadre 100 × 1,16 + 0,1 = 116,1 mm de large, 58 de haut (480 × 240) ; dans la feuille
  const img = V.rendre({ orientation: 'portrait', stylos: [{ couleur: '000000', largeur: 0.1, traits: [{ points: [[20, 105], [120, 105]] }] }] }, 480, 240);
  const [x0, y0, x1, y1] = boiteEncre(img), k = 480 / 116.1;
  proche(x0, (8.05 - 0.5 / k) * k, 1.5); // le trait commence à 8 % du dessin, plus la demi-pointe, du bord de l'image
  proche(x1, 480 - 8.05 * k, 1.5);
  proche((y0 + y1) / 2, 119.5, 1); // au milieu de la hauteur
  assert.ok(img.rgba.every((v, i) => i % 4 !== 3 || v === 255), 'tout est sur la feuille');
  // un dessin carré dans le coin bas gauche de la feuille : le cadre glisse pour rester sur la feuille, le dessin contre son bord
  const coin = V.rendre({ orientation: 'portrait', stylos: [{ couleur: '000000', largeur: 0.5, traits: [{ points: [[2, 2], [22, 2], [22, 22], [2, 22], [2, 2]] }] }] }, 313, 173);
  const bc = boiteEncre(coin);
  assert.ok(coin.rgba.every((v, i) => i % 4 !== 3 || v === 255), 'tout est sur la feuille');
  assert.ok(bc[0] < 20 && bc[3] > 173 - 20, `contre le bord gauche et le bas (${bc})`);
  // plus grand que la feuille dans un sens (un dessin haut dans une image large) : la feuille entière dans ce sens, centrée
  const haut = V.rendre({ orientation: 'portrait', stylos: [{ couleur: '000000', largeur: 0.5, traits: [{ points: [[30, 10], [30, 190]] }] }] }, 313, 173);
  assert.equal(px(haut, 0, 86)[3], 0);
  assert.equal(px(haut, 312, 86)[3], 0);
  // un dessin minuscule (un trait de 1 mm) : un cadre de 10 mm au moins, pas une tache
  const mini = V.rendre({ orientation: 'portrait', stylos: [{ couleur: '000000', largeur: 0.3, traits: [{ points: [[70, 100], [71, 100]] }] }] }, 313, 173);
  const bm = boiteEncre(mini);
  assert.ok(bm[2] - bm[0] < 313 / 4, `une petite partie de la largeur (${bm})`);
});

essai('Rendu : un trait à la largeur de sa pointe, lissé ; un trait très fin garde un pixel', () => {
  // pointe de 2 mm : cadre de 118 mm de large, 4,07 pixels par mm, le trait 8,1 pixels
  const img = V.rendre({ orientation: 'portrait', stylos: [{ couleur: '000000', largeur: 2, traits: [{ points: [[20, 105], [120, 105]] }] }] }, 480, 240);
  const k = 480 / 118, colonne = (im) => Array.from({ length: im.h }, (_, y) => 255 - px(im, 240, y)[0]);
  const c = colonne(img), encre = c.reduce((a, v) => a + v, 0);
  proche(encre, 2 * k * 255, 128);
  assert.ok(c.some((v) => v > 0 && v < 255), 'des bords lissés');
  assert.equal(c.filter((v) => v === 255).length >= 7, true, 'noir au milieu du trait');
  // pointe de 0,1 mm (0,4 pixel) : un pixel de large tout de même ; « trait: 2 » (la 313 × 173 vue réduite) : deux pixels
  const fin = (opt) => colonne(V.rendre({ orientation: 'portrait', stylos: [{ couleur: '000000', largeur: 0.1, traits: [{ points: [[20, 105.3], [120, 105.3]] }] }] }, 480, 240, opt)).reduce((a, v) => a + v, 0);
  proche(fin(), 255, 40);
  proche(fin({ trait: 2 }), 510, 40);
});

essai('Rendu : les encres se multiplient (rouge sur bleu), un stylo ne fonce pas là où ses traits se touchent', () => {
  const croix = V.rendre({ orientation: 'portrait', stylos: [
    { couleur: 'E53935', largeur: 3, traits: [{ points: [[20, 105], [120, 105]] }] },
    { couleur: '1E5BD6', largeur: 3, traits: [{ points: [[70, 50], [70, 160]] }] },
  ] }, 480, 240);
  let sombre = [255, 255, 255];
  for (let y = 0; y < 240; y++) for (let x = 0; x < 480; x++) { const q = px(croix, x, y); if (q[3] === 255 && q[0] + q[1] + q[2] < sombre[0] + sombre[1] + sombre[2]) sombre = q.slice(0, 3); }
  const attendu = [0xE5 * 0x1E, 0x39 * 0x5B, 0x35 * 0xD6].map((v) => Math.round(v / 255));
  sombre.forEach((v, i) => proche(v, attendu[i], 2));
  // un même stylo qui repasse (deux segments qui se touchent, un trait qui revient sur lui-même) : jamais plus sombre que son encre
  const coude = V.rendre({ orientation: 'portrait', stylos: [{ couleur: '808080', largeur: 3, traits: [{ points: [[20, 105], [70, 105], [70, 160], [70, 105]] }] }] }, 480, 240);
  const valeurs = coude.rgba.filter((_, i) => i % 4 === 0 && coude.rgba[i + 3] === 255);
  assert.equal(Math.min(...valeurs), 128);
});

essai('Rendu : paysage, le dessin à l’endroit (le haut du dessin en haut de l’image)', () => {
  // un L du dessin en paysage (u vers la droite, v vers le haut) : un trait en haut, de u 20 à 180, et un trait qui descend
  // à gauche ; posé sur la feuille en (v ; 210 − u)
  const poser = (u, v) => [v, 210 - u];
  const img = V.rendre({ orientation: 'paysage', stylos: [{ couleur: '000000', largeur: 1, traits: [{ points: [poser(20, 60), poser(20, 120), poser(180, 120)] }] }] }, 480, 240);
  const [x0, y0, x1, y1] = boiteEncre(img);
  assert.ok(x1 - x0 > 2 * (y1 - y0), 'plus large que haut');
  assert.ok(px(img, x0 + 2, y0 + 2)[0] < 100, 'le coin du L en haut à gauche');
  assert.equal(px(img, x1 - 3, y1 - 3)[0], 255, 'rien en bas à droite');
});

essai('QOI : relu par un décodeur écrit d’après la spécification, pixel pour pixel (suites, index, écarts, transparence)', () => {
  let graine = 7;
  const hasard = () => (graine = (graine * 1103515245 + 12345) & 0x7FFFFFFF) / 0x7FFFFFFF;
  const w = 97, h = 41, rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const t = i % 7, base = [(i * 3) & 255, (i >> 2) & 255, 200, 255];
    const p = i < 150 ? [255, 255, 255, 255] // une longue suite (plus de 62)
      : t === 0 ? [0, 0, 0, 0] : t === 1 ? base.map((v, j) => (j < 3 ? v + 1 : v)) : t === 2 ? [hasard() * 256, hasard() * 256, hasard() * 256, hasard() * 256]
        : t === 3 ? [10, 20, 30, 128] : base;
    rgba.set(p.map(Math.floor), i * 4);
  }
  const img = { w, h, rgba };
  assert.deepEqual(lireQoi(V.qoi(img)), img);
  const vide = { w: 3, h: 2, rgba: new Uint8ClampedArray(24) }; // tout transparent : l'index de départ, puis une suite
  assert.deepEqual(lireQoi(V.qoi(vide)), vide);
  const dessin = V.rendre({ orientation: 'portrait', stylos: TROIS.map((s) => ({ ...s, largeur: s.largeur })) }, 313, 173);
  assert.deepEqual(lireQoi(V.qoi(dessin)), dessin);
});

essai('PNG : relu avec zlib de Node (CRC, en-tête RGBA 8 bits, données), répétitions longues et octets au hasard', () => {
  let graine = 3;
  const hasard = () => (graine = (graine * 1103515245 + 12345) & 0x7FFFFFFF) % 256;
  for (const [w, h, f] of [[1, 1, () => 9], [33, 7, hasard], [300, 200, (i) => ((i >> 2) % 300 < 150 ? 255 : (i * 7) & 255)], [200, 300, (i) => (i % 4 === 3 ? 255 : 255 - ((i >> 10) & 15))]]) {
    const img = { w, h, rgba: Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => f(i)) };
    assert.deepEqual(lirePng(V.png(img)), img, `${w} × ${h}`);
  }
  const dessin = V.rendre({ orientation: 'paysage', stylos: TROIS }, 380, 285);
  assert.deepEqual(lirePng(V.png(dessin)), dessin);
});

essai('Base64 : comme Buffer, padding compris', () => {
  for (let n = 0; n < 12; n++) {
    const o = Uint8Array.from({ length: n }, (_, i) => (i * 97 + n) & 255);
    assert.equal(V.base64(o), Buffer.from(o).toString('base64'));
  }
});

essai('Fichier : blocs de PrusaSlicer entre les réglages et M862.3, aux tailles que lit le firmware, relus à l’identique', () => {
  const { texte, plan } = G.fichier({ stylos: TROIS });
  const l = texte.split('\n'), b = blocsDe(texte);
  assert.deepEqual(b.map((x) => `${x.w}x${x.h} ${x.format}`), ['313x173 QOI', '16x16 PNG', '380x285 PNG']);
  // juste après les réglages, d'un seul tenant, puis M862.3
  assert.ok(/^; reglage_/.test(l[b[0].debut - 1]), 'après les lignes « ; reglage_ »');
  b.slice(1).forEach((x, i) => assert.equal(x.debut, b[i].fin + 1));
  assert.equal(l[b.at(-1).fin + 1], 'M862.3 P "COREONE"');
  // l'en-tête du firmware (stylos = n, stylo_i) avant la première vignette : « Avant l'impression » les lit sans la traverser
  assert.ok(l.findIndex((x) => x.startsWith('; stylo_3 = ')) < b[0].debut);
  // chaque vignette : l'image de sa taille, celle de rendre() avec le plan du fichier
  const dessin = V.depuisPlan('portrait', plan.stylos);
  for (const x of b) {
    const img = lire(x), t = V.TAILLES.find((y) => y.w === x.w && y.h === x.h);
    assert.deepEqual([img.w, img.h], [x.w, x.h]);
    assert.deepEqual(img, V.rendre(dessin, x.w, x.h, { trait: t.trait }));
  }
  // le firmware cherche une vignette dans les 2 048 premières lignes, et saute celles d'une autre taille d'un bond
  assert.ok(b.every((x) => x.debut < 2048));
  // sans vignettes : le même fichier, sans les blocs
  const sans = G.fichier({ stylos: TROIS, vignettes: false }).texte;
  assert.ok(!/thumbnail/.test(sans));
  assert.equal([...l.slice(0, b[0].debut), ...l.slice(b.at(-1).fin + 1)].join('\n'), sans);
  // le même dessin donne les mêmes octets (un fichier renvoyé est le même)
  assert.equal(G.fichier({ stylos: TROIS }).texte, texte);
});

essai('Fichier : composer() les met aussi (paysage : la vignette en paysage), « vignettes: false » les retire', () => {
  const svg = (d) => ({ localName: 'svg', getAttribute: (k) => ({ width: '60mm', height: '30mm', viewBox: '0 0 60 30' })[k] ?? null, textContent: '',
    children: [{ localName: 'path', getAttribute: (k) => ({ d, stroke: '#000000', fill: 'none' })[k] ?? null, children: [], textContent: '' }] });
  const formes = new Map([[1, G.formeSvg(G.lireSvg(svg('M0 30L60 0M0 0H60')))]]);
  const entree = { orientation: 'paysage', objets: [{ id: 1, type: 'svg', x: 105, y: 74, echelle: 1, angle: 0 }], attribution: { '000000': 1 },
    stylos: [{ id: 1, nom: 'Noir', couleur: '000000', profil: 'bille' }] };
  const { resultat } = G.composer(entree, formes), b = blocsDe(resultat.texte);
  const img = lire(b[0]), [x0, y0, x1] = boiteEncre(img);
  let haut = 0; // le trait du haut du SVG (« H60 »), horizontal dans la vignette : le dessin à l'endroit
  for (let x = x0; x <= x1; x++) haut += Math.min(...px(img, x, y0 + 1).slice(0, 3)) < 200;
  assert.ok(haut > 0.9 * (x1 - x0 + 1), `en haut, un trait sur toute la largeur (${haut} / ${x1 - x0 + 1})`);
  assert.ok(!/thumbnail/.test(G.composer({ ...entree, vignettes: false }, formes).resultat.texte));
});

// Poids et durée, pour le rapport
function poids(nom, stylos, orientation = 'portrait') {
  const t0 = performance.now(), { texte } = G.fichier({ orientation, stylos }), ms = performance.now() - t0;
  const sans = G.fichier({ orientation, stylos, vignettes: false }).texte;
  const b = blocsDe(texte), total = texte.length - sans.length;
  console.log(`    ${nom} : ${b.map((x) => `${x.w}×${x.h} ${x.format} ${(x.octets.length / 1024).toFixed(1)} Ko`).join(', ')} ; blocs ${(total / 1024).toFixed(1)} Ko de texte`
    + ` (fichier ${(sans.length / 1024).toFixed(1)} → ${(texte.length / 1024).toFixed(1)} Ko) ; fichier() ${Math.round(ms)} ms`);
  return { total, ms };
}
essai('Poids : les blocs d’un dessin à 3 stylos et d’une feuille entière hachurée', () => {
  const trois = poids('3 stylos', TROIS);
  assert.ok(trois.total < 24 * 1024, "moins de 24 Ko de texte");
  // le cas lourd : toute la zone hachurée à 0,5 mm, deux stylos croisés
  const hachures = (angle) => { const t = []; for (let c = -150; c < 150; c += 0.5) t.push({ points: [[74 + c * Math.cos(angle) - 200 * Math.sin(angle), 88 + c * Math.sin(angle) + 200 * Math.cos(angle)], [74 + c * Math.cos(angle) + 200 * Math.sin(angle), 88 + c * Math.sin(angle) - 200 * Math.cos(angle)]] }); return t; };
  const zone = G.ZONE, couper = (traits) => G.couper(traits.map((t) => ({ ...t, stylo: 1 })), zone).traits;
  const lourd = poids('feuille hachurée', [{ nom: 'Noir', couleur: '000000', profil: 'bille', traits: couper(hachures(0.5)) },
    { nom: 'Rouge', couleur: 'E53935', profil: 'bille', traits: couper(hachures(-0.6)) }]);
  assert.ok(lourd.total < 160 * 1024 && lourd.ms < 3000); // cadrée, la feuille hachurée remplit toute l'image : 120 Ko
});

/* ---------- Planches (PLANCHE=<dossier>) ---------- */
// Ce que montre l'imprimante : la 313 × 173 réduite par moyenne (comme ScaledQoiReader), sur le fond des vignettes
const FOND = [0x22, 0x24, 0x2A]; // thumb_back du thème Classique (style_od3d.hpp)
function reduire(img, num, den) {
  const w = Math.floor(img.w * num / den), h = Math.floor(img.h * num / den), rgba = new Uint8ClampedArray(w * h * 4);
  const premier = (i) => Math.ceil(i * den / num);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = [0, 0, 0];
    let n = 0;
    for (let sy = premier(y); sy < premier(y + 1); sy++) for (let sx = premier(x); sx < premier(x + 1); sx++) {
      const [r, g, b, a] = px(img, sx, sy);
      [r, g, b].forEach((v, j) => { s[j] += (v * a + FOND[j] * (255 - a)) / 255; });
      n++;
    }
    rgba.set([...s.map((v) => v / n), 255], (y * w + x) * 4);
  }
  return { w, h, rgba };
}
// des images côte à côte, sur le fond, avec 12 pixels entre elles
function rangee(images, marge = 12) {
  const w = images.reduce((n, i) => n + i.w + marge, marge), h = Math.max(...images.map((i) => i.h)) + 2 * marge;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) rgba.set([...FOND, 255], i * 4);
  let x0 = marge;
  for (const im of images) {
    for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) {
      const [r, g, b, a] = px(im, x, y), o = ((marge + y) * w + x0 + x) * 4;
      rgba.set([0, 1, 2].map((j) => ([r, g, b][j] * a + FOND[j] * (255 - a)) / 255), o);
    }
    x0 += im.w + marge;
  }
  return { w, h, rgba };
}
function planche(dossier, nom, texte) {
  const b = blocsDe(texte), images = b.map(lire), qoi313 = images[0];
  fs.writeFileSync(path.join(dossier, `${nom}-vignettes.png`), V.png(rangee(images)));
  // l'écran Impression (÷ 2), l'accueil (× 3/5), la grille Imprimer (÷ 3), « Avant l'impression » (÷ 5)
  fs.writeFileSync(path.join(dossier, `${nom}-sur-l-imprimante.png`), V.png(rangee([reduire(qoi313, 1, 2), reduire(qoi313, 3, 5), reduire(qoi313, 1, 3), reduire(qoi313, 1, 5)])));
  fs.writeFileSync(path.join(dossier, `${nom}.gcode`), texte);
  console.log(`    planche : ${path.join(dossier, nom)}-vignettes.png, -sur-l-imprimante.png`);
}

if (process.env.PLANCHE && process.env.PLANCHE !== 'non') { // non : aucune planche, comme modele3d
  const dossier = process.env.PLANCHE;
  fs.mkdirSync(dossier, { recursive: true });
  planche(dossier, 'trois-stylos', G.fichier({ stylos: TROIS }).texte);
  // en paysage : le même dessin fait dans le repère du dessin (210 × 148), posé sur la feuille comme le fait composer()
  const paysage = [[[30, 20], [180, 20], [180, 110], [30, 110], [30, 20]], null, cercle(105, 65, 38)];
  const texteP = G.texte('Bonjour', { hauteur: 16 }, { x0: 30, y0: 114, x1: 180, y1: 136 });
  const poser = (traits) => traits.map((t) => ({ ...t, points: t.points.map((q) => G.versFeuille('paysage', q)) }));
  planche(dossier, 'trois-stylos-paysage', G.fichier({ orientation: 'paysage', stylos: TROIS.map((s, i) => ({ ...s, traits: poser(i === 1 ? texteP : [{ points: paysage[i] }]) })) }).texte);
  if (process.env.PLANCHE_SVG) planche(dossier, path.basename(process.env.PLANCHE_SVG, '.svg'), await parLaPage(process.env.PLANCHE_SVG));
}

// Le SVG ouvert dans la vraie page (WebKit, faux pont Tauri, comme tests/ui.mjs), le fichier stylo enregistré : le calcul
// réel (vectorisé, tracé comme une image dans le fil de calcul), vignettes comprises
async function parLaPage(fichierSvg) {
  const { createRequire } = await import('node:module'), { spawn } = await import('node:child_process'), net = await import('node:net');
  const banc = process.env.BANC || process.env.HOME + '/Library/Application Support/fr.onedrop3d.gestion/banc-maquette';
  process.env.PLAYWRIGHT_BROWSERS_PATH ||= banc + '/navigateurs';
  const { webkit } = createRequire(banc + '/')('playwright');
  const port = await new Promise((ok) => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => ok(p)); }); });
  const serveur = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1', '--directory', ui], { stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}/index.html`;
  for (let i = 0; i < 50; i++) { try { await fetch(url); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  const navigateur = await webkit.launch();
  try {
    const p = await (await navigateur.newContext({ viewport: { width: 1000, height: 720 } })).newPage();
    await p.addInitScript(() => {
      window.__appels = [];
      const s = { imprimante_config: { adresse: '192.168.1.50', motDePasse: true }, maj_verifier: null, maj_echec_precedent: null, firmware_versions: [], firmware_cles: [],
        imprimante_etat: { version: { hostname: 'coreone', firmware: '9.1.0+18000.OD3D.48', printer: '7.1.0', modele: 'coreone' }, statut: {} }, stylo_enregistrer: null,
        dialogue_enregistrer: '/tmp/x.gcode' };
      window.__TAURI__ = {
        core: { Channel: class { constructor() { this.onmessage = () => {}; } }, invoke: async (cmd, args = {}) => { window.__appels.push([cmd, args]); return cmd in s ? structuredClone(s[cmd]) : null; } },
        dialog: { open: async () => null, ask: async () => true, save: async () => s.dialogue_enregistrer }, opener: { openUrl: async () => {} }, app: { getVersion: async () => '0.1.16' },
      };
    });
    await p.goto(url);
    await p.click('#onglet-stylo');
    await p.setInputFiles('#styloFichier', { name: path.basename(fichierSvg), mimeType: 'image/svg+xml', buffer: fs.readFileSync(fichierSvg) });
    await p.waitForFunction(() => document.querySelectorAll('#styloBilan li').length >= 2, null, { timeout: 20000 });
    await p.click('#styloEnregistrer');
    await p.waitForFunction(() => window.__appels.some(([c]) => c === 'stylo_enregistrer'), null, { timeout: 20000 });
    return await p.evaluate(() => window.__appels.find(([c]) => c === 'stylo_enregistrer')[1].texte);
  } finally {
    await navigateur.close();
    serveur.kill();
  }
}

console.log(`\n${resultats.length} essais réussis`);
