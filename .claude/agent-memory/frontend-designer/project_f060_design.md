---
name: F060 Agent Governance UI Design
description: Design decisions for agent governance UI — sub-tab navigation, permission-based actions, bindings CRUD modals
type: project
---

F060 agent governance UI uses a pill sub-tab pattern within the existing Agents tab (Agents / Bindings toggle). Bindings are managed via modal dialogs following the WebhooksTab pattern.

**Why:** Bindings are conceptually tied to agents but the Agents tab was already long. A sub-tab keeps related content together without adding another top-level tab. The modal pattern matches WebhooksTab for consistency.

**How to apply:** When extending agent governance UI, add controls to the existing Agents sub-tab. For new CRUD entities, use modal dialogs (not inline forms) to match the established binding pattern. Permission-based visibility uses the same PERMISSIONS bitfield check as ServerSettings' canManageServer pattern.
