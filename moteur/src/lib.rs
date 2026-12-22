//! Le moteur de PrintForge : tout le calcul du stylo (dessins SVG, images, textes, modèles 3D, tracé, fichier) et des
//! thèmes, compilé en WebAssembly. La page (ui/moteur.js) l'appelle par le nom de ses fonctions, `module.fonction` ;
//! tests/ s'en sert de la même façon. Construire : moteur/construire.sh.
pub mod couleurs;
pub mod erreur;
pub mod fichier;
pub mod formes;
pub mod geo;
pub mod icones;
pub mod image;
pub mod js;
pub mod json;
pub mod modele3d;
pub mod modes;
pub mod outils;
pub mod polices;
pub mod svg;
pub mod temps;
pub mod texte;
pub mod theme;
pub mod types;
pub mod valeur;
pub mod vignette;

use erreur::{Erreur, Res};
use std::cell::RefCell;
use valeur::{Ecrivain, Lecteur, Val};

/// Un module : son nom, ses fonctions, ses constantes, et ce qui exécute une fonction.
pub struct Module {
    pub nom: &'static str,
    pub fonctions: &'static [&'static str],
    pub constantes: fn() -> Val,
    pub appeler: fn(&str, &[Val]) -> Res,
}
// deux entrées du même nom se complètent : la géométrie et les images sont ensemble dans StyloGeo
const MODULES: &[Module] = &[
    Module { nom: "geo", fonctions: geo::FONCTIONS, constantes: geo::constantes, appeler: geo::appeler },
    Module { nom: "geo", fonctions: image::FONCTIONS, constantes: || objet! {}, appeler: image::appeler },
    Module { nom: "modes", fonctions: modes::FONCTIONS, constantes: modes::constantes, appeler: modes::appeler },
    Module { nom: "couleurs", fonctions: couleurs::FONCTIONS, constantes: couleurs::constantes, appeler: couleurs::appeler },
    Module { nom: "temps", fonctions: temps::FONCTIONS, constantes: temps::constantes, appeler: temps::appeler },
    Module { nom: "geo", fonctions: fichier::FONCTIONS, constantes: fichier::constantes, appeler: fichier::appeler },
    Module { nom: "geo", fonctions: texte::FONCTIONS, constantes: texte::constantes, appeler: texte::appeler },
    Module { nom: "geo", fonctions: svg::FONCTIONS, constantes: svg::constantes, appeler: svg::appeler },
    Module { nom: "outils", fonctions: outils::FONCTIONS, constantes: outils::constantes, appeler: outils::appeler },
    Module { nom: "formes", fonctions: formes::FONCTIONS, constantes: formes::constantes, appeler: formes::appeler },
    Module { nom: "icones", fonctions: icones::FONCTIONS, constantes: icones::constantes, appeler: icones::appeler },
    Module { nom: "polices", fonctions: polices::FONCTIONS, constantes: polices::constantes, appeler: polices::appeler },
    Module { nom: "modele3d", fonctions: modele3d::FONCTIONS, constantes: modele3d::constantes, appeler: modele3d::appeler },
    Module { nom: "vignette", fonctions: vignette::FONCTIONS, constantes: vignette::constantes, appeler: vignette::appeler },
    Module { nom: "theme", fonctions: theme::FONCTIONS, constantes: theme::constantes, appeler: theme::appeler },
];

/// L'argument i (Indefini s'il manque).
pub fn arg(a: &[Val], i: usize) -> &Val {
    a.get(i).unwrap_or(&valeur::INDEFINI)
}

pub fn appeler(nom: &str, a: &[Val]) -> Res {
    if nom == "echo" {
        return Ok(arg(a, 0).clone());
    }
    if nom == "modules" {
        return Ok(Val::Liste(MODULES.iter().map(|m| objet! { "nom" => m.nom, "fonctions" => m.fonctions.iter().map(|f| Val::from(*f)).collect::<Vec<_>>(), "constantes" => (m.constantes)() }).collect()));
    }
    let (module, f) = nom.split_once('.').unwrap_or(("", nom));
    match MODULES.iter().find(|m| m.nom == module && m.fonctions.contains(&f)) {
        Some(m) => (m.appeler)(f, a),
        None => Err(Erreur::message(format!("moteur : {nom} n'existe pas"))),
    }
}

/* ---------- Pour WebAssembly : la mémoire partagée avec la page ---------- */
thread_local! {
    static SORTIE: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static PANIQUE: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}
fn place(n: usize) -> std::alloc::Layout {
    std::alloc::Layout::from_size_align(n.max(8), 8).expect("taille")
}
/// La place d'un message de n octets ; `appel` la rend.
#[no_mangle]
pub extern "C" fn allouer(n: usize) -> *mut u8 {
    std::panic::set_hook(Box::new(|p| PANIQUE.with(|s| *s.borrow_mut() = p.to_string().into_bytes())));
    // SAFETY: la taille n'est jamais nulle.
    unsafe { std::alloc::alloc(place(n)) }
}
/// Exécute le message écrit en p : [nom, arguments]. Rend l'adresse de la réponse : sa longueur (u32), son état (u32, 0 :
/// un résultat, 1 : un refus), la valeur. Elle reste là jusqu'à l'appel suivant.
/// # Safety
/// p vient d'`allouer(n)` et n'a servi qu'une fois.
#[no_mangle]
pub unsafe extern "C" fn appel(p: *mut u8, n: usize) -> *const u8 {
    let message = Lecteur::new(std::slice::from_raw_parts(p, n)).val();
    std::alloc::dealloc(p, place(n));
    let m = message.elements();
    let r = appeler(arg(&m, 0).texte().unwrap_or(""), &arg(&m, 1).elements());
    let mut e = Ecrivain::default();
    e.o.extend_from_slice(&[0; 8]);
    let etat = u32::from(r.is_err());
    e.val(&r.unwrap_or_else(Val::from));
    let l = e.o.len() as u32;
    e.o[..4].copy_from_slice(&l.to_le_bytes());
    e.o[4..8].copy_from_slice(&etat.to_le_bytes());
    SORTIE.with(|s| { *s.borrow_mut() = e.o; s.borrow().as_ptr() })
}
/// Rend la mémoire de la dernière réponse.
#[no_mangle]
pub extern "C" fn vider() {
    SORTIE.with(|s| *s.borrow_mut() = Vec::new());
}
#[no_mangle]
pub extern "C" fn oublier(id: u32) {
    valeur::oublier(id);
}
/// Le message du dernier arrêt imprévu, et sa longueur.
#[no_mangle]
pub extern "C" fn panique() -> *const u8 {
    PANIQUE.with(|s| s.borrow().as_ptr())
}
#[no_mangle]
pub extern "C" fn panique_longueur() -> usize {
    PANIQUE.with(|s| s.borrow().len())
}
