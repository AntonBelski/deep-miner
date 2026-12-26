(function () {
  "use strict";

  const C = window.MinerApp.Config;
  const { MINERALS, UPGRADE_TRACKS, TELEPORT_GATES } = C;

  const TOTAL_ACHIEVEMENTS = 1000;
  const BITFIELD_BYTES = 125; // 125 * 8 = 1000 bits (250 hex chars)

  const ACH_TIERS = {
    1: { id: 1, name: "Common", color: "#22c55e", text: "#86efac" },
    2: { id: 2, name: "Uncommon", color: "#38bdf8", text: "#7dd3fc" },
    3: { id: 3, name: "Rare", color: "#a855f7", text: "#d8b4fe" },
    4: { id: 4, name: "Epic", color: "#f59e0b", text: "#fcd34d" },
    5: { id: 5, name: "Legendary", color: "#f43f5e", text: "#fda4af" },
    6: { id: 6, name: "Mythic", color: "#e0f2fe", text: "#ffffff" },
  };

  const ACH_CATEGORIES = [
    { id: "all", label: "All Categories" },
    { id: "mining", label: "Ore Mining (300)" },
    { id: "sales", label: "Ore Sales (200)" },
    { id: "depth", label: "Depth (100)" },
    { id: "digging", label: "Excavation (80)" },
    { id: "wealth", label: "Wealth & Cash (120)" },
    { id: "upgrades", label: "Upgrades (80)" },
    { id: "teleports", label: "Teleports (25)" },
    { id: "volume", label: "Ore Totals (30)" },
    { id: "mastery", label: "Core & Mastery (71)" },
    { id: "coop", label: "Co-op (16)" },
  ];

  function clampTier(t) {
    return t < 1 ? 1 : t > 6 ? 6 : Math.round(t);
  }

  function fmtNum(n) {
    if (n >= 1000000000) {
      const b = n / 1000000000;
      return `${Number.isInteger(b) ? b : b.toFixed(1)}B`;
    }
    if (n >= 1000000) {
      const m = n / 1000000;
      return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
    }
    return n.toLocaleString();
  }

  function buildAchievements() {
    const list = [];
    const add = (id, cat, tier, name, desc, target, valFn) => {
      list.push({
        idx: list.length,
        id,
        cat,
        tier: clampTier(tier),
        name,
        desc,
        target,
        valFn,
      });
    };

    // 1. Mineral Mining: 20 minerals x 15 counts = 300
    const mineCounts = [1, 2, 3, 5, 8, 12, 18, 25, 35, 50, 75, 100, 150, 250, 500];
    for (let m = 0; m < MINERALS.length; m++) {
      const min = MINERALS[m];
      for (let k = 0; k < mineCounts.length; k++) {
        const cnt = mineCounts[k];
        const tier = 1 + (min.index - 1) / 5.2 + (k >= 13 ? 2.2 : k >= 10 ? 1.5 : k >= 6 ? 0.9 : k >= 3 ? 0.4 : 0);
        add(
          `mine_${min.id}_${cnt}`,
          "mining",
          tier,
          `${min.name} Extractor ${cnt > 1 ? `×${cnt}` : "I"}`,
          `Mine ${cnt.toLocaleString()} ${min.name} ore${cnt > 1 ? "s" : ""} underground.`,
          cnt,
          (s) => (s.mineralsMined && s.mineralsMined[min.id]) || 0
        );
      }
    }

    // 2. Mineral Sales: 20 minerals x 10 counts = 200
    const sellCounts = [1, 2, 5, 10, 20, 35, 50, 75, 125, 250];
    for (let m = 0; m < MINERALS.length; m++) {
      const min = MINERALS[m];
      for (let k = 0; k < sellCounts.length; k++) {
        const cnt = sellCounts[k];
        const tier = 1 + (min.index - 1) / 5.0 + (k >= 8 ? 2.1 : k >= 5 ? 1.3 : k >= 2 ? 0.6 : 0);
        add(
          `sell_${min.id}_${cnt}`,
          "sales",
          tier,
          `${min.name} Broker ${cnt > 1 ? `×${cnt}` : "I"}`,
          `Sell ${cnt.toLocaleString()} ${min.name} at the Ore Smelter.`,
          cnt,
          (s) => (s.mineralsSold && s.mineralsSold[min.id]) || 0
        );
      }
    }

    // 3. Depth Milestones: every 100m up to 10,000m = 100
    for (let i = 1; i <= 100; i++) {
      const dm = i * 100;
      const tier = dm <= 600 ? 1 : dm <= 1800 ? 2 : dm <= 3600 ? 3 : dm <= 4700 ? 4 : dm <= 7500 ? 5 : 6;
      const sideNote = dm === 5000 ? " (Planet Core!)" : dm > 5000 ? (dm === 10000 ? " (Antipode Surface!)" : " (South Hemisphere)") : "";
      add(
        `depth_${dm}`,
        "depth",
        tier,
        `Depth ${dm.toLocaleString()}m`,
        `Descend to ${dm.toLocaleString()} meters underground${sideNote}.`,
        dm,
        (s) => s.maxDepthM || 0
      );
    }

    // 4. Blocks Excavated = 80
    const blockTargets = [];
    for (let v = 1; v <= 10; v++) blockTargets.push(v);
    for (let v = 15; v <= 95; v += 5) blockTargets.push(v);
    for (let v = 100; v <= 500; v += 25) blockTargets.push(v);
    for (let v = 600; v <= 2000; v += 100) blockTargets.push(v);
    for (let v = 2500; v <= 7500; v += 500) blockTargets.push(v);
    [8500, 10000, 12500, 15000, 20000, 30000, 50000, 75000, 100000, 250000].forEach((v) => blockTargets.push(v));
    for (let i = 0; i < blockTargets.length; i++) {
      const bt = blockTargets[i];
      const tier = bt <= 25 ? 1 : bt <= 250 ? 2 : bt <= 1500 ? 3 : bt <= 7500 ? 4 : bt <= 50000 ? 5 : 6;
      add(
        `dig_${bt}`,
        "digging",
        tier,
        `Excavator ${bt.toLocaleString()}`,
        `Break ${bt.toLocaleString()} solid underground block${bt > 1 ? "s" : ""}.`,
        bt,
        (s) => s.blocksDug || 0
      );
    }

    // 5. Lifetime Wealth Earned = 80 (from $50 to $2,000,000,000)
    const earnedTargets = [
      50, 100, 250, 500, 750, 1000, 1500, 2500, 4000, 6000,
      10000, 15000, 25000, 40000, 60000, 85000, 120000, 175000, 250000, 350000,
      500000, 750000, 1000000, 1500000, 2000000, 3000000, 4500000, 6000000, 8000000, 10000000,
      12500000, 15000000, 20000000, 25000000, 35000000, 50000000, 65000000, 80000000, 100000000, 125000000,
      150000000, 175000000, 200000000, 225000000, 250000000, 280000000, 320000000, 360000000, 400000000, 450000000,
      500000000, 550000000, 600000000, 650000000, 700000000, 750000000, 800000000, 850000000, 900000000, 950000000,
      1000000000, 1050000000, 1100000000, 1150000000, 1200000000, 1250000000, 1300000000, 1350000000, 1400000000, 1450000000,
      1500000000, 1550000000, 1600000000, 1650000000, 1700000000, 1750000000, 1800000000, 1850000000, 1900000000, 2000000000,
    ];
    for (let i = 0; i < earnedTargets.length; i++) {
      const et = earnedTargets[i];
      const tier = et < 10000 ? 1 : et < 500000 ? 2 : et < 20000000 ? 3 : et < 200000000 ? 4 : et < 1000000000 ? 5 : 6;
      add(
        `earned_${et}`,
        "wealth",
        tier,
        `Earned $${fmtNum(et)}`,
        `Reach $${et.toLocaleString()} total lifetime earnings.`,
        et,
        (s) => s.totalEarned || 0
      );
    }

    // 6. Cash Held Peak = 40 (from $100 to $1,000,000,000)
    const cashTargets = [
      100, 250, 500, 1000, 2000, 5000, 10000, 20000, 35000, 50000,
      75000, 100000, 150000, 250000, 400000, 600000, 850000, 1000000, 1500000, 2500000,
      4000000, 6000000, 10000000, 15000000, 25000000, 40000000, 60000000, 85000000, 100000000, 142000000,
      152000000, 200000000, 250000000, 325000000, 400000000, 500000000, 625000000, 750000000, 900000000, 1000000000,
    ];
    for (let i = 0; i < cashTargets.length; i++) {
      const ct = cashTargets[i];
      const tier = ct < 5000 ? 1 : ct < 150000 ? 2 : ct < 4000000 ? 3 : ct < 60000000 ? 4 : ct < 325000000 ? 5 : 6;
      add(
        `cash_${ct}`,
        "wealth",
        tier,
        `Wallet $${fmtNum(ct)}`,
        `Hold $${ct.toLocaleString()} cash on hand at one time.`,
        ct,
        (_s, agg) => agg.peakCash
      );
    }

    // 7. Rig Upgrades = 80 (60 individual levels + 14 total level counts + 6 full-rig family sets)
    const tracks = Object.values(UPGRADE_TRACKS);
    for (let t = 0; t < tracks.length; t++) {
      const tr = tracks[t];
      if (tr.id === "mapZoom") continue;
      for (let lv = 1; lv < tr.tiers.length; lv++) {
        const tierObj = tr.tiers[lv];
        const frac = lv / (tr.tiers.length - 1);
        const aTier = tierObj.family === "planetary" ? 6 : frac >= 0.8 ? 5 : frac >= 0.55 ? 4 : frac >= 0.3 ? 3 : frac >= 0.15 ? 2 : 1;
        add(
          `upg_${tr.id}_${lv}`,
          "upgrades",
          aTier,
          `${tr.name} Lv.${lv}: ${tierObj.name}`,
          `Upgrade ${tr.name} to Lv.${lv} (${tierObj.name}).`,
          lv,
          (s) => (s.upgrades && s.upgrades[tr.id]) || 0
        );
      }
    }

    const totalUpgTargets = [1, 3, 5, 8, 12, 16, 20, 24, 28, 32, 37, 42, 48, 54];
    for (let i = 0; i < totalUpgTargets.length; i++) {
      const ut = totalUpgTargets[i];
      const aTier = ut <= 3 ? 1 : ut <= 12 ? 2 : ut <= 24 ? 3 : ut <= 37 ? 4 : ut < 54 ? 5 : 6;
      add(
        `upg_total_${ut}`,
        "upgrades",
        aTier,
        `Engineer Lv.${ut} (${ut}/54)`,
        `Purchase ${ut} total upgrades across all rig systems.`,
        ut,
        (_s, agg) => agg.totalUpg
      );
    }

    const familySets = [
      { id: "iron", name: "Iron Rig Set", tier: 2, req: { drill: 1, fuel: 1, cargo: 1, engine: 1, hull: 1 } },
      { id: "bronze", name: "Bronze Rig Set", tier: 2, req: { drill: 2, fuel: 2, cargo: 2, engine: 2, hull: 2 } },
      { id: "titanium", name: "Titanium Rig Set", tier: 3, req: { drill: 3, fuel: 3, cargo: 3, engine: 3, hull: 3 } },
      { id: "diamond", name: "Diamond Rig Set", tier: 4, req: { drill: 5, fuel: 5, cargo: 4, engine: 4, hull: 4 } },
      { id: "quantum", name: "Quantum Rig Set", tier: 5, req: { drill: 7, fuel: 7, cargo: 5, engine: 5, hull: 5 } },
      { id: "planetary", name: "Planetary Endgame Set", tier: 6, req: { drill: 11, fuel: 11, cargo: 7, engine: 7, hull: 7 } },
    ];
    for (let i = 0; i < familySets.length; i++) {
      const fs = familySets[i];
      const keys = Object.keys(fs.req);
      add(
        `set_${fs.id}`,
        "upgrades",
        fs.tier,
        fs.name,
        `Equip ${fs.id[0].toUpperCase() + fs.id.slice(1)}-tier or higher Drill, Fuel Tank, Cargo Bay, Engine & Hull.`,
        keys.length,
        (s) => {
          const u = s.upgrades || {};
          let met = 0;
          for (let k = 0; k < keys.length; k++) {
            if ((u[keys[k]] || 0) >= fs.req[keys[k]]) met++;
          }
          return met;
        }
      );
    }

    // 8. Teleport Network = 25 (9 individual gates + 9 counts + 3 region sets + 4 warp uses)
    for (let i = 0; i < TELEPORT_GATES.length; i++) {
      const g = TELEPORT_GATES[i];
      const aTier = g.index === 5 ? 5 : g.tier >= 4 ? 4 : g.tier >= 2 ? 3 : 2;
      add(
        `tp_gate_${g.id}`,
        "teleports",
        aTier,
        `Gate Activated: ${g.name}`,
        `Discover and link ${g.name}.`,
        1,
        (_s, agg) => (agg.tpSet.has(g.id) ? 1 : 0)
      );
    }
    for (let c = 1; c <= 9; c++) {
      const aTier = c <= 2 ? 2 : c <= 4 ? 3 : c <= 7 ? 4 : c === 8 ? 5 : 6;
      add(
        `tp_count_${c}`,
        "teleports",
        aTier,
        `Warp Link ${c}/9`,
        `Discover ${c} underground Teleport Gate${c > 1 ? "s" : ""}.`,
        c,
        (_s, agg) => agg.tpCount
      );
    }
    add("tp_north_set", "teleports", 4, "North Sector Linked", "Activate all 4 North Hemisphere Gates (#1–#4).", 4, (_s, agg) => {
      let n = 0;
      for (let i = 1; i <= 4; i++) if (agg.tpSet.has(`tp_${i}`)) n++;
      return n;
    });
    add("tp_core_gate", "teleports", 5, "Core Beacon Linked", "Activate Core Gate #5 near 5,000m.", 1, (_s, agg) => (agg.tpSet.has("tp_5") ? 1 : 0));
    add("tp_south_set", "teleports", 5, "South Mirror Linked", "Activate all 4 South Hemisphere Gates (#6–#9).", 4, (_s, agg) => {
      let n = 0;
      for (let i = 6; i <= 9; i++) if (agg.tpSet.has(`tp_${i}`)) n++;
      return n;
    });
    [1, 5, 15, 50].forEach((wc, idx) => {
      add(
        `warps_${wc}`,
        "teleports",
        idx + 2,
        `Fast Traveler ×${wc}`,
        `Use the Teleport Network ${wc} time${wc > 1 ? "s" : ""}.`,
        wc,
        (s) => s.warpsCount || 0
      );
    });

    // 9. Aggregate Ore Counts = 30 (15 total mined + 15 total sold)
    const volTargets = [1, 5, 15, 30, 60, 100, 175, 300, 500, 800, 1200, 1800, 2500, 3500, 5000];
    for (let i = 0; i < volTargets.length; i++) {
      const vt = volTargets[i];
      const aTier = i < 3 ? 1 : i < 6 ? 2 : i < 9 ? 3 : i < 12 ? 4 : i < 14 ? 5 : 6;
      add(
        `vol_mined_${vt}`,
        "volume",
        aTier,
        `Prospector ${vt.toLocaleString()}`,
        `Extract ${vt.toLocaleString()} total mineral ores across all types.`,
        vt,
        (_s, agg) => agg.totalMined
      );
      add(
        `vol_sold_${vt}`,
        "volume",
        aTier,
        `Smelter Magnate ${vt.toLocaleString()}`,
        `Sell ${vt.toLocaleString()} total mineral ores at the Ore Smelter.`,
        vt,
        (_s, agg) => agg.totalSold
      );
    }

    // 10. Diversity, Missions, Core, Relics, Hazards, Consumables, Hauls & Mastery = 65
    const distinctTargets = [1, 2, 4, 6, 8, 10, 12, 15, 18, 20];
    for (let i = 0; i < distinctTargets.length; i++) {
      const dt = distinctTargets[i];
      const aTier = dt <= 2 ? 1 : dt <= 6 ? 2 : dt <= 10 ? 3 : dt <= 15 ? 4 : dt < 20 ? 5 : 6;
      add(
        `div_mined_${dt}`,
        "mastery",
        aTier,
        `Mineralogist ${dt}/20`,
        `Mine at least ${dt} different crystal/ore species.`,
        dt,
        (_s, agg) => agg.distinctMined
      );
      add(
        `div_sold_${dt}`,
        "mastery",
        aTier,
        `Catalog Dealer ${dt}/20`,
        `Sell at least ${dt} different crystal/ore species.`,
        dt,
        (_s, agg) => agg.distinctSold
      );
    }

    [1, 3, 5, 7, 9].forEach((mc, idx) => {
      add(
        `missions_${mc}`,
        "mastery",
        idx <= 1 ? idx + 1 : idx + 2,
        `HQ Contractor ${mc}/9`,
        `Complete ${mc} Mining HQ mission${mc > 1 ? "s" : ""}.`,
        mc,
        (s) => (Array.isArray(s.completedMissions) ? s.completedMissions.length : 0)
      );
    });

    [1, 3, 8, 15, 25].forEach((rc, idx) => {
      add(
        `relics_${rc}`,
        "mastery",
        Math.min(5, idx + 2),
        `Relic Hunter ×${rc}`,
        `Uncover ${rc} buried treasure relic${rc > 1 ? "s" : ""}.`,
        rc,
        (_s, agg) => agg.relicsFound
      );
    });
    add("relic_heart_earth", "mastery", 5, "Heart of the Earth Vault", "Claim the Heart of the Earth Relic below 4,400m.", 1, (s) => (s.foundHeartRelic ? 1 : 0));

    [1, 5, 15, 35, 75].forEach((bc, idx) => {
      add(
        `boulders_${bc}`,
        "mastery",
        Math.min(4, idx + 2),
        `Boulder Breaker ×${bc}`,
        `Shatter ${bc} hard rock boulder${bc > 1 ? "s" : ""}.`,
        bc,
        (s) => s.bouldersBroken || 0
      );
    });

    [1, 5, 15, 30].forEach((hc, idx) => {
      add(
        `hazards_${hc}`,
        "mastery",
        Math.min(4, idx + 2),
        `Hazard Survivor ×${hc}`,
        `Withstand ${hc} underground gas or magma pocket blast${hc > 1 ? "s" : ""}.`,
        hc,
        (s) => s.hazardsHit || 0
      );
    });

    [1000, 25000, 250000, 2500000, 25000000].forEach((hv, idx) => {
      add(
        `haul_${hv}`,
        "mastery",
        Math.min(5, idx + 2),
        `Single Haul $${fmtNum(hv)}`,
        `Sell a single cargo shipment worth at least $${hv.toLocaleString()}.`,
        hv,
        (s) => s.maxSaleValue || 0
      );
    });

    [5, 15, 30, 60, 100].forEach((cl, idx) => {
      add(
        `cargo_load_${cl}`,
        "mastery",
        idx < 2 ? 1 + idx : idx + 2,
        `Loaded Hold ${cl} Ores`,
        `Carry ${cl} ores simultaneously in your Cargo Bay.`,
        cl,
        (_s, agg) => agg.peakCargo
      );
    });

    [5, 15, 30, 60].forEach((cu, idx) => {
      add(
        `bestiary_blocks_${cu}`,
        "mastery",
        Math.min(4, idx + 1),
        `Block Archivist ×${cu}`,
        `Catalog ${cu} distinct block types in the Bestiary.`,
        cu,
        (s) => Object.keys(s.blocksBestiary || {}).length
      );
    });
    add("bestiary_100", "mastery", 5, "Universal Geologist", "Catalog 100 distinct block types across the Solar System.", 100, (s) => Object.keys(s.blocksBestiary || {}).length);
    add("bestiary_ores_10", "mastery", 2, "Ore Cataloger", "Discover 10 mineral types in the Bestiary.", 10, (s) => Object.keys(s.blocksBestiary || {}).filter((k) => k.startsWith("mineral:")).length);
    add("bestiary_ores_20", "mastery", 4, "Master Mineralogist", "Discover 20 mineral types in the Bestiary.", 20, (s) => Object.keys(s.blocksBestiary || {}).filter((k) => k.startsWith("mineral:")).length);
    add("bestiary_strata_all", "mastery", 4, "Earth Strata Complete", "Log all 11 Earth rock layers in the Bestiary.", 11, (s) => Object.keys(s.blocksBestiary || {}).filter((k) => k.startsWith("earth_stratum:")).length);
    add("bestiary_core_layers", "mastery", 5, "Core Specimen", "Log all 3 Earth Core layer blocks in the Bestiary.", 3, (s) => Object.keys(s.blocksBestiary || {}).filter((k) => k.startsWith("core:earth:")).length);

    add("core_yellow", "mastery", 5, "Solar Shell Breacher", "Break the outer yellow shell of the circular Planet Core.", 1, (_s, agg) => agg.coreYellow);
    add("core_orange", "mastery", 5, "Magma Ring Piercer", "Break the middle orange ring of the circular Planet Core.", 1, (_s, agg) => agg.coreOrange);
    add("core_heart", "mastery", 6, "Core Breaker Supreme", "Shatter the blazing red center of the circular Planet Core at 5,000m!", 1, (s) => (s.planetCoreBroken ? 1 : 0));
    add("beyond_core", "mastery", 5, "Through the Core", "Push past 5,250m beyond the Black Obsidian core wall.", 5250, (s) => s.maxDepthM || 0);
    add("south_singularity", "mastery", 5, "Antipode Singularity", "Reach 6,000m inside the mirrored Southern hemisphere.", 6000, (s) => s.maxDepthM || 0);
    add("antipode_surface", "mastery", 6, "Antipode Surface", "Reach the 10,000m reversed Antipode sky surface!", 10000, (s) => s.maxDepthM || 0);
    add("manual_save_first", "mastery", 1, "Logged Expedition", "Manually save your expedition into one of your 10 save slots.", 1, (s) => s.manualSavesCount || 0);
    add("diff_easy_clear", "mastery", 2, "Easy Campaign Complete", "Conquer The Sun's Core on Easy difficulty.", 1, (s) => (s.easyCompleted ? 1 : 0));
    add("diff_medium_clear", "mastery", 3, "Medium Campaign Complete", "Conquer The Sun's Core on Medium difficulty.", 1, (s) => (s.mediumCompleted ? 1 : 0));
    add("diff_hard_clear", "mastery", 4, "Hard Campaign Complete", "Conquer The Sun's Core on Hard difficulty.", 1, (s) => (s.hardCompleted ? 1 : 0));
    add("diff_extreme_clear", "mastery", 5, "Extreme Campaign Complete", "Conquer The Sun's Core on Extreme difficulty.", 1, (s) => (s.extremeCompleted ? 1 : 0));
    add("diff_canonical_clear", "mastery", 6, "Canonical Legend", "Conquer The Sun's Core on Canonical difficulty.", 1, (s) => (s.canonicalCompleted ? 1 : 0));

    if (list.length !== TOTAL_ACHIEVEMENTS) {
      throw new Error(`Expected ${TOTAL_ACHIEVEMENTS} achievements, got ${list.length}`);
    }
    return list;
  }

  const COOP_ACHIEVEMENTS = [
    { id: "coop_join", cat: "coop", tier: 1, name: "Crew Assembled", desc: "Enter an online Co-op Room (2–6 players).", target: 1, valFn: (s) => (s.isCoop ? 1 : 0) },
    { id: "coop_dig_100", cat: "coop", tier: 1, name: "Partner Excavators", desc: "Dig 100 blocks inside a Co-op world.", target: 100, valFn: (s) => (s.isCoop ? s.blocksDug || 0 : 0) },
    { id: "coop_dig_1000", cat: "coop", tier: 2, name: "Deep Duo", desc: "Dig 1,000 blocks inside a Co-op world.", target: 1000, valFn: (s) => (s.isCoop ? s.blocksDug || 0 : 0) },
    { id: "coop_dig_5000", cat: "coop", tier: 4, name: "Twin Tunnelers", desc: "Dig 5,000 blocks inside a Co-op world.", target: 5000, valFn: (s) => (s.isCoop ? s.blocksDug || 0 : 0) },
    { id: "coop_gift_1", cat: "coop", tier: 1, name: "Share the Haul", desc: "Send Cash to your Co-op partner.", target: 1, valFn: (s) => s.coopCashGifted || 0 },
    { id: "coop_gift_1m", cat: "coop", tier: 3, name: "Million-Dollar Partner", desc: "Send $1,000,000+ to your Co-op partner.", target: 1000000, valFn: (s) => s.coopCashGifted || 0 },
    { id: "coop_gift_1b", cat: "coop", tier: 5, name: "Cosmic Syndicate", desc: "Send $1,000,000,000+ to your Co-op partner.", target: 1000000000, valFn: (s) => s.coopCashGifted || 0 },
    { id: "coop_sync_save", cat: "coop", tier: 1, name: "Synchronized Log", desc: "Save a Co-op room for both players.", target: 1, valFn: (s) => s.coopSavesCount || 0 },
    { id: "coop_tp_share", cat: "coop", tier: 2, name: "Shared Relay", desc: "Link a Teleport Gate together in Co-op.", target: 1, valFn: (s) => (s.isCoop && Array.isArray(s.discoveredTeleports) ? s.discoveredTeleports.length : 0) },
    { id: "coop_earth_core", cat: "coop", tier: 4, name: "Twin Core Breakers", desc: "Shatter Earth's Core together in Co-op.", target: 1, valFn: (s) => (s.isCoop && s.planetCoreBroken ? 1 : 0) },
    { id: "coop_levitate_self", cat: "coop", tier: 3, name: "First To Float", desc: "Reach 10,000m levitation in Co-op.", target: 1, valFn: (s) => (s.isCoop && s.coopLevitated && (s.coopLevitated[s.coopSlot || 1]) ? 1 : 0) },
    { id: "coop_levitate_both", cat: "coop", tier: 5, name: "Dual Ascension", desc: "BOTH players complete 5-min levitation to unlock 2D Earth & Moon!", target: 2, valFn: (s) => (s.coopLevitated ? (s.coopLevitated[1] ? 1 : 0) + (s.coopLevitated[2] ? 1 : 0) : 0) },
    { id: "coop_moon_core", cat: "coop", tier: 4, name: "Lunar Partnership", desc: "Break The Moon's Core together in Co-op.", target: 1, valFn: (s) => (s.isCoop && Array.isArray(s.coredBodies) && s.coredBodies.includes("moon") ? 1 : 0) },
    { id: "coop_two_worlds", cat: "coop", tier: 3, name: "Worlds Apart", desc: "Explore two different planets/moons simultaneously with your partner.", target: 1, valFn: (s) => (s.coopTwoWorlds ? 1 : 0) },
    { id: "coop_ping", cat: "coop", tier: 1, name: "Vein Beacon", desc: "Send a location ping to your Co-op partner.", target: 1, valFn: (s) => s.coopPingsSent || 0 },
    { id: "coop_sun_core", cat: "coop", tier: 6, name: "Binary Stars", desc: "Conquer The Sun's Core together in Co-op.", target: 1, valFn: (s) => (s.isCoop && Array.isArray(s.coredBodies) && s.coredBodies.includes("sun") ? 1 : 0) },
  ];

  const ACHIEVEMENTS = buildAchievements();

  function decodeBits(hexStr) {
    const bytes = new Uint8Array(BITFIELD_BYTES);
    if (typeof hexStr !== "string" || hexStr.length === 0) return bytes;
    const len = Math.min(BITFIELD_BYTES, Math.floor(hexStr.length / 2));
    for (let i = 0; i < len; i++) {
      const v = parseInt(hexStr.slice(i * 2, i * 2 + 2), 16);
      if (!Number.isNaN(v)) bytes[i] = v;
    }
    return bytes;
  }

  function encodeBits(bytes) {
    let hex = "";
    for (let i = 0; i < bytes.length; i++) {
      hex += bytes[i].toString(16).padStart(2, "0");
    }
    return hex;
  }

  function isUnlocked(bytes, idx) {
    return (bytes[idx >> 3] & (1 << (idx & 7))) !== 0;
  }

  function setUnlocked(bytes, idx) {
    bytes[idx >> 3] |= 1 << (idx & 7);
  }

  function countUnlocked(bytes) {
    let total = 0;
    for (let i = 0; i < bytes.length; i++) {
      let b = bytes[i];
      while (b) {
        b &= b - 1;
        total++;
      }
    }
    return total;
  }

  function computeAggregates(s) {
    let totalMined = 0;
    let distinctMined = 0;
    const mm = s.mineralsMined || {};
    for (const k in mm) {
      const v = mm[k] || 0;
      if (v > 0) {
        totalMined += v;
        distinctMined++;
      }
    }

    let totalSold = 0;
    let distinctSold = 0;
    const ms = s.mineralsSold || {};
    for (const k in ms) {
      const v = ms[k] || 0;
      if (v > 0) {
        totalSold += v;
        distinctSold++;
      }
    }

    const u = s.upgrades || {};
    let totalUpg = 0;
    for (const k in u) {
      totalUpg += u[k] || 0;
    }

    const tpList = Array.isArray(s.discoveredTeleports) ? s.discoveredTeleports : [];
    const tpSet = new Set(tpList);

    return {
      totalMined,
      distinctMined,
      totalSold,
      distinctSold,
      totalUpg,
      tpSet,
      tpCount: tpSet.size,
      peakCash: Math.max(s.maxCashHeld || 0, s.money || 0),
      peakCargo: Math.max(s.maxCargoHeld || 0, Array.isArray(s.cargo) ? s.cargo.length : 0),
      relicsFound: Math.max(s.relicsFound || 0, s.foundHeartRelic ? 1 : 0),
      coreYellow: Math.max(s.coreYellowBroken || 0, s.planetCoreBroken ? 1 : 0),
      coreOrange: Math.max(s.coreOrangeBroken || 0, s.planetCoreBroken ? 1 : 0),
    };
  }

  function evaluateAll(state, bytes) {
    const agg = computeAggregates(state);
    const newlyUnlocked = [];
    for (let i = 0; i < ACHIEVEMENTS.length; i++) {
      if (isUnlocked(bytes, i)) continue;
      const ach = ACHIEVEMENTS[i];
      if (ach.valFn(state, agg) >= ach.target) {
        setUnlocked(bytes, i);
        newlyUnlocked.push(ach);
      }
    }
    // Evaluate Earth 1000 achievements + Space achievements + Co-op achievements
    const Space = window.MinerApp.Space;
    if (Space && typeof Space.evaluateSpaceAchievements === "function") {
      const spNew = Space.evaluateSpaceAchievements(state);
      for (let i = 0; i < spNew.length; i++) newlyUnlocked.push(spNew[i]);
    }
    if (state && state.isCoop) {
      if (!Array.isArray(state.unlockedCoopAch)) state.unlockedCoopAch = [];
      const coopSet = new Set(state.unlockedCoopAch);
      for (let i = 0; i < COOP_ACHIEVEMENTS.length; i++) {
        const ca = COOP_ACHIEVEMENTS[i];
        if (coopSet.has(ca.id)) continue;
        if (ca.valFn(state, agg) >= ca.target) {
          coopSet.add(ca.id);
          state.unlockedCoopAch.push(ca.id);
          newlyUnlocked.push(ca);
        }
      }
    }
    return newlyUnlocked;
  }

  function getCombinedCounts(state, bytes) {
    const earthUnlocked = countUnlocked(bytes);
    const Space = window.MinerApp.Space;
    const hasSpace = !!(state && state.spaceUnlocked && Space && typeof Space.getVisibleSpaceAchievements === "function");
    let spDone = 0;
    let spTotal = 0;
    if (hasSpace) {
      const vis = Space.getVisibleSpaceAchievements(state);
      const unlockedSet = new Set(state.unlockedSpaceAch || []);
      spTotal = vis.length;
      for (let i = 0; i < vis.length; i++) {
        if (unlockedSet.has(vis[i].id)) spDone++;
      }
    }
    const coopDone = state && Array.isArray(state.unlockedCoopAch) ? state.unlockedCoopAch.length : 0;
    const showCoop = !!(state && (state.isCoop || coopDone > 0));
    const coopTotal = showCoop ? COOP_ACHIEVEMENTS.length : 0;
    return {
      unlocked: earthUnlocked + spDone + coopDone,
      total: TOTAL_ACHIEVEMENTS + spTotal + coopTotal,
      spaceUnlocked: spDone,
      spaceTotal: spTotal,
      coopUnlocked: coopDone,
      coopTotal,
    };
  }

  function getProgress(state, idx, aggCached) {
    const ach = ACHIEVEMENTS[idx];
    if (!ach) return { cur: 0, target: 1 };
    const agg = aggCached || computeAggregates(state);
    return {
      cur: Math.min(ach.target, Math.max(0, ach.valFn(state, agg))),
      target: ach.target,
    };
  }

  window.MinerApp = window.MinerApp || {};
  window.MinerApp.Achievements = {
    TOTAL_ACHIEVEMENTS,
    BITFIELD_BYTES,
    ACH_TIERS,
    ACH_CATEGORIES,
    ACHIEVEMENTS,
    COOP_ACHIEVEMENTS,
    decodeBits,
    encodeBits,
    isUnlocked,
    setUnlocked,
    countUnlocked,
    computeAggregates,
    evaluateAll,
    getCombinedCounts,
    getProgress,
  };
})();
