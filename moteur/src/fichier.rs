//! Le tracé de la feuille et son fichier (dans StyloGeo pour la page) : réglages, feuilles de test, composer, projet.
//! Le fichier suit le contrat du firmware (doc/od3d/STYLO.md, recopié de PLAN_2026-12-10_stylo.md §1).
#![allow(clippy::neg_cmp_op_on_partial_ord)] // « !(a > b) » : NaN répond comme en JavaScript
use crate::erreur::{Erreur, Res};
use crate::geo::{self, appliquer, boite_points, matrice_objet, vers_feuille, FEUILLE_H, FEUILLE_L, MARGE, MARGE_HAUT, ZONE};
use crate::js::{self, arrondi, borner, max, min};
use crate::types::{Boite, Mouvement, Trait};
use crate::valeur::{Pt, Val};
use crate::{arg, json, liste, modes, objet, outils, svg, temps, texte, vignette};
use std::f64::consts::PI;

/* ---------- Contrat du fichier (plan §1) ---------- */
const Z_PAPIER: f64 = 100.0; // Z du fichier = 100 + hauteur de la pointe au-dessus de la feuille
const SURVOL: f64 = 14.0; // pointe laissée par M2021 au-dessus du coin (xmin ; ymin) de la boîte
const Z_MIN: f64 = 99.4;
const Z_MAX: f64 = 114.0;
const F_TRAJET: f64 = 9000.0; // d'office : 150 mm/s stylo levé, 20 mm/s en Z
const F_Z: f64 = 1200.0;
// Les limites de la machine en X et Y ; un firmware plus ancien que FIRMWARE_RAPIDE plafonne à 150 mm/s. Le numéro n'est
// écrit qu'ici.
const V_MAX: f64 = 350.0;
const A_MAX: f64 = 10000.0;
const FIRMWARE_RAPIDE: &str = "od3d-9.1.0.52";
const ACCELERATION: f64 = 1500.0; // mm/s² : celle que le firmware pose à l'entrée du mode, d'office pour chaque stylo
const STYLOS_MAX: usize = 8;
const PRESSION: f64 = 80.0; // g : visée au calage Z par le capteur (M2021 Q)
const STYLO_FIRMWARE_MIN: [f64; 4] = [9.0, 1.0, 0.0, 48.0]; // le premier firmware qui a le mode stylo
const NOM_OCTETS: usize = 23; // M2021 N"…" : le firmware lit 24 octets au plus et en montre 23
const BANDE: f64 = 40.0; // mm : une bande de la zone d'une feuille de test
const CHIFFRE: f64 = 8.0; // la hauteur des numéros
const MOT: &str = "abc"; // le mot des essais
// vitesse : six traits l'un sous l'autre, chacun garde CROISIERE mm à sa vitesse ; accélération : un zigzag de ZIGZAG mm
const CHIFFRE_LIGNE: f64 = 4.5;
const CROISIERE: f64 = 40.0;
const ZIGZAG: f64 = 9.0;
// Les essais rapides restent loin de l'avant : bande entière à y ≥ 85 mm de la feuille (contrat STYLO.md, T187e)
const Y_RAPIDE: f64 = 85.0;
const PROJET_VERSION: f64 = 2.0;
const PLATEAUX_MAX: usize = 100;

thread_local! {
    // PROFILS, PRESSIONS, BORNES, PLAFONDS, ALLURES, REGLAGES_TRACE, LIMITES, TESTS, REGLAGE… (textes et valeurs de la page)
    static TABLES: Val = json::donnees(include_str!("donnees/stylo.json"));
}
fn table<T>(nom: &str, f: impl FnOnce(&Val) -> T) -> T {
    TABLES.with(|t| f(t.champ(nom)))
}

/// [minimum, maximum] d'un réglage (StyloGeo.BORNES).
pub fn borne(cle: &str) -> [f64; 2] {
    table("BORNES", |b| {
        let n = b.champ(cle).nombres();
        [n.first().copied().unwrap_or(f64::NAN), n.get(1).copied().unwrap_or(f64::NAN)]
    })
}
/// La valeur d'origine d'un réglage du tracé (StyloGeo.REGLAGES_TRACE).
pub fn origine(cle: &str) -> f64 {
    table("REGLAGES_TRACE", |r| js::nombre(r.champ(cle)))
}
// Number(v) || d
fn ou(v: f64, d: f64) -> f64 {
    if v.is_nan() || v == 0.0 { d } else { v }
}
fn f2(v: f64) -> String {
    js::fixe(v, 2)
}

/* ---------- Réglages d'un stylo et du tracé ---------- */
pub struct Reglages {
    pub profil: String,
    pub vitesse: f64,
    pub levee: f64,
    pub appui: f64,
    pub attente: f64,
    pub largeur: f64,
    pub trajet: f64,
    pub z: f64,
    pub acceleration: f64,
}
/// Les réglages d'un stylo dans leurs bornes : les siens ; ceux qui lui manquent, de son type (profil). trajet, z : ceux du
/// tracé, qui valent alors pour tous les stylos.
pub fn reglages(s: &Val, trajet: Option<f64>, z: Option<f64>) -> Reglages {
    table("PROFILS", |p| {
        let profil = s.champ("profil").texte().filter(|n| p.a(n)).unwrap_or("personnalise");
        let base = p.champ(profil);
        let lire = |k: &str, grain: f64, defaut: Option<f64>, impose: Option<f64>| {
            let v = s.champ(k);
            let v = impose.unwrap_or_else(|| if v.absent() { defaut.unwrap_or_else(|| js::nombre(base.champ(k))) } else { js::nombre(v) });
            arrondi(borner(ou(v, 0.0), borne(k)) * grain) / grain
        };
        Reglages {
            profil: profil.to_string(),
            vitesse: lire("vitesse", 1.0, None, None),
            levee: lire("levee", 100.0, None, None),
            appui: lire("appui", 100.0, None, None),
            attente: lire("attente", 1.0, None, None),
            largeur: lire("largeur", 100.0, None, None),
            trajet: lire("trajet", 1.0, Some(F_TRAJET / 60.0), trajet),
            z: lire("z", 10.0, Some(F_Z / 60.0), z),
            acceleration: lire("acceleration", 1.0, Some(ACCELERATION), None),
        }
    })
}
/// La largeur de pointe d'un stylo { profil, largeur… }, dans ses bornes (StyloGeo.reglages(s).largeur).
pub fn largeur_stylo(s: &Val) -> f64 {
    reglages(s, None, None).largeur
}
impl From<&Reglages> for Val {
    fn from(r: &Reglages) -> Val {
        objet! { "profil" => r.profil.as_str(), "vitesse" => r.vitesse, "levee" => r.levee, "appui" => r.appui, "attente" => r.attente,
        "largeur" => r.largeur, "trajet" => r.trajet, "z" => r.z, "acceleration" => r.acceleration }
    }
}

