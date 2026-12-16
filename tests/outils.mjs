// Outils de peinture (ui/stylo-outils.js ; le miroir de matriceObjet et la gomme de composer, ui/stylo-geo.js), sans
// navigateur. Lancer : node tests/outils.mjs
// PLANCHES = dossier des planches PNG (d'office ~/Desktop/Prusa Firmware/maquettes/printforge-atelier/outils ; 0 : aucune).
// BANC = banc Playwright de OneDrop3D : region est aussi mesurée dans un fil de calcul de WebKit (sauté sans le banc).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ici = path.dirname(fileURLToPath(import.meta.url)), ui = path.join(ici, '..', 'ui');
const MODULES = ['stylo-police.js', 'stylo-geo.js', 'stylo-modes.js', 'stylo-couleurs.js', 'stylo-vignette.js', 'stylo-polices.js', 'stylo-formes.js', 'stylo-outils.js'];
for (const f of MODULES) vm.runInThisContext(fs.readFileSync(path.join(ui, f), 'utf8'), { filename: f });
const G = globalThis.StyloGeo, F = globalThis.StyloFormes, O = globalThis.StyloOutils, V = globalThis.StyloVignette;

const resultats = [], MESURES = [];
function essai(nom, f) { f(); resultats.push(nom); console.log('ok  ' + nom); }
const proche = (a, b, e, quoi = '') => assert.ok(Math.abs(a - b) <= e, `${quoi} ${a} ≠ ${b} (à ${e} près)`);
const chrono = (f) => { const t0 = performance.now(), r = f(); return [r, performance.now() - t0]; };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const nbPoints = (traits) => traits.reduce((a, t) => a + t.points.length, 0);
function distSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
const distLignes = (p, lignes) => { let d = Infinity; for (const l of lignes) for (let i = 1; i < l.length; i++) d = Math.min(d, distSegment(p, l[i - 1], l[i])); return d; };
const aire = (p) => { let a = 0; for (let i = 1; i < p.length; i++) a += p[i - 1][0] * p[i][1] - p[i][0] * p[i - 1][1]; return Math.abs(a) / 2; };
const longueur = (p) => p.reduce((a, q, i) => a + (i ? dist(q, p[i - 1]) : 0), 0);
function dedans([x, y], polys) { // pair-impair
  let n = 0;
  for (const p of polys) for (let i = 1; i < p.length; i++) { const [ax, ay] = p[i - 1], [bx, by] = p[i]; if ((ay > y) !== (by > y) && ax + (y - ay) * (bx - ax) / (by - ay) > x) n++; }
  return n % 2 === 1;
}

/* ---------- Une feuille d'essai ---------- */
// deux feutres fins (pointe 0,5 mm) : le dessin en noir, les remplissages en rouge
const STYLOS = [{ id: 1, nom: 'Noir', couleur: '1A1A1A', profil: 'feutre_fin' }, { id: 2, nom: 'Rouge', couleur: 'D62828', profil: 'feutre_fin' }, { id: 3, nom: 'Bleu', couleur: '1F5FBF', profil: 'feutre_fin' }];
const POINTE = G.reglages(STYLOS[0]).largeur;
let prochainId = 1;
const coeur = (l = 60, h = 55) => F.forme('coeur', { ...F.defauts('coeur'), largeur: l, hauteur: h });
const objet = (forme, x, y, autres = {}) => ({ o: { id: prochainId++, type: 'forme', x, y, echelle: 1, angle: 0, stylo: 1, ...autres }, forme });
function plateau(...elements) {
  const objets = elements.map((e) => e.o), formes = new Map(elements.filter((e) => e.forme).map((e) => [e.o.id, e.forme]));
  return { objets, formes, traits: O.traitsVus({ objets, stylos: STYLOS }, formes) };
}
// la forme d'un objet outil (remplissage, gomme, main) faite par StyloOutils, comme la page le fera
const outil = (champs, autres = {}) => { const o = { id: prochainId++, stylo: 2, ...champs, ...autres }; return { o, forme: O.forme(o, { largeur: POINTE }) }; };
// une ligne fermée ouverte d'un trou : la part entre les longueurs l0 et l0 + l (le long du trait) retirée ; milieu : le
// milieu du trou
function ouvrir(pts, l0, l) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  const L = cum[cum.length - 1];
  const pointA = (s) => {
    s %= L;
    let i = 1;
    while (i < cum.length - 1 && cum[i] < s) i++;
    const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1]);
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
  };
  const a = l0 + l, fin = l0 + L, r = [pointA(a)];
  for (let tour = 0; tour < 2; tour++) for (let i = 1; i < pts.length; i++) { const s = cum[i] + tour * L; if (s > a && s < fin) r.push(pts[i]); }
  r.push(pointA(fin));
  return { points: r, milieu: pointA(l0 + l / 2) };
}
const coeurOuvert = (trou) => { const c = coeur(), { points, milieu } = ouvrir(c.traits[0].points, 30, trou + POINTE); return { forme: { traits: [{ points, ferme: false }], l: c.l, h: c.h }, milieu }; };

/* ---------- Les schémas ---------- */
const TYPES = ['nombre', 'curseur', 'choix', 'case', 'angle', 'texte', 'couleur'], NIVEAUX = ['simple', 'avance', 'expert'];
const deuxLangues = (x) => Array.isArray(x) && x.length === 2 && x.every((s) => typeof s === 'string' && s.length > 0);
essai('Schémas : chaque outil et chaque objet au format du §4, en français et en anglais, « si » qui renvoie à un réglage du même outil', () => {
  assert.deepEqual(O.OUTILS.map((o) => o.id), ['selection', 'remplir', 'pinceau', 'gomme', 'crayon']);
  const listes = [...O.OUTILS.map((o) => [o.id, o.reglages]), ...Object.entries(O.OBJETS).map(([k, v]) => [k, v.reglages])];
  for (const o of [...O.OUTILS, ...Object.values(O.OBJETS)]) { assert.ok(deuxLangues(o.nom)); if (o.aide) assert.ok(deuxLangues(o.aide)); }
  for (const o of O.OUTILS) assert.ok(o.cree === null || o.cree in O.OBJETS);
  for (const [qui, reglages] of listes) for (const r of reglages) {
    const ou = `${qui}.${r.id}`;
    assert.ok(typeof r.id === 'string' && TYPES.includes(r.type) && NIVEAUX.includes(r.niveau) && deuxLangues(r.nom) && deuxLangues(r.aide), ou);
    if (r.type === 'choix') assert.ok(r.choix.length > 1 && r.choix.every((c) => deuxLangues(c.nom)) && r.choix.some((c) => c.id === r.defaut), ou);
    if (['nombre', 'curseur', 'angle'].includes(r.type)) assert.ok(r.min <= r.defaut && r.defaut <= r.max && r.pas > 0, ou);
    if (r.bornes) assert.ok(r.bornes.length === 2 && r.bornes.every(deuxLangues), ou);
    if (r.si) {
      const cible = reglages.find((x) => x.id === r.si.reglage);
      assert.ok(cible, `${ou} : si ${r.si.reglage}`);
      for (const v of [r.si.vaut].flat()) assert.ok(cible.choix.some((c) => c.id === v), `${ou} : ${v}`);
    }
    assert.equal(reglages.filter((x) => x.id === r.id).length, 1, ou);
  }
});

/* ---------- Remplissage intelligent ---------- */
const UN_COEUR = objet(coeur(), 74, 88), P1 = plateau(UN_COEUR);
const LIGNE_COEUR = UN_COEUR.forme.traits[0].points.map(([x, y]) => [x + 74, y + 88]);
essai('Remplissage intelligent : un clic dans un cœur trouve toute la zone, au bord de l’encre du trait', () => {
  const r = O.region(P1.traits, [74, 80]);
  assert.equal(r.raison, null); assert.equal(r.ouverte, false); assert.equal(r.polygones.length, 1);
  // l'aire : le dedans du cœur moins la demi-pointe tout autour
  const attendue = aire(LIGNE_COEUR) - longueur(LIGNE_COEUR) * POINTE / 2;
  proche(r.aire / attendue, 1, 0.01, 'aire');
  proche(aire(r.polygones[0]) / attendue, 1, 0.01, 'aire du polygone');
  // le bord trouvé est au bord de l'encre : à une demi-pointe de la ligne du trait (0,06 mm près, plus aux deux pointes)
  const ecarts = r.polygones[0].map((p) => distLignes(p, [LIGNE_COEUR]) - POINTE / 2).sort((a, b) => a - b);
  assert.ok(Math.abs(ecarts[Math.floor(ecarts.length * 0.05)]) < 0.06 && Math.abs(ecarts[Math.floor(ecarts.length * 0.95)]) < 0.06, `bord : ${ecarts[0]} … ${ecarts[ecarts.length - 1]}`);
  assert.ok(ecarts[0] > -0.1, 'jamais dans l’encre');
  assert.ok(r.polygones[0].every((p) => dedans(p, [LIGNE_COEUR])), 'tout dans le cœur');
  // la pointe du bas du cœur est atteinte (coin aigu) : un point du polygone à moins de 1,2 mm du bout
  const bas = LIGNE_COEUR.reduce((a, p) => (p[1] < a[1] ? p : a));
  assert.ok(r.polygones[0].some((p) => dist(p, bas) < 1.2), 'pointe du bas');
  assert.equal(O.message(r), null);
});

essai('Trous compris : une île dans la zone en devient un trou ; un clic dans l’île la trouve seule', () => {
  const carre = { traits: [{ points: [[-20, -20], [20, -20], [20, 20], [-20, 20], [-20, -20]], ferme: true }], l: 40, h: 40 };
  const rond = F.forme('cercle', { diametre: 16 });
  const P = plateau(objet(carre, 70, 90), objet(rond, 75, 95));
  const r = O.region(P.traits, [55, 75]);
  assert.equal(r.raison, null); assert.equal(r.polygones.length, 2);
  proche(r.aire / ((40 - POINTE) ** 2 - Math.PI * (8 + POINTE / 2) ** 2), 1, 0.01, 'aire avec trou');
  const ile = O.region(P.traits, [75, 95]);
  assert.equal(ile.polygones.length, 1);
  proche(ile.aire / (Math.PI * (8 - POINTE / 2) ** 2), 1, 0.01, 'aire de l’île');
  assert.ok(dedans([55, 75], r.polygones) && !dedans([75, 95], r.polygones) && dedans([75, 95], ile.polygones));
});

