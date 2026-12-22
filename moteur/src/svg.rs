//! La lecture d'un dessin SVG (dans StyloGeo pour la page). Un élément est un arbre { n: localName, a: { attributs },
//! c: [enfants], t: textContent d'un <style> } que ui/moteur.js copie du DOM.
use crate::erreur::{Erreur, Res};
use crate::geo::{analyser_d, aplatir, mul, Mat, SousChemin, IDENTITE, POINTS_MAX, TRAITS_MAX};
use crate::js::{self, borner};
use crate::types::Trait;
use crate::valeur::Val;
use crate::{arg, json, objet};
use std::collections::{HashMap, HashSet};
use std::f64::consts::PI;

const ELEMENTS_MAX: usize = 100_000;
const PROFONDEUR_MAX: usize = 64;
/// un pixel CSS en mm
pub const PX: f64 = 25.4 / 96.0;

// les blancs de \s en JavaScript
fn blanc(c: char) -> bool {
    (c.is_whitespace() && c != '\u{85}') || c == '\u{FEFF}'
}
/// Les morceaux entre des suites de séparateurs (String.split(/[…]+/)).
fn decouper(t: &str, sep: impl Fn(char) -> bool) -> Vec<&str> {
    let mut r = Vec::new();
    let (mut debut, mut dans) = (0, false);
    for (i, c) in t.char_indices() {
        if sep(c) {
            if !dans { r.push(&t[debut..i]); dans = true; }
            debut = i + c.len_utf8();
        } else {
            dans = false;
        }
    }
    r.push(&t[debut..]);
    r
}
/// Les nombres écrits dans un texte, dans l'ordre.
fn nombres_de(t: &str) -> Vec<&str> {
    let mut r = Vec::new();
    let mut i = 0;
    while i < t.len() {
        let n = t.get(i..).map_or(0, js::decimal);
        if n > 0 { r.push(&t[i..i + n]); i += n; } else { i += 1; }
    }
    r
}

/// L'attribut transform : matrix, translate, scale, rotate (avec ou sans centre), skewX, skewY, composés de gauche à droite.
pub fn lire_transform(t: &str) -> Mat {
    let mut m = IDENTITE;
    let mut i = 0;
    while i < t.len() {
        let lu = ["matrix", "translate", "scale", "rotate", "skewX", "skewY"].into_iter().find_map(|f| {
            let r = t.get(i..)?.strip_prefix(f)?.trim_start_matches(blanc).strip_prefix('(')?;
            let fin = r.find(')')?;
            Some((f, &r[..fin], t.len() - r.len() + fin + 1))
        });
        let Some((f, args, suite)) = lu else { i += 1; continue };
        i = suite;
        let v: Vec<f64> = nombres_de(args).iter().map(|n| js::nombre_texte(n)).collect();
        let ou0 = |k: usize| v.get(k).copied().filter(|x| *x != 0.0 && !x.is_nan()).unwrap_or(0.0);
        let deg = ou0(0) * PI / 180.0;
        let n = match f {
            "matrix" if v.len() == 6 => [v[0], v[1], v[2], v[3], v[4], v[5]],
            "translate" => [1.0, 0.0, 0.0, 1.0, ou0(0), ou0(1)],
            "scale" => {
                let x = v.first().copied().unwrap_or(1.0);
                [x, 0.0, 0.0, v.get(1).copied().unwrap_or(x), 0.0, 0.0]
            }
            "rotate" => {
                let n = [deg.cos(), deg.sin(), -deg.sin(), deg.cos(), 0.0, 0.0];
                if v.len() >= 3 { mul(&mul(&[1.0, 0.0, 0.0, 1.0, v[1], v[2]], &n), &[1.0, 0.0, 0.0, 1.0, -v[1], -v[2]]) } else { n }
            }
            "skewX" => [1.0, 0.0, deg.tan(), 1.0, 0.0, 0.0],
            "skewY" => [1.0, deg.tan(), 0.0, 1.0, 0.0, 0.0],
            _ => IDENTITE,
        };
        m = mul(&m, &n);
    }
    m
}

