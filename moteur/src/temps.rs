//! La durée d'un tracé et les ronds (StyloTemps). Le tracé est minuté comme le planificateur de Marlin le joue
//! (accélérations, vitesse aux jonctions, plafond CoreXY) ; les calages, comme le guide du firmware les fait. Les nombres
//! viennent du dépôt firmware (branche od3d/integ-74) ; ceux que le code ne donne pas sont marqués « supposé ».
//! Des secondes partout.
#![allow(clippy::neg_cmp_op_on_partial_ord)] // « !(a > b) » : NaN répond comme en JavaScript
use crate::erreur::Res;
use crate::js::{self, arrondi, hypot, hypot_n, max, min};
use crate::types::{Boite, Mouvement};
use crate::valeur::{Pt, Val};
use crate::{arg, json, objet};
use std::f64::consts::PI;

/* ---------- Le planificateur de Marlin, en mode stylo ---------- */
// X et Y : les limites de la machine, que le mode stylo ne plafonne plus depuis FIRMWARE_RAPIDE ; Z : 20 mm/s, plafond du
// mode. A_XY : l'accélération posée à l'entrée du mode, celle des trajets du guide, qui gardent leur vitesse, V_GUIDE
const V_XY: f64 = 350.0;
const A_MAX_XY: f64 = 10000.0;
const V_Z: f64 = 20.0;
const A_XY: f64 = 1500.0;
const V_GUIDE: f64 = 150.0;
const A_Z: f64 = 1000.0; // M201 Z
const JD: f64 = 0.01; // déviation de jonction
const V_MIN: f64 = 0.05; // MINIMUM_PLANNER_SPEED : un demi-tour s'arrête
const TAMPON: usize = 31; // BLOCK_BUFFER_SIZE 32, dont une case vide

/// Durée d'un bloc de l mm entré à v0, sorti à v1, palier v, accélération a : trapèze, ou triangle s'il est court.
fn trapeze(l: f64, v0: f64, v1: f64, v: f64, a: f64) -> f64 {
    let pic = a * l + (v0 * v0 + v1 * v1) / 2.0; // le carré de la plus haute vitesse que l permet
    if pic <= v * v {
        return (2.0 * pic.sqrt() - v0 - v1) / a;
    }
    (2.0 * v - v0 - v1) / a + (l - (2.0 * v * v - v0 * v0 - v1 * v1) / (2.0 * a)) / v
}
// CoreXY : la vitesse est bornée par moteur, |vx| + |vy| sous le M203 X ; l'accélération par axe cartésien
fn corexy(ux: f64, uy: f64, x: f64, m: f64) -> f64 {
    min(x, m / (ux.abs() + uy.abs()))
}
fn par_axe(ux: f64, uy: f64, a: f64, m: f64) -> f64 {
    min(a, m / max(ux.abs(), uy.abs()))
}
// acos approché de Marlin : l'angle dont tourne un segment court presque droit
fn angle_marlin(t: f64) -> f64 {
    PI / 2.0 - (0.032843707 + t * (-1.451838349 + t * (29.66153956 + t * (-131.1123477 + t * (262.8130562 + t * (-242.7199627 + t * 84.31466202))))))
}

struct Bloc {
    m: usize,
    l: f64,
    u: [f64; 3],
    a: f64,
    v: f64,
    arret: bool,
}
#[allow(clippy::approx_constant)] // le nombre écrit dans le firmware
/// Vitesse² permise à la jonction du bloc p vers le bloc b (déviation de jonction).
fn jonction(p: &Bloc, b: &Bloc) -> f64 {
    let c = -(p.u[0] * b.u[0] + p.u[1] * b.u[1] + p.u[2] * b.u[2]);
    if c > 0.999999 {
        return V_MIN * V_MIN;
    }
    let cc = max(c, -0.999999);
    let j = [b.u[0] - p.u[0], b.u[1] - p.u[1], b.u[2] - p.u[2]];
    let n = hypot_n(&j);
    // l'accélération de Z borne un virage vers Z
    let a = min(b.a, if j[2] != 0.0 && !j[2].is_nan() { A_Z * n / j[2].abs() } else { f64::INFINITY });
    let s = (0.5 * (1.0 - cc)).sqrt();
    let mut v2 = a * JD * s / (1.0 - s);
    if b.l < 1.0 && cc < -0.7071067812 {
        v2 = min(v2, b.l * a / angle_marlin(-cc)); // JD_SMALL_SEGMENT_HANDLING
    }
    min(min(v2, b.v * b.v), p.v * p.v)
}

