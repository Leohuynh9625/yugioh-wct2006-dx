/**
 * Live interactive Design System & UI Kit gallery (/ui-kit.html).
 * Renders real game tokens, 8-corner DX bevel controls, Tier 1 Championship Metalwork dialogs,
 * Tier 2 Vault workspace panels, Deck Strip rows, HD Card sizes, and gameHeader variants.
 */

import { gameHeader } from "./ui/game_header.js";
import { createHdCard, VALID_CARD_SIZES, escapeHtml } from "./ui/card_render.js";
import { openConfirmModal, openEquipDeckModal, createDeckStripRow } from "./ui/ui_kit.js";
import { buildCardLookup } from "./data/presets.js";

const FALLBACK_CARDS = [
  { id: 89631139, artId: 89631139, name: "Blue-Eyes White Dragon", frameType: "normal", rarity: "Ultra Rare", atk: 3000, def: 2500, level: 8 },
  { id: 46986414, artId: 46986414, name: "Dark Magician", frameType: "normal", rarity: "Ultra Rare", atk: 2500, def: 2100, level: 7 },
  { id: 14558127, artId: 14558127, name: "Ash Blossom & Joyous Spring", frameType: "effect", rarity: "Super Rare", atk: 0, def: 1800, level: 3 },
  { id: 5318639, artId: 5318639, name: "Mystical Space Typhoon", frameType: "spell", rarity: "Rare" },
  { id: 44095762, artId: 44095762, name: "Mirror Force", frameType: "trap", rarity: "Ultra Rare" },
];

const SWATCHES = [
  ["Steel Bezel", "--dx-steel", "#7098ac"],
  ["Brass Trim", "--dx-brass", "#e6c583"],
  ["Championship Gold", "--gold", "#f5c451"],
  ["Millennium Cyan", "--cyan", "#22d3ee"],
  ["Danger Crimson", "--crimson", "#ef4444"],
  ["Legal Emerald", "--emerald", "#10b981"],
  ["Vault Glass", "--dx-vault-panel", "rgba(6, 12, 26, 0.88)"],
  ["Deep Canvas", "--bg-deep", "#050814"],
];

