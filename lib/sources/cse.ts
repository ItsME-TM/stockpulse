// CSE adapter. cse.lk has no official API; these are the undocumented endpoints the website uses.
// Everything that touches them lives in this file, so when CSE changes something we fix it here only.
import { politeFetch } from '@/lib/scraping/fetcher';
import { todaySLT } from '@/lib/dates';
import { CseDirector, parseDirector } from '@/lib/connections/directors';

const CSE_BASE_URL = 'https://www.cse.lk/api/';
const CSE_HEADERS = {
  'Content-Type': 'application/x-www-form-urlencoded',
  Origin: 'https://www.cse.lk',
  Referer: 'https://www.cse.lk/',
  Accept: 'application/json, text/plain, */*',
};

export interface CseSecurity {
  id: number;
  symbol: string;
  name: string;
}

export interface CseDailyTrade {
  stockId: number | null;
  tradeDate: string | null; // YYYY-MM-DD (SLT) of the last trade, so weekend runs keep Friday's date
  symbol: string;
  name: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
  turnover: number | null;
  trades: number | null;
  marketCap: number | null;
  previousClose: number | null;
  changePct: number | null; // today vs the previous close; live during trading hours
}

export interface CseIndexPoint {
  indexCode: 'ASPI' | 'SPSL20';
  tradeDate: string | null; // YYYY-MM-DD (SLT) from CSE's timestamp
  value: number;
  changePct: number | null;
  turnover: number | null;
}

export interface CsePricePoint {
  date: string; // YYYY-MM-DD
  open: number | null;
  high: number | null;
  low: number | null;
  close: number;
  volume: number | null;
}

export interface CseAnnouncement {
  title: string;
  url: string;
  publishedAt: string | null;
  symbol: string | null;
  company: string | null;
  category: string | null;
}

type Json = Record<string, unknown>;

export async function csePost(endpoint: string, params: Record<string, string> = {}): Promise<unknown> {
  const response = await politeFetch(CSE_BASE_URL + endpoint, {
    method: 'POST',
    headers: CSE_HEADERS,
    body: new URLSearchParams(params).toString(),
  });
  if (!response.ok) throw new Error(`CSE ${endpoint} -> ${response.status}`);
  return response.json();
}

