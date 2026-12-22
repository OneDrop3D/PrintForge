//! Les images d'illustration du fichier (StyloVignette) : le dessin, en QOI et en PNG.
use crate::erreur::{Erreur, Res};
use crate::js::{self, hypot};
use crate::types::Mouvement;
use crate::valeur::{Pt, Val};
use crate::{arg, objet};
use std::collections::VecDeque;
use std::rc::Rc;

/// Un dessin à peindre : sa feuille en paysage ou non, et pour chaque stylo sa couleur (RRGGBB), sa largeur (mm), ses lignes.
pub struct Dessin { pub paysage: bool, pub stylos: Vec<(String, f64, Vec<Vec<Pt>>)> }

// Ce que lit le firmware OneDrop3D (doc/od3d/STYLO.md §1.3), dans l'ordre du fichier : (largeur, hauteur, QOI, trait).
// trait : la 313 × 173 n'est vue que réduite, un trait d'un pixel y deviendrait gris pâle.
const TAILLES: [(usize, usize, bool, f64); 3] = [(313, 173, true, 1.5), (16, 16, false, 1.0), (380, 285, false, 1.0)];
const FEUILLE_L: f64 = 148.0; // A5 portrait
const FEUILLE_H: f64 = 210.0;
const LIGNE: usize = 78; // caractères de base64 par ligne : « ; » + 78 = 80, la ligne que lit le firmware

/* ---------- Image ---------- */
const MARGE: f64 = 0.08; // de chaque côté du dessin
const CADRE_MIN: f64 = 10.0; // le plus petit cadre (mm)
const PIXELS_MAX: f64 = 16_777_216.0;

fn taille(w: f64, h: f64) -> Res<(usize, usize)> {
    let n = w.trunc() * h.trunc();
    if !(w >= 0.0 && h >= 0.0 && n <= PIXELS_MAX) {
        return Err(Erreur::message(format!("Invalid typed array length: {}", js::chiffres(w * h * 4.0))));
    }
    Ok((w as usize, h as usize))
}

