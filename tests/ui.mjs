// Banc de l'interface dans WebKit, sans l'application : ui/ est servi en HTTP et window.__TAURI__ remplacé par un faux
// pont qui répond selon un scénario. Vérifie chaque vue, la copie automatique sur clé USB et le bandeau de mise à jour.
// Lancer : node tests/ui.mjs   (BANC = dossier du banc Playwright de OneDrop3D ; CAPTURES = dossier des captures, facultatif ;
// OD3D_FIRMWARE = dossier du firmware OneDrop3D : son outil utils/od3d/theme_perso.py relit les thèmes fabriqués ici,
// relecture sautée sans lui)
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const banc = process.env.BANC || process.env.HOME + '/Library/Application Support/fr.onedrop3d.gestion/banc-maquette';
process.env.PLAYWRIGHT_BROWSERS_PATH ||= banc + '/navigateurs';
const { webkit } = createRequire(banc + '/')('playwright');
const ui = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ui');

// Un port libre (le 9333 de ce Mac est souvent pris), puis le serveur de fichiers de Python.
const port = await new Promise((ok) => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => ok(p)); }); });
const serveur = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1', '--directory', ui], { stdio: 'ignore' });
const url = `http://127.0.0.1:${port}/index.html`;
for (let i = 0; i < 50; i++) { try { await fetch(url); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }

/** Le faux pont Tauri : chaque commande renvoie window.__s[commande] ({ erreur } la fait échouer). */
function pont(scenario) {
  window.__appels = [];
  window.__s = scenario;
  const repondre = (cmd) => {
    if (!(cmd in window.__s)) throw `commande inattendue : ${cmd}`;
    const r = window.__s[cmd];
    if (r && r.erreur) throw r.erreur;
    return structuredClone(r);
  };
  // un canal de Tauri : la commande y envoie sa progression (scénario « progression » : les messages envoyés)
  class Channel { constructor() { this.onmessage = () => {}; } }
  window.__TAURI__ = {
    core: {
      Channel,
      invoke: async (cmd, args = {}) => {
        window.__appels.push([cmd, Object.fromEntries(Object.entries(args).filter(([, v]) => !(v instanceof Channel)))]);
        for (const v of Object.values(args)) if (v instanceof Channel) for (const m of window.__s.progression || []) v.onmessage(m);
        return repondre(cmd);
      }
    },
    dialog: {
      open: async (o) => { window.__appels.push(['dialog.open', o]); return window.__s.dialogue_fichier; },
      ask: async (texte) => { window.__appels.push(['dialog.ask', texte]); return window.__s.dialogue_oui; },
      save: async (o) => { window.__appels.push(['dialog.save', o]); return window.__s.dialogue_enregistrer; }
    },
    opener: { openUrl: async (u) => { window.__appels.push(['openUrl', u]); } },
    app: { getVersion: async () => '0.1.0' }
  };
}

const version = (source, v, beta, nom) => ({ source, version: v, beta, nom, modele: 'coreone', taille: 10, sha256: 'ab',
  url: `https://github.com/${source === 'Prusa' ? 'prusa3d' : 'OneDrop3D'}/Prusa-Firmware-Buddy/releases/download/${v}/${nom}` });
const VERSIONS = [version('OneDrop3D', 'od3d-8.0.3', true, 'COREONE_firmware_8.0.3-OD3D.bbf'),
  version('OneDrop3D', 'od3d-8.0.2', false, 'COREONE_firmware_8.0.2-OD3D.bbf'),
  version('Prusa', 'v8.0.2', false, 'COREONE_COREONE+GEN2_firmware_8.0.2.bbf')];
const cle = (nom, probleme = '') => ({ chemin: `/Volumes/${nom}`, nom, probleme });

// Thèmes : l'outil de référence du firmware relit un .od3t comme l'imprimante (null : outil absent, relecture sautée)
const OUTIL = process.env.OD3D_FIRMWARE && path.join(process.env.OD3D_FIRMWARE, 'utils/od3d/theme_perso.py');
let outilSignale = false;
function relire(octets) {
  if (!OUTIL || !fs.existsSync(OUTIL)) {
    if (!outilSignale) console.log('    (outil de référence absent : relecture sautée ; OD3D_FIRMWARE=<dossier du firmware OneDrop3D>)');
    outilSignale = true;
    return null;
  }
  const f = path.join(os.tmpdir(), `printforge-${process.pid}.od3t`);
  fs.writeFileSync(f, octets);
  try {
    const r = spawnSync('python3', ['-I', OUTIL, 'read', f], { encoding: 'utf8' });
    assert.equal(r.status, 0, 'refusé par l’outil de référence : ' + r.stderr);
    return JSON.parse(r.stdout);
  } finally { fs.rmSync(f, { force: true }); }
}
const couleursTheme = { accent: '#FF5764', page_top: '#16171B', page_bottom: '#060708', surface: '#292B2F', tab_bar: '#090A0B' };
const fiche = (id, nom, categorie, empreinte) => ({ id, nom, categorie, couleurs: couleursTheme, led: null, sons: {}, recherche: '', apercu: '', empreinte });
const BASE = {
  imprimante_config: { adresse: '192.168.1.50', motDePasse: true },
  imprimante_etat: { version: { hostname: 'coreone-atelier', firmware: '8.0.2-OD3D+11843', printer: '7.1.0' },
    statut: { printer: { state: 'PRINTING', temp_nozzle: 215.04, target_nozzle: 215, temp_bed: 59.9, target_bed: 60 },
      job: { id: 3, progress: 42.4, time_remaining: 3900, time_printing: 1200 } } },
  maj_verifier: null,
  maj_echec_precedent: null,
  firmware_versions: VERSIONS,
  firmware_cles: [cle('CLE-A')],
  firmware_copier: { nom: 'x.bbf', ejectee: true },
  dialogue_oui: true
};

const erreurs = [];
const navigateur = await webkit.launch();
async function ouvrir(scenario, sombre = false) {
  const contexte = await navigateur.newContext({ viewport: { width: 1000, height: 720 }, colorScheme: sombre ? 'dark' : 'light' });
  const p = await contexte.newPage();
  // Un rechargement (changement de langue) coupe le chargement en cours des scripts du fil de calcul de l'onglet Stylo :
  // WebKit l'écrit « Cannot load …/stylo-*.js due to access control checks ». Ce message-là, et seulement dans les 3 s
  // qui suivent un rechargement, n'est pas une erreur ; au premier chargement, il en reste une.
  let chargements = 0, dernier = 0;
  p.on('request', (r) => { if (r.isNavigationRequest() && r.frame() === p.mainFrame()) { chargements++; dernier = Date.now(); } });
  const coupure = (t) => chargements > 1 && Date.now() - dernier < 3000 && /^Cannot load \S+\/stylo-[a-z]+\.js due to access control checks\.$/.test(t);
  p.on('pageerror', (e) => erreurs.push(String(e)));
  p.on('console', (m) => { if (m.type() === 'error' && !coupure(m.text())) erreurs.push(m.text()); });
  await p.addInitScript(pont, { ...BASE, ...scenario });
  await p.goto(url);
  return p;
}
const texte = (p, s) => p.locator(s).innerText();
const appels = (p, cmd) => p.evaluate((c) => window.__appels.filter(([x]) => x === c).map(([, a]) => a), cmd);
const changer = (p, valeurs) => p.evaluate((v) => Object.assign(window.__s, v), valeurs);
const attendreAppel = (p, cmd, n = 1) =>
  p.waitForFunction(([c, k]) => window.__appels.filter(([x]) => x === c).length >= k, [cmd, n], { timeout: 6000 });
async function capture(p, nom) { if (process.env.CAPTURES) await p.screenshot({ path: path.join(process.env.CAPTURES, nom + '.png') }); }
const resultats = [];
async function essai(nom, f) { await f(); resultats.push(nom); console.log('ok  ' + nom); }

try {
  await essai('Imprimante : état lu et traduit', async () => {
    const p = await ouvrir({});
    await p.waitForFunction(() => document.querySelector('#eEtat').textContent);
    assert.equal(await texte(p, '#eNom'), 'coreone-atelier');
    assert.equal(await texte(p, '#eFirmware'), '8.0.2-OD3D+11843');
    assert.equal(await texte(p, '#eEtat'), 'Impression en cours');
    assert.equal(await texte(p, '#eBuse'), '215 °C → 215 °C');
    assert.equal(await texte(p, '#ePlateau'), '59,9 °C → 60 °C');
    assert.equal(await texte(p, '#eTravail'), '42 %, encore 1 h 05');
    assert.equal(await p.inputValue('#adresse'), '192.168.1.50');
    assert.match(await p.getAttribute('#motDePasse', 'placeholder'), /Enregistré/);
    assert.ok(await p.locator('#bandeau').isHidden(), 'pas de bandeau sans mise à jour');
    assert.equal(await p.getAttribute('#onglet-imprimante', 'aria-selected'), 'true');
    await capture(p, 'imprimante');
    await changer(p, { imprimante_etat: { erreur: 'Mot de passe refusé : recopiez celui affiché sur l’imprimante.' } });
    await p.waitForFunction(() => document.querySelector('#msgEtat').textContent.includes('Mot de passe refusé'), null, { timeout: 6000 });
    assert.match(await p.getAttribute('#msgEtat', 'class'), /ko/);
    assert.ok(await p.locator('#chercherEncore').isHidden(), 'pas de « Chercher encore » pour un mot de passe refusé');
    // l'adresse a changé, l'imprimante a été retrouvée par sa MAC (§12) : dit en une ligne, l'adresse suit
    await changer(p, { imprimante_etat: { ...BASE.imprimante_etat, adresse: '192.168.1.77' } });
    await p.waitForFunction(() => document.querySelector('#msgEtat').textContent === 'Imprimante retrouvée à 192.168.1.77.', null, { timeout: 6000 });
    assert.match(await p.getAttribute('#msgEtat', 'class'), /ok/);
    assert.equal(await p.inputValue('#adresse'), '192.168.1.77');
    await capture(p, 'imprimante-retrouvee');
    // pas retrouvée : le message clair, et « Chercher encore », qui relance la recherche
    await changer(p, { imprimante_etat: { erreur: 'L’imprimante ne répond plus à 192.168.1.77, et elle n’a pas été retrouvée sur le réseau. Vérifiez qu’elle est allumée, puis « Chercher encore ».' },
      imprimante_retrouver: { adresse: '192.168.1.80' } });
    await p.waitForFunction(() => !document.querySelector('#chercherEncore').hidden, null, { timeout: 6000 });
    assert.match(await texte(p, '#msgEtat'), /n’a pas été retrouvée/);
    await capture(p, 'imprimante-perdue');
    await changer(p, { imprimante_etat: { ...BASE.imprimante_etat, adresse: '192.168.1.80' } });
    await p.click('#chercherEncore');
    await attendreAppel(p, 'imprimante_retrouver');
    await p.waitForFunction(() => document.querySelector('#msgEtat').textContent === 'Imprimante retrouvée à 192.168.1.80.', null, { timeout: 6000 });
    assert.ok(await p.locator('#chercherEncore').isHidden());
    // le conseil pour une adresse fixe
    assert.match(await texte(p, '#imprimante'), /réservez une adresse pour l’imprimante/);
    await p.context().close();
  });

  await essai('Imprimante : recherche Bonjour puis enregistrement', async () => {
    const p = await ouvrir({ imprimante_config: { adresse: '', motDePasse: false },
      imprimantes_chercher: { imprimantes: [], ordinateur: ['192.168.97.31', '10.20.40.12'] },
      imprimante_enregistrer: { hostname: 'coreone', firmware: '8.0.2' } });
    await p.waitForFunction(() => window.__appels.some(([c]) => c === 'imprimante_config'));
    assert.ok(await p.locator('#sansImprimante').isVisible());
    assert.ok(await p.locator('#etat').isHidden());
    // rien trouvé : les réseaux de l'ordinateur, pour les comparer à l'adresse de l'imprimante, et le champ de l'adresse
    await p.click('#chercher');
    await p.waitForFunction(() => document.querySelector('#msgChercher').textContent.includes('Aucune'));
    assert.match(await texte(p, '#msgChercher'), /réseau 192\.168\.97\.x et 10\.20\.40\.x : .*PrusaLink est activé/);
    assert.equal(await p.evaluate(() => document.activeElement.id), 'adresse');
    await changer(p, { imprimantes_chercher: { imprimantes: [], ordinateur: [] } });
    await p.click('#chercher');
    await p.waitForFunction(() => document.querySelector('#msgChercher').textContent.includes('aucun réseau'));
    await changer(p, { imprimantes_chercher: { imprimantes: [{ nom: 'Prusa CORE One', adresse: '192.168.1.77' }], ordinateur: ['192.168.1.20'] } });
    await p.click('#chercher');
    await p.click('#trouvees button');
    assert.equal(await p.inputValue('#adresse'), '192.168.1.77');
    await p.fill('#motDePasse', 'secret123');
    await changer(p, { imprimante_config: { adresse: '192.168.1.77', motDePasse: true } });
    await p.click('#enregistrer');
    await p.waitForFunction(() => document.querySelector('#msgRelier').className.includes('ok'));
    assert.deepEqual((await appels(p, 'imprimante_enregistrer'))[0], { adresse: '192.168.1.77', motDePasse: 'secret123' });
    assert.equal(await p.inputValue('#motDePasse'), '', 'le mot de passe ne reste pas dans le champ');
    await attendreAppel(p, 'imprimante_etat');
    assert.equal((await appels(p, 'imprimante_etat')).length >= 1, true);
    await p.context().close();
  });

  await essai('Firmware : versions, clé déjà là, clé branchée, clé refusée', async () => {
    const p = await ouvrir({});
    await p.click('#onglet-firmware');
    // sans « Autoriser les versions bêta » (par défaut) : la bêta n'est pas proposée
    await p.waitForFunction(() => document.querySelectorAll('#version option').length === 2);
    assert.equal(await p.isChecked('#firmwareBeta'), false);
    assert.deepEqual(await p.$$eval('#version optgroup', (g) => g.map((x) => x.label)), ['OneDrop3D', 'Officiel Prusa']);
    assert.deepEqual(await p.$$eval('#version option', (o) => o.map((x) => x.textContent)), ['od3d-8.0.2', 'v8.0.2']);
    // cochée : la bêta apparaît, marquée, sans relire GitHub ; le choix est gardé
    const lectures = (await appels(p, 'firmware_versions')).length;
    await p.check('#firmwareBeta');
    assert.deepEqual(await p.$$eval('#version option', (o) => o.map((x) => x.textContent)), ['od3d-8.0.3 (bêta)', 'od3d-8.0.2', 'v8.0.2']);
    assert.equal((await appels(p, 'firmware_versions')).length, lectures);
    assert.equal(await p.evaluate(() => localStorage.getItem('pf-fw-beta')), 'oui');
    // une clé déjà branchée attend le bouton
    await p.waitForFunction(() => document.querySelector('#cle').textContent.includes('CLE-A'), null, { timeout: 6000 });
    assert.equal(await texte(p, '#cle'), 'Clé « CLE-A » branchée.');
    assert.ok(await p.locator('#copier').isVisible());
    await p.waitForTimeout(2300);
    assert.equal((await appels(p, 'firmware_copier')).length, 0, 'pas de copie sans geste pour une clé déjà là');
    // une clé branchée pendant que la vue est affichée est préparée tout de suite, avec la version choisie
    await p.selectOption('#version', '1');
    await changer(p, { firmware_cles: [cle('CLE-A'), cle('CLE-B')] });
    await attendreAppel(p, 'firmware_copier');
    const copie = (await appels(p, 'firmware_copier'))[0];
    assert.equal(copie.cle, '/Volumes/CLE-B');
    assert.equal(copie.version.version, 'od3d-8.0.2');
    await p.waitForFunction(() => document.querySelector('#msgCle').textContent.includes('éjectée'));
    assert.equal(await texte(p, '#msgCle'), 'od3d-8.0.2 est sur la clé, qui est éjectée : branchez-la sur l’imprimante.');
    // rien n'est écrit sans un « oui » qui nomme la clé et ce qui y sera écrit (PF-04)
    assert.equal((await appels(p, 'dialog.ask')).at(-1), 'Écrire le firmware od3d-8.0.2 sur la clé « CLE-B » ?\nLes autres fichiers .bbf de la clé seront effacés.\nPuis la clé sera éjectée.');
    // une clé qui ne convient pas : la raison, pas de bouton, pas de copie
    await changer(p, { firmware_cles: [cle('CLE-A'), cle('CLE-B'), cle('CLE-C', 'elle est en ExFAT, et l’imprimante ne lit que le FAT32')] });
    await p.waitForFunction(() => document.querySelector('#cle').textContent.includes('CLE-C'), null, { timeout: 6000 });
    assert.equal(await texte(p, '#cle'), 'La clé « CLE-C » ne convient pas : elle est en ExFAT, et l’imprimante ne lit que le FAT32. Reformatez-la (voir plus bas).');
    assert.ok(await p.locator('#copier').isHidden());
    assert.equal((await appels(p, 'firmware_copier')).length, 1);
    await capture(p, 'firmware');
    // vue quittée puis rouverte : les clés présentes ne partent pas seules ; le bouton copie sur la première
    await p.click('#onglet-envoyer');
    await p.waitForTimeout(2300);
    await changer(p, { firmware_cles: [cle('CLE-A'), cle('CLE-D')] });
    await p.click('#onglet-firmware');
    await p.waitForFunction(() => document.querySelector('#cle').textContent === 'Clé « CLE-A » branchée.', null, { timeout: 6000 });
    await p.waitForTimeout(2300);
    assert.equal((await appels(p, 'firmware_copier')).length, 1, 'la clé D, branchée vue fermée, attend le bouton');
    await p.click('#copier');
    await attendreAppel(p, 'firmware_copier', 2);
    assert.equal((await appels(p, 'firmware_copier'))[1].cle, '/Volumes/CLE-A');
    // Windows : pas d'éjection, la page le demande
    await changer(p, { firmware_copier: { nom: 'x.bbf', ejectee: null } });
    await p.click('#copier');
    await p.waitForFunction(() => document.querySelector('#msgCle').textContent.includes('Retirer le périphérique'));
    // « Annuler » : rien n'est écrit
    const copies = (await appels(p, 'firmware_copier')).length;
    await changer(p, { dialogue_oui: false });
    await p.click('#copier');
    await p.waitForFunction(() => document.querySelector('#msgCle').textContent === 'Rien n’a été écrit sur la clé.');
    assert.equal((await appels(p, 'firmware_copier')).length, copies);
    await p.context().close();
  });

  await essai('Firmware : installation par le réseau', async () => {
    const p = await ouvrir({ firmware_reseau: { erreur: 'Le firmware de votre imprimante ne permet pas encore l’installation par le réseau : utilisez une clé USB (ci-dessus).' } });
    await p.click('#onglet-firmware');
    await p.waitForFunction(() => document.querySelectorAll('#version option').length === 2);
    await changer(p, { dialogue_oui: false });
    await p.click('#reseau');
    await p.waitForTimeout(200);
    assert.equal((await appels(p, 'dialog.ask')).length, 1, 'confirmation demandée');
    assert.equal((await appels(p, 'firmware_reseau')).length, 0, 'rien sans accord');
    await changer(p, { dialogue_oui: true });
    await p.click('#reseau');
    await p.waitForFunction(() => document.querySelector('#msgReseau').className.includes('ko'));
    assert.match(await texte(p, '#msgReseau'), /ne permet pas encore/);
    assert.equal((await appels(p, 'firmware_reseau'))[0].version.version, 'od3d-8.0.2', 'la bêta n’est pas choisie sans « Autoriser les versions bêta »');
    await changer(p, { firmware_reseau: { firmware: '8.0.3-OD3D+11900' } });
    await p.click('#reseau');
    await p.waitForFunction(() => document.querySelector('#msgReseau').className.includes('ok'));
    assert.equal(await texte(p, '#msgReseau'), 'Installé : l’imprimante a maintenant le firmware 8.0.3-OD3D+11900.');
    await p.click('[data-lien]');
    assert.match((await appels(p, 'openUrl'))[0], /^https:\/\/help\.prusa3d\.com\//);
    await p.context().close();
  });

  await essai('Envoyer : G-code pas lancé (409), puis musique', async () => {
    const p = await ouvrir({ dialogue_fichier: '/Users/moi/Benchy.bgcode', envoyer_fichier: { nom: 'Benchy.bgcode', lance: false }, imprimer: null,
      musique_envoyer: { nom: 'musique-Tetris.gcode', lance: true, notes: 120, duree: 95 } });
    await p.click('#onglet-envoyer');
    assert.ok(await p.locator('#envoyerGcode').isDisabled());
    await p.click('#choisirGcode');
    assert.equal(await texte(p, '#nomGcode'), 'Benchy.bgcode');
    assert.deepEqual((await appels(p, 'dialog.open'))[0].filters, [{ name: 'G-code', extensions: ['gcode', 'bgcode'] }]);
    await p.click('#envoyerGcode');
    await p.waitForFunction(() => !document.querySelector('#lancerGcode').hidden);
    assert.deepEqual((await appels(p, 'envoyer_fichier'))[0], { chemin: '/Users/moi/Benchy.bgcode' });
    assert.match(await texte(p, '#msgGcode'), /ne peut pas le lancer maintenant/);
    await p.click('#lancerGcode');
    await p.waitForFunction(() => document.querySelector('#msgGcode').textContent.includes('est lancé'));
    assert.deepEqual((await appels(p, 'imprimer'))[0], { nom: 'Benchy.bgcode' });
    assert.ok(await p.locator('#lancerGcode').isHidden());
    await changer(p, { dialogue_fichier: '/Users/moi/Tetris.mid' });
    await p.click('#choisirMidi');
    await p.fill('#pas', '80');
    await p.click('#envoyerMidi');
    await p.waitForFunction(() => document.querySelector('#msgMidi').className.includes('ok'));
    assert.deepEqual((await appels(p, 'musique_envoyer'))[0], { chemin: '/Users/moi/Tetris.mid', pasParMm: 80, jouer: true });
    assert.equal(await texte(p, '#msgMidi'), '« musique-Tetris.gcode » (120 notes, 2 min) est sur l’imprimante : c’est parti.');
    // sur une clé USB : la question d'abord ; « Annuler », rien n'est écrit
    await changer(p, { dialogue_oui: false });
    await p.click('#cleMidi');
    await p.waitForFunction(() => document.querySelector('#msgMidi').textContent === 'Rien n’a été écrit sur la clé.');
    assert.match((await appels(p, 'dialog.ask')).at(-1), /^Écrire la musique de « Tetris\.mid » sur la clé « CLE-A » \?/);
    assert.equal((await appels(p, 'musique_cle')).length, 0);
    await p.fill('#pas', '0');
    await p.click('#envoyerMidi');
    assert.match(await texte(p, '#msgMidi'), /positif/);
    assert.equal((await appels(p, 'musique_envoyer')).length, 1);
    await capture(p, 'envoyer');
    await p.context().close();
  });

  await essai('Mise à jour : bandeau, installation, hors ligne, à jour', async () => {
    const notes = '# OneDrop PrintForge 0.2.0 — nouveautés\n\n- **Musique** : plus fidèle.\n- **Firmware** : installation par le réseau.';
    const p = await ouvrir({ maj_verifier: { version: '0.2.0', notes, page: 'https://github.com/OneDrop3D/mises-a-jour/releases' },
      maj_installer: { mode: 'redemarrage' }, progression: [{ fait: 2_000_000, total: 8_000_000 }, { fait: 8_000_000, total: 8_000_000 }] }, true);
    await p.waitForSelector('#bandeau:not([hidden])');
    assert.equal(await texte(p, '#majTitre'), 'OneDrop PrintForge 0.2.0 est disponible.');
    assert.equal(await p.locator('#majNotes').textContent(), '- Musique : plus fidèle.\n- Firmware : installation par le réseau.');
    assert.ok(await p.locator('#majProgression').isHidden(), 'pas de barre avant le téléchargement');
    // comme Multibook : un bouton, la progression, puis l'application se ferme et se rouvre toute seule
    await p.click('#majInstaller');
    await p.waitForFunction(() => /se ferme et se rouvre/.test(document.querySelector('#majMessage').textContent));
    assert.match(await p.getAttribute('#majMessage', 'class'), /ok/);
    assert.ok(await p.locator('#majProgression').isVisible());
    assert.equal(await p.evaluate(() => document.querySelector('#majProgression').value), 100);
    assert.ok(await p.locator('#majInstaller').isDisabled(), 'pas deux fois pendant la fermeture');
    await capture(p, 'mise-a-jour-redemarrage');
    assert.deepEqual((await appels(p, 'maj_installer'))[0], { beta: false }, 'sans les versions bêta par défaut');
    // repli (dossier de l'application non modifiable…) : la raison, puis le comportement d'avant
    await changer(p, { maj_installer: { mode: 'manuel', chemin: '/Users/moi/Downloads/OneDrop-PrintForge-0.2.0-mac-arm64.dmg',
      raison: 'OneDrop PrintForge ne peut pas se remplacer lui-même : le dossier /Applications n’est pas modifiable par votre compte.' } });
    await p.evaluate(() => { document.querySelector('#majInstaller').disabled = false; });
    await p.click('#majInstaller');
    await p.waitForFunction(() => /s’ouvre/.test(document.querySelector('#majMessage').textContent));
    assert.match(await texte(p, '#majMessage'), /^OneDrop PrintForge ne peut pas se remplacer lui-même : .* OneDrop-PrintForge-0\.2\.0-mac-arm64\.dmg est téléchargé et vérifié, et s’ouvre/);
    // Linux, AppImage pas remplaçable : laissée dans Téléchargements, prête à lancer
    await changer(p, { maj_installer: { mode: 'manuel', chemin: '/home/moi/Téléchargements/OneDrop PrintForge_0.2.0_amd64.AppImage', raison: '' } });
    await p.evaluate(() => { document.querySelector('#majInstaller').disabled = false; });
    await p.click('#majInstaller');
    await p.waitForFunction(() => /dans Téléchargements : lancez-le/.test(document.querySelector('#majMessage').textContent));
    assert.match(await texte(p, '#majMessage'), /^OneDrop PrintForge_0\.2\.0_amd64\.AppImage est téléchargé et vérifié/);
    // un refus (fichier hors de nos publications) : dit, et le bouton revient
    await changer(p, { maj_installer: { erreur: 'Mise à jour refusée : le fichier ne vient pas des publications OneDrop3D.' } });
    await p.evaluate(() => { document.querySelector('#majInstaller').disabled = false; });
    await p.click('#majInstaller');
    await p.waitForFunction(() => document.querySelector('#majMessage').className.includes('ko'));
    assert.ok(await p.locator('#majProgression').isHidden() && await p.locator('#majInstaller').isEnabled());
    await capture(p, 'mise-a-jour-sombre');
    await p.click('#majFermer');
    assert.ok(await p.locator('#bandeau').isHidden());
    await p.context().close();

    const horsLigne = await ouvrir({ maj_verifier: { erreur: 'Pas de connexion à GitHub (io: hôte introuvable).' } });
    await horsLigne.waitForFunction(() => window.__appels.some(([c]) => c === 'maj_verifier'));
    await horsLigne.waitForTimeout(200);
    assert.ok(await horsLigne.locator('#bandeau').isHidden(), 'hors ligne au démarrage : rien');
    await horsLigne.click('#majVerifier');
    await horsLigne.waitForFunction(() => document.querySelector('#majTitre').textContent.startsWith('Vérification impossible'));
    assert.ok(await horsLigne.locator('#majInstaller').isHidden());
    await changer(horsLigne, { maj_verifier: null });
    await horsLigne.click('#majVerifier');
    await horsLigne.waitForFunction(() => document.querySelector('#majTitre').textContent.includes('à jour'));
    assert.equal(await texte(horsLigne, '#majTitre'), 'OneDrop PrintForge est à jour (version 0.1.0).');
    // versions bêta : le choix part avec la vérification qu'il relance, est gardé, et la version bêta est marquée
    assert.deepEqual((await appels(horsLigne, 'maj_verifier'))[0], { beta: false });
    await changer(horsLigne, { maj_verifier: { version: '0.2.0', notes: '', page: '', beta: true } });
    await horsLigne.check('#majBeta');
    await horsLigne.waitForFunction(() => document.querySelector('#majTitre').textContent.includes('bêta'));
    assert.equal(await texte(horsLigne, '#majTitre'), 'OneDrop PrintForge 0.2.0 (bêta) est disponible.');
    assert.deepEqual((await appels(horsLigne, 'maj_verifier')).at(-1), { beta: true });
    assert.equal(await horsLigne.evaluate(() => localStorage.getItem('pf-beta')), 'oui');
    await capture(horsLigne, 'mise-a-jour-beta');
    await horsLigne.context().close();

    // la dernière mise à jour automatique est revenue en arrière : la raison, au démarrage suivant
    const retour = await ouvrir({ maj_echec_precedent: 'La nouvelle version ne démarre pas : l’ancienne a été remise.' });
    await retour.waitForSelector('#bandeau:not([hidden])');
    assert.equal(await texte(retour, '#majTitre'), 'La dernière mise à jour n’a pas abouti.');
    assert.equal(await texte(retour, '#majMessage'), 'La nouvelle version ne démarre pas : l’ancienne a été remise.');
    assert.match(await retour.getAttribute('#majMessage', 'class'), /ko/);
    await retour.context().close();
  });

  let themeFabrique = null; // le .od3t fabriqué par la page au premier essai des thèmes
  await essai('Thèmes : modèle, image, contraste refusé puis corrigé, fichier accepté par l’outil de référence', async () => {
    const p = await ouvrir({ themes_bibliotheque: { themes: [], categories: ['Paysages'] }, theme_enregistrer: null });
    await p.click('#onglet-themes');
    await p.waitForFunction(() => document.querySelector('#themesListe').textContent.includes('Aucun thème'));
    // un modèle à compléter : couleurs de nos thèmes, catégorie, sons, et la recherche d'image dans le navigateur
    await p.locator('#modelesListe .tuile', { hasText: 'Ferrari' }).getByRole('button', { name: 'Utiliser ce modèle' }).click();
    assert.ok(await p.locator('#editeur').isVisible());
    assert.ok(await p.locator('#bibliotheque').isHidden());
    assert.equal(await p.inputValue('#edNom'), 'Ferrari');
    assert.equal(await p.inputValue('#edCategorie'), 'Mes écuries F1');
    assert.equal(await p.inputValue('#c-accent'), '#ff5764');
    assert.equal(await p.locator('#sons select').first().inputValue(), 'feux');
    await p.click('#chercherImage');
    assert.equal((await appels(p, 'openUrl'))[0], 'https://www.google.com/search?tbm=isch&q=' + encodeURIComponent('Ferrari F1 fond d’écran'));
    // l'image de l'utilisateur, claire : le pire cas pour les zones calmes
    const png = await p.evaluate(() => {
      const c = Object.assign(document.createElement('canvas'), { width: 900, height: 600 }), x = c.getContext('2d');
      const g = x.createLinearGradient(0, 0, 900, 600);
      g.addColorStop(0, '#ffe08a'); g.addColorStop(1, '#ff5a14');
      x.fillStyle = g; x.fillRect(0, 0, 900, 600);
      x.fillStyle = '#fff';
      for (let i = 0; i < 60; i++) x.fillRect((i * 53) % 900, (i * 37) % 600, 14, 14);
      return c.toDataURL('image/png').split(',')[1];
    });
    await p.setInputFiles('#fichierImage', { name: 'fond.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await p.waitForSelector('#depotFond img');
    // des couleurs que l'imprimante refuserait : dit avant, enregistrement refusé, correction proposée
    await p.fill('#c-surface', '#b0b0b0');
    await p.waitForSelector('#contrastes li.ko');
    assert.match(await texte(p, '#contrastes'), /Texte gris sur les cartes : [\d,]+:1, trop faible \(4,5:1 au moins\)/);
    await p.click('#edEnregistrer');
    assert.match(await texte(p, '#msgEditeur'), /refuserait ces couleurs/);
    assert.equal((await appels(p, 'theme_enregistrer')).length, 0);
    await p.click('#corriger');
    assert.equal(await p.locator('#contrastes li.ko').count(), 0);
    assert.ok(await p.locator('#corriger').isHidden());
    await p.check('#voirZones');
    await capture(p, 'themes-editeur');
    await p.click('#edEnregistrer');
    await attendreAppel(p, 'theme_enregistrer');
    const { id, meta, sources, od3t } = (await appels(p, 'theme_enregistrer'))[0];
    assert.match(id, /^[0-9a-f]{16}$/);
    assert.deepEqual([meta.id, meta.nom, meta.categorie], [id, 'Ferrari', 'Mes écuries F1']);
    assert.match(meta.apercu, /^data:image\/jpeg/);
    assert.match(sources.fond.image, /^data:image\/jpeg/);
    assert.equal(sources.demarrage, null);
    themeFabrique = Buffer.from(od3t);
    assert.equal(themeFabrique.subarray(0, 5).toString('latin1'), 'OD3T\x01');
    const ref = relire(themeFabrique);
    if (ref) {
      assert.deepEqual([ref.name, ref.category, ref.id, ref.crc, ref.size], ['Ferrari', 'Mes écuries F1', meta.empreinte.id, meta.empreinte.crc, themeFabrique.length]);
      assert.deepEqual(Object.keys(ref.sections), ['art', 'tile', 'sounds']);
      assert.deepEqual(ref.sounds.boot, [[880, 150], [0, 350], [880, 150], [0, 350], [880, 150], [0, 350], [1760, 500]]);
      console.log(`    relu par l’outil de référence : ${ref.id}, ${ref.size} octets, accepté`);
    }
    await p.waitForFunction(() => document.querySelector('#msgThemes').className.includes('ok'));
    assert.match(await texte(p, '#msgThemes'), /^« Ferrari » est enregistré/);
    await p.context().close();
  });

  await essai('Thèmes : import, fichiers abîmés refusés sans erreur, exemples du firmware', async () => {
    const p = await ouvrir({ themes_bibliotheque: { themes: [], categories: [] }, theme_enregistrer: null });
    await p.click('#onglet-themes');
    await p.waitForFunction(() => document.querySelector('#themesListe').textContent.includes('Aucun thème'));
    const abime = Buffer.from(themeFabrique);
    abime[300] ^= 0xFF;
    await p.setInputFiles('#themeFichier', { name: 'abime.od3t', mimeType: 'application/octet-stream', buffer: abime });
    await p.waitForFunction(() => document.querySelector('#msgThemes').className.includes('ko'));
    assert.equal(await texte(p, '#msgThemes'), '« abime.od3t » est refusé : fichier abîmé ou coupé.');
    await p.setInputFiles('#themeFichier', { name: 'gros.od3t', mimeType: 'application/octet-stream', buffer: Buffer.alloc(409601) });
    await p.waitForFunction(() => document.querySelector('#msgThemes').textContent.includes('plus de 400 Ko'));
    assert.equal((await appels(p, 'theme_enregistrer')).length, 0);
    // un bon fichier : rangé tel quel, avec ses images pour le modifier ensuite
    await p.setInputFiles('#themeFichier', { name: 'ferrari.od3t', mimeType: 'application/octet-stream', buffer: themeFabrique });
    await attendreAppel(p, 'theme_enregistrer');
    const r = (await appels(p, 'theme_enregistrer'))[0];
    assert.ok(Buffer.from(r.od3t).equals(themeFabrique), 'rangé octet pour octet');
    assert.deepEqual([r.meta.nom, r.meta.categorie, r.meta.sons.boot.length], ['Ferrari', 'Mes écuries F1', 7]);
    assert.match(r.sources.fond.image, /^data:image\/png/);
    // des fichiers abîmés au hasard (somme refaite une fois sur trois, pour éprouver les contrôles suivants) : jamais
    // autre chose qu'un refus de l'imprimante
    const fuzz = await p.evaluate((b) => {
      const bon = Uint8Array.from(b), codes = new Set();
      let autres = 0;
      for (let i = 0; i < 600; i++) {
        const d = Uint8Array.from(bon);
        for (let k = 0; k <= i % 4; k++) d[Math.floor(Math.random() * (i % 2 ? 128 : d.length))] = Math.floor(Math.random() * 256);
        if (i % 3 === 0) new DataView(d.buffer).setUint32(12, OD3T.crc32(d.subarray(16)), true);
        try { OD3T.lire(i % 7 ? d : d.subarray(0, Math.floor(Math.random() * d.length))); } catch (e) { if (e instanceof OD3T.Refus) codes.add(e.code); else autres++; }
      }
      return { autres, codes: codes.size };
    }, [...themeFabrique]);
    assert.equal(fuzz.autres, 0, 'une erreur autre qu’un refus');
    assert.ok(fuzz.codes >= 4, `codes de refus variés (${fuzz.codes})`);
    // les exemples du firmware : même résumé que l'outil de référence, et réassemblés à l'octet près
    for (const n of ['aube', 'circuit']) {
      const f = OUTIL && path.join(path.dirname(OUTIL), 'themes_perso', n + '.od3t');
      if (!f || !fs.existsSync(f)) continue;
      const ref = relire(fs.readFileSync(f));
      const lu = await p.evaluate((b) => {
        const d = Uint8Array.from(b), r = OD3T.lire(d), v = new DataView(d.buffer), sections = {};
        ['art', 'tile', 'boot', 'sounds'].forEach((k, i) => { const a = v.getUint32(96 + 8 * i, true), m = v.getUint32(100 + 8 * i, true); if (m) sections[k] = d.subarray(a, a + m); });
        const refait = OD3T.assembler(r, sections);
        return { id: r.id, crc: r.crc, sons: r.sons, sections: r.sections, identique: refait.length === d.length && refait.every((x, i) => x === d[i]) };
      }, [...fs.readFileSync(f)]);
      assert.deepEqual([lu.id, lu.crc, lu.sections, lu.sons], [ref.id, ref.crc, ref.sections, ref.sounds || {}], n);
      assert.ok(lu.identique, `${n} réassemblé à l’octet près`);
      console.log(`    exemple ${n}.od3t : même lecture que l’outil de référence, réassemblé à l’identique`);
    }
    await p.context().close();
  });

  await essai('Thèmes : imprimante (liste, envoi, synchronisation, retrait), clé USB, export, catégories', async () => {
    const aube = fiche('0a0a0a0a0a0a0a0a', 'Aube', 'Paysages', { id: '19cc98a3', crc: 'b67270c7', taille: 27510 });
    const circuit = fiche('0b0b0b0b0b0b0b0b', 'Circuit de nuit', '', { id: '716f7e5b', crc: '0badf00d', taille: 26746 });
    const imprimanteThemes = { version: 1, budget: 2097152, used: 54256, free: 2042896, max: 32, count: 2,
      themes: [{ id: '19cc98a3', slot: 0, name: 'Aube', category: 'Paysages', size: 27510, crc: 'b67270c7', active: true },
        { id: '716f7e5b', slot: 1, name: 'Circuit de nuit', category: '', size: 26746, crc: '64ece554', active: false }] };
    const p = await ouvrir({ themes_bibliotheque: { themes: [aube, circuit], categories: [] }, themes_imprimante: imprimanteThemes,
      theme_envoyer: { id: '716f7e5b' }, theme_retirer: null, themes_cle: { ecrits: 1, total: 1, ejectee: true }, theme_exporter: null,
      dialogue_enregistrer: '/Users/moi/Aube.od3t', theme_fichier: [...themeFabrique], theme_enregistrer: null, themes_categories: null });
    await p.click('#onglet-themes');
    await p.waitForFunction(() => document.querySelectorAll('#themesListe .tuile').length === 2);
    assert.deepEqual(await p.$$eval('#themesListe h3', (h) => h.map((x) => x.textContent)), ['Mes thèmes', 'Paysages']);
    // la liste de l'imprimante, sa place, et l'état de chaque thème de l'ordinateur
    await p.click('#imprimanteLire');
    await p.waitForFunction(() => document.querySelector('#placeImprimante').textContent);
    assert.equal(await texte(p, '#placeImprimante'), 'Place libre : 1,9 Mo sur 2 Mo. Thèmes : 2 sur 32 au plus.');
    assert.match(await texte(p, '#imprimanteListe'), /Aube · Paysages · 27 Ko · en place/);
    assert.match(await texte(p, '#themesListe'), /Sur l’imprimante, à jour/);
    assert.match(await texte(p, '#themesListe'), /Sur l’imprimante, ancienne version/);
    // Synchroniser : seul le thème qui n'est pas à jour part
    await p.click('#synchroniser');
    await p.waitForFunction(() => document.querySelector('#msgImprimanteThemes').className.includes('ok'));
    assert.deepEqual(await appels(p, 'theme_envoyer'), [{ id: '0b0b0b0b0b0b0b0b' }]);
    assert.equal(await texte(p, '#msgImprimanteThemes'), '1 thème envoyé : l’imprimante a tous vos thèmes.');
    // un refus de l'imprimante (message de themes.rs), puis un firmware qui ne connaît pas les thèmes
    await changer(p, { theme_envoyer: { erreur: 'Plus de place pour les thèmes sur l’imprimante (2 Mo) : retirez-en un, ou choisissez des images plus simples.' } });
    await p.locator('#themesListe .tuile', { hasText: 'Aube' }).getByRole('button', { name: 'Envoyer' }).click();
    await p.waitForFunction(() => document.querySelector('#msgThemes').className.includes('ko'));
    assert.match(await texte(p, '#msgThemes'), /^Plus de place/);
    await p.locator('#imprimanteListe > div', { hasText: 'Aube' }).getByRole('button', { name: 'Retirer' }).click();
    await attendreAppel(p, 'theme_retirer');
    assert.deepEqual((await appels(p, 'theme_retirer'))[0], { idImprimante: '19cc98a3' });
    await changer(p, { themes_imprimante: { erreur: 'Le firmware de l’imprimante ne connaît pas encore les thèmes personnels : installez la dernière version OneDrop3D (onglet Firmware).' } });
    await p.click('#imprimanteLire');
    await p.waitForFunction(() => document.querySelector('#msgImprimanteThemes').className.includes('ko'));
    assert.match(await texte(p, '#msgImprimanteThemes'), /ne connaît pas encore/);
    // clé USB : rien sans thème coché, puis le thème coché dans OD3D_THEMES
    await p.waitForFunction(() => document.querySelector('#cleThemes').textContent === 'Clé « CLE-A » branchée.', null, { timeout: 6000 });
    await p.click('#themesCle');
    assert.match(await texte(p, '#msgCleThemes'), /Cochez d’abord/);
    await p.locator('#cleChoix label', { hasText: 'Aube' }).locator('input').check();
    await p.click('#themesCle');
    await p.waitForFunction(() => document.querySelector('#msgCleThemes').className.includes('ok'));
    assert.deepEqual(await appels(p, 'themes_cle'), [{ cle: '/Volumes/CLE-A', ids: ['0a0a0a0a0a0a0a0a'] }]);
    assert.match((await appels(p, 'dialog.ask')).at(-1), /^Écrire 1 thème sur la clé « CLE-A » \?\nDans son dossier OD3D_THEMES\./);
    assert.match(await texte(p, '#msgCleThemes'), /^1 thème sur la clé, qui est éjectée : .*Importer depuis la clé\.$/);
    // export d'un fichier .od3t
    await p.locator('#themesListe .tuile', { hasText: 'Aube' }).getByRole('button', { name: 'Exporter…' }).click();
    await attendreAppel(p, 'theme_exporter');
    assert.deepEqual((await appels(p, 'theme_exporter'))[0], { id: '0a0a0a0a0a0a0a0a', chemin: '/Users/moi/Aube.od3t' });
    assert.deepEqual((await appels(p, 'dialog.save'))[0].filters, [{ name: 'Thème OneDrop3D', extensions: ['od3t'] }]);
    // catégories : une de trop longue refusée, une ajoutée, une renommée (l'en-tête du fichier change, les images restent)
    await p.fill('#categorieNouvelle', 'Une catégorie bien trop longue');
    await p.click('#categorieAjouter');
    assert.match(await texte(p, '#msgCategories'), /23 octets au plus/);
    await p.fill('#categorieNouvelle', 'Voyages');
    await p.click('#categorieAjouter');
    await attendreAppel(p, 'themes_categories');
    assert.deepEqual((await appels(p, 'themes_categories'))[0], { categories: ['Paysages', 'Voyages'] });
    const ligne = p.locator('#categoriesListe > div').filter({ has: p.locator('input[aria-label*="Paysages"]') });
    await ligne.locator('input').fill('Mes paysages');
    await ligne.getByRole('button', { name: 'Renommer' }).click();
    await attendreAppel(p, 'theme_enregistrer');
    const r = (await appels(p, 'theme_enregistrer'))[0];
    assert.deepEqual([r.id, r.meta.nom, r.meta.categorie, r.sources], ['0a0a0a0a0a0a0a0a', 'Aube', 'Mes paysages', null]);
    const renomme = Buffer.from(r.od3t);
    assert.equal(renomme.subarray(48, 60).toString(), 'Mes paysages');
    const ref = relire(renomme);
    if (ref) assert.deepEqual([ref.name, ref.category, ref.id], ['Aube', 'Mes paysages', r.meta.empreinte.id]);
    await capture(p, 'themes-bibliotheque');
    await p.context().close();
  });

  // Un dessin à deux couleurs : un cadre noir (attribut) et un chevron rouge (classe d'une feuille de style), et un texte
  // que le tracé ignore
  const DEUX_COULEURS = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="100mm" height="80mm" viewBox="0 0 100 80">
    <style>.r { stroke: #E53935; fill: none }</style>
    <rect x="5" y="5" width="90" height="70" rx="5" fill="none" stroke="black"/>
    <path class="r" d="M10 70 L50 10 L90 70"/>
    <text x="10" y="40">ignoré</text>
  </svg>`;
  const importerSvg = async (p) => {
    await p.click('#onglet-stylo');
    await p.setInputFiles('#styloFichier', { name: 'deux.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(DEUX_COULEURS) });
    await p.waitForFunction(() => document.querySelectorAll('#styloObjets li').length === 1 && document.querySelectorAll('#styloListe .stylo').length === 2);
  };
  // pixels de l'aperçu du tracé proches du noir, et du rouge du dessin
  const pixels = (p) => p.evaluate(() => {
    const c = document.querySelector('#styloApercu'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let noir = 0, rouge = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] < 60 && d[i + 1] < 60 && d[i + 2] < 60) noir++;
      if (d[i] > 180 && d[i + 1] < 110 && d[i + 2] < 110) rouge++;
    }
    return { noir, rouge };
  });
  // le G-code tel qu'il serait enregistré
  const gcodeEnregistre = async (p) => {
    const n = (await appels(p, 'stylo_enregistrer')).length;
    await p.click('#styloEnregistrer');
    await attendreAppel(p, 'stylo_enregistrer', n + 1);
    return (await appels(p, 'stylo_enregistrer'))[n].texte;
  };
  const boiteDe = (g) => /^M2020 V1 W148\.00 H210\.00 X([\d.]+) Y([\d.]+) I([\d.]+) J([\d.]+) P\d$/m.exec(g).slice(1).map(Number);
  // un dessin au trait sur fond blanc, en PNG (comme ceux de l'utilisateur)
  const dessinPng = (p) => p.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 600, height: 400 }), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, 600, 400);
    x.strokeStyle = '#111'; x.lineWidth = 5;
    x.beginPath(); x.arc(300, 200, 120, 0, 2 * Math.PI); x.stroke();
    x.beginPath(); x.moveTo(200, 330); x.lineTo(400, 330); x.stroke();
    return c.toDataURL('image/png').split(',')[1];
  });
  const STYLO_FW = { version: { hostname: 'coreone-atelier', firmware: '9.1.0+18000.OD3D.48', printer: '7.1.0', modele: 'coreone' }, statut: {} };

  await essai('Stylo : SVG posé et choisi, texte ajouté, clavier, angle, annuler, envoi, firmware refusé, langue', async () => {
    const p = await ouvrir({ imprimante_etat: STYLO_FW, stylo_envoyer: { nom: 'stylo-deux.gcode', lance: true }, stylo_enregistrer: null,
      dialogue_enregistrer: '/Users/moi/stylo-deux.gcode' });
    assert.ok(await p.locator('#onglet-stylo').isVisible(), 'onglet visible pour la CORE One');
    await importerSvg(p);
    // posé au centre de la zone, déjà choisi : ses réglages sont ouverts
    assert.ok(await p.locator('#styloPanneauObjet').isVisible());
    assert.equal(await texte(p, '#styloObjetTitre'), 'deux.svg');
    const z = await p.evaluate(() => StyloGeo.ZONE); // les cotes ne sont écrites qu'une fois, dans stylo-geo.js
    assert.equal(Number(await p.inputValue('#styloX')), Math.round((z.x0 + z.x1) / 2 * 10) / 10);
    assert.deepEqual(await p.$$eval('#styloListe input[type=text]', (e) => e.map((x) => x.value)), ['Noir', 'Rouge']);
    assert.match(await texte(p, '#msgDessin'), /textes du dessin ne sont pas tracés/);
    await p.waitForFunction(() => document.querySelectorAll('#styloBilan li').length === 3);
    const vu = await pixels(p);
    assert.ok(vu.noir > 100 && vu.rouge > 100, `aperçu : ${JSON.stringify(vu)}`);
    // lecture animée : le curseur avance, puis s'arrête à la pause
    await p.click('#styloLire');
    await p.waitForTimeout(400);
    await p.click('#styloLire');
    const avance = Number(await p.inputValue('#styloCurseur'));
    assert.ok(avance > 0 && avance < 1000, `curseur à ${avance}`);
    // un bloc de texte, au 2e stylo
    await p.click('#styloAjoutTexte');
    await p.waitForFunction(() => document.querySelectorAll('#styloObjets li').length === 2);
    await p.fill('#styloTexte', 'Été à Noël');
    await p.selectOption('#styloObjetStylo', { index: 1 });
    // au clavier : 3 mm à droite
    const x0 = Number(await p.inputValue('#styloX'));
    await p.focus('#styloFeuille');
    for (let k = 0; k < 3; k++) await p.keyboard.press('ArrowRight');
    assert.equal(Number(await p.inputValue('#styloX')), x0 + 3);
    // tourné de 90° par le champ d'angle : la boîte du texte devient haute et étroite
    const avantAngle = boiteDe(await gcodeEnregistre(p));
    await p.fill('#styloAngle', '90');
    const apresAngle = boiteDe(await gcodeEnregistre(p));
    assert.notDeepEqual(apresAngle, avantAngle);
    // annuler : l'angle revient
    await p.click('#styloAnnuler');
    assert.equal(await p.inputValue('#styloAngle'), '0');
    await p.focus('#styloFeuille');
    await p.keyboard.press('Meta+Shift+z');
    assert.equal(await p.inputValue('#styloAngle'), '90');
    await capture(p, 'stylo-clair-fr');
    // envoi : le firmware est lu d'abord, puis le fichier part avec l'en-tête du contrat
    await p.click('#styloEnvoyer');
    await attendreAppel(p, 'stylo_envoyer');
    const { nom, texte: g, imprimer } = (await appels(p, 'stylo_envoyer'))[0];
    assert.deepEqual([nom, imprimer], ['deux', true]);
    assert.ok(g.startsWith('; od3d-stylo 1\n') && g.endsWith('M2022\n'));
    assert.match(g, /^M862\.6 P"OD3D Stylo"$/m);
    assert.equal(g.match(/^M2021 /gm).length, 2);
    assert.match(g, /^M2021 S1 P2 N"Noir" C"000000" Q80$/m, 'pression de 80 g par défaut');
    const [bx0, by0, bx1, by1] = boiteDe(g);
    assert.ok(bx0 >= z.x0 && bx1 <= z.x1 && by0 >= z.y0 && by1 <= z.y1, 'boîte dans la zone utile');
    for (const [, x, y] of g.matchAll(/^G[01] X([\d.]+) Y([\d.]+)/gm)) assert.ok(x >= bx0 && x <= bx1 && y >= by0 && y <= by1, `${x} ${y}`);
    await p.waitForFunction(() => document.querySelector('#msgStylo').className.includes('ok'));
    assert.equal(await texte(p, '#msgStylo'), '« stylo-deux.gcode » est sur l’imprimante : c’est parti.');
    // un firmware sans mode stylo : envoi refusé, avec la raison ; une version d'essai : envoyée avec un avertissement
    await changer(p, { imprimante_etat: { version: { firmware: '6.2.0+8000', printer: '7.1.0', modele: 'coreone' }, statut: {} } });
    await p.click('#styloEnvoyer');
    await p.waitForFunction(() => document.querySelector('#msgStylo').textContent.includes('6.2.0'));
    assert.match(await texte(p, '#msgStylo'), /^Envoi refusé : le firmware 6\.2\.0\+8000 n’a pas le mode stylo\. .*enregistrer le fichier\.$/);
    assert.equal((await appels(p, 'stylo_envoyer')).length, 1);
    await changer(p, { imprimante_etat: { version: { firmware: '9.1.0+17900.OD3D', printer: '7.1.0', modele: 'coreone' }, statut: {} } });
    await p.click('#styloEnvoyer');
    await attendreAppel(p, 'stylo_envoyer', 2);
    await p.waitForFunction(() => document.querySelector('#msgStylo').textContent.startsWith('Version d’essai'));
    // la feuille en paysage, puis le changement de langue : rien n'est perdu (PF-05)
    await p.click('#styloFini');
    await p.check('input[name=styloSens][value=paysage]');
    assert.match(await gcodeEnregistre(p), /^; orientation = paysage$/m);
    await p.click('#langue');
    await p.waitForFunction(() => document.documentElement.lang === 'en' && document.querySelectorAll('#styloObjets li').length === 2);
    assert.deepEqual(await p.$$eval('#styloObjets .objet-nom', (e) => e.map((x) => x.textContent)), ['Été à Noël', 'deux.svg']);
    assert.deepEqual(await p.$$eval('#styloListe input[type=text]', (e) => e.map((x) => x.value)), ['Noir', 'Rouge']);
    assert.ok(await p.isChecked('input[name=styloSens][value=paysage]'));
    await p.waitForFunction(() => document.querySelectorAll('#styloBilan li').length === 3);
    await p.context().close();
  });

  await essai('Stylo : image PNG posée en un geste, détourée, tracée au trait, déplacée ; glisser-déposer', async () => {
    const p = await ouvrir({ imprimante_etat: STYLO_FW, stylo_enregistrer: null, dialogue_enregistrer: '/Users/moi/stylo-rond.gcode' });
    await p.click('#onglet-stylo');
    const png = Buffer.from(await dessinPng(p), 'base64');
    await p.setInputFiles('#styloFichier', { name: 'rond.png', mimeType: 'image/png', buffer: png });
    // posée, choisie, et tracée « au trait » : choisi tout seul pour un dessin au trait
    await p.waitForFunction(() => document.querySelector('[data-mode="trait"]').getAttribute('aria-pressed') === 'true', null, { timeout: 8000 });
    assert.equal(await texte(p, '#styloObjetTitre'), 'rond.png');
    await p.waitForFunction(() => document.querySelectorAll('#styloBilan li').length === 2);
    // détourée : recadrée sur le dessin (le cercle de 250 px et la barre), donc plus large que haute
    const [l, h] = [Number(await p.inputValue('#styloL')), Number(await p.inputValue('#styloH'))];
    assert.ok(l > 0 && h > 0 && l / h > 0.95 && l / h < 1.3, `${l} × ${h}`);
    const g1 = await gcodeEnregistre(p);
    assert.ok(g1.match(/^G1 X/gm).length > 20);
    // déplacée à la souris : on la tire de 20 px vers la droite
    const r = await p.locator('#styloFeuille').boundingBox(), x0 = Number(await p.inputValue('#styloX'));
    await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await p.mouse.down();
    await p.mouse.move(r.x + r.width / 2 + 10, r.y + r.height / 2, { steps: 3 });
    await p.mouse.move(r.x + r.width / 2 + 20, r.y + r.height / 2, { steps: 3 });
    await p.mouse.up();
    assert.ok(Number(await p.inputValue('#styloX')) > x0 + 1, 'déplacée');
    // hachures : leurs réglages s'ouvrent, le tracé change ; plus de blanc retiré : moins d'encre
    await p.click('[data-mode="hachures"]');
    assert.ok(await p.locator('#styloChampsHachures').isVisible());
    await p.waitForFunction((n) => document.querySelector('#styloBilan').textContent !== n, await texte(p, '#styloBilan'));
    assert.notEqual(await gcodeEnregistre(p), g1);
    await capture(p, 'stylo-image');
    // un SVG glissé sur la feuille : posé de même
    await p.evaluate((svg) => {
      const d = new DataTransfer();
      d.items.add(new File([svg], 'glisse.svg', { type: 'image/svg+xml' }));
      document.querySelector('#styloFeuille').dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true }));
    }, DEUX_COULEURS);
    await p.waitForFunction(() => document.querySelectorAll('#styloObjets li').length === 2);
    assert.equal(await texte(p, '#styloObjetTitre'), 'glisse.svg');
    // un SVG qui ne contient qu'une image PNG : l'image est posée, son clair retiré
    await p.setInputFiles('#styloFichier', { name: 'avec-image.svg', mimeType: 'image/svg+xml',
      buffer: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="60mm" height="40mm"><image width="60" height="40" href="data:image/png;base64,${png.toString('base64')}"/></svg>`) });
    await p.waitForFunction(() => document.querySelectorAll('#styloObjets li').length === 3);
    assert.equal(await texte(p, '#styloObjetTitre'), 'avec-image-image.png');
    assert.equal(await texte(p, '#msgDessin'), '');
    // retirer, puis annuler : elle revient
    await p.click('#styloRetirerObjet');
    assert.equal(await p.locator('#styloObjets li').count(), 2);
    await p.click('#styloAnnuler');
    assert.equal(await p.locator('#styloObjets li').count(), 3);
    await p.context().close();
  });

  await essai('Stylo : SVG vectorisé tracé au trait ; allures ; « Tracer encore » ; projet enregistré puis rouvert', async () => {
    const p = await ouvrir({ imprimante_etat: STYLO_FW, stylo_envoyer: { nom: 'stylo-voiture.gcode', lance: true }, stylo_enregistrer: null,
      stylo_projet_enregistrer: null, dialogue_enregistrer: '/Users/moi/voiture.pfstylo' });
    await p.click('#onglet-stylo');
    // un dessin vectorisé : chaque trait est une forme pleine et fine, en rouge (comme la voiture du 11/12)
    const vectorise = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 120" width="300" height="120">
      <path fill="#E53935" fill-rule="evenodd" d="M70 100a40 40 0 1 1 80 0h-2a38 38 0 1 0-76 0z"/>
      <path fill="#E53935" fill-rule="evenodd" d="M190 100a40 40 0 1 1 80 0h-2a38 38 0 1 0-76 0z"/>
      <rect fill="#E53935" x="20" y="99" width="260" height="2"/><rect fill="#E53935" x="40" y="40" width="200" height="2"/></svg>`;
    await p.setInputFiles('#styloFichier', { name: 'voiture.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(vectorise) });
    await p.waitForFunction(() => document.querySelector('[data-mode="trait"]').getAttribute('aria-pressed') === 'true', null, { timeout: 10000 });
    assert.equal(await texte(p, '#styloObjetTitre'), 'voiture.svg');
    assert.ok(await p.locator('#styloChampsPhoto').isVisible(), 'tracé comme une image');
    // au stylo de sa couleur (le rouge)
    assert.equal(await p.locator('#styloObjetStylo option:checked').textContent(), '2. Rouge');
    await p.waitForFunction(() => document.querySelectorAll('#styloBilan li').length === 2);
    const g = await gcodeEnregistre(p);
    assert.match(g, /^M2021 S1 P1 N"Rouge" C"E53935" Q80$/m);
    // l'allure « Soigné » (partie Tracé des réglages) : tracé, stylo levé et pose plus lents
    await p.click('#styloFini');
    await p.locator('#styloAllure [data-allure="soigne"]').click();
    const soigne = await gcodeEnregistre(p);
    assert.match(soigne, /^G0 X[\d.]+ Y[\d.]+ F4800$/m);
    assert.match(soigne, /^G1 Z[\d.]+ F480$/m);
    assert.equal(await p.locator('#styloAllure [data-allure="soigne"]').getAttribute('aria-pressed'), 'true');
    // envoyé, puis « Tracer encore » : le même fichier, renvoyé et lancé
    await p.click('#styloEnvoyer');
    await attendreAppel(p, 'stylo_envoyer');
    await p.waitForFunction(() => !document.querySelector('#styloEncore').hidden);
    await p.click('#styloEncore');
    await attendreAppel(p, 'stylo_envoyer', 2);
    const [premier, second] = await appels(p, 'stylo_envoyer');
    assert.deepEqual(second, premier);
    // le projet enregistré, puis rouvert dans une autre fenêtre : le même G-code
    await p.click('#styloProjetEnregistrer');
    await attendreAppel(p, 'stylo_projet_enregistrer');
    const projet = (await appels(p, 'stylo_projet_enregistrer'))[0];
    assert.equal(projet.chemin, '/Users/moi/voiture.pfstylo');
    assert.ok(projet.texte.startsWith('{"format":"pfstylo","version":1,'));
    assert.deepEqual((await appels(p, 'dialog.save')).at(-1).filters, [{ name: 'Projet de tracé', extensions: ['pfstylo'] }]);
    await p.context().close();
    const q = await ouvrir({ imprimante_etat: STYLO_FW, stylo_enregistrer: null, dialogue_enregistrer: '/Users/moi/x.gcode' });
    await q.click('#onglet-stylo');
    await q.setInputFiles('#styloProjetFichier', { name: 'voiture.pfstylo', mimeType: 'application/json', buffer: Buffer.from(projet.texte) });
    await q.waitForFunction(() => document.querySelector('#msgDessin').textContent.includes('est ouvert'));
    await q.waitForFunction(() => document.querySelectorAll('#styloBilan li').length === 2, null, { timeout: 10000 });
    assert.equal(await gcodeEnregistre(q), soigne);
    // un fichier qui n'est pas un projet : refusé, rien ne change
    await q.setInputFiles('#styloProjetFichier', { name: 'faux.pfstylo', mimeType: 'application/json', buffer: Buffer.from('{"format":"autre"}') });
    await q.waitForFunction(() => document.querySelector('#msgDessin').textContent.includes('pas un projet lisible'));
    assert.equal(await q.locator('#styloObjets li').count(), 1);
    await q.context().close();
  });

  await essai('Stylo : réglages Simple / Tous, plafond refusé, flèche de retour, profil enregistré puis retrouvé, projet rouvert à l’identique', async () => {
    const scenario = { imprimante_etat: STYLO_FW, stylo_enregistrer: null, stylo_projet_enregistrer: null, dialogue_enregistrer: '/Users/moi/reglages.pfstylo' };
    const p = await ouvrir(scenario);
    await importerSvg(p);
    await p.click('#styloFini');
    const leve = p.getByLabel('Stylo levé (mm/s)', { exact: true }), stylo1 = p.locator('#styloListe .stylo').nth(0);
    const champDe = (base, nom) => base.locator('div.champ').filter({ has: p.getByLabel(nom, { exact: true }) });
    const reglageDe = (g, nom) => (new RegExp(`^; reglage_${nom} = (.*)$`, 'm').exec(g) || [])[1];
    // Simple : allure, type, couleur, pression, vitesse de tracé ; le reste caché
    assert.ok(await p.locator('#styloAllure').isVisible() && await stylo1.locator('select').isVisible() && await stylo1.locator('input[type=color]').isVisible());
    assert.ok(await stylo1.getByLabel('Pression (g)', { exact: true }).isVisible() && await stylo1.getByLabel('Tracé (mm/s)', { exact: true }).isVisible());
    assert.ok(!(await leve.isVisible()) && !(await stylo1.getByLabel('Levée (mm)', { exact: true }).isVisible()) && !(await p.locator('#styloMarges').isVisible()));
    await p.click('[data-niveau="tous"]');
    assert.ok(await leve.isVisible() && await stylo1.getByLabel('Largeur de la pointe (mm)', { exact: true }).isVisible() && await p.getByLabel('Marge du haut (mm)', { exact: true }).isVisible());
    assert.match(await texte(p, '#styloLimites'), /Stylo levé\s+150 mm\/s au plus/);
    // sans raccord, la distance de raccord est grisée
    const raccord = p.getByLabel('Raccorder les traits proches', { exact: true }), distance = p.getByLabel('Distance de raccord (fois la pointe)', { exact: true });
    await raccord.uncheck();
    assert.ok(await distance.isDisabled());
    await raccord.check();
    assert.ok(await distance.isEnabled());
    await capture(p, 'stylo-reglages-clair-fr');
    // un réglage changé : la flèche « valeur du profil » et « modifié » ; le fichier suit
    await leve.fill('100');
    const fleche = champDe(p, 'Stylo levé (mm/s)').locator('.retour');
    assert.ok(await fleche.isVisible() && await p.locator('#styloTrace .modifie').isVisible());
    assert.equal(await fleche.getAttribute('title'), 'Remettre la valeur du profil : 150 mm/s');
    let g = await gcodeEnregistre(p);
    assert.match(g, /^G0 X[\d.]+ Y[\d.]+ F6000$/m);
    assert.equal(reglageDe(g, 'stylo_1_vitesse_stylo_leve_mm_s'), '100');
    // la flèche remet la valeur du profil
    await fleche.click();
    assert.equal(await leve.inputValue(), '150');
    assert.ok(!(await fleche.isVisible()) && !(await p.locator('#styloTrace .modifie').isVisible()));
    // un plafond de l'imprimante : refusé, ramené à la borne, et dit
    await leve.fill('999');
    await leve.press('Tab');
    assert.equal(await leve.inputValue(), '150');
    assert.equal(await champDe(p, 'Stylo levé (mm/s)').locator('.message').innerText(), 'Stylo levé : 150 mm/s au plus, limite de l’imprimante.');
    const pression = stylo1.getByLabel('Pression (g)', { exact: true });
    await pression.fill('5');
    await pression.press('Tab');
    assert.equal(await pression.inputValue(), '10');
    assert.equal(await stylo1.locator(':scope > .message').innerText(), 'Pression : 10 g au moins, limite de l’imprimante.'); // sous la grille du stylo
    // la pointe fine : 20 g, vitesse douce
    await stylo1.locator('select').selectOption('pointe_fine');
    assert.equal(await pression.inputValue(), '20');
    // enregistré en profil à soi, choisi aussitôt, plus « modifié »
    await leve.fill('100');
    await p.locator('#styloTrace .actions').getByText('Enregistrer sous…').click();
    await p.fill('.nom-profil input', 'Lent');
    await p.press('.nom-profil input', 'Enter');
    assert.equal(await p.locator('#styloProfilTrace option:checked').textContent(), 'Lent');
    assert.ok(!(await p.locator('#styloTrace .modifie').isVisible()));
    g = await gcodeEnregistre(p);
    assert.match(g, /^M2021 S1 P2 N"Noir" C"000000" Q20$/m);
    assert.equal(reglageDe(g, 'profil_trace'), 'Lent');
    // retrouvé après rechargement, avec le niveau choisi
    await p.reload();
    await p.click('#onglet-stylo');
    await p.waitForFunction(() => document.querySelectorAll('#styloBilan li').length === 3);
    assert.ok(await leve.isVisible(), 'niveau « Tous les réglages » gardé');
    assert.equal(await p.locator('#styloProfilTrace option:checked').textContent(), 'Lent');
    assert.equal(await leve.inputValue(), '100');
    await p.selectOption('#styloProfilTrace', 'normal');
    assert.equal(await leve.inputValue(), '150');
    await p.selectOption('#styloProfilTrace', { label: 'Lent' });
    assert.equal(await leve.inputValue(), '100');
    assert.equal(await gcodeEnregistre(p), g);
    // le projet porte ses valeurs : rouvert ailleurs, sans le profil, le même fichier
    await p.click('#styloProjetEnregistrer');
    await attendreAppel(p, 'stylo_projet_enregistrer');
    const projet = (await appels(p, 'stylo_projet_enregistrer'))[0].texte;
    await p.locator('#styloTrace .actions').getByText('Supprimer').click();
    assert.equal(await p.locator('#styloProfilTrace option', { hasText: 'Lent' }).count(), 0);
    assert.equal(await leve.inputValue(), '100', 'ses valeurs restent');
    await p.context().close();
    const q = await ouvrir(scenario);
    await q.click('#onglet-stylo');
    await q.setInputFiles('#styloProjetFichier', { name: 'reglages.pfstylo', mimeType: 'application/json', buffer: Buffer.from(projet) });
    await q.waitForFunction(() => document.querySelector('#msgDessin').textContent.includes('est ouvert'));
    await q.waitForFunction(() => document.querySelectorAll('#styloBilan li').length === 3, null, { timeout: 10000 });
    // les mêmes valeurs, les mêmes lignes ; seul le nom du profil, qui n'est plus là, devient « normal »
    const rouvert = await gcodeEnregistre(q);
    assert.equal(rouvert, g.replace('; reglage_profil_trace = Lent', '; reglage_profil_trace = normal'));
    assert.ok(await q.locator('#styloTrace .modifie').isVisible(), 'sans son profil : « modifié » par rapport à Normal');
    await q.context().close();
  });

  await essai('Stylo : fichiers piégés arrêtés vite, avec la raison ; le dessin d’avant reste', async () => {
    const p = await ouvrir({ imprimante_etat: STYLO_FW });
    await importerSvg(p);
    const essayer = async (nom, contenu, type = 'image/svg+xml') => {
      const t = Date.now();
      await p.setInputFiles('#styloFichier', { name: nom, mimeType: type, buffer: Buffer.from(contenu) });
      await p.waitForFunction(() => document.querySelector('#msgDessin').className.includes('ko'), null, { timeout: 8000 });
      assert.ok(Date.now() - t < 6000, `${nom} : ${Date.now() - t} ms`);
      const m = await texte(p, '#msgDessin');
      await p.evaluate(() => { document.querySelector('#msgDessin').className = 'message'; });
      return m;
    };
    // 10 millions de copies par « use »
    let bombe = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><path id="n0" d="M0 0H1" stroke="#000"/>';
    for (let k = 1; k <= 7; k++) bombe += `<g id="n${k}">${`<use href="#n${k - 1}"/>`.repeat(10)}</g>`;
    assert.match(await essayer('bombe.svg', bombe + '</defs><use href="#n7"/></svg>'), /^Dessin trop chargé : plus de 20\s000 traits\.$/);
    assert.match(await essayer('gros.svg', '<svg>' + ' '.repeat(10e6) + '</svg>'), /^Fichier trop gros : 10 Mo au plus\.$/);
    assert.match(await essayer('casse.svg', '<svg><g></svg>'), /n’est pas un fichier SVG lisible/);
    assert.match(await essayer('blanc.png', Buffer.from(await p.evaluate(() => { const c = Object.assign(document.createElement('canvas'), { width: 50, height: 50 }); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 50, 50); return c.toDataURL('image/png').split(',')[1]; }), 'base64'), 'image/png'), /toute blanche/);
    assert.match(await essayer('faux.png', 'pas une image', 'image/png'), /n’est pas une image lisible/);
    assert.equal(await p.locator('#styloObjets li').count(), 1, 'le dessin d’avant reste');
    await p.context().close();
  });

  await essai('Stylo : caché pour la CORE One L ; page en anglais, sombre, sans fil de calcul', async () => {
    const l = await ouvrir({ imprimante_etat: { ...STYLO_FW, version: { ...STYLO_FW.version, printer: '8.1.0', modele: 'coreonel' } } });
    await l.waitForFunction(() => document.querySelector('#onglet-stylo').hidden);
    assert.ok(await l.locator('#stylo').isHidden());
    await l.context().close();

    const p = await ouvrir({ imprimante_etat: STYLO_FW }, true);
    // une première ouverture en anglais : rien de gardé d'avant
    await p.evaluate(() => { localStorage.clear(); localStorage.setItem('pf-langue', 'en'); });
    await p.addInitScript(() => { window.Worker = undefined; }); // sans fil de calcul : la page calcule elle-même
    await p.reload();
    await importerSvg(p);
    await p.waitForFunction(() => document.querySelectorAll('#styloBilan li').length === 3);
    await p.click('#styloAjoutTexte');
    await p.fill('#styloTexte', 'Hello');
    await p.waitForFunction(() => document.querySelectorAll('#styloObjets li').length === 2);
    await p.click('#styloFini');
    await p.click('[data-niveau="tous"]'); // tous les réglages, en anglais aussi
    await p.locator('#styloListe .stylo').nth(0).getByLabel('Drawing (mm/s)', { exact: true }).fill('33'); // une flèche de retour, son texte
    const tout = await p.evaluate(() => {
      const v = document.querySelector('#stylo'), t = [v.innerText, document.querySelector('#onglet-stylo').textContent];
      for (const e of v.querySelectorAll('option')) t.push(e.textContent);
      for (const e of v.querySelectorAll('[aria-label], [placeholder], [title]')) t.push(e.getAttribute('aria-label') || '', e.getAttribute('placeholder') || '', e.getAttribute('title') || '');
      return t.join('\n');
    });
    const francais = tout.match(/[éèêàâçùûôîœ«»]|\b(le|la|les|du|des|une?|et|est|stylo|feuille|texte|dessin|couleur|lire|vitesse|tracer|envoyer|annuler|ajuster)\b/gi);
    assert.equal(francais, null, `texte français restant : ${francais}`);
    assert.deepEqual(await p.$$eval('#styloListe input[type=text]', (e) => e.map((x) => x.value)), ['Black', 'Red']);
    await capture(p, 'stylo-sombre-en');
    await p.context().close();
  });

  assert.deepEqual(erreurs, [], 'erreurs JavaScript dans la page');
  console.log(`\n${resultats.length} essais réussis, aucune erreur dans la page.`);
} catch (e) {
  console.error('ÉCHEC :', e.message, erreurs.length ? `\nerreurs de la page : ${erreurs.join(' | ')}` : '');
  process.exitCode = 1;
} finally {
  await navigateur.close();
  serveur.kill();
}
