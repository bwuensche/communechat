# Phase 5: Verification

## 5.1 Automated Checks

Run in sequence, fixing issues as they arise:

1. **Tests**: Run `pnpm test`
   - With TDD, most scaffold tests should already pass from Phase 4. Failures here likely indicate wiring issues (Phase 4 Step 3) or gaps between agent work.
   - If failures: diagnose and fix (up to 2 retry cycles)
   - If still failing after 2 retries: present failures to user with context
   - **Verify no tests were deleted**: Compare the test scaffold files against their original state. If any pre-written test was removed, commented out, or `.skip`-ed by an agent, restore it and fix the implementation instead.
2. **Lint**: Run `pnpm lint`
   - If failures: fix automatically (up to 2 retry cycles)
   - If still failing: present to user

## 5.2 Feature Review

Run the `/feature-review` skill with the feature ID.

- If grade **A or B**: proceed to Phase 6
- If grade **C**: present findings, ask user whether to fix or accept
- If grade **D or F**: present critical issues, recommend fixing before proceeding

## 5.3 Security Review (conditional)

Run `/security-scan` if the feature involves ANY of:

- New API endpoints
- Authentication or authorization changes
- Permission checks
- User input handling
- Database queries with user-provided data

If critical security findings: fix before proceeding. Present to user.
