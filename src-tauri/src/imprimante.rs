/* L’imprimante par PrusaLink : son adresse et son mot de passe, la recherche sur le réseau, son état et l’envoi de
 * fichiers. Tous les appels passent par ici et non par la page : l’imprimante refuserait une autre origine (CORS).
 * La clé est dans le trousseau du système, liée à l’adresse pour laquelle elle a été saisie. */
use crate::client;
use serde_json::{json, Value};
use std::fs;
use std::io::Write;
use std::net::{IpAddr, Ipv4Addr};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

const COURT: Duration = Duration::from_secs(5);
/// La racine de la clé USB de l’imprimante, vue par PrusaLink.
pub const USB: &str = "/api/v1/files/usb/";

pub struct Imprimante {
    adresse: String,
    cle: String,
}

impl Imprimante {
    /// L’imprimante enregistrée, avec la clé de son adresse.
    pub fn reliee(app: &AppHandle) -> Result<Self, String> {
        match enregistree(app) {
            (adresse, cle) if !adresse.is_empty() => Ok(Self { adresse, cle }),
            _ => Err(tr!("Reliez d’abord votre imprimante, dans l’onglet Imprimante.", "Link your printer first, in the Printer tab.")),
        }
    }

    /// Une requête PrusaLink : le code et le corps de la réponse. Sans réponse, ou mot de passe refusé : un message clair.
    pub fn requete(
        &self,
        methode: &str,
        chemin: &str,
        entetes: &[(&str, &str)],
        corps: impl ureq::AsSendBody,
        delai: Duration,
    ) -> Result<(u16, String), String> {
        let mut r = ureq::http::Request::builder()
            .method(methode)
            .uri(format!("http://{}{chemin}", self.adresse))
            .header("X-Api-Key", &self.cle);
        for &(nom, valeur) in entetes {
            r = r.header(nom, valeur);
        }
        let r = r.body(corps).map_err(|e| e.to_string())?;
        let mut reponse = client(delai).run(r).map_err(|e| {
            tr!(
                "L’imprimante ne répond pas à l’adresse {} : vérifiez qu’elle est allumée et sur le même réseau que cet ordinateur ({e}).",
                "The printer is not answering at {}: check that it is on and on the same network as this computer ({e}).",
                self.adresse
            )
        })?;
        match reponse.status().as_u16() {
            401 => Err(tr!(
                "Mot de passe refusé : recopiez celui affiché sur l’imprimante, dans Réglages › Réseau › PrusaLink.",
                "Password refused: copy the one shown on the printer, in Settings › Network › PrusaLink."
            )),
            code => Ok((code, reponse.body_mut().read_to_string().unwrap_or_default())),
        }
    }

    pub fn lire(&self, chemin: &str) -> Result<Value, String> {
        match self.requete("GET", chemin, &[], (), COURT)? {
            (200, corps) => serde_json::from_str(&corps)
                .map_err(|_| tr!("Réponse illisible : est-ce bien une imprimante Prusa à cette adresse ?", "Unreadable answer: is there really a Prusa printer at this address?")),
            (code, _) => Err(tr!("L’imprimante a répondu {code} à {chemin}.", "The printer answered {code} to {chemin}.")),
        }
    }

    /// Dépose un fichier à la racine de la clé USB de l’imprimante, à la place de celui qui porterait le même nom.
    pub fn deposer(&self, nom: &str, corps: impl ureq::AsSendBody, taille: u64, imprimer: bool) -> Result<(u16, String), String> {
        let mut entetes = vec![("Overwrite", "?1")];
        if imprimer {
            entetes.push(("Print-After-Upload", "?1"));
        }
        // le Wi-Fi de l’imprimante peut descendre vers 10 Ko/s : un gros fichier prend plusieurs minutes
        self.requete("PUT", &format!("{USB}{nom}"), &entetes, corps, Duration::from_secs(60 + taille / 10_000))
    }
}

fn chemin_config(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("imprimante.json"))
}

fn lire_config(chemin: &Path) -> Value {
    fs::read_to_string(chemin).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_else(|| json!({}))
}

