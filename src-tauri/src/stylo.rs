/* Tracé au stylo : le fichier est écrit par la page (ui/stylo-geo.js, contrat doc/od3d/STYLO.md du firmware) ; il
 * part ici sur la clé de l’imprimante, comme la musique, ou dans un fichier de cet ordinateur. Les projets (.pfstylo,
 * plan atelier A2) : enregistrés, relus, gardés en sauvegarde dans le dossier de l'application (comme les
 * « backup_projects » de PrusaSlicer), la fenêtre retenue tant qu'ils ne sont pas enregistrés, et « Ouvrir avec ». */
use crate::imprimante::{nom_sur, resultat_envoi, Imprimante};
use serde_json::{json, Value};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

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

/// Enregistre le fichier stylo à l’endroit choisi (extension .gcode ajoutée s’il le faut ; Android : l’adresse
/// content:// du sélecteur du système, crate::ecrire_adresse).
#[tauri::command(async)]
pub fn stylo_enregistrer(app: AppHandle, chemin: String, texte: String) -> Result<(), String> {
    if verifier(&texte).is_ok() {
        if let Some(r) = crate::ecrire_adresse(&app, &chemin, texte.as_bytes()) {
            return r;
        }
    }
    enregistrer_gcode(chemin, texte) // refuse ce qui n'est pas un fichier stylo
}
fn enregistrer_gcode(chemin: String, texte: String) -> Result<(), String> {
    verifier(&texte)?;
    let mut chemin = OsString::from(chemin);
    if !chemin.to_string_lossy().to_lowercase().ends_with(".gcode") {
        chemin.push(".gcode");
    }
    std::fs::write(&chemin, texte).map_err(|e| tr!("Enregistrement impossible : {e}", "Could not save: {e}"))
}

/// « Envoyer par Prusa Connect » (ordinateur) : le fichier stylo dans Téléchargements, sous un nom encore libre, montré
/// dans le Finder ou l’Explorateur ; la page ouvre ensuite Prusa Connect. Rend son chemin.
#[tauri::command(async)]
pub fn stylo_connect(app: AppHandle, nom: String, texte: String) -> Result<String, String> {
    verifier(&texte)?;
    let chemin = creer_libre(&app.path().download_dir().map_err(|e| e.to_string())?, &nom_fichier(&nom)?, texte.as_bytes())
        .map_err(|e| tr!("Enregistrement impossible dans Téléchargements : {e}", "Could not save to Downloads: {e}"))?;
    let _ = tauri_plugin_opener::reveal_item_in_dir(&chemin);
    Ok(chemin.to_string_lossy().into_owned())
}
/// Écrit `octets` dans « stylo-x.gcode », ou « stylo-x (2).gcode »… : le premier nom libre, pris d’un coup par le système
/// (create_new : jamais un fichier de l’utilisateur remplacé, ni un lien suivi, même s’il apparaît entre-temps).
fn creer_libre(dossier: &Path, nom: &str, octets: &[u8]) -> std::io::Result<PathBuf> {
    use std::io::Write;
    let (base, extension) = nom.rsplit_once('.').unwrap_or((nom, "gcode"));
    for chemin in std::iter::once(dossier.join(nom)).chain((2..1000).map(|n| dossier.join(format!("{base} ({n}).{extension}")))) {
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&chemin) {
            Ok(mut f) => return f.write_all(octets).map(|()| chemin),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    }
    Err(std::io::Error::other(tr!("trop de fichiers de ce nom", "too many files with this name")))
}