/// Une longueur SVG en mm (sans unité : des pixels à 96 par pouce) ; None si absente ou en %.
pub fn en_mm(v: &str) -> Option<f64> {
    let t = v.trim_matches(blanc);
    let n = js::decimal(t);
    if n == 0 { return None; }
    let unite = match t[n..].trim_start_matches(blanc).to_ascii_lowercase().as_str() {
        "mm" => 1.0,
        "cm" => 10.0,
        "in" => 25.4,
        "pt" => 25.4 / 72.0,
        "pc" => 25.4 / 6.0,
        "px" | "" => PX,
        _ => return None,
    };
    Some(t[..n].parse::<f64>().ok()? * unite)
}

/// Du repère du fichier SVG aux mm : viewBox, width et height (preserveAspectRatio par défaut : centré, entier).
pub fn matrice_document(view_box: &str, width: Option<&str>, height: Option<&str>) -> Mat {
    let vb: Vec<f64> = decouper(view_box.trim_matches(blanc), |c| blanc(c) || c == ',').iter().map(|n| js::nombre_texte(n)).collect();
    let [x, y, l, h] = match vb[..] {
        [x, y, l, h] if vb.iter().all(|v| v.is_finite()) && l > 0.0 && h > 0.0 => [x, y, l, h],
        _ => return [PX, 0.0, 0.0, PX, 0.0, 0.0],
    };
    let (w, ht) = match (width.and_then(en_mm), height.and_then(en_mm)) {
        (None, None) => (l * PX, h * PX),
        (None, Some(ht)) => (ht * l / h, ht),
        (Some(w), None) => (w, w * h / l),
        (Some(w), Some(ht)) => (w, ht),
    };
    // shortcut: tout preserveAspectRatio est lu comme celui par défaut ; à faire si un vrai fichier en demande un autre
    let s = js::min(w / l, ht / h);
    [s, 0.0, 0.0, s, (w - l * s) / 2.0 - x * s, (ht - h * s) / 2.0 - y * s]
}

/* ---------- Couleurs ---------- */
thread_local! {
    static NOMS: Val = json::donnees(include_str!("donnees/noms-css.json"));
}
fn octet_hex(x: f64) -> String {
    format!("{:02X}", js::arrondi(borner(if x.is_nan() || x == 0.0 { 0.0 } else { x }, [0.0, 255.0])) as u8)
}
// hsl() et hsla(), comme le navigateur les rend
fn hsl(c: &str) -> Option<String> {
    let r = c.strip_prefix("hsla(").or_else(|| c.strip_prefix("hsl("))?.strip_suffix(')')?;
    let v: Vec<&str> = decouper(r.trim_matches(blanc), |c| blanc(c) || c == ',' || c == '/');
    if !(3..=4).contains(&v.len()) { return None; }
    let (h, unite) = [("deg", 1.0), ("grad", 0.9), ("rad", 180.0 / PI), ("turn", 360.0)]
        .iter()
        .find_map(|(u, k)| v[0].strip_suffix(u).map(|h| (h, *k)))
        .unwrap_or((v[0], 1.0));
    let nb = |t: &str| Some(js::nombre_texte(t)).filter(|x| x.is_finite() && !t.is_empty());
    let pc = |t: &str| Some(borner(nb(t.strip_suffix('%').unwrap_or(t))? / 100.0, [0.0, 1.0]));
    let (h, s, l) = ((nb(h)? * unite).rem_euclid(360.0), pc(v[1])?, pc(v[2])?);
    let a = s * js::min(l, 1.0 - l);
    Some([0.0, 8.0, 4.0].map(|n: f64| {
        let k = (n + h / 30.0) % 12.0;
        octet_hex((l - a * js::max(-1.0, js::min(js::min(k - 3.0, 9.0 - k), 1.0))) * 255.0)
    }).concat())
}

