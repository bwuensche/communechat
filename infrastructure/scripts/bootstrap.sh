#!/bin/bash
# =============================================================================
# Commune Server Bootstrap Script
# =============================================================================
# Run this script ONCE after first SSH login with password.
# It will:
# 1. Update system packages
# 2. Create admin user with SSH key
# 3. Install Docker, WireGuard, and security tools
# 4. Configure WireGuard VPN server
# 5. Harden SSH to only listen on WireGuard interface
# 6. Configure UFW firewall as backup
#
# After running this script:
# 1. Configure WireGuard client on your local machine
# 2. Test VPN connection
# 3. SSH will ONLY work via VPN (10.100.0.1:2222)
# =============================================================================

set -euo pipefail

# =============================================================================
# CONFIGURATION - EDIT THESE VALUES
# =============================================================================

# Admin user to create (will have sudo and docker access)
ADMIN_USER="commune"

# Your SSH public key (paste your id_ed25519.pub or id_rsa.pub content here)
ADMIN_SSH_KEY="PASTE_YOUR_SSH_PUBLIC_KEY_HERE"

# WireGuard server configuration
WG_SERVER_PRIVATE_KEY=""  # Will be generated if empty
WG_SERVER_ADDRESS="10.100.0.1/24"
WG_SERVER_PORT="51820"

# Your WireGuard client public key (generate on your local machine first)
# Run: wg genkey | tee privatekey | wg pubkey > publickey
WG_CLIENT_PUBLIC_KEY="PASTE_YOUR_WIREGUARD_CLIENT_PUBLIC_KEY_HERE"
WG_CLIENT_ADDRESS="10.100.0.2/32"

# =============================================================================
# VALIDATION
# =============================================================================

if [[ "$ADMIN_SSH_KEY" == "PASTE_YOUR_SSH_PUBLIC_KEY_HERE" ]]; then
    echo "ERROR: Please edit this script and set ADMIN_SSH_KEY"
    echo "Get your public key with: cat ~/.ssh/id_ed25519.pub"
    exit 1
fi

if [[ "$WG_CLIENT_PUBLIC_KEY" == "PASTE_YOUR_WIREGUARD_CLIENT_PUBLIC_KEY_HERE" ]]; then
    echo "ERROR: Please edit this script and set WG_CLIENT_PUBLIC_KEY"
    echo "Generate WireGuard keys on your local machine:"
    echo "  wg genkey | tee privatekey | wg pubkey > publickey"
    echo "  cat publickey  # Use this value"
    exit 1
fi

echo "=============================================="
echo "  Commune Server Bootstrap"
echo "=============================================="
echo "Server IP: $(curl -s ifconfig.me)"
echo "Admin User: $ADMIN_USER"
echo "WireGuard Server: $WG_SERVER_ADDRESS"
echo "=============================================="
echo ""

# Confirm before proceeding
read -p "This will reconfigure SSH. Continue? (yes/no): " confirm
if [[ "$confirm" != "yes" ]]; then
    echo "Aborted."
    exit 1
fi

# =============================================================================
# 1. SYSTEM UPDATE
# =============================================================================

echo "[1/7] Updating system packages..."
apt update
DEBIAN_FRONTEND=noninteractive apt upgrade -y

# =============================================================================
# 2. INSTALL PACKAGES
# =============================================================================

echo "[2/7] Installing required packages..."
DEBIAN_FRONTEND=noninteractive apt install -y \
    docker.io \
    docker-compose-plugin \
    wireguard \
    ufw \
    fail2ban \
    curl \
    wget \
    git \
    htop \
    unzip \
    jq

# Enable Docker
systemctl enable docker
systemctl start docker

# =============================================================================
# 3. CREATE ADMIN USER
# =============================================================================

echo "[3/7] Creating admin user: $ADMIN_USER..."

# Create user if doesn't exist
if ! id "$ADMIN_USER" &>/dev/null; then
    useradd -m -s /bin/bash -G docker,sudo "$ADMIN_USER"
    echo "$ADMIN_USER ALL=(ALL) NOPASSWD:ALL" > "/etc/sudoers.d/$ADMIN_USER"
fi

# Setup SSH key
mkdir -p "/home/$ADMIN_USER/.ssh"
echo "$ADMIN_SSH_KEY" > "/home/$ADMIN_USER/.ssh/authorized_keys"
chmod 700 "/home/$ADMIN_USER/.ssh"
chmod 600 "/home/$ADMIN_USER/.ssh/authorized_keys"
chown -R "$ADMIN_USER:$ADMIN_USER" "/home/$ADMIN_USER/.ssh"

# =============================================================================
# 4. CONFIGURE WIREGUARD
# =============================================================================

echo "[4/7] Configuring WireGuard VPN..."

# Generate server private key if not provided
if [[ -z "$WG_SERVER_PRIVATE_KEY" ]]; then
    WG_SERVER_PRIVATE_KEY=$(wg genkey)
