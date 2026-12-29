// Prend les photos du site dans la 3D : NODE_MODULES=<three 0.187, meshoptimizer, esbuild (ou ESBUILD=son chemin)> node outils/photos.mjs [nom…]
import { createRequire } from 'node:module'; import { spawnSync } from 'node:child_process'; import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const ici = path.join(import.meta.dirname, '..'), BANC = process.env.BANC || os.homedir() + '/Library/Application Support/fr.onedrop3d.gestion/banc-maquette'; process.env.PLAYWRIGHT_BROWSERS_PATH ||= BANC + '/navigateurs';
const { webkit } = createRequire(BANC + '/')('playwright'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'photos-'));
const PHOTOS = {
  'stylo-monte': { voir: ['portique', 'tete'], dir: [.62, -1, .3], cible: [8, -52, 352], large: 215, w: 1600, h: 1100 },
  'stylo-dessine': { voir: ['portique', 'lit'], leve: 264, bouge: [-22, 28], dir: [.5, -1, .62], cible: [-6, -25, 325], large: 330, w: 1600, h: 1100 },
  'stylo-base': { voir: ['lit'], dir: [.35, -1, 1.25], cible: [-14, -12, 30], large: 330, w: 1600, h: 1100 },
  'ecran': { voir: null, dir: [0, -1, 1], cible: [2, -240.6, -21.4], large: 158, w: 1900, h: 860, haut: [0, 1, 1], fov: 6, sombre: 2.4, coupe: [[[1, 0, 0], 72.2], [[-1, 0, 0], 72.2], [[0, -1, -1], 33.2]] }
};
const r = spawnSync(process.env.ESBUILD || process.env.NODE_MODULES + '/.bin/esbuild', [ici + '/outils/photos.src.js', '--bundle', '--format=esm', '--outfile=' + tmp + '/photos.js', '--log-level=warning'], { env: { ...process.env, NODE_PATH: process.env.NODE_MODULES }, encoding: 'utf8' }); if (r.status !== 0) { console.error(r.error || r.stderr); process.exit(1); }
const types = { '.js': 'text/javascript', '.html': 'text/html', '.webp': 'image/webp', '.png': 'image/png' };
const srv = http.createServer((q, s) => { const u = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (u === '/') { s.writeHead(200, { 'content-type': 'text/html' }); return s.end('<canvas></canvas>'); } fs.readFile(u === '/photos.js' ? tmp + u : ici + u, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(u)] || 'application/octet-stream' }); s.end(d); }); }); await new Promise((o) => srv.listen(0, '127.0.0.1', o));
const nav = await webkit.launch(), p = await nav.newPage(); p.on('pageerror', (e) => console.log('ERREUR', e.message)); p.on('console', (m) => m.type() === 'error' && console.log(m.text())); await p.goto(`http://127.0.0.1:${srv.address().port}/`);
await p.evaluate(async () => {
  // la feuille : le vrai tracé montré en haut de page
  const t = await (await fetch('pf-trace.json')).json(), P = 9, c = document.createElement('canvas'); c.width = t.w * P; c.height = t.h * P; const k = c.getContext('2d'); k.fillStyle = '#fffdf7'; k.fillRect(0, 0, c.width, c.height); k.lineCap = k.lineJoin = 'round'; k.lineWidth = P * 1.1;
  for (const s of t.stylos) { k.strokeStyle = s.couleur; for (const l of s.traits) { k.beginPath(); for (let i = 0; i < l.length; i += 2) k.lineTo(l[i] * P, (t.h - l[i + 1]) * P); k.stroke(); } }
  window.st = await (await import('/photos.js')).studio(document.querySelector('canvas'), 'images/imprimante/accueil-image.webp', c.toDataURL());
});
for (const n of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(PHOTOS)) {
  const u = await p.evaluate((o) => { st.montrer(o.voir); st.m.lit(o.leve || 0); st.m.tete(...(o.bouge || [0, 0])); return st.photo(o); }, PHOTOS[n]);
  fs.writeFileSync(`${tmp}/${n}.png`, Buffer.from(u.split(',')[1], 'base64'));
}
await nav.close(); srv.close();
// en WebP ; la façade de l'écran est détourée, et sa molette découpée à part (elle tourne sur la page)
const PY = process.env.PYTHON || BANC + '/python/bin/python', w = spawnSync(PY, ['-I', '-c', `
import sys, os
from PIL import Image, ImageDraw, ImageEnhance
tmp, sortie = sys.argv[1:]
def garder(im, n): im.save(f'{sortie}/{n}.webp', quality=86, method=6); print(n, im.size, round(os.path.getsize(f'{sortie}/{n}.webp') / 1024), 'Ko')
for f in sorted(os.listdir(tmp)):
    if not f.endswith('.png'): continue
    im = Image.open(f'{tmp}/{f}').convert('RGBA'); n = f[:-4]
    if n != 'ecran': garder(im, n); continue
    def masque(dessin):
        m = Image.new('L', (im.width * 4, im.height * 4)); dessin(ImageDraw.Draw(m)); return m.resize(im.size, Image.LANCZOS)
    def poser(m): r = Image.new('RGBA', im.size); r.paste(im, (0, 0), m); return r
    rond = masque(lambda d: d.ellipse([(1602 - 119) * 4, (480 - 119) * 4, (1602 + 119) * 4, (480 + 119) * 4], fill=255))
    im = Image.composite(ImageEnhance.Brightness(im).enhance(1.7), im, rond)
    garder(poser(masque(lambda d: d.polygon([(x * 4, y * 4) for x, y in [(131, 39), (1722, 39), (1761, 76), (1761, 808), (1722, 847), (131, 847), (91, 808), (91, 76)]], fill=255))).crop((90, 38, 1762, 848)), 'facade')
    garder(poser(rond).crop((1481, 359, 1723, 601)), 'molette')
`, tmp, ici + '/images/printforge'], { encoding: 'utf8' }); process.stdout.write(w.stdout + w.stderr);
