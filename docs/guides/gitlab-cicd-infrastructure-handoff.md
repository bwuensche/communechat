# GitLab CI/CD Infrastructure Handoff

This document is the contract between the Commune application repo and the infrastructure repo.

Use it when creating or editing `.gitlab-ci.yml`, image build jobs, or production deployment jobs.

For the Commune-repo implementation details, package publishing, and recommended review artifacts, also see [gitlab-cicd-commune-agent-handoff.md](./gitlab-cicd-commune-agent-handoff.md).

## Goal

The GitLab pipeline must build and publish the five production images that the infrastructure repo deploys on the Commune server via Podman + Quadlet:

- `commune-migrate`
- `commune-gateway`
- `commune-web`
- `commune-admin-gateway`
- `commune-admin-web`

The infrastructure repo does not infer image names. It expects explicit image references.

## Where production deployment lives

Production deployment is owned by the sibling infrastructure repo:

- infra repo path: `/Users/boris.wuensche/workspace/ai/private/infrastructure`
- Commune deploy entrypoint: [/Users/boris.wuensche/workspace/ai/private/infrastructure/scripts/commune/deploy.sh](/Users/boris.wuensche/workspace/ai/private/infrastructure/scripts/commune/deploy.sh)
- full environment launch: [/Users/boris.wuensche/workspace/ai/private/infrastructure/scripts/launch.sh](/Users/boris.wuensche/workspace/ai/private/infrastructure/scripts/launch.sh)

This repo should build images and hand off exact image references. It should not duplicate infrastructure deployment logic.

## Commune Delivery Lanes

GitLab-to-Commune delivery now uses two lanes:

- raw lane: the infrastructure repo owns GitLab project-hook reconciliation for `mycoflux/commune/app`, posting merge request, pipeline, deployment, and release events directly to Commune's `gitlab-project-events` webhook
- summary lane: this repo triggers `mycoflux/commune-webhooks` on protected refs so a small producer can post curated generic GenUI CI summaries into `monitoring-digests`

The summary trigger passes only non-secret context such as project path, pipeline URL, ref, SHA, changed delivery areas, and a recommended next step. The producer project keeps the actual `COMMUNE_OBSERVABILITY_DIGEST_WEBHOOK_URL` secret.

## Production runtime assumptions

Production no longer runs the Commune stack with Docker Compose.

Current production model:

- Commune host runtime: Podman + Quadlet
- reverse proxy: Traefik file provider only
- deployment style: explicit image refs passed into infra deploy scripts
- private registry: `https://registry.gitlab.internal:5050`
- canonical app project path: `mycoflux/commune/app`

Implication for CI:

- do not assume `docker compose up` is the production deploy mechanism
- do not assume Traefik discovers routes from container labels
- do not design CI around privileged Docker access on the target host

## Images the pipeline must build

The deployable production images and their build contexts are:

| Runtime role        | Dockerfile                       | Recommended image reference                        |
| ------------------- | -------------------------------- | -------------------------------------------------- |
| Database migrations | `packages/db/Dockerfile.migrate` | `${CI_REGISTRY_IMAGE}/commune-migrate:<tag>`       |
| API gateway         | `apps/gateway/Dockerfile`        | `${CI_REGISTRY_IMAGE}/commune-gateway:<tag>`       |
| Web frontend        | `apps/web/Dockerfile`            | `${CI_REGISTRY_IMAGE}/commune-web:<tag>`           |
| Admin API gateway   | `apps/admin-gateway/Dockerfile`  | `${CI_REGISTRY_IMAGE}/commune-admin-gateway:<tag>` |
| Admin web frontend  | `apps/admin/Dockerfile`          | `${CI_REGISTRY_IMAGE}/commune-admin-web:<tag>`     |

For the current `mycoflux/commune/app` project, `CI_REGISTRY_IMAGE` resolves to:

- `registry.gitlab.internal:5050/mycoflux/commune/app`

Recommended tag strategy:

- immutable production tag: commit SHA
- optional branch tag: branch slug for non-production use only
- do not rely on `latest` for production rollout

## Registry contract

Current production registry:

- `registry.gitlab.internal:5050`

