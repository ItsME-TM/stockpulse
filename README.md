# StockPulse LK

A personal web app for Colombo Stock Exchange (CSE) investors. Every trading day it collects Sri Lankan market and company
news, summarizes it with free AI models, combines it with price indicators, and gives a **Buy / Hold / Sell** signal for each
stock you hold. Results show on a dashboard (installable on your phone) and arrive as Telegram messages.

> **Not financial advice.** Signals are AI-generated research aids. Free models can be wrong or make things up. Check things
> yourself; you place trades yourself in ATrad.

---

## Contents

1. [Features](#features)
2. [How it works](#how-it-works)
3. [Tech stack](#tech-stack)
4. [Setup](#setup)
5. [Environment variables](#environment-variables)
6. [First run](#first-run)
7. [Daily schedule](#daily-schedule)
8. [Running jobs manually](#running-jobs-manually)
9. [Pages](#pages)
10. [Install on iPhone](#install-on-iphone)
11. [How signals are calculated](#how-signals-are-calculated)
12. [Job reference](#job-reference)
13. [Database](#database)
14. [Project structure](#project-structure)
15. [Development](#development)
16. [Troubleshooting](#troubleshooting)
17. [Limits and costs](#limits-and-costs)

---

## Features

- **Market data** from the CSE: end-of-day prices for every listed stock, ASPI and S&P SL20 index levels, one year of history.
- **Technical indicators**: moving averages, RSI, volume trend and strength relative to the ASPI.
- **News collection** from Sri Lankan business RSS feeds, Google News (per stock) and official CSE announcements.
- **News matching**: articles are linked to your stocks by name, symbol and aliases; irrelevant ones are dropped.
- **AI summaries**: each article gets a short summary, sentiment and impact rating.
- **Buy / Hold / Sell signals** per holding, with confidence, reasons, risks, support and resistance levels.
- **Daily market brief**: overall mood (bullish / neutral / bearish) and the main drivers.
- **Accuracy scorecard**: every signal is checked 1, 5 and 20 trading days later.
- **Telegram digests** every morning and evening, plus failure alerts.
- **Portfolio** with CSV import from ATrad, live value and P&L, and a watchlist.
- **Installable on iPhone / Android** (Add to Home Screen), with light and dark mode.

## How it works

```
GitHub Actions (schedule)  ──►  Vercel job routes (/api/jobs/*)  ──►  Supabase (Postgres)
                                     │            │                         ▲
                                     ▼            ▼                         │
                                CSE website   OpenRouter (free AI)     Next.js pages ◄── you
                                RSS / Google News                        Telegram ◄── digest
```

1. **GitHub Actions** calls the job routes on a timetable (see [Daily schedule](#daily-schedule)).
2. Each **job** does one step (prices, news, summaries, analysis...), saves to **Supabase**, and reports how much work is
   `remaining`. The scheduler calls it again until nothing is left.
3. The **website** reads the saved results. It never calls the AI itself, so pages stay fast.
4. The **notify** job sends the Telegram digest.

## Tech stack

| Part | Used |
|---|---|
| App | Next.js 15 (App Router), React 19, TypeScript |
| Styling | Tailwind CSS (colour-blind-safe blue/orange signal colours) |
| Database and login | Supabase (Postgres, Auth, Row Level Security) |
| AI | OpenRouter free models (`:free`), with fallback between models |
| Hosting | Vercel (free plan) |
| Scheduler | GitHub Actions |
| Notifications | Telegram bot |
| Tests | Vitest |

---

## Setup

You need free accounts on **Supabase**, **OpenRouter**, **Vercel**, **GitHub** and **Telegram**.

### 1. Supabase (database and login)

1. Create a project at [supabase.com](https://supabase.com). Pick the region closest to you.
2. Open **SQL Editor**, paste all of `supabase/migrations/0001_init.sql` and click **Run**.
3. Go to **Authentication → Users → Add user**, enter your email and a password, tick **Auto confirm**.
   This is a single-user app: this is your only login.
4. Go to **Project Settings → API** and copy the **URL**, the **anon** key and the **service_role** key.

### 2. OpenRouter (AI)

1. Sign up at [openrouter.ai](https://openrouter.ai) and create a key under **Keys**.
2. Pick free models at [openrouter.ai/models?max_price=0](https://openrouter.ai/models?max_price=0) (IDs ending in `:free`).
3. Optional but recommended: buy **$10 of credits once**. This raises the free-model limit from about 50 to about
   1,000 requests per day. Free models do not use up the credits.

### 3. Telegram (messages)

1. In Telegram, message **@BotFather**, send `/newbot` and copy the **token**.
2. Open your new bot, press **Start** and send it any message.
3. Open `https://api.telegram.org/bot<TOKEN>/getUpdates` in a browser and copy the number at `"chat":{"id": ... }`.
   That is your **chat ID**. (If `result` is empty, send the bot another message and reload.)

### 4. Cron secret

Any long random string. It protects the job routes. In PowerShell:

```powershell
-join ((48..57)+(97..122) | Get-Random -Count 40 | % {[char]$_})
```

### 5. Local setup

```bash
npm install
cp .env.example .env.local   # then fill in the values (see below)
npm run dev                  # http://localhost:3000
```

### 6. Deploy to Vercel

1. Push the repo to GitHub (private repo recommended).
2. In Vercel: **Add New → Project**, import the repo.
3. Add all [environment variables](#environment-variables) under **Settings → Environment Variables**, then deploy.
4. Copy your production URL (for example `https://your-app.vercel.app`).

### 7. GitHub Actions secrets

In the GitHub repo: **Settings → Secrets and variables → Actions → New repository secret**.

| Secret | Value | Needed |
|---|---|---|
| `APP_URL` | Your Vercel URL, no trailing slash | Yes |
| `CRON_SECRET` | Same value as in Vercel | Yes |
| `TELEGRAM_BOT_TOKEN` | Bot token | Only for failure alerts |
| `TELEGRAM_CHAT_ID` | Your chat ID | Only for failure alerts |

---

## Environment variables

Put these in `.env.local` (local) and in Vercel (production). Never commit them; `.env*` is in `.gitignore`.

| Variable | What it is |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase **anon** (public) key |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase **service_role** key. Secret, server-only. Used by the jobs |
| `OPENROUTER_API_KEY` | OpenRouter API key |
| `OPENROUTER_MODELS` | Comma-separated model IDs, tried in order (see below) |
| `CRON_SECRET` | Random string that protects `/api/jobs/*` |
| `TELEGRAM_BOT_TOKEN` | Telegram bot token (optional: without it, no messages) |
| `TELEGRAM_CHAT_ID` | Your Telegram chat ID |
| `LLM_DAILY_BUDGET` | **Currently ignored.** The limit is set in code: `DAILY_BUDGET` in `lib/llm/budget.ts` (600) |

`OPENROUTER_MODELS` example (check the exact IDs on OpenRouter, free models change often):

```env
OPENROUTER_MODELS=meta-llama/llama-3.3-70b-instruct:free,openrouter/free
```

- Only use IDs ending in `:free` (or `openrouter/free`). A model without `:free` is paid and uses your credits.
- The first model is tried first; if it fails or is busy, the next one is used.
- `openrouter/free` lets OpenRouter pick any free model. A good last fallback, since pinned free models can disappear.

Rules for `.env` files: no quotes, no spaces around `=`, no comments after a value. Restart `npm run dev` after any change;
redeploy on Vercel after any change.

---

## First run

Do these once, in order, on `/admin` (or with the GitHub **Run workflow** button, see below):

1. **Backfill history**: loads the CSE stock list (about 330 stocks) into the `stocks` table.
2. **Add your holdings** on `/portfolio`: one by one, or paste a CSV (see [CSV import](#csv-import)).
3. **Backfill history** again, until it reports `remaining: 0`. This loads one year of prices for your stocks
   (a few stocks per press).
4. Run the rest once: **Market data → Scrape news → Link news → Summarize → Market brief → Analyze stocks → Notify**.
   (Or GitHub **Run workflow → full-day**, which does all of it.)
5. Add CSE holidays to the `market_holidays` table (`date`, `name`) so jobs skip them.

### CSV import

The importer needs a header row with a **symbol**, a **quantity** and an **average cost** column (names are matched loosely):

```csv
Symbol,Quantity,Avg Cost
JKH.N0000,1100,23.5794
SAMP.N0000,150,145.6127
```

- Symbols can be `JKH.N0000` or just `JKH`.
- The cost column must be the **average cost per share**, not the total cost. If your export only has a total, divide it by
  the quantity first.
- Re-importing is safe: an existing holding of the same stock is updated, not duplicated.
- You can upload the file or paste the text into the box (if a file is chosen, the file wins).

---

## Daily schedule

Defined in `.github/workflows/scheduler.yml`. Times are Sri Lanka time (UTC+5:30); the file stores them in UTC.

### Monday to Friday

| Time (SLT) | What runs | Message |
|---|---|---|
| 07:30 | Scrape news → Link news → Summarize (overnight news) | |
| 08:15 | Market brief, pre-open ("what to expect today") | |
| **08:30** | **Notify (morning)** | 📩 Morning digest |
| 15:15 | Market data: closing prices, indices, indicators | |
| 15:30 | Scrape news → Link news → Summarize (today's news) | |
| 16:00 | Analyze stocks: Buy / Hold / Sell for each holding | |
| 16:45 | Market brief (post-close) → Evaluate past signals | |
| **17:00** | **Notify (evening)**: means the whole day is done | 📩 Evening digest |

The CSE trades 09:30 to 14:30, so the morning digest arrives before the open and the evening one after the close.

### Other days

| When | What |
|---|---|
| Saturday 10:00 | Cleanup (clears article text older than 90 days). No message |
| Sunday | Nothing |
| CSE holidays | Skipped automatically, if listed in `market_holidays` |
| Any failure | 📩 Telegram alert with a link to the GitHub log (needs the Telegram GitHub secrets) |

GitHub often starts scheduled runs **5 to 20 minutes late**. Expect the evening digest between about 17:00 and 17:30.
Scheduled workflows only run from the default branch, and GitHub pauses them after 60 days without repo activity
(re-enable in the Actions tab).

---

## Running jobs manually

### From GitHub

**Actions → StockPulse scheduler → Run workflow**, then pick from the dropdown:

| Choice | Runs |
|---|---|
| `full-day` | market-data → scrape-news → link-news → summarize → market-brief → analyze-stocks → evaluate → notify |
| `news-pipeline` | scrape-news → link-news → summarize |
| `backfill` | market-data with `backfill=1`, repeated until done |
| any single job | just that job |

Manual runs add `force=1`, so they also work on weekends and holidays. Use **Run workflow**, not **Re-run**: Re-run reuses
the old commit's workflow.

### From the app

`/admin` → **Run now** buttons (one job per press). Each button shows a spinner until its job finishes (up to a minute).

### From the command line

```bash
curl -H "x-cron-secret: $CRON_SECRET" "https://your-app.vercel.app/api/jobs/market-data?force=1"
```

---

## Pages

| Page | What you see |
|---|---|
| `/` Dashboard | Market brief and mood, ASPI / S&P SL20 charts, portfolio value and P&L, a signal card per holding, top news |
| `/market` | Market overview and brief history |
| `/stocks/[symbol]` | Price chart with past signals marked, indicators, latest analysis, linked news |
| `/news` | All collected news with summaries; filter by stock, sentiment, impact, source and number of days |
| `/portfolio` | Holdings, add/remove, CSV import, watchlist |
| `/accuracy` | How past signals performed after 1, 5 and 20 trading days |
| `/admin` | LLM usage today, Run now buttons, source health, job runs, news-matching aliases |
| `/login` | Sign in (the user you created in Supabase) |

All pages except `/login` require sign-in.

---

## Install on iPhone

1. Open your **Vercel URL** in **Safari** (Chrome on iOS cannot install web apps).
2. Tap **Share → Add to Home Screen → Add**.

It opens full screen like an app, with its own icon. Notes:

- It needs internet (no offline mode; the data is live).
- The installed app has its own login session: sign in once inside it.
- If the icon looks wrong, delete the home-screen icon and add it again (iOS caches icons).

On Android: Chrome menu → **Install app** / **Add to Home screen**.

---

## How signals are calculated

The signal always comes from a **number**, never straight from the AI.

1. **Technical score** (−100 to +100): price vs 20/50-day averages, RSI, volume spikes, 20-day return vs the ASPI.
2. **News score** (−100 to +100): sentiment and impact of linked articles, weighted by source and relevance. Older news
   counts less (5-day half-life).
3. **Market mood** from the daily brief.
4. **Quant score** = 45% technical + 35% news + 20% market mood.
5. The AI analyst reads the inputs and may **adjust** the score by at most **±15**, and writes the explanation.
6. **Signal** from the final score:

| Final score | Signal |
|---|---|
| ≥ +50 | Strong Buy |
| +20 to +50 | Buy |
| −20 to +20 | Hold |
| −50 to −20 | Sell |
| ≤ −50 | Strong Sell |

**Confidence** is lower when data is thin (little news, short price history, old data). Early on, expect mostly
"Hold" with low confidence until history and news build up.

If the AI is unavailable or the daily limit is used up, a **quant-only** signal is saved instead of nothing.

**Accuracy** (on `/accuracy`): a Buy is a hit if the price rose, a Sell if it fell, a Hold if it moved less than 3%.

---

## Job reference

All jobs live in `app/api/jobs/<name>/route.ts` and are wrapped by `lib/jobs/runner.ts`, which:

- requires `x-cron-secret: <CRON_SECRET>` (or `Authorization: Bearer <CRON_SECRET>`);
- skips weekends and holidays for trading-day jobs (add `?force=1` to override);
- logs every run to `job_runs` (visible on `/admin`);
- returns JSON like `{"job":"summarize","processed":10,"remaining":25,"note":"..."}`.

Jobs are **idempotent** (safe to run twice) and **time-boxed**: Vercel's free plan stops a function after 60 seconds,
so AI jobs stop before that and report `remaining`; the scheduler calls them again.

| Job | What it does | Uses AI |
|---|---|---|
| `market-data` | Closing prices for all stocks, ASPI and S&P SL20, recompute indicators. `?backfill=1`: sync stock list and load 1 year of history | No |
| `scrape-news` | Read RSS feeds, Google News per stock, CSE announcements. Skips duplicates | No |
| `link-news` | Match articles to your stocks / the market, fetch full text, drop irrelevant ones | No |
| `summarize` | Summaries, sentiment, impact (5 articles per AI call) | Yes |
| `market-brief` | Market summary and mood. `?mode=pre` for the pre-open brief | Yes |
| `analyze-stocks` | Buy / Hold / Sell per holding (one stock per AI call) | Yes |
| `evaluate` | Score past signals after 1, 5 and 20 trading days | No |
| `notify` | Telegram digest. `?mode=morning` for the morning one | No |
| `cleanup` | Clear article text older than 90 days (keeps summaries) | No |

### News sources

Configured in `lib/sources/rss.ts` (feeds), `lib/sources/google-news.ts` and `lib/sources/cse.ts` (announcements):

- Daily FT (economy and markets, and business sections)
- Daily Mirror business
- Lanka Business Online
- Newswire business
- Google News search per stock
- CSE announcements and financial reports

Check **Source health** on `/admin`: a source showing 0 articles for a long time is marked stale and its URL probably changed.

### CSE data

`lib/sources/cse.ts` uses the endpoints behind the cse.lk website (there is no official API). All CSE access is in this one
file, so if CSE changes something, fix it there. Note: `allSecurityCode` is a GET request; the other endpoints are POST.

---

## Database

Schema: `supabase/migrations/0001_init.sql`. Row Level Security is on: the website reads as the signed-in user, the jobs
write with the service-role key.

| Table | Holds |
|---|---|
| `stocks` | CSE stock list (id, symbol, name, aliases for news matching) |
| `holdings` | Your holdings (quantity, average cost) |
| `watchlist` | Stocks you watch but don't hold |
| `price_daily` | Daily open/high/low/close/volume per stock |
| `index_daily` | Daily ASPI and S&P SL20 values |
| `indicators_daily` | Computed indicators per stock per day |
| `news_articles` | Collected articles and their status (new → linked → summarized / skipped) |
| `article_stock_links` | Which article is about which stock |
| `article_summaries` | AI summary, sentiment, impact per article |
| `stock_analysis` | Daily signal, scores, confidence and explanation per stock |
| `market_brief` | Daily market summary and mood |
| `prediction_outcomes` | How each signal performed later |
| `job_runs` | Log of every job run |
| `llm_usage` | AI calls used per day (budget counter) |
| `market_holidays` | CSE holidays (date, name) |

---

## Project structure

```
app/
  page.tsx                 Dashboard
  market/ news/ portfolio/ accuracy/ admin/ login/ stocks/[symbol]/
  api/jobs/<job>/route.ts  Scheduled job routes
  layout.tsx loading.tsx   Shell, navigation, loading skeleton
  manifest.ts icon.tsx apple-icon.tsx   Installable app (PWA) files
components/                SignalBadge, StockCard, NewsItem, PriceChart, MoodGauge, SubmitButton, NavLinks, AppIcon
lib/
  sources/                 cse.ts (CSE), rss.ts (feeds), google-news.ts
  scraping/                Polite fetcher, hashing, article text extraction
  matching/                Article-to-stock matching
  indicators/              Indicator calculation and storage
  scoring/                 Scores, signal thresholds, LLM inputs, accuracy
  llm/                     OpenRouter client, daily budget, prompts, response schemas
  jobs/                    Job runner and time limit (deadline)
  db/                      Supabase clients, queries, write-error helper
  notify/telegram.ts       Telegram messages
  portfolio/csv.ts         CSV parser
  dates.ts                 Sri Lanka time helpers
supabase/migrations/       Database schema
scripts/call-job.sh        Calls a job until remaining = 0 (used by GitHub Actions)
.github/workflows/         Scheduler
tests/                     Unit tests
middleware.ts              Sends signed-out visitors to /login
vercel.json                One backup daily cron
```

---

## Development

```bash
npm run dev         # local server at http://localhost:3000
npm run typecheck   # TypeScript check
npm test            # unit tests (scoring, matching, CSV, accuracy)
npm run build       # production build
```

Local job calls need `CRON_SECRET` from `.env.local`; the `/admin` buttons pass it for you.

---

## Troubleshooting

| Problem | Cause and fix |
|---|---|
| Import says **Unknown symbol** for everything | The `stocks` table is empty. Press **Backfill history** first, check Supabase → Table Editor → `stocks` has rows |
| Import says **needs a header row** | No file was received. Paste the CSV text into the box instead, with the header line first |
| Backfill says `Saving stocks failed: ...` | Usually a wrong `SUPABASE_SERVICE_ROLE_KEY` (anon key pasted instead), or the migration was run in a different Supabase project |
| `CSE ... -> 405` | CSE changed a request method. Fix it in `lib/sources/cse.ts` |
| `FUNCTION_INVOCATION_TIMEOUT` in GitHub logs | A job ran past Vercel's 60s limit. AI jobs are time-boxed to avoid this; if it returns, lower the batch sizes in the job |
| Every signal is **Hold** with low confidence | Not enough data yet: finish backfill (indicators need price history) and run the news pipeline |
| `0 indicator rows` from market-data | Price history is missing. Run **backfill** until `remaining: 0` |
| GitHub manual run says `skipped: non-trading day` | The run used an old workflow. Use **Run workflow** (not Re-run) on the latest commit |
| LLM usage bar shows the wrong limit | The limit is set in code: `DAILY_BUDGET` in `lib/llm/budget.ts` |
| `all models failed` | The free models in `OPENROUTER_MODELS` are down, renamed or rate-limited. Update the IDs or add `openrouter/free` |
| A news source shows **stale** on `/admin` | Its feed URL changed or blocks requests. Update or remove it in `lib/sources/rss.ts` |
| No Telegram message | Check `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` in Vercel, and that you pressed **Start** in the bot |
| `401` from a job route | `CRON_SECRET` differs between GitHub and Vercel |
| Pages feel slow | Vercel runs in the US (`sfo1`) by default. If Supabase is in Asia, set a matching region in `vercel.json` (`"regions": ["sin1"]`) |

---

## Limits and costs

Everything runs on free plans.

| Service | Free limit | This app's use |
|---|---|---|
| OpenRouter | ~50 free-model requests/day, ~1,000/day after a one-time $10 credit purchase; ~20/minute | About 50 to 100 calls on a normal day for ~20 holdings. App cap: 600/day |
| Supabase | 500 MB database | Article text is cleared after 90 days to stay small |
| Vercel (Hobby) | 60s per function | Jobs are time-boxed to fit |
| GitHub Actions | Generous free minutes (unlimited for public repos) | A few minutes per day |
| Telegram | Free | 2 messages per trading day |
