#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
/* OneDrop PrintForge : le compagnon des CORE One qui ont le firmware OneDrop3D. Un module par partie : l’imprimante
 * et l’envoi de fichiers (PrusaLink), la musique, le tracé au stylo, le firmware (clé USB ou réseau), celui du MMU3
 * (port USB du MMU), les mises à jour de l’application. */
use std::sync::atomic::AtomicBool;

/// La langue des messages, donnée par l'interface (commande `langue`) avant tout autre appel : anglais, ou français.
static ANGLAIS: AtomicBool = AtomicBool::new(false);

/// Un message dans la langue de l'interface : `tr!("Fichier illisible : {e}", "Unreadable file: {e}")`.
macro_rules! tr {
    ($fr:literal, $en:literal $(, $a:expr)* $(,)?) => {
        if crate::ANGLAIS.load(std::sync::atomic::Ordering::Relaxed) { format!($en $(, $a)*) } else { format!($fr $(, $a)*) }
    };
}

mod firmware;
mod imprimante;
mod maj;
mod mmu;
mod musique;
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

fn main() {
    tauri::Builder::default()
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
            langue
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
        // « Ouvrir avec » sous Windows et Linux : le projet est dans la ligne de commande
        .setup(|app| {
            stylo::confier(app.handle(), std::env::args().skip(1).map(std::path::PathBuf::from));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("impossible de démarrer OneDrop PrintForge")
        .run(|app, evenement| {
            // ⌘Q (ou quitter depuis le Dock) ne passe pas par la fermeture de la fenêtre : même question, mêmes 3 s. Une
            // sortie voulue par l'application (mise à jour : un code est donné) n'est pas retenue, la sauvegarde garde tout.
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