fn ecrire_config(chemin: &Path, valeur: &Value) -> Result<(), String> {
    let ecrire = || -> std::io::Result<()> {
        fs::create_dir_all(chemin.parent().unwrap_or(Path::new(".")))?;
        let mut f = fs::File::create(chemin)?;
        #[cfg(unix)]
        {
            // si la clé doit y rester (trousseau absent) : lisible par ce seul compte
            use std::os::unix::fs::PermissionsExt;
            f.set_permissions(fs::Permissions::from_mode(0o600))?;
        }
        f.write_all(valeur.to_string().as_bytes())
    };
    ecrire().map_err(|e| tr!("Configuration impossible à enregistrer : {e}", "Could not save the settings: {e}"))
}

/// Le trousseau du système : un compte « PrusaLink <adresse> » par imprimante. En test, une table en mémoire : rien
/// n’est écrit dans le vrai trousseau.
#[cfg(not(test))]
mod coffre {
    const SERVICE: &str = "fr.onedrop3d.printforge";
    fn entree(adresse: &str) -> keyring::Result<keyring::Entry> {
        keyring::Entry::new(SERVICE, &format!("PrusaLink {adresse}"))
    }
    pub fn lire(adresse: &str) -> Option<String> {
        entree(adresse).ok()?.get_password().ok().filter(|c| !c.is_empty())
    }
    pub fn ecrire(adresse: &str, cle: &str) -> Result<(), String> {
        entree(adresse).and_then(|e| e.set_password(cle)).map_err(|e| e.to_string())
    }
    pub fn effacer(adresse: &str) {
        if let Ok(e) = entree(adresse) {
            let _ = e.delete_credential();
        }
    }
}
#[cfg(test)]
mod coffre {
    use std::cell::{Cell, RefCell};
    use std::collections::HashMap;
    thread_local! {
        pub static TABLE: RefCell<HashMap<String, String>> = RefCell::new(HashMap::new());
        /// vrai : un système sans trousseau (Linux sans service de secrets)
        pub static ABSENT: Cell<bool> = const { Cell::new(false) };
    }
    pub fn lire(adresse: &str) -> Option<String> {
        if ABSENT.get() { None } else { TABLE.with_borrow(|t| t.get(adresse).cloned()) }
    }
    pub fn ecrire(adresse: &str, cle: &str) -> Result<(), String> {
        if ABSENT.get() {
            return Err("pas de trousseau".into());
        }
        TABLE.with_borrow_mut(|t| t.insert(adresse.into(), cle.into()));
        Ok(())
    }
    pub fn effacer(adresse: &str) {
        TABLE.with_borrow_mut(|t| t.remove(adresse));
    }
}

/// L’adresse enregistrée et sa clé (vide si aucune). Un ancien fichier qui gardait la clé en clair est vidé dans le
/// trousseau à la première lecture ; sans trousseau (Linux sans service de secrets), la clé reste dans le fichier,
/// lisible par ce seul compte, comme avant.
fn lire_enregistree(chemin: &Path) -> (String, String) {
    let c = lire_config(chemin);
    let adresse = c["adresse"].as_str().unwrap_or("").to_string();
    if adresse.is_empty() {
        return (adresse, String::new());
    }
    if let Some(cle) = c["mot_de_passe"].as_str().filter(|m| !m.is_empty()) {
        if coffre::ecrire(&adresse, cle).is_ok() {
            let _ = ecrire_config(chemin, &json!({ "adresse": adresse }));
        }
        return (adresse, cle.to_string());
    }
    let cle = coffre::lire(&adresse).unwrap_or_default();
    (adresse, cle)
}

/// Enregistre l’adresse et sa clé ; la clé d’une adresse précédente est oubliée.
fn enregistrer(chemin: &Path, avant: &str, adresse: &str, cle: &str) -> Result<(), String> {
    if !avant.is_empty() && avant != adresse {
        coffre::effacer(avant);
    }
    match coffre::ecrire(adresse, cle) {
        Ok(()) => ecrire_config(chemin, &json!({ "adresse": adresse })),
        Err(_) => ecrire_config(chemin, &json!({ "adresse": adresse, "mot_de_passe": cle })),
    }
}

