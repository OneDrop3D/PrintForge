//! La séparation d'une image en couleurs (StyloCouleurs). Une image en couleurs : { w, h, rgba }, 4 octets par pixel ;
//! grise : { w, h, gris }.
// `!(a > b)` garde le sens voulu avec NaN ; les boucles à indice suivent la référence
#![allow(clippy::neg_cmp_op_on_partial_ord, clippy::needless_range_loop, clippy::nonminimal_bool)]
use crate::erreur::{Erreur, Res};
use crate::js::{self, borner, hypot};
use crate::types::Gris;
use crate::valeur::Val;
use crate::{arg, json, objet, svg};
use std::borrow::Cow;
use std::collections::HashSet;
use std::f64::consts::PI;
use std::rc::Rc;

/// Une couche d'une image séparée : sa couleur (RRGGBB), sa part de l'image, l'angle de ses hachures (CMJN), ses tons.
#[derive(Clone, Debug)]
pub struct Couche { pub hex: String, pub part: f64, pub angle: Option<f64>, pub img: Gris }

/// Au-delà, l'image n'est pas lue (elle ne donne aucune couche) : la mémoire serait pleine.
const PIXELS_MAX: f64 = 4e7;

fn normal(c: &str) -> String {
    svg::hex(c, false).filter(|h| !h.is_empty()).unwrap_or_else(|| "000000".into())
}
fn vers_hex(v: [f64; 3]) -> String {
    v.iter().map(|x| format!("{:02X}", js::arrondi(borner(*x, [0.0, 255.0])) as u8)).collect()
}

