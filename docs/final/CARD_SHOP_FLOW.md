# Card Shop · Hướng dẫn tạo hình trên Antigravity

**Phạm vi lượt này** chỉ tạo asset rời bằng Google Flow và ghép ảnh tĩnh để duyệt. Dừng trước khi sửa CSS, JS, HTML game hoặc public/. Không mở game bằng hồ sơ thật, không thay đổi data/, không stage hay commit. Chọn Nano Banana 3, 2K, text-to-image nếu Flow hiện 0 credits. Nếu có phí, dừng và báo. Chỉ xem tài nguyên dự án tại máy, không tải chúng lên dịch vụ.

## Mẫu cần đối chiếu

![Mẫu Shop 25ab](references/25ab4a16-27de-4e24-af73-9736f7c18148.webp)

- Đọc từ trái qua phải. Danh mục chiếm khoảng 16,5% chiều ngang. Tâm gói ở khoảng 47% chiều ngang toàn màn, bệ ngay dưới gói. Tâm lá tiêu biểu ở khoảng 89%. Chừa đáy cho tên lá, số lá trong bộ và hai nút mua. Ưu tiên nhìn thấy gói trước, lá tiêu biểu sau.
- Ghép thử bằng [nền có sẵn](../../public/assets/temple/shop-vault.png). Dùng ánh hổ phách nhẹ trên sàn quanh bệ để nối ánh sáng. So sánh với [bệ xanh cũ](../../public/assets/vault_pedestal.png). Giữ nền, thử bệ vàng mới trước khi cân nhắc tạo lại cả cảnh.
- Dùng lại header trong public/assets/shared/header, tab dark/gold, btn-wide-dark.png cho OPEN 1, btn-gold.png cho OPEN 10. Dùng lại logo ultimate_masters.svg. Tham khảo [thanh lọc Gallery](previews/gallery-wide.png) để so độ sáng, khoảng hở và độ dày viền.
- Giữ nguyên tính năng trong public/js/ui/pack_shop.js. Gói có ảnh, logo và tên động, xoay theo con trỏ. Lá bên phải mở được khi bấm. Chữ, số DP, giá, tên bộ và độ hiếm sẽ do game hiển thị. Không in những phần này vào asset. Lượt này tập trung màn chọn và mua gói.

## Năm tệp cần bàn giao

Chạy từng prompt riêng. Giữ bản gốc ở docs/final/shop-flow/raw/ và PNG sRGB tách nền ở docs/final/shop-flow/review/. Kiểm tra trên cả nền sáng và tối. Giữ nguyên vùng kim loại tối, bỏ nền hồng và viền hồng. Bản chọn của danh mục phải trùng hình học với bản thường.

### 01 · pedestal-gold.png · bệ trưng bày

```text
One isolated low circular bronze display plinth for a trading card pack in a torchlit Egyptian museum. Landscape canvas. The complete silhouette is very wide, about 4.6 times wider than tall, centered with clear empty margin. Front view from just above the rim, shallow elliptical top, level horizon. Solid dark burnished bronze stepped base with thin worn gold bevels, one small gold Egyptian eye relief centered on a rectangular dark front plaque, and sparse recessed turquoise inlays to either side. A few fine concentric engraved rings on the top disk catch a warm honey-gold light, strongest at its center. Keep illumination inside the disk. Empty top. Precise polished game prop, natural metal texture. Entire exterior pure flat chroma magenta #FF00FF. No floor, reflections outside the base, rays, smoke, particles, floating object, text, card, pack, architecture or shadow outside the silhouette.
```

Giữ phần sáng trong mặt bệ để tách nền sạch. Tia sáng, bụi vàng và bóng sàn chỉ thêm riêng khi ghép thử.

### 02 · featured-frame.png · khung lá bên phải

```text
A single upright, empty, precision-crafted Egyptian museum display frame, centered straight-on orthographic front view. Portrait canvas. A large perfectly rectangular open window with width to height ratio 813 to 1185, occupying about 86 percent of the outer width. Fine dark bronze rails with brushed antique gold edges, four small triangular gold corner mounts, a low symmetrical winged eye crest on the top rail and a tiny matching lozenge in the bottom rail. Ornament stays entirely outside the rectangular opening. Subtle turquoise enamel hairline along the inner rim. The top crest is understated and never obstructs the window. Clear space beyond every corner. Solid flat chroma magenta #FF00FF both outside and throughout the open window. No glass, background scene, card, artwork, lettering, symbols inside the opening, glow, cast shadow or perspective.
```

