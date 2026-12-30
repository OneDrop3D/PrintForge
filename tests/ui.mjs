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
        // les imprimantes (parc.rs), gardées le temps de l'onglet : scénario « parc » (la liste de départ)
        if (window.__s.parc && cmd.startsWith('imprimante')) {
          const p = JSON.parse(sessionStorage.getItem('__parc')) || { active: '1', liste: window.__s.parc }, f = p.liste.find((x) => x.id === (args.id ?? p.active));
          const garder = () => sessionStorage.setItem('__parc', JSON.stringify(p));
          if (cmd === 'imprimantes_liste') return p;
          if (cmd === 'imprimante_ajouter') { const id = String(Math.max(...p.liste.map((x) => +x.id)) + 1); p.liste.push({ id, nom: args.nom, adresse: '' }); garder(); return id; }
          if (cmd === 'imprimante_modifier') { Object.assign(f, args.champs); return garder(); }
          if (cmd === 'imprimante_choisir') { p.active = args.id; return garder(); }
          if (cmd === 'imprimante_supprimer') { p.liste = p.liste.filter((x) => x !== f); if (p.active === args.id) p.active = p.liste[0].id; return garder(); }
          if (cmd === 'imprimante_config') return { adresse: f.adresse, motDePasse: !!f.adresse };
          if (cmd === 'imprimante_enregistrer') { f.adresse = args.adresse; garder(); return repondre('imprimante_etat'); }
        }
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
  imprimantes_liste: { active: '1', liste: [{ id: '1', nom: 'coreone-atelier', modele: 'gen2', adresse: '192.168.1.50' }] }, imprimante_modifier: null,
  imprimante_config: { adresse: '192.168.1.50', motDePasse: true },
  erreur_lire: null,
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
  const contexte = await navigateur.newContext({ viewport: { width: 1280, height: 820 }, colorScheme: sombre ? 'dark' : 'light' });
  const p = await contexte.newPage();
  // Un rechargement (changement de langue) coupe le chargement en cours du moteur ou du fil de calcul de l'onglet Stylo :
  // WebKit l'écrit « Cannot load …/moteur.js due to access control checks ». Ce message-là, et seulement dans les 3 s
  // qui suivent un rechargement, n'est pas une erreur ; au premier chargement, il en reste une.
  let chargements = 0, dernier = 0;
  p.on('request', (r) => { if (r.isNavigationRequest() && r.frame() === p.mainFrame()) { chargements++; dernier = Date.now(); } });
  // (le serveur de fichiers coupé au milieu d'un chargement par le rechargement : « The network connection was lost »)
  const coupure = (t) => chargements > 1 && Date.now() - dernier < 3000
    && (/^Cannot load \S+\/(?:stylo-[a-z0-9]+|moteur)\.(?:js|wasm) due to access control checks\.$/.test(t) || t === 'Failed to load resource: The network connection was lost.');
  p.on('pageerror', (e) => erreurs.push(String(e)));
  p.on('console', (m) => { if (m.type() === 'error' && !coupure(m.text())) erreurs.push(m.text()); });
  await p.addInitScript(pont, { ...BASE, ...scenario });
  await p.goto(url);
  await p.evaluate(() => Moteur.pret); // le moteur chargé, puis les fichiers qui s'en servent
  return p;
}
const texte = (p, s) => p.locator(s).innerText();
const appels = (p, cmd) => p.evaluate((c) => window.__appels.filter(([x]) => x === c).map(([, a]) => a), cmd);
const changer = (p, valeurs) => p.evaluate((v) => Object.assign(window.__s, v), valeurs);
const attendreAppel = (p, cmd, n = 1) =>
  p.waitForFunction(([c, k]) => window.__appels.filter(([x]) => x === c).length >= k, [cmd, n], { timeout: 6000 });
async function capture(p, nom) { if (process.env.CAPTURES) await p.screenshot({ path: path.join(process.env.CAPTURES, nom + '.png') }); }
const resultats = [];
// PARTIE=2/5 : un essai sur cinq, pour lancer le banc en plusieurs morceaux à la fois ; ESSAI=texte : ceux dont le nom le contient
const [PARTIE, PARTIES] = (process.env.PARTIE || '1/1').split('/').map(Number);
let numero = 0;
async function essai(nom, f) {
  if ((nom.startsWith('Thèmes') ? 0 : numero++) % PARTIES !== PARTIE - 1 || !nom.includes(process.env.ESSAI || '')) return; // les essais des thèmes se passent un fichier : ensemble
  try { await f(); resultats.push(nom); console.log('ok  ' + nom); }
  catch (e) { process.exitCode = 1; console.error(`ÉCHEC : ${nom}\n${e.stack}`); }
}

