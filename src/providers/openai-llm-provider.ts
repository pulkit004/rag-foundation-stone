import { LLMProvider, LLMMessage } from '../core/interfaces';

export interface OpenAILLMConfig {
  apiKey?: string;
  model?: string;
  maxTokens?: number;
}

const DEFAULT_MODEL = 'gpt-4o-mini';

export class OpenAILLMProvider implements LLMProvider {
  private client: unknown | null = null;
  private readonly apiKey: string | undefined;
  private readonly model: string;
  private readonly maxTokens: number;

  constructor(config: OpenAILLMConfig = {}) {
    this.apiKey = config.apiKey;
    this.model = config.model ?? DEFAULT_MODEL;
    this.maxTokens = config.maxTokens ?? 1000;
  }

  async complete(messages: LLMMessage[], temperature: number): Promise<string> {
    const client = await this.getClient();
    const response = await (client as { chat: { completions: { create: (params: unknown) => Promise<{ choices: Array<{ message: { content: string } }> }> } } }).chat.completions.create({
      model: this.model,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      temperature,
      max_tokens: this.maxTokens,
    });

    const content = response.choices[0]?.message?.content;
    if (!content) {
      throw new Error('OpenAI returned empty response: no content in choices');
    }
    return content;
  }

  private async getClient(): Promise<unknown> {
    if (this.client) return this.client;
    const { default: OpenAI } = await import('openai');
    this.client = new OpenAI({ apiKey: this.apiKey });
    return this.client;
  }
}