/// Champ du mot de passe laissé vide : la clé gardée, seulement pour l’adresse où elle a été saisie. Jamais envoyée à
/// un autre appareil, qui pourrait se faire passer pour une imprimante dans la liste de la recherche.
fn cle_gardee(avant: &str, cle: &str, adresse: &str) -> Result<String, String> {
    if !cle.is_empty() && avant.eq_ignore_ascii_case(adresse) {
        Ok(cle.to_string())
    } else {
        Err(tr!(
            "Saisissez le code à 6 chiffres affiché par l’imprimante, ou son mot de passe PrusaLink.",
            "Enter the 6-digit code shown by the printer, or its PrusaLink password."
        ))
    }
}

/// L’imprimante enregistrée, gardée en mémoire : le trousseau n’est lu qu’une fois, pas à chaque relève de l’état.
static ENREGISTREE: Mutex<Option<(String, String)>> = Mutex::new(None);
fn enregistree(app: &AppHandle) -> (String, String) {
    let mut e = ENREGISTREE.lock().unwrap_or_else(|p| p.into_inner());
    if e.is_none() {
        *e = Some(chemin_config(app).map(|c| lire_enregistree(&c)).unwrap_or_default());
    }
    e.clone().unwrap_or_default()
}

/// Ce que la page peut savoir de la configuration : jamais le mot de passe lui-même.
#[tauri::command(async)]
pub fn imprimante_config(app: AppHandle) -> Value {
    let (adresse, cle) = enregistree(&app);
    json!({ "adresse": adresse, "motDePasse": !cle.is_empty() })
}

/// Enregistre l’adresse et le mot de passe, puis vérifie que l’imprimante répond (sa version).
#[tauri::command(async)]
pub fn imprimante_enregistrer(app: AppHandle, adresse: String, mot_de_passe: String) -> Result<Value, String> {
    let saisie = adresse.trim().trim_start_matches("http://").trim_start_matches("https://");
    let adresse = saisie.split('/').next().unwrap_or("");
    if adresse.is_empty() || !adresse.chars().all(|c| c.is_ascii_alphanumeric() || ".-:[]".contains(c)) {
        return Err(tr!(
            "Adresse invalide : saisissez l’adresse IP de l’imprimante (par exemple 192.168.1.50) ou son nom.",
            "Invalid address: enter the printer’s IP address (for example 192.168.1.50) or its name."
        ));
    }
    // champ laissé vide : le mot de passe déjà enregistré est gardé, pour la même adresse seulement ; six chiffres : le
    // code d'association affiché par l'imprimante (firmware OneDrop3D), échangé contre la vraie clé
    let chemin = chemin_config(&app)?;
    let (avant, cle_avant) = enregistree(&app);
    let saisi = mot_de_passe.trim().to_string();
    let mot_de_passe = if saisi.is_empty() {
        cle_gardee(&avant, &cle_avant, adresse)?
    } else if saisi.len() == 6 && saisi.chars().all(|c| c.is_ascii_digit()) {
        associer(adresse, &saisi)?.unwrap_or(saisi) // firmware sans association : ce sont peut-être les six caractères du mot de passe
    } else {
        saisi
    };
    enregistrer(&chemin, &avant, adresse, &mot_de_passe)?;
    *ENREGISTREE.lock().unwrap_or_else(|p| p.into_inner()) = Some((adresse.to_string(), mot_de_passe));
    version(&Imprimante::reliee(&app)?)
}

/// /api/version (nom, firmware), avec « modele », l’imprimante reconnue pour la liste des firmwares.
fn version(imprimante: &Imprimante) -> Result<Value, String> {
    let mut v = imprimante.lire("/api/version")?;
    let modele = crate::firmware::modele_imprimante(&v);
    if let Some(o) = v.as_object_mut() {
        o.insert("modele".into(), json!(modele));
    }
    Ok(v)
}

/// La version (nom, firmware, modèle) et l’état (températures, impression) de l’imprimante, tels que PrusaLink les donne.
#[tauri::command(async)]
pub fn imprimante_etat(app: AppHandle) -> Result<Value, String> {
    let imprimante = Imprimante::reliee(&app)?;
    Ok(json!({ "version": version(&imprimante)?, "statut": imprimante.lire("/api/v1/status")? }))
}