/* ---------- Lab et CIEDE2000 ---------- */
type Lab = [f64; 3];
fn lin(c: f64) -> f64 {
    if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
}
fn f(t: f64) -> f64 {
    if t > 216.0 / 24389.0 { t.cbrt() } else { (24389.0 / 27.0 * t + 16.0) / 116.0 }
}
/// sRGB (0 → 255) vers Lab, blanc D65
#[allow(clippy::excessive_precision)]
fn lab_rvb([r, g, b]: [f64; 3]) -> Lab {
    let (r, v, b) = (lin(r / 255.0), lin(g / 255.0), lin(b / 255.0));
    let fx = f((0.4124564 * r + 0.3575761 * v + 0.1804375 * b) / 0.95047);
    let fy = f(0.2126729 * r + 0.7151522 * v + 0.0721750 * b);
    let fz = f((0.0193339 * r + 0.1191920 * v + 0.9503041 * b) / 1.08883);
    [116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz)]
}
fn rvb(hex: &str) -> [f64; 3] {
    let h = normal(hex);
    std::array::from_fn(|i| h.get(2 * i..2 * i + 2).map_or(f64::NAN, |x| js::parse_int(x, 16)))
}
pub fn lab(hex: &str) -> [f64; 3] {
    lab_rvb(rvb(hex))
}
/// CIEDE2000 (Sharma, Wu et Dalal, 2005), kL = kC = kH = 1.
pub fn delta_e([l1, a1, b1]: Lab, [l2, a2, b2]: Lab) -> f64 {
    let deg = PI / 180.0;
    let c7 = ((hypot(a1, b1) + hypot(a2, b2)) / 2.0).powf(7.0);
    let vingt_cinq = 6103515625.0; // 25 ** 7
    let g = 0.5 * (1.0 - (c7 / (c7 + vingt_cinq)).sqrt());
    let (a1p, a2p) = ((1.0 + g) * a1, (1.0 + g) * a2);
    let (c1p, c2p) = (hypot(a1p, b1), hypot(a2p, b2));
    let teinte = |b: f64, a: f64| if b == 0.0 && a == 0.0 { 0.0 } else { (b.atan2(a) / deg + 360.0) % 360.0 };
    let (h1, h2) = (teinte(b1, a1p), teinte(b2, a2p));
    let produit = c1p * c2p;
    let (mut dh, mut hm) = (0.0, h1 + h2);
    if produit != 0.0 && !produit.is_nan() {
        dh = h2 - h1;
        if dh > 180.0 { dh -= 360.0; } else if dh < -180.0 { dh += 360.0; }
        hm = if (h1 - h2).abs() <= 180.0 { (h1 + h2) / 2.0 } else if h1 + h2 < 360.0 { (h1 + h2 + 360.0) / 2.0 } else { (h1 + h2 - 360.0) / 2.0 };
    }
    let (dl, dc) = (l2 - l1, c2p - c1p);
    let dgh = 2.0 * produit.sqrt() * (dh * deg / 2.0).sin();
    let lm = (l1 + l2) / 2.0;
    let cm7 = ((c1p + c2p) / 2.0).powf(7.0);
    let cm = (c1p + c2p) / 2.0;
    let t = 1.0 - 0.17 * ((hm - 30.0) * deg).cos() + 0.24 * (2.0 * hm * deg).cos() + 0.32 * ((3.0 * hm + 6.0) * deg).cos() - 0.20 * ((4.0 * hm - 63.0) * deg).cos();
    let l50 = (lm - 50.0) * (lm - 50.0);
    let sl = 1.0 + 0.015 * l50 / (20.0 + l50).sqrt();
    let (sc, sh) = (1.0 + 0.045 * cm, 1.0 + 0.015 * cm * t);
    let x = (hm - 275.0) / 25.0;
    let rt = -2.0 * (cm7 / (cm7 + vingt_cinq)).sqrt() * (60.0 * (-(x * x)).exp() * deg).sin();
    let carre = |v: f64| v * v;
    (carre(dl / sl) + carre(dc / sc) + carre(dgh / sh) + rt * (dc / sc) * (dgh / sh)).sqrt()
}
/// Une couleur de la page : [L, a, b], ou un hex.
fn couleur(v: &Val) -> Lab {
    if v.est_liste() {
        let n = v.nombres();
        std::array::from_fn(|i| n.get(i).copied().unwrap_or(f64::NAN))
    } else if v.absent() {
        lab("")
    } else {
        lab(&js::chaine(v))
    }
}
fn texte_couleur(v: &Val) -> String {
    if v.absent() { String::new() } else { js::chaine(v) }
}
/// L'id du stylo dont la couleur est la plus proche ; Null s'il n'y en a pas.
fn plus_proche(hex: &Val, stylos: &Val) -> Val {
    let (mut meilleur, mut d) = (Val::Nul, f64::INFINITY);
    for s in stylos.elements().iter() {
        let e = delta_e(couleur(hex), couleur(s.champ("couleur")));
        if e < d { (d, meilleur) = (e, s.champ("id").clone()); }
    }
    meilleur
}
/// Les ids, du plus clair au plus foncé : les encres claires d'abord, la noire en dernier.
fn ordre_clair_fonce(stylos: &Val) -> Val {
    let mut l: Vec<(f64, f64, Val)> = stylos.elements().iter().enumerate().map(|(i, s)| (lab(&texte_couleur(s.champ("couleur")))[0], i as f64, s.champ("id").clone())).collect();
    js::trier(&mut l, |a, b| {
        let d = b.0 - a.0;
        if d == 0.0 || d.is_nan() { a.1 - b.1 } else { d }
    });
    Val::Liste(l.into_iter().map(|x| x.2).collect())
}

