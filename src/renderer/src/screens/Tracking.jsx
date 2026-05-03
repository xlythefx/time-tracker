import React, { useEffect, useState, useRef } from 'react';

function fmt(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

// "Feb 03, 2025 - 12:44 PM" in Asia/Manila (GMT+8). Accepts either an mtime
// (ms epoch) or the API-format string "YYYY-MM-DD HH:MM:SS".
const PH_DATE_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Manila',
  month: 'short', day: '2-digit', year: 'numeric',
});
const PH_TIME_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Manila',
  hour: 'numeric', minute: '2-digit', hour12: true,
});
function fmtShotTime(input) {
  if (input == null) return '';
  let d;
  if (typeof input === 'number') {
    d = new Date(input);
  } else {
    // The "YYYY-MM-DD HH:MM:SS" string was produced from a local Date — treat
    // the same way (parse as local, then format in Manila).
    const m = String(input).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/);
    d = m
      ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])
      : new Date(input);
  }
  if (Number.isNaN(d.getTime())) return '';
  return `${PH_DATE_FMT.format(d)} - ${PH_TIME_FMT.format(d)}`;
}

export default function Tracking({ snapshot, onLogout }) {
  const [status, setStatus]       = useState({ running: false });
  const [projects, setProjects]   = useState([]);
  const [projectId, setProjectId] = useState('');
  const [busy, setBusy]           = useState(false);
  const [error, setError]         = useState('');
  const [today, setToday]         = useState({ active_seconds: 0, idle_seconds: 0, timezone_label: 'PHT', timezone: 'Asia/Manila' });
  const [showSettings, setShowSettings] = useState(false);
  const [latestShot, setLatestShot] = useState(null); // { dataUrl, takenAt, mtime }
  const tickRef                   = useRef(null);
  const lastShotMtimeRef          = useRef(0);

  const isAdmin = snapshot.developerRole === 'admin';
  const trackingEnabled = snapshot.timeTrackingEnabled !== false;
  const disabledReason = 'Please contact the admin for info';

  async function refresh() {
    setStatus(await window.api.getSessionStatus());
  }

  async function refreshLatestShot() {
    try {
      const res = await window.api.getLatestScreenshot(lastShotMtimeRef.current);
      if (!res) return;
      if (res.unchanged) return;
      lastShotMtimeRef.current = res.mtime;
      setLatestShot(res);
    } catch {}
  }

  async function refreshToday() {
    try {
      const res = await window.api.getTodayTotal();
      if (res?.success) setToday(res);
    } catch {}
  }

  useEffect(() => {
    refresh();
    refreshToday();
    refreshLatestShot();
    window.api.getProjects().then((list) => {
      setProjects(list);
      if (list.length > 0) setProjectId(String(list[0].id));
    }).catch(() => {});
    tickRef.current = setInterval(refresh, 1000);
    return () => clearInterval(tickRef.current);
  }, []);

  useEffect(() => {
    const id = setInterval(refreshToday, 30_000);
    return () => clearInterval(id);
  }, []);

  // Poll for the latest screenshot every 2s — feels real-time, but stays
  // cheap because the IPC handler short-circuits via mtime when nothing changed.
  useEffect(() => {
    const id = setInterval(refreshLatestShot, 2000);
    return () => clearInterval(id);
  }, []);

  async function start() {
    setBusy(true); setError('');
    try {
      const proj = projects.find((p) => String(p.id) === projectId);
      const task = proj ? proj.name : null;
      await window.api.startSession(task, proj?.id || null);
      await refresh();
      await refreshToday();
    } catch (e) { setError(cleanErr(e)); }
    finally { setBusy(false); }
  }

  async function stop() {
    setBusy(true); setError('');
    try {
      await window.api.stopSession();
      await refresh();
      await refreshToday();
    } catch (e) { setError(cleanErr(e)); }
    finally { setBusy(false); }
  }

  const elapsed = status.running ? Math.floor((Date.now() - status.startedAt) / 1000) : 0;
  const displayName = snapshot.developerName || snapshot.developerEmail || '';
  const shortName = displayName.length > 18 ? displayName.slice(0, 18) + '…' : displayName;

  const activeProject = status.running ? projects.find((p) => p.name === status.task) : null;
  const projectColor = activeProject?.color || '#5b8def';

  // Server endpoint returns COMPLETED sessions only. Add the current
  // running session's live counters on top (no overlap, no double-count).
  const sessionPaid = (status.activeSeconds || 0) + (status.idleSeconds || 0);
  const todayDisplay = (today.active_seconds || 0) + (today.idle_seconds || 0) + sessionPaid;

  return (
    <div className="screen" style={{ position: 'relative' }}>
      {/* Header */}
      <div className="header">
        <img src="/time.png" alt="" className="header-logo-img" />
        <div className="header-title">Time Tracker</div>
        <div className="header-badge" title={displayName}>{shortName}</div>
        <button
          className="icon-btn"
          title="Settings"
          onClick={() => setShowSettings(true)}
        >
          ⚙
        </button>
      </div>

      {/* Body */}
      <div className="body">
        {/* Today total */}
        <div className="stat-chip" style={{ marginBottom: 16 }}>
          <div className="stat-label">
            Worked today · {today.timezone_label || 'PHT'} ({today.timezone || 'Asia/Manila'})
          </div>
          <div className="stat-val" style={{ fontSize: 22, marginTop: 2 }}>{fmt(todayDisplay)}</div>
        </div>

        {status.running ? (
          <>
            <div className="status-running">
              <div className="pulse" />
              Tracking
            </div>

            <div className="big-time">{fmt(elapsed)}</div>

            {status.task && (
              <div
                className="project-tag"
                style={{
                  background: projectColor + '1a',
                  borderColor: projectColor + '55',
                  color: projectColor,
                }}
              >
                <div className="project-dot" style={{ background: projectColor }} />
                {status.task}
              </div>
            )}

            {error && <div className="error-msg">{error}</div>}

            <button className="btn btn-danger" onClick={stop} disabled={busy}>
              {busy ? 'Stopping…' : 'Stop tracking'}
            </button>
          </>
        ) : (
          <>
            <div className="field">
              <label>Project</label>
              {projects.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--muted)', padding: '8px 0' }}>
                  No projects yet — ask your admin to add some.
                </div>
              ) : (
                <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                  {projects.map((p) => (
                    <option key={p.id} value={String(p.id)}>{p.name}</option>
                  ))}
                </select>
              )}
              {projects.find((p) => String(p.id) === projectId)?.description && (
                <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 5 }}>
                  {projects.find((p) => String(p.id) === projectId).description}
                </div>
              )}
            </div>

            {error && <div className="error-msg">{error}</div>}

            <button
              className="btn btn-start"
              onClick={start}
              disabled={busy || projects.length === 0 || !trackingEnabled}
              title={!trackingEnabled ? disabledReason : undefined}
              style={
                !trackingEnabled
                  ? {
                      background: '#f97316',
                      borderColor: '#ea580c',
                      color: '#fff',
                      cursor: 'not-allowed',
                      opacity: 1,
                    }
                  : undefined
              }
            >
              {busy
                ? 'Starting…'
                : !trackingEnabled
                ? 'Tracking disabled'
                : 'Start tracking'}
            </button>
            {!trackingEnabled && (
              <div
                style={{
                  fontSize: 11,
                  color: '#c2410c',
                  marginTop: 8,
                  textAlign: 'center',
                }}
              >
                {disabledReason}
              </div>
            )}
          </>
        )}

        {/* Latest screenshot — always shown, tracking or idle */}
        <div className="shot-card" style={{ marginTop: 18, marginBottom: 0 }}>
          <div className="shot-card-header">
            <div className="shot-card-title">Latest screenshot</div>
            {(latestShot?.mtime || latestShot?.takenAt) && (
              <div className="shot-card-time">
                {fmtShotTime(latestShot.mtime ?? latestShot.takenAt)}
              </div>
            )}
          </div>
          {latestShot?.dataUrl ? (
            <img
              src={latestShot.dataUrl}
              alt="Latest screenshot"
              className="shot-thumb"
            />
          ) : (
            <div className="shot-empty">
              {status.running
                ? 'Waiting for the first capture (every 10 min)…'
                : 'No screenshots yet — start a session to capture one.'}
            </div>
          )}
        </div>
      </div>

      {showSettings && (
        <SettingsPanel
          snapshot={snapshot}
          isAdmin={isAdmin}
          sessionRunning={status.running}
          sessionActiveSeconds={status.activeSeconds || 0}
          sessionIdleSeconds={status.idleSeconds || 0}
          todayActiveSeconds={today.active_seconds || 0}
          todayIdleSeconds={today.idle_seconds || 0}
          onLogout={onLogout}
          onClose={() => setShowSettings(false)}
          onCheatChanged={async () => { await refresh(); await refreshToday(); await refreshLatestShot(); }}
        />
      )}

    </div>
  );
}

