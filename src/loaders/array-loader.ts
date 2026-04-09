import { DocumentLoader, RawDocument } from './document-loader';

export class ArrayLoader implements DocumentLoader {
  constructor(private readonly documents: RawDocument[]) {}

  async *load(): AsyncGenerator<RawDocument> {
    for (const doc of this.documents) {
      yield doc;
    }
  }
}
