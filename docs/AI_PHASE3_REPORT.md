# Boss AI — Phase 3 Tactical Refinement Report

- **Project:** Yu-Gi-Oh! Ultimate Masters: WCT 2006 HD (`yugioh_wct2006_dx`)
- **Date:** 2026-12-30 (+07:00)
- **Scope:** AI Engine (`public/js/engine/*`), AI Benchmark & Regression Suites (`tools/benchmark_ai_duels.mjs`, `tools/test_ai_phase3_refinements.mjs`), Documentation (`docs/AI_PHASE3_REPORT.md`). Zero UI/UX, SFX, BGM, VFX, Tournament, `data/player_profile.json`, Card DB, Card Scripts, or EXE changes.

---

## 1. Root Cause Investigation (Same-Seed Phase 2 Replay — `seed = 20261230`)

Toàn bộ các tín hiệu còn lại sau Phase 2 đã được tái hiện bằng truy vết thực nghiệm (`steps`, `prompt`, `board state`, `sub-steps`, `end-of-turn snapshot`):

### 1.1. Remaining `infiniteLoops` (1/120 — Anna Kaboom vs Ghost Gal, Game 14, Turn 6 `BATTLE`)
- **Phân loại kép:** **False positive của bộ đếm `buildStateLoopKey`** kèm **1 lỗi chiến thuật thực tế bên dưới**.
- **Diễn biến thật:** Sau khi `Machina Citadel` phá `Linkuriboh` (Ghost Gal còn 0 quái, 1500 LP, set `Altergeist Manifestation`), hiệu ứng `Revolving Switchyard` đã phân giải trong lượt nên `engine._turnDamageZeroed[0] === true`. Anna vẫn lần lượt tuyên bố tấn công trực tiếp 0 sát thương bằng `Night Express Knight`, `Machina Citadel`, và `Machina Fortress` vào sân trống. Qua mỗi sub-step của `BATTLE` (Battle Start → Battle Step → Attack Declaration → Damage Step → End Step), Ghost Gal nhận 6+ cửa sổ ưu tiên `SELECT_CHAIN` hợp lệ trên `Altergeist Manifestation` và chọn `PASS` trên cùng snapshot bàn đấu, khiến `seenCount >= 6` bị kích hoạt.
- **Cách xử lý:** **Không** nâng ngưỡng `seenCount >= 6`. Sửa lỗi chiến thuật gốc bằng cách bỏ qua các đòn đánh trực tiếp 0 sát thương vào sân trống khi `battleDamageZeroed` đang bật (trừ trường hợp quái có trigger `"if this card battled"` như Timelord hoặc Xyz chuẩn bị lên `AA-ZEUS`).

### 1.2. Phân loại toàn bộ `heuristicBoardDowngrade` (16 sự kiện benchmark / 18 cặp bước truy vết)