function cleanErr(e) {
  const raw = e?.message || 'Something went wrong';
  return raw.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

function SettingsPanel({
  snapshot, isAdmin, sessionRunning,
  sessionActiveSeconds = 0, sessionIdleSeconds = 0,
  todayActiveSeconds = 0, todayIdleSeconds = 0,
  onLogout, onClose, onCheatChanged,
}) {
  const [cheatBusy, setCheatBusy] = useState(false);
  const [cheatMsg, setCheatMsg] = useState('');
  const [cheatErr, setCheatErr] = useState('');
  const [autoStopDisabled, setAutoStopDisabled] = useState(false);
  const [autoStopBusy, setAutoStopBusy] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    window.api.cheatGetAutoStopDisabled().then(setAutoStopDisabled).catch(() => {});
  }, [isAdmin]);

  async function toggleAutoStop() {
    setAutoStopBusy(true); setCheatErr('');
    try {
      const next = !autoStopDisabled;
      const res = await window.api.cheatSetAutoStopDisabled(next);
      setAutoStopDisabled(!!res);
      setCheatMsg(next ? 'Auto-stop disabled' : 'Auto-stop re-enabled');
      setTimeout(() => setCheatMsg(''), 2500);
    } catch (e) {
      setCheatErr(cleanErr(e));
    } finally {
      setAutoStopBusy(false);
    }
  }

  async function runCheat(fn, successMsg) {
    setCheatBusy(true); setCheatMsg(''); setCheatErr('');
    try {
      await fn();
      setCheatMsg(successMsg);
      setTimeout(() => setCheatMsg(''), 2500);
      await onCheatChanged?.();
    } catch (e) {
      setCheatErr(cleanErr(e));
    } finally {
      setCheatBusy(false);
    }
  }

  return (
    <div className="settings-panel">
      <div className="header">
        <button className="icon-btn" onClick={onClose} title="Back">←</button>
        <div className="header-title">Settings</div>
      </div>

      <div className="body" style={{ overflowY: 'auto' }}>
        <div className="settings-section-label">Account</div>
        <div className="stat-chip">
          <div className="stat-label">Signed in as</div>
          <div style={{ fontSize: 13, marginTop: 2 }}>{snapshot.developerName || snapshot.developerEmail}</div>
          <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
            {snapshot.developerEmail} · {snapshot.developerRole || 'developer'}
          </div>
        </div>

        {isAdmin && (
          <>
            <div className="settings-section-label">Idle stats (admin view)</div>
            <div className="stat-row" style={{ marginBottom: 8 }}>
              <div className="stat-chip">
                <div className="stat-label">Idle this session</div>
                <div className="stat-val">{fmt(sessionIdleSeconds)}</div>
              </div>
              <div className="stat-chip">
                <div className="stat-label">Idle today</div>
                <div className="stat-val">{fmt(todayIdleSeconds)}</div>
              </div>
            </div>
            <div className="stat-row" style={{ marginBottom: 0 }}>
              <div className="stat-chip">
                <div className="stat-label">Active this session</div>
                <div className="stat-val">{fmt(sessionActiveSeconds)}</div>
              </div>
              <div className="stat-chip">
                <div className="stat-label">Active today</div>
                <div className="stat-val">{fmt(todayActiveSeconds)}</div>
              </div>
            </div>
            <div className="cheat-note" style={{ textAlign: 'left', marginTop: 6, marginBottom: 14 }}>
              Hidden from regular users. Idle still counts toward their paid total.
            </div>

            <div className="settings-section-label">Admin cheats</div>
            <div className="cheat-note" style={{ marginTop: 0, marginBottom: 10, textAlign: 'left' }}>
              {sessionRunning ? 'Manipulate the running session for testing.' : 'Start a session first to use these.'}
            </div>
            <div className="btn-row" style={{ marginBottom: 8 }}>
              <button
                className="btn btn-ghost"
                disabled={!sessionRunning || cheatBusy}
                onClick={() => runCheat(() => window.api.cheatScreenshotNow(), 'Screenshot captured')}
              >
                📸 Screenshot now
              </button>
              <button
                className="btn btn-ghost"
                disabled={!sessionRunning || cheatBusy}
                onClick={() => runCheat(() => window.api.cheatAddTime(3600), '+1 hour added')}
              >
                +1 hour
              </button>
            </div>
            <div className="btn-row">
              <button
                className="btn btn-ghost"
                disabled={!sessionRunning || cheatBusy}
                onClick={() => runCheat(() => window.api.cheatAddTime(600), '+10 min added')}
              >
                +10 min
              </button>
              <button
                className="btn btn-ghost"
                disabled={!sessionRunning || cheatBusy}
                onClick={() => runCheat(() => window.api.cheatAddTime(60), '+1 min added')}
              >
                +1 min
              </button>
            </div>

            <div
              className="toggle-row"
              onClick={!autoStopBusy ? toggleAutoStop : undefined}
              style={{ marginTop: 12, opacity: autoStopBusy ? 0.6 : 1 }}
              role="switch"
              aria-checked={autoStopDisabled}
            >
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: 600 }}>Disable auto-stop on idle</div>
                <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                  Keep the session running even after 10 minutes of no input.
                </div>
              </div>
              <div className={`toggle-switch ${autoStopDisabled ? 'on' : ''}`}>
                <div className="toggle-thumb" />
              </div>
            </div>

            {cheatMsg && <div className="cheat-note" style={{ color: 'var(--success)' }}>{cheatMsg}</div>}
            {cheatErr && <div className="error-msg" style={{ marginTop: 10 }}>{cheatErr}</div>}
          </>
        )}

        <div className="settings-section-label">Session</div>
        <button className="btn btn-danger" onClick={onLogout}>
          Sign out
        </button>
      </div>
    </div>
  );
}
