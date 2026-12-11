/* Stylo3D : un modèle 3D (STL, 3MF) changé en image, que les modes de tracé changent ensuite en traits (plan
   PLAN_2026-12-11_printforge_atelier.md §9, chantier E). Sans DOM : page et fil de calcul (stylo-calcul.js le charge déjà).
   Testé par tests/modele3d.mjs. Unités : mm partout ; le repère est celui du fichier (Z vers le haut).

   Stylo3D.lire(octets, nom) → modèle. octets : ArrayBuffer ou Uint8Array (le fichier tel quel) ; nom : son nom (chemin permis).
     { nom, format: 'stl' | '3mf', boite, pieces: [{ id, nom, couleur, triangles, boite }] }
     - nom : celui du fichier sans extension ;
     - id : 'p1', 'p2'… dans l'ordre du fichier (les mêmes à chaque lecture du même fichier : à garder dans le projet) ;
     - nom d'une pièce : celui du fichier (objet, volume, matériau), sinon le nom du fichier ; doublons : « (2) », « (3) »… ;
     - couleur : 'RRGGBB' (3MF : basematerials, colorgroup, ou couleur de l'extrudeur de PrusaSlicer) ou null ;
     - triangles : Float32Array, 9 nombres par triangle (x y z des 3 sommets, mm), toutes transformations appliquées ;
       transférable vers la page (postMessage) ;
     - boite : { x0, y0, z0, x1, y1, z1 } (mm) ; celle du modèle couvre toutes ses pièces.
     STL binaire ou texte : « solid » en tête d'un binaire, nombre de triangles faux, octets en trop, normales fausses
     (les normales ne servent jamais), plusieurs « solid » dans un texte (une seule pièce), polygones coupés en éventail ;
     un STL n'a pas d'unité : le mm ; ses couleurs (octets d'attribut) ne sont pas lues.
     3MF : ZIP (stocké ou deflate, ZIP64, descripteurs, CRC vérifié ; chiffré : refusé), _rels/.rels, 3D/3dmodel.model et
     les .model liés (p:path, extension Production, façon Bambu), objets, maillages, composants, transformations des
     composants et des éléments de <build>, unité (micron, millimeter, centimeter, inch, foot, meter) ; objets « support »
     et « other » ignorés. Pièces : une par volume de PrusaSlicer (Metadata/Slic3r_PE_model.config ; modificateurs,
     volumes négatifs, bloqueurs et forceurs de supports ignorés ; couleur : extruder_colour, sinon filament_colour de
     Metadata/Slic3r_PE.config), sinon une par couleur de triangle (pid, p1, pindex), sinon une par maillage placé.
     Lève Stylo3D.Erreur : message en français ; raison = [fr, en], le texte à montrer (il cite le nom du fichier).

   Stylo3D.REGLAGES : le schéma des réglages (plan §4), à ranger dans « Tracé › Modèles 3D » :
     vue (dessus, dessous, devant, derriere, gauche, droite), methode (silhouette, aretes, coupe), hauteur (curseur en %,
     montré pour la coupe : 0 = le fond, 100 = le côté de la vue ; vue de dessus : du bas au haut). Les pièces cachées ne
     sont pas dans le schéma (la liste dépend du modèle) : valeurs.cachees.

   Stylo3D.image(modele, valeurs, { pxParMm = 20, plafond = LIMITES.pixels }) → image
     valeurs : { vue, methode, hauteur, cachees: [id de pièce…] } ; une valeur absente, null ou vide : celle du schéma.
     pxParMm : pixels par mm du modèle (20 : 0,05 mm par pixel), baissé tout seul pour tenir dans plafond (pixels en
     tout) et dans LIMITES.cote (pixels par côté).
     → { w, h, gris, mmParPx, hauteur, epaisseur, mode, couches? }
     - gris : Uint8Array w × h, ligne par ligne depuis le haut, 0 = le modèle, 255 = le fond (l'image de formePhoto) ;
       le cadre est la boîte du modèle entier dans la vue, plus 2 pixels autour : cacher une pièce, changer la méthode
       ou la hauteur ne le change pas (l'objet ne bouge pas sur la feuille) ;
     - mmParPx : mm du modèle par pixel : l'image fait w × mmParPx mm de large (la taille réelle) ;
     - silhouette : tout ce qu'on voit de la vue, plein ; aretes : le tour, les marches (plus de 0,2 mm, ou une pente de
       plus de 72°) et les arêtes vives (35° et plus) vues, en traits d'environ 0,4 mm ; coupe : le plan perpendiculaire à
       la vue, à hauteur % de la profondeur du modèle, rempli par la règle de l'enroulement non nul (des coques qui se
       chevauchent restent pleines) ;
     - hauteur : la coupe en mm depuis le fond (vue de dessus : depuis le bas), pour l'afficher ;
     - epaisseur : l'épaisseur moyenne des traits du dessin, mm (2 × surface ÷ tour, corrigé des escaliers) ;
     - mode : le mode de tracé conseillé : 'trait' pour les arêtes et pour un dessin aux traits de 3 mm au plus (une
       silhouette murale), 'contours' sinon ;
     - couches : seulement s'il y a de 2 à 16 couleurs parmi les pièces montrées : [{ couleur ('RRGGBB' ou null), gris }]
       dans l'ordre des pièces ; silhouette et arêtes : chaque pixel à la pièce la plus proche de l'œil ; coupe : chaque
       couleur a sa coupe. gris est leur réunion.
     Taille réelle avec formePhoto (qui met PHOTO_COTE mm au plus grand côté, avant l'échelle de l'objet) : l'échelle
     de l'objet vaut max(w, h) × mmParPx ÷ StyloGeo.PHOTO_COTE (moins si le modèle dépasse la zone), et formePhoto reçoit
     cette échelle. Mode Trait : refaire l'image avec pxParMm = 12 ÷ epaisseur (entre 2 et 20) : traits de 12 pixels,
     même précision, dix fois plus vite (mesuré : voiture de 142 mm, 928 ms → 81 ms).

   Stylo3D.LIMITES (au-delà : Stylo3D.Erreur, qui dit le nombre et la limite) : octets (le fichier, 200 Mo), xml (une
   partie du 3MF décompressée, 512 Mo), triangles (3 millions, copies des composants comprises), pieces (500), profondeur
   (composants imbriqués, 32), et sans erreur : pixels (4 millions par image), cote (8 000 pixels), couleurs (16 : au-delà
   dans un maillage, modèle peint ou scanné, une seule pièce à la couleur de l'objet ; parmi les pièces montrées, pas de
   couches). Mac M4, un million de triangles : lu en 30 à 150 ms (STL binaire) ou 1 à 2 s (3MF), 36 Mo gardés (la lecture
   d'un 3MF prend environ 140 Mo de plus le temps de lire) ; une image de 4 millions de pixels : 0,05 à 0,4 s, 60 à 75 Mo
   le temps du calcul.
   Pour les essais aussi : inflate(octets, taille), crc32(octets), lireZip(octets, nom), lireXml(texte, ouvrir, fermer). */