/// Les mm/s du fichier (tracé, stylo levé, pose) et l'accélération du M204 du stylo.
pub struct Vitesses {
    pub vitesse: f64,
    pub trajet: f64,
    pub z: f64,
    pub acceleration: f64,
}
/// Réécrit la durée de chaque mouvement d'un stylo ; rend la durée du stylo. z0 : le Z où M2021 laisse la pointe.
pub fn minuter(mouvements: &mut [Mouvement], v: &Vitesses, z0: f64) -> f64 {
    let r = |v: f64| arrondi(v * 100.0) / 100.0; // la machine lit les 2 décimales du fichier
    let mut blocs: Vec<Bloc> = Vec::with_capacity(mouvements.len());
    let mut xy: Option<[f64; 2]> = None;
    let (mut zc, mut arret, mut acc) = (r(z0), true, v.acceleration); // M2021 rend la main tête arrêtée
    let vrai = |x: Option<f64>| x.filter(|x| *x != 0.0 && !x.is_nan());
    for (i, m) in mouvements.iter_mut().enumerate() {
        m.duree = 0.0;
        if let Some(a) = vrai(m.acceleration) {
            acc = a; // un M204 (essai d'accélération) : pour les blocs d'après
            continue;
        }
        if let Some(t) = vrai(m.attente) {
            m.duree = t / 1000.0; // G4 attend la fin des mouvements
            arret = true;
            continue;
        }
        let d = if let Some(z) = m.z {
            let d = [0.0, 0.0, r(z) - zc];
            zc = r(z);
            d
        } else {
            let [x, y] = *xy.get_or_insert([r(m.de[0]), r(m.de[1])]);
            let d = [r(m.a[0]) - x, r(m.a[1]) - y, 0.0];
            xy = Some([r(m.a[0]), r(m.a[1])]);
            d
        };
        let l = hypot_n(&d);
        if l < 1e-6 {
            continue; // rien à faire : Marlin n'en fait pas un bloc
        }
        let u = [d[0] / l, d[1] / l, d[2] / l];
        let (a, vit) = if m.z.is_some() {
            // Z : l'accélération du M204 aussi, bornée par celle de Z
            (min(A_Z, acc), min(v.z, V_Z))
        } else {
            let x = if m.trace == Some(true) { vrai(m.vitesse).unwrap_or(v.vitesse) } else { v.trajet };
            (par_axe(u[0], u[1], acc, A_MAX_XY), corexy(u[0], u[1], x, V_XY))
        };
        blocs.push(Bloc { m: i, l, u, a, v: vit, arret });
        arret = false;
    }
    // vitesses² aux entrées : en arrière (pouvoir freiner, dans ce que le tampon voit), puis en avant (pouvoir accélérer)
    let n = blocs.len();
    let mut e = vec![0.0f64; n];
    let sortie = |e: &[f64], k: usize| if k + 1 < n && !blocs[k + 1].arret { e[k + 1] } else { 0.0 };
    let mut devant = 0.0;
    for k in (0..n).rev() {
        let b = &blocs[k];
        devant += b.l - if k + TAMPON < n { blocs[k + TAMPON].l } else { 0.0 };
        e[k] = if b.arret || k == 0 { 0.0 } else { min(min(jonction(&blocs[k - 1], b), sortie(&e, k) + 2.0 * b.a * b.l), 2.0 * b.a * devant) };
    }
    for k in 1..n {
        if !blocs[k].arret {
            e[k] = min(e[k], e[k - 1] + 2.0 * blocs[k - 1].a * blocs[k - 1].l);
        }
    }
    for (k, b) in blocs.iter().enumerate() {
        mouvements[b.m].duree = trapeze(b.l, e[k].sqrt(), sortie(&e, k).sqrt(), b.v, b.a);
    }
    mouvements.iter().fold(0.0, |t, m| t + m.duree)
}

/* ---------- Les ronds : ralentir dans les courbes, couper les longs ronds (réglages de chaque stylo) ---------- */
// mm, mm (un « long » rond : le tour d'un rond de 10 mm ; les lettres restent entières), mm, mm/s
const RECOUVRE: f64 = 1.0;
const MORCEAU_MIN: f64 = 30.0;
const RESTE_MIN: f64 = 5.0;
const PALIER: f64 = 5.0;

