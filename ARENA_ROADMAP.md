# ARENA_ROADMAP.md — Lộ trình 16 Arena Theme cho 96 Boss (Yu-Gi-Oh! WCT 2006 DX)

Tài liệu quản lý xuyên suốt toàn bộ **16 Arena Theme** (12 theme chính + Glitch Dimension + 3 Special Boss Arena) phân bổ chính xác cho toàn bộ **96 boss thực tế** trong public/js/data/presets.js (0 boss bịa đặt, 0 trùng lặp, 0 bỏ sót).

## Trạng thái chuẩn
TODO → GENERATED → PROCESSED → INTEGRATED → TESTED → APPROVED

## Tổng quan 16 Theme theo 3 Đợt

| # | Đợt | Theme ID | Tên Arena | Số Boss | BG / Video / PF / BF / BS | Tích hợp | Kiểm thử | Ghi chú |
| --- | --- | --- | --- | :---: | --- | :---: | :---: | --- |
| 01 | Đợt 1 | glitch | Glitch Dimension | 1 | BG: APPROVED · VID: APPROVED · PF: APPROVED · BF: APPROVED · BS: APPROVED | INTEGRATED | TESTED | Không gian kỹ thuật số vỡ, cyan/magenta, giữ nguyên. |
| 02 | Đợt 1 | shadow | Shadow Fortress | 8 | BG: PROCESSED · VID: PROCESSED · PF: PROCESSED · BF: PROCESSED · BS: PROCESSED | INTEGRATED | TESTED | Lâu đài Gothic, Gargoyle, pha lê tím. Chờ duyệt WebView2. |
| 03 | Đợt 1 | egypt | Ancient Egypt | 6 | BG: PROCESSED · VID: PROCESSED · PF: PROCESSED · BF: PROCESSED · BS: PROCESSED | INTEGRATED | TESTED | Đền Pharaoh, Anubis/Horus, sa thạch nâu + viền hoa sen, loop.mp4 4.15 MB. Chờ duyệt WebView2. |
| 04 | Đợt 1 | inferno | Inferno Core | 5 | BG: PROCESSED · VID: PROCESSED · PF: PROCESSED · BF: PROCESSED · BS: PROCESSED | INTEGRATED | TESTED | Núi lửa, lò sư tử dung nham, bazan cháy, loop.mp4 3.57 MB. Chờ duyệt WebView2. |
| 05 | Đợt 1 | dragon | Dragon Sanctuary | 5 | BG: PROCESSED · VID: PROCESSED · PF: PROCESSED · BF: PROCESSED · BS: PROCESSED | INTEGRATED | TESTED | Thánh điện rồng núi tuyết, cẩm thạch sapphire, loop.mp4 4.88 MB. Chờ duyệt WebView2. |
| 06 | Đợt 2 | ocean | Abyssal Ocean | 4 | BG: PROCESSED · VID: PROCESSED · PF: PROCESSED · BF: PROCESSED · BS: PROCESSED | INTEGRATED | TESTED | Atlantis, san hô phát sáng, đá biển xanh teal viền sóng đồng.  |
| 07 | Đợt 2 | forest | Mystic Forest | 8 | BG: TODO · VID: PROCESSED · PF: TODO · BF: TODO · BS: TODO | TODO | TODO | Rừng cổ đại, cây thần, đom đóm, dây leo. |
| 08 | Đợt 2 | cyber_factory | Cyber Factory | 9 | BG: PROCESSED · VID: PROCESSED · PF: PROCESSED · BF: PROCESSED · BS: PROCESSED | INTEGRATED | TESTED | Cơ khí, Tesla coil, bánh răng đồng, thép phay.  |
| 09 | Đợt 2 | celestial | Celestial Realm | 8 | BG: PROCESSED · VID: PROCESSED · PF: PROCESSED · BF: PROCESSED · BS: PROCESSED | INTEGRATED | TESTED | Thiên giới, tượng seraph, cẩm thạch indigo-pearl viền cánh vàng trắng. |
| 10 | Đợt 2 | colosseum | Warrior Colosseum | 7 | BG: PROCESSED · VID: PROCESSED · PF: PROCESSED · BF: PROCESSED · BS: PROCESSED | INTEGRATED | TESTED | Đấu trường La Mã hoàng hôn, đá đỏ sẫm viền vòng nguyệt quế đồng. |
| 11 | Đợt 2 | arcane | Arcane Library | 6 | BG: TODO · VID: PROCESSED · PF: TODO · BF: TODO · BS: TODO | TODO | TODO | Thư viện phép thuật, sách bay, vòng tròn ma pháp. |
| 12 | Đợt 2 | neo_city | Neo City | 8 | BG: TODO · VID: PROCESSED · PF: TODO · BF: TODO · BS: TODO | TODO | TODO | Thành phố tương lai, neon, hologram, cyberpunk. |
| 13 | Đợt 2 | cosmic | Cosmic Nexus | 6 | BG: PROCESSED · VID: PROCESSED · PF: PROCESSED · BF: PROCESSED · BS: PROCESSED | INTEGRATED | TESTED | Hành tinh vành đai, cổng sao vàng, obsidian tinh vân viền quỹ đạo. |
| 14 | Đợt 3 | shadow_realm | Shadow Realm | 7 | BG: PROCESSED · VID: PROCESSED · PF: PROCESSED · BF: PROCESSED · BS: PROCESSED | INTEGRATED | TESTED | Hư vô Shadow Games, Millennium Eye, thủy tinh núi lửa viền xích vàng. |
| 15 | Đợt 3 | divine_apocalypse | Divine Apocalypse | 4 | BG: PROCESSED · VID: PROCESSED · PF: PROCESSED · BF: PROCESSED · BS: PROCESSED | INTEGRATED | TESTED | Thần điện đổ nát, tia sét xanh + obelisk mặt trời vàng, viền kim cương xanh. |
| 16 | Đợt 3 | eternal_throne | Eternal Throne | 4 | BG: PROCESSED · VID: PROCESSED · PF: PROCESSED · BF: PROCESSED · BS: PROCESSED | INTEGRATED | TESTED | Ngai vàng nhật thực vàng–đen, cẩm thạch đen khảm trăng khuyết vàng. |