/// Les pixels RGBA du dessin (rendre).
pub fn rendre(d: &Dessin, w: usize, h: usize, trait_min: f64) -> Vec<u8> {
    let (l, hs) = if d.paysage { (FEUILLE_H, FEUILLE_L) } else { (FEUILLE_L, FEUILLE_H) };
    // repère de l'image, en mm : la feuille dans le sens du dessin, x vers la droite, y vers le bas
    let mm = |[x, y]: Pt| if d.paysage { [FEUILLE_H - y, hs - x] } else { [x, hs - y] };
    let (wf, hf) = (w as f64, h as f64);
    let [x0, y0, k] = cadre(&d.stylos, &mm, l, hs, wf, hf);
    let px = |p: Pt| { let [x, y] = mm(p); [(x - x0) * k, (y - y0) * k] };
    let mut papier = vec![1.0f32; w * h * 3];
    let mut cov = vec![0.0f32; w * h];
    for (couleur, largeur, traits) in &d.stylos {
        let r = js::max(trait_min, ou0(*largeur) * k) / 2.0;
        let hexa = couleur.len() == 6 && couleur.bytes().all(|b| b.is_ascii_hexdigit());
        let c = if hexa { u32::from_str_radix(couleur, 16).unwrap_or(0) } else { 0 };
        cov.fill(0.0);
        for t in traits {
            let mut avant = None;
            for &p in t {
                let p = px(p);
                segment(&mut cov, w, h, avant.unwrap_or(p), p, r);
                avant = Some(p);
            }
        }
        let encre = [f64::from(c >> 16) / 255.0, f64::from((c >> 8) & 255) / 255.0, f64::from(c & 255) / 255.0];
        for (i, &v) in cov.iter().enumerate() {
            if v > 0.0 {
                for j in 0..3 {
                    papier[3 * i + j] = (f64::from(papier[3 * i + j]) * (1.0 - f64::from(v) * (1.0 - encre[j]))) as f32;
                }
            }
        }
    }
    // la feuille : la part de chaque pixel qu'elle couvre (bords lissés) ; au-delà, transparent
    let part = |a: f64, b: f64, d0: f64, d1: f64| js::min(1.0, js::max(0.0, js::min(b, d1) - js::max(a, d0)));
    let mut rgba = vec![0u8; w * h * 4];
    for y in 0..h {
        let ligne = part(y as f64, y as f64 + 1.0, -y0 * k, (hs - y0) * k);
        for x in 0..w {
            let a = ligne * part(x as f64, x as f64 + 1.0, -x0 * k, (l - x0) * k);
            let i = y * w + x;
            if a > 0.0 {
                let o = &mut rgba[i * 4..i * 4 + 4];
                for j in 0..3 {
                    o[j] = js::pixel(f64::from(papier[3 * i + j]) * 255.0);
                }
                o[3] = js::pixel(a * 255.0);
            }
        }
    }
    rgba
}
/// `v || 0`
fn ou0(v: f64) -> f64 {
    if v.is_nan() { 0.0 } else { v }
}
/// Le cadre de l'image dans son repère (mm) : [x0, y0, pixels par mm]. La boîte des traits et des demi-pointes, plus 8 %
/// de chaque côté, étendue aux proportions w × h ; gardée dans la feuille si elle y tient, sinon centrée sur elle.
fn cadre(stylos: &[(String, f64, Vec<Vec<Pt>>)], mm: &impl Fn(Pt) -> Pt, l: f64, hs: f64, lw: f64, lh: f64) -> [f64; 3] {
    let (mut bx0, mut by0, mut bx1, mut by1, mut demi) = (f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY, 0.0);
    for (_, largeur, traits) in stylos {
        for &p in traits.iter().flatten() {
            let [x, y] = mm(p);
            if x < bx0 { bx0 = x; }
            if x > bx1 { bx1 = x; }
            if y < by0 { by0 = y; }
            if y > by1 { by1 = y; }
        }
        demi = js::max(demi, ou0(*largeur) / 2.0);
    }
    let (mut x0, mut y0, mut w, mut h) = (0.0, 0.0, l, hs); // vide, ou un seul point : la feuille entière
    if bx1 - bx0 > 0.01 || by1 - by0 > 0.01 {
        let (mx, my) = ((bx1 - bx0) * MARGE + demi, (by1 - by0) * MARGE + demi);
        let g = js::max(1.0, CADRE_MIN / js::max(bx1 - bx0 + 2.0 * mx, by1 - by0 + 2.0 * my));
        w = (bx1 - bx0 + 2.0 * mx) * g;
        h = (by1 - by0 + 2.0 * my) * g;
        x0 = (bx0 + bx1 - w) / 2.0;
        y0 = (by0 + by1 - h) / 2.0;
    }
    if w * lh < h * lw { x0 -= (h * lw / lh - w) / 2.0; w = h * lw / lh; } else { y0 -= (w * lh / lw - h) / 2.0; h = w * lh / lw; }
    let garder = |a: f64, n: f64, max: f64| if n <= max { js::min(js::max(a, 0.0), max - n) } else { (max - n) / 2.0 };
    [garder(x0, w, l), garder(y0, h, hs), lw / w]
}
/// Un segment épais de demi-largeur r (pixels) : la part couverte de chaque pixel, d'après la distance de son centre (bord
/// lissé sur un pixel) ; le maximum, pour que deux segments d'un même stylo ne s'assombrissent pas là où ils se touchent.
fn segment(cov: &mut [f32], w: usize, h: usize, [x0, y0]: Pt, [x1, y1]: Pt, r: f64) {
    let (dx, dy) = (x1 - x0, y1 - y0);
    let (l2, m) = (dx * dx + dy * dy, r + 0.5);
    let xa = js::max(0.0, (js::min(x0, x1) - m).floor());
    let xb = js::min(w as f64 - 1.0, (js::max(x0, x1) + m).ceil());
    let ya = js::max(0.0, (js::min(y0, y1) - m).floor());
    let yb = js::min(h as f64 - 1.0, (js::max(y0, y1) + m).ceil());
    if !(xa <= xb && ya <= yb) {
        return;
    }
    for y in ya as usize..=yb as usize {
        for x in xa as usize..=xb as usize {
            let (cx, cy) = (x as f64 + 0.5 - x0, y as f64 + 0.5 - y0);
            let t = if l2 > 0.0 { js::min(1.0, js::max(0.0, (cx * dx + cy * dy) / l2)) } else { 0.0 };
            let v = m - hypot(cx - t * dx, cy - t * dy);
            let c = &mut cov[y * w + x];
            if v > f64::from(*c) {
                *c = if v > 1.0 { 1.0 } else { v as f32 };
            }
        }
    }
}

