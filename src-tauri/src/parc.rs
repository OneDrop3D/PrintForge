/* Le parc : une ou plusieurs imprimantes, leur nom, leur groupe et ce que chacune possède (modèle, porte-bobine, filtre).
 * imprimantes.json garde cette liste et l’imprimante choisie. L’adresse et la clé restent ailleurs, un fichier par
 * imprimante, tenu par imprimante.rs : imprimante.json pour la première (celui des versions d’avant, repris tel quel),
 * imprimante-<id>.json pour les autres. Il y a toujours au moins une imprimante, reliée ou non. */
use crate::imprimante::{coffre, compte, ecrire_config, lire_config, oublier, verrou};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

const MODELES: [&str; 5] = ["one", "plus", "gen2", "l", "lplus"];
const PIECES: [&str; 5] = ["essuie", "courroies", "joints", "capot", "aeration"];
/// Lire, changer, écrire la liste : une commande à la fois.
static LISTE: Mutex<()> = Mutex::new(());

pub fn dossier(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_config_dir().map_err(|e| e.to_string())
}

fn inconnue() -> String {
    tr!("Cette imprimante n’est plus dans la liste.", "This printer is no longer in the list.")
}

/// Le fichier d’une imprimante ; un identifiant est un nombre, jamais un chemin.
pub fn fichier(dossier: &Path, id: &str) -> Result<PathBuf, String> {
    match id {
        "1" => Ok(dossier.join("imprimante.json")),
        _ if (1..=6).contains(&id.len()) && !id.starts_with('0') && id.bytes().all(|c| c.is_ascii_digit()) => Ok(dossier.join(format!("imprimante-{id}.json"))),
        _ => Err(inconnue()),
    }
}

pub fn chemin_config(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    fichier(&dossier(app)?, id)
}

fn numero(v: &Value) -> u32 {
    v["id"].as_str().and_then(|i| i.parse().ok()).unwrap_or(0)
}

/// La liste gardée, réparée : une imprimante dont le fichier existe y est toujours (imprimantes.json absent ou abîmé : celle
/// des versions d’avant, et les autres), et l’imprimante choisie en fait partie.
fn lire(dossier: &Path) -> Value {
    let v = lire_config(&dossier.join("imprimantes.json"));
    let mut liste: Vec<Value> = vec![];
    let gardees = v["liste"].as_array().cloned().unwrap_or_default();
    for f in gardees.into_iter().filter(|f| f["id"].as_str().is_some_and(|i| fichier(dossier, i).is_ok())) {
        if !liste.iter().any(|g| g["id"] == f["id"]) {
            liste.push(f);
        }
    }
    let noms = fs::read_dir(dossier).into_iter().flatten().flatten().filter_map(|e| e.file_name().into_string().ok());
    let mut perdues: Vec<Value> = noms
        .filter_map(|n| match n.as_str() {
            "imprimante.json" => Some("1".to_string()),
            _ => n.strip_prefix("imprimante-")?.strip_suffix(".json").map(str::to_string),
        })
        .filter(|id| fichier(dossier, id).is_ok() && !liste.iter().any(|f| f["id"] == id.as_str()))
        .map(|id| json!({ "id": id }))
        .collect();
    perdues.sort_by_key(numero);
    liste.append(&mut perdues);
    if liste.is_empty() {
        liste.push(json!({ "id": "1" }));
    }
    let active = Some(&v["active"]).filter(|a| liste.iter().any(|f| f["id"] == **a)).unwrap_or(&liste[0]["id"]).clone();
    json!({ "active": active, "liste": liste })
}

fn ecrire(dossier: &Path, v: &Value) -> Result<(), String> {
    ecrire_config(&dossier.join("imprimantes.json"), v)
}

/// L’imprimante demandée si elle est dans la liste ; None : celle choisie.
fn choisie(dossier: &Path, id: Option<String>) -> Result<String, String> {
    let v = lire(dossier);
    match id {
        None => Ok(v["active"].as_str().unwrap_or("1").to_string()),
        Some(id) if v["liste"].as_array().is_some_and(|l| l.iter().any(|f| f["id"] == id.as_str())) => Ok(id),
        Some(_) => Err(inconnue()),
    }
}