// des lettres au trait de 40 mm : le dedans d'un O, d'un D, d'un A (le petit triangle sous la pointe)
const LETTRES = objet(G.formeTexte('ODA', { hauteur: 40, police: 'baton' }), 74, 100), P_LETTRES = plateau(LETTRES);
essai('Lettres fermées : le dedans d’un « O », d’un « D » et d’un « A » d’une police au trait', () => {
  const b = G.boite(P_LETTRES.traits), l = (b.x1 - b.x0) / 3;
  const aires = [];
  for (const [i, h] of [[0, 0.5], [1, 0.5], [2, 0.55]]) {
    const r = O.region(P_LETTRES.traits, [b.x0 + l * (i + 0.5), b.y0 + (b.y1 - b.y0) * h], { tolerance: 0.5 });
    assert.equal(r.raison, null, `lettre ${i}`); assert.equal(r.polygones.length, 1);
    aires.push(r.aire);
  }
  assert.ok(aires[0] > 800 && aires[1] > 800 && aires[2] > 150 && aires[2] < 400, aires.join(' '));
});

essai('Petits jours : un trou de 0,8 mm fermé par la tolérance ; plus petite, la zone est dite ouverte, à l’endroit du trou', () => {
  const { forme, milieu } = coeurOuvert(0.8), P = plateau(objet(forme, 74, 88)), m = [milieu[0] + 74, milieu[1] + 88];
  const r = O.region(P.traits, [74, 80], { tolerance: 1 });
  assert.equal(r.raison, null);
  proche(r.aire / O.region(P1.traits, [74, 80]).aire, 1, 0.01, 'même zone que le cœur fermé');
  assert.ok(r.polygones[0].every((p) => dedans(p, [LIGNE_COEUR]) || distLignes(p, [LIGNE_COEUR]) < 0.3), 'rien ne sort par le trou');
  const o = O.region(P.traits, [74, 80], { tolerance: 0.4 });
  assert.equal(o.raison, 'ouverte'); assert.equal(o.ouverte, true);
  assert.ok(dist(o.fuite.point, m) < 1, `fuite en ${o.fuite.point}, trou en ${m}`);
  proche(o.fuite.largeur, 0.8, 0.12, 'largeur du trou');
  assert.ok(o.fermeA >= 0.8 && o.fermeA <= 1.1, `fermeA ${o.fermeA}`);
  assert.equal(O.region(P.traits, [74, 80], { tolerance: o.fermeA }).raison, null, 'fermée à la tolérance proposée');
  const [fr, en] = O.message(o);
  assert.match(fr, /ouverture de 0,[7-9] mm/); assert.match(fr, new RegExp(`à ${String(o.fermeA).replace('.', ',')} mm`)); assert.match(en, /gap/);
  // d'autres trous : la largeur lue à 0,12 mm près, et la tolérance proposée ferme bien la zone
  for (const trou of [0.3, 0.5, 1.2, 2, 3, 4.5]) {
    const Q = plateau(objet(coeurOuvert(trou).forme, 74, 88)), z = O.region(Q.traits, [74, 80], { tolerance: 0 });
    proche(z.fuite.largeur, trou, 0.12, `trou de ${trou} mm`);
    assert.equal(O.region(Q.traits, [74, 80], { tolerance: z.fermeA }).raison, null, `fermé à ${z.fermeA} mm (trou de ${trou} mm)`);
  }
});

essai('Zone ouverte : un cœur ouvert de 6 mm fuit par son trou ; il faut fermer le trait', () => {
  const { forme, milieu } = coeurOuvert(6), P = plateau(objet(forme, 74, 88)), m = [milieu[0] + 74, milieu[1] + 88];
  const o = O.region(P.traits, [74, 80], { tolerance: 1 });
  assert.equal(o.raison, 'ouverte');
  assert.ok(dist(o.fuite.point, m) < 1.5, `fuite en ${o.fuite.point}, trou en ${m}`);
  proche(o.fuite.largeur, 6, 0.4, 'largeur');
  assert.equal(o.fermeA, null);
  assert.match(O.message(o)[0], /Fermez le trait/);
  assert.ok(o.polygones.length > 0, 'la zone qui fuit est rendue, pour la montrer');
});

essai('Clic sur un trait ou hors de la zone utile : rien, et on le dit', () => {
  const surTrait = O.region(P1.traits, LIGNE_COEUR[10]);
  assert.equal(surTrait.raison, 'trait'); assert.deepEqual(surTrait.polygones, []);
  assert.match(O.message(surTrait)[0], /sur un trait/);
  assert.equal(O.region(P1.traits, [2, 2]).raison, 'hors');
  assert.equal(O.region(P1.traits, [74, 175]).raison, 'hors'); // au-dessus de la zone (Y > 170)
});

essai('Une zone percée de plus de 20 000 îles (un pointillisme dans un cadre) : dite trop découpée, sans polygones', () => {
  const points = [];
  for (let i = 0; i < 143; i++) for (let j = 0; j < 143; j++) points.push({ points: [[-49.7 + 0.7 * i, -49.7 + 0.7 * j]], pose: true });
  const P = plateau(objet({ traits: [{ points: [[-51, -51], [51, -51], [51, 51], [-51, 51], [-51, -51]] }, ...points], l: 102, h: 102 }, 74, 88));
  const r = O.region(P.traits, [74.35, 88.35], { tolerance: 0 });
  assert.equal(r.raison, 'trop'); assert.deepEqual(r.polygones, []);
  assert.match(O.message(r)[0], /trop découpée/);
});

essai('Un clic près d’un trait trouve la même zone ; deux fois le même clic, le même résultat', () => {
  const a = O.region(P1.traits, [74, 80]), b = O.region(P1.traits, [LIGNE_COEUR[30][0] + 0.6, LIGNE_COEUR[30][1]]);
  const c = O.region(P1.traits.slice(), [74, 80]); // nouveau tableau : carte refaite
  proche(a.aire, b.aire, 1e-9); assert.deepEqual(a.polygones, c.polygones);
});

/* ---------- Remplir ---------- */
const ZONE_COEUR = O.region(P1.traits, [74, 80]).polygones;
essai('Hachures : chaque ligne finit à une demi-pointe moins 0,1 mm du bord trouvé ; l’encre ne passe pas le milieu du trait', () => {
  const traits = O.remplir(ZONE_COEUR, { remplissage: 'hachures', ecart: 1.5, angleHachures: 45, largeur: POINTE });
  assert.ok(traits.length > 30);
  const attendu = POINTE / 2 + POINTE / 2 - O.RECOUVREMENT; // du milieu du trait noir au bout de la hachure
  const bouts = traits.flatMap((t) => [t.points[0], t.points[t.points.length - 1]]).map((p) => distLignes(p, [LIGNE_COEUR]));
  bouts.sort((a, b) => a - b);
  assert.ok(Math.abs(bouts[Math.floor(bouts.length * 0.05)] - attendu) < 0.05 && Math.abs(bouts[Math.floor(bouts.length * 0.95)] - attendu) < 0.05, `${bouts[0]} … ${bouts[bouts.length - 1]} au lieu de ${attendu}`);
  // aucun point d'une hachure plus près du trait que (attendu − 0,08) : la demi-pointe rouge reste dans le trait noir
  for (const t of traits) for (const p of t.points) assert.ok(distLignes(p, [LIGNE_COEUR]) > attendu - 0.08);
});

// encre d'un dessin sur une trame fine : pour chaque pixel, couvert ou non (capsules)
function couverture(traitsParLargeur, b, pas) {
  const W = Math.ceil((b.x1 - b.x0) / pas), H = Math.ceil((b.y1 - b.y0) / pas), m = new Uint8Array(W * H);
  for (const [traits, largeur] of traitsParLargeur) for (const t of traits) for (let i = 1; i < t.points.length; i++) {
    const a = t.points[i - 1], c = t.points[i], r = largeur / 2;
    const x0 = Math.max(0, Math.floor((Math.min(a[0], c[0]) - r - b.x0) / pas)), x1 = Math.min(W - 1, Math.ceil((Math.max(a[0], c[0]) + r - b.x0) / pas));
    const y0 = Math.max(0, Math.floor((Math.min(a[1], c[1]) - r - b.y0) / pas)), y1 = Math.min(H - 1, Math.ceil((Math.max(a[1], c[1]) + r - b.y0) / pas));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (distSegment([b.x0 + (x + 0.5) * pas, b.y0 + (y + 0.5) * pas], a, c) <= r) m[y * W + x] = 1;
  }
  return { m, W, H, centre: (x, y) => [b.x0 + (x + 0.5) * pas, b.y0 + (y + 0.5) * pas] };
}
essai('Plein : pas un pixel blanc entre les passes ni contre le trait, et rien au-delà du trait (trame de 0,04 mm)', () => {
  const [traits, ms] = chrono(() => O.remplir(ZONE_COEUR, { remplissage: 'plein', angleHachures: 45, largeur: POINTE }));
  assert.ok(traits.length <= 8, `${traits.length} traits : les passes sont reliées en zigzag`);
  const b = G.boite([{ points: LIGNE_COEUR }]), boite = { x0: b.x0 - 1, y0: b.y0 - 1, x1: b.x1 + 1, y1: b.y1 + 1 }, pas = 0.04;
  const tout = couverture([[[{ points: LIGNE_COEUR }], POINTE], [traits, POINTE]], boite, pas), rouge = couverture([[traits, POINTE]], boite, pas);
  let blancs = 0, coins = 0, papier = 0, dehors = 0;
  for (let y = 0; y < tout.H; y++) for (let x = 0; x < tout.W; x++) {
    const p = tout.centre(x, y), i = y * tout.W + x, d = distLignes(p, [LIGNE_COEUR]);
    // le papier du cœur ; à moins de 0,1 mm de l'encre noire, au fond d'un angle plus fin que la pointe, un éclat est permis
    if (dedans(p, [LIGNE_COEUR]) && d > POINTE / 2 + pas) { papier++; if (!tout.m[i]) { if (d > POINTE / 2 + 0.1) blancs++; else coins++; } }
    if (rouge.m[i] && (!dedans(p, [LIGNE_COEUR]) && d > 1e-9)) dehors++; // rouge de l'autre côté du milieu du trait noir
  }
  assert.equal(blancs, 0, `${blancs} pixels blancs sur ${papier}`);
  assert.ok(coins <= 8, `${coins} pixels blancs contre le trait`);
  assert.equal(dehors, 0, `${dehors} pixels rouges au-delà du milieu du trait`);
  MESURES.push(['remplir plein, cœur de 60 mm', ms, `${traits.length} traits ; blanc : ${coins} pixels de 0,04 mm au fond de la pointe, sur ${papier}`]);
});

essai('Croisées, concentrique, tour : des traits dans la zone, à l’écart demandé ; une zone plus fine que la pointe ne reçoit rien', () => {
  const croisees = O.remplir(ZONE_COEUR, { remplissage: 'croisees', ecart: 2, largeur: POINTE }), hach = O.remplir(ZONE_COEUR, { remplissage: 'hachures', ecart: 2, largeur: POINTE });
  proche(croisees.length / hach.length, 2, 0.15);
  const conc = O.remplir(ZONE_COEUR, { remplissage: 'concentrique', ecart: 2, largeur: POINTE });
  assert.ok(conc.every((t) => t.ferme) && conc.length >= 8, `${conc.length} tours`);
  // l'écart des tours : du premier (le tour) au second, 2 mm
  const premier = conc[0].points, second = conc.find((t, i) => i > 0 && t.points.length > 20).points;
  proche(second.reduce((a, p) => a + distLignes(p, [premier]), 0) / second.length, 2, 0.15, 'écart des tours');
  const avecTour = O.remplir(ZONE_COEUR, { remplissage: 'hachures', ecart: 2, tour: true, largeur: POINTE });
  assert.equal(avecTour.length, hach.length + 1);
  const fente = [[[0, 0], [10, 0], [10, 0.3], [0, 0.3], [0, 0]]];
  assert.deepEqual(O.remplir(fente, { remplissage: 'plein', largeur: 0.8 }), []);
  assert.ok(O.remplir(fente, { remplissage: 'plein', largeur: 0.3 }).length > 0);
});

