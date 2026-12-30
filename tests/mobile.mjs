// Banc des écrans tactiles et d'Android (plan du 15/12, §4) : ui/ servi en HTTP, faux pont Tauri, navigateur Android
// simulé (son « user agent », le toucher, la taille de l'écran). WebKit (le banc de OneDrop3D) toujours ; Chromium, le
// plus proche de la WebView d'Android, si CHROMIUM = son exécutable (sinon ses essais sont sautés, et dits). Les gestes à
// plusieurs doigts passent par Chromium (CDP), WebKit n'en a pas.
// Lancer : node tests/mobile.mjs   (CAPTURES = dossier des captures aux six tailles, facultatif)
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const banc = process.env.BANC || process.env.HOME + '/Library/Application Support/fr.onedrop3d.gestion/banc-maquette';
process.env.PLAYWRIGHT_BROWSERS_PATH ||= banc + '/navigateurs';
const { webkit, chromium } = createRequire(banc + '/')('playwright');
const ui = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ui');
// les fichiers de ui/, servis par Node : Chromium ouvre plus de connexions que le petit serveur de Python n'en accepte
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const serveur = http.createServer((q, r) => {
  const f = path.join(ui, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  fs.readFile(f.startsWith(ui) ? f : ui, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(e ? '' : d); });
});
await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${serveur.address().port}/index.html`;

/** Le faux pont Tauri : chaque commande rend window.__s[commande] ({ erreur } la fait échouer) ; la touche Retour
    d'Android : window.__retour() appelle l'écoute posée par la page. */
function pont(scenario) {
  window.__appels = [];
  window.__s = scenario;
  window.__retour = null;
  class Channel { constructor() { this.onmessage = () => {}; } }
  window.__TAURI__ = {
    core: { Channel, invoke: async (cmd, args = {}) => {
      window.__appels.push([cmd, Object.fromEntries(Object.entries(args).filter(([, v]) => !(v instanceof Channel))
        .map(([k, v]) => [k, cmd === 'fichier_recu' && k === 'octets' ? atob(v).length : v]))]);
      if (cmd === 'fichier_recu') return '/cache/recus/' + args.nom;
      if (!(cmd in window.__s)) throw `commande inattendue : ${cmd}`;
      const r = window.__s[cmd];
      if (r && r.attente) await new Promise((ok) => setTimeout(ok, r.attente));
      if (r && r.erreur) throw r.erreur;
      return structuredClone(r);
    } },
    event: { listen: async () => () => {} },
    dialog: {
      open: async (o) => { window.__appels.push(['dialog.open', o]); return window.__s.dialogue_fichier; },
      ask: async (texte) => { window.__appels.push(['dialog.ask', texte]); return window.__s.dialogue_oui; },
      save: async (o) => { window.__appels.push(['dialog.save', o]); return window.__s.dialogue_enregistrer; }
    },
    opener: { openUrl: async (u) => { window.__appels.push(['openUrl', u]); }, revealItemInDir: async (c) => { window.__appels.push(['reveal', c]); } },
    app: { getVersion: async () => '0.1.0',
      onBackButtonPress: async (f) => { window.__retour = f; return { unregister: async () => { if (window.__retour === f) window.__retour = null; } }; } }
  };
}
const BASE = {
  imprimantes_liste: { active: '1', liste: [{ id: '1', nom: '', modele: 'plus', adresse: '192.168.1.50' }] }, imprimante_modifier: null,
  imprimante_config: { adresse: '192.168.1.50', motDePasse: true },
  erreur_lire: null,
  imprimante_etat: { version: { hostname: 'coreone-atelier', firmware: '9.1.0+18000.OD3D.48', printer: '7.1.0', modele: 'coreone' },
    statut: { printer: { state: 'IDLE', temp_nozzle: 24, target_nozzle: 0, temp_bed: 23, target_bed: 0 } } },
  maj_verifier: null, maj_echec_precedent: null, firmware_versions: [], mmu_versions: [], firmware_cles: [], mmu_detecter: 'absent',
  dialogue_oui: true, stylo_sauvegarde_ecrire: null, stylo_sauvegarde_lire: null, stylo_sauvegarde_effacer: null, stylo_modifie: null,
  stylo_fermer: null, stylo_fermeture_question: null, quitter: null, stylo_a_ouvrir: [], stylo_fichiers_existent: [], themes_bibliotheque: { themes: [], categories: [] }
};
const ANDROID = 'Mozilla/5.0 (Linux; Android 16; SM-F966B Build/BP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36';
const TAILLES = [[360, 780], [412, 915], [768, 840], [840, 768], [904, 1000], [1280, 800]];
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="80mm" viewBox="0 0 100 80"><rect x="5" y="5" width="90" height="70" rx="5" fill="none" stroke="black"/><path d="M10 70 L50 10 L90 70" stroke="#E53935" fill="none"/></svg>`;

