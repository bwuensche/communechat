# GitLab CI/CD Handoff for the Commune Coding Agent

This document is the implementation contract for the future GitLab pipeline in `mycoflux/commune/app`.

Use it when creating or updating `.gitlab-ci.yml`, shared includes, image build jobs, plugin packaging jobs, or any downstream deploy trigger aimed at the infrastructure repo.

## Goal

The Commune GitLab pipeline needs to satisfy two downstream consumers:

1. The infrastructure repo deploys five production container images by exact image reference.
2. The OpenClaw host deployment installs the `@commune/openclaw-plugin` package from the GitLab npm registry.

The pipeline should produce immutable outputs, pass only release-specific image refs at pipeline time, and keep long-lived credentials in infrastructure-managed protected variables.

## Current Downstream Expectations

### Infrastructure deployment contract

The sibling infrastructure repo expects these deployable runtime images:

- `commune-migrate`
- `commune-gateway`
- `commune-web`
- `commune-admin-gateway`
- `commune-admin-web`

It deploys them through explicit `COMMUNE_*_IMAGE` variables. It does not infer image names from branches, tags, or service names.

See [gitlab-cicd-infrastructure-handoff.md](./gitlab-cicd-infrastructure-handoff.md) for the infra-side contract.

### OpenClaw plugin contract

The infrastructure repo also installs this package on the OpenClaw host:

- package: `@commune/openclaw-plugin`
- source directory in this repo: [openclaw-commune](/Users/boris.wuensche/workspace/ai/private/better-chat/openclaw-commune)

The current Ansible defaults on the infra side point at GitLab's npm registry and expect a pinned versioned package install, not a raw git checkout.

Implication for CI:

- merge request pipelines should at least prove the package can be packed cleanly
- protected default-branch or tag pipelines should publish the package to GitLab's npm registry

### commune-cli package contract

The Commune gateway CLI is a first-class package deliverable alongside the OpenClaw plugin:

- package: `@commune/cli`
- source directory in this repo: [tools/commune-cli](/Users/boris.wuensche/workspace/ai/private/better-chat/tools/commune-cli)
- binary: `commune-cli` → `dist/cli.mjs` (bundled by tsup, ESM, Node 20+)

The CLI is the agent- and human-friendly surface for driving the gateway (create users, mint tokens, send messages, bootstrap dev environments) with stable JSON output and deterministic exit codes. It is consumed both in-repo (via `pnpm commune-cli`) and by external operators who want to automate against a Commune instance.

Implication for CI:

- merge request pipelines should build the CLI (`pnpm --filter @commune/cli build`), verify the binary runs (`node dist/cli.mjs --version`), and prove the package can be packed cleanly (`npm pack --dry-run`)
- merge request pipelines should additionally run the CLI integration smoke test (`pnpm --filter @commune/cli test:integration` with `COMMUNE_INTEGRATION=1`) against a live gateway — this exercises the bootstrap state machine and catches CLI↔gateway runtime drift that the compile-time `AppType` check cannot
- protected default-branch or tag pipelines should publish the package to GitLab's npm registry, mirroring the OpenClaw plugin publishing model

## GitLab Variables to Use

### Predefined variables for image naming

Use GitLab's built-in variables for all release-specific image refs:

| Variable             | Use                                                           |
| -------------------- | ------------------------------------------------------------- |
| `CI_REGISTRY_IMAGE`  | Base namespace for all five production images                 |
| `CI_COMMIT_SHA`      | Immutable production tag                                      |
| `CI_COMMIT_REF_SLUG` | Optional branch tag for non-production preview use            |
| `CI_COMMIT_TAG`      | Release-tag awareness when you want tag-driven publish rules  |
| `CI_DEFAULT_BRANCH`  | Gate protected default-branch publish/deploy jobs             |
| `CI_PIPELINE_SOURCE` | Differentiate merge request, push, schedule, and manual flows |

Canonical image refs:

```bash
export COMMUNE_MIGRATE_IMAGE="${CI_REGISTRY_IMAGE}/commune-migrate:${CI_COMMIT_SHA}"
export COMMUNE_GATEWAY_IMAGE="${CI_REGISTRY_IMAGE}/commune-gateway:${CI_COMMIT_SHA}"
export COMMUNE_WEB_IMAGE="${CI_REGISTRY_IMAGE}/commune-web:${CI_COMMIT_SHA}"
export COMMUNE_ADMIN_GATEWAY_IMAGE="${CI_REGISTRY_IMAGE}/commune-admin-gateway:${CI_COMMIT_SHA}"
export COMMUNE_ADMIN_WEB_IMAGE="${CI_REGISTRY_IMAGE}/commune-admin-web:${CI_COMMIT_SHA}"
```

Do not use `latest` for production rollout.

### Predefined variables for registry auth

