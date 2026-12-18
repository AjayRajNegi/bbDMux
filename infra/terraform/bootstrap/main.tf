# One-time setup: the S3 bucket that holds every environment's Terraform state.
# This configuration keeps its own state locally (terraform.tfstate here, not
# committed), because the bucket it creates cannot store the state of its own creation.

terraform {
  required_version = ">= 1.11"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

variable "aws_region" {
  description = "Region for the state bucket. Must match the region in each environment's backend block."
  type        = string
  default     = "us-east-1"
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Project   = "bbdmux"
      ManagedBy = "terraform"
    }
  }
}

data "aws_caller_identity" "current" {}

# The account ID makes the globally unique bucket name predictable per account.
resource "aws_s3_bucket" "state" {
  bucket = "bbdmux-tfstate-${data.aws_caller_identity.current.account_id}"

  lifecycle {
    prevent_destroy = true
  }
}

# Versioning lets you recover a state file that a bad apply corrupted.
resource "aws_s3_bucket_versioning" "state" {
  bucket = aws_s3_bucket.state.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_public_access_block" "state" {
  bucket                  = aws_s3_bucket.state.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

output "state_bucket" {
  description = "Pass to terraform init in each environment as -backend-config=bucket=<value>."
  value       = aws_s3_bucket.state.bucket
}
