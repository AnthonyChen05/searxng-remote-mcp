import axios from 'axios';
import type { AxiosInstance } from 'axios';
import { config } from '../config.js';
import { MAX_REDIRECTS } from '../constants.js';

/**
 * Axios instance pre-configured for fetching arbitrary web pages.
 * - Browser-like User-Agent and Accept headers
 * - Configurable timeout and max content size from environment
 * - Follows up to MAX_REDIRECTS hops
 * - Does NOT throw on 4xx/5xx — callers inspect status themselves
 */
export const httpClient: AxiosInstance = axios.create({
  timeout: config.fetchTimeout,
  maxRedirects: MAX_REDIRECTS,
  headers: {
    'User-Agent': config.userAgent,
    Accept:
      'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    'Accept-Encoding': 'gzip, deflate, br',
  },
  maxContentLength: config.fetchMaxSize,
  maxBodyLength: config.fetchMaxSize,
  // Return the response regardless of status so we can surface HTTP errors
  // as structured tool errors rather than thrown exceptions.
  validateStatus: (status) => status < 600,
});

/**
 * Axios instance pre-configured for the SearXNG JSON API.
 * - Requests JSON responses
 * - Shares the same timeout as the page fetcher
 */
export const searxngClient: AxiosInstance = axios.create({
  baseURL: config.searxngBaseUrl,
  timeout: config.fetchTimeout,
  headers: {
    Accept: 'application/json',
  },
});
