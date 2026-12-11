/* Mises à jour de l’application : le manifeste publié dans le dépôt OneDrop3D/mises-a-jour, au même format que celui
 * de Multibook. Pas encore publié (404) ou pas de connexion : pas de bandeau, rien à signaler. */
use crate::{client, telecharger};
use serde_json::{json, Value};
use std::fs;
use std::time::Duration;
use tauri::{AppHandle, Manager};

const MANIFESTE: &str = "https://raw.githubusercontent.com/OneDrop3D/mises-a-jour/main/printforge.json";
/// Lu en plus avec « Recevoir les versions bêta » : même format, "channel": "beta".
const MANIFESTE_BETA: &str = "https://raw.githubusercontent.com/OneDrop3D/mises-a-jour/main/printforge-beta.json";

/// Les installateurs ne viennent que de nos releases (publier.py du Publieur) :
/// https://github.com/OneDrop3D/mises-a-jour/releases/download/printforge-<version>/<nom>.
const RELEASES: &str = "https://github.com/OneDrop3D/mises-a-jour/releases/download/printforge-";
/// Au-delà, un manifeste faux ferait tout lire en mémoire : nos installateurs font moins de 100 Mo.
const TAILLE_MAX: u64 = 500_000_000;

/// Un installateur acceptable : de nos releases (hôte, dépôt, produit), le nom du fichier celui du manifeste, avec
/// l'extension de ce système (jamais un script, que le système lancerait en l'ouvrant), une taille raisonnable.
fn fichier_permis(systeme: &str, url: &str, nom: &str, taille: u64) -> bool {
    let extension = match systeme {
        "macos-arm64" => ".dmg",
        "windows-x64" => ".exe",
        "linux-x64-deb" => ".deb",
        "linux-x64-rpm" => ".rpm",
        "linux-x64-appimage" => ".AppImage",
        _ => return false,
    };
    let Some((etiquette, fichier)) = url.strip_prefix(RELEASES).and_then(|r| r.split_once('/')) else { return false };
    let sur = |t: &str, autres: &str| !t.is_empty() && t.chars().all(|c| c.is_ascii_alphanumeric() || autres.contains(c));
    sur(etiquette, ".-") && sur(nom, "._-+") && !nom.starts_with('.') && fichier == nom && nom.ends_with(extension) && taille > 0 && taille <= TAILLE_MAX
}

/// La clé de ce système dans « files » du manifeste.
fn plateforme() -> Option<&'static str> {
    if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        Some("macos-arm64")
    } else if cfg!(all(windows, target_arch = "x86_64")) {
        Some("windows-x64")
    } else if cfg!(all(target_os = "linux", target_arch = "x86_64")) {
        linux()
    } else {
        None
    }
}

/// Linux : le paquet d’où vient l’application, que Tauri inscrit dans le programme en le construisant. Lancée hors
/// paquet (cargo run) : pas de mise à jour.
fn linux() -> Option<&'static str> {
    use tauri::utils::{config::BundleType, platform::bundle_type};
    match bundle_type() {
        Some(BundleType::Deb) => Some("linux-x64-deb"),
        Some(BundleType::Rpm) => Some("linux-x64-rpm"),
        Some(BundleType::AppImage) => Some("linux-x64-appimage"),
        _ if std::env::var_os("APPIMAGE").is_some() => Some("linux-x64-appimage"),
        _ => None,
    }
}

/// 1.18.9 et 1.18.9.0 sont la même version ; un morceau non numérique compte pour 0.
fn cle_version(v: &str) -> Vec<u64> {
    let mut cle: Vec<u64> = v.split(['.', '-']).map(|x| x.parse().unwrap_or(0)).collect();
    while cle.last() == Some(&0) {
        cle.pop();
    }
    cle
}

/// Un manifeste, ou None s’il n’est pas encore publié.
fn lire(adresse: &str) -> Result<Option<Value>, String> {
    let mut r = client(Duration::from_secs(15)).get(adresse).call().map_err(|e| tr!("Pas de connexion à GitHub ({e}).", "No connection to GitHub ({e})."))?;
    match r.status().as_u16() {
        404 => Ok(None),
        200 => {
            let texte = r.body_mut().read_to_string().map_err(|e| e.to_string())?;
            serde_json::from_str(&texte).map(Some).map_err(|_| tr!("Manifeste de mise à jour illisible.", "Unreadable update manifest."))
        }
        code => Err(tr!("GitHub a répondu {code}.", "GitHub answered {code}.")),
    }
}

/// Le manifeste à proposer, ou None si rien n’est publié. Le manifeste bêta absent, illisible ou injoignable est
/// ignoré : il ne bloque jamais la version stable.
fn manifeste(beta: bool) -> Result<Option<Value>, String> {
    Ok(retenu(lire(MANIFESTE)?, beta, || lire(MANIFESTE_BETA).ok().flatten()))
}

