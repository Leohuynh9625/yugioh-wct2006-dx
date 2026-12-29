# AGENTS.md — AI & Developer Continuity Guide (Build 12252026)

This repository is a self-contained portable DevKit for **Yu-Gi-Oh! Ultimate Masters: WCT 2006 HD** (Python `server.py` + WebView2 desktop shell + vanilla ES-module frontend + OCGCore WASM).

## 1. Zero-Build Live Override (How Edits Work Immediately)
- `YuGiOh_WCT2006_HD.exe` always prefers **`./public/`**, **`./data/`**, **`./cache/`**, and (starting Build `12252026` in `desktop_app.py`) external **`./updater.py`** & **`./server.py`** sitting next to the `.exe` over its embedded PyInstaller `_MEIPASS` bundle (2,879 HD artworks / ~407.2 MB).
- When editing any `.js`, `.css`, `.html`, or `.json` file under `public/` or `data/`, simply press **`F5`** inside the running game window — **no rebuild needed**.
- When editing **`server.py`**, **`updater.py`**, or **`desktop_app.py`**, restart the game (or run **`Launch_Dev_Mode.bat`**).
- **WARNING**: Do **NOT** overwrite `YuGiOh_WCT2006_HD.exe` with a fresh PyInstaller build unless you extract/include all 2,879 embedded HD artworks (`299 crop` + `2,580 full`, ~407.2 MB), otherwise the embedded fallback art cache would be lost.

## 2. Save File Protection
- **NEVER overwrite or delete `data/player_profile.json`**. It stores `dp`, `ownedCards`, `customDecks`, `cardSkins`, `glitchBossDeck`, and `settings`.
- `data/player_profile.json` is listed in `.gitignore` so Git operations never overwrite player progress.
- When adding new top-level keys to `default_profile()` in `server.py`, merge backward-compatibly (`base.update(data)`).

## 3. Architecture & Key Files
- `public/js/main.js` — Top-level screen router (`hub`, `campaign`, `puzzles`, `deck`, `gallery`, `shop`, `settings`, `arena`, `duel`), 6-Tier Campaign with Era + AI Profile badges, `AUTO (ERA-SYNC)` format selector, in-game updater auto-retry on transient Windows locks.
- `public/js/ui/board_ui.js` — 3D Duel HUD, `scheduleVisualBeat` sequencer, Inspector foil integration, `CHAIN: AUTO/ON/OFF`, `resolveMatchRuleset` wiring & auto-upgrade notice, Attack/Summon cinematics.
- `public/js/ui/three_arena.js` — Three.js 3D duel board, animations, Summon/Attack sequences, dynamic `setRuleset()` (hides EMZ & Pendulum tint in `MR1`/`MR2` + era rim/torch lighting).
- `public/js/vendor/yugioh_duel_fx.js` — Full-card Boss Summon cut-in (`playBossSummon`).
- `public/js/ui/card_foil.js` & `public/js/ui/card_gallery.js` — Hardware perspective-correct WebGL1 3D foil shader (`0: COMMON` .. `7: GHOST`) + Card Gallery screen.
- `public/js/ui/deck_builder.js` — Deck Studio (left-click add, right-click withdraw, `↺ RESET`, Key Card banner, Boss-weighted Skin Randomizer, click-only rarity popover).
- `public/js/ui/card_render.js` — HD card builder (`VALID_CARD_SIZES`: `"hand" | "grid" | "showcase"`), Inspector UI, `createGlitchAvatarHtml`.
- `public/js/ui/ui_kit.js`, `public/css/design_system.css`, `public/ui-kit.html`, `DESIGN.md` — **Mandatory 2-Tier Design System** (Universal 8-corner DX Bevel controls; Tier 1 Championship Metalwork for all `#modal-root` dialogs via `openGameModal` / `openConfirmModal` / `openEquipDeckModal` with `ESC`-closes-modals-only; Tier 2 Clean Vault Workspaces for data-dense screens; click-only `gameHeader` back button with `returnTo` / `backLabel`). Read `DESIGN.md` before building any new UI or modal.
- `public/js/engine/boss_profiles.js` — Boss Personalities (`Standard`, `Juggernaut`, `Sentinel`, `Virtuoso`, `Apex`), 6-Tier AI Scaling (`searchMs` 0–110ms, depth 1–4, width 2–4), Zero-Cheat Per-Duel Opponent Telemetry (`recordPublicAction`), and Era-Sync Ruleset Resolver (`AUTO / MR5 / MR2 / MR1` + Link/Pendulum Safety Auto-Upgrade Guard).
- `public/js/engine/ocg_engine.js` — OCGCore WASM bridge, `AUTO/ON/OFF` chain filtering, `aiConfigs` & `opponentMemory` (cloned safely in `forkForSearch`), `MSG_RETRY` CPU self-recovery (`_buildSafeCpuFallback`).
- `public/js/engine/ocg_ai.js`, `ai_roles.js`, `ai_search.js`, `ai_deck_plan.js`, `ai_combos.js` — CPU duel AI (`chooseOcgAiResponse`), PSCT role tagger (all 14,517 cards), 4-action lookahead, deck combo route inference.
- `updater.py` & `server.py` — Defender-safe in-memory RAM ZIP updater (`io.BytesIO` + `_safe_write_bytes` + `_safe_replace_file` retry/copy fallback) and zero persistent handle on `data/ocg_scripts.zip`.
- `Update_Cards.bat` & `tools/run_card_update.py` — Optional 1-click CLI card database updater.
- `public/js/data/presets.js` — Starter Decks, 38 Campaign Bosses across Tiers 1–6 (all tagged with `bossProfile` and `aiLevel === tier`), Duel Puzzles.
- `public/js/data/deck_import.js` — `.ydk`, `ydke://`, plain-text deck parser/exporter.
- `public/assets/avatars/` — 36 character portraits (`104/` for Duel HUD, `400/` for Campaign plaques).