/// Les lignes tracées d'une suite de mouvements (trace, de, a) : les mouvements tracés qui se suivent.
fn lignes<T>(mouvements: impl Iterator<Item = (bool, T, T)>) -> Vec<Vec<T>> {
    let mut traits: Vec<Vec<T>> = Vec::new();
    let mut ouvert = false;
    for (trace, de, a) in mouvements {
        if !trace {
            ouvert = false;
            continue;
        }
        if !ouvert {
            traits.push(vec![de]);
            ouvert = true;
        }
        if let Some(t) = traits.last_mut() {
            t.push(a);
        }
    }
    traits
}
/// Le dessin d'un plan : (couleur, largeur, mouvements) de chaque stylo (depuisPlan).
pub fn depuis_plan(paysage: bool, plan: &[(&str, f64, &[Mouvement])]) -> Dessin {
    let stylos = plan.iter().map(|&(c, l, m)| (c.to_string(), l, lignes(m.iter().map(|m| (m.trace == Some(true), m.de, m.a))))).collect();
    Dessin { paysage, stylos }
}

/* ---------- QOI (spécification 1.0, qoiformat.org) ---------- */
pub fn qoi(w: usize, h: usize, rgba: &[u8]) -> Vec<u8> {
    let mut o = Vec::with_capacity(1024);
    o.extend_from_slice(b"qoif");
    o.extend_from_slice(&(w as u32).to_be_bytes());
    o.extend_from_slice(&(h as u32).to_be_bytes());
    o.extend_from_slice(&[4, 0]);
    let mut index = [0u32; 64];
    let (mut run, mut avant) = (0u8, [0u8, 0, 0, 255]);
    for i in 0..w * h {
        let p: [u8; 4] = std::array::from_fn(|j| rgba.get(i * 4 + j).copied().unwrap_or(0));
        if p == avant {
            run += 1;
            if run == 62 {
                o.push(0xC0 | 61);
                run = 0;
            }
            continue;
        }
        if run > 0 {
            o.push(0xC0 | (run - 1));
            run = 0;
        }
        let [r, g, b, a] = p;
        let k = (usize::from(r) * 3 + usize::from(g) * 5 + usize::from(b) * 7 + usize::from(a) * 11) % 64;
        let px = u32::from_be_bytes(p);
        if index[k] == px {
            o.push(k as u8);
        } else {
            index[k] = px;
            let ecart = |x: u8, y: u8| i32::from(x.wrapping_sub(y) as i8);
            let (vr, vg, vb) = (ecart(r, avant[0]), ecart(g, avant[1]), ecart(b, avant[2]));
            if a != avant[3] {
                o.extend_from_slice(&[0xFF, r, g, b, a]);
            } else if (-2..=1).contains(&vr) && (-2..=1).contains(&vg) && (-2..=1).contains(&vb) {
                o.push(0x40 | (((vr + 2) << 4) | ((vg + 2) << 2) | (vb + 2)) as u8);
            } else if (-32..=31).contains(&vg) && (-8..=7).contains(&(vr - vg)) && (-8..=7).contains(&(vb - vg)) {
                o.push(0x80 | (vg + 32) as u8);
                o.push((((vr - vg + 8) << 4) | (vb - vg + 8)) as u8);
            } else {
                o.extend_from_slice(&[0xFE, r, g, b]);
            }
        }
        avant = p;
    }
    if run > 0 {
        o.push(0xC0 | (run - 1));
    }
    o.extend_from_slice(&[0, 0, 0, 0, 0, 0, 0, 1]);
    o
}

