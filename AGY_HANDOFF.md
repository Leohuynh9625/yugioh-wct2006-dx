# Bàn giao AGY — Yu-Gi-Oh! DX Arena

Mở trực tiếp thư mục E:\Games\YUGIOH DX. Trao đổi bằng tiếng Việt. Đọc AGENTS.md, DESIGN.md và public/assets/arenas/README.md. Thay đổi đang nằm trong workspace, có cả file chưa được Git theo dõi và sửa đổi khác của người dùng. Không reset, clean hay ghi đè thay đổi sẵn có. Không ghi đè hoặc xóa data/player_profile.json. Không build đè EXE. F5 cho frontend, khởi động lại game nếu đổi server.py.

## Tiếp tục từ đây

1. Kiểm tra Settings → Duel Arena và sân Glitch sau khi chuyển sang hệ thống dùng chung. Người dùng đã duyệt hình ảnh Glitch trước đợt chuyển đổi này. Chưa xác nhận giao diện thực tế sau chuyển đổi, chưa đo FPS. Kiểm tra 4 chế độ, Card Detail, quạt bài, chuyển trận và trở lại sân thường. Dùng hồ sơ thử riêng nếu cần ghi dữ liệu khi test.
2. Shadow Fortress là đề xuất tiếp theo, chưa chốt boss. Ảnh tham khảo đã lưu trong Flow-Arena-Kit/shadow-reference.png. Nếu tiếp tục hướng này, đề xuất boss cụ thể từ public/js/data/presets.js rồi chuẩn bị prompt tiếng Anh cho Flow, bắt đầu bằng nền tĩnh 16:9. Phong cách lâu đài Gothic, tượng Gargoyle, pha lê tím, sương mù, trung tâm thoáng tối. Không vẽ sẵn bàn, HUD, chữ, nhân vật hoặc bài vào nền.
3. Người dùng muốn tự gen artwork bằng Google Flow để tiết kiệm quota. Gửi từng prompt riêng dễ copy, x1, xem kết quả trước khi gen lớp kế tiếp. AGY tích hợp file người dùng gửi. Dùng Flow-Arena-Kit/01…03 làm khuôn khung avatar, viền, mặt bàn. prompts.txt hiện mô tả Glitch, cần đổi phong cách. Video tùy chọn, camera cố định, tắt tiếng, kiểm tra điểm nối. Không cần gen tất cả boss.

## Những gì đang chạy

- public/js/ui/arena_theme.js quản lý ARENA_PACKS, chọn theo ID boss và vòng đời video. Chỉ cpu_t6_glitch_phantom có pack thật. 95 boss còn lại và Puzzle dùng sân gốc. AI vs AI theo AI 2.
- public/js/main.js lưu settings.arenaMode qua cơ chế sẵn có. AUTO mặc định theo boss và giảm chuyển động, STATIC bỏ video, ANIMATED ưu tiên video, CLASSIC dùng sân gốc.
- public/js/ui/board_ui.js gắn theme, public/css/styles.css quản lý khung và nền. public/js/ui/three_arena.js gắn texture mặt bàn, viền 3D và màu hai bên. server.py hỗ trợ MP4 và Range.
- public/assets/arenas/glitch/ chứa bộ mẫu. Video 1080p upscale từ 720p, 24 fps, 7 giây. Khung JPG nền xanh dùng portrait-mask.svg, viền JPG dùng frameInset theo ảnh thực tế. Không sao chép nguyên tọa độ mask Glitch sang ảnh mới. Ưu tiên PNG trong suốt khi có. Không thêm kim cương trên đỉnh chân dung Glitch. Giữ vai áo mờ mềm và 2 cạnh khung xuống sau bàn.
- Giữ board lơ lửng, camera, hitbox, ô bài, hiệu ứng, luật, AI và HUD. Card Detail luôn ưu tiên hơn cảnh. Không tạo board riêng cho từng boss.

## Kiểm tra đã qua ở lần bàn giao

- node tools/test_arena_themes.mjs — chọn pack, mô phỏng video, thiếu asset và so sánh ô tương tác giữa các sân.
- node tools/test_design_system.mjs
- node tools/test_ruleset_eras.mjs — 96/96 boss qua kiểm tra tự động.
- node --check cho main.js, board_ui.js, three_arena.js và arena_theme.js trong public/js và public/js/ui.

Các test tự động không thay cho kiểm tra hiển thị trực tiếp trong WebView2.
