/* Panel Device: screencast interaktif, emulasi, metrik, screenshot. */

import {
  h, clear, iconButton, button, badge, toast, downloadDataUrl, debounce,
  formatBytes, formatMs, formatNumber, truncate, promptDialog
} from '../dom.js';
import { iconSvg } from '../icons.js';
import { getSettings, updateSettings } from '../settings.js';

const PRESETS = {
  pixel7: { label: 'Pixel 7 (412×915)', width: 412, height: 915, dpr: 2.625, mobile: true },
  pixel5: { label: 'Pixel 5 (393×851)', width: 393, height: 851, dpr: 2.75, mobile: true },
  s21: { label: 'Galaxy S21 (360×800)', width: 360, height: 800, dpr: 3, mobile: true },
  iphone14: { label: 'iPhone 14 Pro (393×852)', width: 393, height: 852, dpr: 3, mobile: true },
  iphoneSE: { label: 'iPhone SE (375×667)', width: 375, height: 667, dpr: 2, mobile: true },
  ipad: { label: 'iPad Mini (744×1133)', width: 744, height: 1133, dpr: 2, mobile: true },
  desktop: { label: 'Desktop (1440×900)', width: 1440, height: 900, dpr: 1, mobile: false }
};

const METRIC_REFS = {
  jsHeap: { name: 'JSHeapUsedSize', total: 'JSHeapTotalSize' },
  nodes: { name: 'Nodes' },
  documents: { name: 'Documents' },
  frames: { name: 'Frames' },
  layouts: { name: 'LayoutCount' },
  recalc: { name: 'RecalcStyleCount' },
  script: { name: 'ScriptDuration' },
  task: { name: 'TaskDuration' }
};

