# Server Access via WireGuard VPN

This guide documents the WireGuard VPN setup for accessing the production server hosted on Hetzner Cloud.

## Overview

The production server (`communechat.space`) is accessed via WireGuard VPN. This provides:

- Secure remote access to internal services
- Access to the server when SSH port 22 is restricted
- Direct connection to the internal network (10.253.47.0/24)

## Server Configuration

### WireGuard Setup

Location: `/etc/wireguard/wg0.conf`

```ini
[Interface]
PrivateKey = <server-private-key>
Address = 10.253.47.1/24
ListenPort = 51820

# Enable IP forwarding for VPN
PostUp = sysctl -w net.ipv4.ip_forward=1
PostUp = iptables -A FORWARD -i wg0 -j ACCEPT
PostUp = iptables -A FORWARD -o wg0 -j ACCEPT
PostUp = iptables -t nat -A POSTROUTING -s 10.253.47.0/24 -o eth0 -j MASQUERADE
PostDown = iptables -D FORWARD -i wg0 -j ACCEPT
PostDown = iptables -D FORWARD -o wg0 -j ACCEPT
PostDown = iptables -t nat -D POSTROUTING -s 10.253.47.0/24 -o eth0 -j MASQUERADE

[Peer]
PublicKey = <client-public-key>
AllowedIPs = 10.253.47.2/32
```

### Critical: IPv6 Forwarding

**IMPORTANT:** IPv6 forwarding must be enabled on the server. Without this, IPv6 connections will fail.

```bash
# Enable IPv6 forwarding (temporary)
sudo sysctl -w net.ipv6.conf.all.forwarding=1

# Make it persistent
echo "net.ipv6.conf.all.forwarding=1" | sudo tee -a /etc/sysctl.conf
```

Verify it's enabled:

```bash
cat /proc/sys/net/ipv6/conf/all/forwarding
# Should output: 1
```

### UFW Firewall Rules

```bash
# Allow WireGuard
sudo ufw allow 51820/udp

# Allow SSH via VPN only
sudo ufw allow from 10.253.47.0/24 to any port 2222 proto tcp
```

## Client Configuration

### WireGuard Client Config

```ini
[Interface]
PrivateKey = <client-private-key>
Address = 10.253.47.2/32

[Peer]
PublicKey = <server-public-key>
AllowedIPs = 10.253.47.0/24
Endpoint = communechat.space:51820
# Or use IPv6 directly: [2a01:4f8:1c1f:b7db::1]:51820
PersistentKeepalive = 25
```

**Key Points:**

- Use the domain name `communechat.space` which resolves to IPv6
- Alternatively, use the IPv6 address directly: `[2a01:4f8:1c1f:b7db::1]:51820`
- **Do not hardcode IPv4** - client IPv6 addresses can change, making IPv6 more reliable
- PersistentKeepalive ensures connection stays alive through NAT

## Hetzner Cloud Firewall Configuration

**CRITICAL:** The Hetzner Cloud firewall must be configured to allow WireGuard traffic.

### Required Firewall Rules

In the Hetzner Cloud Console (not UFW on the server):

1. Go to your server in Hetzner Cloud Console
2. Navigate to "Firewalls" tab
3. Ensure these rules exist:

| Direction | Protocol | Port        | Source             | Description   |
| --------- | -------- | ----------- | ------------------ | ------------- |
| Inbound   | UDP      | 51820       | Any IPv4, Any IPv6 | WireGuard VPN |
| Inbound   | TCP      | 443         | Any IPv4, Any IPv6 | HTTPS         |
| Inbound   | TCP      | 80          | Any IPv4, Any IPv6 | HTTP          |
| Inbound   | UDP      | 50000-60000 | Any IPv4, Any IPv6 | LiveKit Media |

**Important:** The WireGuard rule must allow "Any IPv6" as source, not a specific IP. Client IPv6 addresses can change when switching networks.

## Troubleshooting

### Symptom: Client sends data but receives nothing

This is the most common issue. Symptoms:

- WireGuard shows "Active" on client
- "Daten gesendet" (Data sent) increases
- "Daten empfangen" (Data received) stays at 0
- Cannot ping or SSH to server via VPN

**Causes and solutions:**

#### 1. IPv6 Forwarding Disabled

Check on server:

```bash
cat /proc/sys/net/ipv6/conf/all/forwarding
```

