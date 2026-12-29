"use strict";

const STORAGE_KEY = "alarm-manager.alarms";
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

let alarms = loadAlarms();
let ringingAlarmId = null;
let audioContext = null;
let activeScreen = "main-menu";
let settingsReturnScreen = "main-menu";
let selectedLevel = 1;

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
}

function updateLevelLabels() {
  const levelLabel = `LEVEL ${String(selectedLevel).padStart(2, "0")}`;
  document.querySelector("#current-level").textContent = levelLabel;
  document.querySelector("#pause-level").textContent = levelLabel;
  document.querySelector("#results-level").textContent = levelLabel;
  document.querySelector("#result-level-number").textContent = String(selectedLevel).padStart(2, "0");
}

function startLevel(level) {
  selectedLevel = level;
  updateLevelLabels();
  document.querySelector("#game-score").textContent = "000";
  document.querySelector("#game-timer").textContent = "--:--";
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
document.querySelector("[data-complete-level]").addEventListener("click", () => {
  updateLevelLabels();
  document.querySelector("#result-score").textContent =
    document.querySelector("#game-score").textContent;
  document.querySelector("#result-time").textContent =
    document.querySelector("#game-timer").textContent;
  showGameScreen("results-screen");
});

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
