import path from 'path';
import fs from 'fs';
import { app } from 'electron';
import screenshot from 'screenshot-desktop';
import sharp from 'sharp';

function pendingDir() {
  const dir = path.join(app.getPath('userData'), 'pending_shots');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Per-developer preview path — keeps one user's latest screenshot from
// leaking to another user signing in on the same machine.
export function latestScreenshotPath(developerId) {
  if (!developerId) return null;
  return path.join(app.getPath('userData'), `latest_screenshot_${developerId}.jpg`);
}

function fmtTs(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function getLatestScreenshotMeta(developerId) {
  const p = latestScreenshotPath(developerId);
  if (!p || !fs.existsSync(p)) return null;
  const stat = fs.statSync(p);
  return { path: p, takenAt: fmtTs(new Date(stat.mtimeMs)) };
}

// Capture every monitor and stitch them horizontally into a single JPEG file.
// `developerId` is required so the per-user preview copy is correctly scoped.
// Returns { filePath, takenAt } where takenAt is "YYYY-MM-DD HH:MM:SS".
export async function captureAllMonitors(developerId) {
  const displays = await screenshot.listDisplays();
  const buffers = [];
  if (displays.length === 0) {
    buffers.push(await screenshot({ format: 'png' }));
  } else {
    for (const d of displays) {
      try {
        buffers.push(await screenshot({ screen: d.id, format: 'png' }));
      } catch (e) {
        console.warn('[screenshots] capture failed for display', d.id, e.message);
      }
    }
  }
  if (buffers.length === 0) throw new Error('No screens captured');

  const metas = await Promise.all(buffers.map((b) => sharp(b).metadata()));
  const totalWidth = metas.reduce((s, m) => s + (m.width || 0), 0);
  const maxHeight = metas.reduce((m, x) => Math.max(m, x.height || 0), 0);

  let composite;
  if (buffers.length === 1) {
    composite = sharp(buffers[0]).jpeg({ quality: 70 });
  } else {
    let xOffset = 0;
    const overlays = [];
    for (let i = 0; i < buffers.length; i++) {
      overlays.push({ input: buffers[i], left: xOffset, top: 0 });
      xOffset += metas[i].width || 0;
    }
    composite = sharp({
      create: {
        width: totalWidth,
        height: maxHeight,
        channels: 3,
        background: { r: 0, g: 0, b: 0 }
      }
    }).composite(overlays).jpeg({ quality: 70 });
  }

  const ts = new Date();
  const filename = `shot_${ts.getTime()}.jpg`;
  const filePath = path.join(pendingDir(), filename);
  await composite.toFile(filePath);

  // Also write a stable per-developer preview copy so the UI can always show
  // the latest shot (the upload-queue file gets deleted after a successful upload).
  const previewPath = latestScreenshotPath(developerId);
  if (previewPath) {
    try {
      fs.copyFileSync(filePath, previewPath);
    } catch (e) {
      console.warn('[screenshots] failed to copy latest preview:', e.message);
    }
  }

  const takenAt = fmtTs(ts);
  return { filePath, takenAt };
}
