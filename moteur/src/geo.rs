//! La géométrie du tracé (module « geo », StyloGeo dans la page) : matrices, chemins SVG, feuille, tri des traits.
//! Repère de la feuille : origine au coin bas gauche de la feuille posée, X vers la droite, Y vers le fond, en mm.
use crate::erreur::{Erreur, Res};
use crate::js::{self, borner, hypot};
use crate::types::{Boite, Forme, Trait};
use crate::valeur::{Pt, Val};
use crate::{arg, objet};

/* ---------- Cotes de la base et du porte-stylo : à changer ici seulement, si la pièce change ---------- */
pub const FEUILLE_L: f64 = 148.0;
pub const FEUILLE_H: f64 = 210.0;
/// les bords de la feuille, sous le cadre de la base
pub const MARGE: f64 = 6.0;
/// Le stylo est tenu devant la buse : le haut de la feuille est hors d'atteinte (un stylo de Ø 20 atteint Y 175,6).
pub const MARGE_HAUT: f64 = 40.0;
pub const ZONE: Boite = Boite { x0: MARGE, y0: MARGE, x1: FEUILLE_L - MARGE, y1: FEUILLE_H - MARGE_HAUT };
/// mm du plus grand côté d'une image, avant l'échelle de l'objet
pub const PHOTO_COTE: f64 = 100.0;
/// part (%) de points de formes pleines au-delà de laquelle un SVG se trace comme une image
pub const VECTORISE: f64 = 70.0;

/* ---------- Plafonds d'un dessin : au-delà, la lecture s'arrête avec un message ---------- */
pub const TRAITS_MAX: usize = 20_000;
pub const POINTS_MAX: usize = 200_000;

pub fn dist(a: Pt, b: Pt) -> f64 {
    hypot(a[0] - b[0], a[1] - b[1])
}

/* ---------- Matrices (a b c d e f, comme SVG) ---------- */
pub type Mat = [f64; 6];
pub const IDENTITE: Mat = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
pub fn mul(m: &Mat, n: &Mat) -> Mat {
    [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
        m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]
}
pub fn appliquer(m: &Mat, p: Pt) -> Pt {
    [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]]
}
pub fn matrice(v: &Val) -> Mat {
    let n = v.nombres();
    std::array::from_fn(|i| n.get(i).copied().unwrap_or(f64::NAN))
}

/* ---------- Chemins ---------- */
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Seg {
    Droite(Pt),
    /// x1 y1 x2 y2 x y : arcs et quadratiques deviennent des cubiques
    Cubique([f64; 6]),
}
#[derive(Clone, Debug, PartialEq)]
pub struct SousChemin { pub depart: Pt, pub segs: Vec<Seg>, pub ferme: bool }
impl From<SousChemin> for Val {
    fn from(s: SousChemin) -> Val {
        let segs = s.segs.into_iter().map(|g| match g { Seg::Droite(p) => Val::from(p), Seg::Cubique(c) => Val::from(c) }).collect::<Vec<_>>();
        objet! { "depart" => s.depart, "segs" => segs, "ferme" => s.ferme }
    }
}
impl From<&Val> for SousChemin {
    fn from(v: &Val) -> SousChemin {
        let segs = v.champ("segs").elements().iter().map(|g| { let n = g.nombres(); if n.len() == 2 { Seg::Droite([n[0], n[1]]) } else { Seg::Cubique(matrice(g)) } }).collect();
        let d = v.champ("depart").nombres();
        SousChemin { depart: [d[0], d[1]], segs, ferme: js::vrai(v.champ("ferme")) }
    }
}

