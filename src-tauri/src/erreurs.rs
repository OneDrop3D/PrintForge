/* Les erreurs de l’imprimante : le dernier plantage, ou écran rouge, gardé par le firmware OneDrop3D
 * (GET /api/v1/od3d/error), et le rapport qui en est envoyé à OneDrop3D, seulement avec l’accord de l’utilisateur (la page
 * le demande). Le rapport part au relais, qui en fait un ticket PUBLIC (dépôt OneDrop3D/erreurs-firmware). Il ne contient
 * que ce que construit `rapport` : jamais la clé, l’adresse, la MAC, le numéro de série ou le nom de l’imprimante, ni un
 * nom de fichier. */
use crate::client;
use crate::imprimante::Imprimante;
use serde_json::{json, Map, Value};
use std::net::IpAddr;
use std::time::Duration;
use tauri::AppHandle;

const API: &str = "/api/v1/od3d/error";
const RELAIS: &str = "https://printforge-rapports.licences-relais-cloudflare.workers.dev/v1/rapport";

/// La dernière erreur de l’imprimante et son rapport, pour la page ; null s’il n’y en a pas, ou si c’est `vue`, celle que
/// la page connaît déjà. « inconnu » : un firmware qui ne sait pas les donner, la page ne redemande plus.
#[tauri::command(async)]
pub fn erreur_lire(app: AppHandle, vue: String) -> Result<Value, String> {
    let imprimante = Imprimante::reliee(&app)?;
    lire(&imprimante, imprimante.secrets(&app), &vue)
}

pub fn lire(imprimante: &Imprimante, mut secrets: Vec<String>, vue: &str) -> Result<Value, String> {
    let (code, corps) = imprimante.requete("GET", API, &[("Accept", "application/json")], (), Duration::from_secs(5))?;
    if code == 404 || code == 405 {
        return Ok(json!({ "inconnu": true }));
    }
    let e: Value = serde_json::from_str(&corps).unwrap_or_default();
    let id = texte(&e["id"]);
    if code != 200 || id.is_empty() || id == vue {
        return Ok(Value::Null);
    }
    // le nom de l’imprimante, pour qu’il ne parte pas dans le rapport
    secrets.extend(imprimante.lire("/api/version")?["hostname"].as_str().map(str::to_string));
    Ok(json!({ "id": id, "rapport": rapport(&e, &secrets) }))
}

/// Un champ de la réponse, texte ou nombre, sur une seule ligne ; vide s’il manque.
fn texte(v: &Value) -> String {
    let t = v.as_str().map(str::to_string).or_else(|| v.as_number().map(|n| n.to_string())).unwrap_or_default();
    t.split(|c: char| c.is_whitespace() || c.is_control()).filter(|m| !m.is_empty()).collect::<Vec<_>>().join(" ")
}

/// Ce qui est montré, puis envoyé : ces champs-là et rien d’autre, aux longueurs du relais (src/index.ts, CHAMPS).
fn rapport(e: &Value, secrets: &[String]) -> Value {
    let sans_prive = |t: String| if prive(&t, secrets) { tr!("(masqué : un nom ou une adresse)", "(hidden: a name or an address)") } else { t };
    let champs = [
        ("code", texte(&e["code"]), 5),
        ("type", texte(&e["type"]), 20),
        ("titre", Some(texte(&e["title"])).filter(|t| fichier_source(t)).unwrap_or_else(|| sans_prive(texte(&e["title"]))), 80),
        ("message", sans_prive(texte(&e["message"])), 400),
        ("version", texte(&e["version"]), 60),
        ("modele", texte(&e["model"]), 40),
        ("date", Some(texte(&e["time"])).filter(|t| t != "0").unwrap_or_default(), 40), // en secondes ; la page l’écrit en clair
        ("printforge", env!("CARGO_PKG_VERSION").to_string(), 20),
        ("systeme", format!("{} {}", std::env::consts::OS, std::env::consts::ARCH), 40),
    ];
    let pleins = champs.into_iter().filter(|(_, t, _)| !t.is_empty());
    Value::Object(pleins.map(|(nom, t, max)| (nom.to_string(), json!(t.chars().take(max).collect::<String>()))).collect::<Map<_, _>>())
}

/// « planner.cpp:1234 » : écrit par le compilateur, jamais privé, même si l’imprimante s’appelle « planner ».
fn fichier_source(t: &str) -> bool {
    t.rsplit_once(':').is_some_and(|(fichier, ligne)| {
        ligne.parse::<u32>().is_ok() && !fichier.contains(' ') && [".c", ".h", ".cpp", ".hpp", ".ipp"].iter().any(|x| fichier.ends_with(x))
    })
}

