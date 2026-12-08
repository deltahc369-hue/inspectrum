(function () {
  if (window.__ibPickerOff) {
    try { window.__ibPickerOff(); } catch (error) {}
  }

  var box = document.createElement('div');
  var hint = document.createElement('div');
  var style = document.createElement('style');
  style.textContent =
    '.__ibBox{position:fixed;z-index:2147483646;pointer-events:none;border:2px solid #4c8dff;' +
    'background:rgba(76,141,255,.18);box-sizing:border-box;border-radius:2px;transition:left .04s,top .04s,width .04s,height .04s}' +
    '.__ibHint{position:fixed;z-index:2147483647;left:0;right:0;top:0;pointer-events:none;background:#4c8dff;' +
    'color:#fff;font:600 12px sans-serif;padding:8px 12px;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,.35)}';

  box.className = '__ibBox';
  hint.className = '__ibHint';
  hint.textContent = 'Ketuk elemen yang ingin diperiksa';
  document.documentElement.appendChild(style);
  document.documentElement.appendChild(box);
  document.documentElement.appendChild(hint);

  var current = null;

  function draw(el) {
    if (!el || el === box || el === hint || el === style) return;
    current = el;
    var r = el.getBoundingClientRect();
    box.style.left = r.left + 'px';
    box.style.top = r.top + 'px';
    box.style.width = r.width + 'px';
    box.style.height = r.height + 'px';
    box.style.display = 'block';
  }

  function move(event) {
    var el = null;
    if (event.touches && event.touches.length) {
      el = document.elementFromPoint(event.touches[0].clientX, event.touches[0].clientY);
    } else {
      el = event.target;
    }
    draw(el);
  }

  function selectorFor(el) {
    var parts = [];
    var node = el;
    while (node && node.nodeType === 1 && parts.length < 10) {
      var part = node.tagName.toLowerCase();
      if (node.id) {
        part += '#' + node.id;
        parts.unshift(part);
        break;
      }
      if (node.className && typeof node.className === 'string') {
        var classes = node.className.trim().split(/\s+/).slice(0, 2);
        if (classes.length && classes[0]) part += '.' + classes.join('.');
      }
      parts.unshift(part);
      node = node.parentElement;
    }
    return parts.join(' > ');
  }

  function info(el) {
    var r = el.getBoundingClientRect();
    var cs = window.getComputedStyle ? window.getComputedStyle(el) : null;
    var attrs = {};
    for (var i = 0; i < el.attributes.length; i++) {
      attrs[el.attributes[i].name] = el.attributes[i].value;
    }
    var styles = {};
    if (cs) {
      var keys = ['display', 'position', 'width', 'height', 'color', 'backgroundColor',
        'fontFamily', 'fontSize', 'fontWeight', 'margin', 'padding', 'border', 'opacity'];
      for (var k = 0; k < keys.length; k++) styles[keys[k]] = cs[keys[k]];
    }
    return {
      tag: el.tagName.toLowerCase(),
      selector: selectorFor(el),
      attributes: attrs,
      outerHTML: (el.outerHTML || '').slice(0, 2500),
      text: (el.innerText || el.textContent || '').slice(0, 600),
      rect: { x: r.left, y: r.top, w: r.width, h: r.height },
      styles: styles
    };
  }

  function cleanup() {
    document.removeEventListener('mousemove', move, true);
    document.removeEventListener('touchmove', move, true);
    document.removeEventListener('click', pick, true);
    if (box.parentNode) box.parentNode.removeChild(box);
    if (hint.parentNode) hint.parentNode.removeChild(hint);
    if (style.parentNode) style.parentNode.removeChild(style);
    window.__ibPickerOff = null;
    current = null;
  }

  function pick(event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    var el = event && event.target ? event.target : current;
    if (!el || el === document.documentElement) el = current;
    if (!el || el === document.documentElement) {
      cleanup();
      return;
    }
    var data = info(el);
    cleanup();
    if (window.InspectBrowser && window.InspectBrowser.onPick) {
      window.InspectBrowser.onPick(JSON.stringify(data));
    }
  }

  window.__ibPickerOff = cleanup;
  document.addEventListener('mousemove', move, true);
  document.addEventListener('touchmove', move, true);
  document.addEventListener('click', pick, true);
  return 'picker aktif';
})()
