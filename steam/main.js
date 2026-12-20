"use strict";

const path = require("path");
const fs = require("fs");
const { app, BrowserWindow, ipcMain } = require("electron");

const STEAM_APP_ID = Number(process.env.STEAM_APP_ID || 480); // Replace 480 with your Steamworks AppID
let steamClient = null;
let mainWindow = null;

function initSteam() {
  try {
    const steamworks = require("steamworks.js");
    steamClient = steamworks.init(STEAM_APP_ID);
  } catch (err) {
    // Runs gracefully even when Steam client or optional steamworks.js isn't active
    steamClient = null;
  }
}

function resolveGameEntry() {
  const packagedPath = path.join(__dirname, "game", "index.html");
  if (fs.existsSync(packagedPath)) {
    return packagedPath;
  }
  return path.join(__dirname, "..", "index.html");
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: "#090a0f",
    autoHideMenuBar: true,
    title: "Deep Miner",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: true,
    },
  });

  mainWindow.loadFile(resolveGameEntry());

  mainWindow.webContents.on("before-input-event", (event, input) => {
    if (input.type === "keyDown" && input.key === "F11") {
      event.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

ipcMain.on("steam:unlock-achievement", (_event, achievementId) => {
  if (!steamClient || !achievementId) return;
  try {
    if (steamClient.achievement && typeof steamClient.achievement.activate === "function") {
      steamClient.achievement.activate(String(achievementId));
    }
  } catch {
    // Ignore achievement sync failures
  }
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    initSteam();
    createWindow();
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
}
