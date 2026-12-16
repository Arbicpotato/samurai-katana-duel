/**
 * Lobby QR loader - deliberately independent of Three.js / the game engine,
 * so the pairing QR codes always appear even if the 3D engine fails to load.
 * Also shows a visible error if the game engine does not start.
 */
(function () {
  function $(id) { return document.getElementById(id); }

  function showBanner(msg) {
    var overlay = $('pairing-overlay');
    if (!overlay || $('engine-error-banner')) return;
    var d = document.createElement('div');
    d.id = 'engine-error-banner';
    d.style.cssText = 'margin:8px 0 14px;padding:10px 18px;border-radius:8px;background:#7f1d1d;' +
      'border:1px solid #f87171;color:#fee2e2;font-size:14px;text-align:center;max-width:760px;';
    d.textContent = msg;
    overlay.insertBefore(d, overlay.firstChild);
  }
  window.showEngineError = function () {
    showBanner('Game engine failed to load. Make sure public/js/lib/three.module.js AND three.core.js both exist, ' +
      'then restart the server and press Ctrl+F5. (Press F12 to see the exact error.)');
  };

  function loadQr(img, url) {
    if (!img) return;
    var tries = 0;
    img.onerror = function () {
      if (tries++ < 3) setTimeout(function () { img.src = '/api/qr?text=' + encodeURIComponent(url) + '&t=' + Date.now(); }, 800);
    };
    img.src = '/api/qr?text=' + encodeURIComponent(url);
  }

  async function init() {
    var base = location.protocol + '//' + (location.host || 'localhost:3000');
    var ip = location.hostname || '127.0.0.1';
    try {
      var res = await fetch('/api/server-info', { cache: 'no-store' });
      var info = await res.json();
      ip = info.primaryIp;
      base = info.httpsUrl || info.httpUrl;
      if ($('room-code-tag')) $('room-code-tag').textContent = info.roomCode;
    } catch (e) { console.warn('server-info failed, using page address for QR', e); }
    if ($('wifi-ip-tag')) $('wifi-ip-tag').textContent = ip;

    [1, 2].forEach(function (n) {
      var url = base + '/controller.html?slot=' + n;
      if ($('p' + n + '-direct-url')) $('p' + n + '-direct-url').textContent = url;
      loadQr($('p' + n + '-qr'), url);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  // If the game engine has not started a few seconds after load, say so on screen.
  window.addEventListener('load', function () {
    setTimeout(function () {
      if (!window.samuraiGame) showBanner('The game engine did not start. Press F12 and check the Console for the error, ' +
        'or confirm three.core.js is in public/js/lib/.');
    }, 3500);
  });
})();
