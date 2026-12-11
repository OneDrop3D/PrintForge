// Calcul du tracé au stylo (ui/stylo-geo.js et ui/stylo-police.js), sans navigateur. Lancer : node tests/stylo.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ici = path.dirname(fileURLToPath(import.meta.url)), ui = path.join(ici, '..', 'ui');
for (const f of ['stylo-police.js', 'stylo-geo.js']) vm.runInThisContext(fs.readFileSync(path.join(ui, f), 'utf8'), { filename: f });
const G = globalThis.StyloGeo;

const resultats = [];
function essai(nom, f) { f(); resultats.push(nom); console.log('ok  ' + nom); }
const proche = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b}`);
const points = (d, tol = 0.05) => G.aplatir(G.analyserD(d), [1, 0, 0, 1, 0, 0], tol);
const a = (sous) => sous.map((t) => t.points.map((p) => p.map((v) => Math.round(v * 1e6) / 1e6)));
// Un élément comme ceux de DOMParser : localName, getAttribute, children, textContent
const E = (nom, attrs = {}, ...enfants) => ({
  localName: nom, getAttribute: (k) => (k in attrs ? String(attrs[k]) : null),
  children: enfants.filter((e) => typeof e === 'object'), textContent: enfants.filter((e) => typeof e === 'string').join(''),
});

essai('Police : 95 glyphes, chacun avec le nombre de points annoncé', () => {
  assert.equal(globalThis.StyloPolice.length, 95);
  globalThis.StyloPolice.forEach((g, i) => assert.equal((g.length - 2) / 2, g[0], `caractère ${i + 32}`));
});

essai('Chemins : relatif, répétitions implicites, H/V, nombres collés, Z puis suite', () => {
  assert.deepEqual(a(points('m10 10 20 0 0 20z')), [[[10, 10], [30, 10], [30, 30], [10, 10]]]);
  assert.equal(points('m10 10 20 0 0 20z')[0].ferme, true);
  assert.deepEqual(a(points('M0,0h10v10H0V5')), [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 5]]]);
  assert.deepEqual(a(points('M0-1.5.5.5L1e1,0')), [[[0, -1.5], [0.5, 0.5], [10, 0]]]);
  // après Z sans M, le sous-chemin suivant part du même point ; une erreur arrête la lecture
  assert.deepEqual(a(points('M0 0L10 0 10 10Z l5 5 M20 0 L30 0 X 40 40')), [[[0, 0], [10, 0], [10, 10], [0, 0]], [[0, 0], [5, 5]], [[20, 0], [30, 0]]]);
});

essai('Chemins : arcs (drapeaux collés) et courbes S/Q/T', () => {
  for (const d of ['M0 0 A10 10 0 0 1 20 0', 'M0 0a10 10 0 0120 0']) {
    const [t] = points(d, 0.01);
    for (const p of t.points) proche(Math.hypot(p[0] - 10, p[1]), 10, 1e-3);
    assert.ok(t.points.some((p) => Math.abs(p[0] - 10) < 1e-6 && Math.abs(p[1] + 10) < 1e-3), 'sens 1 : passe par (10, −10)');
  }
  // rayon trop petit : agrandi jusqu'à joindre les deux bouts
  const [r] = points('M0 0A1 1 0 0 0 20 0', 0.01);
  for (const p of r.points) proche(Math.hypot(p[0] - 10, p[1]), 10, 1e-3);
  // S reflète le point de contrôle d'avant : milieu de la 2e courbe en (15 ; −7,5)
  const [s] = points('M0 0 C0 10 10 10 10 0 S20 -10 20 0', 0.001);
  assert.ok(s.points.some((p) => Math.abs(p[0] - 15) < 1e-9 && Math.abs(p[1] + 7.5) < 1e-9));
  // T reflète Q : la 2e quadratique descend sous l'axe
  const [q] = points('M0 0 Q5 10 10 0 T20 0', 0.001);
  assert.ok(q.points.some((p) => p[0] > 10 && p[1] < -4.9) && q.points.some((p) => p[0] < 10 && p[1] > 4.9));
  assert.deepEqual(q.points.at(-1), [20, 0]);
});

essai('Matrices composées et unités', () => {
  const m = G.lireTransform('translate(10,20) rotate(90) scale(2)');
  assert.deepEqual(G.appliquer(m, [1, 0]).map((v) => Math.round(v * 1e9) / 1e9), [10, 22]);
  assert.deepEqual(G.appliquer(G.lireTransform('rotate(90 10 10)'), [20, 10]).map((v) => Math.round(v * 1e9) / 1e9), [10, 20]);
  assert.deepEqual(G.appliquer(G.lireTransform('skewX(45)'), [0, 10]).map((v) => Math.round(v * 1e9) / 1e9), [10, 10]);
  assert.deepEqual(G.appliquer(G.lireTransform('matrix(1 2 3 4 5 6)'), [1, 1]), [9, 12]);
  for (const v of ['1in', '72pt', '6pc', '96px', '96', '2.54cm', '25.4mm']) proche(G.enMm(v), 25.4, 1e-9);
  assert.equal(G.enMm('50%'), null);
  // 100 mm pour un viewBox de 50 : 2 mm par unité ; hauteur seule : la largeur suit le viewBox ; sans rien : 96 par pouce
  assert.deepEqual(G.matriceDocument(E('svg', { width: '100mm', height: '100mm', viewBox: '0 0 50 50' })), [2, 0, 0, 2, 0, 0]);
  assert.deepEqual(G.matriceDocument(E('svg', { height: '20mm', viewBox: '10 0 10 10' })), [2, 0, 0, 2, -20, 0]);
  proche(G.matriceDocument(E('svg', {}))[0], 25.4 / 96);
  // groupes imbriqués : les transformations se composent, du document à l'élément
  const svg = E('svg', { width: '100mm', height: '100mm', viewBox: '0 0 100 100' },
    E('g', { transform: 'translate(10 0)' }, E('g', { transform: 'scale(2)' }, E('line', { x1: 0, y1: 0, x2: 5, y2: 0, stroke: '#000' }))));
  assert.deepEqual(a(G.lireSvg(svg).traits), [[[10, 0], [20, 0]]]);
});

essai('Cercle de 10 mm aplati : écart au vrai cercle ≤ 0,05 mm', () => {
  const svg = E('svg', { width: '10mm', height: '10mm', viewBox: '0 0 10 10' }, E('circle', { cx: 5, cy: 5, r: 5, fill: 'none', stroke: 'black' }));
  const [t] = G.lireSvg(svg).traits;
  assert.equal(t.ferme, true);
  assert.deepEqual(t.points[0], t.points.at(-1));
  assert.ok(t.points.length > 12, `${t.points.length} points`);
  for (let i = 1; i < t.points.length; i++) {
    const [p, q] = [t.points[i - 1], t.points[i]];
    proche(Math.hypot(q[0] - 5, q[1] - 5), 5, 1e-4);
    const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    assert.ok(5 - Math.hypot(m[0] - 5, m[1] - 5) <= 0.05, 'corde trop loin du cercle');
  }
});

essai('SVG : couleurs (attribut, style, classe, héritée), use, éléments ignorés avec leur message', () => {
  const svg = E('svg', { width: '100mm', height: '100mm', viewBox: '0 0 100 100' },
    E('style', {}, '.r { stroke: #e53935; fill: none } /* rouge */'),
    E('defs', {}, E('path', { id: 'trait', d: 'M0 0H10' })),
    E('rect', { x: 10, y: 10, width: 20, height: 10, rx: 2, fill: 'none', stroke: 'rgb(0, 0, 255)' }),
    E('path', { class: 'r', d: 'M0 50H50' }),
    E('g', { style: 'stroke:#0f0; fill:none' }, E('line', { x1: 0, y1: 60, x2: 10, y2: 60 }), E('use', { href: '#trait', y: 70 })),
    E('circle', { cx: 50, cy: 50, r: 5 }), // ni trait ni remplissage donné : remplie en noir, son contour est tracé
    E('path', { d: 'M0 90H9', fill: 'none' }), // invisible : rien
    E('g', { style: 'display:none' }, E('path', { d: 'M0 0H99', stroke: '#000' })),
    E('text', {}, 'Bonjour'), E('image', {}),
    E('path', { d: 'M0 95H9', stroke: '#000', 'clip-path': 'url(#c)' }));
  const lu = G.lireSvg(svg);
  assert.deepEqual(lu.couleurs, ['0000FF', 'E53935', '00FF00', '000000']);
  assert.deepEqual(lu.traits.map((t) => t.couleur), ['0000FF', 'E53935', '00FF00', '00FF00', '000000', '000000']);
  assert.deepEqual(a([lu.traits[3]]), [[[0, 70], [10, 70]]], 'use décalé de y');
  // le tour d'une forme remplie est marqué « plein » : un SVG fait de formes pleines se trace comme une image
  assert.deepEqual(lu.traits.map((t) => !!t.plein), [false, false, false, false, true, false]);
  assert.deepEqual([...lu.messages].sort(), ['cache', 'decoupe', 'defs', 'image', 'texte']);
  // coins arrondis : le rectangle reste dans sa boîte, sans toucher ses coins
  const r = lu.traits[0].points;
  assert.ok(r.every(([x, y]) => x >= 10 - 1e-9 && x <= 30 + 1e-9 && y >= 10 - 1e-9 && y <= 20 + 1e-9));
  assert.ok(!r.some(([x, y]) => x === 10 && y === 10));
  assert.equal(G.hex('#abc'), 'AABBCC');
  assert.equal(G.hex('none'), null);
  assert.equal(G.hex('navy', () => '#000080'), '000080');
});

essai('SVG piégé : chaque limite arrête la lecture vite, avec sa raison', () => {
  const vite = (f) => { const t = performance.now(); f(); const ms = performance.now() - t; assert.ok(ms < 3000, `${ms} ms`); };
  const limite = (svg) => { try { G.lireSvg(svg); } catch (e) { assert.ok(e instanceof G.Limite, String(e)); return e.limite; } return null; };
  const liste = (enfants) => Object.assign(E('svg', { width: '100mm', height: '100mm', viewBox: '0 0 100 100' }), { children: enfants });
  const doc = (...enfants) => liste(enfants);
  // « bombe » de copies : 7 niveaux de 10 « use » font 10 millions de copies, de traits ou de groupes vides
  for (const feuille of [E('path', { id: 'n0', d: 'M0 0H1', stroke: '#000' }), E('g', { id: 'n0' })]) {
    const niveaux = [feuille];
    for (let k = 1; k <= 7; k++) niveaux.push(E('g', { id: `n${k}` }, ...Array.from({ length: 10 }, () => E('use', { href: `#n${k - 1}` }))));
    vite(() => assert.ok(['elements', 'traits'].includes(limite(doc(E('defs', {}, ...niveaux), E('use', { href: '#n7' }))))));
  }
  // références circulaires : ignorées, sans boucle sans fin
  vite(() => assert.equal(limite(doc(E('g', { id: 'a' }, E('use', { href: '#b' }), E('path', { d: 'M0 0H5', stroke: '#000' })), E('g', { id: 'b' }, E('use', { href: '#a' })))), null));
  // groupes imbriqués trop profond, trop d'éléments, trop de traits, trop de points
  let g = E('path', { d: 'M0 0H1', stroke: '#000' });
  for (let k = 0; k < 100; k++) g = E('g', {}, g);
  vite(() => assert.equal(limite(doc(g)), 'profondeur'));
  vite(() => assert.equal(limite(liste(Array.from({ length: G.LIMITES.elements + 1 }, () => E('g', {})))), 'elements'));
  vite(() => assert.equal(limite(liste(Array.from({ length: G.LIMITES.traits + 1 }, (_, i) => E('line', { x1: 0, y1: i % 100, x2: 50, y2: i % 100, stroke: '#000' })))), 'traits'));
  vite(() => assert.equal(limite(doc(E('path', { d: 'M0 0' + ' l0.1 0.1 0.1 -0.1'.repeat(G.LIMITES.points / 2 + 1), stroke: '#000' }))), 'points'));
  // une courbe agrandie un million de fois : découpée jusqu'à la limite de points, pas au-delà
  vite(() => assert.equal(limite(doc(E('g', { transform: 'scale(1000000)' }, ...Array.from({ length: 10 }, () => E('path', { d: 'M0 0C0 50 100 50 100 0', stroke: '#000' }))))), 'points'));
  // un nombre infini : le trait est ôté, rien d'illisible ne sort
  const lu = G.lireSvg(doc(E('path', { d: 'M0 0L1e999 0', stroke: '#000' }), E('path', { d: 'M0 0L10 0', stroke: '#000' })));
  assert.equal(lu.traits.length, 1);
});

