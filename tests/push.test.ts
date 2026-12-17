// Phone push: the encryption a phone can read back, the signed VAPID token, the short notification texts and who can get push.
import { describe, expect, it } from 'vitest';
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { checkVapid, cleanSubject, encryptPayload, fromBase64Url, MAX_PAYLOAD_BYTES, refusalReason, vapidAuthorization } from '@/lib/push/webpush';
import { alertsPush, briefPush, digestPush, weeklyPush } from '@/lib/push/messages';
import { pushSupportFor, sameKey, urlBase64ToBytes } from '@/lib/push/client';

// Plays the phone: decrypts an aes128gcm body with the phone's private key and secret (RFC 8291).
function decryptLikeAPhone(body: Buffer, phone: ReturnType<typeof createECDH>, authSecret: Buffer): string {
  const salt = body.subarray(0, 16);
  const recordSize = body.readUInt32BE(16);
  const keyLength = body.readUInt8(20);
  const serverPublicKey = body.subarray(21, 21 + keyLength);
  const ciphertext = body.subarray(21 + keyLength);
  expect(recordSize).toBe(4096);
  const shared = phone.computeSecret(serverPublicKey);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), phone.getPublicKey(), serverPublicKey]);
  const ikm = Buffer.from(hkdfSync('sha256', shared, authSecret, keyInfo, 32));
  const key = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const decipher = createDecipheriv('aes-128-gcm', key, nonce);
  decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  const plain = Buffer.concat([decipher.update(ciphertext.subarray(0, ciphertext.length - 16)), decipher.final()]);
  expect(plain[plain.length - 1]).toBe(2); // last-record delimiter
  return plain.subarray(0, plain.length - 1).toString('utf8');
}

function newPhone() {
  const phone = createECDH('prime256v1');
  phone.generateKeys();
  const auth = randomBytes(16);
  return { phone, auth, p256dh: phone.getPublicKey().toString('base64url'), authText: auth.toString('base64url') };
}

function newVapid() {
  const keys = createECDH('prime256v1');
  keys.generateKeys();
  return {
    publicKey: keys.getPublicKey().toString('base64url'),
    privateKey: Buffer.concat([Buffer.alloc(32), keys.getPrivateKey()]).subarray(-32).toString('base64url'),
    subject: 'mailto:test@example.com',
  };
}

describe('push encryption', () => {
  it('a phone can read the message back', () => {
    const { phone, auth, p256dh, authText } = newPhone();
    const message = JSON.stringify({ title: 'StockPulse alert', body: 'JKH.N0000 is at Rs 21.50, at or below your stop of Rs 22.00 ✓' });
    const { body } = encryptPayload(message, { p256dh, auth: authText });
    expect(decryptLikeAPhone(body, phone, auth)).toBe(message);
  });

  it('uses a new key and salt for every message', () => {
    const { p256dh, authText } = newPhone();
    const first = encryptPayload('same', { p256dh, auth: authText });
    const second = encryptPayload('same', { p256dh, auth: authText });
    expect(first.salt.equals(second.salt)).toBe(false);
    expect(first.serverPublicKey.equals(second.serverPublicKey)).toBe(false);
  });

  it('accepts keys with padding or standard base64 characters', () => {
    const { phone, auth, p256dh, authText } = newPhone();
    const standard = Buffer.from(p256dh, 'base64url').toString('base64');
    const { body } = encryptPayload('hello', { p256dh: standard, auth: `${authText}==` });
    expect(decryptLikeAPhone(body, phone, auth)).toBe('hello');
  });

  it('refuses a message that is too long or a broken subscription', () => {
    const { p256dh, authText } = newPhone();
    expect(() => encryptPayload('x'.repeat(MAX_PAYLOAD_BYTES + 1), { p256dh, auth: authText })).toThrow(/too long/);
    expect(() => encryptPayload('hi', { p256dh: 'abc', auth: authText })).toThrow(/key/);
    expect(() => encryptPayload('hi', { p256dh, auth: 'abc' })).toThrow(/secret/);
  });
});

