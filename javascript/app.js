"use strict";

const STORAGE_KEY = "alarm-manager.alarms";
const SETTINGS_KEY = "alarm-manager.game-settings";
const PROGRESS_KEY = "alarm-manager.campaign-progress";
const RUN_KEY = "alarm-manager.current-run";
const alarmList = document.querySelector("#alarm-list");
const alarmCount = document.querySelector("#alarm-count");
const emptyState = document.querySelector("#empty-state");
const dialog = document.querySelector("#alarm-dialog");
const form = document.querySelector("#alarm-form");
const timeInput = document.querySelector("#alarm-time");
const labelInput = document.querySelector("#alarm-label");
const statusMessage = document.querySelector("#status-message");
const ringDialog = document.querySelector("#ring-dialog");
const ringLabel = document.querySelector("#ring-label");
const gameScreens = document.querySelectorAll("[data-game-screen]");
const canvas = document.querySelector("#game-canvas");
const context = canvas.getContext("2d");
const musicSetting = document.querySelector("#setting-music");
const sfxSetting = document.querySelector("#setting-sfx");
const musicVolumeSetting = document.querySelector("#setting-music-volume");
const sfxVolumeSetting = document.querySelector("#setting-sfx-volume");
const musicVolumeOutput = document.querySelector("#music-volume-output");
const sfxVolumeOutput = document.querySelector("#sfx-volume-output");
const motionSetting = document.querySelector("#setting-motion");
const exitDialog = document.querySelector("#exit-dialog");
const continueButton = document.querySelector("#continue-operation");
const touchControls = document.querySelector("#touch-controls");

let alarms = loadAlarms();
let ringingAlarmId = null;
let audioContext = null;
let musicGain = null;
let musicVoices = [];
let musicInterval = null;
let musicStep = 0;
let sirenOscillator = null;
let sirenGain = null;
let sirenInterval = null;
let sirenHighTone = false;
let activeScreen = "main-menu";
let settingsReturnScreen = "main-menu";
let selectedLevel = 1;
let gameSettings = loadGameSettings();
let campaignProgress = loadCampaignProgress();
let gameState = null;
let savedRun = null;
let pressedKeys = new Set();
let previousFrameTime = 0;
let gameFrameRequested = false;
let lastRunSaveSecond = -1;
const worldSize = { width: 960, height: 480 };

musicSetting.checked = gameSettings.musicEnabled;
sfxSetting.checked = gameSettings.sfxEnabled;
musicVolumeSetting.value = String(Math.round(gameSettings.musicVolume * 100));
sfxVolumeSetting.value = String(Math.round(gameSettings.sfxVolume * 100));
musicVolumeOutput.value = `${musicVolumeSetting.value}%`;
sfxVolumeOutput.value = `${sfxVolumeSetting.value}%`;
motionSetting.checked = gameSettings.reducedMotion;
document.documentElement.classList.toggle("reduce-motion", gameSettings.reducedMotion);

function showGameScreen(id) {
  const targetScreen = document.getElementById(id);
  if (!targetScreen || !targetScreen.hasAttribute("data-game-screen")) {
    console.error(`Unknown game screen: ${id}`);
    return;
  }

  if (activeScreen === "game-screen" && id !== "game-screen" &&
      gameState && gameState.status === "running") {
    saveCurrentRun();
  }
  for (const screen of gameScreens) {
    screen.hidden = screen !== targetScreen;
  }
  activeScreen = id;
  if (id === "level-select") renderLevelSelect();
  if (id === "main-menu") updateContinueButton();
  if (gameSettings.musicEnabled) startBackgroundMusic();
  if (id !== "game-screen") {
    pressedKeys.clear();
    for (const control of touchControls.querySelectorAll(".is-pressed")) {
      control.classList.remove("is-pressed");
    }
  }
  targetScreen.classList.remove("screen-enter");
  void targetScreen.offsetWidth;
  targetScreen.classList.add("screen-enter");
  const focusTarget = id === "game-screen"
    ? canvas
    : targetScreen.querySelector("h1, button:not([hidden])");
  if (focusTarget) {
    if (focusTarget.matches("h1") && !focusTarget.hasAttribute("tabindex")) {
      focusTarget.setAttribute("tabindex", "-1");
    }
    focusTarget.focus({ preventScroll: true });
  }
  if (id === "game-screen") {
    if (window.matchMedia("(max-width: 700px)").matches) {
      canvas.scrollIntoView({
        behavior: gameSettings.reducedMotion ? "auto" : "smooth",
        block: "center"
      });
    }
    if (gameState && gameState.alarmTier === "critical") startSiren();
    previousFrameTime = 0;
    window.requestAnimationFrame(resizeCanvas);
    if (!gameFrameRequested) {
      gameFrameRequested = true;
      window.requestAnimationFrame(gameLoop);
    }
  } else {
    stopSiren();
  }
}

function updateLevelLabels() {
  const definition = levelDefinitions[selectedLevel];
  const levelLabel = `LEVEL ${String(selectedLevel).padStart(2, "0")}`;
  document.querySelector("#current-level").textContent = levelLabel;
  document.querySelector("#pause-level").textContent = levelLabel;
  document.querySelector("#results-level").textContent = levelLabel;
  document.querySelector("#result-level-number").textContent = String(selectedLevel).padStart(2, "0");
  document.querySelector("#game-title").textContent = definition.heading;
  document.querySelector("#game-mission-brief").textContent = definition.brief;
}

function startLevel(level) {
  if (!levelDefinitions[level]) {
    console.error(`Unknown game level: ${level}`);
    return;
  }
  if (!isLevelUnlocked(level)) {
    statusMessage.textContent = `Complete level ${level - 1} to unlock ${levelDefinitions[level].name}.`;
    return;
  }
  clearSavedRun();
  selectedLevel = level;
  gameState = createLevelState(level);
  lastRunSaveSecond = -1;
  updateLevelLabels();
  renderMissionObjectives();
  updateGameHud();
  document.querySelector("#game-hint").textContent = interactionHint();
  saveCurrentRun();
  showGameScreen("game-screen");
}

for (const button of document.querySelectorAll("[data-screen-target]")) {
  button.addEventListener("click", () => {
    const target = button.dataset.screenTarget;
    if (target === "settings") {
      settingsReturnScreen = button.dataset.return || activeScreen;
      showGameScreen("settings-screen");
      return;
    }
    showGameScreen(target);
  });
}

for (const button of document.querySelectorAll("[data-start-level]")) {
  button.addEventListener("click", () => {
    startLevel(Number(button.dataset.startLevel));
  });
}
continueButton.addEventListener("click", continueSavedRun);
document.querySelector("#next-level").addEventListener("click", () => {
  startLevel(selectedLevel + 1);
});

document.querySelector("#settings-back").addEventListener("click", () => {
  showGameScreen(settingsReturnScreen);
});
document.querySelector("#settings-done").addEventListener("click", () => {
  showGameScreen(settingsReturnScreen);
});
document.querySelector("[data-restart-level]").addEventListener("click", () => {
  startLevel(selectedLevel);
});
document.querySelector("#retry-level").addEventListener("click", () => {
  startLevel(selectedLevel);
});
document.querySelector("#replay-campaign").addEventListener("click", () => {
  startLevel(1);
});
musicSetting.addEventListener("change", () => {
  gameSettings.musicEnabled = musicSetting.checked;
  saveGameSettings();
  if (gameSettings.musicEnabled) startBackgroundMusic();
  else stopBackgroundMusic();
});
sfxSetting.addEventListener("change", () => {
  gameSettings.sfxEnabled = sfxSetting.checked;
  saveGameSettings();
  if (!gameSettings.sfxEnabled) {
    stopSiren();
  } else if (activeScreen === "game-screen" && gameState && gameState.alarmTier === "critical") {
    startSiren();
  }
});
musicVolumeSetting.addEventListener("input", () => {
  gameSettings.musicVolume = Number(musicVolumeSetting.value) / 100;
  musicVolumeOutput.value = `${musicVolumeSetting.value}%`;
  updateAudioGain();
});
musicVolumeSetting.addEventListener("change", saveGameSettings);
sfxVolumeSetting.addEventListener("input", () => {
  gameSettings.sfxVolume = Number(sfxVolumeSetting.value) / 100;
  sfxVolumeOutput.value = `${sfxVolumeSetting.value}%`;
  updateAudioGain();
});
sfxVolumeSetting.addEventListener("change", saveGameSettings);
motionSetting.addEventListener("change", () => {
  gameSettings.reducedMotion = motionSetting.checked;
  document.documentElement.classList.toggle("reduce-motion", gameSettings.reducedMotion);
  saveGameSettings();
});
for (const button of document.querySelectorAll("[data-exit-game]")) {
  button.addEventListener("click", () => exitDialog.showModal());
}
touchControls.addEventListener("pointerdown", (event) => {
  const control = event.target.closest("[data-control-key]");
  if (!control || activeScreen !== "game-screen" || !gameState) return;
  event.preventDefault();
  pressedKeys.add(control.dataset.controlKey);
  control.classList.add("is-pressed");
  control.setPointerCapture(event.pointerId);
});
function releaseTouchControl(event) {
  const control = event.target.closest("[data-control-key]");
  if (!control) return;
  pressedKeys.delete(control.dataset.controlKey);
  control.classList.remove("is-pressed");
}
touchControls.addEventListener("pointerup", releaseTouchControl);
touchControls.addEventListener("pointercancel", releaseTouchControl);
touchControls.addEventListener("lostpointercapture", releaseTouchControl);
touchControls.addEventListener("click", (event) => {
  const action = event.target.closest("[data-control-action]");
  if (!action || activeScreen !== "game-screen") return;
  if (action.dataset.controlAction === "interact") interactWithWorld();
});
document.querySelector("#cancel-exit").addEventListener("click", () => exitDialog.close());
document.querySelector("#stay-in-game").addEventListener("click", () => exitDialog.close());
document.querySelector("#confirm-exit").addEventListener("click", () => {
  window.close();
  window.setTimeout(() => {
    if (!exitDialog.open) return;
    document.querySelector("#exit-fallback").hidden = false;
    document.querySelector("#confirm-exit").hidden = true;
  }, 150);
});

