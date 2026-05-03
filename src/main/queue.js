import path from 'path';
import fs from 'fs';
import { app } from 'electron';
import Database from 'better-sqlite3';
import * as api from './api.js';

const FLUSH_INTERVAL_MS = 30_000;
const MAX_ATTEMPTS = 20;

let db;
let flushTimer;

function getDb() {
  if (db) return db;
  const dir = app.getPath('userData');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  db = new Database(path.join(dir, 'queue.db'));
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS pending_screenshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL,
      file_path TEXT NOT NULL,
      taken_at TEXT NOT NULL,
      activity_level INTEGER,
      attempts INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS pending_heartbeats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL,
      active_seconds INTEGER NOT NULL,
      idle_seconds INTEGER NOT NULL,
      ts INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0
    );
  `);
  return db;
}

export async function sendHeartbeat(sessionId, activeSeconds, idleSeconds) {
  try {
    await api.heartbeat(sessionId, activeSeconds, idleSeconds);
  } catch (e) {
    console.warn('[queue] heartbeat queued:', e.message);
    getDb().prepare(
      'INSERT INTO pending_heartbeats (session_id, active_seconds, idle_seconds, ts) VALUES (?, ?, ?, ?)'
    ).run(sessionId, activeSeconds, idleSeconds, Date.now());
  }
}

export async function sendScreenshot(sessionId, filePath, takenAt, activityLevel) {
  try {
    await api.uploadScreenshot(sessionId, filePath, takenAt, activityLevel);
    try { fs.unlinkSync(filePath); } catch {}
  } catch (e) {
    console.warn('[queue] screenshot queued:', e.message);
    getDb().prepare(
      'INSERT INTO pending_screenshots (session_id, file_path, taken_at, activity_level) VALUES (?, ?, ?, ?)'
    ).run(sessionId, filePath, takenAt, activityLevel);
  }
}

async function flush() {
  const d = getDb();

  const beats = d.prepare('SELECT * FROM pending_heartbeats WHERE attempts < ? ORDER BY id LIMIT 50').all(MAX_ATTEMPTS);
  for (const b of beats) {
    try {
      await api.heartbeat(b.session_id, b.active_seconds, b.idle_seconds);
      d.prepare('DELETE FROM pending_heartbeats WHERE id = ?').run(b.id);
    } catch {
      d.prepare('UPDATE pending_heartbeats SET attempts = attempts + 1 WHERE id = ?').run(b.id);
    }
  }

  const shots = d.prepare('SELECT * FROM pending_screenshots WHERE attempts < ? ORDER BY id LIMIT 10').all(MAX_ATTEMPTS);
  for (const s of shots) {
    if (!fs.existsSync(s.file_path)) {
      d.prepare('DELETE FROM pending_screenshots WHERE id = ?').run(s.id);
      continue;
    }
    try {
      await api.uploadScreenshot(s.session_id, s.file_path, s.taken_at, s.activity_level);
      d.prepare('DELETE FROM pending_screenshots WHERE id = ?').run(s.id);
      try { fs.unlinkSync(s.file_path); } catch {}
    } catch {
      d.prepare('UPDATE pending_screenshots SET attempts = attempts + 1 WHERE id = ?').run(s.id);
    }
  }

  // Reap dropped (over-attempted) entries; just log the count.
  const drops = d.prepare('SELECT COUNT(*) AS c FROM pending_screenshots WHERE attempts >= ?').get(MAX_ATTEMPTS);
  if (drops.c > 0) console.warn(`[queue] ${drops.c} screenshots stuck at max attempts`);
}

export function startQueueFlusher() {
  getDb();
  if (flushTimer) return;
  flushTimer = setInterval(() => { flush().catch((e) => console.error('[queue] flush error', e)); }, FLUSH_INTERVAL_MS);
}

export function stopQueueFlusher() {
  if (flushTimer) clearInterval(flushTimer);
  flushTimer = null;
}

export function closeDb() {
  if (db) {
    try { db.close(); } catch {}
    db = null;
  }
}
