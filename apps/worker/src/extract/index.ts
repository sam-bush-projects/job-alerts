import { jobFeedPlatform, type JobPlatform, type Posting } from '@job-alerts/shared';
import { load } from 'cheerio';
import { extractCss } from './css-selectors.ts';
import { extractJsonFeed } from './json-feed.ts';
import { findRule, rules, type SelectorRule } from './rules.ts';
import { extractSchemaOrg } from './schema-org.ts';

// Pure, synchronous posting extraction (docs/specs/posting-extraction.md). Never makes a request.

export interface Page {
  body: string;
  url: string;
  contentType: string;
  /** The address asked for, before any redirect. Default: `url`. */
  requestedUrl?: string;
}

export type ExtractResult =
  | { ok: true; strategy: 'json-feed' | 'schema-org' | 'css-selectors'; postings: Posting[] }
  | {
      ok: false;
      reason: 'unsupported-page' | 'layout-changed' | 'extraction-error';
      message: string;
    };

/** Why extraction gave no postings. */
export type ExtractFailureReason = Extract<ExtractResult, { ok: false }>['reason'];

/** Reads a platform feed, else tries schema.org JSON-LD, then the host's CSS rule. Returns ok: false instead of throwing. */
export function extract(page: Page): ExtractResult {
  return extractWithRules(page, rules);
}

/** `extract` with an explicit rule list. Internal: exported so tests can supply their own rules. */
export function extractWithRules(page: Page, ruleList: readonly SelectorRule[]): ExtractResult {
  try {
    return run(page, ruleList);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { ok: false, reason: 'extraction-error', message: `extraction failed: ${detail}` };
  }
}

function run(page: Page, ruleList: readonly SelectorRule[]): ExtractResult {
  const requestedUrl = page.requestedUrl ?? page.url;
  const platform = jobFeedPlatform(requestedUrl);
  if (platform) return runFeed(page, requestedUrl, platform);

  if (!isHtml(page.contentType)) {
    return {
      ok: false,
      reason: 'unsupported-page',
      message: `content type "${page.contentType}" is not HTML`,
    };
  }

  const $ = load(page.body);
  // Look the rule up once: its dropParams apply to both strategies' keys (Decision 3).
  const hostname = new URL(page.url).hostname;
  const rule = findRule(hostname, ruleList);

  const schemaOrg = extractSchemaOrg($, page.url, rule?.dropParams);
  if (schemaOrg.length > 0) return { ok: true, strategy: 'schema-org', postings: schemaOrg };

  if (!rule) {
    return {
      ok: false,
      reason: 'unsupported-page',
      message: `no schema.org JobPosting and no CSS rule for ${hostname}`,
    };
  }

  const css = extractCss($, page.url, rule);
  return css.ok
    ? { ok: true, strategy: 'css-selectors', postings: css.postings }
    : { ok: false, reason: 'layout-changed', message: css.message };
}

/** A platform feed fails only as `layout-changed`, a redirect to another address included. */
function runFeed(page: Page, requestedUrl: string, platform: JobPlatform): ExtractResult {
  const feed =
    page.url === requestedUrl
      ? extractJsonFeed(page.body, requestedUrl, platform)
      : { ok: false as const, message: `the feed redirected to ${page.url}` };
  return feed.ok
    ? { ok: true, strategy: 'json-feed', postings: feed.postings }
    : { ok: false, reason: 'layout-changed', message: feed.message };
}

function isHtml(contentType: string): boolean {
  const mediaType = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  return mediaType === 'text/html' || mediaType === 'application/xhtml+xml';
}