/// Un projet de l'onglet Stylo (.pfstylo, JSON écrit par la page) : enregistré à l'endroit choisi.
/// Rend le chemin écrit (extension .pfstylo ajoutée s'il le faut) : la page le garde pour « Enregistrer » et les récents.
#[tauri::command(async)]
pub fn stylo_projet_enregistrer(app: AppHandle, chemin: String, texte: String) -> Result<String, String> {
    if est_projet(&texte) {
        if let Some(r) = crate::ecrire_adresse(&app, &chemin, texte.as_bytes()) {
            return r.map(|()| chemin); // Android : « Exporter le projet… »
        }
    }
    enregistrer_projet(chemin, &texte) // refuse ce qui n'est pas un projet
}
fn enregistrer_projet(chemin: String, texte: &str) -> Result<String, String> {
    if !est_projet(texte) {
        return Err(tr!("Ce n’est pas un projet de tracé au stylo.", "This is not a pen drawing project."));
    }
    let mut chemin = OsString::from(chemin);
    if !chemin.to_string_lossy().to_lowercase().ends_with(".pfstylo") {
        chemin.push(".pfstylo");
    }
    ecrire_sur(Path::new(&chemin), texte).map_err(|e| tr!("Enregistrement impossible : {e}", "Could not save: {e}"))?;
    Ok(chemin.to_string_lossy().into_owned())
}

/// Android : les projets enregistrés dans l’application (le système n’y donne pas de dossier où les ranger), du plus
/// récent au plus ancien, et leur dossier : la page y enregistre et les montre dans « Mes projets ».
#[tauri::command(async)]
pub fn stylo_projets(app: AppHandle) -> Result<Value, String> {
    let dossier = app.path().app_data_dir().map_err(|e| e.to_string())?.join("projets");
    std::fs::create_dir_all(&dossier).map_err(|e| e.to_string())?;
    Ok(json!({ "dossier": dossier, "projets": projets_dans(&dossier) }))
}
fn projets_dans(dossier: &Path) -> Vec<String> {
    let mut liste: Vec<(std::time::SystemTime, PathBuf)> = std::fs::read_dir(dossier)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| est_pfstylo(p) && p.is_file())
        .map(|p| (p.metadata().and_then(|m| m.modified()).unwrap_or(std::time::UNIX_EPOCH), p))
        .collect();
    liste.sort_by(|a, b| b.0.cmp(&a.0));
    liste.into_iter().map(|(_, p)| p.to_string_lossy().into_owned()).collect()
}

/* ---------- Projets : relire, récents, sauvegarde, fermeture retenue, « Ouvrir avec » ---------- */
/// Un projet fait au plus 60 Mo (images comprises) : au-delà, ce n'est pas un projet de PrintForge.
const PROJET_MAX: usize = 60_000_000;
fn est_projet(texte: &str) -> bool {
    texte.starts_with("{\"format\":\"pfstylo\"") && texte.len() <= PROJET_MAX
}
fn est_pfstylo(chemin: &Path) -> bool {
    chemin.extension().is_some_and(|e| e.eq_ignore_ascii_case("pfstylo"))
}
/// Écrit d'abord à côté, puis remplace : un projet n'est jamais à moitié écrit (coupure, disque plein).
fn ecrire_sur(chemin: &Path, texte: &str) -> std::io::Result<()> {
    let mut provisoire = chemin.as_os_str().to_owned();
    provisoire.push(".part");
    std::fs::write(&provisoire, texte)?;
    std::fs::rename(&provisoire, chemin)
}

/// Le texte d'un projet .pfstylo (la page le vérifie : StyloGeo.lireProjet).
#[tauri::command(async)]
pub fn stylo_projet_lire(chemin: String) -> Result<String, String> {
    let chemin = Path::new(&chemin);
    if !est_pfstylo(chemin) {
        return Err(tr!("Choisissez un projet de tracé (.pfstylo).", "Choose a drawing project (.pfstylo)."));
    }
    let taille = std::fs::metadata(chemin).map_err(|e| tr!("Projet introuvable : {e}", "Project not found: {e}"))?.len();
    if taille > PROJET_MAX as u64 {
        return Err(tr!("Projet trop gros : 60 Mo au plus.", "Project too big: 60 MB at most."));
    }
    std::fs::read_to_string(chemin).map_err(|e| tr!("Projet illisible : {e}", "Unreadable project: {e}"))
}

/// Pour les récents : lesquels existent encore (un fichier déplacé ou effacé est grisé).
#[tauri::command(async)]
pub fn stylo_fichiers_existent(chemins: Vec<String>) -> Vec<bool> {
    chemins.iter().map(|c| Path::new(c).is_file()).collect()
}