pub struct Trace {
    pub allure: String,
    pub trajet: f64,
    pub z: f64,
    pub raccord: bool,
    pub distance_raccord: f64,
    pub trait_minimal: f64,
    pub precision: f64,
    pub dessin: bool,
    pub lissage: f64,
    pub hachures_ecart: f64,
    pub hachures_angle: f64,
    pub vectorise: f64,
}
/// Un profil de tracé d'origine (Soigné, Normal, Rapide) : l'allure donne stylo levé et pose, le reste est d'origine.
fn profil_trace(nom: &str) -> Res {
    let a = table("ALLURES", |a| a.champ(nom).clone());
    if a.indefini() { return Err(Erreur::message(format!("allure inconnue : {nom}"))); }
    Ok(table("REGLAGES_TRACE", |r| objet! { ..r, "allure" => nom, "trajet" => a.champ("trajet").clone(), "z" => a.champ("z").clone() }))
}
/// Les réglages du tracé dans leurs bornes ; ceux qui manquent, de leur allure (stylo levé, pose) ou d'origine.
pub fn reglages_trace(r: &Val) -> Trace {
    let allure = r.champ("allure").texte().filter(|n| table("ALLURES", |a| a.a(n))).unwrap_or("normal");
    let base = profil_trace(allure).unwrap_or(Val::Indefini);
    let v = |k: &str| if r.a(k) { r.champ(k) } else { base.champ(k) };
    let n = |k: &str, grain: f64| {
        let x = v(k);
        let y = js::nombre(x);
        let y = if y.is_finite() && x.texte() != Some("") && !x.absent() { y } else { table("REGLAGES_TRACE", |t| js::nombre(t.champ(k))) };
        arrondi(borner(y, borne(k)) * grain) / grain
    };
    Trace {
        allure: allure.to_string(),
        trajet: n("trajet", 1.0),
        z: n("z", 10.0),
        raccord: v("raccord").booleen() != Some(false),
        distance_raccord: n("distanceRaccord", 100.0),
        trait_minimal: n("traitMinimal", 100.0),
        precision: n("precision", 100.0),
        dessin: v("ordre").texte() == Some("dessin"),
        lissage: n("lissage", 1.0),
        hachures_ecart: n("hachuresEcart", 10.0),
        hachures_angle: n("hachuresAngle", 1.0),
        vectorise: n("vectorise", 1.0),
    }
}
impl From<Trace> for Val {
    fn from(t: Trace) -> Val {
        objet! { "allure" => t.allure, "trajet" => t.trajet, "z" => t.z, "raccord" => t.raccord, "distanceRaccord" => t.distance_raccord,
        "traitMinimal" => t.trait_minimal, "precision" => t.precision, "ordre" => if t.dessin { "dessin" } else { "court" }, "lissage" => t.lissage,
        "hachuresEcart" => t.hachures_ecart, "hachuresAngle" => t.hachures_angle, "vectorise" => t.vectorise }
    }
}
/// Les marges de la feuille [bords, haut] dans leurs bornes.
pub fn marges(m: &Val) -> [f64; 2] {
    [
        borner(js::nombre_ou(m.champ("bords"), MARGE), borne("margeBords")),
        borner(js::nombre_ou(m.champ("haut"), MARGE_HAUT), borne("margeHaut")),
    ]
}
/// Les vitesses d'une allure pour un profil : un type de stylo, ou ses valeurs ({ vitesse } à l'allure normale).
pub fn allure(nom: &str, profil: &Val) -> Val {
    let a = table("ALLURES", |a| if a.a(nom) { a.champ(nom).clone() } else { a.champ("normal").clone() });
    let base = if profil.est_objet() || profil.est_liste() {
        js::nombre(profil.champ("vitesse"))
    } else {
        table("PROFILS", |p| js::nombre(profil.texte().filter(|n| p.a(n)).map_or(p.champ("personnalise"), |n| p.champ(n)).champ("vitesse")))
    };
    objet! { "vitesse" => arrondi(borner(base * js::nombre(a.champ("tracé")), borne("vitesse"))), "trajet" => a.champ("trajet").clone(), "z" => a.champ("z").clone() }
}

/// Des traits déjà dans l'ordre du tracé : un trait qui commence à moins de « tol » de la fin du précédent le prolonge,
/// sans lever le stylo (moins de poses, moins de pâtés).
pub fn raccorder(traits: &[Trait], tol: f64) -> Vec<Trait> {
    // les réglages qu'un trait d'une feuille de test porte à lui, que fichier() suit
    let essai = |t: &Trait| [t.appui, t.vitesse, t.acceleration, t.courbe, t.attente, t.levee];
    let mut sortie: Vec<Trait> = Vec::with_capacity(traits.len());
    for t in traits {
        match sortie.last_mut() {
            // jamais deux essais d'une feuille de test : une de leurs valeurs diffère ; jamais après un trait d'un essai de
            // levée ou d'attente : chacun de ses petits traits doit se lever, ou attendre à sa pose (C3)
            Some(avant) if avant.levee.is_none() && avant.attente.is_none() && essai(avant) == essai(t)
                && avant.points.last().zip(t.points.first()).is_some_and(|(a, b)| geo::dist(*a, *b) <= tol) => {
                avant.points.extend_from_slice(&t.points);
                avant.ferme = false;
            }
            _ => sortie.push(t.clone()),
        }
    }
    sortie
}
/// Durée au format de PrusaSlicer, avec toujours les minutes, comme dans le contrat : « 1h 2m 3s », « 0m 9s ».
pub fn duree_slicer(secondes: f64) -> String {
    let s = arrondi(secondes);
    let h = (s / 3600.0).floor();
    let heures = if h != 0.0 && !h.is_nan() { format!("{}h ", js::chiffres(h)) } else { String::new() };
    format!("{heures}{}m {}s", js::chiffres(((s % 3600.0) / 60.0).floor()), js::chiffres(s % 60.0))
}
fn blanc(c: char) -> bool {
    (c.is_whitespace() && c != '\u{85}') || c == '\u{FEFF}'
}
fn nom_propre(nom: &Val, i: usize) -> String {
    let brut = if nom.absent() { String::new() } else { js::chaine(nom) };
    let net: String = brut.chars().filter(|&c| !matches!(c, '"' | '\\' | ';' | '\0'..='\u{1f}')).collect();
    let mut r = String::new();
    for c in net.trim_matches(blanc).chars() {
        if r.len() + c.len_utf8() > NOM_OCTETS { break; } // jamais un caractère coupé en deux
        r.push(c);
    }
    let r = r.trim_matches(blanc);
    if r.is_empty() { format!("Stylo {}", i + 1) } else { r.to_string() }
}

/* ---------- Le fichier ---------- */
/// Un stylo et ses traits, points sur la feuille.
struct Stylo<'a> {
    val: &'a Val,
    traits: Vec<Trait>,
}
struct Plan {
    r: Reglages,
    f_trajet: f64,
    f_z: f64,
    nom: String,
    profil_nom: String,
    couleur: String,
    pression: Option<f64>,
    mouvements: Vec<Mouvement>,
    longueur: f64,
    duree: f64,
}
fn mouvement_val(m: &Mouvement) -> Val {
    let mut v = objet! { "de" => m.de, "a" => m.a };
    if let Some(t) = m.trace { v.poser("trace", t); }
    if let Some(z) = m.z { v.poser("z", z); }
    if let Some(l) = m.leve { v.poser("leve", l); }
    if let Some(a) = m.attente { v.poser("attente", a); }
    if let Some(a) = m.acceleration { v.poser("acceleration", a); }
    if let Some(x) = m.vitesse { v.poser("vitesse", x); }
    if m.reprise { v.poser("reprise", true); }
    v.poser("duree", m.duree);
    v.poser("longueur", m.longueur);
    v
}

struct Entree<'a> {
    orientation: &'a Val,
    genere_par: &'a Val,
    reglages: &'a Val,
    marges: &'a Val,
    images: Vec<Image>,
    vignettes: bool,
}
/// Ce que l'en-tête dit d'une image.
enum Image {
    Valeurs(String, Vec<(String, Val)>),
    Simple { mode: Val, seuil: Val, lissage: Val, barbes: Val, ecart: f64, angle: Val },
}

