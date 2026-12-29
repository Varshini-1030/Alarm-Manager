"use strict";

const STORAGE_KEY = "alarm-manager.alarms";
const SETTINGS_KEY = "alarm-manager.game-settings";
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
const soundSetting = document.querySelector("#setting-sound");
const motionSetting = document.querySelector("#setting-motion");
const exitDialog = document.querySelector("#exit-dialog");

let alarms = loadAlarms();
let ringingAlarmId = null;
let audioContext = null;
let activeScreen = "main-menu";
let settingsReturnScreen = "main-menu";
let selectedLevel = 1;
let gameSettings = loadGameSettings();
let gameState = null;
let pressedKeys = new Set();
let previousFrameTime = 0;
let gameFrameRequested = false;
const worldSize = { width: 960, height: 480 };

soundSetting.checked = gameSettings.sound;
motionSetting.checked = gameSettings.reducedMotion;
document.documentElement.classList.toggle("reduce-motion", gameSettings.reducedMotion);

function showGameScreen(id) {
  const targetScreen = document.getElementById(id);
  if (!targetScreen || !targetScreen.hasAttribute("data-game-screen")) {
    console.error(`Unknown game screen: ${id}`);
    return;
  }

  for (const screen of gameScreens) {
    screen.hidden = screen !== targetScreen;
  }
  activeScreen = id;
  if (id !== "game-screen") pressedKeys.clear();
  if (id === "game-screen") {
    previousFrameTime = 0;
    window.requestAnimationFrame(resizeCanvas);
    if (!gameFrameRequested) {
      gameFrameRequested = true;
      window.requestAnimationFrame(gameLoop);
    }
  }
}

function updateLevelLabels() {
  const levelLabel = `LEVEL ${String(selectedLevel).padStart(2, "0")}`;
  document.querySelector("#current-level").textContent = levelLabel;
  document.querySelector("#pause-level").textContent = levelLabel;
  document.querySelector("#results-level").textContent = levelLabel;
  document.querySelector("#result-level-number").textContent = String(selectedLevel).padStart(2, "0");
}

function startLevel(level) {
  if (!levelDefinitions[level]) {
    console.error(`Unknown game level: ${level}`);
    return;
  }
  selectedLevel = level;
  gameState = createLevelState(level);
  updateLevelLabels();
  updateGameHud();
  document.querySelector("#game-hint").textContent = interactionHint();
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
soundSetting.addEventListener("change", () => {
  gameSettings.sound = soundSetting.checked;
  saveGameSettings();
});
motionSetting.addEventListener("change", () => {
  gameSettings.reducedMotion = motionSetting.checked;
  document.documentElement.classList.toggle("reduce-motion", gameSettings.reducedMotion);
  saveGameSettings();
});
for (const button of document.querySelectorAll("[data-exit-game]")) {
  button.addEventListener("click", () => exitDialog.showModal());
}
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
    duration: 180,
    cores: [[150, 100], [360, 380], [540, 110], [730, 190]],
    accessCard: { x: 130, y: 320 },
    terminal: { x: 850, y: 100, label: "UPLOAD TERMINAL" },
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
    ]
  },
  2: {
    duration: 150,
    cores: [[120, 100], [300, 390], [475, 130], [650, 380], [840, 115]],
    accessCard: { x: 105, y: 350 },
    terminal: { x: 850, y: 420, label: "CONTROL TERMINAL" },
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
    ]
  },
  3: {
    duration: 120,
    cores: [[115, 115], [350, 145], [545, 385], [680, 110], [865, 370], [350, 400]],
    accessCard: { x: 100, y: 355 },
    terminal: { x: 850, y: 220, label: "VAULT TERMINAL" },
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
    ]
  }
};

