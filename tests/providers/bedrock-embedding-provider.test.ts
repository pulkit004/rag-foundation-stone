import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BedrockEmbeddingProvider } from '../../src/providers/bedrock-embedding-provider';

// Mock the dynamic import
vi.mock('@aws-sdk/client-bedrock-runtime', () => {
  const mockSend = vi.fn();
  return {
    BedrockRuntimeClient: vi.fn().mockImplementation(() => ({ send: mockSend })),
    InvokeModelCommand: vi.fn().mockImplementation((params) => params),
    __mockSend: mockSend,
  };
});

async function getMockSend() {
  const mod = await import('@aws-sdk/client-bedrock-runtime');
  return (mod as unknown as { __mockSend: ReturnType<typeof vi.fn> }).__mockSend;
}

beforeEach(async () => {
  const mockSend = await getMockSend();
  mockSend.mockReset();
});

describe('BedrockEmbeddingProvider', () => {
  it('returns correct dimensions', () => {
    const provider = new BedrockEmbeddingProvider({ dimensions: 1536 });
    expect(provider.dimensions()).toBe(1536);
  });

  it('embeds text successfully', async () => {
    const mockSend = await getMockSend();
    const embedding = new Array(1536).fill(0.1);
    mockSend.mockResolvedValueOnce({
      body: new TextEncoder().encode(JSON.stringify({ embedding })),
    });

    const provider = new BedrockEmbeddingProvider();
    const result = await provider.embed('Hello world');
    expect(result).toHaveLength(1536);
    expect(result[0]).toBe(0.1);
  });

  it('retries on failure', async () => {
    const mockSend = await getMockSend();
    const embedding = new Array(1536).fill(0.2);
    // Mirrors the AWS SDK v3 error shape (a named exception, e.g.
    // ThrottlingException) that embedWithRetry's isRetryable check keys off
    // of — a generic `new Error(...)` has name "Error" and is never retried.
    const throttled = Object.assign(new Error('Throttled'), { name: 'ThrottlingException' });
    mockSend
      .mockRejectedValueOnce(throttled)
      .mockResolvedValueOnce({
        body: new TextEncoder().encode(JSON.stringify({ embedding })),
      });

    const provider = new BedrockEmbeddingProvider({ maxRetries: 3 });
    const result = await provider.embed('Hello');
    expect(result[0]).toBe(0.2);
    expect(mockSend).toHaveBeenCalledTimes(2);
  });

  it('throws after max retries exhausted', async () => {
    const mockSend = await getMockSend();
    mockSend.mockRejectedValue(new Error('Always fails'));

    const provider = new BedrockEmbeddingProvider({ maxRetries: 2 });
    await expect(provider.embed('Hello')).rejects.toThrow('Always fails');
  });

  it('embeds many texts in batches', async () => {
    const mockSend = await getMockSend();
    const embedding = new Array(1536).fill(0.3);
    mockSend.mockResolvedValue({
      body: new TextEncoder().encode(JSON.stringify({ embedding })),
    });

    const provider = new BedrockEmbeddingProvider({ maxBatchSize: 2 });
    const texts = ['a', 'b', 'c'];
    const result = await provider.embedMany(texts);
    expect(result).toHaveLength(3);
  });
});
