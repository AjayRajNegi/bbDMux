variable "name_prefix" {
  description = "Prefix for resource names, for example bbdmux-dev."
  type        = string
}

variable "source_bucket_arn" {
  description = "ARN of the raw bucket allowed to send ObjectCreated events."
  type        = string
}
