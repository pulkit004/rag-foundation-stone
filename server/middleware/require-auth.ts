import { createHash, timingSafeEqual } from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { requireGoogleAuth, GoogleAuthConfig } from './require-google-auth';

export interface AuthConfig {
  googleAuth: GoogleAuthConfig;
  /**
   * Machine credentials for trusted server-to-server callers (e.g. the
   * app.weaveai.dev backend calling on behalf of its own authenticated
   * users). Empty list disables the service-key path entirely — only the
   * Google sign-in flow is accepted then.
   */
  serviceKeys: string[];
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** True when the caller authenticated with a service key rather than a Google user session. */
      service?: boolean;
    }
  }
}

/** Constant-time comparison over hashes so differing key lengths can't leak timing information. */
function keyMatches(provided: string, expected: string): boolean {
  const a = createHash('sha256').update(provided).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * Two ways in, tried in order:
 *  1. `x-service-key` header — machine path for trusted backends. Presenting
 *     the header commits the caller to this path: a wrong key is a hard 401,
 *     it does NOT fall through to the Google path (falling through would let
 *     an attacker probe keys for free on an otherwise-valid user session).
 *  2. Otherwise the existing Google-sign-in bearer flow, unchanged.
 */
export function requireAuth(config: AuthConfig) {
  const googleGate = requireGoogleAuth(config.googleAuth);

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const providedKey = req.header('x-service-key');
    if (providedKey !== undefined) {
      if (config.serviceKeys.length > 0 && config.serviceKeys.some((key) => keyMatches(providedKey, key))) {
        req.service = true;
        next();
        return;
      }
      res.status(401).json({ error: 'Invalid service key.' });
      return;
    }

    await googleGate(req, res, next);
  };
}