pub fn laquelle(app: &AppHandle, id: Option<String>) -> Result<String, String> {
    choisie(&dossier(app)?, id)
}

fn nom_de(f: &Value) -> String {
    match f["nom"].as_str().filter(|n| !n.is_empty()) {
        Some(n) => n.to_string(),
        None => tr!("Imprimante {}", "Printer {}", f["id"].as_str().unwrap_or("")),
    }
}

/// Le nom d’une autre imprimante de la liste qui est déjà `c` : même MAC, ou même adresse quand l’une des MAC manque.
pub fn double(dossier: &Path, id: &str, c: &Value) -> Option<String> {
    lire(dossier)["liste"].as_array()?.iter().filter(|f| f["id"] != id).find(|f| {
        let Ok(chemin) = fichier(dossier, f["id"].as_str().unwrap_or("")) else { return false };
        let autre = lire_config(&chemin);
        match (autre["mac"].as_str(), c["mac"].as_str()) {
            (Some(a), Some(b)) => a == b,
            _ => autre["adresse"].is_string() && autre["adresse"] == c["adresse"],
        }
    }).map(nom_de)
}

/// La liste, telle que la page la montre : chaque imprimante avec son adresse (vide : pas encore reliée), jamais sa clé.
fn montrer(dossier: &Path) -> Value {
    let mut v = lire(dossier);
    for f in v["liste"].as_array_mut().into_iter().flatten() {
        let adresse = fichier(dossier, f["id"].as_str().unwrap_or("")).map(|c| lire_config(&c)["adresse"].clone()).unwrap_or_default();
        f["adresse"] = json!(adresse.as_str().unwrap_or(""));
    }
    v
}

fn ajouter(dossier: &Path, nom: &str) -> Result<String, String> {
    let _seul = verrou(&LISTE);
    let mut v = lire(dossier);
    let liste = v["liste"].as_array_mut().ok_or_else(inconnue)?;
    let id = (liste.iter().map(numero).max().unwrap_or(0) + 1).to_string();
    fichier(dossier, &id)?;
    let mut f = json!({ "id": id });
    changer(&mut f, &json!({ "nom": nom }))?;
    liste.push(f);
    ecrire(dossier, &v)?;
    oublier(&id);
    Ok(id)
}

/// Un nom ou un groupe : 40 caractères au plus, sur une ligne.
fn court(v: &Value) -> Result<String, String> {
    let t = v.as_str().unwrap_or("").split_whitespace().collect::<Vec<_>>().join(" ");
    if t.chars().count() > 40 || t.chars().any(char::is_control) {
        return Err(tr!("Nom trop long : 40 caractères au plus.", "Name too long: 40 characters at most."));
    }
    Ok(t)
}

/// Change ce que `champs` donne, et rien d’autre ; un champ inconnu ou d’un autre type est refusé.
fn changer(f: &mut Value, champs: &Value) -> Result<(), String> {
    for (cle, v) in champs.as_object().into_iter().flatten() {
        f[cle] = match cle.as_str() {
            "nom" | "groupe" => json!(court(v)?),
            "modele" if v.as_str().is_some_and(|m| MODELES.contains(&m)) => v.clone(),
            "bobine" | "filtre" if v.is_boolean() => v.clone(),
            // ce qui diffère de l'équipement d'usine du modèle : { "aeration": false, "essuie": true }
            "pieces" if v.as_object().is_some_and(|o| o.iter().all(|(k, x)| PIECES.contains(&k.as_str()) && x.is_boolean())) => v.clone(),
            _ => return Err(tr!("Réglage inconnu : {cle}.", "Unknown setting: {cle}.")),
        };
    }
    Ok(())
}

