/* Pengaturan tersimpan di chrome.storage.local. */

import { EventBus } from './bus.js';

export const SETTINGS_DEFAULTS = {
  bridgeUrl: 'http://127.0.0.1:9333',
  theme: 'dark',
  autoScreencast: true,
  screencastQuality: 60,
  networkPreserveLog: false,
  consoleTimestamps: true,
  lastPanel: 'elements',
  welcomeSeen: false,
  touchMode: 'auto',
  showHiddenTargets: false
};

export const settingsBus = new EventBus();
let cache = { ...SETTINGS_DEFAULTS };
let loaded = false;
let mediaQuery = null;

function systemTheme() {
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function resolvedTheme(theme = cache.theme) {
  return theme === 'system' ? systemTheme() : theme;
}

export function applyTheme(theme = cache.theme) {
  const resolved = resolvedTheme(theme);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
  if (mediaQuery) {
    mediaQuery.removeEventListener('change', onSystemChange);
    mediaQuery = null;
  }
  if (theme === 'system' && window.matchMedia) {
    mediaQuery = window.matchMedia('(prefers-color-scheme: light)');
    mediaQuery.addEventListener('change', onSystemChange);
  }
  return resolved;
}

function onSystemChange() {
  applyTheme('system');
  settingsBus.emit('theme', resolvedTheme());
}

export async function loadSettings() {
  try {
    const stored = await chrome.storage.local.get(SETTINGS_DEFAULTS);
    cache = { ...SETTINGS_DEFAULTS, ...stored };
  } catch (error) {
    console.warn('Gagal memuat pengaturan', error);
    cache = { ...SETTINGS_DEFAULTS };
  }
  loaded = true;
  applyTheme(cache.theme);
  settingsBus.emit('loaded', cache);
  return { ...cache };
}

export function getSettings() {
  return { ...cache };
}

export function isSettingsLoaded() {
  return loaded;
}

export async function updateSettings(patch) {
  cache = { ...cache, ...patch };
  try {
    await chrome.storage.local.set(patch);
  } catch (error) {
    console.warn('Gagal menyimpan pengaturan', error);
  }
  if (patch.theme !== undefined) applyTheme(cache.theme);
  settingsBus.emit('changed', patch, { ...cache });
  return { ...cache };
}

export async function resetSettings() {
  cache = { ...SETTINGS_DEFAULTS };
  try {
    await chrome.storage.local.set(SETTINGS_DEFAULTS);
  } catch { /* abaikan */ }
  applyTheme(cache.theme);
  settingsBus.emit('changed', SETTINGS_DEFAULTS, { ...cache });
  return { ...cache };
}
