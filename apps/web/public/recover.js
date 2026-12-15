// For about 25 seconds after a deploy, Cloudflare answers some requests with the old version
// and some with the new one, so a page can ask for a file that isn't there. A page left open
// since before the deploy can too. Loading the page again fixes both, so do that a few times
// before giving up. Separate from the app, because the app may not start at all.
(function () {
  var KEY = 'locations-recover';
  var WAITS = [0, 5000, 10000, 20000, 20000];
  var WINDOW_MS = 120000;
  var waiting = false;

  /** Only when the app has not drawn anything, so nobody is left with a blank page. */
  function showUpdating() {
    var root = document.getElementById('root');
    if (!root || root.firstChild) return;
    var dark = document.documentElement.getAttribute('data-theme') !== 'light';
    root.textContent = 'Getting the latest version. This page will reload.';
    root.style.cssText = 'padding:2rem;font:16px/1.5 system-ui,sans-serif;text-align:center';
    document.body.style.background = dark ? '#0d1117' : '#f6f8fa';
    document.body.style.color = dark ? '#f0f6fc' : '#1f2328';
  }

  function recover() {
    if (waiting) return;
    try {
      var now = Date.now();
      var tries = JSON.parse(sessionStorage.getItem(KEY) || '[]').filter(function (t) {
        return now - t < WINDOW_MS;
      });
      if (tries.length >= WAITS.length) return; // Really missing: leave the error on screen.
      sessionStorage.setItem(KEY, JSON.stringify(tries.concat(now)));
      waiting = true;
      showUpdating();
      setTimeout(function () {
        location.reload();
      }, WAITS[tries.length]);
    } catch (e) {
      // Storage is blocked, so there is no way to count tries. Never risk a loop.
    }
  }

  // A page the app opens later, such as Insights.
  addEventListener('vite:preloadError', recover);
  // The app's own main script or stylesheet.
  addEventListener(
    'error',
    function (event) {
      var el = event.target;
      if (!el) return;
      var script = el.tagName === 'SCRIPT' && el.type === 'module';
      var styles = el.tagName === 'LINK' && el.rel === 'stylesheet';
      if (script || styles) recover();
    },
    true,
  );
})();