/// Le « d » d'un chemin en sous-chemins. Une erreur arrête la lecture, comme dans un navigateur.
pub fn analyser_d(d: &str) -> Vec<SousChemin> {
    let s = d.as_bytes();
    let mut sortie: Vec<SousChemin> = Vec::new();
    let (mut i, mut cmd, mut prec) = (0usize, 0u8, 0u8);
    let (mut x, mut y, mut cx, mut cy) = (0.0f64, 0.0, 0.0, 0.0);
    let blanc = |i: &mut usize| while *i < s.len() && b" \t\r\n\x0c,".contains(&s[*i]) { *i += 1; };
    let nb = |i: &mut usize| -> Option<f64> {
        blanc(i);
        let n = js::decimal(d.get(*i..)?);
        let v = d[*i..*i + n].parse().ok()?;
        *i += n;
        Some(v)
    };
    let drapeau = |i: &mut usize| -> Option<bool> {
        blanc(i);
        let v = match s.get(*i) { Some(b'0') => false, Some(b'1') => true, _ => return None };
        *i += 1;
        Some(v)
    };
    // n nombres : tous sont lus, un seul qui manque arrête la lecture
    fn lire<const N: usize>(i: &mut usize, nb: &impl Fn(&mut usize) -> Option<f64>) -> Option<[f64; N]> {
        let mut v = [0.0; N];
        for x in &mut v { *x = nb(i)?; }
        Some(v)
    }
    loop {
        blanc(&mut i);
        if i >= s.len() { break; }
        if b"MmZzLlHhVvCcSsQqTtAa".contains(&s[i]) { cmd = s[i]; i += 1; } else if cmd == 0 || cmd == b'Z' || cmd == b'z' { break; }
        let (rel, c) = (cmd >= b'a', cmd.to_ascii_uppercase());
        let (ox, oy) = if rel { (x, y) } else { (0.0, 0.0) };
        if c == b'Z' {
            if let Some(sp) = sortie.last_mut() { sp.ferme = true; [x, y] = sp.depart; }
            prec = c;
            continue;
        }
        if c == b'M' {
            let Some([a, b]) = lire(&mut i, &nb) else { break };
            [x, y] = [ox + a, oy + b];
            sortie.push(SousChemin { depart: [x, y], segs: Vec::new(), ferme: false });
            cmd = if rel { b'l' } else { b'L' }; // les paires suivantes sont des droites
            prec = c;
            continue;
        }
        // après un Z sans M, le sous-chemin suivant part du même point
        if sortie.last().is_none_or(|sp| sp.ferme) { sortie.push(SousChemin { depart: [x, y], segs: Vec::new(), ferme: false }); }
        let segs = &mut sortie.last_mut().unwrap().segs;
        let reflet = |types: &[u8]| if types.contains(&prec) { [2.0 * x - cx, 2.0 * y - cy] } else { [x, y] };
        match c {
            b'L' => { let Some([a, b]) = lire(&mut i, &nb) else { break }; [x, y] = [ox + a, oy + b]; segs.push(Seg::Droite([x, y])); }
            b'H' => { let Some([a]) = lire(&mut i, &nb) else { break }; x = ox + a; segs.push(Seg::Droite([x, y])); }
            b'V' => { let Some([a]) = lire(&mut i, &nb) else { break }; y = oy + a; segs.push(Seg::Droite([x, y])); }
            b'C' | b'S' => {
                let k = if c == b'C' {
                    let Some(v) = lire::<6>(&mut i, &nb) else { break };
                    [ox + v[0], oy + v[1], ox + v[2], oy + v[3], ox + v[4], oy + v[5]]
                } else {
                    let r = reflet(b"CS");
                    let Some(v) = lire::<4>(&mut i, &nb) else { break };
                    [r[0], r[1], ox + v[0], oy + v[1], ox + v[2], oy + v[3]]
                };
                segs.push(Seg::Cubique(k));
                [_, _, cx, cy, x, y] = k;
            }
            b'Q' | b'T' => {
                let (q, e) = if c == b'Q' {
                    let Some(v) = lire::<4>(&mut i, &nb) else { break };
                    ([ox + v[0], oy + v[1]], [ox + v[2], oy + v[3]])
                } else {
                    let r = reflet(b"QT");
                    let Some(v) = lire::<2>(&mut i, &nb) else { break };
                    (r, [ox + v[0], oy + v[1]])
                };
                let t = 2.0 / 3.0;
                segs.push(Seg::Cubique([x + t * (q[0] - x), y + t * (q[1] - y), e[0] + t * (q[0] - e[0]), e[1] + t * (q[1] - e[1]), e[0], e[1]]));
                [cx, cy, x, y] = [q[0], q[1], e[0], e[1]];
            }
            _ => {
                let Some([rx, ry, angle]) = lire(&mut i, &nb) else { break };
                let (Some(grand), Some(sens)) = (drapeau(&mut i), drapeau(&mut i)) else { break };
                let Some([a, b]) = lire(&mut i, &nb) else { break };
                let e = [ox + a, oy + b];
                arc(segs, [x, y], rx, ry, angle, grand, sens, e);
                [x, y] = e;
            }
        }
        prec = c;
    }
    sortie
}

