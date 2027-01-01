# Handoff cho Codex — Phase Bar (`.phase-orb-cluster`) & Thông báo Phase không khung

## 1. 2 asset mới cần chép vào `public/assets/duel/` (0 credits)
- `docs/final/phase-bar-flow/review/phase-bar-plate.png` (`3628×533` RGBA, tỉ lệ `6.81:1`, `inner_min_alpha=255`, `pink_strict=0`, `pink_loose=0`) — dùng cho **`#phase-turn` (`TURN 02`)** và **`.phase-track` (`D S M1 B M2 E`)**
- `docs/final/phase-bar-flow/review/phase-display-frame.png` (`3690×836` RGBA, tỉ lệ `4.41:1`, `inner_min_alpha=255`, `pink_strict=0`, `pink_loose=0`) — dùng cho **`#phase-orb` (`PHASE MAIN 1`)**

## 2. Asset tái sử dụng sẵn có
- `#btn-next-phase` (`BATTLE PHASE` / `MAIN 1` / `MAIN PHASE 2`) & `#btn-extra-summon`: `public/assets/options/btn-gold.png` (3-slice `0 150 fill / 0 18px stretch`)
- `#btn-end-turn` (`END TURN`): `public/assets/options/btn-dark.png` (3-slice `0 140 fill / 0 18px stretch`)

## 3. Thông số CSS tham chiếu (`docs/final/phase-bar-flow/review/mockup-phase-bar.html`)
- `.phase-orb-cluster`: giữ nguyên vị trí neo bên phải hiện tại (không đổi tọa độ board/HUD khác!), `gap: 6px;`.
- `.phase-turn` (`height: 30px`) và `.phase-track` (`height: 30px; padding: 0 7px`): `background: url("/assets/duel/phase-bar-plate.png") center / 100% 100% no-repeat;`.
- `.phase-track .current`: nền vàng cổ `linear-gradient(180deg, #ffeaad, #d7a648)`, chữ `#241404`, ánh vàng nhẹ `box-shadow: 0 0 8px rgba(245, 196, 81, 0.55);`.
- `#phase-orb` (`height: 48px`): `background: url("/assets/duel/phase-display-frame.png") center / 100% 100% no-repeat;` (chữ `PHASE` vàng đồng `#d7ad68`, `MAIN 1` kem `#fff0d3`).
- Ở `<=1200px` / `<=760px`: giữ scale/height gọn (`pb-turn/pb-track: 27px`, `pb-display: 42px`, `pb-btn: 34px`), giữ nguyên `data-step` và màu cảnh báo khi `.is-cpu` / `.phase-battle`.
- **Thông báo chuyển Phase (`MAIN PHASE 1`, `BATTLE PHASE`, v.v.):** **KHÔNG dùng khung PNG** — giữ thuần chữ vàng cổ phát sáng trên dải tối mờ ngang mỏng + 2 đường sáng vàng mảnh trên/dưới bằng CSS (xem `.phase-splash` trong `mockup-phase-bar.html`).

## 4. Ràng buộc an toàn
- **Giữ nguyên 100% logic** nút chuyển Phase, khóa lượt 1 (`BATTLE LOCKED (T1)`), `EXTRA SUMMON`, `END TURN`, CPU/Battle tint, Board 3D, Hand Card, LP/HUD/Inspector/Duel Log và `data/player_profile.json`.
- **KHÔNG** sửa `Battle Position` (`renderOcgPositionPrompt`).

## 5. Preview tham chiếu
- `docs/final/phase-bar-flow/review/preview-phase-bar-1600x940.jpg`
- `docs/final/phase-bar-flow/review/preview-phase-bar-1120x720.jpg`
- `docs/final/phase-bar-flow/review/qa-phase-bar.png`
- `docs/final/phase-bar-flow/review/index.html`