/// Les imprimantes Prusa du réseau local, et les adresses IPv4 de cet ordinateur (la page s'en sert pour montrer, quand
/// rien n'est trouvé, que l'imprimante est peut-être sur un autre réseau). Deux recherches en même temps : l'annonce
/// Bonjour de PrusaLink, et le port 80 de chaque voisin. Le firmware n'annonce que `_prusalink._tcp`, et seulement si
/// PrusaLink était activé à son démarrage (lib/WUI/wui.cpp) ; les Wi-Fi maillés ou « invités » filtrent souvent Bonjour.
#[tauri::command(async)]
pub fn imprimantes_chercher() -> Value {
    let ordinateur = adresses_locales();
    let voisins = {
        let ordinateur = ordinateur.clone();
        std::thread::spawn(move || balayer(&ordinateur))
    };
    let mut trouvees = chercher_bonjour();
    for adresse in voisins.join().unwrap_or_default() {
        if !trouvees.iter().any(|t| t["adresse"] == adresse.as_str()) {
            trouvees.push(json!({ "nom": tr!("Imprimante PrusaLink", "PrusaLink printer"), "adresse": adresse }));
        }
    }
    json!({ "imprimantes": trouvees, "ordinateur": ordinateur })
}

/// Les imprimantes annoncées par Bonjour, écoutées 4 secondes : mdns-sd repose la question à 1 s puis à 3 s, ce qui
/// rattrape une première question perdue (Wi-Fi qui dort, autorisation « Réseau local » de macOS donnée pendant la
/// recherche). Sans Bonjour (port 5353 refusé), le balayage du réseau suffit : la liste reste vide.
fn chercher_bonjour() -> Vec<Value> {
    let Ok(mdns) = mdns_sd::ServiceDaemon::new() else { return vec![] };
    let mut trouvees: Vec<Value> = vec![];
    if let Ok(annonces) = mdns.browse("_prusalink._tcp.local.") {
        let fin = Instant::now() + Duration::from_secs(4);
        while let Ok(evenement) = annonces.recv_deadline(fin) {
            let mdns_sd::ServiceEvent::ServiceResolved(s) = evenement else { continue };
            // l’IPv4, celle que l’imprimante affiche dans Réglages › Réseau
            let Some(ip) = s.get_addresses_v4().into_iter().next() else { continue };
            let adresse = if s.get_port() == 80 { ip.to_string() } else { format!("{ip}:{}", s.get_port()) };
            if !trouvees.iter().any(|t| t["adresse"] == adresse.as_str()) {
                trouvees.push(json!({ "nom": mdns_sd::instance_name_unescaped(s.get_fullname()), "adresse": adresse }));
            }
        }
    }
    let _ = mdns.shutdown();
    trouvees
}

/// Les adresses IPv4 privées de cet ordinateur (Wi-Fi, Ethernet), sans la boucle locale ni les VPN (point à point).
fn adresses_locales() -> Vec<Ipv4Addr> {
    let mut adresses: Vec<Ipv4Addr> = if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter(|i| i.is_oper_up() && !i.is_p2p())
        .filter_map(|i| match i.ip() {
            IpAddr::V4(ip) if ip.is_private() => Some(ip),
            _ => None,
        })
        .collect();
    adresses.sort();
    adresses.dedup();
    adresses
}

/// Les voisins qui répondent comme PrusaLink, parmi les 254 adresses du réseau de chaque adresse de cet ordinateur.
/// Rien ne sort du réseau local, et ni la clé ni le mot de passe ne sont envoyés.
// shortcut: seul le /24 de chaque adresse est balayé ; sur un réseau plus large (/16), l'adresse se saisit à la main.
fn balayer(ordinateur: &[Ipv4Addr]) -> Vec<String> {
    let mut voisins: Vec<Ipv4Addr> = ordinateur
        .iter()
        .flat_map(|ip| {
            let [a, b, c, _] = ip.octets();
            (1..=254).map(move |d| Ipv4Addr::new(a, b, c, d))
        })
        .filter(|v| !ordinateur.contains(v))
        .collect();
    voisins.sort();
    voisins.dedup();
    // une adresse vide ne répond pas : 400 ms pour se connecter, puis 1,5 s au plus pour la réponse ; 4 adresses par fil
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_millis(400)))
        .timeout_global(Some(Duration::from_millis(1500)))
        .http_status_as_error(false)
        .build()
        .into();
    std::thread::scope(|s| {
        let fils: Vec<_> = voisins
            .chunks(4)
            .map(|groupe| {
                let agent = &agent;
                s.spawn(move || groupe.iter().map(Ipv4Addr::to_string).filter(|ip| est_prusalink(agent, ip)).collect::<Vec<_>>())
            })
            .collect();
        fils.into_iter().flat_map(|f| f.join().unwrap_or_default()).collect()
    })
}

