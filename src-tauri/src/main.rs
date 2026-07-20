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

#[tauri::command]
async fn xcloud_open(app: tauri::AppHandle, game_url: Option<String>) -> Result<(), String> {
    // Tauri v2: get_webview_window gives a WebviewWindow; the underlying
    // Window (which owns add_child / get_webview for child webviews) is
    // reached via .as_ref::<tauri::Window<_>>()
    let webview_window = app
        .get_webview_window("main")
        .ok_or_else(|| "fenêtre principale introuvable".to_string())?;
    let window: &tauri::Window = webview_window.as_ref();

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

#[tauri::command]
async fn xcloud_close(app: tauri::AppHandle) -> Result<(), String> {
    let webview_window = app
        .get_webview_window("main")
        .ok_or_else(|| "fenêtre principale introuvable".to_string())?;
    let window: &tauri::Window = webview_window.as_ref();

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
