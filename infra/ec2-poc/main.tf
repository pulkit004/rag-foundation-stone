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

locals {
  ecr_registry = split("/", var.ecr_repository_url)[0]
}

data "aws_ssm_parameter" "al2023_arm_ami" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-arm64"
}

data "aws_vpc" "default" {
  default = true
}

data "aws_subnets" "default" {
  filter {
    name   = "vpc-id"
    values = [data.aws_vpc.default.id]
  }
}

# Inbound: only the app port, from anywhere — fine for a throwaway POC demo,
# tighten cidr_blocks to your own IP before leaving this up unattended.
# No SSH port at all: shell access (if ever needed) goes through SSM Session
# Manager instead, via the IAM role below — no open port 22 to manage/secure.
resource "aws_security_group" "rag_poc" {
  name        = "rag-poc-sg"
  description = "POC RAG server - app port only, no SSH"
  vpc_id      = data.aws_vpc.default.id

  ingress {
    description = "API port"
    from_port   = var.app_port
    to_port     = var.app_port
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "rag-poc-sg" }
}

resource "aws_iam_role" "rag_poc" {
  name = "rag-poc-ec2-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ec2.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

# Lets you get a shell via `aws ssm start-session --target <instance-id>` without any open SSH port.
resource "aws_iam_role_policy_attachment" "ssm_core" {
  role       = aws_iam_role.rag_poc.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

# POC scope: Resource "*" rather than the specific model ARN — tighten if this outlives the POC.
resource "aws_iam_role_policy" "bedrock_invoke" {
  name = "bedrock-invoke"
  role = aws_iam_role.rag_poc.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"]
      Resource = "*"
    }]
  })
}

resource "aws_iam_role_policy" "read_ssm_params" {
  name = "read-poc-params"
  role = aws_iam_role.rag_poc.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["ssm:GetParameter", "ssm:GetParametersByPath"]
      Resource = "arn:aws:ssm:${var.aws_region}:*:parameter/rag-poc/*"
    }]
  })
}

resource "aws_iam_role_policy" "ecr_pull" {
  name = "ecr-pull"
  role = aws_iam_role.rag_poc.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["ecr:GetAuthorizationToken"]
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer"]
        Resource = "arn:aws:ecr:${var.aws_region}:*:repository/*"
      }
    ]
  })
}

resource "aws_iam_instance_profile" "rag_poc" {
  name = "rag-poc-instance-profile"
  role = aws_iam_role.rag_poc.name
}

resource "aws_instance" "rag_poc" {
  ami                         = data.aws_ssm_parameter.al2023_arm_ami.value
  instance_type               = var.instance_type
  subnet_id                   = data.aws_subnets.default.ids[0]
  vpc_security_group_ids      = [aws_security_group.rag_poc.id]
  iam_instance_profile        = aws_iam_instance_profile.rag_poc.name
  associate_public_ip_address = true

  user_data = templatefile("${path.module}/user-data.sh.tftpl", {
    aws_region          = var.aws_region
    ecr_registry        = local.ecr_registry
    ecr_repository_url  = var.ecr_repository_url
    app_port            = var.app_port
  })
  user_data_replace_on_change = true

  tags = { Name = "rag-poc-server" }
}
