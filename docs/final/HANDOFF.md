# Bàn giao · tiếp tục trên máy khác

## Mở gói · chờ duyệt trước commit

- Đã gắn unseal-chamber.jpg (1920×1080) và bỏ CTA cùng hai vòng xoay. Gói rộng 39cqh, phát sáng khi hover, bấm mở chuyển trắng sang lưới bài trong cùng phòng. Mũi tên hai bên thay thanh phân trang. Đã cập nhật giao diện trong public/assets/shop vào openPackCeremony và styles.css. CSS dùng chung stage 16:9 cho cảnh và lửa. Gốc khói hai đuốc lệch 1,25% chiều rộng ảnh về phía tâm để bám lõi sáng.
- Chrome headless với profile giả, ảnh [1600×940](previews/unseal-1600x940.jpg), [1120×720](previews/unseal-1120x720.jpg), [hover](previews/unseal-hover-1600.jpg), [burst](previews/unseal-energy.jpg), [reveal](previews/reveal-1120x720.jpg). Khớp tọa độ bốn ngọn lửa, tâm và bán kính vòng bệ ở cả hai cỡ. Đạt 6 lượt mở thường, skip, reduced motion, lật riêng, REVEAL ALL, phân trang và FINISH. Đã đo tín hiệu packRip và packRare trên Web Audio. Nhịp requestAnimationFrame khoảng 100 Hz trong mẫu 2,5 giây mỗi cỡ, chưa đo WebView2.
- node --check public/js/ui/pack_shop.js, node tools/test_design_system.mjs và git diff --check đạt. Chưa stage hoặc commit. Giữ nguyên hồ sơ và ba tệp data tự đồng bộ.

## Card Shop 25ab · chờ duyệt trước commit

Đã tích hợp 5 PNG sRGB RGBA trong public/assets/shop (1,06 MB), thay phần hiển thị trong public/js/ui/pack_shop.js và public/css/styles.css. Giữ logic mua và mở gói. Chưa stage hay commit.

- AST/SOD [1600×940](previews/shop-ast_sod-1600x940.jpg) · [1120×720](previews/shop-ast_sod-1120x720.jpg). TLM/CRV [1600×940](previews/shop-tlm_crv-1600x940.jpg) · [1120×720](previews/shop-tlm_crv-1120x720.jpg).
- Chrome headless với hồ sơ giả. Đã thử 20 gói, lọc, kéo, zoom, thiếu DP, OPEN 1/10, mở từng lá, REVEAL ALL, đổi trang và FINISH. Không lỗi console. Đạt node --check pack_shop.js, test_design_system.mjs và git diff --check. Chưa thử WebView2.
- Chờ người dùng duyệt. styles.css có thay đổi Gallery từ trước. Không stage data tự đồng bộ hoặc chạm hồ sơ thật.

## Card Gallery · 31/12/2026

Bốn asset đã duyệt trong gallery-flow/review được chép nguyên bản vào public/assets/gallery. Đã tích hợp trong public/css/card_gallery.css và public/js/ui/card_gallery.js. Chờ duyệt WebView2, chưa commit Gallery. Không stage data tự đồng bộ hoặc đụng hồ sơ người chơi.

- [Danh sách 1600](previews/gallery-list-1600.jpg) · [1120](previews/gallery-list-1120.jpg) · [1308](previews/gallery-list-1308.jpg) · [1920](previews/gallery-list-1920.jpg). 28 lá/trang trên lưới 10×3. [Phân trang trong hai ô cuối](previews/gallery-page2-1920.jpg). Tăng khoảng đệm thanh lọc, dùng lại khung Flow và 5 PNG trong public/assets/shared/controls. Màn foil bỏ CLOSE, cuộn để đổi lá, cuộn INFO riêng, bấm GALLERY để trở về.
- [Foil 1600](previews/gallery-foil-1600.jpg) · [1120](previews/gallery-foil-1120.jpg). INFO mở mặc định. 9-slice 135 px → 54 px hai trục, thử 340×760 với văn bản dài. Đã bỏ tên và chú thích phía trên lá, làm mềm bóng trong card_foil.js và ẩn góc quạt ở khay danh sách. Nút SKIN ON/OFF thay cho hai nút riêng, đã thử bật, đổi foil, chuyển lá và tắt bằng hồ sơ giả.
- Chrome headless, profile giả, xếp ảnh cache trước để chụp. Đã thử lọc, phân trang, đổi lá, foil, đèn, INFO, lưu/reset skin giả, trở về. Đạt node --check, test_design_system, test_grid_paging, test_deck_codes, git diff --check. Chưa thử WebView2 hoặc đo hiệu năng.

## Campaign a274 · 31/12/2026

