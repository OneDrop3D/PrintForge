//! Les façons de tracer une image (StyloModes) : hachures croisées, spirale, pointillisme…
//! Une image de l'appelant est en pixels (x vers la droite, y vers le bas, pixels à leur centre en +0,5).
// `!(a > b)` garde le sens voulu avec NaN ; les boucles à indice suivent la référence
#![allow(clippy::neg_cmp_op_on_partial_ord, clippy::needless_range_loop, clippy::nonminimal_bool)]
use crate::erreur::{Erreur, Res};
use crate::geo::{trier, PHOTO_COTE, POINTS_MAX, TRAITS_MAX};
use crate::js::{self, borner, hypot};
use crate::types::{Gris, Trait};
use crate::valeur::{Pt, Val};
use crate::{arg, couleurs, fichier, image, json};
use std::collections::BTreeMap;
use std::f64::consts::PI;

thread_local! {
    static SCHEMAS: Val = json::donnees(include_str!("donnees/modes.json"));
}
// les id des réglages des modes, pour les rendre sans les copier
const IDS: [&str; 14] = ["seuil", "lissage", "barbes", "ecart", "angleHachures", "ton", "ecartTons", "directions", "ecartVagues", "amplitude", "onde", "points", "taille", "niveaux"];
/// moins sombre que cela : le papier, où le stylo ne passe pas
const PAPIER: f64 = 0.03;

fn longueur(pts: &[Pt]) -> f64 {
    pts.windows(2).fold(0.0, |a, s| a + hypot(s[1][0] - s[0][0], s[1][1] - s[0][1]))
}
fn trop_de_traits(n: usize) -> Res<()> {
    if n > TRAITS_MAX { return Err(Erreur::Limite("traits")); }
    Ok(())
}
fn verifier(traits: Vec<Trait>) -> Res<Vec<Trait>> {
    trop_de_traits(traits.len())?;
    if traits.iter().map(|t| t.points.len()).sum::<usize>() > POINTS_MAX { return Err(Erreur::Limite("points")); }
    Ok(traits)
}
/// Une réglette absurde (échelle démesurée) : un refus, là où le calcul ne finirait pas.
fn borne_calcul(n: f64, max: f64, limite: &'static str) -> Res<()> {
    if n > max { return Err(Erreur::Limite(limite)); }
    Ok(())
}

/* ---------- Les tons d'une photo ---------- */
/// Le sombre de chaque pixel, de 0 (papier) à 1 (noir) : niveaux étirés (le 1 % le plus sombre devient noir, le 1 % le
/// plus clair blanc ; pas pour une image d'encre), « ton » (−100 → 100), adouci (deux flous de rayon r px).
fn tons(img: &Gris, ton: f64, r: f64) -> Vec<f32> {
    let n = (img.w * img.h) as f64;
    let mut histo = [0.0f64; 256];
    for v in img.gris.iter() { histo[usize::from(*v)] += 1.0; }
    let (mut bas, mut haut) = (0usize, 255usize);
    let mut c = histo[0];
    while bas < 255 && c <= 0.01 * n { bas += 1; c += histo[bas]; }
    let mut c = histo[255];
    while haut > 0 && c <= 0.01 * n { haut -= 1; c += histo[haut]; }
    // presque unie, ou de l'encre : rien à étirer
    if (haut as f64 - bas as f64) < 16.0 || img.encre { (bas, haut) = (0, 255); }
    let gamma = 2f64.powf(-ton / 50.0);
    let table: [f32; 256] = std::array::from_fn(|v| borner((haut as f64 - v as f64) / (haut as f64 - bas as f64), [0.0, 1.0]).powf(gamma) as f32);
    let mut t: Vec<f32> = img.gris.iter().map(|v| table[usize::from(*v)]).collect();
    if r >= 1.0 {
        // shortcut: un rayon démesuré (échelle infime) est borné, il ne change plus rien au-delà de l'image
        let r = js::min(r, 100_000.0) as isize;
        t = flou(&flou(&t, img.w, img.h, r), img.w, img.h, r);
    }
    t
}
/// Flou en boîte de rayon r, ligne puis colonne (les bords prolongés).
fn flou(t: &[f32], w: usize, h: usize, r: isize) -> Vec<f32> {
    let mut a = vec![0.0f32; w * h];
    let mut b = vec![0.0f32; w * h];
    if w == 0 || h == 0 { return b; }
    let k = (2 * r + 1) as f64;
    let (wi, hi, ru) = (w as isize, h as isize, r as usize);
    for y in 0..h {
        let o = y * w;
        let mut s = 0.0f64;
        for x in -r..=r { s += f64::from(t[o + x.clamp(0, wi - 1) as usize]); }
        for x in 0..w {
            a[o + x] = (s / k) as f32;
            s += f64::from(t[o + (w - 1).min(x + ru + 1)]) - f64::from(t[o + x.saturating_sub(ru)]);
        }
    }
    // les colonnes toutes ensemble, ligne après ligne : les mêmes sommes, sans sauter dans la mémoire
    let mut s = vec![0.0f64; w];
    for y in -r..=r {
        let o = y.clamp(0, hi - 1) as usize * w;
        for x in 0..w { s[x] += f64::from(a[o + x]); }
    }
    for y in 0..h {
        let (plus, moins) = ((h - 1).min(y + ru + 1) * w, y.saturating_sub(ru) * w);
        for x in 0..w {
            b[y * w + x] = (s[x] / k) as f32;
            s[x] += f64::from(a[plus + x]) - f64::from(a[moins + x]);
        }
    }
    b
}
struct Tons { t: Vec<f32>, w: usize, h: usize }
impl Tons {
    /// Le sombre en (x ; y), entre les pixels (bilinéaire) ; 0 hors de l'image.
    fn sombre(&self, x: f64, y: f64) -> f64 {
        let (w, h) = (self.w as f64, self.h as f64);
        if x < 0.0 || y < 0.0 || x > w || y > h { return 0.0; }
        let (fx, fy) = (borner(x - 0.5, [0.0, w - 1.0]), borner(y - 0.5, [0.0, h - 1.0]));
        let (x0, y0) = (fx.floor(), fy.floor());
        let (x1, y1) = (js::min(w - 1.0, x0 + 1.0), js::min(h - 1.0, y0 + 1.0));
        let (ax, ay) = (fx - x0, fy - y0);
        let v = |x: f64, y: f64| self.t.get(y as usize * self.w + x as usize).map_or(f64::NAN, |v| f64::from(*v));
        (v(x0, y0) * (1.0 - ax) + v(x1, y0) * ax) * (1.0 - ay) + (v(x0, y1) * (1.0 - ax) + v(x1, y1) * ax) * ay
    }
}

