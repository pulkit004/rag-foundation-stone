terraform {
  required_version = ">= 1.5"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region = var.aws_region
}

# Survives every spin-up/destroy cycle of infra/ec2-poc — this is the one
# thing you set up once. Push new images here whenever the app changes;
# destroying the ec2-poc stack never touches this.
resource "aws_ecr_repository" "rag_server" {
  name                 = "rag-foundation-stone-server"
  image_tag_mutability = "MUTABLE"
  force_delete         = true # only matters if you ever deliberately tear this module down too

  image_scanning_configuration {
    scan_on_push = true
  }
}

# Secrets — SecureString (KMS-encrypted at rest), read back by the EC2
# instance's IAM role at boot, never embedded in Terraform state as plaintext
# beyond what Terraform itself stores locally (see infra/README for the
# tfvars-are-gitignored caveat).
resource "aws_ssm_parameter" "secret" {
  for_each = var.secret_env_vars
  name     = "/rag-poc/${each.key}"
  type     = "SecureString"
  value    = each.value
}

resource "aws_ssm_parameter" "config" {
  for_each = var.plain_env_vars
  name     = "/rag-poc/${each.key}"
  type     = "String"
  value    = each.value
}
