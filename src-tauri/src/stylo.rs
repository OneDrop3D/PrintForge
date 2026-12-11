/* Tracé au stylo : le fichier est écrit par la page (ui/stylo-geo.js, contrat doc/od3d/STYLO.md du firmware) ; il
 * part ici sur la clé de l’imprimante, comme la musique, ou dans un fichier de cet ordinateur. */
use crate::imprimante::{nom_sur, resultat_envoi, Imprimante};
use serde_json::Value;
use std::ffi::OsString;
use tauri::AppHandle;

/// La première ligne de tout fichier stylo (contrat § 1.3).
const ENTETE: &str = "; od3d-stylo 1\n";

fn verifier(texte: &str) -> Result<(), String> {
    if texte.starts_with(ENTETE) {
        Ok(())
    } else {
        Err(tr!("Ce n’est pas un fichier de tracé au stylo.", "This is not a pen drawing file."))
    }
}

/// « Mon dessin » → « stylo-Mon_dessin.gcode » ; un nom vide est refusé.
fn nom_fichier(nom: &str) -> Result<String, String> {
    match nom.trim() {
        "" => Err(tr!("Nom de fichier invalide.", "Invalid file name.")),
        nom => Ok(nom_sur(&format!("stylo-{nom}"), "gcode")),
    }
}

/// Envoie le fichier stylo sur la clé de l’imprimante ; « imprimer » le lance aussitôt.
#[tauri::command(async)]
pub fn stylo_envoyer(app: AppHandle, nom: String, texte: String, imprimer: bool) -> Result<Value, String> {
    verifier(&texte)?;
    let nom = nom_fichier(&nom)?;
    let imprimante = Imprimante::reliee(&app)?;
    resultat_envoi(imprimante.deposer(&nom, texte.as_bytes(), texte.len() as u64, imprimer)?, &nom, imprimer)
}

/// Enregistre le fichier stylo à l’endroit choisi (extension .gcode ajoutée s’il le faut).
#[tauri::command(async)]
pub fn stylo_enregistrer(chemin: String, texte: String) -> Result<(), String> {
    verifier(&texte)?;
    let mut chemin = OsString::from(chemin);
    if !chemin.to_string_lossy().to_lowercase().ends_with(".gcode") {
        chemin.push(".gcode");
    }
    std::fs::write(&chemin, texte).map_err(|e| tr!("Enregistrement impossible : {e}", "Could not save: {e}"))
}

/// Un projet de l'onglet Stylo (.pfstylo, JSON écrit par la page) : enregistré à l'endroit choisi.
#[tauri::command(async)]
pub fn stylo_projet_enregistrer(chemin: String, texte: String) -> Result<(), String> {
    if !texte.starts_with("{\"format\":\"pfstylo\"") || texte.len() > 60_000_000 {
        return Err(tr!("Ce n’est pas un projet de tracé au stylo.", "This is not a pen drawing project."));
    }
    let mut chemin = OsString::from(chemin);
    if !chemin.to_string_lossy().to_lowercase().ends_with(".pfstylo") {
        chemin.push(".pfstylo");
    }
    std::fs::write(&chemin, texte).map_err(|e| tr!("Enregistrement impossible : {e}", "Could not save: {e}"))
}

#[cfg(test)]
mod tests {
    use super::{nom_fichier, stylo_enregistrer, stylo_projet_enregistrer, verifier};

    #[test]
    fn noms_et_entete() {
        assert_eq!(nom_fichier("Mon dessin (été)").unwrap(), "stylo-Mon_dessin___t__.gcode");
        assert!(nom_fichier("  ").is_err());
        assert!(verifier("; od3d-stylo 1\nM2020 V1\n").is_ok());
        assert!(verifier("G28\n; od3d-stylo 1\n").is_err());
    }

    #[test]
    fn enregistrement() {
        let dossier = std::env::temp_dir().join(format!("printforge-stylo-{}", std::process::id()));
        std::fs::create_dir_all(&dossier).unwrap();
        let texte = "; od3d-stylo 1\nM2022\n";
        stylo_enregistrer(dossier.join("carre").to_string_lossy().into(), texte.into()).unwrap();
        assert_eq!(std::fs::read_to_string(dossier.join("carre.gcode")).unwrap(), texte);
        assert!(stylo_enregistrer(dossier.join("x.gcode").to_string_lossy().into(), "G28\n".into()).is_err());
        let projet = r#"{"format":"pfstylo","version":1}"#;
        stylo_projet_enregistrer(dossier.join("feuille").to_string_lossy().into(), projet.into()).unwrap();
        assert_eq!(std::fs::read_to_string(dossier.join("feuille.pfstylo")).unwrap(), projet);
        assert!(stylo_projet_enregistrer(dossier.join("y").to_string_lossy().into(), "[]".into()).is_err());
        assert!(!dossier.join("x.gcode").exists());
        std::fs::remove_dir_all(&dossier).unwrap();
    }
}
