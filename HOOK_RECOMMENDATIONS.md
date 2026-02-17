# Hook Recommendations for Documentation Automation

This document provides ready-to-use Claude Code hooks to automate documentation workflows and keep docs in sync with code.

## What Are Hooks?

Hooks are automated responses to events in Claude Code (file edits, commits, session starts, etc.). They help:

- **Token efficiency**: Inject context automatically without agent searching
- **Doc freshness**: Remind agents to update docs at the right moments
- **Consistency**: Enforce workflow without manual checking
- **Learning**: Teach agents when documentation is needed

## Quick Start

1. Open `.claude/settings.json` (team-wide) or `.claude/settings.local.json` (personal)
2. Add hooks from the configurations below
3. Test with a simple action (commit, edit migration, etc.)
4. Verify the hook triggers as expected

## Recommended Hooks (Priority Order)

### 1. Session Start - Auto-inject Recent Changes ⭐ START HERE

**Priority**: Highest | **Risk**: None | **Value**: Immediate

Automatically shows recent changes from WHATS_NEW.md at session start so agents have context.

**Configuration**:

```json
{
  "hooks": {
    "SessionStart": [
      {
        "matcher": "*",
        "hooks": [
          {
            "type": "command",
            "command": "head -50 \"$CLAUDE_PROJECT_DIR/WHATS_NEW.md\" 2>/dev/null | jq -Rs '{message: \"📋 Recent changes:\\n\" + .}' || echo '{\"message\": \"📋 WHATS_NEW.md not found\"}'"
          }
        ]
      }
    ]
  }
}
```

**What it does**:

- Reads first 50 lines of WHATS_NEW.md
- Injects as context at session start
- Falls back gracefully if file doesn't exist

**Expected behavior**:

```
📋 Recent changes:
# What's New

Recent changes for returning agents...

### 2026-01-12: Chat Service Extraction
...
```

**Test it**: Start a new Claude Code session and check if recent changes appear automatically.

---

### 2. Pre-Commit - Documentation Reminder

**Priority**: High | **Risk**: None (non-blocking) | **Value**: Catches missing docs

Reminds agents to check documentation before committing.

**Configuration**:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash(git commit*)",
        "hooks": [
          {
            "type": "command",
            "command": "echo '{\"message\": \"📝 Documentation checklist before commit:\\n- Run /docs-touched to see what needs updating\\n- Update WHATS_NEW.md for significant changes\\n- Mark implementation plan as completed (if using one)\\n- Ensure feature status updated in BACKLOG.md\"}'"
          }
        ]
      }
    ]
  }
}
```

**What it does**:

- Triggers before `git commit` commands
- Shows checklist of documentation tasks
- Does NOT block the commit (exit 0)

**Expected behavior**:

```
📝 Documentation checklist before commit:
- Run /docs-touched to see what needs updating
- Update WHATS_NEW.md for significant changes
- Mark implementation plan as completed (if using one)
- Ensure feature status updated in BACKLOG.md

[Commit proceeds normally]
```

**Test it**: Run `git add .` and `git commit -m "test"` - should see checklist first.

---

### 3. Post-Migration - Schema Documentation Reminder

**Priority**: Medium | **Risk**: None | **Value**: Targeted for specific changes

Reminds agents to update the relevant data model split file after creating database migrations.

**Configuration**:

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "Write(packages/db/migrations/*)",
        "hooks": [
          {
            "type": "command",
            "command": "echo '{\"message\": \"📊 Database migration detected.\\n\\nUpdate the relevant file in docs/architecture/data-model/:\\n- core.md (users, servers, members, roles, channels, invites)\\n- messaging.md (messages, threads, reactions, files, read_state)\\n- dm.md (dm_conversations, dm_participants, dm_messages)\\n- admin.md (audit_logs, suspensions)\\n- plugins.md (plugins, installed_plugins)\\n- bots-agents.md (bots, agent_memory, api_tokens)\\n- games.md (game_maps, game_sessions)\\n- redis.md (in-memory structures)\\n- permissions.md (bitfield system)\\n\\nSee docs/architecture/DATA_MODEL.md index to pick the right file.\"}'"
          }
        ]
      }
    ]
  }
}
```

**What it does**:

- Triggers after creating/editing migration files
- Reminds to update the relevant `data-model/*.md` split file
- Lists domain-to-file mapping so agents pick the right file

**Expected behavior**:

```
📊 Database migration detected.

Update the relevant file in docs/architecture/data-model/:
- core.md (users, servers, members, roles, channels, invites)
- messaging.md (messages, threads, reactions, files, read_state)
- ...

See docs/architecture/DATA_MODEL.md index to pick the right file.
```

**Test it**: Create a file in `packages/db/migrations/` and verify the reminder appears.

---

### 4. Post-Service Creation - ADR Prompt

**Priority**: Medium | **Risk**: None | **Value**: Catches architectural decisions

Prompts for an ADR when a new service is created.

