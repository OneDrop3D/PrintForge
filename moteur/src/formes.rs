//! Les formes toutes faites (StyloFormes) : cœurs, étoiles, bulles, gâteau…
//! Unités : mm, y vers le haut ; un trait fermé finit sur son premier point, prêt pour le remplissage.
use crate::erreur::{Erreur, Res};
use crate::geo::{self, IDENTITE};
use crate::js::{self, borner, hypot, max, min};
use crate::types::{Forme, Trait};
use crate::valeur::{Pt, Val};
use crate::{arg, json, objet};
use std::f64::consts::PI;

const TOL: f64 = 0.02;
const TAU: f64 = 2.0 * PI;

thread_local! { static TABLE: Val = json::donnees(include_str!("donnees/formes.json")); }

/* ---------- Réglages ---------- */
fn trouver(genre: &Val) -> Res<Val> {
    TABLE.with(|t| {
        let l = t.champ("TYPES").elements();
        let trouve = genre.texte().and_then(|id| l.iter().find(|x| x.champ("id").texte() == Some(id)));
        trouve.cloned().ok_or_else(|| Erreur::message(format!("forme inconnue : {}", js::chaine(genre))))
    })
}
fn defauts(genre: &Val) -> Res {
    let t = trouver(genre)?;
    Ok(Val::Objet(t.champ("reglages").elements().iter().map(|r| (js::chaine(r.champ("id")).into(), r.champ("defaut").clone())).collect()))
}
/// Les valeurs reçues (la page peut donner des chaînes), bornées ; sinon celles d'origine.
fn lire(t: &Val, valeurs: &Val) -> Res {
    let mut v = objet! {};
    for r in t.champ("reglages").elements().iter() {
        let id = js::chaine(r.champ("id"));
        if matches!(valeurs, Val::Nul) {
            return Err(Erreur::message(format!("Cannot read properties of null (reading '{id}')")));
        }
        let x = valeurs.champ(&id);
        let defaut = r.champ("defaut");
        let valeur = match r.champ("type").texte() {
            Some("choix") => {
                let connu = x.texte().is_some() && r.champ("choix").elements().iter().any(|c| c.champ("id").texte() == x.texte());
                if connu { x } else { defaut }.clone()
            }
            Some("case") => if x.booleen().is_some() { x } else { defaut }.clone(),
            _ => {
                let n = js::nombre(x);
                if x.texte() != Some("") && !x.absent() && n.is_finite() {
                    Val::Num(borner(n, [js::nombre(r.champ("min")), js::nombre(r.champ("max"))]))
                } else {
                    defaut.clone()
                }
            }
        };
        v.poser(id, valeur);
    }
    Ok(v)
}

