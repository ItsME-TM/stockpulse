// Sends messages through the Telegram bot API (splits long messages).
const TELEGRAM_MAX_CHARS = 4000;

export function telegramConfigured(): boolean {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);
}

export async function sendTelegram(text: string): Promise<void> {
  const response = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, text: text.slice(0, TELEGRAM_MAX_CHARS) }),
  });
  if (!response.ok) throw new Error(`Telegram -> ${response.status}`);
}

// Sends several messages in order (a long digest is split so nothing is cut off at the size limit).
export async function sendTelegramMessages(messages: string[]): Promise<void> {
  for (const message of messages) await sendTelegram(message);
}

// Shows "typing..." in the chat while a slow answer (the AI) is being prepared. Best effort.
export async function sendTyping(): Promise<void> {
  await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendChatAction`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, action: 'typing' }),
  }).catch(() => undefined);
}