If it returns `0`, enable it:

```bash
sudo sysctl -w net.ipv6.conf.all.forwarding=1
echo "net.ipv6.conf.all.forwarding=1" | sudo tee -a /etc/sysctl.conf
```

#### 2. Hetzner Cloud Firewall Blocking

Check the Hetzner Cloud Console firewall rules. Ensure:

- UDP port 51820 is allowed from "Any IPv6"
- Not restricted to a specific IP address

If it was set to a specific IP (e.g., `84.167.203.238/32`), change it to:

- Source: `Any IPv4, Any IPv6` or `::/0` (IPv6) and `0.0.0.0/0` (IPv4)

#### 3. Missing iptables NAT Rules

Check if masquerading is configured:

```bash
sudo iptables -t nat -L POSTROUTING -v -n
```

Should show a rule for `10.253.47.0/24`. If missing:

```bash
sudo iptables -t nat -A POSTROUTING -s 10.253.47.0/24 -o eth0 -j MASQUERADE
```

#### 4. WireGuard Not Running

Check status:

```bash
sudo wg show wg0
```

Look for "latest handshake" - should be recent (< 2 minutes). If it says "never":

```bash
sudo wg-quick down wg0
sudo wg-quick up wg0
```

### Diagnostic Commands

**On server:**

```bash
# Check WireGuard status and recent handshakes
sudo wg show wg0

# Check if WireGuard is listening
sudo ss -ulnp | grep 51820

# Monitor for incoming packets (run while connecting client)
sudo tcpdump -i eth0 port 51820 -n

# Check IP forwarding
cat /proc/sys/net/ipv4/ip_forward
cat /proc/sys/net/ipv6/conf/all/forwarding

# Check UFW status
sudo ufw status verbose

# View WireGuard logs
sudo journalctl -u wg-quick@wg0 -n 50
```

**On client (macOS):**

```bash
# Check your public IP
curl ifconfig.me

# Test UDP connectivity to server
nc -u -v 185.12.64.1 51820
# Or for IPv6:
nc -u -v -6 2a01:4f8:1c1f:b7db::1 51820
```

### Quick Fix Checklist

If VPN stops working, run through this checklist:

1. ✓ IPv6 forwarding enabled on server (`/proc/sys/net/ipv6/conf/all/forwarding = 1`)
2. ✓ Hetzner Cloud Firewall allows UDP 51820 from any IPv6 source
3. ✓ Server UFW allows 51820/udp (`sudo ufw status`)
4. ✓ WireGuard is running on server (`sudo wg show wg0` shows peer)
5. ✓ iptables NAT rule exists (`sudo iptables -t nat -L POSTROUTING`)
6. ✓ Client using correct endpoint (IPv6 or domain name, not IPv4)
7. ✓ Restart WireGuard on both client and server if still failing

## Why IPv6 Over IPv4?

We prefer IPv6 for WireGuard because:

1. **Stability:** Once configured correctly, IPv6 addresses are more stable
2. **Native Routing:** Better routing through NAT and firewalls
3. **Future-Proof:** Aligns with modern networking practices

IPv4 works but requires more restrictive firewall rules and can be problematic with dynamic client IPs.

## Access After Connecting

Once connected via WireGuard:

```bash
# SSH to server via VPN
ssh -p 2222 root@10.253.47.1

# Access internal services
# PostgreSQL: 10.253.47.1:5432
# Redis: 10.253.47.1:6379
# Gateway: 10.253.47.1:3000
```

## Security Notes

- WireGuard provides encryption - all traffic through the VPN is secure
- The VPN network (10.253.47.0/24) is internal only
- SSH is restricted to VPN access only (port 2222)
- Keep your WireGuard private key secure
- Rotate keys if compromised

## Historical Context

**2026-01-27:** Diagnosed and fixed IPv6 connectivity issue

- Root cause: Missing `net.ipv6.conf.all.forwarding=1` on server
- Contributing factor: Hetzner Cloud Firewall was too restrictive (single IP instead of any IPv6)
- Resolution: Enabled IPv6 forwarding and updated firewall to allow any IPv6 source
- Impact: VPN was sending data but not receiving, making server inaccessible

Previously, IPv6 worked, then suddenly stopped. This was likely due to:

- Server reboot without persistent sysctl configuration
- Or Hetzner firewall rule change

This documentation prevents future debugging cycles.
