'use server';

// Stock page form actions: correct a number read from a report PDF by hand, or re-read the report.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/db/session';
import { getServiceClient } from '@/lib/db/server';
import { parseStatementNumber } from '@/lib/llm/schemas';
import { queueReport, recomputeFundamentals } from '@/lib/fundamentals/store';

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
