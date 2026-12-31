# Bàn giao · tiếp tục trên máy khác

**Mốc hiện tại** — Main Menu V3 với [khung HUD đã sửa](previews/hub-v3-hud-1308.jpg) trên nhánh private `final-overhaul`. Người dùng đã xác nhận phần chỉnh khung. Giữ nguyên menu này khi thử màn kế tiếp. 14 concept nằm trong docs/final/references, 8 PNG của menu nằm trong public/assets/hub. Gói chuyển máy 4df5f80 và bản phát hành v1.1.0-dx chứa giao diện cũ.

**Đề xuất tiếp theo** — nếu người dùng muốn làm tiếp theo lộ trình, thử Options theo [9f39](references/9f390e50-cf95-4fce-aee9-a080f03ddf4b.webp). Xem renderSettings trong public/js/main.js, ui/duel_settings.js và CSS tương ứng. Dùng Chakra Petch local, giữ viền ảnh không bị méo, ưu tiên tái sử dụng khung PNG. Kiểm tra SFX và BGM độc lập, không đổi hành vi game. Chưa triển khai Options.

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
