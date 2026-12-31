# Tiến độ

| Mốc | Trạng thái | Bằng chứng |
|---|---|---|
| Gốc | v1.1.0-dx · 1803d03 | main và tag từ xa cùng commit khi bắt đầu |
| 0 · Đối chiếu | Đã kiểm kê tĩnh | 14 ảnh WebP, 9 route, 29 tệp ảnh/vector cấp gốc và temple, 10 nhóm tài nguyên |
| 1 · Art direction | Đề xuất để thử | Bảng màu, quy tắc, danh mục 10 hạng mục, chưa duyệt hình thực tế |
| 2–4 · Hub | Có bản thử, chờ duyệt | [Trước](previews/hub-before-1308.jpg) · [Sau](previews/hub-after-1308.jpg) · [Hover](previews/hub-hover-1120.jpg) |
| 5–10 | Chưa thực hiện | Theo MASTER_PLAN.md |

Chi phí phiên chuẩn bị gồm đọc ảnh và source, tạo danh mục và tài liệu. 0 lượt tạo ảnh AI, 0 thay đổi runtime. Chưa đo hiệu năng, chưa chụp bản chạy thật. Chưa có ước tính quota đáng tin cậy.

**Mẫu ghi cuối phiên** — ngày / commit / màn và mã ảnh / thay đổi / ảnh so sánh / test đạt, lỗi và chưa chạy / số lần tạo ảnh, vòng sửa / bước tiếp theo.

## Bản thử Main Menu c909

Đã đưa 14 ảnh vào Git ở 9f72a94. Hai vòng chỉnh CSS, 3 SVG viết tay, 0 lần tạo ảnh AI. Lần hai đã sửa nhãn Equipped Deck bị che, giảm sáng nền và thêm bụi vàng. Tệp ảnh trong previews có cùng hồ sơ thử và deck mặc định.

| Cửa sổ | Trước | Sau |
|---|---|---|
| 1120×720 | [Gốc](previews/hub-before-1120.jpg) | [Thử](previews/hub-after-1120.jpg) |
| 1308×736 | [Gốc](previews/hub-before-1308.jpg) | [Thử](previews/hub-after-1308.jpg) |
| 1600×940 | [Gốc](previews/hub-before-1600.jpg) | [Thử](previews/hub-after-1600.jpg) |
| 1920×1080 | [Gốc](previews/hub-before-1920.jpg) | [Thử](previews/hub-after-1920.jpg) |

Chrome headless với hồ sơ thử, chặn font ngoài và tự cập nhật. Đã thử 7 đường đi và nút quay lại, đổi deck, ESC, fullscreen, nhấn mute, tắt hiệu ứng bụi với reduced motion. Đã kiểm tra biên bố cục với tên dài và DP lớn ở cả 4 cỡ. JS syntax và design system đều đạt. Chưa kiểm tra âm thanh thực, WebView2, Windows 125% hoặc đo hiệu năng. Chưa có duyệt mỹ thuật.

## V2 · Thành phần đồ họa riêng

[Ảnh trong game](previews/hub-v2-1308.jpg). 4 lượt tạo PNG theo c909 cho logo, nút điều hướng, khung lá bài và bảng deck. Giữ chữ động, icon, lá bài và chức năng. Đã thử lại Chrome ở 4 kích thước, 7 đường điều hướng, đổi deck, Esc, fullscreen và reduced motion. Chưa kiểm tra WebView2. Chờ phản hồi.

## V3 · HUD và deck

[Ảnh menu](previews/hub-v3-1308.jpg). Thêm 4 PNG cho Equipped Deck, Change Deck, khung ngang và nút vuông. Bỏ viền thừa, căn icon và dùng Chakra Petch Bold local. Đã xác nhận font thực tế bằng Chrome offline, thử 4 kích thước và 7 đường điều hướng. Chưa thử WebView2.

## Chuyển máy · HUD

[Menu sau khi sửa](previews/hub-v3-hud-1308.jpg). HUD dùng border-image để giữ tỉ lệ hai đầu khi chiều dài thay đổi. Đã thử lại trên Chrome và qua kiểm tra design system. Người dùng xác nhận sửa HUD đạt. Options theo 9f39 là bước đề xuất kế tiếp.

