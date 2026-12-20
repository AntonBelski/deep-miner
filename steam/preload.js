"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("SteamBridge", {
  isSteam: true,
  unlockAchievement(achievementId) {
    ipcRenderer.send("steam:unlock-achievement", String(achievementId));
  },
});
