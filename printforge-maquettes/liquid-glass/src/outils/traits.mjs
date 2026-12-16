// Les traits de démonstration de la maquette, tirés des modules de PrintForge (copie en lecture seule) : le texte en polices
// au trait, les aperçus du menu Police, les formes et des icônes des palettes. Écrit un JSON pour la maquette.
// node outils/traits.mjs <dossier ui de PrintForge> <fichier JSON de sortie>
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const [ui, sortie] = process.argv.slice(2);
const ctx = vm.createContext({ console });
ctx.globalThis = ctx;
for (const f of ['stylo-police.js', 'stylo-geo.js', 'stylo-formes.js', 'stylo-polices.js', 'stylo-icones.js'])
  vm.runInContext(fs.readFileSync(path.join(ui, f), 'utf8'), ctx, { filename: f });
const { StyloPolices: P, StyloFormes: F, StyloIcones: I } = ctx;

// une forme ({ traits: [{ points }], l, h }, centrée, y vers le haut) → chemin SVG en mm, y vers le bas, origine au centre
const chemin = (forme) => forme.traits.map((t) => 'M' + t.points.map(([x, y]) => `${x.toFixed(2)} ${(-y).toFixed(2)}`).join('L')).join('');
const texte = (chaine, police, hauteur, alignement = 'centre') => {
  const f = P.formeTexte(chaine, { police, hauteur, alignement, interligne: 1.5 });
  return { d: chemin(f), l: +f.l.toFixed(2), h: +f.h.toFixed(2) };
};
const icone = (id, taille) => { const f = I.forme(id, { taille }); return f && { d: chemin(f), l: f.l, h: f.h }; };
const premiere = (mot) => (I.chercher(mot)[0] || {}).id;

const sortieJson = {
  textes: {
    bonneAnnee: texte('Bonne année', 'attachee', 12),
    annee: texte('2027', 'moderne', 11),
    verso1: texte('Que 2027 vous apporte', 'manuscrite', 7),
    verso2: texte('de belles impressions !', 'manuscrite', 7),
    signature: texte('Léa et Malo', 'attachee', 8)
  },
  icones: Object.fromEntries(['flocon', 'sapin', 'etoile', 'lune'].map((m) => [m, (() => { const id = premiere(m); return id ? { id, ...icone(id, 18) } : null; })()])),
  polices: P.LISTE.map((p) => ({ id: p.id, nom: p.nom[0], style: p.style[0], svg: P.apercu(p.id) })),
  formes: { categories: F.CATEGORIES.map((c) => c.nom[0]), liste: F.TYPES.filter((t) => t.categorie === F.CATEGORIES[0].id).map((t) => ({ id: t.id, nom: t.nom[0], svg: F.apercu(t.id) })) },
  iconesPalette: { categories: I.CATEGORIES.map((c) => c.nom[0]), liste: I.chercher('', 'fetes').slice(0, 15).map((x) => ({ id: x.id, nom: x.nom[0], svg: I.svg(x.id) })) }
};
fs.writeFileSync(sortie, JSON.stringify(sortieJson));
console.log('textes', Object.keys(sortieJson.textes).length, 'icônes', Object.entries(sortieJson.icones).map(([k, v]) => k + '=' + (v && v.id)).join(' '),
  'polices', sortieJson.polices.length, 'formes', sortieJson.formes.liste.length, 'palette', sortieJson.iconesPalette.liste.length, 'octets', fs.statSync(sortie).size);
