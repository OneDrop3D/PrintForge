/* Accueil, Manuel, Entretien et Réglages : les imprimantes (parc.rs), leur vue 3D (vue3d.js), les guides (guides.js), les
   rappels d'entretien ; puis le démarrage de l'application. Les autres pages sont dans app.js, themes.js et stylo.js. */
const NOMS = { one: 'CORE One', plus: 'CORE One+', gen2: 'CORE One+ Gen 2', l: 'CORE One L', lplus: 'CORE One L+' };
const creer = (nom, props = {}, ...enfants) => { const e = Object.assign(document.createElement(nom), props); e.append(...enfants); return e; };

/* ---------- Le parc : l'imprimante choisie et les autres ---------- */
let parc = { active: '1', liste: [{ id: '1', adresse: '' }] };
const laFiche = () => parc.liste.find((f) => f.id === parc.active) || parc.liste[0];
const nomImprimante = (f) => f.nom || P('Imprimante {a}', 'Printer {a}', { a: f.id });
const grande = (m) => m === 'l' || m === 'lplus';
// PrusaLink ne distingue que la One et la L (et INDX) : le modèle exact est demandé une fois, dans Réglages
const modele = () => laFiche().modele || ($('#modele').value.startsWith('coreonel') ? 'l' : 'one');
const deImprimante = (cle) => (parc.active === '1' ? cle : `${cle}-${parc.active}`);

async function lireParc() { parc = await invoke('imprimantes_liste'); montrerParc(); }
// ce qui change pour l'imprimante choisie : son nom, son groupe, ce qu'elle possède
async function changerFiche(champs) {
  Object.assign(laFiche(), champs);
  try { await invoke('imprimante_modifier', { id: parc.active, champs }); dire($('#msgFiche'), ''); }
  catch (e) { dire($('#msgFiche'), String(e), 'ko'); await lireParc(); }
  montrerParc();
}
async function choisirImprimante(id) {
  if (id === parc.active || !(await recharger())) return;
  try { await invoke('imprimante_choisir', { id }); location.reload(); } // tout ce qui est à l'écran est celui de l'ancienne
  catch (e) { dire($('#msgParc'), String(e), 'ko'); }
}

const etats = {}; // les autres imprimantes, sur l'accueil : { texte, part }
function carteImprimante(f, reglages) {
  const choisie = f.id === parc.active, e = etats[f.id];
  const b = creer('button', { type: 'button', className: 'machine', onclick: () => choisirImprimante(f.id) }, creer('b', { textContent: nomImprimante(f) }));
  if (f.modele) b.append(creer('span', { textContent: NOMS[f.modele] }));
  b.append(creer('span', { textContent: !f.adresse ? P('Pas encore reliée', 'Not linked yet') : reglages ? f.adresse : e?.texte || P('Lecture de l’état…', 'Reading its state…') }));
  if (!reglages && e?.part != null) { const j = creer('div', { className: 'jauge' }, creer('i')); j.style.setProperty('--p', e.part); b.append(j); }
  if (choisie) { b.setAttribute('aria-current', 'true'); b.append(creer('span', { className: 'choisie', textContent: P('Choisie', 'Chosen') })); }
  return b;
}
function parGroupes(reglages) {
  const noms = [...new Set(parc.liste.map((f) => f.groupe || ''))].sort((a, b) => !a - !b || a.localeCompare(b, locale));
  return noms.map((g) => creer('div', {}, ...(noms.length > 1 || g ? [creer('h3', { textContent: g || P('Sans groupe', 'No group') })] : []),
    creer('div', { className: 'parc-liste' }, ...parc.liste.filter((f) => (f.groupe || '') === g).map((f) => carteImprimante(f, reglages)))));
}
function montrerParc() {
  const f = laFiche();
  $('#eNom').textContent = $('#ficheTitre').textContent = nomImprimante(f);
  $('#eModele').textContent = f.modele ? NOMS[f.modele] : '';
  $('#demanderModele').hidden = !!f.modele || !reliee;
  $('#celle').hidden = false;
  $('#celle').replaceChildren(nomImprimante(f), creer('small', { textContent: !f.adresse ? P('Pas encore reliée', 'Not linked yet') : etats[f.id]?.texte || f.adresse }));
  $('#parc').hidden = parc.liste.length < 2;
  $('#parc').replaceChildren(creer('h2', { textContent: P('Vos imprimantes', 'Your printers'), style: 'margin: 0' }), ...parGroupes(false));
  $('#parcReglages').replaceChildren(...parGroupes(true));
  // la fiche ; un champ qu'on est en train d'écrire n'est pas repris
  for (const [e, v] of [[$('#ficheNom'), f.nom], [$('#ficheGroupe'), f.groupe]]) if (document.activeElement !== e) e.value = v || '';
  $('#ficheNom').placeholder = nomImprimante({ id: f.id });
  $('#groupesConnus').replaceChildren(...[...new Set(parc.liste.map((g) => g.groupe).filter(Boolean))].map((g) => creer('option', { value: g })));
  $('#ficheModele').replaceChildren(...(f.modele ? [] : [new Option(P('À choisir', 'To choose'), '')]), ...Object.entries(NOMS).map(([k, n]) => new Option(n, k)));
  $('#ficheModele').value = f.modele || '';
  for (const b of $('#ficheBobine').children) b.setAttribute('aria-pressed', String(!!b.dataset.v === !!f.bobine));
  montrerPieces(f);
  destinations();
  pourModele(document.body);
  poser3d();
}
// Ce qu'elle possède : l'équipement d'usine de son modèle (guides.js), sauf ce qui a été retiré ou ajouté (fiche.pieces) ;
// le filtre s'achète à part : jamais d'office
const possede = (f, k) => (k === 'filtre' ? !!f.filtre : f.pieces?.[k] ?? MANUEL.pieces.find((p) => p[0] === k)[3].split(' ').includes(modele()));
const PIECES = () => MANUEL.pieces.filter(([k]) => k !== 'bobine' && !(k === 'joints' && grande(modele())));
function montrerPieces(f) {
  const ouvert = document.activeElement?.closest?.('.piece')?.dataset.piece;
  $('#pieces').replaceChildren(...PIECES().map(([k, nom, info]) => {
    const la = possede(f, k), c = creer('input', { type: 'checkbox', checked: la, onchange: () => changerFiche(k === 'filtre' ? { filtre: c.checked } : { pieces: { ...laFiche().pieces, [k]: c.checked } }) });
    const voir = creer('button', { type: 'button', className: 'bouton petit', textContent: P('Voir', 'Show'), disabled: !la, onclick: () => montrerPiece(montree === k ? null : k) });
    voir.setAttribute('aria-label', `${P('Voir', 'Show')} : ${phraseManuel(nom)}`);
    const d = creer('div', { className: 'piece' }, creer('label', { className: 'case' }, c, creer('span', { textContent: phraseManuel(nom) })), voir, creer('p', { className: 'muet', textContent: phraseManuel(info), hidden: true }));
    d.dataset.piece = k;
    return d;
  }));
  if (ouvert) $(`#pieces [data-piece="${ouvert}"] input`)?.focus();
}
// les passages propres à certains modèles
function pourModele(racine) {
  for (const e of racine.querySelectorAll('[data-pour]')) e.hidden = !e.dataset.pour.split(' ').includes(modele());
  for (const e of racine.querySelectorAll('[data-modele]')) e.textContent = NOMS[modele()];
}

