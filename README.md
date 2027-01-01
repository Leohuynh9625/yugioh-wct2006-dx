# Ultimate Masters Fanmade

> This is the legacy client branch. For v1.0.3, use the [source package](https://github.com/Leohuynh9625/Ultimate-Master-Final/releases/download/v1.0.3/Ultimate-Master-Final-v1.0.3-source.zip) or browse [final-overhaul](https://github.com/Leohuynh9625/yugioh-wct2006-dx/tree/final-overhaul).

A free, non-commercial, offline Windows desktop fan game inspired by **Yu-Gi-Oh! Ultimate Masters: World Championship Tournament 2006** (GBA).

Powered by **OCGCore WASM**, a **Three.js 3D duel arena**, WebGL1 3D foil card rendering, an expanded 6-tier campaign (38 opponents), Tournament mode, Deck Studio, Pack Opening, and **Pharaoh Atem Takeover**.

> **Unofficial fan project:** *Yu-Gi-Oh!* is a trademark of Shueisha and Konami. This project is free, non-commercial, and not affiliated with, endorsed by, or sponsored by Konami or Shueisha.
> **AI disclosure:** Developed with AI coding assistance (**OpenAI Codex** and **Google Antigravity**), and includes **AI-generated artwork and music**.

![Intro Screen](docs/dx-preview/dx_intro.jpg)

---

## Download & Play (Windows — Full Offline v1.0.3)

No separate Python or Node.js installation required.

1. Open [**Windows release v1.0.3**](https://github.com/Leohuynh9625/Ultimate-Master-Final/releases/tag/v1.0.3) and download the Windows ZIP linked at the top of the page. Use its matching SHA-256 file to verify the download. The full offline build includes 9,945 cached card images.
2. **Extract the entire `.zip` archive** into a new folder (do not run from inside the `.zip` viewer).
3. Double-click **`Ultimate Masters Fanmade.exe`** to launch.

> **System requirements:** Windows 10 or Windows 11 with Microsoft Edge WebView2 Runtime.
> **Windows SmartScreen note:** Because this indie fan build is not digitally code-signed, Windows Defender SmartScreen may display *"Windows protected your PC"* on first launch. Check the archive against the published SHA-256 checksum before opening it.

---

## What's New in v1.0.3

- Updated **Campaign**, **Tournament**, **Side Deck**, and **Coin Toss** screens
- Smoother **Pharaoh Atem Takeover** sequence and revised duel effects
- Faster deck selection and a **TCG / OCG / OFF** banlist switch in **Deck Studio**
- Fullscreen startup, an Exit confirmation dialog, and optional card zone frames
- **9,945 cached card images** bundled for offline play

## Key Features

- **3D Duel Arena & VFX:** Three.js 3D board motion, card transfers (Hand / Deck / GY / Banished), 7 Special Summon gates, 3D Chain Link stage, combat impact feedback, and optional Auto Arena camera.
- **Offline OCGCore Rules Engine:** A database of 14,500+ cards and Lua scripts supporting Master Rules (`AUTO` Era-Sync, `MR1`, `MR2`, `MR5`).
- **6-Tier Campaign & AI:** 38 campaign opponents across 6 tiers with distinct boss profiles, archetype-aware AI, custom Glitch Boss deck import, and **Tournament** mode.
- **Card Gallery & 3D Foil Shaders:** Hardware perspective-correct WebGL1 foil rendering (8 rarities from Common to Ghost) with tilt-responsive studio, lunar, and prism lighting.
- **Booster Pack Shop & Deck Studio:** Animated booster pack opening (50 pulls across 5 pages), custom deck building, and `.ydk` / `ydke://` deck import & export.
- **Audio:** 19 music tracks covering menus, duels, and special events (AI-generated music).

| 3D Duel HUD | Card Gallery 3D Foil |
| :---: | :---: |
| ![Duel HUD](docs/dx-preview/dx_hud.png) | ![Card Gallery](docs/dx-preview/dx_gallery.png) |

| Booster Pack Opening | Combat & Impact VFX |
| :---: | :---: |
| ![Booster Pack](docs/dx-preview/dx_pack.png) | ![Combat Feedback](docs/dx-preview/dx_combat_moves.png) |

---

## Save Data & Updating

Your progress (DP, unlocked cards, custom decks, settings) is automatically saved to:

```text
data/player_profile.json
```

When updating to a newer release, close the game, back up `data/player_profile.json` from your previous folder, and copy it into the new release's `data/` folder before launching.

## Importing Decks

Copy any **YDKE** code (`ydke://...`) from YGOPRODeck (or prepare a `.ydk` file), open **Deck Studio → Import**, paste/select the deck, and save it with a name.

---

## Building from source on Windows

[Download the v1.0.3 source ZIP](https://github.com/Leohuynh9625/Ultimate-Master-Final/releases/download/v1.0.3/Ultimate-Master-Final-v1.0.3-source.zip) · [SHA-256](https://github.com/Leohuynh9625/Ultimate-Master-Final/releases/download/v1.0.3/Ultimate-Master-Final-v1.0.3-source.zip.sha256) · [Development branch](https://github.com/Leohuynh9625/yugioh-wct2006-dx/tree/final-overhaul)

Start with `BUILD.md` in the source ZIP. It contains the Windows client code, release data including 13,902 Lua scripts, and the recursive engine sources. Copy `public/assets` and `cache` from the Windows package as described in the guide. Use a fresh directory to keep your player profile separate.

## Feedback & Bug Reports

Found a bug, card interaction issue, or have suggestions for AI difficulty, duel pacing, or UI?
Please open an issue on [**GitHub Issues**](https://github.com/Leohuynh9625/Ultimate-Master-Final/issues) — honest feedback from playtesters is very welcome!

---

## Credits & Third-Party Notices

This project gratefully uses open-source resources and community card data:

- **Project Ignis** *(duel rules scripts, card databases, and banlists)*:
  - [`ProjectIgnis/CardScripts`](https://github.com/ProjectIgnis/CardScripts) — **GNU AGPL-3.0**
  - [`ProjectIgnis/BabelCDB`](https://github.com/ProjectIgnis/BabelCDB)
  - [`ProjectIgnis/LFLists`](https://github.com/ProjectIgnis/LFLists)
- **OCGCore** via [ocgcore-wasm 0.1.7](https://github.com/n1xx1/ocgcore-wasm), built from [EDOPro core](https://github.com/edo9300/ygopro-core).
- **YGOPRODeck** — Card data & artwork metadata: [https://ygoprodeck.com/](https://ygoprodeck.com/)
- **AI Transparency:** Built with coding assistance from OpenAI Codex and Google Antigravity; contains AI-generated artwork and music.

See [`CREDITS_AND_NOTICES.md`](CREDITS_AND_NOTICES.md) for full attribution details.

---

## License & Source Code

[`LICENSE`](LICENSE) contains the GNU Affero General Public License v3.0 for Project Ignis CardScripts and the EDOPro engine. See the [third-party notices](CREDITS_AND_NOTICES.md) for component-specific terms. This notice grants no rights to third-party artwork, music or trademarks.

- **Development branch:** https://github.com/Leohuynh9625/yugioh-wct2006-dx/tree/final-overhaul
- **Windows offline build (`v1.0.3`):** https://github.com/Leohuynh9625/Ultimate-Master-Final/releases/tag/v1.0.3
