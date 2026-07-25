#!/bin/bash
# Tears down ONLY the disposable EC2 compute (instance, security group, IAM
# role). Never touches infra/persistent (ECR image, SSM secrets) — those are
# a separate Terraform state entirely, so this can't accidentally delete them.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../ec2-poc"

ECR_URL=$(terraform -chdir=../persistent output -raw ecr_repository_url)
terraform destroy -auto-approve -var "ecr_repository_url=$ECR_URL"
