import { RAGPipeline, createTenantPipeline, TenantPipelineConfig } from '../src';
import { TenantId } from '../src/core/types';
import { PipelineProvider } from './types';

export type TenantRegistryConfig = Omit<TenantPipelineConfig, 'tenantId'>;

/** Builds one RAGPipeline per tenant on first use and reuses it afterward — avoids reconstructing providers/stores on every request. */
export class TenantRegistry implements PipelineProvider {
  private readonly cache = new Map<TenantId, RAGPipeline>();

  constructor(private readonly config: TenantRegistryConfig) {}

  async getPipeline(tenantId: TenantId): Promise<RAGPipeline> {
    const existing = this.cache.get(tenantId);
    if (existing) return existing;

    const pipeline = createTenantPipeline({ tenantId, ...this.config });
    this.cache.set(tenantId, pipeline);
    return pipeline;
  }
}
