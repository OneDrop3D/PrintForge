//! Les thèmes de l'imprimante, fichiers .od3t (OD3T), à l'octet près comme l'outil de référence du firmware
//! (utils/od3d/theme_perso.py ; contrat : doc/od3d/THEME_PERSO.md). L'imprimante a le dernier mot.
use crate::erreur::{Erreur, Res};
use crate::{js, json};
use crate::valeur::Val;
use crate::{arg, liste, objet};
use std::collections::hash_map::Entry;
use std::collections::HashMap;
use std::rc::Rc;
use std::sync::LazyLock;

const W: usize = 480;
const H: usize = 320;
const TILE_W: usize = 220;
const TILE_H: usize = 94;
const HEADER: usize = 128;
const MAX_FILE: usize = 409600;
const CUES: [&str; 8] = ["boot", "confirm", "back", "error", "alert", "print_done", "calib_done", "tap"]; // ordre du fichier (§ 2.3)
const COLORS: [&str; 5] = ["accent", "page_top", "page_bottom", "surface", "tab_bar"];
const TEXT: i32 = 0xF2F2F2;
const TEXT_MUTED: i32 = 0xA9ADB3;
const TEXT_SOFT: i32 = 0xC9CCD0;
const TEXTS: [i32; 7] = [TEXT, 0xFFFFFF, TEXT_MUTED, TEXT_SOFT, 0x6B6F75, 0xF2C14E, 0xE74626]; // style_od3d.hpp
const GLASS: i32 = 150;
const TABS: i32 = 160;

/// L'encre d'une zone ; None : la couleur d'accent.
const DOUX: Option<i32> = Some(TEXT_SOFT);
const BLANC: Option<i32> = Some(TEXT);
const MUET: Option<i32> = Some(TEXT_MUTED);
const ACCENT: Option<i32> = None;
type Zone = (usize, usize, usize, usize, &'static str, Option<i32>, f64);
// Textes posés sur l'image de l'accueil (ZONES de utils/od3d/themes_od3d.py) : x0, y0, x1, y1 exclus, couche, encre, contraste
const ZONES: [Zone; 13] = [
    (8, 4, 225, 37, "canvas", DOUX, 4.5), (231, 7, 405, 34, "glass", BLANC, 4.5), (408, 4, 473, 37, "canvas", MUET, 4.5),
    (8, 80, 473, 103, "glass", DOUX, 4.5), (8, 80, 473, 103, "glass", ACCENT, 3.0), (205, 112, 471, 158, "glass", MUET, 4.5),
    (36, 226, 473, 273, "glass", MUET, 4.5),
    (231, 7, 405, 34, "focus", BLANC, 4.5), (8, 80, 473, 103, "focus", DOUX, 4.5), (8, 80, 473, 103, "focus", ACCENT, 3.0),
    (36, 226, 473, 273, "focus", MUET, 4.5),
    (0, 299, 480, 317, "tabs", MUET, 4.5), (0, 299, 480, 317, "tabs", ACCENT, 3.0),
];
const WIN: [usize; 4] = [12, 112, 187, 103]; // la case d'aperçu de l'accueil, d'où vient la vignette

fn refus<T>(code: impl Into<String>, detail: impl Into<String>) -> Res<T> {
    Err(Erreur::refus(code, detail))
}

/* ---------- Couleurs (entiers 0xRRGGBB), comme themes_od3d.py et l'imprimante ---------- */
// luminance WCAG d'un canal tel que l'écran le montre (6 bits par canal) : la table vient de JavaScript, dont la puissance
// diffère de celle de Rust au dernier chiffre
static LIN: LazyLock<Vec<f64>> = LazyLock::new(|| json::donnees(include_str!("donnees/od3t.json")).nombres());
fn lum(c: i32) -> f64 {
    let l = &*LIN;
    0.2126 * l[((c >> 18) & 0x3F) as usize] + 0.7152 * l[((c >> 10) & 0x3F) as usize] + 0.0722 * l[((c >> 2) & 0x3F) as usize]
}
fn contraste(a: i32, b: i32) -> f64 {
    let (mut x, mut y) = (lum(a), lum(b));
    if x < y {
        std::mem::swap(&mut x, &mut y);
    }
    (x + 0.05) / (y + 0.05)
}
fn add(c: i32, dr: i32, dg: i32, db: i32) -> i32 {
    ((((c >> 16) & 0xFF) + dr).clamp(0, 255) << 16) | ((((c >> 8) & 0xFF) + dg).clamp(0, 255) << 8) | ((c & 0xFF) + db).clamp(0, 255)
}
fn mix(a: i32, b: i32, w: i32) -> i32 {
    let w = w.clamp(0, 256);
    [16, 8, 0].iter().fold(0, |out, &s| {
        let (ca, cb) = ((a >> s) & 0xFF, (b >> s) & 0xFF);
        out | (((ca + (((cb - ca) * w) >> 8)) & 0xFF) << s)
    })
}
fn cle(c: i32) -> i32 {
    let b = c & 0xFF;
    (c & 0xFFFF00) | if b <= 251 { b + 4 } else { b - 4 }
}
fn plus_clair(c: i32) -> i32 {
    add(c, 14, 15, 17)
}
fn noir_sur(accent: i32) -> bool {
    contraste(0, accent) >= contraste(0xFFFFFF, accent)
}
fn ent(v: &Val) -> i32 {
    js::i32(js::nombre(v))
}

struct Palette {
    screen: i32, tab_bar: i32, surface: i32, secondary: i32, tile: i32, line: i32, thumb_back: i32, accent: i32, on_accent: i32,
    accent_focus: i32, choice: i32, grid: i32, crosshair: i32, veil: i32, canvas: i32, glass: i32, glass_focus: i32,
}
fn palette(c: &Val) -> Palette {
    let n = |k| ent(c.champ(k));
    let screen = mix(n("page_top"), n("page_bottom"), 128);
    let (surface, accent) = (n("surface"), n("accent"));
    let thumb_back = mix(screen, surface, 140);
    Palette {
        screen, tab_bar: n("tab_bar"), surface, secondary: add(surface, 10, 11, 12), tile: add(surface, 14, 15, 17),
        line: add(surface, 20, 21, 23), thumb_back, accent, on_accent: if noir_sur(accent) { 0 } else { 0xFFFFFF },
        accent_focus: mix(accent, 0xFFFFFF, 64), choice: mix(screen, accent, 36), grid: add(thumb_back, 10, 12, 12),
        crosshair: mix(thumb_back, accent, 115), veil: mix(0, screen, 115), canvas: cle(screen), glass: cle(surface),
        glass_focus: cle(plus_clair(surface)),
    }
}

/// Les couleurs clés qui se confondent avec une autre couleur de l'écran (règle 3 du § 3.3).
fn collisions(p: &Palette) -> Vec<&'static str> {
    let six = |c: i32| c & 0xFCFCFC;
    let cles = [("canvas", p.canvas), ("glass", p.glass), ("glass_focus", p.glass_focus), ("tab_bar", p.tab_bar), ("screen", p.screen)];
    let autres: Vec<i32> = [p.surface, p.secondary, p.tile, p.line, p.thumb_back, p.accent, p.on_accent, p.accent_focus, p.choice, p.grid, p.crosshair, p.veil]
        .iter().chain(TEXTS.iter()).map(|&c| six(c)).collect();
    cles.iter().filter(|&&(k, c)| autres.contains(&six(c)) || cles.iter().any(|&(j, d)| j != k && six(d) == six(c))).map(|&(k, _)| k).collect()
}