## 4. Technical Gotchas (Do Not Break)
1. **WebGL1 ANGLE (Windows)**: Always keep `precision highp float;` in both Vertex and Fragment shaders in `card_foil.js`. Never share a `uniform int` between VS and FS (causes silent `linkProgram` failure on ANGLE); use `uniform float` for shared uniforms (`uPass`).
2. **3D Perspective & Foil Masks**: Keep `gl_Position.w = zPersp` (prevents affine diagonal texture warping), derive grid frequencies from `uCardPx` (prevents Nyquist moiré in small Inspector canvases), and keep separate Pendulum (`uIsPendulum`) and 45°-chamfered Link (`uIsLink`) artwork masks.
3. **Design System Compliance (`DESIGN.md`)**: Zero native `<select>` elements; NEVER write raw `<div class="game-modal">` HTML outside `public/js/ui/ui_kit.js` (always use `openGameModal` / `openConfirmModal` / `openEquipDeckModal`); only pass `"hand" | "grid" | "showcase"` to `createHdCard(..., { size })`; bind `ESC` only to close open modals (never to leave screens).
4. **Custom Glitch Boss Script Loading**: `prepareDuelBundle()` in `main.js` must inspect `cpuOpponent.mainIds`/`fusionIds` (when present) as well as `mainNames`/`fusionNames`.
5. **Era-Sync & Link/Pendulum Safety**: Never force `MR1`/`MR2` when either deck contains Link or Pendulum cards (`cpu_t3_crowler`, `cpu_t4_aster`, `cpu_t5_kite`, `cpu_t5_revolver`, `cpu_yuya_pendulum`, `cpu_playmaker_link`, etc.); `resolveMatchRuleset()` auto-upgrades those duels to `MR5`.

## 5. Verification Commands
Run from the repository root directory:
```powershell
python -m py_compile desktop_app.py server.py updater.py tools/run_card_update.py tools/test_updater_winlock.py
python tools/test_updater_winlock.py
node --check public/js/main.js
node tools/test_design_system.mjs
node tools/test_tournament_bo3_side.mjs
node tools/test_boss_profiles.mjs
node tools/test_ruleset_eras.mjs
node tools/test_ai_iq.mjs
node tools/test_ai_routes.mjs
node tools/test_ai_tactics.mjs
node tools/test_atem_tag.mjs
node tools/test_bosses.mjs
node tools/test_engine.mjs
```
