import { Router } from 'express';
import { isValidTenantId } from '../../src/tenancy/tenant-id';
import { DocumentMetadata } from '../../src/core/types';
import { PipelineProvider } from '../types';

export function queryRouter(provider: PipelineProvider): Router {
  const router = Router();

  router.post('/v1/tenants/:tenantId/query', async (req, res) => {
    const tenantId = String(req.params.tenantId);
    if (!isValidTenantId(tenantId)) {
      res.status(400).json({ error: `Invalid tenant id "${tenantId}"` });
      return;
    }

    const question = req.body?.question;
    if (typeof question !== 'string' || question.trim().length === 0) {
      res.status(400).json({ error: '"question" is required and must be a non-empty string' });
      return;
    }
    const filter = req.body?.filter as DocumentMetadata | undefined;

    try {
      const pipeline = await provider.getPipeline(tenantId);
      const result = await pipeline.query(question, filter);
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' });
    }
  });

  return router;
}
