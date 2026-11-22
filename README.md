# StockPulse LK

Personal web app that collects Sri Lankan market and company news every day, summarizes it with free OpenRouter models, and gives a
Buy / Hold / Sell signal for each stock you hold on the CSE. See `stockpulse_lk_plan.md` for the full design.

> Signals are AI-generated research aids, not financial advice. You place trades yourself in ATrad.

## Setup

1. **Supabase**: create a project, run `supabase/migrations/0001_init.sql` in the SQL editor, then create your user under
   Authentication, Users (single-user app, email + password).
2. **Env**: copy `.env.example` to `.env.local` and fill it in. `CRON_SECRET` is any long random string.
   Put free model IDs in `OPENROUTER_MODELS` (see https://openrouter.ai/models?max_price=0). Buying $10 of credits once raises the free limit
   from 50 to 1,000 calls/day; then set `LLM_DAILY_BUDGET=950` (the analyst then does one stock per call).
3. **Deploy** to Vercel (add the same env vars).
4. **Scheduler**: in the GitHub repo add secrets `APP_URL` (your Vercel URL) and `CRON_SECRET`. `.github/workflows/scheduler.yml`
   then runs the daily jobs (times are converted from SLT to UTC in the file). `vercel.json` adds one backup cron.
5. **First run** (Admin page, "Run now"):
   1. Add your holdings on `/portfolio`. The first time, the stock list is empty: press **Backfill history** on `/admin` once to load
      the CSE security list, then add holdings, then press **Backfill history** again (repeat until it reports remaining 0).
   2. Run Market data, Scrape news, Link news, Summarize, Market brief, Analyze stocks.

```bash
npm install
npm run typecheck
npm test
```

## Job routes

Each route lives in `app/api/jobs/<name>/route.ts`, needs the `x-cron-secret` header (or `Authorization: Bearer <CRON_SECRET>`),
is idempotent, logs to `job_runs`, and returns `remaining` when more work is left. Add `?force=1` to run on a weekend/holiday.

| Job | What it does |
|---|---|
| `market-data` | EOD prices, ASPI / S&P SL20, indicators. `?backfill=1` loads the stock list and 1 year of history |
| `scrape-news` | RSS feeds, Google News per stock, CSE announcements |
| `link-news` | Rule-based matching to stocks, full-text extraction, drops irrelevant items |
| `summarize` | Batched LLM summaries and sentiment (10 articles per call) |
| `analyze-stocks` | Quant score + bounded LLM adjustment -> signal. Falls back to quant-only when the LLM budget is gone |
| `market-brief` | Overall market summary and mood (`?mode=pre` for the pre-open brief) |
| `evaluate` | Scores signals 1, 5 and 20 trading days later |
| `notify` | Telegram digest (`?mode=morning` for the morning one) |
| `cleanup` | Nulls article text older than 90 days |

## Notes

- The CSE adapter (`lib/sources/cse.ts`) uses undocumented endpoints. Field names are mapped defensively, but if CSE changes
  something, fix it in that one file. Check Admin, Source health, if a source goes stale.
- Hit definition for the scorecard: BUY hit = price rose, SELL hit = price fell, HOLD hit = price moved within 3%.
- The signal always comes from the numeric score; the LLM can only shift the score by -15..+15.
- Add CSE holidays to `market_holidays` (date, name) so jobs skip them.
