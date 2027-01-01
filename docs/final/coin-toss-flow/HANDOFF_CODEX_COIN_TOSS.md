# Handoff cho Codex — Tích hợp Millennium Coin Toss (`match-pre-stage`)

## 3 asset mới cần chép vào `public/assets/tournament/`
- `docs/final/coin-toss-flow/review/coin-toss-panel.png` (`1752×1406` RGBA, `inner_min_alpha=255`, `pink_strict=0`, `pink_loose=0`)
- `docs/final/coin-toss-flow/review/coin-call-card.png` (`1364×1365` RGBA, `inner_min_alpha=255`, `pink_strict=0`, `pink_loose=0`)
- `docs/final/coin-toss-flow/review/coin-toss-crest.png` (`2410×631` RGBA, `pink_strict=0`, `pink_loose=0`, men xanh lapis nguyên vẹn)

## Asset tái sử dụng sẵn có
- Nền: `public/assets/temple/portal.jpg` (phủ scrim tối ấm theo `mockup-coin-toss.html`)
- Hai mặt xu: `public/assets/coin_heads.png`, `public/assets/coin_tails.png`
- Nút chọn lượt: `public/assets/options/btn-gold.png` (`GO FIRST`), `public/assets/options/btn-dark.png` (`GO SECOND`)

## Thông số CSS & bố cục tham chiếu (`mockup-coin-toss.html`)
- Khung chính `.match-pre-card`: `width: min(88vw, 700px); aspect-ratio: 1752 / 1406; background: url("/assets/tournament/coin-toss-panel.png") center / 100% 100% no-repeat; padding: 9% 9.5% 8%; margin-top: clamp(54px, 8.5vh, 88px);` (ở `<=1200px` / `<=760px`: `min(86vw, 592px)`).
- Huy hiệu mắt Horus có cánh `.coin-crest`: `position: absolute; left: 50%; top: -19.5%; transform: translateX(-50%); width: 56%; pointer-events: none; z-index: 4;` (nằm **phía trên** `.match-pre-tag`, không che chữ tag).
- Tag ngữ cảnh `.match-pre-tag`: `top: 2.8%;` (nằm trên gờ đồng đỉnh khung, luôn đọc rõ).
- Tiêu đề `.match-pre-title`: `white-space: nowrap; flex: none; font-size: clamp(22px, 3.1vh, 30px);` kèm đường kẻ & kim cương vàng ở giữa.
- Hai thẻ gọi xu `.coin-call-card`: `aspect-ratio: 1 / 1; max-width: 244px; background: url("/assets/tournament/coin-call-card.png") center / 100% 100% no-repeat;`, ảnh xu `width: 62%` (hover/focus chỉ tăng sáng viền nhẹ, giữ `prefers-reduced-motion`).
- **Giữ nguyên 100% logic:** `runCoinTossAndTurnChoiceOverlay()` trong `public/js/ui/match_overlays.js`, hiệu ứng tung xu 3D `.coin3d`, `chooserSide` (Game 2/3), `isSpectate`, và không đụng `data/player_profile.json`.

## Preview tham chiếu
- `docs/final/coin-toss-flow/review/preview-coin-call-1600x940.jpg`
- `docs/final/coin-toss-flow/review/preview-coin-call-1120x720.jpg`
- `docs/final/coin-toss-flow/review/preview-coin-choose-1600x940.jpg`
- `docs/final/coin-toss-flow/review/preview-coin-choose-1120x720.jpg`
- `docs/final/coin-toss-flow/review/qa-coin-toss.png`
- `docs/final/coin-toss-flow/review/index.html`
