// Le moteur de calcul (moteur/, en Rust) : ui/moteur.wasm est bien celui des sources, et les valeurs font l'aller-retour
// entre la page et lui sans changer. Lancer : node tests/moteur.mjs   (--empreinte : l'écrire, pour moteur/construire.sh)
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chargerMoteur } from './charger.mjs';

const racine = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sha = (l) => { const h = crypto.createHash('sha256'); for (const o of l) h.update(o); return h.digest('hex'); };
function empreinte() {
  const src = path.join(racine, 'moteur', 'src');
  const fichiers = ['../Cargo.toml', '../Cargo.lock', ...fs.readdirSync(src, { recursive: true }).filter((f) => fs.statSync(path.join(src, f)).isFile() && !path.basename(f).startsWith('.'))].map((f) => f.replaceAll('\\', '/')).sort();
  // les retours à la ligne de Windows ne comptent pas
  const sources = sha(fichiers.flatMap((f) => [f, '\0', fs.readFileSync(path.join(src, f), 'utf8').replaceAll('\r\n', '\n'), '\0']));
  return `sources ${sources}\nmoteur.wasm ${sha([fs.readFileSync(path.join(racine, 'ui', 'moteur.wasm'))])}\n`;
}
if (process.argv.includes('--empreinte')) { process.stdout.write(empreinte()); process.exit(0); }

const resultats = [];
function essai(nom, f) { f(); resultats.push(nom); console.log('ok  ' + nom); }

essai('ui/moteur.wasm est celui des sources (sinon : moteur/construire.sh)', () => {
  assert.equal(empreinte(), fs.readFileSync(path.join(racine, 'moteur', 'empreinte.txt'), 'utf8').replaceAll('\r\n', '\n'));
});

chargerMoteur();
const { Moteur, StyloGeo, Stylo3D, StyloTemps, StyloVignette } = globalThis, echo = (v) => Moteur.appeler('echo', [v]);

essai('Aller-retour des valeurs : nombres, textes, listes, points, suites, tables, objets', () => {
  for (const v of [undefined, null, true, false, 0, -0, 1.5, -1e300, NaN, Infinity, '', 'Bonne année, « Zoé » 🎉', '\uFEFFa', [], [1, 2.5, -3], [[1, 2], [3, 4]], [[1, 2, 3]], [1, 'a', null, [2]], [[]],
    new Uint8Array([0, 255]), new Uint8ClampedArray([7]), new Float32Array([0.5]), new Float64Array([0.1, NaN]), new Int32Array([-1]), new Uint16Array([65535]), new Uint32Array([4294967295]), new Int16Array([-5]),
    new Map([['a', 1], [2, { b: [[0, 1]] }]]), { a: 1, 'clé é': { a: [1], b: undefined }, vide: {}, liste: [{ a: 1 }, { a: 2 }] }]) assert.deepEqual(echo(v), v);
  const l = Array.from({ length: 200000 }, (_, i) => [i / 7, -i]); // au-delà d'un Mo : la mémoire est rendue, la réponse reste entière
  assert.deepEqual(echo(l), l);
  assert.throws(() => echo(() => 1), TypeError);
});

essai('Un objet gardé n’est envoyé qu’une fois, et reste juste', () => {
  const o = Moteur.garder({ w: 2, h: 1, gris: new Uint8Array([1, 2]) });
  assert.deepEqual(echo(o), { w: 2, h: 1, gris: new Uint8Array([1, 2]) });
  assert.deepEqual(echo(o), { w: 2, h: 1, gris: new Uint8Array([1, 2]) });
  // un envoi raté n'a rien envoyé
  const p = Moteur.garder({ a: 1, raté: Symbol('x') });
  assert.throws(() => echo(p), TypeError);
  delete p.raté;
  assert.deepEqual(echo(p), { a: 1 });
});

// ce que fait la page après un arrêt du moteur : une instance neuve
const arreter = () => assert.throws(() => echo({ get a() { throw new RangeError('essai'); } }), /moteur : essai/);

essai('Après un arrêt du moteur : les images gardées repartent, un modèle 3D est relu', () => {
  const o = Moteur.garder({ w: 1, h: 1, gris: new Uint8Array([9]) });
  echo(o);
  const f = (a, b, c) => `facet normal 0 0 1\nouter loop\n${[a, b, c].map((v) => 'vertex ' + v.join(' ')).join('\n')}\nendloop\nendfacet\n`;
  const [a, b, c, d] = [[0, 0, 0], [20, 0, 0], [0, 20, 0], [0, 0, 20]];
  const stl = new TextEncoder().encode(`solid t\n${f(a, c, b)}${f(a, b, d)}${f(b, c, d)}${f(c, a, d)}endsolid t\n`);
  const m = Stylo3D.lire(stl, 't.stl'), valeurs = Object.fromEntries(Stylo3D.REGLAGES.map((r) => [r.id, r.defaut])), avant = Stylo3D.image(m, valeurs);
  arreter();
  assert.deepEqual(echo(o), { w: 1, h: 1, gris: new Uint8Array([9]) });
  assert.deepEqual(Stylo3D.image(m, valeurs), avant);
});

essai('Un point qui n’est pas un nombre ne part jamais dans un fichier', () => {
  const feuille = (points) => ({ stylos: [{ nom: 'Noir', couleur: '000000', profil: 'bille', traits: [{ points, ferme: false }] }] });
  assert.ok(StyloGeo.fichier(feuille([[10, 10], [20, 20]])).texte.includes('G1 X'));
  for (const v of [NaN, Infinity]) assert.throws(() => StyloGeo.fichier(feuille([[10, 10], [v, 20]])), (e) => e.raison?.length === 2);
  for (const hauteur of ['x', -1, 0]) assert.deepEqual(StyloGeo.formeTexte('Été', { police: 'moderne', hauteur }).traits, []);
});

essai('L’estimation d’un plan résumé par le pont est celle du plan entier', () => {
  const traits = Array.from({ length: 40 }, (_, k) => ({ points: [[10 + k, 10], [30 + k / 3, 40 + k], [12, 60 + k]], ferme: k % 3 === 0 }));
  const { plan } = StyloGeo.fichier({ stylos: [{ nom: 'Noir', couleur: '000000', profil: 'bille', traits }, { nom: 'Rouge', couleur: 'FF0000', profil: 'bille', pression: 60, traits: traits.slice(5) }] });
  for (const o of [{}, { premier: false, calage: 'gravite' }, { facteurs: { trace: 1.2, poses: 0.5 } }]) {
    const a = StyloTemps.estimer(plan, o), b = Moteur.appeler('temps.estimer', [plan, o]);
    for (const k of ['total', 'trace', 'deplacements', 'poses', 'calages', 'origine']) assert.ok(Math.abs(a[k] - b[k]) < 1e-9, `${k} : ${a[k]} ≠ ${b[k]}`);
    assert.deepEqual([a.calage, a.hypotheses, a.parStylo.length], [b.calage, b.hypotheses, b.parStylo.length]);
  }
  assert.deepEqual(StyloVignette.depuisPlan('portrait', plan.stylos), Moteur.appeler('vignette.depuisPlan', ['portrait', plan.stylos]));
});

essai('Une erreur garde sa classe ; une fonction inconnue le dit', () => {
  assert.ok(StyloGeo.Limite.prototype instanceof Error);
  assert.throws(() => Moteur.appeler('geo.inconnue', []), /n'existe pas/);
});

console.log(`\n${resultats.length} essais réussis.`);
