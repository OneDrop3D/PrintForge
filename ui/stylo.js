/* Onglet Stylo (CORE One seulement) : un éditeur de feuille A5. On y pose des objets (bloc de texte, dessin SVG, image
   PNG ou JPEG détourée), on les déplace, les pivote, les redimensionne ; ce qu'on voit est ce qui sera tracé. Le calcul
   est dans stylo-geo.js (sans DOM, tests/stylo.mjs), refait par stylo-calcul.js hors du fil de la page ; la feuille
   interactive est stylo-editeur.js. Ici : l'état (objets, stylos), l'annulation, les panneaux, l'aperçu du tracé,
   l'envoi, et l'état gardé (changement de langue, prochaine ouverture). Le fichier suit le contrat du firmware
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

  const PROFILS = [['bille', 'Stylo bille', 'Ballpoint pen'], ['feutre_fin', 'Feutre fin', 'Fine felt-tip'], ['feutre_large', 'Feutre large', 'Broad felt-tip'],
    ['marqueur', 'Marqueur', 'Marker'], ['crayon', 'Crayon', 'Pencil'], ['personnalise', 'Personnalisé', 'Custom']];
  // les vitesses sont à chaque stylo ; levée, appui et attente suivent son profil (sauf « Personnalisé »)
  const VITESSES = [['vitesse', 'Tracé (mm/s)', 'Drawing (mm/s)', 1], ['trajet', 'Stylo levé (mm/s)', 'Pen up (mm/s)', 5], ['z', 'Pose et levée (mm/s)', 'Down and up (mm/s)', 1]];
  const REGLAGES = [['levee', 'Levée (mm)', 'Lift (mm)', 0.5], ['appui', 'Appui (mm)', 'Press depth (mm)', 0.05], ['attente', 'Attente à la pose (ms)', 'Wait on touch-down (ms)', 10]];
  const ALLURES = [['soigne', 'Soigné', 'Careful'], ['normal', 'Normal', 'Normal'], ['rapide', 'Rapide', 'Fast']];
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
  const attribution = new Map(), contenus = new Map(), formes = new Map(), clesFormes = new Map();
  const grisDe = new Map(), imagesDe = new Map(); // contenu de photo → { w, h, gris } ; → <img> (pour « Voir l'image »)
  const stylo = (id) => stylos.find((s) => s.id === id) || stylos[0];
  const objet = (id) => objets.find((o) => o.id === id);
  const nouvelId = () => ++suivant;
  function nouveauStylo(couleur, profil = 'feutre_fin') {
    const c = plusProche(couleur, COULEURS, (x) => x[0]), base = L(c[1], c[2]);
    let nom = base;
    for (let k = 2; stylos.some((s) => s.nom === nom); k++) nom = `${base} ${k}`;
    return { id: nouvelId(), nom, couleur, profil, ...G.PROFILS[profil], ...G.allure('normal', profil), pression: G.PRESSION };
  }
  stylos.push(nouveauStylo('000000'));

  /* ---------- Fil de calcul : le tracé et la conversion des images, hors du fil de la page ---------- */
  let fil = null, demande = 0, jeton = 0;
  const attendus = new Map(), jetons = new Map();
  try { fil = new Worker('stylo-calcul.js'); } catch { fil = null; }
  if (fil) {
    fil.onmessage = ({ data }) => {
      if (data.photo != null) return photoRecue(data);
      if (data.id === demande) montrer(data);
      attendus.get(data.id)?.();
      attendus.delete(data.id);
    };
    // la page s'en va (changement de langue) : le fil s'arrête avant, sans chargement à moitié fait
    addEventListener('pagehide', () => fil && fil.terminate());
    fil.onerror = (e) => {
      e.preventDefault();
      fil = null;
      clesFormes.clear(); // tout est refait ici
      assurerFormes();
      recalculer();
      for (const ok of attendus.values()) ok();
      attendus.clear();
    };
  }
  const envoyerForme = (id, f) => { if (fil) fil.postMessage({ forme: f ? { id, traits: f.traits, l: f.l, h: f.h } : { id } }); };

  /* ---------- Formes des objets ---------- */
  const crayon = document.createElement('canvas').getContext('2d');
  // les noms de couleurs CSS (« navy », « tomato ») traduits par le navigateur
  const nommer = (c) => { crayon.fillStyle = '#000000'; crayon.fillStyle = c; return crayon.fillStyle; };
  const precision = () => Math.min(0.2, Math.max(0.02, Number($('#styloPrecision').value) || 0.05));
  const formesSvg = new Map(); // contenu|précision → forme, messages
  // { lu } ou { erreur } : le message à montrer
  function lireSvg(nom, source) {
    if (source.length > LIM.octets) return { erreur: TROP.octets };
    const doc = new DOMParser().parseFromString(source, 'image/svg+xml'), racine = doc.documentElement;
    if (doc.getElementsByTagName('parsererror').length || racine.localName !== 'svg')
      return { erreur: L(`${cite(nom)} n’est pas un fichier SVG lisible.`, `${cite(nom)} is not a readable SVG file.`) };
    try { return { lu: G.lireSvg(racine, { tolerance: precision(), nommer }) }; }
    catch (e) { if (e instanceof G.Limite) return { erreur: TROP[e.limite] }; throw e; }
  }
  function formeSvg(contenu) {
    const cle = contenu + '|' + precision();
    if (!formesSvg.has(cle)) {
      const c = contenus.get(contenu), { lu, erreur } = lireSvg(c.nom, c.source);
      formesSvg.set(cle, erreur ? { erreur } : { ...G.formeSvg(lu), messages: lu.messages, couleurs: lu.couleurs });
    }
    return formesSvg.get(cle);
  }
  const cleForme = (o) => JSON.stringify(o.type === 'texte' ? [o.texte, o.hauteur, o.interligne, o.alignement]
    : o.type === 'svg' ? [o.contenu, precision()] : [o.contenu, o.mode, o.seuil, o.mode === 'hachures' ? [o.ecart / o.echelle, o.angleHachures] : 0]);
  // la forme de chaque objet, refaite si ce qui la définit a changé ; une photo est convertie par le fil de calcul
  function assurerFormes() {
    for (const o of objets) {
      const cle = cleForme(o);
      if (clesFormes.get(o.id) === cle) continue;
      clesFormes.set(o.id, cle);
      if (o.type === 'texte') {
        try { formes.set(o.id, G.formeTexte(o.texte, o)); } catch (e) { if (!(e instanceof G.Limite)) throw e; dire($('#msgDessin'), TROP[e.limite], 'ko'); }
        envoyerForme(o.id, formes.get(o.id));
      } else if (o.type === 'svg') {
        const f = formeSvg(o.contenu);
        if (f.erreur) { dire($('#msgDessin'), f.erreur, 'ko'); formes.delete(o.id); } else formes.set(o.id, f);
        envoyerForme(o.id, formes.get(o.id));
      } else convertirPhoto(o);
    }
  }
  function convertirPhoto(o) {
    const img = grisDe.get(o.contenu);
    if (!img) return; // pas encore décodée : refait à son arrivée
    // en attendant les traits, le cadre de l'image : l'objet se voit et se choisit déjà
    const k = G.PHOTO_COTE / Math.max(img.w, img.h);
    if (!formes.has(o.id)) formes.set(o.id, { traits: [], l: img.w * k, h: img.h * k });
    const reglages = { mode: o.mode, seuil: o.seuil, ecart: o.ecart, angleHachures: o.angleHachures };
    jetons.set(o.id, ++jeton);
    if (fil) { fil.postMessage({ photo: { id: o.id, cle: o.contenu, reglages, echelle: o.echelle, jeton } }); return; }
    try { photoRecue({ photo: o.id, jeton, forme: G.formePhoto(img, reglages, o.echelle) }); }
    catch (e) { photoRecue({ photo: o.id, jeton, erreur: e.limite || String(e) }); }
  }
  function photoRecue({ photo: id, jeton: j, forme, erreur }) {
    const o = objet(id);
    if (!o || jetons.get(id) !== j) return; // un réglage plus récent est en route
    if (erreur) { dire($('#msgDessin'), TROP[erreur] || erreur, 'ko'); formes.set(id, { ...formes.get(id), traits: [] }); envoyerForme(id, formes.get(id)); }
    else {
      formes.set(id, forme);
      if (o.mode === 'auto') { o.mode = forme.mode; clesFormes.set(id, cleForme(o)); if (choisi === id) afficherObjet(); }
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
  // Une image choisie : réduite à 2 000 px pour l'analyse, sur fond blanc (la transparence devient du blanc), le seuil
  // du clair trouvé tout seul, recadrée sur ce qui est plus sombre, puis gardée à 1 600 px au plus (PNG, sans perte)
  const COTE_IMAGE = 1600;
  async function preparerImage(fichier) {
    const url = URL.createObjectURL(fichier);
    try {
      const im = await decoder(url);
      if (im.naturalWidth * im.naturalHeight > 50e6) return { erreur: TROP.pixels };
      const r = Math.min(1, 2000 / Math.max(im.naturalWidth, im.naturalHeight)), c = toile(Math.max(1, Math.round(im.naturalWidth * r)), Math.max(1, Math.round(im.naturalHeight * r)));
      const x = c.getContext('2d');
      x.fillStyle = '#ffffff';
      x.fillRect(0, 0, c.width, c.height);
      x.drawImage(im, 0, 0, c.width, c.height);
      const g = gris(c), seuil = G.seuilAuto(g.gris), b = G.boiteEncre(g, seuil, Math.round(Math.max(c.width, c.height) * 0.01));
      if (!b) return { erreur: L(`${cite(fichier.name)} est toute blanche : rien à tracer.`, `${cite(fichier.name)} is all white: nothing to draw.`) };
      const r2 = Math.min(1, COTE_IMAGE / Math.max(b.w, b.h)), d = toile(Math.max(1, Math.round(b.w * r2)), Math.max(1, Math.round(b.h * r2)));
      d.getContext('2d').drawImage(c, b.x, b.y, b.w, b.h, 0, 0, d.width, d.height);
      return { donnees: d.toDataURL('image/png'), img: gris(d), seuil };
    } catch { return { erreur: L(`${cite(fichier.name)} n’est pas une image lisible.`, `${cite(fichier.name)} is not a readable image.`) }; }
    finally { URL.revokeObjectURL(url); }
  }
  // une photo gardée (projet relu) : décodée de nouveau, puis convertie
  async function chargerPhoto(contenu) {
    if (grisDe.has(contenu) || !contenus.get(contenu)) return;
    try {
      const im = await decoder(contenus.get(contenu).donnees), c = toile(im.naturalWidth, im.naturalHeight);
      c.getContext('2d').drawImage(im, 0, 0);
      poserImage(contenu, gris(c), im);
    } catch { /* image abîmée : l'objet reste sans traits */ }
  }
  function poserImage(contenu, img, im) {
    grisDe.set(contenu, img);
    if (im) imagesDe.set(contenu, im);
    if (fil) fil.postMessage({ image: { cle: contenu, img } });
    for (const o of objets) if (o.contenu === contenu) { clesFormes.delete(o.id); }
    assurerFormes();
  }

  /* ---------- Ajouter, retirer, dupliquer ---------- */
  const nouveauContenu = () => 'c' + Date.now().toString(36) + (++suivant);
  // posé au centre de la zone, à une taille qui tient, déjà choisi : à déplacer tout de suite
  function poser(o, l, h) {
    const z = G.cadre(orientation).zone;
    o.x = (z.x0 + z.x1) / 2;
    o.y = (z.y0 + z.y1) / 2;
    if (l > 0 && h > 0 && o.type !== 'texte') o.echelle = Math.min(o.type === 'svg' ? 1 : Infinity, 0.8 * Math.min((z.x1 - z.x0) / l, (z.y1 - z.y0) / h));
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
      // presque tout en formes pleines (un dessin vectorisé : chaque trait est une forme fine) : son contour passerait
      // des deux côtés de chaque trait ; il est donc tracé comme une image, un seul passage au milieu
      const points = (l) => l.reduce((a, t) => a + t.points.length, 0);
      if (points(lu.traits.filter((t) => t.plein)) >= 0.7 * points(lu.traits)) {
        const image = await svgEnImage(source, nom, lu);
        if (image) {
          attribuer([lu.couleurs[0]]);
          return ajouterFichier(image, attribution.get(lu.couleurs[0]));
        }
      }
      const contenu = nouveauContenu();
      contenus.set(contenu, { type: 'svg', nom, source });
      garderContenu(contenu);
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
    contenus.set(contenu, { type: 'photo', nom, donnees: p.donnees });
    garderContenu(contenu);
    const k = G.PHOTO_COTE / Math.max(p.img.w, p.img.h);
    const o = { id: nouvelId(), type: 'photo', nom, contenu, echelle: 1, angle: 0, cache: false, stylo: stylo ?? stylos[0].id, mode: 'auto', seuil: p.seuil, ecart: 1, angleHachures: 45 };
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
    poser({ id: nouvelId(), type: 'texte', nom: L('Texte', 'Text'), texte: L('Bonjour', 'Hello'), hauteur: 10, interligne: 1.6, alignement: 'centre',
      echelle: 1, angle: 0, cache: false, stylo: stylos[0].id });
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
    toutAfficher();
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
  vueStylo.addEventListener('dragover', (e) => { e.preventDefault(); $('#styloPlan').classList.add('survol'); });
  vueStylo.addEventListener('dragleave', (e) => { if (e.target === vueStylo || !vueStylo.contains(e.relatedTarget)) $('#styloPlan').classList.remove('survol'); });
  vueStylo.addEventListener('drop', (e) => { e.preventDefault(); $('#styloPlan').classList.remove('survol'); ajouterFichier(e.dataTransfer.files[0]); });

  /* ---------- Annuler, rétablir ---------- */
  const avant = [], apres = [];
  let dernierGenre = '', dernierTemps = 0;
  const instantane = () => JSON.stringify({ orientation, stylos, attribution: [...attribution], objets });
  // à appeler avant un changement ; une suite de petits gestes du même genre (frappe, flèches) ne compte qu'une fois
  function noter(genre = '') {
    const t = Date.now();
    if (genre && genre === dernierGenre && t - dernierTemps < 1200) { dernierTemps = t; return; }
    avant.push(instantane());
    if (avant.length > 100) avant.shift();
    apres.length = 0;
    [dernierGenre, dernierTemps] = [genre, t];
    boutonsHistorique();
  }
  function restaurer(json) {
    const e = JSON.parse(json);
    orientation = e.orientation;
    stylos = e.stylos;
    attribution.clear();
    for (const [c, id] of e.attribution) attribution.set(c, id);
    const ids = new Set(e.objets.map((o) => o.id));
    for (const o of objets) if (!ids.has(o.id)) { formes.delete(o.id); clesFormes.delete(o.id); envoyerForme(o.id, null); }
    objets = e.objets;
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
    cadre: () => G.cadre(orientation),
    objets: () => objets,
    forme: (id) => formes.get(id),
    choisi: () => choisi,
    choisir,
    couleur: (o, c) => '#' + stylo(o.type === 'svg' ? attribution.get(c) : o.stylo).couleur,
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
    ecrire: (id) => { choisir(id); $('#styloTexte').focus(); },
  });
  $('#styloAjuster').onclick = () => ed.ajuster();
  $('#styloZoomPlus').onclick = () => ed.zoomer(1.25);
  $('#styloZoomMoins').onclick = () => ed.zoomer(0.8);
  $('#styloVoirImage').onchange = () => ed.dessiner();

  function choisir(id) {
    choisi = id;
    afficherObjets();
    afficherObjet();
    ed.dessiner();
  }

  // Clavier : flèches = 1 mm (Maj : 0,1 mm), Suppr = retirer, Cmd/Ctrl+Z et Maj+Cmd/Ctrl+Z, Cmd/Ctrl+D, Échap
  document.addEventListener('keydown', (e) => {
    if (vueStylo.hidden || e.target.closest('input, textarea, select, [contenteditable]')) return;
    const cmd = e.metaKey || e.ctrlKey, o = objet(choisi), k = e.key.toLowerCase();
    if (cmd && k === 'z') { e.preventDefault(); e.shiftKey ? retablir() : annuler(); return; }
    if (cmd && k === 'd' && o) { e.preventDefault(); dupliquer(o.id); return; }
    if (e.key === 'Escape') { choisir(null); return; }
    if (!o) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); retirer(o.id); return; }
    const pas = e.shiftKey ? 0.1 : 1, d = { ArrowLeft: [-pas, 0], ArrowRight: [pas, 0], ArrowUp: [0, pas], ArrowDown: [0, -pas] }[e.key];
    if (!d) return;
    e.preventDefault();
    noter('fleches');
    o.x = Math.round((o.x + d[0]) * 100) / 100;
    o.y = Math.round((o.y + d[1]) * 100) / 100;
    afficherObjet(false);
    ed.dessiner();
    calculer();
  });

  /* ---------- Panneau de gauche : les objets posés ---------- */
  const icone = (chemin) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = chemin; // chemins fixes, écrits ici
    return s;
  };
  const OEIL = '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/>';
  const OEIL_FERME = '<path d="M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3.2 3.8M6.2 7.6C3.6 9.5 2 12 2 12s4 6 10 6a9.6 9.6 0 0 0 4.2-1" fill="none" stroke="currentColor" stroke-width="2"/>';
  const POUBELLE = '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" fill="none" stroke="currentColor" stroke-width="2"/>';
  const TYPES = { texte: L('Texte', 'Text'), svg: 'SVG', photo: L('Image', 'Image') };
  function afficherObjets() {
    $('#styloObjets').replaceChildren(...[...objets].reverse().map((o) => {
      const nom = el('button', { type: 'button', className: 'objet-nom', textContent: o.type === 'texte' ? (o.texte.split('\n')[0] || TYPES.texte) : o.nom, title: TYPES[o.type] });
      nom.setAttribute('aria-pressed', String(o.id === choisi));
      nom.onclick = () => choisir(o.id);
      const voir = el('button', { type: 'button', className: 'icone' }, icone(o.cache ? OEIL_FERME : OEIL));
      voir.setAttribute('aria-label', o.cache ? L('Montrer', 'Show') : L('Cacher', 'Hide'));
      voir.onclick = () => { noter(); o.cache = !o.cache; toutAfficher(); };
      const jeter = el('button', { type: 'button', className: 'icone' }, icone(POUBELLE));
      jeter.setAttribute('aria-label', L('Retirer', 'Remove'));
      jeter.onclick = () => retirer(o.id);
      return el('li', { className: o.cache ? 'cache' : '' }, nom, voir, jeter);
    }));
    $('#styloVide').hidden = objets.length > 0;
  }

  /* ---------- Panneau de droite : l'objet choisi ---------- */
  const champ = (id) => $('#' + id);
  // tout = vrai : aussi les champs qu'on est peut-être en train de taper
  function afficherObjet(tout = true) {
    const o = objet(choisi), f = o && formes.get(o.id);
    $('#styloPanneauObjet').hidden = !o;
    $('#styloPanneauFeuille').hidden = !!o;
    if (!o) return;
    const ecrire = (id, v) => { const c = champ(id); if (tout || document.activeElement !== c) c.value = v; };
    $('#styloObjetTitre').textContent = o.type === 'texte' ? TYPES.texte : o.nom;
    ecrire('styloX', Math.round(o.x * 10) / 10);
    ecrire('styloY', Math.round(o.y * 10) / 10);
    ecrire('styloAngle', Math.round((o.angle || 0) * 10) / 10);
    const echelle = o.type === 'texte' ? 1 : o.echelle;
    ecrire('styloL', f ? Math.round(f.l * echelle * 10) / 10 : '');
    ecrire('styloH', f ? Math.round(f.h * echelle * 10) / 10 : '');
    $('#styloTaille').hidden = o.type === 'texte';
    $('#styloChampsTexte').hidden = o.type !== 'texte';
    $('#styloChampsPhoto').hidden = o.type !== 'photo';
    $('#styloChampStylo').hidden = o.type === 'svg';
    $('#styloNoteSvg').hidden = o.type !== 'svg';
    if (o.type === 'texte') {
      ecrire('styloTexte', o.texte);
      ecrire('styloHauteur', o.hauteur);
      ecrire('styloInterligne', o.interligne);
      ecrire('styloAlignement', o.alignement);
    }
    if (o.type === 'photo') {
      ecrire('styloBlanc', 255 - o.seuil);
      for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === o.mode));
      $('#styloChampsHachures').hidden = o.mode !== 'hachures';
      ecrire('styloEcart', o.ecart);
      ecrire('styloAngleHachures', o.angleHachures);
    }
    choixStylo($('#styloObjetStylo'), o.stylo);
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
  lier('styloBlanc', (o, v) => { o.seuil = 255 - nombre(v, 255 - o.seuil, 1, 254); });
  lier('styloEcart', (o, v) => { o.ecart = nombre(v, o.ecart, 0.3, 10); });
  lier('styloAngleHachures', (o, v) => { o.angleHachures = nombre(v, o.angleHachures, -180, 180); });
  const tourner = (d) => { const o = objet(choisi); if (!o) return; noter(); o.angle = (((o.angle || 0) + d) % 360 + 360) % 360; afficherObjet(); ed.dessiner(); calculer(); };
  $('#styloTourneG').onclick = () => tourner(-90);
  $('#styloTourneD').onclick = () => tourner(90);
  for (const b of document.querySelectorAll('[data-mode]')) b.onclick = () => {
    const o = objet(choisi);
    if (!o || o.mode === b.dataset.mode) return;
    noter();
    o.mode = b.dataset.mode;
    assurerFormes();
    afficherObjet();
    calculer();
  };
  $('#styloDupliquer').onclick = () => choisi && dupliquer(choisi);
  $('#styloRetirerObjet').onclick = () => choisi && retirer(choisi);
  $('#styloFini').onclick = () => choisir(null);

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
      return el('div', {}, pastille(c), el('span', { textContent: L('Couleur du dessin, tracée par', 'Drawing colour, drawn by') }), choix);
    }));
  }
  function afficherStylos() {
    $('#styloListe').replaceChildren(...stylos.map((s, i) => {
      const changer = (f) => () => { noter('stylo-' + s.id); f(); ed.dessiner(); calculer(); };
      const couleur = el('input', { type: 'color', value: '#' + s.couleur });
      couleur.oninput = changer(() => { s.couleur = couleur.value.slice(1).toUpperCase(); });
      couleur.setAttribute('aria-label', L(`Couleur du stylo ${i + 1}`, `Colour of pen ${i + 1}`));
      const nom = el('input', { type: 'text', value: s.nom, maxLength: 24, autocomplete: 'off' });
      nom.oninput = changer(() => { s.nom = nom.value; afficherCouleurs(); afficherObjet(false); });
      nom.setAttribute('aria-label', L(`Nom du stylo ${i + 1}`, `Name of pen ${i + 1}`));
      const profil = el('select', {}, ...PROFILS.map(([v, fr, en]) => new Option(L(fr, en), v, false, v === s.profil)));
      profil.setAttribute('aria-label', L(`Profil du stylo ${i + 1}`, `Profile of pen ${i + 1}`));
      profil.onchange = () => {
        noter();
        s.profil = profil.value;
        if (s.profil !== 'personnalise') Object.assign(s, G.PROFILS[s.profil], G.allure('normal', s.profil)); // Personnalisé part des valeurs d'avant
        afficherStylos();
        calculer();
      };
      // les trois allures toutes faites ; celle qui correspond aux vitesses du stylo est enfoncée
      const allures = el('div', { className: 'choix3' }, ...ALLURES.map(([a, fr, en]) => {
        const v = G.allure(a, s.profil), b = bouton(L(fr, en), () => { noter(); Object.assign(s, v); afficherStylos(); calculer(); });
        b.setAttribute('aria-pressed', String(s.vitesse === v.vitesse && s.trajet === v.trajet && s.z === v.z));
        b.dataset.allure = a;
        return b;
      }));
      allures.setAttribute('aria-label', L(`Allure du stylo ${i + 1}`, `Pace of pen ${i + 1}`));
      const vitesses = VITESSES.map(([k, fr, en, pas]) => {
        const [min, max] = G.BORNES[k], c = el('input', { type: 'number', min, max, step: pas, value: s[k] ?? G.reglages(s)[k] });
        c.oninput = changer(() => { s[k] = Number(c.value); });
        c.onchange = () => { c.value = s[k] = G.reglages(s)[k]; afficherStylos(); }; // ramenée dans ses bornes ; l'allure suit
        return el('label', { className: 'champ' }, el('span', { textContent: L(fr, en) }), c);
      });
      const deplacer = (d) => () => { noter(); [stylos[i], stylos[i + d]] = [stylos[i + d], stylos[i]]; afficherStylos(); calculer(); };
      const haut = bouton('↑', deplacer(-1), L(`Monter le stylo ${i + 1}`, `Move pen ${i + 1} up`)), bas = bouton('↓', deplacer(1), L(`Descendre le stylo ${i + 1}`, `Move pen ${i + 1} down`));
      const oter = el('button', { type: 'button', className: 'icone', onclick: () => { noter(); stylos.splice(i, 1); afficherStylos(); ed.dessiner(); calculer(); } }, icone(POUBELLE));
      oter.setAttribute('aria-label', L(`Retirer le stylo ${i + 1}`, `Remove pen ${i + 1}`));
      [haut.disabled, bas.disabled, oter.disabled] = [i === 0, i === stylos.length - 1, stylos.length === 1];
      const champs = REGLAGES.map(([k, fr, en, pas]) => {
        const [min, max] = G.BORNES[k], c = el('input', { type: 'number', min, max, step: pas, value: s[k], disabled: s.profil !== 'personnalise' });
        if (k === 'appui') c.setAttribute('aria-describedby', 'styloAideAppui');
        c.oninput = changer(() => { s[k] = Number(c.value); });
        c.onchange = () => { c.value = G.reglages(s)[k]; }; // la valeur gardée, ramenée dans ses bornes
        return el('label', { className: 'champ' }, el('span', { textContent: L(fr, en) }), c);
      });
      // la pression visée au calage par le capteur : réglable pour tout profil
      const [pmin, pmax] = G.BORNES.pression, pression = el('input', { type: 'number', min: pmin, max: pmax, step: 5, value: s.pression ?? G.PRESSION });
      pression.oninput = changer(() => { s.pression = Number(pression.value); });
      pression.onchange = () => { pression.value = s.pression = Math.round(Math.min(pmax, Math.max(pmin, Number(pression.value) || G.PRESSION))); };
      pression.setAttribute('aria-describedby', 'styloAideAppui');
      return el('div', { className: 'stylo' }, el('div', { className: 'tete-stylo' }, couleur, nom, oter, profil, haut, bas), allures,
        el('div', { className: 'reglages' }, el('label', { className: 'champ' }, el('span', { textContent: L('Pression (g)', 'Pressure (g)') }), pression), ...vitesses, ...champs));
    }));
    $('#styloAjouter').disabled = stylos.length >= G.STYLOS_MAX;
    afficherCouleurs();
  }
  $('#styloAjouter').onclick = () => {
    noter();
    const libre = COULEURS.find(([c]) => !stylos.some((s) => s.couleur === c)) || COULEURS[0];
    stylos.push(nouveauStylo(libre[0], stylos[0].profil));
    afficherStylos();
    calculer();
  };
  for (const r of document.querySelectorAll('input[name=styloSens]')) r.onchange = () => {
    noter();
    orientation = r.value;
    ed.ajuster();
    calculer();
  };
  $('#styloPrecision').onchange = () => { assurerFormes(); toutAfficher(); };

  function toutAfficher() {
    for (const r of document.querySelectorAll('input[name=styloSens]')) r.checked = r.value === orientation;
    afficherObjets();
    afficherObjet();
    afficherStylos();
    ed.ajuster();
    calculer();
    sauver();
  }

  /* ---------- Calcul du tracé ---------- */
  // La promesse est tenue quand le résultat de ce calcul est arrivé.
  function recalculer() {
    const entree = { orientation, objets: objets.map((o) => ({ ...o })), attribution: Object.fromEntries(attribution), stylos: stylos.map((s) => ({ ...s })),
      genere_par: `OneDrop PrintForge ${versionApp}`.trim() };
    const id = ++demande;
    if (!fil) { montrer(G.composer(entree, formes)); return Promise.resolve(); }
    return new Promise((ok) => { attendus.set(id, ok); fil.postMessage({ id, entree }); });
  }
  function montrer({ resultat: r = null, coupe = false, trop = false, erreur }) {
    resultat = r;
    if (erreur) dire($('#msgStylo'), erreur, 'ko');
    $('#styloCoupe').hidden = !coupe;
    $('#styloTrop').hidden = !trop;
    arreter();
    lecture.t = resultat ? resultat.plan.duree : 0;
    curseur();
    dessiner();
    bilan();
  }
  // un seul calcul par image, même si plusieurs choses changent
  let prevu = false;
  function calculer() {
    sauver();
    if (prevu) return;
    prevu = true;
    requestAnimationFrame(() => { prevu = false; recalculer(); });
  }
  function bilan() {
    if (!resultat) { $('#styloBilan').replaceChildren(el('li', { textContent: RIEN })); return; }
    const p = resultat.plan;
    $('#styloBilan').replaceChildren(...p.stylos.map((s, i) => el('li', {}, pastille(s.couleur), `${i + 1}. ${s.nom}${deux}${mm(s.longueur)}, ${duree(s.duree)}`)),
      el('li', { textContent: L(`Total : ${mm(p.longueur)}, ${duree(p.duree)}, sans les calages sur l’imprimante.`, `Total: ${mm(p.longueur)}, ${duree(p.duree)}, without the setting steps on the printer.`) }));
  }

  /* ---------- Aperçu du tracé : la feuille telle que posée, fond de l'imprimante en haut ---------- */
  const cv = $('#styloApercu'), dpr = Math.max(1, window.devicePixelRatio || 1);
  cv.width = Math.round(240 * dpr);
  cv.height = Math.round(240 * G.FEUILLE.h / G.FEUILLE.l * dpr);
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
    x.setTransform(K, 0, 0, -K, 0, F.h * K); // en mm, y vers le haut
    x.strokeStyle = '#857f74'; // le cadre de la zone, lisible sur le blanc de la feuille (4,0:1)
    x.lineWidth = 0.5;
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
        if (m.z != null || m.attente) continue; // montée, descente, attente
        const c = m.trace ? p : trajets;
        c.moveTo(m.de[0], m.de[1]);
        c.lineTo(tete[0], tete[1]);
      }
    }
    x.lineCap = x.lineJoin = 'round';
    if ($('#styloTrajets').checked) { x.strokeStyle = 'rgba(110, 110, 110, 0.45)'; x.lineWidth = 0.3; x.stroke(trajets); }
    x.lineWidth = 0.6;
    for (const [c, p] of traits) { x.strokeStyle = '#' + c; x.stroke(p); }
    if (tete && lecture.t < resultat.plan.duree) {
      x.beginPath();
      x.arc(tete[0], tete[1], 2, 0, 2 * Math.PI);
      x.strokeStyle = '#0097d4';
      x.lineWidth = 0.8;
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
  const nomFichier = () => { const o = objets.find((v) => v.type !== 'texte'); return o ? o.nom.replace(/\.(svg|png|jpe?g)$/i, '') : L('texte', 'text'); };
  $('#styloEnvoyer').onclick = async (ev) => {
    const m = $('#msgStylo');
    await recalculer();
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
    const envoi = { nom: nomFichier(), texte: resultat.texte, imprimer: true };
    await envoyer(ev.target, m, $('#styloLancer'), 'stylo_envoyer', envoi, true);
    if (m.className.includes('ok')) { dernier = envoi; $('#styloEncore').hidden = false; }
    // version d'essai (compilée hors tag, sans numéro) : envoyée, avec un avertissement
    if (refus === 'essai') m.textContent = L('Version d’essai du firmware : le mode stylo peut manquer. ', 'Test version of the firmware: pen mode may be missing. ') + m.textContent;
  };
  // « Tracer encore » : le dernier fichier envoyé, renvoyé tel quel et lancé (feuille suivante)
  let dernier = null;
  $('#styloEncore').onclick = (ev) => { if (dernier) envoyer(ev.target, $('#msgStylo'), $('#styloLancer'), 'stylo_envoyer', dernier, true); };
  $('#styloEnregistrer').onclick = async () => {
    const m = $('#msgStylo');
    await recalculer();
    if (!resultat) return dire(m, RIEN, 'ko');
    const chemin = await T.dialog.save({ defaultPath: `stylo-${nomFichier()}.gcode`, filters: [{ name: 'G-code', extensions: ['gcode'] }] });
    if (!chemin) return;
    try {
      await invoke('stylo_enregistrer', { chemin, texte: resultat.texte });
      dire(m, L(`${cite(nomDe(chemin))} est enregistré. Mettez-le sur la clé USB de l’imprimante, puis lancez-le depuis Imprimer.`,
        `${cite(nomDe(chemin))} is saved. Put it on the printer’s USB drive, then start it from Print.`), 'ok');
    } catch (e) { dire(m, String(e), 'ko'); }
  };

  /* ---------- Gardé d'une fois sur l'autre, et au changement de langue (qui recharge la page) ---------- */
  // le projet dans « pf-stylo-projet » ; chaque image ou SVG à part (« pf-stylo-c-… »), écrit une seule fois
  const CLE_PROJET = 'pf-stylo-projet', PREFIXE = 'pf-stylo-c-';
  function garderContenu(id) { try { localStorage.setItem(PREFIXE + id, JSON.stringify(contenus.get(id))); } catch { /* plus de place : il ne reviendra pas */ } }
  function sauver() {
    memoire.ecrire(CLE_PROJET, JSON.stringify({ format: 'pfstylo', version: G.PROJET_VERSION, orientation, stylos, attribution: Object.fromEntries(attribution),
      objets, contenus: {}, suivant, reglages: { precision: $('#styloPrecision').value, voir: $('#styloVoirImage').checked, trajets: $('#styloTrajets').checked, vitesse: $('#styloVitesse').value } }));
  }
  // Un projet vérifié (G.lireProjet) devient l'état de l'onglet ; ses images sont décodées puis converties
  function charger(p) {
    orientation = p.orientation;
    stylos = p.stylos.map((s) => ({ ...G.PROFILS.feutre_fin, ...G.allure('normal', s.profil), pression: G.PRESSION, ...s, couleur: s.couleur.toUpperCase() }));
    attribution.clear();
    for (const [c, id] of Object.entries(p.attribution)) attribution.set(c, Number(id));
    // seulement des contenus bien formés : un SVG en texte, une image en data:image
    const bon = (c) => c && ((c.type === 'svg' && typeof c.source === 'string') || (c.type === 'photo' && /^data:image\/(png|jpeg);base64,/.test(c.donnees)));
    for (const [id, c] of Object.entries(p.contenus)) if (bon(c)) contenus.set(id, c);
    for (const o of objets) envoyerForme(o.id, null);
    formes.clear();
    clesFormes.clear();
    objets = p.objets.filter((o) => o.type === 'texte' || bon(contenus.get(o.contenu)));
    choisi = null;
    suivant = Math.max(suivant, Number(p.suivant) || 0, ...stylos.map((s) => s.id), ...objets.map((o) => o.id));
    for (const c of new Set(objets.map((o) => o.contenu))) if (c && contenus.get(c).type === 'photo') chargerPhoto(c);
  }
  function relire() {
    let p;
    try {
      const brut = JSON.parse(memoire.lire(CLE_PROJET));
      if (!brut) return;
      // les contenus, rangés à part
      for (const o of brut.objets || []) if (o.contenu && !brut.contenus[o.contenu]) brut.contenus[o.contenu] = JSON.parse(memoire.lire(PREFIXE + o.contenu) || 'null');
      p = G.lireProjet(brut);
    } catch { return; } // état illisible : on repart de zéro
    charger(p);
    const r = p.reglages || {};
    if (r.precision) $('#styloPrecision').value = r.precision;
    $('#styloVoirImage').checked = !!r.voir;
    $('#styloTrajets').checked = r.trajets !== false;
    if (r.vitesse) $('#styloVitesse').value = r.vitesse;
    // ménage : les contenus que plus aucun objet n'utilise
    try {
      const utiles = new Set(objets.map((o) => PREFIXE + o.contenu));
      for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k.startsWith(PREFIXE) && !utiles.has(k)) localStorage.removeItem(k); }
    } catch { /* rien à ranger */ }
  }

  /* ---------- Projet : un fichier .pfstylo (feuille, stylos, objets, images comprises) ---------- */
  $('#styloProjetEnregistrer').onclick = async () => {
    const m = $('#msgDessin');
    const utiles = Object.fromEntries([...new Set(objets.map((o) => o.contenu).filter(Boolean))].map((c) => [c, contenus.get(c)]));
    const texte = JSON.stringify({ format: 'pfstylo', version: G.PROJET_VERSION, orientation, stylos, attribution: Object.fromEntries(attribution), objets, contenus: utiles, suivant });
    const chemin = await T.dialog.save({ defaultPath: `${nomFichier()}.pfstylo`, filters: [{ name: L('Projet de tracé', 'Drawing project'), extensions: ['pfstylo'] }] });
    if (!chemin) return;
    try { await invoke('stylo_projet_enregistrer', { chemin, texte }); dire(m, L(`${cite(nomDe(chemin))} est enregistré.`, `${cite(nomDe(chemin))} is saved.`), 'ok'); }
    catch (e) { dire(m, String(e), 'ko'); }
  };
  $('#styloProjetOuvrir').onclick = () => $('#styloProjetFichier').click();
  $('#styloProjetFichier').onchange = async (ev) => {
    const f = ev.target.files[0], m = $('#msgDessin');
    ev.target.value = '';
    if (!f) return;
    if (f.size > 60e6) return dire(m, L('Projet trop gros : 60 Mo au plus.', 'Project too big: 60 MB at most.'), 'ko');
    let p;
    try { p = G.lireProjet(await f.text()); }
    catch (e) {
      return dire(m, e.message === 'version' ? L(`${cite(f.name)} vient d’une version plus récente de PrintForge : mettez l’application à jour.`, `${cite(f.name)} comes from a newer PrintForge: update the app.`)
        : L(`${cite(f.name)} n’est pas un projet lisible.`, `${cite(f.name)} is not a readable project.`), 'ko');
    }
    noter();
    charger(p);
    for (const c of new Set(objets.map((o) => o.contenu).filter(Boolean))) garderContenu(c);
    assurerFormes();
    toutAfficher();
    dire(m, L(`${cite(f.name)} est ouvert.`, `${cite(f.name)} is open.`), 'ok');
  };

  relire();
  assurerFormes();
  boutonsHistorique();
  toutAfficher();
})();
