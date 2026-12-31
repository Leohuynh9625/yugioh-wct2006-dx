# Card Gallery · Brief cho Antigravity và Google Flow

Chỉ tạo hình để duyệt. Dừng trước khi sửa CSS, JS, HTML hoặc đưa ảnh vào public. Không thay đổi save, data, Git hay các màn khác. Dùng Google Flow, chọn Nano Banana 3, 2K nếu giao diện hiện 0 credits như phiên trước. Nếu phải trả phí thì dừng và báo. Dùng text-to-image, không cần tải tài liệu hoặc ảnh dự án lên dịch vụ.

## Đối chiếu tại máy

- Xem [mẫu c9e5](references/c9e5b170-7a95-4a6e-ae93-6612b3b9a4de.webp) để lấy chất liệu và độ mảnh của khung giữa. Gallery có lưới toàn chiều ngang, không có hai cột quản lý deck.
- [Thư viện](../../public/assets/temple/library.jpg) là nền có sẵn. [Options](previews/options-1600.jpg) là chuẩn phối màu. Dùng lại header đền, btn-dark, btn-gold, nút đỏ và tab hiện có.
- Tạo 01 trước, chọn bản có viền sạch nhất để đồng bộ vật liệu 02 và 04. Mỗi khối dưới đây là một prompt độc lập. Gen riêng từng món. Khi Flow không có tỉ lệ dài, đặt vật thể giữa canvas như mô tả rồi cắt khoảng trống bên ngoài.
- Lưu ảnh gốc vào docs/final/gallery-flow/raw/ và bản tách nền vào docs/final/gallery-flow/review/. Giữ sRGB. Với 01, 02, 04 chỉ tách màu hồng bên ngoài, giữ nguyên lòng đá. Cạnh thẳng ở giữa cần co giãn được, góc giữ nguyên. Tên tệp dưới đây dành cho bản duyệt.

## 01 · gallery-tray.png · 16:9

```text
Render a single empty rectangular collector’s display tray as a polished 2D game interface asset, direct front orthographic view. Landscape 16:9 canvas. Center a complete wide tray about 94% of canvas width and 90% of canvas height. Surround it with pure flat magenta #FF00FF, no cast shadow on the magenta. The interior is an uninterrupted, opaque, almost black charcoal stone slab #181513 with extremely subtle fine grain. Surround the slab with a precise narrow double bevel of brushed bronze #85613C and an antique gold #D7AD68 inner hairline. A tiny triangular stepped Egyptian fan inlay at each corner, contained inside the rim. Warm upper-left edge light, darker bottom edge, broad straight parallel rails of constant thickness. Keep the rim under 2% of tray height and the center perfectly quiet. Symmetric silhouette. No inset cells, no grid lines, no card slots, no cards, no divisions, no title plaque, no writing, no icons, no buttons, no gems, no characters, no glow, no watermark. One isolated object only.
```

## 02 · gallery-rail.png · 16:9, dải ngang khoảng 12:1

```text
A single exceptionally long, thin horizontal recessed control rail for an Egyptian museum archive interface. Straight-on orthographic 2D game asset. Place ONE horizontal bar with a 12:1 width-to-height ratio at the center of a landscape canvas, spanning 94% of the width. Leave the generous area above and below pure flat magenta #FF00FF. Opaque charcoal basalt #181513 face, very subtle grain, narrow brushed bronze #85613C bevels, one restrained antique gold #D7AD68 highlight along the upper lip. Short clipped corners and a tiny recessed stepped chevron at each extreme end only. The middle 94% of the length is a completely continuous flat surface, uniform from left to right, ready to stretch horizontally. Make the face dark enough for two rows of controls to be added later. No controls in this image. No slots, no segmentation, no text, no icons, no central emblem, no hieroglyphs, no perspective, no exterior shadows, no bloom, no watermark.
```

## 03 · foil-stage.jpg · 16:9, nền kín

```text
A cinematic full-bleed background plate for viewing a single highly reflective collectible in an ancient Egyptian archive. Landscape 16:9, symmetrical frontal camera inside a monumental vaulted stone library at dusk. At the far left and far right edges only, receding carved pillars, dark shelves and tiny amber lamps. Soft warm skylight falling from high upper left, faint atmospheric dust at the outer edges. The middle half of the picture is a broad deep charcoal alcove, softly shaded and nearly featureless from top to bottom, low contrast, calm and dark. A subdued floor reflection at the very bottom. The focal object will be added by a separate 3D renderer. Keep the center empty. No object, no card, no pedestal, no circle, no portal, no bright central light, no sparkle effects, no rainbow, no lettering, no symbols in the center, no UI, no people, no watermark. Rich hand-painted game environment, restrained bronze and warm black palette.
```

## 04 · info-slab.png · 9:16

```text
One tall, narrow, empty museum catalogue panel, front orthographic elevation, portrait 9:16 canvas. Entire object visible with a flat pure magenta #FF00FF margin on all sides, no exterior shadows. An opaque charcoal #181513 writing surface with barely visible stone grain, enclosed by a thin brushed bronze #85613C double bevel. Small clipped corners, a minute stepped Egyptian fan motif in antique gold #D7AD68 at the top two corners, upper-left edge light. The left and right rails are straight, uniform and parallel from top to bottom. Leave at least 94% of the width quiet and dark for long descriptions to be added later. No internal divisions, labels, text, glyphs, illustrations, inset card, controls, central medallion, bright reflections, perspective, or watermark. Single isolated 2D interface component.
```

## Bản duyệt cần trả

1. Trả bốn ảnh riêng và một trang xem chung. Xem 01, 02, 04 trên cả nền sáng và tối để phát hiện viền hồng. Nếu 02 quá mỏng hoặc mờ, gen lại một đoạn ngắn 6:1 với phần giữa phẳng để kéo dài.
2. Ghép thử tĩnh tại máy ở 1600×940 và 1120×720. Màn danh sách đặt 02 trên 01, giữ phân trang bên dưới. Màn xem lá dùng 03 với 04 bên phải rộng khoảng 340 px. Dùng scan trong cache ở đúng tỉ lệ 813:1185 để kiểm tra độ nổi. Không vẽ lại lá bài, không gắn khung lên từng lá, không in hiệu ứng foil vào nền.
3. Báo đường dẫn bản gốc, kích thước thật, lỗi còn thấy và chờ duyệt. Không triển khai giao diện trong lượt này.
