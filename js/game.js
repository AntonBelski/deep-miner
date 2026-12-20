(function () {
  "use strict";

  const C = window.MinerApp.Config;
  const sound = window.MinerApp.soundEngine;
  const World = window.MinerApp.World;
  const Ach = window.MinerApp.Achievements;

  const {
    TILE,
    TILE_SIZE,
    GRID_COLS,
    GRID_ROWS,
    METERS_PER_ROW,
    CORE_CENTER,
    SAVE_KEY,
    BACKUP_SAVE_KEY,
    IS_TEST_MODE,
    TEST_START_CASH,
    TEST_DISCOVERED_TPS,
    TEST_START_ROW,
    TEST_START_COL,
    TEST_MAX_GEAR,
    TEST_FAST_CORE,
    MINERALS,
    MINERAL_RGB,
    RELICS,
    SURFACE_BUILDINGS,
    TELEPORT_GATES,
    STRATA,
    UPGRADE_TRACKS,
    CONSUMABLES,
    MISSIONS,
    getEffectiveRow,
    getCoreDepthMeters,
    getStratumIndexForRow,
    getStratumForRow,
    getMineralByIndex,
    getRelicByIndex,
    getUpgradeFamily,
  } = C;

  const P = 3; // 1 pixel-art unit = 3x3 canvas pixels (16 * 3 = 48 = TILE_SIZE)
  const SKY_TOP_ROW = -7;
  const ANTIPODE_BOT_ROW = GRID_ROWS + 5;
  const STRATUM_MAP_RGB = STRATA.map((st) => {
    const hex = String(st.fill || "#4b382a").replace("#", "");
    const n = parseInt(hex, 16);
    if (st.id === "black_obsidian") return [24, 27, 42];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  });
  const SKY_BANDS = [
    { yTop: -360, yBot: -220, col: "#1e3a8a" },
    { yTop: -220, yBot: -130, col: "#2563eb" },
    { yTop: -130, yBot: -60, col: "#3b82f6" },
    { yTop: -60, yBot: 0, col: "#93c5fd" },
  ];
  const REV_SKY_BANDS = [
    { offset: 0, h: 60, col: "#93c5fd" },
    { offset: 60, h: 70, col: "#3b82f6" },
    { offset: 130, h: 90, col: "#2563eb" },
    { offset: 220, h: 240, col: "#1e3a8a" },
  ];

  class MinerGame {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d", { alpha: false });
      this.world = new World();

      this.keys = {};
      this.suppressedKeys = {};
      this.lastDir = null;
      this.paused = true;
      this.modalOpen = false;
      this.mapMode = 0; // 0 = small 1:1 corner map (when scanner owned), 1 = medium 1:1 corner map, 2 = full-screen scrollable map
      this.fullMapScrollRow = SKY_TOP_ROW;
      this.fullMapColOffset = 0;
      this.fullMapCellPx = 0;
      this._fullMapTopPx = 64;
      this.fullMapScrollHoldTime = 0;
      this.fullMapScrollDir = 0;
      this.fullMapWheelVel = 0;
      this.fullMapWheelStreak = 0;
      this.fullMapWheelHold = 0;
      this.fullMapWheelLastAt = 0;
      this.fullMapWheelLastDir = 0;
      this.time = 0;
      this.shakeTimer = 0;
      this.shakeMag = 0;
      this.lastSaveAt = 0;
      this.lastBackupAt = 0;
      this.lastSavedTime = 0;
      this.saveDirty = false;
      this.lastHudNotifyAt = 0;
      this.lastSaveBytes = 0;
      this.achBits = new Uint8Array(Ach.BITFIELD_BYTES);
      this.achUnlockedCount = 0;
      this.lastAchCheckAt = 0;
      this.lastAchCheckDepth = 0;

      this.stateRevision = 1;
      this._statsVersion = -1;
      this._cachedStats = null;
      this._statsHits = 0;

      this._minimapCanvas = null;
      this._minimapCtx = null;
      this._minimapImg = null;
      this._minimapKey = "";
      this._minimapRebuilds = 0;
      this._fullMapCanvas = null;
      this._fullMapCtx = null;
      this._fullMapImg = null;
      this._fullMapKey = "";
      this._fullMapLayout = null;

      this.camX = 0;
      this.camY = 0;

      this.particles = [];
      this.floatingTexts = [];
      this.clouds = Array.from({ length: 7 }, (_, i) => ({
        x: i * 320 + 60,
        y: -252 + (i % 3) * 54,
        w: 72 + (i % 3) * 36,
        speed: 12 + (i % 4) * 5,
      }));

      this.onUIUpdate = null;
      this.onToast = null;
      this.onBuildingPrompt = null;
      this.onOpenBuilding = null;
      this.onDeath = null;
      this.onVictory = null;
      this.onMapModeChange = null;

      this.resetState(false);
    }

    createInitialState() {
      const maxUpg = (id) => Math.max(0, UPGRADE_TRACKS[id].tiers.length - 1);
      const upgrades = TEST_MAX_GEAR
        ? {
            drill: maxUpg("drill"),
            fuel: maxUpg("fuel"),
            cargo: maxUpg("cargo"),
            engine: maxUpg("engine"),
            hull: maxUpg("hull"),
            cooler: maxUpg("cooler"),
            mapRange: maxUpg("mapRange"),
            tpScanner: maxUpg("tpScanner"),
          }
        : {
            drill: 0,
            fuel: 0,
            cargo: 0,
            engine: 0,
            hull: 0,
            cooler: 0,
            mapRange: 0,
            tpScanner: 0,
          };
      return {
        money: TEST_START_CASH,
        totalEarned: 0,
        maxDepthM: 0,
        blocksDug: 0,
        deaths: 0,
        foundHeartRelic: false,
        planetCoreBroken: false,
        coreProximityWarned: false,
        achievementsHex: "",
        maxCashHeld: TEST_START_CASH,
        maxCargoHeld: 0,
        warpsCount: 0,
        relicsFound: 0,
        bouldersBroken: 0,
        hazardsHit: 0,
        consumablesUsed: 0,
        fuelCansUsed: 0,
        repairKitsUsed: 0,
        tntUsed: 0,
        warpItemsUsed: 0,
        maxSaleValue: 0,
        coreYellowBroken: 0,
        coreOrangeBroken: 0,
        upgrades,
        discoveredTeleports: TEST_DISCOVERED_TPS > 0 ? TELEPORT_GATES.slice(0, TEST_DISCOVERED_TPS).map((g) => g.id) : [],
        consumables: {
          reserve_fuel: TEST_MAX_GEAR ? 10 : 0,
          repair_kit: TEST_MAX_GEAR ? 5 : 0,
          dynamite: TEST_MAX_GEAR ? 5 : 0,
          teleporter: TEST_MAX_GEAR ? 2 : 0,
        },
        cargo: [],
        mineralsSold: {},
        mineralsMined: {},
        completedMissions: [],
        cloudSaveCode: null,
        cloudWriteToken: null,
        fuel: UPGRADE_TRACKS.fuel.tiers[upgrades.fuel].maxFuel,
        hull: UPGRADE_TRACKS.hull.tiers[upgrades.hull].maxHull,
        heat: 0,
      };
    }

    invalidateStats() {
      this.stateRevision++;
      this.saveDirty = true;
    }

    markSaveDirty() {
      this.saveDirty = true;
    }

    resetState(regenerateWorld = true) {
      this.setMapMode(0);
      this.state = this.createInitialState();
      this.achBits = new Uint8Array(Ach.BITFIELD_BYTES);
      this.achUnlockedCount = 0;
      this.lastAchCheckDepth = 0;
      this.invalidateStats();
      if (regenerateWorld) {
        this.world.generate(Date.now());
      }
      this.resetPlayerToSurface();
      this.particles = [];
      this.floatingTexts = [];
      this.checkAchievements(true);
    }

    checkAchievements(silent = false) {
      if (this.state.money > (this.state.maxCashHeld || 0)) {
        this.state.maxCashHeld = this.state.money;
      }
      if (Array.isArray(this.state.cargo) && this.state.cargo.length > (this.state.maxCargoHeld || 0)) {
        this.state.maxCargoHeld = this.state.cargo.length;
      }
      const unlocked = Ach.evaluateAll(this.state, this.achBits);
      if (unlocked.length > 0) {
        this.state.achievementsHex = Ach.encodeBits(this.achBits);
        this.achUnlockedCount = Ach.countUnlocked(this.achBits);
        this.markSaveDirty();
        if (!silent) {
          sound.playUpgrade();
          if (unlocked.length === 1) {
            const a = unlocked[0];
            this.toast(`🏆 ${a.name}`, `[${Ach.ACH_TIERS[a.tier].name}] ${a.desc}`, "good");
          } else {
            const top = unlocked[unlocked.length - 1];
            this.toast(`🏆 +${unlocked.length} Achievements Unlocked!`, `Latest: ${top.name} (${this.achUnlockedCount}/1,000)`, "good");
          }
          this.notifyUI("achievements");
        }
      } else {
        this.achUnlockedCount = Ach.countUnlocked(this.achBits);
      }
      return unlocked;
    }

    resetPlayerToSurface() {
      const startRow = IS_TEST_MODE && TEST_START_ROW >= 0 ? TEST_START_ROW : -1;
      const startCol = IS_TEST_MODE && TEST_START_ROW >= 0 ? TEST_START_COL : 20;
      if (startRow >= 0 && startRow < GRID_ROWS - 1) {
        const curT = this.world.getType(startCol, startRow);
        if (curT !== TILE.TELEPORT && curT !== TILE.CORE) {
          this.world.setCell(startCol, startRow, TILE.EMPTY, 0);
        }
      }
      this.player = {
        col: startCol,
        row: startRow, // -1 = highest top level above row 0
        x: (startCol + 0.5) * TILE_SIZE,
        y: (startRow + 1) * TILE_SIZE,
        facing: 1,
        aimDir: "right", // "left" | "right" | "up" | "down"
        treadPhase: 0,
        step: null, // { startX, startY, endX, endY, targetCol, targetRow, dir, isDig, progress, duration, fuelCost }
        freshPressDir: null,
        freshPressCol: -999,
        freshPressRow: -999,
        pathDir: null,
        clearedOnPath: false,
        digHoldDir: null,
        digHoldTimer: 0,
        digHoldTargetCol: -1,
        digHoldTargetRow: -1,
        deniedCooldown: 0,
        fuelOutTimer: 0,
        nearBuilding: null,
        teleportFlash: 0,
      };
      this.camX = this.player.x - this.canvas.width * 0.5;
      this.camY = startRow >= 0 ? this.player.y - this.canvas.height * 0.52 : -this.canvas.height * 0.45;
      this.revealCurrentVision();
    }

    cancelCurrentDig(newDir = null) {
      const stp = this.player.step;
      if (!stp || !stp.isDig) return false;
      const oldDir = stp.dir;
      this.player.x = stp.startX;
      this.player.y = stp.startY;
      this.player.step = null;
      this.clearDigHold();
      if (oldDir === "up") {
        this.keys["KeyW"] = false;
        this.keys["ArrowUp"] = false;
        this.suppressedKeys["KeyW"] = true;
        this.suppressedKeys["ArrowUp"] = true;
      } else if (oldDir === "down") {
        this.keys["KeyS"] = false;
        this.keys["ArrowDown"] = false;
        this.suppressedKeys["KeyS"] = true;
        this.suppressedKeys["ArrowDown"] = true;
      } else if (oldDir === "left") {
        this.keys["KeyA"] = false;
        this.keys["ArrowLeft"] = false;
        this.suppressedKeys["KeyA"] = true;
        this.suppressedKeys["ArrowLeft"] = true;
      } else if (oldDir === "right") {
        this.keys["KeyD"] = false;
        this.keys["ArrowRight"] = false;
        this.suppressedKeys["KeyD"] = true;
        this.suppressedKeys["ArrowRight"] = true;
      }
      this.player.pathDir = newDir;
      this.player.clearedOnPath = false;
      this.player.freshPressDir = newDir;
      this.player.freshPressCol = this.player.col;
      this.player.freshPressRow = this.player.row;
      if (newDir) {
        this.player.aimDir = newDir;
        if (newDir === "left") this.player.facing = -1;
        else if (newDir === "right") this.player.facing = 1;
      }
      return true;
    }

    registerDirectionPress(dir) {
      if (dir === "up") { this.suppressedKeys["KeyW"] = false; this.suppressedKeys["ArrowUp"] = false; }
      else if (dir === "down") { this.suppressedKeys["KeyS"] = false; this.suppressedKeys["ArrowDown"] = false; }
      else if (dir === "left") { this.suppressedKeys["KeyA"] = false; this.suppressedKeys["ArrowLeft"] = false; }
      else if (dir === "right") { this.suppressedKeys["KeyD"] = false; this.suppressedKeys["ArrowRight"] = false; }

      if (this.player.step && this.player.step.isDig && dir !== this.player.step.dir) {
        this.cancelCurrentDig(dir);
        this.lastDir = dir;
        this.tryStartStep(dir, 0);
        return;
      }
      this.lastDir = dir;
      this.player.freshPressDir = dir;
      this.player.freshPressCol = this.player.step ? this.player.step.targetCol : this.player.col;
      this.player.freshPressRow = this.player.step ? this.player.step.targetRow : this.player.row;
      if (this.player.pathDir !== dir) {
        this.player.pathDir = dir;
        this.player.clearedOnPath = false;
      }
      this.player.digHoldTimer = 0;
    }

    clearDigHold() {
      this.player.digHoldDir = null;
      this.player.digHoldTimer = 0;
      this.player.digHoldTargetCol = -1;
      this.player.digHoldTargetRow = -1;
    }

    clearPathState() {
      this.player.pathDir = null;
      this.player.clearedOnPath = false;
    }

    getStats() {
      if (this._cachedStats && this._statsVersion === this.stateRevision) {
        this._statsHits++;
        return this._cachedStats;
      }
      const u = this.state.upgrades;
      const drill = UPGRADE_TRACKS.drill.tiers[u.drill] || UPGRADE_TRACKS.drill.tiers[0];
      const fuel = UPGRADE_TRACKS.fuel.tiers[u.fuel] || UPGRADE_TRACKS.fuel.tiers[0];
      const cargoIdx = Math.min(UPGRADE_TRACKS.cargo.tiers.length - 1, u.cargo || 0);
      const cargo = UPGRADE_TRACKS.cargo.tiers[cargoIdx] || UPGRADE_TRACKS.cargo.tiers[0];
      const engine = UPGRADE_TRACKS.engine.tiers[u.engine] || UPGRADE_TRACKS.engine.tiers[0];
      const hull = UPGRADE_TRACKS.hull.tiers[u.hull] || UPGRADE_TRACKS.hull.tiers[0];
      const cooler = UPGRADE_TRACKS.cooler.tiers[Math.min(UPGRADE_TRACKS.cooler.tiers.length - 1, u.cooler || 0)] || UPGRADE_TRACKS.cooler.tiers[0];
      const mapRange = UPGRADE_TRACKS.mapRange.tiers[Math.min(UPGRADE_TRACKS.mapRange.tiers.length - 1, u.mapRange || 0)] || UPGRADE_TRACKS.mapRange.tiers[0];
      const tpScanner = UPGRADE_TRACKS.tpScanner.tiers[Math.min(UPGRADE_TRACKS.tpScanner.tiers.length - 1, u.tpScanner || 0)] || UPGRADE_TRACKS.tpScanner.tiers[0];

      this._cachedStats = {
        drillSpeed: drill.speed,
        canBreakBoulder: drill.boulder,
        maxFuel: fuel.maxFuel,
        maxCargo: cargo.capacity,
        moveSpeed: engine.moveSpeed,
        surfaceSpeed: engine.surfaceSpeed || engine.moveSpeed,
        fuelEff: engine.fuelEff,
        maxHull: hull.maxHull,
        safeDepth: cooler.safeDepth,
        lavaMult: cooler.lavaMult,
        mapExtraTiles: mapRange.extraTiles,
        tpScanLevel: tpScanner.maxGate,
      };
      this._statsVersion = this.stateRevision;
      return this._cachedStats;
    }

    discoverTeleportAt(c, r) {
      if (this.world.getType(c, r) !== TILE.TELEPORT) return null;
      const gate = this.world.getTeleportBySub(this.world.getSub(c, r));
      if (!gate) return null;
      if (!Array.isArray(this.state.discoveredTeleports)) {
        this.state.discoveredTeleports = [];
      }
      if (!this.state.discoveredTeleports.includes(gate.id)) {
        this.state.discoveredTeleports.push(gate.id);
        sound.playUpgrade();
        const wx = (c + 0.5) * TILE_SIZE;
        const wy = (r + 0.5) * TILE_SIZE;
        this.spawnParticles(wx, wy, "#e879f9", 18, 170);
        this.spawnParticles(wx, wy, "#22d3ee", 14, 150);
        this.spawnFloatText(wx, wy - 16, `🌀 ${gate.name.toUpperCase()} LINKED!`, "#e879f9");
        this.toast("🌀 Teleport Gate Activated!", `${gate.name} added to your Fast Travel Network!`, "good");
        this.checkAchievements(false);
        this.markSaveDirty();
        this.saveNow(true);
      }
      return gate;
    }

    getAvailableTeleportNodes() {
      const nodes = [
        {
          id: "surface",
          name: "Surface Teleport Hub",
          depthM: 0,
          coreDepthM: 0,
          col: 2,
          row: -1,
          index: 0,
          isSurface: true,
        },
      ];
      const discovered = Array.isArray(this.state.discoveredTeleports) ? this.state.discoveredTeleports : [];
      for (let i = 0; i < this.world.teleports.length; i++) {
        const tp = this.world.teleports[i];
        if (discovered.includes(tp.id)) {
          const depthM = (tp.row + 1) * METERS_PER_ROW;
          nodes.push({
            id: tp.id,
            name: tp.name,
            depthM,
            coreDepthM: getCoreDepthMeters(depthM),
            col: tp.col,
            row: tp.row,
            index: tp.index,
            tier: tp.tier || tp.index,
            isSurface: false,
          });
        }
      }
      return nodes.sort((a, b) => a.index - b.index);
    }

    warpToTeleportNode(targetId) {
      let destCol = 2;
      let destRow = -1;
      let destLabel = "Surface Teleport Hub";
      if (targetId !== "surface") {
        const gate = this.world.getTeleportById(targetId);
        if (!gate) return false;
        destCol = gate.col;
        destRow = gate.row;
        destLabel = gate.name;
        this.discoverTeleportAt(destCol, destRow);
      } else {
        this.state.heat = 0;
      }

      this.player.col = destCol;
      this.player.row = destRow;
      this.player.x = (destCol + 0.5) * TILE_SIZE;
      this.player.y = (destRow + 1) * TILE_SIZE;
      this.player.step = null;
      this.player.freshPressDir = null;
      this.clearPathState();
      this.clearDigHold();
      this.player.teleportFlash = 0.65;

      const worldW = GRID_COLS * TILE_SIZE;
      const worldH = GRID_ROWS * TILE_SIZE;
      const maxCamX = Math.max(0, worldW - this.canvas.width);
      const maxCamY = Math.max(0, worldH - this.canvas.height);
      const targetCamX = this.player.x - this.canvas.width * 0.5;
      const targetCamY = destRow === -1 ? -this.canvas.height * 0.45 : this.player.y - this.canvas.height * 0.52;
      this.camX = Math.max(0, Math.min(maxCamX, targetCamX));
      this.camY = Math.max(-320, Math.min(maxCamY, targetCamY));
      this.revealCurrentVision();

      let near = null;
      if (destRow === -1) {
        const rigCol = this.player.col + 0.5;
        for (let i = 0; i < SURFACE_BUILDINGS.length; i++) {
          const b = SURFACE_BUILDINGS[i];
          if (rigCol >= b.colStart && rigCol <= b.colEnd + 1) {
            near = b;
            break;
          }
        }
      } else if (this.world.getType(destCol, destRow) === TILE.TELEPORT) {
        const gate = this.world.getTeleportBySub(this.world.getSub(destCol, destRow));
        if (gate) {
          near = {
            id: "teleport",
            gateId: gate.id,
            label: gate.name.toUpperCase(),
            subtitle: "Teleport Network",
            color: "#e879f9",
          };
        }
      }
      this.player.nearBuilding = near;
      if (this.onBuildingPrompt) this.onBuildingPrompt(near);

      sound.playTeleport();
      this.spawnParticles(this.player.x, this.player.y - 24, "#e879f9", 18, 180);
      this.spawnParticles(this.player.x, this.player.y - 24, "#22d3ee", 14, 150);
      this.toast("🌀 Warped!", `Arrived at ${destLabel}.`, "good");
      this.state.warpsCount = (this.state.warpsCount || 0) + 1;
      this.checkAchievements(false);
      this.markSaveDirty();
      this.saveNow(true);
      this.notifyUI("warp");
      return true;
    }

    getClosestTrackedTeleport() {
      const stats = this.getStats();
      const maxGate = stats.tpScanLevel || 0;
      if (maxGate <= 0 || !this.world.teleports || this.world.teleports.length === 0) {
        return null;
      }
      const pc = this.player.col;
      const pr = Math.max(0, this.player.row);
      let best = null;
      let bestDist = Infinity;
      for (let i = 0; i < this.world.teleports.length; i++) {
        const tp = this.world.teleports[i];
        const gateTier = tp.tier || tp.index;
        if (gateTier > maxGate) continue;
        const d = Math.hypot(tp.col - pc, tp.row - pr);
        if (d < bestDist) {
          bestDist = d;
          best = tp;
        }
      }
      if (!best) return null;
      return {
        ...best,
        distTiles: bestDist,
        distMeters: Math.round(bestDist * METERS_PER_ROW),
      };
    }

    revealCurrentVision(cx = this.camX, cy = this.camY, W = this.canvas.width, H = this.canvas.height) {
      if (cy + H <= 0) return;
      const screenC0 = Math.max(0, Math.min(GRID_COLS - 1, Math.floor(cx / TILE_SIZE)));
      const screenC1 = Math.max(screenC0, Math.min(GRID_COLS - 1, Math.floor((cx + W - 1) / TILE_SIZE)));
      const screenR0 = Math.max(0, Math.min(GRID_ROWS - 1, Math.floor(cy / TILE_SIZE)));
      const screenR1 = Math.max(screenR0, Math.min(GRID_ROWS - 1, Math.floor((cy + H - 1) / TILE_SIZE)));
      if (this.world.markExploredRect(screenC0, screenC1, screenR0, screenR1)) {
        this.markSaveDirty();
      }
    }

    getMapBounds(cx = this.camX, cy = this.camY, W = this.canvas.width, H = this.canvas.height, stats = this.getStats()) {
      const screenC0 = Math.max(0, Math.min(GRID_COLS - 1, Math.floor(cx / TILE_SIZE)));
      const screenC1 = Math.max(screenC0, Math.min(GRID_COLS - 1, Math.floor((cx + W - 1) / TILE_SIZE)));
      const rawScreenR0 = Math.floor(cy / TILE_SIZE);
      const rawScreenR1 = Math.floor((cy + H - 1) / TILE_SIZE);
      const screenR0 = Math.max(0, Math.min(GRID_ROWS - 1, rawScreenR0));
      const screenR1 = Math.max(screenR0, Math.min(GRID_ROWS - 1, rawScreenR1));

      const extra = stats.mapExtraTiles || 0;
      const isFull = extra >= GRID_ROWS;
      const visC0 = isFull ? 0 : Math.max(0, screenC0 - extra);
      const visC1 = isFull ? GRID_COLS - 1 : Math.min(GRID_COLS - 1, screenC1 + extra);
      const visR0 = isFull ? 0 : Math.max(0, screenR0 - extra);
      const visR1 = isFull ? GRID_ROWS - 1 : Math.min(GRID_ROWS - 1, screenR1 + extra);
      const maxVisibleRow = Math.min(visR1, Math.max(screenR1, this.world.maxExploredRow || 0));
      const accR0 = visR0 === 0 ? SKY_TOP_ROW : visR0;
      const accR1 = maxVisibleRow >= GRID_ROWS - 1 ? ANTIPODE_BOT_ROW : maxVisibleRow;

      return {
        screenC0,
        screenC1,
        screenR0,
        screenR1,
        rawScreenR0,
        rawScreenR1,
        visC0,
        visC1,
        visR0,
        visR1,
        maxVisibleRow,
        accR0,
        accR1,
        extra,
        isFull,
      };
    }

    getFullMapVisibleRows(W = this.canvas.width, H = this.canvas.height, b = this.getMapBounds()) {
      const outerPad = 14;
      const topClear = Math.max(60, this._fullMapTopPx || 64);
      const rulerW = 72;
      const sbW = 18;
      const availW = Math.max(120, W - outerPad * 2 - rulerW - sbW - 22);
      const availH = Math.max(120, H - topClear - outerPad - 26);
      const accCols = Math.max(1, b.visC1 - b.visC0 + 1);
      const autoCellPx = Math.max(3, Math.min(18, Math.floor(availW / accCols)));
      const cellPx = Math.max(3, Math.min(24, this.fullMapCellPx > 0 ? this.fullMapCellPx : autoCellPx));
      const accTotalRows = Math.max(1, b.accR1 - b.accR0 + 1);
      const rowsOnScreen = Math.min(accTotalRows, Math.max(8, Math.floor(availH / cellPx)));
      const colsOnScreen = Math.min(accCols, Math.max(6, Math.floor(availW / cellPx)));
      const maxScrollRow = Math.max(b.accR0, b.accR1 - rowsOnScreen + 1);
      const maxColOffset = Math.max(0, accCols - colsOnScreen);
      return {
        cellPx,
        accCols,
        colsOnScreen,
        rowsOnScreen,
        maxScrollRow,
        maxColOffset,
        availW,
        availH,
        rulerW,
        sbW,
        outerPad,
        topClear,
      };
    }

    setMapMode(mode) {
      const next = ((mode % 3) + 3) % 3;
      const prev = this.mapMode;
      this.mapMode = next;
      this.fullMapScrollHoldTime = 0;
      this.fullMapScrollDir = 0;
      this.fullMapWheelVel = 0;
      this.fullMapWheelStreak = 0;
      this.fullMapWheelHold = 0;
      this.fullMapWheelLastAt = 0;
      this.fullMapWheelLastDir = 0;
      if (prev === 2 || next === 2) {
        this.keys = {};
        this.clearPathState();
        this.clearDigHold();
      }
      if (next === 2) {
        this.fullMapCellPx = 0;
        const b = this.getMapBounds();
        const dim = this.getFullMapVisibleRows(this.canvas.width, this.canvas.height, b);
        if (this.player.row <= 4 && b.accR0 < 0) {
          this.fullMapScrollRow = b.accR0;
        } else {
          const target = this.player.row - Math.floor(dim.rowsOnScreen * 0.45);
          this.fullMapScrollRow = Math.max(b.accR0, Math.min(dim.maxScrollRow, target));
        }
        const colTarget = (this.player.col - b.visC0) - Math.floor(dim.colsOnScreen * 0.5);
        this.fullMapColOffset = Math.max(0, Math.min(dim.maxColOffset, colTarget));
      } else {
        this._fullMapCanvas = null;
        this._fullMapCtx = null;
        this._fullMapImg = null;
        this._fullMapKey = "";
        this._fullMapLayout = null;
      }
      if (this.onMapModeChange) this.onMapModeChange(this.mapMode);
    }

    cycleMapMode() {
      this.setMapMode(this.mapMode + 1);
    }

    scrollFullMap(deltaRows, b = this.getMapBounds(), dim = this.getFullMapVisibleRows(this.canvas.width, this.canvas.height, b)) {
      this.fullMapScrollRow = Math.max(b.accR0, Math.min(dim.maxScrollRow, this.fullMapScrollRow + deltaRows));
    }

    applyFullMapWheel(deltaY, deltaMode = 0) {
      if (!deltaY) return;
      let normY = deltaY;
      if (deltaMode === 1) normY *= 28;
      else if (deltaMode === 2) normY *= 240;
      const dir = Math.sign(normY);
      const absY = Math.min(240, Math.abs(normY));
      const now = performance.now();
      const rawDtMs = now - this.fullMapWheelLastAt;
      const dtSec = Math.max(0.014, Math.min(0.5, rawDtMs / 1000));

      if (dir !== this.fullMapWheelLastDir || rawDtMs > 280) {
        this.fullMapWheelStreak = absY / dtSec;
        this.fullMapWheelHold = 0;
        if (dir !== this.fullMapWheelLastDir) this.fullMapWheelVel = 0;
        else this.fullMapWheelVel *= 0.25;
      } else {
        const instRate = absY / dtSec;
        this.fullMapWheelStreak = this.fullMapWheelStreak * 0.65 + instRate * 0.35;
        this.fullMapWheelHold = Math.min(2.0, this.fullMapWheelHold + dtSec);
      }
      this.fullMapWheelLastDir = dir;
      this.fullMapWheelLastAt = now;

      const rateNorm = Math.max(0, Math.min(1, (this.fullMapWheelStreak - 260) / 2200));
      const holdBoost = 1 + Math.min(1.5, this.fullMapWheelHold * 1.1);
      const mult = Math.min(22, 1 + 15 * (rateNorm * rateNorm) * holdBoost);

      const b = this.getMapBounds();
      const dim = this.getFullMapVisibleRows(this.canvas.width, this.canvas.height, b);
      const deltaRows = dir * (absY / 38) * mult;
      this.scrollFullMap(deltaRows, b, dim);

      if (rateNorm > 0.15) {
        const impulse = dir * (absY / 38) * 18 * rateNorm * holdBoost;
        this.fullMapWheelVel = Math.max(-680, Math.min(680, this.fullMapWheelVel + impulse));
      } else {
        this.fullMapWheelVel *= 0.4;
      }
    }

    panFullMapCols(deltaCols) {
      const b = this.getMapBounds();
      const dim = this.getFullMapVisibleRows(this.canvas.width, this.canvas.height, b);
      this.fullMapColOffset = Math.max(0, Math.min(dim.maxColOffset, this.fullMapColOffset + deltaCols));
    }

    adjustFullMapZoom(delta) {
      const b = this.getMapBounds();
      const oldDim = this.getFullMapVisibleRows(this.canvas.width, this.canvas.height, b);
      const midR = this.fullMapScrollRow + oldDim.rowsOnScreen * 0.5;
      const midC = this.fullMapColOffset + oldDim.colsOnScreen * 0.5;
      this.fullMapCellPx = Math.max(3, Math.min(24, oldDim.cellPx + delta));
      const newDim = this.getFullMapVisibleRows(this.canvas.width, this.canvas.height, b);
      this.fullMapScrollRow = Math.max(b.accR0, Math.min(newDim.maxScrollRow, midR - newDim.rowsOnScreen * 0.5));
      this.fullMapColOffset = Math.max(0, Math.min(newDim.maxColOffset, midC - newDim.colsOnScreen * 0.5));
    }

    jumpFullMapToRow(targetRow) {
      const b = this.getMapBounds();
      const dim = this.getFullMapVisibleRows(this.canvas.width, this.canvas.height, b);
      const desired = targetRow <= b.accR0 ? b.accR0 : targetRow - Math.floor(dim.rowsOnScreen * 0.5);
      this.fullMapScrollRow = Math.max(b.accR0, Math.min(dim.maxScrollRow, desired));
    }

    getDepthMeters() {
      if (this.player.row < 0 && !this.player.step) return 0;
      return Math.max(0, Math.round((this.player.y / TILE_SIZE) * METERS_PER_ROW));
    }

    getEstimatedReturnFuel() {
      if (this.player.row === -1 || this.player.row === GRID_ROWS - 1) return 0;
      const depthM = this.getDepthMeters();
      const coreDistRows = Math.max(0, Math.round(getCoreDepthMeters(depthM) / METERS_PER_ROW));
      if (coreDistRows <= 0) return 0;
      const stats = this.getStats();
      return coreDistRows * (0.085 / stats.fuelEff) + 0.6;
    }

    buildSavePayload() {
      return {
        game: "deep_miner",
        version: 3,
        savedAt: Date.now(),
        state: this.state,
        player: { col: this.player.col, row: this.player.row },
        world: this.world.serialize(),
      };
    }

    exportSaveJson() {
      const worldJson = this.world.serializeJson();
      const header = JSON.stringify({
        game: "deep_miner",
        version: 3,
        savedAt: Date.now(),
        state: this.state,
        player: { col: this.player.col, row: this.player.row },
      });
      return header.slice(0, -1) + ',"world":' + worldJson + "}";
    }

    importSaveObject(parsed, persist = true) {
      try {
        if (!parsed || !parsed.state || !parsed.world) {
          return { ok: false, error: "Invalid save data (missing state or world)." };
        }
        if (parsed.game && parsed.game !== "deep_miner") {
          return { ok: false, error: "This save code belongs to a different game." };
        }
        const discIds = Array.isArray(parsed.state.discoveredTeleports) ? parsed.state.discoveredTeleports.slice() : [];
        let pCol = 20;
        let pRow = -1;
        if (parsed.player && typeof parsed.player.col === "number") {
          pCol = Math.max(1, Math.min(GRID_COLS - 2, Math.floor(parsed.player.col)));
          pRow = Math.max(-1, Math.min(GRID_ROWS - 1, Math.floor(parsed.player.row ?? -1)));
        }
        if (!this.world.deserialize(parsed.world, discIds, !!parsed.state.planetCoreBroken, pCol, pRow)) {
          return { ok: false, error: "Incompatible mine grid dimensions." };
        }

        const base = this.createInitialState();
        let mineralsMined;
        if (parsed.state.mineralsMined && typeof parsed.state.mineralsMined === "object") {
          mineralsMined = { ...parsed.state.mineralsMined };
        } else {
          mineralsMined = { ...(parsed.state.mineralsSold || {}) };
          if (Array.isArray(parsed.state.cargo)) {
            for (let i = 0; i < parsed.state.cargo.length; i++) {
              const cid = parsed.state.cargo[i]?.id;
              if (cid) mineralsMined[cid] = (mineralsMined[cid] || 0) + 1;
            }
          }
        }
        this.state = {
          ...base,
          ...parsed.state,
          upgrades: { ...base.upgrades, ...(parsed.state.upgrades || {}) },
          consumables: { ...base.consumables, ...(parsed.state.consumables || {}) },
          mineralsSold: { ...(parsed.state.mineralsSold || {}) },
          mineralsMined,
          cargo: Array.isArray(parsed.state.cargo) ? parsed.state.cargo : [],
          completedMissions: Array.isArray(parsed.state.completedMissions) ? parsed.state.completedMissions : [],
          discoveredTeleports: discIds,
          planetCoreBroken: !!parsed.state.planetCoreBroken,
        };
        this.player.col = pCol;
        this.player.row = pRow;
        this.player.x = (this.player.col + 0.5) * TILE_SIZE;
        this.player.y = (this.player.row + 1) * TILE_SIZE;
        const maxCamX = Math.max(0, GRID_COLS * TILE_SIZE - this.canvas.width);
        const maxCamY = Math.max(0, GRID_ROWS * TILE_SIZE + 320 - this.canvas.height);
        this.camX = Math.max(0, Math.min(maxCamX, this.player.x - this.canvas.width * 0.5));
        this.camY = Math.max(
          -320,
          Math.min(maxCamY, this.player.row < 0 ? -this.canvas.height * 0.45 : this.player.y - this.canvas.height * 0.52)
        );
        this.revealCurrentVision();
        this.player.step = null;
        this.clearPathState();
        this.clearDigHold();
        this.invalidateStats();
        this.achBits = Ach.decodeBits(this.state.achievementsHex);
        this.lastAchCheckDepth = this.state.maxDepthM || 0;
        this.checkAchievements(true);
        if (this.mapMode === 2 && this.onMapModeChange) this.onMapModeChange(this.mapMode);
        if (persist) this.saveNow(true);
        return { ok: true };
      } catch {
        return { ok: false, error: "Corrupted save payload." };
      }
    }

    loadSave() {
      if (IS_TEST_MODE) return false;
      const tryKey = (key) => {
        try {
          const raw = localStorage.getItem(key);
          if (!raw) return false;
          const parsed = JSON.parse(raw);
          return this.importSaveObject(parsed, false).ok;
        } catch {
          return false;
        }
      };
      if (tryKey(SAVE_KEY)) {
        this.lastSavedTime = Date.now();
        return true;
      }
      if (tryKey(BACKUP_SAVE_KEY)) {
        this.saveNow(false);
        return true;
      }
      return false;
    }

    saveNow(forceBackup = false) {
      if (!forceBackup && !this.saveDirty) return false;
      if (IS_TEST_MODE && !forceBackup) {
        this.saveDirty = false;
        return false;
      }
      try {
        const json = this.exportSaveJson();
        this.lastSaveBytes = json.length;
        this.saveDirty = false;
        if (IS_TEST_MODE) return false;
        localStorage.setItem(SAVE_KEY, json);
        this.lastSavedTime = Date.now();
        if (forceBackup || this.time - this.lastBackupAt >= 10) {
          localStorage.setItem(BACKUP_SAVE_KEY, json);
          this.lastBackupAt = this.time;
        }
        return true;
      } catch {
        return false;
      }
    }

    notifyUI(reason = "tick") {
      if (this.onUIUpdate) this.onUIUpdate(reason);
    }

    toast(title, msg, kind = "info", durationMs = 3400) {
      if (this.onToast) this.onToast(title, msg, kind, durationMs);
    }

    spawnParticles(x, y, color, count = 10, speed = 110) {
      const cap = 120;
      for (let i = 0; i < count; i++) {
        if (this.particles.length >= cap) break;
        const a = Math.random() * Math.PI * 2;
        const sp = speed * (0.35 + Math.random() * 0.8);
        this.particles.push({
          x: Math.round(x / P) * P,
          y: Math.round(y / P) * P,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp - 30,
          size: i % 2 === 0 ? P : P * 2,
          color,
          life: 0.3 + Math.random() * 0.3,
          maxLife: 0.6,
        });
      }
    }

    spawnFloatText(x, y, text, color = "#fef08a") {
      if (this.floatingTexts.length >= 24) {
        this.floatingTexts.shift();
      }
      this.floatingTexts.push({
        x,
        y,
        text,
        color,
        life: 1.35,
      });
    }

    addShake(mag, dur = 0.2) {
      this.shakeMag = Math.max(this.shakeMag, mag);
      this.shakeTimer = Math.max(this.shakeTimer, dur);
    }

    damageHull(amount, causeLabel = "HAZARD") {
      if (amount <= 0) return;
      this.state.hull = Math.max(0, this.state.hull - amount);
      this.markSaveDirty();
      this.addShake(Math.min(12, 3 + amount * 0.3), 0.22);
      if (this.state.hull <= 0) {
        this.triggerDeath(causeLabel);
      } else {
        this.notifyUI("damage");
      }
    }

    triggerDeath(cause = "OUT OF FUEL") {
      if (this.paused && this.modalOpen) return;
      sound.setLoops(false, false);
      sound.playDeath();

      const cargoLost = this.state.cargo.slice();
      const cargoLostValue = cargoLost.reduce((sum, item) => sum + item.value, 0);
      const fee = Math.floor(this.state.money * 0.35);

      this.state.money = Math.max(0, this.state.money - fee);
      this.state.cargo = [];
      this.state.deaths++;

      const stats = this.getStats();
      this.state.hull = stats.maxHull;
      this.state.fuel = Math.max(10, Math.round(stats.maxFuel * 0.5));
      this.state.heat = 0;

      this.resetPlayerToSurface();
      if (this.onBuildingPrompt) this.onBuildingPrompt(null);
      this.paused = true;
      this.modalOpen = true;
      this.markSaveDirty();
      this.saveNow(true);
      this.notifyUI("death");

      if (this.onDeath) {
        this.onDeath({
          cause,
          fee,
          cargoLost,
          cargoLostValue,
          remainingMoney: this.state.money,
        });
      }
    }

    collectSquareContents(col, row, fromBlast = false) {
      const type = this.world.getType(col, row);
      const sub = this.world.getSub(col, row);
      if (type === TILE.EMPTY || type === TILE.BEDROCK || type === TILE.CONCRETE || type === TILE.TELEPORT) return;
      if (fromBlast && type === TILE.CORE) return;

      const wx = (col + 0.5) * TILE_SIZE;
      const wy = (row + 0.5) * TILE_SIZE;
      const st = getStratumForRow(row);
      const stats = this.getStats();

      if (type === TILE.MINERAL) {
        const min = getMineralByIndex(sub);
        if (min) {
          if (!this.state.mineralsMined) this.state.mineralsMined = {};
          this.state.mineralsMined[min.id] = (this.state.mineralsMined[min.id] || 0) + 1;
          this.spawnParticles(wx, wy, min.color, 12, 140);
          if (this.state.cargo.length < stats.maxCargo) {
            this.state.cargo.push({
              mineralIndex: min.index,
              id: min.id,
              name: min.name,
              value: min.value,
              color: min.color,
            });
            sound.playMineralPickup(min.index);
            this.spawnFloatText(wx, wy - 14, `+${min.name} ($${min.value.toLocaleString()})`, min.shineColor);
          } else {
            sound.playDenied();
            this.spawnFloatText(wx, wy - 14, `CARGO FULL!`, "#f87171");
            this.toast("Cargo Bay Full!", "Return to the Ore Smelter to sell minerals or upgrade Cargo.", "warn");
          }
        }
      } else if (type === TILE.RELIC) {
        const relic = getRelicByIndex(sub);
        this.state.relicsFound = (this.state.relicsFound || 0) + 1;
        this.state.money += relic.value;
        this.state.totalEarned += relic.value;
        if (relic.id === "heart_of_earth") this.state.foundHeartRelic = true;
        this.spawnParticles(wx, wy, relic.color, 18, 170);
        sound.playUpgrade();
        this.spawnFloatText(wx, wy - 16, `★ ${relic.name} +$${relic.value.toLocaleString()}!`, "#fde047");
        this.toast(`Relic Found: ${relic.name}!`, `Instant bonus +$${relic.value.toLocaleString()} credited!`, "good");
      } else if (type === TILE.GAS) {
        sound.playExplosion();
        this.spawnParticles(wx, wy, "#84cc16", 20, 200);
        if (!fromBlast) {
          this.state.hazardsHit = (this.state.hazardsHit || 0) + 1;
          this.spawnFloatText(wx, wy - 16, `GAS POCKET EXPLOSION!`, "#bef264");
          this.damageHull(Math.max(6, Math.round(18 * stats.lavaMult)), "GAS EXPLOSION");
        }
      } else if (type === TILE.LAVA) {
        sound.playExplosion();
        this.spawnParticles(wx, wy, "#f97316", 18, 190);
        if (!fromBlast) {
          this.state.hazardsHit = (this.state.hazardsHit || 0) + 1;
          this.spawnFloatText(wx, wy - 16, `MAGMA BURN!`, "#fb923c");
          this.damageHull(Math.max(8, Math.round(28 * stats.lavaMult)), "MELTED IN LAVA");
        }
      } else if (type === TILE.CORE) {
        if (sub === 3) {
          this.spawnParticles(wx, wy, "#ff001e", 42, 260);
          this.spawnParticles(wx, wy, "#ffff00", 28, 220);
          this.addShake(16, 0.8);
          sound.playVictory();
          this.state.planetCoreBroken = true;
          this.spawnFloatText(wx, wy - 20, "🏆 PLANET CORE BREACHED!", "#fde047");
          this.toast("🏆 PLANET CORE BREACHED!", "You shattered the fiery heart at 5,000m!", "good");
        } else if (sub === 2) {
          this.state.coreOrangeBroken = (this.state.coreOrangeBroken || 0) + 1;
          sound.playExplosion();
          this.addShake(10, 0.35);
          this.state.money += 750000;
          this.state.totalEarned += 750000;
          this.spawnParticles(wx, wy, "#ff5e00", 24, 210);
          this.spawnFloatText(wx, wy - 16, "🔥 INNER CORE +$750,000!", "#fb923c");
        } else {
          this.state.coreYellowBroken = (this.state.coreYellowBroken || 0) + 1;
          sound.playExplosion();
          this.addShake(8, 0.25);
          this.state.money += 250000;
          this.state.totalEarned += 250000;
          this.spawnParticles(wx, wy, "#ffff00", 20, 180);
          this.spawnFloatText(wx, wy - 16, "⚡ OUTER CORE +$250,000!", "#fef08a");
        }
      } else {
        if (type === TILE.BOULDER) {
          this.state.bouldersBroken = (this.state.bouldersBroken || 0) + 1;
        }
        this.spawnParticles(wx, wy, st.fill, 8, 100);
        sound.playRockBreak();
      }

      this.world.setCell(col, row, TILE.EMPTY, 0);
      this.state.blocksDug++;
      this.checkMissions();
      if (type !== TILE.DIRT || this.time - this.lastAchCheckAt >= 0.5) {
        this.lastAchCheckAt = this.time;
        this.checkAchievements(false);
      }
      this.markSaveDirty();
      this.saveNow();
      this.notifyUI("dig");

      if (type === TILE.CORE && sub === 3) {
        if (window.SteamBridge && typeof window.SteamBridge.unlockAchievement === "function") {
          window.SteamBridge.unlockAchievement("CORE_BREAKER");
        }
        if (this.onVictory) {
          this.paused = true;
          this.modalOpen = true;
          this.saveNow(true);
          this.onVictory({
            money: this.state.money,
            totalEarned: this.state.totalEarned,
            blocksDug: this.state.blocksDug,
            maxDepthM: this.state.maxDepthM,
            deaths: this.state.deaths,
          });
        }
      }
    }

    checkMissions() {
      let earnedAny = false;
      for (let i = 0; i < MISSIONS.length; i++) {
        const m = MISSIONS[i];
        if (this.state.completedMissions.includes(m.id)) continue;
        if (m.check(this.state)) {
          this.state.completedMissions.push(m.id);
          this.state.money += m.reward;
          this.state.totalEarned += m.reward;
          earnedAny = true;
          sound.playUpgrade();
          this.toast(`Mission Complete: ${m.name}`, `Bonus reward +$${m.reward.toLocaleString()}!`, "good");
        }
      }
      if (earnedAny) this.notifyUI("mission");
    }

    useConsumable(id) {
      if (this.paused) return false;
      const count = this.state.consumables[id] || 0;
      if (count <= 0) {
        sound.playDenied();
        this.toast("Out of Stock", "Buy more consumables in the Upgrade Garage (Gear tab)!", "warn");
        return false;
      }

      const stats = this.getStats();
      if (id === "reserve_fuel") {
        if (this.state.fuel >= stats.maxFuel - 0.1) return false;
        this.state.consumables[id]--;
        this.state.fuelCansUsed = (this.state.fuelCansUsed || 0) + 1;
        this.state.consumablesUsed = (this.state.consumablesUsed || 0) + 1;
        this.state.fuel = Math.min(stats.maxFuel, this.state.fuel + 28);
        this.player.fuelOutTimer = 0;
        sound.playRefuel();
        this.spawnFloatText(this.player.x, this.player.y - 45, "+28L FUEL", "#fb923c");
      } else if (id === "repair_kit") {
        if (this.state.hull >= stats.maxHull) return false;
        this.state.consumables[id]--;
        this.state.repairKitsUsed = (this.state.repairKitsUsed || 0) + 1;
        this.state.consumablesUsed = (this.state.consumablesUsed || 0) + 1;
        const heal = Math.ceil(stats.maxHull * 0.55);
        this.state.hull = Math.min(stats.maxHull, this.state.hull + heal);
        sound.playRepair();
        this.spawnFloatText(this.player.x, this.player.y - 45, `+${heal} HULL`, "#4ade80");
      } else if (id === "dynamite") {
        this.state.consumables[id]--;
        this.state.tntUsed = (this.state.tntUsed || 0) + 1;
        this.state.consumablesUsed = (this.state.consumablesUsed || 0) + 1;
        const cc = this.player.col;
        const cr = Math.max(0, this.player.row);
        this.player.step = null;
        this.player.x = (cc + 0.5) * TILE_SIZE;
        this.player.y = (this.player.row + 1) * TILE_SIZE;
        sound.playExplosion();
        this.addShake(11, 0.32);
        const drillLv = this.state.upgrades.drill || 0;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const tc = cc + dc;
            const tr = cr + dr;
            const t = this.world.getType(tc, tr);
            if (t !== TILE.EMPTY && t !== TILE.BEDROCK && t !== TILE.CONCRETE && t !== TILE.TELEPORT && t !== TILE.CORE) {
              const st = getStratumForRow(tr);
              if (st.minDrillLv > drillLv + 1) continue;
              if (t === TILE.MINERAL) {
                const min = getMineralByIndex(this.world.getSub(tc, tr));
                if (min && (min.minDrillLv > drillLv + 1 || (min.hardnessMult || 1.15) >= 4.0)) continue;
              }
              this.collectSquareContents(tc, tr, true);
            }
          }
        }
        this.spawnParticles(this.player.x, this.player.y - 24, "#f97316", 24, 220);
      } else if (id === "teleporter") {
        this.state.consumables[id]--;
        this.state.warpItemsUsed = (this.state.warpItemsUsed || 0) + 1;
        this.state.consumablesUsed = (this.state.consumablesUsed || 0) + 1;
        this.player.teleportFlash = 0.6;
        sound.playTeleport();
        this.player.col = 20;
        this.player.row = -1;
        this.player.x = 20.5 * TILE_SIZE;
        this.player.y = 0;
        this.player.step = null;
        this.state.heat = 0;
        this.toast("Teleported!", "Safely warped back to base with all your cargo!", "good");
      }

      this.checkAchievements(false);
      this.markSaveDirty();
      this.notifyUI("consumable");
      this.saveNow();
      return true;
    }

    getDesiredDirection() {
      const held = {
        up: !!(this.keys["KeyW"] || this.keys["ArrowUp"]),
        down: !!(this.keys["KeyS"] || this.keys["ArrowDown"]),
        left: !!(this.keys["KeyA"] || this.keys["ArrowLeft"]),
        right: !!(this.keys["KeyD"] || this.keys["ArrowRight"]),
      };
      if (this.lastDir && held[this.lastDir]) return this.lastDir;
      if (held.down) return "down";
      if (held.up) return "up";
      if (held.left) return "left";
      if (held.right) return "right";
      return null;
    }

    tryStartStep(dir, dt = 0.016) {
      if (!dir) {
        this.clearDigHold();
        this.clearPathState();
        return false;
      }
      if (this.player.pathDir !== dir) {
        this.player.pathDir = dir;
        this.player.clearedOnPath = false;
      }
      const c = this.player.col;
      const r = this.player.row;
      const stats = this.getStats();
      const hasFuel = this.state.fuel > 0.001;

      if (dir === "left") this.player.facing = -1;
      if (dir === "right") this.player.facing = 1;
      this.player.aimDir = dir;

      let tc = c;
      let tr = r;
      if (dir === "left") tc--;
      else if (dir === "right") tc++;
      else if (dir === "up") tr--;
      else if (dir === "down") tr++;

      // Boundary checks: cols 1..(GRID_COLS - 2)
      if (tc < 1 || tc > GRID_COLS - 2) {
        this.clearDigHold();
        return false;
      }

      const consumeFreshIfMatch = () => {
        if (this.player.freshPressDir === dir) {
          this.player.freshPressDir = null;
        }
      };

      // Case 1: Driving along the highest top surface (row === -1)
      if (r === -1) {
        if (dir === "up") {
          this.clearDigHold();
          return false;
        }
        if (dir === "left" || dir === "right") {
          this.clearDigHold();
          consumeFreshIfMatch();
          this.player.step = {
            startX: this.player.x,
            startY: this.player.y,
            endX: (tc + 0.5) * TILE_SIZE,
            endY: 0,
            targetCol: tc,
            targetRow: -1,
            dir,
            isDig: false,
            progress: 0,
            duration: Math.max(0.035, 0.085 / stats.surfaceSpeed),
            fuelCost: 0,
          };
          sound.playStepTick(true);
          return true;
        }
        // Only go down when user explicitly presses S / ArrowDown!
      }

      // Climbing back onto the top surface from row 0
      if (tr === -1) {
        this.clearDigHold();
        if (!hasFuel) {
          sound.playDenied();
          return false;
        }
        consumeFreshIfMatch();
        this.player.step = {
          startX: this.player.x,
          startY: this.player.y,
          endX: (tc + 0.5) * TILE_SIZE,
          endY: 0,
          targetCol: tc,
          targetRow: -1,
          dir,
          isDig: false,
          progress: 0,
          duration: 0.44 / stats.moveSpeed,
          fuelCost: 0.085 / stats.fuelEff,
        };
        sound.playStepTick(false);
        return true;
      }

      // Case 1B: Driving along the 10,000m reversed Antipode surface (row === GRID_ROWS - 1)
      if (r === GRID_ROWS - 1) {
        if (dir === "down") {
          this.clearDigHold();
          return false;
        }
        if (dir === "left" || dir === "right") {
          this.clearDigHold();
          consumeFreshIfMatch();
          this.player.step = {
            startX: this.player.x,
            startY: this.player.y,
            endX: (tc + 0.5) * TILE_SIZE,
            endY: this.player.y,
            targetCol: tc,
            targetRow: GRID_ROWS - 1,
            dir,
            isDig: false,
            progress: 0,
            duration: Math.max(0.035, 0.085 / stats.surfaceSpeed),
            fuelCost: 0,
          };
          sound.playStepTick(true);
          return true;
        }
      }

      if (tr >= GRID_ROWS) {
        this.clearDigHold();
        if (this.player.deniedCooldown <= 0) {
          sound.playDenied();
          this.player.deniedCooldown = 0.55;
        }
        return false;
      }

      // Target underground square check
      const type = this.world.getType(tc, tr);

      // Already-mined ("used") empty square or indestructible Teleport Gate: immediate, faster & much cheaper fuel!
      if (type === TILE.EMPTY || type === TILE.TELEPORT) {
        this.clearDigHold();
        if (!hasFuel) {
          sound.playDenied();
          return false;
        }
        consumeFreshIfMatch();
        this.player.step = {
          startX: this.player.x,
          startY: this.player.y,
          endX: (tc + 0.5) * TILE_SIZE,
          endY: (tr + 1) * TILE_SIZE,
          targetCol: tc,
          targetRow: tr,
          dir,
          isDig: false,
          progress: 0,
          duration: 0.44 / stats.moveSpeed,
          fuelCost: 0.085 / stats.fuelEff,
        };
        sound.playStepTick(false);
        return true;
      }

      // Non-empty solid square: instant dig if freshly pressed on this same cell
      // OR at least one solid block was already cleared on this continuous direction path;
      // otherwise 0.30s hold brace.
      const isFreshOnSameCell =
        this.player.freshPressDir === dir &&
        this.player.freshPressCol === c &&
        this.player.freshPressRow === r;
      const clearedEarlierOnPath = this.player.pathDir === dir && this.player.clearedOnPath;
      const canDigImmediately = isFreshOnSameCell || clearedEarlierOnPath;

      if (!canDigImmediately) {
        if (
          this.player.digHoldDir !== dir ||
          this.player.digHoldTargetCol !== tc ||
          this.player.digHoldTargetRow !== tr
        ) {
          this.player.digHoldDir = dir;
          this.player.digHoldTargetCol = tc;
          this.player.digHoldTargetRow = tr;
          this.player.digHoldTimer = 0;
          sound.playBraceClick();
        }
        this.player.digHoldTimer += dt;
        if (this.player.digHoldTimer < 0.3) {
          return false;
        }
      }

      this.clearDigHold();
      this.player.freshPressDir = null;

      const canWarn = isFreshOnSameCell || this.player.deniedCooldown <= 0;

      if (type === TILE.BEDROCK) {
        if (canWarn) {
          sound.playLockedClink();
          this.toast("Solid Bedrock", "Indestructible planet crust boundary.", "warn");
          this.player.deniedCooldown = 0.65;
        }
        return false;
      }
      if (type === TILE.CONCRETE) {
        if (canWarn) {
          sound.playLockedClink();
          this.toast("Building Pad", "Can't drill under buildings — use open dirt or the Main Shaft!", "warn");
          this.player.deniedCooldown = 0.65;
        }
        return false;
      }
      if (!hasFuel) {
        if (canWarn) {
          sound.playDenied();
          this.player.deniedCooldown = 0.65;
        }
        return false;
      }

      // Solid square drill-level & hardness gating
      const drillLv = this.state.upgrades.drill || 0;
      const st = getStratumForRow(tr);
      if (st.minDrillLv > drillLv) {
        if (canWarn) {
          const reqName = UPGRADE_TRACKS.drill.tiers[st.minDrillLv]?.name || `Lv.${st.minDrillLv}`;
          sound.playLockedClink();
          this.spawnParticles((tc + 0.5) * TILE_SIZE, (tr + 0.5) * TILE_SIZE, "#94a3b8", 6, 90);
          this.spawnFloatText((tc + 0.5) * TILE_SIZE, tr * TILE_SIZE + 8, `NEED DRILL LV.${st.minDrillLv}!`, "#f87171");
          this.toast("Stratum Locked!", `${st.name} requires Drill Lv.${st.minDrillLv} (${reqName})!`, "warn");
          this.player.deniedCooldown = 0.65;
        }
        return false;
      }

      if (type === TILE.CORE) {
        if (drillLv < 11) {
          if (canWarn) {
            sound.playLockedClink();
            this.spawnParticles((tc + 0.5) * TILE_SIZE, (tr + 0.5) * TILE_SIZE, "#fde047", 10, 120);
            this.spawnFloatText((tc + 0.5) * TILE_SIZE, tr * TILE_SIZE + 8, `PLANET CORE: DRILL LV.11!`, "#fde047");
            this.toast("Core Shielded!", "Requires Drill Lv.11 (Planetary Core-Breaker) to breach the 5×5 Planet Core!", "warn");
            this.player.deniedCooldown = 0.65;
          }
          return false;
        }
        const coreSub = this.world.getSub(tc, tr);
        const baseCoreDur = coreSub === 3 ? 66.0 : coreSub === 2 ? 26.0 : 13.0;
        const duration = TEST_FAST_CORE ? baseCoreDur * 0.04 : baseCoreDur;
        // Core blocks burn fuel at the regular Black Obsidian per-second rate (across 13s/26s/66s)
        const obsEffHardness = 15 + Math.pow(115 - 15, 0.72) * 1.4;
        const obsFuelPerSec = Math.max(0.32, obsEffHardness * 0.52) / stats.fuelEff / 2.0;
        const fuelCost = obsFuelPerSec * baseCoreDur;
        this.player.step = {
          startX: this.player.x,
          startY: this.player.y,
          endX: (tc + 0.5) * TILE_SIZE,
          endY: (tr + 1) * TILE_SIZE,
          targetCol: tc,
          targetRow: tr,
          dir,
          isDig: true,
          progress: 0,
          duration,
          fuelCost,
        };
        return true;
      }

      if (type === TILE.MINERAL) {
        const min = getMineralByIndex(this.world.getSub(tc, tr));
        if (min && min.minDrillLv > drillLv) {
          if (canWarn) {
            const reqName = UPGRADE_TRACKS.drill.tiers[min.minDrillLv]?.name || `Lv.${min.minDrillLv}`;
            sound.playLockedClink();
            this.spawnParticles((tc + 0.5) * TILE_SIZE, (tr + 0.5) * TILE_SIZE, min.shineColor, 8, 95);
            this.spawnFloatText((tc + 0.5) * TILE_SIZE, tr * TILE_SIZE + 8, `${min.name.toUpperCase()}: DRILL LV.${min.minDrillLv}!`, "#f87171");
            this.toast("Drill Too Weak!", `Mining ${min.name} requires Drill Lv.${min.minDrillLv} (${reqName})!`, "warn");
            this.player.deniedCooldown = 0.65;
          }
          return false;
        }
      }

      if (type === TILE.BOULDER && !stats.canBreakBoulder) {
        if (canWarn) {
          sound.playDenied();
          this.spawnFloatText((tc + 0.5) * TILE_SIZE, tr * TILE_SIZE + 8, `BOULDER: DRILL LV.3!`, "#f87171");
          this.toast("Hard Rock Boulder!", "Requires Drill Lv.3 (Titanium Teeth) or Dynamite [3]!", "warn");
          this.player.deniedCooldown = 0.65;
        }
        return false;
      }

      let hardness = st.hardness;
      if (type === TILE.BOULDER) {
        hardness *= 2.4;
      } else if (type === TILE.MINERAL) {
        const min = getMineralByIndex(this.world.getSub(tc, tr));
        hardness *= min && min.hardnessMult ? min.hardnessMult : 1.15;
      } else if (type === TILE.RELIC) {
        hardness *= 1.25;
      }

      const minDur = drillLv >= 11 ? 0.05 : 0.13;
      const duration =
        st.id === "black_obsidian"
          ? 2.0
          : Math.max(minDur, Math.min(12.0, hardness / stats.drillSpeed));
      const effectiveFuelHardness = hardness <= 15 ? hardness : 15 + Math.pow(hardness - 15, 0.72) * 1.4;
      const fuelCost = Math.max(0.32, effectiveFuelHardness * 0.52) / stats.fuelEff;

      this.player.step = {
        startX: this.player.x,
        startY: this.player.y,
        endX: (tc + 0.5) * TILE_SIZE,
        endY: (tr + 1) * TILE_SIZE,
        targetCol: tc,
        targetRow: tr,
        dir,
        isDig: true,
        progress: 0,
        duration,
        fuelCost,
      };
      return true;
    }

    update(dtRaw) {
      const dt = Math.min(0.05, dtRaw);
      this.time += dt;

      const totalWidth = GRID_COLS * TILE_SIZE;
      for (let i = 0; i < this.clouds.length; i++) {
        this.clouds[i].x += this.clouds[i].speed * dt;
        if (this.clouds[i].x > totalWidth + 140) this.clouds[i].x = -180;
      }

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const pt = this.particles[i];
        pt.life -= dt;
        if (pt.life <= 0) {
          const last = this.particles.length - 1;
          if (i !== last) this.particles[i] = this.particles[last];
          this.particles.pop();
          continue;
        }
        pt.vy += 260 * dt;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
      }
      for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
        const f = this.floatingTexts[i];
        f.life -= dt;
        f.y -= 28 * dt;
        if (f.life <= 0) {
          const last = this.floatingTexts.length - 1;
          if (i !== last) this.floatingTexts[i] = this.floatingTexts[last];
          this.floatingTexts.pop();
        }
      }
      if (this.shakeTimer > 0) {
        this.shakeTimer = Math.max(0, this.shakeTimer - dt);
        if (this.shakeTimer <= 0) this.shakeMag = 0;
      }
      if (this.player.teleportFlash > 0) {
        this.player.teleportFlash = Math.max(0, this.player.teleportFlash - dt);
      }

      if (this.paused) {
        sound.setLoops(false, false);
        return;
      }

      if (this.mapMode === 2) {
        sound.setLoops(false, false);
        const b = this.getMapBounds();
        const dim = this.getFullMapVisibleRows(this.canvas.width, this.canvas.height, b);
        const up = !!(this.keys["KeyW"] || this.keys["ArrowUp"]);
        const down = !!(this.keys["KeyS"] || this.keys["ArrowDown"]);
        const left = !!(this.keys["KeyA"] || this.keys["ArrowLeft"]);
        const right = !!(this.keys["KeyD"] || this.keys["ArrowRight"]);

        let vDir = 0;
        if (up && !down) vDir = -1;
        else if (down && !up) vDir = 1;

        if (vDir !== 0) {
          if (this.fullMapScrollDir !== vDir) {
            this.fullMapScrollDir = vDir;
            this.fullMapScrollHoldTime = 0;
          } else {
            this.fullMapScrollHoldTime += dt;
          }
          // Start very gentle & slow (3.5 rows/s = 17.5 m/s) for local inspection, ramp gradually up to ~383 rows/s (~1,918 m/s) over ~2.6s
          const t = Math.min(1, this.fullMapScrollHoldTime / 2.6);
          const speed = 3.5 + 380 * (t * t * t);
          this.scrollFullMap(vDir * speed * dt, b, dim);
        } else {
          this.fullMapScrollDir = 0;
          this.fullMapScrollHoldTime = 0;
        }

        if (Math.abs(this.fullMapWheelVel) > 0.25) {
          this.scrollFullMap(this.fullMapWheelVel * dt, b, dim);
          this.fullMapWheelVel *= Math.exp(-9.5 * dt);
          if (this.fullMapScrollRow <= b.accR0 + 0.001 || this.fullMapScrollRow >= dim.maxScrollRow - 0.001) {
            this.fullMapWheelVel = 0;
          }
        } else {
          this.fullMapWheelVel = 0;
        }

        if (dim.maxColOffset > 0) {
          const colSpeed = Math.max(14, dim.colsOnScreen * 1.2);
          if (left && !right) this.panFullMapCols(-colSpeed * dt);
          else if (right && !left) this.panFullMapCols(colSpeed * dt);
        }
        return;
      }

      const stats = this.getStats();
      const depthM = this.getDepthMeters();
      if (depthM > this.state.maxDepthM) {
        this.state.maxDepthM = depthM;
        this.markSaveDirty();
        this.checkMissions();
        if (Math.floor(depthM / 100) > Math.floor(this.lastAchCheckDepth / 100)) {
          this.lastAchCheckDepth = depthM;
          this.checkAchievements(false);
        }
      }

      // Ambient heat deep underground (peaks near 5,000m Core, cools toward both surfaces)
      const coreDepthM = getCoreDepthMeters(depthM);
      if (coreDepthM > stats.safeDepth) {
        const excess = (coreDepthM - stats.safeDepth) / 140;
        this.state.heat = Math.min(100, this.state.heat + (6 + excess * 10) * dt);
        this.markSaveDirty();
        if (this.state.heat >= 99) {
          this.damageHull((4 + excess * 5) * dt, "OVERHEATED IN MAGMA DEPTHS");
          if (this.paused) return;
        }
      } else if (this.state.heat > 0) {
        this.state.heat = Math.max(0, this.state.heat - 24 * dt);
        this.markSaveDirty();
      }

      if (this.player.deniedCooldown > 0) {
        this.player.deniedCooldown = Math.max(0, this.player.deniedCooldown - dt);
      }

      let isDrillingNow = false;
      let isDrivingFast = false;

      // Advance strict grid-snapped step or start next step cleanly
      let budget = dt;
      let safety = 0;
      while (budget > 0.0001 && safety < 4) {
        safety++;
        if (!this.player.step) {
          const dir = this.getDesiredDirection();
          if (!dir) {
            this.clearDigHold();
            this.clearPathState();
            break;
          }
          if (!this.tryStartStep(dir, budget)) {
            break;
          }
        }

        const stp = this.player.step;
        if (stp.isDig) isDrillingNow = true;
        else if (stp.targetRow >= 0 || this.player.row >= 0) isDrivingFast = true;

        const stepDelta = budget / stp.duration;
        const usedDelta = Math.min(1 - stp.progress, stepDelta);
        stp.progress += usedDelta;
        budget -= usedDelta * stp.duration;

        if (stp.fuelCost > 0) {
          this.state.fuel = Math.max(0, this.state.fuel - stp.fuelCost * usedDelta);
          this.markSaveDirty();
          if (stp.isDig && stp.progress < 0.9999 && this.state.fuel <= 0.0001) {
            this.cancelCurrentDig(null);
            sound.playDenied();
            this.toast("Out of Fuel!", "Digging aborted — out of fuel!", "warn");
            break;
          }
        }

        this.player.x = stp.startX + (stp.endX - stp.startX) * stp.progress;
        this.player.y = stp.startY + (stp.endY - stp.startY) * stp.progress;
        this.player.treadPhase += usedDelta * 6;

        if (stp.isDig && Math.random() < 0.45) {
          const st = getStratumForRow(stp.targetRow);
          this.spawnParticles(
            (stp.targetCol + 0.5) * TILE_SIZE,
            (stp.targetRow + 0.5) * TILE_SIZE,
            st.speck,
            2,
            80
          );
        }

        if (stp.progress >= 0.9999) {
          this.player.col = stp.targetCol;
          this.player.row = stp.targetRow;
          this.player.x = stp.endX;
          this.player.y = stp.endY;
          this.player.step = null;
          if (stp.isDig) {
            this.player.pathDir = stp.dir;
            this.player.clearedOnPath = true;
          }
          this.markSaveDirty();

          if (stp.isDig) {
            this.collectSquareContents(stp.targetCol, stp.targetRow, false);
            if (this.paused) return;
          }
          this.discoverTeleportAt(stp.targetCol, stp.targetRow);
        } else {
          break;
        }
      }

      // One-time proximity alert when within 5 blocks of the 5x5 Planet Core
      if (!this.state.coreProximityWarned && !this.state.planetCoreBroken && this.player.row >= 0) {
        const dxCore = Math.max(0, Math.abs(this.player.col - CORE_CENTER.col) - 2);
        const dyCore = Math.max(0, Math.abs(this.player.row - CORE_CENTER.row) - 2);
        if (Math.max(dxCore, dyCore) <= 5) {
          this.state.coreProximityWarned = true;
          sound.playBraceClick();
          this.spawnFloatText(this.player.x, this.player.y - 36, "⚠️ CORE AHEAD — HEAVY FUEL!", "#fde047");
          this.toast(
            "⚠️ PLANET CORE NEARBY!",
            "Core blocks are extremely tough (13s / 26s / 66s) and drain a lot of fuel! Press any other direction anytime to stop breaking.",
            "warn",
            6500
          );
          this.markSaveDirty();
          this.saveNow(true);
        }
      }

      // Surface Building & Underground Teleport Gate proximity detection
      let foundBuilding = null;
      if (this.player.row === -1 && !this.player.step) {
        const rigCol = this.player.col + 0.5;
        for (let i = 0; i < SURFACE_BUILDINGS.length; i++) {
          const b = SURFACE_BUILDINGS[i];
          if (rigCol >= b.colStart && rigCol <= b.colEnd + 1) {
            foundBuilding = b;
            break;
          }
        }
      } else if (this.player.row >= 0 && !this.player.step && this.world.getType(this.player.col, this.player.row) === TILE.TELEPORT) {
        const gate = this.world.getTeleportBySub(this.world.getSub(this.player.col, this.player.row));
        if (gate) {
          foundBuilding = {
            id: "teleport",
            gateId: gate.id,
            label: gate.name.toUpperCase(),
            subtitle: "Teleport Network",
            color: "#e879f9",
          };
        }
      }
      if (foundBuilding?.id !== this.player.nearBuilding?.id || foundBuilding?.gateId !== this.player.nearBuilding?.gateId) {
        this.player.nearBuilding = foundBuilding;
        if (this.onBuildingPrompt) this.onBuildingPrompt(foundBuilding);
      }

      // Fuel return warning & stranded death check
      const estReturn = this.getEstimatedReturnFuel();
      const hasFuel = this.state.fuel > 0.001;
      const onAnySurface = this.player.row === -1 || this.player.row === GRID_ROWS - 1;
      const isLowFuel = !onAnySurface && this.state.fuel <= Math.max(estReturn, stats.maxFuel * 0.22);
      if (isLowFuel && hasFuel) {
        sound.playLowFuelBeep(this.time);
      }

      if (!hasFuel && !onAnySurface && !this.player.step) {
        this.player.fuelOutTimer += dt;
        if (this.player.fuelOutTimer >= 0.95) {
          this.triggerDeath("OUT OF FUEL UNDERGROUND");
          return;
        }
      } else {
        this.player.fuelOutTimer = 0;
      }

      // Free emergency surface fuel if stranded broke at surface
      if (this.player.row === -1 && this.state.fuel < 1.5 && this.state.money < 3) {
        this.state.fuel = 8;
        this.toast("Emergency Fuel", "Base crew topped up 8 L free fuel!", "info");
      }

      sound.setDepthMood(coreDepthM);
      sound.setLoops(isDrillingNow, isDrivingFast, stats.drillSpeed);

      // Smooth Camera Follow snapped to pixel grid
      const targetCamX = this.player.x - this.canvas.width * 0.5;
      const targetCamY = this.player.y - this.canvas.height * 0.52;
      const worldW = GRID_COLS * TILE_SIZE;
      const worldH = GRID_ROWS * TILE_SIZE + 320;
      const maxCamX = Math.max(0, worldW - this.canvas.width);
      const maxCamY = Math.max(0, worldH - this.canvas.height);

      this.camX += (Math.max(0, Math.min(maxCamX, targetCamX)) - this.camX) * Math.min(1, dt * 10);
      this.camY += (Math.max(-320, Math.min(maxCamY, targetCamY)) - this.camY) * Math.min(1, dt * 10);
      this.revealCurrentVision();

      // Every-1-second automatic localStorage save (only when state dirty; backup every 10s)
      if (this.saveDirty && this.time - this.lastSaveAt >= 1.0) {
        this.lastSaveAt = this.time;
        this.saveNow(false);
      }

      if (this.time - this.lastHudNotifyAt >= 0.08) {
        this.lastHudNotifyAt = this.time;
        this.notifyUI("frame");
      }
    }

    // =========================================================================
    // 2D RETRO PIXEL-ART RENDERER
    // =========================================================================
    render() {
      const ctx = this.ctx;
      ctx.imageSmoothingEnabled = false;

      const W = this.canvas.width;
      const H = this.canvas.height;
      const sx = this.shakeTimer > 0 ? Math.round(((Math.random() - 0.5) * this.shakeMag * 2) / P) * P : 0;
      const sy = this.shakeTimer > 0 ? Math.round(((Math.random() - 0.5) * this.shakeMag * 2) / P) * P : 0;
      const cx = Math.round((this.camX + sx) / P) * P;
      const cy = Math.round((this.camY + sy) / P) * P;

      // 1. Stepped 2D Pixel Sky Backdrop (full opaque base fill since ctx has alpha:false)
      if (cy < 48) {
        const skyFillH = Math.min(H, Math.max(0, -cy) + 2);
        if (skyFillH > 0) {
          ctx.fillStyle = "#1e3a8a";
          ctx.fillRect(0, 0, W, skyFillH);
        }
        for (let i = 0; i < SKY_BANDS.length; i++) {
          const b = SKY_BANDS[i];
          const syTop = b.yTop - cy;
          const syBot = b.yBot - cy;
          if (syBot > 0 && syTop < H) {
            ctx.fillStyle = b.col;
            ctx.fillRect(0, syTop, W, syBot - syTop + 2);
          }
        }

        // Stepped pixel mesas along horizon
        ctx.fillStyle = "#b45309";
        const horizonY = -cy;
        for (let x = 0; x < W; x += 24) {
          const wx = Math.floor((x + cx * 0.25) / 24);
          const steps = 2 + Math.abs(Math.floor(Math.sin(wx * 0.45) * 3 + Math.cos(wx * 1.1) * 2));
          const mh = steps * 12;
          ctx.fillRect(x, horizonY - mh, 24, mh);
        }

        // Blocky Pixel Clouds
        for (let i = 0; i < this.clouds.length; i++) {
          const cl = this.clouds[i];
          const px = Math.round((cl.x - cx * 0.6) / P) * P;
          const py = Math.round((cl.y - cy) / P) * P;
          if (py > -40 && py < H) {
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(px + 12, py, cl.w - 24, P * 3);
            ctx.fillRect(px, py + P * 3, cl.w, P * 4);
            ctx.fillStyle = "#cbd5e1";
            ctx.fillRect(px + 6, py + P * 7, cl.w - 12, P * 2);
          }
        }
      }

      // 1B. Reversed Antipode Sky Backdrop below row 1998 (10,000m, NO buildings)
      const antipodeFloorY = (GRID_ROWS - 1) * TILE_SIZE;
      if (cy + H > antipodeFloorY) {
        const revStart = Math.max(0, antipodeFloorY - cy);
        if (H > revStart) {
          ctx.fillStyle = "#1e3a8a";
          ctx.fillRect(0, revStart, W, H - revStart);
        }
        for (let i = 0; i < REV_SKY_BANDS.length; i++) {
          const b = REV_SKY_BANDS[i];
          const syTop = antipodeFloorY + b.offset - cy;
          const syBot = syTop + b.h;
          if (syBot > 0 && syTop < H) {
            ctx.fillStyle = b.col;
            ctx.fillRect(0, syTop, W, b.h + 2);
          }
        }
        // Reversed Blocky Pixel Clouds drifting below 10,000m surface
        for (let i = 0; i < this.clouds.length; i++) {
          const cl = this.clouds[i];
          const px = Math.round((cl.x - cx * 0.6) / P) * P;
          const py = Math.round((antipodeFloorY - cl.y - cy - 10) / P) * P;
          if (py > -40 && py < H) {
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(px + 12, py, cl.w - 24, P * 3);
            ctx.fillRect(px, py + P * 3, cl.w, P * 4);
            ctx.fillStyle = "#cbd5e1";
            ctx.fillRect(px + 6, py + P * 7, cl.w - 12, P * 2);
          }
        }
      }

      const rockTopScreen = Math.max(0, -cy);
      const rockBotScreen = Math.min(H, antipodeFloorY - cy);
      if (rockBotScreen > rockTopScreen) {
        ctx.fillStyle = "#090a0f";
        ctx.fillRect(0, rockTopScreen, W, rockBotScreen - rockTopScreen);
      }

      ctx.save();
      ctx.translate(-cx, -cy);

      // 2. Visible 16x16 Pixel Tiles scaled 3x -> 48x48 from single sprite atlas
      const c0 = Math.max(0, Math.floor(cx / TILE_SIZE));
      const c1 = Math.min(GRID_COLS - 1, Math.ceil((cx + W) / TILE_SIZE));
      const r0 = Math.max(0, Math.floor(cy / TILE_SIZE));
      const r1 = Math.min(GRID_ROWS - 1, Math.ceil((cy + H) / TILE_SIZE));
      const curDrillLv = this.state.upgrades.drill || 0;

      for (let r = r0; r <= r1; r++) {
        const py = r * TILE_SIZE;
        for (let c = c0; c <= c1; c++) {
          const px = c * TILE_SIZE;
          this.world.drawTile(ctx, c, r, px, py, TILE_SIZE);

          // Draw steel bridge track line across top surface over dug row-0 shafts
          if (r === 0 && this.world.getType(c, 0) === TILE.EMPTY) {
            ctx.fillStyle = "#94a3b8";
            ctx.fillRect(px, 0, TILE_SIZE, P);
            ctx.fillStyle = "#334155";
            ctx.fillRect(px, P, TILE_SIZE, P);
          }

          // Pixel sparkle "+" on precious ores & lock badge on minerals above current Drill Lv
          const t = this.world.getType(c, r);
          if (t === TILE.TELEPORT) {
            const pulse = Math.floor(this.time * 4) % 2 === 0;
            ctx.strokeStyle = pulse ? "#22d3ee" : "#e879f9";
            ctx.lineWidth = P;
            ctx.strokeRect(px + P, py + P, TILE_SIZE - P * 2, TILE_SIZE - P * 2);
          } else if (t === TILE.CORE) {
            const sub = this.world.getSub(c, r);
            const pulse = Math.floor(this.time * 6 + c + r) % 2 === 0;
            if (pulse) {
              ctx.strokeStyle = sub === 3 ? "#ffffff" : sub === 2 ? "#ffedd5" : "#fef9c3";
              ctx.lineWidth = P;
              ctx.strokeRect(px + P * 0.5, py + P * 0.5, TILE_SIZE - P, TILE_SIZE - P);
            }
          } else if (t === TILE.MINERAL || t === TILE.RELIC) {
            const sub = this.world.getSub(c, r);
            const min = t === TILE.MINERAL ? getMineralByIndex(sub) : null;
            const phase = (c * 17 + r * 29) * 0.6 + this.time * 6.0;
            if (Math.sin(phase) > 0.25) {
              ctx.fillStyle = min ? (sub >= 13 ? min.shineColor : "#ffffff") : "#fef08a";
              const gx = px + P * (3 + ((c * 3) % 9));
              const gy = py + P * (3 + ((r * 5) % 9));
              ctx.fillRect(gx - P, gy, P * 3, P);
              ctx.fillRect(gx, gy - P, P, P * 3);
            }
            if (min) {
              if (sub >= 19 && Math.floor(this.time * 4 + c + r) % 2 === 0) {
                ctx.strokeStyle = min.shineColor;
                ctx.lineWidth = P;
                ctx.strokeRect(px + P, py + P, TILE_SIZE - P * 2, TILE_SIZE - P * 2);
              }
              if (min.minDrillLv > curDrillLv) {
                ctx.fillStyle = "#090a0f";
                ctx.fillRect(px + TILE_SIZE - P * 4, py + TILE_SIZE - P * 4, P * 3, P * 3);
                ctx.fillStyle = "#ef4444";
                ctx.fillRect(px + TILE_SIZE - P * 3, py + TILE_SIZE - P * 3, P, P);
              }
            }
          }
        }
      }

      // 3. Pixel 4-Stage Break Cracks during drill step (or 0.3s anti-mistake brace bar)
      if (this.player.step && this.player.step.isDig) {
        const dg = this.player.step;
        const px = dg.targetCol * TILE_SIZE;
        const py = dg.targetRow * TILE_SIZE;
        const stg = dg.progress;
        ctx.fillStyle = "#090a0f";
        ctx.fillRect(px + P * 7, py + P * 7, P * 2, P * 2);
        if (stg > 0.2) {
          ctx.fillRect(px + P * 5, py + P * 5, P * 2, P * 2);
          ctx.fillRect(px + P * 9, py + P * 9, P * 2, P * 2);
        }
        if (stg > 0.5) {
          ctx.fillRect(px + P * 9, py + P * 4, P * 2, P * 3);
          ctx.fillRect(px + P * 4, py + P * 9, P * 3, P * 2);
        }
        if (stg > 0.75) {
          ctx.fillRect(px + P * 3, py + P * 3, P * 2, P * 2);
          ctx.fillRect(px + P * 11, py + P * 11, P * 2, P * 2);
        }
      } else if (!this.player.step && this.player.digHoldTimer > 0.01 && this.player.digHoldTargetCol >= 0) {
        const bx = this.player.digHoldTargetCol * TILE_SIZE + P * 2;
        const by = this.player.digHoldTargetRow * TILE_SIZE + P * 2;
        const bw = TILE_SIZE - P * 4;
        const frac = Math.min(1, this.player.digHoldTimer / 0.3);
        ctx.fillStyle = "#090a0f";
        ctx.fillRect(bx, by, bw, P * 2);
        ctx.fillStyle = "#facc15";
        ctx.fillRect(bx + P * 0.5, by + P * 0.5, Math.max(P, Math.round((bw - P) * frac)), P);
      }

      // 4. Pixel Surface Buildings
      if (cy < 48) {
        this.drawSurfaceBuildings(ctx);
      }

      // 5. Pixel Mining Rig (zero jet flames!)
      this.drawRig(ctx);

      // 6. Square Pixel Particles & Text
      for (let i = 0; i < this.particles.length; i++) {
        const pt = this.particles[i];
        ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
        ctx.fillStyle = pt.color;
        ctx.fillRect(Math.round(pt.x / P) * P, Math.round(pt.y / P) * P, pt.size, pt.size);
      }
      ctx.globalAlpha = 1;

      ctx.font = 'bold 14px "Courier New", monospace';
      ctx.textAlign = "center";
      for (let i = 0; i < this.floatingTexts.length; i++) {
        const f = this.floatingTexts[i];
        ctx.globalAlpha = Math.min(1, f.life * 1.4);
        ctx.fillStyle = "#000000";
        ctx.fillText(f.text, Math.round(f.x) + 2, Math.round(f.y) + 2);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, Math.round(f.x), Math.round(f.y));
      }
      ctx.globalAlpha = 1;

      ctx.restore();

      const stats = this.getStats();

      // 7. Underground stepped pixel fog-of-depth border vignette
      if (this.player.row >= 2) {
        const dim = Math.min(0.45, this.player.row * 0.015);
        ctx.fillStyle = `rgba(2, 4, 12, ${dim.toFixed(2)})`;
        // Frame outer edges with pixel darkness bands leaving crisp center clear
        ctx.fillRect(0, 0, W, 56);
        ctx.fillRect(0, H - 56, W, 56);
        ctx.fillRect(0, 56, 48, H - 112);
        ctx.fillRect(W - 48, 56, 48, H - 112);
      }

      if (this.player.teleportFlash > 0) {
        ctx.fillStyle = `rgba(125,211,252,${(this.player.teleportFlash * 0.9).toFixed(2)})`;
        ctx.fillRect(0, 0, W, H);
      }

      // 8. 3-Mode Map Renderer (Small 1:1 Corner Map -> Medium 1:1 Corner Map -> Full-Screen Scrollable Map)
      if (this.mapMode === 2) {
        this.drawFullScreenMap(ctx, W, H, cx, cy, stats);
      } else if (this.mapMode === 1 || stats.tpScanLevel > 0) {
        this.drawCornerMinimap(ctx, W, H, cx, cy, stats);
      } else {
        if (this._minimapCanvas) {
          this._minimapCanvas = null;
          this._minimapCtx = null;
          this._minimapImg = null;
          this._minimapKey = "";
        }
      }
    }

    drawSurfaceBuildings(ctx) {
      // Pixel Signpost at Main Shaft (col 20)
      const sx = Math.round(20.5 * TILE_SIZE / P) * P;
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(sx - P, -P * 14, P * 2, P * 14);
      ctx.fillStyle = "#09090b";
      ctx.fillRect(sx - P * 24, -P * 23, P * 48, P * 10);
      ctx.fillStyle = "#facc15";
      ctx.fillRect(sx - P * 23, -P * 22, P * 46, P * 8);
      ctx.fillStyle = "#09090b";
      ctx.font = 'bold 12px "Courier New", monospace';
      ctx.textAlign = "center";
      ctx.fillText("PRESS [S] TO DIG", sx, -P * 16.5);

      for (let i = 0; i < SURFACE_BUILDINGS.length; i++) {
        const b = SURFACE_BUILDINGS[i];
        const x = b.colStart * TILE_SIZE;
        const w = (b.colEnd - b.colStart + 1) * TILE_SIZE;
        const h = b.id === "hq" ? P * 42 : P * 34;
        const y = -h;
        const isNear = this.player.nearBuilding?.id === b.id;

        if (isNear) {
          ctx.fillStyle = b.color;
          ctx.fillRect(x - P, y - P, w + P * 2, h + P);
        }

        // Outer black pixel border + main building wall
        ctx.fillStyle = "#09090b";
        ctx.fillRect(x + P * 2, y + P * 7, w - P * 4, h - P * 7);
        ctx.fillStyle = "#334155";
        ctx.fillRect(x + P * 3, y + P * 8, w - P * 6, h - P * 8);

        // Stepped Pixel Roof
        ctx.fillStyle = "#09090b";
        ctx.fillRect(x, y + P * 5, w, P * 4);
        ctx.fillRect(x + P * 3, y + P * 2, w - P * 6, P * 4);
        ctx.fillStyle = b.roof;
        ctx.fillRect(x + P, y + P * 6, w - P * 2, P * 2);
        ctx.fillRect(x + P * 4, y + P * 3, w - P * 8, P * 3);

        // Bright Pixel Sign
        ctx.fillStyle = "#09090b";
        ctx.fillRect(x + P * 4, y + P * 10, w - P * 8, P * 8);
        ctx.fillStyle = b.color;
        ctx.fillRect(x + P * 5, y + P * 11, w - P * 10, P * 6);
        ctx.fillStyle = "#09090b";
        ctx.font = 'bold 12px "Courier New", monospace';
        ctx.textAlign = "center";
        ctx.fillText(b.short, x + w * 0.5, y + P * 15.2);

        // Garage door
        const dx = Math.round((x + w * 0.5 - P * 8) / P) * P;
        ctx.fillStyle = "#09090b";
        ctx.fillRect(dx, -P * 15, P * 16, P * 15);
        ctx.fillStyle = "#1e293b";
        ctx.fillRect(dx + P, -P * 14, P * 14, P * 14);
        // Horizontal pixel shutter lines
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(dx + P, -P * 10, P * 14, P);
        ctx.fillRect(dx + P, -P * 6, P * 14, P);

        if (b.id === "fuel") {
          ctx.fillStyle = "#f97316";
          ctx.fillRect(x + P * 6, -P * 13, P * 5, P * 13);
          ctx.fillStyle = "#fde047";
          ctx.fillRect(x + P * 7, -P * 11, P * 3, P * 3);
        } else if (b.id === "sell") {
          ctx.fillStyle = "#475569";
          ctx.fillRect(x + w - P * 11, y - P * 8, P * 5, P * 11);
          const puffStep = Math.floor((this.time * 8) % 10);
          ctx.fillStyle = puffStep % 2 === 0 ? "#e2e8f0" : "#cbd5e1";
          ctx.fillRect(x + w - P * 10, y - P * (11 + puffStep), P * 3, P * 3);
        } else if (b.id === "hq") {
          ctx.fillStyle = "#cbd5e1";
          ctx.fillRect(x + w * 0.5 - P * 0.5, y - P * 8, P, P * 10);
          ctx.fillStyle = Math.floor(this.time * 3) % 2 === 0 ? "#ef4444" : "#7f1d1d";
          ctx.fillRect(x + w * 0.5 - P, y - P * 10, P * 2, P * 2);
        } else if (b.id === "teleport") {
          const pulse = Math.floor(this.time * 5) % 2 === 0;
          ctx.fillStyle = pulse ? "#e879f9" : "#a855f7";
          ctx.fillRect(dx + P * 2, -P * 13, P * 12, P * 13);
          ctx.fillStyle = pulse ? "#22d3ee" : "#38bdf8";
          ctx.fillRect(dx + P * 4, -P * 11, P * 8, P * 10);
          ctx.fillStyle = "#ecfeff";
          ctx.fillRect(dx + P * 6, -P * 8, P * 4, P * 5);
          ctx.fillStyle = pulse ? "#22d3ee" : "#e879f9";
          ctx.fillRect(x + w * 0.5 - P, y - P * 4, P * 2, P * 4);
        }
      }
    }

    drawRig(ctx) {
      const p = this.player;
      const u = this.state.upgrades;
      const drillFam = getUpgradeFamily("drill", u.drill);
      const fuelFam = getUpgradeFamily("fuel", u.fuel);
      const cargoFam = getUpgradeFamily("cargo", u.cargo);
      const engineFam = getUpgradeFamily("engine", u.engine);
      const hullFam = getUpgradeFamily("hull", u.hull);

      const rx = Math.round((p.x - 8 * P) / P) * P;
      const ry = Math.round((p.y - 16 * P) / P) * P;
      const shakeX = p.step && p.step.isDig && Math.floor(this.time * 30) % 2 === 0 ? P : 0;

      ctx.save();
      ctx.translate(rx + shakeX, ry);

      // 1. Drive Engine Treads (vertical bars match Drive Engine upgrade family color)
      ctx.fillStyle = "#09090b";
      ctx.fillRect(P * 2, P * 12, P * 12, P * 4);
      ctx.fillStyle = engineFam.windowColor;
      ctx.fillRect(P * 3, P * 13, P * 10, P * 2);
      const tOff = Math.floor(p.treadPhase) % 2;
      ctx.fillStyle = engineFam.color;
      ctx.fillRect(P * (3 + tOff), P * 13, P, P * 2);
      ctx.fillRect(P * (7 + tOff), P * 13, P, P * 2);
      ctx.fillRect(P * (11 + tOff), P * 13, P, P * 2);

      // 2. Fuel Tank Canister on back (matches Fuel Tank upgrade family color)
      const bx = p.facing > 0 ? P * 2 : P * 11;
      ctx.fillStyle = "#09090b";
      ctx.fillRect(bx, P * 5, P * 3, P * 7);
      ctx.fillStyle = fuelFam.color;
      ctx.fillRect(bx + (p.facing > 0 ? 0 : P), P * 6, P * 2, P * 5);

      // 3. Armored Hull Cab (body matches Hull upgrade family color)
      ctx.fillStyle = "#09090b";
      ctx.fillRect(P * 4, P * 4, P * 8, P * 8);
      ctx.fillStyle = hullFam.color;
      ctx.fillRect(P * 5, P * 5, P * 6, P * 6);

      // 4. Pixel Cockpit Window (always darker windowColor matching Hull upgrade family)
      const wx = p.facing > 0 ? P * 8 : P * 5;
      ctx.fillStyle = hullFam.windowColor;
      ctx.fillRect(wx, P * 6, P * 3, P * 3);
      ctx.fillStyle = hullFam.shineColor;
      ctx.fillRect(wx, P * 6, P, P);

      // 5. Roof Cargo Bay Indicator Pixel (matches Cargo Bay upgrade family color)
      ctx.fillStyle = "#09090b";
      ctx.fillRect(P * 7, P * 2, P * 2, P * 2);
      ctx.fillStyle = cargoFam.color;
      ctx.fillRect(p.facing > 0 ? P * 8 : P * 7, P * 2, P, P);

      // 6. Directional Pixel Drill Cone (matches Drill Bit upgrade family color)
      const dCol = drillFam.color;
      const spinBit = p.step && p.step.isDig && Math.floor(this.time * 24) % 2 === 0;
      const spinCol = drillFam.id === "planetary" ? "#bae6fd" : "#ffffff";
      const dir = p.step ? p.step.dir : p.aimDir;

      if (dir === "down") {
        ctx.fillStyle = "#09090b";
        ctx.fillRect(P * 6, P * 12, P * 4, P * 2);
        ctx.fillRect(P * 7, P * 14, P * 2, P * 2);
        ctx.fillStyle = dCol;
        ctx.fillRect(P * 6.5, P * 12, P * 3, P);
        ctx.fillRect(P * 7, P * 13, P * 2, P * 2);
        if (spinBit) {
          ctx.fillStyle = spinCol;
          ctx.fillRect(P * 7, P * 13, P, P);
        }
      } else if (dir === "up") {
        ctx.fillStyle = "#09090b";
        ctx.fillRect(P * 6, P * 2, P * 4, P * 2);
        ctx.fillRect(P * 7, 0, P * 2, P * 2);
        ctx.fillStyle = dCol;
        ctx.fillRect(P * 6.5, P * 3, P * 3, P);
        ctx.fillRect(P * 7, P, P * 2, P * 2);
        if (spinBit) {
          ctx.fillStyle = spinCol;
          ctx.fillRect(P * 7, P * 2, P, P);
        }
      } else if (dir === "left" || p.facing < 0) {
        ctx.fillStyle = "#09090b";
        ctx.fillRect(P * 2, P * 7, P * 2, P * 4);
        ctx.fillRect(0, P * 8, P * 2, P * 2);
        ctx.fillStyle = dCol;
        ctx.fillRect(P * 2, P * 8, P * 2, P * 2);
        ctx.fillRect(P, P * 8.5, P, P);
        if (spinBit) {
          ctx.fillStyle = spinCol;
          ctx.fillRect(P * 2, P * 8, P, P);
        }
      } else {
        ctx.fillStyle = "#09090b";
        ctx.fillRect(P * 12, P * 7, P * 2, P * 4);
        ctx.fillRect(P * 14, P * 8, P * 2, P * 2);
        ctx.fillStyle = dCol;
        ctx.fillRect(P * 12, P * 8, P * 2, P * 2);
        ctx.fillRect(P * 14, P * 8.5, P, P);
        if (spinBit) {
          ctx.fillStyle = spinCol;
          ctx.fillRect(P * 13, P * 8, P, P);
        }
      }

      ctx.restore();
    }

    renderMapTerrainCanvas(prefix, startC, endC, startR, endR) {
      const visCols = Math.max(1, endC - startC + 1);
      const visRows = Math.max(1, endR - startR + 1);
      const keyProp = `_${prefix}Key`;
      const cvsProp = `_${prefix}Canvas`;
      const ctxProp = `_${prefix}Ctx`;
      const imgProp = `_${prefix}Img`;
      const mKey = `${startC}|${endC}|${startR}|${endR}|${this.world.version}`;
      if (this[keyProp] === mKey && this[cvsProp]) {
        return this[cvsProp];
      }

      if (!this[cvsProp]) {
        this[cvsProp] = document.createElement("canvas");
        this[ctxProp] = this[cvsProp].getContext("2d");
      }
      const cvs = this[cvsProp];
      const mCtx = this[ctxProp];
      if (cvs.width !== visCols || cvs.height !== visRows) {
        cvs.width = visCols;
        cvs.height = visRows;
        this[imgProp] = mCtx.createImageData(visCols, visRows);
      }

      const data = this[imgProp].data;
      const tileType = this.world.tileType;
      const tileSub = this.world.tileSub;
      for (let ry = 0; ry < visRows; ry++) {
        const r = startR + ry;
        if (r < 0) {
          let sr = 30, sg = 58, sb = 138;
          if (r === -1) { sr = 147; sg = 197; sb = 253; }
          else if (r >= -3) { sr = 59; sg = 130; sb = 246; }
          else if (r === -4) { sr = 37; sg = 99; sb = 235; }
          for (let cx = 0; cx < visCols; cx++) {
            const out = (ry * visCols + cx) * 4;
            data[out] = sr;
            data[out + 1] = sg;
            data[out + 2] = sb;
            data[out + 3] = 255;
          }
          continue;
        }
        if (r >= GRID_ROWS) {
          const off = r - GRID_ROWS;
          let sr = 30, sg = 58, sb = 138;
          if (off === 0) { sr = 147; sg = 197; sb = 253; }
          else if (off === 1) { sr = 59; sg = 130; sb = 246; }
          else if (off === 2) { sr = 37; sg = 99; sb = 235; }
          for (let cx = 0; cx < visCols; cx++) {
            const out = (ry * visCols + cx) * 4;
            data[out] = sr;
            data[out + 1] = sg;
            data[out + 2] = sb;
            data[out + 3] = 255;
          }
          continue;
        }

        const rowOff = r * GRID_COLS;
        const sRgb = STRATUM_MAP_RGB[getStratumIndexForRow(r)] || [75, 56, 42];
        for (let cx = 0; cx < visCols; cx++) {
          const c = startC + cx;
          let cr = 4, cg = 6, cb = 13;
          if (this.world.isExplored(c, r)) {
            const idx = rowOff + c;
            const t = tileType[idx];
            if (t === TILE.EMPTY) {
              cr = 8; cg = 12; cb = 22;
            } else if (t === TILE.CORE) {
              const sub = tileSub[idx];
              if (sub === 3) { cr = 255; cg = 0; cb = 30; }
              else if (sub === 2) { cr = 255; cg = 94; cb = 0; }
              else { cr = 255; cg = 255; cb = 0; }
            } else if (t === TILE.MINERAL) {
              const rgb = MINERAL_RGB[tileSub[idx]] || MINERAL_RGB[0];
              cr = rgb[0]; cg = rgb[1]; cb = rgb[2];
            } else if (t === TILE.TELEPORT) {
              cr = 232; cg = 121; cb = 249;
            } else if (t === TILE.RELIC) {
              cr = 253; cg = 224; cb = 71;
            } else if (t === TILE.LAVA) {
              cr = 115; cg = 22; cb = 22;
            } else if (t === TILE.GAS) {
              cr = 48; cg = 72; cb = 16;
            } else if (t === TILE.BOULDER) {
              cr = 100; cg = 116; cb = 139;
            } else if (t === TILE.CONCRETE) {
              cr = 110; cg = 120; cb = 135;
            } else if (t === TILE.BEDROCK) {
              cr = 30; cg = 35; cb = 48;
            } else {
              cr = sRgb[0]; cg = sRgb[1]; cb = sRgb[2];
            }
          }
          const out = (ry * visCols + cx) * 4;
          data[out] = cr;
          data[out + 1] = cg;
          data[out + 2] = cb;
          data[out + 3] = 255;
        }
      }
      mCtx.putImageData(this[imgProp], 0, 0);
      this[keyProp] = mKey;
      if (prefix === "minimap") this._minimapRebuilds++;
      return cvs;
    }

    drawMapOresAndHazardsOverlay(ctx, gridX, gridY, startC, endC, startR, endR, cellPx) {
      const r0 = Math.max(0, startR);
      const r1 = Math.min(GRID_ROWS - 1, endR);
      if (r0 > r1) return;
      const tileType = this.world.tileType;
      const tileSub = this.world.tileSub;
      const tNow = this.time * 5.2;

      for (let r = r0; r <= r1; r++) {
        const rowOff = r * GRID_COLS;
        const ty = gridY + (r - startR) * cellPx;
        for (let c = startC; c <= endC; c++) {
          if (!this.world.isExplored(c, r)) continue;
          const idx = rowOff + c;
          const t = tileType[idx];
          if (t === TILE.MINERAL || t === TILE.RELIC) {
            const wave = Math.sin(tNow + c * 1.37 + r * 2.11);
            if (wave > 0.15) {
              const tx = gridX + (c - startC) * cellPx;
              const sub = tileSub[idx];
              const min = t === TILE.MINERAL ? getMineralByIndex(sub) : null;
              let flickCol = "#ffffff";
              if (wave <= 0.65) {
                if (t === TILE.RELIC) flickCol = "#f97316";
                else if (sub === 1) flickCol = "#cbd5e1";
                else if (sub === 3 || sub === 4) flickCol = "#fde047";
                else if (sub === 5 || sub === 19) flickCol = "#38bdf8";
                else if (sub === 20) flickCol = "#22d3ee";
                else flickCol = min ? min.shineColor : "#ffffff";
              }
              ctx.fillStyle = flickCol;
              ctx.fillRect(tx, ty, cellPx, cellPx);
            }
          } else if (t === TILE.LAVA || t === TILE.GAS) {
            const tx = gridX + (c - startC) * cellPx;
            if (cellPx >= 7) {
              const pad = Math.max(1, Math.floor(cellPx * 0.15));
              const inner = Math.max(3, cellPx - pad * 2);
              const px = Math.round(tx + pad);
              const py = Math.round(ty + pad);
              ctx.strokeStyle = t === TILE.LAVA ? "#f97316" : "#a3e635";
              ctx.lineWidth = 1;
              ctx.strokeRect(px + 0.5, py + 0.5, inner - 1, inner - 1);
              ctx.fillStyle = "#090a0f";
              const xSteps = Math.max(3, inner - 2);
              for (let s = 0; s < xSteps; s++) {
                ctx.fillRect(px + 1 + s, py + 1 + s, 1, 1);
                ctx.fillRect(px + inner - 2 - s, py + 1 + s, 1, 1);
              }
            } else if (cellPx >= 4) {
              const cx = Math.floor(tx + cellPx * 0.5);
              const cy = Math.floor(ty + cellPx * 0.5);
              ctx.fillStyle = "#090a0f";
              ctx.fillRect(cx - (cellPx >= 5 ? 1 : 0), cy - (cellPx >= 5 ? 1 : 0), cellPx >= 5 ? 2 : 1, cellPx >= 5 ? 2 : 1);
            }
          }
        }
      }
    }

    drawMapSurfaceOverlay(ctx, gridX, gridY, startC, endC, startR, endR, cellPx, showLabels) {
      const gridW = (endC - startC + 1) * cellPx;
      const gridH = (endR - startR + 1) * cellPx;
      const toX = (c) => gridX + (c - startC) * cellPx;
      const toY = (r) => gridY + (r - startR) * cellPx;

      ctx.save();
      ctx.beginPath();
      ctx.rect(gridX, gridY, gridW, gridH);
      ctx.clip();

      // Top Surface Horizon, Sky Clouds, Buildings, Signpost & Grass Rim (above Row 0)
      if (startR < 0 && endR >= SKY_TOP_ROW) {
        const y0 = toY(0);

        // Stepped orange pixel mesas matching real sky backdrop
        ctx.fillStyle = "#b45309";
        for (let c = startC; c <= endC; c++) {
          const steps = 1 + (Math.abs(Math.floor(Math.sin(c * 0.45) * 2 + Math.cos(c * 1.1) * 1.5)) % 3);
          const mh = Math.max(1, Math.round(cellPx * 0.32 * steps));
          ctx.fillRect(Math.round(toX(c)), Math.round(y0 - mh), Math.ceil(cellPx), mh);
        }

        // Drifting pixel clouds in top sky rows
        for (let i = 0; i < this.clouds.length; i++) {
          const cl = this.clouds[i];
          const cxTile = (cl.x / TILE_SIZE) % GRID_COLS;
          const cyTile = cl.y / TILE_SIZE;
          const cwTiles = cl.w / TILE_SIZE;
          if (cxTile + cwTiles >= startC && cxTile <= endC + 1 && cyTile >= startR - 1 && cyTile <= 0) {
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(
              Math.round(toX(cxTile)),
              Math.round(toY(cyTile)),
              Math.max(3, Math.round(cwTiles * cellPx)),
              Math.max(2, Math.round(cellPx * 0.48))
            );
          }
        }

        // 6 True-Scale Surface Buildings anchored right on Row 0 (matching real positions!)
        for (let i = 0; i < SURFACE_BUILDINGS.length; i++) {
          const b = SURFACE_BUILDINGS[i];
          if (b.colEnd < startC || b.colStart > endC) continue;
          const bx = toX(b.colStart);
          const bw = (b.colEnd - b.colStart + 1) * cellPx;
          const bh = (b.id === "hq" ? 2.6 : 2.15) * cellPx;
          const by = y0 - bh;

          // Building chassis
          ctx.fillStyle = "#09090b";
          ctx.fillRect(Math.round(bx), Math.round(by), Math.round(bw), Math.round(bh));
          ctx.fillStyle = "#334155";
          const ins = cellPx >= 5 ? 1 : 0;
          ctx.fillRect(Math.round(bx + ins), Math.round(by + cellPx * 0.42), Math.max(1, Math.round(bw - ins * 2)), Math.max(1, Math.round(bh - cellPx * 0.42)));

          // Colored Roof
          ctx.fillStyle = b.roof;
          ctx.fillRect(Math.round(bx), Math.round(by + cellPx * 0.14), Math.round(bw), Math.max(1, Math.round(cellPx * 0.34)));

          // Bright Nameplate Banner
          ctx.fillStyle = b.color;
          ctx.fillRect(Math.round(bx + ins), Math.round(by + cellPx * 0.65), Math.max(1, Math.round(bw - ins * 2)), Math.max(1, Math.round(cellPx * 0.42)));

          // Dark Garage Door / Glowing Portal Core
          const dw = Math.max(2, Math.round(bw * 0.36));
          const dh = Math.max(2, Math.round(cellPx * 0.92));
          const dx = Math.round(bx + (bw - dw) * 0.5);
          ctx.fillStyle = b.id === "teleport" ? "#22d3ee" : "#0f172a";
          ctx.fillRect(dx, Math.round(y0 - dh), dw, dh);

          // Unique Silhouettes (Fuel tank / Smelter stack / HQ Antenna)
          if (b.id === "fuel") {
            ctx.fillStyle = "#f97316";
            ctx.fillRect(Math.round(bx + cellPx * 0.3), Math.round(y0 - cellPx * 0.8), Math.max(2, Math.round(cellPx * 0.4)), Math.max(2, Math.round(cellPx * 0.8)));
          } else if (b.id === "sell") {
            ctx.fillStyle = "#64748b";
            ctx.fillRect(Math.round(bx + bw - cellPx * 0.7), Math.round(by - cellPx * 0.5), Math.max(1, Math.round(cellPx * 0.35)), Math.max(2, Math.round(cellPx * 0.6)));
          } else if (b.id === "hq") {
            ctx.fillStyle = "#ef4444";
            ctx.fillRect(Math.round(bx + bw * 0.5) - 1, Math.round(by - cellPx * 0.55), 2, Math.max(2, Math.round(cellPx * 0.55)));
          }

          if (showLabels && cellPx >= 9) {
            ctx.font = `bold ${Math.min(11, Math.max(7, Math.floor(cellPx * 0.65)))}px "Courier New", monospace`;
            ctx.textAlign = "center";
            ctx.fillStyle = "#09090b";
            ctx.fillText(b.short, bx + bw * 0.5, by + cellPx * 0.98);
          }
        }

        // Main Shaft Yellow Signpost (col 20)
        if (20 >= startC && 20 <= endC) {
          const sx = toX(20.5);
          const sw = Math.max(3, Math.round(cellPx * 1.4));
          ctx.fillStyle = "#1e293b";
          ctx.fillRect(Math.round(sx) - 1, Math.round(y0 - cellPx * 0.9), 2, Math.max(2, Math.round(cellPx * 0.9)));
          ctx.fillStyle = "#facc15";
          ctx.fillRect(Math.round(sx - sw * 0.5), Math.round(y0 - cellPx * 1.3), sw, Math.max(2, Math.round(cellPx * 0.45)));
        }

        // Row 0 surface turf / concrete pads / bridge track
        if (endR >= 0) {
          const rimH = Math.max(1, Math.round(cellPx * 0.28));
          for (let c = startC; c <= endC; c++) {
            const t = this.world.getType(c, 0);
            if (t === TILE.EMPTY) ctx.fillStyle = "#94a3b8";
            else if (t === TILE.CONCRETE) ctx.fillStyle = "#cbd5e1";
            else ctx.fillStyle = "#22c55e";
            ctx.fillRect(Math.round(toX(c)), Math.round(y0), Math.ceil(cellPx), rimH);
          }
        }
      }

      // Antipode Reversed Surface Grass & Sky (below row 1999 / 10,000m)
      if (endR >= GRID_ROWS && startR <= ANTIPODE_BOT_ROW) {
        const yBot = toY(GRID_ROWS);
        if (startR <= GRID_ROWS - 1) {
          const rimH = Math.max(1, Math.round(cellPx * 0.28));
          for (let c = startC; c <= endC; c++) {
            const t = this.world.getType(c, GRID_ROWS - 1);
            ctx.fillStyle = t === TILE.EMPTY ? "#94a3b8" : "#22c55e";
            ctx.fillRect(Math.round(toX(c)), Math.round(yBot - rimH), Math.ceil(cellPx), rimH);
          }
        }
        ctx.fillStyle = "#ffffff";
        for (let i = 0; i < this.clouds.length; i++) {
          const cl = this.clouds[i];
          const cxTile = (cl.x / TILE_SIZE) % GRID_COLS;
          const cyTile = GRID_ROWS + 1 + (i % 3) * 1.1;
          const cwTiles = cl.w / TILE_SIZE;
          if (cxTile + cwTiles >= startC && cxTile <= endC + 1 && cyTile >= startR && cyTile <= endR) {
            ctx.fillRect(
              Math.round(toX(cxTile)),
              Math.round(toY(cyTile)),
              Math.max(3, Math.round(cwTiles * cellPx)),
              Math.max(2, Math.round(cellPx * 0.45))
            );
          }
        }
      }

      ctx.restore();
    }

    drawMapClosestTeleportRay(ctx, gridX, gridY, gridW, gridH, startC, startR, cw, rh, px, py) {
      const closestTp = this.getClosestTrackedTeleport();
      if (!closestTp) return;
      const tx = gridX + (closestTp.col - startC + 0.5) * cw;
      const ty = gridY + (closestTp.row - startR + 0.5) * rh;
      const left = gridX + 2;
      const right = gridX + gridW - 2;
      const top = gridY + 2;
      const bottom = gridY + gridH - 2;

      let dotX = tx;
      let dotY = ty;
      if (tx < left || tx > right || ty < top || ty > bottom) {
        const ox = Math.max(left + 1, Math.min(right - 1, px));
        const oy = Math.max(top + 1, Math.min(bottom - 1, py));
        const rdx = tx - ox;
        const rdy = ty - oy;
        let u = 1;
        if (rdx > 0.001) u = Math.min(u, (right - ox) / rdx);
        else if (rdx < -0.001) u = Math.min(u, (left - ox) / rdx);
        if (rdy > 0.001) u = Math.min(u, (bottom - oy) / rdy);
        else if (rdy < -0.001) u = Math.min(u, (top - oy) / rdy);
        dotX = ox + rdx * u;
        dotY = oy + rdy * u;
      }

      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = "rgba(232, 121, 249, 0.48)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(dotX, dotY);
      ctx.stroke();
      ctx.restore();

      const pulse = Math.floor(this.time * 4) % 2 === 0;
      const rdx = Math.round(dotX);
      const rdy = Math.round(dotY);
      ctx.fillStyle = "#090d18";
      ctx.fillRect(rdx - 4, rdy - 4, 9, 9);
      ctx.fillStyle = "#e879f9";
      ctx.fillRect(rdx - 3, rdy - 3, 7, 7);
      ctx.fillStyle = pulse ? "#ffffff" : "#22d3ee";
      ctx.fillRect(rdx - 1, rdy - 1, 3, 3);

      const distText = closestTp.distMeters <= 0 ? "HERE" : `${closestTp.distMeters}m`;
      ctx.font = 'bold 9px "Courier New", monospace';
      const tw = Math.ceil(ctx.measureText(distText).width) + 6;
      const th = 12;
      let lx = rdx > gridX + gridW * 0.62 ? rdx - tw - 6 : rdx + 6;
      let ly = rdy > gridY + gridH - 18 ? rdy - th - 4 : rdy - 6;
      lx = Math.max(gridX + 2, Math.min(gridX + gridW - tw - 2, lx));
      ly = Math.max(gridY + 2, Math.min(gridY + gridH - th - 2, ly));

      ctx.fillStyle = "rgba(9, 13, 24, 0.92)";
      ctx.fillRect(Math.round(lx), Math.round(ly), tw, th);
      ctx.strokeStyle = "#e879f9";
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(lx), Math.round(ly), tw, th);
      ctx.fillStyle = "#f5d0fe";
      ctx.textAlign = "left";
      ctx.fillText(distText, Math.round(lx) + 3, Math.round(ly) + 9);
    }

    drawCornerMinimap(ctx, W, H, cx = this.camX, cy = this.camY, stats = this.getStats()) {
      const b = this.getMapBounds(cx, cy, W, H, stats);
      const isMedium = this.mapMode === 1;
      const accCols = Math.max(1, b.visC1 - b.visC0 + 1);
      const maxBoxW = isMedium ? Math.min(228, Math.round(W * 0.3)) : Math.min(138, Math.round(W * 0.22));
      const cellPx = isMedium
        ? Math.max(3, Math.min(7, Math.floor(maxBoxW / Math.min(accCols, 42))))
        : Math.max(2, Math.min(5, Math.floor(maxBoxW / Math.min(accCols, 42))));

      const maxColsFit = Math.max(12, Math.floor(maxBoxW / cellPx));
      const visCols = Math.min(accCols, maxColsFit);
      const startC = Math.max(b.visC0, Math.min(b.visC1 - visCols + 1, this.player.col - Math.floor(visCols * 0.5)));
      const endC = startC + visCols - 1;

      const maxBoxH = isMedium ? Math.min(276, Math.max(140, H - 200)) : Math.min(156, Math.max(96, H - 230));
      const accRowSpan = Math.max(1, b.accR1 - b.accR0 + 1);
      const visRows = Math.min(accRowSpan, Math.max(8, Math.floor(maxBoxH / cellPx)));
      const idealTop = this.player.row - Math.floor(visRows * 0.36);
      const startR = Math.max(b.accR0, Math.min(b.accR1 - visRows + 1, idealTop));
      const endR = startR + visRows - 1;

      const gridW = visCols * cellPx;
      const gridH = visRows * cellPx;
      const headerH = 18;
      const footerH = isMedium ? 16 : 0;
      const padX = 6;
      const mw = gridW + padX * 2;
      const mh = headerH + gridH + footerH + 4;
      const mx = Math.round((W - mw - 12) / P) * P;
      const my = W <= 780 ? 116 : 56;
      const gridX = mx + padX;
      const gridY = my + headerH;

      ctx.save();
      ctx.fillStyle = "#090d18";
      ctx.fillRect(mx - P, my - P, mw + P * 2, mh + P * 2);
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = P;
      ctx.strokeRect(mx, my, mw, mh);

      const terrainCanvas = this.renderMapTerrainCanvas("minimap", startC, endC, startR, endR);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(terrainCanvas, gridX, gridY, gridW, gridH);

      // True Sky Clouds, Mesas, Surface Buildings & Antipode Grass
      this.drawMapSurfaceOverlay(ctx, gridX, gridY, startC, endC, startR, endR, cellPx, false);

      // Animated Flickering Ores vs Dark Danger Hazards (fog-aware)
      this.drawMapOresAndHazardsOverlay(ctx, gridX, gridY, startC, endC, startR, endR, cellPx);

      // Highlight Planet Core & Teleports ONLY where visible / discovered
      const discSet = new Set(Array.isArray(this.state.discoveredTeleports) ? this.state.discoveredTeleports : []);
      if (CORE_CENTER.row + 2 >= startR && CORE_CENTER.row - 2 <= endR && CORE_CENTER.col + 2 >= startC && CORE_CENTER.col - 2 <= endC) {
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const rr = CORE_CENTER.row + dr;
            const cc = CORE_CENTER.col + dc;
            if (rr < startR || rr > endR || cc < startC || cc > endC) continue;
            if (!this.world.isExplored(cc, rr) || this.world.getType(cc, rr) !== TILE.CORE) continue;
            const layer = Math.max(Math.abs(dc), Math.abs(dr));
            ctx.fillStyle = layer === 0 ? "#ff001e" : layer === 1 ? "#ff5e00" : "#ffff00";
            ctx.fillRect(gridX + (cc - startC) * cellPx, gridY + (rr - startR) * cellPx, cellPx, cellPx);
          }
        }
      }
      for (let i = 0; i < this.world.teleports.length; i++) {
        const tp = this.world.teleports[i];
        if (!discSet.has(tp.id) && !this.world.isExplored(tp.col, tp.row)) continue;
        if (tp.row >= startR && tp.row <= endR && tp.col >= startC && tp.col <= endC) {
          const tx = gridX + (tp.col - startC) * cellPx;
          const ty = gridY + (tp.row - startR) * cellPx;
          ctx.fillStyle = "#e879f9";
          ctx.fillRect(tx - 1, ty - 1, cellPx + 2, cellPx + 2);
        }
      }

      // Live screen viewport frame
      if (b.extra > 0) {
        const sc0 = Math.max(startC, b.screenC0);
        const sc1 = Math.min(endC, b.screenC1);
        const sr0 = Math.max(startR, b.rawScreenR0);
        const sr1 = Math.min(endR, b.rawScreenR1);
        if (sc0 <= sc1 && sr0 <= sr1) {
          const sx = gridX + (sc0 - startC) * cellPx;
          const sy = gridY + (sr0 - startR) * cellPx;
          const sw = (sc1 - sc0 + 1) * cellPx;
          const sh = (sr1 - sr0 + 1) * cellPx;
          ctx.strokeStyle = "rgba(248, 250, 252, 0.85)";
          ctx.lineWidth = 1.5;
          ctx.strokeRect(sx, sy, sw, sh);
        }
      }

      // Player square at true col & row (including -1 on surface!)
      const pXCenter = gridX + (this.player.col - startC + 0.5) * cellPx;
      const pYCenter = gridY + (this.player.row - startR + 0.5) * cellPx;
      const px = Math.max(gridX + 2, Math.min(gridX + gridW - 2, pXCenter));
      const py = Math.max(gridY + 2, Math.min(gridY + gridH - 2, pYCenter));
      const pSize = Math.max(4, Math.min(7, cellPx + 2));
      const pHalf = Math.floor(pSize * 0.5);
      ctx.fillStyle = "#090a0f";
      ctx.fillRect(Math.round(px) - pHalf - 1, Math.round(py) - pHalf - 1, pSize + 2, pSize + 2);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(Math.round(px) - pHalf, Math.round(py) - pHalf, pSize, pSize);

      this.drawMapClosestTeleportRay(ctx, gridX, gridY, gridW, gridH, startC, startR, cellPx, cellPx, px, py);

      ctx.font = 'bold 10px "Courier New", monospace';
      ctx.fillStyle = "#7dd3fc";
      ctx.textAlign = "left";
      const mapLabel = b.isFull ? "MAP 1:1 · FULL" : b.extra === 0 ? "MAP 1:1 · SCR" : `MAP 1:1 +${b.extra}`;
      ctx.fillText(mapLabel, mx + 6, my + 13);

      ctx.fillStyle = "#94a3b8";
      ctx.textAlign = "right";
      ctx.fillText(`${this.getDepthMeters()}m`, mx + mw - 6, my + 13);

      if (isMedium) {
        ctx.font = 'bold 9px "Courier New", monospace';
        ctx.textAlign = "center";
        ctx.fillStyle = "#fde047";
        ctx.fillText("[M] AGAIN: FULL SCREEN MAP", mx + mw * 0.5, my + mh - 5);
      }
      ctx.restore();
    }

    drawFullScreenMap(ctx, W, H, cx = this.camX, cy = this.camY, stats = this.getStats()) {
      const b = this.getMapBounds(cx, cy, W, H, stats);
      const dim = this.getFullMapVisibleRows(W, H, b);
      const cellPx = dim.cellPx;

      this.fullMapScrollRow = Math.max(b.accR0, Math.min(dim.maxScrollRow, this.fullMapScrollRow));
      this.fullMapColOffset = Math.max(0, Math.min(dim.maxColOffset, this.fullMapColOffset));

      const startC = b.visC0 + Math.floor(this.fullMapColOffset);
      const endC = Math.min(b.visC1, startC + dim.colsOnScreen - 1);
      const visCols = Math.max(1, endC - startC + 1);

      const startR = Math.max(b.accR0, Math.min(dim.maxScrollRow, Math.round(this.fullMapScrollRow)));
      const endR = Math.min(b.accR1, startR + dim.rowsOnScreen - 1);
      const visRows = Math.max(1, endR - startR + 1);

      const frameX = dim.outerPad;
      const frameY = dim.topClear;
      const frameW = Math.max(200, W - dim.outerPad * 2);
      const frameH = Math.max(140, H - frameY - dim.outerPad);

      const gridW = visCols * cellPx;
      const gridH = visRows * cellPx;
      const contentAvailW = Math.max(gridW, frameW - dim.rulerW - dim.sbW - 18);
      const gridX = Math.round(frameX + dim.rulerW + (contentAvailW - gridW) * 0.5);
      const gridY = Math.round(frameY + 8 + Math.max(0, (frameH - 30 - gridH) * 0.5));
      const sbX = frameX + frameW - dim.sbW - 8;
      const sbY = frameY + 8;
      const sbW = dim.sbW;
      const sbH = Math.max(40, frameH - 30);

      this._fullMapLayout = {
        gridX,
        gridY,
        gridW,
        gridH,
        cellPx,
        accR0: b.accR0,
        accR1: b.accR1,
        rowsOnScreen: visRows,
        maxScrollRow: dim.maxScrollRow,
        sbX,
        sbY,
        sbW,
        sbH,
      };

      ctx.save();
      ctx.fillStyle = "rgba(4, 7, 15, 0.96)";
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = "#090d18";
      ctx.fillRect(frameX, frameY, frameW, frameH);
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = P;
      ctx.strokeRect(frameX, frameY, frameW, frameH);

      // Left Depth Ruler & Guide Lines
      const rulerRight = frameX + dim.rulerW - 4;
      ctx.fillStyle = "#0b1120";
      ctx.fillRect(frameX + 2, frameY + 2, dim.rulerW - 4, frameH - 22);
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(rulerRight, frameY + 4);
      ctx.lineTo(rulerRight, frameY + frameH - 22);
      ctx.stroke();

      const terrainCanvas = this.renderMapTerrainCanvas("fullMap", startC, endC, startR, endR);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(terrainCanvas, gridX, gridY, gridW, gridH);

      // True Sky Clouds, Mesas, Surface Buildings & Antipode Grass
      this.drawMapSurfaceOverlay(ctx, gridX, gridY, startC, endC, startR, endR, cellPx, true);

      // Animated Flickering Ores vs Static Dark Danger Hazards (fog-aware)
      this.drawMapOresAndHazardsOverlay(ctx, gridX, gridY, startC, endC, startR, endR, cellPx);

      // Depth ticks along Left Ruler + faint dashed depth guidelines across map
      const stepRows = dim.rowsOnScreen > 180 ? 200 : dim.rowsOnScreen > 90 ? 100 : dim.rowsOnScreen > 35 ? 50 : 10;
      ctx.font = 'bold 10px "Courier New", monospace';
      ctx.textAlign = "right";
      const firstTick = Math.max(0, Math.ceil(startR / stepRows) * stepRows);
      const ticks = [];
      if (startR <= 0 && endR >= 0) ticks.push({ r: 0, label: "0m TOP", color: "#4ade80" });
      for (let tr = firstTick; tr <= Math.min(GRID_ROWS - 1, endR); tr += stepRows) {
        if (tr === 0 || tr === 999 || tr === 1000 || tr === 1999) continue;
        ticks.push({ r: tr, label: `${tr * METERS_PER_ROW}m`, color: "#94a3b8" });
      }
      if (startR <= 999 && endR >= 999 && b.maxVisibleRow >= 997) ticks.push({ r: 999, label: "CORE 5k", color: "#fde047" });
      if (startR <= GRID_ROWS - 1 && endR >= GRID_ROWS - 1 && b.maxVisibleRow >= GRID_ROWS - 1) ticks.push({ r: GRID_ROWS - 1, label: "10,000m", color: "#38bdf8" });

      for (let i = 0; i < ticks.length; i++) {
        const tk = ticks[i];
        const ty = Math.round(gridY + (tk.r - startR) * cellPx);
        ctx.fillStyle = tk.color;
        ctx.fillRect(rulerRight - 5, ty, 5, 2);
        ctx.fillText(tk.label, rulerRight - 8, Math.max(frameY + 12, Math.min(frameY + frameH - 24, ty + 4)));
        ctx.fillStyle = "rgba(148, 163, 184, 0.14)";
        ctx.fillRect(gridX, ty, gridW, 1);
      }

      // Glowing 5x5 Planet Core highlight (only revealed tiles!)
      if (CORE_CENTER.row + 2 >= startR && CORE_CENTER.row - 2 <= endR && CORE_CENTER.col + 2 >= startC && CORE_CENTER.col - 2 <= endC) {
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const rr = CORE_CENTER.row + dr;
            const cc = CORE_CENTER.col + dc;
            if (rr < startR || rr > endR || cc < startC || cc > endC) continue;
            if (!this.world.isExplored(cc, rr) || this.world.getType(cc, rr) !== TILE.CORE) continue;
            const layer = Math.max(Math.abs(dc), Math.abs(dr));
            ctx.fillStyle = layer === 0 ? "#ff001e" : layer === 1 ? "#ff5e00" : "#ffff00";
            ctx.fillRect(gridX + (cc - startC) * cellPx, gridY + (rr - startR) * cellPx, cellPx, cellPx);
          }
        }
      }

      // Discovered or Visually Explored Teleport Gate Markers
      const discSet = new Set(Array.isArray(this.state.discoveredTeleports) ? this.state.discoveredTeleports : []);
      for (let i = 0; i < this.world.teleports.length; i++) {
        const tp = this.world.teleports[i];
        if (!discSet.has(tp.id) && !this.world.isExplored(tp.col, tp.row)) continue;
        if (tp.row >= startR && tp.row <= endR && tp.col >= startC && tp.col <= endC) {
          const tx = gridX + (tp.col - startC + 0.5) * cellPx;
          const ty = gridY + (tp.row - startR + 0.5) * cellPx;
          ctx.fillStyle = "#090d18";
          ctx.fillRect(Math.round(tx - 4), Math.round(ty - 4), 9, 9);
          ctx.fillStyle = discSet.has(tp.id) ? "#22d3ee" : "#e879f9";
          ctx.fillRect(Math.round(tx - 3), Math.round(ty - 3), 7, 7);
          if (cellPx >= 6) {
            ctx.font = 'bold 10px "Courier New", monospace';
            ctx.textAlign = "left";
            ctx.fillStyle = "#f5d0fe";
            ctx.fillText(`TP#${tp.index}`, Math.round(tx + 6), Math.round(ty + 3));
          }
        }
      }

      // Live screen camera box
      const sc0 = Math.max(startC, b.screenC0);
      const sc1 = Math.min(endC, b.screenC1);
      const sr0 = Math.max(startR, b.rawScreenR0);
      const sr1 = Math.min(endR, b.rawScreenR1);
      if (sc0 <= sc1 && sr0 <= sr1) {
        const sx = gridX + (sc0 - startC) * cellPx;
        const sy = gridY + (sr0 - startR) * cellPx;
        const sw = (sc1 - sc0 + 1) * cellPx;
        const sh = (sr1 - sr0 + 1) * cellPx;
        ctx.strokeStyle = "rgba(248, 250, 252, 0.72)";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(sx, sy, sw, sh);
      }

      // Player marker if inside visible scroll window
      if (this.player.row >= startR && this.player.row <= endR && this.player.col >= startC && this.player.col <= endC) {
        const px = gridX + (this.player.col - startC + 0.5) * cellPx;
        const py = gridY + (this.player.row - startR + 0.5) * cellPx;
        const pSize = Math.max(6, Math.min(12, cellPx));
        const pHalf = Math.floor(pSize * 0.5);
        ctx.fillStyle = "#090a0f";
        ctx.fillRect(Math.round(px) - pHalf - 2, Math.round(py) - pHalf - 2, pSize + 4, pSize + 4);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(Math.round(px) - pHalf, Math.round(py) - pHalf, pSize, pSize);
        if (cellPx >= 6) {
          ctx.font = 'bold 10px "Courier New", monospace';
          ctx.textAlign = "left";
          ctx.fillStyle = "#fde047";
          ctx.fillText("YOU", Math.round(px + pHalf + 4), Math.round(py + 3));
        }
        this.drawMapClosestTeleportRay(ctx, gridX, gridY, gridW, gridH, startC, startR, cellPx, cellPx, px, py);
      } else {
        const clampedPy = this.player.row < startR ? gridY + 4 : gridY + gridH - 4;
        const px = Math.max(gridX + 4, Math.min(gridX + gridW - 4, gridX + (this.player.col - startC + 0.5) * cellPx));
        this.drawMapClosestTeleportRay(ctx, gridX, gridY, gridW, gridH, startC, startR, cellPx, cellPx, px, clampedPy);
      }

      // Vertical Scrollbar Track + Landmarks + Draggable Thumb
      const totalAccRows = Math.max(1, b.accR1 - b.accR0 + 1);
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(sbX, sbY, sbW, sbH);
      ctx.strokeStyle = "#334155";
      ctx.lineWidth = 1;
      ctx.strokeRect(sbX, sbY, sbW, sbH);

      const rowToSbY = (r) => sbY + ((Math.max(b.accR0, Math.min(b.accR1, r)) - b.accR0) / totalAccRows) * sbH;
      if (b.visR0 <= 999 && b.maxVisibleRow >= 997) {
        ctx.fillStyle = "#ef4444";
        ctx.fillRect(sbX + 1, Math.round(rowToSbY(999)) - 1, sbW - 2, 3);
      }
      for (let i = 0; i < this.world.teleports.length; i++) {
        const tp = this.world.teleports[i];
        if (tp.row >= b.visR0 && tp.row <= b.maxVisibleRow && (discSet.has(tp.id) || this.world.isExplored(tp.col, tp.row))) {
          ctx.fillStyle = "#e879f9";
          ctx.fillRect(sbX + 2, Math.round(rowToSbY(tp.row)), sbW - 4, 2);
        }
      }
      ctx.fillStyle = "#facc15";
      ctx.fillRect(sbX + 1, Math.round(rowToSbY(this.player.row)) - 1, sbW - 2, 3);

      const thumbH = Math.max(18, Math.round((visRows / totalAccRows) * sbH));
      const scrollRange = Math.max(1, dim.maxScrollRow - b.accR0);
      const scrollFrac = dim.maxScrollRow <= b.accR0 ? 0 : (startR - b.accR0) / scrollRange;
      const thumbY = Math.round(sbY + scrollFrac * Math.max(0, sbH - thumbH));
      ctx.fillStyle = "rgba(56, 189, 248, 0.35)";
      ctx.fillRect(sbX + 1, thumbY, sbW - 2, thumbH);
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(sbX + 1, thumbY, sbW - 2, thumbH);

      // Footer Status Bar inside Map Frame
      const footY = frameY + frameH - 7;
      const topDepthM = Math.max(0, startR * METERS_PER_ROW);
      const botDepthM = Math.min(GRID_ROWS * METERS_PER_ROW, (endR + 1) * METERS_PER_ROW);
      const visMaxM = (b.maxVisibleRow + 1) * METERS_PER_ROW;
      ctx.font = 'bold 11px "Courier New", monospace';
      ctx.textAlign = "left";
      ctx.fillStyle = "#cbd5e1";
      ctx.fillText(
        `Viewing: ${startR < 0 ? "Sky + 0m" : `${topDepthM.toLocaleString()}m`} – ${botDepthM.toLocaleString()}m   |   Visible: ${b.visR0 * METERS_PER_ROW}m – ${visMaxM.toLocaleString()}m`,
        frameX + 12,
        footY
      );
      ctx.textAlign = "right";
      ctx.fillStyle = "#7dd3fc";
      ctx.fillText(
        `✦ Flicker = Ores · ✕ Dark = Hazards · ${cellPx}×${cellPx}px (${visCols}×${visRows})`,
        frameX + frameW - 12,
        footY
      );

      ctx.restore();
    }
  }

  window.MinerApp = window.MinerApp || {};
  window.MinerApp.MinerGame = MinerGame;
})();