/// Un arc elliptique de SVG (notes d'implémentation F.6.5) en cubiques de 45° au plus (écart < 5e-6 du rayon).
#[allow(clippy::too_many_arguments)]
fn arc(segs: &mut Vec<Seg>, [x1, y1]: Pt, rx: f64, ry: f64, angle: f64, grand: bool, sens: bool, [x2, y2]: Pt) {
    use std::f64::consts::PI;
    if x1 == x2 && y1 == y2 { return; }
    let (mut rx, mut ry) = (rx.abs(), ry.abs());
    if rx == 0.0 || ry == 0.0 { segs.push(Seg::Droite([x2, y2])); return; }
    let phi = angle * PI / 180.0;
    let (co, si) = (phi.cos(), phi.sin());
    let (dx, dy) = ((x1 - x2) / 2.0, (y1 - y2) / 2.0);
    let (xp, yp) = (co * dx + si * dy, -si * dx + co * dy);
    let l = xp * xp / (rx * rx) + yp * yp / (ry * ry);
    if l > 1.0 { rx *= l.sqrt(); ry *= l.sqrt(); }
    let num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp;
    let den = rx * rx * yp * yp + ry * ry * xp * xp;
    let k = (if grand == sens { -1.0 } else { 1.0 }) * js::max(0.0, num / den).sqrt();
    let (cxp, cyp) = (k * rx * yp / ry, -k * ry * xp / rx);
    let (ccx, ccy) = (co * cxp - si * cyp + (x1 + x2) / 2.0, si * cxp + co * cyp + (y1 + y2) / 2.0);
    let ang = |ux: f64, uy: f64, vx: f64, vy: f64| (ux * vy - uy * vx).atan2(ux * vx + uy * vy);
    let t1 = ang(1.0, 0.0, (xp - cxp) / rx, (yp - cyp) / ry);
    let mut dt = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
    if !sens && dt > 0.0 { dt -= 2.0 * PI; } else if sens && dt < 0.0 { dt += 2.0 * PI; }
    let parts = js::max(1.0, (dt.abs() / (PI / 4.0) - 1e-9).ceil());
    let pas = dt / parts;
    let h = 4.0 / 3.0 * (pas / 4.0).tan();
    let point = |t: f64| [ccx + rx * t.cos() * co - ry * t.sin() * si, ccy + rx * t.cos() * si + ry * t.sin() * co];
    let derivee = |t: f64| [-rx * t.sin() * co - ry * t.cos() * si, -rx * t.sin() * si + ry * t.cos() * co];
    let parts = if parts.is_finite() { parts as usize } else { 0 };
    for j in 0..parts {
        let a = t1 + j as f64 * pas;
        let b = a + pas;
        let (p0, d0, d1) = (point(a), derivee(a), derivee(b));
        let p3 = if j == parts - 1 { [x2, y2] } else { point(b) };
        segs.push(Seg::Cubique([p0[0] + h * d0[0], p0[1] + h * d0[1], p3[0] - h * d1[0], p3[1] - h * d1[1], p3[0], p3[1]]));
    }
}

