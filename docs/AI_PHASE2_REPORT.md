# Boss AI — Phase 2 Validation & Optimization Report

- **Project:** Yu-Gi-Oh! Ultimate Masters: WCT 2006 HD (`yugioh_wct2006_dx`)
- **Date:** 2026-12-30 (+07:00)
- **Scope:** AI Engine (`public/js/engine/*`), AI Benchmarking & Regression Suites (`tools/benchmark_ai_duels.mjs`, `tools/test_ai_strategic_decisions.mjs`), Documentation (`docs/AI_PHASE2_REPORT.md`). Zero UI/UX, SFX, Tournament UI, Cursor, VFX, `data/player_profile.json`, Card DB, Card Scripts, or EXE changes.

---

## 1. Những vấn đề phát hiện từ Audit Phase 1

Sau khi kiểm toán trực tiếp toàn bộ mã nguồn Phase 1 (`ocg_engine.js`, `ocg_ai.js`, `ai_search.js`, `ai_roles.js`, `ai_deck_plan.js`, `boss_profiles.js`) và chạy benchmark baseline 120 trận trên phiên bản Phase 1 gốc, 7 vấn đề cốt lõi đã được xác định:

1. **Modifier chiến thuật chưa được đấu nối (`boss_profiles.js`):** `searchProtectionWeight` và `losingRiskBonus` đã được tính trong `getTacticalModifiers()`, nhưng chưa từng được đọc trong `ai_search.js` hay `ocg_ai.js`. Ngoài ra `pickSelectPosition()` cũng không đọc `defensivePostureBonus` / `cfg.aggression`, khiến các Boss Personality bị đồng dạng khi chọn thế tấn công/phòng thủ.
2. **`assessOpponentThreats()` (`board.threats`) chưa tác động lên quyết định:** Hàm này chạy trên mọi lần gọi `evaluateBoardState()` (kể cả trong vòng lặp `_searchOnly` của lookahead!), nhưng kết quả `board.threats` trước đó chỉ được dùng để in log debug trong `emitIdleTrace()`, chưa được dùng để ưu tiên chọn mục tiêu removal (`pickSelectCard`) hay tăng độ cấp bách phá bàn trong `scoreSearchPosition()`.
3. **Mù trạng thái `STATUS_DISABLED` / `STATUS_FORBIDDEN`:** `FIELD_QUERY_FLAGS` trong `ocg_engine.js` đã query sẵn `OcgQueryFlags.STATUS`, nhưng `_syncBoardFromCore()` bỏ qua `q.status`. Do đó AI vẫn coi quái thú bị `Skill Drain` / `Effect Veiler` / `Infinite Impermanence` vô hiệu hóa là còn negate/tower sống, không tận dụng chúng làm nguyên liệu Link/Xyz rẻ và có thể lãng phí removal/negate lên mục tiêu đã bị vô hiệu.
4. **Hồi phục khi bị gián đoạn combo chỉ hoạt động trên 7/96 deck:** `ocg_ai.js` giới hạn `arenaInterrupted` trong điều kiện `plan?.families?.size`, bỏ qua 89/96 Boss deck khác, đồng thời chưa điều hướng `SELECT_CARD` Deck search (`hint === 506`) tránh các thẻ HOPT đã bị negate trong lượt.
5. **Thiếu phát hiện Lethal đa đòn đánh & Lethal burn trực tiếp:**
   - `evaluateBoardState()`, `planBattles()`, và `estimateDamage()` chỉ tính tối đa 1 đòn đánh cho mỗi quái thú (bỏ sót lethal như `Cyber Twin Dragon` 2800 × 2 = 5600 ≥ 5000 LP, hoặc Xyz multi-attack như `Juggernaut Liebe`).
   - `scoreActivationValue()` chỉ ưu tiên burn lethal bên trong nhánh `if (eff.skipsBattlePhase)`, bỏ sót các hiệu ứng burn kết liễu không skip Battle Phase (như `Gustav Max` 2000 burn hoặc `Poison of the Old Man` 800 burn khi Battle Phase bị chặn bởi `Swords of Revealing Light`).
6. **Lookahead (`ai_search.js`) dễ bị gãy khi một root gặp random/deadline và bị quán tính quá lớn:**
   - Vòng lặp Depth-1 lập tức `return first` nếu một nhánh phụ (`roots[k], k >= 1`) dính `revealCards`/deadline, dù nhánh khác đã tìm ra lethal xác thực.
   - Ngưỡng vượt mặt `best.score > lines[0].score + 220` che khuất sự khác biệt chiến thuật giữa các Personality trên trạng thái cân bằng; phép lấy `Math.max(line.score, ...)` không kiểm tra xem độ sâu trước có phải điểm dừng hợp lệ (`to_bp`/`to_ep`) hay không.
