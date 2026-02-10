// Hook for plugin iframe postMessage handling
// Listens for messages from sandboxed iframe plugin panels

import { useEffect, useState, type RefObject } from "react";
import { usePluginsStore } from "../stores/plugins";

const DEFAULT_HEIGHT = 200;
const MAX_HEIGHT = 10000;

/**
 * Listens for postMessage events from a sandboxed plugin iframe.
 * Routes action messages to panelAction and resize messages to height state.
 */
export function usePluginIframeHandler(
  serverId: string,
  panelId: string,
  iframeRef: RefObject<HTMLIFrameElement | null>,
): { iframeHeight: number } {
  const panelAction = usePluginsStore((s) => s.panelAction);
  const [iframeHeight, setIframeHeight] = useState(DEFAULT_HEIGHT);

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;

    const handleMessage = (event: MessageEvent) => {
      // Validate source — can't check origin because srcdoc origin is "null"
      if (event.source !== iframe.contentWindow) return;

      const { data } = event;
      if (!data || typeof data !== "object" || typeof data.type !== "string") {
        return;
      }

      if (data.type === "commune-plugin-action") {
        const action = data.action;
        const payload = data.data;
        if (typeof action === "string") {
          panelAction(serverId, panelId, action, payload ?? {});
        }
      } else if (data.type === "commune-plugin-resize") {
        const h = Number(data.height);
        if (Number.isFinite(h) && h >= 0) {
          setIframeHeight(Math.min(h, MAX_HEIGHT));
        }
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [serverId, panelId, iframeRef, panelAction]);

  return { iframeHeight };
}
