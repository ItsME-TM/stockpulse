// Pulls the readable article text out of a news web page (Readability).
// jsdom stays on 26: from 27 it needs ES modules that Vercel's runtime can't load, and link-news answers 500.
import { JSDOM, VirtualConsole } from 'jsdom';
import { Readability } from '@mozilla/readability';
import { fetchText } from './fetcher';

const MAX_BODY_CHARS = 8000;

// Fetches a page and returns just the readable article text (never the whole page).
export async function extractArticleText(url: string): Promise<string | null> {
  try {
    const html = await fetchText(url);
    const virtualConsole = new VirtualConsole(); // keeps jsdom CSS warnings out of logs
    const dom = new JSDOM(html, { url, virtualConsole });
    const article = new Readability(dom.window.document).parse();
    const text = article?.textContent?.replace(/\s+/g, ' ').trim();
    return text ? text.slice(0, MAX_BODY_CHARS) : null;
  } catch {
    return null;
  }
}
