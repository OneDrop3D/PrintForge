/* Mises à jour de l’application, comme celles de Multibook (dont ce fichier reprend la mécanique : son maj.rs) : le
 * manifeste publié dans le dépôt OneDrop3D/mises-a-jour (pas encore publié, ou hors ligne : pas de bandeau) ; le
 * fichier de ce système, pris seulement dans nos publications (PF-07), téléchargé avec sa progression et vérifié
 * (taille, SHA-256) ; puis « Mettre à jour » : PrintForge prépare tout pendant qu’il tourne encore, se ferme, et un
 * petit script détaché met la nouvelle version à la place et la relance. Repli (dossier non modifiable, vérification
 * ratée, paquet .deb ou .rpm) : comme avant, l’installateur est mis dans Téléchargements et ouvert, avec la raison.
 * Android : une application ne se remplace pas elle-même ; l’APK de nos publications s’ouvre dans le navigateur, qui le
 * télécharge, et Android l’installe par-dessus (la mécanique de remplacement ne sert qu’à l’ordinateur). */
#![cfg_attr(mobile, allow(dead_code, unreachable_code, unused_variables))]
use crate::{client, telecharger_avec};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::ipc::Channel;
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
        "android-arm64" => ".apk",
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
    } else if cfg!(all(target_os = "android", target_arch = "aarch64")) {
        Some("android-arm64")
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

/// Le fichier de ce système dans le manifeste : son adresse, son nom, sa taille et son empreinte, s’il vient de nos
/// publications (PF-07) ; sinon le refus.
fn fichier_du_manifeste<'a>(m: &'a Value, systeme: &str) -> Result<(&'a str, &'a str, u64, &'a str), String> {
    let f = &m["files"][systeme];
    let nom = f["name"].as_str().unwrap_or("");
    let sha = f["sha256"].as_str().unwrap_or("");
    if nom.is_empty() || nom.starts_with('.') || nom.contains(['/', '\\']) || sha.len() != 64 || !sha.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err(tr!("Manifeste de mise à jour invalide.", "Invalid update manifest."));
    }
    let (url, taille) = (f["url"].as_str().unwrap_or(""), f["size"].as_u64().unwrap_or(0));
    if !fichier_permis(systeme, url, nom, taille) {
        return Err(tr!(
            "Mise à jour refusée : le fichier ne vient pas des publications OneDrop3D.",
            "Update refused: the file does not come from the OneDrop3D releases."
        ));
    }
    Ok((url, nom, taille, sha))
}

/// « Mettre à jour » : télécharge et vérifie le fichier de ce système (progression : `{ fait, total }` en octets), puis
/// `{ mode: "redemarrage" }` (PrintForge se ferme et le script le relance dans la nouvelle version) ou, en repli,
/// `{ mode: "manuel", chemin, raison }` (l’installateur est dans Téléchargements et s’ouvre, comme avant).
#[tauri::command(async)]
pub fn maj_installer(app: AppHandle, beta: bool, progression: Channel<Value>) -> Result<Value, String> {
    let m = manifeste(beta)?.ok_or_else(|| tr!("Aucune mise à jour n’est publiée.", "No update is published."))?;
    let systeme = plateforme().ok_or_else(|| tr!("Pas de mise à jour pour ce système.", "No update for this system."))?;
    let (url, nom, taille, sha) = fichier_du_manifeste(&m, systeme)?;
    // Android : l’adresse, vérifiée ci-dessus (nos publications, en https, un .apk), s’ouvre dans le navigateur. Android
    // n’installe par-dessus PrintForge qu’un APK signé de la même clé, et jamais une version plus ancienne.
    #[cfg(mobile)]
    {
        use tauri_plugin_opener::OpenerExt;
        app.opener().open_url(url, None::<&str>).map_err(|e| tr!("Le navigateur n’a pas pu s’ouvrir : {e}", "The browser could not open: {e}"))?;
        return Ok(json!({ "mode": "navigateur", "nom": nom }));
    }
    // taille et empreinte : celles du manifeste, lu lui aussi dans notre dépôt (MANIFESTE) ; rien n’est écrit avant
    let octets = telecharger_avec(url, taille, sha, &mut |fait| {
        let _ = progression.send(json!({ "fait": fait, "total": taille }));
    })?;
    let dossier = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("mises-a-jour");
    let _ = fs::remove_dir_all(&dossier); // les versions précédentes
    fs::create_dir_all(&dossier).map_err(|e| e.to_string())?;
    let fichier = dossier.join(nom);
    fs::write(&fichier, &octets).map_err(|e| tr!("Mise à jour impossible à enregistrer : {e}", "Could not save the update: {e}"))?;
    let contexte = Contexte::reel(&app, fichier.clone())?;
    match decider(preparer(&contexte)) {
        Plan::Relance(script) => {
            lancer_detache(&script)?;
            // la réponse part d’abord, et la page a le temps de dire que l’application se ferme
            let a = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(1500));
                a.exit(0);
            });
            Ok(json!({ "mode": "redemarrage" }))
        }
        Plan::Manuel(raison) => repli(&app, &fichier, &raison),
    }
}

/// Une préparation ratée (image illisible, autre application, signature cassée…) n’empêche pas de mettre à jour : on
/// revient à l’installation à la main, raison dite.
fn decider(preparation: Result<Plan, String>) -> Plan {
    preparation.unwrap_or_else(Plan::Manuel)
}