export function createDevicePanel(ctx) {
  let cdp = null;
  let target = null;
  let screencasting = false;
  let starting = false;
  let lastMeta = null;
  let image = null;
  let metricsTimer = null;
  let lastMetrics = null;
  let lastMetricsAt = 0;
  let info = null;
  let originalUA = '';
  let touch = false;
  let offs = [];
  let disposed = false;
  let cpuRate = 1;

  const canvas = h('canvas', { class: 'screen-canvas hidden', tabindex: 0, width: 360, height: 720 });
  const placeholder = h('div', { class: 'screen-placeholder' });
  renderPlaceholder('Tayangan perangkat', 'Mulai screencast untuk melihat layar target secara langsung.');
  const stage = h('div', { class: 'screen-stage' }, canvas, placeholder);
  const ctx2d = canvas.getContext('2d');

  const screencastBtn = iconButton('play', { title: 'Mulai screencast' });
  const touchToggle = h('input', { type: 'checkbox' });
  const textInput = h('input', { class: 'input input-small screen-text-input', type: 'text', placeholder: 'Ketik teks untuk dikirim ke perangkat…' });
  const urlInput = h('input', { class: 'input input-small', type: 'text', placeholder: 'URL halaman remote…', style: { flex: '1' } });

  const deviceInfoBody = h('div', { class: 'device-info' });
  const metricEls = new Map();
  const metricGrid = h('div', { class: 'metric-grid' });
  const cpuSelect = h('select', { class: 'select select-small' },
    h('option', { value: '1', text: 'CPU 1×' }),
    h('option', { value: '2', text: 'CPU 2×' }),
    h('option', { value: '4', text: 'CPU 4×' }),
    h('option', { value: '6', text: 'CPU 6×' })
  );

  const presetSelect = h('select', { class: 'select select-small' },
    h('option', { value: '', text: 'Pilih preset…' }),
    Object.entries(PRESETS).map(([key, preset]) => h('option', { value: key, text: preset.label }))
  );
  const widthInput = h('input', { class: 'input input-small', type: 'number', min: 100, max: 5000, value: 412 });
  const heightInput = h('input', { class: 'input input-small', type: 'number', min: 100, max: 5000, value: 915 });
  const dprInput = h('input', { class: 'input input-small', type: 'number', min: 0.5, max: 5, step: 0.05, value: 2.625 });
  const mobileToggle = h('input', { type: 'checkbox', checked: true });
  const uaInput = h('input', { class: 'input input-small mono', type: 'text', placeholder: 'User agent (kosong = default)', style: { width: '100%' } });

  for (const [key, def] of Object.entries(METRIC_REFS)) {
    const valueEl = h('div', { class: 'metric-value', text: '—' });
    const subEl = h('div', { class: 'metric-sub', text: def.name === 'ScriptDuration' || def.name === 'TaskDuration' ? 'total' : '' });
    const card = h('div', { class: 'metric' },
      h('div', { class: 'metric-label', text: metricLabel(key) }),
      valueEl,
      subEl
    );
    metricGrid.append(card);
    metricEls.set(key, { valueEl, subEl, card });
  }

  const panel = h('section', { class: 'panel', id: 'panel-device', dataset: { panel: 'device' } },
    h('div', { class: 'toolbar' },
      screencastBtn,
      h('label', { class: 'checkbox', title: 'Kirim sentuhan, bukan mouse' }, touchToggle, h('span', { text: 'Sentuh' })),
      iconButton('rotate', { title: 'Putar viewport 90°', onClick: rotateViewport }),
      h('span', { class: 'sep' }),
      iconButton('camera', { title: 'Screenshot viewport', onClick: takeScreenshot }),
      iconButton('download', { title: 'Screenshot full page', onClick: takeFullScreenshot }),
      iconButton('refresh', { title: 'Muat ulang halaman', onClick: reloadPage }),
      h('span', { class: 'spacer' }),
      badge('Screencast', 'accent')
    ),
    h('div', { class: 'device-layout' },
      h('div', { class: 'screen-pane' },
        stage,
        h('div', { class: 'screen-controls' },
          iconButton('back', { title: 'Kembali', onClick: () => goHistory(-1) }),
          iconButton('forward', { title: 'Maju', onClick: () => goHistory(1) }),
          iconButton('home', { title: 'Muat ulang', onClick: reloadPage }),
          urlInput,
          button('Buka', { className: 'btn-small', onClick: navigateToUrl }),
          h('span', { class: 'sep' }),
          textInput,
          button('Kirim', { icon: 'keyboard', className: 'btn-small', onClick: sendText })
        ),
        h('div', { class: 'screen-hint', text: 'Klik/tap di canvas untuk berinteraksi. Fokuskan canvas lalu ketik untuk mengirim keyboard. Scroll memakai roda mouse.' })
      ),
      h('aside', { class: 'device-side' },
        h('div', { class: 'card' },
          h('div', { class: 'card-head' }, h('span', { class: 'icon-wrap', html: iconSvg('network', 15) }), h('h3', { text: 'Metrik runtime' }),
            h('span', { class: 'spacer' }), cpuSelect),
          h('div', { class: 'card-body' }, metricGrid)
        ),
        h('div', { class: 'card' },
          h('div', { class: 'card-head' }, h('span', { class: 'icon-wrap', html: iconSvg('device', 15) }), h('h3', { text: 'Emulasi perangkat' })),
          h('div', { class: 'card-body' },
            h('div', { class: 'emulation-grid' },
              h('div', { class: 'full' }, h('label', { class: 'field' }, h('span', { class: 'field-label', text: 'Preset' }), presetSelect)),
              h('label', { class: 'field' }, h('span', { class: 'field-label', text: 'Lebar' }), widthInput),
              h('label', { class: 'field' }, h('span', { class: 'field-label', text: 'Tinggi' }), heightInput),
              h('label', { class: 'field' }, h('span', { class: 'field-label', text: 'DPR' }), dprInput),
              h('label', { class: 'checkbox', style: { alignSelf: 'end', paddingBottom: '6px' } }, mobileToggle, h('span', { text: 'Mobile' })),
              h('div', { class: 'full row' },
                button('Terapkan', { icon: 'check', className: 'btn-small btn-primary', onClick: applyEmulation }),
                button('Reset', { icon: 'refresh', className: 'btn-small', onClick: resetEmulation })
              ),
              h('div', { class: 'full' },
                h('label', { class: 'field' }, h('span', { class: 'field-label', text: 'User Agent override' }), uaInput),
                h('div', { class: 'row mt' },
                  button('Set UA', { className: 'btn-small', onClick: applyUA }),
                  button('Default', { className: 'btn-small', onClick: resetUA })
                )
              )
            )
          )
        ),
        h('div', { class: 'card' },
          h('div', { class: 'card-head' }, h('span', { class: 'icon-wrap', html: iconSvg('info', 15) }), h('h3', { text: 'Info halaman & perangkat' }),
            h('span', { class: 'spacer' }), iconButton('refresh', { title: 'Muat ulang info', size: 14, onClick: loadInfo })),
          h('div', { class: 'card-body' }, deviceInfoBody),
          h('div', { class: 'card-foot quick-actions' },
            button('Copy URL', { icon: 'copy', className: 'btn-small', onClick: () => info && navigator.clipboard.writeText(info.url).then(() => toast('URL disalin', 'success'), () => {}) }),
            button('Laporkan UA', { icon: 'external', className: 'btn-small', onClick: () => info && navigator.clipboard.writeText(info.ua).then(() => toast('User agent disalin', 'success'), () => {}) })
          )
        )
      )
    )
  );

  function metricLabel(key) {
    return {
      jsHeap: 'JS Heap',
      nodes: 'DOM Nodes',
      documents: 'Documents',
      frames: 'Frames',
      layouts: 'Layouts',
      recalc: 'Style recalc',
      script: 'Script time',
      task: 'Task time'
    }[key] || key;
  }

  function renderPlaceholder(title, detail) {
    clear(placeholder);
    placeholder.append(
      h('span', { class: 'icon-wrap', html: iconSvg('device', 42) }),
      h('strong', { text: title }),
      h('span', { class: 'small', text: detail }),
      button('Mulai screencast', { icon: 'play', variant: 'primary', className: 'btn-small', onClick: () => startScreencast() })
    );
    placeholder.classList.remove('hidden');
  }

  /* -------------------------------------------------------------- */
  /* Lifecycle                                                      */
  /* -------------------------------------------------------------- */

  function onConnect(session, newTarget) {
    cleanup();
    cdp = session;
    target = newTarget;
    screencasting = false;
    starting = false;
    lastMeta = null;
    info = null;
    originalUA = '';
    urlInput.value = target.url || '';
    clear(deviceInfoBody);
    deviceInfoBody.append(h('div', { class: 'muted small', text: 'Muat info…' }));
    for (const { valueEl, subEl } of metricEls.values()) { valueEl.textContent = '—'; subEl.textContent = ''; }
    const settings = getSettings();
    touch = settings.touchMode === 'touch' ? true : settings.touchMode === 'mouse' ? false : target.kind === 'remote';
    touchToggle.checked = touch;
    renderPlaceholder('Tayangan perangkat', 'Mulai screencast untuk melihat layar target secara langsung.');
    updateScreencastButton();

    offs = [
      cdp.on('Page.screencastFrame', onScreencastFrame),
      cdp.on('Page.frameNavigated', (evt) => {
        if (!evt.frame?.parentId) {
          urlInput.value = evt.frame.url || urlInput.value;
          loadInfoDebounced();
        }
      }),
      cdp.on('Page.loadEventFired', () => loadInfoDebounced())
    ];
  }

  function cleanup() {
    clearInterval(metricsTimer);
    metricsTimer = null;
    if (cdp && screencasting) cdp.send('Page.stopScreencast').catch(() => {});
    screencasting = false;
    for (const off of offs) { try { off(); } catch { /* abaikan */ } }
    offs = [];
  }

  function onDisconnect() {
    cleanup();
    cdp = null;
    lastMeta = null;
    info = null;
    canvas.classList.add('hidden');
    renderPlaceholder('Tidak terhubung', 'Pilih target untuk memulai screencast.');
    clear(deviceInfoBody);
    for (const { valueEl, subEl } of metricEls.values()) { valueEl.textContent = '—'; subEl.textContent = ''; }
    updateScreencastButton();
  }

  async function onActivate() {
    if (!cdp) return;
    try {
      await cdp.send('Page.enable');
      await cdp.send('Performance.enable').catch(() => {});
      await loadInfo();
      const settings = getSettings();
      touch = settings.touchMode === 'touch' ? true : settings.touchMode === 'mouse' ? false : target.kind === 'remote';
      touchToggle.checked = touch;
      startMetricsPolling();
      if (settings.autoScreencast !== false && !screencasting) startScreencast();
    } catch (error) {
      toast(`Device: ${error.message}`, 'error');
    }
  }

  function onDeactivate() {
    clearInterval(metricsTimer);
    metricsTimer = null;
    if (screencasting) stopScreencast();
  }

  /* -------------------------------------------------------------- */
  /* Screencast                                                     */
  /* -------------------------------------------------------------- */

  function updateScreencastButton() {
    screencastBtn.innerHTML = iconSvg(screencasting ? 'pause' : 'play', 17);
    screencastBtn.title = screencasting ? 'Hentikan screencast' : 'Mulai screencast';
    screencastBtn.classList.toggle('active', screencasting);
  }

  async function startScreencast() {
    if (!cdp || starting || screencasting) return;
    starting = true;
    try {
      const settings = getSettings();
      await cdp.send('Page.enable');
      await cdp.send('Page.startScreencast', {
        format: 'jpeg',
        quality: Math.max(10, Math.min(100, Number(settings.screencastQuality) || 60)),
        maxWidth: 1000,
        maxHeight: 1000,
        everyNthFrame: 1
      });
      screencasting = true;
      updateScreencastButton();
      renderPlaceholder('Menunggu frame…', 'Screencast aktif. Frame pertama akan muncul sebentar lagi.');
    } catch (error) {
      toast(`Screencast gagal: ${error.message}`, 'error');
    } finally {
      starting = false;
    }
  }

  async function stopScreencast() {
    if (!cdp || !screencasting) return;
    try {
      await cdp.send('Page.stopScreencast');
    } catch { /* abaikan */ }
    screencasting = false;
    updateScreencastButton();
    renderPlaceholder('Screencast dihentikan', 'Klik mulai untuk menampilkan layar lagi.');
  }

  screencastBtn.addEventListener('click', () => {
    if (screencasting) stopScreencast();
    else startScreencast();
  });

  function onScreencastFrame({ data, metadata, sessionId }) {
    if (!screencasting) return;
    if (sessionId != null) cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    lastMeta = metadata;
    if (!image) {
      image = new Image();
      image.onload = () => {
        if (canvas.width !== image.naturalWidth || canvas.height !== image.naturalHeight) {
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
        }
        ctx2d.drawImage(image, 0, 0);
      };
    }
    image.src = `data:image/jpeg;base64,${data}`;
    canvas.classList.remove('hidden');
    placeholder.classList.add('hidden');
  }

  function canvasPoint(event) {
    const rect = canvas.getBoundingClientRect();
    const meta = lastMeta;
    const width = meta?.deviceWidth || canvas.width;
    const height = meta?.deviceHeight || canvas.height;
    const x = ((event.clientX - rect.left) / rect.width) * width;
    const y = ((event.clientY - rect.top) / rect.height) * height;
    return { x: Math.max(0, x), y: Math.max(0, y) };
  }

  async function dispatchTap(x, y) {
    if (!cdp) return;
    try {
      if (touch) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, radiusX: 2, radiusY: 2, force: 1 }] });
        await new Promise((resolve) => setTimeout(resolve, 45));
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
        await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
      }
    } catch (error) {
      toast(`Input gagal: ${error.message}`, 'error');
    }
  }

  let pointerState = null;
  let lastMoveSent = 0;

  canvas.addEventListener('pointerdown', async (event) => {
    event.preventDefault();
    canvas.focus();
    if (!cdp) return;
    canvas.setPointerCapture?.(event.pointerId);
    const point = canvasPoint(event);
    pointerState = { id: event.pointerId, start: point, last: point, moved: false, touch };
    try {
      if (touch) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: point.x, y: point.y, radiusX: 2, radiusY: 2, force: 1 }] });
      } else {
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y, button: 'none' });
        await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1 });
      }
    } catch { /* abaikan */ }
  });

  canvas.addEventListener('pointermove', async (event) => {
    if (!pointerState || !cdp) return;
    const point = canvasPoint(event);
    const dx = point.x - pointerState.start.x;
    const dy = point.y - pointerState.start.y;
    if (Math.hypot(dx, dy) > 5) pointerState.moved = true;
    if (!pointerState.moved) return;
    const now = performance.now();
    if (now - lastMoveSent < 16) return;
    lastMoveSent = now;
    pointerState.last = point;
    try {
      if (pointerState.touch) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: point.x, y: point.y, radiusX: 2, radiusY: 2, force: 1 }] });
      } else {
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1 });
      }
    } catch { /* abaikan */ }
  }, { passive: true });

  async function endPointer(event, cancelled = false) {
    if (!pointerState || !cdp) return;
    const point = pointerState.moved ? canvasPoint(event) : pointerState.start;
    const state = pointerState;
    pointerState = null;
    try {
      if (state.touch) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        await cdp.send('Input.dispatchMouseEvent', {
          type: 'mouseReleased',
          x: point.x,
          y: point.y,
          button: 'left',
          buttons: 0,
          clickCount: 1
        });
      }
    } catch { /* abaikan */ }
  }

  canvas.addEventListener('pointerup', (event) => { event.preventDefault(); endPointer(event); });
  canvas.addEventListener('pointercancel', (event) => endPointer(event, true));

  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    if (!cdp || !lastMeta) return;
    const { x, y } = canvasPoint(event);
    cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x,
      y,
      deltaX: event.deltaX,
      deltaY: event.deltaY
    }).catch(() => {});
  }, { passive: false });

  canvas.addEventListener('keydown', (event) => onCanvasKey(event));
  canvas.addEventListener('keyup', (event) => onCanvasKey(event, true));

  function onCanvasKey(event, isUp = false) {
    if (!cdp) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const special = {
      Enter: { key: 'Enter', code: 'Enter', vk: 13, text: '\r' },
      Backspace: { key: 'Backspace', code: 'Backspace', vk: 8 },
      Tab: { key: 'Tab', code: 'Tab', vk: 9 },
      Escape: { key: 'Escape', code: 'Escape', vk: 27 },
      ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 },
      ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 },
      ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', vk: 39 },
      ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 },
      Delete: { key: 'Delete', code: 'Delete', vk: 46 },
      Home: { key: 'Home', code: 'Home', vk: 36 },
      End: { key: 'End', code: 'End', vk: 35 },
      PageUp: { key: 'PageUp', code: 'PageUp', vk: 33 },
      PageDown: { key: 'PageDown', code: 'PageDown', vk: 34 }
    };
    let params;
    if (special[event.key]) {
      params = { key: special[event.key].key, code: special[event.key].code, windowsVirtualKeyCode: special[event.key].vk, nativeVirtualKeyCode: special[event.key].vk };
      if (!isUp && special[event.key].text) params.text = special[event.key].text;
    } else if (event.key.length === 1) {
      if (isUp) return;
      const code = /[a-z]/i.test(event.key) ? `Key${event.key.toUpperCase()}` : /[0-9]/.test(event.key) ? `Digit${event.key}` : '';
      params = { key: event.key, code, text: event.key, unmodifiedText: event.key };
    } else {
      return;
    }
    event.preventDefault();
    cdp.send('Input.dispatchKeyEvent', {
      type: isUp ? 'keyUp' : 'keyDown',
      modifiers: (event.shiftKey ? 8 : 0) | (event.ctrlKey ? 2 : 0) | (event.altKey ? 1 : 0) | (event.metaKey ? 4 : 0),
      ...params
    }).catch(() => {});
  }

  function sendText() {
    if (!cdp || !textInput.value) return;
    cdp.send('Input.insertText', { text: textInput.value }).then(() => {
      textInput.value = '';
    }).catch((error) => toast(`Gagal mengirim teks: ${error.message}`, 'error'));
  }
  textInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); sendText(); }
  });

  /* -------------------------------------------------------------- */
  /* Navigasi & screenshot                                          */
  /* -------------------------------------------------------------- */

  async function goHistory(delta) {
    if (!cdp) return;
    try {
      const history = await cdp.send('Page.getNavigationHistory');
      const index = history.currentIndex + delta;
      if (index < 0 || index >= history.entries.length) return;
      await cdp.send('Page.navigateToHistoryEntry', { entryId: history.entries[index].id });
    } catch (error) {
      toast(`Navigasi gagal: ${error.message}`, 'error');
    }
  }

  function reloadPage() {
    cdp?.send('Page.reload', { ignoreCache: false }).catch((error) => toast(error.message, 'error'));
  }

  function navigateToUrl() {
    if (!cdp) return;
    let url = urlInput.value.trim();
    if (!url) return;
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url)) url = `https://${url}`;
    cdp.send('Page.navigate', { url }).catch((error) => toast(`Navigasi gagal: ${error.message}`, 'error'));
  }
  urlInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); navigateToUrl(); }
  });

  async function takeScreenshot() {
    if (!cdp) return;
    try {
      const res = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      downloadDataUrl(`inspectrum-${Date.now()}.png`, `data:image/png;base64,${res.data}`);
      toast('Screenshot disimpan', 'success', 1500);
    } catch (error) { toast(`Screenshot gagal: ${error.message}`, 'error'); }
  }

  async function takeFullScreenshot() {
    if (!cdp) return;
    try {
      const metrics = await cdp.send('Page.getLayoutMetrics');
      const content = metrics.cssContentSize || metrics.contentSize;
      if (!content) throw new Error('Ukuran konten tidak tersedia');
      const { width, height } = content;
      const max = 8000;
      const scale = width > max || height > max ? Math.min(max / width, max / height) : 1;
      const res = await cdp.send('Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width, height, scale }
      }, { timeout: 90000 });
      downloadDataUrl(`inspectrum-full-${Date.now()}.png`, `data:image/png;base64,${res.data}`);
      toast(`Screenshot full page (${Math.round(width * scale)}×${Math.round(height * scale)})`, 'success');
    } catch (error) { toast(`Screenshot full page gagal: ${error.message}`, 'error'); }
  }

  /* -------------------------------------------------------------- */
  /* Emulasi                                                        */
  /* -------------------------------------------------------------- */

  presetSelect.addEventListener('change', () => {
    const preset = PRESETS[presetSelect.value];
    if (!preset) return;
    widthInput.value = preset.width;
    heightInput.value = preset.height;
    dprInput.value = preset.dpr;
    mobileToggle.checked = preset.mobile;
  });

  async function applyEmulation() {
    if (!cdp) return;
    const width = Math.max(100, Math.min(5000, Number(widthInput.value) || 412));
    const height = Math.max(100, Math.min(5000, Number(heightInput.value) || 915));
    const dpr = Math.max(0.5, Math.min(5, Number(dprInput.value) || 1));
    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: dpr,
        mobile: mobileToggle.checked,
        screenWidth: width,
        screenHeight: height,
        screenOrientation: width > height ? { type: 'landscapePrimary', angle: 90 } : { type: 'portraitPrimary', angle: 0 }
      });
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: mobileToggle.checked, maxTouchPoints: 5 }).catch(() => {});
      toast(`Emulasi ${width}×${height} @${dpr}x diterapkan`, 'success', 1800);
      loadInfo();
    } catch (error) { toast(`Emulasi gagal: ${error.message}`, 'error'); }
  }

  async function resetEmulation() {
    if (!cdp) return;
    try {
      await cdp.send('Emulation.clearDeviceMetricsOverride');
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false }).catch(() => {});
      toast('Emulasi direset', 'success', 1500);
      loadInfo();
    } catch (error) { toast(`Reset emulasi gagal: ${error.message}`, 'error'); }
  }

  async function rotateViewport() {
    const width = Number(widthInput.value) || 412;
    const height = Number(heightInput.value) || 915;
    widthInput.value = height;
    heightInput.value = width;
    await applyEmulation();
  }

  async function applyUA() {
    if (!cdp) return;
    const ua = uaInput.value.trim();
    if (!ua) return;
    try {
      await cdp.send('Emulation.setUserAgentOverride', { userAgent: ua });
      toast('User agent diterapkan', 'success', 1500);
      loadInfo();
    } catch (error) { toast(`UA override gagal: ${error.message}`, 'error'); }
  }

  async function resetUA() {
    if (!cdp || !originalUA) return;
    try {
      await cdp.send('Emulation.setUserAgentOverride', { userAgent: originalUA });
      uaInput.value = '';
      toast('User agent dikembalikan', 'success', 1500);
      loadInfo();
    } catch (error) { toast(`Reset UA gagal: ${error.message}`, 'error'); }
  }

  cpuSelect.addEventListener('change', () => {
    cpuRate = Number(cpuSelect.value) || 1;
    cdp?.send('Emulation.setCPUThrottlingRate', { rate: cpuRate }).catch(() => {});
  });

  touchToggle.addEventListener('change', () => {
    touch = touchToggle.checked;
  });

  /* -------------------------------------------------------------- */
  /* Info & metrics                                                 */
  /* -------------------------------------------------------------- */

  const loadInfoDebounced = debounce(() => loadInfo(), 400);

  async function loadInfo() {
    if (!cdp) return;
    try {
      const res = await cdp.send('Runtime.evaluate', {
        expression: `(() => ({
          url: location.href,
          title: document.title,
          ua: navigator.userAgent,
          platform: navigator.platform,
          language: navigator.language,
          innerWidth: innerWidth,
          innerHeight: innerHeight,
          dpr: devicePixelRatio,
          screenW: screen.width,
          screenH: screen.height,
          orientation: screen.orientation?.type || '',
          hardwareConcurrency: navigator.hardwareConcurrency,
          deviceMemory: navigator.deviceMemory || null,
          online: navigator.onLine
        }))()`,
        returnByValue: true,
        silent: true
      });
      info = res.result?.value || null;
      if (!info) return;
      if (!originalUA) originalUA = info.ua;
      if (!urlInput.value) urlInput.value = info.url;
      renderInfo();
    } catch (error) {
      deviceInfoBody.replaceChildren(h('div', { class: 'muted small', text: `Info gagal dimuat: ${error.message}` }));
    }
  }

  function renderInfo() {
    if (!info) return;
    clear(deviceInfoBody);
    const row = (key, value) => deviceInfoBody.append(h('div', { class: 'device-info-row' },
      h('span', { class: 'k', text: key }),
      h('span', { class: 'v', text: String(value ?? '—'), title: String(value ?? '') })
    ));
    if (target?.device?.model) row('Perangkat', `${target.device.model}${target.device.serial ? ` · ${target.device.serial}` : ''}`);
    row('URL', info.url);
    row('Judul', info.title);
    row('Viewport', `${info.innerWidth} × ${info.innerHeight} @${info.dpr}x`);
    row('Layar', `${info.screenW} × ${info.screenH} ${info.orientation}`);
    row('Platform', info.platform);
    row('Bahasa', info.language);
    row('CPU / RAM', `${info.hardwareConcurrency ?? '—'} core${info.deviceMemory ? ` · ${info.deviceMemory} GB` : ''}`);
    row('Online', info.online ? 'Ya' : 'Tidak');
    row('User Agent', info.ua);
  }

  function startMetricsPolling() {
    clearInterval(metricsTimer);
    metricsTimer = setInterval(pollMetrics, 1600);
    pollMetrics();
  }

  async function pollMetrics() {
    if (!cdp) return;
    try {
      const res = await cdp.send('Performance.getMetrics', {}, { timeout: 8000 });
      const map = {};
      for (const metric of res.metrics || []) map[metric.name] = metric.value;
      lastMetrics = map;
      const now = performance.now();
      const interval = lastMetricsAt ? Math.max(0.2, (now - lastMetricsAt) / 1000) : 1;
      lastMetricsAt = now;
      updateMetric('nodes', map.Nodes, (v) => formatNumber(v));
      updateMetric('documents', map.Documents, (v) => formatNumber(v));
      updateMetric('frames', map.Frames, (v) => formatNumber(v));
      updateMetric('layouts', map.LayoutCount, (v) => formatNumber(v));
      updateMetric('recalc', map.RecalcStyleCount, (v) => formatNumber(v));
      updateMetric('script', map.ScriptDuration, (v) => formatMs(v * 1000));
      updateMetric('task', map.TaskDuration, (v) => formatMs(v * 1000));
      const used = map.JSHeapUsedSize;
      const total = map.JSHeapTotalSize;
      const js = metricEls.get('jsHeap');
      if (js && used != null) {
        js.valueEl.textContent = formatBytes(used);
        js.subEl.textContent = total ? `dari ${formatBytes(total)}` : '';
        const pct = total ? Math.min(100, (used / total) * 100) : 0;
        js.card.style.background = `linear-gradient(90deg, var(--green-soft) ${pct}%, var(--bg-elev) ${pct}%)`;
      }
    } catch {
      // Metrics sering tidak tersedia pada target worker; diamkan.
    }
  }

  function updateMetric(key, value, formatter) {
    const ref = metricEls.get(key);
    if (!ref) return;
    ref.valueEl.textContent = value == null ? '—' : formatter(value);
    if (key === 'task' || key === 'script') ref.valueEl.title = 'Akumulasi sejak target dibuka';
  }

  return {
    id: 'device',
    title: 'Device',
    icon: 'device',
    el: panel,
    onConnect,
    onDisconnect,
    onActivate,
    onDeactivate,
    cancel: () => false
  };
}
