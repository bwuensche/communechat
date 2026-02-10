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
 * Inject the bridge script into a full HTML document string.
 * Inserts before </body> if present, otherwise appends to the end.
 */
export function prepareSrcdoc(html: string): string {
  const closingBodyIndex = html.toLowerCase().lastIndexOf("</body>");
  if (closingBodyIndex !== -1) {
    return (
      html.slice(0, closingBodyIndex) +
      IFRAME_BRIDGE_SCRIPT +
      html.slice(closingBodyIndex)
    );
  }
  return html + IFRAME_BRIDGE_SCRIPT;
}
