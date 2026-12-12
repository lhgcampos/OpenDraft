// Set by main.tsx the moment it is about to mount React. Until then a
// thrown error or a rejected promise means the app never started, and
// the overlay below is the only way the user sees why. Afterwards it
// means something inside a running app went wrong — a failed export, a
// command the platform does not implement (issue #97) — and covering
// the editor with an unclosable overlay loses the writer's session and
// forces a force-quit. Past this flag the console is enough.
window.__odBooted = false;

// Catch fatal JS errors that prevent React from mounting.
// Shows a visible error overlay instead of a blank screen.
window.addEventListener('error', function(e) {
  // Also while runtime plugins load (src/plugins/runtimeLoader.ts): a
  // broken plugin is logged and skipped, it never stops the app.
  if (window.__odBooted || window.__odLoadingPlugins) return;
  var d = document.getElementById('_fatal');
  if (!d) {
    d = document.createElement('div');
    d.id = '_fatal';
    d.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:99999;background:#1a1a2e;color:#ff6b6b;font:14px/1.6 monospace;padding:40px;overflow:auto;white-space:pre-wrap;';
    d.innerHTML = '<h2 style="color:#fff;margin-bottom:12px;">OpenDraft failed to start</h2>';
    document.body.appendChild(d);
  }
  d.append(document.createTextNode('\n[ERROR] ' + (e.message || e) + '\n  at ' + (e.filename || '?') + ':' + (e.lineno || '?') + '\n'));
});
window.addEventListener('unhandledrejection', function(e) {
  if (window.__odBooted || window.__odLoadingPlugins) return;
  var d = document.getElementById('_fatal');
  if (!d) {
    d = document.createElement('div');
    d.id = '_fatal';
    d.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:99999;background:#1a1a2e;color:#ff6b6b;font:14px/1.6 monospace;padding:40px;overflow:auto;white-space:pre-wrap;';
    d.innerHTML = '<h2 style="color:#fff;margin-bottom:12px;">OpenDraft failed to start</h2>';
    document.body.appendChild(d);
  }
  var msg = e.reason ? (e.reason.stack || e.reason.message || String(e.reason)) : 'Unknown rejection';
  d.append(document.createTextNode('\n[UNHANDLED REJECTION] ' + msg + '\n'));
});
// Timeout: if nothing renders in 8 seconds, show a diagnostic
window._renderTimeout = setTimeout(function() {
  if (!document.getElementById('root').children.length) {
    var d = document.getElementById('_fatal');
    if (!d) {
      d = document.createElement('div');
      d.id = '_fatal';
      d.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:99999;background:#1a1a2e;color:#ff9f43;font:14px/1.6 monospace;padding:40px;overflow:auto;white-space:pre-wrap;';
      document.body.appendChild(d);
    }
    d.append(document.createTextNode('<h2 style="color:#fff;margin-bottom:12px;">OpenDraft: Loading timed out</h2>'));
    d.append(document.createTextNode('The app did not render within 8 seconds.\n'));
    d.append(document.createTextNode('Desktop bridge available: ' + !!window.openDraftDesktop + '\n'));
    d.append(document.createTextNode('User agent: ' + navigator.userAgent + '\n'));
    d.append(document.createTextNode('Location: ' + location.href + '\n'));
  }
}, 8000);
