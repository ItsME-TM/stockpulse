// Admin page (/admin): run any job by hand, LLM budget used today, job health (last runs, stale jobs), Telegram setup, phone notifications and Change password.
import Link from 'next/link';
import SubmitButton from '@/components/SubmitButton';
import FlashMessage from '@/components/FlashMessage';
import { getCurrentUser } from '@/lib/db/session';
import { dailyBudget } from '@/lib/llm/budget';
import { loadModels } from '@/lib/llm/models';
import { todaySLT } from '@/lib/dates';
import { addMacroEvent, connectTelegram, deleteMacroEvent, runJobNow, saveAliases } from './actions';
import { eventLabel, MACRO_FACTORS } from '@/lib/macro/factors';
import { loadHealth } from '@/lib/health/load';
import PushSettings from '@/components/PushSettings';

// The Run buttons wait for the job, and the AI jobs (brief, summaries, analysis) may take up to 300 s.
export const maxDuration = 300;

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Admin' };

const JOB_BUTTONS = [
  { job: 'market-data', label: 'Market data' },
  { job: 'market-data', label: 'Backfill history', query: 'backfill=1' },
  { job: 'market-data', label: 'Price history, all stocks (backtest)', query: 'backfill=all' },
  { job: 'market-data', label: 'Sync sectors', query: 'sectors=1' },
  { job: 'scan-activity', label: 'Scan activity' },
  { job: 'commodities', label: 'World prices' },
  { job: 'commodities', label: 'World prices, 2 years', query: 'backfill=1' },
  { job: 'ratios', label: 'TradingView ratios' },
  { job: 'events', label: 'Dividends, AGMs & director dealings' },
  { job: 'intraday', label: 'Check live prices now' },
  { job: 'evidence', label: 'Evidence (what happened next)' },
  { job: 'fundamentals', label: 'Stock stats', query: 'stats=1' },
  { job: 'fundamentals', label: 'Read reports' },
  { job: 'shareholders', label: 'Top-20 shareholders (Whales)' },
  { job: 'scrape-news', label: 'Scrape news' },
  { job: 'link-news', label: 'Link news' },
  { job: 'pick-models', label: 'Test AI models' },
  { job: 'summarize', label: 'Summarize' },
  { job: 'analyze-stocks', label: 'Analyze stocks' },
  { job: 'market-brief', label: 'Market brief' },
  { job: 'evaluate', label: 'Evaluate' },
  { job: 'notify', label: 'Notify' },
  { job: 'notify', label: 'Weekly report', query: 'mode=weekly' },
  { job: 'cleanup', label: 'Cleanup' },
  { job: 'holidays', label: 'Market holidays' },
];
const STALE_SOURCE_HOURS = 24;
const DAY_MS = 24 * 60 * 60 * 1000;
const FALLBACK_ARTICLES = 1000;

type SourceHealth = Map<string, { last: string; recent: number }>;

