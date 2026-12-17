'use server';

// Phone notifications: save or remove this phone's push subscription, change what it gets, send a test.
// Runs as the signed-in user (row security: you only ever see and change your own phones).
import { getCurrentUser } from '@/lib/db/session';
import { getServiceClient } from '@/lib/db/server';
import { pushConfigured, sendPushTo } from '@/lib/push/send';
import { testPush } from '@/lib/push/messages';

export interface PushPrefs {
  alerts: boolean;
  digests: boolean;
}

export interface SubscriptionInput {
  endpoint: string;
  p256dh: string;
  auth: string;
}

const MAX_KEY_CHARS = 200;
const MAX_ENDPOINT_CHARS = 1000;

function validSubscription(input: SubscriptionInput): boolean {
  if (!input || typeof input.endpoint !== 'string' || typeof input.p256dh !== 'string' || typeof input.auth !== 'string') return false;
  if (input.endpoint.length > MAX_ENDPOINT_CHARS || input.p256dh.length > MAX_KEY_CHARS || input.auth.length > MAX_KEY_CHARS) return false;
  try {
    return new URL(input.endpoint).protocol === 'https:';
  } catch {
    return false;
  }
}

// What this phone gets, or null when it has no saved subscription (or the table is not there yet).
export async function loadPushPrefs(endpoint: string): Promise<PushPrefs | null> {
  const { client, user } = await getCurrentUser();
  if (!user) return null;
  const { data } = await client.from('push_subscriptions').select('alerts, digests').eq('endpoint', endpoint).maybeSingle();
  return data ? { alerts: Boolean(data.alerts), digests: Boolean(data.digests) } : null;
}

// Returns an error message, or null when it worked.
export async function savePushSubscription(subscription: SubscriptionInput, prefs: PushPrefs, deviceLabel: string): Promise<string | null> {
  const { client, user } = await getCurrentUser();
  if (!user) return 'Sign in first.';
  if (!validSubscription(subscription)) return 'This browser gave an incomplete subscription.';
  const { error } = await client.from('push_subscriptions').upsert({
    endpoint: subscription.endpoint,
    user_id: user.id,
    p256dh: subscription.p256dh,
    auth_key: subscription.auth,
    alerts: Boolean(prefs.alerts),
    digests: Boolean(prefs.digests),
    device_label: deviceLabel.slice(0, 60),
  });
  if (error) return /does not exist|schema cache/i.test(error.message) ? 'Run migration 0021_push_subscriptions.sql in Supabase first.' : "Couldn't save it. Try again.";
  return null;
}

export async function removePushSubscription(endpoint: string): Promise<void> {
  const { client, user } = await getCurrentUser();
  if (!user) return;
  await client.from('push_subscriptions').delete().eq('endpoint', endpoint);
}

// Sends a test to this phone. Returns a short message for the card.
export async function sendTestPush(endpoint: string): Promise<string> {
  const { client, user } = await getCurrentUser();
  if (!user) return 'Sign in first.';
  if (!pushConfigured()) return 'The VAPID keys are not set in Vercel yet.';
  const { data } = await client.from('push_subscriptions').select('endpoint, p256dh, auth_key').eq('endpoint', endpoint).maybeSingle();
  if (!data) return 'This phone is not signed up. Turn notifications off and on again.';
  const result = await sendPushTo(getServiceClient(), [data], testPush(), 'high');
  if (result.sent > 0) return 'Test sent. It should arrive in a few seconds.';
  if (result.removed > 0) return 'This phone stopped accepting notifications. Turn them on again.';
  return explainPushProblem(result.problem);
}

// Turns what went wrong into the one setting to fix.
function explainPushProblem(problem: string | undefined): string {
  if (!problem) return 'The push service did not accept it. Check the VAPID keys in Vercel.';
  if (problem.includes('not a pair')) return 'The two VAPID keys in Vercel are not a pair. Make a new pair with scripts/generate-vapid-keys.mjs, set both, redeploy, then turn notifications off and on.';
  if (problem.includes('VAPID_SUBJECT')) return 'VAPID_SUBJECT in Vercel must be mailto: followed by your email, like mailto:you@gmail.com. Fix it and redeploy.';
  if (problem.includes('look wrong')) return 'A VAPID key in Vercel is not in the right format. Make a new pair with scripts/generate-vapid-keys.mjs, set both, redeploy, then turn notifications off and on.';
  if (/BadJwtToken|InvalidSigner|VapidPkHashMismatch|unauthori[sz]ed|403/i.test(problem)) {
    return `The push service refused the site's signature (${problem}). This phone was probably signed up with other keys: turn notifications off and on, then send a test again.`;
  }
  return `The push service did not accept it (${problem}).`;
}
