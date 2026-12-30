/* OneDrop PrintForge : la navigation, l'état de l'imprimante, Firmware, Envoyer et le bandeau des mises à jour. Accueil,
   Manuel, Entretien et Réglages sont dans accueil.js, qui démarre l'application ; Thèmes et Stylo ont leur fichier.
   Tout ce qui touche l’imprimante, GitHub ou les disques passe par les commandes Rust (src-tauri/src).
   Les langues : le français est la source. L'anglais est dans les attributs data-en* de la page, dans L() et, pour le code
   Rust, dans tr! (commande « langue »). Les cinq autres (textes.js, par P()) couvrent la barre de gauche, Accueil, Manuel,
   Entretien et Réglages ; Envoyer, Firmware, Thèmes et Stylo y restent en anglais. */
const T = window.__TAURI__, invoke = T.core.invoke, $ = (s) => document.querySelector(s);
const memoire = {
  lire(k) { try { return localStorage.getItem(k); } catch { return null; } },
  ecrire(k, v) { try { localStorage.setItem(k, v); } catch {} }
};
/* ---------- Langue ---------- */
// Celle de l'ordinateur, ou celle choisie dans le menu ; une langue que le firmware n'a pas : l'anglais
const LANGUES = { fr: 'Français', en: 'English', cs: 'Čeština', de: 'Deutsch', es: 'Español', it: 'Italiano', pl: 'Polski' };
const langue = [memoire.lire('pf-langue'), (navigator.language || '').slice(0, 2).toLowerCase()].find((l) => l in LANGUES) || 'en';
const anglais = langue !== 'fr', textes = langue === 'en' ? {} : TEXTES[langue] || {};
const L = (fr, en) => (anglais ? en : fr);
// … et dans les sept langues, pour Accueil, Manuel, Entretien et Réglages : « {n} » est remplacé par valeurs.n
const P = (fr, en, valeurs = {}) => (anglais ? textes[fr] ?? en : fr).replace(/\{(\w+)\}/g, (tout, k) => valeurs[k] ?? tout);
const locale = { fr: 'fr-FR', en: 'en-GB', cs: 'cs-CZ', de: 'de-DE', es: 'es-ES', it: 'it-IT', pl: 'pl-PL' }[langue];
const cite = (t) => (anglais ? `“${t}”` : `« ${t} »`);
// Rien n'est écrit sur une clé USB sans un « oui » : le nom de la clé et ce qui y sera écrit (audit PF-04)
const accordCle = (question) => T.dialog.ask(question,
  { title: 'OneDrop PrintForge', kind: 'warning', okLabel: L('Écrire sur la clé', 'Write to the drive'), cancelLabel: L('Annuler', 'Cancel') });
const RIEN_ECRIT = L('Rien n’a été écrit sur la clé.', 'Nothing was written to the drive.');
// Android (téléphone, tablette, pliant) : pas de clé USB ni de câble vers le MMU (des lignes .android-seul le disent, à
// la place de ce qui est .ordinateur-seul), des fichiers choisis dans la page
const android = /Android/i.test(navigator.userAgent);
document.documentElement.classList.toggle('android', android);
// wry (la WebView d'Android) plante sur un « accept » fait d'extensions qu'Android ne connaît pas (.od3t, .stl, .3mf) :
// ces champs y prennent tout fichier, la page vérifie ce qu'elle reçoit
if (android) for (const i of document.querySelectorAll('input[type=file]')) if (!/image\//.test(i.accept)) i.removeAttribute('accept');
/* ---------- Fichiers sur Android ---------- */
// Un fichier choisi dans la page (le sélecteur du système ne rendrait qu'une adresse content:// sans son nom) ; null si
// l'on renonce (« cancel » : WebView 113 et plus ; sinon la promesse reste en attente, sans rien bloquer)
function choisirFichier() {
  return new Promise((ok) => {
    const i = Object.assign(document.createElement('input'), { type: 'file' });
    i.onchange = () => ok(i.files[0] || null);
    i.addEventListener('cancel', () => ok(null));
    i.click();
  });
}
// … copié par morceaux de 1 Mo dans le cache de l'application (lib.rs, fichier_recu), où les commandes le lisent comme
// un fichier de l'ordinateur : son chemin. En base64, que le navigateur fait lui-même (readAsDataURL) : sur Android, des
// octets passeraient en tableau JSON de nombres
const base64 = (morceau) => new Promise((ok, ko) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).slice(String(r.result).indexOf(',') + 1));
  r.onerror = () => ko(r.error);
  r.readAsDataURL(morceau);
});
async function recevoirFichier(f) {
  const MORCEAU = 1 << 20;
  let chemin = null;
  for (let debut = 0; chemin === null || debut < f.size; debut += MORCEAU)
    chemin = await invoke('fichier_recu', { nom: f.name, debut, octets: await base64(f.slice(debut, debut + MORCEAU)) });
  return chemin;
}
// L'endroit où enregistrer un fichier, ou null : le dialogue du système. Android y crée un fichier content:// (que les
// commandes écrivent par lib.rs, ecrire_adresse) ; il ne connaît ni .gcode ni .od3t : le type octet-stream garde le nom
const ouEnregistrer = (defaut, filtre) => T.dialog.save({ defaultPath: defaut,
  filters: [android ? { name: filtre.name, extensions: ['application/octet-stream'] } : filtre] });
// le nom à montrer d'un fichier enregistré : celui du chemin ; sur Android, l'adresse content:// n'en a pas, c'est celui proposé
const nomEnregistre = (chemin, propose) => (android ? propose : nomDe(chemin));
document.documentElement.lang = langue;
if (anglais) {
  const phrase = (e, t) => (e.closest('header, #accueil, #manuel, #entretien, #reglages') ? textes[t.replace(/\s+/g, ' ').trim()] : undefined);
  for (const e of document.querySelectorAll('[data-en]')) e.innerHTML = phrase(e, e.innerHTML) ?? e.dataset.en;
  for (const a of ['placeholder', 'title', 'aria-label'])
    for (const e of document.querySelectorAll(`[data-en-${a}]`)) e.setAttribute(a, phrase(e, e.getAttribute(a)) ?? e.getAttribute(`data-en-${a}`));
}
$('#langue').replaceChildren(...Object.entries(LANGUES).map(([k, nom]) => new Option(nom, k, k === langue, k === langue)));
$('#langue').onchange = async () => {
  const voulue = $('#langue').value;
  $('#langue').value = langue;
  if (!(await recharger())) return;
  memoire.ecrire('pf-langue', voulue);
  location.reload();
};
// La page va repartir (autre langue, autre imprimante) : jamais pendant une copie, un envoi ou un flash, dont elle perdrait
// le suivi ; l'onglet Stylo écrit d'abord sa sauvegarde
async function recharger() {
  if (occupe || flashMmu || operations) { avisRetour(P('Attendez la fin de l’opération en cours.', 'Wait for the current operation to finish.')); return false; }
  await globalThis.avantRechargement?.();
  return true;
}

