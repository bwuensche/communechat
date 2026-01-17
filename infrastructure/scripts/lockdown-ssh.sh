#!/bin/bash
# =============================================================================
# SSH Lockdown Script
# =============================================================================
# Run this AFTER verifying WireGuard VPN works!
# This script restricts SSH to only work via the WireGuard interface.
#
# The bootstrap.sh script copies this to /opt/commune/lockdown-ssh.sh on the
# server. Run it there after testing VPN connectivity:
#
#   ssh commune@10.253.47.1 'sudo /opt/commune/lockdown-ssh.sh'
#
# =============================================================================

set -euo pipefail

# VPN network configuration (must match bootstrap.sh)
VPN_SERVER_IP="10.253.47.1"
SSH_PORT="2222"
ADMIN_USER="commune"

echo "=============================================="
echo "  SSH Lockdown - VPN Only Access"
echo "=============================================="
echo ""
echo "WARNING: After this script runs, SSH will ONLY work via WireGuard!"
echo "         Make sure you can connect via: ssh $ADMIN_USER@$VPN_SERVER_IP"
echo ""
read -p "Have you tested VPN SSH access? (yes/no): " confirm
if [[ "$confirm" != "yes" ]]; then
    echo "Aborted. Test VPN first!"
    exit 1
fi

echo "[1/4] Creating hardened SSH configuration..."

# Backup original sshd_config
cp /etc/ssh/sshd_config /etc/ssh/sshd_config.backup.$(date +%Y%m%d)

# Create hardened SSH configuration
cat > /etc/ssh/sshd_config.d/99-commune-hardening.conf << EOF
# Commune SSH Hardening Configuration
# SSH only accessible via WireGuard VPN

# Listen ONLY on WireGuard interface
ListenAddress $VPN_SERVER_IP
Port $SSH_PORT

# Authentication
PermitRootLogin no
PasswordAuthentication no
PubkeyAuthentication yes
AuthenticationMethods publickey
MaxAuthTries 3
MaxSessions 3

# Security
X11Forwarding no
AllowTcpForwarding no
AllowAgentForwarding no
PermitTunnel no

# Performance
UseDNS no
Compression no
ClientAliveInterval 300
ClientAliveCountMax 2
EOF

echo "[2/4] Configuring systemd socket activation for Ubuntu 24.04..."

# Ubuntu 24.04 uses ssh.socket for socket activation
# The Port directive in sshd_config is ignored when socket activation is used
# We must override the socket configuration to use our custom port
mkdir -p /etc/systemd/system/ssh.socket.d
cat > /etc/systemd/system/ssh.socket.d/override.conf << EOF
[Socket]
# Clear default ListenStream and set custom port
ListenStream=
ListenStream=$VPN_SERVER_IP:$SSH_PORT
EOF

echo "[3/4] Updating firewall rules..."

# Remove public SSH access, add VPN-only SSH
ufw delete allow 22/tcp
ufw allow in on wg0 to any port $SSH_PORT proto tcp comment 'SSH via VPN only'

echo "[4/4] Updating fail2ban for new SSH port..."

cat > /etc/fail2ban/jail.local << EOF
[DEFAULT]
bantime = 1h
findtime = 10m
maxretry = 3
banaction = ufw

[sshd]
enabled = true
port = $SSH_PORT
filter = sshd
logpath = /var/log/auth.log
maxretry = 3
EOF

systemctl restart fail2ban

echo ""
echo "=============================================="
echo "  Restarting SSH..."
echo "=============================================="
echo ""
echo "After restart, connect via:"
echo "  ssh -p $SSH_PORT $ADMIN_USER@$VPN_SERVER_IP"
echo ""
read -p "Press Enter to restart SSH..."

# Ubuntu 24.04 uses ssh.service (not sshd) and ssh.socket for socket activation
# We need to reload systemd to pick up the socket override, then restart both
systemctl daemon-reload
systemctl restart ssh.socket
systemctl restart ssh

echo ""
echo "SSH locked down. Connect via WireGuard only."
echo "If locked out, use Hetzner Console for emergency access."
