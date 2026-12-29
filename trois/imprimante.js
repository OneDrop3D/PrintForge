// La nuit, dans l'atelier : une CORE One+ Gen2 détaillée, un stylo sur la tête, et un vrai tracé calculé par PrintForge.
import { T, monter, calme, borne, doux, vers } from './base.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { coreOne, V } from './core-one.js';
export const K = .0235, PIEDS = 72, POINTE = 293.4, STYLO = [7.1, -65.2], CENTRE = [-8.6, -22.4]; // échelle, puis mm : dessous des pieds, hauteur de la pointe, place du stylo sur la tête, milieu de la feuille
/** L'atelier commun aux deux scènes : la machine, ses lumières, la feuille, le stylo et le tracé. */
export async function atelier(zone, { trace, ecran, modele }) {
  const m = monter(zone, { fov: 24, ombre: 11, fond: '#1a2329' }), { scene, rendu } = m; scene.fog = new T.Fog('#1a2329', 30, 60);
  rendu.toneMapping = T.NeutralToneMapping; scene.environment = m.reflets; scene.environmentIntensity = .7;
  const machine = await coreOne(modele, ecran);
  scene.add(new T.HemisphereLight('#a9c0d6', '#4a3528', 1.3));
  const { l } = m.soleil('#c3d6f2', 3.6, new T.Vector3(-9, 15, 17)); l.shadow.radius = 4; l.shadow.normalBias = .03;
  const sol = new T.Mesh(new T.PlaneGeometry(160, 160), m.mat('#26323a', { roughness: .92, envMapIntensity: .2 })); sol.rotation.x = -Math.PI / 2; sol.receiveShadow = true; scene.add(sol);
  const R = new T.Group(); R.scale.setScalar(K); R.position.y = PIEDS * K; R.add(machine.M); scene.add(R);
  const poser = (o, x, y, z) => { o.position.copy(V(x, y, z)); R.add(o); return o; };

  // la lumière de la chambre, sur sa barre, derrière la traverse avant
  const barre = poser(new T.Mesh(new RoundedBoxGeometry(270, 3, 5, 2, 1.4), new T.MeshBasicMaterial({ color: '#fff4de' })), 0, -193, 318);
  const chambre = new T.SpotLight('#fff0d8', 80, 30, 1.05, .8, 1.7); chambre.castShadow = true; chambre.shadow.mapSize.set(1024, 1024); chambre.shadow.bias = -.001; chambre.shadow.normalBias = .03; chambre.shadow.radius = 5;
  chambre.position.copy(V(60, -150, 455)); chambre.target.position.copy(V(-10, 10, 250)); R.add(chambre, chambre.target);

  for (const [x, y] of [[-159.5, -179], [159.5, -179], [-5, 133]]) { const v = new T.Mesh(new T.CylinderGeometry(3.8, 3.8, 318, 20), m.metal('#8f959b', { roughness: .4 })); v.castShadow = true; poser(v, x, y, 152); }

  // le plateau monte jusqu'au stylo, avec la feuille dessus
  machine.lit(POINTE - .6 - 29.4);
  const { w: fw, h: fh } = trace, P = 7, papier = document.createElement('canvas'); papier.width = fw * P; papier.height = fh * P; const c = papier.getContext('2d'), tex = new T.CanvasTexture(papier); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 8;
  const vierge = () => { c.fillStyle = '#fffdf7'; c.fillRect(0, 0, papier.width, papier.height); c.lineCap = c.lineJoin = 'round'; c.lineWidth = P * 1.5; tex.needsUpdate = true; }; vierge();
  const feuille = new T.Mesh(new T.PlaneGeometry(fw, fh), new T.MeshStandardMaterial({ map: tex, roughness: .95, envMapIntensity: .35, transparent: true })); feuille.rotation.x = -Math.PI / 2; feuille.receiveShadow = true; poser(feuille, ...CENTRE, POINTE - .1);
  const glisser = (k) => { feuille.position.z = -CENTRE[1] + k * 26; feuille.material.opacity = 1 - k; };

  // le stylo, dans la bague du porte-stylo (la vraie pièce, dans modele/core-one.bin)
  const stylo = new T.Group(), blanc = m.mat('#f2efe8', { roughness: .45 }), encre = m.mat('#1e88e5', { roughness: .4 });
  const cyl = (a, b, h, y, mat) => { const o = new T.Mesh(new T.CylinderGeometry(a, b, h, 28), mat); o.position.y = y; o.castShadow = true; stylo.add(o); };
  cyl(1.6, .5, 5, 2.5, encre); cyl(5.4, 1.6, 14, 12, blanc); cyl(5.4, 5.4, 82, 60, blanc); cyl(5.6, 5.6, 9, 32, encre); cyl(6, 6, 26, 114, encre);
  stylo.position.copy(V(...STYLO, POINTE)); machine.G.tete.add(stylo);

  // le tracé, point par point
  const pas = []; for (const [k, s] of trace.stylos.entries()) for (const t of s.traits) for (let i = 0; i < t.length; i += 2) pas.push([t[i], t[i + 1], i ? 1 : 0, k]);
  const cumul = [0]; for (let i = 1; i < pas.length; i++) { const d = Math.hypot(pas[i][0] - pas[i - 1][0], pas[i][1] - pas[i - 1][1]); cumul.push(cumul[i - 1] + d * (pas[i][2] ? 1 : .35) + (pas[i][2] ? 0 : 6) + (pas[i][3] !== pas[i - 1][3] ? 90 : 0)); }
  const total = cumul.at(-1); let i0 = 0;
  const px = (x, y) => [x * P, (fh - y) * P];
  const avancer = (jusque) => {
    while (i0 < pas.length - 1 && cumul[i0 + 1] <= jusque) { i0++; const [x, y, bas, k] = pas[i0]; if (bas) { c.strokeStyle = trace.stylos[k].couleur; c.beginPath(); c.moveTo(...px(pas[i0 - 1][0], pas[i0 - 1][1])); c.lineTo(...px(x, y)); c.stroke(); } }
    const a = pas[i0], b = pas[Math.min(i0 + 1, pas.length - 1)], f = borne((jusque - cumul[i0]) / Math.max(1e-6, (cumul[i0 + 1] ?? total) - cumul[i0])); encre.color.set(trace.stylos[b[3]].couleur); return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, b[2]];
  };
  /** Amène la pointe du stylo en (x, y) sur la feuille, levée de « leve » mm. */
  const pointer = (x, y, leve) => { machine.tete(CENTRE[0] - fw / 2 + x - STYLO[0], CENTRE[1] - fh / 2 + y - STYLO[1]); stylo.position.y = POINTE + leve; };
  return { m, machine, R, barre, chambre, tex, vierge, feuille, glisser, stylo, total, avancer, pointer, debut: pas[0], recommencer: () => { i0 = 0; } };
}