/// Le dossier des sauvegardes : `projet.pfstylo` (le projet en cours, réécrit quelques secondes après chaque changement)
/// et `etat.json` ({ chemin, nom, modifie, propre } : « propre » faux tant que l'application tourne, vrai après une
/// fermeture normale ; faux au lancement suivant, c'est qu'elle s'est arrêtée sans fermer : plantage, mise à jour…).
fn dossier_sauvegardes(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("sauvegardes"))
}
fn sauvegarde_ecrire(dossier: &Path, texte: &str, etat: &Value) -> Result<(), String> {
    if !est_projet(texte) {
        return Err(tr!("Ce n’est pas un projet de tracé au stylo.", "This is not a pen drawing project."));
    }
    std::fs::create_dir_all(dossier).map_err(|e| e.to_string())?;
    let mut etat = etat.clone();
    etat["propre"] = json!(false);
    ecrire_sur(&dossier.join("projet.pfstylo"), texte).and_then(|()| ecrire_sur(&dossier.join("etat.json"), &etat.to_string()))
        .map_err(|e| tr!("Sauvegarde impossible : {e}", "Could not back up: {e}"))
}
/// La sauvegarde trouvée au lancement, et son état ; l'état repasse à « pas propre » : l'application tourne.
fn sauvegarde_lire(dossier: &Path) -> Option<Value> {
    let texte = std::fs::read_to_string(dossier.join("projet.pfstylo")).ok().filter(|t| est_projet(t))?;
    let etat: Value = std::fs::read_to_string(dossier.join("etat.json")).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(json!({}));
    let mut suite = etat.clone();
    suite["propre"] = json!(false);
    let _ = ecrire_sur(&dossier.join("etat.json"), &suite.to_string());
    Some(json!({ "texte": texte, "etat": etat }))
}
fn sauvegarde_propre(dossier: &Path) {
    let chemin = dossier.join("etat.json");
    if let Some(mut etat) = std::fs::read_to_string(&chemin).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()) {
        etat["propre"] = json!(true);
        let _ = ecrire_sur(&chemin, &etat.to_string());
    }
}
#[tauri::command(async)]
pub fn stylo_sauvegarde_ecrire(app: AppHandle, texte: String, etat: Value) -> Result<(), String> {
    sauvegarde_ecrire(&dossier_sauvegardes(&app)?, &texte, &etat)
}
#[tauri::command(async)]
pub fn stylo_sauvegarde_lire(app: AppHandle) -> Option<Value> {
    sauvegarde_lire(&dossier_sauvegardes(&app).ok()?)
}
/// Le projet est fermé sans être enregistré, à la demande de l'utilisateur : plus rien à reprendre.
#[tauri::command(async)]
pub fn stylo_sauvegarde_effacer(app: AppHandle) {
    if let Ok(d) = dossier_sauvegardes(&app) {
        let _ = std::fs::remove_file(d.join("projet.pfstylo"));
        let _ = std::fs::remove_file(d.join("etat.json"));
    }
}

/// Le projet a des changements pas enregistrés : la fenêtre ne se ferme pas sans demander (main.rs).
pub static MODIFIE: AtomicBool = AtomicBool::new(false);
#[tauri::command]
pub fn stylo_modifie(modifie: bool) {
    MODIFIE.store(modifie, Ordering::Relaxed);
}
/* La fenêtre ne reste jamais impossible à fermer : la page a 3 s pour dire qu'elle pose la question
 * (stylo_fermeture_question) ; sans réponse (page plantée, fil bloqué), ou à une deuxième demande pendant que la question
 * est en route ou ouverte, la fenêtre se ferme quand même. La sauvegarde, alors pas marquée « propre », garde le travail :
 * au lancement suivant, « Reprendre le projet non enregistré ? ». */