| Nhóm phân loại | Số lần | Các trường hợp cụ thể | Quyết định |
|---|---:|---|---|
| **Sai lầm chiến thuật thực sự (ĐÃ SỬA)** | **11** | • **#11, #15 (`Cyberse Architect`):** bỏ qua cả hai trigger `SEGOC` `Accesscode Talker` + `Update Jammer` (mất OTK `5300 × 2`), cộng thêm `pickSelectCard` chọn nhầm Link-2 `Update Jammer` (`4300 ATK`) thay vì Link-3 `Transcode Talker` (`5300 ATK`) do phân loại sai `isOffensive`.<br>• **#1, #2, #5 (`Soulburner`):** `Salamangreat Weasel` tự tặng quái `1800–2300 ATK` (`Fowl`, `Heatleo` khi chỉ còn `775 LP`!, `Jack Jaguar`) sang sân đối thủ.<br>• **#17 (`Kaiser Infinity`):** dùng `Jizukiru Kaiju` hiến tế quái thủ `1700 DEF` vô hại của đối thủ thành Kaiju `3300 ATK`.<br>• **#18 (`Dinosaur Ryuzaki`):** Special Summon `Gilasaurus` khi đang có lethal `5400 vs 5000 LP`, tặng không `D/D/D Flame High King Genghis (2800/2400)` từ GY đối thủ.<br>• **#6, #9, #10 (`Soulburner`):** dùng 3–4 quái (cả `Raging Phoenix` sống) để Link ra `Salamangreat Pyro Phoenix` chưa reincarnation hoặc `Raging Phoenix` không có `Salamangreat Sanctuary`.<br>• **#15 (`Cyberse Architect`):** Link away `Borreload Dragon (3000)` trong `MAIN2` trên sân trống thành `Transcode Talker (2300)`.<br>• **#7 (`Z-one`):** Overlay `Sephylon (4000 ATK)` xuống `Super Dora (3200)` trong `MAIN1` **trước** khi tấn công.<br>• **#8 (`Z-one`):** Tribute `Sandaion (4000 ATK + 2000 burn)` cho `Advance Draw` trong `MAIN1` **trước** khi vào Battle Phase. | Sửa triệt để bằng logic tổng quát (không hardcode tên Boss, không nới lỏng test). |
| **Combo trung gian hợp lệ / Trade có lợi** | **6** | • **#3 (`Soulburner`):** Link thành `Raging Phoenix` → cuối lượt đạt `endScore 97` (`5600 ATK`, gây `5300` dmg).<br>• **#4 (`Soulburner`):** `Raging Phoenix (2800)` hạ `Jack Jaguar (1800)`.<br>• **#12 (`Cyberse Architect`):** `Accesscode (4300)` bắn 2 lá + gây `4300` dmg.<br>• **#14 (`Cyberse Architect`):** `Borreload` rút 2 lá + cướp `Romulus`.<br>• **#16 (`Revolver`):** `Romulus` search +2 vào chuỗi Dragon Link (`endScore 65`).<br>• **#13 (`Revolver`):** Bị handtrap ẩn **`Nibiru, the Primal Being`** của đối thủ đánh sập bàn (hợp lệ tuyệt đối theo Zero-Cheat AI). | **Giữ nguyên** — không tối ưu máy móc để ép chỉ số về 0. |
| **Sai lệch từ `Update Jammer` (Mới phát hiện khi kiểm thử)** | — | `getMonsterAttackProfile()` / `getMultiAttackInfo()` đọc nhầm câu `"that Link Monster can make a second attack"` là tự bản thân `Update Jammer` được đánh 2 lần (`proj: 6300`), trong khi thực tế hiệu ứng này chuyển cho quái Link vừa được triệu hồi (`Accesscode Talker`). | Đã sửa bằng public tracking `_turnBonusAttacks` + loại trừ mệnh đề `"that Link/Synchro/Xyz/Fusion monster can make"`. |

### 1.3. Remaining `heuristicOverextendWhenWinning` (1/120 — Revolver Game 10, Turn 1)
- **Phân loại:** **False positive của nhãn `WINNING` ở Turn 1.**
- **Diễn biến thật:** Revolver có `[Striker Dragon 1000, Black Metal Dragon 600, Dragunity Knight - Romulus 1200]` — `0` negate, `0` protection, `0` boss, `0` trap. Do `evaluateBoardState()` có nhánh `|| netComposite >= 2000` không kiểm tra `!unprotectedTurnOneSetup`, bàn bước đệm yếu này bị gán sớm là `WINNING`. Hành động nâng lên `Borreload Dragon (3000) + Dragon Ravine` và giữ lại 2 lá follow-up trên tay hoàn toàn đúng đắn.
- **Cách xử lý:** Chặn gán `WINNING` khi `unprotectedTurnOneSetup === true` (vẫn là `EQUAL` cho tới khi dựng xong boss/negate/protection/trap), đồng thời bổ sung nhận thức **`Maxx "C"` công khai (`_turnMaxxC`)** để AI không tiếp tục Special Summon dư thừa khi đối thủ đã phân giải `Maxx "C"` và mình đã có anchor trên sân.

