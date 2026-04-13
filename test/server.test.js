const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const net = require('node:net');

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

async function startServer() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'video-app-server-'));
  const port = await getFreePort();
  const configPath = path.join(rootDir, 'config.json');
  fs.mkdirSync(path.join(rootDir, 'videos'), { recursive: true });
  fs.mkdirSync(path.join(rootDir, 'captions'), { recursive: true });
  fs.mkdirSync(path.join(rootDir, 'data'), { recursive: true });
  fs.writeFileSync(path.join(rootDir, 'videos', 'Sample.mp4'), '', 'utf8');
  fs.writeFileSync(configPath, `${JSON.stringify({
    port,
    videosDir: './videos',
    captionsDir: './captions',
    ytDlpPath: 'yt-dlp',
    subtitleDownloadEnabled: true,
    writeAutoSubtitles: true,
    subtitleLanguages: ['en'],
    historyFile: './data/download-history.json',
    accessLogFile: './data/access.log',
    activityLogFile: './data/activity.log',
  }, null, 2)}\n`, 'utf8');

  const child = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, CONFIG_PATH: configPath },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Server did not start in time')), 5000);
    child.stdout.on('data', (chunk) => {
      if (chunk.toString().includes(`http://localhost:${port}`)) {
        clearTimeout(timeout);
        resolve();
      }
    });
    child.on('exit', (code) => reject(new Error(`Server exited early with code ${code}`)));
  });

  return {
    port,
    stop: async () => {
      child.kill('SIGTERM');
      await new Promise((resolve) => child.once('exit', resolve));
    },
  };
}

test('GET /api/videos returns discovered files', async () => {
  const app = await startServer();
  try {
    const response = await fetch(`http://localhost:${app.port}/api/videos`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.count, 1);
    assert.equal(body.videos[0].name, 'Sample.mp4');
  } finally {
    await app.stop();
  }
});

test('POST /api/download rejects invalid URLs', async () => {
  const app = await startServer();
  try {
    const response = await fetch(`http://localhost:${app.port}/api/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urlsText: 'notaurl' }),
    });
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.match(body.error, /Every line must be a valid http\(s\) URL/);
  } finally {
    await app.stop();
  }
});

test('POST /api/download returns 413 for oversized payloads', async () => {
  const app = await startServer();
  try {
    const response = await fetch(`http://localhost:${app.port}/api/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urlsText: `https://example.com/${'a'.repeat(2_100_000)}` }),
    });
    assert.equal(response.status, 413);
    const body = await response.json();
    assert.match(body.error, /Payload too large/);
  } finally {
    await app.stop();
  }
});
