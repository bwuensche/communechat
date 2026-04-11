# Phase 3: Architecture, Design & Planning

## 3.1 Classify Size

Auto-detect from the feature spec:

| Criterion           | S   | M     | L   |
| ------------------- | --- | ----- | --- |
| Services affected   | 1   | 2-3   | 4+  |
| Schema changes      | No  | Maybe | Yes |
| WebSocket events    | No  | No    | Yes |
| Frontend components | 0-1 | 2-4   | 5+  |
| Estimated files     | <5  | 5-15  | 15+ |

Present classification to user. Allow override.

## 3.2 Architecture Review (M/L only)

Spawn agents for design input:

**For M/L features**:

- Spawn `architect` agent (subagent_type: "architect") with the feature spec
- Ask for: recommended approach, alternatives considered, risks, and phased implementation order
- The architect produces a design review, NOT code

**For M/L features with frontend work**:

- Spawn `frontend-designer` agent (subagent_type: "frontend-designer") in parallel with architect
- The designer MUST use the `/frontend-design` skill to guide its work
- Ask for: design brief, component hierarchy, interaction patterns, AND **detailed HTML mockups** of all new or significantly changed UI components
- The designer produces: (1) a design brief document, (2) interactive HTML mockup files saved to `docs/designs/FXXX/` showing the proposed UI
- HTML mockups should be self-contained `.html` files that can be opened in a browser, using inline CSS that mirrors the design system tokens
- These mockups build on the wireframe from Phase 2 — they refine the approved layout into a polished, token-accurate design with full interaction states

## 3.3 Design Approval Gate (when frontend work exists)

After the frontend-designer agent completes, present the design to the user:

> Here are the UI designs for FXXX:
>
> - Design brief: `docs/designs/FXXX/design-brief.md`
> - HTML mockups: `docs/designs/FXXX/*.html`
>
> Please open the HTML mockups in your browser to review. Let me know if the design direction works, or what needs to change.

**Wait for user approval of the design before continuing to 3.4.** Incorporate any requested design changes by re-running the frontend-designer agent or making targeted edits. The approved design brief is passed to the frontend agent during Phase 4 implementation.

## 3.4 Generate Implementation Plan

Create `docs/plans/FXXX-feature-name.md` using the template at `docs/plans/TEMPLATE.md`.

Structure the plan with these phases (adapt based on feature):

**Phase 1 — Types & Schema** (Lead):

- Shared types in `packages/types/src/`
- DB schema in `packages/db/src/schema.ts`
- Migration SQL in `packages/db/migrations/`

**Phase 2 — Backend** (backend agent for M/L, Lead for S):

- Gateway routes in `apps/gateway/src/modules/{feature}/`
- Admin gateway routes in `apps/admin-gateway/src/modules/{feature}/` (admin features only)
- Service logic in `services/chat/src/` (or relevant service)
- Proxy client if cross-service

**Phase 3 — Frontend** (frontend agent for M/L, Lead for S):

- Components in `apps/web/src/components/`
- Stores in `apps/web/src/stores/`
- Admin UI in `apps/admin/src/` (admin features only)
- Hooks, pages, styles

**Phase 4 — Real-time** (realtime agent for L, Lead for M, skip for S):

- WebSocket handlers
- Redis pub/sub patterns

**Phase 5 — Wiring** (Lead):

- Route mounting in `apps/gateway/src/index.ts` (or `apps/admin-gateway/src/index.ts` for admin features)
- WS handler registration in `websocket-handler.ts`
- Frontend routing in `apps/web/src/App.tsx` (or `apps/admin/src/App.tsx` for admin features)

Include: test strategy with TDD scaffold plan (see below), documentation update checklist, risks & mitigations.

**Test Strategy in the Plan**: The plan's test strategy section must specify:

- Which test files will be scaffolded (file paths and what each covers)
- Which of the 4 test categories apply (functional, integration, security, performance)
- Assignment: which tests Lead scaffolds vs. which agents may add during implementation

The test scaffold is generated as the first step of Phase 4 — after plan approval, before any feature code. See `references/test-scaffold.md` for the full protocol.

## 3.5 Update Backlog

Run `pnpm backlog status FXXX in-progress` to update the feature's status.

## User Gate

Present the plan to the user. Say:

> Here is the implementation plan for FXXX. It's classified as [S/M/L] with [N] phases. Review the approach and agent assignments. Confirm to start implementation, or provide feedback.

**Wait for user approval before continuing.**
