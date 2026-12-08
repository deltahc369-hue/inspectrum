/*
 * Popup Inspectrum.
 * Menampilkan jalan pintas ke tab lokal dan status bridge Android.
 */

import { h, iconEl, iconButton, badge, toast, shortUrl, normalizeBridgeUrl, isAttachableUrl, formatNumber } from './src/dom.js';
import { iconSvg, LOGO_SVG } from './src/icons.js';
import { loadSettings, getSettings, applyTheme } from './src/settings.js';
import { listLocalTabs, fetchJson } from './src/connections.js';

const $ = (id) => document.getElementById(id);

const els = {
  brandMark: $('brandMark'),
  btnSettings: $('btnSettings'),
  btnInspectActive: $('btnInspectActive'),
  activeTabLabel: $('activeTabLabel'),
  inspectIcon: $('inspectIcon'),
  activeChevron: $('activeChevron'),
  btnOpenInspector: $('btnOpenInspector'),
  openIcon: $('openIcon'),
  openChevron: $('openChevron'),
  btnRefresh: $('btnRefresh'),
  tabList: $('tabList'),
  tabsTitle: $('tabsTitle'),
  bridgePill: $('bridgePill'),
  bridgeDot: $('bridgeDot'),
  bridgeText: $('bridgeText'),
  androidBox: $('androidBox'),
  version: $('version'),
  linkGuide: $('linkGuide'),
  linkReadme: $('linkReadme')
};

let activeTab = null;
let settings = getSettings();
let refreshing = false;

function setIcon(el, name, size = 16) {
  el.innerHTML = iconSvg(name, size);
}

function openInspectorQuery(query = '') {
  return chrome.runtime.sendMessage({ type: 'open-inspector', query }).catch(() => null);
}

function openInspectorTab(tabId) {
  return chrome.runtime.sendMessage({ type: 'open-inspector', tabId }).catch(() => null);
}

function openSettings() {
  openInspectorQuery('?view=welcome#settings');
}

function openReadme() {
  chrome.tabs.create({ url: chrome.runtime.getURL('README.md') }).catch(() => {});
}

function formatVersion(version) {
  return version?.Browser || version?.browser || '';
}

async function refreshActiveTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    activeTab = tab || null;
  } catch {
    activeTab = null;
  }
  if (!activeTab) {
    els.activeTabLabel.textContent = 'Tidak ada tab aktif';
    els.btnInspectActive.disabled = true;
    return;
  }
  const attachable = isAttachableUrl(activeTab.url);
  els.activeTabLabel.textContent = attachable
    ? `${activeTab.title || 'Tanpa judul'} · ${shortUrl(activeTab.url, 46)}`
    : 'Tab ini tidak dapat diinspeksi';
  els.btnInspectActive.disabled = !attachable;
  els.btnInspectActive.title = attachable ? 'Buka inspector untuk tab ini' : 'Hanya tab http/https/file yang dapat diinspeksi';
}

async function refreshLocalTabs() {
  try {
    const tabs = await listLocalTabs();
    renderTabs(tabs);
  } catch (error) {
    renderTabs([], error.message);
  }
}

function renderTabs(tabs, error = '') {
  els.tabsTitle.textContent = `Tab yang dapat diinspeksi (${formatNumber(tabs.length)})`;
  els.tabList.replaceChildren();
  if (error) {
    els.tabList.append(h('div', { class: 'alert' },
      iconEl('warning', 14),
      h('div', { text: error })
    ));
    return;
  }
  if (!tabs.length) {
    els.tabList.append(h('div', { class: 'empty', text: 'Tidak ada tab http/https/file yang terbuka.' }));
    return;
  }
  for (const tab of tabs.slice(0, 12)) {
    const row = h('div', {
      class: `tab-row${tab.active ? ' active' : ''}`,
      title: tab.url,
      onClick: () => openInspectorTab(tab.id)
    },
      h('span', { class: 'tab-fav' },
        tab.favIconUrl
          ? h('img', { src: tab.favIconUrl, alt: '' })
          : h('span', { html: iconSvg('globe', 13) })
      ),
      h('span', { class: 'tab-info' },
        h('span', { class: 'tab-name', text: tab.title || tab.url }),
        h('span', { class: 'tab-link', text: shortUrl(tab.url, 60) })
      ),
      tab.active ? h('span', { class: 'tab-tag active', text: 'aktif' }) : null
    );
    els.tabList.append(row);
  }
}

function setBridgeState(kind, text) {
  els.bridgeDot.className = `status-dot ${kind || ''}`;
  els.bridgeText.textContent = text;
}

