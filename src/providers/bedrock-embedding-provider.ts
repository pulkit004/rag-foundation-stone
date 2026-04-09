import { EmbeddingProvider } from '../core/interfaces';

export interface BedrockEmbeddingConfig {
  region?: string;
  modelId?: string;
  dimensions?: number;
  maxRetries?: number;
  maxBatchSize?: number;
}

const DEFAULT_MODEL_ID = 'amazon.titan-embed-text-v2:0';
const DEFAULT_DIMENSIONS = 1024;
const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_MAX_BATCH_SIZE = 20;

export class BedrockEmbeddingProvider implements EmbeddingProvider {
  private client: unknown | null = null;
  private readonly region: string;
  private readonly modelId: string;
  private readonly dims: number;
  private readonly maxRetries: number;
  private readonly maxBatchSize: number;

  constructor(config: BedrockEmbeddingConfig = {}) {
    this.region = config.region ?? 'us-east-1';
    this.modelId = config.modelId ?? DEFAULT_MODEL_ID;
    this.dims = config.dimensions ?? DEFAULT_DIMENSIONS;
    this.maxRetries = config.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.maxBatchSize = config.maxBatchSize ?? DEFAULT_MAX_BATCH_SIZE;
  }

  dimensions(): number {
    return this.dims;
  }

  async embed(text: string): Promise<number[]> {
    const client = await this.getClient();
    return this.embedWithRetry(client, text);
  }

  async embedMany(texts: string[]): Promise<number[][]> {
    const client = await this.getClient();
    const results: number[][] = [];

    for (let i = 0; i < texts.length; i += this.maxBatchSize) {
      const batch = texts.slice(i, i + this.maxBatchSize);
      const batchResults = await Promise.all(
        batch.map((text) => this.embedWithRetry(client, text))
      );
      results.push(...batchResults);
    }

    return results;
  }

  private async embedWithRetry(client: { send: (cmd: unknown) => Promise<unknown> }, text: string): Promise<number[]> {
    const { InvokeModelCommand } = await import('@aws-sdk/client-bedrock-runtime');
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const command = new InvokeModelCommand({
          modelId: this.modelId,
          contentType: 'application/json',
          body: JSON.stringify({
            inputText: text.trim(),
            dimensions: this.dims,
            normalize: true,
          }),
        });

        const response = await client.send(command) as { body: Uint8Array };
        const decoded = new TextDecoder().decode(response.body);
        const parsed = JSON.parse(decoded);

        if (!parsed.embedding || !Array.isArray(parsed.embedding)) {
          throw new Error('Unexpected embedding response structure');
        }

        return parsed.embedding as number[];
      } catch (error: unknown) {
        lastError = error as Error;
        const err = error as { name?: string; $metadata?: { httpStatusCode?: number } };
        const isRetryable =
          err?.name === 'ThrottlingException' ||
          err?.name === 'ServiceUnavailableException' ||
          err?.name === 'ModelTimeoutException' ||
          err?.$metadata?.httpStatusCode === 429 ||
          (err?.$metadata?.httpStatusCode ?? 0) >= 500;

        if (!isRetryable || attempt === this.maxRetries) {
          throw lastError;
        }

        // Full jitter: randomize within [50%, 100%] of exponential delay
        // to prevent thundering herd when multiple concurrent calls retry
        const maxDelay = Math.min(1000 * Math.pow(2, attempt), 16000);
        const delay = Math.floor(maxDelay / 2 + (Math.random() * maxDelay) / 2);
        await this.sleep(delay);
      }
    }

    throw lastError ?? new Error('Failed to generate embedding');
  }

  private async getClient(): Promise<{ send: (cmd: unknown) => Promise<unknown> }> {
    if (this.client) return this.client as { send: (cmd: unknown) => Promise<unknown> };
    const { BedrockRuntimeClient } = await import('@aws-sdk/client-bedrock-runtime');
    this.client = new BedrockRuntimeClient({ region: this.region });
    return this.client as { send: (cmd: unknown) => Promise<unknown> };
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
