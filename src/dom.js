/* Helper DOM, format, dialog, dan unduhan. */

import { iconSvg } from './icons.js';

export function h(tag, props = null, ...children) {
  if (props instanceof Node || props instanceof DocumentFragment || Array.isArray(props) || typeof props !== 'object') {
    if (props !== null && props !== undefined) children.unshift(props);
    props = null;
  }
  const node = document.createElement(tag);
  if (props && typeof props === 'object') {
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'class' || key === 'className') {
        node.className = Array.isArray(value) ? value.filter(Boolean).join(' ') : value;
      } else if (key === 'style' && typeof value === 'object') {
        Object.assign(node.style, value);
      } else if (key === 'dataset' && typeof value === 'object') {
        Object.assign(node.dataset, value);
      } else if (key === 'attrs' && typeof value === 'object') {
        for (const [name, v] of Object.entries(value)) {
          if (v !== null && v !== undefined && v !== false) node.setAttribute(name, v);
        }
      } else if (key === 'html') {
        node.innerHTML = value;
      } else if (key === 'text') {
        node.textContent = value;
      } else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (key in node && key !== 'list' && key !== 'form') {
        try { node[key] = value; } catch { node.setAttribute(key, value); }
      } else {
        node.setAttribute(key, value === true ? '' : value);
      }
    }
  }
  append(node, children);
  return node;
}

export function append(node, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false || child === true) continue;
    if (Array.isArray(child)) append(node, child);
    else node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function frag(...children) {
  return append(document.createDocumentFragment(), children);
}

export function clear(node) {
  while (node?.firstChild) node.firstChild.remove();
  return node;
}

export function iconEl(name, size = 18, className = '') {
  const span = document.createElement('span');
  span.className = 'icon-wrap';
  span.innerHTML = iconSvg(name, size, className);
  return span;
}

export function button(label, opts = {}) {
  const { icon, title, className = '', onClick, disabled = false, variant } = opts;
  const node = h('button', {
    class: ['btn', variant ? `btn-${variant}` : '', className].filter(Boolean).join(' '),
    title: title || label || '',
    type: 'button',
    disabled,
    onClick
  }, icon ? iconEl(icon, opts.iconSize || 16) : null, label ? h('span', { text: label }) : null);
  return node;
}

export function iconButton(icon, opts = {}) {
  return h('button', {
    class: ['icon-btn', opts.className || ''].filter(Boolean).join(' '),
    title: opts.title || icon,
    type: 'button',
    disabled: opts.disabled,
    onClick: opts.onClick,
    attrs: { 'aria-label': opts.title || icon }
  }, iconEl(icon, opts.size || 17));
}

export function badge(text, variant = '') {
  return h('span', { class: `badge ${variant ? `badge-${variant}` : ''}`, text });
}

/* ------------------------------------------------------------------ */
/* Format                                                              */
/* ------------------------------------------------------------------ */

export function formatBytes(bytes) {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return '—';
  if (bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) { value /= 1024; i++; }
  return `${value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)} ${units[i]}`;
}

export function formatMs(ms) {
  if (ms === null || ms === undefined || Number.isNaN(ms) || ms < 0) return '—';
  if (ms < 1000) return `${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(ms < 10000 ? 2 : 1)} s`;
}

export function formatDuration(seconds) {
  if (seconds === null || seconds === undefined) return '—';
  return formatMs(seconds * 1000);
}

export function formatTime(ts, withMs = true) {
  const date = ts instanceof Date ? ts : new Date(ts);
  if (Number.isNaN(date.getTime())) return '—';
  const base = date.toLocaleTimeString('id-ID', { hour12: false });
  return withMs ? `${base}.${String(date.getMilliseconds()).padStart(3, '0')}` : base;
}

export function formatDateTime(ts) {
  const date = ts instanceof Date ? ts : new Date(ts);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('id-ID', { hour12: false });
}

export function formatNumber(n) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return new Intl.NumberFormat('id-ID').format(n);
}

export function shortUrl(url, max = 80) {
  if (!url) return '';
  let text = url;
  try {
    const u = new URL(url);
    text = `${u.host}${u.pathname}`;
    if (u.search) text += u.search;
  } catch { /* biarkan */ }
  if (text.length > max) text = `${text.slice(0, max - 1)}…`;
  return text;
}

