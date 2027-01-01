/**
 * Final Overhaul Egyptian Pre-Duel Loading Screen controller.
 * Frameless hooded Arena duelists flanking the rotating astrolabe & Arena VS emblem,
 * with a real weighted gold progress bar during Tier 3 contextual preloading.
 */

import { escapeHtml } from "./card_render.js";
import { resolveArenaTheme } from "./arena_theme.js";

const DUEL_TIPS = [
  "Hover any card on the field or hand to inspect its artwork and live stats.",
  "Switch CHAIN between AUTO, ON, and OFF inside the duel HUD to control response timing.",
  "Drag an attacking monster directly onto the opponent's standee for a Direct Attack.",
  "Card artworks and audio are cached locally on demand for smooth 60 FPS duels.",
  "Use SPEED in the duel toolbar to adjust animation pacing between Fast, Normal, and Slow.",
];

export function mountDuelLoadingScreen(root, extra, profile) {
  const mode = extra?.mode || "cpu";
  const opp = extra?.cpuOpponent || null;
  const arenaTheme = resolveArenaTheme(opp, mode, profile?.settings?.arenaMode);

  const bgCandidates = [
    "/assets/loading/sanctum-bg.jpg",
    arenaTheme?.background,
    "/assets/temple/portal.jpg",
  ].filter(Boolean);
  const bgUrl = bgCandidates[0];
  const tip = DUEL_TIPS[Math.floor(Math.random() * DUEL_TIPS.length)];

  root.innerHTML = `
    <section class="dx-duel-loading" aria-busy="true" aria-label="Preparing duel">
      <div class="dx-load-bg" style='--load-bg-url: url("${escapeHtml(bgUrl)}")'></div>
      <div class="dx-load-vignette" aria-hidden="true"></div>

      <div class="dx-load-stage">
        <div class="dx-load-duelist is-player">
          <div class="dx-load-standee">
            <img src="/assets/arena/hooded-duelist.png" alt="" draggable="false" />
          </div>
        </div>

        <div class="dx-load-center" aria-hidden="true">
          <img class="dx-load-crest" src="/assets/loading/crest-seal.png" alt="" draggable="false" />
          <div class="dx-load-crest-fallback" hidden></div>
          <img class="dx-load-vs-img" src="/assets/arena_vs.png" alt="VS" draggable="false" />
        </div>

        <div class="dx-load-duelist is-opponent">
          <div class="dx-load-standee">
            <img src="/assets/arena/hooded-duelist.png" alt="" draggable="false" />
          </div>
        </div>
      </div>

      <footer class="dx-load-bottom">
        <div class="dx-load-status-row">
          <span class="dx-load-stage-label" id="dx-load-stage-label">Preparing Duel Engine &amp; Scripts</span>
          <span class="dx-load-pct" id="dx-load-pct">0%</span>
        </div>
        <div class="dx-load-bar-frame">
          <div class="dx-load-bar-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" id="dx-load-bar-track">
            <div class="dx-load-bar-fill" id="dx-load-bar-fill"></div>
          </div>
        </div>
        <div class="dx-load-tip">${escapeHtml(tip)}</div>
      </footer>
    </section>
  `;

  // Graceful image fallbacks
  const bgEl = root.querySelector(".dx-load-bg");
  if (bgEl) {
    const probe = new Image();
    probe.onerror = () => {
      const alt = bgCandidates[1] || "/assets/temple/portal.jpg";
      bgEl.style.setProperty("--load-bg-url", `url("${alt}")`);
    };
    probe.src = bgUrl;
  }

  const crestImg = root.querySelector(".dx-load-crest");
  const crestFallback = root.querySelector(".dx-load-crest-fallback");
  if (crestImg && crestFallback) {
    crestImg.addEventListener("error", () => {
      crestImg.hidden = true;
      crestFallback.hidden = false;
    }, { once: true });
  }

  const stageLabel = root.querySelector("#dx-load-stage-label");
  const pctEl = root.querySelector("#dx-load-pct");
  const fillEl = root.querySelector("#dx-load-bar-fill");
  const trackEl = root.querySelector("#dx-load-bar-track");
  let highestPct = 0;

  return {
    update({ percent = 0, stage = "" } = {}) {
      const clamped = Math.max(highestPct, Math.min(100, Math.round(percent)));
      highestPct = clamped;
      if (fillEl) fillEl.style.width = `${clamped}%`;
      if (pctEl) pctEl.textContent = `${clamped}%`;
      if (trackEl) trackEl.setAttribute("aria-valuenow", String(clamped));
      if (stageLabel && stage) stageLabel.textContent = stage;
    },
    async leave() {
      const section = root.querySelector(".dx-duel-loading");
      if (!section) return;
      section.setAttribute("aria-busy", "false");
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
        section.classList.add("is-leaving");
        await new Promise((r) => setTimeout(r, 220));
      }
    },
  };
}