/* ---------- PNG : RGBA 8 bits, zlib avec un deflate écrit ici (LZ77 et codes de Huffman) ---------- */
fn crc32(d: &[u8]) -> u32 {
    let table: [u32; 256] = std::array::from_fn(|n| (0..8).fold(n as u32, |n, _| if n & 1 != 0 { 0xEDB8_8320 ^ (n >> 1) } else { n >> 1 }));
    !d.iter().fold(!0u32, |c, &x| table[usize::from(c as u8 ^ x)] ^ (c >> 8))
}
pub fn png(w: usize, h: usize, rgba: &[u8]) -> Vec<u8> {
    // lignes sans filtre (octet 0 devant chacune) : sur une feuille blanche et des traits fins, mesuré plus petit
    let ligne = w * 4;
    let mut brut = vec![0u8; h * (ligne + 1)];
    for (y, l) in brut.chunks_exact_mut(ligne + 1).enumerate() {
        let d = (y * ligne).min(rgba.len());
        let s = &rgba[d..((y + 1) * ligne).min(rgba.len())];
        l[1..=s.len()].copy_from_slice(s);
    }
    let mut idat = vec![0x78, 0x01];
    idat.extend(deflate(&brut));
    let (s1, s2) = brut.iter().fold((1u32, 0u32), |(s1, s2), &x| { let s1 = (s1 + u32::from(x)) % 65521; (s1, (s2 + s1) % 65521) });
    idat.extend_from_slice(&((s2 << 16) | s1).to_be_bytes());
    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&(w as u32).to_be_bytes());
    ihdr.extend_from_slice(&(h as u32).to_be_bytes());
    ihdr.extend_from_slice(&[8, 6, 0, 0, 0]);
    let mut o = vec![137, 80, 78, 71, 13, 10, 26, 10];
    for (genre, d) in [(b"IHDR", ihdr), (b"IDAT", idat), (b"IEND", Vec::new())] {
        o.extend_from_slice(&(d.len() as u32).to_be_bytes());
        let debut = o.len();
        o.extend_from_slice(genre);
        o.extend_from_slice(&d);
        let c = crc32(&o[debut..]);
        o.extend_from_slice(&c.to_be_bytes());
    }
    o
}