/* ---------- Images ---------- */
/// Les pixels d'une image, lus en R, V, B, la transparence posée sur du blanc.
struct Lecture<'a> { octets: Cow<'a, [u8]>, rgba: bool, w: f64, h: f64 }
impl<'a> Lecture<'a> {
    fn new(img: &'a Val) -> Self {
        let rgba = js::vrai(img.champ("rgba"));
        let v = img.champ(if rgba { "rgba" } else { "gris" });
        let octets = match v.octets() {
            Some(o) => Cow::Borrowed(o.as_slice()),
            None => Cow::Owned(v.nombres().iter().map(|x| js::pixel(*x)).collect()),
        };
        Lecture { octets, rgba, w: js::nombre(img.champ("w")), h: js::nombre(img.champ("h")) }
    }
    /// (w, h) en pixels ; None pour une image vide, absurde ou trop grande
    fn taille(&self) -> Option<(usize, usize)> {
        let (w, h) = (self.w, self.h);
        (w >= 0.0 && h >= 0.0 && w * h <= PIXELS_MAX && w <= PIXELS_MAX && h <= PIXELS_MAX && w.fract() == 0.0 && h.fract() == 0.0).then_some((w as usize, h as usize))
    }
    fn lire(&self, i: usize) -> [f64; 3] {
        let o = |j: usize| self.octets.get(j).map_or(f64::NAN, |v| f64::from(*v));
        if self.rgba {
            let a = o(4 * i + 3) / 255.0;
            std::array::from_fn(|c| o(4 * i + c) * a + 255.0 * (1.0 - a))
        } else {
            [o(i); 3]
        }
    }
}
/// Le calcul fait une seule fois pour une image que la page a gardée.
fn memo<T: Clone + 'static>(img: &Val, cle: &str, calcul: impl FnOnce() -> T) -> T {
    match img.garde() {
        Some(g) => (*g.memo(cle, calcul)).clone(),
        None => calcul(),
    }
}
/// Une image { w, h, rgba } en niveaux de gris ; une image grise est rendue telle quelle.
pub fn gris(img: &Val) -> Gris {
    if !js::vrai(img.champ("rgba")) { return Gris::from(img); }
    memo(img, "gris", || {
        let l = Lecture::new(img);
        let Some((w, h)) = l.taille() else { return Gris::default() };
        let g = (0..w * h).map(|i| {
            let [r, v, b] = l.lire(i);
            js::arrondi(0.299 * r + 0.587 * v + 0.114 * b) as u8
        }).collect();
        Gris { w, h, gris: Rc::new(g), encre: false }
    })
}

/// k-moyennes pondérées sur des couleurs Lab. Départ déterministe : la couleur la plus présente, puis tour à tour celle qui
/// pèse le plus loin des centres déjà pris.
fn k_moyennes(labs: &[Lab], poids: &[f64], k: usize) -> (Vec<Lab>, Vec<usize>) {
    let m = poids.len();
    let mut centres: Vec<Lab> = Vec::new();
    let mut loin = vec![f64::INFINITY; m];
    let mut etiquette = vec![0usize; m];
    let d2 = |a: &Lab, c: &Lab| (a[0] - c[0]) * (a[0] - c[0]) + (a[1] - c[1]) * (a[1] - c[1]) + (a[2] - c[2]) * (a[2] - c[2]);
    let mut choix = 0;
    for i in 1..m { if poids[i] > poids[choix] { choix = i; } }
    while centres.len() < k {
        let c = labs.get(choix).copied().unwrap_or([f64::NAN; 3]);
        centres.push(c);
        let mut meilleur = 0.0;
        let mut suivant = None;
        for i in 0..m {
            loin[i] = js::min(loin[i], d2(&labs[i], &c));
            let v = poids[i] * loin[i];
            if v > meilleur { (meilleur, suivant) = (v, Some(i)); }
        }
        let Some(s) = suivant else { break }; // moins de couleurs que k
        choix = s;
    }
    for tour in 0..40 {
        let mut change = false;
        for i in 0..m {
            let (mut e, mut d) = (0, f64::INFINITY);
            for (j, c) in centres.iter().enumerate() {
                let x = d2(&labs[i], c);
                if x < d { (d, e) = (x, j); }
            }
            if etiquette[i] != e { etiquette[i] = e; change = true; }
        }
        if tour > 0 && !change { break; }
        let mut s = vec![[0.0f64; 4]; centres.len()];
        for i in 0..m {
            let (t, p) = (&mut s[etiquette[i]], poids[i]);
            t[0] += p * labs[i][0];
            t[1] += p * labs[i][1];
            t[2] += p * labs[i][2];
            t[3] += p;
        }
        for (c, t) in centres.iter_mut().zip(s) {
            if t[3] != 0.0 { *c = [t[0] / t[3], t[1] / t[3], t[2] / t[3]]; }
        }
    }
    (centres, etiquette)
}

