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
  assert.deepEqual([...lu.messages].sort(), ['cache', 'decoupe', 'defs', 'image', 'texte']);
  // coins arrondis : le rectangle reste dans sa boîte, sans toucher ses coins
  const r = lu.traits[0].points;
  assert.ok(r.every(([x, y]) => x >= 10 - 1e-9 && x <= 30 + 1e-9 && y >= 10 - 1e-9 && y <= 20 + 1e-9));
  assert.ok(!r.some(([x, y]) => x === 10 && y === 10));
  assert.equal(G.hex('#abc'), 'AABBCC');
  assert.equal(G.hex('none'), null);
  assert.equal(G.hex('navy', () => '#000080'), '000080');
});

essai('Paysage : le dessin tourne, son bord gauche va au fond', () => {
  const c = G.cadre('paysage');
  assert.deepEqual([c.l, c.h], [210, 148]);
  assert.deepEqual(c.zone, { x0: 35, y0: 6, x1: 204, y1: 142 });
  // le coin haut gauche de la zone du dessin est au fond à gauche de la zone de la feuille, et ainsi de suite
  assert.deepEqual(G.versFeuille('paysage', [35, 142]), [142, 175]);
  assert.deepEqual(G.versFeuille('paysage', [204, 6]), [6, 6]);
  assert.deepEqual(G.versFeuille('portrait', [12, 34]), [12, 34]);
});

essai('Zone : marge du haut de 35 mm ; rien n’en sort, même en taille réelle', () => {
  assert.deepEqual(G.ZONE, { x0: 6, y0: 6, x1: 142, y1: 175 });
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
  assert.deepEqual(r.traits.map((t) => t.points), [[[10, 10], [10, 175]], [[20, 175], [20, 10]]]);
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
  assert.deepEqual(G.reglages({ profil: 'personnalise', vitesse: 500, levee: 0, appui: 2, attente: -3 }), { profil: 'personnalise', vitesse: 100, levee: 1, appui: 0.5, attente: 0 });
  assert.deepEqual(G.reglages({ profil: 'marqueur', vitesse: 1 }), { profil: 'marqueur', ...G.PROFILS.marqueur });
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

essai('Couleur d’un stylo : C"RRGGBB", 6 chiffres hexadécimaux en majuscules, sans dièse', () => {
  const c = (couleur) => /^M2021 S1 P1 N"x" C"([^"]*)"$/m.exec(G.fichier({ stylos: [{ nom: 'x', couleur, profil: 'bille', traits: [{ points: [[10, 10], [20, 10]] }] }] }).texte)[1];
  assert.equal(c('#e53935'), 'E53935');
  assert.equal(c('e53935'), 'E53935');
  assert.equal(c('#abc'), 'AABBCC');
});

console.log(`\n${resultats.length} essais réussis.`);
