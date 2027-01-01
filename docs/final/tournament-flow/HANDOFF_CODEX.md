# Handoff cho Codex — Tích hợp Sảnh đăng ký Knockout Cup

## Quyết định đã duyệt
- **Nền sảnh:** tái sử dụng `public/assets/temple/rotunda.jpg` (`2688×1512` RGB) + scrim tối ấm để ánh sáng giếng trời rọi qua khe giữa hai bảng và làm dịu ánh xanh dưới sàn.
- **Khung bảng (dùng chung 2 cột):** copy `docs/final/tournament-flow/review/tournament-slab.png` (`1464×1464` RGBA, `inner_min_alpha=255`, `holes=0`, `pink_strict=0`, `pink_loose=0`) vào `public/assets/tournament/` (hoặc đường dẫn asset Tournament theo convention dự án).
- **Không dùng:** `tournament-hall.jpg` chỉ giữ trong `docs/final/tournament-flow/review/` làm bản dự phòng, không copy vào `public/`.
- **Tái sử dụng sẵn có:** `gameHeader(...)` (`public/assets/shared/header/`), `public/assets/options/btn-gold.png`, `public/assets/options/btn-dark.png`, `public/assets/tournament_crest.png`.
- **Tham chiếu trực quan đã duyệt:**
  - `docs/final/tournament-flow/review/preview-lobby-1600x940.jpg`
  - `docs/final/tournament-flow/review/preview-lobby-1120x720.jpg`
  - `docs/final/tournament-flow/review/qa-state-long-1120-rotunda.jpg`
  - `docs/final/tournament-flow/review/qa-state-invalid-1120-rotunda.jpg`
  - `docs/final/tournament-flow/review/mockup-lobby.html`

## Thông số kỹ thuật tích hợp (chỉ màn sảnh trong `renderLobby()` / `.tourney-lobby-*`)
1. **9-slice cho `.tourney-lobby-info` và `.tourney-lobby-deck`:**
   ```css
   --slice-w: clamp(52px, 5.2vw, 78px); /* 54px ở <= 1200px / <= 760px */
   border-style: solid;
   border-color: transparent;
   border-width: var(--slice-w);
   border-image-source: url("/assets/tournament/tournament-slab.png");
   border-image-slice: 275 fill;
   border-image-width: var(--slice-w);
   border-image-repeat: stretch;
   background: transparent;
   filter: drop-shadow(0 18px 36px rgba(0, 0, 0, 0.72));
   ```
   Dùng lớp `.slab-inner` (margin âm `calc(-1 * var(--slice-w) + ...)`) như trong `mockup-lobby.html` để nội dung không bị `border-width` bóp hẹp.
2. **Scrim nền `rotunda.jpg` (chỉ áp cho trạng thái sảnh, không làm đổi màu bracket nếu chưa duyệt):**
   ```css
   background:
     radial-gradient(ellipse 30% 62% at 50% 42%, rgba(255, 206, 118, 0.14), transparent 72%),
     linear-gradient(180deg, rgba(12, 9, 7, 0.50) 0%, rgba(12, 9, 7, 0.30) 44%, rgba(8, 6, 5, 0.66) 100%),
     radial-gradient(ellipse 88% 82% at 50% 46%, transparent 45%, rgba(6, 4, 3, 0.62) 100%),
     url("/assets/temple/rotunda.jpg") center 48% / cover no-repeat;
   ```
   Lưu ý: giữ nguyên bố cục 2 cột `minmax(0, 1.26fr) minmax(330px, 1fr)`, `gap: 3vw`, `max-width: 1190px` ở cả `1600×940` và `1120×720` (chỉ rớt 1 cột dưới `820px`).
3. **Chống giật nút & tràn lá bài (bắt buộc):**
   - `.tourney-deck-stage`: `flex: 1 1 0; min-height: 0; overflow: hidden;` và lá bài giữ `aspect-ratio: 813 / 1185; height: 100%; width: auto; max-height: 318px;` (244px ở màn thấp `<= 760px`), **không thêm khung ngoài lá bài**.
   - **Quan trọng (`DESIGN.md`):** giữ `createHdCard(aceCard, { size: "showcase", tilt: true })` (chỉ dùng `"hand" | "grid" | "showcase"`).
   - Tên deck: `display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;` kèm chiều cao cố định 2 dòng.
   - Ô trạng thái/cảnh báo `.tdb-side-tip`: đặt chiều cao cố định (`height: clamp(32px, 4.2vh, 38px)`) để nút không dịch chuyển (`0.000 px` khi đổi deck thường / tên dài / deck lỗi).
4. **Hàng thưởng & chữ:**
   - Số thưởng vô địch `6,000 DP` là cỡ số lớn nhất màn hình (`clamp(30px, 3.2vw, 46px)`), `font-variant-numeric: tabular-nums`.
   - Bảng `R32 / R16 / QF / SF / FINAL` dùng CSS Grid 5 cột đều (`150`, `500`, `1,200`, `2,500`, `3,500`), caption `PAYOUT IF ELIMINATED (DP)`.
   - Giữ hệ màu vàng/đồng Ai Cập (`#ffe6a8`, `#d7ad68`, `#f5c451`, `#ede1ca`, `#c8b48e`, lỗi `#ffaba0`).
5. **Không chạm:**
   - Logic bracket 2 nhánh, BO3, tung xu, Side Deck, `renderBracket()`, `createSeededTournament32()`, `advanceTournamentRound()`.
   - `data/player_profile.json`.
   - Không thêm `<select>` hay raw `.game-modal`.

## Kiểm tra sau khi Codex tích hợp
```powershell
node --check public/js/ui/tournament_ui.js
node tools/test_design_system.mjs
node tools/test_tournament_bo3_side.mjs
```
Kiểm tra trực quan game ở `1600×940` và `1120×720` với deck thường, deck tên dài và deck lỗi (< 40 lá Main). Sau khi xong sảnh mới chuyển sang nhánh đấu `abee` và Finals `1a6b`.