/* ---------- Lignes parallèles ---------- */
/// Une ligne : son rang (0 passe par le centre), son début, sa direction, sa longueur.
struct Ligne { j: f64, o: Pt, d: Pt, l: f64 }
/// Les lignes d'écart s (px) et d'angle « angle » (degrés, y vers le bas) qui couvrent l'image, coupées à son cadre.
fn lignes(w: f64, h: f64, s: f64, angle: f64) -> Res<Vec<Ligne>> {
    let a = angle * PI / 180.0;
    let d = [a.cos(), a.sin()];
    let n = [-d[1], d[0]];
    let r2 = hypot(w, h) / 2.0;
    borne_calcul(r2 / s, 1e6, "traits")?;
    let mut sortie = Vec::new();
    let mut j = -(r2 / s).ceil();
    while j <= r2 / s {
        let p = [w / 2.0 + n[0] * j * s, h / 2.0 + n[1] * j * s];
        let (mut u0, mut u1) = (f64::NEG_INFINITY, f64::INFINITY);
        for (pi, di, max) in [(p[0], d[0], w), (p[1], d[1], h)] {
            if di.abs() < 1e-12 {
                if pi < 0.0 || pi > max { u1 = f64::NEG_INFINITY; }
                continue;
            }
            let (ua, ub) = (-pi / di, (max - pi) / di);
            u0 = js::max(u0, js::min(ua, ub));
            u1 = js::min(u1, js::max(ua, ub));
        }
        if u1 - u0 > 1e-9 { sortie.push(Ligne { j, o: [p[0] + d[0] * u0, p[1] + d[1] * u0], d, l: u1 - u0 }); }
        j += 1.0;
    }
    Ok(sortie)
}
/// Les morceaux de la ligne plus sombres que « seuil » ; un trou plus court que « pont » est comblé (le stylo ne se lève
/// pas pour rien), un morceau plus court que « court » ôté.
fn tirets(t: &Tons, li: &Ligne, seuil: f64, pas: f64, pont: f64, court: f64) -> Vec<[f64; 2]> {
    let n = js::max(1.0, (li.l / pas).ceil());
    let mut morceaux: Vec<[f64; 2]> = Vec::new();
    let (mut debut, mut ua, mut va) = (None, 0.0, 0.0);
    let mut i = 0.0;
    while i <= n {
        let u = li.l * i / n;
        let v = t.sombre(li.o[0] + li.d[0] * u, li.o[1] + li.d[1] * u);
        match (v > seuil, debut) {
            (true, None) => debut = Some(if i != 0.0 { ua + (u - ua) * (seuil - va) / (v - va) } else { 0.0 }),
            (false, Some(d)) => { morceaux.push([d, ua + (u - ua) * (seuil - va) / (v - va)]); debut = None; }
            _ => {}
        }
        (ua, va) = (u, v);
        i += 1.0;
    }
    if let Some(d) = debut { morceaux.push([d, li.l]); }
    let mut r: Vec<[f64; 2]> = Vec::new();
    for m in morceaux {
        match r.last_mut() { Some(der) if m[0] - der[1] < pont => der[1] = m[1], _ => r.push(m) }
    }
    r.retain(|m| m[1] - m[0] >= court);
    r
}
// dans une direction, l'ordre où ses lignes apparaissent quand le sombre monte (m paliers) : 1 sur 4, 1 sur 2, toutes
fn rang(m: f64, j: usize) -> f64 {
    let r: &[f64] = if m == 4.0 { &[0.0, 2.0, 1.0, 3.0] } else if m == 2.0 { &[0.0, 1.0] } else { &[0.0] };
    r.get(j).copied().unwrap_or(f64::NAN)
}
/// les directions, depuis l'angle choisi : la croix d'abord, puis les diagonales
const DECALAGES: [f64; 4] = [0.0, 90.0, 45.0, 135.0];

/// Hachures croisées : la direction k (sur n) s'ajoute là où le sombre passe (k + ½) / n, des lignes entières, nettes.
/// Avec une ou deux directions, chaque direction a m paliers (4, 2) : les lignes se serrent avec le sombre. Un tiret
/// d'une direction ajoutée fait au moins un écart : un détail fin ne se couvre pas de petites croix.
fn croisees(t: &Tons, s: f64, angle: f64, directions: f64, mm: f64) -> Res<Vec<Trait>> {
    let pas = js::max(0.5, 0.2 / mm);
    let m = if directions == 1.0 { 4.0 } else if directions == 2.0 { 2.0 } else { 1.0 };
    let mut traits = Vec::new();
    let mut k = 0usize;
    while (k as f64) < directions {
        let kf = k as f64;
        for li in lignes(t.w as f64, t.h as f64, s, angle + DECALAGES.get(k).copied().unwrap_or(f64::NAN))? {
            let j = ((li.j % m) + m) % m;
            let seuil = (kf + (rang(m, j as usize) + 0.5) / m) / directions;
            for [u0, u1] in tirets(t, &li, seuil, pas, 0.35 * s, (if k > 0 { 1.0 } else { 0.5 }) * s) {
                let p = |u: f64| [li.o[0] + li.d[0] * u, li.o[1] + li.d[1] * u];
                traits.push(Trait::new(vec![p(u0), p(u1)], false));
            }
            trop_de_traits(traits.len())?;
        }
        k += 1;
    }
    Ok(traits)
}

