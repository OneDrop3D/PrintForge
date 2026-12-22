//! Les polices au trait et la mise en page du texte (dans StyloGeo pour la page). La police d'origine est Hershey « Roman
//! Simplex » ; les autres sont des chemins SVG, décodés à la demande.
use crate::erreur::Res;
use crate::geo::{analyser_d, aplatir, centrer, verifier_limites, SousChemin, Seg, IDENTITE, ZONE};
use crate::js::{self, max, min};
use crate::types::{Boite, Forme, Trait};
use crate::valeur::{Pt, Val};
use crate::{arg, json, objet};
use std::cell::RefCell;
use std::collections::HashMap;
use std::f64::consts::PI;
use std::rc::Rc;

const CAP: f64 = 21.0; // capitales
const HAUT: f64 = 28.0; // et place des accents au-dessus d'elles (unités de la police)
const CEDILLE: char = '\u{327}';
const PRECISION_TEXTE: f64 = 0.03; // mm sur la feuille : l'écart permis entre une courbe d'une lettre et ses segments

const HERSHEY_JSON: &str = include_str!("donnees/police-hershey.json");
const TRAITS_JSON: &str = include_str!("donnees/polices-trait.json");

type Lignes = Vec<Vec<Pt>>;

struct Glyphe {
    l: f64,
    traits: Lignes,
    centre: f64,
}
struct Fonte {
    id: String,
    cap: f64,
    haut: f64,
    lisser: bool,
    /// caractère → chasse, chemin
    glyphes: HashMap<String, (f64, String)>,
    crenage: HashMap<String, f64>,
}
impl Fonte {
    fn a(&self, c: &str) -> bool {
        self.glyphes.contains_key(c)
    }
}

thread_local! {
    static HERSHEY: Vec<Vec<f64>> = json::donnees(HERSHEY_JSON).elements().iter().map(Val::nombres).collect();
    static FONTES: Vec<Rc<Fonte>> = json::donnees(TRAITS_JSON).elements().iter().map(|d| {
        let mut crenage = HashMap::new();
        for c in d.champ("crenage").elements().iter() {
            let l = c.elements();
            let t = |i: usize| l.get(i).and_then(Val::texte).unwrap_or("");
            let v = l.get(2).map_or(0.0, js::nombre);
            for x in t(0).chars() { for y in t(1).chars() { crenage.insert(format!("{x}{y}"), v); } }
        }
        Rc::new(Fonte {
            id: d.champ("id").texte().unwrap_or("").to_string(),
            cap: js::nombre(d.champ("cap")),
            haut: js::nombre(d.champ("haut")),
            lisser: js::vrai(d.champ("lisser")),
            glyphes: d.champ("glyphes").champs().iter().map(|(c, g)| {
                let g = g.elements();
                (c.to_string(), (g.first().map_or(0.0, js::nombre), g.get(1).and_then(Val::texte).unwrap_or("").to_string()))
            }).collect(),
            crenage,
        })
    }).collect();
    /// caractère précomposé → sa lettre et son premier signe parmi les cinq (la part de NFD que les polices lisent)
    static NFD: HashMap<String, (String, Option<char>)> = json::donnees(include_str!("donnees/nfd.json")).elements().iter().map(|l| {
        let l = l.elements();
        let t = |i: usize| l.get(i).and_then(Val::texte).unwrap_or("").to_string();
        (t(0), (t(1), t(2).chars().next()))
    }).collect();
    static CACHE: RefCell<HashMap<(usize, String, i32), Rc<Glyphe>>> = RefCell::new(HashMap::new());
}

