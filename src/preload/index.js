import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('api', {
  getSnapshot: () => ipcRenderer.invoke('store:getSnapshot'),
  setApiBaseUrl: (v) => ipcRenderer.invoke('store:setApiBaseUrl', v),
  login: (email, password) => ipcRenderer.invoke('auth:login', { email, password }),
  logout: () => ipcRenderer.invoke('auth:logout'),
  getProjects: () => ipcRenderer.invoke('projects:list'),
  startSession: (task, projectId) => ipcRenderer.invoke('session:start', { task, projectId }),
  stopSession: () => ipcRenderer.invoke('session:stop'),
  getSessionStatus: () => ipcRenderer.invoke('session:status'),
  getTodayTotal: () => ipcRenderer.invoke('stats:today'),
  getLatestScreenshot: (knownMtime) => ipcRenderer.invoke('session:latestScreenshot', knownMtime),
  cheatScreenshotNow: () => ipcRenderer.invoke('cheat:screenshotNow'),
  cheatAddTime: (seconds) => ipcRenderer.invoke('cheat:addTime', { seconds }),
  cheatGetAutoStopDisabled: () => ipcRenderer.invoke('cheat:getAutoStopDisabled'),
  cheatSetAutoStopDisabled: (disabled) => ipcRenderer.invoke('cheat:setAutoStopDisabled', { disabled }),
  onAutoStopped: (handler) => {
    const listener = (_e, payload) => handler(payload);
    ipcRenderer.on('session:auto-stopped', listener);
    return () => ipcRenderer.removeListener('session:auto-stopped', listener);
  }
});