/// Le texte du firmware nomme l’imprimante, son réseau ou un fichier imprimé. Il est alors masqué en entier : un nom de
/// fichier peut contenir des espaces, et l’on ne saurait pas où il commence.
fn prive(texte: &str, secrets: &[String]) -> bool {
    let bas = texte.to_lowercase();
    let adresse = |mot: &str| {
        let mot = mot.trim_matches(|c: char| !c.is_ascii_hexdigit() && c != ':');
        let sans_port = mot.rsplit_once(':').map_or(mot, |(hote, _)| hote);
        let ip = |t: &str| t.parse::<IpAddr>().is_ok_and(|ip| !ip.is_unspecified()); // « :: » seul est du C++
        ip(mot) || ip(sans_port) || crate::imprimante::est_mac(mot)
    };
    secrets.iter().any(|s| !s.is_empty() && bas.contains(&s.to_lowercase()))
        || ["/usb", ".gcode", ".bgcode", ".gco"].iter().any(|f| bas.contains(f))
        || texte.split([' ', '=', ',', '(', ')']).any(adresse)
}

/// Envoie le rapport montré par la page.
#[tauri::command(async)]
pub fn erreur_envoyer(rapport: Value) -> Result<(), String> {
    envoyer(RELAIS, &rapport)
}

pub fn envoyer(relais: &str, rapport: &Value) -> Result<(), String> {
    let r = client(Duration::from_secs(15))
        .post(relais)
        .content_type("application/json")
        .send(rapport.to_string())
        .map_err(|e| tr!("Rapport pas envoyé : vérifiez la connexion à Internet ({e}).", "Report not sent: check the Internet connection ({e})."))?;
    match r.status().as_u16() {
        200 | 201 => Ok(()),
        429 => Err(tr!("Rapport pas envoyé : trop de rapports en ce moment. Réessayez plus tard.", "Report not sent: too many reports right now. Try again later.")),
        code => Err(tr!("Rapport pas envoyé : le service des rapports ne répond pas bien (code {code}). Réessayez plus tard.", "Report not sent: the report service is not working properly (code {code}). Try again later.")),
    }
}

#[cfg(test)]
mod tests {
    use super::{prive, rapport};
    use serde_json::json;

    #[test]
    fn rapport_sans_rien_de_prive() {
        let secrets: Vec<String> = ["192.168.1.50", "cleSecrete42", "00:e0:4c:68:01:02", "CZPX1234", "Atelier-Theo", ""].map(String::from).into();
        let e = json!({ "id": 7, "code": 60902, "type": "BSOD", "title": "planner.cpp:1234", "message": "assert\n failed \u{0}", "version": "9.1.0+18000.OD3D.53",
            "model": "CORE One", "time": 1797516180, "serial": "CZPX1234", "hostname": "Atelier-Theo", "wifi": "maison" });
        let r = rapport(&e, &secrets);
        let noms: Vec<&str> = r.as_object().unwrap().keys().map(String::as_str).collect();
        assert_eq!(noms.len(), 9, "{r}");
        assert!(noms.iter().all(|n| ["code", "type", "titre", "message", "version", "modele", "date", "printforge", "systeme"].contains(n)), "{r}");
        assert_eq!((r["code"].as_str(), r["titre"].as_str(), r["message"].as_str()), (Some("60902"), Some("planner.cpp:1234"), Some("assert failed")));
        assert_eq!(r["date"], "1797516180");
        // un message qui nomme l'imprimante, son réseau ou un fichier est masqué en entier
        for m in [
            "cannot open /usb/Mon chat.gcode", "file Mon chat.BGCODE missing", "connect 192.168.1.50 failed", "peer=10.0.0.7:80", "from (fe80::1)",
            "host atelier-theo", "key cleSecrete42", "sn czpx1234", "dev 0:E0:4C:68:1:2 lost",
        ] {
            assert!(prive(m, &secrets), "{m}");
            assert!(rapport(&json!({ "title": m, "message": m }), &secrets).to_string().matches("masqué").count() == 2, "{m}");
        }
        // … mais pas les vrais messages du firmware
        for m in [
            "planner.cpp:1234", "Bus error, PC 0812abcd, LR 08000001, address 20001234, task:gui", "std::array out of range", "PrusaGcodeSuite.cpp:88",
            "Tool is not mapped", "version 9.1.0", "Out of heap memory", "a :: b",
        ] {
            assert!(!prive(m, &secrets), "{m}");
        }
        // le fichier du firmware reste, même s'il contient le nom de l'imprimante
        let r = rapport(&json!({ "title": "coreone.cpp:12", "message": "coreone: x" }), &["coreone".into()]);
        assert!(r["titre"] == "coreone.cpp:12" && r["message"].as_str().unwrap().contains("masqué"), "{r}");
        // un champ absent ne gêne pas, un texte trop long est coupé à la longueur du relais
        let r = rapport(&json!({ "message": "é".repeat(900), "time": 0 }), &[]);
        assert_eq!(r["message"].as_str().unwrap().chars().count(), 400);
        assert!(["code", "titre", "date"].iter().all(|n| r.get(n).is_none()), "{r}");
    }
}