essai('Remplir suit l’échelle de l’objet : à l’échelle 2, les lignes sont à l’écart demandé sur la feuille', () => {
  const zone = [[[-10, -10], [10, -10], [10, 10], [-10, 10], [-10, -10]]];
  const a = O.remplir(zone, { remplissage: 'hachures', ecart: 1, angleHachures: 0, largeur: POINTE }), b = O.remplir(zone, { remplissage: 'hachures', ecart: 1, angleHachures: 0, largeur: POINTE, echelle: 2 });
  proche(b.length / a.length, 2, 0.06);
  proche(Math.abs(b[1].points[0][1] - b[0].points[0][1]) * 2, 1, 1e-6, 'écart sur la feuille');
});

/* ---------- Pinceau ---------- */
essai('Pinceau : la surface couverte par la trace, en un polygone', () => {
  const p = O.peindre([{ points: [[50, 50], [90, 50]], rayon: 3 }]);
  assert.equal(p.length, 1);
  proche(aire(p[0]) / (6 * 40 + Math.PI * 9), 1, 0.01, 'aire');
  const deux = O.peindre([{ points: [[50, 50], [90, 50]], rayon: 3 }, { points: [[70, 30], [70, 70]], rayon: 2 }]);
  assert.equal(deux.length, 1);
  assert.deepEqual(O.peindre([]), []);
});

/* ---------- Gomme ---------- */
essai('Gomme : les traits coupés net au bord, reculés d’une demi-pointe ; un trait non touché reste le même', () => {
  const lignes = Array.from({ length: 10 }, (_, i) => ({ points: [[30, 40 + 2 * i], [110, 40 + 2 * i]], ferme: false, stylo: 1 }));
  const disque = F.forme('cercle', { diametre: 20 }).traits[0].points.map(([x, y]) => [x + 70, y + 49]);
  const r = O.gommer(lignes, [disque], { largeur: POINTE });
  for (const l of lignes) {
    const dy = l.points[0][1] - 49, morceaux = r.filter((t) => t.points[0][1] === l.points[0][1]);
    if (Math.abs(dy) >= 10) { assert.equal(morceaux.length, 1); assert.equal(morceaux[0], l, 'le même objet'); continue; }
    assert.equal(morceaux.length, 2);
    // le cercle est un polygone de 0,02 mm de flèche : le bord de la gomme y est
    const demi = Math.sqrt(100 - dy * dy), [g, d] = morceaux.sort((a, b) => a.points[0][0] - b.points[0][0]);
    proche(g.points[g.points.length - 1][0], 70 - demi - POINTE / 2, 0.03, 'bout gauche');
    proche(d.points[0][0], 70 + demi + POINTE / 2, 0.03, 'bout droit');
    assert.equal(g.stylo, 1);
  }
  // un carré fermé mordu à un coin : un seul morceau, ouvert, qui fait le tour
  const carre = { points: [[0, 0], [20, 0], [20, 20], [0, 20], [0, 0]], ferme: true };
  const c = O.gommer([carre], [[[15, 15], [30, 15], [30, 30], [15, 30], [15, 15]]]);
  assert.equal(c.length, 1); assert.equal(c[0].ferme, false);
  proche(longueur(c[0].points), 80 - 10, 1e-9);
  // un carré mordu près de son premier point : toujours un seul morceau
  assert.equal(O.gommer([carre], [[[-5, -5], [5, -5], [5, 5], [-5, 5], [-5, -5]]]).length, 1);
  // une pose (pointillisme) : effacée dedans, gardée dehors
  assert.equal(O.gommer([{ points: [[70, 49], [70, 49]], pose: true }, { points: [[10, 10], [10, 10]], pose: true }], [disque]).length, 1);
  // un trou dans la gomme (pair-impair) garde ce qui est dedans
  const anneau = O.gommer([{ points: [[0, 50], [100, 50]] }], [disque.map(([x, y]) => [x, y + 1]), F.forme('cercle', { diametre: 8 }).traits[0].points.map(([x, y]) => [x + 70, y + 50])]);
  assert.equal(anneau.length, 3);
});

essai('Gomme dans composer : elle efface les objets placés sous elle, et seulement eux ; cachée, elle n’efface rien', () => {
  const sous = objet({ traits: [{ points: [[-40, 0], [40, 0]] }], l: 80, h: 0 }, 74, 80), dessus = objet({ traits: [{ points: [[-40, 0], [40, 0]] }], l: 80, h: 0 }, 74, 84, { stylo: 3 });
  const gomme = outil(O.objet('gomme', O.peindre([{ points: [[74, 70], [74, 95]], rayon: 5 }])));
  const tracer = (...el) => { const objets = el.map((e) => e.o), formes = new Map(el.map((e) => [e.o.id, e.forme])); return G.composer({ orientation: 'portrait', objets, stylos: STYLOS, genere_par: 'essai' }, formes).resultat; };
  const sans = tracer(sous, dessus), avec = tracer(sous, gomme, dessus), cachee = tracer(sous, { ...gomme, o: { ...gomme.o, cache: true } }, dessus);
  assert.equal(cachee.texte, sans.texte);
  const traits = (res, id) => V.depuisPlan('portrait', res.plan.stylos).stylos[res.plan.stylos.findIndex((s) => s.nom === STYLOS.find((x) => x.id === id).nom)].traits;
  assert.equal(traits(avec, 1).length, 2, 'le trait du dessous coupé en deux');
  proche(traits(avec, 1).reduce((a, t) => a + longueur(t.points), 0), 80 - 10 - POINTE, 0.05, 'longueur restante');
  assert.deepEqual(traits(avec, 3), traits(sans, 3), 'le trait du dessus intact');
  // la gomme posée en dernier efface tout ce qu'il y a dessous
  assert.equal(traits(tracer(sous, dessus, gomme), 3).length, 2);
});

/* ---------- Crayon ---------- */
// une signature : « Léa » en écriture attachée (chaque tracé de la police « attachee » est un geste), puis un paraphe
// dessous, aux deux angles vifs ; la main tremble (trois ondes et un bruit fin), le pointeur donne un point tous les 0,4 mm
function signature() {
  const nom = G.formeTexte('Léa', { hauteur: 22, police: 'attachee' }).traits.map((t) => t.points.map(([x, y]) => [x + 74, y + 100]));
  const b = G.boite(nom.map((points) => ({ points }))), coins = [[b.x1 + 3, b.y0 - 4], [b.x0 + 2, b.y0 - 8]];
  let graine = 7;
  const hasard = () => { graine = (Math.imul(graine, 1103515245) + 12345) >>> 0; return graine / 2 ** 32 - 0.5; };
  const geste = (propre) => {
    const tremble = [], cum = [0];
    for (let i = 1; i < propre.length; i++) cum.push(cum[i - 1] + dist(propre[i - 1], propre[i]));
    for (let s = 0, i = 1; s <= cum[cum.length - 1]; s += 0.4) {
      while (cum[i] < s) i++;
      const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1]), p = [propre[i - 1][0] + (propre[i][0] - propre[i - 1][0]) * t, propre[i - 1][1] + (propre[i][1] - propre[i - 1][1]) * t];
      tremble.push([p[0] + 0.28 * Math.sin(s * 2.1) + 0.12 * Math.sin(s * 5.3 + 1) + 0.08 * hasard(), p[1] + 0.25 * Math.sin(s * 2.7 + 2) + 0.1 * Math.sin(s * 4.4) + 0.08 * hasard()]);
    }
    return { propre, tremble };
  };
  return { gestes: [...nom, [[b.x0 + 6, b.y0 - 1], ...coins, [b.x0 + 24, b.y0 - 12]]].map(geste), coins };
}
const SIGNATURE = signature(), PARAPHE = SIGNATURE.gestes[SIGNATURE.gestes.length - 1];
// des points tous les 0,1 mm le long d'une ligne brisée
const finement = (pts) => { const r = [pts[0]]; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], n = Math.ceil(dist(a, b) / 0.1); for (let k = 1; k <= n; k++) r.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); } return r; };
essai('Crayon : le tremblement s’en va, les angles voulus restent, les bouts aussi', () => {
  let avant = 0, apres = 0, na = 0, nb = 0, entree = 0, sortie = 0, ms = 0;
  for (const { propre, tremble } of SIGNATURE.gestes) {
    const [r, t] = chrono(() => O.lisserMain(tremble, { force: 50, ecran: 0.3 }));
    ms += t; entree += tremble.length; sortie += r.points.length;
    assert.equal(r.ferme, false);
    assert.ok(dist(r.points[0], tremble[0]) < 1e-3 && dist(r.points[r.points.length - 1], tremble[tremble.length - 1]) < 1e-3, 'bouts gardés');
    // l'écart au dessin voulu : celui des points du pointeur, puis celui du trait lissé (tous les 0,1 mm)
    for (const p of tremble) { avant += distLignes(p, [propre]) ** 2; na++; }
    for (const p of finement(r.points)) { apres += distLignes(p, [propre]) ** 2; nb++; }
    if (propre === PARAPHE.propre) for (const c of SIGNATURE.coins) assert.ok(r.points.some((p) => dist(p, c) < 0.5), `coin ${c}`); // un angle voulu reste vif
  }
  avant = Math.sqrt(avant / na); apres = Math.sqrt(apres / nb);
  assert.ok(apres < 0.45 * avant, `écart ${avant.toFixed(3)} → ${apres.toFixed(3)} mm`);
  assert.ok(sortie < entree / 3, `${entree} → ${sortie} points`);
  MESURES.push([`lisserMain, signature de ${SIGNATURE.gestes.length} gestes, ${entree} → ${sortie} points`, ms, `écart au dessin voulu ${avant.toFixed(2)} → ${apres.toFixed(2)} mm`]);
});
essai('Crayon : une forme qui revient à son début est fermée ; un point seul est une pose ; force 0 ne lisse pas', () => {
  const rond = Array.from({ length: 200 }, (_, i) => { const a = i / 200 * 2 * Math.PI * 0.99; return [70 + 15 * Math.cos(a) + 0.2 * Math.sin(i * 1.7), 90 + 15 * Math.sin(a) + 0.2 * Math.cos(i * 2.3)]; });
  const r = O.lisserMain(rond);
  assert.equal(r.ferme, true); assert.deepEqual(r.points[0], r.points[r.points.length - 1]);
  for (const p of r.points) proche(dist(p, [70, 90]), 15, 0.25, 'rayon');
  assert.equal(O.lisserMain(rond, { fermer: false }).ferme, false);
  assert.deepEqual(O.lisserMain([[3, 4]]), { points: [[3, 4], [3, 4]], ferme: false, pose: true });
  assert.equal(O.lisserMain([]), null);
  const brut = O.lisserMain(PARAPHE.tremble, { force: 0 });
  assert.ok(brut.points.every((p) => distLignes(p, [PARAPHE.tremble]) < 0.02));
});

