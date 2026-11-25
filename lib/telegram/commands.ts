// The bot's commands: one list used for /help, for Telegram's command menu (setMyCommands) and for routing. Pure.
// Telegram command names may only use lowercase letters, digits and underscores.

export interface BotCommand {
  name: string;
  args?: string; // shown in /help, e.g. "SYMBOL"
  description: string; // short: Telegram's menu limits it to 256 characters
  example?: string;
}

export const COMMANDS: BotCommand[] = [
  { name: 'portfolio', description: 'Your holdings: price, today, profit/loss and the latest signal' },
  { name: 'stock', args: 'SYMBOL', description: 'Key numbers, signal and what they mean for one stock', example: '/stock JKH' },
  { name: 'risk', description: 'Concentration, how easily you can sell, and warnings' },
  { name: 'stress', args: '[scenario]', description: 'What-if tests (crash, rupee, rates, oil...) on your portfolio', example: '/stress rupee' },
  { name: 'performance', description: 'Your return vs the ASPI and T-bills since tracking started' },
  { name: 'goal', description: 'Your wealth goal: when you reach it at your real return, the market and T-bills' },
  { name: 'rules', description: 'Your personal rules: which are kept and which are broken' },
  { name: 'check', args: 'SYMBOL SHARES [PRICE]', description: 'Check a buy before you place it: cost, fees, weight, rules', example: '/check JKH 1000' },
  { name: 'size', args: 'SYMBOL STOP [RISK%]', description: 'How many shares to buy so a fall to your stop costs at most 1% of your portfolio', example: '/size JKH 16' },
  { name: 'calendar', description: 'Coming dividends (XD and payment dates) and AGMs for your stocks' },
  { name: 'aitest', description: 'Did following the AI signals beat the market? (paper portfolio, last year)' },
  { name: 'market', description: "Today's market brief, mood and the ASPI" },
  { name: 'sectors', description: 'Which sectors are rising or falling over 1 week, 1 month and 3 months' },
  { name: 'world', description: 'Oil, LP gas, gold, the dollar and other world prices that are moving' },
  { name: 'cheap', description: 'Profitable stocks with P/E 10 or less (lowest first)' },
  { name: 'dividends', description: 'Stocks with a dividend yield of 5% or more' },
  { name: 'results', description: 'Latest quarterly results of your stocks vs the same period last year' },
  { name: 'directors', description: 'Director share purchases and sales: your stocks and the biggest in the market (30 days)' },
  { name: 'activity', description: 'Unusual trading in your stocks over the last 3 days' },
  { name: 'help', description: 'Show this list of commands' },
];

const HELP_ALIASES = ['start', 'help'];

export interface ParsedCommand {
  name: string;
  args: string[];
}

// "/stock@MyBot jkh" -> { name: 'stock', args: ['JKH'] }. Not a command -> null.
export function parseCommand(text: string | undefined): ParsedCommand | null {
  const trimmed = (text ?? '').trim();
  if (!trimmed.startsWith('/')) return null;
  const [head, ...rest] = trimmed.split(/\s+/);
  const name = head.slice(1).split('@')[0].toLowerCase();
  if (!name) return null;
  return { name: HELP_ALIASES.includes(name) ? 'help' : name, args: rest.map((arg) => arg.toUpperCase()) };
}

export function isKnownCommand(name: string): boolean {
  return COMMANDS.some((command) => command.name === name);
}

export function helpText(): string {
  const lines = COMMANDS.map((command) => {
    const usage = command.args ? `/${command.name} ${command.args}` : `/${command.name}`;
    const example = command.example ? ` (e.g. ${command.example})` : '';
    return `${usage}\n   ${command.description}${example}`;
  });
  return ['StockPulse LK commands', '', ...lines, '', 'Numbers update once a day after the market closes. Not financial advice.'].join('\n');
}
