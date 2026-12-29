// Refait les démonstrations de PrintForge (scenes/pf-*.webp et .json).
//   node outils/captures.mjs <adresse http ou dossier de l'interface> [--avant faux-tauri.js] [--parametres "langue=fr&modele=gen2&maj=1"] [scène…]
// Les gestes visent les textes affichés : ils marchent dans les maquettes comme dans la vraie application.
// --avant : un script lancé avant la page, par exemple celui des essais de PrintForge qui remplace Tauri par une fausse imprimante.
// Il faut playwright (webkit) et Python avec Pillow. BANC donne leur dossier.
import { createRequire } from 'node:module'; import { spawnSync } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const BANC = process.env.BANC || os.homedir() + '/Library/Application Support/fr.onedrop3d.gestion/banc-maquette'; process.env.PLAYWRIGHT_BROWSERS_PATH ||= BANC + '/navigateurs';
const { webkit } = createRequire(BANC + '/')('playwright'), PY = process.env.PYTHON || BANC + '/python/bin/python', SORTIE = path.join(import.meta.dirname, '../scenes'), L = 1250, H = 781.25;
const args = process.argv.slice(2), option = (n) => { const i = args.indexOf(n); return i < 0 ? '' : args.splice(i, 2)[1]; };
const avant = option('--avant'), par = option('--parametres') || 'langue=fr&modele=gen2&maj=1', [ou, ...voulues] = args;
if (!ou) { console.error('Donnez l’adresse ou le dossier de l’interface.'); process.exit(1); }
const depart = /^https?:/.test(ou) ? ou : pathToFileURL(path.join(path.resolve(ou), fs.existsSync(path.join(ou, 'accueil.html')) ? 'accueil.html' : 'index.html')).href;