/// Les règles de lisibilité de l'imprimante (§ 3.3, 1 à 3) : (cle, rapport, ok).
fn regles(c: &Val) -> Vec<(&'static str, f64, bool)> {
    let p = palette(c);
    let (haut, bas, m) = (ent(c.champ("page_top")), ent(c.champ("page_bottom")), TEXT_MUTED);
    let mut r: Vec<_> = [("muet_haut", m, haut), ("muet_bas", m, bas), ("muet_cartes", m, p.surface), ("muet_onglets", m, p.tab_bar),
        ("accent_cartes", p.accent, p.surface), ("accent_haut", p.accent, haut), ("sur_accent", p.on_accent, p.accent)]
        .iter().map(|&(nom, a, b)| { let rapport = contraste(a, b); (nom, rapport, rapport >= 4.5) }).collect();
    r.push(("distinctes", 0.0, collisions(&p).is_empty()));
    r
}

fn verifier_couleurs(c: &Val) -> Res<()> {
    match regles(c).iter().find(|r| !r.2) {
        Some(r) => refus(if r.0 == "distinctes" { "bad_colors" } else { "low_contrast" }, r.0),
        None => Ok(()),
    }
}

/// Des couleurs proches de c que l'imprimante accepte : fonds assombris, accent éclairci (4,6:1, comme nos thèmes),
/// couleurs clés écartées d'un pas de bleu ; en dernier recours, les gris de nos thèmes d'écuries avec l'accent.
fn corriger(c0: &Val) -> Val {
    let mut c = match c0.nu() { Val::Objet(_) => c0.nu().clone(), _ => objet! {} };
    let fonds = |c: &mut Val| {
        for k in ["page_top", "page_bottom", "surface", "tab_bar"] {
            for _ in 0..40 {
                let v = ent(c.champ(k));
                if contraste(TEXT_MUTED, v) >= 4.6 {
                    break;
                }
                c.poser(k, mix(v, 0, 32));
            }
        }
    };
    let accent = |c: &mut Val| {
        let base = ent(c.champ("accent"));
        for w in (0..=256).step_by(4) {
            let a = mix(base, 0xFFFFFF, w);
            c.poser("accent", a);
            let sur = if noir_sur(a) { 0 } else { 0xFFFFFF };
            if [contraste(a, ent(c.champ("surface"))), contraste(a, ent(c.champ("page_top"))), contraste(sur, a)].iter().all(|&x| x >= 4.6) {
                return;
            }
        }
    };
    let ecarter = |c: &mut Val| {
        let pas = |c: &mut Val, k: &'static str| {
            let x = ent(c.champ(k));
            c.poser(k, add(x, 0, 0, if (x & 0xFF) > 200 { -4 } else { 4 }));
        };
        for _ in 0..64 {
            let k = collisions(&palette(c));
            if k.is_empty() {
                return;
            }
            if k.contains(&"tab_bar") {
                pas(c, "tab_bar");
            } else if k.contains(&"screen") || k.contains(&"canvas") {
                pas(c, "page_top");
                pas(c, "page_bottom");
            } else {
                pas(c, "surface");
            }
        }
    };
    fonds(&mut c);
    accent(&mut c);
    ecarter(&mut c);
    fonds(&mut c);
    accent(&mut c);
    if regles(&c).iter().all(|r| r.2) {
        return c;
    }
    for (k, v) in [("page_top", 0x16171B), ("page_bottom", 0x060708), ("surface", 0x292B2F), ("tab_bar", 0x090A0B)] {
        c.poser(k, v);
    }
    c.poser("accent", c0.champ("accent").clone());
    accent(&mut c);
    c
}