fn point(x: f64, y: f64) -> Vec<Pt> {
    vec![[x, y + 1.0], [x - 1.0, y], [x, y - 1.0], [x + 1.0, y], [x, y + 1.0]]
}
// Les 5 signes que la police n'a pas, posés au centre de la lettre ; montés de 7 sur une capitale (sauf la cédille)
fn marque(m: char) -> Option<Lignes> {
    Some(match m {
        '\u{301}' => vec![vec![[-2.0, 16.0], [2.0, 20.0]]], // aigu
        '\u{300}' => vec![vec![[-2.0, 20.0], [2.0, 16.0]]], // grave
        '\u{302}' => vec![vec![[-3.0, 16.0], [0.0, 19.0], [3.0, 16.0]]], // circonflexe
        '\u{308}' => vec![point(-3.0, 17.0), point(3.0, 17.0)], // tréma
        CEDILLE => vec![vec![[0.0, 0.0], [0.0, -2.0], [2.0, -3.0], [1.0, -5.0], [-1.0, -5.0]]],
        _ => return None,
    })
}
fn guillemet(c: &str) -> Option<(f64, Lignes)> {
    let l = |x: [f64; 6]| vec![[x[0], x[1]], [x[2], x[3]], [x[4], x[5]]];
    Some(match c {
        "«" => (15.0, vec![l([7.0, 11.0, 3.0, 7.0, 7.0, 3.0]), l([12.0, 11.0, 8.0, 7.0, 12.0, 3.0])]),
        "»" => (15.0, vec![l([3.0, 11.0, 7.0, 7.0, 3.0, 3.0]), l([8.0, 11.0, 12.0, 7.0, 8.0, 3.0])]),
        _ => return None,
    })
}
fn remplacer(c: char) -> Option<&'static str> {
    Some(match c {
        'œ' => "oe",
        'Œ' => "OE",
        'æ' => "ae",
        'Æ' => "AE",
        'ß' => "ss",
        '’' | '‘' => "'",
        '“' | '”' => "\"",
        '–' | '—' => "-",
        '…' => "...",
        '\u{a0}' | '\u{202f}' | '\t' => " ",
        _ => return None,
    })
}
fn decomposer(c: &str) -> (String, Option<char>) {
    NFD.with(|n| n.get(c).cloned()).unwrap_or_else(|| (c.to_string(), None))
}

/// La police d'origine, ou une des autres (son rang).
enum Police {
    Hershey,
    Trait(usize, Rc<Fonte>),
}

/// La police d'un texte par son id ; sans id, « baton » ou un id inconnu (projet d'une version plus récente) : celle d'origine.
fn police(id: Option<&str>) -> Police {
    match id {
        Some(id) if !id.is_empty() && id != "baton" => FONTES.with(|f| {
            f.iter().position(|p| p.id == id).map_or(Police::Hershey, |i| Police::Trait(i, f[i].clone()))
        }),
        _ => Police::Hershey,
    }
}

