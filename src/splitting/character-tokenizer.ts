import { Tokenizer } from './text-splitter';

export class CharacterTokenizer implements Tokenizer {
  constructor(private readonly charsPerToken: number = 4) {}

  encode(text: string): number[] {
    const tokenCount = Math.ceil(text.length / this.charsPerToken);
    return new Array(tokenCount).fill(0).map((_, i) => i);
  }
}