// L'état lu par app.js pour l'imprimante choisie
function etatRecu(v, s) {
  const f = laFiche(), champs = {}, l = v.modele?.startsWith('coreonel');
  if (!f.nom && v.hostname) champs.nom = v.hostname;
  if (v.modele && f.modele && grande(f.modele) !== l) champs.modele = l ? 'l' : 'one'; // choisi à la main, démenti par l'imprimante
  etats[f.id] = { texte: ETATS[s.printer?.state] || s.printer?.state || '?', part: s.job ? (s.job.progress ?? 0) / 100 : null };
  compterHeures(s.job);
  if (Object.keys(champs).length) changerFiche(champs); else montrerEtats();
}
function etatPerdu() { etats[parc.active] = { texte: P('Ne répond pas', 'Not answering') }; montrerEtats(); }
// seulement ce qui bouge avec l'état : la page n'est pas refaite sous le doigt
function montrerEtats() {
  const petit = $('#celle small');
  if (petit) petit.textContent = etats[parc.active]?.texte || laFiche().adresse;
  if (!$('#accueil').hidden && parc.liste.length > 1 && !$('#parc').contains(document.activeElement)) $('#parc').replaceChildren($('#parc').firstElementChild, ...parGroupes(false));
}
// Les autres imprimantes, l'une après l'autre, quand l'accueil est affiché
let tournee = false;
async function lireAutres() {
  if (tournee || !visible('accueil')) return;
  tournee = true;
  try {
    for (const f of parc.liste.filter((x) => x.adresse && x.id !== parc.active)) {
      if (!visible('accueil')) break;
      try {
        const { statut: s } = await invoke('imprimante_etat', { id: f.id });
        etats[f.id] = { texte: (ETATS[s.printer?.state] || s.printer?.state || '?') + (s.job ? ` : ${avancement(s.job)}` : ''), part: s.job ? (s.job.progress ?? 0) / 100 : null };
      } catch { etats[f.id] = { texte: P('Ne répond pas', 'Not answering') }; }
      montrerEtats();
    }
  } finally { tournee = false; }
}
setInterval(lireAutres, 12000);