/// Le comportement d’avant : l’installateur dans Téléchargements, ouvert (une AppImage : montrée, prête à lancer ; un
/// paquet Linux : ouvert dans l’installeur du système).
fn repli(app: &AppHandle, fichier: &Path, raison: &str) -> Result<Value, String> {
    let chemin = app.path().download_dir().map_err(|e| e.to_string())?.join(fichier.file_name().unwrap_or_default());
    fs::copy(fichier, &chemin).map_err(|e| tr!("Enregistrement impossible dans Téléchargements : {e}", "Could not save to Downloads: {e}"))?;
    let reponse = json!({ "mode": "manuel", "chemin": chemin, "raison": raison });
    #[cfg(target_os = "linux")]
    {
        let extension = chemin.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
        if extension == "appimage" {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&chemin, fs::Permissions::from_mode(0o755));
            let _ = tauri_plugin_opener::reveal_item_in_dir(&chemin);
            return Ok(reponse);
        }
        if (extension == "deb" || extension == "rpm") && ouvrir_paquet_linux(&chemin) {
            return Ok(reponse);
        }
    }
    tauri_plugin_opener::open_path(&chemin, None::<&str>)
        .map_err(|e| tr!("L’installateur est dans Téléchargements, mais n’a pas pu être ouvert : {e}", "The installer is in Downloads, but could not be opened: {e}"))?;
    Ok(reponse)
}

/* ------------------------------------------------------------------ *
 *  « Mettre à jour » : repris de Multibook (src-tauri/src/maj.rs)
 *
 *  Règle d'or : l'utilisateur ne reste JAMAIS sans application.
 *    - macOS : l'image disque est montée sans s'afficher, la nouvelle OneDrop PrintForge.app copiée à côté de
 *      l'ancienne (« …app.nouvelle »), vérifiée (identifiant, version, exécutable, signature), débarrassée de sa
 *      quarantaine ; l'image est démontée AVANT de quitter. Le script n'a plus qu'à échanger deux noms : l'ancienne
 *      devient « …app.ancienne » et n'est effacée qu'une fois la nouvelle VUE en train de tourner. Si l'échange ou le
 *      démarrage échoue, l'ancienne reprend sa place et est relancée, l'image s'ouvre dans le Finder et la raison est
 *      gardée pour le démarrage suivant (maj_echec_precedent). Sans droit d'écriture dans le dossier de
 *      l'application : repli (installation à la main).
 *    - Windows : l'installeur NSIS en silencieux, en mode mise à jour (/S /UPDATE : sans désinstaller l'ancienne
 *      version d'abord), après la fermeture ; PrintForge est ensuite relancé (l'ancienne version reste en place si
 *      l'installeur échoue, et il s'ouvre alors à l'écran).
 *    - Linux : une AppImage remplace l'ancienne (même mécanique que macOS) ; un .deb ou .rpm : repli, ouvert dans
 *      l'installeur du système.
 * ------------------------------------------------------------------ */

/// Ce que `maj_installer` a décidé de faire
enum Plan {
    /// un script détaché fait le remplacement : PrintForge doit se fermer
    Relance(PathBuf),
    /// rien n'est remplacé automatiquement : repli, avec la raison
    Manuel(String),
}

/// tout ce dont la préparation a besoin (réglable pour les essais)
#[allow(dead_code)]
struct Contexte {
    fichier: PathBuf,
    actuelle: String,
    identifiant: String,
    exe: PathBuf,
    travail: PathBuf,
    pid: u32,
    /// secondes d'attente de la fermeture de PrintForge, puis abandon
    attente_sortie: u32,
    /// secondes pour voir la nouvelle version tourner, sinon retour arrière
    attente_demarrage: u32,
    /// commande qui relance `$CIBLE` (macOS : open -n)
    ouvrir: String,
}

impl Contexte {
    fn reel(app: &AppHandle, fichier: PathBuf) -> Result<Self, String> {
        let travail = app.path().app_cache_dir().map_err(|e| e.to_string())?;
        Ok(Contexte {
            fichier,
            actuelle: app.package_info().version.to_string(),
            identifiant: app.config().identifier.clone(),
            exe: std::env::current_exe().map_err(|e| e.to_string())?,
            travail,
            pid: std::process::id(),
            attente_sortie: 60,
            attente_demarrage: 20,
            // `open` est celui du Mac (Launch Services) : sous Linux, il n'existe pas ou fait tout autre chose
            // (openvt, xdg-open sans -n), la nouvelle AppImage ne démarrait jamais et la mise à jour revenait
            // en arrière à chaque fois. L'AppImage se lance elle-même. Windows a son propre script.
            ouvrir: if cfg!(target_os = "macos") { "open -n \"$CIBLE\"".into() } else { "nohup \"$CIBLE\" >/dev/null 2>&1 &".into() },
        })
    }
    fn journal(&self) -> PathBuf {
        self.travail.join("maj.log")
    }
    fn echec(&self) -> PathBuf {
        self.travail.join("maj-echec.txt")
    }
}

/// 'texte' pour le shell
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn q(s: &Path) -> String {
    format!("'{}'", s.to_string_lossy().replace('\'', "'\\''"))
}

