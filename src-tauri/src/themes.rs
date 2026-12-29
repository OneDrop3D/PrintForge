/* Les thèmes personnels de l’imprimante (contrat : doc/od3d/THEME_PERSO.md du firmware PrintForge OS) : la bibliothèque
 * de cet ordinateur, l’envoi par PrusaLink et l’écriture sur une clé USB. Les fichiers .od3t sont fabriqués et vérifiés
 * en entier par la page (ui/od3t.js) ; ici, leur en-tête est revérifié avant de quitter l’ordinateur. L’imprimante a le
 * dernier mot. */
use crate::firmware;
use crate::imprimante::{nom_sur, Imprimante};
use serde_json::{json, Value};
use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Manager};

/// Un fichier de thème : 400 Ko au plus (§ 2).
const MAX: usize = 409_600;
const API: &str = "/api/v1/od3d/themes";
/// Le dossier de la clé que l’imprimante lit (Réglages › Écran › Thème › Importer depuis la clé, § 4.4).
const DOSSIER_CLE: &str = "OD3D_THEMES";

/// La bibliothèque : pour chaque thème, `<id>.json` (nom, couleurs, sons, aperçu), `<id>.od3t` et `<id>.sources.json`
/// (les images d’origine et leur cadrage, pour le modifier), plus `categories.json`.
fn dossier(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("themes"))
}

/// Un identifiant de la bibliothèque (8 à 32 chiffres hexadécimaux minuscules) : jamais un chemin.
fn ident(id: &str) -> Result<&str, String> {
    if (8..=32).contains(&id.len()) && id.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c)) {
        Ok(id)
    } else {
        Err(tr!("Thème inconnu.", "Unknown theme."))
    }
}

/// CRC-32 de zlib (IEEE 802.3, réfléchi), la somme des fichiers .od3t.
fn crc32(octets: &[u8]) -> u32 {
    let mut c = !0u32;
    for &o in octets {
        c ^= o as u32;
        for _ in 0..8 {
            c = if c & 1 != 0 { (c >> 1) ^ 0xEDB8_8320 } else { c >> 1 };
        }
    }
    !c
}

/// L’en-tête d’un .od3t (§ 2.1) : taille, magie, version, taille annoncée et somme.
fn verifier(o: &[u8]) -> Result<(), String> {
    let u32_a = |i: usize| u32::from_le_bytes([o[i], o[i + 1], o[i + 2], o[i + 3]]);
    if (128..=MAX).contains(&o.len()) && &o[..5] == b"OD3T\x01" && u32_a(8) as usize == o.len() && u32_a(12) == crc32(&o[16..]) {
        Ok(())
    } else {
        Err(tr!("Fichier de thème abîmé : ouvrez le thème et enregistrez-le à nouveau.", "Damaged theme file: open the theme and save it again."))
    }
}

/// Écrit à côté puis renomme : jamais de fichier à moitié écrit dans la bibliothèque.
fn ecrire(chemin: &Path, octets: &[u8]) -> Result<(), String> {
    let mut partiel = OsString::from(chemin);
    partiel.push(".part");
    fs::write(&partiel, octets).and_then(|_| fs::rename(&partiel, chemin)).map_err(|e| {
        let _ = fs::remove_file(&partiel);
        tr!("Thème impossible à enregistrer : {e}", "Could not save the theme: {e}")
    })
}

fn lire_bibliotheque(d: &Path) -> Value {
    let lire_json = |p: PathBuf| fs::read_to_string(p).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok());
    let mut themes = vec![];
    for e in fs::read_dir(d).into_iter().flatten().flatten() {
        let nom = e.file_name().to_string_lossy().into_owned();
        // categories.json et les .sources.json n’ont pas un identifiant pour nom
        let Some(id) = nom.strip_suffix(".json").filter(|id| ident(id).is_ok()) else { continue };
        if let Some(t) = lire_json(e.path()).filter(|t| t.is_object() && d.join(format!("{id}.od3t")).exists()) {
            themes.push(t);
        }
    }
    let categories = lire_json(d.join("categories.json")).filter(Value::is_array).unwrap_or_else(|| json!([]));
    json!({ "themes": themes, "categories": categories })
}