/// Une couleur SVG en RRGGBB ; None pour « none ». noms : les noms de couleurs CSS (« navy ») sont traduits ; sinon, noir.
pub fn hex(couleur: &str, noms: bool) -> Option<String> {
    let c = couleur.trim_matches(blanc).to_lowercase();
    if c.is_empty() || c == "none" || c == "transparent" { return None; }
    if c.starts_with("url(") { return Some("000000".into()); } // dégradé ou motif : tracé en noir
    let chiffres = |t: &str| t.bytes().all(|b| b.is_ascii_hexdigit());
    if let Some(r) = c.strip_prefix('#') {
        if (r.len() == 3 || r.len() == 4) && chiffres(r) {
            return Some(r.chars().take(3).flat_map(|x| [x, x]).collect::<String>().to_uppercase());
        }
    }
    let r = c.strip_prefix('#').unwrap_or(&c); // « # » facultatif : les stylos de la page
    if (r.len() == 6 || r.len() == 8) && chiffres(r) { return Some(r[..6].to_uppercase()); }
    if let Some(args) = c.strip_prefix("rgba(").or_else(|| c.strip_prefix("rgb(")).and_then(|r| r.strip_suffix(')')).filter(|r| !r.contains(')')) {
        return Some(decouper(args.trim_matches(blanc), |c| blanc(c) || c == ',' || c == '/')
            .iter()
            .take(3)
            .map(|x| octet_hex((if x.ends_with('%') { 2.55 } else { 1.0 }) * js::parse_float(x)))
            .collect());
    }
    let nom = noms.then(|| NOMS.with(|n| n.champ(&c).texte().map(str::to_string)).or_else(|| hsl(&c))).flatten();
    Some(nom.unwrap_or_else(|| "000000".into()))
}

/* ---------- Lecture du dessin ---------- */
const FORMES: [&str; 7] = ["path", "rect", "circle", "ellipse", "line", "polyline", "polygon"];
const GROUPES: [&str; 4] = ["svg", "g", "a", "switch"];
const PROPRIETES: [&str; 8] = ["stroke", "fill", "color", "display", "visibility", "opacity", "clip-path", "mask"];
const HERITEES: [usize; 4] = [0, 1, 2, 4];
type Props = [Option<String>; 8];
type Declarations = HashMap<String, String>;

fn nom(e: &Val) -> &str {
    e.champ("n").texte().unwrap_or("")
}
fn attribut<'a>(e: &'a Val, k: &str) -> Option<&'a str> {
    e.champ("a").champ(k).texte()
}
fn enfants(e: &Val) -> &[Val] {
    if let Val::Liste(l) = e.champ("c").nu() { l } else { &[] }
}

