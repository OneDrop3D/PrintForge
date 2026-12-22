//! Les modèles 3D, STL et 3MF (Stylo3D) : lus, puis changés en image que les modes de tracé changent en traits. Unités : mm
//! partout ; le repère est celui du fichier (Z vers le haut). Un modèle lu reste dans le moteur (`valeur::adopter`) : la page
//! n'en reçoit que son enveloppe, et ses triangles seulement si elle les demande.
// `!(a <= b)` est voulu : avec un NaN, la comparaison de JavaScript est fausse aussi
#![allow(clippy::neg_cmp_op_on_partial_ord)]
use crate::erreur::{Erreur, Res};
use crate::js::{self, hypot_n};
use crate::valeur::{adopter, Val};
use crate::{arg, json, objet};
use std::borrow::Cow;
use std::collections::HashMap;
use std::rc::Rc;

const DONNEES: &str = include_str!("donnees/stylo3d.json"); // LIMITES et REGLAGES
const MARGE: f64 = 2.0; // pixels blancs autour du modèle : les contours se ferment, l'épaisseur des traits se mesure au bord
const TRIANGLES: [&str; 2] = ["triangles", "triangles"];
const HORS: &str = "Offset is outside the bounds of the DataView"; // le message de JavaScript, montré à la personne

/// LIMITES, tel que la page le donne (les essais le changent).
struct Limites { octets: f64, xml: f64, triangles: f64, pieces: f64, pixels: f64, cote: f64, profondeur: f64, couleurs: f64 }
fn limites(v: &Val) -> Limites {
    let table = json::donnees(DONNEES);
    let n = |k: &str| { let c = v.champ(k); js::nombre(if c.indefini() { table.champ("LIMITES").champ(k) } else { c }) };
    Limites { octets: n("octets"), xml: n("xml"), triangles: n("triangles"), pieces: n("pieces"), pixels: n("pixels"), cote: n("cote"), profondeur: n("profondeur"), couleurs: n("couleurs") }
}

/* ---------- Les refus ---------- */
fn raison(fr: String, en: String) -> Erreur {
    Erreur::Raison(fr, en)
}
fn abime(nom: &str, quoi: &str) -> Erreur {
    raison(format!("« {nom} » est abîmé ou illisible ({quoi})."), format!("“{nom}” is damaged or unreadable ({quoi})."))
}
fn trop(quoi: [&str; 2], n: f64, max: f64) -> Erreur {
    raison(format!("Modèle trop gros : {} {}, {} au plus.", js::milliers(n, true), quoi[0], js::milliers(max, true)),
        format!("Model too big: {} {}, {} at most.", js::milliers(n, false), quoi[1], js::milliers(max, false)))
}

/* ---------- Textes, comme JavaScript ---------- */
fn blanc(c: char) -> bool {
    (c.is_whitespace() && c != '\u{85}') || c == '\u{FEFF}'
}
fn fin_de_ligne(c: char) -> bool {
    matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}')
}
/// `new TextDecoder().decode(o)` : les octets invalides remplacés, la marque d'ordre ôtée.
fn texte(o: &[u8]) -> Cow<'_, str> {
    String::from_utf8_lossy(o.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(o))
}
/// Une couleur « #RRGGBB » (ou avec sa transparence) en « RRGGBB ».
fn hexa(c: &str) -> Option<String> {
    let c = c.trim_matches(blanc);
    let c = c.strip_prefix('#').unwrap_or(c);
    ((c.len() == 6 || c.len() == 8) && c.bytes().all(|b| b.is_ascii_hexdigit())).then(|| c[..6].to_ascii_uppercase())
}

/* ---------- STL ---------- */
// Binaire : 80 octets d'en-tête, le nombre de triangles, puis 50 octets par triangle (normale, 3 sommets, 2 octets).
// La taille du fichier décide : bien des binaires commencent par « solid » (comme un STL texte).
fn lire_stl(o: &[u8], nom: &str, lim: &Limites) -> Res<Vec<f32>> {
    let max = if o.len() >= 84 { ((o.len() - 84) / 50) as i64 } else { -1 };
    let annonce = if max >= 0 { i64::from(u32::from_le_bytes([o[80], o[81], o[82], o[83]])) } else { -1 };
    let juste = max >= 0 && o.len() as i64 == 84 + 50 * max;
    if juste && annonce == max {
        return stl_binaire(o, max as usize, lim);
    }
    if est_texte(o) {
        let t = stl_texte(o, lim)?;
        if !t.is_empty() || max <= 0 {
            return Ok(t);
        }
    }
    if annonce > 0 && annonce <= max {
        return stl_binaire(o, annonce as usize, lim); // des octets en trop à la fin
    }
    if max > 0 && juste {
        return stl_binaire(o, max as usize, lim); // le nombre annoncé est faux
    }
    Err(raison(format!("« {nom} » n’est ni un STL ni un 3MF lisible."), format!("“{nom}” is not a readable STL or 3MF file.")))
}
fn stl_binaire(o: &[u8], n: usize, lim: &Limites) -> Res<Vec<f32>> {
    if n as f64 > lim.triangles {
        return Err(trop(TRIANGLES, n as f64, lim.triangles));
    }
    let mut t = Vec::with_capacity(9 * n);
    for tri in o[84..84 + 50 * n].chunks_exact(50) {
        t.extend(tri[12..48].chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])));
    }
    Ok(t)
}
// Un texte : « solid » au début, et pas d'octet de contrôle dans le premier kilo-octet (un binaire en a vite)
fn est_texte(o: &[u8]) -> bool {
    let mut i = if o.starts_with(b"\xEF\xBB\xBF") { 3 } else { 0 };
    while i < o.len() && o[i] <= 32 {
        i += 1;
    }
    o.get(i..i + 5).is_some_and(|d| d.eq_ignore_ascii_case(b"solid")) && !o.iter().take(1024).any(|&c| c < 9 || (c > 13 && c < 32))
}
// facet normal … outer loop, vertex x y z (3 fois, ou plus : un polygone, coupé en éventail), endloop, endfacet
fn stl_texte(o: &[u8], lim: &Limites) -> Res<Vec<f32>> {
    let s = texte(o);
    let b = s.as_bytes();
    let mot = |i: usize, m: &[u8]| b.get(i..i + m.len()).is_some_and(|x| x.eq_ignore_ascii_case(m));
    // la fin de la suite de blancs (ou d'autre chose) qui commence en i ; None : il n'y en a pas
    let suite = |i: usize, veut: bool| {
        let n = s[i..].find(|c| blanc(c) != veut).unwrap_or(s.len() - i);
        (n > 0).then_some(i + n)
    };
    let sommet = |mut i: usize| -> Option<([f64; 3], usize)> {
        let mut p = [0.0; 3];
        for x in &mut p {
            let d = suite(i, true)?;
            i = suite(d, false)?;
            *x = js::nombre_texte(&s[d..i]);
        }
        Some((p, i))
    };
    let (mut sortie, mut poly) = (Vec::<f32>::new(), Vec::<f64>::new());
    let fermer = |poly: &mut Vec<f64>, sortie: &mut Vec<f32>| -> Res<()> {
        let mut k = 6;
        while k + 2 < poly.len() {
            sortie.extend(poly[..3].iter().chain(&poly[k - 3..k + 3]).map(|&v| v as f32));
            k += 3;
        }
        poly.clear();
        if sortie.len() as f64 > 9.0 * lim.triangles {
            return Err(trop(TRIANGLES, sortie.len() as f64 / 9.0, lim.triangles));
        }
        Ok(())
    };
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'v' | b'V' if mot(i, b"vertex") => {
                if let Some((p, fin)) = sommet(i + 6) {
                    poly.extend(p);
                    i = fin;
                    continue;
                }
            }
            b'e' | b'E' if mot(i, b"endloop") || mot(i, b"endfacet") => {
                fermer(&mut poly, &mut sortie)?;
                i += if mot(i, b"endloop") { 7 } else { 8 };
                continue;
            }
            _ => {}
        }
        i += 1;
    }
    fermer(&mut poly, &mut sortie)?;
    Ok(sortie)
}

