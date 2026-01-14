output "firewall_id" {
  description = "ID of the created firewall"
  value       = hcloud_firewall.commune.id
}

output "firewall_name" {
  description = "Name of the created firewall"
  value       = hcloud_firewall.commune.name
}

output "server_ip" {
  description = "Public IP of the server"
  value       = var.server_ip
}

output "domain" {
  description = "Primary domain"
  value       = var.domain
}

output "endpoints" {
  description = "Application endpoints"
  value = {
    web      = "https://${var.domain}"
    api      = "https://api.${var.domain}"
    livekit  = "wss://livekit.${var.domain}"
    s3       = "https://s3.${var.domain}"
  }
}