try {
  await essai('Imprimante : état lu et traduit', async () => {
    const p = await ouvrir({});
    await p.waitForFunction(() => document.querySelector('#eEtat').textContent);
    assert.equal(await texte(p, '#eNom'), 'coreone-atelier');
    assert.equal(await texte(p, '#eFirmware'), '8.0.2-OD3D+11843');
    assert.equal(await texte(p, '#eEtat'), 'Impression en cours');
    assert.equal(await p.textContent('#eBuse'), '215 °C → 215 °C');
    assert.equal(await p.textContent('#ePlateau'), '59,9 °C → 60 °C');
    assert.equal(await p.textContent('#eTravail'), '42 %, encore 1 h 05');
    assert.equal(await p.inputValue('#adresse'), '192.168.1.50');
    assert.match(await p.getAttribute('#motDePasse', 'placeholder'), /Enregistré/);
    assert.ok(await p.locator('#bandeau').isHidden(), 'pas de bandeau sans mise à jour');
    assert.equal(await p.getAttribute('#onglet-accueil', 'aria-current'), 'page');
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
    assert.match(await p.textContent('#reglages'), /réservez une adresse pour l’imprimante/);
    await p.context().close();
  });

  await essai('Imprimante : recherche Bonjour puis enregistrement', async () => {
    const p = await ouvrir({ imprimante_config: { adresse: '', motDePasse: false },
      imprimantes_chercher: { imprimantes: [], ordinateur: ['192.168.97.31', '10.20.40.12'] },
      imprimante_enregistrer: { hostname: 'coreone', firmware: '8.0.2' } });
    await p.waitForFunction(() => window.__appels.some(([c]) => c === 'imprimante_config'));
    await p.waitForFunction(() => !document.querySelector('#sansImprimante').hidden);
    assert.ok(await p.locator('#sansImprimante').isVisible());
    assert.ok(await p.locator('#etat').isHidden());
    // rien trouvé : les réseaux de l'ordinateur, pour les comparer à l'adresse de l'imprimante, et le champ de l'adresse
    await p.click('#allerRelier');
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

  await essai('Erreur de l’imprimante : bandeau, rapport montré avant l’envoi, refus, copie, envoi automatique', async () => {
    const rapport = { code: '60902', type: 'BSOD', titre: 'planner.cpp:1234', message: 'assert failed', version: '9.1.0+18000.OD3D.53', modele: 'CORE One', date: '1797516180', printforge: '0.1.31', systeme: 'macos aarch64' };
    const memoire = (p, k) => p.evaluate((c) => localStorage.getItem(c), k);
    const erreurLue = (id, r = rapport) => ({ erreur_lire: { id, rapport: r } });
    // la toute première : lue au lancement même sur un autre onglet, et le rapport entier se montre, rien n'est parti
    let p = await ouvrir({});
    await p.evaluate(() => localStorage.setItem('pf-vue', 'envoyer'));
    await p.addInitScript((s) => Object.assign(window.__s, s), { ...erreurLue('a1'), erreur_envoyer: null });
    await p.reload();
    await p.waitForFunction(() => document.querySelector('#rapport').open);
    assert.ok(await p.locator('#envoyer').isVisible());
    assert.equal(await texte(p, '#erreurTitre'), 'L’imprimante a eu une erreur : 60902');
    assert.match(await texte(p, '#erreurQuoi'), /partie écrite par Prusa/);
    assert.match(await texte(p, '#erreurFaire'), /Redémarrez l’imprimante/);
    assert.equal(await texte(p, '#rapportTexte'), ['Code : 60902', 'Type : BSOD', 'Endroit ou titre : planner.cpp:1234', 'Message : assert failed', 'Firmware : 9.1.0+18000.OD3D.53',
      'Imprimante : CORE One', 'Date : 2026-12-17 14:03 UTC', 'PrintForge : 0.1.31', 'Système : macos aarch64'].join('\n'));
    assert.match(await texte(p, '#rapport'), /ticket public sur GitHub[^]*les suivants partiront seuls/, 'ce qui est accepté est dit');
    assert.equal(await p.isChecked('#rapportsAuto'), false, 'rien d’automatique avant l’accord');
    await p.waitForTimeout(250); // la fenêtre finit de s'ouvrir
    await capture(p, 'erreur-rapport');
    // « Ne pas envoyer » : rien ne part, le bandeau reste avec « quoi faire », et elle ne reviendra plus
    await p.click('#rapportNon');
    assert.ok(await p.locator('#erreur').isVisible() && !(await p.locator('#rapport').isVisible()));
    assert.deepEqual([await memoire(p, 'pf-rapports'), await memoire(p, 'pf-erreur')], ['non', 'a1']);
    assert.equal((await appels(p, 'erreur_envoyer')).length, 0);
    await capture(p, 'erreur-bandeau');
    // « Copier » : le même texte, ou affiché à sélectionner si le presse-papiers est refusé
    await p.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copie = t; } } }));
    await p.click('#erreurCopier');
    await p.waitForFunction(() => document.querySelector('#erreurMessage').textContent === 'Le rapport est copié.');
    assert.equal(await p.evaluate(() => window.__copie), await p.evaluate(() => document.querySelector('#rapportTexte').textContent));
    await p.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw 'refusé'; } } }));
    await p.click('#erreurCopier');
    await p.waitForFunction(() => document.querySelector('#erreurMessage').textContent.includes('planner.cpp:1234'));
    // l'erreur suivante, lue avec l'état : le bandeau seul ; la page dit laquelle elle connaît déjà
    await changer(p, erreurLue('a2', { code: '31210', titre: 'PREHEAT ERROR' }));
    await p.click('#onglet-accueil');
    await p.waitForFunction(() => document.querySelector('#erreurTitre').textContent.includes('31210'));
    assert.equal((await appels(p, 'erreur_lire')).at(-1).vue, 'a1');
    assert.deepEqual([await texte(p, '#erreurQuoi'), await texte(p, '#erreurFaire')], ['PREHEAT ERROR', 'Suivez l’aide de Prusa : prusa.io/31210']);
    assert.ok(!(await p.locator('#rapport').isVisible()), 'pas de fenêtre d’elle-même la deuxième fois');
    // accepté : les suivants seront automatiques ; l'envoi échoue : la raison, et le bouton reste
    await changer(p, { erreur_envoyer: { erreur: 'Rapport pas envoyé : trop de rapports en ce moment.' } });
    await p.click('#erreurEnvoyer');
    await p.click('#rapportEnvoyer');
    await p.waitForFunction(() => document.querySelector('#erreurMessage').className.includes('ko'));
    assert.ok(await p.locator('#erreurEnvoyer').isEnabled());
    assert.equal(await memoire(p, 'pf-erreur'), 'a1', 'pas envoyée : refaite au prochain lancement');
    assert.deepEqual((await appels(p, 'erreur_envoyer'))[0], { rapport: { code: '31210', titre: 'PREHEAT ERROR' } }, 'envoyé : ce qui a été montré');
    // automatique ensuite : la suivante part seule, une seule fois ; le réglage le montre et l'arrête
    assert.ok(await p.isChecked('#rapportsAuto'));
    await changer(p, { erreur_envoyer: null, ...erreurLue('a3') });
    await p.waitForFunction(() => document.querySelector('#erreurMessage').textContent === 'Le rapport est envoyé. Merci !', null, { timeout: 6000 });
    assert.ok(!(await p.locator('#rapport').isVisible()) && await p.locator('#erreurEnvoyer').isHidden());
    assert.equal(await memoire(p, 'pf-erreur'), 'a3');
    await changer(p, { erreur_lire: null });
    await p.waitForTimeout(4200);
    assert.equal((await appels(p, 'erreur_envoyer')).length, 2);
    await p.click('#erreurFermer');
    assert.ok(await p.locator('#erreur').isHidden());
    await p.click('#onglet-reglages');
    await p.uncheck('#rapportsAuto');
    assert.equal(await memoire(p, 'pf-rapports'), 'non');
    await p.locator('#rapportsAuto').scrollIntoViewIfNeeded();
    await capture(p, 'erreur-reglage');
    await p.context().close();
    // ancien firmware (404) : silence, et la question n'est plus posée toutes les 4 s
    p = await ouvrir({ erreur_lire: { inconnu: true } });
    await p.waitForTimeout(9000);
    assert.ok((await appels(p, 'imprimante_etat')).length >= 3);
    assert.ok((await appels(p, 'erreur_lire')).length <= 2, 'redemandé à un firmware qui ne sait pas répondre');
    assert.ok(await p.locator('#erreur').isHidden());
    assert.equal(await texte(p, '#msgEtat'), '');
    await p.context().close();
    // en anglais, sombre
    p = await ouvrir({}, true);
    await p.evaluate(() => localStorage.setItem('pf-langue', 'en'));
    await p.addInitScript((s) => Object.assign(window.__s, s), erreurLue('b1', { ...rapport, code: '60907', titre: 'Tool is not mapped' }));
    await p.reload();
    await p.waitForFunction(() => document.querySelector('#rapport').open);
    assert.equal(await texte(p, '#rapportTitre'), 'Publish this error report?');
    assert.match(await texte(p, '#rapportTexte'), /^Code: 60907\nType: BSOD\nPlace or title: Tool is not mapped/);
    assert.equal(await texte(p, '#erreurQuoi'), 'The firmware stopped the printer for safety.');
    await p.waitForTimeout(250);
    await capture(p, 'erreur-en-sombre');
    await p.context().close();
  });

  await essai('Firmware : versions, clé déjà là, clé branchée, clé refusée', async () => {
    const p = await ouvrir({});
    await p.click('#onglet-firmware');
    // sans « Autoriser les versions bêta » (par défaut) : la bêta n'est pas proposée
    await p.waitForFunction(() => document.querySelectorAll('#version option').length === 2);
    assert.equal(await p.isChecked('#firmwareBeta'), false);
    assert.deepEqual(await p.$$eval('#version optgroup', (g) => g.map((x) => x.label)), ['PrintForge OS', 'Officiel Prusa']);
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
    await p.locator('#firmware details.aide', { has: p.locator('[data-lien]') }).locator('summary').click(); // « Les étapes »
    await p.click('#firmware [data-lien]');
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
    assert.deepEqual((await appels(p, 'envoyer_fichier'))[0], { chemin: '/Users/moi/Benchy.bgcode', id: '1' });
    assert.match(await texte(p, '#msgGcode'), /ne peut pas le lancer maintenant/);
    await p.click('#lancerGcode');
    await p.waitForFunction(() => document.querySelector('#msgGcode').textContent.includes('est lancé'));
    assert.deepEqual((await appels(p, 'imprimer'))[0], { nom: 'Benchy.bgcode', id: '1' });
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
    assert.deepEqual((await appels(p, 'dialog.save'))[0].filters, [{ name: 'Thème PrintForge OS', extensions: ['od3t'] }]);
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
  // une fenêtre ouverte et posée (son apparition finie) : sous une forte charge, un clic pendant l'apparition se perdait
  const ouverte = async (p, sel) => { await p.waitForSelector(`${sel}[open]`); await p.locator(sel).evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished))); };
  // « Tous les réglages… » jusqu'à ce que les pages soient ouvertes : un clic tombé pendant le changement de panneau (juste
  // après « Terminé ») se perdait
  const ouvrirLesReglages = async (p) => {
    for (let n = 0; n < 3 && await p.locator('#styloPages').isHidden(); n++) {
      await p.click('#styloToutRegler');
      await p.waitForFunction(() => !document.querySelector('#styloPages').hidden, null, { timeout: 2000 }).catch(() => {});
    }
    assert.ok(await p.locator('#styloPages').isVisible(), 'les pages de réglages ouvertes');
  };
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
    await p.selectOption('#langue', 'en');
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
    const bilan = await p.textContent('#styloBilan'); // lu avant : le nouveau tracé peut arriver tout de suite
    await p.click('[data-mode="hachures"]');
    assert.ok(await p.locator('#styloReglagesMode').getByLabel('Écart des lignes (mm)', { exact: true }).isVisible(), 'les réglages du mode choisi');
    assert.equal(await p.locator('#styloModes .mode').count(), 13, 'tous les modes, Plusieurs couleurs et CMJN');
    await p.waitForFunction((n) => document.querySelector('#styloBilan').textContent !== n, bilan);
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
    await ouvrirLesReglages(p);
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
    assert.match(await texte(p, '#styloLimites'), /Stylo levé\s+350 mm\/s au plus\s+Tracé\s+350 mm\/s au plus\s+Accélération\s+10\s000 mm\/s² au plus/);
    const fw = await p.evaluate(() => StyloGeo.FIRMWARE_RAPIDE);
    assert.match(fw, /^od3d-\d+\.\d+\.\d+\.\d+$/);
    assert.equal(await texte(p, '#styloLimitesFirmware'), `Au-dessus de 150 mm/s, il faut le firmware ${fw} ou plus récent. En mode silencieux, l’imprimante plafonne à 160 mm/s et 2 500 mm/s².`);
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
    assert.equal(await leve.inputValue(), '350');
    assert.equal(await champDe('Stylo levé (mm/s)').locator('.message').innerText(), 'Stylo levé : 350 mm/s au plus, limite de l’imprimante.');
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
    await ouvrirLesReglages(p);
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
    assert.equal(await page.locator('ul.profils').nth(1).locator('li').count(), 6, 'après les stylos du plateau (P10)');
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

  await essai('Ma trousse (P10) : tester un stylo — bouton, choix du test, feuille de 6 essais dans une bande, envoi, le numéro choisi dans le stylo, Annuler', async () => {
    const p = await ouvrir({ imprimante_etat: STYLO_FW, stylo_envoyer: { nom: 'stylo-Test_appui_Noir.gcode', lance: true }, stylo_enregistrer: null, dialogue_enregistrer: '/Users/moi/test.gcode' });
    const page = p.locator('#styloPage'), reglageDe = (g, nom) => (new RegExp(`^; reglage_${nom} = (.*)$`, 'm').exec(g) || [])[1];
    const essaiEnvoye = async (n) => {
      await page.locator('.test-stylo .bouton.principal').click();
      await p.waitForSelector('#styloEnvoi[open]');
      await p.click('#styloEnvoiConfirmer');
      await attendreAppel(p, 'stylo_envoyer', n);
      await p.waitForSelector('.numeros');
      return (await appels(p, 'stylo_envoyer'))[n - 1];
    };
    await importerSvg(p);
    await p.click('#styloFini');
    await ouvrirLesReglages(p);
    await p.locator('#styloPagesListe button', { hasText: 'Ma trousse' }).click();
    // chaque stylo du plateau a son bouton ; il ouvre le choix du test, sous son stylo, le titre pris par le clavier
    assert.deepEqual(await page.locator('#styloTrousseStylos > li b').allTextContents(), ['1. Noir', '2. Rouge']);
    await page.getByRole('button', { name: 'Tester le stylo 1 : Noir' }).click();
    assert.equal(await texte(p, '#styloTestTitre'), 'Quel test ?');
    assert.equal(await p.evaluate(() => document.activeElement.id), 'styloTestTitre');
    assert.equal(await page.locator('#styloTrousseStylos > li').first().locator('.test-stylo').count(), 1);
    // huit tests : une image, un nom, une ligne
    assert.deepEqual(await page.locator('.test-carte b').allTextContents(), ['Pointe', 'Appui', 'Vitesse', 'Accélération', 'Ronds', 'Attente', 'Levée', 'Écriture']);
    assert.equal(await page.locator('.test-carte svg').count(), 8);
    assert.equal(await page.locator('.test-carte', { hasText: 'Appui' }).locator('span').textContent(), 'Appuyer plus ou moins fort.');
    // l'appui : 6 essais autour de celui du stylo (0,1 mm), dans la bande choisie (4 dans la zone d'origine)
    await page.locator('.test-carte', { hasText: 'Appui' }).click();
    assert.equal(await texte(p, '#styloTestTitre'), 'Appui : 6 essais');
    assert.match(await texte(p, '.test-feuille'), /De .0,05 mm à 0,2 mm\./);
    const bande = (k) => page.getByRole('button', { name: `Bande ${k} sur 4` });
    assert.equal(await page.locator('.bandes .bouton').count(), 4);
    assert.equal(await bande(1).getAttribute('aria-pressed'), 'true');
    await bande(2).click();
    assert.equal(await bande(2).getAttribute('aria-pressed'), 'true');
    assert.equal(await p.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Bande 2 sur 4');
    // envoyée par la fenêtre d'envoi des plateaux : un seul stylo, « Test appui Noir »
    await page.locator('.test-stylo .bouton.principal').click();
    await p.waitForSelector('#styloEnvoi[open]');
    assert.equal(await texte(p, '#styloEnvoiTitre'), 'Envoyer la feuille de test');
    assert.equal(await p.locator('#styloEnvoiFirmware').count(), 0, 'un essai d’appui : pas de ligne sur la vitesse');
    assert.deepEqual(await p.$$eval('#styloEnvoi .envoi-stylos li', (e) => e.map((x) => x.textContent)), ['1. NoirFeutre fin']);
    assert.match(await texte(p, '#styloEnvoiCorps'), /Fichier\s+stylo-Test_appui_Noir\.gcode/);
    await p.click('#styloEnvoiConfirmer');
    await attendreAppel(p, 'stylo_envoyer');
    const { nom, texte: g, imprimer } = (await appels(p, 'stylo_envoyer'))[0];
    assert.deepEqual([nom, imprimer], ['Test appui Noir', true]);
    assert.equal(g.match(/^M2021 /gm).length, 1);
    assert.match(g, /^M2021 S1 P1 N"Noir" C"000000" Q80 X[\d.]+ Y[\d.]+$/m);
    assert.deepEqual([...new Set([...g.matchAll(/^G1 Z(\S+)/gm)].map((m) => m[1]).filter((z) => z < 101))].sort(), ['100.00', '100.05', '99.80', '99.85', '99.90', '99.95']);
    const z = await p.evaluate(() => StyloGeo.ZONE), [, by0, , by1] = boiteDe(g);
    assert.ok(by1 <= z.y1 - 40 && by0 >= z.y1 - 80, `2e bande : Y ${by0} → ${by1}`);
    // « Quel numéro est le plus beau ? » : six gros boutons, l'appui du stylo (le 4) marqué
    await p.waitForSelector('.numeros');
    assert.equal(await texte(p, '#styloTestTitre'), 'Quel numéro est le plus beau ?');
    assert.equal(await texte(p, '#msgPages'), '« stylo-Test_appui_Noir.gcode » est sur l’imprimante : c’est parti.');
    const numeros = page.locator('.numero');
    assert.deepEqual(await numeros.locator('b').allTextContents(), ['1', '2', '3', '4', '5', '6']);
    assert.deepEqual(await page.locator('.numero .actuel').evaluateAll((e) => e.map((x) => x.parentElement.querySelector('b').textContent)), ['4']);
    assert.equal(await numeros.nth(5).getAttribute('aria-label'), '6 : 0,2 mm');
    assert.equal(await numeros.nth(3).getAttribute('aria-label'), '4 : 0,1 mm, actuel', 'la valeur actuelle dite au lecteur d’écran (S6)');
    // le 6 : 0,2 mm dans le stylo, dit avec « Annuler » ; le test se ferme
    await numeros.nth(5).click();
    assert.equal(await texte(p, '#msgPages'), 'Appui (Noir) : 0,2 mm. Annuler');
    assert.equal(await page.locator('.test-stylo').count(), 0);
    assert.equal(reglageDe(await gcodeEnregistre(p), 'stylo_1_appui_mm'), '0.20');
    // « Annuler » : l'appui d'avant, et la question revient
    await p.locator('#msgPages').getByText('Annuler').click();
    assert.equal(reglageDe(await gcodeEnregistre(p), 'stylo_1_appui_mm'), '0.10');
    assert.equal(await texte(p, '#styloTestTitre'), 'Quel numéro est le plus beau ?');
    // « Autre test » alors que la feuille d'appui attend sa réponse : demandé d'abord (C6) ; « Garder » ne change rien
    await page.getByRole('button', { name: 'Autre test' }).click();
    assert.equal(await texte(p, '#styloQuestionTitre'), 'Abandonner le test en cours ?');
    assert.match(await texte(p, '#styloQuestionTexte'), /^La feuille de test de «.Noir.» est tracée et attend votre réponse\.$/);
    await p.locator('#styloQuestionBoutons').getByText('Garder').click();
    assert.equal(await texte(p, '#styloTestTitre'), 'Quel numéro est le plus beau ?');
    await page.getByRole('button', { name: 'Autre test' }).click();
    await p.locator('#styloQuestionBoutons').getByText('Abandonner').click();
    // l'écriture : la feuille suivante va d'office dans la bande d'après ; le numéro choisi donne la hauteur des lettres des
    // prochains textes (page Texte), que le bouton Annuler de la barre défait aussi
    await page.locator('.test-carte', { hasText: 'Écriture' }).click();
    assert.equal(await bande(3).getAttribute('aria-pressed'), 'true');
    assert.equal((await essaiEnvoye(2)).nom, 'Test ecriture Noir');
    assert.deepEqual(await numeros.locator('span:not(.actuel)').allTextContents(), ['4 mm', '6 mm', '8 mm', '10 mm', '12 mm', '14 mm']);
    await numeros.nth(1).click();
    assert.equal(await texte(p, '#msgPages'), 'Hauteur des lettres des prochains textes : 6 mm. Annuler');
    await p.locator('#styloPagesListe button', { hasText: 'Texte' }).click();
    const hauteur = page.getByLabel('Hauteur des lettres (mm)', { exact: true });
    assert.equal(await hauteur.inputValue(), '6');
    await p.click('#styloAnnuler');
    assert.equal(await hauteur.inputValue(), '10');
    // la vitesse (3.4) : six traits sur toute la largeur, de la moitié au triple de celle du stylo ; la question : le plus rapide encore beau
    await p.locator('#styloPagesListe button', { hasText: 'Ma trousse' }).click();
    await page.getByRole('button', { name: 'Tester le stylo 1 : Noir' }).click();
    await page.locator('.test-carte', { hasText: 'Vitesse' }).click();
    assert.match(await texte(p, '.test-feuille'), /De 25 mm\/s à 150 mm\/s\./);
    // un essai rapide : seulement les deux bandes du haut (y ≥ 85 mm, B1) ; la bande d'après (4) n'est pas proposée
    assert.deepEqual(await page.locator('.bandes .bouton').evaluateAll((b) => b.map((x) => [x.disabled, x.getAttribute('aria-pressed')])),
      [[false, 'true'], [false, 'false'], [true, 'false'], [true, 'false']]);
    assert.match(await texte(p, '.test-feuille'), /seulement en haut de la feuille, à 85 mm au moins du bas/);
    assert.equal((await essaiEnvoye(3)).nom, 'Test vitesse Noir');
    assert.equal(await texte(p, '#styloTestTitre'), 'Quel est le plus rapide encore beau ?');
    assert.match(await texte(p, '.test-stylo'), /En mode silencieux, l’imprimante plafonne à 160 mm\/s et 2 500 mm\/s² : faites ces essais en mode normal\./, 'S3');
    assert.deepEqual(await numeros.locator('span:not(.actuel)').allTextContents(), ['25 mm/s', '50 mm/s', '75 mm/s', '100 mm/s', '125 mm/s', '150 mm/s']);
    await page.getByRole('button', { name: 'Fermer' }).click(); // la feuille attend sa réponse : demandé d'abord (C6)
    await p.locator('#styloQuestionBoutons').getByText('Abandonner').click();
    // la pointe : son 2e stylo ; le test fermé, le clavier revient à son bouton
    await p.locator('#styloPagesListe button', { hasText: 'Ma trousse' }).click();
    await page.getByRole('button', { name: 'Tester le stylo 2 : Rouge' }).click();
    await page.locator('.test-carte', { hasText: 'Pointe' }).click();
    assert.match(await texte(p, '.test-feuille'), /De 0,3 mm à 0,8 mm\./);
    await page.getByRole('button', { name: 'Fermer' }).click();
    assert.equal(await page.locator('.test-stylo').count(), 0);
    assert.equal(await p.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Tester le stylo 2 : Rouge');
    // les ronds : l'étendue finit par « ne ralentit jamais » (N6)
    await page.getByRole('button', { name: 'Tester le stylo 2 : Rouge' }).click();
    await page.locator('.test-carte', { hasText: 'Ronds' }).click();
    assert.match(await texte(p, '.test-feuille'), /De 100 mm\/s² à 1.600 mm\/s², puis « ne ralentit jamais »\./);
    await page.getByRole('button', { name: 'Fermer' }).click();
    await p.context().close();
  });

  await essai('Ajouter un stylo (3.1) : « Quel stylo ? » — Feutre, Stylo bille (Bic), Autre (les autres types, Mes profils) ; nom et couleur remplis ; « Régler ce stylo maintenant ? » : Plus tard, Oui', async () => {
    const p = await ouvrir({ imprimante_etat: STYLO_FW });
    await p.click('#onglet-stylo');
    // un profil à soi (« Enregistrer sous… » sur le stylo 1) : proposé sous « Autre »
    await ouvrirLesReglages(p);
    await p.locator('#styloPagesListe button', { hasText: 'Pointe et pression' }).click();
    await p.locator('#styloPage .tete-famille .actions').getByText('Enregistrer sous…').click();
    await p.fill('.nom-profil input', 'Mon feutre bleu');
    await p.press('.nom-profil input', 'Enter');
    await p.click('#styloPagesFermer');
    const dlg = p.locator('#styloNouveau'), cartes = dlg.locator('#styloNouveauBases .test-carte');
    const noms = () => p.$$eval('#styloListe input[type=text]', (e) => e.map((x) => x.value));
    await p.click('#styloAjouter');
    await ouverte(p, '#styloNouveau');
    assert.ok(await dlg.isVisible());
    assert.equal(await texte(p, '#styloNouveauTitre'), 'Quel stylo ?');
    assert.deepEqual(await cartes.locator('b').allTextContents(), ['Feutre', 'Stylo bille (Bic)', 'Autre']);
    assert.equal(await cartes.locator('svg').count(), 3, 'une image et un libellé');
    assert.equal(await p.evaluate(() => document.activeElement.textContent.startsWith('Feutre')), true);
    // nom et couleur : la première couleur libre ; le nom suit la couleur tant qu'on ne l'a pas changé
    assert.deepEqual([await p.inputValue('#styloNouveauNom'), await p.inputValue('#styloNouveauCouleur')], ['Blanc', '#ffffff']);
    await p.locator('#styloNouveauCouleur').evaluate((e) => { e.value = '#e53935'; e.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.equal(await p.inputValue('#styloNouveauNom'), 'Rouge');
    // « Autre » : Feutre large, Marqueur, Crayon, Pointe fine, puis Mes profils
    await cartes.filter({ hasText: 'Autre' }).click();
    assert.equal(await cartes.filter({ hasText: 'Autre' }).getAttribute('aria-expanded'), 'true');
    assert.deepEqual(await dlg.locator('#styloNouveauAutres').locator('button, p').allTextContents(), ['Feutre large', 'Marqueur', 'Crayon', 'Pointe fine', 'Mes profils', 'Mon feutre bleu']);
    await capture(p, 'stylo-ajouter-clair-fr');
    // Stylo bille (Bic) : ajouté, puis la question ; « Plus tard » : où le régler ensuite
    await cartes.filter({ hasText: 'Stylo bille (Bic)' }).click();
    assert.ok(await dlg.isHidden());
    assert.equal(await texte(p, '#styloQuestionTitre'), 'Régler ce stylo maintenant ?');
    assert.equal(await texte(p, '#styloQuestionTexte'), 'Rouge est ajouté. 2 feuilles de tests à tracer, puis une question par bande : le stylo prend vos réponses. La force du calage dépend du type de stylo choisi : 80 g.');
    assert.deepEqual(await p.locator('#styloQuestionBoutons button').allTextContents(), ['Oui, tracer les feuilles de réglage', 'Plus tard']);
    await p.locator('#styloQuestion').evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished))); // la fenêtre apparue, pour la capture
    await capture(p, 'stylo-ajouter-question-clair-fr');
    await ouverte(p, '#styloQuestion');
    await p.locator('#styloQuestionBoutons').getByText('Plus tard').click();
    assert.equal(await p.evaluate(() => document.activeElement.id), 'styloAjouter', 'le clavier revient à « Ajouter un stylo » (S6)');
    assert.deepEqual(await noms(), ['Noir', 'Rouge']);
    assert.equal(await p.locator('#styloListe .stylo').nth(1).locator('select').inputValue(), 'bille');
    assert.equal(await p.locator('#styloListe .stylo').nth(1).locator('input[type=color]').inputValue(), '#e53935');
    assert.equal(await texte(p, '#msgReglages'), 'Stylo « Rouge » ajouté. Pour le régler plus tard : Tous les réglages › Ma trousse › Régler ce stylo.');
    // Annuler (barre du haut) : le stylo ajouté s'en va
    await p.click('#styloAnnuler');
    assert.deepEqual(await noms(), ['Noir']);
    // un profil à soi, choisi sous « Autre » : ses valeurs ; Échap ferme sans rien ajouter
    await p.click('#styloAjouter');
    await ouverte(p, '#styloNouveau');
    await p.keyboard.press('Escape');
    assert.ok(await dlg.isHidden());
    assert.deepEqual(await noms(), ['Noir']);
    await p.click('#styloAjouter');
    await ouverte(p, '#styloNouveau');
    await cartes.filter({ hasText: 'Autre' }).click();
    await dlg.getByRole('button', { name: 'Mon feutre bleu', exact: true }).click();
    await ouverte(p, '#styloQuestion');
    await p.locator('#styloQuestionBoutons').getByText('Plus tard').click();
    assert.equal(await p.locator('#styloListe .stylo').nth(1).locator('select option:checked').textContent(), 'Mon feutre bleu');
    await p.click('#styloAnnuler');
    // « Oui » : les feuilles de réglage du nouveau stylo (3.2), dans Ma trousse
    await p.click('#styloAjouter');
    await ouverte(p, '#styloNouveau');
    await cartes.filter({ hasText: 'Autre' }).click();
    await dlg.getByRole('button', { name: 'Marqueur', exact: true }).click();
    await ouverte(p, '#styloQuestion');
    await p.locator('#styloQuestionBoutons').getByText('Oui, tracer les feuilles de réglage').click();
    assert.ok(await p.locator('#styloPages').isVisible());
    assert.equal(await texte(p, '#styloPageTitre'), 'Ma trousse');
    assert.equal(await texte(p, '#styloTestTitre'), 'Régler Blanc : feuille 1 sur 2');
    assert.equal(await p.locator('#styloTrousseStylos > li').nth(1).locator('.test-stylo').count(), 1, 'sous le nouveau stylo');
    await p.context().close();
  });

  await essai('Régler un stylo (3.2) : deux feuilles de 4 bandes, une question par bande, la 2e feuille tracée avec les réponses de la 1re, « Arrêter là », le profil dans Mes profils, Annuler', async () => {
    const p = await ouvrir({ imprimante_etat: STYLO_FW, stylo_envoyer: { nom: 'stylo-Reglage_1_Noir.gcode', lance: true }, stylo_enregistrer: null, dialogue_enregistrer: '/Users/moi/r.gcode' });
    const page = p.locator('#styloPage'), reglageDe = (g, nom) => (new RegExp(`^; reglage_${nom} = (.*)$`, 'm').exec(g) || [])[1];
    const choisirNumero = async (titre, n) => {
      assert.equal(await texte(p, '#styloTestTitre'), titre);
      await page.locator('.numero').nth(n - 1).click();
    };
    const envoyerFeuille = async (n) => {
      await page.locator('.test-stylo .bouton.principal').click();
      await p.waitForSelector('#styloEnvoi[open]');
      assert.equal(await texte(p, '#styloEnvoiTitre'), `Envoyer la feuille de réglage ${n} sur 2`);
      // un essai rapide sur un firmware .48 : une ligne, l'envoi reste permis (C9)
      assert.equal(await texte(p, '#styloEnvoiFirmware'), 'Ce firmware (9.1.0+18000.OD3D.48) plafonne à 150 mm/s : les essais plus rapides n’iront pas plus vite. Il faut od3d-9.1.0.52 ou plus récent.');
      await p.click('#styloEnvoiConfirmer');
      await attendreAppel(p, 'stylo_envoyer', n);
      await p.waitForSelector('.numeros');
      return (await appels(p, 'stylo_envoyer'))[n - 1];
    };
    await importerSvg(p); // un dessin, pour l'export du fichier du plateau
    await p.click('#styloFini');
    await ouvrirLesReglages(p);
    await p.locator('#styloPagesListe button', { hasText: 'Ma trousse' }).click();
    // « Régler ce stylo », à côté de « Tester ce stylo » : la feuille 1, ses 4 bandes dans l'ordre, la pression de la base
    await page.getByRole('button', { name: 'Régler le stylo 1 : Noir' }).click();
    assert.equal(await texte(p, '#styloTestTitre'), 'Régler Noir : feuille 1 sur 2');
    assert.equal(await p.evaluate(() => document.activeElement.id), 'styloTestTitre');
    assert.deepEqual(await page.locator('.reglage-bandes li').allTextContents(), ['Vitesse', 'Appui', 'Pointe', 'Levée'], 'l’essai rapide dans la bande du haut (B1)');
    assert.match(await texte(p, '.test-stylo'), /La force du calage dépend du type de stylo choisi : 80 g, sans test\./);
    assert.ok(await page.getByRole('button', { name: 'Arrêter là' }).isHidden(), 'rien à garder encore');
    await capture(p, 'stylo-reglage-feuille-clair-fr');
    const un = await envoyerFeuille(1), g1 = un.texte, z = await p.evaluate(() => StyloGeo.ZONE);
    assert.deepEqual([un.nom, un.imprimer], ['Reglage 1 Noir', true]);
    assert.equal(g1.match(/^M2021 /gm).length, 1);
    assert.match(g1, /^M2021 S1 P1 N"Noir" C"000000" Q80 X[\d.]+ Y[\d.]+\nM204 P1500 T1500\nM73 /m);
    assert.doesNotMatch(g1, /^M20[13] /m, 'ni M203 ni M201 : M2020 les règle (T187d)');
    assert.ok(g1.endsWith('\nM2022 H1\n'), 'des essais de vitesse et d’accélération : M2022 H1 (T187f)');
    for (const [, x, y] of g1.matchAll(/^G[01] X(\S+) Y(\S+)/gm)) assert.ok(x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1, `${x} ${y}`);
    // les essais de la feuille 1 : 6 vitesses (de 25 à 150 mm/s), 6 appuis, 6 pointes, 6 levées (1 → 3,5 mm) ; pas d'essai
    // d'accélération : il est sur la feuille 2, à la vitesse choisie ici
    assert.deepEqual([...new Set([...g1.matchAll(/^G1 Z(\S+)/gm)].map((m) => m[1]).filter((v) => v < 101))].sort(), ['100.00', '100.05', '99.80', '99.85', '99.90', '99.95']);
    assert.deepEqual([...new Set([...g1.matchAll(/^G1 Z(\S+)/gm)].map((m) => Number(m[1])).filter((v) => v >= 101))].sort((a, c) => a - c), [101, 101.5, 102, 102.5, 103, 103.5]);
    assert.deepEqual([...new Set([...g1.matchAll(/^M204 P(\d+)/gm)].map((m) => Number(m[1])))], [1500]);
    // une question par bande, dans l'ordre des bandes, la bande dite ; « Arrêter là » dès la première réponse
    assert.equal(await texte(p, '.test-stylo .muet >> nth=0'), 'Bande 1 sur 4, depuis le haut de la feuille.');
    assert.match(await texte(p, '.test-stylo'), /faites ces essais en mode normal/, 'la vitesse : une ligne sur le mode silencieux (S3)');
    await capture(p, 'stylo-reglage-question-clair-fr');
    assert.deepEqual(await page.locator('.numero span:not(.actuel)').allTextContents(), ['25 mm/s', '50 mm/s', '75 mm/s', '100 mm/s', '125 mm/s', '150 mm/s']);
    await choisirNumero('Vitesse : quel est le plus rapide encore beau ?', 4);
    assert.ok(await page.getByRole('button', { name: 'Arrêter là' }).isVisible());
    // un double-clic = une seule réponse (C7) : la question d'après s'affiche, pas la suivante
    assert.equal(await texte(p, '#styloTestTitre'), 'Appui : quel numéro est le plus beau ?');
    await page.locator('.numero').nth(4).dblclick();
    assert.equal(await texte(p, '#styloTestTitre'), 'Pointe : quel numéro est le plus beau ?');
    assert.doesNotMatch(await texte(p, '.test-stylo'), /mode silencieux/, 'pas pour la pointe');
    await choisirNumero('Pointe : quel numéro est le plus beau ?', 2);
    await choisirNumero('Levée : quel est le plus bas encore propre ?', 4);
    // la feuille 2, tracée avec les réponses : appui 0,15 mm (Z 99,85), 100 mm/s (F6000), levée 2,5 mm ; l'accélération en
    // haut, ses zigzags à 100 mm/s
    assert.equal(await texte(p, '#styloTestTitre'), 'Régler Noir : feuille 2 sur 2');
    assert.deepEqual(await page.locator('.reglage-bandes li').allTextContents(), ['Accélération', 'Ronds', 'Attente', 'Écriture']);
    assert.match(await texte(p, '.test-stylo'), /Tracée avec vos réponses de la feuille d’avant\./);
    const deux = await envoyerFeuille(2), g2 = deux.texte;
    assert.equal(deux.nom, 'Reglage 2 Noir');
    assert.match(g2, /^M2021 S1 P1 N"Noir" C"000000" Q80 X[\d.]+ Y[\d.]+\nM204 P1500 T1500\nM73 /m);
    assert.deepEqual([...new Set([...g2.matchAll(/^M204 P(\d+)/gm)].map((m) => Number(m[1])))].sort((a, c) => a - c), [1000, 1500, 1600, 2500, 4000, 6300, 10000]);
    assert.ok(g2.endsWith('\nM2022 H1\n'), 'un essai d’accélération : M2022 H1');
    assert.doesNotMatch(g2, /^M20[13] /m);
    assert.deepEqual([...new Set([...g2.matchAll(/^G1 Z(\S+)/gm)].map((m) => m[1]).filter((v) => v < 101))], ['99.85']);
    assert.match(g2, /^G1 Z102\.50 F1200$/m);
    assert.match(g2, /^M204 P10000 T10000\nG1 X\S+ Y\S+ F6000$/m, 'le zigzag à 100 mm/s');
    assert.deepEqual([...new Set([...g2.matchAll(/^G4 P(\d+)$/gm)].map((m) => Number(m[1])))].sort((a, c) => a - c), [25, 50, 100, 200, 400]);
    await choisirNumero('Accélération : quel est le plus rapide encore beau ?', 5);
    // les ronds : le 6e ne ralentit jamais (C5), celui du feutre, marqué « actuel »
    assert.deepEqual((await page.locator('.numero span:not(.actuel)').allTextContents()).map((t) => t.replace(/\s/g, ' ')),
      ['100 mm/s²', '200 mm/s²', '400 mm/s²', '800 mm/s²', '1 600 mm/s²', 'ne ralentit jamais']);
    assert.deepEqual(await page.locator('.numero .actuel').evaluateAll((e) => e.map((x) => x.parentElement.querySelector('b').textContent)), ['6']);
    await choisirNumero('Ronds : quel est le plus rapide encore beau ?', 3);
    await choisirNumero('Attente : quel numéro est le plus beau ?', 2);
    assert.equal(await texte(p, '.test-stylo .muet'), 'Bande 4 sur 4, depuis le haut de la feuille.');
    assert.equal(await texte(p, '#styloTestTitre'), 'Écriture : quel numéro est le plus beau ?');
    // « Arrêter là » : les 7 réponses dans le stylo, et son profil, sous son nom, dans Mes profils
    await page.getByRole('button', { name: 'Arrêter là' }).click();
    assert.equal(await texte(p, '#msgPages'), 'Noir est réglé : 7 réglages sur 8. Profil « Noir » enregistré dans Mes profils. Annuler');
    assert.equal(await page.locator('.test-stylo').count(), 0);
    assert.equal(await p.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Régler le stylo 1 : Noir');
    assert.deepEqual(await page.locator('#styloMesProfils li b').allTextContents(), ['Noir']);
    await capture(p, 'stylo-reglage-fini-clair-fr');
    const g = await gcodeEnregistre(p);
    assert.deepEqual(['appui_mm', 'largeur_pointe_mm', 'vitesse_mm_s', 'acceleration_mm_s2', 'attente_ms', 'levee_mm', 'profil'].map((k) => reglageDe(g, 'stylo_1_' + k)), ['0.15', '0.40', '100', '6300', '25', '2.50', 'Noir']);
    const profil = JSON.parse(await p.evaluate(() => localStorage.getItem('pf-stylo-profils'))).stylo[0];
    assert.deepEqual([profil.nom, profil.type, profil.valeurs.courbe, profil.valeurs.acceleration, profil.valeurs.vitesse], ['Noir', 'feutre_fin', 400, 6300, 100]);
    // Annuler de la barre du haut (Cmd+Z) : tout comme avant, profil compris (S5) ; Rétablir le remet ; l'Annuler du message aussi
    await p.click('#styloAnnuler');
    assert.equal(await page.locator('#styloMesProfils li').count(), 0);
    await p.click('#styloRetablir');
    assert.deepEqual(await page.locator('#styloMesProfils li b').allTextContents(), ['Noir']);
    await p.locator('#msgPages').getByText('Annuler').click();
    assert.equal(await page.locator('#styloMesProfils li').count(), 0);
    assert.equal(JSON.parse(await p.evaluate(() => localStorage.getItem('pf-stylo-profils'))).stylo.length, 0, 'gardé sans lui');
    const avant = await gcodeEnregistre(p);
    assert.deepEqual(['appui_mm', 'vitesse_mm_s', 'acceleration_mm_s2', 'profil'].map((k) => reglageDe(avant, 'stylo_1_' + k)), ['0.10', '50', '1500', 'feutre_fin']);
    // « Annuler » pendant le réglage : rien ne change
    await page.getByRole('button', { name: 'Régler le stylo 1 : Noir' }).click();
    await page.getByRole('button', { name: 'Annuler' }).click();
    assert.equal(await page.locator('.test-stylo').count(), 0);
    assert.equal(await gcodeEnregistre(p), avant);
    await p.context().close();
  });

  await essai('Réglage en cours (C6) : jamais perdu sans le demander ; « Régler » le reprend ; gardé après un changement de langue et au lancement suivant', async () => {
    const p = await ouvrir({ imprimante_etat: STYLO_FW, stylo_envoyer: { nom: 'stylo-Reglage_1_Noir.gcode', lance: true } });
    const page = p.locator('#styloPage'), titre = () => texte(p, '#styloTestTitre');
    await importerSvg(p);
    await p.click('#styloFini');
    await ouvrirLesReglages(p);
    await p.locator('#styloPagesListe button', { hasText: 'Ma trousse' }).click();
    await page.getByRole('button', { name: 'Régler le stylo 1 : Noir' }).click();
    await page.locator('.test-stylo .bouton.principal').click();
    await p.waitForSelector('#styloEnvoi[open]');
    await p.click('#styloEnvoiConfirmer');
    await p.waitForSelector('.numeros');
    await page.locator('.numero').nth(3).click(); // Vitesse : 100 mm/s
    await p.waitForFunction(() => document.querySelector('#styloTestTitre')?.textContent.startsWith('Appui'));
    await page.locator('.numero').nth(4).click(); // Appui : 0,15 mm
    await p.waitForFunction(() => document.querySelector('#styloTestTitre')?.textContent.startsWith('Pointe'));
    // « Régler » sur le même stylo : repris là où il en était
    await page.getByRole('button', { name: 'Régler le stylo 1 : Noir' }).click();
    assert.equal(await titre(), 'Pointe : quel numéro est le plus beau ?');
    // « Tester » un autre stylo : demandé d'abord ; « Garder » ne change rien
    await page.getByRole('button', { name: 'Tester le stylo 2 : Rouge' }).click();
    await p.waitForSelector('#styloQuestion[open]');
    assert.equal(await texte(p, '#styloQuestionTitre'), 'Abandonner le test en cours ?');
    assert.match(await texte(p, '#styloQuestionTexte'), /^Le réglage de «.Noir.» a déjà 2 réponses, et une feuille tracée attend les suivantes\.$/);
    await p.locator('#styloQuestion').evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished))); // la fenêtre apparue, pour la capture
    await capture(p, 'stylo-reglage-abandonner-clair-fr');
    await p.locator('#styloQuestionBoutons').getByText('Garder').click();
    assert.equal(await titre(), 'Pointe : quel numéro est le plus beau ?');
    // un changement de langue : Ma trousse rouverte sur la même question, les réponses gardées
    await p.selectOption('#langue', 'en');
    await p.waitForFunction(() => document.querySelector('#styloTestTitre')?.textContent === 'Tip: which number looks best?', null, { timeout: 15000 });
    assert.ok(await page.getByRole('button', { name: 'Stop here' }).isVisible());
    // le lancement suivant (sauvegarde écrite, sans changement de langue) : une ligne dit où il attend ; Ma trousse le montre
    await p.evaluate(() => avantRechargement());
    await p.evaluate(() => sessionStorage.removeItem('pf-stylo-recharge'));
    await p.reload();
    await p.locator('#styloQuestion').getByRole('button', { name: 'Resume', exact: true }).click();
    await p.click('#onglet-stylo');
    await p.waitForFunction(() => /The setup of “Noir” is waiting for your answers: All settings › My pen case\./.test(document.querySelector('#msgReglages')?.textContent || ''));
    await ouvrirLesReglages(p);
    await p.locator('#styloPagesListe button', { hasText: 'My pen case' }).click();
    assert.equal(await titre(), 'Tip: which number looks best?');
    // « Arrêter là » garde les 2 réponses ; ensuite, plus rien en cours
    await page.getByRole('button', { name: 'Stop here' }).click();
    assert.match(await texte(p, '#msgPages'), /^Noir is set up: 2 settings out of 8\./);
    assert.equal(await p.evaluate(() => localStorage.getItem('pf-stylo-essai')), '');
    await p.context().close();
  });

  await essai('Réglage en cours (N1) : il appartient à son projet — ouvrir un autre projet l’oublie, rien ne va dans le stylo de l’autre', async () => {
    const B = JSON.stringify({ format: 'pfstylo', version: 2, nom: 'B', plateau: 2, suivant: 5, marges: {}, contenus: {},
      plateaux: [{ id: 2, nom: '', orientation: 'portrait', objets: [], attribution: {}, stylos: [{ id: 1, nom: 'Bic bleu', couleur: '1E88E5', profil: 'bille', vitesse: 40 }] }] });
    const p = await ouvrir({ imprimante_etat: STYLO_FW, stylo_envoyer: { nom: 'stylo-Reglage_1_Noir.gcode', lance: true }, dialogue_fichier: '/Users/moi/B.pfstylo', stylo_projet_lire: B });
    const page = p.locator('#styloPage');
    await importerSvg(p);
    await p.click('#styloFini');
    await ouvrirLesReglages(p);
    await p.locator('#styloPagesListe button', { hasText: 'Ma trousse' }).click();
    // projet A : le stylo 1 (Noir, plateau 2 : les numéros de tout projet neuf), une réponse
    await page.getByRole('button', { name: 'Régler le stylo 1 : Noir' }).click();
    await page.locator('.test-stylo .bouton.principal').click();
    await ouverte(p, '#styloEnvoi');
    await p.click('#styloEnvoiConfirmer');
    await p.waitForSelector('.numeros');
    await page.locator('.numero').nth(5).click(); // Vitesse : 150 mm/s
    await p.waitForFunction(() => document.querySelector('#styloTestTitre')?.textContent.startsWith('Appui'));
    assert.notEqual(await p.evaluate(() => localStorage.getItem('pf-stylo-essai')), '');
    // Ouvrir B (sans enregistrer A) : son stylo 1 est un Bic bleu à 40 mm/s ; le réglage de A n'y est pas, rien ne lui est appliqué
    await menu(p, '#styloMenuProjet', '#styloProjetOuvrir');
    await ouverte(p, '#styloQuestion');
    await p.locator('#styloQuestion').getByRole('button', { name: 'Ne pas enregistrer' }).click();
    await p.waitForFunction(() => document.querySelector('#msgDessin').textContent.includes('est ouvert'));
    assert.equal(await p.evaluate(() => localStorage.getItem('pf-stylo-essai')), '', 'oublié avec son projet');
    if (await p.locator('#styloPages').isHidden()) await ouvrirLesReglages(p);
    await p.locator('#styloPagesListe button', { hasText: 'Ma trousse' }).click();
    assert.deepEqual(await page.locator('#styloTrousseStylos > li b').allTextContents(), ['1. Bic bleu']);
    assert.equal(await page.locator('.test-stylo').count(), 0, 'pas de réglage sous le Bic');
    assert.match(await page.locator('#styloTrousseStylos > li').first().innerText(), /40 mm\/s/);
    // ni au lancement suivant
    await recharger(p);
    await p.click('#onglet-stylo');
    assert.equal(await texte(p, '#msgReglages'), '');
    await p.context().close();
  });

  await essai('Régler un stylo (N5) : une marge du haut de plus de 85 mm fait le réglage sans vitesse ni accélération, et le dit', async () => {
    const p = await ouvrir({ imprimante_etat: STYLO_FW, stylo_envoyer: { nom: 'stylo-Reglage_1_Noir.gcode', lance: true } });
    const page = p.locator('#styloPage');
    await p.click('#onglet-stylo');
    await ouvrirLesReglages(p);
    await p.click('#styloNiveaux [data-niveau="expert"]');
    await p.locator('#styloPagesListe button', { hasText: 'Marges' }).click();
    await page.getByLabel('Marge du haut (mm)', { exact: true }).fill('90');
    await p.locator('#styloPagesListe button', { hasText: 'Ma trousse' }).click();
    await page.getByRole('button', { name: 'Régler le stylo 1 : Noir' }).click();
    // 90 mm : 2 bandes, aucune assez haute ; les 6 autres tests en 4 feuilles
    assert.equal(await texte(p, '#styloTestTitre'), 'Régler Noir : feuille 1 sur 4');
    assert.deepEqual(await page.locator('.reglage-bandes li').allTextContents(), ['Appui', 'Pointe']);
    assert.equal(await texte(p, '#styloReglageSansRapides'), 'Vitesse et accélération ne sont pas essayées : avec cette marge du haut, aucune bande n’est à 85 mm au moins du bas de la feuille. Une marge du haut de 85 mm au plus les permet.');
    await page.locator('.test-stylo .bouton.principal').click();
    await ouverte(p, '#styloEnvoi');
    await p.click('#styloEnvoiConfirmer');
    await attendreAppel(p, 'stylo_envoyer');
    const g = (await appels(p, 'stylo_envoyer'))[0].texte;
    assert.ok(g.endsWith('\nM2022\n') && !/^M204 P(?!1500 )/m.test(g), 'ni vitesse ni accélération essayées');
    await p.waitForSelector('.numeros');
    await page.locator('.numero').nth(2).click();
    await page.getByRole('button', { name: 'Arrêter là' }).click();
    assert.match(await texte(p, '#msgPages'), /^Noir est réglé : 1 réglage sur 6\./);
    await p.context().close();
  });

  await essai('Réglage en cours (N4) : relu avec toutes ses réponses et rien à tracer, il le dit (pas « Marge du haut trop grande ») et « Arrêter là » les garde', async () => {
    const p = await ouvrir({ imprimante_etat: STYLO_FW });
    const page = p.locator('#styloPage');
    await p.click('#onglet-stylo');
    await ouvrirLesReglages(p);
    await p.locator('#styloPagesListe button', { hasText: 'Ma trousse' }).click();
    await page.getByRole('button', { name: 'Régler le stylo 1 : Noir' }).click();
    await p.evaluate(() => {
      const e = JSON.parse(localStorage.getItem('pf-stylo-essai'));
      e.reglage.reponses = { vitesse: 75, appui: 0.15, largeur: 0.4, levee: 2.5, acceleration: 4000, courbe: 0, attente: 25, ecriture: 8 };
      localStorage.setItem('pf-stylo-essai', JSON.stringify(e));
    });
    await recharger(p);
    await p.waitForFunction(() => document.querySelector('#styloTestTitre')?.textContent === 'Régler Noir');
    assert.equal(await texte(p, '.test-stylo .muet'), 'Toutes les réponses sont données : « Arrêter là » les met dans le stylo.');
    assert.equal(await p.locator('.test-stylo .message.ko').count(), 0);
    await page.getByRole('button', { name: 'Arrêter là' }).click();
    assert.match(await texte(p, '#msgPages'), /^Noir est réglé : 8 réglages sur 8\./);
    await p.context().close();
  });

  await essai('Réglage en cours (N3) : relu d’une mémoire abîmée, chaque valeur est ramenée dans les bornes de son test', async () => {
    const p = await ouvrir({ imprimante_etat: STYLO_FW, stylo_envoyer: { nom: 'stylo-Reglage_1_Noir.gcode', lance: true }, stylo_enregistrer: null, dialogue_enregistrer: '/Users/moi/n3.gcode' });
    const page = p.locator('#styloPage'), reglageDe = (g, nom) => (new RegExp(`^; reglage_${nom} = (.*)$`, 'm').exec(g) || [])[1];
    await importerSvg(p);
    await p.click('#styloFini');
    await ouvrirLesReglages(p);
    await p.locator('#styloPagesListe button', { hasText: 'Ma trousse' }).click();
    await page.getByRole('button', { name: 'Régler le stylo 1 : Noir' }).click();
    await page.locator('.test-stylo .bouton.principal').click();
    await ouverte(p, '#styloEnvoi');
    await p.click('#styloEnvoiConfirmer');
    await p.waitForSelector('.numeros');
    await page.locator('.numero').nth(3).click(); // Vitesse
    await p.waitForFunction(() => document.querySelector('#styloTestTitre')?.textContent.startsWith('Appui'));
    await page.locator('.numero').nth(4).click(); // Appui
    await p.waitForFunction(() => document.querySelector('#styloTestTitre')?.textContent.startsWith('Pointe'));
    // la mémoire abîmée : des réponses et des valeurs hors bornes
    await p.evaluate(() => {
      const e = JSON.parse(localStorage.getItem('pf-stylo-essai'));
      Object.assign(e.reglage.reponses, { vitesse: 1e9, appui: -50 });
      e.reglage.tests[2].valeurs = [-9, 0.4, 0.5, 0.6, 0.7, 99];
      localStorage.setItem('pf-stylo-essai', JSON.stringify(e));
    });
    await recharger(p);
    await p.waitForFunction(() => document.querySelector('#styloTestTitre')?.textContent.startsWith('Pointe'));
    assert.deepEqual([await page.locator('.numero').first().getAttribute('aria-label'), await page.locator('.numero').last().getAttribute('aria-label')], ['1 : 0,1 mm', '6 : 5 mm']);
    await page.getByRole('button', { name: 'Arrêter là' }).click();
    const g = await gcodeEnregistre(p);
    assert.deepEqual([reglageDe(g, 'stylo_1_vitesse_mm_s'), reglageDe(g, 'stylo_1_appui_mm')], ['350', '-0.20']);
    assert.ok(JSON.parse(await p.evaluate(() => localStorage.getItem('pf-stylo-profils'))).stylo[0].valeurs.vitesse <= 350, 'le profil aussi');
    await p.context().close();
  });

  await essai('Tester un stylo (S2) : une pointe large et un grand « trait minimal » n’effacent plus les essais ; la feuille part entière', async () => {
    const p = await ouvrir({ imprimante_etat: STYLO_FW, stylo_envoyer: { nom: 'stylo-Test_appui_Noir.gcode', lance: true } });
    const page = p.locator('#styloPage'), champ = (nom) => page.getByLabel(nom, { exact: true });
    await importerSvg(p);
    await p.click('#styloFini');
    await ouvrirLesReglages(p);
    await p.click('#styloNiveaux [data-niveau="expert"]');
    // pointe de 5 mm et trait minimal de 5 pointes : 25 mm, plus long que tous les traits de l'essai d'appui
    await p.locator('#styloPagesListe button', { hasText: 'Pointe et pression' }).click();
    await champ('Largeur de la pointe (mm)').fill('5');
    await p.locator('#styloPagesListe button', { hasText: 'Chemin' }).click();
    await champ('Ne pas tracer les traits plus courts que (fois la pointe)').fill('5');
    await p.locator('#styloPagesListe button', { hasText: 'Ma trousse' }).click();
    await page.getByRole('button', { name: 'Tester le stylo 1 : Noir' }).click();
    await page.locator('.test-carte', { hasText: 'Appui' }).click();
    await page.locator('.test-stylo .bouton.principal').click();
    await p.waitForSelector('#styloEnvoi[open]');
    await p.click('#styloEnvoiConfirmer');
    await attendreAppel(p, 'stylo_envoyer');
    const g = (await appels(p, 'stylo_envoyer'))[0].texte;
    assert.equal([...new Set([...g.matchAll(/^G1 Z(\S+)/gm)].map((m) => m[1]).filter((z) => z < 101))].length, 6, 'les six appuis');
    await p.context().close();
  });

  await essai('Mes profils (C8) : un réglage dont le nom est déjà pris par un autre profil crée « Noir 2 », jamais deux « Noir »', async () => {
    const p = await ouvrir({ imprimante_etat: STYLO_FW, stylo_envoyer: { nom: 'stylo-Reglage_1_Noir.gcode', lance: true } });
    const page = p.locator('#styloPage');
    await importerSvg(p);
    await p.click('#styloFini');
    await ouvrirLesReglages(p);
    // le stylo 2 (Rouge) enregistré sous le nom « Noir »
    await p.locator('#styloPagesListe button', { hasText: 'Pointe et pression' }).click();
    await p.selectOption('#styloPagesStylo', '1');
    await page.locator('.tete-famille .actions').getByText('Enregistrer sous…').click();
    await p.fill('.nom-profil input', 'Noir');
    await p.press('.nom-profil input', 'Enter');
    // le stylo 1 (Noir) réglé : son profil s'appelle « Noir 2 »
    await p.locator('#styloPagesListe button', { hasText: 'Ma trousse' }).click();
    await page.getByRole('button', { name: 'Régler le stylo 1 : Noir' }).click();
    await page.locator('.test-stylo .bouton.principal').click();
    await p.waitForSelector('#styloEnvoi[open]');
    await p.click('#styloEnvoiConfirmer');
    await p.waitForSelector('.numeros');
    await page.locator('.numero').nth(3).click();
    await page.getByRole('button', { name: 'Arrêter là' }).click();
    assert.match(await texte(p, '#msgPages'), /^Noir est réglé : 1 réglage sur 8\. Profil « Noir 2 » enregistré dans Mes profils\./, 'un seul réglage : au singulier');
    assert.deepEqual(await page.locator('#styloMesProfils li b').allTextContents(), ['Noir', 'Noir 2']);
    // le même stylo réglé encore : son profil (« Noir 2 », par l'id qu'il porte) est mis à jour, pas de « Noir 3 » (N2)
    await page.getByRole('button', { name: 'Régler le stylo 1 : Noir' }).click();
    await page.locator('.test-stylo .bouton.principal').click();
    await ouverte(p, '#styloEnvoi');
    await p.click('#styloEnvoiConfirmer');
    await attendreAppel(p, 'stylo_envoyer', 2);
    await p.waitForSelector('.numeros');
    await page.locator('.numero').nth(5).click();
    await page.getByRole('button', { name: 'Arrêter là' }).click();
    assert.match(await texte(p, '#msgPages'), /Profil « Noir 2 » mis à jour dans Mes profils\./);
    assert.deepEqual(await page.locator('#styloMesProfils li b').allTextContents(), ['Noir', 'Noir 2']);
    assert.equal(JSON.parse(await p.evaluate(() => localStorage.getItem('pf-stylo-profils'))).stylo[1].valeurs.vitesse, 300, 'le 6e essai autour de 100 mm/s');
    await p.context().close();
  });

  await essai('Mes profils (N7) : renommer ou dupliquer un profil ne marque pas le projet « modifié » ; Annuler les défait', async () => {
    const p = await ouvrir({ imprimante_etat: STYLO_FW, stylo_projet_enregistrer: null, dialogue_enregistrer: '/Users/moi/n7.pfstylo' });
    const page = p.locator('#styloPage'), modifie = () => p.locator('#styloProjetModifie').isVisible();
    await p.click('#onglet-stylo');
    await ouvrirLesReglages(p);
    await p.locator('#styloPagesListe button', { hasText: 'Pointe et pression' }).click();
    await page.locator('.tete-famille .actions').getByText('Enregistrer sous…').click();
    await p.fill('.nom-profil input', 'Mon feutre');
    await p.press('.nom-profil input', 'Enter');
    await menu(p, '#styloMenuProjet', '#styloProjetEnregistrer');
    await attendreAppel(p, 'stylo_projet_enregistrer');
    await p.waitForFunction(() => document.querySelector('#styloProjetModifie').hidden);
    await p.locator('#styloPagesListe button', { hasText: 'Ma trousse' }).click();
    await page.getByRole('button', { name: 'Renommer Mon feutre' }).click();
    await p.fill('.nom-profil input', 'Mon feutre bleu');
    await p.press('.nom-profil input', 'Enter');
    await page.getByRole('button', { name: 'Dupliquer Mon feutre bleu' }).click();
    assert.deepEqual(await page.locator('#styloMesProfils li b').allTextContents(), ['Mon feutre bleu', 'Mon feutre bleu (copie)']);
    assert.equal(await modifie(), false, 'le projet n’a pas changé');
    // Annuler : la copie s'en va, puis l'ancien nom revient
    await p.click('#styloAnnuler');
    assert.deepEqual(await page.locator('#styloMesProfils li b').allTextContents(), ['Mon feutre bleu']);
    await p.click('#styloAnnuler');
    assert.deepEqual(await page.locator('#styloMesProfils li b').allTextContents(), ['Mon feutre']);
    assert.equal(await modifie(), false);
    await p.context().close();
  });

  await essai('Mes profils (3.5) : un profil de stylo relu après un redémarrage garde ses ronds, son accélération, et sa vitesse de 350 mm/s à l’allure Soigné (C10)', async () => {
    const p = await ouvrir({ imprimante_etat: STYLO_FW });
    const page = p.locator('#styloPage'), champ = (nom) => page.getByLabel(nom, { exact: true });
    const RONDS = [['Accélération dans les courbes (mm/s²)', '450'], ['Couper les ronds après (°)', '720'], ['Couper les traits plus longs que (mm)', '90'], ['Accélération (mm/s²)', '4000']];
    const ouvrirVitesse = async () => {
      await p.click('#onglet-stylo');
      await ouvrirLesReglages(p);
      await p.click('#styloNiveaux [data-niveau="expert"]');
      await p.locator('#styloPagesListe button', { hasText: /^Vitesse$/ }).click();
    };
    await ouvrirVitesse();
    // l'allure Soigné (× 0,6), puis 350 mm/s : le profil garde 350 ÷ 0,6 ≈ 583 mm/s à l'allure Normal
    await p.locator('#styloPagesListe button', { hasText: /^Vitesses$/ }).click();
    await page.locator('[data-allure="soigne"]').click();
    await p.locator('#styloPagesListe button', { hasText: /^Vitesse$/ }).click();
    await champ('Tracé (mm/s)').fill('350');
    for (const [nom, v] of RONDS) await champ(nom).fill(v);
    await page.locator('.tete-famille .actions').getByText('Enregistrer sous…').click();
    await p.fill('.nom-profil input', 'Ma bille');
    await p.press('.nom-profil input', 'Enter');
    await recharger(p);
    await ouvrirVitesse();
    // le type d'origine, puis le profil relu : ses valeurs à lui, pas celles du Feutre fin
    await p.selectOption('#styloPageType', 'feutre_fin');
    assert.deepEqual([await champ(RONDS[0][0]).inputValue(), await champ(RONDS[3][0]).inputValue()], ['0', '1500']);
    await p.selectOption('#styloPageType', { label: 'Ma bille' });
    for (const [nom, v] of RONDS) assert.equal(await champ(nom).inputValue(), v, nom);
    assert.equal(await champ('Tracé (mm/s)').inputValue(), '350', 'pas coupée à 500 ÷ … : 300 mm/s');
    await p.context().close();
  });

  await essai('Atelier (A1) : trois zones à 1 280 px, poignées, replis, Préparer | Aperçu, curseurs, légende, retirer un stylo, profil supprimé, scène, projet', async () => {
    const p = await ouvrir({ imprimante_etat: STYLO_FW, stylo_enregistrer: null, stylo_projet_enregistrer: null, dialogue_enregistrer: '/Users/moi/atelier.pfstylo' });
    await importerSvg(p);
    // trois zones, et la barre du haut sur une seule ligne, dans la fenêtre d'origine (1 280 × 820)
    for (const s of ['#styloScene', '#styloPlan', '#styloPanneau']) assert.ok((await p.locator(s).boundingBox()).width >= 220, s);
    assert.ok((await p.locator('.atelier-haut').boundingBox()).height < 60, 'barre des outils sur une ligne');
    // la poignée de la scène : flèches, bornes (220 px → 45 % de la fenêtre), double-clic
    const pg = p.locator('#styloPoigneeScene');
    assert.deepEqual([await pg.getAttribute('role'), await pg.getAttribute('aria-valuenow')], ['separator', '250']);
    await pg.focus();
    await p.keyboard.press('ArrowRight');
    await p.keyboard.press('ArrowRight');
    assert.equal(await pg.getAttribute('aria-valuenow'), '282');
    assert.equal(Math.round((await p.locator('#styloScene').boundingBox()).width), 282);
    await p.keyboard.press('End');
    assert.equal(await pg.getAttribute('aria-valuenow'), '576');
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
    // sous 1 100 px, la scène se replie d'elle-même, et revient quand la fenêtre s'élargit
    await p.setViewportSize({ width: 860, height: 720 });
    await p.waitForFunction(() => document.querySelector('#styloScene').classList.contains('replie'));
    await p.setViewportSize({ width: 1100, height: 720 });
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
    await ouvrirLesReglages(p);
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
    // une carte de la bande des plateaux : un calcul qui arrive la refait ; un clic tombé pendant (appui sur l'ancienne carte,
    // relâché sur la nouvelle) ne choisit rien : redonné, jusqu'à ce que la carte soit la choisie
    const choisirPlateau = async (k) => {
      for (let n = 0; n < 3; n++) {
        await p.click(`#styloPlateauxListe .plateau-carte >> nth=${k}`);
        if (await p.waitForFunction((i) => document.querySelectorAll('#styloPlateauxListe .plateau-carte')[i]?.getAttribute('aria-current') === 'true', k, { timeout: 2000 }).then(() => true, () => false)) return;
      }
      assert.fail(`la carte du plateau ${k + 1} n’a pas été choisie`);
    };
    // la liste des objets une fois à jour (un changement de plateau, un déplacement la refont juste après le geste)
    const attendreNoms = async (attendu) => {
      await p.waitForFunction((a) => JSON.stringify([...document.querySelectorAll('#styloObjets .objet-nom')].map((x) => x.textContent)) === a, JSON.stringify(attendu), { timeout: 6000 }).catch(() => {});
      assert.deepEqual(await noms(), attendu);
    };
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
    await choisirPlateau(0);
    await attendreNoms(['deux.svg']);
    await menu(p, '#styloMenuAjouter', '#styloAjoutTexte');
    await p.fill('#styloTexte', 'Bonjour');
    await p.click('#styloFini');
    const ligne = p.locator('#styloObjets li').nth(0);
    await ligne.hover();
    await ligne.getByLabel(/^Plus d’actions sur/).click();
    await ligne.getByRole('menuitem', { name: 'Déplacer vers « Plateau 2 »' }).click();
    await attendreNoms(['deux.svg']);
    assert.match(await texte(p, '#msgDessin'), /^« Bonjour » est sur « Plateau 2 »\./);
    assert.equal(await p.locator('#styloArbre [data-plateau] .muet').nth(1).textContent(), '2');
    await p.locator('#msgDessin').getByText('Annuler').click();
    await attendreNoms(['Bonjour', 'deux.svg']);
    // glissé sur le nœud du plateau 2 dans la scène : il y va
    await p.evaluate(() => {
      const li = document.querySelector('#styloObjets li'), cible = document.querySelectorAll('#styloArbre .plateau-noeud')[1], d = new DataTransfer();
      const ev = (n, e) => e.dispatchEvent(new DragEvent(n, { dataTransfer: d, bubbles: true, cancelable: true }));
      ev('dragstart', li); ev('dragover', cible); ev('drop', cible); ev('dragend', li);
    });
    await attendreNoms(['deux.svg']);
    // copier le dessin (Cmd + C), le coller sur le plateau 2 (Cmd + V) : ses couleurs retrouvent les stylos du plateau
    await p.locator('#styloObjets .objet-nom').first().click();
    await p.focus('#styloFeuille');
    await p.keyboard.press('Meta+c');
    await choisirPlateau(1);
    await p.focus('#styloFeuille');
    await p.keyboard.press('Meta+v');
    await attendreNoms(['deux.svg', 'Bonjour', 'Merci']);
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
    await p.setViewportSize({ width: 1100, height: 720 });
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
    assert.ok(vu.deborde, 'trois cartes ne tiennent pas à 1 100 px');
    assert.deepEqual([vu.choisieEntiere, vu.plusVisible, vu.fondus], [true, true, ['fondu-g']], JSON.stringify(vu));
    await choisirPlateau(0);
    await p.waitForTimeout(100);
    vu = await bande();
    assert.deepEqual([vu.choisieEntiere, vu.plusVisible, vu.fondus], [true, true, ['fondu-d']], JSON.stringify(vu));
    await choisirPlateau(2);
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
    await ouverte(p, '#styloNouveau');
    await p.locator('#styloNouveauBases .test-carte').filter({ has: p.locator('b', { hasText: /^Feutre$/ }) }).click();
    await ouverte(p, '#styloQuestion');
    await p.locator('#styloQuestionBoutons').getByText('Plus tard').click();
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
    // du cadre (mm, y vers le haut) à l'écran : la feuille posée comme StyloEditeur.ajuster
    const ecran = async ([a, b]) => p.evaluate(([a, b]) => {
      const r = document.querySelector('#styloFeuille').getBoundingClientRect(), c = StyloGeo.cadre('portrait', StyloGeo.MARGES), m = r.width < 600 ? 12 : 24;
      const k = Math.min((r.width - 2 * m) / c.l, (r.height - 2 * m) / c.h), ox = (r.width - c.l * k) / 2, oy = (r.height + c.h * k) / 2;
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

  await essai('Raccourcis du ClickDeck : Cmd/Ctrl + 1 à 5 (onglets) ; Stylo : = − 0 (zoom), T (texte), Entrée (envoyer), aussi depuis un champ ; infobulles', async () => {
    const p = await ouvrir({ imprimante_etat: STYLO_FW, themes_bibliotheque: { themes: [], categories: [] } });
    const ouvert = () => p.evaluate(() => ['accueil', 'firmware', 'envoyer', 'themes', 'stylo', 'manuel', 'entretien', 'reglages'].filter((v) => !document.getElementById(v).hidden));
    await p.keyboard.press('Meta+Digit2');
    assert.deepEqual(await ouvert(), ['firmware']);
    await p.keyboard.press('Control+Digit3'); // Windows et Linux
    assert.deepEqual(await ouvert(), ['envoyer']);
    await p.keyboard.press('Meta+Shift+Digit4'); // Maj, que le ClickDeck ajoute pour un chiffre sur un clavier AZERTY
    assert.deepEqual(await ouvert(), ['themes']);
    // un clavier AZERTY sans Maj : la touche du 1 donne « & »
    await p.evaluate(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '&', code: 'Digit1', metaKey: true, bubbles: true })));
    assert.deepEqual(await ouvert(), ['accueil']);
    await p.keyboard.press('Digit5'); // sans Cmd ni Ctrl : rien
    assert.deepEqual(await ouvert(), ['accueil']);
    await p.keyboard.press('Meta+Digit5');
    assert.deepEqual(await ouvert(), ['stylo']);
    await importerSvg(p);
    await p.waitForFunction(() => document.querySelectorAll('#styloBilan li').length === 3);
    // le zoom, depuis un champ du panneau : la feuille change, puis « Ajuster » la remet telle qu'elle était
    const feuille = () => p.evaluate(() => document.querySelector('#styloFeuille').toDataURL());
    const ajustee = await feuille();
    await p.focus('#styloX');
    await p.keyboard.press('Meta+Equal');
    const plus = await feuille();
    assert.notEqual(plus, ajustee, 'zoom avant');
    await p.keyboard.press('Meta+Minus');
    await p.keyboard.press('Meta+Minus');
    assert.notEqual(await feuille(), plus, 'zoom arrière');
    await p.keyboard.press('Meta+Digit0');
    assert.equal(await feuille(), ajustee, 'ajusté');
    // depuis l'aperçu, le zoom ramène la feuille
    await vue(p, 'apercu');
    await p.keyboard.press('Meta+Equal');
    assert.ok(await p.locator('#styloVuePreparer').isVisible());
    // Cmd/Ctrl+T : un texte posé et choisi, son champ prêt à écrire
    await p.keyboard.press('Meta+t');
    await p.waitForFunction(() => document.querySelectorAll('#styloObjets li').length === 2);
    assert.equal(await p.evaluate(() => document.activeElement.id), 'styloTexte');
    // Cmd/Ctrl+Entrée, depuis ce champ : la fenêtre d'envoi de ce plateau ; donné une seconde fois, il ne l'accepte pas
    await p.keyboard.press('Meta+Enter');
    await p.waitForSelector('#styloEnvoi[open]');
    assert.equal(await texte(p, '#styloEnvoiTitre'), 'Envoyer ce plateau');
    await p.keyboard.press('Meta+Enter');
    await p.keyboard.press('Meta+Digit1'); // ni d'onglet changé sous la fenêtre
    await p.waitForTimeout(150);
    assert.ok(await p.locator('#styloEnvoi').evaluate((d) => d.open));
    assert.deepEqual(await ouvert(), ['stylo']);
    await p.click('#styloEnvoiAnnuler');
    assert.equal((await appels(p, 'stylo_envoyer')).length, 0, 'rien n’est parti');
    assert.deepEqual(await p.$$eval('header [data-vue]', (e) => e.map((b) => [b.dataset.vue, b.title.slice(-1)].join(' ')).sort()),
      ['accueil 1', 'entretien 7', 'envoyer 3', 'firmware 2', 'manuel 6', 'reglages 8', 'stylo 5', 'themes 4']);
    assert.deepEqual(await p.$$eval('#styloAjoutTexte, #styloZoomMoins, #styloZoomPlus, #styloAjuster, #styloEnvoyerPlateau', (e) => e.map((b) => b.title)),
      ['Cmd/Ctrl + T', 'Cmd/Ctrl + −', 'Cmd/Ctrl + =', 'Cmd/Ctrl + 0', 'Cmd/Ctrl + Entrée']);
    await p.context().close();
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
    await ouvrirLesReglages(p);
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
    // « Add a pen » (3.1) : en anglais aussi
    await p.click('#styloAjouter');
    await ouverte(p, '#styloNouveau');
    await p.locator('#styloNouveauBases .test-carte', { hasText: 'Other' }).click();
    const fenetre = await p.evaluate(() => { const d = document.querySelector('#styloNouveau'); return [d.innerText, ...[...d.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label'))].join('\n'); });
    assert.equal(fenetre.match(/[éèêàâçùûôîœ«»]|\b(le|la|les|du|des|une?|et|est|stylo|feutre|couleur|nom|autre|annuler)\b/gi), null, fenetre);
    await capture(p, 'stylo-ajouter-sombre-en');
    await p.locator('#styloNouveauBases .test-carte', { hasText: 'Ballpoint (Bic)' }).click();
    assert.equal(await texte(p, '#styloQuestionTitre'), 'Set up this pen now?');
    await ouverte(p, '#styloQuestion');
    await p.locator('#styloQuestionBoutons').getByText('Later').click();
    await p.context().close();
  });

  const PARC = [{ id: '1', nom: 'Atelier', groupe: 'Ferme', modele: 'gen2', adresse: '192.168.1.50' }, { id: '2', nom: 'Gauche', groupe: 'Ferme', modele: 'l', adresse: '192.168.1.51' }, { id: '3', nom: 'Seule', modele: 'plus', adresse: '192.168.1.52' }];
  await essai('Imprimantes : en ajouter une, la nommer, la grouper, dire ce qu’elle possède, la relier, en changer, la retirer', async () => {
    const p = await ouvrir({ parc: [{ id: '1', nom: 'Atelier', modele: 'plus', adresse: '192.168.1.50' }], dialogue_oui: true });
    await p.waitForFunction(() => /Impression|Au repos/.test(document.querySelector('#celle').textContent));
    assert.ok(await p.locator('#parc').isHidden(), 'une seule imprimante : pas de liste sur l’accueil');
    await p.click('#onglet-reglages');
    const taille = p.viewportSize();
    for (const width of [1300, 1920, 3440]) {
      await p.setViewportSize({ width, height: 900 });
      const [page, zone] = await p.evaluate(() => { const v = document.querySelector('#reglages'); return [v.firstElementChild.getBoundingClientRect().width, v.clientWidth]; });
      assert.ok(page > zone - 2, `la page prend toute la largeur à ${width} px : ${page} sur ${zone}`);
    }
    await p.setViewportSize(taille);
    const piece = (k) => p.locator(`#pieces [data-piece="${k}"] input`);
    await piece('filtre').check();
    assert.ok(!(await piece('essuie').isChecked()) && await piece('aeration').isChecked(), 'l’équipement d’usine de la CORE One+');
    await p.selectOption('#ficheModele', 'gen2');
    await piece('filtre').uncheck();
    assert.ok(await piece('essuie').isChecked() && await piece('aeration').isChecked(), 'celui de la Gen 2');
    await piece('aeration').uncheck();
    assert.ok(await p.locator('#pieces [data-piece="aeration"] button').isDisabled(), 'rien à montrer');
    await p.locator('#pieces [data-piece="essuie"] button').click();
    assert.match(await texte(p, '#pieces [data-piece="essuie"]'), /Il nettoie la buse/);
    await p.fill('#ficheGroupe', 'Ferme'); await p.press('#ficheGroupe', 'Tab');
    await p.click('#parcAjouter');
    await p.waitForFunction(() => document.querySelector('#ficheTitre')?.textContent === 'Imprimante 2' && !document.querySelector('#reglages').hidden);
    await p.fill('#ficheNom', 'Gauche'); await p.press('#ficheNom', 'Tab');
    await p.fill('#ficheGroupe', 'Ferme'); await p.press('#ficheGroupe', 'Tab');
    await p.selectOption('#ficheModele', 'l');
    await p.locator('#ficheBobine button').nth(1).click();
    assert.match(await texte(p, '#parcReglages'), /Ferme\s+Atelier\s+CORE One\+ Gen 2\s+192\.168\.1\.50\s+Gauche\s+CORE One L\s+Pas encore reliée\s+Choisie/);
    assert.equal(await p.inputValue('#modele'), 'coreonel', 'le firmware proposé suit le modèle');
    await p.fill('#adresse', '192.168.1.51'); await p.fill('#motDePasse', '123456');
    await p.click('#enregistrer');
    await p.waitForFunction(() => /192\.168\.1\.51/.test(document.querySelector('#parcReglages').textContent));
    // revenir à la première : sa fiche, telle qu'elle a été réglée
    await p.locator('#parcReglages .machine', { hasText: 'Atelier' }).click();
    await p.waitForFunction(() => document.querySelector('#ficheTitre')?.textContent === 'Atelier');
    assert.deepEqual([await p.inputValue('#ficheModele'), await piece('filtre').isChecked(), await piece('aeration').isChecked(), await p.inputValue('#ficheGroupe')], ['gen2', false, false, 'Ferme']);
    assert.equal(await p.inputValue('#modele'), 'coreone');
    await p.click('#ficheRetirer');
    await p.waitForFunction(() => document.querySelector('#ficheTitre')?.textContent === 'Gauche');
    assert.equal(await p.locator('#parcReglages .machine').count(), 1);
    await p.context().close();
  });

  await essai('Imprimantes : un G-code pour un groupe, demandé puis envoyé à chacune ; une imprimante seule ; un refus', async () => {
    const p = await ouvrir({ parc: PARC, dialogue_fichier: '/Users/moi/Benchy.bgcode', dialogue_oui: false, envoyer_fichier: { nom: 'Benchy.bgcode', lance: true } });
    await p.waitForFunction(() => document.querySelectorAll('#parc .machine').length === 3 && !/Lecture/.test(document.querySelector('#parc').textContent));
    await p.click('#onglet-envoyer');
    assert.deepEqual(await p.$$eval('#destination option', (e) => e.map((o) => o.textContent)), ['Atelier', 'Gauche', 'Seule', 'Groupe Ferme (2 imprimantes)', 'Toutes les imprimantes (3)']);
    assert.equal(await p.inputValue('#destination'), '1', 'l’imprimante choisie, d’office');
    await p.click('#choisirGcode');
    await p.waitForFunction(() => !document.querySelector('#envoyerGcode').disabled);
    await p.selectOption('#destination', 'gFerme');
    await p.click('#envoyerGcode');
    assert.match((await appels(p, 'dialog.ask'))[0], /sur 2 imprimantes \?\nAtelier, Gauche\n.*plateau est vide\.\nAttention/);
    assert.deepEqual(await appels(p, 'envoyer_fichier'), [], 'refusé : rien n’est parti');
    await changer(p, { dialogue_oui: true });
    await p.click('#envoyerGcode');
    await p.waitForFunction(() => /Gauche : c’est parti/.test(document.querySelector('#msgGcode').textContent));
    assert.deepEqual((await appels(p, 'envoyer_fichier')).map((a) => a.id), ['1', '2']);
    await p.selectOption('#destination', '3');
    await p.click('#envoyerGcode');
    await attendreAppel(p, 'envoyer_fichier', 3);
    assert.equal((await appels(p, 'envoyer_fichier'))[2].id, '3');
    await changer(p, { envoyer_fichier: { erreur: 'L’imprimante ne répond pas.' } });
    await p.selectOption('#destination', '*');
    await p.click('#envoyerGcode');
    await p.waitForFunction(() => /Seule : L’imprimante ne répond pas/.test(document.querySelector('#msgGcode').textContent));
    assert.equal((await appels(p, 'envoyer_fichier')).length, 6, 'un refus n’arrête pas les autres');
    await p.context().close();
  });

  await essai('Entretien : heures saisies, tâche faite puis annulée, échéance, rappel sur l’accueil ; chaque imprimante a les siennes', async () => {
    const p = await ouvrir({ parc: PARC });
    await p.click('#onglet-entretien');
    await p.click('#heuresNoter');
    assert.match(await texte(p, '#msgHeures'), /Saisissez/);
    await p.fill('#heures', '100'); await p.click('#heuresNoter');
    assert.match(await texte(p, '#heuresTexte'), /100 h pour Atelier/);
    await p.click('#taches [data-t="axes"]');
    assert.match(await texte(p, '#taches'), /Dans 200 h d’impression/);
    await p.fill('#heures', '305'); await p.click('#heuresNoter');
    assert.match(await texte(p, '#taches'), /À faire maintenant/);
    assert.ok(await p.$eval('#onglet-entretien', (e) => e.classList.contains('afaire')));
    await p.click('#frequence [data-v="300"]');
    assert.match(await texte(p, '#taches'), /Dans 95 h/);
    await p.click('#onglet-accueil');
    assert.match(await texte(p, '#rappel'), /Contrôler les axes X et Y[\s\S]*Dans 95 h[\s\S]*Ouvrir le guide/);
    await p.click('#rappel [data-guide]');
    assert.ok(await p.locator('#guide').isVisible());
    await p.click('#onglet-entretien');
    await p.click('#taches [data-t="axes"]'); // « Annuler » : fait il y a moins d'un jour
    assert.ok(!/Dans 95 h/.test(await texte(p, '#taches')));
    await p.click('#onglet-accueil');
    await p.locator('#parc .machine', { hasText: 'Gauche' }).click();
    await p.waitForFunction(() => document.querySelector('#eNom')?.textContent === 'Gauche');
    await p.click('#onglet-entretien');
    assert.match(await texte(p, '#heuresTexte'), /recopiez ici/);
    await p.context().close();
  });

  await essai('Vue 3D : l’imprimante tourne sous la souris, aussi avec « Réduire les animations »', async () => {
    const p = await ouvrir({});
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await p.reload();
    await p.waitForSelector('#accueil .v3d.on', { timeout: 20000 });
    const c = p.locator('#accueil .v3d canvas'), b = await c.boundingBox(), avant = await c.screenshot();
    await p.mouse.move(b.x + b.width * 0.3, b.y + b.height / 2);
    await p.mouse.down();
    await p.mouse.move(b.x + b.width * 0.7, b.y + b.height / 2, { steps: 4 });
    await p.waitForTimeout(400);
    assert.ok(!avant.equals(await c.screenshot()));
    await p.mouse.up();
    await p.context().close();
  });

  await essai('Manuel : tous les guides, dans les sept langues, sans image manquante ni débordement', async () => {
    const p = await ouvrir({});
    for (const l of ['fr', 'en', 'cs', 'de', 'es', 'it', 'pl']) {
      if (l !== 'fr') { await p.selectOption('#langue', l); await p.waitForFunction((x) => document.documentElement.lang === x, l); }
      const vu = await p.evaluate(async () => {
        const r = [];
        ouvrir('manuel');
        for (const g of MANUEL.guides) {
          ouvrirGuide(g.id);
          const v = document.querySelector('#manuel');
          await Promise.all([...v.querySelectorAll('img')].map((i) => { i.loading = 'eager'; return i.decode().catch(() => r.push(`${g.id} : ${i.src}`)); }));
          if (v.scrollWidth > v.clientWidth) r.push(`${g.id} : déborde`);
          if (!document.querySelector('#guide h1')?.textContent) r.push(`${g.id} : sans titre`);
        }
        return [MANUEL.guides.length, r];
      });
      assert.deepEqual(vu, [12, []], l);
    }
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
