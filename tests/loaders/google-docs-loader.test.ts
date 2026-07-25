import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'fs';
import * as path from 'path';
import * as os from 'os';
import { GoogleDocsLoader } from '../../src/loaders/google-docs-loader';

const getDocuments = vi.fn();
const setCredentials = vi.fn();
const generateAuthUrl = vi.fn(() => 'https://accounts.google.com/o/oauth2/auth?mock=1');

class MockOAuth2Client {
  setCredentials = setCredentials;
  generateAuthUrl = generateAuthUrl;
}

vi.mock('googleapis', () => ({
  google: {
    auth: { OAuth2: MockOAuth2Client },
    docs: () => ({ documents: { get: getDocuments } }),
  },
}));

describe('GoogleDocsLoader', () => {
  let tmpDir: string;
  let credentialsPath: string;
  let tokenPath: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gdocs-loader-'));
    credentialsPath = path.join(tmpDir, 'credentials.json');
    tokenPath = path.join(tmpDir, 'token.json');
    await fs.writeFile(
      credentialsPath,
      JSON.stringify({ installed: { client_id: 'cid', client_secret: 'secret', redirect_uris: ['http://localhost'] } })
    );
    getDocuments.mockReset();
    setCredentials.mockReset();
    generateAuthUrl.mockClear();
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('extracts paragraph and table text, stamping lineage metadata', async () => {
    await fs.writeFile(tokenPath, JSON.stringify({ access_token: 'abc' }));
    getDocuments.mockResolvedValueOnce({
      data: {
        title: 'My Doc',
        body: {
          content: [
            { paragraph: { elements: [{ textRun: { content: 'Hello ' } }, { textRun: { content: 'world.\n' } }] } },
            {
              table: {
                tableRows: [
                  {
                    tableCells: [
                      { content: [{ paragraph: { elements: [{ textRun: { content: 'A1' } }] } }] },
                      { content: [{ paragraph: { elements: [{ textRun: { content: 'B1' } }] } }] },
                    ],
                  },
                ],
              },
            },
          ],
        },
      },
    });

    const loader = new GoogleDocsLoader({ documentIds: ['doc-1'], credentialsPath, tokenPath });
    const docs = [];
    for await (const doc of loader.load()) {
      docs.push(doc);
    }

    expect(docs).toHaveLength(1);
    expect(docs[0].id).toBe('doc-1');
    expect(docs[0].content).toBe('Hello world.\nA1\tB1');
    expect(docs[0].metadata).toEqual({
      source_type: 'google_docs',
      source: 'My Doc',
      url: 'https://docs.google.com/document/d/doc-1',
      page_or_ts: '',
    });
    expect(setCredentials).toHaveBeenCalledWith({ access_token: 'abc' });
  });

  it('skips documents with no extractable text', async () => {
    await fs.writeFile(tokenPath, JSON.stringify({ access_token: 'abc' }));
    getDocuments.mockResolvedValueOnce({ data: { title: 'Empty', body: { content: [] } } });

    const loader = new GoogleDocsLoader({ documentIds: ['doc-2'], credentialsPath, tokenPath });
    const docs = [];
    for await (const doc of loader.load()) {
      docs.push(doc);
    }

    expect(docs).toHaveLength(0);
  });

  it('throws with an auth URL when no token.json exists yet (one-time interactive consent)', async () => {
    const loader = new GoogleDocsLoader({ documentIds: ['doc-1'], credentialsPath, tokenPath });

    await expect(async () => {
      for await (const _doc of loader.load()) {
        // draining should throw before yielding anything
      }
    }).rejects.toThrow(/interactive OAuth consent/);
    expect(generateAuthUrl).toHaveBeenCalled();
  });
});
