//! Les outils de peinture (StyloOutils) : remplir une zone, pinceau, gomme, crayon.
//! « Cadre » : la feuille dans le sens du dessin, en mm, y vers le haut. « Objet » : le repère propre d'un objet, centré ;
//! matrice_objet le passe au cadre (miroir compris). Un polygone est fermé ; plusieurs se lisent en pair-impair.
// les comparaisons niées gardent ce que JavaScript fait d'un NaN
#![allow(clippy::neg_cmp_op_on_partial_ord, clippy::nonminimal_bool)]
use crate::erreur::{Erreur, Res};
use crate::geo::{self, appliquer, boite_points, dist, matrice_objet, POINTS_MAX, TRAITS_MAX, ZONE};
use crate::js::{self, borner, max, min};
use crate::types::{Boite, Trait};
use crate::valeur::{Garde, Pt, Val};
use crate::{arg, fichier, image, json, modes, objet};
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::{Rc, Weak};

const TOLERANCE_MAX: f64 = 5.0; // mm : au-delà, ce n'est plus un petit trou, il faut fermer le trait
const RECOUVREMENT: f64 = 0.1; // mm : l'encre d'un remplissage chevauche le trait qui l'entoure
const PLEIN: f64 = 0.85; // écart des passes du plein, en largeurs de pointe
/// Au-delà, la page refuserait aussi le tableau.
const PIXELS_MAX: f64 = (1u32 << 26) as f64;

thread_local! { static TABLE: Val = json::donnees(include_str!("donnees/outils.json")); }

/// `v !== '' && v != null && Number.isFinite(Number(v)) ? Number(v) : d`
fn nombre(v: &Val, d: f64) -> f64 {
    let n = js::nombre(v);
    if v.texte() != Some("") && !v.absent() && n.is_finite() { n } else { d }
}
fn arrondi(v: f64) -> f64 {
    js::arrondi(v * 1000.0) / 1000.0
}
fn point(v: &Val) -> Pt {
    let n = v.nombres();
    [n.first().copied().unwrap_or(f64::NAN), n.get(1).copied().unwrap_or(f64::NAN)]
}
/// SameValueZero (les clés d'une Map, `includes`).
fn meme(a: &Val, b: &Val) -> bool {
    match (a.nu(), b.nu()) {
        (Val::Num(x), Val::Num(y)) => x == y || (x.is_nan() && y.is_nan()),
        (Val::Texte(x), Val::Texte(y)) => x == y,
        (Val::Bool(x), Val::Bool(y)) => x == y,
        (Val::Nul, Val::Nul) | (Val::Indefini, Val::Indefini) => true,
        _ => false,
    }
}
fn points_val(l: Vec<Vec<Pt>>) -> Val {
    Val::Liste(l.into_iter().map(Val::from).collect())
}
/// Le dernier point redit le premier.
fn fermer(mut p: Vec<Pt>) -> Vec<Pt> {
    if let (Some(&a), Some(&b)) = (p.first(), p.last()) {
        if dist(a, b) >= 1e-9 || dist(a, b).is_nan() { p.push(a); }
    }
    p
}
/// Les anneaux (3 points au moins) d'une liste de polygones, fermés.
fn anneaux(v: &Val) -> Vec<Vec<Pt>> {
    v.elements().iter().filter(|p| p.est_liste() && p.longueur() >= 3).map(|p| fermer(p.paires())).collect()
}
fn vers_cadre(polygones: &Val, o: &Val) -> Vec<Vec<Pt>> {
    let m = matrice_objet(o);
    polygones.elements().iter().map(|p| p.paires().into_iter().map(|q| appliquer(&m, q)).collect()).collect()
}
/// Les polygones d'un objet gomme, au cadre, tels que la gomme les prend.
fn masques(o: &Val) -> Vec<Vec<Pt>> {
    vers_cadre(o.champ("polygones"), o).into_iter().filter(|p| p.len() >= 3).map(fermer).collect()
}

/* ---------- Trames ---------- */
#[derive(Clone, Copy)]
struct Trame { x0: f64, y0: f64, s: f64, w: usize, h: usize }

/// Une trame couvrant la boîte b (mm) plus « marge » pixels, de pas s (agrandi pour rester sous « plafond » pixels).
fn trame(b: Boite, s: f64, marge: f64, plafond: f64) -> Res<Trame> {
    let (l, h) = (b.x1 - b.x0, b.y1 - b.y0);
    let s = max(s, (max(1e-12, l * h) / plafond).sqrt());
    let (fw, fh) = ((l / s).ceil() + 2.0 * marge, (h / s).ceil() + 2.0 * marge);
    if fw < 0.0 || fh < 0.0 || fw * fh > PIXELS_MAX { return Err(Erreur::message("Array buffer allocation failed")); }
    let vide = !(fw * fh > 0.0);
    Ok(Trame { x0: b.x0 - marge * s, y0: b.y0 - marge * s, s, w: if vide { 0 } else { fw as usize }, h: if vide { 0 } else { fh as usize } })
}
/// Les pixels dont le centre est à moins de r du segment ab (en pixels), mis à 1 : un intervalle par rangée (la capsule
/// est convexe : l'union des deux disques et de la bande en donne les bouts).
fn capsule(m: &mut [u8], w: usize, h: usize, [ax, ay]: Pt, [bx, by]: Pt, r: f64) {
    let j0 = max(0.0, (min(ay, by) - r - 0.5).ceil());
    let j1 = min(h as f64 - 1.0, (max(ay, by) + r - 0.5).floor());
    if !(j0 <= j1) { return; }
    let (dx, dy) = (bx - ax, by - ay);
    let l = js::hypot(dx, dy);
    let (ux, uy) = if l != 0.0 && !l.is_nan() { (dx / l, dy / l) } else { (0.0, 0.0) };
    let r2 = r * r;
    for j in j0 as usize..=j1 as usize {
        let y = j as f64 + 0.5;
        let (mut x0, mut x1) = (f64::INFINITY, f64::NEG_INFINITY);
        let mut e = r2 - (y - ay) * (y - ay);
        if e >= 0.0 { e = e.sqrt(); x0 = ax - e; x1 = ax + e; }
        e = r2 - (y - by) * (y - by);
        if e >= 0.0 { e = e.sqrt(); x0 = min(x0, bx - e); x1 = max(x1, bx + e); }
        if l > 0.0 { // la bande : 0 ≤ (p − a)·u ≤ l et |(p − a)·n| ≤ r
            let (mut lo, mut hi) = (f64::NEG_INFINITY, f64::INFINITY);
            let (c1, c2) = ((y - ay) * uy, (y - ay) * ux);
            if ux.abs() > 1e-12 {
                let (t0, t1) = (ax - c1 / ux, ax + (l - c1) / ux);
                lo = max(lo, min(t0, t1));
                hi = min(hi, max(t0, t1));
            } else if c1 < 0.0 || c1 > l {
                lo = f64::INFINITY;
            }
            if uy.abs() > 1e-12 {
                let (t0, t1) = (ax + (c2 - r) / uy, ax + (c2 + r) / uy);
                lo = max(lo, min(t0, t1));
                hi = min(hi, max(t0, t1));
            } else if c2.abs() > r {
                lo = f64::INFINITY;
            }
            if lo <= hi { x0 = min(x0, lo); x1 = max(x1, hi); }
        }
        if !(x0 <= x1) { continue; }
        let i0 = max(0.0, (x0 - 0.5).ceil());
        let i1 = min(w as f64 - 1.0, (x1 - 0.5).floor());
        if i0 <= i1 { m[j * w + i0 as usize..=j * w + i1 as usize].fill(1); }
    }
}
/// Un trait (mm) dans une trame, à sa demi-largeur, trois quarts de pixel au moins (un trait fin reste continu).
fn encrer(m: &mut [u8], t: &Trame, p: &[Pt], rayon: f64) {
    let Some(&d) = p.first() else { return };
    let r = max(0.75, rayon / t.s);
    let pixel = |q: Pt| [(q[0] - t.x0) / t.s, (q[1] - t.y0) / t.s];
    let mut a = pixel(d);
    if p.len() == 1 { capsule(m, t.w, t.h, a, a, r); }
    for &q in &p[1..] {
        let b = pixel(q);
        capsule(m, t.w, t.h, a, b, r);
        a = b;
    }
}
/// None : plus de contours que les limites (une zone percée de milliers d'îles, un pointillisme).
fn contours_surs<T: Copy + Into<f64>>(gris: &[T], w: usize, h: usize, force: f64, tol: f64) -> Res<Option<Vec<Trait>>> {
    match image::contours(gris, w, h, 128.0, force, tol) {
        Ok(t) => Ok(Some(t)),
        Err(Erreur::Limite(_)) => Ok(None),
        Err(e) => Err(e),
    }
}
fn en_mm(t: &Trame, ex0: usize, ey0: usize, traits: Vec<Trait>) -> Vec<Vec<Pt>> {
    traits.into_iter()
        .map(|tr| tr.points.into_iter().map(|[u, v]| [arrondi(t.x0 + (ex0 as f64 + u) * t.s), arrondi(t.y0 + (ey0 as f64 + v) * t.s)]).collect())
        .collect()
}
/// Le contour (mm) des pixels où « dedans » vaut vrai, dans la fenêtre [ex0, ex1[ × [ey0, ey1[ de la trame.
fn contour_masque(t: &Trame, ex0: usize, ey0: usize, ex1: usize, ey1: usize, dedans: impl Fn(usize) -> bool) -> Res<Option<Vec<Vec<Pt>>>> {
    let (cw, ch) = (ex1.saturating_sub(ex0), ey1.saturating_sub(ey0));
    let mut g = vec![255u8; cw * ch];
    for y in 0..ch {
        for x in 0..cw {
            if dedans((ey0 + y) * t.w + ex0 + x) { g[y * cw + x] = 0; }
        }
    }
    Ok(contours_surs(&g, cw, ch, 0.7, 0.35)?.map(|l| en_mm(t, ex0, ey0, l)))
}