/* ---------- Vagues : lignes ondulées et spirale ---------- */
/// Une ligne qui ondule : base, des échantillons (x, y, normale x, normale y, abscisse u en px) ; la vague (longueur onde,
/// phase tenue par u) monte de 0 à A avec le sombre. Le stylo se lève où le papier dure plus d'une vague.
fn onduler(t: &Tons, base: &[[f64; 5]], amp: f64, onde: f64, tol: f64, sortie: &mut Vec<Trait>) -> Res<()> {
    fn finir(cour: &mut Vec<Pt>, tol: f64, onde: f64, sortie: &mut Vec<Trait>) {
        if cour.len() > 1 {
            let net = image::simplifier(cour, tol);
            if longueur(&net) >= onde { sortie.push(Trait::new(net, false)); }
        }
        cour.clear();
    }
    let (w, h) = (t.w as f64, t.h as f64);
    let (mut cour, mut attente, mut dernier): (Vec<Pt>, Vec<Pt>, f64) = (Vec::new(), Vec::new(), 0.0);
    for &[x, y, nx, ny, u] in base {
        let v = t.sombre(x, y);
        let e = amp * v * (2.0 * PI * u / onde).sin();
        let p = [borner(x + nx * e, [0.0, w]), borner(y + ny * e, [0.0, h])]; // la vague reste dans le cadre
        if v < PAPIER {
            if !cour.is_empty() { attente.push(p); }
            continue;
        }
        if !attente.is_empty() && u - dernier > onde { finir(&mut cour, tol, onde, sortie); } else { cour.append(&mut attente); }
        attente.clear();
        cour.push(p);
        dernier = u;
    }
    finir(&mut cour, tol, onde, sortie);
    trop_de_traits(sortie.len())
}
fn ondulees(t: &Tons, s: f64, angle: f64, amp: f64, onde: f64, tol: f64) -> Res<Vec<Trait>> {
    let pas = onde / 10.0;
    let mut traits = Vec::new();
    let mut base = Vec::new();
    for li in lignes(t.w as f64, t.h as f64, s, angle)? {
        let n = (li.l / pas).ceil();
        borne_calcul(n, 4e6, "points")?;
        let u0 = li.o[0] * li.d[0] + li.o[1] * li.d[1];
        base.clear();
        let mut i = 0.0;
        while i <= n {
            let u = li.l * i / n;
            base.push([li.o[0] + li.d[0] * u, li.o[1] + li.d[1] * u, -li.d[1], li.d[0], u0 + u]);
            i += 1.0;
        }
        onduler(t, &base, amp, onde, tol, &mut traits)?;
    }
    Ok(traits)
}
/// La spirale d'Archimède depuis le centre (s px entre deux tours), dans le plus grand cercle de l'image : un seul trait.
fn spirale(t: &Tons, s: f64, amp: f64, onde: f64, tol: f64) -> Res<Vec<Trait>> {
    let (w, h) = (t.w as f64, t.h as f64);
    let b = s / (2.0 * PI);
    let r2 = js::min(w, h) / 2.0 - amp;
    let pas = onde / 10.0;
    let mut base = Vec::new();
    let (mut th, mut u) = (0.0f64, 0.0f64);
    while b * th <= r2 {
        borne_calcul(base.len() as f64, 4e6, "points")?;
        let r = b * th;
        let (c, si) = (th.cos(), th.sin());
        base.push([w / 2.0 + r * c, h / 2.0 + r * si, c, si, u]);
        th += pas / hypot(r, b);
        u += pas;
    }
    let mut traits = Vec::new();
    onduler(t, &base, amp, onde, tol, &mut traits)?;
    Ok(traits)
}