impl Police {
    fn cap(&self) -> f64 {
        match self { Police::Hershey => CAP, Police::Trait(_, f) => f.cap }
    }
    fn haut(&self) -> f64 {
        match self { Police::Hershey => HAUT, Police::Trait(_, f) => f.haut }
    }
    /// Les lettres à dessiner : (lettre, signe posé à part) ; un caractère que la police n'a pas devient « ? ».
    fn lettres(&self, texte: &str) -> Vec<(String, Option<char>)> {
        let mut r = Vec::new();
        let mut tampon = [0u8; 4];
        for c0 in texte.chars() {
            let c = c0.encode_utf8(&mut tampon);
            let simple = match self {
                Police::Hershey => {
                    if let Some(s) = remplacer(c0) {
                        r.extend(s.chars().map(|x| (x.to_string(), None)));
                        continue;
                    }
                    guillemet(c).is_some()
                }
                Police::Trait(_, f) => {
                    if f.a(c) || guillemet(c).is_some() {
                        true
                    } else if let Some(s) = remplacer(c0) {
                        r.extend(s.chars().map(|x| (if f.a(&x.to_string()) { x.to_string() } else { "?".into() }, None)));
                        continue;
                    } else {
                        false
                    }
                }
            };
            if simple {
                r.push((c.to_string(), None));
                continue;
            }
            let (base, m) = decomposer(c);
            r.push(match self {
                Police::Hershey => {
                    if base.chars().next().is_none_or(|b| !(' '..='~').contains(&b)) { ("?".into(), None) }
                    else if m.is_some() && base == "i" { ("ı".into(), m) }
                    else { (base, m) }
                }
                Police::Trait(_, f) => {
                    let l = if !f.a(&base) { "?".into() } else if let Some(m) = m { format!("{base}{m}") } else { base };
                    (l, None)
                }
            });
        }
        r
    }
    /// Un glyphe pour s mm par unité : les courbes des polices au trait sont aplaties à PRECISION_TEXTE près, par paliers.
    fn glyphe(&self, c: &str, s: f64) -> Rc<Glyphe> {
        let (rang, palier) = match self {
            Police::Hershey => (usize::MAX, 0),
            Police::Trait(i, _) => (*i, (PRECISION_TEXTE / s).log2().floor() as i32),
        };
        let cle = (rang, c.to_string(), palier);
        if let Some(g) = CACHE.with(|t| t.borrow().get(&cle).cloned()) { return g; }
        let g = Rc::new(match self {
            Police::Hershey => hershey(c),
            Police::Trait(_, f) => self.glyphe_trait(f, c, s, palier),
        });
        CACHE.with(|t| t.borrow_mut().insert(cle, g.clone()));
        g
    }
    fn glyphe_trait(&self, f: &Fonte, c: &str, s: f64, palier: i32) -> Glyphe {
        let k = f.cap / CAP;
        if let Some((l, d)) = f.glyphes.get(c) {
            let chemins: Vec<SousChemin> = analyser_d(d).into_iter().map(|sp| if f.lisser { adoucir(sp) } else { sp }).collect();
            let traits = aplatir(&chemins, &IDENTITE, 2f64.powi(palier), f64::INFINITY).unwrap_or_default();
            return Glyphe { l: *l, traits: traits.into_iter().map(|t| t.points).collect(), centre: 0.0 };
        }
        if let Some((l, traits)) = guillemet(c) {
            return Glyphe { l: l * k, traits: traits.iter().map(|t| t.iter().map(|p| [p[0] * k, p[1] * k]).collect()).collect(), centre: 0.0 };
        }
        // une lettre de la police et une marque : l'accent posé au-dessus (la cédille dessous), au milieu
        let mut cs = c.chars();
        let (Some(base), Some(m)) = (cs.next(), cs.next()) else { return Glyphe { l: 0.0, traits: Vec::new(), centre: 0.0 } };
        let base = base.to_string();
        let b = self.glyphe(&base, s);
        let pts: Vec<Pt> = b.traits.iter().flatten().copied().collect();
        let dessous = m == CEDILLE;
        let mut traits = b.traits.clone();
        if !pts.is_empty() {
            let haut = pts.iter().fold(f64::NEG_INFINITY, |a, q| max(a, q[1]));
            let bas = pts.iter().fold(0.0, |a, q| min(a, q[1]));
            let tiers = (haut - bas) / 3.0;
            let xs = pts.iter().filter(|q| if dessous { q[1] <= bas + tiers } else { q[1] >= haut - tiers }).map(|q| q[0]);
            let (x0, x1) = xs.fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), x| (min(a, x), max(b, x)));
            let cx = (x0 + x1) / 2.0;
            let oy = if dessous { 0.0 } else { haut - 14.0 * k }; // 16 − 2 : l'accent à 2 au-dessus
            for t in marque(m).unwrap_or_default() {
                traits.push(t.iter().map(|p| [cx + p[0] * k, oy + p[1] * k]).collect());
            }
        }
        Glyphe { l: b.l, traits, centre: 0.0 }
    }
    fn crenage(&self, x: &str, y: &str) -> f64 {
        match self {
            Police::Hershey => 0.0,
            Police::Trait(_, f) => f.crenage.get(&format!("{x}{y}")).copied().filter(|v| !v.is_nan()).unwrap_or(0.0),
        }
    }
    /// La chasse d'un texte, en unités de la police.
    fn chasse(&self, texte: &str) -> f64 {
        let l = self.lettres(texte);
        match self {
            Police::Hershey => l.iter().fold(0.0, |s, (c, _)| s + self.glyphe(c, 0.0).l),
            Police::Trait(_, f) => {
                let k = f.cap / CAP;
                let mut s = 0.0;
                let mut avant = "";
                for (c, _) in &l {
                    // sans dessiner : une lettre accentuée a la chasse de sa lettre
                    let de = |c: &str| f.glyphes.get(c).map(|g| g.0);
                    let large = de(c).or_else(|| guillemet(c).map(|g| g.0 * k)).or_else(|| c.chars().next().and_then(|b| de(&b.to_string()))).unwrap_or(f64::NAN);
                    s += large - self.crenage(avant, c);
                    avant = c;
                }
                s
            }
        }
    }
}

// Un glyphe de la police d'origine ; « ı » est le i sans son point, pour î et ï
fn hershey(c: &str) -> Glyphe {
    let (l, traits) = guillemet(c).unwrap_or_else(|| {
        let code = c.chars().next().map_or(0, |x| if x == 'ı' { 'i' as u32 } else { x as u32 });
        HERSHEY.with(|h| {
            let Some(d) = h.get((code as usize).wrapping_sub(32)) else { return (0.0, Vec::new()) };
            let mut traits: Lignes = vec![Vec::new()];
            for p in d.get(2..).unwrap_or_default().chunks_exact(2) {
                if p == [-1.0, -1.0] { traits.push(Vec::new()); } else if let Some(t) = traits.last_mut() { t.push([p[0], p[1]]); }
            }
            (d.get(1).copied().unwrap_or(0.0), traits.into_iter().filter(|t| !t.is_empty()).skip(usize::from(c == "ı")).collect())
        })
    });
    let (x0, x1) = traits.iter().flatten().fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), p| (min(a, p[0]), max(b, p[0])));
    let centre = if x0 <= x1 { (x0 + x1) / 2.0 } else { l / 2.0 };
    Glyphe { l, traits, centre }
}