/* ---------- Les traits que montre un plateau ---------- */
struct Vu { points: Vec<Pt>, largeur: f64, ferme: Option<bool> }

fn largeurs_de(stylos: &Val) -> Vec<(Val, f64)> {
    stylos.elements().iter().map(|s| (s.champ("id").clone(), fichier::largeur_stylo(s))).collect()
}

fn traits_vus(entree: &Val, formes: &Val) -> Res<Val> {
    let (objets, attribution) = (entree.champ("objets"), entree.champ("attribution"));
    let largeurs = largeurs_de(entree.champ("stylos"));
    let formes: &[(Val, Val)] = if let Val::Carte(c) = formes.nu() { c } else { &[] };
    let mut traits: Vec<Vu> = Vec::new();
    for o in objets.elements().iter() {
        if !js::vrai(o) || js::vrai(o.champ("cache")) { continue; }
        let genre = o.champ("type").texte();
        if genre == Some("gomme") {
            // comme avant : une gomme sans aucun polygone efface tout ce qui est sous elle
            let Some(mut idx) = Aretes::new(&masques(o))? else { traits.clear(); continue };
            let mut reste = Vec::with_capacity(traits.len());
            for t in traits {
                match idx.coupe(&t.points, t.ferme == Some(true), || t.largeur) {
                    None => reste.push(t),
                    Some(l) => reste.extend(l.into_iter().map(|points| Vu { points, largeur: t.largeur, ferme: Some(false) })),
                }
            }
            traits = reste;
            continue;
        }
        let m = matrice_objet(o);
        let place = |p: Vec<Pt>| p.into_iter().map(|q| appliquer(&m, q)).collect::<Vec<_>>();
        if genre == Some("remplissage") {
            traits.extend(o.champ("polygones").elements().iter().map(|p| Vu { points: place(p.paires()), largeur: 0.0, ferme: None }));
            continue;
        }
        let id_objet = o.champ("id");
        let Some((_, f)) = formes.iter().rfind(|(k, _)| meme(k, id_objet)) else { continue };
        if !js::vrai(f) { continue; }
        let propre = o.champ("attribution");
        for t in f.champ("traits").elements().iter() {
            let couleur = t.champ("couleur");
            let id = if couleur.absent() {
                o.champ("stylo")
            } else {
                let c = js::chaine(couleur);
                let a = propre.champ(&c);
                let a = if a.absent() { attribution.champ(&c) } else { a };
                if a.absent() { o.champ("stylo") } else { a }
            };
            let connu = largeurs.iter().any(|(s, _)| meme(s, id));
            let id = if connu { id } else { largeurs.first().map_or(&crate::valeur::INDEFINI, |(s, _)| s) };
            let largeur = largeurs.iter().rfind(|(s, _)| meme(s, id)).map_or(0.4, |(_, l)| *l);
            traits.push(Vu { points: place(t.champ("points").paires()), largeur, ferme: None });
        }
    }
    Ok(Val::Liste(traits.into_iter().map(|t| {
        let mut v = objet! { "points" => t.points, "largeur" => t.largeur };
        if let Some(f) = t.ferme { v.poser("ferme", f); }
        v
    }).collect()))
}

/* ---------- Remplissage intelligent ---------- */
/// La carte d'un plateau : ses traits rendus à leur largeur dans la zone, puis la distance de chaque pixel de papier à
/// l'encre. `etat` et `file` servent à chaque survol.
struct Carte { cle: String, t: Trame, d: Vec<f32>, etat: Vec<u8>, file: Vec<i32> }
type Case = RefCell<Option<Carte>>;

// une seule carte gardée à la fois : la précédente (plusieurs dizaines de Mo) part dès qu'un autre plateau arrive
thread_local! { static DERNIERE: RefCell<Weak<Case>> = const { RefCell::new(Weak::new()) }; }

fn case_de(garde: Option<&Rc<Garde>>) -> Rc<Case> {
    let case = garde.map_or_else(|| Rc::new(Case::default()), |g| g.memo("carte", Case::default));
    DERNIERE.with(|d| {
        let mut d = d.borrow_mut();
        if !Weak::ptr_eq(&d, &Rc::downgrade(&case)) {
            if let Some(avant) = d.upgrade() { avant.borrow_mut().take(); }
            *d = Rc::downgrade(&case);
        }
    });
    case
}

fn carte<'a>(c: &'a mut Option<Carte>, traits: &Val, o: &Val) -> Res<&'a mut Carte> {
    let px = o.champ("pxParMm");
    let n = borner(if px.indefini() { 10.0 } else { nombre(px, 10.0) }, [1.0, 40.0]);
    let z = o.champ("zone");
    let z = if js::vrai(z) { Boite::from(z) } else { ZONE };
    let l = o.champ("largeur");
    let l = if l.indefini() { 0.4 } else { nombre(l, 0.4) };
    let cle = format!("{:?}", [n, z.x0, z.y0, z.x1, z.y1, l]);
    if c.as_ref().is_some_and(|c| c.cle != cle) { *c = None; }
    Ok(match c {
        Some(c) => c,
        None => {
            let t = trame(z, 1.0 / n, 0.0, 8e6)?;
            let mut encre = vec![0u8; t.w * t.h];
            for tr in traits.elements().iter() {
                let p = tr.champ("points").paires();
                encrer(&mut encre, &t, &p, nombre(tr.champ("largeur"), l) / 2.0);
            }
            for v in &mut encre { *v ^= 1; } // 1 : le papier
            let d = image::distances(&encre, t.w, t.h);
            c.insert(Carte { cle, t, d, etat: vec![0; t.w * t.h], file: vec![0; t.w * t.h] })
        }
    })
}
/// Monter la pente des distances depuis p jusqu'à passer seuil, ou au sommet.
fn monter(d: &[f32], w: usize, h: usize, mut p: usize, seuil: f64) -> usize {
    loop {
        let (x, y) = (p % w, p / w);
        let mut haut = p;
        for yy in y.saturating_sub(1)..(y + 2).min(h) {
            for xx in x.saturating_sub(1)..(x + 2).min(w) {
                let q = yy * w + xx;
                if d[q] > d[haut] { haut = q; }
            }
        }
        if haut == p || f64::from(d[haut]) > seuil { return haut; }
        p = haut;
    }
}

