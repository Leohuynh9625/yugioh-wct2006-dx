# Handoff cho Codex — Tích hợp Màn Side Deck BO3 (`.siding-*`)

## Tóm tắt
**Không cần tạo asset mới bằng Google Flow (0 credits, 0 file mới cần sinh).** Toàn bộ màn Side Deck tái sử dụng **100% asset đã duyệt**:

| Vai trò | Đường dẫn nguồn | Kích thước gốc | Cách dùng CSS |
| --- | --- | --- | --- |
| Nền | `public/assets/temple/passage.jpg` | RGB có sẵn | `center 46% / cover no-repeat` + scrim tối ấm |
| Thanh top | `public/assets/shared/header/lintel.png` | `1336×138` RGBA | `border-image: ... 12 0 12 0 fill / 5px 0 5px 0 repeat stretch` |
| Nút `EXIT MATCH` | `public/assets/tournament/btn-danger.png` *(từ `docs/final/tournament-bracket-flow/review/`)* | `2588×703` RGBA | **3-slice** `border-image: ... 0 260 fill / 0 22px stretch` (`0 18px` ở `<=1200px`) |
| Nút `↺ RESET` / tab không chọn | `public/assets/options/btn-dark.png` | `1140×340` RGBA | **3-slice** `border-image: ... 0 140 fill / 0 20px stretch` |
| Nút `CONFIRM` / tab đang chọn | `public/assets/options/btn-gold.png` | `1060×360` RGBA | **3-slice** `border-image: ... 0 150 fill / 0 22px stretch` |
| Khung lá Inspector | `public/assets/deck/inspector-card-frame.png` | `624×875` RGBA | `padding: 7.5% 9.2% 7.5%;`, overlay `::after` |
| Khung mô tả Inspector | `public/assets/deck/inspector-info-slab.png` | `624×854` RGBA | `background: ... center / 100% 100%`, `padding: 20px 26px 18px` (`15px 22px 14px` ở `<=1200px`), **không thêm viền quanh `.insp-desc`** |
| Khay lưới Main/Extra | `public/assets/gallery/gallery-tray.png` | `2510×1321` RGBA | `padding: clamp(20px,2.7vh,28px) clamp(18px,1.7vw,26px) clamp(22px,3vh,30px)` + `::before` che góc (`inset: 3.6% 2.1%`, giống `card_gallery.css`) |
| Khung cột phải Side Deck | `public/assets/tournament/tournament-slab.png` *(từ `docs/final/tournament-flow/review/`)* | `1464×1464` RGBA | **9-slice** `border-image-slice: 275 fill;`, `--slice-w: clamp(32px, 3.2vw, 44px)` (`30px` ở `<=1200px`) |

## Thông số bố cục chuẩn (`docs/final/side-deck-flow/review/mockup-side-deck.html`)
- **Top bar `.siding-actions`:**
  - `display: grid; grid-template-columns: auto minmax(0, 1fr) auto; height: clamp(58px, 7.6vh, 68px);` (`58px` ở `<=1200px`).
  - Thứ tự: **`EXIT MATCH`** trái → **`.siding-message` (chiều cao cố định `36px` / `34px`, đủ 2 dòng ở `1120px`, `text-wrap: balance`)** giữa → **`↺ RESET`** + **`CONFIRM & START GAME 2|3`** (`min-width: 248px` / `212px`) phải.
  - **Đã đo kiểm chứng:** độ dịch nút `EXIT MATCH` giữa trạng thái hợp lệ (bản 1) và lỗi (bản 2) = **`0.0000 px`** ở cả `1600×940` và `1120×720`.
- **3 cột `.siding-layout`:**
  - `1600×940`: `grid-template-columns: clamp(248px, 19.2vw, 300px) minmax(0, 1fr) clamp(248px, 22vw, 344px);` (lưới `repeat(8, minmax(0, 1fr))`).
  - `1120×720`: `grid-template-columns: 222px minmax(0, 1fr) 246px;` (lưới `repeat(6, minmax(0, 1fr))`).
- **Lá bài giữa:** `aspect-ratio: 813 / 1185`, giữ `createHdCard(card, { size: "grid" })` (không thêm khung riêng), cuộn trong `.siding-card-grid` (`padding: 6px 8px 14px 6px` để hàng cuối & hover outline không chạm viền đồng).
- **Cột phải Side Deck:** giữ `createDeckStripRow()` (`frame-*`, `strip-thumb`, `[EX]`, `OUT`, `×N`, `⇄`), tên dài `text-overflow: ellipsis` không đè số lượng, cuộn riêng trong `.side-list-scroll`.
- **Trạng thái màu:** tab active dùng vàng `btn-gold.png`; tab / banner Side sai số lá gắn `.is-invalid` (nền đỏ rượu + chữ `#ffaba0`); `CONFIRM` bị `disabled` mờ đi nhưng giữ nguyên kích thước & vị trí.

## Ràng buộc & Kiểm tra
- **Giữ nguyên 100% logic** `runSideDeckOverlay()` trong `public/js/ui/match_overlays.js` (hover xem Inspector, click trái chuyển 1 lá, chuột phải zoom lớn, khóa số lượng đúng đăng ký Game 1, reset, forfeit/confirm).
- **KHÔNG đụng** `data/player_profile.json`. **KHÔNG** thêm `<select>` hay raw `.game-modal`.
- Chạy kiểm tra sau khi tích hợp:
  ```powershell
  node --check public/js/ui/match_overlays.js
  node tools/test_design_system.mjs
  node tools/test_tournament_bo3_side.mjs
  ```

## Preview đã xuất (4 trạng thái × 2 độ phân giải)
- `docs/final/side-deck-flow/review/index.html`
- `docs/final/side-deck-flow/review/preview-01-valid-g2-{1600x940,1120x720}.jpg`
- `docs/final/side-deck-flow/review/preview-02-invalid-g2-{1600x940,1120x720}.jpg`
- `docs/final/side-deck-flow/review/preview-03-extra-g3-{1600x940,1120x720}.jpg`
- `docs/final/side-deck-flow/review/preview-04-no-side-{1600x940,1120x720}.jpg`
