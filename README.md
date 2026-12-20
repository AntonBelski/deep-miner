# Deep Miner

A classic 2D pixel-art underground mining expedition built around fuel management, drill-tier gating, hidden teleports, and a **10,000 m mirrored planet**.

- **Play Online (Free):** <https://antonbelski.github.io/deep-miner/>

## Features
- **2,000-Row Mirrored Planet (`10,000 m`):** Dig through 11 distinct geological strata down to **Black Obsidian (`4,505 m–5,000 m`)**, breach the blazing **5×5 Planet Core at `5,000 m`**, and tunnel past it to emerge on the reversed **10,000 m Antipode Surface** (sky & clouds, no surface buildings).
- **20 Minerals + 11 Drill Tiers:** Mine from **Coal** up to **Astral Heart (`$1,350,000`)** and unlock **Drill Lv.11 (`Planetary Core-Breaker`, `$152,000,000`)** to breach Black Obsidian and the Planet Core.
- **Symmetric Teleport Network:** Discover 9 teleports hidden every `~1,000 m` (`±200 m`, including `Core Gate #5` near `~5,000 m`) and track the single closest gate via **Teleport Locator** upgrades.
- **Lightweight Web Engine:** Single `256×128` offscreen sprite atlas, cached `ImageData` minimap, compact RLE saves (~125 KB), dirty-checked DOM HUD updates, and idle/background CPU & audio suspension.
- **Save Anywhere:** Automatic 1-second local auto-save, JSON export/import, and optional Cloud Save recovery codes in **Mining HQ (`Esc`)**.

## Controls
- **`W A S D` / Arrow Keys:** Drive & drill (0.30s directional brace prevents accidental digs when brushing against rock)
- **`E` / `Enter`:** Enter surface buildings, sell/refuel/repair, or warp via Teleports
- **`M`:** Expand/collapse the planet minimap
- **`1`–`4`:** Use Reserve Fuel, Repair Kit, TNT, and Emergency Warp
- **`Esc`:** Open Mining HQ / Save & Export menu

## Steam Desktop Packaging
See [`steam/STEAM_PUBLISH_GUIDE.md`](./steam/STEAM_PUBLISH_GUIDE.md) for the ready-to-build Electron + Steamworks SDK + SteamPipe setup.