/// La distance du point p au segment ab.
pub fn ecart(p: Pt, a: Pt, b: Pt) -> f64 {
    let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
    let l = dx * dx + dy * dy;
    let t = if l != 0.0 && !l.is_nan() { borner(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l, [0.0, 1.0]) } else { 0.0 };
    hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}
/// La courbe reste dans l'enveloppe de ses points de contrôle : s'ils sont à moins de tol de la corde, elle aussi.
#[allow(clippy::too_many_arguments)]
fn cubique(pts: &mut Vec<Pt>, p0: Pt, p1: Pt, p2: Pt, p3: Pt, tol: f64, prof: u32) {
    if prof >= 16 || (ecart(p1, p0, p3) <= tol && ecart(p2, p0, p3) <= tol) { pts.push(p3); return; }
    let m = |a: Pt, b: Pt| [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0];
    let (a, b, c) = (m(p0, p1), m(p1, p2), m(p2, p3));
    let (ab, bc) = (m(a, b), m(b, c));
    let milieu = m(ab, bc);
    cubique(pts, p0, a, ab, milieu, tol, prof + 1);
    cubique(pts, milieu, bc, c, p3, tol, prof + 1);
}
/// Les points à moins de d du précédent sont fusionnés ; le dernier reste, pour qu'un contour se referme.
fn fusionner(pts: &[Pt], d: f64) -> Vec<Pt> {
    let mut r = vec![pts[0]];
    for (i, p) in pts.iter().enumerate().skip(1) {
        if dist(*p, r[r.len() - 1]) >= d { r.push(*p); } else if i == pts.len() - 1 && r.len() > 1 { *r.last_mut().unwrap() = *p; }
    }
    r
}
/// Les sous-chemins en lignes brisées, dans le repère de m (mm), à tol près. `reste` : points encore permis ; au-delà,
/// Limite (un seul chemin peut en donner des millions). Un point infini ôte son trait.
pub fn aplatir(sous: &[SousChemin], m: &Mat, tol: f64, mut reste: f64) -> Res<Vec<Trait>> {
    let mut sortie = Vec::new();
    for sp in sous {
        let mut p = appliquer(m, sp.depart);
        let mut pts = vec![p];
        for g in &sp.segs {
            match *g {
                Seg::Droite(q) => { p = appliquer(m, q); pts.push(p); }
                Seg::Cubique(c) => {
                    let e = appliquer(m, [c[4], c[5]]);
                    cubique(&mut pts, p, appliquer(m, [c[0], c[1]]), appliquer(m, [c[2], c[3]]), e, tol, 0);
                    p = e;
                }
            }
            if pts.len() as f64 > reste { return Err(Erreur::Limite("points")); }
        }
        if sp.ferme { pts.push(pts[0]); }
        let net = fusionner(&pts, tol);
        if net.len() > 1 && net.iter().all(|p| p[0].is_finite() && p[1].is_finite()) {
            reste -= net.len() as f64;
            sortie.push(Trait { ferme: sp.ferme && net.len() > 2, points: net, ..Default::default() });
        }
    }
    Ok(sortie)
}

