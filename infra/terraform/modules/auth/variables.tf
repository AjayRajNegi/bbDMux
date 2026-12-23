variable "name_prefix" {
  description = "Prefix for resource names, for example bbdmux-dev."
  type        = string
}

variable "allow_password_auth" {
  description = "Allow USER_PASSWORD_AUTH, for getting tokens from the CLI. Never in prod."
  type        = bool
}

variable "deletion_protection" {
  description = "Stop the pool, and with it every user account, from being deleted."
  type        = bool
}