/* ---------- Outils de dessin ---------- */
/// Un arc d'ellipse de a0 à a1, à TOL près ; ses points extrêmes (angles multiples de 90°) en font partie : la forme
/// garde sa largeur et sa hauteur exactes.
fn arc(cx: f64, cy: f64, rx: f64, ry: f64, a0: f64, a1: f64) -> Vec<Pt> {
    let r = max(max(rx, ry), TOL);
    let pas = 2.0 * max(-1.0, 1.0 - TOL / r).acos();
    let n = max(2.0, ((a1 - a0).abs() / pas).ceil()) as usize;
    let mut angles: Vec<f64> = (0..=n).map(|i| a0 + (a1 - a0) * i as f64 / n as f64).collect();
    let (bas, haut) = if a0 < a1 { (a0, a1) } else { (a1, a0) };
    let mut k = (bas / (TAU / 4.0)).ceil();
    while k * TAU / 4.0 < haut {
        if k * TAU / 4.0 > bas { angles.push(k * TAU / 4.0); }
        k += 1.0;
    }
    if a1 > a0 { angles.sort_by(|u, v| u.total_cmp(v)) } else { angles.sort_by(|u, v| v.total_cmp(u)) }
    angles.iter().map(|a| [cx + rx * a.cos(), cy + ry * a.sin()]).collect()
}
/// Les points en double (bouts d'arcs qui se touchent) retirés.
fn net(pts: &[Pt]) -> Vec<Pt> {
    pts.iter().enumerate().filter(|(i, p)| *i == 0 || hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1e-9).map(|(_, p)| *p).collect()
}
fn ferme(pts: &[Pt]) -> Trait {
    let mut p = net(pts);
    if p.len() > 1 && hypot(p[0][0] - p[p.len() - 1][0], p[0][1] - p[p.len() - 1][1]) < 1e-9 { p.pop(); }
    if let Some(&d) = p.first() { p.push(d); }
    Trait::new(p, true)
}
fn ouvert(pts: &[Pt]) -> Trait {
    Trait::new(net(pts), false)
}
/// Un chemin SVG (y vers le haut) en traits, à TOL près.
fn chemin(d: &str) -> Res<Vec<Trait>> {
    let l = geo::aplatir(&geo::analyser_d(d), &IDENTITE, TOL, f64::INFINITY)?;
    Ok(l.into_iter().map(|t| if t.ferme { ferme(&t.points[..t.points.len().saturating_sub(1)]) } else { t }).collect())
}
/// Des traits mis à l'échelle d'une boîte l × h (l ou h nul : seulement l'autre) et centrés.
fn ajuster(mut traits: Vec<Trait>, l: f64, h: f64) -> Vec<Trait> {
    let Some(b) = geo::boite(&traits) else { return traits };
    let sx = (js::vrai(&Val::Num(l)) && b.x1 > b.x0).then(|| l / (b.x1 - b.x0));
    let sy = (js::vrai(&Val::Num(h)) && b.y1 > b.y0).then(|| h / (b.y1 - b.y0));
    let (kx, ky) = (sx.or(sy).unwrap_or(1.0), sy.or(sx).unwrap_or(1.0));
    let (cx, cy) = ((b.x0 + b.x1) / 2.0, (b.y0 + b.y1) / 2.0);
    for p in traits.iter_mut().flat_map(|t| t.points.iter_mut()) {
        *p = [(p[0] - cx) * kx, (p[1] - cy) * ky];
    }
    traits
}
/// Un rectangle à coins arrondis, centré en (cx ; cy).
fn rect(cx: f64, cy: f64, w: f64, h: f64, r: f64) -> Vec<Pt> {
    let r = borner(r, [0.0, min(w, h) / 2.0]);
    let (x, y) = (w / 2.0, h / 2.0);
    if r == 0.0 || r.is_nan() {
        return vec![[cx - x, cy - y], [cx + x, cy - y], [cx + x, cy + y], [cx - x, cy + y]];
    }
    [
        arc(cx + x - r, cy - y + r, r, r, -TAU / 4.0, 0.0),
        arc(cx + x - r, cy + y - r, r, r, 0.0, TAU / 4.0),
        arc(cx - x + r, cy + y - r, r, r, TAU / 4.0, TAU / 2.0),
        arc(cx - x + r, cy - y + r, r, r, TAU / 2.0, 3.0 * TAU / 4.0),
    ]
    .concat()
}
/// Une goutte (une flamme) : pointe en haut, ronde en bas ; courbe x = sin t · sin(t/2), y = cos t.
fn goutte(cx: f64, cy: f64, w: f64, h: f64) -> Vec<Pt> {
    (0..192)
        .map(|i| {
            let t = f64::from(i) / 192.0 * TAU;
            [cx + t.sin() * (t / 2.0).sin() * w / 1.5396, cy + t.cos() * h / 2.0]
        })
        .collect()
}
/// Une bosse ronde de p à q, vers l'extérieur (gonfle 0 : un demi-cercle) ; l'intérieur est à gauche.
fn bosse(p: Pt, q: Pt, gonfle: f64) -> Vec<Pt> {
    let m = [(p[0] + q[0]) / 2.0, (p[1] + q[1]) / 2.0];
    let r = hypot(q[0] - p[0], q[1] - p[1]) / 2.0;
    let u = [(q[0] - p[0]) / (2.0 * r), (q[1] - p[1]) / (2.0 * r)];
    let c = [m[0] - u[1] * r * gonfle, m[1] + u[0] * r * gonfle]; // centre poussé vers l'intérieur
    let rayon = hypot(p[0] - c[0], p[1] - c[1]);
    let a0 = (p[1] - c[1]).atan2(p[0] - c[0]);
    let mut a1 = (q[1] - c[1]).atan2(q[0] - c[0]);
    while a1 <= a0 { a1 += TAU; }
    let mut l = arc(c[0], c[1], rayon, rayon, a0, a1);
    if let Some(d) = l.last_mut() { *d = q; }
    l
}
/// Des bosses d'une ancre à la suivante, en boucle (le premier point de chaque bosse, déjà posé, sauté).
fn bosses(ancres: &[Pt], gonfle: f64) -> Vec<Pt> {
    let n = ancres.len();
    (0..n).flat_map(|i| bosse(ancres[i], ancres[(i + 1) % n], gonfle).into_iter().skip(usize::from(i > 0))).collect()
}

