import express, { Express } from 'express';
import * as path from 'path';
import { PipelineProvider } from './types';
import { healthRouter } from './routes/health';
import { configRouter, PublicConfig } from './routes/config';
import { queryRouter } from './routes/query';
import { ingestRouter } from './routes/ingest';
import { GoogleAuthConfig } from './middleware/require-google-auth';
import { requireAuth } from './middleware/require-auth';

export interface CreateAppConfig {
  pipelineProvider: PipelineProvider;
  googleAuth: GoogleAuthConfig;
  /** Machine credentials for trusted backends (x-service-key header). Empty = Google sign-in only. */
  serviceKeys?: string[];
  publicConfig: PublicConfig;
}

export function createApp(config: CreateAppConfig): Express {
  const app = express();
  app.use(express.json());

  // Public — no auth: liveness probe, and the browser-safe Supabase config needed before signing in.
  app.use(healthRouter());
  app.use(configRouter(config.publicConfig));

  // Everything under /v1 (query + admin ingest) requires either a trusted
  // service key (server-to-server) or a signed-in, domain-allowed Google account.
  app.use('/v1', requireAuth({ googleAuth: config.googleAuth, serviceKeys: config.serviceKeys ?? [] }));
  app.use(queryRouter(config.pipelineProvider));
  app.use(ingestRouter(config.pipelineProvider));

  // Static query UI shell — reachable without auth (shows the sign-in button); the API calls it makes are what's gated above.
  app.use(express.static(path.join(__dirname, 'public')));

  return app;
}