fn enregistrer(d: &Path, id: &str, meta: &Value, sources: &Value, od3t: &[u8]) -> Result<(), String> {
    ident(id)?;
    verifier(od3t)?;
    if !meta.is_object() {
        return Err(tr!("Thème incomplet.", "Incomplete theme."));
    }
    fs::create_dir_all(d).map_err(|e| tr!("Thème impossible à enregistrer : {e}", "Could not save the theme: {e}"))?;
    ecrire(&d.join(format!("{id}.od3t")), od3t)?;
    // null : les images d’origine ne changent pas (nouveau nom, nouvelle catégorie)
    if !sources.is_null() {
        ecrire(&d.join(format!("{id}.sources.json")), sources.to_string().as_bytes())?;
    }
    let mut meta = meta.clone();
    meta["id"] = json!(id);
    // en dernier : le thème n’apparaît dans la liste que complet
    ecrire(&d.join(format!("{id}.json")), meta.to_string().as_bytes())
}

fn fichier(d: &Path, id: &str) -> Result<Vec<u8>, String> {
    let chemin = d.join(format!("{}.od3t", ident(id)?));
    if fs::metadata(&chemin).map_err(|_| tr!("Thème introuvable.", "Theme not found."))?.len() > MAX as u64 {
        return Err(tr!("Fichier de thème trop gros.", "Theme file too big."));
    }
    let octets = fs::read(&chemin).map_err(|e| tr!("Thème illisible : {e}", "Unreadable theme: {e}"))?;
    verifier(&octets)?;
    Ok(octets)
}

fn supprimer(d: &Path, id: &str) -> Result<(), String> {
    ident(id)?;
    // la fiche d’abord : un thème à moitié retiré n’apparaît plus
    for fin in ["json", "od3t", "sources.json"] {
        let _ = fs::remove_file(d.join(format!("{id}.{fin}")));
    }
    Ok(())
}

#[tauri::command(async)]
pub fn themes_bibliotheque(app: AppHandle) -> Result<Value, String> {
    Ok(lire_bibliotheque(&dossier(&app)?))
}

#[tauri::command(async)]
pub fn theme_enregistrer(app: AppHandle, id: String, meta: Value, sources: Value, od3t: Vec<u8>) -> Result<(), String> {
    enregistrer(&dossier(&app)?, &id, &meta, &sources, &od3t)
}

#[tauri::command(async)]
pub fn theme_sources(app: AppHandle, id: String) -> Result<Value, String> {
    let chemin = dossier(&app)?.join(format!("{}.sources.json", ident(&id)?));
    Ok(fs::read_to_string(chemin).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_else(|| json!({})))
}

#[tauri::command(async)]
pub fn theme_fichier(app: AppHandle, id: String) -> Result<Vec<u8>, String> {
    fichier(&dossier(&app)?, &id)
}

#[tauri::command(async)]
pub fn theme_supprimer(app: AppHandle, id: String) -> Result<(), String> {
    supprimer(&dossier(&app)?, &id)
}

#[tauri::command(async)]
pub fn themes_categories(app: AppHandle, categories: Vec<String>) -> Result<(), String> {
    let d = dossier(&app)?;
    fs::create_dir_all(&d).map_err(|e| tr!("Catégories impossibles à enregistrer : {e}", "Could not save the categories: {e}"))?;
    ecrire(&d.join("categories.json"), json!(categories).to_string().as_bytes())
}

/// Le fichier .od3t d’un thème, à l’endroit choisi par l’utilisateur.
#[tauri::command(async)]
pub fn theme_exporter(app: AppHandle, id: String, chemin: String) -> Result<(), String> {
    let octets = fichier(&dossier(&app)?, &id)?;
    if let Some(r) = crate::ecrire_adresse(&app, &chemin, &octets) {
        return r; // Android : l'adresse content:// du sélecteur du système
    }
    let mut chemin = OsString::from(chemin);
    if !chemin.to_string_lossy().to_lowercase().ends_with(".od3t") {
        chemin.push(".od3t");
    }
    fs::write(&chemin, octets).map_err(|e| tr!("Export impossible : {e}", "Export failed: {e}"))
}

/// Le « message » d’une réponse de l’imprimante (JSON avec `Accept: application/json`, sinon le texte).
fn message(corps: &str) -> String {
    serde_json::from_str::<Value>(corps).ok().and_then(|v| v["message"].as_str().map(String::from)).unwrap_or_else(|| corps.trim().to_string())
}

