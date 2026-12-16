// One layout for every bot reply, so long replies are easy to scan on a phone. Pure.
// Replies are built as plain text with invisible markers for bold and italic. When a reply is sent, the text is
// escaped for Telegram's HTML mode and the markers become <b> and <i>, so a symbol or AI sentence can never break
// the formatting. If Telegram still refuses it, the same text goes out with the markers removed.
import { formatNumber } from '@/lib/db/queries';

const BOLD_OPEN = '\u0001';
const BOLD_CLOSE = '\u0002';
const ITALIC_OPEN = '\u0003';
const ITALIC_CLOSE = '\u0004';
const MARKERS = /[\u0001-\u0004]/g;

export const NO_VALUE = '—';
export const INDENT = '   ';

export function bold(text: string): string {
  return text ? `${BOLD_OPEN}${text}${BOLD_CLOSE}` : '';
}

export function italic(text: string): string {
  return text ? `${ITALIC_OPEN}${text}${ITALIC_CLOSE}` : '';
}

// "📊 Sector moves" with the words in bold, and an optional plain line under it (a date or what the list shows).
export function title(emoji: string, text: string, subtitle?: string | null): string {
  return subtitle ? `${emoji} ${bold(text)}\n${subtitle}` : `${emoji} ${bold(text)}`;
}

// A bold label for a group of lines, such as "Biggest positions".
export function section(label: string): string {
  return bold(label);
}

// One thing in a list: its name in bold on the first line, then each detail on its own indented line.
export function item(name: string, ...details: (string | null | undefined | false)[]): string {
  return [`▸ ${bold(name)}`, ...details.filter((detail): detail is string => Boolean(detail)).map((detail) => `${INDENT}${detail}`)].join('\n');
}

// A short bullet line for lists whose lines are already one fact each.
export function bullet(text: string): string {
  return `• ${text}`;
}

// "Label: value" with the label in bold, for key figures.
export function field(label: string, value: string): string {
  return `${bold(label)}: ${value}`;
}

// Small print at the end of a reply.
export function note(text: string): string {
  return `ℹ️ ${italic(text)}`;
}

// A % change with a direction arrow: "▲ +1.51%", "▼ -0.78%", "▪ 0.00%", or "—" when there is no figure.
export function move(pct: number | null | undefined, digits = 2): string {
  if (pct === null || pct === undefined || Number.isNaN(Number(pct))) return NO_VALUE;
  const value = Number(pct);
  const rounded = Number(value.toFixed(digits));
  if (rounded > 0) return `▲ +${formatNumber(value, digits)}%`;
  if (rounded < 0) return `▼ ${formatNumber(value, digits)}%`;
  return `▪ ${formatNumber(0, digits)}%`;
}

// A plain number or a dash, for figures that may be missing.
export function orDash(value: string | null | undefined): string {
  return value === null || value === undefined || value === '' || value === '-' ? NO_VALUE : value;
}

// Joins the parts of a reply with blank lines between them (the message packer splits long replies there),
// leaving out empty parts.
export function blocks(...parts: (string | null | undefined | false)[]): string {
  return parts.filter((part): part is string => Boolean(part && part.trim())).join('\n\n');
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// The reply as Telegram HTML: everything escaped, only matched markers turned into tags, stray markers dropped.
export function toTelegramHtml(text: string): string {
  return escapeHtml(text)
    .replace(/\u0001([^\u0001-\u0004]*)\u0002/g, '<b>$1</b>')
    .replace(/\u0003([^\u0001-\u0004]*)\u0004/g, '<i>$1</i>')
    .replace(MARKERS, '');
}

// The reply with no formatting at all (tests, the plain-text fallback, and anything not sent as HTML).
export function toPlainText(text: string): string {
  return text.replace(MARKERS, '');
}
