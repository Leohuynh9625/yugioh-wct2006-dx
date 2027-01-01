# Handoff cho Codex — Final Overhaul Campaign / Duelist Select

## 1. 5 asset mới cần chép vào `public/assets/campaign/` (0 credits)
- `docs/final/campaign-flow/review/campaign-hall.jpg` (`2720×1530` RGB — sân đền Ai Cập hoàng hôn nhìn ra kim tự tháp Giza, không neon xanh, không watermark)
- `docs/final/campaign-flow/review/campaign-pedestal.png` (`1912×1248` RGBA, tỉ lệ `1.532:1`, `inner_min_alpha=255`, `pink_strict=0`, `pink_loose=0` — bệ đá than có hai trụ đồng chạm khắc hai bên)
- `docs/final/campaign-flow/review/campaign-card-frame.png` (`1349×1868` RGBA, tỉ lệ `0.722`, `footer_min_alpha=255`, `pink_strict=0`, `pink_loose=0` — khung thẻ đối thủ 4 góc tam giác cánh sen, ô chân dung trên đục rỗng + dải tên đá than viền trụ đồng dưới)
- `docs/final/campaign-flow/review/campaign-tier-tab.png` (`2019×682` RGBA, tỉ lệ `2.96:1`, `pink_strict=0`, `pink_loose=0` — tab Tier hình bình hành đá bazan tối, viền đồng vát góc + hoa văn chữ tượng hình hai cạnh bên)
- `docs/final/campaign-flow/review/campaign-tier-tab-active.png` (`2019×682` RGBA, **`alpha_diff=0px`**, `pink_strict=0`, `pink_loose=0` — bản vàng mật ong khóa pixel theo bản thường cho tab Tier đang chọn)

*(**KHÔNG chép** `campaign-rune-circle.png` vào `public/` — người dùng đã chốt **GIỮ NGUYÊN `public/assets/campaign_magic_circle.png` hiện tại**!)*

## 2. Asset tái sử dụng sẵn có
- Header đền: `gameHeader()` (`public/assets/shared/header/`)
- Nút CTA `MATCH BO3 • +480 DP` / `DUEL`: `public/assets/options/btn-gold.png` (3-slice `0 150 fill / 0 20px stretch`)
- Pager `◀ 1 / 2 ▶`: `public/assets/shared/controls/btn-square.png` + `arrow-prev.png` / `arrow-next.png`
- Ảnh đấu thủ thật: giữ nguyên nguồn hiện tại trong `renderCampaign()` (`public/assets/avatars/104/`, `400/`, `standee/` và `cache/crop/`).

## 3. Thông số CSS tham chiếu (`docs/final/campaign-flow/review/mockup-campaign.html`)
- **Nền `.campaign-screen`:** `url("/assets/campaign/campaign-hall.jpg") center 46% / cover no-repeat` kèm scrim tối ấm nhẹ (`linear-gradient(180deg, rgba(14,10,7,0.36) 0%, rgba(16,11,7,0.16) 44%, rgba(8,6,4,0.62) 100%)`).
- **Tab Tier (`TIER I`..`TIER VI` — dùng `campaign-tier-tab.png` / `campaign-tier-tab-active.png`, bỏ `clip-path`):**
  - Container `.tier-strip`: `display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 0; padding: 0 8px;` (compact `<=1200px`/`<=760px`: `padding: 0 6px;`).
  - Tab `.tier-tab`: `position: relative; width: calc(100% + 14px); margin-left: -7px; height: clamp(50px, 6.6vh, 62px); padding: 6px 22px 5px; background: url("/assets/campaign/campaign-tier-tab.png") center / 100% 100% no-repeat; border: none; filter: drop-shadow(0 4px 8px rgba(0, 0, 0, 0.72)); z-index: 1;` (compact: `width: calc(100% + 10px); margin-left: -5px; height: 49px; padding: 4px 16px 4px;`).
  - Lưu ý: dùng `px` cho padding ngang thay vì `%` để tránh lỗi flex/grid tính phình chiều rộng và ép mất chữ giữa (`NOVICE`, `CHALLENGER`...).
  - Tab đang chọn `.tier-tab.active`: `background-image: url("/assets/campaign/campaign-tier-tab-active.png"); z-index: 3; filter: drop-shadow(0 0 12px rgba(245, 196, 81, 0.52)) drop-shadow(0 4px 10px rgba(0, 0, 0, 0.76));`, chữ tối `#241404` kèm `text-shadow: 0 1px 0 rgba(255, 240, 195, 0.42)`. Giữ nguyên trạng thái khóa (`LOCKED`).
- **Lưới 4×2 đối thủ (dùng `campaign-card-frame.png`):**
  - Ảnh chân dung `.boss-card-art`: `left: 6.4%; width: 87.2%; top: 4.8%; height: 69.5%; overflow: hidden; z-index: 1;` (`object-fit: cover; object-position: top center;`).
  - Khung phủ `.boss-card-frame`: `position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 2;`.
  - Vùng tên `.boss-card-foot`: `left: 11%; width: 78%; top: 75.5%; height: 21.5%; z-index: 3;` (chữ tiêu đề vàng đồng + tên vàng kem, thẻ đang chọn `.active` tỏa sáng `drop-shadow(0 0 12px rgba(125,232,255,0.85))`).
- **Vòng cổ ngữ phải:** **GIỮ NGUYÊN `public/assets/campaign_magic_circle.png`** (hiệu ứng, kích thước và style như hiện tại, không thay bằng `campaign-rune-circle.png`).
- **Bệ nhân vật phải:** `aspect-ratio: 1912 / 1248; background: url("/assets/campaign/campaign-pedestal.png") center / 100% 100% no-repeat; padding: 10.5% 13.5% 10%;` chứa `<title> + MR1/MR5`, tên đối thủ, toggle `SINGLE (BO1) | MATCH (BO3)` và nút vàng `MATCH BO3 • +DP`.

## 4. Ràng buộc an toàn
- **Giữ nguyên 100% logic** `renderCampaign()`, khóa/mở Tier, paging `1/2`, chuyển BO1/BO3, tính DP thưởng, Era badge, AI profile badge, Glitch Boss, `data/player_profile.json`.
- **KHÔNG** thêm `<select>` hay raw `.game-modal`.

## 5. Preview tham chiếu
- `docs/final/campaign-flow/review/preview-campaign-1600x940.jpg`
- `docs/final/campaign-flow/review/preview-campaign-1120x720.jpg`
- `docs/final/campaign-flow/review/qa-campaign-tier-tab.png`
- `docs/final/campaign-flow/review/qa-campaign-card-frame.png`
- `docs/final/campaign-flow/review/qa-campaign-assets.png`
- `docs/final/campaign-flow/review/index.html`
*(Ghi chú: 2 ô Anzu/Hiroto trong ảnh mockup dùng ảnh đại diện sẵn có `ishizu-ishtar.png` / `joey-wheeler.png` chỉ để minh họa bố cục; khi tích hợp game giữ nguyên dữ liệu thật từ `presets.js`.)*