thread_local! {
    static REGLAGES: Val = json::donnees(include_str!("donnees/temps.json"));
}
pub struct Ronds {
    pub courbe: f64,
    pub coupe_tours: f64,
    pub coupe_longueur: f64,
}
/// Les réglages des ronds d'un stylo : les siens bornés, sinon ceux de son type.
pub fn valeurs(s: &Val) -> Ronds {
    let profil = s.champ("profil").texte().unwrap_or("");
    REGLAGES.with(|t| {
        let l = t.elements();
        let mut v = l.iter().map(|r| {
            let id = r.champ("id").texte().unwrap_or("");
            let x = s.champ(id);
            let n = js::nombre(x);
            if x.absent() || x.texte() == Some("") || !n.is_finite() {
                r.champ("parType").champ(profil).num().or(r.champ("defaut").num()).unwrap_or(0.0)
            } else {
                min(js::nombre(r.champ("max")), max(js::nombre(r.champ("min")), n))
            }
        });
        let mut suivant = || v.next().unwrap_or(0.0);
        Ronds { courbe: suivant(), coupe_tours: suivant(), coupe_longueur: suivant() }
    })
}

fn long(a: Pt, b: Pt) -> f64 {
    hypot(b[0] - a[0], b[1] - a[1])
}
// l'angle dont tourne le trait en b (signé, radians) ; 0 sur un segment nul
fn tourne(a: Pt, b: Pt, c: Pt) -> f64 {
    ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])).atan2((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]))
}

/// Les morceaux d'un long rond, chacun d'après une coupe repartant en arrière ; vide : le trait n'est pas coupé.
pub fn couper_rond(p: &[Pt], degres: f64, longueur: f64) -> Vec<Vec<Pt>> {
    let n = p.len();
    let mut sortie: Vec<Vec<Pt>> = Vec::new();
    if n == 0 || !(degres > 0.0 || longueur > 0.0) {
        return sortie;
    }
    let mut cum = vec![0.0];
    for i in 1..n {
        cum.push(cum[i - 1] + long(p[i - 1], p[i]));
    }
    let (mut morceau, mut debut, mut angle) = (vec![p[0]], 0.0, 0.0);
    for i in 1..n {
        morceau.push(p[i]);
        if i == n - 1 {
            break;
        }
        angle += tourne(p[i - 1], p[i], p[i + 1]);
        let fait = cum[i] - debut;
        // signé : un rond s'additionne, un zigzag ou une vague s'annule ; jamais un morceau ni un reste trop court
        if !((degres > 0.0 && angle.abs() * 180.0 / PI >= degres) || (longueur > 0.0 && fait >= longueur)) || fait < MORCEAU_MIN || cum[n - 1] - cum[i] < RESTE_MIN {
            continue;
        }
        // le morceau suivant repart RECOUVRE mm en arrière : il recouvre la fin du précédent (pas de blanc à la reprise)
        let s = cum[i] - RECOUVRE;
        let mut k = i - 1;
        while k > 0 && cum[k] > s {
            k -= 1;
        }
        let d = cum[k + 1] - cum[k];
        let f = (s - cum[k]) / if d != 0.0 && !d.is_nan() { d } else { 1.0 };
        let mut suivant = vec![[p[k][0] + (p[k + 1][0] - p[k][0]) * f, p[k][1] + (p[k + 1][1] - p[k][1]) * f]];
        suivant.extend_from_slice(&p[k + 1..=i]);
        sortie.push(std::mem::replace(&mut morceau, suivant));
        (debut, angle) = (s, 0.0);
    }
    if !sortie.is_empty() {
        sortie.push(morceau);
    }
    sortie
}

