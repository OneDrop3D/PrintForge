// Calcul du tracé au stylo (ui/stylo-geo.js et ui/stylo-police.js), sans navigateur. Lancer : node tests/stylo.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ici = path.dirname(fileURLToPath(import.meta.url)), ui = path.join(ici, '..', 'ui');
for (const f of ['stylo-police.js', 'stylo-geo.js', 'stylo-temps.js']) vm.runInThisContext(fs.readFileSync(path.join(ui, f), 'utf8'), { filename: f });
vm.runInThisContext(fs.readFileSync(path.join(ui, 'stylo-vignette.js'), 'utf8'), { filename: 'stylo-vignette.js' }); // les vignettes du fichier, comme dans la page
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
  // un anneau barré : l'anneau d'un seul geste, la barre d'un seul geste à travers ses deux croisements
  const barre = G.formePhoto(image(600, 600, (x, y) => Math.abs(Math.hypot(x - 300, y - 300) - 200) < 2 || (Math.abs(x - y) < 2.5 && x > 100 && x < 500)), { mode: 'trait', seuil: 128 });
  assert.equal(barre.traits.length, 2);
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
  // les lignes sont enchaînées à travers leurs croisements : peu de traits, une pose chacun au plus (0.1.15 : 25 traits, 16 poses)
  assert.ok(apres.traits.length <= 18 && poses <= apres.traits.length, `${poses} poses pour ${apres.traits.length} traits`);
  // les longues courbes : sans marches d'escalier, le stylo tourne toujours du même côté sur le toit
  const toit = apres.traits.reduce((a, t) => (longueur(t.points) > longueur(a.points) ? t : a));
  const virages = toit.points.slice(2).map((p, i) => { const [a, b] = [toit.points[i], toit.points[i + 1]]; return Math.sign((b[0] - a[0]) * (p[1] - b[1]) - (b[1] - a[1]) * (p[0] - b[0])); }).filter(Boolean);
  const sens = Math.sign(virages.reduce((a, v) => a + v, 0)), memes = virages.filter((v) => v === sens).length / virages.length;
  assert.ok(memes > 0.9, `${Math.round(memes * 100)} % des virages du même côté`);
  console.log(`    voiture : ${milieu.toFixed(0)} mm de traits ; contours ${avant.traits.length} traits, ${total(avant).toFixed(0)} mm ; trait ${apres.traits.length} traits, ${total(apres).toFixed(0)} mm, ${poses} poses`);
});

// Le dessin piège du plan (§11.3) : traits de 10 px, croisement en X, en T, deux lignes qui se rejoignent en pointe,
// une zone pleine, un angle vif, un bord en escalier
function piege() {
  const w = 760, h = 480, gris = new Uint8Array(w * h).fill(250), r = 5;
  const disque = (x, y, rr = r) => { for (let yy = Math.floor(y - rr); yy <= y + rr; yy++) for (let xx = Math.floor(x - rr); xx <= x + rr; xx++) if (xx >= 0 && yy >= 0 && xx < w && yy < h && Math.hypot(xx + 0.5 - x, yy + 0.5 - y) <= rr) gris[yy * w + xx] = 10; };
  const ligne = (a, b) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2); for (let k = 0; k <= n; k++) disque(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n); };
  ligne([50, 100], [550, 100]);                       // H
  ligne([150, 30], [350, 170]);                       // D : un X avec H
  ligne([450, 100], [450, 200]);                      // V : un T sous H
  ligne([50, 250], [250, 300]); ligne([50, 350], [250, 300]); ligne([250, 300], [350, 300]); // la pointe
  disque(450, 320, 45);                               // la zone pleine
  ligne([560, 220], [560, 380]); ligne([560, 380], [720, 380]); // l'angle vif
  // le bord en escalier : un trait sans adoucissement, marche après marche
  for (let x = 100; x <= 650; x++) { const y = Math.round(430 + (x - 100) * 30 / 550); for (let yy = y - 5; yy < y + 5; yy++) gris[yy * w + x] = 10; }
  return { w, h, gris };
}
// le tremblement : la somme des changements de direction (degrés) par unité de longueur, angles vifs (> 50°) à part
function tremblement(traits) {
  let tourne = 0, lg = 0;
  for (const t of traits) {
    lg += longueur(t.points);
    for (let i = 1; i < t.points.length - 1; i++) {
      const [a, b, c] = [t.points[i - 1], t.points[i], t.points[i + 1]];
      let d = Math.abs(Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0])) * 180 / Math.PI;
      if (d > 180) d = 360 - d;
      if (d <= 50) tourne += d;
    }
  }
  return tourne / lg;
}

essai('Trait (§11) : d’un geste à travers les croisements, sans barbe ni boucle, zone pleine par son tour, angle vif gardé, escalier lissé', () => {
  const img = piege(), e = G.epaisseurTraits(img, 128);
  proche(e, 10, 1.5);
  const t0 = performance.now(), traits = G.traitsAuMilieu(img, 128, 0.1), ms = performance.now() - t0;
  const proche2 = (p, q, tol) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= tol;
  const trouve = (a, b, tol = 8) => traits.find((t) => [t.points[0], t.points.at(-1)].some((p) => proche2(p, a, tol)) && [t.points[0], t.points.at(-1)].some((p) => proche2(p, b, tol)));
  // H passe tout droit au X et au T ; D traverse H d'un seul trait ; V finit sur H
  assert.ok(trouve([50, 100], [550, 100]), 'H d’un seul trait');
  assert.ok(trouve([150, 30], [350, 170]), 'D d’un seul trait, à travers H');
  assert.ok(trouve([450, 100], [450, 200]), 'V du T jusqu’à H');
  // la zone pleine : son tour (rayon 45), rien de griffonné dedans
  const tour = traits.find((t) => t.ferme && t.points.every((p) => Math.abs(Math.hypot(p[0] - 450, p[1] - 320) - 45) < 3));
  assert.ok(tour, 'le tour de la zone pleine');
  assert.ok(!traits.some((t) => t !== tour && t.points.some((p) => Math.hypot(p[0] - 450, p[1] - 320) < 35)), 'rien dedans');
  // l'angle vif reste vif
  const coin = traits.find((t) => t.points.some((p) => proche2(p, [560, 380], 4)));
  assert.ok(coin, 'l’angle vif tenu');
  // le bord en escalier : une ligne lisse (moins de 0,5° par pixel), à moins de 1,5 px de la droite
  const escalier = trouve([100, 430], [650, 460], 10);
  assert.ok(escalier, 'la ligne en escalier d’un seul trait');
  for (const p of escalier.points) assert.ok(Math.abs(p[1] - (430 + (p[0] - 100) * 30 / 550)) < 1.5, `${p}`);
  assert.ok(tremblement([escalier]) < 0.05, `tremblement ${tremblement([escalier]).toFixed(3)} ° par pixel`);
  // ni barbe ni boucle : aucun trait plus court que e, aucune boucle plus courte que 4 e
  assert.ok(traits.every((t) => longueur(t.points) >= e), traits.map((t) => longueur(t.points).toFixed(0)).join(' '));
  assert.ok(!traits.some((t) => t.ferme && longueur(t.points) < 4 * e));
  assert.ok(traits.length <= 8, `${traits.length} traits`);
  assert.ok(ms < 2000, `${ms} ms`);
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
  assert.match(resultat.texte, /^M2021 S1 P2 N"Noir" C"000000" X[\d.]+ Y[\d.]+$/m); // stylo inconnu (42) : le premier
  assert.match(resultat.texte, /^M2021 S2 P2 N"Rouge" C"E53935" X74\.00 Y40\.00$/m);
  // la ligne rouge tournée de 90° : verticale, X = 74, de Y 40 à 80
  assert.match(resultat.texte, /^G0 X74\.00 Y40\.00 F9000\nG1 Z99\.75 F1200\nG1 X74\.00 Y80\.00 F2400$/m);
  // un objet caché n'est pas tracé ; un objet qui sort : rogné
  assert.equal(G.composer({ orientation: 'portrait', objets: [{ ...objets[1], cache: true }], stylos: STYLOS }, formes).resultat, null);
  assert.equal(G.composer({ orientation: 'portrait', objets: [{ ...objets[1], x: 5 }], attribution: { E53935: 2 }, stylos: STYLOS }, formes).coupe, true);
  const lourd = { traits: [{ points: Array.from({ length: G.LIMITES.points + 1 }, (_, i) => [i % 100, Math.floor(i / 100) % 100]) }], l: 100, h: 100 };
  assert.equal(G.composer({ orientation: 'portrait', objets: [{ id: 9, type: 'texte', x: 74, y: 90, echelle: 0.5, angle: 0 }], stylos: STYLOS }, new Map([[9, lourd]])).trop, true);
});

