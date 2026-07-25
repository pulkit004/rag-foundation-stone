import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { promises as fs } from 'fs';
import * as path from 'path';
import * as os from 'os';
import { PDFLoader } from '../../src/loaders/pdf-loader';

const destroy = vi.fn(async () => {});

vi.mock('pdf-parse', () => {
  class PDFParse {
    async getText() {
      return {
        pages: [
          { num: 1, text: 'Hello World' },
          { num: 2, text: '' },
          { num: 3, text: 'Page Three' },
        ],
        text: 'Hello WorldPage Three',
        total: 3,
      };
    }
    destroy = destroy;
  }

  return { PDFParse };
});

describe('PDFLoader', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pdf-loader-'));
    destroy.mockClear();
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('yields one RawDocument per non-empty page with lineage metadata', async () => {
    await fs.writeFile(path.join(tmpDir, 'doc.pdf'), Buffer.from('%PDF-fake'));
    const loader = new PDFLoader({ directory: tmpDir });
    const docs = [];
    for await (const doc of loader.load()) {
      docs.push(doc);
    }

    expect(docs).toHaveLength(2);

    expect(docs[0].id).toBe('doc.pdf#page=1');
    expect(docs[0].content).toBe('Hello World');
    expect(docs[0].metadata.source_type).toBe('file');
    expect(docs[0].metadata.source).toBe('doc.pdf');
    expect(docs[0].metadata.page_or_ts).toBe('1');

    // Page 2 had only an empty text item and should be skipped.
    expect(docs[1].id).toBe('doc.pdf#page=3');
    expect(docs[1].content).toBe('Page Three');
    expect(docs[1].metadata.page_or_ts).toBe('3');

    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it('discovers PDFs recursively and ignores non-PDF files', async () => {
    const subDir = path.join(tmpDir, 'sub');
    await fs.mkdir(subDir);
    await fs.writeFile(path.join(tmpDir, 'root.pdf'), Buffer.from('%PDF-fake'));
    await fs.writeFile(path.join(subDir, 'nested.pdf'), Buffer.from('%PDF-fake'));
    await fs.writeFile(path.join(tmpDir, 'ignored.txt'), 'not a pdf');

    const loader = new PDFLoader({ directory: tmpDir });
    const docs = [];
    for await (const doc of loader.load()) {
      docs.push(doc);
    }

    // Each mocked PDF yields 2 non-empty pages (see mock above).
    const sources = new Set(docs.map((d) => d.metadata.source));
    expect(sources).toEqual(new Set(['root.pdf', path.join('sub', 'nested.pdf')]));
    expect(docs).toHaveLength(4);
  });

  it('respects recursive: false', async () => {
    const subDir = path.join(tmpDir, 'sub');
    await fs.mkdir(subDir);
    await fs.writeFile(path.join(tmpDir, 'root.pdf'), Buffer.from('%PDF-fake'));
    await fs.writeFile(path.join(subDir, 'nested.pdf'), Buffer.from('%PDF-fake'));

    const loader = new PDFLoader({ directory: tmpDir, recursive: false });
    const docs = [];
    for await (const doc of loader.load()) {
      docs.push(doc);
    }

    expect(new Set(docs.map((d) => d.metadata.source))).toEqual(new Set(['root.pdf']));
    expect(docs).toHaveLength(2);
  });
});
