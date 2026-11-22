# StockPulse LK — Project Plan

**A personal web app that collects Sri Lankan market and company news every day, summarizes it with free AI models, and suggests a buy, hold or sell signal for each stock you hold on the CSE (Colombo Stock Exchange).**

> ⚠️ **Disclaimer (show this in the UI too):** The signals are AI-generated research aids, not financial advice. Free LLMs can be wrong or hallucinate. Treat every "Buy/Sell" as a prompt to do your own checking. You place the trades yourself in ATrad.

---

## 1. Goals

| # | Goal | What "done" looks like |
|---|------|------------------------|
| G1 | Collect data every day without manual work | Scheduled jobs pull prices and news on every trading day |
| G2 | Show news that affects the **overall market** | A daily market brief (ASPI, S&P SL20, CBSL policy, LKR, macro, politics) |
| G3 | Show news for **each of your stocks** | Per-stock news timeline with a short summary of each article |
| G4 | Predict where each stock is heading | A daily signal (Strong Buy → Strong Sell), a confidence score, the reasons and the risks |
| G5 | Keep everything in a database | All raw articles, summaries, prices, signals and job logs stored in Supabase |
| G6 | Check whether the predictions work | An accuracy scorecard that compares past signals with what the price actually did |

**Out of scope for v1:** placing trades automatically, logging in to ATrad automatically, and intraday or real-time trading.

---

## 2. Constraints that shape the design

These limits decide most of the architecture, so they come first.

| Constraint | Effect on the design |
|---|---|
| **Vercel Hobby cron runs at most once a day**, and it can fire any time inside the scheduled hour | Use an **external free scheduler** (cron-job.org or GitHub Actions) to call the API routes. Vercel's own cron is only a backup. |
| **Vercel function time limit** (short on Hobby) | Break the pipeline into **small idempotent steps**, each its own endpoint. No single call does all the work. |
| **OpenRouter `:free` models: 20 requests/min, 50 requests/day.** The daily limit rises to **1,000/day** once you have bought $10 of credits at any point (one time, permanent). Failed calls also count toward the limit. | **Batch** several articles or stocks into one LLM call, run cheap filtering *before* any LLM call, and cache results. The $10 top-up is **strongly recommended** (see §7). |
| **CSE has no official public API**, but cse.lk runs on an undocumented JSON API at `https://www.cse.lk/api/*` (POST requests) | Use those endpoints politely: low request rate, browser-like headers, and caching. Expect them to change and wrap them in one adapter module. |
| **ATrad has no public API** | You enter holdings by hand or import a CSV in the app. Never store your ATrad password. |
| **CSE trading hours:** about 09:30–14:30 SLT, Monday to Friday | Schedule the main analysis after the market closes, plus a short news refresh before it opens. |

---

## 3. Tech stack (all free tier)

| Layer | Choice | Why |
|---|---|---|
| Framework | **Next.js 15 (App Router) + TypeScript** | UI and serverless API routes in one project |
| Hosting | **Vercel Hobby** | Free, deploys with git push, fine for personal use |
| Database and auth | **Supabase** (Postgres + Auth + RLS) | Free tier, SQL, row-level security, optional pgvector |
| Scheduler | **cron-job.org** (primary) or **GitHub Actions `schedule`** | Free, can run several times a day, calls your endpoints with a secret header |
| LLM | **OpenRouter `:free` models** (OpenAI-compatible API) | Free; keep a fallback list of 2–3 models |
| Scraping | `fetch` + **cheerio** for HTML, **rss-parser** for feeds, `@mozilla/readability` + `jsdom` to extract article text | Light enough for serverless. Avoid headless Chrome unless a site requires it. |
| Indicators | `technicalindicators` (npm) | RSI, MACD, SMA/EMA, Bollinger bands, ATR |
| Charts | **Recharts** or **lightweight-charts** (TradingView, free) | Price chart with signal markers |
| UI | **Tailwind CSS + shadcn/ui** | Fast and clean |
| Validation | **zod** | Validates LLM JSON output and scraped data |
| Notifications (optional) | **Telegram Bot API** or **Resend** (email, free tier) | Daily digest on your phone |

---

## 4. Architecture