/// La vitesse de chaque segment (mm/s), ralentie dans les courbes ; None : rien à ralentir.
pub fn vitesses(points: &[Pt], a: f64, vmax: f64) -> Option<Vec<f64>> {
    if !(a > 0.0) || points.len() < 3 {
        return None;
    }
    let n = points.len() - 1; // segments
    let ferme = long(points[0], points[n]) < 1e-9;
    let l: Vec<f64> = (0..n).map(|j| long(points[j], points[j + 1])).collect();
    // l'angle à chaque sommet, en valeur absolue (aux bouts d'un trait ouvert : 0) ; un trait fermé fait le tour
    let theta = |i: usize| {
        if i > 0 && i < n {
            tourne(points[i - 1], points[i], points[i + 1]).abs()
        } else if ferme {
            tourne(points[n - 1], points[0], points[1]).abs()
        } else {
            0.0
        }
    };
    let lg = |j: isize| if j >= 0 && (j as usize) < n { l[j as usize] } else if ferme { l[(j + n as isize) as usize % n] } else { 0.0 };
    let mut ralenti = false;
    let v: Vec<f64> = (0..n)
        .map(|j| {
            // courbure du segment : les angles à ses deux bouts sur la longueur qui leur revient (lissée sur ses voisins)
            let s = lg(j as isize - 1) / 2.0 + l[j] + lg(j as isize + 1) / 2.0;
            let k = (theta(j) + theta(j + 1)) / if s != 0.0 && !s.is_nan() { s } else { 1.0 };
            let lim = if k > 0.0 { (a / k).sqrt() } else { f64::INFINITY };
            if lim >= vmax {
                return vmax;
            }
            ralenti = true;
            max(PALIER, (lim / PALIER).floor() * PALIER)
        })
        .collect();
    ralenti.then_some(v)
}

/* ---------- Le guide du firmware, en repère machine : [x, y, z] de la buse ---------- */
type P3 = [f64; 3];
const ECHANGE: P3 = [205.0, 40.0, 120.0];
const ROND_N: Pt = [31.9, 127.0]; // le rond, la pointe par rapport à la buse
const DECALAGE: Pt = [13.8, -36.9];
const ROND: Pt = [ROND_N[0] - DECALAGE[0], ROND_N[1] - DECALAGE[1]]; // la buse quand la pointe est au centre du rond
const COIN: Pt = [20.5, -125.0]; // coin de la feuille (repère du rond)
const POCHE: Pt = [1.0, 30.0]; // poche du calage Z
const SURVOL: f64 = 14.0;
const PAPIER: f64 = 0.1;
const ROND_HAUT: f64 = 11.0;
const D: f64 = 20.0; // dépassement de la pointe : supposé, milieu de la consigne 15 à 25, comme la gravité
const Z_DEPART: f64 = 91.0; // min(120, 31 + 60)
const Z_LIBRE: f64 = 62.0; // min(Z_DEPART, max(D + 20, 60 + 2))
const HORS: f64 = D + ROND_HAUT + SURVOL; // hors de la poche, hors du rond
const ZERO: f64 = 0.03 + 0.5; // zéro en l'air : la voie se pose, puis 0,5 s
const PESEE: f64 = 0.5 + 1.0 + 0.5 + 1.5; // bague vide, stylo posé, pesée, « Stylo détecté »
const ECHANTILLON: f64 = 1.5 / 320.0; // 320 échantillons/s ; WaitBarrier en attend 1,5 période
const LATENCE: f64 = 0.01; // un mouvement mis en file puis attendu : supposé
const SEUIL: f64 = 5.0; // contact : 3 écarts-types, 5 g au moins ; bruit supposé faible
const PROFONDEUR: f64 = 0.3; // un toucher sous le dessus du rond : 0,3 mm pour une pointe raide
const ORIGINE: f64 = 45.0; // G28 : retours X/Y, affinage CoreXY, Z palpé, tôle ; supposé, prudent
const PAR_POINT: f64 = 3.0; // un point du plateau (G29 P1 C)
const TOUCHER_FEUILLE: f64 = 5.0; // le toucher de la feuille au point X Y du M2021 : estimation de l'auteur du firmware

const fn maj_y() -> [f64; 7] {
    let mut r = [0.0; 7];
    let mut k = 0;
    while k < 7 {
        r[k] = 13.7 + 32.1 * k as f64;
        k += 1;
    }
    r
}
const MAJ_X: [f64; 7] = [14.3, 51.2, 88.1, 125.0, 161.9, 198.8, 235.7]; // points majeurs du maillage
const MAJ_Y: [f64; 7] = maj_y();

