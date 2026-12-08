/* Penemuan target: tab lokal, perangkat Android lewat bridge, dan endpoint langsung. */

import { isAttachableUrl, normalizeBridgeUrl } from './dom.js';
import { makeLocalTarget, makeRemoteTarget, deriveWsUrl } from './cdp.js';

export async function fetchJson(url, { timeout = 10000, method = 'GET', body = null } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, {
      method,
      cache: 'no-store',
      signal: controller.signal,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!response.ok) {
      const message = data?.error || data?.message || text || `HTTP ${response.status}`;
      throw new Error(`${message} (HTTP ${response.status})`);
    }
    return data;
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error('Koneksi timeout. Pastikan bridge/perangkat merespons.');
    }
    if (/Failed to fetch|NetworkError|fetch failed/i.test(error.message)) {
      throw new Error(`Tidak dapat menghubungi ${url}. Pastikan bridge berjalan dan URL benar.`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function listLocalTabs() {
  if (!globalThis.chrome?.tabs) return [];
  const tabs = await chrome.tabs.query({});
  return tabs
    .filter((tab) => isAttachableUrl(tab.url))
    .sort((a, b) => (b.active - a.active) || (b.lastAccessed || 0) - (a.lastAccessed || 0))
    .map((tab) => ({
      ...makeLocalTarget(tab),
      active: tab.active,
      windowId: tab.windowId,
      status: tab.status,
      lastAccessed: tab.lastAccessed,
      audible: tab.audible
    }));
}

export async function bridgeHealth(baseUrl) {
  const base = normalizeBridgeUrl(baseUrl);
  return fetchJson(`${base}/health`, { timeout: 4500 });
}

export async function bridgeDevices(baseUrl) {
  const base = normalizeBridgeUrl(baseUrl);
  const data = await fetchJson(`${base}/devices`, { timeout: 15000 });
  if (!data || !Array.isArray(data.devices)) {
    throw new Error('Format respons bridge tidak dikenali.');
  }
  return data;
}

export async function bridgeTargets(baseUrl, serial) {
  const base = normalizeBridgeUrl(baseUrl);
  const data = await fetchJson(`${base}/${encodeURIComponent(serial)}/json/list`, { timeout: 12000 });
  if (!Array.isArray(data)) throw new Error('Daftar target tidak valid.');
  return data.filter((target) => target && target.id && !['browser', 'service_worker', 'shared_worker', 'worker'].includes(target.type));
}

export async function directTargets(endpoint) {
  const base = normalizeBridgeUrl(endpoint);
  const data = await fetchJson(`${base}/json/list`, { timeout: 8000 });
  if (!Array.isArray(data)) throw new Error('Daftar target tidak valid.');
  return {
    base,
    version: await fetchJson(`${base}/json/version`, { timeout: 6000 }).catch(() => null),
    targets: data.filter((target) => target && target.id && target.type !== 'browser')
  };
}

export async function adbConnect(baseUrl, address) {
  const base = normalizeBridgeUrl(baseUrl);
  return fetchJson(`${base}/connect`, { method: 'POST', body: { address }, timeout: 30000 });
}

export async function adbRestart(baseUrl) {
  const base = normalizeBridgeUrl(baseUrl);
  return fetchJson(`${base}/restart-adb`, { method: 'POST', body: {}, timeout: 30000 });
}

export function remoteTargetFromBridge({ baseUrl, device, target }) {
  const base = normalizeBridgeUrl(baseUrl);
  const wsUrl = deriveWsUrl(base, device.serial, target.id);
  return makeRemoteTarget({
    bridgeUrl: base,
    device,
    target: { ...target, webSocketDebuggerUrl: wsUrl }
  });
}

export function remoteTargetFromDirect({ baseUrl, target }) {
  return makeRemoteTarget({
    bridgeUrl: normalizeBridgeUrl(baseUrl),
    device: {
      serial: 'direct',
      model: 'Endpoint langsung',
      state: 'device',
      direct: true
    },
    target
  });
}

export function targetStoreKey(target) {
  if (!target) return '';
  if (target.kind === 'local') return `local:${target.tabId}`;
  return `remote:${target.device?.serial || ''}:${target.id}`;
}
