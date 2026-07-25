import { Router } from 'express';
import { isValidTenantId } from '../../src/tenancy/tenant-id';
import { ConfluenceLoader, GoogleDocsLoader, ArrayLoader, DocumentLoader } from '../../src';
import { PipelineProvider } from '../types';

type IngestSourceRequest =
  | { type: 'confluence'; baseUrl: string; spaceKey?: string; pageIds?: string[] }
  | { type: 'google-docs'; documentIds: string[] }
  | { type: 'text'; documentId: string; content: string; metadata?: Record<string, unknown> };

function buildLoader(source: IngestSourceRequest): DocumentLoader {
  switch (source.type) {
    case 'confluence':
      return new ConfluenceLoader({ baseUrl: source.baseUrl, spaceKey: source.spaceKey, pageIds: source.pageIds });
    case 'google-docs':
      return new GoogleDocsLoader({ documentIds: source.documentIds });
    case 'text':
      return new ArrayLoader([{ id: source.documentId, content: source.content, metadata: source.metadata ?? {} }]);
    default:
      throw new Error(`Unsupported source type "${(source as { type: string }).type}"`);
  }
}

/** Auth (Google sign-in via Supabase) is applied at the app level for all /v1/* routes — not per-router here. */
export function ingestRouter(provider: PipelineProvider): Router {
  const router = Router();

  router.post('/v1/admin/tenants/:tenantId/ingest', async (req, res) => {
    const tenantId = String(req.params.tenantId);
    if (!isValidTenantId(tenantId)) {
      res.status(400).json({ error: `Invalid tenant id "${tenantId}"` });
      return;
    }

    const source = req.body?.source as IngestSourceRequest | undefined;
    if (!source || !source.type) {
      res.status(400).json({ error: '"source" with a "type" field is required' });
      return;
    }

    let loader: DocumentLoader;
    try {
      loader = buildLoader(source);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid source' });
      return;
    }

    try {
      const pipeline = await provider.getPipeline(tenantId);
      const result = await pipeline.ingest(loader);
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' });
    }
  });

  return router;
}
