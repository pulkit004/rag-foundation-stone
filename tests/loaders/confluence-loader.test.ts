import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ConfluenceLoader } from '../../src/loaders/confluence-loader';

vi.mock('html-to-text', () => ({
  convert: (html: string) => html.replace(/<[^>]+>/g, '').trim(),
}));

describe('ConfluenceLoader', () => {
  const originalEmail = process.env.CONFLUENCE_EMAIL;
  const originalToken = process.env.CONFLUENCE_API_TOKEN;

  beforeEach(() => {
    process.env.CONFLUENCE_EMAIL = 'me@example.com';
    process.env.CONFLUENCE_API_TOKEN = 'test-token';
  });

  afterEach(() => {
    process.env.CONFLUENCE_EMAIL = originalEmail;
    process.env.CONFLUENCE_API_TOKEN = originalToken;
    vi.unstubAllGlobals();
  });

  it('paginates spaceKey results, strips XHTML, and stamps lineage metadata', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({
          results: [
            { id: '1', title: 'Page One', body: { storage: { value: '<p>First page</p>' } }, _links: { webui: '/wiki/spaces/X/pages/1' } },
          ],
          size: 1,
          limit: 1,
          start: 0,
          _links: { next: '/wiki/rest/api/content?start=1&limit=1', base: 'https://example.atlassian.net' },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({
          results: [
            { id: '2', title: 'Page Two', body: { storage: { value: '<p>Second page</p>' } }, _links: { webui: '/wiki/spaces/X/pages/2' } },
          ],
          size: 1,
          limit: 1,
          start: 1,
          _links: { base: 'https://example.atlassian.net' },
        }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const loader = new ConfluenceLoader({ baseUrl: 'https://example.atlassian.net', spaceKey: 'X', pageSize: 1 });
    const docs = [];
    for await (const doc of loader.load()) {
      docs.push(doc);
    }

    expect(docs).toHaveLength(2);
    expect(docs[0]).toMatchObject({
      id: '1',
      content: 'First page',
      metadata: {
        source_type: 'confluence',
        source: 'Page One',
        url: 'https://example.atlassian.net/wiki/spaces/X/pages/1',
        page_or_ts: '1',
      },
    });
    expect(docs[1].id).toBe('2');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const firstCallHeaders = fetchMock.mock.calls[0][1].headers as Record<string, string>;
    expect(firstCallHeaders.Authorization).toBe(
      `Basic ${Buffer.from('me@example.com:test-token').toString('base64')}`
    );
  });

  it('fetches specific pageIds without pagination', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => ({
        id: '42',
        title: 'Direct Page',
        body: { storage: { value: '<p>Direct content</p>' } },
        _links: { webui: '/wiki/spaces/X/pages/42' },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const loader = new ConfluenceLoader({ baseUrl: 'https://example.atlassian.net', pageIds: ['42'] });
    const docs = [];
    for await (const doc of loader.load()) {
      docs.push(doc);
    }

    expect(docs).toHaveLength(1);
    expect(docs[0].id).toBe('42');
    expect(docs[0].metadata.url).toBe('https://example.atlassian.net/wiki/spaces/X/pages/42');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('uses Bearer auth for non-cloud (Server/Data Center) instances', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => ({ results: [], size: 0, limit: 25, start: 0, _links: { base: 'https://confluence.internal' } }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const loader = new ConfluenceLoader({ baseUrl: 'https://confluence.internal', cloud: false });
    const docs = [];
    for await (const doc of loader.load()) {
      docs.push(doc);
    }

    const headers = fetchMock.mock.calls[0][1].headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer test-token');
  });

  it('throws when CONFLUENCE_API_TOKEN is not set', async () => {
    delete process.env.CONFLUENCE_API_TOKEN;
    const loader = new ConfluenceLoader({ baseUrl: 'https://example.atlassian.net', spaceKey: 'X' });

    await expect(async () => {
      for await (const _doc of loader.load()) {
        // draining should throw before yielding anything
      }
    }).rejects.toThrow('CONFLUENCE_API_TOKEN');
  });

  it('skips pages with empty body content after stripping HTML', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => ({
        results: [{ id: '1', title: 'Empty', body: { storage: { value: '   ' } }, _links: { webui: '/x' } }],
        size: 1,
        limit: 25,
        start: 0,
        _links: { base: 'https://example.atlassian.net' },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const loader = new ConfluenceLoader({ baseUrl: 'https://example.atlassian.net', spaceKey: 'X' });
    const docs = [];
    for await (const doc of loader.load()) {
      docs.push(doc);
    }

    expect(docs).toHaveLength(0);
  });
});