/* ---------- Miroir ---------- */
essai('Miroir : matriceObjet le prend en compte (dans le repère de l’objet) ; sans miroir, la matrice d’avant au bit près', () => {
  const avant = (o) => { const a = -(Number(o.angle) || 0) * Math.PI / 180, e = Number(o.echelle) || 1; return [Math.cos(a) * e, Math.sin(a) * e, -Math.sin(a) * e, Math.cos(a) * e, Number(o.x) || 0, Number(o.y) || 0]; };
  for (const o of [{ x: 74, y: 88, echelle: 1, angle: 0 }, { x: 10.5, y: -3, echelle: 2.37, angle: 33.3 }, { x: 0, y: 0, echelle: 0.4, angle: -270 }, { x: 1, y: 2, echelle: 1, angle: 90, miroir: {} }, { x: 1, y: 2, echelle: 1, angle: 12, miroir: { h: false, v: false } }])
    assert.deepEqual(G.matriceObjet(o), avant(o));
  const o = { x: 50, y: 60, echelle: 1.5, angle: 30 }, p = [3, 7];
  assert.deepEqual(G.appliquer(G.matriceObjet({ ...o, miroir: { h: true } }), p), G.appliquer(G.matriceObjet(o), [-3, 7]));
  assert.deepEqual(G.appliquer(G.matriceObjet({ ...o, miroir: { v: true } }), p), G.appliquer(G.matriceObjet(o), [3, -7]));
  // dans le fichier : la flèche tournée vers la droite, en miroir, pointe vers la gauche
  const fleche = objet(F.forme('fleche', F.defauts('fleche')), 74, 88), miroir = { ...fleche, o: { ...fleche.o, miroir: { h: true } } };
  const traits = (e) => V.depuisPlan('portrait', G.composer({ orientation: 'portrait', objets: [e.o], stylos: STYLOS, genere_par: 'essai' }, new Map([[e.o.id, e.forme]])).resultat.plan.stylos).stylos[0].traits.flatMap((t) => t.points);
  const droite = traits(fleche).reduce((a, q) => (q[0] > a[0] ? q : a)), gauche = traits(miroir).reduce((a, q) => (q[0] < a[0] ? q : a));
  proche(droite[0] - 74, 74 - gauche[0], 1e-6, 'pointe en miroir'); proche(droite[1], gauche[1], 1e-6);
  // la boîte de l'objet ne change pas ; le clic se retrouve dans le repère de l'objet
  assert.deepEqual(G.boiteObjet(miroir.o, fleche.forme), G.boiteObjet(fleche.o, fleche.forme));
  const q = O.versObjet(G.appliquer(G.matriceObjet({ ...o, miroir: { h: true, v: true } }), p), { ...o, miroir: { h: true, v: true } });
  proche(q[0], 3, 1e-9); proche(q[1], 7, 1e-9);
  // le bouton Miroir (retourner) : un objet tourné de 30° donne son image exacte en miroir autour de son centre, à l'écran
  for (const [sens, image] of [['h', ([x, y]) => [2 * o.x - x, y]], ['v', ([x, y]) => [x, 2 * o.y - y]]]) {
    const r = { ...o, ...O.retourner(o, sens) }, a = G.appliquer(G.matriceObjet(r), p), b = image(G.appliquer(G.matriceObjet(o), p));
    proche(a[0], b[0], 1e-9, sens); proche(a[1], b[1], 1e-9, sens);
    assert.deepEqual(O.retourner(r, sens), { miroir: { [sens]: false }, angle: 30 }, 'deux fois : comme avant');
  }
});

/* ---------- Objets du projet ---------- */
essai('Objets : ce que garde le projet (JSON), leur forme, leur contrôle ; un remplissage déplacé ou tourné garde sa forme', () => {
  const o = { id: 9, nom: 'Remplissage', stylo: 2, cache: false, ...O.objet('remplissage', ZONE_COEUR, { remplissage: 'hachures', ecart: 2 }) };
  assert.equal(o.type, 'remplissage'); assert.equal(o.remplissage, 'hachures'); assert.equal(o.ecart, 2); assert.equal(o.angleHachures, 45); assert.equal(o.tour, false);
  const b = G.boite(o.polygones.map((points) => ({ points })));
  proche((b.x0 + b.x1) / 2, 0, 1e-3); proche((b.y0 + b.y1) / 2, 0, 1e-3);
  const relu = JSON.parse(JSON.stringify(o));
  assert.ok(O.valide(relu));
  const f = O.forme(relu, { largeur: POINTE }), direct = O.remplir(ZONE_COEUR, { remplissage: 'hachures', ecart: 2, largeur: POINTE });
  const lg = (traits) => traits.reduce((a, t) => a + longueur(t.points), 0);
  proche(lg(f.traits) / lg(direct), 1, 0.03, "longueur tracée"); // les hachures sont posées sur la grille du repère : une de plus ou de moins
  proche(f.l, b.x1 - b.x0, 0.01); proche(f.h, b.y1 - b.y0, 0.01);
  // la forme posée par sa matrice retombe sur le remplissage calculé dans le cadre (à la trame du retrait près)
  const pose = f.traits.map((t) => t.points.map((p) => G.appliquer(G.matriceObjet(relu), p)));
  assert.ok(pose.flat().every((p) => dedans(p, ZONE_COEUR)), "posée dans la zone");
  const g = O.objet('gomme', O.peindre([{ points: [[10, 10], [20, 10]], rayon: 2 }]));
  assert.deepEqual(Object.keys(g).sort(), ['angle', 'echelle', 'polygones', 'type', 'x', 'y']);
  assert.equal(O.forme(g).gomme, true);
  const m = O.objet('main', SIGNATURE.gestes.map((g) => O.lisserMain(g.tremble)));
  assert.ok(O.valide(JSON.parse(JSON.stringify(m))));
  assert.equal(O.forme(m).traits[0].points.length, m.traits[0].points.length);
  for (const mauvais of [{ type: 'remplissage' }, { type: 'remplissage', polygones: [[[0, 0], [1, 1]]] }, { type: 'gomme', polygones: [[[0, 0], [1, 'a'], [2, 2]]] }, { type: 'main', traits: [{ points: [] }] },
    { type: 'texte', polygones: [] }, { ...g, miroir: 'h' }, null])
    assert.equal(O.valide(mauvais), false, JSON.stringify(mauvais));
  assert.throws(() => O.objet('photo', []));
});

essai('traitsVus : objets cachés sautés, gomme appliquée, d’un remplissage seulement le bord ; largeur de chaque pointe', () => {
  const remp = outil(O.objet('remplissage', ZONE_COEUR)), gomme = outil(O.objet('gomme', O.peindre([{ points: [[74, 20], [74, 160]], rayon: 3 }])));
  const P = plateau(UN_COEUR, remp, objet(coeur(), 74, 88, { cache: true }), gomme);
  assert.equal(P.traits.filter((t) => t.largeur === 0).length, 2, 'le bord du remplissage, fin, coupé en deux par la gomme posée au-dessus');
  assert.ok(P.traits.filter((t) => t.largeur === POINTE).length >= 2, 'le cœur coupé par la gomme');
  // le remplissage, coupé lui aussi par la gomme, laisse passer la zone : un clic dans le cœur fuit par la coupure
  assert.equal(O.region(P.traits, [60, 85]).raison, 'ouverte');
});

/* ---------- Feuille de test d'un stylo (P10, StyloGeo.feuilleTest : le pointe s'y remplit avec StyloOutils.remplir) ---------- */
essai('Feuille de test : 6 valeurs autour de l’actuelle, dans les bornes de G.BORNES, croissantes ; l’appui jamais plus de 0,1 mm au-dessus du sien (ni de 0,1 mm contre la borne basse) ; la vitesse de la moitié au triple de la sienne ; l’accélération de 1 000 à 10 000', () => {
  assert.deepEqual(G.valeursTest('largeur', 0.5), [0.3, 0.4, 0.5, 0.6, 0.7, 0.8]);
  assert.deepEqual(G.valeursTest('appui', 0.1), [-0.05, 0, 0.05, 0.1, 0.15, 0.2]);
  assert.deepEqual(G.valeursTest('vitesse', 50), [25, 50, 75, 100, 125, 150]);
  assert.deepEqual(G.valeursTest('vitesse', 40), [20, 40, 60, 80, 100, 120]);
  assert.deepEqual(G.valeursTest('ecriture', 10), [4, 6, 8, 10, 12, 14]);
  for (const a of [500, 1500, 99999]) assert.deepEqual(G.valeursTest('acceleration', a), [1000, 1600, 2500, 4000, 6300, 10000]);
  // les ronds : du plus ralenti au moins ralenti, et en 6e « ne ralentit jamais » (0, C5)
  for (const c of [0, 300, 5000]) assert.deepEqual(G.valeursTest('courbe', c), [100, 200, 400, 800, 1600, 0]);
  for (const k of ['largeur', 'appui', 'vitesse', 'acceleration']) assert.deepEqual(G.TESTS[k].bornes, G.BORNES[k]);
  assert.ok(G.TESTS.acceleration.valeurs.every((v) => v >= G.BORNES.acceleration[0] && v <= G.BORNES.acceleration[1]));
  // contre une borne, l'actuelle va vers le bord ; hors bornes, ramenée dedans
  assert.deepEqual(G.valeursTest('vitesse', 350), [5, 74, 143, 212, 281, 350]);
  assert.deepEqual(G.valeursTest('appui', -0.2), [-0.2, -0.15, -0.1, -0.05, 0, 0.05]);
  assert.deepEqual(G.valeursTest('largeur', 99), G.valeursTest('largeur', 5));
  // toutes les valeurs d'un champ (au pas de son arrondi, et entre deux) : 6 distinctes, l'actuelle arrondie dedans
  const grilles = { largeur: [0.005, 0.1, 5], appui: [0.005, -0.2, 0.5], vitesse: [0.5, 5, 350], ecriture: [0.25, 2, 14] };
  for (const [t, [u, a, b]] of Object.entries(grilles)) {
    for (let x = a; x <= b + 1e-9; x += u) {
      const v = Math.round(x * 1000) / 1000, s = G.valeursTest(t, v), w = Math.round(v * G.TESTS[t].arrondi) / G.TESTS[t].arrondi;
      assert.ok(s.length === 6 && s.every((y, i) => y >= a - 1e-9 && y <= b + 1e-9 && (!i || y > s[i - 1])), `${t} ${v} : ${s}`);
      assert.ok(s.some((y) => Math.abs(y - w) < 1e-9), `${t} ${v} : ${w} absent de ${s}`);
      if (t === 'appui') assert.ok(s[5] <= Math.max(w + 0.1, 0.1) + 1e-9, `appui ${v} : ${s}`);
    }
  }
});

