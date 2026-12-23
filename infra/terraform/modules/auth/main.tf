# Cognito user pool and the web app's client (TDD ADR-5). The API verifies the
# pool's tokens against its public JWKS, so it needs no Cognito IAM permissions.

terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
  }
}

resource "aws_cognito_user_pool" "users" {
  name = "${var.name_prefix}-users"
  # Set explicitly: the tier decides the price and features. Check current pricing.
  user_pool_tier      = "ESSENTIALS"
  deletion_protection = var.deletion_protection ? "ACTIVE" : "INACTIVE"

  # Users sign in with their email, which Cognito verifies by sending a code.
  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]

  # Required, so every user has one: the API's users row needs it (TDD §7).
  # Cognito never lets a required attribute change after creation.
  schema {
    name                = "email"
    attribute_data_type = "String"
    required            = true
    mutable             = true

    # Cognito's defaults, spelled out; without them every plan shows a diff.
    string_attribute_constraints {
      min_length = 0
      max_length = 2048
    }
  }

  password_policy {
    minimum_length                   = 12
    require_lowercase                = true
    require_uppercase                = true
    require_numbers                  = true
    require_symbols                  = false
    temporary_password_validity_days = 7
  }

  account_recovery_setting {
    recovery_mechanism {
      name     = "verified_email"
      priority = 1
    }
  }
}

# Public client for the browser (PKCE, Module 8), so it has no secret.
resource "aws_cognito_user_pool_client" "web" {
  name            = "${var.name_prefix}-web"
  user_pool_id    = aws_cognito_user_pool.users.id
  generate_secret = false

  # USER_PASSWORD_AUTH sends the password to Cognito instead of using SRP. It is
  # only for getting tokens for throwaway users from the CLI; prod turns it off.
  explicit_auth_flows = concat(
    ["ALLOW_USER_SRP_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"],
    var.allow_password_auth ? ["ALLOW_USER_PASSWORD_AUTH"] : [],
  )

  # Sign-in errors don't reveal which emails have accounts.
  prevent_user_existence_errors = "ENABLED"

  # Claims the ID token may carry. The API reads email and name (Task 3.5).
  read_attributes = ["email", "email_verified", "name"]
  # Sign-up must be able to write the required email.
  write_attributes = ["email", "name"]

  id_token_validity      = 60
  access_token_validity  = 60
  refresh_token_validity = 30
  token_validity_units {
    id_token      = "minutes"
    access_token  = "minutes"
    refresh_token = "days"
  }
  enable_token_revocation = true
}
