import { createRequire } from 'module';
const require = createRequire(import.meta.url);

let uIOhook = null;
try {
  ({ uIOhook } = require('uiohook-napi'));
} catch (e) {
  console.warn('[activity] uiohook-napi unavailable; falling back to powerMonitor-only activity:', e.message);
}

const SAMPLE_INTERVAL_MS = 250;
let counter = 0;
let lastInputAt = Date.now();
let lastSampleAt = 0;
let started = false;

function bump() {
  const now = Date.now();
  lastInputAt = now;
  if (now - lastSampleAt >= SAMPLE_INTERVAL_MS) {
    counter += 1;
    lastSampleAt = now;
  }
}

export function startActivityMonitor() {
  if (started || !uIOhook) return;
  try {
    uIOhook.on('keydown', bump);
    uIOhook.on('mousedown', bump);
    uIOhook.on('mousemove', bump);
    uIOhook.start();
    started = true;
  } catch (e) {
    console.warn('[activity] failed to start uiohook:', e.message);
  }
}

export function stopActivityMonitor() {
  if (!started || !uIOhook) return;
  try { uIOhook.stop(); } catch {}
  started = false;
}

// Read-and-reset the rolling event count for the just-completed window.
export function consumeEventCount() {
  const c = counter;
  counter = 0;
  return c;
}

export function lastInputTimestamp() {
  return lastInputAt;
}

// 0..100, with cap at 600 events per window
export function computeActivityLevel(eventCount) {
  return Math.min(100, Math.round(eventCount / 6));
}