// Deflate (RFC 1951) en un seul bloc, codes de Huffman calculés sur les données ; LZ77 sur 32 Ko, chaînes de hachage de
// 3 octets (64 essais au plus)
const LONG_BASE: [usize; 29] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LONG_BITS: [u32; 29] = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE: [usize; 30] = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_BITS: [u32; 30] = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const ORDRE_CL: [usize; 19] = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]; // ordre des longueurs du code des longueurs
fn cherche(table: &[usize], v: usize) -> usize {
    table.iter().rposition(|&t| t <= v).unwrap_or(0)
}
/// Longueurs d'un code de Huffman (max bits au plus) : arbre à deux files ; trop profond, les fréquences sont tassées et on
/// recommence. Deux symboles au moins (un code d'un seul symbole n'est pas complet).
fn longueurs(freq: &[u32], max: u32) -> Vec<u8> {
    let mut f = freq.to_vec();
    let mut s = 0;
    while f.iter().filter(|&&x| x != 0).count() < 2 {
        f[s] = f[s].max(1);
        s += 1;
    }
    loop {
        // (fréquence, symbole, fils) ; les feuilles d'abord, triées par (fréquence, symbole)
        let mut n: Vec<(u32, usize, Option<[usize; 2]>)> = f.iter().enumerate().filter(|(_, &x)| x != 0).map(|(s, &x)| (x, s, None)).collect();
        n.sort_by_key(|&(f, s, _)| (f, s));
        let mut feuilles: VecDeque<usize> = (0..n.len()).collect();
        let mut noeuds: VecDeque<usize> = VecDeque::new();
        while feuilles.len() + noeuds.len() > 1 {
            let paire: [usize; 2] = std::array::from_fn(|_| {
                let noeud = noeuds.front().is_some_and(|&a| feuilles.front().is_none_or(|&b| n[a].0 < n[b].0));
                if noeud { noeuds.pop_front() } else { feuilles.pop_front() }.unwrap_or(0)
            });
            noeuds.push_back(n.len());
            n.push((n[paire[0]].0 + n[paire[1]].0, 0, Some(paire)));
        }
        let mut l = vec![0u8; f.len()];
        let mut pile = vec![(noeuds[0], 0u32)];
        while let Some((i, p)) = pile.pop() {
            match n[i].2 {
                Some(fils) => fils.iter().for_each(|&x| pile.push((x, p + 1))),
                None => l[n[i].1] = p as u8,
            }
        }
        if l.iter().all(|&x| u32::from(x) <= max) {
            return l;
        }
        f.iter_mut().for_each(|x| if *x != 0 { *x = (*x >> 1).max(1) });
    }
}
/// Codes canoniques (RFC 1951 §3.2.2).
fn codes(l: &[u8]) -> Vec<u32> {
    let (mut nb, mut suivant) = ([0u32; 16], [0u32; 16]);
    for &x in l.iter().filter(|&&x| x != 0) {
        nb[usize::from(x)] += 1;
    }
    let mut c = 0;
    for b in 1..16 {
        c = (c + nb[b - 1]) << 1;
        suivant[b] = c;
    }
    l.iter().map(|&x| if x == 0 { 0 } else { let c = suivant[usize::from(x)]; suivant[usize::from(x)] += 1; c }).collect()
}
#[derive(Default)]
struct Bits { o: Vec<u8>, acc: u32, n: u32 }
impl Bits {
    // bits de poids faible d'abord
    fn bits(&mut self, v: u32, n: u32) {
        self.acc |= v << self.n;
        self.n += n;
        while self.n >= 8 {
            self.o.push(self.acc as u8);
            self.acc >>= 8;
            self.n -= 8;
        }
    }
    // un code de Huffman, son bit de poids fort d'abord
    fn huff(&mut self, code: u32, n: u8) {
        let n = u32::from(n);
        self.bits(if n == 0 { 0 } else { code.reverse_bits() >> (32 - n) }, n);
    }
}
struct Jeton { s: usize, v: u32, n: u32, dist: Option<(usize, u32, u32)> }
fn deflate(d: &[u8]) -> Vec<u8> {
    let mut jetons = Vec::new();
    let (mut fl, mut fd) = ([0u32; 286], [0u32; 30]);
    let mut tete = vec![usize::MAX; 1 << 15];
    let mut avant = vec![usize::MAX; d.len()];
    let cle = |i: usize| ((u32::from(d[i]) << 10) ^ (u32::from(d[i + 1]) << 5) ^ u32::from(d[i + 2])) as usize & 0x7FFF;
    let mut i = 0;
    while i < d.len() {
        let (mut long, mut dist) = (0, 0);
        if i + 2 < d.len() {
            let (mut j, mut essais) = (tete[cle(i)], 64);
            while j != usize::MAX && i - j <= 32768 && essais > 0 {
                essais -= 1;
                let mut n = 0;
                while n < 258 && i + n < d.len() && d[j + n] == d[i + n] {
                    n += 1;
                }
                if n > long {
                    long = n;
                    dist = i - j;
                    if n == 258 {
                        break;
                    }
                }
                j = avant[j];
            }
        }
        let pas = if long >= 3 { long } else { 1 };
        for (q, a) in avant.iter_mut().enumerate().take((i + pas).min(d.len().saturating_sub(2))).skip(i) {
            let k = cle(q);
            *a = tete[k];
            tete[k] = q;
        }
        let jeton = if long >= 3 {
            let (l, c) = (cherche(&LONG_BASE, long), cherche(&DIST_BASE, dist));
            fd[c] += 1;
            Jeton { s: 257 + l, v: (long - LONG_BASE[l]) as u32, n: LONG_BITS[l], dist: Some((c, (dist - DIST_BASE[c]) as u32, DIST_BITS[c])) }
        } else {
            Jeton { s: usize::from(d[i]), v: 0, n: 0, dist: None }
        };
        fl[jeton.s] += 1;
        jetons.push(jeton);
        i += pas;
    }
    jetons.push(Jeton { s: 256, v: 0, n: 0, dist: None });
    fl[256] += 1;
    let (ll, ld) = (longueurs(&fl, 15), longueurs(&fd, 15));
    let (cl, cd) = (codes(&ll), codes(&ld));
    let dernier = |l: &[u8]| l.iter().rposition(|&x| x != 0).map_or(0, |i| i + 1);
    let (hlit, hdist) = (dernier(&ll).max(257), dernier(&ld).max(1));
    // les longueurs des deux codes, à la suite, en répétitions (16 : la précédente 3 à 6 fois ; 17, 18 : 3 à 10, 11 à 138 zéros)
    let tout = [&ll[..hlit], &ld[..hdist]].concat();
    let mut rle: Vec<(usize, u32, u32)> = Vec::new();
    for groupe in tout.chunk_by(|a, b| a == b) {
        let (v, mut reste) = (usize::from(groupe[0]), groupe.len() as u32);
        if v == 0 {
            while reste >= 11 {
                let k = reste.min(138);
                rle.push((18, k - 11, 7));
                reste -= k;
            }
            if reste >= 3 {
                rle.push((17, reste - 3, 3));
                reste = 0;
            }
        } else {
            rle.push((v, 0, 0));
            reste -= 1;
            while reste >= 3 {
                let k = reste.min(6);
                rle.push((16, k - 3, 2));
                reste -= k;
            }
        }
        rle.extend((0..reste).map(|_| (v, 0, 0)));
    }
    let mut fc = [0u32; 19];
    rle.iter().for_each(|r| fc[r.0] += 1);
    let lc = longueurs(&fc, 7);
    let cc = codes(&lc);
    let hclen = ORDRE_CL.iter().rposition(|&s| lc[s] != 0).map_or(0, |i| i + 1).max(4);
    let mut s = Bits::default();
    s.bits(1, 1); // dernier bloc, codes calculés
    s.bits(2, 2);
    s.bits((hlit - 257) as u32, 5);
    s.bits((hdist - 1) as u32, 5);
    s.bits((hclen - 4) as u32, 4);
    for &o in &ORDRE_CL[..hclen] {
        s.bits(u32::from(lc[o]), 3);
    }
    for &(sym, v, n) in &rle {
        s.huff(cc[sym], lc[sym]);
        s.bits(v, n);
    }
    for j in &jetons {
        s.huff(cl[j.s], ll[j.s]);
        s.bits(j.v, j.n);
        if let Some((c, v, n)) = j.dist {
            s.huff(cd[c], ld[c]);
            s.bits(v, n);
        }
    }
    if s.n > 0 {
        s.o.push(s.acc as u8);
    }
    s.o
}

