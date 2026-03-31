#!/usr/bin/env node
/**
 * SearXNG MCP Server
 *
 * Exposes two MCP tools to Claude:
 *   - search      — Proxies search queries through a self-hosted SearXNG instance
 *   - fetch_page  — Fetches and extracts full webpage content server-side
 *
 * Transport : Streamable HTTP (stateless JSON responses — no SSE streaming)
 * MCP URL   : POST /mcp
 * Health URL: GET  /health
 */

import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import axios from 'axios';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';

import { config } from './config.js';
import { RateLimiter } from './utils/rate-limiter.js';
import { registerSearchTool } from './tools/search.js';
import { registerFetchPageTool } from './tools/fetch-page.js';

// ── MCP Server ────────────────────────────────────────────────────────────────

const server = new McpServer({
  name: 'searxng-mcp-server',
  version: '1.0.0',
});

registerSearchTool(server);
registerFetchPageTool(server);

// ── Express App ───────────────────────────────────────────────────────────────

const app = express();

// Parse JSON request bodies (required for MCP requests)
app.use(express.json());

// Allow all origins — Claude.ai must be able to reach this server
app.use(cors());

// ── Rate Limiting ─────────────────────────────────────────────────────────────

const rateLimiter = new RateLimiter(config.rateLimitPerMinute);
const cleanupTimer = rateLimiter.startCleanup();

app.use((_req: Request, res: Response, next: NextFunction) => {
  // Use forwarded IP when behind a reverse proxy, fall back to socket address
  const ip =
    (typeof _req.headers['x-forwarded-for'] === 'string'
      ? _req.headers['x-forwarded-for'].split(',')[0]?.trim()
      : undefined) ??
    _req.ip ??
    _req.socket.remoteAddress ??
    'unknown';

  if (!rateLimiter.isAllowed(ip)) {
    res.status(429).json({
      error: 'Rate limit exceeded. Try again later.',
      limit: config.rateLimitPerMinute,
      window: '60s',
    });
    return;
  }
  next();
});

// ── Health Endpoint ───────────────────────────────────────────────────────────

app.get('/health', async (_req: Request, res: Response) => {
  let searxngReachable = false;

  try {
    await axios.get(`${config.searxngBaseUrl}/search`, {
      params: { q: 'ping', format: 'json' },
      timeout: 3_000,
    });
    searxngReachable = true;
  } catch {
    // SearXNG is not reachable — the MCP server itself is still healthy,
    // so we return 200 but report searxng_reachable: false.
  }

  res.json({ status: 'ok', searxng_reachable: searxngReachable });
});

// ── MCP Endpoint ──────────────────────────────────────────────────────────────
//
// A new StreamableHTTPServerTransport is created per request.
// This is the recommended stateless pattern — it avoids session ID collisions
// and is horizontally scalable.

app.post('/mcp', async (req: Request, res: Response) => {
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless — no session IDs
    enableJsonResponse: true,      // return synchronous JSON, not SSE
  });

  // Ensure transport resources are cleaned up when the connection closes
  res.on('close', () => {
    transport.close();
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error: unknown) {
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal server error' });
    }
    process.stderr.write(
      `MCP request error: ${error instanceof Error ? error.message : String(error)}\n`,
    );
  }
});

// ── Server Startup ────────────────────────────────────────────────────────────

const httpServer = app.listen(config.port, () => {
  // Startup log goes to stderr so it doesn't pollute the structured JSON stdout stream
  process.stderr.write(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      event: 'server_started',
      port: config.port,
      mcp_endpoint: `http://0.0.0.0:${config.port}/mcp`,
      health_endpoint: `http://0.0.0.0:${config.port}/health`,
      searxng_base_url: config.searxngBaseUrl,
    }) + '\n',
  );
});

// ── Graceful Shutdown ─────────────────────────────────────────────────────────

function shutdown(signal: string): void {
  process.stderr.write(`Received ${signal}. Shutting down gracefully…\n`);

  clearInterval(cleanupTimer);

  httpServer.close(() => {
    process.stderr.write('HTTP server closed.\n');
    process.exit(0);
  });

  // Force exit after 10 s in case the server hangs
  setTimeout(() => {
    process.stderr.write('Graceful shutdown timed out — forcing exit.\n');
    process.exit(1);
  }, 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
