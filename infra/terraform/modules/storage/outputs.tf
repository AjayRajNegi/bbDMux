output "raw_bucket_name" {
  description = "Raw bucket name, the services' RAW_BUCKET."
  value       = aws_s3_bucket.raw.bucket
}

output "raw_bucket_arn" {
  description = "Raw bucket ARN."
  value       = aws_s3_bucket.raw.arn
}

output "hls_bucket_name" {
  description = "R2 delivery bucket name, the worker's DELIVERY_BUCKET."
  value       = cloudflare_r2_bucket.hls.name
}