/* ---------- Images ---------- */
/// Couleurs réduites sans tramage par coupe médiane, sur les couleurs à 6 bits par canal (ce que l'écran montre) ;
/// px : RGB ; (palette r, g, b…, index) avec max couleurs au plus.
fn quantifier(px: &[u8], max: usize) -> (Vec<i32>, Vec<u8>) {
    let code: Vec<usize> = px.chunks_exact(3).map(|p| (usize::from(p[0] >> 2) << 12) | (usize::from(p[1] >> 2) << 6) | usize::from(p[2] >> 2)).collect();
    let mut compte = vec![0u32; 1 << 18];
    for &c in &code {
        compte[c] += 1;
    }
    let mut liste: Vec<usize> = (0..compte.len()).filter(|&c| compte[c] != 0).collect();
    let axe = |c: usize, a: usize| (c >> (12 - 6 * a)) & 63;
    struct Boite { debut: usize, fin: usize, total: f64, s: [f64; 3], axe: usize, ecart: f64 }
    let boite = |liste: &[usize], debut: usize, fin: usize| {
        let (mut total, mut s, mut s2) = (0.0, [0.0; 3], [0.0; 3]);
        for &c in &liste[debut..fin] {
            let w = f64::from(compte[c]);
            total += w;
            for a in 0..3 {
                let v = axe(c, a) as f64;
                s[a] += w * v;
                s2[a] += w * v * v;
            }
        }
        // l'axe le plus étalé, et la somme des écarts au carré le long de cet axe : la boîte la plus mal rendue est coupée
        let (mut meilleur, mut ecart) = (0, -1.0);
        for a in 0..3 {
            let e = s2[a] - s[a] * s[a] / total;
            if e > ecart {
                ecart = e;
                meilleur = a;
            }
        }
        Boite { debut, fin, total, s, axe: meilleur, ecart: if fin - debut > 1 { ecart } else { 0.0 } }
    };
    let mut boites = if liste.is_empty() { Vec::new() } else { vec![boite(&liste, 0, liste.len())] };
    while boites.len() < max && !boites.is_empty() {
        let mut k = 0;
        for i in 1..boites.len() {
            if boites[i].ecart > boites[k].ecart {
                k = i;
            }
        }
        let b = &boites[k];
        if b.ecart.is_nan() || b.ecart <= 0.0 {
            break;
        }
        let (debut, fin, total, a) = (b.debut, b.fin, b.total, b.axe);
        liste[debut..fin].sort_by_key(|&c| axe(c, a));
        let (mut cumul, mut j) = (0.0, debut);
        while j < fin - 1 {
            cumul += f64::from(compte[liste[j]]);
            if cumul * 2.0 >= total {
                break;
            }
            j += 1;
        }
        let coupe = (j + 1).min(fin - 1);
        let deux = [boite(&liste, debut, coupe), boite(&liste, coupe, fin)];
        boites.splice(k..=k, deux);
    }
    let (mut pal, mut lut) = (Vec::new(), vec![0u8; 1 << 18]);
    for (k, b) in boites.iter().enumerate() {
        for a in 0..3 {
            pal.push(js::min(255.0, js::arrondi((b.s[a] / b.total) * 255.0 / 63.0)) as i32);
        }
        for &c in &liste[b.debut..b.fin] {
            lut[c] = k as u8;
        }
    }
    (pal, code.iter().map(|&c| lut[c]).collect())
}

/// La couche d'une zone : la couleur mélangée à l'image et son poids (le verre et la barre d'onglets, § 3.2).
fn couche_de(p: &Palette, couche: &str) -> (Option<i32>, i32) {
    match couche {
        "glass" => (Some(p.surface), GLASS),
        "focus" => (Some(plus_clair(p.surface)), GLASS),
        "tabs" => (Some(p.tab_bar), TABS),
        _ => (None, 0),
    }
}
fn couleur_de(pal: &[i32], k: f64) -> i32 {
    let lire = |j: f64| if j >= 0.0 && j.fract() == 0.0 { pal.get(j as usize).copied().unwrap_or(0) } else { 0 };
    let d = if 3.0 * k + 2.0 < pal.len() as f64 { 3.0 * k } else { 0.0 };
    (lire(d) << 16) | (lire(d + 1.0) << 8) | lire(d + 2.0)
}
fn vue(c: i32, dessous: Option<i32>, poids: i32) -> i32 {
    dessous.map_or(c, |d| mix(c, d, poids))
}
fn encre_de(p: &Palette, encre: Option<i32>) -> f64 {
    lum(encre.unwrap_or(p.accent))
}

// 9 × 9 : le minimum de chaque point et de ses voisins (MinFilter(9) de Pillow)
fn minimum(f: &[f32], r: usize) -> Vec<f32> {
    let (mut t, mut o) = (vec![0f32; f.len()], vec![0f32; f.len()]);
    let le_plus_petit = |v: f64, x: f32| js::min(v, f64::from(x));
    for y in 0..H {
        for x in 0..W {
            let l = &f[y * W + x.saturating_sub(r)..=y * W + (x + r).min(W - 1)];
            t[y * W + x] = l.iter().fold(1.0, |v, &x| le_plus_petit(v, x)) as f32;
        }
    }
    for y in 0..H {
        for x in 0..W {
            o[y * W + x] = (y.saturating_sub(r)..=(y + r).min(H - 1)).fold(1.0, |v, d| le_plus_petit(v, t[d * W + x])) as f32;
        }
    }
    o
}
// trois flous en boîte de rayon r : un flou gaussien d'écart-type r (GaussianBlur(7) de Pillow, à peu près)
fn flou(f: Vec<f32>, r: isize) -> Vec<f32> {
    let mut a = f;
    let mut b = vec![0f32; a.len()];
    let passe = |src: &[f32], dst: &mut [f32], horizontal: bool| {
        let (n, m) = if horizontal { (H, W) } else { (W, H) };
        for i in 0..n {
            let at = |j: isize| {
                let j = j.clamp(0, m as isize - 1) as usize;
                if horizontal { i * W + j } else { j * W + i }
            };
            let mut s = 0.0;
            for j in -r..=r {
                s += f64::from(src[at(j)]);
            }
            for j in 0..m as isize {
                dst[at(j)] = (s / (2 * r + 1) as f64) as f32;
                s += f64::from(src[at(j + r + 1)]) - f64::from(src[at(j - r)]);
            }
        }
    };
    for _ in 0..3 {
        passe(&a, &mut b, true);
        passe(&b, &mut a, false);
    }
    a
}

