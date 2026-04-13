const test = require('node:test');
const assert = require('node:assert/strict');

const {
  THEME_STORAGE_KEY,
  LEGACY_THEME_STORAGE_KEY,
  normalizeThemePreference,
  resolveActiveTheme,
  nextThemePreference,
  readStoredThemePreference,
} = require('../public/theme.js');

test('theme storage keys expose the new key and the legacy fallback key', () => {
  assert.equal(THEME_STORAGE_KEY, 'download-and-watch.theme');
  assert.equal(LEGACY_THEME_STORAGE_KEY, 'video-download-app.theme');
});

test('normalizeThemePreference accepts only system, light, and dark', () => {
  assert.equal(normalizeThemePreference('light'), 'light');
  assert.equal(normalizeThemePreference('dark'), 'dark');
  assert.equal(normalizeThemePreference('system'), 'system');
  assert.equal(normalizeThemePreference('bogus'), 'system');
});

test('resolveActiveTheme follows system preference when override is system', () => {
  assert.equal(resolveActiveTheme('system', true), 'dark');
  assert.equal(resolveActiveTheme('system', false), 'light');
  assert.equal(resolveActiveTheme('dark', false), 'dark');
});

test('nextThemePreference rotates through the three states', () => {
  assert.equal(nextThemePreference('system'), 'light');
  assert.equal(nextThemePreference('light'), 'dark');
  assert.equal(nextThemePreference('dark'), 'system');
});

test('readStoredThemePreference prefers the new key and falls back to the legacy key', () => {
  const newOnly = {
    getItem(key) {
      return key === 'download-and-watch.theme' ? 'dark' : null;
    },
  };
  const legacyOnly = {
    getItem(key) {
      return key === 'video-download-app.theme' ? 'light' : null;
    },
  };
  const brokenStore = {
    getItem() {
      throw new Error('Storage unavailable');
    },
  };

  assert.equal(readStoredThemePreference(newOnly), 'dark');
  assert.equal(readStoredThemePreference(legacyOnly), 'light');
  assert.equal(readStoredThemePreference(brokenStore), 'system');
});