Properties:

- private network only
- HTTPS with the internal infrastructure CA
- authentication required
- trusted explicitly by the Commune host runtime

The pipeline must use CI variables or deploy tokens for registry auth. Do not hardcode registry credentials into the repo or image build files.

## Runner constraints

The GitLab runner is intentionally hardened:

- Docker executor
- `privileged = false`
- no Docker-in-Docker
- no Docker socket mount

Build implications:

- prefer Kaniko or another unprivileged image build path
- do not require `docker build`
- do not assume root-level container access from CI jobs

Registry CA implications:

- GitLab Runner jobs already receive the private registry CA at `/etc/gitlab-runner/certs/registry.gitlab.internal.crt`
- prefer Kaniko `--registry-certificate "${CI_REGISTRY}=/etc/gitlab-runner/certs/registry.gitlab.internal.crt"` over an extra repo-specific CA file variable
- container scanners should trust the same mounted cert path instead of inventing a second CA input

## Required deploy handoff to infrastructure

Before production deploy, CI must provide these exact variables:

- `COMMUNE_MIGRATE_IMAGE`
- `COMMUNE_GATEWAY_IMAGE`
- `COMMUNE_WEB_IMAGE`
- `COMMUNE_ADMIN_GATEWAY_IMAGE`
- `COMMUNE_ADMIN_WEB_IMAGE`

The infra repo’s preflight and deploy scripts now depend on those values directly.

If image naming changes, the exact exported values must change too.

Do not pass registry credentials through the image handoff by default. If cross-project registry pulls require a long-lived credential, keep that protected read-only credential in `mycoflux/infrastructure`, not in the Commune app pipeline's dotenv output.

## Recommended production handoff values

Example:

```bash
export COMMUNE_MIGRATE_IMAGE="${CI_REGISTRY_IMAGE}/commune-migrate:${CI_COMMIT_SHA}"
export COMMUNE_GATEWAY_IMAGE="${CI_REGISTRY_IMAGE}/commune-gateway:${CI_COMMIT_SHA}"
export COMMUNE_WEB_IMAGE="${CI_REGISTRY_IMAGE}/commune-web:${CI_COMMIT_SHA}"
export COMMUNE_ADMIN_GATEWAY_IMAGE="${CI_REGISTRY_IMAGE}/commune-admin-gateway:${CI_COMMIT_SHA}"
export COMMUNE_ADMIN_WEB_IMAGE="${CI_REGISTRY_IMAGE}/commune-admin-web:${CI_COMMIT_SHA}"
```

The pipeline and infrastructure handoff must use the exact same strings. Do not hardcode a second flat registry namespace beside `CI_REGISTRY_IMAGE`.

## Recommended production deploy trigger

After the images are pushed, trigger `mycoflux/infrastructure` instead of rebuilding deployment logic here.
The downstream infra pipeline now exposes a protected manual `deploy_commune_release` job that runs [scripts/commune/deploy.sh](/Users/boris.wuensche/workspace/ai/private/infrastructure/scripts/commune/deploy.sh).

Recommended GitLab shape:

```yaml
deploy-production:
  stage: deploy
  trigger:
    project: $MYCOFLUX_INFRA_PROJECT_PATH
    branch: main
  variables:
    COMMUNE_RELEASE_SHA: $COMMUNE_RELEASE_SHA
    COMMUNE_MIGRATE_IMAGE: $COMMUNE_MIGRATE_IMAGE
    COMMUNE_GATEWAY_IMAGE: $COMMUNE_GATEWAY_IMAGE
    COMMUNE_WEB_IMAGE: $COMMUNE_WEB_IMAGE
    COMMUNE_ADMIN_GATEWAY_IMAGE: $COMMUNE_ADMIN_GATEWAY_IMAGE
    COMMUNE_ADMIN_WEB_IMAGE: $COMMUNE_ADMIN_WEB_IMAGE
```

Do not hardcode a numeric infra project ID when the repo-managed project path already exists.
If your GitLab instance scopes multi-project CI job tokens, allow `mycoflux/commune/app` to start downstream pipelines in `mycoflux/infrastructure`.

