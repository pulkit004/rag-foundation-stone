import { ContentStore, LLMProvider, LLMMessage } from '../core/interfaces';
import { QueryResult, AnswerResult, ContentHash, RetrievedChunk } from '../core/types';

export interface AnswerConfig {
  systemPrompt?: string;
  refusalMessage?: string;
}

const DEFAULT_SYSTEM_PROMPT = `You are a precise assistant that answers questions based strictly on the provided context.

Rules:
- Answer ONLY using information from the context
- Cite every claim with the bracket number of the context passage it came from, e.g. [1] or [2]
- Never cite a bracket number that was not shown in the context — do not invent citations
- If the context does not contain enough information, say so
- Do not infer, assume, or add information not present in the context
- Be concise and direct`;

const DEFAULT_REFUSAL_MESSAGE = 'I cannot answer this question as no relevant information was found in the knowledge base.';

const CITATION_PATTERN = /\[(\d+)\]/g;

/**
 * Citation-integrity check, enforced in code rather than trusted to the LLM: strips any
 * bracket citation the model invented (a number outside the context it was actually given),
 * and flags an answer that cites nothing at all. Mirrors the same guardrail in the Python
 * RAG prototype's generate.py — never delegate this validation to the model itself.
 */
function enforceCitationIntegrity(
  answer: string,
  chunks: RetrievedChunk[]
): { answer: string; sources: RetrievedChunk[]; flags: string[] } {
  const validLabels = new Set(chunks.map((_, idx) => idx + 1));
  const cited = new Set<number>();
  for (const match of answer.matchAll(CITATION_PATTERN)) {
    cited.add(parseInt(match[1], 10));
  }

  const hallucinated = [...cited].filter((n) => !validLabels.has(n)).sort((a, b) => a - b);
  const flags: string[] = [];
  let cleanAnswer = answer;

  if (hallucinated.length > 0) {
    flags.push(`stripped_invalid_citations:[${hallucinated.join(',')}]`);
    const hallucinatedSet = new Set(hallucinated);
    cleanAnswer = cleanAnswer.replace(CITATION_PATTERN, (full, numStr) =>
      hallucinatedSet.has(parseInt(numStr, 10)) ? '' : full
    );
  }

  const validCited = [...cited].filter((n) => validLabels.has(n)).sort((a, b) => a - b);
  if (validCited.length === 0) {
    flags.push('answer_has_no_citations');
  }

  const sources = validCited.map((n) => chunks[n - 1]);
  return { answer: cleanAnswer, sources, flags };
}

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
        flags: [],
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
        flags: [],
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

    const rawAnswer = await this.llmProvider.complete(messages, 0);
    const { answer, sources, flags } = enforceCitationIntegrity(rawAnswer, queryResult.chunks);

    return {
      answer,
      sources,
      refused: false,
      flags,
    };
  }
}
