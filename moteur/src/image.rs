//! Les images en traits (dans StyloGeo pour la page) : contours, hachures, milieu des traits. Une image : { w, h, gris },
//! un octet par pixel, ligne par ligne, 0 = noir, déjà ramenée à 1 000 pixels de côté au plus par la page.
// `!(a > b)` garde le sens voulu avec NaN ; les boucles à indice suivent la référence
#![allow(clippy::neg_cmp_op_on_partial_ord, clippy::needless_range_loop, clippy::nonminimal_bool)]
use crate::erreur::{Erreur, Res};
use crate::geo::{boite_points, centrer, dist, ecart, plafond_echelle, verifier_limites, PHOTO_COTE, POINTS_MAX, TRAITS_MAX};
use crate::js::{self, borner, hypot};
use crate::types::{Boite, Forme, Gris, Trait};
use crate::valeur::{Pt, Val};
use crate::{arg, couleurs, fichier, modes, objet};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::f64::consts::PI;
use std::rc::Rc;

/// Une moyenne glissante sur `rayon` points lisse les marches de l'escalier des pixels (les bouts d'une ligne ouverte
/// restent : elle se raccorde à ses voisines).
pub fn lisser(pts: &[Pt], ferme: bool, rayon: i64) -> Vec<Pt> {
    let n = pts.len() as i64 - i64::from(ferme);
    if n < 5 { return pts.to_vec(); }
    let mut sortie = Vec::with_capacity(pts.len());
    for i in 0..n {
        if !ferme && (i == 0 || i == n - 1) { sortie.push(pts[i as usize]); continue; }
        let (mut sx, mut sy, mut c) = (0.0, 0.0, 0.0);
        for k in -rayon..=rayon {
            let j = if ferme { (i + k + n) % n } else { i + k };
            if j < 0 || j >= n { continue; }
            sx += pts[j as usize][0];
            sy += pts[j as usize][1];
            c += 1.0;
        }
        sortie.push([sx / c, sy / c]);
    }
    if ferme { sortie.push(sortie[0]); }
    sortie
}
/// Douglas-Peucker : les points à moins de tol de la ligne qui les remplace sont ôtés.
pub fn simplifier(pts: &[Pt], tol: f64) -> Vec<Pt> {
    if pts.len() < 3 { return pts.to_vec(); }
    let mut garder = vec![false; pts.len()];
    garder[0] = true;
    garder[pts.len() - 1] = true;
    let mut pile = vec![(0, pts.len() - 1)];
    while let Some((a, b)) = pile.pop() {
        let (mut loin, mut k) = (-1.0, a);
        for i in a + 1..b {
            let d = ecart(pts[i], pts[a], pts[b]);
            if d > loin { (loin, k) = (d, i); }
        }
        if loin > tol { garder[k] = true; pile.push((a, k)); pile.push((k, b)); }
    }
    pts.iter().zip(garder).filter(|(_, g)| *g).map(|(p, _)| *p).collect()
}

/// Carrés mobiles : contours fermés des zones plus sombres que le seuil, le point placé où le gris passe le seuil. Les
/// deux coins sombres d'un carré en diagonale restent séparés. `gris` : des octets, ou des f32 (une carte de distances).
pub fn contours<T: Copy + Into<f64>>(gris: &[T], w: usize, h: usize, seuil: f64, force: f64, tol: f64) -> Res<Vec<Trait>> {
    const L: usize = 0; const T_: usize = 1; const R: usize = 2; const B: usize = 3;
    const CAS: [&[(usize, usize)]; 16] = [&[], &[(L, B)], &[(B, R)], &[(L, R)], &[(T_, R)], &[(L, B), (T_, R)], &[(T_, B)], &[(T_, L)],
        &[(L, T_)], &[(T_, B)], &[(L, T_), (B, R)], &[(T_, R)], &[(L, R)], &[(B, R)], &[(L, B)], &[]];
    let (wi, hi) = (w as i64, h as i64);
    let gw = w + 2;
    let gh = h + 2;
    let val = |x: i64, y: i64| -> f64 { if x < 0 || y < 0 || x >= wi || y >= hi { 255.0 } else { gris[(y * wi + x) as usize].into() } }; // bord clair : tout se ferme
    let mut voisin1 = vec![-1i32; 2 * gw * gh];
    let mut voisin2 = vec![-1i32; 2 * gw * gh];
    let cle_h = |x: i64, y: i64| 2 * ((y + 1) as usize * gw + (x + 1) as usize);
    let cle_v = |x: i64, y: i64| cle_h(x, y) + 1;
    for y in -1..hi {
        for x in -1..wi {
            let cas = usize::from(val(x, y) < seuil) * 8 + usize::from(val(x + 1, y) < seuil) * 4 + usize::from(val(x + 1, y + 1) < seuil) * 2 + usize::from(val(x, y + 1) < seuil);
            if cas == 0 || cas == 15 { continue; }
            let a = [cle_v(x, y), cle_h(x, y), cle_v(x + 1, y), cle_h(x, y + 1)];
            for &(p, q) in CAS[cas] {
                for (de, vers) in [(a[p], a[q]), (a[q], a[p])] {
                    if voisin1[de] < 0 { voisin1[de] = vers as i32; } else { voisin2[de] = vers as i32; }
                }
            }
        }
    }
    let point = |k: usize| -> Pt {
        let (v, c) = (k & 1 == 1, k >> 1);
        let (x, y) = ((c % gw) as i64 - 1, (c / gw) as i64 - 1);
        let (a, b) = (val(x, y), if v { val(x, y + 1) } else { val(x + 1, y) });
        let t = if a == b { 0.5 } else { borner((seuil - 0.5 - a) / (b - a), [0.0, 1.0]) };
        if v { [x as f64 + 0.5, y as f64 + t + 0.5] } else { [x as f64 + t + 0.5, y as f64 + 0.5] } // pixels à leur centre
    };
    let mut vu = vec![false; 2 * gw * gh];
    let mut traits = Vec::new();
    let mut points = 0;
    for k0 in 0..voisin1.len() {
        if voisin1[k0] < 0 || vu[k0] { continue; }
        let mut pts = Vec::new();
        let (mut avant, mut k) = (-1i32, k0 as i32);
        while k >= 0 && !vu[k as usize] {
            let i = k as usize;
            vu[i] = true;
            pts.push(point(i));
            let suite = if voisin1[i] != avant { voisin1[i] } else { voisin2[i] };
            (avant, k) = (k, suite);
        }
        pts.push(pts[0]);
        if force > 0.0 { pts = lisser(&pts, true, crate::js::max(1.0, crate::js::arrondi(3.0 * force)) as i64); }
        let net = simplifier(&pts, crate::js::max(0.2, tol));
        let b = boite_points(&net).expect("au moins un point");
        if net.len() < 4 || (b.x1 - b.x0 < 2.0 && b.y1 - b.y0 < 2.0) { continue; } // une poussière
        points += net.len();
        traits.push(Trait::new(net, true));
        if traits.len() > TRAITS_MAX { return Err(Erreur::Limite("traits")); }
        if points > POINTS_MAX { return Err(Erreur::Limite("points")); }
    }
    Ok(traits)
}
/// Hachures : lignes parallèles (angle en degrés, écart en pixels) là où l'image est plus sombre que le seuil.
pub fn hachures(gris: &[u8], w: usize, h: usize, seuil: f64, ecart_px: f64, angle: f64) -> Res<Vec<Trait>> {
    let a = angle * std::f64::consts::PI / 180.0;
    let (d, n) = ([a.cos(), a.sin()], [-a.sin(), a.cos()]);
    let (fw, fh) = (w as f64, h as f64);
    let (r, pas) = (hypot(fw, fh) / 2.0, 0.5);
    let noir = |x: f64, y: f64| x >= 0.0 && y >= 0.0 && x < fw && y < fh && f64::from(gris[y.floor() as usize * w + x.floor() as usize]) < seuil;
    let mut traits: Vec<Trait> = Vec::new();
    // un écart nul ne finirait jamais : un refus
    if r / ecart_px > 1e6 { return Err(Erreur::Limite("traits")); }
    let mut k = -(r / ecart_px).floor();
    while k <= r / ecart_px {
        let (mut debut, mut avant): (Option<Pt>, Pt) = (None, [0.0, 0.0]);
        let mut u = -r;
        while u <= r + pas {
            let p = [fw / 2.0 + n[0] * k * ecart_px + d[0] * u, fh / 2.0 + n[1] * k * ecart_px + d[1] * u];
            match (noir(p[0], p[1]), debut) {
                (true, None) => debut = Some(p),
                (false, Some(q)) => { traits.push(Trait::new(vec![q, avant], false)); debut = None; }
                _ => {}
            }
            avant = p;
            u += pas;
        }
        if traits.len() > TRAITS_MAX { return Err(Erreur::Limite("traits")); }
        k += 1.0;
    }
    traits.retain(|t| dist(t.points[0], t.points[1]) > 1e-9);
    Ok(traits)
}
/// La distance de chaque pixel d'encre (m = 1) au fond le plus proche, exacte (Felzenszwalb et Huttenlocher), en pixels.
pub fn distances(m: &[u8], w: usize, h: usize) -> Vec<f32> {
    const GRAND: f64 = 1e10;
    let n = w.max(h);
    let (mut f, mut d, mut v, mut z) = (vec![0.0f64; n], vec![0.0f64; n], vec![0usize; n], vec![0.0f64; n + 1]);
    let mut g: Vec<f64> = m.iter().map(|x| if *x != 0 { GRAND } else { 0.0 }).collect();
    let mut une = |longueur: usize, debut: usize, pas: usize| {
        for q in 0..longueur { f[q] = g[debut + q * pas]; }
        let mut k = 0usize;
        v[0] = 0;
        z[0] = f64::NEG_INFINITY;
        z[1] = f64::INFINITY;
        for q in 1..longueur {
            let coupe = |k: usize| { let (a, b) = (q as f64, v[k] as f64); (f[q] + a * a - f[v[k]] - b * b) / (2.0 * a - 2.0 * b) };
            let mut s = coupe(k);
            while s <= z[k] { k -= 1; s = coupe(k); }
            k += 1;
            v[k] = q;
            z[k] = s;
            z[k + 1] = f64::INFINITY;
        }
        k = 0;
        for q in 0..longueur {
            while z[k + 1] < q as f64 { k += 1; }
            let e = q as f64 - v[k] as f64;
            d[q] = e * e + f[v[k]];
        }
        for q in 0..longueur { g[debut + q * pas] = d[q]; }
    };
    if w > 0 && h > 0 {
        for x in 0..w { une(h, x, w); }
        for y in 0..h { une(w, y * w, 1); }
    }
    g.iter().map(|v| v.sqrt() as f32).collect()
}