const levelDefinitions = {
  1: {
    name: "Training facility",
    heading: "Learn the facility. Get out clean.",
    brief: "MOVEMENT // ACCESS // BASIC PATROLS",
    description: "Learn movement and access, recover four training files, hack the practice terminal, and extract.",
    difficulty: "BEGINNER",
    duration: 210,
    requiresCard: true,
    requiresLaserShutdown: false,
    requiresSecurityShutdown: false,
    objectives: [
      { id: "access", label: "Acquire the access card", type: "card" },
      { id: "training-data", label: "Recover training data", type: "data" },
      { id: "practice-hack", label: "Hack the practice terminal", type: "terminals" },
      { id: "training-extract", label: "Reach extraction", type: "extraction" }
    ],
    cores: [[150, 100], [360, 380], [540, 110], [730, 190]],
    accessCard: { x: 130, y: 320 },
    terminals: [{ x: 850, y: 100, label: "PRACTICE TERMINAL" }],
    doors: [{ x: 480, y: 68, width: 26, height: 108, open: false, label: "SECURITY GATE" }],
    walls: [
      { x: 220, y: 65, width: 34, height: 170 },
      { x: 410, y: 245, width: 34, height: 170 },
      { x: 605, y: 70, width: 34, height: 165 },
      { x: 770, y: 250, width: 34, height: 150 }
    ],
    guards: [
      { from: { x: 310, y: 180 }, to: { x: 570, y: 180 }, speed: 72 },
      { from: { x: 660, y: 365 }, to: { x: 860, y: 365 }, speed: 62 }
    ],
    cameras: [],
    lasers: []
  },
  2: {
    name: "Security corridor",
    heading: "Break through the security corridor.",
    brief: "ADVANCED PATROLS // CAMERAS // LASER ARRAYS",
    description: "Outmaneuver advanced patrols, disable both laser arrays, recover five files, hack two relays, and extract.",
    difficulty: "ADVANCED",
    duration: 210,
    requiresCard: true,
    requiresLaserShutdown: true,
    requiresSecurityShutdown: false,
    objectives: [
      { id: "corridor-access", label: "Acquire the corridor access card", type: "card" },
      { id: "corridor-data", label: "Recover corridor data", type: "data" },
      { id: "laser-array", label: "Disable both laser arrays", type: "lasers" },
      { id: "relay-hacks", label: "Hack both security relays", type: "terminals" },
      { id: "corridor-extract", label: "Reach extraction", type: "extraction" }
    ],
    cores: [[120, 100], [300, 390], [475, 130], [650, 380], [840, 115]],
    accessCard: { x: 105, y: 350 },
    terminals: [
      { x: 500, y: 110, label: "NORTH RELAY" },
      { x: 850, y: 420, label: "SOUTH RELAY" }
    ],
    doors: [{ x: 610, y: 285, width: 26, height: 110, open: false, label: "CONTROL GATE" }],
    walls: [
      { x: 180, y: 90, width: 34, height: 220 },
      { x: 340, y: 245, width: 245, height: 32 },
      { x: 575, y: 75, width: 32, height: 150 },
      { x: 760, y: 250, width: 32, height: 150 }
    ],
    guards: [
      { from: { x: 270, y: 175 }, to: { x: 520, y: 175 }, speed: 86 },
      { from: { x: 670, y: 95 }, to: { x: 670, y: 405 }, speed: 66 },
      { from: { x: 800, y: 190 }, to: { x: 910, y: 190 }, speed: 72 }
    ],
    cameras: [
      { x: 265, y: 90, angle: Math.PI / 2, sweep: 0.75, sweepSpeed: 0.82 },
      { x: 700, y: 205, angle: Math.PI / 2, sweep: 0.9, sweepSpeed: 0.68 }
    ],
    lasers: [
      { from: { x: 275, y: 315 }, to: { x: 275, y: 425 }, control: { x: 315, y: 350 } },
      {
        from: { x: 650, y: 165 }, to: { x: 760, y: 165 }, control: { x: 790, y: 205 },
        moving: { railX: 0, railY: 62, speed: 0.95, phase: 1.1 }
      }
    ]
  },
  3: {
    name: "Final infiltration",
    heading: "Shut the facility down.",
    brief: "FINAL INFILTRATION // ENCRYPTED DATA // MAINFRAME",
    description: "Recover six encrypted fragments, hack three terminals, shut down the main security system, and extract.",
    difficulty: "EXPERT",
    duration: 270,
    requiresCard: false,
    requiresLaserShutdown: false,
    requiresSecurityShutdown: true,
    objectives: [
      { id: "vault-data", label: "Recover all encrypted data", type: "data" },
      { id: "vault-terminals", label: "Hack all three terminals", type: "terminals" },
      { id: "main-shutdown", label: "Shut down main security", type: "shutdown" },
      { id: "final-extract", label: "Escape the facility", type: "extraction" }
    ],
    cores: [[115, 115], [350, 145], [545, 385], [680, 110], [865, 370], [350, 400]],
    accessCard: null,
    terminals: [
      { x: 110, y: 205, label: "ARCHIVE TERMINAL" },
      { x: 520, y: 160, label: "ENCRYPTION TERMINAL" },
      { x: 850, y: 220, label: "VAULT TERMINAL" }
    ],
    securityShutdown: { x: 875, y: 100, label: "MAIN SECURITY CORE" },
    doors: [{ x: 500, y: 315, width: 26, height: 110, open: false, label: "VAULT GATE" }],
    walls: [
      { x: 155, y: 70, width: 32, height: 190 },
      { x: 265, y: 275, width: 220, height: 32 },
      { x: 425, y: 70, width: 32, height: 155 },
      { x: 600, y: 245, width: 230, height: 32 },
      { x: 760, y: 70, width: 32, height: 130 }
    ],
    guards: [
      { from: { x: 230, y: 105 }, to: { x: 380, y: 105 }, speed: 98 },
      { from: { x: 520, y: 350 }, to: { x: 860, y: 350 }, speed: 86 },
      { from: { x: 700, y: 95 }, to: { x: 700, y: 205 }, speed: 85 }
    ],
    cameras: [
      { x: 500, y: 105, angle: Math.PI / 2, sweep: 0.88, sweepSpeed: 0.94 },
      { x: 850, y: 305, angle: -Math.PI / 2, sweep: 0.72, sweepSpeed: 0.76 }
    ],
    lasers: [
      { from: { x: 535, y: 315 }, to: { x: 590, y: 315 }, control: { x: 555, y: 350 } },
      {
        from: { x: 820, y: 300 }, to: { x: 820, y: 410 }, control: { x: 870, y: 425 },
        moving: { railX: 36, railY: 0, speed: 1.2, phase: 0.6 }
      }
    ]
  }
};

function loadCampaignProgress() {
  const defaults = {
    highestUnlocked: 1,
    completedLevels: [],
    levelStats: {},
    totalPlayTime: 0,
    totalItemsCollected: 0
  };
  try {
    const savedProgress = localStorage.getItem(PROGRESS_KEY);
    if (!savedProgress) return defaults;
    const parsedProgress = JSON.parse(savedProgress);
    if (!parsedProgress || typeof parsedProgress !== "object") {
      throw new Error("Saved campaign progress is invalid.");
    }
    const hasCompletionRecord = Array.isArray(parsedProgress.completedLevels);
    const completedLevels = hasCompletionRecord
      ? [...new Set(parsedProgress.completedLevels.filter((level) =>
        Number.isInteger(level) && level >= 1 && level <= 3
      ))]
      : [];
    const inferredUnlocked = completedLevels.length
      ? Math.min(3, Math.max(...completedLevels) + 1)
      : 1;
    const levelStats = {};
    for (let level = 1; level <= 3; level += 1) {
      const savedStats = parsedProgress.levelStats && parsedProgress.levelStats[level];
      if (!savedStats || typeof savedStats !== "object") continue;
      levelStats[level] = {
        attempts: Number.isInteger(savedStats.attempts) ? Math.max(0, savedStats.attempts) : 0,
        completions: Number.isInteger(savedStats.completions) ? Math.max(0, savedStats.completions) : 0,
        bestTime: Number.isFinite(savedStats.bestTime) && savedStats.bestTime >= 0
          ? savedStats.bestTime : null,
        bestScore: Number.isFinite(savedStats.bestScore) ? Math.max(0, savedStats.bestScore) : 0,
        bestItems: Number.isInteger(savedStats.bestItems) ? Math.max(0, savedStats.bestItems) : 0,
        lastTime: Number.isFinite(savedStats.lastTime) ? Math.max(0, savedStats.lastTime) : 0,
        lastItems: Number.isInteger(savedStats.lastItems) ? Math.max(0, savedStats.lastItems) : 0,
        lastCompletedAt: typeof savedStats.lastCompletedAt === "string"
          ? savedStats.lastCompletedAt : null
      };
    }
    const legacyUnlocked = Number.isInteger(parsedProgress.highestUnlocked)
      ? Math.max(1, Math.min(3, parsedProgress.highestUnlocked))
      : 1;
    return {
      highestUnlocked: hasCompletionRecord ? inferredUnlocked : legacyUnlocked,
      completedLevels,
      levelStats,
      totalPlayTime: Number.isFinite(parsedProgress.totalPlayTime)
        ? Math.max(0, parsedProgress.totalPlayTime) : 0,
      totalItemsCollected: Number.isInteger(parsedProgress.totalItemsCollected)
        ? Math.max(0, parsedProgress.totalItemsCollected) : 0
    };
  } catch (error) {
    console.error("Could not read campaign progress.", error);
    statusMessage.textContent = "Campaign progress could not be loaded. Training facility is unlocked.";
    return defaults;
  }
}

function saveCampaignProgress() {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(campaignProgress));
  } catch (error) {
    console.error("Could not save campaign progress.", error);
    statusMessage.textContent = "Campaign progress could not be saved on this device.";
  }
}

function isLevelUnlocked(level) {
  return level >= 1 && level <= campaignProgress.highestUnlocked;
}

function completeCampaignLevel(level) {
  if (!campaignProgress.completedLevels.includes(level)) {
    campaignProgress.completedLevels.push(level);
  }
  campaignProgress.highestUnlocked = Math.min(3, Math.max(campaignProgress.highestUnlocked, level + 1));
}

function getCollectedItemCount() {
  if (!gameState) return 0;
  return gameState.cores.filter((core) => core.collected).length +
    Number(Boolean(gameState.accessCard && gameState.accessCard.collected));
}

function recordMissionResult(won) {
  const level = selectedLevel;
  const stats = campaignProgress.levelStats[level] || {
    attempts: 0,
    completions: 0,
    bestTime: null,
    bestScore: 0,
    bestItems: 0,
    lastTime: 0,
    lastItems: 0,
    lastCompletedAt: null
  };
  const items = getCollectedItemCount();
  stats.attempts += 1;
  stats.lastTime = gameState.elapsed;
  stats.lastItems = items;
  stats.bestItems = Math.max(stats.bestItems, items);
  campaignProgress.totalPlayTime += gameState.elapsed;
  campaignProgress.totalItemsCollected += items;

  if (won) {
    stats.completions += 1;
    stats.bestTime = stats.bestTime === null
      ? gameState.elapsed : Math.min(stats.bestTime, gameState.elapsed);
    stats.bestScore = Math.max(stats.bestScore, gameState.score);
    stats.lastCompletedAt = new Date().toISOString();
    completeCampaignLevel(level);
  }
  campaignProgress.levelStats[level] = stats;
  saveCampaignProgress();
  renderLevelSelect();
}

function renderLevelSelect() {
  const progressLabel = document.querySelector("#campaign-progress");
  if (!progressLabel) return;
  progressLabel.textContent =
    `${campaignProgress.completedLevels.length} / 3 MISSIONS COMPLETE`;
  const bestTime = Object.values(campaignProgress.levelStats)
    .map((stats) => stats.bestTime)
    .filter((time) => time !== null)
    .reduce((best, time) => Math.min(best, time), Infinity);
  document.querySelector("#campaign-record").textContent =
    `DATA SECURED ${String(campaignProgress.totalItemsCollected).padStart(2, "0")} · BEST ${
      Number.isFinite(bestTime) ? formatGameTime(bestTime) : "--:--"
    }`;
  for (const card of document.querySelectorAll("[data-start-level]")) {
    const level = Number(card.dataset.startLevel);
    const definition = levelDefinitions[level];
    if (!definition) continue;
    const completed = campaignProgress.completedLevels.includes(level);
    const unlocked = isLevelUnlocked(level);
    card.disabled = !unlocked;
    card.classList.toggle("is-locked", !unlocked);
    card.classList.toggle("is-complete", completed);
    card.querySelector(".level-name").textContent = definition.name;
    card.querySelector(".level-difficulty").textContent = definition.difficulty;
    card.querySelector(".level-description").textContent = definition.description;
    const levelStats = campaignProgress.levelStats[level];
    card.querySelector("[data-level-record]").textContent =
      `Best ${levelStats && levelStats.bestTime !== null
        ? formatGameTime(levelStats.bestTime) : "--:--"} · Items ${
        levelStats ? levelStats.bestItems : 0
      } · Runs ${levelStats ? levelStats.attempts : 0}`;
    card.querySelector("[data-level-state]").textContent = completed
      ? "COMPLETED"
      : unlocked ? "UNLOCKED" : "LOCKED";
    card.querySelector("[data-level-arrow]").hidden = !unlocked;
    card.setAttribute("aria-label", `${definition.name}, ${definition.difficulty}, ${
      completed ? "completed" : unlocked ? "unlocked" : "locked"
    }${unlocked ? "" : `. Complete level ${level - 1} to unlock.`}`);
  }
}

function getBestCampaignTime() {
  if (campaignProgress.completedLevels.length < 3) return null;
  const bestTimes = [1, 2, 3].map((level) => campaignProgress.levelStats[level]?.bestTime);
  if (bestTimes.some((time) => !Number.isFinite(time))) return null;
  return bestTimes.reduce((total, time) => total + time, 0);
}

function loadGameSettings() {
  const defaults = {
    musicEnabled: true,
    sfxEnabled: true,
    musicVolume: 0.42,
    sfxVolume: 0.58,
    reducedMotion: false
  };
  try {
    const savedSettings = localStorage.getItem(SETTINGS_KEY);
    if (!savedSettings) return defaults;
    const parsedSettings = JSON.parse(savedSettings);
    if (!parsedSettings || typeof parsedSettings !== "object") {
      throw new Error("Saved game settings are invalid.");
    }
    const legacySound = typeof parsedSettings.sound === "boolean" ? parsedSettings.sound : true;
    return {
      musicEnabled: typeof parsedSettings.musicEnabled === "boolean"
        ? parsedSettings.musicEnabled
        : legacySound,
      sfxEnabled: typeof parsedSettings.sfxEnabled === "boolean"
        ? parsedSettings.sfxEnabled
        : legacySound,
      musicVolume: typeof parsedSettings.musicVolume === "number"
        ? Math.max(0, Math.min(1, parsedSettings.musicVolume))
        : defaults.musicVolume,
      sfxVolume: typeof parsedSettings.sfxVolume === "number"
        ? Math.max(0, Math.min(1, parsedSettings.sfxVolume))
        : defaults.sfxVolume,
      reducedMotion: typeof parsedSettings.reducedMotion === "boolean"
        ? parsedSettings.reducedMotion
        : defaults.reducedMotion
    };
  } catch (error) {
    console.error("Could not read game settings.", error);
    statusMessage.textContent = "Game settings could not be loaded. Default settings are active.";
    return defaults;
  }
}

function saveGameSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(gameSettings));
  } catch (error) {
    console.error("Could not save game settings.", error);
    statusMessage.textContent = "Game settings could not be saved on this device.";
  }
}

