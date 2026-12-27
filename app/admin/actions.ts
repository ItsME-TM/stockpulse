'use server';

// Admin form actions: run a job now, connect the Telegram bot, stock name aliases for news matching, manual economy events.
import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/db/session';
import { getServiceClient } from '@/lib/db/server';

import { getFactor } from '@/lib/macro/factors';
import { todaySLT } from '@/lib/dates';
import { connectBot } from '@/lib/telegram/setup';

const ALLOWED_JOBS = ['market-data', 'scan-activity', 'commodities', 'events', 'intraday', 'evidence', 'ratios', 'fundamentals', 'shareholders', 'scrape-news', 'link-news', 'pick-models', 'summarize', 'analyze-stocks', 'market-brief', 'evaluate', 'notify', 'cleanup', 'holidays'];
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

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

// Points the Telegram bot at this site and fills its command menu. Run once after deploying (and after a domain change).
export async function connectTelegram() {
  await requireUser();
  const requestHeaders = await headers();
  const host = requestHeaders.get('host');
  let message = 'Telegram bot connected: send /help to it.';
  if (!process.env.TELEGRAM_BOT_TOKEN || !process.env.TELEGRAM_CHAT_ID) message = 'Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in Vercel first.';
  else if (!host || host.startsWith('localhost')) message = 'Connect from the deployed site: Telegram cannot reach localhost.';
  else {
    try {
      await connectBot(`https://${host}`);
    } catch (error) {
      message = `Connecting failed: ${error instanceof Error ? error.message : 'unknown error'}`;
    }
  }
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

// Manual macro event: for news the summarizer missed, or past events (COVID, Easter attacks ...).
export async function addMacroEvent(formData: FormData) {
  await requireUser();
  const factorKey = String(formData.get('factor_key') ?? '');
  const direction = Number(formData.get('direction')) >= 0 ? 1 : -1;
  const rawDate = String(formData.get('event_date') ?? '');
  const eventDate = DATE_PATTERN.test(rawDate) ? rawDate : todaySLT();
  const title = String(formData.get('title') ?? '').trim();
  if (!getFactor(factorKey)) redirect('/admin?message=' + encodeURIComponent('Unknown factor'));

  const { error } = await getServiceClient()
    .from('market_events')
    .upsert(
      { event_date: eventDate, factor_key: factorKey, direction, title: title || 'Added by admin', source: 'admin' },
      { onConflict: 'event_date,factor_key,direction' },
    );
  revalidatePath('/admin');
  redirect('/admin?message=' + encodeURIComponent(error ? `Saving event failed: ${error.message}` : 'Economy event saved'));
}

export async function deleteMacroEvent(formData: FormData) {
  await requireUser();
  const eventId = String(formData.get('event_id') ?? '');
  await getServiceClient().from('market_events').delete().eq('id', eventId);
  revalidatePath('/admin');
}
