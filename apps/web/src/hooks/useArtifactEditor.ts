// F063: useArtifactEditor hook
//
// Manages the CodeMirror 6 editor lifecycle for the ArtifactEditor component.
// - Lazy-loads CodeMirror modules via dynamic import() to keep initial bundle size down (ADR-015)
// - Tracks dirty state (content differs from original)
// - Binds Cmd/Ctrl+S for save
// - Runs a lock heartbeat every ~20s while mounted
// - Sends `artifact:heartbeat` WS message

import { useRef, useState, useCallback, useEffect } from "react";
import { useWebSocketStore } from "../stores/websocket";
import { useArtifactStore } from "../stores/artifacts";

// CodeMirror type stubs — the real types come from lazy import
// We only reference EditorView by ref so the TypeScript compile works.
type EditorView = import("@codemirror/view").EditorView;
type ArtifactType = "text" | "markdown" | "json";

interface UseArtifactEditorOptions {
  /** The initial content to place in the editor */
  initialContent: string;
  /** Artifact type controls language mode */
  type: ArtifactType;
  /** Artifact ID — used for WS heartbeat messages */
  artifactId: string;
  /** Called when Cmd/Ctrl+S is pressed or save() is invoked */
  onSave: (content: string) => void;
  /** Called when Esc is pressed or cancel() is invoked */
  onCancel: () => void;
  /** Whether the editor is currently active (mounted); false suppresses heartbeat */
  isActive?: boolean;
}

interface UseArtifactEditorReturn {
  /** Attach to the container div that CodeMirror should mount into */
  editorContainerRef: React.RefObject<HTMLDivElement | null>;
  /** True when current content differs from the last-saved baseline */
  dirty: boolean;
  /** Current content from the editor */
  getContent: () => string;
  /** Programmatically trigger save */
  save: () => void;
  /** Programmatically cancel / close */
  cancel: () => void;
  /** Replace editor content (e.g. for version preview) */
  setContent: (content: string) => void;
  /** Reset the dirty baseline to the given content (or current content). */
  markSaved: (content?: string) => void;
  /** Whether the preview pane is visible (markdown only) */
  previewVisible: boolean;
  /** Toggle markdown preview */
  togglePreview: () => void;
  /** Current content string (for preview rendering) */
  currentContent: string;
  /** True while CodeMirror is loading */
  editorLoading: boolean;
  editorError: string | null;
}

const HEARTBEAT_INTERVAL_MS = 20_000;

