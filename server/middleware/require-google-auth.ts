import { Request, Response, NextFunction } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface GoogleAuthConfig {
  /** Real Supabase client (service-role key) — used only to verify bearer tokens via auth.getUser(), not for content storage. */
  supabase: SupabaseClient;
  /** Email must end with "@<domain>" for at least one of these to be let through. */
  allowedEmailDomains: string[];
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: { id: string; email: string };
    }
  }
}

/**
 * Verifies a Supabase-issued access token (from the browser's "Sign in with
 * Google" flow) via Supabase's own auth.getUser() — asks Supabase's Auth API
 * to validate the token and return the user, rather than hand-rolling JWT
 * signature/JWKS verification here. Simpler and correct; costs one network
 * round-trip per request, acceptable at POC traffic.
 */
export function requireGoogleAuth(config: GoogleAuthConfig) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.header('authorization');
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice('Bearer '.length) : undefined;
    if (!token) {
      res.status(401).json({ error: 'Missing bearer token — sign in with Google first.' });
      return;
    }

    const { data, error } = await config.supabase.auth.getUser(token);
    if (error || !data.user) {
      res.status(401).json({ error: 'Invalid or expired session — sign in again.' });
      return;
    }

    const email = data.user.email;
    if (!email || !config.allowedEmailDomains.some((domain) => email.toLowerCase().endsWith('@' + domain.toLowerCase()))) {
      res.status(403).json({ error: 'This account is not authorized for this deployment.' });
      return;
    }

    req.user = { id: data.user.id, email };
    next();
  };
}