/* ---------- Réglages ---------- */
$('#parcAjouter').onclick = async () => {
  if (!(await recharger())) return;
  try { await invoke('imprimante_choisir', { id: await invoke('imprimante_ajouter', { nom: '' }) }); location.reload(); }
  catch (e) { dire($('#msgParc'), String(e), 'ko'); }
};
$('#ficheNom').onchange = () => changerFiche({ nom: $('#ficheNom').value.trim() });
$('#ficheGroupe').onchange = () => changerFiche({ groupe: $('#ficheGroupe').value.trim() });
for (const b of $('#ficheBobine').children) b.onclick = () => changerFiche({ bobine: !!b.dataset.v });
$('#ficheModele').onchange = async () => {
  const m = $('#ficheModele').value;
  if (!m) return;
  // le firmware proposé suit : One ou L, en gardant INDX
  if ($('#modele').value.startsWith('coreonel') !== grande(m)) choisirModele((grande(m) ? 'coreonel' : 'coreone') + ($('#modele').value.endsWith('_indx') ? '_indx' : ''));
  await changerFiche({ modele: m, pieces: {} }); // l'équipement d'usine du nouveau modèle
};
$('#ficheRetirer').onclick = async () => {
  const f = laFiche(), id = f.id;
  const oui = await T.dialog.ask(P('Retirer {a} de PrintForge ? Son adresse, sa clé et ses rappels d’entretien sont oubliés. Rien ne change sur l’imprimante.', 'Remove {a} from PrintForge? Its address, key and care reminders are forgotten. Nothing changes on the printer.', { a: cite(nomImprimante(f)) }),
    { title: 'OneDrop PrintForge', kind: 'warning', okLabel: P('Retirer', 'Remove'), cancelLabel: P('Annuler', 'Cancel') });
  if (!oui || !(await recharger())) return;
  try { await invoke('imprimante_supprimer', { id }); }
  catch (e) { return dire($('#msgFiche'), String(e), 'ko'); }
  for (const k of ['pf-modele', 'pf-entretien', 'pf-installe']) try { localStorage.removeItem(deImprimante(k)); } catch {}
  location.reload();
};

/* ---------- La vue 3D : l'image d'abord, la 3D à sa place si l'ordinateur le permet ---------- */
const v3dAide = creer('span', { textContent: P('Faites glisser pour tourner l’imprimante.', 'Drag to turn the printer.'), hidden: true });
const v3dRetour = creer('button', { type: 'button', className: 'bouton petit', textContent: P('Vue de départ', 'Starting view'), hidden: true, onclick: () => montrerPiece(null) });
const v3dImage = creer('img', { width: 1000, height: 1000 }), v3dToile = creer('canvas', { hidden: true, tabIndex: 0 });
const v3dZone = creer('div', { className: 'v3d' }, v3dImage, v3dToile), v3dBloc = creer('div', {}, v3dZone, creer('p', { className: 'v3d-aide' }, v3dAide, v3dRetour));
v3dToile.setAttribute('role', 'img');
const script = (u) => new Promise((ok, ko) => document.head.append(creer('script', { src: u, onload: ok, onerror: () => ko(new Error(u)) })));
const pris = {}, objet3d = (n) => (pris[n] ??= script(`modeles-3d/${n}.js`).then(() => window.M3D[n]));
let v3d = null, montree = null, v3dPosee = '';
function montrerPiece(k) {
  montree = k;
  for (const d of $('#pieces').children) { d.querySelector('button').setAttribute('aria-pressed', String(d.dataset.piece === k)); d.lastChild.hidden = d.dataset.piece !== k; }
  v3d?.montrer(k);
}
async function poser3d() {
  const f = laFiche(), m = modele(), pieces = Object.fromEntries(PIECES().map(([k]) => [k, possede(f, k)])), voulue = `${m} ${!!f.bobine} ${JSON.stringify(pieces)}`;
  if (v3dImage.dataset.m !== m) { v3dImage.dataset.m = m; v3dImage.src = `img/machine-${m}.webp`; v3dImage.alt = NOMS[m]; v3dToile.setAttribute('aria-label', NOMS[m]); }
  if (!v3d || v3dPosee === voulue) return;
  v3dPosee = voulue;
  montrerPiece(null);
  await v3d.modele(m, { bobine: f.bobine ? 'injecte' : 'imprime', filtre: pieces.filtre, pieces });
}
let v3dLancee = false;
async function charger3d() {
  if (v3dLancee) return;
  v3dLancee = true;
  try {
    await script('vue3d.js');
    const ecran = await objet3d('ecran');
    v3dToile.hidden = false;
    v3d = await window.Vue3D.creer(v3dToile, { ecran, one: () => objet3d('one'), l: () => objet3d('l'), lp: () => objet3d('lp') });
    await poser3d();
    v3dZone.classList.add('on');
    v3dAide.hidden = v3dRetour.hidden = false;
  } catch (e) { v3d = null; v3dToile.hidden = true; console.warn('Vue 3D indisponible :', e.message || e); }
}
v3dToile.onkeydown = (e) => {
  const d = { ArrowLeft: [-0.25, 0], ArrowRight: [0.25, 0], ArrowUp: [0, -0.15], ArrowDown: [0, 0.15] }[e.key];
  if (d && v3d) { e.preventDefault(); v3d.tourner(...d); }
};

