/**
 * Live verification of ConfluenceLoader against a real Confluence Cloud
 * space. Requires CONFLUENCE_EMAIL, CONFLUENCE_API_TOKEN, CONFLUENCE_BASE_URL
 * in .env (gitignored, not committed).
 *
 * Run with: npx tsx examples/live-confluence-test.ts
 */
import { promises as fs } from 'fs';
import * as path from 'path';
import { ConfluenceLoader } from '../src';

async function loadDotEnv() {
  const raw = await fs.readFile(path.join(__dirname, '../.env'), 'utf-8');
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (!(key in process.env)) process.env[key] = value;
  }
}

async function main() {
  await loadDotEnv();

  const baseUrl = process.env.CONFLUENCE_BASE_URL;
  if (!baseUrl) throw new Error('CONFLUENCE_BASE_URL not set in .env');

  const loader = new ConfluenceLoader({
    baseUrl,
    spaceKey: '~7120205e384ebe52c241e8887d9d69e187268e',
  });

  let count = 0;
  for await (const doc of loader.load()) {
    count++;
    console.log(`\n=== Document ${count}: ${doc.id} ===`);
    console.log('metadata:', doc.metadata);
    console.log('content preview:', doc.content.slice(0, 300).replace(/\n+/g, ' '));
    console.log('content length:', doc.content.length);
  }

  console.log(`\nTotal documents loaded: ${count}`);
}

main().catch((error) => {
  console.error('Live Confluence test failed:', error);
  process.exit(1);
});