---

## 2. Thay đổi thực tế trong AI Engine

1. **`public/js/engine/ocg_engine.js`:**
   - Theo dõi cờ công khai theo lượt (reset mỗi `NEW_TURN`, clone trong `forkForSearch`, hỗ trợ cả `_handleSearchReplayMessage`):
     - `_turnMaxxC`: bật khi `Maxx "C"` phân giải không bị negate.
     - `_turnBonusAttacks` + `_lastSummonedZone`: ghi nhận hiệu ứng cấp đòn đánh thứ hai cho quái Extra Deck vừa Special Summon (vd: `Update Jammer` → `Accesscode Talker`).
2. **`public/js/engine/ai_combos.js`:**
   - `Super Dora` trong `MAIN1`: nếu sân có `>= 2` quái Lv10 và việc overlay buộc phải dùng quái `>= 3600 ATK` lớn hơn quái đối thủ (vd: `Sephylon 4000`), hoãn lại (`bonus: -650, allowOverride: false`) để đánh trước rồi mới overlay ở `MAIN2`.
3. **`public/js/engine/ai_search.js`:**
   - Bỏ qua mẫu câu material-grant `"that (link|fusion|synchro|xyz) monster can make"` trong `getMultiAttackInfo()` và cộng đúng số đòn đánh từ `_turnBonusAttacks`.
   - Khi đối thủ đã phân giải `Maxx "C"` (`_turnMaxxC[1 - side]`): không skip `searchMainPhase` với Adaptive 1-move skip; đếm số Special Summon công khai (`oppMaxxCDraws`) trong lookahead và trừ `-550` mỗi lá đối thủ được rút (chỉ đếm số lượng, **không** đọc danh tính lá rút — 100% Zero-Cheat); dừng mở rộng không-lethal khi đã có anchor trên sân và `best.score < baseline + 120`.
4. **`public/js/engine/ocg_ai.js`:**
   - **Turn-1 State:** Đổi `|| netComposite >= 2000` → `|| (!unprotectedTurnOneSetup && netComposite >= 2000)`.
   - **0-Damage Battle Skip:** Helper `hasZeroDamageBattlePurpose()`; khi `battleDamageZeroed && oppCount === 0`, bỏ qua `TO_BP` và trực tiếp `direct = -Infinity` nếu không có trigger chiến đấu / setup `AA-ZEUS`.
   - **`SEGOC` Trigger & Chain-Blocking:** Mở rộng `inspectActivatedEffect(engine, card, act, isTriggerOrChain = false)` lọc bỏ mệnh đề Ignition SS1 (vd: hiệu ứng destroy của `Accesscode Talker`) khi chấm điểm `SELECT_CHAIN` / `SELECT_EFFECTYN`; cộng `+420` cho trigger có lợi không-costly và `+85` cho trigger không có response-lock để đặt làm `CL1`, bảo vệ boss response-lock (`Accesscode Talker`) ở `CL2`.
   - **`Accesscode` Link-Rating Target Fix (`pickSelectCard`):** Khi `hint === 551` trên toàn bộ mục tiêu GY của mình và lá nguồn có câu `"gains ATK equal to that monster's Link Rating"`, không phân loại `isOffensive` và chấm `linkRating * 1000 + atk` (luôn chọn `Link-3 Transcode Talker → 5300` thay vì `Link-2 Update Jammer → 4300`).
   - **Opponent-Field Gifting Guards:** Thêm `giftsMonsterToOpponent()` và `shouldAcceptOpponentFieldGift()` chặn `Salamangreat Weasel` tự tặng quái ở LP thấp / không có BP / không có payoff (`Pyro Phoenix`), chọn quái yếu nhất khi buộc phải tặng, đặt thế thủ an toàn ở `pickSelectPosition`; chặn `Gilasaurus` khi đang dẫn / có lethal / GY đối thủ có quái `>= 1800`; siết `Jizukiru Kaiju` chỉ dùng khi đối thủ thật sự cần out (boss/floodgate/miễn battle/set hoặc ATK cao).
   - **Reincarnation Link-4 & `MAIN2` Boss Preservation:** Nhận diện `Salamangreat Sanctuary` 1-card reincarnation (nhưng chặn wipe `Pyro Phoenix` lên sân trống), cấm dùng 3–4 quái Link ra bản copy của chính boss không có `Sanctuary`, cấm Link away quái `>= 2800 ATK` trong `MAIN2` trên sân trống nếu không bổ sung omni-negate đầu tiên.
   - **`Advance Draw` `MAIN1 → MAIN2` Deferral:** Hoãn spell `"Tribute 1 face-up ...; draw N"` trong `MAIN1` khi mọi quái phù hợp đều là beater `>= 2200` hoặc có battle-burn (`Sandaion 2000 burn`) để đánh trước ở Battle Phase rồi tribute sau ở `MAIN2`.

