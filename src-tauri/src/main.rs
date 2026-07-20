#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use regex::Regex;
use serde::Serialize;
use tauri::{
    webview::WebviewBuilder, LogicalPosition, LogicalSize, Manager, WebviewUrl,
};

const XCLOUD_LABEL: &str = "xcloud";
const XCLOUD_BASE_URL: &str = "https://www.xbox.com/play";
const XCLOUD_CATALOG_URL: &str = "https://www.xbox.com/en-us/play/gallery/all-games";

#[derive(Serialize, Clone)]
struct CatalogGame {
    title: String,
    url: String,
    cover: Option<String>,
}

/// Récupère le catalogue COMPLET des jeux Xbox Cloud Gaming, à jour,
/// directement depuis xbox.com au moment de l'appel (pas de liste
/// figée dans le code).
///
/// ATTENTION — points de fragilité assumés :
///  - xbox.com/play est une page React qui charge son catalogue via
///    des appels internes ; on récupère le HTML brut et on en extrait
///    les liens de jeux par regex, plutôt que de dépendre d'un rendu
///    JS complet (pas de moteur JS côté Rust ici).
///  - Si Microsoft change la structure de la page, cette regex peut
///    ne plus rien trouver : dans ce cas la commande renvoie une
///    erreur claire plutôt qu'un plantage silencieux, et le
///    frontend doit alors garder son catalogue de secours local.
///  - Les covers ne sont pas extraites ici (nécessiterait un rendu JS
///    complet) : le frontend affichera un dégradé de secours pour les
///    jeux sans cover, ou pourra faire un second appel ciblé plus tard.
#[tauri::command]
async fn xcloud_fetch_catalog() -> Result<Vec<CatalogGame>, String> {
    let client = reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")
        .build()
        .map_err(|e| e.to_string())?;

    let body = client
        .get(XCLOUD_CATALOG_URL)
        .send()
        .await
        .map_err(|e| format!("échec requête catalogue: {e}"))?
        .text()
        .await
        .map_err(|e| format!("échec lecture réponse: {e}"))?;

    let link_re = Regex::new(r#"/play/games/([a-z0-9-]+)/([A-Z0-9]{8,14})"#)
        .map_err(|e| e.to_string())?;

    let mut seen = std::collections::HashSet::new();
    let mut games = Vec::new();

    for cap in link_re.captures_iter(&body) {
        let slug = &cap[1];
        let id = &cap[2];
        let url = format!("https://www.xbox.com/en-us/play/games/{slug}/{id}");
        if !seen.insert(url.clone()) {
            continue;
        }
        let title = slug
            .split('-')
            .map(|w| {
                let mut c = w.chars();
                match c.next() {
                    Some(f) => f.to_uppercase().collect::<String>() + c.as_str(),
                    None => String::new(),
                }
            })
            .collect::<Vec<_>>()
            .join(" ");

        games.push(CatalogGame {
            title,
            url,
            cover: None,
        });
    }

    if games.is_empty() {
        return Err(
            "Aucun jeu trouvé sur la page catalogue — la structure du site a peut-être changé."
                .to_string(),
        );
    }

    Ok(games)
}

/// Crée (si besoin) et affiche la webview Xbox Cloud Gaming, puis la
/// navigue vers l'URL du jeu demandé (ou vers la page d'accueil xCloud
/// si aucun jeu précis n'est fourni).
#[tauri::command]
async fn xcloud_open(app: tauri::AppHandle, game_url: Option<String>) -> Result<(), String> {
    let window = app
        .get_window("main")
        .ok_or_else(|| "fenêtre principale introuvable".to_string())?;

    let target_url = game_url.unwrap_or_else(|| XCLOUD_BASE_URL.to_string());
    let url: tauri::Url = target_url.parse().map_err(|e| format!("URL invalide: {e}"))?;

    if let Some(webview) = window.get_webview(XCLOUD_LABEL) {
        webview.navigate(url).map_err(|e| e.to_string())?;
        webview.show().map_err(|e| e.to_string())?;
    } else {
        let size = window.inner_size().map_err(|e| e.to_string())?;
        let scale = window.scale_factor().map_err(|e| e.to_string())?;
        let logical: LogicalSize<f64> = size.to_logical(scale);

        window
            .add_child(
                WebviewBuilder::new(XCLOUD_LABEL, WebviewUrl::External(url))
                    .zoom_hotkeys_enabled(true),
                LogicalPosition::new(0.0, 0.0),
                logical,
            )
            .map_err(|e| e.to_string())?;
    }

    Ok(())
}

/// Cache la webview xCloud (sans la détruire, pour garder la session
/// Microsoft/Game Pass active) et rend la main au dashboard.
#[tauri::command]
async fn xcloud_close(app: tauri::AppHandle) -> Result<(), String> {
    let window = app
        .get_window("main")
        .ok_or_else(|| "fenêtre principale introuvable".to_string())?;

    if let Some(webview) = window.get_webview(XCLOUD_LABEL) {
        let blank: tauri::Url = "about:blank".parse().unwrap();
        let _ = webview.navigate(blank);
        webview.hide().map_err(|e| e.to_string())?;
    }

    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![
            xcloud_open,
            xcloud_close,
            xcloud_fetch_catalog
        ])
        .run(tauri::generate_context!())
        .expect("erreur au lancement de l'application");
}
