//! Les icônes au trait (StyloIcones) et leur recherche.
//! Icônes de Tabler (MIT) et de Lucide (ISC) : ui/icones-LICENCE.txt.
use crate::erreur::Res;
use crate::geo;
use crate::js::{self, hypot};
use crate::types::{Forme, Trait};
use crate::valeur::Val;
use crate::{arg, json, objet};
use std::collections::HashMap;

struct Icone {
    id: String,
    categorie: String,
    nom: [String; 2],
    d: Vec<String>,
    fr: Vec<String>,
    en: Vec<String>,
    noms: Vec<String>,
    racines: Vec<String>,
    cles: Vec<String>,
    cles_racines: Vec<String>,
}
struct Table {
    accents: HashMap<char, char>,
    icones: Vec<Icone>,
    constantes: Val,
}

thread_local! { static TABLE: Table = charger(); }

fn charger() -> Table {
    let t = json::donnees(include_str!("donnees/icones.json"));
    let mut accents = HashMap::new();
    for (base, l) in t.champ("accents").champs() {
        let b = base.chars().next().unwrap_or(' ');
        accents.extend(js::chaine(l).chars().map(|c| (c, b)));
    }
    let icones = t.champ("DONNEES").elements().iter().map(|l| {
        let l = l.elements();
        let s = |i: usize| l.get(i).map(js::chaine).unwrap_or_default();
        let (fr, en) = (s(2), s(4));
        let noms = mots(&format!("{fr} {en}"), &accents);
        let cles = mots(&format!("{} {}", s(3), s(5)), &accents);
        Icone {
            id: s(0),
            categorie: s(1),
            d: l.get(6).map(|d| d.elements().iter().map(js::chaine).collect()).unwrap_or_default(),
            fr: mots(&fr, &accents),
            en: mots(&en, &accents),
            racines: noms.iter().map(|m| racine(m).to_string()).collect(),
            cles_racines: cles.iter().map(|m| racine(m).to_string()).collect(),
            noms,
            cles,
            nom: [fr, en],
        }
    }).collect();
    let constantes = objet! { "CATEGORIES" => t.champ("CATEGORIES").clone(), "TAILLE" => t.champ("TAILLE").clone() };
    Table { accents, icones, constantes }
}

/// Un texte en mots, sans accents ni majuscules (« Gâteaux » → « gateaux », « cœur » → « coeur »).
fn mots(s: &str, accents: &HashMap<char, char>) -> Vec<String> {
    let t = s.to_lowercase().replace('œ', "oe").replace('æ', "ae");
    let mut l = Vec::new();
    let mut m = String::new();
    for c in t.chars() {
        if ('\u{300}'..='\u{36f}').contains(&c) { continue; }
        let c = accents.get(&c).copied().unwrap_or(c);
        if c.is_ascii_lowercase() || c.is_ascii_digit() {
            m.push(c);
        } else if !m.is_empty() {
            l.push(std::mem::take(&mut m));
        }
    }
    if !m.is_empty() { l.push(m); }
    l
}
/// Sans le s ou le x du pluriel.
fn racine(m: &str) -> &str {
    if m.len() > 3 { m.strip_suffix(['s', 'x']).unwrap_or(m) } else { m }
}

/// Les icônes dont chaque mot tapé est un mot (au pluriel près) ou le début d'un mot de l'icône : le nom compte plus que
/// les mots-clés, un mot identique plus qu'au pluriel près, puis le nom qui commence par le premier mot tapé passe devant.
fn chercher(t: &Table, texte: &str, categorie: &Val) -> Val {
    let q = mots(texte, &t.accents);
    let mut trouvees = Vec::new();
    'icone: for i in &t.icones {
        if js::vrai(categorie) && categorie.texte() != Some(&i.categorie) { continue; }
        let mut score = 0;
        for m in &q {
            let r = racine(m);
            let s = if i.noms.contains(m) { 6 }
                else if i.racines.iter().any(|n| n == r) { 5 }
                else if i.noms.iter().any(|n| n.starts_with(m.as_str())) { 4 }
                else if i.cles.contains(m) { 3 }
                else if i.cles_racines.iter().any(|n| n == r) { 2 }
                else if i.cles.iter().any(|n| n.starts_with(m.as_str())) { 1 }
                else { continue 'icone };
            score += s;
        }
        let place = |l: &[String]| q.first().map_or(0, |m| l.iter().position(|n| n.starts_with(racine(m))).unwrap_or(99));
        trouvees.push((score, place(&i.fr).min(place(&i.en)), i));
    }
    trouvees.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1))); // stable : à égalité, l'ordre de la liste
    Val::Liste(trouvees.iter().map(|(_, _, i)| objet! {
        "id" => i.id.as_str(),
        "nom" => vec![Val::from(i.nom[0].as_str()), Val::from(i.nom[1].as_str())],
        "categorie" => i.categorie.as_str(),
    }).collect())
}

fn trouver<'a>(t: &'a Table, id: &Val) -> Option<&'a Icone> {
    let id = id.texte()?;
    t.icones.iter().find(|i| i.id == id)
}
fn svg(t: &Table, id: &Val) -> Option<String> {
    let chemins: String = trouver(t, id)?.d.iter().map(|d| format!("<path d=\"{d}\"/>")).collect();
    Some(format!("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\">{chemins}</svg>"))
}
/// Les traits d'une icône en mm, y vers le haut, centrés sur leur boîte ; un trait qui revient à son départ est fermé.
fn forme(t: &Table, id: &Val, taille: &Val) -> Res {
    let Some(i) = trouver(t, id) else { return Ok(Val::Nul) };
    let n = js::nombre(taille);
    let k = if n > 0.0 { n } else { js::nombre(t.constantes.champ("TAILLE")) } / 24.0;
    let mut traits: Vec<Trait> = Vec::new();
    for d in &i.d {
        traits.extend(geo::aplatir(&geo::analyser_d(d), &[k, 0.0, 0.0, -k, 0.0, 0.0], 0.02, f64::INFINITY)?);
    }
    for tr in &mut traits {
        let p = &tr.points;
        tr.ferme = tr.ferme || (p.len() > 2 && hypot(p[0][0] - p[p.len() - 1][0], p[0][1] - p[p.len() - 1][1]) < 1e-6);
    }
    let b = geo::boite(&traits);
    Ok(Forme::into(geo::centrer(traits, false, b)))
}

/* ---------- Ce que la page appelle ---------- */
pub const FONCTIONS: &[&str] = &["chercher", "svg", "forme"];
pub fn constantes() -> Val {
    TABLE.with(|t| t.constantes.clone())
}
pub fn appeler(f: &str, a: &[Val]) -> Res {
    TABLE.with(|t| {
        Ok(match f {
            "chercher" => chercher(t, &if arg(a, 0).indefini() { String::new() } else { js::chaine(arg(a, 0)) }, arg(a, 1)),
            "svg" => svg(t, arg(a, 0)).into(),
            "forme" => {
                let taille = arg(a, 1).champ("taille");
                let taille = if taille.indefini() { t.constantes.champ("TAILLE") } else { taille };
                forme(t, arg(a, 0), taille)?
            }
            _ => unreachable!(),
        })
    })
}
