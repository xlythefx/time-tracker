import React, { useEffect, useState, useCallback } from 'react';
import Login from './screens/Login.jsx';
import Tracking from './screens/Tracking.jsx';
import StillThere from './screens/StillThere.jsx';

export default function App() {
  const [snapshot, setSnapshot] = useState(null);
  const [stillThereTask, setStillThereTask] = useState(null);

  const refreshSnapshot = useCallback(async () => {
    setSnapshot(await window.api.getSnapshot());
  }, []);

  useEffect(() => {
    refreshSnapshot();
    const off = window.api.onAutoStopped(({ task }) => {
      setStillThereTask(task || '');
    });
    return off;
  }, [refreshSnapshot]);

  if (!snapshot) return <div className="app">Loading…</div>;

  if (stillThereTask !== null) {
    return (
      <StillThere
        task={stillThereTask}
        onResume={async () => {
          await window.api.startSession(stillThereTask);
          setStillThereTask(null);
        }}
        onDismiss={() => setStillThereTask(null)}
      />
    );
  }

  if (!snapshot.developerEmail) {
    return <Login snapshot={snapshot} onAuthed={refreshSnapshot} />;
  }

  return <Tracking snapshot={snapshot} onLogout={async () => { await window.api.logout(); refreshSnapshot(); }} />;
}
