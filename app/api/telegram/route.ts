// POST /api/telegram: the Telegram bot webhook. Checks the secret and chat id, then answers the command.
import { NextRequest, NextResponse } from 'next/server';
import { getServiceClient } from '@/lib/db/server';
import { sendTelegram, sendTelegramMessages } from '@/lib/notify/telegram';
import { parseCommand } from '@/lib/telegram/commands';
import { answerCommand } from '@/lib/telegram/handlers';
import { isValidSecret } from '@/lib/telegram/setup';

export const maxDuration = 30;

const HINT = 'Send /help to see what I can do.';

// Telegram calls this for every message sent to the bot (set up from Admin -> Connect Telegram bot).
// Always answer 200 once the request is genuine: any other status makes Telegram resend the same message again and again.
export async function POST(request: NextRequest) {
  if (!isValidSecret(request.headers.get('x-telegram-bot-api-secret-token'))) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const update = await request.json().catch(() => null);
  const message = update?.message;
  // Only the owner's chat gets answers; anyone else who finds the bot is ignored.
  if (!message || String(message.chat?.id) !== String(process.env.TELEGRAM_CHAT_ID)) return NextResponse.json({ ok: true });

  try {
    const command = parseCommand(message.text);
    if (!command) await sendTelegram(HINT);
    else await sendTelegramMessages(await answerCommand(command, getServiceClient()));
  } catch (error) {
    console.error('telegram command', error);
    await sendTelegram(`Sorry, that did not work: ${error instanceof Error ? error.message : 'unknown error'}`).catch(() => undefined);
  }
  return NextResponse.json({ ok: true });
}
