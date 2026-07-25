/**
 * One-time interactive OAuth consent helper for GoogleDocsLoader. Reads
 * credentials.json (OAuth Desktop client, gitignored), starts a local
 * loopback HTTP server, opens/prints the consent URL, captures the
 * authorization code from the redirect, exchanges it for tokens, and
 * writes token.json (gitignored) — which GoogleDocsLoader then reads on
 * every subsequent run.
 *
 * Run with: npx tsx examples/setup-google-oauth.ts
 */
import { promises as fs } from 'fs';
import * as http from 'http';
import { google } from 'googleapis';

const SCOPES = ['https://www.googleapis.com/auth/documents.readonly'];
const CREDENTIALS_PATH = './credentials.json';
const TOKEN_PATH = './token.json';
const PORT = 51873;

async function main() {
  const credentialsRaw = await fs.readFile(CREDENTIALS_PATH, 'utf-8');
  const credentials = JSON.parse(credentialsRaw) as {
    installed?: { client_id: string; client_secret: string };
  };
  const { client_id, client_secret } = credentials.installed!;

  const redirectUri = `http://localhost:${PORT}`;
  const client = new google.auth.OAuth2(client_id, client_secret, redirectUri);

  const authUrl = client.generateAuthUrl({ access_type: 'offline', scope: SCOPES, prompt: 'consent' });

  const code = await new Promise<string>((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '', redirectUri);
      const code = url.searchParams.get('code');
      const error = url.searchParams.get('error');

      if (error) {
        res.end(`Authorization failed: ${error}. You can close this tab.`);
        server.close();
        reject(new Error(error));
        return;
      }
      if (code) {
        res.end('Authorization received. You can close this tab and return to the terminal.');
        server.close();
        resolve(code);
      }
    });

    server.listen(PORT, () => {
      console.log('Open this URL in your browser and authorize access:\n');
      console.log(authUrl);
      console.log(`\nWaiting for the redirect on ${redirectUri} ...`);
    });
  });

  const { tokens } = await client.getToken(code);
  await fs.writeFile(TOKEN_PATH, JSON.stringify(tokens, null, 2), 'utf-8');
  console.log(`\nSaved token to ${TOKEN_PATH}`);
}

main().catch((error) => {
  console.error('OAuth setup failed:', error);
  process.exit(1);
});