struct Zone { polygones: Vec<Vec<Pt>>, ouverte: bool, fuite: Option<(Pt, f64)>, ferme_a: Option<f64>, aire: f64, tolerance: f64, raison: Option<&'static str> }
impl Zone {
    fn rien(tolerance: f64, raison: &'static str) -> Self {
        Zone { polygones: Vec::new(), ouverte: false, fuite: None, ferme_a: None, aire: 0.0, tolerance, raison: Some(raison) }
    }
}
impl From<Zone> for Val {
    fn from(z: Zone) -> Val {
        objet! {
            "polygones" => points_val(z.polygones),
            "ouverte" => z.ouverte,
            "fuite" => z.fuite.map(|(p, largeur)| objet! { "point" => p, "largeur" => largeur }),
            "fermeA" => z.ferme_a,
            "aire" => z.aire,
            "tolerance" => z.tolerance,
            "raison" => z.raison,
        }
    }
}

fn region(traits: &Val, p: &Val, o: &Val) -> Res<Zone> {
    let case = case_de(traits.garde());
    let mut case = case.borrow_mut();
    let c = carte(&mut case, traits, o)?;
    let Trame { x0, y0, s, w, h } = c.t;
    let tolerance = o.champ("tolerance");
    let tol = borner(if tolerance.indefini() { 1.0 } else { nombre(tolerance, 1.0) }, [0.0, TOLERANCE_MAX]);
    if !p.est_liste() { return Ok(Zone::rien(tol, "hors")); }
    let [px, py] = point(p);
    let (i0, j0) = (((px - x0) / s).floor(), ((py - y0) / s).floor());
    if !(i0 >= 0.0 && j0 >= 0.0 && i0 < w as f64 && j0 < h as f64) { return Ok(Zone::rien(tol, "hors")); }
    let mut p = j0 as usize * w + i0 as usize;
    if c.d[p] == 0.0 { return Ok(Zone::rien(tol, "trait")); }
    // Le cœur : les pixels à plus de tol / 2 de l'encre : un trou plus étroit que tol est fermé. Un clic près d'un trait
    // monte d'abord vers le large ; une zone plus étroite que tol garde la moitié de sa largeur comme tolérance.
    let mut seuil = tol / 2.0 / s + 0.5;
    if f64::from(c.d[p]) <= seuil {
        p = monter(&c.d, w, h, p, seuil);
        if f64::from(c.d[p]) <= seuil { seuil = max(0.5, f64::from(c.d[p]) / 2.0); }
    }
    let Carte { d, etat, file, .. } = c;
    etat.fill(0);
    let (mut a, mut b, mut touche) = (0, 0, false);
    let (mut bx0, mut by0, mut bx1, mut by1) = (w, h, 0, 0);
    etat[p] = 1;
    file[b] = p as i32;
    b += 1;
    while a < b { // diffusion à quatre voisins
        let q = file[a] as usize;
        a += 1;
        let (x, y) = (q % w, q / w);
        bx0 = bx0.min(x);
        bx1 = bx1.max(x);
        by0 = by0.min(y);
        by1 = by1.max(y);
        let mut voir = |r: usize| {
            if etat[r] == 0 && f64::from(d[r]) > seuil { etat[r] = 1; file[b] = r as i32; b += 1; }
        };
        if x > 0 { voir(q - 1) } else { touche = true }
        if x < w - 1 { voir(q + 1) } else { touche = true }
        if y > 0 { voir(q - w) } else { touche = true }
        if y < h - 1 { voir(q + w) } else { touche = true }
    }
    // Retour jusqu'à l'encre : chaque pixel de la bande suit la pente la plus raide vers le large ; il est de la zone si
    // elle mène au cœur. Dans l'ordre des distances décroissantes : le voisin suivi est toujours déjà classé.
    let marge = seuil.ceil() as usize + 2;
    let (ex0, ey0) = (bx0.saturating_sub(marge), by0.saturating_sub(marge));
    let (ex1, ey1) = ((bx1 + marge + 1).min(w), (by1 + marge + 1).min(h));
    let k = (seuil * seuil + 1e-6).floor() as i64;
    let mut debut = vec![0i32; k as usize + 2];
    let dans_la_bande = |q: usize, etat: &[u8]| { let v = f64::from(d[q]); (v > 0.0 && v <= seuil && etat[q] == 0).then(|| js::arrondi(v * v) as i64) };
    for y in ey0..ey1 {
        for q in y * w + ex0..y * w + ex1 {
            if let Some(v) = dans_la_bande(q, etat) {
                if let Some(n) = usize::try_from(k - v + 1).ok().and_then(|i| debut.get_mut(i)) { *n += 1; }
            }
        }
    }
    for i in 1..debut.len() { debut[i] += debut[i - 1]; }
    let mut ordre = vec![0i32; debut[debut.len() - 1] as usize];
    for y in ey0..ey1 {
        for q in y * w + ex0..y * w + ex1 {
            if let Some(v) = dans_la_bande(q, etat) {
                if let Some(n) = usize::try_from(k - v).ok().and_then(|i| debut.get_mut(i)) {
                    if let Some(place) = ordre.get_mut(*n as usize) { *place = q as i32; }
                    *n += 1;
                }
            }
        }
    }
    for &q in &ordre {
        let q = q as usize;
        let (x, y) = (q % w, q / w);
        let dq = f64::from(d[q]);
        let (mut suivi, mut pente) = (None, 0.0);
        for yy in y.saturating_sub(1)..(y + 2).min(h) {
            for xx in x.saturating_sub(1)..(x + 2).min(w) {
                if xx == x && yy == y { continue; }
                let r = yy * w + xx;
                let e = (f64::from(d[r]) - dq) * if xx != x && yy != y { std::f64::consts::FRAC_1_SQRT_2 } else { 1.0 };
                if e > pente { pente = e; suivi = Some(r); }
            }
        }
        etat[q] = if suivi.is_some_and(|r| etat[r] == 1 || etat[r] == 2) { 2 } else { 3 };
    }
    let mut n = 0usize;
    for y in ey0..ey1 {
        n += etat[y * w + ex0..y * w + ex1].iter().filter(|&&e| e == 1 || e == 2).count();
    }
    let polygones = contour_masque(&c.t, ex0, ey0, ex1, ey1, |q| etat[q] == 1 || etat[q] == 2)?;
    let aire = n as f64 * s * s;
    if polygones.is_none() && !touche { return Ok(Zone { aire, ..Zone::rien(tol, "trop") }); }
    let mut r = Zone { polygones: polygones.unwrap_or_default(), ouverte: touche, fuite: None, ferme_a: None, aire, tolerance: tol, raison: touche.then_some("ouverte") };
    if touche {
        let f = fuite(c, p);
        let largeur = ((f.1 + s) * 10.0).ceil() / 10.0; // un pixel de marge : la largeur est lue au pixel près
        r.ferme_a = (largeur <= TOLERANCE_MAX).then_some(largeur);
        r.fuite = Some(f);
    }
    Ok(r)
}
/// La fuite : du point au bord par le chemin le plus large (inondation par le haut, files par quart de pixel, chaque
/// pixel retient d'où il vient) ; son goulot est l'ouverture. Rend (point, largeur).
fn fuite(c: &mut Carte, p: usize) -> (Pt, f64) {
    const NB: usize = 16384;
    let Trame { x0, y0, s, w, h } = c.t;
    let Carte { d, etat: venu, file: suite, .. } = c;
    let cle = |q: usize| (NB - 1).min((f64::from(d[q]) * 4.0).floor() as usize);
    let pas = [0, 1, -1, w as isize, -(w as isize)];
    let mut tete = vec![-1i32; NB];
    venu.fill(0);
    let (mut haut, mut bord) = (cle(p) as isize, p);
    venu[p] = 5;
    suite[p] = -1;
    tete[haut as usize] = p as i32;
    loop {
        while haut >= 0 && tete[haut as usize] < 0 { haut -= 1; }
        if haut < 0 { break; }
        let q = tete[haut as usize] as usize;
        let (x, y) = (q % w, q / w);
        tete[haut as usize] = suite[q];
        if x == 0 || y == 0 || x == w - 1 || y == h - 1 { bord = q; break; }
        // venu : 1 à 4, le pas vers le pixel d'où il a été atteint ; 5, le départ
        for (r, sens) in [(q - 1, 1), (q + 1, 2), (q - w, 3), (q + w, 4)] {
            if venu[r] == 0 && d[r] > 0.0 {
                venu[r] = sens;
                let k = cle(r);
                suite[r] = tete[k];
                tete[k] = r as i32;
                haut = haut.max(k as isize);
            }
        }
    }
    let (mut goulot, mut niveau, mut q) = (bord, d[bord], bord);
    while venu[q] != 5 && venu[q] != 0 {
        q = (q as isize + pas[venu[q] as usize]) as usize;
        if d[q] < niveau { niveau = d[q]; goulot = q; }
    }
    // le chemin passe à un pixel près du col : 2 × niveau donne la largeur du trou à 0,05 mm près
    let (x, y) = ((goulot % w) as f64, (goulot / w) as f64);
    ([arrondi(x0 + (x + 0.5) * s), arrondi(y0 + (y + 0.5) * s)], arrondi(2.0 * f64::from(niveau) * s))
}

/* ---------- Une zone de couleur dans une image ---------- */
struct Lab { l: Vec<f32>, a: Vec<f32>, b: Vec<f32> }

fn lineaire(v: u8) -> f64 {
    thread_local! {
        static LIN: [f32; 256] = std::array::from_fn(|v| {
            let c = v as f64 / 255.0;
            (if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }) as f32
        });
    }
    f64::from(LIN.with(|l| l[v as usize]))
}
fn f_lab(t: f64) -> f64 {
    if t > 0.008856 { t.cbrt() } else { 7.787 * t + 16.0 / 116.0 }
}
/// CIELAB, blanc D65.
fn lab(img: &Val, n: usize) -> Lab {
    let rgba = img.champ("rgba");
    let couleur = js::vrai(rgba);
    let source = if couleur { rgba } else { img.champ("gris") };
    let liste = if source.octets().is_some() { Vec::new() } else { source.nombres() };
    // LIN[tableau[i]] ; hors du tableau, ou pas un octet : NaN
    let lin = |i: usize| match source.octets() {
        Some(o) => o.get(i).map_or(f64::NAN, |&v| lineaire(v)),
        None => liste.get(i).filter(|v| v.fract() == 0.0 && (0.0..256.0).contains(*v)).map_or(f64::NAN, |&v| lineaire(v as u8)),
    };
    let mut r = Lab { l: vec![0.0; n], a: vec![0.0; n], b: vec![0.0; n] };
    for i in 0..n {
        if !couleur { r.l[i] = (116.0 * f_lab(lin(i)) - 16.0) as f32; continue; }
        let (rouge, vert, bleu) = (lin(4 * i), lin(4 * i + 1), lin(4 * i + 2));
        let fx = f_lab((0.4124 * rouge + 0.3576 * vert + 0.1805 * bleu) / 0.95047);
        let fy = f_lab(0.2126 * rouge + 0.7152 * vert + 0.0722 * bleu);
        let fz = f_lab((0.0193 * rouge + 0.1192 * vert + 0.9505 * bleu) / 1.08883);
        r.l[i] = (116.0 * fy - 16.0) as f32;
        r.a[i] = (500.0 * (fx - fy)) as f32;
        r.b[i] = (200.0 * (fy - fz)) as f32;
    }
    r
}
fn region_image(img: &Val, p: &Val, o: &Val) -> Res {
    let rien = |raison: &'static str, aire: f64| Ok(objet! { "polygones" => Val::Liste(Vec::new()), "aire" => aire, "raison" => raison });
    let (w, h) = (js::nombre(img.champ("w")), js::nombre(img.champ("h")));
    if !(w > 0.0 && h > 0.0) || !p.est_liste() { return rien("hors", 0.0); }
    let [px, py] = point(p);
    let k = geo::PHOTO_COTE / max(w, h);
    let (i0, j0) = ((px / k + w / 2.0).floor(), (h / 2.0 - py / k).floor());
    if !(i0 >= 0.0 && j0 >= 0.0 && i0 < w && j0 < h) { return rien("hors", 0.0); }
    if w.fract() != 0.0 || h.fract() != 0.0 || w * h > PIXELS_MAX / 2.0 { return Err(Erreur::message("Invalid typed array length")); }
    if !js::vrai(img.champ("rgba")) && img.champ("gris").absent() { return Err(Erreur::message("Cannot read properties of undefined")); }
    let (w, h) = (w as usize, h as usize);
    let n = w * h;
    let c = match img.garde() {
        Some(g) => g.memo("lab", || lab(img, n)),
        None => Rc::new(lab(img, n)),
    };
    let p = j0 as usize * w + i0 as usize;
    let tolerance = o.champ("tolerance");
    let t = borner(if tolerance.indefini() { 20.0 } else { nombre(tolerance, 20.0) }, [0.0, 100.0]);
    let t2 = t * t;
    let (lp, ap, bp) = (f64::from(c.l[p]), f64::from(c.a[p]), f64::from(c.b[p]));
    let proche = |q: usize| {
        let (dl, da, db) = (f64::from(c.l[q]) - lp, f64::from(c.a[q]) - ap, f64::from(c.b[q]) - bp);
        dl * dl + da * da + db * db <= t2
    };
    let mut g = vec![255u8; n]; // 0 : dedans
    let mut file = vec![p as u32];
    g[p] = 0;
    let mut a = 0;
    while a < file.len() {
        let q = file[a] as usize;
        a += 1;
        let x = q % w;
        let voisins = [(x > 0).then(|| q - 1), (x + 1 < w).then(|| q + 1), q.checked_sub(w), (q + w < n).then(|| q + w)];
        for r in voisins.into_iter().flatten() {
            if g[r] != 0 && proche(r) { g[r] = 0; file.push(r as u32); }
        }
    }
    let aire = file.len() as f64 * k * k;
    let Some(traits) = contours_surs(&g, w, h, 0.7, 0.35)? else { return rien("trop", aire) };
    let (w, h) = (w as f64, h as f64);
    let polygones = traits.into_iter()
        .map(|t| t.points.into_iter().map(|[u, v]| [arrondi(u * k - w * k / 2.0), arrondi(h * k / 2.0 - v * k)]).collect())
        .collect();
    Ok(objet! { "polygones" => points_val(polygones), "aire" => aire, "raison" => Val::Nul })
}

