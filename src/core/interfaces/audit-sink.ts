import { AuditRecord } from '../types';

export interface AuditSink {
  log(record: Omit<AuditRecord, 'ts'> & { ts?: string }): Promise<void>;
}
