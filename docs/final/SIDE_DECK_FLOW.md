# Final Overhaul · Side Deck giữa các ván BO3

Dựng mockup để duyệt trước khi tích hợp. Đọc AGENTS.md, DESIGN.md và đối chiếu runSideDeckOverlay() trong public/js/ui/match_overlays.js, createDeckStripRow() trong public/js/ui/ui_kit.js cùng các quy tắc .siding-* trong public/css/tournament.css. Chỉ tạo tệp trong docs/final/side-deck-flow/. Không sửa public/, data/ hoặc commit.

## Bố cục cần giữ

- Dùng nền public/assets/temple/passage.jpg với lớp tối ấm. Giữ header đền và thứ tự EXIT MATCH bên trái, thông báo trạng thái ở giữa, RESET và CONFIRM & START GAME 2 hoặc 3 bên phải. Dùng btn-danger.png của Tournament, btn-dark.png và btn-gold.png của Options. Giữ góc vát bằng cách tách hai đầu nút. Chừa hai dòng thông báo ở 1120px, tránh xê dịch nút khi đổi trạng thái.
- Trái giữ Inspector đã duyệt của Deck Studio, gồm lá đại diện, tên, hệ, chỉ số và mô tả. Tham chiếu public/assets/deck/ và preview Inspector. Không thêm viền phụ quanh mô tả.
- Giữa là vùng rộng nhất. Hai tab MAIN DECK và EXTRA DECK hiển thị số lá hiện có / số lá đã đăng ký ở Game 1. Mỗi lần chỉ hiện lưới của một tab. Giữ lá 813:1185, không thêm viền riêng, cuộn trong khay. Thử gallery-tray.png trước, canh khoảng đệm để hàng cuối không chạm viền đồng.
- Phải là danh sách SIDE DECK rộng khoảng 22vw. Giữ ảnh nhỏ, tên, số lượng, nhãn OUT, dấu nhận biết lá Extra và nút đổi như createDeckStripRow. Dùng khung đá tối viền đồng mảnh, ưu tiên tournament-slab.png 9-slice 275 fill. Tên dài có thể rút gọn, không đè số lượng. Cuộn riêng.
- Dùng Chakra Petch, chữ kem, tab đang chọn màu vàng. Đánh dấu số lá sai bằng màu đỏ kèm thông báo cụ thể. Trạng thái hover, chọn tab và hợp lệ phải phân biệt được. Không vẽ chữ hay lá bài cố định vào PNG.

## Các bản thử

Dựng mockup-side-deck.html có thể đổi trạng thái. Xuất ảnh 1600×940 và 1120×720 cho từng trường hợp sau.

1. Game 2, MAIN đang chọn, Main 40/40, Extra 12/12, Side 15/15, xác nhận sáng.
2. Vừa chuyển một lá Main sang Side, Main 39/40, Extra 12/12, Side 16/15, nhãn OUT, thông báo lỗi và xác nhận bị khóa. Giữ kích thước ba cột và vị trí các nút như bản 1.
3. Game 3, EXTRA đang chọn, Main 40/40, Extra 12/12, Side 15/15. Thử tên dài, nhiều bản sao và lá Extra trong Side.
4. Extra 0/0, Side 0/0, Main đủ theo đăng ký. Hiện thông báo không đăng ký Side, vẫn cho xác nhận.

Giữ hành vi hiện có khi minh họa. Rê chuột để xem Inspector, nhấp trái chuyển một lá, chuột phải xem lớn. Tổng từng nhóm phải trở về đúng số đăng ký Game 1 trước khi xác nhận. Các con số trên chỉ là dữ liệu thử.

## Bàn giao

Ưu tiên dùng lại asset. Nếu thiếu khung phù hợp, dùng Google Flow Nano Banana 3, 2K, chỉ khi giao diện báo 0 credits. Lưu ảnh gốc trong raw/, PNG đã tách nền và bản thử trong review/. Kiểm tra alpha, viền hồng, góc vát, khe 1px và clipping. Ghi HANDOFF_CODEX_SIDE_DECK.md với đường dẫn, kích thước gốc, vùng cắt, thông số layout và danh sách ảnh cần tích hợp. Dừng ở bước duyệt mockup.
