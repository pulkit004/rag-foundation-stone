import { describe, it, expect } from 'vitest';
import { isValidTenantId, toTenantId, tenantNamespace, tenantContentPath } from '../../src/tenancy/tenant-id';

describe('isValidTenantId', () => {
  it('accepts lowercase alphanumeric and single-char ids', () => {
    expect(isValidTenantId('acme-corp')).toBe(true);
    expect(isValidTenantId('tenant123')).toBe(true);
    expect(isValidTenantId('a')).toBe(true);
    expect(isValidTenantId('a'.repeat(63))).toBe(true);
  });

  it('rejects uppercase, empty, over-length, and leading/trailing hyphens', () => {
    expect(isValidTenantId('Acme-Corp')).toBe(false);
    expect(isValidTenantId('')).toBe(false);
    expect(isValidTenantId('a'.repeat(64))).toBe(false);
    expect(isValidTenantId('-acme')).toBe(false);
    expect(isValidTenantId('acme-')).toBe(false);
  });

  it('rejects path-traversal and separator characters', () => {
    expect(isValidTenantId('../../etc')).toBe(false);
    expect(isValidTenantId('acme/corp')).toBe(false);
    expect(isValidTenantId('acme.corp')).toBe(false);
    expect(isValidTenantId('acme_corp')).toBe(false);
    expect(isValidTenantId('acme corp')).toBe(false);
  });
});

describe('toTenantId', () => {
  it('returns the value unchanged when valid', () => {
    expect(toTenantId('acme-corp')).toBe('acme-corp');
  });

  it('throws a descriptive error when invalid', () => {
    expect(() => toTenantId('../etc')).toThrow(/Invalid tenant id/);
  });
});

describe('tenantNamespace', () => {
  it('maps a tenant id directly to its Pinecone namespace', () => {
    expect(tenantNamespace(toTenantId('acme-corp'))).toBe('acme-corp');
  });
});

describe('tenantContentPath', () => {
  it('scopes the content-store base path under the tenant id', () => {
    expect(tenantContentPath('./data/content', toTenantId('acme-corp'))).toBe('data/content/acme-corp');
  });
});
