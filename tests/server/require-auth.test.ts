import { describe, it, expect, vi } from 'vitest';
import { requireAuth } from '../../server/middleware/require-auth';

function fakeReq(headers: Record<string, string>) {
  return {
    header: (name: string) => headers[name.toLowerCase()],
  } as any;
}

function fakeRes() {
  const res: any = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}

function fakeSupabase(userForToken: Record<string, { id: string; email: string } | undefined> = {}) {
  return {
    auth: {
      async getUser(token: string) {
        const user = userForToken[token];
        if (!user) return { data: { user: null }, error: { message: 'invalid' } };
        return { data: { user }, error: null };
      },
    },
  } as any;
}

const googleAuth = { supabase: fakeSupabase({ tok1: { id: 'u1', email: 'v@weaveai.dev' } }), allowedEmailDomains: ['weaveai.dev'] };

describe('requireAuth', () => {
  it('accepts a valid service key and marks the request as a service call', async () => {
    const middleware = requireAuth({ googleAuth, serviceKeys: ['secret-a', 'secret-b'] });
    const res = fakeRes();
    const next = vi.fn();
    const req = fakeReq({ 'x-service-key': 'secret-b' });

    await middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.service).toBe(true);
    expect(res.status).not.toHaveBeenCalled();
  });

  it('hard-rejects a wrong service key without falling through to the Google path', async () => {
    const middleware = requireAuth({ googleAuth, serviceKeys: ['secret-a'] });
    const res = fakeRes();
    const next = vi.fn();
    // Valid Google bearer AND a wrong service key: presenting the key commits to the key path.
    const req = fakeReq({ 'x-service-key': 'wrong', authorization: 'Bearer tok1' });

    await middleware(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects a service key when no keys are configured, even a guessable empty string', async () => {
    const middleware = requireAuth({ googleAuth, serviceKeys: [] });
    const res = fakeRes();
    const next = vi.fn();

    await middleware(fakeReq({ 'x-service-key': '' }), res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('falls through to the Google path when no service key header is present', async () => {
    const middleware = requireAuth({ googleAuth, serviceKeys: ['secret-a'] });
    const res = fakeRes();
    const next = vi.fn();
    const req = fakeReq({ authorization: 'Bearer tok1' });

    await middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.user).toEqual({ id: 'u1', email: 'v@weaveai.dev' });
    expect(req.service).toBeUndefined();
  });

  it('still 401s an unauthenticated request with neither credential', async () => {
    const middleware = requireAuth({ googleAuth, serviceKeys: ['secret-a'] });
    const res = fakeRes();
    const next = vi.fn();

    await middleware(fakeReq({}), res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });
});
