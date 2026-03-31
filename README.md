# searxng-mcp-server

An MCP (Model Context Protocol) server that exposes two tools to Claude:

- **`search`** — proxies search queries through a self-hosted [SearXNG](https://searxng.github.io/searxng/) instance and returns structured results.
- **`fetch_page`** — fetches full webpage content server-side using a browser-like User-Agent, extracting clean article text via `@mozilla/readability`. Bypasses `robots.txt` restrictions.

---

## Architecture

```
Claude ──► MCP Server (this project) ──► SearXNG JSON API  (search)
                                      ──► Direct HTTP GET   (fetch_page)
```

- **Language**: TypeScript / Node.js 22
- **Transport**: Streamable HTTP (stateless JSON — no SSE streaming)
- **MCP endpoint**: `POST /mcp`
- **Health endpoint**: `GET /health`

---

## Prerequisites

- Docker + Docker Compose
- A running SearXNG instance (ideally on the same Docker network)
- SearXNG must have JSON format enabled in its `settings.yml`:
  ```yaml
  search:
    formats:
      - html
      - json
  ```

---

## Quick Start

### 1. Clone and configure

```bash
cp .env.example .env
# Edit .env — set SEARXNG_BASE_URL to your SearXNG container hostname/URL
```

### 2. Build and run

```bash
docker compose up -d --build
```

### 3. Verify

```bash
curl http://localhost:3100/health
# {"status":"ok","searxng_reachable":true}
```

---

## Connecting to Claude.ai

Add the server under **Settings → MCP Servers** in Claude.ai:

```
https://your-domain.com:3100/mcp
```

Replace `your-domain.com` with your VPS hostname or IP. If the server sits behind a reverse proxy (e.g. Nginx/Traefik) on port 443, use your configured domain without the port.

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `SEARXNG_BASE_URL` | `http://searxng:8080` | SearXNG instance URL |
| `PORT` | `3100` | Port the MCP server listens on |
| `FETCH_TIMEOUT` | `15000` | Outbound HTTP timeout in ms |
| `FETCH_MAX_SIZE` | `5242880` | Max response body size in bytes (5 MB) |
| `USER_AGENT` | `Mozilla/5.0 (compatible; ScarletMCP/1.0)` | User-Agent for page fetches |
| `RATE_LIMIT_PER_MINUTE` | `60` | Max requests per minute per IP |

---

## Tools

### `search`

Search the web through SearXNG and get structured results.

| Parameter | Type | Required | Default | Description |
|---|---|---|---|---|
| `query` | string | ✅ | — | Search query |
| `categories` | string[] | | `["general"]` | SearXNG categories |
| `language` | string | | `"en"` | Language code |
| `time_range` | string | | none | `day`, `week`, `month`, or `year` |
| `max_results` | number | | `10` | 1–30 |

**Returns**: JSON array of `{ title, url, snippet, engine, published_date? }`.

---

### `fetch_page`

Fetch and extract the full content of any URL.

| Parameter | Type | Required | Default | Description |
|---|---|---|---|---|
| `url` | string | ✅ | — | Full URL including protocol |
| `extract_text` | boolean | | `true` | Strip HTML; return clean text |
| `max_length` | number | | `50000` | Max characters to return |

**Returns**: JSON object `{ url, title, content, content_length, truncated }`.

---

## Logging

All tool calls emit a structured JSON line to **stdout**:

```json
{"timestamp":"2026-03-31T10:00:00.000Z","tool":"search","input":{"query":"hello world"},"response_time_ms":120,"status":"success"}
```

Server lifecycle events (startup, shutdown) go to **stderr**.

---

## Development

```bash
npm install
npm run dev   # tsx watch — auto-reloads on changes
```

Build for production:

```bash
npm run build   # outputs to dist/
npm start
```

---

## Docker Network

The `docker-compose.yml` attaches to an **external** network called `proxy`. Adjust the network name to match wherever your SearXNG container lives:

```yaml
networks:
  proxy:
    external: true
```

If you need to create the network first:

```bash
docker network create proxy
```