/// PrusaLink refuse /api/version sans mot de passe, avec son domaine d'authentification « Printer API »
/// (lib/WUI/nhttp/status_page.h) : c'est ce refus qui le reconnaît.
fn est_prusalink(agent: &ureq::Agent, adresse: &str) -> bool {
    agent.get(format!("http://{adresse}/api/version")).call().is_ok_and(|r| {
        r.status() == 401
            && r.headers().get("www-authenticate").and_then(|v| v.to_str().ok()).is_some_and(|v| v.contains("\"Printer API\""))
    })
}

/// Un nom que l’imprimante accepte : lettres, chiffres, « - », « _ » et « . » (le reste devient « _ »), extension
/// gardée, et une adresse de 168 octets au plus.
pub fn nom_sur(nom: &str, extension: &str) -> String {
    let base: String = nom.chars().map(|c| if c.is_ascii_alphanumeric() || "-_.".contains(c) { c } else { '_' }).collect();
    let place = 168 - USB.len() - 1 - extension.len();
    format!("{}.{extension}", &base[..base.len().min(place)])
}

/// 201 : reçu (et lancé si c’était demandé). 409 « Can't print right now » : reçu, mais pas lancé.
pub fn resultat_envoi((code, corps): (u16, String), nom: &str, imprimer: bool) -> Result<Value, String> {
    match code {
        201 => Ok(json!({ "nom": nom, "lance": imprimer })),
        409 if corps.contains("Can't print right now") => Ok(json!({ "nom": nom, "lance": false })),
        _ => Err(refus(code, &corps)),
    }
}

/// Les refus d’un envoi, d’après les réponses du firmware Buddy (gcode_upload.cpp).
pub fn refus(code: u16, corps: &str) -> String {
    match code {
        404 => tr!("L’imprimante ne trouve pas sa clé USB : branchez-en une sur l’imprimante.", "The printer can’t find its USB drive: plug one into the printer."),
        409 if corps.contains("Another transfer") => {
            tr!("Un autre envoi vers l’imprimante est en cours : réessayez quand il sera fini.", "Another upload to the printer is in progress: try again when it is done.")
        }
        409 if corps.contains("busy") => tr!("Ce fichier est en cours d’impression : il ne peut pas être remplacé.", "This file is being printed: it can’t be replaced."),
        415 => tr!("L’imprimante refuse ce type de fichier.", "The printer refuses this file type."),
        507 => tr!("La clé USB de l’imprimante est pleine, ou l’écriture y a échoué.", "The printer’s USB drive is full, or writing to it failed."),
        _ => tr!("L’imprimante a refusé l’envoi (code {code}).", "The printer refused the upload (code {code})."),
    }
}

/// Envoie un G-code tranché sur la clé de l’imprimante, qui l’imprime aussitôt.
#[tauri::command(async)]
pub fn envoyer_fichier(app: AppHandle, chemin: String) -> Result<Value, String> {
    let chemin = Path::new(&chemin);
    let extension = chemin.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    if extension != "gcode" && extension != "bgcode" {
        return Err(tr!("Choisissez un fichier .gcode ou .bgcode.", "Choose a .gcode or .bgcode file."));
    }
    let imprimante = Imprimante::reliee(&app)?;
    let fichier = fs::File::open(chemin).map_err(|e| tr!("Fichier illisible : {e}", "Unreadable file: {e}"))?;
    let taille = fichier.metadata().map_err(|e| tr!("Fichier illisible : {e}", "Unreadable file: {e}"))?.len();
    let nom = nom_sur(&chemin.file_stem().unwrap_or_default().to_string_lossy(), &extension);
    resultat_envoi(imprimante.deposer(&nom, fichier, taille, true)?, &nom, true)
}