/* ---------- ZIP (le 3MF en est un) ---------- */
struct Entree { chemin: String, drapeaux: u16, methode: u16, crc: u32, comp: f64, taille: f64, local: f64 }
/// Le répertoire central : chemin en minuscules (les noms des parties d'un 3MF ignorent la casse) et entrée, dans l'ordre.
struct Zip { entrees: Vec<(String, Entree)>, rang: HashMap<String, usize> }
impl Zip {
    fn get(&self, k: &str) -> Option<&Entree> {
        self.rang.get(k).map(|&i| &self.entrees[i].1)
    }
}
fn octets_en<const N: usize>(o: &[u8], p: f64) -> Res<[u8; N]> {
    let hors = || Erreur::message(HORS);
    if !(p >= 0.0 && p + N as f64 <= o.len() as f64) {
        return Err(hors());
    }
    o[p as usize..p as usize + N].try_into().map_err(|_| hors())
}
fn u16_en(o: &[u8], p: f64) -> Res<u16> {
    Ok(u16::from_le_bytes(octets_en(o, p)?))
}
fn u32_en(o: &[u8], p: f64) -> Res<u32> {
    Ok(u32::from_le_bytes(octets_en(o, p)?))
}
fn u64_en(o: &[u8], p: f64) -> Res<f64> {
    Ok(f64::from(u32_en(o, p)?) + f64::from(u32_en(o, p + 4.0)?) * 4_294_967_296.0)
}
fn lire_zip(o: &[u8], nom: &str) -> Res<Zip> {
    let len = o.len() as i64;
    let mut e = -1i64;
    let mut i = len - 22;
    while i >= 0.max(len - 22 - 65535) {
        if u32_en(o, i as f64)? == 0x0605_4b50 {
            e = i;
            break;
        }
        i -= 1;
    }
    if e < 0 {
        return Err(abime(nom, "ZIP"));
    }
    let e = e as f64;
    let (mut n, mut p) = (f64::from(u16_en(o, e + 10.0)?), f64::from(u32_en(o, e + 16.0)?));
    if n == 65535.0 || p == 4_294_967_295.0 {
        // ZIP64 : le vrai répertoire est décrit plus haut
        if e < 20.0 || u32_en(o, e - 20.0)? != 0x0706_4b50 {
            return Err(abime(nom, "ZIP64"));
        }
        let r = u64_en(o, e - 12.0)?;
        if u32_en(o, r)? != 0x0606_4b50 {
            return Err(abime(nom, "ZIP64"));
        }
        n = u64_en(o, r + 32.0)?;
        p = u64_en(o, r + 48.0)?;
    }
    let mut zip = Zip { entrees: Vec::new(), rang: HashMap::new() };
    let mut k = 0.0;
    while k < n {
        if u32_en(o, p)? != 0x0201_4b50 {
            return Err(abime(nom, "ZIP"));
        }
        let (ln, lx, lc) = (f64::from(u16_en(o, p + 28.0)?), f64::from(u16_en(o, p + 30.0)?), f64::from(u16_en(o, p + 32.0)?));
        let (mut comp, mut taille, mut local) = (f64::from(u32_en(o, p + 20.0)?), f64::from(u32_en(o, p + 24.0)?), f64::from(u32_en(o, p + 42.0)?));
        // ZIP64 : les valeurs trop grandes sont dans le champ 0x0001, dans cet ordre
        let mut x = p + 46.0 + ln;
        let fin = x + lx;
        while x + 4.0 <= fin {
            if u16_en(o, x)? == 1 {
                let mut y = x + 4.0;
                if taille == 4_294_967_295.0 {
                    taille = u64_en(o, y)?;
                    y += 8.0;
                }
                if comp == 4_294_967_295.0 {
                    comp = u64_en(o, y)?;
                    y += 8.0;
                }
                if local == 4_294_967_295.0 {
                    local = u64_en(o, y)?;
                }
            }
            x += 4.0 + f64::from(u16_en(o, x + 2.0)?);
        }
        let borne = |v: f64| (v as usize).min(o.len());
        let chemin = texte(&o[borne(p + 46.0)..borne(p + 46.0 + ln)]).into_owned();
        let bas = chemin.to_lowercase();
        let entree = Entree { chemin, drapeaux: u16_en(o, p + 8.0)?, methode: u16_en(o, p + 10.0)?, crc: u32_en(o, p + 16.0)?, comp, taille, local };
        match zip.rang.get(&bas) {
            Some(&i) => zip.entrees[i].1 = entree,
            None => {
                zip.rang.insert(bas.clone(), zip.entrees.len());
                zip.entrees.push((bas, entree));
            }
        }
        p += 46.0 + ln + lx + lc;
        k += 1.0;
    }
    Ok(zip)
}
// Le contenu d'une entrée, décompressé et vérifié (taille et CRC)
fn extraire<'a>(o: &'a [u8], en: &Entree, nom: &str, lim: &Limites) -> Res<Cow<'a, [u8]>> {
    let p = en.local;
    if u32_en(o, p)? != 0x0403_4b50 {
        return Err(abime(nom, "ZIP"));
    }
    if en.drapeaux & 1 != 0 {
        return Err(raison(format!("« {nom} » est chiffré : il ne peut pas être lu."), format!("“{nom}” is encrypted: it cannot be read.")));
    }
    if en.taille > lim.xml {
        let (fr, an) = (format!("octets dans « {} »", en.chemin), format!("bytes in “{}”", en.chemin));
        return Err(trop([&fr, &an], en.taille, lim.xml));
    }
    let d = p + 30.0 + f64::from(u16_en(o, p + 26.0)?) + f64::from(u16_en(o, p + 28.0)?);
    if d + en.comp > o.len() as f64 {
        return Err(abime(nom, "ZIP"));
    }
    let brut = &o[d as usize..(d + en.comp) as usize];
    let s = match en.methode {
        0 => Cow::Borrowed(brut),
        8 => Cow::Owned(inflate(brut, en.taille)?),
        m => return Err(raison(format!("« {nom} » est compressé d’une façon non prise en charge (méthode {m})."), format!("“{nom}” uses an unsupported compression (method {m})."))),
    };
    if s.len() as f64 != en.taille || crc32(&s) != en.crc {
        return Err(abime(nom, "CRC"));
    }
    Ok(s)
}

/* Inflate (RFC 1951) : blocs stockés, Huffman fixe et dynamique. taille : celle annoncée par le ZIP, jamais dépassée
   (une « bombe » s'arrête là). Une table par code : pour chaque mot de max bits lus à l'envers, (symbole << 4) | longueur. */
const LBASE: [usize; 29] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEXT: [u32; 29] = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DBASE: [usize; 30] = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DEXT: [u32; 30] = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const ORDRE: [usize; 19] = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
fn mauvais() -> Erreur {
    Erreur::message("deflate")
}
struct Huffman { t: Vec<u16>, max: u32 }
fn huffman(longueurs: &[u8]) -> Res<Huffman> {
    let mut compte = [0i32; 16];
    let mut max = 0;
    for &l in longueurs {
        compte[usize::from(l)] += 1;
        max = max.max(u32::from(l));
    }
    compte[0] = 0;
    let mut reste = 1;
    for &c in &compte[1..] {
        reste = 2 * reste - c;
        if reste < 0 {
            return Err(mauvais()); // trop de codes
        }
    }
    let (mut prochain, mut code) = ([0u32; 16], 0);
    for l in 1..16 {
        code = (code + compte[l - 1] as u32) << 1;
        prochain[l] = code;
    }
    let mut t = vec![0u16; 1 << max];
    for (s, &l) in longueurs.iter().enumerate() {
        if l == 0 {
            continue;
        }
        let c = prochain[usize::from(l)];
        prochain[usize::from(l)] += 1;
        let mut x = (c.reverse_bits() >> (32 - u32::from(l))) as usize;
        while x < t.len() {
            t[x] = ((s as u16) << 4) | u16::from(l);
            x += 1 << l;
        }
    }
    Ok(Huffman { t, max })
}
struct Bits<'a> { src: &'a [u8], p: usize, b: u32, nb: u32 }
impl Bits<'_> {
    // au-delà de la fin : des zéros
    fn remplir(&mut self, k: u32) {
        while self.nb < k {
            self.b |= u32::from(self.src.get(self.p).copied().unwrap_or(0)) << self.nb;
            self.p += 1;
            self.nb += 8;
        }
    }
    fn bits(&mut self, k: u32) -> u32 {
        self.remplir(k);
        let v = self.b & ((1 << k) - 1);
        self.b >>= k;
        self.nb -= k;
        v
    }
    fn symbole(&mut self, h: &Huffman) -> Res<usize> {
        self.remplir(h.max);
        let e = h.t[self.b as usize & (h.t.len() - 1)];
        let l = u32::from(e & 15);
        if l == 0 {
            return Err(mauvais());
        }
        self.b >>= l;
        self.nb -= l;
        Ok(usize::from(e >> 4))
    }
}
fn inflate(src: &[u8], taille: f64) -> Res<Vec<u8>> {
    let mut out: Vec<u8> = Vec::new();
    if !(0.0..4e9).contains(&taille) {
        return Err(Erreur::message(format!("Invalid typed array length: {}", js::chiffres(taille))));
    }
    let taille = taille as usize;
    out.try_reserve_exact(taille).map_err(|_| Erreur::message("Array buffer allocation failed"))?;
    let n = src.len();
    let mut e = Bits { src, p: 0, b: 0, nb: 0 };
    let mut fixes: Option<(Huffman, Huffman)> = None;
    loop {
        if e.p > n + 4 {
            return Err(mauvais()); // au-delà de la fin : données tronquées
        }
        let dernier = e.bits(1) != 0;
        let genre = e.bits(2);
        if genre == 0 {
            // bloc stocké : aligné sur l'octet ; les octets entiers du tampon sont rendus
            e.nb -= e.nb & 7;
            e.p -= (e.nb >> 3) as usize;
            e.b = 0;
            e.nb = 0;
            let p = e.p;
            if p + 4 > n {
                return Err(mauvais());
            }
            let len = usize::from(src[p]) | (usize::from(src[p + 1]) << 8);
            if (len ^ 0xFFFF) != (usize::from(src[p + 2]) | (usize::from(src[p + 3]) << 8)) || p + 4 + len > n || out.len() + len > taille {
                return Err(mauvais());
            }
            out.extend_from_slice(&src[p + 4..p + 4 + len]);
            e.p += 4 + len;
        } else {
            let dynamique;
            let (lit, dist) = if genre == 1 {
                if fixes.is_none() {
                    let l: Vec<u8> = (0..288).map(|i| if i < 144 { 8 } else if i < 256 { 9 } else if i < 280 { 7 } else { 8 }).collect();
                    fixes = Some((huffman(&l)?, huffman(&[5; 30])?));
                }
                let f = fixes.as_ref().ok_or_else(mauvais)?;
                (&f.0, &f.1)
            } else if genre == 2 {
                let (hlit, hdist, hclen) = (e.bits(5) as usize + 257, e.bits(5) as usize + 1, e.bits(4) as usize + 4);
                if hlit > 286 || hdist > 30 {
                    return Err(mauvais());
                }
                let mut ll = [0u8; 19];
                for &o in &ORDRE[..hclen] {
                    ll[o] = e.bits(3) as u8;
                }
                let tc = huffman(&ll)?;
                let mut l = vec![0u8; hlit + hdist];
                let mut i = 0;
                while i < l.len() {
                    let s = e.symbole(&tc)?;
                    if s < 16 {
                        l[i] = s as u8;
                        i += 1;
                        continue;
                    }
                    let (v, r) = if s == 16 {
                        if i == 0 {
                            return Err(mauvais());
                        }
                        (l[i - 1], 3 + e.bits(2) as usize)
                    } else {
                        (0, if s == 17 { 3 + e.bits(3) as usize } else { 11 + e.bits(7) as usize })
                    };
                    if i + r > l.len() {
                        return Err(mauvais());
                    }
                    l[i..i + r].fill(v);
                    i += r;
                }
                if l[256] == 0 {
                    return Err(mauvais());
                }
                dynamique = (huffman(&l[..hlit])?, huffman(&l[hlit..])?);
                (&dynamique.0, &dynamique.1)
            } else {
                return Err(mauvais());
            };
            loop {
                let s = e.symbole(lit)?;
                if s < 256 {
                    if out.len() >= taille {
                        return Err(mauvais());
                    }
                    out.push(s as u8);
                    continue;
                }
                if s == 256 {
                    break;
                }
                let s = s - 257;
                if s >= 29 {
                    return Err(mauvais());
                }
                let len = LBASE[s] + e.bits(LEXT[s]) as usize;
                let ds = e.symbole(dist)?;
                if ds >= 30 {
                    return Err(mauvais());
                }
                let d = DBASE[ds] + e.bits(DEXT[ds]) as usize;
                let o = out.len();
                if d > o || o + len > taille {
                    return Err(mauvais());
                }
                if d >= len {
                    out.extend_from_within(o - d..o - d + len);
                } else {
                    for k in o - d..o - d + len {
                        out.push(out[k]); // les copies qui se chevauchent : octet par octet
                    }
                }
            }
        }
        if dernier {
            break;
        }
    }
    if out.len() != taille || e.p - (e.nb >> 3) as usize > n {
        return Err(mauvais());
    }
    Ok(out)
}
fn crc32(d: &[u8]) -> u32 {
    let table: [u32; 256] = std::array::from_fn(|n| (0..8).fold(n as u32, |c, _| if c & 1 != 0 { 0xEDB8_8320 ^ (c >> 1) } else { c >> 1 }));
    !d.iter().fold(!0u32, |c, &x| table[usize::from(c as u8 ^ x)] ^ (c >> 8))
}