Use GitLab's per-job registry credentials when building and pushing container images:

| Variable               | Use                                            |
| ---------------------- | ---------------------------------------------- |
| `CI_REGISTRY_USER`     | Auth for image push within the current project |
| `CI_REGISTRY_PASSWORD` | Auth for image push within the current project |
| `CI_REGISTRY`          | Registry host for builder login or diagnostics |

These are job-scoped. Do not copy them into long-lived project variables.

### Predefined variables for npm package publish

Use these for publishing `@commune/openclaw-plugin` and `@commune/cli` to GitLab's npm registry:

| Variable         | Use                                             |
| ---------------- | ----------------------------------------------- |
| `CI_API_V4_URL`  | Build the project npm registry endpoint         |
| `CI_PROJECT_ID`  | Scope npm publish to the current GitLab project |
| `CI_SERVER_HOST` | Write the auth host line in `.npmrc`            |
| `CI_JOB_TOKEN`   | Auth token for publish from CI                  |

Recommended publish setup:

```bash
cat > openclaw-commune/.npmrc <<EOF
@commune:registry=${CI_API_V4_URL}/projects/${CI_PROJECT_ID}/packages/npm/
//${CI_SERVER_HOST}/api/v4/projects/${CI_PROJECT_ID}/packages/npm/:_authToken=${CI_JOB_TOKEN}
EOF
```

Then publish from the package directory:

```bash
cd openclaw-commune
npm publish
```

### Shared Mycoflux group variables

These values are defined by the GitLab logical control plane and are safe to consume in CI:

| Variable                                 | Use                                   |
| ---------------------------------------- | ------------------------------------- |
| `MYCOFLUX_REGISTRY_HOST`                 | Registry host reference               |
| `MYCOFLUX_REGISTRY_URL`                  | Registry base URL                     |
| `MYCOFLUX_INFRA_PROJECT_PATH`            | Downstream infra project path         |
| `MYCOFLUX_CI_TEMPLATES_PROJECT_PATH`     | Shared CI template project path       |
| `MYCOFLUX_COMMUNE_WEBHOOKS_PROJECT_PATH` | Commune summary producer project path |
| `MYCOFLUX_COMMUNE_APP_PROJECT_PATH`      | Canonical path for this project       |

Do not mirror these into repo-local constants. Use the CI variables directly.

## Variables the Pipeline Should Not Store

Do not persist commit-specific release values in GitLab UI variables:

- `COMMUNE_MIGRATE_IMAGE`
- `COMMUNE_GATEWAY_IMAGE`
- `COMMUNE_WEB_IMAGE`
- `COMMUNE_ADMIN_GATEWAY_IMAGE`
- `COMMUNE_ADMIN_WEB_IMAGE`

Derive them in the pipeline and pass them as:

- a dotenv artifact
- downstream pipeline variables
- manual deploy inputs

Also do not pass registry credentials through dotenv artifacts unless there is no alternative. The infrastructure project should keep its own protected read-only registry credential if cross-project pulls are required.

## Required Pipeline Outputs

### Required deploy outputs

The pipeline should produce these five pushed images:

| Output                                                        | Build source                     |
| ------------------------------------------------------------- | -------------------------------- |
| `${CI_REGISTRY_IMAGE}/commune-migrate:${CI_COMMIT_SHA}`       | `packages/db/Dockerfile.migrate` |
| `${CI_REGISTRY_IMAGE}/commune-gateway:${CI_COMMIT_SHA}`       | `apps/gateway/Dockerfile`        |
| `${CI_REGISTRY_IMAGE}/commune-web:${CI_COMMIT_SHA}`           | `apps/web/Dockerfile`            |
| `${CI_REGISTRY_IMAGE}/commune-admin-gateway:${CI_COMMIT_SHA}` | `apps/admin-gateway/Dockerfile`  |
| `${CI_REGISTRY_IMAGE}/commune-admin-web:${CI_COMMIT_SHA}`     | `apps/admin/Dockerfile`          |

### Required handoff artifact

Create a dotenv artifact such as `commune-images.env` containing at least:

```bash
COMMUNE_MIGRATE_IMAGE=${CI_REGISTRY_IMAGE}/commune-migrate:${CI_COMMIT_SHA}
COMMUNE_GATEWAY_IMAGE=${CI_REGISTRY_IMAGE}/commune-gateway:${CI_COMMIT_SHA}
COMMUNE_WEB_IMAGE=${CI_REGISTRY_IMAGE}/commune-web:${CI_COMMIT_SHA}
COMMUNE_ADMIN_GATEWAY_IMAGE=${CI_REGISTRY_IMAGE}/commune-admin-gateway:${CI_COMMIT_SHA}
COMMUNE_ADMIN_WEB_IMAGE=${CI_REGISTRY_IMAGE}/commune-admin-web:${CI_COMMIT_SHA}
COMMUNE_RELEASE_SHA=${CI_COMMIT_SHA}
```