/* ---------- Détourage ---------- */
/// Le blanc (ou presque) du fond est retiré. Le seuil part de celui d'Otsu (il sépare le mieux le clair du sombre), borné
/// pour qu'une page presque vide ne prenne pas son papier pour de l'encre. `total` : le nombre de valeurs lues.
pub fn seuil_auto(histo: &[f64; 256], total: usize) -> f64 {
    let total = total as f64;
    let (mut somme, mut somme_b, mut poids_b, mut meilleur, mut seuil) = (0.0f64, 0.0, 0.0f64, 0.0, 128.0);
    for (v, n) in histo.iter().enumerate() { somme += v as f64 * n; }
    for (v, n) in histo.iter().enumerate() {
        poids_b += n;
        if poids_b == 0.0 { continue; }
        let poids_f = total - poids_b;
        if poids_f == 0.0 { break; }
        somme_b += v as f64 * n;
        let d = somme_b / poids_b - (somme - somme_b) / poids_f;
        let ecart_v = poids_b * poids_f * (d * d);
        if ecart_v > meilleur { (meilleur, seuil) = (ecart_v, v as f64 + 1.0); }
    }
    borner(seuil, [60.0, 230.0])
}
/// La boîte de l'encre (pixels plus sombres que seuil), avec une marge : le fond autour est retiré. Null : rien.
pub fn boite_encre(gris: &[u8], w: f64, h: f64, seuil: f64, marge: f64) -> Val {
    let (mut x0, mut y0, mut x1, mut y1) = (f64::INFINITY, f64::INFINITY, -1.0f64, -1.0f64);
    let large = w.ceil();
    if large >= 1.0 {
        for (i, v) in gris.iter().enumerate() {
            let (x, y) = ((i % large as usize) as f64, (i / large as usize) as f64);
            if y < h && f64::from(*v) < seuil {
                if x < x0 { x0 = x; }
                if x > x1 { x1 = x; }
                if y < y0 { y0 = y; }
                if y > y1 { y1 = y; }
            }
        }
    }
    if x1 < 0.0 { return Val::Nul; }
    let (a, b) = (js::max(0.0, x0 - marge), js::max(0.0, y0 - marge));
    objet! { "x" => a, "y" => b, "w" => js::min(w, x1 + marge + 1.0) - a, "h" => js::min(h, y1 + marge + 1.0) - b }
}

/* ---------- Le squelette ---------- */
/// Au plus ce côté et ce nombre de pixels : au-delà, un refus plutôt qu'une mémoire pleine.
const COTE_MAX: usize = 20_000;
const PIXELS_MAX: usize = 40_000_000;
/// L'image avec exactement w × h octets (ce qui manque est du fond) : les calculs ne lisent jamais à côté.
pub fn cadree(mut g: Gris) -> Res<Gris> {
    let n = g.w.checked_mul(g.h).filter(|n| *n <= PIXELS_MAX && g.w <= COTE_MAX && g.h <= COTE_MAX).ok_or_else(|| Erreur::message("image trop grande"))?;
    if g.gris.len() != n {
        let mut v = g.gris.to_vec();
        v.resize(n, 255);
        g.gris = Rc::new(v);
    }
    Ok(g)
}
fn masque_encre(g: &Gris, seuil: f64) -> Vec<u8> {
    g.gris.iter().map(|v| u8::from(f64::from(*v) < seuil)).collect()
}
/// Les 8 voisins (N, NE, E, SE, S, SO, O, NO) d'un pixel dans une image de largeur `l`.
fn voisins(l: usize) -> [isize; 8] {
    let l = l as isize;
    [-l, -l + 1, 1, l + 1, l, l - 1, -1, -l - 1]
}
fn a_cote(i: usize, d: isize) -> usize {
    i.wrapping_add_signed(d)
}
/// Les voisins présents (bit q : voisin q) sont-ils reliés entre eux ?
fn un_groupe(masque: u8) -> bool {
    const V: [(i32, i32); 8] = [(0, -1), (1, -1), (1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1)];
    let touche = |a: usize, c: usize| (V[a].0 - V[c].0).abs().max((V[a].1 - V[c].1).abs()) == 1;
    let mut vu = masque & masque.wrapping_neg();
    let mut pile = vec![vu.trailing_zeros() as usize];
    while let Some(a) = pile.pop() {
        for c in 0..8 {
            if masque & (1 << c) != 0 && vu & (1 << c) == 0 && touche(a, c) { vu |= 1 << c; pile.push(c); }
        }
    }
    vu == masque
}
/// L'amincissement de Zhang et Suen : chaque trait d'encre réduit à une ligne d'un pixel, au milieu. Rend le squelette
/// (1 = trait), sur l'image bordée d'un pixel blanc, et sa largeur w + 2.
fn amincir(m: &[u8], w: usize, h: usize) -> (Vec<u8>, usize) {
    let l = w + 2;
    let mut b = vec![0u8; l * (h + 2)];
    for y in 0..h { b[(y + 1) * l + 1..(y + 1) * l + 1 + w].copy_from_slice(&m[y * w..(y + 1) * w]); }
    let v = voisins(l);
    // ce que décide un voisinage (bit q : voisin q), calculé une fois pour les 256
    let mut retirable = [[false; 256]; 2];
    let mut marche = [false; 256];
    for c in 0..256usize {
        let p: [bool; 8] = std::array::from_fn(|q| c >> q & 1 == 1);
        let n = c.count_ones();
        let a = (0..8).filter(|&q| !p[q] && p[(q + 1) % 8]).count();
        if (2..=6).contains(&n) && a == 1 {
            let [p2, _, p4, _, p6, _, p8, _] = p;
            retirable[1][c] = !(p2 && p4 && p8) && !(p2 && p6 && p8);
            retirable[0][c] = !(p2 && p4 && p6) && !(p4 && p6 && p8);
        }
        marche[c] = n >= 2 && [(0, 2), (2, 4), (4, 6), (6, 0)].iter().any(|&(x, y)| p[x] && p[y]) && un_groupe(c as u8);
    }
    let autour = |b: &[u8], i: usize| (0..8).fold(0usize, |a, q| a | usize::from(b[a_cote(i, v[q])]) << q);
    let mut marque = vec![false; b.len()];
    let (mut cand, mut suite, mut retirer): (Vec<usize>, Vec<usize>, Vec<usize>) = (Vec::new(), Vec::new(), Vec::new());
    for i in 0..b.len() {
        if b[i] != 0 && (b[i - l] == 0 || b[i + 1] == 0 || b[i + l] == 0 || b[i - 1] == 0) { cand.push(i); }
    }
    let (mut passe, mut vides) = (0, 0);
    while vides < 2 && !cand.is_empty() {
        retirer.clear();
        retirer.extend(cand.iter().copied().filter(|&i| b[i] != 0 && retirable[passe][autour(&b, i)]));
        for &i in &retirer { b[i] = 0; }
        // à revoir : les candidats encore là, et l'encre que les pixels retirés viennent de découvrir
        suite.clear();
        for &i in &cand { if b[i] != 0 && !marque[i] { marque[i] = true; suite.push(i); } }
        for &i in &retirer {
            for d in v { let j = a_cote(i, d); if b[j] != 0 && !marque[j] { marque[j] = true; suite.push(j); } }
        }
        for &i in &suite { marque[i] = false; }
        vides = if retirer.is_empty() { vides + 1 } else { 0 };
        passe ^= 1;
        std::mem::swap(&mut cand, &mut suite);
    }
    // les marches d'escalier : un pixel en coin (deux voisins à angle droit) dont les voisins restent reliés sans lui
    // est de trop ; il ferait croire à un croisement et couperait la ligne en miettes
    for i in 0..b.len() {
        if b[i] != 0 && marche[autour(&b, i)] { b[i] = 0; }
    }
    (b, l)
}
pub fn squelette(g: &Gris, seuil: f64) -> (Vec<u8>, usize) {
    amincir(&masque_encre(g, seuil), g.w, g.h)
}

/* ---------- Le milieu des traits, net et d'un seul geste (mode « Trait ») ----------
   L'amincissement brut tremble, fait des barbes, des losanges aux croisements, coupe les lignes, et remplit les zones
   pleines de petits traits. Ici, tout se règle sur e, l'épaisseur des traits de l'image (pixels), mesurée sur elle :
   nettoyer l'encre, tracer les zones pleines par leur tour, amincir, faire un graphe (bouts et croisements), ébarber,
   recoudre, enchaîner à travers les croisements, recentrer chaque point entre les bords du trait, redresser les lignes
   près des nœuds (croisements nets), puis lisser à l'échelle du trait en gardant les angles vifs. */

/// Les composantes des pixels égaux à `valeur` (huit voisins si `huit`, sinon quatre) : étiquette, surface, bord touché.
fn composantes(m: &[u8], w: usize, h: usize, valeur: u8, huit: bool) -> (Vec<i32>, Vec<f64>, Vec<bool>) {
    let mut etiquette = vec![-1i32; w * h];
    let (mut surfaces, mut bord, mut pile) = (Vec::new(), Vec::new(), Vec::new());
    for i0 in 0..m.len() {
        if m[i0] != valeur || etiquette[i0] >= 0 { continue; }
        let id = surfaces.len() as i32;
        let (mut n, mut touche) = (0usize, false);
        pile.push(i0);
        etiquette[i0] = id;
        while let Some(i) = pile.pop() {
            let (x, y) = (i % w, i / w);
            n += 1;
            if x == 0 || y == 0 || x == w - 1 || y == h - 1 { touche = true; }
            for yy in y.saturating_sub(1)..=(y + 1).min(h - 1) {
                for xx in x.saturating_sub(1)..=(x + 1).min(w - 1) {
                    let j = yy * w + xx;
                    if j == i || (!huit && xx != x && yy != y) { continue; }
                    if m[j] == valeur && etiquette[j] < 0 { etiquette[j] = id; pile.push(j); }
                }
            }
        }
        surfaces.push(n as f64);
        bord.push(touche);
    }
    (etiquette, surfaces, bord)
}
/// Dilatation (un voisin d'encre suffit) et érosion (il faut les neuf) d'un pixel.
fn morpho(m: &[u8], w: usize, h: usize, dilater: bool) -> Vec<u8> {
    let mut r = vec![0u8; m.len()];
    for y in 0..h {
        for x in 0..w {
            let mut n = 0;
            for yy in y.saturating_sub(1)..=(y + 1).min(h - 1) {
                for xx in x.saturating_sub(1)..=(x + 1).min(w - 1) {
                    n += usize::from(m[yy * w + xx] != 0);
                }
            }
            r[y * w + x] = u8::from(if dilater { n > 0 } else { n == 9 });
        }
    }
    r
}
/// L'épaisseur des traits : deux fois la médiane de la demi-largeur, lue sur leur milieu.
fn epaisseur_de((b, l): &(Vec<u8>, usize), w: usize, dist: &[f32]) -> f64 {
    let mut demi: Vec<f32> = b.iter().enumerate().filter(|(_, v)| **v != 0).map(|(i, _)| dist[(i / l - 1) * w + i % l - 1]).collect();
    if demi.is_empty() { return 0.0; }
    let k = demi.len() >> 1;
    2.0 * f64::from(*demi.select_nth_unstable_by(k, f32::total_cmp).1)
}
/// L'épaisseur des traits d'une image, en pixels (0 : pas d'encre).
pub fn epaisseur_traits(g: &Gris, seuil: f64) -> f64 {
    let m = masque_encre(g, seuil);
    epaisseur_de(&amincir(&m, g.w, g.h), g.w, &distances(&m, g.w, g.h))
}

