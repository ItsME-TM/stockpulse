// Sends messages through the Telegram bot API (splits long messages).
import { toPlainText, toTelegramHtml } from '@/lib/telegram/layout';

const TELEGRAM_MAX_CHARS = 4000;

export function telegramConfigured(): boolean {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);
}

export interface SendOptions {
  // Bot command replies: bold and italic from lib/telegram/layout become Telegram HTML.
  formatted?: boolean;
}

async function postMessage(body: Record<string, unknown>): Promise<Response> {
  return fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, ...body }),
  });
}

export async function sendTelegram(text: string, options: SendOptions = {}): Promise<void> {
  const trimmed = text.slice(0, TELEGRAM_MAX_CHARS);
  if (options.formatted) {
    const response = await postMessage({ text: toTelegramHtml(trimmed), parse_mode: 'HTML' });
    if (response.ok) return;
    // 400 = Telegram could not read the formatting: send the same words without it rather than nothing.
    if (response.status !== 400) throw new Error(`Telegram -> ${response.status}`);
  }
  const response = await postMessage({ text: toPlainText(trimmed) });
  if (!response.ok) throw new Error(`Telegram -> ${response.status}`);
}

// Sends several messages in order (a long digest is split so nothing is cut off at the size limit).
export async function sendTelegramMessages(messages: string[], options: SendOptions = {}): Promise<void> {
  for (const message of messages) await sendTelegram(message, options);
}

// Shows "typing..." in the chat while a slow answer (the AI) is being prepared. Best effort.
export async function sendTyping(): Promise<void> {
  await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendChatAction`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, action: 'typing' }),
  }).catch(() => undefined);
}
