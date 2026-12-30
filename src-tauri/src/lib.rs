/* OneDrop PrintForge : le compagnon des CORE One qui ont le firmware OneDrop3D. Un module par partie : les imprimantes
 * (parc.rs), l’imprimante et l’envoi de fichiers (PrusaLink), ses erreurs, la musique, le tracé au stylo, le firmware (clé USB ou réseau), celui du MMU3
 * (port USB du MMU), les mises à jour de l’application. Le même code fait le programme du bureau (main.rs) et
 * l’application Android (cette bibliothèque, chargée par Java : point d’entrée `run`). */
use std::sync::atomic::AtomicBool;

/// La langue des messages, donnée par l'interface (commande `langue`) avant tout autre appel : anglais, ou français.
static ANGLAIS: AtomicBool = AtomicBool::new(false);

/// Un message dans la langue de l'interface : `tr!("Fichier illisible : {e}", "Unreadable file: {e}")`.
macro_rules! tr {
    ($fr:literal, $en:literal $(, $a:expr)* $(,)?) => {
        if crate::ANGLAIS.load(std::sync::atomic::Ordering::Relaxed) { format!($en $(, $a)*) } else { format!($fr $(, $a)*) }
    };
}

mod erreurs;
mod firmware;
mod imprimante;
mod maj;
mod mmu;
mod musique;
mod parc;
mod stylo;
mod themes;

use sha2::{Digest, Sha256};
use std::time::Duration;

/// Un client HTTP dont les réponses 4xx et 5xx restent des réponses : chaque appel traduit son code en message clair.
fn client(delai: Duration) -> ureq::Agent {
    ureq::Agent::config_builder().timeout_global(Some(delai)).http_status_as_error(false).build().into()
}

/// Un fichier publié (firmware, installateur), rendu seulement si sa taille et son empreinte sont les bonnes.
fn telecharger(url: &str, taille: u64, sha256: &str) -> Result<Vec<u8>, String> {
    telecharger_avec(url, taille, sha256, &mut |_| {})
}

/// Le même, `avance` recevant le nombre d’octets reçus au fil du téléchargement (barre de progression).
fn telecharger_avec(url: &str, taille: u64, sha256: &str, avance: &mut dyn FnMut(u64)) -> Result<Vec<u8>, String> {
    use std::io::Read;
    if !url.starts_with("https://") {
        return Err(tr!("Adresse de téléchargement refusée : {url}", "Download address refused: {url}"));
    }
    let mut r = client(Duration::from_secs(600))
        .get(url)
        .call()
        .map_err(|e| tr!("Téléchargement impossible : vérifiez la connexion à Internet ({e}).", "Download failed: check the Internet connection ({e})."))?;
    if r.status() != 200 {
        return Err(tr!("Téléchargement impossible (code {}).", "Download failed (code {}).", r.status().as_u16()));
    }
    // un octet de plus que prévu suffit à voir qu’un fichier est trop long
    let mut lecteur = r.body_mut().with_config().limit(taille + 1).reader();
    let (mut octets, mut tampon) = (Vec::new(), vec![0u8; 256 * 1024]);
    loop {
        let n = lecteur.read(&mut tampon).map_err(|e| tr!("Téléchargement interrompu ({e}) : réessayez.", "Download interrupted ({e}): try again."))?;
        if n == 0 {
            break;
        }
        octets.extend_from_slice(&tampon[..n]);
        avance(octets.len() as u64);
    }
    if octets.len() as u64 != taille || !format!("{:x}", Sha256::digest(&octets)).eq_ignore_ascii_case(sha256) {
        return Err(tr!("Le fichier est arrivé abîmé (taille ou empreinte différente) : réessayez.", "The file arrived damaged (wrong size or checksum): try again."));
    }
    Ok(octets)
}

#[tauri::command]
fn langue(anglais: bool) {
    ANGLAIS.store(anglais, std::sync::atomic::Ordering::Relaxed);
}

