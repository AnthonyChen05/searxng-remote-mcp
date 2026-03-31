import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';

export interface ExtractedContent {
  title: string;
  text: string;
}

/**
 * Extracts clean article text from a raw HTML string.
 *
 * Strategy:
 * 1. Parse the HTML with JSDOM (providing the source URL for relative-link
 *    resolution, which Readability can use).
 * 2. Attempt article extraction via @mozilla/readability.
 * 3. Fall back to a basic DOM cleanup (strip scripts/nav/footer/etc.) and
 *    return the body text content if Readability fails or returns nothing.
 */
export function extractTextFromHtml(
  html: string,
  url: string,
): ExtractedContent {
  let dom: JSDOM;

  try {
    dom = new JSDOM(html, { url });
  } catch {
    // JSDOM couldn't parse the document at all — strip tags manually.
    return { title: '', text: stripHtmlTags(html) };
  }

  const document = dom.window.document;
  const pageTitle = document.title ?? '';

  // ── Attempt 1: Readability ───────────────────────────────────────────────
  try {
    const reader = new Readability(document);
    const article = reader.parse();

    if (article?.textContent) {
      return {
        title: article.title || pageTitle,
        text: normalizeWhitespace(article.textContent),
      };
    }
  } catch {
    // Readability threw — fall through to manual extraction.
  }

  // ── Attempt 2: Manual DOM cleanup ───────────────────────────────────────
  const noisy = document.querySelectorAll(
    'script, style, noscript, nav, footer, header, aside, ' +
      '[role="banner"], [role="navigation"], [role="complementary"], ' +
      '.ads, .sidebar, .advertisement',
  );
  noisy.forEach((el) => el.remove());

  const bodyText = document.body?.textContent ?? '';
  return {
    title: pageTitle,
    text: normalizeWhitespace(bodyText),
  };
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function normalizeWhitespace(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