fn modifier(dossier: &Path, id: &str, champs: &Value) -> Result<(), String> {
    let _seul = verrou(&LISTE);
    let mut v = lire(dossier);
    let f = v["liste"].as_array_mut().and_then(|l| l.iter_mut().find(|f| f["id"] == id)).ok_or_else(inconnue)?;
    changer(f, champs)?;
    ecrire(dossier, &v)
}

fn choisir(dossier: &Path, id: &str) -> Result<(), String> {
    let _seul = verrou(&LISTE);
    let mut v = lire(dossier);
    v["active"] = json!(choisie(dossier, Some(id.into()))?);
    ecrire(dossier, &v)
}

/// Retire une imprimante de la liste, avec son fichier et sa clé (gardée si une autre fiche s’en sert).
fn supprimer(dossier: &Path, id: &str) -> Result<(), String> {
    let _seul = verrou(&LISTE);
    let id = choisie(dossier, Some(id.into()))?;
    let chemin = fichier(dossier, &id)?;
    let v = lire(dossier);
    let restent: Vec<Value> = v["liste"].as_array().into_iter().flatten().filter(|f| f["id"] != id.as_str()).cloned().collect();
    let sa_cle = compte(&lire_config(&chemin));
    let partagee = restent.iter().any(|f| fichier(dossier, f["id"].as_str().unwrap_or("")).is_ok_and(|c| compte(&lire_config(&c)) == sa_cle));
    if chemin.exists() {
        fs::remove_file(&chemin).map_err(|e| tr!("Suppression impossible : {e}", "Could not delete: {e}"))?;
    }
    if !sa_cle.is_empty() && !partagee {
        coffre::effacer(&sa_cle);
    }
    oublier(&id);
    ecrire(dossier, &json!({ "active": v["active"], "liste": restent }))
}

#[tauri::command(async)]
pub fn imprimantes_liste(app: AppHandle) -> Result<Value, String> {
    Ok(montrer(&dossier(&app)?))
}

#[tauri::command(async)]
pub fn imprimante_ajouter(app: AppHandle, nom: String) -> Result<String, String> {
    ajouter(&dossier(&app)?, &nom)
}

/// Son nom, son groupe, ou ce qu’elle possède : `champs` { nom, groupe, modele, bobine, filtre, pieces }, ceux qui changent.
#[tauri::command(async)]
pub fn imprimante_modifier(app: AppHandle, id: String, champs: Value) -> Result<(), String> {
    modifier(&dossier(&app)?, &id, &champs)
}

#[tauri::command(async)]
pub fn imprimante_choisir(app: AppHandle, id: String) -> Result<(), String> {
    choisir(&dossier(&app)?, &id)
}