/** En haut de la page : la machine entière, qui dessine sans arrêt. */
export async function imprimante(zone, options) {
  const { m, tex, vierge, glisser, total, avancer, pointer, debut, recommencer } = await atelier(zone, options), { oeil } = m;
  const VIT = total / 15; let fait = 0, etat = 'trace', depuis = 0, leve = 1, image = 0; const tip = new T.Vector2(debut[0], debut[1]);

  // l'œil : il suit un peu la souris, et on fait tourner la machine en glissant
  const s = { x: 0, y: 0, vx: 0, vy: 0, a: 0, va: 0, prise: null };
  zone.addEventListener('pointermove', (e) => {
    const r = zone.getBoundingClientRect();
    if (s.prise !== null) { s.a += (s.prise - e.clientX) / r.width * 4.2; s.prise = e.clientX; } else if (!calme) { s.x = (e.clientX - r.left) / r.width * 2 - 1; s.y = (e.clientY - r.top) / r.height * 2 - 1; }
    m.reveiller();
  });
  zone.addEventListener('pointerdown', (e) => { if (e.button) return; s.prise = e.clientX; zone.setPointerCapture(e.pointerId); zone.classList.add('prise'); });
  for (const n of ['pointerup', 'pointercancel']) zone.addEventListener(n, () => { s.prise = null; zone.classList.remove('prise'); });
  let cy = 6, dist = 30; const placer = () => {
    const a = .3 + s.vx * .16 + s.va, h = .5 - s.vy * .07; oeil.position.set(Math.sin(a) * Math.cos(h) * dist, cy + Math.sin(h) * dist, Math.cos(a) * Math.cos(h) * dist); oeil.lookAt(0, cy, 0);
  };
  m.cadrer = (w, hz) => { const t = Math.tan(oeil.fov * Math.PI / 360), large = w >= 1000; cy = large ? 6.05 : 6.05; dist = large ? Math.max(17.4 / (2 * t), 26.5 / (2 * t * oeil.aspect)) : Math.max(17 / (2 * t), 15.4 / (2 * t * oeil.aspect)); if (large) oeil.setViewOffset(w, hz, -w * .165, 0, w, hz); else oeil.clearViewOffset(); placer(); };
  if (calme) { avancer(total); tex.needsUpdate = true; }
  m.vivre = (dt) => {
    s.vx = vers(s.vx, s.x, 2.4, dt); s.vy = vers(s.vy, s.y, 2.4, dt); s.va = calme ? s.a : vers(s.va, s.a, 9, dt); depuis += dt; let x = tip.x, y = tip.y, bas = 0;
    if (!calme) {
      if (etat === 'trace') { fait = Math.min(total, fait + VIT * dt); [x, y, bas] = avancer(fait); if (++image % (m.niveau ? 3 : 1) === 0) tex.needsUpdate = true; if (fait >= total) { etat = 'fini'; depuis = 0; tex.needsUpdate = true; } }
      else if (etat === 'fini') { x = vers(tip.x, 20, 3, dt); y = vers(tip.y, 172, 3, dt); if (depuis > 4.5) { etat = 'sort'; depuis = 0; } }
      else if (etat === 'sort') { const k = doux(borne(depuis / .8)); glisser(k); if (k >= 1) { vierge(); etat = 'entre'; depuis = 0; } }
      else { const k = doux(borne(depuis / .8)); glisser(1 - k); if (k >= 1) { fait = 0; recommencer(); etat = 'trace'; } }
      tip.set(x, y); leve = vers(leve, bas ? 0 : 1, 22, dt);
    } else { tip.set(20, 172); leve = 1; }
    pointer(tip.x, tip.y, leve * 5);
    placer(); return !calme;
  };
  m.fin = () => { avancer(total); fait = total; etat = 'fini'; tex.needsUpdate = true; }; // pour l'image de repli
  m.partir(); return { m };
}
