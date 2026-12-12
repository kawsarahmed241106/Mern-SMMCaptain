// AES-256-GCM encryption for secrets stored in MongoDB (WhatsApp API tokens).
// The key comes from CREDENTIALS_ENCRYPTION_KEY and never leaves the server.
import crypto from 'node:crypto';
import { env } from '../config/env.js';

const PREFIX = 'enc:v1:';
const key = () => crypto.createHash('sha256').update(env.credentialsKey).digest();

export function encryptSecret(plain) {
  if (!plain) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return PREFIX + [iv, cipher.getAuthTag(), data].map(part => part.toString('base64')).join('.');
}

/** Returns the plain secret, or '' if it is empty or cannot be decrypted (e.g. the key changed). */
export function decryptSecret(stored) {
  if (!stored || !String(stored).startsWith(PREFIX)) return '';
  try {
    const [iv, tag, data] = String(stored).slice(PREFIX.length).split('.').map(part => Buffer.from(part, 'base64'));
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

/** "••••abcd": enough for an admin to recognise a saved secret without revealing it. */
export function maskSecret(plain) {
  if (!plain) return '';
  return `••••${plain.length > 8 ? plain.slice(-4) : ''}`;
}

/** Constant-time string comparison. */
export function safeEqual(a, b) {
  const left = Buffer.from(String(a ?? ''));
  const right = Buffer.from(String(b ?? ''));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}