/// Un chemin pris à la lettre dans le motif de `pgrep -f`, qui est une expression régulière étendue. Un
/// dossier « Applications (perso) » ne correspondait à rien : la nouvelle version passait pour ne pas
/// démarrer alors qu'elle tournait, le script la retirait et relançait l'ancienne à côté d'elle.
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn a_la_lettre(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 8);
    for c in s.chars() {
        if "\\.[]()*+?{}|^$".contains(c) {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

/// Le script de remplacement (macOS et Linux). Il attend la fin de PrintForge,
/// échange l'ancienne et la nouvelle, relance, et revient en arrière si la
/// nouvelle ne démarre pas.
#[cfg(any(target_os = "macos", target_os = "linux"))]
struct Remplacement<'a> {
    c: &'a Contexte,
    cible: &'a Path,
    nouvelle: &'a Path,
    /// reconnaît le processus de la nouvelle version (pgrep -f)
    motif: String,
    /// commande lancée si la mise à jour échoue, pour finir à la main
    apres_echec: String,
    quarantaine: bool,
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
impl Remplacement<'_> {
    fn ancienne(&self) -> PathBuf {
        let mut n = self.cible.as_os_str().to_owned();
        n.push(".ancienne");
        PathBuf::from(n)
    }

    fn script(&self) -> String {
        let c = self.c;
        let dossier_maj = c.fichier.parent().unwrap_or(&c.travail);
        let quarantaine = if self.quarantaine { "xattr -dr com.apple.quarantine \"$CIBLE\" 2>/dev/null" } else { ":" };
        // les raisons d'un retour arrière, montrées au démarrage suivant (maj_echec_precedent), dans la langue de la page
        let mise_de_cote = tr!("L'ancienne version n'a pas pu être mise de côté : elle est restée en place.", "The old version could not be set aside: it stayed in place.");
        let pas_en_place = tr!("La nouvelle version n'a pas pu être mise en place : l'ancienne a été remise.", "The new version could not be put in place: the old one was restored.");
        let ne_demarre_pas = tr!("La nouvelle version ne démarre pas : l'ancienne a été remise.", "The new version does not start: the old one was restored.");
        format!(
            r##"#!/bin/sh
# Mise à jour de OneDrop PrintForge : remplacement de l'application, voir maj.rs
PID={pid}
CIBLE={cible}
NOUVELLE={nouvelle}
ANCIENNE={ancienne}
MOTIF={motif}
JOURNAL={journal}
ECHEC={echec}
DOSSIER={dossier}
journal() {{ printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >> "$JOURNAL"; }}
lancer() {{
  {ouvrir}
}}
echec() {{ journal "ÉCHEC : $*"; printf '%s\n' "$*" > "$ECHEC"; }}
# la mise à jour a échoué : on remet l'ancienne version, on la relance, on aide à finir à la main
retour() {{
  if [ ! -e "$CIBLE" ] && [ -e "$ANCIENNE" ]; then mv "$ANCIENNE" "$CIBLE"; fi
  rm -rf "$NOUVELLE"
  lancer
  {apres_echec}
}}

journal "attente de la fermeture de PrintForge ($PID)"
n=0
while kill -0 "$PID" 2>/dev/null; do
  n=$((n+1))
  if [ "$n" -gt {max_sortie} ]; then
    journal "PrintForge ne s'est pas fermé : mise à jour abandonnée, rien n'a été modifié"
    rm -rf "$NOUVELLE"
    exit 0
  fi
  sleep 0.2
done

rm -rf "$ANCIENNE"
if ! mv "$CIBLE" "$ANCIENNE" 2>>"$JOURNAL"; then
  echec "{mise_de_cote}"
  retour
  exit 1
fi
if ! mv "$NOUVELLE" "$CIBLE" 2>>"$JOURNAL"; then
  echec "{pas_en_place}"
  retour
  exit 1
fi
{quarantaine}
journal "nouvelle version en place, lancement"
lancer
# la nouvelle version doit être VUE en train de tourner, sinon on revient en arrière
n=0
vue=0
while [ "$n" -lt {max_demarrage} ]; do
  if pgrep -f "$MOTIF" >/dev/null 2>&1; then vue=1; break; fi
  sleep 0.2
  n=$((n+1))
done
# et y rester : une version qui plante au démarrage est vue une seconde, pas trois
if [ "$vue" = 1 ]; then
  sleep 3
  pgrep -f "$MOTIF" >/dev/null 2>&1 || vue=0
fi
if [ "$vue" = 1 ]; then
  rm -rf "$ANCIENNE" "$DOSSIER"
  rm -f "$ECHEC"
  journal "mise à jour terminée"
  exit 0
fi
echec "{ne_demarre_pas}"
rm -rf "$CIBLE.echec"
mv "$CIBLE" "$CIBLE.echec" 2>>"$JOURNAL"
mv "$ANCIENNE" "$CIBLE" 2>>"$JOURNAL"
rm -rf "$CIBLE.echec"
retour
"##,
            pid = c.pid,
            cible = q(self.cible),
            nouvelle = q(self.nouvelle),
            ancienne = q(&self.ancienne()),
            motif = format!("'{}'", a_la_lettre(&self.motif).replace('\'', "'\\''")),
            journal = q(&c.journal()),
            echec = q(&c.echec()),
            dossier = q(dossier_maj),
            ouvrir = c.ouvrir,
            apres_echec = self.apres_echec,
            max_sortie = c.attente_sortie * 5,
            max_demarrage = c.attente_demarrage * 5,
            quarantaine = quarantaine,
        )
    }

    fn ecrire(&self) -> Result<PathBuf, String> {
        use std::os::unix::fs::PermissionsExt;
        let chemin = self.c.travail.join("maj-installer.sh");
        fs::write(&chemin, self.script()).map_err(|e| tr!("Script de mise à jour : {e}", "Update script: {e}"))?;
        fs::set_permissions(&chemin, fs::Permissions::from_mode(0o755)).map_err(|e| e.to_string())?;
        Ok(chemin)
    }
}

/// Le dossier qui reçoit la copie doit être modifiable par l'utilisateur (repris de Cairn : sans libc)
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn modifiable(dossier: &Path) -> bool {
    // y créer (et donc y renommer) des éléments
    let essai = dossier.join(".printforge-essai-ecriture");
    fs::File::create(&essai).is_ok_and(|_| fs::remove_file(&essai).is_ok())
}

#[cfg(target_os = "macos")]
fn commande_ok(prog: &str, args: &[&std::ffi::OsStr]) -> Result<std::process::Output, String> {
    let s = std::process::Command::new(prog).args(args).output().map_err(|e| format!("{prog} : {e}"))?;
    if s.status.success() {
        Ok(s)
    } else {
        // hdiutil ajoute un avertissement d'obsolescence : il n'apprend rien à l'utilisateur
        let err = String::from_utf8_lossy(&s.stderr);
        let err: Vec<&str> = err.lines().filter(|l| !l.contains("WARNING") && !l.trim().is_empty()).collect();
        Err(format!("{prog} : {}", err.join(" ")))
    }
}

/// l'image disque montée, démontée quoi qu'il arrive
#[cfg(target_os = "macos")]
struct Montage(PathBuf);

#[cfg(target_os = "macos")]
impl Drop for Montage {
    fn drop(&mut self) {
        detacher(&self.0);
        let _ = fs::remove_dir(&self.0);
    }
}

#[cfg(target_os = "macos")]
fn detacher(point: &Path) {
    for essai in 0..4 {
        let mut cmd = std::process::Command::new("hdiutil");
        cmd.arg("detach").arg(point).arg("-quiet");
        if essai >= 2 {
            cmd.arg("-force");
        }
        if cmd.output().is_ok_and(|o| o.status.success()) {
            return;
        }
        // un montage qui n'existe plus n'est pas une erreur
        if !point.exists() || fs::read_dir(point).map_or(true, |mut d| d.next().is_none()) {
            return;
        }
        std::thread::sleep(Duration::from_millis(500));
    }
}

#[cfg(target_os = "macos")]
fn plist(info: &Path, cle: &str) -> Option<String> {
    let s = std::process::Command::new("plutil").args(["-extract", cle, "raw", "-o", "-"]).arg(info).output().ok()?;
    s.status.success().then(|| String::from_utf8_lossy(&s.stdout).trim().to_string()).filter(|v| !v.is_empty())
}

/// La signature est intègre. Une signature ad hoc (« - », celle de PrintForge sans identité) passe : seule une
/// application modifiée après sa signature est refusée.
#[cfg(target_os = "macos")]
fn signature_valide(app: &Path) -> bool {
    std::process::Command::new("codesign").args(["--verify", "--deep", "--strict"]).arg(app).output().is_ok_and(|o| o.status.success())
}

/// macOS : monte l'image, copie et vérifie la nouvelle application à côté de
/// l'ancienne, démonte. Ne touche pas à l'application en cours.
#[cfg(target_os = "macos")]
fn preparer_macos(c: &Contexte) -> Result<Plan, String> {
    // …/OneDrop PrintForge.app/Contents/MacOS/onedrop-printforge → …/OneDrop PrintForge.app
    let bundle = c.exe.parent().and_then(|p| p.parent()).and_then(|p| p.parent()).map(PathBuf::from);
    let Some(bundle) = bundle.filter(|b| b.extension().is_some_and(|e| e == "app") && b.is_dir()) else {
        return Ok(Plan::Manuel(tr!(
            "OneDrop PrintForge n’est pas lancé depuis une application installée.",
            "OneDrop PrintForge is not running from an installed application."
        )));
    };
    let parent = bundle.parent().ok_or("Dossier de l'application introuvable.")?.to_path_buf();
    if !modifiable(&parent) {
        return Ok(Plan::Manuel(tr!(
            "OneDrop PrintForge ne peut pas se remplacer lui-même : le dossier {} n’est pas modifiable par votre compte.",
            "OneDrop PrintForge cannot replace itself: the folder {} cannot be changed by your account.",
            parent.display()
        )));
    }
    let nom = bundle.file_name().ok_or("Nom de l'application introuvable.")?.to_os_string();
    let mut nouvelle_nom = nom.clone();
    nouvelle_nom.push(".nouvelle");
    let nouvelle = parent.join(nouvelle_nom);
    let mut ancienne_nom = nom.clone();
    ancienne_nom.push(".ancienne");
    // restes d'une tentative interrompue
    let _ = fs::remove_dir_all(&nouvelle);
    let _ = fs::remove_dir_all(parent.join(ancienne_nom));
    let _ = fs::remove_file(c.echec());
    fs::write(c.journal(), "").map_err(|e| e.to_string())?;

    let reussite = (|| -> Result<(), String> {
        // le point de montage est fixe : un montage oublié par une tentative précédente est démonté d'abord
        let point = c.travail.join("montage");
        if point.exists() {
            detacher(&point);
            let _ = fs::remove_dir(&point);
        }
        fs::create_dir_all(&point).map_err(|e| e.to_string())?;
        let montage = Montage(point.clone());
        commande_ok(
            "hdiutil",
            &["attach".as_ref(), "-nobrowse".as_ref(), "-readonly".as_ref(), "-noautoopen".as_ref(), "-noverify".as_ref(),
              "-mountpoint".as_ref(), point.as_os_str(), c.fichier.as_os_str()],
        )
        .map_err(|e| tr!("L’image disque n’a pas pu être montée ({e}).", "The disk image could not be mounted ({e})."))?;

        // l'application de l'image : celle qui porte le même nom, sinon la première
        let mut apps: Vec<PathBuf> = fs::read_dir(&point)
            .map_err(|e| e.to_string())?
            .flatten()
            .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
            .map(|e| e.path())
            .filter(|p| p.extension().is_some_and(|x| x == "app"))
            .collect();
        apps.sort_by_key(|p| p.file_name() != Some(nom.as_os_str()));
        let source = apps.first().ok_or_else(|| tr!("L’image disque ne contient aucune application.", "The disk image contains no application."))?.clone();

        commande_ok("ditto", &[source.as_os_str(), nouvelle.as_os_str()])
            .map_err(|e| tr!("La copie de la nouvelle version a échoué ({e}).", "Copying the new version failed ({e})."))?;
        drop(montage); // démonté tout de suite : plus rien ne dépend de l'image

        // la copie doit être une PrintForge plus récente, complète
        let info = nouvelle.join("Contents/Info.plist");
        let illisible = || tr!("La nouvelle version est illisible (Info.plist).", "The new version is unreadable (Info.plist).");
        let id = plist(&info, "CFBundleIdentifier").ok_or_else(illisible)?;
        if id != c.identifiant {
            return Err(tr!("L’application de l’image n’est pas OneDrop PrintForge ({id}).", "The application in the image is not OneDrop PrintForge ({id})."));
        }
        let v = plist(&info, "CFBundleShortVersionString").ok_or_else(illisible)?;
        if cle_version(&v) <= cle_version(&c.actuelle) {
            return Err(tr!(
                "L’image contient la version {v}, qui n’est pas plus récente que la vôtre ({}).",
                "The image contains version {v}, which is not newer than yours ({}).",
                c.actuelle
            ));
        }
        let exe = plist(&info, "CFBundleExecutable").ok_or_else(illisible)?;
        let exe = nouvelle.join("Contents/MacOS").join(exe);
        {
            use std::os::unix::fs::PermissionsExt;
            if !fs::metadata(&exe).is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0) {
                return Err(tr!("La nouvelle application est incomplète (exécutable absent).", "The new application is incomplete (no executable)."));
            }
        }
        // une signature cassée est refusée, sauf si l'application actuelle ne l'est déjà plus (non signée)
        if !signature_valide(&nouvelle) && signature_valide(&bundle) {
            return Err(tr!("La signature de la nouvelle version est invalide.", "The signature of the new version is invalid."));
        }
        // l'image téléchargée porte la quarantaine : sans cela, macOS redemanderait une autorisation
        let _ = std::process::Command::new("xattr").args(["-dr", "com.apple.quarantine"]).arg(&nouvelle).output();
        Ok(())
    })();
    if let Err(e) = reussite {
        let _ = fs::remove_dir_all(&nouvelle);
        return Err(e);
    }

    let r = Remplacement {
        c,
        cible: &bundle,
        nouvelle: &nouvelle,
        motif: format!("{}/Contents/MacOS/", bundle.display()),
        apres_echec: format!("open {}", q(&c.fichier)),
        quarantaine: true,
    };
    r.ecrire().map(Plan::Relance).inspect_err(|_| {
        let _ = fs::remove_dir_all(&nouvelle);
    })
}