/// Une ligne brisée (polices dessinées par segments) en courbes qui passent par ses sommets : la tangente d'un sommet suit
/// la corde de ses voisins, les poignées font le tiers du segment ; les angles vifs et les bouts restent.
fn adoucir(sp: SousChemin) -> SousChemin {
    if sp.segs.len() < 2 || sp.segs.iter().any(|g| matches!(g, Seg::Cubique(_))) { return sp; }
    let vif = (PI / 3.0).cos(); // un sommet qui tourne de plus de 60° reste un angle
    let mut p: Vec<Pt> = std::iter::once(sp.depart).chain(sp.segs.iter().filter_map(|g| match g { Seg::Droite(q) => Some(*q), Seg::Cubique(_) => None })).collect();
    let boucle = p[p.len() - 1] == p[0];
    let ferme = sp.ferme || (p.len() > 3 && boucle);
    if ferme && boucle { p.pop(); }
    let n = p.len();
    let dist = crate::geo::dist;
    let dir = |a: Pt, b: Pt| { let l = dist(a, b); let l = if l != 0.0 && !l.is_nan() { l } else { 1.0 }; [(b[0] - a[0]) / l, (b[1] - a[1]) / l] };
    let (mut entree, mut sortie) = (vec![[0.0; 2]; n], vec![[0.0; 2]; n]);
    for i in 0..n {
        let prec = if i > 0 { Some(p[i - 1]) } else if ferme { Some(p[n - 1]) } else { None };
        let suiv = if i < n - 1 { Some(p[i + 1]) } else if ferme { Some(p[0]) } else { None };
        let (a, b) = (prec.map(|q| dir(q, p[i])), suiv.map(|q| dir(p[i], q)));
        match (a, b, prec, suiv) {
            (Some(a), Some(b), Some(q), Some(r)) if a[0] * b[0] + a[1] * b[1] > vif => { entree[i] = dir(q, r); sortie[i] = entree[i]; }
            _ => { entree[i] = a.unwrap_or_default(); sortie[i] = b.unwrap_or_default(); }
        }
    }
    let segs = (0..if ferme { n } else { n - 1 })
        .map(|i| {
            let (a, b) = (p[i], p[(i + 1) % n]);
            let (l, t0, t1) = (dist(a, b) / 3.0, sortie[i], entree[(i + 1) % n]);
            Seg::Cubique([a[0] + t0[0] * l, a[1] + t0[1] * l, b[0] - t1[0] * l, b[1] - t1[1] * l, b[0], b[1]])
        })
        .collect();
    SousChemin { depart: p[0], segs, ferme }
}

/// La largeur d'une ligne de texte en mm, pour des capitales de hauteur mm.
pub fn largeur_texte(texte: &str, hauteur: f64, id: Option<&str>) -> f64 {
    let p = police(id);
    p.chasse(texte) * hauteur / p.cap()
}

pub struct Options<'a> {
    /// hauteur des capitales (mm)
    pub hauteur: f64,
    /// × la hauteur
    pub interligne: f64,
    pub alignement: &'a str,
    /// décalage depuis le coin haut gauche de la zone
    pub dx: f64,
    pub dy: f64,
    pub sans_retour: bool,
    pub police: Option<&'a str>,
}
impl<'a> Options<'a> {
    fn lire(o: &'a Val) -> Self {
        let n = |k: &str, d: f64| { let v = o.champ(k); if v.indefini() { d } else { js::nombre(v) } };
        let a = o.champ("alignement");
        Options {
            hauteur: n("hauteur", 8.0),
            interligne: n("interligne", 1.6),
            alignement: if a.indefini() { "gauche" } else { a.texte().unwrap_or("") },
            dx: n("dx", 0.0),
            dy: n("dy", 0.0),
            sans_retour: js::vrai(o.champ("sansRetour")),
            police: o.champ("police").texte(),
        }
    }
}