/* ---------- XML sans DOM ---------- */
/// Les attributs d'une balise, noms sans préfixe ; un nom répété : le dernier l'emporte.
struct Attributs<'a>(Vec<(&'a str, Cow<'a, str>)>);
impl Attributs<'_> {
    fn get(&self, k: &str) -> Option<&str> {
        self.0.iter().rev().find(|(c, _)| *c == k).map(|(_, v)| v.as_ref())
    }
    fn nombre(&self, k: &str) -> f64 {
        self.get(k).map_or(f64::NAN, js::nombre_texte)
    }
    fn texte(&self, k: &str) -> Option<String> {
        self.get(k).map(str::to_string)
    }
}
enum Balise<'x, 'a> { Ouvre(&'a str, &'x Attributs<'a>), Ferme(&'a str) }

fn entites(v: &str) -> Res<String> {
    let mut sortie = String::with_capacity(v.len());
    let mut reste = v;
    while let Some(a) = reste.find('&') {
        sortie.push_str(&reste[..a]);
        reste = &reste[a..];
        // &(#x[0-9a-f]+|#\d+|\w+); sans tenir à la casse
        let c = &reste.as_bytes()[1..];
        let (debut, permis): (usize, fn(&u8) -> bool) = match c {
            [b'#', b'x' | b'X', ..] => (2, u8::is_ascii_hexdigit),
            [b'#', ..] => (1, u8::is_ascii_digit),
            _ => (0, |b| b.is_ascii_alphanumeric() || *b == b'_'),
        };
        let fin = debut + c.get(debut..).map_or(0, |r| r.iter().take_while(|b| permis(b)).count());
        if fin == debut || c.get(fin) != Some(&b';') {
            sortie.push('&');
            reste = &reste[1..];
            continue;
        }
        let e = &reste[1..1 + fin];
        if debut == 0 {
            match e {
                "lt" => sortie.push('<'),
                "gt" => sortie.push('>'),
                "amp" => sortie.push('&'),
                "quot" => sortie.push('"'),
                "apos" => sortie.push('\''),
                _ => sortie.push_str(&reste[..fin + 2]),
            }
        } else {
            let n = if debut == 2 { js::parse_int(&e[2..], 16) } else { js::nombre_texte(&e[1..]) };
            if n > 1_114_111.0 {
                return Err(Erreur::message(format!("Invalid code point {}", js::chiffres(n))));
            }
            sortie.push(char::from_u32(n as u32).unwrap_or('\u{FFFD}'));
        }
        reste = &reste[fin + 2..];
    }
    sortie.push_str(reste);
    Ok(sortie)
}
/// Parcourt un XML : `Ouvre` à chaque balise ouvrante ou vide, `Ferme` à chaque balise fermante et juste après une balise
/// vide. Noms sans leur préfixe (« m:color » → « color »). Commentaires, CDATA, instructions, DOCTYPE et texte sautés.
/// Refuse un XML coupé.
fn lire_xml<'a>(s: &'a str, mut vu: impl FnMut(Balise<'_, 'a>) -> Res<()>) -> Res<()> {
    let b = s.as_bytes();
    let n = b.len();
    let coupe = || Erreur::message("XML");
    let cherche = |m: &[u8], d: usize| -> Option<usize> {
        let mut i = d;
        loop {
            i += b.get(i..)?.iter().position(|&c| c == m[0])?;
            if b[i..].starts_with(m) {
                return Some(i);
            }
            i += 1;
        }
    };
    let local = |q: &'a str| q.find(':').map_or(q, |i| &q[i + 1..]);
    let mut at = Attributs(Vec::new());
    let mut i = 0;
    loop {
        let Some(a) = cherche(b"<", i) else { return Ok(()) };
        let c = b.get(a + 1).copied();
        if c == Some(b'/') {
            let f = cherche(b">", a).ok_or_else(coupe)?;
            vu(Balise::Ferme(local(s[a + 2..f].trim_matches(blanc))))?;
            i = f + 1;
            continue;
        }
        if matches!(c, Some(b'!' | b'?')) {
            let fin: &[u8] = if b[a..].starts_with(b"<!--") { b"-->" } else if b[a..].starts_with(b"<![CDATA[") { b"]]>" } else if c == Some(b'?') { b"?>" } else { b">" };
            i = cherche(fin, a + 2).ok_or_else(coupe)? + fin.len();
            continue;
        }
        let mut j = a + 1;
        while j < n && !(b[j] == b'>' || b[j] == b'/' || b[j] <= 32) {
            j += 1;
        }
        let nom = local(&s[a + 1..j]);
        at.0.clear();
        loop {
            while j < n && b[j] <= 32 {
                j += 1;
            }
            if j >= n {
                return Err(coupe());
            }
            if b[j] == b'>' {
                vu(Balise::Ouvre(nom, &at))?;
                i = j + 1;
                break;
            }
            if b[j] == b'/' {
                if b.get(j + 1) != Some(&b'>') {
                    return Err(coupe());
                }
                vu(Balise::Ouvre(nom, &at))?;
                vu(Balise::Ferme(nom))?;
                i = j + 2;
                break;
            }
            let e = cherche(b"=", j).ok_or_else(coupe)?;
            let mut q = e + 1;
            while q < n && b[q] <= 32 {
                q += 1;
            }
            let g = match b.get(q) { Some(&g @ (b'"' | b'\'')) => g, _ => return Err(coupe()) };
            let f = cherche(&[g], q + 1).ok_or_else(coupe)?;
            let v = &s[q + 1..f];
            let v = if v.contains('&') { Cow::Owned(entites(v)?) } else { Cow::Borrowed(v) };
            at.0.push((local(s[j..e].trim_matches(blanc)), v));
            j = f + 1;
        }
    }
}

/* ---------- 3MF ---------- */
type Mat = [f64; 12];
const IDENTITE: Mat = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0];
// une transformation du 3MF : « m00 m01 m02 m10 m11 m12 m20 m21 m22 m30 m31 m32 », un point en ligne : p' = p × M
fn matrice(t: Option<&str>) -> Res<Mat> {
    let t = t.map_or("", |t| t.trim_matches(blanc));
    if t.is_empty() {
        return Ok(IDENTITE);
    }
    let m: Vec<f64> = t.split(blanc).filter(|x| !x.is_empty()).map(js::nombre_texte).collect();
    m.try_into().ok().filter(|m: &Mat| m.iter().all(|v| v.is_finite())).ok_or_else(|| Erreur::message("transform"))
}
// a puis b
fn composer(a: &Mat, b: &Mat) -> Mat {
    std::array::from_fn(|i| {
        let (l, c) = (i / 3 * 3, i % 3);
        let v = a[l] * b[c] + a[l + 1] * b[3 + c] + a[l + 2] * b[6 + c];
        if i < 9 { v } else { v + b[9 + c] }
    })
}

