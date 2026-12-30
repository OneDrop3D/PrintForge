/* L’imprimante par PrusaLink : son adresse et son mot de passe, la recherche sur le réseau, son état et l’envoi de
 * fichiers. Tous les appels passent par ici et non par la page : l’imprimante refuserait une autre origine (CORS).
 * La clé est dans le trousseau du système, liée à l’identité de l’imprimante : son adresse matérielle (MAC, lue dans la
 * table ARP) quand on la connaît, sinon l’adresse où elle a été saisie. Si l’adresse change (box qui ne garde pas le
 * bail), l’imprimante est retrouvée sur le réseau par sa MAC, sans redemander le code (plan §12).
 * Plusieurs imprimantes (parc.rs) : chacune a son fichier, sa clé et sa vérification ; `id` dit laquelle. */
use crate::{client, parc};
use serde_json::{json, Value};
use std::fs;
use std::io::Write;
use std::net::{IpAddr, Ipv4Addr, ToSocketAddrs};
use std::path::Path;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::AppHandle;

const COURT: Duration = Duration::from_secs(5);
/// La racine de la clé USB de l’imprimante, vue par PrusaLink.
pub const USB: &str = "/api/v1/files/usb/";

pub struct Imprimante {
    id: String,
    adresse: String,
    cle: String,
}

impl Imprimante {
    /// L’imprimante enregistrée, avec sa clé. Elle est vérifiée une fois par minute (et après chaque silence) avant que
    /// la clé parte. MAC connue : une autre adresse, ou un autre appareil à cette adresse, fait chercher l’imprimante. Sans
    /// MAC (Android, ou imprimante sur un autre sous-réseau) : la clé ne part qu’à un appareil qui répond comme PrusaLink
    /// sans elle, et sur Android, seulement dans le réseau du téléphone (digne_de_la_cle).
    pub fn reliee(app: &AppHandle) -> Result<Self, String> {
        Self::reliee_a(app, None)
    }

