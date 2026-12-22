/* Le pont vers le moteur (moteur/, en Rust, compilé dans moteur.wasm) : tout le calcul du stylo et des thèmes. La page, le
   fil de calcul (stylo-calcul.js) et les essais chargent ce fichier puis le moteur ; les fonctions arrivent alors sous
   leurs noms d'avant (StyloGeo.composer, OD3T.fabriquer…). Les valeurs passent en binaire (moteur/src/valeur.rs) : les
   suites de nombres et de points d'un bloc, les noms de champs une seule fois.
   - Moteur.charger(octets ou WebAssembly.Module) : prêt au retour (fil de calcul, Node) ;
   - Moteur.ouvrir(adresse, suite) : pour la page, sans la bloquer ; puis ses fichiers (suite), dans l'ordre. Moteur.pret
     est sa promesse ;
   - Moteur.garder(objet) : un gros objet qui ne change plus (une image) n'est envoyé qu'une fois. */
(() => {
  'use strict';
  const GLOBAUX = { geo: 'StyloGeo', modes: 'StyloModes', couleurs: 'StyloCouleurs', modele3d: 'Stylo3D', temps: 'StyloTemps', vignette: 'StyloVignette',
    formes: 'StyloFormes', icones: 'StyloIcones', polices: 'StyloPolices', outils: 'StyloOutils', theme: 'OD3T' };
  let compile = null, x = null; // le moteur compilé ; les fonctions de son instance

  /* ---------- Écrire une valeur ---------- */
  let octets = new Uint8Array(1 << 16), vue = new DataView(octets.buffer), i = 0, cles = new Map();
  const NOUVELLE = 0xFFFF, versOctets = new TextEncoder(), versTexte = new TextDecoder('utf-8', { ignoreBOM: true });
  function place(n) {
    if (i + n <= octets.length) return;
    const a = new Uint8Array(Math.max(octets.length * 2, i + n));
    a.set(octets.subarray(0, i));
    octets = a;
    vue = new DataView(a.buffer);
  }
  const tag = (v) => { place(1); octets[i++] = v; };
  const u32 = (v) => { place(4); vue.setUint32(i, v, true); i += 4; };
  function texte(t) { const o = versOctets.encode(t); u32(o.length); place(o.length); octets.set(o, i); i += o.length; }
  function cle(k) {
    const n = cles.get(k);
    place(2);
    vue.setUint16(i, n ?? NOUVELLE, true);
    i += 2;
    if (n != null) return;
    texte(k);
    if (cles.size < NOUVELLE) cles.set(k, cles.size);
  }
  // une suite de n nombres, annoncée par son compte (celui de ses points), commence sur un multiple de 8
  function suite(t, n, Type, compte = n) {
    tag(t);
    u32(compte);
    place(8 + n * Type.BYTES_PER_ELEMENT);
    while (i % 8) octets[i++] = 0;
    const v = new Type(octets.buffer, i, n);
    i += n * Type.BYTES_PER_ELEMENT;
    return v;
  }
  const TYPES = [[Uint8Array, 9], [Uint8ClampedArray, 17], [Float32Array, 10], [Float64Array, 11], [Int32Array, 12], [Uint16Array, 18], [Uint32Array, 19], [Int16Array, 20]];
  const PAR_TAG = new Map(TYPES.map(([T, t]) => [t, T]));
  const point = (p) => Array.isArray(p) && p.length === 2 && typeof p[0] === 'number' && typeof p[1] === 'number';
  const tous = (l, f) => { for (let k = 0; k < l.length; k++) if (!f(l[k])) return false; return l.length > 0; };
  function ecrire(v, niveau) {
    switch (typeof v) {
      case 'undefined': return tag(0);
      case 'boolean': return tag(v ? 3 : 2);
      case 'number': tag(4); place(8); vue.setFloat64(i, v, true); i += 8; return;
      case 'string': tag(5); return texte(v);
      case 'object': break;
      default: throw new TypeError(`moteur : ${typeof v} ne se passe pas`);
    }
    if (v === null) return tag(1);
    if (niveau <= 1 && ids.has(v)) {
      const id = ids.get(v);
      if (envoyes.has(id)) { tag(14); return u32(id); }
      envoyes.add(id);
      nouveaux.push(id);
      tag(16);
      u32(id);
    }
    if (Array.isArray(v)) {
      if (tous(v, (n) => typeof n === 'number')) { suite(13, v.length, Float64Array).set(v); return; }
      if (tous(v, point)) { const s = suite(8, v.length * 2, Float64Array, v.length); for (let k = 0; k < v.length; k++) { s[2 * k] = v[k][0]; s[2 * k + 1] = v[k][1]; } return; }
      tag(6);
      u32(v.length);
      for (const e of v) ecrire(e, niveau + 1);
      return;
    }
    if (ArrayBuffer.isView(v)) {
      const T = TYPES.find(([C]) => v instanceof C || v.constructor.name === C.name);
      if (T) { suite(T[1], v.length, T[0]).set(v); return; }
    }
    if (v instanceof Map || Object.prototype.toString.call(v) === '[object Map]') { tag(15); u32(v.size); for (const [k, e] of v) { ecrire(k, 9); ecrire(e, 9); } return; }
    const champs = Object.keys(v).filter((k) => typeof v[k] !== 'function');
    tag(7);
    u32(champs.length);
    for (const k of champs) { cle(k); ecrire(v[k], niveau + 1); }
  }

  /* ---------- Lire une réponse ---------- */
  let m = null, mv = null, j = 0, noms = [];
  const lu32 = () => { const v = mv.getUint32(j, true); j += 4; return v; };
  const luTexte = () => { const n = lu32(), t = versTexte.decode(m.subarray(j, j + n)); j += n; return t; };
  function luCle() {
    const k = mv.getUint16(j, true);
    j += 2;
    if (k !== NOUVELLE) return noms[k];
    const t = luTexte();
    if (noms.length < NOUVELLE) noms.push(t);
    return t;
  }
  function lireSuite(Type) {
    const n = lu32();
    j = (j + 7) & ~7;
    const v = new Type(m.buffer, j, n);
    j += n * Type.BYTES_PER_ELEMENT;
    return v;
  }
  function lire() {
    const t = m[j++];
    switch (t) {
      case 0: return undefined;
      case 1: return null;
      case 2: return false;
      case 3: return true;
      case 4: { const v = mv.getFloat64(j, true); j += 8; return v; }
      case 5: return luTexte();
      case 6: { const l = new Array(lu32()); for (let k = 0; k < l.length; k++) l[k] = lire(); return l; }
      case 7: { const o = {}; for (let n = lu32(); n > 0; n--) { const k = luCle(); o[k] = lire(); } return o; }
      case 8: {
        const n = lu32();
        j = (j + 7) & ~7;
        const v = new Float64Array(m.buffer, j, 2 * n), l = new Array(n);
        for (let k = 0; k < n; k++) l[k] = [v[2 * k], v[2 * k + 1]];
        j += 16 * n;
        return l;
      }
      case 13: return Array.from(lireSuite(Float64Array));
      case 15: { const c = new Map(); for (let n = lu32(); n > 0; n--) { const k = lire(); c.set(k, lire()); } return c; }
      default: return lireSuite(PAR_TAG.get(t)).slice();
    }
  }

  /* ---------- Objets gardés ---------- */
  const ids = new WeakMap(), envoyes = new Set(), partis = [];
  let nouveaux = []; // ceux du message en cours : pas encore arrivés
  const registre = typeof FinalizationRegistry === 'function' ? new FinalizationRegistry((id) => partis.push(id)) : null;
  let prochain = 1;
  function garder(o) {
    if (o && typeof o === 'object' && !ids.has(o)) {
      ids.set(o, prochain);
      registre?.register(o, prochain);
      prochain++;
    }
    return o;
  }
  // l'inverse : un objet que le moteur garde de lui-même sous un numéro réservé (un modèle lu) ; la page n'en a que
  // l'enveloppe, et quand elle l'oublie, le moteur le rend
  const reserver = () => prochain++;
  function adopter(o, id) { ids.set(o, id); envoyes.add(id); registre?.register(o, id); }
  // des octets quels qu'ils soient (ArrayBuffer, Buffer de Node, vue) en Uint8Array, sans copie quand c'est possible
  const u8 = (o) => (ArrayBuffer.isView(o) ? new Uint8Array(o.buffer, o.byteOffset, o.byteLength) : new Uint8Array(o));

  /* ---------- Appeler ---------- */
  class Limite extends Error {
    constructor(limite) { super(`SVG : limite « ${limite} » atteinte (${globalThis.StyloGeo?.LIMITES?.[limite]})`); this.limite = limite; }
  }
  class Erreur extends Error { constructor(fr, en) { super(fr); this.name = 'Erreur3D'; this.raison = [fr, en]; } }
  class Refus extends Error { constructor(code, detail = '') { super(detail ? `${code}: ${detail}` : code); this.code = code; } }
  // les classes que la page connaît (e instanceof StyloGeo.Limite)
  const classe = (global, nom, C) => globalThis[global]?.[nom] || C;
  const refus = (e) => (e.genre === 'limite' ? new (classe('StyloGeo', 'Limite', Limite))(e.limite) : e.genre === 'raison' ? new (classe('Stylo3D', 'Erreur', Erreur))(e.fr, e.en)
    : e.genre === 'refus' ? new (classe('OD3T', 'Refus', Refus))(e.code, e.message) : new Error(e.message));
  function instancier() { x = new WebAssembly.Instance(compile, {}).exports; envoyes.clear(); }
  function appeler(nom, args) {
    if (!x) throw new Error('moteur : pas encore chargé');
    while (partis.length) { const id = partis.pop(); if (envoyes.delete(id)) x.oublier(id); }
    i = 0;
    cles = new Map();
    nouveaux = [];
    let arrive = false;
    try {
      ecrire([nom, args], -1);
      const p = x.allouer(i) >>> 0;
      if (!p) throw new RangeError('mémoire pleine');
      new Uint8Array(x.memory.buffer, p, i).set(octets.subarray(0, i));
      if (octets.length > 1 << 24) { octets = new Uint8Array(1 << 16); vue = new DataView(octets.buffer); }
      const r = x.appel(p, i) >>> 0, l = new DataView(x.memory.buffer).getUint32(r, true);
      arrive = true;
      m = new Uint8Array(x.memory.buffer);
      mv = new DataView(m.buffer);
      const etat = mv.getUint32(r + 4, true);
      // les suites sont calées depuis le début de la réponse, lui-même sur un multiple de 8
      j = r + 8;
      noms = [];
      const v = lire();
      if (l > 1 << 20) x.vider();
      if (etat) throw refus(v);
      // la mémoire du moteur ne rétrécit jamais : après un très gros message, une instance neuve (sauf s'il garde un objet)
      if (i + l > 1 << 25 && !envoyes.size && nom !== 'modele3d.lire') try { instancier(); } catch { /* pas la place : l'ancienne sert encore */ }
      return v;
    } catch (e) {
      if (!arrive) for (const id of nouveaux) envoyes.delete(id);
      if (!(e instanceof WebAssembly.RuntimeError) && !(e instanceof RangeError)) throw e;
      // un arrêt imprévu : sa mémoire n'est plus sûre, une instance neuve prend la suite
      let raison = String(e.message || e);
      try { const n = x.panique_longueur(); if (n) raison = versTexte.decode(new Uint8Array(x.memory.buffer, x.panique(), n)); } catch { /* rien de plus à dire */ }
      instancier();
      throw new Error(`moteur : ${raison}`);
    } finally { m = mv = null; }
  }

  /* ---------- Les fonctions qui ne passent pas telles quelles ---------- */
  const ATTRIBUTS_SVG = ['id', 'class', 'style', 'transform', 'stroke', 'fill', 'color', 'display', 'visibility', 'opacity', 'clip-path', 'mask', 'viewBox', 'width', 'height',
    'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'points', 'href', 'xlink:href'];
  // les couleurs que la table du moteur n'a pas : le navigateur les traduit avant
  const COULEURS_RARES = /\b(?:hwb|(?:ok)?l(?:ab|ch)|color)\([^()]*\)/gi;
  // la réponse de la gomme : null (rien à effacer), sinon des rangs (trait intact) et des [rang, points] (morceaux)
  const gommes = (traits, r) => (r === null ? traits : r.map((e) => (typeof e === 'number' ? traits[e] : { ...traits[e[0]], points: e[1], ferme: false })));
  const relectures = new WeakMap(); // un modèle 3D lu → le relire
  const encore = (modele) => { if (!envoyes.has(ids.get(modele))) relectures.get(modele)?.(); };
  // « module.fonction » → (brut) => la fonction donnée à la page, brut appelant le moteur
  const ADAPTES = {
    // geo, temps
    // la durée de chaque mouvement est écrite dans ceux de l'appelant
    'temps.minuter': (brut) => (mouvements, vitesses, z0) => { const [durees, total] = brut(mouvements, vitesses, z0); durees.forEach((d, k) => { mouvements[k].duree = d; }); return total; },
    // le canvas qui traduisait un nom de couleur (nommer) est une table dans le moteur
    'geo.hex': (brut) => (v, nommer) => brut(v, !!nommer),
    'geo.matriceDocument': (brut) => (svg) => brut({ viewBox: svg.getAttribute('viewBox') ?? undefined, width: svg.getAttribute('width') ?? undefined, height: svg.getAttribute('height') ?? undefined }),
    // un élément du DOM devient un arbre de valeurs ; les bornes du fichier arrêtent la copie comme la lecture
    'geo.lireSvg': (brut) => (racine, { tolerance = 0.05, nommer } = {}) => {
      const { Limite: L, LIMITES } = globalThis.StyloGeo;
      const traduire = (t) => (nommer && t.includes('(') ? t.replace(COULEURS_RARES, nommer) : t);
      let n = 0;
      const copier = (e, prof) => {
        if (++n > LIMITES.elements) throw new L('elements');
        if (prof > LIMITES.profondeur) throw new L('profondeur');
        const a = {};
        for (const k of ATTRIBUTS_SVG) { const v = e.getAttribute(k); if (v != null) a[k] = traduire(String(v)); }
        const r = { n: e.localName, a, c: Array.from(e.children, (c) => copier(c, prof + 1)) };
        if (r.n === 'style') r.t = traduire(String(e.textContent || ''));
        return r;
      };
      return brut(copier(racine, 0), tolerance, !!nommer);
    },
    // seules les formes des objets de l'entrée partent
    'geo.composer': (brut) => (entree, formes) => {
      const utiles = new Map();
      for (const o of entree.objets || []) { const f = formes.get(o.id); if (f) utiles.set(o.id, f); }
      return brut(entree, utiles);
    },
    // les données des polices, chargées à la première lecture
    'geo.donneesPolice': (brut) => {
      for (const nom of ['StyloPolice', 'StyloPolicesTrait']) {
        if (Object.getOwnPropertyDescriptor(globalThis, nom)) continue;
        const poser = (value) => { Object.defineProperty(globalThis, nom, { value, writable: true, configurable: true, enumerable: true }); return value; };
        Object.defineProperty(globalThis, nom, { configurable: true, enumerable: true, get: () => poser(brut(nom)), set: poser });
      }
      return brut;
    },

    // le plan (des milliers de mouvements) ne passe pas : seulement, par stylo, la durée de chaque genre et la fin
    'temps.estimer': (brut) => (plan, options) => brut({ boite: plan.boite, stylos: plan.stylos.map(({ pression, mouvements: l }) => {
      const d = { trace: 0, trajet: 0, pose: 0 }, fin = l[l.length - 1];
      for (const m of l) d[m.z != null || m.attente ? 'pose' : m.trace ? 'trace' : 'trajet'] += m.duree;
      return { pression, mouvements: fin ? [{ trace: true, duree: d.trace }, { duree: d.trajet }, { attente: 1, duree: d.pose }, { a: fin.a, z: fin.z, duree: 0 }] : [] };
    }) }, options),

    // geo (images), modes, couleurs
    // une image en couleurs est gardée : envoyée et séparée une seule fois
    'geo.formePhoto': (brut) => (img, r, e) => brut(img?.rgba ? garder(img) : img, r, e),
    'modes.tracer': (brut) => (mode, img, v, o) => brut(mode, img?.rgba ? garder(img) : img, v, o),
    // le moteur rend les traits ajoutés ; la forme et ses traits restent les objets de la page
    'modes.remplir': (brut) => (forme, { remplissage = 'aucun', ecart = 1, angle = 45 } = {}) => {
      if (!forme || !Array.isArray(forme.traits) || !['hachures', 'croisees', 'concentrique'].includes(remplissage)) return forme;
      return { ...forme, traits: [...forme.traits, ...brut(forme.traits, remplissage, Number(ecart), Number(angle))] };
    },
    // le même objet pour la même image et les mêmes options, comme avant
    ...(() => {
      const parImage = (calcul, cle = () => '') => {
        const faits = new WeakMap();
        return (img, o) => {
          if (!faits.has(img)) faits.set(img, new Map());
          const m = faits.get(img), k = cle(o);
          if (!m.has(k)) m.set(k, calcul(img, o));
          return m.get(k);
        };
      };
      return {
        'couleurs.gris': (brut) => parImage((img) => (img.rgba ? brut(garder(img)) : img)),
        'couleurs.separer': (brut) => parImage((img, o) => brut(garder(img), o), (o) => `${o?.n ?? 'auto'}|${o?.papier !== false}`),
        'couleurs.cmjn': (brut) => parImage((img) => brut(garder(img))),
      };
    })(),

    // outils, formes, icones, polices
    // les traits du plateau et l'image ne passent qu'une fois : leur carte et leurs couleurs restent dans le moteur
    'outils.region': (brut) => (traits, point, options) => brut(garder(traits), point, options),
    'outils.regionImage': (brut) => (img, point, options) => brut(img && garder(img), point, options),
    // un trait intact reste le même objet, un morceau garde les autres champs du sien
    'outils.gommer': (brut) => (traits, masques, { largeur = 0 } = {}) => gommes(traits,
      brut(traits, masques, (traits || []).map((t) => t && (typeof largeur === 'function' ? largeur(t) : largeur)))),
    'outils.gommerSous': (brut) => (traits, o, stylos = []) => { // en place
      const r = gommes(traits, brut(traits, o, stylos));
      let n = 0;
      traits.length = 0;
      for (const t of r) { traits.push(t); n += t.points.length; }
      return n;
    },

    // modele3d, vignette, theme
    // le modèle lu reste dans le moteur : ses triangles (des millions) ne passent que si on les demande
    'modele3d.lire': (brut) => (octets, nom) => {
      const id = reserver(), m = brut(u8(octets), nom, id, globalThis.Stylo3D.LIMITES);
      adopter(m, id);
      // une instance neuve (après un arrêt) ne l'a plus : relu de son fichier
      if (octets.byteLength <= 30e6) relectures.set(m, () => { const n = reserver(); brut(u8(octets), nom, n, globalThis.Stylo3D.LIMITES); adopter(m, n); });
      m.pieces.forEach((p, k) => {
        let t;
        Object.defineProperty(p, 'triangles', { get: () => { if (!t) { encore(m); t = appeler('modele3d.triangles', [m, k]); } return t; } });
      });
      return m;
    },
    'modele3d.image': (brut) => (modele, valeurs, options) => {
      encore(modele);
      return brut(modele, valeurs, options, globalThis.Stylo3D.LIMITES);
    },
    // les traits vraiment tracés d'un plan, sans l'envoyer au moteur
    'vignette.depuisPlan': () => (orientation, stylos = []) => ({ orientation, stylos: stylos.map((s) => {
      const traits = [];
      let t = null;
      for (const m of s.mouvements || []) {
        if (!m.trace) { t = null; continue; }
        if (!t) traits.push(t = { points: [m.de] });
        t.points.push(m.a);
      }
      return { couleur: s.couleur, largeur: s.largeur, traits };
    }) }),
    'modele3d.inflate': (brut) => (octets, taille) => brut(u8(octets), taille),
    'modele3d.crc32': (brut) => (octets) => brut(u8(octets)),
    'modele3d.lireZip': (brut) => (octets, nom) => brut(u8(octets), nom),
    'modele3d.lireXml': (brut) => (s, ouvrir, fermer = () => {}) => {
      const { vues, erreur } = brut(s);
      for (const [nom, attributs] of vues) (attributs ? ouvrir : fermer)(nom, attributs);
      if (erreur != null) throw new Error(erreur);
    },
  };

  function installer() {
    for (const { nom, fonctions, constantes } of appeler('modules', [])) {
      const cible = (globalThis[GLOBAUX[nom]] ||= {});
      Object.assign(cible, constantes);
      for (const f of fonctions) {
        const c = `${nom}.${f}`, brut = (...a) => appeler(c, a);
        cible[f] = ADAPTES[c] ? ADAPTES[c](brut) : brut;
      }
      if (nom === 'geo') cible.Limite ||= Limite;
      if (nom === 'modele3d') cible.Erreur ||= Erreur;
      if (nom === 'theme') cible.Refus ||= Refus;
    }
  }
  function charger(source) {
    compile = source instanceof WebAssembly.Module ? source : new WebAssembly.Module(source);
    instancier();
    installer();
    return compile;
  }
  async function ouvrir(adresse, suite) {
    compile = await WebAssembly.compile(await (await fetch(adresse)).arrayBuffer());
    x = (await WebAssembly.instantiate(compile, {})).exports;
    installer();
    await Promise.all(suite.map((src) => new Promise((ok, non) => document.body.append(Object.assign(document.createElement('script'), { src, async: false, onload: ok, onerror: () => non(new Error(src)) })))));
  }
  globalThis.Moteur = { charger, appeler, garder, get module() { return compile; } };
  // <script src="moteur.js" data-moteur="moteur.wasm" data-suite="a.js b.js">
  const d = globalThis.document?.currentScript?.dataset;
  if (d?.moteur) (globalThis.Moteur.pret = ouvrir(d.moteur, d.suite.split(' '))).catch((e) => globalThis.moteurAbsent(e));
})();
