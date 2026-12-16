// Inventaire de la vraie interface de PrintForge (copie en lecture seule pf-base15) : une capture et la liste des
// commandes visibles pour chaque onglet, menu, page et fenêtre de l'atelier Stylo. Reprend le banc de tests/ui.mjs
// (ui/ servi en HTTP, faux pont Tauri). N'écrit que dans SORTIE.
// node outils/inventaire.mjs <dossier ui> <dossier de sortie>
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const [ui, SORTIE] = process.argv.slice(2);
const banc = process.env.HOME + '/Library/Application Support/fr.onedrop3d.gestion/banc-maquette';
process.env.PLAYWRIGHT_BROWSERS_PATH ||= banc + '/navigateurs';
const { webkit } = createRequire(banc + '/')('playwright');
fs.mkdirSync(SORTIE, { recursive: true });

const port = await new Promise((ok) => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => ok(p)); }); });
const serveur = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1', '--directory', ui], { stdio: 'ignore' });
const url = `http://127.0.0.1:${port}/index.html`;
for (let i = 0; i < 50; i++) { try { await fetch(url); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }

// le faux pont de tests/ui.mjs, tel quel
function pont(scenario) {
  window.__appels = [];
  window.__s = scenario;
  const repondre = (cmd) => {
    if (!(cmd in window.__s)) throw `commande inattendue : ${cmd}`;
    const r = window.__s[cmd];
    if (r && r.erreur) throw r.erreur;
    return structuredClone(r);
  };
  class Channel { constructor() { this.onmessage = () => {}; } }
  window.__TAURI__ = {
    core: {
      Channel,
      invoke: async (cmd, args = {}) => {
        window.__appels.push([cmd, Object.fromEntries(Object.entries(args).filter(([, v]) => !(v instanceof Channel)))]);
        for (const v of Object.values(args)) if (v instanceof Channel) for (const m of window.__s.progression || []) v.onmessage(m);
        if (cmd === 'stylo_sauvegarde_ecrire') sessionStorage.setItem('__sauvegarde', JSON.stringify({ texte: args.texte, etat: { ...args.etat, propre: false } }));
        if (cmd === 'stylo_sauvegarde_effacer') sessionStorage.removeItem('__sauvegarde');
        if (cmd === 'stylo_sauvegarde_lire' && window.__s.stylo_sauvegarde_lire === null) return JSON.parse(sessionStorage.getItem('__sauvegarde'));
        return repondre(cmd);
      }
    },
    event: { listen: async (nom, f) => { (window.__ecoutes ||= {})[nom] = f; return () => {}; } },
    dialog: {
      open: async (o) => { window.__appels.push(['dialog.open', o]); return window.__s.dialogue_fichier; },
      ask: async (texte) => { window.__appels.push(['dialog.ask', texte]); return window.__s.dialogue_oui; },
      save: async (o) => { window.__appels.push(['dialog.save', o]); return window.__s.dialogue_enregistrer; }
    },
    opener: { openUrl: async (u) => { window.__appels.push(['openUrl', u]); } },
    app: { getVersion: async () => '0.1.20' }
  };
}

const version = (source, v, beta, nom) => ({ source, version: v, beta, nom, modele: 'coreone', taille: 10, sha256: 'ab',
  url: `https://github.com/${source === 'Prusa' ? 'prusa3d' : 'OneDrop3D'}/Prusa-Firmware-Buddy/releases/download/${v}/${nom}` });
const couleursTheme = { accent: '#FF5764', page_top: '#16171B', page_bottom: '#060708', surface: '#292B2F', tab_bar: '#090A0B' };
const fiche = (id, nom, categorie, empreinte) => ({ id, nom, categorie, couleurs: couleursTheme, led: null, sons: {}, recherche: '', apercu: '', empreinte });
const SCENARIO = {
  imprimante_config: { adresse: '192.168.1.50', motDePasse: true },
  imprimante_etat: { version: { hostname: 'coreone-atelier', firmware: '9.1.0+18000.OD3D.48', printer: '7.1.0', modele: 'coreone' },
    statut: { printer: { state: 'PRINTING', temp_nozzle: 215.04, target_nozzle: 215, temp_bed: 59.9, target_bed: 60 },
      job: { id: 3, progress: 42.4, time_remaining: 3900, time_printing: 1200 } } },
  imprimantes_chercher: { imprimantes: [{ nom: 'coreone-atelier', adresse: '192.168.1.50' }], ordinateur: '192.168.1.20' },
  maj_verifier: null, maj_echec_precedent: null,
  firmware_versions: [version('OneDrop3D', 'od3d-9.1.0.51', true, 'COREONE_firmware_9.1.0-OD3D.bbf'),
    version('OneDrop3D', 'od3d-8.0.3.44', false, 'COREONE_firmware_8.0.3-OD3D.bbf'),
    version('Prusa', 'v6.4.0', false, 'COREONE_COREONE+GEN2_firmware_6.4.0.bbf')],
  firmware_cles: [{ chemin: '/Volumes/CLE-A', nom: 'CLE-A', probleme: '' }],
  mmu_detecter: { trouve: false }, mmu_versions: [],
  dialogue_oui: true,
  stylo_sauvegarde_ecrire: null, stylo_sauvegarde_lire: null, stylo_sauvegarde_effacer: null, stylo_modifie: null, stylo_fermer: null, stylo_fermeture_question: null,
  stylo_a_ouvrir: [], stylo_fichiers_existent: [],
  stylo_envoyer: { nom: 'stylo-carte.gcode', lance: true }, stylo_enregistrer: null, stylo_projet_enregistrer: null,
  dialogue_enregistrer: '/Users/moi/carte.pfstylo',
  themes_bibliotheque: { themes: [fiche('0a0a0a0a0a0a0a0a', 'Aube', 'Paysages', { id: '19cc98a3', crc: 'b67270c7', taille: 27510 }),
    fiche('0b0b0b0b0b0b0b0b', 'Circuit de nuit', '', { id: '716f7e5b', crc: '0badf00d', taille: 26746 })], categories: ['Paysages'] },
  themes_imprimante: { version: 1, budget: 2097152, used: 54256, free: 2042896, max: 32, count: 2,
    themes: [{ id: '19cc98a3', slot: 0, name: 'Aube', category: 'Paysages', size: 27510, crc: 'b67270c7', active: true },
      { id: '716f7e5b', slot: 1, name: 'Circuit de nuit', category: '', size: 26746, crc: '64ece554', active: false }] },
  theme_enregistrer: null, theme_sources: {}, theme_fichier: []
};

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="80mm" viewBox="0 0 100 80">
  <style>.r { stroke: #E53935; fill: none }</style>
  <rect x="5" y="5" width="90" height="70" rx="5" fill="none" stroke="black"/>
  <path class="r" d="M10 70 L50 10 L90 70"/></svg>`;

const navigateur = await webkit.launch();
const erreurs = [];
async function ouvrir(scenario = {}, sombre = false) {
  const c = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: sombre ? 'dark' : 'light' });
  const p = await c.newPage();
  p.on('pageerror', (e) => erreurs.push(String(e)));
  await p.addInitScript(pont, { ...SCENARIO, ...scenario });
  await p.goto(url);
  return p;
}
// les commandes visibles : zone (section, panneau, fenêtre), type, id, nom lu
const lister = (p) => p.evaluate(() => {
  const vu = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && !e.closest('[hidden]'); };
  const nom = (e) => (e.getAttribute('aria-label') || (e.labels && e.labels[0] && e.labels[0].innerText) || e.innerText || e.title || e.placeholder || e.value || '').replace(/\s+/g, ' ').trim().slice(0, 90);
  const zone = (e) => {
    const z = e.closest('dialog, .pages, .test-stylo, aside, section.centre, .atelier-haut, header, .bandeau, section.carte, section, main');
    if (!z) return '';
    const h = z.querySelector('h2, h3');
    return (z.id || z.className || z.tagName) + (h ? ' / ' + h.innerText.trim() : '');
  };
  return [...document.querySelectorAll('button, input, select, textarea, summary, [role=tab], [role=menuitem], [role=separator], canvas')]
    .filter(vu).map((e) => {
      const v = e.tagName === 'SELECT' ? (e.selectedOptions[0] || {}).textContent : e.type === 'checkbox' || e.type === 'radio' ? (e.checked ? '[x]' : '[ ]') : e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' ? e.value : (e.getAttribute('aria-pressed') === 'true' ? '(choisi)' : '');
      return [zone(e), e.tagName.toLowerCase() + (e.type && e.tagName !== 'BUTTON' ? ':' + e.type : '') + (e.getAttribute('role') ? '[' + e.getAttribute('role') + ']' : ''), e.id, nom(e), v || ''].join(' | ');
    });
});
let n = 0;
async function prendre(p, nom) {
  n++;
  const f = String(n).padStart(2, '0') + '-' + nom;
  await p.waitForTimeout(250);
  await p.screenshot({ path: path.join(SORTIE, f + '.png') });
  fs.writeFileSync(path.join(SORTIE, f + '.txt'), (await lister(p)).join('\n') + '\n');
  console.log('ok  ' + f);
}
async function etape(nom, f) { try { await f(); } catch (e) { console.log('ÉCHEC ' + nom + ' : ' + String(e).split('\n')[0]); } }
const menu = async (p, ouvrirS, choix) => { await p.click(ouvrirS); if (choix) await p.click(choix); };

try {
  // ---------- les onglets ----------
  await etape('onglets', async () => {
    const p = await ouvrir();
    await p.waitForFunction(() => document.querySelector('#eEtat').textContent);
    await prendre(p, 'imprimante');
    await p.click('#chercher').catch(() => {});
    await p.waitForTimeout(300);
    await prendre(p, 'imprimante-recherche');
    await p.click('#onglet-firmware');
    await p.waitForTimeout(500);
    await prendre(p, 'firmware');
    await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await prendre(p, 'firmware-bas');
    await p.click('#onglet-envoyer');
    await prendre(p, 'envoyer');
    await p.click('#onglet-themes');
    await p.waitForFunction(() => document.querySelectorAll('#themesListe .tuile').length === 2);
    await p.click('#imprimanteLire');
    await p.waitForTimeout(300);
    await prendre(p, 'themes');
    await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await prendre(p, 'themes-bas');
    await p.evaluate(() => window.scrollTo(0, 0));
    await p.click('#themeNouveau');
    await p.waitForTimeout(300);
    await prendre(p, 'themes-editeur');
    await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await prendre(p, 'themes-editeur-bas');
    await p.context().close();
  });
  await etape('mise à jour', async () => {
    const p = await ouvrir({ maj_verifier: { version: '0.1.21', notes: '# OneDrop PrintForge 0.1.21\n\n- **Stylo** : réglage guidé.', page: 'https://github.com/OneDrop3D/mises-a-jour/releases' } });
    await p.waitForSelector('#bandeau:not([hidden])');
    await prendre(p, 'bandeau-mise-a-jour');
    await p.context().close();
  });

  // ---------- l'atelier Stylo ----------
  await etape('atelier', async () => {
    const p = await ouvrir();
    await p.click('#onglet-stylo');
    await p.waitForTimeout(400);
    await prendre(p, 'stylo-vide');
    await menu(p, '#styloMenuProjet');
    await prendre(p, 'stylo-menu-projet');
    await p.keyboard.press('Escape');
    await menu(p, '#styloMenuAjouter');
    await prendre(p, 'stylo-menu-ajouter');
    await p.keyboard.press('Escape');
    // un dessin SVG à deux couleurs, un texte, un cœur
    await p.setInputFiles('#styloFichier', { name: 'carte.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(SVG) });
    await p.waitForFunction(() => document.querySelectorAll('#styloObjets li').length === 1 && document.querySelectorAll('#styloListe .stylo').length === 2);
    await prendre(p, 'stylo-objet-svg');
    await menu(p, '#styloMenuObjet');
    await prendre(p, 'stylo-menu-objet');
    await p.keyboard.press('Escape');
    await menu(p, '#styloMenuAjouter', '#styloAjoutTexte');
    await p.fill('#styloTexte', 'Bonne année');
    await prendre(p, 'stylo-objet-texte');
    await p.click('#styloPolice');
    await prendre(p, 'stylo-menu-police');
    await p.keyboard.press('Escape');
    await menu(p, '#styloMenuAjouter', '#styloAjoutForme');
    await p.waitForSelector('#styloPalette[open]');
    await prendre(p, 'palette-formes');
    await p.locator('#styloPalette .palette-item', { hasText: 'Cœur' }).click();
    await prendre(p, 'stylo-objet-forme');
    await menu(p, '#styloMenuAjouter', '#styloAjoutIcone');
    await p.waitForSelector('#styloPalette[open]');
    await prendre(p, 'palette-icones');
    await p.click('#styloPaletteFermer');
    // une image : les façons de la tracer
    const png = Buffer.from(await p.evaluate(() => {
      const c = Object.assign(document.createElement('canvas'), { width: 600, height: 400 }), x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, 600, 400);
      const g = x.createRadialGradient(300, 200, 20, 300, 200, 190); g.addColorStop(0, '#222'); g.addColorStop(1, '#ddd');
      x.fillStyle = g; x.beginPath(); x.arc(300, 200, 170, 0, 2 * Math.PI); x.fill();
      return c.toDataURL('image/png').split(',')[1];
    }), 'base64');
    await p.setInputFiles('#styloFichier', { name: 'photo.png', mimeType: 'image/png', buffer: png });
    await p.waitForFunction(() => document.querySelectorAll('#styloObjets li').length === 4, null, { timeout: 15000 });
    await p.waitForTimeout(800);
    await prendre(p, 'stylo-objet-image');
    // les outils
    await p.click('#styloOutils [data-outil="remplir"]');
    await prendre(p, 'stylo-outil-remplir');
    await p.click('#styloOutils [data-outil="pinceau"]');
    await prendre(p, 'stylo-outil-pinceau');
    await p.keyboard.press('Escape');
    // plusieurs objets
    await p.locator('#styloObjets .objet-nom', { hasText: 'Cœur' }).click();
    await p.locator('#styloObjets .objet-nom', { hasText: 'Bonne année' }).click({ modifiers: ['Shift'] });
    await prendre(p, 'stylo-plusieurs');
    await p.click('#styloPlusieursFini');
    // rien de choisi : le panneau du plateau (stylos, tracé, favoris)
    await p.click('#styloFini').catch(() => {});
    await p.keyboard.press('Escape');
    await p.waitForTimeout(300);
    await prendre(p, 'stylo-plateau');
    await p.locator('#styloPanneauCorps .panneau-defile').evaluate((e) => { e.scrollTop = e.scrollHeight; });
    await prendre(p, 'stylo-plateau-bas');
    await p.click('#styloFavorisRanger');
    await prendre(p, 'stylo-favoris-ranger');
    await p.click('#styloFavorisRanger');
    // la scène : ⋯ d'un objet et d'un plateau ; un 2e plateau
    await p.click('#styloPlateauPlus');
    await p.click('#styloPlateauxListe .plateau-carte >> nth=0');
    const ligne = p.locator('#styloObjets li').nth(0);
    await ligne.hover();
    await ligne.getByLabel(/^Plus d’actions sur/).click();
    await prendre(p, 'scene-menu-objet');
    await p.keyboard.press('Escape');
    const noeud = p.locator('#styloArbre .plateau-noeud').nth(0);
    await noeud.getByLabel(/^Plus d’actions sur/).click();
    await prendre(p, 'scene-menu-plateau');
    await p.keyboard.press('Escape');
    // Aperçu, sa légende ; le menu Envoyer
    await p.click('[data-vue-centre="apercu"]');
    await p.waitForTimeout(800);
    await p.click('#styloLegende summary');
    await prendre(p, 'stylo-apercu');
    await p.click('[data-vue-centre="preparer"]');
    await menu(p, '#styloEnvoyer');
    await prendre(p, 'stylo-menu-envoyer');
    await p.click('#styloEnvoyerPlateau');
    await p.waitForSelector('#styloEnvoi[open]');
    await prendre(p, 'fenetre-envoi');
    await p.click('#styloEnvoiAnnuler');
    await p.click('#styloAvantEnvoi, .aide-envoi summary').catch(() => {});
    // les pages de réglages : Simple, puis Expert, chaque page
    await p.click('#styloToutRegler');
    await p.waitForSelector('#styloPages:not([hidden])');
    await prendre(p, 'reglages-simple');
    await p.click('#styloNiveaux [data-niveau="expert"]');
    const pages = await p.$$eval('#styloPagesListe button', (e) => e.map((x) => x.textContent.trim()));
    for (const nom of pages) {
      await p.locator('#styloPagesListe').getByRole('button', { name: nom, exact: true }).click();
      await prendre(p, 'reglages-' + nom.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase());
    }
    // la recherche
    await p.fill('#styloChercher', 'vitesse');
    await prendre(p, 'reglages-recherche');
    await p.fill('#styloChercher', '');
    // Ma trousse, Tester ce stylo
    await p.locator('#styloPagesListe button', { hasText: 'Ma trousse' }).first().click();
    const page = p.locator('#styloPage');
    await page.getByRole('button', { name: /^Tester le stylo 1/ }).click();
    await prendre(p, 'trousse-quel-test');
    await page.locator('.test-carte', { hasText: 'Appui' }).click();
    await prendre(p, 'trousse-test-appui');
    await page.locator('.test-stylo .bouton.principal').click();
    await p.waitForSelector('#styloEnvoi[open]');
    await prendre(p, 'fenetre-envoi-test');
    await p.click('#styloEnvoiConfirmer');
    await p.waitForSelector('.numeros', { timeout: 8000 });
    await prendre(p, 'trousse-quel-numero');
    await p.click('#styloPagesFermer');
    // une question : Nouveau projet alors que celui-ci est modifié
    await menu(p, '#styloMenuProjet', '#styloProjetNouveau');
    await p.waitForSelector('#styloQuestion[open]', { timeout: 4000 });
    await prendre(p, 'fenetre-question');
    await p.keyboard.press('Escape');
    await p.context().close();
  });
  await etape('sombre', async () => {
    const p = await ouvrir({}, true);
    await p.click('#onglet-stylo');
    await p.setInputFiles('#styloFichier', { name: 'carte.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(SVG) });
    await p.waitForFunction(() => document.querySelectorAll('#styloObjets li').length === 1);
    await prendre(p, 'stylo-sombre');
    await p.context().close();
  });
} finally {
  await navigateur.close();
  serveur.kill();
  fs.writeFileSync(path.join(SORTIE, 'erreurs-page.txt'), erreurs.join('\n') + '\n');
  console.log(`${n} captures ; erreurs de page : ${erreurs.length}`);
}