Đã triển khai trên final-overhaul, chờ duyệt WebView2. Phần Options, Header, Auto Arena, Button và Modal Tier 1 đã duyệt nằm ở commit be9844a.

- Campaign dùng nền citadel, vòng vàng, khung đồng bốn góc, lưới 4 × 2 và nút đấu của Arena. Đổi BO1/BO3 giữ focus. Tên deck Glitch dài có tooltip và luôn hiện số lá.
- Chrome headless với hồ sơ giả, API lưu giả và ảnh cache nội bộ. [1120×720](previews/campaign-1120.jpg) · [1308×736](previews/campaign-1308.jpg) · [1600×940](previews/campaign-1600.jpg) · [1920×1080](previews/campaign-1920.jpg) · [Glitch](previews/campaign-glitch.jpg).
- Đạt kiểm tra chọn boss, khóa tier, phân trang, BO1/BO3, Glitch, ESC, quay lại, tên deck 40 ký tự, cú pháp main.js, design_system, boss_profiles, ruleset_eras (96/96), arena_boss_match. Chưa đo hiệu năng hoặc thử trận trực tiếp qua WebView2.
- Tiếp theo mở Campaign bằng F5 để duyệt. Không stage ba tệp tự đồng bộ trong data và không chạm hồ sơ người chơi.

## Các màn đã duyệt · be9844a

- **Header đền Ai Cập toàn cục** (`public/assets/shared/header/`: `lintel.png`, `cap-left.png`, `cap-right.png`) trên toàn bộ 7 màn + `UI Kit`.
- **Options (`9f39`)**: 14 PNG minh họa (`public/assets/options/`), bỏ khung viền ngoài `.settings-card` — [1600×940](previews/options-1600.jpg) · [1308×736](previews/options-1308.jpg) · [1120×720](previews/options-1120.jpg) · [1920×1080](previews/options-1920.jpg).
- **Auto Arena (`6d26`)**: 2 PNG mới (`public/assets/arena/hooded-duelist.png`, `start-duel.png`), bỏ viền xanh & khung sau toggle `Bo1/Bo3`, giữ nguyên `START DUEL` (`start-duel.png`) và `CHANGE DECK` (`min-height: 44px`, `background` trực tiếp không khe nối) — [1600×940](previews/arena-1600.jpg) · [1308×736](previews/arena-1308.jpg) · [1120×720](previews/arena-1120.jpg) · [1920×1080](previews/arena-1920.jpg).
- **Button toàn game**: đồng bộ toàn bộ `.blade-btn` / `button.gtab` sang `btn-dark.png` & `btn-gold.png` trong `styles.css` (giữ `.blade-danger` đỏ).
- **Modal Tier 1 toàn cục (`public/assets/shared/modal/`)**: 3 PNG từ Google Flow (`Nano Banana 3`, `2K`, `0 credits`): `frame.png` (`1400×866`), `frame-4x3.png` (`1320×973`), `ribbon.png` (`1200×179`). Đã đổi tag `arena_report.js` thành `DECK ANALYSIS`, chữ nâu `#201003`, `ribbon` dùng `background: center / 100% 100%` (0 khe 1px), `h3` đặt giữa dải chữ tượng hình trên (`top: 14.4%`), `CLOSE` đặt giữa dải dưới (`bottom: 15.2%`), bỏ đường diamond ngang, `aspect-ratio: 1400/866`, font đọc `Segoe UI` 14px `tabular-nums`, tắt `border-image-source` trên nút footer — [modal-egyptian.jpg](previews/modal-egyptian.jpg).

## Thiết lập máy Windows

- Dùng Git for Windows, Python 3.12 x64 và WebView2. Đăng nhập GitHub có quyền repo. Kiểm tra git status -sb và git branch --show-current. Dùng nhánh final-overhaul.
- Kiểm tra data/all_cards.json, data/ocg_cards_full.json và data/ocg_scripts.zip. Ba tệp này ngoài Git. Nếu thiếu, chép riêng tệp thiếu từ gói DX-Dev-Data hoặc thư mục data của [Release Windows](https://github.com/Leohuynh9625/yugioh-wct2006-dx/releases/tag/v1.1.0-dx). Muốn có ảnh thẻ offline, chép cache của Release. Không chép public hay ghi đè save.
- Tại thư mục gốc chạy các lệnh PowerShell dưới đây. Lần sau chỉ cần lệnh cuối.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe desktop_app.py
```

Đọc AGENTS.md và DESIGN.md. Xem [đối chiếu](SCREEN_SPECIFICATIONS.md) và [QA](QA_CHECKLIST.md) theo màn. Không stage dữ liệu tự cập nhật hoặc save. Cuối phiên cập nhật [tiến độ](PROGRESS.md) và HANDOFF.md.