function renderBridge(data) {
  els.androidBox.replaceChildren();
  if (!data) {
    els.androidBox.append(h('div', { class: 'hint' },
      h('span', { text: 'Bridge belum berjalan. Jalankan ' }),
      h('code', { text: 'python3 bridge/bridge.py' }),
      h('span', { text: ' lalu refresh.' })
    ));
  } else if (!data.adb?.available) {
    els.androidBox.append(h('div', { class: 'alert' },
      iconEl('warning', 14),
      h('div', {},
        h('strong', { text: 'ADB tidak ditemukan' }),
        h('div', { class: 'hint', text: 'Pasang Android Platform Tools dan pastikan perintah adb ada di PATH.' })
      )
    ));
  } else {
    const devices = data.devices || [];
    if (!devices.length) {
      els.androidBox.append(h('div', { class: 'hint' },
        h('span', { text: 'Tidak ada perangkat. Aktifkan USB debugging lalu sambungkan kabel, atau pakai ' }),
        h('code', { text: 'adb connect ip:5555' }),
        h('span', { text: '.' })
      ));
    } else {
      for (const device of devices.slice(0, 5)) {
        const online = device.state === 'device';
        els.androidBox.append(h('div', { class: 'android-device' },
          h('span', { class: 'icon-wrap', html: iconSvg('android', 16) }),
          h('span', { class: 'tab-info' },
            h('span', { class: 'name', text: device.model || device.serial || 'Perangkat Android' }),
            h('span', { class: 'serial', text: `${device.serial || ''}${online && device.chrome ? ' · Chrome aktif' : ''}` })
          ),
          h('span', { class: 'pill' },
            h('span', { class: `status-dot ${online ? 'online' : 'error'}` }),
            h('span', { text: online ? (device.chrome ? 'siap' : 'Chrome off') : device.state })
          )
        ));
      }
    }
  }
  els.androidBox.append(h('div', { class: 'actions' },
    h('button', { class: 'btn primary', type: 'button', onClick: () => openInspectorQuery('?view=welcome') },
      iconEl('inspect', 13), h('span', { text: 'Pilih halaman' })),
    h('button', { class: 'btn', type: 'button', onClick: () => { openInspectorQuery('?view=welcome'); setTimeout(openReadme, 200); } },
      iconEl('external', 13), h('span', { text: 'Panduan' })),
    h('button', { class: 'btn', type: 'button', onClick: () => refreshBridge(true) },
      iconEl('refresh', 13), h('span', { text: 'Refresh' }))
  ));
}

async function refreshBridge(manual = false) {
  if (refreshing) return;
  refreshing = true;
  setBridgeState('busy', 'memeriksa…');
  const base = normalizeBridgeUrl(settings.bridgeUrl);
  try {
    const data = await fetchJson(`${base}/devices`, { timeout: 6000 });
    setBridgeState(data.adb?.available ? 'online' : 'error', data.adb?.available ? `${data.devices?.length || 0} perangkat` : 'ADB off');
    renderBridge(data);
    if (manual) toast(`${data.devices?.length || 0} perangkat terdeteksi`, 'success', 1600);
  } catch (error) {
    setBridgeState('error', 'bridge off');
    renderBridge(null);
    if (manual) toast(error.message, 'error', 3500);
  } finally {
    refreshing = false;
  }
}

function refreshAll(manual = false) {
  return Promise.all([refreshActiveTab(), refreshLocalTabs(), refreshBridge(manual)]);
}

function bind() {
  els.btnInspectActive.addEventListener('click', () => {
    if (!activeTab || !isAttachableUrl(activeTab.url)) return;
    openInspectorTab(activeTab.id);
    window.close();
  });
  els.btnOpenInspector.addEventListener('click', () => {
    openInspectorQuery('?view=welcome');
    window.close();
  });
  els.btnRefresh.addEventListener('click', () => refreshAll(true));
  els.btnSettings.addEventListener('click', () => openSettings());
  els.linkGuide.addEventListener('click', (event) => {
    event.preventDefault();
    openInspectorQuery('?view=welcome');
  });
  els.linkReadme.addEventListener('click', (event) => {
    event.preventDefault();
    openReadme();
  });
}

async function init() {
  els.brandMark.innerHTML = LOGO_SVG;
  setIcon(els.btnSettings, 'settings', 16);
  setIcon(els.inspectIcon, 'inspect', 17);
  setIcon(els.openIcon, 'panelRight', 17);
  setIcon(els.openChevron, 'chevronRight', 14);
  setIcon(els.activeChevron, 'chevronRight', 14);
  setIcon(els.btnRefresh, 'refresh', 14);
  await loadSettings();
  settings = getSettings();
  applyTheme(settings.theme);
  els.version.textContent = `v${chrome.runtime.getManifest().version}`;
  bind();

  // Dapatkan pengaturan terbaru jika diubah dari tab inspector.
  try {
    const fresh = await chrome.storage.local.get({ theme: settings.theme, bridgeUrl: settings.bridgeUrl });
    settings = { ...settings, ...fresh };
    applyTheme(settings.theme);
  } catch { /* abaikan */ }

  refreshAll(false);
}

init().catch((error) => {
  console.error(error);
  els.tabList.replaceChildren(h('div', { class: 'alert' }, iconEl('warning', 14), h('div', { text: `Popup gagal dimuat: ${error.message}` })));
});
