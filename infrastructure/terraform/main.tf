# Commune Infrastructure - Hetzner Cloud
#
# This configuration manages:
# - Cloud Firewall rules (attached to existing server)
# - No server creation (server already provisioned)

# =============================================================================
# FIREWALL
# =============================================================================

resource "hcloud_firewall" "commune" {
  name = "commune-production"

  # -----------------------------------------------------------------------------
  # HTTP - Redirect to HTTPS (handled by Traefik)
  # -----------------------------------------------------------------------------
  rule {
    description = "HTTP (redirect to HTTPS)"
    direction   = "in"
    protocol    = "tcp"
    port        = "80"
    source_ips  = ["0.0.0.0/0", "::/0"]
  }

  # -----------------------------------------------------------------------------
  # HTTPS - Main web traffic
  # -----------------------------------------------------------------------------
  rule {
    description = "HTTPS"
    direction   = "in"
    protocol    = "tcp"
    port        = "443"
    source_ips  = ["0.0.0.0/0", "::/0"]
  }

  # -----------------------------------------------------------------------------
  # LiveKit Signal Server (WebSocket)
  # -----------------------------------------------------------------------------
  rule {
    description = "LiveKit Signal"
    direction   = "in"
    protocol    = "tcp"
    port        = "7880"
    source_ips  = ["0.0.0.0/0", "::/0"]
  }

  # -----------------------------------------------------------------------------
  # LiveKit TURN/TLS (WebRTC fallback)
  # -----------------------------------------------------------------------------
  rule {
    description = "LiveKit TURN/TLS"
    direction   = "in"
    protocol    = "tcp"
    port        = "7881"
    source_ips  = ["0.0.0.0/0", "::/0"]
  }

  # -----------------------------------------------------------------------------
  # LiveKit Media - WebRTC UDP ports
  # -----------------------------------------------------------------------------
  rule {
    description = "LiveKit Media (WebRTC)"
    direction   = "in"
    protocol    = "udp"
    port        = "50000-60000"
    source_ips  = ["0.0.0.0/0", "::/0"]
  }

  # -----------------------------------------------------------------------------
  # WireGuard VPN - Admin access only
  # IMPORTANT: Restrict to known admin IPs
  # -----------------------------------------------------------------------------
  rule {
    description = "WireGuard VPN"
    direction   = "in"
    protocol    = "udp"
    port        = "51820"
    source_ips  = var.admin_ips
  }

  # -----------------------------------------------------------------------------
  # ICMP - Allow ping for diagnostics
  # -----------------------------------------------------------------------------
  rule {
    description = "ICMP"
    direction   = "in"
    protocol    = "icmp"
    source_ips  = ["0.0.0.0/0", "::/0"]
  }

  # -----------------------------------------------------------------------------
  # Outbound - Allow all (default behavior, explicit for clarity)
  # -----------------------------------------------------------------------------
  rule {
    description = "Allow all outbound TCP"
    direction   = "out"
    protocol    = "tcp"
    port        = "any"
    destination_ips = ["0.0.0.0/0", "::/0"]
  }

  rule {
    description = "Allow all outbound UDP"
    direction   = "out"
    protocol    = "udp"
    port        = "any"
    destination_ips = ["0.0.0.0/0", "::/0"]
  }

  rule {
    description = "Allow outbound ICMP"
    direction   = "out"
    protocol    = "icmp"
    destination_ips = ["0.0.0.0/0", "::/0"]
  }
}

# =============================================================================
# FIREWALL ATTACHMENT
# =============================================================================

resource "hcloud_firewall_attachment" "commune" {
  firewall_id = hcloud_firewall.commune.id
  server_ids  = [var.server_id]
}

# =============================================================================
# NOTES
# =============================================================================
#
# SSH is NOT exposed in this firewall configuration.
# Access to SSH is only possible via WireGuard VPN (port 51820).
#
# After applying this configuration:
# 1. Ensure WireGuard is configured and running on the server
# 2. SSH will only be accessible via the WireGuard VPN interface (10.253.47.1)
# 3. The server will NOT respond to SSH on the public IP
#
# To import the existing server into Terraform state:
#   terraform import hcloud_firewall_attachment.commune <firewall_id>:<server_id>
