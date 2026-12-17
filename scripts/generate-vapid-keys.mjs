// Makes the key pair for phone push notifications. Run once: node scripts/generate-vapid-keys.mjs
// Put the three lines in Vercel (Settings > Environment Variables, Production), then redeploy.
// Keep VAPID_PRIVATE_KEY secret. Changing the keys later means each phone has to turn notifications on again.
import { createECDH } from 'node:crypto';

const ecdh = createECDH('prime256v1');
ecdh.generateKeys();
console.log(`NEXT_PUBLIC_VAPID_PUBLIC_KEY=${ecdh.getPublicKey().toString('base64url')}`);
// The private key is 32 bytes; pad it in the rare case it starts with a zero byte.
const privateKey = Buffer.concat([Buffer.alloc(32), ecdh.getPrivateKey()]).subarray(-32);
console.log(`VAPID_PRIVATE_KEY=${privateKey.toString('base64url')}`);
console.log('VAPID_SUBJECT=mailto:you@example.com   <- your own email address');