```
          ┌──────────────────── cron-job.org / GitHub Actions ─────────────────────┐
          │  (each call carries header: x-cron-secret: <CRON_SECRET>)               │
          ▼                                                                          │
 ┌─────────────────────────── Next.js on Vercel (API routes) ──────────────────────┐ │
 │ 1. /api/jobs/market-data     → CSE API: prices, indices, trade summary          │ │
 │ 2. /api/jobs/scrape-news     → RSS + HTML sources + CSE announcements           │ │
 │ 3. /api/jobs/link-news       → match articles to stocks (rules, no LLM)         │ │
 │ 4. /api/jobs/summarize       → LLM: batch summaries + sentiment                 │ │
 │ 5. /api/jobs/analyze-stocks  → indicators + news digest → LLM signal per stock  │ │
 │ 6. /api/jobs/market-brief    → LLM: overall market summary and outlook          │ │
 │ 7. /api/jobs/evaluate        → score old predictions against actual prices      │ │
 │ 8. /api/jobs/notify          → Telegram / email digest                          │ │
 └───────────────┬─────────────────────────────────────────────────┬───────────────┘ │
                 ▼                                                 ▼                 │
        ┌─────────────────┐                               ┌──────────────────┐       │
        │   Supabase DB   │◄──────── reads ───────────────│  Next.js UI      │       │
        │ (Postgres, RLS) │                               │  (your browser)  │       │
        └─────────────────┘                               └──────────────────┘       │
                 ▲                                                                   │
                 └───────── OpenRouter (free LLMs) ◄── called by steps 4–6 ──────────┘
```

**Rules every job follows:**
- **Idempotent:** running a step twice does no harm (upsert on unique keys such as `url_hash` and `(stock_id, date)`).
- **Resumable:** each step processes a batch of at most N items, marks them done, and returns `{ remaining: n }`. The scheduler, or a self-chaining call, runs it again until `remaining = 0`.
- **Logged:** every run writes a row to `job_runs` (start, end, status, items, errors, LLM calls used).

---

## 5. Data sources

### 5.1 Market and price data: CSE JSON API
Base URL: `https://www.cse.lk/api/` (POST, form-encoded, browser-like `User-Agent`, `Origin` and `Referer` headers).

| Endpoint (known, unofficial) | Use |
|---|---|
| `allSecurityCode` | Master list of symbols (e.g. `JKH.N0000`) and IDs |
| `companyInfoSummery` (param `symbol`) | Last price, change, high/low, volume, market cap, 52-week range |
| `tradeSummary` | Daily summary of every traded security, saved as an end-of-day snapshot |
| `todaySharePrice` | Today's prices |
| `topGainers` / `topLooses` / `mostActiveTrades` | Market mood and breadth |
| `aspiData` / `snpData` (or the market summary endpoint) | ASPI and S&P SL20 index levels |
| `companyChartDataByStock` (params `stockId`, `period`) | Price history used for the indicators |
| Announcement endpoints (financial reports, corporate disclosures, dividends) | **The most important per-stock "news"**: earnings, dividends, rights issues, director dealings |

> Wrap all of these in `lib/sources/cse.ts` so that if CSE changes an endpoint you fix it in one place. Cache the responses. Do not poll during trading hours more often than you need.

### 5.2 News sources (start with RSS, use HTML scraping only where there is no feed)

| Source | Type | Covers |
|---|---|---|
| CSE announcements and disclosures | CSE API | Company-specific official news (**highest weight**) |
| **Google News RSS** per company: `https://news.google.com/rss/search?q="John Keells"+when:7d&hl=en-LK&gl=LK&ceid=LK:en` | RSS | Per-stock news gathered from many outlets for free |
| EconomyNext | RSS/HTML | Markets, CBSL, macro |
| Daily FT (ft.lk) | RSS/HTML | Business and company news |
| Daily Mirror (Business) | RSS/HTML | Business news |
| Sunday Times (Business Times) | HTML | Weekly analysis |
| Lanka Business Online (LBO) | RSS/HTML | Markets |
| Ada Derana Biz / Newswire | RSS/HTML | Breaking news, politics |
| **CBSL press releases** | HTML | Policy rates, inflation, FX reserves, exchange rate |
| Global context (optional) | API/RSS | Brent oil, USD/LKR, US rates, regional markets |