#[derive(Default)]
struct Maillage { sommets: Vec<f64>, tri: Vec<u32>, prop: Vec<u32> }
struct Place { id: Option<String>, chemin: Option<String>, m: Mat }
/// Chaque triangle garde le code de sa propriété (0 : celle de l'objet, pid et pindex) : les couleurs se lisent ensuite.
struct Objet3 { genre: String, nom: String, pid: String, pindex: String, maillage: Option<Maillage>, cles: Vec<String>, rang: HashMap<String, u32>, composants: Vec<Place> }
struct Couleur { hex: Option<String>, nom: String }
/// Un fichier .model : objets (maillage et/ou composants), groupes de couleurs, éléments de <build>, unité.
struct Modele { unite: f64, objets: Vec<Objet3>, ids: HashMap<Option<String>, usize>, items: Vec<Place>, groupes: HashMap<Option<String>, Vec<Couleur>> }

fn indice(v: f64) -> u32 {
    if v >= 0.0 && v.fract() == 0.0 && v < f64::from(u32::MAX) { v as u32 } else { u32::MAX }
}
fn lire_modele(s: &str) -> Res<Modele> {
    let mut m = Modele { unite: 1.0, objets: Vec::new(), ids: HashMap::new(), items: Vec::new(), groupes: HashMap::new() };
    let (mut objet, mut groupe): (Option<usize>, Option<Option<String>>) = (None, None);
    lire_xml(s, |balise| {
        let (n, a) = match balise {
            Balise::Ouvre(n, a) => (n, a),
            Balise::Ferme(n) => {
                if n == "object" {
                    objet = None;
                } else if n == "basematerials" || n == "colorgroup" {
                    groupe = None;
                }
                return Ok(());
            }
        };
        match n {
            "vertex" => {
                if let Some(g) = objet.and_then(|i| m.objets[i].maillage.as_mut()) {
                    g.sommets.extend([a.nombre("x"), a.nombre("y"), a.nombre("z")]);
                }
            }
            "triangle" => {
                let Some(ob) = objet.map(|i| &mut m.objets[i]) else { return Ok(()) };
                let Some(g) = ob.maillage.as_mut() else { return Ok(()) };
                g.tri.extend([indice(a.nombre("v1")), indice(a.nombre("v2")), indice(a.nombre("v3"))]);
                let (pid, p1) = (a.get("pid"), a.get("p1"));
                let mut k = 0;
                if pid.is_some() || p1.is_some() {
                    let cle = format!("{}/{}", pid.unwrap_or(&ob.pid), p1.unwrap_or(&ob.pindex));
                    k = match ob.rang.get(&cle) {
                        Some(&k) => k,
                        None => {
                            let k = ob.cles.len() as u32;
                            ob.rang.insert(cle.clone(), k);
                            ob.cles.push(cle);
                            k
                        }
                    };
                }
                g.prop.push(k);
            }
            "object" => {
                let (pid, pindex) = (a.get("pid").unwrap_or("").to_string(), a.get("pindex").unwrap_or("0").to_string());
                let cle = format!("{pid}/{pindex}");
                objet = Some(m.objets.len());
                m.ids.insert(a.texte("id"), m.objets.len());
                m.objets.push(Objet3 {
                    genre: a.get("type").filter(|t| !t.is_empty()).unwrap_or("model").to_string(), nom: a.get("name").unwrap_or("").to_string(),
                    pid, pindex, maillage: None, rang: HashMap::from([(cle.clone(), 0)]), cles: vec![cle], composants: Vec::new(),
                });
            }
            "mesh" => {
                if let Some(i) = objet {
                    m.objets[i].maillage = Some(Maillage::default());
                }
            }
            "component" => {
                if let Some(i) = objet {
                    m.objets[i].composants.push(Place { id: a.texte("objectid"), chemin: a.texte("path"), m: matrice(a.get("transform"))? });
                }
            }
            "item" => m.items.push(Place { id: a.texte("objectid"), chemin: a.texte("path"), m: matrice(a.get("transform"))? }),
            "basematerials" | "colorgroup" => {
                groupe = Some(a.texte("id"));
                m.groupes.insert(a.texte("id"), Vec::new());
            }
            "base" | "color" => {
                if let Some(g) = groupe.as_ref().and_then(|k| m.groupes.get_mut(k)) {
                    g.push(if n == "base" {
                        Couleur { hex: hexa(a.get("displaycolor").unwrap_or("")), nom: a.get("name").unwrap_or("").to_string() }
                    } else {
                        Couleur { hex: hexa(a.get("color").unwrap_or("")), nom: String::new() }
                    });
                }
            }
            "model" => {
                let u = a.get("unit").filter(|u| !u.is_empty()).unwrap_or("millimeter");
                m.unite = match u {
                    "micron" => 0.001, "millimeter" => 1.0, "centimeter" => 10.0, "inch" => 25.4, "foot" => 304.8, "meter" => 1000.0,
                    _ => return Err(Erreur::message(format!("unit {}", a.get("unit").unwrap_or("")))),
                };
            }
            _ => {}
        }
        Ok(())
    })?;
    Ok(m)
}

// PrusaSlicer : les volumes de chaque objet (triangles firstid → lastid de son maillage, extrudeur, sorte), et les
// couleurs des extrudeurs (« ; filament_colour = #FF8000;#DB5182 » ; extruder_colour d'abord, quand elle est remplie)
struct Volume { debut: f64, fin: f64, nom: String, extrudeur: f64, sorte: String }
struct ObjetPrusa { extrudeur: f64, nom: String, volumes: Vec<Volume> }
struct Prusa { objets: HashMap<Option<String>, Rc<ObjetPrusa>>, couleurs: Vec<Option<String>> }

/// La première ligne « ; cle = … » des réglages : ce qui suit le « = », découpé.
fn liste_reglage(reglages: &str, cle: &str) -> Vec<String> {
    let debuts = std::iter::once(0).chain(reglages.char_indices().filter(|c| fin_de_ligne(c.1)).map(|(i, c)| i + c.len_utf8()));
    for d in debuts {
        let suite = reglages[d..].strip_prefix(';').map(|r| r.trim_start_matches(blanc)).and_then(|r| r.strip_prefix(cle));
        if let Some(r) = suite.map(|r| r.trim_start_matches(blanc)).and_then(|r| r.strip_prefix('=')) {
            let r = r.split(fin_de_ligne).next().unwrap_or("");
            return r.split(';').map(|c| {
                let c = c.trim_matches(blanc);
                c.strip_prefix('"').and_then(|x| x.strip_suffix('"')).unwrap_or(c).to_string()
            }).collect();
        }
    }
    Vec::new()
}
fn lire_prusa(config: Option<&str>, reglages: &str) -> Res<Prusa> {
    let mut objets: Vec<(Option<String>, ObjetPrusa)> = Vec::new();
    if let Some(config) = config.filter(|c| !c.is_empty()) {
        let (mut ob, mut vol) = (false, false); // l'objet en cours est le dernier, le volume aussi
        lire_xml(config, |balise| {
            match balise {
                Balise::Ferme(n) => {
                    if n == "volume" {
                        vol = false;
                    } else if n == "object" {
                        ob = false;
                        vol = false;
                    }
                }
                Balise::Ouvre(n, a) => {
                    if n == "object" {
                        objets.push((a.texte("id"), ObjetPrusa { extrudeur: 0.0, nom: String::new(), volumes: Vec::new() }));
                        ob = true;
                    } else if let Some(o) = objets.last_mut().filter(|_| ob).map(|o| &mut o.1) {
                        if n == "volume" {
                            o.volumes.push(Volume { debut: a.nombre("firstid"), fin: a.nombre("lastid"), nom: String::new(), extrudeur: 0.0, sorte: "ModelPart".into() });
                            vol = true;
                        } else if n == "metadata" {
                            let (k, v) = (a.get("key"), a.get("value").unwrap_or(""));
                            let extrudeur = || { let x = js::nombre_texte(v).floor(); js::max(0.0, if x.is_nan() { 0.0 } else { x }) };
                            match o.volumes.last_mut().filter(|_| vol) {
                                Some(c) => match k {
                                    Some("name") => c.nom = v.into(),
                                    Some("extruder") => c.extrudeur = extrudeur(),
                                    Some("modifier") if v == "1" => c.sorte = "ParameterModifier".into(), // ancien PrusaSlicer
                                    Some("volume_type") => c.sorte = v.into(),
                                    _ => {}
                                },
                                None => match k {
                                    Some("name") => o.nom = v.into(),
                                    Some("extruder") => o.extrudeur = extrudeur(),
                                    _ => {}
                                },
                            }
                        }
                    }
                }
            }
            Ok(())
        })?;
    }
    let (fil, ext) = (liste_reglage(reglages, "filament_colour"), liste_reglage(reglages, "extruder_colour"));
    let couleurs = (0..fil.len().max(ext.len())).map(|i| ext.get(i).and_then(|c| hexa(c)).or_else(|| fil.get(i).and_then(|c| hexa(c)))).collect();
    Ok(Prusa { objets: objets.into_iter().map(|(k, o)| (k, Rc::new(o))).collect(), couleurs })
}

/// `decodeURIComponent` ; None s'il est mal formé.
fn decoder(c: &str) -> Option<String> {
    let mut o = Vec::with_capacity(c.len());
    let mut i = c.bytes();
    while let Some(b) = i.next() {
        if b == b'%' {
            let mut chiffre = || char::from(i.next()?).to_digit(16);
            o.push((chiffre()? * 16 + chiffre()?) as u8);
        } else {
            o.push(b);
        }
    }
    String::from_utf8(o).ok()
}
fn norme(c: &str) -> String {
    c.strip_prefix('/').unwrap_or(c).to_lowercase()
}

