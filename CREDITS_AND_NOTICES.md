# Credits, Third-Party Notices & AI Disclosure

## 1. Intellectual Property Disclaimer
- **Yu-Gi-Oh!** and related names, logos, characters, and card designs are trademarks of **Shueisha** and **Konami**.
- **Ultimate Masters Fanmade** is an independent, **free, non-commercial** fan project and is **not** affiliated with, endorsed by, or sponsored by Konami or Shueisha.
- No monetization, ads, paywalls, or paid perks are included.

## 2. Third-Party Open-Source & Community Resources

| Component | Source | License or terms | How Used |
| --- | --- | --- | --- |
| **CardScripts** | https://github.com/ProjectIgnis/CardScripts | **GNU AGPL-3.0** (`COPYING` verified directly in repo root) | Card interaction Lua scripts (bundled under `data/ocg_scripts.zip` / `data/ocg_scripts.json`) |
| **BabelCDB** | https://github.com/ProjectIgnis/BabelCDB | No standalone `LICENSE`/`COPYING` file found at repo root | Card database definitions (`data/ocg_cards.json`, `data/ocg_cards_full.json`) |
| **LFLists** | https://github.com/ProjectIgnis/LFLists | No standalone `LICENSE`/`COPYING` file found at repo root | Banlist files (`data/banlist.json`) |
| **YGOPRODeck** | https://ygoprodeck.com/ | Community API / terms on ygoprodeck.com | Card metadata & artwork references |
| **OCGCore (EDOPro)** | [edo9300/ygopro-core](https://github.com/edo9300/ygopro-core) | [AGPL-3.0-or-later](https://github.com/edo9300/ygopro-core/blob/master/LICENSE) | Duel rules and Lua execution in WebAssembly |
| **ocgcore-wasm 0.1.7** | [n1xx1/ocgcore-wasm](https://github.com/n1xx1/ocgcore-wasm) ([npm package](https://www.npmjs.com/package/ocgcore-wasm/v/0.1.7)) | MIT for the wrapper, with the engine licensed separately above | JavaScript bindings and WebAssembly packaging |

The v1.0.3 release uses the files in `public/js/vendor/ocgcore/`. Eight files, including `ocgcore.sync.wasm`, match the npm package byte for byte. The project ships a modified `index.js`, present in the source history since 2026-12-27. The [npm provenance record](https://registry.npmjs.org/-/npm/v1/attestations/ocgcore-wasm@0.1.7) identifies [ocgcore-wasm 70003ac](https://github.com/n1xx1/ocgcore-wasm/tree/70003ac4ffc55c32f4061d405a926a693ee2cc6a). Its submodules pin [EDOPro core 1e3bcfd](https://github.com/edo9300/ygopro-core/tree/1e3bcfd95560eea7bddd00ef79a13b247d9a6585) and [Lua 5.4.8](https://github.com/lua/lua/tree/6e22fedb74cf0c9b6656e9fce8b7331db847c605).

[Download the v1.0.3 source package](https://github.com/Leohuynh9625/Ultimate-Master-Final/releases/download/v1.0.3/Ultimate-Master-Final-v1.0.3-source.zip) for the Windows app code, Lua card scripts, engine sources and build instructions. The [project repository](https://github.com/Leohuynh9625/yugioh-wct2006-dx/tree/final-overhaul) also contains the client assets.

> **Important:** The verbatim text of **GNU Affero General Public License v3.0 (AGPL-3.0)** is provided in [`LICENSE`](LICENSE) (copied unmodified from `ProjectIgnis/CardScripts/COPYING`). This file summarizes technical license checks for transparency and does not constitute formal legal advice.

## 3. AI-Generated & AI-Assisted Content Disclosure
In the interest of full transparency with players, moderators, and open-source maintainers:
- **Coding assistance:** OpenAI Codex and Google Antigravity were used to assist development, debugging, and iteration.
- **Artwork & visual assets:** Includes AI-generated artwork.
- **Music & audio:** Includes AI-generated music tracks (19 tracks covering menus, duels, and special events).
- All game-direction, balancing, feature integration, and testing decisions were guided by the project author.

## 4. Reporting Attribution or Licensing Issues
If you are a maintainer of any upstream resource listed above and believe an attribution, license notice, or file inclusion needs adjustment, please open an issue on GitHub:
https://github.com/Leohuynh9625/Ultimate-Master-Final/issues

## 5. MIT notice for ocgcore-wasm 0.1.7

```text
MIT License

Copyright (c) 2025 Simone Miraglia

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 6. EDOPro core notice

```text
edo9300's YGOPro script engine
------------------------------

Copyright (C) 2019-2026  Edoardo Lolletti (edo9300)
See version history for a full list of authors.

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published
by the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program (COPYING).  If not, see <https://www.gnu.org/licenses/>.


Modified from Fluorohydride's YGOPro script engine
--------------------------------------------------
https://github.com/Fluorohydride/ygopro-core, lead maintainers DailyShana, mercury233

The MIT License (MIT)

Copyright (c) 2015  Argon Sun (Fluorohydride)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.


Lua
---------------

Lua is licensed under the terms of the MIT license reproduced below.
This means that Lua is free software and can be used for both academic
and commercial purposes at absolutely no cost.

For details and rationale, see https://www.lua.org/license.html .

Copyright © 1994–2019 Lua.org, PUC-Rio.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.  IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## 7. Lua 5.4.8

```text
 Copyright (C) 1994-2025 Lua.org, PUC-Rio.
*
* Permission is hereby granted, free of charge, to any person obtaining
* a copy of this software and associated documentation files (the
* "Software"), to deal in the Software without restriction, including
* without limitation the rights to use, copy, modify, merge, publish,
* distribute, sublicense, and/or sell copies of the Software, and to
* permit persons to whom the Software is furnished to do so, subject to
* the following conditions:
*
* The above copyright notice and this permission notice shall be
* included in all copies or substantial portions of the Software.
*
* THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
* EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
* MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
* IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
* CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
* TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
* SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## 8. [Three.js r170](https://github.com/mrdoob/three.js/tree/r170)

```text
The MIT License

Copyright © 2010-2024 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```
