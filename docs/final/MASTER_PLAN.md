# Ultimate Masters DX · Kế hoạch trùng tu giao diện

**Quyết định đầu tiên cần kiểm chứng** — liệu nền, nhân vật và logo sẵn có kết hợp với khung đồng mới có đủ gần concept c909? Dùng một màn hình thật để trả lời trước khi sản xuất thêm hình.

Mốc gốc [v1.1.0-dx](https://github.com/Leohuynh9625/yugioh-wct2006-dx/releases/tag/v1.1.0-dx) · commit `1803d03` · nhánh thử nghiệm `final-overhaul`. Tên Final là tên làm việc. Giữ nguyên OCGCore, quyết định AI, save, dữ liệu thẻ, luật, cách tính DP và API.

## Lộ trình đề xuất

| Pha | Phạm vi | Kết quả để quyết định đi tiếp |
|---|---|---|
| 0–1 | Kiểm kê, định hướng | [14 đối chiếu](SCREEN_SPECIFICATIONS.md), [mỹ thuật](ART_BIBLE.md), [danh mục](ASSET_MANIFEST.json) |
| 2–4 | Thử Main Menu trước | Một phiên bản chạy được, ảnh trước/sau và danh sách điểm lệch. Chốt mẫu trước khi mở rộng [hệ thống](DESIGN_SYSTEM.md) |
| 5 | Options → Campaign → Auto Arena | Kiểm tra lựa chọn, phân trang, chế độ xem AI |
| 6 | Deck Studio → Gallery → Shop | Thử lưới dày, thao tác bài, mua và mở gói |
| 7 | Tournament → coin toss → side deck | Chạy một chuỗi BO3 và đổi nhánh bảng đấu |
| 8 | HUD, chọn bài, xem chồng bài | Kiểm tra vùng bấm 3D và dữ liệu được phép xem |
| 9 | Đổi phase, lật bài, chuyển quyền | Đồng bộ chuyển động với hàng đợi sự kiện |
| 10 | Hiệu năng, đóng gói | [QA](QA_CHECKLIST.md), kiểm tra trên máy sạch. Chỉ phát hành khi có yêu cầu |

## Giữ chi phí trong tầm kiểm soát

- Mỗi phiên chọn một dòng công việc trong [kế hoạch triển khai](IMPLEMENTATION_PLAN.md). Chỉ đọc đoạn source và ảnh tương ứng. Dùng tiền tố bốn ký tự để tìm ảnh.
- Mốc thử đầu tiên dự kiến **0 ảnh AI mới**. Chỉ đặt làm lại đúng lớp có lỗi được chỉ ra trên ảnh chụp. Không nhân chi phí theo số màn hình.
- Cuối phiên ghi số lượt tạo ảnh, số vòng sửa, thời gian thực đo nếu có và các lỗi còn mở vào [tiến độ](PROGRESS.md). Chưa có số đo quota để dự báo toàn dự án.
- Mỗi checkpoint chỉ stage tệp thuộc pha. Tránh trộn dữ liệu tự đồng bộ, cache, save hoặc tệp thiết kế gốc vào commit. Khi quay lại đọc [bàn giao](HANDOFF.md).