/* ---------- Pinceau ---------- */
fn peindre(chemins: &Val, o: &Val) -> Res<Vec<Vec<Pt>>> {
    let liste: Vec<(Vec<Pt>, f64)> = chemins.elements().iter()
        .filter(|c| js::vrai(c) && c.champ("points").est_liste() && c.champ("points").longueur() > 0 && nombre(c.champ("rayon"), 0.0) > 0.0)
        .map(|c| (c.champ("points").paires(), js::nombre(c.champ("rayon"))))
        .collect();
    let mut b: Option<Boite> = None;
    for (points, r) in &liste {
        for &[x, y] in points {
            let n = Boite { x0: x - r, y0: y - r, x1: x + r, y1: y + r };
            b = Some(b.map_or(n, |b| Boite { x0: min(b.x0, n.x0), y0: min(b.y0, n.y0), x1: max(b.x1, n.x1), y1: max(b.y1, n.y1) }));
        }
    }
    let Some(b) = b else { return Ok(Vec::new()) };
    let px = o.champ("pxParMm");
    let t = trame(b, 1.0 / borner(if px.indefini() { 10.0 } else { nombre(px, 10.0) }, [1.0, 40.0]), 2.0, 4e6)?;
    let mut m = vec![0u8; t.w * t.h];
    for (points, r) in &liste { encrer(&mut m, &t, points, *r); }
    Ok(contour_masque(&t, 0, 0, t.w, t.h, |q| m[q] == 1)?.unwrap_or_default())
}