#[derive(Clone)]
struct Groupe { c: Lab, poids: f64, bord: f64, membres: Vec<usize>, k: usize }
/// Le groupe a rejoint le groupe b.
fn fondre(groupes: &mut Vec<Groupe>, a: usize, b: usize) {
    let g = groupes[a].clone();
    let d = &mut groupes[b];
    let total = d.poids + g.poids;
    let total = if total == 0.0 || total.is_nan() { 1.0 } else { total };
    d.c = std::array::from_fn(|j| (d.c[j] * d.poids + g.c[j] * g.poids) / total);
    d.poids += g.poids;
    d.bord += g.bord;
    d.membres.extend(g.membres);
    groupes.remove(a);
}
/// Le plus léger des deux rejoint l'autre (à égalité, le second rejoint le premier).
fn fondre_leger(groupes: &mut Vec<Groupe>, a: usize, b: usize) {
    if groupes[a].poids < groupes[b].poids { fondre(groupes, a, b) } else { fondre(groupes, b, a) }
}
/// Le groupe de la couleur la plus proche de celle de g (il y en a au moins deux).
fn proche(groupes: &[Groupe], g: usize) -> usize {
    let c = groupes[g].c;
    let mut autres = (0..groupes.len()).filter(|&x| x != g);
    let premier = autres.next().unwrap_or(g);
    autres.fold(premier, |m, x| if delta_e(c, groupes[x].c) < delta_e(c, groupes[m].c) { x } else { m })
}
#[derive(Clone)]
struct Separation { couches: Vec<Couche>, papier: Option<(String, f64)> }

