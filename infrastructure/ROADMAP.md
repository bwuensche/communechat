# Infrastructure Roadmap

Prioritized improvements beyond the quick wins already implemented. Each item includes effort estimate, impact, and implementation guidance.

## 1-2 Weeks: High-Impact Improvements

### 1. GitHub Actions CI Pipeline

**Effort**: 2 hours | **Impact**: Automated quality gate prevents broken deploys

Create `.github/workflows/ci.yml`:

```yaml
name: CI
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm lint
      - run: pnpm typecheck
      - run: pnpm test
```

Optional additions:

- Add `trivy` container scanning step after image build
- Add a deploy job triggered on tag push that mirrors `build-push.sh` logic
- Cache Docker layers with `docker/build-push-action`

---

### 2. Docker Socket Proxy for Traefik

**Effort**: 1 hour | **Impact**: Limits blast radius if Traefik is compromised

Currently Traefik has read access to the Docker socket, which allows reading environment variables (containing all secrets) from every container.

**Implementation**: Add to `docker-compose.prod.yml`:

```yaml
  docker-socket-proxy:
    image: tecnativa/docker-socket-proxy:0.3
    container_name: commune-socket-proxy
    restart: unless-stopped
    environment:
      CONTAINERS: 1
      NETWORKS: 1
      SERVICES: 1
      TASKS: 1
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
    networks:
      - internal
    logging: *default-logging
    deploy:
      resources:
        limits:
          memory: 64M
          cpus: '0.10'
```

Then update `traefik`:

- Remove: `/var/run/docker.sock:/var/run/docker.sock:ro` from volumes
- Add: `DOCKER_HOST=tcp://docker-socket-proxy:2375` to environment
- Add `internal` to its networks list
- Update `traefik.yml` docker endpoint: `endpoint: "tcp://docker-socket-proxy:2375"`

---

### 3. Uptime Monitoring (Uptime Kuma)

**Effort**: 1 hour | **Impact**: Alerting for downtime, disk pressure, service failures

Add to `docker-compose.prod.yml`:

```yaml
  uptime-kuma:
    image: louislam/uptime-kuma:1
    container_name: commune-uptime
    restart: unless-stopped
    volumes:
      - uptime_data:/app/data
    networks:
      - web
      - internal
    labels:
      - "traefik.enable=true"
      - "traefik.http.routers.uptime.rule=Host(`status.${DOMAIN}`)"
      - "traefik.http.routers.uptime.entrypoints=websecure"
      - "traefik.http.routers.uptime.tls.certresolver=letsencrypt"
      - "traefik.http.routers.uptime.middlewares=admin-whitelist@file,security-headers@file"
      - "traefik.http.services.uptime.loadbalancer.server.port=3001"
    logging: *default-logging
    deploy:
      resources:
        limits:
          memory: 256M
          cpus: '0.25'
```

Add volume: `uptime_data: { name: commune-uptime-data }`

Also uncomment the VPN-only IP whitelist in `traefik/dynamic/middlewares.yml`:

```yaml
admin-whitelist:
  ipWhiteList:
    sourceRange:
      - "10.253.47.0/24"
```

Configure monitors for: gateway /health, chat /health, media /health, PostgreSQL, Redis, LiveKit signal, web frontend, S3 API.

---

### 4. Offsite Backups

**Effort**: 2 hours | **Impact**: Protects against total host loss (disk failure, DC issue)

**Option A — Hetzner Object Storage** (cheapest, same provider):

1. Create a Hetzner Object Storage bucket via console
2. Add credentials to `.env.prod`: `OFFSITE_S3_ENDPOINT`, `OFFSITE_S3_KEY`, `OFFSITE_S3_SECRET`
3. Extend `pg_backup.sh` to upload to offsite S3 after local backup
4. Add a MinIO `mc mirror` step for file uploads

**Option B — Hetzner Volume Snapshots via API**:

1. Create an API-only token with snapshot permissions
2. Add a cron job: `hcloud volume create-snapshot commune-data --description "nightly-$(date +%Y%m%d)"`
3. This captures all Docker volumes atomically (Postgres, Redis, MinIO, certs)
4. Prune snapshots older than 14 days

**Option C — Backblaze B2** (free 10GB):

1. Create B2 bucket and application key
2. Use `rclone` to sync backup directory and MinIO data

Recommendation: Start with **Option A** since you already use Hetzner. Add Option B for atomic point-in-time recovery.

---

### 5. Lock MinIO Console to VPN Only

**Effort**: 15 minutes | **Impact**: Reduces attack surface on management interface

In `traefik/dynamic/middlewares.yml`, uncomment and enable the `admin-whitelist` middleware:

```yaml
admin-whitelist:
  ipWhiteList:
    sourceRange:
      - "10.253.47.0/24" # WireGuard VPN only
```

In `docker-compose.prod.yml`, add it to the MinIO console router labels:

```
traefik.http.routers.minio-console.middlewares=admin-whitelist@file,basic-auth@file,security-headers@file
```

