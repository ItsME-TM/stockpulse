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
- **Whale footprints**: unusual trading in a stock an investor you follow holds (top-20 lists), or in a company tied to one of
  theirs (same group, shared directors, shared big owner), noting when no news explains it. Evening digest and Activity page.
  The CSE does not show who bought: clues to research, not proof.
- **World prices**: oil, LP gas, gold, wheat, sugar, cotton and the US dollar, in local terms, and what the moves mean
  for your stocks.
- **Foreign investor flow**: daily foreign buying minus selling for the whole market, plus the market P/E, P/BV and dividend yield.
- **Sector heatmap**: how the typical stock in each sector moved over 1 week, 1 month and 3 months, with your sectors marked.
- **Director dealings**: company directors buying or selling their own shares (CSE rule 7.7.1 announcements), per stock and
  market-wide, with "directors buying / selling" leans.
- **Whales**: follow big investors (people and their companies) through public filings: the *twenty largest shareholders* list
  in each quarterly report, director dealings and 5% stake announcements. Their holdings, what changed since the list before,
  value at today's prices, one feed of their moves, a **Big holders** card on every stock page (ownership concentration and
  free float), Telegram alerts, and evidence of whether following them paid off. Facts from filings only: the app never
  labels anyone.
- **Quality and red flags** per stock, from its report PDFs: **Piotroski F-score** (nine yes/no checks: is the business getting
  stronger?), **Altman Z** (risk of financial distress; not used for banks and insurers) and plain warnings such as "profit but no
  cash from operations", "customers owe much more while sales barely grow" or "borrowing up while profit falls". On the stock page,
  in the Risk page warnings for your holdings, and `/quality`.
- **Business groups**, built from the top-20 shareholder lists (a listed company holding 20% or more of another): how much of your
  money is in one group (John Keells, Hayleys ...), because group companies tend to move together. Risk page, stock page, `/groups`.