**Polite-scraping checklist:** respect `robots.txt`, about 1 request per second per domain, set a `User-Agent`, store only extracted text and the URL (not whole pages), use ETag / `If-Modified-Since` where available, and **always link back to the source** in the UI.

---

## 6. Database schema (Supabase / Postgres)

```sql
-- Stocks and portfolio ---------------------------------------------
create table stocks (
  id            bigint primary key,          -- CSE security id
  symbol        text unique not null,        -- e.g. JKH.N0000
  name          text not null,               -- John Keells Holdings PLC
  sector        text,                        -- GICS sector
  aliases       text[] default '{}',         -- ["John Keells","JKH","Keells"] used for news matching
  is_active     boolean default true
);

create table holdings (                      -- what you own (from ATrad, entered by hand or CSV)
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references auth.users not null,
  stock_id      bigint references stocks not null,
  quantity      numeric not null,
  avg_cost      numeric not null,
  bought_on     date,
  notes         text,
  unique (user_id, stock_id)
);

create table watchlist (                     -- stocks you don't own but want to track
  user_id uuid references auth.users, stock_id bigint references stocks,
  primary key (user_id, stock_id)
);

-- Market data ------------------------------------------------------
create table price_daily (                   -- one row per stock per trading day
  stock_id bigint references stocks, trade_date date,
  open numeric, high numeric, low numeric, close numeric,
  volume bigint, turnover numeric, trades int,
  primary key (stock_id, trade_date)
);

create table index_daily (                   -- ASPI, S&P SL20
  index_code text, trade_date date, value numeric, change_pct numeric,
  turnover numeric, foreign_net numeric,      -- foreign net buy/sell if available
  primary key (index_code, trade_date)
);

create table indicators_daily (              -- computed, not scraped
  stock_id bigint, trade_date date,
  sma20 numeric, sma50 numeric, ema12 numeric, ema26 numeric,
  rsi14 numeric, macd numeric, macd_signal numeric,
  bb_upper numeric, bb_lower numeric, atr14 numeric,
  vol_ratio_20d numeric,                       -- today's volume / 20-day average
  pct_from_52w_high numeric, pct_from_52w_low numeric,
  primary key (stock_id, trade_date)
);

-- News -------------------------------------------------------------
create table news_articles (
  id            uuid primary key default gen_random_uuid(),
  url           text not null,
  url_hash      text unique not null,         -- sha256 of the normalized URL, used for dedupe
  content_hash  text,                         -- catches the same story syndicated at different URLs
  source        text not null,                -- 'cse_announcement' | 'economynext' | 'google_news' ...
  source_weight numeric default 1.0,          -- official CSE disclosure = 1.5, rumor blog = 0.5
  title         text not null,
  published_at  timestamptz,
  fetched_at    timestamptz default now(),
  body_text     text,                         -- extracted text (truncated to about 8k characters)
  scope         text default 'unknown',       -- 'market' | 'company' | 'sector' | 'irrelevant'
  status        text default 'new'            -- 'new' → 'linked' → 'summarized' | 'skipped'
);

create table article_stock_links (           -- many-to-many: one article can affect several stocks
  article_id uuid references news_articles on delete cascade,
  stock_id   bigint references stocks,
  match_type text,                            -- 'symbol' | 'alias' | 'sector' | 'llm'
  relevance  numeric,                         -- 0..1
  primary key (article_id, stock_id)
);

create table article_summaries (
  article_id   uuid primary key references news_articles on delete cascade,
  summary      text not null,                 -- 2–3 sentences
  sentiment    numeric not null,              -- -1 (very bad) .. +1 (very good)
  impact       text,                          -- 'low' | 'medium' | 'high'
  horizon      text,                          -- 'short' | 'medium' | 'long'
  key_points   jsonb,                         -- ["Q3 profit +40% YoY", ...]
  model        text,
  created_at   timestamptz default now()
);

-- Analysis and predictions -------------------------------------------
create table stock_analysis (
  id              uuid primary key default gen_random_uuid(),
  stock_id        bigint references stocks,
  analysis_date   date not null,
  signal          text not null,              -- 'STRONG_BUY'|'BUY'|'HOLD'|'SELL'|'STRONG_SELL'
  confidence      numeric,                    -- 0..1
  quant_score     numeric,                    -- deterministic score (§8) before the LLM
  final_score     numeric,                    -- -100..+100 after the LLM adjustment
  news_summary    text,                       -- "what happened" digest
  outlook         text,                       -- reasoning
  bull_points     jsonb, bear_points jsonb, risks jsonb,
  action_for_holder text,                     -- e.g. "Hold; consider trimming above 210"
  action_for_new_buyer text,                  -- e.g. "Wait for a pullback to 185–190"
  support numeric, resistance numeric,
  inputs_snapshot jsonb,                      -- exact numbers and article ids the LLM saw (for audit)
  model           text,
  created_at      timestamptz default now(),
  unique (stock_id, analysis_date)
);

create table market_brief (
  brief_date   date primary key,
  headline     text,
  summary      text,                          -- overall market news digest
  mood         text,                          -- 'bullish'|'neutral'|'bearish'
  mood_score   numeric,
  drivers      jsonb,                         -- [{factor:"CBSL held rates", effect:"+"}]
  sectors_to_watch jsonb,
  model        text,
  created_at   timestamptz default now()
);

create table prediction_outcomes (           -- how good were the signals?
  analysis_id  uuid references stock_analysis primary key,
  ret_1d numeric, ret_5d numeric, ret_20d numeric,
  aspi_ret_5d numeric,                        -- benchmark
  hit_5d boolean, hit_20d boolean,            -- did the direction match the signal?
  evaluated_at timestamptz
);

-- Ops -------------------------------------------------------------
create table job_runs (
  id uuid primary key default gen_random_uuid(),
  job text, started_at timestamptz default now(), finished_at timestamptz,
  status text, items_processed int, llm_calls int, error text
);

create table llm_usage (day date primary key, calls int default 0);  -- enforces the daily budget
```

