/* Onglet Stylo (CORE One seulement) : un dessin SVG ou un texte, tracé au stylo sur une feuille A5 posée sur la base.
   Le calcul est dans stylo-geo.js, sans DOM (tests/stylo.mjs) ; ici : la lecture du fichier SVG, les stylos et leurs
   profils, l’aperçu animé et l’envoi. Le fichier suit le contrat du firmware (doc/od3d/STYLO.md).
   Utilise T, $, L, invoke, dire, cite, duree, nomDe, locale, envoyer et versionApp de app.js, chargé avant. */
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
  const RIEN = L('Rien à tracer : importez un dessin ou écrivez un texte.', 'Nothing to draw: import a drawing or type a text.');

  const PROFILS = [['bille', 'Stylo bille', 'Ballpoint pen'], ['feutre_fin', 'Feutre fin', 'Fine felt-tip'], ['feutre_large', 'Feutre large', 'Broad felt-tip'],
    ['marqueur', 'Marqueur', 'Marker'], ['crayon', 'Crayon', 'Pencil'], ['personnalise', 'Personnalisé', 'Custom']];
  const REGLAGES = [['vitesse', 'Vitesse (mm/s)', 'Speed (mm/s)', 1], ['levee', 'Levée (mm)', 'Lift (mm)', 0.5],
    ['appui', 'Appui (mm)', 'Pressure (mm)', 0.05], ['attente', 'Attente à la pose (ms)', 'Wait on touch-down (ms)', 10]];
  const MESSAGES = {
    texte: L('Les textes du dessin ne sont pas tracés : convertissez-les en chemins, ou utilisez le champ Texte.', 'The drawing’s texts are not drawn: convert them to paths, or use the Text field.'),
    image: L('Les images du dessin ne sont pas tracées.', 'The drawing’s images are not drawn.'),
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

  /* ---------- État ---------- */
  let stylos = [], suivant = 0, dessin = null, resultat = null, styloTexte = 0;
  const attribution = new Map(); // couleur du dessin → id du stylo
  const stylo = (id) => stylos.find((s) => s.id === id) || stylos[0];
  function nouveauStylo(couleur, profil = 'feutre_fin') {
    const c = plusProche(couleur, COULEURS, (x) => x[0]), base = L(c[1], c[2]);
    let nom = base;
    for (let k = 2; stylos.some((s) => s.nom === nom); k++) nom = `${base} ${k}`;
    return { id: ++suivant, nom, couleur, profil, ...G.PROFILS[profil] };
  }
  stylos.push(nouveauStylo('000000'));
  styloTexte = stylos[0].id;

  /* ---------- Dessin SVG ---------- */
  const crayon = document.createElement('canvas').getContext('2d');
  // les noms de couleurs CSS (« navy », « tomato ») traduits par le navigateur
  const nommer = (c) => { crayon.fillStyle = '#000000'; crayon.fillStyle = c; return crayon.fillStyle; };
  const precision = () => Math.min(0.2, Math.max(0.02, Number($('#styloPrecision').value) || 0.05));
  function lireSvg(source) {
    const doc = new DOMParser().parseFromString(source, 'image/svg+xml'), racine = doc.documentElement;
    if (doc.getElementsByTagName('parsererror').length || racine.localName !== 'svg') return null;
    return G.lireSvg(racine, { tolerance: precision(), nommer });
  }
  function importer(nom, source) {
    const m = $('#msgDessin'), lu = lireSvg(source);
    if (!lu) return dire(m, L(`${cite(nom)} n’est pas un fichier SVG lisible.`, `${cite(nom)} is not a readable SVG file.`), 'ko');
    if (!lu.traits.length) return dire(m, L(`${cite(nom)} n’a aucun trait à tracer.`, `${cite(nom)} has no line to draw.`), 'ko');
    dessin = { nom, source, ...lu };
    // une couleur = un stylo, dans l'ordre d'apparition ; au-delà de 8, le stylo de couleur la plus proche
    const profil = stylos[0].profil;
    stylos = [];
    attribution.clear();
    for (const c of lu.couleurs) {
      if (stylos.length < G.STYLOS_MAX) stylos.push(nouveauStylo(c, profil));
      attribution.set(c, plusProche(c, stylos, (s) => s.couleur).id);
    }
    styloTexte = stylos[0].id;
    const notes = lu.messages.map((k) => MESSAGES[k]);
    if (lu.couleurs.length > G.STYLOS_MAX) notes.push(L('Plus de 8 couleurs : les autres vont au stylo de couleur la plus proche.', 'More than 8 colours: the others go to the pen with the closest colour.'));
    $('#styloNotes').replaceChildren(...notes.map((t) => el('li', { textContent: t })));
    $('#styloNomSvg').textContent = nom;
    $('#styloRetirer').hidden = false;
    dire(m, '');
    afficherStylos();
    calculer();
  }
  $('#styloSvg').onclick = () => $('#styloFichier').click();
  $('#styloFichier').onchange = async (ev) => {
    const f = ev.target.files[0];
    ev.target.value = '';
    if (f) importer(f.name, await f.text());
  };
  $('#styloRetirer').onclick = () => {
    dessin = null;
    $('#styloNomSvg').textContent = L('Aucun dessin', 'No drawing');
    $('#styloRetirer').hidden = true;
    $('#styloNotes').replaceChildren();
    afficherStylos();
    calculer();
  };
  $('#styloPrecision').onchange = () => {
    if (dessin) dessin.traits = lireSvg(dessin.source).traits;
    calculer();
  };

  /* ---------- Stylos ---------- */
  function choixStylo(select, id) {
    select.replaceChildren(...stylos.map((s, i) => new Option(`${i + 1}. ${s.nom}`, s.id, false, s.id === stylo(id).id)));
    return select;
  }
  function afficherChoix() {
    choixStylo($('#styloTexteStylo'), styloTexte);
    $('#styloCouleurs').replaceChildren(...(dessin ? dessin.couleurs : []).map((c) => {
      const choix = choixStylo(el('select', { onchange: () => { attribution.set(c, Number(choix.value)); calculer(); } }), attribution.get(c));
      choix.setAttribute('aria-label', L(`Stylo pour la couleur ${c}`, `Pen for colour ${c}`));
      return el('div', {}, pastille(c), el('span', { textContent: L('Couleur du dessin, tracée par', 'Drawing colour, drawn by') }), choix);
    }));
  }
  $('#styloTexteStylo').onchange = () => { styloTexte = Number($('#styloTexteStylo').value); calculer(); };

  function afficherStylos() {
    $('#styloListe').replaceChildren(...stylos.map((s, i) => {
      const couleur = el('input', { type: 'color', value: '#' + s.couleur, oninput: () => { s.couleur = couleur.value.slice(1).toUpperCase(); calculer(); } });
      couleur.setAttribute('aria-label', L(`Couleur du stylo ${i + 1}`, `Colour of pen ${i + 1}`));
      const nom = el('input', { type: 'text', value: s.nom, maxLength: 24, autocomplete: 'off', oninput: () => { s.nom = nom.value; afficherChoix(); calculer(); } });
      nom.setAttribute('aria-label', L(`Nom du stylo ${i + 1}`, `Name of pen ${i + 1}`));
      const profil = el('select', {}, ...PROFILS.map(([v, fr, en]) => new Option(L(fr, en), v, false, v === s.profil)));
      profil.setAttribute('aria-label', L(`Profil du stylo ${i + 1}`, `Profile of pen ${i + 1}`));
      profil.onchange = () => {
        s.profil = profil.value;
        if (s.profil !== 'personnalise') Object.assign(s, G.PROFILS[s.profil]); // Personnalisé part des valeurs du profil d'avant
        afficherStylos();
        calculer();
      };
      const deplacer = (d) => () => { [stylos[i], stylos[i + d]] = [stylos[i + d], stylos[i]]; afficherStylos(); calculer(); };
      const haut = bouton('↑', deplacer(-1), L(`Monter le stylo ${i + 1}`, `Move pen ${i + 1} up`)), bas = bouton('↓', deplacer(1), L(`Descendre le stylo ${i + 1}`, `Move pen ${i + 1} down`));
      const retirer = bouton(L('Retirer', 'Remove'), () => { stylos.splice(i, 1); afficherStylos(); calculer(); });
      [haut.disabled, bas.disabled, retirer.disabled] = [i === 0, i === stylos.length - 1, stylos.length === 1];
      const champs = REGLAGES.map(([k, fr, en, pas]) => {
        const [min, max] = G.BORNES[k], champ = el('input', { type: 'number', min, max, step: pas, value: s[k], disabled: s.profil !== 'personnalise' });
        if (k === 'appui') champ.setAttribute('aria-describedby', 'styloAideAppui');
        champ.oninput = () => { s[k] = Number(champ.value); calculer(); };
        champ.onchange = () => { champ.value = G.reglages(s)[k]; }; // la valeur gardée, ramenée dans ses bornes
        return el('label', { className: 'champ' }, el('span', { textContent: L(fr, en) }), champ);
      });
      return el('div', { className: 'stylo' }, el('div', { className: 'ligne' }, couleur, nom, profil, haut, bas, retirer), el('div', { className: 'reglages' }, ...champs));
    }));
    $('#styloAjouter').disabled = stylos.length >= G.STYLOS_MAX;
    afficherChoix();
  }
  $('#styloAjouter').onclick = () => {
    const libre = COULEURS.find(([c]) => !stylos.some((s) => s.couleur === c)) || COULEURS[0];
    stylos.push(nouveauStylo(libre[0], stylos[0].profil));
    afficherStylos();
    calculer();
  };

  /* ---------- Calcul ---------- */
  const choisi = (nom) => document.querySelector(`input[name=${nom}]:checked`).value;
  const nombre = (s, defaut, min, max) => { const v = Number($(s).value); return Math.min(max, Math.max(min, Number.isFinite(v) && $(s).value !== '' ? v : defaut)); };
  function recalculer() {
    const orientation = choisi('styloSens'), z = G.cadre(orientation).zone, traits = [];
    if (dessin) for (const t of G.placer(dessin.traits, choisi('styloPlace'), z)) traits.push({ ...t, stylo: stylo(attribution.get(t.couleur)).id });
    const chaine = $('#styloTexte').value;
    if (chaine.trim()) {
      const options = { hauteur: nombre('#styloHauteur', 8, 3, 30), interligne: nombre('#styloInterligne', 1.6, 1, 3), alignement: $('#styloAlignement').value,
        dx: nombre('#styloDx', 0, 0, z.x1 - z.x0 - 10), dy: nombre('#styloDy', 0, 0, z.y1 - z.y0 - 3) };
      for (const t of G.texte(chaine, options, z)) traits.push({ ...t, stylo: stylo(styloTexte).id });
    }
    const { traits: dedans, coupe } = G.couper(traits, z);
    const entree = stylos.map((s) => ({ ...s, traits: [] }));
    for (const t of dedans) entree.find((s) => s.id === t.stylo).traits.push({ points: t.points.map((p) => G.versFeuille(orientation, p)), ferme: t.ferme });
    resultat = G.fichier({ orientation, genere_par: `OneDrop PrintForge ${versionApp}`.trim(), stylos: entree });
    $('#styloCoupe').hidden = !coupe;
    arreter();
    lecture.t = resultat ? resultat.plan.duree : 0;
    curseur();
    dessiner();
    bilan();
  }
  // un seul calcul par image, même si plusieurs champs changent
  let prevu = false;
  function calculer() {
    if (prevu) return;
    prevu = true;
    requestAnimationFrame(() => { prevu = false; recalculer(); });
  }
  for (const s of ['#styloTexte', '#styloHauteur', '#styloInterligne', '#styloDx', '#styloDy']) $(s).oninput = calculer;
  $('#styloAlignement').onchange = calculer;
  for (const r of document.querySelectorAll('input[name=styloSens], input[name=styloPlace]')) r.onchange = calculer;

  function bilan() {
    if (!resultat) { $('#styloBilan').replaceChildren(el('li', { textContent: RIEN })); return; }
    const p = resultat.plan;
    $('#styloBilan').replaceChildren(...p.stylos.map((s, i) => el('li', {}, pastille(s.couleur), `${i + 1}. ${s.nom}${deux}${mm(s.longueur)}, ${duree(s.duree)}`)),
      el('li', { textContent: L(`Total : ${mm(p.longueur)}, ${duree(p.duree)}, sans les calages sur l’imprimante.`, `Total: ${mm(p.longueur)}, ${duree(p.duree)}, without the setting steps on the printer.`) }));
  }

  /* ---------- Aperçu : la feuille telle que posée, fond de l'imprimante en haut ---------- */
  const cv = $('#styloApercu'), dpr = Math.max(1, window.devicePixelRatio || 1);
  cv.width = Math.round(360 * dpr);
  cv.height = Math.round(360 * G.FEUILLE.h / G.FEUILLE.l * dpr);
  const K = cv.width / G.FEUILLE.l; // pixels par mm
  const lecture = { t: 0, joue: false, avant: 0 };
  function dessiner() {
    const x = cv.getContext('2d'), F = G.FEUILLE, Z = G.ZONE, bande = (F.h - Z.y1) * K;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.fillStyle = '#ffffff';
    x.fillRect(0, 0, cv.width, cv.height);
    // la bande du haut, hors d'atteinte du stylo : teintée, sans pointillés
    x.fillStyle = 'rgba(250, 104, 49, 0.16)';
    x.fillRect(0, 0, cv.width, bande);
    x.fillStyle = '#8a4020';
    x.font = `600 ${13 * dpr}px -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(L('Hors d’atteinte du stylo', 'Out of the pen’s reach'), cv.width / 2, bande / 2);
    x.setTransform(K, 0, 0, -K, 0, F.h * K); // en mm, y vers le haut
    x.strokeStyle = '#c9c3b8';
    x.lineWidth = 0.4;
    x.strokeRect(Z.x0, Z.y0, Z.x1 - Z.x0, Z.y1 - Z.y0);
    if (!resultat) return;
    // le tracé jusqu'à l'instant de la lecture, dans l'ordre
    const trajets = new Path2D(), traits = [];
    let reste = lecture.t, tete = null;
    for (const s of resultat.plan.stylos) {
      const p = new Path2D();
      traits.push([s.couleur, p]);
      for (const m of s.mouvements) {
        if (reste <= 0) break;
        const f = m.duree > 0 ? Math.min(1, reste / m.duree) : 1;
        reste -= m.duree;
        tete = [m.de[0] + (m.a[0] - m.de[0]) * f, m.de[1] + (m.a[1] - m.de[1]) * f];
        if (m.de === m.a) continue; // montée, descente, attente
        const c = m.trace ? p : trajets;
        c.moveTo(m.de[0], m.de[1]);
        c.lineTo(tete[0], tete[1]);
      }
    }
    x.lineCap = x.lineJoin = 'round';
    if ($('#styloTrajets').checked) { x.strokeStyle = 'rgba(110, 110, 110, 0.45)'; x.lineWidth = 0.25; x.stroke(trajets); }
    x.lineWidth = 0.5;
    for (const [c, p] of traits) { x.strokeStyle = '#' + c; x.stroke(p); }
    if (tete && lecture.t < resultat.plan.duree) {
      x.beginPath();
      x.arc(tete[0], tete[1], 1.6, 0, 2 * Math.PI);
      x.strokeStyle = '#0097d4';
      x.lineWidth = 0.6;
      x.stroke();
    }
  }
  const curseur = () => { $('#styloCurseur').value = resultat ? Math.round(lecture.t / resultat.plan.duree * 1000) : 1000; };
  function arreter() { lecture.joue = false; $('#styloLire').textContent = L('Lire', 'Play'); }
  function image(maintenant) {
    if (!lecture.joue || !resultat) return;
    lecture.t = Math.min(resultat.plan.duree, lecture.t + (maintenant - lecture.avant) / 1000 * Number($('#styloVitesse').value));
    lecture.avant = maintenant;
    if (lecture.t >= resultat.plan.duree) arreter();
    curseur();
    dessiner();
    if (lecture.joue) requestAnimationFrame(image);
  }
  $('#styloLire').onclick = () => {
    if (!resultat) return;
    if (lecture.joue) return arreter();
    if (lecture.t >= resultat.plan.duree) lecture.t = 0;
    lecture.joue = true;
    lecture.avant = performance.now();
    $('#styloLire').textContent = L('Pause', 'Pause');
    requestAnimationFrame(image);
  };
  $('#styloCurseur').oninput = () => {
    if (!resultat) return;
    arreter();
    lecture.t = $('#styloCurseur').value / 1000 * resultat.plan.duree;
    dessiner();
  };
  $('#styloTrajets').onchange = dessiner;

  /* ---------- Envoi ---------- */
  const nomFichier = () => (dessin ? dessin.nom.replace(/\.svg$/i, '') : L('texte', 'text'));
  $('#styloEnvoyer').onclick = async (ev) => {
    const m = $('#msgStylo');
    recalculer();
    if (!resultat) return dire(m, RIEN, 'ko');
    // le firmware de l'imprimante reliée doit connaître le mode stylo ; l'enregistrement, lui, reste permis
    ev.target.disabled = true;
    dire(m, L('Lecture du firmware de l’imprimante…', 'Reading the printer’s firmware…'));
    let v;
    try { v = (await invoke('imprimante_etat')).version; }
    catch (e) { return dire(m, String(e), 'ko'); }
    finally { ev.target.disabled = false; }
    const fw = v.firmware || '?', refus = v.modele && v.modele !== 'coreone' ? 'modele' : G.firmwareStylo(v.firmware);
    const enregistrer = L(' Vous pouvez enregistrer le fichier.', ' You can save the file.');
    if (refus === 'modele') return dire(m, L('Envoi refusé : le tracé au stylo est pour la CORE One seulement.', 'Sending refused: pen drawing is for the CORE One only.'), 'ko');
    if (refus === 'pas_od3d') return dire(m, L(`Envoi refusé : le firmware ${fw} n’a pas le mode stylo. Installez le firmware OneDrop3D (onglet Firmware).`,
      `Sending refused: firmware ${fw} has no pen mode. Install the OneDrop3D firmware (Firmware tab).`) + enregistrer, 'ko');
    if (refus === 'ancien') return dire(m, L(`Envoi refusé : le firmware ${fw} est trop ancien pour le mode stylo. Installez la dernière version OneDrop3D (onglet Firmware).`,
      `Sending refused: firmware ${fw} is too old for pen mode. Install the latest OneDrop3D version (Firmware tab).`) + enregistrer, 'ko');
    await envoyer(ev.target, m, $('#styloLancer'), 'stylo_envoyer', { nom: nomFichier(), texte: resultat.texte, imprimer: true }, true);
    // version d'essai (compilée hors tag, sans numéro) : envoyée, avec un avertissement
    if (refus === 'essai') m.textContent = L('Version d’essai du firmware : le mode stylo peut manquer. ', 'Test version of the firmware: pen mode may be missing. ') + m.textContent;
  };
  $('#styloEnregistrer').onclick = async () => {
    const m = $('#msgStylo');
    recalculer();
    if (!resultat) return dire(m, RIEN, 'ko');
    const chemin = await T.dialog.save({ defaultPath: `stylo-${nomFichier()}.gcode`, filters: [{ name: 'G-code', extensions: ['gcode'] }] });
    if (!chemin) return;
    try {
      await invoke('stylo_enregistrer', { chemin, texte: resultat.texte });
      dire(m, L(`${cite(nomDe(chemin))} est enregistré. Mettez-le sur la clé USB de l’imprimante, puis lancez-le depuis Imprimer.`,
        `${cite(nomDe(chemin))} is saved. Put it on the printer’s USB drive, then start it from Print.`), 'ok');
    } catch (e) { dire(m, String(e), 'ko'); }
  };

  afficherStylos();
  recalculer();
})();
