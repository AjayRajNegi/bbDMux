output "queue_arn" {
  description = "Transcode queue ARN. Available only once the queue policy exists."
  value       = aws_sqs_queue.jobs.arn
  # S3 rejects a bucket notification unless it can already send to the queue,
  # so anything wiring a notification to this ARN must wait for the policy.
  depends_on = [aws_sqs_queue_policy.jobs]
}

output "queue_url" {
  description = "Transcode queue URL, the worker's SQS_QUEUE_URL."
  value       = aws_sqs_queue.jobs.url
}

output "dlq_url" {
  description = "Dead-letter queue URL."
  value       = aws_sqs_queue.dlq.url
}
