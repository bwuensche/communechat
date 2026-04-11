---
name: Avoid `ref` as prop name in React components
description: Using `ref` as a prop name triggers React's ref system and causes lint errors about accessing refs during render
type: feedback
---

Never name a prop `ref` in React function components — it is reserved for React's ref forwarding system. The lint rule `react-hooks/refs` flags any access to `.current` (or property access) on a value named `ref` during render.

**Why:** Discovered during F058 implementation when `ArtifactRefCard({ ref: artifactRef })` caused lint errors about "Cannot access ref value during render".

**How to apply:** When passing an entity that has the word "ref" in its type name (e.g., `ArtifactRef`), name the prop something like `artifactRef`, `item`, `data`, etc. — never `ref`.
