# WireGuard VPN Configuration

This directory contains WireGuard configuration templates for secure admin access.

## Overview

- SSH is NOT exposed on the public internet
- Admin access is only possible via WireGuard VPN
- SSH listens on `10.100.0.1:2222` (WireGuard interface only)

## Setup Instructions

### 1. Generate Client Keys (on your local machine)

```bash
# Install WireGuard (macOS)
brew install wireguard-tools

# Generate key pair
wg genkey | tee privatekey | wg pubkey > publickey

# View your keys
cat privatekey  # Keep this SECRET
cat publickey   # Use this in bootstrap.sh
```

### 2. Edit Bootstrap Script

Edit `scripts/bootstrap.sh` and set:
- `ADMIN_SSH_KEY` - Your SSH public key
- `WG_CLIENT_PUBLIC_KEY` - Your WireGuard public key from step 1

### 3. Run Bootstrap on Server

```bash
# SSH into server with password (last time!)
ssh root@49.13.157.223

# Copy and run bootstrap script
# After completion, save the SERVER PUBLIC KEY displayed
```

### 4. Create Client Config

Create `/etc/wireguard/commune.conf` on your local machine:

```ini
[Interface]
PrivateKey = <YOUR_CLIENT_PRIVATE_KEY_FROM_STEP_1>
Address = 10.100.0.2/32

[Peer]
PublicKey = <SERVER_PUBLIC_KEY_FROM_BOOTSTRAP>
Endpoint = 49.13.157.223:51820
AllowedIPs = 10.100.0.0/24
PersistentKeepalive = 25
```

### 5. Connect

```bash
# Start VPN
sudo wg-quick up commune

# Check status
sudo wg show

# SSH via VPN
ssh -p 2222 commune@10.100.0.1

# Stop VPN when done
sudo wg-quick down commune
```

## Troubleshooting

### Can't connect to WireGuard
- Check your public IP hasn't changed
- Verify firewall allows UDP 51820
- Check server WireGuard status: `sudo wg show`

### SSH connection refused
- Ensure WireGuard VPN is connected: `sudo wg show`
- SSH only works via VPN IP: `ssh -p 2222 commune@10.100.0.1`

### Emergency access
- Use Hetzner Console (browser-based VNC) at console.hetzner.cloud
- This bypasses network and allows direct console access
