import * as api from './api.js';
import * as queue from './queue.js';
import { captureAllMonitors } from './screenshots.js';
import { startActivityMonitor, stopActivityMonitor, consumeEventCount, computeActivityLevel } from './activity.js';
import { startIdleWatcher, getSystemIdleSeconds } from './idle.js';

const HEARTBEAT_INTERVAL_MS = 60_000;
const SCREENSHOT_INTERVAL_MS = 10 * 60_000; // 10 min
const SCREENSHOT_JITTER_MS = 20_000;
const ACTIVE_INPUT_WINDOW_S = 60;

let state = null; // { sessionId, task, startedAt, activeSeconds, idleSeconds, hbTimer, shotTimer, idleStop }
let onAutoStop = null; // callback to notify renderer
let onScreenshot = null; // callback fired after a successful screenshot capture
let autoStopDisabled = false; // admin cheat: when true, idle watcher never auto-stops

export function setAutoStopHandler(fn) { onAutoStop = fn; }
export function setScreenshotHandler(fn) { onScreenshot = fn; }

export function setAutoStopDisabled(disabled) {
  autoStopDisabled = !!disabled;
  return autoStopDisabled;
}

export function isAutoStopDisabled() {
  return autoStopDisabled;
}

export function getStatus() {
  if (!state) return { running: false };
  return {
    running: true,
    sessionId: state.sessionId,
    task: state.task,
    startedAt: state.startedAt,
    activeSeconds: state.activeSeconds,
    idleSeconds: state.idleSeconds
  };
}

export async function start(developerEmail, task, projectId, developerId) {
  if (state) throw new Error('Session already running');
  const res = await api.startSession(developerEmail, task, projectId);
  if (!res || !res.session_id) throw new Error('Failed to start session');

  state = {
    sessionId: res.session_id,
    developerId: developerId || null,
    task: task || null,
    startedAt: Date.now(),
    activeSeconds: 0,
    idleSeconds: 0,
    hbTimer: null,
    shotTimer: null,
    idleStop: null
  };

  startActivityMonitor();
  consumeEventCount(); // reset

  state.hbTimer = setInterval(tickHeartbeat, HEARTBEAT_INTERVAL_MS);
  scheduleScreenshot();
  state.idleStop = startIdleWatcher(handleAutoStop);

  return getStatus();
}

function scheduleScreenshot() {
  const jitter = (Math.random() * 2 - 1) * SCREENSHOT_JITTER_MS;
  const delay = Math.max(30_000, SCREENSHOT_INTERVAL_MS + jitter);
  state.shotTimer = setTimeout(async () => {
    if (!state) return;
    await tickScreenshot();
    if (state) scheduleScreenshot();
  }, delay);
}

async function tickHeartbeat() {
  if (!state) return;
  const idleNow = getSystemIdleSeconds();
  if (idleNow < ACTIVE_INPUT_WINDOW_S) {
    state.activeSeconds += 60;
  } else {
    state.idleSeconds += 60;
  }
  await queue.sendHeartbeat(state.sessionId, state.activeSeconds, state.idleSeconds);
}

async function tickScreenshot() {
  if (!state) return;
  try {
    const { filePath, takenAt } = await captureAllMonitors(state.developerId);
    const events = consumeEventCount();
    const activityLevel = computeActivityLevel(events);
    await queue.sendScreenshot(state.sessionId, filePath, takenAt, activityLevel);
    if (onScreenshot) onScreenshot({ takenAt, activityLevel });
  } catch (e) {
    console.error('[session] screenshot tick failed:', e.message);
  }
}

async function handleAutoStop() {
  if (!state) return;
  if (autoStopDisabled) return; // admin cheat: ignore idle trigger
  const triggered = state;
  state = null; // prevent re-entry
  clearInterval(triggered.hbTimer);
  clearTimeout(triggered.shotTimer);
  if (triggered.idleStop) triggered.idleStop();
  stopActivityMonitor();
  try {
    await api.stopSession(triggered.sessionId, triggered.activeSeconds, triggered.idleSeconds);
  } catch (e) {
    console.warn('[session] auto-stop API failed (will not retry):', e.message);
  }
  if (onAutoStop) onAutoStop({ task: triggered.task });
}

// Admin cheats — only intended to be invoked from the renderer when role=admin.
export async function triggerScreenshotNow() {
  if (!state) throw new Error('No active session');
  await tickScreenshot();
  return { ok: true };
}

export async function addCheatActiveSeconds(seconds) {
  if (!state) throw new Error('No active session');
  state.activeSeconds += Math.max(0, Math.floor(seconds));
  await queue.sendHeartbeat(state.sessionId, state.activeSeconds, state.idleSeconds);
  return { ok: true, activeSeconds: state.activeSeconds, idleSeconds: state.idleSeconds };
}

export async function stop() {
  if (!state) return { running: false };
  const ending = state;
  state = null;
  clearInterval(ending.hbTimer);
  clearTimeout(ending.shotTimer);
  if (ending.idleStop) ending.idleStop();
  stopActivityMonitor();
  await api.stopSession(ending.sessionId, ending.activeSeconds, ending.idleSeconds);
  return { running: false, finalActiveSeconds: ending.activeSeconds, finalIdleSeconds: ending.idleSeconds };
}
