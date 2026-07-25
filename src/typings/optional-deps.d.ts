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

declare module 'pdf-parse' {
  export interface PageTextResult {
    num: number;
    text: string;
  }
  export interface TextResult {
    pages: PageTextResult[];
    text: string;
    total: number;
  }
  export interface LoadParameters {
    data: Buffer | Uint8Array;
  }
  export class PDFParse {
    constructor(options: LoadParameters);
    getText(): Promise<TextResult>;
    destroy(): Promise<void>;
  }
}

declare module 'html-to-text' {
  export function convert(html: string, options?: Record<string, unknown>): string;
}

declare module 'googleapis' {
  export interface GoogleAuthOptions {
    keyFile?: string;
    scopes?: string[];
  }
  export class OAuth2Client {
    constructor(clientId?: string, clientSecret?: string, redirectUri?: string);
    setCredentials(tokens: Record<string, unknown>): void;
    generateAuthUrl(options: { access_type: string; scope: string[] }): string;
    getToken(code: string): Promise<{ tokens: Record<string, unknown> }>;
  }
  export const google: {
    auth: {
      OAuth2: typeof OAuth2Client;
    };
    docs(options: { version: string; auth: OAuth2Client }): {
      documents: {
        get(params: { documentId: string }): Promise<{ data: GoogleDoc }>;
      };
    };
  };
  export interface GoogleDocParagraphElement {
    textRun?: { content: string };
  }
  export interface GoogleDocStructuralElement {
    paragraph?: { elements: GoogleDocParagraphElement[] };
    table?: {
      tableRows: Array<{
        tableCells: Array<{ content: GoogleDocStructuralElement[] }>;
      }>;
    };
  }
  export interface GoogleDoc {
    title?: string;
    body?: { content: GoogleDocStructuralElement[] };
  }
}
