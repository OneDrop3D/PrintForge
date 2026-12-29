// Refait les images de l'imprimante la nuit (repli de la 3D, accueil, partage) : site servi sur l'adresse donnée.
//   node outils/heros.mjs http://127.0.0.1:8742 [langue…] : avec des langues, seulement leurs images de partage
import { createRequire } from 'node:module'; import { spawnSync } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const BANC = process.env.BANC || os.homedir() + '/Library/Application Support/fr.onedrop3d.gestion/banc-maquette'; process.env.PLAYWRIGHT_BROWSERS_PATH ||= BANC + '/navigateurs';
const { webkit } = createRequire(BANC + '/')('playwright'), ici = path.join(import.meta.dirname, '..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'heros-')), nav = await webkit.launch(), langues = process.argv.slice(3); if (langues.length) fs.mkdirSync(path.join(ici, 'partage'), { recursive: true });
await Promise.all((langues.length ? langues.map((l) => [l, 1200, 630, 1]) : [['nuit', 1500, 900], ['atelier', 980, 620], ['partage', 1200, 630, 1]]).map(async ([n, width, height, texte]) => {
  const p = await nav.newPage({ viewport: { width, height }, reducedMotion: 'reduce', deviceScaleFactor: 2 }); await p.goto(process.argv[2] + (langues.length ? '/' + n : '') + '/index.html');
  await p.addStyleTag({ content: `#imprimante3d{position:fixed!important;inset:0!important;z-index:98}#imprimante3d .vue3d{position:absolute!important;inset:0!important;aspect-ratio:auto!important}.legende3d,.touche,.revoir{display:none!important}
    #titre-partage{position:fixed;z-index:99;left:48px;top:170px;width:400px;color:#f2f0ea}#titre-partage h1{font-size:50px;line-height:1.06;margin:0 0 20px;color:inherit}#titre-partage h1{hyphens:auto}#titre-partage p{font-size:20px;line-height:1.55;margin:0;color:#c3ccd2}` });
  if (texte) await p.evaluate(() => { const d = document.createElement('div'); d.id = 'titre-partage'; const h = document.querySelector('h1').cloneNode(true), q = document.createElement('p'); q.textContent = document.querySelector('.tete p.chapeau').textContent; d.append(h, q); document.body.append(d); });
  await p.waitForSelector('#imprimante3d .vive', { timeout: 30000 }); await p.waitForTimeout(2500); await p.screenshot({ path: `${tmp}/${n}.png` });
})); await nav.close();
const r = spawnSync(process.env.PYTHON || BANC + '/python/bin/python', ['-I', '-c', `
import sys
from PIL import Image
t, s, *langues = sys.argv[1:]
for n, f, d in [(l, f'partage/{l}.jpg', (1200, 630)) for l in langues] or (('nuit', 'images/printforge/nuit.webp', (1500, 900)), ('atelier', 'images/printforge/atelier.webp', (980, 620)), ('partage', 'partage-printforge.jpg', (1200, 630))):
    Image.open(f'{t}/{n}.png').convert('RGB').resize(d, Image.LANCZOS).save(f'{s}/{f}', quality=86); print(f)
`, tmp, ici, ...langues], { encoding: 'utf8' }); process.stdout.write(r.stdout + r.stderr);
