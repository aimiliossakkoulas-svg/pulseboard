import crypto from 'node:crypto';

const SHA256 = /^[a-f0-9]{64}$/i;
const SCRYPT = /^scrypt\$([a-f0-9]{32})\$([a-f0-9]{128})$/i;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const digest = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${digest}`;
}

export function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;

  const match = SCRYPT.exec(stored);
  if (match) {
    const digest = crypto.scryptSync(password, match[1], 64);
    return crypto.timingSafeEqual(digest, Buffer.from(match[2], 'hex'));
  }

  if (SHA256.test(stored)) {
    const digest = crypto.createHash('sha256').update(password).digest();
    return crypto.timingSafeEqual(digest, Buffer.from(stored, 'hex'));
  }

  return false;
}
