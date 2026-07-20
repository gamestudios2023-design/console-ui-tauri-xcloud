# Console UI — app Tauri

Interface type console (HTML/JS) dans une fenêtre Tauri (Rust).

## Prérequis
- Rust : https://rustup.rs
- Tauri CLI : `cargo install tauri-cli --version "^2"`
- Sous Linux : les dépendances webkit2gtk (voir doc Tauri)

## Lancer en dev
```bash
cd tauri-app
cargo tauri dev
```

## Compiler l'exécutable
```bash
cargo tauri build
```
(ajoutez des icônes dans `src-tauri/icons/` et listez-les dans `tauri.conf.json` pour le bundle final)

## Structure
- `dist/index.html` — toute l'interface (fichier autonome)
- `src-tauri/` — le côté Rust

La manette fonctionne via l'API Gamepad de la webview. Échap = retour, Entrée = valider, Tab = Jeux/Médias.
