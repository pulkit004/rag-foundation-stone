import { Tokenizer } from './text-splitter';

export class TiktokenAdapter implements Tokenizer {
  private encoder: { encode: (text: string) => number[] } | null = null;
  private initPromise: Promise<void> | null = null;

  constructor(private readonly model: string = 'cl100k_base') {}

  private async init(): Promise<void> {
    if (this.encoder) return;
    if (this.initPromise) {
      await this.initPromise;
      return;
    }
    this.initPromise = (async () => {
      const tiktoken = await import('js-tiktoken');
      this.encoder = tiktoken.getEncoding(this.model as Parameters<typeof tiktoken.getEncoding>[0]);
    })();
    await this.initPromise;
  }

  encode(text: string): number[] {
    if (!this.encoder) {
      throw new Error(
        'TiktokenAdapter not initialized. Call initSync() first or use CharacterTokenizer as fallback.'
      );
    }
    return Array.from(this.encoder.encode(text));
  }

  async initSync(): Promise<void> {
    await this.init();
  }
}