/* ---------- Le Manuel ---------- */
// Les guides sont écrits en français ; textes.js les donne dans les six autres langues, phrase par phrase, balises
// comprises.
const TM = TEXTES[langue] || {};
const phraseManuel = (t) => TM[t.replace(/\s+/g, ' ').trim()] ?? t;
function traduire(e) {
  if (langue === 'fr') return;
  if (e.nodeType === 3) { if (e.data.trim()) e.data = e.data.replace(/\S[\s\S]*\S|\S/, phraseManuel); return; }
  if (e.nodeType !== 1) return;
  for (const a of ['alt', 'aria-label']) if (e.hasAttribute(a)) e.setAttribute(a, phraseManuel(e.getAttribute(a)));
  const entiere = e.children.length && TM[e.innerHTML.replace(/\s+/g, ' ').trim()];
  if (entiere) e.innerHTML = entiere; else [...e.childNodes].forEach(traduire);
}
const poserManuel = (e, html) => {
  e.innerHTML = html;
  traduire(e);
  for (const i of e.querySelectorAll('[data-fw]')) i.src = `img/fw/${langue}-${i.dataset.fw}.webp`;
  pourModele(e);
};
const leGuide = (id) => MANUEL.guides.find((g) => g.id === id);
const vignetteGuide = (g) => `<button type="button" class="vignette" data-guide="${g.id}">${g.image}<strong>${g.titre}</strong><span class="muet">${g.quand}</span></button>`;
const sansAccent = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const installe = () => memoire.lire(deImprimante('pf-installe')) === 'oui';
function montrerManuel() {
  const i = leGuide('installation'), fait = installe();
  const premier = `<section class="carte bloc-large" data-cat><h2>${fait ? 'Déjà fait' : 'À faire en premier'}</h2><div class="premier">${i.image}<div><strong>${i.titre}</strong><p class="muet">${fait ? 'Le firmware est installé. Le guide reste ici si besoin.' : 'Le guide en images, étape par étape.'}</p><button type="button" class="bouton${fait ? '' : ' principal'}" data-guide="installation">Ouvrir le guide</button></div></div></section>`;
  const categories = [...new Set(MANUEL.guides.map((g) => g.categorie))].filter((c) => c !== 'Firmware')
    .map((c) => `<section data-cat><h2>${MANUEL.categories[c]}</h2><div class="vignettes">${MANUEL.guides.filter((g) => g.categorie === c).map(vignetteGuide).join('')}</div></section>`).join('');
  const acheter = '<section class="carte bloc-large" data-cat><div class="entre"><div><h2>Produits à acheter</h2><p class="muet">Graisses, brosses et nettoyants, sans passer par Prusa.</p></div><button type="button" class="bouton" data-guide="produits">Voir la liste</button></div></section>';
  poserManuel($('#manuelGuides'), (fait ? '' : premier) + categories + acheter + (fait ? premier : ''));
  filtrerGuides();
}
function filtrerGuides() {
  const q = sansAccent($('#chercherGuide').value.trim());
  let vus = 0;
  for (const c of $('#manuelGuides').children) {
    const v = [...c.querySelectorAll('.vignette')];
    let n = 0;
    for (const e of v) { e.hidden = !sansAccent(e.textContent + ' ' + c.querySelector('h2').textContent).includes(q); n += !e.hidden; }
    if (!v.length) n = sansAccent(c.textContent).includes(q) ? 1 : 0;
    c.hidden = !n; vus += n;
  }
  $('#aucunGuide').hidden = !!vus;
}
$('#chercherGuide').oninput = filtrerGuides;

