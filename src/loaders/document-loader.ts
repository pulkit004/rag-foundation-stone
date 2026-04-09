export interface RawDocument {
  id: string;
  content: string;
  metadata: Record<string, unknown>;
  sourcePath?: string;
}

export interface DocumentLoader {
  load(): AsyncGenerator<RawDocument>;
}