/* ---------- Remplir des polygones au stylo ---------- */
/// Les polygones rentrés (pair-impair), et de quoi savoir si un point est assez loin du bord.
struct Retrait { polys: Vec<Vec<Pt>>, d: Vec<f32>, seuil: f64, t: Trame }
impl Retrait {
    /// p est à d du bord au moins, à 1,5 pixel près (de quoi accepter un point posé sur le contour rentré).
    fn loin(&self, [x, y]: Pt) -> bool {
        let Trame { x0, y0, s, w, h } = self.t;
        let (i, j) = (((x - x0) / s).floor(), ((y - y0) / s).floor());
        i >= 0.0 && j >= 0.0 && i < w as f64 && j < h as f64 && f64::from(self.d[j as usize * w + i as usize]) >= self.seuil - 1.5
    }
}
/// Posés sur une trame fine, distance de chaque pixel au bord, contour à `retrait`.
fn rentrer(polys: &[Vec<Pt>], retrait: f64, pas: f64) -> Res<Retrait> {
    let b = boite_points(polys.iter().flatten()).unwrap_or(Boite { x0: 0.0, y0: 0.0, x1: 0.0, y1: 0.0 });
    let t = trame(b, pas, 3.0, 2e6)?;
    let Trame { x0, y0, s, w, h } = t;
    let mut m = vec![0u8; w * h];
    let mut rangs: Vec<Vec<f64>> = vec![Vec::new(); h];
    for p in polys {
        for c in p.windows(2) { // remplissage pair-impair, rangée par rangée
            let (ay, by) = ((c[0][1] - y0) / s - 0.5, (c[1][1] - y0) / s - 0.5);
            let (ax, bx) = ((c[0][0] - x0) / s - 0.5, (c[1][0] - x0) / s - 0.5);
            if ay == by { continue; }
            let mut j = min(ay, by).ceil();
            while j < max(ay, by) {
                if j >= 0.0 && j < h as f64 { rangs[j as usize].push(ax + (bx - ax) * (j - ay) / (by - ay)); }
                j += 1.0;
            }
        }
    }
    for (j, xs) in rangs.iter_mut().enumerate() {
        xs.sort_by(|u, v| u.total_cmp(v));
        for c in xs.chunks_exact(2) {
            let (i0, i1) = (max(0.0, c[0].ceil()), min(w as f64 - 1.0, c[1].floor()));
            if i0 <= i1 { m[j * w + i0 as usize..=j * w + i1 as usize].fill(1); }
        }
    }
    let d = image::distances(&m, w, h);
    let seuil = retrait / s + 0.5;
    // le contour passe où D vaut seuil, au dixième de pixel
    let g: Vec<f32> = d.iter().map(|&v| (127.5 + (seuil - f64::from(v)) * 8.0) as f32).collect();
    let polys = en_mm(&t, 0, 0, contours_surs(&g, w, h, 0.35, 0.25)?.unwrap_or_default());
    Ok(Retrait { polys, d, seuil, t })
}
/// StyloModes.remplir dans un repère où l'écart vaut 1 (ses bornes ne gênent ni un plein fin ni une grande échelle).
fn par_modes(polys: &[Vec<Pt>], s: f64, remplissage: &str, angle: f64) -> Res<Vec<Trait>> {
    let contours: Vec<Trait> = polys.iter().map(|p| Trait::new(p.iter().map(|&[x, y]| [x / s, y / s]).collect(), true)).collect();
    let l = modes::remplir(&contours, remplissage, 1.0, angle)?;
    Ok(l.into_iter().map(|t| Trait::new(t.points.into_iter().map(|[x, y]| [x * s, y * s]).collect(), t.ferme)).collect())
}
/// Les réglages lus dans `o` (un objet remplissage, ou des options) ; `largeur` : la pointe du stylo.
fn remplir(polys: &[Vec<Pt>], o: &Val, largeur: &Val) -> Res<Vec<Trait>> {
    if polys.is_empty() { return Ok(Vec::new()); }
    let n = |v: &Val, d: f64| if v.indefini() { d } else { nombre(v, d) };
    let e = n(o.champ("echelle"), 1.0);
    let e = if e > 0.0 { e } else { 1.0 };
    let w = borner(n(largeur, 0.4), [0.05, 5.0]);
    let mode = o.champ("remplissage").texte().filter(|m| matches!(*m, "hachures" | "croisees" | "concentrique")).unwrap_or("plein");
    let d = max(0.0, w / 2.0 - RECOUVREMENT) / e;
    let s = if mode == "plein" { PLEIN * w } else { borner(n(o.champ("ecart"), 1.0), [0.3, 10.0]) } / e;
    let angle = n(o.champ("angleHachures"), 45.0);
    let r = rentrer(polys, d, 0.05 / e)?;
    let dedans = &r.polys;
    if dedans.is_empty() { return Ok(Vec::new()); } // plus étroit que la pointe : rien ne tient dedans
    let mut traits: Vec<Trait> = if mode == "plein" || mode == "concentrique" || js::vrai(o.champ("tour")) {
        dedans.iter().map(|p| Trait::new(p.clone(), true)).collect()
    } else {
        Vec::new()
    };
    match mode {
        "concentrique" => traits.extend(par_modes(dedans, s, "concentrique", 0.0)?),
        "plein" => traits.extend(relier(par_modes(dedans, s, "hachures", angle)?, s, angle, &r)),
        _ => traits.extend(par_modes(dedans, s, mode, angle)?),
    }
    geo::verifier_limites(&traits)?;
    Ok(traits)
}
/// Le plein : chaque passe prolonge celle de la rangée d'avant quand le lien reste dans la zone rentrée : un zigzag, sans
/// lever le stylo à chaque passe.
fn relier(passes: Vec<Trait>, s: f64, angle: f64, r: &Retrait) -> Vec<Trait> {
    let a = angle * std::f64::consts::PI / 180.0;
    let n = [a.sin(), a.cos()];
    let pas = r.t.s;
    let rang = |p: Pt| js::arrondi((p[0] * n[0] + p[1] * n[1]) / s - 0.5);
    let lien_dedans = |p: Pt, q: Pt| {
        let k = (dist(p, q) / pas).ceil();
        let mut i = 1.0;
        while i < k {
            if !r.loin([p[0] + (q[0] - p[0]) * i / k, p[1] + (q[1] - p[1]) * i / k]) { return false; }
            i += 1.0;
        }
        true
    };
    let mut chaines: Vec<Vec<Pt>> = Vec::new();
    // les chaînes finies sur la rangée d'avant, celles de la rangée en cours
    let (mut prec, mut cour, mut avant): (Vec<Option<usize>>, Vec<Option<usize>>, Option<f64>) = (Vec::new(), Vec::new(), None);
    for t in passes {
        let Some(&debut) = t.points.first() else { continue };
        let k = rang(debut);
        if Some(k) != avant {
            let ancienne = std::mem::take(&mut cour);
            prec = if avant.is_some_and(|v| k == v + 1.0) { ancienne } else { Vec::new() };
            avant = Some(k);
        }
        let ch = prec.iter_mut().find_map(|c| {
            let fin = *chaines[(*c)?].last()?;
            if dist(fin, debut) <= 12.0 * s && lien_dedans(fin, debut) { c.take() } else { None }
        });
        let ch = match ch {
            Some(i) => { chaines[i].extend(t.points); i }
            None => { chaines.push(t.points); chaines.len() - 1 }
        };
        cour.push(Some(ch));
    }
    chaines.into_iter().map(|p| Trait::new(p, false)).collect()
}