// un guide qui correspond à un rappel d'entretien : « C'est fait » y remet le compte à zéro
const TACHE_DU_GUIDE = { axes: 'axes', courroies: 'machine', 'rail-x': 'rail', connecteurs: 'connecteurs' };
let guideOuvert = null;
function ouvrirGuide(id) {
  const g = leGuide(id), e = $('#guide');
  if (!g && id !== 'produits') return;
  guideOuvert = id;
  if ($('#manuel').hidden) ouvrir('manuel');
  const retour = '<p><button type="button" class="lien" data-ouvrir="manuel">Retour au manuel</button></p>';
  poserManuel(e, !g ? retour + pageProduits() : `${retour}<div class="fiche"><h1 tabindex="-1">${g.titre}</h1><dl class="faits">${g.faits.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>${g.intro ? `<p>${g.intro}</p>` : ''}</div>`
    + (g.materiel ? `<section class="carte bloc-large"><h2>Ce qu’il vous faut</h2><div class="moities haut">${g.materiel.map((m, i) => `<div><h3 style="margin: 0">${(g.titresMateriel || ['Conseillé par Prusa', 'Équivalents hors Prusa', 'À la maison'])[i]}</h3><p style="margin: 0">${m}</p></div>`).join('')}</div>${g.titresMateriel ? '' : '<p style="margin: 14px 0 0"><button type="button" class="lien" data-guide="produits">Où les acheter</button></p>'}</section>` : '') + (g.avant || '')
    + `<div class="etapes">${g.etapes.map((t) => `<section class="etape"${t.pour ? ` data-pour="${t.pour}"` : ''}><figure>${t.image}</figure><div><div class="etape-titre">${g.etapes.length > 1 ? '<span></span>' : ''}<h2>${t.titre}</h2></div>${t.points.length ? `<ul>${t.points.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}${t.cle ? '<div id="gBloc"></div>' : ''}${t.attention ? `<p class="att"><strong>Attention.</strong> ${t.attention}</p>` : ''}</div></section>`).join('')}</div>`
    + (g.voir.length ? `<p>À lire aussi : ${g.voir.map((x) => `<button type="button" class="lien" data-guide="${x}">${x === 'produits' ? 'Produits à acheter' : leGuide(x).titre}</button>`).join(', ')}</p>` : ''));
  for (const p of e.querySelectorAll('li')) if (!p.textContent.trim() || [...p.children].some((c) => c.hidden && p.childNodes.length === 1)) p.hidden = true;
  if (id === 'installation') blocCle();
  if (g) piedGuide(id);
  $('#manuelListe').hidden = true; e.hidden = false;
  $('#manuel').scrollTop = 0;
  e.querySelector('h1').focus({ preventScroll: true });
}
function fermerGuide() {
  guideOuvert = null;
  $('#guide').hidden = true; $('#guide').replaceChildren(); $('#manuelListe').hidden = false;
  montrerManuel();
}
function pageProduits() {
  return `<div class="fiche"><h1 tabindex="-1">Produits à acheter</h1><p>Deux graisses suffisent : GL 261 pour le rail X, LGMT 2 pour les tiges Y. Avec le port, le kit Prusa peut revenir moins cher que la GL 261 seule.</p></div>
    <div class="defile"><table><tr><th>Produit</th><th>Sert à</th><th>Prix</th><th>À savoir</th></tr>${MANUEL.produits.map((p) => `<tr><td><a href="${p[4]}">${p[0]}</a></td><td>${p[1]}</td><td style="white-space: nowrap">${p[2]}</td><td>${p[3]}</td></tr>`).join('')}</table></div>
    <section><h2>En magasin</h2><p>Chiffons non pelucheux, essuie-tout sans parfum, liquide vaisselle, air comprimé, pince à épiler, cure-dents, gants en nitrile, film plastique, aiguille à bout émoussé adaptée à la seringue.</p></section><p class="muet">Prix relevés le 28 décembre 2026, hors livraison. À revérifier avant de commander.</p>`;
}
function piedGuide(id) {
  const tache = TACHE_DU_GUIDE[id], note = creer('p', { className: 'message ok' }), pied = creer('div', { className: 'ligne' });
  note.setAttribute('role', 'status');
  const fait = creer('button', { type: 'button' });
  const poser = () => {
    const f = id === 'installation' && installe();
    fait.className = `bouton${f ? '' : ' principal'}`;
    fait.textContent = f ? P('Annuler', 'Cancel') : P('C’est fait', 'Done');
    note.textContent = f ? P('C’est noté : ce guide est maintenant tout en bas du manuel.', 'Noted: this guide is now at the very bottom of the manual.') : '';
  };
  fait.onclick = () => {
    if (id === 'installation') { memoire.ecrire(deImprimante('pf-installe'), installe() ? '' : 'oui'); return poser(); }
    noterFait(tache);
    ouvrir('entretien');
  };
  poser();
  if (id === 'installation' || tache) pied.append(fait);
  pied.append(creer('button', { type: 'button', className: 'bouton', textContent: P('Retour au manuel', 'Back to the manual'), onclick: fermerGuide }));
  $('#guide').append(pied, note);
}
// La première étape de l'installation : le firmware conseillé, copié sur la clé d'ici (app.js, surveiller et copier)
let gCle = null;
function blocCle() {
  const nom = creer('b'), genre = creer('p', { className: 'muet' }), beta = creer('input', { type: 'checkbox' });
  const texte = creer('span', { textContent: P('Recherche d’une clé USB…', 'Looking for a USB drive…') }), bouton = creer('button', { type: 'button', className: 'bouton principal', hidden: true, textContent: P('Copier sur cette clé', 'Copy to this drive') });
  const message = creer('p', { className: 'message' });
  message.setAttribute('role', 'status');
  // la plus récente des nôtres pour ce modèle ; une bêta seulement si la case est cochée
  const version = () => versions.find((v) => v.source === 'OneDrop3D' && duModele(v) && (beta.checked || !v.beta));
  const poser = () => {
    const v = version();
    nom.textContent = v ? `PrintForge OS ${v.version}` : versions.length ? P('Aucune version normale n’est publiée pour ce modèle.', 'No normal version is published for this model.') : P('Lecture des versions sur GitHub…', 'Reading the versions on GitHub…');
    genre.textContent = !v ? '' : v.beta ? P('Une bêta n’a pas encore été essayée sur une imprimante.', 'A beta has not been tried on a printer yet.') : P('Version normale, conseillée pour une première installation', 'Normal version, recommended for a first installation');
  };
  beta.onchange = poser;
  const pc = [creer('p', { className: 'ligne' }, texte, bouton), message, creer('p', { className: 'muet', textContent: P('Les autres fichiers .bbf de la clé sont retirés.', 'The drive’s other .bbf files are removed.') })];
  const tel = [creer('p', { textContent: P('Sur Android, PrintForge ne peut pas préparer de clé USB : faites cette étape depuis un ordinateur.', 'On Android, PrintForge cannot prepare a USB drive: do this step from a computer.') })];
  $('#gBloc').replaceWith(creer('div', { className: 'carte fiche' }, nom, genre, creer('label', { className: 'case' }, beta, creer('span', { textContent: P('Prendre la version bêta', 'Take the beta version') })), ...(android ? tel : pc)));
  gCle = { version, message, texte, bouton, poser };
  poser();
}
const guideCle = () => { if (guideOuvert !== 'installation' || !visible('manuel') || !gCle) return null; if (!occupe) gCle.poser(); return gCle; };

/* ---------- Entretien ---------- */
// Pour chaque imprimante, sur cet ordinateur : { h: heures saisies, vu: secondes d'impression vues depuis, job, freq, faits: { tâche: { h, t } } }
// Le rail X se graisse à part, à la GL 261 : son contrôle des 200 h est un essuyage à sec, jamais un graissage.
const JOUR = 86400e3, TACHES = [
  { id: 'axes', nom: ['Contrôler les axes X et Y', 'Check the X and Y axes'], heures: () => soin().freq ?? 200 },
  { id: 'machine', nom: ['Contrôler courroies, extrudeur et panneaux', 'Check belts, extruder and panels'], heures: () => 200 },
  { id: 'rail', nom: ['Graisser le rail X à la GL 261', 'Grease the X rail with GL 261'], jours: 91 },
  { id: 'connecteurs', nom: ['Contrôler les connecteurs', 'Check the connectors'], heures: () => 600, jours: 365 }
];
const guideDe = (id) => Object.keys(TACHE_DU_GUIDE).find((g) => TACHE_DU_GUIDE[g] === id);
function soin() { try { return { faits: {}, ...JSON.parse(memoire.lire(deImprimante('pf-entretien')) || '{}') }; } catch { return { faits: {} }; } }
const garderSoin = (s) => memoire.ecrire(deImprimante('pf-entretien'), JSON.stringify(s));
const heuresTotal = (s = soin()) => (s.h == null ? null : s.h + (s.vu || 0) / 3600);
// une impression vue par PrintForge : le temps ajouté depuis la dernière lecture de la même impression
function compterHeures(job) {
  const s = soin();
  if (s.h == null || !(job?.time_printing >= 0)) return;
  // une autre impression que la dernière vue : tout son temps ; aucune vue depuis la saisie : il y est peut-être déjà
  const ajout = !s.job ? 0 : s.job.id === job.id ? job.time_printing - s.job.t : job.time_printing;
  if (s.job?.id === job.id && ajout < 60 && ajout >= 0) return; // une écriture par minute suffit
  garderSoin({ ...s, vu: (s.vu || 0) + Math.max(0, ajout), job: { id: job.id, t: job.time_printing } });
  if (!$('#entretien').hidden) montrerEntretien(); else montrerRappel();
}
function noterFait(id) {
  const s = soin(), avant = s.faits[id];
  s.faits[id] = { h: heuresTotal(s), t: Date.now(), avant: avant && { h: avant.h, t: avant.t } };
  garderSoin(s);
  montrerEntretien();
}
function annulerFait(id) {
  const s = soin(), avant = s.faits[id]?.avant;
  if (avant) s.faits[id] = avant; else delete s.faits[id];
  garderSoin(s);
  montrerEntretien();
}
// Où en est une tâche : { texte, part (0 à 1, null si rien n'est noté), afaire }
function echeance(t) {
  const s = soin(), f = s.faits[t.id], h = heuresTotal(s), H = t.heures?.();
  if (H === 0) return { texte: P('Pas de rappel', 'No reminder'), part: null };
  if (!f) return { texte: P('Jamais noté ici', 'Never noted here'), part: null };
  const temps = t.jours ? (Date.now() - f.t) / (t.jours * JOUR) : -1, parHeures = H && h != null && f.h != null ? (h - f.h) / H : -1;
  if (temps < 0 && parHeures < 0) return { texte: P('Notez les heures d’impression', 'Enter the hours of printing'), part: null };
  const part = Math.max(temps, parHeures, 0);
  if (part >= 1) return { texte: P('À faire maintenant', 'Do it now'), part: 1, afaire: true };
  if (parHeures >= temps) { const n = Math.ceil(H - (h - f.h)); return { texte: P('Dans {a} h d’impression', 'In {a} h of printing', { a: n }), part }; }
  const j = Math.ceil((1 - temps) * t.jours);
  return { texte: j > 60 ? P('Dans {a} mois', 'In {a} months', { a: Math.round(j / 30) }) : P('Dans {a} j', 'In {a} d', { a: j }), part };
}
const rythme = (t) => { const H = t.heures?.();
  return t.id === 'rail' ? P('Tous les 3 à 6 mois', 'Every 3 to 6 months') : t.id === 'connecteurs' ? P('600 à 800 h, ou une fois par an', '600 to 800 h, or once a year')
    : H ? P('Toutes les {a} h', 'Every {a} h', { a: H }) : P('Rappel désactivé', 'Reminder off'); };
const jaugeDe = (part) => { const j = creer('div', { className: 'jauge' }, creer('i')); j.style.setProperty('--p', part || 0); return j; };
function montrerEntretien() {
  const h = heuresTotal(), s = soin();
  $('#heuresTexte').textContent = h == null ? P('Sur l’imprimante, ouvrez Info › Statistiques et recopiez ici le temps d’impression, en heures.', 'On the printer, open Info › Statistics and copy the print time here, in hours.')
    : P('Environ {a} h pour {b}.', 'About {a} h for {b}.', { a: Math.floor(h), b: nomImprimante(laFiche()) });
  $('#taches').replaceChildren(...TACHES.map((t) => {
    const e = echeance(t), nom = P(...t.nom), f = s.faits[t.id], recent = f && Date.now() - f.t < JOUR;
    const b = creer('button', { type: 'button', className: `bouton petit${e.afaire ? ' principal' : ''}`, textContent: recent ? P('Annuler', 'Cancel') : P('C’est fait', 'Done'), onclick: () => { (recent ? annulerFait : noterFait)(t.id); $(`#taches [data-t="${t.id}"]`).focus(); } });
    b.dataset.t = t.id; b.setAttribute('aria-label', `${b.textContent} : ${nom}`);
    const lien = creer('button', { type: 'button', className: 'lien', textContent: nom }); lien.dataset.guide = guideDe(t.id);
    return creer('div', { className: 'tache' }, creer('div', {}, lien, creer('p', { className: 'muet petit', textContent: rythme(t) + (f ? ` · ${P('fait le', 'done on')} ${new Date(f.t).toLocaleDateString(locale)}` : '') })),
      creer('div', {}, creer('p', { className: 'petit', textContent: e.texte }), jaugeDe(e.part)), creer('div', {}, b));
  }));
  $('#frequence').replaceChildren(...[150, 200, 300, 0].map((v) => {
    const b = creer('button', { type: 'button', className: 'bouton', textContent: v ? `${v} h` : P('Jamais', 'Never'), onclick: () => { garderSoin({ ...soin(), freq: v }); montrerEntretien(); $(`#frequence [data-v="${v}"]`).focus(); } });
    b.dataset.v = v; b.setAttribute('aria-pressed', String(v === (s.freq ?? 200)));
    return b;
  }));
  montrerRappel();
}
$('#heuresNoter').onclick = () => {
  const h = Number($('#heures').value), m = $('#msgHeures'), s = soin();
  if ($('#heures').value === '' || !(h >= 0 && h < 1e5)) return dire(m, P('Saisissez un nombre d’heures.', 'Enter a number of hours.'), 'ko');
  for (const f of Object.values(s.faits)) f.h ??= h; // noté avant de connaître les heures : on compte à partir de maintenant
  garderSoin({ ...s, h, vu: 0, job: null });
  $('#heures').value = '';
  montrerEntretien();
  dire(m, P('C’est noté.', 'Noted.'), 'ok');
};
// Sur l'accueil : la tâche la plus proche ; un point sur l'onglet quand il y en a une à faire
function montrerRappel() {
  const suivies = TACHES.map((t) => [t, echeance(t)]).filter(([, e]) => e.part != null).sort((a, b) => b[1].part - a[1].part), c = $('#rappel');
  $('#onglet-entretien').classList.toggle('afaire', suivies.some(([, e]) => e.afaire));
  const tous = creer('button', { type: 'button', className: 'lien', textContent: P('Tous les rappels', 'All reminders') }); tous.dataset.ouvrir = 'entretien';
  if (!suivies.length) return c.replaceChildren(creer('div', { className: 'entre' }, creer('h2', { textContent: P('Suivre l’entretien', 'Keep track of the care') }), tous),
    creer('p', { textContent: P('Notez vos derniers entretiens : PrintForge vous dira quand les refaire.', 'Note the last time you did each one: PrintForge will tell you when to do it again.'), style: 'margin: 10px 0 0' }));
  const [t, e] = suivies[0], guide = creer('button', { type: 'button', className: 'bouton', textContent: P('Ouvrir le guide', 'Open the guide') });
  guide.dataset.guide = guideDe(t.id);
  c.replaceChildren(creer('div', { className: 'fiche' }, creer('div', { className: 'entre' }, creer('h2', { textContent: P(...t.nom) }), tous), jaugeDe(e.part), creer('div', { className: 'entre' }, creer('p', { textContent: e.texte }), guide)));
}

