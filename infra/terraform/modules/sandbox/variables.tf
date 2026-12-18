variable "environment" {
  description = "Environment name used in every resource name: dev or test."
  type        = string

  validation {
    condition     = contains(["dev", "test"], var.environment)
    error_message = "environment must be dev or test; prod has its own configuration."
  }
}

variable "cloudflare_account_id" {
  description = "Cloudflare account that owns the R2 delivery bucket."
  type        = string
}

variable "app_origins" {
  description = "Web app origins allowed by CORS on both buckets."
  type        = list(string)
}
