(function () {
  "use strict";

  const C = window.MinerApp.Config;
  const { TILE } = C;

  const EARTH_R = 999;
  const EARTH_SOLID_R = 999.3;
  const EARTH_COLLISION_R = EARTH_SOLID_R;
  const AU_BLOCKS = 23481000; // 1 AU = 149,597,871 km / 6,371 km * 1000 blocks
  const EARTH_SX = AU_BLOCKS;
  const EARTH_SY = 0;
  const EARTH_CX = 20;
  const EARTH_CY = 999;

  function getEarthRadialRow(c, r) {
    const dist = Math.hypot(c - EARTH_CX, r - EARTH_CY);
    return Math.max(0, Math.min(999, Math.floor(EARTH_SOLID_R - dist)));
  }

  const EARTH_BASE_MAX_SPEED = 14.5;

  function getMaxDrillWidthForRadius(radius, id = "") {
    if (id === "sun") return 60;
    if (id === "jupiter") return 35;
    if (id === "saturn") return 27;
    if (id === "uranus" || id === "neptune") return 21;
    if (id === "earth") return 5;
    if (id === "venus") return 7;
    if (id === "mars" || id === "mercury") return 5;
    if (id === "moon" || id === "pluto") return 3;
    if (radius < 60) return 1;
    if (radius < 350) return 3;
    if (radius < 1500) return 5;
    if (radius < 6000) return 21;
    if (radius < 50000) return 27;
    return 60;
  }

  function getBodySpeedCaps(body) {
    if (!body) return { surfaceMax: 88, undergroundMax: 24 };
    const id = body.id;
    if (id === "sun") return { surfaceMax: 320, undergroundMax: 88 };
    if (id === "jupiter") return { surfaceMax: 210, undergroundMax: 58 };
    if (id === "saturn") return { surfaceMax: 190, undergroundMax: 52 };
    if (id === "uranus" || id === "neptune") return { surfaceMax: 140, undergroundMax: 38 };
    if (id === "earth" || id === "venus") return { surfaceMax: 88, undergroundMax: 24 };
    if (id === "mars") return { surfaceMax: 64, undergroundMax: 18 };
    if (id === "mercury") return { surfaceMax: 52, undergroundMax: 15 };
    if (id === "moon" || id === "pluto" || body.radius >= 150) return { surfaceMax: 42, undergroundMax: 12 };
    if (body.radius >= 40) return { surfaceMax: 24, undergroundMax: 7 };
    return { surfaceMax: 16, undergroundMax: 5 };
  }

  function getMaxSpeedForBody(body) {
    return getBodySpeedCaps(body).surfaceMax;
  }

  const GRAVITY_UNIT = 6.0; // 1.0g = 6.0 blk/s^2 (slower, smoother liftoff & orbital feel)
  const SAFE_LANDING_SPEED = 8.5;
  const FATAL_LANDING_SPEED = 22.0;
  const WARP_STEPS = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2000];

  function hash32(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function coordHash(seed, bodyIdx, c, r) {
    let h = (seed ^ Math.imul(bodyIdx + 1, 374761393)) >>> 0;
    h ^= Math.imul(c + 200000, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    h ^= Math.imul(r + 200000, 2246822519);
    h = Math.imul(h ^ (h >>> 16), 3266489917) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
  }

  function kmToBlocks(km) {
    return (km / 6371) * EARTH_R;
  }

  // Real Solar System Planets, Dwarf Planet Pluto & Sun at strict 1:1 scale (1 R_Earth = 1000 blocks)
  const SOLAR_BODIES = [];
  const BODY_BY_ID = Object.create(null);
  const MOONS_BY_PARENT = Object.create(null);

  function registerBody(def) {
    def.idx = SOLAR_BODIES.length;
    SOLAR_BODIES.push(def);
    BODY_BY_ID[def.id] = def;
    if (def.parentId) {
      if (!MOONS_BY_PARENT[def.parentId]) MOONS_BY_PARENT[def.parentId] = [];
      def.moonRank = MOONS_BY_PARENT[def.parentId].length;
      MOONS_BY_PARENT[def.parentId].push(def);
    }
    return def;
  }

  function addPlanet(id, name, orbitAu, angleRad, kmRadius, g0, opts) {
    const orbitBlocks = orbitAu * AU_BLOCKS;
    const radius = id === "earth" ? EARTH_R : Math.max(180, Math.round(kmToBlocks(kmRadius)));
    const collisionRadius = id === "earth" ? EARTH_SOLID_R : radius - 0.05;
    const maxDrillWidth = getMaxDrillWidthForRadius(radius, id);
    return registerBody({
      id,
      name,
      kind: opts.kind || "planet",
      parentId: null,
      orbitAu,
      orbitBlocks,
      angleRad,
      sx: Math.round(Math.cos(angleRad) * orbitBlocks),
      sy: Math.round(Math.sin(angleRad) * orbitBlocks),
      radius,
      collisionRadius,
      maxDrillWidth,
      g0,
      tempC: opts.tempC || 20,
      color: opts.color,
      coreColor: opts.coreColor || "#ff5500",
      crustColor: opts.crustColor || opts.color,
      mantleColor: opts.mantleColor || "#334155",
      atmoColor: opts.atmoColor || null,
      hasRings: !!opts.hasRings,
      ringInner: opts.ringInner || 0,
      ringOuter: opts.ringOuter || 0,
      radRadius: opts.radRadius || 0,
      surfaceDrillLv: opts.surfaceDrillLv,
      coreDrillLv: opts.coreDrillLv,
      unlockKey: opts.unlockKey || id,
      minerals: opts.minerals || [],
      coreRewardCash: opts.coreRewardCash || 0,
    });
  }

  // Build Sun + 8 Planets + Pluto (Strict campaign ladder: Moon -> Mars -> Venus -> Mercury -> Jupiter -> Saturn -> Uranus -> Neptune -> Pluto -> Sun)
  addPlanet("sun", "The Sun", 0, 0, 696340, 27.9, {
    kind: "star",
    tempC: 5500,
    color: "#fbbf24",
    crustColor: "#f59e0b",
    mantleColor: "#dc2626",
    coreColor: "#fef08a",
    atmoColor: "rgba(255, 160, 20, 0.35)",
    radRadius: 0,
    surfaceDrillLv: 44,
    coreDrillLv: 50,
    minerals: [54, 55, 56, 57, 58, 59, 60],
    coreRewardCash: 250000000000000000,
  });

  addPlanet("mercury", "Mercury", 0.387, -0.44, 2439.7, 0.38, {
    tempC: 167,
    color: "#a8a29e",
    crustColor: "#78716c",
    mantleColor: "#44403c",
    surfaceDrillLv: 20,
    coreDrillLv: 22,
    minerals: [30, 31, 32],
    coreRewardCash: 380000000000,
  });

  addPlanet("venus", "Venus", 0.723, 0.24, 6051.8, 0.90, {
    tempC: 464,
    color: "#facc15",
    crustColor: "#ca8a04",
    mantleColor: "#713f12",
    atmoColor: "rgba(250, 204, 21, 0.25)",
    surfaceDrillLv: 17,
    coreDrillLv: 19,
    minerals: [27, 28, 29],
    coreRewardCash: 68000000000,
  });

  addPlanet("earth", "Earth", 1.0, 0.0, 6371.0, 1.0, {
    tempC: 15,
    color: "#3b82f6",
    crustColor: "#6e4726",
    mantleColor: "#334155",
    atmoColor: "rgba(56, 189, 248, 0.25)",
    surfaceDrillLv: 1,
    coreDrillLv: 11,
    minerals: [1, 2, 3],
    coreRewardCash: 0,
  });

  addPlanet("mars", "Mars", 1.524, 0.31, 3389.5, 0.38, {
    tempC: -63,
    color: "#ea580c",
    crustColor: "#9a3412",
    mantleColor: "#431407",
    atmoColor: "rgba(234, 88, 12, 0.2)",
    surfaceDrillLv: 14,
    coreDrillLv: 16,
    minerals: [24, 25, 26],
    coreRewardCash: 16000000000,
  });

  addPlanet("jupiter", "Jupiter", 5.204, -0.29, 69911, 2.53, {
    tempC: -110,
    color: "#e07a5f",
    crustColor: "#b45309",
    mantleColor: "#7c2d12",
    atmoColor: "rgba(251, 146, 60, 0.24)",
    surfaceDrillLv: 23,
    coreDrillLv: 27,
    minerals: [33, 34, 35, 36, 37],
    coreRewardCash: 7500000000000,
  });

  addPlanet("saturn", "Saturn", 9.582, 0.43, 58232, 1.07, {
    tempC: -140,
    color: "#e9c46a",
    crustColor: "#d97706",
    mantleColor: "#78350f",
    atmoColor: "rgba(233, 196, 106, 0.22)",
    hasRings: true,
    ringInner: 11500,
    ringOuter: 21500,
    surfaceDrillLv: 28,
    coreDrillLv: 32,
    minerals: [38, 39, 40, 41, 42],
    coreRewardCash: 150000000000000,
  });

  addPlanet("uranus", "Uranus", 19.201, -0.56, 25362, 0.89, {
    tempC: -195,
    color: "#22d3ee",
    crustColor: "#0891b2",
    mantleColor: "#164e63",
    atmoColor: "rgba(34, 211, 238, 0.22)",
    hasRings: true,
    ringInner: 6000,
    ringOuter: 8200,
    surfaceDrillLv: 33,
    coreDrillLv: 36,
    minerals: [43, 44, 45, 46],
    coreRewardCash: 1200000000000000,
  });

  addPlanet("neptune", "Neptune", 30.047, 0.65, 24622, 1.14, {
    tempC: -200,
    color: "#3b82f6",
    crustColor: "#1d4ed8",
    mantleColor: "#172554",
    atmoColor: "rgba(59, 130, 246, 0.24)",
    surfaceDrillLv: 37,
    coreDrillLv: 40,
    minerals: [47, 48, 49, 50],
    coreRewardCash: 7500000000000000,
  });

  addPlanet("pluto", "Pluto", 39.482, -0.71, 1188.3, 0.063, {
    kind: "dwarf",
    tempC: -229,
    color: "#c084fc",
    crustColor: "#6b21a8",
    mantleColor: "#3b0764",
    surfaceDrillLv: 41,
    coreDrillLv: 43,
    minerals: [51, 52, 53],
    coreRewardCash: 55000000000000000,
  });

  function getBodyCoreRadius(body) {
    if (!body || body.id === "earth") return 12; // 25-block diameter Earth Core
    const raw = Math.round(12 * ((body.radius || 100) / 999));
    return raw < 2 ? 1.45 : raw; // Min diameter = 3 (always 3 layers!)
  }

  function getCoreLayerSub(dc, dr, coreR) {
    if (dc === 0 && dr === 0) return 3; // Strictly 1 single blazing red center block!
    const d = Math.hypot(dc, dr);
    if (coreR <= 1.6) {
      if (d <= 1.05) return 2; // 4 orthogonal orange blocks on 3x3 min core
      if (d <= 1.5) return 1;  // 4 diagonal yellow blocks on 3x3 min core
      return 0;
    }
    if (d <= coreR * 0.5 + 0.1) return 2;
    if (d <= coreR + 0.25) return 1;
    return 0;
  }

  // Helper to attach moons to planets (1:1 distance & radius, min playable R = 15..28 blocks)
  let _nextGlobalMoonIdx = 0;
  function addMoon(parentId, id, name, kmRadius, kmOrbit, opts = {}) {
    const parent = BODY_BY_ID[parentId];
    const h = hash32(id);
    const rawR = Math.round(kmToBlocks(kmRadius));
    const radius = rawR >= 15 ? rawR : 15 + (h % 14); // 15..28 blk radius (30..56 width for tiny moons)
    const minOrbit = parent.radius + radius + 160;
    const rawOrbit = Math.round(kmToBlocks(kmOrbit));
    const orbitBlocks = Math.max(minOrbit, rawOrbit);
    const rank = (MOONS_BY_PARENT[parentId] || []).length;
    const globalMoonIdx = _nextGlobalMoonIdx++;

    let sx, sy;
    if (opts.fixedPos) {
      sx = opts.fixedPos.sx;
      sy = opts.fixedPos.sy;
    } else {
      // Golden-angle spread around parent so dense moon systems never overlap
      const ang = (rank * 2.3999632 + (h % 628) / 100) % (Math.PI * 2);
      sx = Math.round(parent.sx + Math.cos(ang) * orbitBlocks);
      sy = Math.round(parent.sy + Math.sin(ang) * orbitBlocks);
    }
    parent.maxMoonOrbit = Math.max(parent.maxMoonOrbit || 0, Math.hypot(sx - parent.sx, sy - parent.sy) + radius);

    const g0 = opts.g0 != null ? opts.g0 : Math.max(0.03, Math.min(0.32, (kmRadius / 6371) * 0.45));
    const hasExclusive = id !== "moon" && (
      ["phobos", "deimos", "jup_m_0", "jup_m_1", "sat_m_0", "sat_m_1", "nep_m_0", "plu_m_0"].includes(id) ||
      (h % 5 === 0)
    );
    return registerBody({
      id,
      name,
      kind: "moon",
      parentId,
      orbitAu: parent.orbitAu,
      orbitBlocks,
      sx,
      sy,
      radius,
      collisionRadius: radius - 0.05,
      maxDrillWidth: getMaxDrillWidthForRadius(radius, id),
      globalMoonIdx,
      g0,
      hasExclusiveOre: hasExclusive,
      tempC: opts.tempC != null ? opts.tempC : parent.tempC,
      color: opts.color || "#cbd5e1",
      crustColor: opts.crustColor || "#64748b",
      mantleColor: opts.mantleColor || "#334155",
      coreColor: opts.coreColor || "#f59e0b",
      atmoColor: opts.atmoColor || null,
      surfaceDrillLv: opts.surfaceDrillLv != null ? opts.surfaceDrillLv : null, // dynamic if null!
      coreDrillLv: opts.coreDrillLv != null ? opts.coreDrillLv : null,
      minerals: opts.minerals || (parent.minerals ? parent.minerals.slice(0, radius < 60 ? 2 : 3) : [21]),
      coreRewardCash: opts.coreRewardCash || Math.round(parent.coreRewardCash * 0.35),
      fixedLockOffset: opts.fixedLockOffset != null ? opts.fixedLockOffset : null,
    });
  }

  // Earth: 1 Moon (60,336 blocks North-slightly-East of Earth so straight up launch aims right at it)
  addMoon("earth", "moon", "The Moon", 1737.4, 384400, {
    fixedPos: { sx: EARTH_SX + 9000, sy: EARTH_SY - 59665 },
    g0: 0.165,
    tempC: -20,
    color: "#cbd5e1",
    crustColor: "#64748b",
    mantleColor: "#1e293b",
    coreColor: "#7dd3fc",
    surfaceDrillLv: 11,
    coreDrillLv: 13,
    minerals: [21, 22, 23],
    coreRewardCash: 3600000000,
    fixedLockOffset: 0,
  });

  // Mars: 2 Moons (Phobos drillable on Mars arrival Lv.14; Deimos locked until Jupiter Lv.23+!)
  addMoon("mars", "phobos", "Phobos", 11.27, 9377, {
    g0: 0.04,
    color: "#a16207",
    crustColor: "#78350f",
    minerals: [25, 24],
    fixedLockOffset: 0,
  });
  addMoon("mars", "deimos", "Deimos", 6.2, 23460, {
    g0: 0.035,
    color: "#7c2d12",
    crustColor: "#451a03",
    minerals: [33, 32],
    fixedLockOffset: 9, // Lv.14 + 9 = Lv.23 (Jupiter+ drill!)
  });

  // Jupiter: 95 Moons
  const jupNamed = [
    ["Io", 1821.6, 421700, { color: "#facc15", crustColor: "#a16207", minerals: [33, 34, 35], fixedLockOffset: 0 }],
    ["Europa", 1560.8, 670900, { color: "#e0f2fe", crustColor: "#0284c7", minerals: [35, 36, 37] }],
    ["Ganymede", 2634.1, 1070400, { color: "#94a3b8", crustColor: "#475569", minerals: [34, 35, 36] }],
    ["Callisto", 2410.3, 1882700, { color: "#64748b", crustColor: "#334155", minerals: [35, 36, 37] }],
    ["Amalthea", 83.5, 181365], ["Himalia", 85, 11461000], ["Elara", 43, 11741000],
    ["Pasiphae", 30, 23624000], ["Sinope", 19, 23939000], ["Lysithea", 18, 11717000],
    ["Carme", 23, 23404000], ["Ananke", 14, 21276000], ["Leda", 10, 11165000],
    ["Thebe", 49.3, 221889], ["Adrastea", 8.2, 129000], ["Metis", 21.5, 128000],
    ["Callirrhoe", 4.5, 24102000], ["Themisto", 4, 7284000], ["Megaclite", 2.7, 23493000],
    ["Taygete", 2.5, 23280000], ["Chaldene", 1.9, 23100000], ["Harpalyke", 2.2, 20858000],
    ["Kalyke", 2.6, 23566000], ["Iocaste", 2.6, 21061000], ["Erinome", 1.6, 23196000],
    ["Isonoe", 1.9, 23155000], ["Praxidike", 3.4, 20907000], ["Autonoe", 2, 24046000],
    ["Thyone", 2, 20939000], ["Hermippe", 2, 21131000], ["Aitne", 1.5, 23229000],
    ["Eurydome", 1.5, 22865000], ["Euanthe", 1.5, 20797000], ["Euporie", 1, 19304000],
    ["Orthosie", 1, 20720000], ["Sponde", 1, 23487000], ["Kale", 1, 23217000],
    ["Pasithee", 1, 23004000], ["Hegemone", 1.5, 23947000], ["Mneme", 1, 21069000],
    ["Aoede", 2, 23981000], ["Thelxinoe", 1, 21162000], ["Arche", 1.5, 22931000],
    ["Kallichore", 1, 24043000], ["Helike", 2, 21263000], ["Carpo", 1.5, 16989000],
    ["Eukelade", 2, 23661000], ["Cyllene", 1, 23951000], ["Kore", 1, 24011000],
    ["Herse", 1, 22992000], ["Dia", 2, 12118000], ["Ersa", 1.5, 11483000],
    ["Pandia", 1.5, 11525000], ["Valetudo", 0.5, 18928000], ["Philophrosyne", 1, 22820000],
    ["Eupheme", 1, 21199000],
  ];
  for (let i = 0; i < 95; i++) {
    const entry = jupNamed[i];
    if (entry) {
      addMoon("jupiter", `jup_m_${i}`, entry[0], entry[1], entry[2], entry[3] || { minerals: [34, 35, 36] });
    } else {
      addMoon("jupiter", `jup_m_${i}`, `J-${i + 1}`, 1.2 + (i % 3), 21000000 + i * 95000, { minerals: [36, 37, 38] });
    }
  }

  // Saturn: 146 Moons
  const satNamed = [
    ["Titan", 2574.7, 1221870, { color: "#f59e0b", crustColor: "#b45309", minerals: [38, 39, 40], fixedLockOffset: 0 }],
    ["Enceladus", 252.1, 237948, { color: "#e0f2fe", crustColor: "#38bdf8", minerals: [39, 40, 41] }],
    ["Rhea", 763.8, 527108], ["Iapetus", 734.5, 3560820], ["Dione", 561.4, 377396],
    ["Tethys", 531.1, 294619], ["Mimas", 198.2, 185539], ["Hyperion", 135, 1481009],
    ["Phoebe", 106.5, 12960000], ["Janus", 89.5, 151472], ["Epimetheus", 58.1, 151422],
    ["Prometheus", 43.1, 139380], ["Pandora", 40.7, 141720], ["Helene", 17.6, 377396],
    ["Telesto", 12.4, 294619], ["Calypso", 10.7, 294619], ["Atlas", 15.1, 137670],
    ["Pan", 14.1, 133584], ["Daphnis", 3.8, 136505], ["Ymir", 9, 23140000],
    ["Paaliaq", 11, 15200000], ["Tarvos", 7.5, 17983000], ["Ijiraq", 6, 11124000],
    ["Suttungr", 3.5, 19459000], ["Kiviuq", 8, 11111000], ["Mundilfari", 3.5, 18628000],
    ["Albiorix", 16, 16182000], ["Skathi", 4, 15540000], ["Erriapus", 5, 17343000],
    ["Siarnaq", 20, 17531000], ["Thrymr", 3.5, 20474000], ["Narvi", 3.5, 19007000],
    ["Methone", 1.6, 194440], ["Pallene", 2.5, 212280], ["Polydeuces", 1.3, 377396],
    ["Aegir", 3, 20751000], ["Bebhionn", 3, 17119000], ["Bergelmir", 3, 19336000],
    ["Bestla", 3.5, 20192000], ["Farbauti", 2.5, 20377000], ["Fenrir", 2, 22454000],
    ["Fornjot", 3, 25146000], ["Hati", 3, 19846000], ["Hyrrokkin", 4, 18437000],
    ["Kari", 3.5, 22089000], ["Loge", 3, 23058000], ["Skoll", 3, 17665000],
    ["Surtur", 3, 22704000], ["Anthe", 0.9, 197700], ["Jarnsaxa", 3, 18811000],
    ["Greip", 3, 18206000], ["Tarqeq", 3.5, 18009000], ["Aegaeon", 0.3, 167500],
  ];
  for (let i = 0; i < 146; i++) {
    const entry = satNamed[i];
    if (entry) {
      addMoon("saturn", `sat_m_${i}`, entry[0], entry[1], entry[2], entry[3] || { minerals: [39, 40, 41] });
    } else {
      addMoon("saturn", `sat_m_${i}`, `S-${i + 1}`, 1.2 + (i % 4), 17500000 + i * 75000, { minerals: [41, 42, 43] });
    }
  }

  // Uranus: 28 Moons
  const uraNamed = [
    ["Miranda", 235.8, 129390, { color: "#7dd3fc", crustColor: "#0284c7", minerals: [43, 44], fixedLockOffset: 0 }],
    ["Ariel", 578.9, 191020], ["Umbriel", 584.7, 266000],
    ["Titania", 788.4, 435910], ["Oberon", 761.4, 583520],
    ["Cordelia", 20.1, 49770], ["Ophelia", 21.4, 53790], ["Bianca", 25.7, 59170],
    ["Cressida", 39.8, 61780], ["Desdemona", 32, 62680], ["Juliet", 46.8, 64350],
    ["Portia", 67.6, 66090], ["Rosalind", 36, 69940], ["Belinda", 45, 75260],
    ["Puck", 81, 86010], ["Caliban", 36, 7231000], ["Sycorax", 78.5, 12179000],
    ["Prospero", 25, 16256000], ["Setebos", 24, 17418000], ["Stephano", 16, 8004000],
    ["Trinculo", 9.5, 8504000], ["Francisco", 11, 4276000], ["Margaret", 10, 14345000],
    ["Ferdinand", 10, 20901000], ["Perdita", 15, 76417], ["Mab", 12, 97736],
    ["Cupid", 9, 74392], ["U-28", 4, 7000000],
  ];
  for (let i = 0; i < 28; i++) {
    const entry = uraNamed[i];
    addMoon("uranus", `ura_m_${i}`, entry[0], entry[1], entry[2], entry[3] || { minerals: [44, 45, 46] });
  }

  // Neptune: 16 Moons
  const nepNamed = [
    ["Triton", 1353.4, 354759, { color: "#93c5fd", crustColor: "#1d4ed8", minerals: [47, 48], fixedLockOffset: 0 }],
    ["Proteus", 210, 117647], ["Nereid", 178.5, 5513818], ["Larissa", 97, 73548],
    ["Galatea", 87.4, 61953], ["Despina", 75, 52526], ["Thalassa", 41, 50075],
    ["Naiad", 33, 48227], ["Halimede", 31, 15728000], ["Psamathe", 20, 46695000],
    ["Sao", 22, 22422000], ["Laomedeia", 21, 23571000], ["Neso", 30, 48387000],
    ["Hippocamp", 17.4, 105283], ["N-15", 24, 21900000], ["N-16", 14, 46500000],
  ];
  for (let i = 0; i < 16; i++) {
    const entry = nepNamed[i];
    addMoon("neptune", `nep_m_${i}`, entry[0], entry[1], entry[2], entry[3] || { minerals: [48, 49, 50] });
  }

  // Pluto: 5 Moons
  const pluNamed = [
    ["Charon", 606, 19591, { color: "#d8b4fe", crustColor: "#7e22ce", minerals: [51, 52], fixedLockOffset: 0 }],
    ["Styx", 5.5, 42656, { minerals: [52, 53] }],
    ["Nix", 20, 48694, { minerals: [52, 53] }],
    ["Kerberos", 7, 57783, { minerals: [52, 53] }],
    ["Hydra", 23, 64738, { minerals: [52, 53] }],
  ];
  for (let i = 0; i < 5; i++) {
    const entry = pluNamed[i];
    addMoon("pluto", `plu_m_${i}`, entry[0], entry[1], entry[2], entry[3] || { minerals: [52, 53] });
  }

  const PRIMARY_BODIES = SOLAR_BODIES.filter((b) => !b.parentId);

  function getBody(id) {
    return BODY_BY_ID[id] || BODY_BY_ID.earth;
  }

  // Deterministic randomized moon drill locks:
  // - 1st major moon always drillable on arrival (rank 0)
  // - Jupiter: 82%+ locked above Jupiter's drills (Lv.28..39)
  // - Saturn: 76%+ locked above Saturn's drills (Lv.33..45)
  // - Lv.50 unlocks 100% of moons!
  function getBodySurfaceDrillLv(body, seed) {
    if (!body) return 1;
    if (body.surfaceDrillLv != null) return body.surfaceDrillLv;
    const parent = body.parentId ? getBody(body.parentId) : null;
    const baseLv = parent ? parent.surfaceDrillLv : 11;
    if (body.moonRank === 0) return baseLv;
    const h = hash32(`${seed || 1337}::moonlock::${body.id}`);
    if (body.fixedLockOffset != null) {
      return Math.min(50, baseLv + body.fixedLockOffset);
    }
    if (body.parentId === "jupiter") {
      if ((h % 100) < 82) return 28 + (h % 12); // 28..39 (beyond Jupiter's Lv.23..27!)
      return 24 + (h % 4); // 24..27
    }
    if (body.parentId === "saturn") {
      if ((h % 100) < 76) return 33 + (h % 13); // 33..45 (beyond Saturn's Lv.28..32!)
      return 29 + (h % 4); // 29..32
    }
    const maxExtra = Math.max(2, 51 - baseLv);
    return Math.min(50, baseLv + (h % maxExtra));
  }

  function getBodyCoreDrillLv(body, seed) {
    if (!body) return 11;
    if (body.coreDrillLv != null) return body.coreDrillLv;
    return Math.min(50, getBodySurfaceDrillLv(body, seed) + 2);
  }

  // 40 Cosmic Multi-Slot Minerals (IDs 21..60) — 1 unique ore per rock layer across all 10 campaign bodies!
  // Campaign: Moon(3) -> Mars(3) -> Venus(3) -> Mercury(3) -> Jupiter(5) -> Saturn(5) -> Uranus(4) -> Neptune(4) -> Pluto(3) -> Sun(7)
  const SPACE_MINERALS = [
    // Moon (3 layers: Lv.11..13, +40% spawn density, balanced prices for smoothed Lunar ladder)
    { index: 21, id: "lunar_quartz", name: "Lunar Selenite", color: "#e2e8f0", shineColor: "#ffffff", edgeColor: "#64748b", value: 4400000, hardnessMult: 7.5, slots: 2, body: "moon", minDrillLv: 11, shape: "crystal" },
    { index: 22, id: "helium3", name: "Helium-3 Isotope", color: "#38bdf8", shineColor: "#bae6fd", edgeColor: "#0284c7", value: 13500000, hardnessMult: 9.0, slots: 3, body: "moon", minDrillLv: 12, shape: "prism" },
    { index: 23, id: "lunar_pearl", name: "Mare Tranquil Pearl", color: "#a5f3fc", shineColor: "#ecfeff", edgeColor: "#0891b2", value: 38000000, hardnessMult: 11.0, slots: 4, body: "moon", minDrillLv: 13, shape: "singularity" },

    // Mars (3 layers: Lv.14..16, smoothed into Venus)
    { index: 24, id: "martian_hematite", name: "Martian Hematite", color: "#fb923c", shineColor: "#ffedd5", edgeColor: "#9a3412", value: 62000000, hardnessMult: 13.0, slots: 4, body: "mars", minDrillLv: 14, shape: "bar" },
    { index: 25, id: "mars_rust_opal", name: "Valles Rust Opal", color: "#f97316", shineColor: "#fed7aa", edgeColor: "#7c2d12", value: 115000000, hardnessMult: 15.0, slots: 4, body: "mars", minDrillLv: 15, shape: "octa" },
    { index: 26, id: "phobian_iron", name: "Olympus Craterite", color: "#ef4444", shineColor: "#fecaca", edgeColor: "#991b1b", value: 210000000, hardnessMult: 17.5, slots: 5, body: "mars", minDrillLv: 16, shape: "crystal" },

    // Venus (3 layers: Lv.17..19)
    { index: 27, id: "sulfur_diamond", name: "Sulfur Diamond", color: "#facc15", shineColor: "#fef9c3", edgeColor: "#a16207", value: 310000000, hardnessMult: 20.0, slots: 5, body: "venus", minDrillLv: 17, shape: "octa" },
    { index: 28, id: "venus_acid_topaz", name: "Aphrodite Topaz", color: "#eab308", shineColor: "#fef08a", edgeColor: "#854d0e", value: 540000000, hardnessMult: 22.5, slots: 5, body: "venus", minDrillLv: 18, shape: "prism" },
    { index: 29, id: "pyro_emerald", name: "Venusian Pyro-Gem", color: "#84cc16", shineColor: "#ecfccb", edgeColor: "#4d7c0f", value: 920000000, hardnessMult: 25.5, slots: 6, body: "venus", minDrillLv: 19, shape: "crown" },

    // Mercury (3 layers: Lv.20..22)
    { index: 30, id: "hermium", name: "Hermium Core Alloy", color: "#d6d3d1", shineColor: "#fafaf9", edgeColor: "#57534e", value: 1600000000, hardnessMult: 29.0, slots: 6, body: "mercury", minDrillLv: 20, shape: "bar" },
    { index: 31, id: "solaris_ash", name: "Sun-Baked Iridium", color: "#f59e0b", shineColor: "#fde68a", edgeColor: "#b45309", value: 3900000000, hardnessMult: 33.0, slots: 7, body: "mercury", minDrillLv: 21, shape: "star" },
    { index: 32, id: "mercurian_core_gem", name: "Caloris Star-Pearl", color: "#fdba74", shineColor: "#fff7ed", edgeColor: "#9a3412", value: 9500000000, hardnessMult: 37.0, slots: 7, body: "mercury", minDrillLv: 22, shape: "singularity" },

    // Jupiter (5 layers: Lv.23..27)
    { index: 33, id: "metallic_h", name: "Metallic Hydrogen", color: "#fb7185", shineColor: "#ffe4e6", edgeColor: "#9f1239", value: 14000000000, hardnessMult: 41.0, slots: 7, body: "jupiter", minDrillLv: 23, shape: "prism" },
    { index: 34, id: "jovian_band_amber", name: "Red-Spot Amber", color: "#f97316", shineColor: "#ffedd5", edgeColor: "#9a3412", value: 24000000000, hardnessMult: 44.0, slots: 8, body: "jupiter", minDrillLv: 24, shape: "bar" },
    { index: 35, id: "ionian_brim", name: "Ionian Sulfur Opal", color: "#fde047", shineColor: "#fefce8", edgeColor: "#854d0e", value: 42000000000, hardnessMult: 47.0, slots: 8, body: "jupiter", minDrillLv: 25, shape: "octa" },
    { index: 36, id: "ganymede_shard", name: "Ganymede Quartz", color: "#38bdf8", shineColor: "#e0f2fe", edgeColor: "#0369a1", value: 72000000000, hardnessMult: 50.0, slots: 8, body: "jupiter", minDrillLv: 26, shape: "star" },
    { index: 37, id: "europan_ice", name: "Europan Abyss Gem", color: "#67e8f9", shineColor: "#ecfeff", edgeColor: "#155e75", value: 120000000000, hardnessMult: 54.0, slots: 9, body: "jupiter", minDrillLv: 27, shape: "crystal" },

    // Saturn (5 layers: Lv.28..32)
    { index: 38, id: "ring_sapphire", name: "Ring-Ice Sapphire", color: "#eab308", shineColor: "#fef08a", edgeColor: "#713f12", value: 210000000000, hardnessMult: 58.0, slots: 9, body: "saturn", minDrillLv: 28, shape: "prism" },
    { index: 39, id: "saturn_hex_opal", name: "Hexagon Storm Opal", color: "#fbbf24", shineColor: "#fef3c7", edgeColor: "#92400e", value: 380000000000, hardnessMult: 62.0, slots: 9, body: "saturn", minDrillLv: 29, shape: "octa" },
    { index: 40, id: "titan_amber", name: "Titanian Methane Amber", color: "#d97706", shineColor: "#fde68a", edgeColor: "#78350f", value: 680000000000, hardnessMult: 66.0, slots: 10, body: "saturn", minDrillLv: 30, shape: "crown" },
    { index: 41, id: "enceladus_pearl", name: "Enceladus Geyser Gem", color: "#bae6fd", shineColor: "#ffffff", edgeColor: "#0284c7", value: 1180000000000, hardnessMult: 70.0, slots: 10, body: "saturn", minDrillLv: 31, shape: "crystal" },
    { index: 42, id: "cassini_opal", name: "Cassini Halo Opal", color: "#fde68a", shineColor: "#fefce8", edgeColor: "#92400e", value: 2050000000000, hardnessMult: 74.0, slots: 10, body: "saturn", minDrillLv: 32, shape: "star" },

    // Uranus (4 layers: Lv.33..36)
    { index: 43, id: "uranian_diamond", name: "Uranian Cryo-Diamond", color: "#22d3ee", shineColor: "#cffafe", edgeColor: "#0e7490", value: 3500000000000, hardnessMult: 79.0, slots: 10, body: "uranus", minDrillLv: 33, shape: "octa" },
    { index: 44, id: "ariel_frost", name: "Ariel Frost Crystal", color: "#67e8f9", shineColor: "#ecfeff", edgeColor: "#0891b2", value: 5800000000000, hardnessMult: 84.0, slots: 11, body: "uranus", minDrillLv: 34, shape: "prism" },
    { index: 45, id: "titania_quartz", name: "Titania Ice Quartz", color: "#7dd3fc", shineColor: "#f0f9ff", edgeColor: "#0369a1", value: 9400000000000, hardnessMult: 89.0, slots: 11, body: "uranus", minDrillLv: 35, shape: "star" },
    { index: 46, id: "miranda_shard", name: "Miranda Iceheart", color: "#38bdf8", shineColor: "#e0f2fe", edgeColor: "#075985", value: 15000000000000, hardnessMult: 94.0, slots: 11, body: "uranus", minDrillLv: 36, shape: "crystal" },

    // Neptune (4 layers: Lv.37..40)
    { index: 47, id: "triton_core", name: "Neptunian Deep Azure", color: "#60a5fa", shineColor: "#dbeafe", edgeColor: "#1e40af", value: 24000000000000, hardnessMult: 100.0, slots: 11, body: "neptune", minDrillLv: 37, shape: "singularity" },
    { index: 48, id: "neptune_dark_sapphire", name: "Dark-Spot Sapphire", color: "#2563eb", shineColor: "#bfdbfe", edgeColor: "#1e3a8a", value: 39000000000000, hardnessMult: 106.0, slots: 12, body: "neptune", minDrillLv: 38, shape: "octa" },
    { index: 49, id: "nereid_beryl", name: "Nereid Storm Beryl", color: "#818cf8", shineColor: "#e0e7ff", edgeColor: "#3730a3", value: 64000000000000, hardnessMult: 112.0, slots: 12, body: "neptune", minDrillLv: 39, shape: "prism" },
    { index: 50, id: "proteus_cobalt", name: "Triton Vortex Gem", color: "#3b82f6", shineColor: "#eff6ff", edgeColor: "#1d4ed8", value: 102000000000000, hardnessMult: 118.0, slots: 12, body: "neptune", minDrillLv: 40, shape: "crown" },

    // Pluto (3 layers: Lv.41..43)
    { index: 51, id: "plutonium_ice", name: "Tombaugh Nitrogen Gem", color: "#a855f7", shineColor: "#f3e8ff", edgeColor: "#581c87", value: 165000000000000, hardnessMult: 126.0, slots: 12, body: "pluto", minDrillLv: 41, shape: "crown" },
    { index: 52, id: "pluto_kuiper_opal", name: "Kuiper Void Opal", color: "#c084fc", shineColor: "#faf5ff", edgeColor: "#6b21a8", value: 310000000000000, hardnessMult: 134.0, slots: 13, body: "pluto", minDrillLv: 42, shape: "octa" },
    { index: 53, id: "styx_shard", name: "Charon Styxium", color: "#f472b6", shineColor: "#fce7f3", edgeColor: "#9d174d", value: 580000000000000, hardnessMult: 144.0, slots: 13, body: "pluto", minDrillLv: 43, shape: "star" },

    // The Sun (7 layers: Lv.44..50)
    { index: 54, id: "helios_gem", name: "Photosphere Starcore", color: "#ff7a00", shineColor: "#fef08a", edgeColor: "#9a3412", value: 1800000000000000, hardnessMult: 156.0, slots: 14, body: "sun", minDrillLv: 44, shape: "singularity" },
    { index: 55, id: "solar_granule", name: "Granule Plasma Opal", color: "#fb923c", shineColor: "#ffedd5", edgeColor: "#9a3412", value: 3600000000000000, hardnessMult: 168.0, slots: 14, body: "sun", minDrillLv: 45, shape: "octa" },
    { index: 56, id: "solar_corona_opal", name: "Chromosphere Flare", color: "#f97316", shineColor: "#fff7ed", edgeColor: "#7c2d12", value: 7400000000000000, hardnessMult: 180.0, slots: 15, body: "sun", minDrillLv: 46, shape: "prism" },
    { index: 57, id: "solar_prominence", name: "Prominence Amber", color: "#f59e0b", shineColor: "#fef3c7", edgeColor: "#92400e", value: 14500000000000000, hardnessMult: 194.0, slots: 15, body: "sun", minDrillLv: 47, shape: "star" },
    { index: 58, id: "solar_plasma_ruby", name: "Convection Ruby", color: "#ef4444", shineColor: "#fee2e2", edgeColor: "#7f1d1d", value: 28000000000000000, hardnessMult: 208.0, slots: 16, body: "sun", minDrillLv: 48, shape: "crown" },
    { index: 59, id: "solar_fusion_garnet", name: "Radiative Fusion Gem", color: "#f43f5e", shineColor: "#ffe4e6", edgeColor: "#881337", value: 54000000000000000, hardnessMult: 224.0, slots: 17, body: "sun", minDrillLv: 49, shape: "crystal" },
    { index: 60, id: "helios_heart", name: "Singularity Starheart", color: "#fde047", shineColor: "#ffffff", edgeColor: "#b45309", value: 95000000000000000, hardnessMult: 245.0, slots: 18, body: "sun", minDrillLv: 50, shape: "singularity" },
  ];

  const SPACE_MINERAL_BY_IDX = Object.create(null);
  SPACE_MINERALS.forEach((m) => {
    m.value = Math.round(m.value * 0.78);
    SPACE_MINERAL_BY_IDX[m.index] = m;
  });

  // Generate ~20% ultra-rare EXCLUSIVE moon ores (index = 200 + body.idx, ONLY 1 small vein of 1-10 ores in entire Solar System!)
  const EXCLUSIVE_MOON_ORES = [];
  const EXCLUSIVE_PALETTE = [
    ["#f472b6", "#fce7f3", "#9d174d"],
    ["#34d399", "#d1fae5", "#065f46"],
    ["#a78bfa", "#ede9fe", "#5b21b6"],
    ["#fbbf24", "#fef3c7", "#92400e"],
    ["#22d3ee", "#cffafe", "#155e75"],
    ["#fb7185", "#ffe4e6", "#9f1239"],
  ];
  for (let i = 0; i < SOLAR_BODIES.length; i++) {
    const b = SOLAR_BODIES[i];
    if (!b.hasExclusiveOre || !b.parentId) continue;
    const parent = BODY_BY_ID[b.parentId];
    const pMins = parent && parent.minerals ? parent.minerals : [21];
    const topIdx = pMins[pMins.length - 1];
    const topMin = SPACE_MINERAL_BY_IDX[topIdx] || SPACE_MINERALS[0];
    const h = hash32(`excl_ore::${b.id}`);
    const mult = 5 + (h % 8); // 5x..12x parent top ore!
    const pal = EXCLUSIVE_PALETTE[h % EXCLUSIVE_PALETTE.length];
    const exOre = {
      index: 200 + b.idx,
      id: `excl_${b.id}`,
      name: `${b.name} Relic-Gem`,
      color: pal[0],
      shineColor: pal[1],
      edgeColor: pal[2],
      value: Math.round(topMin.value * mult),
      hardnessMult: Math.round(topMin.hardnessMult * 1.15),
      slots: Math.min(18, (topMin.slots || 4) + 1),
      body: b.id,
      isExclusiveMoonOre: true,
      minDrillLv: Math.min(50, getBodySurfaceDrillLv(b, 1337)),
      shape: "singularity",
    };
    EXCLUSIVE_MOON_ORES.push(exOre);
    SPACE_MINERAL_BY_IDX[exOre.index] = exOre;
    b.exclusiveOreIndex = exOre.index;
  }

  function getAnyMineralByIndex(idx) {
    if (idx <= 20) return C.getMineralByIndex(idx);
    return SPACE_MINERAL_BY_IDX[idx] || null;
  }

  function isCosmicMineralUnlocked(min, state) {
    if (min.isExclusiveMoonOre) {
      return (state.mineralsMined && state.mineralsMined[min.id]) > 0;
    }
    const visited = state.visitedBodies || [];
    if (visited.includes(min.body)) return true;
    if ((state.mineralsMined && state.mineralsMined[min.id]) > 0) return true;
    for (let i = 0; i < visited.length; i++) {
      const b = BODY_BY_ID[visited[i]];
      if (b && b.parentId === min.body && b.minerals && b.minerals.includes(min.index)) return true;
    }
    return false;
  }

  const SPACE_FUEL_BURN_RATE = 40; // sF burned per simulated second of thruster firing

  // Upgrade Track Extensions (strictly hidden behind state predicates -> ZERO spoilers!)
  const WALLE_FLIGHT_TIERS = [
    { name: "Grounded Rig", cost: 0, canFly: false, family: "starter" },
    { name: "WALL-E Extinguisher Flight", cost: 105000000, canFly: true, family: "lunar", req: "space" },
  ];

  // Separate Space Engine track (1 Lunar upgrade pre-Moon + 3 phase upgrades, unlocked after WALL-E Flight)
  const SPACE_ENGINE_TIERS = [
    { name: "Starter CO₂ Nozzle", thrust: 6.10, cost: 0, family: "starter" },
    { name: "Lunar Escape Drive", thrust: 9.2, cost: 352000000, family: "lunar", req: "walle_owned" },
    { name: "Martian Inner-System Ion Drive", thrust: 140.0, cost: 2600000000, family: "martian", req: "core:moon" },
    { name: "Jovian Outer-System Fusion Drive", thrust: 650.0, cost: 160000000000, family: "jovian", req: "core:mercury" },
    { name: "Uranian Deep-Void Drive", thrust: 1800.0, cost: 78000000000000, family: "uranian", req: "core:saturn" },
  ];

  // Separate Space Fuel Tank track (1 Lunar upgrade pre-Moon + 3 phase upgrades, unlocked after WALL-E Flight)
  const SPACE_FUEL_TIERS = [
    { name: "Built-In CO₂ Canister", maxSpaceFuel: 20, cost: 0, family: "starter" },
    { name: "Lunar Trans-Orbital Tank", maxSpaceFuel: 1400, cost: 362000000, family: "lunar", req: "walle_owned" },
    { name: "Martian Inner-System Cryo-Tank", maxSpaceFuel: 4800, cost: 2800000000, family: "martian", req: "core:moon" },
    { name: "Jovian Outer-System Fusion Tank", maxSpaceFuel: 12000, cost: 175000000000, family: "jovian", req: "core:mercury" },
    { name: "Uranian Antimatter Reservoir", maxSpaceFuel: 28000, cost: 84000000000000, family: "uranian", req: "core:saturn" },
  ];

  // Separate Warp Drive track (coast time-compression so EVERY campaign hop takes < 3 minutes at max tier)
  const SPACE_WARP_TIERS = [
    { name: "Real-Time Coast (1×)", maxWarpIdx: 0, maxWarp: 1, cost: 0, family: "starter" },
    { name: "Lunar Time-Warp Coil (10×)", maxWarpIdx: 3, maxWarp: 10, cost: 240000000, family: "lunar", req: "walle_owned" },
    { name: "Martian Hyper-Warp (100×)", maxWarpIdx: 6, maxWarp: 100, cost: 2200000000, family: "martian", req: "core:moon" },
    { name: "Jovian Slip-Warp Drive (500×)", maxWarpIdx: 8, maxWarp: 500, cost: 140000000000, family: "jovian", req: "core:mercury" },
    { name: "Uranian Tachyon Warp (2,000×)", maxWarpIdx: 10, maxWarp: 2000, cost: 70000000000000, family: "uranian", req: "core:saturn" },
  ];

  // Multi-tier Thermal/Radiation Shielding (locally smoothed Planetary -> Lunar -> Martian -> Venusian)
  const EXTRA_COOLER_TIERS = [
    { name: "Lunar Thermal Baffle I", safeDepth: 10000, lavaMult: 0.08, cost: 330000000, family: "lunar", req: "visit:moon" },
    { name: "Lunar Cryo-Shield II", safeDepth: 16000, lavaMult: 0.06, cost: 890000000, family: "lunar", req: "visit:moon" },
    { name: "Martian Cryo-Loop I", safeDepth: 22000, lavaMult: 0.05, cost: 2450000000, family: "martian", req: "core:moon&visit:mars" },
    { name: "Martian Polar Jacket II", safeDepth: 30000, lavaMult: 0.04, cost: 4600000000, family: "martian", req: "core:moon&visit:mars" },
    { name: "Venusian Sulfur Sink I", safeDepth: 38000, lavaMult: 0.032, cost: 6800000000, family: "venusian", req: "core:mars&visit:venus" },
    { name: "Venusian Acid Shield II", safeDepth: 48000, lavaMult: 0.026, cost: 19000000000, family: "venusian", req: "core:mars&visit:venus" },
    { name: "Mercurian Sun-Baffle I", safeDepth: 58000, lavaMult: 0.022, cost: 36000000000, family: "mercurian", req: "core:venus&visit:mercury" },
    { name: "Mercurian Mirror Sink II", safeDepth: 68000, lavaMult: 0.018, cost: 98000000000, family: "mercurian", req: "core:venus&visit:mercury" },
    { name: "Jovian Pressure Sink I", safeDepth: 80000, lavaMult: 0.014, cost: 250000000000, family: "jovian", req: "core:mercury&visit:jupiter" },
    { name: "Jovian Storm Mantle II", safeDepth: 92000, lavaMult: 0.012, cost: 740000000000, family: "jovian", req: "core:mercury&visit:jupiter" },
    { name: "Jovian Deep Cryo-Shell III", safeDepth: 105000, lavaMult: 0.010, cost: 2150000000000, family: "jovian", req: "core:mercury&visit:jupiter" },
    { name: "Saturnian Ring-Sink I", safeDepth: 120000, lavaMult: 0.008, cost: 5000000000000, family: "saturnian", req: "core:jupiter&visit:saturn" },
    { name: "Saturnian Titan Jacket II", safeDepth: 138000, lavaMult: 0.007, cost: 14500000000000, family: "saturnian", req: "core:jupiter&visit:saturn" },
    { name: "Saturnian Core Shield III", safeDepth: 158000, lavaMult: 0.006, cost: 43000000000000, family: "saturnian", req: "core:jupiter&visit:saturn" },
    { name: "Uranian Superconduct I", safeDepth: 180000, lavaMult: 0.005, cost: 98000000000000, family: "uranian", req: "core:saturn&visit:uranus" },
    { name: "Uranian Cryo-Barrier II", safeDepth: 205000, lavaMult: 0.004, cost: 285000000000000, family: "uranian", req: "core:saturn&visit:uranus" },
    { name: "Neptunian Ablative I", safeDepth: 235000, lavaMult: 0.0035, cost: 640000000000000, family: "neptunian", req: "core:uranus&visit:neptune" },
    { name: "Neptunian Abyss Sink II", safeDepth: 270000, lavaMult: 0.003, cost: 1850000000000000, family: "neptunian", req: "core:uranus&visit:neptune" },
    { name: "Plutonian Zero-Point I", safeDepth: 310000, lavaMult: 0.0025, cost: 4400000000000000, family: "plutonian", req: "core:neptune&visit:pluto" },
    { name: "Plutonian Kuiper Shell II", safeDepth: 360000, lavaMult: 0.002, cost: 12500000000000000, family: "plutonian", req: "core:neptune&visit:pluto" },
    { name: "Helios Corona Shield I", safeDepth: 120000, lavaMult: 0.001, cost: 28000000000000000, family: "helios", req: "core:pluto", solarShield: true },
    { name: "Helios Photosphere Sink II", safeDepth: 240000, lavaMult: 0.0008, cost: 65000000000000000, family: "helios", req: "core:pluto&visit:sun", solarShield: true },
    { name: "Helios Chromosphere Sink III", safeDepth: 380000, lavaMult: 0.0006, cost: 210000000000000000, family: "helios", req: "core:pluto&visit:sun", solarShield: true },
    { name: "Helios Convection Sink IV", safeDepth: 500000, lavaMult: 0.0004, cost: 700000000000000000, family: "helios", req: "core:pluto&visit:sun", solarShield: true },
    { name: "Helios Starcore Aegis V", safeDepth: 999999, lavaMult: 0.0002, cost: 2400000000000000000, family: "helios", req: "core:pluto&visit:sun", solarShield: true },
  ];

  // Drill Bit Lv.12..50 (contiguous, ZERO skipped levels; widths strictly on [1,3,5,7,11,15,21,27,35,45,60]!)
  const EXTRA_DRILL_TIERS = [
    // Moon (Lv.12-13) + Core Breach -> Mars (Lv.14)
    { name: "Lunar Plasma Auger I", speed: 1850, digWidth: 3, boulder: true, cost: 420000000, family: "lunar", req: "visit:moon", unlocks: "3-Wide · Helium-3 Isotope & Moon Mantle (Lv.12)" },
    { name: "Lunar Core-Bore II", speed: 3400, digWidth: 5, boulder: true, cost: 1180000000, family: "lunar", req: "visit:moon", unlocks: "5-Wide · Mare Tranquil Pearl & Moon Core (Lv.13)" },
    { name: "Mars-Breach Auger III", speed: 5200, digWidth: 5, boulder: true, cost: 2150000000, family: "lunar", req: "core:moon", unlocks: "5-Wide · Breaches Mars Surface (Lv.14)" },
    // Mars (Lv.15-16) + Core Breach -> Venus (Lv.17)
    { name: "Martian Oxide Ripper I", speed: 8400, digWidth: 7, boulder: true, cost: 3500000000, family: "martian", req: "core:moon&visit:mars", unlocks: "7-Wide · Valles Rust Opal & Mars Mantle (Lv.15)" },
    { name: "Martian Core Cutter II", speed: 13800, digWidth: 7, boulder: true, cost: 5400000000, family: "martian", req: "core:moon&visit:mars", unlocks: "7-Wide · Olympus Craterite & Mars Core (Lv.16)" },
    { name: "Venus-Breach Cutter III", speed: 21500, digWidth: 7, boulder: true, cost: 7200000000, family: "martian", req: "core:mars", unlocks: "7-Wide · Breaches Venus Surface (Lv.17)" },
    // Venus (Lv.18-19) + Core Breach -> Mercury (Lv.20)
    { name: "Venusian Sulfur Drill I", speed: 34000, digWidth: 11, boulder: true, cost: 9500000000, family: "venusian", req: "core:mars&visit:venus", unlocks: "11-Wide · Aphrodite Topaz & Venus Mantle (Lv.18)" },
    { name: "Venusian Acid-Diamond II", speed: 54000, digWidth: 11, boulder: true, cost: 22000000000, family: "venusian", req: "core:mars&visit:venus", unlocks: "11-Wide · Venusian Pyro-Gem & Venus Core (Lv.19)" },
    { name: "Mercury-Breach Lance III", speed: 82000, digWidth: 11, boulder: true, cost: 34000000000, family: "venusian", req: "core:venus", unlocks: "11-Wide · Breaches Mercury Surface (Lv.20)" },
    // Mercury (Lv.21-22) + Core Breach -> Jupiter (Lv.23, 15-wide!)
    { name: "Mercurian Sun-Lance I", speed: 128000, digWidth: 11, boulder: true, cost: 52000000000, family: "mercurian", req: "core:venus&visit:mercury", unlocks: "11-Wide · Sun-Baked Iridium & Mercury Mantle (Lv.21)" },
    { name: "Mercurian Caloris Bore II", speed: 200000, digWidth: 15, boulder: true, cost: 115000000000, family: "mercurian", req: "core:venus&visit:mercury", unlocks: "15-Wide · Caloris Star-Pearl & Mercury Core (Lv.22)" },
    { name: "Jovian-Breach Bore III", speed: 310000, digWidth: 15, boulder: true, cost: 180000000000, family: "mercurian", req: "core:mercury", unlocks: "15-Wide · Breaches Jupiter Surface (Lv.23)" },
    // Jupiter (Lv.24-27) + Core Breach -> Saturn (Lv.28)
    { name: "Jovian Storm Cutter I", speed: 480000, digWidth: 15, boulder: true, cost: 320000000000, family: "jovian", req: "core:mercury&visit:jupiter", unlocks: "15-Wide · Red-Spot Amber (Lv.24)" },
    { name: "Jovian Pressure Auger II", speed: 750000, digWidth: 21, boulder: true, cost: 680000000000, family: "jovian", req: "core:mercury&visit:jupiter", unlocks: "21-Wide · Ionian Sulfur Opal (Lv.25)" },
    { name: "Jovian Mantle Ripper III", speed: 1180000, digWidth: 27, boulder: true, cost: 1450000000000, family: "jovian", req: "core:mercury&visit:jupiter", unlocks: "27-Wide · Ganymede Quartz (Lv.26)" },
    { name: "Jovian Core Breaker IV", speed: 1850000, digWidth: 35, boulder: true, cost: 2900000000000, family: "jovian", req: "core:mercury&visit:jupiter", unlocks: "35-Wide · Europan Abyss Gem & Jupiter Core (Lv.27)" },
    { name: "Saturn-Breach Shear V", speed: 2900000, digWidth: 35, boulder: true, cost: 4400000000000, family: "jovian", req: "core:jupiter", unlocks: "35-Wide · Breaches Saturn Surface (Lv.28)" },
    // Saturn (Lv.29-32) + Core Breach -> Uranus (Lv.33)
    { name: "Saturnian Ring-Shear I", speed: 4500000, digWidth: 35, boulder: true, cost: 7200000000000, family: "saturnian", req: "core:jupiter&visit:saturn", unlocks: "35-Wide · Hexagon Storm Opal (Lv.29)" },
    { name: "Saturnian Titan Lance II", speed: 7100000, digWidth: 35, boulder: true, cost: 14500000000000, family: "saturnian", req: "core:jupiter&visit:saturn", unlocks: "35-Wide · Titanian Methane Amber (Lv.30)" },
    { name: "Saturnian Geyser Saw III", speed: 11200000, digWidth: 35, boulder: true, cost: 28000000000000, family: "saturnian", req: "core:jupiter&visit:saturn", unlocks: "35-Wide · Enceladus Geyser Gem (Lv.31)" },
    { name: "Saturnian Halo Bore IV", speed: 17500000, digWidth: 35, boulder: true, cost: 54000000000000, family: "saturnian", req: "core:jupiter&visit:saturn", unlocks: "35-Wide · Cassini Halo Opal & Saturn Core (Lv.32)" },
    { name: "Uranus-Breach Bore V", speed: 27500000, digWidth: 35, boulder: true, cost: 82000000000000, family: "saturnian", req: "core:saturn", unlocks: "35-Wide · Breaches Uranus Surface (Lv.33)" },
    // Uranus (Lv.34-36) + Core Breach -> Neptune (Lv.37)
    { name: "Uranian Cryo-Laser I", speed: 43000000, digWidth: 35, boulder: true, cost: 130000000000000, family: "uranian", req: "core:saturn&visit:uranus", unlocks: "35-Wide · Ariel Frost Crystal (Lv.34)" },
    { name: "Uranian Frost Saw II", speed: 67000000, digWidth: 35, boulder: true, cost: 245000000000000, family: "uranian", req: "core:saturn&visit:uranus", unlocks: "35-Wide · Titania Ice Quartz (Lv.35)" },
    { name: "Uranian Core-Shatter III", speed: 105000000, digWidth: 45, boulder: true, cost: 460000000000000, family: "uranian", req: "core:saturn&visit:uranus", unlocks: "45-Wide · Miranda Iceheart & Uranus Core (Lv.36)" },
    { name: "Neptune-Breach Drill IV", speed: 165000000, digWidth: 45, boulder: true, cost: 690000000000000, family: "uranian", req: "core:uranus", unlocks: "45-Wide · Breaches Neptune Surface (Lv.37)" },
    // Neptune (Lv.38-40) + Core Breach -> Pluto (Lv.41)
    { name: "Neptunian Abyss-Bore I", speed: 258000000, digWidth: 45, boulder: true, cost: 1100000000000000, family: "neptunian", req: "core:uranus&visit:neptune", unlocks: "45-Wide · Dark-Spot Sapphire (Lv.38)" },
    { name: "Neptunian Storm Lance II", speed: 405000000, digWidth: 45, boulder: true, cost: 2050000000000000, family: "neptunian", req: "core:uranus&visit:neptune", unlocks: "45-Wide · Nereid Storm Beryl (Lv.39)" },
    { name: "Neptunian Vortex Drill III", speed: 635000000, digWidth: 45, boulder: true, cost: 3800000000000000, family: "neptunian", req: "core:uranus&visit:neptune", unlocks: "45-Wide · Triton Vortex Gem & Neptune Core (Lv.40)" },
    { name: "Pluto-Breach Drill IV", speed: 1000000000, digWidth: 45, boulder: true, cost: 5600000000000000, family: "neptunian", req: "core:neptune", unlocks: "45-Wide · Breaches Pluto Surface (Lv.41)" },
    // Pluto (Lv.42-43) + Core Breach -> Sun (Lv.44, 45-wide!)
    { name: "Plutonian Singularity I", speed: 1580000000, digWidth: 45, boulder: true, cost: 9200000000000000, family: "plutonian", req: "core:neptune&visit:pluto", unlocks: "45-Wide · Kuiper Void Opal (Lv.42)" },
    { name: "Plutonian Kuiper Bit II", speed: 2480000000, digWidth: 45, boulder: true, cost: 18500000000000000, family: "plutonian", req: "core:neptune&visit:pluto", unlocks: "45-Wide · Charon Styxium & Pluto Core (Lv.43)" },
    { name: "Solar-Breach Lance III", speed: 3900000000, digWidth: 45, boulder: true, cost: 34000000000000000, family: "plutonian", req: "core:pluto", unlocks: "45-Wide · Breaches The Sun Surface (Lv.44)" },
    // The Sun (Lv.45-50 -> 45 -> 60 wide!)
    { name: "Helios Corona Cutter I", speed: 6150000000, digWidth: 45, boulder: true, cost: 72000000000000000, family: "helios", req: "core:pluto&visit:sun", unlocks: "45-Wide · Granule Plasma Opal (Lv.45)" },
    { name: "Helios Flare Lance II", speed: 9700000000, digWidth: 45, boulder: true, cost: 165000000000000000, family: "helios", req: "core:pluto&visit:sun", unlocks: "45-Wide · Chromosphere Flare (Lv.46)" },
    { name: "Helios Prominence Saw III", speed: 15300000000, digWidth: 45, boulder: true, cost: 360000000000000000, family: "helios", req: "core:pluto&visit:sun", unlocks: "45-Wide · Prominence Amber (Lv.47)" },
    { name: "Helios Plasma Saw IV", speed: 24200000000, digWidth: 60, boulder: true, cost: 760000000000000000, family: "helios", req: "core:pluto&visit:sun", unlocks: "60-Wide · Convection Ruby (Lv.48)" },
    { name: "Helios Fusion Auger V", speed: 38200000000, digWidth: 60, boulder: true, cost: 1550000000000000000, family: "helios", req: "core:pluto&visit:sun", unlocks: "60-Wide · Radiative Fusion Gem (Lv.49)" },
    { name: "Helios Starbreaker VI", speed: 61000000000, digWidth: 60, boulder: true, cost: 3100000000000000000, family: "helios", req: "core:pluto&visit:sun", unlocks: "60-Wide · Singularity Starheart & Sun Core (Lv.50)" },
  ];

  const EXTRA_CARGO_TIERS = [
    { name: "Lunar Freight Hold I", capacity: 140, cost: 340000000, family: "lunar", req: "visit:moon" },
    { name: "Lunar Vault Hold II", capacity: 190, cost: 920000000, family: "lunar", req: "visit:moon" },
    { name: "Martian Colony Hauler I", capacity: 250, cost: 2500000000, family: "martian", req: "core:moon&visit:mars" },
    { name: "Martian Heavy Bay II", capacity: 320, cost: 4600000000, family: "martian", req: "core:moon&visit:mars" },
    { name: "Venusian Lead Vault I", capacity: 410, cost: 6500000000, family: "venusian", req: "core:mars&visit:venus" },
    { name: "Venusian Cloud Hold II", capacity: 520, cost: 18000000000, family: "venusian", req: "core:mars&visit:venus" },
    { name: "Mercurian Heat Hold I", capacity: 650, cost: 34000000000, family: "mercurian", req: "core:venus&visit:mercury" },
    { name: "Mercurian Core Vault II", capacity: 800, cost: 92000000000, family: "mercurian", req: "core:venus&visit:mercury" },
    { name: "Jovian Gravity Barge I", capacity: 1000, cost: 240000000000, family: "jovian", req: "core:mercury&visit:jupiter" },
    { name: "Jovian Leviathan Bay II", capacity: 1250, cost: 720000000000, family: "jovian", req: "core:mercury&visit:jupiter" },
    { name: "Jovian Deep Hold III", capacity: 1550, cost: 2100000000000, family: "jovian", req: "core:mercury&visit:jupiter" },
    { name: "Saturnian Ring Freighter I", capacity: 1900, cost: 4800000000000, family: "saturnian", req: "core:jupiter&visit:saturn" },
    { name: "Saturnian Titan Vault II", capacity: 2300, cost: 14000000000000, family: "saturnian", req: "core:jupiter&visit:saturn" },
    { name: "Saturnian Halo Hold III", capacity: 2800, cost: 42000000000000, family: "saturnian", req: "core:jupiter&visit:saturn" },
    { name: "Uranian Cryo Vault I", capacity: 3400, cost: 95000000000000, family: "uranian", req: "core:saturn&visit:uranus" },
    { name: "Uranian Core Hold II", capacity: 4100, cost: 280000000000000, family: "uranian", req: "core:saturn&visit:uranus" },
    { name: "Neptunian Tide Hold I", capacity: 5000, cost: 620000000000000, family: "neptunian", req: "core:uranus&visit:neptune" },
    { name: "Neptunian Abyss Bay II", capacity: 6000, cost: 1800000000000000, family: "neptunian", req: "core:uranus&visit:neptune" },
    { name: "Plutonian Kuiper Vault I", capacity: 7200, cost: 4200000000000000, family: "plutonian", req: "core:neptune&visit:pluto" },
    { name: "Plutonian Star Vault II", capacity: 8600, cost: 12000000000000000, family: "plutonian", req: "core:neptune&visit:pluto" },
    { name: "Helios Solar Hold I", capacity: 11000, cost: 65000000000000000, family: "helios", req: "core:pluto&visit:sun" },
    { name: "Helios Plasma Vault II", capacity: 14000, cost: 210000000000000000, family: "helios", req: "core:pluto&visit:sun" },
    { name: "Helios Starcore Bay III", capacity: 18000, cost: 700000000000000000, family: "helios", req: "core:pluto&visit:sun" },
    { name: "Helios Infinity Vault IV", capacity: 25000, cost: 2400000000000000000, family: "helios", req: "core:pluto&visit:sun" },
  ];

  const EXTRA_FUEL_TIERS = [
    { name: "Lunar Deuterium Tank I", maxFuel: 18000, cost: 390000000, family: "lunar", req: "visit:moon" },
    { name: "Lunar Helium-3 Tank II", maxFuel: 36000, cost: 1050000000, family: "lunar", req: "visit:moon" },
    { name: "Martian Polar Reserve I", maxFuel: 72000, cost: 2800000000, family: "martian", req: "core:moon&visit:mars" },
    { name: "Martian Deep Tank II", maxFuel: 140000, cost: 5200000000, family: "martian", req: "core:moon&visit:mars" },
    { name: "Venusian Cloud Tank I", maxFuel: 260000, cost: 7400000000, family: "venusian", req: "core:mars&visit:venus" },
    { name: "Venusian Core Reserve II", maxFuel: 480000, cost: 20500000000, family: "venusian", req: "core:mars&visit:venus" },
    { name: "Mercurian Solar Tank I", maxFuel: 880000, cost: 38000000000, family: "mercurian", req: "core:venus&visit:mercury" },
    { name: "Mercurian Fusion Bay II", maxFuel: 1600000, cost: 105000000000, family: "mercurian", req: "core:venus&visit:mercury" },
    { name: "Jovian Gas Collector I", maxFuel: 3200000, cost: 265000000000, family: "jovian", req: "core:mercury&visit:jupiter" },
    { name: "Jovian Deep Reserve II", maxFuel: 6400000, cost: 780000000000, family: "jovian", req: "core:mercury&visit:jupiter" },
    { name: "Jovian Core Tank III", maxFuel: 12500000, cost: 2250000000000, family: "jovian", req: "core:mercury&visit:jupiter" },
    { name: "Saturnian Hydrocarbon I", maxFuel: 24000000, cost: 5200000000000, family: "saturnian", req: "core:jupiter&visit:saturn" },
    { name: "Saturnian Cryo Bay II", maxFuel: 48000000, cost: 15000000000000, family: "saturnian", req: "core:jupiter&visit:saturn" },
    { name: "Saturnian Ring Reserve III", maxFuel: 96000000, cost: 44000000000000, family: "saturnian", req: "core:jupiter&visit:saturn" },
    { name: "Uranian Slurry Tank I", maxFuel: 185000000, cost: 100000000000000, family: "uranian", req: "core:saturn&visit:uranus" },
    { name: "Uranian Core Bay II", maxFuel: 360000000, cost: 295000000000000, family: "uranian", req: "core:saturn&visit:uranus" },
    { name: "Neptunian Ice Bay I", maxFuel: 700000000, cost: 650000000000000, family: "neptunian", req: "core:uranus&visit:neptune" },
    { name: "Neptunian Void Tank II", maxFuel: 1400000000, cost: 1900000000000000, family: "neptunian", req: "core:uranus&visit:neptune" },
    { name: "Plutonian Reserve I", maxFuel: 2800000000, cost: 4400000000000000, family: "plutonian", req: "core:neptune&visit:pluto" },
    { name: "Plutonian Star Bay II", maxFuel: 5600000000, cost: 12800000000000000, family: "plutonian", req: "core:neptune&visit:pluto" },
    { name: "Helios Plasma Tank I", maxFuel: 14000000000, cost: 68000000000000000, family: "helios", req: "core:pluto&visit:sun" },
    { name: "Helios Flare Bay II", maxFuel: 35000000000, cost: 220000000000000000, family: "helios", req: "core:pluto&visit:sun" },
    { name: "Helios Convection Tank III", maxFuel: 90000000000, cost: 740000000000000000, family: "helios", req: "core:pluto&visit:sun" },
    { name: "Helios Starcore Reservoir IV", maxFuel: 240000000000, cost: 2500000000000000000, family: "helios", req: "core:pluto&visit:sun" },
  ];

  const EXTRA_ENGINE_TIERS = [
    { name: "Lunar Ion Treads I", moveSpeed: 18.0, surfaceSpeed: 10.5, fuelEff: 4.0, cost: 365000000, family: "lunar", req: "visit:moon" },
    { name: "Lunar Mag-Track II", moveSpeed: 22.0, surfaceSpeed: 12.2, fuelEff: 5.0, cost: 980000000, family: "lunar", req: "visit:moon" },
    { name: "Martian Dune Drive I", moveSpeed: 27.0, surfaceSpeed: 14.0, fuelEff: 6.5, cost: 2650000000, family: "martian", req: "core:moon&visit:mars" },
    { name: "Martian Storm Track II", moveSpeed: 33.0, surfaceSpeed: 16.0, fuelEff: 8.2, cost: 4900000000, family: "martian", req: "core:moon&visit:mars" },
    { name: "Venusian Sulfur Drive I", moveSpeed: 40.0, surfaceSpeed: 10.2, fuelEff: 10.5, cost: 7000000000, family: "venusian", req: "core:mars&visit:venus" },
    { name: "Venusian Pressure Track II", moveSpeed: 48.0, surfaceSpeed: 11.4, fuelEff: 13.0, cost: 19500000000, family: "venusian", req: "core:mars&visit:venus" },
    { name: "Mercurian Warp Treads I", moveSpeed: 58.0, surfaceSpeed: 12.8, fuelEff: 16.5, cost: 36500000000, family: "mercurian", req: "core:venus&visit:mercury" },
    { name: "Mercurian Solar Drive II", moveSpeed: 70.0, surfaceSpeed: 14.4, fuelEff: 21.0, cost: 100000000000, family: "mercurian", req: "core:venus&visit:mercury" },
    { name: "Jovian Maglev Track I", moveSpeed: 86.0, surfaceSpeed: 16.5, fuelEff: 27.0, cost: 255000000000, family: "jovian", req: "core:mercury&visit:jupiter" },
    { name: "Jovian Storm Drive II", moveSpeed: 106.0, surfaceSpeed: 18.8, fuelEff: 35.0, cost: 750000000000, family: "jovian", req: "core:mercury&visit:jupiter" },
    { name: "Jovian Hyper-Rail III", moveSpeed: 130.0, surfaceSpeed: 21.5, fuelEff: 45.0, cost: 2180000000000, family: "jovian", req: "core:mercury&visit:jupiter" },
    { name: "Saturnian Gyro Drive I", moveSpeed: 142.0, surfaceSpeed: 24.0, fuelEff: 58.0, cost: 5050000000000, family: "saturnian", req: "core:jupiter&visit:saturn" },
    { name: "Saturnian Ring Rail II", moveSpeed: 155.0, surfaceSpeed: 27.0, fuelEff: 75.0, cost: 14600000000000, family: "saturnian", req: "core:jupiter&visit:saturn" },
    { name: "Saturnian Flux Drive III", moveSpeed: 170.0, surfaceSpeed: 30.0, fuelEff: 96.0, cost: 43200000000000, family: "saturnian", req: "core:jupiter&visit:saturn" },
    { name: "Uranian Cryo Thruster I", moveSpeed: 184.0, surfaceSpeed: 33.0, fuelEff: 122.0, cost: 97000000000000, family: "uranian", req: "core:saturn&visit:uranus" },
    { name: "Uranian Ice Drive II", moveSpeed: 198.0, surfaceSpeed: 36.0, fuelEff: 155.0, cost: 286000000000000, family: "uranian", req: "core:saturn&visit:uranus" },
    { name: "Neptunian Vortex Drive I", moveSpeed: 212.0, surfaceSpeed: 40.0, fuelEff: 200.0, cost: 635000000000000, family: "neptunian", req: "core:uranus&visit:neptune" },
    { name: "Neptunian Deep Drive II", moveSpeed: 226.0, surfaceSpeed: 44.0, fuelEff: 260.0, cost: 1840000000000000, family: "neptunian", req: "core:uranus&visit:neptune" },
    { name: "Plutonian Slipstream I", moveSpeed: 240.0, surfaceSpeed: 48.0, fuelEff: 340.0, cost: 4300000000000000, family: "plutonian", req: "core:neptune&visit:pluto" },
    { name: "Plutonian Void Track II", moveSpeed: 252.0, surfaceSpeed: 52.0, fuelEff: 440.0, cost: 12300000000000000, family: "plutonian", req: "core:neptune&visit:pluto" },
    { name: "Helios Solar Treads I", moveSpeed: 260.0, surfaceSpeed: 58.0, fuelEff: 600.0, cost: 67000000000000000, family: "helios", req: "core:pluto&visit:sun" },
    { name: "Helios Flare Track II", moveSpeed: 270.0, surfaceSpeed: 64.0, fuelEff: 820.0, cost: 215000000000000000, family: "helios", req: "core:pluto&visit:sun" },
    { name: "Helios Plasma Drive III", moveSpeed: 280.0, surfaceSpeed: 72.0, fuelEff: 1120.0, cost: 720000000000000000, family: "helios", req: "core:pluto&visit:sun" },
    { name: "Helios Starcore Drive IV", moveSpeed: 300.0, surfaceSpeed: 84.0, fuelEff: 1600.0, cost: 2450000000000000000, family: "helios", req: "core:pluto&visit:sun" },
  ];

  const EXTRA_HULL_TIERS = [
    { name: "Lunar Titanium Shell I", maxHull: 2400, cost: 350000000, family: "lunar", req: "visit:moon" },
    { name: "Lunar Reinforced Frame II", maxHull: 3600, cost: 940000000, family: "lunar", req: "visit:moon" },
    { name: "Martian Oxide Plating I", maxHull: 5400, cost: 2550000000, family: "martian", req: "core:moon&visit:mars" },
    { name: "Martian Iron Aegis II", maxHull: 7800, cost: 4700000000, family: "martian", req: "core:moon&visit:mars" },
    { name: "Venusian Pressure Hull I", maxHull: 11200, cost: 6650000000, family: "venusian", req: "core:mars&visit:venus" },
    { name: "Venusian Acid Shell II", maxHull: 16000, cost: 18500000000, family: "venusian", req: "core:mars&visit:venus" },
    { name: "Mercurian Heat Plate I", maxHull: 23000, cost: 35000000000, family: "mercurian", req: "core:venus&visit:mercury" },
    { name: "Mercurian Mirror Armor II", maxHull: 32000, cost: 95000000000, family: "mercurian", req: "core:venus&visit:mercury" },
    { name: "Jovian Crush Hull I", maxHull: 45000, cost: 245000000000, family: "jovian", req: "core:mercury&visit:jupiter" },
    { name: "Jovian Storm Frame II", maxHull: 64000, cost: 730000000000, family: "jovian", req: "core:mercury&visit:jupiter" },
    { name: "Jovian Leviathan Armor III", maxHull: 90000, cost: 2120000000000, family: "jovian", req: "core:mercury&visit:jupiter" },
    { name: "Saturnian Alloy Frame I", maxHull: 110000, cost: 4900000000000, family: "saturnian", req: "core:jupiter&visit:saturn" },
    { name: "Saturnian Titan Hull II", maxHull: 130000, cost: 14200000000000, family: "saturnian", req: "core:jupiter&visit:saturn" },
    { name: "Saturnian Halo Shell III", maxHull: 152000, cost: 42500000000000, family: "saturnian", req: "core:jupiter&visit:saturn" },
    { name: "Uranian Super-Alloy I", maxHull: 170000, cost: 96000000000000, family: "uranian", req: "core:saturn&visit:uranus" },
    { name: "Uranian Cryo Plate II", maxHull: 185000, cost: 282000000000000, family: "uranian", req: "core:saturn&visit:uranus" },
    { name: "Neptunian Deep Armor I", maxHull: 196000, cost: 630000000000000, family: "neptunian", req: "core:uranus&visit:neptune" },
    { name: "Neptunian Abyss Shell II", maxHull: 205000, cost: 1820000000000000, family: "neptunian", req: "core:uranus&visit:neptune" },
    { name: "Plutonian Starforged I", maxHull: 212000, cost: 4250000000000000, family: "plutonian", req: "core:neptune&visit:pluto" },
    { name: "Plutonian Kuiper Frame II", maxHull: 216000, cost: 12100000000000000, family: "plutonian", req: "core:neptune&visit:pluto" },
    { name: "Helios Solar Frame I", maxHull: 220000, cost: 26000000000000000, family: "helios", req: "core:pluto", solarHull: true },
    { name: "Helios Corona Plate II", maxHull: 360000, cost: 66000000000000000, family: "helios", req: "core:pluto&visit:sun", solarHull: true },
    { name: "Helios Flare Aegis III", maxHull: 580000, cost: 212000000000000000, family: "helios", req: "core:pluto&visit:sun", solarHull: true },
    { name: "Helios Convection Hull IV", maxHull: 920000, cost: 710000000000000000, family: "helios", req: "core:pluto&visit:sun", solarHull: true },
    { name: "Helios Starcore Bastion V", maxHull: 1500000, cost: 2420000000000000000, family: "helios", req: "core:pluto&visit:sun", solarHull: true },
  ];

  const EXTRA_MAP_ZOOM_TIERS = [
    { name: "Lunar +20 Wide Optics", cost: 480000000, pad: 20, family: "lunar", req: "visit:moon" },
    { name: "Venusian +32 Wide Optics", cost: 24000000000, pad: 32, family: "venusian", req: "core:mars&visit:venus" },
    { name: "Jovian +48 Wide Optics", cost: 2800000000000, pad: 48, family: "jovian", req: "core:mercury&visit:jupiter" },
    { name: "Kronos +70 Wide Optics", cost: 140000000000000, pad: 70, family: "saturnian", req: "core:jupiter&visit:saturn" },
    { name: "Helios +100 Cosmic Optics", cost: 9500000000000000, pad: 100, family: "neptunian", req: "core:uranus&visit:neptune" },
  ];

  // Item #33: Scale cosmic difficulty (keep pre-Moon $105M/$240M/$352M/$362M exact)
  [SPACE_ENGINE_TIERS, SPACE_FUEL_TIERS, SPACE_WARP_TIERS].forEach((arr) => {
    for (let i = 2; i < arr.length; i++) {
      arr[i].cost = Math.round(arr[i].cost * 2.2);
    }
  });
  [
    EXTRA_COOLER_TIERS,
    EXTRA_DRILL_TIERS,
    EXTRA_CARGO_TIERS,
    EXTRA_FUEL_TIERS,
    EXTRA_ENGINE_TIERS,
    EXTRA_HULL_TIERS,
    EXTRA_MAP_ZOOM_TIERS,
  ].forEach((arr) => {
    for (let i = 0; i < arr.length; i++) {
      arr[i].cost = Math.round(arr[i].cost * 2.5);
    }
  });

  const EXTRA_MAP = {
    walleFlight: WALLE_FLIGHT_TIERS,
    spaceEngine: SPACE_ENGINE_TIERS,
    spaceFuel: SPACE_FUEL_TIERS,
    spaceWarp: SPACE_WARP_TIERS,
    cooler: EXTRA_COOLER_TIERS,
    drill: EXTRA_DRILL_TIERS,
    cargo: EXTRA_CARGO_TIERS,
    fuel: EXTRA_FUEL_TIERS,
    engine: EXTRA_ENGINE_TIERS,
    hull: EXTRA_HULL_TIERS,
    mapZoom: EXTRA_MAP_ZOOM_TIERS,
  };

  function getMergedTiers(trackId) {
    const isStandalone = trackId === "walleFlight" || trackId === "spaceEngine" || trackId === "spaceFuel" || trackId === "spaceWarp";
    const base = isStandalone ? [] : (C.UPGRADE_TRACKS[trackId]?.tiers || []);
    const extra = EXTRA_MAP[trackId] || [];
    return base.concat(extra);
  }

  const PROGRESSION_ORDER = ["moon", "mars", "venus", "mercury", "jupiter", "saturn", "uranus", "neptune", "pluto", "sun"];

  function isSingleReqMet(req, state) {
    if (!req) return true;
    if (req === "space") return !!state.spaceUnlocked;
    if (req === "walle_owned") return !!state.spaceUnlocked && (state.upgrades?.walleFlight || 0) >= 1;
    if (req.startsWith("visit:")) {
      const bid = req.slice(6);
      return Array.isArray(state.visitedBodies) && state.visitedBodies.includes(bid);
    }
    if (req.startsWith("core:")) {
      const bid = req.slice(5);
      return Array.isArray(state.coredBodies) && state.coredBodies.includes(bid);
    }
    return true;
  }

  function isRequirementMet(req, state) {
    if (!req) return true;
    if (req.includes("&")) {
      const parts = req.split("&");
      for (let i = 0; i < parts.length; i++) {
        if (!isSingleReqMet(parts[i].trim(), state)) return false;
      }
      return true;
    }
    return isSingleReqMet(req, state);
  }

  function isHardBlockedReq(req) {
    if (!req) return false;
    const parts = req.split("&");
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i].trim();
      if (p === "core:moon") return true;
      if (p.startsWith("core:") && p !== "core:earth") return true;
      if (p.startsWith("visit:") && p !== "visit:earth" && p !== "visit:moon") return true;
    }
    return false;
  }

  function isTierUnlocked(tier, state, curLv, idx) {
    if (C.IS_UNLOCK_ALL_TEST) return true;
    if (!tier || !tier.req) return true;
    if (idx <= curLv) return true;
    // Item #14: ALL difficulties (Easy, Medium, Hard, Extreme, Canonical) unlock full Solar System!
    return isRequirementMet(tier.req, state);
  }

  // 4-Way Horizontal Earth Teleports mirroring North Gates (1..4) + West/East Surface Gates
  let _earthExtraTpCacheKey = "";
  let _earthExtraTpList = [];
  let _earthExtraTpByCoord = new Map();

  function getEarthExtraTeleports(baseTeleports = [], seed = 1337) {
    const key = `${seed}|${baseTeleports.map((t) => `${t.index}:${t.col}:${t.row}`).join(",")}`;
    if (key === _earthExtraTpCacheKey && _earthExtraTpList.length > 0) {
      return _earthExtraTpList;
    }
    const list = [];
    const byCoord = new Map();
    const pushTp = (tp) => {
      list.push(tp);
      byCoord.set(`${tp.col},${tp.row}`, tp);
    };

    for (let i = 0; i < baseTeleports.length; i++) {
      const g = baseTeleports[i];
      if (!g || g.index < 1 || g.index > 4) continue;
      const distFromCore = Math.max(120, Math.min(960, EARTH_CY - g.row));
      const latOff = Math.max(-18, Math.min(18, g.col - EARTH_CX));
      const depthM = Math.max(0, Math.round((EARTH_SOLID_R - distFromCore) * 5));
      pushTp({
        id: `tp_w_${g.index}`,
        sub: 20 + g.index,
        tier: g.tier || g.index,
        index: 20 + g.index,
        col: Math.round(EARTH_CX - distFromCore),
        row: EARTH_CY + latOff,
        name: `West Gate #${g.index} (~${g.targetDepthM.toLocaleString()}m)`,
        targetDepthM: g.targetDepthM,
        depthM,
        axis: "west",
        isSurface: false,
      });
      pushTp({
        id: `tp_e_${g.index}`,
        sub: 30 + g.index,
        tier: g.tier || g.index,
        index: 30 + g.index,
        col: Math.round(EARTH_CX + distFromCore),
        row: EARTH_CY + latOff,
        name: `East Gate #${g.index} (~${g.targetDepthM.toLocaleString()}m)`,
        targetDepthM: g.targetDepthM,
        depthM,
        axis: "east",
        isSurface: false,
      });
    }

    // West & East equatorial surface gates just outside solid circle
    pushTp({
      id: "tp_west_surface",
      sub: 97,
      tier: 1,
      index: 97,
      col: EARTH_CX - 1000,
      row: EARTH_CY,
      name: "West Surface Gate (0m)",
      targetDepthM: 0,
      depthM: 0,
      axis: "west",
      isSurface: true,
    });
    pushTp({
      id: "tp_east_surface",
      sub: 98,
      tier: 1,
      index: 98,
      col: EARTH_CX + 1000,
      row: EARTH_CY,
      name: "East Surface Gate (0m)",
      targetDepthM: 0,
      depthM: 0,
      axis: "east",
      isSurface: true,
    });

    _earthExtraTpCacheKey = key;
    _earthExtraTpList = list;
    _earthExtraTpByCoord = byCoord;
    return list;
  }

  function getEarthExtraTeleportAt(c, r, baseTeleports = [], seed = 1337) {
    if (baseTeleports && baseTeleports.length > 0) {
      getEarthExtraTeleports(baseTeleports, seed);
    }
    return _earthExtraTpByCoord.get(`${c},${r}`) || null;
  }

  // 4-Corner Surface Rim Gates + Size/Speed-Scaled 4-Axis Underground Teleports for non-Earth bodies
  const _bodyTpCache = new Map();

  function getBodyAxisTeleports(body, seed = 1337) {
    if (!body || body.id === "earth" || body.radius < 35) return [];
    const key = `${body.id}|${seed}`;
    if (_bodyTpCache.has(key)) return _bodyTpCache.get(key).list;

    const list = [];
    const byCoord = new Map();
    const pushTp = (tp) => {
      list.push(tp);
      byCoord.set(`${tp.col},${tp.row}`, tp);
    };

    // Cardinal surface rim gates flush with flattened polar plateau (4-corner N/S/W/E for R>=90, N/S for 35<=R<90)
    const surfR = Math.ceil(body.collisionRadius);
    const surfAxes = body.radius >= 90
      ? [
          ["north", "North", 0, -surfR],
          ["south", "South", 0, surfR],
          ["west", "West", -surfR, 0],
          ["east", "East", surfR, 0],
        ]
      : [
          ["north", "North", 0, -surfR],
          ["south", "South", 0, surfR],
        ];
    for (let i = 0; i < surfAxes.length; i++) {
      const [axis, label, col, row] = surfAxes[i];
      pushTp({
        id: `ctp_${body.id}_surf_${axis}`,
        bodyId: body.id,
        sub: 94 + i,
        tier: 0,
        index: 1 + i,
        col,
        row,
        depthM: 0,
        axis,
        isSurface: true,
        name: `${body.name} ${label} Surface Gate (0m)`,
      });
    }

    // Underground 4-axis gates scaled by body size & max speed (small moons < 80 get 0 underground gates)
    if (body.radius >= 80) {
      let maxTiers = 2;
      if (body.id === "sun") maxTiers = 14;
      else if (body.radius >= 8000) maxTiers = body.id === "jupiter" ? 10 : 8;
      else if (body.radius >= 3000) maxTiers = 6;
      else if (body.radius >= 500) maxTiers = 4;
      else if (body.radius >= 350) maxTiers = 3;
      else maxTiers = 2;

      const coreRForAxes = Math.ceil(getBodyCoreRadius(body));
      const minDCore = Math.max(12, coreRForAxes + 5);
      const step = Math.max(40, (body.radius - minDCore - 4) / (maxTiers + 0.5));
      const jitterMax = Math.min(35, Math.floor(step * 0.16));

      for (let t = 1; t <= maxTiers; t++) {
        const h = coordHash(seed || 1337, body.idx, t * 71, 911);
        const maxDepthFromSurf = Math.max(20, body.radius - minDCore);
        const depthFromSurf = Math.max(20, Math.min(maxDepthFromSurf, Math.round(t * step) + ((h % (jitterMax * 2 + 1)) - jitterMax)));
        const dCore = Math.max(minDCore, body.radius - depthFromSurf);
        const latOff = (((h >>> 8) % 25) - 12);
        const depthM = Math.round(depthFromSurf * 5);

        const axes = [
          ["north", "N", latOff, -dCore],
          ["south", "S", latOff, dCore],
          ["west", "W", -dCore, latOff],
          ["east", "E", dCore, latOff],
        ];
        for (let a = 0; a < axes.length; a++) {
          const [axis, abbr, col, row] = axes[a];
          pushTp({
            id: `ctp_${body.id}_${t}_${axis}`,
            bodyId: body.id,
            sub: 40 + ((t * 4 + a) % 50),
            tier: t,
            index: 10 + t * 4 + a,
            col: Math.round(col),
            row: Math.round(row),
            depthM,
            axis,
            isSurface: false,
            name: `${body.name} ${abbr}-Gate #${t} (${depthM.toLocaleString()}m)`,
          });
        }
      }
      // Core Gate right outside the proportional circular core
      const coreR = Math.ceil(getBodyCoreRadius(body));
      const coreGateRow = -Math.max(4, coreR + 3);
      pushTp({
        id: `ctp_${body.id}_core_n`,
        bodyId: body.id,
        sub: 92,
        tier: maxTiers + 1,
        index: 10 + (maxTiers + 1) * 4,
        col: 0,
        row: coreGateRow,
        depthM: Math.round((body.radius + coreGateRow) * 5),
        axis: "north",
        isSurface: false,
        name: `${body.name} Core Gate (${Math.round((body.radius + coreGateRow) * 5).toLocaleString()}m)`,
      });
    }

    const entry = { list, byCoord };
    _bodyTpCache.set(key, entry);
    return list;
  }

  function getBodyAxisTeleportAt(body, c, r, seed = 1337) {
    if (!body || body.id === "earth" || body.radius < 35) return null;
    const key = `${body.id}|${seed}`;
    if (!_bodyTpCache.has(key)) getBodyAxisTeleports(body, seed);
    return _bodyTpCache.get(key)?.byCoord.get(`${c},${r}`) || null;
  }

  // Distinct rich multi-band strata palettes for big planets & The Sun + exact matching required drill level
  const BODY_STRATA_PALETTES = {
    sun: [
      "#f59e0b", "#f97316", "#ea580c", "#dc2626", "#b91c1c", "#991b1b", "#be123c",
      "#9d174d", "#7e22ce", "#a16207", "#ca8a04", "#eab308", "#facc15", "#fde047",
    ],
    jupiter: [
      "#d97736", "#c2632b", "#b45309", "#9a3412", "#7c2d12", "#57534e",
      "#475569", "#334155", "#1e3a5f", "#1e293b", "#2e1065", "#181529",
    ],
    saturn: [
      "#d4a359", "#c08d42", "#a87632", "#8f6126", "#734d20", "#5b4228",
      "#473b33", "#3b3742", "#2d2d44", "#24223d", "#1d1a33", "#151226",
    ],
    uranus: [
      "#67e8f9", "#38bdf8", "#0ea5e9", "#0284c7", "#0369a1",
      "#075985", "#1e40af", "#1e3a8a", "#1e1b4b", "#151226",
    ],
    neptune: [
      "#3b82f6", "#2563eb", "#1d4ed8", "#1e40af", "#1e3a8a",
      "#312e81", "#3730a3", "#4c1d95", "#2e1065", "#141124",
    ],
    mars: [
      "#c25934", "#a84426", "#8c3520", "#732d22", "#5c2726", "#45232a", "#2e1c2b", "#1a1423",
    ],
    venus: [
      "#e0a448", "#c88735", "#ab6c28", "#8f5422", "#703f20", "#522f21", "#362020", "#1e141c",
    ],
    moon: [
      "#cbd5e1", "#94a3b8", "#64748b", "#475569", "#334155", "#1e293b",
    ],
  };

  function blendRgbHex(hexA, hexB, t) {
    const a = hexToRgb(hexA, [100, 116, 139]);
    const b = hexToRgb(hexB, [24, 21, 41]);
    const k = Math.max(0, Math.min(1, t));
    const r = Math.round(a[0] * (1 - k) + b[0] * k);
    const g = Math.round(a[1] * (1 - k) + b[1] * k);
    const bl = Math.round(a[2] * (1 - k) + b[2] * k);
    return `#${((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1)}`;
  }

  function getBodyLayerInfo(body, depthPct, seed) {
    if (!body || body.id === "earth") {
      return { layerIdx: 0, nLayers: 1, reqDrillLv: 1, color: body?.crustColor || "#6e4726", name: "Crust" };
    }
    const mins = body.minerals && body.minerals.length ? body.minerals : [21];
    const palette = BODY_STRATA_PALETTES[body.id] || null;
    const nLayers = palette
      ? palette.length
      : (body.kind === "moon" && body.id !== "moon" ? Math.min(3, Math.max(2, mins.length)) : Math.max(1, mins.length));
    const surfLv = getBodySurfaceDrillLv(body, seed);
    const coreLv = getBodyCoreDrillLv(body, seed);
    const layerIdx = Math.min(nLayers - 1, Math.max(0, Math.floor(Math.max(0, Math.min(0.9999, depthPct)) * nLayers)));
    const t = nLayers <= 1 ? 0 : layerIdx / (nLayers - 1);
    const reqDrillLv = nLayers <= 1
      ? surfLv
      : Math.min(coreLv, Math.round(surfLv + t * Math.max(0, coreLv - surfLv)));
    let color;
    if (palette) {
      color = palette[layerIdx];
    } else if (t < 0.5) {
      color = blendRgbHex(body.crustColor || "#64748b", body.mantleColor || "#334155", t * 2);
    } else {
      color = blendRgbHex(body.mantleColor || "#334155", "#181529", (t - 0.5) * 2);
    }
    const name = layerIdx === 0 ? "Crust" : layerIdx === nLayers - 1 ? "Deep Core Crust" : `Mantle L${layerIdx + 1}`;
    return { layerIdx, nLayers, reqDrillLv, color, name };
  }

  const _layerColorLutCache = new Map();
  function getBodyLayerColorLut(body, seed) {
    if (!body) return null;
    const key = `${body.id}|${seed || 1337}`;
    const hit = _layerColorLutCache.get(key);
    if (hit) return hit;
    if (_layerColorLutCache.size >= 40) {
      const oldest = _layerColorLutCache.keys().next().value;
      if (oldest !== undefined) _layerColorLutCache.delete(oldest);
    }
    const lut = new Uint8Array(1024 * 3);
    for (let i = 0; i < 1024; i++) {
      const dPct = i / 1023;
      const li = getBodyLayerInfo(body, dPct, seed);
      const rgb = hexToRgb(li.color, [100, 116, 139]);
      const o = i * 3;
      lut[o] = rgb[0];
      lut[o + 1] = rgb[1];
      lut[o + 2] = rgb[2];
    }
    _layerColorLutCache.set(key, lut);
    return lut;
  }

  // Item #11: Cross-planet ores strictly from earlier campaign worlds on PLANETS ONLY
  // (Excludes Earth, The Moon, all moons, and The Sun!)
  const EARTH_IMPORT_POOL = [11, 13, 15, 17, 19, 20];
  const _importedPoolCache = Object.create(null);
  function getImportedMineralsForBody(body) {
    if (!body || body.id === "earth" || body.id === "moon" || body.id === "sun" || body.parentId || body.kind !== "planet") {
      return [];
    }
    if (_importedPoolCache[body.id]) return _importedPoolCache[body.id];
    const myIdx = PROGRESSION_ORDER.indexOf(body.id);
    if (myIdx <= 0) {
      _importedPoolCache[body.id] = [];
      return [];
    }
    const pool = EARTH_IMPORT_POOL.slice();
    for (let i = 0; i < myIdx; i++) {
      const prevBody = BODY_BY_ID[PROGRESSION_ORDER[i]];
      if (!prevBody || !Array.isArray(prevBody.minerals) || prevBody.minerals.length === 0) continue;
      // Weight more recent prior worlds slightly higher while preserving earlier campaign ores
      const picks = i >= myIdx - 2 ? prevBody.minerals : prevBody.minerals.slice(-2);
      for (let p = 0; p < picks.length; p++) {
        pool.push(picks[p]);
      }
    }
    _importedPoolCache[body.id] = pool;
    return pool;
  }

  function isNativeMineralForBody(body, mineralIdx) {
    if (!body) return true;
    if (body.id === "earth") return mineralIdx >= 1 && mineralIdx <= 20;
    if (body.hasExclusiveOre && body.exclusiveOreIndex === mineralIdx) return true;
    return Array.isArray(body.minerals) && body.minerals.includes(mineralIdx);
  }

  function evalMacroVein(body, mc, mr, macro, mins, imported, densityMult, seed, oreMult) {
    const vh = coordHash(seed || 1337, body.idx + 77, mc * 31 + 13, mr * 47 + 29);
    const vc = mc * macro + 3 + (vh % Math.max(2, macro - 6));
    const vr = mr * macro + 3 + ((vh >>> 8) % Math.max(2, macro - 6));
    const vDist = Math.hypot(vc, vr);
    if (vDist > body.radius - 2 || vDist < 4) return null;
    const vDepthPct = Math.max(0, Math.min(0.9999, (body.radius - vDist) / Math.max(1, body.radius)));

    const isImported = imported.length > 0 && ((vh >>> 12) % 100) < 28;
    let mineralIdx = 0;
    let rank = 0;
    let baseChance = 0;

    if (isImported) {
      mineralIdx = imported[(vh >>> 6) % imported.length];
      rank = 1;
      baseChance = 95;
    } else {
      const rankRoll = (vh >>> 16) % 100;
      rank = Math.min(mins.length - 1, Math.floor(vDepthPct * mins.length));
      if (rankRoll < 12 && rank > 0) rank--;
      mineralIdx = mins[rank];
      baseChance = rank === 0 ? 150 : rank === 1 ? 105 : rank === 2 ? 75 : rank === 3 ? 52 : rank === 4 ? 38 : 28;
    }

    const spawnChance = Math.min(850, Math.round(baseChance * densityMult * Math.max(0.5, oreMult)));
    if (((vh >>> 20) % 1000) >= spawnChance) return null;

    const sizeRoll = ((vh >>> 4) ^ (vh >>> 14)) % 100;
    let veinR = 1.4;
    if (isImported) {
      veinR = sizeRoll < 65 ? 1.05 + ((vh & 7) / 10) : 1.9 + ((vh & 15) / 11);
    } else if (rank === 0) {
      if (sizeRoll < 35) veinR = 1.05 + ((vh & 7) / 10);
      else if (sizeRoll < 75) veinR = 2.0 + ((vh & 15) / 9);
      else veinR = 4.2 + ((vh & 11) / 10);
    } else if (rank === 1) {
      if (sizeRoll < 52) veinR = 1.05 + ((vh & 7) / 10);
      else if (sizeRoll < 88) veinR = 2.0 + ((vh & 15) / 9);
      else veinR = 4.2 + ((vh & 11) / 10);
    } else {
      if (sizeRoll < 70) veinR = 1.05 + ((vh & 7) / 10);
      else if (sizeRoll < 95) veinR = 2.0 + ((vh & 15) / 9);
      else veinR = 4.2 + ((vh & 11) / 10);
    }
    return { vc, vr, veinR, phase: vh & 63, mineralIdx };
  }

  // O(1) deterministic macro-cell chunked cosmic ore generator (Small 1-10, Medium 11-49, Big 50+)
  // Plus ~20% ultra-rare exclusive Moon Ores (EXACTLY 1 small vein of 1-10 ores per moon!)
  // Plus cross-planet imported prior-campaign ores on eligible planets (Item #11)
  function getCosmicChunkMineral(body, c, r, seed, oreMult = 1.0) {
    if (body.hasExclusiveOre && body.exclusiveOreIndex) {
      const eh = coordHash(seed || 1337, body.idx + 333, 17, 53);
      const maxR = Math.max(6, Math.min(body.radius - 4, Math.round(body.radius * 0.55)));
      const ang = ((eh & 1023) / 1024) * Math.PI * 2;
      const distV = Math.max(5, Math.min(maxR, 5 + (((eh >>> 10) & 255) / 255) * (maxR - 5)));
      const evc = Math.round(Math.cos(ang) * distV);
      const evr = Math.round(Math.sin(ang) * distV);
      const edx = c - evc;
      const edy = r - evr;
      if (Math.abs(edx) <= 2 && Math.abs(edy) <= 2 && Math.hypot(edx, edy) <= 1.45) {
        return body.exclusiveOreIndex;
      }
    }

    const mins = body.minerals && body.minerals.length ? body.minerals : [21];
    const imported = getImportedMineralsForBody(body);
    const macro = body.radius < 120 ? 10 : 18;
    const mc0 = Math.floor(c / macro);
    const mr0 = Math.floor(r / macro);
    const densityMult = body.id === "moon" ? 1.4 : 1.0;

    for (let dm = -1; dm <= 1; dm++) {
      for (let dn = -1; dn <= 1; dn++) {
        const vein = evalMacroVein(body, mc0 + dm, mr0 + dn, macro, mins, imported, densityMult, seed, oreMult);
        if (!vein) continue;
        const dx = c - vein.vc;
        const dy = r - vein.vr;
        if (Math.abs(dx) > 6 || Math.abs(dy) > 6) continue;
        const wob = 0.78 + 0.38 * Math.sin(Math.atan2(dy, dx) * 3 + vein.phase);
        const dH = Math.hypot(dx, dy);
        if (dH <= vein.veinR * wob) {
          const edgeNoise = coordHash(seed || 1337, body.idx, c, r) % 100;
          if (edgeNoise < 92 || dH < 1.2) {
            return vein.mineralIdx;
          }
        }
      }
    }
    return 0;
  }

  // Ultra-fast viewport macro-cell vein pre-pass (100x+ faster than calling getCosmicChunkMineral per tile!)
  // Produces EXACT same mineral index per cell as getCosmicChunkMineral.
  function buildCosmicVeinMapRect(body, startC, endC, startR, endR, seed, oreMult = 1.0, outBuf = null) {
    const visCols = Math.max(1, endC - startC + 1);
    const visRows = Math.max(1, endR - startR + 1);
    const need = visCols * visRows;
    const buf = outBuf && outBuf.length >= need ? outBuf : new Uint16Array(need);
    buf.fill(0, 0, need);
    if (!body || body.id === "earth") return buf;

    const mins = body.minerals && body.minerals.length ? body.minerals : [21];
    const imported = getImportedMineralsForBody(body);
    const macro = body.radius < 120 ? 10 : 18;
    const densityMult = body.id === "moon" ? 1.4 : 1.0;

    const mcMin = Math.floor(startC / macro) - 1;
    const mcMax = Math.floor(endC / macro) + 1;
    const mrMin = Math.floor(startR / macro) - 1;
    const mrMax = Math.floor(endR / macro) + 1;

    // Note: iterate in exact same order as getCosmicChunkMineral (first match wins, overwrite only if empty)
    for (let mc = mcMin; mc <= mcMax; mc++) {
      for (let mr = mrMin; mr <= mrMax; mr++) {
        const vein = evalMacroVein(body, mc, mr, macro, mins, imported, densityMult, seed, oreMult);
        if (!vein) continue;
        const r0 = Math.max(startR, vein.vr - 6);
        const r1 = Math.min(endR, vein.vr + 6);
        const c0 = Math.max(startC, vein.vc - 6);
        const c1 = Math.min(endC, vein.vc + 6);
        if (c0 > c1 || r0 > r1) continue;
        for (let r = r0; r <= r1; r++) {
          const dy = r - vein.vr;
          const rowOff = (r - startR) * visCols;
          for (let c = c0; c <= c1; c++) {
            const idx = rowOff + (c - startC);
            if (buf[idx] !== 0) continue;
            const dx = c - vein.vc;
            const wob = 0.78 + 0.38 * Math.sin(Math.atan2(dy, dx) * 3 + vein.phase);
            const dH = Math.hypot(dx, dy);
            if (dH <= vein.veinR * wob) {
              const edgeNoise = coordHash(seed || 1337, body.idx, c, r) % 100;
              if (edgeNoise < 92 || dH < 1.2) {
                buf[idx] = vein.mineralIdx;
              }
            }
          }
        }
      }
    }

    if (body.hasExclusiveOre && body.exclusiveOreIndex) {
      const eh = coordHash(seed || 1337, body.idx + 333, 17, 53);
      const maxR = Math.max(6, Math.min(body.radius - 4, Math.round(body.radius * 0.55)));
      const ang = ((eh & 1023) / 1024) * Math.PI * 2;
      const distV = Math.max(5, Math.min(maxR, 5 + (((eh >>> 10) & 255) / 255) * (maxR - 5)));
      const evc = Math.round(Math.cos(ang) * distV);
      const evr = Math.round(Math.sin(ang) * distV);
      for (let edy = -2; edy <= 2; edy++) {
        const rr = evr + edy;
        if (rr < startR || rr > endR) continue;
        for (let edx = -2; edx <= 2; edx++) {
          const cc = evc + edx;
          if (cc < startC || cc > endC) continue;
          if (Math.hypot(edx, edy) <= 1.45) {
            buf[(rr - startR) * visCols + (cc - startC)] = body.exclusiveOreIndex;
          }
        }
      }
    }
    return buf;
  }

  // O(1) Procedural Cell Generator for any circular planet/moon (and Earth outside its core 42x2000 strip)
  function getPlanetTile(body, c, r, seed, editsMap, oreMult = 1.0) {
    if (editsMap) {
      const ed = editsMap[`${c},${r}`];
      if (ed !== undefined) return ed;
    }

    const dc = body.id === "earth" ? c - EARTH_CX : c;
    const dr = body.id === "earth" ? r - EARTH_CY : r;
    const dist = Math.hypot(dc, dr);

    if (body.id === "earth") {
      const xTp = getEarthExtraTeleportAt(c, r, null, seed);
      if (xTp && xTp.isSurface) return { type: TILE.TELEPORT, sub: xTp.sub };
      if (dist > EARTH_SOLID_R) return { type: TILE.EMPTY, sub: 0 };
      if (xTp) return { type: TILE.TELEPORT, sub: xTp.sub };
    } else {
      const axisTp = getBodyAxisTeleportAt(body, c, r, seed);
      if (axisTp && axisTp.isSurface) return { type: TILE.TELEPORT, sub: axisTp.sub };
      if (dist > body.collisionRadius) return { type: TILE.EMPTY, sub: 0 };
      if (axisTp) return { type: TILE.TELEPORT, sub: axisTp.sub };
    }

    // Proportional circular Planet Core (Earth dia=25, min dia=3, always 3 layers, 1 red center block)
    const coreR = getBodyCoreRadius(body);
    const coreSub = getCoreLayerSub(dc, dr, coreR);
    if (coreSub > 0) return { type: TILE.CORE, sub: coreSub };

    const h = coordHash(seed || 1337, body.idx, c, r);
    const surfDist = body.radius - dist;
    const depthPct = Math.max(0, Math.min(1, surfDist / Math.max(1, body.radius)));

    if (body.id === "earth") {
      const effR = getEarthRadialRow(c, r);
      if (effR === 0) return { type: TILE.DIRT, sub: 0 };
      if (effR >= 930) return { type: TILE.DIRT, sub: 0 };

      // Sparse ~1.0% natural 2x2 caverns matching world.js density
      if (effR > 12) {
        const ch = coordHash(seed || 1337, 991, Math.floor(c / 2), Math.floor(r / 2));
        if ((ch % 1000) < 10) return { type: TILE.EMPTY, sub: 0 };
      }

      // Exact same mineral frequency & depth-weighted pool as world.js (scaled by difficulty / co-op oreMult)
      const depthFrac = Math.max(0, Math.min(1, effR / 929));
      const targetTileFreq = Math.min(0.72, (0.026 + depthFrac * 0.032) * Math.max(0.5, oreMult));
      const roll = (h % 10000) / 10000;
      if (roll < targetTileFreq) {
        let totalW = 0;
        const mins = C.MINERALS;
        for (let m = 0; m < mins.length; m++) {
          const min = mins[m];
          if (effR >= min.minRow && effR <= min.maxRow) {
            const span = Math.max(1, min.maxRow - min.minRow);
            const centerBias = 1.0 - Math.abs((effR - (min.minRow + span * 0.45)) / (span * 0.65)) * 0.45;
            totalW += Math.max(1, min.weight * Math.max(0.4, centerBias));
          }
        }
        if (totalW > 0) {
          let pick = (((h >>> 12) % 10000) / 10000) * totalW;
          let chosen = 1;
          for (let m = 0; m < mins.length; m++) {
            const min = mins[m];
            if (effR >= min.minRow && effR <= min.maxRow) {
              const span = Math.max(1, min.maxRow - min.minRow);
              const centerBias = 1.0 - Math.abs((effR - (min.minRow + span * 0.45)) / (span * 0.65)) * 0.45;
              const w = Math.max(1, min.weight * Math.max(0.4, centerBias));
              pick -= w;
              if (pick <= 0) {
                chosen = min.index;
                break;
              }
            }
          }
          return { type: TILE.MINERAL, sub: chosen };
        }
      }

      // Exact same hazards as world.js
      if (effR >= 34) {
        const hp = ((h >>> 8) % 10000) / 10000;
        const boulderChance = Math.min(0.085, 0.02 + ((effR - 34) / 950) * 0.08);
        if (hp < boulderChance) return { type: TILE.BOULDER, sub: 0 };
        if (effR >= 105 && hp < boulderChance + 0.018) return { type: TILE.GAS, sub: 0 };
        if (effR >= 195 && hp < boulderChance + 0.036) return { type: TILE.LAVA, sub: 0 };
      }

      // Rare buried relics matching world.js
      if (effR >= 22 && ((h >>> 20) % 10000) < 7) {
        return { type: TILE.RELIC, sub: effR < 180 ? 1 : effR < 460 ? 2 : 3 };
      }

      return { type: TILE.DIRT, sub: 0 };
    }

    // Sparse natural pockets inside cosmic bodies (ZERO holes inside The Sun!)
    const caveChance = body.id === "sun" ? 0 : body.radius > 1500 ? 10 : body.radius > 300 ? 6 : 3;
    if (caveChance > 0 && surfDist > 2 && surfDist < body.radius - 10 && (h % 100) < caveChance) {
      return { type: TILE.EMPTY, sub: 0 };
    }

    // Chunked cosmic mineral veins (Small 1-10, Medium 11-49, Big 50+)
    if (surfDist >= 1.5) {
      const mIdx = getCosmicChunkMineral(body, c, r, seed, oreMult);
      if (mIdx > 0) return { type: TILE.MINERAL, sub: mIdx };
    }

    const li = getBodyLayerInfo(body, depthPct, seed);
    return { type: TILE.DIRT, sub: Math.min(10, 2 + li.layerIdx) };
  }

  function getBodyBlockInfo(body, tile, dc, dr, seed) {
    if (!body) return null;
    const dist = Math.hypot(dc, dr);
    const depthPct = Math.max(0, Math.min(1, (body.radius - dist) / Math.max(1, body.radius)));
    const surfLv = getBodySurfaceDrillLv(body, seed);
    const li = getBodyLayerInfo(body, depthPct, seed);
    const bodyOrder = Math.max(0, PROGRESSION_ORDER.indexOf(body.parentId || body.id));
    // Normalize fuel progression across base mineral layers so richer visual strata don't inflate fuel cost
    const baseLayers = Math.max(1, (body.minerals && body.minerals.length) || 1);
    const normPos = Math.max(0, Math.min(baseLayers - 0.0001, depthPct * baseLayers));
    const normLayerIdx = Math.min(baseLayers - 1, Math.floor(normPos));
    const inLayerFrac = Math.max(0, Math.min(1, normPos - normLayerIdx));
    const curLayerF = 1 + normLayerIdx * 0.36;
    const nextLayerF = 1 + (normLayerIdx + 1) * 0.36;
    const smoothLayerF = curLayerF + (nextLayerF - curLayerF) * (inLayerFrac * 0.65);
    const tierFuelBase = 48 * Math.pow(2.45, bodyOrder) * smoothLayerF;
    const depthNorm = li.layerIdx / Math.max(1, li.nLayers - 1);
    const drillTiers = getMergedTiers("drill");

    if (tile.type === TILE.MINERAL) {
      const m = getAnyMineralByIndex(tile.sub);
      const reqLv = Math.max(surfLv, m ? m.minDrillLv : surfLv);
      const expW = Math.max(1, Math.min(body.maxDrillWidth || 5, drillTiers[reqLv]?.digWidth || 1));
      return {
        reqDrillLv: reqLv,
        durationBase: (0.68 + 0.42 * depthNorm) / Math.sqrt(expW),
        fuelBase: tierFuelBase * 1.35 * Math.pow(1.10, Math.max(0, reqLv - surfLv)),
        name: m ? m.name : "Cosmic Ore",
        value: m ? m.value : 4400000,
        slots: m ? m.slots : 2,
      };
    }
    if (tile.type === TILE.CORE) {
      const coreLv = getBodyCoreDrillLv(body, seed);
      const coreR = getBodyCoreRadius(body);
      const ringScale = tile.sub === 3 ? 1.0 : Math.max(0.22, 1 / Math.max(1, coreR / 12));
      const mult = (tile.sub === 3 ? 14.0 : tile.sub === 2 ? 6.5 : 3.2) * ringScale;
      return {
        reqDrillLv: coreLv,
        durationBase: mult,
        fuelBase: tierFuelBase * 2.4 * mult * 0.35,
        name: `${body.name} Core`,
      };
    }
    const reqLayerLv = li.reqDrillLv;
    const expW = Math.max(1, Math.min(body.maxDrillWidth || 5, drillTiers[reqLayerLv]?.digWidth || 1));
    return {
      reqDrillLv: reqLayerLv,
      durationBase: (0.32 + 0.52 * Math.pow(depthNorm, 1.35)) / expW,
      fuelBase: tierFuelBase,
      name: `${body.name} ${li.name}`,
    };
  }

  function drawCosmicTile(ctx, px, py, tile, body, time, c = 0, r = 0, surfaceMask = 0, tileW = C.TILE_SIZE, tileH = tileW) {
    const W = Math.max(1, Math.round(tileW));
    const H = Math.max(1, Math.round(tileH));
    const S = W;
    const P = W / 16;
    const PV = H / 16;
    const x = Math.round(px);
    const y = Math.round(py);
    const rx = (u) => x + Math.round(u * P);
    const ry = (v) => y + Math.round(v * PV);
    const rw = (u0, u1) => Math.max(1, rx(u1) - rx(u0));
    const rh = (v0, v1) => Math.max(1, ry(v1) - ry(v0));
    const isSun = body.id === "sun";
    const radialDist = Math.hypot(c, r);
    const isRimTp = radialDist > body.collisionRadius;

    if (tile.type === TILE.EMPTY) {
      // Opaque underground cave interior (never starry space!)
      ctx.fillStyle = isSun ? "#7c2d12" : "#111524";
      ctx.fillRect(x, y, W, H);
      ctx.fillStyle = isSun ? "rgba(253, 224, 71, 0.2)" : "rgba(148, 163, 184, 0.14)";
      ctx.fillRect(rx(2), y, rw(2, 3), H);
      ctx.fillRect(rx(13), y, rw(13, 14), H);
      ctx.fillRect(rx(2), ry(4), rw(2, 14), rh(4, 5));
      ctx.fillRect(rx(2), ry(11), rw(2, 14), rh(11, 12));
      ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
      ctx.fillRect(x, ry(15), W, y + H - ry(15));
      ctx.fillRect(rx(15), y, x + W - rx(15), H);
      return;
    }
    if (tile.type === TILE.TELEPORT) {
      if (!isRimTp) {
        ctx.fillStyle = isSun ? "#7c2d12" : "#111827";
        ctx.fillRect(x, y, W, H);
      }
      ctx.fillStyle = "#334155";
      ctx.fillRect(rx(1), ry(13), rw(1, 15), rh(13, 16));
      ctx.fillStyle = "#94a3b8";
      ctx.fillRect(rx(2), ry(13), rw(2, 14), rh(13, 14));
      const pulse = 0.65 + 0.35 * Math.sin(time * 5);
      ctx.fillStyle = "#7e22ce";
      ctx.fillRect(rx(3), ry(3), rw(3, 13), rh(3, 13));
      ctx.fillStyle = `rgba(34, 211, 238, ${pulse})`;
      ctx.fillRect(rx(5), ry(5), rw(5, 11), rh(5, 12));
      ctx.fillStyle = "#ecfeff";
      ctx.fillRect(rx(6), ry(7), rw(6, 10), rh(7, 10));
      return;
    }
    if (tile.type === TILE.CORE) {
      const col = tile.sub === 3 ? "#ff1f3d" : tile.sub === 2 ? "#ff7300" : "#fde047";
      const mid = tile.sub === 3 ? "#ff4769" : tile.sub === 2 ? "#ffaa00" : "#fef08a";
      ctx.fillStyle = col;
      ctx.fillRect(x, y, W, H);
      ctx.fillStyle = mid;
      ctx.fillRect(rx(3), ry(3), rw(3, 13), rh(3, 13));
      ctx.fillStyle = "#ffffff";
      if (Math.sin(time * 6 + tile.sub) > 0) ctx.fillRect(rx(5), ry(5), rw(5, 11), rh(5, 11));
      return;
    }

    // Use TRUE RADIAL DEPTH via getBodyLayerInfo so same-looking blocks always share exact drill level!
    const depthPct = Math.max(0, Math.min(1, (body.radius - radialDist) / Math.max(1, body.radius)));
    const li = getBodyLayerInfo(body, depthPct, 1337);
    const base = li.color;

    ctx.fillStyle = base;
    ctx.fillRect(x, y, W, H);

    // Fast LOD path when tiles are tiny (max-width drills 7b..60b -> smooth 60 FPS!)
    if (W < 14) {
      if (surfaceMask > 0) {
        const rim = isSun ? "#fef08a" : (body.color || "#cbd5e1");
        ctx.fillStyle = rim;
        if (surfaceMask & 1) ctx.fillRect(x, y, W, 1);
        if (surfaceMask & 2) ctx.fillRect(x, y + H - 1, W, 1);
        if (surfaceMask & 4) ctx.fillRect(x, y, 1, H);
        if (surfaceMask & 8) ctx.fillRect(x + W - 1, y, 1, H);
      }
      if (tile.type === TILE.MINERAL) {
        const m = getAnyMineralByIndex(tile.sub);
        if (m) {
          const isNat = isNativeMineralForBody(body, tile.sub);
          const flicker = isNat
            ? Math.sin(time * 6.5 + c * 1.1 + r * 1.7) > 0.84
            : Math.sin(time * 1.6 + c * 1.1 + r * 1.7) > 0.86;
          ctx.fillStyle = flicker ? (m.shineColor || "#ffffff") : m.color;
          const gs = Math.max(2, Math.round(W * 0.55));
          ctx.fillRect(x + Math.floor((W - gs) * 0.5), y + Math.floor((H - gs) * 0.5), gs, gs);
        }
      }
      return;
    }

    ctx.fillStyle = isSun ? "rgba(254, 240, 138, 0.28)" : "rgba(255,255,255,0.10)";
    ctx.fillRect(x, y, W, rh(0, 1));
    ctx.fillRect(x, y, rw(0, 1), H);
    ctx.fillStyle = isSun ? "rgba(154, 52, 18, 0.35)" : "rgba(0,0,0,0.32)";
    ctx.fillRect(x, ry(15), W, y + H - ry(15));
    ctx.fillRect(rx(15), y, x + W - rx(15), H);

    // Deterministic 16x16 rock/plasma speckles
    const h = coordHash(1337, body.idx, c, r);
    for (let i = 0; i < 6; i++) {
      const gx = 2 + (((h >>> (i * 4)) & 15) % 12);
      const gy = 2 + (((h >>> (i * 4 + 2)) & 15) % 12);
      ctx.fillStyle = isSun
        ? (i % 2 === 0 ? "rgba(254,249,195,0.35)" : "rgba(194,65,12,0.38)")
        : (i % 2 === 0 ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.28)");
      ctx.fillRect(rx(gx), ry(gy), rw(gx, gx + (i % 3 === 0 ? 2 : 1)), rh(gy, gy + 1));
    }

    // Crisp surface regolith/crust rim on sky-exposed edges
    if (surfaceMask > 0) {
      const rim = isSun ? "#fef08a" : (body.color || "#cbd5e1");
      if (surfaceMask & 1) { ctx.fillStyle = rim; ctx.fillRect(x, y, S, rh(0, 2)); ctx.fillStyle = "rgba(255,255,255,0.4)"; ctx.fillRect(x, y, S, rh(0, 1)); }
      if (surfaceMask & 2) { ctx.fillStyle = rim; ctx.fillRect(x, ry(14), S, y + S - ry(14)); ctx.fillStyle = "rgba(255,255,255,0.4)"; ctx.fillRect(x, ry(15), S, y + S - ry(15)); }
      if (surfaceMask & 4) { ctx.fillStyle = rim; ctx.fillRect(x, y, rw(0, 2), S); ctx.fillStyle = "rgba(255,255,255,0.4)"; ctx.fillRect(x, y, rw(0, 1), S); }
      if (surfaceMask & 8) { ctx.fillStyle = rim; ctx.fillRect(rx(14), y, x + S - rx(14), S); ctx.fillStyle = "rgba(255,255,255,0.4)"; ctx.fillRect(rx(15), y, x + S - rx(15), S); }
    }

    if (tile.type === TILE.MINERAL) {
      const m = getAnyMineralByIndex(tile.sub);
      if (m) {
        const isNat = isNativeMineralForBody(body, tile.sub);
        const flicker = isNat
          ? Math.sin(time * 6.5 + c * 1.1 + r * 1.7) > 0.84
          : Math.sin(time * 1.6 + c * 1.1 + r * 1.7) > 0.86;
        const mainC = flicker ? m.shineColor : m.color;
        const drawGem = (cx, cy) => {
          if (m.shape === "bar") {
            ctx.fillStyle = m.edgeColor || "#090a0f";
            ctx.fillRect(rx(cx - 3), ry(cy - 2), rw(cx - 3, cx + 4), rh(cy - 2, cy + 2));
            ctx.fillStyle = mainC;
            ctx.fillRect(rx(cx - 2), ry(cy - 1), rw(cx - 2, cx + 3), rh(cy - 1, cy + 1));
            ctx.fillStyle = m.shineColor || "#ffffff";
            ctx.fillRect(rx(cx - 2), ry(cy - 1), rw(cx - 2, cx + 1), rh(cy - 1, cy));
          } else if (m.shape === "singularity" || m.shape === "crown") {
            ctx.fillStyle = m.edgeColor || "#090a0f";
            ctx.fillRect(rx(cx - 3), ry(cy - 3), rw(cx - 3, cx + 4), rh(cy - 3, cy + 4));
            ctx.fillStyle = mainC;
            ctx.fillRect(rx(cx - 2), ry(cy - 2), rw(cx - 2, cx + 3), rh(cy - 2, cy + 3));
            ctx.fillStyle = m.shineColor || "#ffffff";
            ctx.fillRect(rx(cx - 1), ry(cy - 1), rw(cx - 1, cx + 2), rh(cy - 1, cy + 2));
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(rx(cx), ry(cy), rw(cx, cx + 1), rh(cy, cy + 1));
          } else {
            ctx.fillStyle = m.edgeColor || "#090a0f";
            ctx.fillRect(rx(cx - 1), ry(cy - 3), rw(cx - 1, cx + 2), rh(cy - 3, cy + 4));
            ctx.fillRect(rx(cx - 3), ry(cy - 1), rw(cx - 3, cx + 4), rh(cy - 1, cy + 2));
            ctx.fillStyle = mainC;
            ctx.fillRect(rx(cx - 1), ry(cy - 1), rw(cx - 1, cx + 2), rh(cy - 1, cy + 2));
            ctx.fillRect(rx(cx), ry(cy - 2), rw(cx, cx + 1), rh(cy - 2, cy + 3));
            ctx.fillRect(rx(cx - 2), ry(cy), rw(cx - 2, cx + 3), rh(cy, cy + 1));
            ctx.fillStyle = m.shineColor || "#ffffff";
            ctx.fillRect(rx(cx - 1), ry(cy - 2), rw(cx - 1, cx), rh(cy - 2, cy));
          }
        };
        drawGem(5, 5);
        drawGem(11, 10);
      }
    }
  }

  // Space Achievements (zero spoilers: filtered cleanly by visibility!)
  const SPACE_ACHIEVEMENTS = [
    { id: "space_antipode_float", name: "Quantum Antipode Float", desc: "Stand motionless at 10,000m until Earth lifts you 1 block into weightlessness.", tier: 5, check: (s) => !!s.spaceUnlocked },
    { id: "space_extinguisher", name: "WALL-E Impulse", desc: "Purchase WALL-E Extinguisher Flight.", tier: 5, check: (s) => (s.upgrades?.walleFlight || 0) >= 1 },
    { id: "space_moon_fuel", name: "Trans-Lunar Ready", desc: "Upgrade Space Engine Lv.3 & Space Fuel Lv.3 for the Moon voyage.", tier: 4, check: (s) => (s.upgrades?.spaceFuel || 0) >= 3 && (s.upgrades?.spaceEngine || 0) >= 3 },
    { id: "space_visit_moon", name: "One Small Tread", desc: "Land gracefully on the Moon.", tier: 5, check: (s) => (s.visitedBodies || []).includes("moon") },
    { id: "space_core_moon", name: "Lunar Heartbreaker", desc: "Reach and shatter the Moon's Core.", tier: 5, check: (s) => (s.coredBodies || []).includes("moon") },
    { id: "space_visit_mercury", name: "Sun-Scorched Lander", desc: "Land on Mercury.", tier: 5, check: (s) => (s.visitedBodies || []).includes("mercury") },
    { id: "space_core_mercury", name: "Mercurian Core", desc: "Break Mercury's Core.", tier: 5, check: (s) => (s.coredBodies || []).includes("mercury") },
    { id: "space_visit_venus", name: "Acid Cloud Diver", desc: "Land on Venus.", tier: 5, check: (s) => (s.visitedBodies || []).includes("venus") },
    { id: "space_core_venus", name: "Venusian Heart", desc: "Break Venus's Core.", tier: 5, check: (s) => (s.coredBodies || []).includes("venus") },
    { id: "space_visit_mars", name: "Red Frontier", desc: "Land on Mars.", tier: 5, check: (s) => (s.visitedBodies || []).includes("mars") },
    { id: "space_visit_phobos", name: "Phobos Prospector", desc: "Land on Mars's moon Phobos.", tier: 4, check: (s) => (s.visitedBodies || []).includes("phobos") },
    { id: "space_visit_deimos", name: "Deimos Challenger", desc: "Reach Deimos.", tier: 5, check: (s) => (s.visitedBodies || []).includes("deimos") },
    { id: "space_core_mars", name: "Ares Core Breaker", desc: "Break Mars's Core.", tier: 5, check: (s) => (s.coredBodies || []).includes("mars") },
    { id: "space_visit_jupiter", name: "Leviathan Tamer", desc: "Survive 2.53g and land on Jupiter.", tier: 6, check: (s) => (s.visitedBodies || []).includes("jupiter") },
    { id: "space_core_jupiter", name: "Jovian Storm Core", desc: "Crack Jupiter's Core.", tier: 6, check: (s) => (s.coredBodies || []).includes("jupiter") },
    { id: "space_visit_saturn", name: "Lord of the Rings", desc: "Cross the rings and land on Saturn.", tier: 6, check: (s) => (s.visitedBodies || []).includes("saturn") },
    { id: "space_core_saturn", name: "Saturnian Heart", desc: "Crack Saturn's Core.", tier: 6, check: (s) => (s.coredBodies || []).includes("saturn") },
    { id: "space_visit_uranus", name: "Ice Giant Explorer", desc: "Land on Uranus.", tier: 6, check: (s) => (s.visitedBodies || []).includes("uranus") },
    { id: "space_core_uranus", name: "Cryo Core Breaker", desc: "Crack Uranus's Core.", tier: 6, check: (s) => (s.coredBodies || []).includes("uranus") },
    { id: "space_visit_neptune", name: "Azure Frontier", desc: "Land on Neptune.", tier: 6, check: (s) => (s.visitedBodies || []).includes("neptune") },
    { id: "space_core_neptune", name: "Neptunian Core", desc: "Crack Neptune's Core.", tier: 6, check: (s) => (s.coredBodies || []).includes("neptune") },
    { id: "space_visit_pluto", name: "Edge of the Kuiper Belt", desc: "Reach Pluto at 39.5 AU.", tier: 6, check: (s) => (s.visitedBodies || []).includes("pluto") },
    { id: "space_core_pluto", name: "Kuiper Monarch", desc: "Break Pluto's Core and unlock the Helios Corona Shield.", tier: 6, check: (s) => (s.coredBodies || []).includes("pluto") },
    { id: "space_helios_shield", name: "Star-Shielded", desc: "Buy the Helios Solar Corona Shield.", tier: 6, check: (s) => !!getMergedTiers("cooler")[s.upgrades?.cooler || 0]?.solarShield },
    { id: "space_visit_sun", name: "Star-Walker", desc: "Brave the Solar Corona and land on The Sun!", tier: 6, check: (s) => (s.visitedBodies || []).includes("sun") },
    { id: "space_core_sun", name: "SOLAR CONQUEROR", desc: "Shatter the Core of The Sun!", tier: 6, check: (s) => (s.coredBodies || []).includes("sun") },
  ];

  // Zero-spoiler filter: only expose basic space milestone once unlocked, Moon before Moon Core, and each body only after visiting or unlocking!
  function getVisibleSpaceAchievements(state) {
    if (!state || !state.spaceUnlocked) return [];
    const vis = state.visitedBodies || [];
    const unlockedSet = new Set(state.unlockedSpaceAch || []);
    const moonCored = (state.coredBodies || []).includes("moon");
    return SPACE_ACHIEVEMENTS.filter((a) => {
      if (unlockedSet.has(a.id) || a.check(state)) return true;
      if (a.id.startsWith("space_antipode") || a.id.startsWith("space_extinguisher") || a.id.startsWith("space_moon_fuel") || a.id === "space_visit_moon") {
        return true;
      }
      if (a.id === "space_core_moon") return vis.includes("moon");
      if (!moonCored) return false;
      // After Moon Core, reveal visit achievements for planets, and core achievements once visited!
      if (a.id.startsWith("space_core_")) {
        const bid = a.id.slice("space_core_".length);
        return vis.includes(bid);
      }
      return !a.id.startsWith("space_visit_phobos") && !a.id.startsWith("space_visit_deimos") || vis.includes("mars");
    });
  }

  function evaluateSpaceAchievements(state) {
    if (!state.spaceUnlocked) return [];
    if (!Array.isArray(state.unlockedSpaceAch)) state.unlockedSpaceAch = [];
    const unlockedSet = new Set(state.unlockedSpaceAch);
    const newly = [];
    for (const a of SPACE_ACHIEVEMENTS) {
      if (!unlockedSet.has(a.id) && a.check(state)) {
        unlockedSet.add(a.id);
        state.unlockedSpaceAch.push(a.id);
        newly.push(a);
      }
    }
    return newly;
  }

  // Compute net inverse-square gravity vector at universe coordinates (ux, uy)
  function computeSpaceGravity(ux, uy) {
    let gx = 0;
    let gy = 0;
    let dominantBody = BODY_BY_ID.earth;
    let dominantGMag = -1;
    let nearestSurfaceDist = Infinity;
    let nearestBody = BODY_BY_ID.earth;

    // Fast 2-pass check: check Sun + all 9 planets first, then only moons of nearby parents
    const evalBody = (b) => {
      const dx = b.sx - ux;
      const dy = b.sy - uy;
      const dist = Math.sqrt(dx * dx + dy * dy) || 0.001;
      // Within Earth's Hill sphere, suppress Sun's pull so straight-up liftoffs at high warp stay local
      if (b.id === "sun" && Math.hypot(ux - EARTH_SX, uy - EARTH_SY) < 250000) return dist;
      const alt = dist - b.collisionRadius;
      if (alt < nearestSurfaceDist) {
        nearestSurfaceDist = alt;
        nearestBody = b;
      }
      const rEff = Math.max(b.radius, dist);
      const ratio = b.radius / rEff;
      const g = b.g0 * GRAVITY_UNIT * ratio * ratio;
      if (g > dominantGMag) {
        dominantGMag = g;
        dominantBody = b;
      }
      // Neglect ultra-tiny far-away pull below 1e-5 to avoid drift noise
      if (g > 1e-5) {
        gx += (dx / dist) * g;
        gy += (dy / dist) * g;
      }
      return dist;
    };

    for (let i = 0; i < PRIMARY_BODIES.length; i++) {
      const p = PRIMARY_BODIES[i];
      const pDist = evalBody(p);
      const moons = MOONS_BY_PARENT[p.id];
      if (moons && moons.length > 0 && pDist <= (p.maxMoonOrbit || 0) + 60000) {
        for (let j = 0; j < moons.length; j++) {
          evalBody(moons[j]);
        }
      }
    }
    return {
      gx,
      gy,
      gMag: Math.hypot(gx, gy),
      dominantBody,
      dominantGMag,
      nearestBody,
      nearestSurfaceDist,
    };
  }

  // Strict Campaign Navigation Targets:
  // 1) Earth (home)
  // 2) Bodies where the player has already linked a teleport / landed
  // 3) The SINGLE next uncored campaign body (Moon -> Mars -> Venus -> Mercury -> Jupiter -> Saturn -> Uranus -> Neptune -> Pluto -> Sun)
  // 4) Nearby moons (lavender) ONLY when close (~2x planet diameter -> center dist <= 5 * parent.radius)
  function getSpaceNavTargets(ux, uy, state) {
    if (!state || !state.spaceUnlocked) return [];
    const targets = [];
    const seen = new Set();
    const pushUnique = (entry) => {
      if (!entry || !entry.body || seen.has(entry.body.id)) return;
      seen.add(entry.body.id);
      targets.push(entry);
    };

    const visitedSet = new Set(state.visitedBodies || ["earth"]);
    const coredSet = new Set(state.coredBodies || []);
    const tpBodies = new Set((state.bodyTeleports || []).map((t) => t.bodyId));

    // Find the single next uncored campaign target
    let nextTargetId = null;
    for (let i = 0; i < PROGRESSION_ORDER.length; i++) {
      const cid = PROGRESSION_ORDER[i];
      if (!coredSet.has(cid)) {
        nextTargetId = cid;
        break;
      }
    }

    // Always include Earth
    pushUnique({ body: BODY_BY_ID.earth, kind: "home", color: "#38bdf8" });

    // Item #14: Full Solar System nav targets unlocked across ALL difficulties!

    // Include bodies with a teleport / already visited (planets, Moon, dwarf planet, Sun)
    for (let i = 0; i < SOLAR_BODIES.length; i++) {
      const b = SOLAR_BODIES[i];
      if (b.id === "earth") continue;
      if (b.parentId && b.id !== "moon") continue;
      if (tpBodies.has(b.id) || visitedSet.has(b.id)) {
        pushUnique({
          body: b,
          kind: b.kind === "star" ? "star" : b.id === "moon" ? "moon_home" : "planet",
          color: b.id === nextTargetId ? "#fbbf24" : b.id === "sun" ? "#fb923c" : b.id === "moon" ? "#e2e8f0" : "#60a5fa",
        });
      }
    }

    // Always hint the SINGLE next campaign target if not yet visited
    if (nextTargetId && BODY_BY_ID[nextTargetId]) {
      pushUnique({
        body: BODY_BY_ID[nextTargetId],
        kind: "priority",
        color: "#fbbf24",
      });
    }

    // Nearby moons (lavender) ONLY when close to their parent planet (and after Moon Core!)
    if (coredSet.has("moon")) {
      const nearbyMoons = [];
      for (let i = 0; i < SOLAR_BODIES.length; i++) {
        const b = SOLAR_BODIES[i];
        if (!b.parentId || b.id === "moon") continue;
        const parent = BODY_BY_ID[b.parentId];
        if (parent) {
          const pDist = Math.hypot(ux - parent.sx, uy - parent.sy);
          const mDist = Math.hypot(ux - b.sx, uy - b.sy);
          if (pDist <= parent.radius * 5 || mDist <= Math.max(b.radius * 12, 2400)) {
            nearbyMoons.push({ body: b, kind: "moon", color: "#c084fc", d: mDist });
          }
        }
      }
      if (nearbyMoons.length > 0) {
        nearbyMoons.sort((a, b) => a.d - b.d);
        const limit = Math.min(12, nearbyMoons.length);
        for (let i = 0; i < limit; i++) pushUnique(nearbyMoons[i]);
      }
    }
    return targets;
  }

  // =========================================================================
  // 2D Rotating Pixel-Art Earth Globe (96x48 equirectangular, Americas left / Europe right)
  // =========================================================================
  const EARTH_MAP_W = 96;
  const EARTH_MAP_H = 48;
  let _earthEquirect = null;
  let _earthGlobeCanvas = null;
  let _earthGlobeCtx = null;
  let _earthGlobeImg = null;
  let _earthGlobePhase = -999999;

  function pointInPoly(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1];
      const xj = poly[j][0], yj = poly[j][1];
      const intersect = (yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function ensureEarthEquirect() {
    if (_earthEquirect) return _earthEquirect;
    // Longitude [-180, 180] deg, Latitude [-90 (North), +90 (South)] deg
    const polys = [
      // North America
      { col: "g", pts: [[-168, 65], [-145, 70], [-125, 70], [-105, 68], [-90, 62], [-78, 54], [-64, 52], [-56, 48], [-68, 42], [-75, 36], [-80, 26], [-82, 24], [-85, 30], [-95, 29], [-98, 22], [-88, 20], [-83, 10], [-90, 13], [-105, 20], [-112, 25], [-118, 34], [-124, 42], [-128, 52], [-140, 60], [-160, 58]] },
      // Greenland
      { col: "i", pts: [[-54, 62], [-44, 60], [-22, 70], [-18, 78], [-32, 83], [-56, 81], [-66, 74]] },
      // South America
      { col: "f", pts: [[-80, 10], [-70, 11], [-58, 7], [-48, 0], [-36, -6], [-39, -15], [-42, -24], [-52, -34], [-64, -42], [-67, -54], [-74, -52], [-73, -38], [-71, -20], [-80, -6]] },
      // Europe
      { col: "g", pts: [[-10, 36], [-9, 43], [-2, 48], [6, 54], [14, 56], [24, 58], [30, 60], [38, 68], [58, 69], [60, 52], [44, 44], [30, 46], [26, 40], [19, 41], [15, 38], [11, 44], [5, 43], [0, 38]] },
      // UK / Ireland
      { col: "g", pts: [[-10, 51], [-5, 58], [2, 56], [1, 50], [-6, 50]] },
      // Scandinavia
      { col: "g", pts: [[5, 60], [16, 70], [30, 71], [32, 63], [22, 59], [12, 58]] },
      // Africa
      { col: "g", pts: [[-17, 15], [-12, 26], [-6, 35], [10, 37], [22, 32], [32, 31], [43, 12], [51, 10], [41, -4], [39, -16], [32, -28], [20, -35], [14, -22], [10, -4], [2, 5], [-8, 5], [-14, 9]] },
      // Madagascar
      { col: "f", pts: [[44, -13], [50, -13], [48, -24], [43, -25]] },
      // Arabia & Asia
      { col: "g", pts: [[34, 31], [44, 38], [58, 52], [60, 69], [95, 74], [135, 71], [172, 66], [162, 55], [142, 48], [130, 38], [122, 30], [110, 20], [104, 10], [98, 2], [95, 16], [85, 18], [76, 8], [70, 22], [58, 24], [52, 14], [42, 14], [36, 24]] },
      // Japan
      { col: "g", pts: [[130, 31], [136, 36], [144, 44], [146, 40], [140, 33]] },
      // Indonesia / Maritime SE Asia
      { col: "f", pts: [[98, 2], [112, -2], [126, -6], [124, -10], [106, -8], [96, -2]] },
      // Australia
      { col: "d", pts: [[114, -22], [128, -14], [142, -11], [153, -26], [149, -37], [136, -34], [122, -34], [114, -30]] },
      // New Zealand
      { col: "g", pts: [[167, -46], [176, -37], [178, -39], [170, -47]] },
    ];
    const grid = new Uint8Array(EARTH_MAP_W * EARTH_MAP_H);
    // 0 ocean, 1 shallow, 2 green, 3 forest, 4 desert, 5 mountain, 6 ice
    for (let y = 0; y < EARTH_MAP_H; y++) {
      const lat = 90 - ((y + 0.5) / EARTH_MAP_H) * 180; // +90 North top -> -90 South bottom
      for (let x = 0; x < EARTH_MAP_W; x++) {
        const lon = ((x + 0.5) / EARTH_MAP_W) * 360 - 180;
        let code = 0;
        if (lat >= 78 || lat <= -72) {
          code = 6;
        } else {
          for (let i = 0; i < polys.length; i++) {
            const p = polys[i];
            if (pointInPoly(lon, lat, p.pts)) {
              code = p.col === "i" ? 6 : p.col === "f" ? 3 : p.col === "d" ? 4 : 2;
              break;
            }
          }
          if (code === 2) {
            // Add desert belts (Sahara, Arabia, SW US, Central Asia) & Andes/Himalaya highlands
            if (lat > 14 && lat < 31 && lon > -14 && lon < 60) code = 4;
            else if (lat > 28 && lat < 42 && lon > 54 && lon < 96) code = 4;
            else if (lat > 27 && lat < 38 && lon > 74 && lon < 94) code = 5;
            else if (lat > -12 && lat < 12 && (lon > -74 && lon < -46 || lon > 10 && lon < 34)) code = 3;
            else if (lat > 62) code = 6;
          }
          if (code === 0 && (Math.abs(Math.sin(lon * 0.08 + lat * 0.13)) > 0.72)) {
            code = 1;
          }
        }
        grid[y * EARTH_MAP_W + x] = code;
      }
    }
    _earthEquirect = grid;
    return grid;
  }

  const EARTH_PALETTE = [
    [22, 78, 178],   // 0 deep ocean
    [37, 118, 224],  // 1 shallow sea
    [34, 197, 94],   // 2 green land
    [21, 128, 61],   // 3 dense forest
    [214, 168, 92],  // 4 desert / plains
    [120, 113, 108], // 5 mountains
    [238, 244, 250], // 6 ice / snow
  ];

  function renderRotatingEarthGlobeCanvas(phaseStep) {
    const SZ = 72;
    if (!_earthGlobeCanvas) {
      _earthGlobeCanvas = document.createElement("canvas");
      _earthGlobeCanvas.width = SZ;
      _earthGlobeCanvas.height = SZ;
      _earthGlobeCtx = _earthGlobeCanvas.getContext("2d");
      _earthGlobeImg = _earthGlobeCtx.createImageData(SZ, SZ);
    }
    if (_earthGlobePhase === phaseStep) return _earthGlobeCanvas;
    _earthGlobePhase = phaseStep;

    const grid = ensureEarthEquirect();
    const data = _earthGlobeImg.data;
    // Initial phase -0.52 rad (-30°W) shows Americas on LEFT & Europe/Africa on RIGHT; West->East rotation!
    const lonPhase = -0.52 - (phaseStep / EARTH_MAP_W) * Math.PI * 2;
    const cloudPhase = -0.25 - (phaseStep / 76) * Math.PI * 2;
    const half = SZ * 0.5;

    for (let py = 0; py < SZ; py++) {
      const ny = (py + 0.5) / half - 1; // -1 top (North) .. +1 bottom (South)
      for (let px = 0; px < SZ; px++) {
        const nx = (px + 0.5) / half - 1;
        const r2 = nx * nx + ny * ny;
        const out = (py * SZ + px) * 4;
        if (r2 > 1.0) {
          data[out + 3] = 0;
          continue;
        }
        const nz = Math.sqrt(1 - r2);
        const lat = Math.asin(Math.max(-1, Math.min(1, ny))); // -PI/2 North .. +PI/2 South
        const lon = Math.atan2(nx, nz) + lonPhase;
        let u = lon / (Math.PI * 2) + 0.5;
        u = u - Math.floor(u);
        const mx = Math.floor(u * EARTH_MAP_W) % EARTH_MAP_W;
        const my = Math.max(0, Math.min(EARTH_MAP_H - 1, Math.floor((lat / Math.PI + 0.5) * EARTH_MAP_H)));
        const base = EARTH_PALETTE[grid[my * EARTH_MAP_W + mx]] || EARTH_PALETTE[0];

        // Subtle pixel cloud wisps rotating slightly faster
        const cLon = Math.atan2(nx, nz) + cloudPhase;
        const cVal = Math.sin(cLon * 3.1 + lat * 4.7) * Math.cos(cLon * 2.2 - lat * 3.4);
        const hasCloud = r2 < 0.94 && cVal > 0.62 && ((px + py + phaseStep) & 1) === 0;

        let rr = hasCloud ? 245 : base[0];
        let gg = hasCloud ? 249 : base[1];
        let bb = hasCloud ? 255 : base[2];

        // Crisp sky-blue atmospheric limb glow near disk edge
        if (r2 > 0.86) {
          const rimT = Math.min(1, (r2 - 0.86) / 0.14);
          rr = Math.round(rr * (1 - rimT * 0.55) + 125 * rimT * 0.55);
          gg = Math.round(gg * (1 - rimT * 0.55) + 211 * rimT * 0.55);
          bb = Math.round(bb * (1 - rimT * 0.55) + 252 * rimT * 0.55);
        }

        const shade = 0.68 + 0.32 * nz;
        data[out] = Math.min(255, Math.round(rr * shade));
        data[out + 1] = Math.min(255, Math.round(gg * shade));
        data[out + 2] = Math.min(255, Math.round(bb * shade));
        data[out + 3] = 255;
      }
    }
    _earthGlobeCtx.putImageData(_earthGlobeImg, 0, 0);
    return _earthGlobeCanvas;
  }

  function drawRotatingEarthGlobe(ctx, rx, ry, pr, elapsedSec, alpha = 1) {
    if (alpha <= 0.01 || pr < 2) return;
    // Rotate 1 pixel step every 0.55s (~53s per full 360° Earth rotation)
    const phaseStep = Math.floor(Math.max(0, elapsedSec) * 1.8);
    const globe = renderRotatingEarthGlobeCanvas(phaseStep);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.imageSmoothingEnabled = false;
    // Soft outer sky halo
    ctx.beginPath();
    ctx.arc(rx, ry, pr * 1.07, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(96, 165, 250, 0.28)";
    ctx.fill();
    ctx.drawImage(globe, Math.round(rx - pr), Math.round(ry - pr), Math.round(pr * 2), Math.round(pr * 2));
    ctx.restore();
  }

  // =========================================================================
  // Rotating 3D-Shaded Pixel Globes for ALL Planets, Moons & Sun (Cached)
  // =========================================================================
  const _bodyGlobeCache = new Map();
  const BODY_GLOBE_SZ = 64;
  const BODY_GLOBE_MINOR_SZ = 28;
  const BODY_GLOBE_MAX_CACHE = 360;
  const MINOR_TEX_W = 64;
  const MINOR_TEX_H = 32;
  let _minorSphereLut = null;

  function getMinorSphereLut() {
    if (_minorSphereLut) return _minorSphereLut;
    const SZ = BODY_GLOBE_MINOR_SZ;
    const half = SZ * 0.5;
    const lut = [];
    for (let py = 0; py < SZ; py++) {
      const ny = (py + 0.5) / half - 1;
      for (let px = 0; px < SZ; px++) {
        const nx = (px + 0.5) / half - 1;
        const r2 = nx * nx + ny * ny;
        if (r2 > 1.0) continue;
        const nz = Math.sqrt(1 - r2);
        const lat = Math.asin(Math.max(-1, Math.min(1, ny)));
        const rawLon = Math.atan2(nx, nz);
        const uOff = (((rawLon / (Math.PI * 2) + 0.5) * MINOR_TEX_W) | 0) & (MINOR_TEX_W - 1);
        const vRow = Math.max(0, Math.min(MINOR_TEX_H - 1, ((lat / Math.PI + 0.5) * MINOR_TEX_H) | 0));
        const shade = Math.max(0.48, Math.min(1.0, 0.52 + 0.48 * Math.max(0, nz * 0.88 - nx * 0.22 - ny * 0.18)));
        lut.push({ out: (py * SZ + px) * 4, uOff, vOff: vRow * MINOR_TEX_W, shade });
      }
    }
    _minorSphereLut = lut;
    return lut;
  }

  function buildMinorMoonEquirect(entry, body) {
    const tex = new Uint8Array(MINOR_TEX_W * MINOR_TEX_H * 3);
    const cMain = entry.colMain;
    const cCrust = entry.colCrust;
    const cMantle = entry.colMantle;
    const style = entry.moonStyle || 0;
    const feats = entry.features;
    const mName = (body.name || "").toLowerCase();

    for (let vy = 0; vy < MINOR_TEX_H; vy++) {
      const lat = ((vy + 0.5) / MINOR_TEX_H - 0.5) * Math.PI;
      const cosLat = Math.max(0.2, Math.cos(lat));
      for (let ux = 0; ux < MINOR_TEX_W; ux++) {
        const rawLon = ((ux + 0.5) / MINOR_TEX_W - 0.5) * Math.PI * 2;
        let rr = cCrust[0], gg = cCrust[1], bb = cCrust[2];
        if (mName === "io") {
          const p = Math.sin(rawLon * 5.0 + lat * 4.0) * 0.5 + Math.cos(rawLon * 3.0 - lat * 6.0) * 0.5;
          rr = p > 0.25 ? 250 : p > -0.2 ? 234 : 180;
          gg = p > 0.25 ? 215 : p > -0.2 ? 150 : 72;
          bb = p > 0.25 ? 60 : p > -0.2 ? 32 : 24;
        } else if (mName === "europa" || mName === "enceladus") {
          const crack = Math.abs(Math.sin(rawLon * 6 + lat * 9) + Math.cos(rawLon * 4 - lat * 5));
          rr = crack < 0.14 ? 175 : 220;
          gg = crack < 0.14 ? 128 : 238;
          bb = crack < 0.14 ? 110 : 252;
        } else if (mName === "triton") {
          const cap = lat > 0.25 + Math.sin(rawLon * 3) * 0.15;
          const n = Math.sin(rawLon * 5.2 + lat * 4.1) * 0.5 + 0.5;
          rr = cap ? 228 : 96 + n * 58;
          gg = cap ? 196 : 148 + n * 54;
          bb = cap ? 192 : 188 + n * 48;
        } else if (style === 1) {
          // Icy ridges
          const ridge = Math.abs(Math.sin(rawLon * 5.0 + lat * 7.0));
          const mix = ridge > 0.82 ? 0.96 : ridge * 0.62;
          rr = cMantle[0] * (1 - mix) + cMain[0] * mix;
          gg = cMantle[1] * (1 - mix) + cMain[1] * mix;
          bb = cMantle[2] * (1 - mix) + cMain[2] * mix;
        } else if (style === 2) {
          // Horizontal latitude bands
          const band = Math.sin(lat * 9.0 + Math.sin(rawLon * 3.0) * 0.35) * 0.5 + 0.5;
          rr = cCrust[0] * (1 - band) + cMain[0] * band;
          gg = cCrust[1] * (1 - band) + cMain[1] * band;
          bb = cCrust[2] * (1 - band) + cMain[2] * band;
        } else if (style === 3) {
          // Mottled volcanic maria
          const n = Math.sin(rawLon * 4.5 + lat * 3.8) * 0.5 + Math.cos(rawLon * 6.2 - lat * 5.1) * 0.5;
          const mix = n > 0.25 ? 0.9 : n < -0.25 ? 0.1 : 0.5;
          rr = cMantle[0] * (1 - mix) + cMain[0] * mix;
          gg = cMantle[1] * (1 - mix) + cMain[1] * mix;
          bb = cMantle[2] * (1 - mix) + cMain[2] * mix;
        } else if (style === 4) {
          // Vertical longitude stripes
          const st = Math.sin(rawLon * 7.0) * 0.5 + 0.5;
          rr = cCrust[0] * (1 - st) + cMain[0] * st;
          gg = cCrust[1] * (1 - st) + cMain[1] * st;
          bb = cCrust[2] * (1 - st) + cMain[2] * st;
        } else if (style === 5) {
          // Checker mosaic basins
          const ch = ((Math.floor((rawLon + Math.PI) * 3.2) + Math.floor((lat + 1.6) * 3.2)) & 1) ? 0.9 : 0.2;
          rr = cMantle[0] * (1 - ch) + cMain[0] * ch;
          gg = cMantle[1] * (1 - ch) + cMain[1] * ch;
          bb = cMantle[2] * (1 - ch) + cMain[2] * ch;
        } else if (style === 6) {
          // Diagonal shear faults
          const dg = Math.sin((rawLon + lat * 2.1) * 5.5);
          const mix = Math.abs(dg) < 0.22 ? 0.05 : (dg > 0 ? 0.88 : 0.52);
          rr = cMantle[0] * (1 - mix) + cMain[0] * mix;
          gg = cMantle[1] * (1 - mix) + cMain[1] * mix;
          bb = cMantle[2] * (1 - mix) + cMain[2] * mix;
        } else if (style === 7) {
          // Concentric bullseye impact ring
          const bd = Math.hypot(wrapAngleDiff(rawLon, 0) * cosLat, lat);
          const ring = Math.cos(bd * 9.0) * 0.5 + 0.5;
          rr = cMantle[0] * (1 - ring) + cMain[0] * ring;
          gg = cMantle[1] * (1 - ring) + cMain[1] * ring;
          bb = cMantle[2] * (1 - ring) + cMain[2] * ring;
        } else if (style === 8) {
          // Bright polar caps + dark equatorial belt
          if (Math.abs(lat) > 0.72) { rr = cMain[0] * 0.5 + 125; gg = cMain[1] * 0.5 + 125; bb = cMain[2] * 0.5 + 125; }
          else if (Math.abs(lat) < 0.28) { rr = cMantle[0]; gg = cMantle[1]; bb = cMantle[2]; }
          else { rr = cCrust[0]; gg = cCrust[1]; bb = cCrust[2]; }
        } else if (style === 9) {
          // Cryo-geyser plumes
          const pl = Math.sin(rawLon * 8.0) * Math.cos(lat * 4.0);
          const mix = pl > 0.55 ? 1.0 : 0.35;
          rr = cMantle[0] * (1 - mix) + cMain[0] * mix;
          gg = cMantle[1] * (1 - mix) + cMain[1] * mix;
          bb = cMantle[2] * (1 - mix) + cMain[2] * mix;
        } else if (style === 10) {
          // Spiral storm vortex
          const sp = Math.sin(rawLon * 3.0 + lat * 6.0 + Math.hypot(rawLon, lat) * 4.0) * 0.5 + 0.5;
          rr = cCrust[0] * (1 - sp) + cMain[0] * sp;
          gg = cCrust[1] * (1 - sp) + cMain[1] * sp;
          bb = cCrust[2] * (1 - sp) + cMain[2] * sp;
        } else if (style === 11) {
          // Honeycomb plains
          const hc = Math.sin(rawLon * 9.0) * Math.sin(lat * 9.0);
          const mix = hc > 0.2 ? 0.92 : hc < -0.2 ? 0.15 : 0.55;
          rr = cMantle[0] * (1 - mix) + cMain[0] * mix;
          gg = cMantle[1] * (1 - mix) + cMain[1] * mix;
          bb = cMantle[2] * (1 - mix) + cMain[2] * mix;
        } else if (style === 12) {
          // Twin equatorial rifts
          const rift = Math.abs(Math.abs(lat) - 0.38) < 0.11;
          rr = rift ? cMantle[0] : cMain[0] * 0.65 + cCrust[0] * 0.35;
          gg = rift ? cMantle[1] : cMain[1] * 0.65 + cCrust[1] * 0.35;
          bb = rift ? cMantle[2] : cMain[2] * 0.65 + cCrust[2] * 0.35;
        } else if (style === 13) {
          // Canyon web fracture network
          const w1 = Math.abs(Math.sin(rawLon * 5.0 + lat * 4.0));
          const w2 = Math.abs(Math.cos(rawLon * 4.0 - lat * 6.0));
          const crack = w1 < 0.16 || w2 < 0.16;
          rr = crack ? cMantle[0] : cMain[0];
          gg = crack ? cMantle[1] : cMain[1];
          bb = crack ? cMantle[2] : cMain[2];
        } else if (style === 14) {
          // Marbled flowing veins
          const m = Math.sin(rawLon * 4.0 + Math.sin(lat * 6.0) * 1.4) * 0.5 + 0.5;
          rr = cCrust[0] * (1 - m) + cMain[0] * m;
          gg = cCrust[1] * (1 - m) + cMain[1] * m;
          bb = cCrust[2] * (1 - m) + cMain[2] * m;
        } else if (style === 15) {
          // Dark maria with bright radial rays
          const ray = Math.abs(Math.sin(Math.atan2(lat, wrapAngleDiff(rawLon, 0.3)) * 5.0));
          const mix = ray > 0.86 ? 1.0 : 0.25;
          rr = cMantle[0] * (1 - mix) + cMain[0] * mix;
          gg = cMantle[1] * (1 - mix) + cMain[1] * mix;
          bb = cMantle[2] * (1 - mix) + cMain[2] * mix;
        } else {
          const n = Math.sin(rawLon * 4.5 + lat * 3.8) * 0.5 + Math.cos(rawLon * 6.2 - lat * 5.1) * 0.5;
          const mix = n * 0.5 + 0.5;
          rr = cMantle[0] * (1 - mix) + cMain[0] * mix;
          gg = cMantle[1] * (1 - mix) + cMain[1] * mix;
          bb = cMantle[2] * (1 - mix) + cMain[2] * mix;
        }
        for (let fi = 0; fi < feats.length; fi++) {
          const ft = feats[fi];
          const d = Math.hypot(wrapAngleDiff(rawLon, ft.lon) * cosLat, lat - ft.lat);
          if (d < ft.rad) {
            if (ft.kind === 3) {
              rr = rr * 0.6 + cCrust[0] * 0.4;
              gg = gg * 0.6 + cCrust[1] * 0.4;
              bb = bb * 0.6 + cCrust[2] * 0.4;
            } else if (d > ft.rad * 0.72) {
              rr += 24; gg += 24; bb += 24;
            } else {
              rr -= 28; gg -= 28; bb -= 28;
            }
          }
        }
        const o = (vy * MINOR_TEX_W + ux) * 3;
        tex[o] = Math.max(0, Math.min(255, Math.round(rr)));
        tex[o + 1] = Math.max(0, Math.min(255, Math.round(gg)));
        tex[o + 2] = Math.max(0, Math.min(255, Math.round(bb)));
      }
    }
    return tex;
  }

  // 24 cohesive cosmic palettes x 16 distinct procedural geological structures = 384 unique moons (> 293 Solar System moons!)
  const MOON_PALETTES = [
    [[168, 178, 194], [116, 128, 148], [58, 70, 88]],    // 0 Cool slate
    [[214, 198, 168], [168, 146, 112], [92, 76, 54]],    // 1 Dusty ochre
    [[186, 230, 253], [125, 211, 252], [38, 72, 142]],   // 2 Glacier cyan
    [[226, 178, 152], [176, 112, 82], [92, 48, 32]],     // 3 Terracotta rust
    [[216, 180, 254], [147, 74, 214], [64, 22, 108]],    // 4 Lavender nitrogen
    [[252, 232, 134], [202, 142, 28], [113, 68, 22]],    // 5 Sulfur amber
    [[167, 243, 208], [64, 196, 148], [16, 95, 72]],     // 6 Seafoam frost
    [[248, 196, 206], [208, 112, 132], [116, 44, 62]],   // 7 Rose tholin
    [[196, 204, 180], [134, 146, 118], [68, 76, 58]],    // 8 Olive regolith
    [[224, 228, 236], [156, 164, 180], [82, 88, 104]],   // 9 Pearl ash
    [[234, 206, 176], [186, 136, 96], [104, 66, 42]],    // 10 Sandstone tan
    [[168, 204, 236], [96, 142, 196], [36, 62, 112]],    // 11 Cobalt ice
    [[212, 232, 196], [148, 182, 128], [72, 98, 60]],    // 12 Lichen frost
    [[232, 194, 220], [174, 118, 158], [94, 52, 82]],    // 13 Mauve quartz
    [[244, 214, 158], [194, 154, 88], [108, 78, 38]],    // 14 Honey basalt
    [[180, 218, 224], [108, 158, 172], [44, 82, 96]],    // 15 Teal shale
    [[204, 192, 182], [144, 128, 118], [74, 62, 56]],    // 16 Umber dust
    [[198, 194, 234], [126, 122, 184], [58, 54, 104]],   // 17 Periwinkle ice
    [[238, 188, 162], [188, 118, 86], [104, 54, 34]],    // 18 Copper canyon
    [[202, 222, 216], [128, 162, 152], [54, 82, 74]],    // 19 Mint silicate
    [[226, 212, 192], [166, 148, 126], [88, 74, 58]],    // 20 Limestone cream
    [[188, 178, 212], [124, 112, 158], [60, 52, 86]],    // 21 Plum basalt
    [[242, 224, 172], [188, 164, 102], [98, 82, 42]],    // 22 Brass dust
    [[176, 198, 216], [106, 134, 162], [46, 66, 88]],    // 23 Steel frost
  ];
  const MOON_STYLE_COUNT = 16;

  function getUniqueMoonStyleAndPalette(body) {
    const gIdx = body.globalMoonIdx != null ? body.globalMoonIdx : hash32(`mooncombo::${body.id}`);
    const combo = (gIdx * 17 + 5) % (MOON_STYLE_COUNT * MOON_PALETTES.length);
    return {
      moonStyle: combo % MOON_STYLE_COUNT,
      palIdx: Math.floor(combo / MOON_STYLE_COUNT) % MOON_PALETTES.length,
    };
  }

  function hexToRgb(hex, fallback) {
    if (!hex || typeof hex !== "string") return fallback;
    const h = hex.replace("#", "").trim();
    if (h.length !== 6) return fallback;
    const n = parseInt(h, 16);
    if (!Number.isFinite(n)) return fallback;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function parseRgbaPrefix(rgbaStr) {
    if (!rgbaStr || typeof rgbaStr !== "string") return null;
    const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(rgbaStr);
    if (!m) return null;
    return [Number(m[1]), Number(m[2]), Number(m[3])];
  }

  function wrapAngleDiff(a, b) {
    let d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  function getOrCreateBodyGlobeEntry(body) {
    if (_bodyGlobeCache.has(body.id)) {
      const entry = _bodyGlobeCache.get(body.id);
      // Refresh LRU order
      _bodyGlobeCache.delete(body.id);
      _bodyGlobeCache.set(body.id, entry);
      return entry;
    }
    if (_bodyGlobeCache.size >= BODY_GLOBE_MAX_CACHE) {
      const oldestKey = _bodyGlobeCache.keys().next().value;
      if (oldestKey !== undefined) _bodyGlobeCache.delete(oldestKey);
    }

    const isMinorMoon = body.kind === "moon" && body.id !== "moon" && body.radius < 180;
    const sz = isMinorMoon ? BODY_GLOBE_MINOR_SZ : BODY_GLOBE_SZ;
    const canvas = document.createElement("canvas");
    canvas.width = sz;
    canvas.height = sz;
    const gCtx = canvas.getContext("2d");
    const img = gCtx.createImageData(sz, sz);

    // Precompute deterministic spherical surface features (craters, maria, storms, dark regions)
    const features = [];
    const baseIdx = body.idx || hash32(body.id);
    const featCount = body.id === "moon" ? 18 : body.id === "mars" ? 12 : body.id === "sun" ? 14 : isMinorMoon ? 10 : 16;
    for (let i = 0; i < featCount; i++) {
      const fh = coordHash(1337, baseIdx + 17, i * 29 + 5, i * 13 + 91);
      const lon = ((fh & 1023) / 1024) * Math.PI * 2 - Math.PI;
      const lat = (((fh >>> 10) & 1023) / 1024) * 2.1 - 1.05;
      const rad = body.id === "sun"
        ? 0.08 + (((fh >>> 20) & 15) / 15) * 0.14
        : 0.12 + (((fh >>> 20) & 15) / 15) * 0.24;
      const kind = (fh >>> 24) & 3;
      features.push({ lon, lat, rad, kind });
    }
    // Iconic Moon basaltic maria basins
    if (body.id === "moon") {
      features.push(
        { lon: -0.95, lat: 0.28, rad: 0.56, kind: 9 },
        { lon: -0.25, lat: 0.42, rad: 0.34, kind: 9 },
        { lon: 0.42, lat: 0.18, rad: 0.30, kind: 9 },
        { lon: 0.78, lat: -0.10, rad: 0.26, kind: 9 },
        { lon: 2.35, lat: 0.32, rad: 0.32, kind: 9 },
        { lon: -1.9, lat: -0.35, rad: 0.38, kind: 9 }
      );
    }

    const uCombo = isMinorMoon ? getUniqueMoonStyleAndPalette(body) : { moonStyle: 0, palIdx: 0 };
    const mPal = isMinorMoon ? MOON_PALETTES[uCombo.palIdx] : null;
    const entry = {
      canvas,
      ctx: gCtx,
      img,
      sz,
      isMinorMoon,
      minorTex: null,
      phaseOff: isMinorMoon ? ((baseIdx * 7) & (MINOR_TEX_W - 1)) : 0,
      moonStyle: uCombo.moonStyle,
      palIdx: uCombo.palIdx,
      phaseStep: -999999,
      features,
      colMain: mPal ? mPal[0] : hexToRgb(body.color, [203, 213, 225]),
      colCrust: mPal ? mPal[1] : hexToRgb(body.crustColor, [100, 116, 139]),
      colMantle: mPal ? mPal[2] : hexToRgb(body.mantleColor, [51, 65, 85]),
      colCore: hexToRgb(body.coreColor, [245, 158, 11]),
      colAtmo: parseRgbaPrefix(body.atmoColor),
    };
    if (isMinorMoon) {
      entry.minorTex = buildMinorMoonEquirect(entry, body);
    }
    _bodyGlobeCache.set(body.id, entry);
    return entry;
  }

  function renderRotatingBodyGlobeCanvas(body, phaseStep) {
    const entry = getOrCreateBodyGlobeEntry(body);
    if (entry.phaseStep === phaseStep) return entry.canvas;
    entry.phaseStep = phaseStep;

    // Ultra-fast pre-baked equirectangular LUT projection for minor moons (95 Jupiter / 146 Saturn moons @ 60 FPS!)
    if (entry.minorTex) {
      const lut = getMinorSphereLut();
      const tex = entry.minorTex;
      const data = entry.img.data;
      const rotShift = (phaseStep + entry.phaseOff) & (MINOR_TEX_W - 1);
      for (let i = 0; i < lut.length; i++) {
        const p = lut[i];
        const tIdx = (p.vOff + ((p.uOff + rotShift) & (MINOR_TEX_W - 1))) * 3;
        const sh = p.shade;
        const o = p.out;
        data[o] = (tex[tIdx] * sh) | 0;
        data[o + 1] = (tex[tIdx + 1] * sh) | 0;
        data[o + 2] = (tex[tIdx + 2] * sh) | 0;
        data[o + 3] = 255;
      }
      entry.ctx.putImageData(entry.img, 0, 0);
      return entry.canvas;
    }

    const SZ = entry.sz || BODY_GLOBE_SZ;
    const half = SZ * 0.5;
    const data = entry.img.data;
    const lonPhase = -(phaseStep / 72) * Math.PI * 2;
    const feats = entry.features;
    const id = body.id;
    const isSun = body.kind === "star" || id === "sun";
    const cMain = entry.colMain;
    const cCrust = entry.colCrust;
    const cMantle = entry.colMantle;
    const cAtmo = entry.colAtmo;

    for (let py = 0; py < SZ; py++) {
      const ny = (py + 0.5) / half - 1;
      for (let px = 0; px < SZ; px++) {
        const nx = (px + 0.5) / half - 1;
        const r2 = nx * nx + ny * ny;
        const out = (py * SZ + px) * 4;
        if (r2 > 1.0) {
          data[out + 3] = 0;
          continue;
        }
        const nz = Math.sqrt(1 - r2);
        const lat = Math.asin(Math.max(-1, Math.min(1, ny)));
        const rawLon = Math.atan2(nx, nz) + lonPhase;
        const cosLat = Math.max(0.2, Math.cos(lat));

        let rr = cCrust[0];
        let gg = cCrust[1];
        let bb = cCrust[2];

        if (id === "moon") {
          const grain = Math.sin(rawLon * 9 + lat * 7) * 0.5 + Math.cos(rawLon * 5 - lat * 11) * 0.5;
          rr = 190 + grain * 18;
          gg = 198 + grain * 18;
          bb = 212 + grain * 16;
          for (let fi = 0; fi < feats.length; fi++) {
            const ft = feats[fi];
            const dl = wrapAngleDiff(rawLon, ft.lon) * cosLat;
            const dLat = lat - ft.lat;
            const d = Math.hypot(dl, dLat);
            if (ft.kind === 9) {
              if (d < ft.rad) {
                const t = 1 - d / ft.rad;
                rr = rr * (1 - t * 0.45) + 78 * t * 0.45;
                gg = gg * (1 - t * 0.45) + 88 * t * 0.45;
                bb = bb * (1 - t * 0.45) + 104 * t * 0.45;
              }
            } else if (d < ft.rad) {
              if (d > ft.rad * 0.72) {
                rr += 24; gg += 24; bb += 24; // bright crater rim
              } else {
                rr -= 34; gg -= 32; bb -= 28; // dark crater bowl
              }
            }
          }
        } else if (id === "mars") {
          if (Math.abs(lat) > 1.16 + Math.sin(rawLon * 3) * 0.06) {
            rr = 240; gg = 244; bb = 248; // Polar ice cap
          } else {
            const desert = Math.sin(rawLon * 3.2 + lat * 2.1) + Math.cos(rawLon * 2.0 - lat * 3.8);
            if (desert > 0.45) {
              rr = 218; gg = 104; bb = 54;
            } else if (desert < -0.55) {
              rr = 126; gg = 48; bb = 28;
            } else {
              rr = 188; gg = 74; bb = 38;
            }
            // Valles Marineris canyon streak
            const dCanLon = wrapAngleDiff(rawLon, -0.35);
            if (Math.abs(dCanLon) < 0.48 && Math.abs(lat - 0.14 - dCanLon * 0.18) < 0.055) {
              rr = 92; gg = 34; bb = 22;
            }
            for (let fi = 0; fi < feats.length; fi++) {
              const ft = feats[fi];
              const d = Math.hypot(wrapAngleDiff(rawLon, ft.lon) * cosLat, lat - ft.lat);
              if (d < ft.rad * 0.75) { rr -= 22; gg -= 14; bb -= 8; }
            }
          }
        } else if (id === "jupiter") {
          const turb = Math.sin(rawLon * 3.5 + lat * 6.0) * 0.08 + Math.cos(rawLon * 6.0 - lat * 4.5) * 0.04;
          const bWave = Math.sin((lat + turb) * 14.5);
          const bSub = Math.cos((lat - turb * 0.5) * 7.2);
          if (bWave > 0.45) { rr = 240; gg = 224; bb = 194; }
          else if (bWave > 0.0) { rr = 214; gg = 160; bb = 112; }
          else if (bSub > 0.25) { rr = 178; gg = 106; bb = 68; }
          else { rr = 152; gg = 84; bb = 56; }
          // Great Red Spot
          const dl = wrapAngleDiff(rawLon, 0.45) / 0.34;
          const dLat = (lat - 0.34) / 0.17;
          const spotD = dl * dl + dLat * dLat;
          if (spotD < 1.0) {
            const st = 1 - spotD;
            rr = Math.round(rr * (1 - st) + 214 * st);
            gg = Math.round(gg * (1 - st) + 64 * st);
            bb = Math.round(bb * (1 - st) + 46 * st);
          }
        } else if (id === "saturn") {
          const bWave = Math.sin(lat * 13.0 + Math.sin(rawLon * 2) * 0.05);
          const bMid = Math.cos(lat * 6.5);
          if (Math.abs(lat) > 1.15) { rr = 178; gg = 166; bb = 132; }
          else if (bWave > 0.35) { rr = 242; gg = 226; bb = 174; }
          else if (bWave > -0.2) { rr = 222; gg = 194; bb = 128; }
          else if (bMid > 0) { rr = 196; gg = 162; bb = 98; }
          else { rr = 174; gg = 140; bb = 82; }
        } else if (id === "venus") {
          const swirl = Math.sin(rawLon * 2.4 + Math.cos(lat * 3.0) * 1.6 + lat * 5.2);
          const puff = Math.cos(rawLon * 4.0 - lat * 4.0);
          const t = (swirl * 0.65 + puff * 0.35) * 0.5 + 0.5;
          rr = Math.round(202 + t * 48);
          gg = Math.round(150 + t * 62);
          bb = Math.round(58 + t * 72);
        } else if (id === "uranus") {
          const b = Math.sin(lat * 8.0 + Math.sin(rawLon * 2.0) * 0.1) * 0.5 + 0.5;
          rr = Math.round(108 + b * 54);
          gg = Math.round(212 + b * 32);
          bb = Math.round(224 + b * 24);
        } else if (id === "neptune") {
          const b = Math.sin(lat * 10.0 + Math.sin(rawLon * 3.0) * 0.15);
          rr = b > 0.25 ? 58 : 34;
          gg = b > 0.25 ? 114 : 76;
          bb = b > 0.25 ? 236 : 196;
          // Great Dark Spot + bright cirrus streak
          const dl = wrapAngleDiff(rawLon, -0.55) / 0.28;
          const dLat = (lat - 0.26) / 0.14;
          if (dl * dl + dLat * dLat < 1.0) {
            rr = 20; gg = 42; bb = 132;
          } else if (Math.abs(dl) < 0.9 && Math.abs(dLat + 1.0) < 0.35) {
            rr = 190; gg = 224; bb = 252;
          }
        } else if (id === "pluto") {
          const n = Math.sin(rawLon * 3.1 + lat * 2.6) * 0.5 + 0.5;
          rr = Math.round(138 + n * 58);
          gg = Math.round(104 + n * 52);
          bb = Math.round(126 + n * 54);
          // Heart-shaped Tombaugh Regio
          const hl = wrapAngleDiff(rawLon, 0.2) * cosLat;
          const hb = lat + 0.06;
          const dL = Math.hypot(hl + 0.14, hb - 0.08);
          const dR = Math.hypot(hl - 0.14, hb - 0.08);
          const dTip = Math.hypot(hl, hb + 0.14);
          if (dL < 0.21 || dR < 0.21 || dTip < 0.22) {
            rr = 238; gg = 230; bb = 220;
          }
        } else if (isSun) {
          const gran =
            Math.sin(rawLon * 11.0 + lat * 8.0 + phaseStep * 0.35) *
            Math.cos(rawLon * 7.0 - lat * 12.0 - phaseStep * 0.25);
          const cell = Math.sin(rawLon * 5.0 - lat * 6.0 + phaseStep * 0.2);
          const hot = gran * 0.55 + cell * 0.45;
          if (hot > 0.42) { rr = 255; gg = 252; bb = 210; }
          else if (hot > 0.02) { rr = 255; gg = 214; bb = 68; }
          else if (hot > -0.35) { rr = 251; gg = 146; bb = 28; }
          else { rr = 224; gg = 84; bb = 16; }
          for (let fi = 0; fi < feats.length; fi++) {
            const ft = feats[fi];
            if (ft.kind === 0 && Math.hypot(wrapAngleDiff(rawLon, ft.lon) * cosLat, lat - ft.lat) < ft.rad * 0.65) {
              rr = 148; gg = 42; bb = 10; // solar sunspot
            }
          }
          if (r2 > 0.78) {
            const tRim = (r2 - 0.78) / 0.22;
            rr = Math.round(rr * (1 - tRim * 0.25) + 255 * tRim * 0.25);
            gg = Math.round(gg * (1 - tRim * 0.35) + 170 * tRim * 0.35);
            bb = Math.round(bb * (1 - tRim * 0.45) + 48 * tRim * 0.45);
          }
        } else {
          // Mercury & all planetary moons: distinct palettes & styles (cratered / icy ridges / banded / volcanic mottled)
          const style = entry.moonStyle || 0;
          const mName = (body.name || "").toLowerCase();
          if (mName === "io") {
            const p = Math.sin(rawLon * 5.0 + lat * 4.0) * 0.5 + Math.cos(rawLon * 3.0 - lat * 6.0) * 0.5;
            rr = p > 0.25 ? 250 : p > -0.2 ? 234 : 180;
            gg = p > 0.25 ? 215 : p > -0.2 ? 150 : 72;
            bb = p > 0.25 ? 60 : p > -0.2 ? 32 : 24;
          } else if (mName === "europa" || mName === "enceladus") {
            const crack = Math.abs(Math.sin(rawLon * 6 + lat * 9) + Math.cos(rawLon * 4 - lat * 5));
            rr = crack < 0.14 ? 175 : 220;
            gg = crack < 0.14 ? 128 : 238;
            bb = crack < 0.14 ? 110 : 252;
          } else if (mName === "triton") {
            const cap = lat > 0.25 + Math.sin(rawLon * 3) * 0.15;
            const n = Math.sin(rawLon * 5.2 + lat * 4.1) * 0.5 + 0.5;
            rr = cap ? 228 : 96 + n * 58;
            gg = cap ? 196 : 148 + n * 54;
            bb = cap ? 192 : 188 + n * 48;
          } else if (style === 1) {
            const ridge = Math.abs(Math.sin(rawLon * 5.0 + lat * 7.0));
            const mix = ridge > 0.85 ? 0.95 : ridge * 0.65;
            rr = cMantle[0] * (1 - mix) + cMain[0] * mix;
            gg = cMantle[1] * (1 - mix) + cMain[1] * mix;
            bb = cMantle[2] * (1 - mix) + cMain[2] * mix;
          } else if (style === 2) {
            const band = Math.sin(lat * 8.0 + Math.sin(rawLon * 3.0) * 0.35) * 0.5 + 0.5;
            rr = cCrust[0] * (1 - band) + cMain[0] * band;
            gg = cCrust[1] * (1 - band) + cMain[1] * band;
            bb = cCrust[2] * (1 - band) + cMain[2] * band;
          } else {
            const n = Math.sin(rawLon * 4.5 + lat * 3.8) * 0.5 + Math.cos(rawLon * 6.2 - lat * 5.1) * 0.5;
            const mix = n * 0.5 + 0.5;
            rr = cMantle[0] * (1 - mix) + cMain[0] * mix;
            gg = cMantle[1] * (1 - mix) + cMain[1] * mix;
            bb = cMantle[2] * (1 - mix) + cMain[2] * mix;
          }
          for (let fi = 0; fi < feats.length; fi++) {
            const ft = feats[fi];
            const d = Math.hypot(wrapAngleDiff(rawLon, ft.lon) * cosLat, lat - ft.lat);
            if (d < ft.rad) {
              if (ft.kind === 3) {
                rr = rr * 0.6 + cCrust[0] * 0.4;
                gg = gg * 0.6 + cCrust[1] * 0.4;
                bb = bb * 0.6 + cCrust[2] * 0.4;
              } else if (d > ft.rad * 0.72) {
                rr += 24; gg += 24; bb += 24;
              } else {
                rr -= 28; gg -= 28; bb -= 28;
              }
            }
          }
        }

        // Subtle atmospheric limb glow
        if (!isSun && cAtmo && r2 > 0.84) {
          const rimT = Math.min(1, (r2 - 0.84) / 0.16) * 0.5;
          rr = rr * (1 - rimT) + cAtmo[0] * rimT;
          gg = gg * (1 - rimT) + cAtmo[1] * rimT;
          bb = bb * (1 - rimT) + cAtmo[2] * rimT;
        }

        const shade = isSun
          ? 0.92 + 0.08 * nz
          : 0.52 + 0.48 * Math.max(0, nz * 0.88 - nx * 0.22 - ny * 0.18);
        data[out] = Math.max(0, Math.min(255, Math.round(rr * shade)));
        data[out + 1] = Math.max(0, Math.min(255, Math.round(gg * shade)));
        data[out + 2] = Math.max(0, Math.min(255, Math.round(bb * shade)));
        data[out + 3] = 255;
      }
    }
    entry.ctx.putImageData(entry.img, 0, 0);
    return entry.canvas;
  }

  function drawRotatingBodyGlobe(ctx, body, rx, ry, pr, elapsedSec, alpha = 1) {
    if (!body || alpha <= 0.01 || pr < 2) return;
    if (body.id === "earth") {
      drawRotatingEarthGlobe(ctx, rx, ry, pr, elapsedSec, alpha);
      return;
    }
    const isGas = body.id === "jupiter" || body.id === "saturn" || body.id === "uranus" || body.id === "neptune";
    const isSun = body.kind === "star" || body.id === "sun";
    const rotRate = isSun ? 2.4 : isGas ? 2.5 : 1.4;
    const phaseStep = Math.floor(Math.max(0, elapsedSec) * rotRate);
    const globe = renderRotatingBodyGlobeCanvas(body, phaseStep);

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.imageSmoothingEnabled = false;
    if (isSun) {
      ctx.beginPath();
      ctx.arc(rx, ry, pr * 1.18, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(251, 146, 60, 0.26)";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(rx, ry, pr * 1.09, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(253, 224, 71, 0.34)";
      ctx.fill();
    } else if (body.atmoColor) {
      ctx.beginPath();
      ctx.arc(rx, ry, pr * 1.07, 0, Math.PI * 2);
      ctx.fillStyle = body.atmoColor;
      ctx.fill();
    }
    ctx.drawImage(globe, Math.round(rx - pr), Math.round(ry - pr), Math.round(pr * 2), Math.round(pr * 2));
    ctx.restore();
  }

  window.MinerApp = window.MinerApp || {};
  window.MinerApp.Space = {
    EARTH_R,
    EARTH_SOLID_R,
    EARTH_COLLISION_R,
    AU_BLOCKS,
    EARTH_SX,
    EARTH_SY,
    EARTH_CX,
    EARTH_CY,
    GRAVITY_UNIT,
    SAFE_LANDING_SPEED,
    FATAL_LANDING_SPEED,
    WARP_STEPS,
    SOLAR_BODIES,
    BODY_BY_ID,
    MOONS_BY_PARENT,
    SPACE_MINERALS,
    EXCLUSIVE_MOON_ORES,
    PROGRESSION_ORDER,
    EARTH_BASE_MAX_SPEED,
    SPACE_FUEL_BURN_RATE,
    WALLE_FLIGHT_TIERS,
    SPACE_ENGINE_TIERS,
    SPACE_FUEL_TIERS,
    SPACE_WARP_TIERS,
    EXTRA_MAP,
    SPACE_ACHIEVEMENTS,
    getBody,
    getEarthRadialRow,
    getMaxDrillWidthForRadius,
    getBodySpeedCaps,
    getMaxSpeedForBody,
    getBodySurfaceDrillLv,
    getBodyCoreDrillLv,
    getEarthExtraTeleports,
    getEarthExtraTeleportAt,
    getBodyAxisTeleports,
    getBodyAxisTeleportAt,
    getAnyMineralByIndex,
    isCosmicMineralUnlocked,
    getImportedMineralsForBody,
    isNativeMineralForBody,
    coordHash,
    evalMacroVein,
    buildCosmicVeinMapRect,
    getBodyCoreRadius,
    getCoreLayerSub,
    getUniqueMoonStyleAndPalette,
    MOON_PALETTES,
    MOON_STYLE_COUNT,
    getBodyLayerColorLut,
    BODY_GLOBE_MAX_CACHE,
    getMergedTiers,
    isRequirementMet,
    isTierUnlocked,
    getPlanetTile,
    getBodyLayerInfo,
    getBodyBlockInfo,
    drawCosmicTile,
    drawRotatingEarthGlobe,
    drawRotatingBodyGlobe,
    getVisibleSpaceAchievements,
    evaluateSpaceAchievements,
    computeSpaceGravity,
    getSpaceNavTargets,
  };
})();
