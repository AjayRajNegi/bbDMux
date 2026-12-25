# Terraform

Infrastructure as code for bbDMux. Local development and integration tests run
against real AWS and Cloudflare resources; only Postgres runs in Docker.

```
bootstrap/             One-time: the S3 bucket that stores Terraform state
modules/storage/       Raw S3 bucket (CORS, lifecycle, event notification) and R2 delivery bucket
modules/queue/         Transcode queue, its dead-letter queue and queue policy
modules/auth/          Cognito user pool and the web app's public client
modules/sandbox/       dev/test stack: storage + queue + auth, the r2.dev URL, a local IAM policy
environments/dev/      Your local development stack (bbdmux-dev-*)
environments/test/     Integration test stack (bbdmux-test-*), same code, other name
environments/prod/     Full stack (Module 6) and delivery edge (Module 7), not yet
```

`dev` and `test` both call `modules/sandbox`; their `main.tf` files differ only
in the environment name and the state key. Prod will reuse `storage`,
`queue` and `auth` directly.

## Prerequisites

- Terraform 1.11 or newer (`brew install hashicorp/tap/terraform`); the S3
  backend's native locking needs 1.11.
- AWS CLI v2 with two IAM Identity Center (SSO) profiles:
  - an **admin** profile, for example `bbdmux-admin`, used to run Terraform;
  - `bbdmux-dev`, used by the API and worker, with only the local policy this
    stack creates (step 3).
- A Cloudflare account and an API token with the **Account › Workers R2
  Storage › Edit** permission, which Terraform uses to manage the R2 bucket.

Never put AWS access keys in `.env` or `*.tfvars`. `*.tfvars` is gitignored
anyway, and the commands below pass the Cloudflare values as environment variables.

## 1. Bootstrap the state bucket (once per AWS account)

```sh
cd infra/terraform/bootstrap
export AWS_PROFILE=bbdmux-admin
aws sso login
terraform init
terraform apply
terraform output -raw state_bucket   # bbdmux-tfstate-<account-id>
```

This creates the versioned, private bucket `bbdmux-tfstate-<account-id>` in
`us-east-1`. The bootstrap keeps its own state in a local `terraform.tfstate`
file (gitignored). If you lose that file, nothing breaks: the bucket keeps
working, and you can re-adopt it with `terraform import aws_s3_bucket.state <name>`.

Each environment stores its state at `<env>/terraform.tfstate` in that bucket.
Locking uses a `.tflock` object next to the state (`use_lockfile = true`), so
there is no DynamoDB table.

## 2. Apply the dev environment

```sh
cd infra/terraform/environments/dev
export AWS_PROFILE=bbdmux-admin
export CLOUDFLARE_API_TOKEN=<token from the prerequisites>
export TF_VAR_cloudflare_account_id=<Cloudflare account ID, shown on the R2 overview page>

terraform init -backend-config="bucket=$(terraform -chdir=../../bootstrap output -raw state_bucket)"
terraform apply
```

This creates:

| Resource | Settings |
| --- | --- |
| `bbdmux-dev-raw` (S3) | Public access blocked; CORS `PUT` from `http://localhost:3001`; abort incomplete multipart uploads after 1 day; expire `raw/` objects after 30 days; `s3:ObjectCreated:*` on prefix `raw/` sent to the queue |
| `bbdmux-dev-transcode-jobs` (SQS) | Visibility timeout 600 s, receive wait 20 s, `maxReceiveCount` 3 to the DLQ, policy allowing only the raw bucket to send |
| `bbdmux-dev-transcode-jobs-dlq` (SQS) | 14-day retention |
| `bbdmux-dev-hls` (R2) | CORS `GET`/`HEAD` from `http://localhost:3001`, `r2.dev` development URL enabled |
| `bbdmux-dev-users` (Cognito user pool) | Email as the username, auto-verified and required; 12-character password policy; Essentials tier; no deletion protection |
| `bbdmux-dev-web` (Cognito app client) | Public (no secret); SRP, refresh and `USER_PASSWORD_AUTH` flows; 1-hour ID and access tokens, 30-day refresh token; ID tokens carry `email`, `email_verified` and `name` |
| `bbdmux-dev-local` (IAM policy) | API: put, list parts and abort multipart uploads on `raw/*`. Worker: get `raw/*`, receive, delete and change visibility on the queue |

