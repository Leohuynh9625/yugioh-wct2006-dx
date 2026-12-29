# DESIGN.md — Yu-Gi-Oh! Ultimate Masters: WCT 2006 DX Design System

This document is the authoritative UI/UX contract for every screen, dialog, and control in **Yu-Gi-Oh! Ultimate Masters: WCT 2006 DX**. Live interactive examples are viewable in-game via **`DX · UI KIT`** (`/ui-kit.html`).

---

## 1. Two-Tier Surface Hierarchy

### Universal Controls (100% Global)
- **8-Corner Metallic DX Bevel Buttons & Tabs** (`.blade-btn.blade-gold`, `.blade-btn.blade-dark`, `.blade-btn.blade-danger`, `.btn-xs`, `button.gtab`) are applied globally across `.vault-screen-bg`, `#modal-root`, `.dx-ui-root`, and Duel HUD trays.
- **Never** introduce legacy flat skewed buttons or native `<select>` dropdowns anywhere.

### Tier 1 Surface — Championship Metalwork (Dialogs & Event Stages)
- **Tokens**: `--dx-steel` (`#7098ac`), `--dx-brass` (`#e6c583`), `--dx-panel`, `--dx-trim` (defined in `public/css/design_system.css`).
- **Anatomy**:
  - Steel-blue & brass double-bezel frame (`border-radius: 16px`, `overflow: visible` so outer brackets & ribbon never clip).
  - 4-corner ornamental metal brackets (`::before` trim).
  - Hexagonal top ribbon tag (`.modal-tag`, with optional `.is-cyan` / `.is-danger` tint).
  - Diamond-divided `Cinzel` heading (`h3` with centered 45° gold diamond divider).
  - Scrollable inner content MUST sit inside `.dx-modal-scroll` (never set `overflow: auto` directly on `.game-modal`).
- **Where to use**: All `#modal-root` dialogs (`openGameModal`, `openConfirmModal`, `openEquipDeckModal`), Pre-Duel Coin Toss / Turn Choice, Match Exit, and Tournament Bracket/Lobby panels.

### Tier 2 Surface — Clean Vault Workspace (Data-Dense Screens)
- **Tokens**: `--dx-vault-panel` (`rgba(6, 12, 26, 0.88)`), `--dx-vault-border` (`rgba(245, 196, 81, 0.36)`).
- **Anatomy**: Full-bleed `.vault-screen-bg` with edge-to-edge `gameHeader(...)` (zero outer padding on `.vault-screen-bg`!) and high-density `.dx-vault-panel` / `.studio-*` columns.
- **Where to use**: Deck Studio, Between-Game Side Decking, Card Gallery, Booster Shop, Options.

---

## 2. Mandatory Shared JS Primitives (`public/js/ui/ui_kit.js`)

**Never hand-write raw `<div class="modal-backdrop"><div class="game-modal">...` strings in feature files.** Always use `public/js/ui/ui_kit.js`:

| Primitive | Purpose |
| --- | --- |
| `openGameModal(opts)` | Opens any Tier 1 Championship Metalwork dialog (`size`: `"sm" \| "md" \| "lg" \| "xl"`), registers `ESC`-to-close on the modal stack, and restores focus on close. |
| `openConfirmModal(opts)` | Multi-button confirmation/choice dialog (`actions: [{ id, label, variant: "gold" \| "danger" \| "dark", onClick }]`, optional `warningText`). |
| `openEquipDeckModal(opts)` | Unified Starter & Custom Deck picker with cover crop thumbnails and `Main • Extra • Side` counts. |
| `createDeckStripRow(opts)` | Grouped `×N` card row (`frame-*`, `[EX]` prefix, `OUT` badge, `⇄` swap icon) shared across Side Decking & UI Kit. |

---

## 3. Card Renderer Contract (`public/js/ui/card_render.js`)

- Only **`VALID_CARD_SIZES`** are permitted in `createHdCard(card, { size })`:
  - `"hand"` (`102×149px` fixed hand strip card)
  - `"grid"` (`width: 100%; aspect-ratio: 813 / 1185` — **MUST** live inside a CSS Grid container with explicit column tracks, never an unconstrained flex container!)
  - `"showcase"` (`245×357px` featured 3D tilt card)
- Unknown sizes automatically fall back to `"grid"` with a console warning and are rejected by `tools/test_design_system.mjs`.

---

## 4. Keyboard & Navigation Interaction Rules

1. **`ESC` closes ONLY the topmost open `#modal-root` dialog** (managed centrally by `ui_kit.js`).
2. **Screen Back Navigation (`< MENU` / `< TOURNAMENT`) is click-only** on the top-left `gameHeader` button — never bind `ESC` to exit top-level screens.
3. **Context-Aware Return Routing**: When opening a sub-screen (e.g. Deck Studio from Tournament), pass `{ returnTo: "tournament", backLabel: "TOURNAMENT" }` to `navigate(...)` and pass `ctx.backLabel || "MENU"` into `gameHeader(screen, title, dp, backLabel)`.

---

## 5. Verification Gate
Run `node tools/test_design_system.mjs` after any UI edit to verify zero `<select>` chrome, valid `createHdCard` sizes, stylesheet registration, and zero raw `.game-modal` bypasses.
