export interface TextChunk {
  text: string;
  startIndex: number;
  endIndex: number;
  tokenCount: number;
  metadata?: Record<string, unknown>;
}

export interface TextSplitterConfig {
  maxTokens: number;
  overlapTokens?: number;
  minChunkTokens?: number;
}

export interface Tokenizer {
  encode(text: string): number[];
}

export interface TextSplitter {
  split(text: string, metadata?: Record<string, unknown>): TextChunk[];
}