// A few CSE endpoints (allSecurityCode) only accept GET and answer 405 to POST.
export async function cseGet(endpoint: string): Promise<unknown> {
  const response = await politeFetch(CSE_BASE_URL + endpoint, {
    method: 'GET',
    headers: CSE_HEADERS,
  });
  if (!response.ok) throw new Error(`CSE ${endpoint} -> ${response.status}`);
  return response.json();
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(String(value).replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

// CSE timestamps are epoch milliseconds. Convert in Sri Lanka time: in UTC a Colombo-midnight
// timestamp falls on the previous day.
function toSltDate(value: unknown): string | null {
  const milliseconds = toNumber(value);
  if (milliseconds === null || milliseconds <= 0) return null;
  return todaySLT(new Date(milliseconds));
}

function pick(record: Json, keys: string[]): unknown {
  for (const key of keys) {
    if (record[key] !== undefined && record[key] !== null) return record[key];
  }
  return undefined;
}

// CSE wraps lists under varying keys (reqTradeSummery, reqTopGainers ...). Take the first array found.
export function firstArray(json: unknown): Json[] {
  if (Array.isArray(json)) return json as Json[];
  if (json && typeof json === 'object') {
    for (const value of Object.values(json as Json)) {
      if (Array.isArray(value)) return value as Json[];
    }
  }
  return [];
}

export async function fetchAllSecurities(): Promise<CseSecurity[]> {
  const json = await cseGet('allSecurityCode');
  return firstArray(json)
    .map((row) => ({
      id: Number(pick(row, ['id', 'securityId', 'stockId'])),
      symbol: String(pick(row, ['symbol', 'securityCode']) ?? ''),
      name: String(pick(row, ['name', 'securityName', 'companyName']) ?? ''),
    }))
    .filter((security) => Number.isFinite(security.id) && security.symbol);
}

// Every traded security: last traded price (live during the session, the close after it).
export async function fetchTradeSummary(): Promise<CseDailyTrade[]> {
  const json = await csePost('tradeSummary');
  return firstArray(json).map((row) => ({
    stockId: toNumber(pick(row, ['id', 'securityId', 'stockId'])),
    tradeDate: toSltDate(pick(row, ['lastTradedTime'])),
    symbol: String(pick(row, ['symbol']) ?? ''),
    name: String(pick(row, ['name']) ?? ''),
    open: toNumber(pick(row, ['open', 'openPrice'])),
    high: toNumber(pick(row, ['high', 'highPrice'])),
    low: toNumber(pick(row, ['low', 'lowPrice'])),
    close: toNumber(pick(row, ['price', 'lastTradedPrice', 'close'])),
    volume: toNumber(pick(row, ['sharevolume', 'shareVolume', 'volume'])),
    turnover: toNumber(pick(row, ['turnover'])),
    trades: toNumber(pick(row, ['tradevolume', 'trades', 'tradeVolume'])),
    marketCap: toNumber(pick(row, ['marketCap'])),
    previousClose: toNumber(pick(row, ['previousClose'])),
    changePct: toNumber(pick(row, ['percentageChange', 'changePercentage'])),
  }));
}

async function fetchIndex(endpoint: string, indexCode: CseIndexPoint['indexCode']): Promise<CseIndexPoint | null> {
  const json = (await csePost(endpoint)) as Json;
  const value = toNumber(pick(json, ['value', 'indexValue', 'last']));
  if (value === null) return null;
  return {
    indexCode,
    tradeDate: toSltDate(pick(json, ['timestamp'])),
    value,
    changePct: toNumber(pick(json, ['percentage', 'changePercentage', 'percentageChange'])),
    turnover: toNumber(pick(json, ['turnover'])),
  };
}

export async function fetchIndices(): Promise<CseIndexPoint[]> {
  const results = await Promise.allSettled([fetchIndex('aspiData', 'ASPI'), fetchIndex('snpData', 'SPSL20')]);
  const points: CseIndexPoint[] = [];
  for (const result of results) {
    if (result.status === 'fulfilled' && result.value) points.push(result.value);
  }
  return points;
}

// Price history for one stock. period: 1 = 1 day ... 5 = 1 year (CSE website convention).
export async function fetchPriceHistory(stockId: number, period = 5): Promise<CsePricePoint[]> {
  const json = (await csePost('companyChartDataByStock', { stockId: String(stockId), period: String(period) })) as Json;
  return firstArray(json)
    .map((row) => {
      const timestamp = toNumber(pick(row, ['t', 'date', 'tradeDate']));
      const close = toNumber(pick(row, ['p', 'close', 'price']));
      if (timestamp === null || close === null) return null;
      return {
        date: todaySLT(new Date(timestamp)),
        open: toNumber(pick(row, ['o', 'open'])),
        high: toNumber(pick(row, ['h', 'high'])),
        low: toNumber(pick(row, ['l', 'low'])),
        close,
        volume: toNumber(pick(row, ['q', 'v', 'volume'])),
      };
    })
    .filter((point): point is CsePricePoint => point !== null);
}

export interface CseCompanySummary {
  marketCap: number | null;
  high52w: number | null;
  low52w: number | null;
}

export async function fetchCompanySummary(symbol: string): Promise<CseCompanySummary> {
  const json = (await csePost('companyInfoSummery', { symbol })) as Json;
  const info = (json.reqSymbolInfo as Json | undefined) ?? json;
  return {
    marketCap: toNumber(pick(info, ['marketCap'])),
    high52w: toNumber(pick(info, ['hiTrade52w', 'high52', 'wtdHiPrice'])),
    low52w: toNumber(pick(info, ['lowTrade52w', 'low52', 'wtdLowPrice'])),
  };
}

export interface CseCompanyBasics {
  sector: string | null; // GICS industry group as the CSE website shows it ("Banks", "Energy" ...)
  board: string | null; // "Main Board", "Diri Savi Board" ...
  businessSummary: string | null; // "Nature of Business" text
  directors: CseDirector[]; // the board, with a key for matching people across companies
}

const MAX_SUMMARY_CHARS = 2000;

// Pure parser for companyProfile (kept separate for tests). Chairman / CEO come in topPosts, everyone else in
// infoCompanyDirector; one person is listed once.
export function companyProfileFromReply(json: unknown): CseCompanyBasics {
  const reply = (json ?? {}) as Json;
  const info = firstArray(reply.reqComSumInfo)[0];
  const summary = firstArray(reply.infoCompanyBusinessSummary)
    .map((row) => textOrNull(row.body))
    .filter((text): text is string => text !== null)
    .join(' ');
  const directors = new Map<string, CseDirector>();
  const entries = [...firstArray(reply.topPosts), ...firstArray(reply.infoCompanyDirector)];
  for (const entry of entries) {
    const id = toNumber(entry.directorId);
    const designation = textOrNull(entry.designationOther);
    const director = parseDirector(id, String(entry.firstName ?? ''), String(entry.lastName ?? ''), designation);
    if (director && !directors.has(director.key)) directors.set(director.key, director);
  }
  return {
    sector: info ? textOrNull(pick(info, ['sector'])) : null,
    board: info ? textOrNull(pick(info, ['boardType'])) : null,
    businessSummary: summary ? summary.slice(0, MAX_SUMMARY_CHARS) : null,
    directors: Array.from(directors.values()),
  };
}

// One call per stock.
export async function fetchCompanyBasics(symbol: string): Promise<CseCompanyBasics> {
  return companyProfileFromReply(await csePost('companyProfile', { symbol }));
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export interface CseCompanyStats {
  sharesIssued: number | null;
  parValue: number | null;
  lastPrice: number | null;
  previousClose: number | null;
  changePct: number | null;
  marketCap: number | null;
  marketCapPct: number | null;
  high52w: number | null;
  low52w: number | null;
  ytdHigh: number | null;
  ytdLow: number | null;
  allTimeHigh: number | null;
  allTimeLow: number | null;
  betaAspi: number | null;
  betaSpsl: number | null;
  volume12m: number | null;
  turnoverYtd: number | null;
  isin: string | null;
}

// Pure parser for companyInfoSummery (kept separate for tests).
export function companyStatsFromReply(json: unknown): CseCompanyStats | null {
  const reply = (json ?? {}) as Json;
  const info = (reply.reqSymbolInfo ?? null) as Json | null;
  if (!info) return null;
  const beta = (reply.reqSymbolBetaInfo ?? {}) as Json;
  return {
    sharesIssued: toNumber(info.quantityIssued),
    parValue: toNumber(info.parValue),
    lastPrice: toNumber(pick(info, ['lastTradedPrice', 'closingPrice'])),
    previousClose: toNumber(info.previousClose),
    changePct: toNumber(info.changePercentage),
    marketCap: toNumber(info.marketCap),
    marketCapPct: toNumber(info.marketCapPercentage),
    high52w: toNumber(info.p12HiPrice),
    low52w: toNumber(info.p12LowPrice),
    ytdHigh: toNumber(info.ytdHiPrice),
    ytdLow: toNumber(info.ytdLowPrice),
    allTimeHigh: toNumber(info.allHiPrice),
    allTimeLow: toNumber(info.allLowPrice),
    betaAspi: toNumber(beta.triASIBetaValue),
    betaSpsl: toNumber(beta.betaValueSPSL),
    volume12m: toNumber(info.p12ShareVolume),
    turnoverYtd: toNumber(info.ytdTurnover),
    isin: textOrNull(info.isin),
  };
}

export async function fetchCompanyStats(symbol: string): Promise<CseCompanyStats | null> {
  return companyStatsFromReply(await csePost('companyInfoSummery', { symbol }));
}

export interface CseFinancialReport {
  reportId: number;
  title: string;
  url: string;
  periodEnd: string | null; // CSE's manualDate: the date the statements are made up to
  uploadedAt: string | null; // ISO timestamp
}

// Pure parser for the "financials" reply: the interim (quarterly) statements only. Annual reports are
// 200+ page PDFs; the year-end interim statements carry the same full-year figures.
export function financialReportsFromReply(json: unknown): CseFinancialReport[] {
  const reply = (json ?? {}) as Json;
  return firstArray(reply.infoQuarterlyData)
    .map((row) => {
      const path = cleanText(row.path);
      const uploaded = toNumber(row.uploadedDate);
      return {
        reportId: Number(row.id),
        title: cleanText(row.fileText),
        url: path ? CSE_FILE_BASE_URL + path : '',
        periodEnd: toSltDate(row.manualDate),
        uploadedAt: uploaded ? new Date(uploaded).toISOString() : null,
      };
    })
    .filter((report) => Number.isFinite(report.reportId) && report.url && report.title);
}

export async function fetchFinancialReports(symbol: string): Promise<CseFinancialReport[]> {
  return financialReportsFromReply(await csePost('financials', { symbol }));
}

const ANNOUNCEMENT_ENDPOINTS = ['approvedAnnouncement', 'getFinancialAnnouncement'];
const CSE_FILE_BASE_URL = 'https://cdn.cse.lk/';
const CSE_ANNOUNCEMENTS_PAGE = 'https://www.cse.lk/pages/announcements/announcements.component.html';

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

// Many disclosures (e.g. "DEALINGS BY DIRECTORS") have no title, remarks or file, only company + category.
// Build a readable title from what is there, and a URL that is unique per announcement so dedupe keeps them apart.
export function announcementFromRow(row: Json): CseAnnouncement | null {
  const company = cleanText(pick(row, ['company', 'companyName', 'name']));
  const category = cleanText(pick(row, ['announcementCategory', 'category']));
  const ownTitle = cleanText(pick(row, ['title', 'announcementTitle', 'fileText']));
  const remarks = cleanText(pick(row, ['remarks']));
  const dateText = cleanText(pick(row, ['dateOfAnnouncement']));

  const description = ownTitle || [category, remarks].filter(Boolean).join(' - ');
  if (!description) return null;
  const title = `${company ? company + ': ' : ''}${description}${dateText ? ` (${dateText})` : ''}`;

  const path = cleanText(pick(row, ['path', 'fileName', 'url', 'link']));
  const announcementId = pick(row, ['announcementId', 'id']);
  let url = CSE_ANNOUNCEMENTS_PAGE;
  if (path.startsWith('http')) url = path;
  else if (path) url = CSE_FILE_BASE_URL + path.replace(/^\//, '');
  else if (announcementId !== undefined) url = `${CSE_ANNOUNCEMENTS_PAGE}?announcementId=${announcementId}`;

  const publishedMs = toNumber(pick(row, ['createdDate', 'uploadedDate', 'date']));
  const symbol = cleanText(pick(row, ['symbol', 'securityCode']));
  return {
    title,
    url,
    publishedAt: publishedMs ? new Date(publishedMs).toISOString() : null,
    symbol: symbol || null,
    company: company || null,
    category: category || null,
  };
}

// Official company disclosures: earnings, dividends, rights issues, director dealings.
export async function fetchAnnouncements(): Promise<CseAnnouncement[]> {
  const announcements: CseAnnouncement[] = [];
  for (const endpoint of ANNOUNCEMENT_ENDPOINTS) {
    try {
      const json = await csePost(endpoint);
      for (const row of firstArray(json)) {
        const announcement = announcementFromRow(row);
        if (announcement) announcements.push(announcement);
      }
    } catch {
      // One failing endpoint must not stop the others; source health shows it in /admin.
    }
  }
  return announcements;
}

// ---- Corporate events (dividends, AGMs, rights) for the calendar ----

export type CorporateEventKind = 'dividend' | 'scrip' | 'rights' | 'agm';

export interface CseAnnouncementSummary {
  announcementId: number;
  category: string;
  announcedOn: string | null; // YYYY-MM-DD
}

export interface CseEventDetail {
  announcementId: number;
  symbolBase: string | null; // "MELS" (no ".N0000")
  xdDate: string | null;
  paymentDate: string | null;
  eventDate: string | null; // AGM date
  amountPerShare: number | null;
  remarks: string | null;
  url: string | null;
}

const MONTHS: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };

// "02 Dec 2026" -> "2026-12-02". CSE writes announcement dates this way.
export function parseCseDate(value: unknown): string | null {
  const match = cleanText(value).match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})$/);
  if (!match) return null;
  const month = MONTHS[match[2].toLowerCase()];
  if (!month) return null;
  return `${match[3]}-${month}-${match[1].padStart(2, '0')}`;
}