/* ---------- Base64 et blocs du fichier ---------- */
const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
pub fn base64(o: &[u8]) -> String {
    let mut t = String::with_capacity(o.len().div_ceil(3) * 4);
    let c = |n: u32| char::from(B64[(n & 63) as usize]);
    for m in o.chunks(3) {
        let n = m.iter().enumerate().fold(0u32, |n, (j, &x)| n | (u32::from(x) << (16 - 8 * j)));
        t.push(c(n >> 18));
        t.push(c(n >> 12));
        t.push(if m.len() > 1 { c(n >> 6) } else { '=' });
        t.push(if m.len() > 2 { c(n) } else { '=' });
    }
    t
}
/// Les blocs de vignettes du fichier (doc/od3d/STYLO.md §1.3), entre l'en-tête et M862.3 : des commentaires.
pub fn blocs(d: &Dessin) -> Vec<String> {
    let mut sortie = Vec::new();
    for (w, h, en_qoi, trait_min) in TAILLES {
        let img = rendre(d, w, h, trait_min);
        let t = base64(&if en_qoi { qoi(w, h, &img) } else { png(w, h, &img) });
        let mot = if en_qoi { "thumbnail_QOI" } else { "thumbnail" };
        sortie.push(format!("; {mot} begin {w}x{h} {}", t.len()));
        sortie.extend(t.as_bytes().chunks(LIGNE).map(|l| format!("; {}", String::from_utf8_lossy(l))));
        sortie.push(format!("; {mot} end"));
    }
    sortie
}

