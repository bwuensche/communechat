variable "hcloud_token" {
  description = "Hetzner Cloud API token"
  type        = string
  sensitive   = true
}

variable "server_id" {
  description = "ID of the existing Hetzner CX42 server"
  type        = number
}

variable "server_ip" {
  description = "Public IP of the server"
  type        = string
  default     = "49.13.157.223"
}

variable "admin_ips" {
  description = "IP addresses allowed for WireGuard VPN access (CIDR notation)"
  type        = list(string)
  # Add your home/office IP here in CIDR notation, e.g., ["203.0.113.50/32"]
  # Use ["0.0.0.0/0", "::/0"] temporarily if IP is dynamic, then restrict later
}

variable "domain" {
  description = "Primary domain name"
  type        = string
  default     = "communechat.space"
}
