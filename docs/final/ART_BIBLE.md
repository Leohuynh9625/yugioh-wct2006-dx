# Định hướng mỹ thuật · Đền đá dưới nắng chiều

Mẫu chính **c909** cho menu, **9f39** cho màn dày dữ liệu, **1e62** cho đấu trường. Các mã là đầu tên ảnh WebP trong thư mục docs/final/references. Màu và kích thước bên dưới là đề xuất để thử, chưa được duyệt.

## Bố cục và chất liệu

- Menu dùng nắng xiên từ trên trái, điểm sáng sau vai nhân vật. Giữ đường chân trời và mặt nhân vật trong vùng giữa. Tạo khoảng tối sau chữ bằng gradient riêng, điều chỉnh được theo tỉ lệ cửa sổ.
- Khung dùng mặt đá than, cạnh trên hứng sáng, cạnh dưới sẫm. Dùng vàng sáng ở hành động chính và trạng thái đang chọn. Đặt họa tiết ở góc hoặc trục giữa thanh tiêu đề. Để nền chữ mô tả bài phẳng.
- Màn đấu giữ màu từng sân, tín hiệu xanh/đỏ của hai phía và màu loại bài. Giảm độ sáng trang trí trước khi tăng độ sáng bài. Tách vùng chữ và hình, giữ artwork nguyên tỉ lệ.
- Chuyển cảnh lớn dành cho mốc đặc biệt như 28b8. Khi di chuột chỉ đổi sáng viền và phản hồi bấm. Tôn trọng reduced motion và cài đặt sân tĩnh.

| Vai trò | Màu thử | Nơi dùng |
|---|---|---|
| Đá tối | `#181513` | Lòng bảng, nền nút |
| Đồng xước | `#85613C` | Viền phụ |
| Vàng cổ | `#D7AD68` | Khung, tiêu đề |
| Vàng hổ phách | `#F5C451` | Nút chính với chữ tối |
| Ngà | `#FFF0D3` | Chữ trên nền tối |
| Đỏ rượu | `#742D26` | Hành động nguy hiểm, kèm nhãn |

## Sản xuất

Ưu tiên CSS cho bóng, gradient và kích thước động. SVG cho cạnh, glyph, góc lật đối xứng. Photoshop dành cho xử lý alpha và texture khi thật sự cần. Ảnh nền mới chỉ đặt làm khi bố cục cũ không thể cắt hợp lý. Xuất nền không chữ, không nút, không nhân vật. Giữ bản gốc ngoài public. Không dùng cả ảnh concept làm nền giả tương tác.

Kiểm tra mẫu ở 100% và thu nhỏ. Ở ảnh nhỏ phải thấy ngay logo, đường vào game và bộ bài đang dùng. Ở kích thước thật phải đọc được tên bộ bài dài, DP và trạng thái focus. Không sao chép nhãn, con số hoặc danh sách bài minh họa thành dữ liệu cố định.
