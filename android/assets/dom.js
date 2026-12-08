(function () {
  var lines = [];
  var visited = 0;
  var MAX_NODES = 700;

  function walk(node, depth) {
    if (!node || visited >= MAX_NODES) return;
    visited++;
    var pad = '';
    for (var i = 0; i < depth; i++) pad += '  ';

    if (node.nodeType === 1) {
      var tag = node.tagName.toLowerCase();
      var id = node.id ? '#' + node.id : '';
      var cls = '';
      if (node.className && typeof node.className === 'string') {
        var parts = node.className.trim().split(/\s+/).slice(0, 3);
        if (parts.length && parts[0]) cls = '.' + parts.join('.');
      }
      lines.push(pad + '<' + tag + id + cls + '>');
      if (depth < 4) {
        var kids = node.children;
        for (var k = 0; k < kids.length && k < 60; k++) {
          walk(kids[k], depth + 1);
        }
      }
    } else if (node.nodeType === 3) {
      var text = node.textContent.replace(/\s+/g, ' ').trim();
      if (text) lines.push(pad + '"' + text.slice(0, 110) + '"');
    }
  }

  try {
    walk(document.documentElement, 0);
    return lines.join('\n') || '(DOM kosong)';
  } catch (error) {
    return 'Gagal membaca DOM: ' + (error && error.message ? error.message : error);
  }
})()
