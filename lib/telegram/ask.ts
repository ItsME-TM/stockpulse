// Questions in plain words to the bot ("why did my portfolio fall today?"): the answer comes from the AI, but only from
// what the app's own read-only commands say right now, so it can't invent numbers or record anything.
import { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { Deadline } from '@/lib/jobs/deadline';
import { askJson, BudgetExhaustedError } from '@/lib/llm/openrouter';
import { ASK_SYSTEM } from '@/lib/llm/prompts/prompts';
import { getServiceClient } from '@/lib/db/server';
import { todaySLT } from '@/lib/dates';
import { ParsedCommand } from './commands';
import { answerCommand } from './handlers';
import { contextCommands, symbolCandidates } from './ask-topics';
import { toPlainText } from './layout';

const MAX_QUESTION_CHARS = 500;
const MAX_SYMBOLS = 2;
const MAX_SECTION_CHARS = 3500; // per command, so one long list can't crowd out the rest
const ASK_TIME_MS = 50_000; // Telegram's route may run 60 seconds

const MAX_SYMBOL_LOOKUPS = 6;

async function knownSymbols(db: SupabaseClient, candidates: string[]): Promise<string[]> {
  const bases = candidates.map((candidate) => candidate.split('.')[0]).slice(0, MAX_SYMBOL_LOOKUPS);
  const found = await Promise.all(
    bases.map(async (base) => {
      const { data } = await db.from('stocks').select('symbol').ilike('symbol', `${base}.%`).limit(1);
      return data && data.length > 0 ? base : null;
    }),
  );
  return found.filter((base): base is string => base !== null).slice(0, MAX_SYMBOLS);
}

function command(name: string, args: string[] = []): ParsedCommand {
  return { name, args, rawArgs: args };
}

async function section(title: string, parsed: ParsedCommand, db: SupabaseClient): Promise<string> {
  try {
    const text = toPlainText((await answerCommand(parsed, db)).join('\n\n'));
    return `### ${title}\n${text.slice(0, MAX_SECTION_CHARS)}`;
  } catch {
    return `### ${title}\n(not available right now)`;
  }
}

const askReplySchema = z.object({ answer: z.string().min(1) });

// The reply to one question. Never throws: problems come back as a short message.
export async function answerQuestion(rawQuestion: string, db: SupabaseClient = getServiceClient()): Promise<string> {
  const question = rawQuestion.trim().slice(0, MAX_QUESTION_CHARS);
  if (!question) return 'Ask me anything about your portfolio or the market, for example: why did my portfolio fall today?';

  const deadline = new Deadline(ASK_TIME_MS);
  const symbols = await knownSymbols(db, symbolCandidates(question)).catch(() => [] as string[]);
  const sections = await Promise.all([
    ...contextCommands(question).map((name) => section(`/${name}`, command(name), db)),
    ...symbols.map((symbol) => section(`/stock ${symbol}`, command('stock', [symbol]), db)),
  ]);
  const prompt = JSON.stringify({ today: todaySLT(), question, app_data: sections.join('\n\n') });

  try {
    const reply = await askJson(ASK_SYSTEM, prompt, askReplySchema, deadline);
    return reply.data.answer.trim();
  } catch (error) {
    if (error instanceof BudgetExhaustedError) return "Today's AI allowance is used up, so I can't answer questions until tomorrow. Commands like /portfolio still work.";
    return 'The AI could not answer just now. Try again in a minute, or use a command like /portfolio or /market.';
  }
}
