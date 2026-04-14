# ADR-015: F063 Artifact Editor — Editor Library Choice

## Status

Proposed (F063 Phase 2 — design review)

## Context

F063 introduces an in-place editor for `text`, `markdown`, and `json` artifacts inside the `ArtifactViewer` modal. The feature spec asks for line numbers, syntax coloring, JSON-error highlighting, a Markdown preview toggle (reusing `ChatMarkdown`), Cmd/Ctrl+S save, dirty-state tracking, and — critically — an integration path toward Phase B's future CRDT-backed real-time collaborative editing.

The `apps/web` client already ships `markdown-to-jsx` (Markdown renderer), `highlight.js` (static syntax highlighting for code blocks), and `dompurify` (HTML sanitization). It does **not** ship any text editor library; the existing read-only viewer renders JSON via `JSON.stringify(...)` inside a `<pre>` block. This ADR decides which library to introduce for the editor.

The spec already names CodeMirror 6 as the intended choice, but that predates architectural review. This ADR validates the choice against alternatives and documents the reasoning so the decision survives future refactoring.

### Constraints

- **Bundle size**: `apps/web` has no explicit bundle budget enforced in CI, but adding >500 KB for an editor inside a side-panel feature would be disproportionate.
- **Token-driven theming**: all new UI must consume design-system CSS custom properties (`var(--color-*)`, `var(--font-*)`). Any editor theme must be configurable at the CSS level, not hard-coded to vendor colors.
- **Phase B compatibility**: Phase B will introduce CRDT editing (Yjs or Automerge). The Phase A choice must have a well-known CRDT binding so Phase B is a provider swap, not a rewrite.
- **Accessibility**: keyboard navigation, screen-reader compatibility, and focus management must be first-class.
- **Maintenance**: the library must be actively maintained and have a stable API surface.

## Decision

**Use CodeMirror 6.** Import only the subset needed for Phase A:

- `@codemirror/state` — document model and transaction API
- `@codemirror/view` — DOM rendering
- `@codemirror/commands` — standard editing keybindings
- `@codemirror/language` — language extension base
- `@codemirror/lang-markdown` — Markdown mode
- `@codemirror/lang-json` — JSON mode with inline error diagnostics

The editor is lazy-loaded via a dynamic `import()` inside the `ArtifactEditor` component so users who never click the Edit button don't pay the bundle cost. The theme is written against design-system CSS custom properties — no hard-coded colors.

### Sample Integration Shape

The following is illustrative only (not a prescription for file names or exact code). The implementing agent in Phase 4 will adapt it.

```typescript
// apps/web/src/hooks/useArtifactEditor.ts (illustrative)
import { useEffect, useRef, useState } from "react";

export function useArtifactEditor(options: {
  initialContent: string;
  language: "markdown" | "json" | "plaintext";
  onDirtyChange: (dirty: boolean) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<unknown | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Lazy-load CM6 so the editor chunk only ships when the user edits
      const [
        { EditorState },
        { EditorView, keymap, lineNumbers, highlightActiveLine },
        { markdown },
        { json, jsonParseLinter },
        { linter },
        { defaultKeymap, history, historyKeymap },
        { indentWithTab },
      ] = await Promise.all([
        import("@codemirror/state"),
        import("@codemirror/view"),
        import("@codemirror/lang-markdown"),
        import("@codemirror/lang-json"),
        import("@codemirror/lint"),
        import("@codemirror/commands"),
        import("@codemirror/commands"),
      ]);
      if (cancelled || !hostRef.current) return;

      const extensions = [
        lineNumbers(),
        highlightActiveLine(),
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        // Theme reads design-system tokens (illustrative only)
        EditorView.theme({
          "&": {
            color: "var(--color-text-primary)",
            backgroundColor: "var(--color-bg-muted)",
            fontFamily: "var(--font-mono)",
          },
          ".cm-content": { caretColor: "var(--color-primary-500)" },
          ".cm-gutters": {
            backgroundColor: "var(--color-bg-base)",
            color: "var(--color-text-muted)",
          },
        }),
      ];

      if (options.language === "markdown") extensions.push(markdown());
      if (options.language === "json") {
        extensions.push(json());
        extensions.push(linter(jsonParseLinter()));
      }

      const state = EditorState.create({
        doc: options.initialContent,
        extensions,
      });
      viewRef.current = new EditorView({ state, parent: hostRef.current });
      setReady(true);
    })();
    return () => {
      cancelled = true;
      (viewRef.current as { destroy?: () => void } | null)?.destroy?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps — stable config only
  }, [options.language]);

  return { hostRef, ready };
}
```

Real keybindings (Cmd+S), dirty tracking, lock heartbeat, and content reset-on-restore are layered on top of this foundation. They are specified in the Phase 3 design brief, not here.

## Consequences

### Positive

- **Smallest usable bundle footprint** in the code-editor category. The CM6 subset we need is roughly 80–120 KB gzipped, versus ~2–3 MB for Monaco. Lazy loading keeps the savings from affecting first paint.
- **Known CRDT path**. `y-codemirror.next` is the canonical Yjs binding for CM6 and is actively maintained. When Phase B lands, we drop in the binding and swap the content-source abstraction (see the Phase B readiness section of the F063 architecture review).
- **First-class accessibility**. CM6 ships with proper ARIA roles, focus management, and IME handling. We can layer additional `aria-labels` on the wrapper but we inherit the hard-won browser-compat work for free.
- **Token-aware theming via `EditorView.theme()`**. The CSS-in-JS API accepts `var(--*)` references, which means dark/light mode changes propagate automatically.
- **Modular extension system**. We can add language modes (e.g. `@codemirror/lang-yaml` if artifact types expand) one at a time without pulling in bundle bloat.
- **Markdown mode sits alongside our existing renderer**. CM6 handles the _editing_ surface; `ChatMarkdown` handles the _preview_ surface. No rendering logic duplication.

