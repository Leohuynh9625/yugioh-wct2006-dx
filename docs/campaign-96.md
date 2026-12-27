# Campaign • 96 Boss qua sáu thời kỳ

**Đã triển khai trong Campaign** · Giữ nguyên 38 trận hiện tại, thêm 58 trận. Mỗi Tier có 16 trận, chia hai trang 8 thẻ. Tính theo trận đấu, vì một số nhân vật có nhiều phiên bản và một số Boss là quái thú.

## Cách chọn

- Ưu tiên độ khó và sự khác biệt giữa các trận. Tier I–IV thiên về luật cổ điển. Hai khách mời ARC-V ở Tier III chỉ chơi nhánh Fusion. Tier V giới thiệu Synchro, Xyz và Link. Tier VI dành cho combo nhiều bước và phản đòn.
- Tên nhân vật dẫn tới hồ sơ, tập phim hoặc danh mục của Konami. Deck, lá chủ lực, chiến thuật, Tier và AI là đề xuất chuyển thể cho game. Không coi đây là danh sách bài nguyên tác hay giới hạn phát hành năm 2006. Các cặp đánh chung một deck CPU.
- Giữ thứ tự cũ, thêm 2 trận vào cuối trang đầu ở Tier I–IV và 1 trận ở Tier V–VI. Những trận còn lại nằm trên trang hai. Số thứ tự chỉ vị trí trong Tier.
- **◆** có cả ảnh 104 và 400 trong game. Ký hiệu này ghi nhận ảnh có sẵn trước khi mở rộng Campaign.

## Trạng thái triển khai

- `public/js/data/campaign_expansion.js` quản lý ID, cấp độ, AI và ảnh. Các tệp `campaign_early.js`, `campaign_middle.js`, `campaign_late.js` chứa deck của từng cặp Tier.
- Cả 58 Boss mới đã có ảnh 104, 400 và ảnh bán thân. 13 ảnh bán thân dựa trên chân dung sẵn có, 45 thiết kế còn lại là đấu thủ nguyên bản theo chủ đề deck.
- Kiểm tra tại máy phát triển đạt 128/128 lượt test Boss, 96/96 lượt AUTO và 32/32 trận stress test engine. Đã kiểm tra chọn 96 thẻ trên 12 trang bằng trình duyệt với hồ sơ thử mở toàn bộ Tier. Chưa đo tỉ lệ thắng hay tần suất gọi lá chủ lực.
- CSV đi kèm giữ dữ liệu nghiên cứu và mã lá chủ lực, gồm cả cột trạng thái ảnh trước khi triển khai.

## Tier 1 · Novice

**Giữ 6 trận** — Kuriboh · Sangan · Copycat · Weevil Underwood · Rex Raptor · Mako Tsunami.