/* ---------- Des points répartis selon le sombre ---------- */
/// mulberry32 : le même tirage à chaque fois
fn hasard(mut graine: i32) -> impl FnMut() -> f64 {
    move || {
        graine = graine.wrapping_add(0x6D2B79F5);
        let g = graine as u32;
        let mut x = (g ^ (g >> 15)).wrapping_mul(1 | g);
        x = x.wrapping_add((x ^ (x >> 7)).wrapping_mul(61 | x)) ^ x;
        f64::from(x ^ (x >> 14)) / 4294967296.0
    }
}
/// n points, plus serrés là où c'est sombre : tirés selon le sombre, puis relaxation de Lloyd pondérée (chaque point va au
/// centre de gravité de sa cellule de Voronoï), sur une grille réduite à ~60 cases par point. Un point dont la cellule est
/// toute blanche est ôté.
fn semer(t: &Tons, n: f64, passes: usize) -> Res<Vec<Pt>> {
    let (w, h) = (t.w as f64, t.h as f64);
    let f = js::max(1.0, (w * h / js::max(40000.0, 60.0 * n)).sqrt());
    let (cw, ch) = (js::max(1.0, js::arrondi(w / f)), js::max(1.0, js::arrondi(h / f)));
    let (gw, gh) = (cw as usize, ch as usize);
    let (fx, fy) = (w / cw, h / ch);
    let (mut d, mut nb) = (vec![0.0f32; gw * gh], vec![0.0f32; gw * gh]);
    let colonne: Vec<usize> = (0..t.w).map(|x| js::min(cw - 1.0, (x as f64 / fx).floor()) as usize).collect();
    for y in 0..t.h {
        let o = js::min(ch - 1.0, (y as f64 / fy).floor()) as usize * gw;
        for x in 0..t.w {
            let c = o + colonne[x];
            d[c] += t.t[y * t.w + x];
            nb[c] += 1.0;
        }
    }
    let mut cumul = vec![0.0f64; gw * gh];
    let mut total = 0.0;
    for i in 0..d.len() {
        d[i] = if nb[i] != 0.0 { (f64::from(d[i]) / f64::from(nb[i])) as f32 } else { 0.0 };
        total += f64::from(d[i]);
        cumul[i] = total;
    }
    if !(total > 0.0) { return Ok(Vec::new()); }
    // un nombre à virgule : les tableaux en gardent la partie entière, et le point en trop n'est rangé nulle part mais
    // prend quand même ses tirages
    let fantome = n.fract() > 0.0;
    let n = n.max(0.0) as usize;
    let mut alea = hasard(20261211);
    let (mut xs, mut ys) = (vec![0.0f64; n], vec![0.0f64; n]);
    for j in 0..n {
        let u = alea() * total;
        let (mut a, mut b) = (0, cumul.len() - 1);
        while a < b {
            let m = (a + b) >> 1;
            if cumul[m] > u { b = m; } else { a = m + 1; }
        }
        xs[j] = (a % gw) as f64 + alea();
        ys[j] = (a / gw) as f64 + alea();
    }
    if fantome { for _ in 0..3 { alea(); } }
    let (mut sx, mut sy, mut sw) = (vec![0.0f64; n], vec![0.0f64; n], vec![0.0f64; n]);
    for _ in 0..passes {
        let cellule = voronoi(&xs, &ys, gw, gh);
        sx.fill(0.0);
        sy.fill(0.0);
        sw.fill(0.0);
        for y in 0..gh {
            for x in 0..gw {
                let i = y * gw + x;
                let v = f64::from(d[i]);
                let j = cellule[i];
                if v == 0.0 || j < 0 { continue; }
                let j = j as usize;
                sx[j] += v * (x as f64 + 0.5);
                sy[j] += v * (y as f64 + 0.5);
                sw[j] += v;
            }
        }
        for j in 0..n {
            if sw[j] > 0.0 {
                xs[j] = sx[j] / sw[j];
                ys[j] = sy[j] / sw[j];
            } else {
                xs[j] = borner(xs[j] + alea() - 0.5, [0.0, cw - 1e-6]);
                ys[j] = borner(ys[j] + alea() - 0.5, [0.0, ch - 1e-6]);
            }
        }
        if fantome { alea(); alea(); }
    }
    Ok((0..n).filter(|&j| sw[j] > 0.0).map(|j| [xs[j] * fx, ys[j] * fy]).collect())
}
/// La cellule de Voronoï de chaque case (distance euclidienne exacte, transformée de Felzenszwalb et Huttenlocher qui garde
/// le point le plus proche). Deux points dans la même case : le dernier la prend.
fn voronoi(xs: &[f64], ys: &[f64], w: usize, h: usize) -> Vec<i32> {
    const GRAND: f64 = 1e20;
    let mut graine = vec![-1i32; w * h];
    for (j, (x, y)) in xs.iter().zip(ys).enumerate() {
        let x = x.floor().clamp(0.0, w as f64 - 1.0) as usize;
        let y = y.floor().clamp(0.0, h as f64 - 1.0) as usize;
        graine[y * w + x] = j as i32;
    }
    let (mut g, mut id) = (vec![GRAND; w * h], vec![-1i32; w * h]);
    // colonnes : le point le plus proche dans la même colonne (menées de front, ligne après ligne)
    let mut der = vec![usize::MAX; w];
    for y in 0..h {
        for x in 0..w {
            let i = y * w + x;
            if graine[i] >= 0 { der[x] = y; }
            if der[x] != usize::MAX {
                let e = (y - der[x]) as f64;
                g[i] = e * e;
                id[i] = graine[der[x] * w + x];
            }
        }
    }
    der.fill(usize::MAX);
    for y in (0..h).rev() {
        for x in 0..w {
            let i = y * w + x;
            if graine[i] >= 0 { der[x] = y; }
            if der[x] != usize::MAX {
                let e = (der[x] - y) as f64;
                if e * e < g[i] {
                    g[i] = e * e;
                    id[i] = graine[der[x] * w + x];
                }
            }
        }
    }
    let mut cellule = vec![-1i32; w * h];
    let (mut v, mut z) = (vec![0usize; w], vec![0.0f64; w + 1]);
    for y in 0..h { // lignes : l'enveloppe basse des paraboles (x − q)² + g(q)
        let o = y * w;
        let mut k: Option<usize> = None;
        for q in 0..w {
            if g[o + q] >= GRAND { continue; }
            let Some(mut n) = k else {
                k = Some(0);
                v[0] = q;
                z[0] = f64::NEG_INFINITY;
                z[1] = f64::INFINITY;
                continue;
            };
            let coupe = |p: usize| {
                let (a, b) = (q as f64, p as f64);
                (g[o + q] + a * a - g[o + p] - b * b) / (2.0 * a - 2.0 * b)
            };
            let mut s = coupe(v[n]);
            while s <= z[n] {
                n -= 1;
                s = coupe(v[n]);
            }
            n += 1;
            v[n] = q;
            z[n] = s;
            z[n + 1] = f64::INFINITY;
            k = Some(n);
        }
        if k.is_none() { continue; }
        let mut j = 0;
        for q in 0..w {
            while z[j + 1] < q as f64 { j += 1; }
            cellule[o + q] = id[o + v[j]];
        }
    }
    cellule
}