/* ---------- Gomme ---------- */
/// Les arêtes des polygones de la gomme, rangées dans une grille : coupes d'un segment, point dedans (pair-impair).
struct Aretes {
    a: Vec<[f64; 4]>,
    b: Boite,
    c: f64,
    nx: f64,
    ny: f64,
    cases: HashMap<u64, Vec<usize>>,
    bandes: HashMap<u64, Vec<usize>>,
    vu: Vec<u32>,
    tour: u32,
}
impl Aretes {
    /// None : aucun polygone.
    fn new(polys: &[Vec<Pt>]) -> Res<Option<Self>> {
        let Some(b) = boite_points(polys.iter().flatten()) else { return Ok(None) };
        let mut a = Vec::new();
        for p in polys {
            for s in p.windows(2) {
                if dist(s[0], s[1]) > 0.0 { a.push([s[0][0], s[0][1], s[1][0], s[1][1]]); }
            }
        }
        let c = max(0.2, (max(1e-9, (b.x1 - b.x0) * (b.y1 - b.y0)) / max(1.0, a.len() as f64)).sqrt() * 2.0);
        let (nx, ny) = (max(1.0, ((b.x1 - b.x0) / c).ceil() + 1.0), max(1.0, ((b.y1 - b.y0) / c).ceil() + 1.0));
        if nx > 4e6 || ny > 4e6 { return Err(Erreur::message("Invalid array length")); }
        let vu = vec![0; a.len()];
        let mut idx = Aretes { a, b, c, nx, ny, cases: HashMap::new(), bandes: HashMap::new(), vu, tour: 0 };
        for k in 0..idx.a.len() {
            let [x0, y0, x1, y1] = idx.a[k];
            for y in idx.cy(min(y0, y1))..=idx.cy(max(y0, y1)) {
                idx.bandes.entry(y).or_default().push(k);
                for x in idx.cx(min(x0, x1))..=idx.cx(max(x0, x1)) {
                    idx.cases.entry(y * idx.nx as u64 + x).or_default().push(k);
                }
            }
        }
        Ok(Some(idx))
    }
    fn cx(&self, x: f64) -> u64 {
        borner(((x - self.b.x0) / self.c).floor(), [0.0, self.nx - 1.0]) as u64
    }
    fn cy(&self, y: f64) -> u64 {
        borner(((y - self.b.y0) / self.c).floor(), [0.0, self.ny - 1.0]) as u64
    }
    /// Les paramètres t (0 < t < 1) où le segment pq croise une arête.
    fn coupes(&mut self, p: Pt, q: Pt, ts: &mut Vec<f64>) {
        let b = self.b;
        if max(p[0], q[0]) < b.x0 || min(p[0], q[0]) > b.x1 || max(p[1], q[1]) < b.y0 || min(p[1], q[1]) > b.y1 { return; }
        self.tour += 1;
        let (rx, ry) = (q[0] - p[0], q[1] - p[1]);
        let debut = ts.len();
        for y in self.cy(min(p[1], q[1]))..=self.cy(max(p[1], q[1])) {
            for x in self.cx(min(p[0], q[0]))..=self.cx(max(p[0], q[0])) {
                for &k in self.cases.get(&(y * self.nx as u64 + x)).map_or(&[][..], Vec::as_slice) {
                    if self.vu[k] == self.tour { continue; }
                    self.vu[k] = self.tour;
                    let [ax, ay, bx, by] = self.a[k];
                    let (sx, sy) = (bx - ax, by - ay);
                    let den = rx * sy - ry * sx;
                    if den.abs() < 1e-15 { continue; }
                    let t = ((ax - p[0]) * sy - (ay - p[1]) * sx) / den;
                    let u = ((ax - p[0]) * ry - (ay - p[1]) * rx) / den;
                    if t > 1e-9 && t < 1.0 - 1e-9 && (0.0..1.0).contains(&u) { ts.push(t); }
                }
            }
        }
        ts[debut..].sort_by(|u, v| u.total_cmp(v));
    }
    fn dedans(&self, [x, y]: Pt) -> bool {
        if x < self.b.x0 || x > self.b.x1 || y < self.b.y0 || y > self.b.y1 { return false; }
        let mut n = 0u32;
        for &k in self.bandes.get(&self.cy(y)).map_or(&[][..], Vec::as_slice) {
            let [ax, ay, bx, by] = self.a[k];
            if (ay > y) != (by > y) && ax + (y - ay) * (bx - ax) / (by - ay) > x { n += 1; }
        }
        n % 2 == 1
    }
    /// Ce que la gomme laisse d'un trait : None, il n'est pas touché ; sinon ses morceaux (aucun : effacé), chacun reculé
    /// d'une demi-pointe au bout coupé pour que l'encre s'arrête au bord de la gomme.
    fn coupe(&mut self, p: &[Pt], ferme: bool, largeur: impl FnOnce() -> f64) -> Option<Vec<Vec<Pt>>> {
        let Some(bt) = boite_points(p) else { return Some(Vec::new()) };
        let b = self.b;
        if bt.x1 < b.x0 || bt.x0 > b.x1 || bt.y1 < b.y0 || bt.y0 > b.y1 { return None; }
        if p.len() == 1 || p.iter().all(|&q| dist(q, p[0]) < 1e-9) {
            return if self.dedans(p[0]) { Some(Vec::new()) } else { None };
        }
        // les morceaux hors de la gomme : (points, commence au début du trait, finit à sa fin)
        let mut morceaux: Vec<(Vec<Pt>, bool, bool)> = Vec::new();
        let mut ouvert = false;
        let mut ts = Vec::new();
        for i in 1..p.len() {
            let (a, c) = (p[i - 1], p[i]);
            ts.clear();
            ts.push(0.0);
            self.coupes(a, c, &mut ts);
            ts.push(1.0);
            let pt = |u: f64| [a[0] + (c[0] - a[0]) * u, a[1] + (c[1] - a[1]) * u];
            for k in 1..ts.len() {
                if ts[k] - ts[k - 1] < 1e-12 { continue; }
                if self.dedans(pt((ts[k - 1] + ts[k]) / 2.0)) { ouvert = false; continue; }
                if !ouvert {
                    morceaux.push((vec![pt(ts[k - 1])], i == 1 && k == 1, false));
                    ouvert = true;
                }
                if let Some(m) = morceaux.last_mut() {
                    m.0.push(if ts[k] == 1.0 { c } else { pt(ts[k]) });
                    m.2 = i == p.len() - 1 && ts[k] == 1.0;
                }
            }
        }
        if morceaux.len() == 1 && morceaux[0].1 && morceaux[0].2 { return None; } // pas touché
        let ferme = ferme || dist(p[0], p[p.len() - 1]) < 1e-9;
        if ferme && morceaux.len() > 1 && morceaux[0].1 && morceaux[morceaux.len() - 1].2 { // le tour passe par le début
            if let Some(mut der) = morceaux.pop() {
                der.0.extend_from_slice(&morceaux[0].0[1..]);
                morceaux[0] = (der.0, false, false);
            }
        }
        let l = largeur();
        let recul = if l.is_finite() { l } else { 0.0 } / 2.0;
        Some(morceaux.into_iter()
            .filter_map(|(pts, debut, fin)| reculer(pts, recul, !debut, !fin))
            .filter(|p| p.len() > 1)
            .collect())
    }
}
/// Ôte « recul » au début de q ; None s'il n'en reste rien.
fn rogner(q: &[Pt], recul: f64) -> Option<Vec<Pt>> {
    let mut reste = recul;
    for i in 1..q.len() {
        let l = dist(q[i - 1], q[i]);
        if l > reste {
            let t = reste / l;
            let mut r = vec![[q[i - 1][0] + (q[i][0] - q[i - 1][0]) * t, q[i - 1][1] + (q[i][1] - q[i - 1][1]) * t]];
            r.extend_from_slice(&q[i..]);
            return Some(r);
        }
        reste -= l;
    }
    None
}
fn reculer(mut p: Vec<Pt>, recul: f64, debut: bool, fin: bool) -> Option<Vec<Pt>> {
    if recul > 0.0 && debut { p = rogner(&p, recul)?; }
    if recul > 0.0 && fin {
        p.reverse();
        p = rogner(&p, recul)?;
        p.reverse();
    }
    Some(p)
}
/// Une gomme efface les traits déjà posés sous elle ; rend le nombre de points restants (gommerSous).
pub fn gommer_sous(traits: &mut Vec<Trait>, gomme: &Val, stylos: &Val) -> usize {
    let largeurs = largeurs_de(stylos);
    match Aretes::new(&masques(gomme)) {
        // des polygones hors de toute mesure : la page les refuse aussi, rien n'est effacé
        Err(_) => {}
        // comme avant : une gomme sans aucun polygone efface tout ce qui est sous elle
        Ok(None) => traits.clear(),
        Ok(Some(mut idx)) => {
            let mut reste = Vec::with_capacity(traits.len());
            for t in traits.drain(..) {
                let id = t.stylo.map_or(Val::Indefini, Val::Num);
                let largeur = || largeurs.iter().rfind(|(s, _)| meme(s, &id)).map_or(0.0, |(_, l)| *l);
                match idx.coupe(&t.points, t.ferme, largeur) {
                    None => reste.push(t),
                    Some(l) => reste.extend(l.into_iter().map(|p| Trait { ferme: false, ..t.avec_points(p) })),
                }
            }
            *traits = reste;
        }
    }
    geo::compter_points(traits)
}
/// Pour la page : null, rien à effacer (aucun polygone) ; sinon, dans l'ordre, le rang d'un trait intact ou [rang, points]
/// d'un morceau. ui/moteur.js refait les traits avec leurs autres champs.
fn gommer_rangs(traits: &Val, polys: &[Vec<Pt>], largeur: impl Fn(usize, &Val) -> f64) -> Res {
    let Some(mut idx) = Aretes::new(polys)? else { return Ok(Val::Nul) };
    let mut sortie = Vec::new();
    for (i, t) in traits.elements().iter().enumerate() {
        let p = t.champ("points").paires();
        if p.is_empty() { continue; }
        match idx.coupe(&p, js::vrai(t.champ("ferme")), || largeur(i, t)) {
            None => sortie.push(Val::from(i)),
            Some(l) => sortie.extend(l.into_iter().map(|p| Val::Liste(vec![Val::from(i), Val::from(p)]))),
        }
    }
    Ok(Val::Liste(sortie))
}

