// Sends a push to the owner's phones that asked for this kind of notification. Never throws: Telegram stays the main
// channel, so a push problem only goes in the job's note. Phones that have left are removed.
import { SupabaseClient } from '@supabase/supabase-js';
import { getServiceClient } from '@/lib/db/server';
import { GONE_STATUSES, sendWebPush, VapidKeys } from './webpush';
import { PushKind, PushMessage } from './messages';

export interface PushResult {
  sent: number;
  removed: number;
  failed: number;
  problem?: string; // the first reason a send failed, for the test button and job notes
}

const EMPTY: PushResult = { sent: 0, removed: 0, failed: 0 };

export function vapidKeys(): VapidKeys | null {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null;
}

export function pushConfigured(): boolean {
  return vapidKeys() !== null;
}

interface SubscriptionRow {
  endpoint: string;
  p256dh: string;
  auth_key: string;
}

export async function sendPushTo(db: SupabaseClient, rows: SubscriptionRow[], message: PushMessage, urgency: 'normal' | 'high' = 'normal'): Promise<PushResult> {
  const vapid = vapidKeys();
  if (!vapid || rows.length === 0) return EMPTY;
  const result: PushResult = { sent: 0, removed: 0, failed: 0 };
  const payload = JSON.stringify(message);
  for (const row of rows) {
    try {
      const { status, reason } = await sendWebPush({ endpoint: row.endpoint, p256dh: row.p256dh, auth: row.auth_key }, payload, vapid, { urgency });
      if (status >= 200 && status < 300) {
        result.sent += 1;
        await db.from('push_subscriptions').update({ last_sent_at: new Date().toISOString() }).eq('endpoint', row.endpoint);
      } else if (GONE_STATUSES.includes(status)) {
        await db.from('push_subscriptions').delete().eq('endpoint', row.endpoint);
        result.removed += 1;
      } else {
        const host = new URL(row.endpoint).host;
        console.error('push rejected', status, host, reason);
        result.failed += 1;
        result.problem ??= `${host} answered ${status}${reason ? ` ${reason}` : ''}`;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('push failed', message);
      result.failed += 1;
      result.problem ??= message;
    }
  }
  return result;
}

// The owner's phones with this kind switched on. Before migration 0021 runs, the table is missing: no push, no error.
export async function pushToOwner(owner: string | null, kind: PushKind, message: PushMessage): Promise<PushResult> {
  if (!owner || !pushConfigured()) return EMPTY;
  try {
    const db = getServiceClient();
    const { data, error } = await db.from('push_subscriptions').select('endpoint, p256dh, auth_key').eq('user_id', owner).eq(kind, true);
    if (error) throw error;
    return await sendPushTo(db, (data ?? []) as SubscriptionRow[], message, kind === 'alerts' ? 'high' : 'normal');
  } catch (error) {
    console.error('push to owner', error);
    return { ...EMPTY, failed: 1 };
  }
}

// For job notes: "push: 1 phone" etc.
export function pushNote(result: PushResult | null): string {
  if (!result) return '';
  const parts = [`push sent to ${result.sent} phone(s)`];
  if (result.removed > 0) parts.push(`${result.removed} old phone(s) removed`);
  if (result.failed > 0) parts.push(`${result.failed} failed`);
  return `; ${parts.join(', ')}`;
}