S3 bucket names are global. If `bbdmux-dev-raw` is taken by another AWS
account, the apply fails; change the `bbdmux-` prefix in
[modules/sandbox/main.tf](modules/sandbox/main.tf).

## 3. Grant your local credentials the dev policy

In IAM Identity Center, create a permission set (for example `bbdmux-dev`)
with a **customer managed policy** reference to `bbdmux-dev-local`, assign it to
yourself on this account, and add a matching profile:

```sh
aws configure sso --profile bbdmux-dev
aws sso login --profile bbdmux-dev
```

The services pick it up from `AWS_PROFILE=bbdmux-dev` in their `.env` files.

## 4. Create the R2 API token (by hand)

This is the only static credential. In the Cloudflare dashboard, go to **R2 ›
Manage API tokens › Create API token** and choose:

- Permissions: **Object Read & Write**
- Specify bucket: **`bbdmux-dev-hls`** only

Copy the **Access Key ID** and **Secret Access Key** it shows. Terraform could
create this token too, but then its secret would sit in the state file.

## 5. Fill in the `.env` files

Run `terraform output` in `environments/dev` and copy the values:

| Output | Goes into |
| --- | --- |
| `aws_region` | `AWS_REGION` in `services/api/.env` and `services/worker/.env` |
| `raw_bucket` | `RAW_BUCKET` in both service `.env` files |
| `queue_url` | `SQS_QUEUE_URL` in `services/worker/.env`. The 12-digit number in it is your AWS account ID |
| `hls_bucket` | `DELIVERY_BUCKET` in `services/worker/.env` |
| `r2_endpoint` | `DELIVERY_ENDPOINT` in `services/worker/.env`. It contains your Cloudflare account ID |
| `r2_dev_url` | `CDN_BASE_URL` in `services/api/.env` and `NEXT_PUBLIC_CDN_BASE_URL` in `apps/web/.env.local` |
| `cognito_user_pool_id` | `COGNITO_USER_POOL_ID` in `services/api/.env` |
| `cognito_client_id` | `COGNITO_CLIENT_ID` in `services/api/.env` |
| R2 token (step 4) | `DELIVERY_ACCESS_KEY_ID` and `DELIVERY_SECRET_ACCESS_KEY` in `services/worker/.env` |

The `r2.dev` URL is rate-limited and not cached by the CDN. That is fine for
development; `cdn.<domain>` arrives in Module 7.

## 6. Check that S3 events reach the queue, and save the fixtures

Use the `bbdmux-dev` profile, so this also checks the local policy. Stop any
running worker first, or it will take the messages.

Module 5's event parser depends on the exact message shape, so this saves both
messages as test fixtures: a `Records` array whose `s3.object.key` is
URL-encoded, and the one-off test event that has no `Records`.

```sh
cd infra/terraform/environments/dev
export AWS_PROFILE=bbdmux-dev
QUEUE_URL=$(terraform output -raw queue_url)
RAW_BUCKET=$(terraform output -raw raw_bucket)
FIXTURES=$(git rev-parse --show-toplevel)/services/worker/test/fixtures
mkdir -p "$FIXTURES"

# Receive one message, print its body, then delete it.
receive() {
  aws sqs receive-message --queue-url "$QUEUE_URL" --wait-time-seconds 20 \
    --query 'Messages[0].[ReceiptHandle,Body]' --output text |
  while IFS=$'\t' read -r handle body; do
    printf '%s\n' "$body"
    aws sqs delete-message --queue-url "$QUEUE_URL" --receipt-handle "$handle"
  done
}

# 1. Adding the notification made S3 send one s3:TestEvent.
#    The worker must acknowledge and ignore it.
receive | python3 -m json.tool > "$FIXTURES/s3-test-event.json"

# 2. Upload any file under raw/<uuid>/source. A message arrives within seconds.
echo probe > /tmp/probe.txt
aws s3 cp /tmp/probe.txt "s3://$RAW_BUCKET/raw/$(uuidgen | tr 'A-Z' 'a-z')/source"
receive | python3 -m json.tool > "$FIXTURES/s3-object-created.json"

cat "$FIXTURES"/*.json
```

If `python3 -m json.tool` reports "Expecting value", no message arrived within
the 20 s long poll (the CLI printed `None`). Run that `receive` line again, and
if it still fails, check the bucket's event notification and the queue policy
in the console.

Both fixtures contain your account ID, bucket name and IP address. They are
harmless in a private repository; redact them if the repository is public.

