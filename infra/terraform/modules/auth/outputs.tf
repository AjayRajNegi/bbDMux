output "user_pool_id" {
  description = "COGNITO_USER_POOL_ID for the API."
  value       = aws_cognito_user_pool.users.id
}

output "client_id" {
  description = "COGNITO_CLIENT_ID for the API and the web app."
  value       = aws_cognito_user_pool_client.web.id
}