/// Linux : une AppImage remplace l'ancienne ; un paquet .deb ou .rpm : repli (installeur du système).
#[cfg(target_os = "linux")]
fn preparer_linux(c: &Contexte) -> Result<Plan, String> {
    use std::os::unix::fs::PermissionsExt;
    let appimage = std::env::var_os("APPIMAGE").map(PathBuf::from);
    let est_appimage = c.fichier.extension().is_some_and(|e| e.eq_ignore_ascii_case("appimage"));
    let (Some(cible), true) = (appimage, est_appimage) else {
        return Ok(Plan::Manuel(tr!(
            "Un paquet s’installe avec l’installeur du système : suivez ses étapes (il peut demander votre mot de passe), puis relancez OneDrop PrintForge.",
            "A package is installed with the system installer: follow its steps (it may ask for your password), then restart OneDrop PrintForge."
        )));
    };
    let parent = cible.parent().ok_or("Dossier de l'AppImage introuvable.")?.to_path_buf();
    if !modifiable(&parent) || !cible.is_file() {
        return Ok(Plan::Manuel(tr!(
            "OneDrop PrintForge ne peut pas remplacer son fichier ({}).",
            "OneDrop PrintForge cannot replace its file ({}).",
            cible.display()
        )));
    }
    let mut n = cible.as_os_str().to_owned();
    n.push(".nouvelle");
    let nouvelle = PathBuf::from(n);
    let _ = fs::remove_file(&nouvelle);
    let _ = fs::remove_file(c.echec());
    fs::write(c.journal(), "").map_err(|e| e.to_string())?;
    fs::copy(&c.fichier, &nouvelle).map_err(|e| {
        let _ = fs::remove_file(&nouvelle);
        tr!("La copie de la nouvelle AppImage a échoué ({e}).", "Copying the new AppImage failed ({e}).")
    })?;
    let verifier = || -> Result<(), String> {
        fs::set_permissions(&nouvelle, fs::Permissions::from_mode(0o755)).map_err(|e| e.to_string())?;
        // « \x7fELF », puis « AI » et 2 (AppImage de type 2) aux octets 8 à 10
        let mut tete = [0u8; 11];
        std::io::Read::read_exact(&mut fs::File::open(&nouvelle).map_err(|e| e.to_string())?, &mut tete).map_err(|e| e.to_string())?;
        if &tete[..4] != b"\x7fELF" || &tete[8..] != b"AI\x02" {
            return Err(tr!("Le fichier téléchargé n’est pas une AppImage.", "The downloaded file is not an AppImage."));
        }
        Ok(())
    };
    if let Err(e) = verifier() {
        let _ = fs::remove_file(&nouvelle);
        return Err(e);
    }
    let r = Remplacement {
        c,
        cible: &cible,
        nouvelle: &nouvelle,
        motif: cible.display().to_string(),
        apres_echec: format!("xdg-open {} >/dev/null 2>&1 &", q(&parent)),
        quarantaine: false,
    };
    r.ecrire().map(Plan::Relance).inspect_err(|_| {
        let _ = fs::remove_file(&nouvelle);
    })
}

