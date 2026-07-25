import { DocumentLoader, RawDocument } from './document-loader';
import { requireEnv } from '../utils/require-env';

export interface ConfluenceLoaderConfig {
  baseUrl: string;
  cloud?: boolean;
  spaceKey?: string;
  pageIds?: string[];
  pageSize?: number;
}

interface ConfluencePage {
  id: string;
  title: string;
  body?: { storage?: { value: string } };
  _links: { webui: string; base?: string };
}

interface ConfluenceSearchResponse {
  results: ConfluencePage[];
  size: number;
  limit: number;
  start: number;
  _links: { next?: string; base: string };
}

export class ConfluenceLoader implements DocumentLoader {
  private readonly baseUrl: string;
  private readonly cloud: boolean;
  private readonly spaceKey?: string;
  private readonly pageIds?: string[];
  private readonly pageSize: number;

  constructor(config: ConfluenceLoaderConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, '');
    this.cloud = config.cloud ?? true;
    this.spaceKey = config.spaceKey;
    this.pageIds = config.pageIds;
    this.pageSize = config.pageSize ?? 25;
  }

  async *load(): AsyncGenerator<RawDocument> {
    const headers = this.buildAuthHeaders();

    if (this.pageIds && this.pageIds.length > 0) {
      for (const pageId of this.pageIds) {
        const page = await this.fetchJson<ConfluencePage>(
          `${this.baseUrl}/wiki/rest/api/content/${pageId}?expand=body.storage`,
          headers
        );
        const doc = await this.toRawDocument(page, this.baseUrl);
        if (doc) yield doc;
      }
      return;
    }

    let url =
      `${this.baseUrl}/wiki/rest/api/content?expand=body.storage&limit=${this.pageSize}` +
      (this.spaceKey ? `&spaceKey=${encodeURIComponent(this.spaceKey)}` : '');

    while (url) {
      const response = await this.fetchJson<ConfluenceSearchResponse>(url, headers);
      for (const page of response.results) {
        const doc = await this.toRawDocument(page, response._links.base ?? this.baseUrl);
        if (doc) yield doc;
      }

      url = response._links.next ? `${response._links.base ?? this.baseUrl}${response._links.next}` : '';
    }
  }

  private async toRawDocument(page: ConfluencePage, linkBase: string): Promise<RawDocument | null> {
    const html = page.body?.storage?.value ?? '';
    const content = (await this.htmlToText(html)).trim();
    if (content.length === 0) return null;

    return {
      id: page.id,
      content,
      metadata: {
        source_type: 'confluence',
        source: page.title,
        url: `${linkBase}${page._links.webui}`,
        page_or_ts: page.id,
      },
    };
  }

  private async htmlToText(html: string): Promise<string> {
    try {
      const { convert } = await import('html-to-text');
      return convert(html, { wordwrap: false });
    } catch {
      throw new Error(
        'ConfluenceLoader requires the optional "html-to-text" package. Install it with `npm install html-to-text`.'
      );
    }
  }

  private buildAuthHeaders(): Record<string, string> {
    const token = requireEnv('CONFLUENCE_API_TOKEN');

    if (this.cloud) {
      const email = requireEnv('CONFLUENCE_EMAIL');
      const credentials = Buffer.from(`${email}:${token}`).toString('base64');
      return { Authorization: `Basic ${credentials}`, Accept: 'application/json' };
    }

    return { Authorization: `Bearer ${token}`, Accept: 'application/json' };
  }

  private async fetchJson<T>(url: string, headers: Record<string, string>): Promise<T> {
    const response = await fetch(url, { headers });
    if (!response.ok) {
      throw new Error(`Confluence request failed (${response.status} ${response.statusText}): ${url}`);
    }
    return (await response.json()) as T;
  }
}
