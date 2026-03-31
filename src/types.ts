/** A single normalized search result returned to the caller */
export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  engine: string;
  published_date?: string;
}

/** Shape of a single result item in a SearXNG JSON API response */
export interface SearXNGResult {
  title: string;
  url: string;
  content?: string;
  engines?: string[];
  engine?: string;
  publishedDate?: string;
}

/** Top-level SearXNG JSON API response */
export interface SearXNGResponse {
  results: SearXNGResult[];
  query: string;
  number_of_results?: number;
}

/** Result returned by the fetch_page tool */
export interface FetchPageResult {
  url: string;
  title: string;
  content: string;
  content_length: number;
  truncated: boolean;
}

/** Structured log record emitted as a JSON line to stdout */
export interface LogEntry {
  timestamp: string;
  tool: string;
  input: Record<string, unknown>;
  response_time_ms: number;
  status: 'success' | 'error';
  error?: string;
}
