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
    UPGRADE_TRACKS,
    CONSUMABLES,
    MISSIONS,
    getEffectiveRow,
    getCoreDepthMeters,
    getStratumForRow,
    getMineralByIndex,
    getRelicByIndex,
    getUpgradeFamily,
  } = C;

  const P = 3; // 1 pixel-art unit = 3x3 canvas pixels (16 * 3 = 48 = TILE_SIZE)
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
      this.lastDir = null;
      this.paused = true;
      this.modalOpen = false;
      this.minimapOpen = false;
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
    }

    registerDirectionPress(dir) {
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
      const cooler = UPGRADE_TRACKS.cooler.tiers[u.cooler] || UPGRADE_TRACKS.cooler.tiers[0];
      const mapRange = UPGRADE_TRACKS.mapRange.tiers[u.mapRange] || UPGRADE_TRACKS.mapRange.tiers[0];
      const tpScanner = UPGRADE_TRACKS.tpScanner.tiers[u.tpScanner] || UPGRADE_TRACKS.tpScanner.tiers[0];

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

    getMapBounds(cx = this.camX, cy = this.camY, W = this.canvas.width, H = this.canvas.height, stats = this.getStats()) {
      const screenC0 = Math.max(0, Math.min(GRID_COLS - 1, Math.floor(cx / TILE_SIZE)));
      const screenC1 = Math.max(screenC0, Math.min(GRID_COLS - 1, Math.floor((cx + W - 1) / TILE_SIZE)));
      const screenR0 = Math.max(0, Math.min(GRID_ROWS - 1, Math.floor(cy / TILE_SIZE)));
      const screenR1 = Math.max(screenR0, Math.min(GRID_ROWS - 1, Math.floor((cy + H - 1) / TILE_SIZE)));

      const extra = stats.mapExtraTiles || 0;
      const isFull = extra >= GRID_ROWS;
      const visC0 = isFull ? 0 : Math.max(0, screenC0 - extra);
      const visC1 = isFull ? GRID_COLS - 1 : Math.min(GRID_COLS - 1, screenC1 + extra);
      const visR0 = isFull ? 0 : Math.max(0, screenR0 - extra);
      const visR1 = isFull ? GRID_ROWS - 1 : Math.min(GRID_ROWS - 1, screenR1 + extra);

      return { screenC0, screenC1, screenR0, screenR1, visC0, visC1, visR0, visR1, extra, isFull };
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
        if (!this.world.deserialize(parsed.world, discIds, !!parsed.state.planetCoreBroken)) {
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
        if (parsed.player && typeof parsed.player.col === "number") {
          this.player.col = Math.max(1, Math.min(GRID_COLS - 2, Math.floor(parsed.player.col)));
          this.player.row = Math.max(-1, Math.min(GRID_ROWS - 1, Math.floor(parsed.player.row ?? -1)));
        } else {
          this.player.col = 20;
          this.player.row = -1;
        }
        this.player.x = (this.player.col + 0.5) * TILE_SIZE;
        this.player.y = (this.player.row + 1) * TILE_SIZE;
        this.player.step = null;
        this.clearPathState();
        this.clearDigHold();
        this.invalidateStats();
        this.achBits = Ach.decodeBits(this.state.achievementsHex);
        this.lastAchCheckDepth = this.state.maxDepthM || 0;
        this.checkAchievements(true);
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

    toast(title, msg, kind = "info") {
      if (this.onToast) this.onToast(title, msg, kind);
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
        const fuelCost = (coreSub === 3 ? 42 : coreSub === 2 ? 26 : 16) / stats.fuelEff;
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
            if (sub >= 4 || t === TILE.RELIC) {
              const phase = (c * 17 + r * 29) * 0.6 + this.time * 5.0;
              if (Math.sin(phase) > 0.78) {
                ctx.fillStyle = min && sub >= 13 ? min.shineColor : "#ffffff";
                const gx = px + P * (3 + ((c * 3) % 8));
                const gy = py + P * (3 + ((r * 5) % 8));
                ctx.fillRect(gx - P, gy, P * 3, P);
                ctx.fillRect(gx, gy - P, P, P * 3);
              }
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

      // 8. Pixel Corner Minimap (free cached canvas if minimap disabled)
      if (this.minimapOpen || stats.tpScanLevel > 0) {
        this.drawCornerMinimap(ctx, W, H, cx, cy, stats);
      } else if (this._minimapCanvas) {
        this._minimapCanvas = null;
        this._minimapCtx = null;
        this._minimapImg = null;
        this._minimapKey = "";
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

    drawCornerMinimap(ctx, W, H, cx = this.camX, cy = this.camY, stats = this.getStats()) {
      const b = this.getMapBounds(cx, cy, W, H, stats);
      const pr = Math.max(0, this.player.row);
      const startC = b.visC0;
      const endC = b.visC1;
      let startR = b.visR0;
      let endR = b.visR1;

      if (!this.minimapOpen && endR - startR + 1 > 110) {
        const span = 110;
        startR = Math.max(b.visR0, Math.min(b.visR1 - span + 1, pr - Math.floor(span * 0.45)));
        endR = Math.min(b.visR1, startR + span - 1);
      }

      const visCols = Math.max(1, endC - startC + 1);
      const visRows = Math.max(1, endR - startR + 1);

      const mw = this.minimapOpen ? 186 : 120;
      const headerH = 18;
      const footerH = this.minimapOpen ? 16 : 0;
      const padX = 6;
      const gridW = mw - padX * 2;
      const maxGridH = this.minimapOpen
        ? (b.isFull ? Math.min(320, Math.max(200, H - 150)) : Math.min(276, Math.max(180, H - 150)))
        : 152;
      const cw = gridW / visCols;
      const rh = Math.min(cw, maxGridH / visRows);
      const gridH = Math.max(28, Math.round(visRows * rh));
      const mh = headerH + gridH + footerH + 4;
      const mx = Math.round((W - mw - 14) / P) * P;
      const my = 72;
      const gridX = mx + padX;
      const gridY = my + headerH;

      ctx.save();
      ctx.fillStyle = "#090d18";
      ctx.fillRect(mx - P, my - P, mw + P * 2, mh + P * 2);
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = P;
      ctx.strokeRect(mx, my, mw, mh);

      // Cached offscreen ImageData terrain layer — rebuilt ONLY when bounds, size, or world.version change
      const imgW = Math.max(1, Math.round(gridW));
      const imgH = Math.max(1, gridH);
      const mKey = `${startC}|${endC}|${startR}|${endR}|${imgW}|${imgH}|${this.world.version}`;
      if (this._minimapKey !== mKey) {
        if (!this._minimapCanvas) {
          this._minimapCanvas = document.createElement("canvas");
          this._minimapCtx = this._minimapCanvas.getContext("2d");
        }
        if (this._minimapCanvas.width !== imgW || this._minimapCanvas.height !== imgH) {
          this._minimapCanvas.width = imgW;
          this._minimapCanvas.height = imgH;
          this._minimapImg = this._minimapCtx.createImageData(imgW, imgH);
        }
        const data = this._minimapImg.data;
        const tileType = this.world.tileType;
        const tileSub = this.world.tileSub;
        for (let mpy = 0; mpy < imgH; mpy++) {
          const r = startR + Math.floor((mpy * visRows) / imgH);
          const effR = getEffectiveRow(r);
          const rowOff = r * GRID_COLS;
          const isObs = effR >= 950;
          for (let mpx = 0; mpx < imgW; mpx++) {
            const c = startC + Math.floor((mpx * visCols) / imgW);
            const idx = rowOff + c;
            const t = tileType[idx];
            let cr = 12, cg = 18, cb = 34;
            if (t !== TILE.EMPTY) {
              if (t === TILE.CORE) {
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
                cr = 239; cg = 68; cb = 68;
              } else if (t === TILE.GAS) {
                cr = 132; cg = 204; cb = 22;
              } else if (t === TILE.BOULDER) {
                cr = 100; cg = 116; cb = 139;
              } else if (isObs) {
                cr = 17; cg = 19; cb = 29;
              } else {
                cr = 75; cg = 56; cb = 42;
              }
            }
            const out = (mpy * imgW + mpx) * 4;
            data[out] = cr;
            data[out + 1] = cg;
            data[out + 2] = cb;
            data[out + 3] = 255;
          }
        }
        this._minimapCtx.putImageData(this._minimapImg, 0, 0);

        // Stamp 5x5 Planet Core & Teleports sharply onto cached minimap even at 10,000m zoom
        if (CORE_CENTER.row + 2 >= startR && CORE_CENTER.row - 2 <= endR) {
          const coreX = Math.round(((CORE_CENTER.col - startC + 0.5) / visCols) * imgW);
          const coreY = Math.round(((CORE_CENTER.row - startR + 0.5) / visRows) * imgH);
          this._minimapCtx.fillStyle = "#ffff00";
          this._minimapCtx.fillRect(coreX - 4, coreY - 4, 9, 9);
          this._minimapCtx.fillStyle = "#ff5e00";
          this._minimapCtx.fillRect(coreX - 3, coreY - 3, 7, 7);
          this._minimapCtx.fillStyle = "#ff001e";
          this._minimapCtx.fillRect(coreX - 1, coreY - 1, 3, 3);
        }
        for (let i = 0; i < this.world.teleports.length; i++) {
          const tp = this.world.teleports[i];
          if (tp.row >= startR && tp.row <= endR && tp.col >= startC && tp.col <= endC) {
            const txp = Math.round(((tp.col - startC + 0.5) / visCols) * imgW);
            const typ = Math.round(((tp.row - startR + 0.5) / visRows) * imgH);
            this._minimapCtx.fillStyle = "#e879f9";
            this._minimapCtx.fillRect(txp - 1, typ - 1, 3, 3);
          }
        }
        this._minimapKey = mKey;
        this._minimapRebuilds++;
      }

      ctx.drawImage(this._minimapCanvas, gridX, gridY);

      if (b.extra > 0) {
        const sc0 = Math.max(startC, b.screenC0);
        const sc1 = Math.min(endC, b.screenC1);
        const sr0 = Math.max(startR, b.screenR0);
        const sr1 = Math.min(endR, b.screenR1);
        if (sc0 <= sc1 && sr0 <= sr1) {
          const sx = gridX + (sc0 - startC) * cw;
          const sy = gridY + (sr0 - startR) * rh;
          const sw = (sc1 - sc0 + 1) * cw;
          const sh = (sr1 - sr0 + 1) * rh;
          ctx.strokeStyle = "rgba(248, 250, 252, 0.85)";
          ctx.lineWidth = 1.5;
          ctx.strokeRect(sx, sy, sw, sh);
        }
      }

      const px = Math.max(gridX + 2, Math.min(gridX + gridW - 2, gridX + (this.player.col - startC + 0.5) * cw));
      const py = Math.max(gridY + 2, Math.min(gridY + gridH - 2, gridY + (pr - startR + 0.5) * rh));
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(Math.round(px) - 2, Math.round(py) - 2, 5, 5);

      // Ray-edge navigation beacon to the closest tracked underground teleport
      const closestTp = this.getClosestTrackedTeleport();
      if (closestTp) {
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

        // Faint dashed line from rig to map-edge dot along ray toward closest teleport
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = "rgba(232, 121, 249, 0.42)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(dotX, dotY);
        ctx.stroke();
        ctx.restore();

        // Glowing pulsing edge beacon dot
        const pulse = Math.floor(this.time * 4) % 2 === 0;
        const rdx = Math.round(dotX);
        const rdy = Math.round(dotY);
        ctx.fillStyle = "#090d18";
        ctx.fillRect(rdx - 4, rdy - 4, 9, 9);
        ctx.fillStyle = "#e879f9";
        ctx.fillRect(rdx - 3, rdy - 3, 7, 7);
        ctx.fillStyle = pulse ? "#ffffff" : "#22d3ee";
        ctx.fillRect(rdx - 1, rdy - 1, 3, 3);

        // Compact distance pill nudged cleanly inside map bounds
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

      ctx.font = 'bold 10px "Courier New", monospace';
      ctx.fillStyle = "#7dd3fc";
      ctx.textAlign = "left";
      const mapLabel = b.isFull ? "MAP · FULL" : b.extra === 0 ? "MAP · SCREEN" : `MAP +${b.extra} SQ`;
      ctx.fillText(mapLabel, mx + 6, my + 13);

      ctx.fillStyle = "#94a3b8";
      ctx.textAlign = "right";
      ctx.fillText(`${this.getDepthMeters()}m`, mx + mw - 6, my + 13);

      if (this.minimapOpen) {
        ctx.font = 'bold 9px "Courier New", monospace';
        ctx.textAlign = "center";
        if (b.isFull) {
          ctx.fillStyle = "#4ade80";
          ctx.fillText(`FULL PLANET (${GRID_ROWS * METERS_PER_ROW}m)`, mx + mw * 0.5, my + mh - 5);
        } else if (b.extra === 0) {
          ctx.fillStyle = "#94a3b8";
          ctx.fillText("SCREEN ZOOM · UPGRADE MAP", mx + mw * 0.5, my + mh - 5);
        } else {
          ctx.fillStyle = "#7dd3fc";
          ctx.fillText(`VIEW ${visCols}×${visRows} (+${b.extra * METERS_PER_ROW}m)`, mx + mw * 0.5, my + mh - 5);
        }
      }
      ctx.restore();
    }
  }

  window.MinerApp = window.MinerApp || {};
  window.MinerApp.MinerGame = MinerGame;
})();
