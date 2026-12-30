# Thêm sân đấu theo boss

Tạo một thư mục trong `public/assets/arenas/`, ví dụ `shadow/`. Dùng tên ngắn, chữ thường và không có khoảng trắng.

| File mặc định | Nội dung |
| --- | --- |
| background.jpg | Nền tĩnh 16:9, neo giữa cạnh trên. Giữ trung tâm trống cho bàn và chân dung. |
| loop.mp4 | Giữ nguyên video nguồn, không mã hóa lại. Game tự tắt tiếng và phát lặp. Bộ hiện tại dùng 1080p, 24 fps, 8 giây (Glitch 7 giây). Có thể bỏ qua với `video: null`. |
| portrait-frame.png | Khung chân dung trong suốt, mẫu 1800 × 1488, mở đáy. Không ghép sẵn nhân vật. |
| board-frame.png | Viền nhìn thẳng từ trên, mẫu 2136 × 1416, hai cạnh rộng 162 px, cạnh trên và dưới 30 px. |
| board-surface.jpg | Mặt bàn tỷ lệ gần 3:2, không vẽ ô bài, đường chia hay phối cảnh. |

Trong `public/js/ui/arena_theme.js`, thêm một mục vào `ARENA_PACKS`. Thay các mã minh họa bằng mã thực trong `CPU_OPPONENTS` ở `public/js/data/presets.js`.

```js
{
  id: "shadow",
  bosses: ["boss_a", "boss_b"],
  rim: [0x82ccff, 0xce69ff],
},
```

Mỗi boss chỉ thuộc một bộ. Hai màu viền theo thứ tự trái, phải. Giá trị mặc định của `frameInset` là tỷ lệ độ rộng và chiều cao của dải viền trong ảnh mẫu. Với ảnh Flow nền xanh, dùng mặt nạ SVG riêng cho chân dung và đo lại biên lấy mẫu của viền bàn như bộ Glitch. Có thể thay tên file trong cấu hình bằng các khóa `background`, `video`, `portrait`, `mask`, `frame`, `surface`. Gán `null` cho thành phần không sử dụng.

## Kiểm tra

Chạy `node tools/test_arena_themes.mjs` từ thư mục gốc để kiểm tra mã boss, file, vùng đặt bài và các chế độ. Nhấn F5, mở Settings → Duel Arena và vào trận mới.

- AUTO chọn sân theo đối thủ và tôn trọng chế độ giảm chuyển động của hệ điều hành.
- CLASSIC luôn dùng sân gốc.
- STATIC dùng sân theo boss, không tải video.
- ANIMATED ưu tiên video kể cả khi máy bật giảm chuyển động. Nếu video lỗi, ảnh tĩnh vẫn ở phía sau.

Puzzle và đối thủ chưa gán sân dùng sân gốc. AI đấu AI lấy đối thủ phía trên (AI 2). Khi thiếu mặt bàn, game tải mặt bàn gốc. Khi thiếu viền, game giữ dải sáng 3D. Card Detail luôn nằm trên cảnh.