**Security:** turn on RLS for every table. `holdings` and `watchlist` are limited to `auth.uid() = user_id`. Shared tables (prices, news, analysis) are readable by authenticated users and writable only by the service role. The service-role key is used **only** in server routes.

**Retention:** keep `body_text` for 90 days, then null it out to stay within the 500 MB free tier. Keep summaries and analyses permanently, since they are small.

---

## 7. LLM strategy (OpenRouter free)

### 7.1 Budget math (the most important part)
Example: **15 stocks held + 5 on the watchlist = 20 stocks**, about 60 new articles a day.

| Step | Without batching | With batching |
|---|---|---|
| Article summaries (60) | 60 calls | **6 calls** (10 articles per call) |
| Stock analysis (20) | 20 calls | **5 calls** (4 stocks per call) or 20 calls if you want better quality |
| Market brief | 1 | 1 |
| Retries (about 20%) | ~16 | ~3 |
| **Total per day** | **~97 ❌ (over 50)** | **~15–30 ✅** |

**Recommendation:** buy $10 of OpenRouter credits **once**. That permanently raises the free-model limit to 1,000/day, so you can analyze one stock per call (better quality) and still have room for retries and re-runs. Until then, use batching.

### 7.2 Cost-saving rules
1. **Filter before the LLM:** drop articles that match no stock alias and no market keyword list (`CBSL`, `ASPI`, `policy rate`, `IMF`, `budget`, `rupee`, `tax`, `inflation`, `election`, ...).
2. **Dedupe** by `url_hash` and `content_hash`, so the same story from five outlets is summarized once.
3. **Summarize each article once** and reuse the summary in every later analysis. Never resend old article text.
4. **Daily budget guard:** `llm_usage` is checked before each call. When it reaches the limit, stop and continue on the next run.
5. **Model fallback list** (free models change often, so fetch `/api/v1/models` weekly and keep the IDs in env/config): try model A, then B, then C on a 429 or 5xx, with exponential backoff and `Retry-After`.
6. **Always request JSON** and validate it with zod. If it is invalid, make one repair retry, then mark the item failed.

### 7.3 Prompt contracts

**A. Batch article summarizer:** input is up to 10 articles (title, source, date, first ~1,500 characters) plus the list of tracked stocks.
```json
[{ "article_id": "...", "summary": "2-3 sentences",
   "scope": "market|company|sector|irrelevant",
   "stocks": ["JKH.N0000"], "sentiment": -1.0..1.0,
   "impact": "low|medium|high", "horizon": "short|medium|long",
   "key_points": ["..."] }]
```