export function useArtifactEditor({
  initialContent,
  type,
  artifactId,
  onSave,
  onCancel,
  isActive = true,
}: UseArtifactEditorOptions): UseArtifactEditorReturn {
  const editorContainerRef = useRef<HTMLDivElement | null>(null);
  const editorViewRef = useRef<EditorView | null>(null);
  // Baseline that dirty is measured against. Starts at initialContent and
  // advances to the saved content after each successful save so the editor
  // can clear the dirty indicator without remounting CodeMirror.
  const baselineRef = useRef(initialContent);
  const [dirty, setDirty] = useState(false);
  const [currentContent, setCurrentContent] = useState(initialContent);
  const [previewVisible, setPreviewVisible] = useState(false);
  const [editorLoading, setEditorLoading] = useState(true);
  const [editorError, setEditorError] = useState<string | null>(null);

  // Keep refs for latest callbacks to avoid stale closures in effects
  const onSaveRef = useRef(onSave);
  const onCancelRef = useRef(onCancel);
  useEffect(() => {
    onSaveRef.current = onSave;
  }, [onSave]);
  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);

  // -------------------------------------------------------------------------
  // CodeMirror lazy mount
  // -------------------------------------------------------------------------

  useEffect(() => {
    if (!editorContainerRef.current) return;

    let destroyed = false;

    async function mountEditor() {
      setEditorLoading(true);
      try {
        const [
          { EditorView, keymap, placeholder },
          { EditorState },
          { defaultKeymap, history, historyKeymap, indentWithTab },
          { lineNumbers, highlightActiveLineGutter, highlightActiveLine },
        ] = await Promise.all([
          import("@codemirror/view"),
          import("@codemirror/state"),
          import("@codemirror/commands"),
          import("@codemirror/view"),
        ]);

        if (destroyed || !editorContainerRef.current) return;

        // Language-specific extensions (lazy-loaded per type)
        const langExtensions: import("@codemirror/state").Extension[] = [];
        if (type === "markdown") {
          const { markdown } = await import("@codemirror/lang-markdown");
          langExtensions.push(markdown());
        } else if (type === "json") {
          const [{ json }, { linter, lintGutter }] = await Promise.all([
            import("@codemirror/lang-json"),
            import("@codemirror/lint"),
          ]);
          langExtensions.push(json(), linter(jsonLinterSource), lintGutter());
        }

        if (destroyed || !editorContainerRef.current) return;

        // Custom theme using design tokens (via CSS variables)
        const communeTheme = EditorView.theme({
          "&": {
            height: "100%",
            fontFamily: "var(--font-mono)",
            fontSize: "var(--text-sm)",
            lineHeight: "var(--leading-relaxed)",
            background: "var(--color-bg-base)",
            color: "var(--color-text-primary)",
          },
          ".cm-content": {
            caretColor: "var(--color-interactive-default)",
            padding: "var(--space-3) 0",
          },
          "&.cm-focused .cm-cursor": {
            borderLeftColor: "var(--color-interactive-default)",
          },
          "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": {
            background: "rgba(var(--color-primary-500-rgb), 0.22)",
          },
          ".cm-activeLine": {
            background: "rgba(var(--color-primary-500-rgb), 0.06)",
          },
          ".cm-gutters": {
            background: "var(--color-bg-base)",
            color: "var(--color-text-muted)",
            borderRight: "1px solid var(--color-border-subtle)",
            minWidth: "48px",
          },
          ".cm-gutterElement": {
            paddingLeft: "var(--space-3)",
            paddingRight: "var(--space-3)",
          },
          ".cm-activeLineGutter": {
            background: "rgba(var(--color-primary-500-rgb), 0.06)",
            color: "var(--color-text-secondary)",
          },
          // Lint gutter
          ".cm-gutter.cm-lint-gutter": {
            width: "16px",
          },
          // Syntax highlighting via CSS variables
          ".tok-keyword": { color: "var(--color-syntax-keyword)" },
          ".tok-string": { color: "var(--color-syntax-string)" },
          ".tok-number": { color: "var(--color-syntax-number)" },
          ".tok-comment": {
            color: "var(--color-syntax-comment)",
            fontStyle: "italic",
          },
          ".tok-propertyName": { color: "var(--color-syntax-property)" },
          ".tok-punctuation": { color: "var(--color-syntax-punctuation)" },
          ".tok-heading": {
            color: "var(--color-syntax-heading)",
            fontWeight: "var(--font-semibold)",
          },
          // Lint markers
          ".cm-lintRange-error": {
            backgroundImage: "none",
            textDecoration: "underline wavy var(--color-error-400)",
          },
          ".cm-lintRange-warning": {
            backgroundImage: "none",
            textDecoration: "underline wavy var(--color-warning-400)",
          },
          ".cm-diagnosticText": {
            fontFamily: "var(--font-mono)",
            fontSize: "var(--text-xs)",
          },
        });

        const saveKeymap = keymap.of([
          {
            key: "Mod-s",
            run: (view) => {
              onSaveRef.current(view.state.doc.toString());
              return true;
            },
          },
          {
            key: "Escape",
            run: () => {
              onCancelRef.current();
              return true;
            },
          },
        ]);

        const updateListener = EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            const newContent = update.state.doc.toString();
            setDirty(newContent !== baselineRef.current);
            setCurrentContent(newContent);
          }
        });

        const state = EditorState.create({
          doc: initialContent,
          extensions: [
            lineNumbers(),
            highlightActiveLineGutter(),
            highlightActiveLine(),
            history(),
            keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
            saveKeymap,
            updateListener,
            communeTheme,
            placeholder("Start typing…"),
            ...langExtensions,
            EditorView.lineWrapping,
          ],
        });

        const view = new EditorView({
          state,
          parent: editorContainerRef.current!,
        });

        editorViewRef.current = view;

        // Focus the editor on mount
        view.focus();

        setEditorLoading(false);
      } catch (err) {
        if (!destroyed) {
          setEditorError(
            err instanceof Error
              ? `Failed to load editor: ${err.message}`
              : "Failed to load editor",
          );
          setEditorLoading(false);
        }
      }
    }

    void mountEditor();

    return () => {
      destroyed = true;
      editorViewRef.current?.destroy();
      editorViewRef.current = null;
    };
    // We intentionally only run this on mount. initialContent changes are
    // handled via setContent(); type changes would require remount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, artifactId]);

  // -------------------------------------------------------------------------
  // Lock heartbeat — sends WS message every 20s while editor is active
  // -------------------------------------------------------------------------

  useEffect(() => {
    if (!isActive) return;

    const send = useWebSocketStore.getState().send;
    const refreshEditLockTTL = useArtifactStore.getState().refreshEditLockTTL;

    const fireHeartbeat = () => {
      const sent = send({ type: "artifact:heartbeat", artifactId });
      // Heartbeat is fire-and-forget over WS; optimistically bump the local
      // `expiresAt` so the countdown chip reflects the extension instead of
      // ticking to 0 while the server-side TTL is healthy. If the WS send
      // failed, we leave the local TTL alone — the countdown will surface
      // the impending loss so the user can save before the lock expires.
      if (sent) refreshEditLockTTL(artifactId);
    };

    const intervalId = setInterval(fireHeartbeat, HEARTBEAT_INTERVAL_MS);

    return () => clearInterval(intervalId);
  }, [isActive, artifactId]);

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  const getContent = useCallback((): string => {
    return editorViewRef.current?.state.doc.toString() ?? currentContent;
  }, [currentContent]);

  const save = useCallback(() => {
    const content = getContent();
    onSaveRef.current(content);
  }, [getContent]);

  const cancel = useCallback(() => {
    onCancelRef.current();
  }, []);

  const setContent = useCallback((content: string) => {
    const view = editorViewRef.current;
    if (!view) {
      setCurrentContent(content);
      return;
    }
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: content },
    });
    setDirty(content !== baselineRef.current);
    setCurrentContent(content);
  }, []);

  const markSaved = useCallback((content?: string) => {
    const next =
      content ?? editorViewRef.current?.state.doc.toString() ?? currentContent;
    baselineRef.current = next;
    setDirty(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const togglePreview = useCallback(() => {
    setPreviewVisible((v) => !v);
  }, []);

  return {
    editorContainerRef,
    dirty,
    getContent,
    save,
    cancel,
    setContent,
    markSaved,
    previewVisible,
    togglePreview,
    currentContent,
    editorLoading,
    editorError,
  };
}

// -------------------------------------------------------------------------
// JSON linter source for CodeMirror
// -------------------------------------------------------------------------

function jsonLinterSource(
  view: import("@codemirror/view").EditorView,
): import("@codemirror/lint").Diagnostic[] {
  const content = view.state.doc.toString().trim();
  if (!content) return [];
  try {
    JSON.parse(content);
    return [];
  } catch (e) {
    const err = e as SyntaxError;
    // Attempt to find the approximate position of the error.
    // JSON.parse errors include a position in modern runtimes.
    const match = err.message.match(/position (\d+)/);
    const pos = match ? parseInt(match[1]!, 10) : 0;
    const safePos = Math.min(pos, view.state.doc.length);
    return [
      {
        from: safePos,
        to: Math.min(safePos + 1, view.state.doc.length),
        severity: "warning",
        message: err.message,
      },
    ];
  }
}