fn declarations(t: &str) -> Declarations {
    let mut r = Declarations::new();
    for d in t.split(';') {
        let Some(k) = d.find(':').filter(|k| *k > 0) else { continue };
        let mut v = d[k + 1..].to_string();
        if let Some(i) = v.to_ascii_lowercase().find("!important") { v.replace_range(i..i + 10, ""); }
        r.insert(d[..k].trim_matches(blanc).to_lowercase(), v.trim_matches(blanc).to_string());
    }
    r
}
// shortcut: seules les règles par classe (.a, .b { … }) sont lues ; un sélecteur plus riche est ignoré
fn lire_feuille(t: &str, feuille: &mut HashMap<String, Declarations>) {
    let mut net = String::new();
    let mut reste = t;
    while let Some(i) = reste.find("/*") {
        let Some(f) = reste[i + 2..].find("*/") else { break };
        net.push_str(&reste[..i]);
        reste = &reste[i + f + 4..];
    }
    net.push_str(reste);
    let mut p = 0;
    while let Some(b) = net[p..].find('{').map(|b| p + b) {
        let debut = net[p..b].rfind('}').map_or(p, |i| p + i + 1);
        if debut == b {
            p = b + 1;
            continue;
        }
        let Some(f) = net[b + 1..].find('}').map(|f| b + 1 + f) else { break };
        let d = declarations(&net[b + 1..f]);
        for s in net[debut..b].split(',') {
            let c = s.trim_matches(blanc).strip_prefix('.').filter(|c| !c.is_empty() && c.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-'));
            if let Some(c) = c { feuille.entry(c.to_string()).or_default().extend(d.clone()); }
        }
        p = f + 1;
    }
}
// CSS : attribut de présentation < règle de la feuille < attribut style ; stroke, fill, color, visibility héritent
fn proprietes(e: &Val, feuille: &HashMap<String, Declarations>, parent: &Props) -> Props {
    let mut p = Props::default();
    for k in HERITEES { p[k] = parent[k].clone(); }
    let poser = |p: &mut Props, v: [Option<&str>; 8]| {
        for (i, v) in v.into_iter().enumerate() {
            if let Some(v) = v.filter(|v| *v != "inherit") { p[i] = Some(v.trim_matches(blanc).to_string()); }
        }
    };
    let de = |d: &Declarations, p: &mut Props| poser(p, PROPRIETES.map(|k| d.get(k).map(String::as_str)));
    poser(&mut p, PROPRIETES.map(|k| attribut(e, k)));
    for c in attribut(e, "class").unwrap_or("").split(blanc) {
        if let Some(d) = feuille.get(c) { de(d, &mut p); }
    }
    de(&declarations(attribut(e, "style").unwrap_or("")), &mut p);
    p
}

/// La forme d'un élément en sous-chemins, en unités du SVG (u : un attribut de longueur).
fn forme(e: &Val, u: &dyn Fn(&str) -> f64) -> Vec<SousChemin> {
    let c = js::chiffres;
    let ellipse = |cx: f64, cy: f64, rx: f64, ry: f64| {
        if rx > 0.0 && ry > 0.0 {
            let a = format!("A{} {} 0 1 1", c(rx), c(ry));
            analyser_d(&format!("M{} {}{a} {} {}{a} {} {}Z", c(cx + rx), c(cy), c(cx - rx), c(cy), c(cx + rx), c(cy)))
        } else {
            Vec::new()
        }
    };
    match nom(e) {
        "path" => analyser_d(attribut(e, "d").unwrap_or("")),
        "circle" => ellipse(u("cx"), u("cy"), u("r"), u("r")),
        "ellipse" => ellipse(u("cx"), u("cy"), u("rx"), u("ry")),
        "line" => analyser_d(&format!("M{} {}L{} {}", c(u("x1")), c(u("y1")), c(u("x2")), c(u("y2")))),
        n @ ("polyline" | "polygon") => {
            let v = nombres_de(attribut(e, "points").unwrap_or(""));
            if v.len() < 4 { return Vec::new(); }
            analyser_d(&format!("M{}{}", v[..v.len() - v.len() % 2].join(" "), if n == "polygon" { "Z" } else { "" }))
        }
        "rect" => {
            let (x, y, w, h) = (u("x"), u("y"), u("width"), u("height"));
            if !(w > 0.0 && h > 0.0) { return Vec::new(); }
            let (rx, ry) = (attribut(e, "rx").map(|_| u("rx")), attribut(e, "ry").map(|_| u("ry")));
            let rx = borner(rx.or(ry).unwrap_or(0.0), [0.0, w / 2.0]);
            let ry = borner(ry.unwrap_or(rx), [0.0, h / 2.0]);
            if rx == 0.0 || rx.is_nan() || ry == 0.0 || ry.is_nan() {
                return analyser_d(&format!("M{} {}H{}V{}H{}Z", c(x), c(y), c(x + w), c(y + h), c(x)));
            }
            let a = format!("A{} {} 0 0 1", c(rx), c(ry));
            analyser_d(&format!("M{} {}H{}{a} {} {}V{}{a} {} {}H{}{a} {} {}V{}{a} {} {}Z",
                c(x + rx), c(y), c(x + w - rx), c(x + w), c(y + ry), c(y + h - ry), c(x + w - rx), c(y + h), c(x + rx), c(x), c(y + h - ry), c(y + ry), c(x + rx), c(y)))
        }
        _ => Vec::new(),
    }
}

struct Lecture<'a> {
    ids: HashMap<&'a str, &'a Val>,
    feuille: HashMap<String, Declarations>,
    messages: Vec<&'static str>,
    traits: Vec<Trait>,
    en_cours: HashSet<*const Val>,
    tol: f64,
    noms: bool,
    elements: usize,
    points: usize,
}
impl<'a> Lecture<'a> {
    fn compter(&mut self, prof: usize) -> Res<()> {
        self.elements += 1;
        if self.elements > ELEMENTS_MAX { return Err(Erreur::Limite("elements")); }
        if prof > PROFONDEUR_MAX { return Err(Erreur::Limite("profondeur")); }
        Ok(())
    }
    fn message(&mut self, m: &'static str) {
        if !self.messages.contains(&m) { self.messages.push(m); }
    }
    fn inventaire(&mut self, e: &'a Val, prof: usize) -> Res<()> {
        self.compter(prof)?;
        if let Some(id) = attribut(e, "id").filter(|i| !i.is_empty()) { self.ids.insert(id, e); }
        if nom(e) == "style" { lire_feuille(e.champ("t").texte().unwrap_or(""), &mut self.feuille); }
        enfants(e).iter().try_for_each(|c| self.inventaire(c, prof + 1))
    }
    fn visiter(&mut self, e: &'a Val, mut m: Mat, parent: &Props, racine: bool, prof: usize) -> Res<()> {
        let n = nom(e);
        self.compter(prof)?;
        if n == "defs" {
            if enfants(e).iter().any(|c| FORMES.contains(&nom(c)) || nom(c) == "g") { self.message("defs"); }
            return Ok(());
        }
        if !FORMES.contains(&n) && !GROUPES.contains(&n) && !["use", "text", "image"].contains(&n) { return Ok(()); } // style, symbol, dégradés…
        let p = proprietes(e, &self.feuille, parent);
        let vaut = |i: usize, v: &str| p[i].as_deref() == Some(v);
        if vaut(3, "none") || vaut(4, "hidden") || vaut(4, "collapse") || p[5].as_deref().is_some_and(|o| js::nombre_texte(o) == 0.0) {
            self.message("cache");
            return Ok(());
        }
        if n == "text" { self.message("texte"); return Ok(()); }
        if n == "image" { self.message("image"); return Ok(()); }
        if [6, 7].iter().any(|&i| p[i].as_deref().is_some_and(|v| !v.is_empty() && v != "none")) { self.message("decoupe"); }
        if let Some(t) = attribut(e, "transform").filter(|t| !t.is_empty()) { m = mul(&m, &lire_transform(t)); }
        let u = |k: &str| attribut(e, k).and_then(en_mm).unwrap_or(0.0) / PX;
        if GROUPES.contains(&n) {
            // shortcut: le viewBox d'un svg imbriqué est ignoré, seul son décalage x, y compte
            if n == "svg" && !racine { m = mul(&m, &[1.0, 0.0, 0.0, 1.0, u("x"), u("y")]); }
            return enfants(e).iter().try_for_each(|c| self.visiter(c, m, &p, false, prof + 1));
        }
        if n == "use" {
            let href = attribut(e, "href").or_else(|| attribut(e, "xlink:href")).unwrap_or("");
            let Some(&cible) = self.ids.get(href.strip_prefix('#').unwrap_or(href)) else { return Ok(()) };
            if !self.en_cours.insert(cible) { return Ok(()); }
            let mu = mul(&m, &[1.0, 0.0, 0.0, 1.0, u("x"), u("y")]);
            if nom(cible) == "symbol" {
                enfants(cible).iter().try_for_each(|c| self.visiter(c, mu, &p, false, prof + 1))?;
            } else {
                self.visiter(cible, mu, &p, false, prof + 1)?;
            }
            self.en_cours.remove(&(cible as *const Val));
            return Ok(());
        }
        let actuelle = |i: usize| {
            let v = p[i].as_deref().unwrap_or("undefined");
            if v.to_lowercase() == "currentcolor" { p[2].as_deref() } else { p[i].as_deref() }
        };
        let trait_ = actuelle(0).and_then(|v| hex(v, self.noms));
        let plein = trait_.is_none();
        let Some(couleur) = trait_.or_else(|| actuelle(1).and_then(|v| hex(v, self.noms))) else { return Ok(()) };
        for mut t in aplatir(&forme(e, &u), &m, self.tol, POINTS_MAX as f64 - self.points as f64)? {
            t.couleur = Some(couleur.clone());
            t.plein = plein.then_some(true); // plein : le tour d'une forme remplie
            self.points += t.points.len();
            self.traits.push(t);
            if self.traits.len() > TRAITS_MAX { return Err(Erreur::Limite("traits")); }
        }
        Ok(())
    }
}

