# WireGuard VPN Configuration

This directory contains WireGuard configuration templates for secure admin access.

## Overview

- SSH is NOT exposed on the public internet (after lockdown)
- Admin access is only possible via WireGuard VPN
- SSH listens on `10.253.47.1:2222` (WireGuard interface only)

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
# SSH into server with password
ssh root@<SERVER_IP>

# Copy and run bootstrap script
# After completion, save the SERVER PUBLIC KEY displayed

# Note: SSH remains accessible on port 22 after bootstrap
# This allows you to test VPN before locking down
```

### 4. Create Client Config

Create `/etc/wireguard/commune.conf` on your local machine:

```ini
[Interface]
PrivateKey = <YOUR_CLIENT_PRIVATE_KEY_FROM_STEP_1>
Address = 10.253.47.2/32

[Peer]
PublicKey = <SERVER_PUBLIC_KEY_FROM_BOOTSTRAP>
Endpoint = <SERVER_IP>:51820
AllowedIPs = 10.253.47.0/24
PersistentKeepalive = 25
```

### 5. Test VPN Connection

```bash
# Start VPN
sudo wg-quick up commune

# Check status
sudo wg show

# Test SSH via VPN (still on port 22 before lockdown)
ssh commune@10.253.47.1

# Stop VPN when done
sudo wg-quick down commune
```

### 6. Lock Down SSH (Important!)

Once VPN is working, run the lockdown script to disable public SSH:

```bash
# Via VPN connection
ssh commune@10.253.47.1 'sudo /opt/commune/lockdown-ssh.sh'

# After lockdown, SSH only works via VPN on port 2222
ssh -p 2222 commune@10.253.47.1
```

## Two-Script Workflow

The setup is intentionally split into two scripts for safety:

1. **bootstrap.sh** - Sets up VPN, user, firewall. SSH remains open on all interfaces.
2. **lockdown-ssh.sh** - Restricts SSH to VPN only. Run AFTER testing VPN works.

This prevents accidental lockout if VPN configuration has issues.

## Troubleshooting

### Can't connect to WireGuard

- Check your public IP hasn't changed
- Verify firewall allows UDP 51820
- Check server WireGuard status: `sudo wg show`

### SSH connection refused (after lockdown)

- Ensure WireGuard VPN is connected: `sudo wg show`
- SSH only works via VPN IP: `ssh -p 2222 commune@10.253.47.1`

### Emergency access

- Use Hetzner Console (browser-based VNC) at console.hetzner.cloud
- This bypasses network and allows direct console access