#[tauri::command(async)]
pub fn imprimante_supprimer(app: AppHandle, id: String) -> Result<(), String> {
    supprimer(&dossier(&app)?, &id)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn neuf(nom: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("printforge-parc-{nom}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }
    fn ids(d: &Path) -> Vec<String> {
        lire(d)["liste"].as_array().unwrap().iter().map(|f| f["id"].as_str().unwrap().to_string()).collect()
    }

    #[test]
    fn imprimante_d_avant_reprise_telle_quelle() {
        let d = neuf("avant");
        let ancien = r#"{"adresse":"192.168.1.50","mac":"00:e0:4c:68:01:02"}"#;
        fs::write(d.join("imprimante.json"), ancien).unwrap();
        let v = montrer(&d);
        assert_eq!((v["active"].as_str(), v["liste"][0]["adresse"].as_str()), (Some("1"), Some("192.168.1.50")));
        assert_eq!(fs::read_to_string(d.join("imprimante.json")).unwrap(), ancien, "pas touchée");
        // une liste abîmée : les imprimantes sont retrouvées par leurs fichiers, dans l'ordre
        for f in ["imprimante-10.json", "imprimante-2.json", "imprimante-../x.json"] {
            let _ = fs::write(d.join(f), "{}");
        }
        fs::write(d.join("imprimantes.json"), "{abîmé").unwrap();
        assert_eq!(ids(&d), ["1", "2", "10"]);
        fs::remove_dir_all(&d).unwrap();
        assert_eq!(ids(&d), ["1"], "rien du tout : une imprimante à relier");
    }

    #[test]
    fn ajouter_renommer_grouper_choisir_supprimer() {
        let d = neuf("liste");
        assert_eq!(ajouter(&d, "  Atelier   gauche ").unwrap(), "2");
        assert_eq!(ajouter(&d, "").unwrap(), "3");
        modifier(&d, "2", &json!({ "groupe": "Ferme", "modele": "gen2", "filtre": false, "bobine": true, "pieces": { "aeration": false } })).unwrap();
        let v = montrer(&d);
        assert_eq!(v["liste"][1], json!({ "id": "2", "nom": "Atelier gauche", "groupe": "Ferme", "modele": "gen2", "filtre": false, "bobine": true, "pieces": { "aeration": false }, "adresse": "" }));
        // refusé, et rien d'écrit
        for mauvais in [json!({ "modele": "mk4" }), json!({ "filtre": "oui" }), json!({ "pieces": { "aeration": 1 } }), json!({ "pieces": { "turbo": true } }), json!({ "id": "9" }), json!({ "nom": "x".repeat(41) })] {
            assert!(modifier(&d, "2", &mauvais).is_err(), "{mauvais}");
        }
        assert_eq!(montrer(&d), v);
        for id in ["9", "0", "../1", ""] {
            assert!(modifier(&d, id, &json!({ "nom": "x" })).is_err() && choisir(&d, id).is_err() && supprimer(&d, id).is_err(), "{id}");
        }
        choisir(&d, "3").unwrap();
        assert_eq!(choisie(&d, None).unwrap(), "3");
        // l'imprimante choisie est retirée : la première la remplace ; la dernière retirée : une imprimante à relier
        supprimer(&d, "3").unwrap();
        assert_eq!((choisie(&d, None).unwrap().as_str(), ids(&d).len()), ("1", 2));
        supprimer(&d, "2").unwrap();
        supprimer(&d, "1").unwrap();
        assert_eq!(ids(&d), ["1"]);
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn retirer_une_imprimante_oublie_sa_cle_et_pas_celle_des_autres() {
        let d = neuf("cles");
        let (a, b) = ("00:e0:4c:68:01:02", "00:e0:4c:68:01:03");
        ajouter(&d, "B").unwrap();
        ajouter(&d, "C").unwrap();
        ecrire_config(&fichier(&d, "1").unwrap(), &json!({ "adresse": "10.0.0.1", "mac": a })).unwrap();
        ecrire_config(&fichier(&d, "2").unwrap(), &json!({ "adresse": "10.0.0.2", "mac": b })).unwrap();
        ecrire_config(&fichier(&d, "3").unwrap(), &json!({ "adresse": "10.0.0.3", "mac": b })).unwrap();
        coffre::ecrire(a, "cleA").unwrap();
        coffre::ecrire(b, "cleB").unwrap();
        // la même imprimante sous un autre nom : par sa MAC ; une adresse reprise par une autre machine n'est pas un double
        assert_eq!(double(&d, "3", &json!({ "adresse": "10.0.0.9", "mac": a })).as_deref(), Some("Imprimante 1"));
        assert_eq!(double(&d, "3", &json!({ "adresse": "10.0.0.2", "mac": "00:e0:4c:68:01:09" })), None);
        assert_eq!(double(&d, "3", &json!({ "adresse": "10.0.0.2" })).as_deref(), Some("B"));
        assert_eq!(double(&d, "1", &json!({ "adresse": "10.0.0.1", "mac": a })), None, "elle-même");
        supprimer(&d, "2").unwrap();
        assert_eq!(coffre::lire(b).as_deref(), Some("cleB"), "encore utile à C");
        supprimer(&d, "3").unwrap();
        assert_eq!((coffre::lire(b), coffre::lire(a).as_deref()), (None, Some("cleA")));
        assert!(!d.join("imprimante-3.json").exists());
        fs::remove_dir_all(&d).unwrap();
    }
}