/* ---------- Un seul trait par tous les points ---------- */
const K: usize = 8;
/// Les K plus proches voisins de chaque point (grille de cases, anneau par anneau), du plus proche au plus loin.
fn plus_proches(xs: &[f64], ys: &[f64]) -> Vec<i32> {
    let n = xs.len();
    let (mut x0, mut y0, mut x1, mut y1) = (f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
    for i in 0..n {
        x0 = js::min(x0, xs[i]);
        x1 = js::max(x1, xs[i]);
        y0 = js::min(y0, ys[i]);
        y1 = js::max(y1, ys[i]);
    }
    let aire = (x1 - x0) * (y1 - y0);
    let c = js::max(1e-6, (if aire == 0.0 || aire.is_nan() { 1.0 } else { aire } / n as f64).sqrt() * 1.5);
    let (gx, gy) = (((x1 - x0) / c).floor() as i64 + 1, ((y1 - y0) / c).floor() as i64 + 1);
    let case_de: Vec<usize> = (0..n).map(|i| (((ys[i] - y0) / c).floor() as i64 * gx + ((xs[i] - x0) / c).floor() as i64) as usize).collect();
    let mut debut = vec![0usize; (gx * gy) as usize + 1];
    for &k in &case_de { debut[k + 1] += 1; }
    for k in 0..(gx * gy) as usize { debut[k + 1] += debut[k]; }
    let mut place = debut.clone();
    let mut rang = vec![0usize; n];
    for (i, &k) in case_de.iter().enumerate() {
        rang[place[k]] = i;
        place[k] += 1;
    }
    let mut v = vec![-1i32; n * K];
    let mut d = [0.0f64; K];
    for i in 0..n {
        let cx = case_de[i] as i64 % gx;
        let cy = (case_de[i] as i64 - cx) / gx;
        let mut m = 0;
        let mut r = 0i64;
        while r <= gx + gy && !(m == K && { let e = (r - 1) as f64 * c; d[K - 1] <= e * e }) {
            for y in cy - r..=cy + r {
                if y < 0 || y >= gy { continue; }
                let bord = y == cy - r || y == cy + r;
                let mut x = cx - r;
                while x <= cx + r {
                    if x >= 0 && x < gx {
                        let case = (y * gx + x) as usize;
                        for &j in &rang[debut[case]..debut[case + 1]] {
                            if j == i { continue; }
                            let (ex, ey) = (xs[i] - xs[j], ys[i] - ys[j]);
                            let e = ex * ex + ey * ey;
                            if m == K && e >= d[K - 1] { continue; }
                            let mut p = if m < K { m += 1; m - 1 } else { K - 1 };
                            while p > 0 && d[p - 1] > e {
                                d[p] = d[p - 1];
                                v[i * K + p] = v[i * K + p - 1];
                                p -= 1;
                            }
                            d[p] = e;
                            v[i * K + p] = j as i32;
                        }
                    }
                    x += if bord || r == 0 { 1 } else { 2 * r };
                }
            }
            r += 1;
        }
    }
    v
}
/// Un chemin court qui passe une fois par chaque point : le plus proche voisin (geo::trier), puis le 2-opt sur les 8 plus
/// proches voisins de chaque point (deux arêtes qui se croisent sont décroisées), puis ouvert à sa plus longue arête.
fn tournee(pts: Vec<Pt>) -> Vec<Pt> {
    let n = pts.len();
    if n < 5 { return pts; }
    // chaque point est un trait d'un point répété ; son rang voyage dans « stylo », que trier garde
    let traits: Vec<Trait> = pts.iter().enumerate().map(|(i, &p)| Trait { stylo: Some(i as f64), ..Trait::new(vec![p, p], false) }).collect();
    let mut tour: Vec<usize> = trier(&traits, pts[0]).iter().map(|t| t.stylo.map_or(0, |i| i as usize)).collect();
    tour.resize(n, 0);
    let xs: Vec<f64> = pts.iter().map(|p| p[0]).collect();
    let ys: Vec<f64> = pts.iter().map(|p| p[1]).collect();
    let v = plus_proches(&xs, &ys);
    let mut pos = vec![0usize; n];
    for (i, &c) in tour.iter().enumerate() { pos[c] = i; }
    let d = |a: usize, b: usize| hypot(xs[a] - xs[b], ys[a] - ys[b]);
    let suiv = |tour: &[usize], pos: &[usize], c: usize| tour[if pos[c] == n - 1 { 0 } else { pos[c] + 1 }];
    let prec = |tour: &[usize], pos: &[usize], c: usize| tour[if pos[c] == 0 { n - 1 } else { pos[c] - 1 }];
    // les places i à j (en tournant) à rebours ; le côté le plus court
    let inverser = |tour: &mut [usize], pos: &mut [usize], mut i: usize, mut j: usize| {
        let mut l = (j + n - i) % n + 1;
        if 2 * l > n {
            (i, j) = ((j + 1) % n, (i + n - 1) % n);
            l = n - l;
        }
        for _ in 0..l >> 1 {
            let (a, b) = (tour[i], tour[j]);
            tour[i] = b;
            pos[b] = i;
            tour[j] = a;
            pos[a] = j;
            i = if i == n - 1 { 0 } else { i + 1 };
            j = if j == 0 { n - 1 } else { j - 1 };
        }
    };
    let mut file = tour.clone();
    let mut dedans = vec![true; n];
    let (mut tete, mut queue, mut taille) = (0, 0, n);
    while taille > 0 {
        let a = file[tete];
        tete = (tete + 1) % n;
        taille -= 1;
        dedans[a] = false;
        'cherche: for avant in [true, false] {
            let b = if avant { suiv(&tour, &pos, a) } else { prec(&tour, &pos, a) };
            let dab = d(a, b);
            for q in 0..K {
                let c = v[a * K + q];
                if c < 0 { break; }
                let c = c as usize;
                let dac = d(a, c);
                if dac >= dab { break; }
                let e = if avant { suiv(&tour, &pos, c) } else { prec(&tour, &pos, c) };
                if c == b || e == a { continue; }
                if dab + d(c, e) - dac - d(b, e) > 1e-9 {
                    let (i, j) = if avant { (pos[b], pos[c]) } else { (pos[a], pos[e]) };
                    inverser(&mut tour, &mut pos, i, j);
                    for x in [a, b, c, e] {
                        if !dedans[x] {
                            dedans[x] = true;
                            file[queue] = x;
                            queue = (queue + 1) % n;
                            taille += 1;
                        }
                    }
                    break 'cherche;
                }
            }
        }
    }
    let (mut coupe, mut max) = (0, -1.0);
    for i in 0..n {
        let l = d(tour[i], tour[(i + 1) % n]);
        if l > max { (max, coupe) = (l, i); }
    }
    (0..n).map(|i| pts[tour[(coupe + 1 + i) % n]]).collect()
}
/// Pointillisme : un rond de rayon r px par point (assez de côtés pour la précision tol px), ou une pose (r = 0).
fn pointillisme(t: &Tons, n: f64, r: f64, tol: f64) -> Res<Vec<Trait>> {
    let pts = semer(t, n, 12)?;
    if !(r > 0.0) {
        return Ok(pts.into_iter().map(|p| Trait { pose: true, ..Trait::new(vec![p, p], false) }).collect());
    }
    let c = borner((PI / js::max(-1.0, 1.0 - tol / r).acos()).ceil(), [6.0, 32.0]);
    let c = if c.is_nan() { 0 } else { c as usize };
    Ok(pts.into_iter().map(|[x, y]| {
        let rond = (0..=c).map(|i| {
            let a = 2.0 * PI * (i % c.max(1)) as f64 / c as f64;
            [x + r * a.cos(), y + r * a.sin()]
        });
        Trait::new(rond.collect(), true)
    }).collect())
}