essai('Projet : relu, vérifié, et le même G-code une fois rouvert ; version 1 en un plateau, version 2 à plusieurs plateaux', () => {
  const objet = { id: 3, type: 'texte', texte: 'Bonjour', hauteur: 12, interligne: 1.6, alignement: 'gauche', x: 120, y: 70, echelle: 1, angle: 30, stylo: 2 };
  const v1 = { format: 'pfstylo', version: 1, orientation: 'paysage', stylos: STYLOS, attribution: {}, objets: [objet], contenus: {} };
  const gcode = (q) => G.composer({ ...q, genere_par: 'essai' }, new Map(q.objets.map((o) => [o.id, G.formeTexte(o.texte, o)]))).resultat.texte;
  // un projet de la 0.1.16 (version 1) : un seul plateau, le même G-code
  const relu = G.lireProjet(JSON.stringify(v1));
  assert.equal(relu.version, G.PROJET_VERSION);
  assert.equal(relu.plateaux.length, 1);
  assert.equal(gcode(relu.plateaux[0]), gcode(v1));
  assert.match(gcode(relu.plateaux[0]), /^; orientation = paysage$/m);
  // version 2 : deux plateaux, chacun ses stylos et son sens ; le plateau choisi
  const v2 = { format: 'pfstylo', version: 2, nom: 'Cartes', plateau: 8, contenus: {}, plateaux: [
    { id: 7, nom: 'Recto', orientation: 'paysage', stylos: STYLOS, attribution: {}, objets: [objet] },
    { id: 8, nom: 'Verso', orientation: 'portrait', stylos: [STYLOS[0]], attribution: {}, objets: [{ ...objet, id: 4, texte: 'Merci' }] }] };
  const deux = G.lireProjet(JSON.stringify(v2));
  assert.deepEqual([deux.nom, deux.plateau, deux.plateaux.map((q) => q.nom)], ['Cartes', 8, ['Recto', 'Verso']]);
  assert.equal(gcode(deux.plateaux[0]), gcode(v1));
  for (const [faux, raison] of [['{', 'format'], [JSON.stringify({ ...v1, format: 'autre' }), 'format'], [JSON.stringify({ ...v1, version: 99 }), 'version'],
    [JSON.stringify({ ...v1, objets: [{ ...objet, x: 'a' }] }), 'contenu'], [JSON.stringify({ ...v1, stylos: [] }), 'contenu'],
    [JSON.stringify({ ...v1, objets: [{ id: 4, type: 'photo', x: 0, y: 0, echelle: 1, angle: 0, contenu: 'absent' }] }), 'contenu'],
    [JSON.stringify({ ...v2, plateaux: [] }), 'contenu'],
    [JSON.stringify({ ...v2, plateaux: [v2.plateaux[0], { ...v2.plateaux[1], objets: [objet] }] }), 'contenu'], // le même objet sur deux plateaux
    [JSON.stringify({ ...v2, plateaux: Array.from({ length: G.PLATEAUX_MAX + 1 }, (_, i) => ({ ...v2.plateaux[1], id: i, objets: [] })) }), 'contenu']])
    assert.throws(() => G.lireProjet(faux), new RegExp(raison));
  // un plateau choisi qui n'existe pas : le premier
  assert.equal(G.lireProjet(JSON.stringify({ ...v2, plateau: 99 })).plateau, 7);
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

essai('Profils : bornés, Z et vitesses dans les limites de la machine (350 mm/s en X et Y, 20 mm/s en Z)', () => {
  assert.deepEqual(G.reglages({ profil: 'personnalise', vitesse: 500, levee: 0, appui: 2, attente: -3 }), { profil: 'personnalise', vitesse: 350, levee: 1, appui: 0.5, attente: 0, largeur: 0.5, trajet: 150, z: 20, acceleration: 1500 });
  // les valeurs du stylo d'abord (réglages, §10), bornées ; celles qui lui manquent viennent de son type
  assert.deepEqual(G.reglages({ profil: 'marqueur', vitesse: 1, levee: 9 }), { profil: 'marqueur', ...G.PROFILS.marqueur, vitesse: 5, levee: 9, trajet: 150, z: 20, acceleration: 1500 });
  assert.equal(G.reglages({ profil: 'crayon' }).vitesse, G.PROFILS.crayon.vitesse);
  const r = G.fichier({ stylos: [{ nom: 'A"b;c', couleur: '#123456', profil: 'personnalise', vitesse: 999, levee: 99, appui: -9, attente: 9999,
    traits: [{ points: [[10, 10], [20, 20]], ferme: false }, { points: [[30, 30], [40, 30]], ferme: false }] }] });
  assert.match(r.texte, /^M2021 S1 P1 N"Abc" C"123456" X10\.00 Y10\.00$/m);
  assert.match(r.texte, /^; stylo_1 = Abc ; 123456 ; personnalise ; vitesse 350 ; levee 10\.00 ; appui -0\.20$/m);
  assert.match(r.texte, /^G4 P500$/m);
  for (const l of r.texte.split('\n')) {
    const z = /^G[01] .*Z([\d.]+)/.exec(l), f = /^G[01] .*F(\d+)/.exec(l);
    if (z) assert.ok(z[1] >= 99.4 && z[1] <= 114, l);
    if (f && /Z/.test(l)) assert.equal(f[1], '1200', l);
    else if (f) assert.ok(Number(f[1]) <= 21000, l);
  }
  // vitesses du stylo : stylo levé et pose à lui, les limites de la machine restent le plafond (350 et 20 mm/s)
  const v = (s) => G.fichier({ stylos: [{ nom: 'x', couleur: '000000', profil: 'bille', traits: [{ points: [[10, 10], [20, 10]] }], ...s }] }).texte;
  assert.match(v({ trajet: 80, z: 8 }), /^G0 X10\.00 Y10\.00 F4800\nG1 Z99\.75 F480$/m);
  assert.match(v({ trajet: 999, z: 99 }), /^G0 X10\.00 Y10\.00 F21000\nG1 Z99\.75 F1200$/m);
  // les allures : « soigné » plus lent partout, « rapide » plus vite en tracé, jamais au-delà des bornes
  assert.deepEqual(G.allure('soigne', 'feutre_fin'), { vitesse: 30, trajet: 80, z: 8 });
  assert.deepEqual(G.allure('normal', 'feutre_fin'), { vitesse: 50, trajet: 150, z: 20 });
  assert.deepEqual(G.allure('rapide', 'marqueur'), { vitesse: 90, trajet: 150, z: 20 });
  assert.equal(G.allure('rapide', { vitesse: 300 }).vitesse, 350, 'jamais au-delà de la limite');
  assert.equal(G.dureeSlicer(3723.4), '1h 2m 3s');
  assert.equal(G.dureeSlicer(9), '0m 9s');
  assert.equal(G.fichier({ stylos: [{ nom: 'x', couleur: '000000', profil: 'bille', traits: [] }] }), null);
});

essai('Fichier : M73 tous les 5 % de la longueur, X/Y dans la boîte, trajets en G0', () => {
  const traits = Array.from({ length: 40 }, (_, i) => ({ points: [[10, 10 + i * 4], [130, 10 + i * 4]], ferme: false }));
  const { texte, plan } = G.fichier({ stylos: [{ nom: 'Noir', couleur: '000000', profil: 'feutre_fin', traits }] });
  // un M73 de plus juste après chaque M2021 : même P que celui d'avant, R sans le calage fait ; mis à part pour les 5 %
  // (le M204 du stylo entre les deux, juste après le M2021 : contrat §1.4)
  assert.ok([...texte.matchAll(/^M73 P(\d+) R(\d+)\nM2021 .*\nM204 .*\nM73 P(\d+) R(\d+)$/gm)].every((m) => m[1] === m[3] && Number(m[4]) <= Number(m[2])));
  assert.equal(texte.match(/^M2021 .*\nM204 .*\nM73 /gm).length, texte.match(/^M2021 /gm).length);
  const pct = [...texte.replace(/^(M2021 .*\nM204 .*\n)M73 .*\n/gm, '$1').matchAll(/^M73 P(\d+) R(\d+)$/gm)].map((m) => Number(m[1]));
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

// Les lignes « ; reglage_… » (§10.5), puis les blocs de vignettes (contrat §1.3) : des commentaires en plus, juste avant M862.3 ;
// sans eux, le fichier d'avant
const REGLAGE = /^; reglage_[a-z0-9_]+ = .+$/, VIGNETTE = /^; (thumbnail(_QOI)? (begin \d+x\d+ \d+|end)|[A-Za-z0-9+/=]{1,78})$/;
function sansReglages(texte) {
  const l = texte.split('\n'), i = l.findIndex((x) => REGLAGE.test(x)), j = l.indexOf('M862.3 P "COREONE"');
  let k = i;
  while (REGLAGE.test(l[k])) k++;
  assert.ok(i > 0 && /^; estimated printing time/.test(l[i - 1]) && k > i, 'les réglages juste après les lignes du contrat');
  assert.ok(l.slice(k, j).every((x) => VIGNETTE.test(x)) && (k === j || (/^; thumbnail_QOI begin 313x173 \d+$/.test(l[k]) && l[j - 1] === '; thumbnail end')),
    'puis les vignettes, juste avant M862.3');
  assert.ok(!l.slice(j).some((x) => x.startsWith(';')), 'aucun commentaire après l’en-tête');
  return [...l.slice(0, i), ...l.slice(j)].join('\n');
}
const reglage = (texte, nom) => (new RegExp(`^; reglage_${nom} = (.*)$`, 'm').exec(texte) || [])[1];

essai('Fichier de référence : l’exemple du contrat (§1.6), octet pour octet (les lignes « ; reglage_ » et les vignettes mises à part)', () => {
  const P = G.PROFILS;
  const { texte } = G.fichier({ orientation: 'portrait', genere_par: 'OneDrop PrintForge 0.1.14', stylos: [
    { nom: 'Noir', couleur: '000000', profil: 'feutre_fin', ...P.feutre_fin, traits: [{ points: [[40, 60], [100, 60], [100, 120], [40, 120], [40, 60]], ferme: true }] },
    { nom: 'Rouge', couleur: 'E53935', profil: 'bille', ...P.bille, traits: [{ points: [[100, 120], [40, 60]], ferme: false }] },
  ] });
  assert.equal(sansReglages(texte), fs.readFileSync(path.join(ici, 'stylo-exemple.gcode'), 'utf8'));
  assert.match(texte, /^; thumbnail_QOI begin 313x173 \d+$/m, 'avec ses vignettes');
  // les valeurs d'origine, écrites en clair
  assert.deepEqual(texte.split('\n').filter((l) => REGLAGE.test(l)).slice(0, 9), ['; reglage_profil_trace = normal', '; reglage_allure = normal', '; reglage_raccord = oui',
    '; reglage_distance_raccord_pointes = 1.00', '; reglage_trait_minimal_pointes = 1.00', '; reglage_precision_mm = 0.05', '; reglage_ordre = plus_court_chemin',
    '; reglage_marge_bords_mm = 6.00', '; reglage_marge_haut_mm = 40.00']);
  assert.equal(reglage(texte, 'stylo_2_profil'), 'bille');
  assert.equal(reglage(texte, 'stylo_2_largeur_pointe_mm'), '0.40');
  assert.equal(reglage(texte, 'stylo_1_pression_g'), 'celle_de_l_ecran');
});

essai('Fichier de référence : l’exemple du contrat reconstruit à partir de deux objets SVG posés sur la feuille', () => {
  const svg = (d, stroke) => E('svg', { width: '60mm', height: '60mm', viewBox: '0 0 60 60' }, E('path', { d, stroke, fill: 'none' }));
  const formes = new Map([[1, G.formeSvg(G.lireSvg(svg('M0 60H60V0H0Z', '#000000')))], [2, G.formeSvg(G.lireSvg(svg('M60 0L0 60', '#E53935')))]]);
  const P = G.PROFILS, stylos = [{ id: 7, nom: 'Noir', couleur: '000000', profil: 'feutre_fin', ...P.feutre_fin }, { id: 8, nom: 'Rouge', couleur: 'E53935', profil: 'bille', ...P.bille }];
  const objets = [1, 2].map((id) => ({ id, type: 'svg', x: 70, y: 90, echelle: 1, angle: 0 }));
  const { resultat } = G.composer({ orientation: 'portrait', objets, attribution: { '000000': 7, E53935: 8 }, stylos, genere_par: 'OneDrop PrintForge 0.1.14' }, formes);
  assert.equal(sansReglages(resultat.texte), fs.readFileSync(path.join(ici, 'stylo-exemple.gcode'), 'utf8'));
  // les réglages d'origine donnés en entier (comme la page les envoie) : mêmes lignes de code
  const tout = G.composer({ orientation: 'portrait', objets, attribution: { '000000': 7, E53935: 8 }, stylos, genere_par: 'OneDrop PrintForge 0.1.14',
    reglages: G.profilTrace('normal'), marges: G.MARGES }, formes);
  assert.equal(tout.resultat.texte, resultat.texte);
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

essai('Firmware sans plafond de 150 mm/s (C9) : à partir de FIRMWARE_RAPIDE ; plus ancien : non ; version d’essai sans numéro : on ne sait pas', () => {
  assert.equal(G.FIRMWARE_RAPIDE, 'od3d-9.1.0.52');
  assert.deepEqual(['9.1.0+18000.OD3D.48', '9.1.0+18100.OD3D.51', '9.1.0+18200.OD3D.52', '9.1.0+18300.OD3D.60', '9.2.0+19000.OD3D.53'].map(G.firmwareRapide), [false, false, true, true, true]);
  assert.deepEqual(['9.1.0+17900.OD3D', '9.2.0+19000.OD3D', '', 'OD3D', '6.2.0+8000', '8.0.2-OD3D+11843'].map(G.firmwareRapide), [null, null, false, null, false, false]);
});

essai('Nom d’un stylo : 23 octets au plus (tampon du firmware), sans couper un caractère', () => {
  const nom = (n) => /^M2021 S1 P1 N"(.*)" C/m.exec(G.fichier({ stylos: [{ nom: n, couleur: '000000', profil: 'bille', traits: [{ points: [[10, 10], [20, 10]] }] }] }).texte)[1];
  assert.equal(nom('Feutre vert foncé épais'), 'Feutre vert foncé épa'); // « i » ferait 24 octets
  assert.equal(new TextEncoder().encode(nom('éééééééééééééééé')).length, 22);
  assert.equal(nom('Noir'), 'Noir');
});

essai('Pression d’un stylo : M2021 … Q<grammes>, bornée à 10 → 200, absente si le stylo n’en a pas', () => {
  const ligne = (pression) => /^M2021 .*$/m.exec(G.fichier({ stylos: [{ nom: 'x', couleur: '000000', profil: 'bille', pression, traits: [{ points: [[10, 10], [20, 10]] }] }] }).texte)[0];
  assert.equal(ligne(80), 'M2021 S1 P1 N"x" C"000000" Q80 X10.00 Y10.00');
  assert.equal(ligne(500), 'M2021 S1 P1 N"x" C"000000" Q200 X10.00 Y10.00');
  assert.equal(ligne(3.4), 'M2021 S1 P1 N"x" C"000000" Q10 X10.00 Y10.00');
  assert.equal(ligne(15), 'M2021 S1 P1 N"x" C"000000" Q15 X10.00 Y10.00');
  assert.equal(ligne(undefined), 'M2021 S1 P1 N"x" C"000000" X10.00 Y10.00');
  // chaque type de stylo a sa pression d'origine : 80 g, et 20 g pour une pointe fine (porte-mine, feutre très fin)
  assert.deepEqual(G.PRESSIONS, { bille: 80, feutre_fin: 80, feutre_large: 80, marqueur: 80, crayon: 80, pointe_fine: 20, personnalise: 80 });
  assert.ok(G.PROFILS.pointe_fine.vitesse < G.PROFILS.feutre_fin.vitesse && G.PROFILS.pointe_fine.appui < G.PROFILS.feutre_fin.appui, 'pointe fine : vitesse et appui doux');
});

essai('Point de calage : M2021 … X Y, le premier point du premier trait de chaque stylo, sur la feuille (paysage tourné), dans la boîte', () => {
  // en paysage (210 × 148) : un trait noir de (60 ; 30) à (100 ; 30), un rouge de (150 ; 50) à (150 ; 90), un carré bleu
  // de 10 mm autour de (120 ; 100) ; sur la feuille, (u ; v) → (v ; 210 − u), et chaque stylo part du bout le plus près
  // du coin de la boîte (30 ; 60) : le noir de (100 ; 30) → (30 ; 110), le rouge de (150 ; 50) → (50 ; 60), le bleu de
  // son coin (125 ; 95) → (95 ; 85)
  const stylos = [...STYLOS, { id: 3, nom: 'Bleu', couleur: '1E88E5', profil: 'feutre_fin' }];
  const formes = new Map([[1, { traits: [{ points: [[-20, 0], [20, 0]], ferme: false }], l: 40, h: 0 }], [2, { traits: [{ points: [[0, -20], [0, 20]], ferme: false }], l: 0, h: 40 }],
    [3, { traits: [{ points: [[-5, -5], [5, -5], [5, 5], [-5, 5], [-5, -5]], ferme: true }], l: 10, h: 10 }]]);
  const objets = [[1, 80, 30], [2, 150, 70], [3, 120, 100]].map(([id, x, y]) => ({ id, type: 'svg', x, y, echelle: 1, angle: 0, stylo: id }));
  const { texte } = G.composer({ orientation: 'paysage', objets, stylos, genere_par: 'essai', vignettes: false }, formes).resultat;
  assert.match(texte, /^M2020 V1 W148\.00 H210\.00 X30\.00 Y60\.00 I105\.00 J150\.00 P3$/m);
  assert.deepEqual(texte.match(/^M2021 .*$/gm), ['M2021 S1 P3 N"Noir" C"000000" X30.00 Y110.00', 'M2021 S2 P3 N"Rouge" C"E53935" X50.00 Y60.00',
    'M2021 S3 P3 N"Bleu" C"1E88E5" X95.00 Y85.00']);
  // des points arrondis sur le bord de la boîte (X10.00 Y44.44), une pression (Q avant X Y, contrat §1.4)
  const seul = (s) => G.fichier({ vignettes: false, stylos: s }).texte;
  const bords = seul([{ nom: 'A', couleur: '000000', profil: 'bille', pression: 30, traits: [{ points: [[9.996, 50.005], [30, 120]] }] },
    { nom: 'B', couleur: 'E53935', profil: 'bille', traits: [{ points: [[33.333, 44.444], [33.333, 100]] }] }]);
  assert.deepEqual(bords.match(/^M2021 .*$/gm), ['M2021 S1 P2 N"A" C"000000" Q30 X10.00 Y50.01', 'M2021 S2 P2 N"B" C"E53935" X33.33 Y44.44']);
  // chaque fois, le même point que le premier G0 qui suit le M2021, et dans la boîte déclarée (sinon : calage dans la poche)
  for (const t of [texte, bords]) {
    const [, x0, y0, x1, y1] = /^M2020 V1 W148\.00 H210\.00 X([\d.]+) Y([\d.]+) I([\d.]+) J([\d.]+) P\d$/m.exec(t).map(Number);
    const paires = [...t.matchAll(/^M2021 .* X([\d.]+) Y([\d.]+)\nM204 .*\nM73 .*\nG0 X([\d.]+) Y([\d.]+) /gm)];
    assert.equal(paires.length, t.match(/^M2021 /gm).length);
    for (const [, x, y, gx, gy] of paires) assert.ok(x === gx && y === gy && x >= x0 && x <= x1 && y >= y0 && y <= y1, `${x} ${y} / G0 ${gx} ${gy}`);
  }
  // un stylo dont tous les traits sont trop courts : son M2021 reste, sans X Y (le firmware cale dans la poche)
  assert.deepEqual(seul([{ nom: 'A', couleur: '000000', profil: 'feutre_fin', traits: [{ points: [[10, 10], [10.1, 10]] }] },
    { nom: 'B', couleur: 'E53935', profil: 'bille', traits: [{ points: [[20, 20], [60, 20]] }] }]).match(/^M2021 .*$/gm), ['M2021 S1 P2 N"A" C"000000"', 'M2021 S2 P2 N"B" C"E53935" X20.00 Y20.00']);
});

essai('Feuille de test (P10) : un trait porte son appui, sa vitesse ou son accélération, bornés comme ceux du stylo ; jamais raccordé à un trait d’une autre valeur ; ronds de la bille ralentis sous la sienne', () => {
  const fichier = (traits, profil = 'feutre_fin') => G.fichier({ vignettes: false, stylos: [{ nom: 'x', couleur: '000000', profil, traits }] }).texte;
  // pour chaque trait (par son Y) : le Z où il se pose, les vitesses de son tracé (feutre fin : appui 0,1 → Z 99,90 ; 50 mm/s → F3000)
  const poses = (g) => {
    const r = {};
    let y = null, f = 0;
    for (const l of g.split('\n')) {
      let m;
      if ((m = /^G0 X\S+ Y(\S+) F(\d+)$/.exec(l))) [y, f] = [m[1], Number(m[2])];
      else if ((m = /^G1 Z(\S+) F(\d+)$/.exec(l))) { f = Number(m[2]); if (Number(m[1]) < 101) r[y] = { z: m[1], f: [] }; }
      else if ((m = /^G1 X\S+ Y\S+(?: F(\d+))?$/.exec(l))) { if (m[1]) f = Number(m[1]); if (!r[y].f.includes(f)) r[y].f.push(f); }
    }
    return r;
  };
  const traits = [[10, { appui: 0.2 }], [20, { vitesse: 20 }], [30, {}], [40, { appui: 9 }], [50, { vitesse: 900 }], [60, { appui: -1, vitesse: 1 }]]
    .map(([y, plus]) => ({ points: [[10, y], [40, y]], ...plus }));
  assert.deepEqual(poses(fichier(traits)), { '10.00': { z: '99.80', f: [3000] }, '20.00': { z: '99.90', f: [1200] }, '30.00': { z: '99.90', f: [3000] },
    '40.00': { z: '99.50', f: [3000] }, '50.00': { z: '99.90', f: [21000] }, '60.00': { z: '100.20', f: [300] } });
  // deux traits bout à bout : raccordés (une seule pose) s'ils ont la même valeur, jamais sinon
  const bout = (a, b) => (fichier([{ points: [[10, 10], [40, 10]], ...a }, { points: [[40, 10], [70, 10]], ...b }]).match(/^G0 /gm) || []).length;
  assert.deepEqual([bout({}, {}), bout({ appui: 0.2 }, { appui: 0.2 }), bout({ appui: 0.2 }, { appui: 0.25 }), bout({ vitesse: 30 }, {}), bout({}, { appui: 0.1 })], [1, 1, 2, 2, 2]);
  // une accélération (3.4) : son M204 juste après la pose du trait, avant son tracé ; celle du stylo rendue juste après son
  // dernier segment, avant la levée et le trajet (S1) ;
  // bornée comme celle du stylo (500 → 10 000) ; jamais raccordé à un trait d'une autre accélération
  const acc = fichier([{ points: [[10, 10], [40, 10]], acceleration: 4000 }, { points: [[10, 20], [40, 20]] }, { points: [[10, 30], [40, 30]], acceleration: 99999 },
    { points: [[10, 40], [40, 40]], acceleration: 1 }]);
  assert.deepEqual(acc.match(/^M204 .*$/gm), ['M204 P1500 T1500', 'M204 P4000 T4000', 'M204 P1500 T1500', 'M204 P10000 T10000', 'M204 P1500 T1500', 'M204 P500 T500', 'M204 P1500 T1500']);
  assert.match(acc, /^G1 Z99\.90 F1200\nM204 P4000 T4000\nG1 X40\.00 Y10\.00 F3000\nM204 P1500 T1500\nG1 Z102\.00 F1200$/m);
  assert.deepEqual([bout({ acceleration: 4000 }, { acceleration: 4000 }), bout({ acceleration: 4000 }, {})], [1, 2]);
  // une levée ou une attente : jamais raccordé, même au trait suivant du même essai (C3)
  assert.deepEqual([bout({ levee: 3 }, { levee: 3 }), bout({ attente: 50 }, { attente: 50 })], [2, 2]);
  // marqueur (pointe 2 mm), marges des bords de 40 mm : 4 petits traits par essai de levée, chacun levé à la sienne
  const zone = G.zoneDe({ bords: 40 }), levee = G.feuilleTest('levee', 2, { zone }), lev = G.fichier({ vignettes: false, marges: { bords: 40 },
    stylos: [{ nom: 'x', couleur: '000000', profil: 'marqueur', ...G.PROFILS.marqueur, levee: 2, traits: levee.traits }] }).texte;
  assert.equal([...lev.matchAll(/^G1 Z(\S+) F1200$/gm)].filter((m) => levee.valeurs.map((v) => (100 + v).toFixed(2)).includes(m[1]) && Number(m[1]) !== 102).length,
    4 * 5, 'les essais à une autre levée que celle du stylo : 4 levées chacun');
  // la bille ralentit dans les ronds (300 mm/s² : 30 mm/s sur un rond de 4 mm de rayon) et coupe ceux de plus d'un tour : la
  // vitesse d'un essai reste le plafond, et chaque morceau garde son appui
  const rond = (n, plus) => [{ points: Array.from({ length: 24 * n + 1 }, (_, k) => [74 + 10 * Math.cos(k * Math.PI / 12), 100 + 10 * Math.sin(k * Math.PI / 12)]), ...plus }];
  const deuxTours = fichier(rond(2, { appui: 0.4, vitesse: 20 }), 'bille'), zs = [...deuxTours.matchAll(/^G1 Z(\S+)/gm)].map((m) => Number(m[1])).filter((z) => z < 101);
  assert.ok(zs.length >= 2 && zs.every((z) => z === 99.6), `chaque morceau à son appui : ${zs}`);
  assert.deepEqual([...new Set([...deuxTours.matchAll(/^G1 X\S+ Y\S+ F(\d+)$/gm)].map((m) => m[1]))], [], 'tout à 20 mm/s (F1200, celle de la pose)');
  const viteDansLeRond = poses(fichier([...rond(1, { vitesse: 80 }), { points: [[10, 20], [60, 20]], vitesse: 80 }], 'bille'));
  assert.deepEqual(viteDansLeRond['20.00'].f, [4800], 'un trait droit à la vitesse de l’essai');
  assert.ok(Object.entries(viteDansLeRond).filter(([y]) => y !== '20.00').every(([, p]) => Math.max(...p.f) < 4800), 'le rond ralenti, comme ceux du stylo');
});

/* ---------- Réglages (§10) : chacun change le fichier comme prévu, bornes comprises ---------- */
{
  const deux = [{ points: [[20, 20], [60, 20]] }, { points: [[60.3, 20], [100, 20]] }]; // deux traits presque bout à bout
  const f = (rf = {}, s = {}, traits = deux, mf) => G.fichier({ stylos: [{ nom: 'x', couleur: '000000', profil: 'feutre_fin', ...G.PROFILS.feutre_fin, traits, ...s }], reglages: rf, marges: mf }).texte;
  const n = (t, re) => (t.match(re) || []).length;
  const borne = (k, v) => G.reglagesTrace({ [k]: v })[k];

  essai('Réglage allure : Soigné, Normal, Rapide donnent stylo levé et pose ; inconnue → Normal', () => {
    assert.deepEqual([G.profilTrace('soigne').trajet, G.profilTrace('soigne').z], [80, 8]);
    assert.equal(G.reglagesTrace({ allure: 'soigne' }).trajet, 80);
    assert.equal(G.reglagesTrace({ allure: 'n_importe' }).allure, 'normal');
    assert.equal(reglage(f({ allure: 'rapide' }), 'allure'), 'rapide');
    // la vitesse de tracé suit l'allure et le type de stylo, ou les valeurs d'un profil à lui
    assert.equal(G.allure('soigne', { vitesse: 40 }).vitesse, 24);
  });
  essai('Réglage vitesse stylo levé : G0 … F, 10 → 350 mm/s (350 : limite de l’imprimante), pour tous les stylos', () => {
    assert.match(f({ trajet: 80 }), /^G0 X20\.00 Y20\.00 F4800$/m);
    assert.match(f({ trajet: 80 }, { trajet: 120 }), /F4800$/m, 'le réglage du tracé passe avant celui du stylo');
    assert.match(f({ trajet: 300 }), /^G0 X20\.00 Y20\.00 F18000$/m, 'au-delà des 150 d’avant');
    assert.deepEqual([borne('trajet', 999), borne('trajet', 1)], [350, 10]);
    assert.equal(G.PLAFONDS.trajet, 'max');
    assert.equal(reglage(f({ trajet: 80 }), 'stylo_1_vitesse_stylo_leve_mm_s'), '80');
  });
  essai('Réglage vitesse de pose et de levée : G1 Z … F, 1 → 20 mm/s (20 : limite de l’imprimante)', () => {
    assert.match(f({ z: 8 }), /^G1 Z99\.90 F480$/m);
    assert.deepEqual([borne('z', 99), borne('z', 0.2)], [20, 1]);
    assert.equal(G.PLAFONDS.z, 'max');
  });
  essai('Réglage raccorder les traits proches : oui, un seul G0 ; non, deux', () => {
    assert.equal(n(f({ raccord: true }), /^G0 /gm), 1);
    assert.equal(n(f({ raccord: false }), /^G0 /gm), 2);
    assert.equal(reglage(f({ raccord: false }), 'raccord'), 'non');
  });
  essai('Réglage distance de raccord : en largeurs de pointe, 0 → 5', () => {
    // 0,3 mm d'écart ; pointe 0,5 mm : raccordés à 1 fois la pointe, pas à 0,5 fois (0,25 mm)
    assert.equal(n(f({ distanceRaccord: 1 }), /^G0 /gm), 1);
    assert.equal(n(f({ distanceRaccord: 0.5 }), /^G0 /gm), 2);
    // la pointe d'un marqueur (2 mm) raccorde de plus loin
    const loin = [{ points: [[20, 20], [60, 20]] }, { points: [[61.5, 20], [100, 20]] }];
    assert.equal(n(f({}, { profil: 'marqueur', ...G.PROFILS.marqueur }, loin), /^G0 /gm), 1);
    assert.deepEqual([borne('distanceRaccord', -1), borne('distanceRaccord', 9)], [0, 5]);
  });
  essai('Réglage ne pas tracer les traits plus courts que : en largeurs de pointe, 0 → 5', () => {
    const court = [{ points: [[20, 20], [21, 20]] }, { points: [[40, 40], [80, 40]] }]; // 1 mm et 40 mm
    assert.equal(n(f({}, {}, court), /^G0 /gm), 2, 'pointe 0,5 mm : le trait de 1 mm est tracé');
    assert.equal(n(f({ traitMinimal: 3 }, {}, court), /^G0 /gm), 1, '3 fois 0,5 mm : il ne l’est plus');
    assert.equal(n(f({ traitMinimal: 0 }, {}, [{ points: [[20, 20], [20.05, 20]] }]), /^G1 X/gm), 1, '0 : tout est tracé');
    assert.deepEqual([borne('traitMinimal', -1), borne('traitMinimal', 9)], [0, 5]);
  });
  essai('Réglage précision des courbes : 0,02 → 0,2 mm ; une image suit la précision sur la feuille', () => {
    const anneau = image(400, 400, (x, y) => Math.abs(Math.hypot(x - 200, y - 200) - 150) < 3);
    const pts = (p) => G.formePhoto(anneau, { mode: 'trait', seuil: 128, precision: p }).traits[0].points.length;
    assert.ok(pts(0.02) > 1.5 * pts(0.2), `${pts(0.02)} points à 0,02 mm, ${pts(0.2)} à 0,2 mm`);
    assert.deepEqual([borne('precision', 0.001), borne('precision', 3)], [0.02, 0.2]);
    assert.equal(reglage(f({ precision: 0.1 }), 'precision_mm'), '0.10');
  });
  essai('Réglage ordre du tracé : le plus court chemin, ou l’ordre du dessin', () => {
    const loin = [{ points: [[100, 100], [110, 100]] }, { points: [[20, 20], [30, 20]] }];
    const premier = (rf) => /^G0 X([\d.]+)/m.exec(f(rf, {}, loin))[1];
    assert.equal(premier({}), '20.00', 'le plus proche du coin de la boîte d’abord');
    assert.equal(premier({ ordre: 'dessin' }), '100.00');
    assert.equal(reglage(f({ ordre: 'dessin' }), 'ordre'), 'dessin');
  });
  essai('Réglages des images : lissage (0 → 100), retirer les barbes, hachures par défaut, dessin vectorisé (50 → 100 %)', () => {
    const img = piege();
    const t0 = G.traitsAuMilieu(img, 128, 0.1, { lissage: 0 }), t50 = G.traitsAuMilieu(img, 128, 0.1), t100 = G.traitsAuMilieu(img, 128, 0.1, { lissage: 100 });
    assert.ok(tremblement(t0) > tremblement(t50) && tremblement(t50) > tremblement(t100), `${tremblement(t0).toFixed(3)} > ${tremblement(t50).toFixed(3)} > ${tremblement(t100).toFixed(3)}`);
    // une barre à quatre petites bosses : une seule ligne, ou la ligne et ses quatre barbes
    const bosses = image(600, 200, (x, y) => (Math.abs(y - 100) < 5 && x > 50 && x < 550) || [150, 250, 350, 450].some((c) => Math.abs(x - c) < 4 && y > 85 && y < 100));
    assert.deepEqual([G.traitsAuMilieu(bosses, 128, 0.1).length, G.traitsAuMilieu(bosses, 128, 0.1, { barbes: false }).length], [1, 5]);
    assert.deepEqual([borne('lissage', -5), borne('lissage', 500), borne('hachuresEcart', 0), borne('hachuresAngle', 400), borne('vectorise', 10)], [0, 100, 0.3, 180, 50]);
    // dessin vectorisé : la part des points en formes pleines
    const traits = [{ plein: true, points: [[0, 0], [1, 0], [1, 1]] }, { points: [[0, 0], [1, 1]] }]; // 60 % en formes pleines
    assert.equal(G.vectorise(traits), false);
    assert.equal(G.vectorise(traits, 50), true);
    // dans l'en-tête, ceux de chaque image tracée
    const formes = new Map([[1, { traits: [{ points: [[0, 0], [10, 0]] }], l: 10, h: 1, mode: 'trait' }]]);
    const { resultat } = G.composer({ orientation: 'portrait', stylos: [{ id: 1, nom: 'x', couleur: '000000', profil: 'bille' }],
      objets: [{ id: 1, type: 'photo', x: 70, y: 90, echelle: 1, angle: 0, mode: 'trait', seuil: 120, lissage: 30, barbes: false }] }, formes);
    assert.deepEqual(['mode', 'clair', 'lissage', 'retirer_barbes'].map((k) => reglage(resultat.texte, 'image_1_' + k)), ['trait', '120', '30', 'non']);
  });
  essai('Réglages marges : bords 5 → 40 mm, haut 30 → 100 mm (5 et 30 : limites de l’imprimante) ; rien n’en sort', () => {
    assert.deepEqual(G.zoneDe({ bords: 20, haut: 50 }), { x0: 20, y0: 20, x1: 128, y1: 160 });
    assert.deepEqual(G.marges({ bords: 1, haut: 10 }), { bords: 5, haut: 30 });
    assert.deepEqual(G.marges({ bords: 99, haut: 999 }), { bords: 40, haut: 100 });
    assert.deepEqual([G.PLAFONDS.margeBords, G.PLAFONDS.margeHaut], ['min', 'min']);
    const formes = new Map([[1, { traits: [{ points: [[-65, 0], [65, 0]] }], l: 130, h: 0 }]]); // forme centrée sur (x ; y)
    const { resultat, coupe } = G.composer({ orientation: 'portrait', stylos: [{ id: 1, nom: 'x', couleur: '000000', profil: 'bille' }],
      objets: [{ id: 1, type: 'svg', x: 74, y: 100, echelle: 1, angle: 0 }], marges: { bords: 20, haut: 50 } }, formes);
    assert.ok(coupe);
    assert.match(resultat.texte, /^M2020 V1 W148\.00 H210\.00 X20\.00 Y100\.00 I128\.00 J100\.00 P1$/m);
    assert.equal(reglage(resultat.texte, 'marge_bords_mm'), '20.00');
  });
  essai('Réglages d’un stylo : vitesse de tracé 5 → 350 mm/s et accélération 500 → 10 000 mm/s² (limites de l’imprimante), levée, appui, attente, largeur de la pointe', () => {
    const CLES = ['vitesse', 'levee', 'appui', 'attente', 'largeur', 'acceleration'];
    assert.deepEqual(CLES.map((k) => G.reglages({ profil: 'bille', [k]: 1e6 })[k]), [350, 10, 0.5, 500, 5, 10000]);
    assert.deepEqual(CLES.map((k) => G.reglages({ profil: 'bille', [k]: -1e6 })[k]), [5, 1, -0.2, 0, 0.1, 500]);
    assert.match(f({}, { vitesse: 70 }), /^G1 X60\.00 Y20\.00 F4200$/m);
    assert.match(f({}, { vitesse: 300 }), /^G1 X60\.00 Y20\.00 F18000$/m, 'au-delà des 100 d’avant');
    assert.match(f({}, { levee: 5 }), /^G1 Z105\.00 F1200$/m);
    assert.match(f({}, { appui: 0.3 }), /^G1 Z99\.70 F1200$/m);
    assert.match(f({}, { attente: 120 }), /^G4 P120$/m);
    assert.equal(reglage(f({}, { largeur: 0.8 }), 'stylo_1_largeur_pointe_mm'), '0.80');
    assert.deepEqual([G.PLAFONDS.vitesse, G.PLAFONDS.acceleration, G.PLAFONDS.pression], ['max', 'max', 'les deux']);
  });
  essai('Réglage accélération d’un stylo : M204 P T juste après son M2021 (contrat §1.4), avant son premier trajet ; 1 500 d’office ; dans l’en-tête ; jamais M203 ni M201', () => {
    const deuxStylos = (a1, a2) => G.fichier({ vignettes: false, stylos: [
      { nom: 'A', couleur: '000000', profil: 'feutre_fin', ...(a1 != null && { acceleration: a1 }), traits: [{ points: [[20, 20], [60, 20]] }] },
      { nom: 'B', couleur: 'E53935', profil: 'bille', ...(a2 != null && { acceleration: a2 }), traits: [{ points: [[20, 40], [60, 40]] }] }] }).texte;
    const g = deuxStylos(4000);
    assert.deepEqual([...g.matchAll(/^M2021 .*\n(M204 .*)\nM73 .*\nG0 /gm)].map((m) => m[1]), ['M204 P4000 T4000', 'M204 P1500 T1500'], 'chaque stylo la sienne, le 2e celle d’office');
    // ni M203 ni M201, même dans une feuille d'essai : M2020 les met aux valeurs d'office et les remet à la fin (T187d)
    const feuille = (plus) => G.fichier({ vignettes: false, stylos: [{ nom: 'x', couleur: '000000', profil: 'feutre_fin', traits: [{ points: [[20, 20], [60, 20]], ...plus }] }] }).texte;
    for (const plus of [{}, { vitesse: 200 }, { acceleration: 6300 }, { appui: 0.2 }, { courbe: 400 }, { attente: 50 }, { levee: 3 }]) assert.doesNotMatch(feuille(plus), /^M20[13] /m, JSON.stringify(plus));
    // M2022 H1 (T187f) à la fin d'une feuille d'essai de vitesse ou d'accélération seulement : la suivante refait l'origine X/Y
    for (const plus of [{ vitesse: 200 }, { acceleration: 6300 }]) assert.ok(feuille(plus).endsWith('\nM73 P100 R0\nM2022 H1\n'), JSON.stringify(plus));
    for (const plus of [{}, { appui: 0.2 }, { courbe: 400 }, { attente: 50 }, { levee: 3 }]) assert.ok(feuille(plus).endsWith('\nM2022\n'), JSON.stringify(plus));
    assert.doesNotMatch(g, /^M20[13] /m);
    // un firmware sans T187 cale au M204 en vigueur : 1 500 rendus avant le M2021 d'après (après le M73 de fin du stylo 1)
    assert.equal(g.match(/^M204 /gm).length, 3);
    assert.match(g, /^M204 P1500 T1500\nM73 P\d+ R\d+\nM2021 S2 /m);
    const troisStylos = (a) => G.fichier({ vignettes: false, stylos: a.map((x, i) => ({ nom: `S${i}`, couleur: '000000', profil: 'feutre_fin', acceleration: x, traits: [{ points: [[20, 20 + 10 * i], [60, 20 + 10 * i]] }] })) }).texte;
    assert.deepEqual([...troisStylos([1500, 4000, 1500]).matchAll(/^(M204 P\d+ T\d+|M2021 S\d)/gm)].map((m) => m[1]),
      ['M2021 S1', 'M204 P1500 T1500', 'M2021 S2', 'M204 P4000 T4000', 'M204 P1500 T1500', 'M2021 S3', 'M204 P1500 T1500']);
    assert.equal(troisStylos([1500, 1500, 1500]).match(/^M204 /gm).length, 3, 'tout à 1 500 : un M204 par stylo, comme avant');
    assert.equal(troisStylos([1500, 1500, 4000]).match(/^M204 /gm).length, 3, 'le dernier : M2022 remet tout');
    assert.deepEqual([reglage(g, 'stylo_1_acceleration_mm_s2'), reglage(g, 'stylo_2_acceleration_mm_s2')], ['4000', '1500']);
    // bornée : 500 → 10 000 (M201 X/Y de la CORE One)
    assert.deepEqual([...deuxStylos(99999, 1).matchAll(/^M204 P(\d+) T(\d+)$/gm)].map((m) => [m[1], m[2]]), [['10000', '10000'], ['1500', '1500'], ['500', '500']]);
    // la durée suit l'accélération : 120 mm à 300 mm/s, de l'arrêt à l'arrêt
    const duree = (a) => G.fichier({ vignettes: false, stylos: [{ nom: 'x', couleur: '000000', profil: 'feutre_fin', vitesse: 300, acceleration: a, traits: [{ points: [[10, 20], [130, 20]] }] }] })
      .plan.stylos[0].mouvements.find((m) => m.trace).duree;
    assert.ok(duree(1500) > duree(6000) + 0.1, `${duree(1500)} s à 1 500 mm/s², ${duree(6000)} s à 6 000`);
  });
}

essai('Trait : un bout qui finit près d’une autre ligne la rejoint, et un T reste fermé une fois lissé', () => {
  // une barre de 10 px et un montant qui s'arrête 3 px sous elle : le montant doit finir sur le milieu de la barre
  const img = image(600, 300, (x, y) => (Math.abs(y - 100) < 5 && x > 50 && x < 550) || (Math.abs(x - 300) < 5 && y > 108 && y < 250));
  const traits = G.traitsAuMilieu(img, 128, 0.1);
  const bouts = traits.flatMap((t) => [t.points[0], t.points.at(-1)]);
  const montant = traits.find((t) => [t.points[0], t.points.at(-1)].some((p) => Math.hypot(p[0] - 300, p[1] - 245) < 8));
  assert.ok(montant, 'le montant');
  const haut = [montant.points[0], montant.points.at(-1)].reduce((a, p) => (p[1] < a[1] ? p : a));
  assert.ok(Math.abs(haut[1] - 100) < 1.5 && Math.abs(haut[0] - 300) < 3, `le montant finit en ${haut.map((v) => v.toFixed(1))}`);
  const barre = traits.find((t) => longueur(t.points) > 480);
  assert.ok(barre, 'la barre d’un seul trait');
  // le bout du montant est sur le trait de la barre lui-même, une fois lissée : le T est fermé
  const surBarre = Math.min(...barre.points.slice(1).map((q, i) => G.ecartSegment(haut, barre.points[i], q)));
  assert.ok(surBarre < 0.5, `le montant s’arrête à ${surBarre.toFixed(2)} px de la barre`);
  assert.equal(bouts.filter((p) => Math.hypot(p[0] - 300, p[1] - 108) < 6).length, 0, 'plus de bout en l’air sous la barre');
});

essai('Précision sur la feuille : les segments restent à moins de la précision de la courbe lissée, à toute échelle', () => {
  // la simplification garde chaque point à moins de tol du segment qui le remplace
  const courbe = Array.from({ length: 400 }, (_, i) => [i, 40 * Math.sin(i / 30)]);
  for (const tol of [0.2, 0.5, 1]) {
    const s = G.simplifier(courbe, tol);
    let pire = 0;
    for (const p of courbe) pire = Math.max(pire, Math.min(...s.slice(1).map((q, i) => G.ecartSegment(p, s[i], q))));
    assert.ok(pire <= tol + 1e-9, `${pire} > ${tol}`);
  }
  // une image est simplifiée pour la plus grande échelle de son palier : 0,8 → 1, 1,1 → 2 ; en mm sur la feuille
  assert.deepEqual([0.3, 0.8, 1, 1.1, 2, 2.5].map(G.plafondEchelle), [0.5, 1, 1, 2, 2, 4]);
});

essai('Couleur d’un stylo : C"RRGGBB", 6 chiffres hexadécimaux en majuscules, sans dièse', () => {
  const c = (couleur) => /^M2021 S1 P1 N"x" C"([^"]*)" X10\.00 Y10\.00$/m.exec(G.fichier({ stylos: [{ nom: 'x', couleur, profil: 'bille', traits: [{ points: [[10, 10], [20, 10]] }] }] }).texte)[1];
  assert.equal(c('#e53935'), 'E53935');
  assert.equal(c('e53935'), 'E53935');
  assert.equal(c('#abc'), 'AABBCC');
});

console.log(`\n${resultats.length} essais réussis.`);
