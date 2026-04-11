---
name: openclaw-changelog
description: >
  Check OpenClaw changes since last Commune plugin update. Analyzes core SDK,
  Discord/Telegram/Slack plugin changes for required adjustments, simplification
  opportunities, and new feature possibilities. Use when syncing the Commune plugin
  with upstream OpenClaw, checking "what's new in openclaw", or before starting
  openclaw-commune-plugin work. Trigger on: "openclaw changes", "what's new in openclaw",
  "sync openclaw", "openclaw updates", "openclaw changelog".
---

# OpenClaw Changelog Analysis

Audit what changed in OpenClaw since the last Commune plugin update and determine impact.

## Parallelization Strategy

This skill uses **parallel Bash calls** for the git-gathering phase (Step 2). No agent team
or sub-agents are needed — this is a read-only analysis where synthesis across all areas
requires full context in one place.

## Execution Steps

### Step 1: Pull Latest OpenClaw & Determine Baseline Date

First, fetch the latest changes from the OpenClaw remote repository:

```bash
git -C openclaw pull --ff-only
```

If `pull --ff-only` fails (e.g., local changes), fall back to `git -C openclaw fetch origin && git -C openclaw reset --hard origin/main`.

Then find when the Commune plugin was last meaningfully updated:

```bash
# Last commit touching openclaw-commune/ source code
git log -1 --format="%ci %s" -- openclaw-commune/src/

# Last commit touching the openclaw-commune-plugin skill references
git log -1 --format="%ci %s" -- .claude/skills/openclaw-commune-plugin/
```

Use the **more recent** of these two dates as the baseline. Store this as `BASELINE_DATE`.

**Fast exit check:** After determining the baseline, run:

```bash
git -C openclaw rev-list --count --since="BASELINE_DATE" HEAD
```

If count is 0: Output "No OpenClaw changes since [date]. Nothing to report." and **stop**.

### Step 2: Gather All Changes (Parallel)

Fire these 4 git commands as **parallel Bash tool calls in a single message**.
All use `BASELINE_DATE` from Step 1.

**Call 1 — Core SDK & Infrastructure:**

```bash
echo "=== CORE SDK ===" && \
git -C openclaw log --oneline --since="BASELINE_DATE" -- src/channels/ packages/plugin-package-contract/ && \
echo "=== RUNTIME/GATEWAY ===" && \
git -C openclaw log --oneline --since="BASELINE_DATE" -- src/gateway/ src/runtime/ && \
echo "=== CHANGELOG ===" && \
git -C openclaw log --oneline --since="BASELINE_DATE" -- CHANGELOG* RELEASES* docs/changelog* && \
echo "=== CURRENT VERSION ===" && \
cat openclaw/package.json | grep '"version"' | head -1
```

**Call 2 — Discord plugin:**

```bash
git -C openclaw log --oneline --since="BASELINE_DATE" -- extensions/discord/
```

**Call 3 — Telegram plugin:**

```bash
git -C openclaw log --oneline --since="BASELINE_DATE" -- extensions/telegram/
```

**Call 4 — Slack plugin:**

```bash
git -C openclaw log --oneline --since="BASELINE_DATE" -- extensions/slack/
```

### Step 3: Triage and Deep-Dive

Review the parallel output from Step 2. For each area that has commits:

1. **Triage**: Identify commits that suggest interface changes, new features, or
   refactors. Look for keywords: "breaking", "refactor", "add", "new", "remove",
   "rename", "interface", "contract", "api", "deprecate".

2. **Read diffs** for the top 3-5 most significant commits per area:

   ```bash
   git -C openclaw show <commit-hash> --stat
   git -C openclaw show <commit-hash> -- <relevant-file>
   ```

3. If any area has **zero commits**, skip it entirely in the report.

4. If **total commits exceed 200**, warn the user and focus only on
   `packages/plugin-package-contract/` and commits with "breaking" in the message.

Focus areas when reading diffs:

- **Plugin SDK interface** (`packages/plugin-package-contract/`) — new methods, changed signatures
- **Channel adapter contract** — new required/optional methods
- **Shared utilities** — new helpers all plugins can use
- **Streaming infrastructure** — changes to how streaming/GenUI works
- **Approval system** — changes to approval routing or button handling
- **Tool registration** — changes to how agent tools are declared

### Step 4: Cross-Reference with Commune Plugin

Read the current Commune plugin implementation:

```bash
# Current structure
ls openclaw-commune/src/

# Current interfaces implemented
grep -rn "implements\|satisfies\|: ChannelPlugin\|: PluginAPI" openclaw-commune/src/
```

Compare against what the bundled plugins now do:

- Are there new adapter methods Commune doesn't implement?
- Are there deprecated patterns Commune still uses?
- Are there new SDK utilities that could replace custom Commune code?
- Check `openclaw-commune/package.json` for version compatibility constraints.

### Step 5: Generate Report

Output a structured report in this format:

---

## OpenClaw Changelog Report

**Baseline:** [date] (last Commune plugin update: "[commit message]")
**OpenClaw version:** [current version from openclaw/package.json]
**Period covered:** [baseline] → [today]
**Commits analyzed:** [N core] + [N discord] + [N telegram] + [N slack]

---

### Required Adjustments

Changes that **must** be addressed for the Commune plugin to remain compatible:

| Priority | Area | Change | Impact on Commune | Action Needed |
| -------- | ---- | ------ | ----------------- | ------------- |
| HIGH     | ...  | ...    | ...               | ...           |

If none: "No breaking changes detected."

---

### Simplification Opportunities

New SDK features, patterns, or utilities that could **replace existing custom code**:

| Current Commune Code | New SDK Feature  | Benefit                        | Effort |
| -------------------- | ---------------- | ------------------------------ | ------ |
| `src/file.ts:fn()`   | New helper `x()` | Less code, maintained upstream | Low    |

Look specifically for:

- Utilities now provided by the SDK that Commune implements manually
- Patterns adopted by Discord/Telegram/Slack that are cleaner than Commune's approach
- Shared infrastructure that Commune could hook into instead of rolling its own

If none: "No simplification opportunities identified."

---

### New Possibilities

Features added to OpenClaw or other plugins that Commune **could adopt**:

| Feature | Source         | Description | Commune Benefit | Complexity |
| ------- | -------------- | ----------- | --------------- | ---------- |
| ...     | Discord plugin | ...         | ...             | Medium     |

Look specifically for:

- New message actions other plugins support that Commune doesn't
- New streaming capabilities or block types
- New approval/interaction patterns
- Voice/media features
- New tool registration patterns
- New hook points or lifecycle events

If none: "No new possibilities identified in this period."

---

### Bundled Plugin Highlights

Brief summary of notable changes per plugin (skip any with zero commits):

**Discord:** [1-3 sentence summary of key changes]
**Telegram:** [1-3 sentence summary of key changes]
**Slack:** [1-3 sentence summary of key changes]

---

### Recommended Next Steps

Ordered list of suggested actions based on findings:

1. [Highest priority item]
2. [Next item]
3. ...

---

## Tips

- If the baseline is very recent and few changes exist, say so and suggest checking back later
- If changes are numerous, prioritize the report by impact on Commune
- When in doubt about whether a change affects Commune, read both the OpenClaw change and the corresponding Commune code
- Always check if the Commune plugin's `package.json` declares a compatible OpenClaw version range and whether it still holds
- Reference specific file paths and line numbers for actionable items
