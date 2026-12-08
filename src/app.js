/*
 * Inspectrum — application shell.
 */

import {
  h, clear, iconEl, iconButton, button, badge, toast, modal, confirmDialog,
  copyText, downloadDataUrl, normalizeBridgeUrl, shortUrl, formatBytes, truncate,
  isAttachableUrl, debounce
} from './dom.js';
import { iconSvg, LOGO_SVG } from './icons.js';
import { EventBus } from './bus.js';
import {
  CDP, makeLocalTarget
} from './cdp.js';
import {
  listLocalTabs, bridgeDevices, bridgeTargets, directTargets, adbConnect,
  adbRestart, remoteTargetFromBridge, remoteTargetFromDirect, targetStoreKey
} from './connections.js';
import {
  loadSettings, getSettings, updateSettings, resetSettings, settingsBus, applyTheme,
  SETTINGS_DEFAULTS
} from './settings.js';
import { createElementsPanel } from './panels/elements.js';
import { createConsolePanel } from './panels/console.js';
import { createNetworkPanel } from './panels/network.js';
import { createSourcesPanel } from './panels/sources.js';
import { createApplicationPanel } from './panels/application.js';
import { createDevicePanel } from './panels/device.js';

function commandLine(text) {
  return h('code', { text });
}

class App {
  constructor() {
    this.bus = new EventBus();
    this.panels = new Map();
    this.panelOrder = ['elements', 'console', 'network', 'sources', 'application', 'device'];
    this.cdp = null;
    this.target = null;
    this.activePanelId = null;
    this.panelVisible = false;
    this.connecting = false;
    this.connectionError = null;
    this.attempt = 0;
    this.pauseActive = false;
    this.sessionOffs = [];
    this.localTabs = [];
    this.bridgeLoading = false;
    this.bridgeError = '';
    this.bridgeData = null;
    this.bridgeLastAt = 0;
    this.deviceTargets = new Map();
    this.expandedDevices = new Set();
    this.directState = { loading: false, error: '', data: null, endpoint: '' };
    this.dialogRef = null;
    this.dialogHandling = false;
    this.lastRefresh = 0;
    this.lastActivePanelId = getSettings().lastPanel || 'elements';
    this.requestedPanel = new URLSearchParams(location.search).get('panel');
    this.refreshLocalDebounced = debounce(() => this.refreshLocalTabs(), 150);
  }

  el = {};

  async init() {
    await loadSettings();
    this.el = {
      app: document.getElementById('app'),
      brandMark: document.getElementById('brandMark'),
      targetPicker: document.getElementById('targetPicker'),
      connDot: document.getElementById('connDot'),
      targetTitle: document.getElementById('targetTitle'),
      targetUrl: document.getElementById('targetUrl'),
      targetChev: document.getElementById('targetChev'),
      btnBack: document.getElementById('btnBack'),
      btnForward: document.getElementById('btnForward'),
      btnReload: document.getElementById('btnReload'),
      btnInspect: document.getElementById('btnInspect'),
      btnShot: document.getElementById('btnShot'),
      btnDisconnect: document.getElementById('btnDisconnect'),
      btnSettings: document.getElementById('btnSettings'),
      pauseBanner: document.getElementById('pauseBanner'),
      pauseText: document.getElementById('pauseText'),
      btnResume: document.getElementById('btnResume'),
      tabbar: document.getElementById('tabbar'),
      main: document.getElementById('main'),
      connectionsView: document.getElementById('connectionsView'),
      panelHost: document.getElementById('panelHost'),
      statusLeft: document.getElementById('statusLeft'),
      statusMid: document.getElementById('statusMid'),
      statusRight: document.getElementById('statusRight')
    };
    this.applyChrome();
    this.buildPanels();
    this.buildConnections();
    this.bindShell();
    this.bindKeyboard();
    this.bindGlobalMessages();
    this.applyInitialQuery();
    this.el.statusRight.textContent = `v${chrome.runtime.getManifest().version}`;
    this.updateTargetBar();
    this.updateActionState();

    window.addEventListener('pagehide', () => this.cleanupOnClose());
    window.addEventListener('beforeunload', () => this.cleanupOnClose());
    settingsBus.on('changed', (patch) => {
      if (patch.bridgeUrl && document.activeElement !== this.conn?.bridgeInput) {
        if (this.conn?.bridgeInput) this.conn.bridgeInput.value = patch.bridgeUrl;
      }
    });
  }

  applyChrome() {
    const e = this.el;
    e.brandMark.innerHTML = LOGO_SVG;
    e.targetChev.innerHTML = iconSvg('chevronDown', 16);
    e.btnBack.innerHTML = iconSvg('back', 18);
    e.btnForward.innerHTML = iconSvg('forward', 18);
    e.btnReload.innerHTML = iconSvg('refresh', 17);
    e.btnInspect.innerHTML = iconSvg('inspect', 17);
    e.btnShot.innerHTML = iconSvg('camera', 17);
    e.btnDisconnect.innerHTML = iconSvg('power', 17);
    e.btnSettings.innerHTML = iconSvg('settings', 17);
  }

  /* -------------------------------------------------------------- */
  /* Panels                                                         */
  /* -------------------------------------------------------------- */

  buildPanels() {
    const ctx = {
      bus: this.bus,
      get cdp() { return app.cdp; },
      get target() { return app.target; },
      openSettings: () => this.openSettings(),
      showConnections: () => this.showConnections(),
      setStatus: (text, kind) => this.setStatus(text, kind)
    };
    const app = this;
    const factories = [
      createElementsPanel,
      createConsolePanel,
      createNetworkPanel,
      createSourcesPanel,
      createApplicationPanel,
      createDevicePanel
    ];
    clear(this.el.tabbar);
    for (const factory of factories) {
      const panel = factory(ctx);
      this.panels.set(panel.id, panel);
      this.el.panelHost.append(panel.el);
      const tab = h('button', {
        class: 'tab',
        type: 'button',
        dataset: { panel: panel.id },
        title: panel.title,
        onClick: () => this.switchPanel(panel.id)
      },
        iconEl(panel.icon, 15),
        h('span', { text: panel.title })
      );
      this.el.tabbar.append(tab);
    }
    this.el.tabbar.classList.add('hidden');
  }

  async switchPanel(id) {
    if (!this.cdp) {
      toast('Pilih target terlebih dahulu.', 'warn');
      this.showConnections();
      return;
    }
    await this.showPanel(id);
  }

  async showPanel(id) {
    const panel = this.panels.get(id);
    if (!panel || !this.cdp) return;
    if (this.panelVisible && this.activePanelId === id) return;
    if (this.panelVisible && this.activePanelId) {
      try { this.panels.get(this.activePanelId)?.onDeactivate?.(); } catch { /* abaikan */ }
    }
    this.el.connectionsView.classList.add('hidden');
    for (const p of this.panels.values()) p.el.classList.toggle('active', p.id === id);
    this.activePanelId = id;
    this.lastActivePanelId = id;
    this.panelVisible = true;
    this.connectionsVisible = false;
    for (const tab of this.el.tabbar.querySelectorAll('.tab')) {
      tab.classList.toggle('active', tab.dataset.panel === id);
    }
    updateSettings({ lastPanel: id }).catch(() => {});
    try {
      await panel.onActivate?.();
    } catch (error) {
      toast(`${panel.title}: ${error.message}`, 'error');
    }
  }