function toast(msg) {
  const root = document.getElementById("toast-root");
  if (!root) return;
  const el = document.createElement("div");
  el.className = "toast-item toast-info";
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

async function init() {
  let cards = FALLBACK_CARDS;
  let profile = { dp: 7500, activeDeckId: "starter_balanced", customDecks: {} };
  try {
    const res = await fetch("/api/bootstrap");
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.cards) && data.cards.length) cards = data.cards;
      if (data.profile) profile = data.profile;
    }
  } catch {
    // Offline static preview fallback
  }

  const { byId, byName } = buildCardLookup(cards);
  const pickCard = (name, fallbackIdx) =>
    byName.get(name.toLowerCase()) || FALLBACK_CARDS[fallbackIdx] || cards[0];

  const metaEl = document.getElementById("uikit-meta");
  if (metaEl) {
    metaEl.textContent = `VIEWPORT ${window.innerWidth}×${window.innerHeight} • VALID CARD SIZES: ${VALID_CARD_SIZES.join(" | ").toUpperCase()}`;
  }

  const root = document.getElementById("uikit-root");
  root.innerHTML = `
    <section class="uikit-section">
      <div class="uikit-sec-head">
        <h2>01. COLOR &amp; MATERIAL TOKENS</h2>
        <span>Defined globally in public/css/styles.css &amp; public/css/design_system.css</span>
      </div>
      <div class="uikit-swatch-grid">
        ${SWATCHES.map(
          ([label, token, hex]) => `
            <div class="uikit-swatch">
              <span class="uikit-swatch-chip" style="background:${hex}"></span>
              <div class="uikit-swatch-info">
                <strong>${escapeHtml(label)}</strong>
                <code>${escapeHtml(token)} · ${escapeHtml(hex)}</code>
              </div>
            </div>
          `,
        ).join("")}
      </div>
    </section>

    <section class="uikit-section">
      <div class="uikit-sec-head">
        <h2>02. UNIVERSAL 8-CORNER DX BEVEL CONTROLS</h2>
        <span>Active globally across all screens, #modal-root dialogs &amp; /ui-kit.html</span>
      </div>
      <div class="uikit-row">
        <button type="button" class="blade-btn blade-gold">PRIMARY GOLD</button>
        <button type="button" class="blade-btn blade-dark">SECONDARY DARK</button>
        <button type="button" class="blade-btn blade-danger">DANGER ACTION</button>
        <button type="button" class="blade-btn blade-gold btn-xs">COMPACT XS</button>
        <button type="button" class="blade-btn blade-gold" disabled>DISABLED</button>
      </div>
      <div class="uikit-row">
        <div class="game-tab-strip">
          <button type="button" class="gtab active">ACTIVE TAB</button>
          <button type="button" class="gtab">WING A (16)</button>
          <button type="button" class="gtab">FINALS STAGE</button>
          <button type="button" class="gtab gtab-sm">SMALL TAB</button>
        </div>
        <div class="match-fmt-toggle" role="group" aria-label="Match format preview" style="margin:0;">
          <button type="button" class="mft-opt active">SINGLE (Bo1)</button>
          <button type="button" class="mft-opt">MATCH (Bo3)</button>
        </div>
        <input type="text" class="game-input" placeholder="Game input field (zero native dropdowns)..." style="max-width:280px;" />
      </div>
    </section>

    <section class="uikit-section">
      <div class="uikit-sec-head">
        <h2>03. TWO-TIER SURFACE HIERARCHY &amp; LIVE MODALS (ESC TO CLOSE)</h2>
        <span>Tier 1: Championship Metalwork Dialogs • Tier 2: Clean Vault Workspaces</span>
      </div>
      <div class="uikit-two-col">
        <div class="dx-metal-dialog dx-modal-md" style="width:100%;margin-top:16px;">
          <div class="modal-tag">TIER 1 • CHAMPIONSHIP METALWORK</div>
          <h3>DIALOG &amp; EVENT SURFACE</h3>
          <p class="dx-modal-desc">Used for all <strong>#modal-root</strong> popups (Confirmations, Equip Deck, Import, Rename, Delete, Match Exit, Arena Analysis) and Tournament/Pre-Duel stages. Press <strong>ESC</strong> anytime to dismiss the topmost open dialog.</p>
          <p class="match-warning">Warning banner example used in irreversible or tournament forfeit prompts.</p>
          <div class="modal-footer">
            <button type="button" id="demo-open-confirm" class="blade-btn blade-gold">TEST CONFIRM MODAL</button>
            <button type="button" id="demo-open-equip" class="blade-btn blade-dark">TEST EQUIP DECK MODAL</button>
          </div>
        </div>

        <div class="dx-vault-panel" style="gap:10px;">
          <div class="deck-zone-tabs">
            <button type="button" class="deck-zone-tab active valid">MAIN <strong>40</strong> &bull; EX <strong>15</strong></button>
            <button type="button" class="deck-zone-tab valid">SIDE <strong>15</strong>/15</button>
          </div>
          <div style="font:700 11.5px var(--font-ui);color:var(--gold);letter-spacing:0.08em;">TIER 2 • CLEAN VAULT WORKSPACE + SHARED DECK STRIP ROWS</div>
          <div id="demo-strip-rows" style="display:flex;flex-direction:column;gap:4px;"></div>
        </div>
      </div>
    </section>

    <section class="uikit-section">
      <div class="uikit-sec-head">
        <h2>04. HD CARD RENDERER (VALID_CARD_SIZES GUARD)</h2>
        <span>Only "hand", "grid" (inside CSS Grid), and "showcase" are permitted</span>
      </div>
      <div class="uikit-card-stage" id="demo-card-stage"></div>
    </section>

    <section class="uikit-section">
      <div class="uikit-sec-head">
        <h2>05. SCREEN HEADER &amp; CONTEXT-AWARE BACK ROUTING</h2>
        <span>gameHeader(screen, title, dp, backLabel) — Back is click-only (ESC closes modals only)</span>
      </div>
      <div class="uikit-header-stack">
        <div class="uikit-header-frame">${gameHeader("demo-menu", "DEFAULT MENU RETURN", profile.dp, "MENU")}</div>
        <div class="uikit-header-frame">${gameHeader("demo-tourney", "TOURNAMENT SUB-SCREEN RETURN", profile.dp, "TOURNAMENT")}</div>
      </div>
    </section>
  `;

  // Populate shared Deck Strip Row samples
  const stripHost = root.querySelector("#demo-strip-rows");
  const sampleStrip = [
    { card: pickCard("Blue-Eyes White Dragon", 0), count: 3, isExtra: false, outBadge: false },
    { card: pickCard("Ash Blossom & Joyous Spring", 2), count: 2, isExtra: false, outBadge: true },
    { card: pickCard("Mystical Space Typhoon", 3), count: 2, isExtra: false, outBadge: false },
    { card: pickCard("Mirror Force", 4), count: 1, isExtra: false, outBadge: false },
  ];
  for (const item of sampleStrip) {
    const row = createDeckStripRow({ ...item, swapBtn: true, title: `Preview row: ${item.card.name}` });
    row.addEventListener("click", () => toast(`Clicked strip row: ${item.card.name}`));
    stripHost.appendChild(row);
  }

  // Populate HD Card size samples
  const cardStage = root.querySelector("#demo-card-stage");
  const addCardSample = (label, card, size, skin, wrapCls = "") => {
    const col = document.createElement("div");
    col.className = "uikit-card-demo";
    const hd = createHdCard(card, { size, tilt: true, skin, badge: skin === 4 ? "IN" : "" });
    if (wrapCls) {
      const box = document.createElement("div");
      box.className = wrapCls;
      box.appendChild(hd);
      col.appendChild(box);
    } else {
      col.appendChild(hd);
    }
    const cap = document.createElement("small");
    cap.textContent = label;
    col.appendChild(cap);
    cardStage.appendChild(col);
  };
  addCardSample('size: "hand" (102×149)', pickCard("Ash Blossom & Joyous Spring", 2), "hand", 2);
  addCardSample('size: "grid" (CSS Grid 813/1185)', pickCard("Dark Magician", 1), "grid", 4, "uikit-grid-box");
  addCardSample('size: "showcase" (245×357 • 3D Tilt)', pickCard("Blue-Eyes White Dragon", 0), "showcase", 5);

  // Interactive Modal Demos
  root.querySelector("#demo-open-confirm")?.addEventListener("click", () => {
    openConfirmModal({
      tag: "UI KIT DEMO",
      tagTone: "cyan",
      title: "TEST CHAMPIONSHIP CONFIRM MODAL",
      descHtml: "Press <strong>ESC</strong> on your keyboard or click any button below to test modal dismissal and focus restoration.",
      warningText: "ESC closes only the topmost open dialog — never leaves the current screen.",
      actions: [
        {
          id: "demo-ok",
          label: "CONFIRM ACTION",
          variant: "gold",
          onClick: (api) => {
            api.close();
            toast("Confirmed via openConfirmModal()");
          },
        },
        {
          id: "demo-danger",
          label: "DANGER",
          variant: "danger",
          onClick: (api) => {
            api.close();
            toast("Danger action clicked");
          },
        },
        { id: "demo-cancel", label: "CANCEL", variant: "dark" },
      ],
    });
  });

  root.querySelector("#demo-open-equip")?.addEventListener("click", () => {
    openEquipDeckModal({
      profile,
      byId,
      byName,
      activeDeckId: profile.activeDeckId,
      tag: "UI KIT • EQUIP DECK",
      title: "UNIFIED DECK PICKER PREVIEW",
      onPick: ({ name }) => toast(`Selected "${name}" (preview only — profile unchanged)`),
    });
  });
}

init();