/* ---------- Les dessins ---------- */
// y vers le haut, boîte 100 × 91 : pointe en bas, lobes, creux en haut
const COEUR_CLASSIQUE: &str = "M50 0C44 10 4 36 2 62C0 80 13 92 28 91C40 90 48 81 50 72C52 81 60 90 72 91C87 92 100 80 98 62C96 36 56 10 50 0Z";
const COEUR_ROND: &str = "M50 0C38 14 0 38 0 64C0 80 12 90 26 90C38 90 46 82 50 74C54 82 62 90 74 90C88 90 100 80 100 64C100 38 62 14 50 0Z";

/// Une flèche le long de son axe : un contour fermé, ou un trait et ses pointes.
fn fleche(modele: &str, l: f64, e: f64, p: f64, courbure: f64) -> Vec<Trait> {
    let (courbe, double) = (modele == "courbe", modele == "double");
    let th = borner(courbure, [10.0, 300.0]) * PI / 180.0;
    let r = if courbe { l / (2.0 * (min(th, PI) / 2.0).sin()) } else { 0.0 };
    let long_axe = if courbe { r * th } else { l };
    let p = min(p, long_axe * if double { 0.45 } else { 0.9 });
    let ax = |s: f64| if courbe { let a = PI / 2.0 + th / 2.0 - th * s; [r * a.cos(), r * a.sin()] } else { [-l / 2.0 + l * s, 0.0] };
    let tan = |s: f64| if courbe { let a = PI / 2.0 + th / 2.0 - th * s; [a.sin(), -a.cos()] } else { [1.0, 0.0] };
    let n = if courbe { max(8.0, (th / (2.0 * max(-1.0, 1.0 - TOL / r).acos())).ceil()) } else { 1.0 };
    // le corps va de « de » à « a »
    let de = if double { p / long_axe } else { 0.0 };
    let a = 1.0 - p / long_axe;
    let echantillons = |s0: f64, s1: f64| {
        let k = max(1.0, (n * (s1 - s0)).ceil()) as usize;
        (0..=k).map(|i| s0 + (s1 - s0) * i as f64 / k as f64).collect::<Vec<_>>()
    };
    let cote = |c: Pt, t: Pt, d: f64| [c[0] - t[1] * d, c[1] + t[0] * d];
    let decale = |s: f64, d: f64| cote(ax(s), tan(s), d);
    let demi = max(max(e * 0.95, p * 0.55), e / 2.0 + 2.0); // la demi-largeur de la tête
    let tete = |s: f64, sens: f64| {
        let (c, t) = (ax(s), tan(s));
        let t = [t[0] * sens, t[1] * sens];
        (c, t, [c[0] + t[0] * p, c[1] + t[1] * p])
    };
    let fin = tete(a, 1.0);
    let debut = double.then(|| tete(de, -1.0));
    if e <= 0.0 { // un simple trait et ses pointes en V, au bout de l'axe
        let v = |s: f64, sens: f64| {
            let (b, t) = (ax(s), tan(s));
            let t = [t[0] * sens, t[1] * sens];
            let c = [b[0] - t[0] * p, b[1] - t[1] * p];
            ouvert(&[cote(c, t, p / 2.0), b, cote(c, t, -p / 2.0)])
        };
        let axe: Vec<Pt> = echantillons(0.0, 1.0).iter().map(|s| ax(*s)).collect();
        let mut sortie = vec![ouvert(&axe), v(1.0, 1.0)];
        if double { sortie.push(v(0.0, -1.0)); }
        return sortie;
    }
    let mut pts: Vec<Pt> = echantillons(de, a).iter().map(|s| decale(*s, e / 2.0)).collect();
    pts.extend([cote(fin.0, fin.1, demi), fin.2, cote(fin.0, fin.1, -demi)]);
    pts.extend(echantillons(de, a).iter().rev().map(|s| decale(*s, -e / 2.0)));
    if let Some(d) = debut { pts.extend([cote(d.0, d.1, demi), d.2, cote(d.0, d.1, -demi)]); }
    vec![ferme(&pts)]
}

