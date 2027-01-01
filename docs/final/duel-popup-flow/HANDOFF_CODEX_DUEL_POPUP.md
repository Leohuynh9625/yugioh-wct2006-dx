# Handoff cho Codex — Final Overhaul Duel Popup / Decision UI (`#duel-prompt-tray`)

## 1. Audit toàn bộ 11 hàm popup trong `public/js/ui/board_ui.js`
Toàn bộ popup quyết định trong trận dùng chung **1 container nổi duy nhất `#duel-prompt-tray`** (`public/css/styles.css` dòng `3356` và `7101`), phân làm 5 nhóm:

| Nhóm | Hàm `renderOcg*` (dòng) | Thành phần dùng chung |
| --- | --- | --- |
| **A. Action Choice Bar** | `renderOcgPositionPrompt` (`4304`), `renderOcgPlacePrompt` (`4342`), `renderOcgRpsPrompt` (`4529`) | `.prompt-tray-bar` + nút/thẻ chọn nằm ngang + `icon-pos-atk.png` / `icon-pos-def.png` |
| **B. Card + Summary + Buttons** | `renderOcgChainPrompt` (`3850`), `renderOcgYesNoPrompt` (`4186`), `renderOcgOptionPrompt` (`4242`) | Attack/Source banner + `813:1185` card preview + summary/caption + `ACTIVATE`/`YES`/`PASS`/`NO`/`HIDE TRAY` |
| **C. Multi-Card Picker Strip** | `renderOcgCardListPrompt` (`3944` — Card/Tribute/Sum), `renderOcgUnselectPrompt` (`4124`), `renderOcgCounterPrompt` (`4411`), `renderOcgSortPrompt` (`4462`) | `.picker-strip` cuộn ngang, `.pick-slot`, `target-owner-pill` (`YOU`/`OPP`), `REQUIRED`, `selected` |
| **D. Declare / Announce Grid** | `renderOcgAnnouncePrompt` (`4559` — Race/Attrib/Number/Card) | Lưới chip đồng đá + `shared/controls/search-bar.png` (cho `ANNOUNCE_CARD`) |
| **E. Collapsed Restore Pill** | `.duel-prompt-tray.is-collapsed` → `#btn-tray-expand` | Nút `btn-gold.png` 3-slice gọn nổi khi người chơi bấm `HIDE TRAY` |

## 2. Asset cần chép vào `public/assets/duel/` (CHỈ 1 FILE DUY NHẤT!)
- `docs/final/duel-popup-flow/review/duel-tray-frame.png` (`1464×1464` RGBA, khóa hình học từ `tournament-slab.png`, viền đồng `alpha=255`, lòng đá `alpha=212` / `83.1%` **bán trong suốt ZERO-BLUR** — nhìn rõ bàn đấu phía sau!)

*(**KHÔNG chép** `icon-pos-atk.png` hay `icon-pos-def.png` vào `public/` — người dùng đã chốt **GIỮ NGUYÊN `Battle Position` (`renderOcgPositionPrompt`) hiện tại**, chỉ để 2 icon ở `review/` lưu tham khảo.)*

*(Tái sử dụng sẵn: `public/assets/options/btn-gold.png`, `public/assets/options/btn-dark.png`, `public/assets/tournament/btn-danger.png`, `public/assets/shared/controls/btn-square.png`, `public/assets/shared/controls/search-bar.png`, `public/assets/coin_heads.png`, `public/assets/coin_tails.png`.)*

