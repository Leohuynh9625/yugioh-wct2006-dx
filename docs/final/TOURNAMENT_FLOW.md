# Tournament · Sảnh Knockout Cup

Đề xuất cho Antigravity · Google Flow · 2K · dựng ảnh thử trước khi tích hợp. Chỉ làm sảnh trước khi bấm đăng ký. Giữ nguyên public/ và data/ trong bước duyệt ảnh.

## Bố cục bản thử

Đối chiếu renderTournamentScreen trong public/js/ui/tournament_ui.js và .tourney-lobby-layout trong public/css/tournament.css. Giữ header đền chung và hai cột 1,26 / 1, khoảng cách 3vw, vùng chứa rộng tối đa 1190px. Ở 1120×720 vẫn giữ hai cột. Để ánh sáng nền lọt qua khoảng trống giữa hai bảng.

- Trái · Huy hiệu public/assets/tournament_crest.png, Knockout Cup, 32 đấu thủ, 5 vòng BO3, thưởng vô địch 6.000 DP, lộ trình thưởng khi bị loại, luật và thành tích. Dùng cỡ số lớn nhất cho giải thưởng. Canh thẳng cột DP.
- Phải · Deck Registration, lá đại diện 813:1185 nguyên mép không thêm khung, tên deck tối đa hai dòng, số lá Main / Extra / Side, trạng thái hợp lệ. Dành chỗ cố định cho cảnh báo deck lỗi. Dùng btn-gold cho đăng ký và btn-dark cho đổi deck, Deck Studio. Không dịch nút khi đổi deck.
- Tất cả chữ, số liệu, logo, lá bài và nút là lớp giao diện riêng. Không vẽ sẵn vào ảnh.

## Hai ảnh đề xuất

1. tournament-hall.jpg · 16:9, RGB. Thử nền public/assets/temple/rotunda.jpg trước. Chỉ tạo mới khi nền cũ không hợp bố cục.

> Wide symmetrical Egyptian championship hall, frontal eye-level view, dark basalt and aged bronze, monumental columns confined to the outer edges, two small amber flames at the far sides, a slender shaft of warm light down the center onto polished stone steps. Quiet dark midtones behind the two large interface panels. Restrained cinematic lighting, crisp carved stone. No text, symbols of victory, characters, cards, UI, frames or lettering.

2. tournament-slab.png · RGBA, một bảng dùng chung hai cột. Tách nền ngoài, giữ lòng đá đặc. Ưu tiên góc nhỏ để co giãn bằng 9-slice.

> Single front-facing near-square solid charcoal stone plaque for an Egyptian tournament interface, slim brushed antique brass rim with four small clipped corners, fine engraved edge, flat matte dark stone center with extremely subtle mineral grain, quiet uninterrupted surface. Orthographic, perfectly straight sides, balanced margins. Isolated on uniform pure magenta. No lettering, internal dividers, icons, ornaments in the center, perspective, cast shadows or glow.

## Bàn giao để duyệt

Lưu gốc tại docs/final/tournament-flow/raw/ và ảnh đã xử lý tại review/ cùng preview-lobby-1600x940.jpg, preview-lobby-1120x720.jpg. Kiểm tra cả deck tên dài và deck lỗi, không cắt nút dưới, không cần cuộn ở hai cỡ. Kiểm tra góc không giãn, không viền hồng, không đường ghép 1px.

Sau khi duyệt sảnh mới chuyển sang bảng đấu abee và Finals 1a6b trong docs/final/references/. Giữ logic hai nhánh, BO3, tung xu và Side Deck.
