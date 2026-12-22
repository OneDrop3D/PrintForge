//! Les refus du moteur, rendus à la page sous leur classe JavaScript (ui/moteur.js).
use crate::objet;
use crate::valeur::Val;

#[derive(Clone, Debug, PartialEq)]
pub enum Erreur {
    /// StyloGeo.Limite : la clé de LIMITES atteinte
    Limite(&'static str),
    /// Stylo3D.Erreur : la raison, en français et en anglais
    Raison(String, String),
    /// OD3T.Refus : son code et son message
    Refus(String, String),
    /// new Error(message)
    Message(String),
}
impl Erreur {
    pub fn message(m: impl Into<String>) -> Self { Erreur::Message(m.into()) }
    pub fn refus(code: impl Into<String>, m: impl Into<String>) -> Self { Erreur::Refus(code.into(), m.into()) }
}
impl From<Erreur> for Val {
    fn from(e: Erreur) -> Val {
        match e {
            Erreur::Limite(l) => objet! { "genre" => "limite", "limite" => l },
            Erreur::Raison(fr, en) => objet! { "genre" => "raison", "fr" => fr, "en" => en },
            Erreur::Refus(c, m) => objet! { "genre" => "refus", "code" => c, "message" => m },
            Erreur::Message(m) => objet! { "genre" => "message", "message" => m },
        }
    }
}
pub type Res<T = Val> = Result<T, Erreur>;