/// Le fond tel que l'imprimante le montrera : l'image RGBA assombrie en douceur sous les textes de l'accueil (zones
/// calmes, calm_image() de themes_od3d.py), en 256 couleurs sans tramage. Les points qui restent trop clairs prennent la
/// couleur la plus proche qui garde le texte lisible : le noir, en tête de palette, le garde toujours.
fn calmer(rgba: &Val, c: &Val) -> Res<(Vec<i32>, Vec<u8>)> {
    let (p, n) = (palette(c), W * H);
    let autres = if rgba.octets().is_none() { rgba.nombres() } else { Vec::new() };
    let mut base = vec![0f32; n * 3];
    for i in 0..n {
        for k in 0..3 {
            let j = 4 * i + k;
            base[3 * i + k] = match rgba.octets() {
                Some(o) => o.get(j).map_or(f32::NAN, |&v| f32::from(v)),
                None => autres.get(j).map_or(f32::NAN, |&v| v as f32),
            };
        }
    }
    let mut facteur = vec![1f32; n];
    const COEF: [f64; 3] = [0.2126, 0.7152, 0.0722];
    let lin = |v: f64| { let f = v.floor(); if (0.0..256.0).contains(&f) { LIN[f as usize / 4] } else { f64::NAN } };
    for (x0, y0, x1, y1, couche, encre, besoin) in ZONES {
        let cible = (encre_de(&p, encre) + 0.05) / (besoin * 1.06) - 0.05;
        let (dessous, poids) = couche_de(&p, couche);
        for y in y0..y1 {
            for x in x0..x1 {
                let i = y * W + x;
                let mut l = 0.0;
                for k in 0..3 {
                    let mut v = f64::from(base[3 * i + k]);
                    if let Some(d) = dessous {
                        v += (f64::from((d >> (16 - 8 * k)) & 0xFF) - v) * (f64::from(poids) / 256.0);
                    }
                    l += COEF[k] * lin(v);
                }
                if l > cible {
                    let f = js::min(1.0, js::max(0.04, (cible / js::max(l, 1e-6)).powf(1.0 / 2.2)));
                    facteur[i] = js::min(f64::from(facteur[i]), f) as f32;
                }
            }
        }
    }
    let doux = flou(minimum(&facteur, 4), 7);
    let px: Vec<u8> = base.iter().enumerate().map(|(j, &v)| js::min(255.0, (f64::from(v) * f64::from(doux[j / 3]) + 0.5).floor()) as u8).collect();
    let (q_pal, q_idx) = quantifier(&px, 255);
    let pal = [vec![0, 0, 0], q_pal].concat();
    let mut idx: Vec<u8> = q_idx.iter().map(|&v| v.wrapping_add(1)).collect();
    nettoyer(&pal, &mut idx, &p)?;
    Ok((pal, idx))
}

fn nettoyer(pal: &[i32], idx: &mut [u8], p: &Palette) -> Res<()> {
    let mut masque = vec![0u16; W * H];
    let nb = pal.len() / 3;
    for (z, &(x0, y0, x1, y1, ..)) in ZONES.iter().enumerate() {
        for y in y0..y1 {
            for x in x0..x1 {
                masque[y * W + x] |= 1 << z;
            }
        }
    }
    // marge de 1 % sur le calcul de l'imprimante, qui peut arrondir autrement
    let oks: Vec<Vec<bool>> = ZONES.iter().map(|&(_, _, _, _, couche, encre, besoin)| {
        let ((dessous, poids), e) = (couche_de(p, couche), encre_de(p, encre));
        (0..nb).map(|k| (e + 0.05) / (lum(vue(couleur_de(pal, k as f64), dessous, poids)) + 0.05) >= besoin * 1.01).collect()
    }).collect();
    let mut remplacants: HashMap<u16, Vec<u8>> = HashMap::new();
    for (i, &m) in masque.iter().enumerate() {
        if m == 0 {
            continue;
        }
        if let Entry::Vacant(place) = remplacants.entry(m) {
            let ok: Vec<bool> = (0..nb).map(|k| (0..ZONES.len()).all(|z| (m >> z) & 1 == 0 || oks[z][k])).collect();
            if !ok.contains(&true) {
                return refus("low_contrast_image", "aucune couleur ne garde le texte lisible");
            }
            let r = (0..nb).map(|k| {
                if ok[k] {
                    return k as u8;
                }
                let (mut meilleur, mut d) = (0, i32::MAX);
                for j in (0..nb).filter(|&j| ok[j]) {
                    let e: i32 = (0..3).map(|c| (pal[3 * j + c] - pal[3 * k + c]).pow(2)).sum();
                    if e < d {
                        d = e;
                        meilleur = j;
                    }
                }
                meilleur as u8
            }).collect();
            place.insert(r);
        }
        idx[i] = remplacants[&m].get(usize::from(idx[i])).copied().unwrap_or(0);
    }
    Ok(())
}

/// RGBA d'une image en palette (pour l'aperçu, et pour garder la source d'un thème importé).
fn rgba_de(pal: &[i32], idx: impl ExactSizeIterator<Item = f64>) -> Vec<u8> {
    let mut o = Vec::with_capacity(idx.len() * 4);
    for k in idx {
        let c = couleur_de(pal, k);
        o.extend([c >> 16, (c >> 8) & 0xFF, c & 0xFF, 255].map(|v| v.clamp(0, 255) as u8));
    }
    o
}

