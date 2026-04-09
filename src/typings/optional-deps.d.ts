declare module '@aws-sdk/client-bedrock-runtime' {
  export class BedrockRuntimeClient {
    constructor(config: { region: string });
    send(command: unknown): Promise<{ body: Uint8Array }>;
  }
  export class InvokeModelCommand {
    constructor(params: {
      modelId: string;
      contentType: string;
      body: string;
    });
  }
}

declare module 'openai' {
  class OpenAI {
    constructor(config?: { apiKey?: string });
    embeddings: {
      create(params: {
        model: string;
        input: string[];
        dimensions?: number;
      }): Promise<{ data: Array<{ embedding: number[] }> }>;
    };
    chat: {
      completions: {
        create(params: {
          model: string;
          messages: Array<{ role: string; content: string }>;
          temperature: number;
          max_tokens: number;
        }): Promise<{ choices: Array<{ message: { content: string } }> }>;
      };
    };
  }
  export default OpenAI;
}

declare module 'js-tiktoken' {
  export function getEncoding(
    model: string
  ): { encode: (text: string) => number[] };
}
