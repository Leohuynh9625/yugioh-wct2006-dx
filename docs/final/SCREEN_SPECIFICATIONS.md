# Đối chiếu 14 concept với source

Đường dẫn tính từ public/js. Tên module không kèm thư mục nằm trong ui/. Khóa ảnh là bốn ký tự đầu tên file. Xem kích thước và SHA-256 ở [manifest](ASSET_MANIFEST.json). Đây là đối chiếu tĩnh, chưa đo chênh lệch pixel với game đang chạy.

| Ảnh | Màn và điểm sửa | Đặc điểm cần giữ từ concept | Tái sử dụng và thử nghiệm |
|---|---|---|---|
| c909 | Hub · main.js renderTitleMenu | Logo và 7 nút bên trái, nhân vật giữa, bài và tên deck bên phải | gateway.jpg, title_duelist.png, ultimate_masters.svg. So khoảng trống hai vai, thử tên dài và đổi deck |
| 9f39 | Options · main.js renderSettings | Bảng tối giữa hai cột lửa, nhãn trái, lựa chọn phải | Panel Vault và duel_settings.js. Cho cuộn tới cập nhật cuối trang, không mất nút ở chiều cao thấp |
| a274 | Campaign · main.js renderCampaign | 6 tier trên lưới hai hàng, nhân vật lớn nằm trong vòng vàng phải | citadel.jpg và campaign_magic_circle.png. Thử tier cuối, phân trang, BO1/BO3 và boss tùy chỉnh |
| 6d26 | Auto Arena · main.js renderAiArena | Hai bài đối xứng trước tượng trùm đầu, VS giữa, CTA dưới | rotunda.jpg, arena_vs.png. So thử guardians.jpg nếu thiếu tượng. Đổi từng deck và tráo hai bên |
| 25ab | Shop · pack_shop.js renderPackShop | Danh mục dọc, pack trên bệ, bài tiêu biểu bên phải | shop-vault.png và vault_pedestal.png. Kiểm tra lọc pack, mua 1/10, thiếu DP và chuyển cảnh mở gói |
| c9e5 | Deck · deck_builder.js renderDeckBuilder | Inspector trái, lưới và bộ lọc giữa, danh sách deck phải | workbench.jpg, grid_paging.js. Thử thêm/rút, đổi rarity bằng click, giới hạn bài, Extra và Side |
| abee | Tournament · tournament_ui.js renderTournamentScreen | Bảng đấu nhiều cột, người chơi đang chờ bên phải | tournament.css và tournament_crest.png. Thử hai nhánh 32 người, tên dài, kết quả chưa biết |
| 1a6b | Finals · cùng module Tournament | Hai nhánh thu về cúp trung tâm, vị trí trận cuối nổi bật | Dùng cùng trạng thái giải. Thử chuyển nhánh, xác định vô địch, xác nhận bỏ giải |
| a2f0 | Coin toss · match_overlays.js runCoinTossAndTurnChoiceOverlay | Khung nổi giữa gian đền, hai mặt xu rõ | portal.jpg, coin_heads.png và coin_tails.png. Chọn hai mặt, kiểm tra kết quả và quyền chọn lượt |
| 1e62 | Duel · board_ui.js triggerPhaseSlash | HUD ôm mép, phase nằm giữa bàn, tránh che hand | three_arena.js và arena_theme.js. Kiểm tra bàn sáng/tối, LP, TAG, phase dài, click sau khi banner biến mất |
| 32b7 | Chọn bài · board_ui.js renderOcgCardListPrompt | Khay giữa có mô tả, số lượng chọn, hàng bài, nút xác nhận | Dùng dữ liệu prompt, giữ thứ tự ID. Thử không đủ lựa chọn, đủ, tối đa, hủy khi luật cho phép |
| a6dd | Xem chồng bài · board_ui.js openPileModal | Drawer bên phải, Inspector trái, vẫn thấy bàn | Thử pile rỗng, dài, cuộn và đóng mở. Giữ trạng thái úp, không lộ dữ liệu ẩn |
| 3c15 | Reveal · board_ui.js showRevealTray | Bài bên trái, tên và nguồn hiệu ứng ở phải trên bảng ngang | Giữ trình tự scheduleVisualBeat. Kiểm tra tên dài, nhiều lá, đúng phía được xem |
| 28b8 | Atem · board_ui.js revealAtemPortrait, triggerAtemTag | Chân dung giữa vòng ánh sáng, lời thoại ở chân khung | avatars/400/yami-yugi.png và vòng hiện có. Kiểm tra trả điều khiển, không bật TAG trong Tournament |

## Phạm vi ngoài ảnh

- Gallery dùng card_gallery.js và library.jpg. Kế thừa lưới từ c9e5, ưu tiên xem lá và hiệu ứng foil.
- Intro dùng intro.js và capital.jpg. Side deck dùng runSideDeckOverlay và passage.jpg. Kết quả trận dùng victory.js. Giữ flow hiện tại đến khi có mẫu cho từng cảnh.
- Router main.js tại mốc gốc có 9 đích trực tiếp. Không đưa Puzzles vào menu chỉ dựa vào danh sách trong tài liệu cũ.
- Các ảnh trong docs/dx-preview là tư liệu cũ. Chụp lại bản đang chạy khi so sánh trực quan.
