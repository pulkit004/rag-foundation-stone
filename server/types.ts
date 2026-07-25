import { RAGPipeline } from '../src';
import { TenantId } from '../src/core/types';

/** Resolves (and lazily builds/caches) the RAGPipeline for a given tenant. */
export interface PipelineProvider {
  getPipeline(tenantId: TenantId): Promise<RAGPipeline>;
}