/* ---------- Ce que la page appelle ---------- */
fn dessin(v: &Val) -> Dessin {
    let stylos = v.champ("stylos").elements().iter().map(|s| {
        let traits = s.champ("traits").elements().iter().map(|t| t.champ("points").paires()).collect();
        (js::chaine(s.champ("couleur")), js::nombre(s.champ("largeur")), traits)
    }).collect();
    Dessin { paysage: v.champ("orientation").texte() == Some("paysage"), stylos }
}
/// L'image { w, h, rgba } reçue de la page.
fn image(v: &Val) -> Res<(usize, usize, Rc<Vec<u8>>)> {
    let (w, h) = taille(js::nombre(v.champ("w")), js::nombre(v.champ("h")))?;
    Ok((w, h, v.champ("rgba").octets().cloned().unwrap_or_default()))
}
pub const FONCTIONS: &[&str] = &["rendre", "depuisPlan", "qoi", "png", "base64", "blocs"];
pub fn constantes() -> Val {
    let tailles: Vec<Val> = TAILLES.iter().map(|&(w, h, q, t)| objet! { "w" => w, "h" => h, "format" => if q { "QOI" } else { "PNG" }, "trait" => t }).collect();
    objet! { "TAILLES" => tailles }
}
pub fn appeler(f: &str, a: &[Val]) -> Res {
    let v = arg(a, 0);
    Ok(match f {
        "rendre" => {
            let (w, h) = taille(js::nombre(arg(a, 1)), js::nombre(arg(a, 2)))?;
            let t = arg(a, 3).champ("trait");
            let rgba = rendre(&dessin(v), w, h, if t.indefini() { 1.0 } else { js::nombre(t) });
            objet! { "w" => w, "h" => h, "rgba" => Val::Pixels(Rc::new(rgba)) }
        }
        "depuisPlan" => {
            let stylos: Vec<Val> = arg(a, 1).elements().iter().map(|s| {
                let m = s.champ("mouvements").elements();
                let traits = lignes(m.iter().map(|m| (js::vrai(m.champ("trace")), m.champ("de").clone(), m.champ("a").clone())));
                let traits: Vec<Val> = traits.into_iter().map(|t| objet! { "points" => t }).collect();
                objet! { "couleur" => s.champ("couleur").clone(), "largeur" => s.champ("largeur").clone(), "traits" => traits }
            }).collect();
            objet! { "orientation" => v.clone(), "stylos" => stylos }
        }
        "qoi" | "png" => {
            let (w, h, rgba) = image(v)?;
            Val::from(if f == "qoi" { qoi(w, h, &rgba) } else { png(w, h, &rgba) })
        }
        "base64" => Val::from(base64(v.octets().map_or(&[][..], |o| o.as_slice()))),
        "blocs" => Val::Liste(blocs(&dessin(v)).into_iter().map(Val::from).collect()),
        _ => unreachable!(),
    })
}
