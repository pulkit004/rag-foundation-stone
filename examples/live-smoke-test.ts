/**
 * Live end-to-end smoke test: real Bedrock embeddings + real Claude
 * generation, run through the actual RAGPipeline (no mocks). Exercises
 * ingest -> retrieve -> answer -> citation-integrity -> refusal -> audit log.
 *
 * Run with: npx tsx examples/live-smoke-test.ts
 */
import { promises as fs } from 'fs';
import * as path from 'path';
import * as os from 'os';
import {
  RAGPipeline,
  FilesystemContentStore,
  MemoryVectorStore,
  BedrockEmbeddingProvider,
  BedrockLLMProvider,
  JSONLAuditSink,
} from '../src';

async function main() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'live-smoke-'));
  const auditPath = path.join(tmpDir, 'audit.jsonl');

  const pipeline = new RAGPipeline({
    contentStore: new FilesystemContentStore(path.join(tmpDir, 'content')),
    vectorStore: new MemoryVectorStore(),
    embeddingProvider: new BedrockEmbeddingProvider({ region: 'us-east-1', dimensions: 1024 }),
    llmProvider: new BedrockLLMProvider({ modelId: 'us.anthropic.claude-haiku-4-5-20251001-v1:0' }),
    retrieval: { topK: 3, scoreThreshold: 0.3 },
    auditSink: new JSONLAuditSink(auditPath),
  });

  console.log('=== Ingesting documents ===');
  const docs = [
    {
      id: 'weaveai-overview',
      text: 'WeaveAI is a retrieval-augmented generation platform. It combines a content store, a vector store, and pluggable embedding and LLM providers into a single pipeline. Citation integrity is enforced in code, not left to the model.',
      source: 'weaveai-overview.md',
    },
    {
      id: 'bedrock-notes',
      text: 'Amazon Bedrock provides managed access to foundation models including the Titan embedding family and Anthropic Claude models. Requests are authenticated via AWS SigV4 and billed per token.',
      source: 'bedrock-notes.md',
    },
    {
      id: 'coffee-trivia',
      text: 'Coffee beans are technically the seeds of a fruit called a coffee cherry. Ethiopia is widely considered the birthplace of coffee cultivation.',
      source: 'coffee-trivia.md',
    },
  ];

  for (const doc of docs) {
    const result = await pipeline.ingestText(doc.text, doc.id, {
      source_type: 'file',
      source: doc.source,
      url: doc.source,
      page_or_ts: '',
    });
    console.log(`  ${doc.id}: chunksStored=${result.chunksStored} chunksSkipped=${result.chunksSkipped}`);
  }

  const questions = [
    'What does WeaveAI enforce in code rather than leaving to the model?',
    'How are Bedrock requests authenticated and billed?',
    'What is the capital of Mongolia?', // expect refusal — no relevant chunk
  ];

  for (const question of questions) {
    console.log(`\n=== Query: "${question}" ===`);
    const result = await pipeline.query(question);
    console.log('refused:', result.refused);
    if (result.refused) {
      console.log('refusalReason:', result.refusalReason);
    } else {
      console.log('answer:', result.answer);
      console.log('flags:', result.flags);
      console.log(
        'sources:',
        result.sources.map((s) => ({ source: s.metadata.source, score: s.score.toFixed(4) }))
      );
    }
  }

  console.log('\n=== Audit log (evals/... equivalent, written by JSONLAuditSink) ===');
  const auditRaw = await fs.readFile(auditPath, 'utf-8');
  for (const line of auditRaw.trim().split('\n')) {
    const record = JSON.parse(line);
    console.log(
      `[${record.ts}] req=${record.requestId.slice(0, 8)} refused=${record.refused} flags=${JSON.stringify(record.flags)} latencyMs=${record.latencyMs} query="${record.query}"`
    );
  }

  console.log(`\n(scratch dir, safe to delete: ${tmpDir})`);
}

main().catch((error) => {
  console.error('Live smoke test failed:', error);
  process.exit(1);
});