essai('Feuille de test : 6 essais numérotés de 1 à 6 dans une bande de 40 mm (vitesse : l’un sous l’autre, sur toute la largeur), un seul réglage change, un seul M2021', () => {
  const Z = G.ZONE, STYLO = { nom: 'Noir', couleur: '000000', profil: 'feutre_fin', ...G.PROFILS.feutre_fin }; // appui 0,1 (Z 99,90), 50 mm/s (F3000)
  // le décalage qui pose le motif m sur le trait t (mêmes points), ou null ; où est le numéro n (8 mm de haut) dans la feuille
  const decalage = (t, m) => {
    const d = [t.points[0][0] - m.points[0][0], t.points[0][1] - m.points[0][1]];
    return t.points.length === m.points.length && t.points.every((p, k) => Math.hypot(p[0] - m.points[k][0] - d[0], p[1] - m.points[k][1] - d[1]) < 1e-6) ? d : null;
  };
  const numero = (traits, n, h = 8) => {
    const m = G.formeTexte(String(n), { hauteur: h }).traits;
    for (const t of traits) {
      const d = decalage(t, m[0]);
      if (d && m.every((q) => traits.some((u) => { const e = decalage(u, q); return e && Math.hypot(e[0] - d[0], e[1] - d[1]) < 1e-6; }))) return d;
    }
    return null;
  };
  const ESSAI = ['appui', 'vitesse', 'acceleration', 'courbe', 'attente', 'levee'];
  for (const [test, actuelle] of [['largeur', 0.5], ['appui', 0.1], ['vitesse', 50], ['acceleration', 1500], ['courbe', 300], ['attente', 50], ['levee', 2], ['ecriture', 10]]) {
    const h = test === 'vitesse' ? 4.5 : 8; // la vitesse : six lignes de 6 mm, numérotées plus petit
    // un essai rapide : seulement dans les bandes entières à y ≥ 85 mm (B1), les deux du haut dans la zone d'origine
    if (G.RAPIDES.includes(test)) for (const bande of [2, 3, 9]) assert.throws(() => G.feuilleTest(test, actuelle, { bande }), /essai rapide sous y = 85 mm/, `${test}, bande ${bande}`);
    for (const bande of G.RAPIDES.includes(test) ? [0, 1] : [0, 2, 3, 9]) {
      const f = G.feuilleTest(test, actuelle, { bande }), k = Math.min(bande, 3), b = G.boite(f.traits), quoi = `${test}, bande ${bande}`;
      assert.equal(f.bandes, 4, 'la zone d’origine : 4 bandes');
      assert.deepEqual(f.valeurs, G.valeursTest(test, actuelle, test === 'vitesse' ? Math.sqrt(1500 * (Z.x1 - Z.x0 - 9 - G.CROISIERE)) : Infinity));
      assert.ok(b.x0 >= Z.x0 && b.x1 <= Z.x1 && b.y1 <= Z.y1 - k * G.BANDE && b.y0 >= Z.y1 - (k + 1) * G.BANDE, `${quoi} : hors de sa bande ${JSON.stringify(b)}`);
      // les numéros : de gauche à droite sur une rangée ; l'écriture en deux rangées (1 à 3 en haut) ; la vitesse de haut en
      // bas, sur une colonne à gauche
      const places = [1, 2, 3, 4, 5, 6].map((n) => numero(f.traits, n, h));
      assert.ok(places.every(Boolean), `${quoi} : numéros ${places}`);
      if (test === 'vitesse') places.forEach((p, i) => assert.ok(Math.abs(p[0] - places[0][0]) < 1e-6 && (!i || p[1] < places[i - 1][1]), `${quoi} : colonne ${JSON.stringify(places)}`));
      const rangees = test === 'ecriture' ? [places.slice(0, 3), places.slice(3)] : test === 'vitesse' ? [] : [places];
      for (const r of rangees) r.forEach((p, i) => assert.ok(Math.abs(p[1] - r[0][1]) < 1e-6 && (!i || p[0] > r[i - 1][0]), `${quoi} : rangée ${JSON.stringify(r)}`));
      if (test === 'ecriture') assert.ok(places[3][1] < places[0][1], 'les grands mots en bas');
      if (bande) continue;
      // un seul réglage change : un appui, une vitesse ou une accélération posé sur les traits de chaque essai (et sur eux
      // seuls) ; une pointe : le même carré, rempli plus ou moins serré (longueur × largeur à peu près la même) ; une
      // écriture : le mot à sa hauteur. Le zigzag porte aussi courbe 0 (pas de ralenti, C4), la même pour tous
      const cle = ESSAI.includes(test) ? test : null, marques = f.traits.filter((t) => ESSAI.some((x) => t[x] != null));
      assert.deepEqual([...new Set(marques.flatMap((t) => ESSAI.filter((x) => t[x] != null)))], cle ? [cle, ...(test === 'acceleration' ? ['courbe'] : [])] : []);
      if (test === 'acceleration') assert.ok(marques.every((t) => t.courbe === 0), 'zigzags sans ralenti');
      if (cle) assert.deepEqual([...new Set(marques.map((t) => t[cle]))], f.valeurs);
      const cw = (Z.x1 - Z.x0) / (test === 'ecriture' ? 3 : 6), essais = f.valeurs.map(() => []);
      const chiffres = new Set(places.flatMap((d, i) => f.traits.filter((t) => G.formeTexte(String(i + 1), { hauteur: h }).traits.some((q) => { const e = decalage(t, q); return e && Math.hypot(e[0] - d[0], e[1] - d[1]) < 1e-6; }))));
      for (const t of f.traits) if (!chiffres.has(t)) {
        const x = (G.boite([t]).x0 + G.boite([t]).x1) / 2, y = G.boite([t]).y1, col = Math.floor((x - Z.x0) / cw);
        // vitesse : l'essai sur la ligne de son numéro
        essais[test === 'vitesse' ? places.findIndex((p) => Math.abs(p[1] - y) < 1e-6) : test === 'ecriture' && y < places[3][1] + 8 ? col + 3 : col].push(t);
      }
      assert.ok(essais.every((e) => e.length) && [...chiffres].every((t) => ESSAI.every((x) => t[x] == null)), 'les numéros : les réglages du stylo');
      if (cle) essais.forEach((e, i) => assert.ok(e.every((t) => t[cle] === f.valeurs[i]), `essai ${i + 1} : tous ses traits à ${f.valeurs[i]}`));
      if (test === 'largeur') {
        const encre = essais.map((e) => e.reduce((a, t) => a + t.points.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - t.points[i][0], p[1] - t.points[i][1]), 0), 0));
        encre.forEach((l, i) => assert.ok(i === 0 || l < encre[i - 1], `de moins en moins d’encre : ${encre}`));
        const n = encre.map((l, i) => l * f.valeurs[i]);
        assert.ok(Math.max(...n) / Math.min(...n) < 1.15, `longueur × largeur : ${n}`);
        const cotes = essais.map((e) => { const q = G.boite(e); return [q.x1 - q.x0, q.y1 - q.y0]; });
        cotes.forEach(([l, h], i) => assert.ok(Math.abs(l - 14 + f.valeurs[i] - 0.2) < 0.05 && Math.abs(h - l) < 1e-6, `carré ${i + 1} : ${l} × ${h}`));
      }
      if (test === 'ecriture') essais.forEach((e, i) => { const q = G.boite(e); assert.ok(Math.abs(q.y1 - q.y0 - f.valeurs[i]) < 0.01, `mot ${i + 1} : ${q.y1 - q.y0} mm`); });
      if (test === 'vitesse') essais.forEach((e, i) => assert.ok(e.length === 1 && G.boite(e).x1 === Z.x1 && G.boite(e).x1 - G.boite(e).x0 > 120, `essai ${i + 1} : un trait jusqu’au bord de la zone`));
      if (test === 'acceleration') essais.forEach((e, i) => assert.ok(e.length === 1 && e[0].points.length === 9, `essai ${i + 1} : un zigzag`));
      // le fichier : un seul stylo, un seul M2021 ; l'appui de chaque essai en Z, sa vitesse en F, son accélération en M204
      // (les numéros : ceux du stylo)
      const g = G.fichier({ vignettes: false, stylos: [{ ...STYLO, traits: f.traits }] }).texte;
      assert.equal(g.match(/^M2021 /gm).length, 1);
      const poses = [...new Set([...g.matchAll(/^G1 Z(\d+\.\d+)/gm)].map((m) => m[1]).filter((z) => z < 101))].sort();
      const vitesses = [...new Set([...g.matchAll(/^G1 X\S+ Y\S+ F(\d+)$/gm)].map((m) => Number(m[1])))].sort((a, c) => a - c);
      const accelerations = [...new Set([...g.matchAll(/^M204 P(\d+) T\1$/gm)].map((m) => Number(m[1])))].sort((a, c) => a - c);
      assert.deepEqual(poses, test === 'appui' ? f.valeurs.map((v) => (100 - v).toFixed(2)).sort() : ['99.90']);
      // (sans StyloTemps, ici : pas de ronds ralentis ; tests/temps.mjs les vérifie)
      assert.deepEqual(vitesses, test === 'vitesse' ? f.valeurs.map((v) => v * 60) : [3000]);
      assert.deepEqual(accelerations, test === 'acceleration' ? [...f.valeurs, 1500].sort((a, c) => a - c) : [1500]);
      // l'attente (G4) et la levée (Z après le trait) d'un essai : les siennes, une fois par petit trait
      const attentes = [...g.matchAll(/^G4 P(\d+)$/gm)].map((m) => Number(m[1])), levees = [...new Set([...g.matchAll(/^G1 Z(\d+\.\d+)/gm)].map((m) => Number(m[1])).filter((z) => z >= 101))].sort((a, c) => a - c);
      assert.deepEqual([...new Set(attentes)].sort((a, c) => a - c), test === 'attente' ? f.valeurs.filter(Boolean) : []);
      if (test === 'attente') assert.equal(attentes.length, 3 * 5, 'trois petits traits par essai (le 1er sans attente)');
      assert.deepEqual(levees, test === 'levee' ? [...new Set([...f.valeurs, 2])].map((v) => 100 + v).sort((a, c) => a - c) : [102]);
      assert.equal((g.match(/^M204 P(?!1500 )/gm) || []).length, test === 'acceleration' ? 6 : 0, 'un M204 par zigzag, aucun ailleurs');
      assert.doesNotMatch(g, /^M20[13] /m, `${quoi} : ni M203 ni M201 (M2020 les règle, T187d)`);
      assert.ok(g.endsWith(test === 'vitesse' || test === 'acceleration' ? '\nM2022 H1\n' : '\nM2022\n'), `${quoi} : M2022 H1 pour un essai rapide (T187f)`);
    }
  }
  // une marge du haut de 100 mm : moins de bandes, jamais une bande hors de la zone
  const petite = G.zoneDe({ bords: 6, haut: 100 }), f = G.feuilleTest('appui', 0.1, { bande: 5, zone: petite }), b = G.boite(f.traits);
  assert.equal(f.bandes, Math.floor((petite.y1 - petite.y0) / G.BANDE));
  assert.ok(b.y0 >= petite.y0 && b.y1 <= petite.y1);
  // des marges des bords plus larges : rien hors de la zone ; le plus grand mot de l'écriture tient à droite de son numéro
  for (const bords of [15, 40]) {
    const zone = G.zoneDe({ bords, haut: 40 });
    for (const [test, actuelle] of [['largeur', 0.5], ['appui', 0.1], ['vitesse', 50], ['acceleration', 1500], ['courbe', 300], ['attente', 50], ['levee', 2], ['ecriture', 14]]) {
      const e = G.feuilleTest(test, actuelle, { zone }), q = G.boite(e.traits);
      assert.ok(q.x0 >= zone.x0 - 1e-6 && q.x1 <= zone.x1 + 1e-6, `${test}, marges de ${bords} mm : X ${q.x0} → ${q.x1}`);
      if (test === 'ecriture') assert.ok(e.valeurs[5] * G.formeTexte('abc', { hauteur: 1 }).l <= (zone.x1 - zone.x0) / 3 - 9.5 && e.valeurs[5] < 14, `marges de ${bords} mm : ${e.valeurs}`);
    }
  }
});

