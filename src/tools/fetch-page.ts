import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import axios from 'axios';
import { httpClient } from '../utils/http-client.js';
import { extractTextFromHtml } from '../utils/html-extractor.js';
import { log, startTimer } from '../utils/logger.js';
import { config } from '../config.js';
import { DEFAULT_MAX_FETCH_LENGTH } from '../constants.js';
import type { FetchPageResult } from '../types.js';

// ── Input Schema ─────────────────────────────────────────────────────────────

const FetchPageInputSchema = z
  .object({
    url: z
      .string()
      .url('Invalid URL format. Must include protocol (https://...)')
      .describe(
        'Full URL to fetch (must include protocol, e.g. https://example.com)',
      ),

    extract_text: z
      .boolean()
      .default(true)
      .describe(
        'If true, strip HTML and return clean article text using @mozilla/readability. ' +
          'If false, return raw HTML. Default: true',
      ),

    max_length: z
      .number()
      .int()
      .min(1)
      .max(500_000)
      .default(DEFAULT_MAX_FETCH_LENGTH)
      .describe(
        `Maximum characters to return. Content is truncated if longer. Default: ${DEFAULT_MAX_FETCH_LENGTH}`,
      ),
  })
  .strict();

type FetchPageInput = z.infer<typeof FetchPageInputSchema>;

// ── Helpers ──────────────────────────────────────────────────────────────────

const HTTP_STATUS_MESSAGES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized — authentication required',
  403: 'Forbidden — site rejected the request',
  404: 'Not Found — the page does not exist at this URL',
  429: 'Too Many Requests — rate limited by the target site',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
};

function httpStatusMessage(status: number): string {
  return HTTP_STATUS_MESSAGES[status] ?? `HTTP Error ${status}`;
}

/** Extract the final URL after redirects from the axios response object */
function finalUrl(
  req: unknown,
  originalUrl: string,
): string {
  if (
    req != null &&
    typeof req === 'object' &&
    'res' in req &&
    req.res != null &&
    typeof req.res === 'object' &&
    'responseUrl' in req.res &&
    typeof (req.res as Record<string, unknown>)['responseUrl'] === 'string'
  ) {
    return (req.res as Record<string, unknown>)['responseUrl'] as string;
  }
  return originalUrl;
}

function buildFetchError(
  error: unknown,
  url: string,
  timeoutMs: number,
): string {
  if (axios.isAxiosError(error)) {
    const code = error.code ?? '';
    const msg = error.message ?? '';

    if (code === 'ECONNABORTED' || msg.includes('timeout')) {
      return `Request timed out after ${timeoutMs}ms fetching ${url}.`;
    }
    if (
      code === 'ERR_FR_MAX_BODY_LENGTH_EXCEEDED' ||
      msg.includes('maxContentLength')
    ) {
      return `Response body exceeded the maximum allowed size (FETCH_MAX_SIZE) while fetching ${url}.`;
    }
    if (error.response == null) {
      return `Could not connect to ${url}: ${msg}`;
    }
    return (
      `HTTP ${error.response.status} — ` +
      `${httpStatusMessage(error.response.status)} when fetching ${url}`
    );
  }
  return `Failed to fetch ${url}: ${error instanceof Error ? error.message : String(error)}`;
}

// ── Tool Registration ─────────────────────────────────────────────────────────

export function registerFetchPageTool(server: McpServer): void {
  server.registerTool(
    'fetch_page',
    {
      title: 'Fetch Web Page Content',
      description: `Fetch the full content of any publicly accessible webpage server-side.
Uses a browser-like User-Agent, follows redirects (up to 5 hops), and optionally extracts
clean article text via @mozilla/readability — bypassing robots.txt restrictions.

Use this tool when you need to:
- Read the full text of a URL found in search results
- Extract article content from news, documentation, or blog pages
- Retrieve raw HTML for further processing or scraping

Args:
  - url          (string, required):  Full URL including protocol (https://example.com)
  - extract_text (boolean, optional): Strip HTML and return clean text. Default: true
  - max_length   (number, optional):  Max characters to return (1–500 000). Default: ${DEFAULT_MAX_FETCH_LENGTH}

Returns JSON object:
{
  "url":            string,   // Final URL after any redirects
  "title":          string,   // Page title from the <title> tag
  "content":        string,   // Extracted text or raw HTML (depending on extract_text)
  "content_length": number,   // Character count of the returned content
  "truncated":      boolean   // true if content was cut off at max_length
}

Error cases:
  - "403 Forbidden — site rejected the request"
  - "Request timed out after ${config.fetchTimeout}ms fetching {url}"
  - "Invalid URL format. Must include protocol (https://...)"`,

      inputSchema: FetchPageInputSchema,

      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },

    async (params: FetchPageInput) => {
      const elapsed = startTimer();

      try {
        const response = await httpClient.get<string>(params.url, {
          responseType: 'text',
        });

        // Surface HTTP-level errors as structured tool errors
        if (response.status >= 400) {
          const msg = `HTTP ${response.status} — ${httpStatusMessage(response.status)}`;
          log({
            tool: 'fetch_page',
            input: { url: params.url },
            response_time_ms: elapsed(),
            status: 'error',
            error: msg,
          });
          return { isError: true, content: [{ type: 'text', text: msg }] };
        }

        const resolvedUrl = finalUrl(response.request, params.url);
        const html: string = response.data;

        let title = '';
        let content: string;

        if (params.extract_text) {
          const extracted = extractTextFromHtml(html, resolvedUrl);
          title = extracted.title;
          content = extracted.text;
        } else {
          const titleMatch = /<title[^>]*>([^<]*)<\/title>/i.exec(html);
          title = titleMatch?.[1]?.trim() ?? '';
          content = html;
        }

        const truncated = content.length > params.max_length;
        const finalContent = truncated
          ? content.slice(0, params.max_length)
          : content;

        const result: FetchPageResult = {
          url: resolvedUrl,
          title,
          content: finalContent,
          content_length: finalContent.length,
          truncated,
        };

        log({
          tool: 'fetch_page',
          input: { url: params.url },
          response_time_ms: elapsed(),
          status: 'success',
        });

        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          structuredContent: result as unknown as Record<string, unknown>,
        };
      } catch (error: unknown) {
        const ms = elapsed();
        const message = buildFetchError(error, params.url, config.fetchTimeout);

        log({
          tool: 'fetch_page',
          input: { url: params.url },
          response_time_ms: ms,
          status: 'error',
          error: message,
        });

        return {
          isError: true,
          content: [{ type: 'text', text: message }],
        };
      }
    },
  );
}
