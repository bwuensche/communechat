# GitLab CI/CD Infrastructure Handoff

This document is the contract between the Commune application repo and the infrastructure repo.

Use it when creating or editing `.gitlab-ci.yml`, image build jobs, or production deployment jobs.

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

## Required deploy handoff to infrastructure

Before production deploy, CI must provide these exact variables:

- `COMMUNE_MIGRATE_IMAGE`
- `COMMUNE_GATEWAY_IMAGE`
- `COMMUNE_WEB_IMAGE`
- `COMMUNE_ADMIN_GATEWAY_IMAGE`
- `COMMUNE_ADMIN_WEB_IMAGE`
- `COMMUNE_IMAGE_REGISTRY_USER`
- `COMMUNE_IMAGE_REGISTRY_PASSWORD`

The infra repo’s preflight and deploy scripts now depend on those values directly.

If image naming changes, the exact exported values must change too.

## Recommended production handoff values

Example:

```bash
export COMMUNE_MIGRATE_IMAGE="${CI_REGISTRY_IMAGE}/commune-migrate:${CI_COMMIT_SHA}"
export COMMUNE_GATEWAY_IMAGE="${CI_REGISTRY_IMAGE}/commune-gateway:${CI_COMMIT_SHA}"
export COMMUNE_WEB_IMAGE="${CI_REGISTRY_IMAGE}/commune-web:${CI_COMMIT_SHA}"
export COMMUNE_ADMIN_GATEWAY_IMAGE="${CI_REGISTRY_IMAGE}/commune-admin-gateway:${CI_COMMIT_SHA}"
export COMMUNE_ADMIN_WEB_IMAGE="${CI_REGISTRY_IMAGE}/commune-admin-web:${CI_COMMIT_SHA}"
export COMMUNE_IMAGE_REGISTRY_USER="${CI_REGISTRY_USER}"
export COMMUNE_IMAGE_REGISTRY_PASSWORD="${CI_REGISTRY_PASSWORD}"
```

The pipeline and infrastructure handoff must use the exact same strings. Do not hardcode a second flat registry namespace beside `CI_REGISTRY_IMAGE`.

## Recommended production deploy command

After the images are pushed, call the infra deploy script instead of rebuilding deployment logic here:

```bash
cd /path/to/infrastructure
./scripts/commune/deploy.sh --remote
```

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

## Recommended pipeline stages

Recommended high-level order:

1. `lint`
2. `test`
3. `build-images`
4. `push-images`
5. `deploy-prod`

Recommended gating:

- deploy only from protected branches or tags
- require test success before image push
- require image push success before deploy
- keep production deploy manual unless you deliberately want automatic production rollout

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
- export registry credentials
- call the infrastructure repo deploy command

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

- [/Users/boris.wuensche/workspace/ai/private/infrastructure/scripts/commune/deploy-podman.sh](/Users/boris.wuensche/workspace/ai/private/infrastructure/scripts/commune/deploy-podman.sh)
- [/Users/boris.wuensche/workspace/ai/private/infrastructure/scripts/preflight.sh](/Users/boris.wuensche/workspace/ai/private/infrastructure/scripts/preflight.sh)
- [/Users/boris.wuensche/workspace/ai/private/infrastructure/docker/commune/docker-compose.prod.yml](/Users/boris.wuensche/workspace/ai/private/infrastructure/docker/commune/docker-compose.prod.yml)
- [/Users/boris.wuensche/workspace/ai/private/infrastructure/docs/runbook.md](/Users/boris.wuensche/workspace/ai/private/infrastructure/docs/runbook.md)

## Minimal prompt for an agent editing `.gitlab-ci.yml`

Use `docs/guides/gitlab-cicd-infrastructure-handoff.md` as the deployment contract.

Requirements:

- build and push `commune-migrate`, `commune-gateway`, and `commune-web`
- use an unprivileged build path such as Kaniko
- push immutable image tags
- export exact image refs for deploy
- call the infrastructure deploy script instead of reimplementing deployment logic
- do not require privileged runners or Docker-in-Docker
