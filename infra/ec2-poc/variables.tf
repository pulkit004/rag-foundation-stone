variable "aws_region" {
  type    = string
  default = "us-east-1"
}

variable "instance_type" {
  description = "Smallest ARM general-purpose size — cheapest option that still runs Node fine."
  type        = string
  default     = "t4g.nano"
}

variable "app_port" {
  type    = number
  default = 3000
}

variable "ecr_repository_url" {
  description = "From infra/persistent's output — apply that module first and copy its ecr_repository_url output here."
  type        = string
}
