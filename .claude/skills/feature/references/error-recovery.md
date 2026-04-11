# Error Recovery

## Test/Lint Failures

1. Read the error output carefully
2. Diagnose root cause (type error, missing import, logic bug)
3. Fix the specific issue
4. Re-run the failing check
5. After 2 failed retry cycles: stop and present to user with full context
6. Never suppress errors or skip tests

## Feature Review Findings

- **Critical issues** (security vulnerabilities, data loss risks): must fix before proceeding
- **High-priority issues** (missing validation, poor error handling): present to user, recommend fixing
- **Medium/low issues** (missing memoization, optional improvements): note for future, proceed

## Agent Failures

If a spawned agent fails or produces incorrect output:

1. Review the agent's output and identify the issue
2. Fix the specific files affected
3. Do NOT re-spawn the agent for minor fixes — fix directly
4. Only re-spawn if the agent's entire contribution needs rework
