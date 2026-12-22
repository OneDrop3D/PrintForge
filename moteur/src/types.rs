//! Les objets que tous les modules se passent.
use crate::js;
use crate::objet;
use crate::valeur::{Pt, Val};
use std::rc::Rc;

/// Un trait : une ligne continue, stylo posé. Ce qu'il porte en plus vient d'un dessin (couleur, plein), d'une image
/// (pose, couleur) ou d'une feuille de test (ses réglages à lui) ; absent, il n'est pas rendu à la page.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Trait {
    pub points: Vec<Pt>,
    pub ferme: bool,
    pub couleur: Option<String>,
    pub plein: Option<bool>,
    pub pose: bool,
    pub reprise: bool,
    /// l'id du stylo qui le trace
    pub stylo: Option<f64>,
    pub appui: Option<f64>,
    pub vitesse: Option<f64>,
    pub acceleration: Option<f64>,
    pub courbe: Option<f64>,
    pub attente: Option<f64>,
    pub levee: Option<f64>,
}
impl Trait {
    pub fn new(points: Vec<Pt>, ferme: bool) -> Self {
        Trait { points, ferme, ..Default::default() }
    }
    /// `{ ...t, points }`
    pub fn avec_points(&self, points: Vec<Pt>) -> Self {
        Trait { points, ferme: self.ferme, couleur: self.couleur.clone(), ..*self }
    }
}
impl From<&Val> for Trait {
    fn from(v: &Val) -> Self {
        let n = |k: &str| { let c = v.champ(k); if c.absent() { None } else { Some(js::nombre(c)) } };
        Trait {
            points: v.champ("points").paires(),
            ferme: js::vrai(v.champ("ferme")),
            couleur: v.champ("couleur").texte().map(str::to_string),
            plein: v.champ("plein").booleen(),
            pose: js::vrai(v.champ("pose")),
            reprise: js::vrai(v.champ("reprise")),
            stylo: n("stylo"),
            appui: n("appui"),
            vitesse: n("vitesse"),
            acceleration: n("acceleration"),
            courbe: n("courbe"),
            attente: n("attente"),
            levee: n("levee"),
        }
    }
}
impl From<Trait> for Val {
    fn from(t: Trait) -> Val {
        let mut v = objet! { "points" => t.points, "ferme" => t.ferme };
        if let Some(c) = t.couleur { v.poser("couleur", c); }
        if let Some(p) = t.plein { v.poser("plein", p); }
        if t.pose { v.poser("pose", true); }
        if t.reprise { v.poser("reprise", true); }
        for (k, x) in [("stylo", t.stylo), ("appui", t.appui), ("vitesse", t.vitesse), ("acceleration", t.acceleration), ("courbe", t.courbe), ("attente", t.attente), ("levee", t.levee)] {
            if let Some(x) = x { v.poser(k, x); }
        }
        v
    }
}
pub fn traits(v: &Val) -> Vec<Trait> {
    v.elements().iter().map(Trait::from).collect()
}
impl From<Vec<Trait>> for Val {
    fn from(l: Vec<Trait>) -> Val {
        Val::Liste(l.into_iter().map(Val::from).collect())
    }
}

/// La boîte d'un tracé ; vide : x0 = +∞, x1 = −∞, comme dans la page.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Boite { pub x0: f64, pub y0: f64, pub x1: f64, pub y1: f64 }
impl From<Boite> for Val {
    fn from(b: Boite) -> Val { objet! { "x0" => b.x0, "y0" => b.y0, "x1" => b.x1, "y1" => b.y1 } }
}
impl From<&Val> for Boite {
    fn from(v: &Val) -> Boite {
        let n = |k| js::nombre(v.champ(k));
        Boite { x0: n("x0"), y0: n("y0"), x1: n("x1"), y1: n("y1") }
    }
}

/// Des traits et le cadre où ils tiennent (l × h, centré sur l'origine).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Forme { pub traits: Vec<Trait>, pub l: f64, pub h: f64 }
impl From<Forme> for Val {
    fn from(f: Forme) -> Val { objet! { "traits" => f.traits, "l" => f.l, "h" => f.h } }
}
impl From<&Val> for Forme {
    fn from(v: &Val) -> Forme { Forme { traits: traits(v.champ("traits")), l: js::nombre(v.champ("l")), h: js::nombre(v.champ("h")) } }
}

/// Une image en niveaux de gris (0 : noir). `encre` : ses tons sont des quantités d'encre, à ne pas étirer (CMJN).
#[derive(Clone, Debug, Default)]
pub struct Gris { pub w: usize, pub h: usize, pub gris: Rc<Vec<u8>>, pub encre: bool }
impl From<&Val> for Gris {
    fn from(v: &Val) -> Gris {
        let n = |k| js::nombre(v.champ(k)).max(0.0) as usize;
        Gris { w: n("w"), h: n("h"), gris: v.champ("gris").octets().cloned().unwrap_or_default(), encre: js::vrai(v.champ("encre")) }
    }
}

/// Un mouvement du fichier (le plan de StyloGeo.fichier) : un segment (a, trace), une pose ou une levée (z), une attente,
/// un changement d'accélération.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Mouvement {
    pub de: Pt,
    pub a: Pt,
    pub trace: Option<bool>,
    pub z: Option<f64>,
    pub leve: Option<bool>,
    pub attente: Option<f64>,
    pub acceleration: Option<f64>,
    pub vitesse: Option<f64>,
    pub reprise: bool,
    pub duree: f64,
    pub longueur: f64,
}