/* ---------- Envoyer à une autre imprimante, ou à un groupe ---------- */
const reliees = () => parc.liste.filter((f) => f.adresse);
function destinations() {
  const s = $('#destination'), avant = s.value, r = reliees();
  $('#champDestination').hidden = r.length < 2;
  const groupes = [...new Set(r.map((f) => f.groupe).filter(Boolean))].map((g) => [`g${g}`, r.filter((f) => f.groupe === g).length, g]).filter(([, n]) => n > 1);
  s.replaceChildren(...r.map((f) => new Option(nomImprimante(f), f.id)), ...groupes.map(([v, n, g]) => new Option(L(`Groupe ${g} (${n} imprimantes)`, `Group ${g} (${n} printers)`), v)),
    ...(r.length > 1 && !groupes.some(([, n]) => n === r.length) ? [new Option(L(`Toutes les imprimantes (${r.length})`, `All printers (${r.length})`), '*')] : []));
  s.value = [...s.options].some((o) => o.value === avant) ? avant : parc.active;
}
function destination() {
  const v = $('#destination').value, r = reliees();
  if (r.length < 2) return [laFiche()];
  return v === '*' ? r : v[0] === 'g' ? r.filter((f) => f.groupe === v.slice(1)) : r.filter((f) => f.id === v);
}
// L'une après l'autre, avec le résultat de chacune ; l'une qui refuse n'arrête pas les autres
async function envoyerAuGroupe(bouton, vers, chemin) {
  const m = $('#msgGcode'), melange = new Set(vers.map((f) => (f.modele ? grande(f.modele) : null))).size > 1;
  const oui = await T.dialog.ask(L(`Envoyer et imprimer ${cite(nomDe(chemin))} sur ${vers.length} imprimantes ?\n${vers.map(nomImprimante).join(', ')}\nVérifiez que chaque plateau est vide.`,
    `Send and print ${cite(nomDe(chemin))} on ${vers.length} printers?\n${vers.map(nomImprimante).join(', ')}\nCheck that every bed is empty.`)
    + (melange ? L('\nAttention : ces imprimantes n’ont pas toutes la même taille. Un fichier est tranché pour un seul modèle.', '\nWarning: these printers are not all the same size. A file is sliced for one model only.') : ''),
    { title: 'OneDrop PrintForge', kind: 'warning', okLabel: L('Imprimer', 'Print'), cancelLabel: L('Annuler', 'Cancel') });
  if (!oui) return;
  bouton.disabled = true; $('#lancerGcode').hidden = true;
  const lignes = [];
  let rate = false;
  for (const f of vers) {
    dire(m, [...lignes, L(`${nomImprimante(f)} : envoi…`, `${nomImprimante(f)}: sending…`)].join('\n'));
    try {
      const r = await pendant(invoke('envoyer_fichier', { chemin, id: f.id }));
      rate ||= !r.lance;
      lignes.push(`${nomImprimante(f)}${L(' : ', ': ')}${r.lance ? L('c’est parti.', 'started.') : L('reçu, mais elle ne peut pas le lancer maintenant.', 'received, but it can’t start it now.')}`);
    } catch (e) { rate = true; lignes.push(`${nomImprimante(f)}${L(' : ', ': ')}${e}`); }
  }
  dire(m, lignes.join('\n'), rate ? 'ko' : 'ok');
  bouton.disabled = false;
}

