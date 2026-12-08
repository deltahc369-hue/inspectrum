/*
 * Inspectrum — service worker
 * Tugas utama: menyediakan jalan pintas (context menu & keyboard shortcut)
 * untuk membuka halaman inspector. Semua sesi debugging dijalankan dari
 * halaman inspector (extension page) agar lifecycle-nya jelas.
 */

const INSPECTOR_PAGE = 'inspector.html';

const DEFAULTS = {
  bridgeUrl: 'http://127.0.0.1:9333',
  theme: 'dark',
  autoScreencast: true,
  screencastQuality: 60,
  networkPreserveLog: false,
  consoleTimestamps: true,
  lastPanel: 'elements',
  welcomeSeen: false
};

function isAttachable(url) {
  return typeof url === 'string' && /^(https?|file):/i.test(url);
}

async function openInspector(tabId, extra = '') {
  let query = extra;
  if (typeof tabId === 'number') {
    query = `?tabId=${encodeURIComponent(tabId)}`;
  } else if (!query) {
    query = '?view=connections';
  }
  const url = chrome.runtime.getURL(`${INSPECTOR_PAGE}${query}`);
  const existing = await chrome.tabs.query({ url: chrome.runtime.getURL(`${INSPECTOR_PAGE}*`) });
  if (existing.length) {
    const tab = existing[0];
    await chrome.tabs.update(tab.id, { active: true, url });
    if (tab.windowId != null) {
      await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    }
    return tab.id;
  }
  const tab = await chrome.tabs.create({ url });
  return tab.id;
}

chrome.runtime.onInstalled.addListener(async (details) => {
  const stored = await chrome.storage.local.get(DEFAULTS).catch(() => ({}));
  const values = {};
  for (const [key, value] of Object.entries(DEFAULTS)) {
    if (stored[key] === undefined) values[key] = value;
  }
  if (Object.keys(values).length) {
    await chrome.storage.local.set(values).catch(() => {});
  }

  await chrome.contextMenus.removeAll().catch(() => {});
  chrome.contextMenus.create({
    id: 'inspect-page',
    title: 'Inspect dengan Inspectrum',
    contexts: ['page', 'frame', 'selection', 'link', 'image']
  });
  chrome.contextMenus.create({
    id: 'open-inspector',
    title: 'Buka Inspectrum',
    contexts: ['action']
  });

  if (details.reason === 'install') {
    await openInspector(undefined, '?view=welcome');
  }
});

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId === 'inspect-page' && typeof info.tabId === 'number') {
    const tab = await chrome.tabs.get(info.tabId).catch(() => null);
    if (tab && isAttachable(tab.url)) {
      await openInspector(tab.id);
    } else {
      await openInspector(undefined, '?view=connections');
    }
    return;
  }
  if (info.menuItemId === 'open-inspector') {
    await openInspector(undefined, '?view=connections');
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'open-inspector') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab && isAttachable(tab.url)) {
    await openInspector(tab.id);
  } else {
    await openInspector(undefined, '?view=connections');
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== 'open-inspector') return;
  (async () => {
    try {
      const id = await openInspector(message.tabId, message.query);
      sendResponse({ ok: true, tabId: id });
    } catch (error) {
      sendResponse({ ok: false, error: error.message });
    }
  })();
  return true;
});