/// Une rangée de ronds qui se chevauchent, plus gros au milieu, posés sur un fond plat ; le contour suit le haut de
/// chaque rond jusqu'à sa rencontre avec le suivant.
fn nuage(n: usize, k: f64) -> Vec<Pt> {
    let pas = 1.3 * k / (n as f64 - 1.0);
    let mut ronds: Vec<(f64, f64, f64)> = (0..n) // (x, r, y)
        .map(|i| {
            let u = 2.0 * i as f64 / (n as f64 - 1.0) - 1.0;
            (u * 0.65 * k, pas * (0.64 + 0.4 * (1.0 - u * u)), 0.0)
        })
        .collect();
    let r0 = ronds.iter().fold(f64::INFINITY, |m, c| min(m, c.1));
    for c in &mut ronds { c.2 = (c.1 - r0) * 1.3; } // les ronds des bouts touchent le fond
    // le point haut où deux ronds se coupent
    let haut = |(ax, ar, ay): (f64, f64, f64), (bx, br, by): (f64, f64, f64)| {
        let d = hypot(bx - ax, by - ay);
        let l = (ar * ar - br * br + d * d) / (2.0 * d);
        let e = max(0.0, ar * ar - l * l).sqrt();
        [ax + (bx - ax) * l / d - (by - ay) * e / d, ay + (by - ay) * l / d + (bx - ax) * e / d]
    };
    let angle = |(x, _, y): (f64, f64, f64), p: Pt| (p[1] - y).atan2(p[0] - x);
    (0..n)
        .flat_map(|i| {
            let c = ronds[i];
            let a0 = if i > 0 { angle(c, haut(ronds[i - 1], c)) } else { PI };
            let a1 = if i < n - 1 { angle(c, haut(c, ronds[i + 1])) } else { 0.0 };
            arc(c.0, c.2, c.1, c.1, a0, a1).into_iter().skip(usize::from(i > 0))
        })
        .collect()
}

/// Le nuage d'une bulle de pensée : des bosses tout autour d'une ellipse.
fn nuage_pensee(k: f64) -> Vec<Pt> {
    let ancres: Vec<Pt> = (0..9).map(|i| { let a = TAU * f64::from(i) / 9.0 + 0.2; [a.cos() * k, a.sin() * 0.62 * k] }).collect();
    bosses(&ancres, 0.3)
}

/// Une bulle de BD : ronde ou carrée avec sa queue, ou un nuage de pensée et ses petites bulles.
fn bulle(w: f64, h: f64, lq: f64, queue: f64, modele: &str) -> Vec<Trait> {
    let q = queue / 100.0;
    let sens = if q == 0.0 || q.is_nan() { -1.0 } else { q.signum() };
    if modele == "pensee" {
        let mut traits = ajuster(vec![ferme(&nuage_pensee(w / 2.0))], w, h);
        if lq > 0.0 {
            let x = q * w * 0.35;
            let d = max(2.0, min(w, h) * 0.12);
            traits.push(ferme(&arc(x + sens * lq * 0.35, -h / 2.0 - lq * 0.35, d / 2.0, d / 2.0, 0.0, TAU)));
            traits.push(ferme(&arc(x + sens * lq * 0.8, -h / 2.0 - lq * 0.85, d / 3.2, d / 3.2, 0.0, TAU)));
        }
        return traits;
    }
    let demi = min(w * 0.08, 6.0);
    let pied = borner(q * w * 0.3, [-(w * 0.35 - demi), w * 0.35 - demi]);
    let bout = [pied + sens * max(lq * 0.6, w * 0.08) * 1.2, -h / 2.0 - lq];
    if modele == "carree" {
        let r = min(w, h) * 0.15;
        let (x, y) = (w / 2.0, h / 2.0);
        let mut tour = [
            vec![[pied + demi, -y]],
            arc(x - r, -y + r, r, r, -TAU / 4.0, 0.0),
            arc(x - r, y - r, r, r, 0.0, TAU / 4.0),
            arc(-x + r, y - r, r, r, TAU / 4.0, TAU / 2.0),
            arc(-x + r, -y + r, r, r, TAU / 2.0, 3.0 * TAU / 4.0),
            vec![[pied - demi, -y]],
        ]
        .concat();
        if lq > 0.0 { tour.push(bout); }
        return vec![ferme(&tour)];
    }
    let (rx, ry) = (w / 2.0, h / 2.0);
    let angle = |x: f64| -borner(x / rx, [-1.0, 1.0]).acos(); // l'angle du bas de l'ellipse à l'abscisse x
    if lq > 0.0 {
        let mut tour = arc(0.0, 0.0, rx, ry, angle(pied + demi), angle(pied - demi) + TAU);
        tour.push(bout);
        vec![ferme(&tour)]
    } else {
        vec![ferme(&arc(0.0, 0.0, rx, ry, 0.0, TAU))]
    }
}