fn mouvements_de(s: &Stylo, r: &Reglages, rt: &Trace, depart: Pt) -> Vec<Mouvement> {
    let bas = borner(Z_PAPIER - r.appui, [Z_MIN, Z_MAX]);
    let haut = borner(Z_PAPIER + r.levee, [Z_MIN, Z_MAX]);
    let (f_trajet, f_z) = (arrondi(r.trajet * 60.0), arrondi(r.z * 60.0));
    let mut ms: Vec<Mouvement> = Vec::new();
    let mut pos = depart;
    // les traits plus courts que le trait minimal ne sont pas tracés ; ordre : le plus court chemin, ou celui du dessin ;
    // deux traits dont les bouts sont à moins de la distance de raccord se suivent sans lever le stylo (en largeurs de pointe)
    let mut suite: Vec<Trait> = s.traits.iter()
        .filter(|t| t.points.windows(2).fold(0.0, |a, p| a + geo::dist(p[1], p[0])) >= rt.trait_minimal * r.largeur)
        .cloned().collect();
    if !rt.dessin { suite = geo::trier(&suite, depart); }
    if rt.raccord { suite = raccorder(&suite, rt.distance_raccord * r.largeur); }
    // les ronds : les longs ronds coupés en morceaux, les courbes ralenties
    let ronds = temps::valeurs(s.val);
    let mut coupes = Vec::with_capacity(suite.len());
    for t in suite {
        let morceaux = temps::couper_rond(&t.points, ronds.coupe_tours, ronds.coupe_longueur);
        if morceaux.is_empty() { coupes.push(t); continue; }
        for (i, points) in morceaux.into_iter().enumerate() {
            let mut m = t.avec_points(points);
            m.ferme = false;
            m.reprise = m.reprise || i > 0;
            coupes.push(m);
        }
    }
    for t in coupes {
        if t.points.len() < 2 { continue; }
        let aller = |ms: &mut Vec<Mouvement>, pos: &mut Pt, a: Pt, trace: bool| {
            ms.push(Mouvement { de: *pos, a, trace: Some(trace), longueur: if trace { geo::dist(*pos, a) } else { 0.0 }, ..Default::default() });
            *pos = a;
        };
        aller(&mut ms, &mut pos, t.points[0], false);
        if t.reprise { if let Some(m) = ms.last_mut() { m.reprise = true; } }
        let hauteur = |ms: &mut Vec<Mouvement>, pos: Pt, z: f64, leve: bool| ms.push(Mouvement { de: pos, a: pos, z: Some(z), leve: Some(leve), ..Default::default() });
        // un trait d'une feuille de test a son appui, sa vitesse, son accélération, sa courbe, son attente ou sa levée, dans
        // les mêmes bornes que ceux du stylo
        hauteur(&mut ms, pos, t.appui.map_or(bas, |a| borner(Z_PAPIER - borner(a, borne("appui")), [Z_MIN, Z_MAX])), false);
        let at = t.attente.map_or(r.attente, |a| arrondi(borner(ou(a, 0.0), borne("attente"))));
        if at != 0.0 && !at.is_nan() { ms.push(Mouvement { de: pos, a: pos, attente: Some(at), ..Default::default() }); }
        // un essai d'accélération : la sienne (M204) juste avant son tracé, celle du stylo rendue juste après son dernier
        // segment, avant la levée et le trajet (S1)
        let ta = t.acceleration.map_or(r.acceleration, |a| arrondi(borner(ou(a, 0.0), borne("acceleration"))));
        let m204 = |ms: &mut Vec<Mouvement>, pos: Pt, a: f64| ms.push(Mouvement { de: pos, a: pos, acceleration: Some(a), ..Default::default() });
        if ta != r.acceleration { m204(&mut ms, pos, ta); }
        let vt = t.vitesse.map_or(r.vitesse, |v| borner(v, borne("vitesse")));
        let courbe = t.courbe.map_or(ronds.courbe, |c| temps::valeurs(&objet! { "courbe" => c }).courbe);
        let v = temps::vitesses(&t.points, courbe, vt);
        for (k, &p) in t.points[1..].iter().enumerate() {
            let vk = v.as_ref().map_or(vt, |v| v[k]);
            aller(&mut ms, &mut pos, p, true);
            if vk != r.vitesse { if let Some(m) = ms.last_mut() { m.vitesse = Some(vk); } }
        }
        if ta != r.acceleration { m204(&mut ms, pos, r.acceleration); }
        hauteur(&mut ms, pos, t.levee.map_or(haut, |l| borner(Z_PAPIER + borner(ou(l, 0.0), borne("levee")), [Z_MIN, Z_MAX])), true);
    }
    // les durées réelles, comme la machine joue le fichier
    temps::minuter(&mut ms, &temps::Vitesses { vitesse: r.vitesse, trajet: f_trajet / 60.0, z: f_z / 60.0, acceleration: r.acceleration }, Z_PAPIER + SURVOL);
    ms
}

