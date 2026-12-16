// Vérifie la maquette construite dans Chromium ou WebKit : une capture par vue (#bureau, #tablette, #pliant, #telephone)
// à 1440×900, 1180×820, 840×900 et 412×915, puis des états de l'atelier ; et pour chaque capture : texte de moins de
// 16 px, texte coupé, commandes qui se chevauchent, contraste du texte mesuré sur les pixels de la capture, verre WebGL
// dessiné ou aspect de secours, erreurs de la page.
// node outils/verifier.mjs <dossier dist> <dossier des captures> <chromium|webkit>
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const [dist, SORTIE, NAV] = process.argv.slice(2);
const banc = process.env.HOME + '/Library/Application Support/fr.onedrop3d.gestion/banc-maquette';
const pw = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'pw');
process.env.PLAYWRIGHT_BROWSERS_PATH = NAV === 'webkit' ? banc + '/navigateurs' : pw + '/navigateurs';
const pwMod = createRequire((NAV === 'webkit' ? banc : pw) + '/')('playwright');
fs.mkdirSync(SORTIE, { recursive: true });

const port = await new Promise((ok) => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => ok(p)); }); });
const serveur = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1', '--directory', dist], { stdio: 'ignore' });
const base = `http://127.0.0.1:${port}/index.html`;
for (let i = 0; i < 50; i++) { try { await fetch(base); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }

const navigateur = await pwMod[NAV].launch(NAV === 'chromium' ? { args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] } : {});
const TAILLES = [[1440, 900], [1180, 820], [840, 900], [412, 915]];
const VUES = ['bureau', 'tablette', 'pliant', 'telephone'];
const rapport = [];
const erreurs = [];

// ce que la page mesure d'elle-même : textes (boîte, couleur, taille), débordements, chevauchements, verre
const mesurer = (p) => p.evaluate(() => {
  // visible : a une taille, pas caché, et son centre n'est coupé par aucun parent qui défile ou rogne
  const vu = (e) => {
    const r = e.getBoundingClientRect(), s = getComputedStyle(e);
    if (!(r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth)) return false;
    const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    for (let x = e.parentElement; x && x !== document.body; x = x.parentElement) {
      const t = getComputedStyle(x);
      if (/(auto|scroll|hidden|clip)/.test(t.overflowX + t.overflowY)) { const q = x.getBoundingClientRect(); if (cx < q.left || cx > q.right || cy < q.top || cy > q.bottom) return false; }
    }
    // couvert par un tiroir, une page ou une fenêtre : pas vu
    const dessus = document.elementFromPoint(cx, cy);
    return !!dessus && (e.contains(dessus) || dessus.contains(e) || dessus.closest('[data-glass-host]') === e.closest('[data-glass-host]') && !!e.closest('[data-glass-host]'));
  };
  const textes = [];
  const marcheur = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const deja = new Set();
  while (marcheur.nextNode()) {
    const n = marcheur.currentNode, e = n.parentElement;
    if (!e || deja.has(e) || !n.textContent.trim() || e.closest('svg, [aria-hidden="true"], .sr-only, script, style')) continue;
    if (!vu(e)) continue;
    deja.add(e);
    const r = document.createRange(); r.selectNodeContents(n);
    const b = r.getBoundingClientRect();
    if (b.width < 2 || b.height < 2) continue;
    const s = getComputedStyle(e);
    const inactif = !!e.closest(':disabled, [aria-disabled="true"], [data-disabled]');
    textes.push({ t: n.textContent.trim().slice(0, 40), x: b.left, y: b.top, w: b.width, h: b.height, c: s.color, fs: parseFloat(s.fontSize), inactif });
  }
  const petits = textes.filter((x) => x.fs < 15.5).map((x) => `${x.t} (${x.fs}px)`);
  const coupes = [...document.querySelectorAll('body *')].filter((e) => {
    if (!vu(e) || e.closest('svg') || !e.textContent.trim() || e.children.length > 3 || e.matches('.cadre, .app, .sr-only')) return false;
    const s = getComputedStyle(e);
    return (s.overflowX === 'hidden' || s.textOverflow === 'ellipsis') && e.scrollWidth > e.clientWidth + 2 && !['.panneau-corps', '.defile'].some((c) => e.matches(c));
  }).map((e) => `${e.tagName.toLowerCase()}.${[...e.classList].join('.')} « ${e.textContent.trim().slice(0, 30)} » ${e.scrollWidth}>${e.clientWidth}`);
  const commandes = [...document.querySelectorAll('button, input:not([type=hidden]), select, textarea, summary, [role=radio], [role=tab], [role=menuitem], [role=switch], [role=checkbox], [role=slider]')].filter(vu);
  const chevauchements = [];
  for (let i = 0; i < commandes.length; i++) for (let j = i + 1; j < commandes.length; j++) {
    const a = commandes[i], b = commandes[j];
    if (a.contains(b) || b.contains(a)) continue;
    const r = a.getBoundingClientRect(), q = b.getBoundingClientRect();
    const w = Math.min(r.right, q.right) - Math.max(r.left, q.left), h = Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top);
    if (w > 4 && h > 4 && w * h > 0.2 * Math.min(r.width * r.height, q.width * q.height)) {
      const nom = (e) => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 30);
      chevauchements.push(`${nom(a)} ⟷ ${nom(b)}`);
    }
  }
  const cadre = document.querySelector('.cadre').getBoundingClientRect();
  const dehors = [...document.querySelectorAll('.cadre button, .cadre input, .cadre [role=radio]')].filter(vu).filter((e) => {
    const r = e.getBoundingClientRect();
    let x = e.parentElement; while (x && x !== document.body) { const s = getComputedStyle(x); if (/(auto|scroll|hidden)/.test(s.overflowX + s.overflowY)) return false; x = x.parentElement; }
    return r.right > cadre.right + 1 || r.left < cadre.left - 1 || r.bottom > cadre.bottom + 1;
  }).map((e) => (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30));
  const hotes = [...document.querySelectorAll('[data-glass-host]')].filter(vu);
  const gl = !!document.createElement('canvas').getContext('webgl2');
  const toiles = [...document.querySelectorAll('canvas')].filter(vu).length;
  return { textes, petits, coupes: [...new Set(coupes)], chevauchements: [...new Set(chevauchements)], dehors, verre: { webgl2: gl, hotes: hotes.length, prets: hotes.filter((h) => 'glassReady' in h.dataset).length, toiles } };
});