/// Android : la touche Retour sans rien d'ouvert (la page l'écoute tout le temps) ferme l'application, comme Android
/// l'aurait fait. Sur ordinateur, rien : la fenêtre se ferme par le système, qui demande avant de perdre un projet.
#[tauri::command]
fn quitter(app: tauri::AppHandle) {
    if cfg!(mobile) {
        app.exit(0);
    }
}

/* ---------- Android : les fichiers venus de la page, et ceux que le système crée ---------- */
/// Au-delà, ce n’est pas un fichier pour l’imprimante (en Wi-Fi, 500 Mo prendraient des heures).
const RECU_MAX: u64 = 500_000_000;

/// Android : un fichier choisi dans la page (<input type=file>, qui donne son vrai nom, là où le sélecteur du système
/// ne rend qu’une adresse content:// sans nom) arrive ici par morceaux, dans le cache de l’application (vidé au
/// lancement) ; son chemin suit ensuite celui d’un fichier choisi sur ordinateur (envoyer_fichier, musique_envoyer).
/// Les morceaux sont en base64 : sur Android, la page ne parle à Rust qu’en JSON (postMessage, pas de corps binaire :
/// un Uint8Array y devient un tableau de nombres, 3,6 fois plus long et lent à relire) ; le base64 n’y pèse que 1,33 fois.
#[tauri::command(async)]
fn fichier_recu(app: tauri::AppHandle, nom: String, debut: u64, octets: String) -> Result<String, String> {
    use base64::Engine;
    use tauri::Manager;
    // sur ordinateur, la page n'écrit jamais de fichier quelconque : elle choisit par le dialogue du système
    if cfg!(desktop) {
        return Err(tr!("Réservé à Android.", "Android only."));
    }
    let octets = base64::engine::general_purpose::STANDARD.decode(octets).map_err(|_| tr!("Fichier illisible.", "Unreadable file."))?;
    let dossier = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("recus");
    recevoir(&dossier, &nom, debut, &octets).map(|c| c.to_string_lossy().into_owned())
}

/// Le morceau `octets`, à la place `debut` du fichier `nom` de `dossier` : 0 le recommence, les suivants s’ajoutent
/// dans l’ordre. Rend son chemin.
fn recevoir(dossier: &std::path::Path, nom: &str, debut: u64, octets: &[u8]) -> Result<std::path::PathBuf, String> {
    use std::io::Write;
    // le nom vient de la page : jamais un chemin ni un fichier caché
    let nom: String = nom.chars().map(|c| if c.is_alphanumeric() || " -_.()".contains(c) { c } else { '_' }).collect();
    let nom = court(nom.trim_start_matches('.'));
    if nom.trim().is_empty() {
        return Err(tr!("Nom de fichier invalide.", "Invalid file name."));
    }
    if debut.saturating_add(octets.len() as u64) > RECU_MAX {
        return Err(tr!("Fichier trop gros : 500 Mo au plus.", "File too big: 500 MB at most."));
    }
    let chemin = dossier.join(nom);
    let ecrire = || -> std::io::Result<()> {
        let mut f = if debut == 0 {
            std::fs::create_dir_all(dossier)?;
            std::fs::File::create(&chemin)?
        } else {
            std::fs::OpenOptions::new().append(true).open(&chemin)?
        };
        if f.metadata()?.len() != debut {
            return Err(std::io::Error::other("morceau hors d’ordre"));
        }
        f.write_all(octets)
    };
    ecrire().map_err(|e| tr!("Fichier illisible : {e}", "Unreadable file: {e}"))?;
    Ok(chemin)
}

/// 200 octets au plus (un nom de fichier en a 255 ; en chinois, un caractère en prend 3), coupé entre deux caractères, et
/// son extension gardée (l’envoi la vérifie).
fn court(nom: &str) -> String {
    const MAX: usize = 200;
    let (base, extension) = nom.rsplit_once('.').filter(|(_, e)| e.len() <= 16).map_or((nom, String::new()), |(b, e)| (b, format!(".{e}")));
    let mut base = base.to_string();
    while base.len() + extension.len() > MAX {
        base.pop();
    }
    base + &extension
}