fn en_z(l: f64) -> f64 {
    trapeze(l.abs(), 0.0, 0.0, V_Z, A_Z)
}
fn en_xy(dx: f64, dy: f64) -> f64 {
    let l = hypot(dx, dy);
    if l == 0.0 || l.is_nan() { l } else { trapeze(l, 0.0, 0.0, corexy(dx / l, dy / l, V_GUIDE, V_XY), A_XY) }
}
/// Un trajet du guide : Z d'abord s'il monte, puis X/Y, puis Z s'il descend ; attendu.
fn aller(de: P3, a: P3) -> f64 {
    en_z(a[2] - de[2]) + en_xy(a[0] - de[0], a[1] - de[1]) + LATENCE
}
// un mouvement surveillé vers la pointe, arrêt net au contact : la voie se pose 30 ms, puis vitesse_sure (15 ms de réaction
// sur 2 000 g/mm) avec la limite de la pression : 7,8 mm/s pour 80 g, 1,8 pour 20 g
fn surveille(l: f64, p: f64) -> f64 {
    0.03 + trapeze(l, 0.0, 0.0, min(10.0, max(1.0, (min(250.0, max(3.0 * p, 60.0)) - SEUIL) / (2000.0 * 0.015))), A_Z) + LATENCE
}
// un pas de la passe fine : 40 ms, 4 échantillons, 0,01 mm à 1 mm/s
fn pas_fin() -> f64 {
    0.04 + 4.0 * ECHANTILLON + trapeze(0.01, 0.0, 0.0, 1.0, A_Z) + LATENCE
}
// un toucher du rond, 3 mm à côté du précédent (supposé) : un contact remonte de 1 mm ; un vide descend sous le dessus et le
// trajet suivant remonte
fn toucher(contact: bool, p: f64) -> f64 {
    en_xy(3.0, 0.0) + LATENCE + if contact { surveille(1.0, p) + en_z(1.0) + LATENCE } else { surveille(1.0 + PROFONDEUR, p) + en_z(1.0 + PROFONDEUR) }
}
// recherche rapide : 21 touchers, le premier sur le dessus encore inconnu (2,5 mm), puis 4 bords × (contact à 3 mm, vide à
// 7 mm, 3 dichotomies moitié-moitié)
fn rapide(p: f64) -> f64 {
    ZERO + LATENCE + surveille(2.5, p) + en_z(1.0) + LATENCE + 10.0 * toucher(true, p) + 10.0 * toucher(false, p)
}
// recherche complète après une rapide ratée : environ 40 contacts et 11 vides
fn complete(p: f64) -> f64 {
    40.0 * toucher(true, p) + 11.0 * toucher(false, p)
}

#[derive(Clone, Copy, PartialEq)]
pub enum Calage {
    Capteur,
    Gravite,
    Main,
}
/// Un M2021 : de « depuis » jusqu'à la pointe au-dessus du coin du dessin ; sans les gestes. feuille : le M2021 donne X Y
/// (le stylo a un premier point), le capteur touche aussi la feuille.
fn caler(mode: Calage, depuis: P3, coin: P3, premier_stylo: bool, p: f64, feuille: bool) -> f64 {
    let q = [ROND[0] + POCHE[0], ROND[1] + POCHE[1]];
    let en = |z: f64| [q[0], q[1], z];
    let rond = |z: f64| [ROND[0], ROND[1], z];
    let mut t = aller(depuis, ECHANGE);
    let mut ici = en(HORS);
    match mode {
        Calage::Capteur => {
            t += PESEE + aller(ECHANGE, en(Z_DEPART)) + en_z(Z_DEPART - Z_LIBRE) + LATENCE
                + ZERO + surveille(Z_LIBRE - (D + 2.0), p) + 200.0 * pas_fin() + en_z(2.0) + LATENCE // palper : approche, 2 mm de passe fine, relevée
                + en_z(HORS - (D + 2.0)) + LATENCE // hors de la poche
                + aller(ici, rond(D + 13.5)) + rapide(p) + en_z(HORS - (D + 12.0)) + LATENCE // xy_auto, hors du rond
                + if feuille { TOUCHER_FEUILLE } else { 0.0 }; // caler_sur_feuille
            ici = rond(HORS);
        }
        Calage::Gravite => t += aller(ECHANGE, en(20.0)) + en_z(HORS - 20.0) + LATENCE, // buse à Z 20 au-dessus de la poche
        Calage::Main => t += aller(ECHANGE, en(Z_DEPART)) + en_z(Z_DEPART - Z_LIBRE) + LATENCE + ZERO + surveille(Z_LIBRE - (D + 5.0), p) + en_z(HORS - D) + LATENCE,
    }
    // à la main et par gravité, le X/Y du premier stylo se fait à la main, les suivants le gardent
    if mode != Calage::Capteur && premier_stylo {
        t += aller(ici, rond(D + 14.5)) + ZERO;
        ici = rond(D + 14.5);
    }
    t + aller(ici, coin) // poser_dessin
}