/// Un cadre : un trait, deux traits, des festons ou des coins ornés.
fn cadre(w: f64, h: f64, ecart: f64, modele: &str) -> Vec<Trait> {
    let e = min(ecart, min(w, h) / 6.0);
    let simple = |w, h| ferme(&rect(0.0, 0.0, w, h, 0.0));
    if modele == "simple" { return vec![simple(w, h)]; }
    if modele == "double" { return vec![simple(w, h), simple(w - 2.0 * e, h - 2.0 * e)]; }
    if modele == "feston" { // des demi-cercles vers l'extérieur, autant que la place en laisse, et un trait dedans
        let d = max(3.0, e * 3.0);
        let (nx, ny) = (max(2.0, js::arrondi(w / d)) as usize, max(2.0, js::arrondi(h / d)) as usize);
        let (x, y) = (w / 2.0 - d / 4.0, h / 2.0 - d / 4.0);
        let cote = |a: Pt, b: Pt, n: usize| (0..n).map(move |i| [a[0] + (b[0] - a[0]) * i as f64 / n as f64, a[1] + (b[1] - a[1]) * i as f64 / n as f64]);
        let coins: Vec<Pt> = cote([-x, -y], [x, -y], nx)
            .chain(cote([x, -y], [x, y], ny))
            .chain(cote([x, y], [-x, y], nx))
            .chain(cote([-x, y], [-x, -y], ny))
            .collect();
        return ajuster(vec![ferme(&bosses(&coins, 0.0)), simple(2.0 * x - d, 2.0 * y - d)], w, h);
    }
    // coins ornés : les coins creusés en quart de cercle, deux fois, et un rond dans chaque coin
    let r = max(e * 3.0, min(w, h) * 0.1);
    let (x, y) = (w / 2.0, h / 2.0);
    let creux = |rr: f64, d: f64| {
        [
            arc(x, -y, rr, rr, TAU / 2.0 - d, TAU / 4.0 + d),
            arc(x, y, rr, rr, 3.0 * TAU / 4.0 - d, TAU / 2.0 + d),
            arc(-x, y, rr, rr, -d, -TAU / 4.0 + d),
            arc(-x, -y, rr, rr, TAU / 4.0 - d, d),
        ]
        .concat()
    };
    let mut sortie = vec![ferme(&creux(r, 0.0)), ferme(&creux(r + e, (e / (r + e)).asin()))];
    for (sx, sy) in [(1.0, 1.0), (-1.0, 1.0), (-1.0, -1.0), (1.0, -1.0)] {
        sortie.push(ferme(&arc(sx * (x - r * 0.3), sy * (y - r * 0.3), r * 0.16, r * 0.16, 0.0, TAU)));
    }
    sortie
}

/// Un gâteau d'anniversaire : un plat, des étages, une frise de glaçage, des bougies et leurs flammes (cotes en parts de k).
fn gateau(largeur: f64, etages: f64, bougies: f64, decor: bool) -> Vec<Trait> {
    let k = largeur / 1.24;
    let n = js::arrondi(etages);
    let b = js::arrondi(bougies);
    let mut traits = vec![ouvert(&[[-0.62 * k, 0.0], [0.62 * k, 0.0]])]; // le plat fait la largeur
    let (mut y, mut w) = (0.02 * k, k);
    for i in 0..n as usize {
        let h = (0.36 - 0.05 * i as f64) * k;
        traits.push(ferme(&rect(0.0, y + h / 2.0, w, h, 0.035 * k)));
        if decor { // des gouttes de glaçage pendues sous le haut de l'étage
            let m = max(3.0, js::arrondi(w / (0.11 * k)));
            let pas = w / m;
            let haut = y + h - 0.07 * k;
            let pts: Vec<Pt> = (0..m as usize)
                .flat_map(|j| arc(-w / 2.0 + pas * (j as f64 + 0.5), haut, pas / 2.0, pas * 0.42, TAU / 2.0, TAU).into_iter().skip(usize::from(j > 0)))
                .collect();
            traits.push(ouvert(&pts));
        }
        y += h;
        if (i as f64) < n - 1.0 { w -= 0.24 * k; }
    }
    if b > 0.0 {
        let pas = w / (b + 1.0);
        let cw = min(0.055 * k, pas * 0.45);
        let (ch, meche, fh) = (0.2 * k, 0.03 * k, 0.15 * k);
        for j in 1..=b as usize {
            let x = -w / 2.0 + pas * j as f64;
            traits.push(ferme(&rect(x, y + ch / 2.0, cw, ch, 0.0)));
            traits.push(ouvert(&[[x, y + ch], [x, y + ch + meche]]));
            traits.push(ferme(&goutte(x, y + ch + meche + fh / 2.0, max(cw * 1.5, 0.05 * k), fh)));
        }
    }
    traits
}

