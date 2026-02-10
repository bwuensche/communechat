// Shared content renderer for plugin panels
// Renders sanitized HTML fragments via DOMPurify

import { useRef } from "react";
import { sanitizeHTML } from "../../lib/sanitize";
import { usePluginActionHandler } from "../../hooks/usePluginActionHandler";

interface PluginPanelContentProps {
  content: string;
  serverId: string;
  panelId: string;
  htmlContentClassName?: string;
}

export function PluginPanelContent({
  content,
  serverId,
  panelId,
  htmlContentClassName,
}: PluginPanelContentProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  usePluginActionHandler(serverId, panelId, contentRef);

  return (
    <div
      ref={contentRef}
      className={htmlContentClassName}
      dangerouslySetInnerHTML={{ __html: sanitizeHTML(content) }}
    />
  );
}
