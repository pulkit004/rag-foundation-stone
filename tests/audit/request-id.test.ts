import { describe, it, expect } from 'vitest';
import { newRequestId } from '../../src/audit/request-id';

describe('newRequestId', () => {
  it('generates unique, non-empty ids', () => {
    const a = newRequestId();
    const b = newRequestId();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThan(0);
  });
});
