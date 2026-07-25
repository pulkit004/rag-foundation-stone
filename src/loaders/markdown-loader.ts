import { promises as fs } from 'fs';
import * as path from 'path';
import { DocumentLoader, RawDocument } from './document-loader';

export interface MarkdownLoaderConfig {
  directory: string;
  extensions?: string[];
  recursive?: boolean;
  stripFrontmatter?: boolean;
}

const FRONTMATTER_REGEX = /^---\n[\s\S]*?\n---\n?/;

export class MarkdownLoader implements DocumentLoader {
  private readonly directory: string;
  private readonly extensions: string[];
  private readonly recursive: boolean;
  private readonly stripFrontmatter: boolean;

  constructor(config: MarkdownLoaderConfig) {
    this.directory = config.directory;
    this.extensions = config.extensions ?? ['.md', '.mdx'];
    this.recursive = config.recursive ?? true;
    this.stripFrontmatter = config.stripFrontmatter ?? true;
  }

  async *load(): AsyncGenerator<RawDocument> {
    const files = await this.discoverFiles(this.directory);

    for (const filePath of files) {
      const raw = await fs.readFile(filePath, 'utf-8');
      const relativePath = path.relative(this.directory, filePath);

      let content = raw;
      if (this.stripFrontmatter) {
        content = content.replace(FRONTMATTER_REGEX, '');
      }

      if (content.trim().length === 0) continue;

      yield {
        id: relativePath,
        content: content.trim(),
        metadata: {
          sourcePath: filePath,
          relativePath,
          extension: path.extname(filePath),
        },
        sourcePath: filePath,
      };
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
      } else if (entry.isFile() && this.extensions.includes(path.extname(entry.name))) {
        files.push(fullPath);
      }
    }

    return files.sort();
  }
}