/// Points palpés sur un axe.
fn choisir(m: &[f64; 7], a: f64, b: f64) -> usize {
    let (mut lo, mut hi) = (0usize, m.len() - 1);
    for (i, v) in m.iter().enumerate() {
        if *v <= a {
            lo = i;
        }
    }
    for i in (0..m.len()).rev() {
        if m[i] >= b {
            hi = i;
        }
    }
    lo = lo.min(if hi == 0 { 0 } else { hi - 1 });
    hi = hi.max(lo + 1);
    ((m[hi] - m[lo]) / 140.0).ceil().max(1.0).min((hi - lo) as f64) as usize + 1
}
/// Points de la mesure du plateau pour la boîte du dessin.
fn points(b: &Boite) -> usize {
    let c = [ROND_N[0] + COIN[0], ROND_N[1] + COIN[1]];
    let q = [ROND_N[0] + POCHE[0], ROND_N[1] + POCHE[1]];
    let m = 3.0 + 12.0;
    choisir(&MAJ_X, min(c[0] + b.x0 - 3.0, q[0] - m), max(c[0] + b.x1 + 3.0, q[0] + m)) * choisir(&MAJ_Y, min(c[1] + b.y0 - 3.0, q[1] - m), max(c[1] + b.y1 + 3.0, q[1] + m))
}

pub struct Options {
    pub premier: bool,
    pub calage: Calage,
    pub pression: f64,
    /// tracé, déplacements, poses, calages, origine : pour caler l'estimation sur une vraie séance
    pub facteurs: [f64; 5],
}
impl Default for Options {
    fn default() -> Self {
        Options { premier: true, calage: Calage::Capteur, pression: 80.0, facteurs: [1.0; 5] }
    }
}
pub struct Estimation {
    pub total: f64,
    pub trace: f64,
    pub deplacements: f64,
    pub poses: f64,
    pub calages: f64,
    pub origine: f64,
    /// (tracé, calage) de chaque stylo
    pub par_stylo: Vec<(f64, f64)>,
    pub calage: Calage,
    pub points: usize,
}
/// La séance : boîte du dessin, et pour chaque stylo sa pression et ses mouvements (durées posées par `minuter`).
pub fn estimer(b: &Boite, stylos: &[(Option<f64>, &[Mouvement])], o: &Options) -> Estimation {
    let [f_trace, f_depl, f_poses, f_calages, f_origine] = o.facteurs;
    let machine = |[x, y]: Pt, z: f64| [ROND[0] + COIN[0] + x, ROND[1] + COIN[1] + y, D + PAPIER + z - 100.0];
    let coin = machine([b.x0, b.y0], 100.0 + SURVOL);
    let (mut trace, mut deplacements, mut poses, mut calages) = (0.0, 0.0, 0.0, 0.0);
    let mut ici = ECHANGE; // shortcut: au premier dessin, la tête part du dernier point palpé, pas de l'échange (1 s au plus)
    let par_stylo = stylos
        .iter()
        .enumerate()
        .map(|(i, (pression, mouvements))| {
            let c = f_calages * caler(o.calage, ici, coin, i == 0, pression.unwrap_or(o.pression), !mouvements.is_empty());
            let mut t = 0.0;
            for m in mouvements.iter() {
                let pose = m.z.is_some() || m.attente.is_some_and(|a| a != 0.0 && !a.is_nan());
                let (somme, f) = if pose { (&mut poses, f_poses) } else if m.trace == Some(true) { (&mut trace, f_trace) } else { (&mut deplacements, f_depl) };
                let d = f * m.duree;
                *somme += d;
                t += d;
            }
            calages += c;
            // aucun mouvement : ses traits étaient tous trop courts, la pointe reste au coin
            ici = mouvements.last().map_or(coin, |d| machine(d.a, d.z.unwrap_or(100.0 + SURVOL)));
            (t, c)
        })
        .collect();
    calages += f_calages * aller(ici, ECHANGE); // M2022
    let n = points(b);
    // plateau baissé à Z 120 depuis Z 2
    let origine = if o.premier { f_origine * (ORIGINE + n as f64 * PAR_POINT + en_z(120.0 - 2.0) + LATENCE) } else { 0.0 };
    Estimation { total: trace + deplacements + poses + calages + origine, trace, deplacements, poses, calages, origine, par_stylo, calage: o.calage, points: n }
}