For first-time environment bootstrap, production launch still happens from the infra repo:

```bash
cd /path/to/infrastructure
./scripts/launch.sh admin@example.com [runner-token]
```

## What each image is expected to do

### `commune-migrate`

- runs DB migrations non-interactively
- exits non-zero on failure
- does not require prompts

Build source:

- `packages/db/Dockerfile.migrate`

### `commune-gateway`

- serves the production API
- listens on internal port `3000`
- assumes TLS is terminated upstream by Traefik
- uses env-driven URLs for Postgres, Redis, LiveKit, and S3
- issues `__Host-` prefixed auth cookies (`__Host-access_token`, `__Host-refresh_token`). The reverse proxy MUST NOT add or rewrite a `Domain` attribute on `Set-Cookie` headers, and MUST preserve `Path=/` and `Secure`. Traefik's default pass-through behavior is fine; any middleware that manipulates cookies (e.g. `headers.customResponseHeaders` touching `Set-Cookie`, or domain rewriting) will cause the browser to silently reject the cookie and first-login will appear to succeed but no session is established.

Build source:

- `apps/gateway/Dockerfile`

### `commune-web`

- serves the production frontend
- currently outputs a static site served by nginx in the runtime image

Build source:

- `apps/web/Dockerfile`

### `commune-admin-gateway`

- serves the VPN-only admin API on internal port `3005`
- must only be routed behind the private `admin.chat.mycoflux.net` hostname
- uses the same Postgres and Redis backends as the main gateway

Build source:

- `apps/admin-gateway/Dockerfile`

### `commune-admin-web`

- serves the VPN-only admin SPA
- expects same-origin `/api` traffic to be routed to `commune-admin-gateway`

Build source:

- `apps/admin/Dockerfile`

## Production-owned concerns that CI should not redefine

These are owned by infrastructure, not by this repo:

- TLS
- DNS
- firewall rules
- WireGuard
- Traefik route declarations
- Podman Quadlet unit layout
- secret installation on hosts
- private admin hostnames

Relevant public endpoints today:

- `https://chat.mycoflux.net`
- `https://api.chat.mycoflux.net`
- `https://auth.mycoflux.net`
- `wss://rtc.chat.mycoflux.net`

Relevant VPN-only endpoints today:

- `https://admin.chat.mycoflux.net`
- `https://auth-admin.mycoflux.net`
- `https://seaweed-admin.chat.mycoflux.net`
- `https://s3.chat.mycoflux.net`

## Pipeline stages

The implemented pipeline uses 6 stages:

1. `validate` — lint, typecheck, unit tests, migration validation, security audit (parallel)
2. `integration` — integration tests with Postgres + Redis service containers
3. `build-images` — 5 parallel Kaniko builds
4. `scan` — SAST, secret detection, dependency scanning, Trivy container scanning
5. `package` — release manifest, OpenClaw plugin pack/publish, review artifacts
6. `notify` — protected-ref Commune summary trigger into `mycoflux/commune-webhooks`
7. `deploy` — manual downstream trigger into the infrastructure repo

Gating:

- deploy only from protected branches or tags
- require test success before image build
- require image build success before deploy
- container scanning blocks on CRITICAL vulnerabilities
- downstream deploy trigger is manual (`when: manual`)
- infrastructure still owns the final protected manual `deploy_commune_release` action

## Rollback procedure

Production images use immutable SHA tags, so any previous commit's images remain in the registry.

To roll back:

1. Navigate to the last known-good pipeline in the GitLab CI/CD > Pipelines UI
2. Click "Retry" on that pipeline's `deploy-production` job — it will create a new downstream infra pipeline seeded with the old image manifest
3. Open the resulting `mycoflux/infrastructure` pipeline and run the manual `deploy_commune_release` job
4. Verify health at `https://api.chat.mycoflux.net/health`

Alternatively, start a manual `main` pipeline in `mycoflux/infrastructure`, provide the old `COMMUNE_*_IMAGE` values, and run `deploy_commune_release`.

## Example responsibility split

### Build/push jobs

- build `commune-migrate`
- build `commune-gateway`
- build `commune-web`
- build `commune-admin-gateway`
- build `commune-admin-web`
- push all five images to `registry.gitlab.internal:5050`

