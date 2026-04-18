// Chat-optimized markdown renderer using markdown-to-jsx (F004c)
// Handles: headings, lists, bold, italic, code blocks with syntax highlighting,
// images, links, tables, and @mentions

import { useMemo } from "react";
import Markdown from "markdown-to-jsx";
import type { MarkdownToJSX } from "markdown-to-jsx";
import { highlightCode } from "../../../lib/syntax-highlight";
import styles from "./ChatMarkdown.module.css";

interface ChatMarkdownProps {
  content: string;
  className?: string;
}

/**
 * Pre-process message text: escape raw HTML outside code spans (prevents
 * markdown-to-jsx from calling createElement with invalid tag names like
 * "!DOCTYPE"), then inject @mention spans.
 */
function preprocessContent(text: string): string {
  const codeBlocks: string[] = [];
  const inlineCodes: string[] = [];

  // Extract fenced code blocks
  let processed = text.replace(/```(\w*)\n?([\s\S]*?)```/g, (match) => {
    const i = codeBlocks.length;
    codeBlocks.push(match);
    return `\x00CB${i}\x00`;
  });

  // Extract inline code
  processed = processed.replace(/`([^`]+)`/g, (match) => {
    const i = inlineCodes.length;
    inlineCodes.push(match);
    return `\x00IC${i}\x00`;
  });

  // Escape raw HTML tags outside code to prevent createElement errors
  processed = processed.replace(/</g, "&lt;");

  // Replace @everyone / @all mass mentions first using placeholders.
  // Preserve the original keyword (case-insensitive match) so it renders
  // as the author typed it.
  const massPlaceholderPrefix = "\x00EV";
  const massKeywords: string[] = [];
  processed = processed.replace(/@(everyone|all)\b/gi, (_match, keyword) => {
    const i = massKeywords.length;
    massKeywords.push(keyword);
    return `${massPlaceholderPrefix}${i}\x00`;
  });

  // Replace @username (spans injected after escaping, so they stay as HTML)
  processed = processed.replace(
    /@([a-zA-Z0-9_]+)/g,
    '<span class="mention">@$1</span>',
  );

  // Restore @everyone / @all mass mentions
  for (let i = 0; i < massKeywords.length; i++) {
    processed = processed.replace(
      `${massPlaceholderPrefix}${i}\x00`,
      `<span class="mention mention-everyone">@${massKeywords[i]}</span>`,
    );
  }

  // Restore inline code
  for (let i = 0; i < inlineCodes.length; i++) {
    processed = processed.replace(`\x00IC${i}\x00`, inlineCodes[i]!);
  }

  // Restore code blocks
  for (let i = 0; i < codeBlocks.length; i++) {
    processed = processed.replace(`\x00CB${i}\x00`, codeBlocks[i]!);
  }

  return processed;
}

/**
 * Code block wrapper (pre element override).
 * Adds language label badge when a language is specified.
 */
function PreBlock({ children, ...rest }: React.ComponentProps<"pre">) {
  const child = children as React.ReactElement<{ className?: string }>;
  const lang =
    child?.props?.className
      ?.split(" ")
      .find((c: string) => c.startsWith("lang-"))
      ?.slice(5) || "";

  if (lang) {
    return (
      <div className="code-block-wrapper">
        <span className="code-block-lang">{lang}</span>
        <pre className="code-block" {...rest}>
          {children}
        </pre>
      </div>
    );
  }

  return (
    <pre className="code-block" {...rest}>
      {children}
    </pre>
  );
}

/**
 * Code element override.
 * Handles both inline code and fenced code blocks with syntax highlighting.
 */
function CodeBlock({
  children,
  className,
  ...rest
}: React.ComponentProps<"code">) {
  const lang =
    typeof className === "string"
      ? (className
          .split(" ")
          .find((c) => c.startsWith("lang-"))
          ?.slice(5) ?? "")
      : "";

  // Fenced code block with language — apply syntax highlighting
  if (lang) {
    const codeStr = String(children).replace(/\n$/, "");
    const highlighted = highlightCode(codeStr, lang);
    if (highlighted) {
      return (
        <code
          className={className}
          dangerouslySetInnerHTML={{ __html: highlighted }}
        />
      );
    }
    return (
      <code className={className} {...rest}>
        {children}
      </code>
    );
  }

  // Inline code
  return (
    <code className="inline-code" {...rest}>
      {children}
    </code>
  );
}

/**
 * Allowlist of URL schemes safe to render as live links.
 * Any href that does not match is rendered as inert text to prevent
 * javascript:, vbscript:, data: and other dangerous scheme injection.
 */
const SAFE_URL_PATTERN = /^(https?:|mailto:|tel:|#|\/)/i;

/**
 * Link override that validates href before rendering an anchor.
 * Dangerous schemes (javascript:, vbscript:, data:, etc.) are replaced
 * with an inert <span> so the visible text is preserved but no navigation
 * can occur.
 */
function SafeLink({ href, children, ...props }: React.ComponentProps<"a">) {
  const trimmedHref = href?.trim();
  if (trimmedHref && !SAFE_URL_PATTERN.test(trimmedHref)) {
    return (
      <span
        className={styles.blockedLink}
        {...(props as React.ComponentProps<"span">)}
      >
        {children}
      </span>
    );
  }
  return (
    <a
      href={trimmedHref}
      target="_blank"
      rel="noopener noreferrer"
      className="message-link"
      {...props}
    >
      {children}
    </a>
  );
}

/** Static markdown-to-jsx options (avoids re-creation on every render) */
const markdownOptions: MarkdownToJSX.Options = {
  overrides: {
    pre: { component: PreBlock },
    code: { component: CodeBlock },
    a: { component: SafeLink },
    img: {
      props: {
        loading: "lazy" as const,
      },
    },
  },
};

export function ChatMarkdown({ content, className }: ChatMarkdownProps) {
  const processed = useMemo(() => preprocessContent(content), [content]);

  return (
    <Markdown
      className={`${styles.root}${className ? ` ${className}` : ""}`}
      options={markdownOptions}
    >
      {processed}
    </Markdown>
  );
}
