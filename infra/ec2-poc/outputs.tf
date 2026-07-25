output "public_ip" {
  value = aws_instance.rag_poc.public_ip
}

output "instance_id" {
  value = aws_instance.rag_poc.id
}
