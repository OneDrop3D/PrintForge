// Range le modèle allégé dans un seul fichier : node modele.mjs one.json pieces.json sortie.bin
// Format : longueur de l'en-tête (4 octets), en-tête JSON, puis les tableaux compressés par meshoptimizer.
import fs from 'node:fs';
const [one, pieces, sortie] = process.argv.slice(2), lire = (f) => JSON.parse(fs.readFileSync(f)).d;
const PLUS = /^(clip\d|bloc|loquet\d|bobine)$/, lots = [...lire(one), ...lire(pieces).filter((l) => PLUS.test(l.g))];
const blocs = []; let ou = 0; const range = (b64) => { const b = Buffer.from(b64, 'base64'); blocs.push(b); const r = [ou, b.length]; ou += b.length; return r; };
const tete = lots.map(({ g, c, v, m, r, n, t, p, i }) => ({ g, c, v, m, r, n, t, p: range(p), i: range(i) }));
let j = Buffer.from(JSON.stringify(tete)); j = Buffer.concat([j, Buffer.alloc((4 - j.length % 4) % 4, 32)]);
const n = Buffer.alloc(4); n.writeUInt32LE(j.length); fs.writeFileSync(sortie, Buffer.concat([n, j, ...blocs])); console.log(sortie, Math.round(fs.statSync(sortie).size / 1024) + ' Ko', lots.length, 'lots');
