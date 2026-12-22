//! L'arithmétique de JavaScript, quand celle de Rust en diffère : les fichiers tracés et les projets déjà enregistrés
//! doivent rester les mêmes au centième près.
use crate::valeur::Val;

/// Math.round : la moitié monte toujours (−2,5 → −2).
pub fn arrondi(x: f64) -> f64 {
    let f = x.floor();
    let r = if x - f >= 0.5 { f + 1.0 } else { f };
    if r == 0.0 && x.is_sign_negative() { -0.0 } else { r }
}
/// Math.max et Math.min : NaN l'emporte (f64::max l'ignorerait).
pub fn max(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() { f64::NAN } else if a > b || (a == b && a.is_sign_positive()) { a } else { b }
}
pub fn min(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() { f64::NAN } else if a < b || (a == b && a.is_sign_negative()) { a } else { b }
}
/// Math.min(b, Math.max(a, v))
pub fn borner(v: f64, [a, b]: [f64; 2]) -> f64 {
    min(b, max(a, v))
}
/// Math.hypot, calculé comme V8 (somme de Kahan sur les côtés ramenés au plus grand).
pub fn hypot(x: f64, y: f64) -> f64 {
    hypot_n(&[x, y])
}
pub fn hypot_n(l: &[f64]) -> f64 {
    let m = l.iter().fold(0.0f64, |m, v| if v.abs() > m { v.abs() } else { m });
    if m == f64::INFINITY {
        return m;
    }
    if l.iter().any(|v| v.is_nan()) {
        return f64::NAN;
    }
    if m == 0.0 {
        return 0.0;
    }
    let (mut somme, mut reste) = (0.0f64, 0.0f64);
    for v in l {
        let n = v.abs() / m;
        let s = n * n - reste;
        let t = somme + s;
        reste = (t - somme) - s;
        somme = t;
    }
    somme.sqrt() * m
}
/// Number.prototype.toFixed : une moitié exacte s'éloigne de zéro (Rust arrondit au pair).
pub fn fixe(x: f64, n: usize) -> String {
    if !x.is_finite() || x.abs() >= 1e21 {
        return chiffres(x);
    }
    let a = x.abs();
    let t = a * 2f64.powi(n as i32 + 1); // une moitié exacte : x = impair ÷ 2^(n+1)
    let a = if t < 9_007_199_254_740_992.0 && t.fract() == 0.0 && t % 2.0 == 1.0 { a.next_up() } else { a };
    format!("{}{a:.n$}", if x < 0.0 { "-" } else { "" })
}
/// String(x) pour un nombre.
pub fn chiffres(x: f64) -> String {
    if x.is_nan() {
        return "NaN".into();
    }
    if x == 0.0 {
        return "0".into();
    }
    if x.is_infinite() {
        return if x > 0.0 { "Infinity".into() } else { "-Infinity".into() };
    }
    let signe = if x < 0.0 { "-" } else { "" };
    let e = format!("{:e}", x.abs());
    let (m, exp) = e.split_once('e').unwrap();
    let (d, n) = (m.replace('.', ""), exp.parse::<i32>().unwrap() + 1);
    let k = d.len() as i32;
    let corps = if k <= n && n <= 21 {
        d + &"0".repeat((n - k) as usize)
    } else if 0 < n && n <= 21 {
        format!("{}.{}", &d[..n as usize], &d[n as usize..])
    } else if -6 < n && n <= 0 {
        format!("0.{}{d}", "0".repeat((-n) as usize))
    } else {
        let e = n - 1;
        let m = if k == 1 { d } else { format!("{}.{}", &d[..1], &d[1..]) };
        format!("{m}e{}{}", if e < 0 { '-' } else { '+' }, e.abs())
    };
    format!("{signe}{corps}")
}
fn blanc(c: char) -> bool {
    c.is_whitespace() || c == '\u{FEFF}'
}
/// La longueur du nombre décimal en tête de `s` (0 : aucun).
pub fn decimal(s: &str) -> usize {
    let o = s.as_bytes();
    let mut i = usize::from(matches!(o.first(), Some(b'+' | b'-')));
    let suite = |mut i: usize| { let d = i; while matches!(o.get(i), Some(b'0'..=b'9')) { i += 1; } (i, i - d) };
    let (j, entiers) = suite(i);
    i = j;
    let mut decimales = 0;
    if o.get(i) == Some(&b'.') {
        let (j, n) = suite(i + 1);
        if entiers + n > 0 {
            decimales = n;
            i = j;
        }
    }
    if entiers + decimales == 0 {
        return 0;
    }
    if matches!(o.get(i), Some(b'e' | b'E')) {
        let s = i + 1 + usize::from(matches!(o.get(i + 1), Some(b'+' | b'-')));
        let (j, n) = suite(s);
        if n > 0 {
            i = j;
        }
    }
    i
}
/// Number(texte)
pub fn nombre_texte(t: &str) -> f64 {
    let t = t.trim_matches(blanc);
    if t.is_empty() {
        return 0.0;
    }
    match t {
        "Infinity" | "+Infinity" => return f64::INFINITY,
        "-Infinity" => return f64::NEG_INFINITY,
        _ => {}
    }
    for (p, base) in [("0x", 16), ("0X", 16), ("0o", 8), ("0O", 8), ("0b", 2), ("0B", 2)] {
        if let Some(r) = t.strip_prefix(p) {
            return if r.is_empty() { f64::NAN } else { r.chars().try_fold(0.0, |a, c| c.to_digit(base).map(|d| a * f64::from(base) + f64::from(d))).unwrap_or(f64::NAN) };
        }
    }
    if decimal(t) == t.len() { t.parse().unwrap_or(f64::NAN) } else { f64::NAN }
}
/// parseFloat(texte)
pub fn parse_float(t: &str) -> f64 {
    let t = t.trim_start_matches(blanc);
    if t.starts_with("Infinity") || t.starts_with("+Infinity") {
        return f64::INFINITY;
    }
    if t.starts_with("-Infinity") {
        return f64::NEG_INFINITY;
    }
    match decimal(t) { 0 => f64::NAN, n => t[..n].parse().unwrap_or(f64::NAN) }
}
/// parseInt(texte, base)
pub fn parse_int(t: &str, base: u32) -> f64 {
    let t = t.trim_start_matches(blanc);
    let (neg, t) = match t.as_bytes().first() { Some(b'-') => (true, &t[1..]), Some(b'+') => (false, &t[1..]), _ => (false, t) };
    let t = if base == 16 { t.strip_prefix("0x").or_else(|| t.strip_prefix("0X")).unwrap_or(t) } else { t };
    let mut n = None;
    for d in t.chars().map_while(|c| c.to_digit(base)) {
        n = Some(n.unwrap_or(0.0) * f64::from(base) + f64::from(d));
    }
    n.map_or(f64::NAN, |v: f64| if neg { -v } else { v })
}
/// Number(v)
pub fn nombre(v: &Val) -> f64 {
    match v.nu() {
        Val::Num(n) => *n,
        Val::Nul | Val::Bool(false) => 0.0,
        Val::Bool(true) => 1.0,
        Val::Texte(t) => nombre_texte(t),
        l if l.est_liste() => nombre_texte(&chaine(l)),
        _ => f64::NAN,
    }
}
/// `Number(v) || d`
pub fn nombre_ou(v: &Val, d: f64) -> f64 {
    let n = nombre(v);
    if n.is_nan() || n == 0.0 { d } else { n }
}
/// Boolean(v)
pub fn vrai(v: &Val) -> bool {
    match v.nu() {
        Val::Indefini | Val::Nul | Val::Bool(false) => false,
        Val::Num(n) => !(n.is_nan() || *n == 0.0),
        Val::Texte(t) => !t.is_empty(),
        _ => true,
    }
}
/// String(v)
pub fn chaine(v: &Val) -> String {
    match v.nu() {
        Val::Indefini => "undefined".into(),
        Val::Nul => "null".into(),
        Val::Bool(b) => b.to_string(),
        Val::Num(n) => chiffres(*n),
        Val::Texte(t) => t.clone(),
        l if l.est_liste() => l.elements().iter().map(|x| if x.absent() { String::new() } else { chaine(x) }).collect::<Vec<_>>().join(","),
        _ => "[object Object]".into(),
    }
}
/// `x | 0`
pub fn i32(x: f64) -> i32 {
    u32(x) as i32
}
/// `x >>> 0`
pub fn u32(x: f64) -> u32 {
    if !x.is_finite() { 0 } else { x.trunc().rem_euclid(4_294_967_296.0) as u32 }
}
/// Uint8ClampedArray : au plus proche, la moitié au pair.
pub fn pixel(x: f64) -> u8 {
    if x.is_nan() { 0 } else { x.clamp(0.0, 255.0).round_ties_even() as u8 }
}
/// Array.prototype.sort : stable ; `ordre` rend ce que rend la fonction de JavaScript (a − b). Ne panique jamais, même
/// avec un ordre incohérent (NaN).
pub fn trier<T: Clone>(l: &mut [T], mut ordre: impl FnMut(&T, &T) -> f64) {
    let n = l.len();
    if n < 2 {
        return;
    }
    let mut a = l.to_vec();
    let mut pas = 1;
    while pas < n {
        let mut b = Vec::with_capacity(n);
        for d in (0..n).step_by(2 * pas) {
            let (m, f) = ((d + pas).min(n), (d + 2 * pas).min(n));
            let (mut i, mut j) = (d, m);
            while i < m && j < f {
                if ordre(&a[j], &a[i]) < 0.0 { b.push(a[j].clone()); j += 1; } else { b.push(a[i].clone()); i += 1; }
            }
            b.extend_from_slice(&a[i..m]);
            b.extend_from_slice(&a[j..f]);
        }
        a = b;
        pas *= 2;
    }
    l.clone_from_slice(&a);
}
/// La longueur d'un texte en JavaScript (unités UTF-16).
pub fn longueur(t: &str) -> usize {
    t.encode_utf16().count()
}
/// `t.slice(0, n)`, sans couper un caractère en deux.
pub fn debut(t: &str, n: usize) -> &str {
    let mut u = 0;
    for (i, c) in t.char_indices() {
        u += c.len_utf16();
        if u > n {
            return &t[..i];
        }
    }
    t
}
/// `Math.round(n).toLocaleString('fr-FR' ou 'en-GB')`, pour un entier.
pub fn milliers(n: f64, fr: bool) -> String {
    let t = format!("{}", arrondi(n).abs());
    let mut s = String::new();
    for (i, c) in t.chars().enumerate() {
        if i > 0 && (t.len() - i) % 3 == 0 {
            s.push(if fr { '\u{202F}' } else { ',' });
        }
        s.push(c);
    }
    if n < 0.0 { format!("-{s}") } else { s }
}

