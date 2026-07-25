import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'fs';
import * as path from 'path';
import * as os from 'os';
import { JSONLAuditSink } from '../../src/audit/jsonl-audit-sink';

describe('JSONLAuditSink', () => {
  let tmpDir: string;
  let logPath: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'audit-sink-'));
    logPath = path.join(tmpDir, 'nested', 'audit.jsonl');
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('creates the parent directory and appends a JSONL record with a ts stamp', async () => {
    const sink = new JSONLAuditSink(logPath);
    await sink.log({
      requestId: 'req-1',
      query: 'What is the capital of France?',
      retrieved: [{ documentId: 'doc-1', contentHash: 'h1', score: 0.9 }],
      refused: false,
      answer: 'Paris. [1]',
      flags: [],
      latencyMs: 42,
    });

    const raw = await fs.readFile(logPath, 'utf-8');
    const lines = raw.trim().split('\n');
    expect(lines).toHaveLength(1);

    const record = JSON.parse(lines[0]);
    expect(record.requestId).toBe('req-1');
    expect(record.query).toBe('What is the capital of France?');
    expect(record.answer).toBe('Paris. [1]');
    expect(record.retrieved).toEqual([{ documentId: 'doc-1', contentHash: 'h1', score: 0.9 }]);
    expect(typeof record.ts).toBe('string');
    expect(new Date(record.ts).toString()).not.toBe('Invalid Date');
  });

  it('appends multiple records without clobbering earlier lines', async () => {
    const sink = new JSONLAuditSink(logPath);
    await sink.log({
      requestId: 'req-1',
      query: 'first',
      retrieved: [],
      refused: true,
      refusalReason: 'No relevant chunks found',
      flags: [],
      latencyMs: 5,
    });
    await sink.log({
      requestId: 'req-2',
      query: 'second',
      retrieved: [],
      refused: false,
      answer: 'ok',
      flags: ['answer_has_no_citations'],
      latencyMs: 10,
    });

    const raw = await fs.readFile(logPath, 'utf-8');
    const lines = raw.trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0]).requestId).toBe('req-1');
    expect(JSON.parse(lines[1]).requestId).toBe('req-2');
  });
});