// Which announcements go into the calendar. "(DATES)" versions carry the XD and payment dates.
export function eventKindForCategory(category: string): CorporateEventKind | null {
  const upper = category.toUpperCase();
  if (upper.includes('SCRIP DIVIDEND')) return 'scrip';
  if (upper.includes('CASH DIVIDEND')) return 'dividend';
  if (upper.includes('RIGHTS ISSUE')) return 'rights';
  if (upper.startsWith('ANNUAL GENERAL MEETING') && upper.includes('INITIAL')) return 'agm';
  return null;
}

export function announcementSummariesFromReply(json: unknown): CseAnnouncementSummary[] {
  const summaries: CseAnnouncementSummary[] = [];
  for (const row of firstArray(json)) {
    const announcementId = toNumber(pick(row, ['announcementId']));
    const category = cleanText(pick(row, ['announcementCategory', 'category']));
    if (announcementId === null || !category) continue;
    summaries.push({ announcementId, category, announcedOn: parseCseDate(pick(row, ['dateOfAnnouncement'])) });
  }
  return summaries;
}

export function eventDetailFromReply(json: unknown): CseEventDetail | null {
  const base = (json as Json)?.reqBaseAnnouncement as Json | undefined;
  if (!base) return null;
  const announcementId = toNumber(base.id);
  if (announcementId === null) return null;
  return {
    announcementId,
    symbolBase: cleanText(base.symbol) || null,
    xdDate: parseCseDate(pick(base, ['xd', 'xr'])),
    paymentDate: parseCseDate(pick(base, ['payment', 'paymentDate'])),
    eventDate: parseCseDate(pick(base, ['dateOfAgm', 'agm'])),
    amountPerShare: toNumber(pick(base, ['votingDivPerShare', 'divPerShare'])),
    remarks: cleanText(base.remarks) || null,
    url: documentUrl(json),
  };
}

