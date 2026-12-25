#!/usr/bin/env bash
# Manual end-to-end check against `dev` (Task 4.7): create a video through the local API,
# PUT a real clip to the presigned part URLs, complete it, then wait for the S3
# ObjectCreated event on the dev transcode queue and save it as the worker's fixture.
#
# Needs: `bun dev` running against dev, TOKEN from infra/terraform/README.md §7, an AWS
# profile with the dev local policy (it can receive and delete queue messages), python3.
# Stop any running worker first, or it takes the message.
#
#   TOKEN=... AWS_PROFILE=bbdmux-dev QUEUE_URL=$(terraform output -raw queue_url) \
#     scripts/dev-upload.sh path/to/clip.mp4
set -euo pipefail

FILE=${1:?usage: scripts/dev-upload.sh <clip.mp4>}
: "${TOKEN:?set TOKEN to a Cognito ID token (infra/terraform/README.md §7)}"
: "${QUEUE_URL:?set QUEUE_URL (terraform output -raw queue_url in environments/dev)}"
API=${API:-http://localhost:3000}
CONTENT_TYPE=${CONTENT_TYPE:-video/mp4}
PART_SIZE=$((5 * 1024 * 1024)) # PART_SIZE_BYTES in @bbdmux/shared

ROOT=$(git rev-parse --show-toplevel)
FIXTURE=$ROOT/services/worker/test/fixtures/s3-object-created.json
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

json() { python3 -c "import json,sys; print(json.load(sys.stdin)$1)"; }

SIZE=$(wc -c <"$FILE" | tr -d ' ')
echo "1. Creating a video for $FILE ($SIZE bytes)"
curl -fsS -X POST "$API/v1/videos" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d "{\"title\":\"dev upload check\",\"sizeBytes\":$SIZE,\"contentType\":\"$CONTENT_TYPE\"}" \
  >"$WORK/created.json"
VIDEO_ID=$(json "['videoId']" <"$WORK/created.json")
echo "   videoId $VIDEO_ID"

echo "2. Uploading the parts"
# `split` names the pieces aa, ab, ... in order, matching part numbers 1, 2, ...
split -b "$PART_SIZE" "$FILE" "$WORK/part-"
PART=1
for PIECE in "$WORK"/part-*; do
  URL=$(json "['parts'][$((PART - 1))]['url']" <"$WORK/created.json")
  # The URL is a credential for 15 minutes: never echo it.
  STATUS=$(curl -sS -o /dev/null -w '%{http_code}' --upload-file "$PIECE" "$URL")
  echo "   part $PART: HTTP $STATUS"
  [ "$STATUS" = 200 ] || exit 1
  PART=$((PART + 1))
done

echo "3. Completing"
curl -fsS -X POST "$API/v1/videos/$VIDEO_ID/complete" -H "Authorization: Bearer $TOKEN"
echo

echo "4. Waiting for the ObjectCreated event for raw/$VIDEO_ID/source"
for _ in 1 2 3; do
  aws sqs receive-message --queue-url "$QUEUE_URL" --wait-time-seconds 20 \
    --query 'Messages[0].[ReceiptHandle,Body]' --output text >"$WORK/message.txt"
  [ "$(cat "$WORK/message.txt")" = None ] && continue
  cut -f2- "$WORK/message.txt" >"$WORK/body.json"
  HANDLE=$(cut -f1 "$WORK/message.txt")
  # Any other message (an older upload, the S3 test event) is left for its visibility
  # timeout instead of being deleted.
  grep -q "raw/$VIDEO_ID/source" "$WORK/body.json" || continue
  aws sqs delete-message --queue-url "$QUEUE_URL" --receipt-handle "$HANDLE"

  mkdir -p "$(dirname "$FIXTURE")"
  # Redact what identifies the account or the machine; keep the shape exact.
  python3 - "$WORK/body.json" "$FIXTURE" <<'PY'
import json, re, sys

def redact(value, key=""):
    if isinstance(value, dict):
        return {k: redact(v, k) for k, v in value.items()}
    if isinstance(value, list):
        return [redact(v) for v in value]
    if key == "principalId":
        return "EXAMPLE"
    if key == "sourceIPAddress":
        return "203.0.113.10"
    if key in ("x-amz-request-id", "x-amz-id-2"):
        return "EXAMPLE"
    if isinstance(value, str):
        return re.sub(r"\b\d{12}\b", "123456789012", value)
    return value

with open(sys.argv[1]) as f:
    message = json.load(f)
with open(sys.argv[2], "w") as f:
    json.dump(redact(message), f, indent=2)
    f.write("\n")
PY
  echo "   received; saved (redacted) to ${FIXTURE#"$ROOT"/}"
  exit 0
done

echo "No ObjectCreated event for raw/$VIDEO_ID/source within 60 s." >&2
echo "Check the bucket notification and queue policy (infra/terraform/README.md §6)." >&2
exit 1
