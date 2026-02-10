// Hook for plugin panel action event delegation
// Listens for clicks on elements with data-action attributes inside plugin panels

import { useEffect, type RefObject } from "react";
import { usePluginsStore } from "../stores/plugins";

/**
 * Adds click event delegation to a plugin panel content div.
 * When an element with `data-action` is clicked, collects all other
 * `data-*` attributes as a payload and calls the panel action endpoint.
 */
export function usePluginActionHandler(
  serverId: string,
  panelId: string,
  contentRef: RefObject<HTMLDivElement | null>,
): void {
  const panelAction = usePluginsStore((s) => s.panelAction);

  useEffect(() => {
    const container = contentRef.current;
    if (!container) return;

    const handleClick = (e: MouseEvent) => {
      // Walk up from the click target to find the nearest [data-action] element
      let target = e.target as HTMLElement | null;
      while (target && target !== container) {
        if (target.dataset && target.dataset.action) {
          e.preventDefault();

          const actionName = target.dataset.action;

          // Collect all other data-* attributes as payload
          const data: Record<string, string> = {};
          for (const [key, value] of Object.entries(target.dataset)) {
            if (key !== "action" && value !== undefined) {
              data[key] = value;
            }
          }

          panelAction(serverId, panelId, actionName, data);
          return;
        }
        target = target.parentElement;
      }
    };

    container.addEventListener("click", handleClick);
    return () => container.removeEventListener("click", handleClick);
  }, [serverId, panelId, contentRef, panelAction]);
}