**B. Stock analyst:** see §8 for what goes in.
```json
{ "symbol": "JKH.N0000", "signal": "BUY", "confidence": 0.62,
  "score_adjustment": -15..+15,
  "news_summary": "...", "outlook": "...",
  "bull_points": ["..."], "bear_points": ["..."], "risks": ["..."],
  "action_for_holder": "...", "action_for_new_buyer": "...",
  "support": 182.0, "resistance": 210.0 }
```

**C. Market brief:** input is index data, breadth, foreign flow, and the market-scope summaries from the last 3 days. Output is `headline`, `summary`, `mood`, `drivers[]` and `sectors_to_watch[]`.

**System-prompt guardrails:** "Use ONLY the data provided. Do not invent numbers. If the evidence is weak or conflicting, return HOLD with low confidence. Mention when news coverage is thin."

---

## 8. Prediction method: how much news, and which numbers

The LLM should **not** be the only decision maker. Use a **hybrid**: a deterministic quant score, then a bounded LLM adjustment, then the final signal. This keeps results stable from day to day and makes them auditable.

### 8.1 How much news to use: a tiered, time-decayed window

| Window | What gets sent to the LLM | Why |
|---|---|---|
| **Last 3 days** | Full summaries + key points of every linked article (max 8, highest relevance × impact first) | Drives the short-term move |
| **Days 4–14** | Summaries only, max 6, high/medium impact only | Recent context |
| **Days 15–90** | Only **high-impact** items (earnings, dividends, rights issues, major contracts, regulatory events), max 4 | Structural story |
| **Previous analyses** | The last 3 `stock_analysis` rows (signal + one-line outlook) | Continuity, so the signal doesn't swing randomly |
| **Market brief** | Today's and yesterday's market mood + drivers | Macro backdrop |

**News sentiment score** (computed in code, not by the LLM):
```
weight_i = source_weight × relevance × impact_weight(low=0.5, med=1, high=2) × 0.5^(age_days / 5)
news_score = Σ(weight_i × sentiment_i) / Σ(weight_i)                  → range -1..+1
coverage   = Σ weight_i       (low coverage → lower confidence)
```
The half-life is 5 days. Tune it later using the accuracy scorecard (§10).

### 8.2 Stock numbers to include (from `price_daily` + `indicators_daily`)
- Last close, 1-day / 5-day / 20-day / 60-day % change
- SMA20 and SMA50 position (price above/below, golden or death cross)
- RSI(14) (overbought > 70, oversold < 30)
- MACD vs its signal line
- Volume ratio vs the 20-day average (is there a volume spike?)
- Distance from the 52-week high and low
- ATR(14), used for volatility-based support/resistance
- P/E, dividend yield, market cap (from `companyInfoSummery` if available)
- **Your position:** avg cost, unrealized P&L %, holding period (so "sell" advice considers your situation)
- Relative strength vs ASPI over 20 days

### 8.3 Quant score (−100 to +100)
```
technical_score = weighted mix of: trend (SMA), momentum (RSI, MACD), volume confirmation, RS vs ASPI
quant_score     = 0.45 × technical_score + 0.35 × (news_score × 100) + 0.20 × (market_mood × 100)
final_score     = clamp(quant_score + LLM.score_adjustment(±15), -100, 100)

signal: ≥ +50 STRONG_BUY | ≥ +20 BUY | -20..+20 HOLD | ≤ -20 SELL | ≤ -50 STRONG_SELL
confidence: based on |final_score|, news coverage and data freshness; capped at 0.5 if fewer than 2 articles in 14 days
```
The weights are starting guesses. §10 explains how to calibrate them.

### 8.4 "Good to buy today?" logic
Show two separate recommendations, because the right action depends on whether you already own the stock:
- **If you hold it:** Hold / Add / Trim / Exit, taking your avg cost and P&L into account.
- **If you don't hold it:** Buy now / Wait for a pullback to X / Avoid.

---

## 9. Daily schedule (Sri Lanka time, UTC+5:30, trading days)