#[derive(Debug, PartialEq, Clone, Copy)]
enum Question {
    Aucune,
    Envoyee(u64),
    Ouverte,
}
/// (numéro de la dernière demande, où en est la question)
type EtatQuestion = Mutex<(u64, Question)>;
static QUESTION: EtatQuestion = Mutex::new((0, Question::Aucune));
/// La fermeture passe sans rien demander (pas de réponse, ou deuxième demande).
static FORCEE: AtomicBool = AtomicBool::new(false);
const DELAI_REPONSE: std::time::Duration = std::time::Duration::from_secs(3);

#[derive(Debug, PartialEq)]
enum Decision {
    Fermer,
    Demander(u64),
}
/// Une demande de fermeture du projet modifié : la première est posée à la page (numérotée) ; une autre, pendant que la
/// question est en route ou ouverte, ferme sans attendre.
fn decider(etat: &mut (u64, Question)) -> Decision {
    if etat.1 == Question::Aucune {
        etat.0 += 1;
        etat.1 = Question::Envoyee(etat.0);
        Decision::Demander(etat.0)
    } else {
        etat.1 = Question::Aucune;
        Decision::Fermer
    }
}
/// Après `delai`, si la page n'a pas répondu à la demande `numero`, `fermer` est appelé (dans un fil à part).
fn attendre_reponse(etat: &'static EtatQuestion, delai: std::time::Duration, numero: u64, fermer: impl FnOnce() + Send + 'static) {
    std::thread::spawn(move || {
        std::thread::sleep(delai);
        let sans_reponse = etat.lock().unwrap_or_else(|p| p.into_inner()).1 == Question::Envoyee(numero);
        if sans_reponse {
            fermer();
        }
    });
}
/// La fenêtre veut se fermer, ou l'application quitter (main.rs) : vrai si elle peut le faire. Sans changement en attente,
/// la fermeture normale est notée ; sinon la page demande « Enregistrer / Ne pas enregistrer / Annuler », puis appelle
/// stylo_fermer.
pub fn fermeture_demandee(app: &AppHandle) -> bool {
    if FORCEE.load(Ordering::Relaxed) {
        return true;
    }
    if !MODIFIE.load(Ordering::Relaxed) {
        if let Ok(d) = dossier_sauvegardes(app) {
            sauvegarde_propre(&d);
        }
        return true;
    }
    let decision = decider(&mut QUESTION.lock().unwrap_or_else(|p| p.into_inner()));
    match decision {
        Decision::Fermer => {
            FORCEE.store(true, Ordering::Relaxed);
            true
        }
        Decision::Demander(numero) => {
            let _ = app.emit("stylo:fermeture", ());
            let app = app.clone();
            attendre_reponse(&QUESTION, DELAI_REPONSE, numero, move || {
                FORCEE.store(true, Ordering::Relaxed);
                if let Some(f) = app.get_webview_window("main") {
                    let _ = f.close();
                }
            });
            false
        }
    }
}
/// La page a reçu « stylo:fermeture » et pose la question (ouverte : Rust n'attend plus pour fermer), ou l'on a répondu
/// « Annuler » (la prochaine demande repose la question).
#[tauri::command]
pub fn stylo_fermeture_question(ouverte: bool) {
    QUESTION.lock().unwrap_or_else(|p| p.into_inner()).1 = if ouverte { Question::Ouverte } else { Question::Aucune };
}
#[tauri::command]
pub fn stylo_fermer(app: AppHandle) {
    MODIFIE.store(false, Ordering::Relaxed);
    if let Some(f) = app.get_webview_window("main") {
        let _ = f.close();
    }
}