/// Le stable ; avec les versions bêta, le bêta s’il a un fichier pour ce système et une version plus haute (à égalité,
/// le stable). Sans les bêta, le manifeste bêta n’est même pas lu.
fn retenu(stable: Option<Value>, avec_beta: bool, lire_beta: impl FnOnce() -> Option<Value>) -> Option<Value> {
    let beta = avec_beta.then(lire_beta).flatten().filter(|b| plateforme().is_some_and(|p| b["files"][p].is_object()));
    // None < Some : sans manifeste stable publié, la bêta passe
    let version = |m: &Option<Value>| m.as_ref().map(|m| cle_version(m["version"].as_str().unwrap_or("")));
    if version(&beta) > version(&stable) { beta } else { stable }
}

/// La version publiée si elle est plus récente que celle-ci et existe pour ce système ; sinon null. `beta` : le choix
/// « Recevoir les versions bêta » de l’interface.
#[tauri::command(async)]
pub fn maj_verifier(app: AppHandle, beta: bool) -> Result<Value, String> {
    let Some(m) = manifeste(beta)? else { return Ok(Value::Null) };
    let nouvelle = m["version"].as_str().unwrap_or("");
    let pour_ce_systeme = plateforme().is_some_and(|p| m["files"].get(p).is_some());
    if !pour_ce_systeme || cle_version(nouvelle) <= cle_version(&app.package_info().version.to_string()) {
        return Ok(Value::Null);
    }
    Ok(json!({ "version": nouvelle, "notes": m["notes"], "page": m["page"], "beta": m["channel"] == "beta" }))
}

/// Télécharge l’installateur dans Téléchargements, vérifie sa taille et son empreinte, puis l’ouvre. Une AppImage
/// remplace celle qui tourne, puis l’application redémarre (`redemarre`). `chemin` : le fichier écrit.
#[tauri::command(async)]
pub fn maj_installer(app: AppHandle, beta: bool) -> Result<Value, String> {
    let m = manifeste(beta)?.ok_or_else(|| tr!("Aucune mise à jour n’est publiée.", "No update is published."))?;
    let systeme = plateforme().ok_or_else(|| tr!("Pas de mise à jour pour ce système.", "No update for this system."))?;
    let f = &m["files"][systeme];
    let nom = f["name"].as_str().unwrap_or("");
    if nom.is_empty() || nom.starts_with('.') || nom.contains(['/', '\\']) {
        return Err(tr!("Manifeste de mise à jour invalide.", "Invalid update manifest."));
    }
    let (url, taille) = (f["url"].as_str().unwrap_or(""), f["size"].as_u64().unwrap_or(0));
    if !fichier_permis(systeme, url, nom, taille) {
        return Err(tr!(
            "Mise à jour refusée : le fichier ne vient pas des publications OneDrop3D.",
            "Update refused: the file does not come from the OneDrop3D releases."
        ));
    }
    // taille et empreinte : celles du manifeste, lu lui aussi dans notre dépôt (MANIFESTE)
    let octets = telecharger(url, taille, f["sha256"].as_str().unwrap_or(""))?;
    #[cfg(target_os = "linux")]
    if systeme == "linux-x64-appimage" {
        if let Some(cible) = remplacer_appimage(&octets) {
            // le temps que la page affiche le message
            let app = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(2500));
                app.restart();
            });
            return Ok(json!({ "chemin": cible, "redemarre": true }));
        }
    }
    let chemin = app.path().download_dir().map_err(|e| e.to_string())?.join(nom);
    fs::write(&chemin, &octets).map_err(|e| tr!("Enregistrement impossible dans Téléchargements : {e}", "Could not save to Downloads: {e}"))?;
    #[cfg(target_os = "linux")]
    if systeme == "linux-x64-appimage" {
        // pas remplaçable sur place (dossier en lecture seule) : la nouvelle, prête à lancer, montrée dans son dossier
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&chemin, fs::Permissions::from_mode(0o755));
        let _ = tauri_plugin_opener::reveal_item_in_dir(&chemin);
        return Ok(json!({ "chemin": chemin, "redemarre": false }));
    }
    tauri_plugin_opener::open_path(&chemin, None::<&str>)
        .map_err(|e| tr!("L’installateur est dans Téléchargements, mais n’a pas pu être ouvert : {e}", "The installer is in Downloads, but could not be opened: {e}"))?;
    Ok(json!({ "chemin": chemin, "redemarre": false }))
}