function loadGameSettings() {
  const defaults = { sound: true, reducedMotion: false };
  try {
    const savedSettings = localStorage.getItem(SETTINGS_KEY);
    if (!savedSettings) return defaults;
    const parsedSettings = JSON.parse(savedSettings);
    if (!parsedSettings || typeof parsedSettings !== "object") {
      throw new Error("Saved game settings are invalid.");
    }
    return {
      sound: typeof parsedSettings.sound === "boolean" ? parsedSettings.sound : defaults.sound,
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
    score: 0,
    status: "running",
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
      animationTime: 0,
      isStealth: false,
      isMoving: false
    },
    exit: { x: 900, y: 240, radius: 25 },
    cores: definition.cores.map(([x, y]) => ({ x, y, collected: false })),
    walls: definition.walls,
    doors: definition.doors.map((door) => ({ ...door })),
    guards: definition.guards.map((guard) => ({
      ...guard,
      radius: 11,
      alerted: false,
      progress: 0,
      direction: 1,
      x: guard.from.x,
      y: guard.from.y
    }))
  };
}

function formatGameTime(seconds) {
  const totalSeconds = Math.floor(seconds);
  const minutes = Math.floor(totalSeconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

function updateGameHud() {
  if (!gameState) return;
  const collected = gameState.cores.filter((core) => core.collected).length;
  const player = gameState.player;
  const healthDisplay = document.querySelector("#game-health");
  const modeDisplay = document.querySelector("#game-mode");
  document.querySelector("#game-data").textContent = `${collected} / ${gameState.cores.length}`;
  document.querySelector("#game-score").textContent = String(gameState.score).padStart(3, "0");
  document.querySelector("#game-timer").textContent = formatGameTime(gameState.elapsed);
  healthDisplay.textContent = `${player.health}%`;
  healthDisplay.classList.toggle("is-warning", player.health <= 50 && player.health > 25);
  healthDisplay.classList.toggle("is-danger", player.health <= 25);
  document.querySelector("#game-speed").textContent = String(
    Math.round(player.isStealth ? player.stealthSpeed : player.speed)
  );
  modeDisplay.textContent = player.isStealth ? "STEALTH" : "ACTIVE";
  modeDisplay.classList.toggle("is-stealth", player.isStealth);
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
  const nearbyCore = gameState.cores.find((core) =>
    !core.collected && Math.hypot(player.x - core.x, player.y - core.y) < player.radius + 22
  );
  if (nearbyCore) return "E RECOVER DATA CORE";

  const nearbyDoor = gameState.doors.find((door) => distanceToRectangle(player.x, player.y, door) < 52);
  if (nearbyDoor) {
    return nearbyDoor.open
      ? `E CLOSE ${nearbyDoor.label}`
      : `E OPEN ${nearbyDoor.label}`;
  }

  const distanceToExit = Math.hypot(player.x - gameState.exit.x, player.y - gameState.exit.y);
  if (distanceToExit < gameState.exit.radius + 38) {
    const coresRemaining = gameState.cores.filter((core) => !core.collected).length;
    return coresRemaining
      ? `E CHECK EXTRACTION · ${coresRemaining} DATA CORE(S) REMAIN`
      : "E ACTIVATE EXTRACTION";
  }

  const collected = gameState.cores.filter((core) => core.collected).length;
  return collected === gameState.cores.length
    ? "ALL DATA SECURED · REACH EXTRACTION AND PRESS E"
    : "E INTERACT · HOLD SHIFT TO MOVE STEALTHILY";
}

function interactWithWorld() {
  if (activeScreen !== "game-screen" || !gameState || gameState.status !== "running") return;
  const player = gameState.player;
  const nearbyCore = gameState.cores.find((core) =>
    !core.collected && Math.hypot(player.x - core.x, player.y - core.y) < player.radius + 22
  );
  if (nearbyCore) {
    nearbyCore.collected = true;
    gameState.score += 100;
    updateGameHud();
    playGameTone(760, 0.12);
    document.querySelector("#game-hint").textContent =
      "Data core secured. Keep clear of the patrols.";
    return;
  }

  const nearbyDoor = gameState.doors.find((door) =>
    distanceToRectangle(player.x, player.y, door) < 52
  );
  if (nearbyDoor) {
    if (nearbyDoor.open && circleOverlapsRectangle(player.x, player.y, player.radius, nearbyDoor)) {
      document.querySelector("#game-hint").textContent = "Move clear of the doorway before closing it.";
      return;
    }
    nearbyDoor.open = !nearbyDoor.open;
    document.querySelector("#game-hint").textContent =
      `${nearbyDoor.label} ${nearbyDoor.open ? "OPEN" : "CLOSED"}.`;
    playGameTone(nearbyDoor.open ? 620 : 260, 0.1);
    return;
  }

  const distanceToExit = Math.hypot(player.x - gameState.exit.x, player.y - gameState.exit.y);
  if (distanceToExit < gameState.exit.radius + 38) {
    const coresRemaining = gameState.cores.filter((core) => !core.collected).length;
    if (coresRemaining) {
      document.querySelector("#game-hint").textContent =
        `Extraction locked. Recover ${coresRemaining} more data core(s).`;
      return;
    }
    finishGame(true);
    return;
  }

  document.querySelector("#game-hint").textContent = "Nothing in reach. Move closer to a core, door, or exit.";
}

function playGameTone(frequency, duration) {
  if (!gameSettings.sound) return;
  try {
    const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextConstructor) return;
    audioContext = audioContext || new AudioContextConstructor();
    if (audioContext.state === "suspended") {
      audioContext.resume().catch((error) => console.error("Could not resume game audio.", error));
    }
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    gain.gain.value = 0.045;
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + duration);
  } catch (error) {
    console.error("Could not play a game sound.", error);
  }
}