/// Le fichier stylo (contrat §1) : { texte, plan } ou null s'il n'y a rien à tracer. Les stylos dans l'ordre du tracé.
/// plan : boîte, et par stylo ses mouvements, sa longueur et sa durée (celle du fichier seul, comme la machine le joue).
fn ecrire(e: &Entree, mut stylos: Vec<Stylo>) -> Res {
    let rf = e.reglages;
    let rt = reglages_trace(rf);
    for s in &mut stylos { s.traits.retain(|t| t.points.len() > 1); }
    stylos.retain(|s| !s.traits.is_empty());
    let actifs = stylos;
    if actifs.is_empty() { return Ok(Val::Nul); }
    // une feuille d'essai de vitesse ou d'accélération (des traits qui portent la leur) pousse les limites
    let rapide = actifs.iter().any(|s| s.traits.iter().any(|t| t.vitesse.is_some() || t.acceleration.is_some()));
    if actifs.len() > STYLOS_MAX { return Err(Erreur::message(format!("{STYLOS_MAX} stylos au plus"))); }
    if actifs.iter().any(|s| s.traits.iter().any(|t| t.points.iter().any(|p| !p[0].is_finite() || !p[1].is_finite()))) {
        return Err(Erreur::Raison("Un objet a une taille ou une place qui n’est pas un nombre : corrigez-la ou retirez l’objet.".into(),
            "An object has a size or a position that is not a number: fix it or remove the object.".into()));
    }
    let Some(b) = boite_points(actifs.iter().flat_map(|s| s.traits.iter().flat_map(|t| t.points.iter()))) else { return Ok(Val::Nul) };
    let depart = [b.x0, b.y0];
    let plan: Vec<Plan> = actifs.iter().enumerate().map(|(i, s)| {
        let r = reglages(s.val, (!rf.champ("trajet").absent()).then_some(rt.trajet), (!rf.champ("z").absent()).then_some(rt.z));
        let mouvements = mouvements_de(s, &r, &rt, depart);
        let somme = |k: fn(&Mouvement) -> f64| mouvements.iter().fold(0.0, |x, m| x + k(m));
        let (longueur, duree) = (somme(|m| m.longueur), somme(|m| m.duree));
        // la pression n'est écrite que si le stylo en a une : un fichier sans Q marche comme avant (contrat §1.4)
        let p = s.val.champ("pression");
        let pression = (!p.absent() && p.texte() != Some("") && js::nombre(p).is_finite()).then(|| arrondi(borner(js::nombre(p), borne("pression"))));
        let profil_nom = s.val.champ("profilNom");
        let couleur = s.val.champ("couleur");
        Plan {
            f_trajet: arrondi(r.trajet * 60.0),
            f_z: arrondi(r.z * 60.0),
            nom: nom_propre(s.val.champ("nom"), i),
            profil_nom: if js::vrai(profil_nom) { nom_propre(profil_nom, i) } else { nom_propre(&Val::from(r.profil.as_str()), i) },
            couleur: svg::hex(&if couleur.absent() { String::new() } else { js::chaine(couleur) }, false).unwrap_or_else(|| "000000".into()),
            pression,
            mouvements,
            longueur,
            duree,
            r,
        }
    }).collect();
    let longueur = plan.iter().fold(0.0, |x, s| x + s.longueur);
    let duree = plan.iter().fold(0.0, |x, s| x + s.duree);
    let n = plan.len();
    if !(longueur > 0.0) { return Ok(Val::Nul); }
    // la séance entière : premier dessin, calage par le capteur (le réglage d'office de l'imprimante)
    let pour_temps: Vec<(Option<f64>, &[Mouvement])> = plan.iter().map(|s| (s.pression, s.mouvements.as_slice())).collect();
    let seance = temps::estimer(&b, &pour_temps, &temps::Options::default());
    let calages: Vec<f64> = seance.par_stylo.iter().map(|p| p.1).collect();
    let paysage = e.orientation.texte() == Some("paysage");
    let genere_par = if e.genere_par.indefini() { "OneDrop PrintForge".to_string() } else { js::chaine(e.genere_par) };
    let c = js::chiffres;
    let mut lignes = vec![
        "; od3d-stylo 1".to_string(),
        format!("; genere_par = {genere_par}"),
        "; feuille = A5".into(),
        format!("; feuille_mm = {} x {}", f2(FEUILLE_L), f2(FEUILLE_H)),
        format!("; orientation = {}", if paysage { "paysage" } else { "portrait" }),
        format!("; boite_mm = {} {} {} {}", f2(b.x0), f2(b.y0), f2(b.x1), f2(b.y1)),
        format!("; stylos = {n}"),
    ];
    for (i, s) in plan.iter().enumerate() {
        lignes.push(format!("; stylo_{} = {} ; {} ; {} ; vitesse {} ; levee {} ; appui {}", i + 1, s.nom, s.couleur, s.r.profil, c(s.r.vitesse), f2(s.r.levee), f2(s.r.appui)));
    }
    lignes.push(format!("; longueur_mm = {}", c(arrondi(longueur))));
    lignes.push(format!("; estimated printing time (normal mode) = {}", duree_slicer(seance.total)));
    lignes_reglages(&mut lignes, &rt, rf, &plan, marges(e.marges), &e.images);
    // les vignettes : des commentaires, après les stylos de l'en-tête (le firmware les lit d'abord) et avant le premier code
    if e.vignettes {
        let d: Vec<(&str, f64, &[Mouvement])> = plan.iter().map(|s| (s.couleur.as_str(), s.r.largeur, s.mouvements.as_slice())).collect();
        lignes.extend(vignette::blocs(&vignette::depuis_plan(paysage, &d)));
    }
    lignes.push("M862.3 P \"COREONE\"".into());
    lignes.push("M862.6 P\"OD3D Stylo\"".into());
    // ni M203 ni M201 : M2020 les met lui-même aux valeurs d'office et les remet à la fin (T187d) ; sur un firmware .48 à
    // .51, un M203 du fichier lèverait le plafond de 150 mm/s
    lignes.push(format!("M2020 V1 W{} H{} X{} Y{} I{} J{} P{n}", f2(FEUILLE_L), f2(FEUILLE_H), f2(b.x0), f2(b.y0), f2(b.x1), f2(b.y1)));
    // M73 : juste avant et juste après chaque M2021, et entre deux traits dès que la longueur tracée a avancé de 5 % ;
    // R : le tracé qui reste et les calages à venir, celui du M2021 qui suit compris
    let (mut fait, mut temps_fait, mut dernier) = (0.0f64, 0.0f64, 0.0f64);
    let mut a_venir = calages.iter().fold(0.0, |x, c| x + c);
    let pourcent = |fait: f64| arrondi(fait / longueur * 100.0);
    let progres = |lignes: &mut Vec<String>, dernier: &mut f64, fait: f64, temps_fait: f64, a_venir: f64| {
        *dernier = pourcent(fait);
        lignes.push(format!("M73 P{} R{}", c(*dernier), c(max(0.0, ((duree - temps_fait + a_venir) / 60.0 - 1e-9).ceil()))));
    };
    progres(&mut lignes, &mut dernier, fait, temps_fait, a_venir);
    for (i, s) in plan.iter().enumerate() {
        // X Y : le point du premier G0 qui suit, où la pointe se pose la première fois ; le firmware y touche la feuille
        // pour caler la hauteur. Un stylo sans trait gardé n'en a pas : calage dans la poche
        let q = s.pression.map_or(String::new(), |p| format!(" Q{}", c(p)));
        let xy0 = s.mouvements.first().map_or(String::new(), |m| format!(" X{} Y{}", f2(m.a[0]), f2(m.a[1])));
        lignes.push(format!("M2021 S{} P{n} N\"{}\" C\"{}\"{q}{xy0}", i + 1, s.nom, s.couleur));
        // l'accélération du stylo, juste après son M2021 : toujours écrite, le stylo d'avant a pu en avoir une autre
        let acc = c(s.r.acceleration);
        lignes.push(format!("M204 P{acc} T{acc}"));
        a_venir -= calages[i];
        progres(&mut lignes, &mut dernier, fait, temps_fait, a_venir);
        let mut f = 0.0;
        let mut ici = String::new();
        for (k, m) in s.mouvements.iter().enumerate() {
            temps_fait += m.duree;
            fait += m.longueur;
            if let Some(a) = m.attente {
                lignes.push(format!("G4 P{}", c(a)));
            } else if let Some(a) = m.acceleration.filter(|a| *a != 0.0 && !a.is_nan()) {
                lignes.push(format!("M204 P{} T{}", c(a), c(a)));
            } else if let Some(z) = m.z {
                lignes.push(format!("G1 Z{} F{}", f2(z), c(s.f_z)));
                f = s.f_z;
                if m.leve == Some(true) && k < s.mouvements.len() - 1 && pourcent(fait) >= dernier + 5.0 {
                    progres(&mut lignes, &mut dernier, fait, temps_fait, a_venir);
                }
            } else {
                let xy = format!("X{} Y{}", f2(m.a[0]), f2(m.a[1]));
                let fv = ou(m.vitesse.unwrap_or(s.r.vitesse), s.r.vitesse) * 60.0;
                if m.trace != Some(true) {
                    lignes.push(format!("G0 {xy} F{}", c(s.f_trajet)));
                    f = s.f_trajet;
                } else if xy != ici {
                    lignes.push(if f != fv { format!("G1 {xy} F{}", c(fv)) } else { format!("G1 {xy}") });
                    f = fv;
                }
                ici = xy;
            }
        }
        // un firmware sans T187 ne remet pas 1 500 mm/s² avant les calages du M2021 suivant : le rendre ici
        if i < n - 1 && s.r.acceleration != ACCELERATION { lignes.push(format!("M204 P{} T{}", c(ACCELERATION), c(ACCELERATION))); }
        progres(&mut lignes, &mut dernier, fait, temps_fait, a_venir);
    }
    // H1 (T187f) : des pas ont pu sauter sans choc détecté, la feuille suivante refait l'origine X/Y
    lignes.push(if rapide { "M2022 H1" } else { "M2022" }.into());
    let stylos: Vec<Val> = plan.iter().map(|s| {
        let mut v = Val::from(&s.r);
        v.poser("fTrajet", s.f_trajet);
        v.poser("fZ", s.f_z);
        v.poser("nom", s.nom.as_str());
        v.poser("profilNom", s.profil_nom.as_str());
        v.poser("couleur", s.couleur.as_str());
        v.poser("pression", s.pression);
        v.poser("mouvements", s.mouvements.iter().map(mouvement_val).collect::<Vec<_>>());
        v.poser("longueur", s.longueur);
        v.poser("duree", s.duree);
        v
    }).collect();
    let mut t = lignes.join("\n");
    t.push('\n');
    Ok(objet! { "texte" => t, "plan" => objet! { "boite" => b, "stylos" => stylos, "longueur" => longueur, "duree" => duree } })
}

/// StyloGeo.fichier({ orientation, genere_par, stylos, reglages, marges, images, vignettes })
pub fn fichier(entree: &Val) -> Res {
    let liste = entree.champ("stylos").elements();
    let stylos = liste.iter().map(|s| Stylo { val: s, traits: crate::types::traits(s.champ("traits")) }).collect();
    let images = entree.champ("images").elements().iter().map(|g| {
        if js::vrai(g.champ("valeurs")) {
            let v = g.champ("valeurs").elements().iter().map(|p| { let p = p.elements(); (p.first().map(js::chaine).unwrap_or_default(), p.get(1).cloned().unwrap_or(Val::Indefini)) }).collect();
            Image::Valeurs(js::chaine(g.champ("mode")), v)
        } else {
            let k = |k: &str| g.champ(k).clone();
            Image::Simple { mode: k("mode"), seuil: k("seuil"), lissage: k("lissage"), barbes: k("barbes"), ecart: js::nombre(g.champ("ecart")), angle: k("angleHachures") }
        }
    }).collect();
    let e = Entree {
        orientation: entree.champ("orientation"),
        genere_par: entree.champ("genere_par"),
        reglages: entree.champ("reglages"),
        marges: entree.champ("marges"),
        images,
        vignettes: entree.champ("vignettes").booleen() != Some(false),
    };
    ecrire(&e, stylos)
}

