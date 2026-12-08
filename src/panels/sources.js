/* Panel Sources: daftar script, breakpoint, call stack, scope, eval on frame. */

import {
  h, clear, iconButton, button, badge, toast, copyText, debounce, truncate,
  formatNumber, promptDialog
} from '../dom.js';
import { iconSvg } from '../icons.js';

const MAX_RENDER_LINES = 20000;
const MAX_SOURCE_SIZE = 12 * 1024 * 1024;

export function createSourcesPanel(ctx) {
  let cdp = null;
  let target = null;
  let scripts = new Map();
  let selectedScriptId = null;
  let codeMeta = null; // { scriptId, source, lines }
  let scriptFilter = '';
  let debuggerEnabled = false;
  let enabling = false;
  let paused = false;
  let pauseReason = '';
  let callFrames = [];
  let selectedFrame = 0;
  let scopesToken = 0;
  let breakpoints = new Map(); // breakpointId -> { key, url, lineNumber, scriptId, condition }
  let bpByKey = new Map(); // key -> breakpointId
  let pauseOnExceptions = 'none';
  let offs = [];
  let currentLine = null; // {scriptId, lineNumber}
  let evalBusy = false;

  const scriptList = h('div', { class: 'script-list' });
  const scriptFilterInput = h('input', { class: 'input input-small script-filter', type: 'search', placeholder: 'Filter script…' });
  const codeFile = h('span', { class: 'code-file', text: 'Belum ada script' });
  const codeScroll = h('div', { class: 'code-scroll' });
  const codeLines = h('div', { class: 'code-lines' });
  const codeHead = h('div', { class: 'code-head' },
    iconEl('sources', 14),
    codeFile,
    h('span', { class: 'spacer' }),
    iconButton('copy', { title: 'Copy source', size: 14, onClick: () => codeMeta && copyText(codeMeta.source) }),
    iconButton('external', { title: 'Buka URL script', size: 14, onClick: openScriptUrl })
  );
  codeScroll.append(codeLines);

  const pausedNote = h('div', { class: 'paused-note hidden' });
  const stackBody = h('div', { class: 'debug-body' });
  const scopesBody = h('div', { class: 'debug-body' });
  const breakpointsBody = h('div', { class: 'debug-body' });
  const evalInput = h('input', { class: 'input input-small mono', type: 'text', placeholder: 'Eval di call frame…', disabled: true });
  const evalOutput = h('div', { class: 'muted small', style: { padding: '0 8px 7px', fontFamily: 'var(--mono)', whiteSpace: 'pre-wrap' } });
  const resumeBtn = iconButton('play', { title: 'Lanjutkan (F8)', disabled: true });
  const pauseBtn = iconButton('pause', { title: 'Jeda eksekusi', disabled: false });
  const stepOverBtn = iconButton('stepOver', { title: 'Step over (F10)', disabled: true });
  const stepIntoBtn = iconButton('stepInto', { title: 'Step into (F11)', disabled: true });
  const stepOutBtn = iconButton('stepOut', { title: 'Step out (Shift+F11)', disabled: true });
  const pauseOnExceptionsSelect = h('select', { class: 'select select-small', title: 'Jeda saat exception' },
    h('option', { value: 'none', text: 'Jangan jeda saat exception' }),
    h('option', { value: 'uncaught', text: 'Jeda di exception uncaught' }),
    h('option', { value: 'all', text: 'Jeda di semua exception' })
  );

  const panel = h('section', { class: 'panel', id: 'panel-sources', dataset: { panel: 'sources' } },
    h('div', { class: 'toolbar' },
      resumeBtn,
      pauseBtn,
      h('span', { class: 'sep' }),
      stepOverBtn,
      stepIntoBtn,
      stepOutBtn,
      h('span', { class: 'sep' }),
      pauseOnExceptionsSelect,
      h('span', { class: 'spacer' }),
      badge('Debugger', 'accent')
    ),
    h('div', { class: 'sources-layout' },
      h('aside', { class: 'scripts-pane' },
        scriptFilterInput,
        scriptList
      ),
      h('div', { class: 'code-pane' },
        pausedNote,
        codeHead,
        codeScroll
      ),
      h('aside', { class: 'debug-pane' },
        h('div', { class: 'debug-section' },
          h('div', { class: 'debug-title' }, iconEl('layers', 12), h('span', { text: 'Call Stack' })),
          stackBody
        ),
        h('div', { class: 'debug-section' },
          h('div', { class: 'debug-title' }, iconEl('eye', 12), h('span', { text: 'Scope' })),
          h('div', { class: 'eval-frame' }, evalInput, iconButton('play', { title: 'Jalankan eval', size: 13, onClick: evaluateOnFrame })),
          evalOutput,
          scopesBody
        ),
        h('div', { class: 'debug-section' },
          h('div', { class: 'debug-title' }, iconEl('tap', 12), h('span', { text: 'Breakpoints' })),
          breakpointsBody
        )
      )
    )
  );

  function iconEl(name, size) {
    const span = h('span', { class: 'icon-wrap' });
    span.innerHTML = iconSvg(name, size);
    return span;
  }

  /* -------------------------------------------------------------- */
  /* Lifecycle                                                      */
  /* -------------------------------------------------------------- */

  function onConnect(session, newTarget) {
    cleanup();
    cdp = session;
    target = newTarget;
    scripts = new Map();
    selectedScriptId = null;
    codeMeta = null;
    debuggerEnabled = false;
    enabling = false;
    paused = false;
    callFrames = [];
    selectedFrame = 0;
    currentLine = null;
    breakpoints = new Map();
    bpByKey = new Map();
    scriptFilter = '';
    scriptFilterInput.value = '';
    clear(scriptList);
    clear(codeLines);
    codeFile.textContent = 'Belum ada script';
    pausedNote.classList.add('hidden');
    stackBody.replaceChildren(h('div', { class: 'muted small', text: 'Tidak sedang dijeda.' }));
    scopesBody.replaceChildren();
    breakpointsBody.replaceChildren(h('div', { class: 'muted small', text: 'Belum ada breakpoint.' }));
    updateButtons();
    evalInput.disabled = true;

    offs = [
      cdp.on('Debugger.scriptParsed', onScriptParsed),
      cdp.on('Debugger.scriptFailedToParse', onScriptFailed),
      cdp.on('Debugger.paused', onPaused),
      cdp.on('Debugger.resumed', onResumed),
      cdp.on('Debugger.breakpointResolved', onBreakpointResolved),
      cdp.on('Debugger.globalObjectCleared', onGlobalObjectCleared),
      cdp.on('Page.frameNavigated', (evt) => {
        if (!evt.frame?.parentId) onGlobalObjectCleared();
      })
    ];
  }

  function cleanup() {
    for (const off of offs) { try { off(); } catch { /* abaikan */ } }
    offs = [];
    if (paused) ctx.bus.emit('debugger-resumed');
  }

  function onDisconnect() {
    cleanup();
    cdp = null;
    scripts.clear();
    selectedScriptId = null;
    codeMeta = null;
    paused = false;
    callFrames = [];
    breakpoints.clear();
    bpByKey.clear();
    clear(scriptList);
    clear(codeLines);
    pausedNote.classList.add('hidden');
    stackBody.replaceChildren(h('div', { class: 'muted small', text: 'Tidak sedang dijeda.' }));
    scopesBody.replaceChildren();
    breakpointsBody.replaceChildren(h('div', { class: 'muted small', text: 'Belum ada breakpoint.' }));
    updateButtons();
  }

  async function ensureDebugger() {
    if (!cdp) { toast('Pilih target dulu.', 'warn'); return; }
    if (debuggerEnabled || enabling) return;
    enabling = true;
    try {
      await cdp.send('Debugger.enable');
      debuggerEnabled = true;
      pauseOnExceptionsSelect.value = pauseOnExceptions;
      if (pauseOnExceptions !== 'none') {
        cdp.send('Debugger.setPauseOnExceptions', { state: pauseOnExceptions }).catch(() => {});
      }
      renderScripts();
      if (!selectedScriptId) {
        const first = sortedScripts()[0];
        if (first) selectScript(first.scriptId);
      }
    } catch (error) {
      toast(`Debugger gagal diaktifkan: ${error.message}`, 'error');
    } finally {
      enabling = false;
      updateButtons();
    }
  }

  function updateButtons() {
    resumeBtn.disabled = !paused || !cdp;
    pauseBtn.disabled = paused || !cdp;
    stepOverBtn.disabled = !paused || !cdp;
    stepIntoBtn.disabled = !paused || !cdp;
    stepOutBtn.disabled = !paused || !cdp;
    evalInput.disabled = !paused || !cdp;
  }

  const scheduleScriptsRender = debounce(() => {
    renderScripts();
    updateBreakpointMarkers();
  }, 120);

  /* -------------------------------------------------------------- */
  /* Script list                                                    */
  /* -------------------------------------------------------------- */

  function onScriptParsed(script) {
    if (!script?.scriptId) return;
    scripts.set(script.scriptId, script);
    const hadNone = !selectedScriptId;
    scheduleScriptsRender();
    if (hadNone && debuggerEnabled) {
      const first = sortedScripts()[0];
      if (first) selectScript(first.scriptId);
    }
  }

  function onScriptFailed(script) {
    if (!script?.scriptId) return;
    scripts.set(script.scriptId, { ...script, failed: true });
    scheduleScriptsRender();
  }

  function onGlobalObjectCleared() {
    scripts.clear();
    selectedScriptId = null;
    codeMeta = null;
    clear(scriptList);
    clear(codeLines);
    codeFile.textContent = 'Belum ada script';
    currentLine = null;
    pausedNote.classList.add('hidden');
    // Breakpoint berdasarkan URL tetap dipertahankan; breakpoint inline tidak valid lagi.
    for (const [id, bp] of [...breakpoints]) {
      if (!bp.url) {
        bpByKey.delete(bp.key);
        breakpoints.delete(id);
      }
    }
    renderBreakpoints();
  }

  function sortedScripts() {
    return [...scripts.values()].sort((a, b) => {
      if (!a.url && b.url) return 1;
      if (a.url && !b.url) return -1;
      return (a.url || '').localeCompare(b.url || '') || (a.startLine || 0) - (b.startLine || 0);
    });
  }

  function scriptDisplayName(script) {
    if (script.failed) return '(gagal parse)';
    if (!script.url) return script.isModule ? '(module)' : '(inline script)';
    try {
      const url = new URL(script.url);
      return url.pathname.split('/').filter(Boolean).pop() || url.host;
    } catch {
      return script.url.split('/').filter(Boolean).pop() || script.url;
    }
  }

  function scriptPath(script) {
    if (!script.url) return `scriptId ${script.scriptId}`;
    try {
      const url = new URL(script.url);
      return `${url.host}${url.pathname}`;
    } catch { return script.url; }
  }

  function renderScripts() {
    clear(scriptList);
    const filter = scriptFilter.toLowerCase();
    const list = sortedScripts().filter((script) => {
      if (!filter) return true;
      return `${script.url || ''} ${scriptDisplayName(script)}`.toLowerCase().includes(filter);
    });
    if (!list.length) {
      scriptList.append(h('div', { class: 'empty small', text: debuggerEnabled ? 'Tidak ada script yang cocok.' : 'Aktifkan panel Sources untuk memuat script.' }));
      return;
    }
    for (const script of list) {
      const item = h('div', {
        class: `script-item${script.scriptId === selectedScriptId ? ' active' : ''}`,
        title: script.url || script.scriptId
      },
        h('span', { class: 'icon-wrap', html: iconSvg(script.isModule ? 'layers' : 'code', 13) }),
        h('span', { class: 'script-meta' },
          h('span', { class: 'script-name', text: scriptDisplayName(script) }),
          h('span', { class: 'script-path', text: scriptPath(script) })
        ),
        script.isModule ? badge('module', 'purple') : null
      );
      item.addEventListener('click', () => selectScript(script.scriptId));
      scriptList.append(item);
    }
  }

  function selectScript(scriptId, { lineNumber = null } = {}) {
    const script = scripts.get(scriptId);
    if (!script) return;
    selectedScriptId = scriptId;
    renderScripts();
    if (codeMeta?.scriptId === scriptId) {
      renderCode();
      if (lineNumber != null) currentLine = { scriptId, lineNumber };
      updateCurrentLine();
      return;
    }
    codeFile.textContent = truncate(script.url || `${scriptDisplayName(script)} (${script.scriptId})`, 120);
    clear(codeLines);
    codeLines.append(h('div', { class: 'code-empty', text: 'Memuat source…' }));
    cdp.send('Debugger.getScriptSource', { scriptId }).then((res) => {
      if (selectedScriptId !== scriptId) return;
      const source = res.scriptSource || '';
      if (source.length > MAX_SOURCE_SIZE) {
        toast('Source sangat besar; hanya sebagian ditampilkan.', 'warn');
      }
      codeMeta = { scriptId, source, lines: source.split(/\r?\n/) };
      if (lineNumber != null) currentLine = { scriptId, lineNumber };
      renderCode();
      updateCurrentLine();
    }).catch((error) => {
      if (selectedScriptId !== scriptId) return;
      clear(codeLines);
      codeLines.append(h('div', { class: 'code-empty', text: `Gagal memuat source: ${error.message}` }));
    });
  }

  function renderCode() {
    if (!codeMeta) return;
    clear(codeLines);
    const lines = codeMeta.lines;
    const shown = Math.min(lines.length, MAX_RENDER_LINES);
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < shown; i++) {
      const absoluteLine = (scripts.get(codeMeta.scriptId)?.startLine || 0) + i;
      const lineDiv = h('div', { class: 'code-line', dataset: { line: String(absoluteLine), index: String(i) } },
        h('span', { class: 'ln', text: String(absoluteLine + 1) }),
        h('span', { class: 'code-text', text: lines[i] === '' ? '\u200b' : lines[i] })
      );
      lineDiv.querySelector('.ln').addEventListener('click', (event) => toggleBreakpointAt(absoluteLine, event));
      fragment.append(lineDiv);
    }
    codeLines.append(fragment);
    if (lines.length > shown) {
      codeLines.append(h('div', { class: 'code-empty', text: `… ${formatNumber(lines.length - shown)} baris lainnya tidak ditampilkan.` }));
    }
    updateBreakpointMarkers();
    updateCurrentLine();
  }

  function updateBreakpointMarkers() {
    if (!codeMeta) return;
    const script = scripts.get(codeMeta.scriptId);
    for (const lineDiv of codeLines.querySelectorAll('.code-line')) {
      const line = Number(lineDiv.dataset.line);
      lineDiv.classList.toggle('has-bp', bpByKey.has(breakpointKey(script, line)));
    }
  }

  function updateCurrentLine() {
    for (const lineDiv of codeLines.querySelectorAll('.code-line.current')) lineDiv.classList.remove('current');
    if (!currentLine) return;
    if (currentLine.scriptId !== selectedScriptId) return;
    const lineDiv = codeLines.querySelector(`.code-line[data-line="${currentLine.lineNumber}"]`);
    if (lineDiv) {
      lineDiv.classList.add('current');
      lineDiv.scrollIntoView({ block: 'center' });
    }
  }

  function openScriptUrl() {
    const script = scripts.get(selectedScriptId);
    if (!script?.url) { toast('Script ini tidak memiliki URL.', 'warn'); return; }
    if (/^(https?|file):/i.test(script.url)) chrome.tabs.create({ url: script.url }).catch(() => {});
  }

  scriptFilterInput.addEventListener('input', debounce(() => {
    scriptFilter = scriptFilterInput.value.trim();
    renderScripts();
  }, 100));

  /* -------------------------------------------------------------- */
  /* Breakpoints                                                    */
  /* -------------------------------------------------------------- */

  function breakpointKey(script, line) {
    if (!script) return '';
    return script.url ? `url:${script.url}:${line}` : `script:${script.scriptId}:${line}`;
  }

  async function toggleBreakpointAt(lineNumber, event) {
    if (!cdp) return;
    const script = scripts.get(selectedScriptId);
    if (!script) return;
    const key = breakpointKey(script, lineNumber);
    const existing = bpByKey.get(key);
    if (existing) {
      await removeBreakpoint(existing);
      return;
    }
    let condition = '';
    if (event?.altKey) {
      const input = await promptDialog({
        title: 'Breakpoint kondisional',
        label: 'Ekspresi kondisi (true = berhenti)',
        placeholder: 'mis. user.id === 3',
        confirmLabel: 'Set breakpoint'
      });
      if (input === null) return;
      condition = input;
    }
    try {
      let res;
      if (script.url) {
        res = await cdp.send('Debugger.setBreakpointByUrl', {
          url: script.url,
          lineNumber,
          columnNumber: 0,
          condition: condition || ''
        });
      } else {
        res = await cdp.send('Debugger.setBreakpoint', {
          location: { scriptId: script.scriptId, lineNumber, columnNumber: 0 },
          condition: condition || ''
        });
      }
      breakpoints.set(res.breakpointId, { key, url: script.url || '', lineNumber, scriptId: script.scriptId, condition, resolved: res.locations || [] });
      bpByKey.set(key, res.breakpointId);
      updateBreakpointMarkers();
      renderBreakpoints();
      toast(`Breakpoint dipasang di baris ${lineNumber + 1}`, 'success', 1400);
    } catch (error) {
      toast(`Gagal memasang breakpoint: ${error.message}`, 'error');
    }
  }

  async function removeBreakpoint(id) {
    const bp = breakpoints.get(id);
    try {
      await cdp.send('Debugger.removeBreakpoint', { breakpointId: id });
    } catch { /* mungkin sudah hilang */ }
    breakpoints.delete(id);
    if (bp) bpByKey.delete(bp.key);
    updateBreakpointMarkers();
    renderBreakpoints();
  }

  function renderBreakpoints() {
    clear(breakpointsBody);
    if (!breakpoints.size) {
      breakpointsBody.append(h('div', { class: 'muted small', text: 'Klik nomor baris untuk menambah breakpoint. Alt+klik untuk kondisi.' }));
      return;
    }
    for (const [id, bp] of breakpoints) {
      const labelName = bp.url ? (bp.url.split('/').pop() || bp.url.split('/').slice(-2, -1)[0] || bp.url) : 'script';
      const item = h('div', { class: 'bp-item', title: bp.url || bp.scriptId },
        h('span', { class: 'icon-wrap', html: iconSvg('tap', 11) }),
        h('span', { class: 'bp-url', text: `${labelName}:${bp.lineNumber + 1}${bp.condition ? ` if (${bp.condition})` : ''}` }),
        iconButton('trash', { title: 'Hapus breakpoint', size: 12, onClick: () => removeBreakpoint(id) })
      );
      item.addEventListener('click', (event) => {
        if (event.target.closest('.icon-btn')) return;
        for (const script of scripts.values()) {
          if ((bp.url && script.url === bp.url) || (!bp.url && script.scriptId === bp.scriptId)) {
            selectScript(script.scriptId);
            currentLine = { scriptId: script.scriptId, lineNumber: bp.lineNumber };
            updateCurrentLine();
            break;
          }
        }
      });
      breakpointsBody.append(item);
    }
  }

  function onBreakpointResolved({ breakpointId, location }) {
    const bp = breakpoints.get(breakpointId);
    if (bp && location) {
      bp.resolved = bp.resolved || [];
      bp.resolved.push(location);
    }
  }

  /* -------------------------------------------------------------- */
  /* Paused / stack / scopes                                        */
  /* -------------------------------------------------------------- */

  function onPaused(evt) {
    paused = true;
    pauseReason = evt.reason || 'other';
    callFrames = evt.callFrames || [];
    selectedFrame = 0;
    updateButtons();
    pausedNote.classList.remove('hidden');
    pausedNote.textContent = `Dijeda: ${reasonLabel(pauseReason)}${evt.data ? ` — ${String(evt.data.description || evt.data.value || '')}` : ''}`;
    ctx.bus.emit('debugger-paused', { reason: pauseReason, data: evt.data, callFrames });
    renderCallStack();
    renderScopes();
    if (callFrames[0]) showFrameLocation(callFrames[0]);
  }

  function onResumed() {
    paused = false;
    callFrames = [];
    selectedFrame = 0;
    currentLine = null;
    updateButtons();
    pausedNote.classList.add('hidden');
    stackBody.replaceChildren(h('div', { class: 'muted small', text: 'Tidak sedang dijeda.' }));
    scopesBody.replaceChildren();
    evalOutput.textContent = '';
    updateCurrentLine();
    ctx.bus.emit('debugger-resumed');
  }

  function reasonLabel(reason) {
    const labels = {
      ambiguous: 'breakpoint ambigu',
      assert: 'assertion',
      CSPViolation: 'CSP violation',
      debugCommand: 'perintah debug',
      DOM: 'DOM breakpoint',
      EventListener: 'event listener breakpoint',
      exception: 'exception',
      instrumentation: 'instrumentasi',
      OOM: 'out of memory',
      other: 'breakpoint',
      promiseRejection: 'promise rejection',
      XHR: 'XHR breakpoint',
      step: 'step'
    };
    return labels[reason] || reason;
  }

  function renderCallStack() {
    clear(stackBody);
    if (!callFrames.length) {
      stackBody.append(h('div', { class: 'muted small', text: 'Tidak sedang dijeda.' }));
      return;
    }
    callFrames.forEach((frame, index) => {
      const loc = frame.location || {};
      const item = h('div', {
        class: `frame-item${index === selectedFrame ? ' active' : ''}`,
        title: `${frame.url || ''}:${(loc.lineNumber ?? 0) + 1}`
      },
        h('div', { class: 'frame-fn', text: frame.functionName || '(anonymous)' }),
        h('div', { class: 'frame-loc', text: `${frame.url ? frame.url.split('/').pop() : 'script'}:${(loc.lineNumber ?? 0) + 1}:${(loc.columnNumber ?? 0) + 1}` })
      );
      item.addEventListener('click', () => {
        selectedFrame = index;
        renderCallStack();
        renderScopes();
        showFrameLocation(frame);
      });
      stackBody.append(item);
    });
  }

  function showFrameLocation(frame) {
    const loc = frame.location;
    if (!loc) return;
    const scriptId = loc.scriptId;
    if (!scripts.has(scriptId)) return;
    if (selectedScriptId !== scriptId) {
      selectScript(scriptId, { lineNumber: loc.lineNumber });
    } else {
      currentLine = { scriptId, lineNumber: loc.lineNumber };
      updateCurrentLine();
    }
  }

  async function renderScopes() {
    const token = ++scopesToken;
    clear(scopesBody);
    const frame = callFrames[selectedFrame];
    if (!paused || !frame) return;
    const scopeChain = frame.scopeChain || [];
    if (frame.this) {
      const section = h('div', { class: 'scope-item' }, h('div', { class: 'scope-name', text: 'this' }), h('div', { class: 'scope-vars', text: formatValue(frame.this) }));
      scopesBody.append(section);
    }
    if (!scopeChain.length) {
      scopesBody.append(h('div', { class: 'muted small', text: 'Tidak ada scope.' }));
      return;
    }
    for (const scope of scopeChain) {
      const section = h('div', { class: 'scope-item' },
        h('div', { class: 'scope-name', text: scope.type + (scope.name ? ` (${scope.name})` : '') }),
        h('div', { class: 'scope-vars', text: 'Memuat…' })
      );
      scopesBody.append(section);
      if (!scope.object?.objectId) continue;
      cdp.send('Runtime.getProperties', {
        objectId: scope.object.objectId,
        ownProperties: true,
        generatePreview: true
      }).then((res) => {
        if (token !== scopesToken) return;
        const vars = h('div', { class: 'scope-vars' });
        const props = (res.result || []).filter((prop) => prop.name && prop.enumerable !== false);
        if (!props.length) vars.append(h('span', { class: 'muted small', text: '(kosong)' }));
        for (const prop of props.slice(0, 150)) {
          vars.append(h('div', { class: 'var-row' },
            h('span', { class: 'var-name', text: prop.name }),
            h('span', { class: 'var-value', text: formatValue(prop.value), title: formatValue(prop.value) })
          ));
        }
        section.replaceChildren(h('div', { class: 'scope-name', text: scope.type + (scope.name ? ` (${scope.name})` : '') }), vars);
      }).catch(() => {
        if (token === scopesToken) section.querySelector('.scope-vars').textContent = '(tidak dapat dibaca)';
      });
    }
  }

  function formatValue(value) {
    if (!value) return 'undefined';
    if (value.type === 'string') return `"${truncate(value.value ?? '', 140)}"`;
    if (value.type === 'number') return value.unserializableValue || String(value.value);
    if (value.type === 'boolean') return String(value.value);
    if (value.type === 'undefined') return 'undefined';
    if (value.subtype === 'null') return 'null';
    if (value.type === 'function') return value.description || 'ƒ';
    if (value.type === 'object' && value.preview) {
      const props = value.preview.properties || [];
      const inner = props.slice(0, 5).map((p) => `${p.name}: ${p.value ?? p.type}`).join(', ');
      return `${value.description || 'Object'}${value.preview.overflow ? ' {…}' : ` {${inner}}`}`;
    }
    return truncate(value.description || value.type || '', 160);
  }

  /* -------------------------------------------------------------- */
  /* Controls                                                       */
  /* -------------------------------------------------------------- */

  resumeBtn.addEventListener('click', () => {
    if (!cdp) return;
    cdp.send('Debugger.resume').catch((error) => toast(error.message, 'error'));
  });
  pauseBtn.addEventListener('click', () => {
    if (!cdp) return;
    ensureDebugger().then(() => cdp?.send('Debugger.pause')).catch((error) => toast(error.message, 'error'));
  });
  stepOverBtn.addEventListener('click', () => cdp?.send('Debugger.stepOver').catch((error) => toast(error.message, 'error')));
  stepIntoBtn.addEventListener('click', () => cdp?.send('Debugger.stepInto').catch((error) => toast(error.message, 'error')));
  stepOutBtn.addEventListener('click', () => cdp?.send('Debugger.stepOut').catch((error) => toast(error.message, 'error')));
  pauseOnExceptionsSelect.addEventListener('change', () => {
    pauseOnExceptions = pauseOnExceptionsSelect.value;
    cdp?.send('Debugger.setPauseOnExceptions', { state: pauseOnExceptions }).catch(() => {});
  });

  async function evaluateOnFrame() {
    if (!cdp || !paused || evalBusy) return;
    const frame = callFrames[selectedFrame];
    if (!frame) return;
    const expression = evalInput.value.trim();
    if (!expression) return;
    evalBusy = true;
    evalOutput.textContent = '…';
    try {
      const res = await cdp.send('Debugger.evaluateOnCallFrame', {
        callFrameId: frame.callFrameId,
        expression,
        objectGroup: 'console',
        includeCommandLineAPI: true,
        silent: false,
        returnByValue: false,
        generatePreview: true,
        throwOnSideEffect: false
      });
      if (res.exceptionDetails) {
        evalOutput.textContent = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Exception';
      } else {
        evalOutput.textContent = formatValue(res.result);
      }
    } catch (error) {
      evalOutput.textContent = `Eval gagal: ${error.message}`;
    } finally {
      evalBusy = false;
    }
  }

  evalInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); evaluateOnFrame(); }
  });

  /* -------------------------------------------------------------- */
  /* Panel API                                                      */
  /* -------------------------------------------------------------- */

  async function onActivate() {
    if (!cdp) return;
    await ensureDebugger();
    renderScripts();
    renderBreakpoints();
    if (selectedScriptId) selectScript(selectedScriptId);
    updateButtons();
    if (paused) { renderCallStack(); renderScopes(); }
  }

  function onDeactivate() {
    // Debugger tetap aktif agar breakpoint tidak hilang saat pindah tab.
  }

  return {
    id: 'sources',
    title: 'Sources',
    icon: 'sources',
    el: panel,
    onConnect,
    onDisconnect,
    onActivate,
    onDeactivate,
    cancel: () => false,
    async getDefinitionLocation(url, lineNumber) {
      const script = [...scripts.values()].find((item) => item.url === url);
      if (!script) return false;
      selectScript(script.scriptId, { lineNumber });
      return true;
    }
  };
}