/// Windows : l'installeur NSIS en silencieux, en mode mise à jour, après la fermeture.
#[cfg(windows)]
fn preparer_windows(c: &Contexte) -> Result<Plan, String> {
    let dossier = c.exe.parent().ok_or("Dossier de l'application introuvable.")?;
    let est_exe = c.fichier.extension().is_some_and(|e| e.eq_ignore_ascii_case("exe"));
    // lancé depuis un autre endroit que l'installation (banc d'essai…) : on ne remplace rien tout seul
    if !est_exe || !dossier.join("uninstall.exe").is_file() {
        return Ok(Plan::Manuel(tr!(
            "OneDrop PrintForge n’est pas lancé depuis son installation.",
            "OneDrop PrintForge is not running from its installation."
        )));
    }
    let _ = fs::remove_file(c.echec());
    fs::write(c.journal(), "").map_err(|e| e.to_string())?;
    let chemin = c.travail.join("maj-installer.cmd");
    fs::write(&chemin, script_windows(c)).map_err(|e| tr!("Script de mise à jour : {e}", "Update script: {e}"))?;
    Ok(Plan::Relance(chemin))
}

/// Le script .cmd de Windows (testable sur n'importe quel système).
#[cfg(any(windows, test))]
fn script_windows(c: &Contexte) -> String {
    // dans un .cmd, % se double ; les valeurs sont entre guillemets : & ^ ( ) sont sans danger
    let v = |p: &Path| p.to_string_lossy().replace('%', "%%");
    let texte = format!(
        r#"@echo off
rem Le fichier est en UTF-8 : sans ceci, cmd le lit dans l'ancien jeu de caracteres, et un accent dans le
rem nom d'utilisateur rend tous les chemins faux : l'installeur ne demarre jamais.
chcp 65001 >nul
setlocal
set "PID={pid}"
set "EXE={exe}"
set "INSTALLEUR={installeur}"
set "JOURNAL={journal}"
set "ECHEC={echec}"
set "DOSSIER={dossier}"
echo %date% %time% attente de la fermeture de PrintForge (%PID%) >> "%JOURNAL%"
set N=0
:attendre
tasklist /FI "PID eq %PID%" /NH 2>nul | find "%PID%" >nul
if errorlevel 1 goto ferme
set /a N+=1
if %N% GTR {max_sortie} goto abandon
ping -n 2 127.0.0.1 >nul
goto attendre
:abandon
echo %date% %time% PrintForge ne s'est pas ferme : mise a jour abandonnee >> "%JOURNAL%"
exit /b 0
:ferme
rem /UPDATE : mode mise a jour de Tauri, sans desinstaller l'ancienne version d'abord.
start "" /wait "%INSTALLEUR%" /S /UPDATE
set CODE=%errorlevel%
echo %date% %time% installeur termine, code %CODE% >> "%JOURNAL%"
if "%CODE%"=="0" goto reussi
rem echec en silencieux (fichier verrouille...) : on ouvre l'installeur a l'ecran plutot que de laisser l'ancienne
rem version sans rien dire. Il sait fermer PrintForge et remplacer les fichiers, sans desinstaller a la main.
echo {installeur_echoue}> "%ECHEC%"
start "" /wait "%INSTALLEUR%" /UPDATE
:reussi
if "%CODE%"=="0" rmdir /s /q "%DOSSIER%" 2>nul
start "" "%EXE%"
exit /b 0
"#,
        pid = c.pid,
        exe = v(&c.exe),
        installeur = v(&c.fichier),
        journal = v(&c.journal()),
        echec = v(&c.echec()),
        dossier = v(c.fichier.parent().unwrap_or(&c.travail)),
        max_sortie = c.attente_sortie,
        installeur_echoue = tr!(
            "L'installeur a echoue ^(code %CODE%^) : il s'ouvre a l'ecran pour terminer la mise a jour.",
            "The installer failed ^(code %CODE%^): it opens on screen to finish the update."
        ),
    );
    texte.replace('\n', "\r\n")
}