/* ---------- Feuille et boîtes ---------- */
pub fn boite(traits: &[Trait]) -> Option<Boite> {
    boite_points(traits.iter().flat_map(|t| t.points.iter()))
}
pub fn boite_points<'a>(pts: impl IntoIterator<Item = &'a Pt>) -> Option<Boite> {
    let mut b: Option<Boite> = None;
    for &[x, y] in pts {
        b = Some(match b {
            None => Boite { x0: x, y0: y, x1: x, y1: y },
            Some(b) => Boite { x0: js::min(b.x0, x), y0: js::min(b.y0, y), x1: js::max(b.x1, x), y1: js::max(b.y1, y) },
        });
    }
    b
}
/// Du repère de l'objet au cadre : miroir (o.miroir), échelle, rotation autour de son centre, déplacement.
pub fn matrice_objet(o: &Val) -> Mat {
    let n = |k: &str, d: f64| js::nombre_ou(o.champ(k), d);
    let (a, e, mi) = (-n("angle", 0.0) * std::f64::consts::PI / 180.0, n("echelle", 1.0), o.champ("miroir"));
    let ex = if js::vrai(mi.champ("h")) { -e } else { e };
    let ey = if js::vrai(mi.champ("v")) { -e } else { e };
    [a.cos() * ex, a.sin() * ex, -a.sin() * ey, a.cos() * ey, n("x", 0.0), n("y", 0.0)]
}
/// Des traits mis au centre de `b` (leur boîte, d'ordinaire), y retourné s'il le faut.
pub fn centrer(mut traits: Vec<Trait>, retourner: bool, b: Option<Boite>) -> Forme {
    let Some(b) = b else { return Forme::default() };
    let (cx, cy) = ((b.x0 + b.x1) / 2.0, (b.y0 + b.y1) / 2.0);
    for p in traits.iter_mut().flat_map(|t| t.points.iter_mut()) {
        *p = [p[0] - cx, if retourner { cy - p[1] } else { p[1] - cy }];
    }
    Forme { traits, l: b.x1 - b.x0, h: b.y1 - b.y0 }
}
pub fn compter_points(traits: &[Trait]) -> usize {
    traits.iter().map(|t| t.points.len()).sum()
}
pub fn verifier_limites(traits: &[Trait]) -> Res<()> {
    if traits.len() > TRAITS_MAX { return Err(Erreur::Limite("traits")); }
    if compter_points(traits) > POINTS_MAX { return Err(Erreur::Limite("points")); }
    Ok(())
}
/// Le palier d'échelle d'une image : la puissance de 2 juste au-dessus (0,8 → 1 ; 1,1 → 2).
pub fn plafond_echelle(e: f64) -> f64 {
    let e = if e.is_nan() || e == 0.0 { 1.0 } else { e };
    2f64.powf(js::max(1.0 / 64.0, e).log2().ceil())
}