essai('Réglage complet (3.2) : deux feuilles de 4 bandes (vitesse, appui, pointe, levée ; accélération, ronds, attente, écriture), l’essai rapide dans la bande du haut, plus de feuilles si la zone a moins de bandes ; tout dans la zone et dans les limites de la machine', () => {
  assert.deepEqual(G.feuillesReglage(4), [['vitesse', 'appui', 'largeur', 'levee'], ['acceleration', 'courbe', 'attente', 'ecriture']]);
  assert.deepEqual(G.feuillesReglage(9), G.feuillesReglage(4));
  assert.deepEqual(G.feuillesReglage(2), [['vitesse', 'appui'], ['largeur', 'levee'], ['acceleration', 'courbe'], ['attente', 'ecriture']]);
  assert.deepEqual(G.feuillesReglage(1).length, 8);
  // sans les essais rapides (aucune bande assez haute, N5) : les six autres
  assert.deepEqual(G.feuillesReglage(4, G.RAPIDES), [['appui', 'largeur', 'levee'], ['courbe', 'attente', 'ecriture']]);
  assert.deepEqual(G.feuillesReglage(2, G.RAPIDES), [['appui', 'largeur'], ['levee'], ['courbe', 'attente'], ['ecriture']]);
  // un essai rapide est toujours le 1er de sa feuille : la bande du haut
  for (const n of [1, 2, 3, 4]) for (const f of G.feuillesReglage(n)) f.forEach((t, k) => assert.ok(!G.RAPIDES.includes(t) || k === 0, `${n} bandes : ${f}`));
  const actuelles = { appui: 0.1, largeur: 0.5, vitesse: 50, acceleration: 1500, courbe: 0, attente: 0, levee: 2, ecriture: 10 };
  // une marge du haut de plus de 85 mm : pas de bande entière à y ≥ 85 mm, le réglage est refusé
  assert.throws(() => G.feuilleReglage(G.feuillesReglage(2)[0], actuelles, { zone: G.zoneDe({ haut: 86 }) }), /essai rapide sous y = 85 mm/);
  for (const marges of [{}, { bords: 20, haut: 85 }]) {
    const zone = G.zoneDe(marges), bandes = Math.floor((zone.y1 - zone.y0) / G.BANDE);
    for (const tests of G.feuillesReglage(bandes)) {
      const f = G.feuilleReglage(tests, actuelles, { zone }), quoi = `${tests} (${JSON.stringify(marges)})`;
      assert.deepEqual(f.tests.map((x) => x.test), tests);
      f.tests.forEach((x, k) => {
        assert.deepEqual(x.valeurs, G.feuilleTest(x.test, actuelles[x.test], { bande: k, zone }).valeurs, quoi);
        assert.equal(x.actuelle, actuelles[x.test]);
      });
      // une bande par test, du haut vers le bas, sans se toucher
      const boites = f.tests.map((x, k) => G.boite(G.feuilleTest(x.test, actuelles[x.test], { bande: k, zone }).traits));
      boites.forEach((b, k) => assert.ok(b.x0 >= zone.x0 - 1e-9 && b.x1 <= zone.x1 + 1e-9 && b.y1 <= zone.y1 - k * G.BANDE && b.y0 >= zone.y1 - (k + 1) * G.BANDE, `${quoi}, bande ${k + 1} : ${JSON.stringify(b)}`));
      // le fichier : un M2021, tout dans la zone et dans les limites (Z 99,4 → 114 ; X/Y 350 mm/s ; Z 20 mm/s ; M204 500 → 10 000)
      const g = G.fichier({ vignettes: false, marges, stylos: [{ nom: 'Noir', couleur: '000000', profil: 'feutre_fin', ...G.PROFILS.feutre_fin, traits: f.traits }] }).texte;
      assert.equal(g.match(/^M2021 /gm).length, 1);
      for (const l of g.split('\n')) {
        const xy = /^G[01] X(\S+) Y(\S+)/.exec(l), z = /^G1 Z(\S+) F(\d+)$/.exec(l), fxy = /^G[01] X.* F(\d+)$/.exec(l), a = /^M204 P(\d+) T(\d+)$/.exec(l);
        if (xy) assert.ok(xy[1] >= zone.x0 && xy[1] <= zone.x1 && xy[2] >= zone.y0 && xy[2] <= zone.y1, `${quoi} : ${l}`);
        if (z) assert.ok(z[1] >= 99.4 && z[1] <= 114 && Number(z[2]) <= 1200, `${quoi} : ${l}`);
        if (fxy) assert.ok(Number(fxy[1]) <= 21000, `${quoi} : ${l}`);
        if (a) assert.ok(a[1] === a[2] && a[1] >= 500 && a[1] <= 10000, `${quoi} : ${l}`);
      }
    }
  }
  // jamais deux tests dans une même bande
  assert.throws(() => G.feuilleReglage(['appui', 'largeur', 'vitesse'], actuelles, { zone: G.zoneDe({ haut: 100 }) }), /3 tests pour 2 bandes/);
});

essai('Essais rapides (B1, contrat T187e) : jamais un trait de vitesse ou d’accélération sous y = 85 mm, quelles que soient les marges ; une bande trop basse est refusée', () => {
  const actuelles = { appui: 0.1, largeur: 0.5, vitesse: 350, acceleration: 1500, courbe: 0, attente: 0, levee: 2, ecriture: 10 };
  let essais = 0;
  for (let haut = 30; haut <= 100; haut += 5) {
    for (const bords of [5, 6, 20, 40]) {
      const zone = G.zoneDe({ bords, haut }), bandes = Math.floor((zone.y1 - zone.y0) / G.BANDE);
      for (const test of G.RAPIDES) {
        const permises = G.bandesPermises(test, zone);
        assert.deepEqual(permises, Array.from({ length: bandes }, (_, k) => k).filter((k) => zone.y1 - (k + 1) * G.BANDE >= 85), `${test}, marges ${bords}/${haut}`);
        for (let k = 0; k < bandes; k++) {
          if (!permises.includes(k)) { assert.throws(() => G.feuilleTest(test, actuelles[test], { bande: k, zone }), /essai rapide/); continue; }
          const traits = G.feuilleTest(test, actuelles[test], { bande: k, zone }).traits;
          assert.ok(G.boite(traits).y0 >= 85, `${test}, marges ${bords}/${haut}, bande ${k + 1} : y ${G.boite(traits).y0}`);
          essais++;
        }
      }
      // le réglage complet : sa feuille avec un essai rapide, ou le refus
      for (const tests of G.feuillesReglage(bandes)) {
        if (!G.RAPIDES.includes(tests[0])) continue;
        if (!G.bandesPermises(tests[0], zone).includes(0)) { assert.throws(() => G.feuilleReglage(tests, actuelles, { zone }), /essai rapide/); continue; }
        const f = G.feuilleReglage(tests, actuelles, { zone }), rapides = f.traits.filter((t) => t.vitesse != null || t.acceleration != null);
        assert.ok(rapides.length === 6 && rapides.every((t) => t.points.every((p) => p[1] >= 85)), `${tests}, marges ${bords}/${haut}`);
      }
    }
  }
  assert.ok(essais > 50, `${essais} feuilles d’essai rapide`);
});

/* ---------- Une zone de couleur dans une image ---------- */
essai('regionImage : la zone de couleur voisine autour du clic (un disque rouge cerclé de bleu sur du blanc)', () => {
  const w = 400, h = 300, rgba = new Uint8ClampedArray(4 * w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = Math.hypot(x + 0.5 - 200, y + 0.5 - 150), c = d < 80 ? [214, 40, 40] : d < 95 ? [31, 95, 191] : [252, 250, 245];
    rgba.set([...c, 255], 4 * (y * w + x));
  }
  const img = { w, h, rgba }, k = G.PHOTO_COTE / w;
  const r = O.regionImage(img, [0, 0]);
  assert.equal(r.polygones.length, 1);
  proche(r.aire / (Math.PI * (80 * k) ** 2), 1, 0.02, 'disque');
  const fond = O.regionImage(img, [-45, 30]);
  assert.equal(fond.polygones.length, 2, 'le fond, percé de l’anneau');
  const degrade = { w: 200, h: 100, gris: Uint8Array.from({ length: 200 * 100 }, (_, i) => Math.round((i % 200) * 255 / 199)) };
  const etroite = O.regionImage(degrade, [0, 0], { tolerance: 10 }).aire, large = O.regionImage(degrade, [0, 0], { tolerance: 30 }).aire;
  assert.ok(large > 2.5 * etroite && etroite > 0, `tolérance : ${etroite} → ${large}`);
  const gris = { w, h, gris: Uint8Array.from({ length: w * h }, (_, i) => (rgba[4 * i] + rgba[4 * i + 1] + rgba[4 * i + 2] > 600 ? 250 : 30)) };
  proche(O.regionImage(gris, [0, 0]).aire / (Math.PI * (95 * k) ** 2), 1, 0.02, 'image grise');
  assert.equal(O.regionImage(img, [60, 0]).raison, 'hors');
});

