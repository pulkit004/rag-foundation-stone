import { EmbeddingProvider } from '../core/interfaces';

export interface OpenAIEmbeddingConfig {
  apiKey?: string;
  model?: string;
  dimensions?: number;
}

const DEFAULT_MODEL = 'text-embedding-3-small';
const DEFAULT_DIMENSIONS = 1536;

export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  private client: unknown | null = null;
  private readonly apiKey: string | undefined;
  private readonly model: string;
  private readonly dims: number;

  constructor(config: OpenAIEmbeddingConfig = {}) {
    this.apiKey = config.apiKey;
    this.model = config.model ?? DEFAULT_MODEL;
    this.dims = config.dimensions ?? DEFAULT_DIMENSIONS;
  }

  dimensions(): number {
    return this.dims;
  }

  async embed(text: string): Promise<number[]> {
    const result = await this.embedMany([text]);
    return result[0];
  }

  async embedMany(texts: string[]): Promise<number[][]> {
    const client = await this.getClient();
    const response = await (client as { embeddings: { create: (params: unknown) => Promise<{ data: Array<{ embedding: number[] }> }> } }).embeddings.create({
      model: this.model,
      input: texts,
      dimensions: this.dims,
    });

    return response.data.map((item: { embedding: number[] }) => item.embedding);
  }

  private async getClient(): Promise<unknown> {
    if (this.client) return this.client;
    const { default: OpenAI } = await import('openai');
    this.client = new OpenAI({ apiKey: this.apiKey });
    return this.client;
  }
}
