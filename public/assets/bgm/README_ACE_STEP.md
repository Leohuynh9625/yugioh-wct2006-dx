# Blueprint Nhạc Game Yu-Gi-Oh! WCT 2006 HD — ACE-Step 1.5

Thư mục này (`public/assets/bgm/`) được game **tự động nhận diện** (hỗ trợ `.ogg`, `.mp3`, `.wav`, `.m4a`, `.flac` — ưu tiên `.ogg` hoặc `.mp3` nhẹ máy).
Chỉ cần bỏ file đúng tên vào đây rồi nhấn **`F5`** trong game (hoặc khởi động lại game nếu vừa sửa `server.py` lần đầu để bật API `/api/bgm/list`).

---

## 1. Bảng 11 Track Hoàn Chỉnh

| # | Tên file (không cần đuôi) | Nơi phát trong game | BPM | Key | Nhịp | Thời lượng gợi ý | Cách tạo trong ACE-Step 1.5 |
|---|---------------------------|---------------------|-----|-----|------|------------------|-----------------------------|
| 1 | `menu_main` | Hub, Campaign, Auto Arena, Options *(tự đổi EQ/Low-pass mượt, không hard-cut)* | `104` | `D minor` | `4/4` | `120–150s` | Text-to-Music gốc |
| 2 | `menu_lounge` | Deck Studio, Card Shop, Card Gallery *(crossfade 1.15s với `menu_main`)* | `96` | `D minor` | `4/4` | `120–150s` | Text-to-Music gốc (hoặc Cover nhẹ từ `menu_main`) |
| 3 | `mr1_battle` | Duel MR1 (Tier 1–4 / Cổ điển DM & GX) — mở màn | **`132`** | **`D minor`** | `4/4` | `140–160s` | **Track gốc #1 (sinh đầu tiên!)** |
| 4 | `mr1_keycard` | Duel MR1 — gọi Boss / Quái ATK ≥ 2500 / Extra Deck ATK ≥ 2200 | **`132`** | **`D minor`** | `4/4` | `140–160s` | **Cover / Reference** từ `mr1_battle` |
| 5 | `mr1_climax` | Duel MR1 — LP ≤ 2500 / Atem Awakening / Đòn kết liễu | **`132`** | **`D minor`** | `4/4` | `140–160s` | **Cover / Reference** từ `mr1_keycard` |
| 6 | `mr2_battle` | Duel MR2 (Tier 5 / Synchro & Xyz — 5D's / ZEXAL) — mở màn | **`132`** | **`D minor`** | `4/4` | `140–160s` | **Cover / Reference** từ `mr1_battle` |
| 7 | `mr2_keycard` | Duel MR2 — gọi Keycard / Synchro / Xyz | **`132`** | **`D minor`** | `4/4` | `140–160s` | **Cover / Reference** từ `mr1_keycard` |
| 8 | `mr2_climax` | Duel MR2 — cao trào cuối trận | **`132`** | **`D minor`** | `4/4` | `140–160s` | **Cover / Reference** từ `mr1_climax` |
| 9 | `mr5_battle` | Duel MR5 (Tier 6 / Glitch / Link / Pendulum) — mở màn | **`132`** | **`D minor`** | `4/4` | `140–160s` | **Cover / Reference** từ `mr1_battle` |
| 10 | `mr5_keycard` | Duel MR5 — gọi Boss / Link / Pendulum | **`132`** | **`D minor`** | `4/4` | `140–160s` | **Cover / Reference** từ `mr1_keycard` |
| 11 | `mr5_climax` | Duel MR5 — cao trào cuối trận | **`132`** | **`D minor`** | `4/4` | `140–160s` | **Cover / Reference** từ `mr1_climax` |

> **Cơ chế Fallback thông minh:** Bạn **không bắt buộc** phải làm đủ cả 11 file ngay một lúc!
> - Chỉ cần có `mr1_battle`, `mr1_keycard`, `mr1_climax` là game đã tự chạy được cả 3 Era (`MR2` và `MR5` tự fallback về bộ `MR1` kèm lớp EQ riêng).
> - Khi thêm dần `mr2_*`, `mr5_*`, `menu_main`, `menu_lounge`, game tự động nâng cấp mà không cần sửa code.

---

## 2. Quy Trình Sinh Trong `E:\ACE-Step-1.5`

1. Chạy `E:\ACE-Step-1.5\start_gradio_ui.bat` → mở `http://127.0.0.1:7860`.
2. **Thiết lập bắt buộc cho mọi track:**
   - Bật **Instrumental: ON** (hoặc tuyệt đối không gõ chữ thường vào ô Lyrics — chỉ dùng thẻ `[...]`).
   - Nhập đúng **BPM**, **Key/Scale** (`D minor`), **Time Signature** (`4/4`) vào các ô Metadata (đừng bỏ trống kẻo AI tự chọn tempo lệch, mất đồng bộ crossfade!).
3. **Thứ tự làm nhanh và đồng bộ nhất:**
   - **Bước A:** Sinh **Batch 3–4 bản** cho `mr1_battle` → chọn bản có giai điệu dễ nhớ, mở đầu gọn và loop đều nhất. **Lưu Seed** của bản ưng ý.
   - **Bước B (Leo tầng cảm xúc):** Đưa `mr1_battle` vào **Reference Audio / Cover** (strength vừa phải `0.55–0.70`), giữ `132 BPM` / `D minor`, đổi Tags sang `mr1_keycard`. Làm tương tự từ `mr1_keycard` lên `mr1_climax` (`strength ~0.60–0.72`).
   - **Bước C (Biến thể Era MR2 & MR5):** Dùng chính 3 file `mr1_*` làm nguồn **Cover / Remix** (hoặc **Add Layer / Multi-Track**) với Tags mang màu Synchro/Cyber (`MR2`) và Symphonic Rock/Modern (`MR5`). Giữ nguyên **`132 BPM`** và **`D minor`** để 3 Era vẫn mang cùng linh hồn chủ đề của game!
   - **Bước D:** Sinh `menu_main` (`104 BPM`, `D minor`) và `menu_lounge` (`96 BPM`, `D minor`).

---

## 3. Bộ Prompt Chuẩn ACE-Step 1.5 (Copy-Paste)

### A. 2 Track Menu Ngoài Trận

#### 1) `menu_main` — `BPM: 104` | `Key: D minor` | `4/4`
- **Tags:**
  `video game main menu bgm, dark ancient fantasy orchestral, mysterious yet noble, warm french horns, subtle harp arpeggios, soft pizzicato strings, distant deep timpani pulse, atmospheric synth pad, clean balanced mix, seamless loopable, no vocals, instrumental`
- **Lyrics:**
  `[intro] [ambient theme] [main motif] [subtle swell] [bridge] [main motif] [outro]`

#### 2) `menu_lounge` — `BPM: 96` | `Key: D minor` | `4/4`
- **Tags:**
  `video game shop and deck builder bgm, cozy mystical lounge, warm acoustic guitar, soft grand piano melody, light celesta chimes, gentle brush percussion, upright bass, relaxed strategic focus, clean warm analog mix, loopable, no vocals, instrumental`
- **Lyrics:**
  `[intro] [soft piano theme] [gentle groove] [melody variation] [bridge] [main theme] [outro]`

---

### B. Bộ Gốc Duel `MR1` (Cổ Điển • DM & GX) — Khóa `BPM: 132` | `Key: D minor` | `4/4`

#### 3) `mr1_battle` (Track gốc #1)
- **Tags:**
  `video game duel bgm, classic trading card battle soundtrack, orchestral hybrid, ancient egyptian fantasy undertone, crisp staccato cello ostinato, heroic string lead, subtle brass stabs, steady tight percussion, tactical tense groove, loopable clean mix, no vocals, instrumental`
- **Lyrics:**
  `[intro] [main theme] [variation] [bridge] [main theme] [outro]`

#### 4) `mr1_keycard` *(Cover từ `mr1_battle`)*
- **Tags:**
  `video game boss summon theme, epic orchestral hybrid, soaring violin melody, triumphant french horn fanfare, thunderous taiko drums, dramatic harpsichord accent, ascending brass swells, high stakes heroic energy, dynamic mix, loopable, no vocals, instrumental`
- **Lyrics:**
  `[intro] [build up] [main theme] [heroic chorus] [bridge] [climax] [outro]`

#### 5) `mr1_climax` *(Cover từ `mr1_keycard`)*
- **Tags:**
  `video game final climax battle soundtrack, massive symphonic orchestral rock, rapid double-time strings, booming epic brass section, heavy pounding war drums, passionate electric guitar backing, urgent desperate crescendo, grand finale energy, no vocals, instrumental`
- **Lyrics:**
  `[build up] [drop] [main theme] [intense duel] [orchestral swell] [final climax] [outro]`

---

### C. Bộ Biến Thể `MR2` (Synchro & Xyz • 5D's / ZEXAL) — Khóa `BPM: 132` | `Key: D minor` | `4/4`

#### 6) `mr2_battle` *(Cover/Layer từ `mr1_battle`)*
- **Tags:**
  `video game duel bgm, futuristic orchestral synthwave hybrid, sleek metallic percussion, arpeggiated analog synth pulse, crisp violin melody, tight electronic bassline, high speed highway energy, tactical modern anime soundtrack, clean mix, loopable, no vocals, instrumental`
- **Lyrics:**
  `[intro] [synth pulse] [main theme] [variation] [bridge] [main theme] [outro]`

#### 7) `mr2_keycard` *(Cover/Layer từ `mr1_keycard`)*
- **Tags:**
  `video game synchro summon theme, soaring cyber orchestral rock, bright lead synth and violin unison, punchy brass hits, driving breakbeat drums, rising futuristic energy, shimmering bells, heroic speed climax, loopable, no vocals, instrumental`
- **Lyrics:**
  `[intro] [build up] [drop] [main theme] [bridge] [climax] [outro]`

#### 8) `mr2_climax` *(Cover/Layer từ `mr1_climax`)*
- **Tags:**
  `video game final overdrive battle bgm, explosive electronic symphonic rock, screaming synth lead, rapid electric guitar riffs, full orchestra strings and brass, thunderous double-kick drums, high adrenaline astral finale, intense crescendo, no vocals, instrumental`
- **Lyrics:**
  `[build up] [drop] [main theme] [lead solo] [orchestral climax] [final climax] [outro]`

---

### D. Bộ Biến Thể `MR5` (Modern • Link / Pendulum / Tier 6 Glitch) — Khóa `BPM: 132` | `Key: D minor` | `4/4`

#### 9) `mr5_battle` *(Cover/Layer từ `mr1_battle`)*
- **Tags:**
  `video game modern cyber duel bgm, dark orchestral industrial electronic hybrid, sharp glitch percussion accents, deep sub bass pulse, tense pizzicato strings, futuristic synth plucks, cold precision competitive esports feel, loopable clean mix, no vocals, instrumental`
- **Lyrics:**
  `[intro] [pulse groove] [main theme] [digital break] [main theme] [outro]`

#### 10) `mr5_keycard` *(Cover/Layer từ `mr1_keycard`)*
- **Tags:**
  `video game apex boss summon bgm, heavy modern symphonic metal electronic hybrid, razor sharp distorted guitar chugs, soaring dark brass fanfare, rapid arpeggiated cyber synth, huge cinematic impacts, commanding intimidation, high energy, loopable, no vocals, instrumental`
- **Lyrics:**
  `[intro] [riser] [drop] [main theme] [intense bridge] [climax] [outro]`

#### 11) `mr5_climax` *(Cover/Layer từ `mr1_climax`)*
- **Tags:**
  `video game ultimate final boss theme, colossal symphonic metal dubstep hybrid, relentless double bass drums, roaring orchestral brass, blazing electric guitar solo, dramatic strings ostinato, chaotic high stakes finale, massive wall of sound, no vocals, instrumental`
- **Lyrics:**
  `[build up] [massive drop] [main theme] [guitar solo] [final crescendo] [final climax] [outro]`

---

## 4. Ghi Chú Tích Hợp Sẵn Trong Game

- **Chống hard-cut khi chuyển mục:** `audio.js` tự động chạy SFX chuyển cảnh WebAudio riêng cho từng mục (`Campaign`, `Deck Studio`, `Card Shop`, `Card Gallery`, `Auto Arena`, `Options`, `Duel`), đồng thời duck nhẹ âm lượng + quét Low-pass filter mượt mà.
- **Tự động leo tầng 1 chiều (`Battle → Keycard → Climax`):**
  - **Lên `Keycard`:** Khi triệu hồi Boss Cut-in, quái có `ATK ≥ 2500`, hoặc quái Extra Deck có `ATK ≥ 2200`.
  - **Lên `Climax`:** Khi bất kỳ bên nào còn `LP ≤ 2500`, kích hoạt **Atem Awakening**, hoặc đòn kết liễu (`finalBlowImpact`).
  - Game tự căn pha nhịp `132 BPM` (`~1.818s / bar`) khi crossfade giữa các tầng.
- **Chỉnh âm lượng:** Vào `Options → BACKGROUND MUSIC` (`OFF / 25% / 45% / 70% / 100%`) hoặc nút `BGM: ON/OFF` góc phải trong trận đấu.
- **Định dạng khuyên dùng:** Xuất `.ogg` (chất lượng q5–q6) hoặc `.mp3` (`192 kbps`) để nhẹ dung lượng game và seek/loop cực mượt.
