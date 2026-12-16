/* Mode stylo : la durée d'une séance sur la CORE One, sans DOM (page et fil de calcul ; tests/temps.mjs). Le tracé est
   minuté comme le planificateur de Marlin le joue (accélérations, vitesse aux jonctions, plafond CoreXY) ; les calages,
   comme le guide du firmware les fait. Les nombres viennent du dépôt firmware, branche od3d/integ-74 (4711d2b06), avec
   leur fichier et leur ligne ; ceux que le code ne donne pas sont marqués « supposé ».

   API (des secondes partout)
   - StyloTemps.minuter(mouvements, { vitesse, trajet, z, acceleration = 1500 }, z0) → la durée du stylo. Réécrit la durée
     de chaque mouvement d'un stylo de StyloGeo.fichier ({ de, a, trace, vitesse? } en X/Y, { z } en Z, { attente } en ms).
     vitesse, trajet, z : les mm/s du fichier (tracé, stylo levé, pose) ; un segment ralenti porte la sienne ; acceleration :
     celle du M204 du stylo (mm/s²), qu'un mouvement { acceleration } change pour la suite ; z0 : le Z du fichier où M2021
     laisse la pointe.
   - Les ronds (demande de l'utilisateur pour le stylo à bille, appliqués par StyloGeo.fichier) :
     · StyloTemps.REGLAGES : le schéma (plan §4) des trois réglages d'un stylo, page Stylos, niveau Avancé : courbe
       (mm/s²), coupeTours (°), coupeLongueur (mm) ; parType : la valeur d'origine d'un type de stylo, sinon defaut ;
     · StyloTemps.valeurs(stylo) → { courbe, coupeTours, coupeLongueur } : les siennes bornées, sinon celles de son type ;
     · StyloTemps.couper(traits, coupeTours, coupeLongueur) → les traits, les longs ronds coupés en morceaux ; chaque
       morceau d'après une coupe (reprise: true) repart 1 mm en arrière ;
     · StyloTemps.vitesses(points, courbe, vitesse) → la vitesse de chaque segment (mm/s), ralentie dans les courbes ;
       null : rien à ralentir.
   - StyloTemps.estimer(plan, { premier = true, calage = 'capteur', pression = 80, facteurs = {} }) →
       { total, trace, deplacements, poses, calages, origine, parStylo: [{ trace, calage, total }], calage, hypotheses }
     plan : celui de StyloGeo.fichier (ses durées viennent de minuter). trace : stylo posé ; deplacements : stylo levé ;
     poses : poser, lever, attendre (G4) ; calages : les M2021 (trajets, pesée, calage Z, calage X/Y, toucher de la feuille) et le retour à
     l'échange de la fin (M2022) ; origine : origine, mesure du plateau, plateau baissé ; total : leur somme. parStylo[i] :
     trace = tout le fichier de ce stylo (tracé, déplacements, poses), calage = son M2021. hypotheses : [[fr, en], …],
     ce qui n'est pas compté ou supposé.
     premier : false pour un dessin enchaîné (« Même base, nouvelle feuille ? » : ni origine ni mesure du plateau).
     calage : le mode choisi sur l'imprimante, 'capteur' (d'office), 'gravite' ou 'main' ; les gestes de l'utilisateur ne
     sont jamais comptés. pression : celle de l'écran (g), pour un stylo qui n'a pas la sienne. facteurs : { trace,
     deplacements, poses, calages, origine } (1 d'office), pour caler l'estimation sur une vraie séance.
   - StyloTemps.texte(estimation, langue = 'fr') → [lignes] : « ≈ 6 min 20 s : tracé 2 min 10 s, calages 3 min 40 s,
     origine et plateau 1 min 10 s », puis « + vos 3 changements de stylo ».
   - StyloTemps.duree(s) → « 6 min 20 s » (moins d'une minute : à la seconde ; moins d'une heure : à 10 s). */