function dire(e, texte, genre = '') { e.textContent = texte; e.className = 'message ' + genre; }
// Le moteur de calcul (moteur.js) ne démarre pas : les onglets Thèmes et Stylo le disent, les autres marchent
globalThis.moteurAbsent = (e) => {
  for (const m of ['#msgThemes', '#msgDessin']) dire($(m), L(`Le calcul des thèmes et du stylo n’a pas démarré. Fermez PrintForge, puis rouvrez-le ; si cela continue, mettez à jour ${android ? '« Android System WebView »' : 'votre ordinateur'}. (${e.message || e})`,
    `The theme and pen engine did not start. Close PrintForge, then open it again; if it keeps happening, update ${android ? '“Android System WebView”' : 'your computer'}. (${e.message || e})`), 'ko');
};
// les opérations qu'une sortie couperait (installation du firmware, envoi d'un fichier ou d'un thème, flash du MMU) :
// tant qu'il y en a une, la touche Retour d'Android ne ferme pas PrintForge
let operations = 0;
async function pendant(promesse) { operations++; try { return await promesse; } finally { operations--; } }
const visible = (vue) => !document.hidden && !$('#' + vue).hidden;
const nomDe = (chemin) => String(chemin).split(/[\\/]/).pop();
function duree(s) {
  if (s < 60) return `${Math.round(s)} s`;
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`;
}

/* ---------- Vues ---------- */
// dans l'ordre des raccourcis Cmd/Ctrl + 1 à 8 : les cinq premiers sont ceux des touches du ClickDeck, à ne pas changer
const VUES = ['accueil', 'firmware', 'envoyer', 'themes', 'stylo', 'manuel', 'entretien', 'reglages'];
const menuPlus = (ouvert) => { $('header').classList.toggle('ouvert', ouvert); $('#ongletPlus').setAttribute('aria-expanded', String(ouvert)); };
$('#ongletPlus').onclick = () => menuPlus(!$('header').classList.contains('ouvert'));
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('header')) menuPlus(false); });
function ouvrir(vue) {
  for (const b of document.querySelectorAll('[data-vue]')) { if (b.dataset.vue === vue) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  for (const v of VUES) $('#' + v).hidden = v !== vue;
  menuPlus(false);
  memoire.ecrire('pf-vue', vue);
  lireEtat();
  montrerVue(vue); // accueil.js
  // themes.js, chargé après ce fichier, lit sa bibliothèque à l'ouverture de l'onglet (et à son chargement s'il est ouvert)
  if (vue === 'themes' && typeof ouvrirThemes === 'function') ouvrirThemes();
  // Une nouvelle version a pu sortir depuis l'ouverture de l'application : liste relue si elle a plus de 5 min
  if (vue === 'firmware' && Date.now() - versionsLues > 5 * 60e3) actualiserVersions();
}
// un bouton de n'importe quelle page qui mène à une autre, ou à un guide ; un lien vers Internet s'ouvre dans le navigateur
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-vue], [data-ouvrir], [data-guide], a[href^="http"]');
  if (!b) return;
  if (b.dataset.guide) ouvrirGuide(b.dataset.guide);
  else if (b.href) { e.preventDefault(); T.opener.openUrl(b.href).catch(() => {}); }
  else { if (b.dataset.ouvrir === 'manuel') fermerGuide(); ouvrir(b.dataset.vue || b.dataset.ouvrir); if (b.dataset.vue === 'manuel') fermerGuide(); }
});
// le clavier du téléphone s'ouvre et raccourcit la page : le champ qu'on écrit reste en vue
addEventListener('resize', () => { const e = document.activeElement; if (e?.matches('input, textarea')) e.scrollIntoView({ block: 'nearest' }); });
// Cmd/Ctrl + 1 à 8 : les vues (des touches du ClickDeck envoient les cinq premiers). La place de la touche et non son
// caractère : sur un clavier AZERTY, le 1 donne « & », et Maj peut venir avec.
document.addEventListener('keydown', (e) => {
  const n = /^(?:Digit|Numpad)([1-8])$/.exec(e.code)?.[1];
  if (!n || !(e.metaKey || e.ctrlKey) || e.altKey || document.querySelector('dialog[open]')) return;
  e.preventDefault();
  if (!$('#onglet-' + VUES[n - 1]).hidden) ouvrir(VUES[n - 1]);
});

for (const b of document.querySelectorAll('[data-lien]'))
  b.onclick = async () => {
    try { await T.opener.openUrl(b.dataset.lien); }
    catch { b.textContent = b.dataset.lien; }  // le lien qui ne s'ouvre pas montre son adresse, pour la recopier
  };

/* ---------- L'état de l'imprimante ---------- */
const ETATS = { IDLE: P('Au repos', 'Idle'), READY: P('Prête', 'Ready'), BUSY: P('Occupée', 'Busy'),
  PRINTING: P('Impression en cours', 'Printing'), PAUSED: P('En pause', 'Paused'), FINISHED: P('Impression terminée', 'Print finished'),
  STOPPED: P('Impression arrêtée', 'Print stopped'), ERROR: P('En erreur', 'Error'), ATTENTION: P('Attend une action sur son écran', 'Waiting for an action on its screen') };
const degres = (mesure, cible) =>
  `${Number(mesure ?? 0).toLocaleString(locale, { maximumFractionDigits: 1 })} °C` + (cible ? ` → ${Math.round(cible)} °C` : '');

const avancement = (j) => `${Math.round(j.progress ?? 0)}${L(' %', '%')}` + (j.time_remaining != null ? P(', encore {d}', ', {d} left', { d: duree(j.time_remaining) }) : '');
let reliee = false, adresseReliee = '', annonce = '';
async function lireConfig(remplir) {
  const c = await invoke('imprimante_config');
  if (remplir) $('#adresse').value = c.adresse;
  adresseReliee = c.adresse;
  // la clé gardée ne vaut que pour l'adresse enregistrée : une autre adresse demande le code ou le mot de passe
  $('#motDePasse').placeholder = c.motDePasse ? P('Enregistré pour cette adresse (laissez vide)', 'Saved for this address (leave empty)') : '';
  reliee = !!c.adresse;
  $('#sansImprimante').hidden = $('#allerRelier').hidden = reliee;
  $('#allerEnvoyer').hidden = !reliee;
  montrerStylo();
  if (remplir) $('#aideRelier').open = !reliee;
}

// État relu toutes les 4 s quand l'accueil est affiché ; sur une autre page, toutes les 30 s (barre de gauche, heures d'impression).
let lecture = false, etatLu = 0;
async function lireEtat() {
  if (!reliee || lecture || document.hidden || (!visible('accueil') && Date.now() - etatLu < 30e3)) return;
  lecture = true; etatLu = Date.now();
  try {
    const { version: v, statut: s, adresse } = await invoke('imprimante_etat');
    // l'imprimante a changé d'adresse et PrintForge l'a retrouvée (même adresse matérielle) : dit une fois, gardé affiché
    if (adresse && adresse !== adresseReliee) {
      if (adresseReliee) annonce = P('Imprimante retrouvée à {a}.', 'Printer found again at {a}.', { a: adresse });
      adresseReliee = $('#adresse').value = adresse;
    }
    if (!memoire.lire(cleModele())) choisirModele(v.modele); // sinon, le modèle choisi à la main reste
    const p = s.printer || {}, j = s.job;
    etatRecu(v, s); // accueil.js : son nom, son modèle, les heures d'impression
    $('#eFirmware').textContent = v.firmware || '?';
    $('#eEtat').textContent = ETATS[p.state] || p.state || '?';
    $('#eBuse').textContent = degres(p.temp_nozzle, p.target_nozzle);
    $('#ePlateau').textContent = degres(p.temp_bed, p.target_bed);
    $('.travail').hidden = !j;
    if (j) {
      $('#jauge').style.setProperty('--p', (j.progress ?? 0) / 100);
      $('#eTravail').textContent = avancement(j);
    }
    $('#etat').hidden = false;
    $('#chercherEncore').hidden = true;
    dire($('#msgEtat'), annonce, annonce ? 'ok' : '');
    lireErreur(v.firmware);
  } catch (e) {
    dire($('#msgEtat'), String(e), 'ko');
    etatPerdu(); // accueil.js
    // pas retrouvée toute seule : l'utilisateur relance la recherche quand l'imprimante est allumée
    $('#chercherEncore').hidden = !String(e).includes(L('Chercher encore', 'Search again'));
  } finally { lecture = false; }
}
setInterval(lireEtat, 4000);
$('#chercherEncore').onclick = async (ev) => {
  ev.target.disabled = true;
  dire($('#msgEtat'), P('Recherche de l’imprimante sur le réseau…', 'Searching the network for the printer…'));
  try { await invoke('imprimante_retrouver'); await lireEtat(); }
  catch (e) { dire($('#msgEtat'), String(e), 'ko'); }
  finally { ev.target.disabled = false; }
};

$('#chercher').onclick = async (ev) => {
  const m = $('#msgChercher');
  ev.target.disabled = true; dire(m, P('Recherche sur le réseau…', 'Searching the network…')); $('#trouvees').replaceChildren();
  try {
    const { imprimantes: liste, ordinateur } = await invoke('imprimantes_chercher');
    // les réseaux de l'ordinateur (192.168.1.x) : l'utilisateur les compare à l'adresse affichée par l'imprimante
    const reseaux = ordinateur.map((ip) => ip.replace(/\.\d+$/, '.x')).join(L(' et ', ' and '));
    const verifier = android ? L(' Vérifiez aussi que PrusaLink est activé sur l’imprimante (Réglages › Réseau › PrusaLink) et que ce téléphone est sur le Wi-Fi de la maison, pas sur le réseau mobile.',
      ' Also check that PrusaLink is enabled on the printer (Settings › Network › PrusaLink) and that this phone is on the home Wi-Fi, not on mobile data.')
      : L(' Vérifiez aussi que PrusaLink est activé sur l’imprimante (Réglages › Réseau › PrusaLink) et, sur Mac, que OneDrop PrintForge est autorisé dans Réglages Système › Confidentialité et sécurité › Réseau local.',
      ' Also check that PrusaLink is enabled on the printer (Settings › Network › PrusaLink) and, on Mac, that OneDrop PrintForge is allowed in System Settings › Privacy & Security › Local Network.');
    dire(m, liste.length ? P('Choisissez votre imprimante, puis saisissez son mot de passe.', 'Choose your printer, then enter its code or password.')
      : !reseaux ? L('Aucune imprimante trouvée : cet ordinateur n’est relié à aucun réseau local (Wi-Fi ou câble).', 'No printer found: this computer is not connected to any local network (Wi-Fi or cable).')
      : L(`Aucune imprimante trouvée. Cet ordinateur est sur le réseau ${reseaux} : l’adresse de l’imprimante, sur son écran dans Réglages › Réseau, doit commencer pareil. Sinon, ils sont sur deux réseaux différents : reliez-les à la même box, ou saisissez l’adresse de l’imprimante ci-dessous.`,
        `No printer found. This computer is on the ${reseaux} network: the printer’s address, on its screen in Settings › Network, must start the same way. Otherwise they are on two different networks: connect them to the same router, or enter the printer’s address below.`) + verifier);
    if (!liste.length) $('#adresse').focus();
    $('#trouvees').replaceChildren(...liste.map((t) => {
      const b = document.createElement('button');
      b.className = 'bouton'; b.textContent = `${t.nom} (${t.adresse})`;
      b.onclick = () => { $('#adresse').value = t.adresse; $('#motDePasse').focus(); };
      return b;
    }));
  } catch (e) { dire(m, String(e), 'ko'); }
  finally { ev.target.disabled = false; }
};

$('#enregistrer').onclick = async (ev) => {
  const m = $('#msgRelier');
  ev.target.disabled = true; dire(m, P('Connexion à l’imprimante…', 'Connecting to the printer…'));
  try {
    const v = await invoke('imprimante_enregistrer', { adresse: $('#adresse').value, motDePasse: $('#motDePasse').value });
    $('#motDePasse').value = '';
    annonce = '';
    choisirModele(v.modele); // la liste des firmwares passe à cette imprimante
    await lireParc(); // accueil.js : son adresse, dans la liste
    dire(m, P('Imprimante reliée : ', 'Printer linked: ') + `${v.hostname || 'CORE One'}, firmware ${v.firmware || '?'}.`, 'ok');
  } catch (e) { dire(m, String(e), 'ko'); }
  finally { ev.target.disabled = false; await lireConfig(false); lireEtat(); }
};

/* ---------- Erreurs de l'imprimante ---------- */
// La dernière erreur gardée par le firmware OneDrop3D (erreurs.rs) : lue avec l'état. Le rapport
// est montré en entier avant de partir, sauf si l'envoi automatique a été choisi.
const REDEMARRER = L('Redémarrez l’imprimante. Si l’erreur revient, envoyez le rapport et installez la dernière version (page Firmware).',
  'Restart the printer. If the error comes back, send the report and install the latest version (Firmware page).');
// les codes du firmware OneDrop3D (doc/od3d/ERREURS.md) ; les autres sont ceux de Prusa
const ERREURS = {
  60901: L('Le firmware a planté, dans une fonction OneDrop3D.', 'The firmware crashed, in a OneDrop3D feature.'),
  60902: L('Le firmware a planté, dans une partie écrite par Prusa.', 'The firmware crashed, in a part written by Prusa.'),
  60903: L('Le firmware a planté : le processeur a reçu un ordre impossible.', 'The firmware crashed: the processor was given an impossible instruction.'),
  60904: L('Le firmware s’est bloqué, et l’imprimante s’est arrêtée par sécurité.', 'The firmware froze, and the printer stopped for safety.'),
  60905: L('Le firmware a planté : une de ses tâches a manqué de place.', 'The firmware crashed: one of its tasks ran out of space.'),
  60906: L('Le firmware a planté : il n’avait plus de mémoire libre.', 'The firmware crashed: it had no free memory left.'),
  60907: L('Le firmware a arrêté l’imprimante par sécurité.', 'The firmware stopped the printer for safety.')
};
const CHAMPS_RAPPORT = { code: 'Code', type: 'Type', titre: L('Endroit ou titre', 'Place or title'), message: 'Message', version: 'Firmware',
  modele: L('Imprimante', 'Printer'), date: 'Date', printforge: 'PrintForge', systeme: L('Système', 'System') };
const texteRapport = (r) => Object.entries(CHAMPS_RAPPORT).filter(([c]) => r[c]).map(([c, nom]) => `${nom}${L(' :', ':')} ${r[c]}`).join('\n');
// pf-rapports : '' jamais demandé, 'non' demander à chaque fois, 'oui' envoyer sans demander ; pf-erreur : la dernière réglée, par imprimante
const envoiAuto = () => memoire.lire('pf-rapports') === 'oui';
function choisirEnvoi(auto) { memoire.ecrire('pf-rapports', auto ? 'oui' : 'non'); $('#rapportsAuto').checked = auto; }
$('#rapportsAuto').checked = envoiAuto();
$('#rapportsAuto').onchange = (ev) => choisirEnvoi(ev.target.checked);

let erreur = null, erreurEnvoyee = false, lectureErreur = false, sansErreurs = null;
async function lireErreur(firmware) {
  if (!reliee || lectureErreur || (firmware && firmware === sansErreurs)) return;
  lectureErreur = true;
  try {
    const e = await invoke('erreur_lire', { vue: erreur?.id || memoire.lire(deImprimante('pf-erreur')) || '' });
    if (e?.inconnu) sansErreurs = firmware; // un firmware qui ne les donne pas : plus demandé, jusqu'à sa mise à jour
    else if (e) montrerErreur(e);
  } catch { /* l'imprimante ne répond pas : l'état le dit déjà */ }
  finally { lectureErreur = false; }
}
function montrerErreur(e) {
  erreur = e; erreurEnvoyee = false;
  if (e.rapport.date) e.rapport.date = new Date(e.rapport.date * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  const { code = '', titre = '' } = e.rapport;
  $('#erreurTitre').textContent = L(`L’imprimante a eu une erreur${code && ` : ${code}`}`, `The printer had an error${code && `: ${code}`}`);
  $('#erreurQuoi').textContent = ERREURS[code] || titre;
  $('#erreurFaire').textContent = ERREURS[code] || !code ? REDEMARRER : L(`Suivez l’aide de Prusa : prusa.io/${code}`, `Follow Prusa’s help: prusa.io/${code}`);
  $('#erreurEnvoyer').hidden = false;
  dire($('#erreurMessage'), '');
  $('#erreur').hidden = false;
  if (envoiAuto()) envoyerRapport();
  // la toute première fois, le rapport se montre de lui-même ; ensuite, par « Envoyer le rapport »
  else if (!memoire.lire('pf-rapports') && !operations && !document.querySelector('dialog[open]')) demanderEnvoi();
}
function demanderEnvoi() {
  $('#rapportTexte').textContent = texteRapport(erreur.rapport);
  $('#rapport').showModal();
}
async function envoyerRapport() {
  const { id, rapport } = erreur, m = $('#erreurMessage');
  $('#erreurEnvoyer').disabled = true; dire(m, L('Envoi du rapport…', 'Sending the report…'));
  try {
    await invoke('erreur_envoyer', { rapport });
    memoire.ecrire(deImprimante('pf-erreur'), id);
    erreurEnvoyee = true; $('#erreurEnvoyer').hidden = true;
    dire(m, L('Le rapport est envoyé. Merci !', 'The report is sent. Thank you!'), 'ok');
  } catch (e) { dire(m, String(e), 'ko'); }
  finally { $('#erreurEnvoyer').disabled = false; }
}
$('#erreurEnvoyer').onclick = demanderEnvoi;
// accepté une fois : les suivants partent seuls, ce que la fenêtre dit ; la case de Réglages l'arrête
$('#rapportEnvoyer').onclick = () => { choisirEnvoi(true); $('#rapport').close(); envoyerRapport(); };
$('#rapportNon').onclick = () => { choisirEnvoi(envoiAuto()); memoire.ecrire(deImprimante('pf-erreur'), erreur.id); $('#rapport').close(); };
$('#erreurCopier').onclick = async () => {
  try { await navigator.clipboard.writeText(texteRapport(erreur.rapport)); dire($('#erreurMessage'), L('Le rapport est copié.', 'The report is copied.'), 'ok'); }
  catch { dire($('#erreurMessage'), texteRapport(erreur.rapport)); } // pas de presse-papiers : le texte, à sélectionner
};
// Fermée, elle ne revient plus ; mais un envoi automatique qui a échoué sera refait au prochain lancement
$('#erreurFermer').onclick = () => { $('#erreur').hidden = true; if (erreurEnvoyee || !envoiAuto()) memoire.ecrire(deImprimante('pf-erreur'), erreur.id); };

/* ---------- Firmware ---------- */
// Les versions de l'imprimante ou du MMU dans leur liste : les nôtres, puis les officielles.
let versions = [], versionsMmu = [];
// « Autoriser les versions bêta » (firmwares de l'imprimante et du MMU, nôtres et officiels) : gardé sur cet ordinateur,
// décoché au départ ; une bêta n'est alors jamais proposée
const betaPermise = () => $('#firmwareBeta').checked;
// garder : pour l'imprimante, les versions du modèle choisi ; pour le MMU, toutes
function remplir(liste, lues, garder = () => true) {
  liste.replaceChildren(...[['OneDrop3D', 'PrintForge OS'], ['Prusa', L('Officiel Prusa', 'Official Prusa')]].map(([source, titre]) => {
    const groupe = document.createElement('optgroup');
    groupe.label = titre;
    lues.forEach((v, i) => { if (v.source === source && garder(v) && (!v.beta || betaPermise())) groupe.append(new Option(v.version + (v.beta ? L(' (bêta)', ' (beta)') : ''), i)); });
    return groupe;
  }).filter((g) => g.children.length));
}
async function lireVersions(commande, liste, m, pour, garder) {
  let lues;
  try { lues = await invoke(commande); }
  catch (e) {
    liste.replaceChildren(new Option(L('Versions illisibles', 'Unreadable versions')));
    dire(m, L(`Impossible de lire les versions sur GitHub : ${e}`, `Could not read the versions on GitHub: ${e}`), 'ko');
    return [];
  }
  remplir(liste, lues, garder);
  if (!lues.length) dire(m, L(`Aucune version n’est publiée pour ${pour}.`, `No version is published for ${pour}.`), 'ko');
  return lues;
}
const versionChoisie = () => versions[$('#version').value];

// Imprimante : chaque modèle a son firmware. Le choix est gardé ; l'imprimante qu'on relie le remplace.
const modeles = [...$('#modele').options].map((o) => o.value);
const duModele = (v) => v.modele === $('#modele').value;
// Les versions du modèle choisi, sans relire GitHub, ou pourquoi il n'y en a pas
function afficherModele(lue = '') {
  if (!versions.length) return;
  remplir($('#version'), versions, duModele);
  const nom = $('#modele').selectedOptions[0].textContent;
  if ($('#version').options.length) dire($('#msgVersions'), lue);
  else if (!betaPermise() && versions.some((v) => v.beta && duModele(v))) dire($('#msgVersions'), L(`Seules des versions bêta sont publiées pour la ${nom} : cochez « Autoriser les versions bêta ».`, `Only beta versions are published for the ${nom}: check “Allow beta versions”.`), 'ko');
  else dire($('#msgVersions'), L(`Aucune version n’est publiée pour la ${nom}.`, `No version is published for the ${nom}.`), 'ko');
}
// le choix est gardé pour chaque imprimante (la première garde la clé des versions d'avant)
const cleModele = () => (parc.active === '1' ? 'pf-modele' : `pf-modele-${parc.active}`);
function choisirModele(m) {
  if (!modeles.includes(m) || m === $('#modele').value) return;
  $('#modele').value = m;
  memoire.ecrire(cleModele(), m);
  afficherModele();
  montrerStylo();
}
// L'onglet Stylo : CORE One seulement (la base et le porte-stylo sont faits pour elle)
function montrerStylo() {
  $('#onglet-stylo').hidden = $('#modele').value !== 'coreone';
  $('#allerStylo').hidden = $('#onglet-stylo').hidden || !reliee;
  if ($('#onglet-stylo').hidden && !$('#stylo').hidden) ouvrir('accueil');
}
function relireModele() { // au démarrage, une fois l'imprimante choisie connue (accueil.js)
  $('#modele').value = modeles.includes(memoire.lire(cleModele())) ? memoire.lire(cleModele()) : 'coreone';
  montrerStylo();
}
$('#modele').onchange = () => { memoire.ecrire(cleModele(), $('#modele').value); afficherModele(); montrerStylo(); };

// Les deux listes relues ensemble (bouton « Actualiser la liste », ou onglet ouvert après 5 min) ; jamais pendant une
// copie ou un flash, qui gardent la version choisie au départ
let versionsLues = 0;
async function actualiserVersions() {
  if (occupe || flashMmu) return;
  versionsLues = Date.now();
  const boutons = [$('#actualiserVersions'), $('#actualiserMmu')];
  for (const b of boutons) b.disabled = true;
  dire($('#msgVersions'), ''); dire($('#msgMmu'), '');
  [versions, versionsMmu] = await Promise.all([
    lireVersions('firmware_versions', $('#version'), $('#msgVersions'), L('la CORE One', 'the CORE One'), duModele),
    lireVersions('mmu_versions', $('#versionMmu'), $('#msgMmu'), L('le MMU3', 'the MMU3')),
  ]);
  for (const b of boutons) b.disabled = false;
  const heure = new Date().toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const lue = L(`Liste lue à ${heure}.`, `List read at ${heure}.`);
  afficherModele(lue);
  if (versionsMmu.length) dire($('#msgMmu'), lue);
}
$('#actualiserVersions').onclick = actualiserVersions;
$('#firmwareBeta').checked = memoire.lire('pf-fw-beta') === 'oui';
$('#firmwareBeta').onchange = () => {
  memoire.ecrire('pf-fw-beta', $('#firmwareBeta').checked ? 'oui' : 'non');
  afficherModele(); // les listes déjà lues, sans relire GitHub
  if (versionsMmu.length) remplir($('#versionMmu'), versionsMmu);
};
$('#actualiserMmu').onclick = actualiserVersions;

let occupe = false;
// `ou` : la version, le message et le bouton ; ceux de la page Firmware, ou ceux du guide d'installation (accueil.js)
const pageFirmware = { version: () => versionChoisie(), message: $('#msgCle'), texte: $('#cle'), bouton: $('#copier') };
async function copier(cle, ou = pageFirmware) {
  const v = ou.version(), m = ou.message;
  if (!v) return dire(m, L('Les versions ne sont pas encore lues : rebranchez la clé dans un instant.', 'The versions are not read yet: plug the drive in again in a moment.'), 'ko');
  occupe = true; ou.bouton.disabled = true;
  const oui = await accordCle(L(`Écrire le firmware ${v.version} sur la clé ${cite(cle.nom)} ?\nLes autres fichiers .bbf de la clé seront effacés.\nPuis la clé sera éjectée.`,
    `Write firmware ${v.version} to the drive ${cite(cle.nom)}?\nThe drive’s other .bbf files will be deleted.\nThen the drive will be ejected.`));
  if (!oui) { occupe = false; ou.bouton.disabled = false; return dire(m, RIEN_ECRIT); }
  dire(m, L(`Téléchargement de ${v.version} sur ${cite(cle.nom)}…`, `Downloading ${v.version} to ${cite(cle.nom)}…`));
  try {
    const r = await invoke('firmware_copier', { cle: cle.chemin, version: v });
    dire(m, v.version + (r.ejectee ? L(' est sur la clé, qui est éjectée : branchez-la sur l’imprimante.', ' is on the drive, which is ejected: plug it into the printer.')
      : r.ejectee === false ? L(' est sur la clé, mais elle n’a pas pu être éjectée : éjectez-la avant de la retirer.', ' is on the drive, but it could not be ejected: eject it before removing it.')
      : L(' est sur la clé : éjectez-la (« Retirer le périphérique en toute sécurité »), puis branchez-la sur l’imprimante.', ' is on the drive: eject it (“Safely Remove Hardware”), then plug it into the printer.')), 'ok');
  } catch (e) { dire(m, String(e), 'ko'); }
  finally { occupe = false; ou.bouton.disabled = false; }
}

// Une clé branchée pendant que la vue est affichée est préparée tout de suite ; une clé déjà là attend le bouton.
let connues = null;
async function surveiller() {
  const ou = visible('firmware') ? pageFirmware : guideCle(); // accueil.js : le guide d'installation ouvert, ou null
  if (android || !ou) { connues = null; return; }
  if (occupe) return;
  let cles;
  try { cles = await invoke('firmware_cles'); } catch { return; }
  const nouvelle = connues && cles.find((c) => !connues.includes(c.chemin));
  connues = cles.map((c) => c.chemin);
  const cle = nouvelle || cles[0];
  ou.texte.textContent = !cle ? L('Branchez une clé USB.', 'Plug in a USB drive.')
    : cle.probleme ? L(`La clé ${cite(cle.nom)} ne convient pas : ${cle.probleme}. Reformatez-la (voir plus bas).`, `The drive ${cite(cle.nom)} won’t do: ${cle.probleme}. Reformat it (see below).`)
    : L(`Clé ${cite(cle.nom)} branchée.`, `Drive ${cite(cle.nom)} plugged in.`);
  ou.bouton.hidden = !cle || !!cle.probleme;
  ou.bouton.onclick = () => copier(cle, ou);
  if (nouvelle) { dire(ou.message, ''); if (!nouvelle.probleme) copier(nouvelle, ou); }
}
setInterval(surveiller, 2000);

$('#reseau').onclick = async (ev) => {
  const v = versionChoisie(), m = $('#msgReseau');
  if (!v) return dire(m, L('Les versions ne sont pas encore lues.', 'The versions are not read yet.'), 'ko');
  const oui = await T.dialog.ask(L(`Installer ${v.version} par le réseau ? L’imprimante va redémarrer pour l’installer : ne l’éteignez pas pendant l’installation.`,
    `Install ${v.version} over the network? The printer will restart to install it: don’t turn it off during the installation.`),
    { title: 'OneDrop PrintForge', kind: 'warning', okLabel: L('Installer', 'Install'), cancelLabel: L('Annuler', 'Cancel') });
  if (!oui) return;
  ev.target.disabled = true; dire(m, L(`Envoi de ${v.version} à l’imprimante, puis installation : jusqu’à quelques minutes…`, `Sending ${v.version} to the printer, then installing: up to a few minutes…`));
  try {
    const r = await pendant(invoke('firmware_reseau', { version: v }));
    dire(m, L(`Installé : l’imprimante a maintenant le firmware ${r.firmware}.`, `Installed: the printer now has firmware ${r.firmware}.`), 'ok');
  } catch (e) { dire(m, String(e), 'ko'); }
  finally { ev.target.disabled = false; }
};

/* ---------- MMU3 ---------- */
const ETATS_MMU = anglais
  ? { absent: 'No MMU seen. If it is connected, “Install on the MMU” will ask you to press its reset button.', firmware: 'MMU3 connected.',
    chargeur: 'MMU3 connected, in its update mode.', plusieurs: 'Several MMUs are connected: keep only one.' }
  : { absent: 'Aucun MMU vu. S’il est relié, « Installer sur le MMU » vous demandera d’appuyer sur son bouton reset.', firmware: 'MMU3 relié.',
    chargeur: 'MMU3 relié, dans son mode de mise à jour.', plusieurs: 'Plusieurs MMU sont reliés : n’en gardez qu’un.' };
let flashMmu = false;
async function surveillerMmu() {
  if (android || !visible('firmware') || flashMmu) return;
  let etat;
  try { etat = await invoke('mmu_detecter'); } catch { return; }
  $('#mmu').textContent = ETATS_MMU[etat];
  $('#flasherMmu').hidden = etat === 'plusieurs'; // sans MMU vu aussi : mode de secours par le bouton reset
}
setInterval(surveillerMmu, 2000);

$('#flasherMmu').onclick = async (ev) => {
  const v = versionsMmu[$('#versionMmu').value], m = $('#msgMmu'), barre = $('#progresMmu');
  if (!v) return dire(m, L('Les versions ne sont pas encore lues.', 'The versions are not read yet.'), 'ko');
  const oui = await T.dialog.ask(L(`Installer ${v.version} sur le MMU ? Ne débranchez ni le câble USB ni l’imprimante pendant l’installation.`,
    `Install ${v.version} on the MMU? Don’t unplug the USB cable or the printer during the installation.`),
    { title: 'OneDrop PrintForge', kind: 'warning', okLabel: L('Installer', 'Install'), cancelLabel: L('Annuler', 'Cancel') });
  if (!oui) return;
  flashMmu = true; ev.target.disabled = true; barre.value = 0; barre.hidden = false;
  const fin = await T.event.listen('mmu', ({ payload: p }) => {
    if (p.texte) dire(m, p.texte);
    if (p.total) barre.value = p.fait / p.total;
  });
  try {
    const r = await pendant(invoke('mmu_flasher', { version: v }));
    dire(m, anglais
      ? `${v.version} is installed and read back without error${r.redemarre ? ', and the MMU restarted' : ''}. Unplug the USB cable. If the printer shows an MMU error, restart it: it will read its version again (Info › Version Info).`
      : `${v.version} est installé et relu sans erreur${r.redemarre ? ', et le MMU a redémarré' : ''}. Débranchez le câble USB. Si l’imprimante affiche une erreur du MMU, redémarrez-la : elle relira sa version (Info › Infos Version).`, 'ok');
  } catch (e) { dire(m, String(e), 'ko'); }
  finally { fin(); flashMmu = false; ev.target.disabled = false; barre.hidden = true; }
};

/* ---------- Envoyer ---------- */
async function choisir(nom, extensions, etiquette, bouton, m) {
  let chemin = null;
  if (!android) chemin = await T.dialog.open({ multiple: false, directory: false, filters: [{ name: nom, extensions }] });
  else {
    const f = await choisirFichier();
    if (f && !extensions.some((x) => f.name.toLowerCase().endsWith('.' + x))) dire(m, L(`Choisissez un fichier ${nom} (.${extensions.join(', .')}).`, `Choose a ${nom} file (.${extensions.join(', .')}).`), 'ko');
    else if (f) {
      dire(m, L(`Lecture de ${cite(f.name)}…`, `Reading ${cite(f.name)}…`));
      try { chemin = await recevoirFichier(f); } catch (e) { dire(m, String(e), 'ko'); }
    }
  }
  if (chemin) { etiquette.textContent = nomDe(chemin); bouton.disabled = false; }
  return chemin;
}

async function lancer(bouton, m, nom, id) {
  bouton.disabled = true;
  try { await invoke('imprimer', { nom, ...id }); bouton.hidden = true; dire(m, cite(nom) + L(' est lancé.', ' has started.'), 'ok'); }
  catch (e) { dire(m, String(e), 'ko'); }
  finally { bouton.disabled = false; }
}

// 409 « Can't print right now » : le fichier est sur l'imprimante mais pas lancé ; le bouton le lancera plus tard.
async function envoyer(bouton, m, boutonLancer, commande, args, lancerAussitot, id) {
  bouton.disabled = true; boutonLancer.hidden = true;
  dire(m, L('Envoi à l’imprimante…', 'Sending to the printer…'));
  try {
    const r = await pendant(invoke(commande, { ...args, ...id }));
    const fichier = cite(r.nom) + (r.notes ? ` (${r.notes} notes, ${duree(r.duree)})` : '');
    if (r.lance) dire(m, fichier + L(' est sur l’imprimante : c’est parti.', ' is on the printer: here it goes.'), 'ok');
    else if (lancerAussitot) dire(m, fichier + L(' est sur l’imprimante, mais elle ne peut pas le lancer maintenant (impression en cours, ou action attendue sur son écran).',
      ' is on the printer, but it can’t start it now (print in progress, or an action is awaited on its screen).'), 'ko');
    else dire(m, fichier + L(' est sur l’imprimante.', ' is on the printer.'), 'ok');
    if (!r.lance) { boutonLancer.hidden = false; boutonLancer.onclick = () => lancer(boutonLancer, m, r.nom, id); }
  } catch (e) { dire(m, String(e), 'ko'); }
  finally { bouton.disabled = false; }
}

let gcode = null, midi = null;
$('#choisirGcode').onclick = async () => {
  const c = await choisir('G-code', ['gcode', 'bgcode'], $('#nomGcode'), $('#envoyerGcode'), $('#msgGcode'));
  if (c) { gcode = c; $('#lancerGcode').hidden = true; dire($('#msgGcode'), ''); }
};
$('#envoyerGcode').onclick = async (ev) => {
  const vers = destination(); // accueil.js : l'imprimante choisie, une autre ({ id }), ou un groupe
  if (vers.length > 1) return envoyerAuGroupe(ev.target, vers, gcode);
  await envoyer(ev.target, $('#msgGcode'), $('#lancerGcode'), 'envoyer_fichier', { chemin: gcode }, true, { id: vers[0]?.id });
  proposerConnect($('#msgGcode'), gcodeParConnect);
};

/* ---------- « Envoyer par Prusa Connect » (§4.7) : quand l'imprimante est sur un autre réseau ; c'est Prusa qui chiffre ----------
   Pour le Stylo (stylo.js), son fichier est d'abord enregistré ; ici, le G-code choisi est déjà un fichier : il est
   montré (ordinateur), puis Prusa Connect s'ouvre, où l'on choisit l'imprimante et ce fichier. */
const CONNECT = 'https://connect.prusa3d.com';
const CONNECT_ETAPE = L('Dans Prusa Connect, qui vient de s’ouvrir, choisissez votre imprimante, ajoutez-y ce fichier, puis lancez-le.',
  'In Prusa Connect, which just opened, choose your printer, add this file to it, then start it.');
const CONNECT_CHIFFRE = L('C’est Prusa qui chiffre l’envoi : il faut un compte Prusa, et l’imprimante reliée à Prusa Connect (sur l’imprimante : Réglages › Réseau › Prusa Connect).',
  'Prusa encrypts the transfer: you need a Prusa account, and the printer linked to Prusa Connect (on the printer: Settings › Network › Prusa Connect).');
// à côté d'un message qui dit que l'imprimante ne répond pas (autre réseau, éteinte) : le bouton « Envoyer par Prusa Connect »
function proposerConnect(m, action) {
  if (!/ne répond|not answering|no longer answers|Reliez d’abord|Link your printer/.test(m.textContent)) return;
  m.append(' ', Object.assign(document.createElement('button'), { type: 'button', className: 'bouton message-action',
    textContent: L('Envoyer par Prusa Connect', 'Send through Prusa Connect'), onclick: action }));
}
async function gcodeParConnect() {
  const nom = cite(nomDe(gcode));
  if (!android) await T.opener.revealItemInDir(gcode).catch(() => {});
  await T.opener.openUrl(CONNECT).catch(() => {});
  dire($('#msgGcode'), [L('Prusa Connect s’ouvre dans le navigateur.', 'Prusa Connect opens in the browser.'),
    android ? L(`1. Gardez ${nom} sous la main : c’est le fichier que vous venez de choisir.`, `1. Keep ${nom} at hand: it is the file you just chose.`)
      : L(`1. ${nom} est montré dans le Finder ou l’Explorateur.`, `1. ${nom} is shown in the Finder or Explorer.`),
    `2. ${CONNECT_ETAPE}`, CONNECT_CHIFFRE].join('\n'), 'ok');
}

// 100 était l'ancienne valeur par défaut, en micro-pas : 6,25 pas complets donnent la même note, en 16 fois plus grand
$('#pas').value = (memoire.lire('pf-pas') === '100' ? null : memoire.lire('pf-pas')) || 6.25;
$('#pas').onchange = () => memoire.ecrire('pf-pas', $('#pas').value);
$('#choisirMidi').onclick = async () => {
  const c = await choisir('MIDI', ['mid', 'midi'], $('#nomMidi'), $('#envoyerMidi'), $('#msgMidi'));
  if (c) { midi = c; $('#lancerMidi').hidden = true; $('#cleMidi').disabled = false; dire($('#msgMidi'), ''); }
};
// Sans réseau : le G-code de musique sur une clé USB de cet ordinateur, la première que l'imprimante pourra lire.
$('#cleMidi').onclick = async (ev) => {
  const pas = Number($('#pas').value), m = $('#msgMidi');
  if (!(pas > 0)) return dire(m, L('Le nombre de pas par millimètre doit être un nombre positif.', 'Steps per millimetre must be a positive number.'), 'ko');
  const cles = await invoke('firmware_cles').catch(() => []);
  const cle = cles.find((c) => !c.probleme);
  if (!cle) return dire(m, cles.length ? L(`La clé ${cite(cles[0].nom)} ne convient pas : ${cles[0].probleme}.`, `The drive ${cite(cles[0].nom)} won’t do: ${cles[0].probleme}.`)
    : L('Branchez une clé USB sur cet ordinateur.', 'Plug a USB drive into this computer.'), 'ko');
  if (!(await accordCle(L(`Écrire la musique de ${cite(nomDe(midi))} sur la clé ${cite(cle.nom)} ?\nUn fichier G-code et le fichier MIDI.\nPuis la clé sera éjectée.`,
    `Write the music of ${cite(nomDe(midi))} to the drive ${cite(cle.nom)}?\nA G-code file and the MIDI file.\nThen the drive will be ejected.`)))) return dire(m, RIEN_ECRIT);
  ev.target.disabled = true;
  dire(m, L(`Écriture sur la clé ${cite(cle.nom)}…`, `Writing to the drive ${cite(cle.nom)}…`));
  try {
    const r = await invoke('musique_cle', { chemin: midi, pasParMm: pas, cle: cle.chemin });
    const fait = `${cite(r.nom)} (${r.notes} notes, ${duree(r.duree)})` + L(` et ${cite(r.midi)} sont sur la clé`, ` and ${cite(r.midi)} are on the drive`);
    const lancer = L(' lancez le G-code depuis Imprimer, ou le MIDI depuis Contrôle › Musique des moteurs.', ' start the G-code from Print, or the MIDI from Control › Motor music.');
    dire(m, fait + (r.ejectee ? L(', qui est éjectée : branchez-la sur l’imprimante, puis', ', which is ejected: plug it into the printer, then') + lancer
      : r.ejectee === false ? L(', mais elle n’a pas pu être éjectée : éjectez-la avant de la retirer.', ', but it could not be ejected: eject it before removing it.')
      : L(' : éjectez-la, branchez-la sur l’imprimante, puis', ': eject it, plug it into the printer, then') + lancer), 'ok');
  } catch (e) { dire(m, String(e), 'ko'); }
  finally { ev.target.disabled = false; }
};
$('#envoyerMidi').onclick = (ev) => {
  const pas = Number($('#pas').value), jouer = $('#jouer').checked;
  if (!(pas > 0)) return dire($('#msgMidi'), L('Le nombre de pas par millimètre doit être un nombre positif.', 'Steps per millimetre must be a positive number.'), 'ko');
  envoyer(ev.target, $('#msgMidi'), $('#lancerMidi'), 'musique_envoyer', { chemin: midi, pasParMm: pas, jouer }, jouer);
};

/* ---------- Mises à jour de l'application ---------- */
let versionApp = '', echecPrecedent = null;
function bandeau(titre, notes = '', installer = false) {
  $('#majTitre').textContent = titre;
  $('#majNotes').textContent = notes;
  $('#majDetails').hidden = !notes;
  $('#majInstaller').hidden = !installer;
  $('#majInstaller').disabled = false;
  dire($('#majMessage'), '');
  $('#majProgression').hidden = true;
  $('#bandeau').hidden = false;
}
// Au démarrage, rien ne s'affiche sans mise à jour (manifeste pas encore publié, hors ligne) ; le bouton, lui, répond toujours.
async function verifierMaj(manuel) {
  if (manuel) bandeau(L('Recherche d’une mise à jour…', 'Looking for an update…'));
  try {
    const m = await invoke('maj_verifier', { beta: $('#majBeta').checked });
    const v = m && m.version + (m.beta ? L(' (bêta)', ' (beta)') : '');
    if (m) bandeau(L(`OneDrop PrintForge ${v} est disponible.`, `OneDrop PrintForge ${v} is available.`), String(m.notes || '').replace(/^#.*\n+/, '').replace(/\*\*/g, ''), true);
    else if (manuel) bandeau(L('OneDrop PrintForge est à jour', 'OneDrop PrintForge is up to date') + (versionApp ? ` (version ${versionApp}).` : '.'));
    else if (echecPrecedent) bandeau(L('La dernière mise à jour n’a pas abouti.', 'The last update did not complete.'));
  } catch (e) { if (manuel) bandeau(L(`Vérification impossible : ${e}`, `Could not check: ${e}`)); }
  // une mise à jour automatique revenue en arrière (la nouvelle version ne démarrait pas…) : la raison, une fois
  if (echecPrecedent && !$('#bandeau').hidden) { dire($('#majMessage'), echecPrecedent, 'ko'); echecPrecedent = null; }
}
$('#majVerifier').onclick = () => verifierMaj(true);
// « Recevoir les versions bêta » : gardé sur cet ordinateur ; le changer relance la vérification
$('#majBeta').checked = memoire.lire('pf-beta') === 'oui';
$('#majBeta').onchange = () => { memoire.ecrire('pf-beta', $('#majBeta').checked ? 'oui' : 'non'); verifierMaj(true); };
$('#majFermer').onclick = () => { $('#bandeau').hidden = true; };
// « Mettre à jour » (comme Multibook) : téléchargée avec sa progression et vérifiée, puis l'application se ferme et se
// rouvre toute seule dans la nouvelle version. Repli, raison dite : l'installateur dans Téléchargements, ouvert.
$('#majInstaller').onclick = async (ev) => {
  const m = $('#majMessage'), barre = $('#majProgression');
  ev.target.disabled = true; dire(m, L('Téléchargement de la mise à jour…', 'Downloading the update…'));
  barre.value = 0; barre.hidden = false;
  const progression = new T.core.Channel();
  progression.onmessage = ({ fait, total }) => { barre.value = total ? Math.round(fait / total * 100) : 0; };
  try {
    const r = await invoke('maj_installer', { beta: $('#majBeta').checked, progression });
    barre.value = 100;
    if (r.mode === 'redemarrage') return dire(m, L('La mise à jour est téléchargée et vérifiée : OneDrop PrintForge se ferme et se rouvre dans la nouvelle version.',
      'The update is downloaded and verified: OneDrop PrintForge closes and reopens in the new version.'), 'ok');
    // Android : le navigateur télécharge l'APK ; Android l'installe par-dessus cette version
    if (r.mode === 'navigateur') { barre.hidden = true; ev.target.disabled = false;
      return dire(m, L(`Le navigateur télécharge ${r.nom}. Ouvrez-le quand il est arrivé (notification, ou Téléchargements), puis touchez « Mettre à jour ». Android peut d’abord demander d’autoriser les installations venant du navigateur.`,
        `The browser is downloading ${r.nom}. Open it when it has arrived (notification, or Downloads), then tap “Update”. Android may first ask you to allow installs from the browser.`), 'ok'); }
    const raison = r.raison ? r.raison + ' ' : '';
    if (/\.AppImage$/i.test(r.chemin)) dire(m, raison + nomDe(r.chemin) + L(' est téléchargé et vérifié, dans Téléchargements : lancez-le, et gardez-le à la place de cette version.',
      ' is downloaded and verified, in Downloads: start it, and keep it instead of this version.'), 'ok');
    else dire(m, raison + nomDe(r.chemin) + L(' est téléchargé et vérifié, et s’ouvre. Sur Mac, glissez OneDrop PrintForge dans Applications pour remplacer cette version ; sur Windows, suivez l’installateur ; sous Linux, installez le paquet avec l’outil de logiciels qui s’ouvre.',
      ' is downloaded and verified, and is opening. On Mac, drag OneDrop PrintForge into Applications to replace this version; on Windows, follow the installer; on Linux, install the package with the software tool that opens.'), 'ok');
  } catch (e) { dire(m, String(e), 'ko'); barre.hidden = true; ev.target.disabled = false; }
};

/* ---------- Android : la touche Retour ---------- */
// Elle ferme ce qui est ouvert, une seule chose par appui : une fenêtre, un menu, un tiroir, les pages de réglages,
// l'éditeur de thème (comme « Fermer sans enregistrer »). Pendant une opération (envoi, installation), elle ne fait que
// le dire. Sinon, la sauvegarde du Stylo est écrite, puis l'application se ferme (lib.rs, quitter). Écoutée dès le
// lancement et tout le temps : aucun appui n'arrive avant l'écoute, et rien n'est surveillé entre deux appuis.
const menuOuvert = () => document.querySelector('[aria-haspopup="menu"][aria-expanded="true"]');
function fermerOuvert() {
  const d = document.querySelector('dialog[open]');
  if (d) {
    const e = new Event('cancel', { cancelable: true }); // comme Échap : la fenêtre répond « Annuler »
    d.dispatchEvent(e);
    if (!e.defaultPrevented) d.close();
  } else if (menuOuvert()) StyloAtelier.fermerMenus();
  else if (globalThis.StyloAtelier?.tiroirOuvert()) StyloAtelier.tiroir(null);
  else if (!$('#stylo').hidden && !$('#styloPages').hidden) $('#styloPagesFermer').click();
  else if (!$('#editeur').hidden && !$('#themes').hidden) $('#edFermer').click();
  else if ($('header').classList.contains('ouvert')) menuPlus(false);
  else if (!$('#guide').hidden && !$('#manuel').hidden) fermerGuide();
}
const quelqueChoseOuvert = () => !!(document.querySelector('dialog[open]') || menuOuvert() || globalThis.StyloAtelier?.tiroirOuvert()
  || (!$('#stylo').hidden && !$('#styloPages').hidden) || (!$('#editeur').hidden && !$('#themes').hidden) || $('header').classList.contains('ouvert') || (!$('#guide').hidden && !$('#manuel').hidden));
// un avis court, au-dessus des onglets, qui s'efface de lui-même
let avisMinuteur = 0;
function avisRetour(texte) {
  const a = $('#avisRetour');
  a.textContent = texte;
  a.hidden = false;
  clearTimeout(avisMinuteur);
  avisMinuteur = setTimeout(() => { a.hidden = true; }, 3500);
}
if (android && T.app.onBackButtonPress) T.app.onBackButtonPress(async () => {
  if (quelqueChoseOuvert()) return fermerOuvert();
  if (operations) return avisRetour(L('Attendez la fin de l’envoi : PrintForge reste ouvert.', 'Wait until the transfer ends: PrintForge stays open.'));
  await globalThis.avantFermeture?.();
  invoke('quitter').catch(() => {});
}).catch(() => {});