function createLevelState(level) {
  const definition = levelDefinitions[level];
  return {
    level,
    elapsed: 0,
    remainingTime: definition.duration,
    alarmPercent: 0,
    alarmTier: "safe",
    lastDisplayedAlarm: 0,
    guardDetected: false,
    guardAlerted: false,
    cameraDetected: false,
    laserWarning: false,
    laserContact: false,
    lastAlertSource: "",
    score: 0,
    status: "running",
    extracted: false,
    particles: [],
    requiresCard: definition.requiresCard,
    requiresLaserShutdown: definition.requiresLaserShutdown,
    requiresSecurityShutdown: definition.requiresSecurityShutdown,
    objectives: definition.objectives.map((objective) => ({ ...objective })),
    player: {
      x: 66,
      y: 240,
      radius: 13,
      speed: 225,
      stealthSpeed: 105,
      acceleration: 1400,
      vx: 0,
      vy: 0,
      facingX: 1,
      facingY: 0,
      health: 100,
      maxHealth: 100,
      invulnerability: 0,
      footstepTimer: 0,
      animationTime: 0,
      isStealth: false,
      isMoving: false
    },
    exit: { x: 900, y: 240, radius: 25 },
    cores: definition.cores.map(([x, y]) => ({ x, y, collected: false })),
    accessCard: definition.accessCard ? { ...definition.accessCard, collected: false } : null,
    terminals: definition.terminals.map((terminal) => ({ ...terminal, active: false })),
    securityShutdown: definition.securityShutdown
      ? { ...definition.securityShutdown, active: false }
      : null,
    walls: definition.walls,
    doors: definition.doors.map((door) => ({ ...door })),
    guards: definition.guards.map((guard) => ({
      ...guard,
      from: { ...guard.from },
      to: { ...guard.to },
      radius: 11,
      mode: "patrol",
      alerted: false,
      seesPlayer: false,
      suspicion: 0,
      lastKnown: null,
      searchTime: 0,
      animationTime: 0,
      progress: 0,
      direction: 1,
      facingAngle: Math.atan2(guard.to.y - guard.from.y, guard.to.x - guard.from.x),
      x: guard.from.x,
      y: guard.from.y
    })),
    cameras: definition.cameras.map((camera, index) => ({
      ...camera,
      label: camera.label || `CAMERA ${index + 1}`,
      baseAngle: camera.angle,
      halfAngle: 0.62,
      range: 190,
      phase: camera.phase || 0,
      disabled: false,
      detected: false,
      identified: false
    })),
    lasers: definition.lasers.map((laser, index) => ({
      ...laser,
      label: laser.label || `LASER ${index + 1}`,
      from: { ...laser.from },
      to: { ...laser.to },
      control: { ...laser.control },
      moving: laser.moving ? { ...laser.moving } : null,
      disabled: false,
      warning: false,
      hitCooldown: 0,
      currentFrom: { ...laser.from },
      currentTo: { ...laser.to }
    }))
  };
}

function formatGameTime(seconds) {
  const totalSeconds = Math.floor(seconds);
  const minutes = Math.floor(totalSeconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

function updateContinueButton() {
  continueButton.hidden = !savedRun;
  if (savedRun) {
    const collected = savedRun.cores.filter(Boolean).length;
    continueButton.textContent =
      `Continue level ${String(savedRun.level).padStart(2, "0")} · ${collected} data secured`;
  }
}

function isValidSavedRun(run) {
  const definition = levelDefinitions[run.level];
  const finite = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
  const booleansMatch = (values, expectedLength) =>
    Array.isArray(values) && values.length === expectedLength &&
    values.every((value) => typeof value === "boolean");
  const validPoint = (point) =>
    point && finite(point.x, 0, worldSize.width) && finite(point.y, 0, worldSize.height);

  if (!definition || !Number.isInteger(run.level) || !isLevelUnlocked(run.level) || run.version !== 1 ||
      run.status !== "running" || !finite(run.elapsed, 0, definition.duration) ||
      !finite(run.remainingTime, 0, definition.duration) ||
      !finite(run.alarmPercent, 0, 99.99) || !finite(run.score, 0, 100000) ||
      !run.player || !finite(run.player.x, 13, worldSize.width - 13) ||
      !finite(run.player.y, 13, worldSize.height - 13) ||
      !finite(run.player.health, 1, 100) || !finite(run.player.facingX, -1, 1) ||
      !finite(run.player.facingY, -1, 1) || typeof run.player.isStealth !== "boolean" ||
      !booleansMatch(run.cores, definition.cores.length) ||
      !booleansMatch(run.terminals, definition.terminals.length) ||
      !booleansMatch(run.doorsOpen, definition.doors.length) ||
      !booleansMatch(run.camerasDisabled, definition.cameras.length) ||
      !booleansMatch(run.lasersDisabled, definition.lasers.length) ||
      typeof run.accessCardCollected !== "boolean" ||
      (definition.securityShutdown && typeof run.securityShutdownActive !== "boolean") ||
      !Array.isArray(run.guards) || run.guards.length !== definition.guards.length) {
    return false;
  }

  return run.guards.every((guard) => guard &&
    validPoint(guard) &&
    finite(guard.progress, 0, 1) &&
    (guard.direction === 1 || guard.direction === -1) &&
    ["patrol", "chase", "search", "return"].includes(guard.mode) &&
    finite(guard.suspicion, 0, 1) &&
    finite(guard.searchTime, 0, 10) &&
    finite(guard.facingAngle, -Math.PI * 4, Math.PI * 4) &&
    (guard.lastKnown === null || validPoint(guard.lastKnown)) &&
    (guard.returnTarget === null ||
      (validPoint(guard.returnTarget) && finite(guard.returnTarget.progress, 0, 1))));
}

function loadSavedRun() {
  try {
    const serializedRun = localStorage.getItem(RUN_KEY);
    if (!serializedRun) return null;
    const run = JSON.parse(serializedRun);
    if (!run || typeof run !== "object" || !isValidSavedRun(run)) {
      throw new Error("Saved operation is invalid or no longer available.");
    }
    return run;
  } catch (error) {
    console.error("Could not load the saved operation.", error);
    statusMessage.textContent = "The saved operation could not be restored. Start a new mission.";
    try {
      localStorage.removeItem(RUN_KEY);
    } catch (clearError) {
      console.error("Could not clear the invalid saved operation.", clearError);
    }
    return null;
  }
}

function serializeCurrentRun() {
  return {
    version: 1,
    status: "running",
    level: selectedLevel,
    elapsed: gameState.elapsed,
    remainingTime: gameState.remainingTime,
    alarmPercent: gameState.alarmPercent,
    score: gameState.score,
    player: {
      x: gameState.player.x,
      y: gameState.player.y,
      health: gameState.player.health,
      facingX: gameState.player.facingX,
      facingY: gameState.player.facingY,
      isStealth: gameState.player.isStealth
    },
    cores: gameState.cores.map((core) => core.collected),
    accessCardCollected: Boolean(gameState.accessCard && gameState.accessCard.collected),
    terminals: gameState.terminals.map((terminal) => terminal.active),
    securityShutdownActive: Boolean(gameState.securityShutdown && gameState.securityShutdown.active),
    doorsOpen: gameState.doors.map((door) => door.open),
    guards: gameState.guards.map((guard) => ({
      x: guard.x,
      y: guard.y,
      progress: guard.progress,
      direction: guard.direction,
      mode: guard.mode,
      suspicion: guard.suspicion,
      lastKnown: guard.lastKnown,
      searchTime: guard.searchTime,
      facingAngle: guard.facingAngle,
      returnTarget: guard.returnTarget || null
    })),
    camerasDisabled: gameState.cameras.map((camera) => camera.disabled),
    lasersDisabled: gameState.lasers.map((laser) => laser.disabled)
  };
}

function saveCurrentRun() {
  if (!gameState || gameState.status !== "running") return;
  const snapshot = serializeCurrentRun();
  try {
    localStorage.setItem(RUN_KEY, JSON.stringify(snapshot));
    savedRun = snapshot;
    lastRunSaveSecond = Math.floor(gameState.elapsed);
    updateContinueButton();
  } catch (error) {
    console.error("Could not save the current operation.", error);
    statusMessage.textContent = "Current mission progress could not be saved on this device.";
  }
}

function clearSavedRun() {
  savedRun = null;
  lastRunSaveSecond = -1;
  updateContinueButton();
  try {
    localStorage.removeItem(RUN_KEY);
  } catch (error) {
    console.error("Could not clear the saved operation.", error);
    statusMessage.textContent = "The previous operation save could not be cleared.";
  }
}

function restoreSavedRun(run) {
  selectedLevel = run.level;
  gameState = createLevelState(selectedLevel);
  gameState.elapsed = run.elapsed;
  gameState.remainingTime = run.remainingTime;
  gameState.alarmPercent = run.alarmPercent;
  gameState.alarmTier = getAlarmTier(run.alarmPercent);
  gameState.lastDisplayedAlarm = Math.round(run.alarmPercent);
  gameState.score = run.score;
  gameState.player.x = run.player.x;
  gameState.player.y = run.player.y;
  gameState.player.health = run.player.health;
  gameState.player.facingX = run.player.facingX || 1;
  gameState.player.facingY = run.player.facingY || 0;
  gameState.player.isStealth = run.player.isStealth === true;
  gameState.cores.forEach((core, index) => {
    core.collected = run.cores[index];
  });
  if (gameState.accessCard) gameState.accessCard.collected = run.accessCardCollected;
  gameState.terminals.forEach((terminal, index) => {
    terminal.active = run.terminals[index];
  });
  if (gameState.securityShutdown) {
    gameState.securityShutdown.active = run.securityShutdownActive;
  }
  gameState.doors.forEach((door, index) => {
    door.open = run.doorsOpen[index];
  });
  gameState.guards.forEach((guard, index) => {
    const savedGuard = run.guards[index];
    Object.assign(guard, savedGuard);
    if (guard.mode === "return" && !guard.returnTarget) {
      guard.returnTarget = projectGuardOntoRoute(guard);
    }
  });
  gameState.cameras.forEach((camera, index) => {
    camera.disabled = run.camerasDisabled[index];
  });
  gameState.lasers.forEach((laser, index) => {
    laser.disabled = run.lasersDisabled[index];
  });
  updateLevelLabels();
  renderMissionObjectives();
  updateGameHud();
  document.querySelector("#game-hint").textContent = interactionHint();
  lastRunSaveSecond = Math.floor(gameState.elapsed);
}

function continueSavedRun() {
  if (!savedRun || !isValidSavedRun(savedRun)) {
    clearSavedRun();
    statusMessage.textContent = "No resumable operation is available. Choose a mission to start.";
    return;
  }
  restoreSavedRun(savedRun);
  showGameScreen("game-screen");
}

savedRun = loadSavedRun();
updateContinueButton();

function updateGameHud() {
  if (!gameState) return;
  const collected = gameState.cores.filter((core) => core.collected).length;
  const player = gameState.player;
  const healthDisplay = document.querySelector("#game-health");
  const modeDisplay = document.querySelector("#game-mode");
  document.querySelector("#game-data").textContent = `${collected} / ${gameState.cores.length}`;
  document.querySelector("#game-score").textContent = String(gameState.score).padStart(3, "0");
  const timer = document.querySelector("#game-timer");
  timer.textContent = formatGameTime(gameState.remainingTime);
  timer.classList.toggle("is-danger", gameState.remainingTime <= 20);
  document.querySelector("#game-card").textContent = gameState.requiresCard
    ? gameState.accessCard.collected ? "1 / 1" : "0 / 1"
    : "N/A";
  const activeTerminals = gameState.terminals.filter((terminal) => terminal.active).length;
  document.querySelector("#game-terminal").textContent =
    `${activeTerminals} / ${gameState.terminals.length}`;
  document.querySelector("#game-cameras").textContent =
    `${gameState.cameras.filter((camera) => !camera.disabled).length} / ${gameState.cameras.length}`;
  document.querySelector("#game-lasers").textContent =
    `${gameState.lasers.filter((laser) => !laser.disabled).length} / ${gameState.lasers.length}`;
  healthDisplay.textContent = `${player.health}%`;
  healthDisplay.classList.toggle("is-warning", player.health <= 50 && player.health > 25);
  healthDisplay.classList.toggle("is-danger", player.health <= 25);
  document.querySelector("#game-speed").textContent = String(
    Math.round(player.isStealth ? player.stealthSpeed : player.speed)
  );
  modeDisplay.textContent = player.isStealth ? "STEALTH" : "ACTIVE";
  modeDisplay.classList.toggle("is-stealth", player.isStealth);
  updateMissionObjectives();
  updateAlarmHud();
}

function renderMissionObjectives() {
  const list = document.querySelector("#objective-list");
  list.replaceChildren();
  for (const [index, objective] of gameState.objectives.entries()) {
    const row = document.createElement("li");
    row.id = `objective-${objective.id}`;
    const number = document.createElement("span");
    number.className = "objective-index";
    number.textContent = String(index + 1).padStart(2, "0");
    const label = document.createElement("span");
    label.className = "objective-name";
    label.textContent = objective.label;
    const status = document.createElement("strong");
    status.id = `objective-status-${objective.id}`;
    row.append(number, label, status);
    list.append(row);
  }
}

function areAllDataCollected() {
  return gameState.cores.every((core) => core.collected);
}

function areTerminalPrerequisitesMet() {
  return (!gameState.requiresCard || gameState.accessCard.collected) && areAllDataCollected();
}

function areAllTerminalsHacked() {
  return gameState.terminals.every((terminal) => terminal.active);
}

function areAllLasersDisabled() {
  return gameState.lasers.every((laser) => laser.disabled);
}

function isSecurityShutdownReady() {
  return gameState.securityShutdown && areAllDataCollected() && areAllTerminalsHacked();
}

function isMissionReadyForExtraction() {
  if (!areTerminalPrerequisitesMet() || !areAllTerminalsHacked()) return false;
  if (gameState.requiresLaserShutdown && !areAllLasersDisabled()) return false;
  if (gameState.requiresSecurityShutdown && !gameState.securityShutdown.active) return false;
  return true;
}

function isObjectiveComplete(objective) {
  if (objective.type === "card") return Boolean(gameState.accessCard && gameState.accessCard.collected);
  if (objective.type === "data") return areAllDataCollected();
  if (objective.type === "terminals") return areAllTerminalsHacked();
  if (objective.type === "lasers") return areAllLasersDisabled();
  if (objective.type === "shutdown") return Boolean(gameState.securityShutdown && gameState.securityShutdown.active);
  return objective.type === "extraction" && gameState.extracted;
}

function getObjectiveStatus(objective) {
  if (objective.type === "card") return gameState.accessCard.collected ? "ACQUIRED" : "SEARCH";
  if (objective.type === "data") {
    return `${gameState.cores.filter((core) => core.collected).length} / ${gameState.cores.length}`;
  }
  if (objective.type === "terminals") {
    const active = gameState.terminals.filter((terminal) => terminal.active).length;
    return `${active} / ${gameState.terminals.length}`;
  }
  if (objective.type === "lasers") {
    const disabled = gameState.lasers.filter((laser) => laser.disabled).length;
    return `${disabled} / ${gameState.lasers.length}`;
  }
  if (objective.type === "shutdown") {
    return gameState.securityShutdown.active
      ? "SHUT DOWN" : isSecurityShutdownReady() ? "READY" : "LOCKED";
  }
  if (objective.type === "extraction") {
    return gameState.extracted ? "COMPLETE" : isMissionReadyForExtraction() ? "READY" : "LOCKED";
  }
  return "LOCKED";
}

function updateMissionObjectives() {
  if (!gameState) return;
  for (const objective of gameState.objectives) {
    const row = document.querySelector(`#objective-${objective.id}`);
    const complete = isObjectiveComplete(objective);
    row.classList.toggle("is-complete", complete);
    row.classList.toggle("is-ready", !complete && getObjectiveStatus(objective) === "READY");
    document.querySelector(`#objective-status-${objective.id}`).textContent =
      getObjectiveStatus(objective);
  }
  document.querySelector("#objective-summary").textContent =
    `${gameState.objectives.filter(isObjectiveComplete).length} / ${gameState.objectives.length} complete`;
}

function getAlarmTier(percent) {
  if (percent >= 100) return "mission-failed";
  if (percent >= 76) return "critical";
  if (percent >= 51) return "dangerous";
  if (percent >= 26) return "suspicious";
  return "safe";
}

function updateAlarmHud() {
  if (!gameState) return;
  const percent = Math.max(0, Math.min(100, Math.round(gameState.alarmPercent)));
  const tier = gameState.alarmTier;
  const tierLabels = {
    safe: "SAFE",
    suspicious: "SUSPICIOUS",
    dangerous: "DANGEROUS",
    critical: "CRITICAL",
    "mission-failed": "MISSION FAILED"
  };
  const warnings = {
    safe: "Security clear. Stay out of patrol detection zones.",
    suspicious: "Suspicious activity detected. Break line of sight to let the alarm fall; Shift reduces detection range.",
    dangerous: "Dangerous security response. Find cover and let the alarm fall.",
    critical: "Critical security response. Break line of sight immediately.",
    "mission-failed": "Mission failed. Security lockdown has been triggered."
  };
  let alertSource = "none";
  let warningText = warnings[tier];
  let warningTier = tier;
  if (gameState.laserContact) {
    alertSource = "laser-contact";
    warningText = "LASER CONTACT. Move off the beam and disable it at the marked control.";
    warningTier = "critical";
  } else if (gameState.laserWarning) {
    alertSource = "laser-warning";
    warningText = "LASER WARNING. A live beam is close; use E at its marked control to disable it.";
    warningTier = "dangerous";
  } else if (gameState.cameraDetected) {
    alertSource = "camera";
    warningText = "CAMERA IDENTIFIED YOU. Break line of sight or get close and disable the camera with E.";
    warningTier = "dangerous";
  } else if (gameState.guardDetected) {
    alertSource = "guard-sighting";
    warningText = "GUARD HAS VISUAL CONTACT. Break line of sight before the patrol closes in.";
    warningTier = "dangerous";
  } else if (gameState.guardAlerted) {
    alertSource = "guard-search";
    warningText = "GUARD IS SEARCHING YOUR LAST KNOWN POSITION. Move carefully and stay out of sight.";
    warningTier = "suspicious";
  }
  document.querySelector("#alarm-state-badge").dataset.tier = tier;
  document.querySelector("#alarm-state-label").textContent = tierLabels[tier];
  document.querySelector("#alarm-percent").textContent = `${percent}%`;
  const hudPercent = document.querySelector("#alarm-percent-hud");
  hudPercent.textContent = `${percent}%`;
  for (const alarmTier of ["suspicious", "dangerous", "critical", "mission-failed"]) {
    hudPercent.classList.toggle(`alarm-${alarmTier}`, tier === alarmTier);
  }
  const meter = document.querySelector("#alarm-meter");
  meter.dataset.tier = tier;
  meter.setAttribute("aria-valuenow", String(percent));
  meter.setAttribute("aria-valuetext", `${tierLabels[tier]}, ${percent} percent`);
  document.querySelector("#alarm-meter-fill").style.width = `${percent}%`;
  const warning = document.querySelector("#alarm-warning");
  warning.dataset.tier = warningTier;
  warning.textContent = warningText;
  gameState.lastAlertSource = alertSource;
}

function syncAlarmState() {
  if (!gameState) return false;
  const percent = Math.max(0, Math.min(100, gameState.alarmPercent));
  gameState.alarmPercent = percent;
  const displayedPercent = Math.round(percent);
  const previousTier = gameState.alarmTier;
  const nextTier = getAlarmTier(percent);
  const changed = nextTier !== previousTier;
  gameState.alarmTier = nextTier;

  const alertSource = gameState.laserContact ? "laser-contact"
    : gameState.laserWarning ? "laser-warning"
      : gameState.cameraDetected ? "camera"
        : gameState.guardDetected ? "guard-sighting"
          : gameState.guardAlerted ? "guard-search" : "none";
  if (changed || displayedPercent !== gameState.lastDisplayedAlarm ||
      alertSource !== gameState.lastAlertSource) {
    gameState.lastDisplayedAlarm = displayedPercent;
    updateAlarmHud();
  }
  if (changed) {
    if (nextTier === "critical") startSiren();
    else if (previousTier === "critical") stopSiren();
    if (nextTier === "suspicious") playGameTone(540, 0.1);
    if (nextTier === "dangerous") playGameTone(410, 0.14);
  }
  if (nextTier === "mission-failed") {
    finishGame(false, "alarm");
    return false;
  }
  return true;
}

function increaseAlarm(amount) {
  if (!gameState || gameState.status !== "running") return false;
  gameState.alarmPercent += amount;
  return syncAlarmState();
}

function movePlayer(deltaX, deltaY) {
  const player = gameState.player;
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(deltaX), Math.abs(deltaY)) / 5));
  const stepX = deltaX / steps;
  const stepY = deltaY / steps;
  let blockedX = false;
  let blockedY = false;

  for (let step = 0; step < steps; step += 1) {
    const rawX = player.x + stepX;
    const nextX = Math.max(player.radius, Math.min(worldSize.width - player.radius, rawX));
    if (nextX !== rawX || collidesWithWall(nextX, player.y, player.radius)) {
      blockedX = true;
    } else {
      player.x = nextX;
    }

    const rawY = player.y + stepY;
    const nextY = Math.max(player.radius, Math.min(worldSize.height - player.radius, rawY));
    if (nextY !== rawY || collidesWithWall(player.x, nextY, player.radius)) {
      blockedY = true;
    } else {
      player.y = nextY;
    }
  }

  if (blockedX) player.vx = 0;
  if (blockedY) player.vy = 0;
}