/* ---------- Ouverture d'une page (app.js, ouvrir) ---------- */
function montrerVue(vue) {
  const place = document.querySelector(`[data-place3d="${vue}"]`);
  if (place) { if (!place.contains(v3dBloc)) place.append(v3dBloc); charger3d(); }
  if (vue === 'accueil') { montrerRappel(); lireAutres(); }
  if (vue === 'entretien') montrerEntretien();
}

/* ---------- Démarrage ---------- */
T.app.getVersion().then((v) => { versionApp = v; $('#versionApp').textContent = ` · ${v}`; }).catch(() => {});
// Le code Rust apprend la langue avant tout autre appel : ses messages arrivent dans celle de la page
invoke('langue', { anglais }).catch(() => {}).then(async () => {
  try { parc = await invoke('imprimantes_liste'); } catch (e) { dire($('#msgEtat'), String(e), 'ko'); }
  relireModele();
  montrerManuel();
  poserManuel($('#accueilGuides'), ['rail-x', 'plateau', 'buse', 'courroies'].map((g) => vignetteGuide(leGuide(g))).join(''));
  montrerParc();
  ouvrir(VUES.find((v) => v === memoire.lire('pf-vue') && !$('#onglet-' + v).hidden) || 'accueil');
  lireConfig(true).then(() => { montrerParc(); return lireEtat(); }).catch((e) => dire($('#msgEtat'), String(e), 'ko'));
  if (!versionsLues) actualiserVersions(); // déjà lancée si l'application rouvre sur la page Firmware
  invoke('maj_echec_precedent').catch(() => null).then((e) => { echecPrecedent = e; verifierMaj(false); });
});