---

## 3. Ví dụ quyết định Trước và Sau Phase 3

1. **Anna Kaboom vs Ghost Gal — Turn 6 `BATTLE` dưới `Revolving Switchyard`:**
   - **Trước (P2):** Tuyên bố 3 đòn đánh trực tiếp 0 sát thương vào sân trống có trap (`Altergeist Manifestation`), kích hoạt 6+ priority windows và sinh `infiniteLoops = 1`.
   - **Sau (P3):** Bỏ qua Battle Phase 0 sát thương vô ích (`TO_EP`), giữ nguyên bàn đấu; `infiniteLoops` giảm **`1 → 0`**, tỷ lệ thắng cặp Anna vs Ghost Gal tăng **`75% (15-4-1) → 90% (18-2-0)`**.
2. **Cyberse Architect — `Accesscode Talker + Update Jammer` SEGOC OTK:**
   - **Trước (P2):** Bỏ qua cả hai trigger vì chấm cả câu Ignition có cost; `pickSelectCard` phân loại nhầm `isOffensive` nên chọn `Update Jammer` (Link-2 → `4300 ATK`) thay vì `Transcode Talker` (Link-3 → `5300 ATK`); và `getMultiAttackInfo` đọc nhầm `Update Jammer` tự đánh 2 lần.
   - **Sau (P3):** Chain-block hoàn hảo `CL1: Update Jammer` → `CL2: Accesscode Talker` (chặn đứng `Infinite Impermanence`!), chọn đúng Link-3 `Transcode Talker` (`5300 ATK`), tính đúng `5300 × 2 = 10,600` damage và OTK ngay lượt!
3. **`Salamangreat Weasel` ở 775 LP & `Pyro Phoenix` không reincarnation:**
   - **Trước (P2):** Tự tặng `Heatleo (2300 ATK)` sang sân đối thủ khi chỉ còn 775 LP; gộp 4 quái (cả `Raging Phoenix 2800`) vào `Pyro Phoenix (2800)` không hiệu ứng wipe.
   - **Sau (P3):** Từ chối kích hoạt `Weasel` khi không an toàn và bảo toàn `Raging Phoenix`; tỷ lệ thắng `Soulburner vs Z-one` tăng **`55% (11-8-1) → 70% (14-5-1)`**.
4. **`Jizukiru Kaiju` & `Gilasaurus`:**
   - **Trước (P2):** Biếu `3300 Kaiju` lên `1700 DEF Apprentice Illusion Magician` và gọi `Gilasaurus` biếu `2800/2400 Genghis` dù đã có lethal `5400 vs 5000`.
   - **Sau (P3):** Giữ `Kaiju` cho boss thực sự và bỏ qua `Gilasaurus` để đánh thẳng lethal.
