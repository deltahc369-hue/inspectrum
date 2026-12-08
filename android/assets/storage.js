(function () {
  function dump(name, storage) {
    var out = [name + ' (' + storage.length + ')'];
    if (storage.length === 0) out.push('  (kosong)');
    for (var i = 0; i < storage.length; i++) {
      var key = storage.key(i);
      var value = storage.getItem(key);
      out.push('  ' + key + ' = ' + String(value === null ? '' : value).slice(0, 180));
    }
    return out.join('\n');
  }

  try {
    var parts = [];
    parts.push('Halaman: ' + location.href);
    parts.push('Judul  : ' + (document.title || '(tanpa judul)'));
    parts.push('');
    parts.push(dump('localStorage', window.localStorage));
    parts.push('');
    parts.push(dump('sessionStorage', window.sessionStorage));
    parts.push('');
    parts.push('Cookie (JavaScript):');
    parts.push(document.cookie ? document.cookie : '(tidak ada / HttpOnly)');
    return parts.join('\n');
  } catch (error) {
    return 'Tidak dapat membaca storage: ' + (error && error.message ? error.message : error);
  }
})()