/// Les refus de l’imprimante (§ 5), en phrase claire. 404 ou 405 sans code : un firmware qui ne connaît pas les thèmes.
fn refus(code: u16, corps: &str) -> String {
    let m = message(corps);
    let est = |codes: &[&str]| codes.iter().any(|c| m.contains(c));
    if est(&["not_found"]) {
        tr!("Ce thème n’est plus sur l’imprimante.", "This theme is no longer on the printer.")
    } else if est(&["low_contrast_image"]) {
        tr!(
            "L’imprimante refuse l’image de fond : le texte de l’accueil n’y serait pas lisible. Ouvrez le thème et enregistrez-le à nouveau.",
            "The printer refuses the background image: the home screen text would not be readable on it. Open the theme and save it again."
        )
    } else if est(&["low_contrast"]) {
        tr!(
            "L’imprimante refuse ces couleurs : le texte ne serait pas assez lisible (4,5:1 au moins). Ouvrez le thème et cliquez sur « Corriger les couleurs ».",
            "The printer refuses these colours: the text would not be readable enough (4.5:1 at least). Open the theme and click “Fix the colours”."
        )
    } else if est(&["bad_colors"]) {
        tr!(
            "L’imprimante refuse ces couleurs : le fond, les cartes et la barre d’onglets sont trop proches. Ouvrez le thème et cliquez sur « Corriger les couleurs ».",
            "The printer refuses these colours: the background, cards and tab bar are too close. Open the theme and click “Fix the colours”."
        )
    } else if est(&["too_big"]) || code == 413 {
        tr!("Thème trop lourd pour l’imprimante (400 Ko au plus) : choisissez une image plus simple.", "Theme too heavy for the printer (400 KB at most): choose a simpler image.")
    } else if est(&["truncated"]) {
        tr!("L’envoi a été coupé avant la fin : rien n’a été rangé. Réessayez.", "The upload was cut off before the end: nothing was stored. Try again.")
    } else if est(&["bad_crc"]) {
        tr!("Le thème est arrivé abîmé sur l’imprimante : réessayez.", "The theme arrived damaged on the printer: try again.")
    } else if est(&["too_small", "bad_magic", "bad_version", "bad_size", "bad_layout"]) {
        tr!(
            "L’imprimante ne reconnaît pas ce fichier de thème ({m}) : mettez PrintForge et le firmware PrintForge OS à jour.",
            "The printer does not recognise this theme file ({m}): update PrintForge and the PrintForge OS firmware."
        )
    } else if est(&["bad_name", "bad_category"]) {
        tr!("L’imprimante refuse le nom ou la catégorie du thème : retirez les caractères spéciaux.", "The printer refuses the theme’s name or category: remove the special characters.")
    } else if est(&["bad_art", "bad_tile", "bad_boot"]) {
        tr!("L’imprimante refuse une image du thème ({m}) : ouvrez le thème et enregistrez-le à nouveau.", "The printer refuses one of the theme’s images ({m}): open the theme and save it again.")
    } else if est(&["bad_sounds"]) {
        tr!("L’imprimante refuse les sons du thème : trop de notes, ou trop longues.", "The printer refuses the theme’s sounds: too many notes, or too long.")
    } else if est(&["full_count"]) {
        tr!("L’imprimante a déjà 32 thèmes : retirez-en un avant d’en envoyer un autre.", "The printer already has 32 themes: remove one before sending another.")
    } else if est(&["full_space", "no_space"]) || code == 507 {
        tr!("Plus de place pour les thèmes sur l’imprimante (2 Mo) : retirez-en un, ou choisissez des images plus simples.", "No more room for themes on the printer (2 MB): remove one, or choose simpler images.")
    } else if est(&["busy"]) || code == 409 {
        tr!("L’imprimante range un autre thème : réessayez dans quelques secondes.", "The printer is storing another theme: try again in a few seconds.")
    } else if est(&["write_failed", "read_failed"]) || code == 500 {
        tr!(
            "L’imprimante n’a pas pu écrire le thème dans sa mémoire : réessayez ; si cela continue, redémarrez-la.",
            "The printer could not write the theme to its memory: try again; if it goes on, restart it."
        )
    } else if code == 404 || code == 405 {
        tr!(
            "Le firmware de l’imprimante ne connaît pas encore les thèmes personnels : installez la dernière version PrintForge OS (onglet Firmware).",
            "The printer’s firmware does not know custom themes yet: install the latest PrintForge OS version (Firmware tab)."
        )
    } else {
        tr!("L’imprimante a refusé (code {code}).", "The printer refused (code {code}).")
    }
}

/// Les thèmes rangés sur l’imprimante et sa place libre (§ 4.1).
#[tauri::command(async)]
pub fn themes_imprimante(app: AppHandle) -> Result<Value, String> {
    match Imprimante::reliee(&app)?.requete("GET", API, &[("Accept", "application/json")], (), Duration::from_secs(10))? {
        (200, corps) => serde_json::from_str::<Value>(&corps)
            .ok()
            .filter(|v| v["themes"].is_array())
            .ok_or_else(|| tr!("Réponse illisible de l’imprimante.", "Unreadable answer from the printer.")),
        (code, corps) => Err(refus(code, &corps)),
    }
}