That artifact is the release handoff to infrastructure. It should not contain secrets.

### Required OpenClaw package output

The pipeline should produce a clean package artifact for `openclaw-commune`:

- merge request pipelines: `npm pack --dry-run` must succeed
- protected default-branch or tag pipelines: `npm pack` then `npm publish`

The package needs to contain the runtime files OpenClaw actually installs:

- `openclaw.plugin.json`
- `src/`
- `skills/`
- `README.md`
- optional runtime-adjacent docs under `docs/`

It should not ship unrelated local workspace state such as `.claude/`, test scratch logs, or other editor/agent leftovers.

### Required commune-cli package output

The pipeline should produce a clean package artifact for `tools/commune-cli`:

- merge request pipelines: `pnpm --filter @commune/cli build && cd tools/commune-cli && npm pack --dry-run` must succeed
- protected default-branch or tag pipelines: `npm pack` (retained as a 30-day artifact) then `npm publish`

The package must contain **only** the bundled runtime output:

- `dist/cli.mjs` (tsup-bundled ESM, Node 20+, with `#!/usr/bin/env node` shebang)
- `package.json`
- `README.md`

It must not ship `src/`, `__integration__/`, `vitest*.config.ts`, `tsup.config.ts`, or any `.commune-cli/` runtime state. The `files` field in `tools/commune-cli/package.json` enforces this — do not widen it.

Workspace-local TypeScript dependencies (`@commune/gateway`, `@commune/types`, `@commune/permissions`) are type-only imports and are erased by esbuild during `pnpm --filter @commune/cli build`. `@commune/utils` is bundled into `dist/cli.mjs` via tsup's `noExternal` setting so consumers do not need to resolve it. The `.mjs` extension lets Node load the bundle as ESM without requiring a `"type": "module"` field in `package.json`.

## Recommended Review Artifacts

These are not required for production deploy, but they are useful to humans and agents reviewing the pipeline output:

| Artifact                                | Command                                                                |
| --------------------------------------- | ---------------------------------------------------------------------- |
| `docs/api-reference.html`               | `pnpm docs:api`                                                        |
| `scripts/db-schema-report.html`         | `pnpm db:schema-report`                                                |
| `commune-openclaw-plugin-<version>.tgz` | `cd openclaw-commune && npm pack`                                      |
| `commune-cli-<version>.tgz`             | `pnpm --filter @commune/cli build && cd tools/commune-cli && npm pack` |

Use these as job artifacts on merge requests or manual review pipelines. They improve inspectability without turning CI into the deployment system.

## What the Project Actually Needs from GitLab CI

### Validation jobs

At minimum, mirror the current GitHub checks:

- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `pnpm --filter @commune/db validate-migrations`
- `pnpm test:integration`

The integration job needs PostgreSQL, Redis, and the gateway runtime env already used in the GitHub workflow.

### Image build jobs

The GitLab runner is intentionally unprivileged. Use a rootless builder such as Kaniko. Do not assume Docker-in-Docker or a mounted Docker socket.
GitLab Runner already mounts the private registry CA at `/etc/gitlab-runner/certs/registry.gitlab.internal.crt`; use that path for Kaniko and Trivy instead of inventing a separate repo-local CA variable.

### Plugin packaging jobs

Treat the plugin as its own deliverable:

- validate it with `cd openclaw-commune && npm pack --dry-run`
- keep a real `npm pack` artifact on protected default-branch or tag pipelines
- publish it only on protected default-branch or release-tag pipelines
- keep the package version explicit and update infra if the pinned version changes

### commune-cli packaging jobs

Treat the CLI as its own deliverable, with the same rule shape as the OpenClaw plugin:

- validate it with `commune-cli-check` (runs the tsup build, smoke-invokes the binary, then `npm pack --dry-run`)
- `pack-commune-cli` (stage `package`) runs `pnpm --filter @commune/cli build && cd tools/commune-cli && npm pack` on protected default-branch or tag pipelines and retains the `.tgz` as a 30-day artifact
- `publish-commune-cli` (stage `package`) consumes the `pack-commune-cli` artifact via `needs: [{ job: pack-commune-cli, artifacts: true }]` and runs `npm publish commune-cli-*.tgz` against the tarball — **do not** rebuild from source in the publish job, publish the exact artifact that was packed
- all three jobs are change-filtered to `tools/commune-cli/**/*`; `publish-commune-cli` auto-publishes on tags and is `when: manual` / `allow_failure: true` on the default branch
- the CLI is also exercised end-to-end by the `integration-tests` job, which runs `pnpm --filter @commune/cli test:integration` against the live gateway after the health check (no extra token plumbing needed — the gateway writes `.commune-cli/dev-secret` on first dev startup and the CLI reads the same file)

