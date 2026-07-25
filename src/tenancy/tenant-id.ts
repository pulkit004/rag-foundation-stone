import * as path from 'path';
import { TenantId } from '../core/types';

/**
 * DNS-label rules (RFC 1123, same constraint Kubernetes namespaces use):
 * lowercase alphanumeric or hyphen, 1-63 chars, must not start/end with a
 * hyphen. This one pattern is what makes a tenant id simultaneously safe as
 * a Pinecone namespace, a filesystem directory segment, and a URL path
 * segment — no separate sanitization step per destination, and no risk of
 * a tenant id like "../../etc" escaping a content-store path.
 */
const TENANT_ID_PATTERN = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

export function isValidTenantId(value: string): value is TenantId {
  return TENANT_ID_PATTERN.test(value);
}

export function toTenantId(value: string): TenantId {
  if (!isValidTenantId(value)) {
    throw new Error(
      `Invalid tenant id "${value}": must be 1-63 lowercase alphanumeric characters or hyphens, ` +
        'and must not start or end with a hyphen.'
    );
  }
  return value;
}

/**
 * The Pinecone namespace for a tenant. Identity today (single-tenant-per-namespace,
 * no shared namespaces), but kept as a function rather than inlined at call
 * sites so a future prefix (e.g. environment) has one place to change.
 */
export function tenantNamespace(tenantId: TenantId): string {
  return tenantId;
}

/** The content-store root for a tenant, scoped under a shared base path. */
export function tenantContentPath(basePath: string, tenantId: TenantId): string {
  return path.join(basePath, tenantId);
}