function collidesWithWall(x, y, radius) {
  const blockedByWall = gameState.walls.some((wall) => circleOverlapsRectangle(x, y, radius, wall));
  const blockedByDoor = gameState.doors.some((door) =>
    !door.open && circleOverlapsRectangle(x, y, radius, door)
  );
  return blockedByWall || blockedByDoor;
}

function circleOverlapsRectangle(x, y, radius, rectangle) {
  const nearestX = Math.max(rectangle.x, Math.min(x, rectangle.x + rectangle.width));
  const nearestY = Math.max(rectangle.y, Math.min(y, rectangle.y + rectangle.height));
  const distanceX = x - nearestX;
  const distanceY = y - nearestY;
  return distanceX * distanceX + distanceY * distanceY < radius * radius;
}

function distanceToRectangle(x, y, rectangle) {
  const nearestX = Math.max(rectangle.x, Math.min(x, rectangle.x + rectangle.width));
  const nearestY = Math.max(rectangle.y, Math.min(y, rectangle.y + rectangle.height));
  return Math.hypot(x - nearestX, y - nearestY);
}

function approach(current, target, maximumChange) {
  return current < target
    ? Math.min(current + maximumChange, target)
    : Math.max(current - maximumChange, target);
}

function interactionHint() {
  const player = gameState.player;
  const cardDistance = gameState.accessCard
    ? Math.hypot(player.x - gameState.accessCard.x, player.y - gameState.accessCard.y)
    : Infinity;
  if (gameState.requiresCard && !gameState.accessCard.collected && cardDistance < player.radius + 24) {
    return "E ACQUIRE ACCESS CARD";
  }

  const nearbyCore = gameState.cores.find((core) =>
    !core.collected && Math.hypot(player.x - core.x, player.y - core.y) < player.radius + 22
  );
  if (nearbyCore) return "MOVE OVER TO RECOVER ENCRYPTED DATA";

  const nearbyLaserControl = gameState.lasers.find((laser) =>
    !laser.disabled && Math.hypot(player.x - laser.control.x, player.y - laser.control.y) < player.radius + 42
  );
  if (nearbyLaserControl) return `E DISABLE ${nearbyLaserControl.label}`;

  const nearbyCamera = gameState.cameras.find((camera) =>
    !camera.disabled && Math.hypot(player.x - camera.x, player.y - camera.y) < player.radius + 42
  );
  if (nearbyCamera) return `E DISABLE ${nearbyCamera.label}`;
  if (gameState.laserWarning) return "LASER WARNING · MOVE CLEAR OR DISABLE AT THE MARKED CONTROL";

  const nearbyTerminal = gameState.terminals.find((terminal) =>
    Math.hypot(player.x - terminal.x, player.y - terminal.y) < player.radius + 38
  );
  if (nearbyTerminal) {
    return nearbyTerminal.active
      ? `${nearbyTerminal.label} HACKED`
      : areTerminalPrerequisitesMet()
        ? `E HACK ${nearbyTerminal.label}`
        : gameState.requiresCard && !gameState.accessCard.collected
          ? "TERMINAL LOCKED · ACCESS CARD REQUIRED"
          : "TERMINAL LOCKED · RECOVER ALL ENCRYPTED DATA";
  }

  if (gameState.securityShutdown &&
      Math.hypot(player.x - gameState.securityShutdown.x, player.y - gameState.securityShutdown.y) < player.radius + 42) {
    return gameState.securityShutdown.active
      ? "MAIN SECURITY OFFLINE · REACH EXTRACTION"
      : isSecurityShutdownReady()
        ? `E SHUT DOWN ${gameState.securityShutdown.label}`
        : "MAIN SECURITY LOCKED · HACK ALL TERMINALS FIRST";
  }

  const nearbyDoor = gameState.doors.find((door) => distanceToRectangle(player.x, player.y, door) < 52);
  if (nearbyDoor) {
    return nearbyDoor.open
      ? `E CLOSE ${nearbyDoor.label}`
      : !gameState.requiresCard || gameState.accessCard.collected
        ? `E OPEN ${nearbyDoor.label}`
        : "ACCESS CARD REQUIRED FOR GATE";
  }

  const distanceToExit = Math.hypot(player.x - gameState.exit.x, player.y - gameState.exit.y);
  if (distanceToExit < gameState.exit.radius + 38) {
    return isMissionReadyForExtraction()
      ? "E ACTIVATE EXTRACTION"
      : "EXTRACTION LOCKED · COMPLETE ALL MISSION OBJECTIVES";
  }

  return isMissionReadyForExtraction()
    ? "MISSION READY · REACH EXTRACTION AND PRESS E"
    : "E INTERACT · HOLD SHIFT TO MOVE STEALTHILY";
}

function collectCore(core) {
  if (!gameState || gameState.status !== "running" || core.collected) return false;
  core.collected = true;
  gameState.score += 100;
  spawnParticles(core.x, core.y, "#48e49a", 16);
  updateGameHud();
  saveCurrentRun();
  playGameTone(760, 0.12);
  document.querySelector("#game-hint").textContent =
    "Encrypted data secured. Keep clear of the patrols.";
  return true;
}

