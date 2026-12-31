# Phiên triển khai đầu tiên · Main Menu

**Mục tiêu** — một mẫu c909 hoạt động bằng dữ liệu thật. Chưa sửa màn khác. Không cần đọc toàn bộ manifest cho phiên này.

| Bước | Công việc | Dấu hiệu hoàn tất |
|---|---|---|
| 1 | Xem c909. Chụp hub gốc 1600×940 và 1120×720 với hồ sơ thử, cùng một deck. Xem main.js từ TITLE_ACTIONS đến renderCampaign và styles.css từ .title-screen đến .title-right-showcase | Có hai ảnh gốc, ghi lại trạng thái hover và font offline |
| 2 | Giữ --u và bố cục flex. Thử gradient ấm trên gateway.jpg. Giữ nhân vật neo đáy, kiểm tra vùng mặt quanh giữa khung và cánh tay không đè nút | Hai biên tối đủ đọc, ảnh không kéo méo |
| 3 | Tạo biến màu cục bộ, thử một mẫu .menu-blade dùng chung 7 mục. Giữ icon và nhãn động. Dùng CSS cho viền đồng và trạng thái chọn | Phân biệt hover, focus và nhấn tại cả hai cỡ |
| 4 | Tinh chỉnh plaque phải và HUD trên. Giữ resolveDeckCoverCard, createHdCard, luồng đổi deck và nút hệ thống | Không che lá, tên deck, DP, fullscreen, mute hoặc công cụ dev |
| 5 | Đối chiếu c909, chụp ảnh cùng góc với bước 1. Thử 1920×1080, kiểm thử đường dẫn, diff và ghi tiến độ | Gửi cặp ảnh trước/sau và nêu tối đa ba khác biệt cần duyệt |

## Khi cần làm thêm asset

| Vấn đề quan sát | Thử trước | Chỉ sản xuất thêm nếu vẫn lỗi |
|---|---|---|
| Mất trục sáng khi đổi tỉ lệ | background-position và lớp gradient, thử ảnh temple khác | Nền hall theo manifest |
| Cạnh khung thiếu chất liệu | 2 đường viền, bóng trong, góc SVG tái sử dụng | Texture grain không chữ |
| Chân dung bị cắt | Dịch điểm neo, giảm chiều cao ở cửa sổ hẹp | Chỉnh alpha trên bản sao trong Photoshop |
| Khung bài nuốt vùng bấm | Tách pseudo-element, kiểm tra stacking context | Không phát sinh ảnh mới |

Sau khi duyệt mẫu mới chuyển thành phần chung sang UI Kit. Sau mỗi màn chạy checklist tương ứng, commit riêng. Mốc so sánh là ảnh gốc cục bộ và số liệu trước/sau trên cùng máy.
