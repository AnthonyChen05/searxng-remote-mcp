/**
 * Configuration loaded from environment variables.
 * All values have sensible defaults matching the spec.
 */

interface Config {
  searxngBaseUrl: string;
  port: number;
  fetchTimeout: number;
  fetchMaxSize: number;
  userAgent: string;
  rateLimitPerMinute: number;
}

function loadConfig(): Config {
  return {
    searxngBaseUrl: process.env['SEARXNG_BASE_URL'] ?? 'http://searxng:8080',
    port: parseInt(process.env['PORT'] ?? '3100', 10),
    fetchTimeout: parseInt(process.env['FETCH_TIMEOUT'] ?? '15000', 10),
    fetchMaxSize: parseInt(process.env['FETCH_MAX_SIZE'] ?? '5242880', 10),
    userAgent:
      process.env['USER_AGENT'] ?? 'Mozilla/5.0 (compatible; ScarletMCP/1.0)',
    rateLimitPerMinute: parseInt(
      process.env['RATE_LIMIT_PER_MINUTE'] ?? '60',
      10,
    ),
  };
}

export const config: Config = loadConfig();
