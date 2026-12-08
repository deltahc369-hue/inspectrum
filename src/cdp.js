/*
 * CDP client.
 * - Local tab  : chrome.debugger (langsung dari extension page).
 * - Remote     : WebSocket ke bridge / endpoint DevTools.
 */

import { EventBus } from './bus.js';

const localSessions = new Map();
let localListenersInstalled = false;
let localListenerWarned = false;

function installLocalListeners() {
  if (localListenersInstalled) return;
  if (!globalThis.chrome?.debugger) return;
  localListenersInstalled = true;

  chrome.debugger.onEvent.addListener((source, method, params) => {
    const session = localSessions.get(source.tabId);
    if (!session) return;
    session._handleEvent(method, params);
  });

  chrome.debugger.onDetach.addListener((source, reason) => {
    const session = localSessions.get(source.tabId);
    if (!session) return;
    session._handleClose(detachReason(reason), { detached: true });
  });
}

function detachReason(reason) {
  switch (reason) {
    case 'target_closed': return 'Tab ditutup.';
    case 'canceled_by_user': return 'Debugging dihentikan oleh pengguna.';
    default: return `Sesi debug terlepas (${reason || 'tidak diketahui'}).`;
  }
}

function chromeCall(fn, ...args) {
  return new Promise((resolve, reject) => {
    let done = false;
    try {
      fn(...args, (result) => {
        done = true;
        const error = chrome.runtime.lastError;
        if (error) reject(new Error(error.message));
        else resolve(result);
      });
    } catch (error) {
      if (!done) reject(error);
    }
  });
}

function decorateError(method, error) {
  const message = error?.message || String(error);
  const wrapped = new Error(message);
  wrapped.method = method;
  wrapped.cdpError = error;
  if (/already attached|another debugger/i.test(message)) {
    wrapped.hint = 'Tab ini sedang di-debug oleh DevTools atau jendela inspector lain. Tutup DevTools/jendela tersebut lalu coba lagi.';
  } else if (/cannot access|permission|not allowed/i.test(message)) {
    wrapped.hint = 'Chrome menolak akses ke target ini. Halaman chrome://, Web Store, dan halaman internal tidak dapat diinspeksi.';
  } else if (/not attached|detached/i.test(message)) {
    wrapped.hint = 'Sesi debug sudah berakhir. Sambungkan ulang target.';
  }
  return wrapped;
}

export class CDP {
  constructor(target) {
    this.target = target;
    this.kind = target.kind;
    this.bus = new EventBus();
    this.pending = new Map();
    this.nextId = 1;
    this.connected = false;
    this.closed = false;
    this.ws = null;
    this.attached = false;
    this._closeReason = null;
    this.lastEventAt = 0;
  }

  on(method, handler) {
    return this.bus.on(method, handler);
  }

  once(method, handler) {
    return this.bus.once(method, handler);
  }

  onAny(handler) {
    return this.bus.on('*', handler);
  }

  async connect() {
    if (this.kind === 'local') {
      await this._connectLocal();
    } else {
      await this._connectRemote();
    }
    this.connected = true;
    return this;
  }

  async _connectLocal() {
    const { tabId } = this.target;
    if (!globalThis.chrome?.debugger) {
      throw new Error('API chrome.debugger tidak tersedia.');
    }
    installLocalListeners();
    try {
      await chromeCall(chrome.debugger.attach, { tabId }, '1.3');
    } catch (error) {
      throw decorateError('Debugger.attach', error);
    }
    this.attached = true;
    localSessions.set(tabId, this);
    if (!localListenerWarned) {
      localListenerWarned = true;
    }
  }

