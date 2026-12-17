// What each phone notification says. Pure, so it is easy to test. Telegram keeps the full text; a push is the short
// version that makes you look (iPhone shows about two lines).
export type PushKind = 'alerts' | 'digests';

export interface PushMessage {
  title: string;
  body: string;
  url: string; // the page that opens when you tap it
  tag?: string; // a newer push with the same tag replaces an unread one
}

const MAX_BODY_CHARS = 180;

function shorten(text: string, max = MAX_BODY_CHARS): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

// Live alerts during trading (stops, targets, price rules, trailing stops, big moves, CSE disclosures): one push per run.
export function alertsPush(alerts: { key: string; message: string }[]): PushMessage {
  const count = alerts.length;
  const first = alerts[0]?.message ?? '';
  const onlyDisclosures = count > 0 && alerts.every((alert) => alert.key.startsWith('disclosure:'));
  const title = count === 1 ? (onlyDisclosures ? 'StockPulse: new CSE disclosure' : 'StockPulse alert') : `StockPulse: ${count} alerts`;
  const more = count > 1 ? ` (+${count - 1} more in Telegram)` : '';
  return { title, body: shorten(first, MAX_BODY_CHARS - more.length) + more, url: onlyDisclosures ? '/activity' : '/portfolio' };
}

// The morning or evening digest went to Telegram: say so, with the market brief's headline when there is one.
export function digestPush(mode: 'morning' | 'evening', headline: string | null | undefined): PushMessage {
  const title = mode === 'morning' ? 'Morning digest is ready' : 'Evening digest is ready';
  const body = headline ? shorten(`${headline} · Full digest in Telegram.`) : 'Open Telegram to read it.';
  return { title, body, url: '/', tag: `digest-${mode}` };
}

export function weeklyPush(): PushMessage {
  return { title: 'Your weekly report is ready', body: 'The week in your portfolio is in Telegram.', url: '/performance', tag: 'weekly' };
}

// The post-close brief that arrived after the evening digest.
export function briefPush(brief: { headline: string; mood: string }): PushMessage {
  const mood = brief.mood ? `${brief.mood[0].toUpperCase()}${brief.mood.slice(1)}` : 'Neutral';
  return { title: `Market brief: ${mood}`, body: shorten(brief.headline), url: '/', tag: 'brief' };
}

export function testPush(): PushMessage {
  return { title: 'StockPulse notifications are on', body: 'This is a test. Alerts and digests will arrive like this.', url: '/admin', tag: 'test' };
}