export async function fetchRecentAnnouncementSummaries(): Promise<CseAnnouncementSummary[]> {
  return announcementSummariesFromReply(await csePost('approvedAnnouncement'));
}

export async function fetchCompanyAnnouncementSummaries(symbol: string): Promise<CseAnnouncementSummary[]> {
  return announcementSummariesFromReply(await csePost('getAnnouncementByCompany', { symbol }));
}

// The raw reply: the events job reads it as a dividend/AGM or as a director dealing, depending on the category.
export async function fetchAnnouncementDetail(announcementId: number): Promise<unknown> {
  return csePost('getAnnouncementById', { announcementId: String(announcementId) });
}

export async function fetchEventDetail(announcementId: number): Promise<CseEventDetail | null> {
  return eventDetailFromReply(await fetchAnnouncementDetail(announcementId));
}

// ---- Director dealings (listing rule 7.7.1) ----

export type DealingSide = 'buy' | 'sell' | 'other';

export interface CseDealingTrade {
  side: DealingSide;
  date: string | null;
  quantity: number;
  price: number | null;
}

export interface CseDirectorDealing {
  announcementId: number;
  symbolBase: string | null;
  announcedOn: string | null;
  directorNames: string | null;
  directorRole: string | null;
  ownAccount: boolean;
  relatedParty: string | null;
  trades: CseDealingTrade[];
  url: string | null;
}