/* ---------- Courbes et remplissages ---------- */
/// Courbes de niveau : le tour des zones plus sombres que k / (n + 1). Le cadre de l'image n'est pas une courbe : les
/// segments qui le longent sont ôtés ; les courbes de moins de « court » px aussi.
fn niveaux(t: &Tons, n: f64, force: f64, tol: f64, court: f64) -> Res<Vec<Trait>> {
    let (w, h) = (t.w as f64, t.h as f64);
    let g: Vec<u8> = t.t.iter().map(|v| js::arrondi(255.0 * (1.0 - f64::from(*v))) as u8).collect();
    let mut traits: Vec<Trait> = Vec::new();
    let long = |a: Pt, b: Pt| (a[0] < 1.0 && b[0] < 1.0) || (a[1] < 1.0 && b[1] < 1.0) || (a[0] > w - 1.0 && b[0] > w - 1.0) || (a[1] > h - 1.0 && b[1] > h - 1.0);
    let garder = |traits: &mut Vec<Trait>, pts: &[Pt], ferme: bool| -> Res<()> {
        if longueur(pts) < court { return Ok(()); }
        traits.push(Trait::new(pts.to_vec(), ferme));
        trop_de_traits(traits.len())
    };
    let mut k = 1.0;
    while k <= n {
        for tr in image::contours(&g, t.w, t.h, js::arrondi(255.0 * (1.0 - k / (n + 1.0))), force, tol)? {
            let p = &tr.points;
            let m = p.len() - 1;
            let Some(i0) = (0..m).find(|&i| long(p[i], p[i + 1])) else {
                garder(&mut traits, p, tr.ferme)?;
                continue;
            };
            let mut cour: Vec<Pt> = Vec::new();
            for j in 1..=m { // depuis un segment du bord, pour ne pas couper une courbe en deux
                let (a, b) = (p[(i0 + j) % m], p[(i0 + j + 1) % m]);
                if long(a, b) {
                    if cour.len() > 1 { garder(&mut traits, &cour, false)?; }
                    cour.clear();
                } else {
                    if cour.is_empty() { cour.push(a); }
                    cour.push(b);
                }
            }
            if cour.len() > 1 { garder(&mut traits, &cour, false)?; }
        }
        k += 1.0;
    }
    Ok(traits)
}
/// Les tours d'un masque (1 = encre), décalés vers l'intérieur tous les s px depuis « premier » px du bord : lignes de
/// niveau de la distance au bord.
fn anneaux(m: &[u8], w: usize, h: usize, s: f64, force: f64, tol: f64, premier: f64) -> Res<Vec<Trait>> {
    let neg: Vec<f32> = image::distances(m, w, h).iter().map(|d| -d).collect();
    let mut max = 0.0;
    for v in &neg { if f64::from(-v) > max { max = f64::from(-v); } }
    let mut traits = Vec::new();
    let mut l = 0.5 + premier;
    let mut tours = 0u64;
    while l < max {
        // des tours qui ne donnent rien (image minuscule tout en encre) passent ; un calcul sans fin est refusé
        tours += 1;
        if s <= 0.0 || tours > 20_000_000 || tours as f64 * (m.len() + 16) as f64 > 2e10 { return Err(Erreur::Limite("traits")); }
        for tr in image::contours(&neg, w, h, 0.5 - l, force, tol)? {
            traits.push(tr);
            trop_de_traits(traits.len())?;
        }
        l += s;
    }
    Ok(traits)
}
/// Hachures dans des polygones fermés (règle pair-impair) : les lignes v = (k + ½) s, d'angle « angle » (degrés ; y vers le
/// haut si y_haut) ; des traits de deux points, une ligne sur deux à rebours (le stylo va et vient).
fn hachurer(polys: &[&[Pt]], s: f64, angle: f64, y_haut: bool) -> Res<Vec<Trait>> {
    let a = angle * PI / 180.0;
    let d = [a.cos(), if y_haut { -a.sin() } else { a.sin() }];
    let n = [-d[1], d[0]];
    let mut coupes: BTreeMap<i64, Vec<f64>> = BTreeMap::new();
    let mut total = 0usize;
    for pts in polys {
        let m = pts.len();
        let ferme = m > 1 && pts[0][0] == pts[m - 1][0] && pts[0][1] == pts[m - 1][1];
        for i in 0..if ferme { m - 1 } else { m } {
            let (p, q) = (pts[i], pts[(i + 1) % m]);
            let (vp, vq) = (p[0] * n[0] + p[1] * n[1], q[0] * n[0] + q[1] * n[1]);
            if vp == vq { continue; }
            let (up, uq) = (p[0] * d[0] + p[1] * d[1], q[0] * d[0] + q[1] * d[1]);
            let hi = js::max(vp, vq);
            let mut k = (js::min(vp, vq) / s - 0.5).ceil();
            while (k + 0.5) * s < hi {
                total += 1;
                if total > 4_000_000 { return Err(Erreur::Limite("traits")); }
                coupes.entry(k as i64).or_default().push(up + (uq - up) * ((k + 0.5) * s - vp) / (vq - vp));
                k += 1.0;
            }
        }
    }
    let mut traits = Vec::new();
    for (k, mut us) in coupes {
        js::trier(&mut us, |x, y| x - y);
        let v = (k as f64 + 0.5) * s;
        for paire in us.chunks_exact(2) {
            if paire[1] - paire[0] < 1e-9 { continue; }
            let au = |u: f64| [u * d[0] + v * n[0], u * d[1] + v * n[1]];
            let (p, q) = (au(paire[0]), au(paire[1]));
            traits.push(Trait::new(if k & 1 != 0 { vec![q, p] } else { vec![p, q] }, false));
        }
        trop_de_traits(traits.len())?;
    }
    Ok(traits)
}
/// Concentrique, en vecteurs : les polygones (pair-impair) posés sur une grille fine (s / 8, 1 500 000 cases au plus),
/// puis leurs tours décalés ; rendu dans le repère des polygones.
fn concentrique_vecteurs(polys: &[&[Pt]], s: f64, precision: f64) -> Res<Vec<Trait>> {
    let (mut x0, mut y0, mut x1, mut y1) = (f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
    for &[x, y] in polys.iter().flat_map(|p| p.iter()) {
        x0 = js::min(x0, x);
        x1 = js::max(x1, x);
        y0 = js::min(y0, y);
        y1 = js::max(y1, y);
    }
    let mut px = s / 8.0;
    if (x1 - x0) * (y1 - y0) / (px * px) > 1.5e6 { px = ((x1 - x0) * (y1 - y0) / 1.5e6).sqrt(); }
    let (w, h) = (((x1 - x0) / px).ceil() + 4.0, ((y1 - y0) / px).ceil() + 4.0);
    // aucun polygone : rien ; une forme démesurément plate : un refus
    if !(w >= 0.0 && h >= 0.0) { return Ok(Vec::new()); }
    if !(w * h <= 5e7) { return Err(Erreur::message("Array buffer allocation failed")); }
    let (w, h) = (w as usize, h as usize);
    let mut m = vec![0u8; w * h];
    let poses: Vec<Vec<Pt>> = polys.iter().map(|p| p.iter().map(|&[x, y]| [(x - x0) / px + 2.0, (y - y0) / px + 2.0]).collect()).collect();
    let poses: Vec<&[Pt]> = poses.iter().map(Vec::as_slice).collect();
    for t in hachurer(&poses, 1.0, 0.0, false)? {
        let (a, b) = (t.points[0], t.points[1]);
        let y = a[1].floor() as usize;
        let mut x = js::max(0.0, (js::min(a[0], b[0]) - 0.5).ceil());
        let fin = js::min(w as f64 - 1.0, (js::max(a[0], b[0]) - 0.5).floor());
        while x <= fin {
            if let Some(c) = m.get_mut(y * w + x as usize) { *c = 1; }
            x += 1.0;
        }
    }
    // le tour de la forme est déjà tracé : les anneaux commencent un écart plus loin
    let mut traits = anneaux(&m, w, h, s / px, 1.0, js::max(0.2, precision / px), s / px)?;
    for p in traits.iter_mut().flat_map(|t| t.points.iter_mut()) { *p = [(p[0] - 2.0) * px + x0, (p[1] - 2.0) * px + y0]; }
    Ok(traits)
}

/// L'intérieur de contours fermés, en hachures, hachures croisées ou tours : les traits du remplissage seuls.
pub fn remplir(contours: &[Trait], remplissage: &str, ecart: f64, angle: f64) -> Res<Vec<Trait>> {
    if !["hachures", "croisees", "concentrique"].contains(&remplissage) { return Ok(Vec::new()); }
    let s = borner(if ecart == 0.0 || ecart.is_nan() { 1.0 } else { ecart }, [0.3, 10.0]);
    let a = if angle.is_finite() { angle } else { 45.0 };
    // les contours fermés, couleur par couleur, dans l'ordre où les couleurs apparaissent
    let mut groupes: Vec<(&Option<String>, Vec<&[Pt]>)> = Vec::new();
    for t in contours {
        let p = &t.points;
        if p.len() < 3 || !(t.ferme || hypot(p[0][0] - p[p.len() - 1][0], p[0][1] - p[p.len() - 1][1]) < 1e-6) { continue; }
        match groupes.iter_mut().find(|g| *g.0 == t.couleur) {
            Some(g) => g.1.push(p),
            None => groupes.push((&t.couleur, vec![p])),
        }
    }
    let mut ajout = Vec::new();
    for (couleur, polys) in groupes {
        let mut traits = if remplissage == "concentrique" {
            concentrique_vecteurs(&polys, s, fichier::origine("precision"))?
        } else {
            let mut l = hachurer(&polys, s, a, true)?;
            if remplissage == "croisees" { l.extend(hachurer(&polys, s, a + 90.0, true)?); }
            l
        };
        for t in &mut traits { t.couleur.clone_from(couleur); }
        ajout.append(&mut traits);
        trop_de_traits(contours.len() + ajout.len())?;
    }
    Ok(ajout)
}

/* ---------- La porte des modes ---------- */
fn definition(mode: &str) -> Option<Val> {
    SCHEMAS.with(|s| s.champ("MODES").elements().iter().find(|m| m.champ("id").texte() == Some(mode)).cloned())
}
/// Le mode existe-t-il ? Ses réglages : (id, valeur d'origine), dans l'ordre.
pub fn reglages_de(mode: &str) -> Option<Vec<(&'static str, Val)>> {
    let def = definition(mode)?;
    Some(def.champ("reglages").elements().iter().map(|r| {
        let id = r.champ("id").texte().unwrap_or("");
        (IDS.iter().copied().find(|i| *i == id).unwrap_or(""), r.champ("defaut").clone())
    }).collect())
}
/// Les valeurs d'un mode : celles données, ramenées dans leurs bornes ; sinon d'origine (une case : 0 ou 1).
fn lire(def: &Val, valeurs: &Val) -> Vec<(String, f64)> {
    def.champ("reglages").elements().iter().map(|r| {
        let id = r.champ("id").texte().unwrap_or("").to_string();
        let x = valeurs.champ(&id);
        let v = if r.champ("type").texte() == Some("case") {
            let vrai = if x.absent() { js::vrai(r.champ("defaut")) } else { x.booleen() != Some(false) && x.texte() != Some("false") && x.num() != Some(0.0) };
            f64::from(u8::from(vrai))
        } else {
            let n = js::nombre(x);
            if x.absent() || x.texte() == Some("") || !n.is_finite() {
                js::nombre(r.champ("defaut"))
            } else {
                borner(n, [r.champ("min").num().unwrap_or(f64::NEG_INFINITY), r.champ("max").num().unwrap_or(f64::INFINITY)])
            }
        };
        (id, v)
    }).collect()
}

/// Une image tracée dans un mode ; valeurs : les réglages de l'objet.
pub fn tracer(mode: &str, img: &Gris, valeurs: &Val, mm_par_px: f64, echelle: f64) -> Res<Vec<Trait>> {
    let def = definition(mode).ok_or_else(|| Erreur::message(format!("mode de tracé inconnu : {mode}")))?;
    if img.w == 0 || img.h == 0 { return Ok(Vec::new()); }
    let g = image::cadree(img.clone())?;
    let (w, h) = (g.w, g.h);
    let k = if mm_par_px > 0.0 { mm_par_px } else { PHOTO_COTE / w.max(h) as f64 };
    let e = if echelle > 0.0 { echelle } else { 1.0 };
    let (mm, palier) = (k * e, k * crate::geo::plafond_echelle(e));
    let v = lire(&def, valeurs);
    let val = |id: &str| v.iter().find(|x| x.0 == id).map(|x| x.1);
    let n = |id: &str| val(id).unwrap_or(f64::NAN);
    let precision = borner(js::nombre_ou(valeurs.champ("precision"), fichier::origine("precision")), fichier::borne("precision"));
    let s = val("ecartTons").or_else(|| val("ecartVagues")).or_else(|| val("ecart")).unwrap_or(f64::NAN) / mm;
    let adouci = |r: f64| js::max(1.0, js::arrondi(r / 4.0));
    let force = n("lissage") / 50.0;
    let des_tons = |r: f64| Tons { t: tons(&g, n("ton"), r), w, h };
    let traits = match mode {
        "trait" => return image::traits_au_milieu(&g, n("seuil"), palier, n("lissage"), n("barbes") != 0.0, precision),
        "contours" => return image::contours(&g.gris, w, h, n("seuil"), force, precision / palier),
        "hachures" => return image::hachures(&g.gris, w, h, n("seuil"), js::max(0.5, n("ecart") / e / k), n("angleHachures")),
        "contourHachures" => {
            let mut tour = image::contours(&g.gris, w, h, n("seuil"), force, precision / mm)?;
            let polys: Vec<&[Pt]> = tour.iter().map(|t| t.points.as_slice()).collect();
            let dedans = hachurer(&polys, s, n("angleHachures"), false)?;
            tour.extend(dedans);
            tour
        }
        "concentrique" => {
            let seuil = n("seuil");
            let m: Vec<u8> = g.gris.iter().map(|v| u8::from(f64::from(*v) < seuil)).collect();
            anneaux(&m, w, h, s, force, js::max(0.2, precision / mm), 0.0)?
        }
        "croisees" => croisees(&des_tons(adouci(s)), s, n("angleHachures"), n("directions"), mm)?,
        "ondulees" => ondulees(&des_tons(adouci(js::min(s, n("onde") / mm))), s, n("angleHachures"), n("amplitude") / 100.0 * s / 2.0, n("onde") / mm, precision / mm)?,
        "spirale" => spirale(&des_tons(adouci(js::min(s, n("onde") / mm))), s, n("amplitude") / 100.0 * s / 2.0, n("onde") / mm, precision / mm)?,
        "continu" => { // l'encre d'un chemin croît comme la racine du nombre de points : points au carré du sombre
            let mut t = des_tons(0.0);
            for v in &mut t.t { *v = (f64::from(*v) * f64::from(*v)) as f32; }
            let pts = semer(&t, n("points"), 8)?;
            if pts.len() > 1 { vec![Trait::new(tournee(pts), false)] } else { Vec::new() }
        }
        "pointillisme" => pointillisme(&des_tons(0.0), n("points"), n("taille") / 2.0 / mm, precision / mm)?,
        _ => niveaux(&des_tons(adouci(w.min(h) as f64 / 60.0)), n("niveaux"), force, precision / palier, 1.0 / palier)?,
    };
    verifier(traits)
}

/* ---------- Ce que la page appelle ---------- */
pub const FONCTIONS: &[&str] = &["tracer", "remplir"];
pub fn constantes() -> Val {
    SCHEMAS.with(Val::clone)
}
pub fn appeler(f: &str, a: &[Val]) -> Res {
    Ok(match f {
        "tracer" => {
            let mode = js::chaine(arg(a, 0));
            if definition(&mode).is_none() { return Err(Erreur::message(format!("mode de tracé inconnu : {mode}"))); }
            let img = arg(a, 1);
            let gris = if js::vrai(img.champ("rgba")) && !js::vrai(img.champ("gris")) { couleurs::gris(img) } else { Gris::from(img) };
            let o = arg(a, 3);
            let echelle = o.champ("echelle");
            let echelle = if echelle.indefini() { 1.0 } else { js::nombre(echelle) };
            tracer(&mode, &gris, arg(a, 2), js::nombre(o.champ("mmParPx")), echelle)?.into()
        }
        // les traits ajoutés seuls : ui/moteur.js les met après ceux de la forme
        "remplir" => remplir(&crate::types::traits(arg(a, 0)), arg(a, 1).texte().unwrap_or(""), js::nombre(arg(a, 2)), js::nombre(arg(a, 3)))?.into(),
        _ => unreachable!(),
    })
}