function updateGame(deltaTime) {
  if (!gameState || gameState.status !== "running") return;
  gameState.elapsed += deltaTime;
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

  for (const guard of gameState.guards) {
    const routeLength = Math.hypot(guard.to.x - guard.from.x, guard.to.y - guard.from.y);
    guard.progress += guard.direction * guard.speed * deltaTime / routeLength;
    if (guard.progress >= 1 || guard.progress <= 0) {
      guard.progress = Math.max(0, Math.min(1, guard.progress));
      guard.direction *= -1;
    }
    guard.x = guard.from.x + (guard.to.x - guard.from.x) * guard.progress;
    guard.y = guard.from.y + (guard.to.y - guard.from.y) * guard.progress;
    const distanceToPlayer = Math.hypot(player.x - guard.x, player.y - guard.y);
    guard.detectionRadius = player.isStealth ? 58 : 120;
    guard.alerted = distanceToPlayer < guard.detectionRadius;
    if (distanceToPlayer < player.radius + guard.radius && player.invulnerability === 0) {
      player.health = Math.max(0, player.health - 25);
      player.invulnerability = 1;
      const distance = distanceToPlayer || 1;
      player.vx = (player.x - guard.x) / distance * 100;
      player.vy = (player.y - guard.y) / distance * 100;
      updateGameHud();
      playGameTone(180, 0.16);
      if (player.health === 0) {
        finishGame(false);
        return;
      }
    }
  }

  if (Math.floor(gameState.elapsed * 5) !== Math.floor((gameState.elapsed - deltaTime) * 5)) {
    document.querySelector("#game-hint").textContent = interactionHint();
  }

  if (Math.floor(gameState.elapsed) !== Math.floor(gameState.elapsed - deltaTime)) {
    updateGameHud();
  }
}