| # | Boss mới | Phim | Deck · lá chủ lực | AI | Điểm khác biệt cần thử |
|---:|---|---|---|---|---|
| 7 | [Téa Gardner](https://www.konami.com/yugioh/duel_links/en/series/dm/) | DM | Fairy · Shining Friendship | Sentinel | Hồi LP, tăng ATK bằng phép trang bị |
| 8 | [Tristan Taylor](https://www.konami.com/yugioh/duel_links/en/series/dm/) | DM | Machine · Cyber Commander | Juggernaut | Đánh bằng quái cấp thấp và trang bị |
| 9 | [Mokuba Kaiba](https://www.konami.com/yugioh/duel_links/en/series/dm/) | DM | Dragon · Kidmodo Dragon | Juggernaut | Gọi rồng từ tay khi mất quái nhỏ |
| 10 | [Serenity Wheeler](https://www.konami.com/yugioh/duel_links/en/series/dm/) | DM | Fairy Fusion · St. Joan | Virtuoso | Ghép hai nguyên liệu, có phương án đánh thường |
| 11 | [Bonz](https://www.konami.com/yugioh/duel_links/en/series/dm/) | DM | Zombie · Pumpking the King of Ghosts | Sentinel | Hồi sinh Zombie để giữ sân |
| 12 | [Duke Devlin](https://www.konami.com/yugioh/duel_links/en/series/dm/) | DM | Dice · Orgoth the Relentless | Virtuoso | Tung xúc xắc tăng công, hạn chế sát thương bất ngờ |
| 13 | [Rebecca Hawkins](https://www.konami.com/yugioh/duel_links/en/series/dm/) | DM | Graveyard · Shadow Ghoul | Juggernaut | Tăng sức tấn công theo số quái trong mộ |
| 14 | [PaniK](https://www.yugioh.com/characters/panik) | DM | Fiend · Castle of Dark Illusions | Sentinel | Úp quái phòng thủ, lật bài để phản công |
| 15 | [Syrus Truesdale](https://www.konami.com/yugioh/duel_links/en/series/gx/) | GX | Vehicroid · Steam Gyroid | Virtuoso | Dạy Fusion bằng hai Roid đơn giản |
| 16 | [Chumley Huffington](https://www.yugioh.com/cards/master-of-oz) | GX | Koala · Master of Oz | Juggernaut | Báo trước đòn 4200 ATK, hạn chế lá tìm Fusion |

## Tier 2 · Challenger

**Giữ 6 trận** — Vampire Aristocrat · Dragon Master · Dark Magus · Mai Valentine · Joey Wheeler · Maximillion Pegasus.

| # | Boss mới | Phim | Deck · lá chủ lực | AI | Điểm khác biệt cần thử |
|---:|---|---|---|---|---|
| 7 | [◆ Paradox Brothers](https://www.konami.com/yugioh/duel_links/en/series/dm/) | DM | Gate Guardian · Gate Guardian | Juggernaut | Đánh bằng từng thần nguyên tố trước khi hợp thể |
| 8 | [◆ Odion](https://www.konami.com/yugioh/duel_links/en/series/dm/) | DM | Trap Monster · Embodiment of Apophis | Sentinel | Biến bẫy thành quái trong lượt đối thủ |
| 9 | [Espa Roba](https://www.konami.com/yugioh/duel_links/en/series/dm/) | DM | Psychic Machine · Jinzo | Juggernaut | Khóa bẫy, ép đối thủ dùng phép |
| 10 | [Arkana](https://www.konami.com/yugioh/duel_links/en/series/dm/) | DM | Magician Tribute · Dark Magician | Virtuoso | Dùng Dark Magic Curtain thay vì lối chơi của Dark Magus |
| 11 | [Lumis & Umbra](https://www.konami.com/yugioh/duel_links/en/series/dm/) | DM | Mask Ritual · The Masked Beast | Sentinel | Ghép hai nhân vật vào một deck Ritual |
| 12 | [Strings](https://www.yugioh.com/characters/strings) | DM | Slime · Revival Jam | Sentinel | Giữ sân bằng Slime, Slifer là đích phụ |
| 13 | [Alister](https://www.konami.com/yugioh/duel_links/en/series/dm/) | DM | Machine Beatdown · Machine King | Juggernaut | Dàn máy để tăng ATK, không dùng lá chỉ có trong anime |
| 14 | [Leon von Schroeder](https://www.yugioh.com/cards/golden-castle-of-stromberg) | DM | Fairy Tale · Golden Castle of Stromberg | Virtuoso | Tận dụng Field Spell trước khi hết bài |
| 15 | [Johnny Steps](https://www.yugioh.com/yu-gi-oh/steppin-out/5) | DM | Music Fusion · Musician King | Juggernaut | Dồn trang bị lên quái Fusion |
| 16 | [Bastion Misawa](https://www.konami.com/yugioh/duel_links/en/series/gx/) | GX | Water Dragon · Water Dragon | Virtuoso | Gom Hydrogeddon và Oxygeddon cho Bonding |

## Tier 3 · Championship

**Giữ 6 trận** — Hero Duelist · Cyber Kaiser · Sovereign Trio · Jaden Yuki · Bandit Keith · Dr. Crowler.

| # | Boss mới | Phim | Deck · lá chủ lực | AI | Điểm khác biệt cần thử |
|---:|---|---|---|---|---|
| 7 | [◆ Chazz Princeton](https://www.konami.com/yugioh/duel_links/en/series/gx/) | GX | Ojama · Ojama King | Sentinel | Chặn một số ô quái, tránh khóa toàn sân quá sớm |
| 8 | [◆ Jesse Anderson](https://www.konami.com/yugioh/duel_links/en/series/gx/) | GX | Crystal Beast · Rainbow Dragon | Virtuoso | Tích đủ bảy tên khác nhau ở sân và mộ |
| 9 | [Alexis Rhodes](https://www.konami.com/yugioh/duel_links/en/series/gx/) | GX | Cyber Angel · Cyber Angel Idaten | Virtuoso | Tái sử dụng phép Ritual |
| 10 | [Tyranno Hassleberry](https://www.konami.com/yugioh/duel_links/en/series/gx/) | GX | Dinosaur · Ultimate Tyranno | Juggernaut | Quét quái trong Battle Phase |
| 11 | [Axel Brodie](https://www.konami.com/yugioh/duel_links/en/series/gx/) | GX | Volcanic · Volcanic Doomfire | Sentinel | Đổi đạn Volcanic lấy sát thương và quyền kiểm soát |
| 12 | [Jim Crocodile Cook](https://www.yugioh.com/characters/jim-cook) | GX | Fossil · Fossil Warrior Skull King | Virtuoso | Fusion bằng nguyên liệu trong hai mộ |
| 13 | [Zigfried von Schroeder](https://www.yugioh.com/yu-gi-oh/one-step-ahead-part-2/71) | DM | Valkyrie · Valkyrie Brunhilde | Juggernaut | Gọi nhiều Valkyrie để kết thúc trận |
| 14 | [Rafael](https://www.yugioh.com/characters/rafael?page=4) | DM | Guardian · Guardian Eatos | Sentinel | Giữ mộ sạch quái để gọi Eatos |
| 15 | [Celina](https://www.konami.com/yugioh/duel_links/en/series/arcv/) | ARC-V | Lunalight · Lunalight Leo Dancer | Juggernaut | Fusion nhiều tầng, chỉ dùng nhánh không Pendulum |
| 16 | [Sora Perse](https://www.konami.com/yugioh/duel_links/en/series/arcv/) | ARC-V | Fluffal · Frightfur Bear | Virtuoso | Tìm nguyên liệu rồi Fusion để xuyên phòng tuyến |

## Tier 4 · WCT Legends

**Giữ 6 trận** — Goat Grandmaster · Horus Lockdown · Envoy of Chaos · Yami Bakura · Yami Marik · Aster Phoenix.

| # | Boss mới | Phim | Deck · lá chủ lực | AI | Điểm khác biệt cần thử |
|---:|---|---|---|---|---|
| 7 | [◆ Ishizu Ishtar](https://www.konami.com/yugioh/duel_links/en/series/dm/) | DM | Gravekeeper · Necrovalley | Sentinel | Kìm hãm deck hồi sinh, tránh combo xả toàn bộ deck |
| 8 | [◆ Kagemaru](https://www.yugioh.com/yu-gi-oh-gx/rise-of-the-sacred-beasts-part-1/362) | GX | Sacred Beast · Hamon, Lord of Striking Thunder | Juggernaut | Đổi phép liên tục lấy thần thú |
| 9 | [◆ Yubel](https://www.konami.com/yugioh/duel_links/en/series/gx/) | GX | Yubel · Yubel | Apex | Tự phá quái để tiến hóa, tránh tự kích hoạt sai thời điểm |
| 10 | [Yugi Muto](https://www.konami.com/yugioh/duel_links/en/series/dm/) | DM | Silent & Gandora · Gandora the Dragon of Destruction | Virtuoso | Chọn thời điểm trả LP dọn sân, tách khỏi Yami Yugi |
| 11 | [Noah Kaiba](https://www.konami.com/yugioh/duel_links/en/series/dm/) | DM | Spirit Ritual · Shinato, King of a Higher Plane | Virtuoso | Kết hợp Spirit trở về tay và nghi thức Shinato |
| 12 | [Solomon Muto](https://www.konami.com/yugioh/duel_links/en/series/dm/) | DM | Exodia · Exodia the Forbidden One | Sentinel | Bảo vệ năm mảnh, kiểm tra AI không bỏ nhầm |
| 13 | [Dartz](https://www.yugioh.com/characters/dartz) | DM | Orichalcos · The Seal of Orichalcos | Apex | Dồn lực Main Deck, không ghép với chiến thuật Extra Deck |
| 14 | [Marik Ishtar](https://www.konami.com/yugioh/duel_links/en/series/dm/) | DM | Ra Tribute · The Winged Dragon of Ra - Sphere Mode | Sentinel | Giải sân bằng hiến tế, khác bản Yami thiên về Ra |
| 15 | [Sartorius Kumar](https://www.konami.com/yugioh/duel_links/en/series/gx/) | GX | Arcana Force · Arcana Force XXI - The World | Virtuoso | Điều khiển kết quả đồng xu, hạn chế vòng lặp bỏ lượt |
| 16 | [Adrian Gecko](https://www.yugioh.com/characters/adrian-gecko) | GX | Cloudian · Cloudian - Eye of the Typhoon | Sentinel | Tích Fog Counter, đổi thế trận bằng tư thế chiến đấu |

## Tier 5 · Modern Era

**Giữ 7 trận** — Stardust Duelist · Astral Number Keeper · Pendulum Virtuoso · Cyberse Architect · Jack Atlas · Kite Tenjo · Revolver.

| # | Boss mới | Phim | Deck · lá chủ lực | AI | Điểm khác biệt cần thử |
|---:|---|---|---|---|---|
| 8 | [◆ Akiza Izinski](https://www.konami.com/yugioh/duel_links/en/series/5ds/) | 5D’s | Plant Synchro · Black Rose Dragon | Virtuoso | Dọn sân rồi tái triển khai |
| 9 | [◆ Crow Hogan](https://www.konami.com/yugioh/duel_links/en/series/5ds/) | 5D’s | Blackwing · Blackwing Armor Master | Juggernaut | Triệu hồi liên tiếp để Synchro |
| 10 | [◆ Shark](https://www.konami.com/yugioh/duel_links/en/series/zexal/) | ZEXAL | Shark Xyz · Number 32: Shark Drake | Juggernaut | Gọi lại mục tiêu để tấn công lần hai |
| 11 | [◆ Shay Obsidian](https://www.konami.com/yugioh/duel_links/en/series/arcv/) | ARC-V | Raidraptor · Raidraptor - Rise Falcon | Virtuoso | Tăng Rank để phá sân quái triệu hồi đặc biệt |
| 12 | [Kalin Kessler](https://www.konami.com/yugioh/duel_links/en/series/5ds/) | 5D’s | Infernity · Infernity Doom Dragon | Virtuoso | Đánh hết bài trên tay trước khi dùng hiệu ứng |
| 13 | [Anna Kaboom](https://www.konami.com/yugioh/duel_links/en/series/zexal/) | ZEXAL | Train · Superdreadnought Rail Cannon Gustav Max | Juggernaut | Xyz Rank 10 kết thúc bằng sát thương hiệu ứng |
| 14 | [Trey](https://www.konami.com/yugioh/duel_links/en/series/zexal/) | ZEXAL | Chronomaly · Number 6: Chronomaly Atlandis | Virtuoso | Chuẩn bị Number trong mộ trước khi Xyz |
| 15 | [Yugo](https://www.konami.com/yugioh/duel_links/en/series/arcv/) | ARC-V | Speedroid · Clear Wing Synchro Dragon | Virtuoso | Chỉnh cấp Tuner để bảo vệ lượt bằng Synchro |
| 16 | [Blue Angel](https://www.konami.com/yugioh/duel_links/en/series/vrains/) | VRAINS | Trickstar · Trickstar Holly Angel | Sentinel | Gây sát thương nhỏ qua các lần triệu hồi |

## Tier 6 · Apex Legends

**Giữ 7 trận** — UNKNOWN // GLITCH · Master of Chaos · Blue-Eyes Chaos Sovereign · Kaiser Infinity Overlord · Emperor of Eclipse · Cosmic Quasar Overdrive · Firewall Singularity.

| # | Boss mới | Phim | Deck · lá chủ lực | AI | Điểm khác biệt cần thử |
|---:|---|---|---|---|---|
| 8 | [◆ Declan Akaba](https://www.konami.com/yugioh/duel_links/en/series/arcv/) | ARC-V | D/D/D · D/D/D Doom King Armageddon | Apex | Phối hợp Pendulum, Fusion, Synchro và Xyz |
| 9 | [◆ Soulburner](https://www.konami.com/yugioh/duel_links/en/series/vrains/) | VRAINS | Salamangreat · Salamangreat Heatleo | Apex | Link lại cùng tên để tái sử dụng tài nguyên |
| 10 | [Z-one](https://www.konami.com/yugioh/duel_links/en/series/5ds/) | 5D’s | Timelord · Sephylon, the Ultimate Timelord | Sentinel | Câu lượt bằng Timelord, chỉ gọi Sephylon khi đủ mộ |
| 11 | [Aporia](https://www.konami.com/yugioh/duel_links/en/series/5ds/) | 5D’s | Meklord · Meklord Astro Dragon Triskelion | Juggernaut | Khai thác Extra Deck đối phương, có đường đánh không cần Synchro |
| 12 | [Quattro](https://www.konami.com/yugioh/duel_links/en/series/zexal/) | ZEXAL | Gimmick Puppet · Number 15: Gimmick Puppet Giant Grinder | Apex | Phá quái đặc triệu, giới hạn combo thắng trước lượt đối thủ |
| 13 | [Yuri](https://www.konami.com/yugioh/duel_links/en/series/arcv/) | ARC-V | Predaplant · Starving Venom Fusion Dragon | Virtuoso | Chọn nguyên liệu Fusion từ sân đối phương khi hợp lệ |
| 14 | [Ghost Gal](https://www.konami.com/yugioh/duel_links/en/series/vrains/) | VRAINS | Altergeist · Altergeist Multifaker | Sentinel | Canh thời điểm mở bẫy để dựng chuỗi phản đòn |
| 15 | [Spectre](https://www.konami.com/yugioh/duel_links/en/series/vrains/) | VRAINS | Sunavalon · Sunavalon Dryatrentiay | Virtuoso | Từ hạt giống lên Link cao, tránh lãng phí ô liên kết |
| 16 | [The Gore](https://www.konami.com/yugioh/duel_links/en/series/vrains/) | VRAINS | Gouki · Gouki The Great Ogre | Juggernaut | Tìm bài sau khi dùng nguyên liệu, kết thúc bằng Link |

## Kiểm tra khi chỉnh deck

Chạy `node tools/test_boss_profiles.mjs`, `node tools/test_bosses.mjs`, `node tools/test_ruleset_eras.mjs` và `node tools/test_engine.mjs`. Giữ nguyên ID cũ. Mỗi deck mở rộng cần 40 lá chính, tối đa 15 lá Extra, có lá chủ lực và không quá ba bản một lá. Dùng mã do OCGCore ánh xạ vì một số ID ROM khác mã thẻ.

Cột MR của CSV là dự kiến. Game tự chọn MR theo deck thực tế và nâng lên MR5 khi có Link hoặc Pendulum. Nên kiểm tra thêm Exodia, Yubel, Infernity, D/D/D và Salamangreat khi cân bằng chiến thuật.

## Nguồn theo thời kỳ

[DM](https://www.konami.com/yugioh/duel_links/en/series/dm/) · [GX](https://www.konami.com/yugioh/duel_links/en/series/gx/) · [5D’s](https://www.konami.com/yugioh/duel_links/en/series/5ds/) · [ZEXAL](https://www.konami.com/yugioh/duel_links/en/series/zexal/) · [ARC-V](https://www.konami.com/yugioh/duel_links/en/series/arcv/) · [VRAINS](https://www.konami.com/yugioh/duel_links/en/series/vrains/)

[Danh mục nhân vật chính thức](https://yugioh.com/characters) · [Kagemaru và Sacred Beasts](https://www.yugioh.com/yu-gi-oh-gx/rise-of-the-sacred-beasts-part-1/362) · [Dartz và Orichalcos](https://yugioh.com/characters/dartz?page=2)