## Options · 9f39 (V2 Illustrated PNGs)

[1308×736](previews/options-1308.jpg) · [Cuộn cuối 1308×736](previews/options-1308-bottom.jpg) · [1120×720](previews/options-1120.jpg) · [1600×940](previews/options-1600.jpg) · [1920×1080](previews/options-1920.jpg). Đã tạo và tách nền trong suốt **14 PNG** trong `public/assets/options/`:
- Khung thanh & nút (9-slice `border-image` không méo góc): `row-stone.png` (`1242×214`), `row-bronze.png` (`1296×196`), `btn-dark.png` (`1140×340`), `btn-gold.png` (`1060×360`).
- 10 icon vàng nổi (`128×128` RGBA) trong `public/assets/options/icons/`: `sandbox.png`, `ruleset.png`, `banlist.png`, `arena.png`, `pacing.png`, `bgm.png`, `sfx.png`, `dp.png`, `updates.png`, `artwork.png`.
- Header đền Ai Cập tái sử dụng chung (`public/assets/shared/header/`): `lintel.png` (`1336×138`), `cap-left.png` (`1132×394`, vát `/`), `cap-right.png` (`1188×377`, vát `\`). **Đã áp dụng toàn cục** cho `.game-top-bar` trên cả 7 màn (`Options`, `Campaign`, `Tournament`, `Deck Studio`, `Card Shop`, `Card Gallery`, `Auto Arena`) và `UI Kit`.
- Gắn vào `public/js/main.js` (chỉ đổi thẻ icon trong `renderSettings`) và `public/css/styles.css` (bỏ khung viền ngoài `.settings-card` để từng thanh đá nổi thẳng trên `temple/passage.jpg`). Dùng `WCT Chakra Petch 700` local cho tiêu đề/nút/HUD và `Segoe UI` cho mô tả.

Đã kiểm tra:
- Headless Chrome (chặn font ngoài, chặn ghi save): `WCT Chakra Petch 700` tải local; cả `1600×940` (`876/876`) và `1920×1080` (`839/839`) vừa khít 100% không cần cuộn; `1308×736` và `1120×720` cuộn sạch tới `CARD & BANLIST UPDATES` và `OFFLINE ARTWORK PACK`, 0 tràn ngang.
- BGM & SFX độc lập: click `70%` BGM và `25%` SFX gửi 2 payload tách biệt.
- Tests đạt: `node --check public/js/main.js`, `test_design_system.mjs`, `git diff --check`.
- Chưa thử: nghe âm thanh thực & thao tác thủ công trên WebView2, Windows scale 125%. Chưa commit.

**Bước tiếp theo** — người dùng bấm F5 xem Options trực tiếp trên WebView2 và duyệt. Sau đó tiếp tục Campaign (`a274`) hoặc Auto Arena (`6d26`) theo `SCREEN_SPECIFICATIONS.md`.

## Auto Arena · 6d26

[1600×940](previews/arena-1600.jpg) · [1308×736](previews/arena-1308.jpg) · [1120×720](previews/arena-1120.jpg) · [1920×1080](previews/arena-1920.jpg). Tạo mới **2 PNG tách nền trong suốt** trong `public/assets/arena/`:
- `hooded-duelist.png` (`864×1040`) — đấu sĩ trùm đầu Ai Cập viền vàng cổ cầm lá bài úp (ẩn danh, lật đối xứng cho 2 bên).
- `start-duel.png` (`1248×272`) — thanh nút vàng vát 6 cạnh khắc chữ tượng hình hai cánh cho `START DUEL`.
- Tái sử dụng `temple/rotunda.jpg`, `hub/frame.png`, `options/row-stone.png`, `options/btn-dark.png`, `options/btn-gold.png`, `arena_vs.png` và header đền Ai Cập toàn cục. Gỡ sạch khung xanh cũ của `.ace-card-stage` và `.active-deck-plaque`.
- Đã kiểm tra Headless Chrome ở 4 kích thước (`sw === cw`, `sh === ch`, `ERRORS: []`), test `⇄ SWAP` (`true`) và toggle `Bo1/Bo3` (`bo3`), `node --check public/js/main.js`, `test_design_system.mjs`, `git diff --check`. Chưa thử trực tiếp trên WebView2.
- Lưu ý quota: công cụ tạo ảnh trả 429 sau khi xong 2 PNG Auto Arena (reset sau ~4h37p); các màn tiếp theo cần ảnh mới nên đợi reset quota hoặc tái sử dụng PNG có sẵn.

## Modal Tier 1 · Header & Button toàn cục (Google Flow `0 credits`)

[Modal Deck Analysis](previews/modal-egyptian.jpg) · [Auto Arena sau chỉnh](previews/arena-1600.jpg). Tạo mới bằng **Google Flow (`Nano Banana 3`, `2K`, `0 credits`)**:
- `public/assets/shared/modal/frame.png` (`1400×866`, khung rộng cho `dx-modal-xl` / `arena-analysis`, `aspect-ratio: 1400/866`).
- `public/assets/shared/modal/frame-4x3.png` (`1320×973`, khung viền mảnh cho `sm`/`md`/`lg`).
- `public/assets/shared/modal/ribbon.png` (`1200×179`, ruy-băng vàng có cánh, dùng `background: center / 100% 100%` tránh khe 1px `border-image`).
- Đã đổi nhãn `arena_report.js` thành `DECK ANALYSIS`, đặt `h3` giữa dải chữ tượng hình trên (`top: 14.4%`) và `CLOSE` giữa dải dưới (`bottom: 15.2%`), bỏ đường kẻ diamond ngang, nâng font đọc `Segoe UI` 14px `tabular-nums`, tắt `border-image-source` trên `CLOSE` & `CHANGE DECK`.
- Đã đồng bộ toàn bộ `.blade-btn` / `button.gtab` toàn game sang `btn-dark.png` & `btn-gold.png` (giữ `.blade-danger` đỏ, giữ nguyên `START DUEL` dùng `start-duel.png`, giữ đủ chiều cao `CHANGE DECK` / `CLOSE`).
- Người dùng đã duyệt toàn bộ phần Options, Header, Auto Arena, Button và Modal Deck Analysis (`ok roi`). Chưa commit.

**Bước tiếp theo (bàn giao Codex)** — commit các thay đổi sạch lên `final-overhaul` (bỏ qua 3 file tự đồng bộ `data/banlist.json`, `data/passcode_aliases.json`, `data/update_meta.json`), sau đó triển khai **Campaign (`a274`)** tái sử dụng `temple/citadel.jpg`, `campaign_magic_circle.png`, `arena/start-duel.png`, `options/`, `shared/header/`, `shared/modal/`. Nếu cần thêm ảnh mới (như khung chân dung boss), có thể dùng Google Flow (`Nano Banana 3`, `2K`, `0 credits`, text-to-image).

## Campaign a274 · 31/12/2026

Đã triển khai trên final-overhaul, chờ duyệt WebView2. Phần Options, Header, Auto Arena, Button và Modal Tier 1 đã duyệt nằm ở commit be9844a.

- Campaign dùng nền citadel, vòng vàng, khung đồng bốn góc, lưới 4 × 2 và nút đấu của Arena. Đổi BO1/BO3 giữ focus. Tên deck Glitch dài có tooltip và luôn hiện số lá.
- Chrome headless với hồ sơ giả, API lưu giả và ảnh cache nội bộ. [1120×720](previews/campaign-1120.jpg) · [1308×736](previews/campaign-1308.jpg) · [1600×940](previews/campaign-1600.jpg) · [1920×1080](previews/campaign-1920.jpg) · [Glitch](previews/campaign-glitch.jpg).
- Đạt kiểm tra chọn boss, khóa tier, phân trang, BO1/BO3, Glitch, ESC, quay lại, tên deck 40 ký tự, cú pháp main.js, design_system, boss_profiles, ruleset_eras (96/96), arena_boss_match. Chưa đo hiệu năng hoặc thử trận trực tiếp qua WebView2.
- Tiếp theo mở Campaign bằng F5 để duyệt. Không stage ba tệp tự đồng bộ trong data và không chạm hồ sơ người chơi.

## Card Gallery · 31/12/2026

Bốn asset đã duyệt trong gallery-flow/review được chép nguyên bản vào public/assets/gallery. Đã tích hợp trong public/css/card_gallery.css và public/js/ui/card_gallery.js. Chờ duyệt WebView2, chưa commit Gallery. Không stage data tự đồng bộ hoặc đụng hồ sơ người chơi.

- [Danh sách 1600](previews/gallery-list-1600.jpg) · [1120](previews/gallery-list-1120.jpg) · [1308](previews/gallery-list-1308.jpg) · [1920](previews/gallery-list-1920.jpg). 28 lá/trang trên lưới 10×3. [Phân trang trong hai ô cuối](previews/gallery-page2-1920.jpg). Tăng khoảng đệm thanh lọc, dùng lại khung Flow và 5 PNG trong public/assets/shared/controls. Màn foil bỏ CLOSE, cuộn để đổi lá, cuộn INFO riêng, bấm GALLERY để trở về.
- [Foil 1600](previews/gallery-foil-1600.jpg) · [1120](previews/gallery-foil-1120.jpg). INFO mở mặc định. 9-slice 135 px → 54 px hai trục, thử 340×760 với văn bản dài. Đã bỏ tên và chú thích phía trên lá, làm mềm bóng trong card_foil.js và ẩn góc quạt ở khay danh sách. Nút SKIN ON/OFF thay cho hai nút riêng, đã thử bật, đổi foil, chuyển lá và tắt bằng hồ sơ giả.
- Chrome headless, profile giả, xếp ảnh cache trước để chụp. Đã thử lọc, phân trang, đổi lá, foil, đèn, INFO, lưu/reset skin giả, trở về. Đạt node --check, test_design_system, test_grid_paging, test_deck_codes, git diff --check. Chưa thử WebView2 hoặc đo hiệu năng.

## Card Shop 25ab · chờ duyệt trước commit

Đã tích hợp 5 PNG sRGB RGBA trong public/assets/shop (1,06 MB), thay phần hiển thị trong public/js/ui/pack_shop.js và public/css/styles.css. Giữ logic mua và mở gói. Chưa stage hay commit.

- AST/SOD [1600×940](previews/shop-ast_sod-1600x940.jpg) · [1120×720](previews/shop-ast_sod-1120x720.jpg). TLM/CRV [1600×940](previews/shop-tlm_crv-1600x940.jpg) · [1120×720](previews/shop-tlm_crv-1120x720.jpg).
- Chrome headless với hồ sơ giả. Đã thử 20 gói, lọc, kéo, zoom, thiếu DP, OPEN 1/10, mở từng lá, REVEAL ALL, đổi trang và FINISH. Không lỗi console. Đạt node --check pack_shop.js, test_design_system.mjs và git diff --check. Chưa thử WebView2.
- Chờ người dùng duyệt. styles.css có thay đổi Gallery từ trước. Không stage data tự đồng bộ hoặc chạm hồ sơ thật.

## Mở gói · chờ duyệt trước commit

- Đã gắn unseal-chamber.jpg (1920×1080) và bỏ CTA cùng hai vòng xoay. Gói rộng 39cqh, phát sáng khi hover, bấm mở chuyển trắng sang lưới bài trong cùng phòng. Mũi tên hai bên thay thanh phân trang. Đã cập nhật giao diện trong public/assets/shop vào openPackCeremony và styles.css. CSS dùng chung stage 16:9 cho cảnh và lửa. Gốc khói hai đuốc lệch 1,25% chiều rộng ảnh về phía tâm để bám lõi sáng.
- Chrome headless với profile giả, ảnh [1600×940](previews/unseal-1600x940.jpg), [1120×720](previews/unseal-1120x720.jpg), [hover](previews/unseal-hover-1600.jpg), [burst](previews/unseal-energy.jpg), [reveal](previews/reveal-1120x720.jpg). Khớp tọa độ bốn ngọn lửa, tâm và bán kính vòng bệ ở cả hai cỡ. Đạt 6 lượt mở thường, skip, reduced motion, lật riêng, REVEAL ALL, phân trang và FINISH. Đã đo tín hiệu packRip và packRare trên Web Audio. Nhịp requestAnimationFrame khoảng 100 Hz trong mẫu 2,5 giây mỗi cỡ, chưa đo WebView2.
- node --check public/js/ui/pack_shop.js, node tools/test_design_system.mjs và git diff --check đạt. Chưa stage hoặc commit. Giữ nguyên hồ sơ và ba tệp data tự đồng bộ.