## 3. Thông số CSS & phạm vi an toàn (`docs/final/duel-popup-flow/review/mockup-duel-popup.html`)
- **KHUNG `#duel-prompt-tray` (9-slice bán trong suốt, ZERO `backdrop-filter: blur`):**
  ```css
  border-style: solid;
  border-color: transparent;
  --slice-w: clamp(28px, 3vw, 42px);
  border-width: var(--slice-w);
  border-image-source: url("/assets/duel/duel-tray-frame.png");
  border-image-slice: 275 fill;
  border-image-width: var(--slice-w);
  border-image-repeat: stretch;
  background: transparent;
  filter: drop-shadow(0 18px 36px rgba(0, 0, 0, 0.82));
  ```
  Dùng lớp con / margin âm tương tự `.tray-inner` (hoặc đặt padding phù hợp sao cho **giữ nguyên `.is-collapsed`** `border: none; border-image: none; background: transparent; padding: 0;`).
- **Phân cấp nút 3-slice (không méo góc):**
  - Hành động chính (`ACTIVATE`, `YES • ACTIVATE`, `CONFIRM`, `#btn-tray-expand`): `btn-gold.png` (`0 150 fill`)
  - Phụ (`HIDE TRAY`, `OPTION 2..N`): `btn-dark.png` (`0 140 fill`)
  - Hủy/bỏ qua (`PASS`, `NO`, `CANCEL`): `btn-danger.png` (`0 260 fill`)
- **Battle Position (`renderOcgPositionPrompt`):** **GIỮ NGUYÊN HOÀN TOÀN** markup/layout/nút hiện tại (KHÔNG đổi sang thẻ có icon kiếm/khiên, KHÔNG dùng `icon-pos-atk.png` / `icon-pos-def.png`). Riêng khung ngoài `#duel-prompt-tray` nếu dùng selector chung thì **kiểm tra không làm lệch/vỡ nút `Battle Position`**, hoặc gắn class/scope riêng `:not(:has(#pos-choices))` để giữ `Battle Position` yên 100%!
- **Caption Chain Response:** bọc text trong `<span>` kèm `-webkit-line-clamp: 3; overflow: hidden;` (chặn tràn dòng thứ 4!).

## 4. TUYỆT ĐỐI KHÔNG CHẠM (Phạm vi an toàn)
- **Battle Position (`renderOcgPositionPrompt` / `#pos-choices`) — GIỮ NGUYÊN 100% như hiện tại (dùng `:not(:has(#pos-choices))` nếu cần để khung bán trong suốt mới không ảnh hưởng).**
- **Thông báo chuyển Phase (`MAIN PHASE 1`, `BATTLE PHASE`, `DRAW PHASE`, `STANDBY PHASE`, `MAIN PHASE 2`, `END PHASE`) — KHÔNG CẦN KHUNG (frameless):** chỉ dùng chữ vàng phát sáng nhẹ trên dải nền mờ ngang mỏng + 2 đường sáng vàng mảnh trên/dưới bằng CSS thuần (**KHÔNG** tạo/chèn PNG khung đá, mắt Horus hay viền hộp).
- Board 3D (`three_arena.js`), camera, tọa độ, zone, raycasting.
- Hand Card, kéo thả, ATK/DEF, LINK, EQ.
- HUD, LP, avatar, Phase Bar, Inspector, Duel Log.
- Animation triệu hồi/tấn công, Engine WASM, AI, logic Chain, timer khóa thao tác.
- `data/player_profile.json`, không thêm `<select>` hay raw `.game-modal`.

## 5. Kiểm tra sau tích hợp
```powershell
node --check public/js/ui/board_ui.js
node tools/test_design_system.mjs
node tools/test_engine.mjs
node tools/test_tournament_bo3_side.mjs
```
Kiểm tra trực quan trong trận đấu thực tế ở `1600×940` và `1120×720` (ưu tiên Battle Position, Chain Response có attack banner, Yes/No mô tả dài, Multi-Card Picker có `REQUIRED`, Announce Attribute, và trạng thái thu gọn `HIDE TRAY` → restore pill).

*(Ghi chú: nền bàn đấu trong các ảnh preview là bối cảnh mô phỏng bằng `public/assets/arenas/egypt/background.jpg` + `board-surface.jpg` vì repo chưa có ảnh chụp live board 3D sẵn trong `docs/final/previews/`.)*
