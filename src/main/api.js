import axios from 'axios';
import FormData from 'form-data';
import fs from 'fs';
import store from './store.js';

function url(path) {
  const base = store.get('apiBaseUrl').replace(/\/+$/, '');
  return `${base}/${path.replace(/^\/+/, '')}`;
}

// Surface the API's `error` field instead of axios's generic
// "Request failed with status code 401" everywhere.
axios.interceptors.response.use(
  (r) => r,
  (err) => {
    const apiMsg = err?.response?.data?.error;
    if (apiMsg) err.message = apiMsg;
    return Promise.reject(err);
  }
);

export async function login(email, password) {
  const { data } = await axios.post(url('controllers/developers/login.php'), { email, password });
  return data;
}

export async function getTodayTotal(developerEmail) {
  const { data } = await axios.get(url('controllers/tools/timetracker/sessions/today_total.php'), {
    params: { developer_email: developerEmail }
  });
  return data;
}

export async function listProjects() {
  const { data } = await axios.get(url('controllers/tools/timetracker/projects/list.php'));
  return data.projects ?? [];
}

export async function startSession(developerEmail, task, projectId) {
  const { data } = await axios.post(url('controllers/tools/timetracker/sessions/start.php'), {
    developer_email: developerEmail,
    task: task || null,
    project_id: projectId || null,
  });
  return data;
}

export async function heartbeat(sessionId, activeSeconds, idleSeconds) {
  const { data } = await axios.post(url('controllers/tools/timetracker/sessions/heartbeat.php'), {
    session_id: sessionId,
    active_seconds: activeSeconds,
    idle_seconds: idleSeconds
  });
  return data;
}

export async function stopSession(sessionId, activeSeconds, idleSeconds) {
  const { data } = await axios.post(url('controllers/tools/timetracker/sessions/stop.php'), {
    session_id: sessionId,
    active_seconds: activeSeconds,
    idle_seconds: idleSeconds
  });
  return data;
}

export async function uploadScreenshot(sessionId, filePath, takenAt, activityLevel) {
  const form = new FormData();
  form.append('session_id', String(sessionId));
  if (takenAt) form.append('taken_at', takenAt);
  if (activityLevel != null) form.append('activity_level', String(activityLevel));
  form.append('screenshot', fs.createReadStream(filePath), {
    filename: `shot_${Date.now()}.jpg`,
    contentType: 'image/jpeg'
  });
  const { data } = await axios.post(
    url('controllers/tools/timetracker/screenshots/upload.php'),
    form,
    { headers: form.getHeaders(), maxBodyLength: 50 * 1024 * 1024 }
  );
  return data;
}