    /// La même, pour une imprimante donnée du parc (None : celle choisie).
    pub fn reliee_a(app: &AppHandle, id: Option<String>) -> Result<Self, String> {
        let id = parc::laquelle(app, id)?;
        let (adresse, cle) = enregistree(app, &id);
        if adresse.is_empty() {
            return Err(tr!("Reliez d’abord votre imprimante, dans Réglages.", "Link your printer first, in Settings."));
        }
        if !verifiee(&id, &adresse) {
            let c = lire_config(&parc::chemin_config(app, &id)?);
            if !imprimante_sure(&adresse, c["mac"].as_str()) {
                if c["mac"].is_null() {
                    return Err(ne_repond_pas(&adresse));
                }
                let adresse = retrouver(app, &id, false)?;
                let cle = enregistree(app, &id).1;
                return Ok(Self { id, adresse, cle });
            }
            verifier(&id, &adresse);
            memoire(&id, |m| m.cherchee = false);
        }
        Ok(Self { id, adresse, cle })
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
            memoire(&self.id, |m| m.verifiee = None); // plus de réponse : la prochaine fois, l’imprimante est revérifiée, et cherchée si besoin
            tr!(
                "L’imprimante ne répond pas à l’adresse {} : vérifiez qu’elle est allumée et sur le même réseau que cet ordinateur ({e}).",
                "The printer is not answering at {}: check that it is on and on the same network as this computer ({e}).",
                self.adresse
            )
        })?;
        let code = reponse.status().as_u16();
        // une réponse qui n'est pas celle attendue de PrusaLink (404, 401 inattendu, autre appareil) : la prochaine fois,
        // l’imprimante est revérifiée (MAC ou sonde sans clé) avant que la clé reparte, sans attendre la fin de la minute
        if !(200..300).contains(&code) {
            memoire(&self.id, |m| m.verifiee = None);
        }
        match code {
            401 => Err(tr!(
                "Mot de passe refusé : recopiez celui affiché sur l’imprimante, dans Réglages › Réseau › PrusaLink.",
                "Password refused: copy the one shown on the printer, in Settings › Network › PrusaLink."
            )),
            code => Ok((code, reponse.body_mut().read_to_string().unwrap_or_default())),
        }
    }

    /// Ce qui désigne cette imprimante et son réseau : jamais dans un rapport d’erreur (erreurs.rs).
    pub fn secrets(&self, app: &AppHandle) -> Vec<String> {
        let c = parc::chemin_config(app, &self.id).map(|c| lire_config(&c)).unwrap_or_default();
        [Some(self.adresse.as_str()), Some(self.cle.as_str()), c["mac"].as_str(), c["serie"].as_str()].into_iter().flatten().map(str::to_string).collect()
    }

    pub fn lire(&self, chemin: &str) -> Result<Value, String> {
        match self.requete("GET", chemin, &[], (), COURT)? {
            (200, corps) => serde_json::from_str(&corps).map_err(|_| {
                memoire(&self.id, |m| m.verifiee = None); // un corps qui n'est pas celui de PrusaLink : revérifiée, elle aussi
                tr!("Réponse illisible : est-ce bien une imprimante Prusa à cette adresse ?", "Unreadable answer: is there really a Prusa printer at this address?")
            }),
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

pub(crate) fn lire_config(chemin: &Path) -> Value {
    fs::read_to_string(chemin).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_else(|| json!({}))
}

pub(crate) fn ecrire_config(chemin: &Path, valeur: &Value) -> Result<(), String> {
    let ecrire = || -> std::io::Result<()> {
        fs::create_dir_all(chemin.parent().unwrap_or(Path::new(".")))?;
        // à côté, puis à la place : une coupure ne laisse jamais un fichier à moitié écrit
        let provisoire = chemin.with_extension("json.tmp");
        let mut f = fs::File::create(&provisoire)?;
        #[cfg(unix)]
        {
            // si la clé doit y rester (trousseau absent) : lisible par ce seul compte
            use std::os::unix::fs::PermissionsExt;
            f.set_permissions(fs::Permissions::from_mode(0o600))?;
        }
        f.write_all(valeur.to_string().as_bytes())?;
        drop(f);
        fs::rename(&provisoire, chemin)
    };
    ecrire().map_err(|e| tr!("Configuration impossible à enregistrer : {e}", "Could not save the settings: {e}"))
}

/// Le trousseau du système : un compte « PrusaLink <MAC> » par imprimante (« PrusaLink <adresse> » tant que sa MAC n’est
/// pas connue). En test, une table en mémoire : rien n’est écrit dans le vrai trousseau. Android n’a pas de trousseau
/// pour keyring : la clé reste dans imprimante.json (0600), dans le dossier privé de l’application, que les autres
/// applications ne peuvent pas lire.
#[cfg(not(test))]
pub(crate) mod coffre {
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
pub(crate) mod coffre {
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

/// Le compte du trousseau d’une configuration : sa MAC, sinon son adresse.
pub(crate) fn compte(c: &Value) -> String {
    c["mac"].as_str().or(c["adresse"].as_str()).unwrap_or("").to_string()
}

/// L’adresse enregistrée et sa clé (vide si aucune). Un ancien fichier qui gardait la clé en clair est vidé dans le
/// trousseau à la première lecture ; sans trousseau (Linux sans service de secrets), la clé reste dans le fichier,
/// lisible par ce seul compte, comme avant.
fn lire_enregistree(chemin: &Path) -> (String, String) {
    let mut c = lire_config(chemin);
    let adresse = c["adresse"].as_str().unwrap_or("").to_string();
    if adresse.is_empty() {
        return (adresse, String::new());
    }
    if let Some(cle) = c["mot_de_passe"].as_str().filter(|m| !m.is_empty()).map(str::to_string) {
        if coffre::ecrire(&compte(&c), &cle).is_ok() {
            c.as_object_mut().map(|o| o.remove("mot_de_passe"));
            let _ = ecrire_config(chemin, &c);
        }
        return (adresse, cle);
    }
    (adresse, coffre::lire(&compte(&c)).unwrap_or_default())
}

/// Enregistre l’imprimante (`c` : son adresse, et sa MAC et son numéro de série s’ils sont connus) et sa clé ; la clé
/// rangée sous un autre compte (`avant`) est oubliée.
fn enregistrer(chemin: &Path, avant: &str, mut c: Value, cle: &str) -> Result<(), String> {
    let compte = compte(&c);
    if !avant.is_empty() && avant != compte {
        coffre::effacer(avant);
    }
    if coffre::ecrire(&compte, cle).is_err() {
        c["mot_de_passe"] = json!(cle);
    }
    ecrire_config(chemin, &c)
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

/// Ce qui est gardé en mémoire pour chaque imprimante du parc.
#[derive(Default)]
pub(crate) struct Memoire {
    /// son adresse et sa clé : le trousseau n’est lu qu’une fois, pas à chaque relève de l’état
    enregistree: Option<(String, String)>,
    /// l’adresse vérifiée, et quand (vidée quand elle ne répond plus). Revérifiée au bout d’une minute : un autre appareil
    /// qui prendrait l’adresse n’aurait la clé qu’au plus pendant ce temps (une sonde sans clé par minute)
    verifiee: Option<(String, Instant)>,
    /// une recherche automatique a déjà échoué : la suivante attend « Chercher encore » (pas de balayage toutes les 4 s)
    cherchee: bool,
    identifiee: bool,
}
static MEMOIRES: Mutex<Option<HashMap<String, Memoire>>> = Mutex::new(None);
pub(crate) fn verrou<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}
fn memoire<T>(id: &str, f: impl FnOnce(&mut Memoire) -> T) -> T {
    f(verrou(&MEMOIRES).get_or_insert_default().entry(id.to_string()).or_default())
}
/// Une imprimante retirée du parc, ou dont le fichier a changé : relue au prochain appel.
pub(crate) fn oublier(id: &str) {
    memoire(id, |m| *m = Memoire::default());
}
fn enregistree(app: &AppHandle, id: &str) -> (String, String) {
    memoire(id, |m| m.enregistree.get_or_insert_with(|| parc::chemin_config(app, id).map(|c| lire_enregistree(&c)).unwrap_or_default()).clone())
}

/// Ce que la page peut savoir de la configuration : jamais le mot de passe lui-même.
#[tauri::command(async)]
pub fn imprimante_config(app: AppHandle, id: Option<String>) -> Result<Value, String> {
    let (adresse, cle) = enregistree(&app, &parc::laquelle(&app, id)?);
    Ok(json!({ "adresse": adresse, "motDePasse": !cle.is_empty() }))
}

/// Enregistre l’adresse et le mot de passe, une fois que l’imprimante a répondu avec (sa version).
#[tauri::command(async)]
pub fn imprimante_enregistrer(app: AppHandle, adresse: String, mot_de_passe: String, id: Option<String>) -> Result<Value, String> {
    let id = parc::laquelle(&app, id)?;
    let dossier = parc::dossier(&app)?;
    let r = relier(&id, &parc::fichier(&dossier, &id)?, &adresse, &mot_de_passe, &|c| parc::double(&dossier, &id, c));
    if r.is_ok() {
        memoire(&id, |m| (m.enregistree, m.cherchee, m.identifiee) = (None, false, false));
    }
    r.map(|(v, ..)| v)
}

/// « Enregistrer et tester » : la clé (saisie, échangée contre le code à 6 chiffres, ou gardée) est essayée d’abord ; la
/// configuration n’est écrite qu’après une bonne réponse, et une clé gardée ne repart qu’après la vérification de
/// reliee (imprimante_sure). `double` : le nom de l’imprimante du parc qui est déjà celle-là. Rend la version, l’adresse et
/// la clé.
fn relier(id: &str, chemin: &Path, adresse: &str, mot_de_passe: &str, double: &dyn Fn(&Value) -> Option<String>) -> Result<(Value, String, String), String> {
    let saisie = adresse.trim().trim_start_matches("http://").trim_start_matches("https://");
    let adresse = saisie.split('/').next().unwrap_or("");
    if adresse.is_empty() || !adresse.chars().all(|c| c.is_ascii_alphanumeric() || ".-:[]".contains(c)) {
        return Err(tr!(
            "Adresse invalide : saisissez l’adresse IP de l’imprimante (par exemple 192.168.1.50) ou son nom.",
            "Invalid address: enter the printer’s IP address (for example 192.168.1.50) or its name."
        ));
    }
    // champ laissé vide : le mot de passe déjà enregistré est gardé, pour la même adresse (ou la même imprimante, par sa
    // MAC) ; six chiffres : le code d'association affiché par l'imprimante (firmware OneDrop3D), échangé contre la vraie clé
    let (avant, cle_avant) = lire_enregistree(chemin);
    let c = lire_config(chemin);
    let saisi = mot_de_passe.trim().to_string();
    let mot_de_passe = if saisi.is_empty() {
        let mac = c["mac"].as_str();
        let cle = cle_gardee(if mac.is_some() { adresse } else { &avant }, &cle_avant, adresse)?;
        // la clé gardée ne repart qu'à l'imprimante vérifiée, comme dans reliee : sur un autre Wi-Fi aux mêmes adresses,
        // l'appareil à cette adresse n'en reçoit rien
        if !imprimante_sure(adresse, mac) {
            return Err(ne_repond_pas(adresse));
        }
        cle
    } else if saisi.len() == 6 && saisi.chars().all(|c| c.is_ascii_digit()) {
        associer(adresse, &saisi)?.unwrap_or(saisi.clone()) // firmware sans association : ce sont peut-être les six caractères du mot de passe
    } else {
        saisi.clone()
    };
    // l'essai d'abord : rien n'est écrit si l'imprimante ne répond pas, ou refuse la clé
    let imprimante = Imprimante { id: id.into(), adresse: adresse.to_string(), cle: mot_de_passe.clone() };
    let v = version(&imprimante)?;
    // deux fiches pour une même imprimante partageraient une clé : retirer l'une couperait l'autre
    if let Some(nom) = double(&json!({ "adresse": adresse, "mac": mac_de(adresse) })) {
        return Err(tr!("Cette imprimante est déjà dans votre liste : « {nom} ».", "This printer is already in your list: “{nom}”."));
    }
    // la même imprimante, vérifiée (clé gardée) : sa MAC et son numéro de série restent ; une clé saisie : peut-être une
    // autre imprimante, son identité est relue (identifier)
    let nouvelle = if saisi.is_empty() { json!({ "adresse": adresse, "mac": c["mac"], "serie": c["serie"] }) } else { json!({ "adresse": adresse }) };
    enregistrer(chemin, &compte(&c), nouvelle, &mot_de_passe)?;
    identifier(chemin, &imprimante);
    verifier(id, adresse);
    Ok((v, adresse.to_string(), mot_de_passe))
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

/// La version (nom, firmware, modèle) et l’état (températures, impression) de l’imprimante, tels que PrusaLink les donne,
/// et son adresse (la page dit « retrouvée » quand elle a changé).
#[tauri::command(async)]
pub fn imprimante_etat(app: AppHandle, id: Option<String>) -> Result<Value, String> {
    let imprimante = Imprimante::reliee_a(&app, id)?;
    let etat = json!({ "version": version(&imprimante)?, "statut": imprimante.lire("/api/v1/status")?, "adresse": imprimante.adresse });
    // une imprimante reliée avant le §12 : son identité est prise une fois, à la première réponse
    if !memoire(&imprimante.id, |m| std::mem::replace(&mut m.identifiee, true)) {
        let chemin = parc::chemin_config(&app, &imprimante.id)?;
        if lire_config(&chemin)["mac"].is_null() {
            identifier(&chemin, &imprimante);
        }
    }
    Ok(etat)
}

/* ---------- L’adresse a changé : l’imprimante retrouvée par son identité (plan §12) ---------- */
fn verifiee(id: &str, adresse: &str) -> bool {
    memoire(id, |m| m.verifiee.as_ref().is_some_and(|(a, quand)| a == adresse && quand.elapsed() < Duration::from_secs(60)))
}
fn verifier(id: &str, adresse: &str) {
    memoire(id, |m| m.verifiee = Some((adresse.to_string(), Instant::now())));
}
/// Une seule recherche à la fois sur le réseau, pour toutes les imprimantes.
static RECHERCHE: Mutex<()> = Mutex::new(());

/// Garde la MAC et le numéro de série de l’imprimante qui vient de répondre, et range sa clé sous sa MAC. Pas de MAC
/// lisible (autre sous-réseau, système qui refuse) : rien ne change, la clé reste liée à l’adresse.
fn identifier(chemin: &Path, imprimante: &Imprimante) {
    let Some(mac) = mac_de(&imprimante.adresse) else { return };
    let serie = serie(&imprimante.id, &imprimante.adresse, &imprimante.cle).ok().flatten();
    let avant = compte(&lire_config(chemin));
    let _ = enregistrer(chemin, &avant, json!({ "adresse": imprimante.adresse, "mac": mac, "serie": serie }), &imprimante.cle);
}

/// Le numéro de série de l’imprimante (/api/v1/info) ; None si son firmware ne le donne pas.
fn serie(id: &str, adresse: &str, cle: &str) -> Result<Option<String>, String> {
    let imprimante = Imprimante { id: id.into(), adresse: adresse.into(), cle: cle.into() };
    Ok(match imprimante.requete("GET", "/api/v1/info", &[], (), COURT)? {
        (200, corps) => serde_json::from_str::<Value>(&corps).ok().and_then(|v| v["serial"].as_str().map(str::to_string)).filter(|s| !s.is_empty()),
        _ => None,
    })
}

/// Sans MAC gardée, la clé ne part que si l’appareil à cette adresse répond comme PrusaLink, sans elle ; `reseaux` (Android) :
/// et seulement s’il est dans le /24 d’une adresse actuelle de l’appareil. Sur un autre Wi-Fi d’un autre /24, rien n’est
/// envoyé, pas même la sonde. Sur un autre Wi-Fi du même /24 (192.168.1.x chez un ami, au café), la sonde part, sans la
/// clé : un appareil qui n’est pas PrusaLink n’a rien, mais celui qui répond comme PrusaLink a la clé.
// shortcut: l’imprimante Prusa d’un autre réseau du même /24, ou un appareil qui imite le refus 401 de PrusaLink, aurait
// encore la clé ; une MAC (ordinateur) ou un certificat de l’imprimante fermeraient ce cas.
fn digne_de_la_cle(adresse: &str, reseaux: Option<&[Ipv4Addr]>, agent: &ureq::Agent) -> bool {
    let hote = adresse.rsplit_once(':').map_or(adresse, |(h, _)| h);
    let dans_le_reseau = || {
        let ip = (hote, 80).to_socket_addrs().ok().and_then(|mut a| a.find_map(|a| match a.ip() { IpAddr::V4(ip) => Some(ip), IpAddr::V6(_) => None }));
        ip.is_some_and(|ip| reseaux.unwrap_or_default().iter().any(|l| l.octets()[..3] == ip.octets()[..3]))
    };
    (reseaux.is_none() || dans_le_reseau()) && est_prusalink(agent, adresse)
}

fn ne_repond_pas(adresse: &str) -> String {
    tr!(
        "L’imprimante ne répond pas à l’adresse {adresse} : vérifiez qu’elle est allumée et sur le même réseau que cet appareil.",
        "The printer is not answering at {adresse}: check that it is on and on the same network as this device."
    )
}

/// Avant que la clé gardée parte (reliee, « Enregistrer et tester ») : la MAC gardée si elle est connue, sinon
/// digne_de_la_cle (sur Android, avec le réseau du téléphone).
fn imprimante_sure(adresse: &str, mac: Option<&str>) -> bool {
    match mac {
        Some(mac) => meme_imprimante(adresse, mac),
        None => {
            let locales = adresses_locales();
            digne_de_la_cle(adresse, reseaux_a_verifier(&locales, cfg!(target_os = "android")), &sonde(2000, 4000))
        }
    }
}

/// Les réseaux où la clé peut aller sans MAC : ceux de l’appareil, sur Android. S’il n’en voit aucun (getifaddrs muet sur
/// un téléphone), la sonde seule, plutôt que jamais l’imprimante ; sur ordinateur, la sonde seule (une imprimante sans
/// MAC y est souvent sur un autre sous-réseau, joint par la box).
fn reseaux_a_verifier(locales: &[Ipv4Addr], android: bool) -> Option<&[Ipv4Addr]> {
    (android && !locales.is_empty()).then_some(locales)
}

/// L’appareil à cette adresse répond comme PrusaLink (sans la clé) et a la MAC gardée.
fn meme_imprimante(adresse: &str, mac: &str) -> bool {
    est_prusalink(&sonde(2000, 4000), adresse) && mac_de(adresse).as_deref() == Some(mac)
}

/// « Chercher encore » : la recherche, demandée par l’utilisateur.
#[tauri::command(async)]
pub fn imprimante_retrouver(app: AppHandle, id: Option<String>) -> Result<Value, String> {
    Ok(json!({ "adresse": retrouver(&app, &parc::laquelle(&app, id)?, true)? }))
}

/// Cherche l’imprimante enregistrée sur le réseau (Bonjour et balayage, comme « Chercher sur le réseau »), une seule fois
/// d’elle-même tant qu’elle reste perdue ; `force` : demandé par l’utilisateur.
fn retrouver(app: &AppHandle, id: &str, force: bool) -> Result<String, String> {
    let chemin = parc::chemin_config(app, id)?;
    let _une_seule = if force {
        verrou(&RECHERCHE)
    } else {
        RECHERCHE.try_lock().map_err(|_| tr!("Recherche de l’imprimante sur le réseau…", "Searching the network for the printer…"))?
    };
    if !force && memoire(id, |m| m.cherchee) {
        return Err(perdue(lire_config(&chemin)["adresse"].as_str().unwrap_or("")));
    }
    let ordinateur = adresses_locales();
    let voisins = std::thread::spawn(move || balayer(&ordinateur));
    let mut candidats: Vec<String> = chercher_bonjour().iter().filter_map(|t| t["adresse"].as_str().map(str::to_string)).collect();
    candidats.extend(voisins.join().unwrap_or_default());
    candidats.dedup();
    let r = retrouver_parmi(id, &chemin, &candidats, &mac_de);
    memoire(id, |m| (m.cherchee, m.enregistree) = (r.is_err(), Some(lire_enregistree(&chemin))));
    if let Ok(adresse) = &r {
        verifier(id, adresse);
    }
    r
}

fn perdue(adresse: &str) -> String {
    tr!(
        "L’imprimante ne répond plus à {adresse}, et elle n’a pas été retrouvée sur le réseau. Vérifiez qu’elle est allumée, puis « Chercher encore ».",
        "The printer no longer answers at {adresse}, and it was not found on the network. Check that it is on, then “Search again”."
    )
}

/// Parmi les imprimantes trouvées, celle dont la MAC est la MAC gardée : sa nouvelle adresse est gardée avec la clé, après
/// avoir vérifié son numéro de série. La clé ne part qu’à cette adresse-là. Un autre numéro de série : tout est oublié.
fn retrouver_parmi(id: &str, chemin: &Path, candidats: &[String], mac_de: &dyn Fn(&str) -> Option<String>) -> Result<String, String> {
    let c = lire_config(chemin);
    let (adresse, cle) = lire_enregistree(chemin);
    let code = || tr!("Saisissez le code à 6 chiffres affiché par l’imprimante, ou son mot de passe PrusaLink.", "Enter the 6-digit code shown by the printer, or its PrusaLink password.");
    let Some(mac) = c["mac"].as_str().filter(|_| !cle.is_empty()) else { return Err(code()) };
    let Some(nouvelle) = candidats.iter().find(|a| mac_de(a).as_deref() == Some(mac)) else {
        return Err(match candidats.first() {
            None => perdue(&adresse),
            Some(autre) => tr!(
                "L’imprimante ne répond plus à {adresse}. Une imprimante répond à {autre}, mais ce n’est pas celle enregistrée : si c’est la vôtre, choisissez-la dans « Chercher sur le réseau ». {}",
                "The printer no longer answers at {adresse}. A printer answers at {autre}, but it is not the saved one: if it is yours, choose it in “Search the network”. {}",
                code()
            ),
        });
    };
    match (c["serie"].as_str(), serie(id, nouvelle, &cle)?) {
        (Some(gardee), Some(lue)) if gardee != lue => {
            coffre::effacer(&compte(&c));
            ecrire_config(chemin, &json!({ "adresse": adresse }))?;
            Err(tr!(
                "À {nouvelle} répond une autre imprimante que celle enregistrée (autre numéro de série) : la clé est oubliée. {}",
                "Another printer than the saved one answers at {nouvelle} (other serial number): the key is forgotten. {}",
                code()
            ))
        }
        _ => {
            let mut c = c;
            c["adresse"] = json!(nouvelle);
            ecrire_config(chemin, &c)?;
            Ok(nouvelle.clone())
        }
    }
}

/// L’adresse matérielle (MAC) d’un appareil du réseau local, lue dans la table ARP du système (remplie par l’échange qui
/// vient d’avoir lieu). None : pas d’entrée (appareil sur un autre sous-réseau : on ne verrait que la box), ou refus.
fn mac_de(adresse: &str) -> Option<String> {
    let hote = adresse.rsplit_once(':').map_or(adresse, |(h, _)| h);
    let ip = (hote, 80).to_socket_addrs().ok()?.find_map(|a| match a.ip() {
        IpAddr::V4(ip) => Some(ip.to_string()),
        IpAddr::V6(_) => None,
    })?;
    mac_dans(&table_arp(&ip)?, &ip)
}

#[cfg(target_os = "linux")]
fn table_arp(_ip: &str) -> Option<String> {
    fs::read_to_string("/proc/net/arp").ok()
}
#[cfg(target_os = "macos")]
fn table_arp(ip: &str) -> Option<String> {
    let sortie = std::process::Command::new("/usr/sbin/arp").args(["-n", ip]).output().ok()?;
    Some(String::from_utf8_lossy(&sortie.stdout).into_owned())
}
#[cfg(windows)]
fn table_arp(ip: &str) -> Option<String> {
    use std::os::windows::process::CommandExt;
    let sortie = std::process::Command::new("arp").args(["-a", ip]).creation_flags(0x0800_0000).output().ok()?; // sans fenêtre de console
    Some(String::from_utf8_lossy(&sortie.stdout).into_owned())
}
/// Android : la table ARP est fermée aux applications (depuis Android 10) ; sans MAC, la clé reste liée à l’adresse
/// où elle a été saisie, et une imprimante qui change d’adresse se relie par son code.
#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
fn table_arp(_ip: &str) -> Option<String> {
    None
}

/// La MAC de `ip` dans une table ARP (macOS « ? (10.0.0.5) at 0:e0:4c:68:1:2 », Linux /proc/net/arp, Windows
/// « 10.0.0.5  00-e0-4c-68-01-02  dynamique »), écrite « 00:e0:4c:68:01:02 ».
fn mac_dans(table: &str, ip: &str) -> Option<String> {
    table.lines().filter(|l| l.split_whitespace().any(|t| t.trim_matches(|c| c == '(' || c == ')') == ip)).find_map(|l| {
        l.split_whitespace().find_map(|t| {
            let mac = t.split([':', '-']).map(|p| format!("{:0>2}", p.to_ascii_lowercase())).collect::<Vec<_>>().join(":");
            (est_mac(t) && mac != "00:00:00:00:00:00" && mac != "ff:ff:ff:ff:ff:ff").then_some(mac)
        })
    })
}

/// Six nombres hexadécimaux de un ou deux chiffres, séparés par « : » ou « - ».
pub fn est_mac(t: &str) -> bool {
    let parties: Vec<&str> = t.split([':', '-']).collect();
    parties.len() == 6 && parties.iter().all(|p| (1..=2).contains(&p.len()) && p.chars().all(|c| c.is_ascii_hexdigit()))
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
    // Android : écouter Bonjour demande un verrou multicast (WifiManager, côté Java) ; le balayage du réseau et le code
    // d'association suffisent
    if cfg!(target_os = "android") {
        return vec![];
    }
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
    let agent = sonde(400, 1500);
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

/// Un client sans clé, pour sonder une adresse : `connexion` et `total` en millisecondes.
fn sonde(connexion: u64, total: u64) -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_millis(connexion)))
        .timeout_global(Some(Duration::from_millis(total)))
        .http_status_as_error(false)
        .build()
        .into()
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
pub fn envoyer_fichier(app: AppHandle, chemin: String, id: Option<String>) -> Result<Value, String> {
    let chemin = Path::new(&chemin);
    let extension = chemin.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    if extension != "gcode" && extension != "bgcode" {
        return Err(tr!("Choisissez un fichier .gcode ou .bgcode.", "Choose a .gcode or .bgcode file."));
    }
    let imprimante = Imprimante::reliee_a(&app, id)?;
    let fichier = fs::File::open(chemin).map_err(|e| tr!("Fichier illisible : {e}", "Unreadable file: {e}"))?;
    let taille = fichier.metadata().map_err(|e| tr!("Fichier illisible : {e}", "Unreadable file: {e}"))?.len();
    let nom = nom_sur(&chemin.file_stem().unwrap_or_default().to_string_lossy(), &extension);
    resultat_envoi(imprimante.deposer(&nom, fichier, taille, true)?, &nom, true)
}

/// Lance l’impression (ou la musique) d’un fichier déjà sur la clé de l’imprimante.
#[tauri::command(async)]
pub fn imprimer(app: AppHandle, nom: String, id: Option<String>) -> Result<(), String> {
    if nom.is_empty() || !nom.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)) {
        return Err(tr!("Nom de fichier invalide.", "Invalid file name."));
    }
    match Imprimante::reliee_a(&app, id)?.requete("POST", &format!("{USB}{nom}"), &[], &b""[..], COURT)?.0 {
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
    pub(super) fn fausse_imprimante(reponse: &'static str) -> (String, std::thread::JoinHandle<String>) {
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
    fn sans_mac_la_cle_ne_part_qu_a_une_imprimante_de_ce_reseau() {
        use super::digne_de_la_cle as digne;
        use std::net::Ipv4Addr;
        let agent: ureq::Agent = ureq::Agent::config_builder().http_status_as_error(false).build().into();
        let prusalink = "HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Digest realm=\"Printer API\", nonce=\"1\"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
        // ordinateur sans MAC (autre sous-réseau) : un PrusaLink, sondé sans la clé, l'aura
        let (adresse, fil) = fausse_imprimante(prusalink);
        assert!(digne(&adresse, None, &agent));
        assert_eq!(fil.join().unwrap(), "GET /api/version HTTP/1.1");
        // un autre appareil à cette adresse (pas le refus de PrusaLink) : jamais
        let (adresse, _) = fausse_imprimante("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}");
        assert!(!digne(&adresse, None, &agent));
        // Android, même /24 (127.0.0.x) : un PrusaLink aura la clé (l'imprimante d'un ami, ou un imitateur : la limite écrite)
        let (adresse, _) = fausse_imprimante(prusalink);
        assert!(digne(&adresse, Some(&[Ipv4Addr::new(127, 0, 0, 9)]), &agent));
        // … et un autre appareil du même /24 : la sonde part, sans la clé, et il n'a rien
        let (adresse, fil) = fausse_imprimante("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}");
        assert!(!digne(&adresse, Some(&[Ipv4Addr::new(127, 0, 0, 9)]), &agent));
        assert_eq!(fil.join().unwrap(), "GET /api/version HTTP/1.1", "la sonde est partie, sans la clé");
        // Android qui ne voit aucun réseau : la sonde seule ; ordinateur : jamais le /24
        let ici = [Ipv4Addr::new(192, 168, 1, 20)];
        assert_eq!(super::reseaux_a_verifier(&ici, true), Some(&ici[..]));
        assert_eq!(super::reseaux_a_verifier(&[], true), None);
        assert_eq!(super::reseaux_a_verifier(&ici, false), None);
        // Android sur un autre Wi-Fi : rien n'est même sondé à cette adresse
        let ecoute = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        ecoute.set_nonblocking(true).unwrap();
        let ailleurs = ecoute.local_addr().unwrap().to_string();
        assert!(!digne(&ailleurs, Some(&[Ipv4Addr::new(192, 168, 1, 20)]), &agent));
        assert!(!digne(&ailleurs, Some(&[]), &agent), "sans réseau local");
        assert!(ecoute.accept().is_err(), "aucune connexion vers l'appareil d'un autre réseau");
    }

    /// Un faux appareil qui accepte `n` connexions (2 s au plus), répond `reponse(tête de la requête)` à chacune, et rend
    /// les têtes reçues : on y voit si la clé (X-Api-Key) est partie.
    fn faux_appareil(reponse: fn(&str) -> String, n: usize) -> (String, std::thread::JoinHandle<Vec<String>>) {
        use std::io::{Read, Write};
        let ecoute = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        ecoute.set_nonblocking(true).unwrap();
        let adresse = ecoute.local_addr().unwrap().to_string();
        let fil = std::thread::spawn(move || {
            let (fin, mut tetes) = (std::time::Instant::now() + std::time::Duration::from_secs(2), Vec::new());
            while tetes.len() < n && std::time::Instant::now() < fin {
                let Ok((mut flux, _)) = ecoute.accept() else { std::thread::sleep(std::time::Duration::from_millis(10)); continue };
                flux.set_nonblocking(false).unwrap();
                flux.set_read_timeout(Some(std::time::Duration::from_secs(2))).unwrap();
                let (mut recu, mut tampon) = (Vec::new(), [0u8; 2048]);
                while !recu.windows(4).any(|w| w == b"\r\n\r\n") {
                    match flux.read(&mut tampon) {
                        Ok(0) | Err(_) => break,
                        Ok(k) => recu.extend_from_slice(&tampon[..k]),
                    }
                }
                let tete = String::from_utf8_lossy(&recu).into_owned();
                flux.write_all(reponse(&tete).as_bytes()).unwrap();
                let _ = flux.shutdown(std::net::Shutdown::Write);
                let _ = flux.read_to_end(&mut Vec::new());
                tetes.push(tete);
            }
            tetes
        });
        (adresse, fil)
    }
    fn http(code: &str, corps: &str) -> String {
        format!("HTTP/1.1 {code}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{corps}", corps.len())
    }
    /// PrusaLink : 401 « Printer API » sans la bonne clé, sa version avec
    fn prusalink(tete: &str) -> String {
        if tete.to_ascii_lowercase().contains("x-api-key: cle42") {
            http("200 OK", r#"{"hostname":"coreone","firmware":"9.1.0","printer":"7.1.0"}"#)
        } else {
            "HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Digest realm=\"Printer API\", nonce=\"1\"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".into()
        }
    }

    #[test]
    fn derniere_erreur_lue_et_envoyee() {
        use crate::erreurs::{envoyer, lire};
        use serde_json::{json, Value};
        let _seul = SEUL.lock().unwrap_or_else(|p| p.into_inner());
        fn erreur(tete: &str) -> String {
            if tete.starts_with("GET /api/v1/od3d/error ") {
                http("200 OK", r#"{"id":42,"time":1797516180,"type":"BSOD","code":60902,"title":"planner.cpp:1234","message":"coreone: assert failed","version":"9.1.0+18000.OD3D.53","model":"CORE One"}"#)
            } else {
                prusalink(tete)
            }
        }
        let a = |adresse: String| super::Imprimante { id: "t".into(), adresse, cle: "cle42".into() };
        // une erreur : le rapport ; son message nommait l'imprimante (« coreone », lu dans /api/version), il est masqué
        let (adresse, fil) = faux_appareil(erreur, 2);
        let r = lire(&a(adresse), vec![], "41").unwrap();
        assert_eq!((r["id"].as_str(), r["rapport"]["code"].as_str(), r["rapport"]["titre"].as_str()), (Some("42"), Some("60902"), Some("planner.cpp:1234")));
        assert!(r["rapport"]["message"].as_str().unwrap().contains("masqué") && !r.to_string().contains("coreone"), "{r}");
        assert!(fil.join().unwrap()[0].starts_with("GET /api/v1/od3d/error HTTP/1.1"));
        // la même erreur, déjà vue : rien, et une seule requête
        let (adresse, fil) = faux_appareil(erreur, 1);
        assert_eq!(lire(&a(adresse), vec![], "42").unwrap(), Value::Null);
        assert_eq!(fil.join().unwrap().len(), 1);
        // pas d'erreur gardée, ou une réponse d'une autre forme : rien ; un ancien firmware (404) : dit, sans erreur
        for (reponse, attendu) in [
            ("HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n", Value::Null),
            ("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}", Value::Null),
            ("HTTP/1.1 200 OK\r\nContent-Length: 4\r\nConnection: close\r\n\r\nnope", Value::Null),
            ("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n", json!({ "inconnu": true })),
        ] {
            assert_eq!(lire(&a(fausse_imprimante(reponse).0), vec![], "").unwrap(), attendu, "{reponse}");
        }
        // l'envoi : le relais répond, refuse, ou n'est pas prêt (sans jeton)
        let (relais, fil) = fausse_imprimante("HTTP/1.1 201 Created\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        envoyer(&format!("http://{relais}/v1/rapport"), &r["rapport"]).unwrap();
        assert_eq!(fil.join().unwrap(), "POST /v1/rapport HTTP/1.1");
        for (reponse, dit) in [
            ("HTTP/1.1 429 Too Many Requests\r\nContent-Length: 0\r\nConnection: close\r\n\r\n", "trop de rapports"),
            ("HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n", "code 503"),
        ] {
            assert!(envoyer(&format!("http://{}/", fausse_imprimante(reponse).0), &json!({})).unwrap_err().contains(dit), "{reponse}");
        }
    }

    /// Les essais qui touchent la vérification (gardée en mémoire pour tout le programme) passent l'un après l'autre.
    static SEUL: std::sync::Mutex<()> = std::sync::Mutex::new(());

    #[test]
    fn toute_reponse_autre_que_prusalink_fait_reverifier() {
        let _seul = SEUL.lock().unwrap_or_else(|p| p.into_inner());
        for reponse in [
            "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
            "HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
            "HTTP/1.1 200 OK\r\nContent-Length: 4\r\nConnection: close\r\n\r\nnope",
        ] {
            let (adresse, _) = fausse_imprimante(reponse);
            super::verifier("t", &adresse);
            assert!(super::verifiee("t", &adresse));
            assert!(!super::verifiee("autre", &adresse), "la vérification d'une imprimante ne vaut pas pour une autre");
            assert!(super::Imprimante { id: "t".into(), adresse: adresse.clone(), cle: "cle42".into() }.lire("/api/version").is_err());
            assert!(!super::verifiee("t", &adresse), "{reponse}");
        }
    }

    #[test]
    fn enregistrer_et_tester_ne_renvoie_la_cle_gardee_qu_a_l_imprimante_verifiee() {
        let _seul = SEUL.lock().unwrap_or_else(|p| p.into_inner());
        use super::{enregistrer, lire_config, lire_enregistree, relier};
        use serde_json::json;
        let dossier = std::env::temp_dir().join(format!("printforge-relier-{}", std::process::id()));
        std::fs::create_dir_all(&dossier).unwrap();
        let chemin = dossier.join("imprimante.json");
        let sans_cle = |tetes: &[String]| tetes.iter().all(|t| !t.to_ascii_lowercase().contains("x-api-key"));
        // sans MAC (Android), champ vide : un autre appareil à l'adresse gardée (autre Wi-Fi) ne reçoit que la sonde
        let (autre, fil) = faux_appareil(|_| http("200 OK", "{}"), 3);
        enregistrer(&chemin, "", json!({ "adresse": autre }), "cle42").unwrap();
        let avant = std::fs::read_to_string(&chemin).unwrap();
        assert!(relier("e", &chemin, &autre, "", &|_| None).unwrap_err().contains("ne répond pas"));
        let tetes = fil.join().unwrap();
        assert!(tetes.len() == 1 && sans_cle(&tetes), "{tetes:?}");
        assert_eq!(std::fs::read_to_string(&chemin).unwrap(), avant, "rien d'écrit");
        // avec une MAC gardée qui n'est pas celle de l'appareil : la sonde seule, la MAC jamais effacée
        let (imitateur, fil) = faux_appareil(prusalink, 3);
        enregistrer(&chemin, "", json!({ "adresse": imitateur, "mac": "00:e0:4c:68:01:02" }), "cle42").unwrap();
        assert!(relier("e", &chemin, &imitateur, "", &|_| None).unwrap_err().contains("ne répond pas"));
        assert!(sans_cle(&fil.join().unwrap()));
        assert_eq!(lire_config(&chemin)["mac"], "00:e0:4c:68:01:02");
        // une clé saisie que l'appareil refuse : rien d'écrit non plus
        let (refus, _) = faux_appareil(prusalink, 3);
        let avant = std::fs::read_to_string(&chemin).unwrap();
        assert!(relier("e", &chemin, &refus, "mauvaise", &|_| None).unwrap_err().contains("Mot de passe refusé"));
        assert_eq!(std::fs::read_to_string(&chemin).unwrap(), avant);
        // sans MAC, la vraie imprimante (PrusaLink) : sondée sans la clé, puis essayée avec ; enregistrée ensuite
        let (imprimante, fil) = faux_appareil(prusalink, 3);
        enregistrer(&chemin, "", json!({ "adresse": imprimante }), "cle42").unwrap();
        let (v, adresse, cle) = relier("e", &chemin, &imprimante, "", &|_| None).unwrap();
        assert_eq!((v["hostname"].as_str(), adresse.as_str(), cle.as_str()), (Some("coreone"), imprimante.as_str(), "cle42"));
        let tetes = fil.join().unwrap();
        assert!(tetes.len() == 2 && sans_cle(&tetes[..1]) && tetes[1].to_ascii_lowercase().contains("x-api-key: cle42"), "{tetes:?}");
        assert_eq!(lire_enregistree(&chemin), (imprimante.clone(), "cle42".into()));
        // déjà dans la liste sous un autre nom : rien n'est écrit
        let avant = std::fs::read_to_string(&chemin).unwrap();
        let (meme, _) = faux_appareil(prusalink, 3);
        assert!(relier("f", &chemin, &meme, "cle42", &|_| Some("Atelier".into())).unwrap_err().contains("« Atelier »"));
        assert_eq!(std::fs::read_to_string(&chemin).unwrap(), avant);
        std::fs::remove_dir_all(&dossier).unwrap();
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
        enregistrer(&chemin, "192.168.1.50", serde_json::json!({ "adresse": "192.168.1.66" }), "cle66").unwrap();
        assert_eq!(coffre::lire("192.168.1.50"), None);
        assert_eq!(lire_enregistree(&chemin), ("192.168.1.66".into(), "cle66".into()));
        // sans trousseau : la clé reste dans le fichier, comme avant
        coffre::ABSENT.set(true);
        enregistrer(&chemin, "192.168.1.66", serde_json::json!({ "adresse": "192.168.1.70" }), "cle70").unwrap();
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

    #[test]
    fn mac_lue_dans_la_table_arp() {
        use super::mac_dans;
        let mac = Some("00:e0:4c:68:01:02".to_string());
        // macOS (arp -n), zéros de tête omis ; une entrée incomplète n'est pas une MAC
        assert_eq!(mac_dans("? (10.20.20.5) at 11:22:33:44:55:66 on en0\n? (10.20.20.57) at 0:e0:4c:68:1:2 on en0 ifscope [ethernet]\n", "10.20.20.57"), mac);
        assert_eq!(mac_dans("? (10.20.20.57) at (incomplete) on en0 ifscope [ethernet]\n", "10.20.20.57"), None);
        // Linux (/proc/net/arp) : une entrée vide (00:…) n'est pas une MAC
        let linux = "IP address       HW type     Flags       HW address            Mask     Device\n10.20.20.1       0x1         0x2         aa:bb:cc:dd:ee:ff     *        wlan0\n10.20.20.57      0x1         0x2         00:e0:4c:68:01:02     *        wlan0\n";
        assert_eq!(mac_dans(linux, "10.20.20.57"), mac);
        assert_eq!(mac_dans("10.20.20.57 0x1 0x0 00:00:00:00:00:00 * wlan0\n", "10.20.20.57"), None);
        // Windows (arp -a)
        let windows = "\r\nInterface : 10.20.20.12 --- 0x7\r\n  Adresse Internet      Adresse physique      Type\r\n  10.20.20.57           00-e0-4c-68-01-02     dynamique\r\n";
        assert_eq!(mac_dans(windows, "10.20.20.57"), mac);
        // l'adresse exacte seulement : 10.20.20.5 n'est pas 10.20.20.57
        assert_eq!(mac_dans(linux, "10.20.20.5"), None);
    }

    #[test]
    fn imprimante_retrouvee_par_sa_mac() {
        use super::{coffre, enregistrer, lire_config, lire_enregistree, retrouver_parmi};
        use serde_json::json;
        let dossier = std::env::temp_dir().join(format!("printforge-retrouver-{}", std::process::id()));
        std::fs::create_dir_all(&dossier).unwrap();
        let chemin = dossier.join("imprimante.json");
        let info = |serie: &str| -> &'static str {
            let corps = format!(r#"{{"serial":"{serie}","hostname":"coreone"}}"#);
            Box::leak(format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{corps}", corps.len()).into_boxed_str())
        };
        let mac = "00:e0:4c:68:01:02";
        let relier = || enregistrer(&chemin, "", json!({ "adresse": "10.20.20.50", "mac": mac, "serie": "CZPX1234" }), "cle42").unwrap();
        let autre_mac = |_: &str| Some("aa:bb:cc:dd:ee:ff".to_string());

        // l'adresse a changé, même MAC : retrouvée, la clé gardée, sans code ; la clé n'est partie que vers elle
        relier();
        let (nouvelle, fil) = super::tests::fausse_imprimante(info("CZPX1234"));
        let macs = |a: &str| if a == nouvelle { Some(mac.to_string()) } else { autre_mac(a) };
        assert_eq!(retrouver_parmi("r", &chemin, &["10.20.20.9".into(), nouvelle.clone()], &macs).unwrap(), nouvelle);
        assert_eq!(fil.join().unwrap(), "GET /api/v1/info HTTP/1.1");
        assert_eq!(lire_enregistree(&chemin), (nouvelle.clone(), "cle42".into()));
        assert_eq!(lire_config(&chemin)["mac"], mac);

        // une imprimante, mais une autre MAC (ou une MAC illisible) : rien ne lui est envoyé, le code est redemandé
        relier();
        let ecoute = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        ecoute.set_nonblocking(true).unwrap();
        let intrus = ecoute.local_addr().unwrap().to_string();
        for lecture in [&autre_mac as &dyn Fn(&str) -> Option<String>, &|_: &str| None] {
            let e = retrouver_parmi("r", &chemin, &[intrus.clone()], lecture).unwrap_err();
            assert!(e.contains(&intrus) && e.contains("pas celle enregistrée") && e.contains("code à 6 chiffres"), "{e}");
        }
        assert!(ecoute.accept().is_err(), "rien n'a été envoyé à l'autre appareil");
        assert_eq!(lire_enregistree(&chemin), ("10.20.20.50".into(), "cle42".into()));

        // même MAC, mais un autre numéro de série : tout est oublié, le code est redemandé
        let (nouvelle, _) = super::tests::fausse_imprimante(info("AUTRE"));
        let macs = |a: &str| (a == nouvelle).then(|| mac.to_string());
        let e = retrouver_parmi("r", &chemin, &[nouvelle.clone()], &macs).unwrap_err();
        assert!(e.contains("autre numéro de série") && e.contains("code à 6 chiffres"), "{e}");
        assert_eq!(coffre::lire(mac), None);
        assert_eq!(lire_enregistree(&chemin), ("10.20.20.50".into(), String::new()));
        assert!(lire_config(&chemin)["mac"].is_null());

        // rien trouvé : un message clair, qui dit « Chercher encore »
        relier();
        let e = retrouver_parmi("r", &chemin, &[], &autre_mac).unwrap_err();
        assert!(e.contains("ne répond plus à 10.20.20.50") && e.contains("« Chercher encore »"), "{e}");

        // enregistrée sans MAC (avant le §12, ou MAC illisible) : comme avant, le code est redemandé
        enregistrer(&chemin, mac, json!({ "adresse": "10.20.20.50" }), "cle42").unwrap();
        assert_eq!(coffre::lire("10.20.20.50").as_deref(), Some("cle42"));
        assert!(retrouver_parmi("r", &chemin, &[intrus], &|_: &str| Some(mac.into())).unwrap_err().contains("code à 6 chiffres"));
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