(() => {
  'use strict';

  /* ---------- Le planificateur de Marlin, en mode stylo ---------- */
  // X et Y : les limites de la machine (M203 et M201, Configuration_COREONE.h:501-549), que le mode stylo ne plafonne plus
  // depuis le firmware StyloGeo.FIRMWARE_RAPIDE (plan du 15/12, T187) ; Z : 20 mm/s, plafond du mode (vitesse_z, stylo_math_od3d.hpp). A_XY :
  // l'accélération posée à l'entrée du mode (preparer, stylo_od3d.cpp), celle d'un stylo sans la sienne et celle des trajets
  // du guide, qui gardent leur vitesse à eux, V_GUIDE (vitesse_xy, stylo_math_od3d.hpp)
  const V_XY = 350, A_MAX_XY = 10000, V_Z = 20, A_XY = 1500, V_GUIDE = 150;
  const A_Z = 1000;                          // M201 Z (Configuration_COREONE.h:530)
  const JD = 0.01;                           // déviation de jonction (Configuration_COREONE.h:563)
  const V_MIN = 0.05;                        // MINIMUM_PLANNER_SPEED (Configuration_COREONE_adv.h:290) : un demi-tour s'arrête
  const TAMPON = 31;                         // BLOCK_BUFFER_SIZE 32 (Configuration_COREONE_adv.h:540), dont une case vide

  /** Durée d'un bloc de l mm entré à v0, sorti à v1, palier v, accélération a : trapèze, ou triangle s'il est court. */
  function trapeze(l, v0, v1, v, a) {
    const pic = a * l + (v0 * v0 + v1 * v1) / 2; // le carré de la plus haute vitesse que l permet
    if (pic <= v * v) return (2 * Math.sqrt(pic) - v0 - v1) / a;
    return (2 * v - v0 - v1) / a + (l - (2 * v * v - v0 * v0 - v1 * v1) / (2 * a)) / v;
  }
  // CoreXY : la vitesse est bornée par moteur, |vx| + |vy| sous le M203 X (planner.cpp:1491-1499 : 247 mm/s à 45°) ;
  // l'accélération par axe cartésien, M201 X et M201 Y (planner.cpp:1605-1626, contrat T187g : à 45°, jusqu'à √2 × M201,
  // jamais atteint ici puisque le M204 du fichier ne dépasse pas 10 000)
  const corexy = (ux, uy, x, max) => Math.min(x, max / (Math.abs(ux) + Math.abs(uy)));
  const parAxe = (ux, uy, a, max) => Math.min(a, max / Math.max(Math.abs(ux), Math.abs(uy)));
  // acos approché de Marlin (planner.cpp:1737-1747) : l'angle dont tourne un segment court presque droit
  const angle = (t) => Math.PI / 2 - (0.032843707 + t * (-1.451838349 + t * (29.66153956 + t * (-131.1123477 + t * (262.8130562 + t * (-242.7199627 + t * 84.31466202))))));
  /** Vitesse² permise à la jonction du bloc p vers le bloc b (déviation de jonction, planner.cpp:1699-1759). */
  function jonction(p, b) {
    const c = -(p.u[0] * b.u[0] + p.u[1] * b.u[1] + p.u[2] * b.u[2]);
    if (c > 0.999999) return V_MIN * V_MIN;
    const cc = Math.max(c, -0.999999), j = b.u.map((x, i) => x - p.u[i]), n = Math.hypot(...j);
    const a = Math.min(b.a, j[2] ? A_Z * n / Math.abs(j[2]) : Infinity), s = Math.sqrt(0.5 * (1 - cc)); // l'accélération de Z borne un virage vers Z
    let v2 = a * JD * s / (1 - s);
    if (b.l < 1 && cc < -0.7071067812) v2 = Math.min(v2, b.l * a / angle(-cc)); // JD_SMALL_SEGMENT_HANDLING (Configuration_COREONE.h:564)
    return Math.min(v2, b.v * b.v, p.v * p.v);
  }

  function minuter(mouvements, { vitesse, trajet, z, acceleration = A_XY }, z0) {
    const r = (v) => Math.round(v * 100) / 100, blocs = []; // la machine lit les 2 décimales du fichier
    let x, y, zc = r(z0), arret = true, acc = acceleration; // M2021 rend la main tête arrêtée
    for (const m of mouvements) {
      m.duree = 0;
      if (m.acceleration) { acc = m.acceleration; continue; } // un M204 (essai d'accélération) : pour les blocs d'après
      if (m.attente) { m.duree = m.attente / 1000; arret = true; continue; } // G4 attend la fin des mouvements
      let d;
      if (m.z != null) { d = [0, 0, r(m.z) - zc]; zc = r(m.z); }
      else { if (x == null) [x, y] = m.de.map(r); d = [r(m.a[0]) - x, r(m.a[1]) - y, 0]; [x, y] = [r(m.a[0]), r(m.a[1])]; }
      const l = Math.hypot(...d);
      if (l < 1e-6) continue; // rien à faire : Marlin n'en fait pas un bloc
      const u = d.map((c) => c / l), enZ = m.z != null;
      // Z : l'accélération du M204 aussi, bornée par celle de Z
      blocs.push({ m, l, u, a: enZ ? Math.min(A_Z, acc) : parAxe(u[0], u[1], acc, A_MAX_XY),
        v: enZ ? Math.min(z, V_Z) : corexy(u[0], u[1], m.trace ? m.vitesse || vitesse : trajet, V_XY), arret });
      arret = false;
    }
    // vitesses² aux entrées : en arrière (pouvoir freiner, dans ce que le tampon voit), puis en avant (pouvoir accélérer)
    const n = blocs.length, e = new Float64Array(n), sortie = (k) => (k + 1 < n && !blocs[k + 1].arret ? e[k + 1] : 0);
    let devant = 0;
    for (let k = n - 1; k >= 0; k--) {
      const b = blocs[k];
      devant += b.l - (k + TAMPON < n ? blocs[k + TAMPON].l : 0);
      e[k] = b.arret ? 0 : Math.min(jonction(blocs[k - 1], b), sortie(k) + 2 * b.a * b.l, 2 * b.a * devant);
    }
    for (let k = 1; k < n; k++) if (!blocs[k].arret) e[k] = Math.min(e[k], e[k - 1] + 2 * blocs[k - 1].a * blocs[k - 1].l);
    blocs.forEach((b, k) => { b.m.duree = trapeze(b.l, Math.sqrt(e[k]), Math.sqrt(sortie(k)), b.v, b.a); });
    return mouvements.reduce((t, m) => t + m.duree, 0);
  }

  /* ---------- Les ronds : ralentir dans les courbes, couper les longs ronds (réglages de chaque stylo) ---------- */
  // Valeurs d'origine : la bille (la plainte de l'utilisateur : la bille doit rouler, pas glisser) et la pointe fine
  // (fragile) ralentissent à 300 mm/s² : à 40 mm/s, rien ne change au-delà de 5,3 mm de rayon ; un rond de 5 mm de rayon
  // passe à 35, un de 2,5 mm à 25, une boucle de lettre de 1 mm à 15. Feutres et crayon glissent sans bille : rien.
  // Seule la bille coupe ses ronds, à chaque tour : une levée plutôt qu'une pause stylo posé, qui fait un point d'encre.
  const REGLAGES = [
    { id: 'courbe', nom: ['Accélération dans les courbes', 'Acceleration in curves'], type: 'nombre', unite: 'mm/s²', min: 0, max: 5000, pas: 50,
      defaut: 0, parType: { bille: 300, pointe_fine: 300 }, niveau: 'avance',
      aide: ['Ralentit le stylo dans les courbes : au plus √(accélération × rayon), par paliers de 5 mm/s. Plus petit : plus lent dans les ronds serrés. 0 : jamais ralenti.',
        'Slows the pen down in curves: at most √(acceleration × radius), in steps of 5 mm/s. Smaller: slower in tight circles. 0: never slowed down.'] },
    { id: 'coupeTours', nom: ['Couper les ronds après', 'Split round strokes after'], type: 'nombre', unite: '°', min: 0, max: 3600, pas: 90,
      defaut: 0, parType: { bille: 360 }, niveau: 'avance',
      aide: ['Un trait qui tourne plus que cet angle (360° : un tour) est coupé : le stylo se lève, puis repart 1 mm en arrière. Jamais un morceau de moins de 30 mm. 0 : jamais coupé.',
        'A stroke that turns more than this angle (360°: one turn) is split: the pen lifts, then starts again 1 mm back. Never a piece under 30 mm. 0: never split.'] },
    { id: 'coupeLongueur', nom: ['Couper les traits plus longs que', 'Split strokes longer than'], type: 'nombre', unite: 'mm', min: 0, max: 1000, pas: 10,
      defaut: 0, niveau: 'avance',
      aide: ['Un trait plus long est coupé de la même façon. 0 : jamais coupé.', 'A longer stroke is split the same way. 0: never split.'] },
  ];
  const RECOUVRE = 1, MORCEAU_MIN = 30, RESTE_MIN = 5, PALIER = 5; // mm, mm (un « long » rond : le tour d'un rond de 10 mm ; les lettres restent entières), mm, mm/s

  function valeurs(s = {}) {
    return Object.fromEntries(REGLAGES.map((r) => {
      const x = s[r.id], n = Number(x);
      return [r.id, x == null || x === '' || !Number.isFinite(n) ? r.parType?.[s.profil] ?? r.defaut : Math.min(r.max, Math.max(r.min, n))];
    }));
  }

  const long = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  // l'angle dont tourne le trait en b (signé, radians) ; 0 sur un segment nul
  const tourne = (a, b, c) => Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]));

  function couper(traits, degres, longueur) {
    if (!(degres > 0) && !(longueur > 0)) return traits;
    const sortie = [];
    for (const t of traits) {
      const p = t.points, n = p.length, cum = [0];
      for (let i = 1; i < n; i++) cum.push(cum[i - 1] + long(p[i - 1], p[i]));
      let morceau = [p[0]], debut = 0, angle = 0, reprise = false;
      for (let i = 1; i < n; i++) {
        morceau.push(p[i]);
        if (i === n - 1) break;
        angle += tourne(p[i - 1], p[i], p[i + 1]);
        const fait = cum[i] - debut;
        // signé : un rond s'additionne, un zigzag ou une vague s'annule ; jamais un morceau ni un reste trop court
        if (!((degres > 0 && Math.abs(angle) * 180 / Math.PI >= degres) || (longueur > 0 && fait >= longueur)) || fait < MORCEAU_MIN || cum[n - 1] - cum[i] < RESTE_MIN) continue;
        sortie.push({ ...t, points: morceau, ferme: false, ...(reprise && { reprise }) });
        // le morceau suivant repart RECOUVRE mm en arrière : il recouvre la fin du précédent (pas de blanc à la reprise)
        const s = cum[i] - RECOUVRE;
        let k = i - 1;
        while (k > 0 && cum[k] > s) k--;
        const f = (s - cum[k]) / (cum[k + 1] - cum[k] || 1);
        morceau = [[p[k][0] + (p[k + 1][0] - p[k][0]) * f, p[k][1] + (p[k + 1][1] - p[k][1]) * f], ...p.slice(k + 1, i + 1)];
        [debut, angle, reprise] = [s, 0, true];
      }
      sortie.push(reprise ? { ...t, points: morceau, ferme: false, reprise } : t);
    }
    return sortie;
  }

  function vitesses(points, a, vmax) {
    const n = points.length - 1; // segments
    if (!(a > 0) || n < 2) return null;
    const ferme = long(points[0], points[n]) < 1e-9, l = [];
    for (let j = 0; j < n; j++) l.push(long(points[j], points[j + 1]));
    // l'angle à chaque sommet, en valeur absolue (aux bouts d'un trait ouvert : 0) ; un trait fermé fait le tour
    const theta = (i) => (i > 0 && i < n ? Math.abs(tourne(points[i - 1], points[i], points[i + 1])) : ferme ? Math.abs(tourne(points[n - 1], points[0], points[1])) : 0);
    const lg = (j) => (j >= 0 && j < n ? l[j] : ferme ? l[(j + n) % n] : 0);
    let ralenti = false;
    const v = l.map((_, j) => {
      // courbure du segment : les angles à ses deux bouts sur la longueur qui leur revient (lissée sur ses voisins)
      const k = (theta(j) + theta(j + 1)) / (lg(j - 1) / 2 + l[j] + lg(j + 1) / 2 || 1), lim = k > 0 ? Math.sqrt(a / k) : Infinity;
      if (lim >= vmax) return vmax;
      ralenti = true;
      return Math.max(PALIER, Math.floor(lim / PALIER) * PALIER);
    });
    return ralenti ? v : null;
  }

  /* ---------- Le guide du firmware (stylo_od3d.cpp), en repère machine : [x, y, z] de la buse ---------- */
  const ECHANGE = [205, 40, 120];                   // stylo_math_od3d.hpp:51-52
  const ROND_N = [31.9, 127], DECALAGE = [13.8, -36.9]; // hpp:41, 48 : le rond, la pointe par rapport à la buse
  const ROND = [ROND_N[0] - DECALAGE[0], ROND_N[1] - DECALAGE[1]]; // la buse quand la pointe est au centre du rond
  const COIN = [20.5, -125], POCHE = [1, 30];       // hpp:36, 40 : coin de la feuille, poche du calage Z (repère du rond)
  const SURVOL = 14, PAPIER = 0.1, ROND_HAUT = 11;  // hpp:53, 57, 328
  const D = 20;                                     // dépassement de la pointe : supposé, milieu de la consigne 15 à 25 (hpp:74), comme la gravité (hpp:69)
  const Z_DEPART = Math.min(120, 31 + 60);          // z_depart_e7 (stylo_math_od3d.cpp:193-195) : 91
  const Z_LIBRE = Math.min(Z_DEPART, Math.max(D + 20, 60 + 2)); // z_libre (stylo_math_od3d.cpp:188-191) : 62
  const HORS = D + ROND_HAUT + SURVOL;              // hors de la poche, hors du rond (stylo_od3d.cpp:1015, 1032)
  const ZERO = 0.03 + 0.5;                          // zéro en l'air (stylo_od3d.cpp:250) : la voie se pose, puis 0,5 s (hpp:292, 300)
  const PESEE = 0.5 + 1 + 0.5 + 1.5;                // stylo_od3d.cpp:1322-1370 : bague vide, stylo posé, pesée, « Stylo détecté » (hpp:627-629)
  const ECHANTILLON = 1.5 / 320;                    // 320 échantillons/s (hpp:299) ; WaitBarrier en attend 1,5 période (hpp:294-298)
  const LATENCE = 0.01;                             // un mouvement mis en file puis attendu : supposé
  const SEUIL = 5;                                  // contact : 3 écarts-types, 5 g au moins (hpp:315) ; bruit supposé faible
  const PROFONDEUR = 0.3;                           // un toucher sous le dessus du rond (hpp:337-346) : 0,3 mm pour une pointe raide
  const ORIGINE = 45;                               // G28 : retours X/Y, affinage CoreXY, Z palpé en (240 ; 10), tôle ; supposé, prudent
  const PAR_POINT = 3;                              // un point du plateau (G29 P1 C) : doc/od3d/STYLO.md:167
  // le toucher de la feuille au point X Y du M2021 (T176, od3d/stylo-porte 0e6ec7ada), par le capteur seulement : « environ
  // 5 s de plus par stylo » (STYLO.md §3), une estimation de l'auteur du firmware, pas une mesure
  const TOUCHER_FEUILLE = 5;
  const MAJ_X = [14.3, 51.2, 88.1, 125, 161.9, 198.8, 235.7]; // points majeurs du maillage (stylo_od3d.cpp:96)
  const MAJ_Y = MAJ_X.map((_, k) => 13.7 + 32.1 * k); // mesh_index_to_ypos (Configuration_COREONE_adv.h:434, Y_BED_SIZE 220)

  const enZ = (l) => trapeze(Math.abs(l), 0, 0, V_Z, A_Z);
  const enXY = (dx, dy) => { const l = Math.hypot(dx, dy); return l && trapeze(l, 0, 0, corexy(dx / l, dy / l, V_GUIDE, V_XY), A_XY); };
  /** Un trajet du guide (aller, stylo_od3d.cpp:219-225) : Z d'abord s'il monte, puis X/Y, puis Z s'il descend ; attendu. */
  const aller = (de, a) => enZ(a[2] - de[2]) + enXY(a[0] - de[0], a[1] - de[1]) + LATENCE;
  // un mouvement surveillé vers la pointe, arrêt net au contact (stylo_od3d.cpp:373) : la voie se pose 30 ms (hpp:300),
  // puis vitesse_sure (hpp:436 ; 15 ms de réaction sur 2 000 g/mm, hpp:427-431) avec la limite de la pression (hpp:324) :
  // 7,8 mm/s pour 80 g, 1,8 pour 20 g
  const surveille = (l, p) => 0.03 + trapeze(l, 0, 0, Math.min(10, Math.max(1, (Math.min(250, Math.max(3 * p, 60)) - SEUIL) / (2000 * 0.015))), A_Z) + LATENCE;
  // un pas de la passe fine (sonder, stylo_od3d.cpp:611 ; hpp:276-279) : 40 ms, 4 échantillons, 0,01 mm à 1 mm/s
  const PAS_FIN = 0.04 + 4 * ECHANTILLON + trapeze(0.01, 0, 0, 1, A_Z) + LATENCE;
  // un toucher du rond (stylo_od3d.cpp:802-831), 3 mm à côté du précédent (supposé) : un contact remonte de 1 mm ; un vide
  // descend sous le dessus et le trajet suivant remonte
  const toucher = (contact, p) => enXY(3, 0) + LATENCE + (contact ? surveille(1, p) + enZ(1) + LATENCE : surveille(1 + PROFONDEUR, p) + enZ(1 + PROFONDEUR));
  // recherche rapide (chercher_rond_rapide, hpp:578-616) : 21 touchers, le premier sur le dessus encore inconnu (2,5 mm),
  // puis 4 bords × (contact à 3 mm, vide à 7 mm, 3 dichotomies moitié-moitié)
  const rapide = (p) => ZERO + LATENCE + surveille(2.5, p) + enZ(1) + LATENCE + 10 * toucher(true, p) + 10 * toucher(false, p);
  // recherche complète (chercher_rond, hpp:537-565) après une rapide ratée : environ 40 contacts et 11 vides
  const complete = (p) => 40 * toucher(true, p) + 11 * toucher(false, p);

  /** Un M2021 (stylo_od3d.cpp:1300-1401) : de « depuis » jusqu'à la pointe au-dessus du coin du dessin ; sans les gestes.
      feuille : le M2021 donne X Y (le stylo a un premier point), le capteur touche aussi la feuille. */
  function caler(mode, depuis, coin, premierStylo, p, feuille) {
    const q = [ROND[0] + POCHE[0], ROND[1] + POCHE[1]];
    let t = aller(depuis, ECHANGE), ici = [...q, HORS];
    if (mode === 'capteur') {
      t += PESEE + aller(ECHANGE, [...q, Z_DEPART]) + enZ(Z_DEPART - Z_LIBRE) + LATENCE // z_auto (stylo_od3d.cpp:757-760)
        + ZERO + surveille(Z_LIBRE - (D + 2), p) + 200 * PAS_FIN + enZ(2) + LATENCE      // palper (:661-692) : approche, 2 mm de passe fine, relevée
        + enZ(HORS - (D + 2)) + LATENCE                                                 // hors de la poche (:1015)
        + aller(ici, [...ROND, D + 13.5]) + rapide(p) + enZ(HORS - (D + 12)) + LATENCE    // xy_auto (:789-870), hors du rond (:1032)
        + (feuille ? TOUCHER_FEUILLE : 0);                                              // caler_sur_feuille (T176)
      ici = [...ROND, HORS];
    } else if (mode === 'gravite') t += aller(ECHANGE, [...q, 20]) + enZ(HORS - 20) + LATENCE; // buse à Z 20 au-dessus de la poche (:967)
    else t += aller(ECHANGE, [...q, Z_DEPART]) + enZ(Z_DEPART - Z_LIBRE) + LATENCE + ZERO + surveille(Z_LIBRE - (D + 5), p) + enZ(HORS - D) + LATENCE; // E8 (:984-1004)
    // à la main et par gravité, le X/Y du premier stylo se fait à la main (E7, :1036-1040), les suivants le gardent
    if (mode !== 'capteur' && premierStylo) { t += aller(ici, [...ROND, D + 14.5]) + ZERO; ici = [...ROND, D + 14.5]; }
    return t + aller(ici, coin); // poser_dessin (:1076)
  }

  /** Points palpés sur un axe (choisir, stylo_math_od3d.cpp:155-176). */
  function choisir(m, a, b) {
    let lo = 0, hi = m.length - 1;
    m.forEach((v, i) => { if (v <= a) lo = i; });
    for (let i = m.length - 1; i >= 0; i--) if (m[i] >= b) hi = i;
    lo = Math.min(lo, hi === 0 ? 0 : hi - 1);
    hi = Math.max(hi, lo + 1);
    return Math.min(Math.max(Math.ceil((m[hi] - m[lo]) / 140), 1), hi - lo) + 1;
  }
  /** Points de la mesure du plateau pour la boîte du dessin (zone_mesure, stylo_math_od3d.cpp:143-153). */
  function points(b) {
    const c = [ROND_N[0] + COIN[0], ROND_N[1] + COIN[1]], q = [ROND_N[0] + POCHE[0], ROND_N[1] + POCHE[1]], m = 3 + 12;
    return choisir(MAJ_X, Math.min(c[0] + b.x0 - 3, q[0] - m), Math.max(c[0] + b.x1 + 3, q[0] + m))
      * choisir(MAJ_Y, Math.min(c[1] + b.y0 - 3, q[1] - m), Math.max(c[1] + b.y1 + 3, q[1] + m));
  }

  function estimer(plan, { premier = true, calage = 'capteur', pression = 80, facteurs = {} } = {}) {
    const mode = ['capteur', 'gravite', 'main'].includes(calage) ? calage : 'capteur', f = { trace: 1, deplacements: 1, poses: 1, calages: 1, origine: 1, ...facteurs };
    const machine = ([x, y], z) => [ROND[0] + COIN[0] + x, ROND[1] + COIN[1] + y, D + PAPIER + z - 100];
    const b = plan.boite, coin = machine([b.x0, b.y0], 100 + SURVOL), e = { trace: 0, deplacements: 0, poses: 0, calages: 0 };
    let ici = ECHANGE; // shortcut: au premier dessin, la tête part du dernier point palpé, pas de l'échange (1 s au plus)
    const parStylo = plan.stylos.map((s, i) => {
      const c = f.calages * caler(mode, ici, coin, i === 0, s.pression ?? pression, s.mouvements.length > 0);
      let t = 0;
      for (const m of s.mouvements) {
        const k = m.z != null || m.attente ? 'poses' : m.trace ? 'trace' : 'deplacements', d = f[k] * m.duree;
        e[k] += d;
        t += d;
      }
      e.calages += c;
      const der = s.mouvements[s.mouvements.length - 1]; // aucun : ses traits étaient tous trop courts, la pointe reste au coin
      ici = der ? machine(der.a, der.z ?? 100 + SURVOL) : coin;
      return { trace: t, calage: c, total: t + c };
    });
    e.calages += f.calages * aller(ici, ECHANGE); // M2022 (stylo_od3d.cpp:1410)
    const n = points(b), origine = premier ? f.origine * (ORIGINE + n * PAR_POINT + enZ(120 - 2) + LATENCE) : 0; // plateau baissé à Z 120 (:590) depuis Z 2 (Configuration_COREONE.h:733)
    const h = [['Vos gestes ne sont pas comptés : monter et retirer les stylos, poser la base et la feuille, répondre à l’écran.',
      'Your own steps are not counted: mounting and removing pens, placing the base and the sheet, answering the screen.'],
    premier ? [`Origine : ${duree(ORIGINE)}, valeur prudente (pas encore mesurée) ; plateau : ${n} points. Buse ou plateau chauds : le refroidissement en plus.`,
      `Homing: ${duree(ORIGINE)}, a cautious value (not measured yet); bed: ${n} points. Hot nozzle or bed: the cooling on top.`]
      : ['Dessin enchaîné : ni origine ni mesure du plateau.', 'Chained drawing: no homing and no bed measurement.'],
    { capteur: [`Calage par le capteur : un stylo aussi long que le précédent ; rond pas trouvé tout de suite : ${duree(complete(pression))} de plus.`,
      `Sensor calibration: a pen as long as the previous one; post not found at once: ${duree(complete(pression))} more.`],
    gravite: ['Calage par gravité : seuls les trajets de la tête sont comptés.', 'Gravity calibration: only the head’s moves are counted.'],
    main: ['Calage à la main : seuls les trajets de la tête sont comptés.', 'Manual calibration: only the head’s moves are counted.'] }[mode]];
    return { total: e.trace + e.deplacements + e.poses + e.calages + origine, ...e, origine, parStylo, calage: mode, hypotheses: h };
  }

  function duree(s) {
    if (s < 59.5) return `${Math.max(0, Math.round(s))} s`;
    if (s < 3595) { const t = Math.round(s / 10) * 10, r = t % 60; return `${Math.floor(t / 60)} min` + (r ? ` ${r} s` : ''); }
    const m = Math.round(s / 60);
    return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
  }

  function texte(e, langue = 'fr') {
    const en = langue === 'en', n = e.parStylo.length, parties = [(en ? 'drawing ' : 'tracé ') + duree(e.trace + e.deplacements + e.poses),
      (en ? 'calibration ' : n > 1 ? 'calages ' : 'calage ') + duree(e.calages), ...(e.origine ? [(en ? 'homing and bed ' : 'origine et plateau ') + duree(e.origine)] : [])];
    const gestes = n > 1 ? (en ? `+ your ${n} pen changes` : `+ vos ${n} changements de stylo`) : (en ? '+ mounting your pen' : '+ la pose de votre stylo');
    const suite = { main: [' et leur calage à la main', ' and their manual calibration'], gravite: [' et leur calage par gravité', ' and their gravity calibration'] }[e.calage];
    return [`≈ ${duree(e.total)}${en ? ': ' : ' : '}${parties.join(', ')}`, gestes + (suite ? suite[en ? 1 : 0] : '')];
  }

  globalThis.StyloTemps = { minuter, estimer, texte, duree, REGLAGES, valeurs, couper, vitesses };
})();
