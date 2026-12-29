// La CORE One+ Gen2 en détail. Repère du fichier : mm, x à droite, y vers le fond, z en haut ; la scène a y en haut et z vers l'avant.
// Les pièces viennent des fichiers CORE One de Prusa Research, sous Open Community License, allégées et recolorées (voir modele/LISEZ-MOI.md).
import { T } from './base.js';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { facade, courroies, TRAJET } from './pieces.js';
export const V = (x, y, z) => new T.Vector3(x, z, -y);
const droit = (o) => { const g = new T.Group(); g.add(o); g.rotation.x = -Math.PI / 2; return g; };

export async function pieces(url) {
  const [rep] = await Promise.all([fetch(url), MeshoptDecoder.ready]); if (!rep.ok) throw new Error('modèle ' + rep.status);
  const tout = await rep.arrayBuffer(), n = new DataView(tout).getUint32(0, true), lots = JSON.parse(new TextDecoder().decode(new Uint8Array(tout, 4, n))), base = 4 + n, G = {};
  const bloc = ([ou, l]) => new Uint8Array(tout, base + ou, l);
  for (const l of lots) {
    const v = new Uint8Array(l.n * 12), ix = new Uint8Array(l.t * 4); MeshoptDecoder.decodeVertexBuffer(v, l.n, 12, bloc(l.p)); MeshoptDecoder.decodeIndexBuffer(ix, l.t, 4, bloc(l.i));
    const g = new T.BufferGeometry(), a = new T.InterleavedBuffer(new Int16Array(v.buffer), 6), b = new T.InterleavedBuffer(new Int8Array(v.buffer), 12);
    g.setAttribute('position', new T.InterleavedBufferAttribute(a, 3, 0, false)); g.setAttribute('normal', new T.InterleavedBufferAttribute(b, 3, 8, true)); g.setIndex(new T.BufferAttribute(new Uint32Array(ix.buffer), 1));
    const vitre = () => new T.MeshStandardMaterial({ color: '#17191c', transparent: true, opacity: .1, roughness: .35, envMapIntensity: .25, depthWrite: false });
    const o = new T.Mesh(g, l.v ? vitre() : new T.MeshStandardMaterial({ color: '#' + l.c, metalness: l.m, roughness: l.r, side: T.DoubleSide }));
    o.castShadow = !l.v; o.receiveShadow = true; o.scale.setScalar(.02); (G[l.g] ??= new T.Group()).add(o);
  }
  return G;
}

/** L'écran, incliné sur la façade. */
function ecran(map) {
  const g = new T.BufferGeometry(), n = [0, -1.13, 1.13], P = [[-37, -257, -40], [37, -257, -40], [-37, -222, -5], [37, -222, -5]].flatMap((a) => V(a[0] + n[0], a[1] + n[1], a[2] + n[2]).toArray());
  g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2)); g.setIndex([0, 1, 3, 0, 3, 2]);
  return new T.Mesh(g, new T.MeshBasicMaterial({ map, toneMapped: false }));
}

const GOND = [-172, -210], POSE = { clip1: [42, 112, -134], clip2: [4, 112, -134], clip3: [-34, 112, -134], bloc: [4, 112, -134], bobine: [-37, 111.5, -100], loquet1: [19, 135, -135], loquet2: [-29, 135, -135], loquet3: [19, 86, -135], loquet4: [-29, 86, -135] };
/** Monte la machine. Rend ses parties mobiles : porte(angle), lit(hauteur), tete(dx, dy) en mm. */
export async function coreOne(url, image) {
  const G = await pieces(url), M = new T.Group(), porte = new T.Group(), dedans = new T.Group();
  // le fichier d'origine range un renvoi de courroie tout en bas, avec le portique : il flotterait et suivrait la tête
  for (const o of G.portique.children) { const p = o.geometry.attributes.position, ix = o.geometry.index, g = ix.array; for (let i = 0; i < g.length; i += 3) if (p.getY(g[i]) * o.scale.y < 40) g[i + 1] = g[i + 2] = g[i]; ix.needsUpdate = true; }
  for (const [n, p] of Object.entries(POSE)) if (G[n]) { G[n].position.copy(V(...p)); M.add(G[n]); }
  M.add(G.base, G.lit, G.portique, droit(facade(T)), ecran(image)); G.portique.add(G.tete); G.tete.add(G.porteStylo, G.visStylo); G.lit.add(G.baseA5);
  porte.position.copy(V(...GOND, 0)); dedans.position.copy(porte.position).negate(); dedans.add(G.porte); porte.add(dedans); M.add(porte);
  // les courroies suivent la tête : seuls leurs points accrochés au portique bougent
  const C = courroies(T, { ...TRAJET.one, pas: 1.5 }), suivies = [], tendues = droit(C); M.add(tendues);
  C.traverse((o) => { const p = o.geometry?.attributes.position; if (p) { o.frustumCulled = false; suivies.push([p, p.array.slice()]); } });
  let ax = 0, ay = 0;
  return { M, G, courroies: tendues, porte: (a) => { porte.rotation.y = a; }, lit: (h) => { G.lit.position.y = h; }, tete: (dx, dy) => {
    G.portique.position.z = -dy; G.tete.position.x = dx; if (Math.abs(dx - ax) + Math.abs(dy - ay) < .05) return; ax = dx; ay = dy;
    for (const [p, d] of suivies) { const a = p.array; for (let i = 0; i < a.length; i += 3) if (Math.abs(d[i + 1] + 7) < 24) { a[i + 1] = d[i + 1] + dy; if (Math.abs(d[i]) < 60) a[i] = d[i] + dx; } p.needsUpdate = true; }
  } };
}
