/* Panel Network: request table, waterfall, detail headers/body/timing, HAR. */

import {
  h, clear, iconButton, button, badge, toast, copyText, downloadText, debounce,
  formatBytes, formatMs, formatTime, formatDateTime, prettyJson, truncate,
  methodVariant, statusVariant, safeStringify
} from '../dom.js';
import { iconSvg } from '../icons.js';
import { getSettings, settingsBus, updateSettings } from '../settings.js';

const MAX_REQUESTS = 2000;
const MAX_BODY_DISPLAY = 400000;

const THROTTLES = {
  none: { label: 'Tanpa throttle', offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 },
  fast3g: { label: 'Fast 3G', offline: false, latency: 150, downloadThroughput: 204800, uploadThroughput: 96000 },
  slow3g: { label: 'Slow 3G', offline: false, latency: 2000, downloadThroughput: 51200, uploadThroughput: 51200 },
  offline: { label: 'Offline', offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 }
};

const TYPE_FILTERS = [
  ['all', 'Semua'],
  ['doc', 'Doc'],
  ['xhr', 'XHR/Fetch'],
  ['js', 'JS'],
  ['css', 'CSS'],
  ['img', 'Img'],
  ['font', 'Font'],
  ['media', 'Media'],
  ['ws', 'WS'],
  ['other', 'Lainnya']
];