/// Envoie un thème de la bibliothèque (§ 4.2) : un thème de même nom et même catégorie est remplacé à sa place.
#[tauri::command(async)]
pub fn theme_envoyer(app: AppHandle, id: String) -> Result<Value, String> {
    let octets = fichier(&dossier(&app)?, &id)?;
    let entetes = [("Content-Type", "application/octet-stream"), ("Accept", "application/json")];
    // l’imprimante vérifie tout puis range en flash externe : quelques secondes pour 400 Ko
    match Imprimante::reliee(&app)?.requete("PUT", API, &entetes, &octets[..], Duration::from_secs(60))? {
        (201, corps) => Ok(json!({ "id": message(&corps) })),
        (code, corps) => Err(refus(code, &corps)),
    }
}

/// Retire un thème de l’imprimante (§ 4.3), par son identifiant sur l’imprimante.
#[tauri::command(async)]
pub fn theme_retirer(app: AppHandle, id_imprimante: String) -> Result<(), String> {
    let chemin = format!("{API}/{}", ident(&id_imprimante)?);
    match Imprimante::reliee(&app)?.requete("DELETE", &chemin, &[("Accept", "application/json")], (), Duration::from_secs(10))? {
        (200 | 204, _) => Ok(()),
        (code, corps) => Err(refus(code, &corps)),
    }
}

/// Le nom d’un thème sur la clé : celui de son en-tête, en ASCII, suivi de son identifiant (l’imprimante lit le nom
/// dans l’en-tête : celui du fichier ne compte pas).
fn nom_sur_cle(octets: &[u8], id: &str) -> String {
    let nom = String::from_utf8_lossy(&octets[16..48]);
    nom_sur(&format!("{}-{id}", nom.split('\0').next().unwrap_or("")), "od3t")
}

fn copier_sur_cle(bibliotheque: &Path, cle: &Path, ids: &[String]) -> Result<usize, String> {
    let cible = cle.join(DOSSIER_CLE);
    fs::create_dir_all(&cible).map_err(|e| tr!("Écriture sur la clé impossible : {e}", "Could not write to the USB drive: {e}"))?;
    let dossier = cible.to_string_lossy();
    for id in ids {
        let octets = fichier(bibliotheque, id)?;
        firmware::ecrire_sur_cle(&dossier, &nom_sur_cle(&octets, id), &octets)?;
    }
    // l’imprimante n’en montre que 11 (§ 6) : la page le dit s’il y en a plus
    Ok(fs::read_dir(&cible).into_iter().flatten().flatten().filter(|e| e.file_name().to_string_lossy().to_lowercase().ends_with(".od3t")).count())
}

