(function () {
  var query = __QUERY__;
  if (window.__ibFindClear) {
    try { window.__ibFindClear(); } catch (error) {}
  }
  if (!query) return JSON.stringify({ query: '', count: 0, items: [] });

  var matches = [];
  var seen = [];
  var max = 100;

  function add(el) {
    if (!el || el.nodeType !== 1) return;
    if (seen.indexOf(el) >= 0) return;
    seen.push(el);
    matches.push(el);
  }

  try {
    var css = document.querySelectorAll(query);
    for (var c = 0; c < css.length && matches.length < max; c++) add(css[c]);
  } catch (error) {
    /* bukan selector CSS; lanjut pencarian teks/tag */
  }

  var key = query.toLowerCase().replace(/^[.#]/, '');
  key = key.replace(/^</, '').replace(/>$/, '').trim();
  if (matches.length === 0) {
    var all = document.querySelectorAll('*');
    for (var i = 0; i < all.length && matches.length < max; i++) {
      var el = all[i];
      var tag = el.tagName ? el.tagName.toLowerCase() : '';
      if (tag === key || tag.indexOf(key) >= 0) {
        add(el);
        continue;
      }
      if (el.id && el.id.toLowerCase().indexOf(key) >= 0) {
        add(el);
        continue;
      }
      if (el.className && typeof el.className === 'string' &&
          el.className.toLowerCase().indexOf(key) >= 0) {
        add(el);
        continue;
      }
      if (el.hasAttribute && el.hasAttribute(query)) {
        add(el);
        continue;
      }
      var text = (el.innerText || '').trim().toLowerCase();
      if (text && text.indexOf(key) >= 0 && el.children.length === 0) add(el);
    }
  }

  matches = matches.slice(0, max);

  var style = document.createElement('style');
  style.id = '__ibFindStyle';
  style.textContent =
    '.__ibFind{outline:2px solid #f3c969 !important;outline-offset:1px !important;' +
    'background:rgba(243,201,105,.12) !important}' +
    '.__ibFindCurrent{outline:3px solid #4c8dff !important;outline-offset:1px !important;' +
    'background:rgba(76,141,255,.22) !important}';
  document.documentElement.appendChild(style);

  for (var m = 0; m < matches.length; m++) matches[m].classList.add('__ibFind');

  function selectorFor(el) {
    var parts = [];
    var node = el;
    var guard = 0;
    while (node && node.nodeType === 1 && guard++ < 10) {
      var part = node.tagName.toLowerCase();
      if (node.id) {
        part += '#' + node.id;
        parts.unshift(part);
        break;
      }
      if (node.className && typeof node.className === 'string') {
        var raw = node.className.trim().split(/\s+/);
        var classes = [];
        for (var c = 0; c < raw.length && classes.length < 2; c++) {
          if (raw[c] && raw[c].indexOf('__ibFind') !== 0) classes.push(raw[c]);
        }
        if (classes.length) part += '.' + classes.join('.');
      }
      parts.unshift(part);
      node = node.parentElement;
    }
    return parts.join(' > ');
  }

  function focusMatch(index) {
    if (!matches[index]) return;
    for (var i = 0; i < matches.length; i++) {
      if (i === index) matches[i].classList.add('__ibFindCurrent');
      else matches[i].classList.remove('__ibFindCurrent');
    }
    try {
      matches[index].scrollIntoView({ block: 'center', inline: 'nearest' });
    } catch (error) {
      matches[index].scrollIntoView();
    }
  }

  window.__ibFindItems = matches;
  window.__ibFindFocus = focusMatch;
  window.__ibFindDetail = function (index) {
    var el = matches[index];
    if (!el || el.isConnected === false) return 'null';
    var attrs = {};
    for (var a = 0; a < el.attributes.length; a++) {
      attrs[el.attributes[a].name] = el.attributes[a].value;
    }
    var styles = {};
    var cs = window.getComputedStyle ? window.getComputedStyle(el) : null;
    if (cs) {
      var keys = ['display', 'position', 'width', 'height', 'color', 'backgroundColor',
        'fontFamily', 'fontSize', 'fontWeight', 'margin', 'padding', 'border', 'opacity'];
      for (var s = 0; s < keys.length; s++) styles[keys[s]] = cs[keys[s]];
    }
    var r = el.getBoundingClientRect();
    return JSON.stringify({
      tag: el.tagName.toLowerCase(),
      selector: selectorFor(el),
      attributes: attrs,
      outerHTML: (el.outerHTML || '').slice(0, 2500),
      text: (el.innerText || el.textContent || '').slice(0, 600),
      rect: { x: r.left, y: r.top, w: r.width, h: r.height },
      styles: styles
    });
  };
  window.__ibFindClear = function () {
    for (var i = 0; i < matches.length; i++) {
      matches[i].classList.remove('__ibFind');
      matches[i].classList.remove('__ibFindCurrent');
    }
    if (style.parentNode) style.parentNode.removeChild(style);
    window.__ibFindItems = null;
    window.__ibFindFocus = null;
    window.__ibFindDetail = null;
    window.__ibFindClear = null;
  };

  var items = [];
  for (var k = 0; k < matches.length; k++) {
    var item = matches[k];
    var rect = item.getBoundingClientRect();
    items.push({
      tag: item.tagName.toLowerCase(),
      selector: selectorFor(item),
      text: (item.innerText || '').trim().slice(0, 120),
      rect: { x: rect.left, y: rect.top, w: rect.width, h: rect.height }
    });
  }

  if (matches.length) focusMatch(0);
  return JSON.stringify({ query: query, count: matches.length, items: items });
})()