// Une ligne de commentaire par réglage utilisé, après les lignes du contrat : on sait avec quoi un tracé a été fait.
// Le firmware ne les lit pas (contrat §1.3 : il ne lit que les codes M).
fn lignes_reglages(lignes: &mut Vec<String>, rt: &Trace, rf: &Val, plan: &[Plan], m: [f64; 2], images: &[Image]) {
    let c = js::chiffres;
    let oui = |b: bool| if b { "oui" } else { "non" };
    let mut l = |nom: &str, v: &str| lignes.push(format!("; reglage_{nom} = {v}"));
    let profil = rf.champ("profilNom");
    l("profil_trace", &nom_propre(&if js::vrai(profil) { profil.clone() } else { Val::from(rt.allure.as_str()) }, 0));
    l("allure", &rt.allure);
    l("raccord", oui(rt.raccord));
    l("distance_raccord_pointes", &f2(rt.distance_raccord));
    l("trait_minimal_pointes", &f2(rt.trait_minimal));
    l("precision_mm", &f2(rt.precision));
    l("ordre", if rt.dessin { "dessin" } else { "plus_court_chemin" });
    l("marge_bords_mm", &f2(m[0]));
    l("marge_haut_mm", &f2(m[1]));
    for (i, s) in plan.iter().enumerate() {
        let mut p = |k: &str, v: &str| l(&format!("stylo_{}_{k}", i + 1), v);
        p("profil", &s.profil_nom);
        p("vitesse_mm_s", &c(s.r.vitesse));
        p("vitesse_stylo_leve_mm_s", &c(s.r.trajet));
        p("vitesse_pose_mm_s", &c(s.r.z));
        p("acceleration_mm_s2", &c(s.r.acceleration));
        p("levee_mm", &f2(s.r.levee));
        p("appui_mm", &f2(s.r.appui));
        p("attente_ms", &c(s.r.attente));
        p("largeur_pointe_mm", &f2(s.r.largeur));
        p("pression_g", &s.pression.map_or("celle_de_l_ecran".to_string(), c));
    }
    for (i, g) in images.iter().enumerate() {
        let mut p = |k: &str, v: &str| l(&format!("image_{}_{k}", i + 1), v);
        match g {
            Image::Valeurs(mode, valeurs) => {
                p("mode", mode);
                for (id, v) in valeurs { p(id, &v.booleen().map_or_else(|| js::chaine(v), |b| oui(b).to_string())); }
            }
            Image::Simple { mode, seuil, lissage, barbes, ecart, angle } => {
                p("mode", &js::chaine(mode));
                p("clair", &js::chaine(seuil));
                if mode.texte() == Some("hachures") {
                    p("hachures_ecart_mm", &f2(*ecart));
                    p("hachures_angle_deg", &js::chaine(angle));
                } else {
                    p("lissage", &if lissage.absent() { table("REGLAGES_TRACE", |r| js::chaine(r.champ("lissage"))) } else { js::chaine(lissage) });
                    if mode.texte() == Some("trait") { p("retirer_barbes", oui(barbes.booleen() != Some(false))); }
                }
            }
        }
    }
}