| SLT | Job | Notes |
|---|---|---|
| 07:30 | `scrape-news` → `link-news` → `summarize` | Overnight and morning news |
| 08:15 | `market-brief` (pre-open) | "What to expect today" |
| 08:30 | `notify` | Morning digest to Telegram/email |
| 15:15 | `market-data` | End-of-day prices after the 14:30 close |
| 15:30 | `scrape-news` → `link-news` → `summarize` | Same-day news |
| 16:00 | compute indicators → `analyze-stocks` | Main signal run |
| 16:45 | `market-brief` (post-close) + `evaluate` | Score older predictions |
| 17:00 | `notify` | Evening digest: signals and changes vs yesterday |
| Sat 10:00 | weekly recap + refresh free-model list + cleanup | Optional |

In cron-job.org, set each job to retry while the endpoint returns `remaining > 0` (or have the route call itself again until done). Skip weekends and CSE holidays: keep a `market_holidays` table or skip when `tradeSummary` returns no data.

---

## 10. Accuracy scorecard (makes the signals trustworthy)

Each day, `evaluate` fills `prediction_outcomes` for analyses that are 1, 5 and 20 trading days old.
- **Hit rate** per signal type (e.g. "BUY signals rose within 5 days 58% of the time")
- **Average return** following each signal, compared with ASPI over the same period
- **Calibration:** do high-confidence signals beat low-confidence ones?
- Split by stock and by model

Use this page to **tune** the weights in §8.3 and the news half-life. Without it you can't tell whether the system beats doing nothing.

---

## 11. UI pages