fn dessin(id: &str, v: &Val) -> Res<Vec<Trait>> {
    let n = |k: &str| v.champ(k).num().unwrap_or(f64::NAN);
    let t = |k: &str| v.champ(k).texte().unwrap_or("");
    let ligne_brisee = |l: f64, k: f64, y: &dyn Fn(usize, f64) -> f64| {
        let pts: Vec<Pt> = (0..=k as usize).map(|i| [-l / 2.0 + l * i as f64 / k, y(i, k)]).collect();
        vec![ouvert(&pts)]
    };
    Ok(match id {
        "rectangle" => vec![ferme(&rect(0.0, 0.0, n("largeur"), n("hauteur"), n("rayon")))],
        "ellipse" => vec![ferme(&arc(0.0, 0.0, n("largeur") / 2.0, n("hauteur") / 2.0, 0.0, TAU))],
        "cercle" => vec![ferme(&arc(0.0, 0.0, n("diametre") / 2.0, n("diametre") / 2.0, 0.0, TAU))],
        "triangle" => {
            let (l, h) = (n("largeur"), n("hauteur"));
            vec![ferme(&[[-l / 2.0, -h / 2.0], [l / 2.0, -h / 2.0], [n("sommet") / 100.0 * l / 2.0, h / 2.0]])]
        }
        "polygone" => {
            let c = js::arrondi(n("cotes"));
            let a0 = -TAU / 4.0 - PI / c;
            let taille = n("taille");
            let pts: Vec<Pt> = (0..c as usize).map(|i| { let a = a0 + i as f64 * TAU / c; [a.cos() * taille / 2.0, a.sin() * taille / 2.0] }).collect();
            vec![ferme(&pts)]
        }
        "etoile" => {
            let b = js::arrondi(n("branches"));
            let grand = n("taille") / 2.0;
            let petit = grand * n("creux") / 100.0;
            let pts: Vec<Pt> = (0..2 * b as usize)
                .map(|i| {
                    let a = TAU / 4.0 + i as f64 * PI / b;
                    let k = if i % 2 == 1 { petit } else { grand };
                    [a.cos() * k, a.sin() * k]
                })
                .collect();
            vec![ferme(&pts)]
        }
        "coeur" => {
            let traits = if t("modele") == "elance" {
                let pts: Vec<Pt> = (0..720)
                    .map(|i| {
                        let a = f64::from(i) / 720.0 * TAU;
                        [16.0 * a.sin().powf(3.0), 13.0 * a.cos() - 5.0 * (2.0 * a).cos() - 2.0 * (3.0 * a).cos() - (4.0 * a).cos()]
                    })
                    .collect();
                vec![ferme(&pts)]
            } else {
                chemin(if t("modele") == "rond" { COEUR_ROND } else { COEUR_CLASSIQUE })?
            };
            ajuster(traits, n("largeur"), n("hauteur"))
        }
        "goutte" => ajuster(vec![ferme(&goutte(0.0, 0.0, n("largeur"), n("hauteur")))], n("largeur"), n("hauteur")),
        "eclair" => ajuster(vec![ferme(&[[0.56, 1.0], [0.16, 0.44], [0.47, 0.44], [0.3, 0.0], [0.86, 0.6], [0.54, 0.6], [0.82, 1.0]])], n("largeur"), n("hauteur")),
        "ligne" => vec![ouvert(&[[-n("longueur") / 2.0, 0.0], [n("longueur") / 2.0, 0.0]])],
        "fleche" => fleche(t("modele"), n("longueur"), n("epaisseur"), n("pointe"), n("courbure")),
        "spirale" => {
            let fin = n("tours") * TAU;
            let b = n("diametre") / 2.0 / fin;
            let sens = if t("sens") == "inverse" { 1.0 } else { -1.0 };
            let mut pts = vec![[0.0, 0.0]];
            let mut a = 0.0;
            while a < fin {
                a = min(fin, a + min(0.3, 2.0 * (2.0 * TOL / max(b * a, 0.05)).sqrt()));
                pts.push([a.cos() * b * a, sens * a.sin() * b * a]);
            }
            vec![ouvert(&pts)]
        }
        "vague" => {
            let (amp, vagues) = (n("amplitude"), n("vagues"));
            ligne_brisee(n("longueur"), (vagues * 64.0).ceil(), &|i, k| amp / 2.0 * (TAU * vagues * i as f64 / k).sin())
        }
        "zigzag" => {
            let amp = n("amplitude");
            ligne_brisee(n("longueur"), 2.0 * js::arrondi(n("dents")), &|i, _| if i % 2 == 1 { amp / 2.0 } else { -amp / 2.0 })
        }
        "nuage" => ajuster(vec![ferme(&nuage(js::arrondi(n("bosses")) as usize, n("largeur") / 2.0))], n("largeur"), n("hauteur")),
        "bulle" => bulle(n("largeur"), n("hauteur"), n("longueurQueue"), n("queue"), t("modele")),
        "cadre" => cadre(n("largeur"), n("hauteur"), n("ecart"), t("modele")),
        "gateau" => gateau(n("largeur"), n("etages"), n("bougies"), v.champ("decor").booleen() == Some(true)),
        _ => Vec::new(),
    })
}