/// Android : le sélecteur « Enregistrer » du système rend une adresse content://, que seul le système sait ouvrir (le
/// greffon fs de Tauri en demande le descripteur, en écriture qui vide le fichier) ; le nom y est déjà choisi, rien ne
/// s’y ajoute. Un chemin ordinaire, ou un autre système : None, l’appelant l’écrit comme avant.
#[allow(unused_variables)]
fn ecrire_adresse(app: &tauri::AppHandle, chemin: &str, octets: &[u8]) -> Option<Result<(), String>> {
    #[cfg(target_os = "android")]
    if chemin.starts_with("content://") {
        use std::io::Write;
        use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};
        let mut options = OpenOptions::new();
        options.write(true).truncate(true);
        let adresse = chemin.parse::<FilePath>().unwrap_or_else(|e| match e {});
        return Some(app.fs().open(adresse, options).and_then(|mut f| f.write_all(octets)).map_err(|e| tr!("Enregistrement impossible : {e}", "Could not save: {e}")));
    }
    None
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let constructeur = tauri::Builder::default();
    // Windows et Linux : « Ouvrir avec » pendant que PrintForge tourne lançait une seconde application ; le projet va
    // maintenant à celle qui est ouverte (le premier greffon, comme le demande tauri-plugin-single-instance). Le Mac le
    // fait de lui-même (RunEvent::Opened, plus bas).
    #[cfg(any(windows, target_os = "linux"))]
    let constructeur = constructeur.plugin(tauri_plugin_single_instance::init(|app, arguments, dossier| {
        stylo::confier(app, arguments.into_iter().skip(1).map(|a| std::path::Path::new(&dossier).join(a)));
        // relancer PrintForge déjà ouvert (menu Démarrer, lanceur) le ramène devant, projet ou non
        if let Some(f) = tauri::Manager::get_webview_window(app, "main") {
            let _ = f.unminimize();
            let _ = f.set_focus();
        }
    }));
    // Android : les fichiers choisis par le sélecteur du système sont des adresses content:// (lib.rs, ecrire_adresse)
    #[cfg(target_os = "android")]
    let constructeur = constructeur.plugin(tauri_plugin_fs::init());
    constructeur
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            imprimante::imprimante_config,
            imprimante::imprimante_enregistrer,
            imprimante::imprimante_etat,
            imprimante::imprimantes_chercher,
            imprimante::imprimante_retrouver,
            imprimante::envoyer_fichier,
            imprimante::imprimer,
            parc::imprimantes_liste,
            parc::imprimante_ajouter,
            parc::imprimante_modifier,
            parc::imprimante_choisir,
            parc::imprimante_supprimer,
            erreurs::erreur_lire,
            erreurs::erreur_envoyer,
            musique::musique_envoyer,
            musique::musique_cle,
            stylo::stylo_envoyer,
            stylo::stylo_enregistrer,
            stylo::stylo_projet_enregistrer,
            stylo::stylo_projet_lire,
            stylo::stylo_fichiers_existent,
            stylo::stylo_sauvegarde_ecrire,
            stylo::stylo_sauvegarde_lire,
            stylo::stylo_sauvegarde_effacer,
            stylo::stylo_modifie,
            stylo::stylo_fermer,
            stylo::stylo_fermeture_question,
            stylo::stylo_a_ouvrir,
            stylo::stylo_projets,
            stylo::stylo_connect,
            firmware::firmware_versions,
            firmware::firmware_cles,
            firmware::firmware_copier,
            firmware::firmware_reseau,
            mmu::mmu_versions,
            mmu::mmu_detecter,
            mmu::mmu_flasher,
            maj::maj_verifier,
            maj::maj_installer,
            maj::maj_echec_precedent,
            themes::themes_bibliotheque,
            themes::theme_enregistrer,
            themes::theme_sources,
            themes::theme_fichier,
            themes::theme_supprimer,
            themes::themes_categories,
            themes::theme_exporter,
            themes::themes_imprimante,
            themes::theme_envoyer,
            themes::theme_retirer,
            themes::themes_cle,
            langue,
            quitter,
            fichier_recu
        ])
        // un projet du Stylo pas enregistré : la fenêtre demande avant de se fermer (stylo.rs)
        .on_window_event(|fenetre, evenement| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = evenement {
                use tauri::Manager;
                if !stylo::fermeture_demandee(fenetre.app_handle()) {
                    api.prevent_close();
                }
            }
        })
        // « Ouvrir avec » sous Windows et Linux : le projet est dans la ligne de commande (Android n'en a pas : on ouvre un
        // projet depuis l'application)
        .setup(|_app| {
            #[cfg(desktop)]
            stylo::confier(_app.handle(), std::env::args().skip(1).map(std::path::PathBuf::from));
            // les fichiers de la page copiés à la session précédente (fichier_recu)
            #[cfg(mobile)]
            if let Ok(cache) = tauri::Manager::path(_app).app_cache_dir() {
                let _ = std::fs::remove_dir_all(cache.join("recus"));
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("impossible de démarrer OneDrop PrintForge")
        .run(|app, evenement| {
            #[cfg(mobile)]
            let _ = (app, evenement); // rien à retenir ni à ouvrir sur Android
            // ⌘Q (ou quitter depuis le Dock) ne passe pas par la fermeture de la fenêtre : même question, mêmes 3 s. Une
            // sortie voulue par l'application (mise à jour : un code est donné) n'est pas retenue, la sauvegarde garde tout.
            // Android : l'activité fermée par le système n'a plus de page pour poser la question ; la retenir laisserait un
            // processus sans fenêtre, et la sauvegarde garde déjà le travail.
            #[cfg(desktop)]
            if let tauri::RunEvent::ExitRequested { api, code: None, .. } = &evenement {
                if !stylo::fermeture_demandee(app) {
                    api.prevent_exit();
                }
            }
            // « Ouvrir avec » sur Mac : le Finder confie le projet à l'application, ouverte ou non
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = &evenement {
                stylo::confier(app, urls.iter().filter_map(|u| u.to_file_path().ok()));
            }
        });
}

#[cfg(test)]
mod tests {
    #[test]
    fn fichier_de_la_page_recu_par_morceaux() {
        let dossier = std::env::temp_dir().join(format!("printforge-recus-{}", std::process::id()));
        // le nom de la page n'est jamais un chemin, ni un fichier caché
        let c = super::recevoir(&dossier, "../../Benchy été.bgcode", 0, b"GCDE").unwrap();
        assert_eq!(c, dossier.join("_.._Benchy été.bgcode"));
        assert_eq!(super::recevoir(&dossier, "/etc/passwd", 0, b"x").unwrap(), dossier.join("_etc_passwd"));
        assert!(super::recevoir(&dossier, "...", 0, b"x").is_err());
        // un nom très long (3 octets par caractère) : 200 octets au plus, coupé entre deux caractères, extension gardée
        let long = super::recevoir(&dossier, &format!("{}.gcode", "打印".repeat(100)), 0, b"G28").unwrap();
        let nom = long.file_name().unwrap().to_str().unwrap();
        assert!(nom.len() <= 200 && nom.ends_with("印.gcode"), "{nom}");
        assert_eq!(super::court("abc"), "abc");
        // dans l'ordre, puis recommencé ; un morceau hors d'ordre est refusé
        super::recevoir(&dossier, "a.gcode", 0, b"G28\n").unwrap();
        super::recevoir(&dossier, "a.gcode", 4, b"G1 X1\n").unwrap();
        assert_eq!(std::fs::read(dossier.join("a.gcode")).unwrap(), b"G28\nG1 X1\n");
        assert!(super::recevoir(&dossier, "a.gcode", 4, b"M84").is_err());
        super::recevoir(&dossier, "a.gcode", 0, b"M84").unwrap();
        assert_eq!(std::fs::read(dossier.join("a.gcode")).unwrap(), b"M84");
        // un autre fichier n'efface pas le premier (G-code et MIDI choisis l'un après l'autre)
        super::recevoir(&dossier, "b.mid", 0, b"MThd").unwrap();
        assert!(dossier.join("a.gcode").is_file());
        assert!(super::recevoir(&dossier, "gros.gcode", super::RECU_MAX, b"x").unwrap_err().contains("500"));
        std::fs::remove_dir_all(&dossier).unwrap();
    }
}
