# Bàn giao · tiếp tục trên máy khác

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