### Downstream deploy trigger

Trigger `mycoflux/infrastructure` declaratively by `MYCOFLUX_INFRA_PROJECT_PATH`, pass only the five `COMMUNE_*_IMAGE` values plus explicit release metadata such as `COMMUNE_RELEASE_SHA`, and let the downstream infra pipeline keep the protected manual `deploy_commune_release` gate plus its own deploy-only secrets. If your GitLab instance scopes multi-project CI job tokens, allow `mycoflux/commune/app` to start downstream pipelines in `mycoflux/infrastructure`.

Do not push Terraform, Ansible, or host secrets into the Commune app pipeline.

## Stage Layout

The pipeline uses 7 stages (jobs within each stage run in parallel):

1. `validate` — lint, typecheck, unit tests, migration validation, security audit, openclaw plugin check, commune-cli check
2. `integration` — integration tests with Postgres + Redis service containers (gateway integration suite plus commune-cli bootstrap smoke test)
3. `build-images` — 5 parallel Kaniko builds (unprivileged, registry-cached)
4. `scan` — SAST, secret detection, dependency scanning, Trivy container scanning
5. `package` — release manifest, OpenClaw plugin pack/publish, commune-cli pack/publish, review artifacts
6. `notify` — protected-ref Commune summary trigger into `mycoflux/commune-webhooks`
7. `deploy` — manual downstream trigger into the infrastructure repo

Gating:

- validation runs on merge requests and protected branches
- integration tests run on MRs (with file-change filter), always on default branch and tags
- image builds only run on protected branches or tags
- container scanning blocks on CRITICAL vulnerabilities
- npm package publishes automatically on tags, manually on default branch
- production deploy trigger is manual (`when: manual`)
- Commune summary notification triggers only on protected refs; merge requests rely on the raw GitLab webhook lane owned by infrastructure
- the final production rollout remains the infrastructure repo's protected manual `deploy_commune_release` job

## Security and Maintainability Rules

- Keep runtime secrets in infrastructure-managed protected variables or host secrets, not in repo files or dotenv artifacts.
- Use immutable image tags based on `CI_COMMIT_SHA`.
- Pin shared `include:project` references to a protected tag or full commit SHA.
- Do not hardcode a second registry namespace when `CI_REGISTRY_IMAGE` already provides the canonical path.
- Keep the pipeline declarative and reusable enough that a human or agent can derive the same outputs from the same commit without guessing.

## Known Coupling Points

These files on the infra side currently define the downstream contract:

- [docs/gitlab-ci.md](/Users/boris.wuensche/workspace/ai/private/infrastructure/docs/gitlab-ci.md)
- [ansible/roles/openclaw_deploy/defaults/main.yml](/Users/boris.wuensche/workspace/ai/private/infrastructure/ansible/roles/openclaw_deploy/defaults/main.yml)
- [docs/guides/gitlab-cicd-infrastructure-handoff.md](./gitlab-cicd-infrastructure-handoff.md)

If the plugin package name, plugin version, image names, or registry topology change, update both repos in the same change window.

## Implementation status

The pipeline is implemented in [`.gitlab-ci.yml`](../../.gitlab-ci.yml) at the repo root. It follows the contracts defined in this document and [gitlab-cicd-infrastructure-handoff.md](./gitlab-cicd-infrastructure-handoff.md).

Pipeline stages: `validate` → `integration` → `build-images` → `scan` → `package` → `deploy`.

Key decisions:

- Kaniko (unprivileged) builds all 5 images in parallel with registry-based layer caching
- Kaniko and Trivy trust the runner-mounted registry CA at `/etc/gitlab-runner/certs/registry.gitlab.internal.crt`
- Deploy triggers the infrastructure repo through a multi-project downstream pipeline keyed by `MYCOFLUX_INFRA_PROJECT_PATH`
- The final production rollout stays behind the infrastructure repo's protected manual `deploy_commune_release` job
- OpenClaw plugin publishes automatically on tags, manually on default branch
- Protected default-branch and tag pipelines keep a real `npm pack` artifact for the OpenClaw plugin
- commune-cli (`@commune/cli`) uses the same publish cadence as the OpenClaw plugin (auto on tag, manual on default branch), is bundled to a single `dist/cli.mjs` via tsup, and is exercised end-to-end inside the `integration-tests` job
- Trivy blocks on CRITICAL CVEs, reports HIGH as informational (two-tier approach)
- Bun installed from GitHub releases with version pin (not curl-pipe-bash from bun.sh)
- pnpm cache uses `key:files` based on lockfile hash for proper invalidation
- Gateway integration test captures PID and logs for crash detection
- Notifications use GitLab project webhooks routed through the F057 GitLab formatter into a Commune channel