### Negative

- **One more third-party dependency** to track. CodeMirror 6 has a good security track record and a stable release cadence, but each new dependency is an audit surface.
- **Learning curve**. CM6's extension model is different from CM5 and from most other editors. Engineers new to the codebase will need a ramp.
- **Custom theme work**. Unlike Monaco, which ships VS Code themes, we have to write the theme from scratch. Phase 3 designer brief covers this, but it is concrete work.
- **Bundle growth over time**. If we start adding language modes without discipline, the bundle can grow. Mitigated by scoping the Phase A language list to `{plaintext, markdown, json}` and requiring an ADR update to add more.

### Neutral

- The editor is always lazy-loaded, so the first-paint impact is zero for viewers who never edit.
- Monaco would give richer IntelliSense-style features (hover info, autocomplete) but our artifact types don't need them — markdown and JSON are structurally simple.

## Alternatives Considered

### Alternative 1: Monaco Editor

- **Pros**: It's VS Code. Extremely rich feature set, strong TypeScript integration, familiar to any developer, theme-ready from VS Code ecosystem.
- **Cons**:
  - Baseline bundle ~2–3 MB minified+gzipped, even with tree-shaking and mode-splitting.
  - Heavy initialization — loading Monaco introduces a perceptible delay (150–400 ms on mid-range hardware) the first time an editor opens.
  - Web-worker-based tokenizer complicates CSP and service-worker setup.
  - CRDT integration path via `monaco-yjs` exists but is less mature than `y-codemirror.next`.
- **Why rejected**: Bundle cost is roughly 20× CodeMirror for a feature that edits markdown and JSON snippets. The DX benefit (IntelliSense for TypeScript) does not apply to our content types. Monaco would be the right choice for a full-featured code sandbox (e.g. a Commune code playground); it is too much for an artifact side-panel.

### Alternative 2: tiptap / ProseMirror

- **Pros**: Best-in-class rich-text editor; block-based schema; excellent React bindings; Yjs integration is production-grade (used by Notion, Craft, many others).
- **Cons**:
  - Structured document model is hostile to _plaintext_ and _JSON_ editing — users can't paste arbitrary text without the editor trying to interpret it as blocks.
  - Markdown authoring in tiptap typically means WYSIWYG-style editing (you type `**bold**` and see rendered bold). The wireframe shows **raw markdown with a side preview** — the opposite flow.
  - Adding a plaintext mode for `text` and `json` artifacts means shipping two editors, or working around tiptap's schema rigidity.
- **Why rejected**: The spec's explicit UX is "code editor with a preview toggle", not "WYSIWYG with a source toggle". Tiptap's strengths are misaligned with the need.

### Alternative 3: Plain `<textarea>`

- **Pros**: Zero dependencies. ~50 lines of component code. Native keyboard handling. Maximum accessibility compatibility.
- **Cons**:
  - No line numbers (the wireframe shows a gutter).
  - No syntax highlighting for markdown or JSON.
  - No inline JSON error diagnostics — the spec's acceptance criterion for this would require a parallel parse+error-overlay that reinvents a code editor poorly.
  - No language-aware undo (a single "undo" step clears the whole textarea).
- **Why rejected**: The acceptance criteria (line numbers, inline JSON errors, syntax coloring) force us to build editor infrastructure on top of textarea, which is strictly worse than adopting an editor library. This is the "roll your own" trap.

### Alternative 4: contentEditable + highlight.js

- **Pros**: The app already ships highlight.js and uses it via `apps/web/src/lib/syntax-highlight.ts` for read-only code blocks. Reusing it would save the CodeMirror bundle entirely.
- **Cons**:
  - `contentEditable` is notorious for cross-browser inconsistencies, IME composition bugs, and selection-preservation problems during re-render.
  - highlight.js re-tokenizes the entire content block on every keystroke, which is O(n) in content length and practically laggy beyond a few KB.
  - No line-number gutter, no JSON error diagnostics — same problem as Alternative 3.
  - Browser undo stack gets corrupted when we re-render highlighted HTML.
- **Why rejected**: contentEditable + highlight.js is a common anti-pattern for "I need a code editor but don't want a library". The engineering hours to make it reliable would exceed the cost of adopting CM6 once.

### Alternative 5: CodeMirror 5

- **Pros**: Older, extremely battle-tested, smaller bundle than CM6 in some configurations, drop-in themes.
- **Cons**: In maintenance mode; CM6 is the actively developed successor. Yjs integration is via a now-secondary binding. CM5's API is not modular in the same way as CM6.
- **Why rejected**: Starting a new feature on a maintenance-mode library is short-term thinking.

## References

- [Feature spec — F063](../features/f063-artifact-editor.md)
- [F063 architecture review](../reviews/f063-architecture-review.md) — full decision matrix
- [CodeMirror 6 reference](https://codemirror.net/docs/ref/)
- [y-codemirror.next — Yjs binding](https://github.com/yjs/y-codemirror.next)
- [Monaco size analysis, context](https://github.com/microsoft/monaco-editor/issues/583)
- [ADR-010 JSONB Storage for Components](010-genui-jsonb-components.md) — prior decision favoring simplicity over structural richness when the domain doesn't require it