struct Feuille { f: Rc<Modele>, ob: usize, m: Mat, nom: String, prusa: Option<Rc<ObjetPrusa>> }
struct Lecture3mf<'a> { o: &'a [u8], nom: &'a str, lim: &'a Limites, zip: Zip, fichiers: HashMap<String, Rc<Modele>>, racine: String, prusa: Prusa, feuilles: Vec<Feuille>, visites: f64, total: f64 }
fn texte_zip(o: &[u8], zip: &Zip, chemin: &str, nom: &str, lim: &Limites) -> Res<Option<String>> {
    let n = norme(chemin);
    // un nom de partie est écrit encodé (« %20 ») dans le ZIP ; certains logiciels l'y écrivent en clair
    let Some(e) = zip.get(&n).or_else(|| zip.get(decoder(&n).as_deref().unwrap_or(&n))) else { return Ok(None) };
    Ok(Some(match extraire(o, e, nom, lim)? {
        Cow::Owned(mut v) => {
            if v.starts_with(b"\xEF\xBB\xBF") {
                v.drain(..3);
            }
            String::from_utf8(v).unwrap_or_else(|e| String::from_utf8_lossy(e.as_bytes()).into_owned())
        }
        Cow::Borrowed(b) => texte(b).into_owned(),
    }))
}
impl Lecture3mf<'_> {
    fn modele(&mut self, chemin: &str) -> Res<Rc<Modele>> {
        if let Some(m) = self.fichiers.get(chemin) {
            return Ok(m.clone());
        }
        let s = texte_zip(self.o, &self.zip, chemin, self.nom, self.lim)?.ok_or_else(|| abime(self.nom, chemin))?;
        let m = Rc::new(lire_modele(&s)?);
        self.fichiers.insert(chemin.to_string(), m.clone());
        Ok(m)
    }
    // les maillages placés : chaque élément de <build>, en suivant ses composants (un même objet peut servir plusieurs fois)
    fn parcourir(&mut self, chemin: &str, id: &Option<String>, m: Mat, prof: u32, nom_haut: &str) -> Res<()> {
        // 500 : la pile, si la page relevait la limite
        if f64::from(prof) > self.lim.profondeur || prof > 500 {
            return Err(abime(self.nom, "components"));
        }
        self.visites += 1.0;
        if self.visites > 1e5 {
            return Err(trop(["objets placés", "placed objects"], self.visites, 1e5));
        }
        let f = self.modele(chemin)?;
        let Some(&i) = f.ids.get(id) else { return Err(abime(self.nom, &format!("objectid {}", id.as_deref().unwrap_or("undefined")))) };
        let ob = &f.objets[i];
        if ob.genre == "support" || ob.genre == "other" {
            return Ok(());
        }
        let nom = if ob.nom.is_empty() { nom_haut } else { &ob.nom };
        if let Some(g) = ob.maillage.as_ref().filter(|g| !g.tri.is_empty()) {
            let prusa = if chemin == self.racine { self.prusa.objets.get(id).cloned() } else { None };
            self.feuilles.push(Feuille { f: f.clone(), ob: i, m, nom: nom.to_string(), prusa });
            self.total += (g.tri.len() / 3) as f64;
            if self.total > self.lim.triangles {
                return Err(trop(TRIANGLES, self.total, self.lim.triangles));
            }
        }
        for c in &ob.composants {
            let suite = c.chemin.as_deref().filter(|c| !c.is_empty()).map_or_else(|| chemin.to_string(), norme);
            self.parcourir(&suite, &c.id, composer(&c.m, &m), prof + 1, nom)?;
        }
        Ok(())
    }
}

/// Une pièce avant le nettoyage : nom, couleur, triangles.
type Brute = (String, Option<String>, Vec<f32>);
fn lire_3mf(o: &[u8], nom: &str, base: &str, lim: &Limites) -> Res<Vec<Brute>> {
    let zip = lire_zip(o, nom)?;
    let mut racine = String::from("3D/3dmodel.model");
    if let Some(rels) = texte_zip(o, &zip, "_rels/.rels", nom, lim)? {
        lire_xml(&rels, |balise| {
            if let Balise::Ouvre("Relationship", a) = balise {
                let t = a.get("Type").unwrap_or("").as_bytes();
                if t.len() >= 8 && t[t.len() - 8..].eq_ignore_ascii_case(b"/3dmodel") {
                    if let Some(c) = a.get("Target").filter(|c| !c.is_empty()) {
                        racine = c.to_string();
                    }
                }
            }
            Ok(())
        })?;
    }
    let mut racine = norme(&racine);
    if zip.get(&racine).is_none() {
        racine = zip.entrees.iter().map(|e| &e.0).find(|k| k.ends_with(".model")).cloned().unwrap_or_default();
    }
    if racine.is_empty() {
        return Err(raison(format!("« {nom} » n’a pas de modèle 3D : ce n’est pas un 3MF."), format!("“{nom}” has no 3D model: it is not a 3MF file.")));
    }
    let prusa = Prusa { objets: HashMap::new(), couleurs: Vec::new() };
    let mut l = Lecture3mf { o, nom, lim, zip, fichiers: HashMap::new(), racine: racine.clone(), prusa, feuilles: Vec::new(), visites: 0.0, total: 0.0 };
    let principal = l.modele(&racine)?;
    let config = texte_zip(o, &l.zip, "Metadata/Slic3r_PE_model.config", nom, lim)?;
    let reglages = texte_zip(o, &l.zip, "Metadata/Slic3r_PE.config", nom, lim)?;
    l.prusa = lire_prusa(config.as_deref(), reglages.as_deref().unwrap_or(""))?;
    for (k, it) in principal.items.iter().enumerate() {
        let chemin = it.chemin.as_deref().filter(|c| !c.is_empty()).map_or_else(|| racine.clone(), norme);
        l.parcourir(&chemin, &it.id, it.m, 0, &format!("{base} {}", k + 1))?;
    }
    if principal.items.len() == 1 {
        let seul = format!("{base} 1");
        l.feuilles.iter_mut().filter(|f| f.nom == seul).for_each(|f| f.nom = base.to_string());
    }
    let (u, mut pieces) = (principal.unite, Vec::new());
    for fe in &l.feuilles {
        let ob = &fe.f.objets[fe.ob];
        let Some(g) = &ob.maillage else { continue };
        for (nom, couleur, tris) in groupes(fe, ob, g, &l.prusa.couleurs, lim) {
            pieces.push((nom, couleur, placer(g, &fe.m, u, tris.as_deref())));
        }
    }
    Ok(pieces)
}
/// (nom, couleur, numéros des triangles ; None : tous)
type Groupe = (String, Option<String>, Option<Vec<u32>>);
// Les pièces d'un maillage placé : ses volumes PrusaSlicer, sinon ses couleurs, sinon lui seul.
fn groupes(fe: &Feuille, ob: &Objet3, g: &Maillage, couleurs_prusa: &[Option<String>], lim: &Limites) -> Vec<Groupe> {
    let n = g.tri.len() / 3;
    if let Some(pr) = fe.prusa.as_ref().filter(|p| !p.volumes.is_empty()) {
        let parts: Vec<&Volume> = pr.volumes.iter().filter(|v| v.sorte == "ModelPart").collect();
        let ou = |a: &str, b: &str| if a.is_empty() { b.to_string() } else { a.to_string() };
        return parts.iter().filter_map(|v| {
            let (a, b) = (js::max(0.0, v.debut), js::min(n as f64 - 1.0, v.fin));
            let e = if v.extrudeur != 0.0 { v.extrudeur } else if pr.extrudeur != 0.0 { pr.extrudeur } else { 1.0 };
            if !(b >= a) {
                return None;
            }
            let nom = if parts.len() > 1 && !v.nom.is_empty() { v.nom.clone() } else { ou(&pr.nom, &ou(&fe.nom, &v.nom)) };
            let couleur = couleurs_prusa.get((e - 1.0) as usize).cloned().flatten();
            let tris = (0..(b - a + 1.0) as usize).map(|i| (a + i as f64) as u32).collect();
            Some((nom, couleur, Some(tris)))
        }).collect();
    }
    let cles: Vec<Option<&Couleur>> = ob.cles.iter().map(|cle| {
        let mut p = cle.split('/');
        let (pid, i) = (p.next().unwrap_or(""), p.next().map_or(f64::NAN, js::nombre_texte));
        let g = fe.f.groupes.get(&Some(pid.to_string()))?;
        g.get(indice(i) as usize)
    }).collect();
    // une entrée par couleur, dans l'ordre : (nom, couleur, compte)
    let mut par_hex: Vec<(String, Option<String>, usize)> = Vec::new();
    let mut rang: HashMap<Option<&str>, usize> = HashMap::new();
    let code: Vec<usize> = cles.iter().map(|c| {
        let h = c.and_then(|c| c.hex.as_deref());
        *rang.entry(h).or_insert_with(|| {
            par_hex.push((c.map_or_else(String::new, |c| c.nom.clone()), h.map(str::to_string), 0));
            par_hex.len() - 1
        })
    }).collect();
    for &k in &g.prop {
        par_hex[code[k as usize]].2 += 1;
    }
    let vus: Vec<usize> = (0..par_hex.len()).filter(|&i| par_hex[i].2 != 0).collect();
    // shortcut: au-delà de LIMITES.couleurs dans un maillage (modèle peint ou scanné), une seule pièce à la couleur de l'objet
    if vus.len() == 1 || vus.len() as f64 > lim.couleurs {
        let couleur = par_hex[if vus.len() == 1 { vus[0] } else { code[0] }].1.clone();
        return vec![(fe.nom.clone(), couleur, None)];
    }
    let mut tris: Vec<Vec<u32>> = par_hex.iter().map(|g| Vec::with_capacity(g.2)).collect();
    for (i, &k) in g.prop.iter().enumerate() {
        tris[code[k as usize]].push(i as u32);
    }
    vus.iter().map(|&i| {
        let (nom, couleur, _) = &par_hex[i];
        let nom = match couleur {
            Some(c) => format!("{} — {}", fe.nom, if nom.is_empty() { format!("#{c}") } else { nom.clone() }),
            None => fe.nom.clone(),
        };
        (nom, couleur.clone(), Some(std::mem::take(&mut tris[i])))
    }).collect()
}
// Les triangles d'un maillage, transformés (M, puis l'unité) ; un sommet qui n'existe pas rend son triangle illisible
fn placer(g: &Maillage, m: &Mat, u: f64, tris: Option<&[u32]>) -> Vec<f32> {
    let n = tris.map_or(g.tri.len() / 3, <[u32]>::len);
    let mut t = vec![f32::NAN; 9 * n];
    for (k, sortie) in t.chunks_exact_mut(9).enumerate() {
        let i = tris.map_or(k, |t| t[k] as usize);
        for (c, q) in sortie.chunks_exact_mut(3).enumerate() {
            let v = g.tri.get(3 * i + c).map_or(usize::MAX, |&v| v as usize);
            let Some(&[x, y, z]) = v.checked_mul(3).and_then(|d| g.sommets.get(d..d.checked_add(3)?)) else { continue };
            q[0] = ((x * m[0] + y * m[3] + z * m[6] + m[9]) * u) as f32;
            q[1] = ((x * m[1] + y * m[4] + z * m[7] + m[10]) * u) as f32;
            q[2] = ((x * m[2] + y * m[5] + z * m[8] + m[11]) * u) as f32;
        }
    }
    t
}

