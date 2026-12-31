# Bàn giao · tiếp tục trên máy khác

**Mốc hiện tại** — Trên nhánh `final-overhaul` (base `93601f4`), **đã hoàn tất & được người dùng duyệt** (chưa commit):
- **Header đền Ai Cập toàn cục** (`public/assets/shared/header/`: `lintel.png`, `cap-left.png`, `cap-right.png`) trên toàn bộ 7 màn + `UI Kit`.
- **Options (`9f39`)**: 14 PNG minh họa (`public/assets/options/`), bỏ khung viền ngoài `.settings-card` — [1600×940](previews/options-1600.jpg) · [1308×736](previews/options-1308.jpg) · [1120×720](previews/options-1120.jpg) · [1920×1080](previews/options-1920.jpg).
- **Auto Arena (`6d26`)**: 2 PNG mới (`public/assets/arena/hooded-duelist.png`, `start-duel.png`), bỏ viền xanh & khung sau toggle `Bo1/Bo3`, giữ nguyên `START DUEL` (`start-duel.png`) và `CHANGE DECK` (`min-height: 44px`, `background` trực tiếp không khe nối) — [1600×940](previews/arena-1600.jpg) · [1308×736](previews/arena-1308.jpg) · [1120×720](previews/arena-1120.jpg) · [1920×1080](previews/arena-1920.jpg).
- **Button toàn game**: đồng bộ toàn bộ `.blade-btn` / `button.gtab` sang `btn-dark.png` & `btn-gold.png` trong `styles.css` (giữ `.blade-danger` đỏ).
- **Modal Tier 1 toàn cục (`public/assets/shared/modal/`)**: 3 PNG từ Google Flow (`Nano Banana 3`, `2K`, `0 credits`): `frame.png` (`1400×866`), `frame-4x3.png` (`1320×973`), `ribbon.png` (`1200×179`). Đã đổi tag `arena_report.js` thành `DECK ANALYSIS`, chữ nâu `#201003`, `ribbon` dùng `background: center / 100% 100%` (0 khe 1px), `h3` đặt giữa dải chữ tượng hình trên (`top: 14.4%`), `CLOSE` đặt giữa dải dưới (`bottom: 15.2%`), bỏ đường diamond ngang, `aspect-ratio: 1400/866`, font đọc `Segoe UI` 14px `tabular-nums`, tắt `border-image-source` trên nút footer — [modal-egyptian.jpg](previews/modal-egyptian.jpg).
- **Chưa commit.** KHÔNG stage `data/banlist.json`, `data/passcode_aliases.json`, `data/update_meta.json` (tự đồng bộ khi chạy game) và giữ nguyên `data/player_profile.json`.

**Đề xuất tiếp theo (Codex)** — tiếp tục **Campaign (`a274`)** theo [SCREEN_SPECIFICATIONS.md](SCREEN_SPECIFICATIONS.md) (có thể tái sử dụng `temple/citadel.jpg`, `campaign_magic_circle.png`, `arena/start-duel.png`, `options/`, `shared/header/`, `shared/modal/`). Khi cần tránh khe 1px subpixel trên Chromium, ưu tiên `background: center / 100% 100% no-repeat` kèm tắt `border-image-source: none`. Lưu ý: `image-generator` từng chạm 429; upload file vào Flow bị chặn quyền nhưng text-to-image `Nano Banana 3` (`2K`, `0 credits`) hoạt động mượt.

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