  _connectRemote() {
    const url = this.target.wsUrl;
    if (!url) return Promise.reject(new Error('URL WebSocket target tidak tersedia.'));
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { this.ws?.close(); } catch { /* abaikan */ }
        reject(new Error('Waktu koneksi habis. Pastikan bridge berjalan dan target masih terbuka.'));
      }, 12000);

      let ws;
      try {
        ws = new WebSocket(url);
      } catch (error) {
        clearTimeout(timer);
        reject(error);
        return;
      }
      this.ws = ws;

      ws.onopen = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      ws.onerror = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error(this._wsHint(url)));
      };
      ws.onclose = (event) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error(this._wsHint(url, event.reason)));
          return;
        }
        if (!this.closed) {
          this._handleClose(event.reason || 'Koneksi WebSocket ditutup.', { detached: true });
        }
      };
      ws.onmessage = (event) => {
        if (typeof event.data !== 'string') return;
        let message;
        try { message = JSON.parse(event.data); } catch { return; }
        this.lastEventAt = Date.now();
        if (message.id) {
          const pending = this.pending.get(message.id);
          if (!pending) return;
          this.pending.delete(message.id);
          clearTimeout(pending.timer);
          if (message.error) {
            const err = decorateError(pending.method, new Error(message.error.message || 'CDP error'));
            err.code = message.error.code;
            err.data = message.error.data;
            pending.reject(err);
          } else {
            pending.resolve(message.result || {});
          }
        } else if (message.method) {
          this._handleEvent(message.method, message.params || {});
        }
      };
    });
  }

  _wsHint(url, reason = '') {
    const detail = reason ? ` (${reason})` : '';
    let host = '';
    try { host = new URL(url).host; } catch { /* abaikan */ }
    return `Gagal terhubung ke ${host || url}${detail}. Periksa: bridge berjalan, perangkat terhubung, dan port benar. Untuk mode langsung, Chrome perlu dijalankan dengan --remote-allow-origins=*.`;
  }

  send(method, params = {}, options = {}) {
    if (this.closed || !this.connected) {
      return Promise.reject(decorateError(method, new Error('Belum terhubung ke target.')));
    }
    if (this.kind === 'local') {
      return chromeCall(chrome.debugger.sendCommand, { tabId: this.target.tabId }, method, params)
        .catch((error) => {
          const wrapped = decorateError(method, error);
          if (/not attached|detached/i.test(wrapped.message)) {
            this._handleClose(wrapped.message, { detached: true });
          }
          throw wrapped;
        });
    }
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(decorateError(method, new Error('WebSocket belum siap.')));
        return;
      }
      const id = this.nextId++;
      const timeout = options.timeout ?? (method.includes('captureScreenshot') ? 60000 : 45000);
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(decorateError(method, new Error(`Perintah ${method} timeout.`)));
      }, timeout);
      this.pending.set(id, { resolve, reject, method, timer });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(decorateError(method, error));
      }
    });
  }

  waitFor(method, { predicate = null, timeout = 15000 } = {}) {
    return new Promise((resolve, reject) => {
      let off;
      const timer = setTimeout(() => {
        off?.();
        reject(new Error(`Event ${method} tidak diterima dalam ${timeout} ms.`));
      }, timeout);
      off = this.on(method, (params) => {
        if (predicate && !predicate(params)) return;
        clearTimeout(timer);
        off();
        resolve(params);
      });
    });
  }

  _handleEvent(method, params) {
    this.lastEventAt = Date.now();
    this.bus.emit(method, params);
    this.bus.emit('*', method, params);
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    this.connected = false;
    if (this.kind === 'local') {
      localSessions.delete(this.target.tabId);
      if (this.attached) {
        this.attached = false;
        await chromeCall(chrome.debugger.detach, { tabId: this.target.tabId }).catch(() => {});
      }
    } else {
      try {
        if (this.ws && this.ws.readyState <= WebSocket.OPEN) this.ws.close(1000, 'inspector closed');
      } catch { /* abaikan */ }
      this.ws = null;
    }
    this._rejectPending('Sesi ditutup.');
  }

  _handleClose(reason, { detached = false } = {}) {
    if (this.closed) return;
    this.closed = true;
    this.connected = false;
    this._closeReason = reason;
    if (this.kind === 'local') {
      localSessions.delete(this.target.tabId);
      if (!detached && this.attached) {
        this.attached = false;
        chromeCall(chrome.debugger.detach, { tabId: this.target.tabId }).catch(() => {});
      }
    } else if (this.ws) {
      try { this.ws.close(); } catch { /* abaikan */ }
    }
    this._rejectPending(reason);
    this.bus.emit('__close', { reason, detached });
  }

  _rejectPending(reason) {
    for (const [, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(new Error(reason));
    }
    this.pending.clear();
  }
}

export function makeLocalTarget(tab) {
  return {
    kind: 'local',
    tabId: tab.id,
    title: tab.title || tab.url || `Tab ${tab.id}`,
    url: tab.url || '',
    favIconUrl: tab.favIconUrl || '',
    label: tab.title || tab.url || `Tab ${tab.id}`
  };
}

export function makeRemoteTarget({ device, target, bridgeUrl }) {
  const serial = device?.serial || '';
  const id = target.id || '';
  const wsUrl = target.webSocketDebuggerUrl || deriveWsUrl(bridgeUrl, serial, id);
  return {
    kind: 'remote',
    id,
    title: target.title || target.url || id,
    url: target.url || '',
    type: target.type || 'page',
    device,
    bridgeUrl,
    wsUrl,
    label: target.title || target.url || id
  };
}

export function deriveWsUrl(bridgeUrl, serial, targetId) {
  const base = bridgeUrl.replace(/^http/i, 'ws').replace(/\/+$/, '');
  return `${base}/${encodeURIComponent(serial)}/devtools/page/${encodeURIComponent(targetId)}`;
}
