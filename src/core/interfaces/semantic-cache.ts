import { AnswerResult } from '../types';

export interface SemanticCache {
  get(query: string): Promise<AnswerResult | null>;

  set(query: string, result: AnswerResult): Promise<void>;
}