/* ---------- Crayon : lisser une main qui tremble ---------- */
/// Des points tous les h mm le long de p (le dernier gardé).
fn reechantillonner(p: &[Pt], h: f64) -> Vec<Pt> {
    let mut r = vec![p[0]];
    let mut reste = h;
    for c in p.windows(2) {
        let l = dist(c[0], c[1]);
        while reste <= l {
            let t = reste / l;
            r.push([c[0][0] + (c[1][0] - c[0][0]) * t, c[0][1] + (c[1][1] - c[0][1]) * t]);
            reste += h;
        }
        reste -= l;
    }
    let fin = p[p.len() - 1];
    if r.len() > 1 && dist(r[r.len() - 1], fin) < h * 0.25 { r.pop(); } // le vrai bout, pas un échantillon tout près
    r.push(fin);
    r
}
/// Moyenne gaussienne (écart-type ss points) ; bouts tenus, prolongés en miroir autour d'eux (une droite reste droite).
fn gauss(q: &[Pt], ss: f64, boucle: bool) -> Vec<Pt> {
    let n = q.len() as i64;
    let k = n - 1;
    let demi = (3.0 * ss).ceil() as i64;
    let poids: Vec<f64> = (0..=2 * demi).map(|j| { let e = (j - demi) as f64; (-(e * e) / (2.0 * ss * ss)).exp() }).collect();
    let somme = poids.iter().fold(0.0, |a, v| a + v);
    let en = |j: i64| -> Pt {
        let q_ = |i: i64| q[i.clamp(0, k) as usize];
        if boucle { return q_(j.rem_euclid(n)); }
        if j < 0 { let r = q_(k.min(-j)); return [2.0 * q[0][0] - r[0], 2.0 * q[0][1] - r[1]]; }
        if j > k { let r = q_(0.max(2 * k - j)); let f = q_(k); return [2.0 * f[0] - r[0], 2.0 * f[1] - r[1]]; }
        q_(j)
    };
    (0..n)
        .map(|i| {
            if !boucle && (i == 0 || i == k) { return q[i as usize]; }
            let (mut x, mut y) = (0.0, 0.0);
            for j in -demi..=demi {
                let r = en(i + j);
                x += poids[(j + demi) as usize] * r[0];
                y += poids[(j + demi) as usize] * r[1];
            }
            [x / somme, y / somme]
        })
        .collect()
}
fn lisser_main(points: &Val, o: &Val) -> Res {
    let mut pts: Vec<Pt> = Vec::new();
    for p in points.elements().iter() {
        if !p.est_liste() { continue; }
        let q = point(p);
        if !(q[0].is_finite() && q[1].is_finite()) { continue; }
        if pts.last().is_none_or(|&d| dist(q, d) > 1e-3) { pts.push(q); }
    }
    if pts.is_empty() { return Ok(Val::Nul); }
    if pts.len() == 1 { return Ok(objet! { "points" => vec![pts[0], pts[0]], "ferme" => false, "pose" => true }); }
    let n = |k: &str, d: f64| { let v = o.champ(k); if v.indefini() { d } else { nombre(v, d) } };
    let px = borner(n("ecran", 0.3), [0.005, 5.0]);
    let sigma = borner(n("force", 50.0), [0.0, 100.0]) / 50.0 * 3.0 * px;
    let bout = dist(pts[0], pts[pts.len() - 1]);
    let longueur = pts.windows(2).fold(0.0, |l, c| l + dist(c[0], c[1]));
    let ferme = o.champ("fermer").booleen() != Some(false) && pts.len() > 3 && bout <= 8.0 * px && longueur >= 48.0 * px;
    if ferme { pts.push(pts[0]); }
    let mut net = pts.clone();
    if sigma > 0.005 {
        let h = max(0.02, sigma / 4.0);
        if !(longueur / h <= 4e6) { return Err(Erreur::message("Invalid array length")); }
        let mut q = reechantillonner(&pts, h);
        if ferme && q.len() > 2 && dist(q[0], q[q.len() - 1]) < h * 0.75 { q.pop(); }
        let nq = q.len() as i64;
        let m = max(2.0, js::arrondi(2.5 * sigma / h)) as i64;
        // le reste de JavaScript (négatif permis) : hors du tableau, la page échouait aussi
        let en = |i: i64| usize::try_from(i).ok().and_then(|i| q.get(i)).copied().ok_or_else(|| Erreur::message("Cannot read properties of undefined (reading '0')"));
        let mut theta = vec![0.0f64; q.len()];
        for i in 0..nq {
            if !ferme && (i < m || i + m >= nq) { continue; }
            let (a, b, c) = (en((i - m + nq) % nq)?, en(i)?, en((i + m) % nq)?);
            let u = [b[0] - a[0], b[1] - a[1]];
            let v = [c[0] - b[0], c[1] - b[1]];
            theta[i as usize] = (u[0] * v[1] - u[1] * v[0]).atan2(u[0] * v[0] + u[1] * v[1]).abs();
        }
        let tour = |i: i64, j: i64| if ferme { (i + j + nq) % nq } else { i + j };
        // la pointe d'un angle trouvé : dans sa fenêtre [a, c], le point le plus loin de a et de c ensemble
        let pointe = |i: i64| -> Res<i64> {
            let (a, c) = (en((i - m + nq) % nq)?, en((i + m) % nq)?);
            let (mut meilleur, mut loin) = (i, -1.0);
            for j in -m..=m {
                let k = tour(i, j);
                if k <= 0 || k >= nq - 1 { continue; }
                let d = dist(q[k as usize], a) + dist(q[k as usize], c);
                if d > loin { loin = d; meilleur = k; }
            }
            Ok(meilleur)
        };
        let angle_vif = 60.0 * std::f64::consts::PI / 180.0; // un tournant plus marqué : un angle voulu
        let mut coins: Vec<i64> = Vec::new();
        for i in 0..nq {
            let t = theta[i as usize];
            if !(t >= angle_vif) { continue; }
            let haut = (-m..=m).all(|j| {
                let k = tour(i, j);
                !(j != 0 && k >= 0 && k < nq && (theta[k as usize] > t || (theta[k as usize] == t && j < 0)))
            });
            if haut { coins.push(pointe(i)?); }
        }
        coins.sort_unstable();
        coins.dedup();
        let ss = sigma / h;
        if ferme && coins.is_empty() {
            net = gauss(&q, ss, true);
            net.push(net[0]);
        } else { // de coin en coin (et des bouts), chaque morceau lissé à part, ses deux bouts tenus
            let bornes: Vec<i64> = if ferme {
                coins
            } else {
                std::iter::once(0).chain(coins.into_iter().filter(|&i| i > 0 && i < nq - 1)).chain([nq - 1]).collect()
            };
            net = Vec::new();
            let pieces = bornes.len() - usize::from(!ferme);
            for k in 0..pieces {
                let (i, j) = (bornes[k], bornes[(k + 1) % bornes.len()]);
                let mut piece = vec![q[i as usize]];
                let mut c = (i + 1) % nq;
                loop {
                    piece.push(q[c as usize]);
                    if c == j { break; }
                    c = (c + 1) % nq;
                }
                let lisse = gauss(&piece, ss, false);
                let saut = usize::from(!net.is_empty());
                net.extend_from_slice(&lisse[saut..]);
                // au-delà, la page manquait de mémoire
                if net.len() > 8 * POINTS_MAX { return Err(Erreur::message("Invalid array length")); }
            }
        }
    }
    let sortie = image::simplifier(&net, min(0.05, max(0.01, sigma / 15.0)));
    let sortie: Vec<Pt> = sortie.into_iter().map(|[x, y]| [arrondi(x), arrondi(y)]).collect();
    Ok(objet! { "points" => sortie, "ferme" => ferme })
}

