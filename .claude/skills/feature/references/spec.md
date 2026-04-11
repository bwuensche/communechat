# Phase 2: Feature Spec & Wireframe

## Generate the Feature Spec

Create `docs/features/fXXX-feature-name.md` using the template at `docs/features/TEMPLATE.md`.

Fill in from interview data:

| Section             | Source                                                                                         |
| ------------------- | ---------------------------------------------------------------------------------------------- |
| What                | Round 1 — user-facing behavior                                                                 |
| Why                 | Round 1 — business value                                                                       |
| Acceptance Criteria | Derived from What + Scoping — testable criteria                                                |
| Components Affected | Round 2 — table of components and change types                                                 |
| Interface Contract  | Draft TypeScript types/interfaces for public APIs                                              |
| Data Changes        | Round 2 — schema changes, migration description                                                |
| Test Cases          | Derive from acceptance criteria — 4 categories: functional, integration, security, performance |
| Dependencies        | Round 2 — feature IDs                                                                          |

Set status to `📋 Ready`.

## Wireframe Mockup (when frontend work exists)

If the feature involves new or significantly changed UI components, create a **quick wireframe-level HTML mockup** alongside the spec. The purpose is to validate understanding of the requirement — "is this what you mean?" — before investing in architecture and detailed design.

### What to include

- **Layout structure**: Where things go on the page — panels, sections, content areas
- **Information hierarchy**: What content appears, in what order of importance
- **Key interactions**: What's clickable, what opens, primary user flow
- **Placeholder content**: Realistic dummy data so the user can judge the concept

### What NOT to include

- Design system tokens, polished styling, or pixel-perfect aesthetics (that's Phase 3)
- Multiple interaction states (hover, focus, loading, error — that's Phase 3)
- Accessibility specifications (that's Phase 3)
- Animations or transitions

### How to create

Create a self-contained HTML file at `docs/designs/FXXX/wireframe.html`:

```html
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>FXXX — Wireframe</title>
    <style>
      /* Minimal dark theme to roughly match Commune's look */
      * {
        margin: 0;
        padding: 0;
        box-sizing: border-box;
      }
      body {
        font-family: system-ui, sans-serif;
        background: #1a1a1a;
        color: #e0e0e0;
        padding: 24px;
      }
      /* Simple wireframe styles — boxes, labels, placeholder content */
      .wireframe-note {
        background: #2a2a2a;
        border: 1px dashed #555;
        padding: 8px 12px;
        margin-bottom: 16px;
        font-size: 13px;
        color: #999;
      }
    </style>
  </head>
  <body>
    <div class="wireframe-note">
      ⬡ FXXX Wireframe — validates layout and content structure. Not a design
      mockup. Detailed design comes in Phase 3.
    </div>
    <!-- Component wireframes here -->
  </body>
</html>
```

Keep it simple — the wireframe should take minutes to create, not hours. Use basic boxes, labels, and placeholder text. The goal is a conversation starter, not a deliverable.

## User Gate

Present the generated spec and wireframe to the user. Say:

> Here is the feature spec for FXXX. Please review the acceptance criteria and interface contract.
>
> [If wireframe exists]: I've also created a wireframe mockup at `docs/designs/FXXX/wireframe.html` — open it in your browser to check if the layout and content structure match your expectations.
>
> Let me know if anything needs to change, or confirm to proceed to planning.

**Wait for user approval before continuing.** Incorporate any requested changes.
