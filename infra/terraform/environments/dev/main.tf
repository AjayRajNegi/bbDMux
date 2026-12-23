# dev: the cloud resources local development runs against. One per developer,
# because two workers on one queue would take each other's jobs.
# environments/test is identical apart from the environment name and state key.

terraform {
  required_version = ">= 1.11"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.30"
    }
  }

  # The bucket is passed at init time (see the README), because backend blocks
  # cannot read variables and the bucket name contains the AWS account ID.
  backend "s3" {
    key          = "dev/terraform.tfstate"
    region       = "us-east-1"
    encrypt      = true
    use_lockfile = true
  }
}

variable "aws_region" {
  description = "AWS region for the raw bucket and queues."
  type        = string
  default     = "us-east-1"
}

variable "cloudflare_account_id" {
  description = "Cloudflare account ID, for example from TF_VAR_cloudflare_account_id."
  type        = string
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Project     = "bbdmux"
      Environment = "dev"
      ManagedBy   = "terraform"
    }
  }
}

# Authenticates with the CLOUDFLARE_API_TOKEN environment variable.
provider "cloudflare" {}

module "sandbox" {
  source = "../../modules/sandbox"

  environment           = "dev"
  cloudflare_account_id = var.cloudflare_account_id
  app_origins           = ["http://localhost:3001"]
}

output "aws_region" {
  value = var.aws_region
}

output "raw_bucket" {
  value = module.sandbox.raw_bucket
}

output "queue_url" {
  value = module.sandbox.queue_url
}

output "dlq_url" {
  value = module.sandbox.dlq_url
}

output "hls_bucket" {
  value = module.sandbox.hls_bucket
}

output "r2_endpoint" {
  value = module.sandbox.r2_endpoint
}

output "r2_dev_url" {
  value = module.sandbox.r2_dev_url
}

output "cognito_user_pool_id" {
  value = module.sandbox.cognito_user_pool_id
}

output "cognito_client_id" {
  value = module.sandbox.cognito_client_id
}

output "local_policy_name" {
  value = module.sandbox.local_policy_name
}