function interactWithWorld() {
  if (activeScreen !== "game-screen" || !gameState || gameState.status !== "running") return;
  const player = gameState.player;
  const distanceToCard = gameState.accessCard
    ? Math.hypot(player.x - gameState.accessCard.x, player.y - gameState.accessCard.y)
    : Infinity;
  if (gameState.requiresCard && !gameState.accessCard.collected && distanceToCard < player.radius + 24) {
    gameState.accessCard.collected = true;
    gameState.score += 50;
    spawnParticles(gameState.accessCard.x, gameState.accessCard.y, "#71efff", 12);
    updateGameHud();
    saveCurrentRun();
    playGameTone(920, 0.14);
    document.querySelector("#game-hint").textContent =
      "Access card acquired. Security gates are now available.";
    return;
  }

  const nearbyCore = gameState.cores.find((core) =>
    !core.collected && Math.hypot(player.x - core.x, player.y - core.y) < player.radius + 22
  );
  if (nearbyCore) {
    collectCore(nearbyCore);
    return;
  }

  const nearbyLaserControl = gameState.lasers.find((laser) =>
    !laser.disabled && Math.hypot(player.x - laser.control.x, player.y - laser.control.y) < player.radius + 42
  );
  if (nearbyLaserControl) {
    nearbyLaserControl.disabled = true;
    spawnParticles(nearbyLaserControl.control.x, nearbyLaserControl.control.y, "#48e49a", 10);
    updateGameHud();
    saveCurrentRun();
    playGameTone(640, 0.14);
    document.querySelector("#game-hint").textContent =
      `${nearbyLaserControl.label} disabled. The beam is safe to cross.`;
    return;
  }

  const nearbyCamera = gameState.cameras.find((camera) =>
    !camera.disabled && Math.hypot(player.x - camera.x, player.y - camera.y) < player.radius + 42
  );
  if (nearbyCamera) {
    nearbyCamera.disabled = true;
    nearbyCamera.detected = false;
    spawnParticles(nearbyCamera.x, nearbyCamera.y, "#48e49a", 10);
    updateGameHud();
    saveCurrentRun();
    playGameTone(480, 0.14);
    document.querySelector("#game-hint").textContent =
      `${nearbyCamera.label} disabled. Its detection cone is offline.`;
    return;
  }

  const nearbyTerminal = gameState.terminals.find((terminal) =>
    Math.hypot(player.x - terminal.x, player.y - terminal.y) < player.radius + 38
  );
  if (nearbyTerminal) {
    if (!areTerminalPrerequisitesMet()) {
      document.querySelector("#game-hint").textContent =
        gameState.requiresCard && !gameState.accessCard.collected
          ? "Terminal locked. Find the access card first."
          : "Terminal locked. Recover every encrypted data fragment first.";
      return;
    }
    if (nearbyTerminal.active) {
      document.querySelector("#game-hint").textContent = `${nearbyTerminal.label} already hacked.`;
      return;
    }
    nearbyTerminal.active = true;
    gameState.score += 200;
    spawnParticles(nearbyTerminal.x, nearbyTerminal.y, "#71efff", 14);
    updateGameHud();
    saveCurrentRun();
    playGameTone(850, 0.12, 0.75);
    window.setTimeout(() => playGameTone(1120, 0.16, 0.75), 130);
    document.querySelector("#game-hint").textContent =
      `${nearbyTerminal.label} hacked. ${gameState.terminals.filter((terminal) => !terminal.active).length} terminal(s) remain.`;
    return;
  }

  if (gameState.securityShutdown &&
      Math.hypot(player.x - gameState.securityShutdown.x, player.y - gameState.securityShutdown.y) < player.radius + 42) {
    if (!isSecurityShutdownReady()) {
      document.querySelector("#game-hint").textContent =
        "Main security remains locked. Recover the encrypted data and hack all three terminals.";
      return;
    }
    if (gameState.securityShutdown.active) {
      document.querySelector("#game-hint").textContent = "Main security is already offline. Proceed to extraction.";
      return;
    }
    gameState.securityShutdown.active = true;
    for (const camera of gameState.cameras) {
      camera.disabled = true;
      camera.detected = false;
    }
    for (const laser of gameState.lasers) {
      laser.disabled = true;
      laser.warning = false;
    }
    gameState.cameraDetected = false;
    gameState.laserContact = false;
    gameState.laserWarning = false;
    gameState.score += 350;
    spawnParticles(gameState.securityShutdown.x, gameState.securityShutdown.y, "#48e49a", 24);
    updateGameHud();
    saveCurrentRun();
    playGameTone(180, 0.3, 0.8);
    window.setTimeout(() => playGameTone(110, 0.4, 0.8), 180);
    document.querySelector("#game-hint").textContent =
      "Main security shutdown complete. Reach extraction.";
    return;
  }

  const nearbyDoor = gameState.doors.find((door) =>
    distanceToRectangle(player.x, player.y, door) < 52
  );
  if (nearbyDoor) {
    if (gameState.requiresCard && !gameState.accessCard.collected) {
      if (!increaseAlarm(8)) return;
      document.querySelector("#game-hint").textContent =
        "ACCESS DENIED. Gate tampering raised the alarm. Find an access card.";
      saveCurrentRun();
      playGameTone(230, 0.15);
      return;
    }
    if (nearbyDoor.open && circleOverlapsRectangle(player.x, player.y, player.radius, nearbyDoor)) {
      document.querySelector("#game-hint").textContent = "Move clear of the doorway before closing it.";
      return;
    }
    nearbyDoor.open = !nearbyDoor.open;
    document.querySelector("#game-hint").textContent =
      `${nearbyDoor.label} ${nearbyDoor.open ? "OPEN" : "CLOSED"}.`;
    saveCurrentRun();
    playGameTone(nearbyDoor.open ? 620 : 260, 0.1);
    return;
  }

  const distanceToExit = Math.hypot(player.x - gameState.exit.x, player.y - gameState.exit.y);
  if (distanceToExit < gameState.exit.radius + 38) {
    if (!isMissionReadyForExtraction()) {
      document.querySelector("#game-hint").textContent =
        "Extraction locked. Complete every mission objective before calling the extraction team.";
      return;
    }
    finishGame(true);
    return;
  }

  document.querySelector("#game-hint").textContent =
    "Nothing in reach. Find the access card, encrypted data, or computer terminal.";
}

function getAudioContext() {
  try {
    const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextConstructor) return null;
    audioContext = audioContext || new AudioContextConstructor();
    if (audioContext.state === "suspended") {
      audioContext.resume().catch((error) => console.error("Could not resume game audio.", error));
    }
    return audioContext;
  } catch (error) {
    console.error("Could not initialize game audio.", error);
    return null;
  }
}

function playGameTone(frequency, duration, volumeScale = 1) {
  if (!gameSettings.sfxEnabled || gameSettings.sfxVolume === 0) return;
  try {
    const audio = getAudioContext();
    if (!audio) return;
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    gain.gain.value = 0.045 * gameSettings.sfxVolume * volumeScale;
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + duration);
  } catch (error) {
    console.error("Could not play a game sound.", error);
  }
}

function startBackgroundMusic() {
  if (!gameSettings.musicEnabled || musicGain) return;
  try {
    const audio = getAudioContext();
    if (!audio) return;
    musicGain = audio.createGain();
    musicGain.gain.value = gameSettings.musicVolume * 0.22;
    musicGain.connect(audio.destination);
    const voices = [
      { type: "sine", frequency: 55, volume: 0.16 },
      { type: "triangle", frequency: 110, volume: 0.07 },
      { type: "sine", frequency: 220, volume: 0.04 }
    ];
    musicVoices = voices.map((voice) => {
      const oscillator = audio.createOscillator();
      const voiceGain = audio.createGain();
      oscillator.type = voice.type;
      oscillator.frequency.value = voice.frequency;
      voiceGain.gain.value = voice.volume;
      oscillator.connect(voiceGain);
      voiceGain.connect(musicGain);
      oscillator.start();
      return { oscillator, gain: voiceGain };
    });
    const melody = [220, 246.94, 196, 174.61, 220, 164.81, 196, 246.94];
    musicStep = 0;
    musicInterval = window.setInterval(() => {
      if (!audioContext || !musicVoices[2]) return;
      musicStep = (musicStep + 1) % melody.length;
      musicVoices[2].oscillator.frequency.setTargetAtTime(
        melody[musicStep],
        audioContext.currentTime,
        0.28
      );
    }, 1350);
  } catch (error) {
    console.error("Could not start background music.", error);
    stopBackgroundMusic();
  }
}

function stopBackgroundMusic() {
  if (musicInterval !== null) {
    window.clearInterval(musicInterval);
    musicInterval = null;
  }
  for (const voice of musicVoices) {
    try {
      voice.oscillator.stop();
    } catch (error) {
      console.error("Could not stop a music voice cleanly.", error);
    }
    voice.oscillator.disconnect();
    voice.gain.disconnect();
  }
  musicVoices = [];
  if (musicGain) musicGain.disconnect();
  musicGain = null;
}

function updateAudioGain() {
  if (!audioContext) return;
  if (musicGain) {
    musicGain.gain.setTargetAtTime(
      gameSettings.musicVolume * 0.22,
      audioContext.currentTime,
      0.04
    );
  }
  if (sirenGain) {
    sirenGain.gain.setTargetAtTime(
      gameSettings.sfxEnabled ? gameSettings.sfxVolume * 0.032 : 0,
      audioContext.currentTime,
      0.04
    );
  }
}

function playFootstep(stealth) {
  playGameTone(stealth ? 88 : 126, 0.045, 0.18);
}

function playMissionJingle(won) {
  const notes = won ? [523.25, 659.25, 783.99, 1046.5] : [392, 329.63, 261.63, 196];
  for (const [index, frequency] of notes.entries()) {
    window.setTimeout(() => playGameTone(frequency, 0.18, 0.7), index * 135);
  }
}

function startSiren() {
  if (!gameSettings.sfxEnabled || sirenOscillator) return;
  try {
    const audio = getAudioContext();
    if (!audio) return;
    sirenOscillator = audio.createOscillator();
    sirenGain = audio.createGain();
    sirenOscillator.type = "sine";
    sirenOscillator.frequency.value = 520;
    sirenGain.gain.value = gameSettings.sfxVolume * 0.032;
    sirenOscillator.connect(sirenGain);
    sirenGain.connect(audio.destination);
    sirenOscillator.start();
    sirenInterval = window.setInterval(() => {
      if (!sirenOscillator || !audioContext) return;
      sirenHighTone = !sirenHighTone;
      sirenOscillator.frequency.setTargetAtTime(
        sirenHighTone ? 760 : 520,
        audioContext.currentTime,
        0.12
      );
    }, 420);
  } catch (error) {
    console.error("Could not start the security siren.", error);
    stopSiren();
  }
}

function stopSiren() {
  if (sirenInterval !== null) {
    window.clearInterval(sirenInterval);
    sirenInterval = null;
  }
  if (sirenOscillator) {
    try {
      sirenOscillator.stop();
    } catch (error) {
      console.error("Could not stop the security siren cleanly.", error);
    }
    sirenOscillator.disconnect();
    if (sirenGain) sirenGain.disconnect();
  }
  sirenOscillator = null;
  sirenGain = null;
  sirenHighTone = false;
}

function hasLineOfSight(fromX, fromY, toX, toY) {
  const distance = Math.hypot(toX - fromX, toY - fromY);
  const steps = Math.ceil(distance / 8);
  for (let step = 1; step < steps; step += 1) {
    const progress = step / steps;
    const x = fromX + (toX - fromX) * progress;
    const y = fromY + (toY - fromY) * progress;
    const blockedByWall = gameState.walls.some((wall) =>
      x > wall.x && x < wall.x + wall.width && y > wall.y && y < wall.y + wall.height
    );
    const blockedByDoor = gameState.doors.some((door) =>
      !door.open && x > door.x && x < door.x + door.width && y > door.y && y < door.y + door.height
    );
    if (blockedByWall || blockedByDoor) return false;
  }
  return true;
}

function isInVisionCone(fromX, fromY, facingAngle, range, halfAngle, toX, toY) {
  const deltaX = toX - fromX;
  const deltaY = toY - fromY;
  const distance = Math.hypot(deltaX, deltaY);
  if (distance > range) return false;
  const angleDifference = Math.atan2(
    Math.sin(Math.atan2(deltaY, deltaX) - facingAngle),
    Math.cos(Math.atan2(deltaY, deltaX) - facingAngle)
  );
  return Math.abs(angleDifference) <= halfAngle;
}

function routePointAt(guard, progress) {
  return {
    x: guard.from.x + (guard.to.x - guard.from.x) * progress,
    y: guard.from.y + (guard.to.y - guard.from.y) * progress
  };
}

function projectGuardOntoRoute(guard) {
  const routeX = guard.to.x - guard.from.x;
  const routeY = guard.to.y - guard.from.y;
  const routeLengthSquared = routeX * routeX + routeY * routeY;
  const progress = Math.max(0, Math.min(1,
    ((guard.x - guard.from.x) * routeX + (guard.y - guard.from.y) * routeY) / routeLengthSquared
  ));
  return { ...routePointAt(guard, progress), progress };
}

function moveGuardToward(guard, target, speed, deltaTime) {
  const deltaX = target.x - guard.x;
  const deltaY = target.y - guard.y;
  const distance = Math.hypot(deltaX, deltaY);
  if (distance < 1) return true;
  guard.facingAngle = Math.atan2(deltaY, deltaX);
  const step = Math.min(distance, speed * deltaTime);
  const nextX = guard.x + deltaX / distance * step;
  const nextY = guard.y + deltaY / distance * step;
  if (!collidesWithWall(nextX, nextY, guard.radius)) {
    guard.x = nextX;
    guard.y = nextY;
  } else {
    if (!collidesWithWall(nextX, guard.y, guard.radius)) guard.x = nextX;
    if (!collidesWithWall(guard.x, nextY, guard.radius)) guard.y = nextY;
  }
  return Math.hypot(target.x - guard.x, target.y - guard.y) < 12;
}