/// Le point à `reste` de chemin du début.
fn point_a(mut pts: impl Iterator<Item = Pt>, mut reste: f64) -> Pt {
    let Some(mut avant) = pts.next() else { return [f64::NAN, f64::NAN] };
    for p in pts {
        let d = dist(avant, p);
        if d >= reste {
            let t = if d != 0.0 && !d.is_nan() { reste / d } else { 0.0 };
            return [avant[0] + (p[0] - avant[0]) * t, avant[1] + (p[1] - avant[1]) * t];
        }
        reste -= d;
        avant = p;
    }
    avant
}
/// La direction unité de `de` vers `a`.
fn vers(de: Pt, a: Pt) -> Pt {
    let d = dist(de, a);
    let d = if d == 0.0 || d.is_nan() { 1.0 } else { d };
    [(a[0] - de[0]) / d, (a[1] - de[1]) / d]
}
/// La direction d'un chemin quand on part de son début (`debut`) ou de sa fin, lue sur `longueur`.
fn depart(pts: &[Pt], debut: bool, longueur: f64) -> Pt {
    if debut { vers(pts[0], point_a(pts.iter().copied(), longueur)) } else { vers(pts[pts.len() - 1], point_a(pts.iter().rev().copied(), longueur)) }
}
fn angle_entre(a: Pt, b: Pt) -> f64 {
    borner(a[0] * b[0] + a[1] * b[1], [-1.0, 1.0]).acos() * 180.0 / PI
}
fn longueur_de(pts: &[Pt]) -> f64 {
    pts.windows(2).fold(0.0, |a, s| a + dist(s[1], s[0]))
}
/// Le point du segment pq le plus proche de a, et sa distance.
fn projete(a: Pt, p: Pt, q: Pt) -> (Pt, f64) {
    let (dx, dy) = (q[0] - p[0], q[1] - p[1]);
    let l2 = dx * dx + dy * dy;
    let t = if l2 != 0.0 && !l2.is_nan() { borner(((a[0] - p[0]) * dx + (a[1] - p[1]) * dy) / l2, [0.0, 1.0]) } else { 0.0 };
    let r = [p[0] + t * dx, p[1] + t * dy];
    (r, hypot(r[0] - a[0], r[1] - a[1]))
}

struct Noeud { x: f64, y: f64, etendue: f64 }
impl Noeud {
    fn new(p: Pt) -> Self { Noeud { x: p[0], y: p[1], etendue: 0.0 } }
    fn pt(&self) -> Pt { [self.x, self.y] }
}
/// Un chemin de pixels entre deux nœuds (−1 : aucun, une boucle).
struct Arete { a: isize, b: isize, pts: Vec<Pt>, ferme: bool, mort: bool }
impl Arete {
    fn new(a: isize, b: isize, pts: Vec<Pt>) -> Self { Arete { a, b, pts, ferme: false, mort: false } }
    /// ses bouts qui ont un nœud : (nœud, vrai au début)
    fn bouts(&self) -> impl Iterator<Item = (usize, bool)> {
        [(self.a, true), (self.b, false)].into_iter().filter(|(n, _)| *n >= 0).map(|(n, d)| (n as usize, d))
    }
}
fn racine(parent: &mut [usize], k: usize) -> usize {
    let mut r = k;
    while parent[r] != r { r = parent[r]; }
    let mut i = k;
    while parent[i] != r { (parent[i], i) = (r, parent[i]); }
    r
}

/// Le graphe du milieu : nœuds (bouts, et croisements regroupés à moins de e/2 en un seul nœud, à leur centre) et arêtes.
fn graphe((b, l): &(Vec<u8>, usize), e: f64) -> (Vec<Noeud>, Vec<Arete>) {
    let (l, v) = (*l, voisins(*l));
    let degre = |i: usize| v.iter().map(|d| u32::from(b[a_cote(i, *d)])).sum::<u32>();
    let xy = |i: usize| -> Pt { [(i % l) as f64 - 1.0 + 0.5, (i / l) as f64 - 1.0 + 0.5] };
    let mut noeud_de = vec![-1isize; b.len()];
    let mut noeuds: Vec<Noeud> = Vec::new();
    let (mut croisements, mut bouts) = (Vec::new(), Vec::new());
    for i in 0..b.len() {
        if b[i] != 0 { let d = degre(i); if d >= 3 { croisements.push(i); } else if d <= 1 { bouts.push(i); } }
    }
    // regrouper les pixels de croisement proches (grille de cases de e pour ne comparer que les voisins)
    let mut parent: Vec<usize> = (0..croisements.len()).collect();
    let taille = js::max(1.0, e);
    let case_de = |i: usize| { let [x, y] = xy(i); ((x / taille).floor() as i64, (y / taille).floor() as i64) };
    let mut cases: HashMap<(i64, i64), Vec<usize>> = HashMap::new();
    for (k, &i) in croisements.iter().enumerate() { cases.entry(case_de(i)).or_default().push(k); }
    for (k, &i) in croisements.iter().enumerate() {
        let ([x, y], (cx, cy)) = (xy(i), case_de(i));
        for dy in -1..=1 {
            for dx in -1..=1 {
                for &k2 in cases.get(&(cx + dx, cy + dy)).map_or(&[][..], Vec::as_slice) {
                    if k2 <= k { continue; }
                    let [x2, y2] = xy(croisements[k2]);
                    if hypot(x2 - x, y2 - y) < e / 2.0 {
                        let (r2, r) = (racine(&mut parent, k2), racine(&mut parent, k));
                        parent[r2] = r;
                    }
                }
            }
        }
    }
    let mut rang = vec![usize::MAX; croisements.len()];
    let mut groupes: Vec<Vec<usize>> = Vec::new();
    for (k, &i) in croisements.iter().enumerate() {
        let r = racine(&mut parent, k);
        if rang[r] == usize::MAX { rang[r] = groupes.len(); groupes.push(Vec::new()); }
        groupes[rang[r]].push(i);
    }
    for pixels in &groupes {
        let id = noeuds.len() as isize;
        let (x, y) = pixels.iter().map(|&i| xy(i)).fold((0.0, 0.0), |a, p| (a.0 + p[0], a.1 + p[1]));
        let n = pixels.len() as f64;
        noeuds.push(Noeud::new([x / n, y / n]));
        for &i in pixels { noeud_de[i] = id; }
    }
    for &i in &bouts { noeud_de[i] = noeuds.len() as isize; noeuds.push(Noeud::new(xy(i))); }
    let mut aretes: Vec<Arete> = Vec::new();
    let mut vu = vec![false; b.len()];
    let mut paires: HashSet<(isize, isize)> = HashSet::new();
    for p in 0..b.len() {
        let n = noeud_de[p];
        if n < 0 { continue; }
        for d in v {
            let q = a_cote(p, d);
            let nq = noeud_de[q];
            if b[q] == 0 || nq == n { continue; }
            if nq >= 0 { // deux nœuds voisins : une arête courte
                if paires.insert((n.min(nq), n.max(nq))) { aretes.push(Arete::new(n, nq, vec![noeuds[n as usize].pt(), noeuds[nq as usize].pt()])); }
                continue;
            }
            if vu[q] { continue; }
            let mut pts = vec![noeuds[n as usize].pt()];
            let (mut avant, mut i, mut fin) = (p, q, -1isize);
            loop {
                vu[i] = true;
                pts.push(xy(i));
                let loin = pts.len() > 3;
                let libres = || v.iter().map(|dd| a_cote(i, *dd)).filter(|&j| b[j] != 0 && j != avant && !vu[j] && (noeud_de[j] != n || loin));
                let Some(suite) = libres().find(|&j| noeud_de[j] >= 0).or_else(|| libres().next()) else { break };
                if noeud_de[suite] >= 0 { fin = noeud_de[suite]; break; }
                (avant, i) = (i, suite);
            }
            if fin < 0 { fin = noeuds.len() as isize; noeuds.push(Noeud::new(pts[pts.len() - 1])); }
            pts.push(noeuds[fin as usize].pt());
            aretes.push(Arete::new(n, fin, pts));
        }
    }
    // les boucles sans croisement ni bout
    for p in 0..b.len() {
        if b[p] == 0 || vu[p] || noeud_de[p] >= 0 { continue; }
        let mut pts = Vec::new();
        let (mut avant, mut suivant) = (usize::MAX, Some(p));
        while let Some(i) = suivant {
            if vu[i] { break; }
            vu[i] = true;
            pts.push(xy(i));
            suivant = v.iter().map(|dd| a_cote(i, *dd)).find(|&j| b[j] != 0 && j != avant && !vu[j]);
            avant = i;
        }
        if pts.len() > 2 {
            pts.push(pts[0]);
            aretes.push(Arete { ferme: true, ..Arete::new(-1, -1, pts) });
        }
    }
    (noeuds, aretes)
}

