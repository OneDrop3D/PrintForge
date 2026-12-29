/* Onglet Stylo (CORE One seulement) : un éditeur de feuille A5. On y pose des objets (bloc de texte, dessin SVG, image
   PNG ou JPEG détourée), on les déplace, les pivote, les redimensionne ; ce qu'on voit est ce qui sera tracé. Le calcul
   est dans stylo-geo.js (sans DOM, tests/stylo.mjs), refait par stylo-calcul.js hors du fil de la page ; la feuille
   interactive est stylo-editeur.js, l'aperçu en grand stylo-apercu.js, la mise en page de l'atelier (menus, poignées,
   Préparer | Aperçu) stylo-atelier.js. Ici : l'état (objets, stylos), l'annulation, la scène, les panneaux, l'envoi, et
   l'état gardé (changement de langue, prochaine ouverture). Le fichier suit le contrat du firmware
   (doc/od3d/STYLO.md). Utilise T, $, L, invoke, dire, cite, duree, nomDe, locale, memoire, envoyer et versionApp de
   app.js, chargé avant. */
(() => {
  const G = StyloGeo;
  function el(tag, props = {}, ...enfants) {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...enfants);
    return e;
  }
  const bouton = (texte, action, etiquette) => {
    const b = el('button', { type: 'button', className: 'bouton', textContent: texte, onclick: action });
    if (etiquette) b.setAttribute('aria-label', etiquette);
    return b;
  };
  const pastille = (couleur) => { const p = el('span', { className: 'pastille' }); p.style.background = '#' + couleur; return p; };
  const mm = (v) => `${Math.round(v).toLocaleString(locale)} mm`;
  const deux = L(' : ', ': ');
  const RIEN = L('Rien à tracer : ajoutez un texte ou une image.', 'Nothing to draw: add a text or an image.');

  // les types de stylo : les profils d'origine (stylo-geo.js : PROFILS, PRESSIONS), non modifiables
  const PROFILS = [['bille', 'Stylo bille', 'Ballpoint pen'], ['feutre_fin', 'Feutre fin', 'Fine felt-tip'], ['feutre_large', 'Feutre large', 'Broad felt-tip'],
    ['marqueur', 'Marqueur', 'Marker'], ['crayon', 'Crayon', 'Pencil'], ['pointe_fine', 'Pointe fine', 'Fine tip']];
  // les profils de tracé d'origine : les trois allures
  const ALLURES = [['soigne', 'Soigné', 'Careful'], ['normal', 'Normal', 'Normal'], ['rapide', 'Rapide', 'Fast']];
  // Les réglages (plan §4 : le schéma commun ; plan atelier A3 : rangés en pages, par niveau). genre : où vit la valeur
  // (trace : le tracé du plateau ; stylo : chaque stylo ; feuille : les marges du projet) ; page et groupe : où il se
  // range ; borne : la clé de ses bornes dans G.BORNES (son id sinon) ; inverse : un curseur lu à l'envers (à gauche doux).
  // Le niveau Simple de la 0.1.16 (allure, type, couleur, pression, vitesse de tracé) reste Simple.
  const R = (genre, page, groupe, id, nom, type, niveau, plus = {}) => ({ genre, page, groupe, id, nom, type, niveau, ...plus });
  const DEPLACEMENTS = ['Déplacements', 'Moves'], RACCORDS = ['Raccords', 'Joins'], ENSUITE = ['Pour les images ajoutées ensuite', 'For the images added next'];
  const REGLAGES = [
    R('trace', 'vitesses', DEPLACEMENTS, 'trajet', ['Stylo levé', 'Pen up'], 'nombre', 'avance', { unite: 'mm/s', pas: 5,
      aide: [`Vitesse entre deux traits. Au-dessus de 150 mm/s : firmware ${G.FIRMWARE_RAPIDE} ou plus récent.`, `Speed between two lines. Above 150 mm/s: firmware ${G.FIRMWARE_RAPIDE} or newer.`] }),
    R('trace', 'vitesses', DEPLACEMENTS, 'z', ['Pose et levée', 'Down and up'], 'nombre', 'avance', { unite: 'mm/s', pas: 1, aide: ['Vitesse pour poser et lever la pointe.', 'Speed to lower and lift the tip.'] }),
    R('trace', 'chemin', RACCORDS, 'raccord', ['Raccorder les traits proches', 'Join nearby lines'], 'case', 'avance',
      { aide: ['Le stylo reste posé entre deux traits qui se touchent presque.', 'The pen stays down between lines that almost touch.'] }),
    R('trace', 'chemin', RACCORDS, 'distanceRaccord', ['Distance de raccord', 'Joining distance'], 'nombre', 'expert',
      { unite: 'pointe', pas: 0.5, si: { reglage: 'raccord', vaut: true }, aide: ['Des bouts plus proches que cela sont raccordés.', 'Ends closer than this are joined.'] }),
    R('trace', 'chemin', ['Traits courts', 'Short lines'], 'traitMinimal', ['Ne pas tracer les traits plus courts que', 'Skip lines shorter than'], 'nombre', 'expert',
      { unite: 'pointe', pas: 0.5, aide: ['0 : tout est tracé.', '0: everything is drawn.'] }),
    R('trace', 'chemin', ['Ordre', 'Order'], 'ordre', ['Ordre du tracé', 'Drawing order'], 'choix', 'avance', {
      aide: ['Le plus court chemin lève moins le stylo.', 'The shortest path lifts the pen less.'],
      choix: [{ id: 'court', nom: ['Le plus court chemin', 'Shortest path'] }, { id: 'dessin', nom: ['L’ordre du dessin', 'Order of the drawing'] }] }),
    R('trace', 'courbes', ['Courbes', 'Curves'], 'precision', ['Précision des courbes', 'Curve precision'], 'nombre', 'expert',
      { unite: 'mm', pas: 0.01, aide: ['Écart permis entre la courbe et le tracé.', 'Allowed gap between the curve and the drawing.'] }),
    R('trace', 'images', ENSUITE, 'lissage', ['Lissage', 'Smoothing'], 'curseur', 'avance',
      { pas: 5, bornes: [['Fidèle', 'Faithful'], ['Doux', 'Smooth']], aide: ['Adoucit les courbes. Tout à gauche : aucun lissage.', 'Softens the curves. Far left: no smoothing.'] }),
    R('trace', 'images', ENSUITE, 'hachuresEcart', ['Écart des hachures', 'Hatching gap'], 'nombre', 'avance',
      { unite: 'mm', pas: 0.1, aide: ['Distance entre deux lignes de hachures.', 'Distance between two hatching lines.'] }),
    R('trace', 'images', ENSUITE, 'hachuresAngle', ['Angle des hachures', 'Hatching angle'], 'angle', 'avance', { unite: '°', pas: 5, aide: ['0° : lignes à l’horizontale.', '0°: horizontal lines.'] }),
    R('trace', 'images', ['Dessins SVG', 'SVG drawings'], 'vectorise', ['SVG en formes pleines tracé au milieu, à partir de', 'SVG of filled shapes drawn along the middle, from'], 'nombre', 'expert',
      { unite: '%', pas: 5, aide: ['La part du dessin en formes pleines (un dessin vectorisé).', 'The share of the drawing in filled shapes (a traced drawing).'] }),
    R('stylo', 'pointe', ['Pression', 'Pressure'], 'pression', ['Pression', 'Pressure'], 'nombre', 'simple',
      { unite: 'g', pas: 5, aide: ['Le capteur de force amène la pointe à ce poids : 80 g trace bien, 20 g pour une pointe fine.', 'The force sensor brings the tip to this weight: 80 g draws well, 20 g for a fine tip.'] }),
    R('stylo', 'pointe', ['Pointe', 'Tip'], 'largeur', ['Largeur de la pointe', 'Tip width'], 'nombre', 'avance',
      { unite: 'mm', pas: 0.1, aide: ['Sert à raccorder les traits, à ôter les plus courts, et à l’aperçu.', 'Used to join lines, to skip short ones, and in the preview.'] }),
    R('stylo', 'vitesse', ['Tracé', 'Drawing'], 'vitesse', ['Tracé', 'Drawing'], 'nombre', 'simple',
      { unite: 'mm/s', pas: 1, aide: [`Vitesse de la pointe posée. L’allure du tracé la change aussi. Au-dessus de 150 mm/s : firmware ${G.FIRMWARE_RAPIDE} ou plus récent.`,
        `Speed of the tip on the paper. The pace of the drawing changes it too. Above 150 mm/s: firmware ${G.FIRMWARE_RAPIDE} or newer.`] }),
    // écrite M204 P T après le M2021 du stylo ; 1 500 : celle que le firmware pose à l'entrée du mode (avant le 15/12, pour tous)
    R('stylo', 'vitesse', ['Tracé', 'Drawing'], 'acceleration', ['Accélération', 'Acceleration'], 'nombre', 'avance', { unite: 'mm/s²', pas: 100,
      aide: ['Plus haute : le stylo prend sa vitesse plus tôt, mais il tremble plus dans les angles. 1 500 : comme avant.', 'Higher: the pen reaches its speed sooner, but it shakes more in corners. 1,500: as before.'] }),
    R('stylo', 'levee', ['Levée', 'Lift'], 'levee', ['Levée', 'Lift'], 'nombre', 'avance', { unite: 'mm', pas: 0.5, aide: ['Hauteur de la pointe entre deux traits.', 'Height of the tip between two lines.'] }),
    R('stylo', 'levee', ['Pose', 'Touch-down'], 'appui', ['Appui', 'Press depth'], 'nombre', 'expert', { unite: 'mm', pas: 0.05, aide: ['Ajouté après le contact du capteur.', 'Added after the sensor’s contact.'] }),
    R('stylo', 'levee', ['Pose', 'Touch-down'], 'attente', ['Attente à la pose', 'Wait on touch-down'], 'nombre', 'expert', { unite: 'ms', pas: 10, aide: ['Le temps que l’encre coule.', 'Time for the ink to flow.'] }),
    R('feuille', 'marges', ['Marges', 'Margins'], 'bords', ['Marge des bords', 'Side margin'], 'nombre', 'avance', { unite: 'mm', pas: 1, borne: 'margeBords', aide: ['Sous le cadre de la base.', 'Under the frame of the base.'] }),
    R('feuille', 'marges', ['Marges', 'Margins'], 'haut', ['Marge du haut', 'Top margin'], 'nombre', 'avance',
      { unite: 'mm', pas: 1, borne: 'margeHaut', aide: ['Le stylo n’atteint pas le haut de la feuille.', 'The pen does not reach the top of the sheet.'] }),
  ];
  // les schémas des modules (lot A4) : les valeurs d'origine des objets ajoutés ensuite, rangées par page (genre = la page)
  const NOUVEAUX = (page, quoi) => (d) => ({ ...d, genre: page, page, groupe: quoi });
  REGLAGES.push(...StyloCouleurs.REGLAGES.map(NOUVEAUX('couleurs', ['Pour les images en plusieurs couleurs ajoutées ensuite', 'For the multi-colour images added next'])),
    ...StyloPolices.REGLAGES.filter((d) => !d.si).map(NOUVEAUX('texte', ['Pour les textes ajoutés ensuite', 'For the texts added next'])),
    ...Stylo3D.REGLAGES.map(NOUVEAUX('3d', ['Pour les modèles 3D ajoutés ensuite', 'For the 3D models added next'])));
  REGLAGES.push(...StyloTemps.REGLAGES.map((d) => ({ ...d, genre: 'stylo', page: 'vitesse', groupe: ['Ronds et longs traits (stylo à bille)', 'Round and long strokes (ballpoint pen)'] })));
  const DEFAUTS = { trace: G.REGLAGES_TRACE, feuille: G.MARGES, stylo: { ...G.PROFILS.feutre_fin, pression: G.PRESSIONS.feutre_fin, acceleration: G.ACCELERATION } };
  for (const d of REGLAGES) if (DEFAUTS[d.genre]) d.defaut = DEFAUTS[d.genre][d.id] ?? d.defaut;
  const reglage = (genre, id) => REGLAGES.find((d) => d.genre === genre && d.id === id);
  const ID_STYLO = REGLAGES.filter((d) => d.genre === 'stylo').map((d) => d.id);
  // Les pages complètes (A3), par famille : [id, nom, icône, pages : [id, nom, icône]]. Une page sans réglage au niveau
  // choisi n'est pas montrée (Couleurs, Texte, Modèles 3D attendent les schémas des modules, lot A4).
  const FAMILLES = [
    ['trace', ['Tracé', 'Drawing'], 'trace', [['vitesses', ['Vitesses', 'Speeds'], 'vitesse'], ['chemin', ['Chemin', 'Path'], 'chemin'], ['courbes', ['Courbes', 'Curves'], 'courbe'],
      ['images', ['Images', 'Images'], 'image'], ['couleurs', ['Couleurs', 'Colours'], 'couleurs'], ['texte', ['Texte', 'Text'], 'texte'], ['3d', ['Modèles 3D', '3D models'], 'cube']]],
    ['stylo', ['Stylos', 'Pens'], 'stylo', [['trousse', ['Ma trousse', 'My pen case'], 'trousse'], ['pointe', ['Pointe et pression', 'Tip and pressure'], 'pointe'],
      ['vitesse', ['Vitesse', 'Speed'], 'vitesse'], ['levee', ['Levée et pose', 'Lift and touch-down'], 'monter']]],
    ['feuille', ['Feuille', 'Sheet'], 'plateau', [['format', ['Format', 'Format'], 'plateau'], ['marges', ['Marges', 'Margins'], 'marges'],
      ['limites', ['Limites de l’imprimante', 'Printer limits'], 'cadenas']]]];
  const NIVEAUX = [['simple', 'Simple', 'Simple'], ['avance', 'Avancé', 'Advanced'], ['expert', 'Expert', 'Expert']], RANG = { simple: 0, avance: 1, expert: 2 };
  const UNITES = { pointe: L('fois la pointe', 'times the tip width') };
  const MESSAGES = {
    texte: L('Les textes du dessin ne sont pas tracés : convertissez-les en chemins, ou ajoutez un bloc Texte.', 'The drawing’s texts are not drawn: convert them to paths, or add a Text block.'),
    image: L('Une image liée à un autre fichier n’est pas lue : rangez-la dans le SVG, ou ajoutez-la à part.', 'An image linked to another file is not read: embed it in the SVG, or add it on its own.'),
    defs: L('Les formes rangées dans « defs » ne sont pas tracées.', 'Shapes stored in “defs” are not drawn.'),
    decoupe: L('Les découpes (clip-path, mask) sont ignorées : la forme entière est tracée.', 'Clips (clip-path, mask) are ignored: the whole shape is drawn.'),
    cache: L('Les éléments cachés ne sont pas tracés.', 'Hidden elements are not drawn.'),
  };
  // Un nom de stylo d'après sa couleur, pour l'écran de l'imprimante (« Stylo 1 sur 2 : Noir »)
  const COULEURS = [['000000', 'Noir', 'Black'], ['FFFFFF', 'Blanc', 'White'], ['808080', 'Gris', 'Grey'], ['E53935', 'Rouge', 'Red'],
    ['FB8C00', 'Orange', 'Orange'], ['FDD835', 'Jaune', 'Yellow'], ['43A047', 'Vert', 'Green'], ['1E88E5', 'Bleu', 'Blue'],
    ['8E24AA', 'Violet', 'Purple'], ['EC407A', 'Rose', 'Pink'], ['795548', 'Marron', 'Brown']];
  const rvb = (h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  const ecart = (a, b) => { const x = rvb(a), y = rvb(b); return x.reduce((s, v, i) => s + (v - y[i]) ** 2, 0); };
  const plusProche = (h, liste, couleur) => liste.reduce((m, c) => (ecart(h, couleur(c)) < ecart(h, couleur(m)) ? c : m));
  const nb = (v) => v.toLocaleString(locale), LIM = G.LIMITES;
  const TROP = {
    octets: L(`Fichier trop gros : ${nb(LIM.octets / 1e6)} Mo au plus.`, `File too big: ${nb(LIM.octets / 1e6)} MB at most.`),
    elements: L(`Dessin trop chargé : plus de ${nb(LIM.elements)} éléments, copies comprises.`, `Drawing too busy: more than ${nb(LIM.elements)} elements, copies included.`),
    profondeur: L(`Dessin trop imbriqué : plus de ${nb(LIM.profondeur)} niveaux de groupes.`, `Drawing nested too deeply: more than ${nb(LIM.profondeur)} levels of groups.`),
    traits: L(`Dessin trop chargé : plus de ${nb(LIM.traits)} traits.`, `Drawing too busy: more than ${nb(LIM.traits)} lines.`),
    points: L(`Dessin trop détaillé : plus de ${nb(LIM.points)} points. Choisissez une précision plus grossière, ou simplifiez-le.`,
      `Drawing too detailed: more than ${nb(LIM.points)} points. Choose a coarser precision, or simplify it.`),
    pixels: L('Image trop grande : 50 millions de pixels au plus.', 'Image too large: 50 million pixels at most.'),
  };

  /* ---------- État ---------- */
  // le projet (ce qui est gardé, annulé, enregistré) ; formes : id d'objet → { traits, l, h } dans son repère
  let orientation = 'portrait', stylos = [], objets = [], choisi = null, suivant = 0, resultat = null;
  // le tracé (Tracé : allure, vitesses de la machine, raccord…) et ses marges ; perso : l'id d'un profil à soi
  let trace = G.profilTrace('normal'), margesFeuille = { ...G.MARGES };
  // les valeurs d'origine des objets ajoutés ensuite (pages Couleurs, Texte, Modèles 3D), par page : { texte: { police… } }
  let defautsObjets = {};
  const CLE_PROFILS = 'pf-stylo-profils', CLE_NIVEAU = 'pf-stylo-niveau';
  let profils = lireProfils(), niveau = { tous: 'expert', avance: 'avance', expert: 'expert' }[memoire.lire(CLE_NIVEAU)] || 'simple';
  // le projet : son nom (celui de son fichier), son chemin s'il a été enregistré, « modifié » depuis
  // id : qui il est, d'un lancement à l'autre (gardé dans la sauvegarde) ; un test en cours n'est repris que sur lui (N1)
  const idProjet = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  let projet = { nom: '', chemin: null, modifie: false, id: idProjet() };
  const nomProjet = () => projet.nom || L('Sans titre', 'Untitled');
  const attribution = new Map(), contenus = new Map(), formes = new Map(), clesFormes = new Map();
  const grisDe = new Map(), imagesDe = new Map(); // contenu de photo → son image de travail { w, h, rgba } ; → <img> (pour « Voir l'image »)
  const stylo = (id) => stylos.find((s) => s.id === id) || stylos[0];
  const objet = (id) => objets.find((o) => o.id === id);
  // le stylo d'un trait (§4) : sa couleur → celui de l'objet (o.attribution), sinon celui du plateau (SVG), sinon celui de l'objet
  const styloDeCouleur = (o, c) => stylo(c == null ? o.stylo : o.attribution?.[c] ?? attribution.get(c) ?? o.stylo);
  const nouvelId = () => ++suivant;
  // le nom d'un nouveau stylo, d'après sa couleur (« Rouge », « Rouge 2 »…)
  function nomDeCouleur(couleur) {
    const c = plusProche(couleur, COULEURS, (x) => x[0]), base = L(c[1], c[2]);
    let nom = base;
    for (let k = 2; stylos.some((s) => s.nom === nom); k++) nom = `${base} ${k}`;
    return nom;
  }
  const nouveauStylo = (couleur, profil = 'feutre_fin') => ({ id: nouvelId(), nom: nomDeCouleur(couleur), couleur, profil, ...valeursStylo({ profil }) });
  /* ---------- Profils (plan §10.4) : ceux d'origine dans stylo-geo.js ; ceux à soi gardés dans « pf-stylo-profils » ---------- */
  // { trace: [{ id, nom, valeurs }], stylo: [{ id, nom, type, valeurs }] } ; la vitesse d'un stylo y est celle de l'allure Normal
  function lireProfils() {
    let p;
    try { p = JSON.parse(memoire.lire(CLE_PROFILS)) || {}; } catch { p = {}; }
    const bon = (x) => x && typeof x.id === 'string' && typeof x.nom === 'string' && x.nom.trim() && x.valeurs && typeof x.valeurs === 'object';
    const liste = (l) => (Array.isArray(l) ? l.filter(bon) : []);
    return {
      trace: liste(p.trace).map((x) => ({ id: x.id, nom: x.nom.slice(0, 40), valeurs: G.reglagesTrace(x.valeurs) })),
      stylo: liste(p.stylo).map((x) => {
        const type = G.PROFILS[x.type] ? x.type : 'feutre_fin', b = G.reglages({ profil: type, ...x.valeurs });
        const pression = Math.round(Math.min(G.BORNES.pression[1], Math.max(G.BORNES.pression[0], Number(x.valeurs.pression) || G.PRESSIONS[type])));
        // les ronds (courbe, coupeTours, coupeLongueur) aussi : sans eux, un profil relu prenait ceux de son type. La vitesse
        // d'un profil est celle de l'allure Normal : jusqu'à 350 ÷ la plus lente des allures (Soigné, × 0,6 : ≈ 583), pour
        // qu'un stylo réglé à 350 mm/s à l'allure Soigné les retrouve (C10)
        return { id: x.id, nom: x.nom.slice(0, 40), type, valeurs: { vitesse: Math.min(G.BORNES.vitesse[1] / Math.min(...Object.values(G.ALLURES).map((a) => a.tracé)), Math.max(1, Number(x.valeurs.vitesse) || G.PROFILS[type].vitesse)), levee: b.levee, appui: b.appui, attente: b.attente, largeur: b.largeur, pression,
          acceleration: b.acceleration, ...StyloTemps.valeurs({ ...x.valeurs, profil: type }) } };
      }),
    };
  }
  const garderProfils = () => memoire.ecrire(CLE_PROFILS, JSON.stringify(profils));
  const profilStylo = (s) => profils.stylo.find((p) => p.id === s.perso);
  const profilTraceAMoi = () => profils.trace.find((p) => p.id === trace.perso);
  // les valeurs du profil d'un stylo, sa vitesse de tracé à l'allure du tracé
  function valeursStylo(s) {
    const p = profilStylo(s), t = G.PROFILS[s.profil] ? s.profil : 'feutre_fin', v = p ? p.valeurs : { ...G.PROFILS[t], pression: G.PRESSIONS[t] };
    return { pression: v.pression, vitesse: G.allure(trace.allure, v).vitesse, levee: v.levee, appui: v.appui, attente: v.attente, largeur: v.largeur,
      acceleration: v.acceleration ?? G.ACCELERATION, ...StyloTemps.valeurs({ ...v, profil: t }) }; // les ronds (chantier G) : ceux du profil à soi, sinon ceux de son type
  }
  const valeursTrace = () => { const p = profilTraceAMoi(); return p ? p.valeurs : G.profilTrace(trace.allure); };
  const differe = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) > 1e-9 : a !== b);
  const modifie = (v, valeurs) => Object.entries(valeurs).some(([k, x]) => differe(v[k], x));
  stylos.push(nouveauStylo('000000'));

  /* ---------- Plateaux (plan atelier A2) ---------- */
  // Les plateaux du projet, chacun { id, nom, orientation, stylos, trace, objets, attribution }. Celui qui est choisi vit
  // dans les variables ci-dessus (orientation, stylos, trace, objets, attribution) : il est rangé dans sa case avant tout
  // ce qui lit la liste (rangerPlateau), et chargé dans les variables quand on en choisit un autre (chargerPlateau).
  let plateaux = [{ id: nouvelId(), nom: '', orientation, stylos, trace, objets, attribution: {} }], plateauId = plateaux[0].id;
  const plateauCourant = () => plateaux.find((p) => p.id === plateauId);
  function rangerPlateau() {
    const p = plateauCourant();
    if (p) Object.assign(p, { orientation, stylos, trace, objets, attribution: Object.fromEntries(attribution) });
  }
  function chargerPlateau(p) {
    plateauId = p.id;
    selection = new Set(); // le choix d'un autre plateau n'a plus de sens
    ({ orientation, stylos, trace, objets } = p);
    attribution.clear();
    for (const [c, id] of Object.entries(p.attribution || {})) attribution.set(c, Number(id));
  }
  const objetsDe = (p) => (p.id === plateauId ? objets : p.objets);
  const tousObjets = () => plateaux.flatMap(objetsDe);
  const nomPlateau = (p) => p.nom || L(`Plateau ${plateaux.indexOf(p) + 1}`, `Plate ${plateaux.indexOf(p) + 1}`);
  // sur la bande et dans la fenêtre d'envoi : son rang devant un nom donné (« Plateau 2 » le porte déjà)
  const etiquettePlateau = (p) => (p.nom ? `${plateaux.indexOf(p) + 1}. ${p.nom}` : nomPlateau(p));

  /* ---------- Fil de calcul : le tracé et la conversion des images, hors du fil de la page ---------- */
  let fil = null, demande = 0, jeton = 0, numeroCalcul = 0;
  const attendus = new Map(), jetons = new Map();
  try { fil = new Worker('stylo-calcul.js'); fil.postMessage({ moteur: Moteur.module }); } catch { fil = null; }
  if (fil) {
    fil.onmessage = ({ data }) => {
      if (data.photo != null) return photoRecue(data);
      if (data.modele != null) return modeleRecu(data);
      if (data.region != null) return regionRecue(data);
      attendus.get(data.id)?.(data);
      attendus.delete(data.id);
    };
    // la page s'en va (changement de langue) : le fil s'arrête avant, sans chargement à moitié fait
    addEventListener('pagehide', () => fil && fil.terminate());
    fil.onerror = (e) => {
      e.preventDefault();
      fil = null;
      clesFormes.clear(); // tout est refait ici
      attente3d.clear(); // les modèles 3D étaient gardés par le fil : relus ici
      pieces3d.clear();
      for (const c of new Set(tousObjets().filter((o) => o.type === '3d').map((o) => o.contenu))) chargerModele(c);
      assurerFormes();
      for (const ok of attendus.values()) ok({});
      attendus.clear();
      calcules.clear();
      recalculer();
    };
  }
  const envoyerForme = (id, f) => { if (fil) fil.postMessage({ forme: f ? { id, traits: f.traits, l: f.l, h: f.h } : { id } }); };
  /** Le tracé d'une entrée (StyloGeo.composer), calculé hors du fil de la page : { resultat, coupe, trop } ou { erreur }. */
  function composerEntree(entree) {
    if (!fil) {
      try { return Promise.resolve(G.composer(entree, formes)); } catch (e) { return Promise.resolve({ erreur: e.limite ? TROP[e.limite] : e.raison || String(e) }); }
    }
    const id = ++numeroCalcul;
    return new Promise((ok) => { attendus.set(id, ok); fil.postMessage({ id, entree }); });
  }

  /* ---------- Formes des objets ---------- */
  const crayon = document.createElement('canvas').getContext('2d');
  // les noms de couleurs CSS (« navy », « tomato ») traduits par le navigateur
  const nommer = (c) => { crayon.fillStyle = '#000000'; crayon.fillStyle = c; return crayon.fillStyle; };
  const precision = () => trace.precision;
  // chaque plateau a son tracé, donc sa précision : celle du plateau où est l'objet
  const precisionDe = (o) => { const p = plateaux.find((q) => objetsDe(q).includes(o)); return (p && p.id !== plateauId ? p.trace : trace).precision; };
  const formesSvg = new Map(); // contenu|précision → forme, messages
  // { lu } ou { erreur } : le message à montrer
  function lireSvg(nom, source, prec = precision()) {
    if (source.length > LIM.octets) return { erreur: TROP.octets };
    const doc = new DOMParser().parseFromString(source, 'image/svg+xml'), racine = doc.documentElement;
    if (doc.getElementsByTagName('parsererror').length || racine.localName !== 'svg')
      return { erreur: L(`${cite(nom)} n’est pas un fichier SVG lisible.`, `${cite(nom)} is not a readable SVG file.`) };
    try { return { lu: G.lireSvg(racine, { tolerance: prec, nommer }) }; }
    catch (e) { if (e instanceof G.Limite) return { erreur: TROP[e.limite] }; throw e; }
  }
  function formeSvg(contenu, prec = precision()) {
    const cle = contenu + '|' + prec;
    if (!formesSvg.has(cle)) {
      const c = contenus.get(contenu), { lu, erreur } = lireSvg(c.nom, c.source, prec);
      formesSvg.set(cle, erreur ? { erreur } : { ...G.formeSvg(lu), messages: lu.messages, couleurs: lu.couleurs });
    }
    return formesSvg.get(cle);
  }
  const cleForme = (o, prec = precisionDe(o)) => JSON.stringify(o.type === 'texte' ? [o.texte, o.hauteur, o.interligne, o.alignement, o.police,
    ...(o.police === 'ordinateur' ? [o.famille, o.graisse, o.italique, cleImage(o, prec)] : [])]
    : o.type === 'svg' ? [o.contenu, prec, cleRemplir(o)] : o.type === 'forme' ? [o.forme, o.valeurs, cleRemplir(o)] : o.type === 'icone' ? [o.icone, cleRemplir(o)]
      : o.type === '3d' ? [o.vue, o.methode, o.hauteur, o.cachees, cleImage(o, prec)]
        // sa géométrie ne change jamais (un nouvel objet à chaque geste) : sa taille suffit à la reconnaître
        : StyloOutils.OBJETS[o.type] ? [o.type, (o.polygones || o.traits || []).length, o.remplissage, o.ecart, o.angleHachures, o.tour, largeurStylo(o), o.echelle] : cleImage(o, prec));
  // le remplissage des formes fermées (StyloModes.REMPLIR) d'un dessin, d'une forme, d'une icône : son écart vaut sur la
  // feuille, donc à l'échelle de l'objet
  const remplit = (o) => o.remplir?.remplissage && o.remplir.remplissage !== 'aucun';
  const cleRemplir = (o) => (remplit(o) ? [o.remplir, o.echelle] : null);
  function remplirSi(o, f) {
    if (!remplit(o)) return f;
    const r = { ...Object.fromEntries(StyloModes.REMPLIR.map((d) => [d.id, d.defaut])), ...o.remplir };
    return { ...f, ...StyloModes.remplir(f, { ...r, ecart: r.ecart / (o.echelle || 1) }) };
  }
  /* Une image (chantier B) : son mode et ses réglages, rangés sur l'objet sous l'id de leur schéma (StyloModes.MODES) ;
     Plusieurs couleurs (« couleurs ») et CMJN (« cmjn ») : nbCouleurs, papier, et pour chaque couche ses réglages
     (couches[couleur]) et sa fusion (fusion[couleur]) ; « auto » : résolu par le premier calcul. */
  const modeDe = (id) => StyloModes.MODES.find((m) => m.id === id);
  const IDS_IMAGE = [...new Set(StyloModes.MODES.flatMap((m) => m.reglages.map((r) => r.id))), 'nbCouleurs', 'papier', 'couches', 'fusion'];
  const reglagesImage = (o, prec) => ({ mode: o.mode, precision: prec, ...Object.fromEntries(IDS_IMAGE.filter((k) => o[k] != null).map((k) => [k, o[k]])) });
  // la clé de sa forme : refaite quand un de ses réglages change, ou sa taille si le mode en dépend (MODES[i].echelle :
  // « exacte » à chaque échelle, « palier » à chaque palier, null jamais) ; plusieurs couches : à chaque échelle
  function cleImage(o, prec) {
    const m = modeDe(o.mode), e = !m ? o.echelle : m.echelle === 'exacte' ? o.echelle : m.echelle === 'palier' ? G.plafondEchelle(o.echelle) : 0;
    return [o.contenu, prec, e, reglagesImage(o, prec)];
  }
  let versionFormes = 0; // change avec chaque forme refaite : les tracés gardés des plateaux sont alors à refaire
  // la forme de chaque objet, refaite si ce qui la définit a changé ; une photo est convertie par le fil de calcul
  function assurerFormes() {
    for (const p of plateaux) for (const o of objetsDe(p)) {
      const prec = (p.id === plateauId ? trace : p.trace).precision, cle = cleForme(o, prec);
      if (clesFormes.get(o.id) === cle) continue;
      clesFormes.set(o.id, cle);
      versionFormes++;
      if (o.type === 'texte' && o.police === 'ordinateur') texteOrdinateur(o, prec);
      else if (o.type === 'texte' || o.type === 'forme' || o.type === 'icone') {
        try { formes.set(o.id, o.type === 'texte' ? G.formeTexte(o.texte, o) : remplirSi(o, o.type === 'forme' ? StyloFormes.forme(o.forme, o.valeurs) : StyloIcones.forme(o.icone))); }
        catch (e) { if (!(e instanceof G.Limite)) { dire($('#msgDessin'), String(e.message || e), 'ko'); formes.delete(o.id); } else dire($('#msgDessin'), TROP[e.limite], 'ko'); }
        envoyerForme(o.id, formes.get(o.id));
      } else if (o.type === 'svg') {
        const f = formeSvg(o.contenu, prec);
        if (f.erreur) { dire($('#msgDessin'), f.erreur, 'ko'); formes.delete(o.id); } else formes.set(o.id, remplirSi(o, f));
        envoyerForme(o.id, formes.get(o.id));
      } else if (o.type === '3d') convertir3d(o, prec);
      else if (StyloOutils.OBJETS[o.type]) { // remplissage, gomme, main (lot A5) : refaits si la pointe de leur stylo ou l'échelle change
        try { formes.set(o.id, StyloOutils.forme(o, { largeur: largeurStylo(o) })); } catch (e) { dire($('#msgDessin'), TROP[e.limite] || String(e.message || e), 'ko'); formes.delete(o.id); }
        envoyerForme(o.id, formes.get(o.id));
      }
      else convertirPhoto(o, prec);
    }
  }
  // une forme agrandie k fois (même calcul que stylo-calcul.js)
  const aLaTaille = (f, k) => (!k ? f : { ...f, traits: f.traits.map((t) => ({ ...t, points: t.points.map(([x, y]) => [x * k, y * k]) })), l: f.l * k, h: f.h * k });
  // cle : l'image dans le fil de calcul ; taille : les mm d'un pixel × le grand côté ÷ PHOTO_COTE (un texte de l'ordinateur
  // garde la hauteur de ses lettres : sa forme est mise à cette taille), rien pour une image (l'échelle de l'objet)
  function convertirPhoto(o, prec, cle = o.contenu, taille) {
    const img = grisDe.get(cle);
    if (!img) return; // pas encore décodée : refait à son arrivée
    // en attendant les traits, le cadre de l'image : l'objet se voit et se choisit déjà
    const k = G.PHOTO_COTE / Math.max(img.w, img.h) * (taille || 1);
    if (!formes.has(o.id)) formes.set(o.id, { traits: [], l: img.w * k, h: img.h * k });
    const reglages = reglagesImage(o, prec), echelle = taille || o.echelle;
    jetons.set(o.id, ++jeton);
    if (fil) { fil.postMessage({ photo: { id: o.id, cle, reglages, echelle, taille, jeton } }); return; }
    try { photoRecue({ photo: o.id, jeton, forme: aLaTaille(G.formePhoto(img, reglages, echelle), taille) }); }
    catch (e) { photoRecue({ photo: o.id, jeton, erreur: e.limite || String(e) }); }
  }
  /* ---------- Modèles 3D (chantier E) : lus et gardés par le fil de calcul ; une image par vue et méthode, tracée par un mode ---------- */
  const pieces3d = new Map(), attente3d = new Map(), modelesPage = new Map(); // contenu → ses pièces (sans triangles) ; lectures en route ; sans fil
  const valeurs3d = (o) => ({ vue: o.vue, methode: o.methode, hauteur: o.hauteur, cachees: o.cachees || [] });
  function convertir3d(o, prec) {
    if (!pieces3d.has(o.contenu)) return; // le modèle n'est pas encore lu : refait à son arrivée
    if (!formes.has(o.id)) formes.set(o.id, { traits: [], l: 40, h: 40 });
    const reglages = reglagesImage(o, prec);
    jetons.set(o.id, ++jeton);
    if (fil) { fil.postMessage({ photo: { id: o.id, modele: o.contenu, valeurs: valeurs3d(o), reglages, echelle: o.echelle, jeton } }); return; }
    try { photoRecue({ photo: o.id, jeton, ...forme3d(modelesPage.get(o.contenu), valeurs3d(o), reglages, o.echelle) }); }
    catch (e) { photoRecue({ photo: o.id, jeton, erreur: e.raison || e.limite || String(e) }); }
  }
  // la même chose que le fil de calcul (stylo-calcul.js) : l'image, refaite plus fine en mode Trait, puis tracée
  function forme3d(m, valeurs, reglages, echelle) {
    let img = Stylo3D.image(m, valeurs);
    const mode = reglages.mode === 'auto' ? img.mode : reglages.mode;
    if (mode === 'trait') img = Stylo3D.image(m, valeurs, { pxParMm: Math.min(20, Math.max(2, 12 / img.epaisseur)) });
    return { forme: G.formePhoto(img, { ...reglages, mode }, echelle), image: { w: img.w, h: img.h, mmParPx: img.mmParPx } };
  }
  // La taille réelle (taille 1 : 1 mm du modèle = 1 mm sur la feuille ; moins s'il dépasse la zone, à la première image) :
  // l'échelle = taille × grand côté × mm par pixel ÷ PHOTO_COTE, refaite quand le cadre du modèle change (une autre vue) ;
  // sinon c'est l'utilisateur qui a changé l'échelle : la taille la suit
  const cadres3d = new Map();
  function tailleReelle(o, { w, h, mmParPx }) {
    const cote = Math.max(w, h) * mmParPx, avant = cadres3d.get(o.id), nouveau = !avant || Math.abs(avant - cote) > 0.02 * cote;
    cadres3d.set(o.id, cote);
    if (o.taille == null) {
      const z = G.cadre(orientation, margesFeuille).zone;
      o.taille = Math.min(1, 0.9 * Math.min((z.x1 - z.x0) / (w * mmParPx), (z.y1 - z.y0) / (h * mmParPx)));
    } else if (!nouveau) o.taille = o.echelle * G.PHOTO_COTE / cote;
    const e = o.taille * cote / G.PHOTO_COTE;
    if (Math.abs(e - o.echelle) > 1e-6 * e) { o.echelle = e; assurerFormes(); }
  }
  function modeleRecu({ modele: cle, pieces, erreur }) {
    const suite = attente3d.get(cle);
    attente3d.delete(cle);
    if (erreur) { dire($('#msgDessin'), Array.isArray(erreur) ? L(...erreur) : String(erreur), 'ko'); return; }
    pieces3d.set(cle, pieces);
    if (suite) suite();
    for (const o of tousObjets()) if (o.contenu === cle) clesFormes.delete(o.id);
    assurerFormes();
    if (objet(choisi)?.contenu === cle) afficherObjet();
  }
  // un fichier de modèle (octets : ArrayBuffer) donné au fil de calcul, qui le lit et le garde
  function lireModele(cle, octets, nom, suite) {
    if (suite) attente3d.set(cle, suite);
    if (fil) { fil.postMessage({ modele: { cle, octets, nom } }, [octets]); return; }
    try { const m = Stylo3D.lire(octets, nom); modelesPage.set(cle, m); modeleRecu({ modele: cle, pieces: m.pieces.map(({ id, nom: n, couleur }) => ({ id, nom: n, couleur })) }); }
    catch (e) { modeleRecu({ modele: cle, erreur: e.raison || String(e) }); }
  }
  // Ajouter un modèle (bouton, glisser-déposer) : gardé dans le projet s'il n'est pas trop gros (son fichier, en base64)
  const MODELE_GARDE = 30e6;
  async function ajouterModele(f) {
    const m = $('#msgDessin');
    if (f.size > Stylo3D.LIMITES.octets) return dire(m, L(`${cite(f.name)} est trop gros : ${nb(Stylo3D.LIMITES.octets / 1e6)} Mo au plus.`, `${cite(f.name)} is too big: ${nb(Stylo3D.LIMITES.octets / 1e6)} MB at most.`), 'ko');
    dire(m, L(`Lecture de ${cite(f.name)}…`, `Reading ${cite(f.name)}…`));
    const contenu = nouveauContenu(), garde = f.size <= MODELE_GARDE;
    const donnees = garde ? await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ok(undefined); r.readAsDataURL(f); }) : undefined;
    contenus.set(contenu, { type: '3d', nom: f.name, ...(donnees && { donnees }) });
    lireModele(contenu, await f.arrayBuffer(), f.name, () => {
      const d = (id) => defautDe('3d', id);
      poser({ id: nouvelId(), type: '3d', nom: f.name, contenu, mode: 'auto', vue: d('vue'), methode: d('methode'), hauteur: d('hauteur'), cachees: [], attribution: {},
        echelle: 1, angle: 0, cache: false, stylo: stylos[0].id }, 0, 0);
      dire(m, garde ? '' : L(`${cite(f.name)} est trop gros pour être gardé dans le projet : il faudra rouvrir son fichier.`, `${cite(f.name)} is too big to be kept in the project: its file will have to be opened again.`));
    });
  }
  $('#styloAjout3d').onclick = () => $('#styloFichier3d').click();
  $('#styloFichier3d').onchange = (ev) => { const f = ev.target.files[0]; ev.target.value = ''; if (f) ajouterModele(f); };
  // un modèle gardé dans un projet relu : redonné au fil de calcul
  async function chargerModele(cle) {
    const c = contenus.get(cle);
    if (pieces3d.has(cle) || attente3d.has(cle)) return;
    if (!c.donnees) return dire($('#msgDessin'), L(`Le modèle ${cite(c.nom)} n’est pas dans le projet (trop gros) : ajoutez de nouveau son fichier.`, `The model ${cite(c.nom)} is not in the project (too big): add its file again.`), 'ko');
    try { lireModele(cle, await (await fetch(c.donnees)).arrayBuffer(), c.nom); } catch { /* fichier abîmé : l'objet reste sans traits */ }
  }
  // ses réglages : vue, ce qui est dessiné, hauteur de coupe ; la taille réelle ; chaque pièce : son œil, son stylo
  function reglages3d(o) {
    const pieces = pieces3d.get(o.contenu) || [], changer = (f) => { noter(); f(); assurerFormes(); afficherObjet(); afficherObjets(); ed.dessiner(); calculer(); };
    const lignes = pieces.map((x) => {
      const cachee = (o.cachees || []).includes(x.id), voir = boutonIcone(cachee ? 'oeil-ferme' : 'oeil', cachee ? L(`Montrer ${x.nom}`, `Show ${x.nom}`) : L(`Cacher ${x.nom}`, `Hide ${x.nom}`),
        () => changer(() => { o.cachees = cachee ? o.cachees.filter((k) => k !== x.id) : [...(o.cachees || []), x.id]; }), !cachee);
      const stylo = x.couleur ? (() => {
        const sel = el('select', {}, ...stylos.map((y, i) => new Option(`${i + 1}. ${y.nom}`, String(y.id))));
        sel.value = String(o.attribution?.[x.couleur] ?? o.stylo);
        sel.setAttribute('aria-label', L(`Stylo de ${x.nom}`, `Pen of ${x.nom}`));
        sel.onchange = () => changer(() => { o.attribution = { ...o.attribution, [x.couleur]: Number(sel.value) }; });
        return sel;
      })() : el('span', { className: 'muet petit', textContent: L('le stylo de l’objet', 'the object’s pen') });
      return el('li', { className: cachee ? 'cache' : '' }, el('div', { className: 'couche-tete' }, ...(x.couleur ? [pastille(x.couleur)] : []), el('b', { textContent: x.nom }), voir), stylo);
    });
    return [...champsObjet(Stylo3D.REGLAGES, o),
      el('div', { className: 'ligne' }, boutonTexte('centrer', L('Taille réelle', 'Real size'), () => changer(() => { o.taille = 1; cadres3d.delete(o.id); }),
        L('Taille réelle : 1 mm du modèle fait 1 mm sur la feuille', 'Real size: 1 mm of the model is 1 mm on the sheet'))),
      ...(pieces.length > 1 ? [el('p', { className: 'champ-titre', textContent: L('Pièces', 'Parts') }), el('ul', { className: 'couches-image', id: 'styloPieces' }, ...lignes)] : [])];
  }

  /* ---------- Outils de peinture (lot A5 ; moteur : StyloOutils, chantier H) ---------- */
  // Sélection, Remplissage intelligent, Pinceau, Gomme, Crayon : une barre posée sur la vue ; l'outil actif montre ses
  // réglages et le stylo dans le panneau de droite (gardés dans les préférences) ; Échap revient à la sélection ; un
  // geste = une annulation. Les objets créés : remplissage, gomme (efface les objets placés sous elle), main.
  const CLE_OUTILS = 'pf-stylo-outils', COURTS = { remplir: L('Remplir', 'Fill') };
  let outil = 'selection', valeursOutils = {}, styloDeLOutil = null, pointeur = null, regionVue = null, vusCache = null;
  try { valeursOutils = JSON.parse(memoire.lire(CLE_OUTILS)) || {}; } catch { valeursOutils = {}; }
  const outilDe = (id) => StyloOutils.OUTILS.find((t) => t.id === id);
  const valeurOutil = (id, k) => valeursOutils[id]?.[k] ?? outilDe(id)?.reglages.find((d) => d.id === k)?.defaut;
  const valeursDe = (id) => Object.fromEntries(outilDe(id).reglages.map((d) => [d.id, valeurOutil(id, d.id)]));
  const styloOutilId = () => (stylos.some((x) => x.id === styloDeLOutil) ? styloDeLOutil : stylos[0].id);
  const largeurDe = (st) => G.reglages(st).largeur;
  const avisOutil = (texte, ko = false) => { const a = $('#styloAvisOutil'); a.hidden = !texte; a.textContent = texte || ''; a.classList.toggle('ko', ko); };
  $('#styloOutils').replaceChildren(...StyloOutils.OUTILS.map((t) => {
    const b = el('button', { type: 'button', className: 'outil', onclick: () => choisirOutil(t.id) }, StyloAtelier.icone(t.id), el('span', { textContent: COURTS[t.id] || L(...t.nom) }));
    b.dataset.outil = t.id;
    b.setAttribute('aria-pressed', String(t.id === 'selection'));
    b.setAttribute('aria-label', L(...t.nom));
    b.title = `${L(...t.nom)}${deux}${L(...t.aide)}`;
    return b;
  }));
  function choisirOutil(id) {
    outil = id;
    regionVue = null;
    avisOutil('');
    if (id !== 'selection') { choisi = null; selection = new Set(); envoyerVus(); }
    for (const b of $('#styloOutils').children) b.setAttribute('aria-pressed', String(b.dataset.outil === id));
    $('#styloFeuille').style.cursor = id === 'selection' ? 'default' : curseurDe(id);
    afficherObjets();
    afficherObjet();
    ed.dessiner();
  }
  $('#styloOutilFini').onclick = () => choisirOutil('selection');
  $('#styloOutilStylo').onchange = () => { styloDeLOutil = Number($('#styloOutilStylo').value); ed.dessiner(); };
  // le panneau de l'outil : son nom, son aide, le stylo, ses réglages (des préférences : pas d'annulation, gardés)
  let champsOutilDe = '';
  function afficherOutil() {
    const t = outilDe(outil), cle = outil + '|' + stylos.map((x) => x.id + x.nom).join();
    $('#styloOutilIcone').replaceChildren(icone(outil));
    $('#styloOutilNom').textContent = L(...t.nom);
    $('#styloOutilAide').textContent = L(...t.aide);
    $('#styloChampOutilStylo').hidden = t.cree === 'gomme';
    choixStylo($('#styloOutilStylo'), styloOutilId());
    if (cle === champsOutilDe) return;
    champsOutilDe = cle;
    temoins.outil = [];
    const ou = (valeursOutils[outil] ||= {}), valeur = (id) => ou[id] ?? t.reglages.find((d) => d.id === id)?.defaut;
    $('#styloReglagesOutil').replaceChildren(...t.reglages.map((d) => {
      const [boite, temoin] = champReglage(d, { lire: () => valeur(d.id), ecrire: (v) => { ou[d.id] = v; memoire.ecrire(CLE_OUTILS, JSON.stringify(valeursOutils)); },
        profil: () => d.defaut, nomProfil: L('d’origine', 'by default'), annulable: false, apres: () => { regionVue = null; if (outil === 'remplir' && pointeur) demanderRegion(pointeur); ed.dessiner(); } });
      temoins.outil.push(() => { temoin(); boite.hidden = !!d.si && ![].concat(d.si.vaut).includes(valeur(d.si.reglage)); });
      return boite;
    }));
    for (const f of temoins.outil) f();
  }
  // le curseur montre l'outil : son icône, cernée de blanc, la pointe à l'endroit qui agit
  const POINTES = { selection: [5, 3], remplir: [19, 19], pinceau: [5, 19], gomme: [8, 19], crayon: [4, 20] }, curseurs = {};
  function curseurDe(id) {
    if (!curseurs[id]) {
      const d = icone(id).innerHTML, [hx, hy] = POINTES[id] || [12, 12];
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="#fff" stroke-width="4">${d}</g><g stroke="#111" stroke-width="2">${d}</g></svg>`;
      curseurs[id] = `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${hx} ${hy}, crosshair`;
    }
    return curseurs[id];
  }
  // Remplissage intelligent : ce que le plateau trace (traitsVus), redonné au fil de calcul à chaque changement (le même
  // tableau y reste : la carte de region est gardée tant qu'il revient) ; le survol demande la zone, une à la fois
  function envoyerVus() {
    if (outil !== 'remplir') return;
    regionVue = null;
    const entree = entreeDe(plateauCourant());
    if (fil) fil.postMessage({ vus: entree }); else vusCache = StyloOutils.traitsVus(entree, formes);
  }
  function survoler(q) {
    pointeur = q;
    if (outil === 'remplir') demanderRegion(q);
    else ed.dessiner();
  }
  let regionEnRoute = false, prochaine = null, numeroRegion = 0;
  const attentesRegion = new Map();
  function demanderRegion(point, clic = false) {
    if (!point) { regionVue = null; avisOutil(''); ed.dessiner(); return; }
    const q = { point, clic, id: ++numeroRegion };
    if (regionEnRoute && !clic) { prochaine = q; return; }
    envoyerRegion(q);
  }
  // l'image (une photo) sous le point, la plus haute : sa zone de couleur, dans le repère de sa forme
  function photoSous(q) {
    return [...objets].reverse().find((o) => {
      const f = formes.get(o.id);
      if (o.type !== 'photo' || o.cache || !f || !grisDe.get(o.contenu)) return false;
      const [a, b] = StyloOutils.versObjet(q, o);
      return Math.abs(a) <= f.l / 2 && Math.abs(b) <= f.h / 2;
    });
  }
  function envoyerRegion(q) {
    const v = valeursDe('remplir');
    let message;
    if (v.source === 'image') {
      const o = photoSous(q.point);
      if (!o) return regionRecue({ region: q.id, resultat: { raison: 'sansImage' } }, q);
      attentesRegion.set(q.id, { q, o });
      message = { regionImage: { id: q.id, cle: o.contenu, point: StyloOutils.versObjet(q.point, o), options: { tolerance: v.toleranceCouleur } } };
    } else {
      attentesRegion.set(q.id, { q });
      message = { region: { id: q.id, point: q.point, options: { tolerance: v.tolerance, zone: G.cadre(orientation, margesFeuille).zone } } };
    }
    regionEnRoute = true;
    if (fil) { fil.postMessage(message); return; }
    try {
      const r = message.region ? StyloOutils.region(vusCache || (vusCache = StyloOutils.traitsVus(entreeDe(plateauCourant()), formes)), q.point, message.region.options)
        : StyloOutils.regionImage(grisDe.get(message.regionImage.cle), message.regionImage.point, message.regionImage.options);
      regionRecue({ region: q.id, resultat: r });
    } catch (e) { regionRecue({ region: q.id, resultat: { raison: 'erreur', erreur: String(e.message || e) } }); }
  }
  function regionRecue({ region: id, resultat }, direct) {
    const a = attentesRegion.get(id) || (direct && { q: direct });
    attentesRegion.delete(id);
    if (!direct) regionEnRoute = false;
    if (a && outil === 'remplir') {
      const r = a.o && resultat.polygones ? { ...resultat, polygones: StyloOutils.versCadre(resultat.polygones, a.o) } : resultat;
      const dit = r.raison === 'sansImage' ? [L('Pas d’image sous le pointeur : choisissez « Les traits », ou visez une image.', 'No picture under the pointer: choose “The lines”, or aim at a picture.')]
        : r.raison === 'erreur' ? [r.erreur] : StyloOutils.message(r) && [L(...StyloOutils.message(r))];
      if (a.q.clic) remplirRegion(r, dit);
      else {
        regionVue = r;
        avisOutil(dit ? dit[0] : L('Cliquez pour remplir cette zone.', 'Click to fill this area.'), !!dit);
        ed.dessiner();
      }
      $('#styloFeuille').dataset.survol = r.raison || 'zone'; // pour les essais : ce que montre le survol
    }
    if (prochaine && !regionEnRoute) { const p = prochaine; prochaine = null; envoyerRegion(p); }
  }
  // un objet créé par un outil : en haut de la pile, au stylo de l'outil ; une annulation
  function ajouterOutil(type, geometrie, valeurs, nom) {
    noter();
    const o = { id: nouvelId(), nom, ...(type !== 'gomme' && { stylo: styloOutilId() }), cache: false, ...StyloOutils.objet(type, geometrie, valeurs) };
    objets.push(o);
    assurerFormes();
    afficherObjets();
    ed.dessiner();
    calculer();
    return o;
  }
  const valeursRemplir = (id) => { const v = valeursDe(id); return { remplissage: v.remplissage, ecart: v.ecart, angleHachures: v.angleHachures, tour: v.tour }; };
  function remplirRegion(r, dit) {
    if (dit || !r.polygones?.length) { avisOutil(dit ? dit[0] : L('Rien à remplir ici.', 'Nothing to fill here.'), true); return; }
    ajouterOutil('remplissage', r.polygones, valeursRemplir('remplir'), L('Remplissage', 'Fill'));
    regionVue = null;
    avisOutil(L('Zone remplie. Cmd + Z l’annule.', 'Area filled. Cmd + Z undoes it.'));
  }
  // pinceau, gomme : la surface couverte ; crayon : un trait lissé (mmParPx : mm par pixel de l'écran)
  function tracerOutil(points, mmParPx) {
    if (outil === 'crayon') {
      const v = valeursDe('crayon'), t = StyloOutils.lisserMain(points, { force: v.force, fermer: v.fermer, ecran: mmParPx });
      if (t) ajouterOutil('main', [t], {}, L('Main levée', 'Freehand'));
      return;
    }
    const polygones = StyloOutils.peindre([{ points, rayon: valeurOutil(outil, 'taille') / 2 }]);
    if (!polygones.length) return;
    if (outil === 'gomme') ajouterOutil('gomme', polygones, {}, L('Gomme', 'Eraser'));
    else ajouterOutil('remplissage', polygones, valeursRemplir('pinceau'), L('Peinture', 'Paint'));
  }
  // par-dessus les objets : la zone survolée (pleine : à la couleur du stylo ; ouverte : en rouge pâle, sa fuite cerclée),
  // et le rond du pinceau ou de la gomme sous le pointeur
  function dessusOutil(ctx, kCss) {
    if (outil === 'remplir' && regionVue?.polygones?.length) {
      const p = new Path2D(), ouverte = regionVue.raison === 'ouverte';
      for (const poly of regionVue.polygones) poly.forEach(([a, b], i) => (i ? p.lineTo(a, b) : p.moveTo(a, b)));
      ctx.fillStyle = ouverte ? 'rgba(229, 57, 53, 0.16)' : `#${stylo(styloOutilId()).couleur}55`;
      ctx.fill(p, 'evenodd');
      ctx.strokeStyle = ouverte ? 'rgba(229, 57, 53, 0.7)' : '#0097d4';
      ctx.lineWidth = 1.5 / kCss;
      ctx.stroke(p);
      if (ouverte && regionVue.fuite) {
        ctx.beginPath();
        ctx.arc(regionVue.fuite.point[0], regionVue.fuite.point[1], Math.max(regionVue.fuite.largeur / 2 + 1, 10 / kCss), 0, 2 * Math.PI);
        ctx.strokeStyle = '#d32f2f';
        ctx.lineWidth = 2.5 / kCss;
        ctx.stroke();
      }
    }
    if ((outil === 'pinceau' || outil === 'gomme') && pointeur) {
      ctx.beginPath();
      ctx.arc(pointeur[0], pointeur[1], valeurOutil(outil, 'taille') / 2, 0, 2 * Math.PI);
      ctx.strokeStyle = outil === 'gomme' ? 'rgba(90, 90, 90, 0.9)' : '#0097d4';
      ctx.lineWidth = 1.2 / kCss;
      ctx.stroke();
    }
  }
  // la pointe du stylo d'un objet créé par un outil (son plateau : ses stylos)
  function largeurStylo(o) {
    const q = plateaux.find((x) => objetsDe(x).includes(o)), ls = q && q.id !== plateauId ? q.stylos : stylos;
    return largeurDe(ls.find((x) => x.id === o.stylo) || ls[0]);
  }

  /* ---------- Miroir ; plusieurs objets : aligner, répartir, grouper (lot A5) ---------- */
  const retourner = (sens) => { const o = objet(choisi); if (!o) return; noter(); Object.assign(o, StyloOutils.retourner(o, sens)); afficherObjet(); ed.dessiner(); calculer(); };
  $('#styloMiroirH').onclick = () => retourner('h');
  $('#styloMiroirV').onclick = () => retourner('v');
  const boites = () => choisisLibres().filter((o) => formes.get(o.id)).map((o) => ({ o, b: G.boiteObjet(o, formes.get(o.id)) }));
  // aligner sur la boîte de tous les objets choisis (y vers le haut : le haut, c'est y1)
  for (const b of document.querySelectorAll('[data-aligner]')) b.onclick = () => {
    const l = boites(), m = b.dataset.aligner;
    if (l.length < 2) return;
    noter();
    const X0 = Math.min(...l.map((e) => e.b.x0)), X1 = Math.max(...l.map((e) => e.b.x1)), Y0 = Math.min(...l.map((e) => e.b.y0)), Y1 = Math.max(...l.map((e) => e.b.y1));
    for (const { o, b: c } of l) {
      if (m === 'gauche') o.x += X0 - c.x0; else if (m === 'droite') o.x += X1 - c.x1; else if (m === 'centreX') o.x += (X0 + X1 - c.x0 - c.x1) / 2;
      else if (m === 'haut') o.y += Y1 - c.y1; else if (m === 'bas') o.y += Y0 - c.y0; else o.y += (Y0 + Y1 - c.y0 - c.y1) / 2;
    }
    afficherObjet();
    ed.dessiner();
    calculer();
  };
  // répartir : les centres à intervalles égaux entre le premier et le dernier (3 objets ou plus)
  for (const b of document.querySelectorAll('[data-repartir]')) b.onclick = () => {
    const k = b.dataset.repartir, centre = (e) => (k === 'x' ? (e.b.x0 + e.b.x1) / 2 : (e.b.y0 + e.b.y1) / 2), l = boites().sort((a, c) => centre(a) - centre(c));
    if (l.length < 3) return;
    noter();
    const a = centre(l[0]), z = centre(l[l.length - 1]);
    l.forEach((e, i) => { e.o[k] += a + (z - a) * i / (l.length - 1) - centre(e); });
    afficherObjet();
    ed.dessiner();
    calculer();
  };
  // grouper : un numéro de groupe commun ; un clic sur l'un d'eux les choisit tous, ils bougent ensemble
  $('#styloGrouper').onclick = () => { const l = choisisLibres(); if (l.length < 2) return; noter(); const g = nouvelId(); for (const o of l) o.groupe = g; afficherObjets(); afficherObjet(); };
  $('#styloDegrouper').onclick = () => { const l = choisisLibres().filter((o) => o.groupe); if (!l.length) return; noter(); for (const o of l) delete o.groupe; afficherObjets(); afficherObjet(); };
  $('#styloPlusieursFini').onclick = () => choisir(null);

  // Un texte dans une police de l'ordinateur (chantier D) : écrit par l'ordinateur en image (page seulement), puis tracé
  // par un mode d'image comme une photo (d'office : Trait pour une police fine, Contours pour une grasse)
  function texteOrdinateur(o, prec) {
    const cle = 'texte-' + o.id;
    try {
      const img = StyloPolices.imageTexte(o.texte || ' ', { famille: o.famille, graisse: o.graisse, italique: o.italique, hauteur: o.hauteur, interligne: o.interligne, alignement: o.alignement });
      grisDe.set(cle, img);
      if (fil) fil.postMessage({ image: { cle, img } });
      formes.delete(o.id);
      convertirPhoto(o, prec, cle, Math.max(img.w, img.h) * img.mmParPx / G.PHOTO_COTE);
    } catch (e) { dire($('#msgDessin'), String(e.message || e), 'ko'); }
  }
  function photoRecue({ photo: id, jeton: j, forme, erreur, image }) {
    const o = tousObjets().find((v) => v.id === id); // la photo d'un autre plateau aussi
    versionFormes++;
    if (!o || jetons.get(id) !== j) return; // un réglage plus récent est en route
    if (erreur) { dire($('#msgDessin'), TROP[erreur] || (Array.isArray(erreur) ? L(...erreur) : erreur), 'ko'); formes.set(id, { ...formes.get(id), traits: [] }); envoyerForme(id, formes.get(id)); }
    else {
      formes.set(id, forme);
      if (image && o.type === '3d') tailleReelle(o, image);
      if (o.mode === 'auto') { o.mode = forme.mode; clesFormes.set(id, cleForme(o)); }
      // plusieurs couleurs : chaque couleur trouvée a d'office le stylo de couleur la plus proche (§4 : o.attribution)
      if (forme.couleurs?.length) {
        const q = plateaux.find((x) => objetsDe(x).includes(o)), lesStylos = q && q.id !== plateauId ? q.stylos : stylos;
        o.attribution = { ...o.attribution };
        for (const c of forme.couleurs) if (!lesStylos.some((x) => x.id === o.attribution[c])) o.attribution[c] = StyloCouleurs.plusProche(c, lesStylos);
      }
      if (choisi === id) afficherObjet();
      afficherObjets(); // les pastilles de la scène : les stylos de ses couleurs
      if (!fil) envoyerForme(id, forme);
    }
    ed.dessiner();
    calculer();
  }

  /* ---------- Images : décodées, détourées (fond blanc retiré), recadrées sur le dessin ---------- */
  const toile = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  function gris(c) {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, g = new Uint8Array(c.width * c.height);
    for (let i = 0; i < g.length; i++) g[i] = Math.round(0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2]);
    return { w: c.width, h: c.height, gris: g };
  }
  async function decoder(source) {
    const im = new Image();
    im.src = source;
    await im.decode();
    return im;
  }
  // Une image choisie : entière, sur fond blanc (la transparence devient du blanc), à COTE_IMAGE px de grand côté (assez
  // pour tous les modes de tracé, chantier B : ni recadrée sur l'encre, ni agrandie au-delà), en couleurs (Plusieurs
  // couleurs, CMJN) ; le seuil du clair trouvé tout seul ; gardée en PNG, sans perte
  const COTE_IMAGE = 1000;
  // l'image de travail d'une toile : { w, h, rgba } (le fil de calcul la met en gris s'il le faut)
  const enCouleurs = (c) => ({ w: c.width, h: c.height, rgba: c.getContext('2d').getImageData(0, 0, c.width, c.height).data });
  function surBlanc(im) {
    const r = COTE_IMAGE / Math.max(im.naturalWidth, im.naturalHeight), c = toile(Math.max(1, Math.round(im.naturalWidth * r)), Math.max(1, Math.round(im.naturalHeight * r)));
    const x = c.getContext('2d');
    x.fillStyle = '#ffffff';
    x.fillRect(0, 0, c.width, c.height);
    x.drawImage(im, 0, 0, c.width, c.height);
    return c;
  }
  async function preparerImage(fichier) {
    const url = URL.createObjectURL(fichier);
    try {
      const im = await decoder(url);
      if (im.naturalWidth * im.naturalHeight > 50e6) return { erreur: TROP.pixels };
      const c = surBlanc(im), g = gris(c), seuil = G.seuilAuto(g.gris);
      if (!G.boiteEncre(g, seuil, Math.round(Math.max(c.width, c.height) * 0.01)))
        return { erreur: L(`${cite(fichier.name)} est toute blanche : rien à tracer.`, `${cite(fichier.name)} is all white: nothing to draw.`) };
      return { donnees: c.toDataURL('image/png'), img: enCouleurs(c), seuil };
    } catch { return { erreur: L(`${cite(fichier.name)} n’est pas une image lisible.`, `${cite(fichier.name)} is not a readable image.`) }; }
    finally { URL.revokeObjectURL(url); }
  }
  // une photo gardée (projet relu) : décodée de nouveau, ramenée à COTE_IMAGE px (son cadre en mm ne change pas), convertie
  async function chargerPhoto(contenu) {
    if (grisDe.has(contenu) || !contenus.get(contenu)) return;
    try {
      const im = await decoder(contenus.get(contenu).donnees);
      poserImage(contenu, enCouleurs(surBlanc(im)), im);
    } catch { /* image abîmée : l'objet reste sans traits */ }
  }
  function poserImage(contenu, img, im) {
    grisDe.set(contenu, img);
    if (im) imagesDe.set(contenu, im);
    if (fil) fil.postMessage({ image: { cle: contenu, img } });
    for (const o of tousObjets()) if (o.contenu === contenu) { clesFormes.delete(o.id); }
    assurerFormes();
  }

  /* ---------- Ajouter, retirer, dupliquer ---------- */
  const nouveauContenu = () => 'c' + Date.now().toString(36) + (++suivant);
  // posé au centre de la zone, à une taille qui tient, déjà choisi : à déplacer tout de suite
  function poser(o, l, h) {
    const z = G.cadre(orientation, margesFeuille).zone;
    o.x = (z.x0 + z.x1) / 2;
    o.y = (z.y0 + z.y1) / 2;
    if (l > 0 && h > 0 && o.type !== 'texte') o.echelle = Math.min(o.type === 'photo' ? Infinity : 1, 0.8 * Math.min((z.x1 - z.x0) / l, (z.y1 - z.y0) / h));
    noter();
    objets.push(o);
    choisir(o.id);
    assurerFormes();
    toutAfficher();
  }
  // Le SVG en image de COTE_IMAGE px de côté (sa taille donnée d'après son viewBox, sinon d'après ses traits)
  async function svgEnImage(source, nom, lu) {
    const doc = new DOMParser().parseFromString(source, 'image/svg+xml'), r = doc.documentElement;
    let vb = String(r.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if (!(vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0)) {
      const b = G.boite(lu.traits), px = 25.4 / 96; // traits en mm, le SVG en pixels
      if (!b) return null;
      vb = [b.x0 / px, b.y0 / px, (b.x1 - b.x0) / px || 1, (b.y1 - b.y0) / px || 1];
      r.setAttribute('viewBox', vb.join(' '));
    }
    const k = COTE_IMAGE / Math.max(vb[2], vb[3]);
    r.setAttribute('width', String(Math.round(vb[2] * k)));
    r.setAttribute('height', String(Math.round(vb[3] * k)));
    return new File([new XMLSerializer().serializeToString(doc)], nom, { type: 'image/svg+xml' });
  }
  // stylo : celui de l'image (un SVG tracé comme une image garde le stylo de sa couleur)
  async function ajouterFichier(f, stylo = null) {
    const m = $('#msgDessin');
    if (!f) return;
    if (/\.(stl|3mf)$/i.test(f.name || '')) return ajouterModele(f);
    if (f.size > LIM.octets) return dire(m, TROP.octets, 'ko'); // pas même lu
    dire(m, '');
    const nom = f.name || 'image';
    if ((/\.svg$/i.test(nom) || f.type === 'image/svg+xml') && stylo == null) {
      const source = await f.text(), { lu, erreur } = lireSvg(nom, source);
      if (erreur) return dire(m, erreur, 'ko');
      // les images rangées dans le SVG (PNG ou JPEG en data:) : posées comme des images, leur clair retiré
      const incluses = imagesDuSvg(source);
      for (const [k, url] of incluses.entries()) {
        const blob = await (await fetch(url)).blob();
        await ajouterFichier(new File([blob], `${nom.replace(/\.svg$/i, '')}-image${incluses.length > 1 ? k + 1 : ''}.${blob.type === 'image/jpeg' ? 'jpg' : 'png'}`, { type: blob.type }));
      }
      if (!lu.traits.length) return incluses.length ? undefined : dire(m, L(`${cite(nom)} n’a aucun trait à tracer.`, `${cite(nom)} has no line to draw.`), 'ko');
      // presque tout en formes pleines (un dessin vectorisé, réglage « SVG en formes pleines ») : tracé comme une image
      if (G.vectorise(lu.traits, trace.vectorise)) {
        const image = await svgEnImage(source, nom, lu);
        if (image) {
          attribuer([lu.couleurs[0]]);
          return ajouterFichier(image, attribution.get(lu.couleurs[0]));
        }
      }
      const contenu = nouveauContenu();
      contenus.set(contenu, { type: 'svg', nom, source });
      const f2 = formeSvg(contenu);
      attribuer(f2.couleurs);
      const notes = f2.messages.filter((k) => !(k === 'image' && incluses.length)).map((k) => MESSAGES[k]);
      if (notes.length) dire(m, notes.join(' '));
      poser({ id: nouvelId(), type: 'svg', nom, contenu, echelle: 1, angle: 0, cache: false }, f2.l, f2.h);
      return;
    }
    if (!/^image\/(png|jpeg|svg\+xml)$/.test(f.type) && !/\.(png|jpe?g)$/i.test(nom))
      return dire(m, L('Choisissez une image PNG, JPEG ou SVG.', 'Choose a PNG, JPEG or SVG image.'), 'ko');
    dire(m, L('Lecture de l’image…', 'Reading the image…'));
    const p = await preparerImage(f);
    if (p.erreur) return dire(m, p.erreur, 'ko');
    dire(m, '');
    const contenu = nouveauContenu();
    // le fichier d'origine aussi (ses couleurs, plan atelier A2), jusqu'à 10 Mo : le projet reste raisonnable
    const origine = f.size <= 10e6 ? await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ok(undefined); r.readAsDataURL(f); }) : undefined;
    contenus.set(contenu, { type: 'photo', nom, donnees: p.donnees, ...(origine && { origine }) });
    const k = G.PHOTO_COTE / Math.max(p.img.w, p.img.h);
    const o = { id: nouvelId(), type: 'photo', nom, contenu, echelle: 1, angle: 0, cache: false, stylo: stylo ?? stylos[0].id, mode: 'auto', seuil: p.seuil,
      ecart: trace.hachuresEcart, angleHachures: trace.hachuresAngle, lissage: trace.lissage, barbes: true };
    grisDe.set(contenu, p.img);
    if (fil) fil.postMessage({ image: { cle: contenu, img: p.img } });
    decoder(p.donnees).then((im) => { imagesDe.set(contenu, im); ed.dessiner(); }).catch(() => {});
    poser(o, p.img.w * k, p.img.h * k);
  }
  // les images d'un SVG données dans le fichier lui-même (data:image/png ou jpeg, 4 au plus) ; un lien vers un autre
  // fichier ne se suit pas
  function imagesDuSvg(source) {
    const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
    return [...doc.getElementsByTagName('image')].map((e) => String(e.getAttribute('href') ?? e.getAttribute('xlink:href') ?? ''))
      .filter((h) => /^data:image\/(png|jpeg);base64,/i.test(h)).slice(0, 4);
  }
  // les couleurs d'un SVG : une couleur = un stylo (celui de même couleur, sinon un nouveau, 8 au plus, sinon le plus proche)
  function attribuer(couleurs) {
    for (const c of couleurs) {
      if (attribution.has(c) && stylos.some((s) => s.id === attribution.get(c))) continue;
      const meme = stylos.find((s) => s.couleur === c);
      if (!meme && stylos.length < G.STYLOS_MAX) stylos.push(nouveauStylo(c, stylos[0].profil));
      attribution.set(c, (meme || stylos.find((s) => s.couleur === c) || plusProche(c, stylos, (s) => s.couleur)).id);
    }
  }
  function ajouterTexte() {
    const d = (id) => defautDe('texte', id);
    poser({ id: nouvelId(), type: 'texte', nom: L('Texte', 'Text'), texte: L('Bonjour', 'Hello'), hauteur: d('hauteur'), interligne: d('interligne'), alignement: d('alignement'),
      ...(d('police') !== 'baton' && { police: d('police') }), echelle: 1, angle: 0, cache: false, stylo: stylos[0].id });
    StyloAtelier.tiroir('panneau'); // téléphone : le champ du texte est dans le tiroir des réglages
    $('#styloTexte').focus();
    $('#styloTexte').select();
  }
  function retirer(id) {
    noter();
    objets = objets.filter((o) => o.id !== id);
    formes.delete(id);
    clesFormes.delete(id);
    envoyerForme(id, null);
    if (choisi === id) choisi = null;
    selection.delete(id);
    toutAfficher();
  }
  // plusieurs objets choisis, supprimés d'un coup (une annulation) ; « Annuler » dans le message
  function retirerChoisis() {
    const ids = new Set(choisisLibres().map((o) => o.id));
    if (!ids.size) return;
    noter();
    objets = objets.filter((o) => !ids.has(o.id));
    for (const id of ids) { formes.delete(id); clesFormes.delete(id); envoyerForme(id, null); }
    choisi = null;
    selection = new Set();
    toutAfficher();
    direAvecAnnuler($('#msgDessin'), L(`${ids.size} objets supprimés.`, `${ids.size} objects deleted.`));
  }
  function dupliquer(id) {
    const o = objet(id);
    if (!o) return;
    noter();
    const copie = { ...o, id: nouvelId(), x: o.x + 5, y: o.y - 5 };
    objets.push(copie);
    choisir(copie.id);
    assurerFormes();
    toutAfficher();
  }
  $('#styloAjoutTexte').onclick = ajouterTexte;
  $('#styloAjoutImage').onclick = () => $('#styloFichier').click();
  $('#styloFichier').onchange = (ev) => { const f = ev.target.files[0]; ev.target.value = ''; ajouterFichier(f); };
  // une image glissée sur l'onglet
  const vueStylo = $('#stylo');
  const fichiers = (e) => [...(e.dataTransfer?.types || [])].includes('Files'); // pas un objet de la scène qu'on déplace
  vueStylo.addEventListener('dragover', (e) => { if (!fichiers(e)) return; e.preventDefault(); $('#styloPlan').classList.add('survol'); });
  vueStylo.addEventListener('dragleave', (e) => { if (e.target === vueStylo || !vueStylo.contains(e.relatedTarget)) $('#styloPlan').classList.remove('survol'); });
  vueStylo.addEventListener('drop', (e) => { if (!fichiers(e) || /\.pfstylo$/i.test(e.dataTransfer.files[0]?.name || '')) return; e.preventDefault(); $('#styloPlan').classList.remove('survol'); ajouterFichier(e.dataTransfer.files[0]); });

  /** Un message qui se défait : « Stylo retiré. [Annuler] » (plan atelier A1 : une suppression se dit avec Annuler). */
  function direAvecAnnuler(m, texte, defaire = annuler) {
    const b = el('button', { type: 'button', className: 'bouton annuler', textContent: L('Annuler', 'Undo') });
    b.onclick = () => { dire(m, ''); defaire(); };
    m.className = 'message ok';
    m.replaceChildren(texte + ' ', b);
  }

  /* ---------- Annuler, rétablir ---------- */
  const avant = [], apres = [];
  let dernierGenre = '', dernierTemps = 0;
  // les profils aussi (S5) : annuler un réglage complet retire le profil qu'il a créé, annuler une suppression le remet
  const instantane = () => { rangerPlateau(); return JSON.stringify({ plateaux, plateauId, marges: margesFeuille, defauts: defautsObjets, profils }); };
  // à appeler avant un changement ; une suite de petits gestes du même genre (frappe, flèches) ne compte qu'une fois
  // duProjet : faux pour un geste qui ne touche que les profils (renommer, dupliquer) : annulable, sans marquer le projet
  // « modifié » (les profils ne sont pas dans le .pfstylo, N7)
  function noter(genre = '', duProjet = true) {
    const t = Date.now();
    if (genre && genre === dernierGenre && t - dernierTemps < 1200) { dernierTemps = t; return; }
    avant.push(instantane());
    if (avant.length > 100) avant.shift();
    apres.length = 0;
    [dernierGenre, dernierTemps] = [genre, t];
    boutonsHistorique();
    if (duProjet) marquer(true);
  }
  /** Le projet a changé depuis son dernier enregistrement (ou non) : son nom et « modifié » dans la barre. */
  let modifieRust = null;
  function marquer(modifie) {
    projet.modifie = modifie;
    if (modifie !== modifieRust) { modifieRust = modifie; invoke('stylo_modifie', { modifie }).catch(() => {}); } // la fermeture est retenue tant qu'il l'est
    $('#styloProjetNom').textContent = nomProjet();
    $('#styloProjetModifie').hidden = !modifie;
    $('#styloMenuProjet').title = projet.chemin || nomProjet();
  }
  function restaurer(json) {
    const e = JSON.parse(json);
    const ids = new Set(e.plateaux.flatMap((p) => p.objets.map((o) => o.id)));
    for (const o of tousObjets()) if (!ids.has(o.id)) { formes.delete(o.id); clesFormes.delete(o.id); envoyerForme(o.id, null); }
    plateaux = e.plateaux;
    margesFeuille = e.marges;
    defautsObjets = e.defauts || {};
    if (e.profils) { profils = e.profils; garderProfils(); }
    chargerPlateau(plateaux.find((p) => p.id === e.plateauId) || plateaux[0]);
    if (!objet(choisi)) choisi = null;
    assurerFormes();
    toutAfficher();
  }
  function annuler() { if (!avant.length) return; apres.push(instantane()); restaurer(avant.pop()); dernierGenre = ''; boutonsHistorique(); }
  function retablir() { if (!apres.length) return; avant.push(instantane()); restaurer(apres.pop()); dernierGenre = ''; boutonsHistorique(); }
  function boutonsHistorique() { $('#styloAnnuler').disabled = !avant.length; $('#styloRetablir').disabled = !apres.length; }
  $('#styloAnnuler').onclick = annuler;
  $('#styloRetablir').onclick = retablir;

  /* ---------- La feuille interactive ---------- */
  let gesteNote = false;
  const ed = StyloEditeur($('#styloFeuille'), {
    cadre: () => G.cadre(orientation, margesFeuille),
    objets: () => objets,
    forme: (id) => formes.get(id),
    choisi: () => choisi,
    choisis: () => [...selection],
    choisir,
    choisirZone,
    outil: () => outil,
    curseur: () => curseurDe(outil),
    survol: (q) => survoler(q),
    clic: (q) => demanderRegion(q, true),
    trait: (points, mmParPx) => tracerOutil(points, mmParPx),
    trace: () => ({ largeur: outil === 'crayon' ? largeurDe(stylo(styloOutilId())) : valeurOutil(outil, 'taille') || 1,
      couleur: outil === 'gomme' ? 'rgba(150, 150, 150, 0.55)' : `#${stylo(styloOutilId()).couleur}${outil === 'crayon' ? '' : '66'}` }),
    dessus: (ctx, kCss) => dessusOutil(ctx, kCss),
    couleur: (o, c) => '#' + styloDeCouleur(o, c).couleur,
    image: (o) => ($('#styloVoirImage').checked && o.type === 'photo' ? imagesDe.get(o.contenu) : null),
    changer(id, valeurs) {
      const o = objet(id);
      if (!o) return;
      if (!gesteNote) { noter(); gesteNote = true; }
      Object.assign(o, valeurs);
      if (valeurs.hauteur != null) assurerFormes();
      ed.dessiner();
      afficherObjet(false);
    },
    fin() {
      gesteNote = false;
      assurerFormes(); // une photo en hachures garde l'écart de ses lignes à sa nouvelle taille
      calculer();
      sauver();
    },
    ecrire: (id) => { choisir(id); StyloAtelier.tiroir('panneau'); $('#styloTexte').focus(); },
    // §4.6 : au doigt, « Choisir plusieurs » vaut la touche Maj ; un appui long ouvre le menu ⋯ de l'objet, sous le doigt
    plusieurs: () => plusieursAuDoigt,
    menu: (id, x, y) => { choisir(id); StyloAtelier.ouvrirMenu($('#styloMenuObjet'), false, [x, y]); },
  });
  let plusieursAuDoigt = false;
  const doigt = matchMedia('(pointer: coarse)');
  const montrerPlusieurs = () => { $('#styloPlusieurs').hidden = !doigt.matches; if (!doigt.matches) plusieursAuDoigt = false; $('#styloPlusieurs').setAttribute('aria-pressed', String(plusieursAuDoigt)); };
  doigt.addEventListener?.('change', montrerPlusieurs);
  montrerPlusieurs();
  $('#styloPlusieurs').onclick = () => { plusieursAuDoigt = !plusieursAuDoigt; montrerPlusieurs(); };
  $('#styloAjuster').onclick = () => ed.ajuster();
  $('#styloZoomPlus').onclick = () => ed.zoomer(1.25);
  $('#styloZoomMoins').onclick = () => ed.zoomer(0.8);
  $('#styloVoirImage').onchange = () => ed.dessiner();

  // Choisir (lot A5) : un objet, ou plusieurs (Maj + clic : ajouter : en ajoute ou en retire un ; un rectangle :
  // choisirZone) ; un objet d'un groupe vient avec tout son groupe. choisi : le dernier, celui du panneau s'il est seul.
  let selection = new Set();
  const membres = (id) => { const o = objet(id); return o?.groupe ? objets.filter((v) => v.groupe === o.groupe).map((v) => v.id) : [id]; };
  function choisir(id, { ajouter = false } = {}) {
    if (id != null) { fermerPages(); if (outil !== 'selection') choisirOutil('selection'); } // un objet choisi : ses réglages, dans le panneau
    if (ajouter && id != null) {
      if (selection.has(id)) { for (const m of membres(id)) selection.delete(m); id = [...selection].at(-1) ?? null; }
      else { if (choisi != null) selection.add(choisi); for (const m of membres(id)) selection.add(m); }
    } else selection = new Set(id == null ? [] : membres(id));
    if (id !== choisi) $('#styloPanneauCorps .panneau-defile').scrollTop = 0; // un autre choix : son panneau depuis le haut
    choisi = id;
    afficherObjets();
    afficherObjet();
    ed.dessiner();
  }
  function choisirZone(ids) {
    selection = new Set(ids.flatMap(membres));
    choisi = ids.at(-1) ?? null;
    afficherObjets();
    afficherObjet();
    ed.dessiner();
  }
  // les objets choisis (sans les verrouillés), pour les déplacer, les supprimer, les aligner
  const choisisLibres = () => objets.filter((o) => selection.has(o.id) && !o.bloque);

  // Clavier : flèches = 1 mm (Maj : 0,1 mm), Suppr = retirer, Cmd/Ctrl+Z et Maj+Cmd/Ctrl+Z, Cmd/Ctrl+D, C, V, Échap ;
  // aussi depuis un champ : le projet (Cmd/Ctrl+N, O, S, Maj+Cmd/Ctrl+S, F), un texte (T), envoyer ce plateau (Entrée),
  // le zoom (= ou +, −, 0 : ajuster), que des touches du ClickDeck envoient
  const zoom = (f) => () => { StyloAtelier.vue('preparer'); f(); }; // depuis l'aperçu, la feuille revient pour qu'on le voie
  document.addEventListener('keydown', (e) => {
    const cmd = e.metaKey || e.ctrlKey;
    // Cmd/Ctrl+Entrée ouvre la fenêtre d'envoi ; donné deux fois (une touche appuyée deux fois), il ne l'accepte pas
    if (cmd && e.key === 'Enter' && document.querySelector('dialog[open]')) { e.preventDefault(); return; }
    if (vueStylo.hidden || document.querySelector('dialog[open]')) return;
    const o = objet(choisi), k = e.key.toLowerCase();
    const projetTouche = cmd && !e.altKey && { n: nouveauProjet, o: ouvrirProjet, s: () => enregistrerProjet(e.shiftKey),
      f: () => { ouvrirPages(); champChercher.focus(); champChercher.select(); }, t: ajouterTexte, enter: () => envoyerPlateaux(false),
      '=': zoom(() => ed.zoomer(1.25)), '+': zoom(() => ed.zoomer(1.25)), '-': zoom(() => ed.zoomer(0.8)), '0': zoom(() => ed.ajuster())
    }[/^(Digit|Numpad)0$/.test(e.code) ? '0' : k]; // le 0 par sa place : « à » sur un clavier AZERTY
    if (projetTouche) { e.preventDefault(); projetTouche(); return; }
    if (e.key === 'Escape' && pagesVues()) { fermerPages(); return; } // aussi depuis un champ des pages
    if (e.target.closest('input, textarea, select, [contenteditable]')) return;
    if (cmd && k === 'z') { e.preventDefault(); e.shiftKey ? retablir() : annuler(); return; }
    if (cmd && k === 'd' && o) { e.preventDefault(); dupliquer(o.id); return; }
    if (cmd && k === 'c' && o && !getSelection().toString()) { e.preventDefault(); copier(o); return; }
    if (cmd && k === 'v' && presse) { e.preventDefault(); coller(); return; }
    if (e.key === 'Escape') { if (outil !== 'selection') choisirOutil('selection'); else choisir(null); return; }
    if (!o || StyloAtelier.courante() === 'apercu' || e.target.closest('[role="menu"], [role="separator"], .objets, #styloPages')) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (selection.size > 1) retirerChoisis(); else retirer(o.id); return; }
    const pas = e.shiftKey ? 0.1 : 1, d = { ArrowLeft: [-pas, 0], ArrowRight: [pas, 0], ArrowUp: [0, pas], ArrowDown: [0, -pas] }[e.key];
    const bougent = selection.size > 1 ? choisisLibres() : o.bloque ? [] : [o];
    if (!d || !bougent.length) return;
    e.preventDefault();
    noter('fleches');
    for (const v of bougent) { v.x = Math.round((v.x + d[0]) * 100) / 100; v.y = Math.round((v.y + d[1]) * 100) / 100; }
    afficherObjet(false);
    ed.dessiner();
    calculer();
  });

  /* ---------- À gauche, la scène : le plateau, puis ses objets du dessus au dessous ---------- */
  const icone = (nom) => StyloAtelier.icone(nom);
  const TYPES = { texte: L('Texte', 'Text'), svg: L('Dessin SVG', 'SVG drawing'), photo: L('Image', 'Image'), forme: L('Forme', 'Shape'), icone: L('Icône', 'Icon'), '3d': L('Modèle 3D', '3D model'),
    remplissage: L('Remplissage', 'Fill'), gomme: L('Gomme', 'Eraser'), main: L('Main levée', 'Freehand') };
  const nomObjet = (o) => o.titre || (o.type === 'texte' ? (o.texte.split('\n')[0] || TYPES.texte) : o.nom);
  // les stylos qui tracent un objet : ceux de ses couleurs (SVG), sinon le sien
  const stylosDe = (o) => { if (o.type === 'gomme') return []; const cs = (formes.get(o.id) || {}).couleurs || []; return cs.length ? [...new Set(cs.map((c) => styloDeCouleur(o, c)))] : [stylo(o.stylo)]; };
  function boutonIcone(nom, etiquette, action, presse) {
    const b = el('button', { type: 'button', className: 'icone', onclick: action }, icone(nom));
    b.setAttribute('aria-label', etiquette);
    b.title = etiquette;
    if (presse != null) b.setAttribute('aria-pressed', String(presse));
    return b;
  }
  // un menu ⋯ : [icône, texte, action, grisé] ; null : un trait de séparation
  function menuDe(id, etiquette, articles) {
    const ouvrir = boutonIcone('menu', etiquette);
    ouvrir.setAttribute('aria-haspopup', 'menu');
    ouvrir.setAttribute('aria-expanded', 'false');
    ouvrir.setAttribute('aria-controls', id);
    const menu = el('div', { className: 'menu a-droite', id, hidden: true }, ...articles.map((x) => {
      if (!x) return el('hr');
      const [nom, texte, action, grise] = x, b = el('button', { type: 'button', onclick: action, disabled: !!grise }, icone(nom), texte);
      b.setAttribute('role', 'menuitem');
      return b;
    }));
    menu.setAttribute('role', 'menu');
    return el('div', { className: 'menu-bloc' }, ouvrir, menu);
  }
  // le menu ⋯ d'un objet : les mêmes actions que celui du panneau de droite, puis « Déplacer vers » chaque autre plateau
  const ACTIONS = [['renommer', L('Renommer…', 'Rename…')], ['dupliquer', L('Dupliquer', 'Duplicate')], ['monter', L('Monter', 'Bring forward')],
    ['descendre', L('Descendre', 'Send backward')], ['supprimer', L('Supprimer', 'Delete')]];
  const menuObjet = (o) => menuDe('styloMenuObjet-' + o.id, L(`Plus d’actions sur ${nomObjet(o)}`, `More actions on ${nomObjet(o)}`), [
    ...ACTIONS.map(([a, texte]) => [a, texte, () => actionObjet(o, a)]), null,
    ...plateaux.filter((p) => p.id !== plateauId).map((p) => ['plateau', L(`Déplacer vers ${cite(nomPlateau(p))}`, `Move to ${cite(nomPlateau(p))}`), () => deplacer(o.id, p.id)]),
    ['ajouter', L('Déplacer vers un nouveau plateau', 'Move to a new plate'), () => deplacer(o.id, null), plateaux.length >= G.PLATEAUX_MAX]]);
  function actionObjet(o, action) {
    if (!objet(o.id)) return;
    if (action === 'renommer') { choisir(o.id); return renommerObjet(o); }
    if (action === 'dupliquer') return dupliquer(o.id);
    if (action === 'supprimer') return retirer(o.id);
    // monter : vers le dessus (la fin de la liste), descendre : vers le dessous
    const i = objets.indexOf(o), j = i + (action === 'monter' ? 1 : -1);
    if (j < 0 || j >= objets.length) return;
    noter();
    [objets[i], objets[j]] = [objets[j], objets[i]];
    toutAfficher();
  }
  // Renommer sur place : le texte devient un champ ; Entrée garde, Échap renonce ; garder(v) applique le nouveau nom
  function renommerDans(conteneur, valeur, etiquette, garder, apres) {
    const champ = el('input', { type: 'text', value: valeur, maxLength: 60, autocomplete: 'off' });
    champ.setAttribute('aria-label', etiquette);
    let fini = false; // Entrée puis la perte du focus : une seule fois
    const fin = (ok) => {
      if (fini) return;
      fini = true;
      const v = champ.value.trim();
      if (ok && v && v !== valeur) { noter(); garder(v); }
      apres(); // le champ s'en va avant de tout redessiner
    };
    champ.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); fin(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fin(false); } };
    champ.onblur = () => fin(true);
    conteneur.replaceChildren(champ);
    champ.focus();
    champ.select();
  }
  // Renommer un objet : le titre du panneau devient un champ
  function renommerObjet(o) {
    renommerDans($('#styloObjetTitre'), nomObjet(o), L('Nom de l’objet', 'Name of the object'), (v) => { o.titre = v; },
      () => { $('#styloObjetTitre').textContent = nomObjet(o); afficherObjets(); afficherObjet(); });
  }
  let tire = null; // l'objet que l'on glisse dans la scène
  // glisser un objet de la scène sur un autre plateau (son nœud dans la scène, sa carte sous la feuille) : il y va
  function cibleDeplacement(e, p) {
    const sur = (ev) => tire && p.id !== plateauId && [...(ev.dataTransfer?.types || [])].includes('text/plain');
    e.addEventListener('dragover', (ev) => { if (!sur(ev)) return; ev.preventDefault(); e.classList.add('dessus'); });
    e.addEventListener('dragleave', () => e.classList.remove('dessus'));
    e.addEventListener('drop', (ev) => {
      e.classList.remove('dessus');
      if (!sur(ev)) return;
      ev.preventDefault();
      ev.stopPropagation();
      deplacer(tire.id, p.id);
    });
  }
  // La scène : chaque plateau, puis les objets du plateau choisi (du dessus au dessous) ; les autres plateaux sont repliés
  function afficherObjets() {
    const arbre = $('#styloArbre');
    arbre.replaceChildren(...plateaux.flatMap((p, i) => {
      const ici = p.id === plateauId, nb = objetsDe(p).length;
      const nom = el('button', { type: 'button', className: 'objet-nom', textContent: nomPlateau(p), title: nomPlateau(p), onclick: () => ouvrirPlateau(p.id) });
      nom.setAttribute('aria-pressed', String(ici && choisi == null));
      const compte = el('span', { className: 'muet petit', textContent: nb ? String(nb) : L('vide', 'empty'), title: L(`${nb} objet${nb > 1 ? 's' : ''}`, `${nb} object${nb > 1 ? 's' : ''}`) });
      const noeud = el('div', { className: 'plateau-noeud' }, el('span', { className: 'plateau-icone' }, icone('plateau')), nom, compte, menuPlateau(p, i));
      noeud.setAttribute('aria-current', String(ici));
      noeud.dataset.plateau = String(p.id);
      cibleDeplacement(noeud, p);
      if (!ici) return [noeud];
      const ul = el('ul', { className: 'objets', id: 'styloObjets' }, ...[...objets].reverse().map((o) => {
      const nom = el('button', { type: 'button', className: 'objet-nom', textContent: nomObjet(o), title: `${TYPES[o.type]} : ${nomObjet(o)}` });
      nom.setAttribute('aria-pressed', String(selection.has(o.id) || o.id === choisi));
      nom.onclick = (e) => choisir(o.id, { ajouter: e.shiftKey || plusieursAuDoigt });
      const lesStylos = stylosDe(o), pastilles = el('span', { className: 'objet-pastilles', title: lesStylos.map((x) => x.nom).join(', ') }, ...lesStylos.map((x) => pastille(x.couleur)));
      pastilles.setAttribute('aria-label', L(`Stylos : ${pastilles.title}`, `Pens: ${pastilles.title}`));
      const voir = boutonIcone(o.cache ? 'oeil-ferme' : 'oeil', o.cache ? L('Montrer', 'Show') : L('Cacher', 'Hide'), () => { noter(); o.cache = !o.cache; toutAfficher(); });
      const verrou = boutonIcone(o.bloque ? 'cadenas' : 'cadenas-ouvert', o.bloque ? L('Déverrouiller', 'Unlock') : L('Verrouiller : ni déplacé, ni choisi sur la feuille', 'Lock: neither moved nor chosen on the sheet'),
        () => { noter(); o.bloque = !o.bloque; afficherObjets(); ed.dessiner(); }, !!o.bloque);
      const type = el('span', { className: 'objet-type', title: TYPES[o.type] }, icone(o.type));
      const li = el('li', { className: o.cache ? 'cache' : '', draggable: true }, type, nom, pastilles, voir, verrou, menuObjet(o));
      // glisser pour changer l'ordre : posé sur un autre objet, il prend sa place
      li.addEventListener('dragstart', (e) => { tire = o; li.classList.add('tire'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(o.id)); });
      li.addEventListener('dragend', () => { tire = null; li.classList.remove('tire'); });
      li.addEventListener('dragover', (e) => { if (!tire || tire === o) return; e.preventDefault(); li.classList.add('dessus'); });
      li.addEventListener('dragleave', () => li.classList.remove('dessus'));
      li.addEventListener('drop', (e) => {
        li.classList.remove('dessus');
        if (!tire || tire === o) return;
        e.preventDefault();
        e.stopPropagation();
        noter();
        const vu = [...objets].reverse().filter((v) => v !== tire);
        vu.splice(vu.indexOf(o), 0, tire);
        objets = vu.reverse();
        toutAfficher();
      });
      return li;
    }));
      ul.setAttribute('aria-label', L(`Objets de ${nomPlateau(p)}, du dessus au dessous`, `Objects of ${nomPlateau(p)}, from top to bottom`));
      return [noeud, ul];
    }));
    $('#styloVide').hidden = objets.length > 0;
    $('#styloPlateauAjouter').disabled = $('#styloPlateauPlus').disabled = plateaux.length >= G.PLATEAUX_MAX;
  }

  /* ---------- Plateaux : choisir, ajouter, dupliquer, renommer, réordonner, supprimer ; déplacer et copier des objets ---------- */
  const menuPlateau = (p, i) => menuDe('styloMenuPlateau-' + p.id, L(`Plus d’actions sur ${nomPlateau(p)}`, `More actions on ${nomPlateau(p)}`), [
    ['renommer', L('Renommer…', 'Rename…'), () => renommerPlateau(p)],
    ['dupliquer', L('Dupliquer', 'Duplicate'), () => dupliquerPlateau(p), plateaux.length >= G.PLATEAUX_MAX],
    ['monter', L('Monter', 'Move up'), () => deplacerPlateau(p, -1), i === 0],
    ['descendre', L('Descendre', 'Move down'), () => deplacerPlateau(p, 1), i === plateaux.length - 1],
    ['supprimer', L('Supprimer', 'Delete'), () => supprimerPlateau(p), plateaux.length < 2]]);
  // les changements qui touchent plusieurs plateaux se font dans leurs cases ; le plateau choisi est ensuite relu
  function surPlateaux(f) {
    rangerPlateau();
    const r = f();
    chargerPlateau(plateaux.find((p) => p.id === plateauId) || plateaux[0]);
    return r;
  }
  function ouvrirPlateau(id, objetChoisi = null) {
    if (id !== plateauId) {
      rangerPlateau();
      chargerPlateau(plateaux.find((p) => p.id === id));
      choisi = objetChoisi;
      toutAfficher();
    } else choisir(objetChoisi);
  }
  // un plateau vide qui prend les stylos et le tracé de `modele`, placé juste après lui
  function nouveauPlateau(modele) {
    const p = { id: nouvelId(), nom: '', orientation: modele.orientation, stylos: structuredClone(modele.stylos), trace: structuredClone(modele.trace), objets: [], attribution: {} };
    plateaux.splice(plateaux.indexOf(modele) + 1, 0, p);
    return p;
  }
  function ajouterPlateau() {
    if (plateaux.length >= G.PLATEAUX_MAX) return;
    noter();
    plateauId = surPlateaux(() => nouveauPlateau(plateauCourant())).id;
    chargerPlateau(plateauCourant());
    choisi = null;
    toutAfficher();
  }
  $('#styloPlateauAjouter').onclick = ajouterPlateau;
  $('#styloPlateauPlus').onclick = ajouterPlateau;
  function dupliquerPlateau(p) {
    if (plateaux.length >= G.PLATEAUX_MAX) return;
    noter();
    const copie = surPlateaux(() => {
      const c = nouveauPlateau(p);
      Object.assign(c, { nom: p.nom && `${p.nom} ${L('(copie)', '(copy)')}`.slice(0, 60), attribution: { ...p.attribution }, objets: p.objets.map((o) => ({ ...o, id: nouvelId() })) });
      return c;
    });
    rangerPlateau();
    chargerPlateau(copie);
    choisi = null;
    assurerFormes();
    toutAfficher();
  }
  function renommerPlateau(p) {
    const nom = document.querySelector(`#styloArbre [data-plateau="${p.id}"] .objet-nom`);
    if (!nom) return;
    renommerDans(nom, nomPlateau(p), L('Nom du plateau', 'Name of the plate'), (v) => { if (p.id === plateauId) rangerPlateau(); p.nom = v; }, () => { afficherObjets(); afficherObjet(); afficherPlateaux(); });
  }
  function deplacerPlateau(p, sens) {
    const i = plateaux.indexOf(p), j = i + sens;
    if (j < 0 || j >= plateaux.length) return;
    noter();
    [plateaux[i], plateaux[j]] = [plateaux[j], plateaux[i]];
    afficherObjets();
    afficherPlateaux();
    sauver();
  }
  async function supprimerPlateau(p) {
    if (plateaux.length < 2) return;
    const n = objetsDe(p).length;
    if (n && !(await T.dialog.ask(L(`Supprimer ${cite(nomPlateau(p))} et ${n > 1 ? `ses ${n} objets` : 'son objet'} ?`, `Delete ${cite(nomPlateau(p))} and its ${n > 1 ? `${n} objects` : 'object'}?`),
      { title: 'OneDrop PrintForge', kind: 'warning', okLabel: L('Supprimer', 'Delete'), cancelLabel: L('Annuler', 'Cancel') }))) return;
    const nom = nomPlateau(p);
    noter();
    surPlateaux(() => {
      const i = plateaux.indexOf(p);
      plateaux.splice(i, 1);
      if (p.id === plateauId) plateauId = plateaux[Math.min(i, plateaux.length - 1)].id;
    });
    if (!objet(choisi)) choisi = null;
    toutAfficher();
    direAvecAnnuler($('#msgDessin'), L(`${cite(nom)} supprimé.`, `${cite(nom)} deleted.`));
  }
  // ce qu'il faut pour poser un objet sur un autre plateau : lui, et les stylos qui le tracent ici
  const emporter = (o) => ({ o: { ...o }, stylo: { ...stylo(o.stylo) },
    couleurs: Object.fromEntries(((formes.get(o.id) || {}).couleurs || []).map((c) => [c, { ...stylo(attribution.get(c)) }])) });
  // posé sur le plateau `vers` (sa case) : chaque stylo y est retrouvé (même stylo, même couleur), sinon ajouté (8 au plus),
  // sinon le plus proche ; une couleur de SVG déjà donnée à un stylo du plateau le garde
  function deposer({ o, stylo: s, couleurs }, vers, id) {
    const placer = (x) => {
      let t = vers.stylos.find((v) => v.id === x.id && v.couleur === x.couleur) || vers.stylos.find((v) => v.couleur === x.couleur);
      if (!t && vers.stylos.length < G.STYLOS_MAX) vers.stylos.push(t = { ...x, id: vers.stylos.some((v) => v.id === x.id) ? nouvelId() : x.id });
      return t || plusProche(x.couleur, vers.stylos, (v) => v.couleur);
    };
    const c = { ...o, id };
    if (c.type === 'svg') { for (const [coul, x] of Object.entries(couleurs)) if (!vers.stylos.some((v) => v.id === vers.attribution[coul])) vers.attribution[coul] = placer(x).id; }
    else c.stylo = placer(s).id;
    vers.objets.push(c);
    return c;
  }
  // Déplacer vers un plateau (versId), ou vers un nouveau (null) ; l'objet garde son numéro, donc sa forme
  function deplacer(id, versId) {
    const o = objet(id);
    if (!o || (versId == null && plateaux.length >= G.PLATEAUX_MAX)) return;
    noter();
    const vers = surPlateaux(() => {
      const ici = plateauCourant(), v = plateaux.find((p) => p.id === versId) || nouveauPlateau(ici), bagage = emporter(o);
      ici.objets = ici.objets.filter((x) => x !== o);
      deposer(bagage, v, o.id);
      return v;
    });
    if (choisi === id) choisi = null;
    assurerFormes(); // une précision différente sur l'autre plateau
    toutAfficher();
    direAvecAnnuler($('#msgDessin'), L(`${cite(nomObjet(o))} est sur ${cite(nomPlateau(vers))}.`, `${cite(nomObjet(o))} is on ${cite(nomPlateau(vers))}.`));
  }
  // Copier, coller (Cmd/Ctrl + C, V) : sur le même plateau, la copie est décalée comme « Dupliquer »
  let presse = null;
  function copier(o) { presse = { ...emporter(o), de: plateauId }; }
  function coller() {
    if (!presse) return;
    noter();
    const c = surPlateaux(() => deposer(presse, plateauCourant(), nouvelId()));
    if (presse.de === plateauId) { const z = objet(c.id); z.x += 5; z.y -= 5; }
    choisir(c.id);
    assurerFormes();
    toutAfficher();
  }

  /* ---------- Panneau de droite : l'objet choisi ---------- */
  const champ = (id) => $('#' + id);
  // tout = vrai : aussi les champs qu'on est peut-être en train de taper
  function afficherObjet(tout = true) {
    selection = new Set([...selection].filter((id) => objet(id)));
    if (choisi != null && !objet(choisi)) choisi = null;
    if (choisi != null && !selection.has(choisi)) selection = new Set([choisi]);
    const o = objet(choisi), f = o && formes.get(o.id), plusieurs = selection.size > 1, avecOutil = outil !== 'selection';
    // le panneau de droite : un outil, plusieurs objets, l'objet choisi, ou le plateau ; les outils de la barre qui demandent un objet
    $('#styloPanneauOutil').hidden = !avecOutil;
    $('#styloPanneauPlusieurs').hidden = avecOutil || !plusieurs;
    $('#styloPanneauObjet').hidden = avecOutil || plusieurs || !o;
    $('#styloPanneauFeuille').hidden = avecOutil || plusieurs || !!o;
    $('#styloPanneauTitre').textContent = avecOutil ? L('Outil', 'Tool') : plusieurs ? L('Plusieurs objets', 'Several objects') : o ? TYPES[o.type] : nomPlateau(plateauCourant());
    for (const id of ['styloDupliquer', 'styloCentrer']) $('#' + id).disabled = !o || plusieurs;
    $('#styloRetirerObjet').disabled = !o && !plusieurs;
    if (avecOutil) return afficherOutil();
    if (plusieurs) {
      const n = selection.size, groupes = choisisLibres().some((v) => v.groupe);
      $('#styloPlusieursNom').textContent = L(`${n} objets choisis`, `${n} objects chosen`);
      for (const b of document.querySelectorAll('[data-repartir]')) b.disabled = n < 3;
      $('#styloDegrouper').disabled = !groupes;
      return;
    }
    if (!o) return;
    const ecrire = (id, v) => { const c = champ(id); if (tout || document.activeElement !== c) c.value = v; };
    if (!$('#styloObjetTitre input')) $('#styloObjetTitre').textContent = nomObjet(o);
    $('#styloObjetIcone').replaceChildren(icone(o.type));
    ecrire('styloX', Math.round(o.x * 10) / 10);
    ecrire('styloY', Math.round(o.y * 10) / 10);
    ecrire('styloAngle', Math.round((o.angle || 0) * 10) / 10);
    const echelle = o.type === 'texte' ? 1 : o.echelle;
    ecrire('styloL', f ? Math.round(f.l * echelle * 10) / 10 : '');
    ecrire('styloH', f ? Math.round(f.h * echelle * 10) / 10 : '');
    for (const e of document.querySelectorAll('#styloPanneauObjet .taille')) e.hidden = o.type === 'texte';
    $('#styloChampsTexte').hidden = o.type !== 'texte';
    $('#styloChampsPhoto').hidden = o.type !== 'photo' && o.type !== '3d';
    $('#styloVoirImage').closest('label').hidden = o.type !== 'photo';
    $('#styloChampStylo').hidden = o.type === 'svg';
    $('#styloNoteSvg').hidden = o.type !== 'svg';
    if (o.type === 'texte') {
      ecrire('styloTexte', o.texte);
      ecrire('styloHauteur', o.hauteur);
      ecrire('styloInterligne', o.interligne);
      ecrire('styloAlignement', o.alignement);
    }
    $('#styloChampStylo').hidden = o.type === 'svg' || o.type === 'gomme' || (o.type === 'photo' && ['couleurs', 'cmjn'].includes(o.mode));
    afficherReglagesObjet(o);
    choixStylo($('#styloObjetStylo'), o.stylo);
  }
  /* ---------- Réglages d'un objet par leur schéma (§4) : image (son mode), et ceux des modules ---------- */
  let champsDe = ''; // ce que montrent les champs de l'objet : refaits seulement s'il change (pas pendant une frappe)
  // les champs d'une liste de réglages, rangés sur l'objet (ou dans un de ses sous-objets : ou) ; la flèche rend la valeur
  // d'origine ; « montré seulement si » d'après les autres réglages de la liste
  function champsObjet(liste, o, ou = o) {
    const valeur = (id) => ou[id] ?? liste.find((x) => x.id === id)?.defaut;
    return liste.map((d) => {
      const [boite, temoin] = champReglage(d, { lire: () => valeur(d.id), ecrire: (v) => { ou[d.id] = v; }, profil: () => d.defaut, nomProfil: L('d’origine', 'by default'),
        apres: () => { assurerFormes(); ed.dessiner(); afficherObjets(); calculer(); } });
      temoins.objet.push(() => { temoin(); boite.hidden = !!d.si && ![].concat(d.si.vaut).includes(valeur(d.si.reglage)); });
      return boite;
    });
  }
  function afficherReglagesObjet(o) {
    const f = formes.get(o.id), cle = JSON.stringify([o.id, o.type, o.mode, o.police, f?.couches?.map((c) => c.couleur), Object.keys(o.fusion || {}), pieces3d.get(o.contenu)?.length]);
    if (o.type === 'texte') $('#styloPoliceNom').textContent = nomPolice(o);
    if (cle !== champsDe) {
      champsDe = cle;
      temoins.objet = [];
      $('#styloModes').replaceChildren(...(o.type === 'photo' || o.type === '3d' ? grilleModes(o) : []));
      $('#styloReglagesMode').replaceChildren(...(o.type !== 'photo' && o.type !== '3d' ? [] : o.mode === 'couleurs' ? [...champsObjet(StyloCouleurs.REGLAGES, o), ...couchesImage(o)]
        : o.mode === 'cmjn' ? couchesImage(o) : champsObjet(modeDe(o.mode)?.reglages || [], o)));
      // ce qui dépend du type : la police de l'ordinateur et sa façon de tracer ; les réglages d'une forme ; le remplissage
      if ((o.type === 'svg' || o.type === 'forme' || o.type === 'icone') && !o.remplir) o.remplir = {};
      if (o.type === 'forme' && !o.valeurs) o.valeurs = {};
      const titre = (fr, en) => el('p', { className: 'champ-titre', textContent: L(fr, en) });
      $('#styloReglagesObjet').replaceChildren(...(o.type === 'texte' && o.police === 'ordinateur'
        ? [...champsObjet(StyloPolices.REGLAGES.filter((d) => d.id === 'graisse' || d.id === 'italique'), o), titre('Tracer les lettres par', 'Draw the letters by'), choixModeTexte(o),
          ...champsObjet(modeDe(o.mode)?.reglages || [], o)]
        : o.type === 'forme' ? [...champsObjet(StyloFormes.TYPES.find((t) => t.id === o.forme)?.reglages || [], o, o.valeurs), titre('Remplissage', 'Fill'), ...champsObjet(StyloModes.REMPLIR, o, o.remplir)]
          : o.type === 'svg' || o.type === 'icone' ? [titre('Remplissage', 'Fill'), ...champsObjet(StyloModes.REMPLIR, o, o.remplir)]
            : o.type === '3d' ? reglages3d(o) : StyloOutils.OBJETS[o.type] ? champsObjet(StyloOutils.OBJETS[o.type].reglages, o) : []));
    }
    for (const t of temoins.objet) t();
  }
  // les modes qui vont à des lettres (traits ou aplats, pas les modes de tons d'une photo)
  function choixModeTexte(o) {
    const s = el('select', {}, ...StyloModes.MODES.filter((m) => m.pour.includes('image') || m.pour.includes('aplat')).map((m) => new Option(L(...m.nom), m.id)));
    s.value = o.mode === 'auto' ? '' : o.mode;
    s.setAttribute('aria-label', L('Tracer les lettres par', 'Draw the letters by'));
    s.onchange = () => { noter(); o.mode = s.value; assurerFormes(); afficherObjet(); ed.dessiner(); calculer(); };
    return s;
  }

  /* ---------- La police d'un texte (chantier D) : les polices au trait, chacune écrite dans sa police, puis celles de l'ordinateur ---------- */
  const nomPolice = (o) => (o.police === 'ordinateur' ? o.famille || L('Police de l’ordinateur', 'Computer font')
    : L(...(StyloPolices.LISTE.find((x) => x.id === (o.police || 'baton')) || StyloPolices.LISTE[0]).nom));
  let policesOrdi = null; // trouvées une fois (mesure dans un canvas)
  function choisirPolice(o, id, famille) {
    noter();
    if (id === 'baton') delete o.police; else o.police = id; // la police d'origine : le texte d'avant, à l'octet près
    if (famille) o.famille = famille;
    if (id === 'ordinateur' && !modeDe(o.mode)) o.mode = 'auto';
    assurerFormes();
    afficherObjet();
    afficherObjets();
    ed.dessiner();
    calculer();
  }
  $('#styloPolice').addEventListener('click', () => {
    const o = objet(choisi);
    if (!o) return;
    policesOrdi ??= StyloPolices.policesOrdinateur();
    const article = (contenu, action, etiquette, choisie) => {
      const b = el('button', { type: 'button', onclick: action }, ...contenu);
      b.setAttribute('role', 'menuitem');
      if (etiquette) { b.setAttribute('aria-label', etiquette); b.title = etiquette; }
      if (choisie) b.setAttribute('aria-current', 'true');
      return b;
    };
    $('#styloMenuPolice').replaceChildren(...StyloPolices.LISTE.map((p) => {
      const image = el('span', { className: 'police-image' });
      image.innerHTML = StyloPolices.apercu(p.id, L(...p.nom), { hauteur: 6 }); // un SVG fait par stylo-polices.js, de nombres
      image.querySelector('svg')?.classList.add('police');
      return article([image], () => choisirPolice(o, p.id), `${L(...p.nom)} : ${L(...p.style)}`, (o.police || 'baton') === p.id);
    }), el('hr'), el('div', { className: 'titre', textContent: L('Polices de l’ordinateur (tracées comme une image)', 'Computer fonts (drawn like a picture)') }),
    ...policesOrdi.map((f) => { const t = el('span', { textContent: f }); t.style.fontFamily = `"${f}"`; return article([t], () => choisirPolice(o, 'ordinateur', f), null, o.police === 'ordinateur' && o.famille === f); }));
  });

  /* ---------- Formes et icônes (chantier D) : une palette (catégories, recherche, grille) ; l'objet va au centre, choisi ---------- */
  function ouvrirPalette(genre) {
    const d = $('#styloPalette'), champ = $('#styloPaletteChercher'), cats = genre === 'forme' ? StyloFormes.CATEGORIES : StyloIcones.CATEGORIES;
    let categorie = cats[0].id;
    $('#styloPaletteTitre').textContent = genre === 'forme' ? L('Ajouter une forme', 'Add a shape') : L('Ajouter une icône', 'Add an icon');
    champ.value = '';
    const montrer = () => {
      const q = champ.value.trim(), liste = genre === 'forme'
        ? StyloFormes.TYPES.filter((t) => (q ? plat(`${t.nom[0]} ${t.nom[1]}`).includes(plat(q)) : t.categorie === categorie)) : StyloIcones.chercher(q, q ? undefined : categorie);
      for (const b of $('#styloPaletteCategories').children) b.setAttribute('aria-pressed', String(!q && b.dataset.categorie === categorie));
      $('#styloPaletteGrille').replaceChildren(...(liste.length ? liste.slice(0, 240).map((t) => {
        const image = el('span', { className: 'palette-image' });
        image.innerHTML = genre === 'forme' ? StyloFormes.apercu(t.id) : StyloIcones.svg(t.id) || ''; // des SVG faits par les modules, de nombres
        return el('button', { type: 'button', className: 'palette-item', onclick: () => { d.close(); genre === 'forme' ? ajouterForme(t) : ajouterIcone(t); } }, image, el('span', { textContent: L(...t.nom) }));
      }) : [el('p', { className: 'muet', textContent: L('Rien trouvé.', 'Nothing found.') })]));
    };
    $('#styloPaletteCategories').replaceChildren(...cats.map((c) => {
      const b = bouton(L(...c.nom), () => { categorie = c.id; champ.value = ''; montrer(); });
      b.dataset.categorie = c.id;
      return b;
    }));
    champ.oninput = montrer;
    montrer();
    d.showModal();
    champ.focus();
  }
  $('#styloPaletteFermer').onclick = () => $('#styloPalette').close();
  function ajouterForme(t) {
    const valeurs = StyloFormes.defauts(t.id), f = StyloFormes.forme(t.id, valeurs);
    poser({ id: nouvelId(), type: 'forme', nom: L(...t.nom), forme: t.id, valeurs, remplir: {}, echelle: 1, angle: 0, cache: false, stylo: stylos[0].id }, f.l, f.h);
  }
  function ajouterIcone(t) {
    poser({ id: nouvelId(), type: 'icone', nom: L(...t.nom), icone: t.id, remplir: {}, echelle: 1, angle: 0, cache: false, stylo: stylos[0].id }, StyloIcones.TAILLE, StyloIcones.TAILLE);
  }
  $('#styloAjoutForme').onclick = () => ouvrirPalette('forme');
  $('#styloAjoutIcone').onclick = () => ouvrirPalette('icone');
  // Les façons de tracer une image : tous les modes (StyloModes.MODES), puis Plusieurs couleurs et CMJN ; une petite
  // image de chacun, faite une fois sur une image d'exemple (le même dessin pour toutes : léger)
  const PLUS_MODES = [['couleurs', ['Plusieurs couleurs', 'Several colours'], ['Une couleur, un stylo : les couleurs de l’image sont trouvées, chacune tracée à part.', 'One colour, one pen: the colours of the image are found, each drawn on its own.']],
    ['cmjn', ['Photo en couleurs (CMJN)', 'Colour photo (CMYK)'], ['Cyan, magenta, jaune et noir, en hachures croisées : quatre stylos.', 'Cyan, magenta, yellow and black, cross-hatched: four pens.']]];
  const imagesModes = new Map();
  let exemple = null;
  function imageMode(id) {
    if (!imagesModes.has(id)) {
      let svg = '';
      if (!exemple) { // un disque dégradé cerné de noir, sur du blanc : il parle aux modes de trait comme aux modes de tons
        const c = toile(64, 64), x = c.getContext('2d'), d = x.createRadialGradient(26, 24, 2, 32, 32, 26);
        x.fillStyle = '#fff'; x.fillRect(0, 0, 64, 64);
        d.addColorStop(0, '#e8e8e8'); d.addColorStop(1, '#202020');
        x.fillStyle = d; x.beginPath(); x.arc(32, 32, 25, 0, 2 * Math.PI); x.fill();
        x.strokeStyle = '#000'; x.lineWidth = 3; x.stroke();
        exemple = gris(c);
      }
      try {
        const f = G.formePhoto(exemple, { mode: id, seuil: 128, points: 600, niveaux: 4, ecart: 2, ecartTons: 2, ecartVagues: 2.4, onde: 2.4 }, 0.5);
        const k = 44 / Math.max(f.l, f.h, 1), d = f.traits.map((t) => 'M' + t.points.map(([x, y]) => `${(24 + x * k).toFixed(1)} ${(24 - y * k).toFixed(1)}`).join('L') + (t.pose ? 'h0.3' : '')).join('');
        svg = `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="0.7" stroke-linecap="round"/></svg>`;
      } catch { /* un mode qui refuse l'exemple : sans image */ }
      imagesModes.set(id, svg);
    }
    return imagesModes.get(id);
  }
  function grilleModes(o) {
    return [...StyloModes.MODES.map((m) => [m.id, m.nom, m.aide]), ...(o.type === '3d' ? [] : PLUS_MODES)].map(([id, nom, aide]) => {
      const image = el('span', { className: 'mode-image' });
      if (id === 'couleurs' || id === 'cmjn') image.append(icone('couleurs')); else image.innerHTML = imageMode(id); // un SVG fait ici, de nombres
      const b = el('button', { type: 'button', className: 'mode', title: L(...aide), onclick: () => choisirMode(o, id) }, image, el('span', { textContent: L(...nom) }));
      b.dataset.mode = id;
      b.setAttribute('aria-pressed', String(o.mode === id));
      return b;
    });
  }
  function choisirMode(o, id) {
    if (o.mode === id) return;
    noter();
    o.mode = id;
    if (id === 'couleurs') { o.nbCouleurs ??= defautsObjets.nbCouleurs ?? 'auto'; o.papier ??= defautsObjets.papier ?? true; }
    assurerFormes();
    afficherObjet();
    afficherObjets();
    ed.dessiner();
    calculer();
  }
  // Plusieurs couleurs, CMJN : les couleurs trouvées (pastille, part de l'image) ; pour chacune son stylo (le plus proche
  // d'office), sa façon de tracer, l'ignorer, la fondre dans une autre ; les fusions faites, qu'on peut défaire
  function couchesImage(o) {
    const couches = (formes.get(o.id)?.couches || []).filter((c) => c.couleur), n = (c) => couches.indexOf(c) + 1;
    if (!couches.length) return [el('p', { className: 'muet petit', textContent: L('Les couleurs de l’image arrivent…', 'The colours of the image are coming…') })];
    const changer = (f) => { noter(); f(); assurerFormes(); afficherObjet(); afficherObjets(); ed.dessiner(); calculer(); };
    const choix = (etiquette, options, valeur, ecrire) => {
      const s = el('select', {}, ...options.map(([v, t]) => new Option(t, v)));
      s.value = valeur;
      s.onchange = () => changer(() => ecrire(s.value));
      return el('label', { className: 'champ' }, el('span', { textContent: etiquette }), s);
    };
    const lignes = couches.map((c) => {
      const cle = c.couleur, propre = o.couches?.[cle] || {}, nom = L(`Couleur ${n(c)}`, `Colour ${n(c)}`);
      const ignorer = el('input', { type: 'checkbox', checked: !!propre.ignorer });
      ignorer.onchange = () => changer(() => { o.couches = { ...o.couches, [cle]: { ...propre, ignorer: ignorer.checked } }; });
      // aucun stylo de cette couleur (écart CIEDE2000 de plus de 10) : en ajouter un, déjà choisi pour elle
      const proche = stylos.some((x) => StyloCouleurs.deltaE(x.couleur, cle) <= 10);
      const ajouter = !proche && stylos.length < G.STYLOS_MAX ? [boutonTexte('ajouter', L('Un stylo de cette couleur', 'A pen of this colour'), () => changer(() => {
        const s = nouveauStylo(cle, stylos[0].profil);
        stylos.push(s);
        o.attribution = { ...o.attribution, [cle]: s.id };
        afficherReglages();
      }), L(`Ajouter un stylo pour la ${nom.toLowerCase()}`, `Add a pen for ${nom.toLowerCase()}`))] : [];
      return el('li', {}, el('div', { className: 'couche-tete' }, pastille(cle), el('b', { textContent: nom }), el('span', { className: 'muet petit', textContent: `${Math.round(c.part * 100)} %` })),
        el('div', {},
          choix(L('Stylo', 'Pen'), stylos.map((x, i) => [String(x.id), `${i + 1}. ${x.nom}`]), String(o.attribution?.[cle] ?? o.stylo), (v) => { o.attribution = { ...o.attribution, [cle]: Number(v) }; }),
          ...ajouter,
          choix(L('Tracer par', 'Draw by'), [['', L('Choisi tout seul', 'Chosen automatically')], ...StyloModes.MODES.map((m) => [m.id, L(...m.nom)])], propre.mode && propre.mode !== 'auto' ? propre.mode : '',
            (v) => { o.couches = { ...o.couches, [cle]: { ...propre, mode: v || 'auto' } }; }),
          choix(L('Fondre dans', 'Merge into'), [['', L('Aucune', 'None')], ...couches.filter((x) => x !== c).map((x) => [x.couleur, L(`Couleur ${n(x)}`, `Colour ${n(x)}`)])], '',
            (v) => { if (v) o.fusion = { ...o.fusion, [cle]: v }; })),
        el('label', { className: 'case' }, ignorer, el('span', { textContent: L(`Ne pas tracer la ${nom.toLowerCase()}`, `Do not draw ${nom.toLowerCase()}`) })));
    });
    const fusions = Object.entries(o.fusion || {}).map(([de, vers]) => el('li', {}, el('div', { className: 'couche-tete' }, pastille(de),
      el('span', { textContent: L('Fondue dans une autre couleur', 'Merged into another colour') }), pastille(vers),
      bouton(L('Séparer', 'Separate'), () => changer(() => { const f = { ...o.fusion }; delete f[de]; o.fusion = f; })))));
    // plusieurs couleurs sans stylo proche (un plateau qui n'a que le noir) : tous leurs stylos d'un coup
    const manquantes = couches.filter((c) => !stylos.some((x) => StyloCouleurs.deltaE(x.couleur, c.couleur) <= 10));
    const tous = manquantes.length >= 2 && stylos.length < G.STYLOS_MAX ? [el('div', { className: 'ligne' }, boutonTexte('ajouter', L('Créer les stylos de ces couleurs', 'Create the pens of these colours'), () => changer(() => {
      for (const c of manquantes) {
        if (stylos.length >= G.STYLOS_MAX) break;
        const s = nouveauStylo(c.couleur, stylos[0].profil);
        stylos.push(s);
        o.attribution = { ...o.attribution, [c.couleur]: s.id };
      }
      afficherReglages();
    })))] : [];
    return [el('p', { className: 'champ-titre', textContent: L('Couleurs trouvées', 'Colours found') }), ...tous, el('ul', { className: 'couches-image', id: 'styloCouches' }, ...lignes, ...fusions)];
  }
  // un champ du panneau change l'objet choisi (une frappe continue = une seule étape à annuler)
  function lier(id, appliquer, evenement = 'input') {
    champ(id).addEventListener(evenement, () => {
      const o = objet(choisi);
      if (!o) return;
      noter('champ-' + id);
      appliquer(o, champ(id).value);
      assurerFormes();
      ed.dessiner();
      afficherObjets();
      afficherObjet(false);
      calculer();
    });
  }
  const nombre = (v, defaut, min, max) => { const n = Number(v); return v === '' || !Number.isFinite(n) ? defaut : Math.min(max, Math.max(min, n)); };
  lier('styloX', (o, v) => { o.x = nombre(v, o.x, -500, 500); });
  lier('styloY', (o, v) => { o.y = nombre(v, o.y, -500, 500); });
  lier('styloAngle', (o, v) => { o.angle = ((nombre(v, o.angle, -3600, 3600) % 360) + 360) % 360; });
  // largeur ou hauteur : les proportions sont gardées
  const taille = (cote) => (o, v) => { const f = formes.get(o.id), n = nombre(v, 0, 0, 1000); if (f && f[cote] > 0 && n > 0) o.echelle = n / f[cote]; };
  lier('styloL', taille('l'));
  lier('styloH', taille('h'));
  lier('styloTexte', (o, v) => { o.texte = v; });
  lier('styloHauteur', (o, v) => { o.hauteur = nombre(v, o.hauteur, 2, 60); });
  lier('styloInterligne', (o, v) => { o.interligne = nombre(v, o.interligne, 1, 3); });
  lier('styloAlignement', (o, v) => { o.alignement = v; }, 'change');
  lier('styloObjetStylo', (o, v) => { o.stylo = Number(v); }, 'change');
  const tourner = (d) => { const o = objet(choisi); if (!o) return; noter(); o.angle = (((o.angle || 0) + d) % 360 + 360) % 360; afficherObjet(); ed.dessiner(); calculer(); };
  $('#styloTourneG').onclick = () => tourner(-90);
  $('#styloTourneD').onclick = () => tourner(90);
  $('#styloDupliquer').onclick = () => choisi && dupliquer(choisi);
  $('#styloRetirerObjet').onclick = () => (selection.size > 1 ? retirerChoisis() : choisi && retirer(choisi));
  $('#styloFini').onclick = () => choisir(null);
  for (const b of document.querySelectorAll('#styloMenuObjetListe [data-action]')) b.addEventListener('click', () => { const o = objet(choisi); if (o) actionObjet(o, b.dataset.action); });
  // Centrer : au centre de la zone que le stylo atteint
  $('#styloCentrer').onclick = () => {
    const o = objet(choisi);
    if (!o) return;
    const z = G.cadre(orientation, margesFeuille).zone;
    noter();
    [o.x, o.y] = [(z.x0 + z.x1) / 2, (z.y0 + z.y1) / 2];
    afficherObjet();
    ed.dessiner();
    calculer();
  };

  /* ---------- Panneau de droite sans objet choisi : la feuille et les stylos ---------- */
  function choixStylo(select, id) {
    select.replaceChildren(...stylos.map((s, i) => new Option(`${i + 1}. ${s.nom}`, s.id, false, s.id === stylo(id).id)));
    return select;
  }
  // les couleurs des SVG posés, dans l'ordre
  const couleursSvg = () => [...new Set(objets.filter((o) => o.type === 'svg').flatMap((o) => (formes.get(o.id) || {}).couleurs || []))];
  function afficherCouleurs() {
    $('#styloCouleurs').replaceChildren(...couleursSvg().map((c) => {
      const choix = choixStylo(el('select', { onchange: () => { noter(); attribution.set(c, Number(choix.value)); ed.dessiner(); calculer(); } }), attribution.get(c));
      choix.setAttribute('aria-label', L(`Stylo pour la couleur ${c}`, `Pen for colour ${c}`));
      return el('div', {}, pastille(c), el('span', { textContent: '→', title: L('Couleur du dessin, tracée par', 'Drawing colour, drawn by') }), choix);
    }));
    $('#styloCouleurs').prepend(...(couleursSvg().length ? [el('p', { className: 'muet petit', textContent: L('Couleurs des dessins SVG, et le stylo de chacune :', 'Colours of the SVG drawings, and the pen of each:') })] : []));
  }
  /* ---------- Réglages (plan §10, schéma du §4) : un champ, sa flèche « valeur du profil », ses bornes, son étoile ---------- */
  const temoins = { trace: [], stylos: [], favoris: [], pages: [], objet: [], outil: [] }; // ce qui suit une valeur changée : flèches, « modifié », champs
  const temoigner = () => { for (const l of Object.values(temoins)) for (const f of l) f(); };
  const nombreLu = (v) => Number(v).toLocaleString(locale, { maximumFractionDigits: 2 });
  // où dire ce qui arrive aux profils et aux stylos : dans les pages si elles sont ouvertes (elles cachent le panneau)
  const msgR = () => (pagesVues() ? $('#msgPages') : $('#msgReglages'));
  let numero = 0;
  // d : un réglage (REGLAGES) ; lire() : la valeur ; ecrire(v) : la changer (après noter) ; profil() : celle du profil ;
  // apres() : ce qu'il faut refaire ; aide : montrer la phrase d'aide ; message : où dire un refus (sous le champ, sinon) ;
  // etoile : le bouton des favoris
  // annulable : faux pour une préférence (les réglages d'un outil) : ni annulation, ni « modifié »
  function champReglage(d, { lire, ecrire, profil, apres, aide = true, nomProfil = L('du profil', 'of the profile'), message: dehors, etoile = false, annulable = true }) {
    const { id: cle, type, unite, pas, choix, inverse } = d, nom = L(...d.nom), u = UNITES[unite] || unite, borne = d.borne || cle;
    const titre = unite ? `${nom} (${u})` : nom, id = 'reglage-' + ++numero;
    const message = dehors || el('p', { className: 'message', role: 'status' });
    let saisie, montrer;
    const changer = (v) => { if (annulable) noter('reglage-' + cle); ecrire(v); dire(message, ''); apres(); temoigner(); };
    if (type === 'case') {
      saisie = el('input', { type: 'checkbox', id });
      montrer = (v) => { saisie.checked = v; };
      saisie.onchange = () => changer(saisie.checked);
    } else if (type === 'choix') { // un choix peut être un nombre (nombre de couleurs) : rendu tel qu'il est dans le schéma
      saisie = el('select', { id }, ...choix.map((c) => new Option(L(...c.nom), String(c.id))));
      montrer = (v) => { saisie.value = String(v); };
      saisie.onchange = () => changer(choix.find((c) => String(c.id) === saisie.value).id);
    } else if (type === 'curseur') {
      const [a, b] = [d.min ?? 0, d.max ?? 100], sens = (v) => (inverse ? a + b - v : v); // inverse : le sens du curseur retourné
      saisie = el('input', { type: 'range', id, min: a, max: b, step: pas });
      montrer = (v) => { saisie.value = sens(v); };
      saisie.oninput = () => changer(sens(Number(saisie.value)));
    } else if (type === 'texte' || type === 'couleur') {
      saisie = el('input', { type: type === 'texte' ? 'text' : 'color', id, autocomplete: 'off' });
      montrer = (v) => { saisie.value = type === 'couleur' ? '#' + (v || '000000') : v ?? ''; };
      saisie.oninput = () => changer(type === 'couleur' ? saisie.value.slice(1).toUpperCase() : saisie.value);
    } else {
      const [min, max] = d.min != null ? [d.min, d.max] : G.BORNES[borne], plafond = G.PLAFONDS[borne];
      saisie = el('input', { type: 'number', id, min, max, step: pas });
      montrer = (v) => { saisie.value = v; };
      const dedans = (n) => saisie.value !== '' && Number.isFinite(n) && n >= min && n <= max;
      saisie.oninput = () => { const n = Number(saisie.value); if (dedans(n)) changer(n); };
      // au-delà des bornes : ramené à la borne, et dit pourquoi (« limite de l'imprimante » pour un plafond du contrat)
      saisie.onchange = () => {
        const n = Number(saisie.value);
        if (dedans(n)) return montrer(lire());
        const haut = n > max, b = haut ? max : min, imprimante = plafond === 'les deux' || plafond === (haut ? 'max' : 'min');
        const texte = `${nom}${deux}${nombreLu(b)} ${u} ${haut ? L('au plus', 'at most') : L('au moins', 'at least')}` + (imprimante ? L(', limite de l’imprimante.', ', the printer’s limit.') : '.');
        if (saisie.value === '' || !Number.isFinite(n)) montrer(lire());
        else { changer(b); montrer(b); dire(message, texte, 'ko'); }
      };
    }
    const etiquette = type === 'case' ? el('label', { className: 'case', htmlFor: id }, saisie, el('span', { textContent: titre }))
      : el('label', { htmlFor: id }, el('span', { textContent: titre }), saisie,
        ...(type === 'curseur' && d.bornes ? [el('span', { className: 'bornes' }, ...d.bornes.map((x) => el('span', { textContent: L(...x) })))] : []));
    const fleche = el('button', { type: 'button', className: 'icone retour', hidden: true, onclick: () => { changer(profil()); montrer(lire()); saisie.focus(); } }, icone('retour'));
    const boite = el('div', { className: 'champ' }, etiquette, fleche, ...(etoile ? [boutonEtoile(d)] : []));
    if (aide && d.aide) {
      const a = el('p', { className: 'aide muet', id: id + '-aide', textContent: L(...d.aide) });
      saisie.setAttribute('aria-describedby', a.id);
      boite.append(a);
    }
    if (!dehors) boite.append(message);
    montrer(lire());
    const lu = (v) => (type === 'case' ? (v ? L('oui', 'yes') : L('non', 'no')) : type === 'choix' ? L(...choix.find((c) => c.id === v).nom)
      : type === 'curseur' ? (unite ? `${nombreLu(v)} ${u}` : `${nombreLu(v)} / ${d.max ?? 100}`) : type === 'texte' || type === 'couleur' ? String(v) : `${nombreLu(v)} ${u}`);
    return [boite, () => {
      const v = profil(), autre = differe(lire(), v);
      fleche.hidden = !autre;
      const t = L(`Remettre la valeur ${nomProfil} : ${lu(v)}`, `Back to the value ${nomProfil}: ${lu(v)}`);
      fleche.title = t;
      fleche.setAttribute('aria-label', `${titre}${deux}${t}`);
      if (document.activeElement !== saisie) montrer(lire());
    }];
  }
  function champs(liste, genre, options) {
    return liste.map((d) => { const [boite, temoin] = champReglage(d, options(d)); temoins[genre].push(temoin); return boite; });
  }
  // la valeur d'un réglage : sur le tracé du plateau, sur le stylo s, ou sur les marges du projet
  function cible(d, s) {
    if (d.genre === 'stylo') return { lire: () => s[d.id] ?? valeursStylo(s)[d.id], ecrire: (v) => { s[d.id] = v; }, profil: () => valeursStylo(s)[d.id], apres: () => { ed.dessiner(); calculer(); } };
    if (d.genre === 'feuille') {
      return { lire: () => margesFeuille[d.id], ecrire: (v) => { margesFeuille[d.id] = v; }, profil: () => G.MARGES[d.id], nomProfil: L('d’origine', 'by default'),
        apres: () => { ed.ajuster(); calculer(); } };
    }
    if (d.genre !== 'trace') { // couleurs, texte, 3d : la valeur d'origine d'un objet ajouté ensuite
      return { lire: () => defautsObjets[d.genre]?.[d.id] ?? d.defaut, ecrire: (v) => { defautsObjets = { ...defautsObjets, [d.genre]: { ...defautsObjets[d.genre], [d.id]: v } }; },
        profil: () => d.defaut, nomProfil: L('d’origine', 'by default'), apres: () => sauver() };
    }
    return { lire: () => trace[d.id], ecrire: (v) => { trace[d.id] = v; }, profil: () => valeursTrace()[d.id], apres: () => { assurerFormes(); calculer(); } };
  }
  // la valeur d'origine d'un réglage d'un module pour un nouvel objet (pages Couleurs, Texte, Modèles 3D)
  const defautDe = (page, id) => defautsObjets[page]?.[id] ?? REGLAGES.find((d) => d.genre === page && d.id === id)?.defaut;
  // « montré seulement si » (schéma : si) : la distance de raccord, seulement quand on raccorde
  const siOk = (d, s) => !d.si || [].concat(d.si.vaut).includes(cible(reglage(d.genre, d.si.reglage), s).lire());
  // un bouton avec son icône et son libellé
  function boutonTexte(nomIcone, texte, action, etiquette) {
    const b = bouton(texte, action, etiquette);
    b.dataset.icone = nomIcone;
    b.prepend(icone(nomIcone));
    return b;
  }
  // Un nom de profil demandé sous un élément : Entrée l'enregistre, Échap renonce
  function demanderNom(apres, valeur, ok) {
    document.querySelector('.nom-profil')?.remove();
    const champ = el('input', { type: 'text', value: valeur, maxLength: 40, autocomplete: 'off' });
    champ.setAttribute('aria-label', L('Nom du profil', 'Profile name'));
    const fini = () => { boite.remove(); apres.querySelector('button')?.focus(); };
    const valider = () => { const n = champ.value.trim(); if (!n) return champ.focus(); boite.remove(); ok(n); };
    champ.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); valider(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fini(); } };
    const boite = el('div', { className: 'ligne nom-profil' }, champ, bouton(L('Enregistrer', 'Save'), valider), bouton(L('Annuler', 'Cancel'), fini));
    apres.after(boite);
    champ.focus();
    champ.select();
  }
  const nomLibre = (liste) => { let k = liste.length + 1; while (liste.some((p) => p.nom === `${L('Mon profil', 'My profile')} ${k}`)) k++; return `${L('Mon profil', 'My profile')} ${k}`; };
  // « modifié », puis Enregistrer sous…, Renommer…, Supprimer (ces deux-là pour un profil à soi) ; s : le stylo, ou rien
  // pour le tracé ; pages : en haut d'une famille des pages (toujours montré), sinon dans le panneau (seulement si modifié)
  function actionsProfil(s, i, pages = false) {
    const genre = s ? 'stylo' : 'trace', liste = profils[genre], p = s ? profilStylo(s) : profilTraceAMoi();
    const quoi = s ? L(` du stylo ${i + 1}`, ` of pen ${i + 1}`) : L(' du tracé', ' of the drawing settings');
    const etat = el('span', { className: 'modifie', textContent: L('modifié', 'modified') });
    const sous = boutonTexte('enregistrer', L('Enregistrer sous…', 'Save as…'), () => demanderNom(ligne, nomLibre(liste), (nom) => {
      noter();
      const id = genre[0] + Date.now().toString(36) + (++suivant);
      if (s) { profils.stylo.push({ id, nom, type: s.profil, valeurs: { ...valeursPropres(s), vitesse: s.vitesse / G.ALLURES[trace.allure].tracé } }); s.perso = id; }
      else { const { perso, ...v } = trace; profils.trace.push({ id, nom, valeurs: G.reglagesTrace(v) }); trace.perso = id; }
      garderProfils();
      toutAfficher();
      dire(msgR(), L(`Profil ${cite(nom)} enregistré.`, `Profile ${cite(nom)} saved.`), 'ok');
    }), L(`Enregistrer le profil${quoi} sous…`, `Save the profile${quoi} as…`));
    const renommer = boutonTexte('renommer', L('Renommer…', 'Rename…'), () => demanderNom(ligne, p.nom, (nom) => { noter('', false); p.nom = nom; garderProfils(); toutAfficher(); }),
      L(`Renommer le profil${quoi}`, `Rename the profile${quoi}`));
    const suppr = boutonTexte('supprimer', L('Supprimer', 'Delete'), () => supprimerProfil(genre, p), L(`Supprimer le profil${quoi}`, `Delete the profile${quoi}`));
    [renommer.hidden, suppr.hidden] = [!p, !p];
    const ligne = el('div', { className: 'ligne actions' }, etat, sous, renommer, suppr);
    temoins[pages ? 'pages' : s ? 'stylos' : 'trace'].push(() => {
      etat.hidden = !(s ? modifie(s, valeursStylo(s)) : modifie(trace, valeursTrace()));
      ligne.hidden = etat.hidden && !pages; // dans le panneau, une ligne vide ne prend pas de place
    });
    return ligne;
  }
  // Un profil à soi supprimé : ses valeurs restent là où il servait ; « Annuler » le remet, et les stylos qui le portaient
  function supprimerProfil(genre, p) {
    noter();
    profils[genre] = profils[genre].filter((x) => x !== p);
    for (const q of plateaux) for (const t of q.id === plateauId ? stylos : q.stylos) if (t.perso === p.id) delete t.perso;
    if (trace.perso === p.id) delete trace.perso;
    garderProfils();
    toutAfficher();
    direAvecAnnuler(msgR(), L(`Profil ${cite(p.nom)} supprimé. Ses valeurs restent là où il servait.`, `Profile ${cite(p.nom)} deleted. Its values stay where it was used.`));
  }
  const valeursPropres = (s) => Object.fromEntries(ID_STYLO.map((k) => [k, s[k]]));
  // la liste des profils : ceux d'origine (verrouillés), puis « Mes profils »
  function choixProfil(origine, miens, valeur) {
    const c = el('select', {}, el('optgroup', { label: L('D’origine (verrouillés)', 'Built-in (locked)') }, ...origine.map(([v, fr, en]) => new Option(L(fr, en), v))),
      ...(miens.length ? [el('optgroup', { label: L('Mes profils', 'My profiles') }, ...miens.map((p) => new Option(p.nom, p.id)))] : []));
    c.value = valeur;
    return c;
  }
  // un profil d'origine ne se change pas : son cadenas, et comment en faire le sien
  const verrou = () => el('span', { className: 'verrou muet', title: L('Profil d’origine : verrouillé. « Enregistrer sous… » en fait le vôtre.', 'Built-in profile: locked. “Save as…” makes it yours.') },
    icone('cadenas'), L('d’origine', 'built-in'));

  /* ---------- Tracé : profil, allure (le reste dans les pages Tracé) ---------- */
  // l'allure remet les vitesses : celle de chaque stylo (son type), stylo levé, pose et levée ; un profil d'origine la suit
  function choisirAllure(a) {
    noter();
    Object.assign(trace, { allure: a, trajet: G.ALLURES[a].trajet, z: G.ALLURES[a].z });
    for (const s of stylos) s.vitesse = valeursStylo(s).vitesse;
    afficherReglages();
    calculer();
  }
  function choixTrace(id) {
    const p = profilTraceAMoi(), c = choixProfil(ALLURES, profils.trace, p ? p.id : trace.allure);
    c.id = id;
    c.onchange = () => {
      noter();
      const x = profils.trace.find((q) => q.id === c.value);
      trace = x ? { ...x.valeurs, perso: x.id } : G.profilTrace(c.value);
      for (const s of stylos) s.vitesse = valeursStylo(s).vitesse;
      assurerFormes();
      afficherReglages();
      calculer();
      $('#' + id)?.focus();
    };
    return c;
  }
  function allures(id) {
    const d = el('div', { className: 'choix3' }, ...ALLURES.map(([a, fr, en]) => {
      const b = bouton(L(fr, en), () => choisirAllure(a));
      b.setAttribute('aria-pressed', String(trace.allure === a));
      b.dataset.allure = a;
      return b;
    }));
    if (id) d.id = id;
    d.setAttribute('aria-label', L('Allure', 'Pace'));
    return d;
  }
  function afficherTrace() {
    temoins.trace = [];
    const choix = choixTrace('styloProfilTrace');
    $('#styloTrace').replaceChildren(el('label', { className: 'champ', htmlFor: choix.id }, el('span', { textContent: L('Profil de tracé', 'Drawing profile') }), choix),
      actionsProfil(null), el('p', { className: 'champ-titre', textContent: L('Allure', 'Pace') }), allures('styloAllure'));
  }

  /* ---------- Stylos : chacun avec son type (profil), sa couleur, son nom (ses réglages : pages Stylos et favoris) ---------- */
  // le type d'un stylo : un profil d'origine ou à soi ; choisi : toutes ses valeurs, la vitesse à l'allure du tracé
  function choixType(s, i, id) {
    const p = profilStylo(s), c = choixProfil(PROFILS, profils.stylo, p ? p.id : s.profil);
    if (id) c.id = id;
    c.setAttribute('aria-label', L(`Type du stylo ${i + 1}`, `Type of pen ${i + 1}`));
    c.onchange = () => {
      noter();
      const x = profils.stylo.find((q) => q.id === c.value);
      if (x) Object.assign(s, { perso: x.id, profil: x.type }); else { delete s.perso; s.profil = c.value; }
      Object.assign(s, valeursStylo(s));
      afficherReglages();
      calculer();
      if (id) $('#' + id)?.focus();
    };
    return c;
  }
  function afficherStylos() {
    temoins.stylos = [];
    $('#styloListe').replaceChildren(...stylos.map((s, i) => {
      const changer = (f) => () => { noter('stylo-' + s.id); f(); ed.dessiner(); calculer(); };
      const couleur = el('input', { type: 'color', value: '#' + s.couleur });
      couleur.oninput = changer(() => { s.couleur = couleur.value.slice(1).toUpperCase(); });
      couleur.setAttribute('aria-label', L(`Couleur du stylo ${i + 1}`, `Colour of pen ${i + 1}`));
      const nom = el('input', { type: 'text', value: s.nom, maxLength: 24, autocomplete: 'off' });
      nom.oninput = changer(() => { s.nom = nom.value; afficherCouleurs(); afficherObjet(false); });
      nom.setAttribute('aria-label', L(`Nom du stylo ${i + 1}`, `Name of pen ${i + 1}`));
      const p = profilStylo(s), profil = choixType(s, i);
      const deplacer = (d) => () => { noter(); [stylos[i], stylos[i + d]] = [stylos[i + d], stylos[i]]; afficherReglages(); calculer(); };
      const haut = bouton('↑', deplacer(-1), L(`Monter le stylo ${i + 1}`, `Move pen ${i + 1} up`)), bas = bouton('↓', deplacer(1), L(`Descendre le stylo ${i + 1}`, `Move pen ${i + 1} down`));
      haut.classList.add('fleche');
      bas.classList.add('fleche');
      // « Retirer » (plan atelier A1, demande 8) : icône et libellé, et « Annuler » dans le message
      const oter = el('button', { type: 'button', className: 'bouton retirer', onclick: () => retirerStylo(i) }, icone('retirer'), L('Retirer', 'Remove'));
      oter.setAttribute('aria-label', L(`Retirer le stylo ${i + 1} : ${s.nom}`, `Remove pen ${i + 1}: ${s.nom}`));
      [haut.disabled, bas.disabled, oter.disabled] = [i === 0, i === stylos.length - 1, stylos.length === 1];
      if (stylos.length === 1) oter.title = L('Il faut au moins un stylo.', 'At least one pen is needed.');
      // le type choisi est un profil à soi : sa poubelle, à côté (comme PrusaSlicer)
      const jeter = p ? el('button', { type: 'button', className: 'icone danger', onclick: () => supprimerProfil('stylo', p) }, icone('supprimer')) : null;
      if (jeter) { jeter.setAttribute('aria-label', L(`Supprimer ce profil : ${p.nom}`, `Delete this profile: ${p.nom}`)); jeter.title = jeter.getAttribute('aria-label'); }
      return el('div', { className: 'stylo' }, el('div', { className: 'tete-stylo' }, couleur, nom, oter),
        el('div', { className: 'type-stylo' }, profil, ...(jeter ? [jeter] : []), haut, bas), actionsProfil(s, i));
    }));
    $('#styloAjouter').disabled = stylos.length >= G.STYLOS_MAX;
    afficherCouleurs();
    afficherFavoris();
  }
  // Retirer un stylo du plateau : ses objets passent au premier stylo ; « Annuler » le remet
  function retirerStylo(i) {
    if (stylos.length < 2) return;
    noter();
    const [s] = stylos.splice(i, 1);
    afficherReglages();
    afficherObjets();
    ed.dessiner();
    calculer();
    direAvecAnnuler(msgR(), L(`Stylo ${cite(s.nom)} retiré.`, `Pen ${cite(s.nom)} removed.`));
  }
  // Du plus clair au plus foncé : le clair d'abord, que le foncé recouvre (comme on peint)
  const clarte = (s) => { const [r, v, b] = rvb(s.couleur); return 0.299 * r + 0.587 * v + 0.114 * b; };
  $('#styloTrier').onclick = () => {
    noter();
    stylos.sort((a, b) => clarte(b) - clarte(a));
    afficherReglages();
    calculer();
  };
  /* ---------- Ajouter un stylo (3.1) : « Quel stylo ? », sa base en trois grands choix, puis « Régler ce stylo maintenant ? » ---------- */
  // le nom et la couleur sont déjà remplis (la première couleur libre) ; le nom suit la couleur tant qu'on ne l'a pas changé
  const BASES = [['feutre_fin', 'feutre', ['Feutre', 'Felt-tip'], ['Feutre fin, pointe de 0,5 mm', 'Fine felt-tip, 0.5 mm tip']],
    ['bille', 'stylo', ['Stylo bille (Bic)', 'Ballpoint (Bic)'], ['Bic et stylos à bille', 'Bic and ballpoint pens']]];
  const AUTRES = ['feutre_large', 'marqueur', 'crayon', 'pointe_fine'];
  const fenetreNouveau = $('#styloNouveau'), champNom = $('#styloNouveauNom'), champCouleur = $('#styloNouveauCouleur'), autres = $('#styloNouveauAutres');
  let nomAuto = null;
  champNom.oninput = () => { nomAuto = null; };
  champCouleur.oninput = () => { if (nomAuto != null) champNom.value = nomAuto = nomDeCouleur(champCouleur.value.slice(1).toUpperCase()); };
  function ouvrirNouveau() {
    const libre = (COULEURS.find(([c]) => !stylos.some((s) => s.couleur === c)) || COULEURS[0])[0];
    champCouleur.value = '#' + libre.toLowerCase();
    champNom.value = nomAuto = nomDeCouleur(libre);
    const carte = (ic, nom, ligne, action) => el('button', { type: 'button', className: 'test-carte', onclick: action }, icone(ic), el('b', { textContent: L(...nom) }), el('span', { className: 'muet', textContent: L(...ligne) }));
    // « Autre » : les autres types d'origine, puis « Mes profils »
    const autre = carte('menu', ['Autre', 'Other'], ['Feutre large, marqueur, crayon…', 'Broad felt-tip, marker, pencil…'], () => {
      autres.hidden = !autres.hidden;
      autre.setAttribute('aria-expanded', String(!autres.hidden));
      if (!autres.hidden) autres.querySelector('button').focus();
    });
    autre.setAttribute('aria-expanded', 'false');
    autre.setAttribute('aria-controls', autres.id);
    $('#styloNouveauBases').replaceChildren(...BASES.map(([profil, ic, nom, ligne]) => carte(ic, nom, ligne, () => ajouterStylo(profil))), autre);
    autres.replaceChildren(...AUTRES.map((t) => { const x = PROFILS.find((q) => q[0] === t); return bouton(L(x[1], x[2]), () => ajouterStylo(t)); }),
      ...(profils.stylo.length ? [el('p', { className: 'champ-titre', textContent: L('Mes profils', 'My profiles') }), ...profils.stylo.map((x) => bouton(x.nom, () => ajouterStylo(x.type, x)))] : []));
    autres.hidden = true;
    fenetreNouveau.showModal();
    $('#styloNouveauBases button').focus();
  }
  $('#styloAjouter').onclick = ouvrirNouveau;
  $('#styloNouveauAnnuler').onclick = () => fenetreNouveau.close();
  // une base choisie : le stylo est ajouté (Annuler le retire), puis la question ; « Oui » : les feuilles de réglage (3.2)
  async function ajouterStylo(profil, perso) {
    fenetreNouveau.close();
    noter();
    const s = nouveauStylo(champCouleur.value.slice(1).toUpperCase(), profil);
    s.nom = champNom.value.trim().slice(0, 24) || s.nom;
    if (perso) Object.assign(s, { perso: perso.id }, valeursStylo({ ...s, perso: perso.id }));
    stylos.push(s);
    afficherReglages();
    calculer();
    const n = feuillesDe().length, g = nombreLu(s.pression);
    const r = await question(L('Régler ce stylo maintenant ?', 'Set up this pen now?'),
      L(`${s.nom} est ajouté. ${n} feuilles de tests à tracer, puis une question par bande : le stylo prend vos réponses. La force du calage dépend du type de stylo choisi : ${g} g.`,
        `${s.nom} is added. ${n} test sheets to draw, then one question per band: the pen takes your answers. The calibration force depends on the chosen pen type: ${g} g.`),
      [['oui', L('Oui, tracer les feuilles de réglage', 'Yes, draw the setup sheets'), true], ['non', L('Plus tard', 'Later')]], 'non');
    if (r === 'oui') return reglerStylo(s);
    dire(msgR(), L(`Stylo ${cite(s.nom)} ajouté. Pour le régler plus tard : Tous les réglages › Ma trousse › Régler ce stylo.`,
      `Pen ${cite(s.nom)} added. To set it up later: All settings › My pen case › Set up this pen.`), 'ok');
    $('#styloAjouter').focus(); // la fenêtre fermée ne garde pas le clavier (S6)
  }

  /* ---------- Feuille : le sens (panneau et page Format) ; marges et limites : pages Feuille ---------- */
  function changerSens(v) {
    if (v === orientation) return;
    noter();
    orientation = v;
    for (const r of document.querySelectorAll('input[name=styloSens]')) r.checked = r.value === v;
    ed.ajuster();
    calculer();
    afficherPages();
  }
  for (const r of document.querySelectorAll('input[name=styloSens]')) r.onchange = () => changerSens(r.value);
  function limites() {
    const [p0, p1] = G.BORNES.pression, B = G.BORNES;
    const lignes = [[L('Feuille', 'Sheet'), `A5, ${G.FEUILLE.l} × ${G.FEUILLE.h} mm`],
      [L('Stylo levé', 'Pen up'), `${B.trajet[1]} mm/s ${L('au plus', 'at most')}`], [L('Tracé', 'Drawing'), `${B.vitesse[1]} mm/s ${L('au plus', 'at most')}`],
      [L('Accélération', 'Acceleration'), `${nb(B.acceleration[1])} mm/s² ${L('au plus', 'at most')}`],
      [L('Pose et levée', 'Down and up'), `${B.z[1]} mm/s ${L('au plus', 'at most')}`], [L('Pression', 'Pressure'), L(`${p0} à ${p1} g`, `${p0} to ${p1} g`)],
      [L('Marges', 'Margins'), L(`${B.margeBords[0]} mm au moins sur les bords, ${B.margeHaut[0]} mm en haut`, `${B.margeBords[0]} mm at least on the sides, ${B.margeHaut[0]} mm at the top`)],
      [L('Stylos', 'Pens'), `${G.STYLOS_MAX} ${L('au plus', 'at most')}`]];
    return el('dl', { className: 'limites', id: 'styloLimites' }, ...lignes.flatMap(([a, b]) => [el('dt', { textContent: a }), el('dd', { textContent: b })]));
  }

  /* ---------- Favoris : les réglages étoilés dans les pages, au panneau de droite ; ordre changeable ; gardés ---------- */
  // au départ, ceux du niveau Simple de la 0.1.16 : pression et vitesse de tracé de chaque stylo
  const CLE_FAVORIS = 'pf-stylo-favoris', FAVORIS = [['stylo', 'pression'], ['stylo', 'vitesse']];
  let favoris, rangerFavoris = false;
  try { favoris = JSON.parse(memoire.lire(CLE_FAVORIS)) || FAVORIS; } catch { favoris = FAVORIS; }
  favoris = Array.isArray(favoris) ? favoris.filter((f) => Array.isArray(f) && reglage(f[0], f[1])) : FAVORIS;
  const garderFavoris = () => memoire.ecrire(CLE_FAVORIS, JSON.stringify(favoris));
  const estFavori = (d) => favoris.some(([g, k]) => g === d.genre && k === d.id);
  function basculerFavori(d) {
    favoris = estFavori(d) ? favoris.filter(([g, k]) => !(g === d.genre && k === d.id)) : [...favoris, [d.genre, d.id]];
    garderFavoris();
    afficherFavoris();
  }
  function boutonEtoile(d) {
    const b = el('button', { type: 'button', className: 'icone etoile' });
    b.setAttribute('aria-label', L(`Favori : ${L(...d.nom)}`, `Favourite: ${L(...d.nom)}`));
    const maj = () => {
      const f = estFavori(d);
      b.replaceChildren(icone(f ? 'etoile-pleine' : 'etoile'));
      b.setAttribute('aria-pressed', String(f));
      b.title = f ? L('Retirer des favoris', 'Remove from favourites') : L('Ajouter aux favoris (panneau de droite)', 'Add to favourites (right panel)');
    };
    b.onclick = () => { basculerFavori(d); maj(); };
    maj();
    return b;
  }
  // « Tracé › Chemin », pour dire où vit un réglage
  const cheminDe = (d) => { const f = familleDe(d.page); return `${L(...f[1])} › ${L(...f[3].find((x) => x[0] === d.page)[1])}`; };
  function afficherFavoris() {
    temoins.favoris = [];
    const liste = favoris.map(([g, k]) => reglage(g, k)), autres = liste.filter((d) => d.genre !== 'stylo'), duStylo = liste.filter((d) => d.genre === 'stylo');
    $('#styloFavorisRanger').hidden = liste.length < 2 && !rangerFavoris;
    $('#styloFavorisRangerTexte').textContent = rangerFavoris ? L('Terminé', 'Done') : L('Ranger', 'Arrange');
    $('#styloFavorisRanger').setAttribute('aria-pressed', String(rangerFavoris));
    if (!liste.length) {
      rangerFavoris = false;
      $('#styloFavoris').replaceChildren(el('p', { className: 'muet petit', textContent: L('Une étoile sur un réglage, dans « Tous les réglages… », le met ici.', 'A star on a setting, in “All settings…”, puts it here.') }));
      return;
    }
    if (rangerFavoris) {
      // ranger : monter, descendre, retirer ; chaque bouton dit sur quel réglage il agit
      const bouger = (i, sens) => { [favoris[i], favoris[i + sens]] = [favoris[i + sens], favoris[i]]; garderFavoris(); afficherFavoris(); };
      $('#styloFavoris').replaceChildren(el('ol', { className: 'ranger' }, ...liste.map((d, i) => {
        const nom = L(...d.nom), haut = boutonIcone('monter', L(`Monter : ${nom}`, `Move up: ${nom}`), () => bouger(i, -1)), bas = boutonIcone('descendre', L(`Descendre : ${nom}`, `Move down: ${nom}`), () => bouger(i, 1));
        [haut.disabled, bas.disabled] = [i === 0, i === liste.length - 1];
        return el('li', {}, el('span', {}, el('b', { textContent: nom }), el('span', { className: 'muet petit', textContent: cheminDe(d) })), haut, bas,
          boutonIcone('etoile-pleine', L(`Retirer des favoris : ${nom}`, `Remove from favourites: ${nom}`), () => basculerFavori(d)));
      })));
      return;
    }
    $('#styloFavoris').replaceChildren(...champs(autres, 'favoris', (d) => ({ ...cible(d), aide: false })), ...(duStylo.length ? stylos.map((s, i) => {
      const refus = el('p', { className: 'message', role: 'status' });
      const champsDuStylo = champs(duStylo, 'favoris', (d) => ({ ...cible(d, s), aide: false, message: refus }));
      for (const b of champsDuStylo) b.querySelector('input, select').setAttribute('aria-label', `${b.querySelector('label span').textContent}${deux}${L(`stylo ${i + 1}`, `pen ${i + 1}`)} (${s.nom})`);
      return el('div', { className: 'favori-stylo' }, pastille(s.couleur), el('b', { textContent: `${i + 1}. ${s.nom}` }), el('div', { className: 'reglages' }, ...champsDuStylo), refus);
    }) : []));
  }
  $('#styloFavorisRanger').onclick = () => { rangerFavoris = !rangerFavoris; afficherFavoris(); };

  /* ---------- Pages de réglages (plan atelier A3) : par-dessus la vue et le panneau de droite, comme PrusaSlicer ---------- */
  // à gauche les pages par famille ; en haut le niveau (Simple, Avancé, Expert), la recherche (Cmd/Ctrl + F), Fermer ; en
  // haut d'une famille son profil ; chaque réglage : libellé, champ, unité, étoile, flèche orange, phrase d'aide
  const SPECIALES = new Set(['vitesses', 'format', 'trousse', 'limites']); // des pages qui ont plus que des réglages
  let pageOuverte = 'vitesses', styloDesPages = 0, ouvreur = null;
  const pagesVues = () => !$('#styloPages').hidden;
  const familleDe = (page) => FAMILLES.find((f) => f[3].some((p) => p[0] === page));
  const reglagesDe = (page) => REGLAGES.filter((d) => d.page === page && RANG[d.niveau] <= RANG[niveau]);
  const pageVide = (page) => !SPECIALES.has(page) && !reglagesDe(page).length;
  function poserNiveau(n) {
    niveau = n;
    memoire.ecrire(CLE_NIVEAU, n);
    afficherPages();
  }
  for (const b of document.querySelectorAll('#styloNiveaux [data-niveau]')) b.onclick = () => poserNiveau(b.dataset.niveau);
  function ouvrirPages(page) {
    if (page) pageOuverte = page;
    if (!pagesVues()) {
      ouvreur = document.activeElement;
      StyloAtelier.fermerMenus();
      StyloAtelier.tiroir(null); // téléphone : les pages prennent la place du tiroir
      $('#styloPages').hidden = false;
    }
    afficherPages();
  }
  function fermerPages() {
    if (!pagesVues()) return;
    $('#styloPages').hidden = true;
    chercher('');
    dire($('#msgPages'), '');
    (ouvreur?.isConnected && !ouvreur.closest('#styloPages') ? ouvreur : $('#styloReglagesTous')).focus();
  }
  $('#styloReglagesTous').onclick = () => { ouvrirPages(); $('#styloPageTitre').focus(); };
  $('#styloToutRegler').onclick = () => { ouvrirPages(); $('#styloPageTitre').focus(); };
  $('#styloPagesFermer').onclick = fermerPages;
  // un groupe titré, séparé du suivant par un trait fin
  const groupe = (titre, ...contenu) => el('section', { className: 'groupe-page' }, el('h3', { textContent: titre }), ...contenu);
  function rangee(d, s) {
    const [boite, temoin] = champReglage(d, { ...cible(d, s), etoile: true });
    boite.dataset.reglage = `${d.genre}.${d.id}`;
    temoins.pages.push(() => { temoin(); boite.hidden = !siOk(d, s); });
    return boite;
  }
  function groupes(page, s) {
    const par = new Map();
    for (const d of reglagesDe(page)) { if (!par.has(d.groupe[0])) par.set(d.groupe[0], [d.groupe, []]); par.get(d.groupe[0])[1].push(d); }
    return [...par.values()].map(([g, liste]) => groupe(L(...g), ...liste.map((d) => rangee(d, s))));
  }
  // en haut d'une famille : le profil ▾ (d'origine, avec son cadenas, puis les siens), Enregistrer, Renommer, Supprimer, « modifié »
  function teteFamille(famille, page, s) {
    if (famille === 'trace') {
      const c = choixTrace('styloPageProfilTrace');
      return [el('div', { className: 'tete-famille' }, el('label', { className: 'champ', htmlFor: c.id }, el('span', { textContent: L('Profil de tracé', 'Drawing profile') }), c),
        ...(profilTraceAMoi() ? [] : [verrou()]), actionsProfil(null, 0, true))];
    }
    if (famille !== 'stylo' || page === 'trousse') return [];
    // les réglages d'un stylo du plateau : lequel, puis son type (profil)
    const i = stylos.indexOf(s), choixS = el('select', { id: 'styloPagesStylo' }, ...stylos.map((x, k) => new Option(`${k + 1}. ${x.nom}`, String(k))));
    choixS.value = String(i);
    choixS.onchange = () => { styloDesPages = Number(choixS.value); afficherPages(); $('#styloPagesStylo').focus(); };
    const type = choixType(s, i, 'styloPageType');
    return [el('div', { className: 'tete-famille' },
      el('label', { className: 'champ', htmlFor: choixS.id }, el('span', { textContent: L('Stylo du plateau', 'Pen of the plate') }), el('span', { className: 'ligne-stylo' }, pastille(s.couleur), choixS)),
      el('label', { className: 'champ', htmlFor: type.id }, el('span', { textContent: L('Type (profil)', 'Type (profile)') }), type),
      ...(profilStylo(s) ? [] : [verrou()]), actionsProfil(s, i, true))];
  }
  // Ma trousse : les profils de stylo ; d'origine : verrouillés ; à soi : renommer, dupliquer, supprimer
  function trousse() {
    const nomType = (t) => { const x = PROFILS.find((q) => q[0] === t); return x ? L(x[1], x[2]) : t; };
    const resume = (v, t) => `${t ? `${nomType(t)} · ` : ''}${nombreLu(v.pression)} g · ${nombreLu(v.vitesse)} mm/s · ${L('pointe', 'tip')} ${nombreLu(v.largeur)} mm`;
    const ligne = (ic, nom, texte, ...boutons) => el('li', { className: 'profil' }, icone(ic), el('span', {}, el('b', { textContent: nom }), el('span', { className: 'muet petit', textContent: texte })), ...boutons);
    const origine = PROFILS.map(([t, fr, en]) => ligne('cadenas', L(fr, en), resume({ ...G.PROFILS[t], pression: G.PRESSIONS[t] })));
    const miens = profils.stylo.map((p) => {
      const li = ligne('stylo', p.nom, resume(p.valeurs, p.type), // un profil à soi : le type dont il vient
        boutonTexte('renommer', L('Renommer…', 'Rename…'), () => demanderNom(li, p.nom, (nom) => { noter('', false); p.nom = nom; garderProfils(); afficherReglages(); }), L(`Renommer ${p.nom}`, `Rename ${p.nom}`)),
        boutonTexte('dupliquer', L('Dupliquer', 'Duplicate'), () => {
          noter('', false); // dans l'historique (S5) : une annulation plus ancienne ne le retire pas sans le dire
          const nom = `${p.nom} ${L('(copie)', '(copy)')}`.slice(0, 40);
          profils.stylo.push({ ...structuredClone(p), id: 's' + Date.now().toString(36) + (++suivant), nom });
          garderProfils();
          afficherReglages();
          dire(msgR(), L(`Profil ${cite(nom)} créé.`, `Profile ${cite(nom)} created.`), 'ok');
        }, L(`Dupliquer ${p.nom}`, `Duplicate ${p.nom}`)),
        boutonTexte('supprimer', L('Supprimer', 'Delete'), () => supprimerProfil('stylo', p), L(`Supprimer ${p.nom}`, `Delete ${p.nom}`)));
      return li;
    });
    // les stylos du plateau, chacun avec « Tester ce stylo » (P10) et « Régler ce stylo » (3.2) ; le test ou le réglage ouvert
    // s'affiche sous son stylo
    const lesStylos = stylos.map((s, i) => {
      const tester = boutonTexte('trace', L('Tester ce stylo', 'Test this pen'), async () => {
        if (!(essai?.stylo === s.id && essai.plateau === plateauId)) { // le test de ce stylo, s'il est ouvert, reste tel quel
          if (!(await abandonner())) return;
          reglageComplet = null;
          essai = { stylo: s.id, plateau: plateauId, test: null, bande: bandeSuivante };
        }
        afficherPages();
        montrerTest();
      }, L(`Tester le stylo ${i + 1} : ${s.nom}`, `Test pen ${i + 1}: ${s.nom}`));
      const regler = boutonTexte('reglages', L('Régler ce stylo', 'Set up this pen'), () => reglerStylo(s), L(`Régler le stylo ${i + 1} : ${s.nom}`, `Set up pen ${i + 1}: ${s.nom}`));
      return el('li', { className: 'profil' }, pastille(s.couleur), el('span', {}, el('b', { textContent: `${i + 1}. ${s.nom}` }),
        el('span', { className: 'muet petit', textContent: `${typeStylo(s)} · ${resume(Object.fromEntries(['pression', 'vitesse', 'largeur'].map((k) => [k, cible(reglage('stylo', k), s).lire()])))}` })),
        tester, regler, ...(essai?.stylo === s.id && essai.plateau === plateauId ? [blocTest(s)] : reglageComplet?.stylo === s.id && reglageComplet.plateau === plateauId ? [blocReglage(s)] : []));
    });
    return [groupe(L('Les stylos de ce plateau', 'The pens of this plate'), el('ul', { className: 'profils', id: 'styloTrousseStylos' }, ...lesStylos)),
      groupe(L('D’origine (verrouillés)', 'Built-in (locked)'), el('ul', { className: 'profils' }, ...origine)),
      groupe(L('Mes profils', 'My profiles'), ...(miens.length ? [el('ul', { className: 'profils', id: 'styloMesProfils' }, ...miens)]
        : [el('p', { className: 'muet', textContent: L('Aucun pour l’instant : « Enregistrer sous… » sur un stylo en crée un.', 'None yet: “Save as…” on a pen creates one.') })]))];
  }

  /* ---------- Tester un stylo (P10) : une feuille de 6 essais numérotés ; le plus beau donne la valeur ---------- */
  // [id du test (StyloGeo.TESTS), le réglage qu'il change [genre, id], son nom, sa ligne d'explication, ce que dit le message,
  // le mot du nom du fichier (« Test largeur Noir » ; sans accent : la clé de l'imprimante n'en veut pas), la question s'il en
  // a une à lui] ; l'image : l'icône « test-<id> »
  const QUESTION = ['Quel numéro est le plus beau ?', 'Which number looks best?'], PLUS_RAPIDE = ['Quel est le plus rapide encore beau ?', 'Which is the fastest that still looks good?'];
  const TESTS = [
    ['largeur', ['stylo', 'largeur'], ['Pointe', 'Tip'], ['Remplir sans trou ni pâté.', 'Fill with no gap and no blot.'], ['Largeur de la pointe', 'Tip width'], ['largeur', 'width']],
    ['appui', ['stylo', 'appui'], ['Appui', 'Pressure'], ['Appuyer plus ou moins fort.', 'Press more or less.'], ['Appui', 'Press depth'], ['appui', 'pressure']],
    ['vitesse', ['stylo', 'vitesse'], ['Vitesse', 'Speed'], ['Des traits de plus en plus rapides.', 'Lines faster and faster.'], ['Vitesse de tracé', 'Drawing speed'], ['vitesse', 'speed'], PLUS_RAPIDE],
    ['acceleration', ['stylo', 'acceleration'], ['Accélération', 'Acceleration'], ['Des zigzags de plus en plus brusques.', 'Zigzags more and more abrupt.'], ['Accélération', 'Acceleration'], ['acceleration', 'acceleration'], PLUS_RAPIDE],
    ['courbe', ['stylo', 'courbe'], ['Ronds', 'Circles'], ['Des spirales, plus ou moins ralenties.', 'Spirals, slowed down more or less.'], ['Accélération dans les courbes', 'Acceleration in curves'], ['ronds', 'circles'], PLUS_RAPIDE],
    ['attente', ['stylo', 'attente'], ['Attente', 'Wait'], ['Laisser couler l’encre, sans pâté.', 'Let the ink flow, with no blot.'], ['Attente à la pose', 'Wait on touch-down'], ['attente', 'wait']],
    ['levee', ['stylo', 'levee'], ['Levée', 'Lift'], ['Rien ne doit traîner entre les petits traits.', 'Nothing should drag between the short lines.'], ['Levée', 'Lift'], ['levee', 'lift'],
      ['Quel est le plus bas encore propre ?', 'Which is the lowest that is still clean?']],
    ['ecriture', ['texte', 'hauteur'], ['Écriture', 'Writing'], ['La taille des lettres.', 'The size of the letters.'], ['Hauteur des lettres des prochains textes', 'Letter height of the next texts'], ['ecriture', 'writing']],
  ];
  // l'essai en cours : { stylo (id), test (id, ou null : le choix), bande, valeurs (celles du fichier envoyé), envoye } ;
  // la bande suivante : la feuille se remplit de haut en bas
  let essai = null, bandeSuivante = 0;
  const lancerTest = bouton(L('Tracer maintenant', 'Draw now'), null); // montré par envoyer() si le test n'a pas pu partir tout de suite
  lancerTest.hidden = true;
  // la question d'un essai rapide : le mode silencieux le plafonne, les derniers numéros se ressembleraient (S3)
  const silencieux = (test) => (G.RAPIDES.includes(test) ? [el('p', { className: 'muet', textContent: L('En mode silencieux, l’imprimante plafonne à 160 mm/s et 2 500 mm/s² : faites ces essais en mode normal.',
    'In stealth mode, the printer caps at 160 mm/s and 2,500 mm/s²: run these tests in normal mode.') })] : []);
  // l'étendue des six essais (« De 25 mm/s à 150 mm/s. ») ; les ronds finissent par « ne ralentit jamais » (N6)
  const etendue = (d, v) => (d.id === 'courbe' && v[5] === 0
    ? L(`De ${valeurDe(d, v[0])} à ${valeurDe(d, v[4])}, puis « ne ralentit jamais ».`, `From ${valeurDe(d, v[0])} to ${valeurDe(d, v[4])}, then “never slows down”.`)
    : L(`De ${valeurDe(d, v[0])} à ${valeurDe(d, v[5])}.`, `From ${valeurDe(d, v[0])} to ${valeurDe(d, v[5])}.`));
  // une courbe de 0 ne ralentit jamais dans les ronds (StyloTemps) : dit en mots
  const valeurDe = (d, v) => (d.id === 'courbe' && v === 0 ? L('ne ralentit jamais', 'never slows down') : `${nombreLu(v)} ${UNITES[d.unite] || d.unite}`);
  // « Quel numéro… ? » : six gros boutons, chacun son numéro et sa valeur ; la valeur actuelle est marquée
  // un clic = une réponse (C7) : le 2e clic d'un double-clic tomberait sur la question suivante, au même endroit
  const numerosDe = (d, valeurs, actuelle, choisir) => el('div', { className: 'numeros' }, ...valeurs.map((v, i) => {
    const b = el('button', { type: 'button', className: 'numero', onclick: (e) => {
      if (e.detail > 1 || b.disabled) return;
      for (const x of b.parentElement.children) x.disabled = true;
      choisir(v);
    } }, el('b', { textContent: String(i + 1) }), el('span', { textContent: valeurDe(d, v) }),
      ...(Math.abs(v - actuelle) < 1e-9 ? [el('span', { className: 'actuel', textContent: L('actuel', 'current') })] : []));
    b.setAttribute('aria-label', `${i + 1}${deux}${valeurDe(d, v)}` + (Math.abs(v - actuelle) < 1e-9 ? L(', actuel', ', current') : ''));
    return b;
  }));
  const boutonTester = (s) => $(`#styloTrousseStylos > li:nth-child(${stylos.indexOf(s) + 1}) > .bouton`);
  // après chaque étape : le test entier en vue, son titre pris par le clavier
  const montrerTest = () => { const h = $('#styloTestTitre'); h.focus({ preventScroll: true }); h.parentElement.scrollIntoView({ block: 'nearest' }); };
  // la feuille de test d'un stylo : { valeurs, bandes, r } ; r : le fichier, avec le tracé et les marges de ce plateau
  function feuilleDe(s, t) {
    const e = entreeDe(plateauCourant()), d = reglage(...t[1]);
    const f = G.feuilleTest(t[0], cible(d, s).lire(), { bande: essai.bande, zone: G.zoneDe(e.marges), acceleration: cible(reglage('stylo', 'acceleration'), s).lire() });
    // trait minimal 0 : avec une pointe large, le réglage du plateau effaçait des essais et des numéros, voire toute la feuille (S2)
    return { ...f, r: G.fichier({ orientation: 'portrait', genere_par: e.genere_par, stylos: [{ ...e.stylos.find((x) => x.id === s.id), traits: f.traits }], reglages: { ...e.reglages, traitMinimal: 0 }, marges: e.marges }) };
  }
  function blocTest(s) {
    const t = TESTS.find((x) => x[0] === essai.test), titre = (texte) => el('h4', { id: 'styloTestTitre', tabIndex: -1, textContent: texte });
    const fermer = bouton(L('Fermer', 'Close'), async () => { if (!(await abandonner())) return; essai = null; afficherPages(); boutonTester(s).focus(); });
    const changer = (f) => () => { f(); afficherPages(); montrerTest(); };
    const autre = boutonTexte('retour', L('Autre test', 'Another test'), async () => {
      if (!(await abandonner())) return;
      essai = { stylo: s.id, plateau: plateauId, test: null, bande: bandeSuivante };
      afficherPages();
      montrerTest();
    });
    // 1. le choix du test : une image, un nom, une ligne
    if (!t) {
      return el('div', { className: 'test-stylo' }, titre(L('Quel test ?', 'Which test?')),
        el('div', { className: 'tests' }, ...TESTS.map(([id, , nom, ligne]) => el('button', { type: 'button', className: 'test-carte', onclick: changer(() => { essai.test = id; }) },
          icone('test-' + id), el('b', { textContent: L(...nom) }), el('span', { className: 'muet petit', textContent: L(...ligne) })))),
        el('div', { className: 'ligne' }, fermer));
    }
    const d = reglage(...t[1]);
    // 3. envoyée : « Quel numéro est le plus beau ? », six gros boutons ; la valeur actuelle est marquée
    if (essai.envoye) {
      return el('div', { className: 'test-stylo' }, titre(L(...(t[6] || QUESTION))),
        ...silencieux(t[0]), numerosDe(d, essai.valeurs, cible(d, s).lire(), (v) => appliquerTest(s, t, v)), el('div', { className: 'ligne' }, autre, fermer, lancerTest));
    }
    // 2. la feuille : son image, sa bande, Envoyer ; un essai rapide seulement dans les bandes du haut (B1)
    const permises = G.bandesPermises(t[0], G.zoneDe(margesFeuille)), rapide = G.RAPIDES.includes(t[0]);
    if (!permises.length) return el('div', { className: 'test-stylo' }, titre(`${L(...t[2])}${deux}${L('6 essais', '6 tries')}`), el('p', { className: 'message ko', textContent: tropHaut() }), el('div', { className: 'ligne' }, autre, fermer));
    if (!permises.includes(essai.bande)) essai.bande = permises[0];
    const f = feuilleDe(s, t), c = el('canvas', { width: 110, height: 156 }), envoi = boutonTexte('envoyer', L('Envoyer', 'Send'), () => envoyerTest(s, t, f, envoi));
    envoi.classList.add('principal');
    c.setAttribute('aria-hidden', 'true');
    requestAnimationFrame(() => vignette(c, f.r, 'portrait'));
    const bandes = el('div', { className: 'bandes' }, ...Array.from({ length: f.bandes }, (_, k) => {
      const b = el('button', { type: 'button', className: 'bouton', onclick: () => { essai.bande = k; afficherPages(); $('.bandes [aria-pressed="true"]').focus(); } });
      b.innerHTML = `<svg viewBox="0 0 15 21" aria-hidden="true"><rect x="0.5" y="0.5" width="14" height="20" rx="1.5" fill="none" stroke="currentColor"/><rect x="2.5" y="${2 + k * 16 / f.bandes}" width="10" height="${16 / f.bandes}" fill="currentColor"/></svg>`;
      b.setAttribute('aria-pressed', String(k === essai.bande));
      b.setAttribute('aria-label', L(`Bande ${k + 1} sur ${f.bandes}`, `Band ${k + 1} of ${f.bandes}`));
      b.disabled = !permises.includes(k);
      return b;
    }));
    bandes.setAttribute('role', 'group');
    bandes.setAttribute('aria-label', L('Où sur la feuille ?', 'Where on the sheet?'));
    return el('div', { className: 'test-stylo' }, titre(`${L(...t[2])}${deux}${L('6 essais', '6 tries')}`),
      el('div', { className: 'test-feuille' }, c, el('div', {},
        el('p', { className: 'muet', textContent: etendue(d, f.valeurs) }),
        el('p', { className: 'champ-titre', textContent: L('Où sur la feuille ?', 'Where on the sheet?') }), bandes,
        ...(rapide ? [el('p', { className: 'muet', textContent: L(`Vitesse et accélération : seulement en haut de la feuille, à ${G.Y_RAPIDE} mm au moins du bas, loin de la vitre.`,
          `Speed and acceleration: only at the top of the sheet, at least ${G.Y_RAPIDE} mm from the bottom, away from the glass.`) })] : []),
        el('div', { className: 'ligne' }, envoi, autre, fermer))));
  }
  // une marge du haut qui ne laisse aucune bande entière à y ≥ 85 mm pour les essais rapides : la raison, et quoi faire
  const tropHaut = () => L(`Marge du haut trop grande : les essais de vitesse et d’accélération restent à ${G.Y_RAPIDE} mm au moins du bas de la feuille, loin de la vitre. Prenez une marge du haut de ${G.FEUILLE.h - G.Y_RAPIDE - G.BANDE} mm au plus (Feuille › Marges).`,
    `Top margin too large: speed and acceleration tests stay at least ${G.Y_RAPIDE} mm from the bottom of the sheet, away from the glass. Use a top margin of ${G.FEUILLE.h - G.Y_RAPIDE - G.BANDE} mm at most (Sheet › Margins).`);
  // par le chemin d'envoi des plateaux ; arrivée sur l'imprimante (lancée, ou pas encore) : la question
  // une feuille sans rien à tracer ne part pas : la raison, sans planter la fenêtre d'envoi (S2)
  const feuilleVide = (m) => dire(m, L('Feuille vide : rien à tracer avec ces réglages.', 'Empty sheet: nothing to draw with these settings.'), 'ko');
  async function envoyerTest(s, t, f, b) {
    const ici = essai, m = msgR();
    if (!f.r) return feuilleVide(m);
    const envoi = await envoyerListe([{ p: { orientation: 'portrait' }, r: f.r, nom: `Test ${L(...t[5])} ${s.nom}` }], false,
      { m, b, lancer: lancerTest, titre: L('Envoyer la feuille de test', 'Send the test sheet'), rapide: G.RAPIDES.includes(t[0]) });
    if (!envoi || essai !== ici || !(m.className.includes('ok') || !lancerTest.hidden)) return;
    Object.assign(essai, { envoye: true, valeurs: f.valeurs });
    bandeSuivante = (essai.bande + 1) % f.bandes;
    afficherPages();
    montrerTest();
  }
  // le numéro choisi : sa valeur dans le réglage, comme un changement du champ ; « Annuler » la défait et rend la question
  function appliquerTest(s, t, v) {
    const d = reglage(...t[1]), c = cible(d, s), ici = essai;
    noter();
    c.ecrire(v);
    essai = null;
    afficherReglages();
    c.apres();
    direAvecAnnuler(msgR(), `${L(...t[4])}${d.genre === 'stylo' ? ` (${s.nom})` : ''}${deux}${valeurDe(d, v)}.`, () => { annuler(); essai = ici; afficherPages(); });
    boutonTester(s).focus();
  }

  /* ---------- Régler un stylo (3.2) : tous ses réglages qu'on juge sur le papier, feuille après feuille, une question par bande ---------- */
  // { stylo (id), reponses ({ test: valeur }), envoye, tests (ceux de la feuille envoyée : { test, actuelle, valeurs }), q (la
  // question posée : le rang de son test dans la feuille) }. La feuille à tracer : la première qui a un test sans réponse
  // (G.feuillesReglage, pour la zone du plateau) ; la 2e est tracée avec les réponses de la 1re. La force du calage (pression) dépend du type choisi, sans test.
  let reglageComplet = null;
  const testDe = (id) => TESTS.find((x) => x[0] === id);
  const minuscule = (t) => t[0].toLocaleLowerCase(locale) + t.slice(1);
  const boutonRegler = (s) => $(`#styloTrousseStylos > li:nth-child(${stylos.indexOf(s) + 1}) > .bouton[data-icone="reglages"]`);
  // le réglage de ce stylo, s'il est en cours, reprend là où il en était ; sinon un nouveau, après avoir demandé s'il faut
  // abandonner celui qui est en cours (C6)
  async function reglerStylo(s) {
    if (!(reglageComplet?.stylo === s.id && reglageComplet.plateau === plateauId)) {
      if (!(await abandonner())) return;
      essai = null;
      reglageComplet = { stylo: s.id, plateau: plateauId, reponses: {}, envoye: false, tests: null, q: 0 };
    }
    ouvrirPages('trousse');
    montrerTest();
  }

  /* ---------- Un test ou un réglage en cours (C6) : jamais perdu sans le demander, gardé pour la prochaine ouverture ---------- */
  // gardé à chaque affichage des pages (chaque étape y passe) ; relu au lancement et après un changement de langue
  const CLE_ESSAI = 'pf-stylo-essai';
  let essaiRepris = false; // rien n'est écrit avant la reprise du lancement (les premiers affichages l'effaceraient)
  const garderEssai = () => { if (essaiRepris) memoire.ecrire(CLE_ESSAI, essai || reglageComplet ? JSON.stringify({ projet: projet.id, essai, reglage: reglageComplet }) : ''); };
  // un autre projet (ouvert, nouveau, fermé sans l'enregistrer) : le test en cours était à l'ancien, il s'en va (N1)
  const oublierEssai = () => { essai = null; reglageComplet = null; garderEssai(); };
  // le stylo d'un test en cours, sur son plateau
  const styloDuTest = (x) => { const p = x && plateaux.find((q) => q.id === x.plateau); return p && (p.id === plateauId ? stylos : p.stylos).find((y) => y.id === x.stylo); };
  // ce qu'on perdrait : une feuille déjà tracée, ou des réponses données (null : rien)
  function enCours() {
    const rc = reglageComplet, n = rc ? Object.keys(rc.reponses).length : 0, nom = cite((styloDuTest(rc || essai) || { nom: '?' }).nom);
    if (rc && (rc.envoye || n)) return L(`Le réglage de ${nom} a déjà ${n} réponse${n > 1 ? 's' : ''}${rc.envoye ? ', et une feuille tracée attend les suivantes' : ''}.`,
      `The setup of ${nom} already has ${n} answer${n > 1 ? 's' : ''}${rc.envoye ? ', and a drawn sheet is waiting for the next ones' : ''}.`);
    if (essai?.envoye) return L(`La feuille de test de ${nom} est tracée et attend votre réponse.`, `The test sheet of ${nom} is drawn and waiting for your answer.`);
    return null;
  }
  // avant d'en commencer un autre : vrai si rien ne se perd, ou si l'on accepte de l'abandonner
  async function abandonner() {
    const texte = enCours();
    if (!texte) return true;
    return (await question(L('Abandonner le test en cours ?', 'Abandon the test in progress?'), texte,
      [['oui', L('Abandonner', 'Abandon')], ['non', L('Garder', 'Keep'), true]], 'non')) === 'oui';
  }
  // une sauvegarde relue (localStorage) : seulement de ce projet, bien formée, d'un stylo et d'un plateau qui existent encore ;
  // chaque valeur ramenée dans les bornes de son test, celles des champs (N3 : une mémoire abîmée ne met pas 10⁹ mm/s au stylo)
  function essaiRelu(e) {
    if (e?.projet !== projet.id) return null;
    const id = (t) => TESTS.some((x) => x[0] === t), six = (l) => Array.isArray(l) && l.length === 6 && l.every(Number.isFinite);
    const base = (x) => x && typeof x === 'object' && Number.isFinite(x.stylo) && Number.isFinite(x.plateau) && styloDuTest(x);
    const borne = (t, v) => { const [a, b] = G.TESTS[t].bornes; return Math.min(b, Math.max(a, v)); };
    if (base(e?.essai)) {
      const x = e.essai;
      if (!((x.test == null || id(x.test)) && Number.isInteger(x.bande) && (!x.envoye || six(x.valeurs)))) return null;
      return { essai: { ...x, ...(x.envoye && { valeurs: x.valeurs.map((v) => borne(x.test, v)) }) } };
    }
    if (!base(e?.reglage)) return null;
    const x = e.reglage, rep = x.reponses && typeof x.reponses === 'object' && !Array.isArray(x.reponses) ? Object.entries(x.reponses) : null;
    const ok = rep && rep.every(([k, v]) => id(k) && Number.isFinite(v)) && (!x.envoye || (Array.isArray(x.tests) && x.tests.length > 0
      && x.tests.every((t) => t && id(t.test) && six(t.valeurs)) && Number.isInteger(x.q) && x.q >= 0 && x.q < x.tests.length));
    if (!ok) return null;
    return { reglage: { ...x, reponses: Object.fromEntries(rep.map(([k, v]) => [k, borne(k, v)])),
      ...(x.envoye && { tests: x.tests.map((t) => ({ ...t, valeurs: t.valeurs.map((v) => borne(t.test, v)), actuelle: Number.isFinite(t.actuelle) ? borne(t.test, t.actuelle) : null })) }) } };
  }
  // au lancement : repris ; après un changement de langue fait dans Ma trousse, la page rouverte dessus ; sinon une ligne dit
  // où il attend
  function reprendreEssai(recharge) {
    essaiRepris = true;
    let e = null;
    try { e = essaiRelu(JSON.parse(memoire.lire(CLE_ESSAI) || 'null')); } catch { e = null; }
    if (!e) return garderEssai();
    [essai, reglageComplet] = [e.essai || null, e.reglage || null];
    const x = essai || reglageComplet, s = styloDuTest(x);
    if (recharge === 'trousse' && x.plateau === plateauId) { ouvrirPages('trousse'); montrerTest(); return; }
    dire($('#msgReglages'), L(`${reglageComplet ? 'Le réglage' : 'Le test'} de ${cite(s.nom)} attend vos réponses : Tous les réglages › Ma trousse.`,
      `The ${reglageComplet ? 'setup' : 'test'} of ${cite(s.nom)} is waiting for your answers: All settings › My pen case.`), 'ok');
  }
  // une marge du haut qui ne laisse aucune bande entière à y ≥ 85 mm : le réglage se fait sans vitesse ni accélération (N5)
  const sansRapides = () => !G.bandesPermises('vitesse', G.zoneDe(margesFeuille)).length;
  const feuillesDe = () => { const z = G.zoneDe(margesFeuille); return G.feuillesReglage(Math.floor((z.y1 - z.y0) / G.BANDE), sansRapides() ? G.RAPIDES : []); };
  // la feuille à tracer : { n (son rang), N (combien), tests, r (le fichier) } ; le stylo y a les réponses déjà données
  function feuilleReglageDe(s) {
    const rc = reglageComplet, feuilles = feuillesDe(), n = feuilles.findIndex((f) => f.some((t) => !(t in rc.reponses))), e = entreeDe(plateauCourant());
    if (n < 0) return null; // toutes les réponses sont là (un réglage relu) : plus rien à tracer
    const reponses = Object.entries(rc.reponses).map(([k, v]) => [testDe(k)[1], v]), pen = { ...e.stylos.find((x) => x.id === s.id) };
    for (const [[genre, id], v] of reponses) if (genre === 'stylo') pen[id] = v;
    const actuelles = Object.fromEntries(TESTS.map((t) => [t[0], rc.reponses[t[0]] ?? cible(reglage(...t[1]), s).lire()]));
    const f = G.feuilleReglage(feuilles[n], actuelles, { zone: G.zoneDe(e.marges), acceleration: pen.acceleration });
    return { ...f, n, N: feuilles.length, r: G.fichier({ orientation: 'portrait', genere_par: e.genere_par, stylos: [{ ...pen, traits: f.traits }], reglages: { ...e.reglages, traitMinimal: 0 }, marges: e.marges }) };
  }
  function blocReglage(s) {
    const rc = reglageComplet, titre = (texte) => el('h4', { id: 'styloTestTitre', tabIndex: -1, textContent: texte });
    const quitter = bouton(L('Annuler', 'Cancel'), () => { reglageComplet = null; afficherPages(); boutonRegler(s).focus(); });
    // « Arrêter là » : les réponses déjà données vont dans le stylo (seulement s'il y en a)
    const arreter = bouton(L('Arrêter là', 'Stop here'), () => finirReglage(s));
    arreter.hidden = !Object.keys(rc.reponses).length;
    if (rc.envoye) { // « Appui : quel numéro est le plus beau ? », la bande dite pour la trouver sur la feuille
      const x = rc.tests[rc.q], t = testDe(x.test), d = reglage(...t[1]);
      return el('div', { className: 'test-stylo reglage' }, titre(`${L(...t[2])}${deux}${minuscule(L(...(t[6] || QUESTION)))}`),
        el('p', { className: 'muet', textContent: L(`Bande ${rc.q + 1} sur ${rc.tests.length}, depuis le haut de la feuille.`, `Band ${rc.q + 1} of ${rc.tests.length}, from the top of the sheet.`) }),
        ...silencieux(x.test), numerosDe(d, x.valeurs, x.actuelle, (v) => repondre(s, v)), el('div', { className: 'ligne' }, arreter, quitter, lancerTest));
    }
    // la feuille : son image, ses bandes dans l'ordre, Envoyer ; un essai rapide qui ne tient pas en haut : la raison (B1)
    let f;
    // l'erreur elle-même, et « Marge du haut trop grande » seulement pour un essai rapide refusé en bas (N4)
    try { f = feuilleReglageDe(s); } catch (e) {
      return el('div', { className: 'test-stylo reglage' }, titre(L(`Régler ${s.nom}`, `Set up ${s.nom}`)),
        el('p', { className: 'message ko', textContent: /^essai rapide sous y/.test(e?.message) ? tropHaut() : String(e?.message || e) }), el('div', { className: 'ligne' }, arreter, quitter));
    }
    if (!f) {
      return el('div', { className: 'test-stylo reglage' }, titre(L(`Régler ${s.nom}`, `Set up ${s.nom}`)),
        el('p', { className: 'muet', textContent: L('Toutes les réponses sont données : « Arrêter là » les met dans le stylo.', 'All the answers are given: “Stop here” puts them in the pen.') }), el('div', { className: 'ligne' }, arreter, quitter));
    }
    const c = el('canvas', { width: 110, height: 156 }), envoi = boutonTexte('envoyer', L('Envoyer', 'Send'), () => envoyerReglage(s, f, envoi));
    envoi.classList.add('principal');
    c.setAttribute('aria-hidden', 'true');
    requestAnimationFrame(() => vignette(c, f.r, 'portrait'));
    const liste = el('ol', { className: 'reglage-bandes' }, ...f.tests.map((x) => el('li', {}, icone('test-' + x.test), L(...testDe(x.test)[2]))));
    liste.setAttribute('aria-label', L('Les bandes, depuis le haut', 'The bands, from the top'));
    return el('div', { className: 'test-stylo reglage' }, titre(L(`Régler ${s.nom} : feuille ${f.n + 1} sur ${f.N}`, `Set up ${s.nom}: sheet ${f.n + 1} of ${f.N}`)),
      el('div', { className: 'test-feuille' }, c, el('div', {}, liste,
        el('p', { className: 'muet', textContent: f.n ? L('Tracée avec vos réponses de la feuille d’avant.', 'Drawn with your answers from the previous sheet.')
          : L(`La force du calage dépend du type de stylo choisi : ${nombreLu(cible(reglage('stylo', 'pression'), s).lire())} g, sans test.`, `The calibration force depends on the chosen pen type: ${nombreLu(cible(reglage('stylo', 'pression'), s).lire())} g, with no test.`) }),
        ...(sansRapides() ? [el('p', { className: 'muet', id: 'styloReglageSansRapides', textContent: L(`Vitesse et accélération ne sont pas essayées : avec cette marge du haut, aucune bande n’est à ${G.Y_RAPIDE} mm au moins du bas de la feuille. Une marge du haut de ${G.FEUILLE.h - G.Y_RAPIDE - G.BANDE} mm au plus les permet.`,
          `Speed and acceleration are not tried: with this top margin, no band is at least ${G.Y_RAPIDE} mm from the bottom of the sheet. A top margin of ${G.FEUILLE.h - G.Y_RAPIDE - G.BANDE} mm at most allows them.`) })] : []),
        el('p', { className: 'muet', textContent: L('Après le tracé : une question par bande.', 'After drawing: one question per band.') }),
        el('div', { className: 'ligne' }, envoi, arreter, quitter))));
  }
  // par le chemin d'envoi des plateaux, comme une feuille de test ; arrivée sur l'imprimante : les questions de ses bandes
  async function envoyerReglage(s, f, b) {
    const ici = reglageComplet, m = msgR();
    if (!f.r) return feuilleVide(m);
    const envoi = await envoyerListe([{ p: { orientation: 'portrait' }, r: f.r, nom: `${L('Reglage', 'Setup')} ${f.n + 1} ${s.nom}` }], false,
      { m, b, lancer: lancerTest, titre: L(`Envoyer la feuille de réglage ${f.n + 1} sur ${f.N}`, `Send the setup sheet ${f.n + 1} of ${f.N}`), rapide: f.tests.some((x) => G.RAPIDES.includes(x.test)) });
    if (!envoi || reglageComplet !== ici || !(m.className.includes('ok') || !lancerTest.hidden)) return;
    Object.assign(ici, { envoye: true, tests: f.tests, q: 0 });
    afficherPages();
    montrerTest();
  }
  // un numéro choisi : gardé ; la question suivante, la feuille suivante, ou la fin
  function repondre(s, v) {
    const rc = reglageComplet;
    rc.reponses[rc.tests[rc.q].test] = v;
    if (++rc.q < rc.tests.length) { afficherPages(); montrerTest(); return; }
    Object.assign(rc, { envoye: false, tests: null, q: 0 });
    if (feuillesDe().some((f) => f.some((t) => !(t in rc.reponses)))) { afficherPages(); montrerTest(); return; }
    finirReglage(s);
  }
  // La fin (ou « Arrêter là ») : les réponses dans le stylo (l'écriture : la hauteur des prochains textes), puis son profil
  // dans « Mes profils » : le profil à soi qu'il porte (un nouveau réglage le met à jour), sinon un nouveau, sous son nom.
  // « Annuler » défait tout, profil compris.
  function finirReglage(s) {
    const rc = reglageComplet, reponses = Object.entries(rc.reponses);
    reglageComplet = null;
    if (!reponses.length) { afficherPages(); return; }
    noter();
    for (const [test, v] of reponses) cible(reglage(...testDe(test)[1]), s).ecrire(v);
    const nom = (s.nom.trim() || L(`Stylo ${stylos.indexOf(s) + 1}`, `Pen ${stylos.indexOf(s) + 1}`)).slice(0, 40);
    const valeurs = { ...valeursPropres(s), vitesse: s.vitesse / G.ALLURES[trace.allure].tracé };
    // le profil à soi que porte le stylo (par son id, N2) : mis à jour ; sans lui, un nouveau, sous son nom
    let p = profilStylo(s);
    const misAJour = !!p;
    if (p) Object.assign(p, { type: s.profil, valeurs });
    else {
      // un nom déjà pris par un autre profil : « Noir 2 », « Noir 3 »… (C8 : deux « Noir » se confondraient dans la liste Type)
      let libre = nom;
      for (let k = 2; profils.stylo.some((x) => x.nom === libre); k++) libre = `${nom.slice(0, 39 - String(k).length)} ${k}`;
      p = { id: 's' + Date.now().toString(36) + (++suivant), nom: libre, type: s.profil, valeurs };
      profils.stylo.push(p);
      s.perso = p.id;
    }
    garderProfils();
    afficherReglages();
    ed.dessiner();
    calculer();
    sauver();
    const n = reponses.length;
    const total = Math.max(n, feuillesDe().flat().length); // 6 sans les essais rapides (N5)
    direAvecAnnuler(msgR(), L(`${s.nom} est réglé : ${n} réglage${n > 1 ? 's' : ''} sur ${total}. Profil ${cite(p.nom)} ${misAJour ? 'mis à jour' : 'enregistré'} dans Mes profils.`,
      `${s.nom} is set up: ${n} setting${n > 1 ? 's' : ''} out of ${total}. Profile ${cite(p.nom)} ${misAJour ? 'updated' : 'saved'} in My profiles.`));
    boutonRegler(s)?.focus();
  }
  function contenuPage(page, s) {
    if (page === 'vitesses') {
      return [groupe(L('Allure', 'Pace'), allures(), el('p', { className: 'aide muet', textContent: L('L’allure règle d’un coup la vitesse de chaque stylo, du stylo levé, de la pose et de la levée.',
        'The pace sets at once the speed of each pen, of the pen up, of lowering and lifting.') })), ...groupes(page, s)];
    }
    if (page === 'format') {
      const sens = el('div', { className: 'choix2' }, ...[['portrait', 'Portrait', 'Portrait'], ['paysage', 'Paysage', 'Landscape']].map(([v, fr, en]) => {
        const b = bouton(L(fr, en), () => changerSens(v));
        b.setAttribute('aria-pressed', String(orientation === v));
        return b;
      }));
      sens.setAttribute('aria-label', L('Sens', 'Orientation'));
      return [groupe(L('Sens', 'Orientation'), sens, el('p', { className: 'aide muet', textContent: L('A5, toujours posée en hauteur sur la base. « Paysage » tourne le dessin.', 'A5, always laid upright on the base. “Landscape” turns the drawing.') })),
        ...groupes(page, s)];
    }
    if (page === 'limites') {
      return [groupe(L('Fixées par l’imprimante', 'Set by the printer'), el('p', { className: 'aide muet', textContent: L('Elles ne se changent pas.', 'They cannot be changed.') }), limites(),
        el('p', { className: 'aide muet', id: 'styloLimitesFirmware', textContent: L(`Au-dessus de 150 mm/s, il faut le firmware ${G.FIRMWARE_RAPIDE} ou plus récent. En mode silencieux, l’imprimante plafonne à 160 mm/s et 2 500 mm/s².`,
          `Above 150 mm/s, you need firmware ${G.FIRMWARE_RAPIDE} or newer. In stealth mode, the printer caps at 160 mm/s and 2,500 mm/s².`) }))];
    }
    if (page === 'trousse') return trousse();
    return groupes(page, s);
  }
  function afficherPages() {
    garderEssai(); // un test ou un réglage en cours (C6) : chaque étape passe par ici
    if (!pagesVues()) return;
    temoins.pages = [];
    if (pageVide(pageOuverte)) pageOuverte = 'vitesses';
    styloDesPages = Math.min(styloDesPages, stylos.length - 1);
    const s = stylos[styloDesPages], [famille, nomF, , pages] = familleDe(pageOuverte);
    $('#styloPagesTitre').textContent = L(`Réglages de ${nomPlateau(plateauCourant())}`, `Settings of ${nomPlateau(plateauCourant())}`);
    for (const b of document.querySelectorAll('#styloNiveaux [data-niveau]')) b.setAttribute('aria-pressed', String(b.dataset.niveau === niveau));
    $('#styloPagesListe').replaceChildren(...FAMILLES.map(([, nom, ic, liste]) => el('section', { className: 'famille' }, el('h3', {}, icone(ic), L(...nom)),
      el('ul', {}, ...liste.filter(([p]) => !pageVide(p)).map(([p, nomP, icP]) => {
        const b = el('button', { type: 'button', onclick: () => { pageOuverte = p; afficherPages(); $('#styloPage').scrollTop = 0; $('#styloPageTitre').focus(); } }, icone(icP), L(...nomP));
        if (p === pageOuverte) b.setAttribute('aria-current', 'page');
        return el('li', {}, b);
      })))));
    $('#styloPagesListe [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); // téléphone : une bande qui défile
    $('#styloPage').replaceChildren(el('p', { className: 'muet petit', textContent: L(...nomF) }), el('h2', { id: 'styloPageTitre', tabIndex: -1, textContent: L(...pages.find((x) => x[0] === pageOuverte)[1]) }),
      ...teteFamille(famille, pageOuverte, s), ...contenuPage(pageOuverte, s));
    temoigner();
  }

  /* ---------- Recherche d'un réglage (Cmd/Ctrl + F) : son chemin ; un clic ouvre sa page et le montre (halo bref) ---------- */
  const plat = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function entreesRecherche() {
    const e = [];
    for (const [, nomF, , pages] of FAMILLES) {
      for (const [p, nomP] of pages) {
        if (!SPECIALES.has(p) && !REGLAGES.some((d) => d.page === p)) continue; // une page encore vide (A4)
        const chemin = `${L(...nomF)} › ${L(...nomP)}`;
        e.push({ nom: L(...nomP), chemin: L(...nomF), page: p });
        if (p === 'vitesses') e.push({ nom: L('Allure', 'Pace'), chemin, page: p });
        if (p === 'format') e.push({ nom: L('Sens de la feuille', 'Sheet orientation'), chemin, page: p });
        for (const d of REGLAGES.filter((x) => x.page === p)) e.push({ nom: L(...d.nom), chemin, page: p, d });
      }
    }
    return e;
  }
  function chercher(q) {
    const mots = plat(q).split(/\s+/).filter(Boolean), ul = $('#styloTrouves');
    if (!mots.length) { ul.hidden = true; ul.replaceChildren(); return; }
    const trouves = entreesRecherche().filter((x) => mots.every((m) => plat(`${x.nom} ${x.chemin}`).includes(m))).slice(0, 12);
    ul.replaceChildren(...(trouves.length ? trouves.map((x) => el('li', {}, el('button', { type: 'button', onclick: () => montrerReglage(x) },
      el('b', { textContent: x.nom }), el('span', { className: 'muet petit', textContent: `${x.chemin} › ${x.nom}` }))))
      : [el('li', { className: 'muet', textContent: L('Aucun réglage trouvé.', 'No setting found.') })]));
    ul.hidden = false;
  }
  function montrerReglage(x) {
    $('#styloChercher').value = '';
    chercher('');
    if (x.d && RANG[x.d.niveau] > RANG[niveau]) niveau = x.d.niveau; // le réglage cherché est montré : son niveau s'ouvre
    memoire.ecrire(CLE_NIVEAU, niveau);
    pageOuverte = x.page;
    afficherPages();
    const ligne = (d) => d && $(`#styloPage [data-reglage="${d.genre}.${d.id}"]`);
    let vise = ligne(x.d);
    if (vise?.hidden && x.d.si) vise = ligne(reglage(x.d.genre, x.d.si.reglage)); // caché : celui dont il dépend
    if (!vise) { $('#styloPageTitre').focus(); return; }
    vise.scrollIntoView({ block: 'center' });
    vise.classList.remove('halo');
    void vise.offsetWidth; // le halo repart, même sur le réglage qu'il vient de montrer
    vise.classList.add('halo');
    vise.addEventListener('animationend', () => vise.classList.remove('halo'), { once: true });
    vise.querySelector('input, select')?.focus({ preventScroll: true });
  }
  const champChercher = $('#styloChercher');
  champChercher.oninput = () => chercher(champChercher.value);
  champChercher.onkeydown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (champChercher.value) { champChercher.value = ''; chercher(''); } else fermerPages(); }
    else if (e.key === 'ArrowDown' || e.key === 'Enter') { const b = $('#styloTrouves button'); if (b) { e.preventDefault(); e.key === 'Enter' ? b.click() : b.focus(); } }
  };
  $('#styloTrouves').onkeydown = (e) => {
    const liste = [...$('#styloTrouves').querySelectorAll('button')], i = liste.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); (liste[i + (e.key === 'ArrowDown' ? 1 : -1)] || champChercher).focus(); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); champChercher.focus(); }
  };

  function afficherReglages() {
    afficherTrace();
    afficherStylos();
    afficherPages();
    temoigner();
  }

  function toutAfficher() {
    for (const r of document.querySelectorAll('input[name=styloSens]')) r.checked = r.value === orientation;
    afficherObjets();
    afficherObjet();
    afficherReglages();
    afficherPlateaux(); // tout de suite (le tracé du plateau choisi suit, une fois calculé)
    ed.ajuster();
    calculer();
    sauver();
  }

  /* ---------- Calcul du tracé ---------- */
  // l'entrée du calcul d'un plateau (le choisi : ses variables ; un autre : sa case)
  function entreeDe(p) {
    const q = p.id === plateauId ? { orientation, objets, attribution: Object.fromEntries(attribution), stylos, trace } : p;
    const profilDe = (s) => profils.stylo.find((x) => x.id === s.perso)?.nom || s.profil;
    return { orientation: q.orientation, objets: q.objets.map((o) => ({ ...o })), attribution: { ...q.attribution },
      stylos: q.stylos.map((s) => ({ ...s, profilNom: profilDe(s) })), reglages: { ...q.trace, profilNom: profils.trace.find((x) => x.id === q.trace.perso)?.nom || q.trace.allure },
      marges: { ...margesFeuille }, genere_par: `OneDrop PrintForge ${versionApp}`.trim() };
  }
  // les tracés calculés, par plateau : refaits seulement si leur entrée ou une forme a changé
  const calcules = new Map();
  function calculDe(p) {
    const entree = entreeDe(p), cle = JSON.stringify(entree) + '|' + versionFormes, c = calcules.get(p.id);
    if (c && c.cle === cle) return c.promesse;
    const promesse = composerEntree(entree);
    calcules.set(p.id, { cle, promesse });
    return promesse;
  }
  // La promesse est tenue quand le résultat de ce calcul est arrivé (montré s'il est toujours le dernier demandé).
  function recalculer() {
    envoyerVus(); // Remplissage intelligent : ce que le plateau trace a pu changer
    const n = ++demande;
    return calculDe(plateauCourant()).then((data) => { if (n === demande) montrer(data); });
  }
  // le tracé de chaque plateau de la liste qui a quelque chose à tracer : [{ p, r }]
  async function traces(liste) {
    await recalculer();
    const faits = [];
    for (const p of liste) { const r = p.id === plateauId ? resultat : (await calculDe(p)).resultat; if (r) faits.push({ p, r }); }
    return faits;
  }
  function montrer({ resultat: r = null, coupe = false, trop = false, erreur }) {
    resultat = r;
    if (erreur) dire($('#msgStylo'), Array.isArray(erreur) ? L(...erreur) : erreur, 'ko');
    $('#styloCoupe').hidden = !coupe;
    $('#styloTrop').hidden = !trop;
    apercu.montrer();
    estimation();
    afficherPlateaux();
  }
  // un seul calcul par image, même si plusieurs choses changent
  let prevu = false;
  function calculer() {
    sauver();
    if (prevu) return;
    prevu = true;
    requestAnimationFrame(() => { prevu = false; recalculer(); });
  }
  // le pied du panneau : durée, longueur, stylos, changements de stylo
  // La durée de toute la séance (chantier G : StyloTemps), pas seulement du fichier : tracé, calages, origine ; le mode de
  // calage n'est connu que de l'imprimante : celui d'origine, le capteur, est supposé (dit dans l'info-bulle)
  const CALAGE = L('Calage supposé : par le capteur, le réglage d’origine de l’imprimante (vos gestes ne sont pas comptés).',
    'Calibration assumed: by the sensor, the printer’s default setting (your own actions are not counted).');
  const seance = (r, premier = true) => StyloTemps.texte(StyloTemps.estimer(r.plan, { premier, calage: 'capteur' }), L('fr', 'en'));
  function estimation() {
    const p = resultat && resultat.plan, ligne = (nom, valeur) => el('li', {}, `${nom}${deux}`, el('b', { textContent: valeur }));
    const temps = el('li', { className: 'seance', title: CALAGE }, ...(p ? seance(resultat).map((t, i) => (i ? el('span', { className: 'muet', textContent: t }) : el('b', { textContent: t })))
      : [`${L('Durée', 'Time')}${deux}`, el('b', { textContent: '—' })]));
    $('#styloEstimation').replaceChildren(temps, ligne(L('Longueur', 'Length'), p ? mm(p.longueur) : '—'), ligne(L('Stylos', 'Pens'), p ? String(p.stylos.length) : '0'));
  }
  // la bande des plateaux, sous la feuille : chacun son image et sa durée ; on y choisit un plateau, on y glisse un objet
  const vignettes = new Map(); // id de plateau → { r : son tracé, c : sa vignette dessinée }
  // la vignette d'un tracé (StyloVignette, chantier C) : cadrée sur le dessin, chaque trait à la couleur et à la largeur
  // de sa pointe ; un plateau vide : la feuille blanche
  function vignette(c, r, sens) {
    const d = Math.max(1, window.devicePixelRatio || 1), b = c.getBoundingClientRect();
    c.width = Math.max(1, Math.round((b.width || 54) * d));
    c.height = Math.max(1, Math.round((b.height || 76) * d));
    const img = StyloVignette.rendre(r ? StyloVignette.depuisPlan(sens, r.plan.stylos) : { orientation: sens, stylos: [] }, c.width, c.height);
    c.getContext('2d').putImageData(new ImageData(img.rgba, img.w, img.h), 0, 0);
  }
  const listePlateaux = $('#styloPlateauxListe');
  // les fondus : à droite s'il reste des cartes après, à gauche s'il y en a avant
  function fondus() {
    const l = listePlateaux;
    l.classList.toggle('fondu-g', l.scrollLeft > 1);
    l.classList.toggle('fondu-d', l.scrollLeft + l.clientWidth < l.scrollWidth - 1);
  }
  listePlateaux.addEventListener('scroll', fondus);
  addEventListener('resize', fondus);
  let plateauVu = null; // la carte choisie est ramenée en vue quand on en choisit une autre (pas à chaque calcul)
  function afficherPlateaux() {
    listePlateaux.replaceChildren(...plateaux.map((p) => {
      const c = el('canvas', { width: 54, height: 76 }), d = el('span', { textContent: '…' }), ici = p.id === plateauId;
      c.setAttribute('aria-hidden', 'true');
      const carte = el('button', { type: 'button', className: 'plateau-carte', title: nomPlateau(p), onclick: () => ouvrirPlateau(p.id) },
        c, el('b', { textContent: etiquettePlateau(p) }), d);
      carte.setAttribute('role', 'listitem');
      carte.setAttribute('aria-current', String(ici));
      cibleDeplacement(carte, p);
      const poser = (r) => {
        d.textContent = r ? duree(r.plan.duree) : L('vide', 'empty');
        requestAnimationFrame(() => {
          // un tracé déjà dessiné (le plateau n'a pas changé) est recopié : 100 plateaux ne se redessinent pas à chaque geste
          const v = vignettes.get(p.id);
          if (v && v.r === r && v.c.width) { [c.width, c.height] = [v.c.width, v.c.height]; c.getContext('2d').drawImage(v.c, 0, 0); }
          else vignette(c, r, ici ? orientation : p.orientation);
          vignettes.set(p.id, { r, c });
          fondus(); // la durée arrivée a pu élargir la carte
        });
      };
      if (ici) poser(resultat);
      else calculDe(p).then((x) => { if (c.isConnected) poser(x.resultat || null); });
      return carte;
    }));
    const l = listePlateaux, c = l.querySelector('[aria-current="true"]'), marge = 40; // hors du fondu
    if (c && plateauVu !== plateauId) {
      plateauVu = plateauId;
      if (c.offsetLeft - marge < l.scrollLeft) l.scrollLeft = c.offsetLeft - marge;
      else if (c.offsetLeft + c.offsetWidth + marge > l.scrollLeft + l.clientWidth) l.scrollLeft = c.offsetLeft + c.offsetWidth + marge - l.clientWidth;
    }
    fondus();
  }

  /* ---------- Aperçu du tracé, en grand au centre (stylo-apercu.js) ---------- */
  const apercu = StyloApercu({
    resultat: () => resultat,
    zone: () => G.zoneDe(margesFeuille),
    mm,
    // les images d'origine sous le tracé, sur la feuille posée (paysage : tournée comme le dessin, contrat §1.2)
    images: () => objets.filter((o) => o.type === 'photo' && !o.cache && imagesDe.get(o.contenu) && formes.get(o.id)).map((o) => {
      const f = formes.get(o.id), posee = orientation === 'paysage' ? [0, -1, 1, 0, 0, G.FEUILLE.h] : [1, 0, 0, 1, 0, 0];
      return { image: imagesDe.get(o.contenu), matrice: G.mul(posee, G.matriceObjet(o)), l: f.l, h: f.h };
    }),
  });
  StyloAtelier.surVue((v) => { if (v === 'apercu') apercu.dessiner(); else { apercu.arreter(); ed.dessiner(); } });
  $('#styloVoirApercu').onclick = () => { StyloAtelier.vue('apercu'); $('#styloApercu').focus(); };

  /* ---------- Envoi : ce plateau ou tous, par la fenêtre d'envoi ; exporter ; tracer encore, tracer le suivant ---------- */
  const nomFichierDe = (p) => { const o = objetsDe(p).find((v) => v.type !== 'texte'); return o ? o.nom.replace(/\.(svg|png|jpe?g)$/i, '') : L('texte', 'text'); };
  const nomFichier = () => nomFichierDe(plateauCourant());
  // le nom d'un plateau à tracer : « <projet> - plateau 2 sur 3 » (tiret long dans un dossier de cet ordinateur)
  function nomEnvoi(p, tiret = '-') {
    const base = projet.nom || nomFichierDe(p), n = plateaux.length, i = plateaux.indexOf(p) + 1;
    return n > 1 ? `${base} ${tiret} ${L(`plateau ${i} sur ${n}`, `plate ${i} of ${n}`)}` : base;
  }
  // le nom sur la clé, comme imprimante.rs (nom_sur) le fera : lettres et chiffres sans accents, - _ .
  // shortcut: sans la coupure de nom_sur (168 caractères en tout sur la clé), à reprendre si un nom aussi long arrive
  const nomSurCle = (nom) => [...`stylo-${nom}`].map((c) => (/[A-Za-z0-9._-]/.test(c) ? c : '_')).join('') + '.gcode';
  const typeStylo = (s) => { const t = PROFILS.find((x) => x[0] === s.profil); return profils.stylo.find((x) => x.id === s.perso)?.nom || (t ? L(t[1], t[2]) : s.profil); };
  // le firmware de l'imprimante reliée doit connaître le mode stylo (l'enregistrement, lui, reste permis) : rend sa
  // version, ou null après avoir dit pourquoi l'envoi est refusé
  async function imprimantePrete(m, b) {
    b.disabled = true;
    dire(m, L('Lecture du firmware de l’imprimante…', 'Reading the printer’s firmware…'));
    let v;
    try { v = (await invoke('imprimante_etat')).version; }
    catch (e) { dire(m, String(e), 'ko'); return null; }
    finally { b.disabled = false; }
    const fw = v.firmware || '?', refus = v.modele && v.modele !== 'coreone' ? 'modele' : G.firmwareStylo(v.firmware);
    const enregistrer = L(' Vous pouvez enregistrer le fichier.', ' You can save the file.');
    if (refus === 'modele') { dire(m, L('Envoi refusé : le tracé au stylo est pour la CORE One seulement.', 'Sending refused: pen drawing is for the CORE One only.'), 'ko'); return null; }
    if (refus === 'pas_od3d') { dire(m, L(`Envoi refusé : le firmware ${fw} n’a pas le mode stylo. Installez le firmware PrintForge OS (onglet Firmware).`,
      `Sending refused: firmware ${fw} has no pen mode. Install the PrintForge OS firmware (Firmware tab).`) + enregistrer, 'ko'); return null; }
    if (refus === 'ancien') { dire(m, L(`Envoi refusé : le firmware ${fw} est trop ancien pour le mode stylo. Installez la dernière version PrintForge OS (onglet Firmware).`,
      `Sending refused: firmware ${fw} is too old for pen mode. Install the latest PrintForge OS version (Firmware tab).`) + enregistrer, 'ko'); return null; }
    dire(m, '');
    return { ...v, essai: refus === 'essai' };
  }
  // La fenêtre d'envoi (plan atelier A2, demande 3) : pour chaque plateau, son image, les stylos à préparer dans l'ordre
  // du tracé (pastille, nom, type), la durée, le nom du fichier ; puis l'imprimante. Rend { lancer }, ou null (Annuler).
  // titre : celui d'une feuille de test (P10), sinon « Envoyer ce plateau » ou « Envoyer n plateaux »
  // avertir : une ligne de plus, en tête (C9 : un firmware qui plafonne les essais rapides)
  function fenetreEnvoi(liste, tous, hote, titre, avertir) {
    const d = $('#styloEnvoi'), toiles = [];
    const infos = (...paires) => el('dl', { className: 'envoi-infos' }, ...paires.flatMap(([a, b]) => [el('dt', { textContent: a }), el('dd', { textContent: b })]));
    const blocs = liste.map(({ p, r, nom }, k) => {
      const c = el('canvas', { width: 110, height: 156 });
      c.setAttribute('aria-hidden', 'true');
      toiles.push([c, r, p.id === plateauId ? orientation : p.orientation]);
      const ul = el('ul', { className: 'envoi-stylos' }, ...r.plan.stylos.map((x, i) =>
        el('li', {}, pastille(x.couleur), el('span', { textContent: `${i + 1}. ${x.nom}` }), el('span', { className: 'muet', textContent: typeStylo(x) }))));
      ul.setAttribute('aria-label', L('Stylos à préparer, dans l’ordre', 'Pens to get ready, in order'));
      return el('div', { className: 'envoi-plateau' + (tous ? ' petit' : '') }, c,
        el('div', {}, ...(tous ? [el('b', { textContent: etiquettePlateau(p) })] : []), ul,
          infos([L('Durée', 'Time'), seance(r, k === 0).join(' ')], [L('Fichier', 'File'), nomSurCle(nom)])));
    });
    const total = liste.reduce((a, x, k) => a + StyloTemps.estimer(x.r.plan, { premier: k === 0, calage: 'capteur' }).total, 0);
    $('#styloEnvoiTitre').textContent = titre || (tous ? L(`Envoyer ${liste.length} plateaux`, `Send ${liste.length} plates`) : L('Envoyer ce plateau', 'Send this plate'));
    // les plateaux vides ne partent pas : dit, pour qu'on ne les cherche pas sur la clé
    const vides = tous ? plateaux.filter((p) => !liste.some((x) => x.p === p)).map(nomPlateau) : [];
    $('#styloEnvoiCorps').replaceChildren(...(avertir ? [el('p', { className: 'alerte', id: 'styloEnvoiFirmware', textContent: avertir })] : []), el('div', { className: 'envoi-liste' }, ...blocs),
      el('p', { className: 'muet petit', textContent: CALAGE }),
      infos(...(tous ? [[L('Durée totale', 'Total time'), `≈ ${StyloTemps.duree(total)}`]] : []), ...(vides.length ? [[L('Vide, pas envoyé', 'Empty, not sent'), vides.join(', ')]] : []),
        [L('Imprimante', 'Printer'), hote || L('l’imprimante reliée', 'the linked printer')]));
    $('#styloEnvoiLancerChamp').hidden = !tous;
    d.showModal();
    for (const [c, r, sens] of toiles) vignette(c, r, sens);
    $('#styloEnvoiConfirmer').focus();
    return new Promise((ok) => {
      const fin = (v) => { d.close(); ok(v); };
      $('#styloEnvoiConfirmer').onclick = () => fin({ lancer: !tous || $('#styloEnvoiLancer').checked });
      $('#styloEnvoiAnnuler').onclick = () => fin(null);
      d.oncancel = (e) => { e.preventDefault(); fin(null); };
    });
  }
  // « Tracer encore » : le dernier fichier envoyé, renvoyé tel quel et lancé (feuille suivante) ; « Tracer le plateau
  // suivant » : le plateau d'après, envoyé et lancé
  let dernier = null, suite = null;
  function apresEnvoi(envoi, p) {
    dernier = { ...envoi, imprimer: true };
    suite = plateaux[plateaux.indexOf(p) + 1]?.id ?? null;
    $('#styloEncore').hidden = false;
    $('#styloSuivant').hidden = suite == null;
  }
  // Des tracés [{ p, r, nom }] par la fenêtre d'envoi, chacun dans son fichier sur la clé de l'imprimante ; le premier part
  // en dernier, lancé si on le demande (un tracé lancé avant la fin des envois les ralentirait). m, b, lancer : le message,
  // le bouton, « Tracer maintenant ». Rend l'envoi du premier, ou null s'il n'est pas parti (m dit s'il est arrivé).
  // rapide : une feuille d'essai de vitesse ou d'accélération ; un firmware sans T187 (ou qu'on ne connaît pas) la plafonne
  // à 150 mm/s : dit en une ligne, jamais bloqué (C9)
  async function envoyerListe(liste, tous, { m, b, lancer, titre, rapide }) {
    const v = await imprimantePrete(m, b);
    if (!v) return null;
    const fw = v.firmware || '?', sans = rapide && G.firmwareRapide(v.firmware);
    const avertir = !rapide || sans === true ? '' : sans === false
      ? L(`Ce firmware (${fw}) plafonne à 150 mm/s : les essais plus rapides n’iront pas plus vite. Il faut ${G.FIRMWARE_RAPIDE} ou plus récent.`,
        `This firmware (${fw}) caps at 150 mm/s: the faster tries will not go faster. You need ${G.FIRMWARE_RAPIDE} or newer.`)
      : L(`Firmware ${fw} : s’il est plus ancien que ${G.FIRMWARE_RAPIDE}, il plafonne à 150 mm/s.`, `Firmware ${fw}: if it is older than ${G.FIRMWARE_RAPIDE}, it caps at 150 mm/s.`);
    const choix = await fenetreEnvoi(liste, tous, v.hostname, titre, avertir);
    if (!choix) return null;
    const [premier, ...autres] = liste;
    for (const [k, x] of autres.entries()) {
      dire(m, L(`Envoi du plateau ${k + 2} sur ${liste.length}…`, `Sending plate ${k + 2} of ${liste.length}…`));
      b.disabled = true;
      try { await invoke('stylo_envoyer', { nom: x.nom, texte: x.r.texte, imprimer: false }); }
      catch (e) { dire(m, String(e), 'ko'); return null; }
      finally { b.disabled = false; }
    }
    const envoi = { nom: premier.nom, texte: premier.r.texte, imprimer: choix.lancer };
    await envoyer(b, m, lancer, 'stylo_envoyer', envoi, choix.lancer);
    if (!m.className.includes('ok')) return envoi;
    if (autres.length) m.textContent = L(`${liste.length} plateaux sont sur l’imprimante. `, `${liste.length} plates are on the printer. `) + m.textContent;
    // version d'essai (compilée hors tag, sans numéro) : envoyée, avec un avertissement
    if (v.essai) m.textContent = L('Version d’essai du firmware : le mode stylo peut manquer. ', 'Test version of the firmware: pen mode may be missing. ') + m.textContent;
    return envoi;
  }
  // Envoyer ce plateau, ou tous
  async function envoyerPlateaux(tous) {
    const m = $('#msgStylo');
    const liste = (await traces(tous ? plateaux : [plateauCourant()])).map((x) => ({ ...x, nom: nomEnvoi(x.p) }));
    if (!liste.length) return dire(m, RIEN, 'ko');
    const envoi = await envoyerListe(liste, tous, { m, b: $('#styloEnvoyer'), lancer: $('#styloLancer') });
    if (envoi && m.className.includes('ok')) apresEnvoi(envoi, liste[0].p);
    else if (!tous && m.className.includes('ko')) proposerConnect(m, envoyerParConnect);
  }
  $('#styloEnvoyerPlateau').onclick = () => envoyerPlateaux(false);
  $('#styloEnvoyerTous').onclick = () => envoyerPlateaux(true);

  /* ---------- « Envoyer par Prusa Connect » (§4.7) : depuis un autre réseau ; c'est Prusa qui chiffre l'envoi ----------
     Le fichier du plateau est enregistré (Téléchargements, montré dans le Finder ou l'Explorateur ; sur Android, là où
     le dialogue « Enregistrer » le met), puis Prusa Connect s'ouvre : on y choisit l'imprimante et ce fichier. */
  async function envoyerParConnect() {
    const m = $('#msgStylo');
    await recalculer();
    if (!resultat) return dire(m, RIEN, 'ko');
    let ou;
    try {
      if (android) {
        const propose = `stylo-${nomEnvoi(plateauCourant(), '—')}.gcode`, chemin = await ouEnregistrer(propose, { name: 'G-code', extensions: ['gcode'] });
        if (!chemin) return;
        await invoke('stylo_enregistrer', { chemin, texte: resultat.texte });
        ou = L(`${cite(propose)} est enregistré là où vous l’avez choisi.`, `${cite(propose)} is saved where you chose.`);
      } else {
        const chemin = await invoke('stylo_connect', { nom: nomEnvoi(plateauCourant()), texte: resultat.texte });
        ou = L(`${cite(nomDe(chemin))} est dans Téléchargements, montré à l’instant.`, `${cite(nomDe(chemin))} is in Downloads, shown just now.`);
      }
    } catch (e) { return dire(m, String(e), 'ko'); }
    await T.opener.openUrl(CONNECT).catch(() => {});
    dire(m, L('Prusa Connect s’ouvre dans le navigateur.', 'Prusa Connect opens in the browser.'), 'ok');
    await question(L('Envoyer par Prusa Connect', 'Send through Prusa Connect'), [`1. ${ou}`, `2. ${CONNECT_ETAPE}`, CONNECT_CHIFFRE].join('\n'),
      [['ok', L('Compris', 'Got it'), true]], 'ok');
  }
  $('#styloEnvoyerConnect').onclick = envoyerParConnect;
  $('#styloEncore').onclick = () => { if (dernier) envoyer($('#styloEncore'), $('#msgStylo'), $('#styloLancer'), 'stylo_envoyer', dernier, true); };
  $('#styloSuivant').onclick = async () => {
    const p = plateaux.find((x) => x.id === suite), m = $('#msgStylo');
    if (!p) return;
    ouvrirPlateau(p.id);
    await recalculer();
    if (!resultat) return dire(m, RIEN, 'ko');
    const envoi = { nom: nomEnvoi(p), texte: resultat.texte, imprimer: true };
    await envoyer($('#styloSuivant'), m, $('#styloLancer'), 'stylo_envoyer', envoi, true);
    if (m.className.includes('ok')) apresEnvoi(envoi, p);
  };
  // Exporter ce plateau : un fichier où l'on veut ; tous : un fichier par plateau, dans un dossier choisi
  async function exporterPlateau() {
    const m = $('#msgStylo');
    await recalculer();
    if (!resultat) return dire(m, RIEN, 'ko');
    const propose = `stylo-${nomEnvoi(plateauCourant(), '—')}.gcode`, chemin = await ouEnregistrer(propose, { name: 'G-code', extensions: ['gcode'] });
    if (!chemin) return;
    try {
      await invoke('stylo_enregistrer', { chemin, texte: resultat.texte });
      const nom = nomEnregistre(chemin, propose);
      dire(m, L(`${cite(nom)} est enregistré. Mettez-le sur la clé USB de l’imprimante, puis lancez-le depuis Imprimer.`,
        `${cite(nom)} is saved. Put it on the printer’s USB drive, then start it from Print.`), 'ok');
    } catch (e) { dire(m, String(e), 'ko'); }
  }
  async function exporterTous() {
    const m = $('#msgStylo'), liste = await traces(plateaux);
    if (!liste.length) return dire(m, RIEN, 'ko');
    if (android) return exporterUnParUn(m, liste);
    const dossier = await T.dialog.open({ directory: true, multiple: false, title: L('Dossier où enregistrer les plateaux', 'Folder to save the plates in') });
    if (!dossier) return;
    const sep = dossier.includes('\\') && !dossier.includes('/') ? '\\' : '/', base = dossier.replace(/[\\/]+$/, '');
    try {
      for (const { p, r } of liste) await invoke('stylo_enregistrer', { chemin: `${base}${sep}${nomEnvoi(p, '—')}.gcode`, texte: r.texte });
      const n = liste.length;
      dire(m, L(`${n > 1 ? `${n} fichiers enregistrés` : '1 fichier enregistré'} dans ${cite(nomDe(base))}. Mettez-les sur la clé USB de l’imprimante.`,
        `${n > 1 ? `${n} files` : '1 file'} saved in ${cite(nomDe(base))}. Put them on the printer’s USB drive.`), 'ok');
    } catch (e) { dire(m, String(e), 'ko'); }
  }
  // Android : pas de choix de dossier ; le dialogue « Enregistrer » pour chaque plateau, jusqu'à ce qu'on renonce
  async function exporterUnParUn(m, liste) {
    let n = 0;
    for (const { p, r } of liste) {
      const chemin = await ouEnregistrer(`${nomEnvoi(p, '—')}.gcode`, { name: 'G-code', extensions: ['gcode'] });
      if (!chemin) break;
      try { await invoke('stylo_enregistrer', { chemin, texte: r.texte }); n++; } catch (e) { return dire(m, String(e), 'ko'); }
    }
    if (n) dire(m, L(`${n > 1 ? `${n} fichiers enregistrés` : '1 fichier enregistré'} sur ${liste.length}. Mettez-les sur la clé USB de l’imprimante.`,
      `${n > 1 ? `${n} files` : '1 file'} saved out of ${liste.length}. Put them on the printer’s USB drive.`), 'ok');
  }
  $('#styloExporterCe').onclick = exporterPlateau;
  $('#styloMenuExporter').onclick = exporterPlateau;
  $('#styloExporterTous').onclick = exporterTous;
  $('#styloMenuExporterTous').onclick = exporterTous;

  /* ---------- Projet : un fichier .pfstylo (version 2 : les plateaux, images comprises) ; menu « Projet ▾ » ---------- */
  const reglagesVue = () => ({ voir: $('#styloVoirImage').checked, trajets: $('#styloTrajets').checked, dessous: $('#styloImageDessous').checked, vitesse: $('#styloVitesse').value });
  // vue : aussi les cases de l'aperçu (pour la sauvegarde, pas pour le fichier)
  function texteProjet(vue = false, nom = projet.nom) {
    rangerPlateau();
    const utiles = [...new Set(tousObjets().map((o) => o.contenu).filter(Boolean))];
    return JSON.stringify({ format: 'pfstylo', version: G.PROJET_VERSION, nom, plateaux, plateau: plateauId, marges: margesFeuille, defauts: defautsObjets, suivant,
      contenus: Object.fromEntries(utiles.map((c) => [c, contenus.get(c)])), ...(vue && { reglages: reglagesVue() }) });
  }
  // Un projet vérifié (G.lireProjet) devient l'état de l'onglet ; ses images sont décodées puis converties. Les valeurs
  // sont reprises telles quelles : il se rouvre à l'identique, même si un profil a changé ou n'est plus là.
  function charger(p) {
    oublierEssai();
    margesFeuille = G.marges(p.marges);
    defautsObjets = p.defauts;
    // seulement des contenus bien formés : un SVG en texte, une image en data:image (son fichier d'origine aussi, s'il y est)
    const bon = (c) => c && ((c.type === 'svg' && typeof c.source === 'string') || (c.type === 'photo' && /^data:image\/(png|jpeg);base64,/.test(c.donnees))
      || (c.type === '3d' && typeof c.nom === 'string' && (c.donnees == null || /^data:[\w./+-]*;base64,/.test(c.donnees))));
    const origine = (c) => (c.type === 'photo' && c.origine != null && !/^data:image\/[\w.+-]+;base64,/.test(c.origine) ? { ...c, origine: undefined } : c);
    for (const [id, c] of Object.entries(p.contenus)) if (bon(c)) contenus.set(id, origine(c));
    for (const o of tousObjets()) envoyerForme(o.id, null);
    formes.clear();
    clesFormes.clear();
    calcules.clear();
    plateaux = p.plateaux.map((q) => {
      // avant le §10 : pas de « trace » ; stylo levé et pose étaient à chaque stylo (le premier les donne), la précision à part
      const s0 = q.stylos[0], avant = { allure: s0.trajet === 80 && s0.z === 8 ? 'soigne' : 'normal', trajet: s0.trajet, z: s0.z, precision: q.reglages?.precision };
      const t = { ...G.reglagesTrace(q.trace || avant), ...(typeof q.trace?.perso === 'string' && { perso: q.trace.perso }) };
      const lesStylos = q.stylos.map((x) => {
        const type = G.PROFILS[x.profil] && x.profil !== 'personnalise' ? x.profil : 'feutre_fin'; // « Personnalisé » n'est plus : un Feutre fin modifié
        const [p0, p1] = G.BORNES.pression, v = { ...G.reglages({ ...x, profil: type }), pression: Math.round(Math.min(p1, Math.max(p0, Number(x.pression) || G.PRESSIONS[type]))) };
        // les ronds (chantier G) : ceux du stylo, bornés, sinon ceux de son type (un projet d'avant n'en a pas)
        return { id: x.id, nom: x.nom, couleur: x.couleur.toUpperCase(), profil: type, ...(typeof x.perso === 'string' && { perso: x.perso }),
          ...valeursPropres({ ...StyloTemps.valeurs({ ...x, profil: type }), ...v }) };
      });
      return { id: q.id, nom: q.nom, orientation: q.orientation, trace: t, stylos: lesStylos, objets: q.objets.filter((o) => ['texte', 'forme', 'icone', 'remplissage', 'gomme', 'main'].includes(o.type) || bon(contenus.get(o.contenu))),
        attribution: Object.fromEntries(Object.entries(q.attribution).map(([c, id]) => [c, Number(id)])) };
    });
    chargerPlateau(plateaux.find((q) => q.id === p.plateau) || plateaux[0]);
    choisi = null;
    suivant = Math.max(suivant, Number(p.suivant) || 0, ...plateaux.flatMap((q) => [q.id, ...q.stylos.map((x) => x.id), ...q.objets.map((o) => o.id)]));
    for (const c of new Set(tousObjets().map((o) => o.contenu))) if (c && contenus.get(c).type === 'photo') chargerPhoto(c); else if (c && contenus.get(c).type === '3d') chargerModele(c);
  }
  // l'état de la page (cases de l'aperçu ; nom, fichier et « modifié » du projet) repris d'une sauvegarde
  function reprendre(p, etat = {}) {
    charger(p);
    const r = p.reglages || {};
    $('#styloVoirImage').checked = !!r.voir;
    $('#styloTrajets').checked = r.trajets !== false;
    $('#styloImageDessous').checked = !!r.dessous;
    if (r.vitesse) $('#styloVitesse').value = r.vitesse;
    projet = { nom: String(etat.nom || ''), chemin: typeof etat.chemin === 'string' ? etat.chemin : null, modifie: !!etat.modifie, id: typeof etat.id === 'string' ? etat.id : idProjet() };
  }

  /* ---------- Sauvegarde dans le dossier de l'application (stylo.rs), comme les « backup_projects » de PrusaSlicer ---------- */
  // quelques secondes après chaque changement, avant un changement de langue (qui recharge la page), après un enregistrement
  let minuteur = 0;
  function sauver() { clearTimeout(minuteur); minuteur = setTimeout(ecrireSauvegarde, 3000); }
  function ecrireSauvegarde() {
    clearTimeout(minuteur);
    return invoke('stylo_sauvegarde_ecrire', { texte: texteProjet(true), etat: { nom: projet.nom, chemin: projet.chemin, modifie: projet.modifie, id: projet.id } })
      .catch((e) => dire($('#msgDessin'), String(e), 'ko'));
  }
  globalThis.avantRechargement = () => { sessionStorage.setItem('pf-stylo-recharge', pagesVues() && pageOuverte === 'trousse' ? 'trousse' : '1'); return ecrireSauvegarde(); };
  // Android, Retour sans rien d'ouvert : l'application se ferme ; au lancement suivant, « Reprendre le projet ? »
  globalThis.avantFermeture = ecrireSauvegarde;
  // 0.1.16 et avant : le projet était gardé dans la page (« pf-stylo-projet », chaque image à part dans « pf-stylo-c-… ») ;
  // repris une fois dans la sauvegarde, puis effacé (localStorage ne garde plus que les petites préférences)
  const CLE_PROJET = 'pf-stylo-projet', PREFIXE = 'pf-stylo-c-';
  function relireAncien() {
    try {
      const brut = JSON.parse(memoire.lire(CLE_PROJET));
      if (!brut) return null;
      for (const o of brut.objets || []) if (o.contenu && !brut.contenus[o.contenu]) brut.contenus[o.contenu] = JSON.parse(memoire.lire(PREFIXE + o.contenu) || 'null');
      return brut;
    } catch { return null; } // illisible : on repart de zéro
  }
  function oublierAncien() {
    try { for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k === CLE_PROJET || k.startsWith(PREFIXE)) localStorage.removeItem(k); } }
    catch { /* rien à ranger */ }
  }

  /* ---------- Une question : « Enregistrer / Ne pas enregistrer / Annuler », « Reprendre ? » ---------- */
  // boutons : [[valeur, texte, principal]] ; echap : la valeur rendue par Échap (sans elle, Échap ne fait rien)
  function question(titre, texte, boutons, echap, champ) {
    const d = $('#styloQuestion');
    if (d.open) return Promise.resolve(null);
    $('#styloQuestionTitre').textContent = titre;
    $('#styloQuestionTexte').textContent = texte;
    if (champ) { $('#styloQuestionTexte').append(champ); champ.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); d.querySelector('.principal')?.click(); } }; }
    return new Promise((ok) => {
      const fin = (v) => { d.close(); ok(v); };
      $('#styloQuestionBoutons').replaceChildren(...boutons.map(([v, t, principal]) => el('button', { type: 'button', className: 'bouton' + (principal ? ' principal' : ''), textContent: t, onclick: () => fin(v) })));
      d.oncancel = (e) => { e.preventDefault(); if (echap !== undefined) fin(echap); };
      d.showModal();
      (champ || d.querySelector('.principal'))?.focus();
    });
  }
  // Avant de perdre des changements (Nouveau, Ouvrir, fermeture de la fenêtre) : vrai si l'on peut continuer
  async function garderChangements() {
    if (!projet.modifie) return true;
    const r = await question(L('Enregistrer les changements ?', 'Save the changes?'),
      L(`${cite(nomProjet())} a des changements qui ne sont pas enregistrés.`, `${cite(nomProjet())} has changes that are not saved.`),
      [['oui', L('Enregistrer', 'Save'), true], ['non', L('Ne pas enregistrer', 'Don’t save')], [null, L('Annuler', 'Cancel')]], null);
    if (r === 'oui') return enregistrerProjet(false);
    return r === 'non';
  }

  /* ---------- Nouveau, Ouvrir, Récents, Enregistrer ---------- */
  // Enregistrer : dans son fichier s'il en a un, sinon comme « Enregistrer sous… » ; vrai une fois enregistré
  async function enregistrerProjet(sous) {
    const m = $('#msgDessin');
    const chemin = !sous && projet.chemin ? projet.chemin
      : android ? await cheminDansAppli(projet.nom || nomFichier())
      : await T.dialog.save({ defaultPath: `${projet.nom || nomFichier()}.pfstylo`, filters: [{ name: L('Projet de tracé', 'Drawing project'), extensions: ['pfstylo'] }] });
    if (!chemin) return false;
    try {
      const ecrit = (await invoke('stylo_projet_enregistrer', { chemin, texte: texteProjet(false, nomDe(chemin).replace(/\.pfstylo$/i, '')) })) || chemin;
      projet = { ...projet, nom: nomDe(ecrit).replace(/\.pfstylo$/i, ''), chemin: ecrit, modifie: false };
      marquer(false);
      ajouterRecent(ecrit);
      await ecrireSauvegarde();
      dire(m, L(`${cite(nomDe(ecrit))} est enregistré.`, `${cite(nomDe(ecrit))} is saved.`), 'ok');
      return true;
    } catch (e) { dire(m, String(e), 'ko'); return false; }
  }
  // Android : les projets sont gardés dans l'application (« Mes projets ») ; leur nom est demandé ici, pas de dossier
  async function cheminDansAppli(defaut) {
    const { dossier, projets } = await invoke('stylo_projets');
    const champ = el('input', { type: 'text', value: defaut, maxLength: 60, autocomplete: 'off' });
    champ.setAttribute('aria-label', L('Nom du projet', 'Project name'));
    const r = await question(L('Enregistrer le projet', 'Save the project'), L('Il est gardé dans PrintForge, dans « Mes projets » (menu du projet).', 'It is kept in PrintForge, in “My projects” (project menu).'),
      [['oui', L('Enregistrer', 'Save'), true], [null, L('Annuler', 'Cancel')]], null, champ);
    const nom = champ.value.trim().replace(/[\\/:*?"<>|]/g, '_');
    if (r !== 'oui' || !nom) return null;
    const chemin = `${dossier}/${nom}.pfstylo`;
    if (chemin !== projet.chemin && projets.includes(chemin) && !(await T.dialog.ask(L(`Un projet ${cite(nom)} existe déjà. Le remplacer ?`, `A project ${cite(nom)} already exists. Replace it?`),
      { title: 'OneDrop PrintForge', kind: 'warning', okLabel: L('Remplacer', 'Replace'), cancelLabel: L('Annuler', 'Cancel') }))) return null;
    return chemin;
  }
  // Android : une copie du projet hors de l'application (Téléchargements, Drive…), pour un autre appareil
  async function exporterProjet() {
    const propose = `${nomProjet()}.pfstylo`, chemin = await ouEnregistrer(propose, { name: L('Projet de tracé', 'Drawing project'), extensions: ['pfstylo'] });
    if (!chemin) return;
    try {
      await invoke('stylo_projet_enregistrer', { chemin, texte: texteProjet(false) });
      dire($('#msgDessin'), L(`${cite(nomEnregistre(chemin, propose))} est exporté.`, `${cite(nomEnregistre(chemin, propose))} is exported.`), 'ok');
    } catch (e) { dire($('#msgDessin'), String(e), 'ko'); }
  }
  $('#styloProjetExporter').onclick = exporterProjet;
  $('#styloProjetExporter').hidden = !android; // sur ordinateur, « Enregistrer sous… » choisit déjà l'endroit
  $('#styloProjetEnregistrer').onclick = () => enregistrerProjet(false);
  $('#styloProjetEnregistrerSous').onclick = () => enregistrerProjet(true);
  // Nouveau : un plateau vide, un stylo noir, le tracé d'origine ; « Annuler » rend le projet d'avant
  async function nouveauProjet() {
    if (!(await garderChangements())) return;
    const avantProjet = { ...projet };
    noter();
    for (const o of tousObjets()) envoyerForme(o.id, null);
    formes.clear();
    clesFormes.clear();
    attribution.clear();
    calcules.clear();
    choisi = null;
    orientation = 'portrait';
    stylos = [];
    stylos.push(nouveauStylo('000000'));
    trace = G.profilTrace('normal');
    objets = [];
    margesFeuille = { ...G.MARGES };
    defautsObjets = {};
    plateaux = [{ id: nouvelId(), nom: '', orientation, stylos, trace, objets, attribution: {} }];
    plateauId = plateaux[0].id;
    projet = { nom: '', chemin: null, modifie: false, id: idProjet() };
    oublierEssai();
    marquer(false);
    toutAfficher();
    direAvecAnnuler($('#msgDessin'), L('Nouveau projet.', 'New project.'), () => { annuler(); projet = avantProjet; marquer(projet.modifie); });
  }
  $('#styloProjetNouveau').onclick = nouveauProjet;
  // Ouvrir : par le dialogue du système (le chemin est gardé : « Enregistrer » y réécrit, il entre dans les récents)
  async function ouvrirProjet() {
    if (android) { const f = await choisirFichier(); if (f) await ouvrirFichier(f); return; } // venu d'ailleurs : « Enregistrer » le gardera dans l'application
    const chemin = await T.dialog.open({ multiple: false, directory: false, filters: [{ name: L('Projet de tracé', 'Drawing project'), extensions: ['pfstylo'] }] });
    if (chemin) await ouvrirChemin(chemin);
  }
  $('#styloProjetOuvrir').onclick = ouvrirProjet;
  async function ouvrirChemin(chemin) {
    if (vueStylo.hidden) ouvrir('stylo');
    if (!(await garderChangements())) return;
    let texte;
    try { texte = await invoke('stylo_projet_lire', { chemin }); }
    catch (e) { return dire($('#msgDessin'), String(e), 'ko'); }
    ouvrirTexte(texte, nomDe(chemin), chemin);
  }
  // chemin : null pour un projet glissé sur la fenêtre (la page n'en voit pas le chemin : « Enregistrer » le demandera)
  function ouvrirTexte(texte, nom, chemin) {
    const m = $('#msgDessin');
    let p;
    try { p = G.lireProjet(texte); }
    catch (e) {
      return dire(m, e.message === 'version' ? L(`${cite(nom)} vient d’une version plus récente de PrintForge : mettez l’application à jour.`, `${cite(nom)} comes from a newer PrintForge: update the app.`)
        : L(`${cite(nom)} n’est pas un projet lisible.`, `${cite(nom)} is not a readable project.`), 'ko');
    }
    noter();
    charger(p);
    projet = { nom: nom.replace(/\.pfstylo$/i, ''), chemin, modifie: false, id: idProjet() };
    marquer(false);
    if (chemin) ajouterRecent(chemin);
    assurerFormes();
    toutAfficher();
    ecrireSauvegarde();
    dire(m, L(`${cite(nom)} est ouvert.`, `${cite(nom)} is open.`), 'ok');
  }
  // Récents : les 10 derniers projets ouverts ou enregistrés ; un fichier disparu est grisé
  const CLE_RECENTS = 'pf-stylo-recents';
  function lireRecents() {
    try { const l = JSON.parse(memoire.lire(CLE_RECENTS)); return Array.isArray(l) ? l.filter((c) => typeof c === 'string').slice(0, 10) : []; } catch { return []; }
  }
  const ajouterRecent = (chemin) => memoire.ecrire(CLE_RECENTS, JSON.stringify([chemin, ...lireRecents().filter((c) => c !== chemin)].slice(0, 10)));
  async function afficherRecents() {
    const liste = android ? ((await invoke('stylo_projets').catch(() => null))?.projets || []) : lireRecents(), dossier = (c) => c.slice(0, Math.max(c.lastIndexOf('/'), c.lastIndexOf('\\')));
    const boutons = liste.map((c) => {
      const b = el('button', { type: 'button', title: c, onclick: () => ouvrirChemin(c) }, icone('projet'), el('span', { textContent: nomDe(c).replace(/\.pfstylo$/i, '') }),
        el('span', { className: 'chemin', textContent: dossier(c) }));
      b.setAttribute('role', 'menuitem');
      return b;
    });
    $('#styloRecents').replaceChildren(...(liste.length ? [el('div', { className: 'titre', textContent: android ? L('Mes projets', 'My projects') : L('Récents', 'Recent') }), ...boutons] : []));
    let existe = [];
    try { existe = (await invoke('stylo_fichiers_existent', { chemins: liste })) || []; } catch { /* laissés tels quels */ }
    boutons.forEach((b, i) => { if (existe[i] === false) { b.disabled = true; b.title = L(`Introuvable : ${liste[i]}`, `Not found: ${liste[i]}`); } });
  }
  $('#styloMenuProjet').addEventListener('click', afficherRecents);

  /* ---------- « Ouvrir avec PrintForge », un projet glissé sur la fenêtre, la fenêtre qui se ferme ---------- */
  async function ouvrirConfies() {
    let liste = [];
    try { liste = (await invoke('stylo_a_ouvrir')) || []; } catch { return; }
    if (liste.length) await ouvrirChemin(liste[liste.length - 1]); // un projet à la fois : le dernier confié
  }
  document.addEventListener('dragover', (e) => { if (fichiers(e)) e.preventDefault(); });
  document.addEventListener('drop', async (e) => {
    const f = e.dataTransfer?.files?.[0];
    if (!f || !/\.pfstylo$/i.test(f.name)) return;
    e.preventDefault();
    $('#styloPlan').classList.remove('survol');
    ouvrirFichier(f);
  });
  async function ouvrirFichier(f) {
    if (vueStylo.hidden) ouvrir('stylo');
    if (f.size > 60e6) return dire($('#msgDessin'), L('Projet trop gros : 60 Mo au plus.', 'Project too big: 60 MB at most.'), 'ko');
    if (await garderChangements()) ouvrirTexte(await f.text(), f.name, null);
  }
  // la fenêtre se ferme (ou l'application quitte) avec des changements : stylo.rs l'a retenue, la page demande. Elle dit
  // tout de suite qu'elle pose la question (sinon, au bout de 3 s, stylo.rs ferme quand même), puis « Annuler » s'il le faut.
  async function fermer() {
    if (vueStylo.hidden) ouvrir('stylo');
    invoke('stylo_fermeture_question', { ouverte: true }).catch(() => {});
    if (!(await garderChangements())) {
      // une autre question déjà ouverte : rien n'est annulé, une deuxième demande fermera
      if (!$('#styloQuestion').open) invoke('stylo_fermeture_question', { ouverte: false }).catch(() => {});
      return;
    }
    clearTimeout(minuteur);
    if (projet.modifie) { await invoke('stylo_sauvegarde_effacer').catch(() => {}); oublierEssai(); } // « Ne pas enregistrer » : rien à reprendre, test en cours compris
    await invoke('stylo_fermer');
  }

  /* ---------- Au lancement ---------- */
  // la sauvegarde est reprise en silence (même projet qu'à la fermeture, ou changement de langue) ; après un arrêt sans
  // fermeture (plantage, coupure) avec des changements pas enregistrés : « Reprendre le projet non enregistré ? »
  async function demarrer() {
    boutonsHistorique();
    marquer(false);
    toutAfficher();
    const recharge = sessionStorage.getItem('pf-stylo-recharge');
    sessionStorage.removeItem('pf-stylo-recharge');
    let s = null, p = null, etat = {};
    try { s = await invoke('stylo_sauvegarde_lire'); } catch { s = null; }
    // relue une 2e fois si le moteur s'est arrêté (il repart à neuf) : la sauvegarde ne se perd pas pour cela
    for (let essai = 0; s && !p && essai < 2; essai++) { try { p = G.lireProjet(s.texte); etat = s.etat || {}; } catch { p = null; } }
    const ancien = !p && relireAncien();
    if (ancien) { try { p = G.lireProjet(ancien); etat = ancien.projet || {}; p.reglages = ancien.reglages; } catch { p = null; } }
    if (p && !recharge && etat.modifie && etat.propre === false) {
      const r = await question(L('Reprendre le projet non enregistré ?', 'Resume the unsaved project?'),
        L(`PrintForge s’est arrêté avant que ${cite(etat.nom || L('Sans titre', 'Untitled'))} soit enregistré.`, `PrintForge stopped before ${cite(etat.nom || 'Untitled')} was saved.`),
        [['oui', L('Reprendre', 'Resume'), true], ['non', L('Ne pas reprendre', 'Don’t resume')]], 'oui');
      if (r !== 'oui') { p = null; invoke('stylo_sauvegarde_effacer').catch(() => {}); }
    }
    if (p) {
      reprendre(p, etat);
      assurerFormes();
      marquer(projet.modifie);
      toutAfficher();
    }
    if (ancien) { await ecrireSauvegarde(); oublierAncien(); }
    reprendreEssai(recharge);
    T.event?.listen('stylo:ouvrir', ouvrirConfies);
    T.event?.listen('stylo:fermeture', fermer);
    await ouvrirConfies();
  }
  demarrer();
})();
