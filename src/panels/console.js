/* Panel Console: log runtime, evaluasi ekspresi, inspeksi objek. */

import {
  h, clear, iconButton, button, badge, toast, copyText, debounce, formatTime,
  truncate, safeStringify
} from '../dom.js';
import { iconSvg } from '../icons.js';
import { getSettings, settingsBus } from '../settings.js';

const MAX_ENTRIES = 1500;

export function createConsolePanel(ctx) {
  let cdp = null;
  let contexts = new Map();
  let selectedContext = null;
  let groupDepth = 0;
  let preserve = false;
  let showTimestamps = getSettings().consoleTimestamps !== false;
  let filterText = '';
  let history = [];
  let historyIndex = -1;
  let offs = [];
  let entryCount = 0;
  let disposed = false;

  const output = h('div', { class: 'console-output', tabindex: 0 });
  const prompt = h('textarea', {
    class: 'console-input',
    rows: 1,
    spellcheck: false,
    placeholder: 'Ketik ekspresi JavaScript…  ($0 = elemen terpilih, Enter untuk jalankan)'
  });
  const filterInput = h('input', { class: 'input input-small', type: 'search', placeholder: 'Filter log…', style: { maxWidth: '220px' } });
  const contextSelect = h('select', { class: 'select select-small console-context', title: 'Execution context' });
  const timestampToggle = h('input', { type: 'checkbox', checked: showTimestamps });
  const preserveToggle = h('input', { type: 'checkbox', checked: preserve });

  const toolbar = h('div', { class: 'toolbar' },
    iconButton('trash', { title: 'Bersihkan console', onClick: clearConsole }),
    iconButton('copy', { title: 'Copy semua log', onClick: copyAll }),
    h('span', { class: 'sep' }),
    filterInput,
    contextSelect,
    h('span', { class: 'spacer' }),
    h('label', { class: 'checkbox' }, timestampToggle, h('span', { text: 'Waktu' })),
    h('label', { class: 'checkbox' }, preserveToggle, h('span', { text: 'Preserve log' })),
    badge('Runtime', 'accent')
  );

  const panel = h('section', { class: 'panel', id: 'panel-console', dataset: { panel: 'console' } },
    toolbar,
    h('div', { class: 'console-layout' },
      output,
      h('div', { class: 'console-input-row' },
        h('span', { class: 'console-prompt-caret', text: '›' }),
        prompt
      ),
      h('div', { class: 'console-hint' },
        h('span', { text: 'Enter jalankan · Shift+Enter baris baru · ↑/↓ riwayat' }),
        h('span', { class: 'spacer' }),
        h('span', { text: '$0 elemen terpilih' })
      )
    )
  );

  filterInput.addEventListener('input', debounce(() => {
    filterText = filterInput.value.toLowerCase();
    applyFilter();
  }, 100));

  timestampToggle.addEventListener('change', () => {
    showTimestamps = timestampToggle.checked;
    for (const entry of output.querySelectorAll('.console-time')) entry.classList.toggle('hidden', !showTimestamps);
  });

  preserveToggle.addEventListener('change', () => {
    preserve = preserveToggle.checked;
  });

  contextSelect.addEventListener('change', () => {
    selectedContext = contextSelect.value ? Number(contextSelect.value) : null;
  });

  settingsBus.on('changed', (patch) => {
    if (patch.consoleTimestamps !== undefined) {
      showTimestamps = patch.consoleTimestamps !== false;
      timestampToggle.checked = showTimestamps;
      for (const entry of output.querySelectorAll('.console-time')) entry.classList.toggle('hidden', !showTimestamps);
    }
  });

  /* -------------------------------------------------------------- */
  /* Lifecycle                                                      */
  /* -------------------------------------------------------------- */

  function onConnect(session, target) {
    cleanup();
    cdp = session;
    contexts = new Map();
    selectedContext = null;
    groupDepth = 0;
    clear(output);
    entryCount = 0;
    contextSelect.replaceChildren(h('option', { value: '', text: 'Konteks utama' }));
    preserveToggle.checked = preserve;

    offs = [
      cdp.on('Runtime.consoleAPICalled', onConsoleApi),
      cdp.on('Runtime.exceptionThrown', onException),
      cdp.on('Log.entryAdded', onLogEntry),
      cdp.on('Runtime.executionContextCreated', onContextCreated),
      cdp.on('Runtime.executionContextDestroyed', onContextDestroyed),
      cdp.on('Runtime.executionContextsCleared', onContextsCleared),
      cdp.on('Page.frameNavigated', (evt) => {
        if (!evt.frame?.parentId && !preserve) {
          clear(output);
          entryCount = 0;
          groupDepth = 0;
        }
      })
    ];

    Promise.all([
      cdp.send('Runtime.enable').catch((error) => toast(`Runtime: ${error.message}`, 'error')),
      cdp.send('Log.enable').catch(() => {})
    ]).catch(() => {});
  }

  function cleanup() {
    for (const off of offs) { try { off(); } catch { /* abaikan */ } }
    offs = [];
  }

  function onDisconnect() {
    cleanup();
    cdp = null;
    contexts.clear();
    clear(output);
    entryCount = 0;
    groupDepth = 0;
  }

  /* -------------------------------------------------------------- */
  /* Contexts                                                       */
  /* -------------------------------------------------------------- */

  function onContextCreated({ context }) {
    if (!context) return;
    contexts.set(context.id, context);
    renderContexts();
  }

  function onContextDestroyed({ executionContextId }) {
    contexts.delete(executionContextId);
    if (selectedContext === executionContextId) selectedContext = null;
    renderContexts();
  }

  function onContextsCleared() {
    contexts.clear();
    selectedContext = null;
    renderContexts();
  }

  function renderContexts() {
    const options = [h('option', { value: '', text: 'Konteks utama (otomatis)' })];
    const sorted = [...contexts.values()].sort((a, b) => (a.auxData?.isDefault ? -1 : 0) - (b.auxData?.isDefault ? -1 : 0));
    for (const context of sorted) {
      const origin = context.origin || '';
      const name = context.name ? `${context.name} — ${origin}` : origin || `Context ${context.id}`;
      options.push(h('option', {
        value: String(context.id),
        text: context.auxData?.isDefault ? `★ ${name}` : name
      }));
    }
    contextSelect.replaceChildren(...options);
    if (selectedContext != null && contexts.has(selectedContext)) contextSelect.value = String(selectedContext);
    else contextSelect.value = '';
  }

  /* -------------------------------------------------------------- */
  /* Entries                                                        */
  /* -------------------------------------------------------------- */

  function onConsoleApi(evt) {
    const { type, args = [], timestamp, executionContextId, stackTrace } = evt;
    if (type === 'clear') { clear(output); entryCount = 0; groupDepth = 0; return; }
    if (type === 'startGroup' || type === 'startGroupCollapsed' || type === 'group' || type === 'groupCollapsed') {
      appendEntry({ type: 'log', args, timestamp, level: 'group', indent: groupDepth, marker: '▾' });
      groupDepth += 1;
      return;
    }
    if (type === 'endGroup' || type === 'groupEnd') {
      groupDepth = Math.max(0, groupDepth - 1);
      return;
    }
    const level = type === 'error' || type === 'assert' ? 'error'
      : type === 'warning' ? 'warning'
        : type === 'info' ? 'info'
          : type === 'debug' ? 'debug' : 'log';
    appendEntry({ type: level, args, timestamp, indent: groupDepth, stack: stackTrace, contextId: executionContextId });
  }

  function onException({ exceptionDetails }) {
    if (!exceptionDetails) return;
    const desc = exceptionDetails.exception?.description || exceptionDetails.text || 'Uncaught exception';
    appendEntry({
      type: 'error',
      args: [{ type: 'string', value: desc }],
      timestamp: Date.now() / 1000,
      indent: groupDepth,
      stack: exceptionDetails.stackTrace,
      source: exceptionDetails.url ? `${exceptionDetails.url}:${(exceptionDetails.lineNumber ?? 0) + 1}` : ''
    });
  }

  function onLogEntry({ entry }) {
    if (!entry) return;
    const level = entry.level === 'error' ? 'error' : entry.level === 'warning' ? 'warning' : entry.level === 'info' ? 'info' : 'log';
    appendEntry({
      type: level,
      args: [{ type: 'string', value: entry.text || '' }],
      timestamp: entry.timestamp ? entry.timestamp / 1000 : Date.now() / 1000,
      source: entry.url ? `${entry.url}:${(entry.lineNumber ?? 0) + 1}` : entry.source || '',
      indent: groupDepth
    });
  }

  function appendEntry({ type = 'log', args = [], timestamp = Date.now() / 1000, indent = 0, stack = null, source = '', marker = '', contextId = null }) {
    const atBottom = output.scrollHeight - output.scrollTop - output.clientHeight < 90;
    const entry = h('div', { class: `console-entry ${type}`, dataset: { level: type } });
    const time = h('div', { class: 'console-gutter' },
      h('span', { class: `console-time${showTimestamps ? '' : ' hidden'}`, text: formatTime(timestamp * 1000, true) }),
      h('span', { class: 'console-type', text: typeLabel(type) })
    );
    const content = h('div', { class: 'console-content' });
    const line = h('div', { class: 'console-line', style: { paddingLeft: `${indent * 14}px` } });
    if (marker) line.append(h('span', { class: 'console-arrow', text: marker }));
    if (type === 'command') {
      line.append(h('span', { class: 'console-arrow', text: '›' }));
      line.append(h('span', { class: 'mono', text: args[0]?.value ?? '' }));
    } else {
      for (const arg of args) {
        line.append(renderRemote(arg));
      }
    }
    content.append(line);
    if (stack?.callFrames?.length) {
      const stackEl = h('div', { class: 'console-stack' });
      const frames = stack.callFrames.slice(0, 6);
      for (const frame of frames) {
        const loc = `${frame.url || '(anonymous)'}:${(frame.lineNumber ?? 0) + 1}:${(frame.columnNumber ?? 0) + 1}`;
        stackEl.append(h('div', {
          class: 'truncate',
          text: `  at ${frame.functionName || '(anonymous)'} (${loc})`,
          title: loc
        }));
      }
      if (stack.callFrames.length > frames.length) {
        stackEl.append(h('div', { class: 'muted', text: `  … ${stack.callFrames.length - frames.length} frame lainnya` }));
      }
      content.append(stackEl);
    }
    if (source) {
      content.append(h('div', { class: 'console-source', text: `  ${shortSource(source)}`, title: source }));
    }
    entry.append(time, content);
    const copyBtn = h('div', { class: 'console-copy' }, iconButton('copy', {
      title: 'Copy entri ini',
      size: 13,
      onClick: () => copyText(entryText(entry))
    }));
    entry.append(copyBtn);
    entry._text = entryText(args, type);
    output.append(entry);
    entryCount++;
    if (entryCount > MAX_ENTRIES) {
      output.firstElementChild?.remove();
      entryCount--;
    }
    if (filterText) applyFilter();
    if (atBottom) output.scrollTop = output.scrollHeight;
    return entry;
  }

  function typeLabel(type) {
    switch (type) {
      case 'warning': return 'warn';
      case 'error': return 'error';
      case 'info': return 'info';
      case 'debug': return 'debug';
      case 'command': return 'in';
      default: return 'log';
    }
  }

  function shortSource(source) {
    try {
      const url = new URL(source);
      return `${url.pathname.split('/').pop() || url.host}:${url.hash || ''}`;
    } catch { return truncate(source, 90); }
  }

  function entryText(entryOrArgs, type) {
    if (entryOrArgs instanceof Element) return entryOrArgs.textContent || '';
    return (entryOrArgs || []).map(remoteText).join(' ');
  }

  function remoteText(obj) {
    if (!obj) return '';
    if (obj.type === 'string') return obj.value;
    if ('value' in obj) return String(obj.value);
    if (obj.unserializableValue) return obj.unserializableValue;
    if (obj.type === 'object' && obj.subtype === 'null') return 'null';
    if (obj.type === 'undefined') return 'undefined';
    return obj.description || obj.type || '';
  }

  /* -------------------------------------------------------------- */
  /* Remote object renderer                                        */
  /* -------------------------------------------------------------- */

  function renderRemote(obj, depth = 0) {
    if (!obj) return h('span', { class: 'ro-undefined', text: 'undefined' });
    const wrap = h('span', { class: 'remote-obj' });
    if (obj.type === 'string') {
      wrap.append(h('span', { class: 'ro-string', text: `"${obj.value ?? ''}"` }));
      return wrap;
    }
    if (obj.type === 'number') {
      wrap.append(h('span', { class: 'ro-number', text: obj.unserializableValue || String(obj.value) }));
      return wrap;
    }
    if (obj.type === 'boolean') {
      wrap.append(h('span', { class: 'ro-boolean', text: String(obj.value) }));
      return wrap;
    }
    if (obj.type === 'undefined') {
      wrap.append(h('span', { class: 'ro-undefined', text: 'undefined' }));
      return wrap;
    }
    if (obj.type === 'symbol') {
      wrap.append(h('span', { class: 'ro-null', text: obj.description || 'Symbol()' }));
      return wrap;
    }
    if (obj.type === 'bigint') {
      wrap.append(h('span', { class: 'ro-number', text: obj.unserializableValue || obj.description || '' }));
      return wrap;
    }
    if (obj.type === 'function') {
      wrap.append(h('span', { class: 'ro-function', text: obj.description || 'ƒ' }));
      return wrap;
    }
    if (obj.type === 'object' && obj.subtype === 'null') {
      wrap.append(h('span', { class: 'ro-null', text: 'null' }));
      return wrap;
    }
    if (obj.type === 'object' && obj.subtype === 'error') {
      wrap.append(h('span', { class: 'ro-error', text: truncate(obj.description || 'Error', 300) }));
      return wrap;
    }
    if (obj.type === 'object' && obj.subtype === 'node') {
      wrap.append(h('span', { class: 'ro-object', text: obj.description || 'Node' }));
      return wrap;
    }

    const preview = obj.preview;
    const description = obj.description || (obj.type === 'object' ? 'Object' : obj.type);
    if (!preview) {
      wrap.append(h('span', { class: 'ro-object', text: description }));
      if (obj.objectId) wrap.append(expandToggle(obj, depth));
      return wrap;
    }

    const isArray = preview.subtype === 'array' || preview.subtype === 'typedarray' || /^Array/.test(description);
    const open = isArray ? '[' : '{';
    const close = isArray ? ']' : '}';
    wrap.append(h('span', { class: 'ro-object', text: `${isArray ? '' : `${description} `}${open} ` }));
    const props = preview.properties || [];
    props.forEach((prop, index) => {
      if (index) wrap.append(h('span', { class: 'ro-preview', text: ', ' }));
      if (!isArray) {
        wrap.append(h('span', { class: 'ro-key', text: prop.name }));
        wrap.append(h('span', { class: 'ro-preview', text: ': ' }));
      }
      wrap.append(renderPreviewValue(prop));
    });
    if (preview.overflow || (obj.objectId && preview.properties?.length === 0)) {
      wrap.append(h('span', { class: 'ro-preview', text: props.length ? ', …' : '…' }));
    }
    wrap.append(h('span', { class: 'ro-object', text: ` ${close}` }));
    if (obj.objectId) wrap.append(expandToggle(obj, depth));
    return wrap;
  }

  function renderPreviewValue(prop) {
    if (prop.valuePreview) return renderRemote({ ...prop.valuePreview, objectId: prop.valuePreview.objectId }, 0);
    if (prop.type === 'string') return h('span', { class: 'ro-string', text: `"${prop.value ?? ''}"` });
    if (prop.type === 'number') return h('span', { class: 'ro-number', text: String(prop.value) });
    if (prop.type === 'boolean') return h('span', { class: 'ro-boolean', text: String(prop.value) });
    if (prop.type === 'undefined') return h('span', { class: 'ro-undefined', text: 'undefined' });
    if (prop.type === 'object' && prop.subtype === 'null') return h('span', { class: 'ro-null', text: 'null' });
    if (prop.type === 'function') return h('span', { class: 'ro-function', text: 'ƒ' });
    return h('span', { class: 'ro-preview', text: prop.value ?? `[${prop.type}]` });
  }

  function expandToggle(obj, depth) {
    const toggle = h('span', { class: 'ro-expand', text: ' ▸', title: 'Inspeksi objek' });
    toggle.addEventListener('click', async (event) => {
      event.stopPropagation();
      toggle.textContent = toggle.textContent.includes('▸') ? ' ▾' : ' ▸';
      const existing = toggle.parentElement.querySelector('.ro-children');
      if (existing) { existing.classList.toggle('hidden'); return; }
      if (!cdp) return;
      try {
        const res = await cdp.send('Runtime.getProperties', {
          objectId: obj.objectId,
          ownProperties: true,
          generatePreview: true
        });
        const wrap = h('div', { class: 'ro-children' });
        const props = (res.result || []).filter((p) => !p.name?.startsWith('[[Promise'));
        if (!props.length) wrap.append(h('span', { class: 'muted small', text: '(tidak ada properti)' }));
        for (const prop of props.slice(0, 100)) {
          const row = h('div', { class: 'ro-child' });
          row.append(h('span', { class: 'ro-key', text: prop.name }));
          row.append(h('span', { text: ':' }));
          if (prop.value) row.append(renderRemote(prop.value, depth + 1));
          else if (prop.get) row.append(h('span', { class: 'ro-preview', text: 'getter' }));
          else if (prop.wasThrown) row.append(h('span', { class: 'ro-error', text: '(threw)' }));
          wrap.append(row);
        }
        if (props.length > 100) wrap.append(h('div', { class: 'ro-more', text: `… ${props.length - 100} properti lainnya` }));
        toggle.parentElement.append(wrap);
      } catch (error) {
        toast(`Gagal membaca objek: ${error.message}`, 'error');
      }
    });
    return toggle;
  }

  /* -------------------------------------------------------------- */
  /* Evaluate                                                       */
  /* -------------------------------------------------------------- */

  async function submit() {
    if (!cdp) { toast('Pilih target terlebih dahulu.', 'warn'); return; }
    const expression = prompt.value;
    if (!expression.trim()) return;
    history.push(expression);
    historyIndex = history.length;
    prompt.value = '';
    autosize();
    appendEntry({ type: 'command', args: [{ type: 'string', value: expression }] });
    try {
      const params = {
        expression,
        objectGroup: 'console',
        includeCommandLineAPI: true,
        silent: false,
        returnByValue: false,
        generatePreview: true,
        userGesture: true,
        awaitPromise: true
      };
      if (selectedContext != null && contexts.has(selectedContext)) params.contextId = selectedContext;
      const res = await cdp.send('Runtime.evaluate', params);
      if (res.exceptionDetails) {
        const desc = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Exception';
        appendEntry({
          type: 'error',
          args: [{ type: 'string', value: desc }],
          stack: res.exceptionDetails.stackTrace,
          source: res.exceptionDetails.url ? `${res.exceptionDetails.url}:${(res.exceptionDetails.lineNumber ?? 0) + 1}` : ''
        });
        return;
      }
      const result = res.result || { type: 'undefined' };
      const entry = appendEntry({ type: 'log', args: [result] });
      entry?.classList.add('command-result');
      if (result.objectId) {
        entry?.querySelector('.console-content')?.append(h('span', {
          class: 'ro-expand',
          text: '  inspeksi',
          title: 'Muat properti objek',
          onClick: (event) => {
            const toggle = entry.querySelector('.remote-obj .ro-expand');
            if (toggle) toggle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          }
        }));
      }
    } catch (error) {
      appendEntry({ type: 'error', args: [{ type: 'string', value: `Eval gagal: ${error.message}` }] });
    }
  }

  function autosize() {
    prompt.style.height = 'auto';
    prompt.style.height = `${Math.min(160, Math.max(32, prompt.scrollHeight))}px`;
  }

  prompt.addEventListener('input', autosize);
  prompt.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit();
      return;
    }
    if (event.key === 'ArrowUp' && !prompt.value.includes('\n') && history.length) {
      event.preventDefault();
      historyIndex = Math.max(0, historyIndex - 1);
      prompt.value = history[historyIndex] || '';
      autosize();
    } else if (event.key === 'ArrowDown' && !prompt.value.includes('\n')) {
      event.preventDefault();
      historyIndex = Math.min(history.length, historyIndex + 1);
      prompt.value = history[historyIndex] || '';
      autosize();
    } else if (event.key === 'l' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      clearConsole();
    }
  });

  function clearConsole() {
    clear(output);
    entryCount = 0;
    groupDepth = 0;
  }

  function copyAll() {
    copyText(entryText([...output.querySelectorAll('.console-entry')].map((el) => ({ value: el._text }))));
  }

  function applyFilter() {
    for (const entry of output.querySelectorAll('.console-entry')) {
      const text = (entry._text || entry.textContent || '').toLowerCase();
      entry.classList.toggle('hidden', Boolean(filterText) && !text.includes(filterText));
    }
  }

  function onActivate() {
    if (cdp) cdp.send('Runtime.enable').catch(() => {});
  }

  return {
    id: 'console',
    title: 'Console',
    icon: 'console',
    el: panel,
    onConnect,
    onDisconnect,
    onActivate,
    onDeactivate: () => {},
    cancel: () => false
  };
}