function updatePatrolGuard(guard, player, deltaTime) {
  const routeLength = Math.hypot(guard.to.x - guard.from.x, guard.to.y - guard.from.y);
  const detectionRadius = player.isStealth ? 88 : 154;
  const halfAngle = player.isStealth ? 0.62 : 0.82;
  const seesCandidate = isInVisionCone(
    guard.x,
    guard.y,
    guard.facingAngle,
    detectionRadius,
    halfAngle,
    player.x,
    player.y
  ) && hasLineOfSight(guard.x, guard.y, player.x, player.y);
  guard.suspicion = seesCandidate
    ? Math.min(1, guard.suspicion + deltaTime * (player.isStealth ? 1.8 : 3.2))
    : Math.max(0, guard.suspicion - deltaTime * 0.7);
  guard.detectionRadius = detectionRadius;
  guard.visionHalfAngle = halfAngle;
  guard.seesPlayer = seesCandidate && guard.suspicion >= 0.35;

  if (guard.seesPlayer) {
    if (guard.mode !== "chase") playGameTone(760, 0.12, 0.6);
    guard.mode = "chase";
    guard.lastKnown = { x: player.x, y: player.y };
    guard.searchTime = 3.8;
  } else if (guard.mode === "chase") {
    guard.mode = "search";
    guard.searchTime = 3.8;
  }

  if (guard.mode === "chase") {
    guard.facingAngle = Math.atan2(player.y - guard.y, player.x - guard.x);
    moveGuardToward(guard, player, guard.speed * 1.55, deltaTime);
  } else if (guard.mode === "search") {
    const reachedLastKnown = moveGuardToward(guard, guard.lastKnown, guard.speed * 1.15, deltaTime);
    guard.searchTime -= deltaTime;
    if (reachedLastKnown) {
      guard.facingAngle += deltaTime * 1.6;
    }
    if (guard.searchTime <= 0) {
      guard.mode = "return";
      guard.returnTarget = projectGuardOntoRoute(guard);
    }
  } else if (guard.mode === "return") {
    const reachedRoute = moveGuardToward(guard, guard.returnTarget, guard.speed * 1.1, deltaTime);
    if (reachedRoute) {
      guard.x = guard.returnTarget.x;
      guard.y = guard.returnTarget.y;
      guard.progress = guard.returnTarget.progress;
      guard.mode = "patrol";
    }
  } else {
    guard.progress += guard.direction * guard.speed * deltaTime / routeLength;
    if (guard.progress >= 1 || guard.progress <= 0) {
      guard.progress = Math.max(0, Math.min(1, guard.progress));
      guard.direction *= -1;
    }
    const routePosition = routePointAt(guard, guard.progress);
    guard.x = routePosition.x;
    guard.y = routePosition.y;
    guard.facingAngle = Math.atan2(guard.to.y - guard.from.y, guard.to.x - guard.from.x) +
      (guard.direction < 0 ? Math.PI : 0);
  }
  guard.alerted = guard.mode === "chase" || guard.mode === "search";
}

function updateCamera(camera, player) {
  camera.angle = camera.baseAngle +
    Math.sin(gameState.elapsed * camera.sweepSpeed + camera.phase) * camera.sweep;
  if (camera.disabled) {
    camera.detected = false;
    return;
  }
  const range = player.isStealth ? camera.range * 0.72 : camera.range;
  camera.detected = isInVisionCone(
    camera.x,
    camera.y,
    camera.angle,
    range,
    camera.halfAngle,
    player.x,
    player.y
  ) && hasLineOfSight(camera.x, camera.y, player.x, player.y);
  if (camera.detected && !camera.identified) playGameTone(880, 0.13, 0.65);
  if (camera.detected) camera.identified = true;
}

function updateLaser(laser, player, deltaTime) {
  laser.hitCooldown = Math.max(0, laser.hitCooldown - deltaTime);
  let offsetX = 0;
  let offsetY = 0;
  if (laser.moving) {
    const offset = Math.sin(gameState.elapsed * laser.moving.speed + laser.moving.phase) * 0.5 + 0.5;
    offsetX = laser.moving.railX * offset;
    offsetY = laser.moving.railY * offset;
  }
  laser.currentFrom = { x: laser.from.x + offsetX, y: laser.from.y + offsetY };
  laser.currentTo = { x: laser.to.x + offsetX, y: laser.to.y + offsetY };
  if (laser.disabled) {
    laser.warning = false;
    return false;
  }
  const distance = distanceToSegment(player.x, player.y, laser.currentFrom, laser.currentTo);
  laser.warning = distance <= player.radius + 32;
  const collision = distance <= player.radius + 3;
  if (collision && laser.hitCooldown === 0) {
    laser.hitCooldown = 0.85;
    player.health = Math.max(0, player.health - 15);
    spawnParticles(player.x, player.y, "#ff5269", 10);
    updateGameHud();
    playGameTone(150, 0.18);
  }
  return collision;
}

function distanceToSegment(x, y, start, end) {
  const segmentX = end.x - start.x;
  const segmentY = end.y - start.y;
  const lengthSquared = segmentX * segmentX + segmentY * segmentY;
  const projection = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1,
    ((x - start.x) * segmentX + (y - start.y) * segmentY) / lengthSquared
  ));
  return Math.hypot(x - (start.x + projection * segmentX), y - (start.y + projection * segmentY));
}

function spawnParticles(x, y, color, count) {
  if (!gameState || gameSettings.reducedMotion) return;
  for (let index = 0; index < count; index += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 24 + Math.random() * 86;
    const lifetime = 0.35 + Math.random() * 0.45;
    gameState.particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: lifetime,
      maxLife: lifetime,
      size: 1.5 + Math.random() * 2.5,
      color
    });
  }
}

function updateParticles(deltaTime) {
  if (!gameState || gameSettings.reducedMotion) return;
  for (const particle of gameState.particles) {
    particle.x += particle.vx * deltaTime;
    particle.y += particle.vy * deltaTime;
    particle.vx *= 1 - deltaTime * 2;
    particle.vy *= 1 - deltaTime * 2;
    particle.life -= deltaTime;
  }
  gameState.particles = gameState.particles.filter((particle) => particle.life > 0);
}

function updateGame(deltaTime) {
  if (!gameState || gameState.status !== "running") return;
  updateParticles(deltaTime);
  gameState.elapsed += deltaTime;
  gameState.remainingTime = Math.max(0, gameState.remainingTime - deltaTime);
  if (gameState.remainingTime === 0) {
    finishGame(false, "timeout");
    return;
  }
  const player = gameState.player;
  const wasStealth = player.isStealth;
  player.isStealth = pressedKeys.has("shift");
  player.invulnerability = Math.max(0, player.invulnerability - deltaTime);
  const targetSpeed = player.isStealth ? player.stealthSpeed : player.speed;
  const horizontal = Number(pressedKeys.has("arrowright") || pressedKeys.has("d")) -
    Number(pressedKeys.has("arrowleft") || pressedKeys.has("a"));
  const vertical = Number(pressedKeys.has("arrowdown") || pressedKeys.has("s")) -
    Number(pressedKeys.has("arrowup") || pressedKeys.has("w"));
  const length = Math.hypot(horizontal, vertical) || 1;
  const targetVelocityX = horizontal / length * targetSpeed;
  const targetVelocityY = vertical / length * targetSpeed;
  player.vx = approach(player.vx, targetVelocityX, player.acceleration * deltaTime);
  player.vy = approach(player.vy, targetVelocityY, player.acceleration * deltaTime);
  player.isMoving = Math.hypot(player.vx, player.vy) > 8;
  if (player.isMoving) {
    player.facingX = player.vx / Math.hypot(player.vx, player.vy);
    player.facingY = player.vy / Math.hypot(player.vx, player.vy);
  }
  player.animationTime += deltaTime * (player.isMoving ? 9 : 2);
  if (wasStealth !== player.isStealth) updateGameHud();
  movePlayer(player.vx * deltaTime, player.vy * deltaTime);
  const touchingCore = gameState.cores.find((core) =>
    !core.collected && Math.hypot(player.x - core.x, player.y - core.y) < player.radius + 10
  );
  if (touchingCore) collectCore(touchingCore);
  player.footstepTimer = Math.max(0, player.footstepTimer - deltaTime);
  if (player.isMoving && player.footstepTimer === 0) {
    playFootstep(player.isStealth);
    player.footstepTimer = player.isStealth ? 0.48 : 0.32;
  }

  for (const guard of gameState.guards) {
    updatePatrolGuard(guard, player, deltaTime);
    guard.animationTime += deltaTime * (guard.mode === "chase" ? 14 : guard.mode === "patrol" ? 8 : 4);
    const distanceToPlayer = Math.hypot(player.x - guard.x, player.y - guard.y);
    if (distanceToPlayer < player.radius + guard.radius && player.invulnerability === 0) {
      player.health = Math.max(0, player.health - 25);
      player.invulnerability = 1;
      spawnParticles(player.x, player.y, "#ff5269", 12);
      const distance = distanceToPlayer || 1;
      player.vx = (player.x - guard.x) / distance * 100;
      player.vy = (player.y - guard.y) / distance * 100;
      updateGameHud();
      playGameTone(180, 0.16);
      if (player.health === 0) {
        finishGame(false, "health");
        return;
      }
    }
  }

  for (const camera of gameState.cameras) updateCamera(camera, player);
  let laserContact = false;
  for (const laser of gameState.lasers) {
    laserContact = updateLaser(laser, player, deltaTime) || laserContact;
  }
  gameState.guardDetected = gameState.guards.some((guard) => guard.seesPlayer);
  gameState.guardAlerted = gameState.guards.some((guard) => guard.alerted);
  gameState.cameraDetected = gameState.cameras.some((camera) => camera.detected);
  gameState.laserWarning = gameState.lasers.some((laser) => laser.warning);
  gameState.laserContact = laserContact;
  if (player.health === 0) {
    finishGame(false, "health");
    return;
  }

  let alarmRate = gameState.guardDetected
    ? player.isStealth ? 9 : 23
    : gameState.guardAlerted ? 5 : 0;
  if (gameState.cameraDetected) alarmRate += player.isStealth ? 9 : 18;
  if (gameState.laserContact) alarmRate += 24;
  gameState.alarmPercent += alarmRate > 0 ? alarmRate * deltaTime : -14 * deltaTime;
  if (!syncAlarmState()) return;

  if (Math.floor(gameState.elapsed * 5) !== Math.floor((gameState.elapsed - deltaTime) * 5)) {
    document.querySelector("#game-hint").textContent = interactionHint();
  }

  if (Math.floor(gameState.elapsed) !== Math.floor(gameState.elapsed - deltaTime)) {
    updateGameHud();
    if (Math.floor(gameState.elapsed) !== lastRunSaveSecond) saveCurrentRun();
  }
}

function finishGame(won, failureReason = "detected") {
  if (!gameState || gameState.status !== "running") return;
  gameState.status = won ? "won" : "caught";
  if (won) {
    gameState.extracted = true;
    gameState.score += Math.max(0, 500 - Math.floor(gameState.elapsed * 5));
    spawnParticles(gameState.player.x, gameState.player.y, "#48e49a", 30);
  }
  recordMissionResult(won);
  clearSavedRun();
  stopSiren();
  playMissionJingle(won);

  const resultPanel = document.querySelector(".results-panel");
  const resultBadge = document.querySelector("#result-badge");
  const resultState = document.querySelector("#results-state");
  resultPanel.classList.toggle("is-failed", !won);
  resultBadge.classList.toggle("is-danger", !won);
  resultBadge.textContent = won ? "✓" : "!";
  resultState.classList.toggle("is-danger", !won);
  resultState.textContent = won ? "MISSION COMPLETE"
    : failureReason === "timeout" ? "TIME EXPIRED"
      : failureReason === "health" ? "AGENT DOWN" : "ALARM TRIGGERED";
  document.querySelector("#results-eyebrow").textContent = won ? "CLEAN EXTRACTION" : "MISSION FAILED";
  document.querySelector("#results-title").textContent = won ? "Mission complete."
    : failureReason === "timeout" ? "Time ran out."
      : failureReason === "health" ? "Your health reached zero." : "Security reached lockdown.";
  document.querySelector("#results-panel-copy").textContent = won
    ? `${levelDefinitions[selectedLevel].name} complete. All mission conditions met; extraction confirmed.`
      : failureReason === "timeout" ? "The operation window closed before extraction. Retry and move quickly."
        : failureReason === "health" ? "The patrol overwhelmed your agent. Retry and avoid direct contact."
          : "The alarm reached 100% and security locked down the facility. Retry with a stealthier route.";
  document.querySelector("#retry-level").textContent = won ? "Replay mission" : "Retry mission";
  document.querySelector("#next-level").hidden = !won || selectedLevel >= 3;
  updateGameHud();
  document.querySelector("#result-score").textContent = String(gameState.score).padStart(3, "0");
  document.querySelector("#result-time").textContent = formatGameTime(gameState.elapsed);
  document.querySelector("#result-items").textContent =
    `${getCollectedItemCount()} / ${gameState.cores.length + Number(gameState.requiresCard)}`;
  if (won && selectedLevel === 3) {
    document.querySelector("#victory-missions").textContent =
      `${campaignProgress.completedLevels.length} / 3`;
    document.querySelector("#victory-items").textContent =
      String(campaignProgress.totalItemsCollected).padStart(2, "0");
    const bestCampaignTime = getBestCampaignTime();
    document.querySelector("#victory-time").textContent =
      bestCampaignTime === null ? "--:--" : formatGameTime(bestCampaignTime);
    showGameScreen("victory-screen");
    return;
  }
  showGameScreen("results-screen");
}

