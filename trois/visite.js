// La visite : on descend dans la page, la porte s'ouvre et la carrosserie se soulève. Les pièces du stylo se séparent, puis se remontent.
import { T, borne, doux, vers } from './base.js';
import { atelier, K, PIEDS, POINTE } from './imprimante.js';
import { V } from './core-one.js';

// une vue par étape : ce que l'on vise (mm), l'angle autour, la hauteur de l'œil, la largeur et la hauteur montrées (mm)
const VUES = [
  { c: [0, 0, 178], a: -.62, h: .3, l: 700, H: 660 },
  { c: [8, -60, 350], a: .52, h: .2, l: 400, H: 290 },
  { c: [-8, -20, 215], a: -.5, h: .55, l: 470, H: 340 },
  { c: [-8, -20, 318], a: .36, h: .62, l: 420, H: 300 },
];
const LIT = POINTE - 30, BAS = LIT - 105;
/** 0 avant a, 1 entre b et c, 0 après d. */
const passage = (p, a, b, c, d) => doux(borne((p - a) / (b - a))) * (1 - doux(borne((p - c) / (d - c))));

export async function visite(zone, section, options) {
  const A = await atelier(zone, options), { m, machine, R, tex, feuille, stylo } = A, { oeil } = m, G = machine.G;
  // la carrosserie : tout, sauf ce qui bouge pendant une impression
  const mobiles = new Set([G.portique, G.lit, machine.courroies]), coque = machine.M.children.filter((o) => !mobiles.has(o)).concat(A.barre).map((o) => [o, o.position.y]);
  // un renvoi de courroie posé tout en bas flotterait une fois la carrosserie partie
  for (const o of G.portique.children) { const a = o.geometry?.attributes.position, ix = o.geometry?.index; if (a && ix) { const g = [...ix.array]; for (let i = 0; i < g.length; i += 3) if (a.getY(g[i]) * o.scale.y < 40) g[i + 1] = g[i + 2] = g[i]; ix.array.set(g); } }
  A.chambre.intensity = 34; machine.M.updateMatrixWorld(true);
  const lire = () => { const r = section.getBoundingClientRect(); return borne(-r.top / Math.max(1, r.height - innerHeight)) * (VUES.length - 1); };
  let but = lire(), p = but, sx = 0, sy = 0, vx = 0, vy = 0, fait = 0, image = 0, tx = 74, ty = 105, large = true, w = 1, hz = 1;
  addEventListener('scroll', () => { but = lire(); m.reveiller(); }, { passive: true });
  section.addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; sx = e.clientX / innerWidth * 2 - 1; sy = e.clientY / innerHeight * 2 - 1; m.reveiller(); });

  const cible = new T.Vector3(), c2 = new T.Vector3(), t = Math.tan(oeil.fov * Math.PI / 360);
  const poser = () => {
    const i = Math.min(VUES.length - 2, Math.floor(p)), k = doux(borne((p - i - .12) / .76)), A = VUES[i], B = VUES[i + 1], mix = (n) => A[n] + (B[n] - A[n]) * k;
    cible.copy(V(...A.c)).lerp(c2.copy(V(...B.c)), k).multiplyScalar(K); cible.y += PIEDS * K;
    const place = large ? .62 : 1, d = Math.max(mix('l') * K / (2 * t * oeil.aspect * place), mix('H') * K / (2 * t * (large ? 1 : .6))), a = mix('a') + vx * .1, h = mix('h') - vy * .05;
    oeil.position.set(cible.x + Math.sin(a) * Math.cos(h) * d, cible.y + Math.sin(h) * d, cible.z + Math.cos(a) * Math.cos(h) * d); oeil.lookAt(cible);
    m.scene.fog.near = d + 8; m.scene.fog.far = d + 38; // la brume reste derrière la machine, même vue de loin sur un téléphone
  };
  m.cadrer = (W, H) => { w = W; hz = H; large = W >= 1000; if (large) oeil.setViewOffset(w, hz, -w * .17, 0, w, hz); else oeil.setViewOffset(w, hz, 0, hz * .17, w, hz); but = lire(); poser(); };

  m.vivre = (dt) => {
    p = vers(p, but, 7, dt); if (Math.abs(p - but) < .0008) p = but; vx = vers(vx, sx, 2.6, dt); vy = vers(vy, sy, 2.6, dt);
    machine.porte(-1.95 * doux(borne((p - .03) / .34)));
    const leve = borne((p - .28) / .56) ** 2; for (const [o, y] of coque) { o.position.y = y + leve * 760; o.visible = leve < 1; }
    // le porte-stylo, sa vis et le stylo s'écartent de la tête, puis reviennent
    const e = passage(p, .5, .82, 1.02, 1.46);
    G.porteStylo.position.copy(V(0, -62 * e, 0)); G.visStylo.position.copy(V(46 * e, -62 * e, 0));
    // le plateau descend ; la base et la feuille se posent
    const b = passage(p, 1.45, 1.8, 2.02, 2.42), bas = passage(p, 1.4, 1.8, 2.45, 2.72);
    machine.lit(LIT + (BAS - LIT) * bas); G.baseA5.position.copy(V(0, 0, 34 * b));
    feuille.position.y = POINTE - .1 + (BAS - LIT) * bas + 78 * b;
    // la machine dessine : au temps, dès que le plateau est remonté
    let haut = 1; const dessine = p > 2.72;
    if (dessine && fait < A.total) { let encre; fait = Math.min(A.total, fait + A.total / 11 * dt); [tx, ty, encre] = A.avancer(fait); haut = encre ? 0 : 1; if (++image % (m.niveau ? 3 : 1) === 0 || fait >= A.total) tex.needsUpdate = true; }
    else if (!dessine) { if (fait && p < 2.3) { fait = 0; A.recommencer(); A.vierge(); } tx = vers(tx, 74, 5, dt); ty = vers(ty, 120, 5, dt); }
    else { tx = vers(tx, 20, 3, dt); ty = vers(ty, 172, 3, dt); }
    A.pointer(tx, ty, haut * 5); stylo.position.y += 64 * e; stylo.position.z = 65.2 + 62 * e;
    poser();
    return p !== but || (dessine && fait < A.total) || Math.abs(vx - sx) + Math.abs(vy - sy) > .002 || Math.abs(tx - (dessine ? 20 : 74)) > .1;
  };
  m.partir(); return { m };
}