/* ---------- Feuille de test d'un stylo (P10) : 6 essais numérotés, un seul réglage change ---------- */
fn rapide(test: &str) -> bool {
    test == "vitesse" || test == "acceleration"
}
fn nombre_bandes(z: Boite) -> f64 {
    max(1.0, ((z.y1 - z.y0) / BANDE).floor())
}
/// Les bandes (0 : en haut) où un test peut aller : toutes, ou pour un essai rapide celles qui sont entières à y ≥ 85 mm.
pub fn bandes_permises(test: &str, z: Boite) -> Vec<f64> {
    let n = nombre_bandes(z);
    // une zone démesurée ne doit pas remplir la mémoire
    let n = if n.is_nan() { 0 } else { min(n, 10_000.0) as usize };
    (0..n).map(|k| k as f64).filter(|k| !rapide(test) || z.y1 - (k + 1.0) * BANDE >= Y_RAPIDE - 1e-9).collect()
}
// l'écart de deux essais, tiré de la valeur actuelle
fn pas(test: &str, v: f64) -> f64 {
    match test {
        "largeur" => max(0.05, arrondi(v * 4.0) / 20.0),
        "appui" => 0.05,
        "vitesse" => max(5.0, arrondi(v / 10.0) * 5.0),
        "levee" => 0.5,
        _ => max(0.5, arrondi(v * 0.4) / 2.0), // ecriture
    }
}
/// Les 6 valeurs d'un test, croissantes, autour de la valeur actuelle et dans les bornes du test (plafond : une borne haute
/// plus basse, celle de la place qu'a l'essai) ; celles du test s'il en a de fixes.
pub fn valeurs_test(test: &str, actuelle: f64, plafond: f64) -> Res<Vec<f64>> {
    let t = table("TESTS", |t| t.champ(test).clone());
    if t.indefini() { return Err(Erreur::message(format!("test inconnu : {test}"))); }
    if !t.champ("valeurs").indefini() { return Ok(t.champ("valeurs").nombres()); }
    let grain = js::nombre(t.champ("arrondi"));
    let arrondir = |x: f64| arrondi(x * grain) / grain;
    let bornes = t.champ("bornes").nombres();
    let a = bornes.first().copied().unwrap_or(f64::NAN);
    // tout sur la grille de l'arrondi (le pas en est un multiple) : six valeurs distinctes une fois arrondies
    let b = max(a + 5.0 / grain, min(bornes.get(1).copied().unwrap_or(f64::NAN), (plafond * grain).floor() / grain));
    let v = arrondir(borner(ou(actuelle, 0.0), [a, b]));
    let p = min(pas(test, v), ((b - a) / 5.0 * grain + 1e-9).floor() / grain);
    // k : la place de la valeur actuelle ; près d'une borne, plus près du bord
    let k = min(((v - a) / p + 1e-9).floor(), max(js::nombre(t.champ("rang")), 5.0 - ((b - v) / p + 1e-9).floor()));
    Ok((0..6).map(|i| arrondir(borner(v + (f64::from(i) - k) * p, [a, b]))).collect())
}
fn forme(chaine: &str, hauteur: f64) -> Res<crate::types::Forme> {
    texte::forme_texte(chaine, &objet! { "hauteur" => hauteur })
}
fn segment(a: Pt, b: Pt) -> Trait {
    Trait::new(vec![a, b], false)
}
/// Une feuille de test : (valeurs, traits, bandes). Les 6 essais dans la bande « bande » de la zone (0 : en haut), chacun
/// sous son numéro (écriture : en deux rangées ; vitesse : l'un sous l'autre) ; traits sur la feuille posée en portrait.
/// acceleration : celle du stylo, qui borne les vitesses essayées.
pub fn feuille_test(test: &str, actuelle: f64, bande: f64, zone: Boite, acceleration: f64) -> Res<(Vec<f64>, Vec<Trait>, f64)> {
    let lignes = test == "vitesse";
    let rangs = if test == "ecriture" { 2 } else if lignes { 6 } else { 1 };
    let cols: usize = if lignes { 1 } else { 6 / rangs };
    let cw = (zone.x1 - zone.x0) / cols as f64;
    let ch = (BANDE - 4.0) / rangs as f64;
    // l : la largeur d'un essai, sous son numéro ou à sa droite ; un mot n'en sort jamais (mot : sa largeur pour 1 mm de haut)
    let l = if lignes { cw - 2.0 * CHIFFRE_LIGNE } else if rangs == 1 { cw - 4.0 } else { cw - CHIFFRE - 1.5 };
    let mot = forme(MOT, 1.0)?.l;
    // un trait de vitesse part de l'arrêt et y revient : v²/a pour prendre et perdre sa vitesse, et CROISIERE mm à la garder
    let plafond = if test == "ecriture" { l / mot }
        else if lignes { (borner(ou(acceleration, ACCELERATION), borne("acceleration")) * max(0.0, l - CROISIERE)).sqrt() }
        else { f64::INFINITY };
    let valeurs = valeurs_test(test, actuelle, plafond)?;
    let bandes = nombre_bandes(zone);
    let k = borner(ou(arrondi(bande), 0.0), [0.0, bandes - 1.0]);
    let haut = zone.y1 - 2.0 - k * BANDE;
    if !bandes_permises(test, zone).contains(&k) {
        return Err(Erreur::message(format!("essai rapide sous y = {} mm (bande {})", js::chiffres(Y_RAPIDE), js::chiffres(k + 1.0))));
    }
    let mut traits: Vec<Trait> = Vec::new();
    let mut poser = |liste: Vec<Trait>, dx: f64, dy: f64, plus: &dyn Fn(&mut Trait)| {
        for mut t in liste {
            for p in &mut t.points { *p = [p[0] + dx, p[1] + dy]; }
            plus(&mut t);
            traits.push(t);
        }
    };
    let rien = |_: &mut Trait| {};
    for (i, &v) in valeurs.iter().enumerate() {
        let numero = (i + 1).to_string();
        if lignes {
            // le numéro à gauche, le trait jusqu'au bord droit de la zone
            let y = haut - (i as f64 + 0.5) * ch;
            poser(forme(&numero, CHIFFRE_LIGNE)?.traits, zone.x0 + CHIFFRE_LIGNE / 2.0, y, &rien);
            poser(vec![segment([0.0, 0.0], [l, 0.0])], zone.x1 - l, y, &|t| t.vitesse = Some(v));
            continue;
        }
        // l'essai part de g, centré en hauteur sur cy
        let x0 = zone.x0 + (i % cols) as f64 * cw;
        let num = forme(&numero, CHIFFRE)?.traits;
        let (mut g, mut cy) = (x0 + 2.0, haut - CHIFFRE - 14.0);
        if rangs == 1 {
            poser(num, x0 + cw / 2.0, haut - 1.0 - CHIFFRE / 2.0, &rien);
        } else {
            (g, cy) = (x0 + CHIFFRE + 0.5, haut - ((i / cols) as f64 + 0.5) * ch);
            poser(num, x0 + CHIFFRE * 0.4, cy, &rien);
        }
        match test {
            "largeur" => {
                let (c, x) = (min(14.0, l) / 2.0, g + l / 2.0);
                let carre: Vec<Pt> = vec![[x - c, cy - c], [x + c, cy - c], [x + c, cy + c], [x - c, cy + c], [x - c, cy - c]];
                // le plein de l'onglet à sa largeur (StyloOutils.remplir, par son nom : le module des outils)
                let plein = crate::appeler("outils.remplir", &[liste![Val::Paires(carre)], objet! { "remplissage" => "plein", "largeur" => v }])?;
                poser(crate::types::traits(&plein), 0.0, 0.0, &rien);
            }
            "ecriture" => {
                let f = forme(MOT, v)?;
                let w = f.l;
                poser(f.traits, g + w / 2.0, cy, &rien);
            }
            "acceleration" => {
                // un zigzag à angles vifs (29°) ; courbe 0 : pas de ralenti dans ses angles, il va à la vitesse du stylo
                let z = (0..9).map(|k| [f64::from(k) * l / 8.0, (if k % 2 != 0 { 1.0 } else { -1.0 }) * ZIGZAG / 2.0]).collect();
                poser(vec![Trait::new(z, false)], g, cy, &|t| { t.acceleration = Some(v); t.courbe = Some(0.0); });
            }
            "courbe" => {
                // une spirale de 2,5 tours, de 1,5 à 7 mm de rayon, un point tous les 0,3 mm environ
                let (r1, n) = (min(7.0, l / 2.0), 240);
                let s = (0..=n).map(|k| {
                    let (k, n) = (f64::from(k), f64::from(n));
                    let (a, r) = (5.0 * PI * k / n, 1.5 + (r1 - 1.5) * k / n);
                    [r * a.cos(), r * a.sin()]
                }).collect();
                poser(vec![Trait::new(s, false)], g + l / 2.0, cy, &|t| t.courbe = Some(v));
            }
            "attente" | "levee" => {
                // de petits traits de 8 mm : 3 (une pose chacun) ou 4 (une levée entre eux)
                let attente = test == "attente";
                let n = if attente { 3 } else { 4 };
                let e = min(4.0, l / f64::from(n));
                let petits = (0..n).map(|k| {
                    let x = (f64::from(k) - f64::from(n - 1) / 2.0) * e;
                    segment([x, -4.0], [x, 4.0])
                }).collect();
                poser(petits, g + l / 2.0, cy, &|t| if attente { t.attente = Some(v) } else { t.levee = Some(v) });
            }
            _ => {
                // appui : un trait, puis le mot en petit : 4 mm, ou moins si l'essai est plus étroit
                poser(vec![segment([0.0, 0.0], [l, 0.0])], g, cy + 5.0, &|t| t.appui = Some(v));
                poser(forme(MOT, min(4.0, l / mot))?.traits, g + l / 2.0, cy - 3.0, &|t| t.appui = Some(v));
            }
        }
    }
    Ok((valeurs, traits, bandes))
}
/// Les tests de chaque feuille du réglage complet, dans l'ordre, pour une zone de « bandes » bandes ; sans : des tests
/// laissés de côté (les essais rapides quand aucune bande n'est assez haute, N5).
pub fn feuilles_reglage(bandes: f64, sans: &[Val]) -> Vec<Vec<Val>> {
    table("REGLAGE", |r| {
        let n = max(1.0, min(4.0, ou(bandes.floor(), 1.0))) as usize;
        r.elements().iter().flat_map(|g| {
            let g: Vec<Val> = g.elements().iter().filter(|t| !sans.iter().any(|s| s.texte() == t.texte())).cloned().collect();
            g.chunks(n).map(<[Val]>::to_vec).collect::<Vec<_>>()
        }).collect()
    })
}
/// Une feuille du réglage complet : ses tests, un par bande depuis le haut.
pub fn feuille_reglage(tests: &[Val], actuelles: &Val, zone: Boite, acceleration: f64) -> Res {
    let bandes = nombre_bandes(zone);
    if tests.len() as f64 > bandes { return Err(Erreur::message(format!("{} tests pour {} bandes", tests.len(), js::chiffres(bandes)))); } // deux essais l'un sur l'autre
    let (mut faits, mut traits) = (Vec::new(), Vec::new());
    for (k, test) in tests.iter().enumerate() {
        let nom = js::chaine(test);
        let actuelle = actuelles.champ(&nom);
        let (valeurs, t, _) = feuille_test(&nom, js::nombre(actuelle), k as f64, zone, acceleration)?;
        faits.push(objet! { "test" => test.clone(), "actuelle" => actuelle.clone(), "valeurs" => valeurs });
        traits.extend(t);
    }
    Ok(objet! { "tests" => faits, "traits" => traits, "bandes" => bandes })
}