/// prépare la mise à jour pour ce système
#[cfg(target_os = "macos")]
fn preparer(c: &Contexte) -> Result<Plan, String> {
    if c.fichier.extension().is_some_and(|e| e.eq_ignore_ascii_case("dmg")) {
        preparer_macos(c)
    } else {
        Ok(Plan::Manuel(tr!("Ce fichier s’installe à la main.", "This file is installed by hand.")))
    }
}
#[cfg(target_os = "linux")]
fn preparer(c: &Contexte) -> Result<Plan, String> {
    preparer_linux(c)
}
#[cfg(windows)]
fn preparer(c: &Contexte) -> Result<Plan, String> {
    preparer_windows(c)
}
#[cfg(not(any(target_os = "macos", target_os = "linux", windows)))]
fn preparer(_c: &Contexte) -> Result<Plan, String> {
    Ok(Plan::Manuel(tr!("Ce fichier s’installe à la main.", "This file is installed by hand.")))
}

/// Lance le script de remplacement, détaché de PrintForge (il lui survit).
fn lancer_detache(script: &Path) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        let mut cmd = std::process::Command::new("/bin/sh");
        cmd.arg(script)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .process_group(0);
        // une AppImage a posé ses variables pour son propre montage, qui va disparaître
        for v in ["APPDIR", "APPIMAGE", "ARGV0", "OWD"] {
            cmd.env_remove(v);
        }
        cmd.spawn().map(|_| ()).map_err(|e| tr!("Le script de mise à jour n’a pas pu démarrer : {e}", "The update script could not start: {e}"))
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW
        // doubles guillemets : sans eux, cmd retire ceux du chemin dès qu'il contient & ou des parenthèses
        std::process::Command::new("cmd")
            .raw_arg(format!("/D /C \"\"{}\"\"", script.display()))
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .creation_flags(0x0000_0200 | 0x0800_0000)
            .spawn()
            .map(|_| ())
            .map_err(|e| tr!("Le script de mise à jour n’a pas pu démarrer : {e}", "The update script could not start: {e}"))
    }
}