/* ---------- Lire ---------- */
/// x0 y0 z0 x1 y1 z1
type Boite3 = [f64; 6];
const VIDE: Boite3 = [f64::INFINITY, f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY];
fn en_val(b: &Boite3) -> Val {
    objet! { "x0" => b[0], "y0" => b[1], "z0" => b[2], "x1" => b[3], "y1" => b[4], "z1" => b[5] }
}
// Les triangles à un nombre illisible (NaN, infini, au-delà d'un km) sont ôtés ; la boîte de ceux qui restent
fn nettoyer(t: &mut Vec<f32>) -> Boite3 {
    let mut b = VIDE;
    let mut n = 0;
    for i in (0..t.len() / 9).map(|k| 9 * k) {
        if !t[i..i + 9].iter().all(|&v| (-1e6..=1e6).contains(&v)) {
            continue;
        }
        if n != i {
            t.copy_within(i..i + 9, n);
        }
        for p in t[n..n + 9].chunks_exact(3) {
            for a in 0..3 {
                let v = f64::from(p[a]);
                if v < b[a] { b[a] = v; }
                if v > b[a + 3] { b[a + 3] = v; }
            }
        }
        n += 9;
    }
    if n != t.len() {
        t.truncate(n);
        t.shrink_to_fit();
    }
    b
}

/// Ce que le moteur garde d'un modèle lu.
struct Piece { id: String, couleur: Option<String>, triangles: Rc<Vec<f32>> }
struct Lu { boite: Boite3, pieces: Vec<Piece> }

/// Le modèle d'un fichier (nom : celui du fichier, chemin permis) et l'enveloppe qu'en reçoit la page.
fn lire(o: &[u8], nom: &Val, lim: &Limites) -> Res<(Lu, Val)> {
    let nom = if nom.indefini() { "modele".to_string() } else { js::chaine(nom) };
    let ligne = nom.find(fin_de_ligne).unwrap_or(nom.len());
    let nom = nom[..ligne].rfind(['/', '\\']).map_or(nom.as_str(), |i| &nom[i + 1..]);
    let nom = if nom.is_empty() { "modele" } else { nom };
    let base = match nom.rfind('.') { Some(i) if i > 0 => &nom[..i], _ => nom };
    if o.len() as f64 > lim.octets {
        let (mo, max) = (o.len() as f64 / 1e6, lim.octets / 1e6);
        return Err(raison(format!("« {nom} » est trop gros : {} Mo, {} Mo au plus.", js::milliers(mo, true), js::milliers(max, true)),
            format!("“{nom}” is too big: {} MB, {} MB at most.", js::milliers(mo, false), js::milliers(max, false))));
    }
    let format = if o.starts_with(&[0x50, 0x4b, 3, 4]) { "3mf" } else { "stl" };
    let brutes = if format == "3mf" { lire_3mf(o, nom, base, lim) } else { lire_stl(o, nom, lim).map(|t| vec![(base.to_string(), None, t)]) };
    let brutes = brutes.map_err(|e| match e { Erreur::Message(m) => abime(nom, &m), e => e })?;
    let (mut pieces, mut enveloppes, mut vus, mut b) = (Vec::new(), Vec::new(), HashMap::<String, u32>::new(), VIDE);
    for (nom_piece, couleur, mut triangles) in brutes {
        let boite = nettoyer(&mut triangles);
        if triangles.is_empty() {
            continue;
        }
        let n = vus.entry(nom_piece.clone()).or_insert(0);
        *n += 1;
        let id = format!("p{}", pieces.len() + 1);
        let affiche = if *n > 1 { format!("{nom_piece} ({n})") } else { nom_piece };
        enveloppes.push(objet! { "id" => id.as_str(), "nom" => affiche, "couleur" => couleur.clone(), "boite" => en_val(&boite) });
        for a in 0..3 {
            b[a] = js::min(b[a], boite[a]);
            b[a + 3] = js::max(b[a + 3], boite[a + 3]);
        }
        pieces.push(Piece { id, couleur, triangles: Rc::new(triangles) });
    }
    if pieces.is_empty() {
        return Err(raison(format!("« {nom} » ne contient aucun triangle à dessiner."), format!("“{nom}” has no triangle to draw.")));
    }
    if pieces.len() as f64 > lim.pieces {
        return Err(trop(["pièces", "parts"], pieces.len() as f64, lim.pieces));
    }
    let vue = objet! { "nom" => base, "format" => format, "boite" => en_val(&b), "pieces" => enveloppes };
    Ok((Lu { boite: b, pieces }, vue))
}

/* ---------- Image ---------- */
// Chaque vue : u (vers la droite de l'image) = su × coordonnée iu, v (vers le haut) = sv × iv, d (vers l'œil) = sd × id
fn vue_de(v: &str) -> (usize, f64, usize, f64, usize, f64) {
    match v {
        "dessous" => (0, -1.0, 1, 1.0, 2, -1.0),
        "devant" => (0, 1.0, 2, 1.0, 1, -1.0),
        "derriere" => (0, -1.0, 2, 1.0, 1, 1.0),
        "gauche" => (1, -1.0, 2, 1.0, 0, -1.0),
        "droite" => (1, 1.0, 2, 1.0, 0, 1.0),
        _ => (0, 1.0, 1, 1.0, 2, 1.0),
    }
}
/// pixels : X = u × ax + bx, Y = v × ay + by ; le centre du pixel (i, j) est en (i + ½, j + ½)
struct Cadre { ax: f64, bx: f64, ay: f64, by: f64, iu: usize, iv: usize, id: usize, sd: f64, w: usize, h: usize }

