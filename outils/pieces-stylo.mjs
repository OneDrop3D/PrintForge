// Ajoute au modèle les pièces du kit stylo de OneDrop3D (STL) : le porte-stylo, sa vis et la base A5, à leur place sur la machine.
//   node outils/pieces-stylo.mjs <porte-stylo.stl> <vis.stl> <base.stl> modele/core-one.bin
// Il faut three et meshoptimizer (NODE_MODULES : leur dossier).
import fs from 'node:fs'; import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url';
const nm = process.env.NODE_MODULES, imp = (f) => import(pathToFileURL(`${nm}/${f}`).href);
const THREE = await imp('three/build/three.module.js'), { mergeVertices, toCreasedNormals } = await imp('three/examples/jsm/utils/BufferGeometryUtils.js');
const { MeshoptSimplifier: Si, MeshoptEncoder: En } = createRequire(`${nm}/`)('meshoptimizer'); await Si.ready; await En.ready;
const [porte, vis, base, bin] = process.argv.slice(2);
// repère de la machine : mm, x à droite, y vers le fond, z en haut. Places relevées sur les assemblages d'origine : trous M3 de la tête, plots du plateau
const PLACES = [
  ['porteStylo', porte, 'fa6831', .6, (x, y, z) => [30.7 - x, -46.2 - y, 367.3 + z]],
  ['visStylo', vis, '2b2d30', .6, (x, y, z) => [7.1 + x, -70.7 - (32 - z), 369.5 + y]], // au contact d'un stylo de 11 mm
  ['baseA5', base, 'd9dbdc', .7, (x, y, z) => [x + .06, y + 146.83, z + 28.15]]
];
const tout = fs.readFileSync(bin), n = tout.readUInt32LE(0), lots = JSON.parse(tout.subarray(4, 4 + n)).filter((l) => !PLACES.some((p) => p[0] === l.g)), blocs = []; let ou = 0;
const range = (b) => { blocs.push(Buffer.from(b)); const r = [ou, b.length]; ou += b.length; return r; };
for (const l of lots) for (const k of ['p', 'i']) l[k] = range(tout.subarray(4 + n + l[k][0], 4 + n + l[k][0] + l[k][1]));
for (const [g, f, c, r, place] of PLACES) {
  const b = fs.readFileSync(f), t = b.readUInt32LE(80), P = new Float32Array(t * 9);
  for (let i = 0; i < t; i++) for (let k = 0; k < 3; k++) { const o = 84 + 50 * i + 12 + 12 * k, [x, y, z] = place(b.readFloatLE(o), b.readFloatLE(o + 4), b.readFloatLE(o + 8)); P.set([x, z, -y], i * 9 + k * 3); }
  let G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.BufferAttribute(P, 3)); G = mergeVertices(G, .002);
  const [ix] = Si.simplify(new Uint32Array(G.index.array), G.attributes.position.array, 3, 0, .07, ['ErrorAbsolute']); G.setIndex(new THREE.BufferAttribute(ix, 1)); G = mergeVertices(toCreasedNormals(G, .5), .001);
  const p = G.attributes.position, q = G.attributes.normal, bt = new ArrayBuffer(p.count * 12), D = new Int16Array(bt), N = new Int8Array(bt);
  for (let i = 0; i < p.count; i++) for (let k = 0; k < 3; k++) { D[i * 6 + k] = Math.round(p.array[i * 3 + k] / .02); N[i * 12 + 8 + k] = Math.round(q.array[i * 3 + k] * 31) * 4; }
  const I = new Uint32Array(G.index.array), [rm, uq] = En.reorderMesh(I, true, false), src = new Uint8Array(bt), u = new Uint8Array(uq * 12);
  for (let j = 0; j < rm.length; j++) if (rm[j] !== 0xffffffff) u.set(src.subarray(j * 12, j * 12 + 12), rm[j] * 12);
  lots.push({ g, c, v: 0, m: 0, r, n: uq, t: I.length, p: range(En.encodeVertexBuffer(u, uq, 12)), i: range(En.encodeIndexBuffer(new Uint8Array(I.buffer), I.length, 4)) }); console.log(g, t, '→', I.length / 3, 'triangles');
}
let j = Buffer.from(JSON.stringify(lots)); j = Buffer.concat([j, Buffer.alloc((4 - j.length % 4) % 4, 32)]); const l = Buffer.alloc(4); l.writeUInt32LE(j.length);
fs.writeFileSync(bin, Buffer.concat([l, j, ...blocs])); console.log(bin, Math.round(fs.statSync(bin).size / 1024) + ' Ko');