/// « Ouvrir avec PrintForge » : les projets confiés par le système (macOS : RunEvent::Opened ; Windows et Linux : la ligne
/// de commande), gardés jusqu'à ce que la page les prenne (stylo_a_ouvrir), même si elle se charge encore.
static A_OUVRIR: Mutex<Vec<String>> = Mutex::new(Vec::new());
/// Seulement des fichiers .pfstylo qui existent : la ligne de commande porte aussi des options du système.
#[cfg(desktop)]
fn projets_parmi(chemins: impl IntoIterator<Item = PathBuf>) -> Vec<String> {
    chemins.into_iter().filter(|p| est_pfstylo(p) && p.is_file()).map(|p| p.to_string_lossy().into_owned()).collect()
}
#[cfg(desktop)]
pub fn confier(app: &AppHandle, chemins: impl IntoIterator<Item = PathBuf>) {
    let liste = projets_parmi(chemins);
    if liste.is_empty() {
        return;
    }
    A_OUVRIR.lock().unwrap_or_else(|p| p.into_inner()).extend(liste);
    let _ = app.emit("stylo:ouvrir", ());
    if let Some(f) = app.get_webview_window("main") {
        let _ = f.unminimize();
        let _ = f.set_focus();
    }
}
#[tauri::command]
pub fn stylo_a_ouvrir() -> Vec<String> {
    std::mem::take(&mut *A_OUVRIR.lock().unwrap_or_else(|p| p.into_inner()))
}

#[cfg(test)]
mod tests {
    use super::{enregistrer_gcode as stylo_enregistrer, enregistrer_projet, nom_fichier, verifier};
    fn stylo_projet_enregistrer(chemin: String, texte: String) -> Result<String, String> {
        enregistrer_projet(chemin, &texte)
    }

    #[test]
    fn deuxieme_demande_de_fermeture_ferme_sans_attendre() {
        use super::{decider, Decision, Question};
        let mut etat = (0, Question::Aucune);
        assert_eq!(decider(&mut etat), Decision::Demander(1), "la première est posée à la page");
        assert_eq!(decider(&mut etat), Decision::Fermer, "la deuxième, question en route : ferme");
        // la page a répondu, la question est à l'écran
        assert_eq!(decider(&mut (1, Question::Ouverte)), Decision::Fermer, "la deuxième, question ouverte : ferme");
        // « Annuler » : la suivante repose la question, avec un nouveau numéro
        assert_eq!(decider(&mut (1, Question::Aucune)), Decision::Demander(2));
    }

    #[test]
    fn sans_reponse_de_la_page_la_fenetre_se_ferme() {
        use super::{attendre_reponse, Question};
        use std::sync::{mpsc, Mutex};
        use std::time::Duration;
        let essai = |reponse: Option<Question>| {
            let etat: &'static Mutex<(u64, Question)> = Box::leak(Box::new(Mutex::new((7, Question::Envoyee(7)))));
            let (envoi, recu) = mpsc::channel();
            attendre_reponse(etat, Duration::from_millis(50), 7, move || envoi.send(()).unwrap());
            if let Some(q) = reponse {
                etat.lock().unwrap().1 = q;
            }
            recu.recv_timeout(Duration::from_millis(500)).is_ok()
        };
        assert!(essai(None), "pas de réponse en 3 s (ici 50 ms) : fermée quand même");
        assert!(!essai(Some(Question::Ouverte)), "la page pose la question : on attend la réponse");
        assert!(!essai(Some(Question::Aucune)), "« Annuler » : rien ne ferme");
    }