function finishGame(won) {
  if (!gameState || gameState.status !== "running") return;
  gameState.status = won ? "won" : "caught";
  if (won) gameState.score += Math.max(0, 500 - Math.floor(gameState.elapsed * 5));

  const resultPanel = document.querySelector(".results-panel");
  const resultBadge = document.querySelector("#result-badge");
  const resultState = document.querySelector("#results-state");
  resultPanel.classList.toggle("is-failed", !won);
  resultBadge.classList.toggle("is-danger", !won);
  resultBadge.textContent = won ? "✓" : "!";
  resultState.classList.toggle("is-danger", !won);
  resultState.textContent = won ? "MISSION COMPLETE" : "ALARM TRIGGERED";
  document.querySelector("#results-eyebrow").textContent = won ? "CLEAN EXTRACTION" : "MISSION FAILED";
  document.querySelector("#results-title").textContent = won ? "Mission complete." : "You were detected.";
  document.querySelector("#results-panel-copy").textContent = won
    ? "All data secured. Excellent work."
    : "The patrol caught you. Reset the level and try another route.";
  document.querySelector("#retry-level").textContent = won ? "Play again" : "Retry level";
  updateGameHud();
  document.querySelector("#result-score").textContent = String(gameState.score).padStart(3, "0");
  document.querySelector("#result-time").textContent = formatGameTime(gameState.elapsed);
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
  drawExtractionZone();
  for (const core of gameState.cores) {
    if (!core.collected) drawCore(core);
  }
  for (const guard of gameState.guards) drawGuard(guard);
  drawPlayer();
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

function drawExtractionZone() {
  const ready = gameState.cores.every((core) => core.collected);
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
  const angle = Math.atan2(guard.to.y - guard.from.y, guard.to.x - guard.from.x) +
    (guard.direction < 0 ? Math.PI : 0);
  context.beginPath();
  context.arc(guard.x, guard.y, guard.detectionRadius || 58, 0, Math.PI * 2);
  context.fillStyle = guard.alerted ? "rgba(255, 82, 105, 0.08)" : "rgba(255, 82, 105, 0.025)";
  context.fill();
  context.setLineDash([5, 7]);
  context.strokeStyle = guard.alerted ? "rgba(255, 82, 105, 0.35)" : "rgba(255, 82, 105, 0.12)";
  context.lineWidth = 1;
  context.stroke();
  context.setLineDash([]);

  context.beginPath();
  context.moveTo(guard.x, guard.y);
  context.lineTo(guard.x + Math.cos(angle - 0.5) * 52, guard.y + Math.sin(angle - 0.5) * 52);
  context.lineTo(guard.x + Math.cos(angle + 0.5) * 52, guard.y + Math.sin(angle + 0.5) * 52);
  context.closePath();
  context.fillStyle = guard.alerted
    ? "rgba(255, 82, 105, 0.18)"
    : "rgba(255, 82, 105, 0.08)";
  context.fill();

  context.beginPath();
  context.arc(guard.x, guard.y, guard.radius, 0, Math.PI * 2);
  context.fillStyle = guard.alerted ? "#ff5269" : "rgba(255, 82, 105, 0.6)";
  context.fill();
  context.strokeStyle = guard.alerted ? "#ffc2cb" : "#ff5269";
  context.lineWidth = 2;
  context.stroke();
  context.beginPath();
  context.arc(guard.x, guard.y, 5, 0, Math.PI * 2);
  context.fillStyle = "#ff8292";
  context.fill();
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
  if (event.key === "Escape") {
    if (activeScreen === "game-screen") {
      event.preventDefault();
      showGameScreen("pause-screen");
    } else if (activeScreen === "pause-screen") {
      event.preventDefault();
      showGameScreen("game-screen");
    }
    return;
  }

  const key = event.key.toLowerCase();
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
window.addEventListener("blur", () => pressedKeys.clear());
window.addEventListener("resize", resizeCanvas);
document.addEventListener("visibilitychange", () => {
  pressedKeys.clear();
  previousFrameTime = 0;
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
  if (!gameSettings.sound) return;
  try {
    audioContext = audioContext || new AudioContext();
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = 660;
    gain.gain.value = 0.08;
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + 0.35);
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