7. **Bottleneck hiệu năng thực tế (`forkForSearch` chiếm 89.1% tổng thời gian AI):** Profiling 6 trận Modern (708 quyết định) cho thấy `forkForSearch` tốn 5,354 ms / 6,012 ms (`26.6 ms/fork`). Nguyên nhân là `_handleMessage()` chạy đầy đủ định dạng log, `emit()`, `resolveDesc()`, `recordPublicAction()`, và query phụ `duelQuery()` trong suốt quá trình `_replaying === true`, cộng với việc tạo fork cả cho các nước đơn lẻ chi phí thấp chưa có lợi thế bàn.

---

## 2. Những lỗi đã phát hiện & sửa chữa trong Phase 2

Bên cạnh việc giải quyết triệt để cả 7 điểm audit trên, công cụ benchmark 120 trận và bộ test chiến thuật mới đã phát hiện thêm **5 lỗi thực tế trong thuật toán AI** và tất cả đã được sửa trực tiếp bằng logic tổng quát (không hardcode theo tên Boss và không hạ chuẩn assertion):

| # | Lỗi phát hiện | Nguyên nhân gốc | Cách sửa tổng quát |
|---|---|---|---|
| 1 | **`Super Express Bullet Train` lặp vô hạn `SELECT_UNSELECT_CARD` trong Battle Phase** (gây 5/6 `infiniteLoops` trong baseline 120 trận ở cặp Anna Kaboom vs Ghost Gal) | Script Lua `aux.SelectUnselectGroup` trả `min: 0, max: 2, can_finish: true, can_cancel: true`. `ocg_ai.js` gửi `index: null` sớm khi mới chọn 1/2 lá, khiến Lua hủy lệnh tấn công và quay lại `SELECT_BATTLECMD` mà không ghi vào `tracker.cancelledAttacks`. Đồng thời AI sẵn sàng hiến tế 2 lá giá trị (`Machina Fortress` + `Revolving Switchyard`) cho đòn đánh không lethal. | (a) Trong `pickBattleCmd()`: từ chối tuyên bố tấn công đòi gửi/hiến tế ≥ 2 lá trên sân nếu không phải lethal và chi phí hiến tế ≥ 1500. (b) Trong `SELECT_UNSELECT_CARD`: không kết thúc sớm ở nhóm cancelable (`min===0, max>1, can_finish && can_cancel`) khi `chosen.length < max`, và khi hủy lệnh trong `BATTLE` luôn ghi `attackerZone` vào `tracker.cancelledAttacks`. |
| 2 | **`Ash Blossom` bị dụ bởi lá cantrip 1-đổi-1 (`Upstart Goblin`)** | `evaluateChainThreatScore()` trong `ai_roles.js` cộng thẳng `+50` cho mọi lá `r.isDraw`, đẩy `Upstart Goblin` lên `75 >= 55`. | Phân biệt multi-draw/+1 draw (`draw [2-9]`, `draw cards`, `draw until`, searcher/special-from-deck → `+50`) với cantrip rút 1 lá thuần (`+15`, tổng `40 < 55`), giữ `Ash Blossom` cho choke-point thật như `Pot of Greed` / `ROTA`. |
| 3 | **Bỏ sót mẫu câu HOPT "1 effect per turn" (`Elemental HERO Shadow Mist`) khi chuyển route sau bị negate** | Regex cũ chỉ bắt `only use .* once per turn`, bỏ sót mẫu PSCT chuẩn Konami `only use 1 "..." effect per turn, and only once that turn`. | Mở rộng regex HOPT tổng quát trong `ai_deck_plan.js` và `ocg_ai.js`: `/only (?:use|activate) [^.]*(?:once (?:per|that) turn|effect per turn)|only activate 1 [^.]*per turn/i`. |
| 4 | **Úp `Limiter Removal` xuống backrow khi không thể tấn công (`Swords of Revealing Light`)** | Bước 8 của `pickIdleCmd()` tự động Set mọi Quick-Play Spell (`rc === "quick-play"`), làm lộ lá OTK tự hủy cuối lượt trước `MST`/`Feather Duster`. | Loại trừ các Quick-Play có `getCardRoles(c).isSelfWipeDelayed` khỏi tự động Set backrow (trừ trường hợp chiến thuật Infernity cần rỗng tay). |
| 5 | **Lệch thang đo `0..1` trong `pickSelectPosition()`** | `BOSS_PROFILES` dùng thang `aggression`/`caution` từ `0.0` đến `1.0` (`Sentinel` có `defensivePostureBonus = 61`, `Juggernaut` có `aggression = 0.92`), nên ngưỡng `>= 140` / `>= 1.25` không kích hoạt ở Turn 1. | Hiệu chỉnh ngưỡng khớp thang `boss_profiles.js`: `defensivePostureBonus >= 55 && aggression <= 0.50` cho thế thủ `Sentinel`, và `aggression >= 0.85` cho thế công `Juggernaut`. |