let canvasScale = 1;
let canvasPixelRatio = 1;
let viewWorldWidth = worldSize.width;
let viewWorldHeight = worldSize.height;

function resizeCanvas() {
  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  canvasPixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  const pixelWidth = Math.round(bounds.width * canvasPixelRatio);
  const pixelHeight = Math.round(bounds.height * canvasPixelRatio);
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  canvasScale = Math.max(bounds.width / worldSize.width, bounds.height / worldSize.height);
  viewWorldWidth = bounds.width / canvasScale;
  viewWorldHeight = bounds.height / canvasScale;
}

function drawGame() {
  if (!gameState || !context) return;
  const cameraX = Math.max(
    0,
    Math.min(worldSize.width - viewWorldWidth, gameState.player.x - viewWorldWidth / 2)
  );
  const cameraY = Math.max(
    0,
    Math.min(worldSize.height - viewWorldHeight, gameState.player.y - viewWorldHeight / 2)
  );
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#07111d";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.setTransform(
    canvasPixelRatio * canvasScale,
    0,
    0,
    canvasPixelRatio * canvasScale,
    -canvasPixelRatio * cameraX * canvasScale,
    -canvasPixelRatio * cameraY * canvasScale
  );

  context.strokeStyle = "rgba(0, 204, 232, 0.07)";
  context.lineWidth = 1;
  for (let x = 0; x <= worldSize.width; x += 40) {
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x, worldSize.height);
    context.stroke();
  }
  for (let y = 0; y <= worldSize.height; y += 40) {
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(worldSize.width, y);
    context.stroke();
  }

  context.strokeStyle = "rgba(113, 239, 255, 0.24)";
  context.lineWidth = 2;
  context.strokeRect(12, 12, worldSize.width - 24, worldSize.height - 24);

  for (const wall of gameState.walls) {
    const gradient = context.createLinearGradient(wall.x, wall.y, wall.x + wall.width, wall.y + wall.height);
    gradient.addColorStop(0, "#142739");
    gradient.addColorStop(1, "#0b1725");
    context.fillStyle = gradient;
    context.fillRect(wall.x, wall.y, wall.width, wall.height);
    context.strokeStyle = "#235064";
    context.lineWidth = 2;
    context.strokeRect(wall.x, wall.y, wall.width, wall.height);
    context.fillStyle = "rgba(113, 239, 255, 0.22)";
    context.fillRect(wall.x + 5, wall.y + 7, 3, Math.max(10, wall.height - 14));
  }

  for (const door of gameState.doors) drawDoor(door);
  for (const camera of gameState.cameras) drawSecurityCamera(camera);
  for (const laser of gameState.lasers) drawLaser(laser);
  drawExtractionZone();
  if (gameState.accessCard && !gameState.accessCard.collected) drawAccessCard();
  for (const terminal of gameState.terminals) drawTerminal(terminal);
  if (gameState.securityShutdown) drawSecurityShutdown();
  for (const core of gameState.cores) {
    if (!core.collected) drawCore(core);
  }
  for (const guard of gameState.guards) drawGuard(guard);
  drawPlayer();
  drawParticleEffects();
  drawCanvasLabels(cameraX, cameraY);
}

function drawDoor(door) {
  context.fillStyle = door.open ? "rgba(0, 204, 232, 0.06)" : "rgba(255, 82, 105, 0.14)";
  context.fillRect(door.x, door.y, door.width, door.height);
  context.strokeStyle = door.open ? "#00cce8" : "#ff5269";
  context.lineWidth = 2;
  context.strokeRect(door.x, door.y, door.width, door.height);
  context.fillStyle = door.open ? "#00cce8" : "#ff8292";
  if (door.open) {
    context.fillRect(door.x + 2, door.y + 5, 4, door.height - 10);
    context.fillRect(door.x + door.width - 6, door.y + 5, 4, door.height - 10);
  } else {
    context.fillRect(door.x + 5, door.y + 5, door.width - 10, door.height - 10);
    context.fillStyle = "#07111d";
    context.beginPath();
    context.arc(door.x + door.width / 2, door.y + door.height / 2, 3, 0, Math.PI * 2);
    context.fill();
  }
}

function drawSecurityCamera(camera) {
  const range = gameState.player.isStealth ? camera.range * 0.72 : camera.range;
  if (!camera.disabled) {
    const color = camera.detected ? "255, 82, 105"
      : camera.identified ? "255, 177, 94" : "255, 105, 121";
    context.beginPath();
    context.moveTo(camera.x, camera.y);
    context.arc(
      camera.x,
      camera.y,
      range,
      camera.angle - camera.halfAngle,
      camera.angle + camera.halfAngle
    );
    context.closePath();
    context.fillStyle = `rgba(${color}, ${camera.detected ? 0.14 : camera.identified ? 0.075 : 0.055})`;
    context.fill();
    context.setLineDash([5, 6]);
    context.strokeStyle = `rgba(${color}, ${camera.detected ? 0.5 : camera.identified ? 0.32 : 0.2})`;
    context.lineWidth = 1;
    context.stroke();
    context.setLineDash([]);
  }

  context.save();
  context.translate(camera.x, camera.y);
  context.rotate(camera.angle);
  context.fillStyle = camera.disabled ? "#174538" : camera.detected ? "#ff5269" : "#7c3542";
  context.strokeStyle = camera.disabled ? "#48e49a" : "#ff8292";
  context.lineWidth = 2;
  context.fillRect(-9, -7, 18, 14);
  context.strokeRect(-9, -7, 18, 14);
  context.beginPath();
  context.arc(3, 0, 3.5, 0, Math.PI * 2);
  context.fillStyle = camera.disabled ? "#48e49a" : "#ffc2cb";
  context.fill();
  context.restore();
}

function drawLaser(laser) {
  const start = laser.currentFrom;
  const end = laser.currentTo;
  if (laser.moving) {
    context.setLineDash([4, 8]);
    context.strokeStyle = "rgba(255, 82, 105, 0.17)";
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(laser.from.x, laser.from.y);
    context.lineTo(laser.from.x + laser.moving.railX, laser.from.y + laser.moving.railY);
    context.moveTo(laser.to.x, laser.to.y);
    context.lineTo(laser.to.x + laser.moving.railX, laser.to.y + laser.moving.railY);
    context.stroke();
    context.setLineDash([]);
  }
  context.beginPath();
  context.moveTo(start.x, start.y);
  context.lineTo(end.x, end.y);
  context.lineWidth = laser.disabled ? 2 : 5;
  context.lineCap = "round";
  context.strokeStyle = laser.disabled ? "#315052" : laser.warning ? "#ffb15e" : "#ff5269";
  context.shadowBlur = laser.disabled || gameSettings.reducedMotion ? 0 : laser.warning ? 18 : 10;
  context.shadowColor = laser.warning ? "#ffb15e" : "#ff5269";
  if (laser.disabled) context.setLineDash([5, 6]);
  context.stroke();
  context.setLineDash([]);
  context.shadowBlur = 0;

  context.fillStyle = laser.disabled ? "#48e49a" : "#ffb15e";
  context.fillRect(laser.control.x - 7, laser.control.y - 7, 14, 14);
  context.strokeStyle = laser.disabled ? "#aaffd4" : "#ffe1ad";
  context.lineWidth = 1.5;
  context.strokeRect(laser.control.x - 7, laser.control.y - 7, 14, 14);
  context.fillStyle = "#07111d";
  context.font = "700 9px 'DM Sans', sans-serif";
  context.textAlign = "center";
  context.fillText(laser.disabled ? "✓" : "E", laser.control.x, laser.control.y + 3);
}

function drawExtractionZone() {
  const ready = isMissionReadyForExtraction();
  const pulse = gameSettings.reducedMotion ? 0 : Math.sin(gameState.elapsed * 3) * 2;
  const radius = gameState.exit.radius + pulse;
  context.beginPath();
  context.arc(gameState.exit.x, gameState.exit.y, radius + 8, 0, Math.PI * 2);
  context.fillStyle = ready ? "rgba(72, 228, 154, 0.10)" : "rgba(0, 204, 232, 0.08)";
  context.fill();
  context.beginPath();
  context.arc(gameState.exit.x, gameState.exit.y, radius, 0, Math.PI * 2);
  context.fillStyle = ready ? "rgba(72, 228, 154, 0.16)" : "rgba(0, 204, 232, 0.12)";
  context.fill();
  context.strokeStyle = ready ? "#48e49a" : "#71efff";
  context.lineWidth = 2;
  context.stroke();
  context.fillStyle = ready ? "#9bffd0" : "#9cf5ff";
  context.font = "700 9px 'DM Sans', sans-serif";
  context.textAlign = "center";
  context.fillText("EXIT", gameState.exit.x, gameState.exit.y + 3);
}

function drawAccessCard() {
  const card = gameState.accessCard;
  const pulse = gameSettings.reducedMotion ? 0 : Math.sin(gameState.elapsed * 3) * 1.5;
  context.save();
  context.translate(card.x, card.y);
  context.rotate(-0.15);
  context.shadowBlur = gameSettings.reducedMotion ? 0 : 14;
  context.shadowColor = "#71efff";
  context.fillStyle = "#0e7185";
  context.fillRect(-12 - pulse / 3, -8, 24 + pulse / 1.5, 16);
  context.shadowBlur = 0;
  context.strokeStyle = "#a4f6ff";
  context.lineWidth = 1.5;
  context.strokeRect(-12 - pulse / 3, -8, 24 + pulse / 1.5, 16);
  context.fillStyle = "#07111d";
  context.fillRect(-7, -3, 10, 2);
  context.fillRect(-7, 1, 15, 2);
  context.restore();
}

function drawTerminal(terminal) {
  const active = terminal.active;
  const glow = active ? "#48e49a" : "#71efff";
  context.save();
  context.translate(terminal.x, terminal.y);
  context.shadowBlur = gameSettings.reducedMotion ? 0 : 12;
  context.shadowColor = glow;
  context.fillStyle = active ? "#123c32" : "#102b3c";
  context.fillRect(-14, -20, 28, 40);
  context.shadowBlur = 0;
  context.strokeStyle = glow;
  context.lineWidth = 2;
  context.strokeRect(-14, -20, 28, 40);
  context.fillStyle = active ? "#48e49a" : "#00cce8";
  context.fillRect(-9, -14, 18, 12);
  context.fillStyle = active ? "#aaffd4" : "#b9f8ff";
  context.fillRect(-7, 4, 14, 2);
  context.fillRect(-5, 9, 10, 2);
  context.restore();
}

function drawSecurityShutdown() {
  const console = gameState.securityShutdown;
  const active = console.active;
  const color = active ? "#48e49a" : "#ff5269";
  context.save();
  context.translate(console.x, console.y);
  context.shadowBlur = gameSettings.reducedMotion ? 0 : 14;
  context.shadowColor = color;
  context.fillStyle = active ? "#123c32" : "#351725";
  context.fillRect(-18, -18, 36, 36);
  context.shadowBlur = 0;
  context.strokeStyle = color;
  context.lineWidth = 2;
  context.strokeRect(-18, -18, 36, 36);
  context.fillStyle = active ? "#aaffd4" : "#ff9eab";
  context.font = "700 14px 'DM Sans', sans-serif";
  context.textAlign = "center";
  context.fillText(active ? "✓" : "!", 0, 5);
  context.restore();
}

function drawCore(core) {
  const pulse = gameSettings.reducedMotion ? 0 : Math.sin(gameState.elapsed * 4 + core.x) * 2;
  context.save();
  context.translate(core.x, core.y);
  context.rotate(Math.PI / 4);
  context.shadowBlur = gameSettings.reducedMotion ? 0 : 18;
  context.shadowColor = "#48e49a";
  context.fillStyle = "#48e49a";
  context.fillRect(-8 - pulse / 3, -8 - pulse / 3, 16 + pulse / 1.5, 16 + pulse / 1.5);
  context.restore();
}