const erreurs = [], resultats = [], sautes = [];
const navigateurs = { webkit: await webkit.launch() };
if (process.env.CHROMIUM) navigateurs.chromium = await chromium.launch({ executablePath: process.env.CHROMIUM });
else sautes.push('Chromium (CHROMIUM = son exécutable) : gestes à plusieurs doigts, plis, captures Chromium');

// largeur, hauteur ; android : le navigateur d'Android, au doigt (sinon un ordinateur à la souris)
async function ouvrir(moteur, scenario = {}, { largeur = 412, hauteur = 915, android = true } = {}) {
  const contexte = await navigateurs[moteur].newContext({ viewport: { width: largeur, height: hauteur }, deviceScaleFactor: largeur < 600 ? 2 : 1, locale: 'fr-FR',
    ...(android && { userAgent: ANDROID, hasTouch: true, isMobile: true }) });
  const p = await contexte.newPage();
  p.on('pageerror', (e) => erreurs.push(`${moteur} : ${e}`));
  p.on('console', (m) => { if (m.type() === 'error') erreurs.push(`${moteur} : ${m.text()}`); });
  await p.addInitScript(pont, { ...BASE, ...scenario });
  await p.goto(url);
  await p.waitForFunction(() => globalThis.StyloAtelier && document.querySelector('#onglet-accueil[aria-current]'));
  return p;
}
const appels = (p, cmd) => p.evaluate((c) => window.__appels.filter(([x]) => x === c).map(([, a]) => a), cmd);
const visible = (p, s) => p.locator(s).first().isVisible();
const style = (p, s, prop) => p.$eval(s, (e, pr) => getComputedStyle(e)[pr], prop);
const boite = (p, s) => p.$eval(s, (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, l: r.width, h: r.height }; });
// PARTIE=2/5 : un essai sur cinq, pour lancer le banc en plusieurs morceaux à la fois
const [PARTIE, PARTIES] = (process.env.PARTIE || '1/1').split('/').map(Number);
let numero = 0;
async function essai(nom, f) {
  if ((nom.startsWith('Thèmes') ? 0 : numero++) % PARTIES !== PARTIE - 1) return; // les essais des thèmes se passent un fichier : ensemble
  try { await f(); resultats.push(nom); console.log('ok  ' + nom); }
  catch (e) { process.exitCode = 1; console.error(`ÉCHEC : ${nom}\n${e.stack}`); }
}
// un onglet, ou un bouton du pied de la barre : sur téléphone, Stylo, Thèmes, Firmware, Réglages et le reste sont sous « Plus »
async function onglet(p, sel) {
  if (await visible(p, '#ongletPlus') && await p.$eval(sel, (e) => !!e.closest('.seconds')) && !(await visible(p, sel))) await p.click('#ongletPlus');
  await p.click(sel);
}
async function capture(p, nom) { if (process.env.CAPTURES) await p.screenshot({ path: path.join(process.env.CAPTURES, nom + '.png') }); }
// le pli posé par CDP : la capture de Playwright remettrait la taille de l'écran (et l'enlèverait)
async function capturePli(cdp, nom) {
  if (process.env.CAPTURES) fs.writeFileSync(path.join(process.env.CAPTURES, nom + '.png'), Buffer.from((await cdp.send('Page.captureScreenshot')).data, 'base64'));
}
async function svgPose(p) {
  await onglet(p, '#onglet-stylo');
  await p.setInputFiles('#styloFichier', { name: 'deux.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(SVG) });
  await p.waitForFunction(() => document.querySelectorAll('#styloObjets li').length === 1);
}
// des doigts posés, déplacés, levés (Chromium : Input.dispatchTouchEvent) ; points : [[x, y], …] en pixels de la page
async function toucher(p, cdp, type, points) {
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  await p.waitForTimeout(30);
}

try {
  for (const moteur of Object.keys(navigateurs)) {
    await essai(`${moteur} : téléphone (360 px) — onglets en barre du bas, tiroirs Scène et Réglages, Retour d'Android`, async () => {
      const p = await ouvrir(moteur, {}, { largeur: 360, hauteur: 780 });
      const barre = await boite(p, '.selecteur');
      assert.ok(barre.y + barre.h >= 779 && barre.l >= 359, `barre du bas : ${JSON.stringify(barre)}`);
      assert.ok(await visible(p, '#onglet-accueil svg'), 'icône des onglets');
      assert.ok(!(await visible(p, '#onglet-stylo')), 'Stylo rangé sous « Plus »');
      await p.click('#ongletPlus');
      for (const b of await p.$$('.selecteur button')) assert.ok((await b.boundingBox()).height >= 44, 'onglet de 44 px au moins');
      await capture(p, `${moteur}-360x780-plus`);
      await p.evaluate(() => window.__retour()); // Retour referme « Plus », et rien d'autre
      assert.ok(!(await visible(p, '#onglet-stylo')));
      assert.deepEqual(await appels(p, 'quitter'), []);
      await svgPose(p);
      // la feuille prend toute la largeur ; les panneaux sont des tiroirs fermés
      assert.ok((await boite(p, '#styloFeuille')).l >= 350, 'feuille pleine largeur');
      assert.ok(!(await visible(p, '#styloPanneau')) && !(await visible(p, '#styloScene')));
      assert.ok(await visible(p, '#styloTiroirReglages'));
      await p.click('#styloTiroirReglages');
      await p.waitForTimeout(300);
      assert.ok(await visible(p, '#styloPanneau') && await visible(p, '#styloObjetTitre'), 'tiroir des réglages ouvert, sur l’objet choisi');
      assert.equal(await p.getAttribute('#styloTiroirReglages', 'aria-expanded'), 'true');
      await capture(p, `${moteur}-360x780-stylo-reglages`);
      // Retour d'Android, écouté dès le lancement : il ferme le tiroir, et rien d'autre
      await p.evaluate(() => window.__retour());
      await p.waitForFunction(() => !document.querySelector('.atelier').classList.contains('tiroir-panneau'));
      assert.deepEqual(await appels(p, 'quitter'), [], 'l’application reste ouverte');
      // un menu ouvert : Retour ne ferme que lui
      await p.click('#styloMenuAjouter');
      await p.evaluate(() => window.__retour());
      await p.waitForFunction(() => document.querySelector('#styloMenuAjouterListe').hidden);
      assert.deepEqual(await appels(p, 'quitter'), []);
      // rien d'ouvert : la sauvegarde est écrite, puis l'application se ferme
      const avant = (await appels(p, 'stylo_sauvegarde_ecrire')).length;
      await p.evaluate(() => window.__retour());
      await p.waitForFunction(() => window.__appels.some(([c]) => c === 'quitter'));
      assert.equal((await appels(p, 'stylo_sauvegarde_ecrire')).length, avant + 1, 'sauvegarde écrite avant de quitter');
      // l'autre tiroir ; le bouton de repli le ferme
      await p.click('#styloTiroirScene');
      await p.waitForTimeout(300);
      assert.ok(await visible(p, '#styloArbre'));
      await p.click('#styloReplierScene');
      await p.waitForFunction(() => !document.querySelector('.atelier').classList.contains('tiroir-scene'));
      // un texte ajouté : son champ est dans le tiroir des réglages, qui s'ouvre
      await p.click('#styloMenuAjouter');
      await p.click('#styloAjoutTexte');
      await p.waitForFunction(() => document.activeElement?.id === 'styloTexte');
      assert.ok(await p.$eval('.atelier', (a) => a.classList.contains('tiroir-panneau')));
      await p.context().close();
    });

    await essai(`${moteur} : Retour d'Android ne ferme jamais PrintForge dans l'éditeur de thème ni pendant un envoi`, async () => {
      const p = await ouvrir(moteur, { envoyer_fichier: { attente: 1500, nom: 'benchy.bgcode', lance: true } }, { largeur: 412, hauteur: 915 });
      // l'éditeur de thème : Retour le ferme, comme « Fermer sans enregistrer »
      await onglet(p, '#onglet-themes');
      await p.click('#themeNouveau');
      assert.ok(await visible(p, '#editeur'));
      await p.evaluate(() => window.__retour());
      await p.waitForFunction(() => document.querySelector('#editeur').hidden && !document.querySelector('#bibliotheque').hidden);
      // un G-code en route : Retour le dit, et PrintForge reste ouvert ; une fois fini, Retour ferme
      await onglet(p, '#onglet-envoyer');
      const choix = p.waitForEvent('filechooser');
      await p.click('#choisirGcode');
      await (await choix).setFiles({ name: 'benchy.bgcode', mimeType: 'application/octet-stream', buffer: Buffer.from('GCDE') });
      await p.waitForFunction(() => !document.querySelector('#envoyerGcode').disabled);
      await p.click('#envoyerGcode');
      await p.evaluate(() => window.__retour());
      assert.ok(await visible(p, '#avisRetour'), 'avis montré');
      assert.match(await p.textContent('#avisRetour'), /Attendez la fin de l’envoi/);
      assert.deepEqual(await appels(p, 'quitter'), []);
      await p.waitForFunction(() => /c’est parti/.test(document.querySelector('#msgGcode').textContent));
      await p.evaluate(() => window.__retour());
      await p.waitForFunction(() => window.__appels.some(([c]) => c === 'quitter'));
      await p.context().close();
    });

    await essai(`${moteur} : pliant ouvert (840 px) — feuille et réglages côte à côte, scène en tiroir par-dessus la feuille`, async () => {
      const p = await ouvrir(moteur, {}, { largeur: 840, hauteur: 768 });
      await svgPose(p);
      assert.ok((await boite(p, 'header')).l <= 90 && await visible(p, '#onglet-stylo svg'), 'onglets à gauche, barre étroite');
      assert.ok(await visible(p, '#styloPanneau') && await visible(p, '#styloFeuille'));
      assert.ok(!(await visible(p, '.tiroirs')));
      const feuille = await boite(p, '#styloFeuille'), rail = await boite(p, '#styloScene');
      assert.ok(rail.l <= 45, `scène repliée en rail : ${rail.l}`);
      await p.click('#styloReplierScene');
      const ouverte = await boite(p, '#styloScene'), apres = await boite(p, '#styloFeuille');
      assert.ok(ouverte.l > 200, 'scène dépliée');
      assert.equal(apres.l, feuille.l, 'la feuille ne bouge pas : la scène passe par-dessus');
      await p.context().close();
    });

    await essai(`${moteur} : ordinateur (1 280 px, souris) — disposition d'origine, rien de tactile`, async () => {
      const p = await ouvrir(moteur, {}, { largeur: 1280, hauteur: 800, android: false });
      await svgPose(p);
      assert.ok(!(await visible(p, '.tiroirs')) && !(await visible(p, '#styloPlusieurs')));
      assert.ok((await boite(p, '#styloScene')).l > 200 && (await boite(p, '#styloPanneau')).l > 300, 'trois zones');
      await onglet(p, '#onglet-firmware');
      assert.ok(await visible(p, '#cle') && !(await visible(p, '#firmware .android-seul')), 'clé USB sur ordinateur');
      await p.waitForFunction(() => window.__appels.some(([c]) => c === 'firmware_cles'));
      await p.context().close();
    });

    await essai(`${moteur} : Android — clé USB et MMU dits en une ligne, ni cherchés ; fichiers choisis dans la page, copiés par morceaux`, async () => {
      const p = await ouvrir(moteur, { envoyer_fichier: { nom: 'benchy.bgcode', lance: true } }, { largeur: 412, hauteur: 915 });
      await onglet(p, '#onglet-firmware');
      assert.ok(await visible(p, '#firmware .android-seul'));
      assert.ok(!(await visible(p, '#cle')) && !(await visible(p, '#versionMmu')) && !(await visible(p, '#flasherMmu')));
      await p.waitForTimeout(2300);
      assert.deepEqual([await appels(p, 'firmware_cles'), await appels(p, 'mmu_detecter')], [[], []], 'rien cherché sur Android');
      await onglet(p, '#onglet-envoyer');
      assert.ok(!(await visible(p, '#cleMidi')));
      // un G-code de 2,5 Mo : trois morceaux de 1 Mo au plus, dans l'ordre, puis envoyé depuis le cache
      const choix = p.waitForEvent('filechooser');
      await p.click('#choisirGcode');
      await (await choix).setFiles({ name: 'benchy.bgcode', mimeType: 'application/octet-stream', buffer: Buffer.alloc(2_500_000, 7) });
      await p.waitForFunction(() => !document.querySelector('#envoyerGcode').disabled);
      assert.deepEqual((await appels(p, 'fichier_recu')).map((a) => [a.nom, a.debut, a.octets]),
        [['benchy.bgcode', 0, 1048576], ['benchy.bgcode', 1048576, 1048576], ['benchy.bgcode', 2097152, 402848]]);
      assert.equal(await p.textContent('#nomGcode'), 'benchy.bgcode');
      await p.click('#envoyerGcode');
      await p.waitForFunction(() => window.__appels.some(([c]) => c === 'envoyer_fichier'));
      assert.deepEqual(await appels(p, 'envoyer_fichier'), [{ chemin: '/cache/recus/benchy.bgcode', id: '1' }]);
      // un fichier d'un autre type est refusé avant toute copie
      const autre = p.waitForEvent('filechooser');
      await p.click('#choisirMidi');
      await (await autre).setFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('x') });
      await p.waitForFunction(() => /\.mid/.test(document.querySelector('#msgMidi').textContent));
      assert.equal((await appels(p, 'fichier_recu')).length, 3);
      await capture(p, `${moteur}-412x915-envoyer`);
      await p.context().close();
    });

    await essai(`${moteur} : Android — projet gardé dans l'application (« Mes projets »), plateau exporté par le dialogue d'Android, mise à jour par le navigateur`, async () => {
      const p = await ouvrir(moteur, { stylo_projets: { dossier: '/data/projets', projets: ['/data/projets/Cartes.pfstylo'] },
        stylo_projet_enregistrer: '/data/projets/Mon dessin.pfstylo', stylo_projet_lire: '{}', stylo_enregistrer: null,
        dialogue_enregistrer: 'content://com.android.providers.downloads.documents/document/42',
        maj_verifier: { version: '0.2.0', notes: '', beta: false }, maj_installer: { mode: 'navigateur', nom: 'OneDrop-PrintForge-0.2.0-android.apk' } },
      { largeur: 840, hauteur: 768 });
      await svgPose(p);
      await p.click('#styloMenuProjet');
      assert.ok(await visible(p, '#styloProjetExporter'), '« Exporter le projet… » sur Android');
      await p.waitForFunction(() => /Mes projets.*Cartes/.test(document.querySelector('#styloRecents').textContent));
      await p.click('#styloProjetEnregistrer');
      await p.waitForSelector('#styloQuestion[open] input');
      await p.fill('#styloQuestion input', 'Mon dessin');
      await p.press('#styloQuestion input', 'Enter');
      await p.waitForFunction(() => window.__appels.some(([c]) => c === 'stylo_projet_enregistrer'));
      assert.equal((await appels(p, 'stylo_projet_enregistrer'))[0].chemin, '/data/projets/Mon dessin.pfstylo');
      assert.equal(await p.textContent('#styloProjetNom'), 'Mon dessin');
      // exporter : le dialogue « Enregistrer » d'Android, en octet-stream ; le nom proposé est dit
      await p.click('#styloMenuProjet');
      await p.click('#styloMenuExporter');
      await p.waitForFunction(() => window.__appels.some(([c]) => c === 'stylo_enregistrer'));
      assert.deepEqual((await appels(p, 'dialog.save'))[0].filters[0].extensions, ['application/octet-stream']);
      assert.equal((await appels(p, 'stylo_enregistrer'))[0].chemin, 'content://com.android.providers.downloads.documents/document/42');
      assert.match(await p.textContent('#msgStylo'), /stylo-Mon dessin\.gcode/);
      // mise à jour : le navigateur télécharge l'APK, la page dit la suite
      await onglet(p, '#majVerifier');
      await p.waitForSelector('#majInstaller:not([hidden])');
      await p.click('#majInstaller');
      await p.waitForFunction(() => /navigateur télécharge OneDrop-PrintForge-0\.2\.0-android\.apk/.test(document.querySelector('#majMessage').textContent));
      await p.context().close();
    });

    await essai(`${moteur} : Envoyer par Prusa Connect — ordinateur (Téléchargements, montré) et Android (dialogue), proposé quand l’imprimante ne répond pas`, async () => {
      for (const android of [false, true]) {
        const p = await ouvrir(moteur, { stylo_connect: '/Users/moi/Downloads/stylo-deux.gcode', stylo_enregistrer: null, dialogue_enregistrer: 'content://x/document/7',
          imprimante_etat: { erreur: 'L’imprimante ne répond pas à l’adresse 192.168.1.50 : vérifiez qu’elle est allumée.' } }, { largeur: 1280, hauteur: 800, android });
        await svgPose(p);
        await p.click('#styloFini');
        // l'imprimante ne répond pas : Prusa Connect proposé à côté du message
        await p.click('#styloEnvoyer');
        await p.click('#styloEnvoyerPlateau');
        await p.waitForSelector('#msgStylo .message-action');
        await p.click('#msgStylo .message-action');
        await p.waitForSelector('#styloQuestion[open]');
        const etapes = await p.textContent('#styloQuestionTexte');
        assert.match(etapes, android ? /1\. « stylo-deux\.gcode » est enregistré là où vous l’avez choisi\.\n2\. Dans Prusa Connect/ : /1\. « stylo-deux\.gcode » est dans Téléchargements, montré à l’instant\.\n2\. Dans Prusa Connect/);
        assert.deepEqual(await appels(p, 'openUrl'), ['https://connect.prusa3d.com']);
        if (android) assert.equal((await appels(p, 'stylo_enregistrer'))[0].chemin, 'content://x/document/7');
        else assert.equal((await appels(p, 'stylo_connect'))[0].nom, 'deux');
        await p.waitForTimeout(250); // la fenêtre apparaît en fondu
        await capture(p, `${moteur}-1280x800-connect${android ? '-android' : ''}`);
        await p.click('#styloQuestion .principal');
        // et depuis le menu Envoyer
        await p.click('#styloEnvoyer');
        await p.click('#styloEnvoyerConnect');
        await p.waitForSelector('#styloQuestion[open]');
        assert.equal((await appels(p, 'openUrl')).length, 2);
        await p.context().close();
      }
    });

    await essai(`${moteur} : Envoyer › G-code, l’imprimante ne répond pas — Prusa Connect proposé ; le fichier montré (ordinateur), Connect ouvert`, async () => {
      for (const android of [false, true]) {
        const muette = { erreur: 'L’imprimante ne répond pas à l’adresse 192.168.1.50 : vérifiez qu’elle est allumée.' };
        const p = await ouvrir(moteur, { envoyer_fichier: muette, dialogue_fichier: '/Users/moi/benchy.bgcode' }, { largeur: android ? 412 : 1280, hauteur: android ? 915 : 800, android });
        await onglet(p, '#onglet-envoyer');
        if (android) {
          const choix = p.waitForEvent('filechooser');
          await p.click('#choisirGcode');
          await (await choix).setFiles({ name: 'benchy.bgcode', mimeType: 'application/octet-stream', buffer: Buffer.from('GCDE') });
        } else await p.click('#choisirGcode');
        await p.waitForFunction(() => !document.querySelector('#envoyerGcode').disabled);
        await p.click('#envoyerGcode');
        await p.waitForSelector('#msgGcode .message-action');
        await p.click('#msgGcode .message-action');
        await p.waitForFunction(() => /2\. Dans Prusa Connect/.test(document.querySelector('#msgGcode').textContent));
        assert.deepEqual(await appels(p, 'openUrl'), ['https://connect.prusa3d.com']);
        assert.match(await p.textContent('#msgGcode'), android ? /1\. Gardez « benchy\.bgcode » sous la main/ : /1\. « benchy\.bgcode » est montré dans le Finder/);
        if (!android) assert.deepEqual(await appels(p, 'reveal'), ['/Users/moi/benchy.bgcode']);
        await capture(p, `${moteur}-${android ? '412x915' : '1280x800'}-envoyer-connect`);
        await p.context().close();
      }
    });

    // les six tailles, au doigt, sur Android
    if (process.env.CAPTURES) await essai(`${moteur} : captures aux six tailles`, async () => {
      for (const [l, h] of TAILLES) {
        const p = await ouvrir(moteur, {}, { largeur: l, hauteur: h }), nom = `${moteur}-${l}x${h}`;
        await p.waitForFunction(() => document.querySelector('#eEtat').textContent);
        await capture(p, `${nom}-imprimante`);
        await onglet(p, '#onglet-firmware');
        await capture(p, `${nom}-firmware`);
        await svgPose(p);
        await p.click('#styloMenuAjouter');
        await p.click('#styloAjoutTexte');
        await p.evaluate(() => { document.querySelector('#styloFini').click(); StyloAtelier.tiroir(null); });
        await p.waitForTimeout(400);
        await capture(p, `${nom}-stylo`);
        await p.click('[data-vue-centre="apercu"]');
        await p.waitForTimeout(400);
        await capture(p, `${nom}-apercu`);
        await p.click('[data-vue-centre="preparer"]');
        if (l < 600) await p.click('#styloTiroirReglages');
        await p.click('#styloToutRegler');
        await p.waitForTimeout(300);
        await capture(p, `${nom}-reglages`);
        await p.context().close();
      }
    });
  }

  if (navigateurs.chromium) {
    await essai('chromium : au doigt — pincer et glisser à deux doigts (feuille, aperçu), appui long = menu ⋯, Choisir plusieurs, poignées de 44 px', async () => {
      const p = await ouvrir('chromium', {}, { largeur: 840, hauteur: 768 });
      await svgPose(p);
      const cdp = await p.context().newCDPSession(p), f = await boite(p, '#styloFeuille');
      // l'image de la feuille, résumée : la somme de ses pixels, un sur mille
      const couleur = () => p.evaluate(() => { const c = document.querySelector('#styloFeuille'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let n = 0; for (let i = 0; i < d.length; i += 4000) n += d[i] + d[i + 1] * 3 + d[i + 2] * 7; return n; });
      const avant = await couleur(), cx = f.x + f.l / 2, cy = f.y + f.h / 2;
      await toucher(p, cdp, 'touchStart', [[cx - 30, cy], [cx + 30, cy]]);
      for (let i = 1; i <= 6; i++) await toucher(p, cdp, 'touchMove', [[cx - 30 - 25 * i, cy], [cx + 30 + 25 * i, cy]]);
      await toucher(p, cdp, 'touchEnd', []);
      await p.waitForTimeout(100);
      assert.notEqual(await couleur(), avant, 'la feuille a grandi sous les doigts');
      // à deux doigts sans écarter : la vue suit
      await p.click('#styloAjuster');
      const ajustee = await couleur();
      await toucher(p, cdp, 'touchStart', [[cx - 40, cy], [cx + 40, cy]]);
      for (let i = 1; i <= 6; i++) await toucher(p, cdp, 'touchMove', [[cx - 40 - 30 * i, cy], [cx + 40 - 30 * i, cy]]);
      await toucher(p, cdp, 'touchEnd', []);
      await p.waitForTimeout(100);
      assert.notEqual(await couleur(), ajustee, 'la vue a suivi les deux doigts');
      // appui long sur l'objet : son menu ⋯, sous le doigt
      await p.click('#styloAjuster');
      const o = await p.evaluate(() => { const c = document.querySelector('#styloFeuille').getBoundingClientRect(); return [c.x + c.width / 2, c.y + c.height / 2]; });
      await toucher(p, cdp, 'touchStart', [o]);
      await p.waitForTimeout(800);
      await toucher(p, cdp, 'touchEnd', []);
      assert.ok(await visible(p, '#styloMenuObjetListe'), 'menu ⋯ ouvert');
      const m = await boite(p, '#styloMenuObjetListe');
      assert.ok(Math.abs(m.x - o[0]) < 260 && Math.abs(m.y - o[1]) < 260, `menu près du doigt : ${JSON.stringify(m)}`);
      await p.keyboard.press('Escape');
      // Choisir plusieurs : visible au doigt, chaque objet touché s'ajoute
      assert.ok(await visible(p, '#styloPlusieurs'));
      await p.click('#styloMenuAjouter');
      await p.click('#styloAjoutTexte');
      await p.click('#styloPlusieurs');
      assert.equal(await p.getAttribute('#styloPlusieurs', 'aria-pressed'), 'true');
      await p.click('#styloReplierScene');
      await p.locator('#styloObjets .objet-nom').last().click(); // le dessin, sous le texte déjà choisi
      assert.equal(await p.locator('#styloObjets .objet-nom[aria-pressed="true"]').count(), 2);
      await p.waitForFunction(() => !document.querySelector('#styloPanneauPlusieurs').hidden);
      // la scène dépliée passe par-dessus la feuille : toucher la feuille la replie
      const f2 = await boite(p, '#styloFeuille');
      await p.touchscreen.tap(f2.x + f2.l - 20, f2.y + f2.h - 20);
      assert.ok((await boite(p, '#styloScene')).l <= 45, 'scène repliée');
      // l'aperçu : pincer zoome, « Ajuster » apparaît et revient
      await p.click('[data-vue-centre="apercu"]');
      await p.waitForTimeout(300);
      const a = await boite(p, '#styloApercu'), ax = a.x + a.l / 2, ay = a.y + a.h / 2;
      assert.ok(!(await visible(p, '#styloApercuAjuster')));
      await toucher(p, cdp, 'touchStart', [[ax - 30, ay], [ax + 30, ay]]);
      for (let i = 1; i <= 5; i++) await toucher(p, cdp, 'touchMove', [[ax - 30 - 20 * i, ay], [ax + 30 + 20 * i, ay]]);
      await toucher(p, cdp, 'touchEnd', []);
      assert.ok(await visible(p, '#styloApercuAjuster'), 'aperçu zoomé');
      await p.click('#styloApercuAjuster');
      assert.ok(!(await visible(p, '#styloApercuAjuster')));
      await p.context().close();
    });

    await essai('chromium : pli (API Viewport Segments) — feuille d’un pan, réglages de l’autre ; à demi plié, commandes en bas', async () => {
      const p = await ouvrir('chromium', {}, { largeur: 840, hauteur: 768 });
      await svgPose(p);
      const cdp = await p.context().newCDPSession(p);
      // le pli d'un pliant, posé par l'émulation de l'appareil (Chromium 158 : displayFeature)
      const plier = (orientation, offset) => cdp.send('Emulation.setDeviceMetricsOverride', { width: 840, height: 768, deviceScaleFactor: 1, mobile: true,
        displayFeature: { orientation, offset, maskLength: 0 } });
      try { await plier('vertical', 420); }
      catch { sautes.push('plis : displayFeature absent de ce Chromium'); return; }
      await p.waitForFunction(() => matchMedia('(horizontal-viewport-segments: 2)').matches);
      const plan = await boite(p, '#styloPlan'), panneau = await boite(p, '#styloPanneau');
      assert.ok(Math.abs(plan.x + plan.l - 420) <= 1 && Math.abs(panneau.x - 420) <= 1, `pli à 420 px : ${JSON.stringify([plan, panneau])}`);
      await capturePli(cdp, 'chromium-840x768-pli-vertical');
      await plier('horizontal', 400);
      await p.waitForTimeout(300); // la toile suit sa nouvelle taille à l'image suivante
      await p.waitForFunction(() => matchMedia('(vertical-viewport-segments: 2)').matches);
      const bas = await boite(p, '#styloPanneau');
      assert.ok(Math.abs(bas.y - 400) <= 1, `réglages sur le pan du bas : ${JSON.stringify(bas)}`);
      await capturePli(cdp, 'chromium-840x768-pli-horizontal');
      await p.context().close();
    });
  }

  assert.deepEqual(erreurs, [], 'erreurs JavaScript dans la page');
  console.log(`\n${resultats.length} essais réussis, aucune erreur dans la page.${sautes.length ? `\nSautés : ${sautes.join(' ; ')}.` : ''}`);
} catch (e) {
  console.error('ÉCHEC :', e.message, erreurs.length ? `\nerreurs de la page : ${erreurs.join(' | ')}` : '');
  process.exitCode = 1;
} finally {
  for (const n of Object.values(navigateurs)) await n.close();
  serveur.close();
}
