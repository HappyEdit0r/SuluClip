/// Runs inside the website's pages, and only in the app. It changes nothing on the website. It tells the app two things:
/// that a file is being uploaded, and that someone pulls the page down to refresh it. (The website's pages scroll inside
/// a fixed frame, where the iPhone's own pull to refresh never starts.) And it keeps the page from zooming in on a text
/// field, which the iPhone does for small letters and never undoes. Zooming with two fingers still works.
enum PageScript {
    static let source = #"""
    (() => {
      const say = m => window.webkit.messageHandlers.sulubot.postMessage(m);

      addEventListener("DOMContentLoaded", () => {
        const size = document.querySelector("meta[name=viewport]");
        if (size && !/maximum-scale/.test(size.content)) size.content += ", maximum-scale=1";
      });

      let sending = 0;
      const send = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.send = function (body) {
        if (body instanceof Blob || body instanceof FormData) {
          say({uploads: ++sending});
          this.addEventListener("loadend", () => say({uploads: --sending}), {once: true});
        }
        return send.apply(this, arguments);
      };

      // may a pull start here? Not in something that scrolls and isn't at its top, and not on things that are dragged
      const skip = "dialog,textarea,select,canvas,video,iframe,input[type=range],[draggable=true],[contenteditable=true]";
      const free = (el, x, y) => {
        const all = new Set(document.elementsFromPoint(x, y));       // also what lies under a floating card
        for (let e = el; e && e.nodeType === 1; e = e.parentElement) all.add(e);
        return ![...all].some(e => e.scrollTop > 0 || e.matches(skip) || getComputedStyle(e).touchAction === "none");
      };
      let on = false, x = 0, y = 0, began = 0, pulled = 0;
      const quiet = {passive: true, capture: true};
      const stop = go => { if (pulled) say({pull: 0, go}); on = false; pulled = 0; };
      addEventListener("touchstart", e => {
        stop(false);
        const t = e.touches[0];
        x = t.clientX; y = t.clientY; began = e.timeStamp;
        on = e.touches.length === 1 && free(e.target, x, y);
      }, quiet);
      addEventListener("touchmove", e => {
        if (!on) return;
        if (e.touches.length > 1) return stop(false);
        const t = e.touches[0], dx = Math.abs(t.clientX - x), dy = t.clientY - y;
        if (!pulled) {
          if (dx < 10 && Math.abs(dy) < 10) return;
          // sideways, upwards, or held first (to select text): not a pull
          if (dy < dx * 1.5 || e.timeStamp - began > 600) { on = false; return; }
        }
        pulled = Math.max(dy, 1);
        say({pull: pulled});
      }, quiet);
      addEventListener("touchend", () => stop(true), quiet);
      addEventListener("touchcancel", () => stop(false), quiet);
    })();
    """#

    /// Asks the page the question a browser asks before leaving it: is something not saved yet?
    static let unsaved = #"""
    (() => { const e = new Event("beforeunload", {cancelable: true}); window.dispatchEvent(e); return e.defaultPrevented; })()
    """#
}