/// Linux : ouvre un paquet .deb / .rpm dans l'installeur graphique du système, quel que soit le bureau.
/// Vrai si un ouvreur a démarré.
#[cfg(target_os = "linux")]
fn ouvrir_paquet_linux(paquet: &Path) -> bool {
    use std::process::{Command, Stdio};
    let est_deb = paquet.extension().is_some_and(|e| e.eq_ignore_ascii_case("deb"));
    let mut essais: Vec<(&str, Vec<std::ffi::OsString>)> = Vec::new();
    let p = paquet.as_os_str().to_owned();
    essais.push(("xdg-open", vec![p.clone()]));
    essais.push(("gio", vec!["open".into(), p.clone()]));
    let mut local = std::ffi::OsString::from("--local-filename=");
    local.push(paquet);
    essais.push(("gnome-software", vec![local.clone()]));
    essais.push(("plasma-discover", vec![local]));
    if est_deb {
        essais.push(("gdebi-gtk", vec![p.clone()]));
    }
    for (prog, args) in essais {
        let mut cmd = Command::new(prog);
        cmd.args(&args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        for v in ["APPDIR", "APPIMAGE", "ARGV0", "OWD", "LD_LIBRARY_PATH"] {
            cmd.env_remove(v);
        }
        if cmd.spawn().is_ok() {
            return true;
        }
    }
    false
}

/// Si la dernière mise à jour automatique a échoué (retour arrière), la raison — une seule fois.
#[tauri::command]
pub fn maj_echec_precedent(app: AppHandle) -> Option<String> {
    let f = app.path().app_cache_dir().ok()?.join("maj-echec.txt");
    let t = fs::read_to_string(&f).ok()?;
    let _ = fs::remove_file(&f);
    Some(t.trim().to_string()).filter(|t| !t.is_empty())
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
        // Android : un .apk de nos publications, et rien d'autre ; un .apk n'est pour aucun autre système
        assert!(ok("android-arm64", &format!("{r}OneDrop-PrintForge-0.1.14-android.apk"), "OneDrop-PrintForge-0.1.14-android.apk", 40_000_000));
        assert!(!ok("android-arm64", &format!("{r1}x.dmg"), "x.dmg", 1000));
        assert!(!ok("android-arm64", "https://github.com/OneDrop3D/mises-a-jour/releases/download/multibook-v1/x.apk", "x.apk", 1000));
        assert!(!ok("android-arm64", "http://github.com/OneDrop3D/mises-a-jour/releases/download/printforge-v1/x.apk", "x.apk", 1000));
        assert!(!ok("macos-arm64", &format!("{r1}x.apk"), "x.apk", 1000));
        assert!(!ok("macos-arm64", &format!("{r1}x.command"), "x.command", 1000), "script exécuté à l'ouverture");
        assert!(!ok("macos-arm64", &format!("{r1}x.dmg"), "x.dmg", 0));
        assert!(!ok("macos-arm64", &format!("{r1}x.dmg"), "x.dmg", 600_000_000));
        assert!(!ok("macos-arm64", &format!("{r1}x.dmg?a=b.dmg"), "x.dmg?a=b.dmg", 1000));
    }

    #[test]
    fn refus_avant_tout_telechargement() {
        use super::fichier_du_manifeste as fichier;
        let r = "https://github.com/OneDrop3D/mises-a-jour/releases/download/printforge-v0.2.0/";
        let sha = "a".repeat(64);
        let m = |nom: &str, url: String, sha: &str, taille: u64| serde_json::json!({ "files": { "macos-arm64": { "name": nom, "url": url, "sha256": sha, "size": taille } } });
        let bon = m("OneDrop-PrintForge-0.2.0-mac-arm64.dmg", format!("{r}OneDrop-PrintForge-0.2.0-mac-arm64.dmg"), &sha, 9_000_000);
        assert_eq!(fichier(&bon, "macos-arm64").unwrap().1, "OneDrop-PrintForge-0.2.0-mac-arm64.dmg");
        // sans empreinte (ou abîmée), un chemin pour nom, une autre publication, un nom qui n'est pas celui du fichier,
        // trop gros : refusé avant d'avoir rien téléchargé
        for (manifeste, raison) in [
            (m("x.dmg", format!("{r}x.dmg"), "", 1000), "invalide"),
            (m("x.dmg", format!("{r}x.dmg"), &"z".repeat(64), 1000), "invalide"),
            (m("../x.dmg", format!("{r}../x.dmg"), &sha, 1000), "invalide"),
            (m("x.dmg", "https://github.com/OneDrop3D/mises-a-jour/releases/download/multibook-v1/x.dmg".into(), &sha, 1000), "publications"),
            (m("x.dmg", format!("{r}y.dmg"), &sha, 1000), "publications"),
            (m("x.dmg", format!("{r}x.dmg"), &sha, 600_000_000), "publications"),
        ] {
            assert!(fichier(&manifeste, "macos-arm64").unwrap_err().contains(raison), "{manifeste}");
        }
        assert!(fichier(&bon, "windows-x64").is_err(), "pas de fichier pour ce système");
    }

    #[test]
    fn une_preparation_ratee_revient_a_l_installation_a_la_main() {
        match super::decider(Err("L’image disque n’a pas pu être montée.".into())) {
            super::Plan::Manuel(raison) => assert!(raison.contains("montée")),
            super::Plan::Relance(_) => panic!("devait revenir à l’installation à la main"),
        }
    }

    fn contexte(fichier: &str, exe: &str, travail: &str) -> super::Contexte {
        use std::path::PathBuf;
        super::Contexte {
            fichier: PathBuf::from(fichier),
            actuelle: "0.1.16".into(),
            identifiant: "fr.onedrop3d.printforge".into(),
            exe: PathBuf::from(exe),
            travail: PathBuf::from(travail),
            pid: 4242,
            attente_sortie: 60,
            attente_demarrage: 20,
            ouvrir: "nohup \"$CIBLE\" >/dev/null 2>&1 &".into(),
        }
    }

    #[test]
    fn script_windows() {
        let ctx = contexte(
            r"C:\Users\Jean & Co\AppData\Local\fr.onedrop3d.printforge\mises-a-jour\OneDrop-PrintForge_0.2.0_x64-setup.exe",
            r"C:\Users\Jean & Co\AppData\Local\OneDrop PrintForge\onedrop-printforge.exe",
            r"C:\Users\Jean & Co\AppData\Local\fr.onedrop3d.printforge",
        );
        let s = super::script_windows(&ctx);
        assert!(s.contains("start \"\" /wait \"%INSTALLEUR%\" /S /UPDATE"), "installeur silencieux, en mode mise à jour");
        assert!(s.contains("chcp 65001") && s.contains(":reussi") && s.contains("set \"PID=4242\""));
        assert!(s.contains(r#"set "EXE=C:\Users\Jean & Co\AppData\Local\OneDrop PrintForge\onedrop-printforge.exe""#));
        assert!(s.contains("\r\n") && !s.contains("\n\n"));
        assert!(s.contains("start \"\" \"%EXE%\""), "relancée, que l'installeur ait réussi ou non");
    }

    /// Le script de remplacement sur de FAUSSES applications (un fichier, comme une AppImage), jamais la vraie :
    /// la nouvelle prend la place de l'ancienne, ou l'ancienne revient si la nouvelle ne démarre pas.
    #[cfg(unix)]
    #[test]
    fn remplacement_puis_retour_arriere() {
        use std::os::unix::fs::PermissionsExt;
        use std::process::Command;
        let racine = std::env::temp_dir().join(format!("printforge-maj-{}", std::process::id()));
        let travail = racine.join("cache");
        std::fs::create_dir_all(travail.join("mises-a-jour")).unwrap();
        let cible = racine.join("OneDrop PrintForge (essai).AppImage");
        let nouvelle = racine.join("OneDrop PrintForge (essai).AppImage.nouvelle");
        let pid_mort = || { let mut e = Command::new("/usr/bin/true").spawn().unwrap(); let p = e.id(); e.wait().unwrap(); p };
        let ecrire = |f: &std::path::Path, texte: &str| {
            std::fs::write(f, texte).unwrap();
            std::fs::set_permissions(f, std::fs::Permissions::from_mode(0o755)).unwrap();
        };
        for (demarre, attendu) in [(true, "# nouvelle"), (false, "# ancienne")] {
            ecrire(&cible, "#!/bin/sh\n# ancienne\nsleep 8\n");
            ecrire(&nouvelle, if demarre { "#!/bin/sh\n# nouvelle\nsleep 8\n" } else { "#!/bin/sh\n# nouvelle\nexit 1\n" });
            let mut ctx = contexte(&travail.join("mises-a-jour/OneDrop-PrintForge.AppImage").to_string_lossy(), &cible.to_string_lossy(), &travail.to_string_lossy());
            (ctx.pid, ctx.attente_sortie, ctx.attente_demarrage) = (pid_mort(), 2, 3);
            let r = super::Remplacement { c: &ctx, cible: &cible, nouvelle: &nouvelle, motif: cible.display().to_string(), apres_echec: ":".into(), quarantaine: false };
            let script = r.ecrire().unwrap();
            let texte = std::fs::read_to_string(&script).unwrap();
            // le chemin pris à la lettre par pgrep (parenthèses), entre guillemets simples pour le shell
            assert!(texte.contains(r"MOTIF='") && texte.contains(r"\(essai\)\.AppImage'"), "{texte}");
            assert!(!texte.contains("com.apple.quarantine"));
            Command::new("/bin/sh").arg(&script).status().unwrap(); // comme Multibook : l'issue se lit sur place, pas au code de sortie
            assert!(std::fs::read_to_string(&cible).unwrap().contains(attendu), "{attendu}");
            assert!(!nouvelle.exists() && !racine.join("OneDrop PrintForge (essai).AppImage.ancienne").exists());
            let note = std::fs::read_to_string(ctx.echec()).unwrap_or_default();
            assert_eq!(note.contains("ne démarre pas"), !demarre, "{note}");
            // pkill lit une expression régulière : le chemin à la lettre, sinon les parenthèses ne correspondent à rien
            let _ = Command::new("pkill").args(["-f", &super::a_la_lettre(&cible.to_string_lossy())]).output();
            std::thread::sleep(std::time::Duration::from_millis(300));
        }
        let _ = std::fs::remove_dir_all(&racine);
    }

    /// macOS : le plan choisi, sans jamais monter d'image ni toucher à une vraie application.
    #[cfg(target_os = "macos")]
    #[test]
    fn plan_choisi_sur_mac_sans_rien_installer() {
        use super::{preparer, Plan};
        use std::process::Command;
        let racine = std::env::temp_dir().join(format!("printforge-plan-{}", std::process::id()));
        let apps = racine.join("Applications");
        let exe = apps.join("OneDrop PrintForge.app/Contents/MacOS/onedrop-printforge");
        std::fs::create_dir_all(exe.parent().unwrap()).unwrap();
        std::fs::write(&exe, "").unwrap();
        let manuel = |p: Result<Plan, String>| match p {
            Ok(Plan::Manuel(m)) => m,
            Ok(Plan::Relance(s)) => panic!("relance : {}", s.display()),
            Err(e) => panic!("erreur : {e}"),
        };
        let dmg = racine.join("cache/mises-a-jour/OneDrop-PrintForge-0.2.0-mac-arm64.dmg");
        let t = racine.join("cache").to_string_lossy().into_owned();
        // lancée hors d'une application installée (cargo run…)
        let hors = super::tests::contexte(&dmg.to_string_lossy(), "/tmp/onedrop-printforge", &t);
        assert!(manuel(preparer(&hors)).contains("pas lancé depuis une application installée"));
        // un fichier qui n'est pas une image disque
        let pas_dmg = super::tests::contexte(&dmg.with_extension("zip").to_string_lossy(), &exe.to_string_lossy(), &t);
        assert!(manuel(preparer(&pas_dmg)).contains("à la main"));
        // le dossier de l'application n'est pas modifiable par ce compte : repli, avant tout montage
        let _ = Command::new("chmod").arg("555").arg(&apps).output();
        let plan = preparer(&super::tests::contexte(&dmg.to_string_lossy(), &exe.to_string_lossy(), &t));
        let _ = Command::new("chmod").arg("755").arg(&apps).output();
        assert!(manuel(plan).contains("n’est pas modifiable"));
        assert!(!racine.join("cache/montage").exists(), "aucune image montée");
        let _ = std::fs::remove_dir_all(&racine);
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
