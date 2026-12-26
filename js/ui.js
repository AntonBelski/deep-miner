(function () {
  "use strict";

  const C = window.MinerApp.Config;
  if (window.__MINER_REDIRECTING_V1 || C.IS_V1_TEST_MODE) return;
  const sound = window.MinerApp.soundEngine;
  const MinerGame = window.MinerApp.MinerGame;
  const Ach = window.MinerApp.Achievements;
  const Space = window.MinerApp.Space;
  const Coop = window.MinerApp.Coop;
  const Icons = window.MinerApp.Icons;
  const ico = (name, sz = 14) => (Icons && typeof Icons.icon === "function" ? Icons.icon(name, sz) : "");

  const {
    TILE_SIZE,
    METERS_PER_ROW,
    API_BASE,
    IS_LOCALHOST,
    IS_TEST_MODE,
    TEST_DEFAULT_CASH,
    MINERALS,
    UPGRADE_TRACKS,
    MISSIONS,
    TELEPORT_GATES,
    CASH_DIGIT_COLORS,
    expandIntegerString,
    getCashGroupColor,
    DIFFICULTY_ORDER,
    COOP_DIFFICULTY_ORDER,
    DIFFICULTIES,
    getCoopStripCols,
    getCoopOreMultiplier,
    MAX_SAVE_SLOTS,
    getStratumForRow,
    getUpgradeFamily,
  } = C;

  const FUEL_PRICE_PER_LITER = 3.0;
  const REPAIR_PRICE_PER_HP = 8;

  const canvas = document.getElementById("miner-canvas");
  const game = new MinerGame(canvas);

  let activeShopTab = "upgrades";
  let selectedSaveSlot = null;
  let currentBuildingId = null;
  let achFilterStatus = "all";
  let achFilterCat = "all";
  let achFilterTier = "all";
  let achSelectedIdx = 0;
  let tpSelectedIdx = 0;
  let tpLastMouseX = null;
  let tpLastMouseY = null;
  let tpMapViewMode = "gates"; // "gates" | "planet" | "system"
  let tpMapBodyId = "earth";
  let tpMapRafId = null;
  let tpMapHoverId = null;
  let tpCurrentList = [];
  let tpCurrentCenter = { col: 20, row: 999 };
  let tpCanZoomOutPlanet = false;
  let tpCanZoomOutSystem = false;
  let tpMoonPage = 0;
  let tpMoonPageParent = null;
  let tpWheelAccum = 0;
  let tpWheelLastSwitchAt = 0;
  let tpWheelLastEventAt = 0;
  let tpSearchQuery = "";
  let tpRepeatTimer = null;
  let tpRepeatInterval = null;
  let tpRepeatKey = null;
  let bestiaryFilterCat = "all";
  let bestiarySelectedKey = null;
  let lastSavedFlashAt = 0;

  function hydrateIcons(root = document) {
    if (!Icons || !root || !root.querySelectorAll) return;
    root.querySelectorAll("[data-icon]").forEach((el) => {
      const name = el.dataset.icon;
      const sz = Number(el.dataset.size) || 14;
      const svgHtml = Icons.icon(name, sz);
      if (svgHtml) {
        const tmp = svgHtml.replace(/^<span[^>]*>/, "").replace(/<\/span>$/, "");
        el.innerHTML = tmp;
      }
    });
  }
  function clearTpRepeat() {
    if (tpRepeatTimer) { clearTimeout(tpRepeatTimer); tpRepeatTimer = null; }
    if (tpRepeatInterval) { clearInterval(tpRepeatInterval); tpRepeatInterval = null; }
    tpRepeatKey = null;
  }

  function formatColoredCashHtml(v) {
    const n = Number(v) || 0;
    const neg = n < 0;
    const str = expandIntegerString(v);
    const groups = [];
    for (let i = str.length; i > 0; i -= 3) {
      groups.push(str.slice(Math.max(0, i - 3), i));
    }
    // Item #6: < 1B pure white; >= 1B rightmost 9 digits white, billions start yellow & loop 5 colors
    const spans = [];
    for (let g = groups.length - 1; g >= 0; g--) {
      const col = getCashGroupColor(g, groups.length, "#f8fafc");
      const prefix = g === groups.length - 1 ? (neg ? "-$" : "$") : ",";
      spans.push(`<span class="cash-grp" style="color:${col}">${prefix}${groups[g]}</span>`);
    }
    return spans.join("");
  }

  function formatGaugeNum(v, decimals = 0) {
    const n = Number(v) || 0;
    const abs = Math.abs(n);
    if (abs >= 1e18) return `${(n / 1e18).toFixed(abs >= 1e19 ? 0 : 1)}Qi`;
    if (abs >= 1e15) return `${(n / 1e15).toFixed(abs >= 1e16 ? 0 : 1)}Q`;
    if (abs >= 1e12) return `${(n / 1e12).toFixed(abs >= 1e13 ? 0 : 1)}T`;
    if (abs >= 1e9) return `${(n / 1e9).toFixed(abs >= 1e10 ? 0 : 1)}B`;
    if (abs >= 1e6) return `${(n / 1e6).toFixed(abs >= 1e7 ? 0 : 1)}M`;
    if (abs >= 1e4) return `${(n / 1e3).toFixed(abs >= 1e5 ? 0 : 1)}k`;
    return decimals > 0 ? n.toFixed(decimals) : String(Math.round(n));
  }

  function formatCashShort(v) {
    const n = Number(v) || 0;
    const abs = Math.abs(n);
    if (abs >= 1e18) return `$${(n / 1e18).toFixed(abs >= 1e19 ? 0 : 1)}Qi`;
    if (abs >= 1e15) return `$${(n / 1e15).toFixed(abs >= 1e16 ? 0 : 1)}Q`;
    if (abs >= 1e12) return `$${(n / 1e12).toFixed(abs >= 1e13 ? 0 : 1)}T`;
    if (abs >= 1e9) return `$${(n / 1e9).toFixed(abs >= 1e10 ? 0 : 1)}B`;
    if (abs >= 1e6) return `$${(n / 1e6).toFixed(abs >= 1e7 ? 0 : 1)}M`;
    return `$${Math.round(n).toLocaleString()}`;
  }

  const hudEl = document.getElementById("hud");
  const fullmapBar = document.getElementById("fullmap-bar");
  const fullmapTitle = document.getElementById("fullmap-title");
  const fmJumpCoreBtn = document.getElementById("fm-jump-core");
  const fmZoomPlanetBtn = document.getElementById("fm-zoom-planet");
  const fmZoomSpaceBtn = document.getElementById("fm-zoom-space");
  const btnMap = document.getElementById("btn-map");
  const btnFullMap = document.getElementById("btn-fullmap");
  const welcomeModal = document.getElementById("welcome-modal");
  const buildingModal = document.getElementById("building-modal");
  const bldCard = document.getElementById("bld-card");
  const deathModal = document.getElementById("death-modal");
  const victoryModal = document.getElementById("victory-modal");
  const bldTitle = document.getElementById("bld-title");
  const bldBody = document.getElementById("bld-body");

  const HUD = {
    money: document.getElementById("hud-money"),
    depth: document.getElementById("hud-depth"),
    coordsPanel: document.getElementById("coords-panel"),
    coords: document.getElementById("hud-coords"),
    cargo: document.getElementById("hud-cargo"),
    mission: document.getElementById("hud-mission"),
    fuelFill: document.getElementById("fuel-fill"),
    fuel: document.getElementById("hud-fuel"),
    fuelTick: document.getElementById("fuel-return-tick"),
    lowFuel: document.getElementById("low-fuel-banner"),
    hullFill: document.getElementById("hull-fill"),
    hull: document.getElementById("hud-hull"),
    heatRow: document.getElementById("heat-row"),
    heatFill: document.getElementById("heat-fill"),
    heat: document.getElementById("hud-heat"),
    achCount: document.getElementById("hud-ach-count"),
    bestiaryCount: document.getElementById("hud-bestiary-count"),
    btnBestiary: document.getElementById("btn-bestiary"),
    btnFullscreen: document.getElementById("btn-fullscreen"),
    sideGuide: document.getElementById("side-controls-guide"),
    btnHudSave: document.getElementById("btn-hud-save"),
    btnHudAutoSave: document.getElementById("btn-hud-autosave"),
    btnHudSaveAs: document.getElementById("btn-hud-save-as"),
    diffBadge: document.getElementById("hud-diff-badge"),
    coopPill: document.getElementById("hud-coop-pill"),
    coopPartnerTxt: document.getElementById("coop-partner-txt"),
    btnCoopGift: document.getElementById("btn-coop-gift"),
    btnCoopPing: document.getElementById("btn-coop-ping"),
    dwCtrl: document.getElementById("drill-width-ctrl"),
    dwDec: document.getElementById("dw-dec"),
    dwVal: document.getElementById("dw-val"),
    dwInc: document.getElementById("dw-inc"),
    drillCap: document.getElementById("hud-drill-cap"),
    testAddCash: document.getElementById("btn-test-add-cash"),
    spaceHud: document.getElementById("space-hud"),
    shBody: document.getElementById("sh-body"),
    shAlt: document.getElementById("sh-alt"),
    shSpd: document.getElementById("sh-spd"),
    shGrav: document.getElementById("sh-grav"),
    shFuelWrap: document.getElementById("sh-fuel-wrap"),
    shFuelFill: document.getElementById("sh-fuel-fill"),
    shFuelTxt: document.getElementById("sh-fuel-txt"),
    shWarpWrap: document.getElementById("sh-warp-wrap"),
    shWarpDec: document.getElementById("space-warp-dec"),
    shWarpTxt: document.getElementById("sh-warp-txt"),
    shWarpInc: document.getElementById("space-warp-inc"),
    shFastLand: document.getElementById("space-fast-land"),
    shRescue: document.getElementById("space-rescue"),
    spaceAlert: document.getElementById("space-alert-banner"),
  };
  const hudCache = {};
  function clearHudCache() {
    Object.keys(hudCache).forEach((k) => delete hudCache[k]);
  }

  let rafId = null;
  let needsPausedRender = true;
  let lastTs = performance.now();

  function frame(ts) {
    rafId = null;
    if (document.hidden) return;
    const dt = (ts - lastTs) / 1000;
    lastTs = ts;
    game.update(dt);
    const isZooming = Math.abs(game.worldZoom - game.getTargetWorldZoom()) > 0.0004;
    const hasVisualFx =
      game.particles.length > 0 ||
      game.floatingTexts.length > 0 ||
      game.shakeTimer > 0 ||
      game.player.teleportFlash > 0 ||
      isZooming;
    if (!game.paused || hasVisualFx || needsPausedRender) {
      game.render();
      needsPausedRender = false;
    }
    if (!game.paused || hasVisualFx) {
      rafId = requestAnimationFrame(frame);
    }
  }

  function wakeLoop() {
    needsPausedRender = true;
    if (!document.hidden && rafId === null) {
      lastTs = performance.now();
      rafId = requestAnimationFrame(frame);
    }
  }

  const STD_DPRS = [1, 1.25, 1.5, 1.75, 2, 2.5, 3];
  function closestStdDpr(val) {
    let best = STD_DPRS[0];
    let bestDiff = Math.abs(val - best);
    for (let i = 1; i < STD_DPRS.length; i++) {
      const d = Math.abs(val - STD_DPRS[i]);
      if (d < bestDiff) { bestDiff = d; best = STD_DPRS[i]; }
    }
    return best;
  }

  let _nativeDpr = null;
  let _lastPageZoom = 1;
  function calibrateNativeDpr() {
    if (_nativeDpr !== null) return _nativeDpr;
    const dpr = Number(window.devicePixelRatio) || 1;
    const key = `deep_miner_native_dpr_${window.screen?.width || 0}x${window.screen?.height || 0}`;
    try {
      const cached = Number(sessionStorage.getItem(key));
      if (cached >= 0.75 && cached <= 4) {
        _nativeDpr = cached;
        return _nativeDpr;
      }
    } catch {}
    const ow = Number(window.outerWidth) || 0;
    const iw = Number(window.innerWidth) || 0;
    if (ow > 200 && iw > 200) {
      const ratio = ow / iw;
      const est = dpr / ratio;
      if (Math.abs(ratio - 1) <= 0.06) {
        _nativeDpr = closestStdDpr(dpr);
        try { sessionStorage.setItem(key, String(_nativeDpr)); } catch {}
        return _nativeDpr;
      }
      const snapped = closestStdDpr(est);
      if (Math.abs(est - snapped) <= 0.14) {
        _nativeDpr = snapped;
        try { sessionStorage.setItem(key, String(_nativeDpr)); } catch {}
        return _nativeDpr;
      }
    }
    _nativeDpr = closestStdDpr(dpr);
    return _nativeDpr;
  }

  function computeZoomInvariantCanvasSize(innerW, innerH, curDpr, nativeDpr, vvScale = 1) {
    const safeNative = Math.max(0.5, Number(nativeDpr) || 1);
    const safeCur = Math.max(0.25, Number(curDpr) || safeNative);
    const safeVv = Math.max(0.25, Math.min(5, Number(vvScale) || 1));
    const pageZoom = Math.max(0.25, Math.min(5, (safeCur / safeNative) * safeVv));
    return {
      width: Math.max(320, Math.round((Number(innerW) || 1280) * pageZoom)),
      height: Math.max(240, Math.round((Number(innerH) || 720) * pageZoom)),
      pageZoom,
    };
  }

  function resizeCanvas() {
    const nat = calibrateNativeDpr();
    const curDpr = Number(window.devicePixelRatio) || nat;
    const vvScale = window.visualViewport?.scale || 1;
    const sz = computeZoomInvariantCanvasSize(window.innerWidth, window.innerHeight, curDpr, nat, vvScale);
    _lastPageZoom = sz.pageZoom;
    canvas.width = sz.width;
    canvas.height = sz.height;
    if (game.mapMode === 2 && !fullmapBar.classList.contains("hidden")) {
      const rect = fullmapBar.getBoundingClientRect();
      if (rect.bottom > 0) game._fullMapTopPx = Math.ceil((rect.bottom + 8) * sz.pageZoom);
    }
    wakeLoop();
  }
  resizeCanvas();
  window.addEventListener("resize", resizeCanvas);
  if (window.visualViewport && typeof window.visualViewport.addEventListener === "function") {
    window.visualViewport.addEventListener("resize", resizeCanvas);
  }
  function watchDprChange() {
    if (typeof window.matchMedia !== "function") return;
    const dpr = Number(window.devicePixelRatio) || 1;
    try {
      const mq = window.matchMedia(`(resolution: ${dpr}dppx)`);
      const onChange = () => {
        resizeCanvas();
        watchDprChange();
      };
      if (typeof mq.addEventListener === "function") mq.addEventListener("change", onChange, { once: true });
      else if (typeof mq.addListener === "function") mq.addListener(onChange);
    } catch {}
  }
  watchDprChange();

  function syncFullMapBar() {
    const isFullScreenMap = !!game.fullMapOpen;
    hudEl.classList.toggle("fullmap-active", isFullScreenMap);
    fullmapBar.classList.toggle("hidden", !isFullScreenMap);
    btnMap.classList.toggle("active", (game.cornerMapMode || 0) > 0);
    if (btnFullMap) btnFullMap.classList.toggle("active", isFullScreenMap);
    if (isFullScreenMap) {
      const isSpaceMap = !!game.state.spaceUnlocked || game.flight.active || game.getActiveBody().id !== "earth";
      fmZoomPlanetBtn?.classList.toggle("hidden", !isSpaceMap);
      fmZoomSpaceBtn?.classList.toggle("hidden", !isSpaceMap);
      if (isSpaceMap) {
        fullmapTitle.innerHTML = `${ico("globe", 14)} PLANET &amp; SPACE MAP · [WHEEL / + / -] Zoom · [WASD / DRAG] Pan`;
        fmJumpCoreBtn.innerHTML = `${ico("center", 13)} Center`;
        fmJumpCoreBtn.title = "Center on Rig / Planet";
      } else {
        const b = game.getMapBounds();
        const visMaxM = (b.maxVisibleRow + 1) * METERS_PER_ROW;
        const scope = `VISIBLE ${b.visR0 * METERS_PER_ROW}m – ${visMaxM.toLocaleString()}m`;
        fullmapTitle.innerHTML = `${ico("map", 14)} ${scope} · [W/S / UP/DN / WHEEL] Pan`;
        const coreVisible = b.visR0 <= C.CORE_CENTER.row - 2 && b.maxVisibleRow >= C.CORE_CENTER.row - 2;
        fmJumpCoreBtn.innerHTML = coreVisible ? `${ico("flame", 13)} Core` : `${ico("arrowDown", 13)} Deepest`;
        fmJumpCoreBtn.title = coreVisible ? "Jump to Planet Core (End)" : "Jump to Deepest Visible Point (End)";
      }
      const rect = fullmapBar.getBoundingClientRect();
      if (rect.bottom > 0) game._fullMapTopPx = Math.ceil(rect.bottom + 8);
    }
  }

  function showToast(title, msg, kind = "info", durationMs = 3400) {
    const box = document.getElementById("toast-box");
    while (box.children.length >= 5) {
      box.firstElementChild.remove();
    }
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    el.innerHTML = `<strong>${title}</strong><span>${msg}</span>`;
    box.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, durationMs);
  }

  function refreshHUD() {
    const st = game.state;
    const stats = game.getStats();
    const depthM = game.getDepthMeters();
    const row = Math.max(0, game.player.row);
    const isAntipode = game.player.row >= C.GRID_ROWS - 1;
    const stratum = game.getCurrentStratum();

    const moneyTxt = `$${st.money.toLocaleString()}`;
    if (hudCache.money !== moneyTxt) {
      hudCache.money = moneyTxt;
      HUD.money.innerHTML = formatColoredCashHtml(st.money);
    }

    const body = game.getActiveBody();
    const effW = game.getEffectiveDrillWidth ? game.getEffectiveDrillWidth(body) : 1;
    const widthSuffix = effW > 1 ? ` · ${effW}×` : "";
    const depthTxt = game.flight.active
      ? `IN FLIGHT · SPACE`
      : body.id !== "earth"
      ? `${depthM.toLocaleString()} m · ${body.name}${widthSuffix}`
      : isAntipode && !st.spaceUnlocked
      ? `${depthM} m · Antipode Surface${widthSuffix}`
      : `${depthM} m · ${stratum.name}${widthSuffix}`;
    if (hudCache.depth !== depthTxt) {
      hudCache.depth = depthTxt;
      HUD.depth.textContent = depthTxt;
    }

    if (HUD.coordsPanel && HUD.coords) {
      const showCoords = !!st.spaceUnlocked && !game.flight.active;
      if (hudCache.showCoords !== showCoords) {
        hudCache.showCoords = showCoords;
        HUD.coordsPanel.classList.toggle("hidden", !showCoords);
      }
      if (showCoords && game.getBodyCoords) {
        const coords = game.getBodyCoords();
        const cTxt = `X: ${coords.x >= 0 ? "+" : ""}${coords.x} · Y: ${coords.y >= 0 ? "+" : ""}${coords.y}`;
        if (hudCache.coords !== cTxt) {
          hudCache.coords = cTxt;
          HUD.coords.textContent = cTxt;
        }
      }
    }

    const usedSlots = game.getCargoUsedSlots();
    const cargoTxt = `${usedSlots} / ${stats.maxCargo}`;
    if (hudCache.cargo !== cargoTxt) {
      hudCache.cargo = cargoTxt;
      HUD.cargo.textContent = cargoTxt;
    }

    let nextMission = null;
    for (let i = 0; i < MISSIONS.length; i++) {
      if (!st.completedMissions.includes(MISSIONS[i].id)) {
        nextMission = MISSIONS[i];
        break;
      }
    }
    const missionTxt = nextMission
      ? `Mission: ${nextMission.name} (+$${nextMission.reward.toLocaleString()})`
      : "All Missions Complete!";
    if (hudCache.mission !== missionTxt) {
      hudCache.mission = missionTxt;
      HUD.mission.textContent = missionTxt;
    }

    const fuelPct = `${Math.max(0, Math.min(100, (st.fuel / stats.maxFuel) * 100)).toFixed(1)}%`;
    const estReturn = game.getEstimatedReturnFuel();
    const lowFuel = game.player.row >= 0 && !isAntipode && st.fuel <= Math.max(estReturn, stats.maxFuel * 0.22);
    const fuelTxt = `${formatGaugeNum(st.fuel, 1)} / ${formatGaugeNum(stats.maxFuel, 0)} L`;

    if (hudCache.fuelPct !== fuelPct) {
      hudCache.fuelPct = fuelPct;
      HUD.fuelFill.style.width = fuelPct;
    }
    if (hudCache.lowFuel !== lowFuel) {
      hudCache.lowFuel = lowFuel;
      HUD.fuelFill.classList.toggle("danger", lowFuel);
      HUD.lowFuel.classList.toggle("hidden", !lowFuel);
    }
    if (hudCache.fuel !== fuelTxt) {
      hudCache.fuel = fuelTxt;
      HUD.fuel.textContent = fuelTxt;
    }

    const estRatio = estReturn / Math.max(1, stats.maxFuel);
    const showTick = estReturn > 0 && estReturn < stats.maxFuel && st.fuel > estReturn && estRatio >= 0.04;
    if (hudCache.showTick !== showTick) {
      hudCache.showTick = showTick;
      HUD.fuelTick.classList.toggle("hidden", !showTick);
    }
    if (showTick) {
      const tickLeft = `${Math.min(98, (estReturn / stats.maxFuel) * 100).toFixed(1)}%`;
      if (hudCache.tickLeft !== tickLeft) {
        hudCache.tickLeft = tickLeft;
        HUD.fuelTick.style.left = tickLeft;
      }
    }

    const hullRawPct = Math.max(0, Math.min(100, (st.hull / stats.maxHull) * 100));
    const hullPct = `${hullRawPct.toFixed(1)}%`;
    const hullDanger = hullRawPct < 30;
    const hullTxt = `${formatGaugeNum(Math.ceil(st.hull), 0)} / ${formatGaugeNum(stats.maxHull, 0)}`;
    if (hudCache.hullPct !== hullPct) {
      hudCache.hullPct = hullPct;
      HUD.hullFill.style.width = hullPct;
    }
    if (hudCache.hullDanger !== hullDanger) {
      hudCache.hullDanger = hullDanger;
      HUD.hullFill.classList.toggle("danger", hullDanger);
    }
    if (hudCache.hull !== hullTxt) {
      hudCache.hull = hullTxt;
      HUD.hull.textContent = hullTxt;
    }

    const showHeat = st.heat > 1;
    if (hudCache.showHeat !== showHeat) {
      hudCache.showHeat = showHeat;
      HUD.heatRow.classList.toggle("hidden", !showHeat);
    }
    if (showHeat) {
      const heatPct = `${Math.min(100, st.heat).toFixed(1)}%`;
      const heatTxt = `${Math.round(st.heat)}% HEAT`;
      if (hudCache.heatPct !== heatPct) {
        hudCache.heatPct = heatPct;
        HUD.heatFill.style.width = heatPct;
      }
      if (hudCache.heat !== heatTxt) {
        hudCache.heat = heatTxt;
        HUD.heat.textContent = heatTxt;
      }
    }

    if (HUD.bestiaryCount) {
      const bCnt = String(Object.keys(st.blocksBestiary || {}).length);
      if (hudCache.bestiaryCnt !== bCnt) {
        hudCache.bestiaryCnt = bCnt;
        HUD.bestiaryCount.textContent = bCnt;
      }
    }

    if (HUD.sideGuide) {
      const sg = game.sideGuideState;
      const showSg = !!(sg && sg.active && !sg.dismissed && !game.paused && !game.fullMapOpen && !game.flight.active);
      HUD.sideGuide.classList.toggle("hidden", !showSg);
      if (showSg) {
        const q = sg.quad || "bottom";
        let sgHtml = "";
        if (q === "left") {
          sgHtml = `<strong>ROTATED CONTROLS (WEST)</strong><br/>Press <kbd>W</kbd>/<kbd>S</kbd> to walk along surface · Press <kbd>D</kbd> to dig inward<br/><span style="color:#94a3b8;">Keep holding the same key across corners to run non-stop!</span>`;
        } else if (q === "right") {
          sgHtml = `<strong>ROTATED CONTROLS (EAST)</strong><br/>Press <kbd>W</kbd>/<kbd>S</kbd> to walk along surface · Press <kbd>A</kbd> to dig inward<br/><span style="color:#94a3b8;">Keep holding the same key across corners to run non-stop!</span>`;
        } else {
          sgHtml = `<strong>ROTATED CONTROLS (SOUTH)</strong><br/>Press <kbd>A</kbd>/<kbd>D</kbd> to walk along surface · Press <kbd>W</kbd> to dig inward<br/><span style="color:#94a3b8;">Controls rotate to match the ground on all 4 sides.</span>`;
        }
        if (sg.primaryPressed && sg.fadeTimer > 0) {
          sgHtml += `<div style="color:#4ade80;margin-top:4px;font-size:10px;">Got it! Hiding in ${Math.ceil(sg.fadeTimer)}s...</div>`;
        }
        if (hudCache.sgHtml !== sgHtml) {
          hudCache.sgHtml = sgHtml;
          HUD.sideGuide.innerHTML = sgHtml;
        }
      }
    }

    if (HUD.achCount) {
      const counts = Ach.getCombinedCounts ? Ach.getCombinedCounts(st, game.achBits) : { unlocked: game.achUnlockedCount, total: Ach.ACHIEVEMENTS.length };
      const achTxt = `${counts.unlocked}/${counts.total}`;
      if (hudCache.achTxt !== achTxt) {
        hudCache.achTxt = achTxt;
        HUD.achCount.textContent = achTxt;
      }
    }

    if (HUD.spaceHud && Space) {
      const showSpaceHud =
        !!st.spaceUnlocked &&
        (game.flight.active || st.currentBodyId !== "earth" || stats.canFly || stats.maxSpaceFuel > 0);
      HUD.spaceHud.classList.toggle("hidden", !showSpaceHud);
      if (showSpaceHud) {
        const gInfo = game.flight.active
          ? Space.computeSpaceGravity(game.flight.x, game.flight.y)
          : null;
        const body = game.flight.active ? gInfo.nearestBody : game.getActiveBody();
        const altM = game.flight.active ? game.formatSpaceDist(Math.max(0, gInfo.nearestSurfaceDist)) : "Surface";
        const spd = game.flight.active ? Math.hypot(game.flight.vx, game.flight.vy) : 0;
        const gravG = game.flight.active ? (gInfo.gMag / Space.GRAVITY_UNIT) : body.g0;
        HUD.shBody.innerHTML = `${ico("planet", 12)} ${body.name}`;
        HUD.shAlt.textContent = game.flight.active ? `Alt: ${altM}` : `Grav: ${body.g0}g`;
        HUD.shSpd.textContent = `Spd: ${spd.toFixed(1)} blk/s`;
        HUD.shGrav.textContent = `Pull: ${gravG.toFixed(2)}g`;

        const sfMax = Math.max(0, stats.maxSpaceFuel || 0);
        const sfCur = Math.max(0, Math.min(sfMax || 999999, st.spaceFuel || 0));
        HUD.shFuelFill.style.width = `${sfMax > 0 ? Math.min(100, (sfCur / sfMax) * 100).toFixed(1) : 0}%`;
        HUD.shFuelTxt.textContent = `${formatGaugeNum(Math.round(sfCur), 0)} / ${formatGaugeNum(sfMax, 0)} sF`;
        const canWarp = game.flight.active && (stats.maxWarpIdx || 0) > 0;
        const showActionBtns = game.flight.active && (canWarp || !!game.flight.canInstantLand || (st.spaceFuel || 0) <= 0.1);
        HUD.shWarpWrap.classList.toggle("hidden", !showActionBtns);
        if (HUD.shWarpDec) HUD.shWarpDec.classList.toggle("hidden", !canWarp);
        if (HUD.shWarpTxt) {
          HUD.shWarpTxt.classList.toggle("hidden", !canWarp);
          if (canWarp) {
            const wMult = Space.WARP_STEPS[game.flight.warpIdx || 0] || 1;
            HUD.shWarpTxt.textContent = `WARP ${wMult.toLocaleString()}×`;
          }
        }
        if (HUD.shWarpInc) HUD.shWarpInc.classList.toggle("hidden", !canWarp);
        if (HUD.shFastLand) {
          HUD.shFastLand.classList.toggle("hidden", !(game.flight.active && game.flight.canInstantLand));
        }
        if (HUD.shRescue) {
          HUD.shRescue.classList.toggle("hidden", !(game.flight.active && (st.spaceFuel || 0) <= 0.1));
        }
        let alertTxt = "";
        if (game.flight.active && game.flight.coronaWarn && !(stats.solarShield && stats.solarHull)) {
          alertTxt = "LETHAL SOLAR CORONA! NEED HELIOS CORONA SHIELD & SOLAR FRAME OR RETREAT!";
        } else if (game.flight.active && game.flight.crashWarn) {
          alertTxt = `APPROACHING ${game.flight.crashWarn.bodyName.toUpperCase()} AT ${game.flight.crashWarn.speed.toFixed(1)} blk/s — HOLD [SPACE] TO RETRO-BRAKE (< 8.5)!`;
        }
        HUD.spaceAlert.classList.toggle("hidden", !alertTxt);
        if (alertTxt) HUD.spaceAlert.textContent = alertTxt;
      }
    }

    if (HUD.btnHudSave) {
      const justSaved = Date.now() - lastSavedFlashAt < 2000;
      const dirty = !!game.saveDirty;
      const html = justSaved
        ? `${ico("check", 12)} SAVED`
        : IS_TEST_MODE
          ? `${ico("save", 12)} TEST SAVE`
          : dirty ? `${ico("save", 12)} SAVE*` : `${ico("save", 12)} SAVE`;
      if (hudCache.btnHudSave !== html) {
        hudCache.btnHudSave = html;
        HUD.btnHudSave.innerHTML = html;
      }
      HUD.btnHudSave.title = "Save to active slot now";
      HUD.btnHudSave.classList.toggle("unsaved", dirty && !justSaved && !IS_TEST_MODE);
      HUD.btnHudSave.classList.toggle("just-saved", justSaved);
      HUD.btnHudSave.classList.toggle("test-mode", IS_TEST_MODE);
    }
    if (HUD.btnHudAutoSave) {
      const locked = !!(game.isCanonicalIronman && game.isCanonicalIronman());
      const autoOn = !!(game.isAutoSaveEnabled && game.isAutoSaveEnabled());
      const aHtml = locked ? `${ico("lock", 12)} AUTO: ON` : autoOn ? `${ico("autosave", 12)} AUTO: ON` : `${ico("autosave", 12)} AUTO: OFF`;
      if (hudCache.btnHudAutoSave !== aHtml) {
        hudCache.btnHudAutoSave = aHtml;
        HUD.btnHudAutoSave.innerHTML = aHtml;
      }
      HUD.btnHudAutoSave.title = locked
        ? "Canonical Ironman: Auto-Save (1s) cannot be disabled!"
        : autoOn
          ? "Auto-Save (1s) is ON — click to disable in real time"
          : "Auto-Save (1s) is OFF — click to enable in real time";
      HUD.btnHudAutoSave.classList.toggle("ironman-locked", locked);
      HUD.btnHudAutoSave.classList.toggle("auto-on", autoOn && !locked);
      HUD.btnHudAutoSave.classList.toggle("auto-off", !autoOn && !locked);
    }
    if (HUD.diffBadge) {
      const dDef = game.getDifficultyDef ? game.getDifficultyDef() : DIFFICULTIES.canonical;
      const dTxt = dDef.name.toUpperCase();
      if (hudCache.diffTxt !== dTxt) {
        hudCache.diffTxt = dTxt;
        HUD.diffBadge.textContent = dTxt;
        HUD.diffBadge.style.borderColor = dDef.color;
        HUD.diffBadge.style.color = dDef.color;
      }
    }
    if (HUD.coopPill) {
      const inCoop = !!st.isCoop;
      HUD.coopPill.classList.toggle("hidden", !inCoop);
      if (inCoop && HUD.coopPartnerTxt) {
        const players = game.coopPlayers ? Array.from(game.coopPlayers.values()) : [];
        const onlinePlayers = players.filter((p) => p && p.online);
        let pHtml = `<span style="display:inline-block;width:7px;height:7px;background:#facc15;margin-right:4px;"></span>Waiting...`;
        if (onlinePlayers.length === 1) {
          const pt = onlinePlayers[0];
          pHtml = `<span style="display:inline-block;width:7px;height:7px;background:#4ade80;margin-right:4px;"></span>${pt.nickname || "Partner"}${pt.bodyId ? ` (${pt.bodyId})` : ""}`;
        } else if (onlinePlayers.length > 1) {
          pHtml = `<span style="display:inline-block;width:7px;height:7px;background:#4ade80;margin-right:4px;"></span>${onlinePlayers.length + 1}/${st.coopMaxPlayers || onlinePlayers.length + 1} online`;
        } else if (players.length > 0) {
          pHtml = `<span style="display:inline-block;width:7px;height:7px;background:#94a3b8;margin-right:4px;"></span>${players[0].nickname || "Partner"} (offline)`;
        }
        if (hudCache.coopTxt !== pHtml) {
          hudCache.coopTxt = pHtml;
          HUD.coopPartnerTxt.innerHTML = pHtml;
        }
      }
    }

    if (HUD.dwCtrl && game.getMaxAvailableDrillWidth) {
      const maxW = game.getMaxAvailableDrillWidth(body);
      const showDw = maxW > 1;
      if (hudCache.showDw !== showDw) {
        hudCache.showDw = showDw;
        HUD.dwCtrl.classList.toggle("hidden", !showDw);
      }
      if (showDw) {
        const dwTxt = `${effW}b`;
        if (hudCache.dwTxt !== dwTxt) {
          hudCache.dwTxt = dwTxt;
          HUD.dwVal.textContent = dwTxt;
        }
        if (HUD.dwDec) HUD.dwDec.disabled = effW <= 1;
        if (HUD.dwInc) HUD.dwInc.disabled = effW >= maxW;
      }
    }

    if (HUD.drillCap) {
      const showCap = (stats.drillWidth || 1) > 1 || !!st.spaceUnlocked || body.id !== "earth";
      if (hudCache.showCap !== showCap) {
        hudCache.showCap = showCap;
        HUD.drillCap.classList.toggle("hidden", !showCap);
      }
      if (showCap) {
        const capTxt = `${body.name} Cap: ${body.maxDrillWidth || 5}×`;
        if (hudCache.capTxt !== capTxt) {
          hudCache.capTxt = capTxt;
          HUD.drillCap.textContent = capTxt;
        }
      }
    }
  }

  function updateBuildingPrompt(b) {
    const el = document.getElementById("building-prompt");
    if (!b) {
      el.classList.add("hidden");
      return;
    }
    if (b.id === "teleport") {
      if (game.state.currentBodyId !== "earth") {
        const isCosmicUnder = !!(b.gateId && b.gateId.startsWith("cosmic:") && !b.gateId.includes("_surf_"));
        const destHint = isCosmicUnder ? `${game.getActiveBody().name} Surface Gate` : "Earth Surface";
        el.innerHTML = `${ico("portal", 13)} [E / ENTER] ${b.label} — Fast Travel Network (ENTER -> ${destHint})`;
        el.classList.remove("hidden");
        return;
      }
      if (game.player.row >= 0) {
        el.innerHTML = `${ico("portal", 13)} [E / ENTER] ${b.label} — Warp to Upper Top Base (0m)`;
        el.classList.remove("hidden");
        return;
      }
      const nodes = game.getAvailableTeleportNodes();
      const moonGate = nodes.find((n) => n.id === "body:moon");
      const underground = nodes
        .filter((n) => (n.bodyId || "earth") === "earth" && !n.isSurface)
        .sort((a, b) => (b.coreDepthM - a.coreDepthM) || (a.index - b.index));
      let hint = "Fast Travel Network (0 Underground Gates Found)";
      if (underground.length === 1) {
        hint = `Instant Warp -> ${underground[0].name}`;
      } else if (underground.length >= 2) {
        hint = `Warp Hub (ENTER -> Deepest: ${underground[0].name})`;
      } else if (moonGate) {
        hint = `Warp Hub (ENTER -> ${moonGate.name})`;
      }
      el.innerHTML = `${ico("portal", 13)} [E / ENTER] ${b.label} — ${hint}`;
      el.classList.remove("hidden");
      return;
    }
    el.innerHTML = `${ico("pickaxe", 13)} [E / ENTER] ${b.label} — ${b.subtitle || b.short}`;
    el.classList.remove("hidden");
  }

  const SPACE_FUEL_PRICE_PER_UNIT = 25;

  function performRefuelAction() {
    const st = game.state;
    const stats = game.getStats();
    const missing = Math.max(0, stats.maxFuel - st.fuel);
    const spMissing = st.spaceUnlocked && stats.maxSpaceFuel > 0 ? Math.max(0, stats.maxSpaceFuel - (st.spaceFuel || 0)) : 0;
    if (missing < 0.2 && spMissing < 0.1) return false;
    let didAny = false;

    if (missing >= 0.2) {
      const fullCost = Math.ceil(missing * FUEL_PRICE_PER_LITER);
      if (st.money >= fullCost) {
        st.money -= fullCost;
        st.fuel = stats.maxFuel;
        didAny = true;
      } else if (st.money >= 1) {
        const liters = Math.min(missing, st.money / FUEL_PRICE_PER_LITER);
        st.fuel = Math.min(stats.maxFuel, st.fuel + liters);
        st.money = 0;
        didAny = true;
      }
    }
    if (spMissing >= 0.1 && st.money >= Math.min(SPACE_FUEL_PRICE_PER_UNIT, Math.ceil(spMissing * SPACE_FUEL_PRICE_PER_UNIT))) {
      const spCost = Math.ceil(spMissing * SPACE_FUEL_PRICE_PER_UNIT);
      if (st.money >= spCost) {
        st.money -= spCost;
        st.spaceFuel = stats.maxSpaceFuel;
      } else {
        const units = Math.floor(st.money / SPACE_FUEL_PRICE_PER_UNIT);
        st.spaceFuel = Math.min(stats.maxSpaceFuel, (st.spaceFuel || 0) + units);
        st.money -= units * SPACE_FUEL_PRICE_PER_UNIT;
      }
      didAny = true;
    }

    if (!didAny) {
      sound.playDenied();
      showToast("Not Enough Cash", "Sell minerals at the Ore Smelter to buy fuel!", "warn");
      return false;
    }
    sound.playRefuel();
    game.markSaveDirty();
    refreshHUD();
    renderBuildingModal();
    return true;
  }

  function performSellAll() {
    const st = game.state;
    if (st.cargo.length === 0) return false;
    let totalVal = 0;
    const grouped = {};
    for (let i = 0; i < st.cargo.length; i++) {
      const it = st.cargo[i];
      totalVal += it.value;
      st.mineralsSold[it.id] = (st.mineralsSold[it.id] || 0) + 1;
      if (!grouped[it.id]) {
        grouped[it.id] = { id: it.id, name: it.name, value: it.value, color: it.color, count: 0, total: 0 };
      }
      grouped[it.id].count++;
      grouped[it.id].total += it.value;
    }
    const sortedGroups = Object.values(grouped).sort((a, b) => a.value - b.value || a.name.localeCompare(b.name));
    if (typeof game.queueSoldOreFloatTexts === "function") {
      game.queueSoldOreFloatTexts(sortedGroups);
    }
    st.money += totalVal;
    st.totalEarned += totalVal;
    st.maxSaleValue = Math.max(st.maxSaleValue || 0, totalVal);
    st.cargo = [];
    sound.playCash();
    game.checkMissions();
    game.checkAchievements(false);
    game.markSaveDirty();
    refreshHUD();
    renderBuildingModal();
    showToast("Minerals Sold!", `Cashed in +$${totalVal.toLocaleString()}!`, "good");
    return true;
  }

  function performRepairAction() {
    const st = game.state;
    const stats = game.getStats();
    const missing = Math.max(0, stats.maxHull - st.hull);
    if (missing < 0.5) return false;
    const fullCost = Math.ceil(missing * REPAIR_PRICE_PER_HP);
    if (st.money >= fullCost) {
      st.money -= fullCost;
      st.hull = stats.maxHull;
    } else if (st.money >= REPAIR_PRICE_PER_HP) {
      const hp = Math.floor(st.money / REPAIR_PRICE_PER_HP);
      st.money -= hp * REPAIR_PRICE_PER_HP;
      st.hull = Math.min(stats.maxHull, st.hull + hp);
    } else {
      sound.playDenied();
      showToast("Not Enough Cash", `Need at least $${REPAIR_PRICE_PER_HP} per HP to repair!`, "warn");
      return false;
    }
    sound.playRepair();
    game.markSaveDirty();
    refreshHUD();
    renderBuildingModal();
    return true;
  }

  function openBuilding(id) {
    if (id === "teleport") {
      const allNodes = game.getAvailableTeleportNodes();
      const hasBodyGates = allNodes.some((n) => n.isSpaceGate);
      if (game.state.currentBodyId !== "earth") {
        // On Moon/Planets: always open the Teleport modal so Earth<->Moon<->Planet selection is visible
      } else if (game.player.row >= 0) {
        game.warpToTeleportNode("surface");
        refreshHUD();
        wakeLoop();
        return;
      } else if (!hasBodyGates) {
        const underground = allNodes
          .filter((n) => !n.isSurface)
          .sort((a, b) => (b.coreDepthM - a.coreDepthM) || (a.index - b.index));
        if (underground.length === 1) {
          game.warpToTeleportNode(underground[0].id);
          refreshHUD();
          wakeLoop();
          return;
        }
      }
    }
    currentBuildingId = id;
    if (id === "saves") {
      selectedSaveSlot = game.getActiveSlotIndex() ?? 0;
    }
    if (id === "teleport") {
      tpSelectedIdx = -1;
      tpLastMouseX = null;
      tpLastMouseY = null;
      tpMapViewMode = "gates";
      tpMapBodyId = game.getActiveBody().id;
      tpMapHoverId = null;
      tpSearchQuery = "";
    }
    clearTpRepeat();
    game.paused = true;
    game.modalOpen = true;
    game.keys = {};
    game.clearPathState();
    bldCard.classList.toggle("wide-ach", id === "achievements" || id === "bestiary" || (id === "teleport" && !!game.state.spaceUnlocked));
    bldCard.classList.toggle("wide-hq", id === "hq" || id === "saves");
    bldCard.classList.toggle("wide-smelter", id === "sell");
    buildingModal.classList.remove("hidden");
    renderBuildingModal();
    wakeLoop();
  }

  function closeBuildingModal() {
    if (tpMapRafId !== null) {
      cancelAnimationFrame(tpMapRafId);
      tpMapRafId = null;
    }
    clearTpRepeat();
    currentBuildingId = null;
    buildingModal.classList.remove("hidden");
    buildingModal.classList.add("hidden");
    bldCard.classList.remove("wide-ach");
    bldCard.classList.remove("wide-hq");
    bldCard.classList.remove("wide-smelter");
    bldBody.innerHTML = "";
    game.modalOpen = false;
    game.paused =
      !welcomeModal.classList.contains("hidden") ||
      !deathModal.classList.contains("hidden") ||
      !victoryModal.classList.contains("hidden");
    wakeLoop();
  }

  function renderBuildingModal() {
    if (!currentBuildingId) return;
    const st = game.state;
    const stats = game.getStats();

    if (currentBuildingId === "fuel") {
      bldTitle.innerHTML = `${ico("fuel", 16)} FUEL STATION`;
      const missing = Math.max(0, stats.maxFuel - st.fuel);
      const fullCost = Math.ceil(missing * FUEL_PRICE_PER_LITER);
      const can10 = Math.min(missing, 10);
      const cost10 = Math.ceil(can10 * FUEL_PRICE_PER_LITER);

      const spMissing = st.spaceUnlocked && stats.maxSpaceFuel > 0 ? Math.max(0, stats.maxSpaceFuel - (st.spaceFuel || 0)) : 0;
      const spCost = Math.ceil(spMissing * SPACE_FUEL_PRICE_PER_UNIT);
      const spMinCost = Math.min(SPACE_FUEL_PRICE_PER_UNIT, Math.max(1, spCost));
      const spEnterBadge = missing < 0.2 && spMissing >= 0.1 ? " [ENTER]" : "";
      const spRow = st.spaceUnlocked && stats.maxSpaceFuel > 0
        ? `<div class="row-card" style="border-color:#00e5a0;">
            <div class="row-card-info">
              <h4>${ico("rocket", 13)} Space Fuel Reserve: ${formatGaugeNum(st.spaceFuel || 0, 0)} / ${formatGaugeNum(stats.maxSpaceFuel, 0)} sF</h4>
              <p>Propellant Price: $${SPACE_FUEL_PRICE_PER_UNIT} per unit · Refilled on <strong>ENTER</strong></p>
            </div>
            <button class="cta-btn action-cash-btn space-border" id="act-spfuel-full" ${spMissing < 0.1 || st.money < spMinCost ? "disabled" : ""}><div>FILL SPACE${spEnterBadge}</div><div class="cash-price-line">${formatColoredCashHtml(spCost)}</div></button>
          </div>`
        : "";

      const fuelBtnLabel = st.money >= fullCost ? "FILL FULL [ENTER]" : "TOP UP [ENTER]";
      const fuelBtnVal = st.money >= fullCost ? fullCost : Math.floor(st.money);
      bldBody.innerHTML = `
        <div class="row-card">
          <div class="row-card-info">
            <h4>Tank Level: ${formatGaugeNum(st.fuel, 1)} / ${formatGaugeNum(stats.maxFuel, 0)} L</h4>
            <p>Price: $${FUEL_PRICE_PER_LITER.toFixed(2)} per Liter · Press <strong>ENTER</strong> to refuel</p>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <button class="cta-btn" id="act-fuel-10" ${missing < 0.2 || st.money < cost10 ? "disabled" : ""}>+10 L ($${formatGaugeNum(cost10, 0)})</button>
            <button class="cta-btn action-cash-btn" id="act-fuel-full" ${missing < 0.2 || st.money < 1 ? "disabled" : ""}><div>${fuelBtnLabel}</div><div class="cash-price-line">${formatColoredCashHtml(fuelBtnVal)}</div></button>
          </div>
        </div>
        ${spRow}
      `;

      const bSpFull = document.getElementById("act-spfuel-full");
      if (bSpFull) bSpFull.onclick = () => performRefuelAction();

      const b10 = document.getElementById("act-fuel-10");
      if (b10) b10.onclick = () => {
        st.money -= cost10;
        st.fuel = Math.min(stats.maxFuel, st.fuel + can10);
        sound.playRefuel();
        game.markSaveDirty();
        refreshHUD();
        renderBuildingModal();
      };
      const bFull = document.getElementById("act-fuel-full");
      if (bFull) bFull.onclick = () => performRefuelAction();
    } else if (currentBuildingId === "sell") {
      bldTitle.innerHTML = `${ico("smelter", 16)} ORE SMELTER &amp; PROCESSING`;
      const grouped = {};
      let totalVal = 0;
      for (let i = 0; i < st.cargo.length; i++) {
        const item = st.cargo[i];
        totalVal += item.value;
        if (!grouped[item.id]) {
          grouped[item.id] = { ...item, count: 0, total: 0 };
        }
        grouped[item.id].count++;
        grouped[item.id].total += item.value;
      }
      const list = Object.values(grouped).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));

      bldBody.innerHTML = `
        <div class="row-card">
          <div class="row-card-info">
            <h4>Cargo Bay: ${game.getCargoUsedSlots()} / ${stats.maxCargo} slots (${st.cargo.length} ores)</h4>
            <p>Total Shipment Value: <strong>${formatColoredCashHtml(totalVal)}</strong> · Press <strong>ENTER</strong> to sell</p>
          </div>
          <button class="cta-btn action-cash-btn" id="act-sell-all" ${st.cargo.length === 0 ? "disabled" : ""}><div>${ico("coin", 12)} SELL ALL [ENTER]</div><div class="cash-price-line">${formatColoredCashHtml(totalVal)}</div></button>
        </div>
        ${
          list.length === 0
            ? `<p style="color:#94a3b8;text-align:center;margin:10px 0;">Your cargo hold is empty — dig underground to extract minerals!</p>`
            : list
                .map(
                  (g) => `
                <div class="row-card">
                  <div class="row-card-info">
                    <h4><span class="ore-swatch" style="background:${g.color}"></span>${g.name} × ${g.count}${(g.slots || 1) > 1 ? ` <span class="slot-badge">${g.slots} slots ea</span>` : ""}</h4>
                    <p>${formatColoredCashHtml(g.value)} each</p>
                  </div>
                  <strong style="text-align:right;">${formatColoredCashHtml(g.total)}</strong>
                </div>`
                )
                .join("")
        }
      `;

      const sellBtn = document.getElementById("act-sell-all");
      if (sellBtn) sellBtn.onclick = () => performSellAll();
    } else if (currentBuildingId === "shop") {
      bldTitle.innerHTML = `${ico("wrench", 16)} UPGRADE GARAGE`;
      bldBody.innerHTML = `<div id="shop-list" style="display:flex;flex-direction:column;gap:8px;"></div>`;
      const listEl = document.getElementById("shop-list");
      {
        const tracks = Object.values(UPGRADE_TRACKS).slice();
        if (st.spaceUnlocked && Space) {
          tracks.push({
            id: "walleFlight",
            name: "WALL-E Extinguisher Flight",
            icon: "rocket",
            desc: "Installs pressurized CO₂ flight thrusters [SPACE] and unlocks Space Engine & Space Fuel Tank.",
          });
          if ((st.upgrades.walleFlight || 0) >= 1) {
            tracks.push({
              id: "spaceEngine",
              name: "Space Engine",
              icon: "flame",
              desc: "Increases orbital thrust acceleration (how fast speed builds when holding [SPACE]).",
            });
            tracks.push({
              id: "spaceFuel",
              name: "Space Fuel Tank",
              icon: "fuel",
              desc: "Increases total [SPACE] thruster burn duration for orbital voyages.",
            });
            tracks.push({
              id: "spaceWarp",
              name: "Warp Drive",
              icon: "warp",
              desc: "Compresses interplanetary coast time ([ / ] in flight) so every campaign hop stays under 3 min.",
            });
          }
        }
        const activeBody = game.getActiveBody();
        listEl.innerHTML = tracks
          .map((tr) => {
            const tiers = Space ? Space.getMergedTiers(tr.id) : tr.tiers;
            const lv = st.upgrades[tr.id] || 0;
            const cur = tiers[lv] || tiers[0];
            const rawNext = tiers[lv + 1];
            const next = rawNext && (!Space || Space.isTierUnlocked(rawNext, st, lv, lv + 1)) ? rawNext : null;
            const curFam = game.getFamilyDef(tr.id, lv);
            const nextFam = next ? game.getFamilyDef(tr.id, lv + 1) : null;
            const visTiers = tiers
              .map((t, idx) => ({ t, idx }))
              .filter(({ t, idx }) => idx > 0 && (idx <= lv || !Space || Space.isTierUnlocked(t, st, lv, idx)));
            const pips = tr.id === "tpScanner"
              ? ""
              : visTiers
                  .map(({ idx }) => `<span class="pip ${idx <= lv ? "filled" : ""}" style="${idx <= lv ? `background:${curFam.color}` : ""}"></span>`)
                  .join("");

            const unlockHint =
              tr.id === "drill"
                ? `<br/><span style="color:#fde047">Drill Speed: ${cur.speed.toFixed(2)}×${next ? ` → ${next.speed.toFixed(2)}×` : " (MAX)"} · Width: ${cur.digWidth || 1} lines${next && (next.digWidth || 1) !== (cur.digWidth || 1) ? ` → ${next.digWidth} lines` : ""}${next ? `<br/>Unlocks: ${next.unlocks}` : ""}</span>`
                : "";
            const fuelHint =
              tr.id === "fuel"
                ? `<br/><span style="color:#fb923c">Tank Capacity: ${cur.maxFuel.toLocaleString()} L${next ? ` → ${next.maxFuel.toLocaleString()} L` : " (MAX)"}</span>`
                : "";
            const cargoHint =
              tr.id === "cargo"
                ? `<br/><span style="color:#fbbf24">Cargo Capacity: ${cur.capacity} slots${next ? ` → ${next.capacity} slots` : " (MAX)"}</span>`
                : "";
            const engineHint =
              tr.id === "engine"
                ? `<br/><span style="color:#4ade80">Underground: ${cur.moveSpeed.toFixed(2)}×${next ? ` → ${next.moveSpeed.toFixed(2)}×` : " (MAX)"} · Surface: ${(cur.surfaceSpeed || 1).toFixed(2)}×${next ? ` → ${(next.surfaceSpeed || 1).toFixed(2)}×` : ""} · Fuel Eff: ${cur.fuelEff.toFixed(2)}×</span>`
                : "";
            const coolerHint =
              tr.id === "cooler"
                ? `<br/><span style="color:#7dd3fc">Safe Depth: ${cur.safeDepth >= 99999 ? "Unlimited" : `${cur.safeDepth.toLocaleString()}m`}${next ? ` → ${next.safeDepth >= 99999 ? "Unlimited" : `${next.safeDepth.toLocaleString()}m`}` : ""}${cur.solarShield ? " · Solar Corona Shield ACTIVE" : next?.solarShield ? " · Next: Solar Corona Shield!" : ""}</span>`
                : "";
            const walleHint =
              tr.id === "walleFlight"
                ? `<br/><span style="color:#00e5a0">${cur.canFly ? "ACTIVE: [SPACE] Flight Enabled (Built-in 20 sF / 0.5s CO₂ bottle)" : "Unlocks [SPACE] Flight, Space Engine, Space Fuel & Warp Drive"}</span>`
                : "";
            const burnRate = (Space && Space.SPACE_FUEL_BURN_RATE) || 40;
            const earthG = (Space && Space.GRAVITY_UNIT) || 6.0;
            const curLift = Math.max(0, (cur.thrust || 0) - earthG);
            const nextLift = next ? Math.max(0, (next.thrust || 0) - earthG) : 0;
            const eMultTxt = next && curLift > 0.001 ? ` (${(nextLift / curLift).toFixed(1)}×)` : "";
            const spEngHint =
              tr.id === "spaceEngine"
                ? `<br/><span style="color:#fb923c">Earth Lift Power: +${curLift.toFixed(2)} blk/s²${next ? ` → +${nextLift.toFixed(2)} blk/s²${eMultTxt}` : " (MAX)"}${lv >= 2 ? ` · Total Thrust: ${(cur.thrust || 0).toFixed(1)}` : ""}</span>`
                : "";
            const fMultTxt = next && cur.maxSpaceFuel > 0 ? ` · ${(next.maxSpaceFuel / cur.maxSpaceFuel).toFixed(1)}×` : "";
            const spFuelHint =
              tr.id === "spaceFuel"
                ? `<br/><span style="color:#00e5a0">Capacity: ${cur.maxSpaceFuel.toLocaleString()} sF (${(cur.maxSpaceFuel / burnRate).toFixed(1)}s burn)${next ? ` → ${next.maxSpaceFuel.toLocaleString()} sF (${(next.maxSpaceFuel / burnRate).toFixed(1)}s burn${fMultTxt})` : " (MAX)"}</span>`
                : "";
            const spWarpHint =
              tr.id === "spaceWarp"
                ? `<br/><span style="color:#c084fc">Max Coast Warp: ${(cur.maxWarp || 1).toLocaleString()}×${next ? ` → ${(next.maxWarp || 1).toLocaleString()}×` : " (MAX)"}</span>`
                : "";
            const tpHint =
              tr.id === "tpScanner"
                ? `<br/><span style="color:#e879f9">${lv > 0 ? `Current: ~${(cur.depthM || 1000).toLocaleString()}m` : "Current: Inactive"}${next ? ` · Next: ~${(next.depthM || 1000).toLocaleString()}m` : ""}</span>`
                : "";
            const mapZoomHint =
              tr.id === "mapZoom"
                ? `<br/><span style="color:#38bdf8">Extra Radius: +${cur.pad || 0} blk${next ? ` → +${next.pad || 0} blk` : " (MAX)"} · Cycle with [Z]</span>`
                : "";
            const trIco = ico(tr.icon || "settings", 14);
            const titleLvTxt = tr.id === "tpScanner" ? `${trIco} ${tr.name} — ${cur.name}` : `${trIco} ${tr.name} — Lv.${lv} (${cur.name})`;
            const nextCost = next ? game.getAdjustedUpgradeCost(next.cost) : 0;

            return `
              <div class="row-card upg-card" style="border-color:${curFam.color};">
                <div class="row-card-info">
                  <h4>${titleLvTxt} <span style="color:${curFam.color};font-size:11px;">[${curFam.label}]</span></h4>
                  <p>${tr.desc}${unlockHint}${fuelHint}${cargoHint}${engineHint}${coolerHint}${walleHint}${spEngHint}${spFuelHint}${spWarpHint}${tpHint}${mapZoomHint}</p>
                  ${pips ? `<div class="pip-bar">${pips}</div>` : ""}
                </div>
                ${
                  next
                    ? `<button class="cta-btn upg-buy-btn" data-upg="${tr.id}" style="border-color:${nextFam.color};" ${st.money < nextCost ? "disabled" : ""}><div>${next.name}</div><div class="upg-price-line">${formatColoredCashHtml(nextCost)}</div></button>`
                    : `<strong class="upg-maxed-col" style="color:${curFam.color}">MAXED</strong>`
                }
              </div>
            `;
          })
          .join("");

        listEl.querySelectorAll("[data-upg]").forEach((btn) => {
          btn.onclick = () => {
            const tid = btn.dataset.upg;
            const trNames = {
              walleFlight: "WALL-E Extinguisher Flight",
              spaceEngine: "Space Engine",
              spaceFuel: "Space Fuel Tank",
              spaceWarp: "Warp Drive",
            };
            const tr = UPGRADE_TRACKS[tid] || { name: trNames[tid] || tid };
            const tiers = Space ? Space.getMergedTiers(tid) : tr.tiers;
            const lv = st.upgrades[tid] || 0;
            const next = tiers[lv + 1];
            const nextCost = next ? game.getAdjustedUpgradeCost(next.cost) : 0;
            if (!next || (Space && !Space.isTierUnlocked(next, st, lv, lv + 1)) || st.money < nextCost) {
              sound.playDenied();
              return;
            }
            const oldFam = game.getFamilyDef(tid, lv);
            const newFam = game.getFamilyDef(tid, lv + 1);
            st.money -= nextCost;
            st.upgrades[tid] = lv + 1;
            if (tid === "fuel") st.fuel = Math.min(next.maxFuel, st.fuel + 12);
            if (tid === "walleFlight" && next.canFly) st.spaceFuel = Math.max(st.spaceFuel || 0, Space ? (Space.SPACE_FUEL_TIERS[0]?.maxSpaceFuel || 20) : 20);
            if (tid === "spaceFuel") st.spaceFuel = next.maxSpaceFuel;
            if (tid === "hull") st.hull = next.maxHull;
            game.invalidateStats();
            if (typeof game.spawnRichFloatText === "function") {
              game.spawnRichFloatText([
                { text: `${tr.name} `, color: "#f8fafc" },
                { text: `Lv.${lv}`, color: oldFam.color || "#94a3b8" },
                { text: " -> ", color: "#fde047" },
                { text: `Lv.${lv + 1} (${next.name})`, color: newFam.color || "#4ade80" },
              ], 2.5, true);
            }
            sound.playUpgrade();
            game.checkAchievements(false);
            refreshHUD();
            renderBuildingModal();
            showToast("Upgraded!", `${tr.name}: ${next.name}`, "good");
            wakeLoop();
          };
        });
      }
    } else if (currentBuildingId === "repair") {
      bldTitle.innerHTML = `${ico("wrench", 16)} HULL REPAIR BAY`;
      const missing = Math.max(0, stats.maxHull - st.hull);
      const cost = Math.ceil(missing * REPAIR_PRICE_PER_HP);
      bldBody.innerHTML = `
        <div class="row-card">
          <div class="row-card-info">
            <h4>Hull Integrity: ${Math.ceil(st.hull)} / ${stats.maxHull} HP</h4>
            <p>Armor Repair: $${REPAIR_PRICE_PER_HP} per HP · Press <strong>ENTER</strong> to repair</p>
          </div>
          <button class="cta-btn primary" id="act-repair-full" ${missing < 0.5 || st.money < REPAIR_PRICE_PER_HP ? "disabled" : ""}>${st.money >= cost ? `REPAIR FULL ($${cost})` : `PARTIAL REPAIR`} [ENTER]</button>
        </div>
      `;
      const rBtn = document.getElementById("act-repair-full");
      if (rBtn) rBtn.onclick = () => performRepairAction();
    } else if (currentBuildingId === "hq") {
      bldTitle.innerHTML = `${ico("settings", 16)} SETTINGS, MINING HQ &amp; SAVES`;
      const drillLv = st.upgrades.drill || 0;
      const lastTimeStr = game.lastSavedTime
        ? new Date(game.lastSavedTime).toLocaleTimeString()
        : "Not saved yet";
      if (!game.lastSaveBytes) {
        game.lastSaveBytes = game.exportSaveJson().length;
      }
      const saveKb = Math.max(1, Math.round(game.lastSaveBytes / 1024));
      const volPct = Math.round(sound.volume * 100);
      const autoOn = !!(game.isAutoSaveEnabled && game.isAutoSaveEnabled());
      const isFs = !!(document.fullscreenElement);

      bldBody.innerHTML = `
        <div class="save-box" style="border-color:#38bdf8;">
          <div class="row-card-info">
            <h4>${ico("audioOn", 13)} Audio, Display &amp; Save Settings</h4>
            <p>Adjust relaxing mining music, sound effects, fullscreen mode, master volume, and optional 1-second auto-save.</p>
          </div>
          <div class="settings-audio-row">
            <button class="cta-btn" id="set-btn-music">${ico("music", 12)} ${sound.musicEnabled ? "Music: ON" : "Music: OFF"}</button>
            <button class="cta-btn" id="set-btn-mute">${ico(sound.muted ? "audioOff" : "audioOn", 12)} ${sound.muted ? "Sound: MUTED" : "Sound: ON"}</button>
            <button class="cta-btn${autoOn ? " primary" : ""}" id="set-btn-autosave">${ico("autosave", 12)} Auto-Save (1s): ${autoOn ? "ON" : "OFF"}</button>
            <button class="cta-btn" id="set-btn-fullscreen">${ico(isFs ? "exitFullscreen" : "fullscreen", 12)} ${isFs ? "Exit Fullscreen" : "Fullscreen"}</button>
            <label class="settings-audio-vol" for="set-vol-slider">
              <span>Volume</span>
              <input type="range" id="set-vol-slider" min="0" max="100" value="${volPct}" />
              <span id="set-vol-val">${volPct}%</span>
            </label>
          </div>
        </div>

        <div class="row-card"${st.planetCoreBroken ? ' style="border-color:#eab308;"' : ""}>
          <div class="row-card-info">
            <h4>Expedition Stats${st.planetCoreBroken ? ` · <span style="color:#fde047">${ico("trophy", 12)} CORE CONQUERED</span>` : ""}</h4>
            <p>Max Depth: ${st.maxDepthM}m · Blocks Dug: ${st.blocksDug.toLocaleString()} · Lifetime Earned: $${st.totalEarned.toLocaleString()} · Rescues: ${st.deaths}</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="cta-btn primary" id="act-open-ach">${ico("trophy", 12)} ${game.achUnlockedCount}/1000</button>
            <button class="cta-btn" id="act-save-now">${ico("save", 12)} SAVE NOW</button>
            <button class="cta-btn" id="act-new-game" style="border-color:#38bdf8;color:#7dd3fc;">${ico("newGame", 12)} NEW GAME</button>
            <button class="cta-btn" id="act-reset-mine" style="border-color:#ef4444;color:#fca5a5;">${ico("refresh", 12)} RESET MINE</button>
          </div>
        </div>

        <div class="save-box">
          <div class="row-card-info">
            <h4>${ico("save", 13)} Backup, Export &amp; Import (${IS_TEST_MODE ? `TEST MODE — Isolated · Save: ~${saveKb} KB` : `Save: ${saveKb} KB · Last: ${lastTimeStr}`})</h4>
            <p>Back up your mine locally as JSON or paste a backup anytime so progress is never lost.</p>
          </div>
          <div class="save-actions-row">
            <button class="cta-btn" id="act-copy-save">${ico("copy", 12)} COPY SAVE</button>
            <button class="cta-btn" id="act-export-save">${ico("download", 12)} EXPORT .JSON</button>
            <button class="cta-btn" id="act-import-file-btn">${ico("slots", 12)} LOAD .JSON FILE</button>
            <input type="file" id="import-save-file" accept=".json,application/json" class="hidden" />
          </div>
          <textarea id="import-save-text" class="save-textarea" placeholder="Paste exported Deep Miner JSON save here to restore..."></textarea>
          <div class="save-actions-row">
            <button class="cta-btn primary" id="act-import-paste">${ico("upload", 12)} IMPORT PASTED SAVE</button>
          </div>
        </div>

        <div class="save-box">
          <div class="row-card-info">
            <h4>${ico("cloud", 13)} Cloud Save &amp; Load (${st.cloudSaveCode ? `Code: <strong style="color:#facc15">${st.cloudSaveCode}</strong>` : "No code yet"})</h4>
            <p>Sync your Deep Miner progress to Cloudflare KV using a shareable recovery code.</p>
          </div>
          <div class="save-actions-row">
            <button class="cta-btn primary" id="act-cloud-save">${ico("cloud", 12)} SAVE TO CLOUD</button>
            ${st.cloudSaveCode ? `<button class="cta-btn" id="act-cloud-copy">${ico("copy", 12)} COPY CODE</button>` : ""}
            <input type="text" id="cloud-code-input" class="save-input" placeholder="XXXX-XXXX" maxlength="9" value="${st.cloudSaveCode || ""}" />
            <button class="cta-btn" id="act-cloud-load">${ico("download", 12)} LOAD CODE</button>
          </div>
        </div>

        <strong style="font-size:13px;color:#cbd5e1;">MINERAL VALUE &amp; DRILL GUIDE</strong>
        <div class="mineral-guide">
          ${[
            ...MINERALS,
            ...(Space ? Space.SPACE_MINERALS.filter((m) => Space.isCosmicMineralUnlocked(m, st)) : []),
            ...(Space && Space.EXCLUSIVE_MOON_ORES ? Space.EXCLUSIVE_MOON_ORES.filter((m) => Space.isCosmicMineralUnlocked(m, st)) : []),
          ].map((m) => {
            const mined = (st.mineralsMined && st.mineralsMined[m.id]) || 0;
            const slotBadge = (m.slots || 1) > 1 ? ` <span class="slot-badge">${m.slots}s</span>` : "";
            const adjVal = game.getAdjustedOreValue ? game.getAdjustedOreValue(m.value) : m.value;
            const valLabel = mined > 0 ? formatCashShort(adjVal) : "???";
            const tip = mined > 0 ? `${m.name} — $${adjVal.toLocaleString()}` : `${m.name} — Mine 1 to reveal price`;
            return `<div class="mineral-chip" title="${tip}">
              <div class="mineral-chip-top">
                <span><span class="ore-swatch" style="background:${m.color}"></span><strong>${m.name}</strong> (${valLabel})${slotBadge}</span>
                <span style="color:${drillLv >= m.minDrillLv ? "#4ade80" : "#f87171"};white-space:nowrap;">Lv.${m.minDrillLv}</span>
              </div>
              <div class="mineral-chip-mined">Mined: <strong style="color:${mined > 0 ? "#facc15" : "#64748b"}">${mined.toLocaleString()}</strong></div>
            </div>`;
          }).join("")}
        </div>
        <strong style="font-size:13px;color:#cbd5e1;">MISSIONS</strong>
        ${MISSIONS.map((m) => {
          const done = st.completedMissions.includes(m.id);
          return `
            <div class="row-card" style="opacity:${done ? "0.7" : "1"}">
              <div class="row-card-info">
                <h4>${ico(done ? "check" : "star", 12)} ${m.name}</h4>
                <p>${m.desc}</p>
              </div>
              <strong style="color:${done ? "#4ade80" : "#facc15"}">${done ? "DONE" : `+$${m.reward.toLocaleString()}`}</strong>
            </div>
          `;
        }).join("")}
      `;

      const setMusicBtn = document.getElementById("set-btn-music");
      const setMuteBtn = document.getElementById("set-btn-mute");
      const setVolSlider = document.getElementById("set-vol-slider");
      const setVolVal = document.getElementById("set-vol-val");
      setMusicBtn.onclick = () => {
        sound.unlock();
        sound.setMusicEnabled(!sound.musicEnabled);
        setMusicBtn.innerHTML = `${ico("music", 12)} ${sound.musicEnabled ? "Music: ON" : "Music: OFF"}`;
      };
      setMuteBtn.onclick = () => {
        sound.unlock();
        sound.setMuted(!sound.muted);
        setMuteBtn.innerHTML = `${ico(sound.muted ? "audioOff" : "audioOn", 12)} ${sound.muted ? "Sound: MUTED" : "Sound: ON"}`;
      };
      const setFsBtn = document.getElementById("set-btn-fullscreen");
      if (setFsBtn) {
        setFsBtn.onclick = () => {
          toggleFullscreenMode();
          setTimeout(() => { if (setFsBtn.isConnected) renderBuildingModal(); }, 100);
        };
      }
      const setAutoSaveBtn = document.getElementById("set-btn-autosave");
      if (setAutoSaveBtn) {
        setAutoSaveBtn.onclick = () => {
          sound.unlock();
          const next = game.setAutoSaveEnabled(!game.isAutoSaveEnabled());
          refreshHUD();
          renderBuildingModal();
          showToast(next ? "Auto-Save Enabled" : "Auto-Save Disabled", next ? "Your active slot now saves automatically every 1 second!" : "Manual save only — click SAVE anytime.", next ? "good" : "info");
        };
      }
      setVolSlider.oninput = (e) => {
        sound.unlock();
        const v = Number(e.target.value);
        sound.setVolume(v / 100);
        setVolVal.textContent = `${v}%`;
      };

      document.getElementById("act-open-ach").onclick = () => openBuilding("achievements");
      const hqNewGameBtn = document.getElementById("act-new-game");
      if (hqNewGameBtn) {
        hqNewGameBtn.onclick = () => {
          closeBuildingModal();
          game.paused = true;
          welcomeModal.classList.remove("hidden");
          if (typeof renderNewSoloPanel === "function") renderNewSoloPanel();
        };
      }

      document.getElementById("act-save-now").onclick = () => {
        if (IS_TEST_MODE) {
          showToast("Test Mode Active", "Saves are disabled under ?test=1 to protect live data.", "warn");
          return;
        }
        game.saveNow(true);
        refreshHUD();
        renderBuildingModal();
        showToast("Progress Saved", "Primary & backup save updated locally!", "good");
      };

      // Two-step wipe confirmation in HQ
      const resetBtn = document.getElementById("act-reset-mine");
      let hqResetArmed = false;
      let hqResetTimer = null;
      resetBtn.onclick = () => {
        if (!IS_TEST_MODE && !hqResetArmed) {
          hqResetArmed = true;
          resetBtn.innerHTML = `${ico("warning", 12)} CONFIRM WIPE?`;
          resetBtn.classList.add("confirm-wipe");
          clearTimeout(hqResetTimer);
          hqResetTimer = setTimeout(() => {
            hqResetArmed = false;
            resetBtn.innerHTML = `${ico("refresh", 12)} RESET MINE`;
            resetBtn.classList.remove("confirm-wipe");
          }, 4000);
          return;
        }
        clearTimeout(hqResetTimer);
        hqResetArmed = false;
        resetBtn.innerHTML = `${ico("refresh", 12)} RESET MINE`;
        resetBtn.classList.remove("confirm-wipe");
        if (!IS_TEST_MODE) {
          localStorage.removeItem(C.SAVE_KEY);
          localStorage.removeItem(C.BACKUP_SAVE_KEY);
        }
        game.resetState(true);
        clearHudCache();
        refreshHUD();
        closeBuildingModal();
        game.render();
        wakeLoop();
        showToast("Fresh Mine Generated", "Started a clean new mine!", "info");
      };

      document.getElementById("act-copy-save").onclick = async () => {
        const json = game.exportSaveJson();
        try {
          await navigator.clipboard.writeText(json);
          showToast("Copied Save JSON", "Paste it somewhere safe as an instant backup!", "good");
        } catch {
          document.getElementById("import-save-text").value = json;
          showToast("Ready Below", "Clipboard unavailable — save JSON placed in the box below.", "info");
        }
      };

      document.getElementById("act-export-save").onclick = () => {
        const json = game.exportSaveJson();
        const blob = new Blob([json], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `deep-miner-save-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(a.href);
        showToast("Exported Backup", "Downloaded .json save file!", "good");
      };

      const fileInput = document.getElementById("import-save-file");
      document.getElementById("act-import-file-btn").onclick = () => fileInput.click();
      fileInput.onchange = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(String(reader.result));
            const res = game.importSaveObject(parsed, true);
            if (!res.ok) {
              sound.playDenied();
              showToast("Import Failed", res.error, "warn");
              return;
            }
            sound.playUpgrade();
            refreshHUD();
            renderBuildingModal();
            showToast("Backup Restored!", "Loaded your saved mine, cash & upgrades!", "good");
          } catch {
            sound.playDenied();
            showToast("Invalid File", "Selected file is not valid JSON save data.", "warn");
          }
        };
        reader.readAsText(file);
      };

      document.getElementById("act-import-paste").onclick = () => {
        const raw = document.getElementById("import-save-text").value.trim();
        if (!raw) return;
        try {
          const parsed = JSON.parse(raw);
          const res = game.importSaveObject(parsed, true);
          if (!res.ok) {
            sound.playDenied();
            showToast("Import Failed", res.error, "warn");
            return;
          }
          sound.playUpgrade();
          refreshHUD();
          renderBuildingModal();
          showToast("Backup Restored!", "Imported your save successfully!", "good");
        } catch {
          sound.playDenied();
          showToast("Invalid JSON", "Could not parse the pasted save text.", "warn");
        }
      };

      const copyCloudBtn = document.getElementById("act-cloud-copy");
      if (copyCloudBtn) {
        copyCloudBtn.onclick = async () => {
          try {
            await navigator.clipboard.writeText(st.cloudSaveCode);
            showToast("Code Copied", `Recovery code ${st.cloudSaveCode} copied!`, "good");
          } catch {
            // ignore
          }
        };
      }

      document.getElementById("act-cloud-save").onclick = async () => {
        const payload = game.buildSavePayload();
        try {
          let resp;
          if (st.cloudSaveCode && st.cloudWriteToken) {
            resp = await fetch(`${API_BASE}/api/saves/${encodeURIComponent(st.cloudSaveCode)}`, {
              method: "PUT",
              headers: {
                "Content-Type": "application/json",
                "X-Write-Token": st.cloudWriteToken,
              },
              body: JSON.stringify({ payload }),
            });
          } else {
            resp = await fetch(`${API_BASE}/api/saves`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ payload }),
            });
          }
          const data = await resp.json();
          if (!resp.ok || !data.saveCode) {
            throw new Error(data.error || "Cloud save failed");
          }
          st.cloudSaveCode = data.saveCode;
          if (data.writeToken) st.cloudWriteToken = data.writeToken;
          game.saveNow(true);
          sound.playUpgrade();
          renderBuildingModal();
          showToast("Cloud Saved!", `Recovery code: ${st.cloudSaveCode}`, "good");
        } catch (err) {
          sound.playDenied();
          showToast("Cloud Error", String(err.message || err), "warn");
        }
      };

      document.getElementById("act-cloud-load").onclick = async () => {
        const code = document.getElementById("cloud-code-input").value.trim().toUpperCase();
        if (!code) return;
        try {
          const resp = await fetch(`${API_BASE}/api/saves/${encodeURIComponent(code)}`);
          const data = await resp.json();
          if (!resp.ok || !data.payload) {
            throw new Error(data.error || "Save code not found");
          }
          const res = game.importSaveObject(data.payload, true);
          if (!res.ok) throw new Error(res.error);
          game.state.cloudSaveCode = code;
          game.saveNow(true);
          sound.playUpgrade();
          refreshHUD();
          renderBuildingModal();
          showToast("Cloud Loaded!", `Restored mine from code ${code}!`, "good");
        } catch (err) {
          sound.playDenied();
          showToast("Load Failed", String(err.message || err), "warn");
        }
      };
    } else if (currentBuildingId === "teleport") {
      const activeBody = game.getActiveBody();
      const curId = game.player.nearBuilding?.gateId || (game.state.currentBodyId !== "earth" ? `body:${game.state.currentBodyId}` : game.player.row === -1 ? "surface" : "surface");
      const nodes = game.getAvailableTeleportNodes();
      const curNode =
        nodes.find((n) => n.id === curId) ||
        (activeBody.id !== "earth" ? nodes.find((n) => n.id === `body:${activeBody.id}`) : null) ||
        nodes[0];
      const pr = Math.max(0, game.player.row);
      const pc = game.player.col;

      if (tpMapRafId !== null) {
        cancelAnimationFrame(tpMapRafId);
        tpMapRafId = null;
      }

      if (st.spaceUnlocked && Space) {
        const discoveredBodySet = new Set([
          "earth",
          activeBody.id,
          ...(st.visitedBodies || []),
          ...(Array.isArray(st.bodyTeleports) ? st.bodyTeleports.map((t) => t.bodyId) : []),
        ].filter((bid) => Space.BODY_BY_ID[bid]));

        const inspectedBody = Space.getBody(tpMapBodyId && discoveredBodySet.has(tpMapBodyId) ? tpMapBodyId : activeBody.id);
        const inspectedParent = inspectedBody.parentId ? Space.getBody(inspectedBody.parentId) : inspectedBody;
        const discoveredMoons = Space.SOLAR_BODIES.filter((b) => b.parentId === inspectedParent.id && discoveredBodySet.has(b.id));
        const discoveredPlanets = Space.SOLAR_BODIES.filter((b) => !b.parentId && discoveredBodySet.has(b.id));
        const canZoomOutToPlanet = discoveredMoons.length > 0;
        const canZoomOutToSystem = discoveredPlanets.length > 1;
        tpCanZoomOutPlanet = canZoomOutToPlanet;
        tpCanZoomOutSystem = canZoomOutToSystem;

        // Enforce strict progressive unlock gating — never stay on a locked zoom-out tier!
        if (tpMapViewMode === "system" && !canZoomOutToSystem) {
          tpMapViewMode = canZoomOutToPlanet ? "planet" : "gates";
        } else if (tpMapViewMode === "planet" && !canZoomOutToPlanet) {
          tpMapViewMode = "gates";
        }

        const bCenterC = inspectedBody.id === "earth" ? Space.EARTH_CX : 0;
        const bCenterR = inspectedBody.id === "earth" ? Space.EARTH_CY : 0;
        tpCurrentCenter = { col: bCenterC, row: bCenterR };

        // Build per-view destination list
        const sortVisualTopBottom = (a, b) =>
          ((a.isSpaceGate ? -1 : 0) - (b.isSpaceGate ? -1 : 0)) ||
          (a.row - b.row) ||
          (a.col - b.col);

        // Single-screen ALL moons view (no pagination!) with hover/selected magnified rotating globe loupe
        const totalMoonsCount = (Space.MOONS_BY_PARENT && Space.MOONS_BY_PARENT[inspectedParent.id] ? Space.MOONS_BY_PARENT[inspectedParent.id].length : 0);
        const pageMoons = discoveredMoons;
        const totalMoonPages = 1;

        // Bullet #13: In 3D Teleport Map, include current gate AND default selection to the current teleport where player stands!
        const isAtNonEarthSurface =
          inspectedBody.id !== "earth" &&
          (curId === `body:${inspectedBody.id}` || (curId.startsWith(`cosmic:${inspectedBody.id}:`) && curId.includes("_surf_")));
        const gateOthers = nodes
          .filter((n) => {
            if (n.isSpaceGate) {
              if (inspectedBody.id === "earth") return curId === "surface" && discoveredBodySet.has(n.bodyId);
              if (isAtNonEarthSurface && curNode && n.id !== curId && n.col === curNode.col && n.row === curNode.row) return false;
              return n.bodyId === inspectedBody.id && discoveredBodySet.has(n.bodyId);
            }
            if (isAtNonEarthSurface && n.id === "surface") {
              return true;
            }
            return (n.bodyId || "earth") === inspectedBody.id;
          })
          .sort(sortVisualTopBottom);

        const q = tpSearchQuery.trim().toLowerCase();
        const filteredMoons = q ? pageMoons.filter((m) => m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)) : pageMoons;
        const filteredPlanets = q ? discoveredPlanets.filter((p) => p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q)) : discoveredPlanets;
        const planetBodiesList = q ? [inspectedParent, ...filteredMoons].filter((b, i) => i > 0 || b.name.toLowerCase().includes(q)) : [inspectedParent, ...pageMoons];
        const activeList = tpMapViewMode === "planet" ? planetBodiesList : tpMapViewMode === "system" ? filteredPlanets : gateOthers;
        tpCurrentList = activeList;

        let defaultIdx = 0;
        if (tpMapViewMode === "gates") {
          const curInListIdx = gateOthers.findIndex((n) => n.id === curId);
          if (curInListIdx !== -1) {
            defaultIdx = curInListIdx;
          } else if (isAtNonEarthSurface) {
            const earthIdx = gateOthers.findIndex((n) => n.id === "surface");
            defaultIdx = earthIdx !== -1 ? earthIdx : 0;
          } else {
            const surfIdx = gateOthers.findIndex((n) => n.isSurface && (n.bodyId || "earth") === inspectedBody.id);
            defaultIdx = surfIdx !== -1 ? surfIdx : 0;
          }
        } else {
          const curBodyIdx = activeList.findIndex((b) => b.id === activeBody.id);
          defaultIdx = curBodyIdx !== -1 ? curBodyIdx : 0;
        }
        if (tpSelectedIdx < 0 || tpSelectedIdx >= activeList.length) tpSelectedIdx = defaultIdx;

        if (tpMapViewMode === "planet") {
          bldTitle.innerHTML = `${ico("moon", 16)} ${inspectedParent.name.toUpperCase()} &amp; MOONS TELEPORT MAP`;
        } else if (tpMapViewMode === "system") {
          bldTitle.innerHTML = `${ico("globe", 16)} SOLAR SYSTEM TELEPORT NETWORK`;
        } else {
          bldTitle.innerHTML = `${ico("portal", 16)} TELEPORT NETWORK — ${curNode ? curNode.name.toUpperCase() : inspectedBody.name.toUpperCase()}`;
        }

        const safeSearchVal = tpSearchQuery.replace(/"/g, "&quot;");
        const navBarHtml = `
          <div class="tp-nav-bar">
            <button type="button" class="cta-btn${tpMapViewMode === "system" ? " primary" : ""}" id="tp-nav-system" ${canZoomOutToSystem ? "" : "disabled"}>${ico("globe", 12)} Solar System</button>
            <button type="button" class="cta-btn${tpMapViewMode === "planet" ? " primary" : ""}" id="tp-nav-moons" ${canZoomOutToPlanet ? "" : "disabled"}>${ico("moon", 12)} ${inspectedParent.name}: Moons</button>
            <button type="button" class="cta-btn${tpMapViewMode === "gates" ? " primary" : ""}" id="tp-nav-planet">${ico("planet", 12)} ${inspectedBody.name}</button>
            <input type="text" id="tp-search-input" class="tp-search-input" placeholder="${tpMapViewMode === "system" ? "Search planets..." : tpMapViewMode === "planet" ? "Search moons..." : "Search (zoom out)"}" value="${safeSearchVal}" ${tpMapViewMode === "gates" ? "disabled" : ""} />
          </div>
        `;
        let toolbarTitle = "";
        let toolbarHint = "";
        if (tpMapViewMode === "gates") {
          toolbarTitle = `${inspectedBody.name.toUpperCase()} TELEPORT MAP`;
          toolbarHint = "Discovered gates · Flickering = YOU · W/S/A/D loops visually";
        } else if (tpMapViewMode === "planet") {
          toolbarTitle = `${inspectedParent.name.toUpperCase()} SYSTEM (${discoveredMoons.length} / ${totalMoonsCount} Moons)`;
          toolbarHint = q ? `Showing ${activeList.length} matching "${tpSearchQuery}"` : "All moons on one screen — hover or search";
        } else {
          toolbarTitle = `SOLAR SYSTEM OVERVIEW (${discoveredPlanets.length} Planets)`;
          toolbarHint = q ? `Showing ${activeList.length} matching "${tpSearchQuery}"` : "Click a planet to inspect or warp";
        }

        const inspectedBodyMaxDepthM = Math.round((inspectedBody.id === "earth" ? Space.EARTH_R : inspectedBody.radius) * METERS_PER_ROW);
        let listHtml = "";
        if (tpMapViewMode === "gates") {
          let warpIdx = 0;
          listHtml = gateOthers.length === 0
            ? `<div class="row-card">
                 <div class="row-card-info">
                   <h4>No Other Gates Discovered on ${inspectedBody.name} Yet</h4>
                   <p>Explore underground along the vertical/horizontal axes to link more Teleport Gates to the network.</p>
                 </div>
               </div>`
            : gateOthers
                .map((d, idx) => {
                  const isHere = d.id === curId;
                  const distM = d.isSpaceGate
                    ? 0
                    : d.isSurface && (d.bodyId || "earth") === activeBody.id
                    ? game.getDepthMeters()
                    : Math.round(Math.hypot(d.col - pc, d.row - pr) * METERS_PER_ROW);
                  const isSel = idx === tpSelectedIdx;
                  const curWarpIdx = isHere ? -1 : warpIdx++;
                  const keyBadge = isSel ? " [ENTER]" : curWarpIdx >= 0 && curWarpIdx < 4 ? ` [${curWarpIdx + 1}]` : "";
                  const defaultTag = idx === defaultIdx ? ` <span style="color:#e879f9;font-size:11px;">[DEFAULT]</span>` : "";
                  const youTag = isHere ? ` <span style="color:#22d3ee;font-size:11px;">[YOU]</span>` : "";
                  const coreDist = Math.max(0, inspectedBodyMaxDepthM - (d.coreDepthM || 0));
                  const subline = d.isSpaceGate
                    ? `Interplanetary Surface Teleport Pad`
                    : `Depth: <strong>${d.depthM.toLocaleString()}m</strong> (Core dist: ${coreDist.toLocaleString()}m) · Distance from you: ${distM.toLocaleString()}m`;
                  return `
                    <div class="row-card tp-dest-card${isSel ? " tp-selected" : ""}" data-tp-idx="${idx}">
                      <div class="row-card-info">
                        <h4><span class="tp-cursor">${isSel ? "> " : ""}</span>${ico(d.isSpaceGate ? "moon" : d.isSurface ? "top" : "portal", 12)} ${d.name}${youTag}${defaultTag}</h4>
                        <p>${subline}</p>
                      </div>
                      ${isHere ? `<button class="cta-btn" disabled>HERE</button>` : `<button class="cta-btn primary" data-tp-dest="${d.id}">WARP${keyBadge}</button>`}
                    </div>
                  `;
                })
                .join("");
        } else if (tpMapViewMode === "planet") {
          listHtml = planetBodiesList.length === 0
            ? `<div class="row-card"><div class="row-card-info"><h4>No matching moons for "${tpSearchQuery}"</h4><p>Clear or change the search text above.</p></div></div>`
            : planetBodiesList
                .map((b, idx) => {
                  const isSel = idx === tpSelectedIdx;
                  const isHere = b.id === activeBody.id;
                  const destId = b.id === "earth" ? "surface" : `body:${b.id}`;
                  const role = b.parentId ? "Moon" : "Planet";
                  const keyBadge = isSel ? " [ENTER]" : "";
                  const moonsBadge = !b.parentId ? ` · Moons: ${totalMoonsCount}` : "";
                  return `
                    <div class="row-card tp-dest-card${isSel ? " tp-selected" : ""}" data-tp-idx="${idx}" data-tp-body="${b.id}">
                      <div class="row-card-info">
                        <h4><span class="tp-cursor">${isSel ? "> " : ""}</span>${ico(b.parentId ? "moon" : "planet", 12)} ${b.name} (${role})${isHere ? ` <span style="color:#22d3ee;font-size:11px;">[YOU]</span>` : ""}</h4>
                        <p>Gravity: <strong>${Number(b.g0).toFixed(3)}g</strong> · Radius: ${Math.round(b.radius).toLocaleString()} blks${moonsBadge}</p>
                      </div>
                      <div style="display:flex;gap:8px;">
                        <button class="cta-btn" data-tp-open-body="${b.id}">OPEN GATES</button>
                        ${isHere ? "" : `<button class="cta-btn primary" data-tp-dest="${destId}">WARP${keyBadge}</button>`}
                      </div>
                    </div>
                  `;
                })
                .join("");
        } else {
          listHtml = filteredPlanets.length === 0
            ? `<div class="row-card"><div class="row-card-info"><h4>No matching planets for "${tpSearchQuery}"</h4><p>Clear or change the search text above.</p></div></div>`
            : filteredPlanets
                .map((b, idx) => {
                  const isSel = idx === tpSelectedIdx;
                  const isHere = b.id === activeBody.id || activeBody.parentId === b.id;
                  const moonCount = Space.SOLAR_BODIES.filter((m) => m.parentId === b.id && discoveredBodySet.has(m.id)).length;
                  const planetTotalMoons = (Space.MOONS_BY_PARENT && Space.MOONS_BY_PARENT[b.id] ? Space.MOONS_BY_PARENT[b.id].length : 0);
                  const destId = b.id === "earth" ? "surface" : `body:${b.id}`;
                  const keyBadge = isSel ? " [ENTER]" : "";
                  return `
                    <div class="row-card tp-dest-card${isSel ? " tp-selected" : ""}" data-tp-idx="${idx}" data-tp-body="${b.id}">
                      <div class="row-card-info">
                        <h4><span class="tp-cursor">${isSel ? "> " : ""}</span>${ico("planet", 12)} ${b.name}${isHere ? ` <span style="color:#22d3ee;font-size:11px;">[YOU]</span>` : ""}</h4>
                        <p>Gravity: <strong>${Number(b.g0).toFixed(3)}g</strong> · Moons: ${moonCount} / ${planetTotalMoons}</p>
                      </div>
                      <div style="display:flex;gap:8px;">
                        <button class="cta-btn" data-tp-open-planet="${b.id}">OPEN</button>
                        ${b.id === activeBody.id ? "" : `<button class="cta-btn primary" data-tp-dest="${destId}">WARP${keyBadge}</button>`}
                      </div>
                    </div>
                  `;
                })
                .join("");
        }

        const wasSearchFocused = !!(document.activeElement && document.activeElement.id === "tp-search-input");
        bldBody.innerHTML = `
          ${navBarHtml}
          <div class="tp-map-toolbar" style="margin-bottom:6px;">
            <div>
              <strong style="color:#e879f9;">${toolbarTitle}</strong>
              <span style="color:#94a3b8;font-size:11px;margin-left:8px;">${toolbarHint}</span>
            </div>
          </div>
          <div class="tp-map-wrap">
            <canvas id="tp-visual-canvas" width="660" height="300"></canvas>
            <div id="tp-map-tip" class="tp-map-tip">${tpMapViewMode === "gates" ? "Hover or click a gate dot · W/S/A/D or Arrows + ENTER to warp" : "Click a world to inspect or W/S + ENTER"}</div>
          </div>
          <div class="tp-dest-scroll">${listHtml}</div>
        `;

        const navSysBtn = document.getElementById("tp-nav-system");
        if (navSysBtn) {
          navSysBtn.onclick = () => {
            if (!canZoomOutToSystem) return;
            sound.playUiZoom?.(true);
            tpSearchQuery = "";
            tpSelectedIdx = -1;
            tpMapViewMode = "system";
            renderBuildingModal();
          };
        }
        const navMoonsBtn = document.getElementById("tp-nav-moons");
        if (navMoonsBtn) {
          navMoonsBtn.onclick = () => {
            if (!canZoomOutToPlanet) return;
            sound.playUiZoom?.(tpMapViewMode === "gates");
            tpSearchQuery = "";
            tpSelectedIdx = -1;
            tpMapViewMode = "planet";
            renderBuildingModal();
          };
        }
        const navPlanetBtn = document.getElementById("tp-nav-planet");
        if (navPlanetBtn) {
          navPlanetBtn.onclick = () => {
            sound.playUiZoom?.(false);
            tpSearchQuery = "";
            tpSelectedIdx = -1;
            tpMapViewMode = "gates";
            renderBuildingModal();
          };
        }
        const tpSearchInput = document.getElementById("tp-search-input");
        if (tpSearchInput) {
          if (wasSearchFocused && !tpSearchInput.disabled && typeof tpSearchInput.focus === "function") {
            tpSearchInput.focus();
            const len = tpSearchInput.value.length;
            try { tpSearchInput.setSelectionRange(len, len); } catch {}
          }
          tpSearchInput.oninput = (e) => {
            tpSearchQuery = String(e.target.value || "");
            tpSelectedIdx = 0;
            renderBuildingModal();
          };
        }
        const moonPrevBtn = document.getElementById("tp-moon-prev");
        if (moonPrevBtn) {
          moonPrevBtn.onclick = () => {
            if (tpMoonPage > 0) {
              sound.playUiTick?.(1.1);
              tpMoonPage--;
              tpSelectedIdx = -1;
              renderBuildingModal();
            }
          };
        }
        const moonNextBtn = document.getElementById("tp-moon-next");
        if (moonNextBtn) {
          moonNextBtn.onclick = () => {
            if (tpMoonPage < totalMoonPages - 1) {
              sound.playUiTick?.(0.9);
              tpMoonPage++;
              tpSelectedIdx = -1;
              renderBuildingModal();
            }
          };
        }

        const tpCvs = document.getElementById("tp-visual-canvas");
        const tpTip = document.getElementById("tp-map-tip");
        let tpHitTargets = [];

        const drawTpMap = () => {
          if (currentBuildingId !== "teleport" || !tpCvs || !tpCvs.isConnected) {
            tpMapRafId = null;
            return;
          }
          const ctx = tpCvs.getContext("2d");
          const W = tpCvs.width;
          const H = tpCvs.height;
          const now = performance.now() / 1000;
          const pulse = Math.sin(now * 6) > 0;
          ctx.imageSmoothingEnabled = false;
          ctx.fillStyle = "#04060d";
          ctx.fillRect(0, 0, W, H);
          // Subtle hash-scattered random stars
          for (let i = 0; i < 64; i++) {
            let h1 = Math.imul(i + 1, 0x9e3779b1) >>> 0;
            h1 ^= h1 >>> 15; h1 = Math.imul(h1, 0x85ebca6b) >>> 0; h1 ^= h1 >>> 13;
            let h2 = Math.imul(i + 97, 0xc2b2ae35) >>> 0;
            h2 ^= h2 >>> 16; h2 = Math.imul(h2, 0x27d4eb2f) >>> 0; h2 ^= h2 >>> 15;
            const sx = Math.floor(((h1 >>> 0) / 4294967296) * W);
            const sy = Math.floor(((h2 >>> 0) / 4294967296) * H);
            const sz = (h1 & 15) === 0 ? 2 : 1;
            ctx.fillStyle = (h2 & 7) === 0 ? "rgba(186,230,253,0.65)" : (h2 & 15) === 3 ? "rgba(253,230,138,0.55)" : "rgba(248,250,252,0.45)";
            ctx.fillRect(sx, sy, sz, sz);
          }

          tpHitTargets = [];

          if (tpMapViewMode === "planet" || tpMapViewMode === "system") {
            const cx = W * 0.5;
            const cy = H * 0.5;
            const count = activeList.length;
            const coords = activeList.map((b, idx) => {
              if (count === 1) return { b, x: cx, y: cy, r: 44 };
              if (tpMapViewMode === "planet") {
                if (idx === 0) return { b, x: 74, y: cy, r: b.id === "earth" ? 38 : 34 };
                const mIdx = idx - 1;
                const mCount = Math.max(1, count - 1);
                if (mCount === 1) return { b, x: cx + 115, y: cy, r: 24 };
                // Fit ALL moons (even Jupiter's 95 or Saturn's 146!) cleanly on ONE canvas!
                const areaX = 148;
                const areaW = W - areaX - 18;
                const areaY = 18;
                const areaH = H - 36;
                const aspect = areaW / Math.max(1, areaH);
                const cols = Math.min(mCount, Math.max(2, Math.ceil(Math.sqrt(mCount * aspect))));
                const rows = Math.ceil(mCount / cols);
                const cellW = areaW / cols;
                const cellH = areaH / rows;
                const col = mIdx % cols;
                const row = Math.floor(mIdx / cols);
                const r = Math.max(5, Math.min(18, Math.floor(Math.min(cellW, cellH) * 0.34)));
                return {
                  b,
                  x: areaX + col * cellW + cellW * 0.5,
                  y: areaY + row * cellH + cellH * 0.5,
                  r,
                  compact: mCount > 16,
                };
              }
              if (count === 2) return { b, x: cx + (idx === 0 ? -130 : 130), y: cy, r: b.id === "earth" ? 40 : 32 };
              const ang = -Math.PI * 0.5 + (idx / count) * Math.PI * 2;
              const rx = Math.min(230, count * 44);
              const ry = Math.min(100, count * 22);
              return { b, x: cx + Math.cos(ang) * rx, y: cy + Math.sin(ang) * ry, r: b.id === "earth" ? 30 : b.id === "sun" ? 36 : Math.max(18, Math.min(28, b.radius / 60)) };
            });

            ctx.strokeStyle = "rgba(168, 85, 247, 0.35)";
            ctx.setLineDash([4, 4]);
            ctx.lineWidth = 1.5;
            for (let i = 1; i < coords.length; i++) {
              ctx.beginPath();
              ctx.moveTo(coords[0].x, coords[0].y);
              ctx.lineTo(coords[i].x, coords[i].y);
              ctx.stroke();
            }
            ctx.setLineDash([]);

            let focusedMoonCoord = null;
            for (let i = 0; i < coords.length; i++) {
              const it = coords[i];
              const isCurBody = it.b.id === activeBody.id;
              const isSel = i === tpSelectedIdx;
              const isHov = tpMapHoverId === `body:${it.b.id}`;
              if (tpMapViewMode === "planet" && i > 0 && (isHov || (!tpMapHoverId && isSel))) {
                focusedMoonCoord = it;
              }
              if (isCurBody && pulse) {
                ctx.beginPath();
                ctx.arc(it.x, it.y, it.r + (it.compact ? 4 : 9), 0, Math.PI * 2);
                ctx.strokeStyle = "#22d3ee";
                ctx.lineWidth = it.compact ? 2 : 3;
                ctx.stroke();
              } else if (isSel || isHov) {
                ctx.beginPath();
                ctx.arc(it.x, it.y, it.r + (it.compact ? 3 : 6), 0, Math.PI * 2);
                ctx.strokeStyle = "#facc15";
                ctx.lineWidth = 2;
                ctx.stroke();
              }
              if (it.b.id === "earth" && Space.drawRotatingEarthGlobe) {
                Space.drawRotatingEarthGlobe(ctx, it.x, it.y, it.r, now, 1.0);
              } else if (Space.drawRotatingBodyGlobe) {
                if (it.b.hasRings) {
                  ctx.beginPath();
                  ctx.ellipse(it.x, it.y, it.r * 1.7, it.r * 0.45, -0.22, 0, Math.PI * 2);
                  ctx.strokeStyle = "rgba(233, 196, 106, 0.55)";
                  ctx.lineWidth = Math.max(2, it.r * 0.16);
                  ctx.stroke();
                }
                Space.drawRotatingBodyGlobe(ctx, it.b, it.x, it.y, it.r, now, 1.0);
              } else {
                ctx.beginPath();
                ctx.arc(it.x, it.y, it.r, 0, Math.PI * 2);
                ctx.fillStyle = it.b.crustColor || it.b.color;
                ctx.fill();
                ctx.strokeStyle = it.b.color;
                ctx.lineWidth = 2;
                ctx.stroke();
              }
              if (!it.compact || isCurBody || isSel || isHov) {
                ctx.font = 'bold 11px "Courier New", monospace';
                ctx.textAlign = "center";
                ctx.fillStyle = isCurBody ? "#22d3ee" : isSel ? "#fde047" : "#f8fafc";
                if (!it.compact) {
                  ctx.fillText(isCurBody ? `${it.b.name} (YOU)` : it.b.name, it.x, it.y + it.r + 16);
                }
              }
              tpHitTargets.push({ kind: "body", idx: i, id: `body:${it.b.id}`, bodyId: it.b.id, label: `Open ${it.b.name} Teleport Map`, x: it.x, y: it.y, hitR: Math.max(9, it.r + (it.compact ? 4 : 12)) });
            }

            // Magnified Hover/Selection Rotating Globe Loupe for dense moon systems (Jupiter 95 / Saturn 146!)
            if (focusedMoonCoord && focusedMoonCoord.compact) {
              const fm = focusedMoonCoord.b;
              const lw = 212;
              const lh = 94;
              const lx = focusedMoonCoord.x > W * 0.58 ? 14 : W - lw - 14;
              const ly = focusedMoonCoord.y > H * 0.5 ? 14 : H - lh - 14;
              ctx.save();
              ctx.fillStyle = "rgba(9, 13, 24, 0.96)";
              ctx.fillRect(lx, ly, lw, lh);
              ctx.strokeStyle = "#facc15";
              ctx.lineWidth = 2;
              ctx.strokeRect(lx, ly, lw, lh);
              if (Space.drawRotatingBodyGlobe) {
                Space.drawRotatingBodyGlobe(ctx, fm, lx + 42, ly + lh * 0.5, 28, now, 1.0);
              } else {
                ctx.beginPath();
                ctx.arc(lx + 42, ly + lh * 0.5, 28, 0, Math.PI * 2);
                ctx.fillStyle = fm.color;
                ctx.fill();
              }
              ctx.textAlign = "left";
              ctx.fillStyle = "#fde047";
              ctx.font = 'bold 14px "Courier New", monospace';
              ctx.fillText(fm.name.slice(0, 14), lx + 80, ly + 28);
              ctx.fillStyle = "#cbd5e1";
              ctx.font = 'bold 11px "Courier New", monospace';
              ctx.fillText(`Gravity: ${Number(fm.g0).toFixed(3)}g`, lx + 80, ly + 48);
              ctx.fillText(`Radius: ${Math.round(fm.radius)} blk`, lx + 80, ly + 64);
              ctx.fillStyle = "#7dd3fc";
              ctx.font = 'bold 10px "Courier New", monospace';
              ctx.fillText("Click: Gates · Enter", lx + 80, ly + 82);
              ctx.restore();
            }
          } else {
            const b = inspectedBody;
            const cx = W * 0.5;
            const cy = H * 0.5;
            const R = Math.min(W * 0.34, H * 0.41);
            const solidR = b.id === "earth" ? Space.EARTH_SOLID_R : b.collisionRadius;

            ctx.beginPath();
            ctx.arc(cx, cy, R + 8, 0, Math.PI * 2);
            ctx.fillStyle = b.id === "earth" ? "rgba(96, 165, 250, 0.25)" : (b.atmoColor || "rgba(148, 163, 184, 0.14)");
            ctx.fill();

            const bodyCored = b.id === "earth" ? !!st.planetCoreBroken : (st.coredBodies || []).includes(b.id);
            const hasLayers = b.id === "earth" || b.radius >= 120;
            if (bodyCored && hasLayers) {
              if (b.id === "earth") {
                for (let si = 0; si < C.STRATA.length; si++) {
                  const stLayer = C.STRATA[si];
                  const rr = R * Math.max(0.04, (solidR - stLayer.rowStart) / solidR);
                  ctx.beginPath();
                  ctx.arc(cx, cy, rr, 0, Math.PI * 2);
                  ctx.fillStyle = stLayer.fill;
                  ctx.fill();
                  ctx.strokeStyle = "rgba(255,255,255,0.08)";
                  ctx.lineWidth = 1;
                  ctx.stroke();
                }
                ctx.beginPath(); ctx.arc(cx, cy, 8, 0, Math.PI * 2); ctx.fillStyle = "#fde047"; ctx.fill();
                ctx.beginPath(); ctx.arc(cx, cy, 5, 0, Math.PI * 2); ctx.fillStyle = "#ff7300"; ctx.fill();
                ctx.beginPath(); ctx.arc(cx, cy, 2.5, 0, Math.PI * 2); ctx.fillStyle = "#ff0022"; ctx.fill();
              } else {
                ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fillStyle = b.crustColor || b.color; ctx.fill();
                ctx.beginPath(); ctx.arc(cx, cy, R * 0.55, 0, Math.PI * 2); ctx.fillStyle = b.mantleColor || "#334155"; ctx.fill();
                ctx.beginPath(); ctx.arc(cx, cy, R * 0.14, 0, Math.PI * 2); ctx.fillStyle = b.coreColor || "#ff5e00"; ctx.fill();
              }
            } else {
              // Hide internal geological layers & core until this body's core is reached!
              ctx.beginPath();
              ctx.arc(cx, cy, R, 0, Math.PI * 2);
              ctx.fillStyle = "#090d18";
              ctx.fill();
            }
            ctx.beginPath();
            ctx.arc(cx, cy, R, 0, Math.PI * 2);
            ctx.strokeStyle = b.id === "earth" ? "#22c55e" : b.color;
            ctx.lineWidth = 2;
            ctx.stroke();

            const bodyNodes = nodes.filter((n) => (n.bodyId || "earth") === b.id);
            const selectedDest = gateOthers[tpSelectedIdx] || null;
            let curPos = null;
            let selPos = null;
            // Item #26: Align N/S axis gates straight vertically (nx=cx) and W/E axis gates straight horizontally (ny=cy)!
            const nodePts = bodyNodes.map((n) => {
              const isVertAxis = n.isSpaceGate || n.axis === "north" || n.axis === "south" || Math.abs(n.col - bCenterC) <= 60;
              const isHorizAxis = !n.isSpaceGate && (n.axis === "west" || n.axis === "east" || Math.abs(n.row - bCenterR) <= 60);
              const nx = isVertAxis ? cx : cx + ((n.col - bCenterC) / Math.max(1, solidR)) * R;
              const ny = isHorizAxis ? cy : cy + ((n.row - bCenterR) / Math.max(1, solidR)) * R;
              if (n.id === curId) curPos = { x: nx, y: ny };
              if (selectedDest && n.id === selectedDest.id) selPos = { x: nx, y: ny };
              return { n, x: nx, y: ny };
            });

            if (curPos && selPos) {
              ctx.save();
              ctx.setLineDash([4, 4]);
              ctx.strokeStyle = "rgba(250, 204, 21, 0.75)";
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.moveTo(curPos.x, curPos.y);
              ctx.lineTo(selPos.x, selPos.y);
              ctx.stroke();
              ctx.restore();
            }

            for (let i = 0; i < nodePts.length; i++) {
              const pt = nodePts[i];
              const isCur = pt.n.id === curId;
              const isSel = !!(selectedDest && pt.n.id === selectedDest.id);
              const isHov = tpMapHoverId === pt.n.id;
              const otherIdx = gateOthers.findIndex((o) => o.id === pt.n.id);

              if (isCur) {
                const rad = pulse ? 12 : 7;
                ctx.beginPath();
                ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
                ctx.strokeStyle = pulse ? "#ffffff" : "#22d3ee";
                ctx.lineWidth = 2.5;
                ctx.stroke();
              }
              if (isSel || isHov) {
                ctx.beginPath();
                ctx.arc(pt.x, pt.y, 10, 0, Math.PI * 2);
                ctx.strokeStyle = "#facc15";
                ctx.lineWidth = 2;
                ctx.stroke();
              }
              ctx.fillStyle = "#090a0f";
              ctx.fillRect(Math.round(pt.x) - 5, Math.round(pt.y) - 5, 10, 10);
              ctx.fillStyle = isCur ? (pulse ? "#ffffff" : "#22d3ee") : isSel ? "#facc15" : "#e879f9";
              ctx.fillRect(Math.round(pt.x) - 3, Math.round(pt.y) - 3, 6, 6);

              if (isCur || isSel || isHov) {
                ctx.font = 'bold 10px "Courier New", monospace';
                ctx.textAlign = pt.x > cx ? "right" : "left";
                ctx.fillStyle = isCur ? "#22d3ee" : "#fde047";
                const lbl = isCur ? `YOU (${pt.n.depthM.toLocaleString()}m)` : pt.n.name.replace(/ \(.*\)$/, "");
                ctx.fillText(lbl, pt.x + (pt.x > cx ? -10 : 10), pt.y + 4);
              }
              tpHitTargets.push({ kind: "gate", id: pt.n.id, otherIdx, label: `${pt.n.name} (${pt.n.depthM.toLocaleString()}m)${isCur ? " [CURRENT]" : ""}`, x: pt.x, y: pt.y, hitR: 13 });
            }
          }

          tpMapRafId = requestAnimationFrame(drawTpMap);
        };
        tpMapRafId = requestAnimationFrame(drawTpMap);

        tpCvs.addEventListener("wheel", (e) => {
          if (e.ctrlKey || e.metaKey) return;
          e.preventDefault();
          const nowMs = performance.now();
          if (nowMs - tpWheelLastEventAt > 260) tpWheelAccum = 0;
          tpWheelLastEventAt = nowMs;
          if (nowMs - tpWheelLastSwitchAt < 480) return;
          const step = Math.max(-80, Math.min(80, e.deltaY));
          if (Math.sign(step) !== Math.sign(tpWheelAccum) && Math.abs(step) > 4) tpWheelAccum = 0;
          tpWheelAccum += step;
          if (Math.abs(tpWheelAccum) < 160) return;
          const dir = Math.sign(tpWheelAccum);
          tpWheelAccum = 0;
          tpWheelLastSwitchAt = nowMs;
          if (dir > 0) {
            if (tpMapViewMode === "gates" && (canZoomOutToPlanet || canZoomOutToSystem)) {
              sound.playUiZoom?.(true);
              tpSelectedIdx = -1;
              tpMapViewMode = canZoomOutToPlanet ? "planet" : "system";
              renderBuildingModal();
            } else if (tpMapViewMode === "planet" && canZoomOutToSystem) {
              sound.playUiZoom?.(true);
              tpSelectedIdx = -1;
              tpMapViewMode = "system";
              renderBuildingModal();
            }
          } else if (dir < 0) {
            if (tpMapViewMode === "system") {
              sound.playUiZoom?.(false);
              tpSelectedIdx = -1;
              tpMapViewMode = canZoomOutToPlanet ? "planet" : "gates";
              renderBuildingModal();
            } else if (tpMapViewMode === "planet") {
              sound.playUiZoom?.(false);
              tpSelectedIdx = -1;
              tpMapViewMode = "gates";
              renderBuildingModal();
            }
          }
        }, { passive: false });

        tpCvs.addEventListener("mousemove", (e) => {
          const rect = tpCvs.getBoundingClientRect();
          const mx = ((e.clientX - rect.left) / rect.width) * tpCvs.width;
          const my = ((e.clientY - rect.top) / rect.height) * tpCvs.height;
          let found = null;
          let bestD = Infinity;
          for (let i = 0; i < tpHitTargets.length; i++) {
            const h = tpHitTargets[i];
            const d = Math.hypot(mx - h.x, my - h.y);
            if (d <= h.hitR && d < bestD) { bestD = d; found = h; }
          }
          tpMapHoverId = found ? found.id : null;
          tpCvs.style.cursor = found ? "pointer" : "default";
          if (tpTip) {
            tpTip.textContent = found
              ? found.label
              : tpMapViewMode === "gates"
              ? "Hover or click a gate dot · W/S/A/D or Arrows + ENTER to warp"
              : "Click a world to open its gates · W/S + ENTER";
          }
        });

        tpCvs.addEventListener("click", (e) => {
          const rect = tpCvs.getBoundingClientRect();
          const mx = ((e.clientX - rect.left) / rect.width) * tpCvs.width;
          const my = ((e.clientY - rect.top) / rect.height) * tpCvs.height;
          let found = null;
          let bestD = Infinity;
          for (let i = 0; i < tpHitTargets.length; i++) {
            const h = tpHitTargets[i];
            const d = Math.hypot(mx - h.x, my - h.y);
            if (d <= h.hitR && d < bestD) { bestD = d; found = h; }
          }
          if (!found) return;
          if (found.kind === "body") {
            sound.playUiZoom?.(false);
            tpMapBodyId = found.bodyId;
            tpSelectedIdx = -1;
            tpMapViewMode = tpMapViewMode === "system" && canZoomOutToPlanet ? "planet" : "gates";
            renderBuildingModal();
          } else if (found.kind === "gate" && found.otherIdx >= 0) {
            sound.playUiTick?.(1.0);
            tpSelectedIdx = found.otherIdx;
            stepTeleportSelection(0, true);
          }
        });

        tpCvs.addEventListener("dblclick", (e) => {
          if (tpMapViewMode !== "gates") return;
          const rect = tpCvs.getBoundingClientRect();
          const mx = ((e.clientX - rect.left) / rect.width) * tpCvs.width;
          const my = ((e.clientY - rect.top) / rect.height) * tpCvs.height;
          for (let i = 0; i < tpHitTargets.length; i++) {
            const h = tpHitTargets[i];
            if (h.kind === "gate" && h.otherIdx >= 0 && Math.hypot(mx - h.x, my - h.y) <= h.hitR) {
              const dest = gateOthers[h.otherIdx];
              if (dest) {
                closeBuildingModal();
                game.warpToTeleportNode(dest.id);
                refreshHUD();
              }
              return;
            }
          }
        });

        bldBody.querySelectorAll("[data-tp-open-body]").forEach((btn) => {
          btn.onclick = () => {
            sound.playUiZoom?.(false);
            tpMapBodyId = btn.dataset.tpOpenBody;
            tpSelectedIdx = -1;
            tpMapViewMode = "gates";
            renderBuildingModal();
          };
        });
        bldBody.querySelectorAll("[data-tp-open-planet]").forEach((btn) => {
          btn.onclick = () => {
            sound.playUiZoom?.(false);
            tpMapBodyId = btn.dataset.tpOpenPlanet;
            tpSelectedIdx = -1;
            const pMoons = Space.SOLAR_BODIES.filter((m) => m.parentId === tpMapBodyId && discoveredBodySet.has(m.id));
            tpMapViewMode = pMoons.length > 0 ? "planet" : "gates";
            renderBuildingModal();
          };
        });
      } else {
        const others = nodes
          .filter((n) => n.id !== curId)
          .sort((a, b) => ((a.isSpaceGate ? -1 : 0) - (b.isSpaceGate ? -1 : 0)) || (a.row - b.row) || (a.col - b.col));
        tpCurrentList = others;
        tpCurrentCenter = { col: C.CORE_CENTER.col, row: C.CORE_CENTER.row };
        bldTitle.innerHTML = `${ico("portal", 16)} TELEPORT NETWORK — ${curNode ? curNode.name.toUpperCase() : "HUB"}`;

        let defaultIdx = 0;
        if (curId === "surface") {
          for (let i = 1; i < others.length; i++) {
            const cur = others[i];
            const best = others[defaultIdx];
            if ((cur.coreDepthM || 0) > (best.coreDepthM || 0) || ((cur.coreDepthM || 0) === (best.coreDepthM || 0) && cur.index < best.index)) {
              defaultIdx = i;
            }
          }
        } else {
          const surfIdx = others.findIndex((n) => n.id === "surface");
          defaultIdx = surfIdx !== -1 ? surfIdx : 0;
        }
        if (tpSelectedIdx < 0 || tpSelectedIdx >= others.length) tpSelectedIdx = defaultIdx;

        const destHtml = others.length === 0
          ? `<div class="row-card">
               <div class="row-card-info">
                 <h4>No Underground Gates Discovered Yet</h4>
                 <p>Symmetric Teleport Gates are hidden every <strong>~1,000m</strong> across both halves of the planet (~1,000m–~4,000m, Core at <strong>~5,000m</strong>, and mirrored South ~6,000m–~9,000m). Buy <strong>Teleport Locator</strong> in Upgrade Garage to point toward the closest gate on your map edge.</p>
               </div>
             </div>`
          : others
              .map((d, idx) => {
                const distM = d.isSurface ? game.getDepthMeters() : Math.round(Math.hypot(d.col - pc, d.row - pr) * METERS_PER_ROW);
                const isSel = idx === tpSelectedIdx;
                const keyBadge = isSel ? " [ENTER]" : idx < 4 ? ` [${idx + 1}]` : "";
                const defaultTag = idx === defaultIdx ? ` <span style="color:#e879f9;font-size:11px;">[DEFAULT]</span>` : "";
                return `
                  <div class="row-card tp-dest-card${isSel ? " tp-selected" : ""}" data-tp-idx="${idx}">
                    <div class="row-card-info">
                      <h4><span class="tp-cursor">${isSel ? "> " : ""}</span>${ico(d.isSurface ? "top" : "portal", 12)} ${d.name}${defaultTag}</h4>
                      <p>Depth: <strong>${d.depthM.toLocaleString()}m</strong> (Core dist: ${(5000 - (d.coreDepthM || 0)).toLocaleString()}m) · Distance from you: ${distM.toLocaleString()}m</p>
                    </div>
                    <button class="cta-btn primary" data-tp-dest="${d.id}">WARP${keyBadge}</button>
                  </div>
                `;
              })
              .join("");

        bldBody.innerHTML = `
          <div class="row-card" style="border-color:#9333ea;">
            <div class="row-card-info">
              <h4>Current Station: ${curNode ? curNode.name : "Surface Hub"} (${game.getDepthMeters().toLocaleString()}m)</h4>
              <p>${others.length > 0 ? "Use <strong>W / S</strong> or <strong>↑ / ↓</strong> to choose portal, then <strong>ENTER</strong> to warp (or press <strong>1–4</strong>):" : "Discover an underground gate to unlock fast travel between locations."}</p>
            </div>
          </div>
          ${destHtml}
        `;
      }

      const initialCards = bldBody.querySelectorAll(".tp-dest-card");
      if (initialCards[tpSelectedIdx]) {
        initialCards[tpSelectedIdx].scrollIntoView({ block: "nearest" });
      }

      bldBody.querySelectorAll(".tp-dest-card").forEach((card) => {
        card.addEventListener("mousemove", (e) => {
          if (tpLastMouseX === null || tpLastMouseY === null) {
            tpLastMouseX = e.clientX;
            tpLastMouseY = e.clientY;
            return;
          }
          if (Math.abs(e.clientX - tpLastMouseX) < 4 && Math.abs(e.clientY - tpLastMouseY) < 4) {
            return;
          }
          tpLastMouseX = e.clientX;
          tpLastMouseY = e.clientY;
          const targetIdx = Number(card.dataset.tpIdx) || 0;
          if (targetIdx !== tpSelectedIdx) {
            tpSelectedIdx = targetIdx;
            stepTeleportSelection(0, false);
          }
        });
        card.addEventListener("click", (e) => {
          if (e.target.closest("[data-tp-dest]")) return;
          const targetIdx = Number(card.dataset.tpIdx) || 0;
          if (targetIdx !== tpSelectedIdx) {
            sound.playUiTick?.(1.0);
            tpSelectedIdx = targetIdx;
            stepTeleportSelection(0, false);
          }
        });
      });

      bldBody.querySelectorAll("[data-tp-dest]").forEach((btn) => {
        btn.onclick = () => {
          const destId = btn.dataset.tpDest;
          closeBuildingModal();
          game.warpToTeleportNode(destId);
          refreshHUD();
        };
      });
    } else if (currentBuildingId === "bestiary") {
      // Item #17: Block Bestiary square grid covering ALL Solar System blocks (? until dug!)
      const bestiaryMap = st.blocksBestiary || {};
      const entries = [];
      MINERALS.forEach((m) => entries.push({ key: `ore:${m.id}`, cat: "earth_ores", name: m.name, color: m.color, desc: `Earth Ore · Min Drill Lv.${m.minDrillLv} · Base $${(game.getAdjustedOreValue(m.value)).toLocaleString()}` }));
      if (Space) {
        Space.SPACE_MINERALS.forEach((m) => entries.push({ key: `ore:${m.id}`, cat: "cosmic_ores", name: m.name, color: m.color, desc: `${m.body.toUpperCase()} Ore · Min Drill Lv.${m.minDrillLv} · ${m.slots || 1} slots` }));
        if (Space.EXCLUSIVE_MOON_ORES) {
          Space.EXCLUSIVE_MOON_ORES.forEach((m) => entries.push({ key: `ore:${m.id}`, cat: "cosmic_ores", name: m.name, color: m.color, desc: `Exclusive Moon Relic-Gem · Min Drill Lv.${m.minDrillLv}` }));
        }
      }
      C.STRATA.forEach((s) => entries.push({ key: `stratum:${s.id}`, cat: "earth_rock", name: s.name, color: s.fill, desc: `Earth Stratum (${s.rowStart * 5}m – ${s.rowEnd * 5}m) · Min Drill Lv.${s.minDrillLv}` }));
      entries.push({ key: "rock:boulder", cat: "earth_rock", name: "Hard Rock Boulder", color: "#64748b", desc: "Tough underground rock obstacle · Requires Drill Lv.3+" });
      if (Space) {
        Space.SOLAR_BODIES.filter((b) => b.id !== "earth" && !b.parentId || b.id === "moon").forEach((b) => {
          const bands = b.id === "sun" ? 7 : (b.id === "jupiter" || b.id === "saturn") ? 5 : (b.id === "uranus" || b.id === "neptune") ? 4 : b.id === "moon" ? 6 : 3;
          for (let li = 0; li < bands; li++) {
            const lInfo = Space.getBodyLayerInfo(b, Math.min(0.95, li / Math.max(1, bands)), game.world.seed);
            entries.push({ key: `body:${b.id}:L${li}`, cat: "cosmic_rock", name: `${b.name} Layer ${li + 1}`, color: lInfo.color || b.color, desc: `${b.name} rock stratum #${li + 1}` });
          }
        });
      }
      entries.push({ key: "core:1", cat: "special", name: "Outer Core (Yellow)", color: "#fde047", desc: "Outer planetary core layer." });
      entries.push({ key: "core:2", cat: "special", name: "Inner Core (Orange)", color: "#ff7300", desc: "Super-dense inner core layer." });
      entries.push({ key: "core:3", cat: "special", name: "Core Heart (Crimson)", color: "#ff0022", desc: "Central singularity core block." });
      C.RELICS.forEach((r) => entries.push({ key: `relic:${r.id}`, cat: "special", name: r.name, color: r.color, desc: `Ancient Relic · Bonus $${r.value.toLocaleString()}` }));
      entries.push({ key: "hazard:gas", cat: "special", name: "Gas Pocket", color: "#84cc16", desc: "Explosive subterranean pocket." });
      entries.push({ key: "hazard:lava", cat: "special", name: "Magma Pocket", color: "#f97316", desc: "Volatile molten hazard." });

      const foundCount = entries.filter((e) => (bestiaryMap[e.key] || 0) > 0).length;
      bldTitle.innerHTML = `${ico("bestiary", 16)} BLOCK BESTIARY (${foundCount} / ${entries.length})`;
      const filtered = bestiaryFilterCat === "all" ? entries : entries.filter((e) => e.cat === bestiaryFilterCat);
      if (!bestiarySelectedKey || !filtered.some((e) => e.key === bestiarySelectedKey)) {
        bestiarySelectedKey = filtered[0]?.key || null;
      }
      const cats = [
        ["all", "All"],
        ["earth_ores", "Earth Ores"],
        ["cosmic_ores", "Cosmic Ores"],
        ["earth_rock", "Earth Strata"],
        ["cosmic_rock", "Cosmic Rock"],
        ["special", "Cores / Relics"],
      ];
      bldBody.innerHTML = `
        <div class="bestiary-filters">
          ${cats.map(([id, lbl]) => `<button type="button" class="tab-btn${bestiaryFilterCat === id ? " active" : ""}" data-bcat="${id}">${lbl}</button>`).join("")}
        </div>
        <div class="bestiary-grid" id="bestiary-grid">
          ${filtered.map((e) => {
            const cnt = bestiaryMap[e.key] || 0;
            const found = cnt > 0;
            const sel = e.key === bestiarySelectedKey ? " selected" : "";
            return `<button type="button" class="bestiary-cell${found ? " found" : ""}${sel}" data-bkey="${e.key}" title="${found ? e.name : "Undiscovered"}">
              ${found ? `<span class="bestiary-swatch" style="background:${e.color};"></span><span class="bestiary-count">${formatGaugeNum(cnt, 0)}</span>` : "?"}
            </button>`;
          }).join("")}
        </div>
        <div class="bestiary-detail" id="bestiary-detail"></div>
      `;
      const updateBestiaryDetail = (k) => {
        const det = document.getElementById("bestiary-detail");
        if (!det) return;
        const item = entries.find((x) => x.key === k);
        if (!item) { det.textContent = "Select a block square to inspect."; return; }
        const cnt = bestiaryMap[item.key] || 0;
        if (cnt <= 0) {
          det.innerHTML = `<strong>??? Undiscovered Block</strong><div style="color:#94a3b8;font-size:11px;">Mine this block underground to reveal its appearance, details, and total dug.</div>`;
        } else {
          det.innerHTML = `<strong><span class="ore-swatch" style="background:${item.color};"></span>${item.name}</strong> · <span style="color:#fde047;">Dug: ${cnt.toLocaleString()}</span><div style="color:#cbd5e1;font-size:11px;margin-top:2px;">${item.desc}</div>`;
        }
      };
      updateBestiaryDetail(bestiarySelectedKey);
      bldBody.querySelectorAll("[data-bcat]").forEach((btn) => {
        btn.onclick = () => { bestiaryFilterCat = btn.dataset.bcat; renderBuildingModal(); };
      });
      bldBody.querySelectorAll("[data-bkey]").forEach((btn) => {
        const pick = () => {
          bestiarySelectedKey = btn.dataset.bkey;
          bldBody.querySelectorAll(".bestiary-cell.selected").forEach((el) => el.classList.remove("selected"));
          btn.classList.add("selected");
          updateBestiaryDetail(bestiarySelectedKey);
        };
        btn.onclick = pick;
        btn.onmouseover = pick;
      });
    } else if (currentBuildingId === "achievements") {
      game.checkAchievements(true);
      const counts = Ach.getCombinedCounts ? Ach.getCombinedCounts(st, game.achBits) : { unlocked: game.achUnlockedCount, total: Ach.ACHIEVEMENTS.length };
      const totalAch = counts.total;
      const doneAch = counts.unlocked;
      bldTitle.innerHTML = `${ico("trophy", 16)} ACHIEVEMENTS (${doneAch} / ${totalAch})`;

      const agg = Ach.computeAggregates(st);
      const spaceVis = st.spaceUnlocked && Space ? Space.getVisibleSpaceAchievements(st) : [];
      const unlockedSp = new Set(st.unlockedSpaceAch || []);
      const unlockedCoop = new Set(st.unlockedCoopAch || []);
      const showCoopAch = !!(st.isCoop || unlockedCoop.size > 0);
      const coopList = showCoopAch && Array.isArray(Ach.COOP_ACHIEVEMENTS) ? Ach.COOP_ACHIEVEMENTS : [];
      const combined = Ach.ACHIEVEMENTS.map((a) => ({ ...a, isSpace: false, isCoop: false, done: Ach.isUnlocked(game.achBits, a.idx) }));
      spaceVis.forEach((sa) => {
        combined.push({
          idx: combined.length,
          id: sa.id,
          cat: "space",
          tier: sa.tier,
          name: sa.name,
          desc: sa.desc,
          target: 1,
          isSpace: true,
          isCoop: false,
          done: unlockedSp.has(sa.id),
        });
      });
      coopList.forEach((ca) => {
        combined.push({
          idx: combined.length,
          id: ca.id,
          cat: "coop",
          tier: ca.tier,
          name: ca.name,
          desc: ca.desc,
          target: ca.target,
          isSpace: false,
          isCoop: true,
          valFn: ca.valFn,
          done: unlockedCoop.has(ca.id),
        });
      });

      const filtered = [];
      for (let i = 0; i < combined.length; i++) {
        const a = combined[i];
        if (achFilterStatus === "done" && !a.done) continue;
        if (achFilterStatus === "locked" && a.done) continue;
        if (achFilterCat !== "all" && a.cat !== achFilterCat) continue;
        if (achFilterTier !== "all" && String(a.tier) !== achFilterTier) continue;
        filtered.push(a);
      }

      if (filtered.length > 0 && !filtered.some((a) => a.idx === achSelectedIdx)) {
        achSelectedIdx = filtered[0].idx;
      }

      const legendHtml = [1, 2, 3, 4, 5, 6]
        .map((t) => {
          const ti = Ach.ACH_TIERS[t];
          return `<span class="ach-leg-item"><span class="ach-leg-dot" style="background:${ti.color};"></span>${ti.name}</span>`;
        })
        .join("");

      const squaresHtml = filtered
        .map((a) => {
          const sel = a.idx === achSelectedIdx ? " selected" : "";
          return `<div class="ach-sq${a.done ? ` done t${a.tier}` : ""}${sel}" data-ach="${a.idx}" title="#${a.idx + 1}: ${a.name}"></div>`;
        })
        .join("");

      const cats = Ach.ACH_CATEGORIES.filter((c) => c.id !== "coop" || showCoopAch);
      if (st.spaceUnlocked && spaceVis.length > 0) {
        cats.push({ id: "space", label: `Cosmos (${spaceVis.length})` });
      }

      bldBody.innerHTML = `
        <div class="ach-summary">
          <div><strong style="color:#facc15">${doneAch.toLocaleString()} / ${totalAch.toLocaleString()}</strong> Completed (${((doneAch / totalAch) * 100).toFixed(1)}%) · Showing <strong>${filtered.length}</strong></div>
          <div class="ach-legend">
            <span class="ach-leg-item"><span class="ach-leg-dot" style="background:#1e293b;"></span>Locked</span>
            ${legendHtml}
          </div>
        </div>
        <div class="ach-filters">
          <select id="ach-filter-status" class="ach-select">
            <option value="all"${achFilterStatus === "all" ? " selected" : ""}>All Status</option>
            <option value="done"${achFilterStatus === "done" ? " selected" : ""}>Completed (${doneAch})</option>
            <option value="locked"${achFilterStatus === "locked" ? " selected" : ""}>Locked (${totalAch - doneAch})</option>
          </select>
          <select id="ach-filter-cat" class="ach-select">
            ${cats.map((c) => `<option value="${c.id}"${achFilterCat === c.id ? " selected" : ""}>${c.label}</option>`).join("")}
          </select>
          <select id="ach-filter-tier" class="ach-select">
            <option value="all"${achFilterTier === "all" ? " selected" : ""}>All Complexities</option>
            ${[1, 2, 3, 4, 5, 6].map((t) => `<option value="${t}"${achFilterTier === String(t) ? " selected" : ""}>Tier ${t}: ${Ach.ACH_TIERS[t].name}</option>`).join("")}
          </select>
        </div>
        <div id="ach-detail" class="ach-detail-bar"></div>
        <div id="ach-grid" class="ach-grid">
          ${squaresHtml || `<div style="grid-column:1/-1;color:#94a3b8;text-align:center;padding:16px;">No achievements match the selected filters.</div>`}
        </div>
      `;

      const detailEl = document.getElementById("ach-detail");
      const updateDetail = (idx) => {
        const a = combined[idx];
        if (!a) {
          detailEl.innerHTML = `<div class="ach-detail-desc">Hover or click any square below to inspect achievement details.</div>`;
          return;
        }
        const done = a.done;
        const ti = Ach.ACH_TIERS[a.tier];
        const prog = a.isSpace
          ? { cur: done ? 1 : 0, target: 1 }
          : a.isCoop
            ? { cur: Math.min(a.target, Math.max(0, a.valFn ? a.valFn(st, agg) : 0)), target: a.target }
            : Ach.getProgress(st, idx, agg);
        detailEl.style.borderColor = done ? ti.color : "#475569";
        detailEl.innerHTML = `
          <div class="ach-detail-top">
            <div>
              <strong style="color:${done ? ti.text : "#f8fafc"}">#${idx + 1} · ${a.name}</strong>
              <span class="ach-tier-badge" style="color:${ti.text};border-color:${ti.color};margin-left:6px;">${ti.name}</span>
            </div>
            <span style="font-size:12px;font-weight:900;color:${done ? "#4ade80" : "#94a3b8"}">${done ? `${ico("check", 12)} COMPLETED` : `${ico("lock", 12)} ${prog.cur.toLocaleString()} / ${prog.target.toLocaleString()}`}</span>
          </div>
          <div class="ach-detail-desc">${a.desc}</div>
        `;
      };
      updateDetail(achSelectedIdx);

      document.getElementById("ach-filter-status").onchange = (e) => {
        achFilterStatus = e.target.value;
        renderBuildingModal();
      };
      document.getElementById("ach-filter-cat").onchange = (e) => {
        achFilterCat = e.target.value;
        renderBuildingModal();
      };
      document.getElementById("ach-filter-tier").onchange = (e) => {
        achFilterTier = e.target.value;
        renderBuildingModal();
      };

      const gridEl = document.getElementById("ach-grid");
      const onSquareInspect = (e) => {
        const sq = e.target.closest(".ach-sq");
        if (!sq) return;
        const idx = Number(sq.dataset.ach);
        if (idx === achSelectedIdx && e.type === "mouseover") return;
        const prev = gridEl.querySelector(".ach-sq.selected");
        if (prev) prev.classList.remove("selected");
        sq.classList.add("selected");
        achSelectedIdx = idx;
        updateDetail(idx);
      };
      gridEl.addEventListener("mouseover", onSquareInspect);
      gridEl.addEventListener("click", onSquareInspect);
    } else if (currentBuildingId === "saves") {
      // Item #13: Clean normal-game Save Slots menu (no header count row, no auto-save toggle; click row to select & edit inline!)
      const isIronman = !!(game.isCanonicalIronman && game.isCanonicalIronman());
      bldTitle.innerHTML = isIronman ? `${ico("slots", 16)} SAVE SLOTS (IRONMAN LOCKED)` : `${ico("slots", 16)} SAVE SLOTS`;
      const slots = game.getSaveSlotsIndex();
      const activeIdx = game.getActiveSlotIndex();
      if (selectedSaveSlot === null || selectedSaveSlot < 0 || selectedSaveSlot >= MAX_SAVE_SLOTS) {
        selectedSaveSlot = activeIdx !== null ? activeIdx : 0;
      }
      const cardsHtml = slots.map((slot, i) => {
        const isActive = activeIdx === i;
        const isSelected = selectedSaveSlot === i;
        const isEmpty = !slot || slot.empty;
        const dDef = DIFFICULTIES[slot?.difficulty || "canonical"] || DIFFICULTIES.canonical;
        const slotLocked = isIronman && activeIdx !== null && i !== activeIdx;
        const dateStr = !isEmpty && slot.savedAt ? new Date(slot.savedAt).toLocaleString() : "";
        const editNameVal = (!isEmpty ? (slot.name || `Mine #${i + 1}`) : (st.saveName || `Mine #${i + 1}`)).replace(/"/g, "&quot;");
        const headHtml = isEmpty
          ? `<div class="save-slot-row-head">
               <div><strong style="color:${isSelected ? "#f8fafc" : "#64748b"};">Slot #${i + 1} — Empty</strong>${isActive ? ` <span style="color:#4ade80;font-size:10px;">[ACTIVE]</span>` : ""}</div>
               <span style="font-size:10px;color:#475569;">${isSelected ? "SELECTED" : "Click to select"}</span>
             </div>`
          : `<div class="save-slot-row-head">
               <div>
                 <strong>Slot #${i + 1} · ${slot.name || `Mine #${i + 1}`}${isActive ? ` <span style="color:#4ade80;font-size:10px;">[ACTIVE]</span>` : ""}${slot.isCoop ? ` <span style="color:#22d3ee;font-size:10px;">[CO-OP: ${slot.coopRoomName || slot.coopRoomKey}]</span>` : ""}</strong>
                 <div style="font-size:10px;color:#94a3b8;">
                   <span style="color:${dDef.color};font-weight:900;">${dDef.name.toUpperCase()}</span> · Depth: ${(slot.depthM || 0).toLocaleString()}m · Cash: ${formatCashShort(slot.money || 0)} · ${dateStr}
                 </div>
               </div>
             </div>`;
        const controlsHtml = isSelected
          ? `<div class="save-slot-edit-bar">
               <input type="text" id="selected-slot-name" class="save-input" maxlength="32" value="${editNameVal}" placeholder="Save name..." />
               <button class="cta-btn${isEmpty ? " primary" : ""}" id="sel-slot-save" data-slot-save="${i}" ${slotLocked ? "disabled" : ""}>${slotLocked ? `${ico("lock", 12)} Locked (Canonical)` : isActive ? `${ico("save", 12)} Overwrite` : `${ico("save", 12)} Save`}</button>
               ${!isEmpty ? `<button class="cta-btn primary" id="sel-slot-load" data-slot-load="${i}">${ico("play", 12)} Load</button>` : ""}
               ${!isEmpty ? `<button class="cta-btn" id="sel-slot-del" data-slot-del="${i}" style="border-color:#ef4444;color:#fca5a5;" title="Delete">${ico("trash", 12)} Delete</button>` : ""}
             </div>`
          : "";
        return `<div class="save-slot-card${isActive ? " active" : ""}${!isEmpty && slot.isCoop ? " coop" : ""}${isSelected ? " selected" : ""}" data-select-slot="${i}">${headHtml}${controlsHtml}</div>`;
      }).join("");

      bldBody.innerHTML = `<div class="save-slot-grid">${cardsHtml}</div>`;

      bldBody.querySelectorAll("[data-select-slot]").forEach((card) => {
        card.onclick = (e) => {
          const t = e && e.target;
          if (t && (t.tagName === "INPUT" || t.tagName === "BUTTON")) return;
          const idx = Number(card.dataset.selectSlot);
          if (selectedSaveSlot !== idx) {
            selectedSaveSlot = idx;
            renderBuildingModal();
          }
        };
      });

      const selSaveBtn = bldBody.querySelector("[data-slot-save]") || document.getElementById("sel-slot-save");
      if (selSaveBtn) {
        selSaveBtn.onclick = (e) => {
          if (e && e.stopPropagation) e.stopPropagation();
          const i = Number(selSaveBtn.dataset.slotSave);
          const nm = document.getElementById("selected-slot-name")?.value?.trim() || null;
          const res = game.saveToSlot(i, nm);
          if (!res.ok) {
            sound.playDenied();
            showToast("Save Failed", res.error || "Could not write slot.", "warn");
            return;
          }
          lastSavedFlashAt = Date.now();
          sound.playUpgrade();
          refreshHUD();
          renderBuildingModal();
          showToast("Saved!", `Progress saved to Slot #${i + 1}${st.isCoop ? " & synced to Co-op room!" : "!"}`, "good");
        };
      }
      const selLoadBtn = bldBody.querySelector("[data-slot-load]") || document.getElementById("sel-slot-load");
      if (selLoadBtn) {
        selLoadBtn.onclick = (e) => {
          if (e && e.stopPropagation) e.stopPropagation();
          const i = Number(selLoadBtn.dataset.slotLoad);
          const res = game.loadFromSlot(i);
          if (!res.ok) {
            sound.playDenied();
            showToast("Load Failed", res.error || "Could not load slot.", "warn");
            return;
          }
          if (res.isCoop && Coop && res.state.coopRoomKey) {
            reconnectCoopFromState(res.state);
          } else {
            game.detachCoopSession();
          }
          clearHudCache();
          sound.playTeleport();
          closeBuildingModal();
          refreshHUD();
          game.render();
          wakeLoop();
          showToast("Loaded!", `Resumed Slot #${i + 1} (${res.state.saveName || "Mine"}).`, "good");
        };
      }
      const selDelBtn = bldBody.querySelector("[data-slot-del]") || document.getElementById("sel-slot-del");
      if (selDelBtn) {
        selDelBtn.onclick = (e) => {
          if (e && e.stopPropagation) e.stopPropagation();
          const i = Number(selDelBtn.dataset.slotDel);
          if (selDelBtn.dataset.armed !== "1") {
            selDelBtn.dataset.armed = "1";
            selDelBtn.textContent = "Confirm?";
            setTimeout(() => { if (selDelBtn.isConnected) { selDelBtn.dataset.armed = "0"; selDelBtn.innerHTML = `${ico("trash", 12)} Delete`; } }, 3500);
            return;
          }
          game.deleteSlot(i);
          sound.playRockBreak();
          refreshHUD();
          renderBuildingModal();
          showToast("Slot Cleared", `Deleted Slot #${i + 1}.`, "info");
        };
      }
    }
  }

  // Items #26 & #29: Visual wrap-around navigation across ALL Teleport modal views (gates, planet, system)
  function navigateTeleport2D(dir) {
    const list = tpCurrentList;
    if (!Array.isArray(list) || list.length === 0) return;
    if (tpMapViewMode !== "gates" || !game.state.spaceUnlocked) {
      stepTeleportSelection(dir === "up" || dir === "left" ? -1 : 1);
      return;
    }
    const cur = list[tpSelectedIdx] || list[0];
    const bc = tpCurrentCenter.col;
    const br = tpCurrentCenter.row;
    const isVert = (n) => n.isSpaceGate || n.axis === "north" || n.axis === "south" || Math.abs(n.col - bc) <= 60;
    const isHoriz = (n) => !n.isSpaceGate && (n.axis === "west" || n.axis === "east" || Math.abs(n.col - bc) > 60);
    const isCenter = (n) => !n.isSpaceGate && Math.abs(n.col - bc) <= 60 && Math.abs(n.row - br) <= 60;

    let target = null;
    if (dir === "up" || dir === "down") {
      const vertList = list
        .filter(isVert)
        .sort((a, b) => ((a.isSpaceGate ? -1 : 0) - (b.isSpaceGate ? -1 : 0)) || (a.row - b.row) || (a.col - b.col));
      if (vertList.length === 0) {
        stepTeleportSelection(dir === "up" ? -1 : 1);
        return;
      }
      if (isHoriz(cur)) {
        target = dir === "up" ? vertList[0] : vertList[vertList.length - 1];
      } else {
        const vi = vertList.findIndex((n) => n.id === cur.id);
        const safeVi = vi < 0 ? 0 : vi;
        const nextVi = dir === "up"
          ? (safeVi - 1 + vertList.length) % vertList.length
          : (safeVi + 1) % vertList.length;
        target = vertList[nextVi];
      }
    } else {
      const horizAll = list.filter((n) => isHoriz(n) || isCenter(n)).sort((a, b) => (a.col - b.col) || (a.row - b.row));
      if (horizAll.length <= 1) {
        stepTeleportSelection(dir === "left" ? -1 : 1);
        return;
      }
      if (isVert(cur) && !isCenter(cur)) {
        target = dir === "left" ? horizAll[0] : horizAll[horizAll.length - 1];
      } else {
        const hi = horizAll.findIndex((n) => n.id === cur.id);
        const safeHi = hi < 0 ? 0 : hi;
        const nextHi = dir === "left"
          ? (safeHi - 1 + horizAll.length) % horizAll.length
          : (safeHi + 1) % horizAll.length;
        target = horizAll[nextHi];
      }
    }
    if (target) {
      const nextIdx = list.findIndex((n) => n.id === target.id);
      if (nextIdx >= 0) {
        if (nextIdx !== tpSelectedIdx) sound.playUiTick?.(dir === "up" || dir === "left" ? 1.15 : 0.9);
        tpSelectedIdx = nextIdx;
        stepTeleportSelection(0, true);
      }
    }
  }

  function stepTeleportSelection(delta, shouldScroll = true) {
    const cards = bldBody.querySelectorAll(".tp-dest-card");
    if (cards.length === 0) return;
    if (tpSelectedIdx < 0 || tpSelectedIdx >= cards.length) tpSelectedIdx = 0;
    tpSelectedIdx = (((tpSelectedIdx + delta) % cards.length) + cards.length) % cards.length;
    let warpIdx = 0;
    cards.forEach((card, i) => {
      const isSel = i === tpSelectedIdx;
      card.classList.toggle("tp-selected", isSel);
      const cur = card.querySelector(".tp-cursor");
      if (cur) cur.textContent = isSel ? "> " : "";
      const btn = card.querySelector("[data-tp-dest]");
      if (btn) {
        const curWarpIdx = warpIdx++;
        const keyBadge = isSel ? " [ENTER]" : tpMapViewMode === "gates" && curWarpIdx < 4 ? ` [${curWarpIdx + 1}]` : "";
        btn.textContent = `WARP${keyBadge}`;
      }
      if (isSel && shouldScroll) card.scrollIntoView({ block: "nearest" });
    });
  }

  game.onUIUpdate = () => refreshHUD();
  game.onMapModeChange = () => {
    syncFullMapBar();
    wakeLoop();
  };
  game.onToast = showToast;
  game.onBuildingPrompt = updateBuildingPrompt;
  game.onOpenBuilding = openBuilding;
  game.onDeath = (info) => {
    document.getElementById("death-cause").textContent = info.cause;
    const listHtml =
      info.cargoLost.length > 0
        ? info.cargoLost.map((c) => c.name).slice(0, 12).join(", ") + (info.cargoLost.length > 12 ? "..." : "")
        : "None";
    const feePct = Math.round(((game.getDifficultyDef && game.getDifficultyDef().rescueFee) ?? 0.35) * 100);
    document.getElementById("death-details").innerHTML = `
      <div><strong>Unsold Cargo Lost:</strong> ${info.cargoLost.length} ores (${listHtml}) — worth <strong>$${info.cargoLostValue.toLocaleString()}</strong></div>
      <div><strong>${feePct}% Rescue Tow Fee Deducted:</strong> <span style="color:#f87171">-$${info.fee.toLocaleString()}</span></div>
      <div><strong>Remaining Cash:</strong> <span style="color:#facc15">$${info.remainingMoney.toLocaleString()}</span></div>
      <div><strong>Respawned At:</strong> <span style="color:#22d3ee">${info.respawnLabel || "Earth Surface Teleport Hub"}</span></div>
      <div style="color:#94a3b8;margin-top:6px;">Watch your red return tick on the Fuel Gauge before digging too deep!</div>
    `;
    deathModal.classList.remove("hidden");
    if (document.activeElement && typeof document.activeElement.blur === "function") document.activeElement.blur();
    const okBtn = document.getElementById("btn-death-ok");
    if (okBtn && typeof okBtn.focus === "function") okBtn.focus();
    wakeLoop();
  };
  game.onVictory = (info) => {
    const modal = document.getElementById("victory-modal");
    const badge = modal.querySelector(".title-badge");
    const heading = modal.querySelector("h2");
    const sub = modal.querySelector(".subtitle");
    const btn = document.getElementById("btn-victory-continue");
    if (info.isSunVictory) {
      if (badge) badge.innerHTML = `${ico("sun", 13)} ULTIMATE ACHIEVEMENT UNLOCKED · SOLAR CONQUEROR`;
      if (heading) heading.textContent = "SOLAR SYSTEM CONQUERED!";
      if (sub) sub.innerHTML = `You braved the Corona, drilled straight into <strong>The Sun</strong>, and shattered its blazing star-core!`;
      if (btn) btn.innerHTML = `${ico("globe", 13)} CONTINUE EXPLORING`;
      document.getElementById("victory-details").innerHTML = `
        <div><strong>Achievement Unlocked:</strong> <span style="color:#fde047">${ico("sun", 12)} Solar Conqueror (Endgame Complete!)</span></div>
        <div><strong>Total Cash:</strong> <span style="color:#4ade80">$${info.money.toLocaleString()}</span></div>
        <div><strong>Blocks Excavated:</strong> ${info.blocksDug.toLocaleString()}</div>
        <div style="color:#94a3b8;margin-top:6px;">Every planet, moon, and the Sun itself now bow to your rig. Keep exploring rare moon veins or upgrading your fleet!</div>
      `;
    } else {
      if (badge) badge.innerHTML = `${ico("trophy", 13)} FINAL ACHIEVEMENT UNLOCKED · CORE BREAKER`;
      if (heading) heading.textContent = "PLANET CORE CONQUERED!";
      if (sub) sub.innerHTML = `You shattered the blazing heart of the planet! Keep digging straight down past the Core to reach the reversed <strong>10,000m Antipode Surface</strong> and beyond.`;
      if (btn) btn.innerHTML = `${ico("pickaxe", 13)} KEEP EXPLORING (TO 10,000M)`;
      document.getElementById("victory-details").innerHTML = `
        <div><strong>Achievement Unlocked:</strong> <span style="color:#fde047">${ico("trophy", 12)} Core Breaker (+$10,000,000)</span></div>
        <div><strong>Total Cash:</strong> <span style="color:#4ade80">$${info.money.toLocaleString()}</span></div>
        <div><strong>Blocks Excavated:</strong> ${info.blocksDug.toLocaleString()}</div>
        <div style="color:#94a3b8;margin-top:6px;">Every layer past 5,000m now mirrors back upward until you break out onto the reversed 10,000m Antipode Surface!</div>
      `;
    }
    victoryModal.classList.remove("hidden");
    if (document.activeElement && typeof document.activeElement.blur === "function") document.activeElement.blur();
    const vBtn = document.getElementById("btn-victory-continue");
    if (vBtn && typeof vBtn.focus === "function") vBtn.focus();
    wakeLoop();
  };
  game.onDifficultyEnding = null;

  // Controls
  window.addEventListener("keydown", (e) => {
    sound.unlock();
    const activeEl = document.activeElement;
    const isTypingInField = !!(activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA" || activeEl.tagName === "SELECT"));
    if (isTypingInField && e.code !== "Escape") {
      // Allow ArrowUp/ArrowDown/Enter inside Teleport search input, otherwise let typing work freely!
      if (activeEl.id !== "tp-search-input" || !["ArrowUp", "ArrowDown", "Enter", "NumpadEnter"].includes(e.code)) {
        return;
      }
    }
    if (e.code === "Escape") {
      if (!buildingModal.classList.contains("hidden")) {
        closeBuildingModal();
      } else if (game.fullMapOpen) {
        game.setFullMapOpen(false);
        wakeLoop();
      } else if (welcomeModal.classList.contains("hidden") && deathModal.classList.contains("hidden") && victoryModal.classList.contains("hidden")) {
        openBuilding("hq");
      }
      return;
    }

    // Item #27: Fast held-key repeating inside Teleport Network modal (140ms delay, 55ms repeat!)
    if (!buildingModal.classList.contains("hidden") && currentBuildingId === "teleport") {
      let tpDir = null;
      if (e.code === "KeyW" || e.code === "ArrowUp") tpDir = "up";
      else if (e.code === "KeyS" || e.code === "ArrowDown") tpDir = "down";
      else if (e.code === "KeyA" || e.code === "ArrowLeft") tpDir = "left";
      else if (e.code === "KeyD" || e.code === "ArrowRight") tpDir = "right";
      if (tpDir) {
        e.preventDefault();
        if (e.repeat) return; // Custom fast repeater drives holds cleanly!
        navigateTeleport2D(tpDir);
        clearTpRepeat();
        tpRepeatKey = e.code;
        tpRepeatTimer = setTimeout(() => {
          tpRepeatInterval = setInterval(() => {
            if (currentBuildingId !== "teleport" || buildingModal.classList.contains("hidden")) {
              clearTpRepeat();
              return;
            }
            navigateTeleport2D(tpDir);
          }, 55);
        }, 140);
        return;
      }
      if (!e.repeat && tpMapViewMode === "gates") {
        const idxMap = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3 };
        if (e.code in idxMap) {
          const btns = bldBody.querySelectorAll("[data-tp-dest]");
          const btn = btns[idxMap[e.code]];
          if (btn) {
            e.preventDefault();
            btn.click();
            return;
          }
        }
      }
    }
    if ((e.code === "Enter" || e.code === "NumpadEnter") && !e.repeat) {
      // Item #7: Enter dismisses Emergency Tow & Rescue and Victory modals!
      if (!deathModal.classList.contains("hidden")) {
        e.preventDefault();
        if (typeof e.stopPropagation === "function") e.stopPropagation();
        document.getElementById("btn-death-ok").click();
        return;
      }
      if (!victoryModal.classList.contains("hidden")) {
        e.preventDefault();
        if (typeof e.stopPropagation === "function") e.stopPropagation();
        document.getElementById("btn-victory-continue").click();
        return;
      }
      if (!buildingModal.classList.contains("hidden")) {
        e.preventDefault();
        if (currentBuildingId === "sell") {
          if (game.state.cargo.length > 0) performSellAll();
          closeBuildingModal();
        } else if (currentBuildingId === "fuel") {
          const stats = game.getStats();
          const missingFuel = stats.maxFuel - game.state.fuel;
          const missingSpace = game.state.spaceUnlocked && stats.maxSpaceFuel > 0
            ? stats.maxSpaceFuel - (game.state.spaceFuel || 0)
            : 0;
          if (missingFuel >= 0.2 || missingSpace >= 0.1) performRefuelAction();
          closeBuildingModal();
        } else if (currentBuildingId === "repair") {
          const stats = game.getStats();
          if (stats.maxHull - game.state.hull >= 0.5) performRepairAction();
          closeBuildingModal();
        } else if (currentBuildingId === "teleport") {
          const cards = bldBody.querySelectorAll(".tp-dest-card");
          const selCard = cards[tpSelectedIdx] || cards[0];
          const primaryBtn = selCard && (selCard.querySelector("[data-tp-dest]") || selCard.querySelector("[data-tp-open-body], [data-tp-open-planet]"));
          if (primaryBtn) primaryBtn.click();
          else closeBuildingModal();
        }
        return;
      }
    }

    if (game.paused) return;
    game.cancelIdleAndLevitation();

    if (e.code === "KeyM" && !e.repeat) {
      game.cycleCornerMapMode();
      wakeLoop();
      return;
    }
    if (e.code === "KeyF" && !e.repeat) {
      game.toggleFullMap();
      wakeLoop();
      return;
    }
    if (e.code === "KeyZ" && !e.repeat && !game.fullMapOpen && !e.metaKey && !e.ctrlKey) {
      if (game.getMaxCornerMapZoomLv() > 0) {
        const lv = game.cycleCornerMapZoom();
        const pad = game.getCornerMapZoomPad();
        showToast("Map Zoom", lv === 0 ? "Corner minimap: Screen View" : `Corner minimap: +${pad} blk zoom`, "info", 1600);
        wakeLoop();
      }
      return;
    }
    if (game.flight.active && !e.repeat && (e.code === "BracketLeft" || e.code === "Comma")) {
      game.adjustSpaceWarp(-1);
      refreshHUD();
      return;
    }
    if (game.flight.active && !e.repeat && (e.code === "BracketRight" || e.code === "Period")) {
      game.adjustSpaceWarp(1);
      refreshHUD();
      return;
    }

    // Full-Screen Map scrolling / zoom hotkeys while fullMapOpen
    if (game.fullMapOpen) {
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End", "Space"].includes(e.code)) {
        e.preventDefault();
      }
      const b = game.getMapBounds();
      const dim = game.getFullMapVisibleRows(canvas.width, canvas.height, b);
      if (e.code === "PageUp") {
        game.scrollFullMap(-Math.max(8, dim.rowsOnScreen - 2));
        wakeLoop();
        return;
      }
      if (e.code === "PageDown") {
        game.scrollFullMap(Math.max(8, dim.rowsOnScreen - 2));
        wakeLoop();
        return;
      }
      if (e.code === "Home") {
        game.jumpFullMapToRow(b.accR0);
        wakeLoop();
        return;
      }
      if (e.code === "End") {
        game.jumpFullMapToRow(b.accR1);
        wakeLoop();
        return;
      }
      if (!e.metaKey && !e.ctrlKey && (e.code === "Equal" || e.code === "NumpadAdd")) {
        game.adjustFullMapZoom(1);
        wakeLoop();
        return;
      }
      if (!e.metaKey && !e.ctrlKey && (e.code === "Minus" || e.code === "NumpadSubtract")) {
        game.adjustFullMapZoom(-1);
        wakeLoop();
        return;
      }
      game.keys[e.code] = true;
      wakeLoop();
      return;
    }

    if (e.code === "KeyB" && !e.repeat) {
      openBuilding("bestiary");
      return;
    }
    if (e.code === "KeyT" && !e.repeat) {
      openBuilding("achievements");
      return;
    }
    if ((e.code === "KeyE" || e.code === "Enter" || e.code === "NumpadEnter") && !e.repeat) {
      if (game.player.nearBuilding) {
        e.preventDefault();
        openBuilding(game.player.nearBuilding.id);
      }
      return;
    }
    if (e.code === "KeyL" && !e.repeat && game.flight.active && game.flight.canInstantLand) {
      e.preventDefault();
      game.instantLandOnNearest();
      refreshHUD();
      wakeLoop();
      return;
    }

    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
      e.preventDefault();
    }
    if (!e.repeat) {
      if (e.code === "KeyW" || e.code === "ArrowUp") game.registerDirectionPress("up");
      else if (e.code === "KeyS" || e.code === "ArrowDown") game.registerDirectionPress("down");
      else if (e.code === "KeyA" || e.code === "ArrowLeft") game.registerDirectionPress("left");
      else if (e.code === "KeyD" || e.code === "ArrowRight") game.registerDirectionPress("right");
    }
    if (!game.suppressedKeys || !game.suppressedKeys[e.code]) {
      game.keys[e.code] = true;
      if (e.code === "Space") wakeLoop();
    }
  });

  window.addEventListener("keyup", (e) => {
    if (tpRepeatKey && e.code === tpRepeatKey) clearTpRepeat();
    game.keys[e.code] = false;
    if (game.suppressedKeys) game.suppressedKeys[e.code] = false;
    const hd = game.player.digHoldDir;
    if (
      (hd === "up" && (e.code === "KeyW" || e.code === "ArrowUp")) ||
      (hd === "down" && (e.code === "KeyS" || e.code === "ArrowDown")) ||
      (hd === "left" && (e.code === "KeyA" || e.code === "ArrowLeft")) ||
      (hd === "right" && (e.code === "KeyD" || e.code === "ArrowRight"))
    ) {
      game.clearDigHold();
    }
    const pd = game.player.pathDir;
    if (pd) {
      const stillHeld =
        (pd === "up" && (game.keys["KeyW"] || game.keys["ArrowUp"])) ||
        (pd === "down" && (game.keys["KeyS"] || game.keys["ArrowDown"])) ||
        (pd === "left" && (game.keys["KeyA"] || game.keys["ArrowLeft"])) ||
        (pd === "right" && (game.keys["KeyD"] || game.keys["ArrowRight"]));
      if (!stillHeld) {
        game.clearPathState();
      }
    }
  });

  window.addEventListener("blur", () => {
    game.keys = {};
    game.suppressedKeys = {};
    game.lastDir = null;
    game.clearPathState();
    game.clearDigHold();
  });

  // Global first-gesture audio & music unlock + background CPU pause (saves on hide/unload ONLY when Auto-Save is ON!)
  document.addEventListener("pointerdown", () => sound.unlock(), { passive: true });
  window.addEventListener("beforeunload", () => {
    if (game.isAutoSaveEnabled() && !IS_TEST_MODE && game.saveDirty) {
      game.saveNow(false);
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (game.isAutoSaveEnabled() && !IS_TEST_MODE && game.saveDirty) {
        game.saveNow(false);
      }
      sound.setBackgroundPaused(true);
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    } else {
      sound.setBackgroundPaused(false);
      wakeLoop();
    }
  });

  // UI Buttons
  document.getElementById("building-prompt").onclick = () => {
    sound.unlock();
    if (game.player.nearBuilding) openBuilding(game.player.nearBuilding.id);
  };
  document.getElementById("btn-achievements").onclick = () => {
    sound.unlock();
    if (!buildingModal.classList.contains("hidden") && currentBuildingId === "achievements") closeBuildingModal();
    else openBuilding("achievements");
  };
  document.getElementById("btn-close-building").onclick = closeBuildingModal;
  btnMap.onclick = () => {
    sound.unlock();
    game.cycleCornerMapMode();
    wakeLoop();
  };
  if (btnFullMap) {
    btnFullMap.onclick = () => {
      sound.unlock();
      game.toggleFullMap();
      wakeLoop();
    };
  }
  if (HUD.shWarpDec) {
    HUD.shWarpDec.onclick = () => {
      sound.unlock();
      game.adjustSpaceWarp(-1);
      refreshHUD();
    };
  }
  if (HUD.shWarpInc) {
    HUD.shWarpInc.onclick = () => {
      sound.unlock();
      game.adjustSpaceWarp(1);
      refreshHUD();
    };
  }

  // Full-Screen Map toolbar buttons + Wheel & Pointer/Scrollbar Pan
  document.getElementById("fm-zoom-out").onclick = () => {
    game.adjustFullMapZoom(-1);
    wakeLoop();
  };
  document.getElementById("fm-zoom-in").onclick = () => {
    game.adjustFullMapZoom(1);
    wakeLoop();
  };
  if (fmZoomPlanetBtn) {
    fmZoomPlanetBtn.onclick = () => {
      game.zoomFullMapToPlanet();
      wakeLoop();
    };
  }
  if (fmZoomSpaceBtn) {
    fmZoomSpaceBtn.onclick = () => {
      game.zoomFullMapToSpace();
      wakeLoop();
    };
  }
  document.getElementById("fm-jump-top").onclick = () => {
    if (game.state.spaceUnlocked || game.flight.active || game.getActiveBody().id !== "earth") {
      game.zoomFullMapToPlanet();
    } else {
      const b = game.getMapBounds();
      game.jumpFullMapToRow(b.accR0);
    }
    wakeLoop();
  };
  document.getElementById("fm-jump-player").onclick = () => {
    if (game.state.spaceUnlocked || game.flight.active || game.getActiveBody().id !== "earth") {
      const pos = game.flight.active
        ? { ux: game.flight.x, uy: game.flight.y }
        : game.getGlobalCoordsForTile(game.player.col, game.player.row, game.getActiveBody().id);
      game.fullMapCenterUX = pos.ux;
      game.fullMapCenterUY = pos.uy;
      if (!game.flight.active) game.fullMapZoomPx = 10;
    } else {
      game.jumpFullMapToRow(game.player.row);
    }
    wakeLoop();
  };
  fmJumpCoreBtn.onclick = () => {
    if (game.state.spaceUnlocked || game.flight.active || game.getActiveBody().id !== "earth") {
      const pos = game.flight.active
        ? { ux: game.flight.x, uy: game.flight.y }
        : game.getGlobalCoordsForTile(game.player.col, game.player.row, game.getActiveBody().id);
      game.fullMapCenterUX = pos.ux;
      game.fullMapCenterUY = pos.uy;
    } else {
      const b = game.getMapBounds();
      const coreVisible = b.visR0 <= C.CORE_CENTER.row - 2 && b.maxVisibleRow >= C.CORE_CENTER.row - 2;
      const target = coreVisible ? C.CORE_CENTER.row : b.accR1;
      game.jumpFullMapToRow(target);
    }
    wakeLoop();
  };
  document.getElementById("fm-close").onclick = () => {
    game.setFullMapOpen(false);
    wakeLoop();
  };
  const btnDieNow = document.getElementById("btn-die-now");
  if (btnDieNow) {
    btnDieNow.onclick = () => {
      sound.unlock();
      if (typeof btnDieNow.blur === "function") btnDieNow.blur();
      if (!deathModal.classList.contains("hidden")) return;
      if (game.paused && game.modalOpen && currentBuildingId) closeBuildingModal();
      if (!welcomeModal.classList.contains("hidden")) return;
      game.dieNow();
      wakeLoop();
    };
  }
  if (HUD.dwDec) {
    HUD.dwDec.onclick = () => {
      sound.unlock();
      sound.playUiTick?.(0.95);
      game.adjustSelectedDrillWidth(-1);
      refreshHUD();
      wakeLoop();
    };
  }
  if (HUD.dwInc) {
    HUD.dwInc.onclick = () => {
      sound.unlock();
      sound.playUiTick?.(1.1);
      game.adjustSelectedDrillWidth(1);
      refreshHUD();
      wakeLoop();
    };
  }
  if (HUD.btnHudSave) {
    HUD.btnHudSave.onclick = () => {
      sound.unlock();
      if (HUD.btnHudSave.blur) HUD.btnHudSave.blur();
      const active = game.getActiveSlotIndex();
      if (active === null) {
        openBuilding("saves");
        return;
      }
      const res = game.saveToSlot(active);
      if (res.ok) {
        lastSavedFlashAt = Date.now();
        sound.playUpgrade();
        refreshHUD();
        showToast("Saved!", `Overwrote Slot #${active + 1}${game.state.isCoop ? " & synced to partner!" : "!"}`, "good");
      } else {
        sound.playDenied();
        showToast("Save Failed", res.error || "Storage error", "warn");
      }
    };
  }
  if (HUD.btnHudSaveAs) {
    HUD.btnHudSaveAs.onclick = () => {
      sound.unlock();
      if (HUD.btnHudSaveAs.blur) HUD.btnHudSaveAs.blur();
      openBuilding("saves");
    };
  }
  if (HUD.btnHudAutoSave) {
    HUD.btnHudAutoSave.onclick = () => {
      sound.unlock();
      if (HUD.btnHudAutoSave.blur) HUD.btnHudAutoSave.blur();
      if (game.isCanonicalIronman && game.isCanonicalIronman()) {
        sound.playDenied();
        showToast("Ironman Auto-Save Locked", "Canonical difficulty requires Auto-Save ON (no going back in time!).", "warn", 4200);
        return;
      }
      const next = game.setAutoSaveEnabled(!game.isAutoSaveEnabled());
      refreshHUD();
      showToast(next ? "Auto-Save ON" : "Auto-Save OFF", next ? "Saving active slot automatically every 1 second." : "Auto-save paused — click SAVE to save manually.", next ? "good" : "info", 2400);
    };
  }
  if (HUD.btnCoopGift) {
    HUD.btnCoopGift.onclick = () => {
      sound.unlock();
      const raw = window.prompt(`Send Cash to partner (Balance: $${game.state.money.toLocaleString()}):`, "1000");
      if (!raw) return;
      const amt = Math.floor(Number(String(raw).replace(/[^0-9]/g, "")));
      const res = game.sendCoopCashGift(amt);
      if (res.ok) {
        sound.playCash();
        refreshHUD();
        showToast("Cash Sent!", `Sent $${res.amount.toLocaleString()} to your Co-op partner!`, "good");
      } else {
        sound.playDenied();
        showToast("Cannot Send", res.error, "warn");
      }
    };
  }
  if (HUD.btnCoopPing) {
    HUD.btnCoopPing.onclick = () => {
      sound.unlock();
      if (game.sendCoopPing(`Depth ${game.getDepthMeters()}m!`)) {
        sound.playBraceClick();
        showToast("Ping Sent!", "Sent your location to your Co-op partner!", "info");
      }
    };
  }
  if (HUD.shFastLand) {
    HUD.shFastLand.onclick = () => {
      sound.unlock();
      game.instantLandOnNearest();
      refreshHUD();
      wakeLoop();
    };
  }
  document.getElementById("space-rescue").onclick = () => {
    game.emergencySpaceRescue();
    wakeLoop();
  };

  canvas.addEventListener("wheel", (e) => {
    if (game.mapMode !== 2 || game.paused) return;
    if (e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width;
    const my = ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height;
    game.applyFullMapWheel(e.deltaY, e.deltaMode, mx, my);
    wakeLoop();
  }, { passive: false });

  let fmDragMode = null; // "map" | "scrollbar" | null
  let fmLastY = 0;
  let fmLastX = 0;
  let fmLastT = 0;
  let fmDragVelX = 0;
  let fmDragVelY = 0;
  canvas.addEventListener("pointerdown", (e) => {
    if (game.mapMode !== 2 || game.paused || !game._fullMapLayout) return;
    const lay = game._fullMapLayout;
    const rect = canvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width;
    const py = ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height;
    game.fullMapDragVelX = 0;
    game.fullMapDragVelY = 0;
    fmDragVelX = 0;
    fmDragVelY = 0;
    fmLastT = performance.now();
    if (px >= lay.sbX - 4 && px <= lay.sbX + lay.sbW + 4 && py >= lay.sbY && py <= lay.sbY + lay.sbH) {
      fmDragMode = "scrollbar";
      const frac = Math.max(0, Math.min(1, (py - lay.sbY) / Math.max(1, lay.sbH)));
      game.fullMapScrollRow = lay.accR0 + frac * Math.max(0, lay.maxScrollRow - lay.accR0);
      wakeLoop();
    } else {
      fmDragMode = "map";
    }
    fmLastX = px;
    fmLastY = py;
    canvas.setPointerCapture?.(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!fmDragMode || game.mapMode !== 2 || !game._fullMapLayout) return;
    const lay = game._fullMapLayout;
    const rect = canvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width;
    const py = ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height;
    const nowT = performance.now();
    const dtSec = Math.max(0.008, Math.min(0.1, (nowT - fmLastT) / 1000));
    if (fmDragMode === "scrollbar") {
      const frac = Math.max(0, Math.min(1, (py - lay.sbY) / Math.max(1, lay.sbH)));
      game.fullMapScrollRow = lay.accR0 + frac * Math.max(0, lay.maxScrollRow - lay.accR0);
    } else {
      const dy = py - fmLastY;
      const dx = px - fmLastX;
      if (lay.isSpaceMap) {
        game.fullMapCenterUX -= dx / Math.max(1e-7, lay.cellPx);
        game.fullMapCenterUY -= dy / Math.max(1e-7, lay.cellPx);
        game.fullMapStarOffX -= dx * 0.18;
        game.fullMapStarOffY -= dy * 0.18;
        game.clampCircularFullMapCamera?.();
        fmDragVelX = fmDragVelX * 0.55 + (dx / dtSec) * 0.45;
        fmDragVelY = fmDragVelY * 0.55 + (dy / dtSec) * 0.45;
      } else {
        game.scrollFullMap(-dy / lay.cellPx);
        game.panFullMapCols(-dx / lay.cellPx);
      }
    }
    fmLastX = px;
    fmLastY = py;
    fmLastT = nowT;
    wakeLoop();
  });
  const endFmDrag = () => {
    if (fmDragMode === "map" && game._fullMapLayout?.isSpaceMap) {
      game.fullMapDragVelX = Math.max(-2400, Math.min(2400, fmDragVelX));
      game.fullMapDragVelY = Math.max(-2400, Math.min(2400, fmDragVelY));
    }
    fmDragMode = null;
  };
  canvas.addEventListener("pointerup", endFmDrag);
  canvas.addEventListener("pointercancel", endFmDrag);

  if (IS_TEST_MODE && IS_LOCALHOST && HUD.testAddCash) {
    HUD.testAddCash.classList.remove("hidden");
    HUD.testAddCash.onclick = () => {
      if (HUD.testAddCash.blur) HUD.testAddCash.blur();
      sound.unlock();
      sound.playCash();
      game.state.money += TEST_DEFAULT_CASH;
      game.state.maxCashHeld = Math.max(game.state.maxCashHeld || 0, game.state.money);
      game.checkAchievements(true);
      refreshHUD();
      if (!buildingModal.classList.contains("hidden") && currentBuildingId) {
        renderBuildingModal();
      }
      showToast("Test Cash Added", "+$50,000,000 added (isolated test mode).", "good");
    };
  }

  function toggleFullscreenMode() {
    try {
      if (document.fullscreenElement) {
        if (typeof document.exitFullscreen === "function") document.exitFullscreen().catch?.(() => {});
      } else if (document.documentElement && typeof document.documentElement.requestFullscreen === "function") {
        document.documentElement.requestFullscreen().catch?.(() => {});
      }
    } catch {}
  }

  function syncFullscreenButton() {
    if (!HUD.btnFullscreen) return;
    const isFs = !!document.fullscreenElement;
    HUD.btnFullscreen.innerHTML = ico(isFs ? "exitFullscreen" : "fullscreen", 14);
    HUD.btnFullscreen.title = isFs ? "Exit Fullscreen" : "Enter Fullscreen";
  }
  if (HUD.btnFullscreen) {
    HUD.btnFullscreen.onclick = () => {
      sound.unlock();
      if (HUD.btnFullscreen.blur) HUD.btnFullscreen.blur();
      toggleFullscreenMode();
    };
  }
  if (HUD.btnBestiary) {
    HUD.btnBestiary.onclick = () => {
      sound.unlock();
      if (HUD.btnBestiary.blur) HUD.btnBestiary.blur();
      if (currentBuildingId === "bestiary" && !buildingModal.classList.contains("hidden")) closeBuildingModal();
      else openBuilding("bestiary");
    };
  }
  document.addEventListener("fullscreenchange", syncFullscreenButton);
  window.addEventListener("blur", clearTpRepeat);

  document.getElementById("btn-menu").onclick = () => {
    sound.unlock();
    if (!buildingModal.classList.contains("hidden")) closeBuildingModal();
    else if (game.mapMode === 2) { game.setMapMode(0); wakeLoop(); }
    else openBuilding("hq");
  };

  document.getElementById("btn-death-ok").onclick = () => {
    deathModal.classList.add("hidden");
    game.modalOpen = false;
    game.paused = false;
    refreshHUD();
    wakeLoop();
  };
  document.getElementById("btn-victory-continue").onclick = () => {
    victoryModal.classList.add("hidden");
    game.modalOpen = false;
    game.paused = false;
    refreshHUD();
    wakeLoop();
  };

  // Init World & Save check (10-slot manager)
  hydrateIcons(document);
  const hasSave = game.loadSave();
  if (!hasSave) {
    game.world.generate(Date.now(), game.getOreFreqMultiplier());
    if (IS_TEST_MODE && IS_LOCALHOST && Space) {
      game.resetState(false);
    } else {
      game.resetPlayerToSurface();
    }
  }
  game.world.ensureAtlas();
  refreshHUD();

  const btnContinue = document.getElementById("btn-continue");
  const btnNewGame = document.getElementById("btn-new-game");
  const btnWelcomeSlots = document.getElementById("btn-welcome-slots");
  const btnWelcomeCoop = document.getElementById("btn-welcome-coop");
  const welcomePanel = document.getElementById("welcome-panel");
  let selectedNewDiff = "canonical";
  let selectedCoopDiff = "hard";
  let selectedCoopMaxPlayers = 2;

  function setWelcomeActiveTab(tab) {
    if (btnNewGame) {
      btnNewGame.classList.toggle("active-solo", tab === "solo");
      btnNewGame.classList.toggle("primary", tab === "solo");
      btnNewGame.classList.toggle("unselected-solo", tab !== "solo");
    }
    if (btnWelcomeSlots) {
      btnWelcomeSlots.classList.toggle("active-slots", tab === "slots");
    }
    if (btnWelcomeCoop) {
      btnWelcomeCoop.classList.toggle("active-coop", tab === "coop");
    }
  }

  function updateWelcomeSlotsCount() {
    if (!btnWelcomeSlots) return;
    const used = game.getSaveSlotsIndex().filter((s) => s && !s.empty).length;
    btnWelcomeSlots.innerHTML = `${ico("slots", 13)} LOAD SAVE (${used}/${MAX_SAVE_SLOTS})`;
  }
  updateWelcomeSlotsCount();
  if (hasSave) btnContinue.classList.remove("hidden");

  async function reconnectCoopFromState(st) {
    if (!Coop || !st.isCoop || !st.coopRoomKey) return;
    // Item #4: Always pull authoritative world + liveEdits + shared state on load/reconnect!
    if (typeof Coop.syncRoom === "function") {
      try {
        const syncRes = await Coop.syncRoom({
          roomKey: st.coopRoomKey,
          password: st.coopPassword || "",
          slot: st.coopSlot || 1,
        });
        if (syncRes && syncRes.ok && typeof game.applyAuthoritativeRoomSync === "function") {
          game.applyAuthoritativeRoomSync(syncRes);
          const slotIdx = game.getActiveSlotIndex();
          if (slotIdx !== null) game.saveToSlot(slotIdx, null, true, true);
        }
      } catch {}
    }
    const sess = new Coop.CoopSession({
      roomKey: st.coopRoomKey,
      roomName: st.coopRoomName || st.coopRoomKey,
      password: st.coopPassword || "",
      slot: st.coopSlot || 1,
      nickname: st.coopNickname || `Player ${st.coopSlot || 1}`,
      onStatusChange: () => refreshHUD(),
    });
    game.onCoopUpdate = () => refreshHUD();
    game.attachCoopSession(sess);
  }

  btnContinue.onclick = () => {
    sound.unlock();
    if (game.state.isCoop && game.state.coopRoomKey) reconnectCoopFromState(game.state);
    welcomeModal.classList.add("hidden");
    game.paused = false;
    refreshHUD();
    wakeLoop();
  };

  const renderNewSoloPanel = () => {
    if (!welcomePanel) return;
    setWelcomeActiveTab("solo");
    const slots = game.getSaveSlotsIndex();
    const firstEmpty = slots.findIndex((s) => !s || s.empty);
    const defaultSlot = firstEmpty >= 0 ? firstEmpty : 0;
    welcomePanel.classList.remove("hidden");
    welcomePanel.innerHTML = `
      <strong style="font-size:12px;color:#facc15;">NEW SOLO EXPEDITION — CHOOSE DIFFICULTY</strong>
      <div class="diff-grid">
        ${DIFFICULTY_ORDER.map((id) => {
          const d = DIFFICULTIES[id];
          return `<button type="button" class="diff-card${selectedNewDiff === id ? " selected" : ""}" data-pick-diff="${id}" style="border-color:${d.color};">
            <strong style="color:${d.color};">${d.name}</strong>
            <span>${d.summary}</span>
            ${d.lostHint ? `<p class="diff-lost-hint">${d.lostHint}</p>` : ""}
          </button>`;
        }).join("")}
      </div>
      <div class="coop-form-grid">
        <label class="coop-field">Save Name
          <input type="text" id="new-solo-name" class="save-input" maxlength="32" value="Mine #${defaultSlot + 1}" />
        </label>
        <label class="coop-field">Save Slot (1–10)
          <select id="new-solo-slot" class="ach-select">
            ${slots.map((s, i) => `<option value="${i}"${i === defaultSlot ? " selected" : ""}>Slot #${i + 1}${s && !s.empty ? ` (Overwrite: ${s.name})` : " (Empty)"}</option>`).join("")}
          </select>
        </label>
      </div>
      <div style="display:flex;gap:8px;justify-content:flex-end;">
        <button type="button" class="cta-btn" id="btn-cancel-wpanel">Cancel</button>
        <button type="button" class="cta-btn primary" id="btn-launch-solo">${ico("rocket", 13)} LAUNCH EXPEDITION</button>
      </div>
    `;
    welcomePanel.querySelectorAll("[data-pick-diff]").forEach((b) => {
      b.onclick = () => { selectedNewDiff = b.dataset.pickDiff; renderNewSoloPanel(); };
    });
    document.getElementById("btn-cancel-wpanel").onclick = () => welcomePanel.classList.add("hidden");
    document.getElementById("btn-launch-solo").onclick = () => {
      const slotIdx = Number(document.getElementById("new-solo-slot").value) || 0;
      const saveName = document.getElementById("new-solo-name").value.trim() || `Mine #${slotIdx + 1}`;
      game.detachCoopSession();
      game.resetState(true, { difficulty: selectedNewDiff, saveName, isCoop: false });
      game.activeSlotIdx = slotIdx;
      clearHudCache();
      welcomePanel.classList.add("hidden");
      welcomeModal.classList.add("hidden");
      game.paused = false;
      game.saveToSlot(slotIdx, saveName, false, true);
      updateWelcomeSlotsCount();
      refreshHUD();
      game.render();
      wakeLoop();
    };
  };

  const renderWelcomeSlotsPanel = () => {
    if (!welcomePanel) return;
    setWelcomeActiveTab("slots");
    const slots = game.getSaveSlotsIndex();
    welcomePanel.classList.remove("hidden");
    welcomePanel.innerHTML = `
      <strong style="font-size:12px;color:#38bdf8;">LOAD SAVED MINE (10 SLOTS)</strong>
      <div class="save-slot-grid" style="margin-top:8px;">
        ${slots.map((s, i) => {
          if (!s || s.empty) return `<div class="save-slot-card"><span style="color:#64748b;font-size:11px;">Slot #${i + 1} — Empty</span><span></span></div>`;
          const dDef = DIFFICULTIES[s.difficulty || "canonical"] || DIFFICULTIES.canonical;
          return `<div class="save-slot-card${s.isCoop ? " coop" : ""}">
            <div>
              <strong>Slot #${i + 1} · ${s.name}${s.isCoop ? ` <span style="color:#22d3ee;font-size:10px;">[CO-OP]</span>` : ""}</strong>
              <div style="font-size:10px;color:#94a3b8;"><span style="color:${dDef.color};font-weight:900;">${dDef.name.toUpperCase()}</span> · ${(s.depthM || 0).toLocaleString()}m · ${formatCashShort(s.money || 0)}</div>
            </div>
            <div class="save-slot-actions">
              <button class="cta-btn primary" data-wload="${i}">${ico("play", 12)} Load</button>
              <button class="cta-btn" data-wdel="${i}" style="border-color:#ef4444;color:#fca5a5;">${ico("trash", 12)}</button>
            </div>
          </div>`;
        }).join("")}
      </div>
    `;
    welcomePanel.querySelectorAll("[data-wload]").forEach((b) => {
      b.onclick = () => {
        const res = game.loadFromSlot(Number(b.dataset.wload));
        if (!res.ok) { showToast("Load Failed", res.error, "warn"); return; }
        if (res.isCoop && res.state.coopRoomKey) reconnectCoopFromState(res.state);
        else game.detachCoopSession();
        clearHudCache();
        welcomePanel.classList.add("hidden");
        welcomeModal.classList.add("hidden");
        game.paused = false;
        refreshHUD();
        game.render();
        wakeLoop();
      };
    });
    welcomePanel.querySelectorAll("[data-wdel]").forEach((b) => {
      b.onclick = () => {
        game.deleteSlot(Number(b.dataset.wdel));
        updateWelcomeSlotsCount();
        renderWelcomeSlotsPanel();
      };
    });
  };

  const renderWelcomeCoopPanel = () => {
    if (!welcomePanel) return;
    setWelcomeActiveTab("coop");
    const slots = game.getSaveSlotsIndex();
    const firstEmpty = slots.findIndex((s) => !s || s.empty);
    const defaultSlot = firstEmpty >= 0 ? firstEmpty : 0;
    const coopDiffList = Array.isArray(COOP_DIFFICULTY_ORDER) ? COOP_DIFFICULTY_ORDER : ["easy", "medium", "hard"];
    if (!coopDiffList.includes(selectedCoopDiff)) selectedCoopDiff = "hard";
    const cDiffObj = DIFFICULTIES[selectedCoopDiff] || DIFFICULTIES.hard;
    const liveOreMult = getCoopOreMultiplier(cDiffObj.oreFreqMult || 1.0, true, selectedCoopMaxPlayers, false);
    const liveWorldCols = getCoopStripCols(selectedCoopMaxPlayers);
    welcomePanel.classList.remove("hidden");
    welcomePanel.innerHTML = `
      <strong style="font-size:12px;color:#22d3ee;">${ico("coop", 13)} ONLINE CO-OP (${selectedCoopMaxPlayers}P · ${liveOreMult.toFixed(2)}× ORES · ${liveWorldCols} COLS · SHARED WORLD)</strong>
      <div class="diff-grid" style="margin-top:8px;">
        ${coopDiffList.map((id) => {
          const d = DIFFICULTIES[id];
          const om = getCoopOreMultiplier(d.oreFreqMult || 1.0, true, selectedCoopMaxPlayers, false);
          return `<button type="button" class="diff-card${selectedCoopDiff === id ? " selected" : ""}" data-coop-diff="${id}" style="border-color:${d.color};">
            <strong style="color:${d.color};">${d.name}</strong>
            <span>${d.summary}<br/><strong>${om.toFixed(2)}× ores</strong> · ${id === "easy" ? "Regen 5m" : id === "medium" ? "Regen 20m" : "No regen"}</span>
          </button>`;
        }).join("")}
      </div>
      <div class="coop-form-grid">
        <label class="coop-field">Room Name
          <input type="text" id="coop-room-name" class="save-input" maxlength="48" placeholder="e.g. anton-and-alex" />
        </label>
        <label class="coop-field">Password (Optional)
          <input type="password" id="coop-room-pw" class="save-input" maxlength="64" placeholder="Leave blank for open room" />
        </label>
        <label class="coop-field">Your Nickname
          <input type="text" id="coop-nick" class="save-input" maxlength="24" value="Miner" />
        </label>
        <label class="coop-field">Max Players (Create Only)
          <select id="coop-max-players" class="ach-select">
            ${[2, 3, 4, 5, 6].map((n) => `<option value="${n}"${n === selectedCoopMaxPlayers ? " selected" : ""}>${n} Players · ${getCoopStripCols(n)} cols</option>`).join("")}
          </select>
        </label>
        <label class="coop-field">Local Save Slot
          <select id="coop-slot" class="ach-select">
            ${slots.map((s, i) => `<option value="${i}"${i === defaultSlot ? " selected" : ""}>Slot #${i + 1}${s && !s.empty ? ` (Overwrite)` : " (Empty)"}</option>`).join("")}
          </select>
        </label>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
        <button type="button" class="cta-btn" id="btn-coop-cancel">Cancel</button>
        <button type="button" class="cta-btn" id="btn-coop-join" style="border-color:#22d3ee;color:#7dd3fc;">${ico("coop", 12)} JOIN ROOM</button>
        <button type="button" class="cta-btn primary" id="btn-coop-create">${ico("star", 12)} CREATE ROOM</button>
      </div>
      <div id="coop-status-msg" style="font-size:11px;color:#94a3b8;margin-top:6px;"></div>
    `;
    const msgEl = document.getElementById("coop-status-msg");
    welcomePanel.querySelectorAll("[data-coop-diff]").forEach((b) => {
      b.onclick = () => { selectedCoopDiff = b.dataset.coopDiff; renderWelcomeCoopPanel(); };
    });
    const maxPSel = document.getElementById("coop-max-players");
    if (maxPSel) {
      maxPSel.onchange = (e) => {
        selectedCoopMaxPlayers = Math.max(2, Math.min(6, Number(e.target.value) || 2));
        renderWelcomeCoopPanel();
      };
    }
    document.getElementById("btn-coop-cancel").onclick = () => welcomePanel.classList.add("hidden");
    document.getElementById("btn-coop-create").onclick = async () => {
      const roomName = document.getElementById("coop-room-name").value.trim();
      const password = document.getElementById("coop-room-pw").value;
      const nickname = document.getElementById("coop-nick").value.trim() || "Player 1";
      const difficulty = selectedCoopDiff || "hard";
      const maxPlayers = Math.max(2, Math.min(6, Number(document.getElementById("coop-max-players")?.value) || selectedCoopMaxPlayers || 2));
      const worldCols = getCoopStripCols(maxPlayers);
      const localSlot = Number(document.getElementById("coop-slot").value) || 0;
      if (!roomName) { msgEl.textContent = "Enter a room name first."; return; }
      msgEl.textContent = "Creating Co-op room...";
      // Item #3: Fully clean reset before Co-op room creation (no leaked fuel/shield/upgrades/achievements!)
      game.detachCoopSession();
      game.resetState(true, {
        difficulty,
        saveName: roomName,
        isCoop: true,
        coopMaxPlayers: maxPlayers,
        worldCols,
        coopRoomName: roomName,
        coopPassword: password,
        coopNickname: nickname,
        coopSlot: 1,
      });
      const seed = game.world.seed || Date.now();
      const res = await Coop.createRoom({
        roomName, password, difficulty, nickname, seed,
        maxPlayers,
        worldCols,
        world: game.world.serialize(),
        myState: game.state,
        myPlayer: { col: game.player.col, row: game.player.row },
        shared: game.buildCoopSharedState(),
      });
      if (!res.ok) { msgEl.style.color = "#f87171"; msgEl.textContent = res.error; return; }
      game.state.coopRoomKey = res.roomKey;
      game.state.coopSlot = res.slot;
      game.activeSlotIdx = localSlot;
      game.saveToSlot(localSlot, roomName, true, true);
      reconnectCoopFromState(game.state);
      clearHudCache();
      welcomePanel.classList.add("hidden");
      welcomeModal.classList.add("hidden");
      game.paused = false;
      updateWelcomeSlotsCount();
      refreshHUD();
      game.render();
      wakeLoop();
      showToast("Co-op Room Created!", `Share "${roomName}" (${maxPlayers}P) with your teammates!`, "good", 6000);
    };
    document.getElementById("btn-coop-join").onclick = async () => {
      const roomName = document.getElementById("coop-room-name").value.trim();
      const password = document.getElementById("coop-room-pw").value;
      const nickname = document.getElementById("coop-nick").value.trim() || "Player 2";
      const localSlot = Number(document.getElementById("coop-slot").value) || 0;
      if (!roomName) { msgEl.textContent = "Enter the room name to join."; return; }
      msgEl.textContent = "Joining Co-op room...";
      game.detachCoopSession();
      game.resetState(false, { isCoop: true, coopRoomName: roomName, coopNickname: nickname });
      const freshInit = game.createInitialState({ isCoop: true, coopRoomName: roomName, coopNickname: nickname });
      const res = await Coop.joinRoom({ roomName, password, nickname, initialState: freshInit });
      if (!res.ok) { msgEl.style.color = "#f87171"; msgEl.textContent = res.error; return; }
      const joinMaxP = res.roomMeta?.maxPlayers ? Number(res.roomMeta.maxPlayers) : null;
      const mergedState = {
        ...game.createInitialState({ difficulty: res.roomMeta.difficulty, isCoop: true, coopMaxPlayers: joinMaxP, saveName: res.roomMeta.roomName }),
        ...(res.myState || {}),
        difficulty: res.roomMeta.difficulty,
        isCoop: true,
        coopMaxPlayers: joinMaxP,
        coopRoomKey: res.roomKey,
        coopRoomName: res.roomName,
        coopSlot: res.slot,
        coopPassword: password,
        coopNickname: res.myNickname || nickname,
      };
      game.importSaveObject({ game: "deep_miner", version: 3, state: mergedState, player: res.myPlayer, world: res.world }, false);
      if (typeof game.applyAuthoritativeRoomSync === "function") {
        game.applyAuthoritativeRoomSync(res);
      } else {
        game.applyCoopSharedState(res.shared);
      }
      game.activeSlotIdx = localSlot;
      game.saveToSlot(localSlot, res.roomName, true, true);
      reconnectCoopFromState(game.state);
      clearHudCache();
      welcomePanel.classList.add("hidden");
      welcomeModal.classList.add("hidden");
      game.paused = false;
      updateWelcomeSlotsCount();
      refreshHUD();
      game.render();
      wakeLoop();
      showToast("Joined Co-op Room!", `Connected as Player ${res.slot} in "${res.roomName}"!`, "good", 5000);
    };
  };

  document.getElementById("btn-new-game").onclick = () => {
    sound.unlock();
    renderNewSoloPanel();
  };
  if (btnWelcomeSlots) btnWelcomeSlots.onclick = () => { sound.unlock(); renderWelcomeSlotsPanel(); };
  if (btnWelcomeCoop) btnWelcomeCoop.onclick = () => { sound.unlock(); renderWelcomeCoopPanel(); };

  // Render initial frame & start event-driven animation loop
  game.render();
  wakeLoop();

  window.__MINER = {
    game,
    getState: () => game.state,
    getStats: () => game.getStats(),
    getFlight: () => game.flight,
    getSpace: () => Space,
    getMapBounds: () => game.getMapBounds(),
    getTeleports: () => game.world.teleports,
    getClosestTrackedTeleport: () => game.getClosestTrackedTeleport(),
    getAvailableTeleportNodes: () => game.getAvailableTeleportNodes(),
    getDepth: () => game.getDepthMeters(),
    getPlayer: () => game.player,
    getAudioState: () => sound.getAudioState(),
    getPerfStats: () => ({
      saveBytes: game.lastSaveBytes || game.exportSaveJson().length,
      minimapRebuilds: game._minimapRebuilds,
      particles: game.particles.length,
      floatingTexts: game.floatingTexts.length,
      statsHits: game._statsHits,
      achievementsTotal: Ach.ACHIEVEMENTS.length,
      achievementsUnlocked: game.achUnlockedCount,
    }),
    openBuilding,
    closeBuildingModal,
    getMapMode: () => game.mapMode,
    setMapMode: (m) => { game.setMapMode(m); wakeLoop(); },
    getMaxExploredRow: () => game.world.maxExploredRow,
    saveNow: () => game.saveNow(true),
    computeZoomInvariantCanvasSize,
    getCanvasZoomInfo: () => ({
      width: canvas.width,
      height: canvas.height,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      dpr: Number(window.devicePixelRatio) || 1,
      nativeDpr: _nativeDpr,
      pageZoom: _lastPageZoom,
    }),
  };
})();
