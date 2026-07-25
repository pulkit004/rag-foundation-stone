import { promises as fs } from 'fs';
import * as path from 'path';
import { AuditSink } from '../core/interfaces';
import { AuditRecord } from '../core/types';

export class JSONLAuditSink implements AuditSink {
  constructor(private readonly logPath: string) {}

  async log(record: Omit<AuditRecord, 'ts'> & { ts?: string }): Promise<void> {
    const full: AuditRecord = { ts: new Date().toISOString(), ...record };
    await fs.mkdir(path.dirname(this.logPath), { recursive: true });
    await fs.appendFile(this.logPath, JSON.stringify(full) + '\n', 'utf-8');
  }
}
