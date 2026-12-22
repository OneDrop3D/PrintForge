//! La liste des polices de l'onglet Stylo (StyloPolices), sauf ce qui demande le canevas de la page.
use crate::erreur::Res;
use crate::types::Forme;
use crate::valeur::Val;
use crate::{arg, formes, js, json, objet, texte};

thread_local! { static TABLE: Val = json::donnees(include_str!("donnees/polices.json")); }

/// Celle de StyloGeo.formeTexte ; un id inconnu ou absent : la police d'origine.
fn forme_texte(chaine: &Val, options: &Val) -> Res<Forme> {
    let vides = objet! {};
    texte::forme_texte(&js::chaine(chaine), if options.indefini() { &vides } else { options })
}
/// Le nom d'une police écrit dans cette police, pour le menu.
fn apercu(id: &Val, chaine: &Val, hauteur: &Val) -> Res<String> {
    let nom = if chaine.absent() {
        TABLE.with(|t| {
            let l = t.champ("LISTE").elements();
            let p = id.texte().and_then(|id| l.iter().find(|p| p.champ("id").texte() == Some(id))).or_else(|| l.first());
            p.and_then(|p| p.champ("nom").elements().first().cloned()).unwrap_or(Val::Indefini)
        })
    } else {
        chaine.clone()
    };
    let hauteur = if hauteur.indefini() { Val::Num(10.0) } else { hauteur.clone() };
    let f = forme_texte(&nom, &objet! { "police" => id.clone(), "hauteur" => hauteur })?;
    Ok(formes::svg(&f, 1.0))
}

/* ---------- Ce que la page appelle ---------- */
pub const FONCTIONS: &[&str] = &["formeTexte", "apercu"];
pub fn constantes() -> Val {
    TABLE.with(Val::clone)
}
pub fn appeler(f: &str, a: &[Val]) -> Res {
    Ok(match f {
        "formeTexte" => forme_texte(arg(a, 0), arg(a, 1))?.into(),
        "apercu" => apercu(arg(a, 0), arg(a, 1), arg(a, 2).champ("hauteur"))?.into(),
        _ => unreachable!(),
    })
}
