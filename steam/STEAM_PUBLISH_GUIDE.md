# Publishing Deep Miner on Steam

This folder contains a ready-to-build Electron desktop + Steamworks SDK wrapper around the web game in the parent directory (`../index.html`), including automatic achievement unlocking for `CORE_BREAKER`.

Because Steam publishing involves identity/tax/bank onboarding, Valve's one-time **$100 USD Steam Direct** app fee, Steam Guard 2FA authentication, and binaries compiled with Node.js + `steamcmd`, those steps must be completed under your own Steamworks Partner account.

---

## 1. Steamworks Partner Account & AppID
1. Sign in at <https://partner.steamgames.com/> and enroll in **Steamworks / Steam Direct** (tax/bank verification + **$100 USD App Credit** per game).
2. Reserve your App in Steamworks to obtain:
   - Your **AppID** (e.g. `1234560`)
   - Windows Depot ID (usually `AppID + 1`) & macOS Depot ID (usually `AppID + 2`)
3. In Steamworks → **Stats & Achievements → Achievements**, create an achievement with API Name **`CORE_BREAKER`** (the game automatically calls `window.SteamBridge.unlockAchievement("CORE_BREAKER")` when the player destroys the red center of the 5×5 Planet Core at `5,000 m`). Note that Valve limits new Steamworks titles to 100 Steam-hosted achievements until Store Profile Features unlock, while the full **1,000-achievement pixel grid** works completely offline and online inside the desktop build.
4. Optional (**Steam Cloud**): Under **Cloud → Auto-Cloud**, add Electron's Chromium `Local Storage` folder for `deep-miner` (`com.antonbelski.deepminer`) so Steam syncs saves automatically across PCs.

---

## 2. Install Prerequisites & Build Desktop Executables
Node.js / npm is required locally to package Electron builds:

```bash
brew install node
cd steam
npm install
# Optional: enable Steamworks achievements & overlay integration
npm install steamworks.js
```

Replace the default Spacewar test ID (`480`) when testing or set `STEAM_APP_ID`:
```bash
STEAM_APP_ID=YOUR_STEAM_APP_ID npm start
```
(Create a `steam/steam_appid.txt` containing only your AppID during local testing; do **not** ship `steam_appid.txt` in final Steam depots.)

Build unpacked desktop folders into `steam/dist/`:
```bash
npm run build:steam
```

---

## 3. Upload via SteamPipe (`steamcmd`)
1. Download the Steamworks SDK from Steamworks Partner Dashboard (`tools/ContentBuilder`).
2. Update `steam_scripts/app_build.vdf`, `steam_scripts/depot_build_win.vdf`, and `steam_scripts/depot_build_mac.vdf` with your real `YOUR_STEAM_APP_ID`, `YOUR_WIN_DEPOT_ID`, and `YOUR_MAC_DEPOT_ID`.
3. Run `steamcmd` (enter password + Steam Guard code interactively):
   ```bash
   steamcmd +login YOUR_STEAM_USERNAME +run_app_build "$(pwd)/steam_scripts/app_build.vdf" +quit
   ```
4. Set the **Launch Options** in Steamworks → **Installation → General** (`Deep Miner.exe` for Windows, `Deep Miner.app` for macOS), then publish changes.

---

## 4. Store Page, Build Review & Release
1. Upload required Store graphical assets (Header capsule `920×430`, Small capsule `462×174`, Main capsule `1232×706`, Library capsules, ≥5 gameplay screenshots).
2. Submit both the Store Page and the SteamPipe Build for Valve pre-release review (allow 3–5 business days, and at least 14 days of "Coming Soon" visibility before release).
