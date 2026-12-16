/* L'atelier de l'onglet Stylo (plan « atelier » A1) : ce qui tient à la mise en page et ne connaît pas le projet.
   - les icônes des boutons (attribut data-icone), dessinées ici, sans marque ni logo ;
   - les menus : un bouton aria-haspopup="menu" ouvre son menu (aria-controls) ; Échap le ferme, les flèches y circulent ;
   - les poignées entre la vue et les panneaux : glisser, double-clic (largeur d'origine), flèches au clavier ; de 220 px à
     45 % de la fenêtre ; largeurs et replis gardés (« pf-stylo-largeurs ») ; sous 1 000 px (pliant ouvert, petite
     tablette), la scène se replie d'elle-même et passe par-dessus la feuille quand on la déplie ;
   - sous 600 px (téléphone, pliant fermé) : la scène et les réglages en tiroirs du bas (tiroir(nom)), ouverts par les
     deux boutons sous la feuille ;
   - la bascule Préparer | Aperçu, et Tab quand le focus est sur la feuille ou sur le tracé (comme PrusaSlicer).
   Page seulement (DOM). Utilise $ et memoire de app.js. */
globalThis.StyloAtelier = (() => {
  const ICONES = {
    projet: '<path d="M3 6h6l2 2h10v11H3z"/>',
    nouveau: '<path d="M6 3h8l4 4v14H6zM14 3v4h4M12 11v6M9 14h6"/>',
    enregistrer: '<path d="M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6"/>',
    exporter: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    annuler: '<path d="M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-4"/>',
    retablir: '<path d="M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h4"/>',
    ajouter: '<path d="M12 5v14M5 12h14"/>',
    image: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 16l5-5 4 4 3-3 6 6"/><circle cx="16" cy="9" r="1.5"/>',
    texte: '<path d="M5 7V4h14v3M12 4v16M9 20h6"/>',
    svg: '<path d="M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3"/>',
    photo: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 16l5-5 4 4 3-3 6 6"/><circle cx="16" cy="9" r="1.5"/>',
    dupliquer: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/>',
    supprimer: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    centrer: '<circle cx="12" cy="12" r="3"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
    preparer: '<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>',
    apercu: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    reglages: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
    'chevron-g': '<path d="M15 6l-6 6 6 6"/>',
    'chevron-d': '<path d="M9 6l6 6-6 6"/>',
    menu: '<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
    oeil: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3" fill="currentColor"/>',
    'oeil-ferme': '<path d="M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3.2 3.8M6.2 7.6C3.6 9.5 2 12 2 12s4 6 10 6a9.6 9.6 0 0 0 4.2-1"/>',
    cadenas: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    'cadenas-ouvert': '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/>',
    plateau: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8"/>',
    envoyer: '<path d="M12 19V5M5 12l7-7 7 7"/>',
    lire: '<path d="M7 4l13 8-13 8z" fill="currentColor"/>',
    pause: '<path d="M7 4h4v16H7zM13 4h4v16h-4z" fill="currentColor"/>',
    trier: '<path d="M4 6h16M7 12h10M10 18h4"/>',
    renommer: '<path d="M4 20h4L18 10l-4-4L4 16zM14 6l4 4"/>',
    monter: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    descendre: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    retirer: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    retour: '<path d="M9 5L4 10l5 5M4 10h11a5 5 0 0 1 0 10h-4"/>',
    // §4.6 : les onglets en barre du bas (téléphone)
    'onglet-imprimante': '<rect x="6" y="3" width="12" height="6" rx="1"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 17v4h10v-4M17 13h1"/>',
    'onglet-firmware': '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
    'onglet-themes': '<path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-1 2-2s-1-1.6-1-2.6 1-1.4 2-1.4h2a4 4 0 0 0 4-4c0-4.4-4-8-9-8z"/><circle cx="7.5" cy="11" r="1.3"/><circle cx="10.5" cy="7" r="1.3"/><circle cx="15.5" cy="7.5" r="1.3"/>',
    // A3 : les pages de réglages
    etoile: '<path d="M12 3l2.7 5.6 6.1.8-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1-4.4-4.3 6.1-.8z"/>',
    'etoile-pleine': '<path d="M12 3l2.7 5.6 6.1.8-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1-4.4-4.3 6.1-.8z" fill="currentColor"/>',
    chercher: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
    fermer: '<path d="M6 6l12 12M18 6L6 18"/>',
    trace: '<path d="M3 17c3-8 6-8 8-3s5 5 10-6"/>',
    stylo: '<path d="M4 20l2-6L16 4l4 4-10 10zM14 6l4 4"/>',
    vitesse: '<path d="M4 17a8 8 0 1 1 16 0"/><path d="M12 17l4-5"/>',
    chemin: '<circle cx="5" cy="18" r="2"/><circle cx="19" cy="6" r="2"/><path d="M7 18h6a3 3 0 0 0 0-6h-2a3 3 0 0 1 0-6h6"/>',
    courbe: '<path d="M4 18C4 8 20 16 20 6"/><circle cx="4" cy="18" r="1.5"/><circle cx="20" cy="6" r="1.5"/>',
    couleurs: '<circle cx="9" cy="9" r="5"/><circle cx="15" cy="9" r="5"/><circle cx="12" cy="15" r="5"/>',
    cube: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>',
    trousse: '<rect x="3" y="8" width="18" height="11" rx="2"/><path d="M9 8V6a3 3 0 0 1 6 0v2M3 13h18"/>',
    pointe: '<path d="M12 21l-4-7V4h8v10zM8 14h8"/>',
    marges: '<rect x="4" y="3" width="16" height="18" rx="2"/><rect x="8" y="7" width="8" height="10"/>',
    // A4 : les nouveaux types d'objet
    forme: '<circle cx="9" cy="9" r="5"/><rect x="11" y="11" width="9" height="9" rx="1"/>',
    icone: '<path d="M12 3l2.7 5.6 6.1.8-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1-4.4-4.3 6.1-.8z"/>',
    '3d': '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>',
    // A5 : les outils de peinture, Miroir, Aligner, Répartir, Grouper ; les objets qu'ils créent
    selection: '<path d="M5 3l14 8-6 1.5L10 19z"/>',
    remplir: '<path d="M4 12l7-7 8 8-7 7zM11 5l-2-2M19 13c1 2 2 3.2 2 4.3a2 2 0 0 1-4 0c0-1.1 1-2.3 2-4.3z"/>',
    pinceau: '<path d="M14 4l6 6-8 8-4-4zM8 14c-3 0-4 2-4 6 4 0 6-1 6-4"/>',
    gomme: '<path d="M8 20h12M5 15l8-8 6 6-7 7H9z"/><path d="M9 11l6 6"/>',
    crayon: '<path d="M4 20l2-6L16 4l4 4-10 10zM14 6l4 4"/>',
    remplissage: '<path d="M4 12l7-7 8 8-7 7zM11 5l-2-2M19 13c1 2 2 3.2 2 4.3a2 2 0 0 1-4 0c0-1.1 1-2.3 2-4.3z"/>',
    main: '<path d="M3 17c3-1 4-6 6-6s1 5 3 5 3-8 5-8 2 4 4 4"/>',
    'miroir-h': '<path d="M12 3v18M9 7L4 12l5 5zM15 7l5 5-5 5z"/>',
    'miroir-v': '<path d="M3 12h18M7 9l5-5 5 5zM7 15l5 5 5-5z"/>',
    'aligner-g': '<path d="M4 3v18M8 7h10v4H8zM8 14h6v4H8z"/>',
    'aligner-cx': '<path d="M12 3v18M6 7h12v4H6zM8 14h8v4H8z"/>',
    'aligner-d': '<path d="M20 3v18M6 7h10v4H6zM10 14h6v4h-6z"/>',
    'aligner-h': '<path d="M3 4h18M7 8h4v10H7zM14 8h4v6h-4z"/>',
    'aligner-cy': '<path d="M3 12h18M7 6h4v12H7zM14 8h4v8h-4z"/>',
    'aligner-b': '<path d="M3 20h18M7 6h4v10H7zM14 10h4v6h-4z"/>',
    'repartir-x': '<path d="M3 4v16M21 4v16M8 8h3v8H8zM14 8h3v8h-3z"/>',
    'repartir-y': '<path d="M4 3h16M4 21h16M8 8h8v3H8zM8 14h8v3H8z"/>',
    grouper: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 7h5v5H7zM12 12h5v5h-5z"/>',
    degrouper: '<path d="M4 4h7v7H4zM13 13h7v7h-7z"/>',
    // P10 : les feuilles de test d'un stylo (pointe : un carré rempli ; appui : des traits de plus en plus gras ; vitesse :
    // de longs traits l'un sous l'autre ; accélération : un zigzag ; écriture : une petite et une grande lettre)
    'test-largeur': '<rect x="4" y="4" width="16" height="16" rx="1"/><path d="M4 9l5-5M4 14l10-10M4 19l15-15M9 20l11-11M14 20l6-6"/>',
    'test-appui': '<path d="M4 6h16" stroke-width="1"/><path d="M4 12h16" stroke-width="2.5"/><path d="M4 18.5h16" stroke-width="4"/>',
    'test-vitesse': '<path d="M3 6h18M7 12h14M11 18h10"/>',
    'test-acceleration': '<path d="M3 17l3-10 3 10 3-10 3 10 3-10 3 10"/>',
    // 3.2 : la 2e feuille du réglage complet (ronds : une spirale ; attente : une goutte au départ d'un trait ; levée : de
    // petits traits et une flèche vers le haut)
    'test-courbe': '<path d="M12 12.5a1.5 1.5 0 1 1 1.5-1.5 3.5 3.5 0 1 1-3.5-3.5 6 6 0 1 1-6 6"/>',
    'test-attente': '<circle cx="6" cy="12" r="3" fill="currentColor"/><path d="M9 12h12"/>',
    'test-levee': '<path d="M5 21v-7M12 21v-7M19 21v-7M8 7l4-4 4 4M12 3v8"/>',
    // 3.1 : un feutre (corps large, pointe biseautée) pour « Ajouter un stylo » ; le stylo bille garde l'icône « stylo »
    feutre: '<path d="M14 3l7 7-8 8-7-7zM6 11l-3 7 3 3 7-3"/>',
    'test-ecriture': '<path d="M2 20l3-8 3 8M3.2 17h3.6M10 20l5-14 5 14M11.8 15h6.4"/>',
  };
  /** Une icône (24 × 24, trait de 2), décorative : le libellé est à côté. */
  function icone(nom) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '2');
    s.setAttribute('stroke-linecap', 'round');
    s.setAttribute('stroke-linejoin', 'round');
    s.classList.add('ic');
    s.innerHTML = ICONES[nom] || ''; // chemins fixes, écrits ici
    return s;
  }
  function iconer(racine = document) {
    for (const b of racine.querySelectorAll('[data-icone]')) if (!b.querySelector(':scope > svg.ic')) b.prepend(icone(b.dataset.icone));
  }

  /* ---------- Menus ---------- */
  const elements = (menu) => [...menu.querySelectorAll('[role="menuitem"]')].filter((b) => !b.disabled && !b.hidden);
  function fermerMenus(sauf = null) {
    for (const b of document.querySelectorAll('[aria-haspopup="menu"][aria-expanded="true"]')) {
      if (b === sauf) continue;
      b.setAttribute('aria-expanded', 'false');
      document.getElementById(b.getAttribute('aria-controls')).hidden = true;
    }
  }
  // Un menu se pose sous son bouton (au-dessus s'il n'y a pas la place), toujours dans la fenêtre : en position fixe, il
  // n'est pas coupé par un panneau qui défile
  function placer(bouton, menu) {
    const b = bouton.getBoundingClientRect(), m = menu.getBoundingClientRect();
    const gauche = menu.classList.contains('a-droite') ? b.right - m.width : b.left;
    let haut = b.bottom + 4;
    if (haut + m.height > innerHeight - 4 && b.top - m.height - 4 > 4) haut = b.top - m.height - 4;
    menu.style.left = `${Math.max(4, Math.min(gauche, innerWidth - m.width - 4))}px`;
    menu.style.top = `${Math.max(4, haut)}px`;
  }
  // en : le point (pixels CSS) où poser le menu, au lieu de sous son bouton (appui long sur la feuille, §4.6)
  function ouvrirMenu(bouton, focus = true, en = null) {
    fermerMenus(bouton);
    const menu = document.getElementById(bouton.getAttribute('aria-controls'));
    bouton.setAttribute('aria-expanded', 'true');
    menu.hidden = false;
    // posé au doigt : sorti de son panneau (sur téléphone, un tiroir fermé, déplacé par transform, le cacherait)
    if (en) { document.body.append(menu); const m = menu.getBoundingClientRect(); menu.style.left = `${Math.max(4, Math.min(en[0], innerWidth - m.width - 4))}px`; menu.style.top = `${Math.max(4, Math.min(en[1], innerHeight - m.height - 4))}px`; }
    else placer(bouton, menu);
    bouton.dispatchEvent(new CustomEvent('menu-ouvert'));
    if (focus) elements(menu)[0]?.focus();
  }
  document.addEventListener('click', (e) => {
    const bouton = e.target.closest('[aria-haspopup="menu"]');
    if (bouton) {
      if (bouton.getAttribute('aria-expanded') === 'true') fermerMenus();
      else ouvrirMenu(bouton, e.detail === 0); // au clavier, le focus va au premier élément
      return;
    }
    // un choix dans un menu le ferme ; un clic ailleurs aussi
    if (!e.target.closest('[role="menu"]') || e.target.closest('[role="menuitem"]')) fermerMenus();
  });
  document.addEventListener('keydown', (e) => {
    const ouvert = document.querySelector('[aria-haspopup="menu"][aria-expanded="true"]');
    // Échap ferme d'abord un menu ouvert, où que soit le focus (ouvert à la souris, il reste sur le bouton) : pas aussi
    // l'« Échap » de la feuille, qui défait le choix de l'objet
    if (e.key === 'Escape' && ouvert) { e.preventDefault(); e.stopImmediatePropagation(); fermerMenus(); ouvert.focus(); return; }
    const menu = e.target.closest('[role="menu"]');
    if (!menu) return;
    const liste = elements(menu), i = liste.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); liste[(i + (e.key === 'ArrowDown' ? 1 : -1) + liste.length) % liste.length]?.focus(); }
    else if (e.key === 'Tab') fermerMenus();
  });
  // ce qui bouge sous un menu ouvert le ferme (il resterait posé au mauvais endroit) ; sauf la barre d'outils qui défile
  // sur téléphone (le bouton touché y est ramené en vue) : le menu suit son bouton
  addEventListener('scroll', (e) => {
    for (const b of document.querySelectorAll('[aria-haspopup="menu"][aria-expanded="true"]')) {
      if (e.target.classList?.contains('atelier-haut') && e.target.contains(b)) placer(b, document.getElementById(b.getAttribute('aria-controls')));
      else if (e.target === document || e.target.contains?.(b)) fermerMenus();
    }
  }, true);
  addEventListener('resize', () => fermerMenus());

  /* ---------- Largeurs et replis ---------- */
  const CLE = 'pf-stylo-largeurs', ORIGINE = { g: matchMedia('(pointer: coarse)').matches ? 300 : 250, d: 320 }, MIN = 220, PAS = 16, ETROIT = 1000, TELEPHONE = 600;
  let etat;
  try { etat = { ...ORIGINE, gReplie: false, dReplie: false, ...JSON.parse(memoire.lire(CLE) || '{}') }; } catch { etat = { ...ORIGINE, gReplie: false, dReplie: false }; }
  const atelier = $('#styloAtelier');
  const max = () => Math.max(MIN, Math.round(window.innerWidth * 0.45));
  const borner = (v) => Math.round(Math.min(max(), Math.max(MIN, Number(v) || MIN)));
  const garder = () => memoire.ecrire(CLE, JSON.stringify(etat));
  const POIGNEES = { g: [$('#styloPoigneeScene'), $('#styloScene'), $('#styloReplierScene'), 'scene-repliee'],
    d: [$('#styloPoigneePanneau'), $('#styloPanneau'), $('#styloReplierPanneau'), 'panneau-replie'] };
  // sous 1 000 px, la scène se replie d'elle-même ; dépliée à la main, elle le reste jusqu'à ce que la fenêtre s'élargisse.
  // Sous 600 px, rien n'est replié : les deux panneaux sont des tiroirs, fermés d'office
  let deplieEtroite = false;
  const etroite = () => window.innerWidth < ETROIT, telephone = () => window.innerWidth < TELEPHONE;
  const replie = (cote) => !telephone() && (cote === 'g' ? etat.gReplie || (etroite() && !deplieEtroite) : etat.dReplie);
  function appliquer() {
    for (const [cote, [poignee, panneau, bouton, classe]] of Object.entries(POIGNEES)) {
      const v = borner(etat[cote]), r = replie(cote);
      atelier.style.setProperty('--' + cote, v + 'px');
      atelier.classList.toggle(classe, r);
      panneau.classList.toggle('replie', r);
      bouton.setAttribute('aria-expanded', String(!r));
      bouton.setAttribute('aria-label', telephone() ? L('Fermer', 'Close') : cote === 'g' ? (r ? L('Déplier la scène', 'Unfold the scene') : L('Replier la scène', 'Fold the scene'))
        : (r ? L('Déplier le panneau', 'Unfold the panel') : L('Replier le panneau', 'Fold the panel')));
      poignee.setAttribute('aria-valuemin', MIN);
      poignee.setAttribute('aria-valuemax', max());
      poignee.setAttribute('aria-valuenow', r ? 44 : v);
      poignee.setAttribute('aria-disabled', String(r));
    }
  }
  for (const [cote, [poignee, , bouton]] of Object.entries(POIGNEES)) {
    const poser = (v) => { etat[cote] = borner(v); appliquer(); };
    poignee.addEventListener('pointerdown', (e) => {
      if (replie(cote)) return;
      e.preventDefault();
      poignee.setPointerCapture(e.pointerId);
      poignee.classList.add('tiree');
      const bouger = (m) => { const r = atelier.getBoundingClientRect(); poser(cote === 'g' ? m.clientX - r.left : r.right - m.clientX); };
      const fin = () => { poignee.classList.remove('tiree'); poignee.removeEventListener('pointermove', bouger); garder(); };
      poignee.addEventListener('pointermove', bouger);
      poignee.addEventListener('pointerup', fin, { once: true });
      poignee.addEventListener('pointercancel', fin, { once: true });
    });
    poignee.addEventListener('dblclick', () => { if (!replie(cote)) { poser(ORIGINE[cote]); garder(); } });
    poignee.addEventListener('keydown', (e) => {
      if (replie(cote)) return;
      // vers la droite : la scène s'élargit, le panneau rétrécit
      const d = { ArrowRight: PAS, ArrowLeft: -PAS }[e.key], v = etat[cote];
      if (d) poser(v + (cote === 'g' ? d : -d));
      else if (e.key === 'Home') poser(MIN);
      else if (e.key === 'End') poser(max());
      else if (e.key === 'Enter') poser(ORIGINE[cote]);
      else return;
      e.preventDefault();
      garder();
    });
    bouton.addEventListener('click', () => {
      if (telephone()) return tiroir(null); // le bouton de repli ferme le tiroir
      if (cote === 'g' && etroite() && !etat.gReplie) deplieEtroite = !deplieEtroite; // repli d'office : pas gardé
      else { etat[cote + 'Replie'] = !etat[cote + 'Replie']; garder(); }
      appliquer();
    });
  }
  addEventListener('resize', () => { if (!etroite()) deplieEtroite = false; if (!telephone()) tiroir(null); appliquer(); });
  appliquer();

  /* ---------- Téléphone : la scène et les réglages en tiroirs du bas ---------- */
  const TIROIRS = { scene: [$('#styloTiroirScene'), $('#styloScene'), 'tiroir-scene'], panneau: [$('#styloTiroirReglages'), $('#styloPanneau'), 'tiroir-panneau'] };
  // nom : 'scene', 'panneau' ou null (tout fermer) ; un seul ouvert à la fois ; sans effet au-dessus de 600 px
  function tiroir(nom) {
    if (nom && !telephone()) return;
    const avant = ouvert();
    for (const [n, [b, , classe]] of Object.entries(TIROIRS)) { atelier.classList.toggle(classe, n === nom); b.setAttribute('aria-expanded', String(n === nom)); }
    if (nom) TIROIRS[nom][1].querySelector('.repli')?.focus({ preventScroll: true });
    else if (avant && TIROIRS[avant][1].contains(document.activeElement)) TIROIRS[avant][0].focus({ preventScroll: true });
  }
  const ouvert = () => Object.keys(TIROIRS).find((n) => atelier.classList.contains(TIROIRS[n][2])) || null;
  for (const [n, [b]] of Object.entries(TIROIRS)) b.addEventListener('click', () => tiroir(ouvert() === n ? null : n));
  // toucher la feuille referme ce qui passe par-dessus : un tiroir (téléphone), la scène dépliée (sous 1 000 px)
  $('#styloPlan').addEventListener('pointerdown', () => {
    if (ouvert()) tiroir(null);
    if (etroite() && !telephone() && deplieEtroite) { deplieEtroite = false; appliquer(); }
  }, true);

  /* ---------- Préparer | Aperçu ---------- */
  let surVue = () => {}, courante = 'preparer';
  function vue(nom) {
    courante = nom === 'apercu' ? 'apercu' : 'preparer';
    $('#styloVuePreparer').hidden = courante !== 'preparer';
    $('#styloVueApercu').hidden = courante !== 'apercu';
    for (const b of document.querySelectorAll('[data-vue-centre]')) b.setAttribute('aria-pressed', String(b.dataset.vueCentre === courante));
    surVue(courante);
  }
  for (const b of document.querySelectorAll('[data-vue-centre]')) b.addEventListener('click', () => vue(b.dataset.vueCentre));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || $('#stylo').hidden) return;
    const ici = document.activeElement;
    if (ici !== $('#styloFeuille') && ici !== $('#styloApercu')) return;
    e.preventDefault();
    vue(courante === 'apercu' ? 'preparer' : 'apercu');
    (courante === 'apercu' ? $('#styloApercu') : $('#styloFeuille')).focus();
  });

  iconer();
  // les outils en bas de la feuille (index.html) : téléphone, ou pliant à demi plié (pan du haut trop court)
  const outilsEnBas = () => telephone() || matchMedia('(vertical-viewport-segments: 2)').matches;
  return { icone, iconer, fermerMenus, ouvrirMenu, vue, courante: () => courante, surVue: (f) => { surVue = f; }, tiroir, tiroirOuvert: ouvert, telephone, outilsEnBas };
})();
