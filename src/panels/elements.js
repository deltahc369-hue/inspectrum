/* Panel Elements: DOM tree, gaya terhitung, box model, pemilih elemen. */

import {
  h, clear, iconButton, button, badge, toast, copyText, promptDialog,
  confirmDialog, debounce, throttle, truncate, formatNumber
} from '../dom.js';
import { iconSvg } from '../icons.js';

const HIGHLIGHT = {
  showInfo: false,
  contentColor: { r: 111, g: 168, b: 220, a: 0.55 },
  paddingColor: { r: 147, g: 196, b: 125, a: 0.55 },
  borderColor: { r: 255, g: 229, b: 153, a: 0.55 },
  marginColor: { r: 246, g: 178, b: 107, a: 0.55 }
};

const HOVER_HIGHLIGHT = {
  showInfo: false,
  contentColor: { r: 111, g: 168, b: 220, a: 0.32 },
  paddingColor: { r: 147, g: 196, b: 125, a: 0.3 },
  borderColor: { r: 255, g: 229, b: 153, a: 0.35 },
  marginColor: { r: 246, g: 178, b: 107, a: 0.28 }
};

export function createElementsPanel(ctx) {
  let cdp = null;
  let target = null;
  let doc = null;
  let nodes = new Map();
  let expanded = new Set();
  let selected = null;
  let domainsReady = false;
  let stylesTab = 'styles';
  let matchedStyles = null;
  let computedStyles = [];
  let computedFilter = '';
  let picker = false;
  let hoveredId = null;
  let search = { searchId: null, query: '', nodeIds: [], index: 0, total: 0 };
  let lastDocumentLoad = 0;
  let reloadTimer = null;
  let offs = [];
  let disposed = false;
  const pseudoClasses = new Set();

  const treeEl = h('div', { class: 'dom-tree', tabindex: 0 });
  const crumbsEl = h('div', { class: 'breadcrumbs' }, h('span', { class: 'muted small', text: 'Belum ada elemen dipilih' }));
  const searchInput = h('input', { class: 'input input-small dom-search', type: 'search', placeholder: 'Cari node (teks, selector, #id)…' });
  const searchCount = h('span', { class: 'dom-search-count', text: '' });
  const inspectBtn = iconButton('inspect', { title: 'Pilih elemen di halaman (Ctrl+Shift+C)' });
  const stylesBody = h('div', { class: 'styles-body' });
  const stylesTabsEl = h('div', { class: 'styles-tabs' });
  const pseudoBar = h('div', { class: 'pseudo-bar hidden' });
  const footerInfo = h('span', { class: 'muted small nowrap', text: 'Tidak ada elemen' });
  const footerActions = h('div', { class: 'row', style: { gap: '2px' } });
  const stylesFilter = h('input', { class: 'input input-small', type: 'search', placeholder: 'Filter properti…' });

  const panel = h('section', { class: 'panel', id: 'panel-elements', dataset: { panel: 'elements' } },
    h('div', { class: 'toolbar' },
      inspectBtn,
      iconButton('refresh', { title: 'Muat ulang pohon DOM', onClick: () => loadDocument({ force: true }) }),
      iconButton('layers', { title: 'Buka semua node', onClick: expandAll }),
      iconButton('chevronRight', { title: 'Tutup semua node', onClick: collapseAll }),
      h('span', { class: 'sep' }),
      searchInput,
      searchCount,
      iconButton('arrowUp', { title: 'Hasil sebelumnya', onClick: () => stepSearch(-1) }),
      iconButton('arrowDown', { title: 'Hasil berikutnya', onClick: () => stepSearch(1) }),
      h('span', { class: 'spacer' }),
      badge('DOM', 'accent')
    ),
    h('div', { class: 'elements-layout' },
      h('div', { class: 'dom-pane' },
        crumbsEl,
        treeEl,
        h('div', { class: 'dom-footer' }, footerInfo, h('span', { class: 'spacer' }), footerActions)
      ),
      h('div', { class: 'styles-pane' },
        stylesTabsEl,
        pseudoBar,
        stylesBody
      )
    )
  );

  function installFooterActions() {
    clear(footerActions);
    footerActions.append(
      makeFooterButton('copy', 'Copy outer HTML', async () => {
        if (!selected || selected.nodeType !== 1) return;
        try {
          const res = await cdp.send('DOM.getOuterHTML', { nodeId: selected.nodeId });
          await copyText(res.outerHTML);
        } catch (error) { toast(error.message, 'error'); }
      }),
      makeFooterButton('code', 'Copy selector', () => selected && copyText(buildSelector(selected))),
      makeFooterButton('edit', 'Edit as HTML', editOuterHtml),
      makeFooterButton('eye', 'Scroll into view', () => selected && cdp.send('DOM.scrollIntoViewIfNeeded', { nodeId: selected.nodeId }).catch(() => {})),
      makeFooterButton('trash', 'Hapus node', deleteNode)
    );
  }

  // Tombol awal (dipakai sebelum koneksi pertama; onConnect membangun ulang).
  installFooterActions();

  const pseudoButtons = ['hover', 'active', 'focus', 'focus-within', 'visited', 'target'].map((name) => {
    const btn = button(`:${name}`, {
      className: 'btn-small btn-ghost',
      onClick: async () => {
        if (!selected || selected.nodeType !== 1) return;
        if (pseudoClasses.has(name)) pseudoClasses.delete(name);
        else pseudoClasses.add(name);
        btn.classList.toggle('active', pseudoClasses.has(name));
        try {
          await cdp.send('CSS.forcePseudoState', {
            nodeId: selected.nodeId,
            forcedPseudoClasses: [...pseudoClasses]
          });
          await loadStyles(selected);
        } catch (error) { toast(error.message, 'error'); }
      }
    });
    pseudoBar.append(btn);
    return { name, btn };
  });

  function activateStylesTab(tab) {
    stylesTab = tab;
    for (const btn of stylesTabsEl.querySelectorAll('.styles-tab')) {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    }
    pseudoBar.classList.toggle('hidden', tab !== 'styles');
    renderStyles();
  }

  for (const [tab, label] of [['styles', 'Styles'], ['computed', 'Computed'], ['layout', 'Layout'], ['dom', 'DOM']]) {
    stylesTabsEl.append(h('button', {
      class: `styles-tab${tab === stylesTab ? ' active' : ''}`,
      type: 'button',
      dataset: { tab },
      text: label,
      onClick: () => activateStylesTab(tab)
    }));
  }
  stylesTabsEl.append(h('span', { class: 'spacer' }));

  /* -------------------------------------------------------------- */
  /* Domain & lifecycle                                              */
  /* -------------------------------------------------------------- */

  async function ensureDomains() {
    if (!cdp || domainsReady) return;
    // CSS dan Overlay membutuhkan DOM agent aktif lebih dulu.
    await cdp.send('DOM.enable');
    await Promise.all([
      cdp.send('CSS.enable'),
      cdp.send('Overlay.enable')
    ]);
    domainsReady = true;
  }

  async function loadDocument({ force = false, preserve = true } = {}) {
    if (!cdp || (!force && doc)) return;
    if (!force && Date.now() - lastDocumentLoad < 150) return;
    lastDocumentLoad = Date.now();
    try {
      const scrollTop = preserve ? treeEl.scrollTop : 0;
      const selectedId = selected?.nodeId;
      const res = await cdp.send('DOM.getDocument', { depth: 2, pierce: true });
      nodes = new Map();
      doc = registerNode(res.root);
      expanded.add(doc.nodeId);
      const html = doc.children?.find((n) => n.nodeName === 'HTML');
      if (html) {
        expanded.add(html.nodeId);
      }
      renderTree();
      treeEl.scrollTop = scrollTop;
      if (selectedId && nodes.has(selectedId)) {
        selected = nodes.get(selectedId);
        updateSelectionClasses();
        renderBreadcrumbs();
        renderFooter();
        loadStyles(selected).catch(() => {});
      }
    } catch (error) {
      if (!/not attached|detached/i.test(error.message)) toast(`DOM: ${error.message}`, 'error');
    }
  }

  async function hydrateFullDocument() {
    const selectedId = selected?.nodeId;
    const res = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    nodes = new Map();
    doc = registerNode(res.root);
    expanded.add(doc.nodeId);
    const html = doc.children?.find((n) => n.nodeName === 'HTML');
    if (html) expanded.add(html.nodeId);
    if (selectedId && nodes.has(selectedId)) selected = nodes.get(selectedId);
    renderTree();
  }

  function scheduleRefresh() {
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => {
      if (panel.classList.contains('active')) loadDocument({ force: true });
    }, 250);
  }

  function registerNode(node) {
    if (!node) return node;
    nodes.set(node.nodeId, node);
    if (node.children) node.children.forEach(registerNode);
    if (node.shadowRoots) node.shadowRoots.forEach(registerNode);
    return node;
  }

  function onConnect(session, newTarget) {
    cleanupSession();
    cdp = session;
    target = newTarget;
    domainsReady = false;
    doc = null;
    nodes = new Map();
    expanded = new Set();
    selected = null;
    matchedStyles = null;
    computedStyles = [];
    pseudoClasses.clear();
    search = { searchId: null, query: '', nodeIds: [], index: 0, total: 0 };
    clear(treeEl);
    clear(stylesBody);
    clear(crumbsEl);
    crumbsEl.append(h('span', { class: 'muted small', text: 'Belum ada elemen dipilih' }));
    footerInfo.textContent = 'Tidak ada elemen';
    installFooterActions();
    searchInput.value = '';
    searchCount.textContent = '';
    inspectBtn.classList.remove('active');
    picker = false;

    offs = [
      cdp.on('DOM.setChildNodes', onSetChildNodes),
      cdp.on('DOM.documentUpdated', scheduleRefresh),
      cdp.on('DOM.childNodeInserted', (evt) => {
        const parent = nodes.get(evt.parentNodeId);
        if (parent) { registerNode(evt.node); parent.children = parent.children || []; parent.children.push(evt.node); renderTree(); }
        else scheduleRefresh();
      }),
      cdp.on('DOM.childNodeRemoved', (evt) => {
        const parent = nodes.get(evt.parentNodeId);
        if (parent?.children) {
          parent.children = parent.children.filter((child) => child.nodeId !== evt.nodeId);
          nodes.delete(evt.nodeId);
          renderTree();
        }
      }),
      cdp.on('DOM.attributeModified', (evt) => {
        const node = nodes.get(evt.nodeId);
        if (!node) return;
        node.attributes = node.attributes || [];
        const index = node.attributes.findIndex((_, i) => i % 2 === 0 && node.attributes[i] === evt.name);
        if (index >= 0) node.attributes[index + 1] = evt.value;
        else node.attributes.push(evt.name, evt.value);
        renderTree();
        if (selected?.nodeId === evt.nodeId) renderBreadcrumbs();
      }),
      cdp.on('DOM.attributeRemoved', (evt) => {
        const node = nodes.get(evt.nodeId);
        if (!node?.attributes) return;
        const index = node.attributes.findIndex((_, i) => i % 2 === 0 && node.attributes[i] === evt.name);
        if (index >= 0) node.attributes.splice(index, 2);
        renderTree();
      }),
      cdp.on('Overlay.inspectNodeRequested', onInspectRequested),
      cdp.on('Page.frameNavigated', (evt) => {
        if (!evt.frame?.parentId) {
          doc = null;
          selected = null;
          nodes = new Map();
          clear(treeEl);
          clear(stylesBody);
          crumbsEl.replaceChildren(h('span', { class: 'muted small', text: 'Belum ada elemen dipilih' }));
          if (panel.classList.contains('active')) loadDocument();
        }
      })
    ];
  }

  function makeFooterButton(icon, title, handler) {
    return button('', { icon, title, className: 'btn-small btn-ghost', onClick: handler });
  }

  function cleanupSession() {
    for (const off of offs) { try { off(); } catch { /* abaikan */ } }
    offs = [];
    stopPicker(true).catch(() => {});
    if (cdp) cdp.send('Overlay.hideHighlight').catch(() => {});
  }

  function onSetChildNodes(evt) {
    const parent = nodes.get(evt.parentId);
    if (!parent) return;
    parent.children = evt.nodes.map(registerNode);
    expandAncestors(parent);
    renderTree();
  }

  function onInspectRequested({ backendNodeId }) {
    if (!picker) return;
    stopPicker().catch(() => {});
    if (backendNodeId == null) return;
    cdp.send('DOM.pushNodesByBackendIdsToFrontend', { backendNodeIds: [backendNodeId] })
      .then(async (res) => {
        const nodeId = res.nodeIds?.[0];
        if (nodeId == null) return;
        let node = nodes.get(nodeId);
        if (!node) {
          const described = await cdp.send('DOM.describeNode', { nodeId, depth: 0 });
          node = registerNode(described.node);
          node.nodeId = nodeId;
        }
        await selectNode(node, { reveal: true });
      })
      .catch((error) => toast(`Gagal memilih node: ${error.message}`, 'error'));
  }

  async function startPicker() {
    if (!cdp) { toast('Pilih target terlebih dahulu.', 'warn'); return; }
    try {
      await ensureDomains();
      await cdp.send('Overlay.setInspectMode', { mode: 'searchForNode', highlightConfig: HOVER_HIGHLIGHT });
      picker = true;
      inspectBtn.classList.add('active');
      toast('Klik elemen mana pun di halaman. Esc untuk batal.', 'info', 2600);
    } catch (error) {
      toast(`Mode pilih elemen gagal: ${error.message}`, 'error');
    }
  }

  async function stopPicker(silent = false) {
    picker = false;
    inspectBtn.classList.remove('active');
    if (cdp) {
      await cdp.send('Overlay.setInspectMode', { mode: 'none', highlightConfig: HIGHLIGHT }).catch(() => {});
      if (!silent) toast('Mode pilih elemen dimatikan', 'info', 1200);
    }
  }

  inspectBtn.addEventListener('click', () => {
    if (picker) stopPicker();
    else startPicker();
  });

  /* -------------------------------------------------------------- */
  /* Render tree                                                     */
  /* -------------------------------------------------------------- */

  function expandedNow(node) {
    return expanded.has(node.nodeId);
  }

  function hasChildren(node) {
    return (node.childNodeCount || 0) > 0 || node.children?.length > 0 || node.shadowRoots?.length > 0 || node.nodeName === '#document';
  }

  function toggleNode(node) {
    if (!hasChildren(node)) return;
    if (expanded.has(node.nodeId)) {
      expanded.delete(node.nodeId);
      renderTree();
      return;
    }
    expanded.add(node.nodeId);
    if (!node.children && !node.shadowRoots && (node.childNodeCount || 0) > 0) {
      node._loading = true;
      renderTree();
      cdp.send('DOM.requestChildNodes', { nodeId: node.nodeId, depth: 1 })
        .catch((error) => { node._loading = false; toast(error.message, 'error'); renderTree(); });
    } else {
      renderTree();
    }
  }

  function expandAll() {
    for (const node of nodes.values()) {
      if ((node.childNodeCount || 0) > 0 || node.children?.length) expanded.add(node.nodeId);
    }
    renderTree();
  }

  function collapseAll() {
    expanded.clear();
    if (doc) expanded.add(doc.nodeId);
    renderTree();
  }

  function expandAncestors(node) {
    let current = node;
    let guard = 0;
    while (current?.parentId && guard++ < 500) {
      expanded.add(current.parentId);
      current = nodes.get(current.parentId);
    }
  }

  function renderTree() {
    const scrollTop = treeEl.scrollTop;
    clear(treeEl);
    if (!doc) {
      treeEl.append(h('div', { class: 'empty' },
        h('span', { class: 'icon-wrap', html: iconSvg('elements', 28) }),
        h('strong', { text: 'DOM belum dimuat' }),
        h('span', { text: 'Klik refresh untuk memuat struktur halaman.' })
      ));
      return;
    }
    const docRow = renderNodeRow(doc, 0);
    treeEl.append(docRow);
    if (expandedNow(doc)) renderChildren(doc, 1);
    updateSelectionClasses();
    treeEl.scrollTop = scrollTop;
  }

  function renderChildren(parent, depth) {
    const children = [...(parent.children || []), ...(parent.shadowRoots || [])];
    for (const child of children) {
      treeEl.append(renderNodeRow(child, depth));
      if (expandedNow(child)) renderChildren(child, depth + 1);
    }
  }

  function renderNodeRow(node, depth) {
    const searchHit = search.nodeIds.includes(node.nodeId);
    const currentHit = searchHit && search.nodeIds[search.index] === node.nodeId;
    const row = h('div', {
      class: `node-row${selected?.nodeId === node.nodeId ? ' selected' : ''}${searchHit ? ' search-hit' : ''}${currentHit ? ' search-current' : ''}`,
      dataset: { nodeId: String(node.nodeId) },
      style: { paddingLeft: `${4 + depth * 13}px` }
    });
    const expander = h('span', {
      class: `node-expander${expandedNow(node) ? ' open' : ''}${hasChildren(node) ? '' : ' leaf'}`,
      html: iconSvg('chevronRight', 11)
    });
    expander.addEventListener('click', (event) => {
      event.stopPropagation();
      toggleNode(node);
    });
    row.append(expander);
    row.append(nodeContent(node));
    row.addEventListener('click', () => selectNode(node));
    row.addEventListener('dblclick', (event) => { event.preventDefault(); toggleNode(node); });
    row.addEventListener('mouseenter', () => {
      if (hoveredId === node.nodeId) return;
      hoveredId = node.nodeId;
      if (node.nodeType === 1 || node.nodeType === 9) {
        cdp?.send('Overlay.highlightNode', { nodeId: node.nodeId, highlightConfig: HOVER_HIGHLIGHT }).catch(() => {});
      }
    });
    row.addEventListener('mouseleave', () => {
      if (hoveredId === node.nodeId) hoveredId = null;
      if (selected) cdp?.send('Overlay.highlightNode', { nodeId: selected.nodeId, highlightConfig: HIGHLIGHT }).catch(() => {});
      else cdp?.send('Overlay.hideHighlight').catch(() => {});
    });
    return row;
  }

  function nodeContent(node) {
    const frag = document.createDocumentFragment();
    const type = node.nodeType;
    if (type === 9) {
      frag.append(h('span', { class: 'node-tag doc', text: '#document' }));
      return frag;
    }
    if (type === 10) {
      frag.append(h('span', { class: 'node-tag doc', text: `<!DOCTYPE ${node.nodeName}>` }));
      return frag;
    }
    if (type === 3) {
      const value = (node.nodeValue || '').replace(/\s+/g, ' ').trim();
      frag.append(h('span', { class: 'node-text', text: value ? `“${truncate(value, 140)}”` : '“ ”' }));
      return frag;
    }
    if (type === 8) {
      frag.append(h('span', { class: 'node-comment', text: `<!--${truncate((node.nodeValue || '').trim(), 100)}-->` }));
      return frag;
    }
    if (type === 11) {
      frag.append(h('span', { class: 'node-shadow', text: `#shadow-root (${node.shadowRootType || 'open'})` }));
      return frag;
    }
    if (type !== 1) {
      frag.append(h('span', { class: 'muted', text: node.nodeName || `#node${node.nodeId}` }));
      return frag;
    }
    frag.append(h('span', { class: 'node-tag', text: `<${(node.localName || node.nodeName || '').toLowerCase()}` }));
    const attrs = node.attributes || [];
    for (let i = 0; i < attrs.length; i += 2) {
      frag.append(document.createTextNode(' '));
      frag.append(h('span', { class: 'node-attr', text: attrs[i] }));
      if (attrs[i + 1] !== '') {
        frag.append(document.createTextNode('='));
        frag.append(h('span', { class: 'node-attr-value', text: `"${truncate(attrs[i + 1], 100)}"` }));
      }
    }
    frag.append(h('span', { class: 'node-tag', text: '>' }));
    if (node._loading) frag.append(h('span', { class: 'muted small', text: ' memuat…' }));
    return frag;
  }

  function updateSelectionClasses() {
    for (const row of treeEl.querySelectorAll('.node-row')) {
      row.classList.toggle('selected', Number(row.dataset.nodeId) === selected?.nodeId);
    }
  }

  /* -------------------------------------------------------------- */
  /* Selection & breadcrumbs                                         */
  /* -------------------------------------------------------------- */

  async function selectNode(node, { reveal = false } = {}) {
    if (!node || !cdp) return;
    if (selected && selected.nodeId !== node.nodeId && pseudoClasses.size) {
      cdp.send('CSS.forcePseudoState', { nodeId: selected.nodeId, forcedPseudoClasses: [] }).catch(() => {});
    }
    selected = node;
    pseudoClasses.clear();
    for (const { btn } of pseudoButtons) btn.classList.remove('active');
    expandAncestors(node);
    if (reveal) renderTree();
    else updateSelectionClasses();
    renderBreadcrumbs();
    renderFooter();
    if (reveal) {
      cdp.send('DOM.scrollIntoViewIfNeeded', { nodeId: node.nodeId }).catch(() => {});
      treeEl.querySelector('.node-row.selected')?.scrollIntoView({ block: 'center' });
    }
    cdp.send('Overlay.highlightNode', { nodeId: node.nodeId, highlightConfig: HIGHLIGHT }).catch(() => {});
    cdp.send('DOM.setInspectedNode', { nodeId: node.nodeId }).catch(() => {});
    await loadStyles(node);
  }

  function renderBreadcrumbs() {
    clear(crumbsEl);
    if (!selected) {
      crumbsEl.append(h('span', { class: 'muted small', text: 'Belum ada elemen dipilih' }));
      return;
    }
    const chain = [];
    let current = selected;
    let guard = 0;
    while (current && guard++ < 500) {
      chain.unshift(current);
      current = current.parentId ? nodes.get(current.parentId) : null;
    }
    if (!chain.length || chain[0] !== doc) chain.unshift(selected);
    chain.forEach((node, index) => {
      if (index) crumbsEl.append(h('span', { class: 'crumb-sep', text: '›' }));
      const label = node.nodeType === 1
        ? `${(node.localName || node.nodeName || '').toLowerCase()}${attrPreview(node)}`
        : node.nodeType === 9 ? '#document' : node.nodeName;
      const crumb = h('span', { class: `crumb${node === selected ? ' last' : ''}`, text: label, title: label });
      crumb.addEventListener('click', () => selectNode(node, { reveal: true }));
      crumbsEl.append(crumb);
    });
  }

  function attrPreview(node) {
    const attrs = node.attributes || [];
    let text = '';
    for (let i = 0; i < Math.min(attrs.length, 4); i += 2) {
      if (attrs[i] === 'id') text += `#${attrs[i + 1]}`;
      else if (attrs[i] === 'class') text += `.${String(attrs[i + 1]).trim().split(/\s+/).slice(0, 2).join('.')}`;
    }
    return text;
  }

  function renderFooter() {
    if (!selected) { footerInfo.textContent = 'Tidak ada elemen'; return; }
    const name = selected.nodeType === 1
      ? `<${(selected.localName || selected.nodeName || '').toLowerCase()}>`
      : selected.nodeName || 'node';
    const box = selected.nodeType === 1 ? ` · nodeId ${selected.nodeId}` : ` · ${selected.nodeType}`;
    footerInfo.textContent = `${name}${box}`;
  }

  /* -------------------------------------------------------------- */
  /* Styles                                                          */
  /* -------------------------------------------------------------- */

  async function loadStyles(node = selected) {
    if (!cdp || !node || node.nodeType !== 1) {
      matchedStyles = null;
      computedStyles = [];
      renderStyles();
      return;
    }
    try {
      const [matched, computed] = await Promise.all([
        cdp.send('CSS.getMatchedStylesForNode', { nodeId: node.nodeId }),
        cdp.send('CSS.getComputedStyleForNode', { nodeId: node.nodeId })
      ]);
      if (selected?.nodeId !== node.nodeId) return;
      matchedStyles = matched;
      computedStyles = computed.computedStyle || [];
      renderStyles();
    } catch (error) {
      if (!/not attached|detached/i.test(error.message)) {
        matchedStyles = null;
        computedStyles = [];
        renderStyles(error.message);
      }
    }
  }

  function renderStyles(error = '') {
    clear(stylesBody);
    if (!selected) {
      stylesBody.append(h('div', { class: 'empty' },
        h('span', { class: 'icon-wrap', html: iconSvg('inspect', 26) }),
        h('strong', { text: 'Pilih elemen' }),
        h('span', { text: 'Klik node di pohon DOM atau gunakan mode pilih elemen.' })
      ));
      return;
    }
    if (selected.nodeType !== 1) {
      stylesBody.append(h('div', { class: 'empty', text: 'Node ini bukan elemen.' }));
      return;
    }
    if (error) {
      stylesBody.append(h('div', { class: 'alert alert-error' }, h('span', { class: 'icon-wrap', html: iconSvg('warning', 15) }), h('div', { text: error })));
      return;
    }
    if (stylesTab === 'styles') renderRules();
    else if (stylesTab === 'computed') renderComputed();
    else if (stylesTab === 'layout') renderLayout();
    else if (stylesTab === 'dom') renderDomTab();
  }

  function cssStyleToText(style, disabledOverrides = null) {
    const props = style?.cssProperties || [];
    return props.map((prop, index) => {
      const disabled = disabledOverrides?.has(index) ? true : prop.disabled;
      if (disabled) return null;
      return `${prop.name}: ${prop.value}${prop.important ? ' !important' : ''};`;
    }).filter(Boolean).join('\n');
  }

  function ruleContainer(rule, kind = 'matched', inherited = false) {
    const style = rule.style || {};
    const container = h('div', { class: 'style-rule' });
    const head = h('div', { class: 'style-rule-head' });
    const selector = rule.selectorList?.selectors?.map((s) => s.text).join(', ') || rule.selectorList?.text || (kind === 'inline' ? 'element.style' : '(selector)');
    head.append(h('span', { class: 'style-selector', text: selector, title: selector }));
    const origin = rule.origin || (kind === 'inline' ? 'inline' : '');
    if (origin) {
      const variant = origin === 'user-agent' ? 'warn' : origin === 'regular' ? 'accent' : 'info';
      head.append(badge(origin, variant));
    }
    if (inherited) head.append(badge('inherited', 'muted'));
    if (rule.media?.length) {
      head.append(h('span', { class: 'style-media', text: rule.media.map((m) => m.text).join(' ') }));
    }
    if (style.styleSheetId && style.range) {
      head.append(h('span', { class: 'spacer' }));
      head.append(iconButton('edit', {
        title: 'Edit rule CSS',
        size: 13,
        onClick: () => editRule(rule)
      }));
      head.append(iconButton('plus', {
        title: 'Tambah properti',
        size: 13,
        onClick: () => addProperty(rule)
      }));
    }
    container.append(head);
    const props = style.cssProperties || [];
    if (!props.length) {
      container.append(h('div', { class: 'muted small', text: '(tidak ada properti)' }));
    }
    props.forEach((prop, index) => {
      const canToggle = Boolean(style.styleSheetId && style.range);
      const row = h('label', { class: `style-prop${prop.disabled ? ' disabled' : ''}`, title: prop.text || '' });
      const checkbox = h('input', {
        type: 'checkbox',
        checked: !prop.disabled,
        disabled: !canToggle,
        onChange: () => toggleProperty(rule, prop, index)
      });
      row.append(checkbox);
      row.append(h('span', { class: 'prop-name', text: prop.name }));
      row.append(h('span', { text: ':' }));
      row.append(h('span', { class: 'prop-value', text: prop.value }));
      if (prop.important) row.append(h('span', { class: 'prop-important', text: '!important' }));
      if (prop.parsedOk === false) row.append(h('span', { class: 'badge badge-error', text: 'invalid' }));
      container.append(row);
    });
    return container;
  }

  function renderRules() {
    if (!matchedStyles) {
      stylesBody.append(h('div', { class: 'empty small', text: 'Memuat gaya…' }));
      return;
    }
    let count = 0;
    const inline = matchedStyles.inlineStyle;
    if (inline?.cssProperties?.length) {
      stylesBody.append(h('div', { class: 'styles-section-title', text: 'element.style' }));
      stylesBody.append(ruleContainer({ style: inline, origin: 'inline', selectorList: { text: 'element.style' } }, 'inline'));
      count++;
    }
    const inherited = matchedStyles.inherited || [];
    for (const item of inherited) {
      const rules = item.matchedCSSRules || [];
      if (!rules.length) continue;
      stylesBody.append(h('div', { class: 'styles-section-title', text: `Inherited from ${item.inlineStyle ? 'element' : 'ancestor'}` }));
      for (const entry of rules) {
        stylesBody.append(ruleContainer(entry.rule, 'matched', true));
        count++;
      }
    }
    const matched = matchedStyles.matchedCSSRules || [];
    if (matched.length) stylesBody.append(h('div', { class: 'styles-section-title', text: 'Matched CSS rules' }));
    for (const entry of matched) {
      stylesBody.append(ruleContainer(entry.rule));
      count++;
    }
    const pseudoElements = matchedStyles.pseudoElements || [];
    for (const item of pseudoElements) {
      const rules = item.matches || [];
      if (!rules.length) continue;
      stylesBody.append(h('div', { class: 'styles-section-title', text: `Pseudo ::${item.pseudoType}` }));
      for (const entry of rules) {
        stylesBody.append(ruleContainer(entry.rule));
        count++;
      }
    }
    if (!count) {
      stylesBody.append(h('div', { class: 'empty small', text: 'Tidak ada aturan CSS yang cocok.' }));
    }
  }

  async function toggleProperty(rule, prop, index) {
    const style = rule.style;
    if (!style?.styleSheetId || !style.range) {
      toast('Properti ini tidak dapat diubah (stylesheet read-only).', 'warn');
      renderStyles();
      return;
    }
    const disabled = new Set();
    (style.cssProperties || []).forEach((p, i) => { if (p.disabled || i === index) disabled.add(i); });
    const text = cssStyleToText(style, disabled);
    try {
      await cdp.send('CSS.setStyleTexts', {
        edits: [{ styleSheetId: style.styleSheetId, range: style.range, text }]
      });
      await loadStyles();
    } catch (error) {
      toast(`Gagal mengubah properti: ${error.message}`, 'error');
      await loadStyles();
    }
  }

  async function editRule(rule) {
    const style = rule.style;
    if (!style?.styleSheetId || !style.range) { toast('Rule ini tidak dapat diedit.', 'warn'); return; }
    const initial = style.cssText || cssStyleToText(style);
    const text = await promptDialog({
      title: 'Edit rule CSS',
      description: 'Ubah deklarasi CSS. Perubahan langsung diterapkan ke halaman.',
      label: rule.selectorList?.text || 'CSS',
      value: initial,
      multiline: true,
      confirmLabel: 'Terapkan'
    });
    if (text === null) return;
    try {
      await cdp.send('CSS.setStyleTexts', {
        edits: [{ styleSheetId: style.styleSheetId, range: style.range, text }]
      });
      await loadStyles();
      toast('CSS diperbarui', 'success', 1600);
    } catch (error) {
      toast(`Gagal mengedit CSS: ${error.message}`, 'error');
    }
  }

  async function addProperty(rule) {
    const style = rule.style;
    if (!style?.styleSheetId || !style.range) { toast('Rule ini tidak dapat diedit.', 'warn'); return; }
    const input = await promptDialog({
      title: 'Tambah properti CSS',
      label: 'Nama: nilai',
      placeholder: 'mis. color: red',
      value: '',
      confirmLabel: 'Tambah'
    });
    if (!input) return;
    const text = `${cssStyleToText(style)}\n${input.trim().replace(/;?$/, ';')}`;
    try {
      await cdp.send('CSS.setStyleTexts', {
        edits: [{ styleSheetId: style.styleSheetId, range: style.range, text }]
      });
      await loadStyles();
      toast('Properti ditambahkan', 'success', 1600);
    } catch (error) {
      toast(`Gagal menambah properti: ${error.message}`, 'error');
    }
  }

  function renderComputed() {
    if (!computedStyles.length) {
      stylesBody.append(h('div', { class: 'empty small', text: 'Tidak ada computed style.' }));
      return;
    }
    const filter = computedFilter.toLowerCase();
    const wrap = h('div');
    wrap.append(h('div', { class: 'style-inline-add' }, stylesFilter));
    stylesFilter.value = computedFilter;
    stylesFilter.oninput = debounce(() => {
      computedFilter = stylesFilter.value;
      renderStyles();
    }, 120);
    const list = computedStyles
      .filter((entry) => !filter || entry.name.includes(filter) || entry.value.toLowerCase().includes(filter))
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of list) {
      wrap.append(h('div', { class: 'computed-row' },
        h('span', { class: 'computed-name', text: entry.name, title: entry.name }),
        h('span', { class: 'computed-value', text: entry.value })
      ));
    }
    stylesBody.append(wrap);
  }

  function renderLayout() {
    const map = new Map(computedStyles.map((entry) => [entry.name, entry.value]));
    const get = (name) => map.get(name) || '—';
    const box = h('div', { class: 'boxmodel' },
      h('span', { class: 'bm-label', text: 'MARGIN' }),
      h('div', { class: 'bm-value', text: `${get('margin-top')} / ${get('margin-right')} / ${get('margin-bottom')} / ${get('margin-left')}` }),
      h('div', { class: 'bm-border' },
        h('span', { class: 'bm-label', text: 'BORDER' }),
        h('div', { class: 'bm-value', text: `${get('border-top-width')} / ${get('border-right-width')} / ${get('border-bottom-width')} / ${get('border-left-width')}` }),
        h('div', { class: 'bm-padding' },
          h('span', { class: 'bm-label', text: 'PADDING' }),
          h('div', { class: 'bm-value', text: `${get('padding-top')} / ${get('padding-right')} / ${get('padding-bottom')} / ${get('padding-left')}` }),
          h('div', { class: 'bm-content' },
            h('div', { class: 'strong', text: `${get('width')} × ${get('height')}` }),
            h('div', { class: 'muted tiny', text: 'content-box' })
          )
        )
      )
    );
    stylesBody.append(
      h('div', { class: 'styles-section-title', text: 'Box model' }),
      h('div', { class: 'boxmodel-wrap' }, box),
      h('div', { class: 'styles-section-title', text: 'Position' }),
      h('div', { class: 'computed-row' }, h('span', { class: 'computed-name', text: 'display' }), h('span', { class: 'computed-value', text: get('display') })),
      h('div', { class: 'computed-row' }, h('span', { class: 'computed-name', text: 'position' }), h('span', { class: 'computed-value', text: get('position') })),
      h('div', { class: 'computed-row' }, h('span', { class: 'computed-name', text: 'z-index' }), h('span', { class: 'computed-value', text: get('z-index') }))
    );
  }

  function renderDomTab() {
    if (!selected) return;
    const wrap = h('div', { class: 'node-outer' });
    const area = h('textarea', { class: 'textarea mono', spellcheck: false, placeholder: 'Memuat outer HTML…' });
    const apply = button('Terapkan', {
      icon: 'check', variant: 'primary', className: 'btn-small',
      onClick: async () => {
        if (!selected) return;
        try {
          await cdp.send('DOM.setOuterHTML', { nodeId: selected.nodeId, outerHTML: area.value });
          toast('HTML diterapkan', 'success', 1600);
          await loadDocument({ force: true });
        } catch (error) { toast(`Gagal menerapkan HTML: ${error.message}`, 'error'); }
      }
    });
    wrap.append(area, h('div', { class: 'row mt' }, apply, button('Copy', {
      icon: 'copy', className: 'btn-small',
      onClick: () => copyText(area.value)
    })));
    stylesBody.append(wrap);
    cdp.send('DOM.getOuterHTML', { nodeId: selected.nodeId }).then((res) => {
      area.value = res.outerHTML || '';
    }).catch((error) => { area.value = `Gagal memuat: ${error.message}`; });
  }

  /* -------------------------------------------------------------- */
  /* Actions                                                         */
  /* -------------------------------------------------------------- */

  async function editOuterHtml() {
    if (!selected) return;
    try {
      const res = await cdp.send('DOM.getOuterHTML', { nodeId: selected.nodeId });
      const html = await promptDialog({
        title: 'Edit as HTML',
        value: res.outerHTML || '',
        multiline: true,
        confirmLabel: 'Terapkan',
        description: 'Mengubah HTML dapat merusak halaman. Perubahan langsung diterapkan.'
      });
      if (html === null) return;
      await cdp.send('DOM.setOuterHTML', { nodeId: selected.nodeId, outerHTML: html });
      await loadDocument({ force: true });
      toast('HTML diterapkan', 'success', 1600);
    } catch (error) { toast(`Gagal edit HTML: ${error.message}`, 'error'); }
  }

  async function deleteNode() {
    if (!selected) return;
    const ok = await confirmDialog('Hapus elemen?', 'Node akan dihapus dari halaman. Tindakan ini tidak dapat di-undo.', 'Hapus', true);
    if (!ok) return;
    try {
      const id = selected.nodeId;
      await cdp.send('DOM.removeNode', { nodeId: id });
      selected = null;
      clear(stylesBody);
      renderBreadcrumbs();
      renderFooter();
      await loadDocument({ force: true });
      toast('Node dihapus', 'success', 1600);
    } catch (error) { toast(`Gagal menghapus: ${error.message}`, 'error'); }
  }

  function buildSelector(node) {
    if (!node || node.nodeType !== 1) return '';
    const parts = [];
    let current = node;
    let guard = 0;
    while (current && current.nodeType === 1 && guard++ < 12) {
      const attrs = current.attributes || [];
      const id = attrs[attrs.indexOf('id') + 1];
      let part = (current.localName || current.nodeName || '').toLowerCase();
      if (id) {
        part += `#${CSS.escape(id)}`;
        parts.unshift(part);
        break;
      }
      const classIndex = attrs.indexOf('class');
      if (classIndex >= 0) {
        const classes = String(attrs[classIndex + 1] || '').trim().split(/\s+/).filter(Boolean).slice(0, 2);
        if (classes.length) part += classes.map((c) => `.${CSS.escape(c)}`).join('');
      }
      parts.unshift(part);
      current = current.parentId ? nodes.get(current.parentId) : null;
      if (current?.nodeType !== 1) break;
    }
    return parts.join(' > ');
  }

  /* -------------------------------------------------------------- */
  /* Search                                                          */
  /* -------------------------------------------------------------- */

  async function performSearch(query) {
    if (!cdp) return;
    search.query = query;
    if (!query.trim()) {
      if (search.searchId) cdp.send('DOM.discardSearchResults', { searchId: search.searchId }).catch(() => {});
      search = { searchId: null, query: '', nodeIds: [], index: 0, total: 0 };
      searchCount.textContent = '';
      renderTree();
      return;
    }
    try {
      if (search.searchId) await cdp.send('DOM.discardSearchResults', { searchId: search.searchId }).catch(() => {});
      const res = await cdp.send('DOM.performSearch', { query, includeUserAgentShadowDOM: false });
      if (res.resultCount === 0) {
        search = { searchId: res.searchId, query, nodeIds: [], index: 0, total: 0 };
        searchCount.textContent = '0';
        renderTree();
        return;
      }
      let found = await cdp.send('DOM.getSearchResults', {
        searchId: res.searchId,
        fromIndex: 0,
        toIndex: Math.min(res.resultCount, 100)
      });
      // Chrome hanya memberi nodeId valid jika node sudah didorong ke frontend.
      if ((found.nodeIds || []).some((id) => !id)) {
        await hydrateFullDocument();
        found = await cdp.send('DOM.getSearchResults', {
          searchId: res.searchId,
          fromIndex: 0,
          toIndex: Math.min(res.resultCount, 100)
        });
      }
      search = { searchId: res.searchId, query, nodeIds: found.nodeIds || [], index: 0, total: res.resultCount };
      searchCount.textContent = `1/${res.resultCount}`;
      renderTree();
      await focusSearchResult();
    } catch (error) {
      toast(`Pencarian gagal: ${error.message}`, 'error');
    }
  }

  async function focusSearchResult() {
    const nodeId = search.nodeIds[search.index];
    if (nodeId == null) return;
    let node = nodes.get(nodeId);
    if (!node) {
      try {
        const described = await cdp.send('DOM.describeNode', { nodeId, depth: 0 });
        node = registerNode(described.node);
      } catch { return; }
    }
    await selectNode(node, { reveal: true });
    searchCount.textContent = `${search.index + 1}/${search.total || Math.max(search.nodeIds.length, 1)}`;
  }

  function stepSearch(direction) {
    if (!search.nodeIds.length) return;
    search.index = (search.index + direction + search.nodeIds.length) % search.nodeIds.length;
    renderTree();
    focusSearchResult();
  }

  searchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (search.nodeIds.length && search.query === searchInput.value) stepSearch(event.shiftKey ? -1 : 1);
      else performSearch(searchInput.value);
    } else if (event.key === 'Escape') {
      searchInput.value = '';
      performSearch('');
    }
  });
  searchInput.addEventListener('input', debounce(() => performSearch(searchInput.value), 350));

  /* -------------------------------------------------------------- */
  /* API panel                                                       */
  /* -------------------------------------------------------------- */

  async function onActivate() {
    if (!cdp) return;
    try {
      await ensureDomains();
      if (!doc) await loadDocument();
      else renderTree();
      if (selected) await loadStyles(selected);
      else renderStyles();
    } catch (error) {
      toast(`Elements: ${error.message}`, 'error');
    }
  }

  function onDeactivate() {
    if (picker) stopPicker(true);
    cdp?.send('Overlay.hideHighlight').catch(() => {});
  }

  function onDisconnect() {
    cleanupSession();
    cdp = null;
    target = null;
    domainsReady = false;
    doc = null;
    selected = null;
    nodes = new Map();
    search = { searchId: null, query: '', nodeIds: [], index: 0, total: 0 };
    matchedStyles = null;
    computedStyles = [];
    clear(treeEl);
    treeEl.append(h('div', { class: 'empty', text: 'Belum terhubung ke target.' }));
    clear(stylesBody);
    renderStyles();
    crumbsEl.replaceChildren(h('span', { class: 'muted small', text: 'Belum ada elemen dipilih' }));
    footerInfo.textContent = 'Tidak ada elemen';
    inspectBtn.classList.remove('active');
    picker = false;
  }

  function cancel() {
    const wasPicker = picker;
    if (picker) stopPicker();
    if (search.query) {
      searchInput.value = '';
      performSearch('');
    }
    return wasPicker;
  }

  return {
    id: 'elements',
    title: 'Elements',
    icon: 'elements',
    el: panel,
    onConnect,
    onDisconnect,
    onActivate,
    onDeactivate,
    cancel,
    startPicker,
    stopPicker,
    get selectedNode() { return selected; }
  };
}
