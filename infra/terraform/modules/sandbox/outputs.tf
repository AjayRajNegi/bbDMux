output "raw_bucket" {
  description = "RAW_BUCKET for the API and worker."
  value       = module.storage.raw_bucket_name
}

output "queue_url" {
  description = "SQS_QUEUE_URL for the worker."
  value       = module.queue.queue_url
}

output "dlq_url" {
  description = "Dead-letter queue URL, for inspecting failed jobs."
  value       = module.queue.dlq_url
}

output "hls_bucket" {
  description = "DELIVERY_BUCKET for the worker."
  value       = module.storage.hls_bucket_name
}

output "r2_endpoint" {
  description = "DELIVERY_ENDPOINT for the worker: R2's S3-compatible API."
  value       = "https://${var.cloudflare_account_id}.r2.cloudflarestorage.com"
}

output "r2_dev_url" {
  description = "CDN_BASE_URL (API) and NEXT_PUBLIC_CDN_BASE_URL (web)."
  value       = "https://${cloudflare_r2_managed_domain.hls.domain}"
}

output "cognito_user_pool_id" {
  description = "COGNITO_USER_POOL_ID for the API."
  value       = module.auth.user_pool_id
}

output "cognito_client_id" {
  description = "COGNITO_CLIENT_ID for the API."
  value       = module.auth.client_id
}

output "local_policy_name" {
  description = "Customer managed policy to attach to the developer's permission set."
  value       = aws_iam_policy.local.name
}