/* ---------- Durée : une feuille entière à 0,1 mm ---------- */
// la zone utile pleine, autour de 100 000 points (la moitié du plafond de l'imprimante) : en bas, une photo de 100 mm
// tracée quatre fois l'une sur l'autre (lignes ondulées à 45° et à −45°, 20 000 points de pointillisme, un trait continu
// de 20 000 points) ; en haut, deux rangées de cœurs de 22 mm et trois lignes d'écriture attachée
const CLICS = { coeur: [20, 133], autre: [47, 133], fond: [33.5, 168] };
function feuillePleine() {
  const el = [], w = 400, g = new Uint8Array(w * w);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) g[y * w + x] = Math.round(255 * (0.5 + 0.5 * Math.sin(x / 23) * Math.cos(y / 31)));
  for (const r of [{ mode: 'ondulees', angleHachures: 45 }, { mode: 'ondulees', angleHachures: -45 }, { mode: 'pointillisme', points: 20000 }, { mode: 'continu', points: 20000 }])
    el.push(objet(G.formePhoto({ w, h: w, gris: g }, r), 74, 62));
  for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) el.push(objet(coeur(22, 20), 20 + i * 27, 135 + j * 23));
  el.push(objet(G.formeTexte('Bonjour à tous, voici une feuille pleine\npour mesurer le remplissage intelligent\nde PrintForge, à 0,1 mm près.', { hauteur: 2.5, police: 'attachee' }), 74, 119));
  return el;
}
const PLEINE = plateau(...feuillePleine());
essai('Rapide : une feuille pleine à 0,1 mm, carte comprise, en moins de 300 ms ; un survol (carte gardée) bien moins', () => {
  const traits = PLEINE.traits.slice();
  assert.ok(nbPoints(traits) > 90000, `${nbPoints(traits)} points`);
  const [r, froid] = chrono(() => O.region(traits, CLICS.coeur));
  assert.equal(r.raison, null);
  const [, chaud] = chrono(() => O.region(traits, CLICS.autre));
  const [o, ouverte] = chrono(() => O.region(traits, CLICS.fond)); // le fond, qui fuit : la fuite est cherchée sur toute la feuille
  assert.equal(o.raison, 'ouverte');
  MESURES.push([`region, feuille pleine (${traits.length} traits, ${nbPoints(traits)} points), carte comprise`, froid], ['region, survol (carte gardée)', chaud], ['region, le fond (zone ouverte et sa fuite)', ouverte]);
  assert.ok(froid < 300, `${froid.toFixed(0)} ms`);
  assert.ok(chaud < 100, `${chaud.toFixed(0)} ms`);
});

/* ---------- Mesures et planches ---------- */
class Toile {
  constructor(w, h) { Object.assign(this, { w, h, rgb: new Float32Array(3 * w * h).fill(1) }); }
  // des traits (px) à l'encre hex, pointe de rayon r px ; une même encre ne fonce pas où elle repasse, deux encres se multiplient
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
      if (p.length === 1) capsule(p[0], p[0]);
      for (let i = 1; i < p.length; i++) {
        const n = Math.max(1, Math.ceil(dist(p[i], p[i - 1]) / 8));
        for (let k = 0; k < n; k++) capsule([p[i - 1][0] + (p[i][0] - p[i - 1][0]) * k / n, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k / n], [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * (k + 1) / n, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * (k + 1) / n]);
      }
    }
    for (let i = 0; i < w * h; i++) if (cov[i] > 0) for (let k = 0; k < 3; k++) this.rgb[3 * i + k] *= 1 - cov[i] * (1 - c[k]);
  }
  // des polygones (px, pair-impair) teintés : alpha de la couleur hex
  aplat(polys, hex, alpha) {
    const c = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    for (let y = 0; y < this.h; y++) {
      const yc = y + 0.5, xs = [];
      for (const p of polys) for (let i = 1; i < p.length; i++) { const [ax, ay] = p[i - 1], [bx, by] = p[i]; if ((ay > yc) !== (by > yc)) xs.push(ax + (yc - ay) * (bx - ax) / (by - ay)); }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x <= Math.min(this.w - 1, Math.floor(xs[k + 1] - 0.5)); x++)
        for (let j = 0; j < 3; j++) this.rgb[3 * (y * this.w + x) + j] = this.rgb[3 * (y * this.w + x) + j] * (1 - alpha) + c[j] * alpha;
    }
  }
  texte(chaine, cx, cy, hauteurPx, hex = '333333') {
    const f = G.formeTexte(chaine, { hauteur: 10, alignement: 'centre' }), k = hauteurPx / 10;
    this.encre(f.traits.map((t) => ({ points: t.points.map(([x, y]) => [cx + x * k, cy - y * k]) })), hex, Math.max(0.7, 0.09 * hauteurPx));
  }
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

console.log('\n    mesure                                                              durée');
for (const [quoi, ms, note] of MESURES) console.log(`    ${quoi.padEnd(66)} ${ms.toFixed(0).padStart(5)} ms${note ? '   ' + note : ''}`);

/* La durée dans un vrai fil de calcul, dans WebKit (le moteur de la fenêtre de PrintForge sur Mac) */
const banc = process.env.BANC || path.join(os.homedir(), 'Library/Application Support/fr.onedrop3d.gestion/banc-maquette');
if (fs.existsSync(path.join(banc, 'node_modules', 'playwright'))) {
  process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(banc, 'navigateurs');
  const { webkit } = createRequire(banc + '/')('playwright');
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'outils-'));
  for (const f of MODULES) fs.copyFileSync(path.join(ui, f), path.join(dossier, f));
  fs.writeFileSync(path.join(dossier, 'traits.json'), JSON.stringify(PLEINE.traits));
  fs.writeFileSync(path.join(dossier, 'fil.js'), `importScripts(${MODULES.map((f) => `'${f}'`).join(', ')});
onmessage = async () => {
  const traits = await (await fetch('traits.json')).json(), t = [], clics = ${JSON.stringify(CLICS)};
  for (let i = 0; i < 3; i++) { const a = performance.now(); StyloOutils.region(traits.slice(), clics.coeur); t.push(performance.now() - a); }
  StyloOutils.region(traits, clics.coeur);
  let a = performance.now(); StyloOutils.region(traits, clics.autre); const chaud = performance.now() - a; // la carte du même tableau est gardée
  a = performance.now(); StyloOutils.region(traits, clics.fond); const fond = performance.now() - a;
  postMessage({ froid: t, chaud, fond });
};`);
  fs.writeFileSync(path.join(dossier, 'index.html'), '<!doctype html><script>const f = new Worker("fil.js"); f.onmessage = (e) => { window.__r = e.data; }; f.postMessage(1);</script>');
  const port = await new Promise((ok) => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => ok(p)); }); });
  const serveur = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1', '--directory', dossier], { stdio: 'ignore' });
  try {
    for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${port}/index.html`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    const nav = await webkit.launch(), page = await nav.newPage();
    await page.goto(`http://127.0.0.1:${port}/index.html`);
    const r = await page.waitForFunction(() => window.__r, null, { timeout: 60000 }).then((h) => h.jsonValue());
    await nav.close();
    console.log(`    region dans un fil de calcul de WebKit, feuille pleine : ${r.froid.map((x) => x.toFixed(0)).join(', ')} ms (carte comprise) ; survol ${r.chaud.toFixed(0)} ms ; le fond (ouverte) ${r.fond.toFixed(0)} ms`);
    assert.ok(Math.min(...r.froid) < 300 && r.chaud < 100, `WebKit : ${r.froid}, ${r.chaud}`);
    resultats.push('WebKit');
    console.log('ok  Rapide aussi dans un fil de calcul de WebKit');
  } finally { serveur.kill(); fs.rmSync(dossier, { recursive: true, force: true }); }
} else console.log('    (banc Playwright absent : pas de mesure dans WebKit)');

