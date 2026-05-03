import React from 'react';

export default function StillThere({ task, onResume, onDismiss }) {
  return (
    <div className="screen">
      <div className="header">
        <img src="/time.png" alt="" className="header-logo-img" />
        <div className="header-title">Time Tracker</div>
      </div>

      <div className="body" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
        <div className="still-there-icon">⏸</div>

        <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 8 }}>
          Are you still there?
        </div>
        <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 20, maxWidth: 240 }}>
          Tracking paused after 10 minutes of inactivity.
        </div>

        {task && (
          <div
            style={{
              background: 'var(--surface2)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-sm)',
              padding: '8px 14px',
              fontSize: 12,
              color: 'var(--muted)',
              marginBottom: 20,
              width: '100%',
            }}
          >
            <span style={{ color: 'var(--text)', fontWeight: 500 }}>{task}</span>
          </div>
        )}

        <div className="btn-row" style={{ width: '100%' }}>
          <button className="btn btn-primary" onClick={onResume}>Yes, resume</button>
          <button className="btn btn-ghost" onClick={onDismiss}>Not now</button>
        </div>
      </div>

      <div className="footer">
        <div style={{ fontSize: 11, color: 'var(--muted)' }}>Nap.AI Time Tracker</div>
      </div>
    </div>
  );
}
