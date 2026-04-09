import { LLMProvider, LLMMessage } from '../core/interfaces';

export interface BedrockLLMConfig {
  region?: string;
  modelId: string;
  maxTokens?: number;
  anthropicVersion?: string;
  maxRetries?: number;
  guardrailIdentifier?: string;
  guardrailVersion?: string;
}

export class BedrockLLMProvider implements LLMProvider {
  private client: unknown | null = null;
  private readonly region: string;
  private readonly modelId: string;
  private readonly maxTokens: number;
  private readonly anthropicVersion: string;
  private readonly maxRetries: number;
  private readonly guardrailIdentifier?: string;
  private readonly guardrailVersion?: string;

  constructor(config: BedrockLLMConfig) {
    this.region = config.region ?? 'us-east-1';
    this.modelId = config.modelId;
    this.maxTokens = config.maxTokens ?? 1000;
    this.anthropicVersion = config.anthropicVersion ?? 'bedrock-2023-05-31';
    this.maxRetries = config.maxRetries ?? 3;
    this.guardrailIdentifier = config.guardrailIdentifier;
    this.guardrailVersion = config.guardrailVersion;
  }

  async complete(messages: LLMMessage[], temperature: number): Promise<string> {
    const client = await this.getClient();
    const { InvokeModelCommand } = await import('@aws-sdk/client-bedrock-runtime');

    const systemMessage = messages.find((m) => m.role === 'system');
    const nonSystemMessages = messages.filter((m) => m.role !== 'system');

    const body: Record<string, unknown> = {
      anthropic_version: this.anthropicVersion,
      max_tokens: this.maxTokens,
      temperature,
      messages: nonSystemMessages.map((m) => ({
        role: m.role,
        content: [{ type: 'text', text: m.content }],
      })),
    };

    if (systemMessage) {
      body.system = systemMessage.content;
    }

    let lastError: Error | null = null;

    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      try {
        const command = new InvokeModelCommand({
          modelId: this.modelId,
          contentType: 'application/json',
          body: JSON.stringify(body),
          ...(this.guardrailIdentifier && {
            guardrailIdentifier: this.guardrailIdentifier,
            guardrailVersion: this.guardrailVersion ?? 'DRAFT',
          }),
        });

        const response = await (client as { send: (cmd: unknown) => Promise<unknown> }).send(command) as { body: Uint8Array };
        const decoded = new TextDecoder().decode(response.body);
        const parsed = JSON.parse(decoded);

        if (parsed.content && Array.isArray(parsed.content) && parsed.content.length > 0) {
          const text = parsed.content[0].text;
          if (typeof text === 'string') return text;
          throw new Error(`Unexpected response content format: ${JSON.stringify(parsed.content[0])}`);
        }

        throw new Error(`Unexpected Bedrock response structure: missing content array`);
      } catch (error) {
        lastError = error as Error;
        if (attempt < this.maxRetries - 1) {
          await this.sleep(Math.pow(2, attempt) * 100);
        }
      }
    }

    throw lastError ?? new Error('Failed to complete LLM request');
  }

  private async getClient(): Promise<unknown> {
    if (this.client) return this.client;
    const { BedrockRuntimeClient } = await import('@aws-sdk/client-bedrock-runtime');
    this.client = new BedrockRuntimeClient({ region: this.region });
    return this.client;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
