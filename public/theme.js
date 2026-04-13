(function initThemeModule(global, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
    return;
  }
  global.DownloadAndWatchTheme = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function factory() {
  const THEME_STORAGE_KEY = 'download-and-watch.theme';
  const LEGACY_THEME_STORAGE_KEY = 'video-download-app.theme';

  function normalizeThemePreference(value) {
    return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
  }

  function resolveActiveTheme(preference, systemPrefersDark) {
    const normalized = normalizeThemePreference(preference);
    if (normalized === 'system') {
      return systemPrefersDark ? 'dark' : 'light';
    }
    return normalized;
  }

  function nextThemePreference(currentPreference) {
    const normalized = normalizeThemePreference(currentPreference);
    if (normalized === 'system') {
      return 'light';
    }
    if (normalized === 'light') {
      return 'dark';
    }
    return 'system';
  }

  function readStoredThemePreference(storage) {
    try {
      const primary = storage.getItem(THEME_STORAGE_KEY);
      if (primary !== null) {
        return normalizeThemePreference(primary);
      }
      const legacy = storage.getItem(LEGACY_THEME_STORAGE_KEY);
      return normalizeThemePreference(legacy);
    } catch {
      return 'system';
    }
  }

  return {
    THEME_STORAGE_KEY,
    LEGACY_THEME_STORAGE_KEY,
    normalizeThemePreference,
    resolveActiveTheme,
    nextThemePreference,
    readStoredThemePreference,
  };
});
