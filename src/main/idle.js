import { powerMonitor } from 'electron';

export const IDLE_THRESHOLD_SECONDS = 600; // 10 minutes
export const IDLE_CHECK_INTERVAL_MS = 10_000;

export function getSystemIdleSeconds() {
  return powerMonitor.getSystemIdleTime();
}

export function startIdleWatcher(onIdleExceeded) {
  const interval = setInterval(() => {
    if (powerMonitor.getSystemIdleTime() >= IDLE_THRESHOLD_SECONDS) {
      onIdleExceeded();
    }
  }, IDLE_CHECK_INTERVAL_MS);
  return () => clearInterval(interval);
}
