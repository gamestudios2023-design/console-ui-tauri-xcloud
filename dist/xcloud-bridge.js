/**
 * xcloud-bridge.js
 * ------------------
 * Ce script ne modifie PAS le fichier index.html (bundle d'Artifact,
 * fragile à éditer à la main). Il s'exécute à côté et observe le DOM
 * final une fois que l'interface console est rendue, pour brancher
 * les boutons "Jouer" / "Lancer" sur la vraie ouverture xCloud.
 *
 * Principe :
 *  - On mappe chaque titre de jeu affiché dans l'UI vers une URL
 *    xbox.com/play/games/<id> (à compléter par toi une fois que tu as
 *    les vrais identifiants de jeux xCloud).
 *  - Au clic sur un bouton "Jouer"/"Lancer"/"▶ Jouer", on appelle la
 *    commande Rust xcloud_open avec l'URL correspondante.
 *  - Un raccourci Échap ferme la webview xCloud et revient au
 *    dashboard (la logique de retour du dashboard reste inchangée,
 *    on ajoute juste la fermeture de la webview par-dessus).
 */

(function () {
  "use strict";

  // -----------------------------------------------------------------
  // 1. Mapping titre affiché (mockup) -> URL xCloud RÉELLE et
  //    vérifiée (récupérée sur xbox.com/play via recherche, juillet
  //    2026). Les titres du mockup sont fictifs, donc chacun est
  //    associé au vrai jeu xCloud le plus proche par genre, pour que
  //    "Jouer" ouvre toujours une vraie page de jeu fonctionnelle.
  //    Remplace librement ces associations par tes propres jeux
  //    préférés — il suffit de garder le même format d'URL.
  // -----------------------------------------------------------------
  const GAME_URL_MAP = {
    // Action-Aventure -> A Plague Tale: Requiem
    "Horizon des Cendres": "https://www.xbox.com/en-us/play/games/a-plague-tale-requiem/9ND0JVB184XL",
    // Course futuriste -> Forza Horizon 6
    "Nébula Drift": "https://www.xbox.com/en-us/play/games/forza-horizon-6-standard-edition/9N431PX143P8",
    // Exploration -> ASTRONEER
    "Le Chant des Profondeurs": "https://www.xbox.com/en-us/play/games/astroneer/9NBLGGH43KZB",
    // Rogue-lite / coop combat -> Deep Rock Galactic
    "Forge & Fracas": "https://www.xbox.com/en-us/play/games/deep-rock-galactic/9NHFVWX1V7QJ",
    // Plateforme narrative -> Celeste
    "Cité Verticale": "https://www.xbox.com/en-us/play/games/celeste/BWMQL2RPWBHB",
    // Stratégie -> Age of Empires IV
    "Moisson Rouge": "https://www.xbox.com/en-us/play/games/age-of-empires-iv-anniversary-edition/9PHH1ZWRSZ41",
    // Infiltration / action surnaturelle -> Ghostwire: Tokyo
    "Écho Zéro": "https://www.xbox.com/en-us/play/games/ghostwire-tokyo/9PKP39CL0C8D",
  };

  // -----------------------------------------------------------------
  // 1bis. Mapping pour l'onglet "Médias" : ce sont de vraies apps de
  //       streaming (pas des jeux xCloud), donc on ouvre directement
  //       leur site officiel dans la webview au lieu de xbox.com/play.
  // -----------------------------------------------------------------
  const MEDIA_URL_MAP = {
    "YouTube": "https://www.youtube.com",
    "Twitch": "https://www.twitch.tv",
    "Netflix": "https://www.netflix.com",
    "Spotify": "https://open.spotify.com",
    "Prime Video": "https://www.primevideo.com",
    "Disney+": "https://www.disneyplus.com",
    "Crunchyroll": "https://www.crunchyroll.com",
  };

  const XCLOUD_HOME_URL = "https://www.xbox.com/play";

  // -----------------------------------------------------------------
  // 2. Accès au bridge Tauri (window.__TAURI__ est injecté
  //    automatiquement par le runtime Tauri dans la webview).
  // -----------------------------------------------------------------
  function invoke(cmd, args) {
    if (!window.__TAURI__ || !window.__TAURI__.core) {
      console.warn("[xcloud-bridge] Tauri API indisponible (hors app Tauri ?)");
      return Promise.resolve();
    }
    return window.__TAURI__.core.invoke(cmd, args);
  }

  // -----------------------------------------------------------------
  // 2bis. CATALOGUE COMPLET DYNAMIQUE
  // -----------------------------------------------------------------
  // Le carousel natif de l'interface (les 14 tuiles) vient d'un
  // tableau figé dans le bundle — on ne peut pas l'étendre depuis
  // l'extérieur sans risquer de casser son état interne (le bundle
  // encapsule sa classe Component, aucune référence n'est exposée
  // globalement pour la modifier proprement).
  //
  // Pour "tous les jeux" sans mentir sur ce qui est fait, on ajoute
  // une vue séparée : un bouton "Tout le catalogue" qui ouvre une
  // grille en overlay, remplie dynamiquement au clic en appelant
  // xcloud_fetch_catalog (qui va chercher la vraie liste à jour sur
  // xbox.com à ce moment précis, pas une liste figée).
  let catalogCache = null;

  async function fetchFullCatalog() {
    if (catalogCache) return catalogCache;
    try {
      const games = await invoke("xcloud_fetch_catalog");
      catalogCache = games;
      return games;
    } catch (err) {
      console.error("[xcloud-bridge] échec récupération catalogue complet:", err);
      return [];
    }
  }

  function buildCatalogOverlay() {
    const overlay = document.createElement("div");
    overlay.id = "xcloud-full-catalog-overlay";
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:99999;background:rgba(6,8,14,0.97);" +
      "display:none;flex-direction:column;padding:40px;overflow:hidden;" +
      "font-family:'Sora',sans-serif;color:#eef2fb;";

    overlay.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:24px">' +
      '  <div style="font-size:28px;font-weight:700">Catalogue complet Xbox Cloud Gaming</div>' +
      '  <div id="xcloud-catalog-close" style="cursor:pointer;font-size:15px;padding:10px 22px;border:1px solid rgba(255,255,255,0.25);border-radius:24px">Fermer (Échap)</div>' +
      '</div>' +
      '<div id="xcloud-catalog-status" style="opacity:0.7;margin-bottom:16px">Chargement du catalogue à jour depuis xbox.com…</div>' +
      '<div id="xcloud-catalog-grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:16px;overflow-y:auto;padding-right:8px"></div>';

    document.body.appendChild(overlay);

    overlay.querySelector("#xcloud-catalog-close").addEventListener("click", () => {
      overlay.style.display = "none";
    });

    return overlay;
  }

  async function openFullCatalog() {
    let overlay = document.getElementById("xcloud-full-catalog-overlay");
    if (!overlay) overlay = buildCatalogOverlay();
    overlay.style.display = "flex";

    const status = overlay.querySelector("#xcloud-catalog-status");
    const grid = overlay.querySelector("#xcloud-catalog-grid");

    const games = await fetchFullCatalog();

    if (games.length === 0) {
      status.textContent =
        "Impossible de charger le catalogue complet pour le moment (site indisponible ou structure changée). Réessaie plus tard.";
      grid.innerHTML = "";
      return;
    }

    status.textContent = games.length + " jeux trouvés sur xbox.com/play (liste à jour, récupérée à l'instant).";
    grid.innerHTML = "";

    for (const g of games) {
      const card = document.createElement("div");
      card.style.cssText =
        "background:#151a26;border-radius:12px;padding:14px;cursor:pointer;" +
        "border:1px solid rgba(255,255,255,0.08);transition:transform 150ms ease;";
      card.onmouseenter = () => (card.style.transform = "translateY(-3px)");
      card.onmouseleave = () => (card.style.transform = "translateY(0)");
      card.innerHTML =
        '<div style="font-size:15px;font-weight:600;margin-bottom:6px">' + g.title + "</div>" +
        '<div style="font-size:12px;opacity:0.55">Xbox Cloud Gaming</div>';
      card.addEventListener("click", () => {
        invoke("xcloud_open", { gameUrl: g.url }).catch((err) =>
          console.error("[xcloud-bridge] échec ouverture:", err)
        );
      });
      grid.appendChild(card);
    }
  }

  function addCatalogButton() {
    // On ajoute un petit bouton flottant, non intrusif, plutôt que de
    // toucher au DOM interne du bundle.
    const btn = document.createElement("div");
    btn.textContent = "Tout le catalogue";
    btn.style.cssText =
      "position:fixed;bottom:24px;right:24px;z-index:9998;background:rgba(255,255,255,0.1);" +
      "backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,0.2);border-radius:24px;" +
      "padding:12px 22px;font-size:14px;font-family:'Sora',sans-serif;color:#eef2fb;" +
      "cursor:pointer;";
    btn.addEventListener("click", openFullCatalog);
    document.body.appendChild(btn);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", addCatalogButton);
  } else {
    addCatalogButton();
  }

  function openXCloud(title) {
    // Jeu connu -> ouvre la page xCloud du jeu.
    if (title && GAME_URL_MAP[title]) {
      invoke("xcloud_open", { gameUrl: GAME_URL_MAP[title] }).catch((err) =>
        console.error("[xcloud-bridge] échec ouverture xCloud:", err)
      );
      return;
    }
    // App média connue -> ouvre son site directement (même webview).
    if (title && MEDIA_URL_MAP[title]) {
      invoke("xcloud_open", { gameUrl: MEDIA_URL_MAP[title] }).catch((err) =>
        console.error("[xcloud-bridge] échec ouverture média:", err)
      );
      return;
    }
    // Rien de reconnu -> page d'accueil xCloud par défaut.
    invoke("xcloud_open", { gameUrl: XCLOUD_HOME_URL }).catch((err) =>
      console.error("[xcloud-bridge] échec ouverture xCloud:", err)
    );
  }

  function closeXCloud() {
    invoke("xcloud_close").catch((err) =>
      console.error("[xcloud-bridge] échec fermeture xCloud:", err)
    );
  }

  // -----------------------------------------------------------------
  // 3. Trouve le titre (jeu OU média) actuellement affiché dans l'UI,
  //    en lisant le texte du plus gros titre visible à l'écran. On ne
  //    dépend pas de la structure interne du bundle, juste du texte
  //    rendu.
  // -----------------------------------------------------------------
  function currentGameTitle() {
    const known = [...Object.keys(GAME_URL_MAP), ...Object.keys(MEDIA_URL_MAP)];
    const all = document.querySelectorAll("body *");
    for (const el of all) {
      const text = (el.textContent || "").trim();
      if (known.includes(text) && el.children.length === 0) {
        return text;
      }
    }
    return null;
  }

  // -----------------------------------------------------------------
  // 4. Détection des clics "Jouer" par délégation d'événement globale.
  //    On cible les libellés de bouton utilisés dans l'UI : "Jouer",
  //    "Lancer", "▶ Jouer", "Ouvrir".
  // -----------------------------------------------------------------
  const PLAY_LABELS = ["jouer", "▶ jouer", "lancer", "ouvrir"];

  document.addEventListener(
    "click",
    (e) => {
      const el = e.target.closest("div, button");
      if (!el) return;
      const text = (el.textContent || "").trim().toLowerCase();
      if (PLAY_LABELS.includes(text)) {
        const title = currentGameTitle();
        openXCloud(title);
      }
    },
    true // capture phase : on intercepte avant que le bundle ne gère son propre clic
  );

  // -----------------------------------------------------------------
  // 5. Échap ferme aussi la webview xCloud si jamais elle était
  //    ouverte (en plus du retour au dashboard déjà géré par l'UI).
  // -----------------------------------------------------------------
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") {
        const overlay = document.getElementById("xcloud-full-catalog-overlay");
        if (overlay && overlay.style.display !== "none") {
          overlay.style.display = "none";
          return;
        }
        closeXCloud();
      }
    },
    true
  );

  console.log("[xcloud-bridge] prêt — clics 'Jouer' branchés sur xCloud.");
})();