/// Les traits d'un SVG, en mm, y vers le bas, les couleurs dans l'ordre d'apparition, et ce qui est ignoré. La couleur est
/// celle du trait, sinon celle du remplissage (le contour est tracé).
pub fn lire_svg(racine: &Val, tolerance: f64, noms: bool) -> Res<(Vec<Trait>, Vec<String>, Vec<&'static str>)> {
    let tol = borner(if tolerance.is_nan() || tolerance == 0.0 { 0.05 } else { tolerance }, [0.02, 0.2]);
    let mut l = Lecture { ids: HashMap::new(), feuille: HashMap::new(), messages: Vec::new(), traits: Vec::new(), en_cours: HashSet::new(), tol, noms, elements: 0, points: 0 };
    l.inventaire(racine, 0)?;
    l.elements = 0; // le parcours ci-dessous recompte, copies comprises
    let parent: Props = [Some("none".into()), Some("black".into()), Some("black".into()), None, None, None, None, None];
    let m = matrice_document(attribut(racine, "viewBox").unwrap_or(""), attribut(racine, "width"), attribut(racine, "height"));
    l.visiter(racine, m, &parent, true, 0)?;
    let mut couleurs: Vec<String> = Vec::new();
    let mut vues = HashSet::new();
    for c in l.traits.iter().filter_map(|t| t.couleur.as_deref()) {
        if vues.insert(c) { couleurs.push(c.to_string()); }
    }
    Ok((l.traits, couleurs, l.messages))
}

