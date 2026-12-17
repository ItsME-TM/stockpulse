// Web push without a package: encrypts a message for one phone (RFC 8291, aes128gcm) and signs the request with the
// site's VAPID key (RFC 8292), using only Node's own crypto. Apple, Google and Mozilla all accept this format.
import { createECDH, createCipheriv, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto';

export interface PushTarget {
  endpoint: string; // the push service URL the phone gave us
  p256dh: string; // the phone's public key (base64url)
  auth: string; // the phone's 16-byte secret (base64url)
}

export interface VapidKeys {
  publicKey: string; // base64url, 65 bytes uncompressed P-256 point
  privateKey: string; // base64url, 32 bytes
  subject: string; // mailto: or https: address the push service can contact
}

export interface PushOptions {
  ttlSeconds?: number; // how long the push service keeps it while the phone is offline
  urgency?: 'very-low' | 'low' | 'normal' | 'high';
}

const RECORD_SIZE = 4096;
const KEY_LENGTH = 16;
const NONCE_LENGTH = 12;
const SALT_LENGTH = 16;
const TAG_LENGTH = 16;
// A record holds the message, one delimiter byte and the 16-byte tag; stay well inside it.
export const MAX_PAYLOAD_BYTES = 3000;
const JWT_LIFETIME_SECONDS = 12 * 60 * 60;
const DEFAULT_TTL_SECONDS = 24 * 60 * 60;

export function fromBase64Url(value: string): Buffer {
  return Buffer.from(value.replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_'), 'base64url');
}

function hkdf(salt: Buffer, ikm: Buffer, info: Buffer, length: number): Buffer {
  return Buffer.from(hkdfSync('sha256', ikm, salt, info, length));
}

export interface EncryptedBody {
  body: Buffer;
  // Exposed for tests only.
  salt: Buffer;
  serverPublicKey: Buffer;
}

// aes128gcm content coding with a fresh key pair and salt for every message.
export function encryptPayload(payload: string, target: Pick<PushTarget, 'p256dh' | 'auth'>): EncryptedBody {
  const plaintext = Buffer.from(payload, 'utf8');
  if (plaintext.length > MAX_PAYLOAD_BYTES) throw new Error(`Push message too long (${plaintext.length} bytes)`);
  const clientPublicKey = fromBase64Url(target.p256dh);
  const authSecret = fromBase64Url(target.auth);
  if (clientPublicKey.length !== 65) throw new Error('Bad push subscription key');
  if (authSecret.length !== 16) throw new Error('Bad push subscription secret');

  const server = createECDH('prime256v1');
  const serverPublicKey = server.generateKeys();
  const sharedSecret = server.computeSecret(clientPublicKey);
  const salt = randomBytes(SALT_LENGTH);

  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0', 'utf8'), clientPublicKey, serverPublicKey]);
  const ikm = hkdf(authSecret, sharedSecret, keyInfo, 32);
  const contentKey = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), KEY_LENGTH);
  const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0', 'utf8'), NONCE_LENGTH);

  const cipher = createCipheriv('aes-128-gcm', contentKey, nonce);
  // 0x02 marks the last (and only) record.
  const encrypted = Buffer.concat([cipher.update(Buffer.concat([plaintext, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);

  const header = Buffer.alloc(SALT_LENGTH + 4 + 1);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, SALT_LENGTH);
  header.writeUInt8(serverPublicKey.length, SALT_LENGTH + 4);
  return { body: Buffer.concat([header, serverPublicKey, encrypted]), salt, serverPublicKey };
}

// Values pasted into Vercel often carry spaces, quotes or a bare email. Clean them the way a person would read them.
function cleanValue(value: string): string {
  return value.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
}

export function cleanSubject(subject: string): string {
  const value = cleanValue(subject);
  if (/^[^\s@:]+@[^\s@]+\.[^\s@]+$/.test(value)) return `mailto:${value}`;
  return value;
}

// Checks the keys and subject before anything is sent, so a wrong setting gets a plain reason instead of a 403.
export function checkVapid(raw: VapidKeys): VapidKeys {
  const vapid = { publicKey: cleanValue(raw.publicKey), privateKey: cleanValue(raw.privateKey), subject: cleanSubject(raw.subject) };
  const publicKey = fromBase64Url(vapid.publicKey);
  const privateKey = fromBase64Url(vapid.privateKey);
  if (publicKey.length !== 65 || privateKey.length !== 32) throw new Error('VAPID keys look wrong: make them with scripts/generate-vapid-keys.mjs');
  const ecdh = createECDH('prime256v1');
  try {
    ecdh.setPrivateKey(privateKey);
  } catch {
    throw new Error('VAPID keys look wrong: make them with scripts/generate-vapid-keys.mjs');
  }
  if (!ecdh.getPublicKey().equals(publicKey)) throw new Error('VAPID keys are not a pair: the public and private key came from different runs');
  if (!/^mailto:[^\s@]+@[^\s@]+$/.test(vapid.subject) && !/^https:\/\/[^\s]+$/.test(vapid.subject)) {
    throw new Error('VAPID_SUBJECT must be mailto: and an email address, or an https: address');
  }
  return vapid;
}

// The signed token that tells the push service which site sends this (valid for 12 hours, for that push service only).
export function vapidAuthorization(endpoint: string, rawVapid: VapidKeys, nowSeconds = Math.floor(Date.now() / 1000)): string {
  const vapid = checkVapid(rawVapid);
  const publicKey = fromBase64Url(vapid.publicKey);
  const privateKey = fromBase64Url(vapid.privateKey);
  const key = createPrivateKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      d: privateKey.toString('base64url'),
      x: publicKey.subarray(1, 33).toString('base64url'),
      y: publicKey.subarray(33, 65).toString('base64url'),
    },
    format: 'jwk',
  });
  const header = Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })).toString('base64url');
  const claims = Buffer.from(JSON.stringify({ aud: new URL(endpoint).origin, exp: nowSeconds + JWT_LIFETIME_SECONDS, sub: vapid.subject })).toString('base64url');
  const unsigned = `${header}.${claims}`;
  const signature = sign('sha256', Buffer.from(unsigned), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `vapid t=${unsigned}.${signature}, k=${publicKey.toString('base64url')}`;
}