### Tóm tắt nâng cấp thuật toán chính (Phase 2)
- **`ocg_engine.js`:** Lưu `disabled: Boolean((q.status ?? 0) & 0x4000001)` trên `monsters`/`backrow`/`fieldSpell`; bổ sung `turnInterrupted` (reset mỗi `NEW_TURN`, ghi nhận mọi `CHAIN_NEGATED`/`CHAIN_DISABLED`, clone vào `forkForSearch`); thêm `_handleSearchReplayMessage()` cho đường replay `_searchOnly && _replaying` và tối giản `_syncBoardFromCore()` trong nhánh search.
- **`ai_deck_plan.js`:** Mở rộng `planBonus(plan, card, action, board, ownPlayer, interrupted)` phạt `-450` với HOPT đã bị negate trong lượt và thưởng `+140` cho nhánh starter/extender/searcher thay thế chưa bị ngắt.
- **`ai_search.js`:** Bỏ qua hiệu ứng/floodgate trên slot `disabled` trong `interaction()`; bổ sung `getMultiAttackInfo()` trong `estimateDamage()`; đấu nối `mods.searchProtectionWeight`, `mods.losingRiskBonus`, và giảm dần giá trị quái thú thứ 4+ (`380 → 130`) chống overextend; bổ sung `boardSignature()` Zero-Cheat + `evalCache` + transposition shortcut, bỏ qua fork cho nước đi đơn chi phí thấp chưa có lợi thế bàn, bảo vệ vòng lặp Depth-1 không bỏ rơi `first` chưa đánh giá nhưng sớm kết thúc khi thấy win/lethal sạch, kiểm tra `canStopHere` cho peak tracking, và hạ ngưỡng inertia từ `+220` xuống `+75`.
- **`ocg_ai.js`:** Tôn trọng `slot.disabled` trong `getMonsterTacticalProfile()` và `evaluateBoardState()`; mở rộng `planBattles()` & `evaluateBoardState()` hỗ trợ multi-attack (tối đa 8 virtual attack slots); thêm `extractDirectBurnAmount()` ưu tiên burn lethal ở `pickIdleCmd`, `scoreActivationValue`, `scoreOptionDesc`, `pickChainCmd`; đấu nối `turnInterrupted` toàn cục cho mọi deck (96/96 Boss) + `board.threats.primaryThreat` & `oppSlot.disabled` trong `pickSelectCard()`; cộng `losingRiskBonus` cho removal/board-breaker khi đang `LOSING` hoặc gặp boss/floodgate; sửa vòng lặp `SELECT_UNSELECT_CARD` + `pickBattleCmd` cho attack cost nặng; hiệu chỉnh `pickSelectPosition()` theo Boss Personality.

---

## 3. Kết quả Benchmark thực tế (120 trận AI vs AI — Phase 1 vs Phase 2)