/* ---------- Composer : les objets de l'éditeur ---------- */
fn pareil(a: &Val, b: &Val) -> bool {
    match (a.nu(), b.nu()) {
        (Val::Num(a), Val::Num(b)) => a == b || (a.is_nan() && b.is_nan()),
        (Val::Texte(a), Val::Texte(b)) => a == b,
        _ => false,
    }
}
/// Tout le tracé de la feuille : entree (orientation, objets dans l'ordre des calques, attribution couleur → stylo, stylos…),
/// formes : id de l'objet → sa forme. Rend { resultat, coupe, trop } ; trop : plus de points que permis sur la feuille.
/// Un trait qui porte « couleur » prend o.attribution[couleur] (une image en plusieurs couleurs), sinon l'attribution du
/// projet (SVG), sinon o.stylo ; un stylo inconnu : le premier.
pub fn composer(entree: &Val, formes: &Val) -> Res {
    let (orientation, rf, mf) = (entree.champ("orientation"), entree.champ("reglages"), entree.champ("marges"));
    let paysage = orientation.texte() == Some("paysage");
    let (_, _, z) = geo::cadre(paysage, mf);
    let objets = entree.champ("objets").elements();
    let attribution = entree.champ("attribution");
    let stylos = entree.champ("stylos").elements();
    let ids: Vec<&Val> = stylos.iter().map(|s| s.champ("id")).collect();
    let forme_de = |id: &Val| match formes {
        Val::Carte(c) => c.iter().find(|(k, _)| pareil(k, id)).map(|(_, f)| f),
        _ => None,
    };
    let mut traits: Vec<Trait> = Vec::new();
    let mut points = 0usize;
    for o in objets.iter() {
        // une gomme efface les traits des objets placés sous elle, déjà posés
        if o.champ("type").texte() == Some("gomme") {
            if !js::vrai(o.champ("cache")) { points = outils::gommer_sous(&mut traits, o, entree.champ("stylos")); }
            continue;
        }
        let Some(f) = forme_de(o.champ("id")) else { continue };
        if js::vrai(o.champ("cache")) { continue; }
        let m = matrice_objet(o);
        let propre = o.champ("attribution");
        for t in f.champ("traits").elements().iter() {
            let t = Trait::from(t);
            let id = match t.couleur.as_deref() {
                None => o.champ("stylo"),
                Some(c) => [propre.champ(c), attribution.champ(c)].into_iter().find(|v| !v.absent()).unwrap_or(o.champ("stylo")),
            };
            let id = ids.iter().find(|i| pareil(i, id)).or(ids.first());
            points += t.points.len();
            let mut n = Trait::new(t.points.iter().map(|p| appliquer(&m, *p)).collect(), t.ferme);
            n.pose = t.pose;
            n.stylo = id.map(|i| js::nombre(i));
            traits.push(n);
        }
    }
    if points > geo::POINTS_MAX { return Ok(objet! { "resultat" => Val::Nul, "coupe" => false, "trop" => true }); }
    let (dedans, coupe) = geo::couper(&traits, z);
    if ids.is_empty() && !dedans.is_empty() { return Err(Erreur::message("aucun stylo")); }
    // une pose (pointillisme) : la plus petite marque que le fichier garde, un hexagone dont le tour fait le trait minimal
    // du stylo (0,05 mm au moins : un fichier sans longueur tracée serait vide)
    let minimal = reglages_trace(rf).trait_minimal;
    let pour: Vec<Stylo> = stylos.iter().map(|s| {
        let id = s.champ("id");
        let id_n = js::nombre(id);
        let meme = |x: Option<f64>| x.is_some_and(|x| x == id_n || (x.is_nan() && id_n.is_nan()));
        // deux stylos du même id : la taille des poses est celle du dernier
        let dernier = stylos.iter().rev().find(|x| pareil(x.champ("id"), id)).unwrap_or(s);
        let r = max(0.05, minimal * largeur_stylo(dernier)) / 5.9;
        let traits = dedans.iter().filter(|t| meme(t.stylo)).map(|x| {
            let pts: Vec<Pt> = x.points.iter().map(|q| vers_feuille(paysage, *q)).collect();
            if x.pose {
                let c = pts[0];
                Trait::new((0..7).map(|i| [c[0] + r * (f64::from(i) * PI / 3.0).cos(), c[1] + r * (f64::from(i) * PI / 3.0).sin()]).collect(), true)
            } else {
                Trait::new(pts, x.ferme)
            }
        }).collect();
        Stylo { val: s, traits }
    }).collect();
    // l'en-tête : les réglages de chaque image ; ceux d'un nouveau mode par leur id, ceux d'une image en couleurs par couche
    let mut images = Vec::new();
    for o in objets.iter().filter(|o| o.champ("type").texte() == Some("photo") && !js::vrai(o.champ("cache"))) {
        let Some(f) = forme_de(o.champ("id")) else { continue };
        let mode = if js::vrai(f.champ("mode")) { f.champ("mode") } else { o.champ("mode") };
        let def = mode.texte().filter(|m| !["trait", "contours", "hachures"].contains(m)).and_then(modes::reglages_de);
        images.push(if js::vrai(f.champ("couches")) {
            let v = f.champ("couches").elements().iter().map(|c| {
                let couleur = c.champ("couleur");
                let nom = format!("couleur_{}", if js::vrai(couleur) { js::chaine(couleur) } else { "objet".into() });
                let m = c.champ("mode");
                (nom, if js::vrai(m) { m.clone() } else { "ignoree".into() })
            }).collect();
            Image::Valeurs(js::chaine(mode), v)
        } else if let Some(def) = def {
            let v = def.into_iter().map(|(id, defaut)| { let x = o.champ(id); (id.to_string(), if x.absent() { defaut } else { x.clone() }) }).collect();
            Image::Valeurs(js::chaine(mode), v)
        } else {
            let k = |k: &str| o.champ(k).clone();
            let ou_trace = |k: &str, t: &str| if o.champ(k).absent() { table("REGLAGES_TRACE", |r| r.champ(t).clone()) } else { o.champ(k).clone() };
            Image::Simple { mode: mode.clone(), seuil: k("seuil"), lissage: k("lissage"), barbes: k("barbes"), ecart: js::nombre(&ou_trace("ecart", "hachuresEcart")), angle: ou_trace("angleHachures", "hachuresAngle") }
        });
    }
    let e = Entree { orientation, genere_par: entree.champ("genere_par"), reglages: rf, marges: mf, images, vignettes: entree.champ("vignettes").booleen() != Some(false) };
    Ok(objet! { "resultat" => ecrire(&e, pour)?, "coupe" => coupe, "trop" => false })
}

/* ---------- Projet (.pfstylo) ---------- */
/// Un projet relu : refusé ('format', 'version' ou 'contenu') s'il est d'un autre genre, d'une version plus récente, ou mal
/// formé. Un projet de version 1 (un seul plateau, ses champs à la racine) s'ouvre en un plateau. Rendu en version 2.
pub fn lire_projet(brut: &Val) -> Res {
    let refus = |m: &str| Erreur::message(m);
    let p = match brut.texte() {
        Some(t) => json::lire(t).ok_or_else(|| refus("format"))?,
        None => brut.clone(),
    };
    let version = p.champ("version").num().unwrap_or(f64::NAN);
    if p.champ("format").texte() != Some("pfstylo") || !version.is_finite() || version.fract() != 0.0 || version < 1.0 { return Err(refus("format")); }
    if version > PROJET_VERSION { return Err(refus("version")); }
    let objet_simple = |v: &Val| if v.est_objet() { v.clone() } else { objet! {} };
    let contenus = objet_simple(p.champ("contenus"));
    let plateaux: Val = if version == 1.0 {
        let k = |k: &str| p.champ(k).clone();
        liste![objet! { "id" => 1.0, "nom" => "", "orientation" => k("orientation"), "stylos" => k("stylos"), "trace" => k("trace"),
            "objets" => k("objets"), "attribution" => k("attribution"), "reglages" => k("reglages") }]
    } else {
        p.champ("plateaux").clone()
    };
    let nombre = |v: &Val| v.num().is_some_and(f64::is_finite);
    let est_texte = |v: &Val| v.texte().is_some();
    // lot A4 : forme (StyloFormes : son type), icone (StyloIcones : son id), 3d (son fichier dans les contenus)
    // lot A5 : remplissage, gomme, main (leur géométrie : StyloOutils.valide) ; o.miroir : { h, v } sur tout objet
    let ok_objet = |o: &Val| {
        let Some(genre) = o.champ("type").texte() else { return false };
        let miroir = o.champ("miroir");
        ["texte", "svg", "photo", "forme", "icone", "3d", "remplissage", "gomme", "main"].contains(&genre)
            && ["id", "x", "y", "echelle", "angle"].iter().all(|k| nombre(o.champ(k)))
            && o.champ("echelle").num().is_some_and(|e| e > 0.0)
            && (miroir.absent() || (miroir.est_objet() && !miroir.est_liste()))
            && match genre {
                "texte" => est_texte(o.champ("texte")),
                "forme" => est_texte(o.champ("forme")),
                "icone" => est_texte(o.champ("icone")),
                "remplissage" | "gomme" | "main" => outils::valide(o),
                _ => o.champ("contenu").texte().is_some_and(|c| {
                    let c = contenus.champ(c);
                    c.est_objet() || c.est_liste()
                }),
            }
    };
    let ok_stylo = |s: &Val| {
        let c = js::chaine(s.champ("couleur"));
        nombre(s.champ("id")) && est_texte(s.champ("nom")) && c.len() == 6 && c.bytes().all(|b| b.is_ascii_hexdigit())
    };
    let ok_plateau = |q: &Val| {
        let (o, s) = (q.champ("objets"), q.champ("stylos"));
        nombre(q.champ("id")) && o.est_liste() && o.elements().iter().all(ok_objet)
            && s.est_liste() && s.longueur() > 0 && s.longueur() <= STYLOS_MAX && s.elements().iter().all(ok_stylo)
    };
    let l = plateaux.elements();
    if !plateaux.est_liste() || l.is_empty() || l.len() > PLATEAUX_MAX || !l.iter().all(ok_plateau) { return Err(refus("contenu")); }
    // un objet, un plateau : deux fois le même numéro, et l'annulation ou le déplacement mélangeraient deux objets
    let uniques = |ids: Vec<f64>| {
        let n = ids.len();
        ids.into_iter().map(|i| (i + 0.0).to_bits()).collect::<std::collections::HashSet<_>>().len() == n
    };
    let ids: Vec<f64> = l.iter().flat_map(|q| q.champ("objets").elements().iter().map(|o| js::nombre(o.champ("id"))).collect::<Vec<_>>()).collect();
    if !uniques(ids) || !uniques(l.iter().map(|q| js::nombre(q.champ("id"))).collect()) { return Err(refus("contenu")); }
    let coupe = |v: &Val, n: usize| v.texte().map_or(String::new(), |t| js::debut(t, n).to_string());
    let rendus: Vec<Val> = l.iter().map(|q| {
        let a = q.champ("attribution");
        objet! { ..q, "nom" => coupe(q.champ("nom"), 60), "orientation" => if q.champ("orientation").texte() == Some("paysage") { "paysage" } else { "portrait" },
            "attribution" => if a.est_objet() || a.est_liste() { a.clone() } else { objet! {} } }
    }).collect();
    let choisi = p.champ("plateau");
    let plateau = if l.iter().any(|q| q.champ("id").num().is_some() && q.champ("id").num() == choisi.num()) { choisi.clone() } else { l[0].champ("id").clone() };
    let k = |k: &str| p.champ(k).clone();
    Ok(objet! { "format" => "pfstylo", "version" => PROJET_VERSION, "nom" => coupe(p.champ("nom"), 120), "marges" => k("marges"), "suivant" => k("suivant"),
        "reglages" => k("reglages"), "contenus" => contenus.clone(), "defauts" => objet_simple(p.champ("defauts")), "plateaux" => rendus, "plateau" => plateau })
}