// Vignette du choix du thème : la case d'aperçu de l'accueil mise à 220 de large, le haut gardé (tile_of() du firmware)
fn vignette(rgba: &[u8]) -> Vec<u8> {
    let [wx, wy, ww, wh] = WIN;
    let kx = TILE_W as f64 / ww as f64;
    let ky = js::arrondi(wh as f64 * kx) / wh as f64;
    let mut out = vec![0u8; TILE_W * TILE_H * 3];
    for y in 0..TILE_H {
        for x in 0..TILE_W {
            let sx = js::min(ww as f64 - 1.0, js::max(0.0, (x as f64 + 0.5) / kx - 0.5));
            let sy = js::min(wh as f64 - 1.0, js::max(0.0, (y as f64 + 0.5) / ky - 0.5));
            let (x0, y0) = (sx.floor() as usize, sy.floor() as usize);
            let (x1, y1) = ((x0 + 1).min(ww - 1), (y0 + 1).min(wh - 1));
            let (fx, fy) = (sx - x0 as f64, sy - y0 as f64);
            for k in 0..3 {
                let v = |x: usize, y: usize| f64::from(rgba[4 * ((wy + y) * W + wx + x) + k]);
                out[3 * (y * TILE_W + x) + k] =
                    js::arrondi(v(x0, y0) * (1.0 - fx) * (1.0 - fy) + v(x1, y0) * fx * (1.0 - fy) + v(x0, y1) * (1.0 - fx) * fy + v(x1, y1) * fx * fy) as u8;
            }
        }
    }
    let (pal, idx) = quantifier(&out, 256);
    art(&idx, TILE_W, TILE_H, &pal)
}

// Plages répétées dès 3 points seulement : une ligne fait alors au plus w + ⌈w / 128⌉ octets (484), la borne de
// l'imprimante ; des plages de 2 entre des points isolés la dépassaient sur une image bruitée.
fn packbits(row: &[u8], out: &mut Vec<u8>) {
    let vider = |out: &mut Vec<u8>, lit: &[u8]| {
        for m in lit.chunks(128) {
            out.push(m.len() as u8 - 1);
            out.extend_from_slice(m);
        }
    };
    let (mut lit, mut i) = (0, 0); // lit : le début des points isolés en attente
    while i < row.len() {
        let mut j = i;
        while j < row.len() && row[j] == row[i] && j - i < 128 {
            j += 1;
        }
        if j - i >= 3 {
            vider(out, &row[lit..i]);
            out.push(0x80 | (j - i - 1) as u8);
            out.push(row[i]);
            i = j;
            lit = i;
        } else {
            i += 1;
        }
    }
    vider(out, &row[lit..]);
}

/// Une image .art version 2 (§ 2.2).
fn art(idx: &[u8], w: usize, h: usize, pal: &[i32]) -> Vec<u8> {
    let mut o = vec![0x4F, 0x44, 0x33, 0x41, 2, 8];
    for v in [w, h, pal.len() / 3] {
        o.extend_from_slice(&(v as u16).to_le_bytes());
    }
    o.extend(pal.iter().map(|&v| v as u8));
    let mut lignes = Vec::new();
    for ligne in idx.chunks(w) {
        o.extend_from_slice(&(lignes.len() as u32).to_le_bytes());
        packbits(ligne, &mut lignes);
    }
    debug_assert_eq!(idx.len(), w * h);
    o.extend_from_slice(&(lignes.len() as u32).to_le_bytes());
    o.extend(lignes);
    o
}

fn decoder_ligne(d: &[u8], out: &mut [u8]) {
    let (w, mut o, mut litteral, mut repete) = (out.len(), 0, 0u32, 0usize);
    for &c in d {
        if o >= w {
            break;
        }
        if litteral > 0 {
            out[o] = c;
            o += 1;
            litteral -= 1;
        } else if repete > 0 {
            let k = repete.min(w - o);
            out[o..o + k].fill(c);
            o += k;
            repete = 0;
        } else if c & 0x80 != 0 {
            repete = usize::from(c & 0x7F) + 1;
        } else {
            litteral = u32::from(c) + 1;
        }
    }
}

fn u16_le(d: &[u8], i: usize) -> usize {
    usize::from(u16::from_le_bytes([d[i], d[i + 1]]))
}
fn u32_le(d: &[u8], i: usize) -> u64 {
    u64::from(u32::from_le_bytes([d[i], d[i + 1], d[i + 2], d[i + 3]]))
}

struct Art { w: usize, h: usize, pal: Vec<i32>, idx: Vec<u8> }
/// Relit une image .art comme l'imprimante (check_art).
fn lire_art(d: &[u8], w: usize, h: usize, quoi: &str) -> Res<Art> {
    let code = format!("bad_{quoi}");
    if d.len() < 12 || d[..4] != [0x4F, 0x44, 0x33, 0x41] {
        return refus(code, "pas une image .art");
    }
    let (version, bpp, aw, ah, n) = (d[4], d[5], u16_le(d, 6), u16_le(d, 8), u16_le(d, 10));
    let table = 12 + 3 * n;
    let debut = table + 4 * (h + 1);
    if version != 2 || bpp != 8 || aw != w || ah != h || !(1..=256).contains(&n) || debut > d.len() {
        return refus(code, format!("en-tête : version {version}, {aw} × {ah}, {n} couleurs"));
    }
    let pos: Vec<u64> = (0..=h).map(|y| u32_le(d, table + 4 * y)).collect();
    let max = (w + w.div_ceil(128)) as u64;
    if pos[0] != 0 || pos.windows(2).any(|p| p[1] < p[0] || p[1] - p[0] > max) || debut as u64 + pos[h] != d.len() as u64 {
        return refus(code, "table des lignes");
    }
    let mut idx = vec![0u8; w * h];
    for (y, ligne) in idx.chunks_mut(w).enumerate() {
        decoder_ligne(&d[debut + pos[y] as usize..debut + pos[y + 1] as usize], ligne);
    }
    Ok(Art { w, h, pal: d[12..table].iter().map(|&v| i32::from(v)).collect(), idx })
}
fn en_nombres(pal: &[i32]) -> Val {
    Val::Nombres(pal.iter().map(|&v| f64::from(v)).collect())
}
impl From<Art> for Val {
    fn from(a: Art) -> Val {
        objet! { "w" => a.w, "h" => a.h, "pal" => en_nombres(&a.pal), "idx" => a.idx }
    }
}

