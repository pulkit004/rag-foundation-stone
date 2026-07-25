import { describe, it, expect, vi } from 'vitest';
import { requireGoogleAuth } from '../../server/middleware/require-google-auth';

function fakeReq(authHeader?: string) {
  return { header: (name: string) => (name.toLowerCase() === 'authorization' ? authHeader : undefined) } as any;
}

function fakeRes() {
  const res: any = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}

function fakeSupabase(userForToken: Record<string, { id: string; email: string } | undefined>) {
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

describe('requireGoogleAuth', () => {
  it('rejects a request with no Authorization header', async () => {
    const middleware = requireGoogleAuth({ supabase: fakeSupabase({}), allowedEmailDomains: ['weaveai.dev'] });
    const res = fakeRes();
    const next = vi.fn();

    await middleware(fakeReq(undefined), res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects a header that is not a Bearer token', async () => {
    const middleware = requireGoogleAuth({ supabase: fakeSupabase({}), allowedEmailDomains: ['weaveai.dev'] });
    const res = fakeRes();
    const next = vi.fn();

    await middleware(fakeReq('Basic abc123'), res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects a token Supabase does not recognize', async () => {
    const middleware = requireGoogleAuth({ supabase: fakeSupabase({}), allowedEmailDomains: ['weaveai.dev'] });
    const res = fakeRes();
    const next = vi.fn();

    await middleware(fakeReq('Bearer nonsense'), res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects a valid session on a disallowed email domain with 403', async () => {
    const supabase = fakeSupabase({ tok1: { id: 'u1', email: 'someone@gmail.com' } });
    const middleware = requireGoogleAuth({ supabase, allowedEmailDomains: ['weaveai.dev'] });
    const res = fakeRes();
    const next = vi.fn();

    await middleware(fakeReq('Bearer tok1'), res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('allows a valid session on an allowed domain and attaches req.user', async () => {
    const supabase = fakeSupabase({ tok1: { id: 'u1', email: 'virendra@weaveai.dev' } });
    const middleware = requireGoogleAuth({ supabase, allowedEmailDomains: ['weaveai.dev'] });
    const res = fakeRes();
    const next = vi.fn();
    const req = fakeReq('Bearer tok1');

    await middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
    expect(req.user).toEqual({ id: 'u1', email: 'virendra@weaveai.dev' });
  });

  it('is case-insensitive on the domain check', async () => {
    const supabase = fakeSupabase({ tok1: { id: 'u1', email: 'Virendra@WeaveAI.dev' } });
    const middleware = requireGoogleAuth({ supabase, allowedEmailDomains: ['weaveai.dev'] });
    const res = fakeRes();
    const next = vi.fn();

    await middleware(fakeReq('Bearer tok1'), res, next);

    expect(next).toHaveBeenCalledTimes(1);
  });

  it('allows any of multiple configured domains', async () => {
    const supabase = fakeSupabase({ tok1: { id: 'u1', email: 'someone@partner.dev' } });
    const middleware = requireGoogleAuth({ supabase, allowedEmailDomains: ['weaveai.dev', 'partner.dev'] });
    const res = fakeRes();
    const next = vi.fn();

    await middleware(fakeReq('Bearer tok1'), res, next);

    expect(next).toHaveBeenCalledTimes(1);
  });
});
