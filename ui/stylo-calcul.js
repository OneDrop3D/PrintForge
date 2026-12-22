/* Fil de calcul de l'onglet Stylo : le tracé de la feuille et la conversion des photos sont faits ici, hors du fil de
   la page, qui reste vive même pour un gros dessin. Messages reçus :
   - { moteur } : le premier, le moteur (moteur.wasm) déjà compilé par la page ;
   - { forme: { id, traits, l, h } } : la forme d'un objet (texte, SVG), gardée ici ; sans traits, oubliée ;
   - { image: { cle, img } } : une photo en niveaux de gris, gardée ici ;
   - { photo: { id, cle, reglages, echelle, taille?, jeton } } : la convertir en traits → { photo: id, jeton, forme } ; taille : sa
     forme agrandie d'autant (un texte de l'ordinateur) ;
   - { modele: { cle, octets, nom } } : un modèle 3D (STL, 3MF ; octets transférés), lu et gardé → { modele: cle, pieces } (sans
     leurs triangles) ou { modele: cle, erreur: [fr, en] } ;
   - { photo: { id, modele, valeurs, reglages, echelle, jeton } } : l'image du modèle (Stylo3D.image), tracée → { photo: id,
     jeton, forme, image: { w, h, mmParPx } } (la page en tire la taille réelle) ;
   - { vus: entree } : ce que trace le plateau (StyloOutils.traitsVus), gardé pour le Remplissage intelligent ;
   - { region: { id, point, options } } → { region: id, resultat } (StyloOutils.region sur ces traits) ;
     { regionImage: { id, cle, point, options } } → { region: id, resultat } (StyloOutils.regionImage sur l'image gardée) ;
   - { id, entree } : tout le tracé → { id, resultat, coupe, trop }.
   Une erreur répond { id ou photo, erreur } (erreur : la limite atteinte, ou le message). Calculs : moteur/ (Rust). */
importScripts('moteur.js');
const formes = new Map(), images = new Map(), modeles = new Map();
let vus = []; // Remplissage intelligent : ce que trace le plateau choisi (un nouveau tableau à chaque changement : la carte suit)
onmessageerror = () => { throw new Error('message illisible'); }; // arrive à fil.onerror
onmessage = ({ data: m }) => {
  if (m.moteur) { Moteur.charger(m.moteur); return; } // refusé : l'erreur arrive à fil.onerror, et la page calcule elle-même
  try {
    if (m.vus) { vus = StyloOutils.traitsVus(m.vus, formes); return; }
    if (m.region) { postMessage({ region: m.region.id, resultat: StyloOutils.region(vus, m.region.point, m.region.options) }); return; }
    if (m.regionImage) {
      const img = images.get(m.regionImage.cle);
      postMessage({ region: m.regionImage.id, resultat: img ? StyloOutils.regionImage(img, m.regionImage.point, m.regionImage.options) : { raison: 'sansImage' } });
      return;
    }
    // un modèle 3D (chantier E) : lu une fois, gardé par sa clé ; la page reçoit ses pièces, sans leurs triangles
    if (m.modele) {
      try {
        const mo = Stylo3D.lire(m.modele.octets, m.modele.nom);
        modeles.set(m.modele.cle, mo);
        postMessage({ modele: m.modele.cle, pieces: mo.pieces.map(({ id, nom, couleur }) => ({ id, nom, couleur })) });
      } catch (e) { postMessage({ modele: m.modele.cle, erreur: (e && e.raison) || String((e && e.message) || e) }); }
      return;
    }
    // l'image d'un modèle par sa vue et sa méthode, refaite plus fine en mode Trait (12 pixels par trait), puis tracée
    if (m.photo && m.photo.modele) {
      const mo = modeles.get(m.photo.modele), r = m.photo.reglages, v = m.photo.valeurs;
      let img = Stylo3D.image(mo, v);
      const mode = r.mode === 'auto' ? img.mode : r.mode;
      if (mode === 'trait') img = Stylo3D.image(mo, v, { pxParMm: Math.min(20, Math.max(2, 12 / img.epaisseur)) });
      const f = StyloGeo.formePhoto(img, { ...r, mode }, m.photo.echelle);
      formes.set(m.photo.id, f);
      postMessage({ photo: m.photo.id, jeton: m.photo.jeton, forme: f, image: { w: img.w, h: img.h, mmParPx: img.mmParPx } });
      return;
    }
    if (m.forme) { if (m.forme.traits) formes.set(m.forme.id, m.forme); else formes.delete(m.forme.id); return; }
    if (m.image) { images.set(m.image.cle, m.image.img); return; }
    if (m.photo) {
      const k = m.photo.taille, brute = StyloGeo.formePhoto(images.get(m.photo.cle) || { w: 0, h: 0 }, m.photo.reglages, m.photo.echelle);
      // taille : un texte de l'ordinateur garde la hauteur de ses lettres (sa forme agrandie k fois, comme aLaTaille de stylo.js)
      const f = !k ? brute : { ...brute, traits: brute.traits.map((t) => ({ ...t, points: t.points.map(([x, y]) => [x * k, y * k]) })), l: brute.l * k, h: brute.h * k };
      formes.set(m.photo.id, f);
      postMessage({ photo: m.photo.id, jeton: m.photo.jeton, forme: f });
      return;
    }
    postMessage({ id: m.id, ...StyloGeo.composer(m.entree, formes) });
  } catch (e) {
    if (m.photo) formes.delete(m.photo.id);
    const region = m.region || m.regionImage;
    if (region) { postMessage({ region: region.id, resultat: { raison: 'erreur', erreur: String((e && e.message) || e) } }); return; }
    postMessage({ id: m.id, photo: m.photo && m.photo.id, jeton: m.photo && m.photo.jeton, erreur: (e && (e.limite || e.raison)) || String((e && e.message) || e) });
  }
};