### Deploy job

- export the exact five image refs
- trigger `mycoflux/infrastructure` by project path
- let infrastructure keep its own protected deploy-only secrets and manual gate

## What not to do

- do not assume production uses `docker compose up`
- do not use floating production image refs by default
- do not invent registry paths without checking this document
- do not duplicate the infra deploy logic here
- do not bake secrets into images
- do not introduce Docker-in-Docker or privileged runner requirements

## If you change the deploy contract

If you change any of the following, update the infrastructure repo in the same change or in a coordinated follow-up:

- image names
- registry host/path
- new deployable production services
- runtime ports
- migration behavior
- production env contract

Minimum infra files likely affected:

- [/Users/boris.wuensche/workspace/ai/private/infrastructure/.gitlab-ci.yml](/Users/boris.wuensche/workspace/ai/private/infrastructure/.gitlab-ci.yml)
- [/Users/boris.wuensche/workspace/ai/private/infrastructure/docs/gitlab-ci.md](/Users/boris.wuensche/workspace/ai/private/infrastructure/docs/gitlab-ci.md)
- [/Users/boris.wuensche/workspace/ai/private/infrastructure/scripts/commune/deploy.sh](/Users/boris.wuensche/workspace/ai/private/infrastructure/scripts/commune/deploy.sh)
- [/Users/boris.wuensche/workspace/ai/private/infrastructure/scripts/commune/deploy-podman.sh](/Users/boris.wuensche/workspace/ai/private/infrastructure/scripts/commune/deploy-podman.sh)
- [/Users/boris.wuensche/workspace/ai/private/infrastructure/scripts/preflight.sh](/Users/boris.wuensche/workspace/ai/private/infrastructure/scripts/preflight.sh)
- [/Users/boris.wuensche/workspace/ai/private/infrastructure/docs/runbook.md](/Users/boris.wuensche/workspace/ai/private/infrastructure/docs/runbook.md)

## Implementation status

The pipeline is implemented in [`.gitlab-ci.yml`](../../.gitlab-ci.yml) at the repo root. It follows the contracts defined in this document and [gitlab-cicd-commune-agent-handoff.md](./gitlab-cicd-commune-agent-handoff.md).

Key decisions:

- Kaniko (unprivileged) builds all 5 images in parallel with registry-based layer caching
- Runner-mounted registry CA at `/etc/gitlab-runner/certs/registry.gitlab.internal.crt` is the trust source for Kaniko and Trivy
- Deploy triggers the infrastructure repo through a multi-project downstream pipeline keyed by `MYCOFLUX_INFRA_PROJECT_PATH`
- The final production rollout stays behind the infrastructure repo's protected manual `deploy_commune_release` job
- Trivy blocks on CRITICAL CVEs, reports HIGH as informational
- Bun installed from GitHub releases (not curl-pipe-bash from bun.sh)
- Notifications use GitLab project webhooks routed through the F057 GitLab formatter

## CI model: GitHub Actions vs GitLab

This project uses a two-tier CI model:

- **GitHub Actions** (`.github/workflows/ci.yml`): Fast validation gate for PRs — lint, typecheck, unit tests, migration validation, security audit. No integration tests or image builds.
- **GitLab CI** (`.gitlab-ci.yml`): Full pipeline — all validation plus integration tests, image builds, container scanning, package publishing, and deployment.

GitHub Actions is the fast feedback loop for development. GitLab CI is the authoritative gate for deployment. If a PR passes GitHub CI but hasn't run through GitLab, it has not been fully validated.

## Minimal prompt for an agent editing `.gitlab-ci.yml`

Use `docs/guides/gitlab-cicd-infrastructure-handoff.md` as the deployment contract.

Requirements:

- build and push `commune-migrate`, `commune-gateway`, `commune-web`, `commune-admin-gateway`, and `commune-admin-web`
- use an unprivileged build path such as Kaniko
- push immutable image tags
- export exact image refs for deploy
- trigger the infrastructure repo by project path instead of reimplementing deployment logic
- do not require privileged runners or Docker-in-Docker
