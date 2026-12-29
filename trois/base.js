// Ce que partagent les scènes 3D du site : le rendu, la boucle qui dort quand rien ne bouge, la qualité qui s'adapte à la machine.
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
export { T };
export const calme = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const borne = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const doux = (x) => x * x * (3 - 2 * x);
export const sortie = (x) => 1 - (1 - x) ** 3;
/** Rapproche a de b, à la même vitesse quelle que soit la cadence. */
export const vers = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

export function monter(zone, { fov = 26, ombre = 13, fond = null } = {}) {
  const toile = document.createElement('canvas'); toile.className = 'toile3d'; toile.setAttribute('aria-hidden', 'true');
  const rendu = new T.WebGLRenderer({ canvas: toile, antialias: true, alpha: !fond, failIfMajorPerformanceCaveat: true });
  rendu.shadowMap.enabled = true; rendu.shadowMap.type = T.PCFShadowMap; rendu.toneMapping = T.NoToneMapping;
  const scene = new T.Scene(), oeil = new T.PerspectiveCamera(fov, 1, .5, 120);
  if (fond) scene.background = new T.Color(fond);
  const pm = new T.PMREMGenerator(rendu); const reflets = pm.fromScene(new RoomEnvironment(), .03).texture; pm.dispose();
  const m = { T, zone, toile, rendu, scene, oeil, reflets, niveau: 0, vue: false, t: 0, cadrer: () => {}, vivre: () => false };
  const TAILLES = [[2, 2048], [1.25, 1024], [1, 1024]];
  /** Le soleil : une lumière qui tourne autour du centre, avec les ombres de la fenêtre et des feuilles attachées à elle. */
  m.soleil = (couleur, force, direction) => {
    const pivot = new T.Group(), l = new T.DirectionalLight(couleur, force); l.position.copy(direction); l.castShadow = true;
    const c = l.shadow.camera; c.left = c.bottom = -ombre; c.right = c.top = ombre; c.near = 1; c.far = 70; l.shadow.mapSize.set(2048, 2048); l.shadow.radius = 7; l.shadow.bias = -.0006; l.shadow.normalBias = .02;
    pivot.add(l, l.target); scene.add(pivot); m.lampe = l; return { pivot, l };
  };
  m.boite = (w, h, d, r, mat, s = 4) => { const o = new T.Mesh(new RoundedBoxGeometry(w, h, d, s, r), mat); o.castShadow = o.receiveShadow = true; return o; };
  m.mat = (color, o = {}) => new T.MeshStandardMaterial({ color, roughness: .8, metalness: 0, ...o });
  m.metal = (color, o = {}) => new T.MeshStandardMaterial({ color, roughness: .24, metalness: 1, envMap: reflets, envMapIntensity: 1.1, ...o });
  m.image = (src) => new Promise((ok, non) => new T.TextureLoader().load(src, (t) => { t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; ok(t); }, undefined, non));
  /** Un dessin en 2D posé sur un objet. */
  m.dessin = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; };
  m.taille = () => {
    const w = zone.clientWidth, h = zone.clientHeight; if (!w || !h) return; const [d, o] = TAILLES[m.niveau];
    rendu.setPixelRatio(Math.min(devicePixelRatio || 1, d)); rendu.setSize(w, h, false); oeil.aspect = w / h;
    if (m.lampe && m.lampe.shadow.mapSize.x !== o) { m.lampe.shadow.mapSize.set(o, o); m.lampe.shadow.map?.dispose(); m.lampe.shadow.map = null; }
    m.cadrer(w, h); oeil.updateProjectionMatrix(); m.reveiller();
  };
  // la boucle : elle tourne tant que « vivre » le demande, et seulement à l'écran
  let id = 0, avant = 0, mesures = [];
  const tour = (n) => {
    id = 0; const brut = n - avant; avant = n; const dt = Math.min(brut / 1000, .05); m.t += dt;
    const encore = m.vivre(dt, m.t); rendu.render(scene, oeil);
    if (brut < 400) mesures.push(brut);
    if (mesures.length > 50) { const med = mesures.sort((a, b) => a - b)[25]; mesures = []; if (med > 23 && m.niveau < 2) { m.niveau++; m.taille(); } }
    if (encore && m.vue && !document.hidden) id = requestAnimationFrame(tour);
  };
  m.reveiller = () => { if (!id && m.vue && !document.hidden) { avant = performance.now(); id = requestAnimationFrame(tour); } };
  document.addEventListener('visibilitychange', m.reveiller);
  m.partir = () => {
    zone.prepend(toile); new ResizeObserver(m.taille).observe(zone);
    new IntersectionObserver(([e]) => { m.vue = e.isIntersecting; m.voir?.(m.vue); m.reveiller(); }, { rootMargin: '60px' }).observe(zone);
    m.vue = true; m.taille(); rendu.compile(scene, oeil);
  };
  toile.addEventListener('webglcontextlost', () => { zone.classList.remove('vive'); m.perdu?.(); });
  return m;
}

/** L'ombre d'une fenêtre et d'une branche : des formes qu'on ne voit pas, dont seule l'ombre compte. */
export function fenetreEtFeuilles(m, pivot, direction, { barres = [], feuilles = [], loin = 20 } = {}) {
  const invisible = new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: T.DoubleSide });
  const g = new T.Group(); g.position.copy(direction).normalize().multiplyScalar(loin); g.lookAt(0, 0, 0); pivot.add(g);
  const ajoute = (geo, dans = g) => { const o = new T.Mesh(geo, invisible); o.castShadow = true; o.frustumCulled = false; dans.add(o); return o; };
  for (const [x, y, w, h] of barres) ajoute(new T.PlaneGeometry(w, h)).position.set(x, y, 0);
  const forme = new T.Shape(); forme.moveTo(0, 0); forme.bezierCurveTo(.55, .35, .6, 1.3, 0, 2.2); forme.bezierCurveTo(-.6, 1.3, -.55, .35, 0, 0);
  const feuille = new T.ShapeGeometry(forme, 8), branches = [];
  for (const [x, y, angle, n, taille] of feuilles) {
    const b = new T.Group(); b.position.set(x, y, 0); b.rotation.z = angle; b.userData = { angle, phase: x * 1.7 + y }; g.add(b);
    const tige = ajoute(new T.PlaneGeometry(.09 * taille, n * .82 * taille), b); tige.position.y = n * .41 * taille;
    for (let i = 0; i < n; i++) { const f = ajoute(feuille, b); f.position.y = (i * .8 + .3) * taille; f.rotation.z = (i % 2 ? 1 : -1) * (.95 - i * .05); f.scale.setScalar(taille * (1.05 - i * .055)); f.userData.z = f.rotation.z; }
    branches.push(b);
  }
  g.userData.souffle = (t) => { for (const b of branches) { const p = b.userData.phase; b.rotation.z = b.userData.angle + Math.sin(t * .55 + p) * .045 + Math.sin(t * 1.3 + p * 2) * .014; for (const [i, f] of b.children.entries()) if (f.userData.z !== undefined) f.rotation.z = f.userData.z + Math.sin(t * 1.05 + p + i * .8) * .07; } };
  return g;
}