describe('VAPID token', () => {
  it('is signed with the site key, for that push service, for 12 hours', () => {
    const vapid = newVapid();
    const now = 1_800_000_000;
    const header = vapidAuthorization('https://web.push.apple.com/QWERTY123', vapid, now);
    const match = header.match(/^vapid t=([^,]+), k=(.+)$/);
    expect(match).not.toBeNull();
    const [token, key] = [match![1], match![2]];
    expect(key).toBe(vapid.publicKey);
    const [head, claims, signature] = token.split('.');
    expect(JSON.parse(Buffer.from(head, 'base64url').toString())).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toEqual({ aud: 'https://web.push.apple.com', exp: now + 12 * 3600, sub: 'mailto:test@example.com' });

    const publicKey = fromBase64Url(vapid.publicKey);
    const jwk = { kty: 'EC', crv: 'P-256', x: publicKey.subarray(1, 33).toString('base64url'), y: publicKey.subarray(33).toString('base64url') };
    const ok = verify('sha256', Buffer.from(`${head}.${claims}`), { key: createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'));
    expect(ok).toBe(true);
  });

  it('refuses keys that are not a pair', () => {
    const a = newVapid();
    const b = newVapid();
    expect(() => vapidAuthorization('https://web.push.apple.com/x', { ...a, publicKey: b.publicKey })).toThrow(/not a pair/);
  });

  it('cleans pasted values and adds mailto: to a bare email', () => {
    const vapid = newVapid();
    const cleaned = checkVapid({ publicKey: ` "${vapid.publicKey}"\n`, privateKey: `'${vapid.privateKey}' `, subject: ' you@gmail.com ' });
    expect(cleaned).toEqual({ publicKey: vapid.publicKey, privateKey: vapid.privateKey, subject: 'mailto:you@gmail.com' });
    expect(cleanSubject('https://stockpulse.example')).toBe('https://stockpulse.example');
    expect(cleanSubject('mailto:a@b.co')).toBe('mailto:a@b.co');
  });

  it('refuses a subject Apple would reject', () => {
    const vapid = newVapid();
    for (const subject of ['StockPulse', 'http://site.example', 'mailto:', 'mailto:not an email']) {
      expect(() => checkVapid({ ...vapid, subject })).toThrow(/VAPID_SUBJECT/);
    }
  });

  it('reads the reason a push service gives', () => {
    expect(refusalReason('{"reason":"BadJwtToken"}')).toBe('BadJwtToken');
    expect(refusalReason('{"message":"invalid JWT provided"}')).toBe('invalid JWT provided');
    expect(refusalReason('  unauthorized \n request ')).toBe('unauthorized request');
    expect(refusalReason('')).toBe('');
  });

  it('explains wrong keys', () => {
    expect(() => vapidAuthorization('https://fcm.googleapis.com/x', { publicKey: 'short', privateKey: 'short', subject: 'mailto:a@b.c' })).toThrow(/VAPID keys look wrong/);
  });
});

describe('phone key check', () => {
  it('spots a phone signed up with another key', () => {
    const key = urlBase64ToBytes(newVapid().publicKey);
    expect(sameKey(key.slice().buffer, key)).toBe(true);
    expect(sameKey(urlBase64ToBytes(newVapid().publicKey).buffer, key)).toBe(false);
    expect(sameKey(null, key)).toBe(false);
    expect(urlBase64ToBytes(` "${Buffer.from(key).toString('base64url')}" `)).toEqual(key);
  });
});

describe('notification texts', () => {
  it('one alert: the alert itself, opening the portfolio', () => {
    const push = alertsPush([{ key: 'stop:1:22', message: 'JKH is at Rs 21.50, at or below your stop of Rs 22.00.' }]);
    expect(push).toEqual({ title: 'StockPulse alert', body: 'JKH is at Rs 21.50, at or below your stop of Rs 22.00.', url: '/portfolio' });
  });

  it('several alerts: the first one and how many more', () => {
    const push = alertsPush([
      { key: 'target:1:30', message: 'COMB hit your target.' },
      { key: 'move:2', message: 'HNB up 6%.' },
      { key: 'disclosure:9', message: 'Rights issue.' },
    ]);
    expect(push.title).toBe('StockPulse: 3 alerts');
    expect(push.body).toBe('COMB hit your target. (+2 more in Telegram)');
  });

  it('disclosures only open the Activity page', () => {
    const push = alertsPush([{ key: 'disclosure:9', message: 'Take-over offer for XYZ.' }]);
    expect(push.title).toBe('StockPulse: new CSE disclosure');
    expect(push.url).toBe('/activity');
  });

  it('keeps long alerts to about two lines', () => {
    const push = alertsPush([{ key: 'a', message: 'word '.repeat(100) }, { key: 'b', message: 'x' }]);
    expect(push.body.length).toBeLessThanOrEqual(180);
    expect(push.body.endsWith('(+1 more in Telegram)')).toBe(true);
  });

  it('digest ready, with the brief headline when there is one', () => {
    expect(digestPush('evening', 'ASPI up 1.2% on bank buying')).toEqual({
      title: 'Evening digest is ready',
      body: 'ASPI up 1.2% on bank buying · Full digest in Telegram.',
      url: '/',
      tag: 'digest-evening',
    });
    expect(digestPush('morning', null).body).toBe('Open Telegram to read it.');
    expect(digestPush('morning', null).title).toBe('Morning digest is ready');
  });

  it('weekly report and late brief', () => {
    expect(weeklyPush().url).toBe('/performance');
    expect(briefPush({ headline: 'Banks lead a quiet day', mood: 'bullish' })).toEqual({ title: 'Market brief: Bullish', body: 'Banks lead a quiet day', url: '/', tag: 'brief' });
  });
});

describe('who can get push', () => {
  const browser = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', standalone: true, hasServiceWorker: true, hasPushManager: true, hasNotification: true };

  it('iPhone from the Home Screen icon: yes', () => {
    expect(pushSupportFor('KEY', browser)).toBe('ok');
  });

  it('iPhone in Safari: add to Home Screen first', () => {
    expect(pushSupportFor('KEY', { ...browser, standalone: false })).toBe('install-first');
  });

  it('no keys yet, or a browser without push', () => {
    expect(pushSupportFor('', browser)).toBe('not-configured');
    expect(pushSupportFor('KEY', { ...browser, userAgent: 'Android', standalone: false, hasPushManager: false })).toBe('unsupported');
  });

  it('turns the public key into the bytes the browser wants', () => {
    const vapid = newVapid();
    expect(Buffer.from(urlBase64ToBytes(vapid.publicKey)).equals(fromBase64Url(vapid.publicKey))).toBe(true);
  });
});
