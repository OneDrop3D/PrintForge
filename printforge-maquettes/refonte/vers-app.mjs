// Porte dans l'application (ui/) ce que la maquette a de commun avec elle : les guides du Manuel, les images, la vue 3D
// et les traductions. Lancer : node printforge-maquettes/refonte/vers-app.mjs, puis relire ui/guides.js et ui/textes.js.
// textes-app.json : les phrases propres à l'application, { "français": [cs, de, es, it, pl] }.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
const ici = path.dirname(new URL(import.meta.url).pathname), ui = path.join(ici, '../../ui');
const source = fs.readFileSync(path.join(ici, 'construire.mjs'), 'utf8');
const morceau = source.slice(source.indexOf('// image + étiquettes'), source.indexOf('const I={')) + source.slice(source.indexOf('// ---- Manuel ----'), source.indexOf('const nomG='));
const debut = source.indexOf('const cats='), fin = source.indexOf("page('manuel'"), produits = source.indexOf('const P=['), finP = source.indexOf("page('guide-produits'");
const N = JSON.parse(fs.readFileSync(path.join(ici, 'notes.json')));
const { G, noms, P, PLUS } = vm.runInNewContext(`${morceau};${source.slice(debut, fin)};${source.slice(produits, finP)};${source.slice(source.indexOf('const PLUS='), source.indexOf('const vue3d='))};({G,noms,P,PLUS})`, { N, VERSION: '', console });
// les liens de la maquette deviennent des boutons de l'application (accueil.js)
const lien = (h) => h.replace(/<a href="reglages\.html">(.*?)<\/a>/g, '<button type="button" class="lien" data-ouvrir="reglages">$1</button>')
  .replace(/<a href="guide-([a-z-]+)\.html">(.*?)<\/a>/g, '<button type="button" class="lien" data-guide="$1">$2</button>');
const guides = Object.entries(G).map(([id, g]) => ({ id, titre: g.t, categorie: g.c, quand: g.s, image: g.d, faits: g.f, intro: g.i, titresMateriel: g.mt, materiel: g.m, avant: g.x && lien(g.x), voir: g.l,
  etapes: g.e.map(([titre, image, points, attention, pour, plus]) => ({ titre, image, points, attention: attention || undefined, pour: pour || undefined, cle: plus ? true : undefined })) }));
const donnees = { guides, categories: noms, produits: P, pieces: PLUS };
const json = JSON.stringify(donnees, null, 1).replaceAll('class=\\"vue', 'class=\\"schema'); // « vue » : une page, dans l'application
if (/\.html/.test(json.replace(/https?:[^"\\]+/g, ''))) throw new Error('un lien de la maquette est resté');
fs.writeFileSync(path.join(ui, 'guides.js'), `/* Le Manuel : les guides, leurs images et les produits. Fait par printforge-maquettes/refonte/vers-app.mjs : ne pas modifier ici. */\nconst MANUEL = ${json};\n`);

// les images nommées par les guides et par l'accueil ; les écrans [data-fw] dans les sept langues
const LANGUES = ['fr', 'en', 'cs', 'de', 'es', 'it', 'pl'], voulues = new Set(['one', 'plus', 'gen2', 'l', 'lplus'].map((m) => `machine-${m}.webp`));
for (const [, f, fw] of json.matchAll(/src=\\"img\/([^"\\]+)\\"(?: data-fw=\\"([^"\\]+)\\")?/g)) for (const l of fw ? LANGUES : [0]) voulues.add(fw ? `fw/${l}-${fw}.webp` : f);
fs.mkdirSync(path.join(ui, 'img/fw'), { recursive: true });
fs.mkdirSync(path.join(ui, 'modeles-3d'), { recursive: true });
for (const f of voulues) fs.copyFileSync(path.join(ici, 'img', f), path.join(ui, 'img', f));
for (const f of ['one.js', 'l.js', 'lp.js', 'ecran.js', 'LISEZ-MOI.md']) fs.copyFileSync(path.join(ici, 'modeles-3d', f), path.join(ui, 'modeles-3d', f));
fs.copyFileSync(path.join(ici, 'vue3d.js'), path.join(ui, 'vue3d.js'));

// les traductions : celles de la maquette dont l'application se sert (guides, ou phrases de la page), et les siennes
const page = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ici, 'textes.js'), 'utf8'), page);
const norme = (s) => s.replace(/\s+/g, ' ').trim();
const corps = norme([json.replace(/\\"/g, '"').replace(/\\n/g, ' '), ...['index.html', 'accueil.js', 'app.js'].map((f) => fs.readFileSync(path.join(ui, f), 'utf8'))].join(' '));
const propres = JSON.parse(fs.readFileSync(path.join(ici, 'textes-app.json')));
const textes = {};
for (const [i, l] of ['en', 'cs', 'de', 'es', 'it', 'pl'].entries()) {
  textes[l] = {};
  for (const [fr, t] of Object.entries(page.window.TOUS[l])) if (corps.includes(fr)) textes[l][fr] = lien(t);
  if (l !== 'en') for (const [fr, t] of Object.entries(propres)) textes[l][fr] = t[i - 1];
}
fs.writeFileSync(path.join(ui, 'textes.js'), `/* Les traductions : { langue: { français: traduction } }. L'anglais des pages est dans leurs data-en ; ici, celui du Manuel.\n   Fait par printforge-maquettes/refonte/vers-app.mjs : ne pas modifier ici. */\nconst TEXTES = ${JSON.stringify(textes)};\n`);
console.log(`${guides.length} guides, ${voulues.size} images, ${Object.entries(textes).map(([l, t]) => l + ' ' + Object.keys(t).length).join(', ')}`);