/// Les textes de l'accueil sur le fond, calcul de l'imprimante (check_zones de theme_perso.py).
fn verifier_zones(im: &Art, c: &Val) -> Res<()> {
    let p = palette(c);
    for (x0, y0, x1, y1, couche, encre, besoin) in ZONES {
        let (dessous, poids) = couche_de(&p, couche);
        let mut vus = [false; 256];
        let mut pire = 0.0;
        for y in y0..y1 {
            for x in x0..x1 {
                let k = im.idx[y * W + x];
                if vus[usize::from(k)] {
                    continue;
                }
                vus[usize::from(k)] = true;
                pire = js::max(pire, lum(vue(couleur_de(&im.pal, f64::from(k)), dessous, poids)));
            }
        }
        if (encre_de(&p, encre) + 0.05) / (pire + 0.05) < besoin {
            return refus("low_contrast_image", format!("zone {x0},{y0} ({couche})"));
        }
    }
    Ok(())
}

/* ---------- Sons (§ 2.3) ---------- */
fn octets_sons(sons: &Val) -> Res<Vec<u8>> {
    let mut o = Vec::new();
    for cue in CUES {
        let liste = sons.champ(cue);
        let notes = liste.elements();
        if notes.len() > 255 {
            return refus("bad_sounds", format!("{cue} : trop de notes"));
        }
        o.push(notes.len() as u8);
        for note in notes.iter() {
            let n = note.elements();
            let (hz, ms) = (arg(&n, 0), arg(&n, 1));
            let u16_de = |v: &Val| v.num().filter(|x| x.fract() == 0.0 && (0.0..=65535.0).contains(x)).map(|x| x as u16);
            let (Some(a), Some(b)) = (u16_de(hz), u16_de(ms)) else {
                return refus("bad_sounds", format!("{cue} : note {} Hz {} ms", js::chaine(hz), js::chaine(ms)));
            };
            o.extend_from_slice(&a.to_le_bytes());
            o.extend_from_slice(&b.to_le_bytes());
        }
    }
    lire_sons(&o)?; // mêmes bornes que l'imprimante
    Ok(o)
}

fn lire_sons(d: &[u8]) -> Res {
    let (mut p, mut total) = (0, 0);
    let mut out = Vec::new();
    for cue in CUES {
        if p >= d.len() {
            return refus("bad_sounds", "trop court");
        }
        let n = usize::from(d[p]);
        p += 1;
        total += n;
        if n > 16 || total > 64 || d.len() - p < 4 * n {
            return refus("bad_sounds", format!("{cue} : trop de notes"));
        }
        let notes: Vec<[f64; 2]> = (0..n).map(|k| [u16_le(d, p + 4 * k) as f64, u16_le(d, p + 4 * k + 2) as f64]).collect();
        p += 4 * n;
        for &[hz, ms] in &notes {
            if (hz != 0.0 && !(100.0..=8000.0).contains(&hz)) || !(1.0..=2000.0).contains(&ms) {
                return refus("bad_sounds", format!("{cue} : note {hz} Hz {ms} ms hors bornes"));
            }
        }
        if notes.iter().map(|n| n[1]).sum::<f64>() > 4000.0 {
            return refus("bad_sounds", format!("{cue} : 4 s au plus"));
        }
        if !notes.is_empty() {
            out.push((cue.into(), Val::from(notes)));
        }
    }
    if p != d.len() {
        return refus("bad_sounds", "octets en trop");
    }
    Ok(Val::Objet(out))
}

/* ---------- Textes, somme, fichier ---------- */
/// Le texte qu'encode TextEncoder (undefined : rien).
fn utf8(v: &Val) -> String {
    if v.indefini() { String::new() } else { js::chaine(v) }
}
fn controle(t: &str) -> bool {
    t.chars().any(|c| c <= '\u{1F}' || c == '\u{7F}')
}
fn texte(v: &Val, taille: usize, vide: bool, quoi: &str) -> Res<Vec<u8>> {
    let t = utf8(v);
    if t.len() >= taille {
        return refus(format!("bad_{quoi}"), format!("{} octets UTF-8 au plus", taille - 1));
    }
    if (!vide && t.is_empty()) || controle(&t) {
        return refus(format!("bad_{quoi}"), "vide ou caractère de contrôle");
    }
    let mut o = t.into_bytes();
    o.resize(taille, 0);
    Ok(o)
}
fn lire_texte(raw: &[u8], vide: bool, quoi: &str) -> Res<String> {
    let code = format!("bad_{quoi}");
    let fin = match raw.iter().position(|&x| x == 0) {
        Some(fin) if raw[fin..].iter().all(|&x| x == 0) && (fin != 0 || vide) => fin,
        _ => return refus(code, "texte terminé par 0 puis des 0"),
    };
    let Ok(t) = std::str::from_utf8(&raw[..fin]) else { return refus(code, "UTF-8") };
    if controle(t) {
        return refus(code, "caractère de contrôle");
    }
    Ok(t.to_string())
}

fn crc32(d: &[u8]) -> u32 {
    static TABLE: LazyLock<[u32; 256]> = LazyLock::new(|| std::array::from_fn(|n| (0..8).fold(n as u32, |c, _| if c & 1 != 0 { 0xEDB8_8320 ^ (c >> 1) } else { c >> 1 })));
    !d.iter().fold(!0u32, |c, &x| TABLE[usize::from(c as u8 ^ x)] ^ (c >> 8))
}
fn hex8(n: u32) -> String {
    format!("{n:08x}")
}
/// L'identifiant d'un thème sur l'imprimante (§ 2.1) : même nom et même catégorie = même thème.
fn identifiant(nom: &str, categorie: &str) -> String {
    hex8(crc32(format!("{nom}\0{categorie}").as_bytes()))
}
fn rvb(c: i32) -> [u8; 3] {
    [(c >> 16) as u8, (c >> 8) as u8, c as u8]
}
fn somme(o: &mut [u8]) {
    let c = crc32(&o[16..]);
    o[12..16].copy_from_slice(&c.to_le_bytes());
}