function drawGuard(guard) {
  context.beginPath();
  context.moveTo(guard.x, guard.y);
  context.arc(
    guard.x,
    guard.y,
    guard.detectionRadius || 88,
    guard.facingAngle - (guard.visionHalfAngle || 0.62),
    guard.facingAngle + (guard.visionHalfAngle || 0.62)
  );
  context.closePath();
  context.fillStyle = guard.alerted
    ? "rgba(255, 82, 105, 0.12)"
    : guard.suspicion > 0.05 ? "rgba(255, 177, 94, 0.09)" : "rgba(255, 82, 105, 0.035)";
  context.fill();
  context.setLineDash([5, 7]);
  context.strokeStyle = guard.alerted
    ? "rgba(255, 82, 105, 0.55)"
    : guard.suspicion > 0.05 ? "rgba(255, 177, 94, 0.36)" : "rgba(255, 82, 105, 0.18)";
  context.lineWidth = 1;
  context.stroke();
  context.setLineDash([]);

  const bob = gameSettings.reducedMotion ? 0 : Math.sin(guard.animationTime) * 1.4;
  context.fillStyle = "rgba(0, 0, 0, 0.38)";
  context.beginPath();
  context.ellipse(guard.x, guard.y + 5, 14, 8, 0, 0, Math.PI * 2);
  context.fill();
  context.beginPath();
  context.arc(guard.x, guard.y + bob, guard.radius, 0, Math.PI * 2);
  context.fillStyle = guard.alerted ? "#ff5269"
    : guard.suspicion > 0.05 ? "#d78a42" : "rgba(255, 82, 105, 0.6)";
  context.fill();
  context.strokeStyle = guard.alerted ? "#ffc2cb" : guard.suspicion > 0.05 ? "#ffd08b" : "#ff5269";
  context.lineWidth = 2;
  context.stroke();
  context.beginPath();
  context.moveTo(guard.x - 6, guard.y + bob + 8);
  context.lineTo(guard.x - 8, guard.y + bob + 12);
  context.moveTo(guard.x + 6, guard.y + bob + 8);
  context.lineTo(guard.x + 8, guard.y + bob + 12);
  context.strokeStyle = guard.alerted ? "#ffc2cb" : "#ff8292";
  context.lineWidth = 2;
  context.lineCap = "round";
  context.stroke();
  context.save();
  context.translate(guard.x, guard.y + bob);
  context.rotate(guard.facingAngle);
  context.beginPath();
  context.moveTo(guard.radius - 1, -3);
  context.lineTo(guard.radius + 5, 0);
  context.lineTo(guard.radius - 1, 3);
  context.closePath();
  context.fillStyle = guard.alerted ? "#ffe0e4" : "#ff8292";
  context.fill();
  context.restore();
  if (guard.alerted) {
    context.fillStyle = guard.mode === "chase" ? "#ff8292" : "#ffd08b";
    context.font = "700 12px 'DM Sans', sans-serif";
    context.textAlign = "center";
    context.fillText(guard.mode === "chase" ? "!" : "?", guard.x, guard.y - 17);
  }
}

function drawParticleEffects() {
  if (!gameState || gameSettings.reducedMotion) return;
  for (const particle of gameState.particles) {
    context.globalAlpha = particle.life / particle.maxLife;
    context.fillStyle = particle.color;
    context.shadowBlur = 10;
    context.shadowColor = particle.color;
    context.beginPath();
    context.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
    context.fill();
  }
  context.globalAlpha = 1;
  context.shadowBlur = 0;
}

function drawPlayer() {
  const player = gameState.player;
  const bob = player.isMoving && !gameSettings.reducedMotion
    ? Math.sin(player.animationTime) * 2
    : 0;
  const facingAngle = Math.atan2(player.facingY, player.facingX);
  context.save();
  context.translate(player.x, player.y + bob);
  context.rotate(facingAngle);
  context.scale(1, player.isStealth ? 0.78 : 1);
  if (player.invulnerability > 0 && !gameSettings.reducedMotion && Math.floor(gameState.elapsed * 12) % 2 === 0) {
    context.globalAlpha = 0.45;
  }
  context.fillStyle = "rgba(0, 0, 0, 0.42)";
  context.beginPath();
  context.ellipse(0, 4, 17, 12, 0, 0, Math.PI * 2);
  context.fill();
  context.shadowBlur = gameSettings.reducedMotion ? 0 : 18;
  context.shadowColor = player.isStealth ? "#71efff" : "#00cce8";
  context.fillStyle = player.isStealth ? "#087f91" : "#00aeca";
  context.beginPath();
  context.ellipse(-1, 0, 10, 8, 0, 0, Math.PI * 2);
  context.fill();
  context.shadowBlur = 0;
  context.beginPath();
  context.arc(7, 0, 6, 0, Math.PI * 2);
  context.fillStyle = "#b9f8ff";
  context.fill();
  context.beginPath();
  context.ellipse(-5, 0, 3, 5, 0, 0, Math.PI * 2);
  context.fillStyle = "#153142";
  context.fill();
  context.beginPath();
  context.moveTo(-2, -6);
  context.lineTo(-8 + bob, -10);
  context.moveTo(-2, 6);
  context.lineTo(-8 - bob, 10);
  context.strokeStyle = player.isStealth ? "#71efff" : "#b9f8ff";
  context.lineWidth = 2;
  context.lineCap = "round";
  context.stroke();
  context.beginPath();
  context.moveTo(11, -2);
  context.lineTo(15, 0);
  context.lineTo(11, 2);
  context.fillStyle = "#e6fcff";
  context.fill();
  context.restore();
}

function drawCanvasLabels(cameraX, cameraY) {
  const collected = gameState.cores.filter((core) => core.collected).length;
  context.textAlign = "left";
  context.fillStyle = "rgba(195, 220, 232, 0.78)";
  context.font = "600 10px 'DM Sans', sans-serif";
  context.fillText(
    `DATA ${String(collected).padStart(2, "0")} / ${String(gameState.cores.length).padStart(2, "0")}`,
    cameraX + 28,
    cameraY + 34
  );
  context.textAlign = "right";
  context.fillStyle = "rgba(113, 239, 255, 0.72)";
  context.fillText("NORTH FACILITY // ZONE 04", cameraX + viewWorldWidth - 28, cameraY + 34);
}

function gameLoop(timestamp) {
  const deltaTime = previousFrameTime
    ? Math.min((timestamp - previousFrameTime) / 1000, 0.05)
    : 0;
  previousFrameTime = timestamp;
  if (activeScreen === "game-screen" && gameState && gameState.status === "running") {
    updateGame(deltaTime);
    drawGame();
    window.requestAnimationFrame(gameLoop);
  } else {
    gameFrameRequested = false;
  }
}

window.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  const isPauseKey = key === "p" && ["game-screen", "pause-screen"].includes(activeScreen);
  if (event.key === "Escape" || isPauseKey) {
    if (event.repeat) return;
    if (activeScreen === "game-screen") {
      event.preventDefault();
      showGameScreen("pause-screen");
    } else if (activeScreen === "pause-screen") {
      event.preventDefault();
      showGameScreen("game-screen");
    } else if (event.key === "Escape" && activeScreen === "settings-screen") {
      event.preventDefault();
      showGameScreen(settingsReturnScreen);
    } else if (event.key === "Escape" &&
        ["level-select", "instructions-screen", "results-screen", "victory-screen"].includes(activeScreen)) {
      event.preventDefault();
      showGameScreen("main-menu");
    }
    return;
  }

  if (key === "r" && !event.repeat && ["pause-screen", "results-screen"].includes(activeScreen)) {
    event.preventDefault();
    startLevel(selectedLevel);
    return;
  }
  if (key === "e" && activeScreen === "game-screen" && !event.repeat) {
    event.preventDefault();
    interactWithWorld();
    return;
  }
  if (activeScreen === "game-screen" && [
    "arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d", "shift"
  ].includes(key)) {
    event.preventDefault();
    pressedKeys.add(key);
  }
});

window.addEventListener("keyup", (event) => {
  pressedKeys.delete(event.key.toLowerCase());
});
window.addEventListener("blur", () => {
  pressedKeys.clear();
  for (const control of touchControls.querySelectorAll(".is-pressed")) {
    control.classList.remove("is-pressed");
  }
});
window.addEventListener("resize", resizeCanvas);
document.addEventListener("visibilitychange", () => {
  pressedKeys.clear();
  if (document.hidden && activeScreen === "game-screen") {
    showGameScreen("pause-screen");
  } else {
    previousFrameTime = 0;
  }
});

if (!context) {
  console.error("Canvas rendering is unavailable in this browser.");
  statusMessage.textContent = "Canvas rendering is unavailable in this browser.";
}

function loadAlarms() {
  try {
    const savedAlarms = localStorage.getItem(STORAGE_KEY);
    if (!savedAlarms) return [];

    const parsedAlarms = JSON.parse(savedAlarms);
    if (!Array.isArray(parsedAlarms)) throw new Error("Saved alarms are not a list.");
    const validAlarms = parsedAlarms.filter((alarm) =>
      alarm &&
      typeof alarm.id === "string" &&
      typeof alarm.time === "string" &&
      /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(alarm.time) &&
      typeof alarm.label === "string" &&
      typeof alarm.enabled === "boolean" &&
      (alarm.lastTriggered == null || typeof alarm.lastTriggered === "string")
    );
    if (validAlarms.length !== parsedAlarms.length) {
      statusMessage.textContent = "Some saved alarms were invalid and could not be loaded.";
    }
    return validAlarms;
  } catch (error) {
    console.error("Could not read saved alarms.", error);
    statusMessage.textContent = "Saved alarms could not be loaded. You can create new alarms.";
    return [];
  }
}

function saveAlarms() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(alarms));
}

function updateClock() {
  const now = new Date();
  document.querySelector("#clock-date").textContent = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric"
  }).format(now);
  document.querySelector("#clock-time").innerHTML =
    `${new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now)}<span class="clock-seconds">:${String(now.getSeconds()).padStart(2, "0")}</span>`;
  document.querySelector("#clock-zone").textContent =
    Intl.DateTimeFormat().resolvedOptions().timeZone || "LOCAL TIME";
  checkAlarms(now);
}

function renderAlarms() {
  alarmList.replaceChildren();
  alarmCount.textContent = String(alarms.length);
  emptyState.hidden = alarms.length > 0;

  for (const alarm of [...alarms].sort((a, b) => a.time.localeCompare(b.time))) {
    const item = document.createElement("li");
    item.className = `alarm-card${alarm.enabled ? "" : " is-disabled"}`;

    const info = document.createElement("div");
    info.className = "alarm-info";

    const time = document.createElement("time");
    time.className = "alarm-time";
    time.dateTime = alarm.time;
    time.textContent = formatAlarmTime(alarm.time);

    const details = document.createElement("div");
    details.className = "alarm-details";
    const name = document.createElement("span");
    name.className = "alarm-name";
    name.textContent = alarm.label || "Alarm";
    const repeat = document.createElement("span");
    repeat.className = "alarm-repeat";
    repeat.textContent = "Every day";
    details.append(name, repeat);
    info.append(time, details);

    const actions = document.createElement("div");
    actions.className = "alarm-actions";
    const toggle = document.createElement("button");
    toggle.className = "alarm-toggle";
    toggle.type = "button";
    toggle.setAttribute("aria-label", `${alarm.enabled ? "Disable" : "Enable"} ${alarm.label || "alarm"}`);
    toggle.setAttribute("aria-pressed", String(alarm.enabled));
    toggle.addEventListener("click", () => toggleAlarm(alarm.id));

    const remove = document.createElement("button");
    remove.className = "icon-button";
    remove.type = "button";
    remove.setAttribute("aria-label", `Delete ${alarm.label || "alarm"}`);
    remove.textContent = "×";
    remove.addEventListener("click", () => deleteAlarm(alarm.id));

    actions.append(toggle, remove);
    item.append(info, actions);
    alarmList.append(item);
  }
}

function formatAlarmTime(value) {
  const [hours, minutes] = value.split(":").map(Number);
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h23"
  }).format(new Date(2000, 0, 1, hours, minutes));
}

function toggleAlarm(id) {
  alarms = alarms.map((alarm) =>
    alarm.id === id ? { ...alarm, enabled: !alarm.enabled, lastTriggered: null } : alarm
  );
  saveAlarms();
  renderAlarms();
}

function deleteAlarm(id) {
  alarms = alarms.filter((alarm) => alarm.id !== id);
  saveAlarms();
  renderAlarms();
  statusMessage.textContent = "Alarm deleted.";
}

function checkAlarms(now) {
  if (ringingAlarmId) return;
  const today = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  const currentTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const alarm = alarms.find((entry) =>
    entry.enabled && entry.time === currentTime && entry.lastTriggered !== today
  );
  if (!alarm) return;

  ringingAlarmId = alarm.id;
  alarm.lastTriggered = today;
  saveAlarms();
  ringLabel.textContent = alarm.label;
  ringDialog.showModal();
  statusMessage.textContent = `Alarm: ${alarm.label || "Time to wake up"}.`;
  playAlarmTone();
}

function playAlarmTone() {
  if (!gameSettings.sfxEnabled || gameSettings.sfxVolume === 0) return;
  try {
    const audio = getAudioContext();
    if (!audio) return;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = 660;
    gain.gain.value = 0.08 * gameSettings.sfxVolume;
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.start();
    oscillator.stop(audio.currentTime + 0.35);
  } catch (error) {
    console.error("Could not play the alarm tone.", error);
  }
}

document.querySelector("#add-alarm-button").addEventListener("click", () => {
  form.reset();
  dialog.showModal();
  timeInput.focus();
});

document.querySelector("#close-dialog").addEventListener("click", () => dialog.close());
document.querySelector("#cancel-dialog").addEventListener("click", () => dialog.close());

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;

  alarms.push({
    id: crypto.randomUUID(),
    time: timeInput.value,
    label: labelInput.value.trim(),
    enabled: true,
    lastTriggered: null
  });
  saveAlarms();
  renderAlarms();
  dialog.close();
  statusMessage.textContent = `Alarm set for ${formatAlarmTime(timeInput.value)}.`;
});

document.querySelector("#dismiss-alarm").addEventListener("click", () => {
  ringingAlarmId = null;
  ringDialog.close();
  statusMessage.textContent = "Alarm dismissed. Have a good day!";
});

ringDialog.addEventListener("cancel", (event) => event.preventDefault());

renderAlarms();
updateClock();
window.setInterval(updateClock, 1000);
