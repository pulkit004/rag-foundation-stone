import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'fs';
import * as path from 'path';
import * as os from 'os';
import { MarkdownLoader } from '../../src/loaders/markdown-loader';

describe('MarkdownLoader', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'md-loader-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('loads markdown files from directory', async () => {
    await fs.writeFile(path.join(tmpDir, 'test.md'), '# Hello\n\nWorld');
    const loader = new MarkdownLoader({ directory: tmpDir });
    const docs = [];
    for await (const doc of loader.load()) {
      docs.push(doc);
    }
    expect(docs).toHaveLength(1);
    expect(docs[0].content).toContain('Hello');
  });

  it('strips frontmatter by default', async () => {
    const content = '---\ntitle: Test\n---\n# Hello\n\nBody text';
    await fs.writeFile(path.join(tmpDir, 'test.md'), content);
    const loader = new MarkdownLoader({ directory: tmpDir });
    const docs = [];
    for await (const doc of loader.load()) {
      docs.push(doc);
    }
    expect(docs[0].content).not.toContain('title: Test');
    expect(docs[0].content).toContain('Hello');
  });

  it('discovers files recursively', async () => {
    const subDir = path.join(tmpDir, 'sub');
    await fs.mkdir(subDir);
    await fs.writeFile(path.join(tmpDir, 'root.md'), 'Root');
    await fs.writeFile(path.join(subDir, 'nested.md'), 'Nested');
    const loader = new MarkdownLoader({ directory: tmpDir });
    const docs = [];
    for await (const doc of loader.load()) {
      docs.push(doc);
    }
    expect(docs).toHaveLength(2);
  });

  it('skips empty files', async () => {
    await fs.writeFile(path.join(tmpDir, 'empty.md'), '---\ntitle: Empty\n---\n');
    const loader = new MarkdownLoader({ directory: tmpDir });
    const docs = [];
    for await (const doc of loader.load()) {
      docs.push(doc);
    }
    expect(docs).toHaveLength(0);
  });

  it('respects extensions filter', async () => {
    await fs.writeFile(path.join(tmpDir, 'test.md'), 'MD file');
    await fs.writeFile(path.join(tmpDir, 'test.txt'), 'TXT file');
    const loader = new MarkdownLoader({ directory: tmpDir, extensions: ['.md'] });
    const docs = [];
    for await (const doc of loader.load()) {
      docs.push(doc);
    }
    expect(docs).toHaveLength(1);
    expect(docs[0].content).toBe('MD file');
  });
});
