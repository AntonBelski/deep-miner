(function () {
  "use strict";

  const C = window.MinerApp.Config;
  const { API_BASE, DEVICE_ID_KEY } = C;

  let _transportFactory = null;

  function setTransportFactory(fn) {
    _transportFactory = typeof fn === "function" ? fn : null;
  }

  function normalizeRoomKey(raw) {
    return String(raw || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48);
  }

  function makeRandomId() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    return `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  }

  function getOrCreateDeviceId() {
    try {
      let id = localStorage.getItem(DEVICE_ID_KEY);
      if (id && id.length >= 8) return id;
      id = makeRandomId();
      localStorage.setItem(DEVICE_ID_KEY, id);
      return id;
    } catch {
      return makeRandomId();
    }
  }

  async function fetchRoomInfo(roomName) {
    const key = normalizeRoomKey(roomName);
    if (!key) return { exists: false };
    const resp = await fetch(`${API_BASE}/api/coop/rooms/${encodeURIComponent(key)}/info`);
    return resp.json();
  }

  async function createRoom({ roomName, password = "", difficulty = "hard", maxPlayers = 2, worldCols = 42, nickname = "Player 1", seed, world, myState, myPlayer, shared, deviceId }) {
    const key = normalizeRoomKey(roomName);
    if (!key) return { ok: false, error: "Please enter a valid room name (letters/numbers)." };
    const devId = deviceId || getOrCreateDeviceId();
    const resp = await fetch(`${API_BASE}/api/coop/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roomKey: key,
        roomName: String(roomName).trim().slice(0, 48),
        password: String(password || ""),
        difficulty,
        maxPlayers: Math.max(2, Math.min(6, Math.floor(Number(maxPlayers) || 2))),
        worldCols: Math.max(42, Math.min(168, Number(worldCols) || 42)),
        nickname: String(nickname || "Player 1").trim().slice(0, 24),
        deviceId: devId,
        seed,
        world,
        myState,
        myPlayer,
        shared,
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, error: data.error || `Create failed (HTTP ${resp.status})` };
    return { ...data, deviceId: devId };
  }

  async function syncRoom({ roomName, roomKey, slot, password = "", deviceId }) {
    const key = normalizeRoomKey(roomKey || roomName);
    if (!key) return { ok: false, error: "Invalid room key." };
    const devId = deviceId || getOrCreateDeviceId();
    const qs = `slot=${encodeURIComponent(slot)}&deviceId=${encodeURIComponent(devId)}&pw=${encodeURIComponent(password || "")}`;
    const resp = await fetch(`${API_BASE}/api/coop/rooms/${encodeURIComponent(key)}/sync?${qs}`, {
      method: "GET",
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, error: data.error || `Sync failed (HTTP ${resp.status})` };
    return { ...data, deviceId: devId };
  }

  async function joinRoom({ roomName, password = "", nickname = "", initialState, deviceId }) {
    const key = normalizeRoomKey(roomName);
    if (!key) return { ok: false, error: "Please enter a valid room name." };
    const devId = deviceId || getOrCreateDeviceId();
    const resp = await fetch(`${API_BASE}/api/coop/rooms/${encodeURIComponent(key)}/join`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: String(password || ""),
        nickname: String(nickname || "").trim().slice(0, 24),
        deviceId: devId,
        initialState,
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, error: data.error || `Join failed (HTTP ${resp.status})` };
    return { ...data, deviceId: devId };
  }

  class CoopSession {
    constructor(opts = {}) {
      this.roomKey = normalizeRoomKey(opts.roomKey || opts.roomName);
      this.roomName = opts.roomName || this.roomKey;
      this.password = opts.password || "";
      this.slot = Number(opts.slot) || 1;
      this.deviceId = opts.deviceId || getOrCreateDeviceId();
      this.nickname = opts.nickname || `Player ${this.slot}`;
      this.ws = null;
      this.connected = false;
      this.manualClose = false;
      this.reconnectTimer = null;
      this.lastPosAt = 0;

      this.onPartnerPos = opts.onPartnerPos || null;
      this.onPartnerStatus = opts.onPartnerStatus || null;
      this.onTileEdits = opts.onTileEdits || null;
      this.onSharedEvent = opts.onSharedEvent || null;
      this.onSaveSync = opts.onSaveSync || null;
      this.onSaveAck = opts.onSaveAck || null;
      this.onWelcome = opts.onWelcome || null;
      this.onStatusChange = opts.onStatusChange || null;
    }

    getWsUrl() {
      const wsBase = API_BASE.replace(/^http/i, "ws");
      const params = `slot=${encodeURIComponent(this.slot)}&deviceId=${encodeURIComponent(this.deviceId)}&pw=${encodeURIComponent(this.password || "")}`;
      return `${wsBase}/api/coop/rooms/${encodeURIComponent(this.roomKey)}/ws?${params}`;
    }

    connect() {
      if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) return;
      this.manualClose = false;
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }

      const url = this.getWsUrl();
      let ws;
      if (_transportFactory) {
        ws = _transportFactory(url, this);
      } else if (typeof WebSocket !== "undefined") {
        ws = new WebSocket(url);
      } else {
        return;
      }
      this.ws = ws;

      ws.onopen = () => {
        this.connected = true;
        if (this.onStatusChange) this.onStatusChange(true);
      };
      ws.onmessage = (ev) => {
        let msg;
        try {
          msg = typeof ev.data === "string" ? JSON.parse(ev.data) : JSON.parse(String(ev.data));
        } catch {
          return;
        }
        if (!msg || typeof msg !== "object") return;
        this.handleMessage(msg);
      };
      ws.onclose = () => {
        this.connected = false;
        this.ws = null;
        if (this.onStatusChange) this.onStatusChange(false);
        if (!this.manualClose && !_transportFactory && typeof setTimeout === "function") {
          this.reconnectTimer = setTimeout(() => this.connect(), 3000);
        }
      };
      ws.onerror = () => {
        // onclose handles reconnect
      };
    }

    handleMessage(msg) {
      if (msg.type === "welcome" && this.onWelcome) this.onWelcome(msg);
      else if (msg.type === "partner_pos" && this.onPartnerPos) this.onPartnerPos(msg);
      else if (msg.type === "partner_status" && this.onPartnerStatus) this.onPartnerStatus(msg);
      else if (msg.type === "tile_edit" && this.onTileEdits) this.onTileEdits(msg);
      else if (msg.type === "shared_event" && this.onSharedEvent) this.onSharedEvent(msg);
      else if (msg.type === "save_sync" && this.onSaveSync) this.onSaveSync(msg);
      else if (msg.type === "save_ack_done" && this.onSaveAck) this.onSaveAck(msg);
    }

    disconnect() {
      this.manualClose = true;
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      if (this.ws) {
        try { this.ws.close(1000, "Client disconnected"); } catch {}
        this.ws = null;
      }
      this.connected = false;
    }

    send(obj) {
      if (!this.ws || this.ws.readyState !== 1) return false;
      try {
        this.ws.send(JSON.stringify(obj));
        return true;
      } catch {
        return false;
      }
    }

    sendPos(payload, force = false) {
      const now = Date.now();
      if (!force && now - this.lastPosAt < 33) return false;
      this.lastPosAt = now;
      return this.send({ type: "pos", ts: now, ...payload });
    }

    sendTileEdits(bodyId, edits) {
      if (!Array.isArray(edits) || edits.length === 0) return false;
      return this.send({ type: "tile_edit", bodyId, edits });
    }

    sendSharedEvent(kind, data = {}) {
      return this.send({ type: "shared_event", kind, data });
    }

    sendCashGift(amount) {
      const amt = Math.floor(Number(amount) || 0);
      if (amt <= 0) return false;
      return this.sendSharedEvent("gift_cash", { amount: amt });
    }

    sendPing(label, bodyId, col, row) {
      return this.sendSharedEvent("ping", { label, bodyId, col, row });
    }

    saveRoom({ world, shared, myState, myPlayer }) {
      return this.send({ type: "save_room", world, shared, myState, myPlayer });
    }

    ackSave({ myState, myPlayer }) {
      return this.send({ type: "save_partner_ack", myState, myPlayer });
    }
  }

  window.MinerApp = window.MinerApp || {};
  window.MinerApp.Coop = {
    setTransportFactory,
    normalizeRoomKey,
    getOrCreateDeviceId,
    fetchRoomInfo,
    createRoom,
    joinRoom,
    syncRoom,
    CoopSession,
  };
})();
