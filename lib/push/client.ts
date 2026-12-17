// Browser-side push helpers (no server imports): can this phone get push, and the key format the browser wants.
export type PushSupport = 'ok' | 'not-configured' | 'install-first' | 'unsupported';

export interface BrowserInfo {
  userAgent: string;
  standalone: boolean; // opened from the Home Screen icon
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
}

export function pushSupportFor(publicKey: string, browser: BrowserInfo): PushSupport {
  if (!publicKey) return 'not-configured';
  const ios = /iphone|ipad|ipod/i.test(browser.userAgent);
  // iPhone and iPad only allow web push for apps added to the Home Screen and opened from there.
  if (ios && !browser.standalone) return 'install-first';
  if (!browser.hasServiceWorker || !browser.hasPushManager || !browser.hasNotification) return 'unsupported';
  return 'ok';
}

export function pushSupport(publicKey: string): PushSupport {
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
  return pushSupportFor(publicKey, {
    userAgent: navigator.userAgent,
    standalone,
    hasServiceWorker: 'serviceWorker' in navigator,
    hasPushManager: 'PushManager' in window,
    hasNotification: 'Notification' in window,
  });
}

// VAPID keys are URL-safe base64; the browser wants raw bytes.
export function urlBase64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

// Was this subscription made with the key the site uses now?
export function sameKey(current: ArrayBuffer | null | undefined, expected: Uint8Array): boolean {
  if (!current) return false;
  const bytes = new Uint8Array(current);
  return bytes.length === expected.length && bytes.every((byte, i) => byte === expected[i]);
}
