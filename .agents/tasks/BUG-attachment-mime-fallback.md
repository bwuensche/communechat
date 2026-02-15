# Task Packet: BUG-attachment-mime-fallback

Use this packet for any non-trivial task. Keep it short and concrete.

## Metadata

- `task_id`: BUG-attachment-mime-fallback
- `title`: Fix attachment MIME fallback for non-standard parser types
- `mode`: mixed
- `owner_agent`: codex
- `created_at`: 2026-02-15
- `status`: done
- `priority`: P1
- `risk_level`: low

## Scope

- `scope_paths`:
  - `apps/gateway/src/services/file-service.ts`
  - `apps/gateway/src/services/file-service.test.ts`
  - `apps/web/src/components/FileUploader/FileUploader.tsx`
- `out_of_scope`:
  - `apps/gateway/src/routes/feedback-routes.ts`

## Inputs

- user request:
  - Fix attachment uploads for txt/json when server reports unexpected non-empty MIME and returns INVALID_TYPE.
- related docs:
  - `AGENTS.md`
- dependencies:
  - none

## Execution Plan

1. Update effective MIME detection to use extension fallback when reported MIME is not accepted.
2. Add regression tests for non-standard reported MIME types on txt/json uploads.
3. Run targeted tests for file service upload validation behavior.

## Acceptance Criteria

- [x] `txt` and `json` uploads are accepted when filename extension is supported but `file.type` is an unexpected default.
- [x] Unsupported extensions are still rejected.
- [x] Existing valid MIME behavior remains unchanged.

## Validation

- `acceptance_checks`:
  - [ ] `pnpm lint`
  - [ ] `pnpm test`
  - [ ] `pnpm typecheck`
  - [ ] migration validation (if applicable)
- `additional_checks`:
  - [x] `pnpm --filter @commune/gateway test -- src/services/file-service.test.ts`

## Documentation Impact

- [ ] `docs/features/*` updated (if needed)
- [ ] `docs/architecture/*` updated (if needed)
- [ ] `BACKLOG.md` updated (if needed)
- [ ] `WHATS_NEW.md` updated (if needed)
- [ ] `LEARNINGS.md` updated (if needed)

## Handoff

- `handoff_to`: none
- `handoff_reason`: none
- `handoff_artifacts`:
  - `apps/gateway/src/services/file-service.ts` now normalizes MIME and falls back to extension for unsupported parser types.
  - `apps/gateway/src/services/file-service.test.ts` has regression tests for unexpected MIME and parameterized MIME values.
  - `apps/web/src/components/FileUploader/FileUploader.tsx` mirrors MIME normalization/fallback behavior.
  - checks run: `pnpm --filter @commune/gateway test -- src/services/file-service.test.ts` (pass, 30 tests)

## Escalation

- `requires_human_approval`: no
- `escalation_reason`: n/a

## Final Summary

- outcome:
  - Attachment MIME resolution now correctly accepts `txt/json` when parser-reported MIME is non-standard but extension is allowed.
- unresolved:
  - none