// Push services answer 404 / 410 when the phone has left (app removed, notifications turned off): delete those.
export const GONE_STATUSES = [404, 410];

export interface PushResponse {
  status: number; // 201 = accepted
  reason: string; // what the push service said when it refused, e.g. BadJwtToken (empty when accepted)
}

// Apple answers {"reason":"BadJwtToken"}; Google and Mozilla answer plain text or JSON with a message.
export function refusalReason(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  try {
    const parsed = JSON.parse(trimmed) as { reason?: unknown; message?: unknown; error?: unknown };
    const value = parsed.reason ?? parsed.message ?? parsed.error;
    if (typeof value === 'string') return value.slice(0, 200);
  } catch {
    // not JSON
  }
  return trimmed.replace(/\s+/g, ' ').slice(0, 200);
}

// Sends one message to one phone. Returns the push service's HTTP status and, when refused, its reason.
export async function sendWebPush(target: PushTarget, payload: string, vapid: VapidKeys, options: PushOptions = {}): Promise<PushResponse> {
  const endpoint = new URL(target.endpoint);
  if (endpoint.protocol !== 'https:') throw new Error('Push endpoint must be https');
  const { body } = encryptPayload(payload, target);
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: vapidAuthorization(target.endpoint, vapid),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(options.ttlSeconds ?? DEFAULT_TTL_SECONDS),
      Urgency: options.urgency ?? 'normal',
    },
    body: new Uint8Array(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (response.ok) return { status: response.status, reason: '' };
  const text = await response.text().catch(() => '');
  return { status: response.status, reason: refusalReason(text) };
}
