#!/bin/bash
# Brings up the disposable EC2 compute (pulls whatever image is currently
# :latest in ECR). Safe to run repeatedly — Terraform just reconciles state.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../ec2-poc"

ECR_URL=$(terraform -chdir=../persistent output -raw ecr_repository_url)

terraform init -input=false
terraform apply -auto-approve -var "ecr_repository_url=$ECR_URL"

IP=$(terraform output -raw public_ip)
API_URL="http://$IP:3000"

# The EC2 public IP is ephemeral (no Elastic IP — an EIP would keep billing while
# the instance is destroyed, defeating the spin-up/destroy cost model). Instead we
# re-point the platform's ANCHOR_RAG_API_URL at the new IP on every spin-up. The
# WeaveAI app repo is a sibling of this one; override with APP_DIR if it lives elsewhere.
APP_DIR="${APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../weaveai-app" 2>/dev/null && pwd || true)}"

sync_anchor_api_url() {
  # Local env files (best-effort) so a local `pnpm dev` sees the new IP too.
  if [ -n "$APP_DIR" ] && [ -d "$APP_DIR" ]; then
    for f in "$APP_DIR/.env.local" "$APP_DIR/apps/app/.env.local"; do
      [ -f "$f" ] || continue
      if grep -q '^ANCHOR_RAG_API_URL=' "$f"; then
        sed -i.bak "s#^ANCHOR_RAG_API_URL=.*#ANCHOR_RAG_API_URL=$API_URL#" "$f" && rm -f "$f.bak"
      else
        printf '\nANCHOR_RAG_API_URL=%s\n' "$API_URL" >> "$f"
      fi
      echo "  updated $f"
    done
  fi

  # Vercel (best-effort) — sets it for the NEXT deploy; takes effect on redeploy.
  if command -v vercel >/dev/null 2>&1 && [ -n "$APP_DIR" ] && [ -d "$APP_DIR/.vercel" ]; then
    for env in production preview development; do
      vercel env rm ANCHOR_RAG_API_URL "$env" --yes --cwd "$APP_DIR" >/dev/null 2>&1 || true
      printf '%s' "$API_URL" | vercel env add ANCHOR_RAG_API_URL "$env" --cwd "$APP_DIR" >/dev/null 2>&1 \
        && echo "  set Vercel ANCHOR_RAG_API_URL ($env) — redeploy the app to apply" || true
    done
  fi
}

echo ""
echo "Instance is up. Waiting for the server to boot and pull the image (can take ~30-60s on first launch)..."
for i in $(seq 1 20); do
  if curl -s -o /dev/null --max-time 3 "http://$IP:3000/health"; then
    echo "Healthy: $API_URL"
    echo "Syncing ANCHOR_RAG_API_URL -> $API_URL ..."
    sync_anchor_api_url
    exit 0
  fi
  sleep 5
done

echo "Not responding yet at $API_URL/health — user-data may still be running (docker pull can take a bit on first boot). Check again shortly, or inspect via:"
echo "  aws ssm start-session --target \$(terraform output -raw instance_id)"