/* ---------- Objets du projet ---------- */
fn vers_objet(p: &Val, o: &Val) -> Pt {
    let [x, y] = point(p);
    let m = matrice_objet(o);
    let det = m[0] * m[3] - m[1] * m[2];
    let (dx, dy) = (x - m[4], y - m[5]);
    [(m[3] * dx - m[2] * dy) / det, (-m[1] * dx + m[0] * dy) / det]
}
/// Retourner à l'écran : H·Rot(θ) = Rot(−θ)·H, le miroir de l'objet basculé et son angle changé de signe.
fn retourner(o: &Val, sens: &Val) -> Val {
    let sens = js::chaine(sens);
    let avant = o.champ("miroir");
    let mut miroir = if avant.champs().is_empty() { objet! {} } else { avant.nu().clone() };
    let inverse = !js::vrai(avant.champ(&sens));
    miroir.poser(sens, inverse);
    let angle = js::nombre_ou(o.champ("angle"), 0.0);
    objet! { "miroir" => miroir, "angle" => ((-angle % 360.0) + 360.0) % 360.0 }
}
/// Les champs à garder dans le projet pour un nouvel objet, géométrie rangée dans son repère.
fn nouvel_objet(genre: &Val, geometrie: &Val, valeurs: &Val) -> Res {
    let t = match genre.texte() {
        Some(t @ ("remplissage" | "gomme" | "main")) => t,
        _ => return Err(Erreur::message(format!("type d’objet inconnu : {}", js::chaine(genre)))),
    };
    let elements = geometrie.elements();
    let listes: Vec<Vec<Pt>> = elements.iter().map(|g| if t == "main" { g.champ("points").paires() } else { g.paires() }).collect();
    let (cx, cy) = boite_points(listes.iter().flatten()).map_or((0.0, 0.0), |b| (arrondi((b.x0 + b.x1) / 2.0), arrondi((b.y0 + b.y1) / 2.0)));
    let dep = |p: &[Pt]| p.iter().map(|p| [arrondi(p[0] - cx), arrondi(p[1] - cy)]).collect::<Vec<Pt>>();
    let mut o = objet! { "type" => t, "x" => cx, "y" => cy, "echelle" => 1.0, "angle" => 0.0 };
    if t == "main" {
        let traits: Vec<Val> = elements.iter().zip(&listes).map(|(g, p)| {
            let mut v = objet! { "points" => dep(p) };
            if js::vrai(g.champ("ferme")) { v.poser("ferme", true); }
            if js::vrai(g.champ("pose")) { v.poser("pose", true); }
            v
        }).collect();
        o.poser("traits", traits);
        return Ok(o);
    }
    o.poser("polygones", points_val(listes.iter().map(|p| dep(p)).collect()));
    if t == "remplissage" {
        TABLE.with(|table| {
            for r in table.champ("OBJETS").champ("remplissage").champ("reglages").elements().iter() {
                let id = js::chaine(r.champ("id"));
                let v = valeurs.champ(&id);
                let v = if v.absent() { r.champ("defaut") } else { v };
                o.poser(id, v.clone());
            }
        });
    }
    Ok(o)
}
/// La boîte symétrique autour de (0 ; 0) : l'objet est centré à sa création.
fn cote<'a>(points: impl Iterator<Item = &'a Pt>) -> (f64, f64) {
    let (l, h) = points.fold((0.0, 0.0), |(l, h), p| (max(l, p[0].abs()), max(h, p[1].abs())));
    (2.0 * l, 2.0 * h)
}
/// La forme d'un objet outil ; `largeur` : la pointe du stylo de l'objet.
fn forme(o: &Val, largeur: &Val) -> Res {
    let genre = o.champ("type").texte();
    if genre == Some("main") {
        let mut points = Vec::new();
        let traits: Vec<Val> = o.champ("traits").elements().iter()
            .filter(|t| js::vrai(t) && t.champ("points").est_liste() && t.champ("points").longueur() > 0)
            .map(|t| {
                points.extend(t.champ("points").paires());
                let mut v = objet! { "points" => t.champ("points").clone(), "ferme" => js::vrai(t.champ("ferme")) };
                if js::vrai(t.champ("pose")) { v.poser("pose", true); }
                v
            })
            .collect();
        let (l, h) = cote(points.iter());
        return Ok(objet! { "traits" => traits, "l" => l, "h" => h });
    }
    let polys = anneaux(o.champ("polygones"));
    let (l, h) = cote(polys.iter().flatten());
    if genre == Some("gomme") {
        let traits: Vec<Trait> = polys.into_iter().map(|p| Trait::new(p, true)).collect();
        return Ok(objet! { "traits" => traits, "l" => l, "h" => h, "gomme" => true });
    }
    Ok(objet! { "traits" => remplir(&polys, o, largeur)?, "l" => l, "h" => h })
}
fn point_ok(p: &Val) -> bool {
    match p.nu() {
        Val::Nombres(n) => n.len() == 2 && n.iter().all(|v| v.is_finite()),
        Val::Liste(l) => l.len() == 2 && l.iter().all(|v| v.num().is_some_and(f64::is_finite)),
        _ => false,
    }
}
fn points_ok(p: &Val, au_moins: usize) -> bool {
    p.est_liste() && p.longueur() >= au_moins && match p.nu() {
        Val::Paires(l) => l.iter().all(|p| p[0].is_finite() && p[1].is_finite()),
        Val::Liste(l) => l.iter().all(point_ok),
        _ => p.longueur() == 0,
    }
}
/// Un objet des outils (remplissage, gomme, main) est-il bien formé ?
pub fn valide(o: &Val) -> bool {
    let miroir = o.champ("miroir");
    if !js::vrai(o) || (!miroir.absent() && (miroir.num().is_some() || miroir.texte().is_some() || miroir.booleen().is_some())) { return false; }
    let liste = |v: &Val, f: &dyn Fn(&Val) -> bool| v.est_liste() && v.longueur() <= TRAITS_MAX && v.elements().iter().all(f);
    match o.champ("type").texte() {
        Some("remplissage" | "gomme") => liste(o.champ("polygones"), &|p| points_ok(p, 3)),
        Some("main") => liste(o.champ("traits"), &|t| js::vrai(t) && points_ok(t.champ("points"), 1)),
        _ => false,
    }
}

/* ---------- Ce qu'il faut dire ---------- */
fn message(r: &Val) -> Val {
    let raison = r.champ("raison");
    if !js::vrai(raison) { return Val::Nul; }
    let deux = |fr: &str, en: &str| Val::Liste(vec![fr.into(), en.into()]);
    match raison.texte() {
        Some("trait") => return deux("Ce point est sur un trait : cliquez dans la zone à remplir.", "This point is on a line: click inside the area to fill."),
        Some("hors") => return deux("Ce point est hors de la zone que le stylo atteint.", "This point is outside the area the pen can reach."),
        Some("trop") => return deux("Cette zone est trop découpée pour être remplie : elle a des milliers de petits morceaux.", "This area is too broken up to be filled: it has thousands of small pieces."),
        _ => {}
    }
    let virgule = |v: &str| v.replacen('.', ",", 1);
    let fuite = r.champ("fuite");
    let l = if js::vrai(fuite) { max(0.1, js::arrondi(js::nombre(fuite.champ("largeur")) * 10.0) / 10.0) } else { 0.0 };
    let ferme_a = r.champ("fermeA");
    if !ferme_a.absent() {
        let a = js::chaine(ferme_a);
        return deux(
            &format!("Cette zone n’est pas fermée : elle s’échappe par une ouverture de {} mm, montrée en rouge. Fermez le trait, ou réglez « Fermer les petits trous » à {} mm.", virgule(&js::chiffres(l)), virgule(&a)),
            &format!("This area is not closed: it leaks through a {} mm gap, shown in red. Close the line, or set “Close small gaps” to {a} mm.", js::chiffres(l)),
        );
    }
    // une ouverture de plus de 30 mm n'est plus un trou dans un trait : la zone n'a pas de trait autour
    if l <= 30.0 {
        let l = js::chiffres(js::arrondi(l));
        return deux(
            &format!("Cette zone n’est pas fermée : elle s’échappe par une ouverture de {l} mm, montrée en rouge. Fermez le trait pour la remplir."),
            &format!("This area is not closed: it leaks through a {l} mm gap, shown in red. Close the line to fill it."),
        );
    }
    deux("Cette zone n’est pas fermée par un trait : elle va jusqu’au bord de la zone de tracé.", "This area is not closed by a line: it reaches the edge of the drawing area.")
}

/* ---------- Ce que la page appelle ---------- */
pub const FONCTIONS: &[&str] = &["traitsVus", "region", "regionImage", "peindre", "remplir", "gommer", "gommerSous", "lisserMain", "objet", "forme", "valide",
    "versObjet", "versCadre", "retourner", "message"];
pub fn constantes() -> Val {
    TABLE.with(|t| objet! { ..t, "RECOUVREMENT" => RECOUVREMENT, "TOLERANCE_MAX" => TOLERANCE_MAX })
}
pub fn appeler(f: &str, a: &[Val]) -> Res {
    Ok(match f {
        "traitsVus" => traits_vus(arg(a, 0), arg(a, 1))?,
        "region" => region(arg(a, 0), arg(a, 1), arg(a, 2))?.into(),
        "regionImage" => region_image(arg(a, 0), arg(a, 1), arg(a, 2))?,
        "peindre" => points_val(peindre(arg(a, 0), arg(a, 1))?),
        "remplir" => remplir(&anneaux(arg(a, 0)), arg(a, 1), arg(a, 1).champ("largeur"))?.into(),
        // (traits, masques, largeur de chaque trait)
        "gommer" => gommer_rangs(arg(a, 0), &anneaux(arg(a, 1)), |i, _| {
            let l = arg(a, 2).elements();
            nombre(l.get(i).unwrap_or(&crate::valeur::INDEFINI), 0.0)
        })?,
        "gommerSous" => {
            let largeurs = largeurs_de(arg(a, 2));
            gommer_rangs(arg(a, 0), &masques(arg(a, 1)), |_, t| largeurs.iter().rfind(|(s, _)| meme(s, t.champ("stylo"))).map_or(0.0, |(_, l)| *l))?
        }
        "lisserMain" => lisser_main(arg(a, 0), arg(a, 1))?,
        "objet" => nouvel_objet(arg(a, 0), arg(a, 1), arg(a, 2))?,
        "forme" => {
            let l = arg(a, 1).champ("largeur");
            forme(arg(a, 0), l)?
        }
        "valide" => valide(arg(a, 0)).into(),
        "versObjet" => vers_objet(arg(a, 0), arg(a, 1)).into(),
        "versCadre" => points_val(vers_cadre(arg(a, 0), arg(a, 1))),
        "retourner" => retourner(arg(a, 0), arg(a, 1)),
        "message" => message(arg(a, 0)),
        _ => unreachable!(),
    })
}
