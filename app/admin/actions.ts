'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/db/session';
import { getServiceClient } from '@/lib/db/server';

const ALLOWED_JOBS = ['market-data', 'scrape-news', 'link-news', 'summarize', 'analyze-stocks', 'market-brief', 'evaluate', 'notify', 'cleanup'];

async function requireUser() {
  const { user } = await getCurrentUser();
  if (!user) redirect('/login');
}

// "Run now": the server calls its own job route with the cron secret (the secret never reaches the browser).
export async function runJobNow(formData: FormData) {
  await requireUser();
  const job = String(formData.get('job'));
  const extra = String(formData.get('query') ?? '');
  if (!ALLOWED_JOBS.includes(job)) redirect('/admin?message=' + encodeURIComponent('Unknown job'));

  const requestHeaders = await headers();
  const host = requestHeaders.get('host');
  const protocol = host?.startsWith('localhost') ? 'http' : 'https';
  const url = `${protocol}://${host}/api/jobs/${job}?force=1${extra ? '&' + extra : ''}`;

  let message: string;
  try {
    const response = await fetch(url, { headers: { 'x-cron-secret': process.env.CRON_SECRET ?? '' }, cache: 'no-store' });
    const body = await response.json();
    message = `${job}: ${response.status} ${JSON.stringify(body).slice(0, 300)}`;
  } catch (error) {
    message = `${job} failed: ${error instanceof Error ? error.message : 'unknown error'}`;
  }
  revalidatePath('/admin');
  redirect('/admin?message=' + encodeURIComponent(message));
}

export async function saveAliases(formData: FormData) {
  await requireUser();
  const stockId = Number(formData.get('stock_id'));
  const aliases = String(formData.get('aliases') ?? '')
    .split(',')
    .map((alias) => alias.trim())
    .filter(Boolean);
  await getServiceClient().from('stocks').update({ aliases }).eq('id', stockId);
  revalidatePath('/admin');
}