const dossierPlanches = process.env.PLANCHES === '0' ? null : process.env.PLANCHES || path.join(os.homedir(), 'Desktop', 'Prusa Firmware', 'maquettes', 'printforge-atelier', 'outils');
if (dossierPlanches) {
  fs.mkdirSync(dossierPlanches, { recursive: true });
  const TITRE = 46, NOIR = '1A1A1A', ROUGE = 'D62828', BLEU = '1F5FBF';
  /* Une planche : des cases de « taille » px, « cols » par rangée. Chaque case : { titre, s (px par mm), centre (mm du
     cadre au milieu de la case), dessins: [{ traits (cadre, mm), couleur, largeur (mm) } | { aplat: polygones, couleur,
     alpha }], notes: lignes de texte sous le dessin }. */
  const planche = (nom, cases, { cols = 4, taille = 470 } = {}) => {
    const lignes = Math.ceil(cases.length / cols), toile = new Toile(cols * taille, lignes * (taille + TITRE));
    cases.forEach((c, i) => {
      const x0 = (i % cols) * taille, y0 = Math.floor(i / cols) * (taille + TITRE), t = new Toile(taille - 8, taille - 8);
      const px = ([x, y]) => [(taille - 8) / 2 + (x - c.centre[0]) * c.s, (taille - 8) / 2 - (y - c.centre[1]) * c.s];
      for (const d of c.dessins) {
        if (d.aplat) t.aplat(d.aplat.map((p) => p.map(px)), d.couleur, d.alpha);
        else t.encre(d.traits.map((tr) => ({ points: tr.points.map(px) })), d.couleur, Math.max(0.5, d.largeur * c.s / 2));
      }
      (c.notes || []).forEach((n, k) => t.texte(n, (taille - 8) / 2, taille - 8 - 14 - 22 * ((c.notes.length - 1) - k), 13, '444444'));
      for (let y = 0; y < t.h; y++) toile.rgb.set(t.rgb.subarray(3 * y * t.w, 3 * (y + 1) * t.w), 3 * ((y0 + TITRE + y) * toile.w + x0 + 4));
      toile.cadre(x0 + 2, y0 + 2, taille - 4, taille + TITRE - 4);
      toile.texte(c.titre, x0 + taille / 2, y0 + 24, Math.min(18, 18 * (taille - 30) / G.largeurTexte(c.titre, 18)));
    });
    fs.writeFileSync(path.join(dossierPlanches, nom), toile.png());
    console.log(`    planche : ${path.join(dossierPlanches, nom)}`);
  };
  const trait = (traits, couleur = NOIR, largeur = POINTE) => ({ traits, couleur, largeur });
  const remplissage = (zone, valeurs) => trait(O.remplir(zone, { largeur: POINTE, ...valeurs }), ROUGE);
  const ligneCoeur = [{ points: LIGNE_COEUR }];

  // 1. Un cœur rempli de quatre façons ; en dessous, la pointe du bas et le creux du haut de près (30 px par mm)
  const facons = [['Plein', { remplissage: 'plein' }], ['Hachures de 1,5 mm', { remplissage: 'hachures', ecart: 1.5 }], ['Hachures croisées de 2 mm', { remplissage: 'croisees', ecart: 2 }],
    ['Concentrique de 1,5 mm', { remplissage: 'concentrique', ecart: 1.5 }]];
  planche('coeur-4-facons.png', [
    ...facons.map(([titre, v]) => ({ titre, s: 6.5, centre: [74, 88], dessins: [trait(ligneCoeur), remplissage(ZONE_COEUR, v)] })),
    ...facons.map(([titre, v]) => ({ titre: titre + ', la pointe', s: 30, centre: [74, 64], dessins: [trait(ligneCoeur), remplissage(ZONE_COEUR, v)] })),
    ...facons.map(([titre, v]) => ({ titre: titre + ', le creux', s: 30, centre: [74, 106], dessins: [trait(ligneCoeur), remplissage(ZONE_COEUR, v)] })),
  ]);

  // 2. Les lettres « OD » de quatre polices au trait : chaque zone fermée trouvée d'un clic, remplie. Une grille de clics
  // (un par millimètre) ; un point déjà dans une zone vue n'est pas recliqué ; une même zone (même aire, au bit près :
  // la zone ne dépend pas du point cliqué dedans) n'est gardée qu'une fois
  const lettres = (police, h) => {
    const e = objet(G.formeTexte('OD', { hauteur: h, police }), 74, 90), P = plateau(e), b = G.boite(P.traits), zones = [], vues = [];
    for (let y = b.y0 + 0.5; y < b.y1; y += 1) for (let x = b.x0 + 0.5; x < b.x1; x += 1) {
      if (vues.some((z) => dedans([x, y], z.polygones))) continue;
      const r = O.region(P.traits, [x, y], { tolerance: 0.3 });
      if (!r.polygones.length || vues.some((z) => z.aire === r.aire)) continue;
      vues.push(r);
      if (r.raison === null && r.aire > 0.5) zones.push(r);
    }
    return { P, zones };
  };
  const casesLettres = [];
  for (const [police, nomPolice] of [['baton', 'Bâton'], ['classique', 'Classique'], ['gothique', 'Gothique'], ['moderne', 'Moderne']]) {
    const { P, zones } = lettres(police, 45);
    zones.sort((a, b) => b.aire - a.aire);
    casesLettres.push({ titre: `${nomPolice} : ${zones.length} zones fermées`, s: 4.2, centre: [74, 90], dessins: [trait(P.traits),
      ...zones.map((z, i) => trait(O.remplir(z.polygones, { largeur: POINTE, remplissage: i % 2 ? 'hachures' : 'plein', ecart: 1, angleHachures: i % 2 ? -45 : 45 }), i % 2 ? BLEU : ROUGE))] });
  }
  planche('lettres-OD.png', casesLettres, { cols: 2, taille: 560 });

  // 3. Une zone ouverte : la zone qui fuit en rouge pâle, l'ouverture cerclée, le message ; le même cœur avec un petit
  // jour, fermé par la tolérance ; de près, les deux
  const casesFuite = [], presFuite = [];
  for (const [trou, tol] of [[0.8, 1], [0.8, 0.4], [6, 1]]) {
    const { forme, milieu } = coeurOuvert(trou), P = plateau(objet(forme, 74, 88)), r = O.region(P.traits, [74, 80], { tolerance: tol });
    const dessins = [trait(P.traits)], notes = (O.message(r) || ['Zone fermée : remplie.'])[0];
    if (r.ouverte) {
      dessins.unshift({ aplat: r.polygones, couleur: 'F0A0A0', alpha: 0.45 });
      const anneau = Array.from({ length: 49 }, (_, k) => [r.fuite.point[0] + (r.fuite.largeur / 2 + 1.5) * Math.cos(k / 48 * 2 * Math.PI), r.fuite.point[1] + (r.fuite.largeur / 2 + 1.5) * Math.sin(k / 48 * 2 * Math.PI)]);
      dessins.push(trait([{ points: anneau }], 'E01010', 0.6));
    } else dessins.push(remplissage(r.polygones, { remplissage: 'plein' }));
    // le message, coupé en lignes de 42 lettres au plus
    const mots = notes.split(' '), lignesNote = [''];
    for (const m of mots) { if ((lignesNote[lignesNote.length - 1] + ' ' + m).length > 42) lignesNote.push(''); lignesNote[lignesNote.length - 1] = (lignesNote[lignesNote.length - 1] + ' ' + m).trim(); }
    const titre = `Trou de ${String(trou).replace('.', ',')} mm, tolérance ${String(tol).replace('.', ',')} mm`;
    casesFuite.push({ titre, s: 4.4, centre: [74, 76], dessins, notes: lignesNote });
    presFuite.push({ titre: titre + ', de près', s: trou > 2 ? 22 : 60, centre: [milieu[0] + 74, milieu[1] + 88], dessins });
  }
  planche('fuite.png', [...casesFuite, { titre: 'Aide', s: 1, centre: [0, 0], dessins: [], notes: ['Rouge pâle : la zone qui fuit,', 'à ne pas remplir.', 'Cercle rouge : l’ouverture', 'par où elle s’échappe.'] }, ...presFuite], { cols: 4, taille: 470 });

  // 4. La gomme : un dessin (cœur hachuré, texte, trois traits), une gomme passée en travers ; un trait bleu posé au-dessus
  const coeurG = objet(coeur(50, 46), 74, 100), zoneG = O.region(plateau(coeurG).traits, [74, 95]).polygones;
  const hachG = outil(O.objet('remplissage', zoneG, { remplissage: 'hachures', ecart: 1.2 }));
  const texteG = objet(G.formeTexte('PrintForge', { hauteur: 9 }), 74, 62);
  const lignesG = objet({ traits: [-1, 0, 1].map((k) => ({ points: [[-45, k * 6], [45, k * 6]] })), l: 90, h: 12 }, 74, 140);
  const gommeG = outil(O.objet('gomme', O.peindre([{ points: [[40, 150], [60, 120], [72, 100], [84, 80], [100, 55]], rayon: 4 }])));
  const dessusG = objet({ traits: [{ points: [[-50, -10], [50, 10]] }], l: 100, h: 20 }, 74, 95, { stylo: 3 });
  const tracer = (...el) => {
    const objets = el.map((e) => e.o), formes = new Map(el.map((e) => [e.o.id, e.forme]));
    const res = G.composer({ orientation: 'portrait', objets, stylos: STYLOS, genere_par: 'essai' }, formes).resultat;
    return V.depuisPlan('portrait', res.plan.stylos).stylos.map((s) => trait(s.traits, s.couleur, s.largeur));
  };
  const avant = tracer(coeurG, hachG, texteG, lignesG, dessusG), apres = tracer(coeurG, hachG, texteG, lignesG, gommeG, dessusG);
  const zoneGomme = { aplat: O.versCadre(gommeG.o.polygones, gommeG.o), couleur: 'B8C4D6', alpha: 0.5 };
  planche('gomme.png', [
    { titre: 'Avant', s: 3.2, centre: [74, 100], dessins: avant },
    { titre: 'La gomme (sous le trait bleu)', s: 3.2, centre: [74, 100], dessins: [zoneGomme, ...avant] },
    { titre: 'Après : le fichier tracé', s: 3.2, centre: [74, 100], dessins: apres },
    { titre: 'De près : coupé net', s: 14, centre: [72, 103], dessins: [{ ...zoneGomme, alpha: 0.25 }, ...apres] },
  ]);

  // 5. Une signature à main levée : ce que donne le pointeur, puis lissée (force 50 et 100) ; de près, le L et le paraphe
  const gestes = (force) => SIGNATURE.gestes.map((g) => O.lisserMain(g.tremble, { force }));
  const brut = SIGNATURE.gestes.map((g) => ({ points: g.tremble })), lisse50 = gestes(50), lisse100 = gestes(100);
  const bS = G.boite(SIGNATURE.gestes.map((g) => ({ points: g.propre }))), cS = [(bS.x0 + bS.x1) / 2, (bS.y0 + bS.y1) / 2], sS = 0.9 * 462 / (bS.x1 - bS.x0);
  const boucleL = SIGNATURE.gestes[0].propre.reduce((a, p) => (p[0] < a[0] ? p : a)); // le bout gauche du L, sa petite boucle
  planche('signature.png', [
    { titre: 'Ce que la main trace', s: sS, centre: cS, dessins: [trait(brut)] },
    { titre: 'Lissée, force 50', s: sS, centre: cS, dessins: [trait(lisse50)] },
    { titre: 'Lissée, force 100', s: sS, centre: cS, dessins: [trait(lisse100)] },
    { titre: 'Le dessin voulu', s: sS, centre: cS, dessins: [trait(SIGNATURE.gestes.map((g) => ({ points: g.propre })))] },
    { titre: 'De près : la boucle du L, avant (gris)', s: 16, centre: [boucleL[0] + 6, boucleL[1] + 3], dessins: [trait(brut, 'A8A8A8'), trait(lisse50)] },
    { titre: 'De près : l’angle du paraphe reste vif', s: 16, centre: [SIGNATURE.coins[0][0] - 9, SIGNATURE.coins[0][1] + 2], dessins: [trait(brut, 'A8A8A8'), trait(lisse50)] },
  ], { cols: 4 });

  // 6. Le miroir (bouton Miroir : StyloOutils.retourner), dans le fichier tracé : une flèche tournée de 20° et un mot, tels
  // quels, retournés gauche-droite, haut-bas, les deux : l'image à l'écran est retournée
  const casesMiroir = [[[], 'Tel quel'], [['h'], 'Miroir gauche-droite'], [['v'], 'Miroir haut-bas'], [['h', 'v'], 'Les deux']].map(([sens, titre]) => {
    const placer = (e) => { for (const x of sens) Object.assign(e.o, O.retourner(e.o, x)); return e; };
    const f = placer(objet(F.forme('fleche', { ...F.defauts('fleche') }), 74, 100, { angle: 20 })), t = placer(objet(G.formeTexte('Stylo', { hauteur: 12 }), 74, 70));
    return { titre, s: 3.6, centre: [74, 88], dessins: tracer(f, t) };
  });
  planche('miroir.png', casesMiroir);

  // 7. Le pinceau : une zone peinte, remplie de hachures avec son tour, et un cœur rempli par-dessus
  const peinte = O.peindre([{ points: [[30, 60], [50, 80], [74, 70], [100, 95], [118, 80]], rayon: 6 }, { points: [[60, 120], [90, 125]], rayon: 9 }]);
  planche('pinceau.png', [
    { titre: 'Les traces du pinceau', s: 3.2, centre: [74, 92], dessins: [{ aplat: peinte, couleur: 'F0A0A0', alpha: 0.5 }] },
    { titre: 'Remplies : hachures et tour', s: 3.2, centre: [74, 92], dessins: [remplissage(peinte, { remplissage: 'hachures', ecart: 1.2, tour: true })] },
    { titre: 'Remplies : plein', s: 3.2, centre: [74, 92], dessins: [remplissage(peinte, { remplissage: 'plein' })] },
    { titre: 'Plein, de près', s: 20, centre: [50, 80], dessins: [remplissage(peinte, { remplissage: 'plein' })] },
  ]);
}

console.log(`\n${resultats.length} essais réussis.`);