struct Vue { qui: Vec<u8>, prof: Vec<f32>, norm: Vec<i8> }
// Silhouette : chaque triangle projeté couvre les pixels dont le centre est dedans (en y, règle à moitié ouverte :
// y0 ≤ yc < y2, rien de compté deux fois ni oublié entre deux triangles voisins). Avec profondeur : le plus proche de
// l'œil gagne, et la normale de son triangle est gardée (×127). qui : la couche de chaque pixel, 0 : le fond.
fn remplir(pieces: &[&Piece], couche: &[u8], c: &Cadre, profondeur: bool) -> Vue {
    let &Cadre { ax, bx, ay, by, iu, iv, id, sd, w, h } = c;
    let mut qui = vec![0u8; w * h];
    let mut prof = if profondeur { vec![f32::NEG_INFINITY; w * h] } else { Vec::new() };
    let mut norm = if profondeur { vec![0i8; 3 * w * h] } else { Vec::new() };
    for (piece, &l) in pieces.iter().zip(couche) {
        for t in piece.triangles.chunks_exact(9) {
            let v = |i: usize| f64::from(t[i]);
            let (mut nx, mut ny, mut nz) = (0i8, 0i8, 0i8);
            if profondeur {
                let (ax1, ay1, az1, ax2, ay2, az2) = (v(3) - v(0), v(4) - v(1), v(5) - v(2), v(6) - v(0), v(7) - v(1), v(8) - v(2));
                let n = [ay1 * az2 - az1 * ay2, az1 * ax2 - ax1 * az2, ax1 * ay2 - ay1 * ax2];
                let long = hypot_n(&n);
                let f = 127.0 / if long > 0.0 { long } else { 1.0 };
                [nx, ny, nz] = n.map(|x| js::arrondi(x * f) as i8);
            }
            let (mut x0, mut y0, mut d0) = (v(iu) * ax + bx, v(iv) * ay + by, v(id) * sd);
            let (mut x1, mut y1, mut d1) = (v(3 + iu) * ax + bx, v(3 + iv) * ay + by, v(3 + id) * sd);
            let (mut x2, mut y2, mut d2) = (v(6 + iu) * ax + bx, v(6 + iv) * ay + by, v(6 + id) * sd);
            if y1 < y0 { std::mem::swap(&mut x0, &mut x1); std::mem::swap(&mut y0, &mut y1); std::mem::swap(&mut d0, &mut d1); }
            if y2 < y0 { std::mem::swap(&mut x0, &mut x2); std::mem::swap(&mut y0, &mut y2); std::mem::swap(&mut d0, &mut d2); }
            if y2 < y1 { std::mem::swap(&mut x1, &mut x2); std::mem::swap(&mut y1, &mut y2); std::mem::swap(&mut d1, &mut d2); }
            let r0 = js::max(0.0, (y0 - 0.5).ceil());
            let r1 = js::min(h as f64 - 1.0, (y2 - 0.5).ceil() - 1.0);
            let aire = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
            if !(r0 <= r1) || aire == 0.0 || aire.is_nan() {
                continue; // hors de l'image, ou vu par la tranche
            }
            let (pa, pb) = if profondeur { (((d1 - d0) * (y2 - y0) - (d2 - d0) * (y1 - y0)) / aire, ((x1 - x0) * (d2 - d0) - (x2 - x0) * (d1 - d0)) / aire) } else { (0.0, 0.0) };
            let long = (x2 - x0) / (y2 - y0);
            for j in r0 as usize..=r1 as usize {
                let yc = j as f64 + 0.5;
                let xl = x0 + (yc - y0) * long;
                let xc = if yc < y1 { x0 + (yc - y0) * (x1 - x0) / (y1 - y0) } else { x1 + (yc - y1) * (x2 - x1) / (y2 - y1) };
                let i0 = js::max(0.0, (js::min(xl, xc) - 0.5).ceil());
                let i1 = js::min(w as f64 - 1.0, (js::max(xl, xc) - 0.5).floor());
                if !(i0 <= i1) {
                    continue;
                }
                let (q, fin) = (j * w + i0 as usize, j * w + i1 as usize);
                if !profondeur {
                    qui[q..=fin].fill(l);
                    continue;
                }
                let mut d = d0 + pa * (i0 + 0.5 - x0) + pb * (yc - y0);
                for q in q..=fin {
                    if !(d <= f64::from(prof[q])) {
                        prof[q] = d as f32;
                        qui[q] = l;
                        norm[3 * q] = nx;
                        norm[3 * q + 1] = ny;
                        norm[3 * q + 2] = nz;
                    }
                    d += pa;
                }
            }
        }
    }
    Vue { qui, prof, norm }
}
fn separer(qui: &[u8], nc: usize) -> Vec<Vec<u8>> {
    (0..nc).map(|l| qui.iter().map(|&x| u8::from(usize::from(x) == l + 1)).collect()).collect()
}
// Arêtes vues : un pixel du modèle est sur une arête s'il touche le fond, s'il domine son voisin d'une marche (plus de
// 0,2 mm ou 3 pixels : une pente plus raide que 72° compte comme une marche), ou si la face voisine, à la même hauteur,
// tourne de plus de 35° (arête vive ; le sens des triangles n'y fait rien). Un seul côté est marqué : le plus haut.
// Les traits ont ensuite 0,4 mm de large environ (le mode Trait en suit le milieu). Un masque par couleur.
fn aretes(Vue { qui, prof, norm }: Vue, w: usize, h: usize, k: f64, nc: usize) -> Vec<Vec<u8>> {
    let marche = js::max(0.2, 3.0 / k);
    let vive = (35.0 * std::f64::consts::PI / 180.0).cos() * 127.0 * 127.0;
    let arete = |p: usize, q: usize| {
        if qui[q] == 0 {
            return true;
        }
        let e = f64::from(prof[p]) - f64::from(prof[q]);
        if e > marche {
            return true;
        }
        if e < 0.0 || (e == 0.0 && p > q) || -e > marche {
            return false;
        }
        let produit: i32 = (0..3).map(|a| i32::from(norm[3 * p + a]) * i32::from(norm[3 * q + a])).sum();
        f64::from(produit.abs()) < vive
    };
    let mut bord = vec![0u8; w * h];
    for j in 0..h {
        for i in 0..w {
            let p = j * w + i;
            if qui[p] != 0 && (i == 0 || i == w - 1 || j == 0 || j == h - 1 || arete(p, p - 1) || arete(p, p + 1) || arete(p, p - w) || arete(p, p + w)) {
                bord[p] = qui[p];
            }
        }
    }
    drop((prof, norm));
    // élargies d'un carré de r pixels de rayon (en lignes puis en colonnes), la couleur suit
    let r = js::min(6.0, js::max(1.0, js::arrondi(0.2 * k))) as usize;
    let (mut large, mut tmp) = (vec![0u8; w * h], vec![0u8; w * h]);
    for (p, &b) in bord.iter().enumerate() {
        if b != 0 {
            let (i, j) = (p % w, p / w);
            for x in &mut tmp[j * w + i.saturating_sub(r)..=j * w + (i + r).min(w - 1)] {
                if *x == 0 { *x = b; }
            }
        }
    }
    for (p, &b) in tmp.iter().enumerate() {
        if b != 0 {
            let (i, j) = (p % w, p / w);
            for y in j.saturating_sub(r)..=(j + r).min(h - 1) {
                if large[y * w + i] == 0 { large[y * w + i] = b; }
            }
        }
    }
    separer(&large, nc)
}
// Coupe : chaque triangle qui traverse le plan d = plan y laisse un segment, orienté par le sens de ses sommets (sa
// normale vraie, pas celle écrite dans le fichier) ; chaque ligne de pixels est remplie là où le nombre d'enroulement
// n'est pas nul (des coques qui se chevauchent restent pleines, une coque retournée aussi). Un masque par couleur.
fn trancher(pieces: &[&Piece], couche: &[u8], nc: usize, c: &Cadre, plan: f64) -> Vec<Vec<u8>> {
    let &Cadre { ax, bx, ay, by, iu, iv, id, sd, w, h } = c;
    let mut masques = vec![vec![0u8; w * h]; nc];
    for (nl, m) in masques.iter_mut().enumerate() {
        let mut lignes: Vec<Vec<(f64, i32)>> = vec![Vec::new(); h];
        let mut segment = |[xa, ya, xb, yb]: [f64; 4]| {
            let s = if yb > ya { 1 } else { -1 };
            let (y0, y1, pente) = (js::min(ya, yb), js::max(ya, yb), (xb - xa) / (yb - ya));
            let j = js::max(0.0, (y0 - 0.5).ceil());
            let fin = js::min(h as f64 - 1.0, (y1 - 0.5).ceil() - 1.0);
            if j <= fin {
                for (j, ligne) in lignes.iter_mut().enumerate().take(fin as usize + 1).skip(j as usize) {
                    ligne.push((xa + (j as f64 + 0.5 - ya) * pente, s));
                }
            }
        };
        for (piece, &l) in pieces.iter().zip(couche) {
            if usize::from(l) != nl + 1 {
                continue;
            }
            for t in piece.triangles.chunks_exact(9) {
                let v = |i: usize| f64::from(t[i]);
                let (d0, d1, d2) = (v(id) * sd, v(3 + id) * sd, v(6 + id) * sd);
                let (a0, a1, a2) = (d0 >= plan, d1 >= plan, d2 >= plan);
                if a0 == a1 && a1 == a2 {
                    continue;
                }
                let (x0, y0, x1, y1, x2, y2) = (v(iu) * ax + bx, v(iv) * ay + by, v(3 + iu) * ax + bx, v(3 + iv) * ay + by, v(6 + iu) * ax + bx, v(6 + iv) * ay + by);
                let (mut pts, mut n) = ([0.0; 4], 0);
                let mut arete = |xa: f64, ya: f64, da: f64, xb: f64, yb: f64, db: f64| {
                    let r = (plan - da) / (db - da);
                    if n < 4 {
                        pts[n] = xa + r * (xb - xa);
                        pts[n + 1] = ya + r * (yb - ya);
                        n += 2;
                    }
                };
                if a0 != a1 { arete(x0, y0, d0, x1, y1, d1); }
                if a1 != a2 { arete(x1, y1, d1, x2, y2, d2); }
                if a2 != a0 { arete(x2, y2, d2, x0, y0, d0); }
                // le segment va dans le sens n × (vers l'œil), n la normale des sommets dans le repère des pixels
                let (nx, ny) = ((y1 - y0) * (d2 - d0) - (d1 - d0) * (y2 - y0), (d1 - d0) * (x2 - x0) - (x1 - x0) * (d2 - d0));
                if nx == 0.0 && ny == 0.0 {
                    continue;
                }
                let [p0, p1, p2, p3] = pts;
                segment(if (p2 - p0) * ny - (p3 - p1) * nx >= 0.0 { [p0, p1, p2, p3] } else { [p2, p3, p0, p1] });
            }
        }
        for (j, r) in lignes.iter_mut().enumerate() {
            js::trier(r, |a, b| a.0 - b.0);
            let (mut s, mut debut) = (0, 0.0);
            for &(x, sens) in r.iter() {
                let avant = s;
                s += sens;
                if avant == 0 && s != 0 {
                    debut = x;
                } else if avant != 0 && s == 0 {
                    let i = js::max(0.0, f64::ceil(debut - 0.5));
                    let fin = js::min(w as f64 - 1.0, (x - 0.5).ceil() - 1.0);
                    if i <= fin {
                        m[j * w + i as usize..=j * w + fin as usize].fill(1);
                    }
                }
            }
        }
    }
    masques
}
// 2 × surface ÷ tour : l'épaisseur d'un trait long ; 1,26 : le tour en escalier, en moyenne sur les directions (pixels)
fn epaisseur_de(m: &[u8], w: usize) -> f64 {
    let (mut encre, mut tour) = (0u64, 0u64);
    for (q, &v) in m.iter().enumerate() {
        if v == 0 {
            continue;
        }
        encre += 1;
        let i = q % w;
        tour += u64::from(i == 0 || m[q - 1] == 0) + u64::from(i == w - 1 || m[q + 1] == 0) + u64::from(q < w || m[q - w] == 0) + u64::from(q >= m.len() - w || m[q + w] == 0);
    }
    if tour > 0 { 2.0 * encre as f64 / tour as f64 * 1.26 } else { 0.0 }
}

