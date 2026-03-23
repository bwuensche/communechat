# Commune Infrastructure

Infrastructure as Code for deploying Commune on Hetzner Cloud.

## Overview

```
Server: Hetzner CX42 (8 vCPU, 16GB RAM, 160GB NVMe)
IP: 49.13.157.223
Domain: communechat.space
```

## Security Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                    Internet                                      │
├─────────────────────────────────────────────────────────────────┤
│  Hetzner Cloud Firewall                                          │
│  ├── 80/tcp   → Traefik (redirect to HTTPS)                     │
│  ├── 443/tcp  → Traefik (HTTPS termination)                     │
│  ├── 7880/tcp → LiveKit (WebSocket signal)                      │
│  ├── 7881/tcp → LiveKit (TURN/TLS)                              │
│  ├── 50000-60000/udp → LiveKit (WebRTC media)                   │
│  └── 51820/udp → WireGuard VPN (admin IPs only)                 │
├─────────────────────────────────────────────────────────────────┤
│  SSH NOT EXPOSED - Only via WireGuard VPN (10.253.47.1:2222)     │
└─────────────────────────────────────────────────────────────────┘
```

## Quick Start

### Prerequisites

On your local machine:

```bash
# Install tools
brew install wireguard-tools terraform

# Generate WireGuard keys
wg genkey | tee privatekey | wg pubkey > publickey
cat publickey  # Save this for bootstrap.sh
```

### Step 1: Bootstrap Server (One-Time)

```bash
# Edit bootstrap.sh with your SSH key and WireGuard public key
vim scripts/bootstrap.sh

# SSH into server with password (last time!)
ssh root@49.13.157.223

# Copy and run bootstrap script on server
# After completion, SAVE the server's WireGuard public key displayed
```

### Step 2: Configure WireGuard Client

Create `/etc/wireguard/commune.conf` on your local machine:

```ini
[Interface]
PrivateKey = <YOUR_PRIVATE_KEY_FROM_PREREQUISITES>
Address = 10.253.47.2/32

[Peer]
PublicKey = <SERVER_PUBLIC_KEY_FROM_BOOTSTRAP>
Endpoint = 49.13.157.223:51820
AllowedIPs = 10.253.47.0/24
PersistentKeepalive = 25
```

```bash
# Connect via VPN
sudo wg-quick up commune

# Test SSH via VPN
ssh -p 2222 commune@10.253.47.1
```

### Step 3: Apply Terraform Firewall

```bash
cd terraform

# Copy and edit variables
cp terraform.tfvars.example terraform.tfvars
vim terraform.tfvars  # Add your Hetzner token and server ID

# Apply
terraform init
terraform plan
terraform apply
```

### Step 4: Deploy Application

```bash
# On your local machine, generate secrets
cd scripts
./secrets-init.sh > ../docker/.env.prod

# Copy to server via VPN
scp -P 2222 -r ../docker commune@10.253.47.1:/opt/commune/

# SSH to server and deploy
ssh -p 2222 commune@10.253.47.1
cd /opt/commune
./scripts/deploy.sh
```

## Directory Structure

```
infrastructure/
├── terraform/           # Hetzner Cloud resources
│   ├── main.tf          # Firewall rules
│   ├── variables.tf     # Input variables
│   └── outputs.tf       # Output values
├── docker/              # Production Docker stack
│   ├── docker-compose.prod.yml
│   ├── traefik/         # Reverse proxy config
│   ├── livekit/         # Media server config
│   ├── postgres/        # Backup scripts
│   ├── seaweedfs/       # S3 auth config (s3.json)
│   └── nginx/           # Static file server
├── scripts/             # Deployment scripts
│   ├── bootstrap.sh     # One-time server setup
│   ├── deploy.sh        # Regular deployments
│   ├── secrets-init.sh  # Generate secrets
│   └── backfill-embeddings.ts  # Backfill vector embeddings
└── wireguard/           # VPN configuration
    ├── README.md        # Setup instructions
    └── client.conf.template
```

## Endpoints

| Service        | URL                             |
| -------------- | ------------------------------- |
| Web App        | https://communechat.space       |
| API            | https://api.communechat.space   |
| LiveKit        | wss://livekit.communechat.space |
| S3 (SeaweedFS) | https://s3.communechat.space    |
| Ollama         | http://ollama:11434 (internal)  |

## Operations

### View Logs

```bash
ssh -p 2222 commune@10.253.47.1
cd /opt/commune
./scripts/deploy.sh --logs          # All services
./scripts/deploy.sh --logs gateway  # Specific service
```

### Restart Services

```bash
./scripts/deploy.sh --restart
```

### Database Backup

```bash
docker exec commune-postgres /usr/local/bin/pg_backup.sh
```

### Update Deployment

```bash
./scripts/deploy.sh  # Pulls images, runs migrations, restarts
```

## Ollama & Vector Search

The stack includes an [Ollama](https://ollama.com) container for generating text embeddings used by vector search (semantic message/artifact search).

### Configuration (.env.prod)

```bash
OLLAMA_URL=http://ollama:11434       # Internal Docker network URL
EMBEDDING_MODEL=nomic-embed-text     # Embedding model (768 dimensions)
EMBEDDING_DIMENSIONS=768
VECTOR_SEARCH_ENABLED=false          # Set to true to enable
```

Vector search is **disabled by default**. To enable:

1. Set `VECTOR_SEARCH_ENABLED=true` in `.env.prod`
2. Pull the embedding model inside the container:
   ```bash
   docker exec commune-ollama ollama pull nomic-embed-text
   ```
3. Restart the gateway: `docker compose restart gateway`

### Backfilling Existing Data

After enabling vector search, backfill embeddings for existing messages and artifacts:

```bash
bun run infrastructure/scripts/backfill-embeddings.ts
```

Options:

- `--batch-size=50` — Number of records per batch (default: 50)
- `--type=message|artifact` — Backfill only messages or artifacts
- `--cursor=<uuid>` — Resume from a specific record ID

### Resource Usage

Ollama is configured with 1.5GB memory and 1 CPU core. The `nomic-embed-text` model is lightweight (~275MB). Embedding latency is ~20ms per text.

## Security Checklist

- [ ] SSH key configured (no password auth)
- [ ] WireGuard VPN configured and tested
- [ ] Terraform firewall applied
- [ ] All secrets generated with `secrets-init.sh`
- [ ] SSL certificates issued (automatic via Let's Encrypt)
- [ ] Backup encryption key generated and stored securely
- [ ] SeaweedFS S3 auth configured via s3.json

## Troubleshooting

### Can't connect via WireGuard

1. Check your IP hasn't changed: `curl ifconfig.me`
2. Verify WireGuard is running on server: `ssh root@49.13.157.223` via Hetzner Console
3. Check server WireGuard status: `sudo wg show`

### SSL certificate not issued

1. Check Traefik logs: `docker logs commune-traefik`
2. Verify DNS points to server: `dig communechat.space`
3. Check port 80 is open for ACME challenge

### Services not starting

1. Check Docker logs: `docker compose -f docker-compose.prod.yml logs`
2. Verify `.env.prod` exists and has all variables
3. Check disk space: `df -h`

## Emergency Access

If locked out of VPN/SSH:

1. Go to https://console.hetzner.cloud
2. Select your server
3. Click "Console" for browser-based VNC access
4. Login as root (if you set root password) or use rescue mode
