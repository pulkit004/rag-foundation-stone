import { promises as fs } from 'fs';
import type { GoogleDoc, GoogleDocStructuralElement, OAuth2Client } from 'googleapis';
import { DocumentLoader, RawDocument } from './document-loader';

export interface GoogleDocsLoaderConfig {
  documentIds: string[];
  credentialsPath?: string;
  tokenPath?: string;
}

const DEFAULT_SCOPES = ['https://www.googleapis.com/auth/documents.readonly'];

export class GoogleDocsLoader implements DocumentLoader {
  private readonly documentIds: string[];
  private readonly credentialsPath: string;
  private readonly tokenPath: string;

  constructor(config: GoogleDocsLoaderConfig) {
    this.documentIds = config.documentIds;
    this.credentialsPath = config.credentialsPath ?? './credentials.json';
    this.tokenPath = config.tokenPath ?? './token.json';
  }

  async *load(): AsyncGenerator<RawDocument> {
    const { google } = await this.loadGoogleapis();
    const auth = await this.getAuthClient();
    const docs = google.docs({ version: 'v1', auth });

    for (const documentId of this.documentIds) {
      const { data } = await docs.documents.get({ documentId });
      const content = this.extractText(data).trim();
      if (content.length === 0) continue;

      yield {
        id: documentId,
        content,
        metadata: {
          source_type: 'google_docs',
          source: data.title ?? documentId,
          url: `https://docs.google.com/document/d/${documentId}`,
          page_or_ts: '',
        },
      };
    }
  }

  private extractText(doc: GoogleDoc): string {
    const elements = doc.body?.content ?? [];
    return elements.map((element) => this.extractElementText(element)).join('');
  }

  private extractElementText(element: GoogleDocStructuralElement): string {
    if (element.paragraph) {
      return element.paragraph.elements.map((e) => e.textRun?.content ?? '').join('');
    }
    if (element.table) {
      return element.table.tableRows
        .map((row) =>
          row.tableCells
            .map((cell) => cell.content.map((c) => this.extractElementText(c)).join(''))
            .join('\t')
        )
        .join('\n');
    }
    return '';
  }

  private async loadGoogleapis() {
    try {
      return await import('googleapis');
    } catch {
      throw new Error(
        'GoogleDocsLoader requires the optional "googleapis" package. Install it with `npm install googleapis`.'
      );
    }
  }

  private async getAuthClient(): Promise<OAuth2Client> {
    const { google } = await this.loadGoogleapis();
    const credentialsRaw = await fs.readFile(this.credentialsPath, 'utf-8');
    const credentials = JSON.parse(credentialsRaw) as {
      installed?: { client_id: string; client_secret: string; redirect_uris?: string[] };
      web?: { client_id: string; client_secret: string; redirect_uris?: string[] };
    };
    const { client_id, client_secret, redirect_uris } = credentials.installed ?? credentials.web ?? {
      client_id: '',
      client_secret: '',
    };
    const client = new google.auth.OAuth2(client_id, client_secret, redirect_uris?.[0]);

    const tokenRaw = await fs.readFile(this.tokenPath, 'utf-8').catch(() => null);
    if (!tokenRaw) {
      const authUrl = client.generateAuthUrl({ access_type: 'offline', scope: DEFAULT_SCOPES });
      throw new Error(
        `GoogleDocsLoader requires a one-time interactive OAuth consent (must be run interactively, ` +
          `not from a headless process). Visit this URL, authorize access, then save the resulting ` +
          `token to ${this.tokenPath}:\n${authUrl}`
      );
    }

    client.setCredentials(JSON.parse(tokenRaw));
    return client;
  }
}