---

### 6. Terraform Remote State

**Effort**: 1 hour | **Impact**: State durability, prevents loss if laptop is wiped

Add S3 backend to `infrastructure/terraform/versions.tf`:

```hcl
terraform {
  backend "s3" {
    bucket                      = "commune-terraform-state"
    key                         = "production/terraform.tfstate"
    region                      = "us-east-1"
    endpoint                    = "https://s3.communechat.space"
    skip_credentials_validation = true
    skip_metadata_api_check     = true
    skip_region_validation      = true
    force_path_style            = true
  }
}
```

Steps:

1. Create `commune-terraform-state` bucket in MinIO (private, no anonymous access)
2. Run `terraform init -migrate-state` to move existing state to remote
3. Verify with `terraform state list`

Alternative (simpler): Add `terraform.tfstate` to the backup cron job.

---

### 7. Container Image Scanning

**Effort**: 30 minutes | **Impact**: Catches known CVEs before deploy

Add to `build-push.sh` after each image build:

```bash
if command -v trivy &> /dev/null; then
    log_info "Scanning $image for vulnerabilities..."
    trivy image --severity HIGH,CRITICAL --exit-code 1 "$image" || {
        log_warn "Vulnerabilities found in $image (continuing anyway)"
    }
fi
```

Install trivy locally: `brew install trivy`

For CI/CD, use `aquasecurity/trivy-action` in GitHub Actions.

---

### 8. Disaster Recovery Runbook

**Effort**: 2 hours | **Impact**: Reduces recovery time from hours to minutes

Create `infrastructure/DISASTER_RECOVERY.md` covering:

1. **Scenario: Service crash** — `docker compose restart <service>`, check logs
2. **Scenario: Host unresponsive** — Hetzner console access, hard reboot, verify VPN
3. **Scenario: Disk full** — Identify culprit (`du -sh /var/lib/docker/`), prune images/logs
4. **Scenario: Database corruption** — Stop services, restore from backup, verify data
5. **Scenario: Total host loss** — Provision new CX42, run bootstrap.sh, restore backups, deploy
6. **Scenario: Compromised secrets** — Rotate all secrets via `secrets-init.sh`, redeploy
7. **Scenario: SSL cert issues** — Check Traefik logs, verify DNS, clear acme.json if needed

Each scenario should include exact commands and expected outputs.

---

## Longer-Term (Optional)

### 9. Hetzner Volume Snapshots via API

**Effort**: 2 hours | **Impact**: Atomic point-in-time recovery for all volumes

Use the Hetzner Cloud API to create nightly volume snapshots. This captures Postgres, Redis, MinIO, and certs in a single consistent snapshot.

```bash
#!/bin/bash
# Nightly snapshot via Hetzner API
HCLOUD_TOKEN="..."
SERVER_ID="..."
curl -X POST "https://api.hetzner.cloud/v1/servers/$SERVER_ID/actions/create_image" \
  -H "Authorization: Bearer $HCLOUD_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"description": "nightly-'$(date +%Y%m%d)'", "type": "snapshot"}'
```

Add to cron, prune snapshots older than 14 days.

---

### 10. SOPS Encryption for Secrets

**Effort**: 1 hour | **Impact**: Secrets encrypted at rest on disk and in backups

```bash
# Install sops + age
brew install sops age

# Generate age key (store private key in password manager)
age-keygen -o ~/.config/sops/age/keys.txt

# Encrypt .env.prod
sops -e --age $(age-keygen -y ~/.config/sops/age/keys.txt) .env.prod > .env.prod.enc

# Decrypt for deploy
sops -d .env.prod.enc > .env.prod
```

Update `deploy.sh` to decrypt before use and delete plaintext after deploy.

---

### 11. Automated Dependency Updates

**Effort**: 30 minutes | **Impact**: Security patches for base images, dependencies

Add `renovate.json` to repo root:

```json
{
  "$schema": "https://docs.renovatebot.com/renovate-schema.json",
  "extends": ["config:recommended"],
  "docker-compose": { "enabled": true },
  "dockerfile": { "enabled": true },
  "packageRules": [
    {
      "matchManagers": ["dockerfile"],
      "automerge": false,
      "labels": ["dependencies", "docker"]
    }
  ]
}
```

Install the Renovate GitHub App on the repository.

---

### 12. Multi-Node Path (if ever needed)

If traffic outgrows a single CX42:

1. **Horizontal**: Add a second CX42, split stateful (Postgres+Redis+MinIO on host A) from stateless (app services on host B) behind Hetzner Load Balancer
2. **Managed services**: Migrate Postgres to Hetzner Managed Database, Redis to managed Redis
3. **Container orchestration**: Move to Docker Swarm (minimal lift from compose) or K3s (if you need auto-scaling)
4. **LiveKit**: Enable Redis-backed multi-node mode (config already has commented-out Redis section)

This is unlikely needed until 1000+ concurrent users given the CX42 specs.
