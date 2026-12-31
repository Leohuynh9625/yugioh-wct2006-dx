# Áp dụng hệ thống DX

[DESIGN.md](../../DESIGN.md) và [AGENTS.md](../../AGENTS.md) vẫn là hợp đồng triển khai. Đây là hướng thử nghiệm cho Final.

## Điểm tích hợp

`public/index.html` nạp styles.css → card_gallery.css → intro.css → tournament.css → **design_system.css**. File cuối dùng dấu gạch dưới. Kiểm tra computed styles trước khi tăng độ ưu tiên. Mẫu đầu khai báo biến cục bộ trong .title-screen, tránh ảnh hưởng 8 route khác. Khi đã duyệt mới chuyển giá trị dùng chung sang --dx-brass, --dx-trim, --dx-panel, --dx-vault-panel và --dx-vault-border. Giữ màu tín hiệu riêng.

| Thành phần | Tái sử dụng | Yêu cầu |
|---|---|---|
| Điều hướng hub | .menu-blade, .mb-face, .mb-icon, .mb-label | Giữ data-go, nhãn HTML, icon SVG, focus rõ khi dùng phím |
| Nút và tab | .blade-btn, .blade-gold, .blade-dark, .blade-danger, .gtab | DX bevel 8 góc. Có mặc định, hover, focus-visible, pressed, selected, disabled |
| Hộp thoại Tier 1 | ui_kit.js, openGameModal, openConfirmModal, openEquipDeckModal | Viền kép và góc, tiêu đề Cinzel, cuộn trong .dx-modal-scroll, trả focus. ESC chỉ đóng modal trên cùng |
| Không gian Tier 2 | .vault-screen-bg, gameHeader, .dx-vault-panel | Header sát mép. Nút quay lại theo returnTo và backLabel. Không dùng select gốc |
| Lá bài | card_render.js, card_foil.js | Chỉ hand, grid, showcase. Giữ phối cảnh và highp trên ANGLE, kiểm tra mask Link và Pendulum |
| Âm thanh | duel_settings.js và audio.js | Dùng lại nhóm chọn, giữ SFX và BGM độc lập, tôn trọng mute chung |

Mẫu thử chữ dùng Cinzel cho tiêu đề ngắn, Chakra Petch cho điều khiển và Inter cho đoạn mô tả. index.html có tải font từ xa. Kiểm tra fallback khi offline và độ rộng nhãn trước khi quyết định bổ sung font local. Không nhúng chữ vào khung ảnh.

Dùng pseudo-element trang trí với pointer-events none. Kiểm tra cả .title-right-showcase và .arena-showcase-col vì chúng chia sẻ selector. Khi mẫu đạt, đưa đủ trạng thái vào public/ui-kit.html và chạy node tools/test_design_system.mjs.