/* ---------- Firmware ---------- */
// les trois nombres en tête de « 9.1.0+17830.OD3D.46 »
fn version_base(t: &str) -> Option<[f64; 3]> {
    let mut r = [0.0; 3];
    let mut reste = t;
    for (i, x) in r.iter_mut().enumerate() {
        if i > 0 { reste = reste.strip_prefix('.')?; }
        let n = reste.bytes().take_while(u8::is_ascii_digit).count();
        *x = reste.get(..n)?.parse().ok()?;
        reste = &reste[n..];
    }
    Some(r)
}
// /OD3D[._-]?(\d+)/i
fn numero_od3d(t: &str) -> Option<f64> {
    let t = t.to_ascii_uppercase();
    t.match_indices("OD3D").find_map(|(i, m)| {
        let r = &t[i + m.len()..];
        let r = r.strip_prefix(['.', '_', '-']).unwrap_or(r);
        let n = r.bytes().take_while(u8::is_ascii_digit).count();
        r[..n].parse().ok()
    })
}
/// Le firmware relié a-t-il le mode stylo ? None : oui ; « essai » : version d'essai, envoi permis avec un avertissement ;
/// « pas_od3d » ; « ancien ».
pub fn firmware_stylo(t: &str) -> Option<&'static str> {
    if !t.to_ascii_uppercase().contains("OD3D") { return Some("pas_od3d"); }
    let base = version_base(t).unwrap_or([0.0; 3]);
    for i in 0..3 {
        if base[i] != STYLO_FIRMWARE_MIN[i] {
            if base[i] < STYLO_FIRMWARE_MIN[i] { return Some("ancien"); }
            break;
        }
    }
    let Some(n) = numero_od3d(t) else { return Some("essai") };
    (!(n >= STYLO_FIRMWARE_MIN[3])).then_some("ancien")
}
/// Le firmware relié va-t-il au-delà de 150 mm/s (FIRMWARE_RAPIDE ou plus récent) ? None : on ne sait pas.
pub fn firmware_rapide(t: &str) -> Option<bool> {
    const MIN: [f64; 4] = [9.0, 1.0, 0.0, 52.0]; // FIRMWARE_RAPIDE
    if !t.to_ascii_uppercase().contains("OD3D") { return Some(false); }
    let base = version_base(t)?;
    let n = numero_od3d(t);
    for i in 0..3 {
        if base[i] != MIN[i] { return if base[i] < MIN[i] { Some(false) } else { n.map(|_| true) }; }
    }
    n.map(|n| n >= MIN[3])
}

/* ---------- Ce que la page appelle ---------- */
pub const FONCTIONS: &[&str] = &["reglages", "reglagesTrace", "profilTrace", "marges", "allure", "raccorder", "dureeSlicer", "fichier",
    "bandesPermises", "valeursTest", "feuilleTest", "feuillesReglage", "feuilleReglage", "composer", "lireProjet", "firmwareStylo", "firmwareRapide"];
pub fn constantes() -> Val {
    let mut c = TABLES.with(Val::clone);
    for (k, v) in [("STYLOS_MAX", STYLOS_MAX as f64), ("PRESSION", PRESSION), ("Z_MIN", Z_MIN), ("Z_MAX", Z_MAX), ("F_TRAJET", F_TRAJET), ("F_Z", F_Z),
        ("V_MAX", V_MAX), ("A_MAX", A_MAX), ("ACCELERATION", ACCELERATION), ("BANDE", BANDE), ("CROISIERE", CROISIERE), ("Y_RAPIDE", Y_RAPIDE),
        ("PROJET_VERSION", PROJET_VERSION), ("PLATEAUX_MAX", PLATEAUX_MAX as f64)] {
        c.poser(k, v);
    }
    c.poser("FIRMWARE_RAPIDE", FIRMWARE_RAPIDE);
    c
}
pub fn appeler(f: &str, a: &[Val]) -> Res {
    let n = |v: &Val, d: f64| if v.indefini() { d } else { js::nombre(v) };
    let chaine = |v: &Val| if js::vrai(v) { js::chaine(v) } else { String::new() };
    let zone = |v: &Val| if v.indefini() { ZONE } else { Boite::from(v) };
    Ok(match f {
        "reglages" => Val::from(&reglages(arg(a, 0), None, None)),
        "reglagesTrace" => reglages_trace(arg(a, 0)).into(),
        "profilTrace" => profil_trace(&js::chaine(arg(a, 0)))?,
        "marges" => {
            let [bords, haut] = marges(arg(a, 0));
            objet! { "bords" => bords, "haut" => haut }
        }
        "allure" => allure(&js::chaine(arg(a, 0)), arg(a, 1)),
        "raccorder" => raccorder(&crate::types::traits(arg(a, 0)), js::nombre(arg(a, 1))).into(),
        "dureeSlicer" => duree_slicer(js::nombre(arg(a, 0))).into(),
        "fichier" => fichier(arg(a, 0))?,
        "bandesPermises" => bandes_permises(arg(a, 0).texte().unwrap_or(""), zone(arg(a, 1))).into(),
        "valeursTest" => valeurs_test(arg(a, 0).texte().unwrap_or(""), js::nombre(arg(a, 1)), n(arg(a, 2), f64::INFINITY))?.into(),
        "feuilleTest" => {
            let o = arg(a, 2);
            let (valeurs, traits, bandes) = feuille_test(arg(a, 0).texte().unwrap_or(""), js::nombre(arg(a, 1)), n(o.champ("bande"), 0.0), zone(o.champ("zone")), n(o.champ("acceleration"), ACCELERATION))?;
            objet! { "valeurs" => valeurs, "traits" => traits, "bandes" => bandes }
        }
        "feuillesReglage" => feuilles_reglage(js::nombre(arg(a, 0)), &arg(a, 1).elements()).into_iter().map(Val::from).collect::<Vec<_>>().into(),
        "feuilleReglage" => {
            let o = arg(a, 2);
            feuille_reglage(&arg(a, 0).elements(), arg(a, 1), zone(o.champ("zone")), n(o.champ("acceleration"), ACCELERATION))?
        }
        "composer" => composer(arg(a, 0), arg(a, 1))?,
        "lireProjet" => lire_projet(arg(a, 0))?,
        "firmwareStylo" => firmware_stylo(&chaine(arg(a, 0))).into(),
        "firmwareRapide" => firmware_rapide(&chaine(arg(a, 0))).into(),
        _ => unreachable!(),
    })
}