// le contraste de chaque texte, sur les pixels réels de la capture : la couleur de fond la plus fréquente de sa boîte
async function contrastes(png, textes) {
  const p = await navigateur.newPage();
  const res = await p.evaluate(async ({ b64, textes }) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
    const k = img.width / innerWidth > 1.5 ? img.width / innerWidth : 1;
    const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const L = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const rapportC = (a, b) => { const [x1, x2] = [L(a), L(b)].sort((m, n) => n - m); return (x1 + 0.05) / (x2 + 0.05); };
    const out = [];
    for (const t of textes) {
      if (t.inactif) continue;
      const m = /rgba?\(([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/.exec(t.c); if (!m) continue;
      const coul = [+m[1], +m[2], +m[3]];
      const bx = Math.max(0, Math.round(t.x * k)), by = Math.max(0, Math.round(t.y * k)), bw = Math.min(c.width - bx, Math.round(t.w * k)), bh = Math.min(c.height - by, Math.round(t.h * k));
      if (bw < 2 || bh < 2) continue;
      const d = x.getImageData(bx, by, bw, bh).data, h = new Map();
      for (let i = 0; i < d.length; i += 4) { const q = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3); h.set(q, (h.get(q) || 0) + 1); }
      // le fond : la couleur la plus fréquente qui n'est pas celle du texte
      const tri = [...h.entries()].sort((a, b) => b[1] - a[1]);
      let fond = null;
      // (seuil bas : un texte presque invisible sur son fond doit sortir, pas être pris pour son propre fond)
      for (const [q] of tri) { const f = [((q >> 10) & 31) * 8 + 4, ((q >> 5) & 31) * 8 + 4, (q & 31) * 8 + 4]; if (rapportC(f, coul) > 1.06) { fond = f; break; } }
      if (!fond) continue;
      const r = rapportC(coul, fond);
      if (r < 4.5) out.push(`${t.t} : ${r.toFixed(2)}:1 (texte ${coul.join(',')}, fond ${fond.join(',')})`);
    }
    return out;
  }, { b64: png.toString('base64'), textes });
  await p.close();
  return res;
}

async function prendre(p, nom, etat = '') {
  await p.waitForTimeout(900);
  const fichier = path.join(SORTIE, `${nom}.png`);
  const png = await p.screenshot({ path: fichier });
  const m = await mesurer(p);
  const bas = await contrastes(png, m.textes);
  const ligne = { capture: path.basename(fichier), etat, verre: m.verre, petits: m.petits.slice(0, 8), coupes: m.coupes.slice(0, 8), chevauchements: m.chevauchements.slice(0, 8), dehors: m.dehors.slice(0, 8), contraste: bas.slice(0, 10), nContraste: bas.length };
  rapport.push(ligne);
  console.log(`${nom} : verre ${m.verre.prets}/${m.verre.hotes} (webgl2 ${m.verre.webgl2}, toiles ${m.verre.toiles}) · <16px ${m.petits.length} · coupés ${m.coupes.length} · chevauchements ${m.chevauchements.length} · hors cadre ${m.dehors.length} · contraste<4,5 ${bas.length}`);
}

async function ouvrir(l, h, vue, sombre = false) {
  const ctx = await navigateur.newContext({ viewport: { width: l, height: h }, colorScheme: sombre ? 'dark' : 'light', hasTouch: vue !== 'bureau', reducedMotion: 'no-preference' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => erreurs.push(`${vue} ${l}×${h} : ${e}`));
  p.on('console', (m) => { if (m.type() === 'error') erreurs.push(`${vue} ${l}×${h} console : ${m.text()}`); });
  await p.goto(`${base}#${vue}`);
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(1200);
  // WebKit sans écran : la première image peut être fausse ; on remue la fenêtre d'un pixel (banc-maquette)
  if (NAV === 'webkit') { await p.setViewportSize({ width: l, height: h + 1 }); await p.setViewportSize({ width: l, height: h }); }
  return p;
}
const essai = async (nom, f) => { try { await f(); } catch (e) { console.log(`ÉCHEC ${nom} : ${String(e).split('\n')[0]}`); erreurs.push(`ÉCHEC ${nom} : ${String(e).split('\n')[0]}`); } };

try {
  // 1. chaque vue à chaque taille (RAPIDE="bureau@1440,telephone@412" : seulement celles-là, sans les états)
  const rapide = process.env.RAPIDE ? process.env.RAPIDE.split(',') : null;
  for (const [l, h] of TAILLES) for (const vue of VUES) {
    if ((rapide && !rapide.includes(`${vue}@${l}`)) || process.env.ETATS) continue;
    await essai(`${vue} ${l}`, async () => {
      const p = await ouvrir(l, h, vue);
      await prendre(p, `${NAV}-${l}x${h}-${vue}`, 'atelier, rien de choisi');
      await p.context().close();
    });
  }
  // 2. les états, sur l'ordinateur (1440×900) et sur le téléphone (412×915)
  if (!rapide) await essai('états bureau', async () => {
    const p = await ouvrir(1440, 900, 'bureau');
    const n = (s) => `${NAV}-etat-bureau-${s}`;
    await p.getByRole('button', { name: 'Ajouter', exact: false }).first().click(); await prendre(p, n('01-menu-ajouter'), 'menu Ajouter'); await p.keyboard.press('Escape');
    await p.locator('.scene .nom', { hasText: 'Bonne année' }).click(); await prendre(p, n('02-objet-texte'), 'texte choisi');
    await p.locator('.scene .nom', { hasText: 'montagnes.jpg' }).click(); await prendre(p, n('03-objet-image'), 'image choisie : façons de tracer');
    await p.locator('.panneau-col:not(.scene) .panneau-corps').evaluate((e) => { e.scrollTop = e.scrollHeight; }); await prendre(p, n('04-objet-image-bas'), 'image, bas du panneau');
    await p.locator('.scene .nom', { hasText: 'Soleil' }).click({ modifiers: ['Shift'] }); await prendre(p, n('05-plusieurs'), 'deux objets choisis');
    await p.getByRole('radio', { name: 'Remplir' }).click(); await prendre(p, n('06-outil-remplir'), 'outil Remplir');
    await p.getByRole('radio', { name: 'Sélection' }).click();
    await p.locator('.scene .nom', { hasText: '1. Carte de vœux' }).click();
    await p.locator('.panneau-col:not(.scene) .panneau-corps').evaluate((e) => { e.scrollTop = 900; }); await prendre(p, n('07-plateau-milieu'), 'plateau : stylos, tracé');
    await p.locator('.panneau-col:not(.scene) .panneau-corps').evaluate((e) => { e.scrollTop = e.scrollHeight; }); await prendre(p, n('08-plateau-bas'), 'plateau : favoris');
    await p.getByRole('radio', { name: 'Aperçu' }).first().click(); await prendre(p, n('09-apercu'), 'Aperçu, légende');
    await p.getByRole('button', { name: 'Lire' }).click(); await p.waitForTimeout(700); await prendre(p, n('10-apercu-lecture'), 'Aperçu, lecture');
    await p.getByRole('button', { name: 'Pause' }).click().catch(() => {});
    await p.getByRole('radio', { name: 'Préparer' }).first().click();
    await p.locator('.pied').getByRole('button', { name: /Envoyer/ }).click(); await prendre(p, n('11-menu-envoyer'), 'menu Envoyer');
    await p.getByRole('menuitem', { name: 'Envoyer ce plateau…' }).click(); await p.waitForTimeout(900); await prendre(p, n('12-fenetre-envoi'), 'fenêtre d’envoi');
    await p.getByRole('button', { name: 'Annuler' }).last().click(); await p.waitForTimeout(600);
    await p.getByRole('button', { name: 'Réglages' }).first().click(); await prendre(p, n('13-reglages-vitesses'), 'pages de réglages : Vitesses');
    await p.locator('.pages-liste button', { hasText: 'Chemin' }).click(); await prendre(p, n('14-reglages-chemin'), 'Chemin');
    await p.locator('.pages-liste button', { hasText: 'Pointe et pression' }).click(); await prendre(p, n('15-reglages-pointe'), 'Pointe et pression');
    await p.locator('.pages-liste button', { hasText: 'Limites' }).click(); await prendre(p, n('16-reglages-limites'), 'Limites de l’imprimante');
    await p.locator('.pages-liste button', { hasText: 'Ma trousse' }).click(); await prendre(p, n('17-trousse'), 'Ma trousse');
    await p.getByRole('button', { name: 'Tester le stylo 1 : Noir' }).click(); await prendre(p, n('18-trousse-quel-test'), 'Quel test ?');
    await p.locator('.test-carte', { hasText: 'Appui' }).click(); await prendre(p, n('19-trousse-feuille'), 'feuille de 6 essais');
    await p.locator('.test-stylo').getByRole('button', { name: 'Envoyer' }).click(); await prendre(p, n('20-trousse-numeros'), 'Quel numéro est le plus beau ?');
    await p.locator('.recherche-reglages input').fill('raccord').catch(() => {}); await prendre(p, n('21-recherche'), 'recherche d’un réglage');
    await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
    await p.waitForTimeout(400);
    await p.getByRole('button', { name: /Carte de vœux/ }).first().click(); await prendre(p, n('22-menu-projet'), 'menu Projet');
    await p.getByRole('menuitem', { name: 'Nouveau' }).click(); await prendre(p, n('23-question'), 'Enregistrer les changements ?');
    await p.getByRole('alertdialog').getByRole('button', { name: 'Annuler' }).click(); await p.waitForTimeout(700);
    await p.getByRole('button', { name: 'Ajouter', exact: false }).first().click(); await p.getByRole('menuitem', { name: 'Forme…' }).click(); await prendre(p, n('24-palette-formes'), 'palette des formes');
    await p.keyboard.press('Escape'); await p.waitForTimeout(500);
    for (const [k, onglet] of [['25', 'Imprimante'], ['26', 'Firmware'], ['27', 'Envoyer'], ['28', 'Thèmes']]) {
      await p.locator('header').getByRole('radio', { name: onglet }).click(); await p.waitForTimeout(900); await prendre(p, n(`${k}-onglet-${onglet.normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase()}`), `onglet ${onglet}`);
    }
    await p.getByRole('button', { name: 'Nouveau thème' }).click(); await prendre(p, n('29-theme-editeur'), 'éditeur de thème');
    await p.getByRole('button', { name: /^Mises à jour/ }).click(); await prendre(p, n('30-bandeau-maj'), 'bandeau de mise à jour');
    await p.context().close();
  });
  if (!rapide) await essai('états sombre', async () => {
    const p = await ouvrir(1440, 900, 'bureau', true);
    await prendre(p, `${NAV}-etat-bureau-31-sombre`, 'thème sombre du système');
    await p.locator('.scene .nom', { hasText: 'Bonne année' }).click(); await prendre(p, `${NAV}-etat-bureau-32-sombre-texte`, 'sombre, texte choisi');
    await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; }); await prendre(p, `${NAV}-etat-bureau-33-data-theme-light`, 'data-theme="light" sur un système sombre');
    await p.context().close();
    const q = await ouvrir(1440, 900, 'bureau');
    await q.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await prendre(q, `${NAV}-etat-bureau-34-data-theme-dark`, 'data-theme="dark" sur un système clair');
    await q.locator('header').getByRole('radio', { name: 'Firmware' }).click(); await q.waitForTimeout(900); await prendre(q, `${NAV}-etat-bureau-35-data-theme-dark-firmware`, 'data-theme="dark", Firmware');
    await q.context().close();
    return;
    await p.context().close();
  });
  if (!rapide) await essai('états téléphone', async () => {
    const p = await ouvrir(412, 915, 'telephone');
    const n = (s) => `${NAV}-etat-telephone-${s}`;
    await p.getByRole('button', { name: 'Scène' }).click(); await prendre(p, n('01-tiroir-scene'), 'tiroir Scène');
    await p.locator('.tiroir .nom', { hasText: 'Bonne année' }).click(); await p.waitForTimeout(500);
    await p.locator('.actions-bas').getByRole('button').nth(1).click(); await prendre(p, n('02-tiroir-panneau'), 'tiroir du panneau, texte');
    await p.keyboard.press('Escape'); await p.waitForTimeout(700);
    await p.context().close();
  });
  if (!rapide) await essai('états téléphone (réglages, onglets)', async () => {
    const p = await ouvrir(412, 915, 'telephone');
    const n = (s) => `${NAV}-etat-telephone-${s}`;
    await p.locator('.outils-haut').getByRole('button', { name: 'Réglages', exact: true }).click(); await prendre(p, n('03-reglages-liste'), 'réglages : liste des pages');
    await p.locator('.pages-liste button', { hasText: 'Ma trousse' }).click(); await prendre(p, n('04-reglages-trousse'), 'réglages : Ma trousse');
    await p.locator('.pages').getByRole('button', { name: 'Fermer', exact: true }).click(); await p.waitForTimeout(700);
    await p.locator('.barre-bas button', { hasText: 'Firmware' }).click(); await prendre(p, n('05-firmware'), 'onglet Firmware (Android)');
    await p.locator('.barre-bas button', { hasText: 'Imprimante' }).click(); await prendre(p, n('06-imprimante'), 'onglet Imprimante');
    await p.context().close();
  });
  if (!rapide) await essai('états pliant', async () => {
    const p = await ouvrir(840, 900, 'pliant');
    await p.locator('.outils-haut').getByRole('button', { name: 'Scène' }).click(); await prendre(p, `${NAV}-etat-pliant-01-tiroir-scene`, 'tiroir Scène (gauche)');
    await p.locator('.tiroir').getByRole('button', { name: /^Fermer/ }).click(); await p.waitForTimeout(600);
    await p.getByRole('button', { name: 'Réglages' }).first().click(); await prendre(p, `${NAV}-etat-pliant-02-reglages`, 'pages de réglages');
    await p.context().close();
  });
} finally {
  await navigateur.close();
  serveur.kill();
  fs.writeFileSync(path.join(SORTIE, `verification-${NAV}.json`), JSON.stringify({ rapport, erreurs }, null, 1));
  console.log(`${rapport.length} captures ; erreurs : ${erreurs.length}`);
  for (const e of erreurs.slice(0, 15)) console.log('  ' + e);
}