/// Plus de 1 000 px de côté : l'image est réduite (moyenne des pixels) avant d'être séparée.
fn reduite<'a>(img: Lecture<'a>, w: usize, h: usize) -> (Lecture<'a>, usize, usize) {
    let f = img.w.max(img.h) / 1000.0;
    if f <= 1.0 { return (img, w, h); }
    let (rw, rh) = (js::max(1.0, js::arrondi(img.w / f)), js::max(1.0, js::arrondi(img.h / f)));
    let (sw, sh) = (rw as usize, rh as usize);
    let mut s = vec![[0.0f64; 4]; sw * sh];
    for y in 0..h {
        let o = js::min(rh - 1.0, (y as f64 * rh / img.h).floor()) as usize * sw;
        for x in 0..w {
            let t = &mut s[o + js::min(rw - 1.0, (x as f64 * rw / img.w).floor()) as usize];
            let [r, v, b] = img.lire(y * w + x);
            t[0] += r;
            t[1] += v;
            t[2] += b;
            t[3] += 1.0;
        }
    }
    let d: Vec<u8> = s.iter().flat_map(|t| [js::pixel(t[0] / t[3]), js::pixel(t[1] / t[3]), js::pixel(t[2] / t[3]), 255]).collect();
    (Lecture { octets: Cow::Owned(d), rgba: true, w: rw, h: rh }, sw, sh)
}
/// voulu : le nombre de couleurs tracées (None : trouvé d'après l'image).
fn separation(img: Lecture, w: usize, h: usize, voulu: Option<usize>, avec_papier: bool) -> Separation {
    let n = w * h;
    // les pixels rangés par couleur à 6 bits par composante
    let mut case_de = vec![0u32; n];
    let (mut compte, mut bord) = (vec![0.0f64; 1 << 18], vec![0.0f64; 1 << 18]);
    for i in 0..n {
        let [r, v, b] = img.lire(i).map(|x| js::i32(js::arrondi(x)) >> 2);
        let q = ((r << 12 | v << 6 | b) as usize) & 0x3FFFF;
        case_de[i] = q as u32;
        compte[q] += 1.0;
        let (x, y) = (i % w, i / w);
        if x == 0 || y == 0 || x == w - 1 || y == h - 1 { bord[q] += 1.0; }
    }
    let presentes: Vec<usize> = (0..compte.len()).filter(|&q| compte[q] != 0.0).collect();
    let labs: Vec<Lab> = presentes.iter().map(|&q| lab_rvb([q >> 12 & 63, q >> 6 & 63, q & 63].map(|c| (c * 4 + 2) as f64))).collect();
    let poids: Vec<f64> = presentes.iter().map(|&q| compte[q]).collect();
    // plus de centres qu'il n'en faut : les mélanges du bord des formes en prennent ; ils sont fondus ensuite
    let k = voulu.map_or(10, |v| v + usize::from(avec_papier));
    let (centres, etiquette) = k_moyennes(&labs, &poids, k);
    let mut groupes: Vec<Groupe> = centres.iter().enumerate().map(|(i, &c)| Groupe { c, poids: 0.0, bord: 0.0, membres: vec![i], k: i }).collect();
    for (i, &q) in presentes.iter().enumerate() {
        let g = &mut groupes[etiquette[i]];
        g.poids += compte[q];
        g.bord += bord[q];
    }
    groupes.retain(|g| g.poids > 0.0);
    let nf = n as f64;
    if voulu.is_none() {
        // un mélange : un petit groupe posé entre deux plus grands (le bord anticrénelé de deux formes) ; une poussière
        let mut encore = true;
        while encore && groupes.len() > 1 {
            encore = false;
            let mut tries: Vec<usize> = (0..groupes.len()).collect();
            js::trier(&mut tries, |&a, &b| groupes[a].poids - groupes[b].poids);
            for g in tries {
                if groupes[g].poids > 0.03 * nf { break; }
                let gr = &groupes[g];
                let mut melange = gr.poids < 0.0005 * nf;
                for (ia, a) in groupes.iter().enumerate() {
                    for (ib, b) in groupes.iter().enumerate() {
                        if melange || ia == g || ib == g || ia == ib || a.poids < gr.poids || b.poids < gr.poids { continue; }
                        let ab: Lab = std::array::from_fn(|j| b.c[j] - a.c[j]);
                        let l2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
                        let t = if l2 != 0.0 && !l2.is_nan() { borner(((gr.c[0] - a.c[0]) * ab[0] + (gr.c[1] - a.c[1]) * ab[1] + (gr.c[2] - a.c[2]) * ab[2]) / l2, [0.0, 1.0]) } else { 0.0 };
                        if t > 0.05 && t < 0.95 && delta_e(gr.c, std::array::from_fn(|j| a.c[j] + t * ab[j])) < 6.0 { melange = true; }
                    }
                }
                if melange {
                    let p = proche(&groupes, g);
                    fondre(&mut groupes, g, p);
                    encore = true;
                    break;
                }
            }
        }
        // deux couleurs presque pareilles n'en font qu'une
        let mut encore = true;
        while encore && groupes.len() > 1 {
            encore = false;
            for a in 0..groupes.len() {
                let b = proche(&groupes, a);
                if delta_e(groupes[a].c, groupes[b].c) < 12.0 {
                    fondre_leger(&mut groupes, a, b);
                    encore = true;
                    break;
                }
            }
        }
    }
    // le papier : clair (L ≥ 75), peu coloré, et celui qui touche le plus le bord
    let mut feuille: Option<(usize, f64)> = None;
    if avec_papier {
        for g in &groupes {
            if g.c[0] >= 75.0 && hypot(g.c[1], g.c[2]) <= 25.0 && g.bord > 0.0 && feuille.is_none_or(|f| g.bord > f.1) { feuille = Some((g.k, g.bord)); }
        }
    }
    let feuille = feuille.map(|f| f.0);
    // n demandé : les deux plus proches fondus jusqu'à n
    if let Some(voulu) = voulu {
        while groupes.iter().filter(|g| Some(g.k) != feuille).count() > voulu {
            let (mut paire, mut d) = (None, f64::INFINITY);
            for (a, ga) in groupes.iter().enumerate() {
                for (b, gb) in groupes.iter().enumerate() {
                    if a == b || Some(ga.k) == feuille || Some(gb.k) == feuille { continue; }
                    let e = delta_e(ga.c, gb.c);
                    if e < d { (d, paire) = (e, Some((a, b))); }
                }
            }
            let Some((a, b)) = paire else { break };
            fondre_leger(&mut groupes, a, b);
        }
    }
    // chaque case de couleur → son groupe ; chaque pixel → le groupe de sa case
    let mut groupe_de = vec![0u8; k];
    for (i, g) in groupes.iter().enumerate() {
        for &c in &g.membres { groupe_de[c] = i as u8; }
    }
    let mut de_case = vec![0u8; 1 << 18];
    for (i, &q) in presentes.iter().enumerate() { de_case[q] = groupe_de[etiquette[i]]; }
    let lab8 = nettoyer(case_de.iter().map(|&q| de_case[q as usize]).collect(), w, h, groupes.len());
    // les couches, leur couleur moyenne (sRGB) et leur part
    let mut somme = vec![[0.0f64; 4]; groupes.len()];
    for (i, &g) in lab8.iter().enumerate() {
        let (s, o) = (&mut somme[usize::from(g)], img.lire(i));
        s[0] += o[0];
        s[1] += o[1];
        s[2] += o[2];
        s[3] += 1.0;
    }
    struct Info { j: usize, k: usize, hex: String, part: f64 }
    let mut infos: Vec<Info> = groupes.iter().zip(&somme).enumerate().map(|(j, (g, s))| {
        let d = if s[3] == 0.0 { 1.0 } else { s[3] };
        Info { j, k: g.k, hex: vers_hex([s[0] / d, s[1] / d, s[2] / d]), part: s[3] / nf }
    }).filter(|x| x.part > 0.0).collect();
    // deux couches de même couleur moyenne (rare) : la seconde prend un octet de plus en bleu, pour rester distincte
    let mut vus = HashSet::new();
    for x in &mut infos {
        while vus.contains(&x.hex) {
            let [r, v, b] = rvb(&x.hex);
            x.hex = vers_hex([r, v, (b + 1.0) % 256.0]);
        }
        vus.insert(x.hex.clone());
    }
    let mut tracees: Vec<&Info> = infos.iter().filter(|x| Some(x.k) != feuille).collect();
    js::trier(&mut tracees, |a, b| {
        let d = lab(&b.hex)[0] - lab(&a.hex)[0];
        if d == 0.0 { a.j as f64 - b.j as f64 } else { d }
    });
    let couches = tracees.iter().map(|x| {
        let g = lab8.iter().map(|&v| if usize::from(v) == x.j { 0 } else { 255 }).collect();
        Couche { hex: x.hex.clone(), part: x.part, angle: None, img: Gris { w, h, gris: Rc::new(g), encre: false } }
    }).collect();
    let papier = infos.iter().find(|x| Some(x.k) == feuille).map(|x| (x.hex.clone(), x.part));
    Separation { couches, papier }
}