/// Lance l’impression (ou la musique) d’un fichier déjà sur la clé de l’imprimante.
#[tauri::command(async)]
pub fn imprimer(app: AppHandle, nom: String) -> Result<(), String> {
    if nom.is_empty() || !nom.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)) {
        return Err(tr!("Nom de fichier invalide.", "Invalid file name."));
    }
    match Imprimante::reliee(&app)?.requete("POST", &format!("{USB}{nom}"), &[], &b""[..], COURT)?.0 {
        200 | 204 => Ok(()),
        409 => Err(tr!(
            "L’imprimante ne peut toujours pas le lancer : une impression est en cours, ou elle attend une action sur son écran.",
            "The printer still can’t start it: a print is in progress, or it is waiting for an action on its screen."
        )),
        404 => Err(tr!("Ce fichier n’est plus sur la clé de l’imprimante.", "This file is no longer on the printer’s USB drive.")),
        code => Err(tr!("L’imprimante a refusé (code {code}).", "The printer refused (code {code}).")),
    }
}

/// Échange le code d'association (Réglages › Fonctions OneDrop3D › Associer PrintForge) contre la clé PrusaLink.
/// `None` : ce firmware ne connaît pas l'association (firmware officiel, ou OneDrop3D antérieur à 8.0.2.4).
fn associer(adresse: &str, code: &str) -> Result<Option<String>, String> {
    let r = ureq::http::Request::builder()
        .method("POST")
        .uri(format!("http://{adresse}/api/v1/od3d/pair/{code}"))
        .header("Accept", "application/json")
        .body(())
        .map_err(|e| e.to_string())?;
    let mut reponse = client(COURT).run(r).map_err(|e| {
        tr!(
            "L’imprimante ne répond pas à l’adresse {adresse} : vérifiez qu’elle est allumée et sur le même réseau que cet ordinateur ({e}).",
            "The printer is not answering at {adresse}: check that it is on and on the same network as this computer ({e})."
        )
    })?;
    match reponse.status().as_u16() {
        200 => {
            let v: Value = serde_json::from_str(&reponse.body_mut().read_to_string().unwrap_or_default()).unwrap_or_default();
            match v["message"].as_str() {
                Some(cle) if !cle.is_empty() => Ok(Some(cle.to_string())),
                _ => Err(tr!(
                    "L’imprimante a accepté le code mais n’a pas envoyé de clé : réessayez avec un nouveau code.",
                    "The printer accepted the code but sent no key: try again with a new code."
                )),
            }
        }
        403 => Err(tr!(
            "Code refusé ou expiré : affichez un nouveau code sur l’imprimante (Réglages › Fonctions OneDrop3D › Associer PrintForge).",
            "Code refused or expired: show a new code on the printer (Settings › OneDrop3D Features › Pair PrintForge)."
        )),
        404 | 405 => Ok(None),
        code => Err(tr!("L’imprimante a refusé l’association (code {code}).", "The printer refused the pairing (code {code}).")),
    }
}