/// sections : art, tile, boot, sounds (vide : absente).
fn assembler(t: &Val, corps: [&[u8]; 4]) -> Res<Vec<u8>> {
    let taille = HEADER + corps.iter().map(|b| b.len()).sum::<usize>();
    if taille > MAX_FILE {
        return refus("too_big", format!("{taille} octets, {MAX_FILE} au plus"));
    }
    let mut o = vec![0u8; taille];
    o[..5].copy_from_slice(&[0x4F, 0x44, 0x33, 0x54, 1]);
    o[6..8].copy_from_slice(&(HEADER as u16).to_le_bytes());
    o[8..12].copy_from_slice(&(taille as u32).to_le_bytes());
    o[16..48].copy_from_slice(&texte(t.champ("nom"), 32, false, "name")?);
    let categorie = t.champ("categorie");
    let vide = Val::Texte(String::new());
    o[48..72].copy_from_slice(&texte(if js::vrai(categorie) { categorie } else { &vide }, 24, true, "category")?);
    let couleurs = t.champ("couleurs");
    for (i, k) in COLORS.iter().enumerate() {
        o[72 + 3 * i..75 + 3 * i].copy_from_slice(&rvb(ent(couleurs.champ(k))));
    }
    let led = t.champ("led");
    if !led.absent() {
        o[87] = 1;
        o[88..91].copy_from_slice(&rvb(ent(led)));
    }
    let mut at = HEADER;
    for (i, b) in corps.iter().enumerate() {
        if b.is_empty() {
            continue;
        }
        o[96 + 8 * i..100 + 8 * i].copy_from_slice(&(at as u32).to_le_bytes());
        o[100 + 8 * i..104 + 8 * i].copy_from_slice(&(b.len() as u32).to_le_bytes());
        o[at..at + b.len()].copy_from_slice(b);
        at += b.len();
    }
    somme(&mut o);
    Ok(o)
}

/// Un fichier .od3t de t = { nom, categorie, couleurs, led, fond et demarrage (RGBA 480 × 320, ou null), sons }. Relu
/// comme l'imprimante avant d'être rendu : { octets, resume, fond : l'image telle que l'imprimante la montrera }.
fn fabriquer(t: &Val) -> Res {
    let couleurs = t.champ("couleurs");
    verifier_couleurs(couleurs)?;
    let (mut sec_art, mut tile, mut boot, mut sounds) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    let mut fond = Val::Nul;
    if js::vrai(t.champ("fond")) {
        let (pal, idx) = calmer(t.champ("fond"), couleurs)?;
        sec_art = art(&idx, W, H, &pal);
        tile = vignette(&rgba_de(&pal, idx.iter().map(|&k| f64::from(k))));
        fond = objet! { "pal" => en_nombres(&pal), "idx" => idx };
    }
    let demarrage = t.champ("demarrage");
    if js::vrai(demarrage) {
        // les 44 lignes du bas sont la bande de la progression (§ 2.2) : noires, elles ne coûtent presque rien
        let o = octets(demarrage);
        let mut px = vec![0u8; W * H * 3];
        for i in 0..W * 276 {
            for k in 0..3 {
                px[3 * i + k] = o.get(4 * i + k).copied().unwrap_or(0);
            }
        }
        let (pal, idx) = quantifier(&px, 256);
        boot = art(&idx, W, H, &pal);
    }
    let sons = t.champ("sons");
    if CUES.iter().any(|c| sons.champ(c).longueur() > 0) {
        sounds = octets_sons(sons)?;
    }
    let o = assembler(t, [&sec_art, &tile, &boot, &sounds])?;
    let resume = lire(&o)?;
    Ok(objet! { "octets" => o, "resume" => resume, "fond" => fond })
}

/// Vérifie un fichier .od3t comme l'imprimante, sans jamais lire hors de ses bornes ; son résumé, avec ses images
/// décodées. Un fichier refusé lève un Refus avec le code de PrusaLink.
fn lire(d: &[u8]) -> Res {
    if d.len() < HEADER {
        return refus("too_small", "");
    }
    if d.len() > MAX_FILE {
        return refus("too_big", "");
    }
    if d[..4] != [0x4F, 0x44, 0x33, 0x54] {
        return refus("bad_magic", "");
    }
    if d[4] != 1 {
        return refus("bad_version", d[4].to_string());
    }
    let crc = u32_le(d, 12) as u32;
    if u32_le(d, 8) != d.len() as u64 || u16_le(d, 6) != HEADER {
        return refus("bad_size", "");
    }
    let nom = lire_texte(&d[16..48], false, "name")?;
    let categorie = lire_texte(&d[48..72], true, "category")?;
    let couleur = |i: usize| (i32::from(d[i]) << 16) | (i32::from(d[i + 1]) << 8) | i32::from(d[i + 2]);
    let couleurs = Val::Objet(COLORS.iter().enumerate().map(|(i, &k)| (k.into(), Val::from(couleur(72 + 3 * i)))).collect());
    let options = d[87];
    if d[5] != 0 || options & !1 != 0 || d[91..96].iter().any(|&x| x != 0) || (options & 1 == 0 && d[88..91].iter().any(|&x| x != 0)) {
        return refus("bad_layout", "octets réservés");
    }
    const NOMS: [&str; 4] = ["art", "tile", "boot", "sounds"];
    let mut sections = [(0u64, 0u64); 4];
    let len = d.len() as u64;
    for (i, k) in NOMS.iter().enumerate() {
        let (a, n) = (u32_le(d, 96 + 8 * i), u32_le(d, 100 + 8 * i));
        if (n == 0 && a != 0) || (n != 0 && (a < HEADER as u64 || a > len || n > len - a)) {
            return refus("bad_layout", *k);
        }
        for (j, &(oa, on)) in sections[..i].iter().enumerate() {
            if n != 0 && on != 0 && a < oa + on && oa < a + n {
                return refus("bad_layout", format!("{k} chevauche {}", NOMS[j]));
            }
        }
        sections[i] = (a, n);
    }
    if crc32(&d[16..]) != crc {
        return refus("bad_crc", "");
    }
    verifier_couleurs(&couleurs)?;
    let part = |i: usize| &d[sections[i].0 as usize..(sections[i].0 + sections[i].1) as usize];
    let tailles = Val::Objet(NOMS.iter().zip(sections).filter(|(_, s)| s.1 != 0).map(|(&k, s)| (k.into(), Val::from(s.1 as f64))).collect());
    let mut images = Vec::new();
    let mut sons = objet! {};
    if sections[0].1 != 0 {
        let a = lire_art(part(0), W, H, "art")?;
        verifier_zones(&a, &couleurs)?;
        images.push(("art".into(), Val::from(a)));
    }
    if sections[1].1 != 0 {
        if sections[1].1 > 32 * 1024 {
            return refus("bad_tile", "32 Ko au plus");
        }
        images.push(("tile".into(), Val::from(lire_art(part(1), TILE_W, TILE_H, "tile")?)));
    }
    if sections[2].1 != 0 {
        images.push(("boot".into(), Val::from(lire_art(part(2), W, H, "boot")?)));
    }
    if sections[3].1 != 0 {
        sons = lire_sons(part(3))?;
    }
    let led = if options & 1 != 0 { Val::from(couleur(88)) } else { Val::Nul };
    Ok(objet! {
        "nom" => nom.as_str(), "categorie" => categorie.as_str(), "id" => identifiant(&nom, &categorie), "taille" => d.len(), "crc" => hex8(crc),
        "couleurs" => couleurs, "led" => led, "sections" => tailles, "images" => Val::Objet(images), "sons" => sons
    })
}