#[cfg(test)]
mod essais {
    use super::*;
    #[test]
    fn arrondis_de_javascript() {
        assert_eq!([2.5, -2.5, 0.49999999999999994, -0.5, 1e20].map(arrondi), [3.0, -2.0, 0.0, -0.0, 1e20]);
        assert_eq!([(1.005, 2), (0.125, 2), (2.5, 0), (-0.125, 2), (-0.0001, 2), (1e21, 2), (8.345, 2)].map(|(x, n)| fixe(x, n)),
            ["1.00", "0.13", "3", "-0.13", "-0.00", "1e+21", "8.35"].map(String::from));
        assert_eq!(fixe(-0.0, 2), "0.00");
    }
    #[test]
    fn nombres_et_textes() {
        assert_eq!([0.1, 100.0, 1e21, 1e-7, 1.5e-6, 123456789.125, -0.0, 5e-324].map(chiffres),
            ["0.1", "100", "1e+21", "1e-7", "0.0000015", "123456789.125", "0", "5e-324"].map(String::from));
        assert_eq!(["", " 12 ", "1e3", ".5", "5.", "0x1F", "-1.5"].map(nombre_texte), [0.0, 12.0, 1000.0, 0.5, 5.0, 31.0, -1.5]);
        assert!(["12px", "inf", "nan", ".", "e5", "1_0"].iter().all(|t| nombre_texte(t).is_nan()));
        assert_eq!([parse_float("12.5px"), parse_float("-.5e1x"), parse_int("ff", 16), parse_int("12px", 10)], [12.5, -5.0, 255.0, 12.0]);
        assert_eq!([milliers(1234567.0, true), milliers(999.0, false), milliers(12000.0, false)], ["1\u{202F}234\u{202F}567", "999", "12,000"]);
    }
    #[test]
    fn tri_stable() {
        let mut l = vec![(3, 'a'), (1, 'b'), (3, 'c'), (2, 'd'), (1, 'e')];
        trier(&mut l, |a, b| f64::from(a.0 - b.0));
        assert_eq!(l, [(1, 'b'), (1, 'e'), (2, 'd'), (3, 'a'), (3, 'c')]);
        trier(&mut l, |_, _| f64::NAN);
    }
}