fn degres(n: usize, aretes: &[Arete]) -> Vec<i32> {
    let mut d = vec![0; n];
    for a in aretes { for (n, _) in a.bouts() { d[n] += 1; } }
    d
}
/// Ranger le graphe : losanges, boucles parasites, barbes, nœuds de passage.
fn ranger(noeuds: &mut [Noeud], mut aretes: Vec<Arete>, e: f64, demi_largeur: impl Fn(&Noeud) -> f64, barbes: bool) -> Vec<Arete> {
    // 1. deux croisements reliés par moins de 4 e : un seul nœud quand c'est un X vu de près (deux traits qui se croisent
    // en biais ont leurs deux points de croisement jusqu'à 3,9 e l'un de l'autre). Signe d'un X : à chacun des deux
    // points, les deux autres branches partent à l'opposé de l'autre point (une fourche, à moins de 60°).
    // Le nœud gardé note son étendue : la ligne y est tordue sur autant.
    let deg = degres(noeuds.len(), &aretes);
    let mut autour: Vec<Vec<(usize, Pt)>> = vec![Vec::new(); noeuds.len()]; // nœud → (arête, direction) des branches
    for (ai, a) in aretes.iter().enumerate() {
        for (n, debut) in a.bouts() { autour[n].push((ai, depart(&a.pts, debut, 3.0 * e))); }
    }
    let fourche = |n: usize, milieu: usize, autre: Pt| autour[n].iter().filter(|x| x.0 != milieu).all(|x| angle_entre(x.1, [-autre[0], -autre[1]]) < 60.0);
    let mut parent: Vec<usize> = (0..noeuds.len()).collect();
    for (ai, a) in aretes.iter_mut().enumerate() {
        if !(a.a >= 0 && a.b >= 0 && a.a != a.b) { continue; }
        let (u, v) = (a.a as usize, a.b as usize);
        if !(deg[u] >= 3 && deg[v] >= 3 && longueur_de(&a.pts) < 4.0 * e) { continue; }
        let (pa, pb) = (noeuds[u].pt(), noeuds[v].pt());
        let d = hypot(pb[0] - pa[0], pb[1] - pa[1]);
        let d = if d == 0.0 || d.is_nan() { 1.0 } else { d };
        let ab = [(pb[0] - pa[0]) / d, (pb[1] - pa[1]) / d];
        if fourche(u, ai, ab) && fourche(v, ai, [-ab[0], -ab[1]]) {
            a.mort = true;
            let (rv, ru) = (racine(&mut parent, v), racine(&mut parent, u));
            parent[rv] = ru;
        }
    }
    let avant: Vec<Pt> = noeuds.iter().map(Noeud::pt).collect();
    let mut somme = vec![[0.0f64; 3]; noeuds.len()];
    for (k, p) in avant.iter().enumerate() {
        let r = racine(&mut parent, k);
        somme[r][0] += p[0];
        somme[r][1] += p[1];
        somme[r][2] += 1.0;
    }
    for (n, [x, y, c]) in noeuds.iter_mut().zip(somme) {
        if c > 0.0 { n.x = x / c; n.y = y / c; }
    }
    for (k, p) in avant.iter().enumerate() {
        let r = racine(&mut parent, k);
        let d = hypot(p[0] - noeuds[r].x, p[1] - noeuds[r].y);
        noeuds[r].etendue = js::max(noeuds[r].etendue, d);
    }
    aretes.retain(|a| !a.mort);
    for a in &mut aretes {
        if a.a >= 0 {
            a.a = racine(&mut parent, a.a as usize) as isize;
            a.pts[0] = noeuds[a.a as usize].pt();
        }
        if a.b >= 0 {
            a.b = racine(&mut parent, a.b as usize) as isize;
            let n = a.pts.len();
            a.pts[n - 1] = noeuds[a.b as usize].pt();
        }
    }
    // 2. boucles d'un nœud sur lui-même de moins de 4e, et arêtes en double de moins de 4e (on garde la plus courte)
    aretes.retain(|a| !(a.a >= 0 && a.a == a.b && longueur_de(&a.pts) < 4.0 * e));
    let mut doubles: HashMap<(isize, isize), usize> = HashMap::new();
    for i in 0..aretes.len() {
        let a = &aretes[i];
        if !(a.a >= 0 && a.b >= 0 && a.a != a.b && longueur_de(&a.pts) < 4.0 * e) { continue; }
        let cle = (a.a.min(a.b), a.a.max(a.b));
        match doubles.get(&cle) {
            None => { doubles.insert(cle, i); }
            Some(&autre) => {
                if longueur_de(&aretes[i].pts) < longueur_de(&aretes[autre].pts) { aretes[autre].mort = true; doubles.insert(cle, i); } else { aretes[i].mort = true; }
            }
        }
    }
    aretes.retain(|a| !a.mort);
    // 3. barbes : une branche terminale plus courte que 1,5 fois la largeur locale du trait, ôtée tant qu'il y en a ;
    // un brin isolé plus court que e aussi
    let mut change = barbes;
    while change {
        change = false;
        let mut deg = degres(noeuds.len(), &aretes);
        for a in &mut aretes {
            if a.ferme { continue; }
            let l = longueur_de(&a.pts);
            let da = if a.a >= 0 { deg[a.a as usize] } else { 0 };
            let db = if a.b >= 0 { deg[a.b as usize] } else { 0 };
            let barbe = (da == 1 && db >= 3 && l < 1.5 * 2.0 * demi_largeur(&noeuds[a.b as usize])) || (db == 1 && da >= 3 && l < 1.5 * 2.0 * demi_largeur(&noeuds[a.a as usize]));
            if barbe || (da <= 1 && db <= 1 && l < e) {
                a.mort = true;
                change = true;
                for (n, _) in a.bouts() { deg[n] -= 1; }
            }
        }
        aretes.retain(|a| !a.mort);
    }
    fondre(noeuds.len(), aretes)
}
/// Les nœuds de passage (deux arêtes) disparaissent : leurs deux arêtes n'en font qu'une. Le nœud traité est toujours le
/// premier rencontré en lisant les arêtes dans l'ordre : ils sont tenus rangés ainsi, sans relire toutes les arêtes.
fn fondre(n_noeuds: usize, mut aretes: Vec<Arete>) -> Vec<Arete> {
    // nœud → ses bouts d'arête (arête, 0 : début, 1 : fin), dans l'ordre
    let mut listes: Vec<Vec<(usize, u8)>> = vec![Vec::new(); n_noeuds];
    for (i, a) in aretes.iter().enumerate() {
        for (n, debut) in a.bouts() { listes[n].push((i, u8::from(!debut))); }
    }
    let mut file: BTreeSet<((usize, u8), usize)> = listes.iter().enumerate().filter(|(_, l)| l.len() == 2).map(|(n, l)| (l[0], n)).collect();
    while let Some((_, n)) = file.pop_first() {
        let (iu, iv) = (listes[n][0].0, listes[n][1].0);
        let ni = n as isize;
        if iu == iv { // une boucle qui ne passait que par lui
            let u = &mut aretes[iu];
            (u.a, u.b, u.ferme) = (-1, -1, true);
            listes[n].clear();
            continue;
        }
        let pv = std::mem::take(&mut aretes[iv].pts);
        let (va, vb) = (aretes[iv].a, aretes[iv].b);
        let u = &mut aretes[iu];
        let (ua, ub) = (u.a, u.b);
        if ub != ni { u.pts.reverse(); }
        if va == ni { u.pts.extend_from_slice(&pv[1..]); } else { u.pts.extend(pv.iter().rev().skip(1)); }
        u.a = if ub == ni { ua } else { ub };
        u.b = if va == ni { vb } else { va };
        aretes[iv].mort = true;
        let (a, b) = (aretes[iu].a, aretes[iu].b);
        if a == b && a >= 0 && listes[a as usize].len() == 2 {
            let u = &mut aretes[iu];
            (u.a, u.b, u.ferme) = (-1, -1, true);
        }
        let mut touches: Vec<usize> = [ua, ub, va, vb].iter().filter(|x| **x >= 0).map(|x| *x as usize).collect();
        touches.sort_unstable();
        touches.dedup();
        for &m in &touches {
            if listes[m].len() == 2 { file.remove(&(listes[m][0], m)); }
            listes[m].retain(|(i, _)| *i != iu && *i != iv);
            for (x, debut) in aretes[iu].bouts() { if x == m { listes[m].push((iu, u8::from(!debut))); } }
            listes[m].sort_unstable();
            if listes[m].len() == 2 { file.insert((listes[m][0], m)); }
        }
    }
    aretes.retain(|a| !a.mort);
    aretes
}
/// Recoudre : deux bouts à moins de 1,5 e qui se prolongent (moins de 30°) sont reliés.
fn recoudre(noeuds: &mut Vec<Noeud>, mut aretes: Vec<Arete>, e: f64) -> Vec<Arete> {
    let deg = degres(noeuds.len(), &aretes);
    let mut bouts: Vec<(usize, Pt)> = Vec::new();
    for a in &aretes {
        for (n, debut) in a.bouts() { if deg[n] == 1 { bouts.push((n, depart(&a.pts, debut, 3.0 * e))); } }
    }
    let mut pris = vec![false; noeuds.len()];
    for &(un, udir) in &bouts {
        for &(vn, vdir) in &bouts {
            if pris[un] { break; }
            if un >= vn || pris[vn] { continue; }
            let (a, b) = (noeuds[un].pt(), noeuds[vn].pt());
            let d = hypot(b[0] - a[0], b[1] - a[1]);
            if d > 1.5 * e || d < 1e-9 { continue; }
            let ab = [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
            // la ligne sort de A vers -u.dir : elle doit filer vers B, et de B vers A
            if angle_entre([-udir[0], -udir[1]], ab) < 30.0 && angle_entre([-vdir[0], -vdir[1]], [-ab[0], -ab[1]]) < 30.0 {
                aretes.push(Arete::new(un as isize, vn as isize, vec![a, b]));
                pris[un] = true;
                pris[vn] = true;
            }
        }
    }
    // un bout qui finit à moins de 1,5 e d'une autre ligne, en allant vers elle (moins de 45°), la rejoint : un T.
    // Le cadre de chaque ligne écarte d'un coup celles qui sont trop loin.
    let marge = 1.5 * e + 1e-6;
    let mut cadres: Vec<Option<Boite>> = aretes.iter().map(|a| boite_points(&a.pts)).collect();
    for &(un, udir) in &bouts {
        if pris[un] { continue; }
        let (a, sortie) = (noeuds[un].pt(), [-udir[0], -udir[1]]);
        let ui = un as isize;
        let mut meilleur: Option<(usize, usize, Pt, f64)> = None;
        for (ai, ar) in aretes.iter().enumerate() {
            if ar.a == ui || ar.b == ui { continue; }
            if cadres[ai].is_some_and(|c| a[0] < c.x0 - marge || a[0] > c.x1 + marge || a[1] < c.y0 - marge || a[1] > c.y1 + marge) { continue; }
            for i in 1..ar.pts.len() {
                let (p, d) = projete(a, ar.pts[i - 1], ar.pts[i]);
                if d > 1.5 * e || meilleur.is_some_and(|m| d >= m.3) { continue; }
                if d > e / 2.0 && angle_entre(sortie, [(p[0] - a[0]) / d, (p[1] - a[1]) / d]) > 45.0 { continue; }
                meilleur = Some((ai, i, p, d));
            }
        }
        let Some((ai, i, p, _)) = meilleur else { continue };
        // la ligne touchée est coupée à cet endroit, qui devient un croisement (un anneau s'y ouvre et s'y referme)
        let n = noeuds.len() as isize;
        noeuds.push(Noeud::new(p));
        if aretes[ai].a < 0 {
            let ar = &mut aretes[ai];
            let mut pts = vec![p];
            pts.extend_from_slice(&ar.pts[i..(ar.pts.len() - 1).max(i)]);
            pts.extend_from_slice(&ar.pts[..i]);
            pts.push(p);
            (ar.a, ar.b, ar.ferme, ar.pts) = (n, n, false, pts);
        } else {
            let mut suite = vec![p];
            suite.extend_from_slice(&aretes[ai].pts[i..]);
            let b = aretes[ai].b;
            cadres.push(boite_points(&suite));
            aretes.push(Arete::new(n, b, suite));
            aretes[ai].pts.truncate(i);
            aretes[ai].pts.push(p);
            aretes[ai].b = n;
        }
        cadres[ai] = boite_points(&aretes[ai].pts);
        cadres.push(boite_points(&[a, p]));
        aretes.push(Arete::new(ui, n, vec![a, p]));
        pris[un] = true;
    }
    fondre(noeuds.len(), aretes)
}

/// Une suite d'arêtes tracée d'un geste : ses bouts, et les nœuds qu'elle traverse (pour y reposer les branches).
struct Chaine { pts: Vec<Pt>, ferme: bool, bouts: Vec<isize>, traverse: HashSet<isize>, lisse: Vec<Pt> }
/// Enchaîner : à chaque croisement, les branches qui se prolongent le mieux (moins de 30°, lu sur 3e) sont appariées ;
/// une longue ligne devient un seul trait à travers ses croisements.
fn enchainer(n_noeuds: usize, aretes: &[Arete], e: f64) -> Vec<Chaine> {
    // nœud → (arête, debut (vrai : l'arête part de ce nœud), direction)
    let mut bouts: Vec<Vec<(usize, bool, Pt)>> = vec![Vec::new(); n_noeuds];
    for (i, a) in aretes.iter().enumerate() {
        for (n, debut) in a.bouts() { bouts[n].push((i, debut, depart(&a.pts, debut, 3.0 * e))); }
    }
    let cle = |a: usize, debut: bool| 2 * a + usize::from(debut);
    let mut partenaire: Vec<Option<(usize, bool)>> = vec![None; 2 * aretes.len()];
    for liste in &bouts {
        let mut couples = Vec::new();
        for i in 0..liste.len() {
            for j in i + 1..liste.len() {
                if liste[i].0 == liste[j].0 { continue; }
                let ecart_angle = angle_entre(liste[i].2, [-liste[j].2[0], -liste[j].2[1]]);
                if ecart_angle < 30.0 { couples.push((ecart_angle, i, j)); }
            }
        }
        js::trier(&mut couples, |x, y| x.0 - y.0);
        let mut pris = vec![false; liste.len()];
        for (_, i, j) in couples {
            if pris[i] || pris[j] { continue; }
            pris[i] = true;
            pris[j] = true;
            partenaire[cle(liste[i].0, liste[i].1)] = Some((liste[j].0, liste[j].1));
            partenaire[cle(liste[j].0, liste[j].1)] = Some((liste[i].0, liste[i].1));
        }
    }
    // les chaînes : d'un bout sans partenaire, d'arête en arête par les partenaires
    let mut faite = vec![false; aretes.len()];
    let mut chaines: Vec<Chaine> = Vec::new();
    let suivre = |a0: usize, debut0: bool, faite: &mut [bool]| {
        let (mut pts, mut a, mut debut, mut ferme) = (Vec::new(), a0, debut0, false);
        let mut traverse = HashSet::new();
        loop {
            faite[a] = true;
            let saut = usize::from(!pts.is_empty());
            if debut { pts.extend(aretes[a].pts.iter().skip(saut)); } else { pts.extend(aretes[a].pts.iter().rev().skip(saut)); }
            let Some((sa, sd)) = partenaire[cle(a, !debut)] else { break };
            traverse.insert(if debut { aretes[a].b } else { aretes[a].a });
            if faite[sa] { ferme = sa == a0; break; }
            (a, debut) = (sa, sd);
        }
        let ferme = ferme || aretes[a0].ferme;
        let bouts = if ferme { Vec::new() } else { vec![if debut0 { aretes[a0].a } else { aretes[a0].b }, if debut { aretes[a].b } else { aretes[a].a }] };
        Chaine { pts, ferme, bouts, traverse, lisse: Vec::new() }
    };
    for a in 0..aretes.len() {
        if faite[a] { continue; }
        if aretes[a].ferme {
            faite[a] = true;
            chaines.push(Chaine { pts: aretes[a].pts.clone(), ferme: true, bouts: Vec::new(), traverse: HashSet::new(), lisse: Vec::new() });
            continue;
        }
        // départ d'un bout libre si possible, pour ne pas couper une chaîne en deux
        if partenaire[cle(a, true)].is_none() { chaines.push(suivre(a, true, &mut faite)); } else if partenaire[cle(a, false)].is_none() { chaines.push(suivre(a, false, &mut faite)); }
    }
    for a in 0..aretes.len() {
        if !faite[a] { chaines.push(suivre(a, true, &mut faite)); } // ce qui reste tourne en rond
    }
    chaines
}
/// Rééchantillonner à pas régulier.
fn reechantillonner(pts: &[Pt], pas: f64) -> Vec<Pt> {
    let mut r = vec![pts[0]];
    let mut reste = pas;
    for s in pts.windows(2) {
        let (mut a, b) = (s[0], s[1]);
        let mut d = dist(a, b);
        while d >= reste && d.is_finite() {
            let t = reste / d;
            let q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
            r.push(q);
            a = q;
            d -= reste;
            reste = pas;
        }
        reste -= d;
    }
    if dist(r[r.len() - 1], pts[pts.len() - 1]) > 1e-9 { r.push(pts[pts.len() - 1]); }
    r
}
/// Lisser un trait à l'échelle e : rééchantillonné (e/2), coupé à ses angles vifs (plus de 50° sur 2e), chaque morceau
/// lissé par une gaussienne d'écart-type e, ses bouts tenus. Une gaussienne resserre les courbes : on lisse aussi ce
/// qu'elle a ôté et on le rend (« deux fois », Tukey) ; une boucle fermée est lissée à 0,35 fois son rayon au plus.
fn lisser_trait(pts: Vec<Pt>, ferme: bool, mut e: f64) -> Vec<Pt> {
    if ferme { e = js::min(e, 0.35 * longueur_de(&pts) / (2.0 * PI)); }
    let pas = js::max(0.5, e / 2.0);
    let q = reechantillonner(&pts, pas);
    let n = q.len();
    if n < 5 { return pts; }
    let m = js::max(1.0, js::arrondi(2.0 * e / pas)) as usize;
    let virage = |i: usize| {
        let (a, c) = if ferme { (q[(i + n - 1).saturating_sub(m) % (n - 1)], q[(i + m) % (n - 1)]) } else { (q[i.saturating_sub(m)], q[(i + m).min(n - 1)]) };
        let b = q[i];
        let (u, v) = ([b[0] - a[0], b[1] - a[1]], [c[0] - b[0], c[1] - b[1]]);
        let norme = |w: Pt| { let l = hypot(w[0], w[1]); let l = if l == 0.0 || l.is_nan() { 1.0 } else { l }; [w[0] / l, w[1] / l] };
        angle_entre(norme(u), norme(v))
    };
    let mut fixe = vec![false; n];
    if !ferme { fixe[0] = true; fixe[n - 1] = true; }
    let angles: Vec<f64> = (0..n).map(|i| if ferme || (i > 0 && i < n - 1) { virage(i) } else { 0.0 }).collect();
    for i in 0..n {
        let d = i.saturating_sub(m);
        if angles[i] > 50.0 && angles[d..(i + m + 1).min(n)].iter().enumerate().all(|(k, v)| *v <= angles[i] || k == i - d) { fixe[i] = true; }
    }
    let sigma = e / pas;
    let rayon = (2.5 * sigma).ceil() as isize;
    let poids: Vec<f64> = (0..2 * rayon + 1).map(|k| { let x = (k - rayon) as f64; (-(x * x) / (2.0 * sigma * sigma)).exp() }).collect();
    let ni = n as isize;
    let lisse = |src: &[Pt]| -> Vec<Pt> {
        (0..ni).map(|i| {
            if fixe[i as usize] { return src[i as usize]; }
            // la gaussienne ne passe pas un point tenu
            let (mut sx, mut sy, mut sw) = (0.0, 0.0, 0.0);
            for k in -rayon..=rayon {
                let mut j = i + k;
                if ferme { j = j.rem_euclid(ni - 1); } else if j < 0 || j >= ni { continue; }
                let mut entre = if k > 0 { i + 1..(i + k).min(ni) } else { (i + k + 1).max(0)..i };
                if !fixe[j as usize] && entre.any(|f| fixe[f as usize]) { continue; }
                let p = poids[(k + rayon) as usize];
                sx += src[j as usize][0] * p;
                sy += src[j as usize][1] * p;
                sw += p;
            }
            [sx / sw, sy / sw]
        }).collect()
    };
    let une = lisse(&q);
    let ote: Vec<Pt> = q.iter().zip(&une).map(|(p, u)| [p[0] - u[0], p[1] - u[1]]).collect();
    let reste = lisse(&ote); // un point tenu : reste nul
    let mut sortie: Vec<Pt> = une.iter().zip(&reste).map(|(p, r)| [p[0] + r[0], p[1] + r[1]]).collect();
    if ferme { sortie[n - 1] = sortie[0]; }
    sortie
}
/// Recentrer : le squelette n'est pas toujours au milieu du trait. Chaque point va au milieu des deux bords de l'image,
/// cherchés le long de la normale ; il ne bouge pas s'il est un bout ou un nœud (garde), s'il manque un bord, si le trait
/// y est deux fois plus épais ou plus fin que e, ou si le décalage passe e / 4.
fn recentrer(pts: &[Pt], ferme: bool, img: &Gris, seuil: f64, e: f64, garde: impl Fn(Pt) -> bool) -> Vec<Pt> {
    let (w, h, gris, n) = (img.w as f64, img.h as f64, &img.gris, pts.len());
    let val = |x: f64, y: f64| -> f64 {
        if x < 0.0 || y < 0.0 || x > w || y > h { return 255.0; }
        let (fx, fy) = (borner(x - 0.5, [0.0, w - 1.0]), borner(y - 0.5, [0.0, h - 1.0]));
        let (x0, y0) = (fx.floor(), fy.floor());
        let (x1, y1) = (js::min(w - 1.0, x0 + 1.0), js::min(h - 1.0, y0 + 1.0));
        let (ax, ay) = (fx - x0, fy - y0);
        let g = |x: f64, y: f64| gris.get(y as usize * img.w + x as usize).map_or(f64::NAN, |v| f64::from(*v));
        (g(x0, y0) * (1.0 - ax) + g(x1, y0) * ax) * (1.0 - ay) + (g(x0, y1) * (1.0 - ax) + g(x1, y1) * ax) * ay
    };
    // la distance au bord le long de d depuis p : où le gris repasse le seuil (interpolé), au plus 1,5 e ; infinie sinon
    let bord = |p: Pt, d: Pt| {
        let mut avant = val(p[0], p[1]);
        let mut s = 0.25;
        while s <= 1.5 * e {
            let v = val(p[0] + d[0] * s, p[1] + d[1] * s);
            if v >= seuil {
                let pente = v - avant;
                return s - 0.25 + 0.25 * (seuil - avant) / (if pente == 0.0 || pente.is_nan() { 1.0 } else { pente });
            }
            avant = v;
            s += 0.25;
        }
        f64::INFINITY
    };
    pts.iter().enumerate().map(|(i, &p)| {
        if n < 2 || (!ferme && (i == 0 || i == n - 1)) || garde(p) || val(p[0], p[1]) >= seuil { return p; }
        let (a, b) = if ferme { (pts[(i + n - 1).saturating_sub(2) % (n - 1)], pts[(i + 2) % (n - 1)]) } else { (pts[i.saturating_sub(2)], pts[(i + 2).min(n - 1)]) };
        let l = dist(a, b);
        if l == 0.0 || l.is_nan() { return p; }
        let nrm = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
        let (plus, moins) = (bord(p, nrm), bord(p, [-nrm[0], -nrm[1]]));
        let (largeur, d) = (plus + moins, (plus - moins) / 2.0);
        if !(largeur > e / 2.0 && largeur < 2.0 * e) || d.abs() > e / 4.0 { return p; }
        [p[0] + nrm[0] * d, p[1] + nrm[1] * d]
    }).collect()
}
/// Une courbe de Hermite de a (direction ta) à b (direction tb), sans ses bouts : un pont lisse au-dessus d'un croisement.
fn pont(a: Pt, ta: Pt, b: Pt, tb: Pt) -> impl Iterator<Item = Pt> {
    let l = dist(a, b);
    (1..8).map(move |k| {
        let t = f64::from(k) / 8.0;
        let (h00, h10) = (2.0 * (t * t * t) - 3.0 * t * t + 1.0, t * t * t - 2.0 * t * t + t);
        let (h01, h11) = (3.0 * t * t - 2.0 * (t * t * t), t * t * t - t * t);
        [h00 * a[0] + h10 * l * ta[0] + h01 * b[0] + h11 * l * tb[0], h00 * a[1] + h10 * l * ta[1] + h01 * b[1] + h11 * l * tb[1]]
    })
}
/// Près d'un nœud (croisement, T), le milieu des traits se tord sur environ une épaisseur e, plus l'étendue du nœud. Une
/// ligne qui traverse le nœud y est remplacée, de r avant à r après, par un pont de Hermite qui garde sa direction ; une
/// ligne qui s'y arrête finit droit sur lui. r : rayon_de(p) (0 : pas un nœud), au plus la moitié de la distance au nœud
/// voisin. Une boucle est d'abord tournée pour commencer loin de ses nœuds.
fn redresser(pts: Vec<Pt>, ferme: bool, rayon_de: impl Fn(Pt) -> f64, e: f64) -> Vec<Pt> {
    let mut tournee = Vec::new();
    if ferme {
        let n = pts.len() - 1;
        let ou: Vec<usize> = (0..n).filter(|&i| rayon_de(pts[i]) > 0.0).collect();
        if ou.is_empty() { return pts; }
        let (mut d, mut ecart_max) = (None, 1);
        for (k, &i) in ou.iter().enumerate() {
            let suivant = if k + 1 < ou.len() { ou[k + 1] } else { ou[0] + n };
            let g = suivant - i;
            if g > ecart_max { (ecart_max, d) = (g, Some((i + (g >> 1)) % n)); }
        }
        let Some(d) = d else { return pts }; // des nœuds partout : rien à redresser sans risque
        tournee.extend_from_slice(&pts[d..n]);
        tournee.extend_from_slice(&pts[..d]);
        tournee.push(tournee[0]);
    }
    let p: &[Pt] = if ferme { &tournee } else { &pts };
    let n = p.len();
    let mut lg = vec![0.0f64];
    for i in 1..n { lg.push(lg[i - 1] + dist(p[i - 1], p[i])); }
    let noeuds: Vec<(usize, f64)> = (0..n).filter_map(|i| { let r = rayon_de(p[i]); (r > 0.0 && !(ferme && (i == 0 || i == n - 1))).then_some((i, r)) }).collect();
    if noeuds.is_empty() { return pts; }
    let point = |s: f64| {
        let i = 1 + lg[1..n - 1].partition_point(|x| *x < s);
        point_a([p[i - 1], p[i]].into_iter(), s - lg[i - 1])
    };
    let mut sortie: Vec<Pt> = Vec::new();
    let (mut s, mut i) = (0.0, 0);
    // une boucle : le voisin d'avant le premier est le dernier
    let (tour, premier, dernier) = (lg[n - 1], lg[noeuds[0].0], lg[noeuds[noeuds.len() - 1].0]);
    for (k, &(j, r)) in noeuds.iter().enumerate() {
        let avant = if k > 0 { (lg[j] - lg[noeuds[k - 1].0]) / 2.0 } else if ferme { js::min(lg[j], (premier + tour - dernier) / 2.0) } else { lg[j] };
        let apres = if k + 1 < noeuds.len() { (lg[noeuds[k + 1].0] - lg[j]) / 2.0 } else if ferme { js::min(tour - lg[j], (premier + tour - dernier) / 2.0) } else { tour - lg[j] };
        let (a, b) = (lg[j] - js::min(r, avant), lg[j] + js::min(r, apres));
        while i < n && lg[i] < a { if lg[i] >= s { sortie.push(p[i]); } i += 1; }
        let (pa, pb) = (point(a), point(b));
        sortie.push(pa);
        // une traversée assez longue de chaque côté : un pont qui garde les directions ; sinon (un bout), droit
        if j > 0 && j < n - 1 && a - e / 2.0 >= 0.0 && b + e / 2.0 <= lg[n - 1] {
            sortie.extend(pont(pa, vers(point(js::max(0.0, a - e)), pa), pb, vers(pb, point(js::min(lg[n - 1], b + e)))));
        }
        sortie.push(pb);
        while i < n && lg[i] <= b { i += 1; }
        s = b;
    }
    sortie.extend_from_slice(&p[i.min(n)..]);
    let mut net: Vec<Pt> = (0..sortie.len()).filter(|&k| k == 0 || dist(sortie[k], sortie[k - 1]) > 1e-9).map(|k| sortie[k]).collect();
    if ferme { let k = net.len() - 1; net[k] = net[0]; }
    net
}
/// Le milieu des traits d'une image (px), net et d'un seul geste. k : mm par pixel. lissage (0 : aucun ; 50 : une
/// gaussienne de largeur e ; 100 : deux fois plus doux), barbes : retirées, precision (mm sur la feuille).
pub fn traits_au_milieu(img: &Gris, seuil: f64, k: f64, lissage: f64, barbes: bool, precision: f64) -> Res<Vec<Trait>> {
    let (w, h) = (img.w, img.h);
    let mut m = masque_encre(img, seuil);
    let e0 = epaisseur_de(&amincir(&m, w, h), w, &distances(&m, w, h));
    if e0 == 0.0 || e0.is_nan() { return Ok(Vec::new()); }
    let e = js::max(2.0, e0);
    // 1. nettoyer : trous blancs plus petits que e × e bouchés, taches plus petites que e × e / 4 ôtées
    let (etiquette, surfaces, bord) = composantes(&m, w, h, 0, false);
    for (x, &c) in m.iter_mut().zip(&etiquette) { if c >= 0 && !bord[c as usize] && surfaces[c as usize] < e * e { *x = 1; } }
    let (etiquette, surfaces, _) = composantes(&m, w, h, 1, true);
    for (x, &c) in m.iter_mut().zip(&etiquette) { if c >= 0 && surfaces[c as usize] < e * e / 4.0 { *x = 0; } }
    // bord adouci (fermeture puis ouverture d'un pixel) : seulement si les traits passent 6 px, sinon ils casseraient
    if e >= 6.0 { m = morpho(&morpho(&morpho(&morpho(&m, w, h, true), w, h, false), w, h, false), w, h, true); }
    let dist2 = distances(&m, w, h);
    let mut fin = amincir(&m, w, h);
    let demi = epaisseur_de(&fin, w, &dist2) / 2.0;
    let demi = if demi == 0.0 || demi.is_nan() { e / 2.0 } else { demi };
    // 2. zones pleines : là où la demi-largeur passe 3 fois celle des traits, sur plus de e × e : tracées par leur tour
    let coeur: Vec<u8> = dist2.iter().map(|d| u8::from(f64::from(*d) > 3.0 * demi)).collect();
    let (etiquette, surfaces, _) = composantes(&coeur, w, h, 1, true);
    let mut zones: Option<Vec<u8>> = None;
    if surfaces.iter().any(|s| *s >= e * e) {
        // 0 sur les grands cœurs : la distance au cœur le plus proche
        let hors: Vec<u8> = etiquette.iter().map(|&c| u8::from(!(c >= 0 && surfaces[c as usize] >= e * e))).collect();
        let loin = distances(&hors, w, h);
        let mut z = vec![0u8; m.len()];
        for i in 0..m.len() {
            if m[i] != 0 && f64::from(loin[i]) <= 3.0 * demi + 1.0 { z[i] = 1; m[i] = 0; }
        }
        zones = Some(z);
        fin = amincir(&m, w, h);
    }
    // 3. amincir, graphe, ranger, recoudre, enchaîner, lisser
    let demi_largeur = |n: &Noeud| {
        let x = js::min(w as f64 - 1.0, js::max(0.0, n.x.floor())) as usize;
        let y = js::min(h as f64 - 1.0, js::max(0.0, n.y.floor())) as usize;
        match dist2.get(y * w + x).map(|d| f64::from(*d)) { Some(d) if d != 0.0 && !d.is_nan() => d, _ => demi }
    };
    let (mut noeuds, aretes) = graphe(&fin, e);
    let aretes = ranger(&mut noeuds, aretes, e, demi_largeur, barbes);
    let aretes = recoudre(&mut noeuds, aretes, e);
    let tol = js::max(0.2, precision / k);
    let force = borner(lissage, fichier::borne("lissage")) / 50.0;
    let mut chaines = enchainer(noeuds.len(), &aretes, e);
    // les nœuds de trois branches ou plus, par leur place (les chaînes passent exactement par elle)
    let deg = degres(noeuds.len(), &aretes);
    let cle = |p: Pt| ((p[0] + 0.0).to_bits(), (p[1] + 0.0).to_bits());
    let mut rayons: HashMap<(u64, u64), f64> = HashMap::new();
    let mut vus = vec![false; noeuds.len()];
    for a in &aretes {
        for (n, _) in a.bouts() {
            if !vus[n] && deg[n] >= 3 { rayons.insert(cle(noeuds[n].pt()), e + noeuds[n].etendue); }
            vus[n] = true;
        }
    }
    let rayon_de = |p: Pt| rayons.get(&cle(p)).copied().unwrap_or(0.0);
    for c in &mut chaines {
        c.lisse = if force > 0.0 {
            let droit = redresser(recentrer(&c.pts, c.ferme, img, seuil, e, |p| rayon_de(p) > 0.0), c.ferme, rayon_de, e);
            lisser_trait(droit, c.ferme, e * force)
        } else {
            c.pts.clone()
        };
    }
    // une branche qui s'arrête à un croisement que traverse une autre ligne : son bout est reposé sur cette ligne lissée
    let mut traversent: HashMap<isize, Vec<usize>> = HashMap::new();
    for (i, c) in chaines.iter().enumerate() {
        for &n in &c.traverse { traversent.entry(n).or_default().push(i); }
    }
    for ci in 0..chaines.len() {
        for cote in 0..chaines[ci].bouts.len() {
            let n = chaines[ci].bouts[cote];
            if n < 0 { continue; }
            let c = &chaines[ci].lisse;
            let i = if cote > 0 { c.len() - 1 } else { 0 };
            let a = c[i];
            let (mut meilleur, mut d) = (None, f64::INFINITY);
            for &oi in traversent.get(&n).map_or(&[][..], Vec::as_slice) {
                if oi == ci { continue; }
                for s in chaines[oi].lisse.windows(2) {
                    let (p, dd) = projete(a, s[0], s[1]);
                    if dd < d { (d, meilleur) = (dd, Some(p)); }
                }
            }
            let Some(cible) = meilleur else { continue };
            if d >= e { continue; }
            // le décalage, entier au bout, s'éteint sur 2 e : la branche arrive en douceur
            let delta = [cible[0] - a[0], cible[1] - a[1]];
            let pas: isize = if cote > 0 { -1 } else { 1 };
            let l = &mut chaines[ci].lisse;
            let (mut j, mut s) = (i as isize, 0.0);
            while j >= 0 && (j as usize) < l.len() && s < 2.0 * e {
                let u = j as usize;
                if u != i { let v = (j - pas) as usize; s += hypot(l[u][0] - l[v][0], l[u][1] - l[v][1]); }
                let f = js::max(0.0, 1.0 - s / (2.0 * e));
                l[u] = [l[u][0] + delta[0] * f, l[u][1] + delta[1] * f];
                j += pas;
            }
        }
    }
    let mut traits = Vec::new();
    let mut points = 0;
    for c in &chaines {
        let net = simplifier(&c.lisse, tol);
        if longueur_de(&net) < js::max(2.0, e / 2.0) { continue; }
        points += net.len();
        let ferme = c.ferme && net.len() > 2;
        traits.push(Trait::new(net, ferme));
        if traits.len() > TRAITS_MAX { return Err(Erreur::Limite("traits")); }
        if points > POINTS_MAX { return Err(Erreur::Limite("points")); }
    }
    if let Some(z) = zones {
        let plein: Vec<u8> = z.iter().map(|v| if *v != 0 { 0 } else { 255 }).collect();
        for t in contours(&plein, w, h, 128.0, 1.0, 0.5)? {
            traits.push(t);
            if traits.len() > TRAITS_MAX { return Err(Erreur::Limite("traits")); }
        }
    }
    Ok(traits)
}

/* ---------- La forme d'une image ---------- */
/// Une photo (beaucoup de tons) ? Un dessin n'a de demi-teintes qu'au bord de ses traits ; une photo en a de grandes plages
/// unies (les 8 voisins à moins de 24 niveaux), et de nombreux tons : plus de 15 % de l'image en demi-teintes unies (gris
/// 30 à 200), sur 6 tranches de 10 niveaux au moins.
fn est_photo(img: &Gris) -> bool {
    let (w, h, gris) = (img.w, img.h, &img.gris);
    let pas = if w * h > 400_000 { 2 } else { 1 };
    let mut tranches = [0.0f64; 26];
    let (mut unis, mut vus) = (0.0, 0.0);
    for y in (1..h.saturating_sub(1)).step_by(pas) {
        for x in (1..w.saturating_sub(1)).step_by(pas) {
            let i = y * w + x;
            let v = gris[i];
            vus += 1.0;
            if !(30..=200).contains(&v) { continue; }
            let (mut bas, mut haut) = (v, v);
            for j in [i - w - 1, i - w, i - w + 1, i - 1, i + 1, i + w - 1, i + w, i + w + 1] {
                bas = bas.min(gris[j]);
                haut = haut.max(gris[j]);
            }
            if haut - bas <= 24 { unis += 1.0; tranches[usize::from(v / 10)] += 1.0; }
        }
    }
    unis > 0.15 * vus && tranches.iter().filter(|c| **c > 0.01 * unis).count() >= 6
}
/// La façon de tracer une image, choisie d'après l'épaisseur moyenne de son encre (surface ÷ longueur du milieu) : un
/// dessin au trait (3 mm au plus à la taille d'origine) est tracé par son milieu, des formes pleines par leur tour ; une
/// photo, en hachures croisées.
pub fn mode_auto(img: &Gris, seuil: f64) -> &'static str {
    if est_photo(img) { return "croisees"; }
    let encre = img.gris.iter().filter(|v| f64::from(**v) < seuil).count() as f64;
    let milieu: f64 = squelette(img, seuil).0.iter().map(|v| f64::from(*v)).sum();
    if milieu == 0.0 { return "contours"; }
    let epaisseur = encre / milieu * PHOTO_COTE / img.w.max(img.h) as f64;
    if epaisseur <= 3.0 { "trait" } else { "contours" }
}