/// Les petites taches : un pixel seul de sa couleur parmi ses huit voisins prend la plus fréquente autour (deux passes),
/// puis une tache de moins de 1/20 000 de l'image (au moins 12 pixels) prend la couleur qui l'entoure le plus.
fn nettoyer(mut lab8: Vec<u8>, w: usize, h: usize, k: usize) -> Vec<u8> {
    let mut compte = vec![0u32; k.max(1)];
    for _ in 0..2 {
        let mut sortie = lab8.clone();
        for y in 1..h.saturating_sub(1) {
            for x in 1..w.saturating_sub(1) {
                let i = y * w + x;
                let moi = lab8[i];
                let lignes = [i - w, i, i + w].map(|c| [lab8[c - 1], lab8[c], lab8[c + 1]]);
                if lignes.as_flattened().iter().filter(|&&v| v == moi).count() > 2 { continue; }
                compte.fill(0);
                for &v in lignes.as_flattened() { compte[usize::from(v)] += 1; }
                let mut m = usize::from(moi);
                for c in 0..k { if compte[c] > compte[m] { m = c; } }
                sortie[i] = m as u8;
            }
        }
        lab8 = sortie;
    }
    let petit = 12.max(w * h / 20000);
    let mut vu = vec![false; w * h];
    let (mut pile, mut tache) = (Vec::new(), Vec::new());
    for i0 in 0..lab8.len() {
        if vu[i0] { continue; }
        let moi = lab8[i0];
        let mut n = 0;
        pile.push(i0);
        vu[i0] = true;
        tache.clear();
        compte.fill(0);
        while let Some(i) = pile.pop() {
            let (x, y) = (i % w, i / w);
            n += 1;
            if n <= petit { tache.push(i); }
            for yy in y.saturating_sub(1)..=(y + 1).min(h - 1) {
                for xx in x.saturating_sub(1)..=(x + 1).min(w - 1) {
                    let j = yy * w + xx;
                    if j == i { continue; }
                    if lab8[j] != moi {
                        compte[usize::from(lab8[j])] += 1;
                    } else if !vu[j] {
                        vu[j] = true;
                        pile.push(j);
                    }
                }
            }
        }
        if n >= petit { continue; }
        let mut m: Option<usize> = None;
        for c in 0..k {
            if c != usize::from(moi) && compte[c] != 0 && m.is_none_or(|m| compte[c] > compte[m]) { m = Some(c); }
        }
        if let Some(m) = m {
            for &i in &tache { lab8[i] = m as u8; }
        }
    }
    lab8
}

