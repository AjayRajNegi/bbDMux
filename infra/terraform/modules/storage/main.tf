# Raw originals in private S3, HLS output in R2 (TDD ADR-3, §9, §10).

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

# --- Raw bucket (S3, private) ---

resource "aws_s3_bucket" "raw" {
  bucket        = "${var.name_prefix}-raw"
  force_destroy = var.force_destroy
}

resource "aws_s3_bucket_public_access_block" "raw" {
  bucket                  = aws_s3_bucket.raw.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# Browsers upload parts straight to presigned URLs; nothing else is allowed cross-origin.
resource "aws_s3_bucket_cors_configuration" "raw" {
  bucket = aws_s3_bucket.raw.id

  cors_rule {
    allowed_methods = ["PUT"]
    allowed_origins = var.app_origins
    allowed_headers = ["*"]
    max_age_seconds = 3600
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "raw" {
  bucket = aws_s3_bucket.raw.id

  rule {
    id     = "abort-incomplete-multipart-uploads"
    status = "Enabled"
    filter {}
    abort_incomplete_multipart_upload {
      days_after_initiation = 1
    }
  }

  rule {
    id     = "expire-raw-originals"
    status = "Enabled"
    filter {
      prefix = "raw/"
    }
    expiration {
      days = 30
    }
  }
}

# The S3 event, not the API, starts processing (TDD ADR-1).
resource "aws_s3_bucket_notification" "raw" {
  bucket = aws_s3_bucket.raw.id

  queue {
    queue_arn     = var.transcode_queue_arn
    events        = ["s3:ObjectCreated:*"]
    filter_prefix = "raw/"
  }
}

# --- Delivery bucket (R2) ---

resource "cloudflare_r2_bucket" "hls" {
  account_id = var.cloudflare_account_id
  name       = "${var.name_prefix}-hls"
}

# hls.js fetches playlists and segments with XHR, so the player's origin needs CORS.
resource "cloudflare_r2_bucket_cors" "hls" {
  account_id  = var.cloudflare_account_id
  bucket_name = cloudflare_r2_bucket.hls.name

  rules = [{
    id = "player-reads"
    allowed = {
      methods = ["GET", "HEAD"]
      origins = var.app_origins
    }
    max_age_seconds = 3600
  }]
}