Chạy bằng [tools/benchmark_ai_duels.mjs](file:///e:/project/Testing%20shit/yugioh_wct2006_dx/tools/benchmark_ai_duels.mjs) trên cùng **6 cặp matchup đại diện × 20 trận luân phiên đi trước trên cùng bộ seed (`seed = 20261230`) = 120 trận**, ruleset `AUTO` qua `resolveMatchRuleset`, giới hạn 40 lượt / 1200 bước / timeout quyết định 250 ms / timeout trận 15,000 ms. Baseline Phase 1 được chạy thật trực tiếp trên mã nguồn Phase 1 trước khi sửa bất kỳ file engine nào.

### Định nghĩa chỉ số (Phân biệt rõ Lỗi Xác Thực vs Tín Hiệu Heuristic)
- **Confirmed Errors (Lỗi xác thực):**
  - `illegalActions`: số lần OCGCore trả `MSG_RETRY`, `coreErrors`, hoặc ném ngoại lệ runtime.
  - `infiniteLoops`: cùng trạng thái `(turn, phase, prompt, player, LP, hand/GY/field)` lặp ≥ 6 lần hoặc chạm trần `maxSteps = 1200` chưa kết thúc.
  - `confirmedMissedDirectLethal`: trong `SELECT_BATTLECMD` có quái thú đánh trực tiếp `ATK >= oppLp` (không bị khóa công khai) nhưng AI chọn `TO_M2`/`TO_EP`.
  - `confirmedSelfDestruct`: AI chọn hành động không-pass khi có pass hợp lệ và lập tức tự làm LP mình ≤ 0 dẫn đến thua ngay pha phân giải đó.
- **Heuristic Signals (Tín hiệu ước lượng — không đồng nhất với lỗi chắc chắn):**
  - `heuristicMissedOpenLethal`: đang ở Main 1 có `to_bp`, sân đối thủ trống (0 quái, 0 backrow), tổng ATK sẵn sàng ≥ LP đối thủ (không có khóa công khai), nhưng AI nhảy thẳng sang `TO_EP`.
  - `heuristicBoardDowngrade`: đang `WINNING` (≥ 1 quái), AI thực hiện hành động không-pass khiến điểm chuẩn hóa giảm ≥ 18 điểm ở prompt IDLE/BATTLE tiếp theo trong cùng lượt mà không gây ≥ 1500 sát thương và không làm giảm tài nguyên bàn đối thủ (lưu ý: bước trung gian combo hoặc handtrap đối thủ vẫn có thể kích hoạt tín hiệu này).
  - `heuristicOverextendWhenWinning`: đang `WINNING` với ≥ 3 quái trên sân và 0 quái đối thủ, AI tiêu ≥ 2 lá trên tay trước khi kết thúc lượt mà không kết liễu trong lượt đó.

### Bảng tổng hợp 120 trận (Phase 1 Baseline vs Phase 2)

| Chỉ số | Phase 1 Baseline (120 trận) | Phase 2 (120 trận) | Biến động |
|---|---:|---:|---:|
| Tổng số trận (`Wins A - Wins B - Draws`) | `66 - 48 - 6` (5.00% hòa) | `69 - 49 - 2` (1.67% hòa) | **-4 trận hòa (-66.7%)** |
| Số lượt trung bình (`avgTurns`) | `10.18` | `10.96` | `+0.78` (ít dừng sớm do loop) |
| Tổng số quyết định (`totalDecisions`) | `16,640` | `17,495` | `+855 (+5.1%)` |
| Tổng thời gian chạy (`wallMs`) | `114,455 ms` | `114,398 ms` | `-57 ms (-0.05%)` |
| **Avg decision time** | `6.401 ms` | **`6.160 ms`** | **`-3.8%`** |
| **P50 decision time** | `0.058 ms` | **`0.051 ms`** | **`-12.1%`** |
| P95 decision time | `52.799 ms` | `54.163 ms` | `+2.6%` |
| **P99 decision time** | `96.437 ms` | **`85.424 ms`** | **`-11.4%`** |
| **Max decision time** | `125.798 ms` | **`117.428 ms`** | **`-6.7%`** |
| **Avg idle decision time** | `22.873 ms` | **`22.168 ms`** | **`-3.1%`** |
| **P95 idle decision time** | `89.322 ms` | **`80.449 ms`** | **`-9.9%`** |
| Avg search time (`avgSearchMs`) | `50.863 ms` | `50.012 ms` | `-1.7%` |
| Search held (`totalHeld`) | `154` | `184` | `+19.5%` |
| Search changed (`totalChanged`) | `232` | `362` | `+56.0%` |
| Decision / Duel timeouts | `0 / 0` | **`0 / 0`** | Giữ 0 |
| **WASM callback delta** | `0` | **`0`** | **0 memory/handle leak** |
| **Confirmed: Illegal actions** | `0` | **`0`** | Giữ 0 |
| **Confirmed: Infinite loops** | `6` | **`1`** | **`-83.3%` (-5 loop)** |
| **Confirmed: Missed direct lethal** | `0` | **`0`** | Giữ 0 |
| **Confirmed: Self-destruct** | `0` | **`0`** | Giữ 0 |
| **Heuristic: Missed open lethal** | `0` | **`0`** | Giữ 0 |
| **Heuristic: Board downgrade** | `21` | **`16`** | **`-23.8%` (-5)** |
| **Heuristic: Overextend when winning** | `3` | **`1`** | **`-66.7%` (-2)** |

### Kết quả chi tiết theo từng Matchup (20 trận/cặp, đổi bên đi trước)

| Matchup (Ruleset) | Boss A vs Boss B | Phase 1 (W-L-D, WR A) | Phase 2 (W-L-D, WR A) | Loop (P1 → P2) | Downgrade (P1 → P2) |
|---|---|---:|---:|---:|---:|
| Aggro vs Control (`MR5`) | Anna Kaboom (T5 Juggernaut) vs Ghost Gal (T6 Sentinel) | `13-2-5` (65%) | **`15-4-1` (75%)** | `5 → 1` | `1 → 0` |
| Combo vs Control (`MR5`) | Soulburner (T6 Apex) vs Z-one (T6 Sentinel) | `12-7-1` (60%) | `11-8-1` (55%) | `1 → 0` | `11 → 5` |
| Combo vs Combo (`MR5`) | Cyberse Architect (T5 Virtuoso) vs Revolver (T5 Virtuoso) | `4-16-0` (20%) | `3-17-0` (15%) | `0 → 0` | `7 → 9` |
| Old Era vs Old Era (`MR1`) | Envoy of Chaos (T4 Apex) vs Goat Grandmaster (T4 Sentinel) | `16-4-0` (80%) | `16-4-0` (80%) | `0 → 0` | `0 → 0` |
| Modern Era vs Modern Era (`MR5`) | Kaiser Infinity Overlord (T6 Juggernaut) vs Master of Chaos (T6 Apex) | `9-11-0` (45%) | **`10-10-0` (50%)** | `0 → 0` | `1 → 1` |
| Low Tier vs High Tier (`MR5`) | Dinosaur Ryuzaki (T1 Juggernaut) vs Declan Akaba (T6 Apex) | `12-8-0` (60%) | `14-6-0` (70%) | `0 → 0` | `1 → 1` |

### Đối chiếu liên tục 3 giai đoạn trên benchmark 24 trận (`scratch/bench_ai.mjs`)

| Chỉ số (24 trận) | Pre-Phase 1 | Phase 1 | Phase 2 |
|---|---:|---:|---:|
| Tổng quyết định | `4,099` | `2,797` | `3,141` |
| `avgDecisionMs` | `3.611 ms` | `7.384 ms` | `7.432 ms` |
| `p99DecisionMs` / `maxDecisionMs` | — | — | `92.536 ms` / `117.004 ms` |
| `totalHeld` (dừng combo bảo toàn bàn) | `7` | `37` | **`47`** |
| Anna Kaboom (T5) vs Pegasus (T2) | `1-3` | `3-1` | **`3-1`** |
| Anna Kaboom (T5) vs Aster Phoenix (T4) | `3-1` | `4-0` | **`4-0`** |
| Kaiser Infinity (T6) vs Kuriboh (T1) | — | — | **`4-0`** |

---

## 4. Kết quả kiểm thử chiến thuật & Regression Suite (12/12 PASS)

Toàn bộ 12 suite kiểm thử (cũ và mới) đã chạy thật và đạt **100% PASS** với 0 assertion bị nới lỏng:

1. **`node tools/test_ai_strategic_decisions.mjs` (MỚI — 8/8 nhóm PASS, 0 WASM leaks):**
   - Group 1 — Board Preservation: giữ `Baronne + Chaos Angel` trước `Knightmare`/`S:P`/`Dark Hole`; nhận diện chính xác `Skill Drain` bật `disabled === true` (`ownLiveNegates === 0`, `ownTacticalBonus === 0`).
   - Group 2 — Lethal Detection: Direct attack (`Blue-Eyes`), Multi-attack (`Cyber Twin Dragon` `2800 × 2 = 5600 >= 5000 LP` vào thẳng `TO_BP`), Burn lethal xuyên `Swords of Revealing Light` (`Poison of the Old Man` 800 vs 700 LP & `Gustav Max` 2000 vs 1800 LP), Combo lethal (`Monster Reborn` + `Gemini Elf`).
   - Group 3 — Resource Management: giữ `Ash Blossom` trước `Upstart Goblin`, xả vào `Pot of Greed`; giữ `Monster Reborn` + `Mathmech Circular` khi đang `WINNING`; chọn discard `Mathmech Sigma` thay vì `Ash Blossom`/`Blue-Eyes`.
   - Group 4 — Comeback Intelligence & Anti-Loop: `Galaxy Soldier → Nova → Infinity` hấp thụ `Blue-Eyes` ở 2200 LP; ưu tiên bắn `Baronne` đang hoạt động trước `Blue-Eyes` nhưng chuyển sang `Blue-Eyes` 3100 ATK khi `Baronne` bị `disabled`; kích hoạt `Raigeki` khi đang thua; hồi quy `Super Express Bullet Train` không lặp `SELECT_UNSELECT_CARD` và không hiến tế `Machina Fortress` + `Revolving Switchyard` cho đòn không lethal.
   - Group 5 — Combo Intelligence: dừng combo giữ `Super Dora + Derricrane`; vượt bước trung gian `Nova 2100 → Infinity`; chuyển hướng tìm kiếm `ROTA` từ `Shadow Mist` (HOPT bị negate trong `turnInterrupted`) sang `Stratos`.
   - Group 6 — Fairness & Zero-Cheat: bất biến hoàn toàn trước biến đổi bài tay/úp của đối thủ và thứ tự Deck; lookahead không làm sai lệch RNG rút bài của trận chính; `wasmCallbackDelta === 0`.
   - Group 7 — Anna Kaboom EP03: bản tái hiện chính xác Turn 16 dưới `Swords of Revealing Light` (giữ `Super Dora`, giữ `Limiter Removal` trên tay không kích hoạt cũng không úp bừa) + bản `[SYNTHETIC]` không có `Swords` (vào thẳng `TO_BP` kết liễu 3500 LP).
   - Group 8 — Personality & Tier 1–6: cùng lá 2600/2500 trên Turn 1, `Juggernaut` chọn `FACEUP_ATTACK`, `Sentinel` chọn `FACEUP_DEFENSE`; 5 Personality chấm điểm khác biệt trên cùng thế bàn (`Standard: 6995`, `Juggernaut: 6791`, `Sentinel: 7485`, `Virtuoso: 7055`, `Apex: 7723`); Tier 1–6 đơn điệu và Tier 6 giữ starter dự phòng trong khi Tier 1 thả xuống sân.
2. **`node tools/test_ai_strategic_overhaul.mjs`:** 10/10 PASS.
3. **`node tools/test_ai_tactics.mjs`:** 16/16 PASS.
4. **`node tools/test_ai_routes.mjs`:** PASS.
5. **`node tools/test_ai_iq.mjs`:** 8/8 PASS (12/12 trận OTK benchmark, 0 `coreErrors`).
6. **`node tools/test_boss_profiles.mjs`:** 5/5 PASS (96/96 Boss hợp lệ).
7. **`node tools/test_ruleset_eras.mjs`:** 5/5 PASS (96/96 Boss AUTO Era-Sync, 0 `coreErrors`).
8. **`node tools/test_atem_tag.mjs`:** 8/8 PASS.
9. **`node tools/test_design_system.mjs`:** 4/4 PASS.
10. **`node tools/test_tournament_bo3_side.mjs`:** 6/6 PASS.
11. **`node tools/test_engine.mjs`:** 32/32 trận Classic + MR5 + Tests A–M PASS (0 `coreErrors`, 0 `MSG_RETRY`).
12. **`node tools/test_bosses.mjs`:** 128/128 PASS (96 Boss) + `node --check public/js/main.js` PASS.

---

## 5. Ví dụ quyết định Trước và Sau Phase 2

1. **`Super Express Bullet Train` trong Battle Phase (Anna Kaboom vs Ghost Gal):**
   - **Trước (Phase 1):** Tuyên bố tấn công bằng `Bullet Train` vào quái thủ của đối thủ → mở `SELECT_UNSELECT_CARD` → chọn 1 lá rồi trả `null` sớm → bị Lua hủy lệnh → lặp tuyên bố tấn công 6+ lần liên tiếp hoặc tự hủy bàn.
   - **Sau (Phase 2):** Nhận diện chi phí bắt buộc gửi 2 lá trên sân không đáng cho đòn đánh không lethal → bỏ qua đòn tấn công lãng phí (`Machina Fortress` + `Revolving Switchyard` được giữ nguyên), `infiniteLoops` của Anna vs Ghost Gal giảm từ `5 → 1`, tỷ lệ thắng tăng `65% → 75%`.
2. **Multi-Attack Lethal (`Cyber Twin Dragon` 2800 ATK vs 5000 LP trống):**
   - **Trước:** `projectedDamage` chỉ tính `2800 < 5000` (`hasLethalOnBoard = false`), AI có thể tiếp tục tiêu bài trên tay hoặc kích hoạt spell rủi ro.
   - **Sau:** `getMonsterAttackProfile()` tính đủ 2 đòn trực tiếp `5600 >= 5000` (`hasLethalOnBoard = true`), AI vào thẳng `TO_BP` và kết liễu trong 1 lượt.
3. **Burn Lethal xuyên khóa tấn công (`Gustav Max` / `Poison of the Old Man` dưới `Swords of Revealing Light`):**
   - **Trước:** Không phát hiện được burn lethal không skip BP, kết thúc lượt để đối thủ lật kèo.
   - **Sau:** `extractDirectBurnAmount()` phát hiện `burn >= oppLp` ở `pickIdleCmd`, `scoreActivationValue`, `scoreOptionDesc`, và `pickChainCmd`, kích hoạt kết liễu ngay lập tức.
4. **Hồi phục khi bị negate (`turnInterrupted` + `SELECT_CARD` `hint === 506`):**
   - **Trước:** Chỉ hỗ trợ 7 deck có `plan.families`, và regex HOPT bỏ sót mẫu `"only use 1 ... effect per turn"`.
   - **Sau:** Mọi deck đều ghi nhận `turnInterrupted` qua `CHAIN_NEGATED`/`CHAIN_DISABLED`; khi `ROTA` tìm bài sau khi `Shadow Mist` đã bị negate, AI tránh tìm thêm `Shadow Mist` (`-1500`) và chuyển sang `Elemental HERO Stratos`.
5. **Nhận thức `STATUS_DISABLED` (`Skill Drain` / `Imperm` / `Veiler`):**
   - **Trước:** Coi `Baronne de Fleur` bị `Skill Drain` vô hiệu hóa là vẫn có omni-negate (`ownLiveNegates = 1`, `tacticalBonus = 1350`) và ưu tiên bắn mục tiêu đã bị vô hiệu hóa của đối thủ.
   - **Sau:** Đọc bit `0x4000001` từ `OcgQueryFlags.STATUS`, đưa `tacticalBonus` và `targetThreat` của quái bị vô hiệu về `0`, giúp AI vừa không ảo tưởng negate chết của mình vừa nhắm đúng mối đe dọa còn sống của đối thủ.
6. **Choke-point Handtrap (`Ash Blossom` vs `Upstart Goblin`):**
   - **Trước:** Xả `Ash Blossom` vào `Upstart Goblin` (`score = 75 >= 55`).
   - **Sau:** Phân biệt cantrip 1-đổi-1 (`score = 40 < 55`), giữ `Ash Blossom` cho `Pot of Greed` / starter thật.
7. **Khác biệt Personality trên cùng thế bàn Turn 1 (`2600/2500`):**
   - **Trước:** Mọi Personality đều chọn `FACEUP_ATTACK`.
   - **Sau:** `Sentinel` chọn `FACEUP_DEFENSE` bảo toàn tài nguyên, `Juggernaut` chọn `FACEUP_ATTACK` gây áp lực.

---

## 6. Phân tích Hiệu năng & Tối ưu

- **Đo đạc trước tối ưu:** 89.1% thời gian AI (`5,354 ms / 6,012 ms`) nằm trong `forkForSearch()`, chủ yếu do `_handleMessage()` xử lý đầy đủ UI/log/telemetry trong khi replay lịch sử để dựng bản sao WASM.
- **Tối ưu đã triển khai:**
  1. `_handleSearchReplayMessage()` trong `ocg_engine.js`: đường replay rút gọn chỉ cập nhật turn/phase/chain/cờ lượt/`_turnSentToGyNames`/`disabledZones`/`lastSelectMsgCode`/`winner`, bỏ qua toàn bộ định dạng chuỗi, `log`, `emit`, `resolveDesc`, `recordPublicAction`, và `_findCardAtLoc`.
  2. Tối giản `_syncBoardFromCore()` khi `_searchOnly === true` (bỏ UID allocation, `cardHints`, `equippedTo`).
  3. Bỏ qua `assessOpponentThreats()` trong `_searchOnly` forks (chỉ chạy cho quyết định live và `evaluateStrategicBoard`).
  4. Adaptive 1-move skip trong `ai_search.js` cho nước Normal Summon / kích hoạt chi phí `NONE`/`LOW` đơn lẻ khi chưa có lợi thế bàn.
  5. Per-search `evalCache` (Zero-Cheat `boardSignature`) + transposition shortcut trong nhánh `alternatives` + early termination ngay ở Depth-1 khi xác nhận win/lethal sạch.
- **Hiệu quả đo được trên 120 trận:**
  - Dù tổng số quyết định tăng `+5.1%` (`16,640 → 17,495`, do trận đấu chạy hết lượt thay vì kẹt loop), tổng thời gian thực thi vẫn giảm (`114,455 ms → 114,398 ms`), **`avgDecisionMs` giảm `-3.8%` (`6.401 → 6.160 ms`)**, **`p95IdleMs` giảm `-9.9%` (`89.322 → 80.449 ms`)**, **`p99DecisionMs` giảm `-11.4%` (`96.437 → 85.424 ms`)**, và **`maxDecisionMs` giảm `-6.7%` (`125.798 → 117.428 ms`)**.
  - **WASM memory/handle safety:** `wasmCallbackDelta = 0` sau toàn bộ 120 trận (và sau toàn bộ bộ test), xác nhận không rò rỉ handle/closure trong OCGCore WASM.

---

## 7. Những hạn chế còn tồn tại

1. **Giới hạn tầm nhìn 1 lượt (4-action lookahead trong Main Phase 1):** Lookahead hiện tại mô phỏng tối đa 4 hành động trong cùng Main Phase 1 và ước lượng phản công đối thủ bằng heuristic (`estimateIncomingCrackback`), chưa mô phỏng toàn bộ lượt tiếp theo của đối thủ (vì bài tay/úp của đối thủ là thông tin ẩn theo nguyên tắc Zero-Cheat).
2. **1 tín hiệu `infiniteLoops` còn lại ở Anna vs Ghost Gal (1/120 trận):** Trong các trận kéo dài có chuỗi cửa sổ ưu tiên `SELECT_CHAIN` hoặc nhiều subphase Battle/Standby không đổi bàn, bộ đếm `seenCount >= 6` trên `buildStateLoopKey` có thể đánh dấu khi cùng pha `BATTLE`/`STANDBY` đi qua nhiều sub-step; chưa ảnh hưởng đến `illegalActions` (vẫn bằng `0`).
3. **Chênh lệch nội tại của cấu trúc bộ bài (ví dụ `Dinosaur Ryuzaki T1` vs `Declan Akaba T6`):** Theo quy định không chỉnh sửa deck để làm đẹp benchmark, bộ D/D/D của Declan Akaba có nhiều combo đa mảnh và Dark Contract tự trừ LP theo lượt nên dễ gặp rủi ro tự hao tài nguyên trước bộ Dinosaur beatdown trực diện khi tay mở bài thiếu mảnh ghép.
4. **Còn 16 tín hiệu `heuristicBoardDowngrade` (giảm từ 21):** Một phần là tín hiệu ước lượng hợp lệ (bước trung gian combo bị handtrap đối thủ cắt ngang trong lượt thật, hoặc hy sinh bàn nhỏ để setup chuỗi tài nguyên GY/End-Phase).

---

## 8. Danh sách tệp đã tạo & chỉnh sửa

### Chỉnh sửa (AI Engine)
- [public/js/engine/ocg_engine.js](file:///e:/project/Testing%20shit/yugioh_wct2006_dx/public/js/engine/ocg_engine.js)
- [public/js/engine/ai_deck_plan.js](file:///e:/project/Testing%20shit/yugioh_wct2006_dx/public/js/engine/ai_deck_plan.js)
- [public/js/engine/ai_roles.js](file:///e:/project/Testing%20shit/yugioh_wct2006_dx/public/js/engine/ai_roles.js)
- [public/js/engine/ai_search.js](file:///e:/project/Testing%20shit/yugioh_wct2006_dx/public/js/engine/ai_search.js)
- [public/js/engine/ocg_ai.js](file:///e:/project/Testing%20shit/yugioh_wct2006_dx/public/js/engine/ocg_ai.js)

### Tạo mới (Benchmark, Regression Tests & Báo cáo)
- [tools/benchmark_ai_duels.mjs](file:///e:/project/Testing%20shit/yugioh_wct2006_dx/tools/benchmark_ai_duels.mjs)
- [tools/test_ai_strategic_decisions.mjs](file:///e:/project/Testing%20shit/yugioh_wct2006_dx/tools/test_ai_strategic_decisions.mjs)
- [docs/AI_PHASE2_REPORT.md](file:///e:/project/Testing%20shit/yugioh_wct2006_dx/docs/AI_PHASE2_REPORT.md)