fn separer_tout(img: &Val, n: &Val, papier: bool) -> Separation {
    let auto = n.absent() || matches!(n.texte(), Some("auto" | ""));
    let voulu = (!auto).then(|| {
        let v = js::arrondi(js::nombre(n));
        borner(if v == 0.0 || v.is_nan() { 2.0 } else { v }, [2.0, 8.0]) as usize
    });
    memo(img, &format!("separer|{voulu:?}|{papier}"), || {
        let l = Lecture::new(img);
        match l.taille() {
            Some((w, h)) => {
                let (l, w, h) = reduite(l, w, h);
                separation(l, w, h, voulu, papier)
            }
            None => Separation { couches: Vec::new(), papier: None },
        }
    })
}
/// n : 'auto' ou 2 à 8 ; papier : la couleur claire du fond est écartée.
pub fn separer(img: &Val, n: &Val, papier: bool) -> Vec<Couche> {
    separer_tout(img, n, papier).couches
}

/// CMJN : le noir prend le gris commun d'autant plus que la couleur est grise : les gris au noir seul, les couleurs vives
/// sans lignes noires ; cyan, magenta et jaune font le reste.
const ENCRES: [(&str, [&str; 2], f64); 4] = [("00AEEF", ["Cyan", "Cyan"], 15.0), ("EC008C", ["Magenta", "Magenta"], 75.0), ("FFF200", ["Jaune", "Yellow"], 0.0), ("000000", ["Noir", "Black"], 45.0)];
pub fn cmjn(img: &Val) -> Vec<Couche> {
    memo(img, "cmjn", || {
        let l = Lecture::new(img);
        let Some((w, h)) = l.taille() else { return Vec::new() };
        let n = w * h;
        let mut g: [Vec<u8>; 4] = std::array::from_fn(|_| vec![0u8; n]);
        let mut somme = [0.0f64; 4];
        for i in 0..n {
            let [r, v, b] = l.lire(i).map(|x| x / 255.0);
            let max = js::max(js::max(r, v), b);
            let k = if max > 0.0 { (1.0 - max) * js::min(js::min(r, v), b) / max } else { 1.0 };
            let reste = 1.0 - k;
            let e = if reste > 1e-6 { [(1.0 - r - k) / reste, (1.0 - v - k) / reste, (1.0 - b - k) / reste, k] } else { [0.0, 0.0, 0.0, 1.0] };
            for c in 0..4 {
                g[c][i] = js::arrondi(255.0 * (1.0 - e[c])) as u8;
                somme[c] += e[c];
            }
        }
        ENCRES.iter().zip(g).zip(somme).map(|(((hex, _, angle), g), s)| Couche { hex: (*hex).into(), part: s / n as f64, angle: Some(*angle), img: Gris { w, h, gris: Rc::new(g), encre: false } }).collect()
    })
}