**Configuration**:

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "Write(services/*/package.json)|Write(packages/*/package.json)",
        "hooks": [
          {
            "type": "command",
            "command": "echo '{\"message\": \"📋 New service/package detected.\\n\\nConsider creating an ADR (docs/adr/XXX-title.md) to document:\\n- Why this service exists\\n- What problem it solves\\n- What alternatives were considered\\n- Key technical decisions\"}'"
          }
        ]
      }
    ]
  }
}
```

**What it does**:

- Triggers when creating `package.json` in services/ or packages/
- Suggests creating an ADR to document the architectural decision
- Lists what to include in the ADR

**Expected behavior**:

```
📋 New service/package detected.

Consider creating an ADR (docs/adr/XXX-title.md) to document:
- Why this service exists
- What problem it solves
- What alternatives were considered
- Key technical decisions
```

**Test it**: Create a new directory like `services/test/package.json` and verify the prompt.

---

### 5. Post-Component Edit - COMPONENTS.md Reminder

**Priority**: Medium | **Risk**: None | **Value**: API documentation sync

Reminds to update the relevant component split file when route files are edited.

**Configuration**:

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "Write(*/routes/*)|Edit(*/routes/*)",
        "hooks": [
          {
            "type": "command",
            "command": "echo '{\"message\": \"🔌 API route modified.\\n\\nIf you added/changed endpoints, update the relevant file in docs/architecture/components/:\\n- gateway.md (REST endpoints, WebSocket events, auth)\\n- chat-service.md (internal chat API)\\n- media-service.md (LiveKit integration)\\n- plugins.md (plugin sandbox)\\n- bots.md (bot framework)\\n- agent-apis.md (agent features)\\n\\nSee docs/architecture/COMPONENTS.md index to pick the right file.\"}'"
          }
        ]
      }
    ]
  }
}
```

**What it does**:

- Triggers when route files are created or edited
- Reminds to update the relevant `components/*.md` split file

**Test it**: Edit any file in a `routes/` directory.

---

## Combined Configuration

To use all hooks together, add this to `.claude/settings.json`:

```json
{
  "hooks": {
    "SessionStart": [
      {
        "matcher": "*",
        "hooks": [
          {
            "type": "command",
            "command": "head -50 \"$CLAUDE_PROJECT_DIR/WHATS_NEW.md\" 2>/dev/null | jq -Rs '{message: \"📋 Recent changes:\\n\" + .}' || echo '{\"message\": \"📋 WHATS_NEW.md not found\"}'"
          }
        ]
      }
    ],
    "PreToolUse": [
      {
        "matcher": "Bash(git commit*)",
        "hooks": [
          {
            "type": "command",
            "command": "echo '{\"message\": \"📝 Documentation checklist before commit:\\n- Run /docs-touched to see what needs updating\\n- Update WHATS_NEW.md for significant changes\\n- Mark implementation plan as completed (if using one)\\n- Ensure feature status updated in BACKLOG.md\"}'"
          }
        ]
      }
    ],
    "PostToolUse": [
      {
        "matcher": "Write(packages/db/migrations/*)",
        "hooks": [
          {
            "type": "command",
            "command": "echo '{\"message\": \"📊 Database migration detected.\\n\\nUpdate the relevant file in docs/architecture/data-model/ (see DATA_MODEL.md index).\\n- core.md, messaging.md, dm.md, admin.md, plugins.md, bots-agents.md, games.md, redis.md, permissions.md\"}'"
          }
        ]
      },
      {
        "matcher": "Write(services/*/package.json)|Write(packages/*/package.json)",
        "hooks": [
          {
            "type": "command",
            "command": "echo '{\"message\": \"📋 New service/package detected.\\n\\nConsider creating an ADR (docs/adr/XXX-title.md) to document:\\n- Why this service exists\\n- What problem it solves\\n- What alternatives were considered\\n- Key technical decisions\"}'"
          }
        ]
      },
      {
        "matcher": "Write(*/routes/*)|Edit(*/routes/*)",
        "hooks": [
          {
            "type": "command",
            "command": "echo '{\"message\": \"🔌 API route modified.\\n\\nIf you added/changed endpoints, update the relevant file in docs/architecture/components/ (see COMPONENTS.md index).\\n- gateway.md, chat-service.md, media-service.md, plugins.md, bots.md, agent-apis.md\"}'"
          }
        ]
      }
    ]
  }
}
```

## Implementation Strategy

### Week 1: Foundation

1. **Add SessionStart hook** (highest value, zero risk)
2. Test with multiple sessions
3. Verify WHATS_NEW.md content appears

### Week 2: Pre-Commit

1. **Add PreToolUse commit hook**
2. Test by making commits
3. Observe if agents follow the checklist

### Week 3: Targeted Reminders

1. **Add PostToolUse hooks** (migrations, services, routes)
2. Test each by creating/editing relevant files
3. Verify reminders are helpful, not noisy

### Week 4: Refinement

1. Review which hooks are most helpful
2. Adjust wording or conditions as needed
3. Consider adding more hooks for specific patterns

## Troubleshooting

### Hook doesn't trigger

**Check**:

