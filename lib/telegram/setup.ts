// Webhook security and one-time bot setup.
import { createHash, timingSafeEqual } from 'crypto';
import { COMMANDS } from './commands';

const SECRET_LENGTH = 48;

// Telegram sends this back in the X-Telegram-Bot-Api-Secret-Token header on every update, so only Telegram can call the
// webhook. Derived from the bot token: no extra environment variable to manage, and it changes if the token is replaced.
export function webhookSecret(): string {
  const token = process.env.TELEGRAM_BOT_TOKEN ?? '';
  return createHash('sha256').update(`stockpulse-webhook:${token}`).digest('hex').slice(0, SECRET_LENGTH);
}

export function isValidSecret(received: string | null): boolean {
  if (!received || !process.env.TELEGRAM_BOT_TOKEN) return false;
  const expected = Buffer.from(webhookSecret());
  const given = Buffer.from(received);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function callTelegram(method: string, body: unknown): Promise<void> {
  const response = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const reply = await response.json().catch(() => ({}));
  if (!response.ok || reply.ok === false) throw new Error(`Telegram ${method}: ${reply.description ?? response.status}`);
}

// Points the bot at this site's webhook and fills the "/" command menu in the Telegram app.
export async function connectBot(siteUrl: string): Promise<void> {
  await callTelegram('setWebhook', {
    url: `${siteUrl}/api/telegram`,
    secret_token: webhookSecret(),
    allowed_updates: ['message'],
    drop_pending_updates: true, // ignore commands sent while the bot was not connected
  });
  await callTelegram('setMyCommands', {
    commands: COMMANDS.map((command) => ({ command: command.name, description: command.description })),
  });
}