export function hostOf(url) {
  try { return new URL(url).host; } catch { return ''; }
}

export function prettyJson(value, indent = 2) {
  try {
    if (typeof value === 'string') {
      const parsed = JSON.parse(value);
      return JSON.stringify(parsed, null, indent);
    }
    return JSON.stringify(value, null, indent);
  } catch {
    return typeof value === 'string' ? value : safeStringify(value);
  }
}

export function safeStringify(value) {
  try {
    return JSON.stringify(value);
  } catch {
    try { return String(value); } catch { return '[unserializable]'; }
  }
}

export function parseJsonMaybe(text) {
  try { return { ok: true, value: JSON.parse(text) }; } catch { return { ok: false, value: text }; }
}

export function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/* ------------------------------------------------------------------ */
/* Utility async                                                       */
/* ------------------------------------------------------------------ */

export function debounce(fn, wait = 150) {
  let timer = null;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
  wrapped.cancel = () => clearTimeout(timer);
  return wrapped;
}

export function throttle(fn, wait = 100) {
  let last = 0;
  let timer = null;
  let pending = null;
  return (...args) => {
    pending = args;
    const now = Date.now();
    const remain = wait - (now - last);
    if (remain <= 0) {
      last = now;
      fn(...pending);
      pending = null;
    } else if (!timer) {
      timer = setTimeout(() => {
        timer = null;
        last = Date.now();
        if (pending) { fn(...pending); pending = null; }
      }, remain);
    }
  };
}