/// image(modele, valeurs, { pxParMm = 20, plafond = LIMITES.pixels }) : valeurs { vue, methode, hauteur, cachees } ; une
/// valeur absente, null ou vide : celle du schéma. Le cadre est la boîte du modèle entier dans la vue, plus 2 pixels
/// autour : cacher une pièce, changer la méthode ou la hauteur ne le change pas (l'objet ne bouge pas sur la feuille).
fn image(m: &Lu, valeurs: &Val, options: &Val, lim: &Limites) -> Val {
    let table = json::donnees(DONNEES);
    let reglages = table.champ("REGLAGES").elements();
    let v = |k: &str| -> Val {
        let x = valeurs.champ(k);
        if x.absent() || x.texte() == Some("") {
            return reglages.iter().find(|r| r.champ("id").texte() == Some(k)).map_or(Val::Indefini, |r| r.champ("defaut").clone());
        }
        x.clone()
    };
    let (iu, su, iv, sv, id, sd) = vue_de(&js::chaine(&v("vue")));
    let pct = js::nombre(&v("hauteur"));
    let pct = if pct.is_finite() { js::min(js::max(pct, 0.0), 100.0) } else { 50.0 };
    let cachees = valeurs.champ("cachees").elements();
    let pieces: Vec<&Piece> = m.pieces.iter().filter(|p| !cachees.iter().any(|c| c.texte() == Some(&p.id))).collect();
    let b = &m.boite;
    let etendue = |i: usize, s: f64| if s > 0.0 { [b[i], b[i + 3]] } else { [-b[i + 3], -b[i]] };
    let ([u0, u1], [v0, v1], [d0, d1]) = (etendue(iu, su), etendue(iv, sv), etendue(id, sd));
    // la taille : pxParMm, baissé pour tenir dans le plafond de pixels et la longueur d'un côté
    let px = options.champ("pxParMm");
    let px = if px.indefini() { 20.0 } else { js::nombre(px) };
    let mut k = if px > 0.0 { js::min(px, 1000.0) } else { 20.0 };
    let plafond = options.champ("plafond");
    let plafond = if plafond.indefini() { lim.pixels } else { js::nombre(plafond) };
    let cap = js::max(1e4, if plafond.is_nan() || plafond == 0.0 { lim.pixels } else { plafond });
    let dims = |k: f64| (((u1 - u0) * k).ceil() + 2.0 * MARGE, ((v1 - v0) * k).ceil() + 2.0 * MARGE);
    let (mut w, mut h) = dims(k);
    // shortcut: des LIMITES changées par la page au point de ne tenir aucune image s'arrêtent après 10 000 tours
    for _ in 0..10_000 {
        if !(w * h > cap || js::max(w, h) > lim.cote) {
            break;
        }
        k *= js::min(js::min(0.99, (cap / (w * h)).sqrt()), lim.cote / js::max(w, h));
        (w, h) = dims(k);
    }
    let w = w.min(16_000.0) as usize;
    let h = h.min(16_000.0) as usize;
    let cadre = Cadre { ax: su * k, bx: -(u0 - MARGE / k) * k, ay: -sv * k, by: (v1 + MARGE / k) * k, iu, iv, id, sd, w, h };
    // une couche par couleur ; au-delà de LIMITES.couleurs, une seule (un masque plein par couleur coûterait trop)
    let mut couleurs: Vec<Option<&str>> = Vec::new();
    for p in &pieces {
        if !couleurs.contains(&p.couleur.as_deref()) {
            couleurs.push(p.couleur.as_deref());
        }
    }
    if couleurs.len() as f64 > lim.couleurs {
        couleurs = vec![None];
    }
    let couche: Vec<u8> = pieces.iter().map(|p| (couleurs.iter().position(|&c| c == p.couleur.as_deref()).map_or(0, |i| i + 1)).max(1) as u8).collect();
    let nc = couleurs.len();
    let (plan, eps) = (d0 + pct / 100.0 * (d1 - d0), js::max(1e-4, (d1 - d0) * 1e-4));
    let methode = v("methode");
    let methode = methode.texte().unwrap_or("");
    let masques = match methode {
        "coupe" => trancher(&pieces, &couche, nc, &cadre, js::min(js::max(plan, d0 + eps), d1 - eps)),
        "aretes" => aretes(remplir(&pieces, &couche, &cadre, true), w, h, k, nc),
        _ => separer(&remplir(&pieces, &couche, &cadre, nc > 1).qui, nc),
    };
    let mut gris = vec![255u8; w * h];
    let mut tout = vec![0u8; w * h];
    for m in &masques {
        for (q, &x) in m.iter().enumerate() {
            if x != 0 {
                gris[q] = 0;
                tout[q] = 1;
            }
        }
    }
    let epaisseur = epaisseur_de(&tout, w) / k;
    let mode = if methode == "aretes" || (epaisseur > 0.0 && epaisseur <= 3.0) { "trait" } else { "contours" };
    let mut res = objet! { "w" => w, "h" => h, "gris" => gris, "mmParPx" => 1.0 / k, "hauteur" => plan - d0, "epaisseur" => epaisseur, "mode" => mode };
    if couleurs.len() > 1 {
        let couches: Vec<Val> = couleurs.iter().zip(masques).map(|(&c, m)| {
            objet! { "couleur" => c.map_or(Val::Nul, Val::from), "gris" => m.into_iter().map(|x| if x != 0 { 0u8 } else { 255 }).collect::<Vec<u8>>() }
        }).collect();
        res.poser("couches", couches);
    }
    res
}

/* ---------- Ce que la page appelle ---------- */
pub const FONCTIONS: &[&str] = &["lire", "image", "triangles", "inflate", "crc32", "lireZip", "lireXml"];
pub fn constantes() -> Val {
    let table = json::donnees(DONNEES);
    objet! { "LIMITES" => table.champ("LIMITES").clone(), "REGLAGES" => table.champ("REGLAGES").clone() }
}
/// Le modèle que désigne l'objet de la page.
fn modele(v: &Val) -> Res<Rc<Option<Lu>>> {
    let m = v.garde().map(|g| g.memo("modele3d", || None::<Lu>));
    m.filter(|m| m.is_some()).ok_or_else(|| Erreur::message("moteur : ce modèle n'est plus là, relisez son fichier"))
}
pub fn appeler(f: &str, a: &[Val]) -> Res {
    let v = arg(a, 0);
    let donnees = || v.octets().map_or(&[][..], |o| o.as_slice());
    Ok(match f {
        // (octets, nom, numéro, LIMITES)
        "lire" => {
            let (lu, vue) = lire(donnees(), arg(a, 1), &limites(arg(a, 3)))?;
            adopter(js::u32(js::nombre(arg(a, 2)))).memo("modele3d", || Some(lu));
            vue
        }
        "image" => {
            let m = modele(v)?;
            let Some(m) = m.as_ref() else { unreachable!() };
            image(m, arg(a, 1), arg(a, 2), &limites(arg(a, 3)))
        }
        "triangles" => {
            let m = modele(v)?;
            let k = js::nombre(arg(a, 1)) as usize;
            m.as_ref().as_ref().and_then(|m| m.pieces.get(k)).map_or(Val::Indefini, |p| Val::F32(p.triangles.clone()))
        }
        "inflate" => Val::from(inflate(donnees(), js::nombre(arg(a, 1)))?),
        "crc32" => Val::from(crc32(donnees())),
        "lireZip" => {
            let zip = lire_zip(donnees(), &js::chaine(arg(a, 1)))?;
            Val::Carte(zip.entrees.into_iter().map(|(k, e)| {
                (Val::from(k), objet! { "chemin" => e.chemin, "drapeaux" => u32::from(e.drapeaux), "methode" => u32::from(e.methode), "crc" => e.crc, "comp" => e.comp, "taille" => e.taille, "local" => e.local })
            }).collect())
        }
        // les balises vues, dans l'ordre ([nom, attributs] ou [nom] pour une fermeture), et le refus qui a tout arrêté
        "lireXml" => {
            let mut vues = Vec::new();
            let s = js::chaine(v);
            let fin = lire_xml(&s, |balise| {
                vues.push(match balise {
                    Balise::Ouvre(n, at) => {
                        let mut o = objet! {};
                        at.0.iter().for_each(|(k, v)| o.poser(k.to_string(), v.as_ref()));
                        Val::Liste(vec![n.into(), o])
                    }
                    Balise::Ferme(n) => Val::Liste(vec![n.into()]),
                });
                Ok(())
            });
            let erreur = match fin { Err(Erreur::Message(m)) => Val::from(m), _ => Val::Nul };
            objet! { "vues" => vues, "erreur" => erreur }
        }
        _ => unreachable!(),
    })
}