Đo ô trong sau tách nền. Ghi lại x, y, rộng, cao theo pixel. Nếu lệch tỉ lệ, điều chỉnh khoảng đệm khi ghép để giữ nguyên lá 813:1185 và không che mép chữ.

### 03 · pack-row.png · khung gói thường

```text
Single isolated horizontal miniature gallery frame, approximately 2.35 times as wide as tall, exact orthographic view. Very slim aged bronze rim with one fine gold bevel catching light from upper left, dark charcoal inner lip. Small diagonal cuts at the top left and bottom right only. Perfectly straight horizontal and vertical edges. An open, completely empty center covers at least 92 percent of the width. The border must be clean and legible at 220 by 94 pixels. Fill the empty opening and the outer surrounding area with uniform pure chroma magenta #FF00FF. One frame only, fully visible, no artwork, no landscape, no letters, no buttons, no title band, no gems, no light rays and no external shadow.
```

### 04 · pack-row-selected.png · khung gói đang chọn

Ưu tiên tạo biến thể từ chính kết quả 03 trong Flow nếu có thể giữ nguyên hình học và vẫn 0 credits. Nếu Flow thay đổi đường cắt, dùng bản 03 làm gốc để tinh chỉnh màu ở máy. Tránh tạo hai khung lệch nhau khi đổi lựa chọn.

```text
Make a selected-state finish for this exact empty miniature horizontal bronze frame. Preserve the canvas, silhouette, corner cuts, rail thickness, and opening pixel for pixel. Change only the metal finish to luminous polished amber gold with a fine ivory inner highlight and slightly darker gold bottom bevel. Keep light restricted to the frame surface. Preserve the solid #FF00FF opening and background. No additional ornament, no glow spilling into the opening, no graphics, no text.
```

### 05 · pack-seal.png · mép dập bạc dùng cho cả hai đầu gói

```text
One straight horizontal silver heat-crimp seal strip from a premium foil trading card packet, isolated as a reusable 2D game component. The complete strip is about 14 times wider than tall, centered on a wide landscape canvas, perfectly horizontal and seen straight on. Fine evenly spaced vertical pressed ribs across the full width, cool silver satin metal with subtle champagne highlights, a narrow darker seam at the inner edge. Clean straight-cut ends, flat face, controlled microcontrast so ribs stay visible when reduced. Surround the strip with flat pure chroma magenta #FF00FF. No packet body, no paper, no text, no brand, no torn edges, no second strip, no hands, no perspective, no exterior shadows.
```

Dùng cùng ảnh lật dọc cho đầu dưới. Thử ở kích thước gói khoảng 260×440 px. Nếu xuất hiện vân nhiễu, giảm mật độ rãnh.

## Kiểm tra trước khi trả

1. Tạo qa-shop.png trên nền sáng và tối, ghi kích thước PNG thật, đo vùng trong suốt cần thiết của 02–04. Đặt 03 và 04 chồng nhau để kiểm tra lệch góc.
2. Xuất preview-shop-1600x940.jpg và preview-shop-1120x720.jpg ở đúng kích thước cửa sổ. Dùng ảnh cache nội bộ và dữ liệu gói thật, không đọc player_profile.json. Lấy ví dụ một gói tên dài, có trạng thái chọn và không chọn. Giữ chỗ cho ALL / MODERN / CLASSIC, danh mục cuộn, FEATURED, số lá và OPEN 1 / OPEN 10. Không thêm chữ vào PNG rời.
3. Kiểm tra lá nguyên tỉ lệ, gói nghiêng 3° không chạm bệ hoặc header, ánh vàng không che logo, giá đủ chỗ, danh mục dễ đọc ở 1120 px. Báo tệp còn lỗi và đường dẫn ảnh duyệt. Dừng chờ duyệt trước khi tích hợp.