// une image fabriquée : f(x, y) vrai = encre (pixels au centre)
const image = (w, h, f) => { const g = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = f(x + 0.5, y + 0.5) ? 20 : 245; return { w, h, gris: g }; };
const longueur = (pts) => pts.reduce((a, p, i) => a + (i ? Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
const STYLOS = [{ id: 1, nom: 'Noir', couleur: '000000', profil: 'feutre_fin' }, { id: 2, nom: 'Rouge', couleur: 'E53935', profil: 'bille' }];

essai('Objets : un carré tourné de 90° autour de son centre, un texte déplacé puis tourné, boîte, hors zone', () => {
  const carre = { traits: [{ points: [[-10, -5], [10, -5], [10, 5], [-10, 5], [-10, -5]], ferme: true }], l: 20, h: 10 };
  const o = { x: 50, y: 60, echelle: 1, angle: 90 };
  // 90° dans le sens des aiguilles d'une montre : (10 ; 5) va en (5 ; −10) autour du centre
  assert.deepEqual(G.appliquer(G.matriceObjet(o), [10, 5]).map((v) => Math.round(v * 1e9) / 1e9), [55, 50]);
  assert.deepEqual(G.boiteObjet(o, carre), { x0: 45, y0: 50, x1: 55, y1: 70 });
  const b2 = G.boiteObjet({ ...o, echelle: 2, angle: 45 }, carre), demi = 30 * Math.SQRT1_2; // (20 + 10) × 2 / 2 × √2 / 2… en demi-diagonales
  proche(b2.x1 - b2.x0, 2 * demi, 1e-9);
  assert.equal(G.dansZone(o, carre, G.ZONE), true);
  assert.equal(G.dansZone({ ...o, x: 3 }, carre, G.ZONE), false);
  // un texte : sa forme est centrée ; déplacé puis tourné, son centre reste où on l'a mis
  const t = G.formeTexte('Été\nà Noël', { hauteur: 10, interligne: 1.6, alignement: 'centre' });
  const b = G.boite(t.traits);
  proche((b.x0 + b.x1) / 2, 0, 1e-9); proche((b.y0 + b.y1) / 2, 0, 1e-9);
  const ot = { x: 74, y: 90, echelle: 1, angle: 0 }, ot2 = { ...ot, x: 80, angle: 180 };
  const bt = G.boiteObjet(ot, t), bt2 = G.boiteObjet(ot2, t);
  proche(bt2.x1 - bt2.x0, bt.x1 - bt.x0, 1e-9);
  proche((bt2.x0 + bt2.x1) / 2, 80, 1e-9);
  assert.throws(() => G.formeTexte('W'.repeat(30000)), (e) => e instanceof G.Limite);
});

essai('Image : détourage du blanc, recadrage sur le dessin', () => {
  const img = image(300, 200, (x, y) => x > 100 && x < 160 && y > 50 && y < 90);
  // fond presque blanc (245) et encre (20) : le seuil tombe entre les deux
  const s = G.seuilAuto(img.gris);
  assert.ok(s > 20 && s <= 245, `${s}`);
  assert.deepEqual(G.boiteEncre(img, s, 2), { x: 98, y: 48, w: 64, h: 44 });
  assert.equal(G.boiteEncre(image(50, 50, () => false), 128), null, 'toute blanche');
});

essai('Image en contours : un disque noir donne un cercle fermé du bon rayon ; un damier, un contour par case', () => {
  const disque = G.formePhoto(image(400, 400, (x, y) => Math.hypot(x - 200, y - 200) <= 100), { mode: 'contours', seuil: 128 });
  assert.equal(disque.traits.length, 1);
  assert.ok(disque.traits[0].ferme);
  // 400 px pour 100 mm : rayon de 25 mm, à 0,5 mm près
  for (const p of disque.traits[0].points) proche(Math.hypot(p[0], p[1]), 25, 0.5);
  assert.deepEqual([disque.l, disque.h], [100, 100]);
  const damier = G.formePhoto(image(200, 200, (x, y) => (Math.floor(x / 50) + Math.floor(y / 50)) % 2 === 0), { mode: 'contours', seuil: 128 });
  assert.equal(damier.traits.length, 8);
});

essai('Image en hachures : l’écart des lignes est celui demandé, sur la feuille', () => {
  const noir = image(200, 200, () => true);
  for (const [ecart, echelle] of [[2, 1], [1, 0.5]]) {
    const f = G.formePhoto(noir, { mode: 'hachures', seuil: 128, ecart, angleHachures: 0 }, echelle);
    const ys = [...new Set(f.traits.map((t) => Math.round(t.points[0][1] * 1000)))].sort((a, b) => a - b);
    // sur la feuille, après l'échelle de l'objet : l'écart demandé (à un pixel près, 0,5 mm ici)
    ys.slice(1).forEach((y, i) => proche((y - ys[i]) / 1000 * echelle, ecart, 0.5 * echelle));
  }
});

essai('Image au trait : un passage au milieu de chaque trait ; choix automatique trait ou contours', () => {
  // un anneau de 6 px d'épaisseur : un seul trait fermé, au milieu (rayon 150 px de 400 → 37,5 mm)
  const anneau = image(400, 400, (x, y) => Math.abs(Math.hypot(x - 200, y - 200) - 150) < 3);
  const f = G.formePhoto(anneau, { mode: 'auto', seuil: 128 });
  assert.equal(f.mode, 'trait');
  assert.equal(f.traits.length, 1);
  assert.ok(f.traits[0].ferme);
  for (const p of f.traits[0].points) proche(Math.hypot(p[0], p[1]), 37.5, 0.5);
  // un anneau barré : l'anneau en deux arcs, la barre en trois morceaux, aucune miette
  const barre = G.formePhoto(image(600, 600, (x, y) => Math.abs(Math.hypot(x - 300, y - 300) - 200) < 2 || (Math.abs(x - y) < 2.5 && x > 100 && x < 500)), { mode: 'trait', seuil: 128 });
  assert.equal(barre.traits.length, 5);
  assert.ok(barre.traits.every((t) => longueur(t.points) > 5));
  // une forme pleine : son tour
  assert.equal(G.formePhoto(image(300, 300, (x, y) => Math.hypot(x - 150, y - 150) < 100), { mode: 'auto', seuil: 128 }).mode, 'contours');
});

// Un dessin au trait du genre de la voiture tracée par l'utilisateur le 11/12 : traits noirs fins sur fond clair, longues
// courbes (toit, caisse, ailes), petits détails serrés (grille, phare, rétroviseur). Rendu en tamponnant des disques.
function voiture(w = 1400, h = 520, epaisseur = 3) {
  const gris = new Uint8Array(w * h).fill(245), lignes = [];
  const courbe = (f, n = 400) => lignes.push(Array.from({ length: n + 1 }, (_, i) => f(i / n)));
  courbe((t) => [150 + 1100 * t, 330 - 230 * Math.sin(Math.PI * t) ** 0.8]);          // le toit
  courbe((t) => [100 + 1200 * t, 340 + 25 * Math.sin(2 * Math.PI * t)]);               // la caisse
  for (const cx of [330, 1050]) courbe((t) => [cx + 120 * Math.cos(Math.PI * t), 420 - 120 * Math.sin(Math.PI * t)], 200); // les ailes
  courbe((t) => [700 + 260 * t, 160 + 60 * t * t], 100);                                // la porte
  for (let k = 0; k < 6; k++) courbe((t) => [130 + 70 * t, 370 + 9 * k], 20);          // la grille, 9 px d'écart
  courbe((t) => [250 + 30 * Math.cos(2 * Math.PI * t), 300 + 14 * Math.sin(2 * Math.PI * t)], 60); // le phare
  courbe((t) => [560 + 25 * Math.cos(2 * Math.PI * t), 190 + 12 * Math.sin(2 * Math.PI * t)], 60); // le rétroviseur
  const r = epaisseur / 2;
  for (const l of lignes) for (let i = 1; i < l.length; i++) {
    const [a, b] = [l[i - 1], l[i]], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2);
    for (let k = 0; k <= n; k++) {
      const x = a[0] + (b[0] - a[0]) * k / n, y = a[1] + (b[1] - a[1]) * k / n;
      for (let yy = Math.floor(y - r); yy <= y + r; yy++) for (let xx = Math.floor(x - r); xx <= x + r; xx++)
        if (xx >= 0 && yy >= 0 && xx < w && yy < h && Math.hypot(xx + 0.5 - x, yy + 0.5 - y) <= r) gris[yy * w + xx] = 15;
    }
  }
  return { img: { w, h, gris }, milieu: lignes.reduce((a, l) => a + longueur(l), 0) * G.PHOTO_COTE / w };
}

essai('Dessin au trait (la voiture) : un seul passage par trait, des poses raccordées, des courbes lisses', () => {
  const { img, milieu } = voiture();
  const total = (f) => f.traits.reduce((a, t) => a + longueur(t.points), 0);
  const avant = G.formePhoto(img, { mode: 'contours', seuil: 128 }), apres = G.formePhoto(img, { mode: 'auto', seuil: 128 });
  assert.equal(apres.mode, 'trait', 'choisi tout seul pour un dessin au trait');
  // « Contours » passe des deux côtés de chaque trait ; « Trait » une seule fois, au milieu
  assert.ok(total(avant) > 1.8 * milieu, `contours : ${total(avant).toFixed(0)} mm pour ${milieu.toFixed(0)} mm de traits`);
  proche(total(apres), milieu, 0.08 * milieu);
  // les poses du stylo : les bouts qui se touchent sont raccordés, les miettes ôtées
  const stylo = { nom: 'Rouge', couleur: 'E53935', profil: 'feutre_fin', traits: apres.traits.map((t) => ({ ...t, points: t.points.map(([x, y]) => [x + 74, y + 90]) })) };
  const poses = G.fichier({ stylos: [stylo] }).texte.match(/^G0 /gm).length;
  assert.ok(poses < apres.traits.length, `${poses} poses pour ${apres.traits.length} traits`);
  // les longues courbes : sans marches d'escalier, le stylo tourne toujours du même côté sur le toit
  const toit = apres.traits.reduce((a, t) => (longueur(t.points) > longueur(a.points) ? t : a));
  const virages = toit.points.slice(2).map((p, i) => { const [a, b] = [toit.points[i], toit.points[i + 1]]; return Math.sign((b[0] - a[0]) * (p[1] - b[1]) - (b[1] - a[1]) * (p[0] - b[0])); }).filter(Boolean);
  const sens = Math.sign(virages.reduce((a, v) => a + v, 0)), memes = virages.filter((v) => v === sens).length / virages.length;
  assert.ok(memes > 0.9, `${Math.round(memes * 100)} % des virages du même côté`);
  console.log(`    voiture : ${milieu.toFixed(0)} mm de traits ; contours ${avant.traits.length} traits, ${total(avant).toFixed(0)} mm ; trait ${apres.traits.length} traits, ${total(apres).toFixed(0)} mm, ${poses} poses`);
});

essai('Raccorder : un trait qui commence où finit le précédent le prolonge ; les miettes sont ôtées', () => {
  const r = G.raccorder([{ points: [[0, 0], [10, 0]] }, { points: [[10.2, 0], [20, 0]] }, { points: [[25, 0], [30, 0]] }], 0.5);
  assert.deepEqual(r.map((t) => t.points), [[[0, 0], [10, 0], [10.2, 0], [20, 0]], [[25, 0], [30, 0]]]);
  const g = G.fichier({ stylos: [{ nom: 'x', couleur: '000000', profil: 'marqueur', traits: [{ points: [[10, 10], [11, 10]] }, { points: [[20, 20], [40, 20]] }] }] }).texte;
  assert.equal(g.match(/^G0 /gm).length, 1, 'le trait de 1 mm, plus court que la pointe d’un marqueur (2 mm), n’est pas tracé');
});

essai('composer : objets placés, tournés, rognés, rangés par stylo ; feuille trop chargée', () => {
  const formes = new Map([[1, G.formeTexte('Ab', { hauteur: 8 })], [2, { traits: [{ couleur: 'E53935', points: [[-20, 0], [20, 0]], ferme: false }], l: 40, h: 0 }]]);
  const objets = [{ id: 1, type: 'texte', x: 74, y: 90, echelle: 1, angle: 0, stylo: 42 }, { id: 2, type: 'svg', x: 74, y: 60, echelle: 1, angle: 90 }];
  const { resultat, coupe } = G.composer({ orientation: 'portrait', objets, attribution: { E53935: 2 }, stylos: STYLOS, genere_par: 'essai' }, formes);
  assert.equal(coupe, false);
  assert.match(resultat.texte, /^M2021 S1 P2 N"Noir" C"000000"$/m); // stylo inconnu (42) : le premier
  assert.match(resultat.texte, /^M2021 S2 P2 N"Rouge" C"E53935"$/m);
  // la ligne rouge tournée de 90° : verticale, X = 74, de Y 40 à 80
  assert.match(resultat.texte, /^G0 X74\.00 Y40\.00 F9000\nG1 Z99\.75 F1200\nG1 X74\.00 Y80\.00 F2400$/m);
  // un objet caché n'est pas tracé ; un objet qui sort : rogné
  assert.equal(G.composer({ orientation: 'portrait', objets: [{ ...objets[1], cache: true }], stylos: STYLOS }, formes).resultat, null);
  assert.equal(G.composer({ orientation: 'portrait', objets: [{ ...objets[1], x: 5 }], attribution: { E53935: 2 }, stylos: STYLOS }, formes).coupe, true);
  const lourd = { traits: [{ points: Array.from({ length: G.LIMITES.points + 1 }, (_, i) => [i % 100, Math.floor(i / 100) % 100]) }], l: 100, h: 100 };
  assert.equal(G.composer({ orientation: 'portrait', objets: [{ id: 9, type: 'texte', x: 74, y: 90, echelle: 0.5, angle: 0 }], stylos: STYLOS }, new Map([[9, lourd]])).trop, true);
});

essai('Projet : relu, vérifié, et le même G-code une fois rouvert', () => {
  const projet = { format: 'pfstylo', version: G.PROJET_VERSION, orientation: 'paysage', stylos: STYLOS, attribution: {},
    objets: [{ id: 3, type: 'texte', texte: 'Bonjour', hauteur: 12, interligne: 1.6, alignement: 'gauche', x: 120, y: 70, echelle: 1, angle: 30, stylo: 2 }], contenus: {} };
  const gcode = (p) => G.composer({ ...p, genere_par: 'essai' }, new Map(p.objets.map((o) => [o.id, G.formeTexte(o.texte, o)]))).resultat.texte;
  const relu = G.lireProjet(JSON.stringify(projet));
  assert.equal(gcode(relu), gcode(projet));
  assert.match(gcode(relu), /^; orientation = paysage$/m);
  for (const [faux, raison] of [['{', 'format'], [JSON.stringify({ ...projet, format: 'autre' }), 'format'], [JSON.stringify({ ...projet, version: 99 }), 'version'],
    [JSON.stringify({ ...projet, objets: [{ ...projet.objets[0], x: 'a' }] }), 'contenu'], [JSON.stringify({ ...projet, stylos: [] }), 'contenu'],
    [JSON.stringify({ ...projet, objets: [{ id: 4, type: 'photo', x: 0, y: 0, echelle: 1, angle: 0, contenu: 'absent' }] }), 'contenu']])
    assert.throws(() => G.lireProjet(faux), new RegExp(raison));
});

essai('Paysage : le dessin tourne, son bord gauche va au fond', () => {
  const c = G.cadre('paysage');
  assert.deepEqual([c.l, c.h], [210, 148]);
  const { MARGE: m, MARGE_HAUT: h } = G;
  assert.deepEqual(c.zone, { x0: h, y0: m, x1: 210 - m, y1: 148 - m });
  // le coin haut gauche de la zone du dessin est au fond à gauche de la zone de la feuille, et ainsi de suite
  assert.deepEqual(G.versFeuille('paysage', [h, 148 - m]), [148 - m, 210 - h]);
  assert.deepEqual(G.versFeuille('paysage', [210 - m, m]), [m, m]);
  assert.deepEqual(G.versFeuille('portrait', [12, 34]), [12, 34]);
});

essai('Zone : marges des bords et du haut ; rien n’en sort, même en taille réelle', () => {
  // la cote du haut n'est écrite qu'une fois (stylo-geo.js) : la zone en découle
  assert.deepEqual(G.ZONE, { x0: G.MARGE, y0: G.MARGE, x1: 148 - G.MARGE, y1: 210 - G.MARGE_HAUT });
  const grand = [{ points: [[0, 0], [300, 0], [300, 300], [0, 300], [0, 0]], ferme: true }, { points: [[150, 150], [151, 151]], ferme: false }];
  const dans = (traits, z) => traits.every((t) => t.points.every(([x, y]) => x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1));
  for (const sens of ['portrait', 'paysage']) {
    const z = G.cadre(sens).zone;
    const ajuste = G.couper(G.placer(grand, 'ajuster', z), z);
    assert.equal(ajuste.coupe, false, 'ajusté : rien de coupé');
    assert.ok(dans(ajuste.traits, z));
    const b = G.boite(ajuste.traits);
    proche(Math.min(b.x1 - b.x0, z.x1 - z.x0), Math.min(b.x1 - b.x0, b.y1 - b.y0), 1e-6);
    const reel = G.couper(G.placer(grand, 'reel', z), z);
    assert.equal(reel.coupe, true, 'taille réelle : le grand carré est coupé');
    assert.ok(dans(reel.traits, z));
    assert.equal(reel.traits.length, 1, 'le carré sort tout entier, seul le petit trait du milieu reste');
  }
  // un trait qui sort puis rentre : deux morceaux, ouverts
  const z = G.ZONE, r = G.couper([{ points: [[10, 10], [10, 200], [20, 200], [20, 10]], ferme: false }], z);
  assert.deepEqual(r.traits.map((t) => t.points), [[[10, 10], [10, z.y1]], [[20, z.y1], [20, 10]]]);
});

essai('Tri : tous les traits présents, trajets levés plus courts', () => {
  let graine = 7;
  const hasard = () => ((graine = (graine * 16807) % 2147483647) / 2147483647);
  const traits = [];
  for (let i = 0; i < 60; i++) { const x = 10 + hasard() * 120, y = 10 + hasard() * 150; traits.push({ points: [[x, y], [x + 3, y + hasard() * 4]], ferme: false }); }
  traits.push({ points: [[50, 50], [60, 50], [60, 60], [50, 60], [50, 50]], ferme: true });
  const leve = (liste, p = [6, 6]) => liste.reduce((s, t) => { const d = Math.hypot(t.points[0][0] - p[0], t.points[0][1] - p[1]); p = t.points.at(-1); return s + d; }, 0);
  const tries = G.trier(traits, [6, 6]);
  assert.equal(tries.length, traits.length);
  const cle = (t) => JSON.stringify([...t.points.slice(0, t.ferme ? -1 : undefined)].map(String).sort());
  assert.deepEqual(tries.map(cle).sort(), traits.map(cle).sort());
  assert.ok(leve(tries) < leve(traits) / 3, `${leve(tries)} contre ${leve(traits)}`);
  // un contour fermé commence au sommet le plus proche ; un trait est retourné si son autre bout est plus près
  assert.deepEqual(G.trier([traits.at(-1)], [61, 61])[0].points, [[60, 60], [50, 60], [50, 50], [60, 50], [60, 60]]);
  assert.deepEqual(G.trier([{ points: [[0, 0], [10, 0]], ferme: false }], [11, 0])[0].points, [[10, 0], [0, 0]]);
});

essai('Texte : « Été à Noël », accents posés, largeur attendue', () => {
  // chasses de la police : É 19, t 12, é 18, espace 16, à 19, espace 16, N 22, o 19, ë 18, l 8
  proche(G.largeurTexte('Été à Noël', 21), 167);
  proche(G.largeurTexte('Été à Noël', 10.5), 83.5);
  const z = { x0: 0, y0: 0, x1: 1000, y1: 1000 }, traits = G.texte('Été à Noël', { hauteur: 21 }, z);
  // 4 + 1 (É), 2 (t), 1 + 1 (é), 2 + 1 (à), 3 (N), 1 (o), 1 + 2 (ë), 1 (l)
  assert.equal(traits.length, 20);
  const base = 1000 - 28, hauts = traits.flatMap((t) => t.points.map((p) => p[1] - base));
  proche(Math.max(...hauts), 27); // l'aigu de É, au-dessus de la capitale
  assert.ok(traits.some((t) => t.points.every((p) => p[1] - base >= 16 && p[0] > 19 + 12)), 'accent sur une minuscule');
  // œ et guillemets, caractère inconnu
  proche(G.largeurTexte('cœur', 21), G.largeurTexte('coeur', 21));
  proche(G.largeurTexte('«»', 21), 30);
  proche(G.largeurTexte('☃', 21), G.largeurTexte('?', 21));
  // retour à la ligne à la largeur de la zone, alignement à droite
  const ligne = (t) => Math.round(t.points[0][1] * 1e6);
  const lignes = new Set(G.texte('un deux trois quatre', { hauteur: 10 }, { x0: 0, y0: 0, x1: 60, y1: 100 }).map(ligne));
  assert.ok(lignes.size >= 2);
  const droite = G.texte('a', { hauteur: 21, alignement: 'droite' }, { x0: 0, y0: 0, x1: 100, y1: 100 });
  proche(Math.max(...droite.flatMap((t) => t.points.map((p) => p[0]))), 100 - 19 + 15, 1e-9);
});

essai('Profils : bornés, Z et vitesses dans le contrat', () => {
  assert.deepEqual(G.reglages({ profil: 'personnalise', vitesse: 500, levee: 0, appui: 2, attente: -3 }), { profil: 'personnalise', vitesse: 100, levee: 1, appui: 0.5, attente: 0, largeur: 0.5, trajet: 150, z: 20 });
  // un profil connu impose levée, appui, attente et largeur ; les vitesses sont celles du stylo (sinon celle du profil)
  assert.deepEqual(G.reglages({ profil: 'marqueur', vitesse: 1, levee: 9 }), { profil: 'marqueur', ...G.PROFILS.marqueur, vitesse: 5, trajet: 150, z: 20 });
  assert.equal(G.reglages({ profil: 'crayon' }).vitesse, G.PROFILS.crayon.vitesse);
  const r = G.fichier({ stylos: [{ nom: 'A"b;c', couleur: '#123456', profil: 'personnalise', vitesse: 999, levee: 99, appui: -9, attente: 9999,
    traits: [{ points: [[10, 10], [20, 20]], ferme: false }, { points: [[30, 30], [40, 30]], ferme: false }] }] });
  assert.match(r.texte, /^M2021 S1 P1 N"Abc" C"123456"$/m);
  assert.match(r.texte, /^; stylo_1 = Abc ; 123456 ; personnalise ; vitesse 100 ; levee 10\.00 ; appui -0\.20$/m);
  assert.match(r.texte, /^G4 P500$/m);
  for (const l of r.texte.split('\n')) {
    const z = /^G[01] .*Z([\d.]+)/.exec(l), f = /^G[01] .*F(\d+)/.exec(l);
    if (z) assert.ok(z[1] >= 99.4 && z[1] <= 114, l);
    if (f && /Z/.test(l)) assert.equal(f[1], '1200', l);
    else if (f) assert.ok(Number(f[1]) <= 9000, l);
  }
  // vitesses du stylo : stylo levé et pose à lui, le contrat reste le plafond (150 et 20 mm/s)
  const v = (s) => G.fichier({ stylos: [{ nom: 'x', couleur: '000000', profil: 'bille', traits: [{ points: [[10, 10], [20, 10]] }], ...s }] }).texte;
  assert.match(v({ trajet: 80, z: 8 }), /^G0 X10\.00 Y10\.00 F4800\nG1 Z99\.75 F480$/m);
  assert.match(v({ trajet: 999, z: 99 }), /^G0 X10\.00 Y10\.00 F9000\nG1 Z99\.75 F1200$/m);
  // les allures : « soigné » plus lent partout, « rapide » plus vite en tracé, jamais au-delà des bornes
  assert.deepEqual(G.allure('soigne', 'feutre_fin'), { vitesse: 30, trajet: 80, z: 8 });
  assert.deepEqual(G.allure('normal', 'feutre_fin'), { vitesse: 50, trajet: 150, z: 20 });
  assert.deepEqual(G.allure('rapide', 'marqueur'), { vitesse: 90, trajet: 150, z: 20 });
  assert.equal(G.allure('rapide', 'personnalise').vitesse <= 100, true);
  assert.equal(G.dureeSlicer(3723.4), '1h 2m 3s');
  assert.equal(G.dureeSlicer(9), '0m 9s');
  assert.equal(G.fichier({ stylos: [{ nom: 'x', couleur: '000000', profil: 'bille', traits: [] }] }), null);
});

essai('Fichier : M73 tous les 5 % de la longueur, X/Y dans la boîte, trajets en G0', () => {
  const traits = Array.from({ length: 40 }, (_, i) => ({ points: [[10, 10 + i * 4], [130, 10 + i * 4]], ferme: false }));
  const { texte, plan } = G.fichier({ stylos: [{ nom: 'Noir', couleur: '000000', profil: 'feutre_fin', traits }] });
  const pct = [...texte.matchAll(/^M73 P(\d+) R(\d+)$/gm)].map((m) => Number(m[1]));
  assert.equal(pct[0], 0);
  assert.equal(pct.at(-1), 100);
  assert.ok(pct.length >= 20, `${pct.length} M73`);
  pct.slice(1).forEach((p, i) => assert.ok(p >= pct[i] + 5 || p === 100, `${pct[i]} → ${p}`));
  const [, x0, y0, x1, y1] = /^M2020 V1 W148\.00 H210\.00 X([\d.]+) Y([\d.]+) I([\d.]+) J([\d.]+) P1$/m.exec(texte).map(Number);
  for (const [, x, y] of texte.matchAll(/^G[01] X([\d.]+) Y([\d.]+)/gm)) assert.ok(x >= x0 && x <= x1 && y >= y0 && y <= y1);
  assert.equal(texte.match(/^G0 /gm).length, 40);
  assert.ok(texte.endsWith('M2022\n'));
  proche(plan.longueur, 40 * 120, 1e-9);
});

essai('Fichier de référence : l’exemple du contrat (§1.6), octet pour octet', () => {
  const P = G.PROFILS;
  const { texte } = G.fichier({ orientation: 'portrait', genere_par: 'OneDrop PrintForge 0.1.14', stylos: [
    { nom: 'Noir', couleur: '000000', profil: 'feutre_fin', ...P.feutre_fin, traits: [{ points: [[40, 60], [100, 60], [100, 120], [40, 120], [40, 60]], ferme: true }] },
    { nom: 'Rouge', couleur: 'E53935', profil: 'bille', ...P.bille, traits: [{ points: [[100, 120], [40, 60]], ferme: false }] },
  ] });
  assert.equal(texte, fs.readFileSync(path.join(ici, 'stylo-exemple.gcode'), 'utf8'));
});

essai('Fichier de référence : l’exemple du contrat reconstruit à partir de deux objets SVG posés sur la feuille', () => {
  const svg = (d, stroke) => E('svg', { width: '60mm', height: '60mm', viewBox: '0 0 60 60' }, E('path', { d, stroke, fill: 'none' }));
  const formes = new Map([[1, G.formeSvg(G.lireSvg(svg('M0 60H60V0H0Z', '#000000')))], [2, G.formeSvg(G.lireSvg(svg('M60 0L0 60', '#E53935')))]]);
  const P = G.PROFILS, stylos = [{ id: 7, nom: 'Noir', couleur: '000000', profil: 'feutre_fin', ...P.feutre_fin }, { id: 8, nom: 'Rouge', couleur: 'E53935', profil: 'bille', ...P.bille }];
  const objets = [1, 2].map((id) => ({ id, type: 'svg', x: 70, y: 90, echelle: 1, angle: 0 }));
  const { resultat } = G.composer({ orientation: 'portrait', objets, attribution: { '000000': 7, E53935: 8 }, stylos, genere_par: 'OneDrop PrintForge 0.1.14' }, formes);
  assert.equal(resultat.texte, fs.readFileSync(path.join(ici, 'stylo-exemple.gcode'), 'utf8'));
});

essai('Firmware : publiée à partir de la .48, version d’essai permise avec avertissement, le reste refusé', () => {
  assert.equal(G.firmwareStylo('6.2.0+8000'), 'pas_od3d');
  assert.equal(G.firmwareStylo(''), 'pas_od3d');
  assert.equal(G.firmwareStylo('9.1.0+17830.OD3D.46'), 'ancien');
  assert.equal(G.firmwareStylo('9.1.0+17840.OD3D.47'), 'ancien');
  assert.equal(G.firmwareStylo('9.1.0+18000.OD3D.48'), null);
  assert.equal(G.firmwareStylo('9.2.0+19000.OD3D.52'), null);
  assert.equal(G.firmwareStylo('9.2.0+19000.OD3D.1'), 'ancien', 'numérotée : 48 au moins');
  // compilée hors tag (.github/workflows/od3d.yml) : « +<build>.OD3D », sans numéro
  assert.equal(G.firmwareStylo('9.1.0+17900.OD3D'), 'essai');
  assert.equal(G.firmwareStylo('9.2.0+19000.OD3D'), 'essai');
  // une ancienne version sans numéro n'est pas une version d'essai du mode stylo
  assert.equal(G.firmwareStylo('8.0.2-OD3D+11843'), 'ancien');
  assert.equal(G.firmwareStylo('8.0.3+12000.OD3D'), 'ancien');
});

essai('Nom d’un stylo : 23 octets au plus (tampon du firmware), sans couper un caractère', () => {
  const nom = (n) => /^M2021 S1 P1 N"(.*)" C/m.exec(G.fichier({ stylos: [{ nom: n, couleur: '000000', profil: 'bille', traits: [{ points: [[10, 10], [20, 10]] }] }] }).texte)[1];
  assert.equal(nom('Feutre vert foncé épais'), 'Feutre vert foncé épa'); // « i » ferait 24 octets
  assert.equal(new TextEncoder().encode(nom('éééééééééééééééé')).length, 22);
  assert.equal(nom('Noir'), 'Noir');
});

essai('Pression d’un stylo : M2021 … Q<grammes>, bornée à 20 → 200, absente si le stylo n’en a pas', () => {
  const ligne = (pression) => /^M2021 .*$/m.exec(G.fichier({ stylos: [{ nom: 'x', couleur: '000000', profil: 'bille', pression, traits: [{ points: [[10, 10], [20, 10]] }] }] }).texte)[0];
  assert.equal(ligne(80), 'M2021 S1 P1 N"x" C"000000" Q80');
  assert.equal(ligne(500), 'M2021 S1 P1 N"x" C"000000" Q200');
  assert.equal(ligne(3.4), 'M2021 S1 P1 N"x" C"000000" Q20');
  assert.equal(ligne(undefined), 'M2021 S1 P1 N"x" C"000000"');
});

essai('Couleur d’un stylo : C"RRGGBB", 6 chiffres hexadécimaux en majuscules, sans dièse', () => {
  const c = (couleur) => /^M2021 S1 P1 N"x" C"([^"]*)"$/m.exec(G.fichier({ stylos: [{ nom: 'x', couleur, profil: 'bille', traits: [{ points: [[10, 10], [20, 10]] }] }] }).texte)[1];
  assert.equal(c('#e53935'), 'E53935');
  assert.equal(c('e53935'), 'E53935');
  assert.equal(c('#abc'), 'AABBCC');
});

console.log(`\n${resultats.length} essais réussis.`);