- **Connections** (a Sri Lankan take on Bloomberg's relationship map): how a company is tied to other listed companies: same
  business group, the same names on both boards (CSE company profiles), the same big owner in both top-20 lists, sector peers
  of a similar size, and stocks whose prices moved together over the last year. A map plus list on every stock page, *Hidden
  links between your holdings* on Risk, news at tied companies in the evening digest, and `/links HAYL`. Facts only.
- **Splits, bonus, scrip and rights issues**: record one from its announcement and your holding, chart and signals stay right
  (older prices are adjusted); a **rights issue calculator** (take up / sell the rights / do nothing, in rupees); warnings when a
  price jump looks like an unrecorded split.
- **Backtest**: replay a rule (momentum, trend, low volatility, dividend yield, or the app's own saved BUY signals) over past CSE prices with fees, a liquidity filter
  and dividends, against the ASPI.
- **Is the market cheap?**: the market P/E against its own history, and what shares earn (earnings yield) against T-bills.
- **Market breadth**: how many stocks rose vs fell, how many are above their 50- and 200-day averages, new 52-week highs vs lows
  and turnover vs its 20-day average. Shows when a few heavy shares carry the ASPI while most stocks fall. Market page, morning
  digest, `/breadth`.
- **T-bill rate fills itself in**: every morning the app reads the latest 364-day T-bill auction yield from the news headlines
  (Daily FT and Google News) and uses it everywhere you are compared with T-bills. A rate you type on Performance lasts until the next auction.
- **Worth more than a T-bill?** per stock: earnings yield and dividend yield against your T-bill rate, the price at which today's
  profit earns the T-bill rate, and the **Graham number** with the margin of safety. Stock page and `/value JKH`.
- **Results-day alerts**: when a stock you hold or watch publishes quarterly results, a plain summary (profit, revenue, EPS vs
  last year) in the next Telegram digest, and a **Latest results** card on the stock page.

**Valuation**

- **Screener** for every CSE stock: price, market cap, P/E, P/BV, EPS, book value, ROE, profit growth, dividend yield, beta,
  distance from the 52-week high, turnover. Search, filters, presets, sortable columns, "only my portfolio".
- **Key numbers** on every stock page, compared with its sector, in plain words.
- **Compare two stocks** side by side: key numbers, AI signal, returns over 1 month / 3 months / 1 year, both prices on one chart.

**Ideas and evidence**

- **Ideas worth researching**: every week, stocks where several good signs line up (cheap vs sector, strong results, directors
  buying, sector rising, AI Buy, good ROE or yield), with enough trading and no pump-and-dump flag. A list to research, not advice.
- **What happened next**: how stocks did against the ASPI 1 and 3 months after director buying/selling, strong/weak results and
  unusual activity, measured on our own CSE history. The ideas quote this evidence.
- **Signals that tune themselves**: the score's weights (chart, news, market mood) move toward what has actually predicted
  returns, and confidence is corrected to match how often signals were right. Bounded, and shown on the Accuracy page.
- Ratios come from TradingView once a day; stocks it does not cover use figures an AI reads from the company's quarterly
  report PDF (with a correction form).

**Your portfolio**

- **Portfolio** with CSV import from ATrad, value and P&L, watchlist, and a **"Coming up" calendar**: XD and payment dates with
  the dividend you will receive, AGMs, rights and scrip issues.
- **Risk view**: concentration by stock and sector, real diversification, how many days it would take to sell, market sensitivity.
- **Stress tests**: nine Sri Lankan "what ifs" (crash, rupee, interest rates, oil, election, global slowdown, IMF, tourism),
  per holding and against what you paid.
- **Your rules**: limits you set (max % per stock or sector, review at -15%, price alerts...) checked every day. Trader rules too:
  a **trailing stop** ("warn me when a holding falls 15% from its highest close since I bought", also checked on live prices),
  **RSI** oversold / overbought, and a close **crossing its 20-, 50- or 200-day average**.
- **Pre-trade check**: before you buy, the cost with fees, break-even, new weights, days to sell, rules it would break and the
  worst stress case. Add a stop price for a **position size** ("buy at most N shares so a fall to the stop costs 1% of your
  portfolio").
- **Rebalancing**: set a target % per holding; it tells you what to sell and buy to get back to it, with fees and the cash needed.
- **Live alerts during trading**: every 15 minutes from 09:30 to 14:30, your price alerts, the stop and target prices from your
  journal, and moves of 5% or more in your stocks, each sent once a day. Also **today's important CSE disclosures** straight away:
  anything about your stocks, take-over offers and "CSE asked about unusual trading" anywhere, anything naming an investor you
  follow, and 5% stake changes or director dealings in stocks they hold (each announcement once).
- **Record trades where you look**: an *I bought / I sold* form on every stock page (usual fees filled in when left blank) and
  Buy / Sell buttons on each Portfolio row; holdings, performance and the journal update together.
- **Performance**: your return against the ASPI and T-bills, measured the way funds do it.
- **Tax-year summary** (1 April - 31 March): dividends received, before tax and the 15% withheld, banked profit and fees per
  Sri Lankan tax year, with a CSV download. A record for your return, not tax advice.
- **Profit: banked vs on paper**: realized profit from sells (against what the shares really cost you), dividends and fees per
  year, and paper profit in what you hold.
- **Real returns**: your return after inflation and in US dollars.
- **Whole wealth**: FDs, T-bills, bonds, unit trusts, savings and cash next to your shares: net worth, shares vs safer money with
  a target, interest so far, and maturity reminders.
- **Dividend income plan**: the next 12 months month by month (declared + last year repeated), yield on what you paid, how
  steadily each company pays, and how far prices fall on XD day.
- **Wealth goal**: when you reach an amount (counting everything you own) at your real return, the market's and T-bills', and
  the monthly saving needed.
- **Decision journal**: your reason, target and stop for every trade, and how it went after 1, 3 and 6 months.
- **Did following the AI pay?**: the signals replayed as a paper portfolio (with fees, no hindsight) against the ASPI.
- **CSV downloads** of your trades, journal and holdings (the holdings file can be imported again), and **trade history
  import** from your broker's CSV.
- **Alerts on company numbers**: "tell me when HAYL's P/E falls to 8" or "when the dividend yield reaches 7%".

**Delivery**

- **Telegram digests** every morning and evening (with broken rules, coming dividends, new results and director dealings),
  written answer-first, one entry per stock; unusual activity is sent once, so the next digest only has what is new. Also a
  **Saturday weekly report** (your week vs the ASPI, best/worst, trades due for review, next two weeks, goal progress), live
  alerts during trading, failure alerts, and a **bot you can ask and record trades with** (`/portfolio`, `/stock JKH`,
  `/buy JKH 1000 18.50 cheap vs peers`, `/undo`...).
- **Installable on iPhone / Android**, smooth page transitions and loading states everywhere.
- **Phone friendly**: a bottom tab bar (Home, Market, Ideas, Portfolio, More) within thumb reach; "More" slides up every page and Sign out.
  Wide tables scroll sideways inside their card, charts fit the screen and can be read by dragging a finger along them.
  On a desktop every page is a tab in the header, grouped as Markets | Your money | System.
- **Dark theme** throughout (Inter font, tinted chips, blue for up and orange for down so it stays colour-blind safe).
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
| See which sectors are rising or falling | **Market** → *Sector moves*, or `/sectors` |
| See what company directors are buying or selling | **Stock page** → *Director dealings*, **Activity**, or `/directors` |
| See a company's latest quarterly results | **Stock page** → *Latest results*, or `/results`; new ones come in the digest |
| Find stocks worth researching this week | **Ideas** (`/ideas`), or `/ideas`; top 5 in the Saturday report |
| Follow a big investor and see where the filings show them | **Whales**, or `/whales` and `/whale NAME` |
| See who owns most of a company, and how freely its shares trade | **Stock page** → *Big holders* |
| Check a company for red flags | **Stock page** → *Quality and red flags*, or `/quality JKH`; your holdings' flags are on **Risk** |
| See how much of my money is in one business group | **Risk** → *By business group*, or `/groups` |
| See how a company is tied to others (group, boards, owners, peers, prices) | **Stock page** → *Connections*, or `/links HAYL` |
| Find holdings that are really one bet | **Risk** → *Hidden links between your holdings* |
| Record a split / bonus / rights issue, or work out a rights issue | **Stock page** → *Splits, bonus and rights issues* |
| Test whether a strategy would have worked | **Backtest** (`/backtest`) |
| See whether director buying, results etc. really led to gains | **Ideas** → *What happened next*, or `/evidence` |
| Know if the whole market is cheap or expensive | **Market** → *Is the market cheap?*, or `/value` |
| See if a rally is broad or carried by a few big stocks | **Market** → *Market breadth*, or `/breadth`; one line in the morning digest |
| Know if a share earns more than a T-bill | **Stock page** → *Worth more than a T-bill?*, or `/value JKH` |
| Record a buy or sale | **Stock page** → *Record a trade*, **Portfolio** → Buy / Sell, **Performance**, or `/buy` `/sell` |
| Get dividend and profit totals for my tax return | **Performance** → *Profit* → *Sri Lankan tax years*, or the *Tax years* CSV |
| Set a trailing stop or an RSI / moving-average alert | **Risk** → *Your rules* |
| Know if the app's data is still arriving | **Admin** → *App health*, `/health`; problems come in the evening digest |
| Put two stocks side by side | **Compare** (`/compare`, linked from the Screener and every stock page) |
| Spot unusual trading or disclosures | **Activity** (`/activity`), or `/activity` |
| Know my dividend dates and income | **Portfolio** → *Coming up*, or `/calendar` |
| Know how risky my portfolio is | **Risk** (`/risk`) → summary, *Worth a look*, bars, *How easily can you sell?*; or `/risk` |
| Test "what if the rupee falls / rates rise..." | **Risk** → *Stress tests*, or `/stress`, `/stress rupee` |
| Set limits for myself and get alerts | **Risk** → *Your rules*; alerts in the evening digest and `/rules` |
| Check a buy before placing it | **Risk** → *Before you buy*, or `/check JKH 1000 18.50` |
| Know how many shares to buy for my stop | **Risk** → *Before you buy* with a stop price, or `/size JKH 16` |
| Get back to my target weights | **Risk** → *Rebalance to your targets* |
| Get alerted while the market is open | Add price rules (**Risk** → *Your rules*) or a stop/target when recording a buy; alerts come every 15 min |
| Know if I beat the market and T-bills | **Performance** (`/performance`), or `/performance` |
| Record a buy / sell / dividend and my reason | **Performance** → *Record a trade* |
| Learn from my past decisions | **Performance** → *Decision journal*; due reviews come in the Saturday report |
| See profit I actually banked, dividends and fees per year | **Performance** → *Profit: banked vs on paper* |
| Plan a wealth goal | **Performance** → *Wealth goal*, or `/goal` |
| See my net worth with FDs, T-bills and savings | **Wealth** (`/wealth`), or `/wealth` |
| See my return after inflation and in dollars | **Performance** (cards under the return), or `/performance` |
| Plan my dividend income | **Portfolio** → *Dividend income*, or `/income` |
| Record a trade from my phone | Telegram `/buy`, `/sell`, `/dividend` (and `/undo`) |
| Load my broker's trade history | **Performance** → *Import trade history* |
| Get told when a stock gets cheap | **Risk** → *Your rules* → P/E, P/BV or dividend yield alert |
| Back up my data to Excel | **Performance** → CSV downloads (trades, journal, holdings); **Portfolio** → *Download my holdings* |
| Check how good the AI signals have been | **Accuracy** (`/accuracy`), whether following them beat the market (or `/aitest`), and how they tuned themselves |
| Run a job, connect the bot, check sources | **Admin** (`/admin`) |

## Telegram bot

Besides the two daily digests, you can send the bot commands. It answers from the app's own data in a second or two (no AI,
no effect on the daily AI budget). `/help` (or `/start`) lists them all; they also appear in Telegram's menu when you type `/`.

**Questions in plain words**: send any message that isn't a command (or `/ask ...`), like *why did my portfolio fall today?* or
*how are my dividends looking?*. The bot runs its own read-only commands (portfolio, performance, market, risk, rules, calendar,
plus the ones your question is about and any stock symbols you name), and the AI answers from those replies only. One question
uses one or two AI calls from the daily budget; it never records or changes anything. After deploying, press **Admin → Connect
Telegram bot** once more so `/ask` shows in the menu.

| Command | Answer |
|---|---|
| `/portfolio` | Your holdings: price, today, profit/loss, latest signal, total |
| `/stock SYMBOL` | Key numbers, signal and what they mean (`/stock JKH`; `JKH` finds `JKH.N0000`) |
| `/risk` | Concentration, real diversification, days to sell, warnings |
| `/stress [scenario]` | All stress tests, or one in detail (`/stress rupee`) |
| `/performance` | Your return vs the ASPI and T-bills |
| `/rules` | Your rules: kept or broken, with details |
| `/check SYMBOL SHARES [PRICE]` | Pre-trade check (`/check JKH 1000`; price defaults to the last price) |
| `/size SYMBOL STOP [RISK%]` | Shares to buy so a fall to your stop costs at most 1% (or RISK%) of your portfolio (`/size JKH 16`) |
| `/buy SYMBOL SHARES PRICE [stop X] [target Y] [reason]` | Record a buy; the reason goes into your journal, stop/target get live alerts (`/buy JKH 1000 18.50 stop 16 cheap vs peers`) |
| `/sell SYMBOL SHARES PRICE [reason]` | Record a sale (usual fees added) |
| `/dividend SYMBOL AMOUNT` | Record a dividend received |
| `/undo` | Remove the last trade sent from Telegram (within 30 minutes) |
| `/goal` | Your wealth goal: when you reach it at your real return, the ASPI's and T-bills' |
| `/wealth` | Net worth: shares plus FDs, T-bills, bonds, savings; what matures soon |
| `/income` | Dividend income for the next 12 months, yield on cost, steadiness |
| `/calendar` | Coming XD / payment dates and AGMs for your stocks |
| `/results` | Latest quarterly results of your stocks vs the same period last year |
| `/directors` | Director purchases and sales: your stocks, and the biggest elsewhere (30 days) |
| `/whales` | Investors you follow: where the top-20 shareholder lists show them, and their latest moves |
| `/whale NAME` | One investor you follow: every holding on file and the change vs the list before |
| `/quality [SYMBOL]` | Red flags, F-score and Altman Z from the latest report; without a symbol, one line per stock you hold |
| `/groups` | How much of your money is in one business group (from the top-20 lists) |
| `/links SYMBOL` | Connections: same group, shared directors, shared big owners, sector peers, stocks that move together (`/links HAYL`) |
| `/aitest` | Did following the AI signals beat the market? (paper portfolio, last year) |
| `/ideas` | Stocks where several good signs line up this week |
| `/evidence` | What happened next on the CSE after director buying, results and unusual activity |
| `/value [SYMBOL]` | Is the market cheap? Market P/E vs its history, earnings yield vs T-bills. With a symbol: is that share worth more than a T-bill (`/value JKH`) |
| `/breadth` | How many stocks rose vs fell, above their 50/200-day averages, new highs vs lows, turnover vs usual |
| `/market` | Today's market brief, mood and the ASPI |
| `/sectors` | Sector moves over 1 week, 1 month and 3 months |
| `/world` | World prices and which are moving |
| `/cheap` | Profitable stocks with P/E 10 or less |
| `/dividends` | Stocks with a dividend yield of 5% or more |
| `/activity` | Unusual trading in your stocks over the last 3 days |
| `/health` | Is the app working? Failed jobs, stale prices or news, AI calls left today |
| `/ask QUESTION` | A question in plain words, answered by the AI from your own app data (or just send the question) |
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
| AI | OpenRouter free models, picked automatically from OpenRouter's live list, with fallback between models |
| PDF reading | `unpdf` (quarterly reports) |
| Hosting | Vercel (free plan) |
| Scheduler | GitHub Actions |
| Notifications | Telegram bot (digests + commands), phone push (Web Push, no extra service) |
| Tests | Vitest |

---

## Setup

You need free accounts on **Supabase**, **OpenRouter**, **Vercel**, **GitHub** and **Telegram**.

### 1. Supabase (database and login)

1. Create a project at [supabase.com](https://supabase.com). Pick the region closest to you.
2. Open **SQL Editor** and run every file in `supabase/migrations/` **in order**, one at a time:
   `0001_init.sql` → `0002_macro_activity.sql` → `0003_commodity_prices.sql` → `0004_fundamentals.sql` →
   `0005_stock_ratios.sql` → `0006_performance.sql` → `0007_rules_events_flows.sql` → `0008_director_dealings.sql` →
   `0009_results_alerts.sql` → `0010_intraday_alerts.sql` → `0011_target_weights.sql` → `0012_wealth_goal.sql` →
   `0013_cost_basis.sql` → `0014_ideas_wealth.sql` → `0015_whales.sql` → `0016_quality_actions_backtest.sql` →
   `0017_speed_health_rules.sql` → `0018_connections.sql` → `0019_signal_accuracy.sql` → `0020_signal_thresholds.sql` →
   `0021_push_subscriptions.sql` → `0022_ai_models_daily.sql`.
3. Go to **Authentication → Users → Add user**, enter your email and a password, tick **Auto confirm**.
   This is a single-user app: this is your only login.
4. Go to **Project Settings → API** and copy the **URL**, the **anon** key and the **service_role** key.

### 2. OpenRouter (AI)

1. Sign up at [openrouter.ai](https://openrouter.ai) and create a key under **Keys**.
2. No need to pick models: the app picks free ones itself (see `OPENROUTER_MODELS` below).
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
| `OPENROUTER_MODELS` | Optional. Free models you prefer, tried first while they are still free (see below) |
| `CRON_SECRET` | Random string that protects `/api/jobs/*` |
| `WALLPAPER_TOKEN` | Optional. Lets the Horizon desktop wallpaper read `/api/wallpaper` (read-only: percentages and signals, no share counts or rupee values). Make one with `openssl rand -hex 32`, 32 characters at least; use a different value from `CRON_SECRET`. Change it to cut off a lost PC |
| `TELEGRAM_BOT_TOKEN` | Telegram bot token (optional: without it, no messages and no bot) |
| `TELEGRAM_CHAT_ID` | Your Telegram chat ID (the only chat the bot answers) |
| `TELEGRAM_USER_ID` | Optional. Your Supabase user id, for the bot and the digest's personal parts. Only needed with more than one user |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Optional, phone push. Make all three with `node scripts/generate-vapid-keys.mjs` |
| `VAPID_PRIVATE_KEY` | Optional, phone push. Secret, server-only |
| `VAPID_SUBJECT` | Optional, phone push. Your contact for the push services, e.g. `mailto:you@example.com` |

**How models are picked.** OpenRouter adds and removes free models all the time, so the app doesn't depend on fixed names:

- Every few hours it reads OpenRouter's live model list and keeps the models that cost nothing right now.
- It ranks them: models that can answer in JSON first, then bigger ones (not 4B/8B), then non-"thinking" ones (those are slow), then the newest.
- Before the AI work in the morning and evening runs, the `pick-models` job gives the top 8 (and the next 8 if fewer than 3 pass) a small real task (summarise two
  news items) and saves the best 3 that answered properly in `ai_models_daily`. Full-size models come first, then the fastest.
- AI jobs ask those 3 (for up to 24 hours, while they are still free). If fewer passed, models that passed in the last 3 days fill
  the places; untested ones are not used. With no usable test, or before migration 0022, they use the best 3 of the ranked list.
- Names like `~maker/model-latest` are skipped: they are a second name for a model already on the list.
- If all 3 fail it tries `openrouter/free` (OpenRouter picks any free model) as the last fallback.
- A model that answers "gone" (404, e.g. "unavailable for free") is skipped for the rest of that run.
- **Admin → LLM usage today** shows the models it is using now.

`OPENROUTER_MODELS` is optional. Leave it empty, or name models you like; they are tested first, but only while they are still free, so an old name can't break anything:

```env
OPENROUTER_MODELS=
```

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
5. **World prices**, **TradingView ratios**, **Stock stats** (repeat until `remaining: 0`) and **Dividends, AGMs & director
   dealings** (repeat until `remaining: 0`).
6. Run the rest once: **Scan activity → Scrape news → Link news → Summarize → Market brief → Analyze stocks → Notify**.
   (Or GitHub **Run workflow → full-day**, which does most of it.)
7. **Connect Telegram bot**, then send `/help` to it.
8. On **Risk → Your rules**, add your rules (and targets under *Rebalance*). On **Performance**, enter the T-bill rate, press
   **Start tracking**, enter the **inflation** rate and set a **Wealth goal**. On **Wealth**, add your FDs, T-bills and savings.
9. **Market holidays** once: saves Sri Lankan public holidays for the next 12 months, so the trading-day jobs skip them. After that a
   GitHub action does it on the 1st of each month.
10. **Top-20 shareholders (Whales)**, repeated until `remaining: 0` (reads the shareholder lists from the report PDFs; no AI).
    Then on **Whales**, add the investors you want to follow with every way the filings write their names.
11. **Price history, all stocks (backtest)**, repeated until `remaining: 0` (one year of prices for every stock, ~25 presses).
    It also feeds **Market breadth** on the Market page.
12. **Sync sectors**, repeated until `remaining: 0`: reads every company's board for **Connections** (needs `0018_connections.sql`;
    after that the daily run refreshes each board every 30 days).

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

The runs are started by **cron-job.org** (times set in Asia/Colombo time), which calls the GitHub API
(`POST /repos/<owner>/<repo>/dispatches` with `{"event_type": "morning" | "intraday" | "evening" | "saturday"}`).
`.github/workflows/scheduler.yml` maps each of these to its list of jobs. GitHub's own `schedule:` trigger is not used:
it started this repo's runs 8-10 hours late or not at all.

### Monday to Friday

| Time (SLT) | What runs | Message |
|---|---|---|
| **07:30** | **Morning run**, one job after another: World prices → Dividends, AGMs & director dealings → Scrape news → Link news → Test AI models → Summarize (overnight news) → Market brief, pre-open ("what to expect today") → **Notify (morning)**: brief, economy events, activity, new results, director dealings, dividends/AGMs this week | 📩 Morning digest (about 07:45) |
| 09:35-14:35 | **Live check every 15 minutes**: price alerts, journal stops/targets, trailing stops, moves of 5%+ in your stocks, today's important CSE disclosures (three CSE requests each) | 📩 Only when something triggers |
| **15:15** | **Evening run**, one job after another: Market data (prices, indices, foreign flow) → Scan activity → Sync sectors → TradingView ratios → Stock stats → Scrape / link today's news → Test AI models → Summarize → Analyze stocks (Buy / Hold / Sell) → Market brief (post-close) → Evaluate past signals → **Notify (evening)**: everything above + every holding explained + broken rules + new quarterly results + news at companies tied to your holdings + whale footprints + app health problems (if any) → then Read reports, Top-20 shareholder lists (Whales), new listings' history | 📩 Evening digest (usually 15:45-16:30) |

The CSE trades 09:30 to 14:30, so the morning digest arrives before the open and the evening one after the close.

### Other days

| When | What |
|---|---|
| Saturday 10:00 | **Evidence** (what happened next) → **Weekly report** (now with ideas, market value and net worth) + Cleanup (clears article text older than 90 days) + Read reports + Top-20 shareholder lists + price history for new listings | 📩 Weekly report |
| Sunday | Nothing |
| CSE holidays | Skipped automatically (`market_holidays`, filled on the 1st of each month by the **Market holidays** GitHub action). When the CSE closes on an extra day, add it to the table by hand |
| Any failure | 📩 Telegram alert with a link to the GitHub log (needs the Telegram GitHub secrets) |
| Any time | The bot answers your commands |

Late runs: the pre-open brief skips itself after 10:00 SLT and the morning digest after 12:00 SLT, so you never get a
"morning" message in the evening. If a run never comes, use **Run workflow** (below); manual runs ignore these cut-offs.
cron-job.org runs (repository_dispatch) do not add `force=1`, so CSE holidays are still skipped.
repository_dispatch runs use the workflow on the default branch. The GitHub token on cron-job.org needs **Contents: Read and write**
on this repository; when it expires the runs stop, so note its expiry date.

---

## Running jobs manually

### From GitHub

**Actions → StockPulse scheduler → Run workflow**, then pick from the dropdown:

| Choice | Runs |
|---|---|
| `full-day` | market-data → scan-activity → commodities → events → scrape-news → link-news → pick-models → summarize → market-brief → analyze-stocks → evaluate → notify |
| `news-pipeline` | scrape-news → link-news → pick-models → summarize |
| `backfill` | market-data with `backfill=1`, then `sectors=1`, each repeated until done |
| `backfill-all` | market-data with `backfill=all`: one year of prices for every stock (for the backtester) |
| `sync-sectors` | market-data with `sectors=1` |
| `stock-stats` | fundamentals with `stats=1` (CSE price statistics for the screener) |
| `read-reports` | fundamentals (quarterly report PDFs) |
| `shareholders` | top-20 shareholder lists from the report PDFs (Whales) |
| `weekly-report` | notify with `mode=weekly` (the Saturday report, any day) |
| `evidence` | the event studies (normally Saturday) |
| any single job | just that job (`ratios`, `events`, `intraday`, `commodities`, `scan-activity`, ...) |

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
| `/market` | Mood, index levels, **Market breadth**, **Is the market cheap?**, **foreign investor flow** (20-day bars, market P/E / P/BV / yield), **sector moves** heatmap, economy events and which sectors they help or hurt, top movers, brief history |
| `/world` | World prices (energy, metals, food, the dollar) in US dollars and local terms, which sectors they help or hurt, and what they mean for each of your stocks |
| `/screener` | Every CSE stock with key numbers; search, sector/board/size filters, max P/E, max P/BV, min ROE, min dividend yield, profitable only, only my portfolio, show all securities; presets; glossary |
| `/news` | All collected news with summaries; filter by stock, sentiment, impact, source and number of days |
| `/activity` | **Whale footprints**, **Director dealings** (30 days), unusual trading and company disclosures, for your stocks or the whole market, with pump-and-dump risk |
| `/whales` | **Whales**: investors you follow (add with their name variants), their holdings in the top-20 lists, change vs the list before, value now, latest moves feed, *Did following them pay off?* |
| `/ideas` | **Ideas worth researching** (cards with reasons, cautions, evidence, pre-trade and compare links) and **What happened next** evidence table |
| `/wealth` | Net worth, shares vs safer money with a target, holdings outside shares (add/remove), maturing soon |
| `/compare` | Two stocks side by side: key numbers, AI signal, returns, both prices on one chart (`/compare?a=JKH&b=HAYL`) |
| `/portfolio` | Holdings (with Buy / Sell buttons), add/remove, CSV import and download, watchlist, **Coming up** (XD / payment dates with your dividend, AGMs), **Dividend income** plan |
| `/risk` | Summary, warnings, **Before you buy** (pre-trade check + position size), **Your rules**, **Rebalance to your targets**, concentration bars, **Hidden links between your holdings**, how easily you can sell, **stress tests** |
| `/performance` | Your return vs ASPI vs T-bill (cards, chart, table), **after inflation and in US dollars**, money summary, record a trade, T-bill and inflation rates, **import trade history**, **Profit: banked vs on paper** (calendar and Sri Lankan tax years) + CSV downloads, **Wealth goal**, **decision journal**, trade history |
| `/backtest` | **Backtest**: pick a rule, how many stocks and how often to rebalance; return vs the ASPI after fees, worst fall, dividends, chart, what it bought each time, and what a backtest can't tell you. Also **Are the signals getting better?**: the old fixed signal rules vs the learned ones, learned on the older 70% of scored signals and tested on the newest 30% |
| `/accuracy` | **Did following the AI pay?** (paper portfolio vs ASPI), **How the signals tune themselves**, and how past signals performed after 1, 5 and 20 trading days |
| `/stocks/[symbol]` | **Record a trade**, price chart with past signals, compare box, today's analysis and why (in plain words), **Key numbers** vs sector (with source report and correction form), **Worth more than a T-bill?**, **Latest results**, economy exposure, unusual activity, **Quality and red flags**, **Splits, bonus and rights issues** (record, apply to your holding, rights calculator), **Director dealings**, **Big holders** (top-20 list, concentration, free float, investors you follow, business group), **Connections** (map + list), signal history, news |
| `/admin` | **App health**, LLM usage today, Run now buttons, Connect Telegram bot, source health, job runs, economy events (add/remove), news-matching aliases |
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

### Phone notifications

Push notifications reach your phone alongside Telegram:

- **Live alerts** during trading: stops, targets, your price rules, trailing stops, big moves and important CSE disclosures (one push per check, tap opens Portfolio).
- **Digest ready**: after the morning and evening digest and the Saturday weekly report go to Telegram, and when a late market brief arrives.

Setup, once:

1. Run `node scripts/generate-vapid-keys.mjs` and put the three lines in Vercel (Production), then redeploy.
2. Run `supabase/migrations/0021_push_subscriptions.sql` in the Supabase SQL Editor.
3. On iPhone, open StockPulse **from its Home Screen icon** (iPhone only allows push for installed web apps), go to
   **Admin → Phone notifications**, tap **Turn on** and allow notifications. Tap **Send a test** to check.

Each phone is switched on by itself and can pick alerts, digests or both. Without the keys or the migration the app works as before.

---

## How signals are calculated

The signal always comes from a **number**, never straight from the AI.

1. **Technical score** (−100 to +100): price vs 20/50-day averages, RSI, volume spikes, 20-day return vs the ASPI.
2. **News score** (−100 to +100): sentiment and impact of linked articles, weighted by source and relevance. Older news
   counts less (5-day half-life).
3. **Market mood** from the daily brief, and **economy exposure**: recent economy events (rates, rupee, taxes, world prices,
   foreign flow...) that help or hurt the stock's sector or the company itself.
4. **Company facts** (−100 to +100): value vs the sector (P/E, P/BV), profit growth, quality (Piotroski F-score, Altman Z),
   director buying or selling (90 days), a top-20 holder raising or cutting their stake (120 days), and unusual trading
   (accumulation and breakouts add, a possible pump-and-dump takes away). Market mood is tilted by a steady 10-day run of
   foreign buying or selling (CSE only publishes that for the whole market).
5. **Quant score** = 40% technical + 30% news + 15% market mood + 15% company facts (starting weights; the self-calibration
   moves them toward the parts that predicted returns beyond the ASPI, once that has proved itself on newer signals).
6. The AI analyst reads the inputs and may **adjust** the score by at most **±15** (scaled by how well its past nudges worked), and writes the explanation.
7. **Signal** from the final score (default levels below; the self-calibration moves the BUY and SELL levels between 10 and 40, to the lowest score where past signals beat the ASPI at least 55% of the time, STRONG = level + 30):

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

**Accuracy** (on `/accuracy`): signals are graded against the market (ASPI) over the same days. A Buy is a hit if the stock beat the ASPI, a Sell if it did worse, a Hold if it stayed close to the ASPI: within a band set by the stock's own volatility (about half its typical move over the period, 2-10%; 3% when unknown). Confidence is capped at 40% for stocks trading under Rs 1 m a day and 55% under Rs 5 m, because a few trades can move their price. The self-calibration also measures the AI nudge (formula score vs final score) per OpenRouter model: a nudge that pointed the right way keeps its size (up to 1.5x), noise shrinks toward 0, and models whose nudges helped are tried first.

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
| Live alerts | Price rules, journal stop/target (newest buy with one, per stock you still hold), trailing stops and moves of 5%+ on CSE's live last-traded price; each alert key is sent once per day (`alerts_sent`) |
| Position size | Risk budget (1% of portfolio by default) ÷ loss per share at the stop (buy and sell fees included), capped so the stock stays under your "no stock above X%" rule (or 20%) |
| Rebalancing | Target % × portfolio value − current value, in whole shares; trades under Rs 25,000 or within 1 point of the target are skipped; holdings without a target are left alone |
| Realized profit | Per sell: shares × price − fees − shares × your average cost when you sold (saved with the sell). Opening positions use what you really paid, not the start-of-tracking price |
| Wealth goal | Monthly compounding. "Your real return" and the ASPI's are yearly rates of your tracked period, shown only after 90 days |
| Following the AI | Each day: equal amounts of every stock rated BUY / STRONG BUY the evening before (cash if none), fees on what changes, dividends after tax; compared with the ASPI and with holding every analysed stock |
| Sector moves | Median % change of the sector's stocks over 5 / 21 / 63 trading days; sectors with one stock are left out |
| Director dealings | Bought value − sold value per stock; "buying" when purchases are more than twice the sales (and the other way round); market-wide lists only show nets of Rs 1 mn or more |
| Idea score | Cheap vs sector P/E (+2), strong results (+2), directors buying Rs 1 mn+ (+2), below book while profitable, ROE 15%+, yield 5%+, sector up 2%+ this month, AI Buy (+1 each); weak results (-2), directors selling, sector falling, AI Sell (-1). Needs 2+ good signs, score 4+, Rs 1 mn+ traded a day, no pump-and-dump flag |
| What happened next | Entry at the close of the trading day after the event; return over 21 / 63 trading days minus the ASPI over the same days; one case per stock, kind and month; fewer than 8 cases = "too few" |
| Self-calibration | Weights: how much each score part adds to predicting the 5-day return beyond the ASPI, all parts fitted together (newer signals count more, moves capped at 15%), blended with the defaults (at most half learned, each part 10-60%) after 60 separate cases. Learned weights are only used if they did at least as well as the defaults on newer signals they had not seen. Confidence: moved toward the actual hit rate of its band (20+ separate cases), more cases = more trust |
| Separate cases | Signals on one stock at least 5 trading days apart. Daily signals share most of their 5-day result, so a week of them counts as one |
| Signal results | Total return: splits undone, dividends (before tax) added back on the XD day. Stock and ASPI are measured over the same market days; a stock that did not trade in the period gets no grade. The last 90 days are scored again each evening, so late-recorded splits and dividends correct old results. The ASPI itself is a price index |
| Real returns | After inflation: (1 + return) / (1 + inflation over the same days) - 1, with the yearly rate you enter. In dollars: (1 + return) x (USD/LKR at start / now) - 1 |
| Market value | Market P/E percentile within the saved history (after 60 days: bottom quarter = cheap, top quarter = expensive); earnings yield = 100 / P/E, compared with your T-bill rate |
| Dividend plan | Declared dividends by payment month, plus last year's dividends a year on (unless one is already declared near that date); 15% withholding tax; XD drop = (close before XD - XD close) / dividend |
| Wealth | FD / T-bill / bond value = amount x (1 + rate x days / 365) up to maturity, before tax; other kinds = the value you enter |
| Results verdict | Profit for the period vs the same period last year: up 20%+ or back to profit = strong; down 20%+ or into a loss = weak |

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
| `market-data` | Closing prices for all stocks, market caps, ASPI and S&P SL20, foreign flow and market ratios (`market_daily`), indicators. `?backfill=1`: stock list + 1 year of history for your stocks. `?backfill=all`: 1 year of history for every stock (backtester). `?sectors=1`: sectors and boards | No |
| `scan-activity` | Unusual activity across the whole market + disclosure classifier + pump-and-dump risk | No |
| `commodities` | World prices (Yahoo Finance) + big 20-day moves as economy events + the latest 364-day T-bill yield from the auction news | No |
| `ratios` | P/E, P/BV, EPS, book value, ROE, dividend yield... for every stock from TradingView (one request; overwrites one row per stock) | No |
| `fundamentals` | `?stats=1`: CSE price statistics (52-week range, beta, shares). Default: read quarterly report PDFs for stocks TradingView misses, and always for your held/watched stocks (their lists are checked daily for results-day alerts; max 60/day). Also reads the balance sheet and cash flow for the quality scores, and re-reads your stocks' newest report once for them | Yes (default only) |
| `events` | Dividends, AGMs, rights/scrip issues and **director dealings** from CSE announcements (details fetched once per announcement) | No |
| `evidence` | Event studies on our own history (Saturdays): director dealings, results, unusual activity, top-20 stake raises and your followed investors buying, vs the ASPI → `event_studies` | No |
| `shareholders` | Reads the *twenty largest shareholders* list from the newest two quarterly report PDFs of every stock (no AI), saves `shareholder_snapshots` and what changed (`holder_moves`); fetches report lists for stocks the fundamentals job skips | No |
| `intraday` | Live price check during trading hours: price rules, journal stops/targets, trailing stops, big moves; Telegram only when something new triggers | No |
| `scrape-news` | Read RSS feeds, Google News per stock, CSE announcements. Skips duplicates | No |
| `link-news` | Match articles to your stocks / the market, fetch full text, drop irrelevant ones | No |
| `pick-models` | Tests OpenRouter's free models with a small task and saves the best three for the AI jobs that follow (`ai_models_daily`) | Yes (up to 16 calls) |
| `summarize` | Summaries, sentiment, impact, economy factors (5 articles per AI call) | Yes |
| `market-brief` | Market summary and mood. `?mode=pre` for the pre-open brief | Yes |
| `analyze-stocks` | Buy / Hold / Sell per holding (one stock per AI call) | Yes |
| `evaluate` | Score past signals after 1, 5 and 20 trading days, then re-learn the score weights, confidence and AI-nudge size per model (`scoring_calibration`), all graded against the ASPI | No |
| `notify` | Telegram digest. `?mode=morning` for the morning one, `?mode=weekly` for the Saturday report | No |
| `holidays` | Sri Lankan public holidays from this month to 12 months ahead → `market_holidays`: the Central Bank's yearly list, or Google's calendar for a year it has not published. Only adds missing dates | No |
| `cleanup` | Clear article text older than 90 days (keeps summaries) and delete job-run logs older than 180 days | No |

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
| `stocks` | CSE stock list (symbol, name, sector, board, market cap, news aliases, business summary, profile refresh date) | 0001, 0002, 0004, 0016, 0018 |
| `holdings` | Your holdings (quantity, average cost, target %) | 0001, 0011 |
| `watchlist` | Stocks you watch but don't hold | 0001 |
| `price_daily` | Daily open/high/low/close/volume per stock | 0001 |
| `index_daily` | Daily ASPI and S&P SL20 values | 0001 |
| `indicators_daily` | Computed indicators per stock per day (incl. the 200-day average) | 0001, 0017 |
| `news_articles` / `article_stock_links` / `article_summaries` | Collected news, which stock it is about, AI summary | 0001 |
| `stock_analysis` | Daily signal, scores, confidence and explanation per stock | 0001 |
| `market_brief` | Daily market summary and mood | 0001 |
| `prediction_outcomes` | How each signal performed later | 0001 |
| `job_runs` / `llm_usage` | Job log, AI calls per day | 0001 |
| `market_holidays` | CSE holidays (holiday_date, name) | 0001 |
| `market_events` | Economy events (factor, direction, source: AI, admin, price, flow) | 0002 |
| `activity_signals` | Unusual activity and disclosures with risk level | 0002 |
| `commodity_prices` | World price closes | 0003 |
| `stock_stats` | CSE price statistics per stock (one row each) | 0004 |
| `financial_reports` / `stock_fundamentals` | Quarterly report PDFs, figures read from them (incl. balance sheet and cash flow for the quality scores), the resulting EPS/book value; `alerted_at` = results sent to Telegram | 0004, 0009, 0016 |
| `stock_ratios` | TradingView ratios per stock (one row each, overwritten daily) | 0005 |
| `transactions` | Your trades (opening, buy, sell, dividend, split) with reason, target, stop, cost basis and source (app / telegram / import) | 0006, 0007, 0013, 0014, 0016 |
| `user_settings` | Your T-bill rate, wealth goal, target % in shares, inflation rate | 0006, 0012, 0014 |
| `user_rules` | Your rules (limits, price / P/E / yield alerts, trailing stop, RSI, moving-average crosses) | 0007 |
| `corporate_events` | Dividends, AGMs, rights/scrip issues | 0007 |
| `market_daily` | Market-wide foreign purchases/sales and market P/E, P/BV, yield | 0007 |
| `director_dealings` | Director share purchases/sales per CSE announcement (who, own account or related party, shares, value, trades) | 0008 |
| `event_studies` | What happened next after each kind of event (cases, typical return vs ASPI, share that beat it) | 0014 |
| `scoring_calibration` | Learned score weights, confidence corrections, AI-nudge stats per model and BUY / SELL levels (one row) | 0014, 0019, 0020 |
| `other_assets` | Your FDs, T-bills, bonds, unit trusts, savings, cash | 0014 |
| `whales` | Investors you follow, with the ways filings write their names (private to you) | 0015 |
| `shareholder_snapshots` | Top-20 shareholder lists from quarterly reports: rank, name as printed, cleaned name, shares, % | 0015 |
| `holder_moves` | What changed between two lists of a company: new, increased, cut, left the top 20 | 0015 |
| `share_actions` | Splits, consolidations, bonus, scrip and rights issues per stock (ratio, ex-date, rights price), entered from announcements | 0016 |
| `share_action_applied` | Which of those you applied to your holding (so none is applied twice) | 0016 |
| `company_directors` | Each company's board from its CSE profile (name, role, matching key: initials + surname) for Connections | 0018 |
| `ai_models_daily` | The free AI models that passed the latest test (up to 3 a day) and each model's test result | 0022 |
| `alerts_sent` | Live alerts already sent today (so each goes out once); jobs only | 0010 |
| `push_subscriptions` | Phones with notifications on: push address and keys, and whether each gets alerts and / or digests (private to you) | 0021 |

---

## Project structure

```
app/
  page.tsx                 Dashboard
  market/ world/ screener/ ideas/ compare/ news/ activity/ whales/ portfolio/ risk/ performance/ wealth/ accuracy/ admin/ login/ stocks/[symbol]/
  api/jobs/<job>/route.ts  Scheduled job routes
  api/telegram/route.ts    Telegram bot webhook (commands)
  api/wallpaper/route.ts   Read-only feed for the Horizon desktop wallpaper
  api/export/route.ts      CSV downloads (trades, journal, holdings) of the signed-in user's data
  layout.tsx template.tsx loading.tsx   Shell and navigation, page-enter animation, loading skeleton (+ one per page)
  manifest.ts icon.tsx apple-icon.tsx   Installable app (PWA) files
components/                Cards, charts (PriceChart, ReturnsChart), KeyNumbersCard, ResultsCard, DirectorDealingsCard,
                           ComingUpCard, BigHoldersCard, ForeignFlowCard, SectorHeatmap, AiSimulationCard, NavLinks, NavigationProgress,
                           Skeletons, SubmitButton, FilterSubmitButton, AutoSubmitCheckbox, FlashMessage, BackLink
  risk/ performance/       RulesPanel, PreTradePanel, RebalancePanel, JournalSection, ProfitSummary, GoalSection
lib/
  sources/                 cse.ts (CSE), tradingview.ts, yahoo.ts, rss.ts, google-news.ts
  scraping/ matching/      Polite fetcher, text extraction, article-to-stock matching
  indicators/ scoring/     Indicators, scores, signal thresholds, accuracy, "following the AI" simulation
  macro/                   Economy factors and their sector/company effects
  activity/                Unusual activity detection and pump-and-dump risk
  commodities/             World price catalogue and trends
  fundamentals/ pdf/       Screener rows, filters, key-number explanations, report reading, results summary, compare
  risk/                    Portfolio risk, stress scenarios, pre-trade check, position sizing, rebalancing
  rules/                   Personal rules and the daily check
  performance/             Trades on holdings, time-weighted return, decision journal, realized profit, wealth goal
  events/ directors/       Dividend / AGM calendar, director dealings
  alerts/                  Live (intraday) alert checks
  ideas/ evidence/         Weekly idea list, "what happened next" studies
  holidays/                Reads the public holiday lists
  wealth/                  Net worth, other holdings, maturities
  whales/                  Top-20 list reader, name cleaning and matching, list changes, holdings, ownership concentration
  quality/ groups/         F-score, Altman Z and red flags; business groups from the top-20 lists
  actions/ backtest/       Splits / bonus / rights maths and price adjustment; the strategy backtester
  market/                  Foreign flow summary, sector heatmap
  export/                  CSV writer
  telegram/                Bot commands, replies, webhook setup
  notify/                  Telegram digest, Saturday weekly report, plain-language explanations
  llm/ jobs/ db/           OpenRouter client and prompts, job runner and deadline, Supabase clients and queries
  portfolio/ dates.ts      CSV parser, symbol lookup, Sri Lanka time helpers
supabase/migrations/       Database schema (0001-0022)
scripts/call-job.sh        Calls a job until remaining = 0 (used by GitHub Actions)
.github/workflows/         Scheduler
tests/                     Unit tests
middleware.ts              Sends signed-out visitors to /login (job routes and the bot webhook excluded)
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
| Coming up / `/calendar` is empty | Run **Dividends, AGMs & director dealings** until `remaining: 0` |
| Director dealings empty | Same job. The whole market's history builds from today; your held/watched stocks get the last year at once |
| No results alert | Results are read after the close (16:45) and sent in the next digest. Only reports CSE received in the last 30 days count; check the stock page's *Key numbers* report status |
| No live alerts | They only run 09:30-14:30 on trading days and only send when something new triggers. Test with Admin → **Check live prices now** |
| Rebalance plan says nothing to do | Every target is within 1 point or the trade would be under Rs 25,000 |
| Ideas page is empty | Needs ratios (TradingView job), a few weeks of prices for the sector moves, and turnover data. "No stock has enough good signs" is also a real answer |
| *What happened next* says too few cases | It needs saved events with 1-3 months of prices after them; it fills in over the first months |
| Weights on Accuracy still the defaults | They only start to move after 60 scored signals |
| A page errors after updating | Run `0014_ideas_wealth.sql` (trades also need it: they save where they came from), `0015_whales.sql` (Whales, Big holders), `0016_quality_actions_backtest.sql` (quality, splits, backtest) and `0017_speed_health_rules.sql` (faster pages, SMA200, trailing stops) and `0018_connections.sql` (company boards for Connections) |
| Quality card says "not enough figures" | The report was read before balance sheets were asked for. Your stocks' newest reports are re-read by the fundamentals job (3 per run); other stocks fill in as new reports come out |
| Backtest says only a few stocks have history | Run Admin → **Price history, all stocks (backtest)** until `remaining: 0` |
| Connections shows no shared directors | Run Admin → **Sync sectors** until `remaining: 0` (after `0018_connections.sql`). A shared director is a name match (initials + surname); common surnames need three initials, so some real links are left out on purpose |
| Market breadth card is empty | Same: it needs every stock's price history (Admin → **Price history, all stocks**) |
| SMA200 or a 200-day rule shows nothing | Needs `0017_speed_health_rules.sql` and about 200 trading days of prices for that stock |
| Evening digest says a job never finished | It was cut off at Vercel's 60-second limit; it usually catches up on the next run. If it repeats every day, check its log on Admin |
| Whales / Big holders empty | Run Admin → **Top-20 shareholders (Whales)** until `remaining: 0`. Scanned (image-only) reports have no text to read; some companies only print the list in the annual report |
| An investor you follow shows nothing | Add the ways filings write the name: initials (`W.D.D. Perera`), with the company names they hold through. A single common surname is ignored on purpose |
| "Did following the AI pay?" is short | It replays the signals saved so far; give it a few months |
| Foreign flow card empty | Fills from the next trading day's market-data run; CSE gives only today and yesterday, so history builds day by day |
| Performance shows nothing | Press **Start tracking** on `/performance` (needs holdings first) |
| The bot does not answer | Run **Connect Telegram bot** on the deployed site, check `TELEGRAM_CHAT_ID` is your chat, then send `/help` |
| Bot says it does not know whose portfolio | More than one user has holdings: set `TELEGRAM_USER_ID` in Vercel |
| GitHub manual run says `skipped: non-trading day` | The run used an old workflow. Use **Run workflow** (not Re-run) on the latest commit |
| LLM usage bar shows the wrong limit | The limit is set in code: `DAILY_BUDGET` in `lib/llm/budget.ts` |
| `all models failed` | Every free model was busy or rate-limited (or the daily free limit is used up). Wait and run the job again; Admin shows the models tried |
| `404 ... unavailable for free` | That model stopped being free. Nothing to do: it is skipped and dropped at the next list refresh |
| `<model> -> timed out after 40s` | That model was too slow this time. If it keeps happening, name a faster free model in `OPENROUTER_MODELS` |
| A news source shows **stale** on `/admin` | Its feed URL changed or blocks requests. Update or remove it in `lib/sources/rss.ts` |
| No Telegram message | Check `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` in Vercel, and that you pressed **Start** in the bot |
| `401` from a job route | `CRON_SECRET` differs between GitHub and Vercel |
| Pages feel slow | Vercel runs in the US by default. Set the region next to your Supabase project in a `vercel.json` file: `"regions": ["bom1"]` for Mumbai (ap-south-1), `["sin1"]` for Singapore (ap-southeast-1). Also run `0017_speed_health_rules.sql` (indexes) |

---

## Limits and costs

Everything runs on free plans.

| Service | Free limit | This app's use |
|---|---|---|
| OpenRouter | ~50 free-model requests/day, ~1,000/day after a one-time $10 credit purchase; ~20/minute | About 50 to 100 calls on a normal day for ~20 holdings, plus up to 60 report reads. App cap: 600/day (report reading stops at 450 to leave room) |
| Supabase | 500 MB database | Article text is cleared after 90 days; ratios and stats overwrite one row per stock. Whole-market data is cached for 10 minutes (cleared by the jobs), so page visits read far less |
| Vercel (Hobby, personal use) | 60s per function | Jobs are time-boxed; each bot command is one short call (1-2 s), only when you send it |
| GitHub Actions | Unlimited for public repos; 2,000 minutes/month for private ones | About 23 runs per trading day (21 of them the 15-minute live check, ~1 minute each, plus one morning and one longer evening run): roughly 550 minutes/month. Fine for a public repo; for a private one it fits, but drop the live check to every 30 minutes (`7,37` instead of `7,22,37,52` in the scheduler, in both the cron line and its case entry) if you run other workflows |
| Telegram | Free | 2 digests per trading day, a Saturday report, live alerts when triggered, your commands |
| TradingView / CSE / Yahoo | Unofficial endpoints, no key | One TradingView request a day; CSE about 1 request per second, plus one request per live check |
