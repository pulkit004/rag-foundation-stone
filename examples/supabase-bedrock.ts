import {
  RAGPipeline,
  SupabaseContentStore,
  SupabaseVectorStore,
  BedrockEmbeddingProvider,
  BedrockLLMProvider,
  RecursiveTokenSplitter,
  CharacterTokenizer,
} from '../src';

async function main() {
  // Initialize Supabase client (from @supabase/supabase-js)
  // const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_KEY!);

  // For this example, we use placeholder types
  const supabase = {} as any;

  const pipeline = new RAGPipeline({
    contentStore: new SupabaseContentStore(supabase),
    vectorStore: new SupabaseVectorStore(supabase),
    embeddingProvider: new BedrockEmbeddingProvider({
      region: 'us-east-1',
      dimensions: 1536,
    }),
    llmProvider: new BedrockLLMProvider({
      modelId: process.env.BEDROCK_MODEL_ARN!,
    }),
    textSplitter: new RecursiveTokenSplitter({
      maxTokens: 500,
      overlapTokens: 50,
      tokenizer: new CharacterTokenizer(),
    }),
    retrieval: { topK: 5, scoreThreshold: 0.7 },
  });

  // Ingest text
  const ingestResult = await pipeline.ingestText(
    'User feedback: The checkout flow is confusing. Multiple users report dropdown issues.',
    'feedback-123',
    { type: 'feedback', orgId: 'org-abc' }
  );
  console.log('Ingested:', ingestResult);

  // Query
  const answer = await pipeline.query('What are users saying about checkout?');
  console.log('Answer:', answer.answer);
  console.log('Sources:', answer.sources.length);
}

main().catch(console.error);
