import { useMemo } from "react";
import { highlightCode } from "../../../lib/syntax-highlight";
import styles from "./ComponentBlocks.module.css";

interface CodeBlockProps {
  language?: string;
  code: string;
}

export function CodeBlock({ language, code }: CodeBlockProps) {
  const highlighted = useMemo(() => {
    if (language) {
      return highlightCode(code, language);
    }
    return null;
  }, [code, language]);

  return (
    <div className={styles.codeBlock}>
      <div className={styles.codeBlockWrapper}>
        {language && <span className={styles.codeBlockLang}>{language}</span>}
        {highlighted ? (
          <pre className={styles.codeBlockPre}>
            <code dangerouslySetInnerHTML={{ __html: highlighted }} />
          </pre>
        ) : (
          <pre className={styles.codeBlockPre}>
            <code>{code}</code>
          </pre>
        )}
      </div>
    </div>
  );
}
