/**
 * Bridge script injected into sandboxed iframe srcdoc for plugin full-document panels.
 *
 * Responsibilities:
 * 1. Intercept clicks on [data-action] elements and postMessage to parent
 * 2. Report document height for auto-sizing via ResizeObserver + fallback interval
 */

const IFRAME_BRIDGE_SCRIPT =
  `
<script>
(function() {
  // --- Action bridge ---
  document.addEventListener("click", function(e) {
    var target = e.target;
    while (target && target !== document.body) {
      if (target.dataset && target.dataset.action) {
        e.preventDefault();
        var actionName = target.dataset.action;
        var data = {};
        for (var key in target.dataset) {
          if (key !== "action") {
            data[key] = target.dataset[key];
          }
        }
        parent.postMessage({
          type: "commune-plugin-action",
          action: actionName,
          data: data
        }, "*");
        return;
      }
      target = target.parentElement;
    }
  }, true);

  // --- Resize bridge ---
  var stopTime = Date.now() + 10000;

  function reportHeight() {
    var h = document.documentElement.scrollHeight;
    parent.postMessage({ type: "commune-plugin-resize", height: h }, "*");
  }

  // Report on load
  reportHeight();

  // ResizeObserver for dynamic content
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(function() { reportHeight(); }).observe(document.documentElement);
  }

  // Fallback interval for content that loads asynchronously (e.g. map tiles)
  var interval = setInterval(function() {
    reportHeight();
    if (Date.now() > stopTime) clearInterval(interval);
  }, 500);
})();
<` + `/script>`;

/**
 * Permissive CSP for sandboxed iframe content.
 * Safe because the iframe has sandbox="allow-scripts" (no allow-same-origin),
 * giving it an opaque origin that can't access parent cookies, localStorage, or DOM.
 * Needed so inline scripts (bridge + plugin JS like Leaflet) aren't blocked by the
 * parent page's CSP script-src 'self'.
 */
const IFRAME_CSP_META =
  "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src * 'unsafe-inline' 'unsafe-eval' data: blob:; img-src * data: blob:;\">";

/**
 * Inject a permissive CSP meta tag and the bridge script into a full HTML document.
 * CSP meta goes after <head> (or prepended if no <head>).
 * Bridge script goes before </body> (or appended if no </body>).
 */
export function prepareSrcdoc(html: string): string {
  // 1. Inject CSP meta tag
  const lower = html.toLowerCase();
  const headIndex = lower.indexOf("<head>");
  let result: string;
  if (headIndex !== -1) {
    const insertPoint = headIndex + "<head>".length;
    result =
      html.slice(0, insertPoint) + IFRAME_CSP_META + html.slice(insertPoint);
  } else {
    result = IFRAME_CSP_META + html;
  }

  // 2. Inject bridge script
  const closingBodyIndex = result.toLowerCase().lastIndexOf("</body>");
  if (closingBodyIndex !== -1) {
    return (
      result.slice(0, closingBodyIndex) +
      IFRAME_BRIDGE_SCRIPT +
      result.slice(closingBodyIndex)
    );
  }
  return result + IFRAME_BRIDGE_SCRIPT;
}
