import { describe, it, expect, vi } from 'vitest';
import { BedrockLLMProvider } from '../../src/providers/bedrock-llm-provider';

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

describe('BedrockLLMProvider', () => {
  it('completes messages with system prompt', async () => {
    const mockSend = await getMockSend();
    mockSend.mockResolvedValueOnce({
      body: new TextEncoder().encode(
        JSON.stringify({ content: [{ text: 'Hello from Claude' }] })
      ),
    });

    const provider = new BedrockLLMProvider({ modelId: 'test-model' });
    const result = await provider.complete(
      [
        { role: 'system', content: 'You are helpful.' },
        { role: 'user', content: 'Hi' },
      ],
      0
    );
    expect(result).toBe('Hello from Claude');
  });

  it('maps messages correctly for Anthropic format', async () => {
    const mockSend = await getMockSend();
    mockSend.mockResolvedValueOnce({
      body: new TextEncoder().encode(
        JSON.stringify({ content: [{ text: 'Response' }] })
      ),
    });

    const provider = new BedrockLLMProvider({ modelId: 'test-model' });
    await provider.complete(
      [
        { role: 'system', content: 'System prompt' },
        { role: 'user', content: 'User message' },
        { role: 'assistant', content: 'Previous response' },
        { role: 'user', content: 'Follow up' },
      ],
      0
    );

    const callArgs = mockSend.mock.calls[mockSend.mock.calls.length - 1][0];
    const body = JSON.parse(callArgs.body);
    expect(body.system).toBe('System prompt');
    expect(body.messages).toHaveLength(3);
    expect(body.messages[0].role).toBe('user');
  });
});