    #[test]
    fn sauvegarde_et_fermeture_propre() {
        use super::{projets_parmi, sauvegarde_ecrire, sauvegarde_lire, sauvegarde_propre, stylo_fichiers_existent, stylo_projet_lire};
        use serde_json::json;
        let dossier = std::env::temp_dir().join(format!("printforge-sauvegardes-{}", std::process::id()));
        let projet = r#"{"format":"pfstylo","version":2}"#;
        // rien d'écrit : rien à reprendre ; un texte qui n'est pas un projet est refusé
        assert!(sauvegarde_lire(&dossier).is_none());
        assert!(sauvegarde_ecrire(&dossier, "[]", &json!({})).is_err());
        sauvegarde_ecrire(&dossier, projet, &json!({ "nom": "Cartes", "modifie": true })).unwrap();
        // l'application s'est arrêtée sans fermer : « propre » est faux, le projet est rendu
        let lu = sauvegarde_lire(&dossier).unwrap();
        assert_eq!(lu["texte"], projet);
        assert_eq!((lu["etat"]["nom"].as_str(), lu["etat"]["propre"].as_bool()), (Some("Cartes"), Some(false)));
        // fermeture normale : vrai au lancement suivant, puis de nouveau faux (l'application tourne)
        sauvegarde_propre(&dossier);
        assert_eq!(sauvegarde_lire(&dossier).unwrap()["etat"]["propre"], true);
        assert_eq!(sauvegarde_lire(&dossier).unwrap()["etat"]["propre"], false);
        assert!(!dossier.join("projet.pfstylo.part").exists(), "jamais à moitié écrit");
        // relire un projet : seulement un .pfstylo ; les récents disparus sont signalés
        let fichier = dossier.join("cartes.pfstylo");
        std::fs::write(&fichier, projet).unwrap();
        assert_eq!(stylo_projet_lire(fichier.to_string_lossy().into()).unwrap(), projet);
        assert!(stylo_projet_lire(dossier.join("etat.json").to_string_lossy().into()).is_err());
        assert_eq!(stylo_fichiers_existent(vec![fichier.to_string_lossy().into(), dossier.join("parti.pfstylo").to_string_lossy().into()]), [true, false]);
        // « Ouvrir avec » : seulement des projets qui existent (pas les options de la ligne de commande)
        assert_eq!(projets_parmi([std::path::PathBuf::from("-psn_0_1"), dossier.join("parti.pfstylo"), dossier.join("etat.json"), fichier.clone()]),
            [fichier.to_string_lossy().into_owned()]);
        std::fs::remove_dir_all(&dossier).unwrap();
    }

    #[test]
    fn connect_ne_remplace_rien() {
        let dossier = std::env::temp_dir().join(format!("printforge-connect-{}", std::process::id()));
        std::fs::create_dir_all(&dossier).unwrap();
        assert_eq!(super::creer_libre(&dossier, "stylo-a.gcode", b"G28").unwrap(), dossier.join("stylo-a.gcode"));
        std::fs::write(dossier.join("stylo-a (2).gcode"), "x").unwrap();
        // un lien (même cassé) n'est jamais suivi : il compte comme un nom pris
        #[cfg(unix)]
        std::os::unix::fs::symlink(dossier.join("ailleurs.gcode"), dossier.join("stylo-a (3).gcode")).unwrap();
        let attendu = if cfg!(unix) { "stylo-a (4).gcode" } else { "stylo-a (3).gcode" };
        assert_eq!(super::creer_libre(&dossier, "stylo-a.gcode", b"M84").unwrap(), dossier.join(attendu));
        assert_eq!(std::fs::read(dossier.join("stylo-a.gcode")).unwrap(), b"G28", "le premier fichier n'est pas remplacé");
        assert_eq!(std::fs::read(dossier.join(attendu)).unwrap(), b"M84");
        assert!(!dossier.join("ailleurs.gcode").exists(), "rien d'écrit au bout du lien");
        std::fs::remove_dir_all(&dossier).unwrap();
    }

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
        let ecrit = stylo_projet_enregistrer(dossier.join("feuille").to_string_lossy().into(), projet.into()).unwrap();
        assert!(ecrit.ends_with("feuille.pfstylo"), "{ecrit}");
        assert_eq!(std::fs::read_to_string(dossier.join("feuille.pfstylo")).unwrap(), projet);
        assert!(stylo_projet_enregistrer(dossier.join("y").to_string_lossy().into(), "[]".into()).is_err());
        assert!(!dossier.join("x.gcode").exists());
        // Android, « Mes projets » : seulement les .pfstylo, le plus récent d'abord
        std::thread::sleep(std::time::Duration::from_millis(20));
        stylo_projet_enregistrer(dossier.join("recent").to_string_lossy().into(), projet.into()).unwrap();
        let liste = super::projets_dans(&dossier);
        assert_eq!(liste.len(), 2, "{liste:?}");
        assert!(liste[0].ends_with("recent.pfstylo") && liste[1].ends_with("feuille.pfstylo"), "{liste:?}");
        std::fs::remove_dir_all(&dossier).unwrap();
    }
}
