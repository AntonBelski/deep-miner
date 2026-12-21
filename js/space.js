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

  function getMaxDrillWidthForRadius(radius) {
    if (radius < 60) return 1;
    if (radius < 450) return 3;
    if (radius < 2000) return 5;
    if (radius < 5500) return 9;
    if (radius < 10000) return 11;
    if (radius < 50000) return 13;
    return 15;
  }

  const GRAVITY_UNIT = 6.0; // 1.0g = 6.0 blk/s^2 (slower, smoother liftoff & orbital feel)
  const SAFE_LANDING_SPEED = 8.5;
  const FATAL_LANDING_SPEED = 22.0;
  const WARP_STEPS = [1, 2, 5, 10, 25, 100, 500, 2500, 10000, 50000, 250000, 1000000];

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
    const collisionRadius = id === "earth" ? EARTH_SOLID_R : radius;
    const maxDrillWidth = id === "earth" ? 5 : getMaxDrillWidthForRadius(radius);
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

  // Build Sun + 8 Planets + Pluto
  addPlanet("sun", "The Sun", 0, 0, 696340, 27.9, {
    kind: "star",
    tempC: 5500,
    color: "#fbbf24",
    crustColor: "#f59e0b",
    mantleColor: "#dc2626",
    coreColor: "#fef08a",
    atmoColor: "rgba(255, 160, 20, 0.35)",
    radRadius: 225000,
    surfaceDrillLv: 20,
    coreDrillLv: 21,
    minerals: [40, 39, 38, 37, 36, 35],
    coreRewardCash: 25000000000000,
  });

  addPlanet("mercury", "Mercury", 0.387, -0.44, 2439.7, 0.38, {
    tempC: 167,
    color: "#a8a29e",
    crustColor: "#78716c",
    mantleColor: "#44403c",
    surfaceDrillLv: 12,
    coreDrillLv: 13,
    minerals: [24, 25, 22],
    coreRewardCash: 2200000000,
  });

  addPlanet("venus", "Venus", 0.723, 0.24, 6051.8, 0.90, {
    tempC: 464,
    color: "#facc15",
    crustColor: "#ca8a04",
    mantleColor: "#713f12",
    atmoColor: "rgba(250, 204, 21, 0.25)",
    surfaceDrillLv: 13,
    coreDrillLv: 14,
    minerals: [26, 27, 25, 24],
    coreRewardCash: 9500000000,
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
    coreDrillLv: 15,
    minerals: [28, 29, 25, 26],
    coreRewardCash: 38000000000,
  });

  addPlanet("jupiter", "Jupiter", 5.204, -0.29, 69911, 2.53, {
    tempC: -110,
    color: "#e07a5f",
    crustColor: "#b45309",
    mantleColor: "#7c2d12",
    atmoColor: "rgba(251, 146, 60, 0.24)",
    surfaceDrillLv: 15,
    coreDrillLv: 16,
    minerals: [31, 32, 33, 29, 28],
    coreRewardCash: 220000000000,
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
    surfaceDrillLv: 16,
    coreDrillLv: 17,
    minerals: [34, 35, 32, 33, 31],
    coreRewardCash: 980000000000,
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
    surfaceDrillLv: 17,
    coreDrillLv: 18,
    minerals: [36, 34, 33, 35],
    coreRewardCash: 4200000000000,
  });

  addPlanet("neptune", "Neptune", 30.047, 0.65, 24622, 1.14, {
    tempC: -200,
    color: "#3b82f6",
    crustColor: "#1d4ed8",
    mantleColor: "#172554",
    atmoColor: "rgba(59, 130, 246, 0.24)",
    surfaceDrillLv: 18,
    coreDrillLv: 19,
    minerals: [37, 36, 35, 34, 33],
    coreRewardCash: 16000000000000,
  });

  addPlanet("pluto", "Pluto", 39.482, -0.71, 1188.3, 0.063, {
    kind: "dwarf",
    tempC: -229,
    color: "#c084fc",
    crustColor: "#6b21a8",
    mantleColor: "#3b0764",
    surfaceDrillLv: 19,
    coreDrillLv: 20,
    minerals: [38, 39, 37, 36],
    coreRewardCash: 55000000000000,
  });

  // Helper to attach moons to planets (1:1 distance & radius, min playable R = 15..28 blocks)
  function addMoon(parentId, id, name, kmRadius, kmOrbit, opts = {}) {
    const parent = BODY_BY_ID[parentId];
    const h = hash32(id);
    const rawR = Math.round(kmToBlocks(kmRadius));
    const radius = rawR >= 15 ? rawR : 15 + (h % 14); // 15..28 blk radius (30..56 width for tiny moons)
    const minOrbit = parent.radius + radius + 160;
    const rawOrbit = Math.round(kmToBlocks(kmOrbit));
    const orbitBlocks = Math.max(minOrbit, rawOrbit);
    const rank = (MOONS_BY_PARENT[parentId] || []).length;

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
      collisionRadius: radius,
      maxDrillWidth: getMaxDrillWidthForRadius(radius),
      g0,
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
    coreDrillLv: 12,
    minerals: [21, 22, 23],
    coreRewardCash: 650000000,
    fixedLockOffset: 0,
  });

  // Mars: 2 Moons (Phobos drillable on Mars arrival Lv.14; Deimos randomly locks high Lv.16..18 requiring Jupiter+ drill!)
  addMoon("mars", "phobos", "Phobos", 11.27, 9377, {
    g0: 0.04,
    color: "#a16207",
    crustColor: "#78350f",
    minerals: [29, 28],
    fixedLockOffset: 0,
  });
  addMoon("mars", "deimos", "Deimos", 6.2, 23460, {
    g0: 0.035,
    color: "#7c2d12",
    crustColor: "#451a03",
    minerals: [30, 29],
    fixedLockOffset: 2, // Minimum +2 above Mars arrival Lv.14 = Jupiter Lv.16+ drill!
  });

  // Jupiter: 95 Moons
  const jupNamed = [
    ["Io", 1821.6, 421700, { color: "#facc15", crustColor: "#a16207", minerals: [32, 31], fixedLockOffset: 0 }],
    ["Europa", 1560.8, 670900, { color: "#e0f2fe", crustColor: "#0284c7", minerals: [33, 32] }],
    ["Ganymede", 2634.1, 1070400, { color: "#94a3b8", crustColor: "#475569", minerals: [32, 33] }],
    ["Callisto", 2410.3, 1882700, { color: "#64748b", crustColor: "#334155", minerals: [32, 33] }],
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
      addMoon("jupiter", `jup_m_${i}`, entry[0], entry[1], entry[2], entry[3] || { minerals: [33, 32] });
    } else {
      addMoon("jupiter", `jup_m_${i}`, `J-${i + 1}`, 1.2 + (i % 3), 21000000 + i * 95000, { minerals: [33, 32] });
    }
  }

  // Saturn: 146 Moons
  const satNamed = [
    ["Titan", 2574.7, 1221870, { color: "#f59e0b", crustColor: "#b45309", minerals: [35, 34], fixedLockOffset: 0 }],
    ["Enceladus", 252.1, 237948, { color: "#e0f2fe", crustColor: "#38bdf8", minerals: [34, 35] }],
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
      addMoon("saturn", `sat_m_${i}`, entry[0], entry[1], entry[2], entry[3] || { minerals: [35, 34] });
    } else {
      addMoon("saturn", `sat_m_${i}`, `S-${i + 1}`, 1.2 + (i % 4), 17500000 + i * 75000, { minerals: [35, 34] });
    }
  }

  // Uranus: 28 Moons
  const uraNamed = [
    ["Miranda", 235.8, 129390, { color: "#7dd3fc", crustColor: "#0284c7", minerals: [36], fixedLockOffset: 0 }],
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
    addMoon("uranus", `ura_m_${i}`, entry[0], entry[1], entry[2], entry[3] || { minerals: [36] });
  }

  // Neptune: 16 Moons
  const nepNamed = [
    ["Triton", 1353.4, 354759, { color: "#93c5fd", crustColor: "#1d4ed8", minerals: [37], fixedLockOffset: 0 }],
    ["Proteus", 210, 117647], ["Nereid", 178.5, 5513818], ["Larissa", 97, 73548],
    ["Galatea", 87.4, 61953], ["Despina", 75, 52526], ["Thalassa", 41, 50075],
    ["Naiad", 33, 48227], ["Halimede", 31, 15728000], ["Psamathe", 20, 46695000],
    ["Sao", 22, 22422000], ["Laomedeia", 21, 23571000], ["Neso", 30, 48387000],
    ["Hippocamp", 17.4, 105283], ["N-15", 24, 21900000], ["N-16", 14, 46500000],
  ];
  for (let i = 0; i < 16; i++) {
    const entry = nepNamed[i];
    addMoon("neptune", `nep_m_${i}`, entry[0], entry[1], entry[2], entry[3] || { minerals: [37] });
  }

  // Pluto: 5 Moons
  const pluNamed = [
    ["Charon", 606, 19591, { color: "#d8b4fe", crustColor: "#7e22ce", minerals: [39, 38], fixedLockOffset: 0 }],
    ["Styx", 5.5, 42656, { minerals: [39, 38] }],
    ["Nix", 20, 48694, { minerals: [39, 38] }],
    ["Kerberos", 7, 57783, { minerals: [39, 38] }],
    ["Hydra", 23, 64738, { minerals: [39, 38] }],
  ];
  for (let i = 0; i < 5; i++) {
    const entry = pluNamed[i];
    addMoon("pluto", `plu_m_${i}`, entry[0], entry[1], entry[2], entry[3] || { minerals: [39] });
  }

  const PRIMARY_BODIES = SOLAR_BODIES.filter((b) => !b.parentId);

  function getBody(id) {
    return BODY_BY_ID[id] || BODY_BY_ID.earth;
  }

  // Deterministic randomized moon drill locks (1st major moon always drillable; others require higher/future planet drills!)
  function getBodySurfaceDrillLv(body, seed) {
    if (!body) return 1;
    if (body.surfaceDrillLv != null) return body.surfaceDrillLv;
    const parent = body.parentId ? getBody(body.parentId) : null;
    const baseLv = parent ? parent.surfaceDrillLv : 12;
    if (body.moonRank === 0) return baseLv;
    const h = hash32(`${seed || 1337}::moonlock::${body.id}`);
    const extra = body.fixedLockOffset != null ? Math.max(body.fixedLockOffset, 2 + (h % 3)) : (h % 5); // +0..+4 (half locked higher!)
    return Math.min(21, baseLv + extra);
  }

  function getBodyCoreDrillLv(body, seed) {
    if (!body) return 11;
    if (body.coreDrillLv != null) return body.coreDrillLv;
    return Math.min(21, getBodySurfaceDrillLv(body, seed) + 1);
  }

  // 20 Cosmic Multi-Slot Minerals (IDs 21..40)
  const SPACE_MINERALS = [
    { index: 21, id: "lunar_quartz", name: "Lunar Selenite", color: "#e2e8f0", shineColor: "#ffffff", edgeColor: "#64748b", value: 480000, hardnessMult: 6.5, slots: 2, body: "moon", minDrillLv: 11, shape: "crystal" },
    { index: 22, id: "helium3", name: "Helium-3 Isotope", color: "#38bdf8", shineColor: "#bae6fd", edgeColor: "#0284c7", value: 1950000, hardnessMult: 7.5, slots: 3, body: "moon", minDrillLv: 11, shape: "prism" },
    { index: 23, id: "lunar_pearl", name: "Mare Tranquil Pearl", color: "#a5f3fc", shineColor: "#ecfeff", edgeColor: "#0891b2", value: 6200000, hardnessMult: 9.0, slots: 4, body: "moon", minDrillLv: 12, shape: "singularity" },

    { index: 24, id: "hermium", name: "Hermium Core Alloy", color: "#d6d3d1", shineColor: "#fafaf9", edgeColor: "#57534e", value: 12000000, hardnessMult: 10.5, slots: 3, body: "mercury", minDrillLv: 12, shape: "bar" },
    { index: 25, id: "solaris_ash", name: "Sun-Baked Iridium", color: "#f59e0b", shineColor: "#fde68a", edgeColor: "#b45309", value: 28000000, hardnessMult: 12.0, slots: 4, body: "mercury", minDrillLv: 13, shape: "star" },

    { index: 26, id: "sulfur_diamond", name: "Sulfur Diamond", color: "#facc15", shineColor: "#fef9c3", edgeColor: "#a16207", value: 54000000, hardnessMult: 14.0, slots: 4, body: "venus", minDrillLv: 13, shape: "octa" },
    { index: 27, id: "pyro_emerald", name: "Venusian Pyro-Gem", color: "#84cc16", shineColor: "#ecfccb", edgeColor: "#4d7c0f", value: 115000000, hardnessMult: 16.0, slots: 5, body: "venus", minDrillLv: 14, shape: "crown" },

    { index: 28, id: "martian_hematite", name: "Martian Hematite", color: "#fb923c", shineColor: "#ffedd5", edgeColor: "#9a3412", value: 210000000, hardnessMult: 18.0, slots: 4, body: "mars", minDrillLv: 14, shape: "bar" },
    { index: 29, id: "phobian_iron", name: "Olympus Craterite", color: "#ef4444", shineColor: "#fecaca", edgeColor: "#991b1b", value: 480000000, hardnessMult: 20.0, slots: 5, body: "mars", minDrillLv: 15, shape: "crystal" },
    { index: 30, id: "deimos_voidite", name: "Deimos Voidite", color: "#c084fc", shineColor: "#f3e8ff", edgeColor: "#6b21a8", value: 1650000000, hardnessMult: 24.0, slots: 6, body: "mars", minDrillLv: 16, shape: "singularity" },

    { index: 31, id: "metallic_h", name: "Metallic Hydrogen", color: "#fb7185", shineColor: "#ffe4e6", edgeColor: "#9f1239", value: 920000000, hardnessMult: 22.0, slots: 5, body: "jupiter", minDrillLv: 15, shape: "prism" },
    { index: 32, id: "ionian_brim", name: "Ionian Sulfur Opal", color: "#fde047", shineColor: "#fefce8", edgeColor: "#854d0e", value: 2200000000, hardnessMult: 25.0, slots: 6, body: "jupiter", minDrillLv: 16, shape: "octa" },
    { index: 33, id: "europan_ice", name: "Europan Abyss Gem", color: "#67e8f9", shineColor: "#ecfeff", edgeColor: "#155e75", value: 5400000000, hardnessMult: 27.0, slots: 6, body: "jupiter", minDrillLv: 16, shape: "crystal" },

    { index: 34, id: "ring_sapphire", name: "Ring-Ice Sapphire", color: "#eab308", shineColor: "#fef08a", edgeColor: "#713f12", value: 7800000000, hardnessMult: 29.0, slots: 6, body: "saturn", minDrillLv: 16, shape: "prism" },
    { index: 35, id: "titan_amber", name: "Titanian Methane Amber", color: "#d97706", shineColor: "#fde68a", edgeColor: "#78350f", value: 18500000000, hardnessMult: 32.0, slots: 7, body: "saturn", minDrillLv: 17, shape: "crown" },

    { index: 36, id: "uranian_diamond", name: "Uranian Cryo-Diamond", color: "#22d3ee", shineColor: "#cffafe", edgeColor: "#0e7490", value: 44000000000, hardnessMult: 36.0, slots: 8, body: "uranus", minDrillLv: 18, shape: "octa" },
    { index: 37, id: "triton_core", name: "Neptunian Deep Azure", color: "#60a5fa", shineColor: "#dbeafe", edgeColor: "#1e40af", value: 115000000000, hardnessMult: 40.0, slots: 9, body: "neptune", minDrillLv: 19, shape: "singularity" },
    { index: 38, id: "plutonium_ice", name: "Tombaugh Nitrogen Gem", color: "#a855f7", shineColor: "#f3e8ff", edgeColor: "#581c87", value: 280000000000, hardnessMult: 45.0, slots: 10, body: "pluto", minDrillLv: 20, shape: "crown" },
    { index: 39, id: "styx_shard", name: "Charon Styxium", color: "#f472b6", shineColor: "#fce7f3", edgeColor: "#9d174d", value: 640000000000, hardnessMult: 48.0, slots: 11, body: "pluto", minDrillLv: 20, shape: "star" },
    { index: 40, id: "helios_gem", name: "Photosphere Starcore", color: "#ff7a00", shineColor: "#fef08a", edgeColor: "#9a3412", value: 2400000000000, hardnessMult: 55.0, slots: 12, body: "sun", minDrillLv: 21, shape: "singularity" },
  ];

  const SPACE_MINERAL_BY_IDX = Object.create(null);
  SPACE_MINERALS.forEach((m) => {
    SPACE_MINERAL_BY_IDX[m.index] = m;
  });

  function getAnyMineralByIndex(idx) {
    if (idx <= 20) return C.getMineralByIndex(idx);
    return SPACE_MINERAL_BY_IDX[idx] || null;
  }

  function isCosmicMineralUnlocked(min, state) {
    const visited = state.visitedBodies || [];
    if (visited.includes(min.body)) return true;
    if ((state.mineralsMined && state.mineralsMined[min.id]) > 0) return true;
    // Also check if any moon of that planet was visited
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
    { name: "WALL-E Extinguisher Flight", cost: 105000000, canFly: true, family: "spacery", req: "space" },
  ];

  // Separate Space Engine track (unlocked ONLY after buying WALL-E Extinguisher Flight)
  // Exact 4.0× Earth Lift Power scaling across Lv.0 -> Lv.1 -> Lv.2 -> Lv.3 (+0.04 -> +0.16 -> +0.64 -> +2.56 blk/s²)
  // ODE verified (G0=6.0, v0=1.5, burnRate=40): E2+F3 peaks 12,669 blk, E3+F2 peaks 162 blk, ONLY E3+F3 reaches Moon (~6.22m at 1x)
  const SPACE_ENGINE_TIERS = [
    { name: "Starter CO₂ Nozzle", thrust: 6.04, cost: 0, family: "starter" },
    { name: "Spacery Pressure Valve I", thrust: 6.16, cost: 14000000, family: "spacery", req: "walle_owned" },
    { name: "Spacery Twin-Jet Thruster II", thrust: 6.64, cost: 48000000, family: "spacery", req: "walle_owned" },
    { name: "Spacery Orbital Escape Drive III", thrust: 8.56, cost: 352000000, family: "spacery", req: "walle_owned" },
    { name: "Lunar Ion Booster IV", thrust: 14.0, cost: 950000000, family: "lunar", req: "core:moon" },
    { name: "Mercurian Sun-Baffle Jet V", thrust: 22.0, cost: 4200000000, family: "mercurian", req: "core:mercury" },
    { name: "Venusian Sulfur Thruster VI", thrust: 32.0, cost: 18000000000, family: "venusian", req: "core:venus" },
    { name: "Martian Cryo-Booster VII", thrust: 46.0, cost: 78000000000, family: "martian", req: "core:mars" },
    { name: "Jovian Gravity Lifter VIII", thrust: 66.0, cost: 420000000000, family: "jovian", req: "core:jupiter" },
    { name: "Saturnian Ring Thruster IX", thrust: 96.0, cost: 2100000000000, family: "saturnian", req: "core:saturn" },
    { name: "Uranian Superconduct Jet X", thrust: 140.0, cost: 9800000000000, family: "uranian", req: "core:uranus" },
    { name: "Neptunian Ablative Drive XI", thrust: 210.0, cost: 48000000000000, family: "neptunian", req: "core:neptune" },
    { name: "Plutonian Star-Drive XII", thrust: 360.0, cost: 260000000000000, family: "plutonian", req: "core:pluto" },
  ];

  // Separate Space Fuel Tank track (unlocked ONLY after buying WALL-E Extinguisher Flight)
  // Exact 4.0× scaling across Lv.0 -> Lv.1 -> Lv.2 -> Lv.3 (20 -> 80 -> 320 -> 1,280 sF; burn = 0.5s -> 2.0s -> 8.0s -> 32.0s)
  const SPACE_FUEL_TIERS = [
    { name: "Built-In CO₂ Canister", maxSpaceFuel: 20, cost: 0, family: "starter" },
    { name: "Spacery Pressurized Tank I", maxSpaceFuel: 80, cost: 18000000, family: "spacery", req: "walle_owned" },
    { name: "Spacery Cryo-Orbital Tank II", maxSpaceFuel: 320, cost: 56000000, family: "spacery", req: "walle_owned" },
    { name: "Spacery Trans-Lunar Bay III", maxSpaceFuel: 1280, cost: 362000000, family: "spacery", req: "walle_owned" },
    { name: "Lunar Ion Fuel Tank", maxSpaceFuel: 2800, cost: 980000000, family: "lunar", req: "visit:moon" },
    { name: "Lunar Trans-Solar Reserve", maxSpaceFuel: 5600, cost: 2400000000, family: "lunar", req: "core:moon" },
    { name: "Mercurian Plasma Cell", maxSpaceFuel: 11000, cost: 9200000000, family: "mercurian", req: "core:mercury" },
    { name: "Venusian Pressure Reserve", maxSpaceFuel: 22000, cost: 36000000000, family: "venusian", req: "core:venus" },
    { name: "Martian Interplanetary Bay", maxSpaceFuel: 44000, cost: 145000000000, family: "martian", req: "core:mars" },
    { name: "Jovian Heavy Fusion Tank", maxSpaceFuel: 88000, cost: 820000000000, family: "jovian", req: "core:jupiter" },
    { name: "Saturnian Ring-Drive Tank", maxSpaceFuel: 175000, cost: 4200000000000, family: "saturnian", req: "core:saturn" },
    { name: "Uranian Deep-Space Cell", maxSpaceFuel: 350000, cost: 19000000000000, family: "uranian", req: "core:uranus" },
    { name: "Neptunian Void Reservoir", maxSpaceFuel: 700000, cost: 88000000000000, family: "neptunian", req: "core:neptune" },
    { name: "Plutonian Antimatter Core", maxSpaceFuel: 1400000, cost: 420000000000000, family: "plutonian", req: "core:pluto" },
  ];

  // Pure thermal/radiation shielding tiers (Heat Radiator stays 6 levels on Earth!)
  const EXTRA_COOLER_TIERS = [
    { name: "Lunar Thermal Baffle", safeDepth: 12000, lavaMult: 0.05, cost: 42000000, family: "lunar", req: "visit:moon" },
    { name: "Mercurian Sun-Baffle Shield", safeDepth: 15000, lavaMult: 0.04, cost: 160000000, family: "mercurian", req: "visit:mercury" },
    { name: "Venusian Sulfur Heat-Sink", safeDepth: 18000, lavaMult: 0.03, cost: 640000000, family: "venusian", req: "visit:venus" },
    { name: "Martian Cryo-Loop Shield", safeDepth: 22000, lavaMult: 0.025, cost: 2400000000, family: "martian", req: "visit:mars" },
    { name: "Jovian Pressure Sink", safeDepth: 30000, lavaMult: 0.02, cost: 14000000000, family: "jovian", req: "visit:jupiter" },
    { name: "Saturnian Cryo-Ringsink", safeDepth: 40000, lavaMult: 0.015, cost: 68000000000, family: "saturnian", req: "visit:saturn" },
    { name: "Uranian Superconduct Sink", safeDepth: 55000, lavaMult: 0.01, cost: 320000000000, family: "uranian", req: "visit:uranus" },
    { name: "Neptunian Ablative Shell", safeDepth: 75000, lavaMult: 0.008, cost: 1600000000000, family: "neptunian", req: "visit:neptune" },
    { name: "Helios Solar Corona Shield", safeDepth: 999999, lavaMult: 0.001, cost: 14000000000000, family: "helios", req: "core:pluto", solarShield: true },
  ];

  const EXTRA_DRILL_TIERS = [
    { name: "Lunar Plasma Auger", speed: 1650, digWidth: 3, boulder: true, cost: 38000000, family: "lunar", req: "visit:moon", unlocks: "3-Wide · Lunar Pearl & Deep Regolith (Lv.12)" },
    { name: "Mercurian Sun-Lance", speed: 3200, digWidth: 5, boulder: true, cost: 185000000, family: "mercurian", req: "visit:mercury", unlocks: "5-Wide · Mercury Core & Baked Iridium (Lv.13)" },
    { name: "Venusian Acid-Diamond Bit", speed: 6400, digWidth: 5, boulder: true, cost: 820000000, family: "venusian", req: "visit:venus", unlocks: "5-Wide · Venusian Pyro-Gem & Core (Lv.14)" },
    { name: "Martian Oxide Ripper", speed: 13500, digWidth: 7, boulder: true, cost: 3400000000, family: "martian", req: "visit:mars", unlocks: "7-Wide · Mars Core & Olympus Craterite (Lv.15)" },
    { name: "Jovian Storm-Core Cutter", speed: 29000, digWidth: 9, boulder: true, cost: 22000000000, family: "jovian", req: "visit:jupiter", unlocks: "9-Wide · Jovian Core & Deep Voidite (Lv.16)" },
    { name: "Saturnian Ring-Shear Bit", speed: 64000, digWidth: 11, boulder: true, cost: 110000000000, family: "saturnian", req: "visit:saturn", unlocks: "11-Wide · Saturn Core & Methane Amber (Lv.17)" },
    { name: "Uranian Cryo-Laser Drill", speed: 145000, digWidth: 11, boulder: true, cost: 520000000000, family: "uranian", req: "visit:uranus", unlocks: "11-Wide · Uranian Cryo-Core & Mantle (Lv.18)" },
    { name: "Neptunian Abyss-Bore", speed: 340000, digWidth: 13, boulder: true, cost: 2400000000000, family: "neptunian", req: "visit:neptune", unlocks: "13-Wide · Neptunian Abyss Core (Lv.19)" },
    { name: "Plutonian Singularity Bit", speed: 820000, digWidth: 13, boulder: true, cost: 11000000000000, family: "plutonian", req: "visit:pluto", unlocks: "13-Wide · Pluto & Charon Cores (Lv.20)" },
    { name: "Helios Starbreaker Bit", speed: 2600000, digWidth: 15, boulder: true, cost: 85000000000000, family: "helios", req: "visit:sun", unlocks: "15-Wide · Solar Photosphere & Star Core (Lv.21)" },
  ];

  const EXTRA_CARGO_TIERS = [
    { name: "Lunar Crater Freight Hold", capacity: 150, cost: 14000000, family: "lunar", req: "visit:moon" },
    { name: "Mercurian Heat-Vault Hold", capacity: 210, cost: 92000000, family: "mercurian", req: "visit:mercury" },
    { name: "Venusian Lead-Lined Hold", capacity: 290, cost: 410000000, family: "venusian", req: "visit:venus" },
    { name: "Martian Colony Hauler", capacity: 390, cost: 1800000000, family: "martian", req: "visit:mars" },
    { name: "Jovian Gravity Barges", capacity: 540, cost: 12000000000, family: "jovian", req: "visit:jupiter" },
    { name: "Saturnian Ring Freighter", capacity: 740, cost: 58000000000, family: "saturnian", req: "visit:saturn" },
    { name: "Uranian Deep-Cryo Vault", capacity: 1000, cost: 280000000000, family: "uranian", req: "visit:uranus" },
    { name: "Neptunian Tide Hold", capacity: 1350, cost: 1400000000000, family: "neptunian", req: "visit:neptune" },
    { name: "Plutonian Vault Infinity", capacity: 1900, cost: 6800000000000, family: "plutonian", req: "visit:pluto" },
  ];

  const EXTRA_FUEL_TIERS = [
    { name: "Lunar Deuterium Tank", maxFuel: 16000, cost: 18000000, family: "lunar", req: "visit:moon" },
    { name: "Mercurian Solar Tank", maxFuel: 26000, cost: 110000000, family: "mercurian", req: "visit:mercury" },
    { name: "Venusian Cloud Tank", maxFuel: 40000, cost: 480000000, family: "venusian", req: "visit:venus" },
    { name: "Martian Polar Reserve", maxFuel: 62000, cost: 2100000000, family: "martian", req: "visit:mars" },
    { name: "Jovian Gas Collector", maxFuel: 110000, cost: 14000000000, family: "jovian", req: "visit:jupiter" },
    { name: "Saturnian Hydrocarbon Bay", maxFuel: 185000, cost: 65000000000, family: "saturnian", req: "visit:saturn" },
    { name: "Uranian Slurry Tank", maxFuel: 310000, cost: 310000000000, family: "uranian", req: "visit:uranus" },
    { name: "Neptunian Ice Fuel Bay", maxFuel: 520000, cost: 1500000000000, family: "neptunian", req: "visit:neptune" },
    { name: "Plutonian Deep Reserve", maxFuel: 900000, cost: 7200000000000, family: "plutonian", req: "visit:pluto" },
  ];

  const EXTRA_ENGINE_TIERS = [
    { name: "Lunar Ion Treads", moveSpeed: 18.0, surfaceSpeed: 6.4, fuelEff: 4.0, cost: 15000000, family: "lunar", req: "visit:moon" },
    { name: "Mercurian Warp Treads", moveSpeed: 22.0, surfaceSpeed: 7.4, fuelEff: 5.0, cost: 96000000, family: "mercurian", req: "visit:mercury" },
    { name: "Venusian Sulfur Drive", moveSpeed: 27.0, surfaceSpeed: 8.4, fuelEff: 6.2, cost: 430000000, family: "venusian", req: "visit:venus" },
    { name: "Martian Dune Turbine", moveSpeed: 33.0, surfaceSpeed: 9.6, fuelEff: 7.8, cost: 1900000000, family: "martian", req: "visit:mars" },
    { name: "Jovian Maglev Track", moveSpeed: 42.0, surfaceSpeed: 11.2, fuelEff: 10.0, cost: 11000000000, family: "jovian", req: "visit:jupiter" },
    { name: "Saturnian Gyro Drive", moveSpeed: 54.0, surfaceSpeed: 13.0, fuelEff: 13.0, cost: 54000000000, family: "saturnian", req: "visit:saturn" },
    { name: "Uranian Cryo Thruster", moveSpeed: 68.0, surfaceSpeed: 15.2, fuelEff: 17.0, cost: 260000000000, family: "uranian", req: "visit:uranus" },
    { name: "Neptunian Vortex Drive", moveSpeed: 86.0, surfaceSpeed: 18.0, fuelEff: 22.0, cost: 1300000000000, family: "neptunian", req: "visit:neptune" },
    { name: "Plutonian Slipstream", moveSpeed: 112.0, surfaceSpeed: 22.0, fuelEff: 30.0, cost: 6400000000000, family: "plutonian", req: "visit:pluto" },
  ];

  const EXTRA_HULL_TIERS = [
    { name: "Lunar Titanium Shell", maxHull: 2400, cost: 16000000, family: "lunar", req: "visit:moon" },
    { name: "Mercurian Heat Plate", maxHull: 3600, cost: 98000000, family: "mercurian", req: "visit:mercury" },
    { name: "Venusian Pressure Hull", maxHull: 5400, cost: 450000000, family: "venusian", req: "visit:venus" },
    { name: "Martian Oxide Plating", maxHull: 8200, cost: 2000000000, family: "martian", req: "visit:mars" },
    { name: "Jovian Crush-Proof Hull", maxHull: 12800, cost: 13000000000, family: "jovian", req: "visit:jupiter" },
    { name: "Saturnian Alloy Frame", maxHull: 19500, cost: 62000000000, family: "saturnian", req: "visit:saturn" },
    { name: "Uranian Super-Alloy", maxHull: 30000, cost: 300000000000, family: "uranian", req: "visit:uranus" },
    { name: "Neptunian Deep Armor", maxHull: 48000, cost: 1450000000000, family: "neptunian", req: "visit:neptune" },
    { name: "Plutonian Starforged Hull", maxHull: 85000, cost: 7200000000000, family: "plutonian", req: "visit:pluto" },
  ];

  const EXTRA_MAP = {
    walleFlight: WALLE_FLIGHT_TIERS,
    spaceEngine: SPACE_ENGINE_TIERS,
    spaceFuel: SPACE_FUEL_TIERS,
    cooler: EXTRA_COOLER_TIERS,
    drill: EXTRA_DRILL_TIERS,
    cargo: EXTRA_CARGO_TIERS,
    fuel: EXTRA_FUEL_TIERS,
    engine: EXTRA_ENGINE_TIERS,
    hull: EXTRA_HULL_TIERS,
  };

  function getMergedTiers(trackId) {
    const isStandalone = trackId === "walleFlight" || trackId === "spaceEngine" || trackId === "spaceFuel";
    const base = isStandalone ? [] : (C.UPGRADE_TRACKS[trackId]?.tiers || []);
    const extra = EXTRA_MAP[trackId] || [];
    return base.concat(extra);
  }

  const PROGRESSION_ORDER = ["moon", "mercury", "venus", "mars", "jupiter", "saturn", "uranus", "neptune", "pluto", "sun"];

  function hasProgressedPast(targetId, list) {
    if (!Array.isArray(list) || list.length === 0) return false;
    if (list.includes(targetId)) return true;
    const tRank = PROGRESSION_ORDER.indexOf(targetId);
    if (tRank === -1) return false;
    for (let i = 0; i < list.length; i++) {
      const b = BODY_BY_ID[list[i]];
      const checkId = b && b.parentId ? b.parentId : list[i];
      const r = PROGRESSION_ORDER.indexOf(checkId);
      if (r >= tRank) return true;
    }
    return false;
  }

  function isRequirementMet(req, state) {
    if (!req) return true;
    if (req === "space") return !!state.spaceUnlocked;
    if (req === "walle_owned") return !!state.spaceUnlocked && (state.upgrades?.walleFlight || 0) >= 1;
    if (req.startsWith("visit:")) {
      const bid = req.slice(6);
      return hasProgressedPast(bid, state.visitedBodies);
    }
    if (req.startsWith("core:")) {
      const bid = req.slice(5);
      return hasProgressedPast(bid, state.coredBodies);
    }
    return true;
  }

  function isTierUnlocked(tier, state, curLv, idx) {
    if (!tier || !tier.req) return true;
    if (idx <= curLv) return true;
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

  // 4-Way Axis Teleports for non-Earth bodies (radius >= 200)
  const _bodyTpCache = new Map();

  function getBodyAxisTeleports(body, seed = 1337) {
    if (!body || body.id === "earth" || body.radius < 200) return [];
    const key = `${body.id}|${seed}`;
    if (_bodyTpCache.has(key)) return _bodyTpCache.get(key).list;

    const list = [];
    const byCoord = new Map();
    const step = body.radius >= 900 ? 200 : Math.max(80, Math.floor(body.radius / 2));
    const maxTiers = Math.min(4, Math.max(1, Math.floor((body.radius - 30) / step)));
    const jitterMax = Math.min(40, Math.floor(step * 0.2));

    for (let t = 1; t <= maxTiers; t++) {
      const h = coordHash(seed || 1337, body.idx, t * 71, 911);
      const depthFromSurf = Math.max(25, Math.min(body.radius - 20, t * step + ((h % (jitterMax * 2 + 1)) - jitterMax)));
      const dCore = Math.max(16, body.radius - depthFromSurf);
      const latOff = (((h >>> 8) % 37) - 18);
      const depthM = Math.round(depthFromSurf * 5);

      const axes = [
        ["north", "N", latOff, -dCore],
        ["south", "S", latOff, dCore],
        ["west", "W", -dCore, latOff],
        ["east", "E", dCore, latOff],
      ];
      for (let a = 0; a < axes.length; a++) {
        const [axis, abbr, col, row] = axes[a];
        const tp = {
          id: `ctp_${body.id}_${t}_${axis}`,
          bodyId: body.id,
          sub: 40 + t * 4 + a,
          tier: t,
          index: t * 4 + a,
          col: Math.round(col),
          row: Math.round(row),
          depthM,
          axis,
          name: `${body.name} ${abbr}-Gate #${t} (${depthM.toLocaleString()}m)`,
        };
        list.push(tp);
        byCoord.set(`${tp.col},${tp.row}`, tp);
      }
    }

    const entry = { list, byCoord };
    _bodyTpCache.set(key, entry);
    return list;
  }

  function getBodyAxisTeleportAt(body, c, r, seed = 1337) {
    if (!body || body.id === "earth" || body.radius < 200) return null;
    const key = `${body.id}|${seed}`;
    if (!_bodyTpCache.has(key)) getBodyAxisTeleports(body, seed);
    return _bodyTpCache.get(key)?.byCoord.get(`${c},${r}`) || null;
  }

  // O(1) deterministic macro-cell chunked cosmic ore generator (Small 1-10, Medium 11-49, Big 50+)
  function getCosmicChunkMineral(body, c, r, seed) {
    const mins = body.minerals && body.minerals.length ? body.minerals : [21];
    const macro = body.radius < 120 ? 10 : 18;
    const mc0 = Math.floor(c / macro);
    const mr0 = Math.floor(r / macro);

    for (let dm = -1; dm <= 1; dm++) {
      for (let dn = -1; dn <= 1; dn++) {
        const mc = mc0 + dm;
        const mr = mr0 + dn;
        const vh = coordHash(seed || 1337, body.idx + 77, mc * 31 + 13, mr * 47 + 29);
        const vc = mc * macro + 3 + (vh % Math.max(2, macro - 6));
        const vr = mr * macro + 3 + ((vh >>> 8) % Math.max(2, macro - 6));

        const dx = c - vc;
        const dy = r - vr;
        if (Math.abs(dx) > 6 || Math.abs(dy) > 6) continue;

        const vDist = Math.hypot(vc, vr);
        if (vDist > body.radius - 2 || vDist < 4) continue;
        const vDepthPct = Math.max(0, Math.min(1, (body.radius - vDist) / Math.max(1, body.radius)));

        // Pick mineral rank biased by depth (0 = common/shallow, mins.length-1 = rare/deep)
        const rankRoll = (vh >>> 16) % 100;
        let rank = Math.min(mins.length - 1, Math.floor(vDepthPct * mins.length));
        if (rankRoll < 20 && rank > 0) rank--;
        else if (rankRoll > 84 && rank + 1 < mins.length) rank++;

        const spawnChance = rank === 0 ? 150 : rank === 1 ? 85 : rank === 2 ? 45 : rank === 3 ? 25 : 15; // out of 1000
        if (((vh >>> 20) % 1000) >= spawnChance) continue;

        const sizeRoll = ((vh >>> 4) ^ (vh >>> 14)) % 100;
        let veinR = 1.4;
        if (rank === 0) {
          if (sizeRoll < 35) veinR = 1.05 + ((vh & 7) / 10); // Small 1-10
          else if (sizeRoll < 75) veinR = 2.0 + ((vh & 15) / 9); // Medium 11-49
          else veinR = 4.2 + ((vh & 11) / 10); // Big 50+
        } else if (rank === 1) {
          if (sizeRoll < 52) veinR = 1.05 + ((vh & 7) / 10);
          else if (sizeRoll < 88) veinR = 2.0 + ((vh & 15) / 9);
          else veinR = 4.2 + ((vh & 11) / 10);
        } else {
          if (sizeRoll < 70) veinR = 1.05 + ((vh & 7) / 10);
          else if (sizeRoll < 95) veinR = 2.0 + ((vh & 15) / 9);
          else veinR = 4.2 + ((vh & 11) / 10);
        }

        const wob = 0.78 + 0.38 * Math.sin(Math.atan2(dy, dx) * 3 + (vh & 63));
        if (Math.hypot(dx, dy) <= veinR * wob) {
          const edgeNoise = coordHash(seed || 1337, body.idx, c, r) % 100;
          if (edgeNoise < 92 || Math.hypot(dx, dy) < 1.2) {
            return mins[rank];
          }
        }
      }
    }
    return 0;
  }

  // O(1) Procedural Cell Generator for any circular planet/moon (and Earth outside its core 42x2000 strip)
  function getPlanetTile(body, c, r, seed, editsMap) {
    if (editsMap) {
      const ed = editsMap[`${c},${r}`];
      if (ed !== undefined) return ed;
    }

    const dc = body.id === "earth" ? c - EARTH_CX : c;
    const dr = body.id === "earth" ? r - EARTH_CY : r;
    const dist = Math.hypot(dc, dr);

    if (body.id === "earth") {
      // Check West/East equatorial surface gates right outside solid disk
      const xTp = getEarthExtraTeleportAt(c, r, null, seed);
      if (xTp && xTp.isSurface) return { type: TILE.TELEPORT, sub: xTp.sub };
      if (dist > EARTH_SOLID_R) return { type: TILE.EMPTY, sub: 0 };
      if (xTp) return { type: TILE.TELEPORT, sub: xTp.sub };
    } else if (dist > body.collisionRadius) {
      return { type: TILE.EMPTY, sub: 0 };
    }

    // Surface Teleport Pad on North pole & 4-axis underground gates of non-Earth bodies
    if (body.id !== "earth") {
      const tpRow = -Math.floor(body.radius);
      if (c === 0 && r === tpRow) {
        return { type: TILE.TELEPORT, sub: 100 + body.idx };
      }
      const axisTp = getBodyAxisTeleportAt(body, c, r, seed);
      if (axisTp) return { type: TILE.TELEPORT, sub: axisTp.sub };
    }

    // Central 5x5 Planet Core
    if (Math.abs(dc) <= 2 && Math.abs(dr) <= 2) {
      if (dc === 0 && dr === 0) return { type: TILE.CORE, sub: 3 };
      if (Math.abs(dc) <= 1 && Math.abs(dr) <= 1) return { type: TILE.CORE, sub: 2 };
      return { type: TILE.CORE, sub: 1 };
    }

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

      // Exact same mineral frequency & depth-weighted pool as world.js
      const depthFrac = Math.max(0, Math.min(1, effR / 929));
      const targetTileFreq = 0.026 + depthFrac * 0.032;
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

    // Sparse natural pockets inside cosmic bodies (keep interior solid & crisp)
    const caveChance = body.radius > 1500 ? 10 : body.radius > 300 ? 6 : 3;
    if (surfDist > 2 && surfDist < body.radius - 10 && (h % 100) < caveChance) {
      return { type: TILE.EMPTY, sub: 0 };
    }

    // Chunked cosmic mineral veins (Small 1-10, Medium 11-49, Big 50+)
    if (surfDist >= 1.5) {
      const mIdx = getCosmicChunkMineral(body, c, r, seed);
      if (mIdx > 0) return { type: TILE.MINERAL, sub: mIdx };
    }

    if (depthPct > 0.72) return { type: TILE.DIRT, sub: 10 };
    if (depthPct > 0.45) return { type: TILE.DIRT, sub: 8 };
    if (depthPct > 0.18) return { type: TILE.DIRT, sub: 5 };
    return { type: TILE.DIRT, sub: 2 };
  }

  function getBodyBlockInfo(body, tile, dc, dr, seed) {
    if (!body) return null;
    const dist = Math.hypot(dc, dr);
    const depthPct = Math.max(0, Math.min(1, (body.radius - dist) / Math.max(1, body.radius)));
    const surfLv = getBodySurfaceDrillLv(body, seed);
    const coreLv = getBodyCoreDrillLv(body, seed);
    const isGiant = body.radius > 1500;

    if (tile.type === TILE.MINERAL) {
      const m = getAnyMineralByIndex(tile.sub);
      const reqLv = Math.max(surfLv, m ? m.minDrillLv : surfLv);
      return {
        reqDrillLv: reqLv,
        durationBase: 0.7 * Math.pow(1.9, Math.max(0, reqLv - 11)),
        name: m ? m.name : "Cosmic Ore",
        value: m ? m.value : 500000,
        slots: m ? m.slots : 2,
      };
    }
    if (tile.type === TILE.DIRT && tile.sub >= 10) {
      return {
        reqDrillLv: coreLv,
        durationBase: (isGiant ? 0.35 : 1.1) * Math.pow(1.9, Math.max(0, coreLv - 11)),
        name: `${body.name} Core Crust`,
      };
    }
    if (tile.type === TILE.CORE) {
      const mult = tile.sub === 3 ? 8 : tile.sub === 2 ? 3.5 : 1.8;
      return {
        reqDrillLv: coreLv,
        durationBase: 3.0 * mult * Math.pow(1.9, Math.max(0, coreLv - 11)),
        name: `${body.name} Core`,
      };
    }

    const tierScale = Math.pow(1.9, Math.max(0, surfLv - 11));
    const depthMult = depthPct > 0.45 ? 1.35 : depthPct > 0.18 ? 1.1 : 0.85;
    const giantFactor = isGiant ? 0.12 : 0.65;
    return {
      reqDrillLv: surfLv,
      durationBase: 0.48 * tierScale * depthMult * giantFactor,
      name: `${body.name} Crust`,
    };
  }

  function drawCosmicTile(ctx, px, py, tile, body, time, c = 0, r = 0, surfaceMask = 0, tileSize = C.TILE_SIZE) {
    const S = Math.round(tileSize);
    const P = S / 16;
    const x = Math.round(px);
    const y = Math.round(py);
    const rx = (u) => x + Math.round(u * P);
    const ry = (v) => y + Math.round(v * P);
    const rw = (u0, u1) => Math.max(1, rx(u1) - rx(u0));
    const rh = (v0, v1) => Math.max(1, ry(v1) - ry(v0));
    if (tile.type === TILE.EMPTY) {
      // Opaque underground cave interior (never starry space!)
      ctx.fillStyle = "#111524";
      ctx.fillRect(x, y, S, S);
      ctx.fillStyle = "rgba(148, 163, 184, 0.14)";
      ctx.fillRect(rx(2), y, rw(2, 3), S);
      ctx.fillRect(rx(13), y, rw(13, 14), S);
      ctx.fillRect(rx(2), ry(4), rw(2, 14), rh(4, 5));
      ctx.fillRect(rx(2), ry(11), rw(2, 14), rh(11, 12));
      ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
      ctx.fillRect(x, ry(15), S, y + S - ry(15));
      ctx.fillRect(rx(15), y, x + S - rx(15), S);
      return;
    }
    if (tile.type === TILE.TELEPORT) {
      ctx.fillStyle = "#111827";
      ctx.fillRect(x, y, S, S);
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
      ctx.fillRect(x, y, S, S);
      ctx.fillStyle = mid;
      ctx.fillRect(rx(3), ry(3), rw(3, 13), rh(3, 13));
      ctx.fillStyle = "#ffffff";
      if (Math.sin(time * 6 + tile.sub) > 0) ctx.fillRect(rx(5), ry(5), rw(5, 11), rh(5, 11));
      return;
    }

    let base = body.crustColor || "#64748b";
    if (tile.sub >= 10) base = "#110d1b";
    else if (tile.sub >= 8) base = body.mantleColor || "#334155";
    else if (tile.sub >= 5) base = body.mantleColor || "#475569";

    ctx.fillStyle = base;
    ctx.fillRect(x, y, S, S);
    ctx.fillStyle = "rgba(255,255,255,0.10)";
    ctx.fillRect(x, y, S, rh(0, 1));
    ctx.fillRect(x, y, rw(0, 1), S);
    ctx.fillStyle = "rgba(0,0,0,0.32)";
    ctx.fillRect(x, ry(15), S, y + S - ry(15));
    ctx.fillRect(rx(15), y, x + S - rx(15), S);

    // Deterministic 16x16 rock speckles
    const h = coordHash(1337, body.idx, c, r);
    for (let i = 0; i < 6; i++) {
      const gx = 2 + (((h >>> (i * 4)) & 15) % 12);
      const gy = 2 + (((h >>> (i * 4 + 2)) & 15) % 12);
      ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.28)";
      ctx.fillRect(rx(gx), ry(gy), rw(gx, gx + (i % 3 === 0 ? 2 : 1)), rh(gy, gy + 1));
    }

    // Crisp surface regolith/crust rim on sky-exposed edges
    if (surfaceMask > 0) {
      const rim = body.color || "#cbd5e1";
      if (surfaceMask & 1) { ctx.fillStyle = rim; ctx.fillRect(x, y, S, rh(0, 2)); ctx.fillStyle = "rgba(255,255,255,0.4)"; ctx.fillRect(x, y, S, rh(0, 1)); }
      if (surfaceMask & 2) { ctx.fillStyle = rim; ctx.fillRect(x, ry(14), S, y + S - ry(14)); ctx.fillStyle = "rgba(255,255,255,0.4)"; ctx.fillRect(x, ry(15), S, y + S - ry(15)); }
      if (surfaceMask & 4) { ctx.fillStyle = rim; ctx.fillRect(x, y, rw(0, 2), S); ctx.fillStyle = "rgba(255,255,255,0.4)"; ctx.fillRect(x, y, rw(0, 1), S); }
      if (surfaceMask & 8) { ctx.fillStyle = rim; ctx.fillRect(rx(14), y, x + S - rx(14), S); ctx.fillStyle = "rgba(255,255,255,0.4)"; ctx.fillRect(rx(15), y, x + S - rx(15), S); }
    }

    if (tile.type === TILE.MINERAL) {
      const m = getAnyMineralByIndex(tile.sub);
      if (m) {
        const flicker = Math.sin(time * 7.5 + c * 1.1 + r * 1.7) > 0.25;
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

  // Space Navigation Targets matching exact user progression rules:
  // 1) Low gravity near Earth before Moon Core -> ONLY Moon (+ Earth return)
  // 2) After Moon Core -> Earth, Moon, all Planets, Sun
  // 3) Moons of any planet -> ONLY within ~2x planet diameter (dist <= 5 * planet.radius), in distinct lavender color!
  function getSpaceNavTargets(ux, uy, state) {
    if (!state || !state.spaceUnlocked) return [];
    const targets = [];
    const moonCored = (state.coredBodies || []).includes("moon") || (state.visitedBodies || []).length > 2;

    if (!moonCored) {
      const moon = BODY_BY_ID.moon;
      const earth = BODY_BY_ID.earth;
      targets.push({ body: moon, kind: "priority", color: "#fbbf24" });
      targets.push({ body: earth, kind: "home", color: "#38bdf8" });
      return targets;
    }

    const nearbyMoons = [];
    for (let i = 0; i < SOLAR_BODIES.length; i++) {
      const b = SOLAR_BODIES[i];
      if (!b.parentId) {
        // Star, Planets, Dwarf Planet Pluto
        targets.push({
          body: b,
          kind: b.kind === "star" ? "star" : "planet",
          color: b.id === "earth" ? "#38bdf8" : b.id === "sun" ? "#fb923c" : "#facc15",
        });
      } else if (b.id === "moon") {
        targets.push({ body: b, kind: "moon_home", color: "#e2e8f0" });
      } else {
        // Planet moons appear in lavender ONLY when very close (~2x planet diameter -> center dist <= 5 * parent.radius, or right next to outer moon)
        const parent = BODY_BY_ID[b.parentId];
        if (parent) {
          const pDist = Math.hypot(ux - parent.sx, uy - parent.sy);
          const mDist = Math.hypot(ux - b.sx, uy - b.sy);
          if (pDist <= parent.radius * 5 || mDist <= Math.max(b.radius * 12, 2400)) {
            nearbyMoons.push({ body: b, kind: "moon", color: "#c084fc", d: mDist }); // distinct lavender moon color!
          }
        }
      }
    }
    if (nearbyMoons.length > 0) {
      nearbyMoons.sort((a, b) => a.d - b.d);
      const limit = Math.min(12, nearbyMoons.length);
      for (let i = 0; i < limit; i++) targets.push(nearbyMoons[i]);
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
  // Rotating 3D-Shaded Pixel Globes for ALL Planets, Moons & Sun (LRU Cached)
  // =========================================================================
  const _bodyGlobeCache = new Map();
  const BODY_GLOBE_SZ = 64;
  const BODY_GLOBE_MAX_CACHE = 24;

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

    const canvas = document.createElement("canvas");
    canvas.width = BODY_GLOBE_SZ;
    canvas.height = BODY_GLOBE_SZ;
    const gCtx = canvas.getContext("2d");
    const img = gCtx.createImageData(BODY_GLOBE_SZ, BODY_GLOBE_SZ);

    // Precompute deterministic spherical surface features (craters, maria, storms, dark regions)
    const features = [];
    const baseIdx = body.idx || hash32(body.id);
    const featCount = body.id === "moon" ? 18 : body.id === "mars" ? 12 : body.id === "sun" ? 14 : 16;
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

    const entry = {
      canvas,
      ctx: gCtx,
      img,
      phaseStep: -999999,
      features,
      colMain: hexToRgb(body.color, [203, 213, 225]),
      colCrust: hexToRgb(body.crustColor, [100, 116, 139]),
      colMantle: hexToRgb(body.mantleColor, [51, 65, 85]),
      colCore: hexToRgb(body.coreColor, [245, 158, 11]),
      colAtmo: parseRgbaPrefix(body.atmoColor),
    };
    _bodyGlobeCache.set(body.id, entry);
    return entry;
  }

  function renderRotatingBodyGlobeCanvas(body, phaseStep) {
    const entry = getOrCreateBodyGlobeEntry(body);
    if (entry.phaseStep === phaseStep) return entry.canvas;
    entry.phaseStep = phaseStep;

    const SZ = BODY_GLOBE_SZ;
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
          // Mercury & all planetary moons: rich deterministic rotating surface craters & patches
          const n = Math.sin(rawLon * 4.5 + lat * 3.8) * 0.5 + Math.cos(rawLon * 6.2 - lat * 5.1) * 0.5;
          const mix = n * 0.5 + 0.5;
          rr = cMantle[0] * (1 - mix) + cMain[0] * mix;
          gg = cMantle[1] * (1 - mix) + cMain[1] * mix;
          bb = cMantle[2] * (1 - mix) + cMain[2] * mix;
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
    SPACE_FUEL_BURN_RATE,
    WALLE_FLIGHT_TIERS,
    SPACE_ENGINE_TIERS,
    SPACE_FUEL_TIERS,
    EXTRA_MAP,
    SPACE_ACHIEVEMENTS,
    getBody,
    getEarthRadialRow,
    getMaxDrillWidthForRadius,
    getBodySurfaceDrillLv,
    getBodyCoreDrillLv,
    getEarthExtraTeleports,
    getEarthExtraTeleportAt,
    getBodyAxisTeleports,
    getBodyAxisTeleportAt,
    getAnyMineralByIndex,
    isCosmicMineralUnlocked,
    getMergedTiers,
    isRequirementMet,
    isTierUnlocked,
    getPlanetTile,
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
