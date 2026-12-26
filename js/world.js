(function () {
  "use strict";

  const C = window.MinerApp.Config;
  const { TILE, TILE_SIZE, GRID_COLS, GRID_ROWS, CORE_CENTER, EARTH_CORE_RADIUS, STRATA, MINERALS, SURFACE_BUILDINGS, TELEPORT_GATES, getEffectiveRow, getEarthCellEffectiveRow, getStratumIndexForEarthCell, getStratumIndexForEffRow, getStratumIndexForRow, getStratumForRow, getMineralByIndex } = C;
  const ATLAS_STRIDE = 20;
  const ATLAS_PAD = 2;
  const MINERAL_BALANCE_VERSION = 2;
  const TELEPORT_SPREAD_VERSION = 2;
  const BAND_4500_VERSION = 1;

  function normalizeSub(type, sub) {
    if (type === TILE.MINERAL || type === TILE.RELIC || type === TILE.TELEPORT || type === TILE.CORE) {
      return sub;
    }
    return 0;
  }

  function makeRng(seed) {
    let s = (seed >>> 0) || 1337421;
    return function rand() {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function isConcretePadCol(col, buildingOffset = 0) {
    const localCol = col - buildingOffset;
    for (let i = 0; i < SURFACE_BUILDINGS.length; i++) {
      const b = SURFACE_BUILDINGS[i];
      if (localCol >= b.colStart && localCol <= b.colEnd) return true;
    }
    return false;
  }

  class World {
    constructor() {
      this.cols = GRID_COLS;
      this.rows = GRID_ROWS;
      this.centerCol = Math.floor((this.cols - 1) / 2);
      this.buildingOffset = this.centerCol - 20;
      this.total = this.cols * this.rows;
      this.seed = 20261219;
      this.tileType = new Uint8Array(this.total);
      this.tileSub = new Uint8Array(this.total);
      this.explored = new Uint8Array(Math.ceil(this.total / 8));
      this.maxExploredRow = 0;
      this.atlas = null;
      this.teleports = [];
      this.mineralBalanceVersion = MINERAL_BALANCE_VERSION;
      this.teleportSpreadVersion = TELEPORT_SPREAD_VERSION;
      this.band4500Version = BAND_4500_VERSION;
      this.oreFreqMult = 1.0;
      this.initialLayerOreCounts = null;
      this.version = 1;
      this.dirty = true;
      this._cachedWorldJson = null;
    }

    resizeCols(cols) {
      const cleanCols = Math.max(GRID_COLS, Math.min(168, Math.floor(Number(cols) || GRID_COLS)));
      if (cleanCols === this.cols && this.tileType.length === cleanCols * this.rows) return;
      this.cols = cleanCols;
      this.centerCol = Math.floor((this.cols - 1) / 2);
      this.buildingOffset = this.centerCol - 20;
      this.total = this.cols * this.rows;
      this.tileType = new Uint8Array(this.total);
      this.tileSub = new Uint8Array(this.total);
      this.explored = new Uint8Array(Math.ceil(this.total / 8));
      this.maxExploredRow = 0;
    }

    computeLayerOreCounts() {
      const counts = {};
      for (let r = 1; r < this.rows - 1; r++) {
        const rowOff = r * this.cols;
        for (let c = 1; c < this.cols - 1; c++) {
          const i = rowOff + c;
          if (this.tileType[i] !== TILE.MINERAL) continue;
          const mIdx = this.tileSub[i];
          const sIdx = getStratumIndexForEffRow(getEarthCellEffectiveRow(c, r, this.cols, this.centerCol));
          const key = `${sIdx}:${mIdx}`;
          counts[key] = (counts[key] || 0) + 1;
        }
      }
      return counts;
    }

    idx(c, r) {
      return r * this.cols + c;
    }

    inBounds(c, r) {
      return c >= 0 && c < this.cols && r >= 0 && r < this.rows;
    }

    getType(c, r) {
      if (r < 0) return TILE.EMPTY;
      if (c < 0 || c >= this.cols || r >= this.rows) return TILE.BEDROCK;
      return this.tileType[r * this.cols + c];
    }

    getSub(c, r) {
      if (!this.inBounds(c, r)) return 0;
      return this.tileSub[r * this.cols + c];
    }

    setCell(c, r, type, sub = 0) {
      if (!this.inBounds(c, r)) return;
      const i = r * this.cols + c;
      const cleanSub = normalizeSub(type, sub);
      if (this.tileType[i] === type && this.tileSub[i] === cleanSub) return;
      this.tileType[i] = type;
      this.tileSub[i] = cleanSub;
      this.dirty = true;
      this.version++;
      this._cachedWorldJson = null;
    }

    isSolid(c, r) {
      const t = this.getType(c, r);
      return t !== TILE.EMPTY;
    }

    clearExplored() {
      this.explored.fill(0);
      this.maxExploredRow = 0;
    }

    isExplored(c, r) {
      if (r < 0) return true;
      if (c < 0 || c >= this.cols || r >= this.rows) return false;
      const i = r * this.cols + c;
      return (this.explored[i >> 3] & (1 << (i & 7))) !== 0;
    }

    markExploredRect(c0, c1, r0, r1) {
      const sc = Math.max(0, Math.floor(c0));
      const ec = Math.min(this.cols - 1, Math.floor(c1));
      const sr = Math.max(0, Math.floor(r0));
      const er = Math.min(this.rows - 1, Math.floor(r1));
      if (sc > ec || sr > er) return false;
      let changed = false;
      for (let r = sr; r <= er; r++) {
        const rowBase = r * this.cols;
        for (let c = sc; c <= ec; c++) {
          const i = rowBase + c;
          const bIdx = i >> 3;
          const mask = 1 << (i & 7);
          if ((this.explored[bIdx] & mask) === 0) {
            this.explored[bIdx] |= mask;
            changed = true;
          }
        }
      }
      if (changed) {
        if (er > this.maxExploredRow) this.maxExploredRow = er;
        this.dirty = true;
        this.version++;
        this._cachedWorldJson = null;
      }
      return changed;
    }

    recomputeMaxExploredRow() {
      for (let r = this.rows - 1; r >= 0; r--) {
        const rowBase = r * this.cols;
        for (let c = 0; c < this.cols; c++) {
          const i = rowBase + c;
          if ((this.explored[i >> 3] & (1 << (i & 7))) !== 0) {
            this.maxExploredRow = r;
            return r;
          }
        }
      }
      this.maxExploredRow = 0;
      return 0;
    }

    encodeExploredB64() {
      let lastNonZero = -1;
      for (let i = this.explored.length - 1; i >= 0; i--) {
        if (this.explored[i] !== 0) {
          lastNonZero = i;
          break;
        }
      }
      if (lastNonZero < 0) return "";
      let bin = "";
      const len = lastNonZero + 1;
      for (let i = 0; i < len; i += 4096) {
        const slice = this.explored.subarray(i, Math.min(len, i + 4096));
        bin += String.fromCharCode.apply(null, slice);
      }
      return btoa(bin);
    }

    decodeExploredB64(b64) {
      this.clearExplored();
      if (typeof b64 !== "string" || !b64) return;
      try {
        const bin = atob(b64);
        const len = Math.min(this.explored.length, bin.length);
        for (let i = 0; i < len; i++) {
          this.explored[i] = bin.charCodeAt(i) & 255;
        }
      } catch {
        this.clearExplored();
      }
      this.recomputeMaxExploredRow();
    }

    seedExploredFromTunnels(discoveredIds = [], playerCol = 20, playerRow = -1, halfCols = 12, halfRows = 8) {
      this.clearExplored();
      const seen = new Uint8Array(this.total);
      const queue = new Int32Array(this.total);
      let head = 0;
      let tail = 0;

      const push = (c, r) => {
        if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return;
        const idx = r * this.cols + c;
        if (seen[idx]) return;
        seen[idx] = 1;
        queue[tail++] = idx;
      };

      for (let c = 1; c < this.cols - 1; c++) {
        if (this.getType(c, 0) === TILE.EMPTY) push(c, 0);
      }
      if (Array.isArray(discoveredIds)) {
        for (let i = 0; i < discoveredIds.length; i++) {
          const gate = this.getTeleportById(discoveredIds[i]);
          if (gate) push(gate.col, gate.row);
        }
      }
      if (playerRow >= 0 && playerRow < this.rows) {
        push(Math.max(1, Math.min(this.cols - 2, Math.floor(playerCol))), Math.floor(playerRow));
      }

      const visitedAny = tail > 0;
      while (head < tail) {
        const idx = queue[head++];
        const r = Math.floor(idx / this.cols);
        const c = idx - r * this.cols;
        this.markExploredRect(c - halfCols, c + halfCols, r - halfRows, r + halfRows);

        const tryNeighbor = (nc, nr) => {
          if (nc < 0 || nc >= this.cols || nr < 0 || nr >= this.rows) return;
          if (nr === this.rows - 1 && r !== this.rows - 2) return;
          const t = this.tileType[nr * this.cols + nc];
          if (t === TILE.EMPTY || t === TILE.TELEPORT) {
            push(nc, nr);
          }
        };
        tryNeighbor(c - 1, r);
        tryNeighbor(c + 1, r);
        tryNeighbor(c, r - 1);
        tryNeighbor(c, r + 1);
      }

      if (visitedAny || playerRow <= 0) {
        const cStart = visitedAny ? 0 : Math.max(0, Math.floor(playerCol) - halfCols);
        const cEnd = visitedAny ? this.cols - 1 : Math.min(this.cols - 1, Math.floor(playerCol) + halfCols);
        this.markExploredRect(cStart, cEnd, 0, halfRows);
      }
    }

    generate(seed = Date.now(), oreFreqMult = 1.0, cols = GRID_COLS, maxPlayers = 1) {
      this.resizeCols(cols);
      this.seed = (seed >>> 0) || 48271;
      this.oreFreqMult = Math.max(0.5, Number(oreFreqMult) || 1.0);
      this.clearExplored();
      this.dirty = true;
      this.version++;
      this._cachedWorldJson = null;
      const rand = makeRng(this.seed);
      const bo = this.buildingOffset;
      const cCenter = this.centerCol;

      // 1. Fill base mirrored dirt, upper surface pads & inverted 10,000m bottom open sky row
      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          const i = r * this.cols + c;
          if (c === 0 || c === this.cols - 1) {
            this.tileType[i] = TILE.BEDROCK;
            this.tileSub[i] = 0;
          } else if (r === this.rows - 1) {
            this.tileType[i] = TILE.EMPTY;
            this.tileSub[i] = 0;
          } else if (r === 0 && isConcretePadCol(c, bo)) {
            this.tileType[i] = TILE.CONCRETE;
            this.tileSub[i] = 0;
          } else {
            this.tileType[i] = TILE.DIRT;
            this.tileSub[i] = 0;
          }
        }
      }

      // 2. Carve small natural caverns at deeper depths (skip surfaces and Black Obsidian / Core shell)
      const cavernCount = Math.round(240 * (this.cols / GRID_COLS));
      for (let k = 0; k < cavernCount; k++) {
        const cr = 16 + Math.floor(rand() * (this.rows - 34));
        const cc = 3 + Math.floor(rand() * (this.cols - 6));
        const w = 2 + Math.floor(rand() * 3);
        const h = 1 + Math.floor(rand() * 2);
        for (let dr = 0; dr < h; dr++) {
          for (let dc = 0; dc < w; dc++) {
            const c = cc + dc;
            const r = cr + dr;
            if (c > 1 && c < this.cols - 2 && r > 12 && r < this.rows - 14 && getEarthCellEffectiveRow(c, r, this.cols, cCenter) < 930) {
              this.setCell(c, r, TILE.EMPTY, 0);
            }
          }
        }
      }

      // 3. Place Minerals: scarcer overall, gently increasing with core depth across both halves
      this.populateMinerals(rand);
      this.mineralBalanceVersion = MINERAL_BALANCE_VERSION;
      this.band4500Version = BAND_4500_VERSION;

      // 4. Deterministic starter Coal under spawn (Lv.0 mineable) & visible Lv.1-locked Bronze beside it
      this.setCell(cCenter, 0, TILE.DIRT, 0); // Always diggable dirt entry
      const starterSpots = [
        [0, 1, 1], [-1, 2, 1], [0, 3, 1], [-1, 4, 1],
        [1, 1, 2], [2, 3, 2], [0, 5, 2],
      ];
      for (const [dc, sr, sm] of starterSpots) {
        this.setCell(cCenter + dc, sr, TILE.MINERAL, sm);
      }

      // 5. Place Boulders, Gas Pockets & Lava Pockets (mirrored, excluding 4,650m..5,000m & mirrored south zone)
      this.populateHazards(rand);

      // 6. Scatter Buried Relics + Guarantee Heart of the Earth Vault at rows 882..885 (~4,420m)
      // Item #9: Place as many Heart of the Earth chests as maxPlayers (1..6)!
      const relicCount = Math.round(55 * (this.cols / GRID_COLS));
      for (let k = 0; k < relicCount; k++) {
        const rr = 22 + Math.floor(rand() * (this.rows - 45));
        const rc = 2 + Math.floor(rand() * (this.cols - 4));
        const effR = getEarthCellEffectiveRow(rc, rr, this.cols, cCenter);
        if (effR >= 930) continue;
        if (this.getType(rc, rr) !== TILE.DIRT) continue;
        const rTier = effR < 180 ? 1 : effR < 460 ? 2 : 3;
        this.setCell(rc, rr, TILE.RELIC, rTier);
      }
      const heartCount = Math.max(1, Math.min(6, Math.floor(Number(maxPlayers) || 1)));
      const vHalf = Math.max(4, heartCount + 2);
      const vLeft = Math.max(2, cCenter - vHalf);
      const vRight = Math.min(this.cols - 3, cCenter + vHalf);
      for (let rr = 882; rr <= 885; rr++) {
        for (let cc = vLeft; cc <= vRight; cc++) {
          this.setCell(cc, rr, rr === 885 ? TILE.MINERAL : TILE.EMPTY, rr === 885 ? (cc % 2 === 0 ? 20 : 19) : 0);
        }
      }
      const startHeartC = Math.max(vLeft + 1, cCenter - Math.floor((heartCount - 1) / 2));
      for (let hi = 0; hi < heartCount; hi++) {
        this.setCell(startHeartC + hi, 884, TILE.RELIC, 4); // Heart of the Earth chest!
      }
      if (startHeartC - 1 >= vLeft) this.setCell(startHeartC - 1, 884, TILE.MINERAL, 19);
      if (startHeartC + heartCount <= vRight) this.setCell(startHeartC + heartCount, 884, TILE.MINERAL, 20);

      // 7. Place the 25-block diameter circular Planet Core at exact center (centerCol, row 999 = 5,000m)
      this.ensurePlanetCore(false, false);

      // 8. Place 9 symmetric full-width +-200m Teleport Gates (North 1-4, Core 5, South 6-9)
      this.teleports = [];
      this.teleportSpreadVersion = TELEPORT_SPREAD_VERSION;
      this.ensureTeleports(this.seed, [], false);

      // 9. Place permanent South Antipode Surface Teleport Pad
      this.setCell(18 + bo, this.rows - 1, TILE.TELEPORT, 99);

      // 10. Record initial baseline ore counts per layer for slow Co-op Easy/Medium regen
      this.initialLayerOreCounts = this.computeLayerOreCounts();
    }

    ensurePlanetCore(preserveExisting = true, coreAlreadyBroken = false) {
      if (coreAlreadyBroken) return false;
      const cc = this.centerCol;
      const cr = CORE_CENTER.row;
      const coreR = EARTH_CORE_RADIUS || 12;
      if (preserveExisting) {
        for (let r = cr - coreR; r <= cr + coreR; r++) {
          for (let c = cc - coreR; c <= cc + coreR; c++) {
            if (this.getType(c, r) === TILE.CORE) return false;
          }
        }
      }
      for (let r = cr - coreR; r <= cr + coreR; r++) {
        for (let c = cc - coreR; c <= cc + coreR; c++) {
          const dc = c - cc;
          const dr = r - cr;
          const d = Math.hypot(dc, dr);
          if (d > coreR + 0.25) continue;
          let tier = 1;
          if (dc === 0 && dr === 0) tier = 3; // Strictly 1 single blazing red center block!
          else if (d <= coreR * 0.5 + 0.1) tier = 2;
          this.setCell(c, r, TILE.CORE, tier);
        }
      }
      return true;
    }

    populateHazards(rand, rMin = 34, rMax = this.rows - 3) {
      const startR = Math.max(34, rMin);
      const endR = Math.min(this.rows - 3, rMax);
      for (let r = startR; r <= endR; r++) {
        for (let c = 1; c < this.cols - 1; c++) {
          const effR = getEarthCellEffectiveRow(c, r, this.cols, this.centerCol);
          if (effR < 34 || effR >= 930) continue;
          if (this.getType(c, r) !== TILE.DIRT) continue;
          const p = rand();
          const boulderChance = Math.min(0.085, 0.02 + ((effR - 34) / 950) * 0.08);
          if (p < boulderChance) {
            this.setCell(c, r, TILE.BOULDER, 0);
          } else if (effR >= 105 && p < boulderChance + 0.018) {
            this.setCell(c, r, TILE.GAS, 0);
          } else if (effR >= 195 && p < boulderChance + 0.036) {
            this.setCell(c, r, TILE.LAVA, 0);
          }
        }
      }
    }

    populateMinerals(rand, rMin = 1, rMax = this.rows - 2) {
      const startR = Math.max(1, rMin);
      const endR = Math.min(this.rows - 2, rMax);
      for (let r = startR; r <= endR; r++) {
        const baseEffR = getEffectiveRow(r);
        if (baseEffR >= 930) {
          // Near core: still check per-cell radial distance so corners outside the R=69.3 buffer get ores!
          for (let c = 1; c < this.cols - 1; c++) {
            const effR = getEarthCellEffectiveRow(c, r, this.cols, this.centerCol);
            if (effR >= 930) continue;
            if (this.getType(c, r) !== TILE.DIRT) continue;
            const depthFrac = Math.max(0, Math.min(1, effR / 929));
            const targetTileFreq = Math.min(0.85, (0.026 + depthFrac * 0.032) * (this.oreFreqMult || 1.0));
            if (rand() >= targetTileFreq) continue;
            const pool = [];
            let totalW = 0;
            for (let m = 0; m < MINERALS.length; m++) {
              const min = MINERALS[m];
              if (effR >= min.minRow && effR <= min.maxRow) {
                const span = Math.max(1, min.maxRow - min.minRow);
                const centerBias = 1.0 - Math.abs((effR - (min.minRow + span * 0.45)) / (span * 0.65)) * 0.45;
                const w = Math.max(1, min.weight * Math.max(0.4, centerBias));
                pool.push({ min, w });
                totalW += w;
              }
            }
            if (totalW <= 0) continue;
            let pick = rand() * totalW;
            let chosen = pool[0].min;
            for (let p = 0; p < pool.length; p++) {
              pick -= pool[p].w;
              if (pick <= 0) {
                chosen = pool[p].min;
                break;
              }
            }
            this.setCell(c, r, TILE.MINERAL, chosen.index);
          }
          continue;
        }
        const depthFrac = Math.max(0, Math.min(1, baseEffR / 929));
        const targetTileFreq = Math.min(0.85, (0.026 + depthFrac * 0.032) * (this.oreFreqMult || 1.0));

        const pool = [];
        let totalW = 0;
        for (let m = 0; m < MINERALS.length; m++) {
          const min = MINERALS[m];
          if (baseEffR >= min.minRow && baseEffR <= min.maxRow) {
            const span = Math.max(1, min.maxRow - min.minRow);
            const centerBias = 1.0 - Math.abs((baseEffR - (min.minRow + span * 0.45)) / (span * 0.65)) * 0.45;
            const w = Math.max(1, min.weight * Math.max(0.4, centerBias));
            pool.push({ min, w });
            totalW += w;
          }
        }
        if (totalW <= 0) continue;

        for (let c = 1; c < this.cols - 1; c++) {
          if (getEarthCellEffectiveRow(c, r, this.cols, this.centerCol) >= 930) continue;
          if (this.getType(c, r) !== TILE.DIRT) continue;
          if (rand() >= targetTileFreq) continue;

          let pick = rand() * totalW;
          let chosen = pool[0].min;
          for (let p = 0; p < pool.length; p++) {
            pick -= pool[p].w;
            if (pick <= 0) {
              chosen = pool[p].min;
              break;
            }
          }
          this.setCell(c, r, TILE.MINERAL, chosen.index);
        }
      }
    }

    populateBand4500To4650PreserveCleared(seed = this.seed) {
      const bands = [
        [900, 929, 0x3b4d2a19],   // North 4,500m - 4,650m
        [1069, 1098, 0x7c8e9f01], // Mirrored South 5,350m - 5,500m
      ];
      let updated = false;
      for (const [rStart, rEnd, salt] of bands) {
        let mineralCount = 0;
        for (let r = rStart; r <= rEnd; r++) {
          for (let c = 1; c < this.cols - 1; c++) {
            if (this.getType(c, r) === TILE.MINERAL) mineralCount++;
          }
        }
        if (mineralCount >= 10) continue;

        const rand = makeRng((seed ^ salt) >>> 0);

        // Carve ~4 small natural pockets ONLY in unmined dirt cells
        for (let k = 0; k < 4; k++) {
          const cr = rStart + 1 + Math.floor(rand() * Math.max(1, rEnd - rStart - 2));
          const cc = 3 + Math.floor(rand() * (this.cols - 7));
          const w = 2 + Math.floor(rand() * 2);
          const h = 1 + Math.floor(rand() * 2);
          let allDirt = true;
          for (let dr = 0; dr < h && allDirt; dr++) {
            for (let dc = 0; dc < w; dc++) {
              const c = cc + dc;
              const r = cr + dr;
              if (c <= 1 || c >= this.cols - 2 || r < rStart || r > rEnd || this.getType(c, r) !== TILE.DIRT) {
                allDirt = false;
                break;
              }
            }
          }
          if (!allDirt) continue;
          for (let dr = 0; dr < h; dr++) {
            for (let dc = 0; dc < w; dc++) {
              this.setCell(cc + dc, cr + dr, TILE.EMPTY, 0);
            }
          }
        }

        this.populateMinerals(rand, rStart, rEnd);
        this.populateHazards(rand, rStart, rEnd);

        if (rand() < 0.85) {
          const rc = 2 + Math.floor(rand() * (this.cols - 4));
          const rr = rStart + Math.floor(rand() * (rEnd - rStart + 1));
          if (this.getType(rc, rr) === TILE.DIRT) {
            this.setCell(rc, rr, TILE.RELIC, 3);
          }
        }
        updated = true;
      }

      this.band4500Version = BAND_4500_VERSION;
      if (updated) {
        this.dirty = true;
        this.version++;
        this._cachedWorldJson = null;
      }
    }

    rebalanceMineralsPreserveCleared(seed = this.seed) {
      for (let r = 1; r < this.rows - 1; r++) {
        for (let c = 1; c < this.cols - 1; c++) {
          if (this.getType(c, r) === TILE.MINERAL) {
            if (r >= 884 && r <= 885 && c >= 17 && c <= 24) continue;
            this.setCell(c, r, TILE.DIRT, 0);
          }
        }
      }

      const rand = makeRng((seed ^ 0x517cc1b7) >>> 0);
      this.populateMinerals(rand);

      const starterSpots = [
        [20, 1, 1], [19, 2, 1], [20, 3, 1], [19, 4, 1],
        [21, 1, 2], [22, 3, 2], [20, 5, 2],
      ];
      for (const [sc, sr, sm] of starterSpots) {
        if (this.getType(sc, sr) === TILE.DIRT) {
          this.setCell(sc, sr, TILE.MINERAL, sm);
        }
      }

      this.mineralBalanceVersion = MINERAL_BALANCE_VERSION;
      this.dirty = true;
      this.version++;
      this._cachedWorldJson = null;
    }

    ensureDeepMinerals(seed = this.seed) {
      for (let r = 320; r < this.rows - 1; r++) {
        for (let c = 1; c < this.cols - 1; c++) {
          if (getEarthCellEffectiveRow(c, r, this.cols, this.centerCol) >= 930) continue;
          if (this.getType(c, r) === TILE.MINERAL && this.getSub(c, r) >= 13) {
            return false;
          }
        }
      }

      const rand = makeRng((seed ^ 0x9e3779b9) >>> 0);
      const deepMinerals = MINERALS.filter((m) => m.index >= 13);
      if (deepMinerals.length === 0) return false;

      for (let r = 320; r < this.rows - 1; r++) {
        const density = 0.065 + Math.min(0.08, ((r - 320) / Math.max(1, this.rows - 320)) * 0.075);
        for (let c = 1; c < this.cols - 1; c++) {
          if (getEarthCellEffectiveRow(c, r, this.cols, this.centerCol) >= 930) continue;
          const curT = this.getType(c, r);
          if (curT !== TILE.DIRT && !(curT === TILE.MINERAL && this.getSub(c, r) <= 12)) continue;
          if (rand() > density * 0.52) continue;

          const pool = [];
          let totalW = 0;
          for (let m = 0; m < deepMinerals.length; m++) {
            const min = deepMinerals[m];
            if (r >= min.minRow && r <= min.maxRow) {
              const span = Math.max(1, min.maxRow - min.minRow);
              const centerBias = 1.0 - Math.abs((r - (min.minRow + span * 0.45)) / (span * 0.65)) * 0.45;
              const w = Math.max(1, min.weight * Math.max(0.4, centerBias));
              pool.push({ min, w });
              totalW += w;
            }
          }
          if (totalW <= 0) continue;

          let pick = rand() * totalW;
          let chosen = pool[0].min;
          for (let p = 0; p < pool.length; p++) {
            pick -= pool[p].w;
            if (pick <= 0) {
              chosen = pool[p].min;
              break;
            }
          }

          const count = 1 + Math.floor(rand() * chosen.veinSize);
          let vx = c;
          let vy = r;
          for (let step = 0; step < count; step++) {
            if (vx > 0 && vx < this.cols - 1 && vy >= 320 && vy < this.rows - 1) {
              const vt = this.getType(vx, vy);
              if (vt === TILE.DIRT || (vt === TILE.MINERAL && this.getSub(vx, vy) <= 12)) {
                this.setCell(vx, vy, TILE.MINERAL, chosen.index);
              }
            }
            const dir = Math.floor(rand() * 4);
            if (dir === 0) vx++;
            else if (dir === 1) vx--;
            else if (dir === 2) vy++;
            else vy--;
          }
        }
      }
      return true;
    }

    ensureTeleports(seed = this.seed, discoveredIds = [], rerollUndiscovered = false) {
      const gatesByIdx = new Map();
      for (let i = 0; i < TELEPORT_GATES.length; i++) {
        gatesByIdx.set(TELEPORT_GATES[i].index, TELEPORT_GATES[i]);
      }
      const discoveredSet = new Set(Array.isArray(discoveredIds) ? discoveredIds : []);

      const placed = new Map();
      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          if (this.getType(c, r) === TILE.TELEPORT) {
            const sub = this.getSub(c, r);
            const g = gatesByIdx.get(sub);
            if (!g) continue;
            if (rerollUndiscovered && !discoveredSet.has(g.id)) {
              // Remove old tight-band undiscovered gate so it respawns across +-200m & full width
              this.setCell(c, r, TILE.DIRT, 0);
            } else if (!placed.has(sub)) {
              placed.set(sub, { ...g, col: c, row: r });
            }
          }
        }
      }

      // First place primary North gates (1..4) and Core gate (5) randomly across +-200m & full width
      for (let i = 0; i < TELEPORT_GATES.length; i++) {
        const g = TELEPORT_GATES[i];
        if (g.mirrorOf !== null || placed.has(g.index)) continue;

        const rand = makeRng((seed ^ Math.imul(g.index, 2654435761) ^ 0xa5a55a5a) >>> 0);
        let col = 2 + Math.floor(rand() * (this.cols - 4));
        let row = g.baseRow - g.rangeRows + Math.floor(rand() * (g.rangeRows * 2 + 1));

        // Keep Core Gate #5 outside the 25-block circular Planet Core itself
        const coreR = EARTH_CORE_RADIUS || 12;
        for (let tries = 0; tries < 24; tries++) {
          const inCore = Math.hypot(col - this.centerCol, row - CORE_CENTER.row) <= coreR + 2.5;
          const inVault = col >= this.centerCol - 9 && col <= this.centerCol + 9 && row >= 882 && row <= 885;
          const isSpecial = this.getType(col, row) === TILE.RELIC || this.getType(col, row) === TILE.CORE;
          if (!inCore && !inVault && !isSpecial) break;
          col = 2 + Math.floor(rand() * (this.cols - 4));
          row = g.baseRow - g.rangeRows + Math.floor(rand() * (g.rangeRows * 2 + 1));
        }
        if (Math.hypot(col - this.centerCol, row - CORE_CENTER.row) <= coreR + 2.5) {
          row = CORE_CENTER.row - coreR - 3;
          col = this.centerCol;
        }

        row = Math.max(1, Math.min(this.rows - 2, row));
        this.setCell(col, row, TILE.TELEPORT, g.index);
        placed.set(g.index, { ...g, col, row });
      }

      // Place symmetric South mirror gates (6..9) mirroring North twins (4..1) across row 999
      for (let i = 0; i < TELEPORT_GATES.length; i++) {
        const g = TELEPORT_GATES[i];
        if (g.mirrorOf === null || placed.has(g.index)) continue;
        const twin = placed.get(g.mirrorOf);
        const col = twin ? twin.col : 2 + Math.floor(this.cols / 2);
        const row = twin ? Math.max(1, Math.min(this.rows - 2, 1998 - twin.row)) : g.baseRow;
        this.setCell(col, row, TILE.TELEPORT, g.index);
        placed.set(g.index, { ...g, col, row });
      }

      this.teleports = Array.from(placed.values()).sort((a, b) => a.index - b.index);
      return this.teleports;
    }

    getTeleportBySub(sub) {
      for (let i = 0; i < this.teleports.length; i++) {
        if (this.teleports[i].index === sub) return this.teleports[i];
      }
      return null;
    }

    getTeleportById(id) {
      for (let i = 0; i < this.teleports.length; i++) {
        if (this.teleports[i].id === id) return this.teleports[i];
      }
      return null;
    }

    /**
     * Pre-renders all 16x16 pixel-art tiles onto a SINGLE 256x128 offscreen atlas canvas
     * (one GPU texture instead of ~255 individual canvas allocations).
     */
    ensureSprites() {
      return this.ensureAtlas();
    }

    ensureAtlas() {
      if (this.atlas) return this.atlas;

      const atlas = document.createElement("canvas");
      atlas.width = 16 * ATLAS_STRIDE; // 16 columns x 20px (16px sprite + 2px extruded border on each side)
      atlas.height = 8 * ATLAS_STRIDE; // 8 rows x 20px
      const ctx = atlas.getContext("2d");

      const drawSlot = (col, row, fn, extrude = true) => {
        const ox = col * ATLAS_STRIDE + ATLAS_PAD;
        const oy = row * ATLAS_STRIDE + ATLAS_PAD;
        ctx.save();
        ctx.translate(ox, oy);
        ctx.beginPath();
        ctx.rect(0, 0, 16, 16);
        ctx.clip();
        fn(ctx);
        ctx.restore();

        if (extrude) {
          // Extrude 1px outer borders by 2px on all 4 edges & 4 corners so fractional zoom can never bleed seams
          ctx.drawImage(atlas, ox, oy, 16, 1, ox, oy - ATLAS_PAD, 16, ATLAS_PAD);
          ctx.drawImage(atlas, ox, oy + 15, 16, 1, ox, oy + 16, 16, ATLAS_PAD);
          ctx.drawImage(atlas, ox, oy, 1, 16, ox - ATLAS_PAD, oy, ATLAS_PAD, 16);
          ctx.drawImage(atlas, ox + 15, oy, 1, 16, ox + 16, oy, ATLAS_PAD, 16);
          ctx.drawImage(atlas, ox, oy, 1, 1, ox - ATLAS_PAD, oy - ATLAS_PAD, ATLAS_PAD, ATLAS_PAD);
          ctx.drawImage(atlas, ox + 15, oy, 1, 1, ox + 16, oy - ATLAS_PAD, ATLAS_PAD, ATLAS_PAD);
          ctx.drawImage(atlas, ox, oy + 15, 1, 1, ox - ATLAS_PAD, oy + 16, ATLAS_PAD, ATLAS_PAD);
          ctx.drawImage(atlas, ox + 15, oy + 15, 1, 1, ox + 16, oy + 16, ATLAS_PAD, ATLAS_PAD);
        }
      };

      // Row 0: cols 0..10 = strata dirt, 11 = grassDirt, 12 = invertedGrassDirt, 13 = boulder, 14 = gas, 15 = lava
      for (let sIdx = 0; sIdx < STRATA.length; sIdx++) {
        drawSlot(sIdx, 0, (c) => this.drawDirtPixels(c, STRATA[sIdx], sIdx), true);
      }
      drawSlot(11, 0, (c) => this.drawGrassDirtPixels(c), true);
      drawSlot(12, 0, (c) => this.drawInvertedGrassDirtPixels(c), true);
      drawSlot(13, 0, (c) => this.drawBoulderPixels(c), true);
      drawSlot(14, 0, (c) => this.drawGasPixels(c), true);
      drawSlot(15, 0, (c) => this.drawLavaPixels(c), true);

      // Row 1: cols 0..10 = strata tunnels, 11 = concrete, 12 = bedrock, 13 = teleport
      for (let sIdx = 0; sIdx < STRATA.length; sIdx++) {
        drawSlot(sIdx, 1, (c) => this.drawTunnelPixels(c, STRATA[sIdx]), true);
      }
      drawSlot(11, 1, (c) => this.drawConcretePixels(c), true);
      drawSlot(12, 1, (c) => this.drawBedrockPixels(c), true);
      drawSlot(13, 1, (c) => this.drawTeleportPixels(c), true);

      // Row 2: cols 0..2 = 5x5 Planet Core (yellow/orange/red), cols 3..6 = Relics 1..4
      for (let ci = 0; ci < 3; ci++) {
        drawSlot(ci, 2, (c) => this.drawCorePixels(c, ci), true);
      }
      for (let tier = 1; tier <= 4; tier++) {
        drawSlot(2 + tier, 2, (c) => this.drawRelicPixels(c, tier), true);
      }

      // Rows 3..4: Minerals 1..20 as transparent pixel overlays (no border extrude)
      for (let m = 0; m < MINERALS.length; m++) {
        const min = MINERALS[m];
        const idx = min.index - 1;
        drawSlot(idx & 15, 3 + (idx >> 4), (c) => this.drawMineralOverlayPixels(c, min), false);
      }

      this.atlas = atlas;
      return atlas;
    }

    drawDirtPixels(ctx, st, sIdx) {
      ctx.fillStyle = st.fill;
      ctx.fillRect(0, 0, 16, 16);

      ctx.fillStyle = st.speck;
      ctx.fillRect(0, 0, 16, 1);
      ctx.fillRect(0, 0, 1, 16);
      ctx.fillStyle = st.dark;
      ctx.fillRect(0, 15, 16, 1);
      ctx.fillRect(15, 0, 1, 16);

      const rand = makeRng(100 + sIdx * 97);
      for (let i = 0; i < 18; i++) {
        ctx.fillStyle = i % 3 === 0 ? st.speck : st.dark;
        const px = 1 + Math.floor(rand() * 14);
        const py = 1 + Math.floor(rand() * 14);
        const pw = i % 4 === 0 ? 2 : 1;
        ctx.fillRect(px, py, pw, 1);
      }
    }

    drawGrassDirtPixels(ctx) {
      this.drawDirtPixels(ctx, STRATA[0], 7);
      ctx.fillStyle = "#16a34a";
      ctx.fillRect(0, 0, 16, 3);
      ctx.fillStyle = "#4ade80";
      ctx.fillRect(0, 0, 16, 1);
      ctx.fillStyle = "#15803d";
      for (let x = 0; x < 16; x++) {
        if ((x * 5 + 3) % 3 === 0) ctx.fillRect(x, 3, 1, 2);
        else ctx.fillRect(x, 2, 1, 1);
      }
    }

    drawTunnelPixels(ctx, st) {
      ctx.fillStyle = st.tunnel;
      ctx.fillRect(0, 0, 16, 16);
      ctx.fillStyle = "rgba(120, 82, 48, 0.28)";
      ctx.fillRect(2, 0, 1, 16);
      ctx.fillRect(13, 0, 1, 16);
      ctx.fillRect(2, 4, 12, 1);
      ctx.fillRect(2, 11, 12, 1);
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.fillRect(0, 15, 16, 1);
      ctx.fillRect(15, 0, 1, 16);
    }

    drawMineralOverlayPixels(ctx, min) {
      const drawCluster = (cx, cy) => {
        if (min.shape === "bar") {
          ctx.fillStyle = min.edgeColor;
          ctx.fillRect(cx - 3, cy - 2, 7, 4);
          ctx.fillStyle = min.color;
          ctx.fillRect(cx - 2, cy - 1, 5, 2);
          ctx.fillStyle = min.shineColor;
          ctx.fillRect(cx - 2, cy - 1, 3, 1);
        } else if (min.shape === "singularity") {
          ctx.fillStyle = min.edgeColor;
          ctx.fillRect(cx - 3, cy - 3, 7, 7);
          ctx.fillStyle = min.color;
          ctx.fillRect(cx - 2, cy - 3, 5, 7);
          ctx.fillRect(cx - 3, cy - 2, 7, 5);
          ctx.fillStyle = min.shineColor;
          ctx.fillRect(cx - 1, cy - 1, 3, 3);
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(cx, cy, 1, 1);
        } else if (min.shape === "crown") {
          ctx.fillStyle = min.edgeColor;
          ctx.fillRect(cx - 3, cy - 2, 7, 5);
          ctx.fillRect(cx - 3, cy - 3, 2, 2);
          ctx.fillRect(cx, cy - 4, 1, 2);
          ctx.fillRect(cx + 2, cy - 3, 2, 2);
          ctx.fillStyle = min.color;
          ctx.fillRect(cx - 2, cy - 1, 5, 3);
          ctx.fillRect(cx - 2, cy - 2, 1, 2);
          ctx.fillRect(cx, cy - 3, 1, 3);
          ctx.fillRect(cx + 2, cy - 2, 1, 2);
          ctx.fillStyle = min.shineColor;
          ctx.fillRect(cx, cy - 3, 1, 2);
          ctx.fillRect(cx - 2, cy - 2, 1, 1);
          ctx.fillRect(cx + 2, cy - 2, 1, 1);
        } else if (min.shape === "prism") {
          ctx.fillStyle = min.edgeColor;
          ctx.fillRect(cx - 2, cy - 3, 5, 7);
          ctx.fillStyle = min.color;
          ctx.fillRect(cx - 1, cy - 3, 3, 7);
          ctx.fillRect(cx - 2, cy - 1, 5, 3);
          ctx.fillStyle = min.shineColor;
          ctx.fillRect(cx - 1, cy - 2, 1, 4);
          ctx.fillRect(cx, cy - 1, 1, 1);
        } else if (min.shape === "crystal" || min.shape === "octa" || min.shape === "star") {
          ctx.fillStyle = min.edgeColor;
          ctx.fillRect(cx - 1, cy - 3, 3, 7);
          ctx.fillRect(cx - 3, cy - 1, 7, 3);
          ctx.fillStyle = min.color;
          ctx.fillRect(cx, cy - 2, 1, 5);
          ctx.fillRect(cx - 2, cy, 5, 1);
          ctx.fillRect(cx - 1, cy - 1, 3, 3);
          ctx.fillStyle = min.shineColor;
          ctx.fillRect(cx - 1, cy - 2, 1, 2);
          ctx.fillRect(cx, cy - 1, 1, 1);
        } else {
          ctx.fillStyle = min.edgeColor;
          ctx.fillRect(cx - 2, cy - 2, 5, 5);
          ctx.fillStyle = min.color;
          ctx.fillRect(cx - 1, cy - 1, 3, 3);
          ctx.fillRect(cx - 2, cy, 1, 2);
          ctx.fillRect(cx + 2, cy - 1, 1, 2);
          ctx.fillStyle = min.shineColor;
          ctx.fillRect(cx - 1, cy - 1, 2, 1);
        }
      };

      drawCluster(5, 5);
      drawCluster(11, 10);
      if (min.index <= 4) {
        drawCluster(11, 4);
      }
    }

    drawBoulderPixels(ctx) {
      ctx.fillStyle = "#2d323b";
      ctx.fillRect(0, 0, 16, 16);
      ctx.fillStyle = "#4b5563";
      ctx.fillRect(2, 2, 12, 12);
      ctx.fillStyle = "#6b7280";
      ctx.fillRect(2, 2, 11, 10);
      ctx.fillStyle = "#9ca3af";
      ctx.fillRect(3, 3, 7, 3);
      ctx.fillRect(3, 6, 3, 3);
      ctx.fillStyle = "#1f2937";
      ctx.fillRect(1, 3, 1, 10);
      ctx.fillRect(14, 3, 1, 10);
      ctx.fillRect(3, 1, 10, 1);
      ctx.fillRect(3, 14, 10, 1);
      ctx.fillRect(6, 9, 4, 1);
      ctx.fillRect(9, 6, 1, 4);
    }

    drawGasPixels(ctx) {
      ctx.fillStyle = "#142907";
      ctx.fillRect(0, 0, 16, 16);
      ctx.fillStyle = "#263814";
      ctx.fillRect(1, 1, 14, 14);
      ctx.fillStyle = "#65a30d";
      ctx.fillRect(3, 3, 10, 10);
      ctx.fillStyle = "#a3e635";
      ctx.fillRect(4, 4, 8, 8);
      // Dark danger "X" emblem so Gas is clearly distinguishable from green gems
      ctx.fillStyle = "#090a0f";
      ctx.fillRect(4, 4, 2, 2);
      ctx.fillRect(10, 4, 2, 2);
      ctx.fillRect(6, 6, 4, 4);
      ctx.fillRect(4, 10, 2, 2);
      ctx.fillRect(10, 10, 2, 2);
      ctx.fillStyle = "#d9f99d";
      ctx.fillRect(7, 3, 2, 1);
      ctx.fillRect(3, 7, 1, 2);
    }

    drawLavaPixels(ctx) {
      ctx.fillStyle = "#2b0505";
      ctx.fillRect(0, 0, 16, 16);
      ctx.fillStyle = "#7f1d1d";
      ctx.fillRect(1, 1, 14, 14);
      ctx.fillStyle = "#b91c1c";
      ctx.fillRect(2, 2, 12, 12);
      // Jagged magma fissures
      ctx.fillStyle = "#f97316";
      ctx.fillRect(2, 4, 5, 2);
      ctx.fillRect(9, 10, 5, 2);
      ctx.fillRect(6, 6, 4, 4);
      ctx.fillStyle = "#fde047";
      ctx.fillRect(3, 4, 2, 1);
      ctx.fillRect(11, 10, 2, 1);
      // Dark hazard cross center to distinguish from red ores
      ctx.fillStyle = "#1c0404";
      ctx.fillRect(7, 7, 2, 2);
    }

    drawRelicPixels(ctx, tier) {
      this.drawDirtPixels(ctx, STRATA[Math.min(6, tier + 1)], 500 + tier);
      ctx.fillStyle = "#451a03";
      ctx.fillRect(3, 4, 10, 9);
      ctx.fillStyle = tier === 4 ? "#e11d48" : "#d97706";
      ctx.fillRect(4, 5, 8, 7);
      ctx.fillStyle = "#fde047";
      ctx.fillRect(4, 7, 8, 2);
      ctx.fillRect(7, 6, 2, 4);
    }

    drawConcretePixels(ctx) {
      ctx.fillStyle = "#475569";
      ctx.fillRect(0, 0, 16, 16);
      ctx.fillStyle = "#94a3b8";
      ctx.fillRect(0, 0, 16, 2);
      for (let x = 0; x < 16; x += 4) {
        ctx.fillStyle = "#facc15";
        ctx.fillRect(x, 2, 2, 2);
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(x + 2, 2, 2, 2);
      }
      ctx.fillStyle = "#334155";
      ctx.fillRect(0, 15, 16, 1);
      ctx.fillRect(15, 0, 1, 16);
    }

    drawBedrockPixels(ctx) {
      ctx.fillStyle = "#09090b";
      ctx.fillRect(0, 0, 16, 16);
      ctx.fillStyle = "#18181b";
      ctx.fillRect(1, 1, 14, 14);
      ctx.fillStyle = "#27272a";
      ctx.fillRect(2, 2, 5, 3);
      ctx.fillRect(9, 4, 4, 4);
      ctx.fillRect(3, 10, 6, 3);
      ctx.fillRect(11, 11, 3, 3);
    }

    drawTeleportPixels(ctx) {
      ctx.fillStyle = "#111827";
      ctx.fillRect(0, 0, 16, 16);
      ctx.fillStyle = "#334155";
      ctx.fillRect(1, 13, 14, 3);
      ctx.fillStyle = "#94a3b8";
      ctx.fillRect(2, 13, 12, 1);
      ctx.fillStyle = "#090a0f";
      ctx.fillRect(2, 2, 12, 11);
      ctx.fillStyle = "#7e22ce";
      ctx.fillRect(3, 3, 10, 10);
      ctx.fillStyle = "#a855f7";
      ctx.fillRect(4, 3, 8, 1);
      ctx.fillRect(3, 4, 1, 9);
      ctx.fillRect(12, 4, 1, 9);
      ctx.fillStyle = "#e879f9";
      ctx.fillRect(4, 4, 8, 9);
      ctx.fillStyle = "#22d3ee";
      ctx.fillRect(5, 5, 6, 7);
      ctx.fillStyle = "#ecfeff";
      ctx.fillRect(6, 7, 4, 3);
    }

    drawInvertedGrassDirtPixels(ctx) {
      this.drawDirtPixels(ctx, STRATA[0], 7);
      ctx.fillStyle = "#16a34a";
      ctx.fillRect(0, 13, 16, 3);
      ctx.fillStyle = "#4ade80";
      ctx.fillRect(0, 15, 16, 1);
      ctx.fillStyle = "#15803d";
      for (let x = 0; x < 16; x++) {
        if ((x * 5 + 3) % 3 === 0) ctx.fillRect(x, 11, 1, 2);
        else ctx.fillRect(x, 13, 1, 1);
      }
    }

    drawCorePixels(ctx, idx) {
      const palettes = [
        { border: "#ca8a04", base: "#ffff00", mid: "#fef08a", shine: "#ffffff" },
        { border: "#ea580c", base: "#ff5e00", mid: "#ffaa00", shine: "#fff7ed" },
        { border: "#991b1b", base: "#ff001e", mid: "#ff4769", shine: "#ffffff" },
      ];
      const pal = palettes[idx];
      ctx.fillStyle = pal.border;
      ctx.fillRect(0, 0, 16, 16);
      ctx.fillStyle = pal.base;
      ctx.fillRect(1, 1, 14, 14);
      ctx.fillStyle = pal.mid;
      ctx.fillRect(3, 3, 10, 10);
      ctx.fillStyle = pal.shine;
      if (idx === 2) {
        ctx.fillRect(5, 5, 6, 6);
        ctx.fillStyle = "#ff002a";
        ctx.fillRect(7, 7, 2, 2);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(6, 4, 4, 1);
        ctx.fillRect(6, 11, 4, 1);
        ctx.fillRect(4, 6, 1, 4);
        ctx.fillRect(11, 6, 1, 4);
      } else {
        ctx.fillRect(5, 5, 6, 6);
        ctx.fillRect(3, 7, 2, 2);
        ctx.fillRect(11, 7, 2, 2);
      }
    }

    drawTileDirect(ctx, type, sub, sIdx, px, py, sizeW, grassMask = 0, flipped = false, sizeH = sizeW) {
      const atlas = this.ensureAtlas();
      const clampedSIdx = Math.max(0, Math.min(STRATA.length - 1, sIdx | 0));
      let sc = 0;
      let sr = 0;
      if (type === TILE.EMPTY) {
        sc = clampedSIdx;
        sr = 1;
      } else if (type === TILE.DIRT || type === TILE.MINERAL) {
        sc = clampedSIdx;
        sr = 0;
      } else if (type === TILE.CORE) {
        sc = Math.max(0, Math.min(2, sub - 1));
        sr = 2;
      } else if (type === TILE.TELEPORT) {
        sc = 13;
        sr = 1;
      } else if (type === TILE.BOULDER) {
        sc = 13;
        sr = 0;
      } else if (type === TILE.GAS) {
        sc = 14;
        sr = 0;
      } else if (type === TILE.LAVA) {
        sc = 15;
        sr = 0;
      } else if (type === TILE.RELIC) {
        sc = 3 + Math.max(0, Math.min(3, sub - 1));
        sr = 2;
      } else if (type === TILE.CONCRETE) {
        sc = 11;
        sr = 1;
      } else {
        sc = 12;
        sr = 1;
      }
      const sx = sc * ATLAS_STRIDE + ATLAS_PAD;
      const sy = sr * ATLAS_STRIDE + ATLAS_PAD;

      if (flipped && type === TILE.TELEPORT) {
        ctx.save();
        ctx.translate(px, py + sizeH);
        ctx.scale(1, -1);
        ctx.drawImage(atlas, sx, sy, 16, 16, 0, 0, sizeW, sizeH);
        ctx.restore();
      } else {
        ctx.drawImage(atlas, sx, sy, 16, 16, px, py, sizeW, sizeH);
      }

      if ((type === TILE.DIRT || type === TILE.MINERAL) && grassMask > 0) {
        const p = sizeW / 16;
        const pv = sizeH / 16;
        const rx = (u) => px + Math.round(u * p);
        const ry = (v) => py + Math.round(v * pv);
        const rw = (u0, u1) => Math.max(1, rx(u1) - rx(u0));
        const rh = (v0, v1) => Math.max(1, ry(v1) - ry(v0));
        if (grassMask & 1) {
          ctx.fillStyle = "#16a34a";
          ctx.fillRect(px, py, sizeW, rh(0, 3));
          ctx.fillStyle = "#4ade80";
          ctx.fillRect(px, py, sizeW, rh(0, 1));
          ctx.fillStyle = "#15803d";
          for (let x = 0; x < 16; x++) {
            if ((x * 5 + 3) % 3 === 0) ctx.fillRect(rx(x), ry(3), rw(x, x + 1), rh(3, 5));
            else ctx.fillRect(rx(x), ry(2), rw(x, x + 1), rh(2, 3));
          }
        }
        if (grassMask & 2) {
          ctx.fillStyle = "#16a34a";
          ctx.fillRect(px, ry(13), sizeW, py + sizeH - ry(13));
          ctx.fillStyle = "#4ade80";
          ctx.fillRect(px, ry(15), sizeW, py + sizeH - ry(15));
          ctx.fillStyle = "#15803d";
          for (let x = 0; x < 16; x++) {
            if ((x * 5 + 3) % 3 === 0) ctx.fillRect(rx(x), ry(11), rw(x, x + 1), rh(11, 13));
            else ctx.fillRect(rx(x), ry(13), rw(x, x + 1), rh(13, 14));
          }
        }
        if (grassMask & 4) {
          ctx.fillStyle = "#16a34a";
          ctx.fillRect(px, py, rw(0, 3), sizeH);
          ctx.fillStyle = "#4ade80";
          ctx.fillRect(px, py, rw(0, 1), sizeH);
          ctx.fillStyle = "#15803d";
          for (let y = 0; y < 16; y++) {
            if ((y * 5 + 3) % 3 === 0) ctx.fillRect(rx(3), ry(y), rw(3, 5), rh(y, y + 1));
            else ctx.fillRect(rx(2), ry(y), rw(2, 3), rh(y, y + 1));
          }
        }
        if (grassMask & 8) {
          ctx.fillStyle = "#16a34a";
          ctx.fillRect(rx(13), py, px + sizeW - rx(13), sizeH);
          ctx.fillStyle = "#4ade80";
          ctx.fillRect(rx(15), py, px + sizeW - rx(15), sizeH);
          ctx.fillStyle = "#15803d";
          for (let y = 0; y < 16; y++) {
            if ((y * 5 + 3) % 3 === 0) ctx.fillRect(rx(11), ry(y), rw(11, 13), rh(y, y + 1));
            else ctx.fillRect(rx(13), ry(y), rw(13, 14), rh(y, y + 1));
          }
        }
      }

      if (type === TILE.MINERAL && sub >= 1 && sub <= MINERALS.length) {
        const m = sub - 1;
        const msx = (m & 15) * ATLAS_STRIDE + ATLAS_PAD;
        const msy = (3 + (m >> 4)) * ATLAS_STRIDE + ATLAS_PAD;
        ctx.drawImage(atlas, msx, msy, 16, 16, px, py, sizeW, sizeH);
      }
    }

    drawTile(ctx, c, r, px, py, sizeW, sizeH = sizeW) {
      const atlas = this.ensureAtlas();
      const idx = r * this.cols + c;
      const type = this.tileType[idx];
      const sub = this.tileSub[idx];
      const sIdx = getStratumIndexForEarthCell(c, r, this.cols, this.centerCol);

      let sc = 0;
      let sr = 0;
      if (type === TILE.EMPTY) {
        if (r === this.rows - 1) return;
        sc = sIdx;
        sr = 1;
      } else if (type === TILE.DIRT || type === TILE.MINERAL) {
        if (r === 0) sc = 11;
        else if (r === this.rows - 2) sc = 12;
        else sc = sIdx;
        sr = 0;
      } else if (type === TILE.CORE) {
        sc = Math.max(0, Math.min(2, sub - 1));
        sr = 2;
      } else if (type === TILE.TELEPORT) {
        sc = 13;
        sr = 1;
      } else if (type === TILE.BOULDER) {
        sc = 13;
        sr = 0;
      } else if (type === TILE.GAS) {
        sc = 14;
        sr = 0;
      } else if (type === TILE.LAVA) {
        sc = 15;
        sr = 0;
      } else if (type === TILE.RELIC) {
        sc = 3 + Math.max(0, Math.min(3, sub - 1));
        sr = 2;
      } else if (type === TILE.CONCRETE) {
        sc = 11;
        sr = 1;
      } else {
        sc = 12;
        sr = 1;
      }
      const sx = sc * ATLAS_STRIDE + ATLAS_PAD;
      const sy = sr * ATLAS_STRIDE + ATLAS_PAD;

      if (r === this.rows - 1 && type === TILE.TELEPORT) {
        ctx.save();
        ctx.translate(px, py + sizeH);
        ctx.scale(1, -1);
        ctx.drawImage(atlas, sx, sy, 16, 16, 0, 0, sizeW, sizeH);
        ctx.restore();
      } else {
        ctx.drawImage(atlas, sx, sy, 16, 16, px, py, sizeW, sizeH);
      }

      if (type === TILE.MINERAL && sub >= 1 && sub <= MINERALS.length) {
        const m = sub - 1;
        const msx = (m & 15) * ATLAS_STRIDE + ATLAS_PAD;
        const msy = (3 + (m >> 4)) * ATLAS_STRIDE + ATLAS_PAD;
        ctx.drawImage(atlas, msx, msy, 16, 16, px, py, sizeW, sizeH);
      }
    }

    serialize() {
      const runs = [];
      let curT = this.tileType[0];
      let curS = normalizeSub(curT, this.tileSub[0]);
      let len = 1;
      for (let i = 1; i < this.total; i++) {
        const t = this.tileType[i];
        const s = normalizeSub(t, this.tileSub[i]);
        if (t === curT && s === curS) {
          len++;
        } else {
          runs.push(len, curT, curS);
          curT = t;
          curS = s;
          len = 1;
        }
      }
      runs.push(len, curT, curS);
      return {
        seed: this.seed,
        cols: this.cols,
        rows: this.rows,
        oreFreqMult: this.oreFreqMult || 1.0,
        mineralBalanceVersion: this.mineralBalanceVersion,
        teleportSpreadVersion: this.teleportSpreadVersion,
        band4500Version: this.band4500Version,
        initialLayerOreCounts: this.initialLayerOreCounts || null,
        exploredB64: this.encodeExploredB64(),
        runs,
      };
    }

    serializeJson() {
      if (!this.dirty && this._cachedWorldJson) {
        return this._cachedWorldJson;
      }
      this._cachedWorldJson = JSON.stringify(this.serialize());
      this.dirty = false;
      return this._cachedWorldJson;
    }

    deserialize(data, discoveredIds = [], coreAlreadyBroken = false, playerCol = 20, playerRow = -1) {
      if (!data || !Array.isArray(data.runs) || data.cols < GRID_COLS || data.cols > 168 || data.rows <= 0 || data.rows > this.rows) {
        return false;
      }
      this.resizeCols(data.cols);
      const oldRows = data.rows;
      const oldTotal = oldRows * this.cols;
      const isUpgrade = oldRows < this.rows;
      if (isUpgrade) {
        this.generate(data.seed || Date.now(), Number(data.oreFreqMult) || 1.0, data.cols, 1);
      } else {
        this.seed = data.seed || this.seed;
        this.oreFreqMult = Math.max(0.5, Number(data.oreFreqMult) || 1.0);
      }

      const copyLimit = isUpgrade ? (oldRows - 1) * this.cols : this.total;
      let ptr = 0;
      const runs = data.runs;
      for (let i = 0; i < runs.length; i += 3) {
        const len = runs[i];
        const t = runs[i + 1];
        const s = normalizeSub(t, runs[i + 2]);
        for (let k = 0; k < len && ptr < oldTotal; k++) {
          if (ptr < copyLimit) {
            this.tileType[ptr] = t;
            this.tileSub[ptr] = s;
          }
          ptr++;
        }
      }

      // Unconditionally protect all concrete building foundation pads
      for (let c = 0; c < this.cols; c++) {
        if (isConcretePadCol(c, this.buildingOffset) && this.getType(c, 0) !== TILE.TELEPORT) {
          this.setCell(c, 0, TILE.CONCRETE, 0);
        }
      }
      // Guarantee permanent South Antipode Surface Teleport Pad
      const antiC = 18 + this.buildingOffset;
      if (this.getType(antiC, this.rows - 1) !== TILE.TELEPORT) {
        this.setCell(antiC, this.rows - 1, TILE.TELEPORT, 99);
      }
      this.initialLayerOreCounts = data.initialLayerOreCounts && typeof data.initialLayerOreCounts === "object"
        ? { ...data.initialLayerOreCounts }
        : null;

      const savedTpVer = Number(data.teleportSpreadVersion) || 1;
      const rerollTp = savedTpVer < TELEPORT_SPREAD_VERSION;
      this.ensurePlanetCore(!isUpgrade, coreAlreadyBroken);
      this.ensureTeleports(this.seed, discoveredIds, rerollTp);
      this.teleportSpreadVersion = TELEPORT_SPREAD_VERSION;

      const savedBalVer = Number(data.mineralBalanceVersion) || 1;
      if (savedBalVer < MINERAL_BALANCE_VERSION) {
        this.rebalanceMineralsPreserveCleared(this.seed);
      } else {
        this.mineralBalanceVersion = savedBalVer;
        this.ensureDeepMinerals(this.seed);
      }

      const savedBandVer = Number(data.band4500Version) || 0;
      if (savedBandVer < BAND_4500_VERSION) {
        this.populateBand4500To4650PreserveCleared(this.seed);
      } else {
        this.band4500Version = savedBandVer;
      }

      if (typeof data.exploredB64 === "string" && data.exploredB64.length > 0) {
        this.decodeExploredB64(data.exploredB64);
      } else {
        this.seedExploredFromTunnels(discoveredIds, playerCol, playerRow, 12, 8);
      }

      this.dirty = true;
      this.version++;
      this._cachedWorldJson = null;
      return ptr === oldTotal;
    }
  }

  window.MinerApp = window.MinerApp || {};
  window.MinerApp.World = World;
})();