5. **`Z-one` — `Sephylon (4000)` & `Advance Draw` trên `Sandaion`:**
   - **Trước (P2):** Overlay `Sephylon` thành `Super Dora (3200)` trước khi đánh; tribute `Sandaion` cho `Advance Draw` ngay ở `MAIN1` (ăn `Ash Blossom`, trống sân).
   - **Sau (P3):** Đánh trước bằng `Sephylon (4000)` và `Sandaion (2000 burn)`, chỉ overlay / rút bài ở `MAIN2`.

---

## 4. Bảng so sánh 3 Giai đoạn — Same-Seed 120 Trận (`seed = 20261230`)

| Chỉ số (6 matchup × 20 trận, đổi bên đi trước) | Phase 1 Baseline | Phase 2 | Phase 3 | P1 → P3 |
|---|---:|---:|---:|---:|
| `Wins A - Wins B - Draws` | `66 - 48 - 6` | `69 - 49 - 2` | **`76 - 43 - 1`** | **-5 hòa (-83.3%)** |
| Số lượt trung bình (`avgTurns`) | `10.18` | `10.96` | `11.65` | `+1.47` |
| Tổng quyết định (`totalDecisions`) | `16,640` | `17,495` | `18,388` | `+10.5%` |
| **Confirmed: `illegalActions`** | `0` | `0` | **`0`** | Giữ 0 |
| **Confirmed: `infiniteLoops`** | `6` | `1` | **`0`** | **`-100.0%`** |
| **Confirmed: `confirmedMissedDirectLethal`** | `0` | `0` | **`0`** | Giữ 0 |
| **Confirmed: `confirmedSelfDestruct`** | `0` | `0` | **`0`** | Giữ 0 |
| **Heuristic: `heuristicMissedOpenLethal`** | `0` | `0` | **`0`** | Giữ 0 |
| **Heuristic: `heuristicBoardDowngrade`** | `21` | `16` | **`11`** | **`-47.6%`** |
| **Heuristic: `heuristicOverextendWhenWinning`** | `3` | `1` | **`1`** | **`-66.7%`** |
| `totalSearchCalls` | `2,061` | `2,123` | **`2,085`** | `-1.8%` vs P2 |
| `avgDecisionMs` / `p95IdleMs` | `6.401 / 89.322 ms` | `6.160 / 80.449 ms` | `7.392 / 105.470 ms` | *Ghi chú 1* |
| `maxDecisionMs` / Timeouts (`decision / duel`) | `125.8 ms` (`0/0`) | `117.4 ms` (`0/0`) | `144.1 ms` (**`0/0`**) | 0 timeout |
| **`wasmCallbackDelta`** | `0` | `0` | **`0`** | **0 leak** |

> *Ghi chú 1 về thời gian:* Dù `totalSearchCalls` của Phase 3 giảm `-1.8%` so với Phase 2 (`2,123 → 2,085`), `avgSearchMs` đo được là `64.04 ms` (so với `50.01 ms` ở lượt chạy trước đó do dao động tải nền host sau khởi động lại cùng trận đấu kéo dài hơn `avgTurns 10.96 → 11.65`). Toàn bộ `18,388` quyết định vẫn nằm gọn dưới ngưỡng `250 ms` với **`0` timeout**.

### Win Rate A & Downgrade theo từng cặp (Same-Seed 120 Trận)