/// La forme d'un type, pour des valeurs (bornées ; absentes : celles d'origine).
fn forme(genre: &Val, valeurs: &Val) -> Res<Forme> {
    let t = trouver(genre)?;
    let v = lire(&t, valeurs)?;
    let mut traits = dessin(genre.texte().unwrap_or(""), &v)?;
    traits.retain(|x| x.points.len() > 1);
    let b = geo::boite(&traits);
    Ok(geo::centrer(traits, false, b))
}

/* ---------- SVG ---------- */
/// `+v.toFixed(2)`
fn court(v: f64) -> String {
    js::chiffres(js::fixe(v, 2).parse().unwrap_or(f64::NAN))
}
// `trait_` : l'épaisseur telle qu'écrite dans stroke-width (la page peut l'avoir donnée en texte)
fn svg_texte(f: &Forme, m: f64, trait_: &str) -> String {
    let (x, y) = (-f.l / 2.0 - m, -f.h / 2.0 - m);
    let mut d = String::new();
    for t in &f.traits {
        d.push('M');
        for (i, p) in t.points.iter().enumerate() {
            if i > 0 { d.push('L'); }
            d.push_str(&court(p[0]));
            d.push(' ');
            d.push_str(&court(-p[1]));
        }
        if t.ferme { d.push('Z'); }
    }
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"{} {} {} {}\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"{trait_}\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"{d}\"/></svg>",
        court(x), court(y), court(f.l + 2.0 * m), court(f.h + 2.0 * m)
    )
}
/// Une forme en SVG (y retourné, unités : mm), traits en currentColor.
pub fn svg(f: &Forme, epaisseur: f64) -> String {
    svg_texte(f, epaisseur, &js::chiffres(epaisseur))
}

/* ---------- Ce que la page appelle ---------- */
pub const FONCTIONS: &[&str] = &["defauts", "forme", "svg", "apercu"];
pub fn constantes() -> Val {
    TABLE.with(Val::clone)
}
pub fn appeler(f: &str, a: &[Val]) -> Res {
    Ok(match f {
        "defauts" => defauts(arg(a, 0))?,
        "forme" => forme(arg(a, 0), arg(a, 1))?.into(),
        "svg" => {
            let v = arg(a, 0);
            if v.absent() { return Err(Erreur::message("Cannot read properties of undefined (reading 'l')")); }
            let e = arg(a, 1).champ("epaisseur");
            let f = Forme::from(v);
            if e.indefini() { svg(&f, 1.0).into() } else { svg_texte(&f, js::nombre(e), &js::chaine(e)).into() }
        }
        "apercu" => svg(&forme(arg(a, 0), arg(a, 1))?, 1.0).into(),
        _ => unreachable!(),
    })
}
