import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import axios from 'axios';
import { searxngClient } from '../utils/http-client.js';
import { log, startTimer } from '../utils/logger.js';
import { config } from '../config.js';
import { MAX_SEARCH_RESULTS } from '../constants.js';
import type { SearchResult, SearXNGResponse, SearXNGResult } from '../types.js';

// ── Input Schema ─────────────────────────────────────────────────────────────

const SearchInputSchema = z
  .object({
    query: z
      .string()
      .min(1, 'Query cannot be empty')
      .max(500, 'Query must not exceed 500 characters')
      .describe('Search query string'),

    categories: z
      .array(z.string())
      .default(['general'])
      .describe(
        'SearXNG categories to search (e.g. ["general", "news", "images", "science"]). Default: ["general"]',
      ),

    language: z
      .string()
      .default('en')
      .describe('Language code (e.g. "en", "zh-TW"). Default: "en"'),

    time_range: z
      .enum(['day', 'week', 'month', 'year'])
      .optional()
      .describe(
        'Time filter — "day", "week", "month", or "year". Omit for all-time results.',
      ),

    max_results: z
      .number()
      .int()
      .min(1)
      .max(MAX_SEARCH_RESULTS)
      .default(10)
      .describe(
        `Maximum number of results to return (1–${MAX_SEARCH_RESULTS}). Default: 10`,
      ),
  })
  .strict();

type SearchInput = z.infer<typeof SearchInputSchema>;

// ── Helpers ──────────────────────────────────────────────────────────────────

function mapResult(r: SearXNGResult): SearchResult {
  const engines = r.engines ?? (r.engine ? [r.engine] : []);
  return {
    title: r.title ?? '',
    url: r.url ?? '',
    snippet: r.content ?? '',
    engine: engines.join(', '),
    ...(r.publishedDate != null ? { published_date: r.publishedDate } : {}),
  };
}

function deduplicateByUrl(results: SearchResult[]): SearchResult[] {
  const seen = new Set<string>();
  return results.filter((r) => {
    if (seen.has(r.url)) return false;
    seen.add(r.url);
    return true;
  });
}

function buildSearchError(
  error: unknown,
  baseUrl: string,
  query: string,
): string {
  if (axios.isAxiosError(error)) {
    if (error.response == null) {
      return (
        `SearXNG instance unreachable at ${baseUrl}. ` +
        'Check that the service is running and SEARXNG_BASE_URL is correct.'
      );
    }
    return `SearXNG returned HTTP ${error.response.status} for query "${query}".`;
  }
  return `Search failed: ${error instanceof Error ? error.message : String(error)}`;
}

// ── Tool Registration ─────────────────────────────────────────────────────────

export function registerSearchTool(server: McpServer): void {
  server.registerTool(
    'search',
    {
      title: 'Web Search via SearXNG',
      description: `Search the web using a self-hosted SearXNG meta-search instance.
Returns structured results: titles, URLs, snippets, source engine(s), and publication dates for news.

Use this tool when you need to:
- Find current or up-to-date information on any topic
- Search specific content types by setting categories (news, images, science, etc.)
- Control which search engine pool SearXNG aggregates from

Args:
  - query       (string, required):  Search query string
  - categories  (string[], optional): SearXNG categories e.g. ["general","news","images"]. Default: ["general"]
  - language    (string, optional):  Language code e.g. "en", "zh-TW". Default: "en"
  - time_range  (string, optional):  Time filter — "day", "week", "month", or "year". Omit for all-time.
  - max_results (number, optional):  Max results to return, 1–30. Default: 10

Returns JSON array:
[
  {
    "title":          string,   // Page title
    "url":            string,   // Source URL
    "snippet":        string,   // Text excerpt/description
    "engine":         string,   // Search engine(s) that surfaced this result
    "published_date": string    // ISO date string — present on news results only
  }
]

Error cases:
  - "SearXNG instance unreachable at {URL}…" — service not running or misconfigured
  - "No results found for query: {query}…"   — no matches; try broader terms`,

      inputSchema: SearchInputSchema,

      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },

    async (params: SearchInput) => {
      const elapsed = startTimer();

      try {
        const queryParams: Record<string, string> = {
          q: params.query,
          format: 'json',
          categories: params.categories.join(','),
          language: params.language,
        };

        if (params.time_range != null) {
          queryParams['time_range'] = params.time_range;
        }

        const response = await searxngClient.get<SearXNGResponse>('/search', {
          params: queryParams,
        });

        const raw: SearXNGResult[] = response.data?.results ?? [];
        const mapped = raw.map(mapResult);
        const deduped = deduplicateByUrl(mapped);
        const results = deduped.slice(0, params.max_results);

        log({
          tool: 'search',
          input: { query: params.query, categories: params.categories },
          response_time_ms: elapsed(),
          status: 'success',
        });

        if (results.length === 0) {
          return {
            content: [
              {
                type: 'text',
                text:
                  `No results found for query: "${params.query}". ` +
                  'Try broadening search terms or changing categories.',
              },
            ],
          };
        }

        const structured = {
          results,
          total: results.length,
          query: params.query,
        };

        return {
          content: [{ type: 'text', text: JSON.stringify(results, null, 2) }],
          structuredContent: structured as unknown as Record<string, unknown>,
        };
      } catch (error: unknown) {
        const ms = elapsed();
        const message = buildSearchError(
          error,
          config.searxngBaseUrl,
          params.query,
        );

        log({
          tool: 'search',
          input: { query: params.query },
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
