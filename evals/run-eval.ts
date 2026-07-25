/**
 * Golden-set eval harness — the TS analog of rag-prototype/evals/run_eval.py.
 * Runs real API calls against whatever pipeline you wire up below (Bedrock
 * is first-class here; swap providers/stores for your own setup).
 *
 * `evals/golden.jsonl` is ported from rag-prototype's own golden set — real
 * Q&A pairs against evals/fixtures/WEB APPLICATION DEVELOPMENT.pdf, ingested
 * fresh via PDFLoader below (MemoryVectorStore doesn't persist between runs,
 * so this harness re-ingests every time rather than assuming a pre-loaded
 * store).
 *
 * Run with: npm run eval
 */
import { promises as fs } from 'fs';
import * as path from 'path';
import {
  RAGPipeline,
  FilesystemContentStore,
  MemoryVectorStore,
  BedrockEmbeddingProvider,
  BedrockLLMProvider,
  PDFLoader,
  RecursiveTokenSplitter,
  CharacterTokenizer,
  parseGoldenSet,
  runGoldenSet,
} from '../src';

async function main() {
  const pipeline = new RAGPipeline({
    contentStore: new FilesystemContentStore('./data/content'),
    vectorStore: new MemoryVectorStore(),
    embeddingProvider: new BedrockEmbeddingProvider({ region: 'us-east-1', dimensions: 1024 }),
    llmProvider: new BedrockLLMProvider({
      modelId: process.env.BEDROCK_MODEL_ARN ?? 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
    }),
    textSplitter: new RecursiveTokenSplitter({
      maxTokens: 500,
      overlapTokens: 50,
      tokenizer: new CharacterTokenizer(),
    }),
    retrieval: { topK: 5, scoreThreshold: 0.3 },
  });

  console.log('Ingesting evals/fixtures via PDFLoader...');
  const ingestResult = await pipeline.ingest(new PDFLoader({ directory: path.join(__dirname, 'fixtures') }));
  console.log(
    `Ingested: chunksProcessed=${ingestResult.chunksProcessed} chunksStored=${ingestResult.chunksStored} chunksSkipped=${ingestResult.chunksSkipped}\n`
  );

  const goldenPath = path.join(__dirname, 'golden.jsonl');
  const raw = await fs.readFile(goldenPath, 'utf-8');
  const cases = parseGoldenSet(raw);

  if (cases.length === 0) {
    console.log('Golden set still contains only templates — fill in evals/golden.jsonl');
    return;
  }

  const summary = await runGoldenSet(pipeline, cases);

  for (const result of summary.results) {
    console.log(
      `- ${result.question.slice(0, 60).padEnd(60)} refused=${result.refused} flags=${JSON.stringify(result.flags)}`
    );
  }

  console.log(`\nRetrieval hit rate: ${summary.retrievalHitRate.hits}/${summary.retrievalHitRate.total}`);
  console.log(`Clean grounded answers: ${summary.cleanAnswerRate.clean}/${summary.cleanAnswerRate.total}`);
  console.log(`Not-found correctness: ${summary.refusalCorrectness.correct}/${summary.refusalCorrectness.total}`);
}

main().catch(console.error);
