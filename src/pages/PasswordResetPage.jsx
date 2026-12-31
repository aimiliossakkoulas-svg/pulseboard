import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

function PasswordResetPage({ mode, apiUrl, initialEmail = '', onResetComplete }) {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const isReset = mode === 'reset';

  async function handleSubmit(event) {
    event.preventDefault();
    setMessage('');
    setError('');

    if (isReset && password !== confirmation) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch(`${apiUrl}/api/auth/${isReset ? 'reset-password' : 'forgot-password'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isReset ? { token, password } : { email })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to complete your request.');

      setMessage(data.message);
      if (isReset) {
        setPassword('');
        setConfirmation('');
        onResetComplete();
      }
    } catch (requestError) {
      setError(requestError.message || 'Unable to complete your request.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="app-shell">
      <main className="panel auth-panel" aria-label={isReset ? 'Reset password' : 'Forgot password'}>
        <h1 className="section-title">{isReset ? 'Choose a new password' : 'Forgot your password?'}</h1>
        {!isReset && <p>Enter your email and we’ll send you a link to reset your password.</p>}
        {isReset && !token ? (
          <p role="alert">This reset link is invalid. <Link to="/forgot-password">Request a new link</Link>.</p>
        ) : (
          <form className="auth-form" onSubmit={handleSubmit}>
            {!isReset ? (
              <label>
                Email
                <input type="email" value={email} autoComplete="email" required onChange={(event) => setEmail(event.target.value)} />
              </label>
            ) : (
              <>
                <label>
                  New password
                  <input type="password" value={password} autoComplete="new-password" minLength={8} maxLength={128} required onChange={(event) => setPassword(event.target.value)} />
                </label>
                <label>
                  Confirm new password
                  <input type="password" value={confirmation} autoComplete="new-password" minLength={8} maxLength={128} required onChange={(event) => setConfirmation(event.target.value)} />
                </label>
              </>
            )}
            <button type="submit" disabled={submitting}>{submitting ? 'Please wait…' : isReset ? 'Reset password' : 'Send reset link'}</button>
          </form>
        )}
        {message && <p className="auth-message" role="status" aria-live="polite">{message}</p>}
        {error && <p className="auth-error" role="alert">{error}</p>}
        {isReset && <Link to="/forgot-password">Request a new reset link</Link>}
        <Link to="/login">Back to sign in</Link>
      </main>
    </div>
  );
}

export default PasswordResetPage;
