// The bot's commands: one list used for /help, for Telegram's command menu (setMyCommands) and for routing. Pure.
// Telegram command names may only use lowercase letters, digits and underscores.
import { blocks, bold, note, title } from './layout';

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
  { name: 'wealth', description: 'Your net worth: shares plus FDs, T-bills, bonds and savings, and what matures soon' },
  { name: 'goal', description: 'Your wealth goal: when you reach it at your real return, the market and T-bills' },
  { name: 'rules', description: 'Your personal rules: which are kept and which are broken' },
  { name: 'check', args: 'SYMBOL SHARES [PRICE]', description: 'Check a buy before you place it: cost, fees, weight, rules', example: '/check JKH 1000' },
  { name: 'size', args: 'SYMBOL STOP [RISK%]', description: 'How many shares to buy so a fall to your stop costs at most 1% of your portfolio', example: '/size JKH 16' },
  { name: 'buy', args: 'SYMBOL SHARES PRICE [stop X] [target Y] [reason]', description: 'Record a buy: updates your holding, performance and journal', example: '/buy JKH 1000 18.50 stop 16 cheap vs peers' },
  { name: 'sell', args: 'SYMBOL SHARES PRICE [reason]', description: 'Record a sale (fees are added at the usual rate)', example: '/sell JKH 500 21.40' },
  { name: 'dividend', args: 'SYMBOL AMOUNT', description: 'Record a dividend you received (rupees after tax)', example: '/dividend MELS 2750' },
  { name: 'undo', description: 'Remove the last trade you recorded from Telegram (within 30 minutes)' },
  { name: 'calendar', description: 'Coming dividends (XD and payment dates) and AGMs for your stocks' },
  { name: 'aitest', description: 'Did following the AI signals beat the market? (paper portfolio, last year)' },
  { name: 'market', description: "Today's market brief, mood and the ASPI" },
  { name: 'value', args: '[SYMBOL]', description: 'Is the market cheap vs its history and T-bills? With a symbol: is that share worth more than a T-bill?', example: '/value JKH' },
  { name: 'sectors', description: 'Which sectors are rising or falling over 1 week, 1 month and 3 months' },
  { name: 'breadth', description: 'How many stocks rose vs fell, how many are above their 50/200-day averages, new highs vs lows' },
  { name: 'world', description: 'Oil, LP gas, gold, the dollar and other world prices that are moving' },
  { name: 'ideas', description: 'Stocks where several good signs line up this week (a list to research)' },
  { name: 'evidence', description: 'What happened next on the CSE after director buying, results and unusual activity' },
  { name: 'cheap', description: 'Profitable stocks with P/E 10 or less (lowest first)' },
  { name: 'dividends', description: 'Stocks with a dividend yield of 5% or more' },
  { name: 'income', description: 'Dividend income for the next 12 months, yield on what you paid, how steadily each pays' },
  { name: 'results', description: 'Latest quarterly results of your stocks vs the same period last year' },
  { name: 'groups', description: 'How much of your money is in one business group (JKH, Hayleys ...), from the top-20 lists' },
  { name: 'links', args: 'SYMBOL', description: 'Connections: same group, shared directors, shared big owners, sector peers, stocks that move together', example: '/links HAYL' },
  { name: 'quality', args: '[SYMBOL]', description: 'Red flags and quality scores (F-score, Altman Z) from the latest report', example: '/quality JKH' },
  { name: 'whales', description: 'Investors you follow: where the top-20 shareholder lists show them, and their latest moves' },
  { name: 'whale', args: 'NAME', description: 'One investor you follow: every holding on file and the change vs the list before', example: '/whale Perera' },
  { name: 'directors', description: 'Director share purchases and sales: your stocks and the biggest in the market (30 days)' },
  { name: 'activity', description: 'Unusual trading in your stocks over the last 3 days' },
  { name: 'health', description: 'Is the app working? Failed jobs, stale prices, AI calls left today' },
  { name: 'ask', args: 'QUESTION', description: 'Ask in plain words, answered by the AI from your own app data (or just send the question)', example: '/ask why did my portfolio fall today?' },
  { name: 'help', description: 'Show this list of commands' },
];

const HELP_ALIASES = ['start', 'help'];

export interface ParsedCommand {
  name: string;
  args: string[]; // upper case, for symbols
  rawArgs: string[]; // as typed, for your reason text in /buy and /sell
}

// "/stock@MyBot jkh" -> { name: 'stock', args: ['JKH'] }. Not a command -> null.
export function parseCommand(text: string | undefined): ParsedCommand | null {
  const trimmed = (text ?? '').trim();
  if (!trimmed.startsWith('/')) return null;
  const [head, ...rest] = trimmed.split(/\s+/);
  const name = head.slice(1).split('@')[0].toLowerCase();
  if (!name) return null;
  return { name: HELP_ALIASES.includes(name) ? 'help' : name, args: rest.map((arg) => arg.toUpperCase()), rawArgs: rest };
}

export function isKnownCommand(name: string): boolean {
  return COMMANDS.some((command) => command.name === name);
}

// /help, grouped so the long list is easy to scan. A command missing from every group still shows, under "More".
const HELP_GROUPS: { title: string; names: string[] }[] = [
  { title: '💼 Your money', names: ['portfolio', 'performance', 'wealth', 'goal', 'income', 'calendar', 'results', 'groups'] },
  { title: '🛡️ Risk and rules', names: ['risk', 'stress', 'rules', 'check', 'size'] },
  { title: '✍️ Record trades', names: ['buy', 'sell', 'dividend', 'undo'] },
  { title: '🏛️ Market', names: ['market', 'sectors', 'breadth', 'world', 'value'] },
  { title: '🔎 Research', names: ['stock', 'links', 'quality', 'ideas', 'evidence', 'cheap', 'dividends', 'aitest'] },
  { title: '🐳 Who is buying', names: ['whales', 'whale', 'directors', 'activity'] },
  { title: '🤖 App', names: ['ask', 'health', 'help'] },
];

function helpLine(command: BotCommand): string {
  const usage = command.args ? `/${command.name} ${command.args}` : `/${command.name}`;
  const example = command.example ? `\n   e.g. ${command.example}` : '';
  return `${usage}\n   ${command.description}${example}`;
}

export function helpText(): string {
  const grouped = new Set(HELP_GROUPS.flatMap((group) => group.names));
  const groups = [...HELP_GROUPS, { title: 'More', names: COMMANDS.filter((command) => !grouped.has(command.name)).map((command) => command.name) }]
    .map((group) => ({ title: group.title, commands: group.names.map((name) => COMMANDS.find((command) => command.name === name)).filter((command): command is BotCommand => Boolean(command)) }))
    .filter((group) => group.commands.length > 0);
  return blocks(
    title('📖', 'StockPulse LK commands'),
    ...groups.map((group) => [bold(group.title), ...group.commands.map(helpLine)].join('\n')),
    'You can also just type a question, like "how are my dividends looking?".',
    note('Numbers update once a day after the market closes. Not financial advice.'),
  );
}
