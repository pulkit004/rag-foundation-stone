export interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LLMProvider {
  complete(messages: LLMMessage[], temperature: number): Promise<string>;
}