fn hypotheses(e: &Estimation, o: &Options) -> Val {
    let (n, p) = (e.points, o.pression);
    let paire = |fr: String, en: String| Val::Liste(vec![fr.into(), en.into()]);
    Val::Liste(vec![
        paire("Vos gestes ne sont pas comptés : monter et retirer les stylos, poser la base et la feuille, répondre à l’écran.".into(),
            "Your own steps are not counted: mounting and removing pens, placing the base and the sheet, answering the screen.".into()),
        if o.premier {
            paire(format!("Origine : {}, valeur prudente (pas encore mesurée) ; plateau : {n} points. Buse ou plateau chauds : le refroidissement en plus.", duree(ORIGINE)),
                format!("Homing: {}, a cautious value (not measured yet); bed: {n} points. Hot nozzle or bed: the cooling on top.", duree(ORIGINE)))
        } else {
            paire("Dessin enchaîné : ni origine ni mesure du plateau.".into(), "Chained drawing: no homing and no bed measurement.".into())
        },
        match e.calage {
            Calage::Capteur => paire(format!("Calage par le capteur : un stylo aussi long que le précédent ; rond pas trouvé tout de suite : {} de plus.", duree(complete(p))),
                format!("Sensor calibration: a pen as long as the previous one; post not found at once: {} more.", duree(complete(p)))),
            Calage::Gravite => paire("Calage par gravité : seuls les trajets de la tête sont comptés.".into(), "Gravity calibration: only the head’s moves are counted.".into()),
            Calage::Main => paire("Calage à la main : seuls les trajets de la tête sont comptés.".into(), "Manual calibration: only the head’s moves are counted.".into()),
        },
    ])
}
fn nom_calage(c: Calage) -> &'static str {
    match c {
        Calage::Capteur => "capteur",
        Calage::Gravite => "gravite",
        Calage::Main => "main",
    }
}

/// « 6 min 20 s » : moins d'une minute à la seconde, moins d'une heure à 10 s.
pub fn duree(s: f64) -> String {
    let c = js::chiffres;
    if s < 59.5 {
        return format!("{} s", c(max(0.0, arrondi(s))));
    }
    if s < 3595.0 {
        let t = arrondi(s / 10.0) * 10.0;
        let r = t % 60.0;
        let secondes = if r != 0.0 && !r.is_nan() { format!(" {} s", c(r)) } else { String::new() };
        return format!("{} min{secondes}", c((t / 60.0).floor()));
    }
    let m = arrondi(s / 60.0);
    format!("{} h {:0>2} min", c((m / 60.0).floor()), c(m % 60.0))
}

/// Les deux lignes montrées sous le dessin.
fn texte(e: &Val, langue: &str) -> Vec<String> {
    let en = langue == "en";
    let n = e.champ("parStylo").longueur();
    let v = |k: &str| js::nombre(e.champ(k));
    let choix = |a: &'static str, b: &'static str| if en { a } else { b };
    let mut parties = vec![
        format!("{}{}", choix("drawing ", "tracé "), duree(v("trace") + v("deplacements") + v("poses"))),
        format!("{}{}", if en { "calibration " } else if n > 1 { "calages " } else { "calage " }, duree(v("calages"))),
    ];
    if js::vrai(e.champ("origine")) {
        parties.push(format!("{}{}", choix("homing and bed ", "origine et plateau "), duree(v("origine"))));
    }
    let gestes = if n > 1 {
        if en { format!("+ your {n} pen changes") } else { format!("+ vos {n} changements de stylo") }
    } else {
        choix("+ mounting your pen", "+ la pose de votre stylo").to_string()
    };
    let suite = match e.champ("calage").texte() {
        Some("main") => choix(" and their manual calibration", " et leur calage à la main"),
        Some("gravite") => choix(" and their gravity calibration", " et leur calage par gravité"),
        _ => "",
    };
    vec![format!("≈ {}{}{}", duree(v("total")), choix(": ", " : "), parties.join(", ")), gestes + suite]
}

/* ---------- Ce que la page appelle ---------- */
pub fn mouvement(v: &Val) -> Mouvement {
    let pt = |k: &str| { let n = v.champ(k).nombres(); [n.first().copied().unwrap_or(f64::NAN), n.get(1).copied().unwrap_or(f64::NAN)] };
    let n = |k: &str| { let c = v.champ(k); (!c.absent()).then(|| js::nombre(c)) };
    Mouvement {
        de: pt("de"),
        a: pt("a"),
        trace: Some(js::vrai(v.champ("trace"))),
        z: n("z"),
        attente: n("attente"),
        acceleration: n("acceleration"),
        vitesse: n("vitesse"),
        duree: js::nombre(v.champ("duree")),
        ..Default::default()
    }
}
fn mouvements(v: &Val) -> Vec<Mouvement> {
    v.elements().iter().map(mouvement).collect()
}

