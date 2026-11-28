'use server';

// Stock page form actions: correct a number read from a report PDF by hand, or re-read the report;
// record a share action (split, bonus, scrip, rights) and apply it to your holding.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/db/session';
import { getServiceClient } from '@/lib/db/server';
import { parseStatementNumber } from '@/lib/llm/schemas';
import { queueReport, recomputeFundamentals } from '@/lib/fundamentals/store';
import { ShareActionKind } from '@/lib/actions/actions';
import { loadShareActions } from '@/lib/actions/load';
import { applyShareAction } from '@/lib/performance/record';
import { clearCache, MARKET_DATA_TAG } from '@/lib/db/cache';

const ALLOWED_MONTHS = [3, 6, 9, 12];

async function requireUser() {
  const { user } = await getCurrentUser();
  if (!user) redirect('/login');
}

function stockPath(formData: FormData): string {
  return `/stocks/${encodeURIComponent(String(formData.get('symbol') ?? ''))}`;
}

// Fix numbers the AI read wrongly. 'manual' rows are never overwritten by the job.
export async function correctReport(formData: FormData) {
  await requireUser();
  const reportId = Number(formData.get('report_id'));
  const months = Number(formData.get('months'));
  const path = stockPath(formData);
  if (!Number.isFinite(reportId) || !ALLOWED_MONTHS.includes(months)) redirect(path + '?message=' + encodeURIComponent('Months must be 3, 6, 9 or 12'));

  const db = getServiceClient();
  const { data: report, error } = await db
    .from('financial_reports')
    .update({
      status: 'manual',
      error: null,
      months,
      eps_cumulative: parseStatementNumber(String(formData.get('eps_cumulative') ?? '')),
      eps_cumulative_prior: parseStatementNumber(String(formData.get('eps_cumulative_prior') ?? '')),
      nav_per_share: parseStatementNumber(String(formData.get('nav_per_share') ?? '')),
      updated_at: new Date().toISOString(),
    })
    .eq('report_id', reportId)
    .select('stock_id')
    .single();
  if (!error && report) await recomputeFundamentals(report.stock_id);

  revalidatePath(path);
  revalidatePath('/screener');
  redirect(path + '?message=' + encodeURIComponent(error ? `Saving failed: ${error.message}` : 'Report numbers saved'));
}

// Ask the job to read the PDF again (e.g. after a bad AI read).
export async function rereadReport(formData: FormData) {
  await requireUser();
  const reportId = Number(formData.get('report_id'));
  if (Number.isFinite(reportId)) await queueReport(reportId);
  const path = stockPath(formData);
  revalidatePath(path);
  redirect(path + '?message=' + encodeURIComponent('Queued: the fundamentals job will read this report again on its next run'));
}

const ACTION_KINDS: ShareActionKind[] = ['split', 'consolidation', 'bonus', 'scrip', 'rights'];
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function backTo(path: string, message: string): never {
  revalidatePath(path);
  revalidatePath('/portfolio');
  redirect(path + '?message=' + encodeURIComponent(message));
}

function positiveNumber(formData: FormData, name: string): number | null {
  const value = Number(formData.get(name));
  return Number.isFinite(value) && value > 0 ? value : null;
}

// Record a split / consolidation / bonus / scrip / rights issue from its announcement.
export async function addShareAction(formData: FormData) {
  const { client, user } = await getCurrentUser();
  if (!user) redirect('/login');
  const path = stockPath(formData);
  const kind = String(formData.get('kind') ?? '') as ShareActionKind;
  const exDate = String(formData.get('ex_date') ?? '');
  const newShares = positiveNumber(formData, 'new_shares');
  const perHeld = positiveNumber(formData, 'per_held');
  const issuePrice = positiveNumber(formData, 'issue_price');
  if (!ACTION_KINDS.includes(kind)) backTo(path, 'Pick what kind of action it is.');
  if (!DATE_PATTERN.test(exDate)) backTo(path, 'Enter the ex-date (the first day the price trades without it).');
  if (newShares === null || perHeld === null) backTo(path, 'Enter the ratio, for example 1 new share for every 10 held.');
  if (kind === 'rights' && issuePrice === null) backTo(path, 'Enter the rights issue price per new share.');

  const { error } = await client.from('share_actions').insert({
    stock_id: Number(formData.get('stock_id')),
    kind,
    ex_date: exDate,
    new_shares: newShares,
    per_held: perHeld,
    issue_price: kind === 'rights' ? issuePrice : null,
    note: String(formData.get('note') ?? '').trim() || null,
    url: String(formData.get('url') ?? '').trim() || null,
    created_by: user.id,
  });
  if (!error) clearCache(MARKET_DATA_TAG); // adjusted prices feed the backtest and market breadth caches
  backTo(path, error ? `Saving failed: ${error.message}` : 'Saved. Prices before the ex-date are now adjusted on the chart.');
}

export async function deleteShareAction(formData: FormData) {
  const { client, user } = await getCurrentUser();
  if (!user) redirect('/login');
  const { error } = await client.from('share_actions').delete().eq('id', Number(formData.get('id')));
  if (!error) clearCache(MARKET_DATA_TAG);
  backTo(stockPath(formData), error ? `Deleting failed: ${error.message}` : 'Deleted.');
}

// Split / bonus / scrip: update your holding (and your performance history when you track it).
export async function applyShareActionToHolding(formData: FormData) {
  const { client, user } = await getCurrentUser();
  if (!user) redirect('/login');
  const path = stockPath(formData);
  const actionId = Number(formData.get('id'));
  const stockId = Number(formData.get('stock_id'));
  const action = ((await loadShareActions(client, [stockId])).get(stockId) ?? []).find((item) => item.id === actionId);
  if (!action) backTo(path, 'That action was not found.');
  const result = await applyShareAction(client, user.id, String(formData.get('symbol') ?? ''), action);
  revalidatePath('/performance');
  backTo(path, result.message);
}
