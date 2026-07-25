import { promises as fs } from 'fs';
import * as path from 'path';
import { DocumentLoader, RawDocument } from './document-loader';

export interface PDFLoaderConfig {
  directory: string;
  recursive?: boolean;
}

export class PDFLoader implements DocumentLoader {
  private readonly directory: string;
  private readonly recursive: boolean;

  constructor(config: PDFLoaderConfig) {
    this.directory = config.directory;
    this.recursive = config.recursive ?? true;
  }

  async *load(): AsyncGenerator<RawDocument> {
    const files = await this.discoverFiles(this.directory);

    for (const filePath of files) {
      const buffer = await fs.readFile(filePath);
      const relativePath = path.relative(this.directory, filePath);
      const pages = await this.extractPages(buffer);

      for (const page of pages) {
        const content = page.text.trim();
        if (content.length === 0) continue;

        yield {
          id: `${relativePath}#page=${page.pageNumber}`,
          content,
          metadata: {
            source_type: 'file',
            source: relativePath,
            url: path.resolve(filePath),
            page_or_ts: String(page.pageNumber),
            sourcePath: filePath,
            extension: '.pdf',
          },
          sourcePath: filePath,
        };
      }
    }
  }

  private async extractPages(buffer: Buffer): Promise<Array<{ pageNumber: number; text: string }>> {
    const PDFParse = await this.loadPdfParse();
    const parser = new PDFParse({ data: buffer });

    try {
      const result = await parser.getText();
      return result.pages.map((page) => ({ pageNumber: page.num, text: page.text }));
    } finally {
      await parser.destroy();
    }
  }

  private async loadPdfParse() {
    try {
      const { PDFParse } = await import('pdf-parse');
      return PDFParse;
    } catch {
      throw new Error(
        'PDFLoader requires the optional "pdf-parse" package. Install it with `npm install pdf-parse`.'
      );
    }
  }

  private async discoverFiles(dir: string): Promise<string[]> {
    const rootResolved = await fs.realpath(this.directory);
    return this.walk(dir, rootResolved);
  }

  private async walk(dir: string, rootResolved: string): Promise<string[]> {
    const files: string[] = [];
    const entries = await fs.readdir(dir, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const resolved = await fs.realpath(fullPath);
      if (!resolved.startsWith(rootResolved)) continue;
      if (entry.isDirectory() && this.recursive) {
        const nested = await this.walk(fullPath, rootResolved);
        files.push(...nested);
      } else if (entry.isFile() && path.extname(entry.name).toLowerCase() === '.pdf') {
        files.push(fullPath);
      }
    }

    return files.sort();
  }
}
