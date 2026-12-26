(function () {
  "use strict";

  const C = window.MinerApp.Config;
  const sound = window.MinerApp.soundEngine;
  const World = window.MinerApp.World;
  const Ach = window.MinerApp.Achievements;
  const Space = window.MinerApp.Space;

  const {
    TILE,
    TILE_SIZE,
    GRID_COLS,
    GRID_ROWS,
    METERS_PER_ROW,
    CORE_CENTER,
    EARTH_CORE_RADIUS,
    getCoopStripCols,
    getCoopOreMultiplier,
    SAVE_KEY,
    BACKUP_SAVE_KEY,
    AUTO_SAVE_PREF_KEY,
    MAX_SAVE_SLOTS,
    SLOTS_INDEX_KEY,
    SLOT_DATA_PREFIX,
    ACTIVE_SLOT_KEY,
    CASH_DIGIT_COLORS,
    expandIntegerString,
    getCashGroupColor,
    DRILL_WIDTH_LADDER,
    snapDrillWidthToLadder,
    getSwathRange,
    DIFFICULTIES,
    IS_LOCALHOST,
    IS_TEST_MODE,
    IS_FULL_SANDBOX_TEST,
    IS_UNLOCK_ALL_TEST,
    TEST_START_CASH,
    TEST_DISCOVERED_TPS,
    TEST_START_ROW,
    TEST_START_COL,
    TEST_MAX_GEAR,
    TEST_EARTH_MAX,
    TEST_FAST_CORE,
    TEST_FAST_SECRET,
    TEST_SPACE_UNLOCKED,
    TEST_WALLE_USED,
    TEST_BODY,
    TEST_LOW_FUEL,
    MINERALS,
    MINERAL_RGB,
    RELICS,
    SURFACE_BUILDINGS,
    TELEPORT_GATES,
    STRATA,
    UPGRADE_FAMILIES,
    UPGRADE_TRACKS,
    CONSUMABLES,
    MISSIONS,
    getEffectiveRow,
    getEarthCellEffectiveRow,
    getCoreDepthMeters,
    getStratumIndexForEffRow,
    getStratumIndexForEarthCell,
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

  const WIDTH_ZOOM_MAP = {
    1: 48 / 48,
    3: 38 / 48,
    5: 30 / 48,
    7: 25 / 48,
    11: 18 / 48,
    15: 14 / 48,
    21: 10.5 / 48,
    27: 8.6 / 48,
    35: 7.2 / 48,
    45: 6.2 / 48,
    60: 5.5 / 48,
  };
  const LOW_FUEL_BRACE_SEC = 1.0;
  const DIG_BRACE_SEC = LOW_FUEL_BRACE_SEC;
  const EARTH_SURFACE_SKY = "#60a5fa";
  const ANTIPODE_DIALOGUES = [
    { atSec: 10, text: "Space. It seems to go on and on forever. But then you get to the end and the gorilla starts throwing barrels at you." },
    { atSec: 40, text: "Sky is so beautiful down here... I always wondered what is far away." },
    { atSec: 70, text: "Ten thousand meters of rock above my treads. Quietest view in the world." },
    { atSec: 100, text: "Wait... if the sky is below me, am I standing upside down right now?" },
    { atSec: 130, text: "Sad that we cannot fly. Just treads, dirt, and endless blue." },
    { atSec: 160, text: "Maybe there are other worlds out there, past the clouds and stars..." },
    { atSec: 190, text: "Do clouds ever wonder what is underneath the grass?" },
    { atSec: 220, text: "My engine is humming softly... like the whole planet is breathing." },
    { atSec: 250, text: "Almost five minutes of staring into nothingness. What am I even waiting for?" },
    { atSec: 280, text: "Looks like even if I stay here forever, I won't leave the ground and fly away, no matter how much I want to..." },
  ];
  const ANTIPODE_LEVITATE_LINE = "Wait... my tracks aren't touching the grass! I'M FLOATING?!";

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
      this.cornerMapMode = 1; // 1 = small corner map (default), 2 = bigger corner map, 0 = off
      this.fullMapOpen = false; // toggled independently via [F]
      this.fullMapScrollRow = SKY_TOP_ROW;
      this.fullMapColOffset = 0;
      this.fullMapCellPx = 0;
      this.fullMapZoomPx = 10;
      this.fullMapCenterUX = 0;
      this.fullMapCenterUY = 0;
      this.fullMapWheelVelX = 0;
      this.fullMapStarOffX = 0;
      this.fullMapStarOffY = 0;
      this.fullMapDragVelX = 0;
      this.fullMapDragVelY = 0;
      this.lowFuelDigContinuous = false;
      this._fullMapTopPx = 64;
      this.worldZoom = 1.0;
      this.speech = { text: "", shownChars: 0, charTimer: 0, holdTimer: 0, lastIdx: -1 };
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
      this._circMapCanvas = null;
      this._circMapCtx = null;
      this._circMapImg = null;
      this._circMapKey = "";
      this._circMapOres = [];
      this._sparseMapCanvas = null;
      this._sparseMapCtx = null;
      this._sparseMapImg = null;
      this._sparseMapPrio = null;
      this._sparseMapKey = "";
      this._sparseMapOres = [];
      this._chunkListCache = new Map();
      this._spaceExploreVersion = 1;
      this._spaceEditsVersion = 1;
      this.earthGlobeFirstSeenAt = null;
      this.lastDigAt = -999;
      this.selectedDrillWidth = null;
      this.landingSettleTimer = 0;

      this.camX = 0;
      this.camY = 0;
      this.antipodeIdleTimer = 0;
      this.levitateActive = false;
      this.levitateHeight = 0;
      this.spaceFall = { active: false, vy: 0 };
      this.flight = {
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        warpIdx: 0,
        thrusting: false,
        thrustAngle: -Math.PI / 2,
        crashWarn: null,
        coronaWarn: false,
        maxAlt: 0,
        liftoffGrace: 0,
        facing: 1,
        canInstantLand: false,
        landingTargetBody: null,
      };
      this.spaceStars = Array.from({ length: 180 }, (_, i) => {
        let h1 = Math.imul(i + 1, 0x9e3779b1) >>> 0;
        h1 ^= h1 >>> 15; h1 = Math.imul(h1, 0x85ebca6b) >>> 0; h1 ^= h1 >>> 13;
        let h2 = Math.imul(i + 53, 0xc2b2ae35) >>> 0;
        h2 ^= h2 >>> 16; h2 = Math.imul(h2, 0x27d4eb2f) >>> 0; h2 ^= h2 >>> 15;
        let h3 = Math.imul(i + 131, 0x165667b1) >>> 0;
        h3 ^= h3 >>> 15; h3 = Math.imul(h3, 0xd3a2646c) >>> 0; h3 ^= h3 >>> 13;
        const rSz = (h3 & 15);
        return {
          x: (h1 >>> 0) / 4294967296,
          y: (h2 >>> 0) / 4294967296,
          s: rSz === 0 ? 3 : rSz <= 4 ? 2 : 1,
          ph: ((h3 >>> 8) / 16777216) * Math.PI * 2,
        };
      });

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
      this.onDifficultyEnding = null;
      this.onMapModeChange = null;
      this.onCoopUpdate = null;

      this.activeSlotIdx = null;
      this.coopSession = null;
      this.coopPlayers = new Map();
      this._suppressCoopBroadcast = false;
      this._pendingCoopEdits = [];
      this._pendingCoopBodyId = "earth";
      this._lastCornerMapRect = null;
      this.cornerMapZoomLv = 0;
      this._bodyOverviewCache = new Map();
      this.pendingFloatQueue = [];
      this.pendingFloatTimer = 0;
      this.coopOreRegenTimer = 0;
      this.undergroundTunnelRunTime = 0;
      this.lastFrameDt = 0.016;
      this.sideGuideState = {
        active: false,
        quad: "top",
        primaryPressed: false,
        fadeTimer: 0,
        dismissed: false,
      };
      this._circMiniCanvas = null;
      this._circMiniCtx = null;
      this._circMiniSwapCanvas = null;
      this._circMiniSwapCtx = null;
      this._circMiniImg = null;
      this._circMiniKey = "";
      this._circMiniBodyId = "";
      this._circMiniC0 = 0;
      this._circMiniR0 = 0;
      this._circMiniBufW = 0;
      this._circMiniBufH = 0;
      this._circMiniStride = 1;
      this._circMiniEditsVer = -1;
      this._circMiniExploreVer = -1;
      this._circMiniWorldVer = -1;
      this._circMiniDirtyTiles = [];
      this._circMiniOres = [];
      this._worldLodCanvas = null;
      this._worldLodCtx = null;
      this._worldLodSwapCanvas = null;
      this._worldLodSwapCtx = null;
      this._worldLodImg = null;
      this._worldLodKey = "";
      this._worldLodBodyId = "";
      this._worldLodEditsVer = -1;
      this._worldLodWorldVer = -1;
      this._worldLodDirtyTiles = [];
      this._worldLodC0 = 0;
      this._worldLodC1 = -1;
      this._worldLodR0 = 0;
      this._worldLodR1 = -1;
      this._worldLodRes = 1;
      this._worldLodOres = [];
      this._worldLodTps = [];
      this._worldLodCore = [];
      this.autoSaveEnabled = true;
      this.autoSaveTimer = 0;
      if (!IS_TEST_MODE) {
        try {
          const pref = localStorage.getItem(AUTO_SAVE_PREF_KEY);
          this.autoSaveEnabled = pref !== "0";
        } catch {}
      }

      this.resetState(false);
    }

    createInitialState(opts = {}) {
      const maxUpg = (id) => Math.max(0, UPGRADE_TRACKS[id].tiers.length - 1);
      const maxMerged = (id) => (Space ? Math.max(0, Space.getMergedTiers(id).length - 1) : (UPGRADE_TRACKS[id] ? maxUpg(id) : 0));
      const startBody = TEST_BODY && Space && Space.BODY_BY_ID[TEST_BODY] ? TEST_BODY : "earth";
      const unlockAllTest = !!(IS_UNLOCK_ALL_TEST && Space);
      const fullSandbox = !!(IS_FULL_SANDBOX_TEST && Space);
      const spUnlocked = fullSandbox || !!TEST_SPACE_UNLOCKED || startBody !== "earth" || unlockAllTest;
      const difficulty = (opts.difficulty && DIFFICULTIES[opts.difficulty]) ? opts.difficulty : "canonical";
      const isCoop = !!opts.isCoop;
      const coopMaxPlayers = isCoop ? (opts.coopMaxPlayers ? Math.max(2, Math.min(6, Math.floor(Number(opts.coopMaxPlayers)))) : null) : null;
      const initLevitated = {};
      const levCount = coopMaxPlayers || 2;
      for (let s = 1; s <= levCount; s++) initLevitated[s] = false;
      const upgrades = fullSandbox
        ? {
            drill: maxMerged("drill"),
            fuel: maxMerged("fuel"),
            cargo: maxMerged("cargo"),
            engine: maxMerged("engine"),
            hull: maxMerged("hull"),
            cooler: maxMerged("cooler"),
            tpScanner: maxUpg("tpScanner"),
            mapZoom: maxMerged("mapZoom"),
            walleFlight: maxMerged("walleFlight"),
            spaceEngine: maxMerged("spaceEngine"),
            spaceFuel: maxMerged("spaceFuel"),
            spaceWarp: maxMerged("spaceWarp"),
          }
        : TEST_MAX_GEAR
        ? {
            drill: spUnlocked ? Math.max(maxUpg("drill"), startBody === "mars" ? 14 : startBody === "jupiter" ? 23 : 11) : maxUpg("drill"),
            fuel: maxUpg("fuel"),
            cargo: maxUpg("cargo"),
            engine: maxUpg("engine"),
            hull: maxUpg("hull"),
            cooler: spUnlocked ? 6 : maxUpg("cooler"),
            tpScanner: maxUpg("tpScanner"),
            mapZoom: 0,
            walleFlight: spUnlocked ? 1 : 0,
            spaceEngine: spUnlocked ? 1 : 0,
            spaceFuel: spUnlocked ? 1 : 0,
            spaceWarp: spUnlocked ? 1 : 0,
          }
        : TEST_EARTH_MAX
        ? {
            drill: maxUpg("drill"),
            fuel: maxUpg("fuel"),
            cargo: maxUpg("cargo"),
            engine: maxUpg("engine"),
            hull: maxUpg("hull"),
            cooler: 6,
            tpScanner: maxUpg("tpScanner"),
            mapZoom: 0,
            walleFlight: spUnlocked && TEST_WALLE_USED ? 1 : 0,
            spaceEngine: 0,
            spaceFuel: 0,
            spaceWarp: 0,
          }
        : {
            drill: 0,
            fuel: 0,
            cargo: 0,
            engine: 0,
            hull: 0,
            cooler: spUnlocked && !unlockAllTest ? 6 : 0,
            tpScanner: 0,
            mapZoom: 0,
            walleFlight: spUnlocked && TEST_WALLE_USED ? 1 : 0,
            spaceEngine: 0,
            spaceFuel: 0,
            spaceWarp: 0,
          };
      const initVisited = ["earth"];
      if (startBody !== "earth") {
        initVisited.push("moon");
        if (!initVisited.includes(startBody)) initVisited.push(startBody);
      }
      const initTp = [];
      if (startBody !== "earth" && Space) {
        const b = Space.getBody(startBody);
        const moonR = -Math.ceil(Space.getBody("moon").collisionRadius);
        initTp.push({ bodyId: "moon", name: "The Moon", c: 0, r: moonR, padC: 0, padR: moonR });
        if (b && b.id !== "moon") {
          const bR = -Math.ceil(b.collisionRadius);
          initTp.push({ bodyId: b.id, name: b.name, c: 0, r: bR, padC: 0, padR: bR });
        }
      }
      const spFuelCap = Space && upgrades.walleFlight >= 1 ? (Space.SPACE_FUEL_TIERS[upgrades.spaceFuel]?.maxSpaceFuel || 20) : 0;
      const fuelTier = this.getTierDef("fuel", upgrades.fuel);
      const hullTier = this.getTierDef("hull", upgrades.hull);
      return {
        difficulty,
        saveName: opts.saveName || (isCoop ? (opts.coopRoomName || "Co-op Room") : "My Mine"),
        isCoop,
        coopRoomKey: opts.coopRoomKey || null,
        coopRoomName: opts.coopRoomName || null,
        coopSlot: Number(opts.coopSlot) || 0,
        coopMaxPlayers,
        coopPassword: opts.coopPassword || "",
        coopNickname: opts.coopNickname || "",
        coopLevitated: initLevitated,
        coopHeartClaims: {},
        coopCashGifted: 0,
        coopPingsSent: 0,
        coopSavesCount: 0,
        coopTwoWorlds: false,
        unlockedCoopAch: [],
        blocksBestiary: {},
        sideControlsGuideDone: false,
        sideControlsGuideFadeAt: 0,
        manualSavesCount: 0,
        easyCompleted: false,
        mediumCompleted: false,
        hardCompleted: false,
        extremeCompleted: false,
        canonicalCompleted: false,
        money: TEST_START_CASH,
        totalEarned: 0,
        maxDepthM: 0,
        blocksDug: 0,
        deaths: 0,
        foundHeartRelic: false,
        planetCoreBroken: !!(TEST_EARTH_MAX || IS_FULL_SANDBOX_TEST),
        coreProximityWarned: false,
        spaceUnlocked: spUnlocked,
        usedWalleFlight: !!(TEST_WALLE_USED || IS_FULL_SANDBOX_TEST),
        antipodeMonologueDone: !!(TEST_EARTH_MAX || IS_FULL_SANDBOX_TEST),
        monologueRelockAppliedV1: true,
        spaceUpgradesMigrationV2: true,
        spaceBalanceMigrationV3: true,
        spaceBalanceMigrationV4: true,
        spaceBalanceMigrationV5: true,
        spaceBalanceMigrationV6: true,
        spaceBalanceMigrationV7: true,
        lastTeleportNode: null,
        maxSpaceReach: 1400,
        spaceVisitedBounds: null,
        discoveredCosmicTeleports: {},
        exploredChunks: {},
        currentBodyId: startBody,
        visitedBodies: initVisited,
        coredBodies: (IS_FULL_SANDBOX_TEST && Space) ? Space.SOLAR_BODIES.map((b) => b.id) : (startBody !== "earth" && startBody !== "moon" ? ["moon"] : []),
        bodyTeleports: initTp,
        spaceEdits: {},
        unlockedSpaceAch: [],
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
        consumables: {},
        cargo: [],
        mineralsSold: {},
        mineralsMined: {},
        completedMissions: [],
        cloudSaveCode: null,
        cloudWriteToken: null,
        fuel: TEST_LOW_FUEL ? Math.max(2, fuelTier.maxFuel * 0.05) : fuelTier.maxFuel,
        spaceFuel: spFuelCap,
        hull: hullTier.maxHull,
        heat: 0,
      };
    }

    getTierDef(trackId, lv) {
      const merged = Space ? Space.getMergedTiers(trackId) : (UPGRADE_TRACKS[trackId]?.tiers || []);
      const idx = Math.max(0, Math.min(merged.length - 1, lv || 0));
      return merged[idx] || merged[0] || {};
    }

    getFamilyDef(trackId, lv) {
      const def = this.getTierDef(trackId, lv);
      return (def && def.family && UPGRADE_FAMILIES[def.family]) || getUpgradeFamily(trackId, lv);
    }

    getCargoUsedSlots() {
      let used = 0;
      const cargo = this.state.cargo || [];
      for (let i = 0; i < cargo.length; i++) {
        used += cargo[i]?.slots || 1;
      }
      return used;
    }

    getActiveBody() {
      return Space ? Space.getBody(this.state?.currentBodyId || "earth") : { id: "earth", name: "Earth", radius: 1000, collisionRadius: 1000.5, g0: 1.0, sx: 23481000, sy: 0 };
    }

    get coopPartner() {
      if (!this.coopPlayers || this.coopPlayers.size === 0) return null;
      for (const pt of this.coopPlayers.values()) {
        if (pt && pt.online) return pt;
      }
      return this.coopPlayers.values().next().value || null;
    }

    set coopPartner(val) {
      if (!this.coopPlayers) this.coopPlayers = new Map();
      if (!val) {
        this.coopPlayers.clear();
        return;
      }
      const key = val.slot || 2;
      this.coopPlayers.set(key, val);
    }

    getWorldCols() {
      return (this.world && this.world.cols) ? this.world.cols : GRID_COLS;
    }

    getWorldCenterCol() {
      return (this.world && typeof this.world.centerCol === "number") ? this.world.centerCol : CORE_CENTER.col;
    }

    getBuildingOffset() {
      return (this.world && typeof this.world.buildingOffset === "number") ? this.world.buildingOffset : 0;
    }

    getSurfaceBuildingsShifted() {
      const off = this.getBuildingOffset();
      if (!off) return SURFACE_BUILDINGS;
      return SURFACE_BUILDINGS.map((b) => ({
        ...b,
        colStart: b.colStart + off,
        colEnd: b.colEnd + off,
      }));
    }

    isEarthCoreStrip(c, r) {
      return c >= 0 && c < this.getWorldCols() && r >= 0 && r < GRID_ROWS;
    }

    getDifficultyDef() {
      return DIFFICULTIES[this.state?.difficulty || "canonical"] || DIFFICULTIES.canonical;
    }

    getOreFreqMultiplier() {
      const diff = this.getDifficultyDef();
      const base = diff.oreFreqMult || 1.0;
      const isCoop = !!this.state?.isCoop;
      if (!isCoop) return base;
      const isLegacy2P = !this.state.coopMaxPlayers;
      return getCoopOreMultiplier(base, true, this.state.coopMaxPlayers || 2, isLegacy2P);
    }

    getAdjustedUpgradeCost(rawCost) {
      const c = Math.max(0, Number(rawCost) || 0);
      if (c === 0) return 0;
      const mult = this.getDifficultyDef().upgradeCostMult || 1.0;
      if (mult === 1.0) return Math.round(c);
      return Math.max(1, Math.round(c * mult));
    }

    getAdjustedOreValue(rawVal) {
      const v = Math.max(0, Number(rawVal) || 0);
      if (v === 0) return 0;
      const mult = this.getDifficultyDef().oreValueMult || 1.0;
      if (mult === 1.0) return Math.round(v);
      return Math.max(1, Math.round(v * mult));
    }

    getActiveTile(c, r, bodyId = this.state.currentBodyId) {
      if (bodyId === "earth" && this.isEarthCoreStrip(c, r)) {
        return { type: this.world.getType(c, r), sub: this.world.getSub(c, r) };
      }
      if (!Space) return { type: TILE.EMPTY, sub: 0 };
      const body = Space.getBody(bodyId);
      const edits = this.state.spaceEdits && this.state.spaceEdits[body.id];
      return Space.getPlanetTile(body, c, r, this.world.seed, edits, this.getOreFreqMultiplier());
    }

    setActiveTile(c, r, type, sub = 0, bodyId = this.state.currentBodyId) {
      if (bodyId === "earth" && this.isEarthCoreStrip(c, r)) {
        this.world.setCell(c, r, type, sub);
      } else {
        if (!this.state.spaceEdits) this.state.spaceEdits = {};
        if (!this.state.spaceEdits[bodyId]) this.state.spaceEdits[bodyId] = {};
        this.state.spaceEdits[bodyId][`${c},${r}`] = { type, sub };
        this._spaceEditsVersion++;
      }
      if (this._worldLodBodyId === bodyId && this._worldLodDirtyTiles.length < 4096) {
        this._worldLodDirtyTiles.push([c, r, type, sub]);
      }
      if (this._circMiniBodyId === bodyId && this._circMiniDirtyTiles.length < 4096) {
        this._circMiniDirtyTiles.push([c, r, type, sub]);
      }
      if (this.coopSession && !this._suppressCoopBroadcast) {
        if (this._pendingCoopEdits.length > 0 && this._pendingCoopBodyId !== bodyId) {
          this.flushCoopEdits();
        }
        this._pendingCoopBodyId = bodyId;
        this._pendingCoopEdits.push([c, r, type, sub]);
      }
    }

    flushCoopEdits() {
      if (!this.coopSession || !this._pendingCoopEdits.length) {
        this._pendingCoopEdits = [];
        return;
      }
      const batch = this._pendingCoopEdits;
      const bodyId = this._pendingCoopBodyId || this.state.currentBodyId || "earth";
      this._pendingCoopEdits = [];
      this.coopSession.sendTileEdits(bodyId, batch);
    }

    isOnSurfaceRim(c, r, body = this.getActiveBody()) {
      if (body.id === "earth" && !this.state.spaceUnlocked) {
        return r === -1 || r === GRID_ROWS - 1;
      }
      if (this.isInsideSolidDisk(c, r, body)) return false;
      return (
        this.isInsideSolidDisk(c + 1, r, body) ||
        this.isInsideSolidDisk(c - 1, r, body) ||
        this.isInsideSolidDisk(c, r + 1, body) ||
        this.isInsideSolidDisk(c, r - 1, body)
      );
    }

    getEarthStratumIdx(c, r) {
      return getStratumIndexForEarthCell(c, r, this.getWorldCols(), this.getWorldCenterCol());
    }

    getCurrentStratum() {
      if (this.flight && this.flight.active) return STRATA[0];
      if (this.isStandingOnOuterSurface()) return STRATA[0];
      const body = this.getActiveBody();
      if (body.id === "earth") {
        return STRATA[this.getEarthStratumIdx(this.player.col, this.player.row)];
      }
      return STRATA[0];
    }

    markBodyExploredRect(bodyId, c0, c1, r0, r1) {
      const body = Space ? Space.getBody(bodyId) : null;
      if (!body) return false;
      const cxB = body.id === "earth" ? Space.EARTH_CX : 0;
      const cyB = body.id === "earth" ? Space.EARTH_CY : 0;
      const maxR = (body.id === "earth" ? Space.EARTH_SOLID_R : body.collisionRadius) + 4;
      const sc = Math.floor(c0);
      const ec = Math.floor(c1);
      const sr = Math.floor(r0);
      const er = Math.floor(r1);
      let changed = false;

      if (body.id === "earth") {
        if (this.world.markExploredRect(sc, ec, sr, er)) changed = true;
      }
      if (!this.state.exploredChunks) this.state.exploredChunks = {};
      if (!this.state.exploredChunks[bodyId]) this.state.exploredChunks[bodyId] = {};
      const chunks = this.state.exploredChunks[bodyId];

      const chC0 = sc >> 3;
      const chC1 = ec >> 3;
      const chR0 = sr >> 3;
      const chR1 = er >> 3;
      for (let chR = chR0; chR <= chR1; chR++) {
        const rr0 = Math.max(sr, chR << 3);
        const rr1 = Math.min(er, (chR << 3) + 7);
        for (let chC = chC0; chC <= chC1; chC++) {
          const cc0 = Math.max(sc, chC << 3);
          const cc1 = Math.min(ec, (chC << 3) + 7);
          const midDist = Math.hypot((chC << 3) + 3.5 - cxB, (chR << 3) + 3.5 - cyB);
          if (midDist > maxR + 6) continue;
          const key = `${chC},${chR}`;
          let pair = chunks[key];
          let lo = pair ? (pair[0] >>> 0) : 0;
          let hi = pair ? (pair[1] >>> 0) : 0;
          if (lo === 0xFFFFFFFF && hi === 0xFFFFFFFF) continue;
          let mod = false;
          const baseC = chC << 3;
          const baseR = chR << 3;
          const fullChunk = cc0 === baseC && cc1 === baseC + 7 && rr0 === baseR && rr1 === baseR + 7;
          const hitsCoreStrip = body.id === "earth" && cc1 >= 0 && cc0 < this.getWorldCols() && rr1 >= 0 && rr0 < GRID_ROWS;
          if (fullChunk && !hitsCoreStrip && midDist < maxR - 8) {
            chunks[key] = [0xFFFFFFFF, 0xFFFFFFFF];
            changed = true;
            continue;
          }
          for (let r = rr0; r <= rr1; r++) {
            const bitRow = (r & 7) << 3;
            for (let c = cc0; c <= cc1; c++) {
              if (body.id === "earth" && this.isEarthCoreStrip(c, r)) continue;
              if (Math.hypot(c - cxB, r - cyB) > maxR) continue;
              const bit = bitRow | (c & 7);
              if (bit < 32) {
                const m = (1 << bit) >>> 0;
                if ((lo & m) === 0) { lo = (lo | m) >>> 0; mod = true; }
              } else {
                const m = (1 << (bit - 32)) >>> 0;
                if ((hi & m) === 0) { hi = (hi | m) >>> 0; mod = true; }
              }
            }
          }
          if (mod) {
            chunks[key] = [lo, hi];
            changed = true;
          }
        }
      }
      if (changed) {
        this._spaceExploreVersion++;
        this.markSaveDirty();
      }
      return changed;
    }

    isTileExploredOnBody(bodyId, c, r) {
      if (IS_UNLOCK_ALL_TEST) return true;
      if (bodyId === "earth" && this.isEarthCoreStrip(c, r)) {
        return this.world.isExplored(c, r);
      }
      const chunks = this.state.exploredChunks && this.state.exploredChunks[bodyId];
      if (!chunks) return false;
      const pair = chunks[`${c >> 3},${r >> 3}`];
      if (!pair) return false;
      const bit = ((r & 7) << 3) | (c & 7);
      if (bit < 32) return ((pair[0] >>> 0) & ((1 << bit) >>> 0)) !== 0;
      return ((pair[1] >>> 0) & ((1 << (bit - 32)) >>> 0)) !== 0;
    }

    getMaxAvailableDrillWidth(body = this.getActiveBody()) {
      const stats = this.getStats();
      const rawW = stats.drillWidth || 1;
      const cap = body && body.maxDrillWidth ? body.maxDrillWidth : 5;
      return snapDrillWidthToLadder(Math.min(rawW, cap));
    }

    getEffectiveDrillWidth(body = this.getActiveBody()) {
      const maxAvail = this.getMaxAvailableDrillWidth(body);
      if (this.selectedDrillWidth == null) return maxAvail;
      return Math.min(maxAvail, snapDrillWidthToLadder(this.selectedDrillWidth));
    }

    get mapMode() {
      return this.fullMapOpen ? 2 : (this.cornerMapMode === 0 ? 0 : 1);
    }

    set mapMode(v) {
      const m = Number(v) || 0;
      if (m === 2) {
        this.fullMapOpen = true;
      } else {
        this.fullMapOpen = false;
        this.cornerMapMode = m === 1 ? 2 : 1;
      }
    }

    getNearestPoiDistance(body, c, r) {
      let best = Infinity;
      if (!body || body.id === "earth") {
        // Earth surface buildings shifted for multi-player strip widths
        const blds = this.getSurfaceBuildingsShifted();
        for (let i = 0; i < blds.length; i++) {
          const b = blds[i];
          const dx = c < b.colStart ? b.colStart - c : c > b.colEnd ? c - b.colEnd : 0;
          const dy = Math.abs(r - (-1));
          const d = Math.hypot(dx, dy);
          if (d < best) best = d;
        }
        const disc = Array.isArray(this.state?.discoveredTeleports) ? this.state.discoveredTeleports : [];
        if (this.world && Array.isArray(this.world.teleports)) {
          for (let i = 0; i < this.world.teleports.length; i++) {
            const tp = this.world.teleports[i];
            if (!disc.includes(tp.id)) continue;
            const d = Math.hypot(c - tp.col, r - tp.row);
            if (d < best) best = d;
          }
        }
        if (disc.includes("tp_antipode_surface")) {
          const d = Math.hypot(c - 18, r - (GRID_ROWS - 1));
          if (d < best) best = d;
        }
        if (this.state?.spaceUnlocked && Space) {
          const extras = Space.getEarthExtraTeleports(this.world?.teleports || [], this.world?.seed || 1337);
          for (let i = 0; i < extras.length; i++) {
            const ex = extras[i];
            if (!disc.includes(ex.id)) continue;
            const d = Math.hypot(c - ex.col, r - ex.row);
            if (d < best) best = d;
          }
        }
      } else if (Space) {
        const bTps = Array.isArray(this.state?.bodyTeleports) ? this.state.bodyTeleports : [];
        for (let i = 0; i < bTps.length; i++) {
          const bt = bTps[i];
          if (!bt || bt.bodyId !== body.id) continue;
          const d = Math.hypot(c - bt.c, r - bt.r);
          if (d < best) best = d;
        }
        const discArr = (this.state?.discoveredCosmicTeleports && this.state.discoveredCosmicTeleports[body.id]) || [];
        if (discArr.length > 0) {
          const axisTps = Space.getBodyAxisTeleports(body, this.world?.seed || 1337);
          for (let i = 0; i < axisTps.length; i++) {
            const tp = axisTps[i];
            if (!discArr.includes(tp.id)) continue;
            const d = Math.hypot(c - tp.col, r - tp.row);
            if (d < best) best = d;
          }
        }
      }
      return best;
    }

    adjustSelectedDrillWidth(delta) {
      const maxAvail = this.getMaxAvailableDrillWidth();
      if (maxAvail <= 1) {
        this.selectedDrillWidth = 1;
        return 1;
      }
      const cur = this.getEffectiveDrillWidth();
      const availSteps = DRILL_WIDTH_LADDER.filter((w) => w <= maxAvail);
      if (availSteps.length <= 1) {
        this.selectedDrillWidth = 1;
        return 1;
      }
      let idx = availSteps.indexOf(cur);
      if (idx < 0) idx = availSteps.length - 1;
      const nextIdx = Math.max(0, Math.min(availSteps.length - 1, idx + (delta > 0 ? 1 : -1)));
      const next = availSteps[nextIdx];
      this.selectedDrillWidth = next === maxAvail ? null : next;
      // Do NOT snap worldZoom here — update() animates smoothly (even behind an open shop modal!)
      this.notifyUI("drill_width");
      return next;
    }

    getTargetWorldZoom() {
      const effW = this.getEffectiveDrillWidth();
      if (WIDTH_ZOOM_MAP[effW]) return WIDTH_ZOOM_MAP[effW];
      return Math.max(0.09, (5.5 / 48) * (60 / Math.max(60, effW)));
    }

    getEffectiveMoveSpeed(body, stats) {
      const caps = Space && Space.getBodySpeedCaps
        ? Space.getBodySpeedCaps(body)
        : { surfaceMax: 88, undergroundMax: 24 };
      // Returns underground speed in blocks/sec (Lv.0=1.0 -> 2.27 blk/s, Earth cap 24 blk/s)
      const raw = Math.min(caps.undergroundMax, (stats.moveSpeed || 1) / 0.44);
      const pc = this.player ? this.player.col : 20;
      const pr = this.player ? this.player.row : -1;
      const dPoi = this.getNearestPoiDistance(body, pc, pr);
      if (dPoi < 12) {
        const prec = 8.0;
        if (raw > prec) {
          const t = Math.max(0, Math.min(1, (dPoi - 1.5) / 10.5));
          return Math.min(raw, prec + (caps.undergroundMax - prec) * (t * t));
        }
      }
      return raw;
    }

    getEffectiveSurfaceSpeed(body, stats) {
      const caps = Space && Space.getBodySpeedCaps
        ? Space.getBodySpeedCaps(body)
        : { surfaceMax: 88, undergroundMax: 24 };
      // Returns surface speed in blocks/sec (Lv.0 -> 11.76 blk/s, scales with Drive Engine up to body cap!)
      const raw = Math.min(caps.surfaceMax, 11.76 * Math.pow(Math.max(1, stats.moveSpeed || 1), 0.72));
      const pc = this.player ? this.player.col : 20;
      const pr = this.player ? this.player.row : -1;
      const dPoi = this.getNearestPoiDistance(body, pc, pr);
      if (dPoi < 12) {
        const prec = 12.0;
        if (raw > prec) {
          const t = Math.max(0, Math.min(1, (dPoi - 1.5) / 10.5));
          return Math.min(raw, prec + (caps.surfaceMax - prec) * (t * t));
        }
      }
      return raw;
    }

    getMaxWarpIdx() {
      const stats = this.getStats();
      return stats.maxWarpIdx || 0;
    }

    getBodyQuadrant(c = this.player?.col ?? 20, r = this.player?.row ?? -1, body = this.getActiveBody()) {
      if (body.id === "earth" && !this.state.spaceUnlocked) {
        return r >= 1000 ? "bottom" : "top";
      }
      const cx = body.id === "earth" ? Space.EARTH_CX : 0;
      const cy = body.id === "earth" ? Space.EARTH_CY : 0;
      const dc = c - cx;
      const dr = r - cy;
      if (Math.abs(dr) >= Math.abs(dc)) return dr <= 0 ? "top" : "bottom";
      return dc > 0 ? "right" : "left";
    }

    getQuadrantGravity(quad) {
      if (quad === "bottom") return { gx: 0, gy: -1, rot: Math.PI };
      if (quad === "right") return { gx: -1, gy: 0, rot: Math.PI * 0.5 };
      if (quad === "left") return { gx: 1, gy: 0, rot: -Math.PI * 0.5 };
      return { gx: 0, gy: 1, rot: 0 };
    }

    getBodyCoords() {
      const body = this.getActiveBody();
      const cx = body.id === "earth" ? Space.EARTH_CX : 0;
      const cy = body.id === "earth" ? Space.EARTH_CY : 0;
      const x = this.player ? Math.round(this.player.x / TILE_SIZE - 0.5 - cx) : 0;
      const y = this.player ? Math.round(cy - (this.player.y / TILE_SIZE - 1.0)) : Math.round(body.radius);
      return { x, y, depthM: this.getDepthMeters() };
    }

    getBodySurfaceSkyMask(c, r, body = this.getActiveBody()) {
      if (!Space) return 0;
      const cx = body.id === "earth" ? Space.EARTH_CX : 0;
      const cy = body.id === "earth" ? Space.EARTH_CY : 0;
      const solidR = body.id === "earth" ? Space.EARTH_SOLID_R : body.collisionRadius;
      let mask = 0;
      if (Math.hypot(c - cx, r - 1 - cy) > solidR) mask |= 1;
      if (Math.hypot(c - cx, r + 1 - cy) > solidR) mask |= 2;
      if (Math.hypot(c - 1 - cx, r - cy) > solidR) mask |= 4;
      if (Math.hypot(c + 1 - cx, r - cy) > solidR) mask |= 8;
      return mask;
    }

    isInsideSolidDisk(c, r, body = this.getActiveBody()) {
      const cx = body.id === "earth" ? Space.EARTH_CX : 0;
      const cy = body.id === "earth" ? Space.EARTH_CY : 0;
      const solidR = body.id === "earth" ? Space.EARTH_SOLID_R : body.collisionRadius;
      return Math.hypot(c - cx, r - cy) <= solidR;
    }

    cancelIdleAndLevitation() {
      this.antipodeIdleTimer = 0;
      this.levitateActive = false;
      if (this.speech && (this.speech.text || this.speech.lastIdx >= 0)) {
        this.speech.text = "";
        this.speech.shownChars = 0;
        this.speech.charTimer = 0;
        this.speech.holdTimer = 0;
        this.speech.lastIdx = -1;
      }
    }

    dissolveEarthSideWalls() {
      const wCols = this.getWorldCols();
      for (let r = 0; r < GRID_ROWS - 1; r++) {
        if (this.world.getType(0, r) === TILE.BEDROCK) this.world.setCell(0, r, TILE.DIRT, 0);
        if (this.world.getType(wCols - 1, r) === TILE.BEDROCK) this.world.setCell(wCols - 1, r, TILE.DIRT, 0);
      }
      // Antipode sky row corners must remain open sky, never dirt
      if (this.world.getType(0, GRID_ROWS - 1) !== TILE.TELEPORT) this.world.setCell(0, GRID_ROWS - 1, TILE.EMPTY, 0);
      if (this.world.getType(wCols - 1, GRID_ROWS - 1) !== TILE.TELEPORT) this.world.setCell(wCols - 1, GRID_ROWS - 1, TILE.EMPTY, 0);
    }

    restoreEarthSideWalls() {
      const wCols = this.getWorldCols();
      for (let r = 0; r < GRID_ROWS - 1; r++) {
        this.world.setCell(0, r, TILE.BEDROCK, 0);
        this.world.setCell(wCols - 1, r, TILE.BEDROCK, 0);
      }
      if (this.world.getType(0, GRID_ROWS - 1) !== TILE.TELEPORT) this.world.setCell(0, GRID_ROWS - 1, TILE.EMPTY, 0);
      if (this.world.getType(wCols - 1, GRID_ROWS - 1) !== TILE.TELEPORT) this.world.setCell(wCols - 1, GRID_ROWS - 1, TILE.EMPTY, 0);
    }

    triggerSpaceSecretUnlock() {
      if (this.state.spaceUnlocked) return;
      const diff = this.getDifficultyDef();
      this.state.antipodeMonologueDone = true;
      this.levitateActive = true;
      this.levitateHeight = 0;
      this.speech = {
        text: ANTIPODE_LEVITATE_LINE,
        shownChars: 0,
        charTimer: 0,
        holdTimer: 7.5,
        lastIdx: ANTIPODE_DIALOGUES.length,
      };
      sound.playLevitate();
      this.spawnParticles(this.player.x, this.player.y, "#00e5a0", 28, 170);
      this.spawnParticles(this.player.x, this.player.y, "#fde047", 20, 140);
      this.spawnFloatText(this.player.x, this.player.y + 36, "WEIGHTLESS ANOMALY!", "#00e5a0");

      // Item #14: All Solo & Co-op difficulties unlock full Solar System after 5-min levitation!
      // Co-op Levitation: ALL registered players in the room (1..maxPlayers) must levitate to unlock 2D Earth & Moon!
      if (this.state.isCoop) {
        const maxP = this.state.coopMaxPlayers || 2;
        if (!this.state.coopLevitated) this.state.coopLevitated = {};
        const mySlot = this.state.coopSlot || 1;
        this.state.coopLevitated[mySlot] = true;
        if (this.coopSession && !this._suppressCoopBroadcast) {
          this.coopSession.sendSharedEvent("levitation_done", { slot: mySlot });
        }
        let allDone = true;
        for (let s = 1; s <= maxP; s++) {
          if (!this.state.coopLevitated[s]) {
            allDone = false;
            break;
          }
        }
        if (!allDone) {
          this.toast(
            "Levitation Achieved!",
            "Waiting for all Co-op teammates to levitate at 10,000m (5 min) to unlock 2D Earth & Moon for everyone!",
            "good",
            9000
          );
          this.checkAchievements(false);
          this.markSaveDirty();
          this.notifyUI("coop_levitate");
          return;
        }
      }

      this.completeSpaceUnlock();
    }

    completeSpaceUnlock() {
      if (this.state.spaceUnlocked) return;
      this.state.spaceUnlocked = true;
      this.state.antipodeMonologueDone = true;
      this.dissolveEarthSideWalls();
      if (Space) Space.getEarthExtraTeleports(this.world.teleports, this.world.seed);
      this.toast(
        "SECRET DISCOVERED: PLANETARY GRAVITY SHIFT!",
        "The globe has expanded into 2D space — inspect WALL-E Extinguisher Flight in the Garage!",
        "good",
        9000
      );
      this.checkAchievements(false);
      this.markSaveDirty();
      this.notifyUI("space_unlock");
    }

    invalidateStats() {
      this.stateRevision++;
      this.saveDirty = true;
    }

    markSaveDirty() {
      this.saveDirty = true;
    }

    resetState(regenerateWorld = true, opts = {}) {
      this.setMapMode(0);
      this.state = this.createInitialState(opts);
      this.achBits = new Uint8Array(Ach.BITFIELD_BYTES);
      this.achUnlockedSet = new Set();
      this.achUnlockedCount = 0;
      this.lastAchCheckDepth = 0;
      this.selectedDrillWidth = null;
      this.cornerMapZoomLv = 0;
      this.earthGlobeFirstSeenAt = null;
      this.landingSettleTimer = 0;
      this.shakeTimer = 0;
      this.shakeMag = 0;
      this.keys = {};
      this.suppressedKeys = {};
      this.lastDir = null;
      this.pendingFloatQueue = [];
      this.pendingFloatTimer = 0;
      this.coopOreRegenTimer = 0;
      this.undergroundTunnelRunTime = 0;
      this.sideGuideState = {
        active: false,
        quad: "top",
        primaryPressed: false,
        fadeTimer: 0,
        dismissed: false,
      };
      this._chunkListCache.clear();
      if (this._bodyOverviewCache) this._bodyOverviewCache.clear();
      this._spaceExploreVersion++;
      this._spaceEditsVersion++;
      this._minimapKey = "";
      this._fullMapKey = "";
      this._circMapKey = "";
      this._circMiniKey = "";
      this._worldLodKey = "";
      this._sparseMapKey = "";
      this.lastSaveBytes = 0;
      this.lastSavedTime = 0;
      this.saveDirty = true;
      this.invalidateStats();
      const targetCols = opts.worldCols
        ? Math.max(GRID_COLS, Math.min(168, Math.floor(opts.worldCols)))
        : (this.state.isCoop && this.state.coopMaxPlayers ? getCoopStripCols(this.state.coopMaxPlayers) : GRID_COLS);
      const maxPForGen = this.state.isCoop ? (this.state.coopMaxPlayers || 2) : 1;
      if (regenerateWorld) {
        this.world.generate(Date.now(), this.getOreFreqMultiplier(), targetCols, maxPForGen);
      } else if (this.world && this.world.resizeCols && this.world.cols !== targetCols) {
        this.world.resizeCols(targetCols);
      }
      // Item #3: strictly clamp fuel, hull, spaceFuel to exact new rig tier stats!
      const freshStats = this.getStats();
      this.state.fuel = TEST_LOW_FUEL ? Math.max(2, freshStats.maxFuel * 0.05) : freshStats.maxFuel;
      this.state.hull = freshStats.maxHull;
      this.state.spaceFuel = freshStats.maxSpaceFuel;
      if (this.state.spaceUnlocked) {
        this.dissolveEarthSideWalls();
      }
      if (Space) Space.getEarthExtraTeleports(this.world.teleports, this.world.seed);
      const unlockAllTest = !!(IS_UNLOCK_ALL_TEST && Space);
      if (unlockAllTest) {
        if (this.world.explored) this.world.explored.fill(255);
        this.world.maxExploredRow = GRID_ROWS - 1;
        this.world.version++;
        const allBodies = Space.SOLAR_BODIES;
        this.state.visitedBodies = allBodies.map((b) => b.id);
        if (IS_FULL_SANDBOX_TEST) {
          this.state.coredBodies = allBodies.map((b) => b.id);
          this.state.planetCoreBroken = true;
          this.state.spaceUnlocked = true;
        }
        this.state.bodyTeleports = allBodies
          .filter((b) => b.id !== "earth")
          .map((b) => ({
            bodyId: b.id,
            name: b.name,
            c: 0,
            r: -Math.ceil(b.collisionRadius),
            padC: 0,
            padR: -Math.ceil(b.collisionRadius),
          }));
        const discEarth = new Set(TELEPORT_GATES.map((g) => g.id));
        discEarth.add("tp_antipode_surface");
        const extras = Space.getEarthExtraTeleports(this.world.teleports, this.world.seed);
        for (let i = 0; i < extras.length; i++) discEarth.add(extras[i].id);
        this.state.discoveredTeleports = Array.from(discEarth);
        const discCosmic = {};
        for (let i = 0; i < allBodies.length; i++) {
          const b = allBodies[i];
          if (b.id === "earth" || b.radius < 200) continue;
          const axisTps = Space.getBodyAxisTeleports(b, this.world.seed);
          if (axisTps.length > 0) discCosmic[b.id] = axisTps.map((t) => t.id);
        }
        this.state.discoveredCosmicTeleports = discCosmic;
      }
      this.cancelIdleAndLevitation();
      this.lastDigAt = -999;
      this.resetPlayerToSurface();
      this.worldZoom = this.getTargetWorldZoom();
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
            this.toast(`${a.name}`, `[${Ach.ACH_TIERS[a.tier].name}] ${a.desc}`, "good");
          } else {
            const top = unlocked[unlocked.length - 1];
            this.toast(`+${unlocked.length} Achievements Unlocked!`, `Latest: ${top.name} (${this.achUnlockedCount}/1,000)`, "good");
          }
          this.notifyUI("achievements");
        }
      } else {
        this.achUnlockedCount = Ach.countUnlocked(this.achBits);
      }
      return unlocked;
    }

    resetPlayerToSurface() {
      const bodyId = this.state?.currentBodyId || "earth";
      const body = Space ? Space.getBody(bodyId) : null;
      this.flight.active = false;
      this.flight.vx = 0;
      this.flight.vy = 0;
      this.flight.warpIdx = 0;
      this.spaceFall.active = false;
      this.spaceFall.vy = 0;

      let startRow = -1;
      let startCol = 20;
      if (bodyId === "earth") {
        startRow = IS_TEST_MODE && (TEST_SPACE_UNLOCKED ? (new URLSearchParams(window.location.search).has("row")) : TEST_START_ROW >= 0) ? TEST_START_ROW : -1;
        startCol = IS_TEST_MODE && (TEST_SPACE_UNLOCKED ? (new URLSearchParams(window.location.search).has("col")) : TEST_START_ROW >= 0) ? TEST_START_COL : 20;
        if (this.isEarthCoreStrip(startCol, startRow) && startRow >= 0 && startRow < GRID_ROWS - 1) {
          const curT = this.world.getType(startCol, startRow);
          if (curT !== TILE.TELEPORT && curT !== TILE.CORE) {
            this.world.setCell(startCol, startRow, TILE.EMPTY, 0);
          }
        }
      } else if (body) {
        startCol = 0;
        startRow = -Math.ceil(body.collisionRadius);
      }

      this.player = {
        col: startCol,
        row: startRow,
        x: (startCol + 0.5) * TILE_SIZE,
        y: (startRow + 1) * TILE_SIZE,
        facing: 1,
        aimDir: "right",
        treadPhase: 0,
        step: null,
        freshPressDir: null,
        freshPressCol: -999,
        freshPressRow: -999,
        pathDir: null,
        clearedOnPath: false,
        digHoldDir: null,
        digHoldTimer: 0,
        digHoldTargetCol: null,
        digHoldTargetRow: null,
        deniedCooldown: 0,
        fuelOutTimer: 0,
        nearBuilding: null,
        teleportFlash: 0,
      };
      this.camX = this.player.x - this.canvas.width * 0.5;
      this.camY = startRow < 0 ? this.player.y - this.canvas.height * 0.48 : this.player.y - this.canvas.height * 0.52;
      this.lastDigAt = -999;
      this.lowFuelDigContinuous = false;
      this.revealCurrentVision();
    }

    cancelCurrentDig(newDir = null) {
      const stp = this.player.step;
      if (!stp || !stp.isDig) return false;
      const oldDir = stp.dir;
      this.player.x = stp.startX;
      this.player.y = stp.startY;
      this.player.step = null;
      this.lastDigAt = this.time;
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
      this.lowFuelDigContinuous = false;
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
      this.player.digHoldTargetCol = null;
      this.player.digHoldTargetRow = null;
    }

    clearPathState() {
      this.player.pathDir = null;
      this.player.clearedOnPath = false;
      this.lowFuelDigContinuous = false;
    }

    getStats() {
      if (this._cachedStats && this._statsVersion === this.stateRevision) {
        this._statsHits++;
        return this._cachedStats;
      }
      const u = this.state.upgrades;
      const drill = this.getTierDef("drill", u.drill);
      const fuel = this.getTierDef("fuel", u.fuel);
      const cargo = this.getTierDef("cargo", u.cargo);
      const engine = this.getTierDef("engine", u.engine);
      const hull = this.getTierDef("hull", u.hull);
      const cooler = this.getTierDef("cooler", u.cooler);
      const tpScanner = UPGRADE_TRACKS.tpScanner.tiers[Math.min(UPGRADE_TRACKS.tpScanner.tiers.length - 1, u.tpScanner || 0)] || UPGRADE_TRACKS.tpScanner.tiers[0];
      const walle = this.getTierDef("walleFlight", u.walleFlight || 0);
      const spEng = this.getTierDef("spaceEngine", u.spaceEngine || 0);
      const spFuel = this.getTierDef("spaceFuel", u.spaceFuel || 0);
      const spWarp = this.getTierDef("spaceWarp", u.spaceWarp || 0);

      this._cachedStats = {
        drillSpeed: drill.speed,
        drillWidth: drill.digWidth || 1,
        canBreakBoulder: drill.boulder,
        maxFuel: fuel.maxFuel,
        maxSpaceFuel: walle.canFly ? (spFuel.maxSpaceFuel || 20) : 0,
        maxCargo: cargo.capacity,
        moveSpeed: engine.moveSpeed,
        surfaceSpeed: engine.surfaceSpeed || engine.moveSpeed,
        fuelEff: engine.fuelEff,
        maxHull: hull.maxHull,
        safeDepth: cooler.safeDepth,
        lavaMult: cooler.lavaMult,
        canFly: !!walle.canFly,
        thrust: walle.canFly ? (spEng.thrust || 6.10) : 0,
        maxWarpIdx: walle.canFly ? (spWarp.maxWarpIdx || 0) : 0,
        maxWarp: walle.canFly ? (spWarp.maxWarp || 1) : 1,
        solarShield: !!cooler.solarShield,
        solarHull: !!hull.solarHull,
        mapExtraTiles: 0,
        tpScanLevel: tpScanner.maxGate,
      };
      this._statsVersion = this.stateRevision;
      return this._cachedStats;
    }

    discoverTeleportAt(c, r) {
      const activeBody = this.getActiveBody();
      if (activeBody.id === "earth") {
        // South Antipode Surface Gate (18, 1999)
        if (this.isEarthCoreStrip(c, r) && this.world.getType(c, r) === TILE.TELEPORT && this.world.getSub(c, r) === 99) {
          if (!Array.isArray(this.state.discoveredTeleports)) this.state.discoveredTeleports = [];
          if (!this.state.discoveredTeleports.includes("tp_antipode_surface")) {
            this.state.discoveredTeleports.push("tp_antipode_surface");
            sound.playUpgrade();
            const wx = (c + 0.5) * TILE_SIZE;
            const wy = (r + 0.5) * TILE_SIZE;
            this.spawnParticles(wx, wy, "#e879f9", 18, 170);
            this.spawnFloatText(wx, wy + 20, "ANTIPODE GATE LINKED!", "#e879f9");
            this.toast("South Antipode Gate Activated!", "South Antipode Surface Gate (10,000m) linked to Fast Travel Network!", "good");
            if (this.coopSession && !this._suppressCoopBroadcast) this.coopSession.sendSharedEvent("teleport_discovered", { bodyId: "earth", tpId: "tp_antipode_surface" });
            this.markSaveDirty();
          }
          return { id: "tp_antipode_surface", name: "South Antipode Surface Gate", col: c, row: r, index: 99, isSurface: true };
        }
        // Horizontal East/West & Equatorial Surface gates post-unlock
        if (this.state.spaceUnlocked && Space) {
          const xTp = Space.getEarthExtraTeleportAt(c, r, this.world.teleports, this.world.seed);
          if (xTp) {
            if (!Array.isArray(this.state.discoveredTeleports)) this.state.discoveredTeleports = [];
            if (!this.state.discoveredTeleports.includes(xTp.id)) {
              this.state.discoveredTeleports.push(xTp.id);
              sound.playUpgrade();
              const wx = (c + 0.5) * TILE_SIZE;
              const wy = (r + 0.5) * TILE_SIZE;
              this.spawnParticles(wx, wy, "#e879f9", 18, 170);
              this.spawnFloatText(wx, wy - 16, `${xTp.name.toUpperCase()} LINKED!`, "#e879f9");
              this.toast("Teleport Gate Activated!", `${xTp.name} added to Fast Travel Network!`, "good");
              if (this.coopSession && !this._suppressCoopBroadcast) this.coopSession.sendSharedEvent("teleport_discovered", { bodyId: "earth", tpId: xTp.id });
              this.markSaveDirty();
            }
            return xTp;
          }
        }
        if (!this.isEarthCoreStrip(c, r) || this.world.getType(c, r) !== TILE.TELEPORT) return null;
        const gate = this.world.getTeleportBySub(this.world.getSub(c, r));
        if (!gate) return null;
        if (!Array.isArray(this.state.discoveredTeleports)) this.state.discoveredTeleports = [];
        if (!this.state.discoveredTeleports.includes(gate.id)) {
          this.state.discoveredTeleports.push(gate.id);
          sound.playUpgrade();
          const wx = (c + 0.5) * TILE_SIZE;
          const wy = (r + 0.5) * TILE_SIZE;
          this.spawnParticles(wx, wy, "#e879f9", 18, 170);
          this.spawnParticles(wx, wy, "#22d3ee", 14, 150);
          this.spawnFloatText(wx, wy - 16, `${gate.name.toUpperCase()} LINKED!`, "#e879f9");
          this.toast("Teleport Gate Activated!", `${gate.name} added to your Fast Travel Network!`, "good");
          this.checkAchievements(false);
          if (this.coopSession && !this._suppressCoopBroadcast) this.coopSession.sendSharedEvent("teleport_discovered", { bodyId: "earth", tpId: gate.id });
          this.markSaveDirty();
        }
        return gate;
      }

      // Non-Earth 4-axis underground teleports
      if (Space) {
        const cTp = Space.getBodyAxisTeleportAt(activeBody, c, r, this.world.seed);
        if (cTp) {
          if (!this.state.discoveredCosmicTeleports) this.state.discoveredCosmicTeleports = {};
          if (!Array.isArray(this.state.discoveredCosmicTeleports[activeBody.id])) {
            this.state.discoveredCosmicTeleports[activeBody.id] = [];
          }
          const arr = this.state.discoveredCosmicTeleports[activeBody.id];
          if (!arr.includes(cTp.id)) {
            arr.push(cTp.id);
            sound.playUpgrade();
            const wx = (c + 0.5) * TILE_SIZE;
            const wy = (r + 0.5) * TILE_SIZE;
            this.spawnParticles(wx, wy, "#e879f9", 18, 170);
            this.spawnFloatText(wx, wy - 16, `${cTp.name.toUpperCase()} LINKED!`, "#e879f9");
            this.toast("Gate Linked!", `${cTp.name} added to Fast Travel Network!`, "good");
            if (this.coopSession && !this._suppressCoopBroadcast) this.coopSession.sendSharedEvent("teleport_discovered", { bodyId: activeBody.id, tpId: cTp.id });
            this.markSaveDirty();
          }
          return cTp;
        }
      }
      return null;
    }

    getAvailableTeleportNodes() {
      const nodes = [
        {
          id: "surface",
          name: "Earth Surface Teleport Hub",
          depthM: 0,
          coreDepthM: 0,
          col: 2,
          row: -1,
          index: 0,
          isSurface: true,
          bodyId: "earth",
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
            bodyId: "earth",
          });
        }
      }
      if (discovered.includes("tp_antipode_surface")) {
        nodes.push({
          id: "tp_antipode_surface",
          name: "South Antipode Surface Gate (Bottom)",
          depthM: 10000,
          coreDepthM: 0,
          col: 18,
          row: GRID_ROWS - 1,
          index: 99,
          tier: 1,
          isSurface: true,
          bodyId: "earth",
        });
      }
      if (this.state.spaceUnlocked && Space) {
        const extras = Space.getEarthExtraTeleports(this.world.teleports, this.world.seed);
        for (let i = 0; i < extras.length; i++) {
          const ex = extras[i];
          if (discovered.includes(ex.id)) {
            nodes.push({
              id: ex.id,
              name: ex.name,
              depthM: ex.depthM,
              coreDepthM: Math.max(0, 5000 - ex.depthM),
              col: ex.col,
              row: ex.row,
              index: ex.index,
              tier: ex.tier,
              isSurface: !!ex.isSurface,
              bodyId: "earth",
            });
          }
        }
      }
      const bTps = Array.isArray(this.state.bodyTeleports) ? this.state.bodyTeleports : [];
      for (let i = 0; i < bTps.length; i++) {
        const bt = bTps[i];
        if (!bt || bt.bodyId === "earth") continue;
        nodes.push({
          id: `body:${bt.bodyId}`,
          name: `${bt.name} Surface Gate`,
          depthM: 0,
          coreDepthM: 0,
          col: bt.c,
          row: bt.r,
          index: 100 + i,
          isSurface: true,
          isSpaceGate: true,
          bodyId: bt.bodyId,
        });
      }
      // Include discovered 4-axis underground & surface rim gates across ALL bodies
      if (Space && this.state.discoveredCosmicTeleports && typeof this.state.discoveredCosmicTeleports === "object") {
        const bodyIds = Object.keys(this.state.discoveredCosmicTeleports);
        for (let bi = 0; bi < bodyIds.length; bi++) {
          const bid = bodyIds[bi];
          if (bid === "earth") continue;
          const bObj = Space.getBody(bid);
          if (!bObj) continue;
          const bodyDisc = Array.isArray(this.state.discoveredCosmicTeleports[bid]) ? this.state.discoveredCosmicTeleports[bid] : [];
          if (bodyDisc.length === 0) continue;
          const axisTps = Space.getBodyAxisTeleports(bObj, this.world.seed);
          for (let i = 0; i < axisTps.length; i++) {
            const ct = axisTps[i];
            if (!bodyDisc.includes(ct.id)) continue;
            // Deduplicate co-located body:<bid> landing pad vs cosmic:<bid>:ctp_<bid>_surf_* (fixes Pluto & Moon!)
            const dupLanding = ct.isSurface && bTps.some((bt) => bt && bt.bodyId === bid && bt.c === ct.col && bt.r === ct.row);
            if (dupLanding) continue;
            nodes.push({
              id: `cosmic:${bid}:${ct.id}`,
              name: ct.name,
              depthM: ct.depthM,
              coreDepthM: ct.depthM,
              col: ct.col,
              row: ct.row,
              index: 200 + bObj.idx * 100 + ct.index,
              tier: ct.tier,
              isSurface: !!ct.isSurface,
              bodyId: bid,
            });
          }
        }
      }
      return nodes.sort((a, b) => a.index - b.index);
    }

    warpToTeleportNode(targetId) {
      let destCol = 2;
      let destRow = -1;
      let destLabel = "Earth Surface Teleport Hub";
      let destBodyId = "earth";

      if (typeof targetId === "string" && targetId.startsWith("body:")) {
        destBodyId = targetId.slice(5);
        const body = Space ? Space.getBody(destBodyId) : null;
        if (!body) return false;
        const bt = Array.isArray(this.state.bodyTeleports)
          ? this.state.bodyTeleports.find((t) => t.bodyId === destBodyId)
          : null;
        destCol = bt && typeof bt.c === "number" ? bt.c : 0;
        destRow = bt && typeof bt.r === "number" ? bt.r : -Math.ceil(body.collisionRadius);
        this.setActiveTile(destCol, destRow, TILE.TELEPORT, 100 + body.idx, destBodyId);
        if (bt) {
          bt.padC = destCol;
          bt.padR = destRow;
        }
        destLabel = `${body.name} Surface Gate`;
        this.state.heat = 0;
      } else if (typeof targetId === "string" && targetId.startsWith("cosmic:")) {
        const parts = targetId.split(":");
        destBodyId = parts[1];
        const gateId = parts.slice(2).join(":");
        const body = Space ? Space.getBody(destBodyId) : null;
        if (!body) return false;
        const ct = Space.getBodyAxisTeleports(body, this.world.seed).find((t) => t.id === gateId);
        if (!ct) return false;
        destCol = ct.col;
        destRow = ct.row;
        destLabel = ct.name;
      } else if (targetId === "tp_antipode_surface") {
        destCol = 18;
        destRow = GRID_ROWS - 1;
        destLabel = "South Antipode Surface Gate";
        this.state.heat = 0;
      } else if (typeof targetId === "string" && (targetId.startsWith("tp_w_") || targetId.startsWith("tp_e_") || targetId === "tp_west_surface" || targetId === "tp_east_surface")) {
        const ex = Space ? Space.getEarthExtraTeleports(this.world.teleports, this.world.seed).find((t) => t.id === targetId) : null;
        if (!ex) return false;
        destCol = ex.col;
        destRow = ex.row;
        destLabel = ex.name;
        if (ex.isSurface) this.state.heat = 0;
      } else if (targetId !== "surface") {
        const gate = this.world.getTeleportById(targetId);
        if (!gate) return false;
        destCol = gate.col;
        destRow = gate.row;
        destLabel = gate.name;
        this.discoverTeleportAt(destCol, destRow);
      } else {
        this.state.heat = 0;
      }

      this.cancelIdleAndLevitation();
      this.state.currentBodyId = destBodyId;
      this.flight.active = false;
      this.flight.vx = 0;
      this.flight.vy = 0;
      this.flight.warpIdx = 0;
      this.spaceFall.active = false;

      this.player.col = destCol;
      this.player.row = destRow;
      this.player.x = (destCol + 0.5) * TILE_SIZE;
      this.player.y = (destRow + 1) * TILE_SIZE;
      this.player.step = null;
      this.player.freshPressDir = null;
      this.recordLastTeleport(destBodyId, destCol, destRow, destLabel, targetId);
      this.clearPathState();
      this.clearDigHold();
      this.player.teleportFlash = 0.65;
      this.worldZoom = this.getTargetWorldZoom();

      const viewW = this.canvas.width / this.worldZoom;
      const viewH = this.canvas.height / this.worldZoom;
      if (destBodyId === "earth" && !this.state.spaceUnlocked) {
        const worldW = this.getWorldCols() * TILE_SIZE;
        const worldH = GRID_ROWS * TILE_SIZE;
        const maxCamX = Math.max(0, worldW - viewW);
        const maxCamY = Math.max(0, worldH - viewH);
        const targetCamX = this.player.x - viewW * 0.5;
        const targetCamY = destRow === -1 ? -viewH * 0.45 : this.player.y - viewH * 0.52;
        this.camX = worldW <= viewW ? (worldW - viewW) * 0.5 : Math.max(0, Math.min(maxCamX, targetCamX));
        this.camY = Math.max(-320, Math.min(maxCamY, targetCamY));
        this.revealCurrentVision();
      } else {
        this.camX = this.player.x - viewW * 0.5;
        this.camY = this.player.y - viewH * 0.5;
        this.revealCurrentVision();
      }

      let near = null;
      if (destBodyId !== "earth") {
        const body = Space.getBody(destBodyId);
        near = {
          id: "teleport",
          gateId: targetId.startsWith("cosmic:") ? targetId : `body:${destBodyId}`,
          label: `${body.name.toUpperCase()} TELEPORT GATE`,
          subtitle: "Cosmic Fast Travel",
          color: "#e879f9",
        };
      } else if (destRow === -1 && this.isEarthCoreStrip(destCol, 0)) {
        const rigCol = this.player.col + 0.5;
        const blds = this.getSurfaceBuildingsShifted();
        for (let i = 0; i < blds.length; i++) {
          const b = blds[i];
          if (rigCol >= b.colStart && rigCol <= b.colEnd + 1) {
            near = b;
            break;
          }
        }
      } else if (destRow === GRID_ROWS - 1 && destCol === 18) {
        near = {
          id: "teleport",
          gateId: "tp_antipode_surface",
          label: "SOUTH ANTIPODE SURFACE GATE",
          subtitle: "Teleport Network",
          color: "#e879f9",
        };
      } else if (this.isEarthCoreStrip(destCol, destRow) && this.world.getType(destCol, destRow) === TILE.TELEPORT) {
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
      } else if (this.state.spaceUnlocked && Space) {
        const xTp = Space.getEarthExtraTeleportAt(destCol, destRow, this.world.teleports, this.world.seed);
        if (xTp) {
          near = {
            id: "teleport",
            gateId: xTp.id,
            label: xTp.name.toUpperCase(),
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
      this.toast("Warped!", `Arrived at ${destLabel}.`, "good");
      this.state.warpsCount = (this.state.warpsCount || 0) + 1;
      this.checkAchievements(false);
      this.markSaveDirty();
      this.notifyUI("warp");
      return true;
    }

    getClosestTrackedTeleport() {
      const stats = this.getStats();
      const maxGate = stats.tpScanLevel || 0;
      if (maxGate <= 0) return null;
      const activeBody = this.getActiveBody();
      const pc = this.player.col;
      const pr = this.player.row;

      let pool = [];
      if (activeBody.id === "earth") {
        pool = this.world.teleports ? this.world.teleports.slice() : [];
        if (this.state.spaceUnlocked && Space) {
          const extras = Space.getEarthExtraTeleports(this.world.teleports, this.world.seed);
          for (let i = 0; i < extras.length; i++) {
            if (!extras[i].isSurface) pool.push(extras[i]);
          }
        }
      } else if (Space) {
        // Non-Earth corner minimap shows ONLY already-discovered gates on THIS body (never off-planet portals)
        const discArr = (this.state.discoveredCosmicTeleports && this.state.discoveredCosmicTeleports[activeBody.id]) || [];
        const axisTps = Space.getBodyAxisTeleports(activeBody, this.world.seed);
        pool = axisTps.filter((tp) => discArr.includes(tp.id));
        const bTp = Array.isArray(this.state.bodyTeleports)
          ? this.state.bodyTeleports.find((t) => t.bodyId === activeBody.id)
          : null;
        if (bTp && Math.hypot(bTp.c - pc, bTp.r - pr) > 2) {
          pool.push({ id: `body:${activeBody.id}`, col: bTp.c, row: bTp.r, tier: 0, index: 0, name: `${activeBody.name} Surface Gate` });
        }
      }

      if (pool.length === 0) return null;
      let best = null;
      let bestDist = Infinity;
      for (let i = 0; i < pool.length; i++) {
        const tp = pool[i];
        if (activeBody.id === "earth") {
          const gateTier = tp.tier || tp.index;
          if (gateTier > maxGate) continue;
        }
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
      const z = this.worldZoom || 1;
      const viewW = W / z;
      const viewH = H / z;
      const stats = this.getStats();
      const rawExtra = stats.mapExtraTiles || 0;
      const extra = rawExtra >= GRID_ROWS ? 48 : Math.min(48, rawExtra);
      const activeBody = this.getActiveBody();
      if (activeBody.id === "earth" && !this.state.spaceUnlocked) {
        if (cy + viewH <= 0) return;
        const wCols = this.getWorldCols();
        const screenC0 = Math.max(0, Math.min(wCols - 1, Math.floor(cx / TILE_SIZE) - extra));
        const screenC1 = Math.max(screenC0, Math.min(wCols - 1, Math.floor((cx + viewW - 1) / TILE_SIZE) + extra));
        const screenR0 = Math.max(0, Math.min(GRID_ROWS - 1, Math.floor(cy / TILE_SIZE) - extra));
        const screenR1 = Math.max(screenR0, Math.min(GRID_ROWS - 1, Math.floor((cy + viewH - 1) / TILE_SIZE) + extra));
        if (this.world.markExploredRect(screenC0, screenC1, screenR0, screenR1)) {
          this.markSaveDirty();
        }
        return;
      }
      const c0 = Math.floor(cx / TILE_SIZE) - extra;
      const c1 = Math.floor((cx + viewW - 1) / TILE_SIZE) + extra;
      const r0 = Math.floor(cy / TILE_SIZE) - extra;
      const r1 = Math.floor((cy + viewH - 1) / TILE_SIZE) + extra;
      this.markBodyExploredRect(activeBody.id, c0, c1, r0, r1);
    }

    getMapBounds(cx = this.camX, cy = this.camY, W = this.canvas.width, H = this.canvas.height, stats = this.getStats()) {
      const z = this.worldZoom || 1;
      const viewW = W / z;
      const viewH = H / z;
      const wCols = this.getWorldCols();
      const screenC0 = Math.max(0, Math.min(wCols - 1, Math.floor(cx / TILE_SIZE)));
      const screenC1 = Math.max(screenC0, Math.min(wCols - 1, Math.floor((cx + viewW - 1) / TILE_SIZE)));
      const rawScreenR0 = Math.floor(cy / TILE_SIZE);
      const rawScreenR1 = Math.floor((cy + viewH - 1) / TILE_SIZE);
      const screenR0 = Math.max(0, Math.min(GRID_ROWS - 1, rawScreenR0));
      const screenR1 = Math.max(screenR0, Math.min(GRID_ROWS - 1, rawScreenR1));

      const extra = 2200;
      const isFull = true;
      const visC0 = isFull ? 0 : Math.max(0, screenC0 - extra);
      const visC1 = isFull ? wCols - 1 : Math.min(wCols - 1, screenC1 + extra);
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

    setFullMapOpen(open) {
      const next = !!open;
      const prev = !!this.fullMapOpen;
      this.fullMapOpen = next;
      this.fullMapScrollHoldTime = 0;
      this.fullMapScrollDir = 0;
      this.fullMapWheelVel = 0;
      this.fullMapWheelStreak = 0;
      this.fullMapWheelHold = 0;
      this.fullMapWheelLastAt = 0;
      this.fullMapWheelLastDir = 0;
      if (prev !== next) {
        this.keys = {};
        this.clearPathState();
        this.clearDigHold();
      }
      if (next) {
        this.fullMapCellPx = 0;
        if (this.state.spaceUnlocked || this.flight.active || this.getActiveBody().id !== "earth") {
          const activeBody = this.getActiveBody();
          if (this.flight.active) {
            this.fullMapCenterUX = this.flight.x;
            this.fullMapCenterUY = this.flight.y;
            this.fullMapZoomPx = Math.max(this.getMinFullMapZoom(), Math.min(0.06, 220 / Math.max(10000, this.state.maxSpaceReach || 60000)));
          } else {
            const pPos = this.getGlobalCoordsForTile(this.player.col, this.player.row, activeBody.id);
            this.fullMapCenterUX = pPos.ux;
            this.fullMapCenterUY = pPos.uy;
            this.fullMapZoomPx = Math.max(this.getMinFullMapZoom(), Math.min(this.getMaxFullMapZoom(), 10));
          }
        } else {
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
        }
      } else {
        this._fullMapCanvas = null;
        this._fullMapCtx = null;
        this._fullMapImg = null;
        this._fullMapKey = "";
        this._fullMapLayout = null;
        this._circMapCanvas = null;
        this._circMapCtx = null;
        this._circMapImg = null;
        this._circMapKey = "";
        this._circMapOres = [];
        this._sparseMapCanvas = null;
        this._sparseMapCtx = null;
        this._sparseMapImg = null;
        this._sparseMapPrio = null;
        this._sparseMapKey = "";
        this._sparseMapOres = [];
        if (this._chunkListCache && this._chunkListCache.clear) this._chunkListCache.clear();
        else this._chunkListCache = new Map();
      }
      if (this.onMapModeChange) this.onMapModeChange(this.mapMode);
    }

    toggleFullMap() {
      this.setFullMapOpen(!this.fullMapOpen);
      return this.fullMapOpen;
    }

    cycleCornerMapMode() {
      // M cycles Small (1) -> Bigger (2) -> Off (0) -> Small (1) independently of Full-Screen Map [F]
      if (this.cornerMapMode === 1) this.cornerMapMode = 2;
      else if (this.cornerMapMode === 2) this.cornerMapMode = 0;
      else this.cornerMapMode = 1;
      if (this.onMapModeChange) this.onMapModeChange(this.mapMode);
      return this.cornerMapMode;
    }

    setMapMode(mode) {
      const next = ((mode % 3) + 3) % 3;
      if (next === 2) {
        this.setFullMapOpen(true);
      } else {
        this.cornerMapMode = next === 1 ? 2 : 1;
        this.setFullMapOpen(false);
      }
    }

    getDefaultVisitedSpaceBounds() {
      const earth = Space ? Space.BODY_BY_ID.earth : { sx: 23481000, sy: 0 };
      return {
        minX: earth.sx - 1350,
        maxX: earth.sx + 1350,
        minY: earth.sy - 1350,
        maxY: earth.sy + 1350,
      };
    }

    expandSpaceVisitedBounds(ux, uy, pad = 1200) {
      if (!this.state) return;
      if (!this.state.spaceVisitedBounds || typeof this.state.spaceVisitedBounds.minX !== "number") {
        this.state.spaceVisitedBounds = this.getDefaultVisitedSpaceBounds();
      }
      const b = this.state.spaceVisitedBounds;
      if (ux - pad < b.minX) b.minX = ux - pad;
      if (ux + pad > b.maxX) b.maxX = ux + pad;
      if (uy - pad < b.minY) b.minY = uy - pad;
      if (uy + pad > b.maxY) b.maxY = uy + pad;
    }

    getSpaceMapBodiesBounds() {
      const raw = this.state.spaceVisitedBounds && typeof this.state.spaceVisitedBounds.minX === "number"
        ? this.state.spaceVisitedBounds
        : this.getDefaultVisitedSpaceBounds();
      let minX = raw.minX;
      let maxX = raw.maxX;
      let minY = raw.minY;
      let maxY = raw.maxY;
      const include = (b) => {
        if (!b) return;
        const pad = Math.max(b.radius * 1.35, 1200);
        minX = Math.min(minX, b.sx - pad);
        maxX = Math.max(maxX, b.sx + pad);
        minY = Math.min(minY, b.sy - pad);
        maxY = Math.max(maxY, b.sy + pad);
      };
      include(this.getActiveBody());
      const visited = this.state.visitedBodies || [];
      for (let i = 0; i < visited.length; i++) include(Space.BODY_BY_ID[visited[i]]);
      if (this.flight.active) {
        minX = Math.min(minX, this.flight.x - 1200);
        maxX = Math.max(maxX, this.flight.x + 1200);
        minY = Math.min(minY, this.flight.y - 1200);
        maxY = Math.max(maxY, this.flight.y + 1200);
      }
      return { minX, maxX, minY, maxY, spanX: Math.max(100, maxX - minX), spanY: Math.max(100, maxY - minY) };
    }

    clampCircularFullMapCamera(bb = this.getSpaceMapBodiesBounds()) {
      this.fullMapCenterUX = Math.max(bb.minX, Math.min(bb.maxX, this.fullMapCenterUX));
      this.fullMapCenterUY = Math.max(bb.minY, Math.min(bb.maxY, this.fullMapCenterUY));
    }

    getMinFullMapZoom() {
      const topClear = Math.max(60, this._fullMapTopPx || 64);
      const availW = Math.max(160, this.canvas.width - 44);
      const availH = Math.max(120, this.canvas.height - topClear - 44);
      const bb = this.getSpaceMapBodiesBounds();
      return Math.max(0.0000001, Math.min(availW / bb.spanX, availH / bb.spanY) * 0.94);
    }

    getFullMapOrbitalRadius(frameW, frameH) {
      const fw = frameW != null ? frameW : Math.max(200, this.canvas.width - 28);
      const fh = frameH != null ? frameH : Math.max(140, this.canvas.height - Math.max(60, this._fullMapTopPx || 64) - 14);
      return Math.max(110, Math.min(310, Math.min(fw, fh - 24) * 0.33));
    }

    getFullMapFocusedBody() {
      const visitedSet = new Set(this.state.visitedBodies || ["earth"]);
      let nearest = Space.BODY_BY_ID.earth;
      let distNearest = Infinity;
      let nearestVisited = Space.BODY_BY_ID.earth;
      let distVisited = Infinity;
      for (let i = 0; i < Space.SOLAR_BODIES.length; i++) {
        const b = Space.SOLAR_BODIES[i];
        const d = Math.hypot(this.fullMapCenterUX - b.sx, this.fullMapCenterUY - b.sy);
        if (d < distNearest) {
          distNearest = d;
          nearest = b;
        }
        if (visitedSet.has(b.id) && d < distVisited) {
          distVisited = d;
          nearestVisited = b;
        }
      }
      return { nearest, distNearest, nearestVisited, distVisited };
    }

    getMaxFullMapZoom(frameW, frameH) {
      const visitedSet = new Set(this.state.visitedBodies || ["earth"]);
      const orbR = this.getFullMapOrbitalRadius(frameW, frameH);
      const minZ = this.getMinFullMapZoom();
      const surfaceTilePx = Math.max(10, Math.round(this.getTargetWorldZoom() * TILE_SIZE));
      const foc = this.getFullMapFocusedBody();
      if (foc.nearestVisited && foc.distVisited <= Math.max(foc.nearestVisited.radius * 2.5, 1800)) {
        return surfaceTilePx;
      }
      if (foc.nearest && !visitedSet.has(foc.nearest.id)) {
        return Math.max(minZ, Math.min(surfaceTilePx, orbR / Math.max(15, foc.nearest.radius)));
      }
      return surfaceTilePx;
    }

    getBodyMapLayerState(body, zoom, orbR) {
      const visitedSet = this.state.visitedBodies || ["earth"];
      const visited = visitedSet.includes(body.id);
      if (!visited) {
        return { mode: "globe", globeAlpha: 1, layerAlpha: 0, detailAlpha: 0 };
      }
      const coreReached = body.id === "earth"
        ? !!this.state.planetCoreBroken
        : (this.state.coredBodies || []).includes(body.id);
      const hasLayers = body.id === "earth" || body.radius >= 120;
      const pr = body.radius * zoom;

      // Restored original Earth screen-proportion threshold (66% diameter -> 3D globe) uniformly across ALL worlds!
      if (coreReached && hasLayers) {
        if (pr <= orbR * 1.02) {
          return { mode: "globe", globeAlpha: 1, layerAlpha: 0, detailAlpha: 0 };
        }
        if (pr <= orbR * 1.24) {
          const t = (pr - orbR * 1.02) / Math.max(1, orbR * 0.22);
          return { mode: "layers", globeAlpha: 1 - t, layerAlpha: 1, detailAlpha: 0 };
        }
        if (pr <= orbR * 1.48) {
          return { mode: "layers", globeAlpha: 0, layerAlpha: 1, detailAlpha: 0 };
        }
        if (pr <= orbR * 1.72) {
          const t = (pr - orbR * 1.48) / Math.max(1, orbR * 0.24);
          return { mode: "detail", globeAlpha: 0, layerAlpha: 1 - t, detailAlpha: t };
        }
        return { mode: "detail", globeAlpha: 0, layerAlpha: 0, detailAlpha: 1 };
      }

      // Un-cored body or small moon: NEVER reveal internal geological layers!
      if (pr <= orbR * 1.02) {
        return { mode: "globe", globeAlpha: 1, layerAlpha: 0, detailAlpha: 0 };
      }
      if (pr <= orbR * 1.32) {
        const t = (pr - orbR * 1.02) / Math.max(1, orbR * 0.30);
        return { mode: "detail", globeAlpha: 1 - t, layerAlpha: 0, detailAlpha: t };
      }
      return { mode: "detail", globeAlpha: 0, layerAlpha: 0, detailAlpha: 1 };
    }

    zoomFullMapToPlanet() {
      const body = this.getActiveBody();
      const topClear = Math.max(60, this._fullMapTopPx || 64);
      const frameW = Math.max(200, this.canvas.width - 28);
      const frameH = Math.max(140, this.canvas.height - topClear - 14);
      const orbR = this.getFullMapOrbitalRadius(frameW, frameH);
      this.fullMapCenterUX = body.sx;
      this.fullMapCenterUY = body.sy;
      const target = (orbR * 0.96) / Math.max(15, body.radius);
      const maxZ = this.getMaxFullMapZoom(frameW, frameH);
      this.fullMapZoomPx = Math.max(this.getMinFullMapZoom(), Math.min(maxZ, target));
    }

    zoomFullMapToSpace() {
      const bb = this.getSpaceMapBodiesBounds();
      this.fullMapCenterUX = (bb.minX + bb.maxX) * 0.5;
      this.fullMapCenterUY = (bb.minY + bb.maxY) * 0.5;
      this.fullMapZoomPx = this.getMinFullMapZoom();
    }

    cycleMapMode() {
      this.setMapMode(this.mapMode + 1);
    }

    scrollFullMap(deltaRows, b = this.getMapBounds(), dim = this.getFullMapVisibleRows(this.canvas.width, this.canvas.height, b)) {
      this.fullMapScrollRow = Math.max(b.accR0, Math.min(dim.maxScrollRow, this.fullMapScrollRow + deltaRows));
    }

    applyFullMapWheel(deltaY, deltaMode = 0, cursorX = null, cursorY = null) {
      if (!deltaY) return;
      let normY = deltaY;
      if (deltaMode === 1) normY *= 28;
      else if (deltaMode === 2) normY *= 240;
      const dir = Math.sign(normY);
      const absY = Math.min(240, Math.abs(normY));

      if (this.state.spaceUnlocked || this.flight.active || this.getActiveBody().id !== "earth") {
        // Cursor-anchored slower smooth continuous zoom on circular planet / space full-screen map
        const oldZ = Math.max(1e-7, this.fullMapZoomPx || 10);
        const factor = Math.pow(0.94, dir * Math.max(0.2, Math.min(1.4, absY / 120)));
        const minZ = this.getMinFullMapZoom();
        const maxZ = this.getMaxFullMapZoom();
        const newZ = Math.max(minZ, Math.min(maxZ, oldZ * factor));
        if (cursorX !== null && cursorY !== null && Number.isFinite(cursorX) && Number.isFinite(cursorY)) {
          const topClear = Math.max(60, this._fullMapTopPx || 64);
          const pad = 14;
          const frameW = Math.max(200, this.canvas.width - pad * 2);
          const frameH = Math.max(140, this.canvas.height - topClear - pad);
          const midX = pad + frameW * 0.5;
          const midY = topClear + (frameH - 22) * 0.5;
          const anchorUX = this.fullMapCenterUX + (cursorX - midX) / oldZ;
          const anchorUY = this.fullMapCenterUY + (cursorY - midY) / oldZ;
          this.fullMapZoomPx = newZ;
          this.fullMapCenterUX = anchorUX - (cursorX - midX) / newZ;
          this.fullMapCenterUY = anchorUY - (cursorY - midY) / newZ;
          this.clampCircularFullMapCamera();
        } else {
          this.fullMapZoomPx = newZ;
        }
        return;
      }

      const now = performance.now();
      const rawDtMs = now - this.fullMapWheelLastAt;
      const dtSec = Math.max(0.014, Math.min(0.5, rawDtMs / 1000));

      if (dir !== this.fullMapWheelLastDir || rawDtMs > 300) {
        this.fullMapWheelStreak = absY / dtSec;
        this.fullMapWheelHold = 0;
        if (dir !== this.fullMapWheelLastDir) this.fullMapWheelVel = 0;
        else this.fullMapWheelVel *= 0.2;
      } else {
        const instRate = absY / dtSec;
        this.fullMapWheelStreak = this.fullMapWheelStreak * 0.65 + instRate * 0.35;
        this.fullMapWheelHold = Math.min(2.0, this.fullMapWheelHold + dtSec);
      }
      this.fullMapWheelLastDir = dir;
      this.fullMapWheelLastAt = now;

      // Slower, precision scrolling that only ramps gently on sustained fast flicks
      const rateNorm = Math.max(0, Math.min(1, (this.fullMapWheelStreak - 650) / 3800));
      const holdBoost = 1 + Math.min(1.1, this.fullMapWheelHold * 0.7);
      const mult = Math.min(9, 1 + 6 * (rateNorm * rateNorm) * holdBoost);

      const b = this.getMapBounds();
      const dim = this.getFullMapVisibleRows(this.canvas.width, this.canvas.height, b);
      const deltaRows = dir * (absY / 160) * mult;
      this.scrollFullMap(deltaRows, b, dim);

      if (rateNorm > 0.2) {
        const impulse = dir * (absY / 160) * 6 * rateNorm * holdBoost;
        this.fullMapWheelVel = Math.max(-220, Math.min(220, this.fullMapWheelVel + impulse));
      } else {
        this.fullMapWheelVel *= 0.3;
      }
    }

    panFullMapCols(deltaCols) {
      const b = this.getMapBounds();
      const dim = this.getFullMapVisibleRows(this.canvas.width, this.canvas.height, b);
      this.fullMapColOffset = Math.max(0, Math.min(dim.maxColOffset, this.fullMapColOffset + deltaCols));
    }

    adjustFullMapZoom(delta) {
      if (this.state.spaceUnlocked || this.flight.active || this.getActiveBody().id !== "earth") {
        const factor = delta > 0 ? 1.16 : 1 / 1.16;
        const minZ = this.getMinFullMapZoom();
        const maxZ = this.getMaxFullMapZoom();
        this.fullMapZoomPx = Math.max(minZ, Math.min(maxZ, this.fullMapZoomPx * factor));
        return;
      }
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
      if (this.flight && this.flight.active) return 0;
      const body = this.getActiveBody();
      const c = this.player ? this.player.x / TILE_SIZE - 0.5 : 20;
      const r = this.player ? this.player.y / TILE_SIZE - 1.0 : -1;
      if (body.id === "earth" && !this.state.spaceUnlocked) {
        if (this.player.row < 0 && !this.player.step) return 0;
        return Math.max(0, Math.round((this.player.y / TILE_SIZE) * METERS_PER_ROW));
      }
      const dc = body.id === "earth" ? c - Space.EARTH_CX : c;
      const dr = body.id === "earth" ? r - Space.EARTH_CY : r;
      const solidR = body.id === "earth" ? Space.EARTH_SOLID_R : body.collisionRadius;
      return Math.max(0, Math.round((solidR - Math.hypot(dc, dr)) * METERS_PER_ROW));
    }

    isStandingOnOuterSurface() {
      if (this.flight && this.flight.active) return true;
      return this.isOnSurfaceRim(this.player.col, this.player.row, this.getActiveBody());
    }

    getEstimatedReturnFuel() {
      if (this.isStandingOnOuterSurface()) return 0;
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
          const wCols = Math.max(GRID_COLS, Number(parsed.world.cols) || GRID_COLS);
          const isEarthMain = (!parsed.state.spaceUnlocked) && (!parsed.state.currentBodyId || parsed.state.currentBodyId === "earth");
          pCol = isEarthMain
            ? Math.max(1, Math.min(wCols - 2, Math.floor(parsed.player.col)))
            : Math.floor(parsed.player.col);
          pRow = isEarthMain
            ? Math.max(-1, Math.min(GRID_ROWS - 1, Math.floor(parsed.player.row ?? -1)))
            : Math.floor(parsed.player.row ?? -1);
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
          difficulty: (parsed.state.difficulty && DIFFICULTIES[parsed.state.difficulty]) ? parsed.state.difficulty : "canonical",
          saveName: parsed.state.saveName || base.saveName,
          isCoop: !!parsed.state.isCoop,
          coopRoomKey: parsed.state.coopRoomKey || null,
          coopRoomName: parsed.state.coopRoomName || null,
          coopSlot: Number(parsed.state.coopSlot) || 0,
          coopMaxPlayers: parsed.state.coopMaxPlayers ? Math.max(2, Math.min(6, Number(parsed.state.coopMaxPlayers))) : null,
          coopPassword: parsed.state.coopPassword || "",
          coopNickname: parsed.state.coopNickname || "",
          coopLevitated: parsed.state.coopLevitated && typeof parsed.state.coopLevitated === "object"
            ? { ...parsed.state.coopLevitated }
            : { 1: false, 2: false },
          coopHeartClaims: parsed.state.coopHeartClaims && typeof parsed.state.coopHeartClaims === "object"
            ? { ...parsed.state.coopHeartClaims }
            : {},
          coopCashGifted: Number(parsed.state.coopCashGifted) || 0,
          coopPingsSent: Number(parsed.state.coopPingsSent) || 0,
          coopSavesCount: Number(parsed.state.coopSavesCount) || 0,
          coopTwoWorlds: !!parsed.state.coopTwoWorlds,
          unlockedCoopAch: Array.isArray(parsed.state.unlockedCoopAch) ? parsed.state.unlockedCoopAch : [],
          blocksBestiary: parsed.state.blocksBestiary && typeof parsed.state.blocksBestiary === "object"
            ? { ...parsed.state.blocksBestiary }
            : {},
          sideControlsGuideDone: !!parsed.state.sideControlsGuideDone,
          sideControlsGuideFadeAt: Number(parsed.state.sideControlsGuideFadeAt) || 0,
          manualSavesCount: Number(parsed.state.manualSavesCount) || 0,
          easyCompleted: !!parsed.state.easyCompleted,
          mediumCompleted: !!parsed.state.mediumCompleted,
          hardCompleted: !!parsed.state.hardCompleted,
          extremeCompleted: !!parsed.state.extremeCompleted,
          canonicalCompleted: !!parsed.state.canonicalCompleted,
          upgrades: { ...base.upgrades, ...(parsed.state.upgrades || {}) },
          consumables: { ...base.consumables, ...(parsed.state.consumables || {}) },
          mineralsSold: { ...(parsed.state.mineralsSold || {}) },
          mineralsMined,
          cargo: Array.isArray(parsed.state.cargo) ? parsed.state.cargo : [],
          completedMissions: Array.isArray(parsed.state.completedMissions) ? parsed.state.completedMissions : [],
          discoveredTeleports: discIds,
          planetCoreBroken: !!parsed.state.planetCoreBroken,
          spaceUnlocked: !!parsed.state.spaceUnlocked,
          usedWalleFlight: !!parsed.state.usedWalleFlight,
          antipodeMonologueDone: !!parsed.state.antipodeMonologueDone,
          monologueRelockAppliedV1: !!parsed.state.monologueRelockAppliedV1,
          spaceUpgradesMigrationV2: !!parsed.state.spaceUpgradesMigrationV2,
          spaceBalanceMigrationV3: !!parsed.state.spaceBalanceMigrationV3,
          spaceBalanceMigrationV4: !!parsed.state.spaceBalanceMigrationV4,
          spaceBalanceMigrationV5: !!parsed.state.spaceBalanceMigrationV5,
          spaceBalanceMigrationV6: !!parsed.state.spaceBalanceMigrationV6,
          lastTeleportNode: parsed.state.lastTeleportNode && typeof parsed.state.lastTeleportNode === "object" ? { ...parsed.state.lastTeleportNode } : null,
          maxSpaceReach: Math.max(1400, Number(parsed.state.maxSpaceReach) || 1400),
          spaceVisitedBounds: parsed.state.spaceVisitedBounds && typeof parsed.state.spaceVisitedBounds.minX === "number" ? { ...parsed.state.spaceVisitedBounds } : null,
          discoveredCosmicTeleports: parsed.state.discoveredCosmicTeleports && typeof parsed.state.discoveredCosmicTeleports === "object" ? parsed.state.discoveredCosmicTeleports : {},
          exploredChunks: parsed.state.exploredChunks && typeof parsed.state.exploredChunks === "object" ? parsed.state.exploredChunks : {},
          currentBodyId: parsed.state.currentBodyId || "earth",
          visitedBodies: Array.isArray(parsed.state.visitedBodies) ? parsed.state.visitedBodies : ["earth"],
          coredBodies: Array.isArray(parsed.state.coredBodies) ? parsed.state.coredBodies : [],
          bodyTeleports: Array.isArray(parsed.state.bodyTeleports) ? parsed.state.bodyTeleports : [],
          spaceEdits: parsed.state.spaceEdits && typeof parsed.state.spaceEdits === "object" ? parsed.state.spaceEdits : {},
          unlockedSpaceAch: Array.isArray(parsed.state.unlockedSpaceAch) ? parsed.state.unlockedSpaceAch : [],
          spaceFuel: typeof parsed.state.spaceFuel === "number" ? parsed.state.spaceFuel : base.spaceFuel,
        };

        // One-time local save re-lock migration so the player experiences the 5-min antipode monologue & unlock again
        let forceRelockSave = false;
        if (!IS_TEST_MODE && !parsed.state.monologueRelockAppliedV1) {
          this.state.monologueRelockAppliedV1 = true;
          forceRelockSave = true;
          if (this.state.spaceUnlocked) {
            let refund = 0;
            const refundAbove = (trackId, maxBaseLv) => {
              const tiers = Space ? Space.getMergedTiers(trackId) : (UPGRADE_TRACKS[trackId]?.tiers || []);
              const curLv = this.state.upgrades[trackId] || 0;
              for (let lv = maxBaseLv + 1; lv <= curLv; lv++) {
                refund += tiers[lv]?.cost || 0;
              }
              this.state.upgrades[trackId] = Math.min(curLv, maxBaseLv);
            };
            refundAbove("cooler", 6);
            refundAbove("spaceFuel", 0);
            refundAbove("drill", UPGRADE_TRACKS.drill.tiers.length - 1);
            refundAbove("fuel", UPGRADE_TRACKS.fuel.tiers.length - 1);
            refundAbove("cargo", UPGRADE_TRACKS.cargo.tiers.length - 1);
            refundAbove("engine", UPGRADE_TRACKS.engine.tiers.length - 1);
            refundAbove("hull", UPGRADE_TRACKS.hull.tiers.length - 1);
            this.state.money += refund;
            this.state.spaceUnlocked = false;
            this.state.antipodeMonologueDone = false;
            this.state.currentBodyId = "earth";
            this.state.visitedBodies = ["earth"];
            this.state.coredBodies = [];
            this.state.bodyTeleports = [];
            this.state.spaceEdits = {};
            this.state.unlockedSpaceAch = [];
            this.state.discoveredCosmicTeleports = {};
            this.state.maxSpaceReach = 1400;
            this.state.spaceVisitedBounds = null;
            this.state.spaceFuel = 0;
            this.restoreEarthSideWalls();
            pCol = Math.max(1, Math.min(GRID_COLS - 2, pCol));
            pRow = Math.max(-1, Math.min(GRID_ROWS - 1, pRow));
            const newMaxFuel = this.getTierDef("fuel", this.state.upgrades.fuel).maxFuel || 9000;
            const newMaxHull = this.getTierDef("hull", this.state.upgrades.hull).maxHull || 1500;
            this.state.fuel = Math.min(this.state.fuel, newMaxFuel);
            this.state.hull = Math.min(this.state.hull, newMaxHull);
          }
        }

        // One-time live migration: move WALL-E Extinguisher Flight off Heat Radiator Lv.7 into its own row,
        // keep Heat Radiator at 6 Earth levels, reset Space Fuel / Space Engine with old cash refunded,
        // remove Auto-Landing AI (with refund), and clamp spaceFuel to the rebalanced tier capacity.
        if (!IS_TEST_MODE && !parsed.state.spaceUpgradesMigrationV2) {
          this.state.spaceUpgradesMigrationV2 = true;
          forceRelockSave = true;
          const hadWalle = (this.state.upgrades.cooler || 0) >= 7 || !!this.state.usedWalleFlight || (this.state.upgrades.walleFlight || 0) >= 1;
          if (hadWalle) {
            this.state.upgrades.walleFlight = 1;
            this.state.upgrades.cooler = Math.min(6, this.state.upgrades.cooler || 0);
          }
          const oldFuelCosts = [0, 1000, 3000, 7500, 12000, 26000, 45000, 72000, 105000, 245000, 820000];
          const oldSpLv = Math.min(oldFuelCosts.length - 1, this.state.upgrades.spaceFuel || 0);
          let spRefund = 0;
          for (let lv = 1; lv <= oldSpLv; lv++) spRefund += oldFuelCosts[lv] || 0;
          if (spRefund > 0) this.state.money += spRefund;
          this.state.upgrades.spaceFuel = 0;
          this.state.upgrades.spaceEngine = 0;
          this.state.spaceFuel = (this.state.upgrades.walleFlight || 0) >= 1 ? 20 : 0;
        }
        if (!IS_TEST_MODE && !parsed.state.spaceBalanceMigrationV3) {
          this.state.spaceBalanceMigrationV3 = true;
          forceRelockSave = true;
          if ((this.state.upgrades.autoLander || 0) > 0) {
            this.state.money += 28000000;
          }
          delete this.state.upgrades.autoLander;
          if ((this.state.upgrades.cooler || 0) >= 7) {
            this.state.upgrades.walleFlight = 1;
            this.state.upgrades.cooler = 6;
          }
          const newMaxSpFuel = (this.state.upgrades.walleFlight || 0) >= 1
            ? (Space ? (Space.SPACE_FUEL_TIERS[this.state.upgrades.spaceFuel || 0]?.maxSpaceFuel || 20) : 20)
            : 0;
          this.state.spaceFuel = Math.max(0, Math.min(newMaxSpFuel, this.state.spaceFuel || 0));
        }
        if (!IS_TEST_MODE && !parsed.state.spaceBalanceMigrationV4) {
          this.state.spaceBalanceMigrationV4 = true;
          forceRelockSave = true;
          const newMaxSpFuel4 = (this.state.upgrades.walleFlight || 0) >= 1
            ? (Space ? (Space.SPACE_FUEL_TIERS[this.state.upgrades.spaceFuel || 0]?.maxSpaceFuel || 20) : 20)
            : 0;
          this.state.spaceFuel = Math.max(0, Math.min(newMaxSpFuel4, this.state.spaceFuel || 0));
        }
        if (!IS_TEST_MODE && !parsed.state.spaceBalanceMigrationV5) {
          this.state.spaceBalanceMigrationV5 = true;
          forceRelockSave = true;
          // Relocate legacy embedded surface landing teleports onto the walkable rim tile (bt.c, bt.r)
          if (Array.isArray(this.state.bodyTeleports) && Space) {
            for (let i = 0; i < this.state.bodyTeleports.length; i++) {
              const bt = this.state.bodyTeleports[i];
              if (!bt || !bt.bodyId || bt.bodyId === "earth") continue;
              const bObj = Space.getBody(bt.bodyId);
              if (!bObj) continue;
              if (typeof bt.padC === "number" && (bt.padC !== bt.c || bt.padR !== bt.r)) {
                this.setActiveTile(bt.padC, bt.padR, TILE.DIRT, 2, bt.bodyId);
              }
              bt.padC = bt.c;
              bt.padR = bt.r;
              this.setActiveTile(bt.c, bt.r, TILE.TELEPORT, 100 + bObj.idx, bt.bodyId);
            }
          }
          const newMaxSpFuel5 = (this.state.upgrades.walleFlight || 0) >= 1
            ? (Space ? (Space.SPACE_FUEL_TIERS[this.state.upgrades.spaceFuel || 0]?.maxSpaceFuel || 20) : 20)
            : 0;
          this.state.spaceFuel = Math.max(0, Math.min(newMaxSpFuel5, this.state.spaceFuel || 0));
        }
        // One-time live migration V6: strip premature Sun teleport/visit if Pluto core isn't broken yet
        if (!IS_TEST_MODE && !parsed.state.spaceBalanceMigrationV6) {
          this.state.spaceBalanceMigrationV6 = true;
          forceRelockSave = true;
          const plutoCored = Array.isArray(this.state.coredBodies) && this.state.coredBodies.includes("pluto");
          if (!plutoCored) {
            this.state.visitedBodies = (this.state.visitedBodies || ["earth"]).filter((id) => id !== "sun");
            this.state.coredBodies = (this.state.coredBodies || []).filter((id) => id !== "sun");
            this.state.bodyTeleports = (this.state.bodyTeleports || []).filter((t) => t && t.bodyId !== "sun");
            if (this.state.discoveredCosmicTeleports && this.state.discoveredCosmicTeleports.sun) {
              delete this.state.discoveredCosmicTeleports.sun;
            }
            if (this.state.currentBodyId === "sun") {
              this.state.currentBodyId = "earth";
              pCol = 2;
              pRow = -1;
            }
            this.state.spaceVisitedBounds = null;
          }
        }

        // One-time live migration V7: align spaceEngine / spaceFuel / spaceWarp to new 5-tier campaign ladder
        if (!IS_TEST_MODE && !parsed.state.spaceBalanceMigrationV7) {
          this.state.spaceBalanceMigrationV7 = true;
          forceRelockSave = true;
          const oldE = this.state.upgrades.spaceEngine || 0;
          const oldF = this.state.upgrades.spaceFuel || 0;
          const mapOld = (lv) => (lv >= 6 ? 3 : lv >= 4 ? 2 : lv >= 3 ? 1 : 0);
          this.state.upgrades.spaceEngine = Math.min(4, mapOld(oldE));
          this.state.upgrades.spaceFuel = Math.min(4, mapOld(oldF));
          const cored = Array.isArray(this.state.coredBodies) ? this.state.coredBodies : [];
          const visited = Array.isArray(this.state.visitedBodies) ? this.state.visitedBodies : [];
          let warpLv = this.state.upgrades.spaceWarp || 0;
          if (cored.includes("saturn")) warpLv = Math.max(warpLv, 4);
          else if (cored.includes("mercury")) warpLv = Math.max(warpLv, 3);
          else if (cored.includes("moon")) warpLv = Math.max(warpLv, 2);
          else if ((this.state.upgrades.walleFlight || 0) >= 1 && (visited.includes("moon") || this.state.upgrades.spaceEngine >= 1)) {
            warpLv = Math.max(warpLv, 1);
          }
          this.state.upgrades.spaceWarp = Math.min(4, warpLv);
          const maxSp7 = (this.state.upgrades.walleFlight || 0) >= 1
            ? (Space ? (Space.SPACE_FUEL_TIERS[this.state.upgrades.spaceFuel]?.maxSpaceFuel || 20) : 20)
            : 0;
          this.state.spaceFuel = Math.max(0, Math.min(maxSp7, this.state.spaceFuel || 0));
        }
        if (this.state.spaceUnlocked) {
          this.dissolveEarthSideWalls();
        }
        if (Space) Space.getEarthExtraTeleports(this.world.teleports, this.world.seed);
        if (this.state.currentBodyId !== "earth" && parsed.player && typeof parsed.player.col === "number") {
          pCol = Math.floor(parsed.player.col);
          pRow = Math.floor(parsed.player.row ?? -274);
        }
        // Keep player off top concrete building pads after foundation pad restore
        if (this.state.currentBodyId === "earth" && pRow === 0 && this.getSurfaceBuildingsShifted().some((b) => pCol >= b.colStart && pCol <= b.colEnd)) {
          pRow = -1;
        }
        this.player.col = pCol;
        this.player.row = pRow;
        this.player.x = (this.player.col + 0.5) * TILE_SIZE;
        this.player.y = (this.player.row + 1) * TILE_SIZE;
        this.worldZoom = this.getTargetWorldZoom();
        const viewW = this.canvas.width / this.worldZoom;
        const viewH = this.canvas.height / this.worldZoom;
        const maxCamX = Math.max(0, this.getWorldCols() * TILE_SIZE - viewW);
        const maxCamY = Math.max(0, GRID_ROWS * TILE_SIZE + 320 - viewH);
        this.camX = Math.max(0, Math.min(maxCamX, this.player.x - viewW * 0.5));
        this.camY = Math.max(
          -320,
          Math.min(maxCamY, this.player.row < 0 ? -viewH * 0.45 : this.player.y - viewH * 0.52)
        );
        this.revealCurrentVision();
        this.player.step = null;
        this.clearPathState();
        this.clearDigHold();
        this.invalidateStats();
        const stClamp = this.getStats();
        this.state.fuel = Math.max(0, Math.min(stClamp.maxFuel, Number(this.state.fuel) || 0));
        this.state.hull = Math.max(1, Math.min(stClamp.maxHull, Number(this.state.hull) || stClamp.maxHull));
        this.state.spaceFuel = Math.max(0, Math.min(stClamp.maxSpaceFuel, Number(this.state.spaceFuel) || 0));
        this.achBits = Ach.decodeBits(this.state.achievementsHex);
        this.achUnlockedSet = new Set();
        this.lastAchCheckDepth = this.state.maxDepthM || 0;
        this.checkAchievements(true);
        if (this.mapMode === 2 && this.onMapModeChange) this.onMapModeChange(this.mapMode);
        this.saveDirty = false;
        this.lastSaveBytes = this.exportSaveJson().length;
        return { ok: true };
      } catch {
        return { ok: false, error: "Corrupted save payload." };
      }
    }

    getSaveSlotsIndex() {
      const emptySlots = () => Array.from({ length: MAX_SAVE_SLOTS }, (_, i) => ({
        slot: i,
        empty: true,
        name: "",
        difficulty: "canonical",
        isCoop: false,
        coopRoomKey: null,
        coopRoomName: null,
        coopSlot: 0,
        savedAt: 0,
        depthM: 0,
        money: 0,
        bytes: 0,
      }));
      if (IS_TEST_MODE) {
        if (!Array.isArray(this._memSlotsIndex)) this._memSlotsIndex = emptySlots();
        return this._memSlotsIndex;
      }
      try {
        const raw = localStorage.getItem(SLOTS_INDEX_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length === MAX_SAVE_SLOTS) {
            return parsed;
          }
        }
        // One-time migration: preserve any legacy single SAVE_KEY / BACKUP_SAVE_KEY in Slot 0
        const idx = emptySlots();
        const legacyRaw = localStorage.getItem(SAVE_KEY) || localStorage.getItem(BACKUP_SAVE_KEY);
        if (legacyRaw) {
          try {
            const p = JSON.parse(legacyRaw);
            if (p && p.state && p.world) {
              localStorage.setItem(`${SLOT_DATA_PREFIX}0`, legacyRaw);
              idx[0] = {
                slot: 0,
                empty: false,
                name: p.state.saveName || "Legacy Mine",
                difficulty: p.state.difficulty || "canonical",
                isCoop: !!p.state.isCoop,
                coopRoomKey: p.state.coopRoomKey || null,
                coopRoomName: p.state.coopRoomName || null,
                coopSlot: Number(p.state.coopSlot) || 0,
                savedAt: p.savedAt || Date.now(),
                depthM: p.state.maxDepthM || 0,
                money: p.state.money || 0,
                bytes: legacyRaw.length,
              };
            }
          } catch {
            // ignore corrupted legacy save
          }
        }
        localStorage.setItem(SLOTS_INDEX_KEY, JSON.stringify(idx));
        return idx;
      } catch {
        return emptySlots();
      }
    }

    writeSaveSlotsIndex(idx) {
      if (IS_TEST_MODE) {
        this._memSlotsIndex = idx;
        return;
      }
      try {
        localStorage.setItem(SLOTS_INDEX_KEY, JSON.stringify(idx));
      } catch {}
    }

    hasAnySave() {
      const idx = this.getSaveSlotsIndex();
      return idx.some((s) => s && !s.empty);
    }

    getActiveSlotIndex() {
      if (typeof this.activeSlotIdx === "number" && this.activeSlotIdx >= 0 && this.activeSlotIdx < MAX_SAVE_SLOTS) {
        return this.activeSlotIdx;
      }
      if (!IS_TEST_MODE) {
        try {
          const raw = localStorage.getItem(ACTIVE_SLOT_KEY);
          if (raw !== null) {
            const n = parseInt(raw, 10);
            if (!Number.isNaN(n) && n >= 0 && n < MAX_SAVE_SLOTS) return n;
          }
        } catch {}
      }
      return null;
    }

    saveToSlot(slotIdx, customName = null, fromCoopSync = false, isInitialSlot = false) {
      const sIdx = Math.floor(Number(slotIdx));
      if (Number.isNaN(sIdx) || sIdx < 0 || sIdx >= MAX_SAVE_SLOTS) {
        return { ok: false, error: "Invalid save slot (0–9)." };
      }
      // Item #15: Canonical Ironman cannot save into a different slot (anti-time-travel lock)
      if (!isInitialSlot && !fromCoopSync && this.isCanonicalIronman() && this.activeSlotIdx !== null && sIdx !== this.activeSlotIdx) {
        return { ok: false, error: "Canonical Ironman: Cannot save to a different slot (no time travel!)." };
      }
      if (customName && String(customName).trim()) {
        this.state.saveName = String(customName).trim().slice(0, 32);
      }
      if (!isInitialSlot) {
        this.state.manualSavesCount = (this.state.manualSavesCount || 0) + 1;
        if (this.state.isCoop) {
          this.state.coopSavesCount = (this.state.coopSavesCount || 0) + 1;
        }
        this.checkAchievements(false);
      }
      try {
        const json = this.exportSaveJson();
        this.lastSaveBytes = json.length;
        const now = Date.now();
        this.lastSavedTime = now;
        this.saveDirty = false;
        this.activeSlotIdx = sIdx;

        const idx = this.getSaveSlotsIndex();
        idx[sIdx] = {
          slot: sIdx,
          empty: false,
          name: this.state.saveName || (this.state.isCoop ? (this.state.coopRoomName || "Co-op Room") : `Mine #${sIdx + 1}`),
          difficulty: this.state.difficulty || "canonical",
          isCoop: !!this.state.isCoop,
          coopRoomKey: this.state.coopRoomKey || null,
          coopRoomName: this.state.coopRoomName || null,
          coopSlot: Number(this.state.coopSlot) || 0,
          savedAt: now,
          depthM: this.state.maxDepthM || 0,
          money: this.state.money || 0,
          bytes: json.length,
        };
        if (IS_TEST_MODE) {
          if (!this._memSlotData) this._memSlotData = {};
          this._memSlotData[sIdx] = json;
          this.writeSaveSlotsIndex(idx);
        } else {
          localStorage.setItem(`${SLOT_DATA_PREFIX}${sIdx}`, json);
          localStorage.setItem(ACTIVE_SLOT_KEY, String(sIdx));
          this.writeSaveSlotsIndex(idx);
        }

        // Co-op Synchronized Save: saving rewrites the shared room & notifies partner to rewrite their slot!
        if (!fromCoopSync && this.state.isCoop && this.coopSession) {
          this.coopSession.saveRoom({
            world: this.world.serialize(),
            shared: this.buildCoopSharedState(),
            myState: this.state,
            myPlayer: { col: this.player.col, row: this.player.row },
          });
        }
        this.notifyUI("saved");
        return { ok: true, slot: sIdx, savedAt: now, bytes: json.length };
      } catch (err) {
        return { ok: false, error: err?.message || "Storage quota exceeded." };
      }
    }

    loadFromSlot(slotIdx) {
      const sIdx = Math.floor(Number(slotIdx));
      if (Number.isNaN(sIdx) || sIdx < 0 || sIdx >= MAX_SAVE_SLOTS) {
        return { ok: false, error: "Invalid save slot." };
      }
      try {
        const raw = IS_TEST_MODE
          ? (this._memSlotData && this._memSlotData[sIdx])
          : localStorage.getItem(`${SLOT_DATA_PREFIX}${sIdx}`);
        if (!raw) return { ok: false, error: "Selected slot is empty." };
        const parsed = JSON.parse(raw);
        const res = this.importSaveObject(parsed, false);
        if (!res.ok) return res;
        this.activeSlotIdx = sIdx;
        this.lastSavedTime = parsed.savedAt || Date.now();
        this.saveDirty = false;
        if (!IS_TEST_MODE) {
          localStorage.setItem(ACTIVE_SLOT_KEY, String(sIdx));
        }
        return { ok: true, slot: sIdx, isCoop: !!this.state.isCoop, state: this.state };
      } catch {
        return { ok: false, error: "Failed to parse save slot." };
      }
    }

    deleteSlot(slotIdx) {
      const sIdx = Math.floor(Number(slotIdx));
      if (Number.isNaN(sIdx) || sIdx < 0 || sIdx >= MAX_SAVE_SLOTS) return false;
      const idx = this.getSaveSlotsIndex();
      idx[sIdx] = {
        slot: sIdx,
        empty: true,
        name: "",
        difficulty: "canonical",
        isCoop: false,
        coopRoomKey: null,
        coopRoomName: null,
        coopSlot: 0,
        savedAt: 0,
        depthM: 0,
        money: 0,
        bytes: 0,
      };
      if (IS_TEST_MODE) {
        if (this._memSlotData) delete this._memSlotData[sIdx];
      } else {
        localStorage.removeItem(`${SLOT_DATA_PREFIX}${sIdx}`);
        if (this.activeSlotIdx === sIdx) localStorage.removeItem(ACTIVE_SLOT_KEY);
      }
      if (this.activeSlotIdx === sIdx) this.activeSlotIdx = null;
      this.writeSaveSlotsIndex(idx);
      return true;
    }

    renameSlot(slotIdx, newName) {
      const sIdx = Math.floor(Number(slotIdx));
      const clean = String(newName || "").trim().slice(0, 32);
      if (!clean || Number.isNaN(sIdx) || sIdx < 0 || sIdx >= MAX_SAVE_SLOTS) return false;
      const idx = this.getSaveSlotsIndex();
      if (!idx[sIdx] || idx[sIdx].empty) return false;
      idx[sIdx].name = clean;
      this.writeSaveSlotsIndex(idx);
      if (this.activeSlotIdx === sIdx) this.state.saveName = clean;
      return true;
    }

    loadSave() {
      if (IS_TEST_MODE) return false;
      const idx = this.getSaveSlotsIndex();
      const active = this.getActiveSlotIndex();
      if (active !== null && idx[active] && !idx[active].empty) {
        if (this.loadFromSlot(active).ok) return true;
      }
      for (let i = 0; i < idx.length; i++) {
        if (idx[i] && !idx[i].empty) {
          if (this.loadFromSlot(i).ok) return true;
        }
      }
      return false;
    }

    isCanonicalIronman() {
      return this.getDifficultyDef().id === "canonical";
    }

    isAutoSaveEnabled() {
      if (this.isCanonicalIronman()) return true;
      return !!this.autoSaveEnabled;
    }

    setAutoSaveEnabled(enabled) {
      if (this.isCanonicalIronman() && !enabled) {
        this.toast("Ironman Auto-Save Locked", "Canonical difficulty requires Auto-Save ON (no going back in time!).", "warn", 4200);
        return true;
      }
      this.autoSaveEnabled = !!enabled;
      this.autoSaveTimer = 0;
      if (!IS_TEST_MODE) {
        try {
          localStorage.setItem(AUTO_SAVE_PREF_KEY, this.autoSaveEnabled ? "1" : "0");
        } catch {}
      }
      this.notifyUI("autosave_pref");
      return this.autoSaveEnabled;
    }

    getMaxCornerMapZoomLv() {
      return Math.max(0, Number(this.state?.upgrades?.mapZoom) || 0);
    }

    getCornerMapZoomPad() {
      const maxLv = this.getMaxCornerMapZoomLv();
      if (maxLv <= 0) return 0;
      const lv = Math.max(0, Math.min(maxLv, this.cornerMapZoomLv || 0));
      const tiers = Space ? Space.getMergedTiers("mapZoom") : (UPGRADE_TRACKS.mapZoom?.tiers || []);
      return tiers[lv]?.pad || 0;
    }

    cycleCornerMapZoom() {
      const maxLv = this.getMaxCornerMapZoomLv();
      if (maxLv <= 0) return 0;
      this.cornerMapZoomLv = ((this.cornerMapZoomLv || 0) + 1) % (maxLv + 1);
      this.notifyUI("map_zoom");
      return this.cornerMapZoomLv;
    }

    // Manual save by default; supports opt-in 1-second silent local auto-save (locked ON in Canonical Ironman)
    saveNow(forceExplicit = false) {
      if (!forceExplicit && !this.isAutoSaveEnabled()) return false;
      const target = this.getActiveSlotIndex();
      const slot = target !== null ? target : 0;
      if (!forceExplicit) {
        return this.saveToSlot(slot, null, true, true).ok;
      }
      return this.saveToSlot(slot).ok;
    }

    buildCoopSharedState() {
      return {
        planetCoreBroken: !!this.state.planetCoreBroken,
        coredBodies: Array.isArray(this.state.coredBodies) ? this.state.coredBodies.slice() : [],
        visitedBodies: Array.isArray(this.state.visitedBodies) ? this.state.visitedBodies.slice() : ["earth"],
        discoveredTeleports: Array.isArray(this.state.discoveredTeleports) ? this.state.discoveredTeleports.slice() : [],
        discoveredCosmicTeleports: this.state.discoveredCosmicTeleports ? { ...this.state.discoveredCosmicTeleports } : {},
        bodyTeleports: Array.isArray(this.state.bodyTeleports) ? this.state.bodyTeleports.slice() : [],
        spaceUnlocked: !!this.state.spaceUnlocked,
        coopLevitated: this.state.coopLevitated ? { ...this.state.coopLevitated } : { 1: false, 2: false },
        heartClaims: this.state.coopHeartClaims ? { ...this.state.coopHeartClaims } : {},
      };
    }

    applyCoopSharedState(shared) {
      if (!shared || typeof shared !== "object") return;
      if (shared.planetCoreBroken) this.state.planetCoreBroken = true;
      if (Array.isArray(shared.coredBodies)) {
        const set = new Set(this.state.coredBodies || []);
        shared.coredBodies.forEach((b) => set.add(b));
        this.state.coredBodies = Array.from(set);
      }
      if (Array.isArray(shared.visitedBodies)) {
        const set = new Set(this.state.visitedBodies || ["earth"]);
        shared.visitedBodies.forEach((b) => set.add(b));
        this.state.visitedBodies = Array.from(set);
      }
      if (Array.isArray(shared.discoveredTeleports)) {
        const set = new Set(this.state.discoveredTeleports || []);
        shared.discoveredTeleports.forEach((t) => set.add(t));
        this.state.discoveredTeleports = Array.from(set);
      }
      if (shared.discoveredCosmicTeleports && typeof shared.discoveredCosmicTeleports === "object") {
        if (!this.state.discoveredCosmicTeleports) this.state.discoveredCosmicTeleports = {};
        for (const [bid, list] of Object.entries(shared.discoveredCosmicTeleports)) {
          if (!Array.isArray(list)) continue;
          const set = new Set(this.state.discoveredCosmicTeleports[bid] || []);
          list.forEach((t) => set.add(t));
          this.state.discoveredCosmicTeleports[bid] = Array.from(set);
        }
      }
      if (Array.isArray(shared.bodyTeleports)) {
        if (!Array.isArray(this.state.bodyTeleports)) this.state.bodyTeleports = [];
        for (let i = 0; i < shared.bodyTeleports.length; i++) {
          const tp = shared.bodyTeleports[i];
          if (tp && tp.bodyId && !this.state.bodyTeleports.some((x) => x.bodyId === tp.bodyId)) {
            this.state.bodyTeleports.push(tp);
          }
        }
      }
      if (shared.coopLevitated && typeof shared.coopLevitated === "object") {
        this.state.coopLevitated = { ...(this.state.coopLevitated || {}) };
        for (const [slotKey, val] of Object.entries(shared.coopLevitated)) {
          if (val) this.state.coopLevitated[slotKey] = true;
        }
      }
      if (shared.heartClaims && typeof shared.heartClaims === "object") {
        this.state.coopHeartClaims = { ...(this.state.coopHeartClaims || {}), ...shared.heartClaims };
        const mySlot = this.state.coopSlot || 1;
        if (this.state.coopHeartClaims[mySlot]) this.state.foundHeartRelic = true;
      }
      if (shared.spaceUnlocked && !this.state.spaceUnlocked) {
        this.completeSpaceUnlock();
      }
      this.checkAchievements(false);
    }

    // Item #4: Always apply authoritative server world + liveEdits + shared state on load/reconnect!
    applyAuthoritativeRoomSync(syncData) {
      if (!syncData || !syncData.world) return { ok: false, error: "Missing authoritative room world." };
      const prevPlayer = this.player ? { col: this.player.col, row: this.player.row } : { col: 20, row: -1 };
      const discIds = Array.isArray(syncData.shared?.discoveredTeleports)
        ? syncData.shared.discoveredTeleports.slice()
        : (this.state.discoveredTeleports || []);
      const ok = this.world.deserialize(
        syncData.world,
        discIds,
        !!(syncData.shared?.planetCoreBroken || this.state.planetCoreBroken),
        prevPlayer.col,
        prevPlayer.row
      );
      if (!ok) return { ok: false, error: "Failed to sync world grid." };
      if (syncData.roomMeta) {
        if (syncData.roomMeta.maxPlayers) this.state.coopMaxPlayers = Number(syncData.roomMeta.maxPlayers);
        if (syncData.roomMeta.difficulty && DIFFICULTIES[syncData.roomMeta.difficulty]) {
          this.state.difficulty = syncData.roomMeta.difficulty;
        }
      }
      if (syncData.shared) {
        this.applyCoopSharedState(syncData.shared);
      }
      this._suppressCoopBroadcast = true;
      try {
        const liveEdits = syncData.liveEdits;
        if (Array.isArray(liveEdits)) {
          for (let bi = 0; bi < liveEdits.length; bi++) {
            const batch = liveEdits[bi];
            if (!batch || !Array.isArray(batch.edits)) continue;
            const bid = batch.bodyId || "earth";
            for (let i = 0; i < batch.edits.length; i++) {
              const [c, r, t, s] = batch.edits[i];
              this.setActiveTile(c, r, t, s || 0, bid);
            }
          }
        } else if (liveEdits && typeof liveEdits === "object") {
          for (const [bid, editsList] of Object.entries(liveEdits)) {
            if (!Array.isArray(editsList)) continue;
            for (let i = 0; i < editsList.length; i++) {
              const [c, r, t, s] = editsList[i];
              this.setActiveTile(c, r, t, s || 0, bid);
            }
          }
        }
      } finally {
        this._suppressCoopBroadcast = false;
      }
      if (Array.isArray(syncData.players)) {
        const mySlot = this.state.coopSlot || 1;
        this.coopPlayers = new Map();
        for (let i = 0; i < syncData.players.length; i++) {
          const p = syncData.players[i];
          if (!p || p.slot === mySlot) continue;
          const pc = (p.player && typeof p.player.col === "number")
            ? p.player.col
            : (typeof p.col === "number" ? p.col : this.getWorldCenterCol());
          const pr = (p.player && typeof p.player.row === "number")
            ? p.player.row
            : (typeof p.row === "number" ? p.row : -1);
          const px = (pc + 0.5) * TILE_SIZE;
          const py = (pr + 1) * TILE_SIZE;
          this.coopPlayers.set(p.slot, {
            slot: p.slot,
            nickname: p.nickname || `Player ${p.slot}`,
            online: !!p.online,
            bodyId: "earth",
            col: pc,
            row: pr,
            x: px,
            y: py,
            renderX: px,
            renderY: py,
            vx: 0,
            vy: 0,
            facing: 1,
            aimDir: "right",
            quad: "top",
            gravRot: 0,
            onSurface: pr === -1,
            upgrades: {},
          });
        }
      }
      this._worldLodBodyId = "";
      this._circMiniBodyId = "";
      this._minimapKey = "";
      this._fullMapKey = "";
      this.world.version++;
      this.markSaveDirty();
      this.notifyUI("coop_sync");
      return { ok: true };
    }

    isCellOccupiedByCoopPlayer(tc, tr, bodyId = this.state.currentBodyId || "earth") {
      if (!this.state.isCoop || !this.coopPlayers || this.coopPlayers.size === 0) return false;
      for (const pt of this.coopPlayers.values()) {
        if (!pt || !pt.online || pt.flightActive) continue;
        if ((pt.bodyId || "earth") !== bodyId) continue;
        if (pt.col === tc && pt.row === tr) return true;
        if (pt.targetCol === tc && pt.targetRow === tr && Math.abs((pt.targetCol ?? -9999) - tc) === 0) return true;
      }
      return false;
    }

    attachCoopSession(session) {
      if (this.coopSession && this.coopSession !== session) {
        this.coopSession.disconnect();
      }
      this.coopSession = session;
      if (!this.coopPlayers) this.coopPlayers = new Map();
      if (!session) {
        this.coopPlayers.clear();
        return;
      }
      session.onWelcome = (msg) => {
        if (msg.shared) this.applyCoopSharedState(msg.shared);
        if (Array.isArray(msg.players)) {
          for (let i = 0; i < msg.players.length; i++) {
            const p = msg.players[i];
            if (!p || p.slot === session.slot) continue;
            const prev = this.coopPlayers.get(p.slot);
            this.coopPlayers.set(p.slot, {
              ...(prev || {
                bodyId: "earth",
                col: this.getWorldCenterCol(),
                row: -1,
                x: (this.getWorldCenterCol() + 0.5) * TILE_SIZE,
                y: 0,
                renderX: (this.getWorldCenterCol() + 0.5) * TILE_SIZE,
                renderY: 0,
                vx: 0,
                vy: 0,
                facing: 1,
                aimDir: "right",
                quad: "top",
                gravRot: 0,
                onSurface: true,
                upgrades: {},
              }),
              slot: p.slot,
              nickname: p.nickname || `Player ${p.slot}`,
              online: !!p.online,
            });
          }
        } else if (msg.partnerNickname) {
          const pSlot = session.slot === 1 ? 2 : 1;
          const prev = this.coopPlayers.get(pSlot);
          this.coopPlayers.set(pSlot, {
            ...(prev || {
              bodyId: "earth",
              col: 20,
              row: -1,
              x: 20.5 * TILE_SIZE,
              y: 0,
              renderX: 20.5 * TILE_SIZE,
              renderY: 0,
              vx: 0,
              vy: 0,
              facing: 1,
              aimDir: "right",
              quad: "top",
              gravRot: 0,
              onSurface: true,
              upgrades: {},
            }),
            nickname: msg.partnerNickname,
            online: !!msg.partnerOnline,
            slot: pSlot,
          });
        }
        this.sendCoopPos(true);
        if (this.onCoopUpdate) this.onCoopUpdate("welcome");
      };
      session.onPartnerStatus = (msg) => {
        const pSlot = msg.slot || 2;
        if (pSlot === session.slot) return;
        const prev = this.coopPlayers.get(pSlot);
        const entry = {
          ...(prev || {
            bodyId: "earth",
            col: this.getWorldCenterCol(),
            row: -1,
            x: (this.getWorldCenterCol() + 0.5) * TILE_SIZE,
            y: 0,
            renderX: (this.getWorldCenterCol() + 0.5) * TILE_SIZE,
            renderY: 0,
            vx: 0,
            vy: 0,
            facing: 1,
            aimDir: "right",
            quad: "top",
            gravRot: 0,
            onSurface: true,
            upgrades: {},
          }),
          slot: pSlot,
          nickname: msg.nickname || `Player ${pSlot}`,
          online: !!msg.online,
        };
        this.coopPlayers.set(pSlot, entry);
        this.toast(
          msg.online ? "Partner Connected!" : "Partner Offline",
          `${entry.nickname} ${msg.online ? "joined your Co-op world!" : "disconnected — keep playing anytime!"}`,
          msg.online ? "good" : "info"
        );
        if (this.onCoopUpdate) this.onCoopUpdate("status");
      };
      session.onPartnerPos = (msg) => {
        const pSlot = msg.slot || 2;
        if (pSlot === session.slot) return;
        const prev = this.coopPlayers.get(pSlot);
        const sameBody = prev && prev.bodyId === (msg.bodyId || "earth");
        const jumpDist = prev ? Math.hypot((msg.x ?? 0) - prev.renderX, (msg.y ?? 0) - prev.renderY) : 9999;
        const snap = !sameBody || jumpDist > TILE_SIZE * 5;
        const entry = {
          slot: pSlot,
          nickname: msg.nickname || `Player ${pSlot}`,
          online: true,
          bodyId: msg.bodyId || "earth",
          col: msg.col ?? 20,
          row: msg.row ?? -1,
          targetCol: msg.targetCol ?? null,
          targetRow: msg.targetRow ?? null,
          x: msg.x ?? 20.5 * TILE_SIZE,
          y: msg.y ?? 0,
          vx: Number(msg.vx) || 0,
          vy: Number(msg.vy) || 0,
          renderX: snap ? (msg.x ?? 20.5 * TILE_SIZE) : prev.renderX,
          renderY: snap ? (msg.y ?? 0) : prev.renderY,
          facing: msg.facing || 1,
          aimDir: msg.aimDir || "right",
          isDig: !!msg.isDig,
          onSurface: msg.onSurface !== undefined ? !!msg.onSurface : (prev?.onSurface ?? true),
          quad: msg.quad || "top",
          gravRot: typeof msg.gravRot === "number" ? msg.gravRot : 0,
          flightActive: !!msg.flightActive,
          flightX: msg.flightX || 0,
          flightY: msg.flightY || 0,
          lastRecvAt: this.time,
          upgrades: msg.upgrades || prev?.upgrades || {},
        };
        this.coopPlayers.set(pSlot, entry);
        if (this.state.isCoop && entry.bodyId !== (this.state.currentBodyId || "earth")) {
          this.state.coopTwoWorlds = true;
          this.checkAchievements(false);
        }
      };
      session.onTileEdits = (msg) => {
        this._suppressCoopBroadcast = true;
        try {
          const bid = msg.bodyId || "earth";
          const edits = msg.edits || [];
          for (let i = 0; i < edits.length; i++) {
            const [c, r, t, s] = edits[i];
            this.setActiveTile(c, r, t, s || 0, bid);
          }
        } finally {
          this._suppressCoopBroadcast = false;
        }
        this.notifyUI("coop_edit");
      };
      session.onSharedEvent = (msg) => {
        if (msg.shared) this.applyCoopSharedState(msg.shared);
        const fromMe = msg.fromSlot === session.slot;
        if (msg.kind === "gift_cash" && !fromMe) {
          const amt = Math.floor(Number(msg.data?.amount) || 0);
          if (amt > 0) {
            this.state.money += amt;
            this.state.maxCashHeld = Math.max(this.state.maxCashHeld || 0, this.state.money);
            sound.playCash();
            this.toast("Cash Received!", `${msg.fromNickname || "Partner"} sent you $${amt.toLocaleString()}!`, "good");
            this.notifyUI("coop_gift");
          }
        } else if (msg.kind === "ping" && !fromMe) {
          const lbl = msg.data?.label || "Check this spot!";
          sound.playBraceClick();
          this.toast("Partner Ping!", `${msg.fromNickname || "Partner"}: ${lbl} (${msg.data?.bodyId || "earth"})`, "info", 5500);
        } else if (msg.kind === "core_broken" && !fromMe) {
          sound.playVictory();
          this.toast("Partner Breached Core!", `${msg.fromNickname || "Partner"} broke the ${String(msg.data?.bodyId || "earth").toUpperCase()} Core! Unlocked for everyone!`, "good", 7000);
          this.notifyUI("coop_core");
        } else if (msg.kind === "heart_claimed" && !fromMe) {
          const claimSlot = msg.data?.slot || msg.fromSlot;
          if (!this.state.coopHeartClaims) this.state.coopHeartClaims = {};
          this.state.coopHeartClaims[claimSlot] = true;
          this.toast("Heart Claimed!", `${msg.fromNickname || "Partner"} claimed a Heart of the Earth chest!`, "info", 5000);
        } else if (msg.kind === "levitation_done") {
          if (msg.allLevitatedNow || msg.bothLevitatedNow) {
            this.completeSpaceUnlock();
          } else if (!fromMe) {
            this.toast("Partner Levitated!", `${msg.fromNickname || "Partner"} finished 5-min levitation! Reach 10,000m and levitate to unlock 2D Earth & Moon!`, "good", 7000);
          }
        }
        this.checkAchievements(false);
        if (this.onCoopUpdate) this.onCoopUpdate("event");
      };
      session.onSaveSync = (msg) => {
        if (msg.shared) this.applyCoopSharedState(msg.shared);
        const fromMe = msg.fromSlot === session.slot;
        if (!fromMe) {
          const slot = this.getActiveSlotIndex() ?? 0;
          this.saveToSlot(slot, null, true);
          session.ackSave({
            myState: this.state,
            myPlayer: { col: this.player.col, row: this.player.row },
          });
          this.toast("Room Saved by Partner!", `${msg.fromNickname || "Partner"} saved the shared world — your slot #${slot + 1} was synced too!`, "good", 4500);
        }
      };
      session.connect();
    }

    detachCoopSession() {
      if (this.coopSession) {
        this.coopSession.disconnect();
        this.coopSession = null;
      }
      if (this.coopPlayers) this.coopPlayers.clear();
    }

    sendCoopPos(force = false) {
      if (!this.coopSession || !this.state.isCoop) return;
      const activeBody = this.getActiveBody();
      const onSurface = this.isStandingOnOuterSurface();
      const quad = onSurface ? this.getBodyQuadrant(this.player.col, this.player.row, activeBody) : "top";
      const gravRot = onSurface ? this.getQuadrantGravity(quad).rot : 0;
      const stp = this.player.step;
      let vx = 0;
      let vy = 0;
      if (stp && stp.duration > 0.001) {
        vx = (stp.endX - stp.startX) / stp.duration;
        vy = (stp.endY - stp.startY) / stp.duration;
      }
      this.coopSession.sendPos({
        bodyId: this.state.currentBodyId || "earth",
        col: this.player.col,
        row: this.player.row,
        targetCol: stp ? stp.targetCol : null,
        targetRow: stp ? stp.targetRow : null,
        stepDur: stp ? stp.duration : 0,
        isDig: !!(stp && stp.isDig),
        x: this.player.x,
        y: this.player.y,
        vx,
        vy,
        facing: this.player.facing,
        aimDir: this.player.aimDir,
        onSurface,
        quad,
        gravRot,
        ts: Date.now(),
        flightActive: !!this.flight.active,
        flightX: this.flight.x || 0,
        flightY: this.flight.y || 0,
        upgrades: {
          drill: this.state.upgrades.drill || 0,
          fuel: this.state.upgrades.fuel || 0,
          cargo: this.state.upgrades.cargo || 0,
          engine: this.state.upgrades.engine || 0,
          hull: this.state.upgrades.hull || 0,
        },
      }, force);
    }

    sendCoopCashGift(amount) {
      const amt = Math.floor(Number(amount) || 0);
      if (!this.state.isCoop || !this.coopSession || amt <= 0 || this.state.money < amt) {
        return { ok: false, error: amt > this.state.money ? "Not enough cash!" : "Enter a valid amount." };
      }
      this.state.money -= amt;
      this.state.coopCashGifted = (this.state.coopCashGifted || 0) + amt;
      this.coopSession.sendCashGift(amt);
      this.checkAchievements(false);
      this.markSaveDirty();
      this.notifyUI("coop_gift_sent");
      return { ok: true, amount: amt };
    }

    sendCoopPing(label = "Look here!") {
      if (!this.state.isCoop || !this.coopSession) return false;
      this.state.coopPingsSent = (this.state.coopPingsSent || 0) + 1;
      this.coopSession.sendPing(label, this.state.currentBodyId || "earth", this.player.col, this.player.row);
      this.checkAchievements(false);
      this.markSaveDirty();
      return true;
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

    getOreTextColor(min) {
      if (!min || !min.color) return "#fde047";
      const hex = String(min.color).replace("#", "");
      const full = hex.length === 3 ? hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2] : hex;
      const n = parseInt(full, 16);
      if (Number.isNaN(n)) return min.color;
      const r = (n >> 16) & 255;
      const g = (n >> 8) & 255;
      const b = n & 255;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum < 70 && min.shineColor) {
        const sh = String(min.shineColor).replace("#", "");
        const sFull = sh.length === 3 ? sh[0] + sh[0] + sh[1] + sh[1] + sh[2] + sh[2] : sh;
        const sn = parseInt(sFull, 16);
        if (!Number.isNaN(sn)) {
          const sr = (sn >> 16) & 255;
          const sg = (sn >> 8) & 255;
          const sb = sn & 255;
          const mr = Math.round(r * 0.45 + sr * 0.55);
          const mg = Math.round(g * 0.45 + sg * 0.55);
          const mb = Math.round(b * 0.45 + sb * 0.55);
          return `#${((1 << 24) + (mr << 16) + (mg << 8) + mb).toString(16).slice(1)}`;
        }
      }
      return min.color;
    }

    spawnOreFloatText(oreId, oreName, slotsPerUnit, pricePerUnit, color) {
      const lineGapPx = 17;
      const maxStackPx = lineGapPx * 13;
      const fmtVal = (val) => {
        const s = expandIntegerString(val);
        return s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
      };
      const buildTxt = (cnt, sl, pr) => `x${cnt} ${oreName} [${sl} ${sl === 1 ? "slot" : "slots"}] ($${fmtVal(pr)})`;

      // Item #10: Merge identical ore types into one row with multiplier (x1, x2, ...)
      for (let i = 0; i < this.floatingTexts.length; i++) {
        const ex = this.floatingTexts[i];
        if (ex.stackAboveRig && ex.oreKey === oreId && ex.life > 0) {
          ex.count = (ex.count || 1) + 1;
          ex.totalSlots = (ex.totalSlots || slotsPerUnit) + slotsPerUnit;
          ex.totalPrice = (ex.totalPrice || 0) + pricePerUnit;
          ex.text = buildTxt(ex.count, ex.totalSlots, ex.totalPrice);
          ex.life = 2.0;
          const oldStackPx = ex.stackPx || 0;
          if (oldStackPx > 0) {
            ex.stackPx = 0;
            for (let j = 0; j < this.floatingTexts.length; j++) {
              const other = this.floatingTexts[j];
              if (other !== ex && other.stackAboveRig && other.stackPx < oldStackPx) {
                other.stackPx += lineGapPx;
              }
            }
          }
          return;
        }
      }

      if (this.floatingTexts.length >= 40) {
        this.floatingTexts.shift();
      }
      for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
        const ex = this.floatingTexts[i];
        if (ex.stackAboveRig) {
          ex.stackPx += lineGapPx;
          if (ex.stackPx > maxStackPx) {
            this.floatingTexts.splice(i, 1);
          }
        }
      }
      this.floatingTexts.push({
        x: this.player ? this.player.x : 0,
        y: this.player ? this.player.y : 0,
        stackPx: 0,
        oreKey: oreId,
        count: 1,
        totalSlots: slotsPerUnit,
        totalPrice: pricePerUnit,
        text: buildTxt(1, slotsPerUnit, pricePerUnit),
        color,
        life: 2.0,
        stackAboveRig: true,
      });
    }

    spawnRewardFloatText(mergeKey, icon, label, reward, color) {
      const lineGapPx = 17;
      const maxStackPx = lineGapPx * 13;
      const fmtVal = (val) => {
        const s = expandIntegerString(val);
        return s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
      };
      const buildTxt = (cnt, totalRew) => {
        const prefix = icon ? `${icon} ` : "";
        return totalRew > 0
          ? `x${cnt} ${prefix}${label} (+$${fmtVal(totalRew)})`
          : `x${cnt} ${prefix}${label}`;
      };

      for (let i = 0; i < this.floatingTexts.length; i++) {
        const ex = this.floatingTexts[i];
        if (ex.stackAboveRig && ex.oreKey === mergeKey && ex.life > 0) {
          ex.count = (ex.count || 1) + 1;
          ex.totalPrice = (ex.totalPrice || 0) + (reward || 0);
          ex.text = buildTxt(ex.count, ex.totalPrice);
          ex.life = 2.2;
          const oldStackPx = ex.stackPx || 0;
          if (oldStackPx > 0) {
            ex.stackPx = 0;
            for (let j = 0; j < this.floatingTexts.length; j++) {
              const other = this.floatingTexts[j];
              if (other !== ex && other.stackAboveRig && other.stackPx < oldStackPx) {
                other.stackPx += lineGapPx;
              }
            }
          }
          return;
        }
      }

      if (this.floatingTexts.length >= 40) {
        this.floatingTexts.shift();
      }
      for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
        const ex = this.floatingTexts[i];
        if (ex.stackAboveRig) {
          ex.stackPx += lineGapPx;
          if (ex.stackPx > maxStackPx) {
            this.floatingTexts.splice(i, 1);
          }
        }
      }
      this.floatingTexts.push({
        x: this.player ? this.player.x : 0,
        y: this.player ? this.player.y : 0,
        stackPx: 0,
        oreKey: mergeKey,
        count: 1,
        totalPrice: reward || 0,
        text: buildTxt(1, reward || 0),
        color,
        life: 2.2,
        stackAboveRig: true,
      });
    }

    // Item #30: Multi-segment rich floating text (e.g. dual-color upgrade level old -> new!)
    spawnRichFloatText(segments, life = 2.4, stackAboveRig = true) {
      if (!Array.isArray(segments) || segments.length === 0) return;
      const plainText = segments.map((s) => s.text || "").join("");
      const firstCol = segments[0]?.color || "#ffffff";
      if (this.floatingTexts.length >= 40) this.floatingTexts.shift();
      if (stackAboveRig) {
        const lineGapPx = 17;
        const maxStackPx = lineGapPx * 13;
        for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
          const ex = this.floatingTexts[i];
          if (ex.stackAboveRig) {
            ex.stackPx += lineGapPx;
            if (ex.stackPx > maxStackPx) this.floatingTexts.splice(i, 1);
          }
        }
      }
      this.floatingTexts.push({
        x: this.player ? this.player.x : 0,
        y: this.player ? this.player.y : 0,
        stackPx: 0,
        text: plainText,
        segments,
        color: firstCol,
        life,
        stackAboveRig,
      });
    }

    // Item #30: Cascade sold ore rows cheapest -> richest at 0.05s intervals
    queueSoldOreFloatTexts(sortedGroups) {
      if (!Array.isArray(sortedGroups) || sortedGroups.length === 0) return;
      if (!Array.isArray(this.pendingFloatQueue)) this.pendingFloatQueue = [];
      for (let i = 0; i < sortedGroups.length; i++) {
        const g = sortedGroups[i];
        const cnt = g.count || 1;
        const totalVal = g.total || 0;
        const fmtVal = expandIntegerString(totalVal).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
        this.pendingFloatQueue.push({
          text: `SOLD x${cnt} ${g.name} (+$${fmtVal})`,
          color: g.color || "#4ade80",
          life: 2.0,
        });
      }
      if (this.pendingFloatTimer <= 0) this.pendingFloatTimer = 0.001;
    }

    recordBlockBestiary(key) {
      if (!key) return;
      if (!this.state.blocksBestiary) this.state.blocksBestiary = {};
      this.state.blocksBestiary[key] = (this.state.blocksBestiary[key] || 0) + 1;
    }

    tickCoopOreRegen(dt) {
      if (!this.state || !this.state.isCoop) return;
      const diffId = this.getDifficultyDef().id;
      const intervalSec = diffId === "easy" ? 300 : diffId === "medium" ? 1200 : 0;
      if (intervalSec <= 0) return;
      this.coopOreRegenTimer = (this.coopOreRegenTimer || 0) + dt;
      if (this.coopOreRegenTimer < intervalSec) return;
      this.coopOreRegenTimer -= intervalSec;
      const initCounts = this.world && this.world.initialLayerOreCounts;
      if (!initCounts || !this.world) return;
      const wCols = this.getWorldCols();
      const occupied = new Set();
      if (this.player) occupied.add(`${this.player.col},${this.player.row}`);
      if (this.coopPlayers) {
        for (const pt of this.coopPlayers.values()) {
          if (pt && pt.online && pt.bodyId === "earth") occupied.add(`${pt.col},${pt.row}`);
        }
      }
      // Count current ores per (sIdx, mIdx) and spawn at most 1 per missing pair
      const curCounts = {};
      for (let r = 0; r < GRID_ROWS; r++) {
        const sIdx = getStratumIndexForRow(r);
        for (let c = 0; c < wCols; c++) {
          if (this.world.getType(c, r) === TILE.MINERAL) {
            const sub = this.world.getSub(c, r);
            const k = `${sIdx}:${sub}`;
            curCounts[k] = (curCounts[k] || 0) + 1;
          }
        }
      }
      const spawned = [];
      for (const [key, baseCount] of Object.entries(initCounts)) {
        if ((curCounts[key] || 0) >= baseCount) continue;
        const [sStr, mStr] = key.split(":");
        const sIdx = parseInt(sStr, 10);
        const mIdx = parseInt(mStr, 10);
        const st = STRATA[sIdx];
        if (!st) continue;
        for (let attempt = 0; attempt < 24; attempt++) {
          const rc = 1 + Math.floor(Math.random() * Math.max(1, wCols - 2));
          const rr = st.rowStart + Math.floor(Math.random() * Math.max(1, st.rowEnd - st.rowStart + 1));
          if (rr < 0 || rr >= GRID_ROWS) continue;
          if (occupied.has(`${rc},${rr}`)) continue;
          if (this.world.getType(rc, rr) === TILE.DIRT) {
            this.setActiveTile(rc, rr, TILE.MINERAL, mIdx, "earth");
            spawned.push([rc, rr]);
            break;
          }
        }
      }
      if (spawned.length > 0) this.flushCoopEdits();
    }

    spawnFloatText(x, y, text, color = "#fef08a", stackAboveRig = false) {
      if (this.floatingTexts.length >= 40) {
        this.floatingTexts.shift();
      }
      if (stackAboveRig) {
        const lineGapPx = 17;
        const maxStackPx = lineGapPx * 13;
        for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
          const ex = this.floatingTexts[i];
          if (ex.stackAboveRig) {
            ex.stackPx += lineGapPx;
            if (ex.stackPx > maxStackPx) {
              this.floatingTexts.splice(i, 1);
            }
          }
        }
        this.floatingTexts.push({
          x: this.player ? this.player.x : x,
          y: this.player ? this.player.y : y,
          stackPx: 0,
          text,
          color,
          life: 1.75,
          stackAboveRig: true,
        });
        return;
      }
      this.floatingTexts.push({
        x,
        y,
        stackPx: 0,
        text,
        color,
        life: 1.35,
        stackAboveRig: false,
      });
    }

    recordLastTeleport(bodyId, col, row, name, gateId = null) {
      if (!bodyId || typeof col !== "number" || typeof row !== "number") return;
      this.state.lastTeleportNode = {
        bodyId,
        col: Math.floor(col),
        row: Math.floor(row),
        name: name || `${bodyId} Gate`,
        gateId: gateId || null,
      };
    }

    dieNow() {
      this.triggerDeath("EMERGENCY SELF-DESTRUCT");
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
      const feeRate = this.getDifficultyDef().rescueFee ?? 0.35;
      const fee = Math.floor(this.state.money * feeRate);

      this.state.money = Math.max(0, this.state.money - fee);
      this.state.cargo = [];
      this.state.deaths++;

      const stats = this.getStats();
      this.state.hull = stats.maxHull;
      this.state.fuel = Math.max(10, Math.round(stats.maxFuel * 0.5));
      this.state.heat = 0;
      this.flight.active = false;
      this.flight.coronaWarn = false;
      this.flight.crashWarn = null;
      this.flight.warpIdx = 0;
      this.flight.thrusting = false;
      this.flight.canInstantLand = false;
      this.flight.landingTargetBody = null;

      // Respawn at last teleport passed over (unless unshielded Sun -> safe fallback to Earth Surface Hub)
      const lt = this.state.lastTeleportNode;
      const canUseSun = !!(stats.solarShield && stats.solarHull);
      let respawnLabel = "Earth Surface Teleport Hub";
      if (lt && lt.bodyId && Space && Space.BODY_BY_ID[lt.bodyId] && (lt.bodyId !== "sun" || canUseSun)) {
        this.state.currentBodyId = lt.bodyId;
        this.player.col = lt.col;
        this.player.row = lt.row;
        this.player.x = (lt.col + 0.5) * TILE_SIZE;
        this.player.y = (lt.row + 1) * TILE_SIZE;
        this.player.step = null;
        this.player.fuelOutTimer = 0;
        this.player.teleportFlash = 0.85;
        this.worldZoom = this.getTargetWorldZoom();
        const viewW = this.canvas.width / this.worldZoom;
        const viewH = this.canvas.height / this.worldZoom;
        this.camX = this.player.x - viewW * 0.5;
        this.camY = this.player.y - viewH * 0.52;
        this.revealCurrentVision();
        respawnLabel = lt.name || `${Space.getBody(lt.bodyId).name} Teleport Gate`;
      } else {
        this.state.currentBodyId = "earth";
        this.resetPlayerToSurface();
      }
      if (this.onBuildingPrompt) this.onBuildingPrompt(null);
      this.paused = true;
      this.modalOpen = true;
      this.markSaveDirty();
      // Item #15: Persist post-death state immediately in Canonical Ironman / Auto-Save mode!
      if (this.isCanonicalIronman() || this.isAutoSaveEnabled()) {
        const s = this.getActiveSlotIndex() ?? 0;
        this.saveToSlot(s, null, true, true);
      }
      this.notifyUI("death");

      if (this.onDeath) {
        this.onDeath({
          cause,
          fee,
          cargoLost,
          cargoLostValue,
          remainingMoney: this.state.money,
          respawnLabel,
        });
      }
    }

    collectSquareContents(col, row, fromBlast = false, batchSkipSave = false, batchIdx = 0) {
      const activeBody = this.getActiveBody();
      const isMainEarth = activeBody.id === "earth" && this.isEarthCoreStrip(col, row);
      const cell = this.getActiveTile(col, row, activeBody.id);
      const type = cell.type;
      const sub = cell.sub;
      if (type === TILE.EMPTY || type === TILE.BEDROCK || type === TILE.CONCRETE || type === TILE.TELEPORT) return;
      if (fromBlast && type === TILE.CORE) return;

      const wx = (col + 0.5) * TILE_SIZE;
      const wy = (row + 0.5) * TILE_SIZE;
      const st = isMainEarth ? STRATA[this.getEarthStratumIdx(col, row)] : { fill: activeBody.crustColor || "#64748b", speck: "#cbd5e1" };
      const stats = this.getStats();
      const isWide = batchSkipSave && batchIdx > 0;

      if (type === TILE.MINERAL) {
        const min = Space ? Space.getAnyMineralByIndex(sub) : getMineralByIndex(sub);
        if (min) {
          this.recordBlockBestiary(`ore:${min.id}`);
          if (!this.state.mineralsMined) this.state.mineralsMined = {};
          this.state.mineralsMined[min.id] = (this.state.mineralsMined[min.id] || 0) + 1;
          if (!isWide || batchIdx % 4 === 0) this.spawnParticles(wx, wy, min.color, isWide ? 4 : 12, 140);
          const itemSlots = min.slots || 1;
          const adjVal = this.getAdjustedOreValue(min.value);
          if (this.getCargoUsedSlots() + itemSlots <= stats.maxCargo) {
            this.state.cargo.push({
              mineralIndex: min.index,
              id: min.id,
              name: min.name,
              value: adjVal,
              color: min.color,
              slots: itemSlots,
            });
            if (!isWide || batchIdx % 6 === 0) sound.playMineralPickup(Math.min(20, min.index));
            this.spawnOreFloatText(min.id, min.name, itemSlots, adjVal, this.getOreTextColor(min));
          } else {
            if (!isWide) {
              sound.playDenied();
              this.spawnFloatText(wx, wy - 14, `CARGO FULL! (${itemSlots} slots)`, "#f87171", true);
              this.toast("Cargo Bay Full!", `Needs ${itemSlots} free slot(s). Sell ores or upgrade Cargo Bay!`, "warn");
            }
          }
        }
      } else if (type === TILE.RELIC) {
        const relic = getRelicByIndex(sub);
        this.recordBlockBestiary(`relic:${relic.id}`);
        this.state.relicsFound = (this.state.relicsFound || 0) + 1;
        this.state.money += relic.value;
        this.state.totalEarned += relic.value;
        if (relic.id === "heart_of_earth") {
          this.state.foundHeartRelic = true;
          if (this.state.isCoop) {
            const mySlot = this.state.coopSlot || 1;
            if (!this.state.coopHeartClaims) this.state.coopHeartClaims = {};
            this.state.coopHeartClaims[mySlot] = true;
            if (this.coopSession && !this._suppressCoopBroadcast) {
              this.coopSession.sendSharedEvent("heart_claimed", { slot: mySlot });
            }
          }
        }
        this.spawnParticles(wx, wy, relic.color, 18, 170);
        sound.playUpgrade();
        this.spawnFloatText(wx, wy - 16, `${relic.name} +$${relic.value.toLocaleString()}!`, "#fde047", true);
        this.toast(`Relic Found: ${relic.name}!`, `Instant bonus +$${relic.value.toLocaleString()} credited!`, "good");
      } else if (type === TILE.GAS) {
        this.recordBlockBestiary("hazard:gas");
        sound.playExplosion();
        this.spawnParticles(wx, wy, "#84cc16", 20, 200);
        if (!fromBlast) {
          this.state.hazardsHit = (this.state.hazardsHit || 0) + 1;
          this.spawnFloatText(wx, wy - 16, `GAS POCKET EXPLOSION!`, "#bef264");
          this.damageHull(Math.max(6, Math.round(18 * stats.lavaMult)), "GAS EXPLOSION");
        }
      } else if (type === TILE.LAVA) {
        this.recordBlockBestiary("hazard:lava");
        sound.playExplosion();
        this.spawnParticles(wx, wy, "#f97316", 18, 190);
        if (!fromBlast) {
          this.state.hazardsHit = (this.state.hazardsHit || 0) + 1;
          this.spawnFloatText(wx, wy - 16, `MAGMA BURN!`, "#fb923c");
          this.damageHull(Math.max(8, Math.round(28 * stats.lavaMult)), "MELTED IN LAVA");
        }
      } else if (type === TILE.CORE) {
        this.recordBlockBestiary(`core:${sub}`);
        if (activeBody.id !== "earth") {
          if (!isWide) {
            sound.playExplosion();
            this.addShake(10, 0.3);
          }
          const reward = sub === 3 ? (activeBody.coreRewardCash || 500000000) : Math.round((activeBody.coreRewardCash || 100000000) * (sub === 2 ? 0.35 : 0.15));
          this.state.money += reward;
          this.state.totalEarned += reward;
          this.spawnParticles(wx, wy, sub === 3 ? "#ff1f3d" : sub === 2 ? "#ff7300" : "#fde047", isWide ? 8 : 28, 220);
          const cIcon = "";
          const cLabel = sub === 3
            ? `${activeBody.name.toUpperCase()} CORE`
            : sub === 2
              ? `${activeBody.name.toUpperCase()} INNER CORE`
              : `${activeBody.name.toUpperCase()} OUTER CORE`;
          const cCol = sub === 3 ? "#fde047" : sub === 2 ? "#fb923c" : "#fef08a";
          this.spawnRewardFloatText(`core:${activeBody.id}:${sub}`, cIcon, cLabel, reward, cCol);
          if (sub === 3) {
            if (!Array.isArray(this.state.coredBodies)) this.state.coredBodies = [];
            if (!this.state.coredBodies.includes(activeBody.id)) {
              this.state.coredBodies.push(activeBody.id);
              if (this.coopSession && !this._suppressCoopBroadcast) {
                this.coopSession.sendSharedEvent("core_broken", { bodyId: activeBody.id });
              }
              sound.playVictory();
              this.toast(
                `${activeBody.name.toUpperCase()} CORE BREACHED!`,
                activeBody.id === "sun"
                  ? `YOU CONQUERED THE SOLAR SYSTEM! Reward +$${reward.toLocaleString()}!`
                  : `Reward +$${reward.toLocaleString()}! Check Upgrade Garage for new tech!`,
                "good",
                8000
              );
              const diffId = this.getDifficultyDef().id;
              if (activeBody.id === "sun") {
                if (diffId === "easy") this.state.easyCompleted = true;
                if (diffId === "medium") this.state.mediumCompleted = true;
                if (diffId === "hard") this.state.hardCompleted = true;
                if (diffId === "extreme") this.state.extremeCompleted = true;
                if (diffId === "canonical") this.state.canonicalCompleted = true;
                this.checkAchievements(false);
                if (this.onVictory) {
                  this.paused = true;
                  this.modalOpen = true;
                  this.onVictory({
                    isSunVictory: true,
                    difficulty: diffId,
                    money: this.state.money,
                    totalEarned: this.state.totalEarned,
                    blocksDug: this.state.blocksDug,
                    maxDepthM: this.state.maxDepthM,
                    deaths: this.state.deaths,
                  });
                }
              }
            }
          }
        } else if (sub === 3) {
          this.spawnParticles(wx, wy, "#ff001e", 42, 260);
          this.spawnParticles(wx, wy, "#ffff00", 28, 220);
          this.addShake(16, 0.8);
          sound.playVictory();
          this.state.planetCoreBroken = true;
          if (this.coopSession && !this._suppressCoopBroadcast) {
            this.coopSession.sendSharedEvent("core_broken", { bodyId: "earth" });
          }
          this.spawnRewardFloatText("core:earth:3", "", "PLANET CORE BREACHED!", 0, "#fde047");
          this.toast("PLANET CORE BREACHED!", "You shattered the fiery heart at 5,000m!", "good");
        } else if (sub === 2) {
          this.state.coreOrangeBroken = (this.state.coreOrangeBroken || 0) + 1;
          if (!isWide) {
            sound.playExplosion();
            this.addShake(10, 0.35);
          }
          this.state.money += 750000;
          this.state.totalEarned += 750000;
          this.spawnParticles(wx, wy, "#ff5e00", isWide ? 8 : 24, 210);
          this.spawnRewardFloatText("core:earth:2", "", "INNER CORE", 750000, "#fb923c");
        } else {
          this.state.coreYellowBroken = (this.state.coreYellowBroken || 0) + 1;
          if (!isWide) {
            sound.playExplosion();
            this.addShake(8, 0.25);
          }
          this.state.money += 250000;
          this.state.totalEarned += 250000;
          this.spawnParticles(wx, wy, "#ffff00", isWide ? 8 : 20, 180);
          this.spawnRewardFloatText("core:earth:1", "", "OUTER CORE", 250000, "#fef08a");
        }
      } else {
        if (type === TILE.BOULDER) {
          this.recordBlockBestiary("rock:boulder");
          this.state.bouldersBroken = (this.state.bouldersBroken || 0) + 1;
        } else if (isMainEarth) {
          this.recordBlockBestiary(`stratum:${st.id || "dirt"}`);
        } else {
          const dPctB = Math.max(0, Math.min(1, (activeBody.radius - Math.hypot(col, row)) / Math.max(1, activeBody.radius)));
          const lInfoB = Space ? Space.getBodyLayerInfo(activeBody, dPctB, this.world.seed) : { layerIdx: 0 };
          this.recordBlockBestiary(`body:${activeBody.id}:L${lInfoB.layerIdx || 0}`);
        }
        if (!isWide || batchIdx % 5 === 0) this.spawnParticles(wx, wy, st.fill, isWide ? 3 : 8, 100);
        if (!isWide || batchIdx % 8 === 0) sound.playRockBreak();
      }

      this.setActiveTile(col, row, TILE.EMPTY, 0, activeBody.id);
      this.state.blocksDug++;
      if (!batchSkipSave) {
        this.flushCoopEdits();
        this.checkMissions();
        if (type !== TILE.DIRT || this.time - this.lastAchCheckAt >= 0.5) {
          this.lastAchCheckAt = this.time;
          this.checkAchievements(false);
        }
        this.markSaveDirty();
        this.notifyUI("dig");
      } else {
        this.markSaveDirty();
      }

      if (activeBody.id === "earth" && type === TILE.CORE && sub === 3) {
        if (window.SteamBridge && typeof window.SteamBridge.unlockAchievement === "function") {
          window.SteamBridge.unlockAchievement("CORE_BREAKER");
        }
        if (this.onVictory) {
          this.paused = true;
          this.modalOpen = true;
          this.onVictory({
            difficulty: this.getDifficultyDef().id,
            isEasyCap: this.getDifficultyDef().id === "easy",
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

    useConsumable(_id) {
      return false;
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
      const activeBodySpd = this.getActiveBody();
      const effMoveSpd = this.getEffectiveMoveSpeed(activeBodySpd, stats);
      const effSurfSpd = this.getEffectiveSurfaceSpeed(activeBodySpd, stats);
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

      // Boundary checks: cols 1..(worldCols - 2) before Space Secret Unlock; circular planet open afterwards!
      const activeBody = this.getActiveBody();
      const wCols = this.getWorldCols();
      const isCircularMode = !!this.state.spaceUnlocked || activeBody.id !== "earth";
      if (!isCircularMode && (tc < 1 || tc > wCols - 2)) {
        this.clearDigHold();
        return false;
      }
      // Item #6: Two Co-op players cannot overlap the same cell!
      if (this.isCellOccupiedByCoopPlayer(tc, tr, activeBody.id)) {
        this.clearDigHold();
        if (this.player.deniedCooldown <= 0) {
          sound.playBraceClick();
          this.player.deniedCooldown = 0.25;
        }
        return false;
      }

      // Item #13: Smooth underground cleared-tunnel speed ramp-up above Drive Engine Lv.4 + Drill Lv.4 (10.8 blk/s)
      const UNDERGROUND_RAMP_THRESHOLD = 10.8;
      let moveSpdNow = effMoveSpd;
      if (effMoveSpd > UNDERGROUND_RAMP_THRESHOLD && !this.isStandingOnOuterSurface()) {
        const rampFrac = Math.min(1, (this.undergroundTunnelRunTime || 0) / 0.45);
        const startSpd = Math.max(UNDERGROUND_RAMP_THRESHOLD, effMoveSpd * 0.42);
        moveSpdNow = startSpd + (effMoveSpd - startSpd) * (rampFrac * rampFrac);
      }

      const consumeFreshIfMatch = () => {
        if (this.player.freshPressDir === dir) {
          this.player.freshPressDir = null;
        }
      };

      const isSolidAt = (qc, qr) => {
        const ct = this.getActiveTile(qc, qr, activeBody.id);
        return ct.type !== TILE.EMPTY && ct.type !== TILE.TELEPORT;
      };
      const isSolidOrTpAt = (qc, qr) => {
        const ct = this.getActiveTile(qc, qr, activeBody.id);
        return ct.type !== TILE.EMPTY;
      };

      // Case 1: Unified 4-Quadrant Circular Surface Rim Walking (geometric rim + endless corner running + rotating-keys guide!)
      if (isCircularMode && this.isOnSurfaceRim(c, r, activeBody)) {
        const quad = this.getBodyQuadrant(c, r, activeBody);
        const grav = this.getQuadrantGravity(quad);
        const isTangent =
          (quad === "top" || quad === "bottom")
            ? (dir === "left" || dir === "right")
            : (dir === "up" || dir === "down");
        // Item #12: Track rotating-keys guide when on left/right/bottom surface quarters
        if (quad === "left" || quad === "right" || quad === "bottom") {
          if (!this.state.sideControlsGuideDone && !this.sideGuideState.dismissed) {
            this.sideGuideState.active = true;
            this.sideGuideState.quad = quad;
            if ((quad === "left" || quad === "right") && isTangent && !this.sideGuideState.primaryPressed) {
              this.sideGuideState.primaryPressed = true;
              this.sideGuideState.fadeTimer = 5.0;
            }
          }
        } else if (this.sideGuideState.active && !this.sideGuideState.primaryPressed) {
          this.sideGuideState.active = false;
        }
        const stepVecX = tc - c;
        const stepVecY = tr - r;
        const isOutwardSky = stepVecX === -grav.gx && stepVecY === -grav.gy;
        // Endless rim running: if player is continuously holding the same key from the prior rim quadrant, wrap seamlessly across the corner!
        const cxB = activeBody.id === "earth" ? Space.EARTH_CX : 0;
        const cyB = activeBody.id === "earth" ? Space.EARTH_CY : 0;
        const continuingRimKey = !!(this.player.rimHoldActive && this.player.rimHoldDir === dir && Math.abs(Math.abs(c - cxB) - Math.abs(r - cyB)) <= 6);

        if (isOutwardSky && !continuingRimKey) {
          this.clearDigHold();
          return false;
        }
        if (isTangent || continuingRimKey) {
          const candidates = [
            [tc, tr],
            [tc - grav.gx, tr - grav.gy],
            [tc + grav.gx, tr + grav.gy],
            [tc - grav.gx * 2, tr - grav.gy * 2],
            [tc + grav.gx * 2, tr + grav.gy * 2],
          ];
          if (Math.abs(Math.abs(c - cxB) - Math.abs(r - cyB)) <= 6) {
            // Walk clockwise or counter-clockwise tangent candidates across 45-degree corner
            candidates.push(
              [c + Math.sign(stepVecX || -Math.sign(c - cxB)), r + Math.sign(stepVecY || -Math.sign(r - cyB))],
              [c - Math.sign(c - cxB), r],
              [c, r - Math.sign(r - cyB)],
              [tc + (stepVecY !== 0 ? -Math.sign(c - cxB) : 0), tr + (stepVecX !== 0 ? -Math.sign(r - cyB) : 0)],
              [tc + (stepVecY !== 0 ? Math.sign(c - cxB) : 0), tr + (stepVecX !== 0 ? Math.sign(r - cyB) : 0)]
            );
          }
          let destC = tc;
          let destR = tr;
          let canWalk = false;
          for (let i = 0; i < candidates.length; i++) {
            const fc = candidates[i][0];
            const fr = candidates[i][1];
            if (fc === c && fr === r) continue;
            if (this.isOnSurfaceRim(fc, fr, activeBody) && !this.isCellOccupiedByCoopPlayer(fc, fr, activeBody.id)) {
              destC = fc;
              destR = fr;
              canWalk = true;
              break;
            }
          }
          if (canWalk) {
            this.clearDigHold();
            consumeFreshIfMatch();
            this.player.rimHoldActive = true;
            this.player.rimHoldDir = dir;
            this.player.step = {
              startX: this.player.x,
              startY: this.player.y,
              endX: (destC + 0.5) * TILE_SIZE,
              endY: (destR + 1) * TILE_SIZE,
              targetCol: destC,
              targetRow: destR,
              dir,
              isDig: false,
              progress: 0,
              duration: 1 / Math.max(1, effSurfSpd),
              fuelCost: 0,
            };
            sound.playStepTick(true);
            return true;
          }
          this.clearDigHold();
          return false;
        }
        this.player.rimHoldActive = false;
        // Only the inward normal key (S top, W bottom, D left, A right) falls through to enter/dig!
      } else {
        this.player.rimHoldActive = false;
      }

      // Case 1: Driving along Earth's central Surface Bridge (row === -1, cols 0..41)
      if (activeBody.id === "earth" && r === -1 && this.isEarthCoreStrip(c, 0)) {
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
            duration: 1 / Math.max(1, effSurfSpd),
            fuelCost: 0,
          };
          sound.playStepTick(true);
          return true;
        }
        // Only go down when user explicitly presses S / ArrowDown!
      }

      // Climbing back onto Earth's central top surface from row 0
      if (activeBody.id === "earth" && tr === -1 && this.isEarthCoreStrip(tc, 0)) {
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
          duration: 1 / Math.max(1, effMoveSpd),
          fuelCost: 0.085 / stats.fuelEff,
        };
        sound.playStepTick(false);
        return true;
      }

      // Case 1B: Driving along the 10,000m reversed Antipode surface (row === GRID_ROWS - 1)
      if (activeBody.id === "earth" && r === GRID_ROWS - 1 && this.isEarthCoreStrip(c, GRID_ROWS - 1)) {
        if (dir === "down" && !this.state.spaceUnlocked) {
          this.clearDigHold();
          return false;
        }
        if (dir === "left" || dir === "right") {
          this.clearDigHold();
          consumeFreshIfMatch();
          let destR = GRID_ROWS - 1;
          if (this.state.spaceUnlocked && !this.isEarthCoreStrip(tc, destR)) {
            const dc = tc - Space.EARTH_CX;
            const span = Math.sqrt(Math.max(0, Space.EARTH_COLLISION_R * Space.EARTH_COLLISION_R - dc * dc));
            destR = Math.floor(Space.EARTH_CY + span);
          }
          this.player.step = {
            startX: this.player.x,
            startY: this.player.y,
            endX: (tc + 0.5) * TILE_SIZE,
            endY: (destR + 1) * TILE_SIZE,
            targetCol: tc,
            targetRow: destR,
            dir,
            isDig: false,
            progress: 0,
            duration: 1 / Math.max(1, effSurfSpd),
            fuelCost: 0,
          };
          sound.playStepTick(true);
          return true;
        }
      }

      if (activeBody.id === "earth" && !isCircularMode && tr >= GRID_ROWS) {
        this.clearDigHold();
        if (this.player.deniedCooldown <= 0) {
          sound.playDenied();
          this.player.deniedCooldown = 0.55;
        }
        return false;
      }

      // Target underground square check
      const cell = this.getActiveTile(tc, tr, activeBody.id);
      const type = cell.type;

      // Item #9: Co-op Heart of the Earth chests — strictly 1 per player!
      const isHeartClaimedByMe = () => {
        if (!this.state.isCoop) return false;
        const mySlot = this.state.coopSlot || 1;
        return !!(this.state.foundHeartRelic || (this.state.coopHeartClaims && this.state.coopHeartClaims[mySlot]));
      };

      const minMoveStepDur = 1 / Math.max(1, moveSpdNow);
      const maxDigMoveFloor = 1 / Math.max(1, effMoveSpd);

      // Helper to compute exact single-block dig duration & fuel cost for smart optimal power splitting
      const getSingleBlockMetrics = (qc, qr, qCell) => {
        const qType = qCell.type;
        if (activeBody.id !== "earth") {
          const bInfo = Space ? Space.getBodyBlockInfo(activeBody, qCell, qc, qr, this.world.seed) : null;
          const baseDur = bInfo ? bInfo.durationBase : 0.35;
          const reqLv = bInfo?.reqDrillLv || 11;
          const refTiers = Space ? Space.getMergedTiers("drill") : UPGRADE_TRACKS.drill.tiers;
          const refSpd = (refTiers[reqLv] && refTiers[reqLv].speed) ? refTiers[reqLv].speed : 900;
          const speedRatio = Math.max(0.25, (stats.drillSpeed || 1) / Math.max(1, refSpd));
          const rawDur = baseDur / speedRatio;
          const dur = qType === TILE.CORE ? Math.min(30.0, rawDur) : rawDur;
          const fuel = Math.max(0.35, bInfo?.fuelBase || 48) / stats.fuelEff;
          return { dur, fuel };
        }
        const qEffR = getEarthCellEffectiveRow(qc, qr, wCols, this.getWorldCenterCol());
        const sIdx = getStratumIndexForEffRow(qEffR);
        const qSt = STRATA[sIdx];
        const nextSt = STRATA[Math.min(STRATA.length - 1, sIdx + 1)];
        const layerFrac = Math.max(0, Math.min(1, (qEffR - qSt.rowStart) / Math.max(1, qSt.rowEnd - qSt.rowStart)));
        const qFuelMult = qSt.fuelMult || 1.0;
        const nextFuelMult = nextSt && nextSt !== qSt ? Math.max(qFuelMult, nextSt.fuelMult || qFuelMult) : qFuelMult * 1.25;
        const gradFuelRatio = (qFuelMult + (nextFuelMult - qFuelMult) * (layerFrac * 0.65)) / Math.max(0.1, qFuelMult);
        const overScale = 900 / Math.max(900, stats.drillSpeed || 900);
        if (qType === TILE.CORE) {
          const qCoreSub = qCell.sub;
          const baseCoreDur = qCoreSub === 3 ? 66.0 : qCoreSub === 2 ? 26.0 : 13.0;
          const dur = (TEST_FAST_CORE ? baseCoreDur * 0.04 : baseCoreDur) * overScale;
          const obsEffHardness = 15 + Math.pow(115 - 15, 0.72) * 1.4;
          const obsFuelPerSec = Math.max(0.32, obsEffHardness * 0.52) / stats.fuelEff / 2.0;
          return { dur, fuel: obsFuelPerSec * baseCoreDur };
        }
        let qHard = qSt.hardness;
        if (qType === TILE.BOULDER) {
          qHard *= 2.4;
        } else if (qType === TILE.MINERAL) {
          const qMin = getMineralByIndex(qCell.sub);
          qHard *= qMin && qMin.hardnessMult ? qMin.hardnessMult : 1.15;
        } else if (qType === TILE.RELIC) {
          qHard *= 1.25;
        }
        const drillLvCur = this.state.upgrades.drill || 0;
        let dur;
        if (qSt.id === "black_obsidian") {
          dur = 2.0 * overScale;
        } else if (drillLvCur >= 11) {
          // High-tier drills slice weak Earth rock like butter (NO per-block 0.05s clamp!)
          dur = qHard / Math.max(1, stats.drillSpeed);
        } else {
          dur = Math.max(0.13, Math.min(12.0, qHard / Math.max(0.35, stats.drillSpeed)));
        }
        const effFuelHard = qHard <= 15 ? qHard : 15 + Math.pow(qHard - 15, 0.72) * 1.4;
        const fuelDiffMult = this.getDifficultyDef().fuelUseMult || 1.0;
        const fuel = (Math.max(0.32, effFuelHard * 0.52 * gradFuelRatio) * fuelDiffMult) / stats.fuelEff;
        return { dur, fuel };
      };

      const drillLvNow = this.state.upgrades.drill || 0;
      const effWNow = this.getEffectiveDrillWidth(activeBody);
      const swathNow = getSwathRange(effWNow);
      const isLowFuelGuard = this.state.fuel <= stats.maxFuel * 0.10;
      if (!isLowFuelGuard) this.lowFuelDigContinuous = false;

      const buildSideTargets = (centerIsCore, centerCoreSub) => {
        const list = [];
        if (effWNow <= 1) return list;
        for (let k = swathNow.left; k <= swathNow.right; k++) {
          if (k === 0) continue;
          const sc = dir === "up" || dir === "down" ? tc + k : tc;
          const sr = dir === "up" || dir === "down" ? tr : tr + k;
          if (!isCircularMode && (sc < 1 || sc > wCols - 2)) continue;
          if (activeBody.id === "earth" && !isCircularMode && (sr < 0 || sr >= GRID_ROWS - 1)) continue;
          if (!this.isInsideSolidDisk(sc, sr, activeBody)) continue;
          const sCell = this.getActiveTile(sc, sr, activeBody.id);
          if (
            sCell.type === TILE.EMPTY ||
            sCell.type === TILE.BEDROCK ||
            sCell.type === TILE.CONCRETE ||
            sCell.type === TILE.TELEPORT
          ) continue;
          if (sCell.type === TILE.CORE && (!centerIsCore || sCell.sub > centerCoreSub)) continue;
          if (sCell.type === TILE.RELIC && sCell.sub === 4 && isHeartClaimedByMe()) continue;

          if (activeBody.id !== "earth") {
            const sInfo = Space ? Space.getBodyBlockInfo(activeBody, sCell, sc, sr, this.world.seed) : null;
            if (sInfo && sInfo.reqDrillLv > drillLvNow) continue;
          } else {
            const sEffR = getEarthCellEffectiveRow(sc, sr, wCols, this.getWorldCenterCol());
            const sSt = STRATA[getStratumIndexForEffRow(sEffR)];
            if (sSt.minDrillLv > drillLvNow) continue;
            if (sCell.type === TILE.BOULDER && !stats.canBreakBoulder) continue;
            if (sCell.type === TILE.MINERAL) {
              const sMin = getMineralByIndex(sCell.sub);
              if (sMin && sMin.minDrillLv > drillLvNow) continue;
            }
          }
          list.push({ col: sc, row: sr, cell: sCell });
        }
        return list;
      };

      // Already-mined ("used") empty square or indestructible Teleport Gate
      if (type === TILE.EMPTY || type === TILE.TELEPORT) {
        this.clearDigHold();
        // Outside planetary radius: allow stepping onto ANY geometric surface rim tile (even next to untouched grass!)
        const outsideDisk = !this.isInsideSolidDisk(tc, tr, activeBody);
        const onOuterSurfaceEmpty =
          type === TILE.EMPTY &&
          outsideDisk &&
          (isCircularMode
            ? this.isOnSurfaceRim(tc, tr, activeBody)
            : (activeBody.id === "earth" && this.isEarthCoreStrip(tc, 0) && (tr === -1 || tr === GRID_ROWS - 1)));
        if (outsideDisk && type === TILE.EMPTY && !onOuterSurfaceEmpty) {
          this.lowFuelDigContinuous = false;
          return false;
        }
        // Bullet #4: Empty center with multi-width drill (>=3) & fuel > 10% activates side-block digging!
        if (type === TILE.EMPTY && !outsideDisk && !isLowFuelGuard && effWNow >= 3) {
          const emptySideTargets = buildSideTargets(false, 0);
          if (emptySideTargets.length > 0) {
            if (!hasFuel) {
              sound.playDenied();
              return false;
            }
            let totalDur = 0;
            let totalFuel = 0;
            for (let si = 0; si < emptySideTargets.length; si++) {
              const m = getSingleBlockMetrics(emptySideTargets[si].col, emptySideTargets[si].row, emptySideTargets[si].cell);
              totalDur += m.dur;
              totalFuel += m.fuel;
            }
            consumeFreshIfMatch();
            this.player.step = {
              startX: this.player.x,
              startY: this.player.y,
              endX: (tc + 0.5) * TILE_SIZE,
              endY: (tr + 1) * TILE_SIZE,
              targetCol: tc,
              targetRow: tr,
              sideTargets: emptySideTargets.map((st) => ({ col: st.col, row: st.row })),
              centerIsEmpty: true,
              dir,
              isDig: true,
              progress: 0,
              duration: Math.max(maxDigMoveFloor, totalDur),
              fuelCost: totalFuel,
            };
            return true;
          }
        }
        if (!hasFuel && !onOuterSurfaceEmpty) {
          this.lowFuelDigContinuous = false;
          sound.playDenied();
          return false;
        }
        // Moving onto an empty/teleport cell stops continuous low-fuel digging!
        this.lowFuelDigContinuous = false;
        consumeFreshIfMatch();
        const emptyDepthFrac = activeBody.id === "earth"
          ? Math.max(0, Math.min(1, getEarthCellEffectiveRow(tc, tr) / 999))
          : Math.max(0, Math.min(1, (activeBody.radius - Math.hypot(tc, tr)) / Math.max(1, activeBody.radius)));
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
          duration: onOuterSurfaceEmpty ? (1 / Math.max(1, effSurfSpd)) : minMoveStepDur,
          fuelCost: onOuterSurfaceEmpty ? 0 : (0.085 * (1 + emptyDepthFrac * 0.6)) / stats.fuelEff,
        };
        sound.playStepTick(onOuterSurfaceEmpty);
        return true;
      }

      // Non-empty solid square:
      // Bullet #5: Fuel > 10% -> ZERO delay; Fuel <= 10% -> Strict 1.0s hold on FIRST dig after ANY stop/move/cancel!
      const isFreshOnSameCell =
        this.player.freshPressDir === dir &&
        this.player.freshPressCol === c &&
        this.player.freshPressRow === r;
      const canDigImmediately = !isLowFuelGuard || this.lowFuelDigContinuous;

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
        if (this.player.digHoldTimer < LOW_FUEL_BRACE_SEC) {
          return false;
        }
      }

      this.clearDigHold();
      this.player.freshPressDir = null;

      const canWarn = isFreshOnSameCell || this.player.deniedCooldown <= 0;
      const drillLv = drillLvNow;

      // Non-Earth circular body block gating & smart optimal multi-width drill power splitting
      if (activeBody.id !== "earth") {
        if (!hasFuel) {
          this.lowFuelDigContinuous = false;
          if (canWarn) {
            sound.playDenied();
            this.player.deniedCooldown = 0.65;
          }
          return false;
        }
        const bInfo = Space ? Space.getBodyBlockInfo(activeBody, cell, tc, tr, this.world.seed) : null;
        if (bInfo && bInfo.reqDrillLv > drillLv) {
          this.lowFuelDigContinuous = false;
          if (canWarn) {
            sound.playLockedClink();
            this.spawnParticles((tc + 0.5) * TILE_SIZE, (tr + 0.5) * TILE_SIZE, "#c084fc", 8, 95);
            this.spawnFloatText((tc + 0.5) * TILE_SIZE, tr * TILE_SIZE + 8, `NEED DRILL LV.${bInfo.reqDrillLv}!`, "#f87171");
            this.toast("Drill Too Weak!", `${bInfo.name} requires Drill Lv.${bInfo.reqDrillLv}!`, "warn");
            this.player.deniedCooldown = 0.65;
          }
          return false;
        }
        const sideTargetsRaw = buildSideTargets(type === TILE.CORE, cell.sub);
        const centerM = getSingleBlockMetrics(tc, tr, cell);
        let dur = centerM.dur;
        let fuelCost = centerM.fuel;
        for (let si = 0; si < sideTargetsRaw.length; si++) {
          const sm = getSingleBlockMetrics(sideTargetsRaw[si].col, sideTargetsRaw[si].row, sideTargetsRaw[si].cell);
          dur += sm.dur;
          fuelCost += sm.fuel;
        }
        if (isLowFuelGuard) this.lowFuelDigContinuous = true;
        this.player.step = {
          startX: this.player.x,
          startY: this.player.y,
          endX: (tc + 0.5) * TILE_SIZE,
          endY: (tr + 1) * TILE_SIZE,
          targetCol: tc,
          targetRow: tr,
          sideTargets: sideTargetsRaw.map((st) => ({ col: st.col, row: st.row })),
          dir,
          isDig: true,
          progress: 0,
          duration: Math.max(maxDigMoveFloor, dur),
          fuelCost,
        };
        return true;
      }

      if (type === TILE.RELIC && cell.sub === 4 && isHeartClaimedByMe()) {
        this.lowFuelDigContinuous = false;
        if (canWarn) {
          sound.playLockedClink();
          this.spawnFloatText((tc + 0.5) * TILE_SIZE, tr * TILE_SIZE + 8, "ALREADY CLAIMED 1 HEART!", "#f87171");
          this.toast("Heart Limit Reached", "Each Co-op player can claim only ONE Heart of the Earth chest!", "warn");
          this.player.deniedCooldown = 0.7;
        }
        return false;
      }

      if (type === TILE.BEDROCK) {
        this.lowFuelDigContinuous = false;
        if (canWarn) {
          sound.playLockedClink();
          this.toast("Solid Bedrock", "Indestructible planet crust boundary.", "warn");
          this.player.deniedCooldown = 0.65;
        }
        return false;
      }
      if (type === TILE.CONCRETE) {
        this.lowFuelDigContinuous = false;
        if (canWarn) {
          sound.playLockedClink();
          this.toast("Building Pad", "Can't drill under buildings — use open dirt or the Main Shaft!", "warn");
          this.player.deniedCooldown = 0.65;
        }
        return false;
      }
      if (!hasFuel) {
        this.lowFuelDigContinuous = false;
        if (canWarn) {
          sound.playDenied();
          this.player.deniedCooldown = 0.65;
        }
        return false;
      }

      // Unified Earth drill-level & hardness gating (uses radial depth near core & outside 0..cols!)
      const effR = getEarthCellEffectiveRow(tc, tr, wCols, this.getWorldCenterCol());
      const st = STRATA[getStratumIndexForEffRow(effR)];
      if (st.minDrillLv > drillLv) {
        this.lowFuelDigContinuous = false;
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
          this.lowFuelDigContinuous = false;
          if (canWarn) {
            sound.playLockedClink();
            this.spawnParticles((tc + 0.5) * TILE_SIZE, (tr + 0.5) * TILE_SIZE, "#fde047", 10, 120);
            this.spawnFloatText((tc + 0.5) * TILE_SIZE, tr * TILE_SIZE + 8, `PLANET CORE: DRILL LV.11!`, "#fde047");
            this.toast("Core Shielded!", "Requires Drill Lv.11 (Planetary Core-Breaker) to breach the 5×5 Planet Core!", "warn");
            this.player.deniedCooldown = 0.65;
          }
          return false;
        }
        const coreSub = cell.sub;
        const sideTargetsRaw = buildSideTargets(true, coreSub);
        const centerM = getSingleBlockMetrics(tc, tr, cell);
        let duration = centerM.dur;
        let fuelCost = centerM.fuel;
        for (let si = 0; si < sideTargetsRaw.length; si++) {
          const sm = getSingleBlockMetrics(sideTargetsRaw[si].col, sideTargetsRaw[si].row, sideTargetsRaw[si].cell);
          duration += sm.dur;
          fuelCost += sm.fuel;
        }
        if (isLowFuelGuard) this.lowFuelDigContinuous = true;
        this.player.step = {
          startX: this.player.x,
          startY: this.player.y,
          endX: (tc + 0.5) * TILE_SIZE,
          endY: (tr + 1) * TILE_SIZE,
          targetCol: tc,
          targetRow: tr,
          sideTargets: sideTargetsRaw.map((st) => ({ col: st.col, row: st.row })),
          dir,
          isDig: true,
          progress: 0,
          duration,
          fuelCost,
        };
        return true;
      }

      if (type === TILE.MINERAL) {
        const min = getMineralByIndex(cell.sub);
        if (min && min.minDrillLv > drillLv) {
          this.lowFuelDigContinuous = false;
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
        this.lowFuelDigContinuous = false;
        if (canWarn) {
          sound.playDenied();
          this.spawnFloatText((tc + 0.5) * TILE_SIZE, tr * TILE_SIZE + 8, `BOULDER: DRILL LV.3!`, "#f87171");
          this.toast("Hard Rock Boulder!", "Requires Drill Lv.3 (Titanium Teeth) or Dynamite [3]!", "warn");
          this.player.deniedCooldown = 0.65;
        }
        return false;
      }

      const sideTargetsRaw = buildSideTargets(false, 0);
      const centerM = getSingleBlockMetrics(tc, tr, cell);
      let duration = centerM.dur;
      let fuelCost = centerM.fuel;
      for (let si = 0; si < sideTargetsRaw.length; si++) {
        const sm = getSingleBlockMetrics(sideTargetsRaw[si].col, sideTargetsRaw[si].row, sideTargetsRaw[si].cell);
        duration += sm.dur;
        fuelCost += sm.fuel;
      }
      if (isLowFuelGuard) this.lowFuelDigContinuous = true;

      this.player.step = {
        startX: this.player.x,
        startY: this.player.y,
        endX: (tc + 0.5) * TILE_SIZE,
        endY: (tr + 1) * TILE_SIZE,
        targetCol: tc,
        targetRow: tr,
        sideTargets: sideTargetsRaw.map((st) => ({ col: st.col, row: st.row })),
        dir,
        isDig: true,
        progress: 0,
        duration: Math.max(maxDigMoveFloor, duration),
        fuelCost,
      };
      return true;
    }

    update(dtRaw) {
      const dt = Math.min(0.05, dtRaw);
      this.lastFrameDt = dt;
      this.time += dt;

      const totalWidth = this.getWorldCols() * TILE_SIZE;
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
        if (f.stackAboveRig) {
          f.stackPx = (f.stackPx || 0) + 26 * dt;
        } else {
          f.y -= 28 * dt;
        }
        if (f.life <= 0) {
          const last = this.floatingTexts.length - 1;
          if (i !== last) this.floatingTexts[i] = this.floatingTexts[last];
          this.floatingTexts.pop();
        }
      }
      // Item #30: Cascade queued Sell All ore rows cheapest -> richest at 0.05s cadence
      if (this.pendingFloatQueue && this.pendingFloatQueue.length > 0) {
        this.pendingFloatTimer -= dt;
        while (this.pendingFloatQueue.length > 0 && this.pendingFloatTimer <= 0) {
          const nxt = this.pendingFloatQueue.shift();
          this.spawnFloatText(this.player ? this.player.x : 0, this.player ? this.player.y : 0, nxt.text, nxt.color, true);
          const pushed = this.floatingTexts[this.floatingTexts.length - 1];
          if (pushed && nxt.life) pushed.life = nxt.life;
          this.pendingFloatTimer += 0.05;
        }
      }
      // Item #12: Side controls rotating-keys guide 5s fade after pressing primary rotated key on left/right quarter
      if (this.sideGuideState && this.sideGuideState.primaryPressed && !this.sideGuideState.dismissed) {
        this.sideGuideState.fadeTimer -= dt;
        if (this.sideGuideState.fadeTimer <= 0) {
          this.sideGuideState.dismissed = true;
          this.sideGuideState.active = false;
          this.state.sideControlsGuideDone = true;
          this.markSaveDirty();
        }
      }
      // Item #8: Slow Co-op ore regeneration (Easy 5 min, Medium 20 min)
      if (!this.paused && this.state.isCoop) {
        this.tickCoopOreRegen(dt);
      }
      if (this.shakeTimer > 0) {
        this.shakeTimer = Math.max(0, this.shakeTimer - dt);
        if (this.shakeTimer <= 0) this.shakeMag = 0;
      }
      if (this.player.teleportFlash > 0) {
        this.player.teleportFlash = Math.max(0, this.player.teleportFlash - dt);
      }

      // Smooth drill-width zoom runs continuously even in parallel behind an open shop/building modal!
      const statsPre = this.getStats();
      const targetZoom = this.getTargetWorldZoom();
      const zDiff = targetZoom - this.worldZoom;
      if (Math.abs(zDiff) > 0.0004) {
        const logRatio = Math.abs(Math.log(Math.max(0.05, targetZoom) / Math.max(0.05, this.worldZoom)));
        const rate = 5.5 + Math.min(8.5, logRatio * 7.0);
        this.worldZoom += zDiff * (1 - Math.exp(-rate * dt));
        if (this.player) {
          const curViewW = this.canvas.width / Math.max(0.08, this.worldZoom);
          const curViewH = this.canvas.height / Math.max(0.08, this.worldZoom);
          const tCamX = this.player.x - curViewW * 0.5;
          const tCamY = this.player.y - curViewH * 0.52;
          if (this.state.spaceUnlocked || this.getActiveBody().id !== "earth") {
            this.camX = tCamX;
            this.camY = tCamY;
          } else {
            const worldW = this.getWorldCols() * TILE_SIZE;
            const worldH = GRID_ROWS * TILE_SIZE + 320;
            this.camX = worldW <= curViewW ? (worldW - curViewW) * 0.5 : Math.max(0, Math.min(worldW - curViewW, tCamX));
            this.camY = Math.max(-320, Math.min(Math.max(0, worldH - curViewH), tCamY));
          }
        }
      } else {
        this.worldZoom = targetZoom;
      }

      if (this.paused) {
        sound.setLoops(false, false);
        return;
      }

      if (this.isAutoSaveEnabled()) {
        this.autoSaveTimer += dt;
        if (this.autoSaveTimer >= 1.0) {
          this.autoSaveTimer = this.autoSaveTimer % 1.0;
          if (this.saveDirty) {
            this.saveNow(false);
          }
        }
      }

      if (this.mapMode === 2) {
        sound.setLoops(false, false);
        const up = !!(this.keys["KeyW"] || this.keys["ArrowUp"]);
        const down = !!(this.keys["KeyS"] || this.keys["ArrowDown"]);
        const left = !!(this.keys["KeyA"] || this.keys["ArrowLeft"]);
        const right = !!(this.keys["KeyD"] || this.keys["ArrowRight"]);

        if (this.state.spaceUnlocked || this.flight.active || this.getActiveBody().id !== "earth") {
          const panPx = 260 * dt;
          const zNow = Math.max(1e-7, this.fullMapZoomPx);
          if (up && !down) { this.fullMapCenterUY -= panPx / zNow; this.fullMapStarOffY -= panPx * 0.18; }
          if (down && !up) { this.fullMapCenterUY += panPx / zNow; this.fullMapStarOffY += panPx * 0.18; }
          if (left && !right) { this.fullMapCenterUX -= panPx / zNow; this.fullMapStarOffX -= panPx * 0.18; }
          if (right && !left) { this.fullMapCenterUX += panPx / zNow; this.fullMapStarOffX += panPx * 0.18; }
          // Bullet #16: Smooth decelerating drag inertia stored in screen px/s (zoom-independent!)
          if (Math.abs(this.fullMapDragVelX) > 4 || Math.abs(this.fullMapDragVelY) > 4) {
            const dxPx = this.fullMapDragVelX * dt;
            const dyPx = this.fullMapDragVelY * dt;
            this.fullMapCenterUX -= dxPx / zNow;
            this.fullMapCenterUY -= dyPx / zNow;
            this.fullMapStarOffX -= dxPx * 0.18;
            this.fullMapStarOffY -= dyPx * 0.18;
            const decay = Math.exp(-3.8 * dt);
            this.fullMapDragVelX *= decay;
            this.fullMapDragVelY *= decay;
          } else {
            this.fullMapDragVelX = 0;
            this.fullMapDragVelY = 0;
          }
          this.clampCircularFullMapCamera();
          return;
        }

        const b = this.getMapBounds();
        const dim = this.getFullMapVisibleRows(this.canvas.width, this.canvas.height, b);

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
          // Slower gentle start (1.4 rows/s = 7 m/s) ramping gradually over 3.6s to ~241 rows/s
          const t = Math.min(1, this.fullMapScrollHoldTime / 3.6);
          const speed = 1.4 + 240 * (t * t * t);
          this.scrollFullMap(vDir * speed * dt, b, dim);
        } else {
          this.fullMapScrollDir = 0;
          this.fullMapScrollHoldTime = 0;
        }

        if (Math.abs(this.fullMapWheelVel) > 0.2) {
          this.scrollFullMap(this.fullMapWheelVel * dt, b, dim);
          this.fullMapWheelVel *= Math.exp(-12.0 * dt);
          if (this.fullMapScrollRow <= b.accR0 + 0.001 || this.fullMapScrollRow >= dim.maxScrollRow - 0.001) {
            this.fullMapWheelVel = 0;
          }
        } else {
          this.fullMapWheelVel = 0;
        }

        if (dim.maxColOffset > 0) {
          const colSpeed = Math.max(10, dim.colsOnScreen * 0.9);
          if (left && !right) this.panFullMapCols(-colSpeed * dt);
          else if (right && !left) this.panFullMapCols(colSpeed * dt);
        }
        return;
      }

      const stats = statsPre;

      if (this.flight.active) {
        this.updateSpaceFlight(dt, stats);
        return;
      }

      // Advance retro speech typewriter
      if (this.speech && this.speech.text) {
        if (this.speech.shownChars < this.speech.text.length) {
          this.speech.charTimer += dt;
          while (this.speech.charTimer >= 1 / 30 && this.speech.shownChars < this.speech.text.length) {
            this.speech.charTimer -= 1 / 30;
            const ch = this.speech.text[this.speech.shownChars];
            this.speech.shownChars++;
            if (ch !== " " && ch !== ".") sound.playTalkBlip(ch.charCodeAt(0));
          }
        } else if (this.speech.holdTimer > 0) {
          this.speech.holdTimer -= dt;
          if (this.speech.holdTimer <= 0) this.speech.text = "";
        }
      }

      // Secret 5-Minute Antipode Monologue & Levitation Trigger (Earth bottom surface)
      const activeBody0 = this.getActiveBody();
      const anyMoveOrSpace =
        this.keys["KeyW"] || this.keys["ArrowUp"] ||
        this.keys["KeyS"] || this.keys["ArrowDown"] ||
        this.keys["KeyA"] || this.keys["ArrowLeft"] ||
        this.keys["KeyD"] || this.keys["ArrowRight"] ||
        this.keys["Space"];
      const atAntipodeBottom =
        activeBody0.id === "earth" &&
        Math.abs(this.player.row - (GRID_ROWS - 1)) <= 1 &&
        this.isStandingOnOuterSurface();
      if (atAntipodeBottom && !this.player.step && !this.modalOpen && !anyMoveOrSpace) {
        this.antipodeIdleTimer += dt;
        const secretWait = TEST_FAST_SECRET ? 3.0 : 300.0;
        const timeScale = secretWait / 300.0;

        if (!this.state.antipodeMonologueDone) {
          for (let i = ANTIPODE_DIALOGUES.length - 1; i >= 0; i--) {
            if (this.antipodeIdleTimer >= ANTIPODE_DIALOGUES[i].atSec * timeScale) {
              if (i > this.speech.lastIdx) {
                this.speech.lastIdx = i;
                this.speech.text = ANTIPODE_DIALOGUES[i].text;
                this.speech.shownChars = 0;
                this.speech.charTimer = 0;
                this.speech.holdTimer = Math.max(4.0, 22.0 * timeScale);
              }
              break;
            }
          }
        }

        if (this.antipodeIdleTimer >= secretWait) {
          this.levitateActive = true;
          if (!this.state.spaceUnlocked) {
            this.triggerSpaceSecretUnlock();
          }
        }
      } else if (anyMoveOrSpace) {
        this.cancelIdleAndLevitation();
      } else if (!atAntipodeBottom) {
        this.antipodeIdleTimer = 0;
        this.levitateActive = false;
      }

      if (this.levitateActive && atAntipodeBottom && !this.player.step && !anyMoveOrSpace) {
        this.levitateHeight = Math.min(0.85, this.levitateHeight + dt * 1.1);
      } else {
        this.levitateHeight = Math.max(0, this.levitateHeight - dt * 2.5);
      }

      // Safety gravity pull if somehow standing unsupported outside solid disk / rim
      if (
        (this.state.spaceUnlocked || activeBody0.id !== "earth") &&
        !this.flight.active &&
        !this.levitateActive &&
        !this.player.step &&
        !this.isInsideSolidDisk(this.player.col, this.player.row, activeBody0) &&
        !this.isOnSurfaceRim(this.player.col, this.player.row, activeBody0)
      ) {
        const gq = this.getQuadrantGravity(this.getBodyQuadrant(this.player.col, this.player.row, activeBody0));
        for (let k = 1; k <= 6; k++) {
          const fc = this.player.col + gq.gx * k;
          const fr = this.player.row + gq.gy * k;
          if (this.isOnSurfaceRim(fc, fr, activeBody0)) {
            this.player.step = {
              startX: this.player.x,
              startY: this.player.y,
              endX: (fc + 0.5) * TILE_SIZE,
              endY: (fr + 1) * TILE_SIZE,
              targetCol: fc,
              targetRow: fr,
              dir: gq.gx > 0 ? "right" : gq.gx < 0 ? "left" : gq.gy > 0 ? "down" : "up",
              isDig: false,
              progress: 0,
              duration: 0.08 * k,
              fuelCost: 0,
            };
            break;
          }
          if (this.isInsideSolidDisk(fc, fr, activeBody0)) break;
        }
      }

      // WALL-E Extinguisher Flight Liftoff STRICTLY from outer planet/moon/Sun surface (never underground!)
      const canLiftoffNow = this.isStandingOnOuterSurface() && (!this.player.step || !this.player.step.isDig);
      if (this.keys["Space"] && !this.modalOpen && canLiftoffNow) {
        if (this.state.spaceUnlocked && stats.canFly) {
          if ((this.state.spaceFuel || 0) <= 0.1) {
            if (this.player.deniedCooldown <= 0) {
              sound.playDenied();
              this.toast("Empty Space Fuel!", "Buy or Refuel Space Fuel before launching!", "warn");
              this.player.deniedCooldown = 2.0;
            }
          } else {
            this.launchIntoSpace(stats);
            return;
          }
        }
      }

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
          if (this.coopSession) this.sendCoopPos(true);
        }

        const stp = this.player.step;
        if (stp.isDig) {
          isDrillingNow = true;
          this.lastDigAt = this.time;
          this.undergroundTunnelRunTime = 0;
        } else if (stp.targetRow >= 0 || this.player.row >= 0) {
          isDrivingFast = true;
          this.undergroundTunnelRunTime = (this.undergroundTunnelRunTime || 0) + budget;
        }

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
            this.lastDigAt = this.time;
          }
          this.markSaveDirty();

          if (stp.isDig) {
            const sides = Array.isArray(stp.sideTargets) ? stp.sideTargets : [];
            if (sides.length > 0) {
              this.collectSquareContents(stp.targetCol, stp.targetRow, false, true, 0);
              for (let si = 0; si < sides.length; si++) {
                this.collectSquareContents(sides[si].col, sides[si].row, false, true, si + 1);
              }
              this.flushCoopEdits();
              this.checkMissions();
              if (this.time - this.lastAchCheckAt >= 0.5) {
                this.lastAchCheckAt = this.time;
                this.checkAchievements(false);
              }
              this.markSaveDirty();
              this.notifyUI("dig");
            } else {
              this.collectSquareContents(stp.targetCol, stp.targetRow, false, false);
            }
            if (this.paused) return;
          }
          this.discoverTeleportAt(stp.targetCol, stp.targetRow);
          if (this.coopSession) this.sendCoopPos(true);
        } else {
          break;
        }
      }
      if (!isDrivingFast && !isDrillingNow && !this.player.step) {
        this.undergroundTunnelRunTime = 0;
      }

      // One-time proximity alert when within 5 blocks of the circular Planet Core
      if (!this.state.coreProximityWarned && !this.state.planetCoreBroken && this.player.row >= 0) {
        const coreR = EARTH_CORE_RADIUS || 12;
        const distCore = Math.hypot(this.player.col - this.getWorldCenterCol(), this.player.row - CORE_CENTER.row);
        if (distCore <= coreR + 5) {
          this.state.coreProximityWarned = true;
          sound.playBraceClick();
          this.spawnFloatText(this.player.x, this.player.y - 36, "CORE AHEAD — HEAVY FUEL!", "#fde047");
          this.toast(
            "PLANET CORE NEARBY!",
            "Core blocks are extremely tough and drain a lot of fuel! Press any other direction anytime to stop breaking.",
            "warn",
            6500
          );
          this.markSaveDirty();
        }
      }

      // Surface Building & Teleport Gate proximity detection (Earth + Cosmic Bodies)
      let foundBuilding = null;
      const activeBody = this.getActiveBody();
      if (activeBody.id === "earth" && this.player.row === -1 && this.isEarthCoreStrip(this.player.col, 0) && !this.player.step) {
        const rigCol = this.player.col + 0.5;
        const blds = this.getSurfaceBuildingsShifted();
        for (let i = 0; i < blds.length; i++) {
          const b = blds[i];
          if (rigCol >= b.colStart && rigCol <= b.colEnd + 1) {
            foundBuilding = b;
            break;
          }
        }
      } else if (activeBody.id !== "earth" && !this.player.step) {
        const pc = this.player.col;
        const pr = this.player.row;
        const bt = Array.isArray(this.state.bodyTeleports)
          ? this.state.bodyTeleports.find((t) => t.bodyId === activeBody.id)
          : null;
        const exactAxisTp = Space ? Space.getBodyAxisTeleportAt(activeBody, pc, pr, this.world.seed) : null;
        if (bt && bt.c === pc && bt.r === pr) {
          foundBuilding = {
            id: "teleport",
            gateId: `body:${activeBody.id}`,
            label: `${activeBody.name.toUpperCase()} TELEPORT GATE`,
            subtitle: "Interplanetary Network",
            color: "#e879f9",
          };
        } else if (exactAxisTp) {
          foundBuilding = {
            id: "teleport",
            gateId: `cosmic:${activeBody.id}:${exactAxisTp.id}`,
            label: exactAxisTp.name.toUpperCase(),
            subtitle: "Cosmic Fast Travel",
            color: "#e879f9",
          };
        } else if (this.getActiveTile(pc, pr, activeBody.id).type === TILE.TELEPORT) {
          foundBuilding = {
            id: "teleport",
            gateId: `body:${activeBody.id}`,
            label: `${activeBody.name.toUpperCase()} TELEPORT GATE`,
            subtitle: "Interplanetary Network",
            color: "#e879f9",
          };
        } else if (bt && Math.abs(pc - bt.c) <= 1 && Math.abs(pr - bt.r) <= 1 && (this.getActiveTile(bt.padC, bt.padR, activeBody.id).type === TILE.TELEPORT)) {
          foundBuilding = {
            id: "teleport",
            gateId: `body:${activeBody.id}`,
            label: `${activeBody.name.toUpperCase()} TELEPORT GATE`,
            subtitle: "Interplanetary Network",
            color: "#e879f9",
          };
        }
      } else if (activeBody.id === "earth" && this.player.row === GRID_ROWS - 1 && this.player.col === 18 && !this.player.step) {
        foundBuilding = {
          id: "teleport",
          gateId: "tp_antipode_surface",
          label: "SOUTH ANTIPODE SURFACE GATE",
          subtitle: "Teleport Network",
          color: "#e879f9",
        };
      } else if (activeBody.id === "earth" && this.state.spaceUnlocked && !this.player.step && Space && Space.getEarthExtraTeleportAt(this.player.col, this.player.row, this.world.teleports, this.world.seed)) {
        const ex = Space.getEarthExtraTeleportAt(this.player.col, this.player.row, this.world.teleports, this.world.seed);
        foundBuilding = {
          id: "teleport",
          gateId: ex.id,
          label: ex.name.toUpperCase(),
          subtitle: "Teleport Network",
          color: "#e879f9",
        };
      } else if (activeBody.id === "earth" && this.player.row >= 0 && this.isEarthCoreStrip(this.player.col, this.player.row) && !this.player.step && this.world.getType(this.player.col, this.player.row) === TILE.TELEPORT) {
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
      if (foundBuilding && foundBuilding.id === "teleport" && !this.player.step) {
        this.recordLastTeleport(activeBody.id, this.player.col, this.player.row, foundBuilding.label, foundBuilding.gateId);
      }

      // Fuel return warning & stranded death check
      const estReturn = this.getEstimatedReturnFuel();
      const hasFuel = this.state.fuel > 0.001;
      const onAnySurface = this.isStandingOnOuterSurface();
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
      if (activeBody.id === "earth" && this.player.row === -1 && this.state.fuel < 1.5 && this.state.money < 3) {
        this.state.fuel = 8;
        this.toast("Emergency Fuel", "Base crew topped up 8 L free fuel!", "info");
      }

      sound.setDepthMood(coreDepthM, activeBody.id !== "earth");
      sound.setLoops(isDrillingNow, isDrivingFast, stats.drillSpeed, false);

      // Smooth Camera Follow zoomed by effective drill width (unclamped in circular planet mode)
      const z = this.worldZoom || 1;
      const viewW = this.canvas.width / z;
      const viewH = this.canvas.height / z;
      const targetCamX = this.player.x - viewW * 0.5;
      const targetCamY = this.player.y - viewH * 0.52;
      if (this.state.spaceUnlocked || activeBody.id !== "earth") {
        this.camX += (targetCamX - this.camX) * Math.min(1, dt * 10);
        this.camY += (targetCamY - this.camY) * Math.min(1, dt * 10);
        this.revealCurrentVision();
      } else {
        const worldW = this.getWorldCols() * TILE_SIZE;
        const worldH = GRID_ROWS * TILE_SIZE + 320;
        const maxCamX = Math.max(0, worldW - viewW);
        const maxCamY = Math.max(0, worldH - viewH);
        const clampedX = worldW <= viewW ? (worldW - viewW) * 0.5 : Math.max(0, Math.min(maxCamX, targetCamX));
        this.camX += (clampedX - this.camX) * Math.min(1, dt * 10);
        this.camY += (Math.max(-320, Math.min(maxCamY, targetCamY)) - this.camY) * Math.min(1, dt * 10);
        this.revealCurrentVision();
      }

      // Manual saves only (Item #12): no automatic save timer!
      if (this.coopSession) this.sendCoopPos(false);

      if (this.time - this.lastHudNotifyAt >= 0.08) {
        this.lastHudNotifyAt = this.time;
        this.notifyUI("frame");
      }
    }

    getGlobalCoordsForTile(col, row, bodyId = this.state.currentBodyId) {
      const body = Space.getBody(bodyId);
      const cx = body.id === "earth" ? Space.EARTH_CX : 0;
      const cy = body.id === "earth" ? Space.EARTH_CY : 0;
      return { ux: body.sx + (col - cx), uy: body.sy + (row - cy) };
    }

    launchIntoSpace(stats) {
      const body = this.getActiveBody();
      // Preserve tangential running velocity when pressing Space mid-stride!
      let runVx = 0;
      let runVy = 0;
      if (this.player.step && !this.player.step.isDig && this.player.step.duration > 0.001) {
        runVx = (this.player.step.endX - this.player.step.startX) / (this.player.step.duration * TILE_SIZE);
        runVy = (this.player.step.endY - this.player.step.startY) / (this.player.step.duration * TILE_SIZE);
      }
      this.player.step = null;
      const c = this.player.x / TILE_SIZE - 0.5;
      const r = this.player.y / TILE_SIZE - 0.5;
      const pos = this.getGlobalCoordsForTile(c, r, body.id);
      let dx = pos.ux - body.sx;
      let dy = pos.uy - body.sy;
      let d = Math.hypot(dx, dy);
      if (d < 0.01) { dx = 0; dy = -1; d = 1; }
      const nx = dx / d;
      const ny = dy / d;
      // Seamless pixel-aligned liftoff right from exact rig position (zero jump/snap!)
      const safeDist = Math.max(d, body.collisionRadius + 0.05);
      this.flight.active = true;
      this.flight.launchBodyId = body.id;
      this.flight.launchTilePx = Math.max(2, (this.worldZoom || this.getTargetWorldZoom()) * TILE_SIZE);
      this.state.usedWalleFlight = true;
      this.markSaveDirty();
      this.flight.x = body.sx + nx * safeDist;
      this.flight.y = body.sy + ny * safeDist;
      this.flight.vx = nx * 0.6 + runVx;
      this.flight.vy = ny * 0.6 + runVy;
      this.flight.warpIdx = 0;
      this.flight.thrusting = true;
      this.flight.thrustAngle = Math.atan2(ny, nx);
      this.flight.crashWarn = null;
      this.flight.coronaWarn = false;
      this.flight.maxAlt = 0;
      this.flight.liftoffGrace = 0.20;
      this.flight.facing = this.player.facing || 1;
      this.flight.canInstantLand = false;
      this.flight.landingTargetBody = null;
      this.player.nearBuilding = null;
      if (this.onBuildingPrompt) this.onBuildingPrompt(null);
      sound.setDepthMood(0, true);
      sound.setLoops(false, false, stats.drillSpeed, true);
      this.notifyUI("flight");
    }

    adjustSpaceWarp(delta) {
      const maxIdx = this.getMaxWarpIdx();
      if (maxIdx <= 0) {
        this.flight.warpIdx = 0;
        return 0;
      }
      this.flight.warpIdx = Math.max(0, Math.min(maxIdx, (this.flight.warpIdx || 0) + (delta > 0 ? 1 : -1)));
      this.notifyUI("warp");
      return this.flight.warpIdx;
    }

    instantLandOnNearest() {
      if (!this.flight.active || !this.flight.canInstantLand || !this.flight.landingTargetBody) return false;
      const bd = this.flight.landingTargetBody;
      const dx = this.flight.x - bd.sx;
      const dy = this.flight.y - bd.sy;
      const d = Math.hypot(dx, dy) || 1;
      const nx = dx / d;
      const ny = dy / d;
      this.landOnBodyFromFlight(bd, bd.sx + nx * (bd.collisionRadius + 1.1), bd.sy + ny * (bd.collisionRadius + 1.1), 0);
      return true;
    }

    emergencySpaceRescue() {
      if (!this.flight.active) return;
      this.flight.active = false;
      this.state.currentBodyId = "earth";
      this.triggerDeath("STRANDED WITHOUT SPACE FUEL");
    }

    landOnBodyFromFlight(body, ux, uy, impactSpd) {
      // Item #14: All Solo & Co-op difficulties have FULL Solar System access!
      const prevBodyId = this.state.currentBodyId;
      const peakAlt = this.flight.maxAlt || 0;
      this.flight.active = false;
      this.flight.warpIdx = 0;
      this.flight.thrusting = false;
      this.flight.crashWarn = null;
      this.flight.coronaWarn = false;
      this.flight.maxAlt = 0;
      this.flight.liftoffGrace = 0;
      this.flight.canInstantLand = false;
      this.flight.landingTargetBody = null;

      this.state.maxSpaceReach = Math.max(
        this.state.maxSpaceReach || 1400,
        Math.hypot(body.sx - Space.EARTH_SX, body.sy - Space.EARTH_SY) + body.radius * 2
      );
      this.expandSpaceVisitedBounds(body.sx, body.sy, Math.max(1200, body.radius * 1.35));

      sound.playLandingSafe();
      if (body.id !== prevBodyId || peakAlt >= 25) {
        this.toast(`Landed on ${body.name}!`, `Graceful touchdown (${impactSpd.toFixed(1)} blk/s)! Gravity: ${body.g0}g`, "good", 5500);
      }

      const cx = body.id === "earth" ? Space.EARTH_CX : 0;
      const cy = body.id === "earth" ? Space.EARTH_CY : 0;
      let dx = ux - body.sx;
      let dy = uy - body.sy;
      const dist = Math.hypot(dx, dy) || 1;
      let lc = Math.round(cx + (dx / dist) * (body.collisionRadius + 0.45));
      let lr = Math.round(cy + (dy / dist) * (body.collisionRadius + 0.45));
      if (body.id === "earth" && lc >= 1 && lc <= this.getWorldCols() - 2 && lr <= 0) {
        lr = -1;
      }
      for (let k = 0; k < 5; k++) {
        if (this.getActiveTile(lc, lr, body.id).type === TILE.EMPTY) break;
        lc = Math.round(lc + dx / dist);
        lr = Math.round(lr + dy / dist);
      }

      this.state.currentBodyId = body.id;
      if (!Array.isArray(this.state.visitedBodies)) this.state.visitedBodies = ["earth"];
      const firstVisit = !this.state.visitedBodies.includes(body.id);
      if (firstVisit) this.state.visitedBodies.push(body.id);

      if (body.id !== "earth") {
        if (!Array.isArray(this.state.bodyTeleports)) this.state.bodyTeleports = [];
        let existingTp = this.state.bodyTeleports.find((t) => t.bodyId === body.id);
        if (!existingTp) {
          this.setActiveTile(lc, lr, TILE.TELEPORT, 100 + body.idx, body.id);
          this.state.bodyTeleports.push({
            bodyId: body.id,
            name: body.name,
            c: lc,
            r: lr,
            padC: lc,
            padR: lr,
          });
        } else {
          if (typeof existingTp.padC === "number" && (existingTp.padC !== existingTp.c || existingTp.padR !== existingTp.r)) {
            this.setActiveTile(existingTp.padC, existingTp.padR, TILE.DIRT, 2, body.id);
          }
          existingTp.padC = existingTp.c;
          existingTp.padR = existingTp.r;
          this.setActiveTile(existingTp.c, existingTp.r, TILE.TELEPORT, 100 + body.idx, body.id);
        }
        this.recordLastTeleport(body.id, existingTp ? existingTp.c : lc, existingTp ? existingTp.r : lr, `${body.name} Surface Gate`, `body:${body.id}`);
        if (firstVisit) {
          this.toast(
            `${body.name.toUpperCase()} UNLOCKED!`,
            `Walkable Landing Teleport Gate deployed at your treads! Press [E/Enter] to warp Earth↔${body.name}!`,
            "good",
            7000
          );
        }
      }

      const prePx = (cx + (ux - body.sx) + 0.5) * TILE_SIZE;
      const prePy = (cy + (uy - body.sy) + 0.5) * TILE_SIZE;
      const endPx = (lc + 0.5) * TILE_SIZE;
      const endPy = (lr + 1) * TILE_SIZE;
      this.player.col = lc;
      this.player.row = lr;
      const settleDist = Math.hypot(endPx - prePx, endPy - prePy);
      if (impactSpd > 0 && settleDist > 2 && settleDist <= TILE_SIZE * 3) {
        this.player.x = prePx;
        this.player.y = prePy;
        this.player.step = {
          startX: prePx,
          startY: prePy,
          endX: endPx,
          endY: endPy,
          targetCol: lc,
          targetRow: lr,
          dir: "down",
          isDig: false,
          progress: 0,
          duration: 0.12,
          fuelCost: 0,
        };
      } else {
        this.player.x = endPx;
        this.player.y = endPy;
        this.player.step = null;
      }
      this.landingSettleTimer = 0.12;
      this.worldZoom = this.getTargetWorldZoom();
      const viewW = this.canvas.width / this.worldZoom;
      const viewH = this.canvas.height / this.worldZoom;
      this.camX = this.player.x - viewW * 0.5;
      this.camY = this.player.y - viewH * 0.52;
      this.revealCurrentVision();
      if (body.id !== "earth") {
        const padPrompt = {
          id: "teleport",
          gateId: `body:${body.id}`,
          label: `${body.name.toUpperCase()} TELEPORT GATE`,
          subtitle: "Interplanetary Network",
          color: "#e879f9",
        };
        this.player.nearBuilding = padPrompt;
        if (this.onBuildingPrompt) this.onBuildingPrompt(padPrompt);
      }
      this.checkAchievements(false);
      if (this.coopSession && !this._suppressCoopBroadcast) {
        const tpEntry = body.id !== "earth" ? (this.state.bodyTeleports || []).find((t) => t.bodyId === body.id) : null;
        this.coopSession.sendSharedEvent("body_visited", { bodyId: body.id, teleport: tpEntry || null });
      }
      this.markSaveDirty();
      this.notifyUI("landed");
    }

    updateSpaceFlight(dt, stats) {
      const f = this.flight;
      const maxWarpIdx = stats.maxWarpIdx || 0;
      f.warpIdx = Math.max(0, Math.min(maxWarpIdx, f.warpIdx || 0));
      const thrustAccel = stats.thrust || 6.10;
      const inUp = !!(this.keys["KeyW"] || this.keys["ArrowUp"]);
      const inDown = !!(this.keys["KeyS"] || this.keys["ArrowDown"]);
      const inLeft = !!(this.keys["KeyA"] || this.keys["ArrowLeft"]);
      const inRight = !!(this.keys["KeyD"] || this.keys["ArrowRight"]);
      const inSpace = !!this.keys["Space"];

      const gInfo0 = Space.computeSpaceGravity(f.x, f.y);
      const nearest = gInfo0.nearestBody;
      const spd = Math.hypot(f.vx, f.vy);
      f.liftoffGrace = Math.max(0, (f.liftoffGrace || 0) - dt);
      f.maxAlt = Math.max(f.maxAlt || 0, Math.max(0, gInfo0.nearestSurfaceDist));
      if (inLeft && !inRight) f.facing = -1;
      else if (inRight && !inLeft) f.facing = 1;

      const hasSolarProtection = !!(stats.solarShield && stats.solarHull);
      const ndx = nearest.sx - f.x;
      const ndy = nearest.sy - f.y;
      const nDist = Math.hypot(ndx, ndy) || 1;
      const inwardVel = (f.vx * ndx + f.vy * ndy) / nDist;
      const approachWindow = Math.max(2200, nearest.radius * 1.8);
      f.canInstantLand = f.liftoffGrace <= 0 && gInfo0.nearestSurfaceDist <= approachWindow && inwardVel >= -0.5;
      f.landingTargetBody = f.canInstantLand ? nearest : null;

      this.state.maxSpaceReach = Math.max(
        this.state.maxSpaceReach || 1400,
        Math.hypot(f.x - Space.EARTH_SX, f.y - Space.EARTH_SY) + 2000
      );
      this.expandSpaceVisitedBounds(f.x, f.y, Math.max(1200, gInfo0.nearestSurfaceDist * 0.15));

      const wantThrust = (inSpace || inUp || inDown || inLeft || inRight) && (this.state.spaceFuel || 0) > 0.01;
      let tx = 0;
      let ty = 0;
      if (wantThrust) {
        if (inSpace) {
          if (inwardVel > 1.5 && spd > 2.0) {
            tx = -f.vx / spd;
            ty = -f.vy / spd;
          } else {
            tx = -ndx / nDist;
            ty = -ndy / nDist;
          }
        }
        if (inLeft) tx -= 0.72;
        if (inRight) tx += 0.72;
        if (inUp) ty -= 0.72;
        if (inDown) ty += 0.72;
        const tLen = Math.hypot(tx, ty);
        if (tLen > 0.001) {
          tx /= tLen;
          ty /= tLen;
          f.thrusting = true;
          f.thrustAngle = Math.atan2(ty, tx);
        } else {
          f.thrusting = false;
        }
      } else {
        f.thrusting = false;
      }

      // Item #18: Gradual WARP step-down as approaching planets (ignore minor moons until close so Saturn/Jupiter transits stay smooth!)
      const dtClamped = Math.min(0.05, Math.max(0.001, dt));
      const dSunNow = Math.hypot(f.x, f.y);
      const isMinorMoon = !!(nearest.parentId && nearest.id !== "moon");
      const hardStopDist = isMinorMoon ? Math.max(600, nearest.radius * 2.5) : Math.max(2200, nearest.radius * 1.8);
      const nearSafeZone = gInfo0.nearestSurfaceDist < hardStopDist || (!hasSolarProtection && dSunNow < 330000);
      if (nearSafeZone && f.warpIdx > 0 && inwardVel > 0) {
        f.warpIdx = 0;
      } else if (!f.thrusting && f.warpIdx > 0 && spd > 0.5) {
        const curWarp = Space.WARP_STEPS[f.warpIdx] || 1;
        const lookDist = spd * dtClamped * curWarp * 2.5;
        const vxU = f.vx / spd;
        const vyU = f.vy / spd;
        let maxAllowedWarp = curWarp;
        for (let i = 0; i < Space.SOLAR_BODIES.length; i++) {
          const b = Space.SOLAR_BODIES[i];
          const bMinor = !!(b.parentId && b.id !== "moon");
          const rx = b.sx - f.x;
          const ry = b.sy - f.y;
          const distToCenter = Math.hypot(rx, ry);
          if (bMinor && distToCenter > Math.max(1200, b.radius * 4.5)) continue;
          const safeR = b.collisionRadius + (bMinor ? Math.max(600, b.radius * 2.2) : Math.max(4000, b.radius * 2.8));
          const proj = rx * vxU + ry * vyU;
          if (proj > 0 && proj <= lookDist + safeR + 8000) {
            const distSq = rx * rx + ry * ry;
            const perpSq = Math.max(0, distSq - proj * proj);
            if (perpSq <= safeR * safeR) {
              const distToSafe = Math.max(0, Math.sqrt(distSq) - safeR);
              const wCap = distToSafe <= 1 ? 1 : Math.max(1, distToSafe / Math.max(1e-3, spd * 0.22));
              if (wCap < maxAllowedWarp) maxAllowedWarp = wCap;
            }
          }
        }
        if (!hasSolarProtection) {
          const safeR = 360000;
          const rx = -f.x;
          const ry = -f.y;
          const proj = rx * vxU + ry * vyU;
          if (proj > 0 && proj <= lookDist + safeR + 10000) {
            const distSq = rx * rx + ry * ry;
            const perpSq = Math.max(0, distSq - proj * proj);
            if (perpSq <= safeR * safeR) {
              const distToSafe = Math.max(0, Math.sqrt(distSq) - safeR);
              const wCap = distToSafe <= 1 ? 1 : Math.max(1, distToSafe / Math.max(1e-3, spd * 0.22));
              if (wCap < maxAllowedWarp) maxAllowedWarp = wCap;
            }
          }
        }
        // Gradual step-down (only drop to the highest WARP_STEPS tier <= maxAllowedWarp)
        let targetIdx = f.warpIdx;
        while (targetIdx > 0 && (Space.WARP_STEPS[targetIdx] || 1) > maxAllowedWarp) {
          targetIdx--;
        }
        f.warpIdx = targetIdx;
      }

      // Smooth altitude throttle for high-thrust interplanetary drives while keeping Lunar E1 untouched!
      const liftFloor = Math.max(10, gInfo0.gMag * 1.5);
      const effThrust = thrustAccel > liftFloor
        ? Math.min(thrustAccel, liftFloor + Math.max(0, gInfo0.nearestSurfaceDist) * 0.12)
        : thrustAccel;

      // Coast Warp: thrust & fuel burn strictly at 1x real time; coasting scales cleanly by Space.WARP_STEPS[warpIdx]!
      const effWarp = f.thrusting ? 1 : (Space.WARP_STEPS[f.warpIdx] || 1);
      const totalSimDt = dtClamped * effWarp;
      const substeps = Math.min(24, Math.max(1, effWarp >= 100 ? 16 : Math.ceil(totalSimDt / 0.016)));
      const subDt = totalSimDt / substeps;

      const burnRate = Space.SPACE_FUEL_BURN_RATE || 40;
      const availSimSec = (this.state.spaceFuel || 0) / burnRate;
      const thrustSimSec = f.thrusting ? Math.min(totalSimDt, availSimSec) : 0;
      if (f.thrusting) {
        const burn = Math.min(this.state.spaceFuel, burnRate * thrustSimSec);
        this.state.spaceFuel = Math.max(0, this.state.spaceFuel - burn);
        this.markSaveDirty();
      }

      const prevX = f.x;
      const prevY = f.y;
      let curG = gInfo0;
      for (let s = 0; s < substeps; s++) {
        curG = Space.computeSpaceGravity(f.x, f.y);
        const stepThrustFrac = f.thrusting ? Math.max(0, Math.min(1, (thrustSimSec - s * subDt) / subDt)) : 0;
        const ax = curG.gx + tx * effThrust * stepThrustFrac;
        const ay = curG.gy + ty * effThrust * stepThrustFrac;
        f.vx += ax * subDt;
        f.vy += ay * subDt;

        // Smooth approach damping on ALL worlds so zoom-in holds the 4-block gap cleanly even with 0 fuel
        const bd0 = curG.nearestBody;
        const adx = bd0.sx - f.x;
        const ady = bd0.sy - f.y;
        const aDist = Math.hypot(adx, ady) || 1;
        const aAlt = aDist - bd0.collisionRadius;
        const aInward = (f.vx * adx + f.vy * ady) / aDist;
        const thrustInward = f.thrusting && ((tx * adx + ty * ady) / aDist) > 0.25;
        if (f.liftoffGrace <= 0 && aAlt < Math.max(600, bd0.radius * 0.8) && aInward > 0 && !thrustInward) {
          const maxApproachSpd = Math.max(40, bd0.radius * 0.25);
          const targetInward = Math.max(10, Math.min(maxApproachSpd, aAlt * 0.28));
          if (aInward > targetInward) {
            const damp = (aInward - targetInward) * Math.min(1, subDt * 6.5);
            f.vx -= (adx / aDist) * damp;
            f.vy -= (ady / aDist) * damp;
          }
        }

        f.x += f.vx * subDt;
        f.y += f.vy * subDt;

        const bd = curG.nearestBody;
        const dxB = f.x - bd.sx;
        const dyB = f.y - bd.sy;
        const rDist = Math.hypot(dxB, dyB);
        const subInward = rDist > 0.001 ? (-f.vx * dxB - f.vy * dyB) / rDist : 0;
        if (f.liftoffGrace <= 0 && subInward > 0 && rDist <= bd.collisionRadius + 0.65) {
          const impactSpd = Math.hypot(f.vx, f.vy);
          this.landOnBodyFromFlight(bd, f.x, f.y, impactSpd);
          return;
        }
      }

      f.crashWarn = null;

      // Swept segment Solar Corona check
      const segX = f.x - prevX;
      const segY = f.y - prevY;
      const segLenSq = segX * segX + segY * segY;
      const tClose = segLenSq > 1e-6 ? Math.max(0, Math.min(1, -(prevX * segX + prevY * segY) / segLenSq)) : 1;
      const cX = prevX + segX * tClose;
      const cY = prevY + segY * tClose;
      const dSunClosest = Math.hypot(cX, cY);
      if (dSunClosest <= 320000 && !hasSolarProtection) {
        f.coronaWarn = true;
        if (Math.hypot(f.x, f.y) < 125000) {
          const clDist = Math.max(1, Math.hypot(cX, cY));
          f.x = (cX / clDist) * 125000;
          f.y = (cY / clDist) * 125000;
          f.vx = 0;
          f.vy = 0;
        }
        const dps = dSunClosest <= 135000 ? 999999 : dSunClosest <= 170000 ? 600 : dSunClosest <= 240000 ? 120 : 20;
        this.state.heat = Math.min(100, this.state.heat + 45 * dt);
        this.damageHull(dps * dt, "INCINERATED BY SOLAR CORONA");
        if (this.paused) return;
      } else {
        f.coronaWarn = false;
        if (this.state.heat > 0) this.state.heat = Math.max(0, this.state.heat - 16 * dt);
      }

      sound.setDepthMood(0, true);
      sound.setLoops(false, false, stats.drillSpeed, f.thrusting);

      if (this.coopSession) this.sendCoopPos(false);
      if (this.time - this.lastHudNotifyAt >= 0.08) {
        this.lastHudNotifyAt = this.time;
        this.notifyUI("flight_frame");
      }
    }

    // =========================================================================
    // 2D RETRO PIXEL-ART RENDERER
    // =========================================================================
    getLodTileRgb(activeBody, c, r, tType, tSub, cxB, cyB, solidR, bodyRad, isEarth, isSun, layerLut, hexToRgb) {
      if (tType === TILE.EMPTY) {
        return isSun ? [124, 45, 18] : [17, 21, 36];
      }
      if (tType === TILE.TELEPORT) {
        return [168, 85, 247];
      }
      if (tType === TILE.CORE) {
        if (tSub === 3) return [255, 31, 61];
        if (tSub === 2) return [255, 115, 0];
        return [253, 224, 71];
      }
      if (tType === TILE.LAVA || tType === TILE.GAS) {
        return [220, 38, 38];
      }
      if (tType === TILE.RELIC) {
        return [253, 224, 71];
      }
      if (tType === TILE.MINERAL) {
        if (tSub <= 20 && MINERAL_RGB[tSub]) return MINERAL_RGB[tSub];
        const m = Space.getAnyMineralByIndex(tSub);
        return m ? hexToRgb(m.color) : [250, 204, 21];
      }
      if (tType === TILE.BOULDER) {
        return [100, 116, 139];
      }
      if (tType === TILE.CONCRETE) {
        return [148, 163, 184];
      }
      const dist = Math.hypot(c - cxB, r - cyB);
      if (isEarth) {
        if (solidR - dist < 1.5) return [34, 197, 94];
        return STRATUM_MAP_RGB[this.getEarthStratumIdx(c, r)] || [75, 56, 42];
      }
      if (layerLut) {
        const dPct = Math.max(0, Math.min(1, (bodyRad - dist) / bodyRad));
        const li = Math.min(1023, Math.max(0, (dPct * 1023) | 0)) * 3;
        return [layerLut[li], layerLut[li + 1], layerLut[li + 2]];
      }
      return [60, 68, 84];
    }

    renderWorldLodViewport(ctx, activeBody, c0, c1, r0, r1, tileF, camScrX, camScrY, alpha = 1) {
      const tilePx = Math.max(1, Math.round(tileF));
      const lodRes = tilePx >= 7 ? 2 : 1;
      const margin = 20;
      const isSun = activeBody.id === "sun";
      const isEarth = activeBody.id === "earth";
      const cxB = isEarth ? Space.EARTH_CX : 0;
      const cyB = isEarth ? Space.EARTH_CY : 0;
      const solidR = isEarth ? Space.EARTH_SOLID_R : activeBody.collisionRadius;
      const bodyRad = Math.max(1, activeBody.radius);
      const edits = this.state.spaceEdits && this.state.spaceEdits[activeBody.id];
      const layerLut = !isEarth ? Space.getBodyLayerColorLut(activeBody, this.world.seed) : null;
      const layerRgbCache = {};
      const hexToRgb = (hex) => {
        if (layerRgbCache[hex]) return layerRgbCache[hex];
        const n = parseInt(String(hex || "#475569").replace("#", ""), 16) || 0x475569;
        const out = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
        layerRgbCache[hex] = out;
        return out;
      };
      const caveChance = isSun ? 0 : activeBody.radius > 1500 ? 10 : activeBody.radius > 300 ? 6 : 3;
      const oreMult = this.getOreFreqMultiplier();
      const seed = this.world.seed || 1337;

      const writeLodCell = (data, imgW, cxIdx, ry, rr, gg, bb, aa = 255) => {
        for (let sy = 0; sy < lodRes; sy++) {
          const pRow = (ry * lodRes + sy) * imgW;
          for (let sx = 0; sx < lodRes; sx++) {
            const di = (pRow + cxIdx * lodRes + sx) * 4;
            data[di] = rr; data[di + 1] = gg; data[di + 2] = bb; data[di + 3] = aa;
          }
        }
      };

      const evalLodCell = (c, r, veinBuf, vCols, lc0, lr0) => {
        const dcB = c - cxB;
        const drB = r - cyB;
        const dist = Math.hypot(dcB, drB);
        let tType = TILE.DIRT;
        let tSub = 0;
        const ed = edits && edits[`${c},${r}`];
        if (ed !== undefined) {
          tType = ed.type;
          tSub = ed.sub || 0;
        } else if (isEarth && this.isEarthCoreStrip(c, r)) {
          tType = this.world.getType(c, r);
          tSub = this.world.getSub(c, r);
        } else if (dist > solidR) {
          const rimTp = isEarth
            ? Space.getEarthExtraTeleportAt(c, r, null, seed)
            : Space.getBodyAxisTeleportAt(activeBody, c, r, seed);
          if (rimTp && rimTp.isSurface) {
            tType = TILE.TELEPORT;
            tSub = rimTp.sub;
          } else {
            return null;
          }
        } else {
          // Exact Space.getPlanetTile order: underground teleports -> 5x5 core -> coordHash cave -> vein ore -> dirt!
          const uTp = isEarth
            ? Space.getEarthExtraTeleportAt(c, r, null, seed)
            : Space.getBodyAxisTeleportAt(activeBody, c, r, seed);
          if (uTp) {
            tType = TILE.TELEPORT;
            tSub = uTp.sub;
          } else if (Space && (() => { const cr = Space.getBodyCoreRadius(activeBody); return Math.hypot(dcB, drB) <= cr + 0.2; })()) {
            const cr = Space.getBodyCoreRadius(activeBody);
            tType = TILE.CORE;
            tSub = Space.getCoreLayerSub(dcB, drB, cr);
          } else if (isEarth) {
            const et = this.getActiveTile(c, r, "earth");
            tType = et.type;
            tSub = et.sub;
          } else {
            const surfDist = bodyRad - dist;
            if (caveChance > 0 && surfDist > 2 && surfDist < bodyRad - 10) {
              const hh = Space.coordHash(seed, activeBody.idx, c, r);
              if ((hh % 100) < caveChance) tType = TILE.EMPTY;
            }
            if (tType !== TILE.EMPTY && veinBuf) {
              const mIdx = veinBuf[(r - lr0) * vCols + (c - lc0)];
              if (mIdx > 0 && surfDist >= 1.5) {
                tType = TILE.MINERAL;
                tSub = mIdx;
              }
            }
          }
        }
        return { tType, tSub };
      };

      const needFullInit =
        !this._worldLodCanvas ||
        this._worldLodBodyId !== activeBody.id ||
        this._worldLodRes !== lodRes ||
        this._worldLodWorldVer !== this.world.version ||
        (this._worldLodEditsVer !== this._spaceEditsVersion && this._worldLodDirtyTiles.length === 0);

      const needMove = !needFullInit && (c0 < this._worldLodC0 || c1 > this._worldLodC1 || r0 < this._worldLodR0 || r1 > this._worldLodR1);

      if (needFullInit) {
        const lc0 = c0 - margin;
        const lc1 = c1 + margin;
        const lr0 = r0 - margin;
        const lr1 = r1 + margin;
        const vCols = Math.max(1, lc1 - lc0 + 1);
        const vRows = Math.max(1, lr1 - lr0 + 1);
        const imgW = vCols * lodRes;
        const imgH = vRows * lodRes;
        if (!this._worldLodCanvas) {
          this._worldLodCanvas = document.createElement("canvas");
          this._worldLodCtx = this._worldLodCanvas.getContext("2d");
        }
        if (this._worldLodCanvas.width !== imgW || this._worldLodCanvas.height !== imgH) {
          this._worldLodCanvas.width = imgW;
          this._worldLodCanvas.height = imgH;
          this._worldLodImg = this._worldLodCtx.createImageData(imgW, imgH);
        }
        const data = this._worldLodImg.data;
        data.fill(0);
        const veinBuf = !isEarth
          ? Space.buildCosmicVeinMapRect(activeBody, lc0, lc1, lr0, lr1, seed, oreMult, this._worldLodVeinBuf)
          : null;
        if (veinBuf) this._worldLodVeinBuf = veinBuf;
        const lodOres = [];
        const lodTps = [];
        const lodCore = [];
        const oreStep = Math.max(1, Math.ceil((vCols * vRows * 0.14) / 1400));

        for (let ry = 0; ry < vRows; ry++) {
          const r = lr0 + ry;
          for (let cxIdx = 0; cxIdx < vCols; cxIdx++) {
            const c = lc0 + cxIdx;
            const res = evalLodCell(c, r, veinBuf, vCols, lc0, lr0);
            if (!res) continue;
            const rgb = this.getLodTileRgb(activeBody, c, r, res.tType, res.tSub, cxB, cyB, solidR, bodyRad, isEarth, isSun, layerLut, hexToRgb);
            writeLodCell(data, imgW, cxIdx, ry, rgb[0], rgb[1], rgb[2], 255);
            if (res.tType === TILE.TELEPORT) {
              lodTps.push({ c, r });
            } else if (res.tType === TILE.CORE) {
              lodCore.push({ c, r, sub: res.tSub });
            } else if (res.tType === TILE.RELIC && lodOres.length < 1400) {
              lodOres.push({ c, r, col: "#f97316", isNat: true });
            } else if (res.tType === TILE.MINERAL && lodOres.length < 1400 && (Space.coordHash(seed, activeBody.idx || 0, c, r) % oreStep === 0)) {
              const m = Space.getAnyMineralByIndex(res.tSub);
              lodOres.push({ c, r, col: m?.shineColor || "#ffffff", isNat: Space.isNativeMineralForBody(activeBody, res.tSub) });
            }
          }
        }
        this._worldLodCtx.putImageData(this._worldLodImg, 0, 0);
        this._worldLodC0 = lc0;
        this._worldLodC1 = lc1;
        this._worldLodR0 = lr0;
        this._worldLodR1 = lr1;
        this._worldLodRes = lodRes;
        this._worldLodOres = lodOres;
        this._worldLodTps = lodTps;
        this._worldLodCore = lodCore;
        this._worldLodBodyId = activeBody.id;
        this._worldLodWorldVer = this.world.version;
        this._worldLodEditsVer = this._spaceEditsVersion;
        this._worldLodDirtyTiles.length = 0;
        this._worldLodKey = `${activeBody.id}|${lodRes}|${this.world.version}|${this._spaceEditsVersion}`;
      } else {
        // Fast path 1: Scroll-shift existing canvas & fill ONLY newly-revealed border strips!
        if (needMove) {
          const oldC0 = this._worldLodC0;
          const oldC1 = this._worldLodC1;
          const oldR0 = this._worldLodR0;
          const oldR1 = this._worldLodR1;
          const oldW = oldC1 - oldC0 + 1;
          const oldH = oldR1 - oldR0 + 1;
          const needW = c1 - c0 + 1 + margin * 2;
          const needH = r1 - r0 + 1 + margin * 2;
          const shiftC = c0 < oldC0 ? (c0 - margin - oldC0) : c1 > oldC1 ? (c1 + margin - oldC1) : 0;
          const shiftR = r0 < oldR0 ? (r0 - margin - oldR0) : r1 > oldR1 ? (r1 + margin - oldR1) : 0;
          const canShift = needW <= oldW && needH <= oldH && Math.abs(shiftC) < oldW * 0.5 && Math.abs(shiftR) < oldH * 0.5;
          if (canShift) {
            const lc0 = oldC0 + shiftC;
            const lc1 = oldC1 + shiftC;
            const lr0 = oldR0 + shiftR;
            const lr1 = oldR1 + shiftR;
            const imgW = oldW * lodRes;
            const imgH = oldH * lodRes;
            if (!this._worldLodSwapCanvas) {
              this._worldLodSwapCanvas = document.createElement("canvas");
              this._worldLodSwapCtx = this._worldLodSwapCanvas.getContext("2d");
            }
            if (this._worldLodSwapCanvas.width !== imgW || this._worldLodSwapCanvas.height !== imgH) {
              this._worldLodSwapCanvas.width = imgW;
              this._worldLodSwapCanvas.height = imgH;
            }
            this._worldLodSwapCtx.clearRect(0, 0, imgW, imgH);
            this._worldLodSwapCtx.drawImage(this._worldLodCanvas, -shiftC * lodRes, -shiftR * lodRes);
            this._worldLodCtx.clearRect(0, 0, imgW, imgH);
            this._worldLodCtx.drawImage(this._worldLodSwapCanvas, 0, 0);

            const fillStrip = (sc0, sc1, sr0, sr1) => {
              if (sc0 > sc1 || sr0 > sr1) return;
              const sW = sc1 - sc0 + 1;
              const veinStrip = !isEarth
                ? Space.buildCosmicVeinMapRect(activeBody, sc0, sc1, sr0, sr1, seed, oreMult, null)
                : null;
              for (let r = sr0; r <= sr1; r++) {
                const ry = r - lr0;
                for (let c = sc0; c <= sc1; c++) {
                  const res = evalLodCell(c, r, veinStrip, sW, sc0, sr0);
                  if (!res) continue;
                  const rgb = this.getLodTileRgb(activeBody, c, r, res.tType, res.tSub, cxB, cyB, solidR, bodyRad, isEarth, isSun, layerLut, hexToRgb);
                  this._worldLodCtx.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
                  this._worldLodCtx.fillRect((c - lc0) * lodRes, ry * lodRes, lodRes, lodRes);
                  if (res.tType === TILE.TELEPORT) this._worldLodTps.push({ c, r });
                  else if (res.tType === TILE.CORE) this._worldLodCore.push({ c, r, sub: res.tSub });
                  else if (res.tType === TILE.MINERAL && this._worldLodOres.length < 1400) {
                    const m = Space.getAnyMineralByIndex(res.tSub);
                    this._worldLodOres.push({ c, r, col: m?.shineColor || "#ffffff", isNat: Space.isNativeMineralForBody(activeBody, res.tSub) });
                  }
                }
              }
            };
            if (shiftC < 0) fillStrip(lc0, oldC0 - 1, lr0, lr1);
            else if (shiftC > 0) fillStrip(oldC1 + 1, lc1, lr0, lr1);
            const hC0 = shiftC < 0 ? oldC0 : lc0;
            const hC1 = shiftC > 0 ? oldC1 : lc1;
            if (shiftR < 0) fillStrip(hC0, hC1, lr0, oldR0 - 1);
            else if (shiftR > 0) fillStrip(hC0, hC1, oldR1 + 1, lr1);

            this._worldLodC0 = lc0;
            this._worldLodC1 = lc1;
            this._worldLodR0 = lr0;
            this._worldLodR1 = lr1;
            this._worldLodOres = this._worldLodOres.filter((o) => o.c >= lc0 && o.c <= lc1 && o.r >= lr0 && o.r <= lr1);
            this._worldLodTps = this._worldLodTps.filter((o) => o.c >= lc0 && o.c <= lc1 && o.r >= lr0 && o.r <= lr1);
            this._worldLodCore = this._worldLodCore.filter((o) => o.c >= lc0 && o.c <= lc1 && o.r >= lr0 && o.r <= lr1);
          } else {
            this._worldLodBodyId = "";
            this.renderWorldLodViewport(ctx, activeBody, c0, c1, r0, r1, tileF, camScrX, camScrY, alpha);
            return;
          }
        }

        // Fast path 2: Incremental dirty-tile patching (< 0.05ms on 60b max-drill digs!)
        if (this._worldLodDirtyTiles.length > 0) {
          const lc0 = this._worldLodC0;
          const lc1 = this._worldLodC1;
          const lr0 = this._worldLodR0;
          const lr1 = this._worldLodR1;
          const dirtySet = new Set();
          for (let i = 0; i < this._worldLodDirtyTiles.length; i++) {
            const [dc, dr, dt, dsub] = this._worldLodDirtyTiles[i];
            if (dc < lc0 || dc > lc1 || dr < lr0 || dr > lr1) continue;
            dirtySet.add(`${dc},${dr}`);
            const rgb = this.getLodTileRgb(activeBody, dc, dr, dt, dsub, cxB, cyB, solidR, bodyRad, isEarth, isSun, layerLut, hexToRgb);
            this._worldLodCtx.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
            this._worldLodCtx.fillRect((dc - lc0) * lodRes, (dr - lr0) * lodRes, lodRes, lodRes);
          }
          if (dirtySet.size > 0) {
            this._worldLodOres = this._worldLodOres.filter((o) => !dirtySet.has(`${o.c},${o.r}`));
            this._worldLodCore = this._worldLodCore.filter((o) => !dirtySet.has(`${o.c},${o.r}`));
          }
          this._worldLodDirtyTiles.length = 0;
          this._worldLodEditsVer = this._spaceEditsVersion;
          this._worldLodKey = `${activeBody.id}|${lodRes}|${this.world.version}|${this._spaceEditsVersion}`;
        }
      }

      const dx = Math.floor(this._worldLodC0 * tileF - camScrX);
      const dy = Math.floor(this._worldLodR0 * tileF - camScrY);
      const dw = Math.ceil((this._worldLodC1 - this._worldLodC0 + 1) * tileF);
      const dh = Math.ceil((this._worldLodR1 - this._worldLodR0 + 1) * tileF);
      ctx.save();
      if (alpha < 0.999) ctx.globalAlpha = alpha;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this._worldLodCanvas, dx, dy, dw, dh);

      const spSz = Math.max(2, Math.round(tilePx * 0.6));
      for (let i = 0; i < this._worldLodOres.length; i++) {
        const o = this._worldLodOres[i];
        const hit = o.isNat
          ? Math.sin(this.time * 6.5 + o.c * 1.37 + o.r * 2.11) > 0.84
          : Math.sin(this.time * 1.6 + o.c * 1.37 + o.r * 2.11) > 0.86;
        if (hit) {
          ctx.fillStyle = o.col;
          ctx.fillRect(Math.floor(o.c * tileF - camScrX), Math.floor(o.r * tileF - camScrY), spSz, spSz);
        }
      }
      for (let i = 0; i < this._worldLodCore.length; i++) {
        const cr = this._worldLodCore[i];
        if (Math.floor(this.time * 6 + cr.c + cr.r) % 2 === 0) {
          ctx.fillStyle = cr.sub === 3 ? "#ffffff" : cr.sub === 2 ? "#ffedd5" : "#fef9c3";
          ctx.fillRect(Math.floor(cr.c * tileF - camScrX), Math.floor(cr.r * tileF - camScrY), Math.max(2, Math.ceil(tilePx)), Math.max(2, Math.ceil(tilePx)));
        }
      }
      ctx.restore();
    }

    drawVisiblePortalIcons(ctx, activeBody, c0, c1, r0, r1, tileF, camScrX, camScrY) {
      const seed = this.world.seed || 1337;
      let tps = [];
      if (activeBody.id === "earth") {
        tps = this.world.teleports ? this.world.teleports.slice() : [];
        if (this.state.spaceUnlocked && Space) {
          tps = tps.concat(Space.getEarthExtraTeleports(this.world.teleports, seed));
          tps.push({ col: 18, row: GRID_ROWS - 1, name: "South Antipode Gate" });
        }
      } else if (Space) {
        tps = Space.getBodyAxisTeleports(activeBody, seed).slice();
        if (Array.isArray(this.state.bodyTeleports)) {
          for (let i = 0; i < this.state.bodyTeleports.length; i++) {
            const bt = this.state.bodyTeleports[i];
            if (bt.bodyId === activeBody.id) tps.push({ col: bt.c, row: bt.r, name: `${activeBody.name} Gate` });
          }
        }
      }
      const pulse = Math.floor(this.time * 4) % 2 === 0;
      const sz = Math.max(22, Math.min(44, Math.round(tileF * 1.15)));
      const half = Math.floor(sz * 0.5);
      let drawn = 0;
      for (let i = 0; i < tps.length; i++) {
        const tp = tps[i];
        if (tp.col < c0 - 2 || tp.col > c1 + 2 || tp.row < r0 - 2 || tp.row > r1 + 2) continue;
        const sx = Math.round((tp.col + 0.5) * tileF - camScrX);
        const sy = Math.round((tp.row + 0.5) * tileF - camScrY);
        ctx.save();
        ctx.beginPath();
        ctx.arc(sx, sy, half + (pulse ? 7 : 4), 0, Math.PI * 2);
        ctx.fillStyle = pulse ? "rgba(232, 121, 249, 0.38)" : "rgba(34, 211, 238, 0.28)";
        ctx.fill();
        ctx.fillStyle = "#090a0f";
        ctx.fillRect(sx - half - 2, sy - half - 2, sz + 4, sz + 4);
        ctx.fillStyle = pulse ? "#e879f9" : "#a855f7";
        ctx.fillRect(sx - half, sy - half, sz, sz);
        const ins = Math.max(3, Math.floor(sz * 0.2));
        ctx.fillStyle = pulse ? "#22d3ee" : "#38bdf8";
        ctx.fillRect(sx - half + ins, sy - half + ins, sz - ins * 2, sz - ins * 2);
        const core = Math.max(4, Math.floor(sz * 0.28));
        const ch = Math.floor(core * 0.5);
        ctx.fillStyle = "#ecfeff";
        ctx.fillRect(sx - ch, sy - ch, core, core);
        ctx.restore();
        drawn++;
      }
      return drawn;
    }

    render() {
      const ctx = this.ctx;
      ctx.imageSmoothingEnabled = false;

      const W = this.canvas.width;
      const H = this.canvas.height;
      const stats = this.getStats();
      if (this.flight.active && Space) {
        this.renderSpaceFlight(ctx, W, H, stats);
        return;
      }

      const activeBody = this.getActiveBody();
      // Exact continuous float zoom so player stays dead-center at ALL drill widths (1..65) & zooms smoothly!
      const z = Math.max(0.08, this.worldZoom || 1);
      const tileF = z * TILE_SIZE;
      const tilePx = Math.max(1, Math.round(tileF));
      const viewW = W / z;
      const viewH = H / z;
      const sx = this.shakeTimer > 0 ? Math.round(((Math.random() - 0.5) * this.shakeMag * 2) / P) * P : 0;
      const sy = this.shakeTimer > 0 ? Math.round(((Math.random() - 0.5) * this.shakeMag * 2) / P) * P : 0;
      const cx = this.camX + sx;
      const cy = this.camY + sy;
      const camScrX = cx * z;
      const camScrY = cy * z;

      const onEarth = activeBody.id === "earth";
      const nearEarthSurface = onEarth && (this.isStandingOnOuterSurface() || this.getDepthMeters() < 120);

      // Uniform bright sky blue on Earth surface (zero space/stars visible on ground!); dark space off-world
      if (nearEarthSurface) {
        ctx.fillStyle = EARTH_SURFACE_SKY;
        ctx.fillRect(0, 0, W, H);
      } else if (onEarth) {
        ctx.fillStyle = "#090a0f";
        ctx.fillRect(0, 0, W, H);
      } else {
        ctx.fillStyle = "#04060d";
        ctx.fillRect(0, 0, W, H);
        this.drawStarfield(ctx, W, H, cx * 0.05, cy * 0.05);
      }

      ctx.save();
      ctx.scale(z, z);
      ctx.translate(-cx, -cy);

      const antipodeFloorY = (GRID_ROWS - 1) * TILE_SIZE;
      const circular = !!this.state.spaceUnlocked || activeBody.id !== "earth";

      // 1. Stepped 2D Pixel Sky Backdrop (full circular Earth skies & drifting clouds radially around the globe when spaceUnlocked!)
      const wCols = this.getWorldCols();
      if (activeBody.id === "earth" && this.state.spaceUnlocked && Space) {
        // Radial blue sky atmosphere band around entire circular Earth rim (zero blank dark wedges on sides/bottom!)
        this.drawRadialSkyBands(ctx, Space.EARTH_CX + 0.5, Space.EARTH_CY + 0.5, Space.EARTH_SOLID_R, cx, cy, viewW, viewH, [
          { off: -3, thick: 46, col: EARTH_SURFACE_SKY },
        ]);
        // Radial drifting pixel clouds around full circumference
        const cloudR = (Space.EARTH_SOLID_R + 5.5) * TILE_SIZE;
        const ecX = (Space.EARTH_CX + 0.5) * TILE_SIZE;
        const ecY = (Space.EARTH_CY + 0.5) * TILE_SIZE;
        const midAng = Math.atan2(cy + viewH * 0.5 - ecY, cx + viewW * 0.5 - ecX);
        const totalClouds = 36;
        for (let i = 0; i < totalClouds; i++) {
          const baseA = (i / totalClouds) * Math.PI * 2 + (this.time * 0.0016 * (1 + (i % 3) * 0.3));
          const diff = Math.atan2(Math.sin(baseA - midAng), Math.cos(baseA - midAng));
          if (Math.abs(diff) > 0.35) continue;
          const rOff = ((i % 3) * 1.6) * TILE_SIZE;
          const cxCl = ecX + Math.cos(baseA) * (cloudR + rOff);
          const cyCl = ecY + Math.sin(baseA) * (cloudR + rOff);
          const cw = 72 + (i % 3) * 36;
          ctx.save();
          ctx.translate(cxCl, cyCl);
          ctx.rotate(baseA + Math.PI * 0.5);
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(-cw * 0.5 + 12, -12, cw - 24, P * 3);
          ctx.fillRect(-cw * 0.5, -12 + P * 3, cw, P * 4);
          ctx.fillStyle = "#cbd5e1";
          ctx.fillRect(-cw * 0.5 + 6, -12 + P * 7, cw - 12, P * 2);
          ctx.restore();
        }
        // Stepped pixel mesas along North pole buildings horizon
        if (cy < 48 && cx < wCols * TILE_SIZE && cx + viewW > 0) {
          ctx.fillStyle = "#b45309";
          for (let colM = 0; colM < wCols; colM++) {
            const steps = 2 + Math.abs(Math.floor(Math.sin(colM * 0.9) * 3 + Math.cos(colM * 2.1) * 2));
            const mh = steps * 12;
            ctx.fillRect(colM * TILE_SIZE, -mh, TILE_SIZE, mh);
          }
        }
      } else if (activeBody.id === "sun") {
        // Warm fiery solar sky bands starting inside collisionRadius - 3 centered on tile (0.5, 0.5)
        this.drawRadialSkyBands(ctx, 0.5, 0.5, activeBody.collisionRadius, cx, cy, viewW, viewH, [
          { off: -3, thick: 5, col: "#f59e0b" },
          { off: 2, thick: 12, col: "rgba(234, 88, 12, 0.72)" },
          { off: 14, thick: 22, col: "rgba(154, 52, 18, 0.36)" },
        ]);
      } else if (activeBody.id !== "earth" && activeBody.atmoColor) {
        // Flush radial atmosphere bands overlapping solid crust (off: -3) -> ZERO dark space strip!
        this.drawRadialSkyBands(ctx, 0.5, 0.5, activeBody.collisionRadius, cx, cy, viewW, viewH, [
          { off: -3, thick: Math.max(5, activeBody.radius * 0.04 + 3), col: activeBody.atmoColor },
          { off: Math.max(2, activeBody.radius * 0.04), thick: Math.max(2, activeBody.radius * 0.05), col: activeBody.atmoColor },
        ]);
      } else if (activeBody.id === "earth") {
        if (cy < 48) {
          ctx.fillStyle = EARTH_SURFACE_SKY;
          ctx.fillRect(cx - 2, cy - 2, viewW + 4, Math.max(0, -cy) + 4);
          ctx.fillStyle = "#b45309";
          const startColM = Math.floor(cx / 24) - 1;
          const endColM = Math.ceil((cx + viewW) / 24) + 1;
          for (let mc = startColM; mc <= endColM; mc++) {
            const steps = 2 + Math.abs(Math.floor(Math.sin(mc * 0.45) * 3 + Math.cos(mc * 1.1) * 2));
            const mh = steps * 12;
            ctx.fillRect(mc * 24, -mh, 24, mh);
          }
          for (let i = 0; i < this.clouds.length; i++) {
            const cl = this.clouds[i];
            const px = Math.round(cl.x / P) * P;
            const py = Math.round(cl.y / P) * P;
            if (py > cy - 40 && py < cy + viewH) {
              ctx.fillStyle = "#ffffff";
              ctx.fillRect(px + 12, py, cl.w - 24, P * 3);
              ctx.fillRect(px, py + P * 3, cl.w, P * 4);
              ctx.fillStyle = "#cbd5e1";
              ctx.fillRect(px + 6, py + P * 7, cl.w - 12, P * 2);
            }
          }
        }
        if (cy + viewH > antipodeFloorY) {
          ctx.fillStyle = EARTH_SURFACE_SKY;
          ctx.fillRect(cx - 2, antipodeFloorY, viewW + 4, Math.max(0, cy + viewH - antipodeFloorY + 4));
          for (let i = 0; i < this.clouds.length; i++) {
            const cl = this.clouds[i];
            const px = Math.round(cl.x / P) * P;
            const py = Math.round((antipodeFloorY - cl.y - 10) / P) * P;
            if (py > cy - 40 && py < cy + viewH) {
              ctx.fillStyle = "#ffffff";
              ctx.fillRect(px + 12, py, cl.w - 24, P * 3);
              ctx.fillRect(px, py + P * 3, cl.w, P * 4);
              ctx.fillStyle = "#cbd5e1";
              ctx.fillRect(px + 6, py + P * 7, cl.w - 12, P * 2);
            }
          }
        }
        const rockTop = Math.max(cy, 0);
        const rockBot = Math.min(cy + viewH, antipodeFloorY);
        if (rockBot > rockTop) {
          ctx.fillStyle = "#090a0f";
          ctx.fillRect(cx - 2, rockTop, viewW + 4, rockBot - rockTop);
        }
      }
      ctx.restore();

      // 2. Visible 16x16 Pixel Tiles drawn at EXACT INTEGER SCREEN PIXELS (zero scale transform -> mathematically impossible for sky cracks or seams at ANY drill width 1..15!)
      const c0 = circular ? Math.floor(cx / TILE_SIZE) - 1 : Math.max(0, Math.floor(cx / TILE_SIZE));
      const c1 = circular ? Math.ceil((cx + viewW) / TILE_SIZE) + 1 : Math.min(wCols - 1, Math.ceil((cx + viewW) / TILE_SIZE));
      const r0 = circular ? Math.floor(cy / TILE_SIZE) - 1 : Math.max(0, Math.floor(cy / TILE_SIZE));
      const r1 = circular ? Math.ceil((cy + viewH) / TILE_SIZE) + 1 : Math.min(GRID_ROWS - 1, Math.ceil((cy + viewH) / TILE_SIZE));
      const curDrillLv = this.state.upgrades.drill || 0;
      const pScr = Math.max(1, Math.round(tilePx / 16));

      if (tilePx < 14 && !(activeBody.id === "earth" && !this.state.spaceUnlocked)) {
        this.renderWorldLodViewport(ctx, activeBody, c0, c1, r0, r1, tileF, camScrX, camScrY, 1);
      } else {
        for (let r = r0; r <= r1; r++) {
          const py0 = Math.floor(r * tileF - camScrY);
          const py1 = Math.floor((r + 1) * tileF - camScrY);
          const th = Math.max(1, py1 - py0);
          const py = py0;
          for (let c = c0; c <= c1; c++) {
            const px0 = Math.floor(c * tileF - camScrX);
            const px1 = Math.floor((c + 1) * tileF - camScrX);
            const tw = Math.max(1, px1 - px0);
            const px = px0;
            let t = TILE.EMPTY;
            let sub = 0;

            if (activeBody.id === "earth" && this.isEarthCoreStrip(c, r)) {
              this.world.drawTile(ctx, c, r, px, py, tw, th);
              t = this.world.getType(c, r);
              sub = this.world.getSub(c, r);
              if (r === 0 && t === TILE.EMPTY) {
                ctx.fillStyle = "#94a3b8";
                ctx.fillRect(px, py, tw, pScr);
                ctx.fillStyle = "#334155";
                ctx.fillRect(px, py + pScr, tw, pScr);
              }
            } else if (activeBody.id === "earth") {
              const tile = this.getActiveTile(c, r, "earth");
              const inDisk = this.isInsideSolidDisk(c, r, activeBody);
              if (!inDisk && tile.type !== TILE.TELEPORT) continue;
              const sIdx = this.getEarthStratumIdx(c, r);
              const grassMask = tile.type === TILE.DIRT || tile.type === TILE.MINERAL ? this.getBodySurfaceSkyMask(c, r, activeBody) : 0;
              this.world.drawTileDirect(ctx, tile.type, tile.sub, sIdx, px, py, tw, grassMask, false, th);
              t = tile.type;
              sub = tile.sub;
            } else {
              const tile = this.getActiveTile(c, r, activeBody.id);
              const inDisk = this.isInsideSolidDisk(c, r, activeBody);
              if (!inDisk && tile.type !== TILE.TELEPORT) continue;
              const sMask = tile.type === TILE.DIRT || tile.type === TILE.MINERAL ? this.getBodySurfaceSkyMask(c, r, activeBody) : 0;
              Space.drawCosmicTile(ctx, px, py, tile, activeBody, this.time, c, r, sMask, tw, th);
              if (tile.type === TILE.MINERAL) {
                const m = Space.getAnyMineralByIndex(tile.sub);
                const req = Math.max(Space.getBodySurfaceDrillLv(activeBody, this.world.seed), m ? m.minDrillLv : 11);
                if (req > curDrillLv) {
                  ctx.fillStyle = "#090a0f";
                  ctx.fillRect(px + tw - pScr * 4, py + th - pScr * 4, pScr * 3, pScr * 3);
                  ctx.fillStyle = "#ef4444";
                  ctx.fillRect(px + tw - pScr * 3, py + th - pScr * 3, pScr, pScr);
                }
              }
              continue;
            }

            // Pixel sparkle "+" on precious ores & lock badge on minerals above current Drill Lv
            if (t === TILE.TELEPORT) {
              const pulse = Math.floor(this.time * 4) % 2 === 0;
              ctx.strokeStyle = pulse ? "#22d3ee" : "#e879f9";
              ctx.lineWidth = pScr;
              ctx.strokeRect(px + pScr, py + pScr, tilePx - pScr * 2, tilePx - pScr * 2);
            } else if (t === TILE.CORE) {
              const pulse = Math.floor(this.time * 6 + c + r) % 2 === 0;
              if (pulse) {
                ctx.strokeStyle = sub === 3 ? "#ffffff" : sub === 2 ? "#ffedd5" : "#fef9c3";
                ctx.lineWidth = pScr;
                ctx.strokeRect(px + pScr * 0.5, py + pScr * 0.5, tilePx - pScr, tilePx - pScr);
              }
            } else if (t === TILE.MINERAL || t === TILE.RELIC) {
              const min = t === TILE.MINERAL ? getMineralByIndex(sub) : null;
              const phase = (c * 17 + r * 29) * 0.6 + this.time * 6.0;
              if (Math.sin(phase) > 0.25) {
                ctx.fillStyle = min ? (sub >= 13 ? min.shineColor : "#ffffff") : "#fef08a";
                const gx = px + Math.round((3 + ((c * 3) % 9)) * (tilePx / 16));
                const gy = py + Math.round((3 + ((r * 5) % 9)) * (tilePx / 16));
                ctx.fillRect(gx - pScr, gy, pScr * 3, pScr);
                ctx.fillRect(gx, gy - pScr, pScr, pScr * 3);
              }
              if (min) {
                if (sub >= 19 && Math.floor(this.time * 4 + c + r) % 2 === 0) {
                  ctx.strokeStyle = min.shineColor;
                  ctx.lineWidth = pScr;
                  ctx.strokeRect(px + pScr, py + pScr, tilePx - pScr * 2, tilePx - pScr * 2);
                }
                if (min.minDrillLv > curDrillLv) {
                  ctx.fillStyle = "#090a0f";
                  ctx.fillRect(px + tilePx - pScr * 4, py + tilePx - pScr * 4, pScr * 3, pScr * 3);
                  ctx.fillStyle = "#ef4444";
                  ctx.fillRect(px + tilePx - pScr * 3, py + tilePx - pScr * 3, pScr, pScr);
                }
              }
            }
          }
        }
      }

      // Item #3: Unmistakable minimum-size glowing portal gate icons at any wide zoom!
      if (tilePx < 24) {
        this.drawVisiblePortalIcons(ctx, activeBody, c0, c1, r0, r1, tileF, camScrX, camScrY);
      }

      // Restore world transform for cracks, buildings, rig, particles & floating text
      ctx.save();
      ctx.scale(z, z);
      ctx.translate(-cx, -cy);

      // 3. Pixel 4-Stage Break Cracks on center + all multi-width sideTargets
      if (this.player.step && this.player.step.isDig) {
        const dg = this.player.step;
        const stg = dg.progress;
        const drawCracksAt = (cc, rr) => {
          const px = cc * TILE_SIZE;
          const py = rr * TILE_SIZE;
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
        };
        if (!dg.centerIsEmpty) drawCracksAt(dg.targetCol, dg.targetRow);
        if (Array.isArray(dg.sideTargets)) {
          for (let i = 0; i < dg.sideTargets.length; i++) {
            drawCracksAt(dg.sideTargets[i].col, dg.sideTargets[i].row);
          }
        }
      } else if (!this.player.step && this.player.digHoldTimer > 0.01 && this.player.digHoldTargetCol !== null && this.player.digHoldTargetRow !== null) {
        const tx = this.player.digHoldTargetCol * TILE_SIZE;
        const ty = this.player.digHoldTargetRow * TILE_SIZE;
        const frac = Math.min(1, this.player.digHoldTimer / LOW_FUEL_BRACE_SEC);
        const pulse = 0.5 + 0.5 * Math.sin(this.time * 18);
        // Pulsing crimson/amber tile tint & border so the low-fuel pause is unmistakable
        ctx.fillStyle = `rgba(239, 68, 68, ${(0.22 + 0.18 * pulse).toFixed(2)})`;
        ctx.fillRect(tx, ty, TILE_SIZE, TILE_SIZE);
        ctx.strokeStyle = pulse > 0.5 ? "#facc15" : "#ef4444";
        ctx.lineWidth = P;
        ctx.strokeRect(tx + P * 0.5, ty + P * 0.5, TILE_SIZE - P, TILE_SIZE - P);
        // Thick filling progress bar across center of target block
        const bx = tx + P * 1.5;
        const by = ty + TILE_SIZE * 0.5 - P * 1.5;
        const bw = TILE_SIZE - P * 3;
        ctx.fillStyle = "#090a0f";
        ctx.fillRect(bx, by, bw, P * 3);
        ctx.fillStyle = frac > 0.65 ? "#facc15" : "#ef4444";
        ctx.fillRect(bx + P * 0.5, by + P * 0.5, Math.max(P, Math.round((bw - P) * frac)), P * 2);
      }

      // 4. Pixel Surface Buildings (Earth strip only)
      if (activeBody.id === "earth" && cy < 48 && cx < wCols * TILE_SIZE && cx + viewW > 0) {
        this.drawSurfaceBuildings(ctx);
      }

      // 5. Pixel Mining Rig + Co-op Partner Rig (if on same planet/moon)
      this.drawRig(ctx);
      this.drawCoopPartner(ctx, activeBody, stats);

      // 5B. Crisp Low-Fuel Hold caption drawn above rig & below downward target block so never obscured
      if (!this.player.step && this.player.digHoldTimer > 0.01 && this.player.digHoldTargetCol !== null && this.player.digHoldTargetRow !== null) {
        const tx = this.player.digHoldTargetCol * TILE_SIZE;
        const ty = this.player.digHoldTargetRow * TILE_SIZE;
        const pulse = 0.5 + 0.5 * Math.sin(this.time * 18);
        ctx.font = 'bold 12px "Courier New", monospace';
        ctx.textAlign = "center";
        const lx = tx + TILE_SIZE * 0.5;
        const ly = this.player.digHoldDir === "down" ? ty + TILE_SIZE + P * 5 : ty - P * 3;
        ctx.fillStyle = "#090a0f";
        ctx.fillText("LOW FUEL — HOLD", lx + 1, ly + 1);
        ctx.fillText("LOW FUEL — HOLD", lx - 1, ly + 1);
        ctx.fillStyle = pulse > 0.5 ? "#fde047" : "#fca5a5";
        ctx.fillText("LOW FUEL — HOLD", lx, ly);
      }

      // 6. Square Pixel Particles (world space)
      for (let i = 0; i < this.particles.length; i++) {
        const pt = this.particles[i];
        ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
        ctx.fillStyle = pt.color;
        ctx.fillRect(Math.round(pt.x / P) * P, Math.round(pt.y / P) * P, pt.size, pt.size);
      }
      ctx.globalAlpha = 1;

      ctx.restore();

      // 6A. Floating Texts in CONSTANT 13px screen-space font with 5-color 3-digit $ numbers!
      ctx.save();
      ctx.font = 'bold 13px "Courier New", monospace';
      ctx.textAlign = "left";
      for (let i = 0; i < this.floatingTexts.length; i++) {
        const f = this.floatingTexts[i];
        const fx = f.stackAboveRig ? (this.player.x - cx) * z : (f.x - cx) * z;
        const fy = f.stackAboveRig
          ? (this.player.y - TILE_SIZE - cy) * z - 12 - (f.stackPx || 0)
          : (f.y - cy) * z;
        ctx.globalAlpha = Math.min(1, f.life * 1.4);
        const rx = Math.round(fx);
        const ry = Math.round(fy);
        if (Array.isArray(f.segments) && f.segments.length > 0) {
          let totalW = 0;
          const ws = new Array(f.segments.length);
          for (let s = 0; s < f.segments.length; s++) {
            ws[s] = ctx.measureText(f.segments[s].text || "").width;
            totalW += ws[s];
          }
          let curX = Math.round(rx - totalW * 0.5);
          for (let s = 0; s < f.segments.length; s++) {
            const sg = f.segments[s];
            ctx.fillStyle = "#000000";
            ctx.fillText(sg.text, curX + 1, ry + 1);
            ctx.fillText(sg.text, curX - 1, ry + 1);
            ctx.fillStyle = sg.color || f.color;
            ctx.fillText(sg.text, curX, ry);
            curX += ws[s];
          }
          continue;
        }
        const mCash = f.text.match(/\$[0-9,]+(?:\.[0-9]+)?/);
        if (mCash) {
          const pre = f.text.slice(0, mCash.index);
          const cashRaw = mCash[0].slice(1).replace(/,/g, "");
          const post = f.text.slice(mCash.index + mCash[0].length);
          const digits = cashRaw.split(".")[0] || "0";
          const groups = [];
          for (let g = digits.length; g > 0; g -= 3) {
            groups.push(digits.slice(Math.max(0, g - 3), g));
          }
          const segs = [];
          if (pre) segs.push({ text: pre, color: f.color });
          for (let g = groups.length - 1; g >= 0; g--) {
            segs.push({
              text: (g === groups.length - 1 ? "$" : ",") + groups[g],
              color: getCashGroupColor(g, groups.length, f.color),
            });
          }
          if (post) segs.push({ text: post, color: f.color });
          let totalW = 0;
          for (let s = 0; s < segs.length; s++) {
            segs[s].w = ctx.measureText(segs[s].text).width;
            totalW += segs[s].w;
          }
          let curX = Math.round(rx - totalW * 0.5);
          for (let s = 0; s < segs.length; s++) {
            ctx.fillStyle = "#000000";
            ctx.fillText(segs[s].text, curX + 1, ry + 1);
            ctx.fillText(segs[s].text, curX - 1, ry + 1);
            ctx.fillStyle = segs[s].color;
            ctx.fillText(segs[s].text, curX, ry);
            curX += segs[s].w;
          }
        } else {
          const tw = ctx.measureText(f.text).width;
          const curX = Math.round(rx - tw * 0.5);
          ctx.fillStyle = "#000000";
          ctx.fillText(f.text, curX + 1, ry + 1);
          ctx.fillText(f.text, curX - 1, ry + 1);
          ctx.fillStyle = f.color;
          ctx.fillText(f.text, curX, ry);
        }
      }
      ctx.restore();

      // 6B. Retro 2D Speech Bubble (screen-space, cleanly clamped)
      if (this.speech && this.speech.text) {
        this.drawRetroSpeechBubble(ctx, W, H, cx, cy, z);
      }

      // 7. Underground stepped pixel fog-of-depth border vignette (never on outer surfaces!)
      if (!this.isStandingOnOuterSurface() && this.getDepthMeters() >= 10) {
        const dim = Math.min(0.45, (this.getDepthMeters() / METERS_PER_ROW) * 0.015);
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

      // 8. Independent Full-Screen Map [F] vs Corner Minimap [M: Small -> Bigger -> Off]
      if (this.fullMapOpen) {
        this.drawFullScreenMap(ctx, W, H, cx, cy, stats);
      } else if (this.cornerMapMode > 0) {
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
      // Pixel Signpost at Main Shaft (shifted for multi-player strip widths!)
      const sx = Math.round((this.getWorldCenterCol() + 0.5) * TILE_SIZE / P) * P;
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

      const blds = this.getSurfaceBuildingsShifted();
      for (let i = 0; i < blds.length; i++) {
        const b = blds[i];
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

    drawStarfield(ctx, W, H, offX, offY) {
      for (let i = 0; i < this.spaceStars.length; i++) {
        const st = this.spaceStars[i];
        const sx = ((st.x * W - offX) % W + W) % W;
        const sy = ((st.y * H - offY) % H + H) % H;
        const alpha = 0.35 + 0.65 * Math.abs(Math.sin(this.time * 2.1 + st.ph));
        ctx.fillStyle = i % 7 === 0 ? `rgba(186,230,253,${alpha.toFixed(2)})` : i % 11 === 0 ? `rgba(253,230,138,${alpha.toFixed(2)})` : `rgba(248,250,252,${alpha.toFixed(2)})`;
        ctx.fillRect(Math.round(sx), Math.round(sy), st.s, st.s);
      }
    }

    formatSpaceDist(blocks) {
      const m = blocks * METERS_PER_ROW;
      if (blocks >= Space.AU_BLOCKS * 0.15) return `${(blocks / Space.AU_BLOCKS).toFixed(2)} AU`;
      if (m >= 1000000) return `${(m / 1000000).toFixed(2)}M km`;
      if (m >= 1000) return `${Math.round(m / 1000).toLocaleString()}k m`;
      return `${Math.round(m).toLocaleString()} m`;
    }

    renderSpaceFlight(ctx, W, H, stats) {
      const f = this.flight;
      const gInfo = Space.computeSpaceGravity(f.x, f.y);
      const nearest = gInfo.nearestBody;
      const minDim = Math.min(W, H);
      const curTargetPx = Math.max(2, this.getTargetWorldZoom() * TILE_SIZE);
      const baseTilePx = (f.launchBodyId === nearest.id && f.launchTilePx > 0)
        ? Math.max(2, f.launchTilePx)
        : curTargetPx;
      const nDx = f.x - nearest.sx;
      const nDy = f.y - nearest.sy;
      const nDist = Math.hypot(nDx, nDy);
      const uOutX = nDist > 0.001 ? nDx / nDist : 0;
      const uOutY = nDist > 0.001 ? nDy / nDist : -1;
      const alt = Math.max(0, nDist - (nearest.collisionRadius + 0.2));

      // Bullet #23: True monotonic 4-block-gap approach camera on ALL worlds!
      // Constant deep-space scale until alt <= altLock, then gap stays locked at EXACTLY 4 surface blocks while magnifying to 1:1.
      const earthOrbitalPx = (0.33 * minDim) / Space.EARTH_R;
      const bodyOrbitalPx = (0.33 * minDim) / Math.max(15, nearest.radius);
      const spacePx = Math.min(earthOrbitalPx, bodyOrbitalPx);
      const lockAlt = 4.0;
      const altLock = (lockAlt * baseTilePx) / Math.max(1e-6, spacePx);

      let pxPerBlk = spacePx;
      if (alt <= lockAlt) {
        pxPerBlk = baseTilePx;
      } else if (alt < altLock) {
        pxPerBlk = Math.max(spacePx, Math.min(baseTilePx, (lockAlt * baseTilePx) / alt));
      } else {
        pxPerBlk = spacePx;
      }
      pxPerBlk = Math.max(spacePx, Math.min(baseTilePx, pxPerBlk));

      const fadeHi = Math.min(13, baseTilePx * 0.90);
      const fadeLo = Math.max(1.2, Math.min(6, baseTilePx * 0.42));
      const tileAlpha = pxPerBlk >= fadeHi ? 1 : Math.max(0, (pxPerBlk - fadeLo) / Math.max(0.4, fadeHi - fadeLo));
      const prNearest = nearest.radius * pxPerBlk;
      const bodyGlobeFade = Math.max(0, Math.min(1, (minDim * 0.65 - prNearest) / (minDim * 0.29)));

      const earthDist = Math.hypot(f.x - Space.EARTH_SX, f.y - Space.EARTH_SY);
      const earthAlt = Math.max(0, earthDist - Space.EARTH_SOLID_R);
      const lerpRgb = (a, b, t) => [
        Math.round(a[0] + (b[0] - a[0]) * t),
        Math.round(a[1] + (b[1] - a[1]) * t),
        Math.round(a[2] + (b[2] - a[2]) * t),
      ];
      const getEarthSkyRgb = (a) => {
        if (a <= 4) return [96, 165, 250];
        if (a <= 35) return lerpRgb([96, 165, 250], [37, 99, 235], (a - 4) / 31);
        if (a <= 100) return lerpRgb([37, 99, 235], [15, 29, 78], (a - 35) / 65);
        if (a <= 200) return lerpRgb([15, 29, 78], [3, 5, 12], (a - 100) / 100);
        return [3, 5, 12];
      };

      if (nearest.id !== "earth" && earthAlt > 400) {
        ctx.fillStyle = "#04060d";
        ctx.fillRect(0, 0, W, H);
      } else if (earthAlt <= 4) {
        ctx.fillStyle = EARTH_SURFACE_SKY;
        ctx.fillRect(0, 0, W, H);
      } else if (earthAlt < 240) {
        const nearCol = getEarthSkyRgb(earthAlt * 0.78);
        const farCol = getEarthSkyRgb(earthAlt * 1.35);
        const gx = earthDist > 0.01 ? (f.x - Space.EARTH_SX) / earthDist : 0;
        const gy = earthDist > 0.01 ? (f.y - Space.EARTH_SY) / earthDist : -1;
        const grad = ctx.createLinearGradient(
          W * 0.5 - gx * W * 0.55,
          H * 0.5 - gy * H * 0.55,
          W * 0.5 + gx * W * 0.55,
          H * 0.5 + gy * H * 0.55
        );
        grad.addColorStop(0, `rgb(${nearCol[0]},${nearCol[1]},${nearCol[2]})`);
        grad.addColorStop(1, `rgb(${farCol[0]},${farCol[1]},${farCol[2]})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
      } else {
        ctx.fillStyle = "#03050c";
        ctx.fillRect(0, 0, W, H);
      }
      const starAlpha = nearest.id !== "earth" && earthAlt > 400 ? 1.0 : Math.max(0, Math.min(1, (earthAlt - 40) / 130));
      if (starAlpha > 0.01) {
        ctx.save();
        ctx.globalAlpha = starAlpha;
        this.drawStarfield(ctx, W, H, f.x * 0.002, f.y * 0.002);
        ctx.restore();
      }

      // Rig stays steadily anchored matching surface walking camera (zero sudden camera jumps!)
      const midX = W * 0.5;
      const midY = H * 0.52 - 0.5 * pxPerBlk;

      // 1. Render curved planetary horizons & distant Solar System bodies
      for (let i = 0; i < Space.SOLAR_BODIES.length; i++) {
        const b = Space.SOLAR_BODIES[i];
        const isNearest = b.id === nearest.id;
        // Skip vector circle for nearest body when fully covered by real pixel tiles
        if (isNearest && tileAlpha >= 0.99) continue;

        const rx = midX + (b.sx - f.x) * pxPerBlk;
        const ry = midY + (b.sy - f.y) * pxPerBlk;
        const pr = b.radius * pxPerBlk;
        if (rx + pr + 120 < 0 || rx - pr - 120 > W || ry + pr + 120 < 0 || ry - pr - 120 > H) continue;

        if (b.hasRings) {
          ctx.beginPath();
          ctx.ellipse(rx, ry, b.ringOuter * pxPerBlk, b.ringOuter * pxPerBlk * 0.28, -0.22, 0, Math.PI * 2);
          ctx.strokeStyle = "rgba(233, 196, 106, 0.45)";
          ctx.lineWidth = Math.max(2, (b.ringOuter - b.ringInner) * pxPerBlk * 0.35);
          ctx.stroke();
        }

        if (pr < 2.2) {
          ctx.fillStyle = b.color;
          ctx.fillRect(Math.round(rx) - 2, Math.round(ry) - 2, 4, 4);
        } else if (b.id === "earth") {
          const gAlpha = isNearest ? bodyGlobeFade : 1.0;
          const drawR = isNearest ? nearest.collisionRadius * pxPerBlk : pr;
          if (gAlpha < 0.99) {
            ctx.save();
            ctx.globalAlpha = 1 - gAlpha;
            ctx.beginPath();
            ctx.arc(rx, ry, drawR + Math.max(6, drawR * 0.04), 0, Math.PI * 2);
            ctx.fillStyle = "rgba(96, 165, 250, 0.32)";
            ctx.fill();
            ctx.beginPath();
            ctx.arc(rx, ry, drawR, 0, Math.PI * 2);
            ctx.fillStyle = "#5b371b";
            ctx.fill();
            ctx.strokeStyle = "#22c55e";
            ctx.lineWidth = Math.max(2, pxPerBlk * 0.45);
            ctx.stroke();
            ctx.restore();
          }
          if (gAlpha > 0.01) {
            if (this.earthGlobeFirstSeenAt === null) this.earthGlobeFirstSeenAt = this.time;
            Space.drawRotatingBodyGlobe(ctx, b, rx, ry, pr, this.time - this.earthGlobeFirstSeenAt, gAlpha);
          }
        } else {
          const gAlpha = isNearest ? bodyGlobeFade : 1.0;
          if (gAlpha < 0.99 || pr < 3.5) {
            ctx.save();
            ctx.globalAlpha = pr < 3.5 ? 1.0 : (1 - gAlpha);
            if (b.atmoColor) {
              ctx.beginPath();
              ctx.arc(rx, ry, pr + Math.max(4, pr * 0.08), 0, Math.PI * 2);
              ctx.fillStyle = b.atmoColor;
              ctx.fill();
            }
            ctx.beginPath();
            ctx.arc(rx, ry, pr, 0, Math.PI * 2);
            ctx.fillStyle = b.crustColor || b.color;
            ctx.fill();
            ctx.strokeStyle = b.color;
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.restore();
          }
          if (pr >= 3.5 && gAlpha > 0.01) {
            Space.drawRotatingBodyGlobe(ctx, b, rx, ry, pr, this.time, gAlpha);
          }
        }

        // Only label bodies once small enough to read cleanly from space (never over ground tiles)
        if (pr <= minDim * 0.45) {
          ctx.font = 'bold 11px "Courier New", monospace';
          ctx.textAlign = "center";
          ctx.fillStyle = b.parentId && b.id !== "moon" ? "#c084fc" : "#e2e8f0";
          ctx.fillText(b.name, rx, ry - Math.max(8, pr + 6));
        }
      }

      // 2. Render REAL live tile world, mesas, clouds & buildings smoothly scaled by pxPerBlk
      if (tileAlpha > 0.01) {
        const cxB = nearest.id === "earth" ? Space.EARTH_CX : 0;
        const cyB = nearest.id === "earth" ? Space.EARTH_CY : 0;
        const rigTileC = cxB + (f.x - nearest.sx);
        const rigTileR = cyB + (f.y - nearest.sy);
        const zWorld = pxPerBlk / TILE_SIZE;
        const drawTileSz = Math.ceil(pxPerBlk);
        const c0 = Math.floor(rigTileC - (midX / pxPerBlk)) - 1;
        const c1 = Math.ceil(rigTileC + ((W - midX) / pxPerBlk)) + 1;
        const r0 = Math.floor(rigTileR - (midY / pxPerBlk)) - 1;
        const r1 = Math.ceil(rigTileR + ((H - midY) / pxPerBlk)) + 1;
        const originScrX = midX - (rigTileC + 0.5) * pxPerBlk;
        const originScrY = midY - rigTileR * pxPerBlk;

        ctx.save();
        ctx.globalAlpha = tileAlpha;
        ctx.imageSmoothingEnabled = false;

        // Earth surface mesas & drifting clouds in exact world transform
        const wColsF = this.getWorldCols();
        if (nearest.id === "earth" && r0 < 12) {
          ctx.save();
          ctx.translate(originScrX, originScrY);
          ctx.scale(zWorld, zWorld);
          if (c1 >= 0 && c0 < wColsF) {
            ctx.fillStyle = "#b45309";
            for (let colM = Math.max(0, c0); colM <= Math.min(wColsF - 1, c1); colM++) {
              const steps = 2 + Math.abs(Math.floor(Math.sin(colM * 0.9) * 3 + Math.cos(colM * 2.1) * 2));
              const mh = steps * 12;
              ctx.fillRect(colM * TILE_SIZE, -mh, TILE_SIZE, mh);
            }
            for (let i = 0; i < this.clouds.length; i++) {
              const cl = this.clouds[i];
              const px = Math.round(cl.x / P) * P;
              const py = Math.round(cl.y / P) * P;
              ctx.fillStyle = "#ffffff";
              ctx.fillRect(px + 12, py, cl.w - 24, P * 3);
              ctx.fillRect(px, py + P * 3, cl.w, P * 4);
              ctx.fillStyle = "#cbd5e1";
              ctx.fillRect(px + 6, py + P * 7, cl.w - 12, P * 2);
            }
          }
          ctx.restore();
        }

        // Visible real tiles (LOD cache for wide zooms like Sun 60b -> zero jump & 60 FPS!)
        if (pxPerBlk < 14 && !(nearest.id === "earth" && !this.state.spaceUnlocked)) {
          this.renderWorldLodViewport(ctx, nearest, c0, c1, r0, r1, pxPerBlk, -originScrX, -originScrY, tileAlpha);
        } else {
          const maxDrawCols = 240;
          const maxDrawRows = 140;
          if (c1 - c0 <= maxDrawCols && r1 - r0 <= maxDrawRows) {
            for (let r = r0; r <= r1; r++) {
              const py = Math.floor(originScrY + r * pxPerBlk);
              for (let c = c0; c <= c1; c++) {
                const px = Math.floor(originScrX + c * pxPerBlk);
                if (nearest.id === "earth" && this.isEarthCoreStrip(c, r)) {
                  this.world.drawTile(ctx, c, r, px, py, drawTileSz);
                  if (r === 0 && this.world.getType(c, r) === TILE.EMPTY) {
                    const pScr = Math.max(1, Math.round(pxPerBlk / 16));
                    ctx.fillStyle = "#94a3b8";
                    ctx.fillRect(px, py, drawTileSz, pScr);
                    ctx.fillStyle = "#334155";
                    ctx.fillRect(px, py + pScr, drawTileSz, pScr);
                  }
                } else if (nearest.id === "earth") {
                  if (!this.isInsideSolidDisk(c, r, nearest)) {
                    const tile = this.getActiveTile(c, r, "earth");
                    if (tile.type !== TILE.TELEPORT) continue;
                    this.world.drawTileDirect(ctx, tile.type, tile.sub, 0, px, py, drawTileSz, 0, false);
                    continue;
                  }
                  const tile = this.getActiveTile(c, r, "earth");
                  const sIdx = this.getEarthStratumIdx(c, r);
                  const grassMask = tile.type === TILE.DIRT || tile.type === TILE.MINERAL ? this.getBodySurfaceSkyMask(c, r, nearest) : 0;
                  this.world.drawTileDirect(ctx, tile.type, tile.sub, sIdx, px, py, drawTileSz, grassMask, false);
                } else {
                  const tile = this.getActiveTile(c, r, nearest.id);
                  if (!this.isInsideSolidDisk(c, r, nearest) && tile.type !== TILE.TELEPORT) continue;
                  const sMask = tile.type === TILE.DIRT || tile.type === TILE.MINERAL ? this.getBodySurfaceSkyMask(c, r, nearest) : 0;
                  Space.drawCosmicTile(ctx, px, py, tile, nearest, this.time, c, r, sMask, drawTileSz);
                }
              }
            }
          }
        }

        // Exact surface buildings on Earth North strip
        if (nearest.id === "earth" && r0 < 12 && c1 >= 0 && c0 < wColsF) {
          ctx.save();
          ctx.translate(originScrX, originScrY);
          ctx.scale(zWorld, zWorld);
          this.drawSurfaceBuildings(ctx);
          ctx.restore();
        }
        ctx.restore();
      }

      // 3. Draw REAL detailed pixel-art Mining Rig + animated WALL-E CO2 fire-extinguisher plume!
      const rigScale = Math.max(0.28, pxPerBlk / TILE_SIZE);
      let rigRot = 0;
      if (alt < nearest.radius * 0.35) {
        const cxB = nearest.id === "earth" ? Space.EARTH_CX : 0;
        const cyB = nearest.id === "earth" ? Space.EARTH_CY : 0;
        const q = this.getBodyQuadrant(cxB + (f.x - nearest.sx), cyB + (f.y - nearest.sy), nearest);
        const gravRot = this.getQuadrantGravity(q).rot;
        if (alt < 12) {
          rigRot = gravRot;
        } else {
          const radAng = Math.atan2(f.y - nearest.sy, f.x - nearest.sx) + Math.PI * 0.5;
          const blend = Math.max(0, Math.min(1, (alt - 12) / 28));
          const diff = Math.atan2(Math.sin(radAng - gravRot), Math.cos(radAng - gravRot));
          rigRot = gravRot + diff * blend;
        }
      }
      ctx.save();
      ctx.translate(midX, midY);
      ctx.scale(rigScale, rigScale);
      if (f.thrusting) {
        const jx = -Math.cos(f.thrustAngle) * 30;
        const jy = -Math.sin(f.thrustAngle) * 30;
        for (let k = 0; k < 6; k++) {
          const jitter = Math.sin(this.time * 42 + k * 2.1) * 5;
          const sz = Math.max(3, 9 - k);
          ctx.fillStyle = k < 2 ? "rgba(255, 255, 255, 0.92)" : "rgba(186, 230, 253, 0.78)";
          ctx.fillRect(jx * (0.35 + k * 0.25) + jitter - sz * 0.5, jy * (0.35 + k * 0.25) + jitter - sz * 0.5, sz, sz);
        }
      }
      ctx.rotate(rigRot);
      ctx.translate(-8 * P, -8 * P);
      const rigFacing = f.facing || this.player.facing || 1;
      const rigDir = Math.abs(f.vx) > Math.abs(f.vy) ? (f.vx < 0 ? "left" : "right") : (f.vy > 0 ? "down" : "up");
      this.drawRigSpriteLocal(ctx, rigFacing, rigDir, stats, false);
      ctx.restore();

      // 4. Space Navigation Edge Arrows: stay visible until at least 1 pixel of the body enters the screen!
      if (alt >= 20) {
        const targets = Space.getSpaceNavTargets(f.x, f.y, this.state);
        const padX = 88;
        const padTop = 176;
        const padBot = 112;
        for (let i = 0; i < targets.length; i++) {
          const tgt = targets[i];
          const b = tgt.body;
          const dx = b.sx - f.x;
          const dy = b.sy - f.y;
          const dist = Math.hypot(dx, dy);
          const ang = Math.atan2(dy, dx);
          const rx = midX + dx * pxPerBlk;
          const ry = midY + dy * pxPerBlk;
          const pr = Math.max(2, b.radius * pxPerBlk);
          const isOnScreen = (rx + pr >= 1) && (rx - pr <= W - 1) && (ry + pr >= 1) && (ry - pr <= H - 1);
          if (isOnScreen) continue;

          const cosA = Math.cos(ang);
          const sinA = Math.sin(ang);
          const tX = cosA > 0.001
            ? (W - padX - midX) / cosA
            : cosA < -0.001
            ? (midX - padX) / (-cosA)
            : 1e9;
          const tY = sinA < -0.001
            ? (midY - padTop) / (-sinA)
            : sinA > 0.001
            ? (H - padBot - midY) / sinA
            : 1e9;
          const tEdge = Math.min(tX, tY);
          const ax = Math.max(padX, Math.min(W - padX, midX + cosA * tEdge));
          const ay = Math.max(padTop, Math.min(H - padBot, midY + sinA * tEdge));

          ctx.save();
          ctx.translate(ax, ay);
          ctx.fillStyle = "#090a0f";
          ctx.beginPath();
          ctx.arc(0, 0, 12, 0, Math.PI * 2);
          ctx.fill();
          ctx.rotate(ang);
          ctx.fillStyle = tgt.color;
          ctx.beginPath();
          ctx.moveTo(9, 0);
          ctx.lineTo(-5, -6);
          ctx.lineTo(-5, 6);
          ctx.closePath();
          ctx.fill();
          ctx.restore();

          ctx.font = 'bold 10px "Courier New", monospace';
          ctx.textAlign = cosA > 0.25 ? "right" : cosA < -0.25 ? "left" : "center";
          ctx.fillStyle = tgt.color;
          const labelX = ax + (cosA > 0.25 ? -14 : cosA < -0.25 ? 14 : 0);
          const labelY = ay + (sinA > 0.25 ? -14 : 18);
          ctx.fillText(`${b.name} (${this.formatSpaceDist(dist - b.radius)})`, labelX, labelY);
        }
      }
    }

    drawRadialSkyBands(ctx, centerCol, centerRow, baseRadius, cx, cy, viewW, viewH, bands) {
      const originX = centerCol * TILE_SIZE;
      const originY = centerRow * TILE_SIZE;
      const midX = cx + viewW * 0.5 - originX;
      const midY = cy + viewH * 0.5 - originY;
      const baseAng = Math.atan2(midY, midX);
      const halfSpan = Math.min(Math.PI, Math.hypot(viewW, viewH) * 0.7 / Math.max(TILE_SIZE * 4, baseRadius * TILE_SIZE) + 0.08);
      const segs = 32;
      for (let b = 0; b < bands.length; b++) {
        const rIn = (baseRadius + bands[b].off) * TILE_SIZE;
        const rOut = (baseRadius + bands[b].off + bands[b].thick) * TILE_SIZE;
        ctx.beginPath();
        for (let i = 0; i <= segs; i++) {
          const a = baseAng - halfSpan + (2 * halfSpan * i) / segs;
          const x = originX + Math.cos(a) * rOut;
          const y = originY + Math.sin(a) * rOut;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        for (let i = segs; i >= 0; i--) {
          const a = baseAng - halfSpan + (2 * halfSpan * i) / segs;
          ctx.lineTo(originX + Math.cos(a) * rIn, originY + Math.sin(a) * rIn);
        }
        ctx.closePath();
        ctx.fillStyle = bands[b].col;
        ctx.fill();
      }
    }

    drawRetroSpeechBubble(ctx, W, H, cx, cy, z) {
      const shown = this.speech.text.slice(0, this.speech.shownChars);
      if (!shown) return;
      ctx.save();
      ctx.font = 'bold 13px "Courier New", monospace';
      const maxW = Math.min(360, W - 48);
      const words = shown.split(" ");
      const lines = [];
      let cur = "";
      for (let i = 0; i < words.length; i++) {
        const test = cur ? `${cur} ${words[i]}` : words[i];
        if (ctx.measureText(test).width > maxW - 24 && cur) {
          lines.push(cur);
          cur = words[i];
        } else {
          cur = test;
        }
      }
      if (cur) lines.push(cur);
      const boxW = Math.min(maxW, Math.max(120, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 26));
      const boxH = lines.length * 18 + 18;
      const sx = (this.player.x - cx) * z;
      const sy = (this.player.y - TILE_SIZE * 0.5 - cy) * z;
      const quad = this.getBodyQuadrant();
      let bx = Math.max(16, Math.min(W - boxW - 16, sx - boxW * 0.5));
      let by = quad === "bottom" ? sy + 48 * z : sy - boxH - 42 * z;
      by = Math.max(72, Math.min(H - boxH - 96, by));

      ctx.fillStyle = "#090d18";
      ctx.fillRect(Math.round(bx) - 3, Math.round(by) - 3, Math.round(boxW) + 6, Math.round(boxH) + 6);
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(Math.round(bx), Math.round(by), Math.round(boxW), Math.round(boxH));
      ctx.strokeStyle = "#00e5a0";
      ctx.lineWidth = 3;
      ctx.strokeRect(Math.round(bx), Math.round(by), Math.round(boxW), Math.round(boxH));
      ctx.fillStyle = "#090d18";
      ctx.textAlign = "left";
      for (let i = 0; i < lines.length; i++) {
        ctx.fillText(lines[i], Math.round(bx) + 12, Math.round(by) + 20 + i * 18);
      }
      ctx.restore();
    }

    drawRigSpriteLocal(ctx, localFacing, localDir, stats, isDrilling, upgOverride = null) {
      const u = upgOverride || this.state.upgrades;
      const drillFam = this.getFamilyDef("drill", u.drill);
      const fuelFam = this.getFamilyDef("fuel", u.fuel);
      const cargoFam = this.getFamilyDef("cargo", u.cargo);
      const engineFam = this.getFamilyDef("engine", u.engine);
      const hullFam = this.getFamilyDef("hull", u.hull);
      const walleFam = (u.spaceEngine || 0) > 0
        ? this.getFamilyDef("spaceEngine", u.spaceEngine)
        : this.getFamilyDef("walleFlight", u.walleFlight || 1);

      // Optional WALL-E Fire-Extinguisher canister when WALL-E Extinguisher Flight is owned
      if (stats.canFly) {
        const exX = localFacing > 0 ? 0 : P * 13;
        ctx.fillStyle = "#09090b";
        ctx.fillRect(exX, P * 5, P * 3, P * 7);
        ctx.fillStyle = walleFam.color;
        ctx.fillRect(exX + P * 0.5, P * 6, P * 2, P * 5);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(exX + P, P * 4, P, P * 2);
      }

      // 1. Drive Engine Treads (classic retro steel when Lv.0!)
      ctx.fillStyle = "#09090b";
      ctx.fillRect(P * 2, P * 12, P * 12, P * 4);
      ctx.fillStyle = (u.engine || 0) === 0 ? "#334155" : engineFam.windowColor;
      ctx.fillRect(P * 3, P * 13, P * 10, P * 2);
      const tOff = Math.floor(this.player.treadPhase || 0) % 2;
      ctx.fillStyle = (u.engine || 0) === 0 ? "#94a3b8" : engineFam.color;
      ctx.fillRect(P * (3 + tOff), P * 13, P, P * 2);
      ctx.fillRect(P * (7 + tOff), P * 13, P, P * 2);
      ctx.fillRect(P * (11 + tOff), P * 13, P, P * 2);

      // 2. Fuel Tank Canister on back (classic orange when Lv.0!)
      const bx = localFacing > 0 ? P * 2 : P * 11;
      ctx.fillStyle = "#09090b";
      ctx.fillRect(bx, P * 5, P * 3, P * 7);
      ctx.fillStyle = (u.fuel || 0) === 0 ? "#ea580c" : fuelFam.color;
      ctx.fillRect(bx + (localFacing > 0 ? 0 : P), P * 6, P * 2, P * 5);

      // 3. Armored Hull Cab (classic amber-gold when Lv.0!)
      ctx.fillStyle = "#09090b";
      ctx.fillRect(P * 4, P * 4, P * 8, P * 8);
      ctx.fillStyle = (u.hull || 0) === 0 ? "#f59e0b" : hullFam.color;
      ctx.fillRect(P * 5, P * 5, P * 6, P * 6);

      // 4. Pixel Cockpit Window (classic sky-cyan when Lv.0!)
      const wx = localFacing > 0 ? P * 8 : P * 5;
      ctx.fillStyle = (u.hull || 0) === 0 ? "#38bdf8" : hullFam.windowColor;
      ctx.fillRect(wx, P * 6, P * 3, P * 3);
      ctx.fillStyle = (u.hull || 0) === 0 ? "#e0f2fe" : hullFam.shineColor;
      ctx.fillRect(wx, P * 6, P, P);

      // 5. Roof Cargo Bay Indicator Pixel (classic bright yellow when Lv.0!)
      ctx.fillStyle = "#09090b";
      ctx.fillRect(P * 7, P * 2, P * 2, P * 2);
      ctx.fillStyle = (u.cargo || 0) === 0 ? "#facc15" : cargoFam.color;
      ctx.fillRect(localFacing > 0 ? P * 8 : P * 7, P * 2, P, P);

      // 6. Directional Pixel Drill Cone (classic crisp white when Lv.0!)
      const dCol = (u.drill || 0) === 0 ? "#e2e8f0" : drillFam.color;
      const spinBit = isDrilling && Math.floor(this.time * 24) % 2 === 0;
      const spinCol = drillFam.id === "planetary" ? "#bae6fd" : "#ffffff";

      if (localDir === "down") {
        ctx.fillStyle = "#09090b";
        ctx.fillRect(P * 6, P * 12, P * 4, P * 2);
        ctx.fillRect(P * 7, P * 14, P * 2, P * 2);
        ctx.fillStyle = dCol;
        ctx.fillRect(P * 6.5, P * 12, P * 3, P);
        ctx.fillRect(P * 7, P * 13, P * 2, P * 2);
        if (spinBit) { ctx.fillStyle = spinCol; ctx.fillRect(P * 7, P * 13, P, P); }
      } else if (localDir === "up") {
        ctx.fillStyle = "#09090b";
        ctx.fillRect(P * 6, P * 2, P * 4, P * 2);
        ctx.fillRect(P * 7, 0, P * 2, P * 2);
        ctx.fillStyle = dCol;
        ctx.fillRect(P * 6.5, P * 3, P * 3, P);
        ctx.fillRect(P * 7, P, P * 2, P * 2);
        if (spinBit) { ctx.fillStyle = spinCol; ctx.fillRect(P * 7, P * 2, P, P); }
      } else if (localDir === "left") {
        ctx.fillStyle = "#09090b";
        ctx.fillRect(P * 2, P * 7, P * 2, P * 4);
        ctx.fillRect(0, P * 8, P * 2, P * 2);
        ctx.fillStyle = dCol;
        ctx.fillRect(P * 2, P * 8, P * 2, P * 2);
        ctx.fillRect(P, P * 8.5, P, P);
        if (spinBit) { ctx.fillStyle = spinCol; ctx.fillRect(P * 2, P * 8, P, P); }
      } else {
        ctx.fillStyle = "#09090b";
        ctx.fillRect(P * 12, P * 7, P * 2, P * 4);
        ctx.fillRect(P * 14, P * 8, P * 2, P * 2);
        ctx.fillStyle = dCol;
        ctx.fillRect(P * 12, P * 8, P * 2, P * 2);
        ctx.fillRect(P * 14, P * 8.5, P, P);
        if (spinBit) { ctx.fillStyle = spinCol; ctx.fillRect(P * 13, P * 8, P, P); }
      }
    }

    drawRig(ctx) {
      const p = this.player;
      const stats = this.getStats();
      const activeBody = this.getActiveBody();
      const effW = this.getEffectiveDrillWidth(activeBody);

      const onOuterSurface = this.isStandingOnOuterSurface();
      const quad = onOuterSurface ? this.getBodyQuadrant(p.col, p.row, activeBody) : "top";
      const grav = onOuterSurface ? this.getQuadrantGravity(quad) : { gx: 0, gy: 1, rot: 0 };
      const bobPx = this.levitateHeight > 0.02
        ? Math.round((this.levitateHeight * TILE_SIZE + Math.sin(this.time * 3.2) * 5) / P) * P
        : 0;
      const isBracing = !p.step && p.digHoldTimer > 0.01;
      const shakeX = ((p.step && p.step.isDig) || isBracing) && Math.floor(this.time * 30) % 2 === 0 ? P : 0;

      // Center of tile in world coordinates, shifted outward along sky normal (-grav.gx, -grav.gy) during levitation!
      const centerX = p.x + shakeX;
      const centerY = p.y - TILE_SIZE * 0.5;
      const offX = -grav.gx * bobPx;
      const offY = -grav.gy * bobPx;

      if (bobPx > 2) {
        const pulse = 0.45 + 0.35 * Math.sin(this.time * 5);
        ctx.save();
        ctx.translate(centerX, centerY);
        ctx.rotate(grav.rot);
        ctx.fillStyle = `rgba(0, 229, 160, ${pulse.toFixed(2)})`;
        ctx.fillRect(-P * 6, P * 6, P * 12, P * 2);
        ctx.restore();
      }

      // Transform world movement/aim direction into rig-local frame so drill/facing match all 4 quadrants!
      const wDir = p.step ? p.step.dir : p.aimDir;
      let vx = wDir === "left" ? -1 : wDir === "right" ? 1 : 0;
      let vy = wDir === "up" ? -1 : wDir === "down" ? 1 : 0;
      const cosR = Math.cos(-grav.rot);
      const sinR = Math.sin(-grav.rot);
      const lx = Math.round(vx * cosR - vy * sinR);
      const ly = Math.round(vx * sinR + vy * cosR);
      const localDir = ly > 0 ? "down" : ly < 0 ? "up" : lx < 0 ? "left" : "right";
      const localFacing = lx !== 0 ? (lx > 0 ? 1 : -1) : (p.facing * (grav.rot === Math.PI ? -1 : 1));

      ctx.save();
      ctx.translate(centerX + offX, centerY + offY);
      ctx.rotate(grav.rot);
      ctx.translate(-8 * P, -8 * P);

      // Item #5: Centered multi-width blue digging bar strictly 1 block ahead in localDir!
      if (effW >= 3 && p.step && p.step.isDig) {
        const sw = getSwathRange(effW);
        const startPx = sw.left * TILE_SIZE;
        const spanPx = (sw.right - sw.left + 1) * TILE_SIZE;
        ctx.fillStyle = "rgba(56, 189, 248, 0.34)";
        if (localDir === "down") ctx.fillRect(startPx, TILE_SIZE, spanPx, P * 3);
        else if (localDir === "up") ctx.fillRect(startPx, -P * 3, spanPx, P * 3);
        else if (localDir === "left") ctx.fillRect(-P * 3, startPx, P * 3, spanPx);
        else ctx.fillRect(TILE_SIZE, startPx, P * 3, spanPx);
      }

      this.drawRigSpriteLocal(ctx, localFacing, localDir, stats, !!(p.step && p.step.isDig));
      ctx.restore();
    }

    // Items #2 & #11: Near-realtime velocity-damped remote Co-op players rotated flush to surface quadrants!
    drawCoopPartner(ctx, activeBody, stats) {
      if (!this.coopPlayers || this.coopPlayers.size === 0) return;
      const dt = Math.min(0.05, Math.max(0.008, this.lastFrameDt || 0.016));
      const alpha = 1 - Math.exp(-22 * dt);
      for (const pt of this.coopPlayers.values()) {
        if (!pt || !pt.online || pt.flightActive || pt.bodyId !== activeBody.id) continue;
        // Extrapolate smoothly with velocity while keeping target capped
        const targetX = (pt.x ?? pt.renderX);
        const targetY = (pt.y ?? pt.renderY);
        const dist = Math.hypot(targetX - pt.renderX, targetY - pt.renderY);
        if (dist > TILE_SIZE * 5) {
          pt.renderX = targetX;
          pt.renderY = targetY;
        } else {
          pt.renderX += (targetX - pt.renderX) * alpha;
          pt.renderY += (targetY - pt.renderY) * alpha;
        }
        const quad = pt.onSurface ? (pt.quad || this.getBodyQuadrant(pt.col, pt.row, activeBody)) : "top";
        const grav = pt.onSurface ? this.getQuadrantGravity(quad) : { gx: 0, gy: 1, rot: 0 };
        const gravRot = (pt.onSurface && typeof pt.gravRot === "number") ? pt.gravRot : grav.rot;

        const wDir = pt.aimDir || "right";
        const vx = wDir === "left" ? -1 : wDir === "right" ? 1 : 0;
        const vy = wDir === "up" ? -1 : wDir === "down" ? 1 : 0;
        const cosR = Math.cos(-gravRot);
        const sinR = Math.sin(-gravRot);
        const lx = Math.round(vx * cosR - vy * sinR);
        const ly = Math.round(vx * sinR + vy * cosR);
        const localDir = ly > 0 ? "down" : ly < 0 ? "up" : lx < 0 ? "left" : "right";
        const localFacing = lx !== 0 ? (lx > 0 ? 1 : -1) : ((pt.facing || 1) * (gravRot === Math.PI ? -1 : 1));

        ctx.save();
        ctx.translate(pt.renderX, pt.renderY - TILE_SIZE * 0.5);
        ctx.rotate(gravRot);
        ctx.translate(-8 * P, -8 * P);
        this.drawRigSpriteLocal(ctx, localFacing, localDir, { ...stats, canFly: false }, !!pt.isDig, pt.upgrades || {});
        ctx.restore();

        // Always draw nickname upright above remote player!
        ctx.save();
        ctx.font = 'bold 11px "Courier New", monospace';
        ctx.textAlign = "center";
        const tag = pt.nickname || `P${pt.slot || 2}`;
        const tw = Math.ceil(ctx.measureText(tag).width) + 8;
        const labelX = pt.renderX;
        const labelY = pt.renderY - TILE_SIZE - 8;
        ctx.fillStyle = "rgba(9, 13, 24, 0.85)";
        ctx.fillRect(Math.round(labelX - tw * 0.5), Math.round(labelY - 12), tw, 14);
        ctx.fillStyle = "#22d3ee";
        ctx.fillText(tag, Math.round(labelX), Math.round(labelY - 1));
        ctx.restore();
      }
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

        const wCols = this.getWorldCols();
        const rowOff = r * wCols;
        for (let cx = 0; cx < visCols; cx++) {
          const c = startC + cx;
          let cr = 4, cg = 6, cb = 13;
          if (this.world.isExplored(c, r)) {
            const sRgb = STRATUM_MAP_RGB[getStratumIndexForEffRow(getEarthCellEffectiveRow(c, r, wCols, this.getWorldCenterCol()))] || [75, 56, 42];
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
            } else if (t === TILE.LAVA || t === TILE.GAS) {
              // Single clean solid danger color (no flickering, no crosses)
              cr = 220; cg = 38; cb = 38;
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
      const tNow = this.time * 6.5;
      const wCols = this.getWorldCols();

      for (let r = r0; r <= r1; r++) {
        const rowOff = r * wCols;
        const ty = gridY + (r - startR) * cellPx;
        for (let c = startC; c <= endC; c++) {
          if (!this.world.isExplored(c, r)) continue;
          const idx = rowOff + c;
          const t = tileType[idx];
          if (t === TILE.MINERAL || t === TILE.RELIC) {
            const wave = Math.sin(tNow + c * 1.37 + r * 2.11);
            if (wave > 0.84) {
              const tx = gridX + (c - startC) * cellPx;
              const sub = tileSub[idx];
              const min = t === TILE.MINERAL ? getMineralByIndex(sub) : null;
              let flickCol = "#ffffff";
              if (wave <= 0.94) {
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
      const wCols = this.getWorldCols();
      const centerCol = this.getWorldCenterCol();
      if (startR < 0 && endR >= SKY_TOP_ROW) {
        const y0 = toY(0);

        // Stepped orange pixel mesas matching real sky backdrop
        ctx.fillStyle = "#b45309";
        for (let c = Math.max(0, startC); c <= Math.min(wCols - 1, endC); c++) {
          const steps = 1 + (Math.abs(Math.floor(Math.sin(c * 0.45) * 2 + Math.cos(c * 1.1) * 1.5)) % 3);
          const mh = Math.max(1, Math.round(cellPx * 0.32 * steps));
          ctx.fillRect(Math.round(toX(c)), Math.round(y0 - mh), Math.ceil(cellPx), mh);
        }

        // Drifting pixel clouds in top sky rows
        for (let i = 0; i < this.clouds.length; i++) {
          const cl = this.clouds[i];
          const cxTile = (cl.x / TILE_SIZE) % wCols;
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

        // 6 True-Scale Surface Buildings anchored right on Row 0 (shifted for multi-player strip widths!)
        const blds = this.getSurfaceBuildingsShifted();
        for (let i = 0; i < blds.length; i++) {
          const b = blds[i];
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

        // Main Shaft Yellow Signpost (shifted to centerCol)
        if (centerCol >= startC && centerCol <= endC) {
          const sx = toX(centerCol + 0.5);
          const sw = Math.max(3, Math.round(cellPx * 1.4));
          ctx.fillStyle = "#1e293b";
          ctx.fillRect(Math.round(sx) - 1, Math.round(y0 - cellPx * 0.9), 2, Math.max(2, Math.round(cellPx * 0.9)));
          ctx.fillStyle = "#facc15";
          ctx.fillRect(Math.round(sx - sw * 0.5), Math.round(y0 - cellPx * 1.3), sw, Math.max(2, Math.round(cellPx * 0.45)));
        }

        // Row 0 surface turf / concrete pads / bridge track
        if (endR >= 0) {
          const rimH = Math.max(1, Math.round(cellPx * 0.28));
          for (let c = Math.max(0, startC); c <= Math.min(wCols - 1, endC); c++) {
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
          for (let c = Math.max(0, startC); c <= Math.min(wCols - 1, endC); c++) {
            const t = this.world.getType(c, GRID_ROWS - 1);
            ctx.fillStyle = t === TILE.EMPTY ? "#94a3b8" : "#22c55e";
            ctx.fillRect(Math.round(toX(c)), Math.round(yBot - rimH), Math.ceil(cellPx), rimH);
          }
        }
        ctx.fillStyle = "#ffffff";
        for (let i = 0; i < this.clouds.length; i++) {
          const cl = this.clouds[i];
          const cxTile = (cl.x / TILE_SIZE) % wCols;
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

    drawUnifiedCircularMinimap(ctx, W, H, camX, cy, stats) {
      const camY = cy;
      const body = this.getActiveBody();
      const isMedium = this.cornerMapMode === 2;
      const pad = this.getCornerMapZoomPad();
      const maxZoomLv = this.getMaxCornerMapZoomLv();
      const z = this.worldZoom || 1;
      const viewW = W / z;
      const viewH = H / z;
      const exactCols = viewW / TILE_SIZE + pad * 2;
      const exactRows = viewH / TILE_SIZE + pad * 2;
      const camTileX = camX / TILE_SIZE - pad;
      const camTileY = camY / TILE_SIZE - pad;

      // Strict 1:1 square blocks, constant box dimensions while walking (zero grid lines, zero shake!)
      const maxBoxW = isMedium ? Math.min(340, Math.round(W * 0.34)) : Math.min(200, Math.round(W * 0.22));
      const maxBoxH = isMedium ? Math.min(290, Math.max(150, Math.round(H * 0.38))) : Math.min(186, Math.max(96, Math.round(H * 0.26)));
      const cellPx = Math.min(maxBoxW / exactCols, maxBoxH / exactRows);
      const gridW = Math.max(40, Math.round(exactCols * cellPx));
      const gridH = Math.max(30, Math.round(exactRows * cellPx));

      const startC = Math.floor(camTileX);
      const endC = Math.ceil(camTileX + exactCols);
      const startR = Math.floor(camTileY);
      const endR = Math.ceil(camTileY + exactRows);
      const visCols = Math.max(1, endC - startC + 1);
      const visRows = Math.max(1, endR - startR + 1);
      this._lastCornerMapRect = { startC, endC, startR, endR, camTileX, camTileY, exactCols, exactRows, visCols, visRows, cellPx, gridW, gridH, pad, mode: this.cornerMapMode };

      const headerH = 18;
      const showFooter = isMedium || maxZoomLv > 0;
      const footerH = showFooter ? 16 : 0;
      const padX = 6;
      const mw = gridW + padX * 2;
      const mh = headerH + gridH + footerH + 4;
      const mx = Math.round((W - mw - 12) / P) * P;
      const my = W <= 780 ? 116 : 56;
      const gx = mx + padX;
      const gy = my + headerH;

      // Item #11: Keep stride = 1 up to 80,000 tiles (crisp smaller squares, ZERO ore popping!)
      // with margin scroll-shifting & incremental dirty-tile patching.
      // Beyond 80,000 tiles, snap strictly to world-aligned stride sectors with deterministic priority aggregation!
      const totalVisTiles = visCols * visRows;
      const stride = totalVisTiles <= 80000 ? 1 : Math.max(2, Math.ceil(Math.sqrt(totalVisTiles / 48000)));
      const margin = stride === 1 ? 16 : stride * 4;
      const cxB = body.id === "earth" ? Space.EARTH_CX : 0;
      const cyB = body.id === "earth" ? Space.EARTH_CY : 0;
      const solidR = body.id === "earth" ? Space.EARTH_SOLID_R : body.collisionRadius;
      const bodyRad = Math.max(1, body.radius);
      const isEarth = body.id === "earth";
      const isSun = body.id === "sun";
      const edits = this.state.spaceEdits && this.state.spaceEdits[body.id];
      const layerLut = !isEarth ? Space.getBodyLayerColorLut(body, this.world.seed) : null;
      const caveChance = isSun ? 0 : body.radius > 1500 ? 10 : body.radius > 300 ? 6 : 3;
      const seed = this.world.seed || 1337;
      const oreMult = this.getOreFreqMultiplier();

      const colorForMiniTile = (c, r, tType, tSub, dist) => {
        if (tType === TILE.EMPTY) return [17, 21, 36];
        if (tType === TILE.TELEPORT) return [232, 121, 249];
        if (tType === TILE.CORE) {
          if (tSub === 3) return [255, 0, 34];
          if (tSub === 2) return [255, 115, 0];
          return [253, 224, 71];
        }
        if (tType === TILE.LAVA || tType === TILE.GAS) return [220, 38, 38];
        if (tType === TILE.RELIC) return [253, 224, 71];
        if (tType === TILE.MINERAL) {
          if (tSub <= 20 && MINERAL_RGB[tSub]) return MINERAL_RGB[tSub];
          const m = Space.getAnyMineralByIndex(tSub);
          if (m && m.color) {
            const n = parseInt(String(m.color).replace("#", ""), 16) || 0xfacc15;
            return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
          }
          return [250, 204, 21];
        }
        if (tType === TILE.BOULDER) return [100, 116, 139];
        if (tType === TILE.CONCRETE) return [148, 163, 184];
        if (isEarth) return STRATUM_MAP_RGB[this.getEarthStratumIdx(c, r)] || [75, 56, 42];
        if (layerLut) {
          const dPct = Math.max(0, Math.min(1, (bodyRad - dist) / bodyRad));
          const li = Math.min(1023, Math.max(0, (dPct * 1023) | 0)) * 3;
          return [layerLut[li], layerLut[li + 1], layerLut[li + 2]];
        }
        return [48, 56, 72];
      };

      const evalMiniSingle = (c, r, veinBuf, vCols, bC0, bR0) => {
        const dist = Math.hypot(c - cxB, r - cyB);
        if (dist > solidR) {
          const rimTp = isEarth
            ? Space.getEarthExtraTeleportAt(c, r, null, seed)
            : Space.getBodyAxisTeleportAt(body, c, r, seed);
          if (rimTp && rimTp.isSurface) return { rr: 232, gg: 121, bb: 249, ore: null, prio: 5, tType: TILE.TELEPORT, tSub: rimTp.sub };
          if (isEarth && dist <= solidR + 18) return { rr: 96, gg: 165, bb: 250, ore: null, prio: 0, tType: TILE.EMPTY, tSub: 0 };
          return { rr: 4, gg: 6, bb: 13, ore: null, prio: 0, tType: TILE.EMPTY, tSub: 0 };
        }
        if (!this.isTileExploredOnBody(body.id, c, r)) {
          return { rr: 4, gg: 6, bb: 13, ore: null, prio: 0, tType: TILE.EMPTY, tSub: 0 };
        }
        let tType = TILE.DIRT;
        let tSub = 0;
        const ed = edits && edits[`${c},${r}`];
        if (ed !== undefined) {
          tType = ed.type; tSub = ed.sub || 0;
        } else if (isEarth) {
          const et = this.getActiveTile(c, r, "earth");
          tType = et.type; tSub = et.sub;
        } else {
          const uTp = Space.getBodyAxisTeleportAt(body, c, r, seed);
          if (uTp) {
            tType = TILE.TELEPORT; tSub = uTp.sub;
          } else if (Space && Math.hypot(c - cxB, r - cyB) <= Space.getBodyCoreRadius(body) + 0.2) {
            const cr = Space.getBodyCoreRadius(body);
            tType = TILE.CORE;
            tSub = Space.getCoreLayerSub(c - cxB, r - cyB, cr);
          } else {
            const surfDist = bodyRad - dist;
            if (caveChance > 0 && surfDist > 2 && surfDist < bodyRad - 10) {
              if ((Space.coordHash(seed, body.idx, c, r) % 100) < caveChance) tType = TILE.EMPTY;
            }
            if (tType !== TILE.EMPTY && veinBuf) {
              const mIdx = veinBuf[(r - bR0) * vCols + (c - bC0)];
              if (mIdx > 0 && surfDist >= 1.5) { tType = TILE.MINERAL; tSub = mIdx; }
            } else if (tType !== TILE.EMPTY && !veinBuf) {
              const ct = this.getActiveTile(c, r, body.id);
              tType = ct.type; tSub = ct.sub;
            }
          }
        }
        const rgb = colorForMiniTile(c, r, tType, tSub, dist);
        let ore = null;
        let prio = 0;
        if (tType === TILE.CORE) prio = 6;
        else if (tType === TILE.TELEPORT) prio = 5;
        else if (tType === TILE.RELIC) { prio = 4; ore = { c, r, col: "#f97316", isNat: true }; }
        else if (tType === TILE.MINERAL) {
          prio = 3;
          const m = Space.getAnyMineralByIndex(tSub);
          ore = { c, r, col: m?.shineColor || "#ffffff", isNat: Space.isNativeMineralForBody(body, tSub) };
        } else if (tType === TILE.LAVA || tType === TILE.GAS) prio = 2;
        else if (tType === TILE.EMPTY) prio = 1;
        return { rr: rgb[0], gg: rgb[1], bb: rgb[2], ore, prio, tType, tSub };
      };

      const evalMiniSector = (sc, sr) => {
        // World-aligned deterministic sector sampling (NEVER shifts as camera moves!)
        if (stride === 1) return evalMiniSingle(sc, sr, null, 0, sc, sr);
        const samples = stride >= 4 ? 3 : 2;
        let best = null;
        let bestPrio = -1;
        let bestSub = -1;
        for (let sy = 0; sy < samples; sy++) {
          const r = sr + Math.floor(((sy + 0.5) * stride) / samples);
          for (let sx = 0; sx < samples; sx++) {
            const c = sc + Math.floor(((sx + 0.5) * stride) / samples);
            const cur = evalMiniSingle(c, r, null, 0, c, r);
            if (cur.prio > bestPrio || (cur.prio === bestPrio && cur.tSub > bestSub)) {
              bestPrio = cur.prio;
              bestSub = cur.tSub;
              best = cur;
            }
          }
        }
        return best || { rr: 4, gg: 6, bb: 13, ore: null };
      };

      const reqC0 = Math.floor((startC - margin) / stride) * stride;
      const reqR0 = Math.floor((startR - margin) / stride) * stride;
      const reqC1 = Math.ceil((endC + margin) / stride) * stride;
      const reqR1 = Math.ceil((endR + margin) / stride) * stride;

      const needFullMiniInit =
        !this._circMiniCanvas ||
        this._circMiniBodyId !== body.id ||
        this._circMiniStride !== stride ||
        this._circMiniWorldVer !== this.world.version ||
        this._circMiniExploreVer !== this._spaceExploreVersion ||
        (this._circMiniEditsVer !== this._spaceEditsVersion && this._circMiniDirtyTiles.length === 0);

      const needMiniMove = !needFullMiniInit && (
        startC < this._circMiniC0 ||
        endC >= this._circMiniC0 + this._circMiniBufW * stride ||
        startR < this._circMiniR0 ||
        endR >= this._circMiniR0 + this._circMiniBufH * stride
      );

      if (needFullMiniInit) {
        const bufW = Math.max(1, Math.ceil((reqC1 - reqC0) / stride) + 1);
        const bufH = Math.max(1, Math.ceil((reqR1 - reqR0) / stride) + 1);
        if (!this._circMiniCanvas) {
          this._circMiniCanvas = document.createElement("canvas");
          this._circMiniCtx = this._circMiniCanvas.getContext("2d");
        }
        if (this._circMiniCanvas.width !== bufW || this._circMiniCanvas.height !== bufH) {
          this._circMiniCanvas.width = bufW;
          this._circMiniCanvas.height = bufH;
          this._circMiniImg = this._circMiniCtx.createImageData(bufW, bufH);
        }
        const data = this._circMiniImg.data;
        const bC1 = reqC0 + bufW - 1;
        const bR1 = reqR0 + bufH - 1;
        const veinBuf = !isEarth && stride === 1
          ? Space.buildCosmicVeinMapRect(body, reqC0, bC1, reqR0, bR1, seed, oreMult, this._circMiniVeinBuf)
          : null;
        if (veinBuf) this._circMiniVeinBuf = veinBuf;
        const ores = [];
        const miniOreMod = Math.max(1, Math.ceil((bufW * bufH * 0.14) / 1400));
        for (let by = 0; by < bufH; by++) {
          const r = reqR0 + by * stride;
          for (let bx = 0; bx < bufW; bx++) {
            const c = reqC0 + bx * stride;
            const res = stride === 1 ? evalMiniSingle(c, r, veinBuf, bufW, reqC0, reqR0) : evalMiniSector(c, r);
            const out = (by * bufW + bx) * 4;
            data[out] = res.rr; data[out + 1] = res.gg; data[out + 2] = res.bb; data[out + 3] = 255;
            if (res.ore && ores.length < 1400 && (Space.coordHash(seed, body.idx || 0, c, r) % miniOreMod === 0)) ores.push(res.ore);
          }
        }
        this._circMiniCtx.putImageData(this._circMiniImg, 0, 0);
        this._circMiniC0 = reqC0;
        this._circMiniR0 = reqR0;
        this._circMiniBufW = bufW;
        this._circMiniBufH = bufH;
        this._circMiniStride = stride;
        this._circMiniBodyId = body.id;
        this._circMiniWorldVer = this.world.version;
        this._circMiniExploreVer = this._spaceExploreVersion;
        this._circMiniEditsVer = this._spaceEditsVersion;
        this._circMiniDirtyTiles.length = 0;
        this._circMiniOres = ores;
        this._circMiniKey = `${body.id}|${reqC0}|${reqR0}|${bufW}x${bufH}|${stride}`;
      } else {
        const bufW = this._circMiniBufW;
        const bufH = this._circMiniBufH;
        if (needMiniMove) {
          const oldC0 = this._circMiniC0;
          const oldR0 = this._circMiniR0;
          const oldC1 = oldC0 + (bufW - 1) * stride;
          const oldR1 = oldR0 + (bufH - 1) * stride;
          const dSecC = startC < oldC0
            ? Math.floor((reqC0 - oldC0) / stride)
            : endC > oldC1
              ? Math.ceil((reqC1 - oldC1) / stride)
              : 0;
          const dSecR = startR < oldR0
            ? Math.floor((reqR0 - oldR0) / stride)
            : endR > oldR1
              ? Math.ceil((reqR1 - oldR1) / stride)
              : 0;
          const newC0 = oldC0 + dSecC * stride;
          const newR0 = oldR0 + dSecR * stride;
          const fits = (endC <= newC0 + (bufW - 1) * stride) && (endR <= newR0 + (bufH - 1) * stride) && (startC >= newC0) && (startR >= newR0);
          if (fits && Math.abs(dSecC) < bufW * 0.5 && Math.abs(dSecR) < bufH * 0.5) {
            if (!this._circMiniSwapCanvas) {
              this._circMiniSwapCanvas = document.createElement("canvas");
              this._circMiniSwapCtx = this._circMiniSwapCanvas.getContext("2d");
            }
            if (this._circMiniSwapCanvas.width !== bufW || this._circMiniSwapCanvas.height !== bufH) {
              this._circMiniSwapCanvas.width = bufW;
              this._circMiniSwapCanvas.height = bufH;
            }
            this._circMiniSwapCtx.clearRect(0, 0, bufW, bufH);
            this._circMiniSwapCtx.drawImage(this._circMiniCanvas, -dSecC, -dSecR);
            this._circMiniCtx.clearRect(0, 0, bufW, bufH);
            this._circMiniCtx.drawImage(this._circMiniSwapCanvas, 0, 0);

            const paintStrip = (bx0, bx1, by0, by1) => {
              if (bx0 > bx1 || by0 > by1) return;
              const sW = bx1 - bx0 + 1;
              const sc0 = newC0 + bx0 * stride;
              const sr0 = newR0 + by0 * stride;
              const veinStrip = !isEarth && stride === 1
                ? Space.buildCosmicVeinMapRect(body, sc0, sc0 + sW - 1, sr0, sr0 + (by1 - by0), seed, oreMult, null)
                : null;
              for (let by = by0; by <= by1; by++) {
                const r = newR0 + by * stride;
                for (let bx = bx0; bx <= bx1; bx++) {
                  const c = newC0 + bx * stride;
                  const res = stride === 1 ? evalMiniSingle(c, r, veinStrip, sW, sc0, sr0) : evalMiniSector(c, r);
                  this._circMiniCtx.fillStyle = `rgb(${res.rr},${res.gg},${res.bb})`;
                  this._circMiniCtx.fillRect(bx, by, 1, 1);
                  if (res.ore && this._circMiniOres.length < 1400) this._circMiniOres.push(res.ore);
                }
              }
            };
            if (dSecC < 0) paintStrip(0, Math.min(bufW - 1, -dSecC - 1), 0, bufH - 1);
            else if (dSecC > 0) paintStrip(Math.max(0, bufW - dSecC), bufW - 1, 0, bufH - 1);
            if (dSecR < 0) paintStrip(0, bufW - 1, 0, Math.min(bufH - 1, -dSecR - 1));
            else if (dSecR > 0) paintStrip(0, bufW - 1, Math.max(0, bufH - dSecR), bufH - 1);

            this._circMiniC0 = newC0;
            this._circMiniR0 = newR0;
            const cMax = newC0 + (bufW - 1) * stride;
            const rMax = newR0 + (bufH - 1) * stride;
            this._circMiniOres = this._circMiniOres.filter((o) => o.c >= newC0 && o.c <= cMax && o.r >= newR0 && o.r <= rMax);
          } else {
            this._circMiniBodyId = "";
            this.drawUnifiedCircularMinimap(ctx, W, H, camX, cy, stats);
            return;
          }
        }
        if (this._circMiniDirtyTiles.length > 0) {
          const curC0 = this._circMiniC0;
          const curR0 = this._circMiniR0;
          const dirtySet = new Set();
          for (let i = 0; i < this._circMiniDirtyTiles.length; i++) {
            const [dc, dr, dt, dsub] = this._circMiniDirtyTiles[i];
            const bx = Math.floor((dc - curC0) / stride);
            const by = Math.floor((dr - curR0) / stride);
            if (bx < 0 || bx >= bufW || by < 0 || by >= bufH) continue;
            dirtySet.add(`${dc},${dr}`);
            if (stride === 1) {
              const rgb = colorForMiniTile(dc, dr, dt, dsub, Math.hypot(dc - cxB, dr - cyB));
              this._circMiniCtx.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
              this._circMiniCtx.fillRect(bx, by, 1, 1);
            } else {
              const res = evalMiniSector(curC0 + bx * stride, curR0 + by * stride);
              this._circMiniCtx.fillStyle = `rgb(${res.rr},${res.gg},${res.bb})`;
              this._circMiniCtx.fillRect(bx, by, 1, 1);
            }
          }
          if (dirtySet.size > 0) {
            this._circMiniOres = this._circMiniOres.filter((o) => !dirtySet.has(`${o.c},${o.r}`));
          }
          this._circMiniDirtyTiles.length = 0;
          this._circMiniEditsVer = this._spaceEditsVersion;
        }
      }

      const bufW = this._circMiniBufW;
      const bufH = this._circMiniBufH;
      this._lastCornerMapRect.stride = stride;
      this._lastCornerMapRect.alignedC0 = this._circMiniC0;
      this._lastCornerMapRect.alignedR0 = this._circMiniR0;

      ctx.save();
      ctx.fillStyle = "#090d18";
      ctx.fillRect(mx - P, my - P, mw + P * 2, mh + P * 2);
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = P;
      ctx.strokeRect(mx, my, mw, mh);

      ctx.save();
      ctx.beginPath();
      ctx.rect(gx, gy, gridW, gridH);
      ctx.clip();

      const offX = gx - (camTileX - this._circMiniC0) * cellPx;
      const offY = gy - (camTileY - this._circMiniR0) * cellPx;
      ctx.imageSmoothingEnabled = cellPx < 1.35;
      if (cellPx < 1.35 && "imageSmoothingQuality" in ctx) ctx.imageSmoothingQuality = "low";
      ctx.drawImage(this._circMiniCanvas, offX, offY, bufW * stride * cellPx, bufH * stride * cellPx);
      ctx.imageSmoothingEnabled = false;

      // Native (fast) vs imported (slow) flickering ore overlay (~18% white-flash duty cycle!)
      const oreSz = Math.max(1.5, cellPx * stride);
      for (let i = 0; i < this._circMiniOres.length; i++) {
        const o = this._circMiniOres[i];
        const ox = gx + (o.c - camTileX) * cellPx;
        const oy = gy + (o.r - camTileY) * cellPx;
        if (ox + oreSz < gx || ox > gx + gridW || oy + oreSz < gy || oy > gy + gridH) continue;
        const hit = o.isNat
          ? Math.sin(this.time * 6.5 + o.c * 1.37 + o.r * 2.11) > 0.84
          : Math.sin(this.time * 1.6 + o.c * 1.37 + o.r * 2.11) > 0.86;
        if (hit) {
          ctx.fillStyle = o.col;
          ctx.fillRect(ox, oy, oreSz, oreSz);
        }
      }

      // Item #31: Fix floating buildings offset on circular Earth minimap by passing startC/startR-aligned screen origin!
      if (body.id === "earth") {
        this.drawMapSurfaceOverlay(ctx, gx - (camTileX - startC) * cellPx, gy - (camTileY - startR) * cellPx, startC, endC, startR, endR, cellPx, false);
      }

      // Smooth continuous player marker & live Co-op partner marker
      const rigPx = Math.max(gx + 2, Math.min(gx + gridW - 2, gx + (this.player.x / TILE_SIZE - camTileX) * cellPx));
      const rigPy = Math.max(gy + 2, Math.min(gy + gridH - 2, gy + ((this.player.y - TILE_SIZE * 0.5) / TILE_SIZE - camTileY) * cellPx));
      ctx.fillStyle = "#090a0f";
      ctx.fillRect(Math.round(rigPx) - 3, Math.round(rigPy) - 3, 7, 7);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(Math.round(rigPx) - 2, Math.round(rigPy) - 2, 5, 5);
      if (this.coopPlayers && this.coopPlayers.size > 0) {
        for (const pt of this.coopPlayers.values()) {
          if (!pt || !pt.online || pt.bodyId !== body.id) continue;
          const px2 = gx + ((pt.renderX || (pt.col + 0.5) * TILE_SIZE) / TILE_SIZE - camTileX) * cellPx;
          const py2 = gy + (((pt.renderY || (pt.row + 0.5) * TILE_SIZE) - TILE_SIZE * 0.5) / TILE_SIZE - camTileY) * cellPx;
          if (px2 >= gx && px2 <= gx + gridW && py2 >= gy && py2 <= gy + gridH) {
            ctx.fillStyle = "#090a0f";
            ctx.fillRect(Math.round(px2) - 3, Math.round(py2) - 3, 7, 7);
            ctx.fillStyle = "#22d3ee";
            ctx.fillRect(Math.round(px2) - 2, Math.round(py2) - 2, 5, 5);
          }
        }
      }
      ctx.restore();

      this.drawMapClosestTeleportRay(ctx, gx, gy, gridW, gridH, startC, startR, cellPx, cellPx, rigPx, rigPy);

      ctx.font = 'bold 10px "Courier New", monospace';
      ctx.fillStyle = "#7dd3fc";
      ctx.textAlign = "left";
      ctx.fillText(`${body.name.toUpperCase().slice(0, 14)}`, mx + 6, my + 13);
      ctx.fillStyle = "#94a3b8";
      ctx.textAlign = "right";
      ctx.fillText(`${this.getDepthMeters()}m`, mx + mw - 6, my + 13);
      // Item #31: Move [Z] zoom hint into bottom footer on both small & medium minimaps!
      if (showFooter) {
        ctx.font = 'bold 9px "Courier New", monospace';
        ctx.textAlign = "center";
        ctx.fillStyle = "#fde047";
        const zFoot = maxZoomLv > 0 ? (pad > 0 ? `[Z] +${pad} · ` : "[Z] ZOOM · ") : "";
        ctx.fillText(
          isMedium ? `${zFoot}[F] FULL MAP · [M] HIDE` : (pad > 0 ? `[Z] ZOOM +${pad}` : "[Z] ZOOM"),
          mx + mw * 0.5,
          my + mh - 5
        );
      }
      ctx.restore();
    }

    drawCornerMinimap(ctx, W, H, cx = this.camX, cy = this.camY, stats = this.getStats()) {
      const activeBody = this.getActiveBody();
      if (activeBody.id !== "earth" || this.state.spaceUnlocked) {
        this.drawUnifiedCircularMinimap(ctx, W, H, cx, cy, stats);
        return;
      }
      const isMedium = this.cornerMapMode === 2;
      const pad = this.getCornerMapZoomPad();
      const maxZoomLv = this.getMaxCornerMapZoomLv();
      const z = this.worldZoom || 1;
      const viewW = W / z;
      const viewH = H / z;
      const wCols = this.getWorldCols();
      const centerCol = this.getWorldCenterCol();

      // Lock left/right strictly to [0, worldCols] pre-space, expand top/bottom by +pad*2, strict square cellPx!
      const exactCols = Math.min(wCols, viewW / TILE_SIZE + pad * 2);
      const exactRows = Math.min(ANTIPODE_BOT_ROW - SKY_TOP_ROW + 1, viewH / TILE_SIZE + pad * 2);
      const camTileX = Math.max(0, Math.min(wCols - exactCols, cx / TILE_SIZE - pad));
      const camTileY = Math.max(SKY_TOP_ROW, Math.min(ANTIPODE_BOT_ROW + 1 - exactRows, cy / TILE_SIZE - pad));

      const maxBoxW = isMedium ? Math.min(340, Math.round(W * 0.34)) : Math.min(200, Math.round(W * 0.22));
      const maxBoxH = isMedium ? Math.min(290, Math.max(150, Math.round(H * 0.38))) : Math.min(186, Math.max(96, Math.round(H * 0.26)));
      const cellPx = Math.min(maxBoxW / exactCols, maxBoxH / exactRows);
      const gridW = Math.round(exactCols * cellPx);
      const gridH = Math.round(exactRows * cellPx);

      const startC = Math.max(0, Math.floor(camTileX));
      const endC = Math.min(wCols - 1, Math.ceil(camTileX + exactCols));
      const startR = Math.max(SKY_TOP_ROW, Math.floor(camTileY));
      const endR = Math.min(ANTIPODE_BOT_ROW, Math.ceil(camTileY + exactRows));
      this._lastCornerMapRect = { startC, endC, startR, endR, camTileX, camTileY, exactCols, exactRows, cellPx, gridW, gridH, pad, mode: this.cornerMapMode };

      const headerH = 18;
      const showFooter = isMedium || maxZoomLv > 0;
      const footerH = showFooter ? 16 : 0;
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

      ctx.save();
      ctx.beginPath();
      ctx.rect(gridX, gridY, gridW, gridH);
      ctx.clip();

      const offX = gridX - (camTileX - startC) * cellPx;
      const offY = gridY - (camTileY - startR) * cellPx;
      const visW = (endC - startC + 1) * cellPx;
      const visH = (endR - startR + 1) * cellPx;

      const terrainCanvas = this.renderMapTerrainCanvas("minimap", startC, endC, startR, endR);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(terrainCanvas, offX, offY, visW, visH);

      // True Sky Clouds, Mesas, Surface Buildings & Antipode Grass
      this.drawMapSurfaceOverlay(ctx, offX, offY, startC, endC, startR, endR, cellPx, false);

      // Animated Flickering Ores (fog-aware)
      this.drawMapOresAndHazardsOverlay(ctx, offX, offY, startC, endC, startR, endR, cellPx);

      // Highlight Planet Core (proportional circular 25-blk diameter!) & Teleports ONLY where visible / discovered
      const discSet = new Set(Array.isArray(this.state.discoveredTeleports) ? this.state.discoveredTeleports : []);
      const coreR = EARTH_CORE_RADIUS || 12;
      if (CORE_CENTER.row + coreR >= startR && CORE_CENTER.row - coreR <= endR && centerCol + coreR >= startC && centerCol - coreR <= endC) {
        for (let dr = -coreR; dr <= coreR; dr++) {
          for (let dc = -coreR; dc <= coreR; dc++) {
            const rr = CORE_CENTER.row + dr;
            const cc = centerCol + dc;
            if (rr < startR || rr > endR || cc < startC || cc > endC) continue;
            if (!this.world.isExplored(cc, rr) || this.world.getType(cc, rr) !== TILE.CORE) continue;
            const sub = this.world.getSub(cc, rr);
            ctx.fillStyle = sub === 3 ? "#ff001e" : sub === 2 ? "#ff5e00" : "#ffff00";
            ctx.fillRect(offX + (cc - startC) * cellPx, offY + (rr - startR) * cellPx, Math.ceil(cellPx), Math.ceil(cellPx));
          }
        }
      }
      for (let i = 0; i < this.world.teleports.length; i++) {
        const tp = this.world.teleports[i];
        if (!discSet.has(tp.id) && !this.world.isExplored(tp.col, tp.row)) continue;
        if (tp.row >= startR && tp.row <= endR && tp.col >= startC && tp.col <= endC) {
          const tx = offX + (tp.col - startC) * cellPx;
          const ty = offY + (tp.row - startR) * cellPx;
          ctx.fillStyle = "#e879f9";
          ctx.fillRect(tx - 1, ty - 1, cellPx + 2, cellPx + 2);
        }
      }

      // Smooth continuous player marker (zero tile-snap shake!)
      const pXCenter = gridX + (this.player.x / TILE_SIZE - camTileX) * cellPx;
      const pYCenter = gridY + ((this.player.y - TILE_SIZE * 0.5) / TILE_SIZE - camTileY) * cellPx;
      const px = Math.max(gridX + 2, Math.min(gridX + gridW - 2, pXCenter));
      const py = Math.max(gridY + 2, Math.min(gridY + gridH - 2, pYCenter));
      const pSize = Math.max(4, Math.min(7, cellPx + 2));
      const pHalf = Math.floor(pSize * 0.5);
      ctx.fillStyle = "#090a0f";
      ctx.fillRect(Math.round(px) - pHalf - 1, Math.round(py) - pHalf - 1, pSize + 2, pSize + 2);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(Math.round(px) - pHalf, Math.round(py) - pHalf, pSize, pSize);

      if (this.coopPlayers && this.coopPlayers.size > 0) {
        for (const pt of this.coopPlayers.values()) {
          if (!pt || !pt.online || pt.bodyId !== "earth") continue;
          const px2 = gridX + ((pt.renderX || (pt.col + 0.5) * TILE_SIZE) / TILE_SIZE - camTileX) * cellPx;
          const py2 = gridY + (((pt.renderY || (pt.row + 0.5) * TILE_SIZE) - TILE_SIZE * 0.5) / TILE_SIZE - camTileY) * cellPx;
          if (px2 >= gridX && px2 <= gridX + gridW && py2 >= gridY && py2 <= gridY + gridH) {
            ctx.fillStyle = "#090a0f";
            ctx.fillRect(Math.round(px2) - pHalf - 1, Math.round(py2) - pHalf - 1, pSize + 2, pSize + 2);
            ctx.fillStyle = "#22d3ee";
            ctx.fillRect(Math.round(px2) - pHalf, Math.round(py2) - pHalf, pSize, pSize);
          }
        }
      }
      ctx.restore();

      this.drawMapClosestTeleportRay(ctx, gridX, gridY, gridW, gridH, startC, startR, cellPx, cellPx, px, py);

      ctx.font = 'bold 10px "Courier New", monospace';
      ctx.fillStyle = "#7dd3fc";
      ctx.textAlign = "left";
      ctx.fillText("MAP · SCR", mx + 6, my + 13);

      ctx.fillStyle = "#94a3b8";
      ctx.textAlign = "right";
      ctx.fillText(`${this.getDepthMeters()}m`, mx + mw - 6, my + 13);

      // Item #31: Move [Z] zoom hint into bottom footer on both small & medium minimaps!
      if (showFooter) {
        ctx.font = 'bold 9px "Courier New", monospace';
        ctx.textAlign = "center";
        ctx.fillStyle = "#fde047";
        const zFoot = maxZoomLv > 0 ? (pad > 0 ? `[Z] +${pad} · ` : "[Z] ZOOM · ") : "";
        ctx.fillText(
          isMedium ? `${zFoot}[F] FULL MAP · [M] HIDE` : (pad > 0 ? `[Z] ZOOM +${pad}` : "[Z] ZOOM"),
          mx + mw * 0.5,
          my + mh - 5
        );
      }
      ctx.restore();
    }

    drawMiniMinerIcon(ctx, px, py, size) {
      const rx = Math.round(px);
      const ry = Math.round(py);
      if (size <= 4) {
        // High-contrast tiny pixel marker (at least 1-3px core visible even from deep space!)
        const s = Math.max(3, Math.round(size));
        const h = Math.floor(s * 0.5);
        ctx.fillStyle = "#090a0f";
        ctx.fillRect(rx - h - 1, ry - h - 1, s + 2, s + 2);
        ctx.fillStyle = "#00e5a0";
        ctx.fillRect(rx - h, ry - h, s, s);
        return;
      }
      const u = this.state.upgrades;
      const hullFam = this.getFamilyDef("hull", u.hull);
      const drillFam = this.getFamilyDef("drill", u.drill);
      const fuelFam = this.getFamilyDef("fuel", u.fuel);
      const engineFam = this.getFamilyDef("engine", u.engine);
      const p = Math.max(1, Math.floor(size / 6));
      const w = p * 7;
      const h = p * 7;
      const ox = rx - Math.floor(w * 0.5);
      const oy = ry - Math.floor(h * 0.5);
      ctx.fillStyle = "#090a0f";
      ctx.fillRect(ox - p, oy - p, w + p * 2, h + p * 2);
      // Treads
      ctx.fillStyle = (u.engine || 0) === 0 ? "#94a3b8" : engineFam.color;
      ctx.fillRect(ox, oy + p * 5, p * 6, p * 2);
      // Fuel tank back
      ctx.fillStyle = (u.fuel || 0) === 0 ? "#ea580c" : fuelFam.color;
      ctx.fillRect(ox, oy + p * 1, p * 1, p * 4);
      // Armored cab body + cockpit window
      ctx.fillStyle = (u.hull || 0) === 0 ? "#f59e0b" : hullFam.color;
      ctx.fillRect(ox + p * 1, oy + p * 1, p * 4, p * 4);
      ctx.fillStyle = (u.hull || 0) === 0 ? "#38bdf8" : hullFam.windowColor;
      ctx.fillRect(ox + p * 3, oy + p * 2, p * 2, p * 2);
      // Drill cone right
      ctx.fillStyle = (u.drill || 0) === 0 ? "#e2e8f0" : drillFam.color;
      ctx.fillRect(ox + p * 5, oy + p * 2, p * 2, p * 2);
    }

    getSparseChunkCache(body) {
      if (!(this._chunkListCache instanceof Map)) this._chunkListCache = new Map();
      const cacheVer = `${this._spaceExploreVersion}|${this._spaceEditsVersion}`;
      const existing = this._chunkListCache.get(body.id);
      if (existing && existing.version === cacheVer) {
        this._chunkListCache.delete(body.id);
        this._chunkListCache.set(body.id, existing);
        return existing.entries;
      }
      if (this._chunkListCache.size >= 8) {
        const oldestKey = this._chunkListCache.keys().next().value;
        if (oldestKey !== undefined) this._chunkListCache.delete(oldestKey);
      }
      const chunks = this.state.exploredChunks && this.state.exploredChunks[body.id];
      const entries = [];
      if (chunks) {
        const cxB = body.id === "earth" ? Space.EARTH_CX : 0;
        const cyB = body.id === "earth" ? Space.EARTH_CY : 0;
        const solidR = body.id === "earth" ? Space.EARTH_SOLID_R : body.collisionRadius;
        const keys = Object.keys(chunks);
        for (let k = 0; k < keys.length; k++) {
          const key = keys[k];
          const pair = chunks[key];
          if (!pair) continue;
          const lo = pair[0] >>> 0;
          const hi = pair[1] >>> 0;
          if (!lo && !hi) continue;
          const comma = key.indexOf(",");
          const chC = parseInt(key.slice(0, comma), 10);
          const chR = parseInt(key.slice(comma + 1), 10);
          const colors = new Uint8Array(64 * 4);
          const prios = new Uint8Array(64);
          const ores = [];
          const baseC = chC << 3;
          const baseR = chR << 3;
          for (let bit = 0; bit < 64; bit++) {
            const set = bit < 32 ? ((lo & ((1 << bit) >>> 0)) !== 0) : ((hi & ((1 << (bit - 32)) >>> 0)) !== 0);
            if (!set) continue;
            const c = baseC + (bit & 7);
            const r = baseR + (bit >> 3);
            if (body.id === "earth" && this.isEarthCoreStrip(c, r)) continue;
            const dist = Math.hypot(c - cxB, r - cyB);
            if (dist > solidR) continue;
            const t = this.getActiveTile(c, r, body.id);
            let rr = 48, gg = 56, bb = 72, pv = 1;
            if (t.type === TILE.EMPTY) {
              rr = 16; gg = 24; bb = 43; pv = 2;
            } else if (t.type === TILE.TELEPORT) {
              rr = 232; gg = 121; bb = 249; pv = 5;
            } else if (t.type === TILE.CORE) {
              if (t.sub === 3) { rr = 255; gg = 0; bb = 34; }
              else if (t.sub === 2) { rr = 255; gg = 115; bb = 0; }
              else { rr = 253; gg = 224; bb = 71; }
              pv = 5;
            } else if (t.type === TILE.LAVA || t.type === TILE.GAS) {
              rr = 220; gg = 38; bb = 38; pv = 3;
            } else if (t.type === TILE.RELIC) {
              rr = 253; gg = 224; bb = 71; pv = 4;
              ores.push({ c, r, col: "#f97316", isNat: true });
            } else if (t.type === TILE.MINERAL) {
              const m = Space.getAnyMineralByIndex(t.sub);
              const rgb = t.sub <= 20 ? MINERAL_RGB[t.sub] : null;
              if (rgb) { rr = rgb[0]; gg = rgb[1]; bb = rgb[2]; }
              else { rr = 250; gg = 204; bb = 21; }
              pv = 4;
              ores.push({ c, r, col: m?.shineColor || "#ffffff", isNat: Space.isNativeMineralForBody(body, t.sub) });
            } else if (t.type === TILE.BOULDER) {
              rr = 100; gg = 116; bb = 139; pv = 3;
            } else if (t.type === TILE.CONCRETE) {
              rr = 148; gg = 163; bb = 184; pv = 3;
            } else if (body.id === "earth") {
              const sRgb = STRATUM_MAP_RGB[this.getEarthStratumIdx(c, r)] || [75, 56, 42];
              rr = sRgb[0]; gg = sRgb[1]; bb = sRgb[2]; pv = 1;
            } else {
              const dPct = Math.max(0, Math.min(1, (body.radius - dist) / Math.max(1, body.radius)));
              const hex = Space.getBodyLayerInfo(body, dPct, this.world.seed).color.replace("#", "");
              const n = parseInt(hex, 16) || 0x475569;
              rr = (n >> 16) & 255; gg = (n >> 8) & 255; bb = n & 255; pv = 1;
            }
            const o = bit * 4;
            colors[o] = rr; colors[o + 1] = gg; colors[o + 2] = bb; colors[o + 3] = 255;
            prios[bit] = pv;
          }
          entries.push({ chC, chR, baseC, baseR, lo, hi, colors, prios, ores });
        }
      }
      this._chunkListCache.set(body.id, { version: cacheVer, entries });
      return entries;
    }

    // Item #8: Cached 360x360 whole-body overview canvas for smooth 60 FPS zoom-outs on heavily explored/unhidden bodies!
    getOrBuildBodyOverview(body) {
      if (!(this._bodyOverviewCache instanceof Map)) this._bodyOverviewCache = new Map();
      const cacheKey = `${body.id}|${this.world.seed}|${this._spaceExploreVersion > 0 ? 1 : 0}`;
      const hit = this._bodyOverviewCache.get(body.id);
      if (hit && hit.key === cacheKey) return hit;
      if (this._bodyOverviewCache.size >= 6) {
        const oldest = this._bodyOverviewCache.keys().next().value;
        if (oldest !== undefined) this._bodyOverviewCache.delete(oldest);
      }
      const SZ = 480;
      const cvs = document.createElement("canvas");
      cvs.width = SZ;
      cvs.height = SZ;
      const oCtx = cvs.getContext("2d");
      const img = oCtx.createImageData(SZ, SZ);
      const data = img.data;
      const half = SZ * 0.5;
      const cxB = body.id === "earth" ? Space.EARTH_CX : 0;
      const cyB = body.id === "earth" ? Space.EARTH_CY : 0;
      const solidR = body.id === "earth" ? Space.EARTH_SOLID_R : body.collisionRadius;
      const scale = solidR / (half - 1);
      const mantleHex = (body.mantleColor || "#334155").replace("#", "");
      const crustHex = (body.crustColor || "#64748b").replace("#", "");
      const mN = parseInt(mantleHex, 16) || 0x334155;
      const cN = parseInt(crustHex, 16) || 0x64748b;
      const mRgb = [(mN >> 16) & 255, (mN >> 8) & 255, mN & 255];
      const cRgb = [(cN >> 16) & 255, (cN >> 8) & 255, cN & 255];
      const coreR = Space.getBodyCoreRadius(body);
      const ores = [];
      const oreStep = body.id === "earth" ? 6 : 4;

      for (let py = 0; py < SZ; py++) {
        const r = Math.floor(cyB + (py - half) * scale);
        for (let px = 0; px < SZ; px++) {
          const c = Math.floor(cxB + (px - half) * scale);
          const dist = Math.hypot(c - cxB, r - cyB);
          if (dist > solidR) continue;
          const out = (py * SZ + px) * 4;
          let rr = 48, gg = 56, bb = 72;
          if (dist <= coreR + 0.25) {
            const cSub = Space.getCoreLayerSub(c - cxB, r - cyB, coreR);
            if (cSub === 3) { rr = 255; gg = 0; bb = 34; }
            else if (cSub === 2) { rr = 255; gg = 115; bb = 0; }
            else { rr = 253; gg = 224; bb = 71; }
          } else if (body.id === "earth") {
            const sRgb = STRATUM_MAP_RGB[this.getEarthStratumIdx(c, r)] || [75, 56, 42];
            rr = sRgb[0]; gg = sRgb[1]; bb = sRgb[2];
            if (solidR - dist < scale * 1.4) { rr = 34; gg = 197; bb = 94; }
          } else {
            // Item #21: EXACT real zoomed-in layer palette (ZERO fake outer/core blending!)
            const dPct = Math.max(0, Math.min(1, (body.radius - dist) / Math.max(1, body.radius)));
            const li = Space.getBodyLayerInfo(body, dPct, this.world.seed);
            const n = parseInt(li.color.replace("#", ""), 16) || 0x475569;
            rr = (n >> 16) & 255; gg = (n >> 8) & 255; bb = n & 255;
          }
          // Item #35: Deterministic hash-stratified all-layer ore sampling (cap 1400)
          if (ores.length < 1400 && (px % oreStep === 0) && (py % oreStep === 0) && dist < solidR - scale * 2) {
            const t = this.getActiveTile(c, r, body.id);
            if (t.type === TILE.MINERAL) {
              const m = Space.getAnyMineralByIndex(t.sub);
              const rgb = t.sub <= 20 ? MINERAL_RGB[t.sub] : null;
              if (rgb) { rr = rgb[0]; gg = rgb[1]; bb = rgb[2]; }
              else if (m && m.color) { const hn = parseInt(String(m.color).replace("#", ""), 16) || 0xfacc15; rr = (hn >> 16) & 255; gg = (hn >> 8) & 255; bb = hn & 255; }
              ores.push({ fx: px / SZ, fy: py / SZ, col: m?.shineColor || "#ffffff", isNat: Space.isNativeMineralForBody(body, t.sub) });
            }
          }
          data[out] = rr; data[out + 1] = gg; data[out + 2] = bb; data[out + 3] = 255;
        }
      }
      oCtx.putImageData(img, 0, 0);
      const entry = { key: cacheKey, canvas: cvs, ores };
      this._bodyOverviewCache.set(body.id, entry);
      return entry;
    }

    renderSparseDiscoveredBodyMap(ctx, body, bodyRx, bodyRy, zoom, frameX, frameY, frameW, frameH, midX, midY, detailAlpha) {
      const cxB = body.id === "earth" ? Space.EARTH_CX : 0;
      const cyB = body.id === "earth" ? Space.EARTH_CY : 0;
      const solidR = body.id === "earth" ? Space.EARTH_SOLID_R : body.collisionRadius;
      const pr = solidR * zoom;

      const entries = IS_UNLOCK_ALL_TEST ? [] : this.getSparseChunkCache(body);
      const exploredFrac = IS_UNLOCK_ALL_TEST ? 1.0 : Math.min(1, (entries.length * 64) / Math.max(1, Math.PI * solidR * solidR));

      // Item #10: Whole-body 480x480 overview ONLY when whole planet fits near/within screen!
      // For huge close-ups (e.g., Sun @ 0.39 px/blk where pr*2 >> screen), use crisp viewport-local analytical layers + macro-cell veins!
      const useOverview = exploredFrac >= 0.14 && pr * 2 <= Math.max(760, frameW * 0.95);
      this._lastFullMapRenderMode = useOverview ? "overview" : (IS_UNLOCK_ALL_TEST || exploredFrac >= 0.14 ? "analytical" : "sparse");
      if (useOverview) {
        const ov = this.getOrBuildBodyOverview(body);
        ctx.save();
        ctx.globalAlpha = detailAlpha;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(ov.canvas, bodyRx - pr, bodyRy - pr, pr * 2, pr * 2);

        // Live tunnel edits on top of cached overview
        const edits = this.state.spaceEdits && this.state.spaceEdits[body.id];
        if (edits) {
          const eKeys = Object.keys(edits);
          ctx.fillStyle = "#10182b";
          const esz = Math.max(1, Math.ceil(zoom));
          const cCenter = (this.fullMapCenterUX - body.sx) + cxB;
          const rCenter = (this.fullMapCenterUY - body.sy) + cyB;
          for (let i = 0; i < Math.min(eKeys.length, 600); i++) {
            const ek = eKeys[i];
            if (edits[ek]?.type !== TILE.EMPTY) continue;
            const cm = ek.indexOf(",");
            const ec = parseInt(ek.slice(0, cm), 10);
            const er = parseInt(ek.slice(cm + 1), 10);
            ctx.fillRect(midX + (ec - cCenter) * zoom, midY + (er - rCenter) * zoom, esz, esz);
          }
        }
        // Flickering overview ores (~18% crisp white-flash duty cycle!)
        const ox = bodyRx - pr;
        const oy = bodyRy - pr;
        const dia = pr * 2;
        for (let i = 0; i < ov.ores.length; i++) {
          const o = ov.ores[i];
          const hit = o.isNat
            ? Math.sin(this.time * 6.5 + i * 1.37) > 0.84
            : Math.sin(this.time * 1.6 + i * 1.37) > 0.86;
          if (hit) {
            ctx.fillStyle = o.col;
            ctx.fillRect(Math.floor(ox + o.fx * dia), Math.floor(oy + o.fy * dia), 2, 2);
          }
        }
        ctx.beginPath();
        ctx.arc(bodyRx, bodyRy, Math.max(2, pr), 0, Math.PI * 2);
        ctx.strokeStyle = body.id === "earth" ? "rgba(34, 197, 94, 0.55)" : "rgba(148, 163, 184, 0.48)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
        return;
      }

      // 1. Dark unexplored body silhouette (zero internal layer spoilers!)
      ctx.save();
      ctx.globalAlpha = detailAlpha;
      ctx.beginPath();
      ctx.arc(bodyRx, bodyRy, Math.max(2, pr), 0, Math.PI * 2);
      ctx.fillStyle = "#060a14";
      ctx.fill();
      ctx.strokeStyle = body.id === "earth" ? "rgba(34, 197, 94, 0.50)" : "rgba(148, 163, 184, 0.48)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      const bufW = Math.max(1, Math.ceil(frameW));
      const bufH = Math.max(1, Math.ceil(frameH - 24));
      const cCenter = (this.fullMapCenterUX - body.sx) + cxB;
      const rCenter = (this.fullMapCenterUY - body.sy) + cyB;
      const startC = Math.floor(cCenter - ((midX - frameX) / zoom)) - 1;
      const endC = Math.ceil(cCenter + ((frameX + bufW - midX) / zoom)) + 1;
      const startR = Math.floor(rCenter - ((midY - frameY) / zoom)) - 1;
      const endR = Math.ceil(rCenter + ((frameY + bufH - midY) / zoom)) + 1;

      const sKey = `${body.id}|${Math.round(this.fullMapCenterUX * 2)}|${Math.round(this.fullMapCenterUY * 2)}|${zoom.toFixed(3)}|${bufW}|${bufH}|${this.world.version}|${this._spaceExploreVersion}|${this._spaceEditsVersion}`;
      if (this._sparseMapKey !== sKey || !this._sparseMapCanvas) {
        if (!this._sparseMapCanvas) {
          this._sparseMapCanvas = document.createElement("canvas");
          this._sparseMapCtx = this._sparseMapCanvas.getContext("2d");
        }
        if (this._sparseMapCanvas.width !== bufW || this._sparseMapCanvas.height !== bufH || !this._sparseMapPrio) {
          this._sparseMapCanvas.width = bufW;
          this._sparseMapCanvas.height = bufH;
          this._sparseMapImg = this._sparseMapCtx.createImageData(bufW, bufH);
          this._sparseMapPrio = new Uint8Array(bufW * bufH);
        }
        const data = this._sparseMapImg.data;
        const prio = this._sparseMapPrio;
        data.fill(0);
        prio.fill(0);
        const ores = [];
        const sz = zoom >= 1.0 ? Math.ceil(zoom) : zoom < 0.2 ? 2 : 1;
        const oxBase = midX - frameX;
        const oyBase = midY - frameY;

        const stampPixel = (c, r, rr, gg, bb, pVal, oreCol, isNat = true) => {
          const sx0 = Math.floor(oxBase + (c - cCenter) * zoom);
          const sy0 = Math.floor(oyBase + (r - rCenter) * zoom);
          if (sx0 + sz <= 0 || sx0 >= bufW || sy0 + sz <= 0 || sy0 >= bufH) return;
          const x0 = sx0 < 0 ? 0 : sx0;
          const x1 = sx0 + sz > bufW ? bufW : sx0 + sz;
          const y0 = sy0 < 0 ? 0 : sy0;
          const y1 = sy0 + sz > bufH ? bufH : sy0 + sz;
          for (let py = y0; py < y1; py++) {
            const pRow = py * bufW;
            for (let px = x0; px < x1; px++) {
              const pi = pRow + px;
              if (pVal >= prio[pi]) {
                prio[pi] = pVal;
                const di = pi * 4;
                data[di] = rr;
                data[di + 1] = gg;
                data[di + 2] = bb;
                data[di + 3] = 255;
              }
            }
          }
          if (oreCol && ores.length < 700) ores.push({ c, r, col: oreCol, isNat });
        };

        // Pass A: Earth core strip (skipped under IS_UNLOCK_ALL_TEST so Pass B samples Earth uniformly with zero seam!)
        if (body.id === "earth" && !IS_UNLOCK_ALL_TEST) {
          const ec0 = Math.max(0, startC);
          const ec1 = Math.min(GRID_COLS - 1, endC);
          const er0 = Math.max(0, startR);
          const er1 = Math.min(GRID_ROWS - 1, endR);
          const tileType = this.world.tileType;
          const tileSub = this.world.tileSub;
          for (let r = er0; r <= er1; r++) {
            const rowOff = r * GRID_COLS;
            for (let c = ec0; c <= ec1; c++) {
              if (!this.world.isExplored(c, r)) continue;
              const idx = rowOff + c;
              const t = tileType[idx];
              const sub = tileSub[idx];
              if (t === TILE.EMPTY) {
                stampPixel(c, r, 16, 24, 43, 2, null);
              } else if (t === TILE.TELEPORT) {
                stampPixel(c, r, 232, 121, 249, 5, null);
              } else if (t === TILE.CORE) {
                if (sub === 3) stampPixel(c, r, 255, 0, 34, 5, null);
                else if (sub === 2) stampPixel(c, r, 255, 115, 0, 5, null);
                else stampPixel(c, r, 253, 224, 71, 5, null);
              } else if (t === TILE.LAVA || t === TILE.GAS) {
                stampPixel(c, r, 220, 38, 38, 3, null);
              } else if (t === TILE.RELIC) {
                stampPixel(c, r, 253, 224, 71, 4, "#f97316", true);
              } else if (t === TILE.MINERAL) {
                const m = Space.getAnyMineralByIndex(sub);
                const rgb = sub <= 20 ? MINERAL_RGB[sub] : null;
                stampPixel(c, r, rgb ? rgb[0] : 250, rgb ? rgb[1] : 204, rgb ? rgb[2] : 21, 4, m?.shineColor || "#ffffff", true);
              } else if (t === TILE.BOULDER) {
                stampPixel(c, r, 100, 116, 139, 3, null);
              } else if (t === TILE.CONCRETE) {
                stampPixel(c, r, 148, 163, 184, 3, null);
              } else {
                const sRgb = STRATUM_MAP_RGB[this.getEarthStratumIdx(c, r)] || [75, 56, 42];
                stampPixel(c, r, sRgb[0], sRgb[1], sRgb[2], 1, null);
              }
            }
          }
        }

        // Pass B: Sparse explored chunks OR steady drag-stable crisp layers + stratified macro-cell veins!
        if (IS_UNLOCK_ALL_TEST || exploredFrac >= 0.14) {
          // Item #20: Remove isMoving dynamic downgrade so dragging NEVER causes ores/resolution to pop or flicker!
          const pxStep = 1;
          const bodyRad = Math.max(1, body.radius);
          const layerLut = body.id !== "earth" ? Space.getBodyLayerColorLut(body, this.world.seed) : null;
          const isEarth = body.id === "earth";
          const isSun = body.id === "sun";
          const seed = this.world.seed || 1337;
          const oreMult = this.getOreFreqMultiplier();
          const showDetailedTiles = zoom >= 1.5;

          if (showDetailedTiles) {
            const dStep = Math.max(1, Math.ceil(Math.sqrt((bufW * bufH) / 52000)));
            // Item #35: Deterministic hash-stratified all-layer ore sampling (cap 1400)
            const spOreMod = Math.max(1, Math.ceil((((bufW / dStep) * (bufH / dStep)) * 0.14) / 1400));
            for (let py = 0; py < bufH; py += dStep) {
              const r = Math.floor(rCenter + (py - oyBase) / zoom);
              for (let px = 0; px < bufW; px += dStep) {
                const c = Math.floor(cCenter + (px - oxBase) / zoom);
                const dist = Math.hypot(c - cxB, r - cyB);
                if (dist > solidR) continue;
                const t = this.getActiveTile(c, r, body.id);
                let rr = 48, gg = 56, bb = 72;
                if (t.type === TILE.EMPTY) { rr = isSun ? 124 : 16; gg = isSun ? 45 : 24; bb = isSun ? 18 : 43; }
                else if (t.type === TILE.TELEPORT) { rr = 232; gg = 121; bb = 249; }
                else if (t.type === TILE.CORE) {
                  if (t.sub === 3) { rr = 255; gg = 0; bb = 34; }
                  else if (t.sub === 2) { rr = 255; gg = 115; bb = 0; }
                  else { rr = 253; gg = 224; bb = 71; }
                } else if (t.type === TILE.LAVA || t.type === TILE.GAS) { rr = 220; gg = 38; bb = 38; }
                else if (t.type === TILE.RELIC) {
                  rr = 253; gg = 224; bb = 71;
                  if (ores.length < 1400) ores.push({ c, r, col: "#f97316", isNat: true });
                } else if (t.type === TILE.MINERAL) {
                  const m = Space.getAnyMineralByIndex(t.sub);
                  const rgb = t.sub <= 20 ? MINERAL_RGB[t.sub] : null;
                  if (rgb) { rr = rgb[0]; gg = rgb[1]; bb = rgb[2]; }
                  else if (m && m.color) { const n = parseInt(String(m.color).replace("#", ""), 16) || 0xfacc15; rr = (n >> 16) & 255; gg = (n >> 8) & 255; bb = n & 255; }
                  else { rr = 250; gg = 204; bb = 21; }
                  if (ores.length < 1400 && (Space.coordHash(seed, body.idx || 0, c, r) % spOreMod === 0)) {
                    ores.push({ c, r, col: m?.shineColor || "#ffffff", isNat: Space.isNativeMineralForBody(body, t.sub) });
                  }
                } else if (t.type === TILE.BOULDER) { rr = 100; gg = 116; bb = 139; }
                else if (t.type === TILE.CONCRETE) { rr = 148; gg = 163; bb = 184; }
                else if (isEarth) {
                  const sRgb = STRATUM_MAP_RGB[this.getEarthStratumIdx(c, r)] || [75, 56, 42];
                  rr = sRgb[0]; gg = sRgb[1]; bb = sRgb[2];
                } else if (layerLut) {
                  const dPct = Math.max(0, Math.min(1, (bodyRad - dist) / bodyRad));
                  const li = Math.min(1023, Math.max(0, (dPct * 1023) | 0)) * 3;
                  rr = layerLut[li]; gg = layerLut[li + 1]; bb = layerLut[li + 2];
                }
                const pyMax = Math.min(bufH, py + dStep);
                const pxMax = Math.min(bufW, px + dStep);
                for (let yy = py; yy < pyMax; yy++) {
                  const pRow = yy * bufW;
                  for (let xx = px; xx < pxMax; xx++) {
                    const di = (pRow + xx) * 4;
                    data[di] = rr; data[di + 1] = gg; data[di + 2] = bb; data[di + 3] = 255;
                  }
                }
              }
            }
          } else {
            // Crisp 1px analytical concentric radial strata + visible macro-cell ore veins (Sun @ 0.39 px/blk @ 60 FPS!)
            const solidR2 = solidR * solidR;
            const invZoom = 1 / zoom;
            const rimThick = 1.5 / Math.max(0.15, zoom);
            const wColsEarth = this.getWorldCols();
            const rFloor = Math.floor(rCenter - oyBase * invZoom);
            const earthStripOpen = isEarth && rFloor < GRID_ROWS;
            const data32 = new Uint32Array(data.buffer);
            const emptyColU32 = 0xff2b1810; // rgb(16,24,43) LE
            const rimColU32 = 0xff5ec522;   // rgb(34,197,94) LE
            const earthRowU32 = isEarth ? new Uint32Array(1000) : null;
            if (earthRowU32) {
              for (let er = 0; er < 1000; er++) {
                const sRgb = STRATUM_MAP_RGB[getStratumIndexForEffRow(er)] || [75, 56, 42];
                earthRowU32[er] = 0xff000000 | (sRgb[2] << 16) | (sRgb[1] << 8) | sRgb[0];
              }
            }
            const lutU32 = !isEarth && layerLut ? new Uint32Array(1024) : null;
            if (lutU32) {
              for (let i = 0; i < 1024; i++) {
                const li = i * 3;
                lutU32[i] = 0xff000000 | (layerLut[li + 2] << 16) | (layerLut[li + 1] << 8) | layerLut[li];
              }
            }
            const fallbackU32 = 0xff483830;
            const wTileType = isEarth && this.world ? this.world.tileType : null;
            const wColsGrid = wColsEarth;
            const dcStart = cCenter - oxBase * invZoom - cxB;
            for (let py = 0; py < bufH; py++) {
              const r = rCenter + (py - oyBase) * invZoom;
              const dr = r - cyB;
              const dr2 = dr * dr;
              const pRow = py * bufW;
              const rInt = earthStripOpen ? Math.floor(r) : -1;
              const checkStripRow = earthStripOpen && rInt >= 0 && rInt < GRID_ROWS;
              const stripRowOff = checkStripRow ? rInt * wColsGrid : 0;
              for (let px = 0; px < bufW; px++) {
                const dc = dcStart + px * invZoom;
                const d2 = dc * dc + dr2;
                if (d2 > solidR2) continue;
                const dist = Math.sqrt(d2);
                if (isEarth) {
                  const rimD = solidR - dist;
                  let col = rimD < rimThick ? rimColU32 : earthRowU32[rimD <= 0 ? 0 : rimD >= 999 ? 999 : (rimD | 0)];
                  if (checkStripRow) {
                    const cInt = Math.floor(dc + cxB);
                    if (cInt >= 0 && cInt < wColsGrid && wTileType[stripRowOff + cInt] === TILE.EMPTY) {
                      col = emptyColU32;
                    }
                  }
                  data32[pRow + px] = col;
                } else if (lutU32) {
                  const dPct = (bodyRad - dist) / bodyRad;
                  const li = dPct <= 0 ? 0 : dPct >= 1 ? 1023 : ((dPct * 1023) | 0);
                  data32[pRow + px] = lutU32[li];
                } else {
                  data32[pRow + px] = fallbackU32;
                }
              }
            }

            // Stamp visible macro-cell ore veins (O(visible macro cells), <0.4ms!)
            if (!isEarth && zoom >= 0.08 && Space.evalMacroVein) {
              const mins = body.minerals && body.minerals.length ? body.minerals : [21];
              const imported = Space.getImportedMineralsForBody(body);
              const macro = body.radius < 120 ? 10 : 18;
              const densityMult = body.id === "moon" ? 1.4 : 1.0;
              const mcMin = Math.floor(startC / macro) - 1;
              const mcMax = Math.floor(endC / macro) + 1;
              const mrMin = Math.floor(startR / macro) - 1;
              const mrMax = Math.floor(endR / macro) + 1;
              const maxMacroCells = 2800;
              const mCols = Math.max(1, mcMax - mcMin + 1);
              const mRows = Math.max(1, mrMax - mrMin + 1);
              const mStep = Math.max(1, Math.ceil(Math.sqrt((mCols * mRows) / maxMacroCells)));
              const vOreMod = Math.max(1, Math.ceil((((mCols / mStep) * (mRows / mStep)) * 0.25) / 1400));
              const vSz = Math.max(2, Math.ceil(zoom * 2.5));
              for (let mc = mcMin; mc <= mcMax; mc += mStep) {
                for (let mr = mrMin; mr <= mrMax; mr += mStep) {
                  const vein = Space.evalMacroVein(body, mc, mr, macro, mins, imported, densityMult, seed, oreMult);
                  if (!vein) continue;
                  const sx = Math.floor(oxBase + (vein.vc - cCenter) * zoom);
                  const sy = Math.floor(oyBase + (vein.vr - rCenter) * zoom);
                  if (sx + vSz < 0 || sx >= bufW || sy + vSz < 0 || sy >= bufH) continue;
                  const m = Space.getAnyMineralByIndex(vein.mineralIdx);
                  const n = m && m.color ? (parseInt(String(m.color).replace("#", ""), 16) || 0xfacc15) : 0xfacc15;
                  const rr = (n >> 16) & 255, gg = (n >> 8) & 255, bb = n & 255;
                  const radPx = Math.max(1, Math.min(4, Math.ceil(vein.veinR * zoom)));
                  for (let yy = Math.max(0, sy - radPx); yy < Math.min(bufH, sy + radPx + 1); yy++) {
                    const pRow = yy * bufW;
                    for (let xx = Math.max(0, sx - radPx); xx < Math.min(bufW, sx + radPx + 1); xx++) {
                      const di = (pRow + xx) * 4;
                      data[di] = rr; data[di + 1] = gg; data[di + 2] = bb; data[di + 3] = 255;
                    }
                  }
                  if (ores.length < 1400 && (Space.coordHash(seed, body.idx || 0, mc, mr) % vOreMod === 0)) {
                    ores.push({ c: vein.vc, r: vein.vr, col: m?.shineColor || "#ffffff", isNat: Space.isNativeMineralForBody(body, vein.mineralIdx) });
                  }
                }
              }
            } else if (isEarth && zoom >= 0.08) {
              // Item #35: Deterministic world-aligned ore sampling across ALL Earth strata & depths on analytical zoom
              const spanC = Math.max(1, endC - startC + 1);
              const spanR = Math.max(1, endR - startR + 1);
              const eStep = Math.max(2, Math.ceil(Math.sqrt((spanC * spanR) / 6500)));
              const eOreMod = Math.max(1, Math.ceil((((spanC / eStep) * (spanR / eStep)) * 0.16) / 1400));
              const eStartC = Math.floor(startC / eStep) * eStep;
              const eStartR = Math.floor(startR / eStep) * eStep;
              const eSz = Math.max(1, Math.min(2, Math.ceil(zoom * 1.5)));
              const eMaxR2 = (solidR - 1) * (solidR - 1);
              for (let r = eStartR; r <= endR; r += eStep) {
                const dr = r - cyB;
                const dr2 = dr * dr;
                const sy = Math.floor(oyBase + (r - rCenter) * zoom);
                if (sy + eSz < 0 || sy >= bufH) continue;
                for (let c = eStartC; c <= endC; c += eStep) {
                  const dc = c - cxB;
                  if (dc * dc + dr2 > eMaxR2) continue;
                  const sx = Math.floor(oxBase + (c - cCenter) * zoom);
                  if (sx + eSz < 0 || sx >= bufW) continue;
                  const t = this.getActiveTile(c, r, "earth");
                  if (t.type !== TILE.MINERAL) continue;
                  const m = Space.getAnyMineralByIndex(t.sub);
                  const rgb = t.sub <= 20 ? MINERAL_RGB[t.sub] : null;
                  let rr = 250, gg = 204, bb = 21;
                  if (rgb) { rr = rgb[0]; gg = rgb[1]; bb = rgb[2]; }
                  else if (m && m.color) { const hn = parseInt(String(m.color).replace("#", ""), 16) || 0xfacc15; rr = (hn >> 16) & 255; gg = (hn >> 8) & 255; bb = hn & 255; }
                  for (let yy = Math.max(0, sy); yy < Math.min(bufH, sy + eSz); yy++) {
                    const pRow = yy * bufW;
                    for (let xx = Math.max(0, sx); xx < Math.min(bufW, sx + eSz); xx++) {
                      const di = (pRow + xx) * 4;
                      data[di] = rr; data[di + 1] = gg; data[di + 2] = bb; data[di + 3] = 255;
                    }
                  }
                  if (ores.length < 1400 && (Space.coordHash(seed, 0, c, r) % eOreMod === 0)) {
                    ores.push({ c, r, col: m?.shineColor || "#ffffff", isNat: true });
                  }
                }
              }
            }

            // Live edits (dug tunnels) & 5x5 core overlay
            const edits = this.state.spaceEdits && this.state.spaceEdits[body.id];
            if (edits) {
              const eKeys = Object.keys(edits);
              const eSz = Math.max(1, Math.ceil(zoom));
              for (let i = 0; i < Math.min(eKeys.length, 4000); i++) {
                const ek = eKeys[i];
                if (edits[ek]?.type !== TILE.EMPTY) continue;
                const cm = ek.indexOf(",");
                const ec = parseInt(ek.slice(0, cm), 10);
                const er = parseInt(ek.slice(cm + 1), 10);
                if (ec < startC || ec > endC || er < startR || er > endR) continue;
                const sx = Math.floor(oxBase + (ec - cCenter) * zoom);
                const sy = Math.floor(oyBase + (er - rCenter) * zoom);
                for (let yy = Math.max(0, sy); yy < Math.min(bufH, sy + eSz); yy++) {
                  const pRow = yy * bufW;
                  for (let xx = Math.max(0, sx); xx < Math.min(bufW, sx + eSz); xx++) {
                    const di = (pRow + xx) * 4;
                    data[di] = isSun ? 124 : 16; data[di + 1] = isSun ? 45 : 24; data[di + 2] = isSun ? 18 : 43; data[di + 3] = 255;
                  }
                }
              }
            }
            const coreR = Space.getBodyCoreRadius(body);
            if (cxB >= startC - coreR - 1 && cxB <= endC + coreR + 1 && cyB >= startR - coreR - 1 && cyB <= endR + coreR + 1) {
              const csx = Math.floor(oxBase + (cxB - cCenter) * zoom);
              const csy = Math.floor(oyBase + (cyB - rCenter) * zoom);
              const cRad = Math.max(2, Math.ceil((coreR + 0.25) * zoom));
              for (let yy = Math.max(0, csy - cRad); yy < Math.min(bufH, csy + cRad + 1); yy++) {
                const pRow = yy * bufW;
                const ddy = (yy - csy) / Math.max(0.001, zoom);
                for (let xx = Math.max(0, csx - cRad); xx < Math.min(bufW, csx + cRad + 1); xx++) {
                  const ddx = (xx - csx) / Math.max(0.001, zoom);
                  if (Math.hypot(ddx, ddy) > coreR + 0.25) continue;
                  const di = (pRow + xx) * 4;
                  const cSub = Space.getCoreLayerSub(ddx, ddy, coreR);
                  if (cSub === 3) { data[di] = 255; data[di + 1] = 0; data[di + 2] = 34; }
                  else if (cSub === 2) { data[di] = 255; data[di + 1] = 115; data[di + 2] = 0; }
                  else { data[di] = 253; data[di + 1] = 224; data[di + 2] = 71; }
                  data[di + 3] = 255;
                }
              }
            }
          }
        } else {
          for (let i = 0; i < entries.length; i++) {
            const en = entries[i];
            if (en.baseC + 7 < startC || en.baseC > endC || en.baseR + 7 < startR || en.baseR > endR) continue;
            const colors = en.colors;
            const prios = en.prios;
            for (let bit = 0; bit < 64; bit++) {
              const pv = prios[bit];
              if (pv === 0) continue;
              const o = bit * 4;
              stampPixel(en.baseC + (bit & 7), en.baseR + (bit >> 3), colors[o], colors[o + 1], colors[o + 2], pv, null);
            }
            for (let oi = 0; oi < en.ores.length && ores.length < 1400; oi++) {
              ores.push(en.ores[oi]);
            }
          }
        }

        this._sparseMapCtx.putImageData(this._sparseMapImg, 0, 0);
        this._sparseMapOres = ores;
        this._sparseMapKey = sKey;
      }

      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this._sparseMapCanvas, frameX, frameY, bufW, bufH);

      // Flickering explored ores overlay (~18% crisp white-flash duty cycle!)
      const oreSz = Math.max(2, Math.ceil(zoom));
      for (let i = 0; i < this._sparseMapOres.length; i++) {
        const o = this._sparseMapOres[i];
        const hit = o.isNat === false
          ? Math.sin(this.time * 1.6 + o.c * 1.37 + o.r * 2.11) > 0.86
          : Math.sin(this.time * 6.5 + o.c * 1.37 + o.r * 2.11) > 0.84;
        if (hit) {
          ctx.fillStyle = o.col;
          ctx.fillRect(Math.floor(midX + (o.c - cCenter) * zoom), Math.floor(midY + (o.r - rCenter) * zoom), oreSz, oreSz);
        }
      }

      if (body.id === "earth" && zoom >= 0.7) {
        const toX = (c) => midX + (c - cCenter) * zoom;
        const toY = (r) => midY + (r - rCenter) * zoom;
        this.drawMapSurfaceOverlay(ctx, toX(startC), toY(startR), startC, endC, startR, endR, zoom, zoom >= 1.4);
      }

      // Discovered teleport markers on this body
      const discEarthSet = new Set(Array.isArray(this.state.discoveredTeleports) ? this.state.discoveredTeleports : []);
      if (body.id === "earth") {
        const allTp = this.world.teleports.concat(Space.getEarthExtraTeleports(this.world.teleports, this.world.seed));
        for (let ti = 0; ti < allTp.length; ti++) {
          const tp = allTp[ti];
          if (!discEarthSet.has(tp.id)) continue;
          const tx = midX + (tp.col - cCenter) * zoom;
          const ty = midY + (tp.row - rCenter) * zoom;
          if (tx < frameX - 4 || tx > frameX + frameW + 4 || ty < frameY - 4 || ty > frameY + frameH + 4) continue;
          ctx.fillStyle = "#090a0f";
          ctx.fillRect(Math.round(tx) - 3, Math.round(ty) - 3, 7, 7);
          ctx.fillStyle = "#e879f9";
          ctx.fillRect(Math.round(tx) - 2, Math.round(ty) - 2, 5, 5);
        }
      } else {
        const bodyTps = Array.isArray(this.state.bodyTeleports) ? this.state.bodyTeleports : [];
        const discCosmic = (this.state.discoveredCosmicTeleports && this.state.discoveredCosmicTeleports[body.id]) || [];
        for (let ti = 0; ti < bodyTps.length; ti++) {
          const tp = bodyTps[ti];
          if (tp.bodyId !== body.id) continue;
          const tx = midX + (tp.c - cCenter) * zoom;
          const ty = midY + (tp.r - rCenter) * zoom;
          ctx.fillStyle = "#090a0f";
          ctx.fillRect(Math.round(tx) - 3, Math.round(ty) - 3, 7, 7);
          ctx.fillStyle = "#e879f9";
          ctx.fillRect(Math.round(tx) - 2, Math.round(ty) - 2, 5, 5);
        }
        const axisTps = Space.getBodyAxisTeleports(body, this.world.seed);
        for (let ti = 0; ti < axisTps.length; ti++) {
          const tp = axisTps[ti];
          if (!discCosmic.includes(tp.id)) continue;
          const tx = midX + (tp.col - cCenter) * zoom;
          const ty = midY + (tp.row - rCenter) * zoom;
          ctx.fillStyle = "#090a0f";
          ctx.fillRect(Math.round(tx) - 3, Math.round(ty) - 3, 7, 7);
          ctx.fillStyle = "#e879f9";
          ctx.fillRect(Math.round(tx) - 2, Math.round(ty) - 2, 5, 5);
        }
      }
      ctx.restore();
    }

    drawCircularOrSpaceFullMap(ctx, W, H) {
      const topClear = Math.max(60, this._fullMapTopPx || 64);
      const pad = 14;
      const frameX = pad;
      const frameY = topClear;
      const frameW = Math.max(200, W - pad * 2);
      const frameH = Math.max(140, H - frameY - pad);
      const midX = frameX + frameW * 0.5;
      const midY = frameY + (frameH - 22) * 0.5;
      const orbR = this.getFullMapOrbitalRadius(frameW, frameH);
      const bbSpace = this.getSpaceMapBodiesBounds();
      this.clampCircularFullMapCamera(bbSpace);
      const minZ = this.getMinFullMapZoom();
      const maxZ = this.getMaxFullMapZoom(frameW, frameH);
      const zoom = Math.max(minZ, Math.min(maxZ, this.fullMapZoomPx || 10));
      this.fullMapZoomPx = zoom;

      const activeBody = this.getActiveBody();
      const foc = this.getFullMapFocusedBody();
      const focusedBody = foc.nearest || activeBody;
      const playerPos = this.flight.active
        ? { ux: this.flight.x, uy: this.flight.y }
        : this.getGlobalCoordsForTile(this.player.col, this.player.row, activeBody.id);

      this._fullMapLayout = {
        gridX: frameX,
        gridY: frameY,
        gridW: frameW,
        gridH: frameH - 24,
        cellPx: zoom,
        isSpaceMap: true,
        sbX: -999, sbY: -999, sbW: 0, sbH: 0,
      };

      ctx.save();
      ctx.fillStyle = "rgba(4, 7, 15, 0.98)";
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#04060d";
      ctx.fillRect(frameX, frameY, frameW, frameH);
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = P;
      ctx.strokeRect(frameX, frameY, frameW, frameH);

      ctx.save();
      ctx.beginPath();
      ctx.rect(frameX + 2, frameY + 2, frameW - 4, frameH - 24);
      ctx.clip();

      // Bullet #15: Screen-space starfield offset independent of zoom!
      this.drawStarfield(ctx, W, H, this.fullMapStarOffX, this.fullMapStarOffY);

      const discEarthSet = new Set(Array.isArray(this.state.discoveredTeleports) ? this.state.discoveredTeleports : []);
      const visitedSet = new Set(this.state.visitedBodies || ["earth"]);
      const minFrame = Math.min(frameW, frameH - 24);
      let focusedLayerState = this.getBodyMapLayerState(focusedBody, zoom, orbR);
      const placedLabels = [];

      for (let i = 0; i < Space.SOLAR_BODIES.length; i++) {
        const b = Space.SOLAR_BODIES[i];
        const inVisitedBounds =
          b.sx + b.radius >= bbSpace.minX &&
          b.sx - b.radius <= bbSpace.maxX &&
          b.sy + b.radius >= bbSpace.minY &&
          b.sy - b.radius <= bbSpace.maxY;
        const visibleInSpace = b.id === activeBody.id || visitedSet.has(b.id) || inVisitedBounds;
        if (!visibleInSpace) continue;

        const rx = midX + (b.sx - this.fullMapCenterUX) * zoom;
        const ry = midY + (b.sy - this.fullMapCenterUY) * zoom;
        const pr = b.radius * zoom;
        if (rx + pr + 120 < frameX || rx - pr - 120 > frameX + frameW || ry + pr + 120 < frameY || ry - pr - 120 > frameY + frameH) continue;

        // Bullet #6: Hide clustered moons (dots AND labels) until zoomed in close enough to separate from parent!
        if (b.parentId && b.id !== activeBody.id) {
          const parent = Space.BODY_BY_ID[b.parentId];
          if (parent) {
            const pRx = midX + (parent.sx - this.fullMapCenterUX) * zoom;
            const pRy = midY + (parent.sy - this.fullMapCenterUY) * zoom;
            const sepPx = Math.hypot(rx - pRx, ry - pRy);
            if (b.id === "moon") {
              if (sepPx < 42) continue;
            } else if (sepPx < 48 && pr < 3.0) {
              continue;
            }
          }
        }

        if (b.hasRings && pr >= 4 && pr <= minFrame * 0.72) {
          ctx.beginPath();
          ctx.ellipse(rx, ry, b.ringOuter * zoom, b.ringOuter * zoom * 0.28, -0.22, 0, Math.PI * 2);
          ctx.strokeStyle = "rgba(233, 196, 106, 0.5)";
          ctx.lineWidth = Math.max(2, (b.ringOuter - b.ringInner) * zoom * 0.35);
          ctx.stroke();
        }

        if (pr < 4) {
          const dotSz = !b.parentId || b.id === "moon" ? 8 : 5;
          ctx.fillStyle = b.color;
          ctx.fillRect(Math.round(rx) - dotSz * 0.5, Math.round(ry) - dotSz * 0.5, dotSz, dotSz);
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1;
          ctx.strokeRect(Math.round(rx) - dotSz * 0.5, Math.round(ry) - dotSz * 0.5, dotSz, dotSz);
        } else {
          const ls = this.getBodyMapLayerState(b, zoom, orbR);
          if (b.id === focusedBody.id) focusedLayerState = ls;

          // 1. Concentric geological layers (STRICTLY core-reached layered bodies only!)
          if (ls.layerAlpha > 0.01) {
            ctx.save();
            ctx.globalAlpha = ls.layerAlpha;
            if (b.id === "earth") {
              for (let si = 0; si < STRATA.length; si++) {
                const st = STRATA[si];
                const rr = Math.max(0, (Space.EARTH_SOLID_R - st.rowStart) * zoom);
                if (rr <= 1) continue;
                ctx.beginPath();
                ctx.arc(rx, ry, rr, 0, Math.PI * 2);
                ctx.fillStyle = st.fill;
                ctx.fill();
                if (pr >= 55) {
                  ctx.strokeStyle = "rgba(255,255,255,0.10)";
                  ctx.lineWidth = 1;
                  ctx.stroke();
                }
              }
              if (ls.globeAlpha < 0.05) {
                if (pr >= 24) {
                  const coreRadii = [
                    [Math.max(4, 9 * zoom), "#fde047"],
                    [Math.max(2.5, 5.5 * zoom), "#ff7300"],
                    [Math.max(1.5, 2.5 * zoom), "#ff0022"],
                  ];
                  for (let ci = 0; ci < coreRadii.length; ci++) {
                    ctx.beginPath();
                    ctx.arc(rx, ry, coreRadii[ci][0], 0, Math.PI * 2);
                    ctx.fillStyle = coreRadii[ci][1];
                    ctx.fill();
                  }
                }
                ctx.beginPath();
                ctx.arc(rx, ry, pr, 0, Math.PI * 2);
                ctx.strokeStyle = "#22c55e";
                ctx.lineWidth = 2;
                ctx.stroke();

                if (pr >= 28) {
                  const allTp = this.world.teleports.concat(Space.getEarthExtraTeleports(this.world.teleports, this.world.seed));
                  for (let ti = 0; ti < allTp.length; ti++) {
                    const tp = allTp[ti];
                    if (!discEarthSet.has(tp.id)) continue;
                    const tx = rx + (tp.col - Space.EARTH_CX) * zoom;
                    const ty = ry + (tp.row - Space.EARTH_CY) * zoom;
                    ctx.fillStyle = "#090a0f";
                    ctx.fillRect(Math.round(tx) - 3, Math.round(ty) - 3, 7, 7);
                    ctx.fillStyle = "#e879f9";
                    ctx.fillRect(Math.round(tx) - 2, Math.round(ty) - 2, 5, 5);
                  }
                }
              }
            } else {
              if (b.atmoColor) {
                ctx.beginPath();
                ctx.arc(rx, ry, pr + Math.max(4, pr * 0.06), 0, Math.PI * 2);
                ctx.fillStyle = b.atmoColor;
                ctx.fill();
              }
              // Exact concentric layers sampled from Space.getBodyLayerInfo + proportional circular core
              const ringCount = 12;
              for (let ri = 0; ri < ringCount; ri++) {
                const dPct = ri / ringCount;
                const rr = pr * (1 - dPct);
                if (rr <= 1) continue;
                const li = Space.getBodyLayerInfo(b, dPct, this.world.seed);
                ctx.beginPath();
                ctx.arc(rx, ry, rr, 0, Math.PI * 2);
                ctx.fillStyle = li.color || b.crustColor || b.color;
                ctx.fill();
              }
              if (pr >= 18) {
                const coreRBody = Space.getBodyCoreRadius(b);
                const cRings = [
                  [Math.max(3, coreRBody * zoom), "#fde047"],
                  [Math.max(2, coreRBody * 0.52 * zoom), "#ff7300"],
                  [Math.max(1, 0.8 * zoom), "#ff0022"],
                ];
                for (let ci = 0; ci < cRings.length; ci++) {
                  ctx.beginPath();
                  ctx.arc(rx, ry, cRings[ci][0], 0, Math.PI * 2);
                  ctx.fillStyle = cRings[ci][1];
                  ctx.fill();
                }
              }
              ctx.beginPath();
              ctx.arc(rx, ry, pr, 0, Math.PI * 2);
              ctx.strokeStyle = b.color;
              ctx.lineWidth = 2;
              ctx.stroke();

              // Discovered teleports on this cored non-Earth body
              const discCosmic = (this.state.discoveredCosmicTeleports && this.state.discoveredCosmicTeleports[b.id]) || [];
              const axisTps = Space.getBodyAxisTeleports(b, this.world.seed);
              for (let ti = 0; ti < axisTps.length; ti++) {
                const tp = axisTps[ti];
                if (!discCosmic.includes(tp.id)) continue;
                const tx = rx + tp.col * zoom;
                const ty = ry + tp.row * zoom;
                ctx.fillStyle = "#090a0f";
                ctx.fillRect(Math.round(tx) - 3, Math.round(ty) - 3, 7, 7);
                ctx.fillStyle = "#e879f9";
                ctx.fillRect(Math.round(tx) - 2, Math.round(ty) - 2, 5, 5);
              }
            }
            ctx.restore();
          }

          // 2. Discovered fog-of-war detail (1:1 tile buffer at zoom >= 3.0, zero-lag sparse plotter below 3.0!)
          if (ls.detailAlpha > 0.01) {
            if (zoom >= 3.0) {
              const cxB = b.id === "earth" ? Space.EARTH_CX : 0;
              const cyB = b.id === "earth" ? Space.EARTH_CY : 0;
              const solidR = b.id === "earth" ? Space.EARTH_SOLID_R : b.collisionRadius;
              const cCenter = (this.fullMapCenterUX - b.sx) + cxB;
              const rCenter = (this.fullMapCenterUY - b.sy) + cyB;
              const halfCols = Math.ceil((frameW / zoom) * 0.5) + 1;
              const halfRows = Math.ceil((frameH / zoom) * 0.5) + 1;
              const startC = Math.floor(cCenter - halfCols);
              const endC = Math.ceil(cCenter + halfCols);
              const startR = Math.floor(rCenter - halfRows);
              const endR = Math.ceil(rCenter + halfRows);
              const visCols = Math.max(1, endC - startC + 1);
              const visRows = Math.max(1, endR - startR + 1);

              const key = `${b.id}|${startC}|${endC}|${startR}|${endR}|${this.world.version}|${this._spaceExploreVersion}|${this._spaceEditsVersion}`;
              if (this._circMapKey !== key || !this._circMapCanvas) {
                if (!this._circMapCanvas) {
                  this._circMapCanvas = document.createElement("canvas");
                  this._circMapCtx = this._circMapCanvas.getContext("2d");
                }
                if (this._circMapCanvas.width !== visCols || this._circMapCanvas.height !== visRows) {
                  this._circMapCanvas.width = visCols;
                  this._circMapCanvas.height = visRows;
                  this._circMapImg = this._circMapCtx.createImageData(visCols, visRows);
                }
                const data = this._circMapImg.data;
                const ores = [];
                const edits = this.state.spaceEdits && this.state.spaceEdits[b.id];
                const layerLut = b.id !== "earth" ? Space.getBodyLayerColorLut(b, this.world.seed) : null;
                const veinBuf = b.id !== "earth"
                  ? Space.buildCosmicVeinMapRect(b, startC, endC, startR, endR, this.world.seed, this.getOreFreqMultiplier(), this._circMapVeinBuf)
                  : null;
                if (veinBuf) this._circMapVeinBuf = veinBuf;

                for (let ry2 = 0; ry2 < visRows; ry2++) {
                  const r = startR + ry2;
                  const vRow = ry2 * visCols;
                  for (let cx2 = 0; cx2 < visCols; cx2++) {
                    const c = startC + cx2;
                    const out = (ry2 * visCols + cx2) * 4;
                    const dist = Math.hypot(c - cxB, r - cyB);
                    if (dist > solidR) {
                      if (b.id === "earth" && dist <= solidR + 20 && this.isTileExploredOnBody("earth", c, r)) {
                        data[out] = 96; data[out + 1] = 165; data[out + 2] = 250; data[out + 3] = 255;
                      } else {
                        data[out] = 4; data[out + 1] = 6; data[out + 2] = 13; data[out + 3] = 255;
                      }
                      continue;
                    }
                    if (!this.isTileExploredOnBody(b.id, c, r)) {
                      data[out] = 4; data[out + 1] = 6; data[out + 2] = 13; data[out + 3] = 255;
                      continue;
                    }
                    let tType = TILE.DIRT;
                    let tSub = 0;
                    const ed = edits && edits[`${c},${r}`];
                    if (ed !== undefined) {
                      tType = ed.type; tSub = ed.sub || 0;
                    } else if (b.id === "earth") {
                      const et = this.getActiveTile(c, r, "earth");
                      tType = et.type; tSub = et.sub;
                    } else if (Space && Math.hypot(c - cxB, r - cyB) <= Space.getBodyCoreRadius(b) + 0.2) {
                      const cr = Space.getBodyCoreRadius(b);
                      tType = TILE.CORE;
                      tSub = Space.getCoreLayerSub(c - cxB, r - cyB, cr);
                    } else {
                      const mIdx = veinBuf[vRow + cx2];
                      if (mIdx > 0 && (b.radius - dist) >= 1.5) { tType = TILE.MINERAL; tSub = mIdx; }
                      else { tType = TILE.DIRT; tSub = Math.min(10, 2 + Space.getBodyLayerInfo(b, Math.max(0, Math.min(1, (b.radius - dist) / Math.max(1, b.radius))), this.world.seed).layerIdx); }
                    }
                    let rr = 17, gg = 21, bb = 36;
                    if (tType === TILE.EMPTY) {
                      rr = 12; gg = 16; bb = 28;
                    } else if (tType === TILE.TELEPORT) {
                      rr = 232; gg = 121; bb = 249;
                    } else if (tType === TILE.CORE) {
                      if (tSub === 3) { rr = 255; gg = 0; bb = 34; }
                      else if (tSub === 2) { rr = 255; gg = 115; bb = 0; }
                      else { rr = 253; gg = 224; bb = 71; }
                    } else if (tType === TILE.LAVA || tType === TILE.GAS) {
                      rr = 220; gg = 38; bb = 38;
                    } else if (tType === TILE.RELIC) {
                      rr = 253; gg = 224; bb = 71;
                      ores.push({ c, r, col: "#f97316", isNat: true });
                    } else if (tType === TILE.MINERAL) {
                      const m = Space.getAnyMineralByIndex(tSub);
                      const rgb = (tSub <= 20 ? MINERAL_RGB[tSub] : null);
                      if (rgb) { rr = rgb[0]; gg = rgb[1]; bb = rgb[2]; }
                      else { rr = 250; gg = 204; bb = 21; }
                      ores.push({ c, r, col: m?.shineColor || "#ffffff", isNat: Space.isNativeMineralForBody(b, tSub) });
                    } else if (tType === TILE.BOULDER) {
                      rr = 100; gg = 116; bb = 139;
                    } else if (tType === TILE.CONCRETE) {
                      rr = 148; gg = 163; bb = 184;
                    } else if (b.id === "earth") {
                      const sRgb = STRATUM_MAP_RGB[this.getEarthStratumIdx(c, r)] || [75, 56, 42];
                      rr = sRgb[0]; gg = sRgb[1]; bb = sRgb[2];
                    } else if (layerLut) {
                      const dPct = Math.max(0, Math.min(1, (b.radius - dist) / Math.max(1, b.radius)));
                      const li = Math.min(1023, Math.max(0, (dPct * 1023) | 0)) * 3;
                      rr = layerLut[li]; gg = layerLut[li + 1]; bb = layerLut[li + 2];
                    } else {
                      rr = 71; gg = 85; bb = 105;
                    }
                    data[out] = rr; data[out + 1] = gg; data[out + 2] = bb; data[out + 3] = 255;
                  }
                }
                this._circMapCtx.putImageData(this._circMapImg, 0, 0);
                this._circMapOres = ores;
                this._circMapKey = key;
              }

              const drawX = Math.round(midX + (startC - cCenter) * zoom);
              const drawY = Math.round(midY + (startR - rCenter) * zoom);
              const drawW = Math.round(visCols * zoom);
              const drawH = Math.round(visRows * zoom);
              ctx.save();
              ctx.globalAlpha = ls.detailAlpha;
              ctx.imageSmoothingEnabled = false;
              ctx.drawImage(this._circMapCanvas, drawX, drawY, drawW, drawH);

              const oreSz = Math.max(1, Math.ceil(zoom));
              for (let oi = 0; oi < this._circMapOres.length; oi++) {
                const o = this._circMapOres[oi];
                const hit = o.isNat === false
                  ? Math.sin(this.time * 1.6 + o.c * 1.37 + o.r * 2.11) > 0.86
                  : Math.sin(this.time * 6.5 + o.c * 1.37 + o.r * 2.11) > 0.84;
                if (hit) {
                  ctx.fillStyle = o.col;
                  ctx.fillRect(Math.floor(midX + (o.c - cCenter) * zoom), Math.floor(midY + (o.r - rCenter) * zoom), oreSz, oreSz);
                }
              }

              if (b.id === "earth") {
                const toX = (c) => midX + (c - cCenter) * zoom;
                const toY = (r) => midY + (r - rCenter) * zoom;
                this.drawMapSurfaceOverlay(ctx, toX(startC), toY(startR), startC, endC, startR, endR, zoom, true);
              }
              // Bullet #5: Always keep planet perimeter circle visible even at high zoom (>= 3.0 px/blk)!
              ctx.beginPath();
              ctx.arc(rx, ry, Math.max(2, pr), 0, Math.PI * 2);
              ctx.strokeStyle = b.id === "earth" ? "rgba(34, 197, 94, 0.55)" : "rgba(203, 213, 225, 0.58)";
              ctx.lineWidth = 1.5;
              ctx.stroke();
              ctx.restore();
            } else {
              this.renderSparseDiscoveredBodyMap(ctx, b, rx, ry, zoom, frameX, frameY, frameW, frameH, midX, midY, ls.detailAlpha);
            }
          }

          // 3. Rotating 3D-shaded pixel globe (for ALL planets, moons & Sun!)
          if (ls.globeAlpha > 0.01) {
            if (b.id === "earth" && this.earthGlobeFirstSeenAt === null) this.earthGlobeFirstSeenAt = this.time;
            const globeElapsed = b.id === "earth" ? (this.time - this.earthGlobeFirstSeenAt) : this.time;
            Space.drawRotatingBodyGlobe(ctx, b, rx, ry, pr, globeElapsed, ls.globeAlpha);
          }
        }

        if (pr <= minFrame * 0.65) {
          const isMoonLabel = !!(b.parentId && b.id !== "moon");
          const lw = b.name.length * 7 + 8;
          const lh = 13;
          const lx = rx - lw * 0.5;
          const ly = ry - Math.max(10, pr + 8) - lh + 2;
          let collides = false;
          if (isMoonLabel && b.id !== activeBody.id) {
            for (let li = 0; li < placedLabels.length; li++) {
              const pl = placedLabels[li];
              if (lx < pl.x + pl.w && lx + lw > pl.x && ly < pl.y + pl.h && ly + lh > pl.y) {
                collides = true;
                break;
              }
            }
          }
          if (!collides) {
            placedLabels.push({ x: lx, y: ly, w: lw, h: lh });
            ctx.font = 'bold 11px "Courier New", monospace';
            ctx.textAlign = "center";
            ctx.fillStyle = isMoonLabel ? "#c084fc" : "#f8fafc";
            ctx.fillText(b.name, rx, ry - Math.max(10, pr + 8));
          }
        }
      }

      // Draw Player Marker as recognizable Pixel-Art Miner Sprite (shrinks smoothly down to min 3px pixel!)
      const px = midX + (playerPos.ux - this.fullMapCenterUX) * zoom;
      const py = midY + (playerPos.uy - this.fullMapCenterUY) * zoom;
      const minerSz = zoom >= 3.0 ? Math.max(10, Math.min(20, zoom * 1.4)) : zoom >= 0.4 ? Math.max(7, zoom * 4) : Math.max(3, zoom * 12);
      this.drawMiniMinerIcon(ctx, px, py, minerSz);
      ctx.font = 'bold 10px "Courier New", monospace';
      ctx.textAlign = "left";
      ctx.fillStyle = "#fde047";
      ctx.fillText("YOU", Math.round(px) + Math.max(7, Math.round(minerSz * 0.65) + 3), Math.round(py) + 4);

      ctx.restore();

      // Footer
      const footY = frameY + frameH - 7;
      const coords = this.getBodyCoords();
      ctx.font = 'bold 11px "Courier New", monospace';
      ctx.textAlign = "left";
      ctx.fillStyle = "#cbd5e1";
      const focVisited = visitedSet.has(focusedBody.id);
      let viewModeLabel;
      if (focusedBody.radius * zoom < orbR * 0.45) viewModeLabel = "SOLAR SYSTEM VIEW";
      else if (!focVisited) viewModeLabel = "ORBITAL GLOBE (UNVISITED)";
      else if (focusedLayerState.mode === "globe") viewModeLabel = "ORBITAL GLOBE VIEW";
      else if (focusedLayerState.mode === "layers") viewModeLabel = "GEOLOGICAL LAYERS";
      else if (zoom >= 3.0) viewModeLabel = "1:1 TILE VIEW (FOG)";
      else viewModeLabel = "DISCOVERED DETAIL (FOG)";
      ctx.fillText(
        `${viewModeLabel} · ${focusedBody.name} · X:${coords.x >= 0 ? "+" : ""}${coords.x} Y:${coords.y >= 0 ? "+" : ""}${coords.y} · Depth:${coords.depthM.toLocaleString()}m`,
        frameX + 12,
        footY
      );
      this.drawFullMapScaleBar(ctx, frameX + frameW - 14, footY - 22, zoom);
      ctx.textAlign = "right";
      ctx.fillStyle = "#7dd3fc";
      ctx.fillText(`Zoom: ${zoom >= 0.1 ? zoom.toFixed(2) : zoom.toFixed(5)} px/blk · Wheel/+/− Zoom · Drag/WASD Pan`, frameX + frameW - 12, footY);
      ctx.restore();
    }

    drawFullMapScaleBar(ctx, rightX, bottomY, pxPerBlk) {
      if (!pxPerBlk || pxPerBlk <= 0) return;
      const targetMaxPx = 150;
      const maxBlk = targetMaxPx / pxPerBlk;
      const exp = Math.floor(Math.log10(Math.max(0.1, maxBlk)));
      let niceBlk = Math.max(1, Math.pow(10, exp));
      const candidates = [1, 2, 5, 10];
      for (let i = candidates.length - 1; i >= 0; i--) {
        const val = candidates[i] * Math.pow(10, exp);
        if (val >= 1 && val * pxPerBlk <= targetMaxPx) {
          niceBlk = val;
          break;
        }
      }
      if (niceBlk < 1) niceBlk = 1;
      // Exact pixel width with ZERO distortion clamping so 1:1 block counts match visually!
      const barPx = Math.max(1, Math.round(niceBlk * pxPerBlk));
      let label;
      if (niceBlk >= 1e9) label = `${(niceBlk / 1e9).toFixed(niceBlk >= 1e10 ? 0 : 1)}B blk`;
      else if (niceBlk >= 1e6) label = `${(niceBlk / 1e6).toFixed(niceBlk >= 1e7 ? 0 : 1)}M blk`;
      else if (niceBlk >= 1000) label = `${(niceBlk / 1000).toFixed(niceBlk >= 10000 ? 0 : 1)}k blk`;
      else label = `${Math.round(niceBlk)} blk`;

      const x0 = Math.round(rightX - barPx);
      const x1 = Math.round(rightX);
      const y = Math.round(bottomY);
      ctx.save();
      ctx.fillStyle = "rgba(2, 6, 23, 0.78)";
      ctx.fillRect(x0 - 8, y - 20, barPx + 16, 24);
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x0, y - 5);
      ctx.lineTo(x0, y);
      ctx.lineTo(x1, y);
      ctx.lineTo(x1, y - 5);
      ctx.stroke();
      ctx.font = 'bold 10px "Courier New", monospace';
      ctx.textAlign = "right";
      ctx.fillStyle = "#f8fafc";
      ctx.fillText(label, x1, y - 7);
      ctx.restore();
    }

    drawFullScreenMap(ctx, W, H, cx = this.camX, cy = this.camY, stats = this.getStats()) {
      if (this.state.spaceUnlocked || this.flight.active || this.getActiveBody().id !== "earth") {
        this.drawCircularOrSpaceFullMap(ctx, W, H);
        return;
      }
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

      // Glowing proportional circular Planet Core highlight (only revealed tiles!)
      const coreRFull = EARTH_CORE_RADIUS || 12;
      const centerColFull = this.getWorldCenterCol();
      if (CORE_CENTER.row + coreRFull >= startR && CORE_CENTER.row - coreRFull <= endR && centerColFull + coreRFull >= startC && centerColFull - coreRFull <= endC) {
        for (let dr = -coreRFull; dr <= coreRFull; dr++) {
          for (let dc = -coreRFull; dc <= coreRFull; dc++) {
            const rr = CORE_CENTER.row + dr;
            const cc = centerColFull + dc;
            if (rr < startR || rr > endR || cc < startC || cc > endC) continue;
            if (!this.world.isExplored(cc, rr) || this.world.getType(cc, rr) !== TILE.CORE) continue;
            const sub = this.world.getSub(cc, rr);
            ctx.fillStyle = sub === 3 ? "#ff001e" : sub === 2 ? "#ff5e00" : "#ffff00";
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
      this.drawFullMapScaleBar(ctx, frameX + frameW - 14, footY - 22, cellPx);
      ctx.textAlign = "right";
      ctx.fillStyle = "#7dd3fc";
      ctx.fillText(
        `Flicker = Ores · Red = Hazards · ${cellPx}×${cellPx}px (${visCols}×${visRows})`,
        frameX + frameW - 12,
        footY
      );

      ctx.restore();
    }
  }

  window.MinerApp = window.MinerApp || {};
  window.MinerApp.MinerGame = MinerGame;
})();