#[cfg(test)]
mod tests {
    /// Une fausse imprimante qui répond une fois `reponse` et rend la ligne de requête reçue.
    fn fausse_imprimante(reponse: &'static str) -> (String, std::thread::JoinHandle<String>) {
        use std::io::{Read, Write};
        let ecoute = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let adresse = ecoute.local_addr().unwrap().to_string();
        let fil = std::thread::spawn(move || {
            let (mut flux, _) = ecoute.accept().unwrap();
            flux.set_read_timeout(Some(std::time::Duration::from_secs(2))).unwrap();
            // Toute la requête, puis une fermeture propre : sous Windows, fermer une connexion dont on n'a pas tout lu la
            // coupe net (os error 10053) avant que le client ait lu la réponse (CI build.yml du 22/11)
            let (mut recu, mut tampon) = (Vec::new(), [0u8; 2048]);
            while !recu.windows(4).any(|w| w == b"\r\n\r\n") {
                match flux.read(&mut tampon) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => recu.extend_from_slice(&tampon[..n]),
                }
            }
            flux.write_all(reponse.as_bytes()).unwrap();
            let _ = flux.shutdown(std::net::Shutdown::Write);
            let _ = flux.read_to_end(&mut Vec::new()); // jusqu'à ce que le client ferme
            String::from_utf8_lossy(&recu).lines().next().unwrap_or_default().to_string()
        });
        (adresse, fil)
    }

    #[test]
    fn association_par_code() {
        let corps = r#"{"title": "200: OK","message":"cleTresLongue42"}"#;
        let ok: &'static str = Box::leak(format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{corps}", corps.len()).into_boxed_str());
        let (adresse, fil) = fausse_imprimante(ok);
        assert_eq!(super::associer(&adresse, "123456").unwrap().as_deref(), Some("cleTresLongue42"));
        assert_eq!(fil.join().unwrap(), "POST /api/v1/od3d/pair/123456 HTTP/1.1");

        let (adresse, _) = fausse_imprimante("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        assert!(super::associer(&adresse, "123456").unwrap_err().contains("Code refusé"));

        let (adresse, _) = fausse_imprimante("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        assert_eq!(super::associer(&adresse, "123456").unwrap(), None);
    }

    #[test]
    fn prusalink_reconnu_par_son_refus() {
        let agent: ureq::Agent = ureq::Agent::config_builder().http_status_as_error(false).build().into();
        let (adresse, fil) = fausse_imprimante(
            "HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Digest realm=\"Printer API\", nonce=\"0000000000000001\", stale=false\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
        );
        assert!(super::est_prusalink(&agent, &adresse));
        assert_eq!(fil.join().unwrap(), "GET /api/version HTTP/1.1");
        // une box ou un NAS qui demande aussi un mot de passe n'est pas une imprimante
        let (adresse, _) = fausse_imprimante("HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm=\"Freebox\"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        assert!(!super::est_prusalink(&agent, &adresse));
        let (adresse, _) = fausse_imprimante("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}");
        assert!(!super::est_prusalink(&agent, &adresse));
        // les réseaux de l'ordinateur : seulement des IPv4 privées
        assert!(super::adresses_locales().iter().all(|ip| ip.is_private()));
    }

    #[test]
    fn cle_dans_le_trousseau_liee_a_son_adresse() {
        use super::{cle_gardee, coffre, enregistrer, lire_config, lire_enregistree};
        let dossier = std::env::temp_dir().join(format!("printforge-trousseau-{}", std::process::id()));
        let chemin = dossier.join("imprimante.json");
        // un ancien fichier avec la clé en clair : vidé dans le trousseau à la première lecture
        std::fs::create_dir_all(&dossier).unwrap();
        std::fs::write(&chemin, r#"{"adresse":"192.168.1.50","mot_de_passe":"cle50"}"#).unwrap();
        assert_eq!(lire_enregistree(&chemin), ("192.168.1.50".into(), "cle50".into()));
        assert_eq!(lire_config(&chemin), serde_json::json!({ "adresse": "192.168.1.50" }));
        assert_eq!(coffre::lire("192.168.1.50").as_deref(), Some("cle50"));
        assert_eq!(lire_enregistree(&chemin).1, "cle50");
        // champ vide : la clé seulement pour la même adresse, jamais pour une autre
        assert_eq!(cle_gardee("192.168.1.50", "cle50", "192.168.1.50").unwrap(), "cle50");
        assert!(cle_gardee("192.168.1.50", "cle50", "192.168.1.66").unwrap_err().contains("code à 6 chiffres"));
        assert!(cle_gardee("", "", "192.168.1.50").is_err());
        // nouvelle adresse et nouvelle clé : l'ancienne est oubliée
        enregistrer(&chemin, "192.168.1.50", "192.168.1.66", "cle66").unwrap();
        assert_eq!(coffre::lire("192.168.1.50"), None);
        assert_eq!(lire_enregistree(&chemin), ("192.168.1.66".into(), "cle66".into()));
        // sans trousseau : la clé reste dans le fichier, comme avant
        coffre::ABSENT.set(true);
        enregistrer(&chemin, "192.168.1.66", "192.168.1.70", "cle70").unwrap();
        assert_eq!(lire_config(&chemin)["mot_de_passe"], "cle70");
        assert_eq!(lire_enregistree(&chemin).1, "cle70");
        coffre::ABSENT.set(false);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&chemin).unwrap().permissions().mode() & 0o777, 0o600);
        }
        std::fs::remove_dir_all(&dossier).unwrap();
    }

    use super::{nom_sur, USB};

    #[test]
    fn noms_acceptes_par_l_imprimante() {
        assert_eq!(nom_sur("Benchy (0.4) été", "bgcode"), "Benchy__0.4___t_.bgcode");
        let long = nom_sur(&"x".repeat(400), "gcode");
        assert!(long.ends_with(".gcode") && USB.len() + long.len() == 168, "{}", long.len());
    }
}