/// La forme d'une image : ses traits (mm, centrés, y vers le haut), le mode retenu, et pour plusieurs couches leurs
/// couleurs et leur détail.
struct Photo { forme: Forme, mode: Val, couches: Option<(Vec<Val>, Vec<Val>)> }
impl From<Photo> for Val {
    fn from(p: Photo) -> Val {
        let mut v = objet! { ..Val::from(p.forme), "mode" => p.mode };
        if let Some((couleurs, couches)) = p.couches {
            v.poser("couleurs", couleurs);
            v.poser("couches", couches);
        }
        v
    }
}
/// `v[k]`, ou `d` s'il n'y est pas.
fn ou(v: &Val, k: &str, d: impl Into<Val>) -> Val {
    let x = v.champ(k);
    if x.indefini() { d.into() } else { x.clone() }
}
fn forme_photo(img: &Val, reglages: &Val, echelle: f64, prof: u32) -> Res<Photo> {
    let mode = ou(reglages, "mode", "auto");
    let (larg, haut) = (js::nombre(img.champ("w")), js::nombre(img.champ("h")));
    if !(larg > 0.0 && haut > 0.0) { return Ok(Photo { forme: Forme::default(), mode, couches: None }); }
    if matches!(mode.texte(), Some("couleurs" | "cmjn")) || img.champ("couches").longueur() > 0 {
        // une couche qui se redemande en couleurs sans fin : un refus, pas une pile pleine
        if prof > 3 { return Err(Erreur::message("couches sans fin")); }
        return forme_couches(img, reglages, echelle, prof);
    }
    let gris = if js::vrai(img.champ("rgba")) && !js::vrai(img.champ("gris")) { couleurs::gris(img) } else { Gris::from(img) };
    let gris = cadree(gris)?;
    let k = PHOTO_COTE / js::max(larg, haut); // mm par pixel, avant l'échelle
    let s = borner(js::nombre_ou(&ou(reglages, "seuil", 128.0), 128.0), [1.0, 255.0]);
    let retenu = if mode.texte() == Some("auto") { Val::from(mode_auto(&gris, s)) } else { mode };
    let kf = k * plafond_echelle(echelle);
    let lissage = js::nombre(&ou(reglages, "lissage", fichier::origine("lissage")));
    let precision = borner(js::nombre_ou(&ou(reglages, "precision", fichier::origine("precision")), fichier::origine("precision")), fichier::borne("precision"));
    let nom = retenu.texte().unwrap_or("");
    let autre = !["trait", "contours", "hachures"].contains(&nom) && modes::reglages_de(nom).is_some();
    let mut traits = if autre {
        modes::tracer(nom, &gris, reglages, k, echelle)?
    } else if nom == "hachures" {
        let ecart = borner(js::nombre_ou(&ou(reglages, "ecart", 1.0), 1.0), [0.3, 10.0]);
        let angle = js::nombre_ou(&ou(reglages, "angleHachures", 45.0), 0.0);
        hachures(&gris.gris, gris.w, gris.h, s, js::max(0.5, ecart / echelle / k), angle)?
    } else if nom == "trait" {
        let barbes = js::vrai(&ou(reglages, "barbes", true));
        traits_au_milieu(&gris, s, kf, lissage, barbes, precision)?
    } else {
        contours(&gris.gris, gris.w, gris.h, s, borner(lissage, fichier::borne("lissage")) / 50.0, precision / kf)?
    };
    for p in traits.iter_mut().flat_map(|t| t.points.iter_mut()) { *p = [p[0] * k, p[1] * k]; }
    let cadre = Boite { x0: 0.0, y0: 0.0, x1: larg * k, y1: haut * k };
    Ok(Photo { forme: centrer(traits, true, Some(cadre)), mode: retenu, couches: None })
}
/// Une couche à tracer : sa couleur (ou Null), ses tons, sa taille, sa part de l'image, ses réglages d'office.
struct ACouche { couleur: Val, gris: Rc<Vec<u8>>, w: f64, h: f64, part: f64, defaut: Val }
/// Une image en plusieurs couches, chacune tracée à part, ses traits marqués de sa couleur (« couleurs », « cmjn », ou les
/// couches de l'image). reglages.couches[couleur] : les réglages propres d'une couche ; reglages.fusion : deux couches
/// tracées comme une seule.
fn forme_couches(img: &Val, r: &Val, echelle: f64, prof: u32) -> Res<Photo> {
    let (larg, haut) = (js::nombre(img.champ("w")), js::nombre(img.champ("h")));
    let k = PHOTO_COTE / js::max(larg, haut);
    let n = js::max(0.0, larg * haut);
    let mode = r.champ("mode");
    let (cmjn, separe) = (mode.texte() == Some("cmjn"), mode.texte() == Some("couleurs"));
    let propres = cmjn || separe;
    let part = |g: &[u8]| g.iter().take(n as usize).filter(|v| **v < 128).count() as f64 / n;
    if propres && !(larg * haut <= PIXELS_MAX as f64) { return Err(Erreur::message("image trop grande")); }
    let de_couche = |c: couleurs::Couche, defaut: Val, w: f64, h: f64| ACouche { couleur: c.hex.into(), gris: c.img.gris, w, h, part: c.part, defaut };
    let mut couches: Vec<ACouche> = if cmjn {
        couleurs::cmjn(img).into_iter().map(|c| {
            let defaut = objet! { "mode" => "croisees", "directions" => 1.0, "angleHachures" => c.angle };
            de_couche(c, defaut, larg, haut)
        }).collect()
    } else if separe {
        let voulu = r.champ("nbCouleurs");
        let voulu = if voulu.absent() { Val::from("auto") } else { voulu.clone() };
        couleurs::separer(img, &voulu, r.champ("papier").booleen() != Some(false)).into_iter().map(|c| {
            let (w, h) = (c.img.w as f64, c.img.h as f64);
            de_couche(c, objet! { "mode" => "auto" }, w, h)
        }).collect()
    } else {
        img.champ("couches").elements().iter().map(|c| {
            let couleur = c.champ("couleur");
            let gris = c.champ("gris").octets().cloned().unwrap_or_default();
            ACouche { couleur: if couleur.absent() { Val::Nul } else { couleur.clone() }, part: part(&gris), gris, w: larg, h: haut, defaut: objet! {} }
        }).collect()
    };
    for (de, vers) in r.champ("fusion").champs() {
        let a = couches.iter().position(|c| js::chaine(&c.couleur) == de.as_ref());
        let b = couches.iter().position(|c| vers.texte() == Some(js::chaine(&c.couleur).as_str()));
        let (Some(a), Some(b)) = (a, b) else { continue };
        if a == b { continue; }
        let mut g = couches[b].gris.to_vec();
        for (x, y) in g.iter_mut().zip(couches[a].gris.iter()) { *x = (*x).min(*y); }
        couches[b].part += couches[a].part;
        couches[b].gris = Rc::new(g);
        couches.remove(a);
    }
    let mut traits: Vec<Trait> = Vec::new();
    let mut faites: Vec<(Val, f64, Val)> = Vec::new();
    let propre_de = r.champ("couches");
    for c in couches {
        let propre = propre_de.champ(&js::chaine(&c.couleur));
        if js::vrai(propre.champ("ignorer")) { faites.push((c.couleur, c.part, Val::Nul)); continue; }
        // une couche CMJN dit la quantité d'encre : ses tons ne sont pas étirés (encre)
        let w = if c.w != 0.0 && !c.w.is_nan() { c.w } else { larg };
        let h = if c.h != 0.0 && !c.h.is_nan() { c.h } else { haut };
        let couche = objet! { "w" => w, "h" => h, "gris" => Val::Octets(c.gris), "encre" => cmjn };
        let mut rc = if propres { objet! { "seuil" => 128.0, "precision" => r.champ("precision").clone() } } else if r.est_objet() { r.clone() } else { objet! {} };
        for (k, x) in c.defaut.champs().iter().chain(propre.champs()) { rc.poser(k.clone(), x.clone()); }
        // une couche de couleur, la règle de modeAuto : faite de traits fins (un cerne), au Trait ; en aplats, son tour et
        // des hachures (la couleur se voit)
        if rc.champ("mode").texte() == Some("auto") && separe {
            let s = borner(js::nombre_ou(rc.champ("seuil"), 128.0), [1.0, 255.0]);
            let m = if mode_auto(&cadree(Gris::from(&couche))?, s) == "trait" { "trait" } else { "contourHachures" };
            rc.poser("mode", m);
        }
        let f = forme_photo(&couche, &rc, echelle, prof + 1)?;
        for mut t in f.forme.traits {
            if js::vrai(&c.couleur) { t.couleur = Some(js::chaine(&c.couleur)); }
            traits.push(t);
        }
        faites.push((c.couleur, c.part, f.mode));
        // bien au-delà des limites : inutile de tracer les couches qui restent
        if traits.len() > 4 * TRAITS_MAX { break; }
    }
    verifier_limites(&traits)?;
    let mut noms: Vec<&Val> = Vec::new();
    for (_, _, m) in faites.iter().filter(|f| js::vrai(&f.2)) {
        if !noms.iter().any(|x| js::chaine(x) == js::chaine(m)) { noms.push(m); }
    }
    let retenu = if propres || mode.texte() != Some("auto") { mode.clone() } else if noms.len() == 1 { noms[0].clone() } else { Val::from("auto") };
    let couleurs = faites.iter().filter(|f| js::vrai(&f.2) && js::vrai(&f.0)).map(|f| f.0.clone()).collect();
    let detail = faites.into_iter().map(|(couleur, part, mode)| objet! { "couleur" => couleur, "part" => part, "mode" => mode }).collect();
    Ok(Photo { forme: Forme { traits, l: larg * k, h: haut * k }, mode: retenu, couches: Some((couleurs, detail)) })
}