pub const FONCTIONS: &[&str] = &["minuter", "estimer", "texte", "duree", "valeurs", "couper", "vitesses"];
pub fn constantes() -> Val {
    objet! { "REGLAGES" => REGLAGES.with(Val::clone) }
}
pub fn appeler(f: &str, a: &[Val]) -> Res {
    let n = |i: usize| js::nombre(arg(a, i));
    Ok(match f {
        "minuter" => {
            let mut m = mouvements(arg(a, 0));
            let o = arg(a, 1);
            let v = |k: &str| js::nombre(o.champ(k));
            let acceleration = if o.champ("acceleration").indefini() { A_XY } else { v("acceleration") };
            let total = minuter(&mut m, &Vitesses { vitesse: v("vitesse"), trajet: v("trajet"), z: v("z"), acceleration }, n(2));
            // ui/moteur.js repose les durées dans les mouvements de l'appelant
            crate::liste![m.iter().map(|m| m.duree).collect::<Vec<f64>>(), total]
        }
        "estimer" => {
            let (plan, o) = (arg(a, 0), arg(a, 1));
            let mut opts = Options::default();
            if !o.champ("premier").indefini() { opts.premier = js::vrai(o.champ("premier")); }
            opts.calage = match o.champ("calage").texte() { Some("gravite") => Calage::Gravite, Some("main") => Calage::Main, _ => Calage::Capteur };
            if !o.champ("pression").indefini() { opts.pression = js::nombre(o.champ("pression")); }
            let facteurs = o.champ("facteurs");
            for (i, k) in ["trace", "deplacements", "poses", "calages", "origine"].iter().enumerate() {
                if facteurs.a(k) { opts.facteurs[i] = js::nombre(facteurs.champ(k)); }
            }
            let stylos = plan.champ("stylos").elements();
            let lus: Vec<(Option<f64>, Vec<Mouvement>)> = stylos
                .iter()
                .map(|s| { let p = s.champ("pression"); ((!p.absent()).then(|| js::nombre(p)), mouvements(s.champ("mouvements"))) })
                .collect();
            let refs: Vec<_> = lus.iter().map(|(p, m)| (*p, m.as_slice())).collect();
            let e = estimer(&Boite::from(plan.champ("boite")), &refs, &opts);
            objet! {
                "total" => e.total, "trace" => e.trace, "deplacements" => e.deplacements, "poses" => e.poses, "calages" => e.calages, "origine" => e.origine,
                "parStylo" => e.par_stylo.iter().map(|&(t, c)| objet! { "trace" => t, "calage" => c, "total" => t + c }).collect::<Vec<_>>(),
                "calage" => nom_calage(e.calage), "hypotheses" => hypotheses(&e, &opts),
            }
        }
        "texte" => {
            let langue = if arg(a, 1).indefini() { Some("fr") } else { arg(a, 1).texte() };
            texte(arg(a, 0), langue.unwrap_or("")).into_iter().map(Val::from).collect::<Vec<_>>().into()
        }
        "duree" => duree(n(0)).into(),
        "valeurs" => {
            let r = valeurs(arg(a, 0));
            objet! { "courbe" => r.courbe, "coupeTours" => r.coupe_tours, "coupeLongueur" => r.coupe_longueur }
        }
        "couper" => {
            let (degres, longueur) = (n(1), n(2));
            if !(degres > 0.0 || longueur > 0.0) {
                return Ok(arg(a, 0).clone());
            }
            let mut sortie = Vec::new();
            // chaque morceau garde tout ce que porte son trait
            for t in arg(a, 0).elements().iter() {
                let morceaux = couper_rond(&t.champ("points").paires(), degres, longueur);
                if morceaux.is_empty() {
                    sortie.push(t.clone());
                }
                for (i, points) in morceaux.into_iter().enumerate() {
                    let mut m = objet! { ..t, "points" => points, "ferme" => false };
                    if i > 0 { m.poser("reprise", true); }
                    sortie.push(m);
                }
            }
            sortie.into()
        }
        "vitesses" => vitesses(&arg(a, 0).paires(), n(1), n(2)).into(),
        _ => unreachable!(),
    })
}
