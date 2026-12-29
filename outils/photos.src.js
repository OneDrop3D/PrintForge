// Les photos du site prises dans la 3D : voir photos.mjs
import { T, monter } from '../trois/base.js'; import { coreOne, V } from '../trois/core-one.js'; import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
export async function studio(toile, ecran, dessin) {
  const R = new T.WebGLRenderer({ canvas: toile, antialias: true, alpha: true, preserveDrawingBuffer: true }); R.toneMapping = T.NeutralToneMapping; R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap;
  const S = new T.Scene(); S.environment = new T.PMREMGenerator(R).fromScene(new RoomEnvironment(), .03).texture; S.environmentIntensity = .9;
  const im = async (u) => { const t = await new T.TextureLoader().loadAsync(u); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 16; return t; };
  const m = await coreOne('modele/core-one.bin', await im(ecran)), cam = new T.PerspectiveCamera(20, 1, 20, 9000); S.add(m.M);
  const soleil = new T.DirectionalLight('#fff', 2.6), appoint = new T.DirectionalLight('#fff', 1.2); soleil.castShadow = true; soleil.shadow.mapSize.set(4096, 4096); soleil.shadow.radius = 5; S.add(soleil, soleil.target, appoint, appoint.target);
  const mat = (c, r = .5) => new T.MeshStandardMaterial({ color: c, roughness: r }), stylo = new T.Group(), cyl = (a, b, h, y, q) => { const o = new T.Mesh(new T.CylinderGeometry(a, b, h, 48), q); o.position.y = y; o.castShadow = o.receiveShadow = true; stylo.add(o); };
  const encre = mat('#1e88e5', .4), blanc = mat('#f2efe8', .45); cyl(1.6, .5, 5, 2.5, encre); cyl(5.4, 1.6, 14, 12, blanc); cyl(5.4, 5.4, 82, 60, blanc); cyl(5.6, 5.6, 9, 32, encre); cyl(6, 6, 26, 114, encre);
  stylo.position.copy(V(7.1, -65.2, 293.4)); m.G.tete.add(stylo);
  const feuille = new T.Mesh(new T.PlaneGeometry(148, 210), new T.MeshStandardMaterial({ map: await im(dessin), roughness: .95 })); feuille.rotation.x = -Math.PI / 2; feuille.position.copy(V(-8.6, -22.4, 29.9)); feuille.receiveShadow = true; m.G.lit.add(feuille);
  await document.fonts.ready;
  const montrer = (noms) => { for (const o of m.M.children) o.visible = !noms; if (noms) { m.G.portique.visible = noms.includes('portique') || noms.includes('tete'); m.G.lit.visible = noms.includes('lit'); } for (const o of m.G.portique.children) o.visible = !noms || noms.includes('portique') || o === m.G.tete; };
  return { m, T, S, feuille, stylo, montrer, photo({ dir, cible, large, w, h, haut = [0, 0, 1], fov = 20, sombre, coupe }) {
    // l'écran seul : ce qui dépasse de sa façade est coupé (plans : [normale, distance au centre])
    R.clippingPlanes = (coupe || []).map(([n, e]) => { const v = V(...n).normalize(); return new T.Plane(v, e - v.dot(V(...cible))); });
    R.setPixelRatio(1); R.setSize(w, h, false); cam.fov = fov; cam.aspect = w / h; cam.up.copy(V(...haut)); const c = V(...cible), d = V(...dir).normalize(), D = large / 2 / Math.tan(fov * Math.PI / 360) / cam.aspect;
    cam.position.copy(c).addScaledVector(d, D); cam.lookAt(c); cam.updateProjectionMatrix();
    soleil.target.position.copy(c); soleil.position.copy(c).add(V(-220, -260, 420)); const s = large * .8; Object.assign(soleil.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 5, far: 1600 }); soleil.shadow.camera.updateProjectionMatrix(); soleil.shadow.normalBias = .4; soleil.shadow.bias = -.0004;
    appoint.position.copy(cam.position); appoint.target.position.copy(c); soleil.intensity = sombre || 2.6; S.updateMatrixWorld(true); R.render(S, cam); return toile.toDataURL('image/png'); } };
}