1. JSON syntax is valid (no trailing commas, proper escaping)
2. Matcher pattern matches the tool/file path
3. Hook is in the correct file (`.claude/settings.json` or `.claude/settings.local.json`)
4. Restart Claude Code session after adding hooks

**Debug**:

```bash
# Check if jq is installed (needed for SessionStart hook)
which jq

# Test the WHATS_NEW.md command manually
head -50 "$PWD/WHATS_NEW.md" | jq -Rs '{message: "Test: " + .}'
```

### Hook triggers too often

**Solution**: Make matcher more specific

- Change `"Write(*)"` to `"Write(packages/db/migrations/*)"`
- Add multiple conditions: `"Write(*.ts)|Write(*.tsx)"`

### Hook message format wrong

**Check**:

- JSON must have `message` field
- Escape special characters: `\"` for quotes, `\\n` for newlines
- Use single quotes for outer shell command, double quotes for JSON

**Example**:

```bash
# Correct
echo '{\"message\": \"Hello\\nWorld\"}'

# Incorrect (missing escapes)
echo '{"message": "Hello\nWorld"}'
```

### WHATS_NEW.md not showing

**Check**:

1. File exists at project root: `ls -la WHATS_NEW.md`
2. File is readable: `cat WHATS_NEW.md`
3. `jq` is installed: `brew install jq` (macOS) or `apt-get install jq` (Linux)

**Fallback** (if jq unavailable):

```json
{
  "type": "command",
  "command": "echo '{\"message\": \"📋 See WHATS_NEW.md for recent changes\"}'"
}
```

## Advanced Patterns

### Conditional Hooks

Only trigger if certain conditions are met:

```json
{
  "type": "command",
  "command": "[ -f \"$CLAUDE_PROJECT_DIR/docs/plans/$FEATURE_ID.md\" ] && echo '{\"message\": \"Plan exists for this feature\"}' || echo '{\"message\": \"No plan found - consider creating one\"}'"
}
```

### Blocking Hooks

Prevent actions if conditions aren't met (use carefully):

```json
{
  "type": "command",
  "command": "if grep -q 'TODO' \"$CLAUDE_TOOL_INPUT_FILE_PATH\"; then echo '{\"block\": true, \"message\": \"File contains TODO - resolve before committing\"}' && exit 2; fi"
}
```

### Multi-Step Hooks

Run multiple commands:

```json
{
  "type": "command",
  "command": "git diff --name-only | grep -q 'packages/db' && echo '{\"message\": \"Database changes detected\"}' || echo '{\"message\": \"No database changes\"}'"
}
```

## Hook Reference

### Available Hook Events

| Event             | Trigger                    | Use For                         |
| ----------------- | -------------------------- | ------------------------------- |
| SessionStart      | Session begins/resumes     | Context injection, setup        |
| PreToolUse        | Before tool executes       | Validation, blocking, reminders |
| PostToolUse       | After tool completes       | Follow-ups, documentation       |
| PermissionRequest | Permission dialog          | Auto-approve/deny               |
| Stop              | Agent finishes             | Verification, summaries         |
| PreCompact        | Before context compression | Backup, preservation            |
| SubagentStop      | Sub-agent completes        | Validate, follow-up             |

### Matcher Patterns

| Pattern                  | Matches                                      |
| ------------------------ | -------------------------------------------- |
| `"Write"`                | Write tool                                   |
| `"Write\|Edit"`          | Write OR Edit tools                          |
| `"Bash(git commit*)"`    | Bash with command starting with "git commit" |
| `"Write(*.ts)"`          | Write tool on any .ts file                   |
| `"Write(packages/db/*)"` | Write tool in packages/db directory          |
| `"*"`                    | All tools/events                             |

### Environment Variables

Available in hook commands:

- `$CLAUDE_PROJECT_DIR` - Project root directory
- `$CLAUDE_FILE_PATHS` - Affected file paths
- `$CLAUDE_TOOL_INPUT` - Tool input/command
- `$CLAUDE_TOOL_NAME` - Tool being called
- `$CLAUDE_TOOL_INPUT_FILE_PATH` - Specific file being edited

## Best Practices

1. **Start simple**: Begin with one hook (SessionStart recommended)
2. **Non-blocking first**: Use informational hooks before blocking ones
3. **Test incrementally**: Add one hook, test, then add another
4. **Clear messages**: Make reminders specific and actionable
5. **Fail gracefully**: Use `|| echo` fallbacks for robustness
6. **Quote paths**: Always quote `"$VARIABLE"` to handle spaces
7. **Team communication**: Document hooks in this file for the team

## Resources

- [Claude Code Hooks Documentation](https://code.claude.com/docs/en/hooks-guide)
- [Hook Configuration Examples](https://github.com/ChrisWiles/claude-code-showcase)
- [Power User Guide](https://claude.com/blog/how-to-configure-hooks)

## Next Steps

1. Choose a hook from this document (recommend: SessionStart)
2. Add to `.claude/settings.json` or `.claude/settings.local.json`
3. Test the hook to verify it works
4. Add more hooks incrementally
5. Update this document with any custom hooks you create