| Matchup | Phase 1 | Phase 2 | Phase 3 | Downgrade (P1→P2→P3) |
|---|---:|---:|---:|---:|
| Aggro vs Control (`Anna Kaboom` vs `Ghost Gal`) | `13-2-5` (65%) | `15-4-1` (75%) | **`18-2-0` (90%)** | `1 → 0 → 2` |
| Combo vs Control (`Soulburner` vs `Z-one`) | `12-7-1` (60%) | `11-8-1` (55%) | **`14-5-1` (70%)** | `11 → 5 → 4` |
| Combo vs Combo (`Cyberse Architect` vs `Revolver`) | `4-16-0` (20%) | `3-17-0` (15%) | `4-16-0` (20%) | `7 → 9 → 5` |
| Old Era vs Old Era (`Envoy of Chaos` vs `Goat`) | `16-4-0` (80%) | `16-4-0` (80%) | `16-4-0` (80%) | `0 → 0 → 0` |
| Modern Era (`Kaiser Infinity` vs `Master of Chaos`) | `9-11-0` (45%) | `10-10-0` (50%) | `8-12-0` (40%) | `1 → 1 → 0` |
| Low vs High Tier (`Dinosaur Ryuzaki` vs `Declan Akaba`) | `12-8-0` (60%) | `14-6-0` (70%) | `16-4-0` (80%) | `1 → 1 → 0` |

---

## 5. Benchmark Mở Rộng trên Seed Mới — 320 Trận (`--suite extended --seed 20270315`)

Chạy **16 cặp matchup đa dạng × 20 trận luân phiên đi trước = 320 trận** trải rộng **`MR1`**, **`MR2`**, **`MR5`**, Tier 3–6, toàn bộ 5 Boss Personalities (`Standard`, `Juggernaut`, `Sentinel`, `Virtuoso`, `Apex`), Anna Kaboom, Ghost Gal và các deck combo phức tạp.

- **Tổng hợp 320 trận (`49,638` quyết định, `441,486 ms`):**
  - `illegalActions`: **`0`** | `confirmedMissedDirectLethal`: **`0`** | `confirmedSelfDestruct`: **`0`** | `heuristicMissedOpenLethal`: **`0`**
  - `decisionTimeouts` / `duelTimeouts`: **`0 / 0`**
  - `avgDecisionMs`: **`8.370 ms`** | `p50`: **`0.060 ms`** | `p95`: **`74.363 ms`** | `p99`: **`103.580 ms`** | `max`: **`150.856 ms`**
  - `totalSearchCalls`: `6,305` (`held: 514`, `changed: 995`) | **`wasmCallbackDelta = 0`**
  - `infiniteLoops`: **`3 / 320` (0.94%)** — cả 3 đều ở cặp **`Blue-Eyes Chaos Sovereign vs Master of Chaos`** (`15/16` cặp còn lại đạt `0/300`!). **Truy vết xác nhận cả 3 đều là FALSE POSITIVE của `buildStateLoopKey`**: `Master of Chaos` cầm `Eternal Soul` (Continuous Trap free-timing trong `BATTLE`) chọn `PASS` qua các subphase `BATTLE` khác nhau (Battle Start → Battle Step → Damage Step → End Step) sau khi triệu hồi `Dark Magician` trên cùng trạng thái bàn.