/// Le même thème sous un autre nom ou une autre catégorie : seul l'en-tête change (les images ne dépendent que des couleurs).
fn renommer(mut o: Vec<u8>, nom: &Val, categorie: &Val) -> Res {
    for (v, debut, taille, vide, quoi) in [(nom, 16, 32, false, "name"), (categorie, 48, 24, true, "category")] {
        let t = texte(v, taille, vide, quoi)?;
        o.get_mut(debut..debut + taille).ok_or_else(|| Erreur::message("offset is out of bounds"))?.copy_from_slice(&t);
    }
    somme(&mut o);
    let resume = lire(&o)?;
    Ok(objet! { "octets" => o, "resume" => resume })
}

/* ---------- Ce que la page appelle ---------- */
/// Une suite d'octets reçue de la page (`new Uint8Array(v)`).
fn octets(v: &Val) -> Rc<Vec<u8>> {
    v.octets().cloned().unwrap_or_else(|| Rc::new(v.nombres().into_iter().map(|x| js::u32(x) as u8).collect()))
}
pub const FONCTIONS: &[&str] = &["contraste", "palette", "regles", "corriger", "calmer", "rgbaDe", "fabriquer", "lire", "renommer", "identifiant", "assembler", "crc32"];
pub fn constantes() -> Val {
    let zones: Vec<Val> = ZONES.iter().map(|&(x0, y0, x1, y1, couche, encre, besoin)| liste![x0, y0, x1, y1, couche, encre.map_or(Val::from("accent"), Val::from), besoin]).collect();
    let noms = |l: &[&str]| l.iter().map(|&s| Val::from(s)).collect::<Vec<_>>();
    objet! {
        "W" => W, "H" => H, "MAX_FILE" => MAX_FILE, "CUES" => noms(&CUES), "COLORS" => noms(&COLORS), "ZONES" => zones,
        "WIN" => WIN.iter().map(|&v| v as f64).collect::<Vec<f64>>(), "TEXT" => TEXT, "TEXT_SOFT" => TEXT_SOFT,
        "TEXT_MUTED" => TEXT_MUTED, "GLASS" => GLASS, "TABS" => TABS
    }
}
pub fn appeler(f: &str, a: &[Val]) -> Res {
    let v = arg(a, 0);
    Ok(match f {
        "contraste" => Val::from(contraste(ent(v), ent(arg(a, 1)))),
        "palette" => {
            let p = palette(v);
            // surface, accent et tab_bar sont rendus tels que reçus
            objet! {
                "screen" => p.screen, "tab_bar" => v.champ("tab_bar").clone(), "surface" => v.champ("surface").clone(),
                "secondary" => p.secondary, "tile" => p.tile, "line" => p.line, "thumb_back" => p.thumb_back, "accent" => v.champ("accent").clone(),
                "on_accent" => p.on_accent, "accent_focus" => p.accent_focus, "choice" => p.choice, "grid" => p.grid,
                "crosshair" => p.crosshair, "veil" => p.veil, "canvas" => p.canvas, "glass" => p.glass, "glass_focus" => p.glass_focus
            }
        }
        "regles" => Val::Liste(regles(v).into_iter().map(|(cle, rapport, ok)| objet! { "cle" => cle, "rapport" => rapport, "ok" => ok }).collect()),
        "corriger" => corriger(v),
        "calmer" => {
            let (pal, idx) = calmer(v, arg(a, 1))?;
            objet! { "pal" => en_nombres(&pal), "idx" => idx }
        }
        "rgbaDe" => {
            let pal: Vec<i32> = v.nombres().into_iter().map(js::i32).collect();
            let idx = arg(a, 1);
            let o = match idx.octets() {
                Some(o) => rgba_de(&pal, o.iter().map(|&k| f64::from(k))),
                None => rgba_de(&pal, idx.nombres().into_iter()),
            };
            Val::Pixels(Rc::new(o))
        }
        "fabriquer" => fabriquer(v)?,
        "lire" => lire(&octets(v))?,
        "renommer" => renommer(octets(v).to_vec(), arg(a, 1), arg(a, 2))?,
        "identifiant" => Val::from(identifiant(&utf8(v), &utf8(arg(a, 1)))),
        "assembler" => {
            let s = arg(a, 1);
            let corps = ["art", "tile", "boot", "sounds"].map(|k| octets(s.champ(k)));
            Val::from(assembler(v, [&corps[0], &corps[1], &corps[2], &corps[3]])?)
        }
        "crc32" => Val::from(crc32(&octets(v))),
        _ => unreachable!(),
    })
}
