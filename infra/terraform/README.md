# Terraform

Infrastructure as code for bbDMux. Planned layout:

- `modules/storage`, `modules/queue`: raw bucket, transcode queue and DLQ, R2
  delivery bucket (Task 1.9).
- `environments/dev`, `environments/test`: only those modules; local
  development and integration tests run against them.
- `environments/prod`: the full stack (Module 6) and delivery edge (Module 7).
