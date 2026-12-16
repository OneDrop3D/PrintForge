// Bibliothèque de l'onglet Stylo (chantier D) : polices au trait (stylo-police.js, stylo-polices.js, texte de stylo-geo.js),
// formes (stylo-formes.js), icônes (stylo-icones.js). Sans navigateur, sauf les polices de l'ordinateur, essayées dans le
// WebKit du banc s'il est là. Lancer : node tests/bibliotheque.mjs
// (PLANCHES = dossier où écrire les planches PNG, facultatif ; BANC = dossier du banc Playwright de OneDrop3D)
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ici = path.dirname(fileURLToPath(import.meta.url)), ui = path.join(ici, '..', 'ui');
const MODULES = ['stylo-police.js', 'stylo-geo.js', 'stylo-polices.js', 'stylo-formes.js', 'stylo-icones.js'];
for (const f of MODULES) vm.runInThisContext(fs.readFileSync(path.join(ui, f), 'utf8'), { filename: f });
const { StyloGeo: G, StyloPolices: P, StyloFormes: F, StyloIcones: IC } = globalThis;

const resultats = [];
async function essai(nom, f) { await f(); resultats.push(nom); console.log('ok  ' + nom); }
const proche = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b}`);
const fini = (traits) => traits.every((t) => t.points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)));
const ZONE = { x0: 0, y0: 0, x1: 1000, y1: 1000 };
const cle = (t) => t.points.map((p) => p.map((v) => v.toFixed(5)).join(',')).join(' ');

/* ---------- Schéma d'un réglage (plan §4) ---------- */
const TYPES_REGLAGE = ['nombre', 'curseur', 'choix', 'case', 'angle', 'texte', 'couleur'];
const deuxTextes = (v) => Array.isArray(v) && v.length === 2 && v.every((s) => typeof s === 'string' && s.length > 0);
function verifierSchema(liste, ou) {
  const ids = new Set(liste.map((r) => r.id));
  assert.equal(ids.size, liste.length, `${ou} : id en double`);
  for (const r of liste) {
    const o = `${ou} › ${r.id}`;
    assert.ok(typeof r.id === 'string' && r.id, o);
    assert.ok(deuxTextes(r.nom) && deuxTextes(r.aide), `${o} : nom et aide [fr, en]`);
    assert.ok(TYPES_REGLAGE.includes(r.type), `${o} : type ${r.type}`);
    assert.ok(['simple', 'avance', 'expert'].includes(r.niveau), `${o} : niveau`);
    if (['nombre', 'curseur', 'angle'].includes(r.type)) assert.ok(r.min < r.max && r.defaut >= r.min && r.defaut <= r.max && r.pas > 0, `${o} : bornes`);
    if (r.type === 'choix') assert.ok(r.choix.length > 1 && r.choix.every((c) => c.id && deuxTextes(c.nom)) && r.choix.some((c) => c.id === r.defaut), `${o} : choix`);
    if (r.type === 'case') assert.equal(typeof r.defaut, 'boolean', o);
    if (r.bornes) assert.ok(r.bornes.length === 2 && r.bornes.every(deuxTextes), `${o} : bornes`);
    if (r.si) assert.ok(ids.has(r.si.reglage) && r.si.reglage !== r.id, `${o} : si`);
  }
}

/* ---------- Polices au trait ---------- */
const PHRASE = 'Joyeux anniversaire, Hélène ! Où ça ? À bientôt, Œdipe.';
const ACCENTS = 'àâäèéêëîïôöùûüÿÀÂÄÈÉÊËÎÏÔÖÙÛÜŸ', CEDILLES = 'çÇ', FRANCAIS = `${ACCENTS}${CEDILLES}œŒæÆ«»’‘“”–—…`;
const ids = P.LISTE.map((p) => p.id);
const police = (id) => (id === P.DEFAUT ? undefined : id); // la police d'origine : sans id, comme un texte d'avant

await essai('Polices : la liste (au moins 4, dont une attachée), les données de chacune, le schéma de l’objet texte', () => {
  assert.equal(P.LISTE[0].id, P.DEFAUT);
  assert.ok(P.LISTE.length >= 4 && ids.includes('attachee'));
  for (const p of P.LISTE) assert.ok(deuxTextes(p.nom) && deuxTextes(p.style) && p.licence && p.source, p.id);
  for (const id of ids.slice(1)) assert.ok(globalThis.StyloPolicesTrait.some((d) => d.id === id && d.cap > 0 && d.haut > d.cap), `données de ${id}`);
  verifierSchema(P.REGLAGES, 'StyloPolices.REGLAGES');
  assert.deepEqual(P.REGLAGES.find((r) => r.id === 'police').choix.map((c) => c.id), [...ids, 'ordinateur']);
  assert.match(P.apercu('attachee'), /^<svg [^>]*viewBox="[^"]+"[^>]*><path d="M[^"]+"\/><\/svg>$/);
  assert.deepEqual(P.formeTexte('Été', { police: 'gothique' }), G.formeTexte('Été', { police: 'gothique' }));
});

await essai('Polices : la police d’origine ne change pas d’un octet (empreinte du commit base 07977ac), sans id comme avec « baton »', () => {
  const textes = [PHRASE, 'Été\nà Noël', '« Ça » — l’œuf… ß Æ x y\tz ☃ ñ', Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join(''), 'ÀÂÄÇÈÉÊËÎÏÔÖÙÛÜŸàâäçèéêëîïôöùûüÿ'];
  const empreinte = (o) => crypto.createHash('sha256').update(JSON.stringify(textes.flatMap((t) => [G.formeTexte(t, { hauteur: 9, interligne: 1.4, alignement: 'centre', ...o }),
    G.texte(t, { hauteur: 6, alignement: 'droite', ...o }, { x0: 2, y0: 3, x1: 120, y1: 160 }), G.largeurTexte(t, 7, o.police)]))).digest('hex');
  for (const o of [{}, { police: 'baton' }, { police: 'police-de-demain' }]) assert.equal(empreinte(o), '375554d92d66f602e7dc0303f2c2ef73e74274da254f8392de64cf58d5fac331', JSON.stringify(o));
});

await essai('Polices : chaque police écrit tous les caractères français, l’accent au-dessus de sa lettre, la cédille dessous', () => {
  const interro = (id) => cle({ points: G.texte('?', { hauteur: 10, police: police(id) }, ZONE).flatMap((t) => t.points) });
  for (const id of ids) {
    const o = { hauteur: 10, police: police(id) };
    for (const c of FRANCAIS) assert.notEqual(cle({ points: G.texte(c, o, ZONE).flatMap((t) => t.points) }), interro(id), `${id} : « ${c} » devient « ? »`);
    for (const c of ACCENTS + CEDILLES) {
      const base = c.normalize('NFD')[0], tb = G.texte(base, o, ZONE), tc = G.texte(c, o, ZONE), cles = new Set(tb.map(cle));
      const corps = tc.filter((t) => cles.has(cle(t))), marque = tc.filter((t) => !cles.has(cle(t)));
      assert.ok(corps.length && marque.length, `${id} : « ${c} » = « ${base} » et sa marque`);
      const bc = G.boite(corps), bm = G.boite(marque), milieu = (bm.x0 + bm.x1) / 2, marge = 1; // mm, pour des capitales de 10 mm
      assert.ok(milieu > bc.x0 - marge && milieu < bc.x1 + marge, `${id} : la marque de « ${c} » est à côté de sa lettre`);
      if (CEDILLES.includes(c)) assert.ok(bm.y0 < bc.y0, `${id} : la cédille de « ${c} » descend sous sa lettre`);
      else assert.ok(bm.y0 > bc.y1 - marge && bm.y1 - bc.y1 < 9, `${id} : l’accent de « ${c} » est juste au-dessus de sa lettre`);
    }
    // Œ et œ : la ligature, sinon OE et oe comme la police d'origine ; ’ : l'apostrophe
    for (const [c, r] of [['Œdipe', 'OEdipe'], ['cœur', 'coeur'], ['l’été', "l'été"]]) {
      const a = G.formeTexte(c, o), b = G.formeTexte(r, o);
      if (JSON.stringify(a) !== JSON.stringify(b)) assert.ok(globalThis.StyloPolicesTrait.find((d) => d.id === id)?.glyphes[[...c].find((x) => !r.includes(x))], `${id} : ${c}`);
    }
  }
});

await essai('Polices : la phrase d’essai s’écrit dans chaque police, sans « ? » ; capitales à la hauteur demandée ; crénage', () => {
  for (const id of ids) {
    const o = { hauteur: 10, police: police(id) }, interro = cle({ points: G.texte('?', o, ZONE).flatMap((t) => t.points) });
    for (const c of PHRASE) if (c !== '?' && c !== ' ') assert.notEqual(cle({ points: G.texte(c, o, ZONE).flatMap((t) => t.points) }), interro, `${id} : « ${c} »`);
    const f = G.formeTexte(PHRASE, o);
    assert.ok(f.traits.length > 40 && fini(f.traits) && f.l > 150 && f.l < 450, `${id} : ${f.l} mm`);
    const h = G.formeTexte('HEIT', o).h;
    assert.ok(Math.abs(h - 10) < 1.5, `${id} : capitales de ${h.toFixed(2)} mm pour 10`);
    // deux lignes, centrées : la plus courte au milieu de la plus longue
    const deux = G.texte('Bonjour\nà toi', { ...o, alignement: 'centre' }, ZONE), lignes = [0, 1].map((i) => deux.filter((t) => (i ? t.points[0][1] < 950 : t.points[0][1] >= 950)));
    if (lignes.every((l) => l.length)) { const [a, b] = lignes.map((l) => G.boite(l)); assert.ok(Math.abs((a.x0 + a.x1) / 2 - (b.x0 + b.x1) / 2) < 3, `${id} : centrage`); }
  }
  assert.ok(G.largeurTexte('AV', 10, 'moderne') < G.largeurTexte('A', 10, 'moderne') + G.largeurTexte('V', 10, 'moderne') - 0.3, 'crénage AV');
  assert.equal(G.largeurTexte('AV', 10), G.largeurTexte('A', 10) + G.largeurTexte('V', 10), 'pas de crénage dans la police d’origine');
});

await essai('Polices : tous les glyphes se lisent, les boucles sont des traits fermés, retour à la ligne à la largeur de la zone', () => {
  for (const d of globalThis.StyloPolicesTrait) {
    const tous = Object.keys(d.glyphes).join('');
    const f = G.formeTexte(tous, { hauteur: 8, police: d.id });
    assert.ok(fini(f.traits) && f.traits.length > 150, d.id);
    for (const t of f.traits) if (t.ferme) assert.deepEqual(t.points[0], t.points.at(-1), `${d.id} : trait fermé`);
    const lignes = new Set(G.texte('un deux trois quatre cinq six', { hauteur: 10, police: d.id }, { x0: 0, y0: 0, x1: 60, y1: 200 }).map((t) => Math.round(t.points[0][1] / 5)));
    assert.ok(lignes.size >= 3, `${d.id} : retour à la ligne`);
  }
});

/* ---------- Formes ---------- */
const OUVERTES = new Set(['ligne', 'spirale', 'vague', 'zigzag']);
await essai('Formes : catégories, schéma des réglages, valeurs d’origine', () => {
  const cats = new Set(F.CATEGORIES.map((c) => c.id));
  for (const t of F.TYPES) {
    assert.ok(deuxTextes(t.nom) && cats.has(t.categorie), t.id);
    verifierSchema(t.reglages, `StyloFormes ${t.id}`);
    assert.deepEqual(F.defauts(t.id), Object.fromEntries(t.reglages.map((r) => [r.id, r.defaut])));
  }
  for (const id of ['rectangle', 'ellipse', 'cercle', 'triangle', 'polygone', 'etoile', 'coeur', 'fleche', 'ligne', 'spirale', 'vague', 'zigzag', 'nuage', 'bulle', 'goutte', 'eclair', 'cadre', 'gateau'])
    assert.ok(F.TYPES.some((t) => t.id === id), id);
});

await essai('Formes : chaque type et chaque variante, centrée, à la taille demandée, contours fermés marqués', () => {
  const cas = F.TYPES.flatMap((t) => [[t.id, {}], ...t.reglages.filter((r) => r.type === 'choix').flatMap((r) => r.choix.map((c) => [t.id, { [r.id]: c.id }]))]);
  for (const [id, v] of cas) {
    const f = F.forme(id, v), b = G.boite(f.traits), nom = `${id} ${JSON.stringify(v)}`;
    assert.ok(f.traits.length && fini(f.traits), nom);
    proche((b.x0 + b.x1) / 2, 0); proche((b.y0 + b.y1) / 2, 0); proche(f.l, b.x1 - b.x0); proche(f.h, b.y1 - b.y0);
    for (const t of f.traits) {
      assert.ok(t.points.length > 1, nom);
      if (t.ferme) assert.deepEqual(t.points[0], t.points.at(-1), `${nom} : fermé`);
    }
    if (!OUVERTES.has(id) && !(id === 'fleche' && v.epaisseur === 0)) assert.ok(f.traits.some((t) => t.ferme), `${nom} : un contour fermé`);
    const r = { ...F.defauts(id), ...v };
    if ('largeur' in r && !['bulle', 'gateau'].includes(id)) proche(f.l, r.largeur, 1e-6);
    if ('hauteur' in r && id !== 'bulle') proche(f.h, r.hauteur, 1e-6);
    if (id === 'gateau') proche(f.l, r.largeur, 1e-6);
    if (id === 'cercle') { proche(f.l, r.diametre, 0.01); proche(f.h, r.diametre, 0.01); }
    if (['ligne', 'vague', 'zigzag'].includes(id) || (id === 'fleche' && r.modele !== 'courbe')) proche(f.l, r.longueur, 1e-6);
    if (['vague', 'zigzag'].includes(id)) proche(f.h, r.amplitude, 0.01);
    if (id === 'bulle') { proche(f.l, r.largeur, 1e-6); assert.ok(f.h >= r.hauteur - 1e-6, 'la bulle et sa queue'); }
  }
  // les contours ouverts restent ouverts
  for (const id of OUVERTES) assert.ok(F.forme(id).traits.every((t) => !t.ferme), id);
});

await essai('Formes : le cœur est symétrique, avec ses deux lobes, son creux et sa pointe', () => {
  for (const modele of ['classique', 'rond', 'elance']) {
    const f = F.forme('coeur', { modele, largeur: 60, hauteur: 55 }), pts = f.traits[0].points;
    assert.equal(f.traits.length, 1);
    assert.ok(f.traits[0].ferme);
    // chaque point a son reflet sur le contour, à 0,05 mm près
    const pire = Math.max(...pts.map(([x, y]) => Math.min(...pts.slice(1).map((q, i) => G.ecartSegment([-x, y], pts[i], q)))));
    assert.ok(pire < 0.05, `${modele} : écart au reflet ${pire.toFixed(3)} mm`);
    const pointe = pts.reduce((a, p) => (p[1] < a[1] ? p : a)), axe = pts.filter((p) => Math.abs(p[0]) < 0.5), creux = Math.max(...axe.map((p) => p[1]));
    proche(pointe[0], 0, 0.3);
    assert.ok(creux < 55 / 2 - 4, `${modele} : le creux descend sous les lobes`);
  }
});

await essai('Formes : valeurs venues de la page (chaînes, bornes), gâteau, flèches, type inconnu, SVG', () => {
  const e = F.forme('etoile', { branches: '999', taille: '30' });
  assert.equal(e.traits[0].points.length, 2 * 20 + 1);
  assert.ok(e.l <= 30 + 1e-9 && e.h <= 30 + 1e-9);
  assert.ok(F.forme('cercle', { diametre: -5 }).l > 1.99);
  assert.deepEqual(F.forme('rectangle', { largeur: 'abc', hauteur: null, modele: 'x' }), F.forme('rectangle'));
  assert.throws(() => F.forme('licorne'), /forme inconnue/);
  // un plat ; un étage et sa frise par étage ; une bougie, sa mèche et sa flamme par bougie
  assert.equal(F.forme('gateau', { etages: 3, bougies: 5 }).traits.length, 1 + 3 * 2 + 5 * 3);
  assert.equal(F.forme('gateau', { etages: 1, bougies: 0, decor: false }).traits.length, 2);
  assert.equal(F.forme('fleche', { epaisseur: 0 }).traits.length, 2);
  assert.equal(F.forme('fleche', { epaisseur: 0, modele: 'double' }).traits.length, 3);
  assert.equal(F.forme('bulle', { longueurQueue: 0 }).h, 50);
  assert.match(F.apercu('coeur'), /^<svg [^>]*viewBox="[^"]+"[^>]*><path d="M[^"]+Z"\/><\/svg>$/);
});

/* ---------- Icônes ---------- */
const toutes = IC.chercher('');
await essai('Icônes : chaque icône se lit (analyserD, aplatir), tient dans son carré, et a son SVG', () => {
  assert.ok(toutes.length >= 250, `${toutes.length} icônes`);
  assert.equal(new Set(toutes.map((i) => i.id)).size, toutes.length);
  for (const { id, nom } of toutes) {
    assert.ok(deuxTextes(nom), id);
    const s = IC.svg(id), f = IC.forme(id), f2 = IC.forme(id, { taille: 20 });
    assert.match(s, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 24 24"[^>]*>(<path d="[^"]+"\/>)+<\/svg>$/, id);
    for (const d of s.match(/d="[^"]+"/g)) assert.ok(G.aplatir(G.analyserD(d.slice(3, -1)), [1, 0, 0, 1, 0, 0], 0.05).length, `${id} : ${d}`);
    assert.ok(f.traits.length && fini(f.traits) && f.l <= 40 + 1e-9 && f.h <= 40 + 1e-9 && f.l + f.h > 10, id);
    proche(f2.l, f.l / 2, 0.05); // courbes aplaties à 0,02 mm près à chaque taille
    for (const t of f.traits) if (t.ferme) assert.ok(Math.hypot(t.points[0][0] - t.points.at(-1)[0], t.points[0][1] - t.points.at(-1)[1]) < 1e-6, id);
    // pas de trait plus court qu'une pointe de stylo (un point d'origine est devenu un rond)
    assert.ok(f.traits.every((t) => t.points.slice(1).reduce((l, q, i) => l + Math.hypot(q[0] - t.points[i][0], q[1] - t.points[i][1]), 0) > 0.5), `${id} : un trait trop court`);
  }
  assert.equal(IC.svg('tabler:licorne'), null);
  assert.equal(IC.forme('tabler:licorne'), null);
});

await essai('Icônes : aucune marque, les catégories remplies, « Fêtes » au complet', () => {
  const MARQUES = /brand|logo|lego|pacman|olympic|michelin|bitcoin|github|twitter|facebook|google|youtube|instagram|chrome|android|windows|burj|apple-/i;
  for (const { id } of toutes) assert.doesNotMatch(id, MARQUES);
  const cats = IC.CATEGORIES.map((c) => c.id);
  assert.deepEqual(cats, ['fetes', 'amour', 'nature', 'animaux', 'meteo', 'maison', 'ecole', 'sport', 'musique', 'transport', 'nourriture', 'symboles']);
  for (const c of IC.CATEGORIES) { assert.ok(deuxTextes(c.nom)); assert.ok(IC.chercher('', c.id).length >= 10, c.id); }
  assert.ok(toutes.every((i) => cats.includes(i.categorie)));
  for (const mot of ['gâteau', 'bougie', 'cadeau', 'ballon', 'confettis', 'couronne', 'chapeau', 'sapin', 'flocon', 'citrouille', 'œuf', 'cœur'])
    assert.ok(IC.chercher(mot, 'fetes').length, `Fêtes : ${mot}`);
});

await essai('Icônes : la recherche en français (accents, pluriel, début de mot) et en anglais', () => {
  const premier = (q, c) => IC.chercher(q, c)[0]?.id;
  for (const [q, id] of [['gâteau', 'tabler:cake'], ['gateau', 'tabler:cake'], ['Gâteaux', 'tabler:cake'], ['gâteau anniversaire', 'tabler:cake'], ['cake', 'tabler:cake'],
    ['birthday', 'tabler:cake'], ['coeur', 'tabler:heart'], ['cœur', 'tabler:heart'], ['heart', 'tabler:heart'], ['ballon', 'tabler:balloon'], ['balloon', 'tabler:balloon'],
    ['cadeau', 'tabler:gift'], ['cad', 'tabler:gift'], ['gift', 'tabler:gift'], ['chapeau de fête', 'od3d:chapeau-fete'], ['sapin noël', 'tabler:christmas-tree'], ['Œuf', 'tabler:egg']])
    assert.equal(premier(q), id, q);
  assert.equal(premier('ballon', 'sport'), 'tabler:ball-football');
  assert.deepEqual(IC.chercher('gâteau', 'sport'), []);
  assert.deepEqual(IC.chercher('zzz'), []);
  assert.deepEqual(IC.chercher('', 'fetes').map((i) => i.categorie), Array(IC.chercher('', 'fetes').length).fill('fetes'));
});

await essai('Bibliothèque : poids des modules, mentions de licence', () => {
  const ko = (f) => fs.statSync(path.join(ui, f)).size / 1024;
  assert.ok(ko('stylo-icones.js') < 600, `icônes : ${ko('stylo-icones.js').toFixed(0)} Ko`);
  assert.ok(ko('stylo-police.js') < 250, `polices : ${ko('stylo-police.js').toFixed(0)} Ko`);
  const lire = (f) => fs.readFileSync(path.join(ui, f), 'utf8');
  for (const m of ['Tabler', 'Paweł Kuna', 'Lucide', 'ISC', 'MIT', 'Cole Bemis']) assert.ok(lire('icones-LICENCE.txt').includes(m), `icones-LICENCE.txt : ${m}`);
  for (const m of ['SIL OPEN FONT LICENSE', 'Relief SingleLine', 'Petit Formal Script', 'Architects Daughter', 'Sheldon B. Michaels', 'Reserved Font Name'])
    assert.ok(lire('polices-LICENCE.txt').includes(m), `polices-LICENCE.txt : ${m}`);
  assert.ok(lire('polices-HERSHEY.txt').includes('Hershey'));
  console.log(`    poids : stylo-police.js ${ko('stylo-police.js').toFixed(0)} Ko, stylo-polices.js ${ko('stylo-polices.js').toFixed(0)} Ko, stylo-formes.js ${ko('stylo-formes.js').toFixed(0)} Ko, stylo-icones.js ${ko('stylo-icones.js').toFixed(0)} Ko`);
});

await essai('composer : un texte dans une autre police, une forme et une icône vont jusqu’au fichier', () => {
  const stylos = [{ id: 1, nom: 'Noir', couleur: '000000', profil: 'bille' }, { id: 2, nom: 'Rouge', couleur: 'E53935', profil: 'feutre_fin' }];
  const objets = [{ id: 1, type: 'texte', texte: PHRASE, hauteur: 3, police: 'attachee', x: 74, y: 150, echelle: 1, angle: 0, stylo: 1 },
    { id: 2, type: 'forme', forme: 'coeur', x: 74, y: 90, echelle: 1, angle: 0, stylo: 2 }, { id: 3, type: 'icone', icone: 'tabler:cake', x: 74, y: 40, echelle: 0.8, angle: 0, stylo: 1 }];
  const formes = new Map([[1, G.formeTexte(PHRASE, objets[0])], [2, F.forme('coeur')], [3, IC.forme('tabler:cake')]]);
  const { resultat, coupe, trop } = G.composer({ orientation: 'portrait', objets, stylos, genere_par: 'essai' }, formes);
  assert.equal(coupe, false); assert.equal(trop, false);
  assert.match(resultat.texte, /^M2021 S2 P2 N"Rouge" C"E53935" X[\d.]+ Y[\d.]+$/m);
  assert.ok(resultat.texte.match(/^G1 X/gm).length > 500);
});

/* ---------- Polices de l'ordinateur (page seulement : WebKit du banc) ---------- */
const banc = process.env.BANC || process.env.HOME + '/Library/Application Support/fr.onedrop3d.gestion/banc-maquette';
let ordinateur = null; // { trouvees, images } pour la planche
if (fs.existsSync(banc + '/node_modules/playwright')) {
  process.env.PLAYWRIGHT_BROWSERS_PATH ||= banc + '/navigateurs';
  const { webkit } = createRequire(banc + '/')('playwright');
  const navigateur = await webkit.launch();
  try {
    const page = await navigateur.newPage();
    await page.setContent('<!doctype html><meta charset="utf-8"><body></body>');
    for (const f of MODULES) await page.addScriptTag({ content: fs.readFileSync(path.join(ui, f), 'utf8') });
    await essai('Polices de l’ordinateur (WebKit) : trouvées sur cette machine, texte en image à la taille réelle', async () => {
      ordinateur = await page.evaluate(() => {
        const trouvees = StyloPolices.policesOrdinateur(), absente = StyloPolices.policesOrdinateur(['Police Qui N’existe Pas 42']);
        const image = (famille, o = {}) => { const i = StyloPolices.imageTexte('Joyeux anniversaire, Hélène !', { famille, hauteur: 10, pxParMm: 8, ...o }); return { ...i, gris: Array.from(i.gris) }; };
        // la hauteur d'un H en pixels sombres
        const H = (() => { const i = StyloPolices.imageTexte('H', { famille: 'Georgia', hauteur: 10, pxParMm: 10 }); let a = i.h, b = -1; for (let y = 0; y < i.h; y++) for (let x = 0; x < i.w; x++) if (i.gris[y * i.w + x] < 128) { a = Math.min(a, y); b = Math.max(b, y); } return { px: b - a + 1, mmParPx: i.mmParPx }; })();
        const grand = StyloPolices.imageTexte('W'.repeat(400), { hauteur: 60, pxParMm: 20 });
        const choisies = ['Georgia', 'Snell Roundhand', 'Chalkboard SE', 'Futura'].filter((f) => trouvees.includes(f));
        return { trouvees, absente, H, grand: { w: grand.w, h: grand.h, mmParPx: grand.mmParPx }, images: choisies.map((f) => ({ famille: f, ...image(f, f === 'Futura' ? { graisse: 'bold' } : {}) })) };
      });
      assert.ok(ordinateur.trouvees.length >= 5, ordinateur.trouvees.join(', '));
      assert.deepEqual(ordinateur.absente, []);
      assert.ok(Math.abs(ordinateur.H.px * ordinateur.H.mmParPx - 10) < 0.6, `H de ${ordinateur.H.px} px`);
      assert.ok(ordinateur.grand.w * ordinateur.grand.h <= 4e6 && ordinateur.grand.mmParPx > 0.05, 'plafond de pixels');
      for (const i of ordinateur.images) {
        assert.ok(i.w > 100 && i.h > 50 && i.gris.length === i.w * i.h && i.gris.some((v) => v < 60), i.famille);
        // l'image se trace : contours de la photo (formePhoto), en attendant les modes de StyloModes
        const f = G.formePhoto({ w: i.w, h: i.h, gris: Uint8Array.from(i.gris) }, { mode: 'contours' });
        assert.ok(f.traits.length > 10, i.famille);
      }
      console.log(`    ${ordinateur.trouvees.length} polices de l’ordinateur trouvées : ${ordinateur.trouvees.join(', ')}`);
    });
  } finally { await navigateur.close(); }
} else console.log('--  polices de l’ordinateur : banc WebKit absent, essai sauté');

/* ---------- Planches PNG (traits seulement, à la largeur d'une pointe de 0,4 mm) ---------- */
if (process.env.PLANCHES && process.env.PLANCHES !== '0') { // 0 : aucune planche, comme outils et modes
  const dossier = process.env.PLANCHES;
  fs.mkdirSync(dossier, { recursive: true });
  const crc = (() => { const T = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; T[n] = c; } return (b) => { let c = -1; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }; })();
  // une toile en mm (k pixels par mm), y vers le haut depuis le coin bas gauche
  const toile = (l, h, k) => ({ k, w: Math.ceil(l * k), h: Math.ceil(h * k), px: new Float32Array(Math.ceil(l * k) * Math.ceil(h * k)).fill(1) });
  function segment(t, ax, ay, bx, by, r) { // pixels : couverture lissée d'un segment épais
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - r - 1)), x1 = Math.min(t.w - 1, Math.ceil(Math.max(ax, bx) + r + 1));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - r - 1)), y1 = Math.min(t.h - 1, Math.ceil(Math.max(ay, by) + r + 1)), dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const k = l ? Math.max(0, Math.min(1, ((x + 0.5 - ax) * dx + (y + 0.5 - ay) * dy) / l)) : 0;
      const c = Math.max(0, Math.min(1, r + 0.5 - Math.hypot(x + 0.5 - ax - k * dx, y + 0.5 - ay - k * dy)));
      if (c > 0) t.px[y * t.w + x] = Math.min(t.px[y * t.w + x], 1 - c);
    }
  }
  const dessiner = (t, traits, ox, oy, s = 1, pointe = 0.4) => { // traits en mm (y vers le haut), posés en (ox ; oy) mm, × s
    for (const tr of traits) for (let i = 1; i < tr.points.length; i++) {
      const [a, b] = [tr.points[i - 1], tr.points[i]];
      segment(t, (ox + a[0] * s) * t.k, t.h - (oy + a[1] * s) * t.k, (ox + b[0] * s) * t.k, t.h - (oy + b[1] * s) * t.k, Math.max(0.5, pointe * t.k / 2));
    }
  };
  const ecrire = (t, texte, x, y, hauteur = 4, id) => { const f = G.formeTexte(texte, { hauteur, police: id }); dessiner(t, f.traits, x, y, 1, 0.3); return f; };
  const image = (t, img, ox, oy, mmParPx) => { // une image en gris posée en (ox ; oy) mm (coin bas gauche)
    for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) {
      const u = Math.floor((x / t.k - ox) / mmParPx), v = img.h - 1 - Math.floor(((t.h - y) / t.k - oy) / mmParPx);
      if (u >= 0 && v >= 0 && u < img.w && v < img.h) t.px[y * t.w + x] = Math.min(t.px[y * t.w + x], img.gris[v * img.w + u] / 255);
    }
  };
  function png(t, nom) {
    const brut = Buffer.alloc((t.w + 1) * t.h);
    for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) brut[y * (t.w + 1) + 1 + x] = Math.round(t.px[y * t.w + x] * 255);
    const bloc = (type, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(type, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
    const tete = Buffer.alloc(13); tete.writeUInt32BE(t.w, 0); tete.writeUInt32BE(t.h, 4); tete[8] = 8;
    fs.writeFileSync(path.join(dossier, nom), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloc('IHDR', tete), bloc('IDAT', zlib.deflateSync(brut)), bloc('IEND', Buffer.alloc(0))]));
  }

  // 1. les polices au trait : le nom dans sa police, la phrase d'essai, les caractères accentués
  { const t = toile(330, 34 * P.LISTE.length + 8, 6);
    P.LISTE.forEach((p, i) => {
      const y = t.h / t.k - 12 - i * 34;
      const e = `${p.nom[0]} (d’après ${p.source})`; ecrire(t, e, 6 + G.formeTexte(e, { hauteur: 3.2 }).l / 2, y + 6, 3.2);
      const id = police(p.id), a = G.formeTexte(PHRASE, { hauteur: 6, police: id }), b = G.formeTexte('àâäçèéêëîïôöùûüÿ ÀÂÄÇÈÉÊËÎÏÔÖÙÛÜŸ « » ’ œ Œ', { hauteur: 5, police: id });
      dessiner(t, a.traits, 6 + a.l / 2, y - 6); dessiner(t, b.traits, 6 + b.l / 2, y - 19);
    });
    png(t, 'polices.png'); }
  // 2. les formes : chaque type, chaque variante, et quelques réglages
  { const cas = F.TYPES.flatMap((ty) => [[ty.id, {}, ty.nom[0]], ...ty.reglages.filter((r) => r.type === 'choix').flatMap((r) => r.choix.filter((c) => c.id !== r.defaut).map((c) => [ty.id, { [r.id]: c.id }, `${ty.nom[0]} (${c.nom[0].toLowerCase()})`]))]);
    cas.push(['etoile', { branches: 8, creux: 60 }, 'Étoile (8 branches)'], ['rectangle', { rayon: 10 }, 'Rectangle (coins arrondis)'], ['fleche', { epaisseur: 0 }, 'Flèche (un trait)'],
      ['gateau', { etages: 3, bougies: 7 }, 'Gâteau (3 étages, 7 bougies)'], ['nuage', { bosses: 5 }, 'Nuage (5 bosses)'], ['polygone', { cotes: 5 }, 'Polygone (5 côtés)']);
    const col = 6, c = 62, t = toile(col * c, Math.ceil(cas.length / col) * (c + 8), 5);
    cas.forEach(([id, v, nom], i) => {
      const f = F.forme(id, v), s = Math.min(1, 50 / Math.max(f.l, f.h)), x = (i % col) * c + c / 2, y = t.h / t.k - Math.floor(i / col) * (c + 8) - c / 2 - 2;
      dessiner(t, f.traits, x, y, s);
      const e = G.formeTexte(nom, { hauteur: 2.6 });
      dessiner(t, e.traits, x, y - 30, Math.min(1, (c - 4) / e.l), 0.25);
    });
    png(t, 'formes.png'); }
  // 3. les icônes « Fêtes », puis un échantillon des autres catégories
  const planche = (liste, nom, col, taille) => {
    const c = taille + 14, t = toile(col * c, Math.ceil(liste.length / col) * (c + 4), 5);
    liste.forEach((ic, i) => {
      const x = (i % col) * c + c / 2, y = t.h / t.k - Math.floor(i / col) * (c + 4) - c / 2 + 3;
      dessiner(t, IC.forme(ic.id, { taille }).traits, x, y);
      const e = G.formeTexte(ic.nom[0], { hauteur: 2.4 });
      dessiner(t, e.traits, x, y - taille / 2 - 6, Math.min(1, (c - 3) / e.l), 0.25);
    });
    png(t, nom);
  };
  planche(IC.chercher('', 'fetes'), 'icones-fetes.png', 8, 30);
  planche(IC.CATEGORIES.slice(1).flatMap((ca) => IC.chercher('', ca.id).slice(0, 8)), 'icones-categories.png', 8, 26);
  // 4. les polices de l'ordinateur : l'image du texte, puis ses contours (en attendant les modes de StyloModes)
  if (ordinateur?.images.length) {
    const haut = (i) => i.h * i.mmParPx, large = Math.max(...ordinateur.images.map((i) => i.w * i.mmParPx)) + 12;
    const t = toile(large, ordinateur.images.reduce((s, i) => s + 2 * haut(i) + 14, 4), 6);
    let y = t.h / t.k - 4;
    for (const i of ordinateur.images) { // le nom, l'image de l'ordinateur, puis ses contours dessous
      const f = G.formePhoto({ w: i.w, h: i.h, gris: Uint8Array.from(i.gris) }, { mode: 'contours' }), k = i.w * i.mmParPx / f.l;
      ecrire(t, i.famille, 6 + G.formeTexte(i.famille, { hauteur: 3 }).l / 2, y - 3, 3);
      image(t, i, 6, y - 8 - haut(i), i.mmParPx);
      dessiner(t, f.traits, 6 + i.w * i.mmParPx / 2, y - 10 - haut(i) - f.h * k / 2, k, 0.3);
      y -= 2 * haut(i) + 14;
    }
    png(t, 'polices-ordinateur.png');
  }
  console.log(`    planches écrites dans ${dossier}`);
}

console.log(`\n${resultats.length} essais réussis.`);
