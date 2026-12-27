# [Hướng dẫn chuyển máy và Antigravity](BAT_DAU_12252026.md)

# Yu-Gi-Oh! WCT 2006 HD — Hướng Dẫn Chuyển Máy & Tiếp Tục Chỉnh Sửa (Build 12252026)

Gói này chứa toàn bộ mã nguồn đang chạy, dữ liệu OCGCore, save người chơi hiện tại và file thực thi `YuGiOh_WCT2006_HD.exe` (đã nhúng sẵn ~411 MB ảnh HD + Python runtime) để bạn giải nén sang máy tính khác và sửa code mượt mà ngay lập tức.

## 1. Ba cách chạy & tiếp tục chỉnh sửa trên máy mới

### Cách A — Sửa giao diện / gameplay / Boss / Shader / CSS (`public/` & `data/`): KHÔNG CẦN CÀI PYTHON
1. Giải nén toàn bộ thư mục `YuGiOh_WCT2006_HD_12202026_DevKit` vào một thư mục bất kỳ trên máy mới (ví dụ `D:\Games\YuGiOh_WCT2006_HD_12202026_DevKit`).
2. Mở file **`YuGiOh_WCT2006_HD.exe`** (hoặc `Launch_WCT2006_HD.bat`).
3. **Cơ chế Live Override (`server.py`):**
   - `server.py` luôn ưu tiên đọc thư mục **`public/`**, **`data/`** và **`cache/`** (cũng như **`server.py`/`updater.py`** ngoài ổ cứng từ bản `12252026`) nằm ngay cạnh `YuGiOh_WCT2006_HD.exe` trước bản đóng gói bên trong `.exe`.
   - Kho ảnh bài HD (~411 MB) vẫn đọc tự động từ trong `.exe` nếu bên ngoài không có ảnh, nên bạn không cần đợi tải lại toàn bộ ảnh.
4. Khi bạn (hoặc AI) chỉnh sửa bất kỳ file nào trong `public/` hoặc `data/`, chỉ cần bấm **F5** ngay trong cửa sổ game đang mở là thấy thay đổi ngay lập tức — **không cần build lại `.exe`**.

### Cách B — Sửa Backend Python (`server.py` / `desktop_app.py`)
1. Cài Python 3 trên máy mới (tùy chọn cài thêm `pip install -r requirements.txt` nếu muốn chạy cửa sổ WebView2 native).
2. Chạy **`Launch_Dev_Mode.bat`** (tự ưu tiên mở `desktop_app.py` với `server.py` mới trên disk, hoặc mở `server.py` + cửa sổ Edge/Chrome `--app`).
3. > **Lưu ý quan trọng:** Không dùng PyInstaller ghi đè lên `YuGiOh_WCT2006_HD.exe` trừ khi bạn đã tải/đóng gói kèm đủ ~411 MB kho ảnh trong `cache/`, nếu không `.exe` mới sẽ bị mất kho ảnh offline.

### Cách C — Dùng AI (Antigravity / Cursor / Claude Code / VS Code) tiếp tục code trên máy mới
- Chỉ cần mở thư mục **`YuGiOh_WCT2006_HD_12202026_DevKit`** làm Workspace.
- File **`AGENTS.md`** nằm ngay ở thư mục gốc đã tóm tắt sẵn toàn bộ kiến trúc, vị trí từng tính năng, các lưu ý kỹ thuật quan trọng (WebGL1 ANGLE, Foil mask, Custom Glitch Boss) và lệnh kiểm thử để AI trên máy mới đọc phát hiểu và làm tiếp được ngay.

## 2. Chạy kiểm tra tự động (chỉ cần Node.js, không cần Python)
Mở terminal ngay tại thư mục `YuGiOh_WCT2006_HD_12202026_DevKit` và chạy:
```powershell
node --check public/js/ui/board_ui.js
node --check public/js/ui/card_foil.js
node tools/test_bosses.mjs
node tools/test_engine.mjs
```

## 3. Cấu trúc file chính & Lưu ý quan trọng
- `public/js/ui/board_ui.js` — Giao diện trận đấu, visual beat sequencer (`scheduleVisualBeat`), cinematics (GBA phase typo, Direct Attack motion, Chain Link, LP hit), prompt tray, deck/shop/profile UI.
- `public/js/ui/three_arena.js` — Sân đấu 3D Three.js, animation triệu hồi/lật/nổ/banish, cú lao Direct Attack 3D, `displayedBoard` sync.
- `public/css/styles.css` — Toàn bộ CSS UI, typography, animation 2D, prompt tray, HUD LP.
- `public/js/engine/ocg_engine.js` — Cầu nối OCGCore WASM (`ocg_strings.json`, `resolveDesc`, replay/prompt handler).
- `public/js/ui/card_foil.js` & `public/js/ui/card_gallery.js` — Card Gallery & WebGL1 3D Foil Skin Engine (8 rarities, Pendulum & Link chamfer masks, Inspector & Hand foil).
- `public/assets/avatars/` — 36 HD character portraits (`104/` & `400/`) + 6-Tier Campaign (38 Bosses including `UNKNOWN // GLITCH` custom `.ydk`/`ydke://` deck import boss).
- `public/js/data/presets.js` — Starter Decks, CPU Decks, Duel Puzzles.
- `data/player_profile.json` — **File save tiến trình người chơi** (DP, bài đã mở khóa, deck đã lưu/import). **Tuyệt đối không ghi đè hoặc xóa file này khi sửa code.**
- `data/ocg_strings.json`, `data/ocg_cards_full.json`, `data/ocg_scripts.zip`, `data/wct2006_*.json` — Dữ liệu bài & script OCGCore offline.
- `tools/test_bosses.mjs` — Kiểm thử toàn bộ 38 Boss, avatar & deck qua OCGCore (chạy thuần Node.js).
- `tools/test_engine.mjs` — Suite kiểm thử 14.498 lá bài, 3 puzzle, Tests A–M và 32 trận AI-vs-AI.
- `AGENTS.md` — Tài liệu bàn giao cho AI / Dev trên máy mới.
- `Launch_Dev_Mode.bat` & `requirements.txt` — Chạy server Python trực tiếp để test sửa `server.py` / `desktop_app.py`.
