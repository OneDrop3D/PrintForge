// Prédicteur de temps du tracé au stylo (ui/stylo-temps.js, et les lignes de temps de fichier() dans ui/stylo-geo.js),
// sans navigateur. Lancer : node tests/temps.mjs
// PLANCHE = dossier où écrire la planche des ronds (ronds-avant-apres.png : la vitesse le long des traits) ; sans lui, rien.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ici = path.dirname(fileURLToPath(import.meta.url)), ui = path.join(ici, '..', 'ui');
for (const f of ['stylo-police.js', 'stylo-geo.js', 'stylo-temps.js']) vm.runInThisContext(fs.readFileSync(path.join(ui, f), 'utf8'), { filename: f });
const G = globalThis.StyloGeo, T = globalThis.StyloTemps;

const resultats = [];
function essai(nom, f) { f(); resultats.push(nom); console.log('ok  ' + nom); }
const proche = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b} (à ${e} près)`);
const VITESSES = { vitesse: 50, trajet: 150, z: 20 };
const trapeze = (l, v, a) => (l >= v * v / a ? l / v + v / a : 2 * Math.sqrt(l / a)); // départ et arrivée à l'arrêt
// la durée d'avant : longueur ÷ vitesse, sans accélération
function naive(plan) {
  let t = 0;
  for (const s of plan.stylos) {
    let z = 114;
    for (const m of s.mouvements) {
      if (m.attente) t += m.attente / 1000;
      else if (m.z != null) { t += Math.abs(m.z - z) / s.z; z = m.z; }
      else t += Math.hypot(m.a[0] - m.de[0], m.a[1] - m.de[1]) / (m.trace ? s.vitesse : s.trajet);
    }
  }
  return t;
}
const tracer = (traits, profil = 'feutre_fin', ronds = {}) => G.fichier({ vignettes: false, stylos: [{ nom: 'Noir', couleur: '000000', profil, ...G.PROFILS[profil], ...ronds, traits }] });
// un cercle (ou n tours) de rayon r autour de (cx ; cy), des segments de 0,3 mm environ
const cercle = (cx, cy, r, tours = 1) => { const n = Math.max(24, Math.ceil(2 * Math.PI * r * tours / 0.3)); return Array.from({ length: n + 1 }, (_, i) => [cx + r * Math.cos(2 * Math.PI * tours * i / n), cy + r * Math.sin(2 * Math.PI * tours * i / n)]); };
const spirale = (tours, r0, r1) => Array.from({ length: 400 * tours + 1 }, (_, i) => { const t = i / (400 * tours), a = 2 * Math.PI * tours * t, r = r0 + (r1 - r0) * t; return [74 + r * Math.cos(a), 88 + r * Math.sin(a)]; });
const vitesseMoyenne = (ms) => ms.reduce((x, m) => x + Math.hypot(m.a[0] - m.de[0], m.a[1] - m.de[1]), 0) / ms.reduce((x, m) => x + m.duree, 0);
const P = G.PROFILS, REFERENCE = { orientation: 'portrait', genere_par: 'OneDrop PrintForge 0.1.14', vignettes: false, stylos: [
  { nom: 'Noir', couleur: '000000', profil: 'feutre_fin', ...P.feutre_fin, traits: [{ points: [[40, 60], [100, 60], [100, 120], [40, 120], [40, 60]], ferme: true }] },
  { nom: 'Rouge', couleur: 'E53935', profil: 'bille', ...P.bille, traits: [{ points: [[100, 120], [40, 60]], ferme: false }] }] };
const MESURES = [];

essai('Un trait droit long : le trapèze de Marlin (1 500 mm/s², parti et arrivé à l’arrêt) ; un trait court : le triangle', () => {
  const long = [{ de: [0, 0], a: [120, 0], trace: true }];
  proche(T.minuter(long, VITESSES, 114), 120 / 50 + 50 / 1500);
  proche(long[0].duree, 120 / 50 + 50 / 1500);
  proche(T.minuter([{ de: [0, 0], a: [0.5, 0], trace: true }], VITESSES, 114), 2 * Math.sqrt(0.5 / 1500));
  // en Z : 20 mm/s, 1 000 mm/s² (M201 Z de la CORE One)
  proche(T.minuter([{ de: [0, 0], a: [0, 0], z: 102.1 }], VITESSES, 100), trapeze(2.1, 20, 1000));
  // une attente : ses millisecondes ; un mouvement sur place : rien
  proche(T.minuter([{ de: [0, 0], a: [0, 0], attente: 50 }, { de: [0, 0], a: [0, 0], trace: false }], VITESSES, 114), 0.05);
});

essai('Un trait coupé en 600 morceaux alignés dure autant qu’un seul : pas de ralentissement aux jonctions droites', () => {
  const morceaux = Array.from({ length: 600 }, (_, i) => ({ de: [i * 0.2, 0], a: [(i + 1) * 0.2, 0], trace: true }));
  proche(T.minuter(morceaux, VITESSES, 114), 120 / 50 + 50 / 1500, 1e-6);
});

essai('CoreXY : |vx| + |vy| ≤ 350 mm/s (la limite de la machine, plus un plafond du mode) ; un trajet à 300 mm/s va à 247 mm/s en diagonale', () => {
  const vite = { ...VITESSES, trajet: 300 };
  proche(T.minuter([{ de: [0, 0], a: [100, 0], trace: false }], vite, 114), trapeze(100, 300, 1500));
  proche(T.minuter([{ de: [0, 0], a: [100, 100], trace: false }], vite, 114), trapeze(Math.SQRT2 * 100, 350 / Math.SQRT2, 1500));
  // 150 mm/s en diagonale : plus freiné (106 + 106 < 350), comme le tracé à 50 mm/s
  proche(T.minuter([{ de: [0, 0], a: [100, 100], trace: false }], VITESSES, 114), trapeze(Math.SQRT2 * 100, 150, 1500));
  proche(T.minuter([{ de: [0, 0], a: [100, 100], trace: true }], VITESSES, 114), trapeze(Math.SQRT2 * 100, 50, 1500));
});

essai('Accélération du stylo (M204) : celle du stylo au lieu de 1 500 ; bornée par axe cartésien (M201 X et Y, T187g) : 10 000 tenus aussi en diagonale ; Z garde la sienne', () => {
  const v = { ...VITESSES, vitesse: 300 };
  proche(T.minuter([{ de: [0, 0], a: [120, 0], trace: true }], { ...v, acceleration: 6000 }, 114), trapeze(120, 300, 6000));
  proche(T.minuter([{ de: [0, 0], a: [120, 0], trace: true }], v, 114), trapeze(120, 300, 1500), 1e-12);
  proche(T.minuter([{ de: [0, 0], a: [100, 100], trace: true }], { ...v, acceleration: 10000 }, 114), trapeze(Math.SQRT2 * 100, 247.48737341529164, 10000));
  proche(T.minuter([{ de: [0, 0], a: [0, 0], z: 102.1 }], { ...v, acceleration: 10000 }, 100), trapeze(2.1, 20, 1000));
  proche(T.minuter([{ de: [0, 0], a: [0, 0], z: 102.1 }], { ...v, acceleration: 500 }, 100), trapeze(2.1, 20, 500), 1e-12);
});

essai('Angle droit : la vitesse de passage est celle de la déviation de jonction (0,01 mm), √(a·δ·s/(1 − s)) avec s = sin 45°', () => {
  const coin = [{ de: [0, 0], a: [60, 0], trace: true }, { de: [60, 0], a: [60, 60], trace: true }];
  T.minuter(coin, VITESSES, 114);
  const s = Math.SQRT1_2, vj = Math.sqrt(1500 * 0.01 * s / (1 - s)); // 6,0 mm/s
  const t = (v1) => (2 * 50 - v1) / 1500 + (60 - (2 * 2500 - v1 * v1) / 3000) / 50; // de 0 à 50, puis de 50 à v1
  proche(coin[0].duree, t(vj), 1e-9);
  proche(coin[1].duree, t(vj), 1e-9);
  // un demi-tour : arrêt complet (0,05 mm/s)
  const retour = [{ de: [0, 0], a: [60, 0], trace: true }, { de: [60, 0], a: [0, 0], trace: true }];
  T.minuter(retour, VITESSES, 114);
  proche(retour[0].duree, trapeze(60, 50, 1500), 1e-4);
});

essai('1 000 hachures courtes (5 mm, 1 mm d’écart) : la machine s’arrête presque à chaque pose ; bien plus long que la formule naïve', () => {
  const traits = [];
  for (let rang = 0; rang < 8; rang++) for (let i = 0; i < 125; i++) traits.push({ points: [[10 + i, 10 + 20 * rang], [10 + i, 15 + 20 * rang]] });
  const { plan } = tracer(traits), avant = naive(plan), apres = plan.duree;
  assert.equal(plan.stylos[0].mouvements.filter((m) => m.trace).length, 1000);
  // une hachure : entrée à la jonction Z → X/Y, sortie à la jonction X/Y → Z (l'accélération de Z borne le virage)
  const k = Math.SQRT1_2 / (1 - Math.SQRT1_2), v0 = Math.sqrt(1000 * Math.SQRT2 * 0.01 * k), v1 = Math.sqrt(1000 * 0.01 * k);
  const pic = Math.sqrt(1500 * 5 + (v0 * v0 + v1 * v1) / 2), attendu = (2 * 50 - v0 - v1) / 1500 + (5 - (2 * 2500 - v0 * v0 - v1 * v1) / 3000) / 50;
  assert.ok(pic > 50);
  const milieu = plan.stylos[0].mouvements.filter((m) => m.trace)[500];
  proche(milieu.duree, attendu, 1e-9);
  assert.ok(apres > avant * 1.15, `${apres} contre ${avant}`);
  MESURES.push(['1 000 hachures de 5 mm', avant, apres]);
});

essai('Une spirale (10 tours, segments de 0,3 mm) : la machine garde sa vitesse, presque la durée naïve', () => {
  const points = [];
  for (let t = 0, r = 5; r < 60; t += 0.3 / r) { r = 5 + 55 * t / (20 * Math.PI); points.push([74 + r * Math.cos(t), 88 + r * Math.sin(t)]); }
  const { plan } = tracer([{ points }]), avant = naive(plan), apres = plan.duree;
  assert.ok(apres > avant && apres < avant * 1.02, `${apres} contre ${avant}`);
  MESURES.push([`une spirale (${points.length} points)`, avant, apres]);
});

essai('Pointillisme (1 000 points, des hexagones de 0,5 mm de tour) : poser et lever dominent ; la formule naïve oublie les arrêts', () => {
  const r = 0.5 / 5.9, traits = [];
  for (let j = 0; j < 25; j++) for (let i = 0; i < 40; i++) traits.push({ points: Array.from({ length: 7 }, (_, k) => [10 + 2 * i + r * Math.cos(k * Math.PI / 3), 10 + 2 * j + r * Math.sin(k * Math.PI / 3)]), ferme: true });
  const { plan } = tracer(traits), avant = naive(plan), apres = plan.duree;
  assert.equal(plan.stylos[0].mouvements.filter((m) => m.z != null).length, 2000);
  assert.ok(apres > avant * 1.3, `${apres} contre ${avant}`);
  assert.ok(apres / 1000 > 2 * trapeze(2.1, 20, 1000), 'un point : au moins sa pose et sa levée');
  MESURES.push(['pointillisme, 1 000 points', avant, apres]);
});

essai('Dessin enchaîné contre premier dessin : même tracé, mêmes calages ; seule l’origine et la mesure du plateau (6 points) en plus', () => {
  const { plan } = G.fichier(REFERENCE), premier = T.estimer(plan), suite = T.estimer(plan, { premier: false });
  assert.equal(suite.origine, 0);
  proche(premier.total - suite.total, premier.origine, 1e-9);
  proche(premier.origine, 45 + 6 * 3 + trapeze(118, 20, 1000) + 0.01, 1e-9);
  assert.deepEqual(premier.parStylo, suite.parStylo);
  proche(premier.total, premier.trace + premier.deplacements + premier.poses + premier.calages + premier.origine, 1e-9);
  proche(premier.trace + premier.deplacements + premier.poses, plan.duree, 1e-9);
  proche(premier.parStylo.reduce((t, s) => t + s.trace, 0), plan.duree, 1e-9);
  assert.match(premier.hypotheses[1][0], /plateau : 6 points/);
  assert.match(suite.hypotheses[1][0], /enchaîné/);
  // la feuille entière : 9 points (essai du firmware, stylo_math_test.cpp « grille grossière »), 3 de plus
  const feuille = tracer([{ points: [[5, 0], [143, 210]] }]).plan;
  proche(T.estimer(feuille).origine - premier.origine, 3 * 3, 1e-9);
  MESURES.push(['exemple du contrat, enchaîné', naive(plan), suite.total], ['exemple du contrat, premier dessin', naive(plan), premier.total]);
});

essai('Chaque mode de calage : capteur (tout compté), à la main et par gravité (les trajets seuls, et le dire)', () => {
  const { plan } = G.fichier(REFERENCE), e = Object.fromEntries(['capteur', 'main', 'gravite'].map((c) => [c, T.estimer(plan, { calage: c })]));
  assert.ok(e.capteur.calages > e.main.calages && e.main.calages > e.gravite.calages, JSON.stringify([e.capteur.calages, e.main.calages, e.gravite.calages]));
  assert.ok(e.capteur.parStylo.every((s) => s.calage > 30 && s.calage < 90), 'capteur : une trentaine de secondes à une minute et demie par stylo');
  assert.equal(T.estimer(plan, { calage: 'inconnu' }).calage, 'capteur');
  // une pointe fine (20 g) : l'approche surveillée descend à 1,8 mm/s au lieu de 7,8
  const fine = T.estimer({ ...plan, stylos: plan.stylos.map((s) => ({ ...s, pression: 20 })) });
  assert.ok(fine.calages > e.capteur.calages + 2 * 10, `${fine.calages} contre ${e.capteur.calages}`);
  // les textes, en français et en anglais
  assert.deepEqual(T.texte(e.capteur), [`≈ ${T.duree(e.capteur.total)} : tracé ${T.duree(plan.duree)}, calages ${T.duree(e.capteur.calages)}, origine et plateau ${T.duree(e.capteur.origine)}`,
    '+ vos 2 changements de stylo']);
  assert.match(T.texte(e.main)[1], /^\+ vos 2 changements de stylo et leur calage à la main$/);
  assert.match(T.texte(e.gravite, 'en')[1], /^\+ your 2 pen changes and their gravity calibration$/);
  assert.match(T.texte(T.estimer(plan, { premier: false }), 'en')[0], /^≈ .+: drawing .+, calibration [^,]+$/);
  for (const c of ['capteur', 'main', 'gravite']) assert.ok(e[c].hypotheses.every((h) => h.length === 2 && h.every((s) => typeof s === 'string' && s)), c);
  assert.match(e.main.hypotheses[2][0], /à la main/);
  assert.match(e.gravite.hypotheses[2][1], /Gravity/);
  // un stylo dont tous les traits sont trop courts : rien à tracer, mais son M2021 reste (et son calage)
  const vide = G.fichier({ vignettes: false, stylos: [{ nom: 'A', couleur: '000000', profil: 'feutre_fin', traits: [{ points: [[10, 10], [10.1, 10]] }] },
    { nom: 'B', couleur: 'E53935', profil: 'bille', traits: [{ points: [[20, 20], [60, 20]] }] }] });
  const ev = T.estimer(vide.plan);
  assert.ok(ev.parStylo[0].trace === 0 && ev.parStylo[0].calage > 0 && /^M2021 S1 /m.test(vide.texte));
  // le toucher de la feuille (M2021 X Y, T176) : 5 s de plus par stylo qui a un premier point, par le capteur seulement
  const sansXY = { ...plan, stylos: plan.stylos.map((s) => ({ ...s, mouvements: [] })) };
  proche(e.capteur.parStylo[0].calage - T.estimer(sansXY).parStylo[0].calage, 5, 1e-9);
  proche(e.main.parStylo[0].calage, T.estimer(sansXY, { calage: 'main' }).parStylo[0].calage, 1e-9);
  // un seul stylo : « la pose de votre stylo »
  assert.deepEqual(T.texte(T.estimer(tracer([{ points: [[10, 10], [20, 10]] }]).plan)).slice(1), ['+ la pose de votre stylo']);
  // facteurs : de quoi caler l'estimation sur une vraie séance
  const cale = T.estimer(plan, { facteurs: { calages: 2, trace: 0.5 } });
  proche(cale.calages, 2 * e.capteur.calages, 1e-9);
  proche(cale.trace, 0.5 * e.capteur.trace, 1e-9);
});

essai('Fichier : la durée du tracé est réelle ; R d’avant chaque M2021 compte le calage qui vient ; l’en-tête, la séance entière', () => {
  const { texte, plan } = G.fichier(REFERENCE), e = T.estimer(plan), l = texte.split('\n');
  proche(plan.duree, plan.stylos.reduce((t, s) => t + s.mouvements.reduce((u, m) => u + m.duree, 0), 0), 1e-9);
  assert.ok(plan.duree > naive(plan) && plan.duree < naive(plan) * 1.1, `${plan.duree} contre ${naive(plan)}`); // de longs traits : peu d'écart
  assert.ok(l.includes(`; estimated printing time (normal mode) = ${G.dureeSlicer(e.total)}`));
  const R = (i) => Number(/R(\d+)$/.exec(l[l.findIndex((x) => x.startsWith(`M2021 S${i}`)) - 1])[1]);
  assert.equal(R(1), Math.ceil((plan.duree + e.parStylo[0].calage + e.parStylo[1].calage) / 60));
  assert.equal(R(2), Math.ceil((plan.stylos[1].duree + e.parStylo[1].calage) / 60));
  // juste après chaque M2021 : le même P, et le reste sans le calage qui vient d'être fait
  const apres = (i) => /^M73 P(\d+) R(\d+)$/.exec(l[l.findIndex((x) => x.startsWith(`M2021 S${i}`)) + 2]); // + 1 : le M204 du stylo
  assert.deepEqual([apres(1)[1], Number(apres(1)[2])], ['0', Math.ceil((plan.duree + e.parStylo[1].calage) / 60)]);
  assert.deepEqual([apres(2)[1], Number(apres(2)[2])], ['74', Math.ceil(plan.stylos[1].duree / 60)]);
  assert.equal(l.at(-3), 'M73 P100 R0');
  // un long tracé : le reste baisse au fil des M73
  const traits = Array.from({ length: 40 }, (_, i) => ({ points: [[10, 10 + i * 4], [130, 10 + i * 4]] }));
  const restes = [...tracer(traits).texte.matchAll(/^M73 P\d+ R(\d+)$/gm)].map((m) => Number(m[1]));
  restes.slice(1).forEach((r, i) => assert.ok(r <= restes[i], restes.join(' ')));
  assert.equal(restes.at(-1), 0);
});

essai('Feuille de test, vitesse (3.4) : chaque essai, un trait sur toute la largeur de la zone, atteint sa vitesse et la garde 40 mm au moins, à l’accélération du stylo', () => {
  const longueur = (t) => t.points.slice(1).reduce((x, p, i) => x + Math.hypot(p[0] - t.points[i][0], p[1] - t.points[i][1]), 0);
  for (const zone of [G.ZONE, G.zoneDe({ bords: 40, haut: 40 })]) {
    for (const [actuelle, a] of [[50, 1500], [350, 1500], [200, 500], [350, 10000], [5, 1500]]) {
      const f = G.feuilleTest('vitesse', actuelle, { zone, acceleration: a }), quoi = `${actuelle} mm/s, ${a} mm/s², zone de ${zone.x1 - zone.x0} mm`;
      const essais = f.traits.filter((t) => t.vitesse != null);
      assert.deepEqual(essais.map((t) => t.vitesse), f.valeurs, quoi);
      assert.ok(f.valeurs.every((v, i) => !i || v > f.valeurs[i - 1]), quoi);
      for (const t of essais) {
        const v = t.vitesse, l = longueur(t), pas = { vitesse: v, trajet: 150, z: 20, acceleration: a };
        assert.ok(t.points.every((p) => p[0] >= zone.x0 && p[0] <= zone.x1 + 1e-9 && p[1] === t.points[0][1]), `${quoi} : un trait droit dans la zone`);
        // de l'arrêt à l'arrêt : v²/a pour prendre et perdre la vitesse, puis 40 mm (CROISIERE) à la garder
        assert.ok(l - v * v / a >= G.CROISIERE - 1e-9, `${quoi} : ${v} mm/s sur ${l} mm`);
        // le planificateur le confirme : visé 2 % moins vite, le trait dure plus longtemps (sans palier, il durerait autant)
        const t1 = T.minuter([{ de: t.points[0], a: t.points.at(-1), trace: true }], pas, 114);
        const t2 = T.minuter([{ de: t.points[0], a: t.points.at(-1), trace: true }], { ...pas, vitesse: 0.98 * v }, 114);
        assert.ok(t2 > t1 + 1e-6, `${quoi} : ${v} mm/s pas atteints (${t1} s, ${t2} s)`);
      }
      // le plafond : ce qu'un trait de cette zone atteint et garde ; le 6e essai seul peut y être ramené
      assert.ok(f.valeurs[5] <= Math.sqrt(a * (longueur(essais[0]) - G.CROISIERE)) + 1e-9, `${quoi} : ${f.valeurs}`);
      // dans le fichier : chaque essai à sa vitesse (F), l'accélération du stylo juste après le M2021
      const { texte } = G.fichier({ vignettes: false, stylos: [{ nom: 'x', couleur: '000000', profil: 'feutre_fin', acceleration: a, traits: f.traits }] });
      assert.deepEqual([...texte.matchAll(/^M204 P(\d+) T(\d+)$/gm)].map((m) => [Number(m[1]), Number(m[2])]), [[a, a]], quoi);
      assert.doesNotMatch(texte, /^M20[13] /m, `${quoi} : ni M203 ni M201 (M2020 les règle, T187d)`);
      assert.ok(texte.endsWith('\nM2022 H1\n'), `${quoi} : M2022 H1 (T187f)`);
      // F modal : un G1 qui ne le redit pas garde celui d'avant (F1200 de la pose vaut 20 mm/s)
      let F = 0;
      const fs = new Set();
      for (const x of texte.split('\n')) { const m = /^G[01] .*F(\d+)$/.exec(x); if (m) F = Number(m[1]); if (/^G1 X/.test(x)) fs.add(F); }
      for (const v of f.valeurs) assert.ok(fs.has(v * 60), `${quoi} : F${v * 60}`);
    }
  }
  // avec un stylo plus lent à accélérer, la feuille essaie moins vite
  assert.ok(G.feuilleTest('vitesse', 350, { acceleration: 500 }).valeurs[5] < G.feuilleTest('vitesse', 350, { acceleration: 1500 }).valeurs[5]);
});

essai('Feuille de test, accélération (3.4) : de 1 000 à 10 000 mm/s², un zigzag par essai à la vitesse du stylo, son M204 avant son tracé, celle du stylo ensuite', () => {
  const f = G.feuilleTest('acceleration', 1500);
  assert.deepEqual(f.valeurs, [1000, 1600, 2500, 4000, 6300, 10000]);
  const zigzags = f.traits.filter((t) => t.acceleration != null);
  assert.deepEqual(zigzags.map((t) => t.acceleration), f.valeurs);
  for (const t of zigzags) {
    const ys = t.points.map((p) => p[1]);
    proche(Math.max(...ys) - Math.min(...ys), 9, 1e-9);
    assert.equal(t.points.length, 9, 'huit segments, sept angles vifs');
  }
  const { texte, plan } = G.fichier({ vignettes: false, stylos: [{ nom: 'x', couleur: '000000', profil: 'feutre_fin', traits: f.traits }] });
  // M204 : celle du stylo après le M2021, puis avant chaque zigzag la sienne, et celle du stylo pour les numéros
  const l = texte.split('\n'), m204 = l.filter((x) => x.startsWith('M204 '));
  assert.equal(m204[0], 'M204 P1500 T1500');
  assert.deepEqual([...new Set(m204.map((x) => Number(/P(\d+)/.exec(x)[1])))].sort((a, b) => a - b), [1000, 1500, 1600, 2500, 4000, 6300, 10000]);
  // chaque zigzag : son M204 juste après sa pose, avant ses 8 segments tracés, à la vitesse du stylo (50 mm/s, F3000) ; celle
  // du stylo rendue juste après le dernier, avant la levée et le trajet (S1)
  for (const v of f.valeurs) {
    const i = l.indexOf(`M204 P${v} T${v}`);
    assert.ok(/^G1 Z99\.90 F1200$/.test(l[i - 1]) && l.slice(i + 1, i + 9).every((x) => /^G1 X\S+ Y\S+( F3000)?$/.test(x)) && l[i + 9] === 'M204 P1500 T1500' && /^G1 Z102\.00/.test(l[i + 10]),
      `zigzag à ${v} : ${l.slice(i - 1, i + 11).join(' | ')}`);
  }
  // à la vitesse du stylo, sans ralenti dans ses angles, même pour une bille (courbe 300 d'office, C4)
  for (const [profil, vitesse] of [['bille', 150], ['pointe_fine', 40], ['feutre_fin', 300]]) {
    const ms = G.fichier({ vignettes: false, stylos: [{ nom: 'x', couleur: '000000', profil, vitesse, traits: f.traits }] }).plan.stylos[0].mouvements;
    ms.forEach((m, k) => { if (m.acceleration && f.valeurs.includes(m.acceleration)) assert.ok(ms.slice(k + 1, k + 9).every((x) => x.trace && x.vitesse == null), `${profil} : zigzag à ${m.acceleration} ralenti`); });
  }
  // le temps suit : un zigzag plus brusque dure moins longtemps
  const duree = (v) => { const ms = plan.stylos[0].mouvements, k = ms.findIndex((m) => m.acceleration === v); let d = 0; for (let j = k + 1; ms[j] && ms[j].trace; j++) d += ms[j].duree; return d; };
  f.valeurs.slice(1).forEach((v, i) => assert.ok(duree(v) < duree(f.valeurs[i]), `${duree(v)} s à ${v}, ${duree(f.valeurs[i])} s à ${f.valeurs[i]}`));
});

essai('Réglage complet (3.2), 2e feuille : ronds plus ou moins ralentis (courbe), attente à la pose (G4), levée (Z après chaque petit trait)', () => {
  const STYLO = { nom: 'Noir', couleur: '000000', profil: 'feutre_fin', ...G.PROFILS.feutre_fin };
  const plan = (traits) => G.fichier({ vignettes: false, stylos: [{ ...STYLO, traits }] });
  // ronds : plus la courbe est petite, plus la spirale est ralentie (sa vitesse la plus basse, son temps)
  const f = G.feuilleTest('courbe', 300), spirales = f.traits.filter((t) => t.courbe != null);
  // le 6e : 0, « ne ralentit jamais » (C5), la spirale tracée sans ralenti, à la vitesse du stylo
  assert.deepEqual(spirales.map((t) => t.courbe), [100, 200, 400, 800, 1600, 0]);
  assert.ok(plan([spirales[5]]).plan.stylos[0].mouvements.filter((m) => m.trace).every((m) => m.vitesse == null), 'courbe 0 : jamais ralentie');
  const minis = spirales.map((t) => Math.min(...plan([t]).plan.stylos[0].mouvements.filter((m) => m.trace).map((m) => m.vitesse ?? 50)));
  minis.slice(1).forEach((v, i) => assert.ok(v >= minis[i], `vitesses les plus basses : ${minis}`));
  assert.ok(minis[0] < minis[5], `${minis}`);
  // une courbe hors bornes : celles de StyloTemps (0 → 5 000)
  const rond = (courbe) => plan([{ ...spirales[0], courbe }]).texte;
  assert.equal(rond(99999), rond(5000));
  // attente : G4 P<ms> juste après chaque pose de l'essai, bornée 0 → 500 ; la levée : Z 100 + levée juste après le trait, bornée 1 → 10
  const trait = (plus) => [{ points: [[20, 20], [20, 28]], ...plus }];
  assert.match(plan(trait({ attente: 120 })).texte, /^G1 Z99\.90 F1200\nG4 P120\nG1 X20\.00 Y28\.00 F3000$/m);
  assert.match(plan(trait({ attente: 9999 })).texte, /^G4 P500$/m);
  assert.doesNotMatch(plan(trait({ attente: 0 })).texte, /^G4 /m);
  assert.match(plan(trait({ levee: 1.5 })).texte, /^G1 X20\.00 Y28\.00 F3000\nG1 Z101\.50 F1200$/m);
  assert.match(plan(trait({ levee: 0 })).texte, /^G1 Z101\.00 F1200$/m);
  assert.match(plan(trait({ levee: 99 })).texte, /^G1 Z110\.00 F1200$/m);
});

essai('Les ronds, réglages : le schéma du §4 (avancé, deux langues), les valeurs d’origine de chaque type, bornées', () => {
  assert.deepEqual(T.REGLAGES.map((r) => r.id), ['courbe', 'coupeTours', 'coupeLongueur']);
  for (const r of T.REGLAGES) {
    assert.ok(r.type === 'nombre' && r.niveau === 'avance' && r.min <= r.defaut && r.defaut <= r.max && r.pas > 0 && r.unite, r.id);
    assert.ok([r.nom, r.aide].every((x) => x.length === 2 && x.every((t) => typeof t === 'string' && t)), r.id);
  }
  assert.deepEqual(T.valeurs({ profil: 'bille' }), { courbe: 300, coupeTours: 360, coupeLongueur: 0 });
  assert.deepEqual(T.valeurs({ profil: 'pointe_fine' }), { courbe: 300, coupeTours: 0, coupeLongueur: 0 });
  for (const type of ['feutre_fin', 'feutre_large', 'marqueur', 'crayon', 'personnalise']) assert.deepEqual(T.valeurs({ profil: type }), { courbe: 0, coupeTours: 0, coupeLongueur: 0 }, type);
  assert.deepEqual(T.valeurs({ profil: 'bille', courbe: 99999, coupeTours: '', coupeLongueur: -3 }), { courbe: 5000, coupeTours: 360, coupeLongueur: 0 });
});

essai('Ralentir dans les courbes (bille, 300 mm/s²) : un rond de 5 mm à 25 mm/s, un de 50 mm à la vitesse du stylo ; le droit jamais', () => {
  const petit = tracer([{ points: cercle(70, 80, 2.5), ferme: true }], 'bille'), grand = tracer([{ points: cercle(70, 80, 25), ferme: true }], 'bille');
  const p = petit.plan.stylos[0].mouvements.filter((m) => m.trace), g = grand.plan.stylos[0].mouvements.filter((m) => m.trace);
  assert.ok(p.every((m) => m.vitesse === 25), '√(300 × 2,5) = 27 : le palier de 25');
  assert.match(petit.texte, /^G1 X[\d.]+ Y[\d.]+ F1500$/m);
  proche(vitesseMoyenne(p), 25, 1); // atteinte : la machine tient 25 mm/s le long du rond
  assert.ok(g.every((m) => m.vitesse == null) && !/F1500/.test(grand.texte), '√(300 × 25) = 87 : la vitesse du stylo (40)');
  proche(vitesseMoyenne(g), 40, 0.5);
  // sans ralenti (0), le petit rond va à 40 ; une ligne droite n'est jamais ralentie ; jamais sous 5 mm/s
  assert.ok(tracer([{ points: cercle(70, 80, 2.5), ferme: true }], 'bille', { courbe: 0 }).plan.stylos[0].mouvements.every((m) => m.vitesse == null));
  assert.equal(T.vitesses([[0, 0], [10, 0], [20, 0], [30, 0]], 300, 40), null);
  assert.deepEqual([...new Set(T.vitesses(cercle(0, 0, 0.05), 300, 40))], [5]);
  // les vitesses vont par paliers de 5 mm/s : peu de F dans le fichier
  const texte = tracer(G.formeTexte('Bonjour la mer', { hauteur: 8 }).traits.map((t) => ({ ...t, points: t.points.map(([x, y]) => [x + 74, y + 88]) })), 'bille').texte;
  assert.ok([...texte.matchAll(/ F(\d+)$/gm)].every((m) => Number(m[1]) % 300 === 0));
  // le temps les compte : le petit rond prend plus de temps ralenti
  const traceDe = (f) => f.plan.stylos[0].mouvements.filter((m) => m.trace).reduce((t, m) => t + m.duree, 0);
  assert.ok(traceDe(petit) > traceDe(tracer([{ points: cercle(70, 80, 2.5), ferme: true }], 'bille', { courbe: 0 })) * 1.4);
});

essai('Couper les longs ronds (bille, à chaque tour) : une spirale en morceaux qui se recouvrent de 1 mm ; un rond d’un tour, un zigzag, des lettres jamais', () => {
  const { plan } = tracer([{ points: spirale(5, 10, 40) }], 'bille'), m = plan.stylos[0].mouvements;
  const poses = m.filter((x) => x.z != null && !x.leve).length, avant = tracer([{ points: spirale(5, 10, 40) }], 'bille', { coupeTours: 0 }).plan;
  assert.equal(poses, 5, '5 tours : 5 morceaux (le reste de la fin, 3 mm, ne fait pas un morceau de plus)');
  // chaque reprise : le stylo revient 1 mm en arrière, sur le trait déjà fait
  const reprises = m.filter((x) => x.reprise);
  assert.equal(reprises.length, 4);
  reprises.forEach((x) => proche(Math.hypot(x.a[0] - x.de[0], x.a[1] - x.de[1]), 1, 0.05));
  proche(plan.longueur, avant.longueur + 4 * 1, 0.05); // 4 reprises de 1 mm
  assert.ok(plan.duree > avant.duree, 'les levées et les reprises sont comptées');
  // un rond d'un seul tour : un morceau ; un zigzag qui tourne autant à gauche qu'à droite : un morceau
  assert.equal(tracer([{ points: cercle(70, 80, 20), ferme: true }], 'bille').plan.stylos[0].mouvements.filter((x) => x.z != null && !x.leve).length, 1);
  const zigzag = Array.from({ length: 400 }, (_, i) => [10 + i * 0.3, 50 + (i % 2) * 0.3]);
  assert.equal(T.couper([{ points: zigzag }], 360, 0).length, 1);
  // de petites boucles (2 mm de rayon, 12 tours, 150 mm) : coupées seulement après 30 mm de morceau ; des lettres, jamais
  const boucles = T.couper([{ points: cercle(50, 50, 2, 12) }], 360, 0);
  assert.ok(boucles.length > 1 && boucles.slice(1).every((t) => t.reprise));
  assert.ok(boucles.slice(0, -1).every((t) => t.points.reduce((a, p, i) => a + (i ? Math.hypot(p[0] - t.points[i - 1][0], p[1] - t.points[i - 1][1]) : 0), 0) >= 30));
  const lettres = G.formeTexte('Le bateau des hublots', { hauteur: 14 }).traits;
  assert.equal(T.couper(lettres, 360, 0).length, lettres.length);
  // par la longueur aussi, si on le demande ; un feutre fin ne coupe rien
  assert.equal(T.couper([{ points: [[0, 0], [50, 0], [100, 0], [150, 0]] }], 0, 40).length, 3);
  assert.equal(tracer([{ points: spirale(5, 10, 40) }]).plan.stylos[0].mouvements.filter((x) => x.z != null && !x.leve).length, 1);
});

essai('Durées lisibles : à la seconde sous une minute, à 10 s sous une heure, à la minute au-delà', () => {
  assert.deepEqual([0, 9.4, 59.4, 60, 380, 384, 3594, 3600, 3725].map(T.duree), ['0 s', '9 s', '59 s', '1 min', '6 min 20 s', '6 min 20 s', '59 min 50 s', '1 h 00 min', '1 h 02 min']);
});

/* ---------- La planche des ronds : chaque trait à sa vitesse réelle, sans et avec les réglages de la bille ---------- */
if (process.env.PLANCHE && process.env.PLANCHE !== 'non') { // non : aucune planche, comme modele3d
  // vitesse : une teinte, du clair (lent) au foncé (rapide), par paliers de 5 mm/s (rampe séquentielle bleue)
  const RAMPE = ['84b9f3', '6aabf1', '519ced', '338ced', '257de0', '2370cd', '1757ac', '0e3d7e'].map((h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255));
  const W = 1180, CASE = 380, lignes = [], dessins = [['Rond de 5 mm', [{ points: cercle(70, 80, 2.5), ferme: true }]], ['Rond de 50 mm', [{ points: cercle(70, 80, 25), ferme: true }]],
    ['Spirale de 5 tours', [{ points: spirale(5, 10, 40) }]], ['Lettres', G.formeTexte('Le bateau', { hauteur: 14 }).traits.map((t) => ({ ...t, points: t.points.map(([x, y]) => [x + 74, y + 88]) }))]];
  const H = 70 + dessins.length * (CASE + 60) + 90, rgb = new Float32Array(W * H * 3).fill(1);
  const encre = (traits, c, r) => { // des traits (px) d'épaisseur 2r, couleur c, bords adoucis
    for (const t of traits) for (let i = 1; i < t.points.length; i++) {
      const a = t.points[i - 1], b = t.points[i], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
      for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1]) - r - 1)); y <= Math.min(H - 1, Math.ceil(Math.max(a[1], b[1]) + r + 1)); y++)
        for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0]) - r - 1)); x <= Math.min(W - 1, Math.ceil(Math.max(a[0], b[0]) + r + 1)); x++) {
          const u = l2 ? Math.min(1, Math.max(0, ((x + 0.5 - a[0]) * dx + (y + 0.5 - a[1]) * dy) / l2)) : 0, v = Math.min(1, Math.max(0, r + 0.5 - Math.hypot(x + 0.5 - a[0] - u * dx, y + 0.5 - a[1] - u * dy)));
          for (let k = 0; k < 3; k++) rgb[3 * (y * W + x) + k] = rgb[3 * (y * W + x) + k] * (1 - v) + c[k] * v;
        }
    }
  };
  const ecrire = (chaine, x, y, h) => { // texte au trait, centré sur (x ; y), h px de haut
    const f = G.formeTexte(chaine, { hauteur: 10, alignement: 'centre' });
    encre(f.traits.map((t) => ({ points: t.points.map(([u, v]) => [x + u * h / 10, y - v * h / 10]) })), [0.15, 0.15, 0.15], 1);
  };
  ecrire('Bille : chaque trait à sa vitesse réelle', W / 2, 30, 22);
  dessins.forEach(([nom, traits], ligne) => {
    const y0 = 70 + ligne * (CASE + 60);
    [['Avant', { courbe: 0, coupeTours: 0 }], ['Après', {}]].forEach(([titre, ronds], col) => {
      const { plan } = tracer(traits, 'bille', ronds), m = plan.stylos[0].mouvements, b = plan.boite;
      const s = (CASE - 40) / Math.max(b.x1 - b.x0, b.y1 - b.y0), x0 = 40 + col * (CASE + 40) + 20, cx = x0 + (CASE - 40) / 2, cy = y0 + CASE / 2;
      const px = ([x, y]) => [cx + (x - (b.x0 + b.x1) / 2) * s, cy - (y - (b.y0 + b.y1) / 2) * s];
      for (const x of m.filter((x) => x.trace)) encre([{ points: [px(x.de), px(x.a)] }], RAMPE[Math.min(7, Math.floor(Math.hypot(x.a[0] - x.de[0], x.a[1] - x.de[1]) / x.duree / 5))], 2.5);
      // chaque reprise après une coupe : un anneau gris
      m.forEach((x) => { if (x.reprise) { const c = px(x.a); encre([{ points: Array.from({ length: 25 }, (_, i) => [c[0] + 9 * Math.cos(i * Math.PI / 12), c[1] + 9 * Math.sin(i * Math.PI / 12)]) }], [0.3, 0.3, 0.3], 1.2); } });
      const t = m.filter((x) => x.trace).reduce((a, x) => a + x.duree, 0), poses = m.filter((x) => x.z != null && !x.leve).length;
      ecrire(`${titre} : ${t.toFixed(1).replace('.', ',')} s, ${poses} pose${poses > 1 ? 's' : ''}`, cx, y0 + CASE + 18, 16);
      lignes.push([nom, titre, t, poses]);
    });
    ecrire(nom, 40 + 2 * (CASE + 40) + 140, y0 + CASE / 2, 20);
  });
  // légende : les huit paliers
  const yl = H - 60;
  RAMPE.forEach((c, i) => { const x = 60 + i * 135; encre([{ points: [[x, yl], [x + 50, yl]] }], c, 6); ecrire(`${5 * i}-${5 * i + 5}`, x + 25, yl + 30, 14); });
  ecrire('mm/s', 60 + 8 * 135 - 20, yl + 30, 14);
  const brut = Buffer.alloc((3 * W + 1) * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < 3 * W; x++) brut[y * (3 * W + 1) + 1 + x] = Math.round(255 * rgb[3 * y * W + x]);
  const bloc = (type, data) => { const t = Buffer.concat([Buffer.from(type), data]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(data.length); c.writeUInt32BE(zlib.crc32(t)); return Buffer.concat([l, t, c]); };
  const tete = Buffer.alloc(13);
  tete.writeUInt32BE(W, 0); tete.writeUInt32BE(H, 4); tete[8] = 8; tete[9] = 2;
  const dossier = process.env.PLANCHE.replace(/^~/, os.homedir());
  fs.mkdirSync(dossier, { recursive: true });
  fs.writeFileSync(path.join(dossier, 'ronds-avant-apres.png'), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloc('IHDR', tete), bloc('IDAT', zlib.deflateSync(brut)), bloc('IEND', Buffer.alloc(0))]));
  console.log(`\nPlanche : ${path.join(dossier, 'ronds-avant-apres.png')}`);
  for (const [nom, titre, t, poses] of lignes) console.log(`  ${nom}, ${titre.toLowerCase()} : tracé ${t.toFixed(1)} s, ${poses} poses`);
}

console.log('\nAvant (longueur ÷ vitesse) → après (la machine) :');
for (const [nom, avant, apres] of MESURES) console.log(`  ${nom} : ${T.duree(avant)} → ${T.duree(apres)} (× ${(apres / avant).toFixed(2)})`);
console.log(`\n${resultats.length} essais réussis.`);
