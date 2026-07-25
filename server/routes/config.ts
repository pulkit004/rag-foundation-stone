import { Router } from 'express';

export interface PublicConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
}

/** Non-secret config the browser needs to run its own Supabase Auth (Google sign-in) flow. The anon/publishable key is meant to be public — never the service-role key. */
export function configRouter(config: PublicConfig): Router {
  const router = Router();
  router.get('/config', (_req, res) => {
    res.json(config);
  });
  return router;
}