/* ---------- Placement sur la feuille ---------- */
/// La zone utile de la feuille posée pour des marges { bords, haut } (mm), dans les bornes de l'imprimante.
pub fn zone_de(m: &Val) -> Boite {
    if !js::vrai(m) { return ZONE; }
    let [bords, haut] = crate::fichier::marges(m);
    Boite { x0: bords, y0: bords, x1: FEUILLE_L - bords, y1: FEUILLE_H - haut }
}
/// La feuille vue dans le sens du dessin (paysage : 210 × 148), y vers le haut : largeur, hauteur, zone utile.
pub fn cadre(paysage: bool, marges: &Val) -> (f64, f64, Boite) {
    let z = zone_de(marges);
    if !paysage { return (FEUILLE_L, FEUILLE_H, z); }
    (FEUILLE_H, FEUILLE_L, Boite { x0: FEUILLE_H - z.y1, y0: z.x0, x1: FEUILLE_H - z.y0, y1: z.x1 })
}
/// Un point du dessin sur la feuille posée en portrait : paysage (u ; v) → (v ; 210 − u).
pub fn vers_feuille(paysage: bool, [u, v]: Pt) -> Pt {
    if paysage { [v, FEUILLE_H - u] } else { [u, v] }
}
/// Les traits d'un dessin (mm, y vers le bas) dans la zone, y vers le haut, centrés : agrandis ou réduits pour la remplir
/// (« ajuster »), ou à leur taille (« reel »).
pub fn placer(mut traits: Vec<Trait>, reel: bool, z: Boite) -> Vec<Trait> {
    let Some(b) = boite(&traits) else { return Vec::new() };
    let (w, h) = (b.x1 - b.x0, b.y1 - b.y0);
    let s = if reel { 1.0 } else { js::min(if w > 0.0 { (z.x1 - z.x0) / w } else { f64::INFINITY }, if h > 0.0 { (z.y1 - z.y0) / h } else { f64::INFINITY }) };
    let k = if s.is_finite() { s } else { 1.0 };
    let (cx, cy, bx, by) = ((z.x0 + z.x1) / 2.0, (z.y0 + z.y1) / 2.0, (b.x0 + b.x1) / 2.0, (b.y0 + b.y1) / 2.0);
    for p in traits.iter_mut().flat_map(|t| t.points.iter_mut()) { *p = [cx + (p[0] - bx) * k, cy - (p[1] - by) * k]; }
    traits
}
/// Liang-Barsky : la part du segment pq dans la zone (agrandie de e) : ses bouts, et s'il est rogné au début, à la fin.
fn segment(p: Pt, q: Pt, z: Boite, e: f64) -> Option<(Pt, Pt, bool, bool)> {
    let (mut t0, mut t1) = (0.0f64, 1.0f64);
    let (dx, dy) = (q[0] - p[0], q[1] - p[1]);
    for (a, b) in [(-dx, p[0] - z.x0 + e), (dx, z.x1 + e - p[0]), (-dy, p[1] - z.y0 + e), (dy, z.y1 + e - p[1])] {
        if a == 0.0 { if b < 0.0 { return None; } continue; }
        let r = b / a;
        if a < 0.0 { if r > t1 { return None; } t0 = js::max(t0, r); } else { if r < t0 { return None; } t1 = js::min(t1, r); }
    }
    let non_nul = |v: f64| v != 0.0 && !v.is_nan();
    if t0 >= t1 && (non_nul(dx) || non_nul(dy)) { return None; } // touche la zone en un seul point
    let a = if t0 > 0.0 { [p[0] + t0 * dx, p[1] + t0 * dy] } else { p };
    let b = if t1 < 1.0 { [p[0] + t1 * dx, p[1] + t1 * dy] } else { q };
    Some((a, b, t0 > 0.0, t1 < 1.0))
}
/// Les traits rognés à la zone : rien n'en sort, même en taille réelle. Le booléen : quelque chose a été rogné.
pub fn couper(traits: &[Trait], z: Boite) -> (Vec<Trait>, bool) {
    let dans = |p: Pt| [borner(p[0], [z.x0, z.x1]), borner(p[1], [z.y0, z.y1])];
    let (mut sortie, mut coupe) = (Vec::new(), false);
    for t in traits {
        let mut morceaux: Vec<Trait> = Vec::new();
        let (mut ouvert, mut entier) = (false, true); // ouvert : le dernier morceau se poursuit
        for i in 1..t.points.len() {
            let Some((a, b, debut, fin)) = segment(t.points[i - 1], t.points[i], z, 1e-6) else { entier = false; ouvert = false; continue };
            if debut || fin { entier = false; }
            match morceaux.last_mut() {
                Some(m) if ouvert && !debut => m.points.push(dans(b)),
                _ => morceaux.push(t.avec_points(vec![dans(a), dans(b)])),
            }
            ouvert = !fin;
        }
        if !entier {
            coupe = true;
            for m in &mut morceaux { m.ferme = false; }
        }
        sortie.append(&mut morceaux);
    }
    (sortie, coupe)
}
/// Les quatre coins de l'objet (forme l × h) dans le cadre : bas gauche, bas droit, haut droit, haut gauche.
pub fn coins_objet(o: &Val, l: f64, h: f64) -> [Pt; 4] {
    let m = matrice_objet(o);
    let (l, h) = (l / 2.0, h / 2.0);
    [[-l, -h], [l, -h], [l, h], [-l, h]].map(|p| appliquer(&m, p))
}
/// L'objet tient-il dans la zone ?
pub fn dans_zone(o: &Val, l: f64, h: f64, z: Boite) -> bool {
    boite_points(&coins_objet(o, l, h)).is_some_and(|b| b.x0 >= z.x0 - 1e-9 && b.y0 >= z.y0 - 1e-9 && b.x1 <= z.x1 + 1e-9 && b.y1 <= z.y1 + 1e-9)
}
/// La forme d'un SVG lu : à sa taille réelle, couleurs gardées.
pub fn forme_svg(traits: Vec<Trait>) -> Forme {
    let b = boite(&traits);
    centrer(traits, true, b)
}
/// Un SVG presque tout en formes pleines (un dessin vectorisé) : son contour passerait des deux côtés de chaque trait ;
/// il est tracé comme une image. seuil : la part des points, en %.
pub fn vectorise(traits: &[Trait], seuil: f64) -> bool {
    let tout = compter_points(traits) as f64;
    let pleins: usize = traits.iter().filter(|t| t.plein == Some(true)).map(|t| t.points.len()).sum();
    let seuil = if seuil == 0.0 || seuil.is_nan() { VECTORISE } else { seuil };
    tout > 0.0 && pleins as f64 >= borner(seuil, crate::fichier::borne("vectorise")) / 100.0 * tout
}