let idCounter = 0;
export function uid(prefix = 'id') {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter}`;
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Disalin ke clipboard', 'success', 1800);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      toast('Disalin ke clipboard', 'success', 1800);
      return true;
    } catch {
      toast('Gagal menyalin', 'error');
      return false;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Toast                                                               */
/* ------------------------------------------------------------------ */

let toastHost = null;

function ensureToastHost() {
  if (!toastHost) {
    toastHost = document.getElementById('toastHost');
    if (!toastHost) {
      toastHost = h('div', { id: 'toastHost', class: 'toast-host' });
      document.body.append(toastHost);
    }
  }
  return toastHost;
}

export function toast(message, type = 'info', duration = 3200) {
  const host = ensureToastHost();
  const icons = { success: 'check', error: 'warning', warn: 'warning', info: 'info' };
  const item = h('div', { class: `toast toast-${type}`, role: 'status' },
    h('span', { class: 'toast-icon', html: iconSvg(icons[type] || 'info', 16) }),
    h('div', { class: 'toast-text', text: message }),
    h('button', {
      class: 'toast-close', type: 'button', title: 'Tutup',
      onClick: () => item.remove(),
      html: iconSvg('close', 13)
    })
  );
  host.append(item);
  requestAnimationFrame(() => item.classList.add('show'));
  const timer = setTimeout(() => {
    item.classList.remove('show');
    setTimeout(() => item.remove(), 250);
  }, duration);
  item.addEventListener('mouseenter', () => clearTimeout(timer), { once: true });
  return item;
}

/* ------------------------------------------------------------------ */
/* Modal                                                               */
/* ------------------------------------------------------------------ */

export function modal({ title, body, actions = [], width = 560, dismissible = true, className = '', onClose = null }) {
  const host = document.getElementById('modalHost') || document.body;
  const overlay = h('div', { class: 'modal-overlay' });
  const dialog = h('div', { class: `modal ${className}`, style: { maxWidth: `${width}px` }, attrs: { role: 'dialog', 'aria-modal': 'true' } });
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    overlay.classList.remove('show');
    setTimeout(() => overlay.remove(), 120);
    document.removeEventListener('keydown', onKey, true);
    onClose?.();
  };
  const onKey = (event) => {
    if (event.key === 'Escape' && dismissible) {
      event.stopPropagation();
      close();
    }
  };
  const header = h('div', { class: 'modal-head' },
    h('h3', { text: title || '' }),
    iconButton('close', { title: 'Tutup', onClick: close })
  );
  const content = h('div', { class: 'modal-body' });
  append(content, [body]);
  const footer = actions.length ? h('div', { class: 'modal-foot' },
    actions.map((a) => button(a.label, {
      variant: a.variant,
      icon: a.icon,
      disabled: a.disabled,
      onClick: async (event) => {
        if (a.onClick) {
          const result = await a.onClick(event, { close, dialog });
          if (result === false) return;
        }
        if (a.close !== false) close();
      }
    }))
  ) : null;
  dialog.append(header, content, footer);
  overlay.append(dialog);
  host.append(overlay);
  if (dismissible) {
    overlay.addEventListener('mousedown', (event) => {
      if (event.target === overlay) close();
    });
  }
  document.addEventListener('keydown', onKey, true);
  requestAnimationFrame(() => {
    overlay.classList.add('show');
    const focusable = dialog.querySelector('input, textarea, select, button');
    focusable?.focus();
  });
  return { overlay, dialog, body: content, close };
}

export function confirmDialog(title, message, confirmLabel = 'Lanjutkan', danger = false) {
  return new Promise((resolve) => {
    let answered = false;
    const ref = modal({
      title,
      width: 440,
      body: h('p', { class: 'modal-message', text: message }),
      onClose: () => { if (!answered) resolve(false); },
      actions: [
        { label: 'Batal', variant: 'ghost', onClick: () => { answered = true; resolve(false); } },
        { label: confirmLabel, variant: danger ? 'danger' : 'primary', onClick: () => { answered = true; resolve(true); } }
      ]
    });
    ref.overlay.addEventListener('click', (event) => {
      if (event.target === ref.overlay && !answered) resolve(false);
    });
  });
}

export function promptDialog({ title, label, value = '', placeholder = '', multiline = false, confirmLabel = 'Simpan', description = '' }) {
  return new Promise((resolve) => {
    let settled = false;
    const input = multiline
      ? h('textarea', { class: 'input mono', rows: 6, placeholder, value })
      : h('input', { class: 'input', type: 'text', placeholder, value });
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    const body = h('div', { class: 'prompt-body' },
      description ? h('p', { class: 'muted small', text: description }) : null,
      label ? h('label', { class: 'field-label', text: label }) : null,
      input
    );
    const ref = modal({
      title,
      width: multiline ? 680 : 480,
      body,
      onClose: () => finish(null),
      actions: [
        { label: 'Batal', variant: 'ghost', onClick: () => finish(null) },
        {
          label: confirmLabel,
          variant: 'primary',
          onClick: () => finish(input.value)
        }
      ]
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (!multiline || event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        finish(input.value);
        ref.close();
      }
    });
    ref.overlay.addEventListener('click', (event) => {
      if (event.target === ref.overlay) finish(null);
    });
    setTimeout(() => input.focus(), 50);
  });
}

/* ------------------------------------------------------------------ */
/* Download                                                            */
/* ------------------------------------------------------------------ */

export function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function downloadText(filename, text, mime = 'text/plain') {
  downloadBlob(filename, new Blob([text], { type: mime }));
}

export function downloadDataUrl(filename, dataUrl) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  a.style.display = 'none';
  document.body.append(a);
  a.click();
  a.remove();
}

/* ------------------------------------------------------------------ */
/* Misc                                                                */
/* ------------------------------------------------------------------ */

export function statusVariant(status) {
  if (!status) return 'muted';
  if (status >= 500) return 'error';
  if (status >= 400) return 'warn';
  if (status >= 300) return 'info';
  if (status >= 200) return 'success';
  return 'muted';
}

export function methodVariant(method) {
  switch ((method || '').toUpperCase()) {
    case 'GET': return 'get';
    case 'POST': return 'post';
    case 'PUT': return 'put';
    case 'PATCH': return 'patch';
    case 'DELETE': return 'delete';
    default: return 'other';
  }
}

export function truncate(text, max = 100) {
  text = String(text ?? '');
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function isAttachableUrl(url) {
  return typeof url === 'string' && /^(https?|file):/i.test(url);
}

export function normalizeBridgeUrl(raw) {
  let value = (raw || '').trim();
  if (!value) return 'http://127.0.0.1:9333';
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`;
  return value.replace(/\/+$/, '');
}

export function bridgeWsBase(bridgeUrl) {
  const normalized = normalizeBridgeUrl(bridgeUrl);
  return normalized.replace(/^http/i, 'ws');
}
