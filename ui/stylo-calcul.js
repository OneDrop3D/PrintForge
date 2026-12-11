/* Fil de calcul de l'onglet Stylo : le tracé de la feuille et la conversion des photos sont faits ici, hors du fil de
   la page, qui reste vive même pour un gros dessin. Messages reçus :
   - { forme: { id, traits, l, h } } : la forme d'un objet (texte, SVG), gardée ici ; sans traits, oubliée ;
   - { image: { cle, img } } : une photo en niveaux de gris, gardée ici ;
   - { photo: { id, cle, reglages, echelle, jeton } } : la convertir en traits → { photo: id, jeton, forme } ;
   - { id, entree } : tout le tracé → { id, resultat, coupe, trop }.
   Une erreur répond { id ou photo, erreur } (erreur : la limite atteinte, ou le message). Calculs : stylo-geo.js. */
importScripts('stylo-police.js', 'stylo-geo.js');
const formes = new Map(), images = new Map();
onmessage = ({ data: m }) => {
  try {
    if (m.forme) { if (m.forme.traits) formes.set(m.forme.id, m.forme); else formes.delete(m.forme.id); return; }
    if (m.image) { images.set(m.image.cle, m.image.img); return; }
    if (m.photo) {
      const f = StyloGeo.formePhoto(images.get(m.photo.cle) || { w: 0, h: 0 }, m.photo.reglages, m.photo.echelle);
      formes.set(m.photo.id, f);
      postMessage({ photo: m.photo.id, jeton: m.photo.jeton, forme: f });
      return;
    }
    postMessage({ id: m.id, ...StyloGeo.composer(m.entree, formes) });
  } catch (e) {
    if (m.photo) formes.delete(m.photo.id);
    postMessage({ id: m.id, photo: m.photo && m.photo.id, jeton: m.photo && m.photo.jeton, erreur: (e && e.limite) || String((e && e.message) || e) });
  }
};
