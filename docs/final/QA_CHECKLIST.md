# Kiểm tra trước khi chốt từng màn

Chỉ đánh dấu sau khi thực hiện. Đây là các bài thử cho giao diện tương lai.

## Mỗi phiên

- [ ] Dùng hồ sơ thử tách biệt, không ghi đè data/player_profile.json. Không stage banlist, update_meta, cache hoặc tệp build.
- [ ] So cùng trạng thái ở 1120×720, 1600×940 và 1920×1080. Kiểm tra Windows scale 125%, offline và reduced motion khi có thể.
- [ ] Không cắt chữ, tràn khung, nhảy bố cục khi font tải xong. Mục tiêu tương phản cho chữ nhỏ 4,5:1. Focus rõ bằng bàn phím.
- [ ] Thử hover, click, disabled, ESC khi có và không có modal. Đóng modal trả focus. Quay lại đúng màn.
- [ ] Chạy `node --check public/js/main.js`, kiểm tra cú pháp module thay đổi, `node tools/test_design_system.mjs` và `git diff --check`.
- [ ] Ghi lại ảnh, độ phân giải, lỗi console, kết quả test và phần chưa thử. So thời gian mở, frame time khi đứng yên và bộ nhớ sau 5 lần vào/ra với bản gốc.

## Theo tính năng

| Khu vực | Thử thủ công | Test trong tools, chạy bằng node |
|---|---|---|
| Hub | 7 đường đi, mute, fullscreen, đổi deck, DP lớn, tên dài, ảnh bìa thiếu | test_design_system.mjs |
| Settings | Sân đổi ngay, nhạc và SFX độc lập, lưu sau mở lại | test_arena_themes.mjs, test_direct_sfx.mjs, test_duel_sfx.mjs |
| Campaign và Auto Arena | Chọn boss, luật AUTO, quan sát AI, quay lại | test_boss_profiles.mjs, test_ruleset_eras.mjs, test_arena_boss_match.mjs |
| Deck, Gallery, Shop | Lọc, lật trang, foil, mua đủ/thiếu DP, đóng popup | test_deck_codes.mjs |
| Tournament | Nhánh giải, coin toss, side, trở về giải | test_tournament_bo3_side.mjs |
| Duel | Prompt, chain, reveal, vùng bấm khi đổi cỡ, cấm lộ bài, TAG | test_atem_tag.mjs, test_engine.mjs, test_bosses.mjs |

## Trước phát hành

- [ ] Chạy đủ lệnh trong AGENTS.md kể cả Python và AI. Test logic không thay thế thử UI trên WebView2.
- [ ] Kiểm tra đóng gói có passcode_aliases.json, ocg_scripts.zip, database và ảnh. Không dựa vào Git clone để có đủ cache.
- [ ] Thử bản giải nén mới, xác minh không có save cá nhân, thử offline và đối chiếu checksum. Không ghi đè EXE DevKit.