/// Les thèmes choisis dans le dossier OD3D_THEMES de la clé, puis la clé éjectée.
#[tauri::command(async)]
pub fn themes_cle(app: AppHandle, cle: String, ids: Vec<String>) -> Result<Value, String> {
    firmware::cle_lisible(&cle)?;
    let total = copier_sur_cle(&dossier(&app)?, Path::new(&cle), &ids)?;
    Ok(json!({ "ecrits": ids.len(), "total": total, "ejectee": firmware::ejecter(&cle) }))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Un thème sans image ni son, aux couleurs de nos écuries, tel que ui/od3t.js le fabrique.
    fn theme(nom: &str) -> Vec<u8> {
        let mut o = vec![0u8; 128];
        o[..5].copy_from_slice(b"OD3T\x01");
        o[6] = 128;
        o[8] = 128;
        o[16..16 + nom.len()].copy_from_slice(nom.as_bytes());
        o[72..87].copy_from_slice(&[0xFF, 0x57, 0x64, 0x16, 0x17, 0x1B, 0x06, 0x07, 0x08, 0x29, 0x2B, 0x2F, 0x09, 0x0A, 0x0B]);
        let crc = crc32(&o[16..]);
        o[12..16].copy_from_slice(&crc.to_le_bytes());
        o
    }

    fn temporaire(nom: &str) -> PathBuf {
        // préfixe à part : les tests de firmware.rs, lancés en même temps, ont leur propre « printforge-cle-… »
        let d = std::env::temp_dir().join(format!("printforge-themes-{nom}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        d
    }

    #[test]
    fn somme_de_zlib() {
        assert_eq!(crc32(b"123456789"), 0xCBF4_3926);
        assert!(verifier(&theme("Essai")).is_ok());
    }

    #[test]
    fn fichier_abime_refuse() {
        let bon = theme("Essai");
        let mut abime = bon.clone();
        abime[40] ^= 1;
        assert!(verifier(&abime).is_err(), "somme fausse");
        assert!(verifier(&bon[..127]).is_err(), "trop court");
        let mut version = bon.clone();
        version[4] = 2;
        assert!(verifier(&version).is_err(), "autre version");
        let mut taille = bon.clone();
        taille[8] = 129;
        assert!(verifier(&taille).is_err(), "taille annoncée fausse");
        assert!(verifier(&vec![0u8; MAX + 1]).is_err(), "plus de 400 Ko");
    }

    #[test]
    fn identifiants_jamais_des_chemins() {
        assert!(ident("0a1b2c3d").is_ok());
        for faux in ["../../etc", "0A1B2C3D", "abc", "0a1b2c3d/x", "0a1b2c3d.json", ""] {
            assert!(ident(faux).is_err(), "{faux}");
        }
    }

    #[test]
    fn bibliotheque_dans_un_dossier() {
        let d = temporaire("themes");
        let meta = json!({ "nom": "Essai", "categorie": "Paysages" });
        enregistrer(&d, "0a1b2c3d", &meta, &json!({ "fond": null }), &theme("Essai")).unwrap();
        fs::write(d.join("categories.json"), r#"["Paysages","Vide"]"#).unwrap();
        // un .json sans son .od3t, et un fichier étranger : ignorés
        fs::write(d.join("ffffffff.json"), "{}").unwrap();
        fs::write(d.join("notes.json"), "{}").unwrap();
        let b = lire_bibliotheque(&d);
        assert_eq!(b["themes"].as_array().unwrap().len(), 1);
        assert_eq!(b["themes"][0]["id"], "0a1b2c3d");
        assert_eq!(b["categories"], json!(["Paysages", "Vide"]));
        assert_eq!(fichier(&d, "0a1b2c3d").unwrap(), theme("Essai"));
        // sources null : celles d’avant restent
        enregistrer(&d, "0a1b2c3d", &meta, &Value::Null, &theme("Autre")).unwrap();
        assert_eq!(fs::read_to_string(d.join("0a1b2c3d.sources.json")).unwrap(), r#"{"fond":null}"#);
        assert!(enregistrer(&d, "0a1b2c3d", &meta, &Value::Null, &theme("Autre")[..100]).is_err(), "fichier abîmé refusé");
        assert!(!d.join("0a1b2c3d.od3t.part").exists());
        supprimer(&d, "0a1b2c3d").unwrap();
        assert_eq!(lire_bibliotheque(&d)["themes"], json!([]));
        assert!(fichier(&d, "0a1b2c3d").is_err());
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn copie_dans_le_dossier_de_la_cle() {
        let (d, cle) = (temporaire("biblio"), temporaire("cle"));
        enregistrer(&d, "0a1b2c3d", &json!({}), &Value::Null, &theme("Été rouge")).unwrap();
        fs::create_dir_all(&cle).unwrap();
        assert_eq!(copier_sur_cle(&d, &cle, &["0a1b2c3d".into()]).unwrap(), 1);
        assert_eq!(fs::read(cle.join("OD3D_THEMES/_t__rouge-0a1b2c3d.od3t")).unwrap(), theme("Été rouge"));
        assert!(copier_sur_cle(&d, &cle, &["../x".into()]).is_err());
        fs::remove_dir_all(&d).unwrap();
        fs::remove_dir_all(&cle).unwrap();
    }

    #[test]
    fn refus_en_clair() {
        let j = |m: &str| format!(r#"{{"title":"422: Unprocessable Entity","message":"{m}"}}"#);
        assert!(refus(422, &j("low_contrast")).contains("Corriger les couleurs"));
        assert!(refus(422, &j("low_contrast_image")).contains("image de fond"));
        assert!(refus(422, &j("bad_colors")).contains("trop proches"));
        assert!(refus(507, &j("full_count")).contains("32 thèmes"));
        assert!(refus(507, &j("full_space")).contains("2 Mo"));
        assert!(refus(409, "busy").contains("réessayez dans quelques secondes"));
        assert!(refus(404, &j("not_found")).contains("n’est plus"));
        assert!(refus(400, &j("truncated")).contains("coupé"));
        assert!(refus(422, &j("bad_version")).contains("bad_version"));
        // un firmware qui ne connaît pas ces points répond 404 sans code
        assert!(refus(404, r#"{"title":"404: Not Found","message":"Not Found"}"#).contains("ne connaît pas encore"));
        assert!(refus(405, "").contains("ne connaît pas encore"));
        assert_eq!(message(r#"{"title":"201: Created","message":"19cc98a3"}"#), "19cc98a3");
    }
}