## Phân bổ đầy đủ 96 Boss thực tế

| Boss ID | Boss Name | Tier | Deck / Archetype | Ace Monster | Assigned Arena | Asset Status | Integration Status | Testing Status |
| --- | --- | :---: | --- | --- | --- | :---: | :---: | :---: |
| cpu_t6_glitch_phantom | UNKNOWN // GLITCH | T6 | ANOMALY • CUSTOM IMPORT BOSS | Chaos Emperor, the Dragon of Armageddon | glitch (Glitch Dimension) | APPROVED | INTEGRATED | TESTED |
| cpu_t4_yubel | Yubel | T4 | Eternal Nightmare | Yubel | shadow (Shadow Fortress) | PROCESSED | INTEGRATED | TESTED |
| cpu_t1_panik | Yami no Player Killer | T1 | Fortress of Darkness | Castle of Dark Illusions | shadow (Shadow Fortress) | PROCESSED | INTEGRATED | TESTED |
| cpu_t1_bonz | Ghost Kotsuzuka | T1 | Graveyard Ringleader | Pumpking the King of Ghosts | shadow (Shadow Fortress) | PROCESSED | INTEGRATED | TESTED |
| cpu_t1_rebecca_hawkins | Rebecca Hopkins | T1 | Graveyard Prodigy | Shadow Ghoul | shadow (Shadow Fortress) | PROCESSED | INTEGRATED | TESTED |
| cpu_vampire | Vampire Aristocrat | T2 | Lord of Undead | Vampire Lord | shadow (Shadow Fortress) | PROCESSED | INTEGRATED | TESTED |
| cpu_t2_leon_von_schroeder | Leonhart von Schroeder | T2 | Keeper of Stromberg | Golden Castle of Stromberg | shadow (Shadow Fortress) | PROCESSED | INTEGRATED | TESTED |
| cpu_t3_sora_perse | Sora Perse | T3 | Frightfur Showman | Frightfur Bear | shadow (Shadow Fortress) | PROCESSED | INTEGRATED | TESTED |
| cpu_t6_quattro | Quattro | T6 | Puppet Master of Fate | Number 15: Gimmick Puppet Giant Grinder | shadow (Shadow Fortress) | PROCESSED | INTEGRATED | TESTED |
| cpu_t4_ishizu_ishtar | Ishizu Ishtar | T4 | Oracle of the Tomb | Necrovalley | egypt (Ancient Egypt) | PROCESSED | INTEGRATED | TESTED |
| cpu_t2_odion | Rishid Ishtar | T2 | Guardian of the Tomb | Embodiment of Apophis | egypt (Ancient Egypt) | PROCESSED | INTEGRATED | TESTED |
| cpu_t4_solomon_muto | Solomon Muto | T4 | Keeper of Five Secrets | Exodia the Forbidden One | egypt (Ancient Egypt) | PROCESSED | INTEGRATED | TESTED |
| cpu_t5_trey | Trey | T5 | Keeper of Lost Relics | Number 6: Chronomaly Atlandis | egypt (Ancient Egypt) | PROCESSED | INTEGRATED | TESTED |
| cpu_t2_paradox_brothers | Meikyu Kyodai | T2 | Keepers of the Labyrinth | Gate Guardian | egypt (Ancient Egypt) | PROCESSED | INTEGRATED | TESTED |
| cpu_t3_jim_crocodile_cook | Jim Crocodile Cook | T3 | Fossil Hunter | Fossil Warrior Skull King | egypt (Ancient Egypt) | PROCESSED | INTEGRATED | TESTED |
| cpu_t3_axel_brodie | Axel Brodie | T3 | Volcanic Crossfire | Volcanic Doomfire | inferno (Inferno Core) | PROCESSED | INTEGRATED | TESTED |
| cpu_t6_soulburner | Soulburner | T6 | Reincarnated Flame | Salamangreat Heatleo | inferno (Inferno Core) | PROCESSED | INTEGRATED | TESTED |
| cpu_t5_jack | Jack Atlas | T5 | Master of Faster | Red Dragon Archfiend | inferno (Inferno Core) | PROCESSED | INTEGRATED | TESTED |
| cpu_t5_kalin_kessler | Kalin Kessler | T5 | Empty Hand Avenger | Infernity Doom Dragon | inferno (Inferno Core) | PROCESSED | INTEGRATED | TESTED |
| cpu_t2_joey | Joey Wheeler | T2 | Brooklyn Underdog | Red-Eyes Black Dragon | inferno (Inferno Core) | PROCESSED | INTEGRATED | TESTED |
| cpu_dragonmaster | Dragon Master | T2 | Keeper of Blue-Eyes | Blue-Eyes White Dragon | dragon (Dragon Sanctuary) | PROCESSED | INTEGRATED | TESTED |
| cpu_t6_blue_eyes_chaos | Blue-Eyes Chaos Sovereign | T6 | TIER VI • SETO KAIBA APEX | Blue-Eyes Chaos MAX Dragon | dragon (Dragon Sanctuary) | PROCESSED | INTEGRATED | TESTED |
| cpu_t1_mokuba_kaiba | Mokuba Kaiba | T1 | Little Dragon Tamer | Kidmodo Dragon | dragon (Dragon Sanctuary) | PROCESSED | INTEGRATED | TESTED |
| cpu_t3_jesse_anderson | Jesse Anderson | T3 | Keeper of the Rainbow | Rainbow Dragon | dragon (Dragon Sanctuary) | PROCESSED | INTEGRATED | TESTED |
| cpu_t5_yugo | Yugo | T5 | Clear Wing Rider | Clear Wing Synchro Dragon | dragon (Dragon Sanctuary) | PROCESSED | INTEGRATED | TESTED |
| cpu_t1_mako | Ryota Kajiki | T1 | Master of the Seas | The Legendary Fisherman | ocean (Abyssal Ocean) | PROCESSED | INTEGRATED | TESTED |
| cpu_t4_dartz | Dartz | T4 | Lord of Atlantis | The Seal of Orichalcos | ocean (Abyssal Ocean) | PROCESSED | INTEGRATED | TESTED |
| cpu_t5_shark | Shark | T5 | Predator of the Deep | Number 32: Shark Drake | ocean (Abyssal Ocean) | PROCESSED | INTEGRATED | TESTED |
| cpu_t2_bastion_misawa | Daichi Misawa | T2 | The Formula for Victory | Water Dragon | ocean (Abyssal Ocean) | PROCESSED | INTEGRATED | TESTED |
| cpu_kuriboh | Kuriboh | T1 | Fluffy Guardian | Kuriboh | forest (Mystic Forest) | TODO | TODO | TODO |
| cpu_t1_weevil | Insector Haga | T1 | Insect Regional Champ | Insect Queen | forest (Mystic Forest) | TODO | TODO | TODO |
| cpu_t1_rex | Dinosaur Ryuzaki | T1 | Dinosaur Duelist | Super Conductor Tyranno | forest (Mystic Forest) | TODO | TODO | TODO |
| cpu_t1_chumley_huffington | Hayato Maeda | T1 | Outback Heavyweight | Master of Oz | forest (Mystic Forest) | TODO | TODO | TODO |
| cpu_t3_tyranno_hassleberry | Tyranno Hassleberry | T3 | Cretaceous Commander | Ultimate Tyranno | forest (Mystic Forest) | TODO | TODO | TODO |
| cpu_t5_akiza_izinski | Akiza Izinski | T5 | Black Rose Witch | Black Rose Dragon | forest (Mystic Forest) | TODO | TODO | TODO |
| cpu_t6_yuri | Yuri | T6 | Venomous Fusion | Starving Venom Fusion Dragon | forest (Mystic Forest) | TODO | TODO | TODO |
| cpu_t6_spectre | Spectre | T6 | Guardian of the World Tree | Sunavalon Dryatrentiay | forest (Mystic Forest) | TODO | TODO | TODO |
| cpu_cyber | Cyber Kaiser | T3 | Machine Overlord | Cyber End Dragon | cyber_factory (Cyber Factory) | PROCESSED | INTEGRATED | TESTED |
| cpu_t6_cyber_infinity | Kaiser Infinity Overlord | T6 | TIER VI • ZANE TRUESDALE APEX | Cyber Dragon Infinity | cyber_factory (Cyber Factory) | PROCESSED | INTEGRATED | TESTED |
| cpu_t3_crowler | Dr. Crowler | T3 | Duel Academy Professor | Ancient Gear Golem | cyber_factory (Cyber Factory) | PROCESSED | INTEGRATED | TESTED |
| cpu_t3_keith | Bandit Keith | T3 | Heavy Metal Outlaw | Barrel Dragon | cyber_factory (Cyber Factory) | PROCESSED | INTEGRATED | TESTED |
| cpu_t1_tristan_taylor | Hiroto Honda | T1 | Steel Vanguard | Cyber Commander | cyber_factory (Cyber Factory) | PROCESSED | INTEGRATED | TESTED |
| cpu_t1_syrus_truesdale | Sho Marufuji | T1 | Vehicroid Pilot | Steam Gyroid | cyber_factory (Cyber Factory) | PROCESSED | INTEGRATED | TESTED |
| cpu_t2_alister | Amelda | T2 | Machine Army Commander | Machine King | cyber_factory (Cyber Factory) | PROCESSED | INTEGRATED | TESTED |
| cpu_t5_anna_kaboom | Anna Kaboom | T5 | Rail Cannon Express | Superdreadnought Rail Cannon Gustav Max | cyber_factory (Cyber Factory) | PROCESSED | INTEGRATED | TESTED |
| cpu_t6_aporia | Aporia | T6 | Harbinger of Despair | Meklord Astro Dragon Triskelion | cyber_factory (Cyber Factory) | PROCESSED | INTEGRATED | TESTED |
| cpu_t1_tea_gardner | Anzu Mazaki | T1 | Light of Friendship | Shining Friendship | celestial (Celestial Realm) | PROCESSED | INTEGRATED | TESTED |
| cpu_t1_serenity_wheeler | Shizuka Kawai | T1 | Saint of the Arena | St. Joan | celestial (Celestial Realm) | PROCESSED | INTEGRATED | TESTED |
| cpu_t2_mai | Mai Valentine | T2 | Harpie Siren | Cyber Harpie Lady | celestial (Celestial Realm) | PROCESSED | INTEGRATED | TESTED |
| cpu_t3_alexis_rhodes | Alexis Rhodes | T3 | Ritual Queen | Cyber Angel Idaten | celestial (Celestial Realm) | PROCESSED | INTEGRATED | TESTED |
| cpu_t3_zigfried_von_schroeder | Zigfried von Schroeder | T3 | Ride of the Valkyries | Valkyrie Brunhilde | celestial (Celestial Realm) | PROCESSED | INTEGRATED | TESTED |
| cpu_t4_noah_kaiba | Noah Kaiba | T4 | Sovereign of Spirits | Shinato, King of a Higher Plane | celestial (Celestial Realm) | PROCESSED | INTEGRATED | TESTED |
| cpu_t4_sartorius_kumar | Sartorius Kumar | T4 | Prophet of Light | Arcana Force XXI - The World | celestial (Celestial Realm) | PROCESSED | INTEGRATED | TESTED |
| cpu_t4_adrian_gecko | Adrian Gecko | T4 | Eye of the Storm | Cloudian - Eye of the Typhoon | celestial (Celestial Realm) | PROCESSED | INTEGRATED | TESTED |
| cpu_hero | Hero Duelist | T3 | Academy Champion | Elemental HERO Flame Wingman | colosseum (Warrior Colosseum) | PROCESSED | INTEGRATED | TESTED |
| cpu_t3_jaden | Jaden Yuki | T3 | Slifer Red Ace | Elemental HERO Neos | colosseum (Warrior Colosseum) | PROCESSED | INTEGRATED | TESTED |
| cpu_t4_aster | Aster Phoenix | T4 | Pro League Destiny Ace | Destiny HERO - Plasma | colosseum (Warrior Colosseum) | PROCESSED | INTEGRATED | TESTED |
| cpu_t3_rafael | Rafael | T3 | Guardian of the Fallen | Guardian Eatos | colosseum (Warrior Colosseum) | PROCESSED | INTEGRATED | TESTED |
| cpu_t3_chazz_princeton | Chazz Princeton | T3 | Ojama Ringleader | Ojama King | colosseum (Warrior Colosseum) | PROCESSED | INTEGRATED | TESTED |
| cpu_t5_shay_obsidian | Shay Obsidian | T5 | Wings of Resistance | Raidraptor - Rise Falcon | colosseum (Warrior Colosseum) | PROCESSED | INTEGRATED | TESTED |
| cpu_t6_the_gore | The Gore | T6 | Champion of the Ring | Gouki The Great Ogre | colosseum (Warrior Colosseum) | PROCESSED | INTEGRATED | TESTED |
| cpu_darkmagus | Dark Magus | T2 | Master of Illusion | Dark Magician | arcane (Arcane Library) | TODO | TODO | TODO |
| cpu_t2_arkana | Pandora | T2 | Master of the Curtain | Dark Magician | arcane (Arcane Library) | TODO | TODO | TODO |
| cpu_copycat | Copycat | T1 | Mirage Mimic | Copycat | arcane (Arcane Library) | TODO | TODO | TODO |
| cpu_t1_duke_devlin | Ryuji Otogi | T1 | Dungeon Dice Master | Orgoth the Relentless | arcane (Arcane Library) | TODO | TODO | TODO |
| cpu_t2_johnny_steps | Step Johnny | T2 | Battle of the Bands | Musician King | arcane (Arcane Library) | TODO | TODO | TODO |
| cpu_t4_yugi_muto | Yugi Muto | T4 | Heart of the Silent | Gandora the Dragon of Destruction | arcane (Arcane Library) | TODO | TODO | TODO |
| cpu_playmaker_link | Cyberse Architect | T5 | VRAINS Master Rule 5 Legend | Accesscode Talker | neo_city (Neo City) | PROCESSED | INTEGRATED | TESTED |
| cpu_t6_firewall_singularity | Firewall Singularity | T6 | TIER VI • PLAYMAKER APEX | Firewall Dragon Singularity | neo_city (Neo City) | PROCESSED | INTEGRATED | TESTED |
| cpu_t5_revolver | Revolver | T5 | Knight of Hanoi Leader | Borreload Dragon | neo_city (Neo City) | PROCESSED | INTEGRATED | TESTED |
| cpu_t6_ghost_gal | Ghost Gal | T6 | Phantom of the Network | Altergeist Multifaker | neo_city (Neo City) | PROCESSED | INTEGRATED | TESTED |
| cpu_t5_blue_angel | Blue Angel | T5 | Trickstar Idol | Trickstar Holly Angel | neo_city (Neo City) | PROCESSED | INTEGRATED | TESTED |
| cpu_t5_crow_hogan | Crow Hogan | T5 | Blackwing Vanguard | Blackwing Armor Master | neo_city (Neo City) | PROCESSED | INTEGRATED | TESTED |
| cpu_t2_espa_roba | Esper Roba | T2 | Psychic Interference | Jinzo | neo_city (Neo City) | PROCESSED | INTEGRATED | TESTED |
| cpu_yusei_synchro | Stardust Duelist | T5 | 5D's Turbo Synchron Ace | Stardust Dragon | neo_city (Neo City) | PROCESSED | INTEGRATED | TESTED |
| cpu_t5_kite | Kite Tenjo | T5 | Number Hunter | Galaxy-Eyes Photon Dragon | cosmic (Cosmic Nexus) | PROCESSED | INTEGRATED | TESTED |
| cpu_t6_cosmic_quasar | Cosmic Quasar Overdrive | T6 | TIER VI • YUSEI FUDO APEX | Shooting Quasar Dragon | cosmic (Cosmic Nexus) | PROCESSED | INTEGRATED | TESTED |
| cpu_yuma_xyz | Astral Number Keeper | T5 | ZEXAL Rank 4 Xyz Master | Number 39: Utopia | cosmic (Cosmic Nexus) | PROCESSED | INTEGRATED | TESTED |
| cpu_yuya_pendulum | Pendulum Virtuoso | T5 | ARC-V Scale Dimension Boss | Odd-Eyes Pendulum Dragon | cosmic (Cosmic Nexus) | PROCESSED | INTEGRATED | TESTED |
| cpu_t6_z_one | Z-one | T6 | Last Guardian of Time | Sephylon, the Ultimate Timelord | cosmic (Cosmic Nexus) | PROCESSED | INTEGRATED | TESTED |
| cpu_t3_celina | Celina | T3 | Moonlit Huntress | Lunalight Leo Dancer | cosmic (Cosmic Nexus) | PROCESSED | INTEGRATED | TESTED |
| cpu_t2_pegasus | Maximillion Pegasus | T2 | Creator of Duel Monsters | Relinquished | shadow_realm (Shadow Realm) | PROCESSED | INTEGRATED | TESTED |
| cpu_t4_bakura | Yami Bakura | T4 | Spirit of the Millennium Ring | Dark Necrofear | shadow_realm (Shadow Realm) | PROCESSED | INTEGRATED | TESTED |
| cpu_t2_lumis_umbra | Hikari & Yami no Kamen | T2 | Twin Masks of Terror | The Masked Beast | shadow_realm (Shadow Realm) | PROCESSED | INTEGRATED | TESTED |
| cpu_t2_strings | Pantomimer | T2 | The Silent Puppeteer | Revival Jam | shadow_realm (Shadow Realm) | PROCESSED | INTEGRATED | TESTED |
| cpu_t4_kagemaru | Kagemaru | T4 | Master of Sacred Beasts | Hamon, Lord of Striking Thunder | shadow_realm (Shadow Realm) | PROCESSED | INTEGRATED | TESTED |
| cpu_goat | Goat Grandmaster | T4 | 2005-2006 World Champion | Thousand-Eyes Restrict | shadow_realm (Shadow Realm) | PROCESSED | INTEGRATED | TESTED |
| cpu_sangan | Sangan | T1 | Underworld Scavenger | Sangan | shadow_realm (Shadow Realm) | PROCESSED | INTEGRATED | TESTED |
| cpu_t4_marik | Yami Marik | T4 | Master of the Sun God | The Winged Dragon of Ra | divine_apocalypse (Divine Apocalypse) | PROCESSED | INTEGRATED | TESTED |
| cpu_t4_marik_ishtar | Marik Ishtar | T4 | Bearer of the Sun | The Winged Dragon of Ra - Sphere Mode | divine_apocalypse (Divine Apocalypse) | PROCESSED | INTEGRATED | TESTED |
| cpu_horus | Horus Lockdown | T4 | Solar Flame Emperor | Horus the Black Flame Dragon LV8 | divine_apocalypse (Divine Apocalypse) | PROCESSED | INTEGRATED | TESTED |
| cpu_monarchs | Sovereign Trio | T3 | Monarch Tactician | Zaborg the Thunder Monarch | divine_apocalypse (Divine Apocalypse) | PROCESSED | INTEGRATED | TESTED |
| cpu_chaos | Envoy of Chaos | T4 | Final Boss • WCT 2006 | Black Luster Soldier - Envoy of the Beginning | eternal_throne (Eternal Throne) | PROCESSED | INTEGRATED | TESTED |
| cpu_t6_master_of_chaos | Master of Chaos | T6 | TIER VI • YAMI YUGI APEX | Red-Eyes Dark Dragoon | eternal_throne (Eternal Throne) | PROCESSED | INTEGRATED | TESTED |
| cpu_t6_emperor_eclipse | Emperor of Eclipse | T6 | TIER VI • CHAOS DRAGON APEX | Chaos Dragon Levianeer | eternal_throne (Eternal Throne) | PROCESSED | INTEGRATED | TESTED |
| cpu_t6_declan_akaba | Declan Akaba | T6 | Sovereign of Dimensions | D/D/D Doom King Armageddon | eternal_throne (Eternal Throne) | PROCESSED | INTEGRATED | TESTED |

## Nguyên tắc & Ghi nhận kiểm tra
- Không động tới glitch đã hoàn thiện (APPROVED).
- Không ghi đè data/player_profile.json, không rebuild đè .exe.
- Tất cả asset mới dùng lại khung Flow-Arena-Kit/01…03, xuất PNG trong suốt cho portrait-frame.png và oard-frame.png, đo rameInset thực tế cho từng ảnh.
- Video loop.mp4: 1080p, 24 fps, 7–8s, camera khóa cố định, tắt tiếng, +faststart, tối ưu ~5 MB nếu chất lượng cho phép.
- Kiểm tra tự động (	est_arena_themes.mjs, 	est_design_system.mjs, 	est_ruleset_eras.mjs) không thay thế kiểm tra mắt thường / FPS trong WebView2.
