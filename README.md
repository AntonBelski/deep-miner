# Deep Miner

A classic 2D pixel-art underground mining expedition built around fuel management, drill-tier gating, hidden teleports, and a **10,000 m mirrored planet**.

- **Play Online (Free):** <https://antonbelski.github.io/deep-miner/>

## Features
- **2,000-Row Mirrored Planet (`10,000 m`):** Dig through 11 distinct geological strata down to `4,750 m`, cross **250 m of Black Obsidian (`4,755 m–5,000 m`)**, breach the centered blazing **5×5 Planet Core at `5,000 m`**, pass through another **250 m of Black Obsidian**, and tunnel back upward to the reversed **10,000 m Antipode Surface** (sky & clouds, no surface buildings).
- **20 Minerals + Synchronized Planetary Rig Tiers:** Mine from **Coal** up to **Astral Heart (`$1,350,000`)** and unlock matching **Planetary** upgrades (`Drill Bit Lv.11` `$152,000,000`, `9000L Planetary Tank Lv.11` `$142,000,000`, `100-Slot Planetary Vault Lv.7` `$128,000,000`, `Planetary Hyper-Drive Lv.7` `$135,000,000`, `Planetary Aegis Lv.7` `$120,000,000`) — all reflected dynamically on your miner rig and garage border colors.
- **1,000 Achievements Grid:** Track 1,000 logic-based achievements (`T` or HUD `🏆`) across 6 complexity color tiers with live hover inspection and automatic retroactive unlocks on existing saves.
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