| Page | Content |
|---|---|
| **Dashboard** `/` | Market mood gauge, ASPI/S&P SL20 sparkline, today's market brief, portfolio value and P&L, **signal grid** (one card per stock: signal badge, confidence, 1-line reason, "changed since yesterday" arrow), top 5 news items today |
| **Market** `/market` | Full market brief history, drivers timeline, sector heat map, top gainers/losers, foreign flow |
| **Stock detail** `/stocks/[symbol]` | Price chart with **signal markers**, key indicators, today's analysis (bull/bear/risks, action for holder vs new buyer, support/resistance), **news timeline** (summary, sentiment chip, source link), signal history table, this stock's accuracy |
| **News feed** `/news` | All articles with filters: stock, sentiment, impact, source, date |
| **Portfolio** `/portfolio` | Holdings CRUD, **CSV import** (from ATrad's portfolio export), watchlist |
| **Accuracy** `/accuracy` | Scorecard from §10 |
| **Admin** `/admin` | Job run log, LLM usage today against the budget, "run now" buttons, source health (last successful scrape per source), alias editor for news matching |

**UX details:** a color-blind-safe signal palette (also shown as text labels), a mobile-first card layout, dark mode, and the disclaimer in the footer of every analysis.

---

## 12. Other useful features (later phases)

1. **Alerts:** Telegram message when a signal changes (e.g. HOLD → SELL), a high-impact announcement appears for a held stock, or a price crosses your target or stop level.
2. **Price targets and stop-loss tracking** for each holding.
3. **Dividend and corporate-action calendar** (from CSE announcements): XD dates, AGMs, rights issues.
4. **Sector view:** news that affects a whole sector (e.g. tea prices → plantations, interest rates → banks) linked to every stock in that sector.
5. **Earnings digest:** when quarterly results are posted, have the LLM read the CSE PDF and pull out revenue, profit and YoY change. (Batch these; PDFs are large.)
6. **"Ask about my portfolio" chat** over your stored summaries and analyses (RAG with Supabase pgvector).
7. **Weekly email report** with portfolio performance vs ASPI.
8. **Discovery scan:** run a cheap quant-only score on *all* CSE stocks to suggest watchlist candidates (no LLM cost).
9. **Diversification warnings:** too much in one sector or stock.

---

## 13. Project structure

```
stockpulse-lk/
├─ app/
│  ├─ (dashboard)/page.tsx
│  ├─ market/page.tsx
│  ├─ stocks/[symbol]/page.tsx
│  ├─ news/page.tsx
│  ├─ portfolio/page.tsx
│  ├─ accuracy/page.tsx
│  ├─ admin/page.tsx
│  └─ api/
│     └─ jobs/
│        ├─ market-data/route.ts
│        ├─ scrape-news/route.ts
│        ├─ link-news/route.ts
│        ├─ summarize/route.ts
│        ├─ analyze-stocks/route.ts
│        ├─ market-brief/route.ts
│        ├─ evaluate/route.ts
│        └─ notify/route.ts
├─ lib/
│  ├─ sources/            # cse.ts, rss.ts, google-news.ts, economynext.ts, cbsl.ts ...
│  ├─ scraping/           # fetcher (rate limit, UA, retries), readability extract, dedupe
│  ├─ matching/           # alias + keyword matcher → article_stock_links
│  ├─ indicators/         # RSI, MACD, SMA ... wrappers
│  ├─ scoring/            # news_score, technical_score, quant_score, signal mapping
│  ├─ llm/                # openrouter client, model fallback, budget guard, prompts/, zod schemas
│  ├─ db/                 # supabase server/client helpers, typed queries
│  └─ auth/               # cron-secret check, user session
├─ components/            # SignalBadge, StockCard, NewsItem, PriceChart, MoodGauge ...
├─ supabase/migrations/   # SQL from §6
├─ .github/workflows/     # optional scheduler (cron) calling the job endpoints
└─ .env.example
```

**Environment variables**
```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=        # server only
OPENROUTER_API_KEY=
OPENROUTER_MODELS=modelA:free,modelB:free,modelC:free
LLM_DAILY_BUDGET=45               # stay under 50 (or ~950 after the $10 top-up)
CRON_SECRET=
TELEGRAM_BOT_TOKEN=               # optional
TELEGRAM_CHAT_ID=                 # optional
```

---

## 14. Roadmap

| Phase | Scope | Est. effort |
|---|---|---|
| **0. Setup** | Next.js + Tailwind + shadcn, Supabase project, migrations, auth (single user), Vercel deploy, env vars | 1 day |
| **1. Market data** | CSE adapter, `allSecurityCode` → `stocks`, EOD `price_daily` + `index_daily`, back-fill 1 year of history, indicators | 2–3 days |
| **2. Portfolio** | Holdings CRUD + CSV import, watchlist, P&L calculation, basic dashboard | 1–2 days |
| **3. News pipeline** | RSS + Google News + CSE announcements, readability extraction, dedupe, alias matcher, admin source-health view | 3 days |
| **4. LLM layer** | OpenRouter client, fallback, budget guard, batch summarizer, news feed UI | 2 days |
| **5. Analysis** | Scoring engine, stock analyst prompt, market brief, stock detail page with chart and news timeline | 3–4 days |
| **6. Scheduling** | cron-job.org jobs, resumable batches, job_runs logging, holiday skip | 1 day |
| **7. Accuracy + alerts** | `evaluate` job, scorecard page, Telegram digest and signal-change alerts | 2 days |
| **8. Extras** | Items from §12, as needed | ongoing |

**MVP = Phases 0–6** (about 2–3 weeks part-time). After that, let it run for **at least 4–6 weeks** before trusting the signals, so the accuracy scorecard has data.

---

## 15. Risks and mitigations

| Risk | Mitigation |
|---|---|
| CSE changes or blocks its internal API | Single adapter module, caching, low request rate, source-health alerts in admin, fallback to scraping the HTML pages |
| A news site changes its layout | Prefer RSS; per-source parser tests; health check flags 0 articles in 24h |
| A free LLM model disappears or is overloaded | Fallback list, weekly model-list refresh, small paid credit as backup |
| LLM hallucinates numbers or news | Numbers are computed in code and passed in, prompt forbids invention, zod validation, `inputs_snapshot` stored for audit, LLM can only adjust the score by ±15 |
| Over-trusting signals | Disclaimer, confidence shown, accuracy scorecard, "thin coverage" warning |
| Supabase free-tier storage | Truncate/expire `body_text` after 90 days; summaries are small |
| Supabase free project pauses after inactivity | Daily jobs keep it active |
| Leaked secrets | Service key only on the server, `CRON_SECRET` on job routes, RLS on all tables, never store ATrad credentials |
| Terms of use | Personal, non-commercial use; polite scraping; link to sources; don't republish full articles |

---

## 16. Next steps

1. Pick a project name (placeholder: **StockPulse LK**) and create the Supabase and Vercel projects.
2. Export or list your current ATrad holdings (symbol, quantity, average cost) as a CSV.
3. Decide on the one-time **$10 OpenRouter top-up** (strongly recommended: 50 → 1,000 free calls/day).
4. Start Phase 0 + Phase 1. The CSE data adapter is the foundation for everything else.