// Newest article per news source, and how many arrived in the last 24 hours. One grouped query (migration 0017);
// before that migration it falls back to counting the newest 1000 articles.
async function loadSourceHealth(client: Awaited<ReturnType<typeof getCurrentUser>>['client']): Promise<SourceHealth> {
  const health: SourceHealth = new Map();
  const { data, error } = await client.rpc('news_source_health');
  if (!error) {
    for (const row of (data ?? []) as { source: string; last_fetched: string; last_day: number }[]) {
      health.set(row.source, { last: row.last_fetched, recent: Number(row.last_day) });
    }
    return health;
  }
  const { data: articles } = await client.from('news_articles').select('source, fetched_at').order('fetched_at', { ascending: false }).limit(FALLBACK_ARTICLES);
  const dayAgo = Date.now() - DAY_MS;
  for (const article of articles ?? []) {
    const entry = health.get(article.source) ?? { last: article.fetched_at, recent: 0 };
    if (new Date(article.fetched_at).getTime() > dayAgo) entry.recent += 1;
    health.set(article.source, entry);
  }
  return health;
}
const RECENT_EVENTS_LIMIT = 20;

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  const { message } = await searchParams;
  const { client } = await getCurrentUser();

  const [{ data: runs }, { data: usage }, sourceHealth, { data: holdings }, { data: watchlist }, { data: events }, appHealth, models] = await Promise.all([
    client.from('job_runs').select('*').order('started_at', { ascending: false }).limit(30),
    client.from('llm_usage').select('calls').eq('day', todaySLT()).maybeSingle(),
    loadSourceHealth(client),
    client.from('holdings').select('stock_id'),
    client.from('watchlist').select('stock_id'),
    client.from('market_events').select('id, event_date, factor_key, direction, title, source').order('event_date', { ascending: false }).limit(RECENT_EVENTS_LIMIT),
    loadHealth(client),
    loadModels(), // never throws: falls back to OPENROUTER_MODELS + openrouter/free
  ]);

  const stockIds = Array.from(new Set([...(holdings ?? []), ...(watchlist ?? [])].map((row) => row.stock_id)));
  const { data: stocks } = stockIds.length > 0 ? await client.from('stocks').select('id, symbol, aliases').in('id', stockIds) : { data: [] };

  const health = sourceHealth;

  const used = usage?.calls ?? 0;
  const budget = dailyBudget();

  return (
    <div className="space-y-6">
      <h1 className="page-title">Admin</h1>
      <FlashMessage message={message} />

      <section className={`card space-y-2 ${appHealth.problems.length > 0 ? '!border-orange-500/40' : ''}`}>
        <h2 className="font-semibold">{appHealth.problems.length > 0 ? 'App health: needs a look' : 'App health: all good'}</h2>
        {appHealth.problems.length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {appHealth.problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        )}
        <ul className="space-y-1 text-sm muted">
          {appHealth.fine.map((line) => (
            <li key={line}>✓ {line}</li>
          ))}
        </ul>
        <p className="text-xs muted">The evening Telegram digest includes any problem found here; /health asks the bot at any time.</p>
      </section>

      <PushSettings />

      <section className="card">
        <h2 className="mb-1 font-semibold">LLM usage today</h2>
        <p className="text-sm">
          {used} / {budget} calls
        </p>
        <div className="mt-2 h-2 rounded-full bg-[var(--line)]">
          <div className="h-2 rounded-full bg-gradient-to-r from-blue-500 to-violet-500" style={{ width: `${Math.min(100, (used / budget) * 100)}%` }} />
        </div>
        <p className="mt-3 text-xs muted">
          Models tried, in order (free models that passed the latest test, then OpenRouter&apos;s own pick): {models.join(' → ')}
        </p>
      </section>

      <section className="card">
        <h2 className="mb-2 font-semibold">Run now</h2>
        <div className="flex flex-wrap gap-2">
          {JOB_BUTTONS.map((button) => (
            <form key={button.label} action={runJobNow}>
              <input type="hidden" name="job" value={button.job} />
              <input type="hidden" name="query" value={button.query ?? ''} />
              <SubmitButton pendingLabel={`${button.label}...`}>{button.label}</SubmitButton>
            </form>
          ))}
        </div>
        <form action={connectTelegram} className="mt-3 flex flex-wrap items-center gap-2">
          <SubmitButton pendingLabel="Connecting...">Connect Telegram bot</SubmitButton>
          <span className="text-xs muted">Once after deploying: lets you send commands like /portfolio to the bot.</span>
        </form>
        <p className="mt-2 text-xs muted">Manual runs ignore the weekend/holiday skip. A job can take up to 5 minutes (the AI jobs wait on free models): the button shows a spinner until it finishes. Jobs that return remaining &gt; 0 should be run again.</p>
      </section>

      <section className="card">
        <h2 className="mb-2 font-semibold">Source health</h2>
        <div className="table-scroll">
          <table className="w-full">
            <thead>
              <tr className="text-xs muted">
                <th className="table-cell">Source</th>
                <th className="table-cell">Last article fetched</th>
                <th className="table-cell">Last 24h</th>
              </tr>
            </thead>
            <tbody>
              {Array.from(health, ([source, entry]) => {
                const stale = Date.now() - new Date(entry.last).getTime() > STALE_SOURCE_HOURS * 60 * 60 * 1000;
                return (
                  <tr key={source} className="row-hover">
                    <td className="table-cell">{source}</td>
                    <td className="table-cell">{new Date(entry.last).toLocaleString('en-LK', { timeZone: 'Asia/Colombo' })}</td>
                    <td className={`table-cell ${stale ? 'font-semibold text-down' : ''}`}>{stale ? '0 (stale)' : entry.recent}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {health.size === 0 && <p className="text-sm muted">No articles collected yet.</p>}
      </section>

      <section className="card">
        <h2 className="mb-2 font-semibold">Job runs</h2>
        <div className="table-scroll">
          <table className="w-full">
            <thead>
              <tr className="text-xs muted">
                <th className="table-cell">Job</th>
                <th className="table-cell">Started</th>
                <th className="table-cell">Status</th>
                <th className="table-cell">Items</th>
                <th className="table-cell">LLM</th>
                <th className="table-cell">Error</th>
              </tr>
            </thead>
            <tbody>
              {(runs ?? []).map((run) => (
                <tr key={run.id} className="row-hover">
                  <td className="table-cell">{run.job}</td>
                  <td className="table-cell">{new Date(run.started_at).toLocaleString('en-LK', { timeZone: 'Asia/Colombo' })}</td>
                  <td className="table-cell">{run.status}</td>
                  <td className="table-cell">{run.items_processed ?? '-'}</td>
                  <td className="table-cell">{run.llm_calls ?? '-'}</td>
                  <td className="table-cell max-w-xs truncate text-xs">{run.error}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2 className="mb-1 font-semibold">Economy events</h2>
        <p className="mb-3 text-xs muted">
          The summarizer adds these from the news automatically. Add one here when it misses something (a fuel price change, a new tax, a flood ...).
        </p>
        <form action={addMacroEvent} className="mb-4 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
          <select name="factor_key" className="input" required>
            {MACRO_FACTORS.map((factor) => (
              <option key={factor.key} value={factor.key}>
                {factor.upLabel} / {factor.downLabel}
              </option>
            ))}
          </select>
          <select name="direction" className="input">
            <option value="1">Up / happened</option>
            <option value="-1">Down / eased</option>
          </select>
          <input type="date" name="event_date" className="input" defaultValue={todaySLT()} />
          <input name="title" className="input sm:col-span-2" placeholder="Short description, e.g. Petrol up Rs 20 from 1 Dec" />
          <SubmitButton pendingLabel="Saving...">Add event</SubmitButton>
        </form>
        <ul className="space-y-1 text-sm">
          {(events ?? []).map((event) => (
            <li key={event.id} className="flex flex-wrap items-center gap-2">
              <span className="muted">{event.event_date}</span>
              <span className="font-medium">{eventLabel(event.factor_key, event.direction)}</span>
              <span className="truncate text-xs muted">{event.title}</span>
              <span className="text-xs muted">({event.source})</span>
              <form action={deleteMacroEvent} className="ml-auto">
                <input type="hidden" name="event_id" value={event.id} />
                <SubmitButton pendingLabel="..." confirmMessage="Remove this economy event?">
                  Remove
                </SubmitButton>
              </form>
            </li>
          ))}
          {(events ?? []).length === 0 && <li className="muted">No economy events yet.</li>}
        </ul>
      </section>

      <section className="card">
        <h2 className="mb-1 font-semibold">News-matching aliases</h2>
        <p className="mb-3 text-xs muted">Comma-separated names an article might use for the company. The first alias is also the Google News search term.</p>
        <div className="space-y-2">
          {(stocks ?? []).map((stock) => (
            <form key={stock.id} action={saveAliases} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="stock_id" value={stock.id} />
              <span className="w-32 text-sm font-medium">{stock.symbol}</span>
              <input className="input max-w-md" name="aliases" defaultValue={(stock.aliases ?? []).join(', ')} />
              <SubmitButton pendingLabel="Saving...">Save</SubmitButton>
            </form>
          ))}
          {(stocks ?? []).length === 0 && <p className="text-sm muted">Add holdings or watchlist stocks first.</p>}
        </div>
      </section>

      <section className="card">
        <h2 className="mb-1 font-semibold">Password</h2>
        <p className="mb-3 text-xs muted">Change your sign-in password. Other phones and browsers are signed out when you do.</p>
        <Link href="/login/reset" className="btn">
          Change password
        </Link>
      </section>
    </div>
  );
}
