# Handoff cho Codex — Tích hợp Bracket (Wing A/B), Finals Stage & Scout Pillar 4 bọ hung

## Asset cần copy vào `public/assets/tournament/`
1. **Bracket & cột:**
   - `docs/final/tournament-bracket-flow/review/bracket-match.png` (`3736×713` RGBA, `inner_min_alpha=255`, `pink=0`)
   - `docs/final/tournament-bracket-flow/review/bracket-final-frame.png` (`2288×1410` RGBA, tỉ lệ `1.623:1`, `inner_min_alpha=255`, `pink=0` — dùng chung cho **`WING FINAL`** & **`CHAMPIONSHIP`**)
   - `docs/final/tournament-bracket-flow/review/bracket-col-header.png` (`5266×344` RGBA, `inner_min_alpha=255`, `pink=0`)
2. **Scout Pillar 4 bọ hung (3-slice dọc — 0% giãn bọ hung ở mọi độ phân giải) + nền chân dung:**
   - `docs/final/tournament-bracket-flow/review/scout-pillar-top.png` (`1208×1372` RGBA, `pink=0`)
   - `docs/final/tournament-bracket-flow/review/scout-pillar-mid.png` (`1208×644` RGBA)
   - `docs/final/tournament-bracket-flow/review/scout-pillar-bot.png` (`1208×484` RGBA)
   - `docs/final/tournament-bracket-flow/review/scout-portrait-backdrop.jpg` (`1024×1024` RGB, nền đuốc ấm trong ô chân dung)
3. **Nút nguy hiểm:**
   - `docs/final/tournament-bracket-flow/review/btn-danger.png` (`2588×703` RGBA, tỉ lệ `3.68:1`, tạo trực tiếp bằng Google Flow `Nano Banana 3` `2K`, `inner_min_alpha=255`, `pink=0`)

*(Bản `scout-pillar-frame.png` gốc đầy đủ `1208×2500` và `scout-portrait-frame.png` giữ ở `review/` để dự phòng; chỉ cần copy 3 slice + backdrop ở trên vào `public/`.)*

## Asset tái sử dụng sẵn có (không cần copy lại)
- Nền chung với sảnh: `public/assets/temple/rotunda.jpg`
- Header đền: `public/assets/shared/header/` (`gameHeader`)
- Dải ruy-băng cánh vàng đỉnh bảng: `public/assets/shared/modal/ribbon.png`
- Huy hiệu giải: `public/assets/tournament_crest.png`
- Khung đá đồng (Wing Status box): `tournament-slab.png` (`9-slice: 275 fill`)
- Nút: `public/assets/options/btn-gold.png`, `public/assets/options/btn-dark.png`

## Thông số CSS tham chiếu chính xác (`mockup-bracket.html`)
- **Scout Pillar 3-slice (cột phải `clamp(246px, 20.5vw, 316px)`, `240px` ở `<=1200px`):**
  - `.pillar-top`: `aspect-ratio: 1208 / 1372; position: relative; flex: none;`
    - Header slot (`NEXT OPPONENT • ROUND OF 32`): `left: 11%; width: 78%; top: 9.8%; height: 9.7%;`
    - Portrait window (đặt `scout-portrait-backdrop.jpg` làm background, ảnh avatar/standee `object-fit: cover; object-position: top center;`): `left: 14.8%; width: 70.4%; top: 27.1%; height: 63.1%;`
    - Overlay `<img src="/assets/tournament/scout-pillar-top.png">` (`z-index: 2; pointer-events: none;`)
  - `.pillar-mid`: `flex: 1 1 0; min-height: 0; margin-top: -1px; background: url("/assets/tournament/scout-pillar-mid.png") center / 100% 100% no-repeat; padding: clamp(6px,1vh,14px) 15%;`
  - `.pillar-bot`: `aspect-ratio: 1208 / 580; min-height: 118px; margin-top: -1px; background: url("/assets/tournament/scout-pillar-bot.png") center / 100% 100% no-repeat; padding: 10% 11.5% 12%;` chứa `btn-gold.png` (`START MATCH • BO3`) + `btn-danger.png` (`ABANDON TOURNAMENT`).
- **Match box thường:** `border-image: url("/assets/tournament/bracket-match.png") 110 170 fill / 8px 14px stretch;`.
- **Khung `WING FINAL` / `CHAMPIONSHIP`:** `aspect-ratio: 2288 / 1410; background: url("/assets/tournament/bracket-final-frame.png") center / 100% 100% no-repeat;` (`width: calc(100% + 26px); margin-left: -13px;`, `14px` / `-7px` ở `<=1200px`).
  - Vùng tiêu đề (`WING FINAL` / `CHAMPIONSHIP`): `left: 10%; width: 80%; top: 7.5%; height: 24.5%;`
  - Vùng 2 hàng đấu thủ HTML: `left: 8.5%; width: 83%; top: 38.5%; height: 51%; display: flex; flex-direction: column; gap: 7%;` (hàng trên nhấn đồng vàng nhẹ, hàng dưới đá than đồng — xem `mockup-bracket.html`).
- **Column header:** `border-image: url("/assets/tournament/bracket-col-header.png") 0 380 fill / 0 24px stretch;`.
- **Wing Status box:** `tournament-slab.png` (`border-image-slice: 275 fill`).
- **Connectors:** CSS thuần `--wire-dim: #9e8254`, `--wire-live: #ffe195`.
- **Giữ nguyên 100% logic:** seeding 32 đấu thủ, 2 nhánh A/B + Finals Stage, chọn đối thủ để scout, BO3, tung xu, Side Deck, `data/player_profile.json`.

## Preview đã xuất
- `docs/final/tournament-bracket-flow/review/preview-wingA-1600x940.jpg`
- `docs/final/tournament-bracket-flow/review/preview-wingA-1120x720.jpg`
- `docs/final/tournament-bracket-flow/review/preview-finals-1600x940.jpg`
- `docs/final/tournament-bracket-flow/review/preview-finals-1120x720.jpg`
- `docs/final/tournament-bracket-flow/review/qa-btn-danger.png`
- `docs/final/tournament-bracket-flow/review/qa-bracket-final-frame.png`
- `docs/final/tournament-bracket-flow/review/qa-scout-pillar.png`
- `docs/final/tournament-bracket-flow/review/qa-bracket-assets.png`
- `docs/final/tournament-bracket-flow/review/index.html`