export function createNetworkPanel(ctx) {
  let cdp = null;
  let target = null;
  let requests = new Map();
  let order = [];
  let selectedKey = null;
  let detailTab = 'headers';
  let filterText = '';
  let typeFilter = 'all';
  let recording = true;
  let preserve = getSettings().networkPreserveLog === true;
  let cacheDisabled = false;
  let throttle = 'none';
  let offs = [];
  let renderTimer = null;
  let selectedScrollTop = 0;
  let disposed = false;

  const tbody = h('tbody');
  const table = h('table', { class: 'network-table' },
    h('colgroup',
      h('col', { style: { width: '36%' } }),
      h('col', { style: { width: '8%' } }),
      h('col', { style: { width: '8%' } }),
      h('col', { style: { width: '9%' } }),
      h('col', { style: { width: '10%' } }),
      h('col', { style: { width: '8%' } }),
      h('col', { style: { width: '21%' } })
    ),
    h('thead', h('tr',
      h('th', { text: 'Name' }),
      h('th', { text: 'Status' }),
      h('th', { text: 'Method' }),
      h('th', { text: 'Type' }),
      h('th', { text: 'Size' }),
      h('th', { text: 'Time' }),
      h('th', { text: 'Waterfall' })
    )),
    tbody
  );
  const tableWrap = h('div', { class: 'network-table-wrap' }, table);
  const summary = h('span', { class: 'muted small nowrap', text: '0 permintaan' });

  const recordBtn = iconButton('record', { title: 'Rekam request (mulai/jeda)' });
  recordBtn.classList.add('active');
  const filterInput = h('input', { class: 'input input-small', type: 'search', placeholder: 'Filter URL…', style: { maxWidth: '220px' } });
  const typeSelect = h('select', { class: 'select select-small' },
    TYPE_FILTERS.map(([value, label]) => h('option', { value, text: label }))
  );
  const throttleSelect = h('select', { class: 'select select-small' },
    Object.entries(THROTTLES).map(([value, opts]) => h('option', { value, text: opts.label }))
  );
  const cacheToggle = h('input', { type: 'checkbox' });
  const preserveToggle = h('input', { type: 'checkbox', checked: preserve });

  const toolbar = h('div', { class: 'toolbar' },
    recordBtn,
    iconButton('trash', { title: 'Bersihkan daftar', onClick: clearAll }),
    iconButton('download', { title: 'Export HAR', onClick: exportHar }),
    h('span', { class: 'sep' }),
    filterInput,
    typeSelect,
    throttleSelect,
    h('label', { class: 'checkbox', title: 'Nonaktifkan cache browser' }, cacheToggle, h('span', { text: 'No cache' })),
    h('label', { class: 'checkbox' }, preserveToggle, h('span', { text: 'Preserve' })),
    h('span', { class: 'spacer' }),
    summary,
    badge('Network', 'accent')
  );

  const detailTabsEl = h('div', { class: 'detail-tabs' });
  const detailBody = h('div', { class: 'detail-body' });
  const detailEl = h('div', { class: 'network-detail hidden' }, detailTabsEl, detailBody);

  for (const [tab, label] of [['headers', 'Headers'], ['payload', 'Payload'], ['preview', 'Preview'], ['response', 'Response'], ['timing', 'Timing']]) {
    detailTabsEl.append(h('button', {
      class: `detail-tab${tab === detailTab ? ' active' : ''}`,
      type: 'button',
      dataset: { tab },
      text: label,
      onClick: () => { detailTab = tab; renderDetailTabs(); renderDetail(); }
    }));
  }
  detailTabsEl.append(h('span', { class: 'spacer' }));
  detailTabsEl.append(iconButton('close', { title: 'Tutup detail', onClick: closeDetail }));

  const panel = h('section', { class: 'panel', id: 'panel-network', dataset: { panel: 'network' } },
    toolbar,
    h('div', { class: 'network-layout' }, tableWrap, detailEl)
  );

  filterInput.addEventListener('input', debounce(() => {
    filterText = filterInput.value.trim().toLowerCase();
    renderTable();
  }, 80));
  typeSelect.addEventListener('change', () => { typeFilter = typeSelect.value; renderTable(); });
  throttleSelect.addEventListener('change', () => { throttle = throttleSelect.value; applyThrottle(); });
  cacheToggle.addEventListener('change', () => { cacheDisabled = cacheToggle.checked; cdp?.send('Network.setCacheDisabled', { cacheDisabled }).catch(() => {}); });
  preserveToggle.addEventListener('change', () => {
    preserve = preserveToggle.checked;
    updateSettings({ networkPreserveLog: preserve }).catch(() => {});
  });
  recordBtn.addEventListener('click', () => {
    recording = !recording;
    recordBtn.classList.toggle('active', recording);
    recordBtn.title = recording ? 'Jeda perekaman' : 'Mulai merekam';
  });
  settingsBus.on('changed', (patch) => {
    if (patch.networkPreserveLog !== undefined) {
      preserve = patch.networkPreserveLog === true;
      preserveToggle.checked = preserve;
    }
  });

  /* -------------------------------------------------------------- */
  /* Lifecycle                                                      */
  /* -------------------------------------------------------------- */

  function onConnect(session, newTarget) {
    cleanup();
    cdp = session;
    target = newTarget;
    requests = new Map();
    order = [];
    selectedKey = null;
    selectedScrollTop = 0;
    detailEl.classList.add('hidden');
    tbody.replaceChildren();
    summary.textContent = '0 permintaan';
    throttleSelect.value = throttle;
    cacheToggle.checked = cacheDisabled;
    preserveToggle.checked = preserve;

    offs = [
      cdp.on('Network.requestWillBeSent', onRequestWillBeSent),
      cdp.on('Network.requestWillBeSentExtraInfo', onRequestExtraInfo),
      cdp.on('Network.responseReceived', onResponseReceived),
      cdp.on('Network.responseReceivedExtraInfo', onResponseExtraInfo),
      cdp.on('Network.loadingFinished', onLoadingFinished),
      cdp.on('Network.loadingFailed', onLoadingFailed),
      cdp.on('Network.requestServedFromCache', onServedFromCache),
      cdp.on('Network.dataReceived', onDataReceived),
      cdp.on('Page.frameNavigated', (evt) => {
        if (!evt.frame?.parentId && !preserve) clearAll();
      })
    ];

    cdp.send('Network.enable', {
      maxTotalBufferSize: 100 * 1024 * 1024,
      maxResourceBufferSize: 20 * 1024 * 1024
    }).then(() => {
      applyThrottle();
      cdp.send('Network.setCacheDisabled', { cacheDisabled }).catch(() => {});
    }).catch((error) => toast(`Network: ${error.message}`, 'error'));
  }

  function cleanup() {
    for (const off of offs) { try { off(); } catch { /* abaikan */ } }
    offs = [];
    clearTimeout(renderTimer);
  }

  function onDisconnect() {
    cleanup();
    cdp = null;
    requests = new Map();
    order = [];
    selectedKey = null;
    tbody.replaceChildren();
    detailEl.classList.add('hidden');
    summary.textContent = '0 permintaan';
  }

  function applyThrottle() {
    if (!cdp) return;
    const preset = THROTTLES[throttle] || THROTTLES.none;
    cdp.send('Network.emulateNetworkConditions', {
      offline: preset.offline,
      latency: preset.latency,
      downloadThroughput: preset.downloadThroughput,
      uploadThroughput: preset.uploadThroughput,
      connectionType: preset.offline ? 'none' : throttle === 'slow3g' ? 'cellular3g' : throttle === 'fast3g' ? 'cellular4g' : 'wifi'
    }).catch((error) => toast(`Throttle: ${error.message}`, 'error'));
  }

  /* -------------------------------------------------------------- */
  /* Event handlers                                                 */
  /* -------------------------------------------------------------- */

  function onRequestWillBeSent(params) {
    if (!recording) return;
    const request = params.request || {};
    let req = requests.get(params.requestId);
    if (params.redirectResponse && req) {
      req.redirects.push({
        url: req.url,
        status: params.redirectResponse.status,
        statusText: params.redirectResponse.statusText,
        headers: params.redirectResponse.headers
      });
      req.status = null;
      req.statusText = '';
      req.responseHeaders = null;
      req.extraResponseHeaders = null;
      req.endTime = null;
      req.encodedDataLength = null;
      req.dataLength = 0;
      req.timing = null;
      req.responseAt = null;
      req.response = null;
      req.failed = false;
      req.errorText = '';
      req._body = undefined;
    }
    if (!req) {
      req = {
        id: params.requestId,
        url: request.url || '',
        method: request.method || 'GET',
        requestHeaders: request.headers || {},
        postData: request.postData || '',
        initiator: params.initiator,
        documentURL: params.documentURL,
        startTime: params.timestamp,
        wallTime: params.wallTime,
        endTime: null,
        status: null,
        statusText: '',
        mimeType: '',
        resourceType: params.type || 'Other',
        responseHeaders: null,
        extraRequestHeaders: null,
        extraResponseHeaders: null,
        encodedDataLength: null,
        dataLength: 0,
        timing: null,
        fromCache: false,
        failed: false,
        errorText: '',
        protocol: '',
        remoteAddress: '',
        redirects: [],
        _body: undefined
      };
      requests.set(params.requestId, req);
      order.push(params.requestId);
      if (order.length > MAX_REQUESTS) {
        const oldest = order.shift();
        requests.delete(oldest);
        if (selectedKey === oldest) closeDetail();
      }
    } else {
      req.url = request.url || req.url;
      req.method = request.method || req.method;
      req.requestHeaders = request.headers || req.requestHeaders;
      req.postData = request.postData || req.postData;
      req.startTime = params.timestamp;
      req.wallTime = params.wallTime;
      req.type = params.type || req.resourceType;
      req.resourceType = params.type || req.resourceType;
      req.redirects = req.redirects;
    }
    scheduleRender();
    if (selectedKey === req.id) renderDetail();
  }

  function onRequestExtraInfo(params) {
    const req = requests.get(params.requestId);
    if (!req) return;
    req.extraRequestHeaders = params.headers || [];
    if (selectedKey === req.id && detailTab === 'headers') renderDetail();
  }

  function onResponseReceived(params) {
    const req = requests.get(params.requestId);
    if (!req) return;
    const response = params.response || {};
    req.response = response;
    req.status = response.status;
    req.statusText = response.statusText || '';
    req.mimeType = response.mimeType || '';
    req.responseHeaders = response.headers || {};
    req.timing = response.timing || null;
    req.protocol = response.protocol || '';
    req.remoteAddress = response.remoteAddress || '';
    req.fromCache = Boolean(response.fromDiskCache || response.fromPrefetchCache || response.fromServiceWorker);
    req.responseAt = params.timestamp;
    scheduleRender();
    if (selectedKey === req.id) renderDetail();
  }

  function onResponseExtraInfo(params) {
    const req = requests.get(params.requestId);
    if (!req) return;
    req.extraResponseHeaders = params.headers || [];
    if (params.statusCode) req.status = params.statusCode;
    if (selectedKey === req.id && detailTab === 'headers') renderDetail();
  }

  function onLoadingFinished(params) {
    const req = requests.get(params.requestId);
    if (!req) return;
    req.endTime = params.timestamp;
    req.encodedDataLength = params.encodedDataLength;
    scheduleRender();
    if (selectedKey === req.id) renderDetail();
  }

  function onLoadingFailed(params) {
    const req = requests.get(params.requestId);
    if (!req) return;
    req.endTime = params.timestamp;
    req.failed = true;
    req.errorText = params.errorText || 'Gagal';
    req.blockedReason = params.blockedReason;
    scheduleRender();
    if (selectedKey === req.id) renderDetail();
  }

  function onServedFromCache(params) {
    const req = requests.get(params.requestId);
    if (req) { req.fromCache = true; scheduleRender(); }
  }

  function onDataReceived(params) {
    const req = requests.get(params.requestId);
    if (req) req.dataLength += params.dataLength || 0;
  }

  /* -------------------------------------------------------------- */
  /* Table                                                          */
  /* -------------------------------------------------------------- */

  function scheduleRender() {
    if (renderTimer) return;
    renderTimer = setTimeout(() => {
      renderTimer = null;
      renderTable();
    }, 90);
  }

  function duration(req) {
    const end = req.endTime ?? (Date.now() / 1000);
    return Math.max(0, (end - req.startTime) * 1000);
  }

  function responseTime(req) {
    if (req.responseAt) return req.responseAt;
    if (req.timing?.receiveHeadersEnd != null) return req.startTime + req.timing.receiveHeadersEnd / 1000;
    return req.endTime;
  }

  function matchFilter(req) {
    if (filterText) {
      const haystack = `${req.url} ${req.method} ${req.status ?? ''}`.toLowerCase();
      if (!haystack.includes(filterText)) return false;
    }
    if (typeFilter === 'all') return true;
    const type = (req.resourceType || '').toLowerCase();
    switch (typeFilter) {
      case 'doc': return type === 'document';
      case 'xhr': return type === 'xhr' || type === 'fetch' || type === 'preflight';
      case 'js': return type === 'script';
      case 'css': return type === 'stylesheet';
      case 'img': return type === 'image';
      case 'font': return type === 'font';
      case 'media': return type === 'media';
      case 'ws': return type === 'websocket';
      default: return !['document', 'xhr', 'fetch', 'preflight', 'script', 'stylesheet', 'image', 'font', 'media', 'websocket'].includes(type);
    }
  }

  function renderTable() {
    if (!cdp && !requests.size) {
      tbody.replaceChildren();
      return;
    }
    const scrollTop = tableWrap.scrollTop;
    const visible = order.map((key) => requests.get(key)).filter((req) => req && matchFilter(req));
    clear(tbody);
    summary.textContent = `${visible.length} permintaan`;
    if (!visible.length) {
      tbody.append(h('tr', h('td', { colspan: 7 },
        h('div', { class: 'empty small', text: requests.size ? 'Tidak ada request yang cocok dengan filter.' : 'Belum ada request. Interaksikan halaman untuk merekam.' })
      )));
      return;
    }
    const minStart = Math.min(...visible.map((req) => req.startTime));
    const maxEnd = Math.max(...visible.map((req) => req.endTime ?? (Date.now() / 1000)));
    const span = Math.max(0.001, maxEnd - minStart);
    for (const req of visible) tbody.append(renderRow(req, minStart, span, maxEnd));
    tableWrap.scrollTop = scrollTop;
    if (!selectedKey && visible.length && tableWrap.scrollHeight - scrollTop - tableWrap.clientHeight < 120) {
      tableWrap.scrollTop = tableWrap.scrollHeight;
    }
  }

  function renderRow(req, minStart, span, maxEnd) {
    const isSelected = selectedKey === req.id;
    const row = h('tr', {
      class: `${isSelected ? 'selected' : ''}${req.failed ? ' failed' : ''}`,
      dataset: { requestId: req.id },
      onClick: () => selectRequest(req.id)
    });
    row.addEventListener('dblclick', () => openInNewTab(req.url));

    const nameText = requestName(req.url);
    const nameCell = h('td', { title: req.url },
      h('div', { class: 'nt-name' },
        h('span', { class: 'nt-type-icon', html: iconSvg(typeIcon(req.resourceType), 13) }),
        h('span', { class: 'nt-name-text', text: nameText }),
        req.redirects.length ? badge(`${req.redirects.length}×`, 'warn') : null,
        req.fromCache ? h('span', { class: 'nt-cached', text: 'cache' }) : null
      )
    );

    const statusText = req.failed ? 'failed' : req.status == null ? 'pending' : String(req.status);
    const statusCell = h('td', h('span', {
      class: `nt-status ${req.failed ? 's5' : req.status == null ? 'pending' : `s${String(req.status)[0]}`}`,
      text: statusText,
      title: req.errorText || req.statusText || ''
    }));
    const methodCell = h('td', h('span', { class: `nt-method ${methodVariant(req.method)}`, text: req.method }));
    const typeCell = h('td', { class: 'muted', text: req.resourceType || 'Other', title: req.resourceType });
    const size = req.fromCache ? 'cache' : req.encodedDataLength != null ? formatBytes(req.encodedDataLength) : req.dataLength ? formatBytes(req.dataLength) : '—';
    const sizeCell = h('td', { class: 'muted', text: size });
    const timeCell = h('td', { class: 'muted', text: req.endTime == null && !req.failed ? '…' : formatMs(duration(req)) });

    const waterfall = h('td');
    const barWrap = h('div', { class: 'nt-waterfall' });
    const startPct = Math.max(0, ((req.startTime - minStart) / span) * 100);
    const end = req.endTime ?? (Date.now() / 1000);
    const widthPct = Math.max(0.6, ((Math.min(end, maxEnd) - req.startTime) / span) * 100);
    const startX = Math.min(96, startPct);
    const width = Math.min(100 - startX, widthPct);
    const waitUntil = responseTime(req);
    const waitPct = waitUntil ? Math.max(0, Math.min(1, (waitUntil - req.startTime) / Math.max(0.001, end - req.startTime))) : 0.5;
    if (req.failed) {
      barWrap.append(h('span', { class: 'nt-bar error', style: { left: `${startX}%`, width: `${width}%` } }));
    } else {
      barWrap.append(h('span', { class: 'nt-bar wait', style: { left: `${startX}%`, width: `${Math.max(0.4, width * waitPct)}%` } }));
      barWrap.append(h('span', {
        class: `nt-bar receive${req.redirects.length ? ' redirect' : ''}`,
        style: { left: `${startX + width * waitPct}%`, width: `${Math.max(0.4, width * (1 - waitPct))}%` }
      }));
    }
    waterfall.append(barWrap);

    row.append(nameCell, statusCell, methodCell, typeCell, sizeCell, timeCell, waterfall);
    return row;
  }

  function requestName(url) {
    try {
      const u = new URL(url);
      const parts = u.pathname.split('/').filter(Boolean);
      return parts.length ? parts[parts.length - 1] : u.host;
    } catch {
      return url.split('/').pop() || url;
    }
  }

  function typeIcon(type) {
    switch ((type || '').toLowerCase()) {
      case 'document': return 'globe';
      case 'stylesheet': return 'layers';
      case 'script': return 'code';
      case 'image': return 'camera';
      case 'media': return 'play';
      case 'font': return 'code';
      case 'xhr':
      case 'fetch':
      case 'preflight': return 'network';
      case 'websocket': return 'link';
      default: return 'drop';
    }
  }

  function openInNewTab(url) {
    if (!url) return;
    if (/^(https?|file):/i.test(url)) chrome.tabs.create({ url }).catch(() => {});
  }

  /* -------------------------------------------------------------- */
  /* Detail                                                         */
  /* -------------------------------------------------------------- */

  function selectRequest(id) {
    selectedKey = id;
    const req = requests.get(id);
    if (!req) return;
    detailEl.classList.remove('hidden');
    renderTable();
    renderDetailTabs();
    renderDetail();
  }

  function closeDetail() {
    selectedKey = null;
    detailEl.classList.add('hidden');
    renderTable();
  }

  function renderDetailTabs() {
    for (const btn of detailTabsEl.querySelectorAll('.detail-tab')) {
      btn.classList.toggle('active', btn.dataset.tab === detailTab);
    }
  }

  async function renderDetail() {
    if (!selectedKey) return;
    const req = requests.get(selectedKey);
    if (!req) return;
    const token = selectedKey;
    clear(detailBody);
    detailBody.append(h('div', { class: 'detail-url', text: req.url }));
    if (detailTab === 'headers') renderHeaders(req);
    else if (detailTab === 'payload') renderPayload(req);
    else if (detailTab === 'timing') renderTiming(req);
    else if (detailTab === 'preview' || detailTab === 'response') {
      detailBody.append(h('div', { class: 'muted small', text: 'Memuat body…' }));
      const body = await getBody(req);
      if (token !== selectedKey) return;
      clear(detailBody);
      detailBody.append(h('div', { class: 'detail-url', text: req.url }));
      renderBodyTab(req, body, detailTab);
    }
  }

  function headerRows(headers, target) {
    if (!headers) return target;
    if (Array.isArray(headers)) {
      for (const item of headers) target.append(h('tr', h('td', { text: item.name }), h('td', { text: item.value })));
      return target;
    }
    for (const [name, value] of Object.entries(headers)) {
      target.append(h('tr', h('td', { text: name }), h('td', { text: Array.isArray(value) ? value.join(', ') : String(value) })));
    }
    return target;
  }

  function renderHeaders(req) {
    const general = h('table', { class: 'kv-table' });
    const add = (key, value) => general.append(h('tr', h('td', { text: key }), h('td', { text: value ?? '—' })));
    add('Request URL', req.url);
    add('Request Method', req.method);
    add('Status Code', req.status != null ? `${req.status} ${req.statusText || ''}` : req.failed ? `Gagal: ${req.errorText}` : 'pending');
    add('Resource Type', req.resourceType || 'Other');
    add('MIME Type', req.mimeType || '—');
    add('Protocol', req.protocol || '—');
    add('Remote Address', req.remoteAddress || '—');
    add('From Cache', req.fromCache ? 'Ya' : 'Tidak');
    if (req.redirects.length) add('Redirects', req.redirects.map((r) => `${r.status} ${r.url}`).join('\n'));
    const responseHeaders = h('table', { class: 'kv-table' });
    headerRows(req.responseHeaders, responseHeaders);
    if (req.extraResponseHeaders?.length) headerRows(req.extraResponseHeaders, responseHeaders);
    const requestHeaders = h('table', { class: 'kv-table' });
    headerRows(req.requestHeaders, requestHeaders);
    if (req.extraRequestHeaders?.length) headerRows(req.extraRequestHeaders, requestHeaders);

    detailBody.append(
      h('div', { class: 'detail-section' }, h('div', { class: 'detail-title', text: 'General' }), general),
      h('div', { class: 'detail-section' }, h('div', { class: 'detail-title', text: `Response Headers (${countRows(responseHeaders)})` }), countRows(responseHeaders) ? responseHeaders : h('div', { class: 'kv-empty', text: '(tidak ada)' })),
      h('div', { class: 'detail-section' }, h('div', { class: 'detail-title', text: `Request Headers (${countRows(requestHeaders)})` }), countRows(requestHeaders) ? requestHeaders : h('div', { class: 'kv-empty', text: '(tidak ada)' }))
    );
  }

  function countRows(table) {
    return table.querySelectorAll('tr').length;
  }

  function renderPayload(req) {
    const query = parseQuery(req.url);
    if (query.length) {
      const table = h('table', { class: 'kv-table' });
      for (const [name, value] of query) table.append(h('tr', h('td', { text: name }), h('td', { text: value })));
      detailBody.append(h('div', { class: 'detail-section' }, h('div', { class: 'detail-title', text: 'Query String Parameters' }), table));
    }
    const post = req.postData || '';
    if (!post) {
      if (!query.length) detailBody.append(h('div', { class: 'kv-empty', text: 'Request ini tidak memiliki payload.' }));
      return;
    }
    const contentType = String(findHeader(req.requestHeaders, 'content-type') || '');
    const section = h('div', { class: 'detail-section' }, h('div', { class: 'detail-title', text: 'Request Payload' }));
    if (contentType.includes('application/x-www-form-urlencoded')) {
      const table = h('table', { class: 'kv-table' });
      for (const [name, value] of new URLSearchParams(post)) table.append(h('tr', h('td', { text: name }), h('td', { text: value })));
      section.append(table);
    } else {
      const pretty = contentType.includes('json') ? prettyJson(post) : post;
      section.append(h('pre', { class: 'body-preview', text: pretty }));
      section.append(h('div', { class: 'row mt' }, button('Copy payload', {
        icon: 'copy', className: 'btn-small',
        onClick: () => copyText(post)
      })));
    }
    detailBody.append(section);
  }

  function findHeader(headers, name) {
    if (!headers) return null;
    if (Array.isArray(headers)) return headers.find((hdr) => hdr.name?.toLowerCase() === name.toLowerCase())?.value;
    const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
    return key ? headers[key] : null;
  }

  function parseQuery(url) {
    try {
      return [...new URL(url).searchParams.entries()];
    } catch { return []; }
  }

  function timingValues(req) {
    const t = req.timing;
    const v = (start, end) => start >= 0 && end >= start ? end - start : -1;
    const values = {
      blocked: -1,
      dns: t ? v(t.dnsStart, t.dnsEnd) : -1,
      connect: t ? v(t.connectStart, t.connectEnd) : -1,
      ssl: t ? v(t.sslStart, t.sslEnd) : -1,
      send: t ? v(t.sendStart, t.sendEnd) : -1,
      wait: t ? v(t.sendEnd, t.receiveHeadersStart) : -1,
      receive: t ? v(t.receiveHeadersStart, t.receiveHeadersEnd) : -1,
      total: duration(req)
    };
    if (values.blocked < 0) {
      const known = ['dns', 'connect', 'send', 'wait', 'receive'].reduce((sum, key) => sum + Math.max(0, values[key]), 0);
      values.blocked = Math.max(0, values.total - known);
    }
    return values;
  }

  function renderTiming(req) {
    const values = timingValues(req);
    const table = h('table', { class: 'kv-table' });
    for (const key of ['blocked', 'dns', 'connect', 'ssl', 'send', 'wait', 'receive', 'total']) {
      table.append(h('tr', h('td', { text: key === 'total' ? 'Total' : key.charAt(0).toUpperCase() + key.slice(1) }), h('td', { text: values[key] < 0 ? '—' : formatMs(values[key]) })));
    }
    const bar = h('div', { class: 'timing-bar' });
    const colors = { blocked: 'var(--muted-2)', dns: 'var(--purple)', connect: 'var(--orange)', ssl: 'var(--yellow)', send: 'var(--cyan)', wait: 'var(--green)', receive: 'var(--accent)' };
    const total = Math.max(1, values.total);
    let offset = 0;
    const legend = h('div', { class: 'timing-legend' });
    for (const key of ['blocked', 'dns', 'connect', 'ssl', 'send', 'wait', 'receive']) {
      const value = Math.max(0, values[key]);
      if (!value) continue;
      const pct = (value / total) * 100;
      bar.append(h('span', { class: 'timing-seg', style: { left: `${offset}%`, width: `${pct}%`, background: colors[key] }, title: `${key}: ${formatMs(value)}` }));
      legend.append(h('span', { style: { color: colors[key] }, text: `${key} ${formatMs(value)}` }));
      offset += pct;
    }
    detailBody.append(
      h('div', { class: 'detail-section' }, h('div', { class: 'detail-title', text: 'Timing' }), bar, legend),
      h('div', { class: 'detail-section' }, table)
    );
  }

  async function getBody(req) {
    if (req._body !== undefined) return req._body;
    if (!cdp) return { error: 'Tidak terhubung.' };
    try {
      const res = await cdp.send('Network.getResponseBody', { requestId: req.id }, { timeout: 30000 });
      req._body = res;
    } catch (error) {
      req._body = { error: error.message };
    }
    return req._body;
  }

  function isImageMime(mime) {
    return /^image\//i.test(mime || '');
  }

  function renderBodyTab(req, body, tab) {
    if (!body || body.error) {
      detailBody.append(h('div', { class: 'alert alert-warn' },
        h('span', { class: 'icon-wrap', html: iconSvg('info', 15) }),
        h('div', { text: `Body tidak tersedia: ${body?.error || 'kosong'}. Browser mungkin sudah membuang body dari cache.` })
      ));
      return;
    }
    const mime = req.mimeType || '';
    const isBase64 = body.base64Encoded;
    if (isBase64 && isImageMime(mime)) {
      const dataUrl = `data:${mime};base64,${body.body}`;
      const section = h('div', { class: 'detail-section' }, h('div', { class: 'detail-title', text: `Image Preview (${mime})` }),
        h('img', { class: 'body-image', src: dataUrl, alt: req.url })
      );
      detailBody.append(section);
      if (tab === 'response') {
        detailBody.append(h('div', { class: 'detail-section' }, h('div', { class: 'detail-title', text: 'Base64 Data' }),
          h('pre', { class: 'body-preview', text: `${body.body.slice(0, 50000)}${body.body.length > 50000 ? '\n… (dipotong)' : ''}` })
        ));
      }
      return;
    }
    let text = body.body || '';
    if (isBase64) {
      try {
        const binary = atob(text);
        const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
        text = new TextDecoder().decode(bytes);
      } catch {
        text = '[data biner — tidak dapat ditampilkan sebagai teks]';
      }
    }
    if (text.length > MAX_BODY_DISPLAY) text = `${text.slice(0, MAX_BODY_DISPLAY)}\n\n… (${text.length - MAX_BODY_DISPLAY} karakter dipotong)`;
    const isJson = /json/i.test(mime) || /^\s*[\[{]/.test(text);
    const pretty = tab === 'preview' && isJson ? prettyJson(text) : text;
    const section = h('div', { class: 'detail-section' },
      h('div', { class: 'detail-title', text: `${tab === 'preview' ? 'Preview' : 'Response'} (${mime || 'unknown'} · ${formatBytes(text.length)})` }),
      h('pre', { class: 'body-preview', text: pretty })
    );
    const actions = h('div', { class: 'row mt' },
      button('Copy', { icon: 'copy', className: 'btn-small', onClick: () => copyText(text) }),
      button('Download', {
        icon: 'download', className: 'btn-small',
        onClick: () => downloadText(`response-${Date.now()}.txt`, text, mime || 'text/plain')
      })
    );
    section.append(actions);
    detailBody.append(section);
  }

  /* -------------------------------------------------------------- */
  /* HAR                                                            */
  /* -------------------------------------------------------------- */

  function exportHar() {
    const entries = order.map((key) => requests.get(key)).filter(Boolean);
    if (!entries.length) { toast('Belum ada request untuk diexport.', 'warn'); return; }
    const pages = [];
    const harEntries = entries.map((req) => {
      const started = new Date((req.wallTime || req.startTime) * 1000).toISOString();
      const timings = timingValues(req);
      const requestHeaders = headersToHar(req.requestHeaders);
      const responseHeaders = headersToHar(req.responseHeaders);
      return {
        startedDateTime: started,
        time: Math.max(0, duration(req)),
        request: {
          method: req.method,
          url: req.url,
          httpVersion: req.protocol || 'HTTP/1.1',
          cookies: [],
          headers: requestHeaders,
          queryString: parseQuery(req.url).map(([name, value]) => ({ name, value })),
          postData: req.postData ? { mimeType: findHeader(req.requestHeaders, 'content-type') || 'application/octet-stream', text: req.postData } : undefined,
          headersSize: -1,
          bodySize: req.postData?.length || 0
        },
        response: {
          status: req.status || 0,
          statusText: req.statusText || '',
          httpVersion: req.protocol || 'HTTP/1.1',
          cookies: [],
          headers: responseHeaders,
          content: {
            size: req.encodedDataLength || 0,
            mimeType: req.mimeType || '',
            compression: undefined
          },
          redirectURL: req.redirects?.[0]?.url || '',
          headersSize: -1,
          bodySize: req.encodedDataLength || 0
        },
        cache: {},
        timings: {
          blocked: timings.blocked,
          dns: timings.dns,
          connect: timings.connect,
          send: timings.send,
          wait: timings.wait,
          receive: timings.receive,
          ssl: timings.ssl
        },
        serverIPAddress: req.remoteAddress?.replace(/:\d+$/, '') || '',
        connection: req.remoteAddress || ''
      };
    });
    if (entries.length) {
      pages.push({
        startedDateTime: new Date((entries[0].wallTime || entries[0].startTime) * 1000).toISOString(),
        title: target?.title || target?.url || 'Inspected page',
        pageTimings: {}
      });
    }
    const har = {
      log: {
        version: '1.2',
        creator: { name: 'Inspectrum', version: '1.0.0' },
        pages,
        entries: harEntries
      }
    };
    downloadText(`inspectrum-${Date.now()}.har`, JSON.stringify(har, null, 2), 'application/json');
    toast(`HAR diexport (${harEntries.length} request)`, 'success');
  }

  function headersToHar(headers) {
    if (!headers) return [];
    if (Array.isArray(headers)) return headers.map((item) => ({ name: item.name, value: item.value }));
    return Object.entries(headers).map(([name, value]) => ({ name, value: Array.isArray(value) ? value.join(', ') : String(value) }));
  }

  /* -------------------------------------------------------------- */
  /* Actions                                                        */
  /* -------------------------------------------------------------- */

  function clearAll() {
    requests = new Map();
    order = [];
    selectedKey = null;
    detailEl.classList.add('hidden');
    tbody.replaceChildren();
    summary.textContent = '0 permintaan';
  }

  function onActivate() {
    if (!cdp) return;
    cdp.send('Network.enable', { maxTotalBufferSize: 100 * 1024 * 1024, maxResourceBufferSize: 20 * 1024 * 1024 }).catch(() => {});
    applyThrottle();
    cdp.send('Network.setCacheDisabled', { cacheDisabled }).catch(() => {});
    renderTable();
  }

  return {
    id: 'network',
    title: 'Network',
    icon: 'network',
    el: panel,
    onConnect,
    onDisconnect,
    onActivate,
    onDeactivate: () => {},
    cancel: () => {
      if (!detailEl.classList.contains('hidden')) { closeDetail(); return true; }
      return false;
    },
    get requestCount() { return requests.size; }
  };
}