export function isDirectorDealingCategory(category: string): boolean {
  return category.toUpperCase().includes('DEALINGS BY DIRECTORS');
}

// CSE writes "Purchase ", "Sale", sometimes "Buy" / "Sell"; transfers and gifts are kept as 'other'.
export function dealingSide(transType: unknown): DealingSide {
  const word = cleanText(transType).toLowerCase();
  if (word.startsWith('purchase') || word.startsWith('buy') || word.startsWith('acqui')) return 'buy';
  if (word.startsWith('sale') || word.startsWith('sell') || word.startsWith('sold') || word.startsWith('dispos')) return 'sell';
  return 'other';
}

function documentUrl(json: unknown): string | null {
  const documents = ((json as Json)?.reqAnnouncementDocs as Json[] | undefined) ?? [];
  const document = documents[0];
  const fileUrl = document ? cleanText(document.fileUrl) : '';
  if (!fileUrl) return null;
  return encodeURI((cleanText(document?.baseUrl) || CSE_FILE_BASE_URL) + fileUrl); // file names contain spaces
}

export function directorDealingFromReply(json: unknown): CseDirectorDealing | null {
  const base = (json as Json)?.reqBaseAnnouncement as Json | undefined;
  if (!base) return null;
  const announcementId = toNumber(base.id);
  if (announcementId === null) return null;
  const rows = Array.isArray(base.directorTransactions) ? (base.directorTransactions as Json[]) : [];
  const trades: CseDealingTrade[] = [];
  for (const row of rows) {
    const quantity = toNumber(row.quantity);
    if (quantity === null || quantity <= 0) continue;
    trades.push({ side: dealingSide(row.transType), date: parseCseDate(row.transactionDate), quantity, price: toNumber(row.price) });
  }
  const ownAccount = base.accTypeRelInterest === true && base.accTypeOwnAcc !== true ? false : true;
  return {
    announcementId,
    symbolBase: cleanText(base.symbol) || null,
    announcedOn: parseCseDate(base.dateOfAnnouncement),
    directorNames: cleanText(base.dircetorsName) || null, // sic: CSE's field name
    directorRole: cleanText(base.natureOfDir) || null,
    ownAccount,
    relatedParty: cleanText(base.relInterestAccountName) || null,
    trades,
    url: documentUrl(json),
  };
}

// ---- Whole-market daily summary (foreign buying/selling, market ratios) ----

export interface CseMarketDay {
  tradeDate: string;
  turnover: number | null;
  foreignPurchase: number | null;
  foreignSales: number | null;
  marketPer: number | null;
  marketPbv: number | null;
  marketDy: number | null;
}

// dailyMarketSummery answers [[today], [previous day]].
export function marketDaysFromReply(json: unknown): CseMarketDay[] {
  if (!Array.isArray(json)) return [];
  const days: CseMarketDay[] = [];
  for (const row of json.flat() as Json[]) {
    const tradeDate = toSltDate(row?.tradeDate);
    if (!tradeDate) continue;
    days.push({
      tradeDate,
      turnover: toNumber(row.equityTurnover),
      foreignPurchase: toNumber(row.equityForeignPurchase),
      foreignSales: toNumber(row.equityForeignSales),
      marketPer: toNumber(row.per),
      marketPbv: toNumber(row.pbv),
      marketDy: toNumber(row.dy),
    });
  }
  return days;
}

export async function fetchMarketDays(): Promise<CseMarketDay[]> {
  return marketDaysFromReply(await csePost('dailyMarketSummery'));
}