  showConnections() {
    if (this.panelVisible && this.activePanelId) {
      try { this.panels.get(this.activePanelId)?.onDeactivate?.(); } catch { /* abaikan */ }
    }
    this.panelVisible = false;
    for (const p of this.panels.values()) p.el.classList.remove('active');
    for (const tab of this.el.tabbar.querySelectorAll('.tab')) tab.classList.remove('active');
    this.el.connectionsView.classList.remove('hidden');
    this.el.panelHost.classList.remove('hidden');
    this.connectionsVisible = true;
    this.updateTargetBar();
    this.refreshAll(false);
  }

  hideConnections() {
    this.el.connectionsView.classList.add('hidden');
    this.connectionsVisible = false;
  }

  /* -------------------------------------------------------------- */
  /* Connections UI                                                 */
  /* -------------------------------------------------------------- */

  buildConnections() {
    const view = this.el.connectionsView;
    const alertHost = h('div', { class: 'conn-alert' });
    const localCount = badge('0', 'muted');
    const localList = h('div', { class: 'tab-list' });
    const bridgePill = h('span', { class: 'pill' }, h('span', { class: 'status-dot' }), h('span', { text: 'memeriksa…' }));
    const bridgeStatus = h('div', { class: 'bridge-status' });
    const bridgeInput = h('input', { class: 'input', type: 'text', placeholder: 'http://127.0.0.1:9333', value: getSettings().bridgeUrl });
    const deviceList = h('div', { class: 'device-list' });
    const wifiInput = h('input', { class: 'input input-small', type: 'text', placeholder: 'adb connect 192.168.1.5:5555' });
    const directInput = h('input', { class: 'input', type: 'text', placeholder: 'http://127.0.0.1:9222', value: 'http://127.0.0.1:9222' });
    const directList = h('div', { class: 'device-list' });
    const directAlert = h('div');

    const refreshLocal = iconButton('refresh', { title: 'Muat ulang daftar tab', onClick: () => this.refreshLocalTabs(true) });
    const refreshBridgeBtn = iconButton('refresh', { title: 'Muat ulang perangkat', onClick: () => this.refreshBridge(true, true) });
    const bridgeForm = h('div', { class: 'bridge-form' },
      bridgeInput,
      button('Hubungkan', { icon: 'link', className: 'btn-small btn-primary', onClick: () => this.saveBridgeUrl() })
    );

    const wifiRow = h('div', { class: 'bridge-form' },
      wifiInput,
      button('Wi-Fi', { icon: 'wifi', className: 'btn-small', onClick: () => this.wifiConnect() }),
      iconButton('refresh', { title: 'Restart ADB server', onClick: () => this.restartAdb() })
    );

    const localCard = h('div', { class: 'card' },
      h('div', { class: 'card-head' },
        iconEl('globe', 16),
        h('h3', { text: 'Tab di browser ini' }),
        localCount,
        h('span', { class: 'spacer' }),
        refreshLocal
      ),
      h('div', { class: 'card-body', style: { padding: '0' } }, localList)
    );

    const bridgeCard = h('div', { class: 'card' },
      h('div', { class: 'card-head' },
        iconEl('android', 16),
        h('h3', { text: 'Chrome di Android' }),
        bridgePill,
        h('span', { class: 'spacer' }),
        refreshBridgeBtn
      ),
      h('div', { class: 'card-body' },
        bridgeStatus,
        bridgeForm,
        wifiRow,
        h('div', { class: 'divider' }),
        deviceList
      )
    );

    const steps = h('ol', { class: 'steps' },
      h('li', {}, h('strong', { text: 'Aktifkan USB debugging' }), h('div', { text: 'Di Android: Pengaturan → Tentang ponsel → ketuk Build number 7× → Opsi pengembang → USB debugging.' })),
      h('li', {}, h('strong', { text: 'Pasang Android Platform Tools' }), h('div', { text: 'Pastikan perintah adb tersedia di komputer. Uji dengan ' }), commandLine('adb devices')),
      h('li', {}, h('strong', { text: 'Jalankan bridge' }), h('div', { text: 'Dari folder ekstensi ini jalankan skrip Python berikut, lalu biarkan terminal tetap terbuka.' }), commandLine('python3 bridge/bridge.py')),
      h('li', {}, h('strong', { text: 'Sambungkan perangkat' }), h('div', { text: 'Hubungkan kabel USB, setujui dialog "Allow USB debugging" di ponsel, lalu tekan refresh di kartu Chrome di Android.' })),
      h('li', {}, h('strong', { text: 'Pilih halaman' }), h('div', { text: 'Buka Chrome Android, perluas perangkat, lalu klik halaman yang ingin diinspeksi.' }))
    );

    const guideCard = h('div', { class: 'card' },
      h('div', { class: 'card-head' },
        iconEl('usb', 16),
        h('h3', { text: 'Panduan singkat' }),
        h('span', { class: 'spacer' }),
        button('README', { icon: 'external', className: 'btn-small', onClick: () => this.openReadme() })
      ),
      h('div', { class: 'card-body' }, steps)
    );

    const directCard = h('div', { class: 'card' },
      h('div', { class: 'card-head' },
        iconEl('link', 16),
        h('h3', { text: 'Endpoint langsung (advanced)' }),
        h('span', { class: 'spacer' }),
        badge('opsional', 'muted')
      ),
      h('div', { class: 'card-body' },
        h('p', { class: 'hint mb', text: 'Sambungkan langsung ke endpoint DevTools tanpa bridge. Untuk Chrome desktop jalankan dengan --remote-debugging-port=9222 --remote-allow-origins=*. Untuk Android, gunakan bridge karena Chrome Android menolak origin ekstensi.' }),
        h('div', { class: 'bridge-form' }, directInput,
          button('Hubungkan', { icon: 'link', className: 'btn-small', onClick: () => this.connectDirectEndpoint() })
        ),
        directAlert,
        directList
      )
    );

    const securityCard = h('div', { class: 'card' },
      h('div', { class: 'card-head' }, iconEl('shield', 16), h('h3', { text: 'Privasi & keamanan' })),
      h('div', { class: 'card-body hint' },
        h('p', { text: 'Bridge hanya mendengarkan di 127.0.0.1 (komputer Anda). Tidak ada data yang dikirim ke server luar. Ekstensi memakai Chrome DevTools Protocol secara langsung.' }),
        h('p', { class: 'mt', text: 'Matikan USB debugging setelah selesai jika perangkat dipakai di tempat umum.' })
      )
    );

    const hero = h('section', { class: 'hero' },
      h('div', { class: 'hero-icon', html: iconSvg('android', 28) }),
      h('div', { class: 'hero-copy' },
        h('h1', { text: 'Inspeksi Chrome Android seperti DevTools PC' }),
        h('p', { text: 'Pilih tab lokal atau perangkat Android. Tersedia Elements, Console, Network, Sources, Application, screencast interaktif, emulasi perangkat, dan metrik runtime.' }),
        h('div', { class: 'hero-badges' },
          badge('CDP', 'accent'),
          badge('USB & Wi-Fi', 'success'),
          badge('Screencast', 'purple'),
          badge('Tanpa cloud', 'info')
        ),
        h('div', { class: 'hero-actions' },
          button('Muat ulang semua', { icon: 'refresh', variant: 'primary', className: 'btn-small', onClick: () => this.refreshAll(true, true) }),
          button('Pengaturan', { icon: 'settings', className: 'btn-small', onClick: () => this.openSettings() }),
          button('Buka README', { icon: 'external', className: 'btn-small', onClick: () => this.openReadme() })
        )
      )
    );

    const grid = h('div', { class: 'connect-grid' },
      h('div', { class: 'col', style: { gap: '18px' } }, localCard, bridgeCard),
      h('div', { class: 'col', style: { gap: '18px' } }, guideCard, directCard, securityCard)
    );

    view.replaceChildren(h('div', { class: 'connections-inner' }, hero, alertHost, grid));
    this.conn = {
      alertHost,
      localCount,
      localList,
      bridgePill,
      bridgeStatus,
      bridgeInput,
      deviceList,
      wifiInput,
      directInput,
      directList,
      directAlert
    };
    bridgeInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); this.saveBridgeUrl(); }
    });
    wifiInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); this.wifiConnect(); }
    });
    directInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); this.connectDirectEndpoint(); }
    });
    this.renderLocalTabs();
    this.renderBridge();
    this.renderDirect();
    this.renderConnectionAlert();
  }

  setBridgePill(variant, text) {
    if (!this.conn) return;
    const dot = this.conn.bridgePill.querySelector('.status-dot');
    dot.className = `status-dot ${variant === 'online' ? 'online' : variant === 'busy' ? 'busy' : variant === 'error' ? 'error' : ''}`;
    this.conn.bridgePill.lastElementChild.textContent = text;
  }

  async refreshLocalTabs(manual = false) {
    try {
      this.localTabs = await listLocalTabs();
      this.renderLocalTabs();
      if (manual) toast(`${this.localTabs.length} tab dapat diinspeksi`, 'info', 1600);
    } catch (error) {
      if (manual) toast(`Gagal memuat tab: ${error.message}`, 'error');
    }
  }

  renderLocalTabs() {
    if (!this.conn) return;
    this.conn.localCount.textContent = String(this.localTabs.length);
    clear(this.conn.localList);
    if (!this.localTabs.length) {
      this.conn.localList.append(h('div', { class: 'empty small', text: 'Tidak ada tab http/https/file yang dapat diinspeksi.' }));
      return;
    }
    for (const tab of this.localTabs) {
      const current = this.cdp?.kind === 'local' && this.cdp.target.tabId === tab.tabId;
      const row = h('div', {
        class: `tab-row${current ? ' active' : ''}`,
        title: tab.url,
        onClick: () => this.inspectLocal(tab)
      },
        h('span', { class: 'tab-fav' },
          tab.favIconUrl ? h('img', { src: tab.favIconUrl, alt: '' }) : h('span', { html: iconSvg('globe', 13) })
        ),
        h('span', { class: 'tab-info' },
          h('span', { class: 'tab-name', text: tab.title || tab.url }),
          h('span', { class: 'tab-link', text: tab.url })
        ),
        tab.active ? badge('aktif', 'accent') : null,
        current ? badge('terhubung', 'success') : null,
        button(current ? 'Buka' : 'Inspeksi', {
          icon: 'inspect',
          className: `btn-small ${current ? '' : 'btn-primary'}`,
          onClick: (event) => { event.stopPropagation(); this.inspectLocal(tab); }
        })
      );
      this.conn.localList.append(row);
    }
  }

  async refreshAll(force = false, manual = false) {
    const now = Date.now();
    if (!force && now - this.lastRefresh < 7000) return;
    this.lastRefresh = now;
    await Promise.all([
      this.refreshLocalTabs(false),
      this.refreshBridge(force, manual)
    ]);
    this.renderConnectionAlert();
  }

  async refreshBridge(force = false, manual = false) {
    if (this.bridgeLoading) return;
    if (!force && this.bridgeData && Date.now() - this.bridgeLastAt < 15000) {
      this.renderBridge();
      return;
    }
    this.bridgeLoading = true;
    this.bridgeError = '';
    this.setBridgePill('busy', 'memeriksa…');
    this.renderBridge();
    try {
      const data = await bridgeDevices(getSettings().bridgeUrl);
      this.bridgeData = data;
      this.bridgeLastAt = Date.now();
      this.bridgeError = '';
      if (!data.adb?.available) {
        this.setBridgePill('error', 'ADB tidak ditemukan');
      } else {
        this.setBridgePill('online', `${data.devices?.length || 0} perangkat`);
      }
      this.deviceTargets.clear();
      const devices = data.devices || [];
      if (devices.length === 1 && devices[0].state === 'device') {
        this.expandedDevices.add(devices[0].serial);
      }
      if (manual) toast(`Bridge aktif · ${devices.length} perangkat`, 'success', 1800);
      this.renderBridge();
      const expanded = devices.filter((device) => this.expandedDevices.has(device.serial) && device.state === 'device');
      for (const device of expanded) await this.loadDeviceTargets(device.serial, false);
    } catch (error) {
      this.bridgeData = null;
      this.bridgeError = error.message;
      this.setBridgePill('error', 'tidak terhubung');
      this.renderBridge();
      if (manual) toast(`Bridge: ${error.message}`, 'error');
    } finally {
      this.bridgeLoading = false;
      this.renderBridge();
    }
  }

  renderBridge() {
    if (!this.conn) return;
    const { bridgeStatus, bridgeInput, deviceList, bridgePill } = this.conn;
    if (document.activeElement !== bridgeInput) bridgeInput.value = getSettings().bridgeUrl;
    clear(bridgeStatus);
    const addDot = (variant) => h('span', { class: `status-dot ${variant}` });
    if (this.bridgeLoading) {
      bridgeStatus.append(addDot('busy'), h('span', { text: 'Menghubungi bridge…' }), h('span', { class: 'url', text: getSettings().bridgeUrl }));
    } else if (this.bridgeError) {
      bridgeStatus.append(addDot('error'), h('span', { text: 'Bridge tidak berjalan.' }), h('span', { class: 'url', text: getSettings().bridgeUrl }));
      bridgeStatus.append(h('span', { class: 'spacer' }), button('Coba lagi', { className: 'btn-small', onClick: () => this.refreshBridge(true, true) }));
    } else if (this.bridgeData) {
      const adb = this.bridgeData.adb;
      bridgeStatus.append(
        addDot(adb?.available ? 'online' : 'error'),
        h('span', { text: adb?.available ? `ADB ${adb.version || 'siap'}` : 'ADB tidak ditemukan' }),
        h('span', { class: 'url', text: getSettings().bridgeUrl })
      );
      if (!adb?.available) {
        bridgeStatus.append(h('span', { class: 'spacer' }), h('span', { class: 'hint', text: 'Pasang platform-tools lalu restart bridge.' }));
      }
    } else {
      bridgeStatus.append(addDot(''), h('span', { text: 'Bridge belum diperiksa.' }));
    }
    if (this.bridgeLoading && !this.bridgeData) {
      clear(deviceList);
      deviceList.append(h('div', { class: 'empty small', text: 'Memeriksa perangkat Android…' }));
      return;
    }
    if (this.bridgeError) {
      clear(deviceList);
      deviceList.append(h('div', { class: 'alert alert-error' },
        h('span', { class: 'icon-wrap', html: iconSvg('warning', 15) }),
        h('div', {},
          h('strong', { text: 'Bridge tidak terhubung' }),
          h('div', { class: 'hint mt', text: this.bridgeError }),
          h('div', { class: 'hint mt' }, h('span', { text: 'Jalankan ' }), h('code', { text: 'python3 bridge/bridge.py' }), h('span', { text: ' dari folder ekstensi, lalu coba lagi.' }))
        )
      ));
      return;
    }
    const devices = this.bridgeData?.devices || [];
    clear(deviceList);
    if (!devices.length) {
      deviceList.append(h('div', { class: 'empty small' },
        h('span', { text: 'Tidak ada perangkat Android terdeteksi.' }),
        h('span', { class: 'hint', text: 'Hubungkan kabel USB, aktifkan USB debugging, lalu setujui dialog di ponsel.' })
      ));
      return;
    }
    for (const device of devices) deviceList.append(this.renderDeviceCard(device));
  }

  renderDeviceCard(device) {
    const expanded = this.expandedDevices.has(device.serial);
    const cache = this.deviceTargets.get(device.serial);
    const stateVariant = device.state === 'device' ? 'success' : device.state === 'unauthorized' ? 'warn' : 'error';
    const card = h('div', { class: `device-card${expanded ? ' active' : ''}` });
    const head = h('div', { class: 'device-head', onClick: () => this.toggleDevice(device.serial) },
      h('span', { class: 'device-icon', html: iconSvg('android', 20) }),
      h('span', { class: 'device-meta' },
        h('span', { class: 'device-name' },
          h('span', { text: device.model || device.serial || 'Perangkat Android' }),
          badge(device.state === 'device' ? 'online' : device.state, stateVariant)
        ),
        h('span', { class: 'device-serial', text: device.serial || '' })
      ),
      h('span', { class: 'spacer' }),
      device.chrome ? badge(device.version || 'Chrome', 'accent') : badge('Chrome tidak aktif', 'warn'),
      h('span', { class: 'chevron', html: iconSvg(expanded ? 'chevronDown' : 'chevronRight', 14) })
    );
    card.append(head);
    if (expanded) {
      const pages = h('div', { class: 'device-pages' });
      if (device.state !== 'device') {
        pages.append(h('div', { class: 'alert alert-warn' }, h('span', { class: 'icon-wrap', html: iconSvg('warning', 14) }),
          h('div', { text: device.state === 'unauthorized' ? 'Perangkat belum diizinkan. Periksa layar ponsel dan setujui "Allow USB debugging".' : 'Perangkat sedang offline. Sambungkan ulang kabel USB.' })
        ));
      } else if (cache?.loading) {
        pages.append(h('div', { class: 'empty small', text: 'Memuat halaman Chrome…' }));
      } else if (cache?.error) {
        pages.append(h('div', { class: 'alert alert-error' }, h('span', { class: 'icon-wrap', html: iconSvg('warning', 14) }),
          h('div', {},
            h('span', { text: cache.error }),
            h('div', { class: 'mt' }, button('Coba lagi', { className: 'btn-small', onClick: (event) => { event.stopPropagation(); this.loadDeviceTargets(device.serial, true); } }))
          )
        ));
      } else if (cache?.targets?.length) {
        for (const target of cache.targets) pages.append(this.renderTargetRow({
          target,
          device,
          onInspect: () => this.inspectRemote(device, target)
        }));
      } else if (device.chrome === false) {
        pages.append(h('div', { class: 'hint', style: { padding: '10px 12px' }, text: 'Chrome Android belum berjalan atau remote debugging tidak aktif. Buka Chrome, lalu refresh.' }));
      } else {
        pages.append(h('div', { class: 'empty small', text: 'Tidak ada halaman yang dapat diinspeksi.' }));
      }
      card.append(pages);
    }
    return card;
  }

  renderTargetRow({ target, device, onInspect }) {
    const current = this.cdp?.kind === 'remote' && this.cdp.target.id === target.id && this.cdp.target.device?.serial === device.serial;
    return h('div', {
      class: `page-row${current ? ' active' : ''}`,
      title: target.url || target.title,
      onClick: onInspect
    },
      h('span', { class: 'page-favicon' }, h('span', { html: iconSvg(target.type === 'iframe' ? 'layers' : 'globe', 12) })),
      h('span', { class: 'page-meta' },
        h('span', { class: 'page-title', text: target.title || target.url || '(tanpa judul)' }),
        h('span', { class: 'page-url', text: target.url || '' })
      ),
      target.type && target.type !== 'page' ? badge(target.type, 'muted') : null,
      current ? badge('terhubung', 'success') : button('Inspeksi', {
        icon: 'inspect',
        className: 'btn-small btn-primary',
        onClick: (event) => { event.stopPropagation(); onInspect(); }
      })
    );
  }

  async toggleDevice(serial) {
    if (this.expandedDevices.has(serial)) {
      this.expandedDevices.delete(serial);
      this.renderBridge();
      return;
    }
    this.expandedDevices.add(serial);
    this.renderBridge();
    await this.loadDeviceTargets(serial, false);
  }

  async loadDeviceTargets(serial, force = false) {
    const cache = this.deviceTargets.get(serial);
    if (!force && cache && !cache.loading && (cache.targets || cache.error)) {
      this.renderBridge();
      return;
    }
    this.deviceTargets.set(serial, { loading: true, error: '', targets: [] });
    this.renderBridge();
    try {
      const targets = await bridgeTargets(getSettings().bridgeUrl, serial);
      this.deviceTargets.set(serial, { loading: false, error: '', targets });
    } catch (error) {
      this.deviceTargets.set(serial, { loading: false, error: error.message, targets: [] });
    }
    this.renderBridge();
  }

  async saveBridgeUrl() {
    if (!this.conn) return;
    const url = normalizeBridgeUrl(this.conn.bridgeInput.value);
    this.conn.bridgeInput.value = url;
    await updateSettings({ bridgeUrl: url });
    this.expandedDevices.clear();
    this.deviceTargets.clear();
    this.refreshBridge(true, true);
  }

  async wifiConnect() {
    if (!this.conn) return;
    const address = this.conn.wifiInput.value.trim();
    if (!address) { toast('Masukkan alamat IP:port, mis. 192.168.1.5:5555', 'warn'); return; }
    const target = address.includes(':') ? address : `${address}:5555`;
    try {
      const res = await adbConnect(getSettings().bridgeUrl, target);
      toast((res.output || 'Perintah adb connect dijalankan.').trim(), 'success', 3500);
      this.conn.wifiInput.value = '';
      this.refreshBridge(true, false);
    } catch (error) { toast(`adb connect gagal: ${error.message}`, 'error'); }
  }

  async restartAdb() {
    try {
      const res = await adbRestart(getSettings().bridgeUrl);
      toast((res.output || 'ADB direstart.').trim(), 'success', 3000);
      this.refreshBridge(true, false);
    } catch (error) { toast(`Restart ADB gagal: ${error.message}`, 'error'); }
  }

  async connectDirectEndpoint() {
    if (!this.conn) return;
    const endpoint = normalizeBridgeUrl(this.conn.directInput.value);
    this.conn.directInput.value = endpoint;
    this.directState = { loading: true, error: '', data: null, endpoint };
    this.renderDirect();
    try {
      const data = await directTargets(endpoint);
      this.directState = { loading: false, error: '', data, endpoint };
    } catch (error) {
      this.directState = { loading: false, error: error.message, data: null, endpoint };
    }
    this.renderDirect();
  }

  renderDirect() {
    if (!this.conn) return;
    const list = this.conn.directList;
    clear(list);
    clear(this.conn.directAlert);
    const state = this.directState;
    if (state.loading) {
      list.append(h('div', { class: 'empty small', text: 'Menghubungi endpoint…' }));
      return;
    }
    if (state.error) {
      this.conn.directAlert.append(h('div', { class: 'alert alert-error mt' },
        h('span', { class: 'icon-wrap', html: iconSvg('warning', 14) }),
        h('div', { text: state.error })
      ));
      return;
    }
    if (!state.data) return;
    if (!state.data.targets?.length) {
      list.append(h('div', { class: 'empty small', text: 'Tidak ada target pada endpoint ini.' }));
      return;
    }
    const device = { serial: 'direct', model: state.data.version?.Browser || 'Endpoint langsung', state: 'device', chrome: true, version: state.data.version?.Browser || '' };
    for (const target of state.data.targets) {
      list.append(this.renderTargetRow({
        target,
        device,
        onInspect: () => this.inspectDirect(target)
      }));
    }
  }

  renderConnectionAlert() {
    if (!this.conn) return;
    clear(this.conn.alertHost);
    if (!this.connectionError) return;
    this.conn.alertHost.append(h('div', { class: 'alert alert-error conn-error' },
      h('span', { class: 'icon-wrap', html: iconSvg('warning', 16) }),
      h('div', {},
        h('strong', { text: 'Koneksi gagal' }),
        h('div', { class: 'conn-error-detail', text: this.connectionError.message || String(this.connectionError) }),
        this.connectionError.hint ? h('div', { class: 'hint mt', text: this.connectionError.hint }) : null,
        h('div', { class: 'row mt' },
          button('Coba lagi', { icon: 'refresh', className: 'btn-small', onClick: () => this.refreshAll(true, true) }),
          button('Buka pengaturan', { icon: 'settings', className: 'btn-small', onClick: () => this.openSettings() })
        )
      )
    ));
  }

  /* -------------------------------------------------------------- */
  /* Connecting                                                     */
  /* -------------------------------------------------------------- */

  async inspectLocal(tab) {
    if (!tab) return;
    if (this.cdp?.kind === 'local' && this.cdp.target.tabId === tab.tabId) {
      await this.showPanel(this.lastActivePanelId || 'elements');
      return;
    }
    const target = makeLocalTarget(tab);
    await this.connect(target);
  }

  async inspectRemote(device, target) {
    const remote = remoteTargetFromBridge({ baseUrl: getSettings().bridgeUrl, device, target });
    await this.connect(remote);
  }

  async inspectDirect(target) {
    const remote = remoteTargetFromDirect({ baseUrl: this.directState.endpoint, target });
    await this.connect(remote);
  }

  async connect(target) {
    if (this.connecting) return;
    if (!target) return;
    this.connecting = true;
    this.connectionError = null;
    this.renderConnectionAlert();
    this.setConnecting(true, target);
    const token = ++this.attempt;
    let cdp = null;
    try {
      if (this.cdp) await this.disconnect({ silent: true, showView: false });
      cdp = new CDP(target);
      cdp.on('__close', (info) => {
        if (this.cdp === cdp) this.dropSession(info.reason);
      });
      await cdp.connect();
      if (token !== this.attempt) { await cdp.close(); return; }
      this.cdp = cdp;
      this.target = target;
      this.connectionError = null;
      this.attachSessionListeners(cdp);
      await cdp.send('Page.enable').catch((error) => {
        if (!this.connecting) toast(`Page.enable: ${error.message}`, 'warn');
      });
      for (const panel of this.panels.values()) {
        try { await panel.onConnect?.(cdp, target); } catch (error) { console.warn('panel connect', panel.id, error); }
      }
      this.hidePause();
      this.updateTargetBar();
      this.updateActionState();
      this.el.tabbar.classList.remove('hidden');
      this.setStatus(`Terhubung · ${this.connectionLabel(target)}`);
      const panelId = this.requestedPanel && this.panels.has(this.requestedPanel)
        ? this.requestedPanel
        : this.lastActivePanelId || getSettings().lastPanel || 'elements';
      this.requestedPanel = null;
      this.hideConnections();
      await this.showPanel(panelId);
      this.refreshTitle();
      toast(`Terhubung ke ${this.connectionLabel(target)}`, 'success', 2200);
    } catch (error) {
      if (cdp && this.cdp !== cdp) await cdp.close().catch(() => {});
      if (this.cdp === cdp) this.cdp = null;
      this.target = null;
      this.connectionError = error;
      this.updateTargetBar();
      this.updateActionState();
      this.setStatus('Gagal terhubung', 'bad');
      this.showConnections();
      this.renderConnectionAlert();
      this.el.connectionsView.scrollTop = 0;
      toast(`Koneksi gagal: ${error.message}`, 'error', 5000);
    } finally {
      this.connecting = false;
      this.setConnecting(false);
    }
  }

  attachSessionListeners(cdp) {
    this.clearSessionListeners();
    this.sessionOffs = [
      cdp.on('Page.frameNavigated', (evt) => {
        if (!evt.frame?.parentId) {
          this.target.url = evt.frame.url || this.target.url;
          this.setStatus(`Memuat ${shortUrl(evt.frame.url, 60)}`);
          this.updateTargetBar();
        }
      }),
      cdp.on('Page.loadEventFired', () => {
        this.setStatus(`Siap · ${shortUrl(this.target?.url, 60)}`);
        this.refreshTitle();
      }),
      cdp.on('Page.javascriptDialogOpening', (evt) => this.showJavaScriptDialog(evt)),
      cdp.on('Page.javascriptDialogClosed', () => this.closeJavaScriptDialog(true)),
      cdp.on('Inspector.targetCrashed', () => toast('Target crash.', 'error')),
      cdp.on('Inspector.detached', ({ reason }) => {
        if (this.cdp === cdp) this.dropSession(`Debugger terlepas: ${reason || 'tidak diketahui'}`);
      })
    ];
  }

  clearSessionListeners() {
    for (const off of this.sessionOffs) { try { off(); } catch { /* abaikan */ } }
    this.sessionOffs = [];
  }

  async disconnect({ silent = false, showView = true } = {}) {
    const cdp = this.cdp;
    this.cdp = null;
    this.target = null;
    this.attempt++;
    this.clearSessionListeners();
    this.closeJavaScriptDialog(false);
    this.hidePause();
    for (const panel of this.panels.values()) {
      try { panel.onDisconnect?.(); } catch (error) { console.warn('panel disconnect', panel.id, error); }
    }
    if (this.panelVisible && this.activePanelId) {
      try { this.panels.get(this.activePanelId)?.onDeactivate?.(); } catch { /* abaikan */ }
    }
    this.panelVisible = false;
    for (const panel of this.panels.values()) panel.el.classList.remove('active');
    this.el.tabbar.classList.add('hidden');
    this.updateTargetBar();
    this.updateActionState();
    this.setStatus('Tidak terhubung');
    if (cdp) await cdp.close().catch(() => {});
    if (showView) this.showConnections();
    else {
      this.el.connectionsView.classList.remove('hidden');
      this.connectionsVisible = true;
    }
    if (!silent) toast('Sesi inspeksi diputuskan', 'info', 1600);
  }

  dropSession(reason) {
    if (this.connecting) return;
    const had = Boolean(this.cdp);
    this.cdp = null;
    this.target = null;
    this.clearSessionListeners();
    this.closeJavaScriptDialog(false);
    this.hidePause();
    for (const panel of this.panels.values()) {
      try { panel.onDisconnect?.(); } catch { /* abaikan */ }
    }
    this.panelVisible = false;
    for (const panel of this.panels.values()) panel.el.classList.remove('active');
    this.el.tabbar.classList.add('hidden');
    this.updateTargetBar();
    this.updateActionState();
    this.setStatus('Sesi berakhir', 'bad');
    this.showConnections();
    if (had) toast(reason || 'Koneksi ke target berakhir', 'warn', 4000);
  }

  setConnecting(active, target = null) {
    const dot = this.el.connDot;
    if (active) {
      dot.className = 'status-dot busy';
      this.el.targetTitle.textContent = 'Menghubungkan…';
      this.el.targetUrl.textContent = target ? this.connectionLabel(target) : '';
      this.setStatus('Menghubungkan…', 'busy');
    } else {
      this.updateTargetBar();
    }
    this.updateActionState();
  }

  connectionLabel(target) {
    if (!target) return '';
    if (target.kind === 'local') return `Tab lokal · ${target.title || target.url}`;
    const device = target.device;
    return `${device?.model || device?.serial || 'Android'}${target.type && target.type !== 'page' ? ` · ${target.type}` : ''}`;
  }

  /* -------------------------------------------------------------- */
  /* Target bar & actions                                           */
  /* -------------------------------------------------------------- */

  updateTargetBar() {
    if (!this.el) return;
    const connected = Boolean(this.cdp && this.target);
    const dot = this.el.connDot;
    if (!this.connecting) {
      dot.className = `status-dot${connected ? ' online' : ''}`;
    }
    if (connected) {
      const target = this.target;
      this.el.targetTitle.textContent = target.title || target.url || 'Target';
      const kind = target.kind === 'local' ? 'Tab lokal' : (target.device?.model || 'Android');
      this.el.targetUrl.textContent = `${kind} · ${shortUrl(target.url, 100)}`;
      document.title = `${target.title || 'Inspectrum'} — Inspectrum`;
      this.el.statusMid.textContent = shortUrl(target.url, 120);
    } else {
      this.el.targetTitle.textContent = 'Pilih target';
      this.el.targetUrl.textContent = 'Tab lokal atau perangkat Android';
      document.title = 'Inspectrum — DevTools Mobile';
      this.el.statusMid.textContent = '';
    }
  }

  updateActionState() {
    const on = Boolean(this.cdp);
    for (const btn of [this.el.btnBack, this.el.btnForward, this.el.btnReload, this.el.btnInspect, this.el.btnShot, this.el.btnDisconnect]) {
      btn.disabled = !on;
    }
  }

  setStatus(text, kind = '') {
    if (!this.el) return;
    this.el.statusLeft.textContent = text;
    this.el.statusLeft.className = `status-item${kind === 'bad' || kind === 'error' ? ' bad' : kind === 'ok' ? ' ok' : ''}`;
  }

  async quickScreenshot() {
    if (!this.cdp) return;
    try {
      const res = await this.cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      downloadDataUrl(`inspectrum-${Date.now()}.png`, `data:image/png;base64,${res.data}`);
      toast('Screenshot disimpan', 'success', 1600);
    } catch (error) { toast(`Screenshot gagal: ${error.message}`, 'error'); }
  }

  async goHistory(delta) {
    if (!this.cdp) return;
    try {
      const history = await this.cdp.send('Page.getNavigationHistory');
      const index = history.currentIndex + delta;
      if (index < 0 || index >= history.entries.length) return;
      await this.cdp.send('Page.navigateToHistoryEntry', { entryId: history.entries[index].id });
    } catch (error) { toast(`Navigasi gagal: ${error.message}`, 'error'); }
  }

  async refreshTitle() {
    const cdp = this.cdp;
    if (!cdp) return;
    try {
      const res = await cdp.send('Runtime.evaluate', {
        expression: 'document.title',
        returnByValue: true,
        silent: true
      }, { timeout: 8000 });
      if (this.cdp !== cdp) return;
      const title = res.result?.value;
      if (title && this.target) {
        this.target.title = title;
        this.updateTargetBar();
      }
    } catch { /* abaikan */ }
  }

  /* -------------------------------------------------------------- */
  /* JavaScript dialog                                              */
  /* -------------------------------------------------------------- */

  showJavaScriptDialog(evt) {
    this.closeJavaScriptDialog(false);
    const type = evt.type || 'alert';
    const input = type === 'prompt' ? h('input', { class: 'input mono', type: 'text', value: evt.defaultPrompt || '' }) : null;
    let settled = false;
    const body = h('div', { class: 'col' },
      h('div', { class: 'alert alert-warn' },
        h('span', { class: 'icon-wrap', html: iconSvg('warning', 15) }),
        h('div', {},
          h('strong', { text: type === 'alert' ? 'Alert dari halaman' : type === 'confirm' ? 'Konfirmasi dari halaman' : type === 'prompt' ? 'Prompt dari halaman' : 'Dialog dari halaman' }),
          h('div', { class: 'mono mt', style: { whiteSpace: 'pre-wrap' }, text: evt.message || '' })
        )
      ),
      input ? h('label', { class: 'field' }, h('span', { class: 'field-label', text: 'Nilai prompt' }), input) : null,
      h('div', { class: 'hint', text: evt.url || '' })
    );
    const ref = modal({
      title: 'Dialog JavaScript',
      width: 520,
      body,
      onClose: () => {
        if (!settled) {
          settled = true;
          this.dialogHandling = true;
          this.cdp?.send('Page.handleJavaScriptDialog', { accept: false }).catch(() => {});
          this.dialogHandling = false;
        }
        if (this.dialogRef === ref) this.dialogRef = null;
      },
      actions: [
        { label: 'Tolak', variant: 'danger', onClick: () => this.answerDialog(false, null, () => { settled = true; }) },
        {
          label: type === 'alert' ? 'OK' : 'Terima',
          variant: 'primary',
          onClick: () => this.answerDialog(true, input?.value ?? '', () => { settled = true; })
        }
      ]
    });
    this.dialogRef = ref;
    setTimeout(() => (input || ref.dialog.querySelector('button'))?.focus(), 50);
  }

  answerDialog(accept, promptText, markSettled) {
    markSettled?.();
    this.dialogHandling = true;
    const params = { accept };
    if (promptText) params.promptText = promptText;
    this.cdp?.send('Page.handleJavaScriptDialog', params)
      .catch(() => {})
      .finally(() => { this.dialogHandling = false; });
  }

  closeJavaScriptDialog(silent) {
    if (this.dialogRef) {
      const ref = this.dialogRef;
      this.dialogRef = null;
      if (silent) {
        // Event closed dari Chrome: jangan kirim handleDialog lagi.
        ref.close();
      } else {
        ref.close();
      }
    }
  }

  /* -------------------------------------------------------------- */
  /* Pause banner                                                   */
  /* -------------------------------------------------------------- */

  showPause(info) {
    this.pauseActive = true;
    this.el.pauseBanner.classList.remove('hidden');
    const reason = info?.reason ? String(info.reason) : 'breakpoint';
    this.el.pauseText.textContent = `Halaman dijeda (${reason}). Stack: ${info?.callFrames?.[0]?.functionName || '(anonymous)'}`;
  }

  hidePause() {
    this.pauseActive = false;
    this.el.pauseBanner?.classList.add('hidden');
  }

  /* -------------------------------------------------------------- */
  /* Settings & README                                              */
  /* -------------------------------------------------------------- */

  openSettings() {
    const current = getSettings();
    const themeSelect = h('select', { class: 'select' },
      h('option', { value: 'dark', text: 'Dark', selected: current.theme === 'dark' }),
      h('option', { value: 'light', text: 'Light', selected: current.theme === 'light' }),
      h('option', { value: 'system', text: 'Ikuti sistem', selected: current.theme === 'system' })
    );
    const bridgeInput = h('input', { class: 'input mono', type: 'text', value: current.bridgeUrl });
    const autoScreencast = h('input', { type: 'checkbox', checked: current.autoScreencast !== false });
    const qualitySelect = h('select', { class: 'select' },
      [30, 45, 60, 75, 90].map((q) => h('option', { value: String(q), text: `Kualitas ${q}%`, selected: Number(current.screencastQuality) === q }))
    );
    const touchSelect = h('select', { class: 'select' },
      h('option', { value: 'auto', text: 'Otomatis (Android = sentuh)', selected: current.touchMode === 'auto' }),
      h('option', { value: 'touch', text: 'Selalu sentuh', selected: current.touchMode === 'touch' }),
      h('option', { value: 'mouse', text: 'Selalu mouse', selected: current.touchMode === 'mouse' })
    );
    const preserveNetwork = h('input', { type: 'checkbox', checked: current.networkPreserveLog === true });
    const consoleTimestamps = h('input', { type: 'checkbox', checked: current.consoleTimestamps !== false });
    const showHidden = h('input', { type: 'checkbox', checked: current.showHiddenTargets === true });

    const row = (label, control, hint = '') => h('div', { class: 'settings-row' },
      h('div', {}, h('label', { text: label }), hint ? h('div', { class: 'hint', text: hint }) : null),
      control
    );

    const body = h('div', { class: 'settings-grid' },
      h('div', { class: 'settings-section' },
        h('h4', { text: 'Tampilan' }),
        row('Tema', themeSelect, 'Dark, light, atau ikuti preferensi sistem.')
      ),
      h('div', { class: 'settings-section' },
        h('h4', { text: 'Koneksi & bridge' }),
        row('URL bridge', bridgeInput, 'Default http://127.0.0.1:9333'),
        row('Screencast otomatis', autoScreencast, 'Mulai tayangan layar saat panel Device dibuka.'),
        row('Kualitas screencast', qualitySelect),
        row('Mode input', touchSelect, 'Sentuhan atau mouse saat berinteraksi di screencast.')
      ),
      h('div', { class: 'settings-section' },
        h('h4', { text: 'Panel' }),
        row('Preserve log Network', preserveNetwork, 'Jangan bersihkan daftar request saat navigasi.'),
        row('Timestamp Console', consoleTimestamps),
        row('Tampilkan target tersembunyi', showHidden, 'Termasuk service worker dan target non-page.')
      ),
      h('div', { class: 'settings-section' },
        h('h4', { text: 'Pintasan keyboard' }),
        h('div', { class: 'shortcut-list' },
          h('div', {}, h('span', { text: 'Panel Elements' }), h('span', { class: 'kbd', text: 'Ctrl+1' })),
          h('div', {}, h('span', { text: 'Panel Console' }), h('span', { class: 'kbd', text: 'Ctrl+2' })),
          h('div', {}, h('span', { text: 'Panel Network' }), h('span', { class: 'kbd', text: 'Ctrl+3' })),
          h('div', {}, h('span', { text: 'Panel Sources' }), h('span', { class: 'kbd', text: 'Ctrl+4' })),
          h('div', {}, h('span', { text: 'Panel Application' }), h('span', { class: 'kbd', text: 'Ctrl+5' })),
          h('div', {}, h('span', { text: 'Panel Device' }), h('span', { class: 'kbd', text: 'Ctrl+6' })),
          h('div', {}, h('span', { text: 'Pilih elemen' }), h('span', { class: 'kbd', text: 'Ctrl+Shift+C' })),
          h('div', {}, h('span', { text: 'Lanjutkan debugger' }), h('span', { class: 'kbd', text: 'F8' })),
          h('div', {}, h('span', { text: 'Step over / into / out' }), h('span', { class: 'kbd', text: 'F10 / F11 / Shift+F11' }))
        )
      ),
      h('div', { class: 'settings-section' },
        h('h4', { text: 'Tentang' }),
        h('div', { class: 'hint' },
          h('p', { text: 'Inspectrum memakai Chrome DevTools Protocol (CDP) dan bridge Python lokal. Tidak ada server cloud.' }),
          h('div', { class: 'row mt' },
            button('Buka README', { icon: 'external', className: 'btn-small', onClick: () => this.openReadme() }),
            button('Reset pengaturan', { icon: 'refresh', className: 'btn-small btn-danger', onClick: async () => {
              const ok = await confirmDialog('Reset pengaturan?', 'Semua preferensi akan dikembalikan ke default.', 'Reset', true);
              if (!ok) return;
              await resetSettings();
              toast('Pengaturan direset', 'success', 1600);
              ref.close();
            } })
          )
        )
      )
    );

    let ref;
    ref = modal({
      title: 'Pengaturan Inspectrum',
      width: 720,
      body,
      actions: [
        { label: 'Batal', variant: 'ghost' },
        {
          label: 'Simpan',
          variant: 'primary',
          icon: 'save',
          onClick: async () => {
            await updateSettings({
              theme: themeSelect.value,
              bridgeUrl: normalizeBridgeUrl(bridgeInput.value),
              autoScreencast: autoScreencast.checked,
              screencastQuality: Number(qualitySelect.value),
              touchMode: touchSelect.value,
              networkPreserveLog: preserveNetwork.checked,
              consoleTimestamps: consoleTimestamps.checked,
              showHiddenTargets: showHidden.checked
            });
            toast('Pengaturan disimpan', 'success', 1600);
            if (this.connectionsVisible) this.refreshBridge(true, false);
          }
        }
      ]
    });
  }

  openReadme() {
    chrome.tabs.create({ url: chrome.runtime.getURL('README.md') }).catch(() => toast('Tidak dapat membuka README.', 'error'));
  }

  /* -------------------------------------------------------------- */
  /* Global bindings                                                */
  /* -------------------------------------------------------------- */

  bindShell() {
    this.el.targetPicker.addEventListener('click', () => this.showConnections());
    this.el.btnBack.addEventListener('click', () => this.goHistory(-1));
    this.el.btnForward.addEventListener('click', () => this.goHistory(1));
    this.el.btnReload.addEventListener('click', () => {
      this.cdp?.send('Page.reload', { ignoreCache: false }).catch((error) => toast(error.message, 'error'));
    });
    this.el.btnInspect.addEventListener('click', async () => {
      if (!this.cdp) { toast('Pilih target terlebih dahulu.', 'warn'); this.showConnections(); return; }
      await this.showPanel('elements');
      this.panels.get('elements')?.startPicker?.();
    });
    this.el.btnShot.addEventListener('click', () => this.quickScreenshot());
    this.el.btnDisconnect.addEventListener('click', () => this.disconnect());
    this.el.btnSettings.addEventListener('click', () => this.openSettings());
    this.el.btnResume.addEventListener('click', () => {
      this.cdp?.send('Debugger.resume').catch((error) => toast(error.message, 'error'));
    });

    this.bus.on('debugger-paused', (info) => this.showPause(info));
    this.bus.on('debugger-resumed', () => this.hidePause());
  }

  bindGlobalMessages() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.refreshLocalDebounced();
    });
  }

  bindKeyboard() {
    document.addEventListener('keydown', (event) => {
      const inField = event.target.closest?.('input, textarea, select, [contenteditable="true"]');
      const hasModal = document.querySelector('.modal-overlay');
      if (event.key === 'Escape' && !hasModal) {
        if (this.pauseActive && !this.panelVisible) { this.cdp?.send('Debugger.resume').catch(() => {}); event.preventDefault(); return; }
        if (this.panelVisible && this.activePanelId) {
          const handled = this.panels.get(this.activePanelId)?.cancel?.();
          if (handled) { event.preventDefault(); return; }
        }
      }
      if (this.connecting) return;
      if (event.key === 'F8' && this.cdp) {
        event.preventDefault();
        this.cdp.send('Debugger.resume').catch((error) => toast(error.message, 'error'));
        return;
      }
      if ((event.key === 'F10' || event.key === 'F11' || (event.shiftKey && event.key === 'F11')) && this.cdp && this.pauseActive && this.activePanelId === 'sources') {
        event.preventDefault();
        const method = event.key === 'F10' ? 'Debugger.stepOver' : event.shiftKey ? 'Debugger.stepOut' : 'Debugger.stepInto';
        this.cdp.send(method).catch((error) => toast(error.message, 'error'));
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        if (event.shiftKey && (event.key === 'C' || event.key === 'c')) {
          event.preventDefault();
          if (!this.cdp) { toast('Pilih target dulu.', 'warn'); return; }
          this.showPanel('elements').then(() => this.panels.get('elements')?.startPicker?.());
          return;
        }
        if (/^[1-6]$/.test(event.key) && !inField) {
          event.preventDefault();
          const id = this.panelOrder[Number(event.key) - 1];
          this.switchPanel(id);
          return;
        }
        if ((event.key === 'k' || event.key === 'K') && !inField) {
          event.preventDefault();
          if (!this.cdp) return;
          this.showPanel('console').then(() => {
            this.panels.get('console')?.focusPrompt?.();
          });
        }
      }
    }, true);
  }

  applyInitialQuery() {
    const params = new URLSearchParams(location.search);
    const tabId = params.get('tabId');
    const view = params.get('view');
    if (params.get('panel')) this.requestedPanel = params.get('panel');
    this.showConnections();
    if (tabId) {
      this.connectLocalById(Number(tabId));
    } else if (view === 'welcome') {
      this.el.connectionsView.querySelector('.connections-inner')?.scrollTo?.({ top: 0 });
    }
    if (location.hash === '#settings') {
      setTimeout(() => this.openSettings(), 300);
    }
  }

  async connectLocalById(tabId) {
    if (!Number.isFinite(tabId)) return;
    try {
      const tab = await chrome.tabs.get(tabId);
      if (!isAttachableUrl(tab.url)) {
        const error = new Error('Tab ini tidak dapat diinspeksi (hanya http/https/file).');
        this.connectionError = error;
        this.renderConnectionAlert();
        toast(error.message, 'warn');
        return;
      }
      await this.inspectLocal(makeLocalTarget(tab));
    } catch (error) {
      this.connectionError = error;
      this.renderConnectionAlert();
      toast(`Tab tidak ditemukan: ${error.message}`, 'error');
    }
  }

  cleanupOnClose() {
    this.clearSessionListeners();
    if (this.cdp) {
      try { this.cdp.close(); } catch { /* abaikan */ }
      this.cdp = null;
    }
  }
}

const app = new App();
window.__androidInspector = app;
app.init().catch((error) => {
  console.error(error);
  document.body.innerHTML = `<pre style="padding:24px;color:#ff6b6b;white-space:pre-wrap">Inspectrum gagal dimuat:\n${error?.stack || error}</pre>`;
});
