// Just after a deploy, a page can ask for a script file that is gone, or that has not
// reached every Cloudflare location yet. Loading the page again fixes both, so do that a
// few times before giving up. Separate from the app, because the app may not start at all.
(function () {
  var KEY = 'locations-recover';
  var WAITS = [0, 3000, 8000, 15000];
  var WINDOW_MS = 120000;
  var waiting = false;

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
      setTimeout(function () {
        location.reload();
      }, WAITS[tries.length]);
    } catch (e) {
      // Storage is blocked, so there is no way to count tries. Never risk a loop.
    }
  }

  // A page the app opens later, such as Insights.
  addEventListener('vite:preloadError', recover);
  // The app's own main file.
  addEventListener(
    'error',
    function (event) {
      var el = event.target;
      if (el && el.tagName === 'SCRIPT' && el.type === 'module') recover();
    },
    true,
  );
})();
