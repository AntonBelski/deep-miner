(function () {
  "use strict";

  const TILE_SIZE = 48;
  const GRID_COLS = 42;
  const GRID_ROWS = 2000;
  const METERS_PER_ROW = 5;
  const CORE_CENTER = { col: Math.floor((GRID_COLS - 1) / 2), row: 999 };
  const SAVE_KEY = "deep_miner_pixel_hard_v3";
  const BACKUP_SAVE_KEY = "deep_miner_pixel_hard_v3_backup";
  const AUDIO_PREFS_KEY = "deep_miner_audio_prefs_v1";
  const AUTO_SAVE_PREF_KEY = "deep_miner_autosave_pref_v1";
  const API_BASE = "https://fire-up-the-stadium-api.lego-tracker-pl.workers.dev";
  const _params = new URLSearchParams(window.location.search);
  const _host = String(window.location.hostname || "").toLowerCase();
  const IS_LOCALHOST =
    _host === "localhost" ||
    _host === "127.0.0.1" ||
    _host === "::1" ||
    _host === "[::1]" ||
    _host === "0.0.0.0" ||
    window.location.protocol === "file:" ||
    (!_host && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:|\/|$)/i.test(String(window.location.href || "")));
  const IS_TEST_MODE = _params.get("test") === "1" || (IS_LOCALHOST && (_params.get("test") === "2" || _params.get("test") === "3"));
  const IS_V1_TEST_MODE = false;
  const IS_FULL_SANDBOX_TEST = IS_LOCALHOST && _params.get("test") === "3";
  const IS_UNLOCK_ALL_TEST = IS_LOCALHOST && (_params.get("test") === "1" || _params.get("test") === "3");
  const TEST_DEFAULT_CASH = 1e21;
  const _rawCash = _params.get("cash");
  const TEST_START_CASH = IS_TEST_MODE
    ? (_rawCash !== null && _rawCash !== ""
        ? Math.max(0, Number(_rawCash) || 0)
        : (IS_LOCALHOST ? TEST_DEFAULT_CASH : 0))
    : 0;
  const TEST_DISCOVERED_TPS = IS_TEST_MODE ? Math.max(0, Math.min(9, Number(new URLSearchParams(window.location.search).get("tps")) || 0)) : 0;
  const TEST_SPACE_UNLOCKED = IS_TEST_MODE && new URLSearchParams(window.location.search).get("space") === "1";
  const TEST_WALLE_USED = IS_TEST_MODE && new URLSearchParams(window.location.search).get("walle") === "1";
  const TEST_START_ROW = IS_TEST_MODE && new URLSearchParams(window.location.search).has("row")
    ? (TEST_SPACE_UNLOCKED
        ? (Number(new URLSearchParams(window.location.search).get("row")) || 0)
        : Math.max(-1, Math.min(GRID_ROWS - 1, Number(new URLSearchParams(window.location.search).get("row")) || -1)))
    : -1;
  const TEST_START_COL = IS_TEST_MODE && new URLSearchParams(window.location.search).has("col")
    ? (TEST_SPACE_UNLOCKED
        ? (Number(new URLSearchParams(window.location.search).get("col")) || 0)
        : Math.max(1, Math.min(GRID_COLS - 2, Number(new URLSearchParams(window.location.search).get("col")) || 20)))
    : 20;
  const TEST_MAX_GEAR = IS_TEST_MODE && new URLSearchParams(window.location.search).get("max") === "1";
  const TEST_EARTH_MAX = IS_TEST_MODE && new URLSearchParams(window.location.search).get("earthmax") === "1";
  const TEST_FAST_CORE = IS_TEST_MODE && new URLSearchParams(window.location.search).get("fastcore") === "1";
  const TEST_FAST_SECRET = IS_TEST_MODE && new URLSearchParams(window.location.search).get("fastsecret") === "1";
  const TEST_BODY = IS_TEST_MODE ? (new URLSearchParams(window.location.search).get("body") || "") : "";
  const TEST_LOW_FUEL = IS_TEST_MODE && new URLSearchParams(window.location.search).get("lowfuel") === "1";

  const TILE = {
    EMPTY: 0,
    DIRT: 1,
    MINERAL: 2,
    BOULDER: 3,
    GAS: 4,
    LAVA: 5,
    RELIC: 6,
    CONCRETE: 7,
    BEDROCK: 8,
    TELEPORT: 9,
    CORE: 10,
  };

  const TELEPORT_GATES = [
    { index: 1, tier: 1, mirrorOf: null, id: "tp_1", name: "North Gate #1 (~1,000m)", targetDepthM: 1000, baseRow: 200, rangeRows: 40 },
    { index: 2, tier: 2, mirrorOf: null, id: "tp_2", name: "North Gate #2 (~2,000m)", targetDepthM: 2000, baseRow: 400, rangeRows: 40 },
    { index: 3, tier: 3, mirrorOf: null, id: "tp_3", name: "North Gate #3 (~3,000m)", targetDepthM: 3000, baseRow: 600, rangeRows: 40 },
    { index: 4, tier: 4, mirrorOf: null, id: "tp_4", name: "North Gate #4 (~4,000m)", targetDepthM: 4000, baseRow: 800, rangeRows: 40 },
    { index: 5, tier: 5, mirrorOf: null, id: "tp_5", name: "Core Gate #5 (~5,000m)", targetDepthM: 5000, baseRow: 999, rangeRows: 40 },
    { index: 6, tier: 4, mirrorOf: 4, id: "tp_6", name: "South Gate #6 (~6,000m)", targetDepthM: 6000, baseRow: 1198, rangeRows: 40 },
    { index: 7, tier: 3, mirrorOf: 3, id: "tp_7", name: "South Gate #7 (~7,000m)", targetDepthM: 7000, baseRow: 1398, rangeRows: 40 },
    { index: 8, tier: 2, mirrorOf: 2, id: "tp_8", name: "South Gate #8 (~8,000m)", targetDepthM: 8000, baseRow: 1598, rangeRows: 40 },
    { index: 9, tier: 1, mirrorOf: 1, id: "tp_9", name: "South Gate #9 (~9,000m)", targetDepthM: 9000, baseRow: 1798, rangeRows: 40 },
  ];

  const STRATA = [
    {
      id: "topsoil",
      name: "Topsoil & Clay",
      rowStart: 0,
      rowEnd: 29,
      minDrillLv: 0,
      hardness: 1.0,
      fill: "#7c4f2b",
      dark: "#5b371b",
      speck: "#9c683d",
      tunnel: "#2f1b0e",
      ambientHeat: 0,
    },
    {
      id: "sandstone",
      name: "Sandstone & Slate",
      rowStart: 30,
      rowEnd: 69,
      minDrillLv: 1,
      hardness: 1.9,
      fill: "#6e5a44",
      dark: "#4f3f2e",
      speck: "#8c7459",
      tunnel: "#272017",
      ambientHeat: 0,
    },
    {
      id: "granite",
      name: "Limestone & Granite",
      rowStart: 70,
      rowEnd: 119,
      minDrillLv: 2,
      hardness: 3.3,
      fill: "#58606d",
      dark: "#3f4550",
      speck: "#768090",
      tunnel: "#1e2229",
      ambientHeat: 0,
    },
    {
      id: "basalt",
      name: "Dark Basalt",
      rowStart: 120,
      rowEnd: 169,
      minDrillLv: 3,
      hardness: 5.5,
      fill: "#3e4250",
      dark: "#292c37",
      speck: "#565b6e",
      tunnel: "#14161d",
      ambientHeat: 0.5,
    },
    {
      id: "obsidian",
      name: "Volcanic Obsidian",
      rowStart: 170,
      rowEnd: 229,
      minDrillLv: 4,
      hardness: 9.0,
      fill: "#332642",
      dark: "#20172b",
      speck: "#4d3a63",
      tunnel: "#120c18",
      ambientHeat: 3.5,
    },
    {
      id: "mantle",
      name: "Magma Mantle",
      rowStart: 230,
      rowEnd: 319,
      minDrillLv: 5,
      hardness: 14.5,
      fill: "#4d231d",
      dark: "#311410",
      speck: "#72362a",
      tunnel: "#1a0a08",
      ambientHeat: 8.0,
    },
    {
      id: "abyssal",
      name: "Abyssal Crust",
      rowStart: 320,
      rowEnd: 459,
      minDrillLv: 6,
      hardness: 22.0,
      fill: "#3b1d36",
      dark: "#241022",
      speck: "#6b3161",
      tunnel: "#160914",
      ambientHeat: 11.0,
    },
    {
      id: "rift",
      name: "Tectonic Rift",
      rowStart: 460,
      rowEnd: 599,
      minDrillLv: 7,
      hardness: 34.0,
      fill: "#4a192c",
      dark: "#2e0d1a",
      speck: "#832b4d",
      tunnel: "#19070e",
      ambientHeat: 15.0,
    },
    {
      id: "core",
      name: "Molten Core Vault",
      rowStart: 600,
      rowEnd: 739,
      minDrillLv: 8,
      hardness: 52.0,
      fill: "#5c1b18",
      dark: "#380e0d",
      speck: "#8f2c22",
      tunnel: "#220706",
      ambientHeat: 19.0,
    },
    {
      id: "singularity",
      name: "Astral Singularity",
      rowStart: 740,
      rowEnd: 949,
      minDrillLv: 10,
      hardness: 76.0,
      fill: "#220c3b",
      dark: "#110421",
      speck: "#6d28d9",
      tunnel: "#0b0316",
      ambientHeat: 24.0,
    },
    {
      id: "black_obsidian",
      name: "Black Obsidian",
      rowStart: 950,
      rowEnd: 999,
      minDrillLv: 11,
      hardness: 115.0,
      fill: "#0b0c12",
      dark: "#030407",
      speck: "#1e2236",
      tunnel: "#05060a",
      ambientHeat: 28.0,
    },
  ];

  // Index 1..20 stored directly in World.tileSub when type === TILE.MINERAL
  const MINERALS = [
    {
      index: 1,
      id: "coal",
      name: "Coal",
      value: 32,
      minDrillLv: 0,
      minRow: 0,
      maxRow: 75,
      weight: 34,
      veinSize: 3,
      color: "#1f242d",
      shineColor: "#4b5563",
      edgeColor: "#0f1116",
      shape: "chunk",
    },
    {
      index: 2,
      id: "bronze",
      name: "Bronze",
      value: 45,
      minDrillLv: 1,
      minRow: 1,
      maxRow: 95,
      weight: 26,
      veinSize: 3,
      color: "#cd7f32",
      shineColor: "#f3b06c",
      edgeColor: "#7c4212",
      shape: "nugget",
    },
    {
      index: 3,
      id: "iron",
      name: "Iron",
      value: 85,
      minDrillLv: 1,
      minRow: 10,
      maxRow: 125,
      weight: 22,
      veinSize: 3,
      color: "#9ca3af",
      shineColor: "#e5e7eb",
      edgeColor: "#4b5563",
      shape: "bar",
    },
    {
      index: 4,
      id: "silver",
      name: "Silver",
      value: 185,
      minDrillLv: 2,
      minRow: 24,
      maxRow: 155,
      weight: 18,
      veinSize: 2,
      color: "#cbd5e1",
      shineColor: "#ffffff",
      edgeColor: "#64748b",
      shape: "nugget",
    },
    {
      index: 5,
      id: "gold",
      name: "Gold",
      value: 390,
      minDrillLv: 2,
      minRow: 44,
      maxRow: 205,
      weight: 16,
      veinSize: 2,
      color: "#facc15",
      shineColor: "#fef08a",
      edgeColor: "#a16207",
      shape: "nugget",
    },
    {
      index: 6,
      id: "sapphire",
      name: "Sapphire",
      value: 760,
      minDrillLv: 3,
      minRow: 74,
      maxRow: 420,
      weight: 13,
      veinSize: 2,
      color: "#2563eb",
      shineColor: "#93c5fd",
      edgeColor: "#1e3a8a",
      shape: "crystal",
    },
    {
      index: 7,
      id: "platinum",
      name: "Platinum",
      value: 1350,
      minDrillLv: 3,
      minRow: 98,
      maxRow: 520,
      weight: 11,
      veinSize: 2,
      color: "#93c5fd",
      shineColor: "#f0f9ff",
      edgeColor: "#3b82f6",
      shape: "bar",
    },
    {
      index: 8,
      id: "emerald",
      name: "Emerald",
      value: 2300,
      minDrillLv: 4,
      minRow: 124,
      maxRow: 640,
      weight: 10,
      veinSize: 2,
      color: "#10b981",
      shineColor: "#6ee7b7",
      edgeColor: "#065f46",
      shape: "crystal",
    },
    {
      index: 9,
      id: "ruby",
      name: "Ruby",
      value: 4100,
      minDrillLv: 4,
      minRow: 152,
      maxRow: 740,
      weight: 9,
      veinSize: 2,
      color: "#ef4444",
      shineColor: "#fca5a5",
      edgeColor: "#7f1d1d",
      shape: "octa",
    },
    {
      index: 10,
      id: "diamond",
      name: "Diamond",
      value: 7200,
      minDrillLv: 5,
      minRow: 182,
      maxRow: 560,
      weight: 8,
      veinSize: 2,
      color: "#22d3ee",
      shineColor: "#ecfeff",
      edgeColor: "#0e7490",
      shape: "octa",
    },
    {
      index: 11,
      id: "uranium",
      name: "Uranium",
      value: 12500,
      minDrillLv: 5,
      minRow: 215,
      maxRow: 620,
      weight: 6,
      veinSize: 2,
      color: "#84cc16",
      shineColor: "#ecfccb",
      edgeColor: "#3f6212",
      shape: "star",
    },
    {
      index: 12,
      id: "core_crystal",
      name: "Core Crystal",
      value: 22000,
      minDrillLv: 6,
      minRow: 265,
      maxRow: 660,
      weight: 6,
      veinSize: 2,
      hardnessMult: 1.35,
      color: "#e879f9",
      shineColor: "#fef08a",
      edgeColor: "#86198f",
      shape: "star",
    },
    {
      index: 13,
      id: "amethyst_flux",
      name: "Flux Amethyst",
      value: 36000,
      minDrillLv: 7,
      minRow: 320,
      maxRow: 550,
      weight: 8,
      veinSize: 2,
      hardnessMult: 1.6,
      color: "#a855f7",
      shineColor: "#f3e8ff",
      edgeColor: "#581c87",
      shape: "prism",
    },
    {
      index: 14,
      id: "solar_topaz",
      name: "Solar Topaz",
      value: 58000,
      minDrillLv: 7,
      minRow: 380,
      maxRow: 610,
      weight: 7,
      veinSize: 2,
      hardnessMult: 1.9,
      color: "#fb923c",
      shineColor: "#fef08a",
      edgeColor: "#9a3412",
      shape: "prism",
    },
    {
      index: 15,
      id: "void_opal",
      name: "Void Opal",
      value: 95000,
      minDrillLv: 8,
      minRow: 440,
      maxRow: 680,
      weight: 7,
      veinSize: 2,
      hardnessMult: 2.3,
      color: "#6366f1",
      shineColor: "#c7d2fe",
      edgeColor: "#312e81",
      shape: "prism",
    },
    {
      index: 16,
      id: "crimson_bismuth",
      name: "Crimson Bismuth",
      value: 155000,
      minDrillLv: 8,
      minRow: 510,
      maxRow: 730,
      weight: 6,
      veinSize: 2,
      hardnessMult: 2.9,
      color: "#f43f5e",
      shineColor: "#fecdd3",
      edgeColor: "#881337",
      shape: "crown",
    },
    {
      index: 17,
      id: "aether_quartz",
      name: "Aether Quartz",
      value: 250000,
      minDrillLv: 9,
      minRow: 580,
      maxRow: 880,
      weight: 6,
      veinSize: 2,
      hardnessMult: 3.8,
      color: "#2dd4bf",
      shineColor: "#ccfbf1",
      edgeColor: "#115e59",
      shape: "crown",
    },
    {
      index: 18,
      id: "chronos_shard",
      name: "Chronos Shard",
      value: 420000,
      minDrillLv: 9,
      minRow: 650,
      maxRow: 920,
      weight: 5,
      veinSize: 2,
      hardnessMult: 5.0,
      color: "#38bdf8",
      shineColor: "#ffffff",
      edgeColor: "#0c4a6e",
      shape: "crown",
    },
    {
      index: 19,
      id: "nova_prism",
      name: "Nova Prism",
      value: 720000,
      minDrillLv: 10,
      minRow: 740,
      maxRow: 929,
      weight: 5,
      veinSize: 1,
      hardnessMult: 7.2,
      color: "#facc15",
      shineColor: "#ffffff",
      edgeColor: "#854d0e",
      shape: "singularity",
    },
    {
      index: 20,
      id: "astral_singularity",
      name: "Astral Heart",
      value: 1350000,
      minDrillLv: 10,
      minRow: 770,
      maxRow: 929,
      weight: 4,
      veinSize: 1,
      hardnessMult: 12.0,
      color: "#ff2e93",
      shineColor: "#22d3ee",
      edgeColor: "#3b0764",
      shape: "singularity",
    },
  ];

  const RELICS = [
    { index: 1, id: "fossil", name: "Ancient Fossil", value: 300, color: "#e2e8f0" },
    { index: 2, id: "coin_chest", name: "Pirate Cache", value: 1400, color: "#fbbf24" },
    { index: 3, id: "golden_idol", name: "Golden Idol", value: 5000, color: "#f59e0b" },
    { index: 4, id: "heart_of_earth", name: "Heart of the Earth", value: 35000, color: "#f43f5e" },
  ];

  const SURFACE_BUILDINGS = [
    {
      id: "teleport",
      colStart: 1,
      colEnd: 3,
      label: "TELEPORT HUB",
      short: "TELEPORT",
      subtitle: "Fast Travel Network",
      color: "#e879f9",
      roof: "#9333ea",
    },
    {
      id: "fuel",
      colStart: 5,
      colEnd: 9,
      label: "FUEL STATION",
      short: "FUEL",
      subtitle: "Refill Fuel ($3/L)",
      color: "#f97316",
      roof: "#c2410c",
    },
    {
      id: "sell",
      colStart: 12,
      colEnd: 16,
      label: "ORE SMELTER",
      short: "SELL ORE",
      subtitle: "Sell Minerals",
      color: "#eab308",
      roof: "#a16207",
    },
    {
      id: "shop",
      colStart: 25,
      colEnd: 29,
      label: "UPGRADE GARAGE",
      short: "UPGRADES",
      subtitle: "Rig & Gear",
      color: "#38bdf8",
      roof: "#0369a1",
    },
    {
      id: "repair",
      colStart: 32,
      colEnd: 35,
      label: "REPAIR BAY",
      short: "REPAIR",
      subtitle: "Fix Hull ($8/HP)",
      color: "#22c55e",
      roof: "#15803d",
    },
    {
      id: "hq",
      colStart: 37,
      colEnd: 40,
      label: "MINING HQ",
      short: "HQ & MISSIONS",
      subtitle: "Missions & Save",
      color: "#a855f7",
      roof: "#7e22ce",
    },
  ];

  const UPGRADE_FAMILIES = {
    starter: { id: "starter", label: "Starter", color: "#94a3b8", windowColor: "#334155", shineColor: "#f1f5f9" },
    stone: { id: "stone", label: "Stone", color: "#a8a29e", windowColor: "#44403c", shineColor: "#e7e5e4" },
    bronze: { id: "bronze", label: "Bronze", color: "#d97706", windowColor: "#78350f", shineColor: "#fde68a" },
    silver: { id: "silver", label: "Silver", color: "#e2e8f0", windowColor: "#475569", shineColor: "#ffffff" },
    gold: { id: "gold", label: "Gold", color: "#facc15", windowColor: "#854d0e", shineColor: "#fef9c3" },
    sapphire: { id: "sapphire", label: "Sapphire", color: "#2563eb", windowColor: "#1e3a8a", shineColor: "#93c5fd" },
    diamond: { id: "diamond", label: "Diamond", color: "#22d3ee", windowColor: "#155e75", shineColor: "#ecfeff" },
    titanium: { id: "titanium", label: "Titanium", color: "#10b981", windowColor: "#065f46", shineColor: "#a7f3d0" },
    mithril: { id: "mithril", label: "Mithril", color: "#a855f7", windowColor: "#581c87", shineColor: "#e9d5ff" },
    adamantite: { id: "adamantite", label: "Adamantite", color: "#ef4444", windowColor: "#7f1d1d", shineColor: "#fecaca" },
    obsidian: { id: "obsidian", label: "Obsidian", color: "#6366f1", windowColor: "#1e1b4b", shineColor: "#a5b4fc" },
    planetary: { id: "planetary", label: "Planetary", color: "#ffffff", windowColor: "#38bdf8", shineColor: "#e0f2fe" },
    lunar: { id: "lunar", label: "Lunar", color: "#00e5a0", windowColor: "#064e3b", shineColor: "#a7f3d0" },
    martian: { id: "martian", label: "Martian", color: "#f97316", windowColor: "#7c2d12", shineColor: "#ffedd5" },
    venusian: { id: "venusian", label: "Venusian", color: "#a3e635", windowColor: "#365314", shineColor: "#ecfccb" },
    mercurian: { id: "mercurian", label: "Mercurian", color: "#cbd5e1", windowColor: "#334155", shineColor: "#ffffff" },
    jovian: { id: "jovian", label: "Jovian", color: "#f43f5e", windowColor: "#881337", shineColor: "#ffe4e6" },
    saturnian: { id: "saturnian", label: "Saturnian", color: "#fbbf24", windowColor: "#78350f", shineColor: "#fef3c7" },
    uranian: { id: "uranian", label: "Uranian", color: "#06b6d4", windowColor: "#164e63", shineColor: "#cffafe" },
    neptunian: { id: "neptunian", label: "Neptunian", color: "#3b82f6", windowColor: "#1e3a8a", shineColor: "#dbeafe" },
    plutonian: { id: "plutonian", label: "Plutonian", color: "#c084fc", windowColor: "#581c87", shineColor: "#f3e8ff" },
    helios: { id: "helios", label: "Helios", color: "#ff6b00", windowColor: "#7c2d12", shineColor: "#fef08a" },
  };

  const UPGRADE_FAMILY_ALIASES = {
    iron: "stone",
    spacery: "lunar",
    plasma: "titanium",
    quantum: "mithril",
    antimatter: "adamantite",
    void: "obsidian",
    neutron: "obsidian",
    hyperion: "obsidian",
    singularity: "obsidian",
  };

  const UPGRADE_TRACKS = {
    drill: {
      id: "drill",
      name: "Drill Bit",
      icon: "drill",
      desc: "Unlocks harder rock strata, deeper minerals, and faster drilling.",
      tiers: [
        { name: "Starter Auger", cost: 0, speed: 0.95, digWidth: 1, boulder: false, family: "starter", unlocks: "Coal & Topsoil" },
        { name: "Stone Drill", cost: 380, speed: 1.75, digWidth: 1, boulder: false, family: "stone", unlocks: "Bronze, Iron & Sandstone" },
        { name: "Bronze Drill", cost: 1650, speed: 2.95, digWidth: 1, boulder: false, family: "bronze", unlocks: "Silver, Gold & Granite" },
        { name: "Silver Drill", cost: 6200, speed: 4.85, digWidth: 1, boulder: true, family: "silver", unlocks: "Sapphire, Platinum, Basalt & Boulders" },
        { name: "Gold Drill", cost: 22000, speed: 7.8, digWidth: 1, boulder: true, family: "gold", unlocks: "Emerald, Ruby & Obsidian" },
        { name: "Sapphire Drill", cost: 78000, speed: 12.5, digWidth: 1, boulder: true, family: "sapphire", unlocks: "Diamond, Uranium & Magma Mantle" },
        { name: "Diamond Drill", cost: 260000, speed: 20.0, digWidth: 1, boulder: true, family: "diamond", unlocks: "Core Crystal & Abyssal Crust" },
        { name: "Titanium Drill", cost: 750000, speed: 30.0, digWidth: 1, boulder: true, family: "titanium", unlocks: "Flux Amethyst, Solar Topaz & Tectonic Rift" },
        { name: "Mithril Drill", cost: 2100000, speed: 44.0, digWidth: 1, boulder: true, family: "mithril", unlocks: "Void Opal, Crimson Bismuth & Molten Core" },
        { name: "Adamantite Drill", cost: 5800000, speed: 62.0, digWidth: 1, boulder: true, family: "adamantite", unlocks: "Aether Quartz & Chronos Shard" },
        { name: "Obsidian Drill", cost: 16000000, speed: 85.0, digWidth: 1, boulder: true, family: "obsidian", unlocks: "Astral Singularity (3,705m), Nova Prism & Astral Heart" },
        { name: "Planetary Core-Breaker", cost: 152000000, speed: 900.0, digWidth: 3, boulder: true, family: "planetary", unlocks: "3-Wide Digging, Black Obsidian (4,755m) & 5×5 Planet Core (5,000m)" },
      ],
    },
    fuel: {
      id: "fuel",
      name: "Fuel Tank",
      icon: "fuel",
      desc: "Extends underground expedition range before you must return.",
      tiers: [
        { name: "14L Starter Tank", cost: 0, maxFuel: 14, family: "starter" },
        { name: "24L Stone Tank", cost: 320, maxFuel: 24, family: "stone" },
        { name: "38L Bronze Tank", cost: 1350, maxFuel: 38, family: "bronze" },
        { name: "60L Silver Tank", cost: 5000, maxFuel: 60, family: "silver" },
        { name: "92L Gold Tank", cost: 17500, maxFuel: 92, family: "gold" },
        { name: "140L Sapphire Tank", cost: 62000, maxFuel: 140, family: "sapphire" },
        { name: "210L Diamond Tank", cost: 210000, maxFuel: 210, family: "diamond" },
        { name: "330L Titanium Tank", cost: 620000, maxFuel: 330, family: "titanium" },
        { name: "510L Mithril Tank", cost: 1800000, maxFuel: 510, family: "mithril" },
        { name: "780L Adamantite Tank", cost: 4900000, maxFuel: 780, family: "adamantite" },
        { name: "1200L Obsidian Tank", cost: 13500000, maxFuel: 1200, family: "obsidian" },
        { name: "9000L Planetary Tank", cost: 142000000, maxFuel: 9000, family: "planetary" },
      ],
    },
    cargo: {
      id: "cargo",
      name: "Cargo Bay",
      icon: "cargo",
      desc: "Holds more mined minerals per trip (up to 100 slots).",
      tiers: [
        { name: "5-Slot Starter Hopper", cost: 0, capacity: 5, family: "starter" },
        { name: "8-Slot Stone Bin", cost: 340, capacity: 8, family: "stone" },
        { name: "12-Slot Bronze Crate", cost: 1450, capacity: 12, family: "bronze" },
        { name: "16-Slot Sapphire Bay", cost: 5400, capacity: 16, family: "sapphire" },
        { name: "20-Slot Titanium Bay", cost: 19000, capacity: 20, family: "titanium" },
        { name: "25-Slot Mithril Vault", cost: 66000, capacity: 25, family: "mithril" },
        { name: "30-Slot Adamantite Hold", cost: 220000, capacity: 30, family: "adamantite" },
        { name: "100-Slot Planetary Vault", cost: 128000000, capacity: 100, family: "planetary" },
      ],
    },
    engine: {
      id: "engine",
      name: "Drive Engine",
      icon: "engine",
      desc: "Speeds up underground & surface travel + saves fuel.",
      tiers: [
        { name: "Starter Motor", cost: 0, moveSpeed: 1.0, surfaceSpeed: 1.0, fuelEff: 1.0, family: "starter" },
        { name: "Stone Drive", cost: 420, moveSpeed: 1.55, surfaceSpeed: 1.35, fuelEff: 1.12, family: "stone" },
        { name: "Bronze Drive", cost: 1750, moveSpeed: 2.3, surfaceSpeed: 1.8, fuelEff: 1.26, family: "bronze" },
        { name: "Sapphire Drive", cost: 6500, moveSpeed: 3.35, surfaceSpeed: 2.4, fuelEff: 1.42, family: "sapphire" },
        { name: "Titanium Drive", cost: 23000, moveSpeed: 4.75, surfaceSpeed: 3.2, fuelEff: 1.62, family: "titanium" },
        { name: "Mithril Drive", cost: 82000, moveSpeed: 6.55, surfaceSpeed: 4.2, fuelEff: 1.85, family: "mithril" },
        { name: "Adamantite Drive", cost: 275000, moveSpeed: 8.8, surfaceSpeed: 5.4, fuelEff: 2.15, family: "adamantite" },
        { name: "Planetary Hyper-Drive", cost: 135000000, moveSpeed: 14.5, surfaceSpeed: 8.2, fuelEff: 3.2, family: "planetary" },
      ],
    },
    hull: {
      id: "hull",
      name: "Armored Hull",
      icon: "hull",
      desc: "Protects your rig against underground gas pockets, lava, and heat.",
      tiers: [
        { name: "Starter Hull", cost: 0, maxHull: 25, family: "starter" },
        { name: "Stone Hull", cost: 360, maxHull: 45, family: "stone" },
        { name: "Bronze Hull", cost: 1500, maxHull: 80, family: "bronze" },
        { name: "Sapphire Hull", cost: 5600, maxHull: 135, family: "sapphire" },
        { name: "Titanium Hull", cost: 19500, maxHull: 220, family: "titanium" },
        { name: "Mithril Hull", cost: 68000, maxHull: 360, family: "mithril" },
        { name: "Adamantite Hull", cost: 230000, maxHull: 560, family: "adamantite" },
        { name: "Planetary Aegis", cost: 120000000, maxHull: 1500, family: "planetary" },
      ],
    },
    cooler: {
      id: "cooler",
      name: "Heat Radiator",
      icon: "cooler",
      desc: "Prevents overheating in Obsidian, Mantle, and Core depths.",
      tiers: [
        { name: "Starter Air Vents", cost: 0, safeDepth: 650, lavaMult: 1.0, family: "starter" },
        { name: "Bronze Coils", cost: 900, safeDepth: 1150, lavaMult: 0.85, family: "bronze" },
        { name: "Sapphire Radiator", cost: 3600, safeDepth: 1800, lavaMult: 0.7, family: "sapphire" },
        { name: "Titanium Cryo Pipes", cost: 13500, safeDepth: 2550, lavaMult: 0.55, family: "titanium" },
        { name: "Mithril Cryo Jacket", cost: 46000, safeDepth: 3400, lavaMult: 0.4, family: "mithril" },
        { name: "Adamantite Phase Sink", cost: 145000, safeDepth: 4300, lavaMult: 0.25, family: "adamantite" },
        { name: "Obsidian Zero-K Shield", cost: 380000, safeDepth: 5200, lavaMult: 0.15, family: "obsidian" },
      ],
    },
    tpScanner: {
      id: "tpScanner",
      name: "Teleport Locator",
      icon: "portal",
      desc: "Shows a map-edge navigation dot & distance toward the closest hidden teleport gate.",
      tiers: [
        { name: "No Locator", cost: 0, maxGate: 0, depthM: 0, family: "starter", summary: "No teleport hints" },
        { name: "Bronze 1,000m Beacon", cost: 2200, maxGate: 1, depthM: 1000, family: "bronze", summary: "Tracks gates down to ~1,000m" },
        { name: "Sapphire 2,000m Beacon", cost: 12000, maxGate: 2, depthM: 2000, family: "sapphire", summary: "Tracks gates down to ~2,000m" },
        { name: "Titanium 3,000m Beacon", cost: 48000, maxGate: 3, depthM: 3000, family: "titanium", summary: "Tracks gates down to ~3,000m" },
        { name: "Adamantite 4,000m Beacon", cost: 150000, maxGate: 4, depthM: 4000, family: "adamantite", summary: "Tracks gates down to ~4,000m" },
        { name: "Planetary 5,000m Core Beacon", cost: 650000, maxGate: 5, depthM: 5000, family: "planetary", summary: "Tracks gates down to ~5,000m (Core)" },
      ],
    },
    mapZoom: {
      id: "mapZoom",
      name: "Map Zoom Optics",
      icon: "optic",
      desc: "Unlocks wider [Z] zoom steps on your top-right corner minimap while keeping strict 1:1 square blocks.",
      tiers: [
        { name: "Screen View (Base)", cost: 0, pad: 0, family: "starter" },
        { name: "Gold +6 Map Optics", cost: 28000, pad: 6, family: "gold" },
        { name: "Titanium +12 Map Optics", cost: 850000, pad: 12, family: "titanium" },
      ],
    },
  };

  const CONSUMABLES = [];

  const MISSIONS = [
    {
      id: "first_haul",
      name: "First Excavation",
      desc: "Mine and sell $150 worth of minerals at the Ore Smelter.",
      reward: 80,
      check: (s) => s.totalEarned >= 150,
    },
    {
      id: "depth_150",
      name: "Below the Clay",
      desc: "Reach 150m depth in Sandstone & Slate.",
      reward: 200,
      check: (s) => s.maxDepthM >= 150,
    },
    {
      id: "strike_silver",
      name: "Silver Vein",
      desc: "Sell at least 3 Silver ores.",
      reward: 500,
      check: (s) => (s.mineralsSold.silver || 0) >= 3,
    },
    {
      id: "gold_rush",
      name: "Gold Rush",
      desc: "Sell at least 5 Gold ores.",
      reward: 1500,
      check: (s) => (s.mineralsSold.gold || 0) >= 5,
    },
    {
      id: "depth_650",
      name: "Deep Shaft Pioneer",
      desc: "Reach 650m depth into Dark Basalt.",
      reward: 3000,
      check: (s) => s.maxDepthM >= 650,
    },
    {
      id: "diamond_hunter",
      name: "Diamond Fever",
      desc: "Sell your first Diamond.",
      reward: 8000,
      check: (s) => (s.mineralsSold.diamond || 0) >= 1,
    },
    {
      id: "magma_diver",
      name: "Into the Mantle",
      desc: "Reach 1,200m depth in the Magma Mantle.",
      reward: 20000,
      check: (s) => s.maxDepthM >= 1200,
    },
    {
      id: "heart_earth",
      name: "Heart of the Earth",
      desc: "Discover the Core Vault below 4,400m and claim the Heart Relic.",
      reward: 75000,
      check: (s) => !!s.foundHeartRelic,
    },
    {
      id: "planet_core_breaker",
      name: "Core Breaker (Final Achievement)",
      desc: "Use Drill Lv.11 to break the blazing red center of the 25-block Planet Core at 5,000m!",
      reward: 10000000,
      check: (s) => !!s.planetCoreBroken,
    },
  ];

  function getEffectiveRow(row) {
    const r = Math.max(0, Math.min(GRID_ROWS - 1, Math.floor(row)));
    return r <= 999 ? r : Math.max(0, 1998 - r);
  }

  function getEarthCellEffectiveRow(c, r, cols = GRID_COLS, centerCol = CORE_CENTER.col) {
    const dist = Math.hypot(c - centerCol, r - CORE_CENTER.row);
    if (dist <= 95) {
      return Math.max(0, Math.min(999, Math.floor(999.3 - dist)));
    }
    if (c >= 0 && c < cols && r >= 0 && r < GRID_ROWS) {
      return getEffectiveRow(r);
    }
    return Math.max(0, Math.min(999, Math.floor(999.3 - dist)));
  }

  function getCoopStripCols(maxPlayers = 2) {
    const n = Math.max(1, Math.min(6, Math.floor(Number(maxPlayers) || 1)));
    if (n <= 2) return GRID_COLS;
    return Math.round(GRID_COLS * (1 + 0.5 * (n - 2))); // 3->63, 4->84, 5->105, 6->126
  }

  function getCoopOreMultiplier(diffMult, isCoop, maxPlayers = 2, isLegacy2P = false) {
    const d = Number(diffMult) || 1.0;
    if (!isCoop) return d;
    if (isLegacy2P) return d * 2.0;
    const n = Math.max(2, Math.min(6, Math.floor(Number(maxPlayers) || 2)));
    return d * n * 1.1;
  }

  function getStratumIndexForEarthCell(c, r, cols = GRID_COLS, centerCol = CORE_CENTER.col) {
    return getStratumIndexForEffRow(getEarthCellEffectiveRow(c, r, cols, centerCol));
  }

  const ROW_STRATUM_IDX = new Uint8Array(GRID_ROWS);
  for (let row = 0; row < GRID_ROWS; row++) {
    const r = getEffectiveRow(row);
    let idx = STRATA.length - 1;
    for (let i = 0; i < STRATA.length; i++) {
      if (r <= STRATA[i].rowEnd) {
        idx = i;
        break;
      }
    }
    ROW_STRATUM_IDX[row] = idx;
  }

  function parseHexRgb(hex) {
    const h = String(hex || "").replace("#", "");
    if (h.length === 3) {
      return [
        parseInt(h[0] + h[0], 16) || 250,
        parseInt(h[1] + h[1], 16) || 204,
        parseInt(h[2] + h[2], 16) || 21,
      ];
    }
    const n = parseInt(h, 16);
    if (Number.isNaN(n)) return [250, 204, 21];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  const MINERAL_RGB = [new Uint8Array([250, 204, 21])];
  for (let i = 0; i < MINERALS.length; i++) {
    const m = MINERALS[i];
    MINERAL_RGB[m.index] = new Uint8Array(parseHexRgb(m.color));
  }

  function getCoreDepthMeters(depthM) {
    const d = Math.max(0, depthM);
    return Math.min(d, Math.max(0, 10000 - d));
  }

  function getStratumIndexForEffRow(effR) {
    const r = Math.max(0, Math.min(999, Math.floor(effR)));
    return ROW_STRATUM_IDX[r];
  }

  function getStratumIndexForRow(row) {
    const r = row > 0 ? (row >= GRID_ROWS ? GRID_ROWS - 1 : Math.floor(row)) : 0;
    return ROW_STRATUM_IDX[r];
  }

  function getStratumForRow(row) {
    return STRATA[getStratumIndexForRow(row)];
  }

  function getMineralByIndex(idx) {
    return MINERALS[idx - 1] || null;
  }

  function getRelicByIndex(idx) {
    return RELICS[idx - 1] || RELICS[0];
  }

  function getUpgradeFamily(trackId, lv = 0) {
    const tr = UPGRADE_TRACKS[trackId];
    if (!tr) return UPGRADE_FAMILIES.starter;
    const idx = Math.max(0, Math.min(tr.tiers.length - 1, Number(lv) || 0));
    const rawId = tr.tiers[idx]?.family || "starter";
    const famId = UPGRADE_FAMILY_ALIASES[rawId] || rawId;
    return UPGRADE_FAMILIES[famId] || UPGRADE_FAMILIES.starter;
  }

  const CASH_DIGIT_COLORS = ["#f8fafc", "#facc15", "#4ade80", "#38bdf8", "#f472b6"];

  function expandIntegerString(v) {
    const n = Number(v) || 0;
    let str = Math.round(Math.abs(n)).toString();
    if (/[eE]/.test(str)) {
      const m = str.match(/^(\d+)(?:\.(\d+))?[eE]\+?(-?\d+)$/);
      if (m) {
        const exp = parseInt(m[3], 10);
        const digits = m[1] + (m[2] || "");
        const decPos = m[1].length + exp;
        str = decPos >= digits.length
          ? digits + "0".repeat(decPos - digits.length)
          : decPos <= 0 ? "0" : digits.slice(0, decPos);
      }
    }
    return str;
  }

  // Item #6: < 1B uses single color (belowBillionColor); >= 1B keeps rightmost 9 digits white,
  // starts yellow at billions (g=3), then loops yellow -> green -> blue -> pink -> white (1 group) -> yellow.
  function getCashGroupColor(groupIdxFromRight, totalGroups, belowBillionColor = "#f8fafc") {
    if (totalGroups <= 3) return belowBillionColor;
    if (groupIdxFromRight <= 2) return CASH_DIGIT_COLORS[0];
    return CASH_DIGIT_COLORS[(groupIdxFromRight - 2) % CASH_DIGIT_COLORS.length];
  }

  const DRILL_WIDTH_LADDER = [1, 3, 5, 7, 11, 15, 21, 27, 35, 45, 60];

  function snapDrillWidthToLadder(w) {
    const val = Math.max(1, Number(w) || 1);
    let best = 1;
    for (let i = 0; i < DRILL_WIDTH_LADDER.length; i++) {
      if (DRILL_WIDTH_LADDER[i] <= val) best = DRILL_WIDTH_LADDER[i];
      else break;
    }
    return best;
  }

  function getSwathRange(w) {
    const n = Math.max(1, Math.floor(Number(w) || 1));
    const left = -Math.floor((n - 1) / 2);
    return { left, right: left + n - 1 };
  }

  const EARTH_CORE_RADIUS = 12; // 25-block diameter circular Earth Core (3 layers, 1 red center block)
  const MAX_SAVE_SLOTS = 10;
  const SLOTS_INDEX_KEY = "deep_miner_slots_index_v1";
  const SLOT_DATA_PREFIX = "deep_miner_slot_data_";
  const ACTIVE_SLOT_KEY = "deep_miner_active_slot_v1";
  const DEVICE_ID_KEY = "deep_miner_device_id_v1";

  const DIFFICULTY_ORDER = ["easy", "medium", "hard", "extreme", "canonical"];
  const COOP_DIFFICULTY_ORDER = ["easy", "medium", "hard"];
  const DIFFICULTIES = {
    easy: {
      id: "easy",
      name: "Easy",
      color: "#4ade80",
      oreFreqMult: 1.80,
      oreValueMult: 1.60,
      upgradeCostMult: 0.55,
      fuelUseMult: 0.65,
      rescueFee: 0.15,
      maxStage: "interstellar",
      summary: "+80% ores · +60% ore value · -45% upgrade prices · -35% fuel use · Full Solar System",
      lostHint: null,
    },
    medium: {
      id: "medium",
      name: "Medium",
      color: "#38bdf8",
      oreFreqMult: 1.45,
      oreValueMult: 1.30,
      upgradeCostMult: 0.72,
      fuelUseMult: 0.80,
      rescueFee: 0.25,
      maxStage: "interstellar",
      summary: "+45% ores · +30% ore value · -28% upgrade prices · -20% fuel use · Full Solar System",
      lostHint: null,
    },
    hard: {
      id: "hard",
      name: "Hard",
      color: "#facc15",
      oreFreqMult: 1.22,
      oreValueMult: 1.15,
      upgradeCostMult: 0.85,
      fuelUseMult: 0.90,
      rescueFee: 0.30,
      maxStage: "interstellar",
      summary: "+22% ores · +15% ore value · -15% upgrade prices · -10% fuel use · Full Solar System",
      lostHint: null,
    },
    extreme: {
      id: "extreme",
      name: "Extreme",
      color: "#f97316",
      oreFreqMult: 1.10,
      oreValueMult: 1.05,
      upgradeCostMult: 0.92,
      fuelUseMult: 0.95,
      rescueFee: 0.35,
      maxStage: "interstellar",
      summary: "+10% ores · +5% ore value · -8% upgrade prices · -5% fuel use · Full Solar System",
      lostHint: null,
    },
    canonical: {
      id: "canonical",
      name: "Canonical",
      color: "#f43f5e",
      oreFreqMult: 1.0,
      oreValueMult: 1.0,
      upgradeCostMult: 1.0,
      fuelUseMult: 1.0,
      rescueFee: 0.35,
      maxStage: "interstellar",
      summary: "Original hardcore balance, in which the game is intended to be played · Ironman auto-save",
      lostHint: null,
    },
  };

  window.MinerApp = window.MinerApp || {};
  window.MinerApp.Config = {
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
    AUDIO_PREFS_KEY,
    AUTO_SAVE_PREF_KEY,
    MAX_SAVE_SLOTS,
    SLOTS_INDEX_KEY,
    SLOT_DATA_PREFIX,
    ACTIVE_SLOT_KEY,
    DEVICE_ID_KEY,
    CASH_DIGIT_COLORS,
    expandIntegerString,
    getCashGroupColor,
    DRILL_WIDTH_LADDER,
    snapDrillWidthToLadder,
    getSwathRange,
    DIFFICULTY_ORDER,
    COOP_DIFFICULTY_ORDER,
    DIFFICULTIES,
    API_BASE,
    IS_LOCALHOST,
    IS_TEST_MODE,
    IS_V1_TEST_MODE,
    IS_FULL_SANDBOX_TEST,
    IS_UNLOCK_ALL_TEST,
    TEST_DEFAULT_CASH,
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
    TILE,
    TELEPORT_GATES,
    STRATA,
    MINERALS,
    MINERAL_RGB,
    RELICS,
    SURFACE_BUILDINGS,
    UPGRADE_FAMILIES,
    UPGRADE_FAMILY_ALIASES,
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
  };
})();