/* ---------- Tri ---------- */
/// Plus proche voisin depuis `depart` : un trait est retourné si son autre bout est plus près, un contour fermé commence
/// à son sommet le plus proche. Les départs possibles sont rangés dans une grille : on ne cherche qu'autour du point
/// courant, d'anneau en anneau.
pub fn trier(traits: &[Trait], depart: Pt) -> Vec<Trait> {
    let liste: Vec<&Trait> = traits.iter().filter(|t| t.points.len() > 1).collect();
    let Some(b) = boite_points(liste.iter().flat_map(|t| t.points.iter())) else { return Vec::new() };
    let pas = js::max(0.5, ((b.x1 - b.x0 + 1.0) * (b.y1 - b.y0 + 1.0) / liste.len() as f64).sqrt());
    let nx = ((b.x1 - b.x0) / pas).floor() as i64 + 1;
    let ny = ((b.y1 - b.y0) / pas).floor() as i64 + 1;
    let colonne = |x: f64| (((x - b.x0) / pas).floor() as i64).clamp(0, nx - 1);
    let ligne = |y: f64| (((y - b.y0) / pas).floor() as i64).clamp(0, ny - 1);
    // case → départs : trait, sommet, retourné
    let mut grille: Vec<Vec<(usize, usize, bool)>> = vec![Vec::new(); (nx * ny) as usize];
    let mut ranger = |p: Pt, d| grille[(ligne(p[1]) * nx + colonne(p[0])) as usize].push(d);
    for (i, t) in liste.iter().enumerate() {
        let n = t.points.len();
        if t.ferme {
            for q in 0..n - 1 { ranger(t.points[q], (i, q, false)); }
        } else {
            ranger(t.points[0], (i, 0, false));
            ranger(t.points[n - 1], (i, 0, true));
        }
    }
    let mut pris = vec![false; liste.len()];
    let point = |d: (usize, usize, bool)| { let l = &liste[d.0].points; if d.2 { l[l.len() - 1] } else { l[d.1] } };
    let mut p = depart;
    let mut sortie = Vec::with_capacity(liste.len());
    for _ in 0..liste.len() {
        let mut meilleur = f64::INFINITY;
        let mut choix: Option<(usize, usize, bool)> = None;
        let (cx, cy) = (colonne(p[0]), ligne(p[1]));
        let mut r = 0;
        // les cases de l'anneau r + 1 sont à r pas au moins : au-delà du meilleur trouvé, inutile de chercher
        while r <= nx + ny && !(meilleur < (r - 1) as f64 * pas) {
            for y in (cy - r).max(0)..=(cy + r).min(ny - 1) {
                let bord = y == cy - r || y == cy + r;
                let mut x = cx - r;
                while x <= cx + r {
                    if (0..nx).contains(&x) {
                        for &d in &grille[(y * nx + x) as usize] {
                            if pris[d.0] { continue; }
                            let e = dist(p, point(d));
                            // à égalité, l'ordre de la liste : le résultat ne dépend pas de la grille
                            if e < meilleur || (e == meilleur && choix.is_some_and(|c| d < c)) { meilleur = e; choix = Some(d); }
                        }
                    }
                    x += if bord || r == 0 { 1 } else { 2 * r };
                }
            }
            r += 1;
        }
        let Some((i, q, inverse)) = choix else { break };
        let t = liste[i];
        pris[i] = true;
        let mut pts = t.points.clone();
        if t.ferme && q > 0 {
            pts.pop();
            pts.rotate_left(q);
            pts.push(pts[0]);
        } else if inverse {
            pts.reverse();
        }
        p = pts[pts.len() - 1];
        sortie.push(t.avec_points(pts));
    }
    sortie
}