Step 8 replaces `s3-object-created.json` with the event for a real clip
uploaded through the API, redacted. Prefer that one: the worker can probe
the object it points at.

## 7. Create a test user and get a token

Until the web app's sign-in page exists (Module 8), get tokens from the CLI.
The admin calls need the admin profile; the local `bbdmux-dev` policy
deliberately has no Cognito permissions, because the API verifies tokens
against the pool's public keys and never calls Cognito.

```sh
cd infra/terraform/environments/dev
export AWS_PROFILE=bbdmux-admin
POOL_ID=$(terraform output -raw cognito_user_pool_id)
CLIENT_ID=$(terraform output -raw cognito_client_id)
EMAIL=you@example.com

# Read the password without echoing it, so it stays out of shell history.
# At least 12 characters with upper case, lower case and a digit. Avoid
# commas: the CLI's key=value syntax below splits on them.
printf 'Password: '; read -rs PASSWORD; echo

# Once per user. SUPPRESS skips the invitation email; the password is set
# as permanent, so there is no forced change at first sign-in.
aws cognito-idp admin-create-user --user-pool-id "$POOL_ID" --username "$EMAIL" \
  --user-attributes Name=email,Value="$EMAIL" Name=email_verified,Value=true \
  --message-action SUPPRESS
aws cognito-idp admin-set-user-password --user-pool-id "$POOL_ID" --username "$EMAIL" \
  --password "$PASSWORD" --permanent

# Each time you need a token. ID tokens expire after 1 hour.
TOKEN=$(aws cognito-idp initiate-auth --client-id "$CLIENT_ID" \
  --auth-flow USER_PASSWORD_AUTH \
  --auth-parameters USERNAME="$EMAIL",PASSWORD="$PASSWORD" \
  --query AuthenticationResult.IdToken --output text)
unset PASSWORD

# Once the API verifies tokens (Tasks 3.4 and 3.5):
curl -H "Authorization: Bearer $TOKEN" localhost:3000/v1/me
```

The password still appears briefly in the process list while each `aws`
command runs. That's acceptable for a throwaway dev user, and one more reason
`USER_PASSWORD_AUTH` is off in prod.

To see the claims, decode the token's middle part. It is base64url, so
`base64 -d` may complain about padding; the JSON still prints:

```sh
echo "$TOKEN" | cut -d. -f2 | tr '_-' '/+' | base64 -d 2>/dev/null; echo
```

## 8. Upload a real clip through the API (Module 4 check)

With `bun dev` running against dev and `TOKEN` from step 7,
[`scripts/dev-upload.sh`](../../scripts/dev-upload.sh) creates a video,
`PUT`s each 5 MiB part of the clip with `curl --upload-file`, and completes
the upload. It then waits for the `ObjectCreated` event for
`raw/<id>/source` on the transcode queue, deletes it, and saves it, with
account IDs, principals and IPs redacted, as
`services/worker/test/fixtures/s3-object-created.json`. Stop any running
worker first, or it takes the message.

```sh
cd infra/terraform/environments/dev
export AWS_PROFILE=bbdmux-dev
# TOKEN from step 7 is a plain shell variable, so pass it to the script.
TOKEN="$TOKEN" QUEUE_URL=$(terraform output -raw queue_url) \
  "$(git rev-parse --show-toplevel)/scripts/dev-upload.sh" ~/Movies/short-clip.mp4
```

Use a clip of 20 MiB or less that is under 5 minutes long, the Phase 1 limits.
The script never prints the presigned URLs: they work as credentials for
15 minutes.

## The test environment

Integration tests use `environments/test` (`bbdmux-test-*`), never `dev`, so a
running dev worker cannot consume test messages. Apply it the same way:

```sh
cd infra/terraform/environments/test
terraform init -backend-config="bucket=$(terraform -chdir=../../bootstrap output -raw state_bucket)"
terraform apply
```

## Teardown

```sh
terraform destroy   # in environments/dev or environments/test
```

The raw bucket has `force_destroy` enabled in dev and test, so leftover
objects do not block destruction. Cloudflare does not delete a non-empty R2
bucket: empty `bbdmux-<env>-hls` in the dashboard first. The state bucket has
`prevent_destroy` and is meant to stay.

## More than one developer

Each developer needs their own `dev` stack, because two workers on one queue
take each other's jobs. Add a `name` variable to `modules/sandbox` and put it in
`name_prefix` (for example `bbdmux-dev-alice`), with a separate state key per person.
