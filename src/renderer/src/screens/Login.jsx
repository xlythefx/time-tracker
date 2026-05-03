import React, { useState } from 'react';

export default function Login({ snapshot, onAuthed }) {
  const [email, setEmail]         = useState('');
  const [password, setPassword]   = useState('');
  const [busy, setBusy]           = useState(false);
  const [error, setError]         = useState('');

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const res = await window.api.login(email, password);
      if (res?.developer) { onAuthed(); }
      else { setError(res?.error || 'Login failed'); }
    } catch (e) {
      setError(e?.message || 'Login failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="screen" style={{ justifyContent: 'center', padding: '32px 24px' }}>
      <img src="/time.png" alt="Nap.AI" className="login-logo-img" />
      <div style={{ textAlign: 'center', marginBottom: 28 }}>
        <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>Nap.AI Time Tracker</div>
        <div style={{ fontSize: 12, color: 'var(--muted)' }}>Sign in to start tracking</div>
      </div>

      <form onSubmit={submit}>
        <div className="field">
          <label>Email</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Enter your email here"
            required
            autoFocus
          />
        </div>
        <div className="field">
          <label>Password</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password here"
            required
          />
        </div>

        {error && <div className="error-msg">{error}</div>}

        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>

    </div>
  );
}
