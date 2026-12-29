/* Onglet Thèmes : la bibliothèque des thèmes personnels de cet ordinateur (catégories libres, modèles à compléter),
   l’éditeur (couleurs, images, sons, aperçu de l’écran à l’échelle 1) et l’envoi à l’imprimante, par le réseau ou par
   une clé USB. Le format des fichiers est dans od3t.js ; la bibliothèque, PrusaLink et la clé passent par themes.rs.
   Utilise $, L, invoke, dire, cite, visible, locale et nomDe de app.js, chargé avant. */
(() => {
  const F = OD3T, W = F.W, H = F.H;
  const hex = (n) => '#' + n.toString(16).padStart(6, '0').toUpperCase();
  const ent = (h) => parseInt(String(h).slice(1), 16) || 0;
  const estHex = (h) => /^#[0-9a-f]{6}$/i.test(h || '');
  const hexes = (c) => Object.fromEntries(F.COLORS.map((k) => [k, hex(c[k])]));
  const copie = (v) => JSON.parse(JSON.stringify(v));
  const octetsDe = (t) => new TextEncoder().encode(t).length;
  const couper = (t, max) => { let s = [...t]; while (octetsDe(s.join('')) > max) s.pop(); return s.join(''); };
  const taille = (n) => (n >= 1048576 ? `${(n / 1048576).toLocaleString(locale, { maximumFractionDigits: 1 })} ${L('Mo', 'MB')}`
    : `${Math.max(1, Math.round(n / 1024))} ${L('Ko', 'KB')}`);
  const nouvelId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
  const MES_THEMES = L('Mes thèmes', 'My themes');
  function el(tag, props = {}, ...enfants) {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...enfants.filter((x) => x != null));
    return e;
  }
  const bouton = (texte, action, principal = false) =>
    el('button', { type: 'button', className: 'bouton' + (principal ? ' principal' : ''), textContent: texte, onclick: action });
  function pastilles(couleurs) {
    return el('div', { className: 'pastilles' }, ...F.COLORS.map((k) => { const s = el('span'); s.style.background = hex(couleurs[k]); return s; }));
  }

  /* ---------- Sons et modèles ---------- */
  const MOMENTS = [['boot', 'Démarrage', 'Start-up'], ['confirm', 'Confirmation', 'Confirm'], ['back', 'Retour', 'Back'], ['error', 'Erreur', 'Error'],
    ['alert', 'Alerte', 'Alert'], ['print_done', 'Impression terminée', 'Print finished'], ['calib_done', 'Calibration réussie', 'Calibration done'],
    ['tap', 'Toucher l’écran', 'Screen tap']];
  // Le buzzer sonne net de 392 à 2 637 Hz (§ 2.3) : les mélodies restent dans cette plage
  const MELODIES = {
    bip: ['Bip', 'Beep', [[1568, 60]]],
    double: ['Double bip', 'Double beep', [[1175, 40], [1568, 70]]],
    montee: ['Montée', 'Rising', [[659, 90], [784, 90], [988, 140], [1319, 220]]],
    descente: ['Descente', 'Falling', [[1319, 90], [988, 90], [784, 140], [659, 220]]],
    fanfare: ['Fanfare', 'Fanfare', [[784, 100], [988, 100], [1175, 100], [1568, 320]]],
    alerte: ['Alerte', 'Alert', [[1760, 150], [0, 80], [1760, 150], [0, 80], [1760, 150]]],
    erreur: ['Erreur', 'Error', [[587, 200], [440, 350]]],
    feux: ['Feux de départ', 'Start lights', [[880, 150], [0, 350], [880, 150], [0, 350], [880, 150], [0, 350], [1760, 500]]],
    marseillaise: ['La Marseillaise', 'La Marseillaise', [[587, 130], [0, 20], [587, 80], [0, 20], [587, 130], [784, 280], [0, 20], [784, 280],
      [880, 280], [0, 20], [880, 280], [1175, 420], [988, 140], [784, 300]]],
    clic: ['Clic', 'Click', [[2093, 15]]],
  };
  const NOMS = L('Do Do# Ré Ré# Mi Fa Fa# Sol Sol# La La# Si', 'C C# D D# E F F# G G# A A# B').split(' ');
  const NOTES = Array.from({ length: 34 }, (_, i) => { const m = 67 + i; return [Math.round(440 * 2 ** ((m - 69) / 12)), NOMS[m % 12] + (Math.floor(m / 12) - 1)]; });
  const DUREES = [20, 50, 100, 150, 200, 300, 400, 600, 800, 1000];
  const sons = (boot) => ({ boot: MELODIES[boot][2], confirm: MELODIES.double[2], error: MELODIES.erreur[2], print_done: MELODIES.fanfare[2] });
  // Les gris de nos thèmes d’écuries et les bleus de nos équipes de France (utils/od3d/themes_od3d.py), avec leur accent
  const GRIS = { page_top: 0x16171B, page_bottom: 0x060708, surface: 0x292B2F, tab_bar: 0x090A0B };
  const BLEUS = { page_top: 0x12171F, page_bottom: 0x04060A, surface: 0x262A34, tab_bar: 0x07090E };
  const f1 = (n) => L(`${n} F1 fond d’écran`, `${n} F1 wallpaper`);
  const GROUPES = [
    { titre: L('Écuries de F1', 'F1 teams'), categorie: L('Mes écuries F1', 'My F1 teams'), fond: GRIS, sons: sons('feux'),
      modeles: [['McLaren', 0xFF8000], ['Ferrari', 0xFF5764], ['Red Bull', 0xFFC906], ['Mercedes', 0x27F4D2], ['Aston Martin', 0xCEDC00],
        ['Alpine', 0x179DD0], ['Williams', 0x64C4FF], ['Racing Bulls', 0x6692FF], ['Haas', 0xFF5A66], ['Audi', 0xFF556C], ['Cadillac', 0xE6E7EA],
        ['Renault', 0xFFD200]].map(([n, a]) => [n, a, f1(n)]) },
    { titre: L('Pilotes de F1', 'F1 drivers'), categorie: L('Mes pilotes F1', 'My F1 drivers'), fond: GRIS, sons: sons('feux'),
      modeles: [['Michael Schumacher', 0xFF5764], ['Lewis Hamilton', 0x27F4D2], ['Max Verstappen', 0xFF8A1F], ['Sebastian Vettel', 0xFFC906],
        ['Alain Prost', 0xFF5A66], ['Fernando Alonso', 0x4FB3FF], ['Kimi Räikkönen', 0xE6B84A]].map(([n, a]) => [n, a, f1(n)]) },
    { titre: L('Équipe de France', 'Team France'), categorie: L('Mes équipes de France', 'My Team France'), fond: BLEUS, sons: sons('marseillaise'),
      modeles: [['France football', 0x5790FF, L('équipe de France de football fond d’écran', 'France national football team wallpaper')],
        ['France rugby', 0x6FA0FF, L('équipe de France de rugby fond d’écran', 'France national rugby team wallpaper')]] },
  ];

  let audio = null;
  // L’onde carrée approche le buzzer de l’imprimante
  function jouer(notes) {
    const Contexte = window.AudioContext || window.webkitAudioContext;
    if (!Contexte || !notes.length) return;
    audio = audio || new Contexte();
    let t = audio.currentTime + 0.05;
    for (const [hz, ms] of notes) {
      if (hz) {
        const o = audio.createOscillator(), g = audio.createGain();
        o.type = 'square'; o.frequency.value = hz; g.gain.value = 0.05;
        o.connect(g).connect(audio.destination);
        o.start(t); o.stop(t + ms / 1000);
      }
      t += ms / 1000;
    }
  }

  async function chercherImage(mots) {
    // le navigateur de l’utilisateur ; l’application ne télécharge jamais l’image elle-même
    const url = 'https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(mots);
    try { await T.opener.openUrl(url); } catch { dire($('#msgEditeur'), url); }
  }

  /* ---------- Bibliothèque ---------- */
  let biblio = { themes: [], categories: [] }, surImprimante = null;
  const choixCle = new Set();
  const doublon = (nom, categorie, id) => biblio.themes.some((t) => t.id !== id && t.nom === nom && t.categorie === categorie);
  const couleursDe = (t) => Object.fromEntries(F.COLORS.map((k) => [k, ent(estHex(t.couleurs?.[k]) ? t.couleurs[k] : '#000000')]));
  function categories() {
    const toutes = [...biblio.categories, ...biblio.themes.map((t) => t.categorie)].filter((c) => typeof c === 'string' && c);
    return [...new Set(toutes)].sort((a, b) => a.localeCompare(b, locale));
  }

  async function chargerBibliotheque() {
    try {
      const b = await invoke('themes_bibliotheque');
      biblio = { themes: b.themes.filter((t) => typeof t.nom === 'string').map((t) => ({ ...t, categorie: typeof t.categorie === 'string' ? t.categorie : '' })), categories: b.categories };
    } catch (e) { dire($('#msgThemes'), String(e), 'ko'); }
    biblio.themes.sort((a, b) => a.nom.localeCompare(b.nom, locale));
    afficherBibliotheque();
  }

  function etatSur(t) {
    if (!surImprimante) return '';
    const crc = surImprimante.get(t.empreinte?.id);
    return crc === undefined ? L('Pas sur l’imprimante', 'Not on the printer')
      : crc === t.empreinte.crc ? L('Sur l’imprimante, à jour', 'On the printer, up to date') : L('Sur l’imprimante, ancienne version', 'On the printer, older version');
  }

  function tuileTheme(t) {
    const image = String(t.apercu || '').startsWith('data:image/') ? el('img', { src: t.apercu, alt: '' }) : pastilles(couleursDe(t));
    return el('article', { className: 'tuile' }, image, el('b', { textContent: t.nom }),
      el('span', { className: 'muet', textContent: [taille(t.empreinte?.taille || 0), etatSur(t)].filter(Boolean).join(' · ') }),
      el('div', { className: 'ligne' },
        bouton(L('Modifier', 'Edit'), () => modifier(t)),
        bouton(L('Envoyer', 'Send'), (ev) => envoyerTheme(t, ev.currentTarget)),
        bouton(L('Dupliquer', 'Duplicate'), () => dupliquer(t)),
        bouton(L('Exporter…', 'Export…'), () => exporter(t)),
        bouton(L('Supprimer', 'Delete'), () => supprimer(t))));
  }

  function afficherBibliotheque() {
    $('#themesListe').replaceChildren(...(biblio.themes.length ? ['', ...categories()].flatMap((cat) => {
      const themes = biblio.themes.filter((t) => t.categorie === cat);
      return themes.length ? [el('h3', { textContent: cat || MES_THEMES }), el('div', { className: 'tuiles' }, ...themes.map(tuileTheme))] : [];
    }) : [el('p', { className: 'muet', textContent: L('Aucun thème pour l’instant : créez-en un, partez d’un modèle ci-dessous, ou importez un fichier .od3t.',
      'No theme yet: create one, start from a template below, or import a .od3t file.') })]));
    afficherCategories();
    $('#cleChoix').replaceChildren(...biblio.themes.map((t) => {
      const c = el('input', { type: 'checkbox', checked: choixCle.has(t.id) });
      c.onchange = () => (c.checked ? choixCle.add(t.id) : choixCle.delete(t.id));
      return el('label', { className: 'case' }, c, el('span', { textContent: `${t.nom} · ${t.categorie || MES_THEMES}` }));
    }));
  }

  async function sauver(meta, sources, octets, resume) {
    const m = { ...meta, empreinte: { id: resume.id, crc: resume.crc, taille: resume.taille }, modifie: Date.now() };
    await invoke('theme_enregistrer', { id: m.id, meta: m, sources, od3t: Array.from(octets) });
  }

  async function supprimer(t) {
    const oui = await T.dialog.ask(L(`Supprimer ${cite(t.nom)} de cet ordinateur ? S’il est sur l’imprimante, il y reste jusqu’à ce que vous l’en retiriez.`,
      `Delete ${cite(t.nom)} from this computer? If it is on the printer, it stays there until you remove it.`),
      { title: 'OneDrop PrintForge', kind: 'warning', okLabel: L('Supprimer', 'Delete'), cancelLabel: L('Annuler', 'Cancel') });
    if (!oui) return;
    try { await invoke('theme_supprimer', { id: t.id }); choixCle.delete(t.id); dire($('#msgThemes'), ''); }
    catch (e) { dire($('#msgThemes'), String(e), 'ko'); }
    chargerBibliotheque();
  }

  async function dupliquer(t) {
    const m = $('#msgThemes');
    try {
      const nom = (k) => { const fin = k > 1 ? L(` (copie ${k})`, ` (copy ${k})`) : L(' (copie)', ' (copy)'); return couper(t.nom, 31 - octetsDe(fin)) + fin; };
      let k = 1;
      while (doublon(nom(k), t.categorie)) k++;
      const [octets, sources] = await Promise.all([invoke('theme_fichier', { id: t.id }), invoke('theme_sources', { id: t.id })]);
      const r = F.renommer(Uint8Array.from(octets), nom(k), t.categorie);
      await sauver({ ...t, id: nouvelId(), nom: nom(k) }, sources, r.octets, r.resume);
      dire(m, L(`${cite(nom(k))} est créé.`, `${cite(nom(k))} is created.`), 'ok');
    } catch (e) { dire(m, String(e), 'ko'); }
    chargerBibliotheque();
  }

  async function exporter(t) {
    const m = $('#msgThemes');
    const propose = t.nom.replace(/[\\/:*?"<>|]/g, '_') + '.od3t';
    const chemin = await ouEnregistrer(propose, { name: L('Thème PrintForge OS', 'PrintForge OS theme'), extensions: ['od3t'] });
    if (!chemin) return;
    const nom = nomEnregistre(chemin, propose);
    try { await invoke('theme_exporter', { id: t.id, chemin }); dire(m, L(`${cite(t.nom)} est exporté : ${nom}.`, `${cite(t.nom)} is exported: ${nom}.`), 'ok'); }
    catch (e) { dire(m, String(e), 'ko'); }
  }

  // Les refus de od3t.js (codes de PrusaLink, § 5), en peu de mots
  function raison(e) {
    const r = { too_small: ['ce n’est pas un fichier de thème', 'it is not a theme file'], bad_magic: ['ce n’est pas un fichier de thème', 'it is not a theme file'],
      too_big: ['plus de 400 Ko', 'over 400 KB'], bad_version: ['version de fichier inconnue, mettez PrintForge à jour', 'unknown file version, update PrintForge'],
      bad_size: ['fichier abîmé ou coupé', 'damaged or cut file'], bad_layout: ['fichier abîmé ou coupé', 'damaged or cut file'], bad_crc: ['fichier abîmé ou coupé', 'damaged or cut file'],
      bad_name: ['nom illisible', 'unreadable name'], bad_category: ['catégorie illisible', 'unreadable category'],
      low_contrast: ['couleurs où le texte ne serait pas lisible', 'colours where the text would not be readable'], bad_colors: ['fond et cartes trop proches', 'background and cards too close'],
      bad_art: ['image de fond abîmée', 'damaged background image'], bad_tile: ['vignette abîmée', 'damaged thumbnail'], bad_boot: ['image de démarrage abîmée', 'damaged start-up image'],
      low_contrast_image: ['image de fond où le texte ne serait pas lisible', 'background image where the text would not be readable'],
      bad_sounds: ['sons hors limites (16 notes et 4 s par moment, 64 notes en tout)', 'sounds out of bounds (16 notes and 4 s per moment, 64 notes in all)'] }[e?.code];
    return r ? L(...r) : L('fichier illisible', 'unreadable file');
  }

  function enPng(rgba) { const t = toile(); t.getContext('2d').putImageData(new ImageData(rgba, W, H), 0, 0); return t.toDataURL('image/png'); }

  // Un fichier venu d’ailleurs : sa taille d’abord, sans le lire, puis tous les contrôles de l’imprimante
  async function importer(f) {
    const m = $('#msgThemes');
    if (f.size > F.MAX_FILE || f.size < 128)
      return dire(m, L(`${cite(f.name)} est refusé : ${f.size > F.MAX_FILE ? 'plus de 400 Ko' : 'ce n’est pas un fichier de thème'}.`,
        `${cite(f.name)} is refused: ${f.size > F.MAX_FILE ? 'over 400 KB' : 'it is not a theme file'}.`), 'ko');
    let octets, r;
    try { octets = new Uint8Array(await f.arrayBuffer()); r = F.lire(octets); }
    catch (e) { return dire(m, L(`${cite(f.name)} est refusé : ${raison(e)}.`, `${cite(f.name)} is refused: ${raison(e)}.`), 'ko'); }
    if (doublon(r.nom, r.categorie))
      return dire(m, L(`Vous avez déjà un thème ${cite(r.nom)} dans cette catégorie : renommez-le ou supprimez-le d’abord.`,
        `You already have a theme ${cite(r.nom)} in this category: rename or delete it first.`), 'ko');
    const fond = r.images.art && F.rgbaDe(r.images.art.pal, r.images.art.idx), boot = r.images.boot && F.rgbaDe(r.images.boot.pal, r.images.boot.idx);
    const source = (rgba) => (rgba ? { image: enPng(rgba), zoom: 100, dx: 0, dy: 0 } : null);
    try {
      await sauver({ id: nouvelId(), nom: r.nom, categorie: r.categorie, couleurs: hexes(r.couleurs), led: r.led == null ? null : hex(r.led), sons: r.sons,
        recherche: '', apercu: miniature(r.couleurs, fond) }, { fond: source(fond), demarrage: source(boot) }, octets, r);
      dire(m, L(`${cite(r.nom)} est ajouté à vos thèmes.`, `${cite(r.nom)} is added to your themes.`), 'ok');
    } catch (e) { dire(m, String(e), 'ko'); }
    chargerBibliotheque();
  }
  $('#themeImporter').onclick = () => $('#themeFichier').click();
  $('#themeFichier').onchange = (ev) => { const f = ev.target.files[0]; ev.target.value = ''; if (f) importer(f); };

  /* ---------- Catégories ---------- */
  function erreurCategorie(cat, ancienne) {
    if (!cat) return L('Donnez un nom à la catégorie.', 'Give the category a name.');
    if (octetsDe(cat) > 23) return L(`Nom trop long : 23 octets au plus (${octetsDe(cat)} ici ; une lettre accentuée en compte 2).`, `Name too long: 23 bytes at most (${octetsDe(cat)} here; an accented letter counts 2).`);
    if (/[\u0000-\u001F\u007F]/.test(cat)) return L('Le nom contient un caractère invisible : retirez-le.', 'The name contains an invisible character: remove it.');
    if (cat !== ancienne && categories().includes(cat)) return L(`La catégorie ${cite(cat)} existe déjà.`, `The category ${cite(cat)} already exists.`);
    return '';
  }

  function afficherCategories() {
    $('#categoriesListe').replaceChildren(...categories().map((cat) => {
      const champ = el('input', { type: 'text', value: cat, maxLength: 23, autocomplete: 'off', spellcheck: false });
      champ.setAttribute('aria-label', L(`Nom de la catégorie ${cat}`, `Name of the category ${cat}`));
      const n = biblio.themes.filter((t) => t.categorie === cat).length;
      return el('div', {}, champ, el('span', { className: 'muet', textContent: L(`${n} thème${n > 1 ? 's' : ''}`, `${n} theme${n > 1 ? 's' : ''}`) }),
        bouton(L('Renommer', 'Rename'), (ev) => renommerCategorie(cat, champ.value.trim(), ev.currentTarget)),
        n ? null : bouton(L('Retirer', 'Remove'), () => ecrireCategories(categories().filter((c) => c !== cat))));
    }));
  }

  async function ecrireCategories(liste, texte = '') {
    try { await invoke('themes_categories', { categories: liste }); biblio.categories = liste; dire($('#msgCategories'), texte, 'ok'); }
    catch (e) { dire($('#msgCategories'), String(e), 'ko'); }
    afficherBibliotheque();
  }

  $('#categorieAjouter').onclick = () => {
    const cat = $('#categorieNouvelle').value.trim(), e = erreurCategorie(cat);
    if (e) return dire($('#msgCategories'), e, 'ko');
    $('#categorieNouvelle').value = '';
    ecrireCategories([...categories(), cat], L(`Catégorie ${cite(cat)} ajoutée.`, `Category ${cite(cat)} added.`));
  };

  // Le nom de la catégorie est dans l’en-tête de chaque fichier : seul l’en-tête change, les images restent
  async function renommerCategorie(ancienne, nouvelle, b) {
    const m = $('#msgCategories');
    if (nouvelle === ancienne) return;
    const e = erreurCategorie(nouvelle, ancienne), meme = biblio.themes.find((t) => t.categorie === ancienne && doublon(t.nom, nouvelle));
    if (e) return dire(m, e, 'ko');
    if (meme) return dire(m, L(`${cite(nouvelle)} a déjà un thème ${cite(meme.nom)} : renommez l’un des deux d’abord.`, `${cite(nouvelle)} already has a theme ${cite(meme.nom)}: rename one of them first.`), 'ko');
    b.disabled = true;
    try {
      for (const t of biblio.themes.filter((x) => x.categorie === ancienne)) {
        const r = F.renommer(Uint8Array.from(await invoke('theme_fichier', { id: t.id })), t.nom, nouvelle);
        await sauver({ ...t, categorie: nouvelle }, null, r.octets, r.resume);
      }
      await invoke('themes_categories', { categories: categories().map((c) => (c === ancienne ? nouvelle : c)) });
      dire(m, L(`Catégorie renommée en ${cite(nouvelle)}. Synchronisez l’imprimante pour l’y voir aussi.`, `Category renamed to ${cite(nouvelle)}. Synchronise the printer to see it there too.`), 'ok');
    } catch (e2) { dire(m, String(e2), 'ko'); }
    b.disabled = false;
    chargerBibliotheque();
  }

  /* ---------- Modèles ---------- */
  function depuisModele(g, nom, accent, mots) {
    ouvrirEditeur({ id: nouvelId(), nouveau: true, nom, categorie: g.categorie, couleurs: { accent, ...g.fond }, led: null, sons: copie(g.sons),
      recherche: mots, fond: null, demarrage: null });
  }
  $('#modelesListe').replaceChildren(...GROUPES.flatMap((g) => [el('h3', { textContent: g.titre }), el('div', { className: 'tuiles' },
    ...g.modeles.map(([nom, accent, mots]) => el('article', { className: 'tuile' }, pastilles({ accent, ...g.fond }), el('b', { textContent: nom }),
      el('div', { className: 'ligne' }, bouton(L('Utiliser ce modèle', 'Use this template'), () => depuisModele(g, nom, accent, mots)),
        bouton(L('Chercher une image', 'Search for an image'), () => chercherImage(mots))))))]));

  /* ---------- Sur l’imprimante ---------- */
  async function lireImprimante() {
    const r = await invoke('themes_imprimante'), n = (v) => (Number.isFinite(v) ? v : 0);
    // une réponse du réseau : seulement des textes et des nombres, montrés comme du texte
    const themes = r.themes.filter((t) => t && typeof t.id === 'string');
    surImprimante = new Map(themes.map((t) => [t.id, t.crc]));
    $('#placeImprimante').textContent = L(`Place libre : ${taille(n(r.free))} sur ${taille(n(r.budget))}. Thèmes : ${themes.length} sur ${n(r.max)} au plus.`,
      `Free space: ${taille(n(r.free))} of ${taille(n(r.budget))}. Themes: ${themes.length} of ${n(r.max)} at most.`);
    $('#imprimanteListe').replaceChildren(...themes.map((t) => el('div', {},
      el('span', { textContent: [String(t.name), String(t.category || '') || MES_THEMES, taille(n(t.size)), t.active ? L('en place', 'in use') : ''].filter(Boolean).join(' · ') }),
      bouton(L('Retirer', 'Remove'), (ev) => retirerDeImprimante(t, ev.currentTarget)))));
    afficherBibliotheque();
    return themes;
  }

  $('#imprimanteLire').onclick = async (ev) => {
    const b = ev.currentTarget, m = $('#msgImprimanteThemes');
    b.disabled = true; dire(m, L('Lecture des thèmes de l’imprimante…', 'Reading the printer’s themes…'));
    try { const t = await lireImprimante(); dire(m, t.length ? '' : L('Aucun thème personnel sur l’imprimante.', 'No custom theme on the printer.')); }
    catch (e) { dire(m, String(e), 'ko'); }
    b.disabled = false;
  };

  async function retirerDeImprimante(t, b) {
    const m = $('#msgImprimanteThemes');
    const oui = await T.dialog.ask(L(`Retirer ${cite(t.name)} de l’imprimante ? S’il est en place, l’imprimante repasse au thème Classique.`,
      `Remove ${cite(t.name)} from the printer? If it is in use, the printer goes back to the Classic theme.`),
      { title: 'OneDrop PrintForge', kind: 'warning', okLabel: L('Retirer', 'Remove'), cancelLabel: L('Annuler', 'Cancel') });
    if (!oui) return;
    b.disabled = true;
    try { await invoke('theme_retirer', { idImprimante: t.id }); dire(m, L(`${cite(t.name)} est retiré de l’imprimante.`, `${cite(t.name)} is removed from the printer.`), 'ok'); await lireImprimante(); }
    catch (e) { dire(m, String(e), 'ko'); }
    b.disabled = false;
  }

  async function envoyerTheme(t, b) {
    const m = $('#msgThemes');
    b.disabled = true; dire(m, L(`Envoi de ${cite(t.nom)} à l’imprimante…`, `Sending ${cite(t.nom)} to the printer…`));
    try {
      await pendant(invoke('theme_envoyer', { id: t.id }));
      dire(m, L(`${cite(t.nom)} est sur l’imprimante : choisissez-le dans Réglages › Écran › Thème.`, `${cite(t.nom)} is on the printer: choose it in Settings › Display › Theme.`), 'ok');
      lireImprimante().catch(() => {});
    } catch (e) { dire(m, String(e), 'ko'); }
    b.disabled = false;
  }

  // Envoie ce qui manque : les thèmes absents de l’imprimante, ou qui y sont dans une autre version (même id, autre somme)
  $('#synchroniser').onclick = async (ev) => {
    const b = ev.currentTarget, m = $('#msgImprimanteThemes');
    b.disabled = true; dire(m, L('Lecture des thèmes de l’imprimante…', 'Reading the printer’s themes…'));
    let envoyes = 0;
    try {
      await lireImprimante();
      const manquants = biblio.themes.filter((t) => surImprimante.get(t.empreinte?.id) !== t.empreinte?.crc);
      for (const t of manquants) {
        dire(m, L(`Envoi de ${cite(t.nom)} (${envoyes + 1} sur ${manquants.length})…`, `Sending ${cite(t.nom)} (${envoyes + 1} of ${manquants.length})…`));
        await pendant(invoke('theme_envoyer', { id: t.id }));
        envoyes++;
      }
      dire(m, envoyes ? L(`${envoyes} thème${envoyes > 1 ? 's' : ''} envoyé${envoyes > 1 ? 's' : ''} : l’imprimante a tous vos thèmes.`, `${envoyes} theme${envoyes > 1 ? 's' : ''} sent: the printer has all your themes.`)
        : L('L’imprimante a déjà tous vos thèmes, à jour.', 'The printer already has all your themes, up to date.'), 'ok');
    } catch (e) {
      dire(m, (envoyes ? L(`${envoyes} envoyé${envoyes > 1 ? 's' : ''}, puis arrêt : `, `${envoyes} sent, then stopped: `) : '') + String(e), 'ko');
    }
    b.disabled = false;
    if (envoyes) lireImprimante().catch(() => {});
  };

  /* ---------- Par clé USB ---------- */
  let cleVue = null, ecritureCle = false;
  async function surveillerCle() {
    if (android || !visible('themes') || !$('#editeur').hidden || ecritureCle) return;
    let cles;
    try { cles = await invoke('firmware_cles'); } catch { return; }
    const cle = cles.find((c) => !c.probleme) || cles[0];
    cleVue = cle && !cle.probleme ? cle : null;
    $('#cleThemes').textContent = !cle ? L('Branchez une clé USB.', 'Plug in a USB drive.')
      : cle.probleme ? L(`La clé ${cite(cle.nom)} ne convient pas : ${cle.probleme}.`, `The drive ${cite(cle.nom)} won’t do: ${cle.probleme}.`)
      : L(`Clé ${cite(cle.nom)} branchée.`, `Drive ${cite(cle.nom)} plugged in.`);
    $('#themesCle').hidden = !cleVue;
  }
  setInterval(surveillerCle, 2000);

  $('#themesCle').onclick = async (ev) => {
    const b = ev.currentTarget, m = $('#msgCleThemes'), cle = cleVue, ids = biblio.themes.filter((t) => choixCle.has(t.id)).map((t) => t.id);
    if (!cle) return;
    if (!ids.length) return dire(m, L('Cochez d’abord les thèmes à mettre sur la clé.', 'First tick the themes to put on the drive.'), 'ko');
    const n = ids.length;
    if (!(await accordCle(L(`Écrire ${n} thème${n > 1 ? 's' : ''} sur la clé ${cite(cle.nom)} ?\nDans son dossier OD3D_THEMES.\nPuis la clé sera éjectée.`,
      `Write ${n} theme${n > 1 ? 's' : ''} to the drive ${cite(cle.nom)}?\nIn its OD3D_THEMES folder.\nThen the drive will be ejected.`)))) return dire(m, RIEN_ECRIT);
    b.disabled = true; ecritureCle = true;
    dire(m, L(`Écriture sur la clé ${cite(cle.nom)}…`, `Writing to the drive ${cite(cle.nom)}…`));
    try {
      const r = await invoke('themes_cle', { cle: cle.chemin, ids });
      const importer = L('Réglages › Écran › Thème › Importer depuis la clé', 'Settings › Display › Theme › Import from the drive');
      const trop = r.total > 11 ? L(` Le dossier OD3D_THEMES de la clé contient ${r.total} thèmes : l’imprimante n’en montre que 11.`, ` The drive’s OD3D_THEMES folder holds ${r.total} themes: the printer shows only 11.`) : '';
      dire(m, L(`${r.ecrits} thème${r.ecrits > 1 ? 's' : ''} sur la clé`, `${r.ecrits} theme${r.ecrits > 1 ? 's' : ''} on the drive`)
        + (r.ejectee ? L(`, qui est éjectée : branchez-la sur l’imprimante, puis ${importer}.`, `, which is ejected: plug it into the printer, then ${importer}.`)
          : r.ejectee === false ? L(', mais elle n’a pas pu être éjectée : éjectez-la avant de la retirer.', ', but it could not be ejected: eject it before removing it.')
          : L(` : éjectez-la, branchez-la sur l’imprimante, puis ${importer}.`, `: eject it, plug it into the printer, then ${importer}.`)) + trop, 'ok');
    } catch (e) { dire(m, String(e), 'ko'); }
    b.disabled = false; ecritureCle = false;
  };

  /* ---------- Éditeur ---------- */
  let ed = null, minuteur = 0, numero = 0, calme = null, choixImage = 'fond', prise = null;
  const ouverts = new Set();
  function toile(w = W, h = H) { return Object.assign(document.createElement('canvas'), { width: w, height: h }); }

  function ouvrirEditeur(e) {
    ed = e;
    ouverts.clear();
    $('#editeurTitre').textContent = e.nouveau ? L('Nouveau thème', 'New theme') : L(`Modifier ${cite(e.nom)}`, `Edit ${cite(e.nom)}`);
    $('#edNom').value = e.nom;
    $('#edCategorie').replaceChildren(new Option(MES_THEMES, ''), ...[...new Set([...categories(), e.categorie].filter(Boolean))].map((c) => new Option(c, c)));
    $('#edCategorie').value = e.categorie;
    afficherCouleurs();
    $('#edLed').checked = e.led != null;
    $('#c-led').value = hex(e.led ?? e.couleurs.accent).toLowerCase();
    $('#chercherImage').hidden = !e.recherche;
    $('#motsCles').textContent = e.recherche ? L(`Mots-clés : ${cite(e.recherche)}`, `Keywords: ${cite(e.recherche)}`) : '';
    choisirVue('accueil');
    afficherCadres(); afficherSons();
    dire($('#msgEditeur'), ''); dire($('#msgNom'), '');
    $('#bibliotheque').hidden = true; $('#editeur').hidden = false;
    $('#themes').scrollTop = 0;
    rendre();
  }
  function fermerEditeur() { ed = null; calme = null; $('#editeur').hidden = true; $('#bibliotheque').hidden = false; }
  $('#edFermer').onclick = fermerEditeur;
  $('#themeNouveau').onclick = () => ouvrirEditeur({ id: nouvelId(), nouveau: true, nom: '', categorie: '', couleurs: { accent: 0xFA6831, ...GRIS },
    led: null, sons: {}, recherche: '', fond: null, demarrage: null });

  async function modifier(t) {
    const s = await invoke('theme_sources', { id: t.id }).catch(() => ({}));
    ouvrirEditeur({ id: t.id, nouveau: false, nom: t.nom, categorie: t.categorie, couleurs: couleursDe(t), led: estHex(t.led) ? ent(t.led) : null,
      sons: copie(t.sons || {}), recherche: t.recherche || '', fond: await cadreDeSource(s?.fond), demarrage: await cadreDeSource(s?.demarrage) });
  }

  // Nom et catégorie : 31 et 23 octets UTF-8 au plus ; même nom et même catégorie = même thème sur l’imprimante
  function erreurNom() {
    const nom = ed.nom.trim();
    if (!nom) return L('Donnez un nom au thème.', 'Give the theme a name.');
    if (octetsDe(nom) > 31) return L(`Nom trop long : 31 octets au plus (${octetsDe(nom)} ici ; une lettre accentuée en compte 2).`, `Name too long: 31 bytes at most (${octetsDe(nom)} here; an accented letter counts 2).`);
    if (/[\u0000-\u001F\u007F]/.test(nom)) return L('Le nom contient un caractère invisible : retirez-le.', 'The name contains an invisible character: remove it.');
    if (doublon(nom, ed.categorie, ed.id)) return L(`Un autre de vos thèmes s’appelle déjà ${cite(nom)} dans cette catégorie : sur l’imprimante, l’un remplacerait l’autre. Changez le nom.`,
      `Another of your themes is already called ${cite(nom)} in this category: on the printer, one would replace the other. Change the name.`);
    return '';
  }
  function verifierNom() {
    const e = erreurNom();
    dire($('#msgNom'), e || (/[^ -ɏ]/u.test(ed.nom) ? L('Certains caractères s’afficheront « ? » sur l’imprimante, qui dessine les lettres latines et leurs accents.',
      'Some characters will show as “?” on the printer, which draws Latin letters and their accents.') : ''), e ? 'ko' : '');
  }
  $('#edNom').oninput = () => { ed.nom = $('#edNom').value; verifierNom(); };
  $('#edCategorie').onchange = () => { ed.categorie = $('#edCategorie').value; verifierNom(); };

  /* Couleurs et contraste en direct */
  const REGLES = {
    muet_haut: ['Texte gris sur le haut du fond', 'Grey text on the top of the background'], muet_bas: ['Texte gris sur le bas du fond', 'Grey text on the bottom of the background'],
    muet_cartes: ['Texte gris sur les cartes', 'Grey text on the cards'], muet_onglets: ['Texte gris sur la barre d’onglets', 'Grey text on the tab bar'],
    accent_cartes: ['Accent sur les cartes', 'Accent on the cards'], accent_haut: ['Accent sur le haut du fond', 'Accent on the top of the background'],
    sur_accent: ['Texte sur l’accent', 'Text on the accent'], distinctes: ['Fond, cartes et barre d’onglets bien distincts', 'Background, cards and tab bar distinct'],
  };
  function afficherCouleurs() { for (const k of F.COLORS) $('#c-' + k).value = hex(ed.couleurs[k]).toLowerCase(); }
  function afficherContrastes() {
    const r = F.regles(ed.couleurs), nb = (v) => v.toLocaleString(locale, { maximumFractionDigits: 1 });
    $('#contrastes').replaceChildren(...r.map((x) => el('li', { className: x.ok ? '' : 'ko', textContent: L(...REGLES[x.cle]) + (x.cle === 'distinctes'
      ? (x.ok ? L(' : oui', ': yes') : L(' : non, trop proches', ': no, too close'))
      : ` : ${nb(x.rapport)}:1` + (x.ok ? L(', lisible', ', readable') : L(', trop faible (4,5:1 au moins)', ', too low (4.5:1 at least)'))) })));
    $('#corriger').hidden = r.every((x) => x.ok);
  }
  for (const k of F.COLORS) $('#c-' + k).oninput = (ev) => { ed.couleurs[k] = ent(ev.target.value); planifier(); };
  $('#edLed').onchange = () => { ed.led = $('#edLed').checked ? ent($('#c-led').value) : null; };
  $('#c-led').oninput = () => { $('#edLed').checked = true; ed.led = ent($('#c-led').value); };
  $('#corriger').onclick = () => {
    ed.couleurs = F.corriger(ed.couleurs);
    afficherCouleurs(); rendre();
    dire($('#msgEditeur'), L('Couleurs corrigées : l’imprimante les acceptera.', 'Colours fixed: the printer will accept them.'), 'ok');
  };

  /* Images : cadrage (zoom, position) dans l’écran de 480 × 320, comme l’outil d’image de démarrage */
  const vueApercu = () => document.querySelector('input[name=vueApercu]:checked').value;
  function choisirVue(v) { document.querySelector(`input[name=vueApercu][value=${v}]`).checked = true; }
  const couverture = (c) => Math.max(W / c.image.width, H / c.image.height) * c.zoom / 100;
  function borner(c) {
    const e = couverture(c);
    c.dx = Math.min(0, Math.max(W - c.image.width * e, c.dx));
    c.dy = Math.min(0, Math.max(H - c.image.height * e, c.dy));
  }
  function pixels(c) {
    const x = toile().getContext('2d', { willReadFrequently: true }), e = couverture(c);
    borner(c);
    x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
    x.imageSmoothingQuality = 'high';
    x.drawImage(c.image, c.dx, c.dy, c.image.width * e, c.image.height * e);
    return x.getImageData(0, 0, W, H).data;
  }
  const charger = (src) => new Promise((ok, ko) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => ko(L('Image illisible : essayez un fichier PNG ou JPEG.', 'Unreadable image: try a PNG or JPEG file.'));
    im.src = src;
  });
  async function cadreDeFichier(f) {
    if (!f || !/^image\//.test(f.type)) throw L('Ce fichier n’est pas une image (PNG, JPEG…).', 'This file is not an image (PNG, JPEG…).');
    const url = URL.createObjectURL(f);
    try {
      const im = await charger(url), k = Math.min(1, 1920 / Math.max(im.width, im.height));
      // gardée réduite (1 920 px au plus), assez pour un zoom de 400 %
      const t = toile(Math.max(1, Math.round(im.width * k)), Math.max(1, Math.round(im.height * k))), x = t.getContext('2d');
      x.imageSmoothingQuality = 'high';
      x.drawImage(im, 0, 0, t.width, t.height);
      const source = t.toDataURL('image/jpeg', 0.9), c = { n: ++numero, image: await charger(source), source, zoom: 100, dx: 0, dy: 0 }, e = couverture(c);
      c.dx = (W - c.image.width * e) / 2; c.dy = (H - c.image.height * e) / 2;
      return c;
    } finally { URL.revokeObjectURL(url); }
  }
  async function cadreDeSource(s) {
    if (!s || !String(s.image).startsWith('data:image/')) return null;
    try { return { n: ++numero, image: await charger(s.image), source: s.image, zoom: Number(s.zoom) || 100, dx: Number(s.dx) || 0, dy: Number(s.dy) || 0 }; }
    catch { return null; }
  }
  async function poser(quoi, f) {
    try {
      ed[quoi] = await cadreDeFichier(f);
      choisirVue(quoi === 'fond' ? 'accueil' : 'demarrage');
      afficherCadres(); rendre(); dire($('#msgEditeur'), '');
    } catch (e) { dire($('#msgEditeur'), String(e), 'ko'); }
  }
  const IMAGES = [['fond', '#depotFond', '#zoomFond', '#retirerFond'], ['demarrage', '#depotDemarrage', '#zoomDemarrage', '#retirerDemarrage']];
  function afficherCadres() {
    for (const [quoi, depot, zoom, retirer] of IMAGES) {
      const c = ed[quoi];
      $(depot).firstElementChild.replaceChildren(...(c ? [el('img', { src: c.source, alt: '' })] : []));
      $(zoom).value = c ? c.zoom : 100; $(zoom).disabled = !c; $(retirer).hidden = !c;
    }
  }
  for (const [quoi, depot, zoom, retirer] of IMAGES) {
    const zone = $(depot);
    zone.ondragover = (e) => { e.preventDefault(); zone.classList.add('survol'); };
    zone.ondragleave = () => zone.classList.remove('survol');
    zone.ondrop = (e) => { e.preventDefault(); zone.classList.remove('survol'); poser(quoi, e.dataTransfer.files[0]); };
    $(retirer).onclick = () => { ed[quoi] = null; afficherCadres(); rendre(); };
    $(zoom).oninput = (ev) => {
      const c = ed[quoi];
      if (!c) return;
      const avant = couverture(c), cx = (W / 2 - c.dx) / avant, cy = (H / 2 - c.dy) / avant; // zoom autour du centre
      c.zoom = Number(ev.target.value);
      const apres = couverture(c);
      c.dx = W / 2 - cx * apres; c.dy = H / 2 - cy * apres;
      choisirVue(quoi === 'fond' ? 'accueil' : 'demarrage');
      planifier();
    };
  }
  for (const b of document.querySelectorAll('[data-choisir]')) b.onclick = () => { choixImage = b.dataset.choisir; $('#fichierImage').click(); };
  $('#fichierImage').onchange = (ev) => { const f = ev.target.files[0]; ev.target.value = ''; if (f) poser(choixImage, f); };
  $('#chercherImage').onclick = () => chercherImage(ed.recherche);
  // une image lâchée ailleurs dans la fenêtre ne doit pas l’ouvrir à la place de l’application
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => e.preventDefault());

  const apercu = $('#apercu');
  apercu.ondragover = (e) => e.preventDefault();
  apercu.ondrop = (e) => { e.preventDefault(); if (ed) poser(vueApercu() === 'demarrage' ? 'demarrage' : 'fond', e.dataTransfer.files[0]); };
  apercu.onpointerdown = (e) => {
    const c = ed && ed[vueApercu() === 'demarrage' ? 'demarrage' : 'fond'];
    if (!c) return;
    prise = { x: e.clientX - c.dx, y: e.clientY - c.dy, c };
    apercu.setPointerCapture(e.pointerId);
  };
  apercu.onpointermove = (e) => { if (!prise) return; prise.c.dx = e.clientX - prise.x; prise.c.dy = e.clientY - prise.y; borner(prise.c); planifier(); };
  apercu.onpointerup = apercu.onpointercancel = () => { prise = null; };
  for (const r of document.querySelectorAll('input[name=vueApercu]')) r.onchange = rendre;
  $('#voirZones').onchange = rendre;

  /* Aperçu : l’accueil de l’imprimante (fond, cartes de verre, barre d’onglets, bouton d’accent), ou le démarrage */
  function planifier() { clearTimeout(minuteur); minuteur = setTimeout(rendre, 40); }
  // le fond tel que l’imprimante le montrera (zones calmes, 256 couleurs), gardé tant que l’image et les couleurs restent
  function fondCalme() {
    const c = ed.fond;
    if (!c) return null;
    const cle = [c.n, c.zoom, c.dx, c.dy, ...F.COLORS.map((k) => ed.couleurs[k])].join();
    if (calme?.cle !== cle) {
      const px = pixels(c);
      let rgba = px;
      try { const q = F.calmer(px, ed.couleurs); rgba = F.rgbaDe(q.pal, q.idx); } catch { /* couleurs refusées : l’image telle quelle */ }
      calme = { cle, rgba };
    }
    return calme.rgba;
  }
  function rendre() {
    if (!ed) return;
    afficherContrastes();
    const x = apercu.getContext('2d');
    if (vueApercu() === 'demarrage') dessinerDemarrage(x, ed.couleurs, ed.demarrage ? pixels(ed.demarrage) : fondCalme());
    else dessinerAccueil(x, ed.couleurs, fondCalme(), $('#voirZones').checked);
  }

  function forme(x, rx, ry, rw, rh, r) { x.beginPath(); if (x.roundRect) x.roundRect(rx, ry, rw, rh, r); else x.rect(rx, ry, rw, rh); }
  function ecrire(x, t, tx, ty, couleur, { taille: px = 13, gras = true, align = 'left' } = {}) {
    x.font = `${gras ? 700 : 500} ${px}px -apple-system, "Segoe UI", system-ui, sans-serif`;
    x.textAlign = align; x.fillStyle = hex(couleur); x.fillText(t, tx, ty);
  }
  function fondUni(x, c) {
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, hex(c.page_top)); g.addColorStop(1, hex(c.page_bottom));
    x.fillStyle = g; x.fillRect(0, 0, W, H);
  }
  // Géométrie approchée de l’accueil (style_od3d.hpp) : les textes tombent dans les zones calmes du contrat
  function dessinerAccueil(x, c, fond, zones) {
    const p = F.palette(c);
    if (fond) x.putImageData(new ImageData(fond, W, H), 0, 0); else fondUni(x, c);
    // verre : l’image sous la couleur des cartes (150 sur 256), comme l’imprimante ; sans image, des cartes pleines
    const carte = (rx, ry, rw, rh, r = 12) => { x.globalAlpha = fond ? F.GLASS / 256 : 1; x.fillStyle = hex(p.surface); forme(x, rx, ry, rw, rh, r); x.fill(); x.globalAlpha = 1; };
    ecrire(x, L('Prête', 'Ready'), 12, 27, F.TEXT_SOFT, { taille: 15 });
    carte(231, 7, 174, 27, 13);
    ecrire(x, '215 °C · 60 °C', 318, 25, F.TEXT, { align: 'center' });
    ecrire(x, '12:34', 468, 27, F.TEXT_MUTED, { gras: false, align: 'right' });
    carte(8, 46, 464, 60);
    ['#E8E8E8', '#3A7BD5', '#E0463A', '#2E2E2E', '#F2C14E'].forEach((f, i) => {
      x.fillStyle = f; x.beginPath(); x.arc(44 + i * 78, 64, 11, 0, 7); x.fill();
      ecrire(x, 'PLA', 44 + i * 78, 98, i === 1 ? p.accent : F.TEXT_SOFT, { taille: 12, align: 'center' });
    });
    ecrire(x, 'MMU ›', 462, 98, F.TEXT_SOFT, { taille: 12, align: 'right' });
    carte(8, 110, 464, 110);
    const [wx, wy, ww, wh] = F.WIN; // la case d’aperçu du fichier montre l’image telle quelle
    if (fond) x.putImageData(new ImageData(fond, W, H), 0, 0, wx, wy, ww, wh); else { x.fillStyle = hex(p.thumb_back); x.fillRect(wx, wy, ww, wh); }
    ecrire(x, 'Benchy.bgcode', 212, 132, F.TEXT, { taille: 14 });
    ecrire(x, L('1 h 12 · PLA · 0,2 mm', '1 h 12 · PLA · 0.2 mm'), 212, 152, F.TEXT_MUTED, { taille: 12, gras: false });
    x.fillStyle = hex(p.accent); forme(x, 332, 170, 132, 40, 12); x.fill();
    ecrire(x, L('Imprimer', 'Print'), 398, 195, p.on_accent, { taille: 14, align: 'center' });
    [L('Fichiers', 'Files'), L('Contrôle', 'Control'), L('Atelier', 'Workshop')].forEach((t, i) => {
      carte(8 + i * 156, 224, 152, 48);
      x.fillStyle = hex(p.tile); forme(x, 16 + i * 156, 237, 22, 22, 6); x.fill();
      ecrire(x, t, 46 + i * 156, 253, F.TEXT_MUTED);
    });
    x.globalAlpha = fond ? F.TABS / 256 : 1; x.fillStyle = hex(p.tab_bar); x.fillRect(0, 276, W, 44); x.globalAlpha = 1;
    x.fillStyle = hex(p.accent); x.fillRect(30, 278, 60, 3);
    [L('Accueil', 'Home'), L('Imprimer', 'Print'), L('Atelier', 'Workshop'), L('Réglages', 'Settings')]
      .forEach((t, i) => ecrire(x, t, 60 + i * 120, 313, i ? F.TEXT_MUTED : p.accent, { taille: 12, align: 'center' }));
    if (zones) {
      x.strokeStyle = '#FA6831'; x.lineWidth = 2;
      for (const z of new Set(F.ZONES.map((r) => r.slice(0, 4).join()))) { const [a, b, cc, d] = z.split(',').map(Number); x.strokeRect(a + 1, b + 1, cc - a - 2, d - b - 2); }
    }
  }
  function dessinerDemarrage(x, c, image) {
    if (image) x.putImageData(new ImageData(image, W, H), 0, 0); else fondUni(x, c);
    // les 44 lignes du bas : la bande noire où le firmware écrit sa progression
    x.fillStyle = '#000'; x.fillRect(0, 276, W, 44);
    ecrire(x, L('Démarrage du firmware…', 'Firmware starting…'), W / 2, 294, F.TEXT_MUTED, { taille: 12, gras: false, align: 'center' });
    x.fillStyle = '#3A3D42'; forme(x, 60, 302, 360, 8, 4); x.fill();
    x.fillStyle = '#F2F2F2'; forme(x, 60, 302, 150, 8, 4); x.fill();
  }
  function miniature(c, fond) {
    const t = toile(), m = toile(240, 160);
    dessinerAccueil(t.getContext('2d'), c, fond, false);
    m.getContext('2d').drawImage(t, 0, 0, 240, 160);
    return m.toDataURL('image/jpeg', 0.85);
  }

  /* Sons : une mélodie par moment, toute faite ou note par note */
  const totalNotes = () => MOMENTS.reduce((s, [k]) => s + (ed.sons[k] || []).length, 0);
  function etatSons() {
    const trop = MOMENTS.filter(([k]) => (ed.sons[k] || []).reduce((s, [, ms]) => s + ms, 0) > 4000).map(([, fr, en]) => L(fr, en));
    if (trop.length) return [L(`Trop long (4 s au plus par moment) : ${trop.join(', ')}.`, `Too long (4 s at most per moment): ${trop.join(', ')}.`), 'ko'];
    if (totalNotes() > 64) return [L(`${totalNotes()} notes : 64 au plus en tout.`, `${totalNotes()} notes: 64 at most in all.`), 'ko'];
    return [L(`${totalNotes()} notes sur 64.`, `${totalNotes()} notes out of 64.`), 'muet'];
  }
  function afficherSons() {
    const [texte, genre] = etatSons();
    $('#sons').replaceChildren(...MOMENTS.map(([cue, fr, en]) => {
      const notes = ed.sons[cue] || [], choix = el('select');
      choix.append(new Option(L('Son d’origine', 'Original sound'), ''), ...Object.entries(MELODIES).map(([k, [f, e]]) => new Option(L(f, e), k)),
        new Option(L('Mes notes', 'My notes'), 'perso'));
      choix.value = !notes.length ? '' : Object.keys(MELODIES).find((k) => JSON.stringify(MELODIES[k][2]) === JSON.stringify(notes)) || 'perso';
      choix.setAttribute('aria-label', L(`Mélodie : ${fr}`, `Melody: ${en}`));
      choix.onchange = () => {
        if (choix.value === 'perso') { if (!notes.length) ed.sons[cue] = [[1568, 100]]; ouverts.add(cue); }
        else ed.sons[cue] = choix.value ? copie(MELODIES[choix.value][2]) : [];
        afficherSons();
      };
      const ligne = el('div', { className: 'son' }, el('span', { textContent: L(fr, en) }), choix,
        bouton(L('Écouter', 'Listen'), () => jouer(ed.sons[cue] || [])),
        bouton(ouverts.has(cue) ? L('Masquer les notes', 'Hide the notes') : L('Notes…', 'Notes…'), () => { if (!ouverts.delete(cue)) ouverts.add(cue); afficherSons(); }));
      if (ouverts.has(cue)) ligne.append(editeurNotes(cue));
      return ligne;
    }), el('p', { className: genre === 'ko' ? 'message ko' : 'muet', textContent: texte }));
  }
  function editeurNotes(cue) {
    const notes = (ed.sons[cue] = ed.sons[cue] || []), boite = el('div', { className: 'notes' });
    notes.forEach(([hz, ms], i) => {
      const n = el('select'), d = el('select');
      n.append(new Option(L('Silence', 'Rest'), '0'), ...NOTES.map(([f, nom]) => new Option(`${nom} (${f} Hz)`, String(f))));
      if (![...n.options].some((o) => Number(o.value) === hz)) n.append(new Option(`${hz} Hz`, String(hz)));
      d.append(...DUREES.map((v) => new Option(`${v} ms`, String(v))));
      if (!DUREES.includes(ms)) d.append(new Option(`${ms} ms`, String(ms)));
      n.value = String(hz); d.value = String(ms);
      n.setAttribute('aria-label', L(`Note ${i + 1}`, `Note ${i + 1}`));
      d.setAttribute('aria-label', L(`Durée de la note ${i + 1}`, `Length of note ${i + 1}`));
      n.onchange = () => { notes[i][0] = Number(n.value); afficherSons(); };
      d.onchange = () => { notes[i][1] = Number(d.value); afficherSons(); };
      boite.append(el('div', { className: 'ligne' }, n, d, bouton(L('Retirer', 'Remove'), () => { notes.splice(i, 1); afficherSons(); })));
    });
    const ajouter = bouton(L('Ajouter une note', 'Add a note'), () => { notes.push([notes.length ? notes[notes.length - 1][0] : 1568, 100]); afficherSons(); });
    ajouter.disabled = notes.length >= 16 || totalNotes() >= 64;
    boite.append(el('div', { className: 'ligne' }, ajouter, el('span', { className: 'muet', textContent: L(`${notes.length} sur 16`, `${notes.length} of 16`) })));
    return boite;
  }

  /* Enregistrer : le fichier fabriqué et relu comme l’imprimante, ou la raison du refus */
  $('#edEnregistrer').onclick = async (ev) => {
    const b = ev.currentTarget, m = $('#msgEditeur');
    ed.nom = $('#edNom').value.trim();
    const e = erreurNom();
    if (e) { verifierNom(); $('#edNom').focus(); return dire(m, e, 'ko'); }
    if (!F.regles(ed.couleurs).every((r) => r.ok))
      return dire(m, L('L’imprimante refuserait ces couleurs : le texte ne serait pas assez lisible. Cliquez sur « Corriger les couleurs ».',
        'The printer would refuse these colours: the text would not be readable enough. Click “Fix the colours”.'), 'ko');
    b.disabled = true; dire(m, L('Préparation du thème…', 'Preparing the theme…'));
    try {
      const fait = F.fabriquer({ nom: ed.nom, categorie: ed.categorie, couleurs: ed.couleurs, led: ed.led, fond: ed.fond && pixels(ed.fond),
        demarrage: ed.demarrage && pixels(ed.demarrage), sons: ed.sons });
      const sources = {};
      for (const k of ['fond', 'demarrage']) sources[k] = ed[k] && { image: ed[k].source, zoom: ed[k].zoom, dx: ed[k].dx, dy: ed[k].dy };
      const sonsGardes = Object.fromEntries(Object.entries(ed.sons).filter(([, n]) => n.length));
      await sauver({ id: ed.id, nom: ed.nom, categorie: ed.categorie, couleurs: hexes(ed.couleurs), led: ed.led == null ? null : hex(ed.led), sons: sonsGardes,
        recherche: ed.recherche, apercu: miniature(ed.couleurs, fait.fond && F.rgbaDe(fait.fond.pal, fait.fond.idx)) }, sources, fait.octets, fait.resume);
      const nom = ed.nom;
      fermerEditeur();
      await chargerBibliotheque();
      dire($('#msgThemes'), L(`${cite(nom)} est enregistré (${taille(fait.octets.length)}) : envoyez-le à l’imprimante, ou mettez-le sur une clé USB.`,
        `${cite(nom)} is saved (${taille(fait.octets.length)}): send it to the printer, or put it on a USB drive.`), 'ok');
    } catch (e2) {
      dire(m, e2 instanceof F.Refus ? L(`L’imprimante refuserait ce thème : ${raison(e2)}.`, `The printer would refuse this theme: ${raison(e2)}.`) : String(e2), 'ko');
    }
    b.disabled = false;
  };

  /* ---------- Ouverture de l’onglet ---------- */
  function ouvrirThemes() { if ($('#editeur').hidden) chargerBibliotheque(); }
  window.ouvrirThemes = ouvrirThemes;
  if (visible('themes')) ouvrirThemes();
})();