(() => {
  'use strict';

  const LIMITES = { octets: 200e6, xml: 512e6, triangles: 3e6, pieces: 500, pixels: 4e6, cote: 8000, profondeur: 32, couleurs: 16 };
  const MARGE = 2; // pixels blancs autour du modèle : les contours se ferment, l'épaisseur des traits se mesure au bord

  /** Une erreur à montrer : message en français, raison = [fr, en]. */
  class Erreur extends Error {
    constructor(fr, en) { super(fr); this.name = 'Erreur3D'; this.raison = [fr, en]; }
  }
  const nb = (n) => [Math.round(n).toLocaleString('fr-FR'), Math.round(n).toLocaleString('en-GB')];
  const abime = (nom, quoi) => new Erreur(`« ${nom} » est abîmé ou illisible (${quoi}).`, `“${nom}” is damaged or unreadable (${quoi}).`);
  const trop = (quoi, n, max) => new Erreur(`Modèle trop gros : ${nb(n)[0]} ${quoi[0]}, ${nb(max)[0]} au plus.`, `Model too big: ${nb(n)[1]} ${quoi[1]}, ${nb(max)[1]} at most.`);
  const TRIANGLES = ['triangles', 'triangles'];
  const hex = (c) => { const m = /^#?([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(String(c || '').trim()); return m ? m[1].toUpperCase() : null; };

  /* ---------- Lire ---------- */
  function lire(octets, nom = 'modele') {
    const o = octets instanceof Uint8Array ? octets : new Uint8Array(octets);
    nom = String(nom).replace(/^.*[\\/]/, '') || 'modele';
    const base = nom.replace(/\.[^.]*$/, '') || nom;
    if (o.length > LIMITES.octets) throw new Erreur(`« ${nom} » est trop gros : ${nb(o.length / 1e6)[0]} Mo, ${nb(LIMITES.octets / 1e6)[0]} Mo au plus.`,
      `“${nom}” is too big: ${nb(o.length / 1e6)[1]} MB, ${nb(LIMITES.octets / 1e6)[1]} MB at most.`);
    let brutes, format;
    try {
      format = o.length >= 4 && o[0] === 0x50 && o[1] === 0x4b && o[2] === 3 && o[3] === 4 ? '3mf' : 'stl';
      brutes = format === '3mf' ? lire3mf(o, nom, base) : [{ nom: base, couleur: null, triangles: lireStl(o, nom) }];
    } catch (e) {
      if (e instanceof Erreur) throw e;
      throw Object.assign(abime(nom, (e && e.message) || String(e)), { cause: e });
    }
    const pieces = [], vus = new Map(), B = boiteVide();
    for (const p of brutes) {
      const { triangles, boite } = nettoyer(p.triangles);
      if (!triangles.length) continue;
      const n = (vus.get(p.nom) || 0) + 1;
      vus.set(p.nom, n);
      pieces.push({ id: 'p' + (pieces.length + 1), nom: n > 1 ? `${p.nom} (${n})` : p.nom, couleur: p.couleur, triangles, boite });
      etendre(B, boite);
    }
    if (!pieces.length) throw new Erreur(`« ${nom} » ne contient aucun triangle à dessiner.`, `“${nom}” has no triangle to draw.`);
    if (pieces.length > LIMITES.pieces) throw trop(['pièces', 'parts'], pieces.length, LIMITES.pieces);
    return { nom: base, format, boite: B, pieces };
  }
  const boiteVide = () => ({ x0: Infinity, y0: Infinity, z0: Infinity, x1: -Infinity, y1: -Infinity, z1: -Infinity });
  function etendre(B, b) {
    B.x0 = Math.min(B.x0, b.x0); B.y0 = Math.min(B.y0, b.y0); B.z0 = Math.min(B.z0, b.z0);
    B.x1 = Math.max(B.x1, b.x1); B.y1 = Math.max(B.y1, b.y1); B.z1 = Math.max(B.z1, b.z1);
  }
  // Les triangles à un nombre illisible (NaN, infini, au-delà d'un km) sont ôtés ; la boîte de ceux qui restent
  function nettoyer(t) {
    const b = boiteVide();
    let n = 0;
    for (let i = 0; i < t.length; i += 9) {
      let ok = true;
      for (let k = 0; k < 9; k++) { const v = t[i + k]; if (!(v >= -1e6 && v <= 1e6)) { ok = false; break; } }
      if (!ok) continue;
      if (n !== i) t.copyWithin(n, i, i + 9);
      for (let k = 0; k < 9; k += 3) {
        const x = t[n + k], y = t[n + k + 1], z = t[n + k + 2];
        if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y; if (z < b.z0) b.z0 = z; if (z > b.z1) b.z1 = z;
      }
      n += 9;
    }
    return { triangles: n === t.length ? t : t.slice(0, n), boite: b };
  }

  /* ---------- STL ---------- */
  // Binaire : 80 octets d'en-tête, le nombre de triangles, puis 50 octets par triangle (normale, 3 sommets, 2 octets).
  // La taille du fichier décide : bien des binaires commencent par « solid » (comme un STL texte).
  function lireStl(o, nom) {
    const dv = new DataView(o.buffer, o.byteOffset, o.byteLength);
    const max = o.length >= 84 ? Math.floor((o.length - 84) / 50) : -1, annonce = max >= 0 ? dv.getUint32(80, true) : -1;
    if (max >= 0 && annonce === max && o.length === 84 + 50 * max) return stlBinaire(dv, max);
    if (estTexte(o)) { const t = stlTexte(o); if (t.length || max <= 0) return t; }
    if (annonce > 0 && annonce <= max) return stlBinaire(dv, annonce); // des octets en trop à la fin
    if (max > 0 && o.length === 84 + 50 * max) return stlBinaire(dv, max); // le nombre annoncé est faux
    throw new Erreur(`« ${nom} » n’est ni un STL ni un 3MF lisible.`, `“${nom}” is not a readable STL or 3MF file.`);
  }
  function stlBinaire(dv, n) {
    if (n > LIMITES.triangles) throw trop(TRIANGLES, n, LIMITES.triangles);
    const t = new Float32Array(9 * n);
    for (let i = 0, p = 96, q = 0; i < n; i++, p += 50) for (let k = 0; k < 36; k += 4) t[q++] = dv.getFloat32(p + k, true);
    return t;
  }
  // Un texte : « solid » au début, et pas d'octet de contrôle dans le premier kilo-octet (un binaire en a vite)
  function estTexte(o) {
    let i = o[0] === 0xef && o[1] === 0xbb && o[2] === 0xbf ? 3 : 0;
    while (i < o.length && o[i] <= 32) i++;
    if (String.fromCharCode(...o.subarray(i, i + 5)).toLowerCase() !== 'solid') return false;
    for (let k = 0, n = Math.min(o.length, 1024); k < n; k++) if (o[k] < 9 || (o[k] > 13 && o[k] < 32)) return false;
    return true;
  }
  // facet normal … outer loop, vertex x y z (3 fois, ou plus : un polygone, coupé en éventail), endloop, endfacet
  function stlTexte(o) {
    const s = new TextDecoder().decode(o), sortie = [];
    let poly = [];
    const fermer = () => {
      for (let k = 6; k + 2 < poly.length; k += 3) sortie.push(poly[0], poly[1], poly[2], poly[k - 3], poly[k - 2], poly[k - 1], poly[k], poly[k + 1], poly[k + 2]);
      poly = [];
      if (sortie.length > 9 * LIMITES.triangles) throw trop(TRIANGLES, sortie.length / 9, LIMITES.triangles);
    };
    for (const m of s.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)|endloop|endfacet/gi)) {
      if (m[1] !== undefined) poly.push(+m[1], +m[2], +m[3]); else fermer();
    }
    fermer();
    return new Float32Array(sortie);
  }

  /* ---------- ZIP (le 3MF en est un) ---------- */
  /** Le répertoire central : chemin en minuscules (les noms des parties d'un 3MF ignorent la casse) → entrée. */
  function lireZip(o, nom) {
    const dv = new DataView(o.buffer, o.byteOffset, o.byteLength);
    const u16 = (p) => dv.getUint16(p, true), u32 = (p) => dv.getUint32(p, true), u64 = (p) => u32(p) + u32(p + 4) * 2 ** 32;
    let e = -1;
    for (let i = o.length - 22; i >= Math.max(0, o.length - 22 - 65535); i--) if (u32(i) === 0x06054b50) { e = i; break; }
    if (e < 0) throw abime(nom, 'ZIP');
    let n = u16(e + 10), p = u32(e + 16);
    if (n === 0xffff || p === 0xffffffff) { // ZIP64 : le vrai répertoire est décrit plus haut
      if (e < 20 || u32(e - 20) !== 0x07064b50) throw abime(nom, 'ZIP64');
      const r = u64(e - 12);
      if (u32(r) !== 0x06064b50) throw abime(nom, 'ZIP64');
      n = u64(r + 32);
      p = u64(r + 48);
    }
    const entrees = new Map(), utf8 = new TextDecoder();
    for (let k = 0; k < n; k++) {
      if (u32(p) !== 0x02014b50) throw abime(nom, 'ZIP');
      const ln = u16(p + 28), lx = u16(p + 30), lc = u16(p + 32);
      let comp = u32(p + 20), taille = u32(p + 24), local = u32(p + 42);
      // ZIP64 : les valeurs trop grandes sont dans le champ 0x0001, dans cet ordre
      for (let x = p + 46 + ln, fin = x + lx; x + 4 <= fin; x += 4 + u16(x + 2)) {
        if (u16(x) !== 1) continue;
        let y = x + 4;
        if (taille === 0xffffffff) { taille = u64(y); y += 8; }
        if (comp === 0xffffffff) { comp = u64(y); y += 8; }
        if (local === 0xffffffff) local = u64(y);
      }
      const chemin = utf8.decode(o.subarray(p + 46, p + 46 + ln));
      entrees.set(chemin.toLowerCase(), { chemin, drapeaux: u16(p + 8), methode: u16(p + 10), crc: u32(p + 16), comp, taille, local });
      p += 46 + ln + lx + lc;
    }
    return entrees;
  }
  // Le contenu d'une entrée, décompressé et vérifié (taille et CRC)
  function extraire(o, en, nom) {
    const dv = new DataView(o.buffer, o.byteOffset, o.byteLength), p = en.local;
    if (dv.getUint32(p, true) !== 0x04034b50) throw abime(nom, 'ZIP');
    if (en.drapeaux & 1) throw new Erreur(`« ${nom} » est chiffré : il ne peut pas être lu.`, `“${nom}” is encrypted: it cannot be read.`);
    if (en.taille > LIMITES.xml) throw trop(['octets dans « ' + en.chemin + ' »', 'bytes in “' + en.chemin + '”'], en.taille, LIMITES.xml);
    const d = p + 30 + dv.getUint16(p + 26, true) + dv.getUint16(p + 28, true);
    if (d + en.comp > o.length) throw abime(nom, 'ZIP');
    const brut = o.subarray(d, d + en.comp);
    let s;
    if (en.methode === 0) s = brut;
    else if (en.methode === 8) s = inflate(brut, en.taille);
    else throw new Erreur(`« ${nom} » est compressé d’une façon non prise en charge (méthode ${en.methode}).`, `“${nom}” uses an unsupported compression (method ${en.methode}).`);
    if (s.length !== en.taille || crc32(s) !== en.crc) throw abime(nom, 'CRC');
    return s;
  }

  /* Inflate (RFC 1951) : blocs stockés, Huffman fixe et dynamique. taille : celle annoncée par le ZIP, jamais dépassée
     (une « bombe » s'arrête là). Une table par code : pour chaque mot de max bits lus à l'envers, (symbole << 4) | longueur. */
  const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const ORDRE = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  function huffman(longueurs) {
    const compte = new Uint16Array(16);
    let max = 0;
    for (const l of longueurs) { compte[l]++; if (l > max) max = l; }
    compte[0] = 0;
    for (let l = 1, reste = 1; l < 16; l++) { reste = 2 * reste - compte[l]; if (reste < 0) throw new Error('deflate'); } // trop de codes
    const prochain = new Uint16Array(16), t = new Uint16Array(1 << max);
    for (let l = 1, code = 0; l < 16; l++) { code = (code + compte[l - 1]) << 1; prochain[l] = code; }
    longueurs.forEach((l, s) => {
      if (!l) return;
      let c = prochain[l]++, r = 0;
      for (let k = 0; k < l; k++) { r = (r << 1) | (c & 1); c >>= 1; }
      for (let x = r; x < t.length; x += 1 << l) t[x] = (s << 4) | l;
    });
    return { t, max, masque: (1 << max) - 1 };
  }
  let FIXES = null;
  function inflate(src, taille) {
    const out = new Uint8Array(taille), n = src.length;
    let o = 0, p = 0, b = 0, nb = 0, dernier = 0;
    const bits = (k) => {
      while (nb < k) { b |= (src[p++] | 0) << nb; nb += 8; }
      const v = b & ((1 << k) - 1);
      b >>>= k; nb -= k;
      return v;
    };
    const symbole = (h) => {
      while (nb < h.max) { b |= (src[p++] | 0) << nb; nb += 8; }
      const e = h.t[b & h.masque], l = e & 15;
      if (!l) throw new Error('deflate');
      b >>>= l; nb -= l;
      return e >> 4;
    };
    do {
      if (p > n + 4) throw new Error('deflate'); // au-delà de la fin : données tronquées
      dernier = bits(1);
      const type = bits(2);
      if (type === 0) {
        b >>>= nb & 7; nb -= nb & 7; // bloc stocké : aligné sur l'octet ; les octets entiers du tampon sont rendus
        p -= nb >> 3; b = 0; nb = 0;
        if (p + 4 > n) throw new Error('deflate');
        const len = src[p] | (src[p + 1] << 8);
        if ((len ^ 0xffff) !== (src[p + 2] | (src[p + 3] << 8)) || p + 4 + len > n || o + len > taille) throw new Error('deflate');
        out.set(src.subarray(p + 4, p + 4 + len), o);
        o += len; p += 4 + len;
        continue;
      }
      let lit, dist;
      if (type === 1) {
        if (!FIXES) {
          const l = new Uint8Array(288).fill(8, 0, 144).fill(9, 144, 256).fill(7, 256, 280).fill(8, 280, 288);
          FIXES = [huffman(l), huffman(new Uint8Array(30).fill(5))];
        }
        [lit, dist] = FIXES;
      } else if (type === 2) {
        const hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
        if (hlit > 286 || hdist > 30) throw new Error('deflate');
        const ll = new Uint8Array(19);
        for (let i = 0; i < hclen; i++) ll[ORDRE[i]] = bits(3);
        const tc = huffman(ll), L = new Uint8Array(hlit + hdist);
        for (let i = 0; i < L.length;) {
          const s = symbole(tc);
          if (s < 16) { L[i++] = s; continue; }
          let r, v = 0;
          if (s === 16) { if (!i) throw new Error('deflate'); v = L[i - 1]; r = 3 + bits(2); } else r = s === 17 ? 3 + bits(3) : 11 + bits(7);
          if (i + r > L.length) throw new Error('deflate');
          L.fill(v, i, i + r);
          i += r;
        }
        if (!L[256]) throw new Error('deflate');
        lit = huffman(L.subarray(0, hlit));
        dist = huffman(L.subarray(hlit));
      } else throw new Error('deflate');
      for (;;) {
        let s = symbole(lit);
        if (s < 256) { if (o >= taille) throw new Error('deflate'); out[o++] = s; continue; }
        if (s === 256) break;
        s -= 257;
        if (s >= 29) throw new Error('deflate');
        const len = LBASE[s] + bits(LEXT[s]), ds = symbole(dist);
        if (ds >= 30) throw new Error('deflate');
        const d = DBASE[ds] + bits(DEXT[ds]);
        if (d > o || o + len > taille) throw new Error('deflate');
        if (d >= len && len > 32) out.copyWithin(o, o - d, o - d + len);
        else for (let k = 0; k < len; k++) out[o + k] = out[o - d + k]; // les copies qui se chevauchent : octet par octet
        o += len;
      }
    } while (!dernier);
    if (o !== taille || p - (nb >> 3) > n) throw new Error('deflate');
    return out;
  }
  const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
  function crc32(d) {
    let c = -1;
    for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 255] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  }

  /* ---------- XML sans DOM ---------- */
  const ENTITES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
  const entites = (v) => v.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] !== '#' ? ENTITES[e] ?? m : String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1))));
  /** Parcourt un XML : ouvrir(nom, attributs) à chaque balise ouvrante ou vide, fermer(nom) à chaque balise fermante et
      juste après une balise vide. Noms sans leur préfixe (« m:color » → « color », « p:path » → « path »). Commentaires,
      CDATA, instructions, DOCTYPE et texte sautés. Lève une Error sur un XML coupé. */
  function lireXml(s, ouvrir, fermer = () => {}) {
    const n = s.length, local = (q) => q.slice(q.indexOf(':') + 1);
    let i = 0;
    for (;;) {
      const a = s.indexOf('<', i);
      if (a < 0) return;
      const c = s.charCodeAt(a + 1);
      if (c === 47) { // </nom>
        const b = s.indexOf('>', a);
        if (b < 0) throw new Error('XML');
        fermer(local(s.slice(a + 2, b).trim()));
        i = b + 1;
        continue;
      }
      if (c === 33 || c === 63) { // <!-- -->, <![CDATA[ ]]>, <!DOCTYPE >, <? ?>
        const fin = s.startsWith('<!--', a) ? '-->' : s.startsWith('<![CDATA[', a) ? ']]>' : c === 63 ? '?>' : '>', b = s.indexOf(fin, a + 2);
        if (b < 0) throw new Error('XML');
        i = b + fin.length;
        continue;
      }
      let j = a + 1;
      while (j < n) { const d = s.charCodeAt(j); if (d === 62 || d === 47 || d <= 32) break; j++; }
      const nom = local(s.slice(a + 1, j)), at = {};
      for (;;) {
        while (j < n && s.charCodeAt(j) <= 32) j++;
        if (j >= n) throw new Error('XML');
        const d = s.charCodeAt(j);
        if (d === 62) { ouvrir(nom, at); i = j + 1; break; }
        if (d === 47) {
          if (s.charCodeAt(j + 1) !== 62) throw new Error('XML');
          ouvrir(nom, at); fermer(nom); i = j + 2; break;
        }
        const e = s.indexOf('=', j);
        let q = e + 1;
        while (q < n && s.charCodeAt(q) <= 32) q++;
        const g = s[q], f = e < 0 || (g !== '"' && g !== "'") ? -1 : s.indexOf(g, q + 1);
        if (f < 0) throw new Error('XML');
        const v = s.slice(q + 1, f);
        at[local(s.slice(j, e).trim())] = v.indexOf('&') < 0 ? v : entites(v);
        j = f + 1;
      }
    }
  }

  /* ---------- 3MF ---------- */
  const UNITES = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };
  const IDENTITE = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
  // une transformation du 3MF : « m00 m01 m02 m10 m11 m12 m20 m21 m22 m30 m31 m32 », un point en ligne : p' = p × M
  function matrice(t) {
    if (t === undefined || !t.trim()) return IDENTITE;
    const m = t.trim().split(/\s+/).map(Number);
    if (m.length !== 12 || !m.every(Number.isFinite)) throw new Error('transform');
    return m;
  }
  // a puis b
  const composer = (a, b) => [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
    a[9] * b[0] + a[10] * b[3] + a[11] * b[6] + b[9], a[9] * b[1] + a[10] * b[4] + a[11] * b[7] + b[10], a[9] * b[2] + a[10] * b[5] + a[11] * b[8] + b[11]];

  // Un fichier .model : objets (maillage et/ou composants), groupes de couleurs, éléments de <build>, unité.
  // Chaque triangle garde le code de sa propriété (0 : celle de l'objet, pid et pindex) : les couleurs se lisent ensuite.
  function lireModele(s) {
    const m = { unite: 1, objets: new Map(), items: [], groupes: new Map() };
    let objet = null, groupe = null;
    lireXml(s, (n, a) => {
      if (n === 'vertex') { if (objet && objet.sommets) objet.sommets.push(+a.x, +a.y, +a.z); }
      else if (n === 'triangle') {
        if (!objet || !objet.tri) return;
        objet.tri.push(+a.v1, +a.v2, +a.v3);
        let k = 0;
        if (a.pid !== undefined || a.p1 !== undefined) {
          const cle = (a.pid ?? objet.pid) + '/' + (a.p1 ?? objet.pindex);
          k = objet.cles.get(cle);
          if (k === undefined) objet.cles.set(cle, (k = objet.cles.size));
        }
        objet.prop.push(k);
      } else if (n === 'object') {
        objet = { id: a.id, type: a.type || 'model', nom: a.name || '', pid: a.pid ?? '', pindex: a.pindex ?? '0', sommets: null, tri: null, prop: null, cles: null, composants: [] };
        objet.cles = new Map([[objet.pid + '/' + objet.pindex, 0]]);
        m.objets.set(a.id, objet);
      } else if (n === 'mesh') { if (objet) { objet.sommets = []; objet.tri = []; objet.prop = []; } }
      else if (n === 'component') { if (objet) objet.composants.push({ id: a.objectid, chemin: a.path, m: matrice(a.transform) }); }
      else if (n === 'item') m.items.push({ id: a.objectid, chemin: a.path, m: matrice(a.transform) });
      else if (n === 'basematerials' || n === 'colorgroup') m.groupes.set(a.id, (groupe = []));
      else if (n === 'base') { if (groupe) groupe.push({ hex: hex(a.displaycolor), nom: a.name || '' }); }
      else if (n === 'color') { if (groupe) groupe.push({ hex: hex(a.color), nom: '' }); }
      else if (n === 'model') { m.unite = UNITES[a.unit || 'millimeter']; if (!m.unite) throw new Error('unit ' + a.unit); }
    }, (n) => { if (n === 'object') objet = null; else if (n === 'basematerials' || n === 'colorgroup') groupe = null; });
    return m;
  }

  // PrusaSlicer : les volumes de chaque objet (triangles firstid → lastid de son maillage, extrudeur, sorte), et les
  // couleurs des extrudeurs (« ; filament_colour = #FF8000;#DB5182 » ; extruder_colour d'abord, quand elle est remplie)
  function lirePrusa(config, reglages) {
    const objets = new Map();
    if (config) {
      let ob = null, vol = null;
      lireXml(config, (n, a) => {
        if (n === 'object') objets.set(a.id, (ob = { extrudeur: 0, nom: '', volumes: [] }));
        else if (n === 'volume' && ob) ob.volumes.push((vol = { debut: +a.firstid, fin: +a.lastid, nom: '', extrudeur: 0, sorte: 'ModelPart' }));
        else if (n === 'metadata' && ob) {
          const c = vol || ob, v = a.value ?? '';
          if (a.key === 'name') c.nom = v;
          else if (a.key === 'extruder') c.extrudeur = Math.max(0, Math.floor(+v) || 0);
          else if (vol && a.key === 'modifier' && v === '1') vol.sorte = 'ParameterModifier'; // ancien PrusaSlicer
          else if (vol && a.key === 'volume_type') vol.sorte = v;
        }
      }, (n) => { if (n === 'volume') vol = null; else if (n === 'object') ob = vol = null; });
    }
    const liste = (cle) => { const r = new RegExp(`^;\\s*${cle}\\s*=(.*)$`, 'm').exec(reglages || ''); return r ? r[1].split(';').map((c) => c.trim().replace(/^"(.*)"$/, '$1')) : []; };
    const fil = liste('filament_colour'), ext = liste('extruder_colour');
    return { objets, couleurs: Array.from({ length: Math.max(fil.length, ext.length) }, (_, i) => hex(ext[i]) || hex(fil[i])) };
  }

  function lire3mf(o, nom, base) {
    const zip = lireZip(o, nom), utf8 = new TextDecoder(), norme = (c) => String(c).replace(/^\//, '').toLowerCase();
    // un nom de partie est écrit encodé (« %20 ») dans le ZIP ; certains logiciels l'y écrivent en clair
    const decode = (c) => { try { return decodeURIComponent(c); } catch { return c; } };
    const texte = (chemin) => { const e = zip.get(norme(chemin)) || zip.get(decode(norme(chemin))); return e ? utf8.decode(extraire(o, e, nom)) : null; };
    let racine = '3D/3dmodel.model';
    const rels = texte('_rels/.rels');
    if (rels) lireXml(rels, (n, a) => { if (n === 'Relationship' && /\/3dmodel$/i.test(a.Type || '') && a.Target) racine = a.Target; });
    racine = norme(racine);
    if (!zip.has(racine)) racine = [...zip.keys()].find((k) => k.endsWith('.model'));
    if (!racine) throw new Erreur(`« ${nom} » n’a pas de modèle 3D : ce n’est pas un 3MF.`, `“${nom}” has no 3D model: it is not a 3MF file.`);
    const fichiers = new Map();
    const modele = (chemin) => {
      if (!fichiers.has(chemin)) { const s = texte(chemin); if (s === null) throw abime(nom, chemin); fichiers.set(chemin, lireModele(s)); }
      return fichiers.get(chemin);
    };
    const principal = modele(racine), u = principal.unite;
    const prusa = lirePrusa(texte('Metadata/Slic3r_PE_model.config'), texte('Metadata/Slic3r_PE.config'));
    // les maillages placés : chaque élément de <build>, en suivant ses composants (un même objet peut servir plusieurs fois)
    const feuilles = [];
    let visites = 0, total = 0;
    const parcourir = (chemin, id, M, prof, nomHaut) => {
      if (prof > LIMITES.profondeur) throw abime(nom, 'components');
      if (++visites > 1e5) throw trop(['objets placés', 'placed objects'], visites, 1e5);
      const f = modele(chemin), ob = f.objets.get(id);
      if (!ob) throw abime(nom, 'objectid ' + id);
      if (ob.type === 'support' || ob.type === 'other') return;
      const nomOb = ob.nom || nomHaut;
      if (ob.tri && ob.tri.length) {
        feuilles.push({ ob, M, f, nom: nomOb, prusa: chemin === racine ? prusa.objets.get(id) : null, couleursPrusa: prusa.couleurs });
        total += ob.tri.length / 3;
        if (total > LIMITES.triangles) throw trop(TRIANGLES, total, LIMITES.triangles);
      }
      for (const c of ob.composants) parcourir(c.chemin ? norme(c.chemin) : chemin, c.id, composer(c.m, M), prof + 1, nomOb);
    };
    principal.items.forEach((it, k) => parcourir(it.chemin ? norme(it.chemin) : racine, it.id, it.m, 0, `${base} ${k + 1}`));
    if (principal.items.length === 1) for (const fe of feuilles) if (fe.nom === `${base} 1`) fe.nom = base;
    const pieces = [];
    for (const fe of feuilles) for (const g of groupes(fe)) pieces.push({ nom: g.nom, couleur: g.couleur, triangles: placer(fe.ob, fe.M, u, g.tris) });
    return pieces;
  }
  // Les pièces d'un maillage placé : ses volumes PrusaSlicer, sinon ses couleurs, sinon lui seul. tris : les numéros
  // de ses triangles (null : tous).
  function groupes({ ob, f, nom, prusa: pr, couleursPrusa }) {
    const n = ob.tri.length / 3, suite = (a, b) => Uint32Array.from({ length: b - a + 1 }, (_, i) => a + i);
    if (pr && pr.volumes.length) {
      const parts = pr.volumes.filter((v) => v.sorte === 'ModelPart'), g = [];
      for (const v of parts) {
        const a = Math.max(0, v.debut), b = Math.min(n - 1, v.fin), e = v.extrudeur || pr.extrudeur || 1;
        if (b >= a) g.push({ nom: (parts.length > 1 && v.nom) || pr.nom || nom || v.nom, couleur: couleursPrusa[e - 1] ?? null, tris: suite(a, b) });
      }
      return g;
    }
    const cles = [...ob.cles.keys()].map((cle) => { const [pid, i] = cle.split('/'), g = f.groupes.get(pid); return (g && g[+i]) || null; });
    const parHex = new Map(), code = cles.map((c) => { const h = c ? c.hex : null; if (!parHex.has(h)) parHex.set(h, { nom: c ? c.nom : '', couleur: h, compte: 0 }); return parHex.get(h); });
    for (const k of ob.prop) code[k].compte++;
    const liste = [...parHex.values()].filter((g) => g.compte);
    // shortcut: au-delà de LIMITES.couleurs dans un maillage (modèle peint ou scanné), une seule pièce à la couleur de l'objet
    if (liste.length === 1 || liste.length > LIMITES.couleurs) return [{ nom, couleur: liste.length === 1 ? liste[0].couleur : code[0].couleur, tris: null }];
    for (const g of liste) { g.tris = new Uint32Array(g.compte); g.compte = 0; g.nom = g.couleur ? `${nom} — ${g.nom || '#' + g.couleur}` : nom; }
    ob.prop.forEach((k, i) => { const g = code[k]; g.tris[g.compte++] = i; });
    return liste;
  }
  // Les triangles d'un maillage, transformés (M, puis l'unité) ; un sommet qui n'existe pas rend son triangle illisible
  function placer(ob, M, u, tris) {
    const S = ob.sommets, T = ob.tri, nS = S.length / 3, n = tris ? tris.length : T.length / 3, t = new Float32Array(9 * n);
    for (let k = 0, q = 0; k < n; k++) {
      const i = tris ? tris[k] : k;
      for (let c = 0; c < 3; c++, q += 3) {
        const v = T[3 * i + c];
        if (!(v >= 0 && v < nS)) { t[q] = t[q + 1] = t[q + 2] = NaN; continue; }
        const x = S[3 * v], y = S[3 * v + 1], z = S[3 * v + 2];
        t[q] = (x * M[0] + y * M[3] + z * M[6] + M[9]) * u;
        t[q + 1] = (x * M[1] + y * M[4] + z * M[7] + M[10]) * u;
        t[q + 2] = (x * M[2] + y * M[5] + z * M[8] + M[11]) * u;
      }
    }
    return t;
  }

  /* ---------- Réglages ---------- */
  const REGLAGES = [
    { id: 'vue', nom: ['Vue', 'View'], type: 'choix', defaut: 'dessus', niveau: 'simple',
      aide: ['D’où le modèle est regardé. Une silhouette murale se dessine vue de dessus.', 'Where the model is seen from. A wall silhouette is drawn from the top.'],
      choix: [{ id: 'dessus', nom: ['Dessus', 'Top'] }, { id: 'dessous', nom: ['Dessous', 'Bottom'] }, { id: 'devant', nom: ['Devant', 'Front'] },
        { id: 'derriere', nom: ['Derrière', 'Back'] }, { id: 'gauche', nom: ['Gauche', 'Left'] }, { id: 'droite', nom: ['Droite', 'Right'] }] },
    { id: 'methode', nom: ['Ce qui est dessiné', 'What is drawn'], type: 'choix', defaut: 'silhouette', niveau: 'simple',
      aide: ['Silhouette : la forme pleine vue de là (une silhouette murale, tracée par le milieu de ses traits). Arêtes : le tour et les bords '
        + 'des reliefs, en traits fins (une pièce avec des marches). Coupe : le modèle tranché à une hauteur, comme une couche à l’impression.',
        'Silhouette: the solid shape seen from there (a wall silhouette, drawn along the middle of its lines). Edges: the outline and the edges '
        + 'of the reliefs, as thin lines (a part with steps). Section: the model sliced at one height, like a printed layer.'],
      choix: [{ id: 'silhouette', nom: ['Silhouette', 'Silhouette'] }, { id: 'aretes', nom: ['Arêtes', 'Edges'] }, { id: 'coupe', nom: ['Coupe', 'Section'] }] },
    { id: 'hauteur', nom: ['Hauteur de la coupe', 'Section height'], type: 'curseur', unite: '%', min: 0, max: 100, pas: 0.5, defaut: 50, niveau: 'simple',
      aide: ['Où le modèle est tranché : 0 % au fond, 100 % du côté de la vue. Vue de dessus : 0 % en bas, 100 % en haut.',
        'Where the model is sliced: 0% at the far side, 100% at the side seen. Top view: 0% at the bottom, 100% at the top.'],
      bornes: [['au fond', 'far side'], ['côté vue', 'near side']], si: { reglage: 'methode', vaut: 'coupe' } },
  ];
  const DEFAUTS = Object.fromEntries(REGLAGES.map((r) => [r.id, r.defaut]));

  /* ---------- Image ---------- */
  // Chaque vue : u (vers la droite de l'image) = su × coordonnée iu, v (vers le haut) = sv × iv, d (vers l'œil) = sd × id
  const VUES = {
    dessus: [0, 1, 1, 1, 2, 1], dessous: [0, -1, 1, 1, 2, -1], devant: [0, 1, 2, 1, 1, -1],
    derriere: [0, -1, 2, 1, 1, 1], gauche: [1, -1, 2, 1, 0, -1], droite: [1, 1, 2, 1, 0, 1],
  };
  function image(modele, valeurs = {}, { pxParMm = 20, plafond = LIMITES.pixels } = {}) {
    const v = { ...DEFAUTS };
    for (const [c, x] of Object.entries(valeurs || {})) if (x !== undefined && x !== null && x !== '') v[c] = x;
    const [iu, su, iv, sv, id, sd] = VUES[v.vue] || VUES.dessus, pct = Number.isFinite(+v.hauteur) ? Math.min(Math.max(+v.hauteur, 0), 100) : DEFAUTS.hauteur;
    const cachees = new Set(v.cachees || []), pieces = modele.pieces.filter((p) => !cachees.has(p.id));
    const B = modele.boite, lo = [B.x0, B.y0, B.z0], hi = [B.x1, B.y1, B.z1], etendue = (i, s) => (s > 0 ? [lo[i], hi[i]] : [-hi[i], -lo[i]]);
    const [U0, U1] = etendue(iu, su), [V0, V1] = etendue(iv, sv), [D0, D1] = etendue(id, sd);
    // la taille : pxParMm, baissé pour tenir dans le plafond de pixels et la longueur d'un côté
    let k = Number(pxParMm) > 0 ? Math.min(Number(pxParMm), 1000) : 20;
    const cap = Math.max(1e4, Number(plafond) || LIMITES.pixels), dims = () => [Math.ceil((U1 - U0) * k) + 2 * MARGE, Math.ceil((V1 - V0) * k) + 2 * MARGE];
    let [w, h] = dims();
    while (w * h > cap || Math.max(w, h) > LIMITES.cote) { k *= Math.min(0.99, Math.sqrt(cap / (w * h)), LIMITES.cote / Math.max(w, h)); [w, h] = dims(); }
    // pixels : X = (u − ox) k, Y = (oy − v) k ; le centre du pixel (i, j) est en (i + ½, j + ½)
    const P = { ax: su * k, bx: -(U0 - MARGE / k) * k, ay: -sv * k, by: (V1 + MARGE / k) * k, iu, iv, id, sd, w, h };
    // une couche par couleur ; au-delà de LIMITES.couleurs, une seule (un masque plein par couleur coûterait trop)
    let couleurs = [...new Set(pieces.map((p) => p.couleur))];
    if (couleurs.length > LIMITES.couleurs) couleurs = [null];
    const couche = pieces.map((p) => Math.max(1, couleurs.indexOf(p.couleur) + 1));
    const plan = D0 + pct / 100 * (D1 - D0), eps = Math.max(1e-4, (D1 - D0) * 1e-4);
    const nc = couleurs.length, masques = v.methode === 'coupe' ? trancher(pieces, couche, nc, P, Math.min(Math.max(plan, D0 + eps), D1 - eps))
      : v.methode === 'aretes' ? aretes(remplir(pieces, couche, P, true), w, h, k, nc) : separer(remplir(pieces, couche, P, nc > 1).qui, nc);
    const gris = new Uint8Array(w * h).fill(255), tout = new Uint8Array(w * h);
    for (const m of masques) for (let q = 0; q < m.length; q++) if (m[q]) { gris[q] = 0; tout[q] = 1; }
    const epaisseur = epaisseurDe(tout, w) / k, mode = v.methode === 'aretes' || (epaisseur > 0 && epaisseur <= 3) ? 'trait' : 'contours';
    const res = { w, h, gris, mmParPx: 1 / k, hauteur: plan - D0, epaisseur, mode };
    if (couleurs.length > 1) res.couches = couleurs.map((couleur, L) => ({ couleur, gris: masques[L].map((x) => (x ? 0 : 255)) }));
    return res;
  }
  // 2 × surface ÷ tour : l'épaisseur d'un trait long ; 1,26 : le tour en escalier, en moyenne sur les directions (pixels)
  function epaisseurDe(m, w) {
    let encre = 0, tour = 0;
    for (let q = 0; q < m.length; q++) {
      if (!m[q]) continue;
      encre++;
      const i = q % w;
      tour += (i === 0 || !m[q - 1]) + (i === w - 1 || !m[q + 1]) + (q < w || !m[q - w]) + (q >= m.length - w || !m[q + w]);
    }
    return tour ? 2 * encre / tour * 1.26 : 0;
  }
  // Silhouette : chaque triangle projeté couvre les pixels dont le centre est dedans (en y, règle à moitié ouverte :
  // y0 ≤ yc < y2, rien de compté deux fois ni oublié entre deux triangles voisins). Avec profondeur : le plus proche de
  // l'œil gagne, et la normale de son triangle est gardée (×127). Rend qui (la couche de chaque pixel, 0 : le fond).
  function remplir(pieces, couche, { ax, bx, ay, by, iu, iv, id, sd, w, h }, profondeur) {
    const qui = new Uint8Array(w * h), prof = profondeur ? new Float32Array(w * h).fill(-Infinity) : null, norm = profondeur ? new Int8Array(3 * w * h) : null;
    for (let n = 0; n < pieces.length; n++) {
      const t = pieces[n].triangles, L = couche[n];
      for (let i = 0; i < t.length; i += 9) {
        let nx = 0, ny = 0, nz = 0;
        if (norm) {
          const ax1 = t[i + 3] - t[i], ay1 = t[i + 4] - t[i + 1], az1 = t[i + 5] - t[i + 2], ax2 = t[i + 6] - t[i], ay2 = t[i + 7] - t[i + 1], az2 = t[i + 8] - t[i + 2];
          nx = ay1 * az2 - az1 * ay2; ny = az1 * ax2 - ax1 * az2; nz = ax1 * ay2 - ay1 * ax2;
          const l = 127 / (Math.hypot(nx, ny, nz) || 1);
          nx = Math.round(nx * l); ny = Math.round(ny * l); nz = Math.round(nz * l);
        }
        let x0 = t[i + iu] * ax + bx, y0 = t[i + iv] * ay + by, d0 = t[i + id] * sd;
        let x1 = t[i + 3 + iu] * ax + bx, y1 = t[i + 3 + iv] * ay + by, d1 = t[i + 3 + id] * sd;
        let x2 = t[i + 6 + iu] * ax + bx, y2 = t[i + 6 + iv] * ay + by, d2 = t[i + 6 + id] * sd, z;
        if (y1 < y0) { z = x0; x0 = x1; x1 = z; z = y0; y0 = y1; y1 = z; z = d0; d0 = d1; d1 = z; }
        if (y2 < y0) { z = x0; x0 = x2; x2 = z; z = y0; y0 = y2; y2 = z; z = d0; d0 = d2; d2 = z; }
        if (y2 < y1) { z = x1; x1 = x2; x2 = z; z = y1; y1 = y2; y2 = z; z = d1; d1 = d2; d2 = z; }
        const r0 = Math.max(0, Math.ceil(y0 - 0.5)), r1 = Math.min(h - 1, Math.ceil(y2 - 0.5) - 1);
        const aire = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
        if (r0 > r1 || !aire) continue; // hors de l'image, ou vu par la tranche
        const pa = prof ? ((d1 - d0) * (y2 - y0) - (d2 - d0) * (y1 - y0)) / aire : 0, pb = prof ? ((x1 - x0) * (d2 - d0) - (x2 - x0) * (d1 - d0)) / aire : 0;
        const long = (x2 - x0) / (y2 - y0);
        for (let j = r0; j <= r1; j++) {
          const yc = j + 0.5, xl = x0 + (yc - y0) * long, xc = yc < y1 ? x0 + (yc - y0) * (x1 - x0) / (y1 - y0) : x1 + (yc - y1) * (x2 - x1) / (y2 - y1);
          const i0 = Math.max(0, Math.ceil(Math.min(xl, xc) - 0.5)), i1 = Math.min(w - 1, Math.floor(Math.max(xl, xc) - 0.5));
          if (i0 > i1) continue;
          let q = j * w + i0;
          if (!prof) { qui.fill(L, q, q + i1 - i0 + 1); continue; }
          for (let x = i0, d = d0 + pa * (i0 + 0.5 - x0) + pb * (yc - y0); x <= i1; x++, q++, d += pa) {
            if (d <= prof[q]) continue;
            prof[q] = d; qui[q] = L; norm[3 * q] = nx; norm[3 * q + 1] = ny; norm[3 * q + 2] = nz;
          }
        }
      }
    }
    return { qui, prof, norm };
  }
  const separer = (qui, nc) => Array.from({ length: nc }, (_, L) => qui.map((x) => (x === L + 1 ? 1 : 0)));
  // Arêtes vues : un pixel du modèle est sur une arête s'il touche le fond, s'il domine son voisin d'une marche (plus de
  // 0,2 mm ou 3 pixels : une pente plus raide que 72° compte comme une marche), ou si la face voisine, à la même hauteur,
  // tourne de plus de 35° (arête vive ; le sens des triangles n'y fait rien). Un seul côté est marqué : le plus haut.
  // Les traits ont ensuite 0,4 mm de large environ (le mode Trait en suit le milieu). Un masque par couleur.
  function aretes({ qui, prof, norm }, w, h, k, nc) {
    const marche = Math.max(0.2, 3 / k), vive = Math.cos(35 * Math.PI / 180) * 127 * 127, bord = new Uint8Array(w * h);
    const arete = (p, q) => {
      if (!qui[q]) return true;
      const e = prof[p] - prof[q];
      if (e > marche) return true;
      if (e < 0 || (e === 0 && p > q) || -e > marche) return false;
      return Math.abs(norm[3 * p] * norm[3 * q] + norm[3 * p + 1] * norm[3 * q + 1] + norm[3 * p + 2] * norm[3 * q + 2]) < vive;
    };
    for (let j = 0, p = 0; j < h; j++) for (let i = 0; i < w; i++, p++) {
      if (qui[p] && (i === 0 || i === w - 1 || j === 0 || j === h - 1 || arete(p, p - 1) || arete(p, p + 1) || arete(p, p - w) || arete(p, p + w))) bord[p] = qui[p];
    }
    // élargies d'un carré de r pixels de rayon (en lignes puis en colonnes), la couleur suit
    const r = Math.min(6, Math.max(1, Math.round(0.2 * k))), large = new Uint8Array(w * h), tmp = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const p = j * w + i; if (bord[p]) for (let x = Math.max(0, i - r); x <= Math.min(w - 1, i + r); x++) tmp[j * w + x] ||= bord[p]; }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const p = j * w + i; if (tmp[p]) for (let y = Math.max(0, j - r); y <= Math.min(h - 1, j + r); y++) large[y * w + i] ||= tmp[p]; }
    return separer(large, nc);
  }
  // Coupe : chaque triangle qui traverse le plan d = plan y laisse un segment, orienté par le sens de ses sommets (sa
  // normale vraie, pas celle écrite dans le fichier) ; chaque ligne de pixels est remplie là où le nombre d'enroulement
  // n'est pas nul (des coques qui se chevauchent restent pleines, une coque retournée aussi). Un masque par couleur.
  function trancher(pieces, couche, nc, { ax, bx, ay, by, iu, iv, id, sd, w, h }, plan) {
    const masques = Array.from({ length: nc }, () => new Uint8Array(w * h));
    for (let L = 1; L <= nc; L++) {
      const lignes = new Array(h), m = masques[L - 1];
      const segment = (xa, ya, xb, yb) => {
        const s = yb > ya ? 1 : -1, y0 = Math.min(ya, yb), y1 = Math.max(ya, yb), pente = (xb - xa) / (yb - ya);
        for (let j = Math.max(0, Math.ceil(y0 - 0.5)), fin = Math.min(h - 1, Math.ceil(y1 - 0.5) - 1); j <= fin; j++) (lignes[j] ||= []).push([xa + (j + 0.5 - ya) * pente, s]);
      };
      for (let n = 0; n < pieces.length; n++) {
        if (couche[n] !== L) continue;
        const t = pieces[n].triangles;
        for (let i = 0; i < t.length; i += 9) {
          const d0 = t[i + id] * sd, d1 = t[i + 3 + id] * sd, d2 = t[i + 6 + id] * sd, a0 = d0 >= plan, a1 = d1 >= plan, a2 = d2 >= plan;
          if (a0 === a1 && a1 === a2) continue;
          const x0 = t[i + iu] * ax + bx, y0 = t[i + iv] * ay + by, x1 = t[i + 3 + iu] * ax + bx, y1 = t[i + 3 + iv] * ay + by, x2 = t[i + 6 + iu] * ax + bx, y2 = t[i + 6 + iv] * ay + by;
          const pts = [];
          const arete = (xa, ya, da, xb, yb, db) => { const r = (plan - da) / (db - da); pts.push(xa + r * (xb - xa), ya + r * (yb - ya)); };
          if (a0 !== a1) arete(x0, y0, d0, x1, y1, d1);
          if (a1 !== a2) arete(x1, y1, d1, x2, y2, d2);
          if (a2 !== a0) arete(x2, y2, d2, x0, y0, d0);
          // le segment va dans le sens n × (vers l'œil), n la normale des sommets dans le repère des pixels
          const nx = (y1 - y0) * (d2 - d0) - (d1 - d0) * (y2 - y0), ny = (d1 - d0) * (x2 - x0) - (x1 - x0) * (d2 - d0);
          if (!nx && !ny) continue;
          if ((pts[2] - pts[0]) * ny - (pts[3] - pts[1]) * nx >= 0) segment(pts[0], pts[1], pts[2], pts[3]); else segment(pts[2], pts[3], pts[0], pts[1]);
        }
      }
      for (let j = 0; j < h; j++) {
        const r = lignes[j];
        if (!r) continue;
        r.sort((a, b) => a[0] - b[0]);
        for (let k = 0, s = 0, debut = 0; k < r.length; k++) {
          const avant = s;
          s += r[k][1];
          if (!avant && s) debut = r[k][0];
          else if (avant && !s) for (let i = Math.max(0, Math.ceil(debut - 0.5)), fin = Math.min(w - 1, Math.ceil(r[k][0] - 0.5) - 1); i <= fin; i++) m[j * w + i] = 1;
        }
      }
    }
    return masques;
  }

  globalThis.Stylo3D = { LIMITES, Erreur, REGLAGES, lire, image, inflate, crc32, lireZip, lireXml };
})();
