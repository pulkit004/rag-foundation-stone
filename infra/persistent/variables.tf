variable "aws_region" {
  type    = string
  default = "us-east-1"
}

variable "secret_env_vars" {
  # Not marked sensitive=true: Terraform forbids a sensitive value's keys
  # being used in for_each (main.tf below). Protection instead comes from
  # (a) the AWS provider itself always redacting aws_ssm_parameter's `value`
  # in plan/apply output regardless of this flag, and (b) terraform.tfvars
  # being gitignored, never committed.
  description = "Env vars stored as SecureString SSM parameters (API keys, tokens)."
  type        = map(string)
}

variable "plain_env_vars" {
  description = "Env vars stored as plain String SSM parameters (non-secret config)."
  type        = map(string)
}
