// Syntax highlighting with highlight.js (F004c)
// Registers commonly-used languages for code block highlighting

import hljs from "highlight.js/lib/core";

// Import commonly-used languages
import javascript from "highlight.js/lib/languages/javascript";
import typescript from "highlight.js/lib/languages/typescript";
import python from "highlight.js/lib/languages/python";
import css from "highlight.js/lib/languages/css";
import json from "highlight.js/lib/languages/json";
import bash from "highlight.js/lib/languages/bash";
import sql from "highlight.js/lib/languages/sql";
import xml from "highlight.js/lib/languages/xml";
import rust from "highlight.js/lib/languages/rust";
import go from "highlight.js/lib/languages/go";

// Register languages
hljs.registerLanguage("javascript", javascript);
hljs.registerLanguage("typescript", typescript);
hljs.registerLanguage("python", python);
hljs.registerLanguage("css", css);
hljs.registerLanguage("json", json);
hljs.registerLanguage("bash", bash);
hljs.registerLanguage("sql", sql);
hljs.registerLanguage("xml", xml);
hljs.registerLanguage("rust", rust);
hljs.registerLanguage("go", go);

// Register common aliases
hljs.registerAliases(["js", "jsx"], { languageName: "javascript" });
hljs.registerAliases(["ts", "tsx"], { languageName: "typescript" });
hljs.registerAliases(["py"], { languageName: "python" });
hljs.registerAliases(["sh", "shell", "zsh"], { languageName: "bash" });
hljs.registerAliases(["html", "htm"], { languageName: "xml" });
hljs.registerAliases(["rs"], { languageName: "rust" });

/**
 * Highlight code with a specified language.
 * Returns highlighted HTML or null if the language is not supported.
 */
export function highlightCode(code: string, language: string): string | null {
  const lang = language.toLowerCase().trim();
  if (!lang) return null;

  try {
    const result = hljs.highlight(code, { language: lang });
    return result.value;
  } catch {
    // Language not registered or other error
    return null;
  }
}
