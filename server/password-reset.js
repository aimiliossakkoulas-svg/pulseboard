import crypto from 'node:crypto';
import { query, withTransaction } from './db.js';
import { hashPassword } from './passwords.js';

const TOKEN_TTL_MS = 30 * 60 * 1000;
const TOKEN_PATTERN = /^[a-f0-9]{64}$/i;
const RESET_MESSAGE = 'If an account exists for that email, a password reset link has been sent.';

function tokenHash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function passwordResetMessage() {
  return RESET_MESSAGE;
}

export function resetEmailConfiguration() {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  const baseUrl = process.env.APP_BASE_URL || process.env.WEB_BASE_URL ||
    (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:3000');
  return { apiKey, from, baseUrl };
}

export function canSendResetEmail() {
  const { apiKey, from, baseUrl } = resetEmailConfiguration();
  return Boolean(apiKey && from && baseUrl);
}

export async function sendPasswordResetEmail({ email, token }) {
  const { apiKey, from, baseUrl } = resetEmailConfiguration();
  if (!apiKey || !from || !baseUrl) {
    throw new Error('Password reset email is not configured');
  }

  const url = new URL('/reset-password', baseUrl);
  url.searchParams.set('token', token);
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to: [email],
      subject: 'Reset your PulseBoard password',
      text: `We received a request to reset your PulseBoard password.\n\nOpen this link to choose a new password: ${url.href}\n\nThis link expires in 30 minutes and can only be used once. If you did not request this, you can ignore this email.`
    }),
    signal: AbortSignal.timeout(10000)
  });

  if (!response.ok) {
    throw new Error(`Password reset email provider returned ${response.status}`);
  }
}

export async function requestPasswordReset(email) {
  const existing = await query('SELECT id FROM users WHERE LOWER(email) = $1', [email]);
  if (existing.rowCount === 0) return null;

  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MS).toISOString();
  await withTransaction(async (run) => {
    await run(
      'INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES ($1, $2, $3)',
      [tokenHash(token), existing.rows[0].id, expiresAt]
    );
  });
  return token;
}

export async function discardPasswordReset(token) {
  if (!token) return;
  await query('DELETE FROM password_reset_tokens WHERE token_hash = $1', [tokenHash(token)]);
}

export async function completePasswordResetRequest(token) {
  const hash = tokenHash(token);
  const existing = await query('SELECT user_id FROM password_reset_tokens WHERE token_hash = $1', [hash]);
  if (existing.rowCount > 0) {
    await query('DELETE FROM password_reset_tokens WHERE user_id = $1 AND token_hash <> $2', [existing.rows[0].user_id, hash]);
  }
}

export async function resetPassword(token, password) {
  if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) return false;

  return withTransaction(async (run) => {
    const found = await run(
      'SELECT user_id FROM password_reset_tokens WHERE token_hash = $1 AND expires_at > CURRENT_TIMESTAMP',
      [tokenHash(token)]
    );
    if (found.rowCount === 0) return false;

    const userId = found.rows[0].user_id;
    const consumed = await run(
      'DELETE FROM password_reset_tokens WHERE user_id = $1 AND token_hash = $2 RETURNING user_id',
      [userId, tokenHash(token)]
    );
    if (consumed.rowCount === 0) return false;

    await run('UPDATE users SET password_hash = $1 WHERE id = $2', [hashPassword(password), userId]);
    await run('DELETE FROM sessions WHERE user_id = $1', [userId]);
    await run('DELETE FROM password_reset_tokens WHERE user_id = $1', [userId]);
    return true;
  });
}
