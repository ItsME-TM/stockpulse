# StockPulse LK

A personal web app for Colombo Stock Exchange (CSE) investors. Every trading day it collects Sri Lankan market and company
news, summarizes it with free AI models, combines it with prices, economy events and company fundamentals, and gives a
**Buy / Hold / Sell** signal for each stock you hold. Around that it adds the tools a professional desk uses: a screener,
portfolio risk and stress tests, your own rules, a pre-trade check, a decision journal, a benchmark against the ASPI and
T-bills, and a dividend calendar. Results show on a dashboard (installable on your phone) and arrive as Telegram messages;
you can also ask the Telegram bot.

> **Not financial advice.** Signals are AI-generated research aids. Free models can be wrong or make things up. Check things
> yourself; you place trades yourself in ATrad.

---

## Contents

1. [Features](#features)
2. [Where to find what](#where-to-find-what)
3. [Telegram bot](#telegram-bot)
4. [How it works](#how-it-works)
5. [Tech stack](#tech-stack)
6. [Setup](#setup)
7. [Environment variables](#environment-variables)
8. [First run](#first-run)
9. [Daily schedule](#daily-schedule)
10. [Running jobs manually](#running-jobs-manually)
11. [Pages](#pages)
12. [Install on iPhone](#install-on-iphone)
13. [How signals are calculated](#how-signals-are-calculated)
14. [How the risk and performance numbers work](#how-the-risk-and-performance-numbers-work)
15. [Job reference](#job-reference)
16. [Database](#database)
17. [Project structure](#project-structure)
18. [Development](#development)
19. [Troubleshooting](#troubleshooting)
20. [Limits and costs](#limits-and-costs)

---

## Features

**Market data and analysis**

- **Market data** from the CSE: end-of-day prices for every listed stock, ASPI and S&P SL20, one year of history, sectors and boards.
- **Technical indicators**: moving averages, RSI, volume trend and strength relative to the ASPI.
- **News** from Sri Lankan business RSS feeds, Google News (per stock) and official CSE announcements, matched to your stocks.
- **AI summaries** with sentiment and impact, and **Buy / Hold / Sell signals** per holding with plain-language reasons.
- **Daily market brief** with the overall mood, and an **accuracy scorecard** (every signal checked 1, 5 and 20 days later).
- **Economy events**: about 40 Sri Lankan factors (CBSL rates, rupee, taxes, IMF, oil, tourism...) tagged from the news and
  mapped to the sectors and companies they help or hurt. They feed the signals and are explained on every stock page.
- **Unusual activity scanner**: volume spikes, steady buying, large trades, breakouts and company disclosures across the whole
  market, with a pump-and-dump risk rating.
- **World prices**: oil, LP gas, coal, gold, wheat, sugar, cotton and the US dollar, in local terms, and what the moves mean
  for your stocks.
- **Foreign investor flow**: daily foreign buying minus selling for the whole market, plus the market P/E, P/BV and dividend yield.

**Valuation**

- **Screener** for every CSE stock: price, market cap, P/E, P/BV, EPS, book value, ROE, profit growth, dividend yield, beta,
  distance from the 52-week high, turnover. Search, filters, presets, sortable columns, "only my portfolio".
- **Key numbers** on every stock page, compared with its sector, in plain words.
- Ratios come from TradingView once a day; stocks it does not cover use figures an AI reads from the company's quarterly
  report PDF (with a correction form).

**Your portfolio**

- **Portfolio** with CSV import from ATrad, value and P&L, watchlist, and a **"Coming up" calendar**: XD and payment dates with
  the dividend you will receive, AGMs, rights and scrip issues.
- **Risk view**: concentration by stock and sector, real diversification, how many days it would take to sell, market sensitivity.
- **Stress tests**: nine Sri Lankan "what ifs" (crash, rupee, interest rates, oil, election, global slowdown, IMF, tourism),
  per holding and against what you paid.
- **Your rules**: limits you set (max % per stock or sector, review at -15%, price alerts...) checked every day.
- **Pre-trade check**: before you buy, the cost with fees, break-even, new weights, days to sell, rules it would break and the
  worst stress case.
- **Performance**: your return against the ASPI and T-bills, measured the way funds do it.
- **Decision journal**: your reason, target and stop for every trade, and how it went after 1, 3 and 6 months.

**Delivery**

- **Telegram digests** every morning and evening (with broken rules and coming dividends), failure alerts, and a **bot you can
  ask** (`/portfolio`, `/stock JKH`, `/check JKH 1000`...).
- **Installable on iPhone / Android**, light and dark mode, smooth page transitions and loading states everywhere.
- **Comfortable to use**: sticky navigation, page titles per tab, clear feedback after every action (blue = done, orange =
  problem, dismissible), "are you sure?" before deleting anything, friendly error and not-found pages, "prices as of" date in
  the footer, screener headers that stay visible and explain themselves on hover, keyboard "skip to content".

## Where to find what

| I want to... | Go to |
|---|---|
| See today's signals for my stocks | **Dashboard** (`/`), or Telegram `/portfolio` |
| Understand one stock (chart, signal, why, P/E, sector comparison, economy effects, news) | **Stock page** (`/stocks/JKH.N0000`), or `/stock JKH` |
| Find cheap / high-dividend / high-ROE stocks | **Screener** (`/screener`), presets at the top; or `/cheap`, `/dividends` |
| See what world prices (oil, gas, gold, dollar) mean for me | **World** (`/world`), or `/world` |
| See market mood, movers, economy events and foreign flow | **Market** (`/market`), or `/market` |
| Spot unusual trading or disclosures | **Activity** (`/activity`), or `/activity` |
| Know my dividend dates and income | **Portfolio** → *Coming up*, or `/calendar` |
| Know how risky my portfolio is | **Risk** (`/risk`) → summary, *Worth a look*, bars, *How easily can you sell?*; or `/risk` |
| Test "what if the rupee falls / rates rise..." | **Risk** → *Stress tests*, or `/stress`, `/stress rupee` |
| Set limits for myself and get alerts | **Risk** → *Your rules*; alerts in the evening digest and `/rules` |
| Check a buy before placing it | **Risk** → *Before you buy*, or `/check JKH 1000 18.50` |
| Know if I beat the market and T-bills | **Performance** (`/performance`), or `/performance` |
| Record a buy / sell / dividend and my reason | **Performance** → *Record a trade* |
| Learn from my past decisions | **Performance** → *Decision journal* |
| Check how good the AI signals have been | **Accuracy** (`/accuracy`) |
| Run a job, connect the bot, check sources | **Admin** (`/admin`) |

## Telegram bot

Besides the two daily digests, you can send the bot commands. It answers from the app's own data in a second or two (no AI,
no effect on the daily AI budget). `/help` (or `/start`) lists them all; they also appear in Telegram's menu when you type `/`.

| Command | Answer |
|---|---|
| `/portfolio` | Your holdings: price, today, profit/loss, latest signal, total |
| `/stock SYMBOL` | Key numbers, signal and what they mean (`/stock JKH`; `JKH` finds `JKH.N0000`) |
| `/risk` | Concentration, real diversification, days to sell, warnings |
| `/stress [scenario]` | All stress tests, or one in detail (`/stress rupee`) |
| `/performance` | Your return vs the ASPI and T-bills |
| `/rules` | Your rules: kept or broken, with details |
| `/check SYMBOL SHARES [PRICE]` | Pre-trade check (`/check JKH 1000`; price defaults to the last price) |
| `/calendar` | Coming XD / payment dates and AGMs for your stocks |
| `/market` | Today's market brief, mood and the ASPI |
| `/world` | World prices and which are moving |
| `/cheap` | Profitable stocks with P/E 10 or less |
| `/dividends` | Stocks with a dividend yield of 5% or more |
| `/activity` | Unusual trading in your stocks over the last 3 days |
| `/help` | The list of commands |

**Setup**: after deploying, open **Admin → Connect Telegram bot** once (again only if your site address changes). This points
the bot at `/api/telegram` and fills the command menu.

**Security**: Telegram sends a secret token (derived from the bot token) with every message, and only `TELEGRAM_CHAT_ID` gets
answers; anyone else who finds the bot is ignored. The bot uses the portfolio of the only user with holdings; with more than
one user, set `TELEGRAM_USER_ID`.

## How it works

```
GitHub Actions (schedule)  ──►  Vercel job routes (/api/jobs/*)  ──►  Supabase (Postgres)
                                     │            │                         ▲
                                     ▼            ▼                         │
                     CSE website, TradingView,  OpenRouter (free AI)   Next.js pages ◄── you
                     Yahoo Finance, RSS/Google News                    Telegram ◄── digests and bot (/api/telegram)
```

1. **GitHub Actions** calls the job routes on a timetable (see [Daily schedule](#daily-schedule)).
2. Each **job** does one step (prices, news, summaries, analysis...), saves to **Supabase**, and reports how much work is
   `remaining`. The scheduler calls it again until nothing is left.
3. The **website** and the **Telegram bot** read the saved results. They never call the AI themselves, so they stay fast.
4. The **notify** job sends the Telegram digests.

## Tech stack

| Part | Used |
|---|---|
| App | Next.js 15 (App Router), React 19, TypeScript |
| Styling | Tailwind CSS (colour-blind-safe blue/orange signal colours), CSS-only animations |
| Database and login | Supabase (Postgres, Auth, Row Level Security) |
| AI | OpenRouter free models (`:free`), with fallback between models |
| PDF reading | `unpdf` (quarterly reports) |
| Hosting | Vercel (free plan) |
| Scheduler | GitHub Actions |
| Notifications | Telegram bot (digests + commands) |
| Tests | Vitest |

---

## Setup

You need free accounts on **Supabase**, **OpenRouter**, **Vercel**, **GitHub** and **Telegram**.

### 1. Supabase (database and login)

1. Create a project at [supabase.com](https://supabase.com). Pick the region closest to you.
2. Open **SQL Editor** and run every file in `supabase/migrations/` **in order**, one at a time:
   `0001_init.sql` → `0002_macro_activity.sql` → `0003_commodity_prices.sql` → `0004_fundamentals.sql` →
   `0005_stock_ratios.sql` → `0006_performance.sql` → `0007_rules_events_flows.sql`.
3. Go to **Authentication → Users → Add user**, enter your email and a password, tick **Auto confirm**.
   This is a single-user app: this is your only login.
4. Go to **Project Settings → API** and copy the **URL**, the **anon** key and the **service_role** key.

### 2. OpenRouter (AI)

1. Sign up at [openrouter.ai](https://openrouter.ai) and create a key under **Keys**.
2. Pick free models at [openrouter.ai/models?max_price=0](https://openrouter.ai/models?max_price=0) (IDs ending in `:free`).
3. Optional but recommended: buy **$10 of credits once**. This raises the free-model limit from about 50 to about
   1,000 requests per day. Free models do not use up the credits.

### 3. Telegram (messages and bot)

1. In Telegram, message **@BotFather**, send `/newbot` and copy the **token**.
2. Open your new bot, press **Start** and send it any message.
3. Open `https://api.telegram.org/bot<TOKEN>/getUpdates` in a browser and copy the number at `"chat":{"id": ... }`.
   That is your **chat ID**. (If `result` is empty, send the bot another message and reload.)
4. After deploying (step 6), open **Admin → Connect Telegram bot** so the bot answers commands.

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
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase **service_role** key. Secret, server-only. Used by the jobs and the bot |
| `OPENROUTER_API_KEY` | OpenRouter API key |
| `OPENROUTER_MODELS` | Comma-separated model IDs, tried in order (see below) |
| `CRON_SECRET` | Random string that protects `/api/jobs/*` |
| `TELEGRAM_BOT_TOKEN` | Telegram bot token (optional: without it, no messages and no bot) |
| `TELEGRAM_CHAT_ID` | Your Telegram chat ID (the only chat the bot answers) |
| `TELEGRAM_USER_ID` | Optional. Your Supabase user id, for the bot and the digest's personal parts. Only needed with more than one user |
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
4. **Sync sectors** (fills sectors and boards), then **Market data**.
5. **World prices**, **TradingView ratios**, **Stock stats** (repeat until `remaining: 0`) and **Dividends & AGMs**
   (repeat until `remaining: 0`).
6. Run the rest once: **Scan activity → Scrape news → Link news → Summarize → Market brief → Analyze stocks → Notify**.
   (Or GitHub **Run workflow → full-day**, which does most of it.)
7. **Connect Telegram bot**, then send `/help` to it.
8. On **Risk → Your rules**, add your rules. On **Performance**, enter the T-bill rate and press **Start tracking**.
9. Add CSE holidays to the `market_holidays` table (`date`, `name`) so jobs skip them.

**Read reports** (quarterly PDFs, by AI) only matters for the few stocks TradingView does not cover; it runs on its own daily.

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
- Once you track performance, record buys and sells on **Performance → Record a trade** instead: it updates the holding *and*
  keeps your return correct.

---

## Daily schedule

Defined in `.github/workflows/scheduler.yml`. Times are Sri Lanka time (UTC+5:30); the file stores them in UTC.

### Monday to Friday

| Time (SLT) | What runs | Message |
|---|---|---|
| 07:30 | World prices → Dividends & AGMs → Scrape news → Link news → Summarize (overnight news) | |
| 08:15 | Market brief, pre-open ("what to expect today") | |
| **08:30** | **Notify (morning)**: brief, economy events, activity, dividends/AGMs this week | 📩 Morning digest |
| 15:15 | Market data (prices, indices, foreign flow) → Scan activity → Sync sectors → TradingView ratios → Stock stats | |
| 15:30 | Scrape news → Link news → Summarize (today's news) | |
| 16:00 | Analyze stocks: Buy / Hold / Sell for each holding | |
| 16:45 | Market brief (post-close) → Evaluate past signals → Read reports | |
| **17:00** | **Notify (evening)**: everything above + every holding explained + broken rules | 📩 Evening digest |

The CSE trades 09:30 to 14:30, so the morning digest arrives before the open and the evening one after the close.

### Other days

| When | What |
|---|---|
| Saturday 10:00 | Cleanup (clears article text older than 90 days) + Read reports. No message |
| Sunday | Nothing |
| CSE holidays | Skipped automatically, if listed in `market_holidays` |
| Any failure | 📩 Telegram alert with a link to the GitHub log (needs the Telegram GitHub secrets) |
| Any time | The bot answers your commands |

GitHub often starts scheduled runs **5 to 20 minutes late**. Expect the evening digest between about 17:00 and 17:30.
Scheduled workflows only run from the default branch, and GitHub pauses them after 60 days without repo activity
(re-enable in the Actions tab).

---

## Running jobs manually

### From GitHub

**Actions → StockPulse scheduler → Run workflow**, then pick from the dropdown:

| Choice | Runs |
|---|---|
| `full-day` | market-data → scan-activity → commodities → events → scrape-news → link-news → summarize → market-brief → analyze-stocks → evaluate → notify |
| `news-pipeline` | scrape-news → link-news → summarize |
| `backfill` | market-data with `backfill=1`, then `sectors=1`, each repeated until done |
| `sync-sectors` | market-data with `sectors=1` |
| `stock-stats` | fundamentals with `stats=1` (CSE price statistics for the screener) |
| `read-reports` | fundamentals (quarterly report PDFs) |
| any single job | just that job (`ratios`, `events`, `commodities`, `scan-activity`, ...) |

Manual runs add `force=1`, so they also work on weekends and holidays. Use **Run workflow**, not **Re-run**: Re-run reuses
the old commit's workflow.

### From the app

`/admin` → **Run now** buttons (one job per press). Each button shows a spinner until its job finishes (up to a minute).
The same section has **Connect Telegram bot**.

### From the command line

```bash
curl -H "x-cron-secret: $CRON_SECRET" "https://your-app.vercel.app/api/jobs/market-data?force=1"
```

---

## Pages

| Page | What you see |
|---|---|
| `/` Dashboard | Market brief and mood, ASPI / S&P SL20 charts, portfolio value and P&L, a signal card per holding, top news |
| `/market` | Mood, index levels, **foreign investor flow** (20-day bars, market P/E / P/BV / yield), economy events and which sectors they help or hurt, top movers, brief history |
| `/world` | World prices (energy, metals, food, the dollar) in US dollars and local terms, which sectors they help or hurt, and what they mean for each of your stocks |
| `/screener` | Every CSE stock with key numbers; search, sector/board/size filters, max P/E, max P/BV, min ROE, min dividend yield, profitable only, only my portfolio, show all securities; presets; glossary |
| `/news` | All collected news with summaries; filter by stock, sentiment, impact, source and number of days |
| `/activity` | Unusual trading and company disclosures, for your stocks or the whole market, with pump-and-dump risk |
| `/portfolio` | Holdings, add/remove, CSV import, watchlist, **Coming up** (XD / payment dates with your dividend, AGMs) |
| `/risk` | Summary, warnings, **Before you buy** (pre-trade check), **Your rules**, concentration bars, how easily you can sell, **stress tests** |
| `/performance` | Your return vs ASPI vs T-bill (cards, chart, table), money summary, record a trade, T-bill rate, **decision journal**, trade history |
| `/accuracy` | How past signals performed after 1, 5 and 20 trading days |
| `/stocks/[symbol]` | Price chart with past signals, today's analysis and why (in plain words), **Key numbers** vs sector (with source report and correction form), economy exposure, unusual activity, signal history, news |
| `/admin` | LLM usage today, Run now buttons, Connect Telegram bot, source health, job runs, economy events (add/remove), news-matching aliases |
| `/login` | Sign in (the user you created in Supabase) |

All pages except `/login` require sign-in. Moving between pages shows a progress bar and a page-shaped loading skeleton.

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
3. **Market mood** from the daily brief, and **economy exposure**: recent economy events (rates, rupee, taxes, world prices,
   foreign flow...) that help or hurt the stock's sector or the company itself.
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

## How the risk and performance numbers work

| Number | How |
|---|---|
| Weights | Value of each holding (shares × latest price; your average cost if no price) / total value |
| Real diversification | 1 / sum of squared weights: how many equal-sized stocks your portfolio behaves like |
| Days to sell | Your shares / (20% of the average daily volume over 30 trading days). Selling faster tends to push the price down |
| Portfolio beta | Value-weighted beta (CSE beta vs ASPI, else TradingView's; unknown = 1) |
| Stress test move | Market move × the stock's beta, plus 2% / 5% / 10% for a mild / clear / strong effect of the scenario's economy factors on its sector or company. Rough estimates, not forecasts |
| Pre-trade fees | A typical 1.12% each way (brokerage + CSE/CDS/SEC fees + levy), so the price must rise about 2.3% to break even. Your contract note has the exact amount |
| Your return | Time-weighted: each day's return = (value + dividends + sales − new money) / yesterday's value, chained. Adding money on a good or bad day does not skew it |
| ASPI benchmark | ASPI change over the same days |
| T-bill benchmark | The yearly rate you enter, compounded daily, before tax |
| Journal outcome | Close on the first trading day 30 / 91 / 182 days after the trade vs your trade price, next to the ASPI over the same time |
| Foreign flow event | 7 of the last 10 trading days in the same direction and at least Rs 1 bn net → an economy event (once a week) |
| Rules | Checked every time a page, the digest or `/rules` loads, against the latest prices; the app only reminds, it never trades |

---

## Job reference

All jobs live in `app/api/jobs/<name>/route.ts` and are wrapped by `lib/jobs/runner.ts`, which:

- requires `x-cron-secret: <CRON_SECRET>` (or `Authorization: Bearer <CRON_SECRET>`);
- skips weekends and holidays for trading-day jobs (add `?force=1` to override);
- logs every run to `job_runs` (visible on `/admin`);
- returns JSON like `{"job":"summarize","processed":10,"remaining":25,"note":"..."}`.

Jobs are **idempotent** (safe to run twice) and **time-boxed**: Vercel's free plan stops a function after 60 seconds,
so jobs stop before that and report `remaining`; the scheduler calls them again.

| Job | What it does | Uses AI |
|---|---|---|
| `market-data` | Closing prices for all stocks, market caps, ASPI and S&P SL20, foreign flow and market ratios (`market_daily`), indicators. `?backfill=1`: stock list + 1 year of history. `?sectors=1`: sectors and boards | No |
| `scan-activity` | Unusual activity across the whole market + disclosure classifier + pump-and-dump risk | No |
| `commodities` | World prices (Yahoo Finance) + big 20-day moves as economy events | No |
| `ratios` | P/E, P/BV, EPS, book value, ROE, dividend yield... for every stock from TradingView (one request; overwrites one row per stock) | No |
| `fundamentals` | `?stats=1`: CSE price statistics (52-week range, beta, shares). Default: read quarterly report PDFs for stocks TradingView misses (max 60/day) | Yes (default only) |
| `events` | Dividends, AGMs, rights/scrip issues from CSE announcements (details fetched once per announcement) | No |
| `scrape-news` | Read RSS feeds, Google News per stock, CSE announcements. Skips duplicates | No |
| `link-news` | Match articles to your stocks / the market, fetch full text, drop irrelevant ones | No |
| `summarize` | Summaries, sentiment, impact, economy factors (5 articles per AI call) | Yes |
| `market-brief` | Market summary and mood. `?mode=pre` for the pre-open brief | Yes |
| `analyze-stocks` | Buy / Hold / Sell per holding (one stock per AI call) | Yes |
| `evaluate` | Score past signals after 1, 5 and 20 trading days | No |
| `notify` | Telegram digest. `?mode=morning` for the morning one | No |
| `cleanup` | Clear article text older than 90 days (keeps summaries) | No |

The Telegram bot is not a job: `app/api/telegram/route.ts` answers each command as it arrives (protected by the webhook
secret and your chat ID, not by `CRON_SECRET`).

### Data sources

| Source | Used for | Where in the code |
|---|---|---|
| CSE website (unofficial endpoints) | Prices, indices, stock list, sectors, company stats, report PDFs, announcements, dividends/AGMs, daily market summary | `lib/sources/cse.ts` (all CSE access in one file) |
| TradingView screener (unofficial) | Daily ratios for every stock | `lib/sources/tradingview.ts` |
| Yahoo Finance | World prices | `lib/sources/yahoo.ts` |
| RSS feeds, Google News | News | `lib/sources/rss.ts`, `lib/sources/google-news.ts` |

News feeds: Daily FT, Daily Mirror business, Lanka Business Online, Newswire business, Google News per stock, CSE
announcements. Check **Source health** on `/admin`: a source showing 0 articles for a long time is marked stale.

Note: `allSecurityCode` is a GET request; the other CSE endpoints are POST. TradingView and CSE can change their endpoints
without notice; if one breaks, the screener falls back to the report figures and the job log shows the error.

---

## Database

Schema: `supabase/migrations/` (run in order, see [Setup](#1-supabase-database-and-login)). Row Level Security is on: the
website reads as the signed-in user, the jobs and the bot use the service-role key. Your private tables (holdings, trades,
rules, settings) are visible only to you.

| Table | Holds | Migration |
|---|---|---|
| `stocks` | CSE stock list (symbol, name, sector, board, market cap, news aliases) | 0001, 0002, 0004 |
| `holdings` | Your holdings (quantity, average cost) | 0001 |
| `watchlist` | Stocks you watch but don't hold | 0001 |
| `price_daily` | Daily open/high/low/close/volume per stock | 0001 |
| `index_daily` | Daily ASPI and S&P SL20 values | 0001 |
| `indicators_daily` | Computed indicators per stock per day | 0001 |
| `news_articles` / `article_stock_links` / `article_summaries` | Collected news, which stock it is about, AI summary | 0001 |
| `stock_analysis` | Daily signal, scores, confidence and explanation per stock | 0001 |
| `market_brief` | Daily market summary and mood | 0001 |
| `prediction_outcomes` | How each signal performed later | 0001 |
| `job_runs` / `llm_usage` | Job log, AI calls per day | 0001 |
| `market_holidays` | CSE holidays (date, name) | 0001 |
| `market_events` | Economy events (factor, direction, source: AI, admin, price, flow) | 0002 |
| `activity_signals` | Unusual activity and disclosures with risk level | 0002 |
| `commodity_prices` | World price closes | 0003 |
| `stock_stats` | CSE price statistics per stock (one row each) | 0004 |
| `financial_reports` / `stock_fundamentals` | Quarterly report PDFs, figures read from them, the resulting EPS/book value | 0004 |
| `stock_ratios` | TradingView ratios per stock (one row each, overwritten daily) | 0005 |
| `transactions` | Your trades (opening, buy, sell, dividend) with reason, target and stop | 0006, 0007 |
| `user_settings` | Your T-bill rate | 0006 |
| `user_rules` | Your rules | 0007 |
| `corporate_events` | Dividends, AGMs, rights/scrip issues | 0007 |
| `market_daily` | Market-wide foreign purchases/sales and market P/E, P/BV, yield | 0007 |

---

## Project structure

```
app/
  page.tsx                 Dashboard
  market/ world/ screener/ news/ activity/ portfolio/ risk/ performance/ accuracy/ admin/ login/ stocks/[symbol]/
  api/jobs/<job>/route.ts  Scheduled job routes
  api/telegram/route.ts    Telegram bot webhook (commands)
  layout.tsx template.tsx loading.tsx   Shell and navigation, page-enter animation, loading skeleton (+ one per page)
  manifest.ts icon.tsx apple-icon.tsx   Installable app (PWA) files
components/                Cards, charts (PriceChart, ReturnsChart), KeyNumbersCard, ComingUpCard, ForeignFlowCard,
                           NavLinks, NavigationProgress, Skeletons, SubmitButton, FilterSubmitButton, AutoSubmitCheckbox
  risk/ performance/       RulesPanel, PreTradePanel, JournalSection
lib/
  sources/                 cse.ts (CSE), tradingview.ts, yahoo.ts, rss.ts, google-news.ts
  scraping/ matching/      Polite fetcher, text extraction, article-to-stock matching
  indicators/ scoring/     Indicators, scores, signal thresholds, accuracy
  macro/                   Economy factors and their sector/company effects
  activity/                Unusual activity detection and pump-and-dump risk
  commodities/             World price catalogue and trends
  fundamentals/ pdf/       Screener rows, filters, key-number explanations, report reading
  risk/                    Portfolio risk, stress scenarios, pre-trade check
  rules/                   Personal rules and the daily check
  performance/             Trades on holdings, time-weighted return, decision journal
  events/                  Dividend / AGM calendar
  market/                  Foreign flow summary
  telegram/                Bot commands, replies, webhook setup
  notify/                  Telegram digest and plain-language explanations
  llm/ jobs/ db/           OpenRouter client and prompts, job runner and deadline, Supabase clients and queries
  portfolio/ dates.ts      CSV parser, symbol lookup, Sri Lanka time helpers
supabase/migrations/       Database schema (0001-0007)
scripts/call-job.sh        Calls a job until remaining = 0 (used by GitHub Actions)
.github/workflows/         Scheduler
tests/                     Unit tests
middleware.ts              Sends signed-out visitors to /login (job routes and the bot webhook excluded)
vercel.json                One backup daily cron (market-data)
```

---

## Development

```bash
npm run dev         # local server at http://localhost:3000
npm run typecheck   # TypeScript check
npm test            # unit tests (scoring, matching, CSV, screener, risk, rules, performance, calendar, bot...)
npm run build       # production build
```

Local job calls need `CRON_SECRET` from `.env.local`; the `/admin` buttons pass it for you. The Telegram bot can only be
connected from the deployed site (Telegram cannot reach `localhost`).

---

## Troubleshooting

| Problem | Cause and fix |
|---|---|
| Import says **Unknown symbol** for everything | The `stocks` table is empty. Press **Backfill history** first, check Supabase → Table Editor → `stocks` has rows |
| Import says **needs a header row** | No file was received. Paste the CSV text into the box instead, with the header line first |
| Backfill says `Saving stocks failed: ...` | Usually a wrong `SUPABASE_SERVICE_ROLE_KEY` (anon key pasted instead), or the migration was run in a different Supabase project |
| A page errors with `relation ... does not exist` | A migration was not run. Run the missing files in `supabase/migrations/` in order |
| `CSE ... -> 405` | CSE changed a request method. Fix it in `lib/sources/cse.ts` |
| `FUNCTION_INVOCATION_TIMEOUT` in GitHub logs | A job ran past Vercel's 60s limit. Jobs are time-boxed to avoid this; if it returns, lower the batch sizes in the job |
| Every signal is **Hold** with low confidence | Not enough data yet: finish backfill (indicators need price history) and run the news pipeline |
| `0 indicator rows` from market-data | Price history is missing. Run **backfill** until `remaining: 0` |
| Screener P/E, P/BV, dividend columns empty | Run **TradingView ratios**. If it fails, TradingView may have changed its screener; the report reader still covers stocks slowly |
| `ratios` says `N of our stocks not covered` | Normal: preference shares, rights and suspended companies are not on TradingView. They are hidden in the screener by default |
| Coming up / `/calendar` is empty | Run **Dividends & AGMs** until `remaining: 0` |
| Foreign flow card empty | Fills from the next trading day's market-data run; CSE gives only today and yesterday, so history builds day by day |
| Performance shows nothing | Press **Start tracking** on `/performance` (needs holdings first) |
| The bot does not answer | Run **Connect Telegram bot** on the deployed site, check `TELEGRAM_CHAT_ID` is your chat, then send `/help` |
| Bot says it does not know whose portfolio | More than one user has holdings: set `TELEGRAM_USER_ID` in Vercel |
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
| OpenRouter | ~50 free-model requests/day, ~1,000/day after a one-time $10 credit purchase; ~20/minute | About 50 to 100 calls on a normal day for ~20 holdings, plus up to 60 report reads. App cap: 600/day (report reading stops at 450 to leave room) |
| Supabase | 500 MB database | Article text is cleared after 90 days; ratios and stats overwrite one row per stock |
| Vercel (Hobby, personal use) | 60s per function | Jobs are time-boxed; each bot command is one short call (1-2 s), only when you send it |
| GitHub Actions | Generous free minutes (unlimited for public repos) | A few minutes per day |
| Telegram | Free | 2 digests per trading day + your commands |
| TradingView / CSE / Yahoo | Unofficial endpoints, no key | One TradingView request a day; CSE about 1 request per second |