/* ---------- Ce que la page appelle ---------- */
pub const FONCTIONS: &[&str] = &["lab", "deltaE", "plusProche", "ordreClairFonce", "gris", "separer", "cmjn"];
pub fn constantes() -> Val {
    json::donnees(include_str!("donnees/couleurs.json"))
}
fn image_grise(w: usize, h: usize, g: Rc<Vec<u8>>) -> Val {
    objet! { "w" => w, "h" => h, "gris" => Val::Octets(g) }
}
pub fn appeler(f: &str, a: &[Val]) -> Res {
    Ok(match f {
        "lab" => lab(&texte_couleur(arg(a, 0))).to_vec().into(),
        "deltaE" => delta_e(couleur(arg(a, 0)), couleur(arg(a, 1))).into(),
        "plusProche" => plus_proche(arg(a, 0), arg(a, 1)),
        "ordreClairFonce" => ordre_clair_fonce(arg(a, 0)),
        "gris" => {
            let img = arg(a, 0);
            if !js::vrai(img.champ("rgba")) { return Ok(img.clone()); }
            let g = gris(img);
            let mut v = image_grise(g.w, g.h, g.gris);
            if js::vrai(img.champ("mmParPx")) { v.poser("mmParPx", img.champ("mmParPx").clone()); }
            v
        }
        "separer" => {
            let (img, o) = (arg(a, 0), arg(a, 1));
            if Lecture::new(img).taille().is_none() { return Err(Erreur::message("image trop grande")); }
            let s = separer_tout(img, o.champ("n"), o.champ("papier").booleen() != Some(false));
            let resume = |hex: &str, part: f64| objet! { "hex" => hex, "part" => part };
            objet! {
                "couleurs" => s.couches.iter().map(|c| resume(&c.hex, c.part)).collect::<Vec<_>>(),
                "papier" => s.papier.as_ref().map(|p| resume(&p.0, p.1)),
                "couches" => s.couches.into_iter().map(|c| objet! { "hex" => c.hex, "part" => c.part, "img" => image_grise(c.img.w, c.img.h, c.img.gris) }).collect::<Vec<_>>(),
            }
        }
        "cmjn" => {
            if Lecture::new(arg(a, 0)).taille().is_none() { return Err(Erreur::message("image trop grande")); }
            let couches = cmjn(arg(a, 0)).into_iter().zip(ENCRES).map(|(c, (_, nom, angle))| {
                objet! { "hex" => c.hex, "nom" => vec![Val::from(nom[0]), Val::from(nom[1])], "angle" => angle, "part" => c.part, "img" => image_grise(c.img.w, c.img.h, c.img.gris) }
            });
            objet! { "couches" => couches.collect::<Vec<_>>() }
        }
        _ => unreachable!(),
    })
}
