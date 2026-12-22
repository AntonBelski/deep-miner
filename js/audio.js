(function () {
  "use strict";

  const C = window.MinerApp.Config || {};
  const PREFS_KEY = C.AUDIO_PREFS_KEY || "deep_miner_audio_prefs_v1";
  const IS_TEST = !!C.IS_TEST_MODE;

  // MIDI-to-Hz helper
  function mtof(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  // Cozy 4-bar relaxing mobile-game progressions (32 eighth-note steps at ~76 BPM)
  const SURFACE_CHORDS = [
    { bass: 48, notes: [60, 64, 67, 71, 74] }, // Cmaj9
    { bass: 45, notes: [57, 60, 64, 67, 72] }, // Am7
    { bass: 41, notes: [53, 57, 60, 64, 69] }, // Fmaj7
    { bass: 43, notes: [55, 59, 62, 64, 67] }, // G6
  ];
  const SURFACE_MELODY = [
    76, null, 79, null, 74, null, 72, null,
    76, null, 72, 74, 71, null, null, null,
    72, null, 76, null, 79, null, 81, null,
    79, null, 76, 74, 72, null, null, null,
  ];

  const CAVE_CHORDS = [
    { bass: 45, notes: [57, 60, 64, 71, 76] }, // Am9
    { bass: 41, notes: [53, 57, 60, 64, 72] }, // Fmaj7
    { bass: 50, notes: [62, 65, 69, 72, 76] }, // Dm9
    { bass: 40, notes: [52, 59, 62, 67, 71] }, // Em7
  ];
  const CAVE_MELODY = [
    84, null, null, 79, null, 76, null, null,
    77, null, 81, null, null, 76, null, null,
    81, null, null, 77, 76, null, 74, null,
    76, null, 79, null, 71, null, null, null,
  ];

  const SPACE_CHORDS = [
    { bass: 45, notes: [57, 64, 67, 71, 76] }, // Am11 cosmic
    { bass: 48, notes: [60, 64, 67, 71, 74] }, // Cmaj9
    { bass: 43, notes: [55, 59, 62, 66, 71] }, // Gmaj7
    { bass: 41, notes: [53, 60, 64, 67, 72] }, // Fmaj9
  ];
  const SPACE_MELODY = [
    83, null, null, null, 79, null, 76, null,
    null, null, 79, null, 84, null, null, null,
    81, null, null, 76, null, null, 74, null,
    72, null, null, 71, 69, null, null, null,
  ];

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.musicBus = null;
      this.sfxBus = null;
      this.noiseBuf = null;

      this.muted = false;
      this.musicEnabled = true;
      this.volume = 0.75;
      this.depthMood = "surface"; // "surface" | "cave"

      this.drillGain = null;
      this.drillOsc = null;
      this.driveGain = null;
      this.driveOsc = null;
      this.thrusterGain = null;
      this.thrusterSrc = null;

      this.musicTimer = null;
      this.musicStep = 0;
      this.lastLowFuelBeep = 0;
      this.lastStepTick = 0;
      this._prevDrillActive = false;
      this._prevDriveActive = false;
      this._prevThrustActive = false;
      this._prevDrillFreq = 0;
      this._lastDriveModAt = 0;
      this._wasUnlocked = false;

      this.loadPrefs();
    }

    loadPrefs() {
      if (IS_TEST) return;
      try {
        const raw = localStorage.getItem(PREFS_KEY);
        if (!raw) return;
        const p = JSON.parse(raw);
        if (typeof p.muted === "boolean") this.muted = p.muted;
        if (typeof p.musicEnabled === "boolean") this.musicEnabled = p.musicEnabled;
        if (typeof p.volume === "number") this.volume = Math.max(0, Math.min(1, p.volume));
      } catch {
        // ignore storage errors
      }
    }

    savePrefs() {
      if (IS_TEST) return;
      try {
        localStorage.setItem(
          PREFS_KEY,
          JSON.stringify({
            muted: this.muted,
            musicEnabled: this.musicEnabled,
            volume: this.volume,
          })
        );
      } catch {
        // ignore
      }
    }

    ensureContext() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        this.ctx = new AC();

        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -16;
        comp.ratio.value = 5;
        comp.connect(this.ctx.destination);

        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : this.volume;
        this.master.connect(comp);

        this.sfxBus = this.ctx.createGain();
        this.sfxBus.gain.value = 0.9;
        this.sfxBus.connect(this.master);

        // Relaxing phone-game music bus with warm lowpass + gentle cave echo
        this.musicBus = this.ctx.createGain();
        this.musicBus.gain.value = this.musicEnabled ? 0.24 : 0;

        const musicLP = this.ctx.createBiquadFilter();
        musicLP.type = "lowpass";
        musicLP.frequency.value = 1450;
        musicLP.Q.value = 0.5;
        this.musicBus.connect(musicLP);
        musicLP.connect(this.master);

        const echo = this.ctx.createDelay(1.0);
        echo.delayTime.value = 0.39;
        const echoLP = this.ctx.createBiquadFilter();
        echoLP.type = "lowpass";
        echoLP.frequency.value = 980;
        const echoFB = this.ctx.createGain();
        echoFB.gain.value = 0.25;
        const echoWet = this.ctx.createGain();
        echoWet.gain.value = 0.32;

        musicLP.connect(echo);
        echo.connect(echoLP);
        echoLP.connect(echoFB);
        echoFB.connect(echo);
        echoLP.connect(echoWet);
        echoWet.connect(this.master);

        // White noise buffer for gravel & explosions
        const len = Math.floor(this.ctx.sampleRate * 1.2);
        this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const ch = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          ch[i] = Math.random() * 2 - 1;
        }

        // Subtle retro drill pulse loop
        this.drillOsc = this.ctx.createOscillator();
        this.drillOsc.type = "square";
        this.drillOsc.frequency.value = 65;
        const drillFilter = this.ctx.createBiquadFilter();
        drillFilter.type = "lowpass";
        drillFilter.frequency.value = 320;
        this.drillGain = this.ctx.createGain();
        this.drillGain.gain.value = 0;
        this.drillOsc.connect(drillFilter);
        drillFilter.connect(this.drillGain);
        this.drillGain.connect(this.sfxBus);
        this.drillOsc.start();

        // Gentle tread hum loop when moving across cleared tunnels
        this.driveOsc = this.ctx.createOscillator();
        this.driveOsc.type = "triangle";
        this.driveOsc.frequency.value = 96;
        const driveFilter = this.ctx.createBiquadFilter();
        driveFilter.type = "lowpass";
        driveFilter.frequency.value = 240;
        this.driveGain = this.ctx.createGain();
        this.driveGain.gain.value = 0;
        this.driveOsc.connect(driveFilter);
        driveFilter.connect(this.driveGain);
        this.driveGain.connect(this.sfxBus);
        this.driveOsc.start();

        // WALL-E CO2 fire-extinguisher thruster hiss loop
        this.thrusterSrc = this.ctx.createBufferSource();
        this.thrusterSrc.buffer = this.noiseBuf;
        this.thrusterSrc.loop = true;
        const thrustBP = this.ctx.createBiquadFilter();
        thrustBP.type = "bandpass";
        thrustBP.frequency.value = 680;
        thrustBP.Q.value = 0.85;
        this.thrusterGain = this.ctx.createGain();
        this.thrusterGain.gain.value = 0;
        this.thrusterSrc.connect(thrustBP);
        thrustBP.connect(this.thrusterGain);
        this.thrusterGain.connect(this.sfxBus);
        this.thrusterSrc.start();
      }
      return true;
    }

    unlock() {
      if (!this.ensureContext()) return;
      this._wasUnlocked = true;
      if (this.ctx.state === "suspended" && !document.hidden) {
        // Play a silent 1-sample buffer to satisfy strict Safari/Chromium autoplay gates
        try {
          const buf = this.ctx.createBuffer(1, 1, 22050);
          const src = this.ctx.createBufferSource();
          src.buffer = buf;
          src.connect(this.ctx.destination);
          src.onended = () => {
            try {
              src.disconnect();
            } catch {}
          };
          src.start(0);
        } catch {
          // ignore
        }
        this.ctx.resume().catch(() => {});
      }
      if (this.musicEnabled && !this.musicTimer) {
        this.startMusicLoop();
      }
    }

    setBackgroundPaused(hidden) {
      if (!this.ctx) return;
      if (hidden) {
        this._prevDrillActive = false;
        this._prevDriveActive = false;
        this._prevThrustActive = false;
        try {
          if (this.drillGain) this.drillGain.gain.setValueAtTime(0, this.ctx.currentTime);
          if (this.driveGain) this.driveGain.gain.setValueAtTime(0, this.ctx.currentTime);
          if (this.thrusterGain) this.thrusterGain.gain.setValueAtTime(0, this.ctx.currentTime);
        } catch {}
        if (this.ctx.state === "running") {
          this.ctx.suspend().catch(() => {});
        }
      } else if (this._wasUnlocked && this.ctx.state === "suspended" && !this.muted) {
        this.ctx.resume().catch(() => {});
      }
    }

    setDepthMood(depthM, inSpace = false) {
      this.depthMood = inSpace ? "space" : depthM > 0 ? "cave" : "surface";
    }

    setMuted(muted) {
      this.muted = !!muted;
      if (this.master && this.ctx) {
        this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
      }
      this.savePrefs();
    }

    setMusicEnabled(enabled) {
      this.musicEnabled = !!enabled;
      if (this.musicBus && this.ctx) {
        this.musicBus.gain.setTargetAtTime(this.musicEnabled ? 0.24 : 0, this.ctx.currentTime, 0.12);
      }
      if (!this.musicEnabled && this.musicTimer) {
        clearInterval(this.musicTimer);
        this.musicTimer = null;
      } else if (this.musicEnabled && this.ctx && !this.musicTimer) {
        this.startMusicLoop();
      }
      this.savePrefs();
    }

    setVolume(v) {
      this.volume = Math.max(0, Math.min(1, Number(v)));
      if (this.master && this.ctx && !this.muted) {
        this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
      }
      this.savePrefs();
    }

    getAudioState() {
      return {
        ctxState: this.ctx ? this.ctx.state : "uninitialized",
        muted: this.muted,
        musicEnabled: this.musicEnabled,
        volume: this.volume,
        musicRunning: !!this.musicTimer,
        mood: this.depthMood,
      };
    }

    startMusicLoop() {
      if (this.musicTimer || !this.ctx) return;
      this.musicTimer = setInterval(() => {
        if (document.hidden || !this.ctx || this.ctx.state !== "running" || !this.musicEnabled || this.muted) return;
        this.scheduleMusicStep();
      }, 395); // Relaxing 76 BPM eighth-note pulse
    }

    playMusicVoice(midi, when, dur, gainPeak, type = "sine") {
      if (!this.ctx || !this.musicBus) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(mtof(midi), when);
      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime(gainPeak, when + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
      osc.connect(g);
      g.connect(this.musicBus);
      osc.onended = () => {
        try {
          osc.disconnect();
          g.disconnect();
        } catch {}
      };
      osc.start(when);
      osc.stop(when + dur + 0.04);
    }

    scheduleMusicStep() {
      const when = this.ctx.currentTime + 0.04;
      const step = this.musicStep % 32;
      const bar = Math.floor(step / 8);
      const beatInBar = step % 8;
      this.musicStep++;

      const chords = this.depthMood === "space" ? SPACE_CHORDS : this.depthMood === "cave" ? CAVE_CHORDS : SURFACE_CHORDS;
      const melody = this.depthMood === "space" ? SPACE_MELODY : this.depthMood === "cave" ? CAVE_MELODY : SURFACE_MELODY;
      const chord = chords[bar];

      // Warm sub-bass root on downbeats
      if (beatInBar === 0) {
        this.playMusicVoice(chord.bass, when, 1.9, 0.28, "sine");
        // Soft background pad chord
        this.playMusicVoice(chord.notes[0], when, 2.2, 0.09, "sine");
        this.playMusicVoice(chord.notes[2], when, 2.2, 0.08, "triangle");
      }

      // Cozy gentle kalimba/bell arpeggio note every 2nd step
      if (beatInBar % 2 === 1) {
        const idx = (beatInBar + bar) % chord.notes.length;
        this.playMusicVoice(chord.notes[idx], when, 0.95, 0.14, "triangle");
      }

      // Expressive soft lead melody notes with breathing room
      const melNote = melody[step];
      if (melNote !== null && melNote !== undefined) {
        const type = this.depthMood === "cave" ? "sine" : "triangle";
        this.playMusicVoice(melNote, when, 1.15, 0.18, type);
      }
    }

    setLoops(isDrilling, isDrivingFast, drillSpeedRatio = 1, isThrusting = false) {
      if (!this.ctx || this.ctx.state !== "running") return;
      const now = this.ctx.currentTime;
      const dFreq = Math.round(58 + Math.min(80, drillSpeedRatio * 8));
      if (isDrilling !== this._prevDrillActive || (isDrilling && dFreq !== this._prevDrillFreq)) {
        this._prevDrillActive = isDrilling;
        this._prevDrillFreq = dFreq;
        this.drillOsc.frequency.setTargetAtTime(dFreq, now, 0.04);
        this.drillGain.gain.setTargetAtTime(isDrilling ? 0.085 : 0, now, 0.03);
      }
      if (isDrivingFast !== this._prevDriveActive) {
        this._prevDriveActive = isDrivingFast;
        this.driveGain.gain.setTargetAtTime(isDrivingFast ? 0.04 : 0, now, 0.04);
      }
      if (isThrusting !== this._prevThrustActive && this.thrusterGain) {
        this._prevThrustActive = isThrusting;
        this.thrusterGain.gain.setTargetAtTime(isThrusting ? 0.14 : 0, now, 0.05);
      }
      if (isDrivingFast && now - this._lastDriveModAt >= 0.1) {
        this._lastDriveModAt = now;
        this.driveOsc.frequency.setTargetAtTime(92 + Math.sin(now * 24) * 6, now, 0.04);
      }
    }

    playTone(freq, dur, type = "triangle", gainVal = 0.2, endFreq = freq) {
      if (!this.ctx || this.ctx.state !== "running" || !this.sfxBus) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
      }
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(gainVal, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(g);
      g.connect(this.sfxBus);
      osc.onended = () => {
        try {
          osc.disconnect();
          g.disconnect();
        } catch {}
      };
      osc.start(now);
      osc.stop(now + dur + 0.02);
    }

    playStepTick(isSurface = false) {
      if (!this.ctx || this.ctx.state !== "running") return;
      const now = performance.now();
      if (now - this.lastStepTick < 75) return;
      this.lastStepTick = now;
      this.playTone(isSurface ? 210 : 155, 0.035, "triangle", 0.06, isSurface ? 180 : 130);
    }

    playBraceClick() {
      this.playTone(135, 0.045, "triangle", 0.09, 95);
    }

    playLockedClink() {
      this.playTone(410, 0.08, "square", 0.12, 260);
      setTimeout(() => this.playTone(190, 0.11, "triangle", 0.14, 120), 45);
    }

    playRockBreak() {
      if (!this.ctx || this.ctx.state !== "running" || !this.noiseBuf || !this.sfxBus) return;
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = this.ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 460;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.14, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      src.connect(f);
      f.connect(g);
      g.connect(this.sfxBus);
      src.onended = () => {
        try {
          src.disconnect();
          f.disconnect();
          g.disconnect();
        } catch {}
      };
      src.start(now);
      src.stop(now + 0.14);
    }

    playMineralPickup(tier = 1) {
      const base = 440 + Math.min(20, tier) * 32;
      this.playTone(base, 0.13, "sine", 0.2, base * 1.12);
      setTimeout(() => this.playTone(base * 1.25, 0.15, "triangle", 0.18), 55);
      if (tier >= 5) {
        setTimeout(() => this.playTone(base * 1.5, 0.18, "sine", 0.16), 110);
      }
      if (tier >= 9) {
        setTimeout(() => this.playTone(base * 2.0, 0.24, "sine", 0.15), 165);
      }
      if (tier >= 15) {
        setTimeout(() => this.playTone(base * 2.5, 0.28, "triangle", 0.14), 220);
      }
    }

    playCash() {
      this.playTone(880, 0.08, "sine", 0.18);
      setTimeout(() => this.playTone(1174, 0.09, "sine", 0.18), 55);
      setTimeout(() => this.playTone(1568, 0.18, "triangle", 0.18), 115);
    }

    playRefuel() {
      this.playTone(260, 0.1, "sine", 0.15, 390);
      setTimeout(() => this.playTone(390, 0.14, "sine", 0.15, 560), 80);
    }

    playRepair() {
      this.playTone(340, 0.08, "triangle", 0.16, 460);
      setTimeout(() => this.playTone(480, 0.11, "triangle", 0.16, 660), 75);
    }

    playUpgrade() {
      [523, 659, 784, 1046].forEach((f, i) => {
        setTimeout(() => this.playTone(f, 0.15, "triangle", 0.19), i * 55);
      });
    }

    playExplosion() {
      if (!this.ctx || this.ctx.state !== "running" || !this.noiseBuf || !this.sfxBus) return;
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = this.ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.setValueAtTime(860, now);
      f.frequency.exponentialRampToValueAtTime(80, now + 0.5);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.38, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      src.connect(f);
      f.connect(g);
      g.connect(this.sfxBus);
      src.onended = () => {
        try {
          src.disconnect();
          f.disconnect();
          g.disconnect();
        } catch {}
      };
      src.start(now);
      src.stop(now + 0.58);
      this.playTone(115, 0.42, "sawtooth", 0.24, 34);
    }

    playFallHit() {
      this.playTone(140, 0.18, "square", 0.2, 48);
    }

    playLowFuelBeep(elapsedSec) {
      if (elapsedSec - this.lastLowFuelBeep < 1.55) return;
      this.lastLowFuelBeep = elapsedSec;
      this.playTone(680, 0.08, "sine", 0.11);
    }

    playDeath() {
      this.playExplosion();
      setTimeout(() => this.playTone(210, 0.4, "sawtooth", 0.2, 90), 140);
    }

    playTeleport() {
      this.playTone(320, 0.3, "sine", 0.2, 1380);
    }

    playVictory() {
      [523, 659, 784, 1046, 1318].forEach((f, i) => {
        setTimeout(() => this.playTone(f, 0.28, "triangle", 0.22), i * 110);
      });
    }

    playDenied() {
      this.playTone(180, 0.12, "triangle", 0.14, 125);
    }

    playLevitate() {
      [440, 554, 659, 880, 1108].forEach((f, i) => {
        setTimeout(() => this.playTone(f, 0.34, "sine", 0.17), i * 90);
      });
    }

    playLandingSafe() {
      this.playTone(160, 0.14, "triangle", 0.18, 95);
      setTimeout(() => this.playTone(523, 0.18, "sine", 0.14, 784), 80);
    }

    playTalkBlip(charCode = 65) {
      const freq = 260 + ((Math.abs(charCode | 0) * 37) % 240);
      this.playTone(freq, 0.035, "square", 0.075, freq * 1.12);
    }

    playUiTick(pitch = 1.0) {
      const freq = 520 * Math.max(0.5, Math.min(2.0, pitch));
      this.playTone(freq, 0.032, "triangle", 0.09, freq * 1.06);
    }

    playUiZoom(zoomOut = false) {
      if (zoomOut) {
        this.playTone(440, 0.055, "triangle", 0.09, 310);
      } else {
        this.playTone(340, 0.055, "triangle", 0.09, 520);
      }
    }
  }

  window.MinerApp = window.MinerApp || {};
  window.MinerApp.soundEngine = new SoundEngine();
})();
