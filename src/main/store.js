import Store from 'electron-store';

/**
 * Build-time API base URL.
 * - Override at build time:  VITE_API_BASE_URL=https://nap-ai.com/api npm run dist
 * - Override per-user at runtime via Settings → Server URL.
 *
 * `import.meta.env` is replaced by electron-vite at build time. The fallback
 * applies in dev (`npm run dev`) and when no env var was set during build.
 */
export const DEFAULT_API_BASE_URL =
  import.meta.env?.VITE_API_BASE_URL ||
  'http://localhost/napai-api';
  // 'https://nap-ai.com/api';

const store = new Store({
  defaults: {
    apiBaseUrl: DEFAULT_API_BASE_URL,
    developerEmail: null,
    developerName: null,
    developerId: null,
    developerRole: null,
    lastTask: ''
  }
});

export default store;