/* ---------- Ce que la page appelle ---------- */
pub const FONCTIONS: &[&str] = &["enMm", "matriceDocument", "lireTransform", "hex", "lireSvg"];
pub fn constantes() -> Val {
    objet! {}
}
pub fn appeler(f: &str, a: &[Val]) -> Res {
    let chaine = |v: &Val| if v.absent() { String::new() } else { js::chaine(v) };
    Ok(match f {
        "enMm" => en_mm(&chaine(arg(a, 0))).into(),
        // ui/moteur.js envoie les attributs viewBox, width et height
        "matriceDocument" => {
            let v = |k| arg(a, 0).champ(k).texte();
            matrice_document(v("viewBox").unwrap_or(""), v("width"), v("height")).into()
        }
        "lireTransform" => lire_transform(&if js::vrai(arg(a, 0)) { js::chaine(arg(a, 0)) } else { String::new() }).into(),
        "hex" => hex(&chaine(arg(a, 0)), js::vrai(arg(a, 1))).into(),
        "lireSvg" => {
            let tolerance = if arg(a, 1).indefini() { 0.05 } else { js::nombre(arg(a, 1)) };
            let (traits, couleurs, messages) = lire_svg(arg(a, 0), tolerance, js::vrai(arg(a, 2)))?;
            objet! {
                "traits" => traits,
                "couleurs" => couleurs.into_iter().map(Val::from).collect::<Vec<_>>(),
                "messages" => messages.into_iter().map(Val::from).collect::<Vec<_>>(),
            }
        }
        _ => unreachable!(),
    })
}
