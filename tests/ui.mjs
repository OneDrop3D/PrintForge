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
        // la sauvegarde du Stylo (stylo.rs) : gardée le temps de l'onglet, relue après un rechargement ; jamais « propre »
        // (la fermeture normale de la fenêtre n'existe pas ici) ; scénario stylo_sauvegarde_lire : une sauvegarde donnée
        if (cmd === 'stylo_sauvegarde_ecrire') sessionStorage.setItem('__sauvegarde', JSON.stringify({ texte: args.texte, etat: { ...args.etat, propre: false } }));
        if (cmd === 'stylo_sauvegarde_effacer') sessionStorage.removeItem('__sauvegarde');
        if (cmd === 'stylo_sauvegarde_lire' && window.__s.stylo_sauvegarde_lire === null) return JSON.parse(sessionStorage.getItem('__sauvegarde'));
        return repondre(cmd);
      }
    },
    // les événements de stylo.rs (stylo:fermeture, stylo:ouvrir) : window.__evenement(nom) les envoie
    event: { listen: async (nom, f) => { (window.__ecoutes ||= {})[nom] = f; return () => {}; } },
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
  dialogue_oui: true,
  // le Stylo : sauvegarde, fermeture retenue, « Ouvrir avec », récents
  stylo_sauvegarde_ecrire: null, stylo_sauvegarde_lire: null, stylo_sauvegarde_effacer: null, stylo_modifie: null, stylo_fermer: null, stylo_fermeture_question: null,
  stylo_a_ouvrir: [], stylo_fichiers_existent: []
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
  // Envoyer ▾ › Envoyer ce plateau…, puis la fenêtre d'envoi (pas de fenêtre si l'envoi est refusé avant)
  const envoyerCe = async (p, fenetre = true) => {
    await menu(p, '#styloEnvoyer', '#styloEnvoyerPlateau');
    if (fenetre) { await p.waitForSelector('#styloEnvoi[open]'); await p.click('#styloEnvoiConfirmer'); }
  };
  // un rechargement, la sauvegarde écrite avant (comme au changement de langue)
  const recharger = async (p) => { await p.evaluate(() => avantRechargement()); await p.reload(); };
  // l'atelier : la vue du centre (Préparer ou Aperçu), et les menus de la barre du haut
  const vue = async (p, nom) => { await p.click(`[data-vue-centre="${nom}"]`); await p.waitForTimeout(80); };
  const menu = async (p, ouvrir, choix) => { await p.click(ouvrir); await p.click(choix); };
  // pixels de l'aperçu du tracé proches du noir, et du rouge du dessin (l'aperçu montré le temps de les compter)
  const pixels = async (p) => { await vue(p, 'apercu'); const n = await pixelsVus(p); await vue(p, 'preparer'); return n; };
  const pixelsVus = (p) => p.evaluate(() => {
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
    await menu(p, '#styloMenuProjet', '#styloMenuExporter'); // la barre du haut : visible aussi avec les pages de réglages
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
    // lecture animée (dans l'aperçu) : le curseur avance, puis s'arrête à la pause
    await vue(p, 'apercu');
    await p.click('#styloLire');
    await p.waitForTimeout(400);
    await p.click('#styloLire');
    const avance = Number(await p.inputValue('#styloCurseur'));
    assert.ok(avance > 0 && avance < 1000, `curseur à ${avance}`);
    await vue(p, 'preparer');
    // un bloc de texte, au 2e stylo
    await menu(p, '#styloMenuAjouter', '#styloAjoutTexte');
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
    // envoi : le firmware est lu d'abord, puis la fenêtre d'envoi, puis le fichier part avec l'en-tête du contrat
    await menu(p, '#styloEnvoyer', '#styloEnvoyerPlateau');
    await p.waitForSelector('#styloEnvoi[open]');
    assert.equal(await texte(p, '#styloEnvoiTitre'), 'Envoyer ce plateau');
    assert.deepEqual(await p.$$eval('#styloEnvoi .envoi-stylos li', (e) => e.map((x) => x.textContent)), ['1. NoirFeutre fin', '2. RougeFeutre fin']);
    assert.match(await texte(p, '#styloEnvoiCorps'), /Fichier\s+stylo-deux\.gcode[\s\S]*Imprimante\s+coreone-atelier/);
    assert.ok(await p.locator('#styloEnvoiLancerChamp').isHidden(), 'un plateau : envoyé et lancé');
    await capture(p, 'stylo-envoi-clair-fr');
    await p.click('#styloEnvoiConfirmer');
    await attendreAppel(p, 'stylo_envoyer');
    const { nom, texte: g, imprimer } = (await appels(p, 'stylo_envoyer'))[0];
    assert.deepEqual([nom, imprimer], ['deux', true]);
    assert.ok(g.startsWith('; od3d-stylo 1\n') && g.endsWith('M2022\n'));
    assert.match(g, /^M862\.6 P"OD3D Stylo"$/m);
    assert.equal(g.match(/^M2021 /gm).length, 2);
    assert.match(g, /^M2021 S1 P2 N"Noir" C"000000" Q80 X[\d.]+ Y[\d.]+$/m, 'pression de 80 g par défaut, puis le point de calage');
    const [bx0, by0, bx1, by1] = boiteDe(g);
    assert.ok(bx0 >= z.x0 && bx1 <= z.x1 && by0 >= z.y0 && by1 <= z.y1, 'boîte dans la zone utile');
    for (const [, x, y] of g.matchAll(/^G[01] X([\d.]+) Y([\d.]+)/gm)) assert.ok(x >= bx0 && x <= bx1 && y >= by0 && y <= by1, `${x} ${y}`);
    await p.waitForFunction(() => document.querySelector('#msgStylo').className.includes('ok'));
    assert.equal(await texte(p, '#msgStylo'), '« stylo-deux.gcode » est sur l’imprimante : c’est parti.');
    // un firmware sans mode stylo : envoi refusé, avec la raison ; une version d'essai : envoyée avec un avertissement
    await changer(p, { imprimante_etat: { version: { firmware: '6.2.0+8000', printer: '7.1.0', modele: 'coreone' }, statut: {} } });
    await envoyerCe(p, false);
    await p.waitForFunction(() => document.querySelector('#msgStylo').textContent.includes('6.2.0'));
    assert.match(await texte(p, '#msgStylo'), /^Envoi refusé : le firmware 6\.2\.0\+8000 n’a pas le mode stylo\. .*enregistrer le fichier\.$/);
    assert.equal((await appels(p, 'stylo_envoyer')).length, 1);
    await changer(p, { imprimante_etat: { version: { firmware: '9.1.0+17900.OD3D', printer: '7.1.0', modele: 'coreone' }, statut: {} } });
    await envoyerCe(p);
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
    await p.waitForFunction(() => document.querySelector('[data-mode="trait"]')?.getAttribute('aria-pressed') === 'true', null, { timeout: 8000 });
    assert.equal(await texte(p, '#styloObjetTitre'), 'rond.png');
    await p.waitForFunction(() => document.querySelectorAll('#styloBilan li').length === 2);
    // l'image entière (lot A4, chantier B : plus recadrée sur l'encre) : 600 × 400 px, ses proportions gardées
    const [l, h] = [Number(await p.inputValue('#styloL')), Number(await p.inputValue('#styloH'))];
    assert.ok(l > 0 && h > 0 && Math.abs(l / h - 1.5) < 0.02, `${l} × ${h}`);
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
    assert.ok(await p.locator('#styloReglagesMode').getByLabel('Écart des lignes (mm)', { exact: true }).isVisible(), 'les réglages du mode choisi');
    assert.equal(await p.locator('#styloModes .mode').count(), 13, 'tous les modes, Plusieurs couleurs et CMJN');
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
    await p.waitForFunction(() => document.querySelector('[data-mode="trait"]')?.getAttribute('aria-pressed') === 'true', null, { timeout: 10000 });
    assert.equal(await texte(p, '#styloObjetTitre'), 'voiture.svg');
    assert.ok(await p.locator('#styloChampsPhoto').isVisible(), 'tracé comme une image');
    // au stylo de sa couleur (le rouge)
    assert.equal(await p.locator('#styloObjetStylo option:checked').textContent(), '2. Rouge');
    await p.waitForFunction(() => document.querySelectorAll('#styloBilan li').length === 2);
    const g = await gcodeEnregistre(p);
    assert.match(g, /^M2021 S1 P1 N"Rouge" C"E53935" Q80 X[\d.]+ Y[\d.]+$/m);
    // l'allure « Soigné » (partie Tracé des réglages) : tracé, stylo levé et pose plus lents
    await p.click('#styloFini');
    await p.locator('#styloAllure [data-allure="soigne"]').click();
    const soigne = await gcodeEnregistre(p);
    assert.match(soigne, /^G0 X[\d.]+ Y[\d.]+ F4800$/m);
    assert.match(soigne, /^G1 Z[\d.]+ F480$/m);
    assert.equal(await p.locator('#styloAllure [data-allure="soigne"]').getAttribute('aria-pressed'), 'true');
    // envoyé, puis « Tracer encore » : le même fichier, renvoyé et lancé
    await envoyerCe(p);
    await attendreAppel(p, 'stylo_envoyer');
    await p.waitForFunction(() => !document.querySelector('#styloEncore').hidden);
    await p.click('#styloEncore');
    await attendreAppel(p, 'stylo_envoyer', 2);
    const [premier, second] = await appels(p, 'stylo_envoyer');
    assert.deepEqual(second, premier);
    // le projet enregistré, puis rouvert dans une autre fenêtre : le même G-code
    await menu(p, '#styloMenuProjet', '#styloProjetEnregistrer');
    await attendreAppel(p, 'stylo_projet_enregistrer');
    const projet = (await appels(p, 'stylo_projet_enregistrer'))[0];
    assert.equal(projet.chemin, '/Users/moi/voiture.pfstylo');
    assert.ok(projet.texte.startsWith('{"format":"pfstylo","version":2,'));
    assert.deepEqual((await appels(p, 'dialog.save')).at(-1).filters, [{ name: 'Projet de tracé', extensions: ['pfstylo'] }]);
    await p.context().close();
    const q = await ouvrir({ imprimante_etat: STYLO_FW, stylo_enregistrer: null, dialogue_enregistrer: '/Users/moi/x.gcode',
      dialogue_fichier: '/Users/moi/voiture.pfstylo', stylo_projet_lire: projet.texte });
    await q.click('#onglet-stylo');
    await menu(q, '#styloMenuProjet', '#styloProjetOuvrir');
    await q.waitForFunction(() => document.querySelector('#msgDessin').textContent.includes('est ouvert'));
    assert.deepEqual((await appels(q, 'stylo_projet_lire'))[0], { chemin: '/Users/moi/voiture.pfstylo' });
    assert.deepEqual((await appels(q, 'dialog.open'))[0].filters, [{ name: 'Projet de tracé', extensions: ['pfstylo'] }]);
    await q.waitForFunction(() => document.querySelectorAll('#styloBilan li').length === 2, null, { timeout: 10000 });
    assert.equal(await gcodeEnregistre(q), soigne);
    // un fichier qui n'est pas un projet : refusé, rien ne change
    await changer(q, { dialogue_fichier: '/Users/moi/faux.pfstylo', stylo_projet_lire: '{"format":"autre"}' });
    await menu(q, '#styloMenuProjet', '#styloProjetOuvrir');
    await q.waitForFunction(() => document.querySelector('#msgDessin').textContent.includes('pas un projet lisible'));
    assert.equal(await q.locator('#styloObjets li').count(), 1);
    await q.context().close();
  });

  await essai('Atelier (A3) : pages de réglages, niveaux, recherche, favoris, Ma trousse ; plafond refusé, flèche de retour, profil retrouvé, projet rouvert à l’identique', async () => {
    const scenario = { imprimante_etat: STYLO_FW, stylo_enregistrer: null, stylo_projet_enregistrer: null, dialogue_enregistrer: '/Users/moi/reglages.pfstylo' };
    const p = await ouvrir(scenario);
    await importerSvg(p);
    await p.click('#styloFini');
    const page = p.locator('#styloPage'), leve = page.getByLabel('Stylo levé (mm/s)', { exact: true });
    const champDe = (nom) => page.locator('div.champ').filter({ has: p.getByLabel(nom, { exact: true }) });
    const reglageDe = (g, nom) => (new RegExp(`^; reglage_${nom} = (.*)$`, 'm').exec(g) || [])[1];
    const pages = () => p.$$eval('#styloPagesListe button', (e) => e.map((x) => x.textContent));
    const aller = async (nom) => { await p.locator('#styloPagesListe button', { hasText: nom }).click(); };
    // le panneau de droite : l'essentiel (allure, type, couleur), et les favoris (pression, vitesse de tracé) ; le reste dans les pages
    assert.ok(await p.locator('#styloAllure').isVisible() && await p.locator('#styloListe .stylo select').first().isVisible());
    assert.ok(await p.getByLabel('Pression (g) : stylo 1 (Noir)', { exact: true }).isVisible() && await p.getByLabel('Tracé (mm/s) : stylo 1 (Noir)', { exact: true }).isVisible());
    assert.equal(await p.getByLabel('Stylo levé (mm/s)', { exact: true }).count(), 0, 'pas dans le panneau');
    // « Tous les réglages… » : les pages, par-dessus la vue et le panneau ; au niveau Simple, seulement ses pages
    await p.click('#styloToutRegler');
    assert.ok(await p.locator('#styloPages').isVisible() && await p.locator('#styloPanneau').evaluate((e) => {
      const r = e.getBoundingClientRect(), q = document.querySelector('#styloPages').getBoundingClientRect();
      return q.left <= r.left && q.right >= r.right - 1;
    }), 'le panneau de droite est sous les pages');
    assert.equal(await texte(p, '#styloPagesTitre'), 'Réglages de Plateau 1');
    assert.deepEqual(await pages(), ['Vitesses', 'Couleurs', 'Texte', 'Modèles 3D', 'Ma trousse', 'Pointe et pression', 'Vitesse', 'Format', 'Limites de l’imprimante']);
    assert.equal(await p.getAttribute('#styloNiveaux [data-niveau="simple"]', 'aria-pressed'), 'true');
    // Expert : toutes les pages qui ont des réglages ; le niveau est gardé
    await p.click('#styloNiveaux [data-niveau="expert"]');
    assert.deepEqual(await pages(), ['Vitesses', 'Chemin', 'Courbes', 'Images', 'Couleurs', 'Texte', 'Modèles 3D', 'Ma trousse', 'Pointe et pression', 'Vitesse', 'Levée et pose', 'Format', 'Marges', 'Limites de l’imprimante']);
    await aller('Limites de l’imprimante');
    assert.match(await texte(p, '#styloLimites'), /Stylo levé\s+150 mm\/s au plus/);
    await aller('Marges');
    assert.ok(await page.getByLabel('Marge du haut (mm)', { exact: true }).isVisible());
    // « montré seulement si » : sans raccord, pas de distance de raccord
    await aller('Chemin');
    const raccord = page.getByLabel('Raccorder les traits proches', { exact: true }), distance = page.getByLabel('Distance de raccord (fois la pointe)', { exact: true });
    await raccord.uncheck();
    assert.ok(await distance.isHidden());
    await raccord.check();
    assert.ok(await distance.isVisible());
    await capture(p, 'stylo-reglages-clair-fr');
    // un réglage changé : la flèche « valeur du profil » et « modifié » en haut de la famille ; le fichier suit
    await aller('Vitesses');
    await leve.fill('100');
    const fleche = champDe('Stylo levé (mm/s)').locator('.retour');
    assert.ok(await fleche.isVisible() && await page.locator('.tete-famille .modifie').isVisible());
    assert.equal(await fleche.getAttribute('title'), 'Remettre la valeur du profil : 150 mm/s');
    let g = await gcodeEnregistre(p);
    assert.match(g, /^G0 X[\d.]+ Y[\d.]+ F6000$/m);
    assert.equal(reglageDe(g, 'stylo_1_vitesse_stylo_leve_mm_s'), '100');
    assert.ok(await p.locator('#styloPages').isVisible(), 'Exporter (menu Projet) ne ferme pas les pages');
    await fleche.click();
    assert.equal(await leve.inputValue(), '150');
    assert.ok(!(await fleche.isVisible()) && !(await page.locator('.tete-famille .modifie').isVisible()));
    // un plafond de l'imprimante : refusé, ramené à la borne, et dit
    await leve.fill('999');
    await leve.press('Tab');
    assert.equal(await leve.inputValue(), '150');
    assert.equal(await champDe('Stylo levé (mm/s)').locator('.message').innerText(), 'Stylo levé : 150 mm/s au plus, limite de l’imprimante.');
    // les réglages d'un stylo : lequel, son type ; la pointe fine : 20 g
    await aller('Pointe et pression');
    assert.equal(await p.locator('#styloPagesStylo option:checked').textContent(), '1. Noir');
    const pression = page.getByLabel('Pression (g)', { exact: true });
    await pression.fill('5');
    await pression.press('Tab');
    assert.equal(await pression.inputValue(), '10');
    assert.equal(await champDe('Pression (g)').locator('.message').innerText(), 'Pression : 10 g au moins, limite de l’imprimante.');
    await p.selectOption('#styloPageType', 'pointe_fine');
    assert.equal(await page.getByLabel('Pression (g)', { exact: true }).inputValue(), '20');
    assert.ok(await page.locator('.tete-famille .verrou').isVisible(), 'profil d’origine : verrouillé');
    // enregistré en profil de tracé à soi, choisi aussitôt, plus « modifié »
    await aller('Vitesses');
    await leve.fill('100');
    await page.locator('.tete-famille .actions').getByText('Enregistrer sous…').click();
    await p.fill('.nom-profil input', 'Lent');
    await p.press('.nom-profil input', 'Enter');
    assert.equal(await p.locator('#styloPageProfilTrace option:checked').textContent(), 'Lent');
    assert.ok(!(await page.locator('.tete-famille .modifie').isVisible()) && await page.locator('.tete-famille .verrou').count() === 0);
    assert.match(await texte(p, '#msgPages'), /Profil « Lent » enregistré/);
    g = await gcodeEnregistre(p);
    assert.match(g, /^M2021 S1 P2 N"Noir" C"000000" Q20 X[\d.]+ Y[\d.]+$/m);
    assert.equal(reglageDe(g, 'profil_trace'), 'Lent');
    // la recherche (Cmd + F) : le réglage et son chemin ; un clic ouvre sa page et le montre
    await p.click('#styloPagesFermer');
    assert.ok(await p.locator('#styloPages').isHidden());
    await p.focus('#styloFeuille');
    await p.keyboard.press('Meta+f');
    assert.ok(await p.locator('#styloPages').isVisible());
    assert.equal(await p.evaluate(() => document.activeElement.id), 'styloChercher');
    await p.keyboard.type('raccord');
    assert.deepEqual(await p.$$eval('#styloTrouves button span', (e) => e.map((x) => x.textContent)),
      ['Tracé › Chemin › Raccorder les traits proches', 'Tracé › Chemin › Distance de raccord']);
    await capture(p, 'atelier-recherche-clair-fr');
    await p.locator('#styloTrouves button').nth(1).click();
    assert.equal(await texte(p, '#styloPageTitre'), 'Chemin');
    assert.ok(await champDe('Distance de raccord (fois la pointe)').evaluate((e) => e.classList.contains('halo')), 'halo bref');
    assert.equal(await p.evaluate(() => document.activeElement.getAttribute('aria-label') || document.activeElement.labels?.[0]?.textContent), 'Distance de raccord (fois la pointe)');
    // un favori : l'étoile met « Stylo levé » au panneau de droite ; rangé en premier
    await aller('Vitesses');
    await champDe('Stylo levé (mm/s)').getByLabel('Favori : Stylo levé').click();
    assert.equal(await champDe('Stylo levé (mm/s)').getByLabel('Favori : Stylo levé').getAttribute('aria-pressed'), 'true');
    await p.keyboard.press('Escape');
    assert.ok(await p.locator('#styloPages').isHidden(), 'Échap ferme les pages');
    assert.equal(await p.locator('#styloFavoris').getByLabel('Stylo levé (mm/s)', { exact: true }).inputValue(), '100');
    await p.click('#styloFavorisRanger');
    assert.deepEqual(await p.$$eval('#styloFavoris ol.ranger li b', (e) => e.map((x) => x.textContent)), ['Pression', 'Tracé', 'Stylo levé']);
    await p.getByLabel('Monter : Stylo levé').click();
    await p.getByLabel('Monter : Stylo levé').click();
    await p.click('#styloFavorisRanger');
    assert.deepEqual(JSON.parse(await p.evaluate(() => localStorage.getItem('pf-stylo-favoris'))), [['trace', 'trajet'], ['stylo', 'pression'], ['stylo', 'vitesse']]);
    // retrouvé après rechargement : le profil, le niveau, les favoris
    await recharger(p);
    await p.click('#onglet-stylo');
    await p.waitForFunction(() => document.querySelectorAll('#styloBilan li').length === 3);
    assert.equal(await p.locator('#styloProfilTrace option:checked').textContent(), 'Lent');
    assert.equal(await p.locator('#styloFavoris').getByLabel('Stylo levé (mm/s)', { exact: true }).inputValue(), '100');
    await p.click('#styloToutRegler');
    assert.equal(await p.getAttribute('#styloNiveaux [data-niveau="expert"]', 'aria-pressed'), 'true', 'niveau gardé');
    await p.selectOption('#styloPageProfilTrace', 'normal');
    assert.equal(await leve.inputValue(), '150');
    await p.selectOption('#styloPageProfilTrace', { label: 'Lent' });
    assert.equal(await leve.inputValue(), '100');
    assert.equal(await gcodeEnregistre(p), g);
    // le projet porte ses valeurs : enregistré, puis le profil supprimé (« Annuler » le rendrait) : ses valeurs restent
    await menu(p, '#styloMenuProjet', '#styloProjetEnregistrer');
    await attendreAppel(p, 'stylo_projet_enregistrer');
    const projet = (await appels(p, 'stylo_projet_enregistrer'))[0].texte;
    await page.locator('.tete-famille .actions').getByText('Supprimer').click();
    assert.match(await texte(p, '#msgPages'), /Profil « Lent » supprimé/);
    assert.equal(await p.locator('#styloPageProfilTrace option', { hasText: 'Lent' }).count(), 0);
    assert.equal(await leve.inputValue(), '100', 'ses valeurs restent');
    // Ma trousse : les profils d'origine verrouillés ; un profil à soi, dupliqué puis supprimé (avec « Annuler »)
    await aller('Pointe et pression');
    await page.locator('.tete-famille .actions').getByText('Enregistrer sous…').click();
    await p.fill('.nom-profil input', 'Mon feutre');
    await p.press('.nom-profil input', 'Enter');
    await aller('Ma trousse');
    assert.equal(await page.locator('ul.profils').first().locator('li').count(), 6);
    assert.match(await page.locator('#styloMesProfils li').first().innerText(), /^Mon feutre\s+Pointe fine · 20 g/);
    await page.getByRole('button', { name: 'Dupliquer Mon feutre' }).click();
    assert.deepEqual(await page.locator('#styloMesProfils li b').allTextContents(), ['Mon feutre', 'Mon feutre (copie)']);
    await page.getByRole('button', { name: 'Supprimer Mon feutre (copie)' }).click();
    assert.deepEqual(await page.locator('#styloMesProfils li b').allTextContents(), ['Mon feutre']);
    await p.locator('#msgPages').getByText('Annuler').click();
    assert.deepEqual(await page.locator('#styloMesProfils li b').allTextContents(), ['Mon feutre', 'Mon feutre (copie)']);
    await capture(p, 'atelier-trousse-clair-fr');
    await p.context().close();
    const q = await ouvrir({ ...scenario, dialogue_fichier: '/Users/moi/reglages.pfstylo', stylo_projet_lire: projet });
    await q.click('#onglet-stylo');
    await menu(q, '#styloMenuProjet', '#styloProjetOuvrir');
    await q.waitForFunction(() => document.querySelector('#msgDessin').textContent.includes('est ouvert'));
    await q.waitForFunction(() => document.querySelectorAll('#styloBilan li').length === 3, null, { timeout: 10000 });
    // les mêmes valeurs, les mêmes lignes ; seul le nom du profil, qui n'est plus là, devient « normal »
    const rouvert = await gcodeEnregistre(q);
    assert.equal(rouvert, g.replace('; reglage_profil_trace = Lent', '; reglage_profil_trace = normal'));
    assert.ok(await q.locator('#styloTrace .modifie').isVisible(), 'sans son profil : « modifié » par rapport à Normal');
    await q.context().close();
  });

  await essai('Atelier (A1) : trois zones à 1 000 px, poignées, replis, Préparer | Aperçu, curseurs, légende, retirer un stylo, profil supprimé, scène, projet', async () => {
    const p = await ouvrir({ imprimante_etat: STYLO_FW, stylo_enregistrer: null, stylo_projet_enregistrer: null, dialogue_enregistrer: '/Users/moi/atelier.pfstylo' });
    await importerSvg(p);
    // trois zones, et la barre du haut sur une seule ligne, dans la fenêtre d'origine (1 000 × 720)
    for (const s of ['#styloScene', '#styloPlan', '#styloPanneau']) assert.ok((await p.locator(s).boundingBox()).width >= 220, s);
    assert.ok((await p.locator('.atelier-haut').boundingBox()).height < 52, 'barre des outils sur une ligne');
    // la poignée de la scène : flèches, bornes (220 px → 45 % de la fenêtre), double-clic
    const pg = p.locator('#styloPoigneeScene');
    assert.deepEqual([await pg.getAttribute('role'), await pg.getAttribute('aria-valuenow')], ['separator', '250']);
    await pg.focus();
    await p.keyboard.press('ArrowRight');
    await p.keyboard.press('ArrowRight');
    assert.equal(await pg.getAttribute('aria-valuenow'), '282');
    assert.equal(Math.round((await p.locator('#styloScene').boundingBox()).width), 282);
    await p.keyboard.press('End');
    assert.equal(await pg.getAttribute('aria-valuenow'), '450');
    await p.keyboard.press('Home');
    assert.equal(await pg.getAttribute('aria-valuenow'), '220');
    await pg.dblclick();
    assert.equal(await pg.getAttribute('aria-valuenow'), '250', 'double-clic : la largeur d’origine');
    // la poignée du panneau, tirée à la souris
    const b = await p.locator('#styloPoigneePanneau').boundingBox();
    await p.mouse.move(b.x + 3, b.y + 200);
    await p.mouse.down();
    await p.mouse.move(b.x - 37, b.y + 200, { steps: 4 });
    await p.mouse.up();
    const large = Number(await p.locator('#styloPoigneePanneau').getAttribute('aria-valuenow'));
    assert.ok(large > 350 && large < 370, `panneau : ${large} px`);
    // la scène repliée ; largeurs et repli gardés au rechargement
    await p.click('#styloReplierScene');
    assert.ok(await p.locator('#styloSceneCorps').isHidden());
    await recharger(p);
    await p.click('#onglet-stylo');
    await p.waitForFunction(() => document.querySelectorAll('#styloBilan li').length === 3);
    assert.ok(await p.locator('#styloSceneCorps').isHidden(), 'repli gardé');
    assert.equal(Number(await p.locator('#styloPoigneePanneau').getAttribute('aria-valuenow')), large);
    await p.click('#styloReplierScene');
    assert.ok(await p.locator('#styloSceneCorps').isVisible());
    // sous 900 px, la scène se replie d'elle-même, et revient quand la fenêtre s'élargit
    await p.setViewportSize({ width: 860, height: 720 });
    await p.waitForFunction(() => document.querySelector('#styloScene').classList.contains('replie'));
    await p.setViewportSize({ width: 1000, height: 720 });
    await p.waitForFunction(() => !document.querySelector('#styloScene').classList.contains('replie'));
    // le projet : son nom, « modifié » ; Enregistrer (la première fois, comme « Enregistrer sous… »)
    assert.equal(await texte(p, '#styloProjetNom'), 'Sans titre');
    assert.ok(await p.locator('#styloProjetModifie').isVisible());
    await menu(p, '#styloMenuProjet', '#styloProjetEnregistrer');
    await attendreAppel(p, 'stylo_projet_enregistrer');
    await p.waitForFunction(() => document.querySelector('#styloProjetModifie').hidden);
    assert.equal(await texte(p, '#styloProjetNom'), 'atelier');
    // le pied : l'estimation ; la bande des plateaux
    assert.match(await texte(p, '#styloEstimation'), /Stylos : 2/);
    assert.match(await texte(p, '#styloPlateaux'), /Plateau 1/);
    // Préparer | Aperçu : Tab sur la feuille bascule, comme dans PrusaSlicer
    await p.focus('#styloFeuille');
    await p.keyboard.press('Tab');
    assert.ok(await p.locator('#styloVueApercu').isVisible() && await p.locator('#styloVuePreparer').isHidden());
    assert.equal(await p.evaluate(() => document.activeElement.id), 'styloApercu');
    await p.waitForTimeout(100);
    // le curseur vertical : les stylos dans l'ordre ; au premier, le rouge n'est pas encore tracé
    assert.equal(await p.getAttribute('#styloCouche', 'max'), '2');
    const tout = await pixelsVus(p);
    await p.locator('#styloCouche').fill('1');
    assert.equal(await texte(p, '#styloCoucheNom'), 'Stylo 1 / 2 · Noir');
    const premier = await pixelsVus(p);
    assert.ok(premier.rouge < tout.rouge / 4 && premier.noir > 100, JSON.stringify([tout, premier]));
    // l'horizontal avance dans ce stylo ; « … sur … »
    await p.locator('#styloCurseur').fill('500');
    assert.match(await texte(p, '#styloTemps'), /^\d+ s sur \d+ s$/);
    // la légende : décocher le stylo 2 le cache
    await p.locator('#styloCouche').fill('2');
    if (!(await p.locator('#styloLegende').evaluate((d) => d.open))) await p.click('#styloLegende summary');
    await p.getByLabel('Montrer le stylo 2 : Rouge').uncheck();
    assert.ok((await pixelsVus(p)).rouge < tout.rouge / 4, 'stylo 2 caché');
    await p.getByLabel('Montrer le stylo 2 : Rouge').check();
    await p.focus('#styloApercu');
    await p.keyboard.press('Tab');
    assert.ok(await p.locator('#styloVuePreparer').isVisible());
    // retirer un stylo, puis « Annuler » dans le message
    await p.locator('#styloListe .stylo').nth(1).getByText('Retirer', { exact: true }).click();
    assert.equal(await p.locator('#styloListe .stylo').count(), 1);
    assert.match(await texte(p, '#msgReglages'), /^Stylo « Rouge » retiré\./);
    await p.locator('#msgReglages').getByText('Annuler').click();
    assert.equal(await p.locator('#styloListe .stylo').count(), 2);
    // un profil de stylo à soi (enregistré dans les pages) : sa poubelle à côté du type ; supprimé, puis « Annuler »
    await p.click('#styloToutRegler');
    await p.locator('#styloPagesListe button', { hasText: 'Pointe et pression' }).click();
    await p.locator('#styloPage .tete-famille .actions').getByText('Enregistrer sous…').click();
    await p.fill('.nom-profil input', 'Mon feutre');
    await p.press('.nom-profil input', 'Enter');
    await p.click('#styloPagesFermer');
    await p.getByLabel('Supprimer ce profil : Mon feutre').click();
    assert.equal(await p.locator('#styloListe .stylo').nth(0).locator('option', { hasText: 'Mon feutre' }).count(), 0);
    assert.match(await texte(p, '#msgReglages'), /Profil « Mon feutre » supprimé/);
    await p.locator('#msgReglages').getByText('Annuler').click();
    assert.equal(await p.locator('#styloListe .stylo').nth(0).locator('select option:checked').textContent(), 'Mon feutre');
    // la scène : un texte par-dessus le dessin, verrouillé : un clic au centre de la feuille choisit le dessin dessous
    await menu(p, '#styloMenuAjouter', '#styloAjoutTexte');
    await p.fill('#styloTexte', 'Joyeux anniversaire');
    await p.mouse.move(500, 300);
    // à la largeur d'origine, une douzaine de lettres du nom au moins se lisent ; le nom entier en info-bulle
    const lettres = await p.evaluate(() => {
      const b = document.querySelector('#styloObjets .objet-nom'), c = document.createElement('canvas').getContext('2d');
      c.font = getComputedStyle(b).font;
      const place = b.clientWidth - parseFloat(getComputedStyle(b).paddingLeft) - parseFloat(getComputedStyle(b).paddingRight) - c.measureText('…').width;
      let n = 0;
      while (n < b.textContent.length && c.measureText(b.textContent.slice(0, n + 1)).width <= place) n++;
      return n;
    });
    assert.ok(lettres >= 12, `${lettres} lettres du nom`);
    assert.match(await p.locator('#styloObjets .objet-nom').first().getAttribute('title'), /Joyeux anniversaire$/);
    const dessus = p.locator('#styloObjets li').nth(0);
    await dessus.getByLabel('Verrouiller : ni déplacé, ni choisi sur la feuille').click();
    await p.click('#styloFini');
    const f = await p.locator('#styloFeuille').boundingBox();
    await p.mouse.click(f.x + f.width / 2, f.y + f.height / 2);
    assert.equal(await texte(p, '#styloObjetTitre'), 'deux.svg');
    // renommer par le menu ⋯ de la scène
    await dessus.hover(); // ⋯ vient au survol de la ligne
    await dessus.getByLabel(/^Plus d’actions sur/).click();
    await p.locator('#styloObjets li').nth(0).getByRole('menuitem', { name: 'Renommer…' }).click();
    await p.fill('#styloObjetTitre input', 'Signature');
    await p.press('#styloObjetTitre input', 'Enter');
    assert.equal(await p.locator('#styloObjets li').nth(0).locator('.objet-nom').textContent(), 'Signature');
    // glisser le dessous sur le dessus : l'ordre change ; « Monter » par le menu le remet
    await p.evaluate(() => {
      const [a, b] = document.querySelectorAll('#styloObjets li'), d = new DataTransfer(), ev = (n, e) => e.dispatchEvent(new DragEvent(n, { dataTransfer: d, bubbles: true, cancelable: true }));
      ev('dragstart', b); ev('dragover', a); ev('drop', a); ev('dragend', b);
    });
    assert.deepEqual(await p.$$eval('#styloObjets .objet-nom', (e) => e.map((x) => x.textContent)), ['deux.svg', 'Signature']);
    await p.locator('#styloObjets li').nth(1).hover();
    await p.locator('#styloObjets li').nth(1).getByLabel(/^Plus d’actions sur/).click();
    await p.locator('#styloObjets li').nth(1).getByRole('menuitem', { name: 'Monter' }).click();
    assert.deepEqual(await p.$$eval('#styloObjets .objet-nom', (e) => e.map((x) => x.textContent)), ['Signature', 'deux.svg']);
    // cacher
    await p.locator('#styloObjets li').nth(1).getByLabel('Cacher').click();
    assert.ok(await p.locator('#styloObjets li.cache').count() === 1);
    // Centrer : au centre de la zone ; puis Nouveau, que « Annuler » défait
    await p.locator('#styloObjets .objet-nom', { hasText: 'Signature' }).click();
    await p.fill('#styloX', '30');
    await p.click('#styloCentrer');
    const z = await p.evaluate(() => StyloGeo.ZONE);
    assert.equal(Number(await p.inputValue('#styloX')), Math.round((z.x0 + z.x1) / 2 * 10) / 10);
    await menu(p, '#styloMenuProjet', '#styloProjetNouveau');
    await p.locator('#styloQuestion').getByRole('button', { name: 'Ne pas enregistrer' }).click(); // modifié depuis l'enregistrement
    assert.equal(await p.locator('#styloObjets li').count(), 0);
    assert.equal(await texte(p, '#styloProjetNom'), 'Sans titre');
    await p.locator('#msgDessin').getByText('Annuler').click();
    assert.equal(await p.locator('#styloObjets li').count(), 2);
    assert.equal(await texte(p, '#styloProjetNom'), 'atelier');
    await p.context().close();
  });

  await essai('Atelier (A2) : plateaux (ajouter, déplacer, copier, renommer, dupliquer, supprimer), projet v2, tout envoyer, exporter, fermeture, reprise, Ouvrir avec', async () => {
    const p = await ouvrir({ imprimante_etat: STYLO_FW, stylo_envoyer: { nom: 'x', lance: true }, stylo_enregistrer: null,
      stylo_projet_enregistrer: '/Users/moi/cartes.pfstylo', dialogue_enregistrer: '/Users/moi/cartes.pfstylo', dialogue_fichier: '/Users/moi/Export' });
    await importerSvg(p);
    const plateauxVus = () => p.$$eval('#styloPlateauxListe .plateau-carte b', (e) => e.map((x) => x.textContent));
    const noeuds = () => p.$$eval('#styloArbre .plateau-noeud .objet-nom', (e) => e.map((x) => x.textContent));
    const noms = () => p.$$eval('#styloObjets .objet-nom', (e) => e.map((x) => x.textContent));
    // « + » : un plateau vide, avec les stylos et le tracé du plateau choisi ; il devient le plateau choisi
    await p.click('#styloPlateauPlus');
    assert.deepEqual(await plateauxVus(), ['Plateau 1', 'Plateau 2']);
    assert.deepEqual(await noeuds(), ['Plateau 1', 'Plateau 2']);
    assert.equal(await p.locator('#styloPlateauxListe .plateau-carte[aria-current="true"] b').textContent(), 'Plateau 2');
    assert.ok(await p.locator('#styloVide').isVisible());
    assert.deepEqual(await p.$$eval('#styloListe input[type=text]', (e) => e.map((x) => x.value)), ['Noir', 'Rouge']);
    await menu(p, '#styloMenuAjouter', '#styloAjoutTexte');
    await p.fill('#styloTexte', 'Merci');
    // retour au plateau 1 par sa carte ; un texte, déplacé vers le plateau 2 par ⋯, puis « Annuler »
    await p.click('#styloPlateauxListe .plateau-carte >> nth=0');
    assert.deepEqual(await noms(), ['deux.svg']);
    await menu(p, '#styloMenuAjouter', '#styloAjoutTexte');
    await p.fill('#styloTexte', 'Bonjour');
    await p.click('#styloFini');
    const ligne = p.locator('#styloObjets li').nth(0);
    await ligne.hover();
    await ligne.getByLabel(/^Plus d’actions sur/).click();
    await ligne.getByRole('menuitem', { name: 'Déplacer vers « Plateau 2 »' }).click();
    assert.deepEqual(await noms(), ['deux.svg']);
    assert.match(await texte(p, '#msgDessin'), /^« Bonjour » est sur « Plateau 2 »\./);
    assert.equal(await p.locator('#styloArbre [data-plateau] .muet').nth(1).textContent(), '2');
    await p.locator('#msgDessin').getByText('Annuler').click();
    assert.deepEqual(await noms(), ['Bonjour', 'deux.svg']);
    // glissé sur le nœud du plateau 2 dans la scène : il y va
    await p.evaluate(() => {
      const li = document.querySelector('#styloObjets li'), cible = document.querySelectorAll('#styloArbre .plateau-noeud')[1], d = new DataTransfer();
      const ev = (n, e) => e.dispatchEvent(new DragEvent(n, { dataTransfer: d, bubbles: true, cancelable: true }));
      ev('dragstart', li); ev('dragover', cible); ev('drop', cible); ev('dragend', li);
    });
    assert.deepEqual(await noms(), ['deux.svg']);
    // copier le dessin (Cmd + C), le coller sur le plateau 2 (Cmd + V) : ses couleurs retrouvent les stylos du plateau
    await p.locator('#styloObjets .objet-nom').first().click();
    await p.focus('#styloFeuille');
    await p.keyboard.press('Meta+c');
    await p.click('#styloPlateauxListe .plateau-carte >> nth=1');
    await p.focus('#styloFeuille');
    await p.keyboard.press('Meta+v');
    assert.deepEqual(await noms(), ['deux.svg', 'Bonjour', 'Merci']);
    assert.equal(await p.locator('#styloListe .stylo').count(), 2);
    await p.waitForFunction(() => document.querySelectorAll('#styloBilan li').length === 3);
    // renommer le plateau 2 par son ⋯ ; dupliquer, puis supprimer la copie (confirmée : elle n'est pas vide)
    const noeud2 = p.locator('#styloArbre .plateau-noeud').nth(1);
    await noeud2.getByLabel('Plus d’actions sur Plateau 2').click();
    await noeud2.getByRole('menuitem', { name: 'Renommer…' }).click();
    await p.fill('#styloArbre .plateau-noeud input', 'Verso');
    await p.press('#styloArbre .plateau-noeud input', 'Enter');
    assert.deepEqual(await plateauxVus(), ['Plateau 1', '2. Verso']);
    await p.locator('#styloArbre .plateau-noeud .objet-nom', { hasText: 'Verso' }).click(); // le plateau lui-même : son panneau
    assert.equal(await texte(p, '#styloPanneauTitre'), 'Verso');
    await p.locator('#styloArbre .plateau-noeud').nth(1).getByLabel('Plus d’actions sur Verso').click();
    await p.locator('#styloArbre .plateau-noeud').nth(1).getByRole('menuitem', { name: 'Dupliquer' }).click();
    assert.deepEqual(await plateauxVus(), ['Plateau 1', '2. Verso', '3. Verso (copie)']);
    assert.deepEqual(await noms(), ['deux.svg', 'Bonjour', 'Merci']);
    // la bande à 1 000 px : la carte choisie (la 3e) ramenée en vue, entière ; le « + » toujours visible ; les cartes
    // coupées par un bord s'effacent en fondu
    const bande = () => p.evaluate(() => {
      const l = document.querySelector('#styloPlateauxListe').getBoundingClientRect(), b = document.querySelector('#styloPlateaux').getBoundingClientRect();
      const c = document.querySelector('#styloPlateauxListe [aria-current="true"]').getBoundingClientRect(), plus = document.querySelector('#styloPlateauPlus').getBoundingClientRect();
      const liste = document.querySelector('#styloPlateauxListe');
      return { choisieEntiere: c.left >= l.left - 0.5 && c.right <= l.right + 0.5, plusVisible: plus.left >= b.left && plus.right <= b.right,
        deborde: liste.scrollWidth > liste.clientWidth, fondus: [...liste.classList].filter((k) => k.startsWith('fondu')) };
    });
    await p.waitForTimeout(100);
    let vu = await bande();
    assert.ok(vu.deborde, 'trois cartes ne tiennent pas à 1 000 px');
    assert.deepEqual([vu.choisieEntiere, vu.plusVisible, vu.fondus], [true, true, ['fondu-g']], JSON.stringify(vu));
    await p.click('#styloPlateauxListe .plateau-carte >> nth=0');
    await p.waitForTimeout(100);
    vu = await bande();
    assert.deepEqual([vu.choisieEntiere, vu.plusVisible, vu.fondus], [true, true, ['fondu-d']], JSON.stringify(vu));
    await p.click('#styloPlateauxListe .plateau-carte >> nth=2');
    await capture(p, 'atelier-plateaux-clair-fr');
    const noeud3 = p.locator('#styloArbre .plateau-noeud').nth(2);
    await noeud3.getByLabel(/^Plus d’actions sur/).click();
    await noeud3.getByRole('menuitem', { name: 'Supprimer' }).click();
    await p.waitForFunction(() => document.querySelectorAll('#styloPlateauxListe .plateau-carte').length === 2);
    assert.match((await appels(p, 'dialog.ask')).at(-1), /^Supprimer « Verso \(copie\) » et ses 3 objets \?$/);
    // enregistré (Cmd + S, la première fois comme « Enregistrer sous… ») : version 2, les deux plateaux
    await p.focus('#styloFeuille');
    await p.keyboard.press('Meta+s');
    await attendreAppel(p, 'stylo_projet_enregistrer');
    const fichier = JSON.parse((await appels(p, 'stylo_projet_enregistrer'))[0].texte);
    assert.deepEqual([fichier.version, fichier.nom, fichier.plateaux.map((q) => [q.nom, q.objets.length])], [2, 'cartes', [['', 1], ['Verso', 3]]]);
    assert.equal(Object.keys(fichier.contenus).length, 1, 'le SVG une fois, pour ses deux objets');
    await p.waitForFunction(() => document.querySelector('#styloProjetModifie').hidden);
    // Envoyer ▾ › tous les plateaux : la fenêtre les montre ; le plateau 2 part d'abord, le 1 ensuite, lancé
    await menu(p, '#styloEnvoyer', '#styloEnvoyerTous');
    await p.waitForSelector('#styloEnvoi[open]');
    assert.equal(await texte(p, '#styloEnvoiTitre'), 'Envoyer 2 plateaux');
    assert.deepEqual(await p.$$eval('#styloEnvoi .envoi-plateau b', (e) => e.map((x) => x.textContent)), ['Plateau 1', '2. Verso']);
    assert.match(await texte(p, '#styloEnvoiCorps'), /stylo-cartes_-_plateau_1_sur_2\.gcode[\s\S]*stylo-cartes_-_plateau_2_sur_2\.gcode[\s\S]*Durée totale/);
    assert.ok(await p.isChecked('#styloEnvoiLancer'));
    await capture(p, 'atelier-envoi-tous-clair-fr');
    await p.click('#styloEnvoiConfirmer');
    await attendreAppel(p, 'stylo_envoyer', 2);
    assert.deepEqual((await appels(p, 'stylo_envoyer')).map((a) => [a.nom, a.imprimer]), [['cartes - plateau 2 sur 2', false], ['cartes - plateau 1 sur 2', true]]);
    await p.waitForFunction(() => document.querySelector('#msgStylo').className.includes('ok'));
    assert.match(await texte(p, '#msgStylo'), /^2 plateaux sont sur l’imprimante\. /);
    // « Tracer le plateau suivant » : le plateau 2, renvoyé et lancé ; c'était le dernier
    await p.click('#styloSuivant');
    await attendreAppel(p, 'stylo_envoyer', 3);
    assert.deepEqual((await appels(p, 'stylo_envoyer')).at(-1).nom, 'cartes - plateau 2 sur 2');
    assert.equal(await p.locator('#styloPlateauxListe .plateau-carte[aria-current="true"] b').textContent(), '2. Verso');
    await p.waitForFunction(() => document.querySelector('#styloSuivant').hidden);
    // Exporter tous les plateaux : un fichier par plateau, dans le dossier choisi
    await menu(p, '#styloMenuProjet', '#styloMenuExporterTous');
    await attendreAppel(p, 'stylo_enregistrer', 2);
    assert.deepEqual((await appels(p, 'stylo_enregistrer')).map((a) => a.chemin), ['/Users/moi/Export/cartes — plateau 1 sur 2.gcode', '/Users/moi/Export/cartes — plateau 2 sur 2.gcode']);
    assert.equal((await appels(p, 'dialog.open')).at(-1).directory, true);
    // Récents : le projet enregistré ; disparu, il est grisé
    await changer(p, { stylo_fichiers_existent: [false] });
    await p.click('#styloMenuProjet');
    await attendreAppel(p, 'stylo_fichiers_existent');
    await p.waitForFunction(() => document.querySelector('#styloRecents button')?.disabled);
    assert.match(await texte(p, '#styloRecents'), /Récents\s+cartes\s+\/Users\/moi/);
    await p.keyboard.press('Escape');
    // la fenêtre se ferme avec des changements : la question ; « Annuler » garde tout, « Ne pas enregistrer » ferme
    await p.locator('#styloObjets .objet-nom').first().click();
    await p.fill('#styloX', '40');
    assert.equal((await appels(p, 'stylo_modifie')).at(-1).modifie, true, 'la fermeture est retenue côté Rust');
    const fermeture = () => p.evaluate(() => window.__ecoutes['stylo:fermeture']());
    fermeture();
    await p.waitForSelector('#styloQuestion[open]');
    assert.deepEqual(await p.$$eval('#styloQuestionBoutons button', (e) => e.map((x) => x.textContent)), ['Enregistrer', 'Ne pas enregistrer', 'Annuler']);
    assert.deepEqual((await appels(p, 'stylo_fermeture_question'))[0], { ouverte: true }, 'la page répond tout de suite : Rust n’attend plus');
    await p.locator('#styloQuestion').getByRole('button', { name: 'Annuler' }).click();
    assert.equal((await appels(p, 'stylo_fermer')).length, 0);
    await attendreAppel(p, 'stylo_fermeture_question', 2);
    assert.deepEqual((await appels(p, 'stylo_fermeture_question'))[1], { ouverte: false }, '« Annuler » : la prochaine demande repose la question');
    fermeture();
    await p.locator('#styloQuestion').getByRole('button', { name: 'Ne pas enregistrer' }).click();
    await attendreAppel(p, 'stylo_fermer');
    assert.equal((await appels(p, 'stylo_sauvegarde_effacer')).length, 1, 'rien à reprendre');
    await p.context().close();

    // après un plantage : « Reprendre le projet non enregistré ? » ; repris, puis refusé
    const sauvegarde = { texte: JSON.stringify({ ...fichier, nom: 'cartes' }), etat: { nom: 'cartes', chemin: '/Users/moi/cartes.pfstylo', modifie: true, propre: false } };
    const r = await ouvrir({ imprimante_etat: STYLO_FW, stylo_sauvegarde_lire: sauvegarde });
    await r.waitForSelector('#styloQuestion[open]');
    assert.equal(await texte(r, '#styloQuestionTitre'), 'Reprendre le projet non enregistré ?');
    await capture(r, 'atelier-reprendre-clair-fr');
    await r.locator('#styloQuestion').getByRole('button', { name: 'Reprendre', exact: true }).click();
    await r.click('#onglet-stylo');
    await r.waitForFunction(() => document.querySelectorAll('#styloPlateauxListe .plateau-carte').length === 2);
    assert.equal(await texte(r, '#styloProjetNom'), 'cartes');
    assert.ok(await r.locator('#styloProjetModifie').isVisible());
    await r.context().close();
    const n = await ouvrir({ imprimante_etat: STYLO_FW, stylo_sauvegarde_lire: sauvegarde });
    await n.locator('#styloQuestion').getByRole('button', { name: 'Ne pas reprendre' }).click();
    await attendreAppel(n, 'stylo_sauvegarde_effacer');
    await n.click('#onglet-stylo');
    assert.equal(await n.locator('#styloPlateauxListe .plateau-carte').count(), 1);
    await n.context().close();

    // « Ouvrir avec PrintForge » : le projet confié au lancement s'ouvre, dans l'onglet Stylo ; un .pfstylo glissé aussi
    const o = await ouvrir({ imprimante_etat: STYLO_FW, stylo_a_ouvrir: ['/Users/moi/cartes.pfstylo'], stylo_projet_lire: sauvegarde.texte });
    await o.waitForFunction(() => document.querySelector('#msgDessin').textContent === '« cartes.pfstylo » est ouvert.');
    assert.ok(await o.locator('#stylo').isVisible());
    assert.deepEqual(await o.$$eval('#styloPlateauxListe .plateau-carte b', (e) => e.map((x) => x.textContent)), ['Plateau 1', '2. Verso']);
    await o.click('#onglet-firmware');
    await o.evaluate((t) => {
      const d = new DataTransfer();
      d.items.add(new File([t], 'glisse.pfstylo', { type: '' }));
      document.querySelector('main').dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true }));
    }, sauvegarde.texte);
    await o.waitForFunction(() => document.querySelector('#msgDessin').textContent === '« glisse.pfstylo » est ouvert.');
    assert.ok(await o.locator('#stylo').isVisible());
    assert.equal(await texte(o, '#styloProjetNom'), 'glisse');
    await o.context().close();

    // le projet de la 0.1.16, gardé dans la page : repris dans la sauvegarde, puis effacé de la page
    const v1 = { format: 'pfstylo', version: 1, orientation: 'paysage', stylos: [{ id: 1, nom: 'Noir', couleur: '000000', profil: 'feutre_fin' }], attribution: {},
      objets: [{ id: 2, type: 'texte', texte: 'Ancien', hauteur: 10, interligne: 1.6, alignement: 'centre', x: 70, y: 100, echelle: 1, angle: 0, stylo: 1 }], contenus: {}, suivant: 2,
      projet: { nom: 'vieux', chemin: null, modifie: true } };
    const a = await ouvrir({ imprimante_etat: STYLO_FW });
    await a.evaluate((x) => localStorage.setItem('pf-stylo-projet', JSON.stringify(x)), v1);
    await a.reload();
    await a.click('#onglet-stylo');
    await a.waitForFunction(() => document.querySelector('#styloObjets .objet-nom')?.textContent === 'Ancien');
    assert.ok(await a.isChecked('input[name=styloSens][value=paysage]'));
    assert.equal(await texte(a, '#styloProjetNom'), 'vieux');
    await attendreAppel(a, 'stylo_sauvegarde_ecrire');
    assert.equal(await a.evaluate(() => localStorage.getItem('pf-stylo-projet')), null);
    await a.context().close();
  });

  await essai('Atelier (A4, chantier B) : modes en grille, Plusieurs couleurs (stylo le plus proche, changé, ignoré), CMJN, vignettes cadrées', async () => {
    const p = await ouvrir({ imprimante_etat: STYLO_FW, stylo_enregistrer: null, dialogue_enregistrer: '/Users/moi/couleurs.gcode' });
    await p.click('#onglet-stylo');
    // deux stylos du plateau : noir et bleu ; une image à deux couleurs franches, rouge et bleue, sur du blanc
    await p.click('#styloAjouter');
    assert.deepEqual(await p.$$eval('#styloListe input[type=text]', (e) => e.map((x) => x.value)), ['Noir', 'Blanc']);
    await p.locator('#styloListe .stylo').nth(1).locator('input[type=color]').evaluate((e) => { e.value = '#1e88e5'; e.dispatchEvent(new Event('input', { bubbles: true })); });
    const png = Buffer.from(await p.evaluate(() => {
      const c = Object.assign(document.createElement('canvas'), { width: 400, height: 300 }), x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, 400, 300);
      x.fillStyle = '#e53935'; x.fillRect(40, 60, 140, 180);
      x.fillStyle = '#1e88e5'; x.beginPath(); x.arc(280, 150, 80, 0, 2 * Math.PI); x.fill();
      return c.toDataURL('image/png').split(',')[1];
    }), 'base64');
    await p.setInputFiles('#styloFichier', { name: 'deux-couleurs.png', mimeType: 'image/png', buffer: png });
    await p.waitForFunction(() => document.querySelectorAll('#styloModes .mode').length === 13, null, { timeout: 10000 });
    await capture(p, 'atelier-modes-clair-fr');
    // Plusieurs couleurs : les couleurs trouvées, du plus clair au plus foncé, chacune au stylo le plus proche (le bleu au
    // stylo bleu, le rouge au noir)
    await p.click('[data-mode="couleurs"]');
    await p.waitForFunction(() => document.querySelectorAll('#styloCouches li').length === 2, null, { timeout: 15000 });
    const couches = () => p.$$eval('#styloCouches li', (e) => e.map((li) => [li.querySelector('.couche-tete b').textContent, li.querySelector('select').selectedOptions[0].textContent]));
    assert.deepEqual(await couches(), [['Couleur 1', '2. Blanc'], ['Couleur 2', '1. Noir']]);
    assert.ok(await p.locator('#styloReglagesMode').getByRole('combobox', { name: /^Nombre de couleurs/ }).isVisible());
    await capture(p, 'atelier-couleurs-clair-fr');
    let g = await gcodeEnregistre(p);
    assert.equal(g.match(/^M2021 /gm).length, 2, 'deux stylos tracent');
    // le bleu changé de stylo : tout au noir, un seul stylo ; puis le rouge ignoré, le bleu rendu à son stylo : seul lui reste
    await p.locator('#styloCouches li').nth(0).locator('select').first().selectOption({ label: '1. Noir' });
    g = await gcodeEnregistre(p);
    assert.equal(g.match(/^M2021 /gm).length, 1);
    await p.locator('#styloCouches li').nth(1).getByRole('checkbox').check();
    await p.locator('#styloCouches li').nth(0).locator('select').first().selectOption({ label: '2. Blanc' });
    g = await gcodeEnregistre(p);
    assert.match(g, /^M2021 S1 P1 N"Blanc" C"1E88E5"/m, 'seul le bleu, la couleur 2 ignorée');
    // les pastilles de la scène : les stylos de l'image
    await p.waitForFunction(() => document.querySelectorAll('#styloObjets .objet-pastilles .pastille').length === 1);
    // CMJN : quatre couches
    await p.click('[data-mode="cmjn"]');
    await p.waitForFunction(() => document.querySelectorAll('#styloCouches li').length === 4, null, { timeout: 15000 });
    // plusieurs couleurs sans stylo proche : tous leurs stylos d'un coup, chacun choisi pour sa couleur
    await p.getByRole('button', { name: 'Créer les stylos de ces couleurs' }).click();
    await p.click('#styloFini');
    assert.ok(await p.locator('#styloListe .stylo').count() >= 4, 'des stylos cyan, magenta, jaune');
    await p.locator('#styloObjets .objet-nom').first().click();
    await p.waitForFunction(() => new Set([...document.querySelectorAll('#styloCouches li select:first-of-type')].map((s) => s.value)).size >= 3);
    // la vignette de la bande : cadrée sur le dessin (StyloVignette) : de la couleur, pas seulement du blanc
    await p.click('#styloFini');
    await p.waitForTimeout(300);
    assert.ok(await p.evaluate(() => {
      const c = document.querySelector('#styloPlateauxListe canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let encre = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0 && (d[i] < 200 || d[i + 2] < 200)) encre++;
      return encre > 20;
    }), 'vignette dessinée');
    await p.context().close();
  });

  await essai('Atelier (A4, chantiers D et E) : police ▾ (au trait, de l’ordinateur), palettes Formes et Icônes, remplissage, modèle 3D à sa taille réelle', async () => {
    const p = await ouvrir({ imprimante_etat: STYLO_FW, stylo_enregistrer: null, dialogue_enregistrer: '/Users/moi/d.gcode', stylo_projet_enregistrer: null });
    await p.click('#onglet-stylo');
    await menu(p, '#styloMenuAjouter', '#styloAjoutTexte');
    await p.fill('#styloTexte', 'Joyeux');
    const baton = await gcodeEnregistre(p);
    // la police : les 6 au trait, chacune écrite dans sa police ; puis celles de l'ordinateur
    assert.equal(await texte(p, '#styloPoliceNom'), 'Bâton');
    await p.click('#styloPolice');
    assert.equal(await p.locator('#styloMenuPolice svg.police').count(), 6);
    assert.ok(await p.locator('#styloMenuPolice [role=menuitem]').count() > 6, 'des polices de l’ordinateur aussi');
    await capture(p, 'atelier-police-clair-fr');
    await p.locator('#styloMenuPolice').getByRole('menuitem', { name: /^Attachée/ }).click();
    assert.equal(await texte(p, '#styloPoliceNom'), 'Attachée');
    assert.notEqual(await gcodeEnregistre(p), baton, 'une autre police, d’autres traits');
    // une police de l'ordinateur : écrite en image, tracée par un mode ; son épaisseur et ses lettres penchées
    await p.click('#styloPolice');
    await p.locator('#styloMenuPolice [role=menuitem]').nth(6).click();
    await p.waitForFunction(() => document.querySelectorAll('#styloBilan li').length >= 2, null, { timeout: 15000 });
    assert.ok(await p.locator('#styloReglagesObjet').getByRole('checkbox', { name: 'Lettres penchées' }).isVisible());
    const ordi = await gcodeEnregistre(p);
    assert.ok(ordi.match(/^G1 X/gm).length > 20);
    // la durée de toute la séance (chantier G), le calage supposé dit dans l'info-bulle
    assert.match(await texte(p, '#styloEstimation'), /^≈ .+ : tracé .+calage/m);
    assert.match(await p.getAttribute('#styloEstimation li.seance', 'title'), /^Calage supposé : par le capteur/);
    // la palette des formes : un cœur, au centre, choisi ; ses réglages ; rempli de hachures, plus de traits
    await menu(p, '#styloMenuAjouter', '#styloAjoutForme');
    await p.waitForSelector('#styloPalette[open]');
    assert.equal(await texte(p, '#styloPaletteTitre'), 'Ajouter une forme');
    await capture(p, 'atelier-palette-formes-clair-fr');
    await p.locator('#styloPalette .palette-item', { hasText: 'Cœur' }).click();
    assert.equal(await texte(p, '#styloObjetTitre'), 'Cœur');
    const z = await p.evaluate(() => StyloGeo.ZONE);
    assert.equal(Number(await p.inputValue('#styloX')), Math.round((z.x0 + z.x1) / 2 * 10) / 10);
    assert.equal(Number(await p.inputValue('#styloL')), 60, 'à sa taille (60 mm)');
    const vide = (await gcodeEnregistre(p)).match(/^G1 X/gm).length;
    await p.locator('#styloReglagesObjet').getByRole('combobox', { name: /^Remplissage/ }).selectOption('hachures');
    assert.ok((await gcodeEnregistre(p)).match(/^G1 X/gm).length > vide + 20, 'rempli');
    // la palette des icônes : chercher « gateau » (sans accent), la poser
    await menu(p, '#styloMenuAjouter', '#styloAjoutIcone');
    await p.fill('#styloPaletteChercher', 'gateau');
    assert.ok(await p.locator('#styloPalette .palette-item').count() >= 1);
    await capture(p, 'atelier-palette-icones-clair-fr');
    await p.locator('#styloPalette .palette-item').first().click();
    assert.equal(await p.locator('#styloObjets li').count(), 3);
    // un modèle 3D (STL : une boîte de 30 × 20 × 10 mm) : posé à sa taille réelle, avec la grille des modes
    const boite = (x, y, z) => {
      const p0 = [[0, 0, 0], [x, 0, 0], [x, y, 0], [0, y, 0], [0, 0, z], [x, 0, z], [x, y, z], [0, y, z]];
      const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
      return 'solid boite\n' + f.map((t) => ` facet normal 0 0 0\n  outer loop\n${t.map((i) => `   vertex ${p0[i].join(' ')}`).join('\n')}\n  endloop\n endfacet`).join('\n') + '\nendsolid boite\n';
    };
    await p.setInputFiles('#styloFichier3d', { name: 'boite.stl', mimeType: 'model/stl', buffer: Buffer.from(boite(30, 20, 10)) });
    await p.waitForFunction(() => document.querySelector('#styloObjetTitre')?.textContent === 'boite.stl', null, { timeout: 15000 });
    await p.waitForFunction(() => Math.abs(Number(document.querySelector('#styloL').value) - 30) < 1, null, { timeout: 15000 });
    assert.ok(Math.abs(Number(await p.inputValue('#styloH')) - 20) < 1, 'vue de dessus : 30 × 20 mm, la taille réelle');
    assert.ok(await p.locator('#styloModes .mode').count() === 11, 'les modes, sans Plusieurs couleurs ni CMJN');
    assert.ok(await p.locator('#styloReglagesObjet').getByRole('combobox', { name: /^Vue/ }).isVisible());
    // le projet garde les nouveaux objets et le fichier du modèle ; relu, le même tracé
    await changer(p, { dialogue_enregistrer: '/Users/moi/d.pfstylo' });
    await menu(p, '#styloMenuProjet', '#styloProjetEnregistrerSous');
    await attendreAppel(p, 'stylo_projet_enregistrer');
    const projet = (await appels(p, 'stylo_projet_enregistrer')).at(-1).texte, lu = JSON.parse(projet);
    assert.deepEqual(lu.plateaux[0].objets.map((o) => o.type), ['texte', 'forme', 'icone', '3d']);
    assert.ok(Object.values(lu.contenus).some((c) => c.type === '3d' && c.donnees.startsWith('data:')));
    await changer(p, { dialogue_enregistrer: '/Users/moi/d.gcode' });
    const avant = await gcodeEnregistre(p);
    await p.context().close();
    const q = await ouvrir({ imprimante_etat: STYLO_FW, stylo_enregistrer: null, dialogue_enregistrer: '/Users/moi/d.gcode', dialogue_fichier: '/Users/moi/d.pfstylo', stylo_projet_lire: projet });
    await q.click('#onglet-stylo');
    await menu(q, '#styloMenuProjet', '#styloProjetOuvrir');
    await q.waitForFunction(() => document.querySelectorAll('#styloObjets li').length === 4);
    await q.waitForTimeout(1500);
    assert.equal(await gcodeEnregistre(q), avant);
    await q.context().close();
  });

  await essai('Atelier (A5) : outils — Remplissage intelligent (survol, clic, zone ouverte), pinceau, gomme, crayon, Échap ; miroir ; plusieurs objets alignés, groupés ; projet relu', async () => {
    const p = await ouvrir({ imprimante_etat: STYLO_FW, stylo_enregistrer: null, dialogue_enregistrer: '/Users/moi/o.gcode', stylo_projet_enregistrer: null });
    await p.click('#onglet-stylo');
    // un cœur de 60 mm, au centre de la zone
    await menu(p, '#styloMenuAjouter', '#styloAjoutForme');
    await p.locator('#styloPalette .palette-item', { hasText: 'Cœur' }).click();
    const [cx, cy] = [Number(await p.inputValue('#styloX')), Number(await p.inputValue('#styloY'))];
    // du cadre (mm, y vers le haut) à l'écran : la feuille posée comme StyloEditeur.ajuster, à droite de la barre des outils
    const ecran = async ([a, b]) => p.evaluate(([a, b]) => {
      const r = document.querySelector('#styloFeuille').getBoundingClientRect(), c = StyloGeo.cadre('portrait', StyloGeo.MARGES), g = 86, m = 24;
      const k = Math.min((r.width - g - 2 * m) / c.l, (r.height - 2 * m) / c.h), ox = g + (r.width - g - c.l * k) / 2, oy = (r.height + c.h * k) / 2;
      return [r.left + ox + a * k, r.top + oy - b * k];
    }, [a, b]);
    const outil = (id) => p.click(`#styloOutils [data-outil="${id}"]`);
    const lignes = async () => (await gcodeEnregistre(p)).match(/^G1 X/gm).length;
    const nObjets = () => p.locator('#styloObjets li').count();
    const avant = await lignes();
    // Remplissage intelligent : ses réglages au panneau ; le survol montre la zone, le clic la remplit ; une annulation
    await outil('remplir');
    assert.equal(await texte(p, '#styloOutilNom'), 'Remplissage intelligent');
    assert.equal(await p.getAttribute('#styloOutils [data-outil="remplir"]', 'aria-pressed'), 'true');
    assert.match(await p.$eval('#styloFeuille', (c) => getComputedStyle(c).cursor), /^url\("data:image\/svg/, 'le curseur montre l’outil');
    const centre = await ecran([cx, cy]);
    await p.mouse.move(centre[0], centre[1]);
    await p.waitForFunction(() => document.querySelector('#styloFeuille').dataset.survol === 'zone', null, { timeout: 10000 });
    assert.equal(await texte(p, '#styloAvisOutil'), 'Cliquez pour remplir cette zone.');
    await capture(p, 'atelier-remplir-survol-clair-fr');
    await p.mouse.down();
    await p.mouse.up();
    await p.waitForFunction(() => document.querySelectorAll('#styloObjets li').length === 2, null, { timeout: 10000 });
    assert.equal(await p.locator('#styloObjets .objet-nom').first().textContent(), 'Remplissage');
    assert.ok(await lignes() > avant + 20, 'le cœur est rempli');
    await p.focus('#styloFeuille');
    await p.keyboard.press('Meta+z');
    assert.equal(await nObjets(), 1, 'un geste, une annulation');
    await p.keyboard.press('Meta+Shift+z');
    // hors du cœur : la zone touche le bord, elle est ouverte ; sa fuite est montrée et dite
    const dehors = await ecran([cx, cy + 45]);
    await p.mouse.move(dehors[0], dehors[1]);
    await p.waitForFunction(() => document.querySelector('#styloFeuille').dataset.survol === 'ouverte', null, { timeout: 10000 });
    assert.ok((await texte(p, '#styloAvisOutil')).length > 10);
    await capture(p, 'atelier-remplir-ouverte-clair-fr');
    // le pinceau : un trait peint, rempli au stylo
    await outil('pinceau');
    const [a1, a2] = [await ecran([cx - 40, cy - 40]), await ecran([cx - 10, cy - 45])];
    await p.mouse.move(a1[0], a1[1]); await p.mouse.down(); await p.mouse.move(a2[0], a2[1], { steps: 8 }); await p.mouse.up();
    await p.waitForFunction(() => [...document.querySelectorAll('#styloObjets .objet-nom')].some((e) => e.textContent === 'Peinture'));
    // la gomme, en travers du cœur : elle efface, en gris sur la feuille, jamais tracée
    const avantGomme = await lignes();
    await outil('gomme');
    const [g1, g2] = [await ecran([cx - 35, cy]), await ecran([cx + 35, cy])];
    await p.mouse.move(g1[0], g1[1]); await p.mouse.down(); await p.mouse.move(g2[0], g2[1], { steps: 8 }); await p.mouse.up();
    await p.waitForFunction(() => [...document.querySelectorAll('#styloObjets .objet-nom')].some((e) => e.textContent === 'Gomme'));
    assert.notEqual(await lignes(), avantGomme, 'la gomme coupe les traits dessous');
    // le crayon : une signature, lissée
    await outil('crayon');
    const pts = [[-20, -60], [-12, -52], [-6, -62], [2, -50], [8, -61], [16, -53], [24, -60]];
    const e0 = await ecran([cx + pts[0][0], cy + pts[0][1]]);
    await p.mouse.move(e0[0], e0[1]); await p.mouse.down();
    for (const [dx, dy] of pts.slice(1)) { const e = await ecran([cx + dx, cy + dy]); await p.mouse.move(e[0], e[1], { steps: 4 }); }
    await p.mouse.up();
    await p.waitForFunction(() => [...document.querySelectorAll('#styloObjets .objet-nom')].some((e) => e.textContent === 'Main levée'));
    await capture(p, 'atelier-outils-clair-fr');
    // Échap : retour à la sélection
    await p.keyboard.press('Escape');
    assert.equal(await p.getAttribute('#styloOutils [data-outil="selection"]', 'aria-pressed'), 'true');
    // le miroir : le cœur retourné
    await p.locator('#styloObjets .objet-nom', { hasText: 'Cœur' }).click();
    const avantMiroir = await gcodeEnregistre(p);
    await p.click('#styloMiroirV');
    assert.notEqual(await gcodeEnregistre(p), avantMiroir);
    // plusieurs objets (Maj + clic dans la scène) : alignés au centre, puis groupés
    await p.locator('#styloObjets .objet-nom', { hasText: 'Peinture' }).click({ modifiers: ['Shift'] });
    assert.equal(await texte(p, '#styloPlusieursNom'), '2 objets choisis');
    await capture(p, 'atelier-aligner-clair-fr');
    await p.click('[data-aligner="centreX"]');
    await p.click('#styloGrouper');
    await p.click('#styloPlusieursFini');
    await p.locator('#styloObjets .objet-nom', { hasText: 'Cœur' }).click();
    assert.equal(await texte(p, '#styloPlusieursNom'), '2 objets choisis', 'un objet d’un groupe vient avec tout son groupe');
    await p.click('#styloPlusieursFini');
    // le projet : les objets des outils, le miroir ; relu, le même tracé
    await changer(p, { dialogue_enregistrer: '/Users/moi/o.pfstylo' });
    await menu(p, '#styloMenuProjet', '#styloProjetEnregistrerSous');
    await attendreAppel(p, 'stylo_projet_enregistrer');
    const projet = (await appels(p, 'stylo_projet_enregistrer')).at(-1).texte, lu = JSON.parse(projet);
    assert.deepEqual(lu.plateaux[0].objets.map((o) => o.type), ['forme', 'remplissage', 'remplissage', 'gomme', 'main']);
    const coeur = lu.plateaux[0].objets[0], peinture = lu.plateaux[0].objets[2];
    assert.equal(coeur.miroir.v, true);
    // centrés l'un sur l'autre (chacun est centré sur sa boîte), et du même groupe
    assert.ok(Math.abs(coeur.x - peinture.x) < 0.05 && coeur.groupe && coeur.groupe === peinture.groupe, JSON.stringify([coeur.x, peinture.x, coeur.groupe, peinture.groupe]));
    await changer(p, { dialogue_enregistrer: '/Users/moi/o.gcode' });
    const g = await gcodeEnregistre(p);
    await p.context().close();
    const q = await ouvrir({ imprimante_etat: STYLO_FW, stylo_enregistrer: null, dialogue_enregistrer: '/Users/moi/o.gcode', dialogue_fichier: '/Users/moi/o.pfstylo', stylo_projet_lire: projet });
    await q.click('#onglet-stylo');
    await menu(q, '#styloMenuProjet', '#styloProjetOuvrir');
    await q.waitForFunction(() => document.querySelectorAll('#styloObjets li').length === 5);
    assert.equal(await gcodeEnregistre(q), g);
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
    await menu(p, '#styloMenuAjouter', '#styloAjoutTexte');
    await p.fill('#styloTexte', 'Hello');
    await p.waitForFunction(() => document.querySelectorAll('#styloObjets li').length === 2);
    await p.click('#styloFini');
    // toutes les pages de réglages, au niveau Expert, en anglais aussi : chacune lue
    await p.click('#styloToutRegler');
    await p.click('#styloNiveaux [data-niveau="expert"]');
    await p.locator('#styloPagesListe button', { hasText: 'Speed' }).last().click();
    await p.locator('#styloPage').getByLabel('Drawing (mm/s)', { exact: true }).fill('33'); // une flèche de retour, son texte
    await p.fill('#styloChercher', 'pen'); // des résultats de recherche
    const pagesLues = [await texte(p, '#styloTrouves')];
    await p.fill('#styloChercher', '');
    for (const b of await p.locator('#styloPagesListe button').all()) {
      await b.click();
      pagesLues.push(await p.evaluate(() => { const v = document.querySelector('#styloPages'); return [v.innerText, ...[...v.querySelectorAll('[aria-label], [title], option')].map((e) => [e.getAttribute('aria-label'), e.getAttribute('title'), e.textContent].join('\n'))].join('\n'); }));
    }
    assert.ok(pagesLues.length >= 11, `${pagesLues.length} pages lues`);
    await p.click('#styloPagesFermer');
    const tout = pagesLues.join('\n') + await p.evaluate(() => {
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
