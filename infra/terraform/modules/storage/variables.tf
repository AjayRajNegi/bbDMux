variable "name_prefix" {
  description = "Prefix for bucket names, for example bbdmux-dev."
  type        = string
}

variable "cloudflare_account_id" {
  description = "Cloudflare account that owns the R2 delivery bucket."
  type        = string
}

variable "app_origins" {
  description = "Web app origins allowed by CORS on both buckets."
  type        = list(string)
}

variable "transcode_queue_arn" {
  description = "SQS queue that receives the raw bucket's ObjectCreated events."
  type        = string
}

variable "force_destroy" {
  description = "Let terraform destroy delete the raw bucket even when it still holds objects."
  type        = bool
  default     = false
}
