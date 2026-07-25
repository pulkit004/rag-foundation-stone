#!/bin/bash
# Builds the server Docker image and pushes it to the persistent ECR repo.
# Run this whenever the app code changes — independent of spin-up/destroy of
# the EC2 compute, which just pulls whatever :latest currently is.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

REGION="${AWS_REGION:-us-east-1}"
REPO_URL=$(terraform -chdir=infra/persistent output -raw ecr_repository_url)
REGISTRY="${REPO_URL%%/*}"

echo "Building image (linux/arm64, matching the t4g.nano EC2 instance)..."
docker build --platform linux/arm64 -t "$REPO_URL:latest" .

echo "Logging in to ECR..."
aws ecr get-login-password --region "$REGION" | docker login --username AWS --password-stdin "$REGISTRY"

echo "Pushing $REPO_URL:latest..."
docker push "$REPO_URL:latest"

echo "Done. Restart the EC2 instance (or re-run spin-up.sh) to pick up the new image."
