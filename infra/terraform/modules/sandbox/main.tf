# The non-prod stack that local development (dev) and integration tests (test)
# run against: the storage, queue and auth modules, the r2.dev URL, and an IAM
# policy for the developer's own credentials. Only the environment name differs.

terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
    cloudflare = {
      source = "cloudflare/cloudflare"
    }
  }
}

locals {
  name_prefix = "bbdmux-${var.environment}"
}

module "storage" {
  source = "../storage"

  name_prefix           = local.name_prefix
  cloudflare_account_id = var.cloudflare_account_id
  app_origins           = var.app_origins
  transcode_queue_arn   = module.queue.queue_arn
  # Objects here are throwaway, and teardown should not wait for the 30-day expiry.
  force_destroy = true
}

module "queue" {
  source = "../queue"

  name_prefix       = local.name_prefix
  source_bucket_arn = module.storage.raw_bucket_arn
}

module "auth" {
  source = "../auth"

  name_prefix = local.name_prefix
  # Tokens for throwaway users come from the CLI (see the README).
  allow_password_auth = true
  # Users here are throwaway, and teardown should not need a manual step.
  deletion_protection = false
}

# Public, rate-limited, uncached development URL; prod uses cdn.<domain> (Module 7).
resource "cloudflare_r2_managed_domain" "hls" {
  account_id  = var.cloudflare_account_id
  bucket_name = module.storage.hls_bucket_name
  enabled     = true
}

# What the API and worker need when run on the host (TDD §10). Attach it to
# the IAM Identity Center permission set behind AWS_PROFILE; see the README.
resource "aws_iam_policy" "local" {
  name        = "${local.name_prefix}-local"
  description = "API and worker permissions for running bbDMux locally against ${var.environment}."
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        # Create, upload, list and abort multipart uploads. CreateMultipartUpload,
        # UploadPart and CompleteMultipartUpload are all authorized by s3:PutObject.
        Sid      = "ApiRawUploads"
        Effect   = "Allow"
        Action   = ["s3:PutObject", "s3:AbortMultipartUpload", "s3:ListMultipartUploadParts"]
        Resource = "${module.storage.raw_bucket_arn}/raw/*"
      },
      {
        Sid      = "WorkerRawRead"
        Effect   = "Allow"
        Action   = "s3:GetObject"
        Resource = "${module.storage.raw_bucket_arn}/raw/*"
      },
      {
        Sid      = "WorkerQueue"
        Effect   = "Allow"
        Action   = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:ChangeMessageVisibility"]
        Resource = module.queue.queue_arn
      },
    ]
  })
}