/* ---------- Ce que la page appelle ---------- */
pub const FONCTIONS: &[&str] = &["mul", "appliquer", "analyserD", "aplatir", "boite", "matriceObjet", "plafondEchelle", "trier",
    "ecartSegment", "cadre", "zoneDe", "versFeuille", "placer", "couper", "coinsObjet", "boiteObjet", "dansZone", "formeSvg", "vectorise"];
pub fn constantes() -> Val {
    objet! {
        "FEUILLE" => objet! { "nom" => "A5", "l" => FEUILLE_L, "h" => FEUILLE_H }, "ZONE" => ZONE, "MARGE" => MARGE, "MARGE_HAUT" => MARGE_HAUT,
        "PHOTO_COTE" => PHOTO_COTE,
    }
}
pub fn appeler(f: &str, a: &[Val]) -> Res {
    let traits = |i| crate::types::traits(arg(a, i));
    let point = |i: usize| { let n = arg(a, i).nombres(); [n.first().copied().unwrap_or(f64::NAN), n.get(1).copied().unwrap_or(f64::NAN)] };
    Ok(match f {
        "mul" => mul(&matrice(arg(a, 0)), &matrice(arg(a, 1))).into(),
        "appliquer" => appliquer(&matrice(arg(a, 0)), point(1)).into(),
        "analyserD" => analyser_d(&if js::vrai(arg(a, 0)) { js::chaine(arg(a, 0)) } else { String::new() }).into_iter().map(Val::from).collect::<Vec<_>>().into(),
        "aplatir" => {
            let sous: Vec<_> = arg(a, 0).elements().iter().map(SousChemin::from).collect();
            aplatir(&sous, &matrice(arg(a, 1)), js::nombre(arg(a, 2)), arg(a, 3).num().unwrap_or(f64::INFINITY))?.into()
        }
        "boite" => boite(&traits(0)).into(),
        "matriceObjet" => matrice_objet(arg(a, 0)).into(),
        "plafondEchelle" => plafond_echelle(js::nombre(arg(a, 0))).into(),
        "trier" => trier(&traits(0), point(1)).into(),
        "ecartSegment" => ecart(point(0), point(1), point(2)).into(),
        "cadre" => {
            let (l, h, zone) = cadre(arg(a, 0).texte() == Some("paysage"), arg(a, 1));
            objet! { "l" => l, "h" => h, "zone" => zone }
        }
        "zoneDe" => zone_de(arg(a, 0)).into(),
        "versFeuille" => vers_feuille(arg(a, 0).texte() == Some("paysage"), point(1)).into(),
        "placer" => placer(traits(0), arg(a, 1).texte() == Some("reel"), Boite::from(arg(a, 2))).into(),
        "couper" => {
            let (t, coupe) = couper(&traits(0), Boite::from(arg(a, 1)));
            objet! { "traits" => t, "coupe" => coupe }
        }
        "coinsObjet" | "boiteObjet" | "dansZone" => {
            let (o, l, h) = (arg(a, 0), js::nombre(arg(a, 1).champ("l")), js::nombre(arg(a, 1).champ("h")));
            match f {
                "coinsObjet" => coins_objet(o, l, h).to_vec().into(),
                "boiteObjet" => boite_points(&coins_objet(o, l, h)).into(),
                _ => dans_zone(o, l, h, Boite::from(arg(a, 2))).into(),
            }
        }
        "formeSvg" => forme_svg(crate::types::traits(arg(a, 0).champ("traits"))).into(),
        "vectorise" => vectorise(&traits(0), if arg(a, 1).indefini() { VECTORISE } else { js::nombre(arg(a, 1)) }).into(),
        _ => unreachable!(),
    })
}