/// La nouvelle AppImage à la place de celle qui tourne (même fichier, donc mêmes raccourcis) : écrite à côté puis
/// renommée, jamais à moitié écrite. Le programme en cours garde l’ancienne jusqu’à sa fermeture. None : dossier où
/// l’on ne peut pas écrire, ou ce n’est pas une AppImage.
#[cfg(target_os = "linux")]
fn remplacer_appimage(octets: &[u8]) -> Option<String> {
    use std::os::unix::fs::PermissionsExt;
    // « \x7fELF », puis « AI » et 2 (AppImage de type 2) aux octets 8 à 10
    if !octets.starts_with(b"\x7fELF") || octets.get(8..11) != Some(b"AI\x02".as_slice()) {
        return None;
    }
    let cible = std::path::PathBuf::from(std::env::var_os("APPIMAGE")?);
    let neuf = cible.with_file_name(".OneDrop-PrintForge-mise-a-jour.AppImage");
    let ecrire = || -> std::io::Result<()> {
        fs::write(&neuf, octets)?;
        fs::set_permissions(&neuf, fs::Permissions::from_mode(0o755))?;
        fs::rename(&neuf, &cible)
    };
    if ecrire().is_err() {
        let _ = fs::remove_file(&neuf);
        return None;
    }
    Some(cible.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::cle_version as v;

    #[test]
    fn comparaison_des_versions() {
        assert!(v("0.1.1") > v("0.1.0"));
        assert!(v("0.10.0") > v("0.9.9"));
        assert!(v("1.0") > v("0.99.99"));
        assert_eq!(v("1.18.9"), v("1.18.9.0"));
        assert!(v("0.1.0") <= v("0.1.0"));
    }

    #[test]
    fn fichiers_de_nos_releases_seulement() {
        use super::fichier_permis as ok;
        let r = "https://github.com/OneDrop3D/mises-a-jour/releases/download/printforge-v0.1.14/";
        assert!(ok("macos-arm64", &format!("{r}OneDrop-PrintForge-0.1.14-mac-arm64.dmg"), "OneDrop-PrintForge-0.1.14-mac-arm64.dmg", 9_000_000));
        assert!(ok("windows-x64", &format!("{r}OneDrop-PrintForge_0.1.14_x64-setup.exe"), "OneDrop-PrintForge_0.1.14_x64-setup.exe", 5_000_000));
        assert!(ok("linux-x64-rpm", &format!("{r}OneDrop-PrintForge-0.1.13-1.x86_64.rpm"), "OneDrop-PrintForge-0.1.13-1.x86_64.rpm", 5_000_000));
        let dmg = "x.dmg";
        for url in [
            "https://github.com/Autre/mises-a-jour/releases/download/printforge-v1/x.dmg", // autre compte
            "https://github.com/OneDrop3D/autre/releases/download/printforge-v1/x.dmg",    // autre dépôt
            "https://github.com/OneDrop3D/mises-a-jour/releases/download/multibook-v1/x.dmg", // autre produit
            "https://github.com.evil.fr/OneDrop3D/mises-a-jour/releases/download/printforge-v1/x.dmg",
            "http://github.com/OneDrop3D/mises-a-jour/releases/download/printforge-v1/x.dmg",
            "https://github.com/OneDrop3D/mises-a-jour/releases/download/printforge-v1/../../x/x.dmg",
            "https://github.com/OneDrop3D/mises-a-jour/releases/download/printforge-v1/y.dmg", // pas le nom annoncé
        ] {
            assert!(!ok("macos-arm64", url, dmg, 1000), "{url}");
        }
        let r1 = "https://github.com/OneDrop3D/mises-a-jour/releases/download/printforge-v1/";
        assert!(!ok("macos-arm64", &format!("{r1}x.command"), "x.command", 1000), "script exécuté à l'ouverture");
        assert!(!ok("macos-arm64", &format!("{r1}x.dmg"), "x.dmg", 0));
        assert!(!ok("macos-arm64", &format!("{r1}x.dmg"), "x.dmg", 600_000_000));
        assert!(!ok("macos-arm64", &format!("{r1}x.dmg?a=b.dmg"), "x.dmg?a=b.dmg", 1000));
    }

    #[test]
    fn versions_beta() {
        use serde_json::{json, Value};
        let Some(p) = super::plateforme() else { return }; // pas de mise à jour pour ce système
        let manifeste = |version: &str, fichier: bool| {
            let mut m = json!({ "version": version, "files": {} });
            if fichier {
                m["files"][p] = json!({ "name": "OneDrop-PrintForge.dmg" });
            }
            Some(m)
        };
        let stable = manifeste("0.1.11", true);
        let choix = |beta: Option<Value>| super::retenu(stable.clone(), true, || beta).unwrap()["version"].clone();
        // sans les bêta, le manifeste bêta n’est même pas lu
        assert_eq!(super::retenu(stable.clone(), false, || panic!("lu sans les bêta")), stable);
        // avec : la bêta plus haute, qui a un fichier pour ce système
        assert_eq!(choix(manifeste("0.1.12", true)), "0.1.12");
        // ignorée sans fichier pour ce système, à égalité ou absente (404)
        assert_eq!(choix(manifeste("0.1.12", false)), "0.1.11");
        assert_eq!(choix(manifeste("0.1.11", true)), "0.1.11");
        assert_eq!(choix(None), "0.1.11");
        // sans version stable publiée, la bêta seule
        assert_eq!(super::retenu(None, true, || manifeste("0.1.12", true)).unwrap()["version"], "0.1.12");
    }
}