/* ---------- Ce que la page appelle : ces fonctions sont aussi dans StyloGeo ---------- */
pub const FONCTIONS: &[&str] = &["contours", "lisser", "simplifier", "hachures", "distances", "seuilAuto", "boiteEncre", "squelette", "modeAuto", "epaisseurTraits",
    "traitsAuMilieu", "formePhoto"];
pub fn appeler(f: &str, a: &[Val]) -> Res {
    let n = |i: usize, d: f64| { let v = arg(a, i); if v.indefini() { d } else { js::nombre(v) } };
    let image = || cadree(Gris::from(arg(a, 0)));
    Ok(match f {
        "contours" => match arg(a, 0).champ("gris") {
            Val::F32(g) => {
                let (w, h) = (js::nombre(arg(a, 0).champ("w")) as usize, js::nombre(arg(a, 0).champ("h")) as usize);
                if w.checked_mul(h) != Some(g.len()) { return Err(Erreur::message("image : taille et pixels ne vont pas ensemble")); }
                contours(g, w, h, n(1, f64::NAN), n(2, 1.0), n(3, 0.5))?.into()
            }
            _ => { let g = image()?; contours(&g.gris, g.w, g.h, n(1, f64::NAN), n(2, 1.0), n(3, 0.5))?.into() }
        },
        "lisser" => lisser(&arg(a, 0).paires(), js::vrai(arg(a, 1)), n(2, 2.0) as i64).into(),
        "simplifier" => simplifier(&arg(a, 0).paires(), n(1, f64::NAN)).into(),
        "hachures" => { let g = image()?; hachures(&g.gris, g.w, g.h, n(1, f64::NAN), n(2, f64::NAN), n(3, f64::NAN))?.into() }
        "distances" => {
            let m = arg(a, 0).octets().map_or(&[][..], |o| o.as_slice());
            let (w, h) = (n(1, 0.0) as usize, n(2, 0.0) as usize);
            if w.checked_mul(h) != Some(m.len()) { return Err(Erreur::message("image : taille et pixels ne vont pas ensemble")); }
            distances(m, w, h).into()
        }
        "seuilAuto" => {
            let mut histo = [0.0; 256];
            let total = if let Some(o) = arg(a, 0).octets() {
                for v in o.iter() { histo[usize::from(*v)] += 1.0; }
                o.len()
            } else {
                let l = arg(a, 0).nombres();
                for v in &l { if (0.0..256.0).contains(v) && v.fract() == 0.0 { histo[*v as usize] += 1.0; } }
                l.len()
            };
            seuil_auto(&histo, total).into()
        }
        "boiteEncre" => {
            let img = arg(a, 0);
            boite_encre(img.champ("gris").octets().map_or(&[], |o| o.as_slice()), js::nombre(img.champ("w")), js::nombre(img.champ("h")), n(1, f64::NAN), n(2, 2.0))
        }
        "squelette" => { let (b, l) = squelette(&image()?, n(1, f64::NAN)); objet! { "b" => b, "W" => l } }
        "modeAuto" => mode_auto(&image()?, n(1, f64::NAN)).into(),
        "epaisseurTraits" => epaisseur_traits(&image()?, n(1, f64::NAN)).into(),
        "traitsAuMilieu" => {
            let o = arg(a, 3);
            let lissage = js::nombre(&ou(o, "lissage", fichier::origine("lissage")));
            traits_au_milieu(&image()?, n(1, f64::NAN), n(2, 0.1), lissage, js::vrai(&ou(o, "barbes", true)), js::nombre(&ou(o, "precision", fichier::origine("precision"))))?.into()
        }
        "formePhoto" => forme_photo(arg(a, 0), arg(a, 1), n(2, 1.0), 0)?.into(),
        _ => unreachable!(),
    })
}
