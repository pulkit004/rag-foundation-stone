/**
 * Live verification of GoogleDocsLoader against a real Google Doc.
 * Requires credentials.json + token.json (see setup-google-oauth.ts).
 *
 * Run with: npx tsx examples/live-google-docs-test.ts <documentId>
 */
import { GoogleDocsLoader } from '../src';

async function main() {
  const documentId = process.argv[2];
  if (!documentId) throw new Error('Usage: tsx examples/live-google-docs-test.ts <documentId>');

  const loader = new GoogleDocsLoader({ documentIds: [documentId] });

  let count = 0;
  for await (const doc of loader.load()) {
    count++;
    console.log(`\n=== Document ${count}: ${doc.id} ===`);
    console.log('metadata:', doc.metadata);
    console.log('content:', doc.content);
    console.log('content length:', doc.content.length);
  }

  console.log(`\nTotal documents loaded: ${count}`);
}

main().catch((error) => {
  console.error('Live Google Docs test failed:', error);
  process.exit(1);
});
