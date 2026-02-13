// Shared content renderer for plugin panels
// Renders full HTML documents in a sandboxed iframe, fragments via DOMPurify

import { useRef } from "react";
import { isFullHtmlDocument } from "../../lib/plugin-html-detect";
import { prepareSrcdoc } from "../../lib/iframe-bridge";
import { sanitizeHTML } from "../../lib/sanitize";
import { usePluginActionHandler } from "../../hooks/usePluginActionHandler";
import { usePluginIframeHandler } from "../../hooks/usePluginIframeHandler";

interface PluginPanelContentProps {
  content: string;
  serverId: string;
  panelId: string;
  htmlContentClassName?: string;
  /** When true, iframe fills its container height instead of using postMessage height */
  fillHeight?: boolean;
}

export function PluginPanelContent({
  content,
  serverId,
  panelId,
  htmlContentClassName,
  fillHeight,
}: PluginPanelContentProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const isDocument = isFullHtmlDocument(content);

  // Both hooks always called (Rules of Hooks); each no-ops when its ref is null
  usePluginActionHandler(serverId, panelId, contentRef);
  const { iframeHeight } = usePluginIframeHandler(serverId, panelId, iframeRef);

  if (isDocument) {
    return (
      <iframe
        ref={iframeRef}
        srcDoc={prepareSrcdoc(content)}
        sandbox="allow-scripts allow-same-origin"
        title={`Plugin panel: ${panelId}`}
        style={{
          width: "100%",
          height: fillHeight ? "100%" : `${iframeHeight}px`,
          border: "none",
        }}
      />
    );
  }

  return (
    <div
      ref={contentRef}
      className={htmlContentClassName}
      dangerouslySetInnerHTML={{ __html: sanitizeHTML(content) }}
    />
  );
}
