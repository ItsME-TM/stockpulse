'use client';

// Admin > Phone notifications: turns push on or off for this phone, picks alerts and/or digests, sends a test.
// iPhone only allows web push for apps opened from the Home Screen icon, so it says so in Safari.
import { useEffect, useState } from 'react';
import { loadPushPrefs, PushPrefs, removePushSubscription, savePushSubscription, sendTestPush } from '@/app/admin/push-actions';
import { pushSupport, PushSupport, sameKey, urlBase64ToBytes } from '@/lib/push/client';

const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? '';
const WORKER_READY_TIMEOUT_MS = 5000;
const DEFAULT_PREFS: PushPrefs = { alerts: true, digests: true };

const SUPPORT_TEXT: Record<Exclude<PushSupport, 'ok'>, string> = {
  'not-configured': 'Not set up yet: the VAPID keys need adding in Vercel.',
  'install-first': 'On iPhone, open StockPulse from its Home Screen icon (Share > Add to Home Screen), then turn this on there.',
  unsupported: "This browser can't show notifications.",
};

async function registration(): Promise<ServiceWorkerRegistration | null> {
  await navigator.serviceWorker.register('/sw.js').catch(() => null);
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), WORKER_READY_TIMEOUT_MS));
  return Promise.race([navigator.serviceWorker.ready, timeout]);
}

function deviceLabel(): string {
  const agent = navigator.userAgent;
  if (/iphone/i.test(agent)) return 'iPhone';
  if (/ipad/i.test(agent)) return 'iPad';
  if (/android/i.test(agent)) return 'Android';
  return 'Computer';
}

export default function PushSettings() {
  const [support, setSupport] = useState<PushSupport | null>(null);
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<PushPrefs>(DEFAULT_PREFS);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const found = pushSupport(VAPID_PUBLIC_KEY);
    setSupport(found);
    if (found !== 'ok') return;
    (async () => {
      const worker = await registration();
      const subscription = await worker?.pushManager.getSubscription();
      if (!subscription) return;
      const saved = await loadPushPrefs(subscription.endpoint);
      if (saved) {
        setEndpoint(subscription.endpoint);
        setPrefs(saved);
      }
    })().catch(() => undefined);
  }, []);

  async function turnOn(next: PushPrefs) {
    setBusy(true);
    setMessage(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setMessage('Notifications are blocked. Allow them for StockPulse in your phone settings.');
        return;
      }
      const worker = await registration();
      if (!worker) {
        setMessage("The app's background worker isn't running. Close and reopen the app, then try again.");
        return;
      }
      const serverKey = urlBase64ToBytes(VAPID_PUBLIC_KEY);
      let subscription = await worker.pushManager.getSubscription();
      // A phone signed up with older keys would be refused by the push service, so sign it up again with the current key.
      if (subscription && !sameKey(subscription.options.applicationServerKey, serverKey)) {
        await subscription.unsubscribe();
        subscription = null;
      }
      subscription ??= await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: serverKey });
      const json = subscription.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) {
        setMessage('This browser gave an incomplete subscription.');
        return;
      }
      const error = await savePushSubscription({ endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth }, next, deviceLabel());
      if (error) {
        setMessage(error);
        return;
      }
      setEndpoint(json.endpoint);
      setPrefs(next);
    } catch {
      setMessage("Couldn't turn notifications on. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    setMessage(null);
    try {
      const worker = await registration();
      const subscription = await worker?.pushManager.getSubscription();
      if (endpoint) await removePushSubscription(endpoint);
      await subscription?.unsubscribe();
      setEndpoint(null);
    } finally {
      setBusy(false);
    }
  }

  async function changePref(key: keyof PushPrefs, value: boolean) {
    const next = { ...prefs, [key]: value };
    if (!next.alerts && !next.digests) return turnOff();
    await turnOn(next);
  }

  async function test() {
    if (!endpoint) return;
    setBusy(true);
    setMessage(await sendTestPush(endpoint).catch(() => 'The test did not go out. Try again.'));
    setBusy(false);
  }

  const on = endpoint !== null;
  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Phone notifications</h2>
          <p className="text-xs muted">Push to this phone, as well as Telegram. Each phone is set on its own.</p>
        </div>
        {support === 'ok' && (
          <button
            type="button"
            role="switch"
            aria-checked={on}
            disabled={busy}
            onClick={() => (on ? turnOff() : turnOn(prefs))}
            className={on ? 'btn-primary' : 'btn'}
          >
            {busy && <span className="spinner" aria-hidden="true" />}
            <span>{on ? 'On for this phone' : 'Turn on'}</span>
          </button>
        )}
      </div>
      {support !== null && support !== 'ok' && <p className="text-sm">{SUPPORT_TEXT[support]}</p>}
      {support === 'ok' && on && (
        <div className="space-y-2 text-sm">
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" checked={prefs.alerts} disabled={busy} onChange={(event) => changePref('alerts', event.currentTarget.checked)} />
            Live alerts during trading: stops, targets, your price rules, big moves and CSE disclosures
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" checked={prefs.digests} disabled={busy} onChange={(event) => changePref('digests', event.currentTarget.checked)} />
            Digest ready: morning and evening digest, weekly report, late market brief
          </label>
          <button type="button" className="btn" disabled={busy} onClick={test}>
            Send a test
          </button>
        </div>
      )}
      {message && <p className="text-sm">{message}</p>}
    </section>
  );
}