fi
WG_SERVER_PUBLIC_KEY=$(echo "$WG_SERVER_PRIVATE_KEY" | wg pubkey)

# Create WireGuard configuration
cat > /etc/wireguard/wg0.conf << EOF
# Commune WireGuard Server Configuration
# Generated: $(date -u +"%Y-%m-%d %H:%M:%S UTC")

[Interface]
PrivateKey = $WG_SERVER_PRIVATE_KEY
Address = $WG_SERVER_ADDRESS
ListenPort = $WG_SERVER_PORT

# Enable IP forwarding for VPN
PostUp = sysctl -w net.ipv4.ip_forward=1
PostUp = iptables -A FORWARD -i wg0 -j ACCEPT
PostUp = iptables -A FORWARD -o wg0 -j ACCEPT
PostDown = iptables -D FORWARD -i wg0 -j ACCEPT
PostDown = iptables -D FORWARD -o wg0 -j ACCEPT

# Admin Client
[Peer]
PublicKey = $WG_CLIENT_PUBLIC_KEY
AllowedIPs = $WG_CLIENT_ADDRESS
EOF

chmod 600 /etc/wireguard/wg0.conf

# Enable and start WireGuard
systemctl enable wg-quick@wg0
systemctl start wg-quick@wg0

echo ""
echo "WireGuard Server Public Key: $WG_SERVER_PUBLIC_KEY"
echo "(Save this for your client configuration)"
echo ""

# =============================================================================
# 5. HARDEN SSH
# =============================================================================

echo "[5/7] Hardening SSH configuration..."

# Backup original sshd_config
cp /etc/ssh/sshd_config /etc/ssh/sshd_config.backup

# Create hardened SSH configuration
cat > /etc/ssh/sshd_config.d/99-commune-hardening.conf << 'EOF'
# Commune SSH Hardening Configuration
# SSH only accessible via WireGuard VPN

# Listen ONLY on WireGuard interface
ListenAddress 10.100.0.1
Port 2222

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

# =============================================================================
# 6. CONFIGURE UFW FIREWALL
# =============================================================================

echo "[6/7] Configuring UFW firewall..."

# Reset UFW to defaults
ufw --force reset

# Default policies
ufw default deny incoming
ufw default allow outgoing

# Allow services
ufw allow 80/tcp comment 'HTTP'
ufw allow 443/tcp comment 'HTTPS'
ufw allow 7880/tcp comment 'LiveKit Signal'
ufw allow 7881/tcp comment 'LiveKit TURN'
ufw allow 50000:60000/udp comment 'LiveKit Media'
ufw allow 51820/udp comment 'WireGuard VPN'

# SSH only on WireGuard interface
ufw allow in on wg0 to any port 2222 proto tcp comment 'SSH via VPN'

# Enable UFW
ufw --force enable

# =============================================================================
# 7. CONFIGURE FAIL2BAN
# =============================================================================

echo "[7/7] Configuring fail2ban..."

cat > /etc/fail2ban/jail.local << 'EOF'
[DEFAULT]
bantime = 1h
findtime = 10m
maxretry = 3
banaction = ufw

[sshd]
enabled = true
port = 2222
filter = sshd
logpath = /var/log/auth.log
maxretry = 3
EOF

systemctl enable fail2ban
systemctl restart fail2ban

# =============================================================================
# CREATE APPLICATION DIRECTORY
# =============================================================================

mkdir -p /opt/commune
chown "$ADMIN_USER:$ADMIN_USER" /opt/commune

# =============================================================================
# FINAL STEPS
# =============================================================================

echo ""
echo "=============================================="
echo "  Bootstrap Complete!"
echo "=============================================="
echo ""
echo "IMPORTANT: Save these values for your WireGuard client config:"
echo ""
echo "  Server Public Key: $WG_SERVER_PUBLIC_KEY"
echo "  Server Endpoint: $(curl -s ifconfig.me):$WG_SERVER_PORT"
echo "  Server Internal IP: 10.100.0.1"
echo ""
echo "Create this config on your LOCAL machine (/etc/wireguard/commune.conf):"
echo ""
echo "  [Interface]"
echo "  PrivateKey = <YOUR_CLIENT_PRIVATE_KEY>"
echo "  Address = 10.100.0.2/32"
echo ""
echo "  [Peer]"
echo "  PublicKey = $WG_SERVER_PUBLIC_KEY"
echo "  Endpoint = $(curl -s ifconfig.me):$WG_SERVER_PORT"
echo "  AllowedIPs = 10.100.0.0/24"
echo "  PersistentKeepalive = 25"
echo ""
echo "Then on your local machine:"
echo "  sudo wg-quick up commune"
echo "  ssh -p 2222 $ADMIN_USER@10.100.0.1"
echo ""
echo "WARNING: After restarting SSH, you can ONLY connect via WireGuard!"
echo ""
read -p "Press Enter to restart SSH and apply changes..."

systemctl restart sshd

echo ""
echo "SSH restarted. Connect via WireGuard now."
echo "If locked out, use Hetzner Console for emergency access."