| # | Matchup (Ruleset) | Kết quả (W-L-D, WR A) | avgTurns | avgDec / p95 | err (ill,loop,ml,sd) | heur (openL,down,over) |
|---:|---|---:|---:|---:|---:|---:|
| 1 | Anna vs Ghost Gal (`MR5`) | `16-4-0` (80%) | `13.30` | `6.00 / 64.72 ms` | `0, 0, 0, 0` | `0, 7, 1` |
| 2 | Anna vs Kite Tenjo (`MR5`) | `15-5-0` (75%) | `12.10` | `9.11 / 80.48 ms` | `0, 0, 0, 0` | `0, 5, 0` |
| 3 | Anna vs Kaiser Infinity (`MR5`) | `17-3-0` (85%) | `9.00` | `8.53 / 71.56 ms` | `0, 0, 0, 0` | `0, 0, 1` |
| 4 | Ghost Gal vs Cyberse Architect (`MR5`) | `11-9-0` (55%) | `7.55` | `7.19 / 69.52 ms` | `0, 0, 0, 0` | `0, 4, 1` |
| 5 | Soulburner vs Z-one (`MR5`) | `13-7-0` (65%) | `17.55` | `8.66 / 88.35 ms` | `0, 0, 0, 0` | `0, 1, 0` |
| 6 | Soulburner vs Firewall Singularity (`MR5`) | `2-18-0` (10%) | `6.50` | `13.65 / 105.74 ms` | `0, 0, 0, 0` | `0, 3, 0` |
| 7 | Cyberse Architect vs Revolver (`MR5`) | **`9-11-0` (45%)** | `7.05` | `11.13 / 80.68 ms` | `0, 0, 0, 0` | `0, 8, 0` |
| 8 | Cosmic Quasar vs Declan Akaba (`MR5`) | `12-8-0` (60%) | `11.65` | `14.55 / 101.43 ms` | `0, 0, 0, 0` | `0, 0, 0` |
| 9 | Pendulum Virtuoso vs Emperor Eclipse (`MR5`) | `0-20-0` (0%) | `7.80` | `16.38 / 85.04 ms` | `0, 0, 0, 0` | `0, 1, 0` |
| 10 | Kalin Infernity vs Akiza Rose (`MR2`) | `1-19-0` (5%) | `8.85` | `6.31 / 69.43 ms` | `0, 0, 0, 0` | `0, 0, 1` |
| 11 | Stardust Duelist vs Jack Atlas (`MR2`) | `2-18-0` (10%) | `11.90` | `8.34 / 81.58 ms` | `0, 0, 0, 0` | `0, 0, 2` |
| 12 | Astral Number Keeper vs Shark (`MR2`) | `0-20-0` (0%) | `12.60` | `8.71 / 78.46 ms` | `0, 0, 0, 0` | `0, 3, 3` |
| 13 | Blue-Eyes Sovereign vs Master of Chaos (`MR5`) | `10-7-3` (50%) | `7.85` | `5.40 / 49.30 ms` | `0, 3*, 0, 0` | `0, 6, 0` |
| 14 | Envoy of Chaos vs Goat Grandmaster (`MR1`) | `15-4-1` (75%) | `14.55` | `6.70 / 51.73 ms` | `0, 0, 0, 0` | `0, 0, 0` |
| 15 | Horus Lockdown vs Ishizu Ishtar (`MR1`) | `11-9-0` (55%) | `17.35` | `4.12 / 45.28 ms` | `0, 0, 0, 0` | `0, 0, 0` |
| 16 | Alexis Cyber Angel vs Aster Phoenix (`MR5`) | `7-13-0` (35%) | `10.85` | `5.48 / 50.11 ms` | `0, 0, 0, 0` | `0, 16, 0` |

*\* Cả 3 tín hiệu ở #13 đã truy vết và xác nhận là false positive của `buildStateLoopKey` trên chuỗi `SELECT_CHAIN` qua các subphase `BATTLE` của `Eternal Soul`.*

---

## 6. Kết quả Regression Tests (13/13 Suite PASS)

Toàn bộ 13 suite (mới + Phase 1 + Phase 2 + Engine/Boss/Era/UI Guards) đều đạt **100% PASS** với 0 assertion bị nới lỏng:

