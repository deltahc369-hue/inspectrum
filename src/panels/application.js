/* Panel Application: storage, cookies, IndexedDB, cache, service worker, usage. */

import {
  h, clear, iconButton, button, badge, toast, copyText, promptDialog, confirmDialog,
  modal, debounce, formatBytes, formatDateTime, formatNumber, truncate
} from '../dom.js';
import { iconSvg } from '../icons.js';

const SECTIONS = {
  local: { title: 'Local Storage', icon: 'storage' },
  session: { title: 'Session Storage', icon: 'clock' },
  cookies: { title: 'Cookies', icon: 'cookie' },
  idb: { title: 'IndexedDB', icon: 'database' },
  cache: { title: 'Cache Storage', icon: 'layers' },
  sw: { title: 'Service Workers', icon: 'code' },
  usage: { title: 'Penyimpanan Situs', icon: 'grid' }
};

export function createApplicationPanel(ctx) {
  let cdp = null;
  let target = null;
  let origin = '';
  let host = '';
  let section = 'local';
  let domainsReady = false;
  let localItems = [];
  let sessionItems = [];
  let cookies = [];
  let idbDbNames = [];
  let idbDatabase = null;
  let idbStores = [];
  let idbStore = null;
  let idbEntries = [];
  let idbSkip = 0;
  let idbHasMore = false;
  let idbPageSize = 50;
  let idbToken = 0;
  let cacheNames = [];
  let cacheSelected = null;
  let cacheEntries = [];
  let cacheSkip = 0;
  let cacheHasMore = false;
  let cachePageSize = 50;
  let swRegistrations = [];
  let usage = null;
  let offs = [];
  let disposed = false;

  const nav = h('aside', { class: 'app-nav' });
  const originBar = h('div', { class: 'origin-bar' },
    h('span', { class: 'icon-wrap', html: iconSvg('globe', 13) }),
    h('span', { id: 'originText', text: 'Mendeteksi origin…' })
  );
  const contentTitle = h('span', { class: 'app-content-title', text: 'Local Storage' });
  const contentActions = h('div', { class: 'row', style: { gap: '4px' } });
  const contentBody = h('div', { class: 'app-content-body' });
  const head = h('div', { class: 'app-content-head' }, contentTitle, h('span', { class: 'spacer' }), contentActions);
  const panel = h('section', { class: 'panel', id: 'panel-application', dataset: { panel: 'application' } },
    h('div', { class: 'app-layout' },
      nav,
      h('div', { class: 'app-content' }, originBar, head, contentBody)
    )
  );

  const navItems = new Map();
  const addNavItem = (key) => {
    const info = SECTIONS[key];
    const item = h('div', { class: 'app-nav-item', dataset: { section: key }, title: info.title },
      h('span', { class: 'icon-wrap', html: iconSvg(info.icon, 15) }),
      h('span', { text: info.title }),
      h('span', { class: 'app-nav-count', text: '' })
    );
    item.addEventListener('click', () => switchSection(key));
    nav.append(item);
    navItems.set(key, item);
  };
  nav.append(h('div', { class: 'app-nav-title', text: 'Storage & Cookie' }));
  for (const key of ['local', 'session', 'cookies', 'idb', 'cache']) addNavItem(key);
  nav.append(h('div', { class: 'app-nav-title', text: 'Lanjutan' }));
  for (const key of ['sw', 'usage']) addNavItem(key);

  /* -------------------------------------------------------------- */
  /* Lifecycle                                                      */
  /* -------------------------------------------------------------- */

  function onConnect(session, newTarget) {
    cleanup();
    cdp = session;
    target = newTarget;
    domainsReady = false;
    origin = '';
    host = '';
    section = 'local';
    localItems = [];
    sessionItems = [];
    cookies = [];
    idbDbNames = [];
    idbDatabase = null;
    idbStores = [];
    idbStore = null;
    idbEntries = [];
    cacheNames = [];
    cacheSelected = null;
    cacheEntries = [];
    swRegistrations = [];
    usage = null;
    clear(contentBody);
    updateNav();
    originBar.querySelector('span:last-child').textContent = 'Mendeteksi origin…';

    offs = [
      cdp.on('DOMStorage.domStorageItemAdded', onStorageEvent),
      cdp.on('DOMStorage.domStorageItemUpdated', onStorageEvent),
      cdp.on('DOMStorage.domStorageItemRemoved', onStorageEvent),
      cdp.on('DOMStorage.domStorageItemsCleared', onStorageEvent),
      cdp.on('Page.frameNavigated', (evt) => {
        if (!evt.frame?.parentId) {
          setTimeout(() => refreshOrigin().then(() => reloadSection()), 350);
        }
      })
    ];
  }

  function cleanup() {
    for (const off of offs) { try { off(); } catch { /* abaikan */ } }
    offs = [];
  }

  function onDisconnect() {
    cleanup();
    cdp = null;
    origin = '';
    clear(contentBody);
    clear(contentActions);
    navItems.forEach((item) => item.querySelector('.app-nav-count').textContent = '');
  }

  async function ensureDomains() {
    if (!cdp || domainsReady) return;
    domainsReady = true;
    await cdp.send('Network.enable').catch(() => {});
  }

  async function evalPage(expression, timeout = 15000) {
    if (!cdp) throw new Error('Tidak terhubung ke target.');
    const res = await cdp.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      silent: true,
      userGesture: true
    }, { timeout });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Evaluasi gagal.');
    }
    return res.result?.value;
  }

  async function refreshOrigin() {
    if (!cdp) return;
    try {
      const res = await cdp.send('Runtime.evaluate', {
        expression: '({origin: location.origin, url: location.href, title: document.title})',
        returnByValue: true,
        silent: true
      });
      const value = res.result?.value || {};
      origin = value.origin || '';
      if (!origin || origin === 'null') {
        try { origin = new URL(value.url || target?.url || '').origin; } catch { origin = value.url || ''; }
      }
      try { host = new URL(value.url || target?.url || '').hostname; } catch { host = ''; }
      originBar.querySelector('span:last-child').textContent = `${origin || '(origin tidak diketahui)'}${value.title ? ` — ${value.title}` : ''}`;
      originBar.title = value.url || '';
    } catch (error) {
      origin = '';
      originBar.querySelector('span:last-child').textContent = `Tidak dapat mendeteksi origin: ${error.message}`;
    }
  }

  /* -------------------------------------------------------------- */
  /* Nav / section                                                  */
  /* -------------------------------------------------------------- */

  function switchSection(next) {
    section = next;
    updateNav();
    reloadSection();
  }

  function updateNav() {
    for (const [key, item] of navItems) item.classList.toggle('active', key === section);
    navItems.get('local')?.querySelector('.app-nav-count').replaceChildren(document.createTextNode(String(localItems.length || '')));
    navItems.get('session')?.querySelector('.app-nav-count').replaceChildren(document.createTextNode(String(sessionItems.length || '')));
    navItems.get('cookies')?.querySelector('.app-nav-count').replaceChildren(document.createTextNode(String(cookies.length || '')));
    navItems.get('idb')?.querySelector('.app-nav-count').replaceChildren(document.createTextNode(String(idbDbNames.length || '')));
    navItems.get('cache')?.querySelector('.app-nav-count').replaceChildren(document.createTextNode(String(cacheNames.length || '')));
    navItems.get('sw')?.querySelector('.app-nav-count').replaceChildren(document.createTextNode(String(swRegistrations.length || '')));
    const info = SECTIONS[section];
    contentTitle.textContent = info.title;
  }

  async function reloadSection() {
    if (!cdp) return;
    if (!origin) await refreshOrigin();
    if (!origin) {
      renderEmpty('Origin tidak diketahui', 'Halaman ini mungkin belum dimuat atau menggunakan origin opaque.');
      return;
    }
    await ensureDomains();
    try {
      if (section === 'local' || section === 'session') await loadDomStorage(section === 'local');
      else if (section === 'cookies') await loadCookies();
      else if (section === 'idb') await loadIdbNames();
      else if (section === 'cache') await loadCacheNames();
      else if (section === 'sw') await loadServiceWorkers();
      else if (section === 'usage') await loadUsage();
    } catch (error) {
      renderError(error.message);
    }
  }

  function setActions(...nodes) {
    clear(contentActions);
    contentActions.append(...nodes.filter(Boolean));
  }

  function renderLoading(text = 'Memuat…') {
    clear(contentBody);
    contentBody.append(h('div', { class: 'empty small', text }));
  }

  function renderEmpty(title, detail) {
    clear(contentBody);
    contentBody.append(h('div', { class: 'empty' },
      h('span', { class: 'icon-wrap', html: iconSvg('database', 28) }),
      h('strong', { text: title }),
      h('span', { text: detail || '' })
    ));
  }

  function renderError(message) {
    clear(contentBody);
    contentBody.append(h('div', { class: 'empty' },
      h('span', { class: 'icon-wrap', html: iconSvg('warning', 26) }),
      h('strong', { text: 'Gagal memuat data' }),
      h('span', { text: message })
    ));
  }

  /* -------------------------------------------------------------- */
  /* Local / session storage                                        */
  /* -------------------------------------------------------------- */

  async function loadDomStorage(isLocal) {
    renderLoading();
    const entries = await evalPage(`(() => {
      const s = ${isLocal ? 'localStorage' : 'sessionStorage'};
      return Object.keys(s).map((key) => [key, s.getItem(key)]);
    })()`);
    const items = (entries || []).map(([key, value]) => ({ key, value }));
    if (isLocal) localItems = items; else sessionItems = items;
    updateNav();
    renderDomStorage(isLocal);
  }

  function renderDomStorage(isLocal) {
    const items = isLocal ? localItems : sessionItems;
    setActions(
      button('Tambah', {
        icon: 'plus', className: 'btn-small btn-primary',
        onClick: () => addStorageItem(isLocal)
      }),
      iconButton('trash', { title: 'Kosongkan storage', onClick: () => clearStorage(isLocal) }),
      iconButton('refresh', { title: 'Muat ulang', onClick: () => loadDomStorage(isLocal) })
    );
    clear(contentBody);
    if (!items.length) {
      contentBody.append(h('div', { class: 'empty small', text: `${SECTIONS[isLocal ? 'local' : 'session'].title} kosong.` }));
      return;
    }
    const table = h('table', { class: 'storage-table' },
      h('thead', h('tr',
        h('th', { text: 'Key' }),
        h('th', { text: 'Value' }),
        h('th', { class: 'right', text: 'Aksi' })
      )),
      h('tbody', items.map((item) => h('tr',
        h('td', { class: 'cell-key', text: item.key, title: item.key }),
        h('td', { class: 'cell-value', text: item.value, title: item.value }),
        h('td', { class: 'actions' },
          iconButton('edit', { title: 'Edit', size: 13, onClick: () => editStorageItem(isLocal, item) }),
          iconButton('copy', { title: 'Copy value', size: 13, onClick: () => copyText(item.value) }),
          iconButton('trash', { title: 'Hapus', size: 13, onClick: () => deleteStorageItem(isLocal, item.key) })
        )
      )))
    );
    contentBody.append(table);
  }

  async function addStorageItem(isLocal) {
    const values = await openForm({
      title: `Tambah ${isLocal ? 'Local' : 'Session'} Storage`,
      fields: [
        { name: 'key', label: 'Key', placeholder: 'nama-key' },
        { name: 'value', label: 'Value', placeholder: 'nilai', multiline: true }
      ],
      submitLabel: 'Tambah'
    });
    if (!values) return;
    if (!values.key) { toast('Key tidak boleh kosong.', 'warn'); return; }
    try {
      await evalPage(`(${isLocal ? 'localStorage' : 'sessionStorage'}).setItem(${JSON.stringify(values.key)}, ${JSON.stringify(values.value || '')})`);
      await loadDomStorage(isLocal);
      toast('Item ditambahkan', 'success', 1500);
    } catch (error) { toast(`Gagal menambah: ${error.message}`, 'error'); }
  }

  async function editStorageItem(isLocal, item) {
    const value = await promptDialog({
      title: 'Edit storage value',
      label: item.key,
      value: item.value,
      multiline: true,
      confirmLabel: 'Simpan'
    });
    if (value === null) return;
    try {
      await evalPage(`(${isLocal ? 'localStorage' : 'sessionStorage'}).setItem(${JSON.stringify(item.key)}, ${JSON.stringify(value)})`);
      await loadDomStorage(isLocal);
    } catch (error) { toast(`Gagal menyimpan: ${error.message}`, 'error'); }
  }

  async function deleteStorageItem(isLocal, key) {
    try {
      await evalPage(`(${isLocal ? 'localStorage' : 'sessionStorage'}).removeItem(${JSON.stringify(key)})`);
      await loadDomStorage(isLocal);
    } catch (error) { toast(`Gagal menghapus: ${error.message}`, 'error'); }
  }

  async function clearStorage(isLocal) {
    const ok = await confirmDialog('Kosongkan storage?', `${isLocal ? 'Local' : 'Session'} Storage untuk ${origin} akan dihapus.`, 'Kosongkan', true);
    if (!ok) return;
    try {
      await evalPage(`(${isLocal ? 'localStorage' : 'sessionStorage'}).clear()`);
      await loadDomStorage(isLocal);
      toast('Storage dikosongkan', 'success', 1500);
    } catch (error) { toast(`Gagal mengosongkan: ${error.message}`, 'error'); }
  }

  const refreshStorage = debounce(() => {
    if (section === 'local' || section === 'session') loadDomStorage(section === 'local').catch(() => {});
  }, 250);

  function onStorageEvent() {
    if (section === 'local' || section === 'session') refreshStorage();
  }

  /* -------------------------------------------------------------- */
  /* Cookies                                                        */
  /* -------------------------------------------------------------- */

  async function loadCookies() {
    renderLoading();
    const res = await cdp.send('Storage.getCookies', {});
    const all = res.cookies || [];
    cookies = all.filter((cookie) => cookieMatchesHost(cookie, host));
    updateNav();
    renderCookies();
  }

  function cookieMatchesHost(cookie, currentHost) {
    if (!currentHost) return true;
    const domain = String(cookie.domain || '').replace(/^\./, '');
    const normalized = currentHost.replace(/^\./, '');
    return normalized === domain || normalized.endsWith(`.${domain}`) || (cookie.hostOnly && normalized === domain);
  }

  function renderCookies() {
    setActions(
      button('Tambah cookie', { icon: 'plus', className: 'btn-small btn-primary', onClick: addCookie }),
      iconButton('trash', { title: 'Hapus semua cookie situs ini', onClick: clearCookies }),
      iconButton('refresh', { title: 'Muat ulang', onClick: loadCookies })
    );
    clear(contentBody);
    if (!cookies.length) {
      contentBody.append(h('div', { class: 'empty small', text: 'Tidak ada cookie untuk host ini.' }));
      return;
    }
    const table = h('table', { class: 'storage-table' },
      h('thead', h('tr',
        h('th', { text: 'Nama' }),
        h('th', { text: 'Nilai' }),
        h('th', { text: 'Domain' }),
        h('th', { text: 'Path' }),
        h('th', { text: 'Kedaluwarsa' }),
        h('th', { text: 'Flag' }),
        h('th', { text: 'Ukuran' }),
        h('th', { class: 'right', text: 'Aksi' })
      )),
      h('tbody', cookies.map((cookie) => h('tr',
        h('td', { class: 'cell-key', text: cookie.name }),
        h('td', { class: 'cell-value', text: truncate(cookie.value, 220), title: cookie.value }),
        h('td', { text: cookie.domain }),
        h('td', { text: cookie.path }),
        h('td', { class: 'muted', text: cookie.expires > 0 ? formatDateTime(cookie.expires * 1000) : 'Session' }),
        h('td', h('div', { class: 'row', style: { gap: '3px', flexWrap: 'wrap' } },
          cookie.httpOnly ? badge('HttpOnly', 'warn') : null,
          cookie.secure ? badge('Secure', 'success') : null,
          cookie.sameSite ? badge(cookie.sameSite, 'info') : null
        )),
        h('td', { class: 'muted', text: `${cookie.name.length + cookie.value.length} B` }),
        h('td', { class: 'actions' },
          iconButton('edit', { title: 'Edit cookie', size: 13, onClick: () => editCookie(cookie) }),
          iconButton('copy', { title: 'Copy value', size: 13, onClick: () => copyText(cookie.value) }),
          iconButton('trash', { title: 'Hapus cookie', size: 13, onClick: () => deleteCookie(cookie) })
        )
      )))
    );
    contentBody.append(table);
  }

  function cookieFields(cookie = null) {
    return [
      { name: 'name', label: 'Nama', value: cookie?.name || '', placeholder: 'session_id' },
      { name: 'value', label: 'Nilai', value: cookie?.value || '', multiline: true },
      { name: 'domain', label: 'Domain', value: cookie?.domain || host, placeholder: host || 'example.com' },
      { name: 'path', label: 'Path', value: cookie?.path || '/', placeholder: '/' },
      { name: 'secure', label: 'Secure', type: 'checkbox', value: cookie?.secure || false },
      { name: 'httpOnly', label: 'HttpOnly', type: 'checkbox', value: cookie?.httpOnly || false },
      {
        name: 'sameSite',
        label: 'SameSite',
        type: 'select',
        value: cookie?.sameSite || '',
        options: [['', '(default)'], ['Strict', 'Strict'], ['Lax', 'Lax'], ['None', 'None']]
      }
    ];
  }

  async function addCookie() {
    const values = await openForm({
      title: 'Tambah cookie',
      fields: cookieFields(),
      submitLabel: 'Tambah cookie'
    });
    if (!values) return;
    if (!values.name) { toast('Nama cookie tidak boleh kosong.', 'warn'); return; }
    try {
      await cdp.send('Network.setCookie', {
        url: originUrl(),
        name: values.name,
        value: values.value || '',
        domain: values.domain || undefined,
        path: values.path || '/',
        secure: Boolean(values.secure),
        httpOnly: Boolean(values.httpOnly),
        sameSite: values.sameSite || undefined
      });
      await loadCookies();
      toast('Cookie ditambahkan', 'success', 1500);
    } catch (error) { toast(`Gagal menambah cookie: ${error.message}`, 'error'); }
  }

  async function editCookie(cookie) {
    const values = await openForm({
      title: `Edit cookie: ${cookie.name}`,
      fields: cookieFields(cookie),
      submitLabel: 'Simpan'
    });
    if (!values) return;
    try {
      await cdp.send('Network.deleteCookies', { name: cookie.name, domain: cookie.domain, path: cookie.path }).catch(() => {});
      await cdp.send('Network.setCookie', {
        url: originUrl(),
        name: values.name,
        value: values.value || '',
        domain: values.domain || undefined,
        path: values.path || '/',
        secure: Boolean(values.secure),
        httpOnly: Boolean(values.httpOnly),
        sameSite: values.sameSite || undefined
      });
      await loadCookies();
      toast('Cookie diperbarui', 'success', 1500);
    } catch (error) { toast(`Gagal mengedit cookie: ${error.message}`, 'error'); }
  }

  async function deleteCookie(cookie) {
    try {
      await cdp.send('Network.deleteCookies', { name: cookie.name, domain: cookie.domain, path: cookie.path });
      await loadCookies();
    } catch (error) { toast(`Gagal menghapus cookie: ${error.message}`, 'error'); }
  }

  async function clearCookies() {
    const ok = await confirmDialog('Hapus semua cookie?', `Semua cookie untuk ${host} akan dihapus.`, 'Hapus semua', true);
    if (!ok) return;
    try {
      for (const cookie of cookies) {
        await cdp.send('Network.deleteCookies', { name: cookie.name, domain: cookie.domain, path: cookie.path }).catch(() => {});
      }
      await loadCookies();
      toast('Cookie situs dihapus', 'success', 1500);
    } catch (error) { toast(`Gagal menghapus cookie: ${error.message}`, 'error'); }
  }

  function originUrl() {
    if (origin && origin !== 'null') return `${origin}/`;
    try { return new URL(target?.url || '').href; } catch { return target?.url || 'http://localhost/'; }
  }

  /* -------------------------------------------------------------- */
  /* IndexedDB                                                      */
  /* -------------------------------------------------------------- */

  async function loadIdbNames() {
    renderLoading();
    idbDbNames = await evalPage('indexedDB.databases().then((dbs) => dbs.map((db) => db.name).filter(Boolean))') || [];
    updateNav();
    if (idbDatabase && !idbDbNames.includes(idbDatabase)) idbDatabase = null;
    if (!idbDatabase && idbDbNames.length) {
      await selectDatabase(idbDbNames[0]);
      return;
    }
    renderIdb();
  }

  async function selectDatabase(name) {
    idbDatabase = name;
    idbStores = [];
    idbStore = null;
    idbEntries = [];
    idbSkip = 0;
    if (!name) { renderIdb(); return; }
    renderLoading();
    try {
      idbStores = await evalPage(`(async () => {
        const db = await new Promise((resolve, reject) => {
          const req = indexedDB.open(${JSON.stringify(name)});
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error || new Error('Gagal membuka database'));
          req.onblocked = () => reject(new Error('Database diblokir oleh koneksi lain'));
        });
        try {
          return [...db.objectStoreNames].map((storeName) => {
            const tx = db.transaction(storeName, 'readonly');
            const store = tx.objectStore(storeName);
            const keyPath = Array.isArray(store.keyPath) ? store.keyPath.join(',') : (store.keyPath || '');
            return {
              name: storeName,
              keyPath,
              autoIncrement: Boolean(store.autoIncrement),
              indexes: [...store.indexNames].map((indexName) => ({ name: indexName }))
            };
          });
        } finally { db.close(); }
      })()`) || [];
      if (idbStores.length) await selectStore(idbStores[0].name);
      else renderIdb();
    } catch (error) {
      renderIdb();
      toast(`Gagal membuka database: ${error.message}`, 'error');
    }
  }

  async function selectStore(name) {
    idbStore = name;
    idbEntries = [];
    idbSkip = 0;
    await loadIdbData(true);
  }

  async function loadIdbData(reset = false) {
    if (!idbDatabase || !idbStore) { renderIdb(); return; }
    const token = ++idbToken;
    if (reset) { idbEntries = []; idbSkip = 0; }
    try {
      const result = await evalPage(`(async () => {
        const db = await new Promise((resolve, reject) => {
          const req = indexedDB.open(${JSON.stringify(idbDatabase)});
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error || new Error('Gagal membuka database'));
          req.onblocked = () => reject(new Error('Database diblokir oleh koneksi lain'));
        });
        try {
          const tx = db.transaction(${JSON.stringify(idbStore)}, 'readonly');
          const store = tx.objectStore(${JSON.stringify(idbStore)});
          const safe = (value) => {
            try {
              return JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? item.toString() : item);
            } catch { return String(value); }
          };
          const entries = [];
          let skipped = 0;
          let hasMore = false;
          await new Promise((resolve, reject) => {
            const req = store.openCursor();
            req.onerror = () => reject(req.error || new Error('Gagal membaca cursor'));
            req.onsuccess = () => {
              const cursor = req.result;
              if (!cursor) { resolve(); return; }
              if (skipped < ${idbSkip}) { skipped += 1; cursor.continue(); return; }
              if (entries.length >= ${idbPageSize}) { hasMore = true; resolve(); return; }
              entries.push({ key: safe(cursor.key), primaryKey: safe(cursor.primaryKey), value: safe(cursor.value) });
              cursor.continue();
            };
          });
          return { entries, hasMore };
        } finally { db.close(); }
      })()`, 30000);
      if (token !== idbToken) return;
      const entries = result?.entries || [];
      idbEntries = idbEntries.concat(entries);
      idbSkip += entries.length;
      idbHasMore = Boolean(result?.hasMore);
      renderIdb();
    } catch (error) {
      if (token !== idbToken) return;
      renderIdb();
      toast(`Gagal membaca IndexedDB: ${error.message}`, 'error');
    }
  }

  function renderIdb() {
    setActions(
      iconButton('refresh', { title: 'Muat ulang', onClick: () => loadIdbNames() }),
      idbDatabase ? button('Hapus DB', { icon: 'trash', className: 'btn-small btn-danger', onClick: deleteIdbDatabase }) : null,
      idbStore ? button('Kosongkan store', { icon: 'clear', className: 'btn-small', onClick: clearIdbStore }) : null
    );
    clear(contentBody);
    if (!idbDbNames.length) {
      contentBody.append(h('div', { class: 'empty small', text: 'Tidak ada database IndexedDB untuk origin ini.' }));
      return;
    }
    const bar = h('div', { class: 'row', style: { padding: '8px 12px', borderBottom: '1px solid var(--border-soft)' } });
    const dbSelect = h('select', { class: 'select select-small', style: { minWidth: '160px' } },
      idbDbNames.map((name) => h('option', { value: name, text: name, selected: name === idbDatabase }))
    );
    dbSelect.addEventListener('change', () => selectDatabase(dbSelect.value));
    const storeSelect = h('select', { class: 'select select-small', style: { minWidth: '140px' } },
      idbStores.length ? idbStores.map((store) => h('option', { value: store.name, text: store.name, selected: store.name === idbStore })) : h('option', { text: '(tidak ada store)' })
    );
    storeSelect.disabled = !idbStores.length;
    storeSelect.addEventListener('change', () => selectStore(storeSelect.value));
    bar.append(
      h('span', { class: 'muted small', text: 'Database' }), dbSelect,
      h('span', { class: 'muted small', text: 'Store' }), storeSelect,
      h('span', { class: 'spacer' }),
      h('span', { class: 'muted small', text: `${idbEntries.length}${idbHasMore ? '+' : ''} entri` })
    );
    contentBody.append(bar);

    const store = idbStores.find((s) => s.name === idbStore);
    if (store) {
      const meta = h('div', { class: 'row wrap', style: { padding: '6px 12px', borderBottom: '1px solid var(--border-soft)', gap: '6px' } },
        badge(`keyPath: ${store.keyPath || '(inline)'}`, 'info'),
        store.autoIncrement ? badge('autoIncrement', 'purple') : null,
        ...(store.indexes || []).map((idx) => badge(`index ${idx.name}`, 'muted'))
      );
      contentBody.append(meta);
    }

    if (!idbEntries.length) {
      contentBody.append(h('div', { class: 'empty small', text: idbStore ? 'Store ini kosong.' : 'Pilih database dan object store.' }));
      return;
    }
    const table = h('table', { class: 'storage-table' },
      h('thead', h('tr',
        h('th', { text: 'Key' }),
        h('th', { text: 'Primary Key' }),
        h('th', { text: 'Value' }),
        h('th', { class: 'right', text: 'Aksi' })
      )),
      h('tbody', idbEntries.map((entry) => h('tr',
        h('td', { class: 'cell-key', text: truncate(entry.key, 220), title: entry.key }),
        h('td', { class: 'muted', text: truncate(entry.primaryKey, 220), title: entry.primaryKey }),
        h('td', { class: 'cell-value', text: truncate(entry.value, 400), title: entry.value }),
        h('td', { class: 'actions' },
          iconButton('eye', { title: 'Lihat value', size: 13, onClick: () => viewIdbValue(entry.value) }),
          iconButton('copy', { title: 'Copy JSON', size: 13, onClick: () => copyText(entry.value) })
        )
      )))
    );
    contentBody.append(table);
    if (idbHasMore) {
      contentBody.append(h('div', { class: 'row', style: { padding: '8px 12px' } },
        button('Muat 50 lagi', { icon: 'arrowDown', className: 'btn-small', onClick: () => loadIdbData(false) })
      ));
    }
  }

  function viewIdbValue(text) {
    modal({
      title: 'IndexedDB value',
      width: 760,
      body: h('pre', { class: 'body-preview', style: { maxHeight: '60vh' }, text: text || '(kosong)' }),
      actions: [{ label: 'Copy', icon: 'copy', onClick: () => copyText(text || '') }, { label: 'Tutup', variant: 'ghost' }]
    });
  }

  async function deleteIdbDatabase() {
    if (!idbDatabase) return;
    const ok = await confirmDialog('Hapus database?', `IndexedDB "${idbDatabase}" akan dihapus permanen.`, 'Hapus database', true);
    if (!ok) return;
    try {
      await evalPage(`new Promise((resolve, reject) => {
        const req = indexedDB.deleteDatabase(${JSON.stringify(idbDatabase)});
        req.onsuccess = () => resolve(true);
        req.onerror = () => reject(req.error || new Error('Gagal menghapus database'));
        req.onblocked = () => reject(new Error('Database sedang digunakan oleh tab lain'));
      })`);
      idbDatabase = null;
      await loadIdbNames();
      toast('Database dihapus', 'success', 1500);
    } catch (error) { toast(`Gagal menghapus database: ${error.message}`, 'error'); }
  }

  async function clearIdbStore() {
    if (!idbDatabase || !idbStore) return;
    const ok = await confirmDialog('Kosongkan object store?', `Semua entri di "${idbStore}" akan dihapus.`, 'Kosongkan', true);
    if (!ok) return;
    try {
      await evalPage(`(async () => {
        const db = await new Promise((resolve, reject) => {
          const req = indexedDB.open(${JSON.stringify(idbDatabase)});
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error || new Error('Gagal membuka database'));
          req.onblocked = () => reject(new Error('Database diblokir oleh koneksi lain'));
        });
        try {
          await new Promise((resolve, reject) => {
            const tx = db.transaction(${JSON.stringify(idbStore)}, 'readwrite');
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error || new Error('Gagal mengosongkan store'));
            tx.objectStore(${JSON.stringify(idbStore)}).clear();
          });
        } finally { db.close(); }
        return true;
      })()`);
      await loadIdbData(true);
      toast('Object store dikosongkan', 'success', 1500);
    } catch (error) { toast(`Gagal mengosongkan store: ${error.message}`, 'error'); }
  }

  /* -------------------------------------------------------------- */
  /* Cache storage                                                  */
  /* -------------------------------------------------------------- */

  async function loadCacheNames() {
    renderLoading();
    try {
      const res = await cdp.send('CacheStorage.requestCacheNames', { securityOrigin: origin });
      cacheNames = res.caches || [];
      if (cacheSelected && !cacheNames.some((c) => c.cacheId === cacheSelected.cacheId)) cacheSelected = null;
      updateNav();
      if (!cacheSelected && cacheNames.length) {
        await openCache(cacheNames[0]);
        return;
      }
      renderCache();
    } catch (error) {
      if (/not supported|not found|wasn't found/i.test(error.message)) {
        renderEmpty('Cache Storage tidak tersedia', 'Target ini tidak mengekspos Cache Storage API.');
      } else {
        throw error;
      }
    }
  }

  async function openCache(cache) {
    cacheSelected = cache;
    cacheEntries = [];
    cacheSkip = 0;
    await loadCacheEntries(true);
  }

  async function loadCacheEntries(reset = false) {
    if (!cacheSelected) { renderCache(); return; }
    if (reset) { cacheEntries = []; cacheSkip = 0; }
    renderLoading();
    try {
      const res = await cdp.send('CacheStorage.requestEntries', {
        cacheId: cacheSelected.cacheId,
        skipCount: cacheSkip,
        pageSize: cachePageSize
      });
      cacheEntries = cacheEntries.concat(res.cacheDataEntries || []);
      cacheSkip += (res.cacheDataEntries || []).length;
      cacheHasMore = Boolean(res.hasMore);
      renderCache();
    } catch (error) {
      renderCache();
      toast(`Gagal membaca cache: ${error.message}`, 'error');
    }
  }

  function renderCache() {
    setActions(
      iconButton('refresh', { title: 'Muat ulang', onClick: loadCacheNames }),
      cacheSelected ? button('Hapus cache', { icon: 'trash', className: 'btn-small btn-danger', onClick: deleteCache }) : null
    );
    clear(contentBody);
    if (!cacheNames.length) {
      contentBody.append(h('div', { class: 'empty small', text: 'Tidak ada Cache Storage untuk origin ini.' }));
      return;
    }
    const bar = h('div', { class: 'row', style: { padding: '8px 12px', borderBottom: '1px solid var(--border-soft)' } });
    const select = h('select', { class: 'select select-small', style: { minWidth: '220px' } },
      cacheNames.map((cache) => h('option', { value: cache.cacheId, text: cache.cacheName, selected: cacheSelected?.cacheId === cache.cacheId }))
    );
    select.addEventListener('change', () => {
      const cache = cacheNames.find((c) => c.cacheId === select.value);
      if (cache) openCache(cache);
    });
    bar.append(h('span', { class: 'muted small', text: 'Cache' }), select, h('span', { class: 'spacer' }), h('span', { class: 'muted small', text: `${cacheEntries.length}${cacheHasMore ? '+' : ''} entri` }));
    contentBody.append(bar);
    if (!cacheEntries.length) {
      contentBody.append(h('div', { class: 'empty small', text: cacheSelected ? 'Cache ini kosong.' : 'Pilih cache.' }));
      return;
    }
    const table = h('table', { class: 'storage-table' },
      h('thead', h('tr',
        h('th', { text: 'Request URL' }),
        h('th', { text: 'Method' }),
        h('th', { text: 'Status' }),
        h('th', { text: 'Response Headers' }),
        h('th', { class: 'right', text: 'Aksi' })
      )),
      h('tbody', cacheEntries.map((entry) => h('tr',
        h('td', { class: 'mono', text: truncate(entry.requestURL, 100), title: entry.requestURL }),
        h('td', { text: entry.requestMethod }),
        h('td', { class: entry.responseStatus >= 400 ? 'badge badge-error' : 'badge badge-success', text: `${entry.responseStatus} ${entry.responseStatusText || ''}` }),
        h('td', { class: 'muted', text: truncate((entry.responseHeaders || []).map((hdr) => `${hdr.name}: ${hdr.value}`).join('\n'), 160), title: (entry.responseHeaders || []).map((hdr) => `${hdr.name}: ${hdr.value}`).join('\n') }),
        h('td', { class: 'actions' },
          iconButton('external', { title: 'Buka URL', size: 13, onClick: () => /^(https?|file):/i.test(entry.requestURL) && chrome.tabs.create({ url: entry.requestURL }).catch(() => {}) })
        )
      )))
    );
    contentBody.append(table);
    if (cacheHasMore) {
      contentBody.append(h('div', { class: 'row', style: { padding: '8px 12px' } },
        button('Muat 50 lagi', { icon: 'arrowDown', className: 'btn-small', onClick: () => loadCacheEntries(false) })
      ));
    }
  }

  async function deleteCache() {
    if (!cacheSelected) return;
    const ok = await confirmDialog('Hapus cache?', `Cache "${cacheSelected.cacheName}" akan dihapus.`, 'Hapus', true);
    if (!ok) return;
    try {
      await cdp.send('CacheStorage.deleteCache', { cacheId: cacheSelected.cacheId });
      cacheSelected = null;
      await loadCacheNames();
      toast('Cache dihapus', 'success', 1500);
    } catch (error) { toast(`Gagal menghapus cache: ${error.message}`, 'error'); }
  }

  /* -------------------------------------------------------------- */
  /* Service worker & usage                                         */
  /* -------------------------------------------------------------- */

  async function loadServiceWorkers() {
    renderLoading();
    swRegistrations = await evalPage(`navigator.serviceWorker.getRegistrations().then((registrations) => registrations.map((registration) => {
      const pick = (worker) => worker ? { scriptURL: worker.scriptURL, state: worker.state } : null;
      return {
        scopeURL: registration.scope,
        scriptURL: (registration.active || registration.waiting || registration.installing || {}).scriptURL || '',
        active: pick(registration.active),
        waiting: pick(registration.waiting),
        installing: pick(registration.installing)
      };
    }))`) || [];
    updateNav();
    renderServiceWorkers();
  }

  function renderServiceWorkers() {
    setActions(iconButton('refresh', { title: 'Muat ulang', onClick: loadServiceWorkers }));
    clear(contentBody);
    if (!swRegistrations.length) {
      contentBody.append(h('div', { class: 'empty small', text: 'Tidak ada Service Worker terdaftar untuk origin ini.' }));
      return;
    }
    const table = h('table', { class: 'storage-table' },
      h('thead', h('tr',
        h('th', { text: 'Scope' }),
        h('th', { text: 'Script' }),
        h('th', { text: 'Status' }),
        h('th', { class: 'right', text: 'Aksi' })
      )),
      h('tbody', swRegistrations.map((reg) => {
        const active = reg.active;
        const waiting = reg.waiting;
        const installing = reg.installing;
        return h('tr',
          h('td', { class: 'mono', text: reg.scopeURL, title: reg.scopeURL }),
          h('td', { class: 'mono', text: truncate(reg.scriptURL, 100), title: reg.scriptURL }),
          h('td', h('div', { class: 'row', style: { gap: '4px', flexWrap: 'wrap' } },
            active ? badge(`active: ${active.state}`, 'success') : badge('tidak aktif', 'muted'),
            waiting ? badge(`waiting: ${waiting.state}`, 'warn') : null,
            installing ? badge(`installing: ${installing.state}`, 'info') : null
          )),
          h('td', { class: 'actions' },
            /^(https?|file):/i.test(reg.scriptURL) ? iconButton('external', { title: 'Buka script', size: 13, onClick: () => chrome.tabs.create({ url: reg.scriptURL }).catch(() => {}) }) : null,
            iconButton('trash', { title: 'Unregister service worker', size: 13, onClick: () => unregisterWorker(reg.scopeURL) })
          )
        );
      }))
    );
    contentBody.append(table);
  }

  async function unregisterWorker(scopeURL) {
    const ok = await confirmDialog('Unregister service worker?', `Registrasi untuk ${scopeURL} akan dihapus.`, 'Unregister', true);
    if (!ok) return;
    try {
      const removed = await evalPage(`navigator.serviceWorker.getRegistration(${JSON.stringify(scopeURL)}).then((registration) => registration ? registration.unregister() : false)`);
      if (!removed) { toast('Registrasi tidak ditemukan.', 'warn'); return; }
      toast('Service worker di-unregister', 'success', 1500);
      await loadServiceWorkers();
    } catch (error) { toast(`Gagal unregister worker: ${error.message}`, 'error'); }
  }

  async function loadUsage() {
    renderLoading();
    usage = await evalPage(`navigator.storage.estimate().then((estimate) => ({
      usage: estimate.usage || 0,
      quota: estimate.quota || 0,
      usageBreakdown: Object.entries(estimate.usageDetails || {}).map(([storageType, value]) => ({ storageType, usage: value }))
    }))`);
    renderUsage();
  }

  function renderUsage() {
    setActions(
      iconButton('refresh', { title: 'Muat ulang', onClick: loadUsage }),
      button('Hapus data situs', { icon: 'trash', className: 'btn-small btn-danger', onClick: clearSiteData })
    );
    clear(contentBody);
    if (!usage) return;
    const percent = usage.quota ? Math.min(100, (usage.usage / usage.quota) * 100) : 0;
    contentBody.append(
      h('div', { class: 'usage-row' },
        h('span', { class: 'usage-label', text: 'Total penggunaan' }),
        h('div', { class: 'progress' }, h('span', { style: { width: `${percent}%` } })),
        h('span', { class: 'usage-value', text: `${formatBytes(usage.usage)} / ${formatBytes(usage.quota)}` })
      )
    );
    const breakdown = usage.usageBreakdown || [];
    if (breakdown.length) {
      for (const item of breakdown) {
        const pct = usage.usage ? (item.usage / usage.usage) * 100 : 0;
        contentBody.append(h('div', { class: 'usage-row' },
          h('span', { class: 'usage-label', text: item.storageType }),
          h('div', { class: 'progress' }, h('span', { style: { width: `${pct}%`, background: 'var(--accent-2)' } })),
          h('span', { class: 'usage-value', text: formatBytes(item.usage) })
        ));
      }
    }
    contentBody.append(h('div', { class: 'hint', style: { padding: '12px' } },
      h('div', { text: `Origin: ${origin}` }),
      h('div', { text: `Kuota: ${formatBytes(usage.quota)} · Pemakaian: ${formatBytes(usage.usage)}` })
    ));
  }

  async function clearSiteData() {
    const ok = await confirmDialog('Hapus data situs?', `Semua storage, cookie, cache, dan database untuk ${origin} akan dihapus. Halaman mungkin perlu dimuat ulang.`, 'Hapus semua data', true);
    if (!ok) return;
    try {
      await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' });
      toast('Data situs dihapus', 'success');
      await reloadSection();
    } catch (error) { toast(`Gagal menghapus data: ${error.message}`, 'error'); }
  }

  /* -------------------------------------------------------------- */
  /* Form helper                                                    */
  /* -------------------------------------------------------------- */

  function openForm({ title, fields, submitLabel = 'Simpan' }) {
    return new Promise((resolve) => {
      let settled = false;
      const inputs = new Map();
      const body = h('div', { class: 'col' });
      for (const field of fields) {
        let input;
        if (field.type === 'checkbox') {
          input = h('input', { type: 'checkbox', checked: Boolean(field.value) });
          body.append(h('label', { class: 'checkbox' }, input, h('span', { text: field.label })));
        } else if (field.type === 'select') {
          input = h('select', { class: 'select' }, (field.options || []).map(([value, label]) => h('option', { value, text: label, selected: String(field.value || '') === String(value) })));
          body.append(h('label', { class: 'field' }, h('span', { class: 'field-label', text: field.label }), input));
        } else if (field.multiline) {
          input = h('textarea', { class: 'textarea mono', rows: 4, placeholder: field.placeholder || '', value: field.value || '' });
          body.append(h('label', { class: 'field' }, h('span', { class: 'field-label', text: field.label }), input));
        } else {
          input = h('input', { class: 'input', type: 'text', placeholder: field.placeholder || '', value: field.value || '' });
          body.append(h('label', { class: 'field' }, h('span', { class: 'field-label', text: field.label }), input));
        }
        inputs.set(field.name, input);
      }
      const ref = modal({
        title,
        width: 540,
        body,
        onClose: () => { if (!settled) resolve(null); },
        actions: [
          { label: 'Batal', variant: 'ghost', onClick: () => { settled = true; resolve(null); } },
          {
            label: submitLabel,
            variant: 'primary',
            onClick: () => {
              const values = {};
              for (const [name, input] of inputs) values[name] = input.type === 'checkbox' ? input.checked : input.value;
              settled = true;
              resolve(values);
            }
          }
        ]
      });
      setTimeout(() => body.querySelector('input, textarea, select')?.focus(), 60);
    });
  }

  /* -------------------------------------------------------------- */
  /* Panel API                                                      */
  /* -------------------------------------------------------------- */

  async function onActivate() {
    if (!cdp) return;
    try {
      await ensureDomains();
      await refreshOrigin();
      await reloadSection();
    } catch (error) {
      renderError(error.message);
    }
  }

  return {
    id: 'application',
    title: 'Application',
    icon: 'application',
    el: panel,
    onConnect,
    onDisconnect,
    onActivate,
    onDeactivate: () => {},
    cancel: () => false
  };
}
