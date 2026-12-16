// POST /api/telegram: the Telegram bot webhook. Checks the secret and chat id, then answers the command or question.
import { after, NextRequest, NextResponse } from 'next/server';
import { getServiceClient } from '@/lib/db/server';
import { sendTelegram, sendTelegramMessages, sendTyping } from '@/lib/notify/telegram';
import { parseCommand } from '@/lib/telegram/commands';
import { answerCommand } from '@/lib/telegram/handlers';
import { answerQuestion } from '@/lib/telegram/ask';
import { isValidSecret } from '@/lib/telegram/setup';

// A question goes to the AI, which can take most of a minute.
export const maxDuration = 60;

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

  const text = typeof message.text === 'string' ? message.text : '';
  const command = parseCommand(text);
  const question = command ? (command.name === 'ask' ? command.rawArgs.join(' ') : null) : text.trim();

  // Questions: answer Telegram at once (so it never resends while the AI thinks), then reply when the answer is ready.
  if (question !== null) {
    after(async () => {
      await sendTyping();
      const answer = await answerQuestion(question);
      await sendTelegram(answer).catch((error) => console.error('telegram ask', error));
    });
    return NextResponse.json({ ok: true });
  }

  try {
    if (command) await sendTelegramMessages(await answerCommand(command, getServiceClient()), { formatted: true });
  } catch (error) {
    console.error('telegram command', error);
    await sendTelegram(`Sorry, that did not work: ${error instanceof Error ? error.message : 'unknown error'}`).catch(() => undefined);
  }
  return NextResponse.json({ ok: true });
}