// un geste : [quoi, cible, durée d'affichage en ms, valeur]
const SCENES = {
  'pf-imprimante': [['menu', 'Accueil', 1300], ['tourner', 'canvas', 260, 10], ['menu', 'Réglages', 1500], ['ouvrir', 'Comment la relier', 2200]],
  'pf-firmware': [['menu', 'Firmware', 1300], ['defiler', 'Première installation', 1200], ['clic', 'Ouvrir le guide en images', 1500], ['defiler', 'Mettre le firmware sur la clé USB', 1800], ['defiler', 'Reconnaître le sceau', 2200]],
  'pf-envoyer': [['menu', 'Envoyer', 1100], ['clic', 'Choisir un fichier…', 1300], ['ecrire', 'Envoyer à', 1600, 'gFerme'], ['clic', 'Envoyer et imprimer', 2600]],
  'pf-themes': [['menu', 'Thèmes', 1300], ['clic', 'Nouveau thème', 1200], ['ecrire', 'Nom', 1800, 'Océan'], ['couleur', 'Accent', 900, '#2f9bff'], ['couleur', 'Fond, en haut', 2000, '#0b2a4a']],
  'pf-stylo': [['menu', 'Stylo', 1200], ['clic', 'Ajouter', 900], ['clic', '^Texte$', 1200], ['ecrire', '^Texte$', 1600, 'Merci Mamie !'], ['clic', '^Ajouter$', 700], ['clic', 'Forme…', 1100], ['clic', '^Cœur$', 1500], ['clic', 'Aperçu', 2600]],
  'pf-manuel': [['menu', 'Manuel', 1300], ['clic', 'Graisser le rail linéaire X', 1400], ['defiler', 'Repérer le rail X', 1500], ['defiler', 'Trouver le trou de graissage', 2200]],
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-')), nav = await webkit.launch();
const texte = (t) => (/^\^.*\$$/.test(t) ? new RegExp(t) : new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')); // « ^Texte$ » : ce nom exact
async function scene(nom) {
  const p = await nav.newPage({ viewport: { width: L, height: Math.round(H) }, deviceScaleFactor: 1.6, reducedMotion: 'reduce' }), plans = []; let n = 0;
  p.on('pageerror', (e) => console.log(nom, 'erreur de page :', e.message)); if (avant) await p.addInitScript({ path: avant });
  await p.goto(depart + (depart.includes('?') ? '&' : '?') + par);
  const propre = () => p.evaluate(() => { for (const x of document.querySelectorAll('.exemple,p')) if (x.matches('.exemple') || /^\s*Bientôt/.test(x.textContent)) x.hidden = true, x.style.display = 'none'; });
  const photo = async (plan) => { await p.waitForLoadState('load'); await propre(); await p.waitForTimeout(450); await p.screenshot({ path: `${tmp}/${nom}-${n++}.png`, caret: 'hide' }); plans.push(plan); };
  const visible = async (l) => { for (const x of await l.all()) if (await x.isVisible()) return x; };
  const trouver = async (t) => { for (const l of [p.getByRole('button', { name: texte(t) }), p.getByRole('link', { name: texte(t) }), p.locator('summary').filter({ hasText: texte(t) }), p.getByLabel(texte(t)), p.getByRole('heading', { name: texte(t) }), p.getByText(texte(t))]) { const x = await visible(l); if (x) return x; } throw new Error(nom + ' : « ' + t + ' » introuvable'); };
  const centre = async (x) => { const b = await x.boundingBox(); return [+((b.x + b.width / 2) / L).toFixed(4), +((b.y + b.height / 2) / H).toFixed(4)]; };
  const dans = async (x) => { const b = await x.boundingBox(); if (b.y < 0 || b.y + b.height > H) { await x.evaluate((e) => e.scrollIntoView({ block: 'center' })); await photo({ d: 700 }); } };
  for (const [quoi, cible, d, valeur] of SCENES[nom]) {
    if (quoi === 'menu') { await (await visible(p.locator('nav').getByText(texte(cible)))).click(); await p.waitForLoadState('load'); await p.waitForTimeout(cible === 'Accueil' ? 3500 : 700); if (cible === 'Accueil') await p.waitForSelector('.v3d.on', { timeout: 20000 }).catch(() => {}); await photo({ d }); continue; }
    if (quoi === 'tourner') {
      const t = await visible(p.locator('main canvas')); if (!t) { console.log(nom, ': pas de 3D, geste sauté'); continue; }
      const b = await t.boundingBox(), y = b.y + b.height / 2, x0 = b.x + b.width * .3, pas = b.width * .45 / valeur; await p.mouse.move(x0, y); await p.mouse.down();
      for (let i = 1; i <= valeur; i++) { await p.mouse.move(x0 + pas * i, y); await photo({ d, m: 1, c: [+((x0 + pas * i) / L).toFixed(4), +(y / H).toFixed(4)] }); } await p.mouse.up(); continue;
    }
    const x = await trouver(cible);
    if (quoi === 'defiler') { await x.evaluate((e) => { const v = e.closest('.vue'), y = e.getBoundingClientRect().top - 40; if (v) v.scrollBy(0, y); else scrollBy(0, y); }); await photo({ d }); continue; }
    await dans(x); const c = await centre(x);
    if (quoi === 'clic' || quoi === 'ouvrir') { await x.click({ timeout: 8000 }); await p.waitForTimeout(500); }
    else {
      const mettre = (v) => x.evaluate((e, v) => { const a = e.value; e.value = v; for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true })); return a; }, v);
      // une couleur doit se voir dans l'aperçu, à gauche : dans les maquettes il est fixe, le geste est alors sauté
      const apercu = () => p.screenshot({ clip: { x: 260, y: 150, width: 380, height: 370 } }), avantCouleur = await apercu(), ancienne = await mettre(valeur); await p.waitForTimeout(500);
      if (quoi === 'couleur' && avantCouleur.equals(await apercu())) { await mettre(ancienne); console.log(nom, ': l’aperçu ne suit pas la couleur « ' + cible + ' », geste sauté'); continue; }
    }
    await photo({ d, c });
  }
  await p.close(); fs.writeFileSync(`${tmp}/${nom}.json`, JSON.stringify({ plans })); return nom;
}
const noms = voulues.length ? voulues : Object.keys(SCENES), faites = await Promise.all(noms.map((n) => scene(n).catch((e) => { console.error(e.message); process.exitCode = 1; }))); await nav.close();

// la première image entière, puis seulement le rectangle qui change
const r = spawnSync(PY, ['-I', '-c', `
import sys, json, os
from PIL import Image, ImageChops
tmp, sortie, *noms = sys.argv[1:]
for nom in noms:
    s = json.load(open(f'{tmp}/{nom}.json')); avant = None; plans = []; k = 0; poids = 0
    for i, q in enumerate(s['plans']):
        im = Image.open(f'{tmp}/{nom}-{i}.png').convert('RGB'); im = im.resize((2000, 1250), Image.LANCZOS) if im.size != (2000, 1250) else im
        b = (0, 0, 2000, 1250) if avant is None else ImageChops.difference(im, avant).convert('L').point(lambda v: 255 if v > 6 else 0).getbbox()
        if b:
            f = f'{sortie}/{nom}-{k}.webp'; im.crop(b).save(f, quality=82, method=6); poids += os.path.getsize(f); q['i'] = k; k += 1
            if k > 1: q['x'], q['y'] = b[0], b[1]
        avant = im; plans.append(q)
    avant.save(f'{sortie}/{nom}-fin.webp', quality=82, method=6)
    json.dump({'w': 2000, 'h': 1250, 'n': k, 'plans': plans}, open(f'{sortie}/{nom}.json', 'w'), separators=(',', ':'))
    print(nom, k, 'images', round(poids / 1024), 'Ko')
`, tmp, SORTIE, ...faites.filter(Boolean)], { encoding: 'utf8' }); process.stdout.write(r.stdout + r.stderr); if (r.status) process.exitCode = 1; console.log('Images brutes :', tmp);
