import { ContentStore, LLMProvider, LLMMessage } from '../core/interfaces';
import { QueryResult, AnswerResult, ContentHash } from '../core/types';

export interface AnswerConfig {
  systemPrompt?: string;
  refusalMessage?: string;
}

const DEFAULT_SYSTEM_PROMPT = `You are a precise assistant that answers questions based strictly on the provided context.

Rules:
- Answer ONLY using information from the context
- If the context does not contain enough information, say so
- Do not infer, assume, or add information not present in the context
- Be concise and direct`;

const DEFAULT_REFUSAL_MESSAGE = 'I cannot answer this question as no relevant information was found in the knowledge base.';

export class AnswerGenerator {
  constructor(
    private readonly contentStore: ContentStore,
    private readonly llmProvider: LLMProvider,
    private readonly config: AnswerConfig = {}
  ) {}

  async generate(query: string, queryResult: QueryResult): Promise<AnswerResult> {
    if (queryResult.chunks.length === 0) {
      return {
        answer: this.config.refusalMessage || DEFAULT_REFUSAL_MESSAGE,
        sources: [],
        refused: true,
        refusalReason: 'No relevant chunks found',
      };
    }

    const contentHashes: ContentHash[] = queryResult.chunks.map((chunk) => chunk.contentHash);
    const contentMap = await this.contentStore.retrieveMany(contentHashes);

    const missingContent = contentHashes.filter((hash) => !contentMap.has(hash));
    if (missingContent.length > 0) {
      return {
        answer: this.config.refusalMessage || DEFAULT_REFUSAL_MESSAGE,
        sources: queryResult.chunks,
        refused: true,
        refusalReason: `Content missing for ${missingContent.length} chunk(s)`,
      };
    }

    const context = queryResult.chunks
      .map((chunk, idx) => {
        const content = contentMap.get(chunk.contentHash)!;
        return `[${idx + 1}] ${content}`;
      })
      .join('\n\n');

    const messages: LLMMessage[] = [
      {
        role: 'system',
        content: this.config.systemPrompt || DEFAULT_SYSTEM_PROMPT,
      },
      {
        role: 'user',
        content: `Context:\n${context}\n\nQuestion: ${query}`,
      },
    ];

    const answer = await this.llmProvider.complete(messages, 0);

    return {
      answer,
      sources: queryResult.chunks,
      refused: false,
    };
  }
}