/// Un texte en traits dans la zone (repère du cadre, y vers le haut) ; retour à la ligne à la largeur de la zone.
pub fn texte(chaine: &str, o: &Options, z: Boite) -> Vec<Trait> {
    let p = police(o.police);
    let s = o.hauteur / p.cap();
    // split(/\r?\n/) : le dernier morceau n'a pas de « \n » après lui, son « \r » reste
    let n = chaine.matches('\n').count();
    let paras: Vec<&str> = chaine.split('\n').enumerate().map(|(i, l)| if i < n { l.strip_suffix('\r').unwrap_or(l) } else { l }).collect();
    let mut lignes: Vec<String> = Vec::new();
    // sans retour : les lignes tapées, alignées sur la plus longue
    let largeur = if o.sans_retour { paras.iter().fold(0.0, |a, l| max(a, p.chasse(l))) } else { (z.x1 - z.x0 - o.dx) / s };
    for para in paras {
        if o.sans_retour {
            lignes.push(para.to_string());
            continue;
        }
        let mut cour = String::new();
        for mot in para.split(' ') {
            let essai = if cour.is_empty() { mot.to_string() } else { format!("{cour} {mot}") };
            if !cour.is_empty() && p.chasse(&essai) > largeur {
                lignes.push(std::mem::replace(&mut cour, mot.to_string()));
            } else {
                cour = essai;
            }
        }
        lignes.push(cour);
    }
    let mut traits = Vec::new();
    for (i, ligne) in lignes.iter().enumerate() {
        let libre = max(0.0, largeur - p.chasse(ligne));
        let x0 = z.x0 + o.dx + (match o.alignement { "droite" => libre, "centre" => libre / 2.0, _ => 0.0 }) * s;
        let base = z.y1 - o.dy - (p.haut() + i as f64 * o.interligne * p.cap()) * s;
        let mut x = 0.0;
        let mut avant = String::new();
        for (c, m) in p.lettres(ligne) {
            let g = p.glyphe(&c, s);
            if matches!(p, Police::Trait(..)) { x -= p.crenage(&avant, &c); }
            let mut poser = |pts: &[Pt], ox: f64, oy: f64| {
                let ferme = pts.len() > 2 && pts[0] == pts[pts.len() - 1];
                traits.push(Trait::new(pts.iter().map(|&[a, b]| [x0 + (x + ox + a) * s, base + (oy + b) * s]).collect(), ferme));
            };
            for t in &g.traits { poser(t, 0.0, 0.0); }
            if let Some(m) = m {
                let capitale = m != CEDILLE && c.as_str() >= "A" && c.as_str() <= "Z";
                for t in marque(m).unwrap_or_default() { poser(&t, g.centre, if capitale { 7.0 } else { 0.0 }); }
            }
            x += g.l;
            avant = c;
        }
    }
    traits
}

/// Un bloc de texte en traits, centré ; options : hauteur, interligne, alignement, police (StyloGeo.formeTexte).
pub fn forme_texte(chaine: &str, options: &Val) -> Res<Forme> {
    let o = Options { dx: 0.0, dy: 0.0, sans_retour: true, ..Options::lire(options) };
    // une hauteur nulle, négative ou qui n'est pas un nombre (projet modifié à la main) : rien à tracer
    let traits = if o.hauteur.is_finite() && o.hauteur > 0.0 { texte(chaine, &o, Boite { x0: 0.0, y0: -1e6, x1: 1e6, y1: 0.0 }) } else { Vec::new() };
    verifier_limites(&traits)?;
    let b = crate::geo::boite(&traits);
    Ok(centrer(traits, false, b))
}

/* ---------- Ce que la page appelle ---------- */
pub const FONCTIONS: &[&str] = &["texte", "largeurTexte", "formeTexte", "donneesPolice"];
pub fn constantes() -> Val {
    objet! {}
}
pub fn appeler(f: &str, a: &[Val]) -> Res {
    let chaine = || js::chaine(arg(a, 0));
    Ok(match f {
        "texte" => {
            let z = if arg(a, 2).indefini() { ZONE } else { Boite::from(arg(a, 2)) };
            texte(&chaine(), &Options::lire(arg(a, 1)), z).into()
        }
        "largeurTexte" => largeur_texte(&chaine(), js::nombre(arg(a, 1)), arg(a, 2).texte()).into(),
        "formeTexte" => forme_texte(&chaine(), arg(a, 1))?.into(),
        // les globales StyloPolice et StyloPolicesTrait (ui/moteur.js)
        "donneesPolice" => json::donnees(if arg(a, 0).texte() == Some("StyloPolice") { HERSHEY_JSON } else { TRAITS_JSON }),
        _ => unreachable!(),
    })
}