1. **`node tools/test_ai_phase3_refinements.mjs` (MỚI — 6/6 PASS, 0 WASM leaks):** 0-damage empty-board Battle skip; `Accesscode + Update Jammer` SEGOC + Chain-Block + Link-3 `5300×2` OTK; gifting guards (`Weasel`, `Jizukiru Kaiju`, `Gilasaurus`); bảo toàn `Raging Phoenix` & `Sephylon 4000`; `Advance Draw` `MAIN1 → MAIN2` sau `Sandaion 2000 burn`; Turn-1 stepping-stones `EQUAL` & `Maxx "C"` anti-overextension.
2. **`node tools/test_ai_strategic_decisions.mjs`:** 8/8 nhóm PASS.
3. **`node tools/test_ai_strategic_overhaul.mjs`:** 10/10 PASS.
4. **`node tools/test_ai_iq.mjs`:** 8/8 PASS (12/12 OTK benchmark, 0 `coreErrors`).
5. **`node tools/test_ai_routes.mjs`:** PASS.
6. **`node tools/test_ai_tactics.mjs`:** 16/16 PASS.
7. **`node tools/test_boss_profiles.mjs`:** 5/5 PASS (96/96 Boss).
8. **`node tools/test_ruleset_eras.mjs`:** 5/5 PASS (96/96 Boss AUTO Era-Sync).
9. **`node tools/test_atem_tag.mjs`:** 8/8 PASS.
10. **`node tools/test_design_system.mjs`:** 4/4 PASS (4 HTML & 68 JS files).
11. **`node tools/test_tournament_bo3_side.mjs`:** 6/6 PASS.
12. **`node tools/test_engine.mjs`:** 32/32 trận Classic + MR5 + Tests A–M PASS (0 `coreErrors`, 0 `MSG_RETRY`).
13. **`node tools/test_bosses.mjs`:** 128/128 PASS (96 Boss) + `node --check public/js/main.js` PASS.

---

## 7. Hạn chế còn lại

1. **Độ phân giải của `buildStateLoopKey` trong benchmark:** Chưa đưa `chainStep`/sub-phase Battle vào khóa trạng thái, dẫn đến 3 cảnh báo false positive ở `Master of Chaos` (`Eternal Soul`) trên 320 trận mở rộng dù không có vòng lặp thực tế nào.
2. **Tầm nhìn `forkForSearch` trong 1 Main Phase 1 (4 hành động):** Chưa mô phỏng đầy đủ chuỗi phản công nhiều lượt vì giới hạn Zero-Cheat (không biết bài trên tay/úp của đối thủ).
3. **Chênh lệch sức mạnh nội tại giữa các bộ bài gốc:** Các cặp chênh lệch cao như `Pendulum Virtuoso vs Emperor of Eclipse (0-20)`, `Astral Number Keeper vs Shark (0-20)`, `Kalin Infernity vs Akiza (1-19)`, hay `Dinosaur Ryuzaki vs Declan Akaba (16-4)` phản ánh sức mạnh/độ ổn định của bộ bài gốc (theo yêu cầu không sửa deck để làm đẹp số liệu).
4. **Heuristic `boardDowngrade` cho Ritual/Link-Climb:** Các deck như `Alexis Cyber Angel` (16 tín hiệu ở bộ 320 trận) hay `Cyberse Architect` (8 tín hiệu) thường xuyên thực hiện bước trung gian hiến tế/Link hợp lệ (`Benten`/`Idaten` → `Dakini`, `Link-2/3` → `Accesscode`).

---

## 8. Danh sách tệp thay đổi (Phase 3)

### Chỉnh sửa (AI Engine & Benchmark)
- [public/js/engine/ocg_engine.js](file:///e:/project/Testing%20shit/yugioh_wct2006_dx/public/js/engine/ocg_engine.js)
- [public/js/engine/ai_combos.js](file:///e:/project/Testing%20shit/yugioh_wct2006_dx/public/js/engine/ai_combos.js)
- [public/js/engine/ai_search.js](file:///e:/project/Testing%20shit/yugioh_wct2006_dx/public/js/engine/ai_search.js)
- [public/js/engine/ocg_ai.js](file:///e:/project/Testing%20shit/yugioh_wct2006_dx/public/js/engine/ocg_ai.js)
- [tools/benchmark_ai_duels.mjs](file:///e:/project/Testing%20shit/yugioh_wct2006_dx/tools/benchmark_ai_duels.mjs)

### Tạo mới (Regression Tests & Báo cáo)
- [tools/test_ai_phase3_refinements.mjs](file:///e:/project/Testing%20shit/yugioh_wct2006_dx/tools/test_ai_phase3_refinements.mjs)
- [docs/AI_PHASE3_REPORT.md](file:///e:/project/Testing%20shit/yugioh_wct2006_dx/docs/AI_PHASE3_REPORT.md)
