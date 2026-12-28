# Yu-Gi-Oh! Ultimate Masters: World Championship 2006 DX

A standalone Windows desktop fan remake and expanded DX edition of **Yu-Gi-Oh! Ultimate Masters: World Championship 2006**, powered by **OCGCore WASM**, a **3D Three.js duel arena**, WebGL1 3D foil card rendering, and an expanded multi-tier campaign.

![Intro Screen](docs/dx-preview/dx_intro.jpg)

## Download & Play (Windows — Full Offline)

No Python or Node.js installation required.

1. Go to [**Releases**](https://github.com/Leohuynh9625/yugioh-wct2006-dx/releases) and download **`Ultimate_Master_Final_v1_Windows.zip`** (~1.55 GB, Full Offline with 9,200+ HD artworks and complete OCGCore database).
2. **Extract the entire `.zip` archive** to a folder on your PC (do not run the game from inside the `.zip` preview).
3. Double-click **`YuGiOh_WCT2006_DX.exe`** to play.

> **Windows SmartScreen note:** Because this is an unsigned indie fan project, Windows Defender SmartScreen may display *"Windows protected your PC"* on first launch. Click **More info → Run anyway**.  
> **Requirements:** Windows 10 or Windows 11 (Microsoft Edge WebView2 Runtime is built into Windows).

## Highlights

- **3D Duel Arena & DX Visuals**: 3D card motion, card transfers (Hand / Deck / GY / Banished), 7 Special Summon gates, 3D Chain Link stage, combat impact feedback, and optional Auto Arena cinema camera.
- **Full OCGCore Rules Engine**: Offline card database and Lua scripts supporting Master Rules (`AUTO` Era-Sync, `MR1`, `MR2`, `MR5`).
- **6-Tier Campaign & Duel AI**: 38 campaign opponents across 6 tiers with distinct boss profiles, custom Glitch Boss deck import, and archetype-aware AI strategies.
- **Card Gallery & 3D Foil Skins**: Hardware perspective-correct WebGL1 foil shaders (8 rarities from Common to Ghost) with tilt-responsive studio, lunar, and prism lighting.
- **Booster Pack Shop & Deck Studio**: Animated booster pack unsealing (50 pulls across 5 pages), custom deck building, and `.ydk` / `ydke://` deck import & export.

| 3D Duel HUD | Card Gallery 3D Foil |
| :---: | :---: |
| ![Duel HUD](docs/dx-preview/dx_hud.png) | ![Card Gallery](docs/dx-preview/dx_gallery.png) |

| Booster Pack Opening | Combat & Impact VFX |
| :---: | :---: |
| ![Booster Pack](docs/dx-preview/dx_pack.png) | ![Combat Feedback](docs/dx-preview/dx_combat_moves.png) |

## Save Data & Importing Decks

- Your save file is created automatically on first launch at `data/player_profile.json`. Back up that file anytime to preserve your DP, unlocked cards, and custom decks.
- To test a deck from **YGOPRODeck**, copy its **YDKE** code (`ydke://...`), open **Deck Studio → Import**, paste the code, and name your deck.

## Building a Release from Source (Developers)

Requires Python 3.12+ (`pip install -r requirements.txt`).

```powershell
# Build Full Offline player folder + ZIP archive
python tools/build_release.py --out "..\Ultimate Master Final v1" --zip "..\Ultimate_Master_Final_v1_Windows.zip"
```

## Feedback & Bug Reports

Found a bug, weird card interaction, or have ideas for animations, AI, or future updates?  
Open an issue on [**GitHub Issues**](https://github.com/Leohuynh9625/yugioh-wct2006-dx/issues/new/choose) — feedback is always welcome!

## Credits

Built with card data and artwork from [YGOPRODeck](https://ygoprodeck.com/) and open-source projects from **Project Ignis**:
- [ProjectIgnis/BabelCDB](https://github.com/ProjectIgnis/BabelCDB)
- [ProjectIgnis/CardScripts](https://github.com/ProjectIgnis/CardScripts)
- [ProjectIgnis/LFLists](https://github.com/ProjectIgnis/LFLists)
