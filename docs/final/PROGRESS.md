# Tiến độ

| Mốc | Trạng thái | Bằng chứng |
|---|---|---|
| Gốc | v1.1.0-dx · 1803d03 | main và tag từ xa cùng commit khi bắt đầu |
| 0 · Đối chiếu | Đã kiểm kê tĩnh | 14 ảnh WebP, 9 route, 29 tệp ảnh/vector cấp gốc và temple, 10 nhóm tài nguyên |
| 1 · Art direction | Đề xuất để thử | Bảng màu, quy tắc, danh mục 10 hạng mục, chưa duyệt hình thực tế |
| 2–4 · Hub | Có bản thử, chờ duyệt | [Trước](previews/hub-before-1308.jpg) · [Sau](previews/hub-after-1308.jpg) · [Hover](previews/hub-hover-1120.jpg) |
| 5–10 | Chưa thực hiện | Theo MASTER_PLAN.md |

Chi phí phiên chuẩn bị gồm đọc ảnh và source, tạo danh mục và tài liệu. 0 lượt tạo ảnh AI, 0 thay đổi runtime. Chưa đo hiệu năng, chưa chụp bản chạy thật. Chưa có ước tính quota đáng tin cậy.

**Mẫu ghi cuối phiên** — ngày / commit / màn và mã ảnh / thay đổi / ảnh so sánh / test đạt, lỗi và chưa chạy / số lần tạo ảnh, vòng sửa / bước tiếp theo.

## Bản thử Main Menu c909

Đã đưa 14 ảnh vào Git ở 9f72a94. Hai vòng chỉnh CSS, 3 SVG viết tay, 0 lần tạo ảnh AI. Lần hai đã sửa nhãn Equipped Deck bị che, giảm sáng nền và thêm bụi vàng. Tệp ảnh trong previews có cùng hồ sơ thử và deck mặc định.

| Cửa sổ | Trước | Sau |
|---|---|---|
| 1120×720 | [Gốc](previews/hub-before-1120.jpg) | [Thử](previews/hub-after-1120.jpg) |
| 1308×736 | [Gốc](previews/hub-before-1308.jpg) | [Thử](previews/hub-after-1308.jpg) |
| 1600×940 | [Gốc](previews/hub-before-1600.jpg) | [Thử](previews/hub-after-1600.jpg) |
| 1920×1080 | [Gốc](previews/hub-before-1920.jpg) | [Thử](previews/hub-after-1920.jpg) |

Chrome headless với hồ sơ thử, chặn font ngoài và tự cập nhật. Đã thử 7 đường đi và nút quay lại, đổi deck, ESC, fullscreen, nhấn mute, tắt hiệu ứng bụi với reduced motion. Đã kiểm tra biên bố cục với tên dài và DP lớn ở cả 4 cỡ. JS syntax và design system đều đạt. Chưa kiểm tra âm thanh thực, WebView2, Windows 125% hoặc đo hiệu năng. Chưa có duyệt mỹ thuật.

## V2 · Thành phần đồ họa riêng

[Ảnh trong game](previews/hub-v2-1308.jpg). 4 lượt tạo PNG theo c909 cho logo, nút điều hướng, khung lá bài và bảng deck. Giữ chữ động, icon, lá bài và chức năng. Đã thử lại Chrome ở 4 kích thước, 7 đường điều hướng, đổi deck, Esc, fullscreen và reduced motion. Chưa kiểm tra WebView2. Chờ phản hồi.
