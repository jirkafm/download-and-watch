# GitHub Publication And Production Readiness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the app publishable on GitHub with cleaner repo hygiene, safer startup/config behavior, lightweight automated checks, and a system-aware light/dark theme with a subtle manual override.

**Architecture:** Keep the current plain Node.js server and static frontend, but add a small validated config module, test coverage using Node’s built-in test runner, and an extracted browser-safe theme helper that the UI can consume without introducing a bundler or framework. Runtime-generated files stay on disk; docs and scripts are updated around a clone-and-run workflow.

**Tech Stack:** Node.js 18+, built-in `node:test`, static HTML/CSS/JS, existing Plyr CDN integration, shell launcher, systemd service template.

---

**Execution note:** This workspace does not currently have a `.git/` directory. Before the first commit step, initialize the repository once with `sgit init`. After that, use the `sgit add ...` and `sgit commit ...` commands shown below.

### Task 1: Add Config Validation And Test Harness

**Files:**
- Create: `lib/config.js`
- Create: `test/config.test.js`
- Modify: `package.json`
- Modify: `server.js`

- [ ] **Step 1: Write the failing config tests**

Create `test/config.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { loadConfig } = require('../lib/config');

function writeConfigFile(config) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'video-app-config-'));
  const configPath = path.join(rootDir, 'config.json');
  fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  return { rootDir, configPath };
}

test('loadConfig resolves defaults and applies PORT override', () => {
  const { rootDir, configPath } = writeConfigFile({
    port: 3000,
    videosDir: './videos',
    captionsDir: './captions',
    ytDlpPath: 'yt-dlp',
    subtitleLanguages: ['en'],
    historyFile: './data/download-history.json',
    accessLogFile: './data/access.log',
    activityLogFile: './data/activity.log',
  });

  const config = loadConfig({
    rootDir,
    configPath,
    env: { PORT: '4512' },
  });

  assert.equal(config.port, 4512);
  assert.equal(config.videosDir, path.join(rootDir, 'videos'));
  assert.equal(config.historyFile, path.join(rootDir, 'data', 'download-history.json'));
  assert.deepEqual(config.subtitleLanguages, ['en']);
});

test('loadConfig rejects invalid port values', () => {
  const { rootDir, configPath } = writeConfigFile({
    port: -1,
    videosDir: './videos',
    captionsDir: './captions',
    ytDlpPath: 'yt-dlp',
    subtitleLanguages: ['en'],
    historyFile: './data/download-history.json',
    accessLogFile: './data/access.log',
    activityLogFile: './data/activity.log',
  });

  assert.throws(
    () => loadConfig({ rootDir, configPath, env: {} }),
    /Invalid config: port must be an integer between 1 and 65535/
  );
});

test('loadConfig rejects empty subtitleLanguages entries', () => {
  const { rootDir, configPath } = writeConfigFile({
    port: 3000,
    videosDir: './videos',
    captionsDir: './captions',
    ytDlpPath: 'yt-dlp',
    subtitleLanguages: ['en', '   '],
    historyFile: './data/download-history.json',
    accessLogFile: './data/access.log',
    activityLogFile: './data/activity.log',
  });

  assert.throws(
    () => loadConfig({ rootDir, configPath, env: {} }),
    /Invalid config: subtitleLanguages must contain non-empty strings/
  );
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/config.test.js`

Expected: FAIL with `Cannot find module '../lib/config'`.

- [ ] **Step 3: Write the config module and wire it into startup**

Create `lib/config.js`:

```js
const fs = require('node:fs');
const path = require('node:path');

function readJsonConfig(configPath) {
  try {
    return JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (error) {
    throw new Error(`Failed to read config file at ${configPath}: ${error.message}`);
  }
}

function resolvePath(rootDir, value, fallback) {
  const candidate = typeof value === 'string' && value.trim() ? value.trim() : fallback;
  return path.resolve(rootDir, candidate);
}

function parsePort(rawValue) {
  if (rawValue === undefined || rawValue === null || rawValue === '') {
    return null;
  }
  const port = Number(rawValue);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid config: port must be an integer between 1 and 65535');
  }
  return port;
}

function parseBoolean(value, fallback) {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== 'boolean') {
    throw new Error('Invalid config: boolean fields must use true or false');
  }
  return value;
}

function parseSubtitleLanguages(value) {
  const list = Array.isArray(value) && value.length > 0 ? value : ['en'];
  const normalized = list.map((item) => String(item).trim());
  if (normalized.some((item) => item.length === 0)) {
    throw new Error('Invalid config: subtitleLanguages must contain non-empty strings');
  }
  return normalized;
}

function loadConfig({ rootDir, configPath, env = process.env }) {
  const config = readJsonConfig(configPath);
  const port = parsePort(env.PORT) ?? parsePort(config.port) ?? 3000;

  if (typeof config.ytDlpPath !== 'string' || config.ytDlpPath.trim().length === 0) {
    throw new Error('Invalid config: ytDlpPath must be a non-empty string');
  }

  return {
    port,
    videosDir: resolvePath(rootDir, config.videosDir, './videos'),
    captionsDir: resolvePath(rootDir, config.captionsDir, './captions'),
    ytDlpPath: config.ytDlpPath.trim(),
    subtitleDownloadEnabled: parseBoolean(config.subtitleDownloadEnabled, true),
    writeAutoSubtitles: parseBoolean(config.writeAutoSubtitles, true),
    subtitleLanguages: parseSubtitleLanguages(config.subtitleLanguages),
    historyFile: resolvePath(rootDir, config.historyFile, './data/download-history.json'),
    accessLogFile: resolvePath(rootDir, config.accessLogFile, './data/access.log'),
    activityLogFile: resolvePath(rootDir, config.activityLogFile, './data/activity.log'),
  };
}

module.exports = {
  loadConfig,
};
```

Update `package.json`:

```json
{
  "name": "video-download-app",
  "version": "1.0.0",
  "private": true,
  "description": "Video downloader and player app using yt-dlp",
  "main": "server.js",
  "engines": {
    "node": ">=18"
  },
  "scripts": {
    "start": "node server.js",
    "test": "node --test",
    "check": "node --check server.js && node --check public/app.js && npm test"
  }
}
```

Update the top of `server.js` to load config through the new module and support `CONFIG_PATH`:

```js
const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawn } = require('child_process');
const { URL } = require('url');
const { loadConfig } = require('./lib/config');

const rootDir = __dirname;
const configPath = process.env.CONFIG_PATH
  ? path.resolve(process.env.CONFIG_PATH)
  : path.join(rootDir, 'config.json');
const publicDir = path.join(rootDir, 'public');

const config = loadConfig({
  rootDir,
  configPath,
  env: process.env,
});
```

Remove the old inline `loadConfig()` implementation from `server.js`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test test/config.test.js`

Expected: PASS with 3 passing tests.

- [ ] **Step 5: Commit**

Run:

```bash
sgit add package.json server.js lib/config.js test/config.test.js
sgit commit -m "test: add config validation coverage"
```

Expected: commit created with the config test harness and validated config loader.

### Task 2: Cover The HTTP Surface And Harden Startup Behavior

**Files:**
- Create: `test/server.test.js`
- Modify: `server.js`
- Modify: `run-video-app.sh`

- [ ] **Step 1: Write the failing server tests**

Create `test/server.test.js`:

```js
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
```

- [ ] **Step 2: Run the tests to verify the current server shape fails**

Run: `node --test test/server.test.js`

Expected: FAIL because oversized download payloads currently fall through the generic error path instead of returning `413 Payload too large`.

- [ ] **Step 3: Implement the server hardening**

Update the bottom of `server.js` so startup exits cleanly with readable errors and supports SIGTERM during tests:

```js
async function start() {
  await ensureDirectories();
  logActivity('server_started', {
    port: config.port,
    videosDir: config.videosDir,
    captionsDir: config.captionsDir,
    ytDlpPath: config.ytDlpPath,
    subtitleDownloadEnabled: config.subtitleDownloadEnabled,
    writeAutoSubtitles: config.writeAutoSubtitles,
    subtitleLanguages: config.subtitleLanguages,
    historyFile: config.historyFile,
    accessLogFile: config.accessLogFile,
    activityLogFile: config.activityLogFile,
  });

  const server = http.createServer(async (req, res) => {
    const started = Date.now();
    res.on('finish', () => {
      logAccess(req, res, Date.now() - started);
    });
    try {
      const requestUrl = new URL(req.url, 'http://localhost');
      const pathname = requestUrl.pathname;

      if (pathname.startsWith('/api/')) {
        const handled = await handleApi(req, res, pathname);
        if (!handled) {
          jsonResponse(res, 404, { error: 'Not found' });
        }
        return;
      }

      if (pathname.startsWith('/videos/')) {
        const filePath = resolveVideoPath(pathname);
        if (!filePath) {
          res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Invalid path');
          return;
        }

        const stat = await fsp.stat(filePath).catch(() => null);
        if (!stat || !stat.isFile()) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Video not found');
          return;
        }

        const videoMimeType = getVideoMimeType(filePath);
        const range = req.headers.range;
        if (range) {
          const [startStr, endStr] = range.replace(/bytes=/, '').split('-');
          const start = Number(startStr);
          const end = endStr ? Number(endStr) : stat.size - 1;
          if (Number.isNaN(start) || Number.isNaN(end) || start > end || end >= stat.size) {
            res.writeHead(416);
            res.end();
            return;
          }

          res.writeHead(206, {
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': end - start + 1,
            'Content-Type': videoMimeType,
          });
          fs.createReadStream(filePath, { start, end }).pipe(res);
          return;
        }

        res.writeHead(200, {
          'Content-Length': stat.size,
          'Content-Type': videoMimeType,
          'Accept-Ranges': 'bytes',
        });
        fs.createReadStream(filePath).pipe(res);
        return;
      }

      if (pathname.startsWith('/captions/')) {
        const filePath = resolveCaptionPath(pathname);
        if (!filePath) {
          res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Invalid path');
          return;
        }

        const stat = await fsp.stat(filePath).catch(() => null);
        if (!stat || !stat.isFile()) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Caption not found');
          return;
        }

        sendFile(res, filePath);
        return;
      }

      const filePath = resolvePublicPath(pathname);
      if (!filePath) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Invalid path');
        return;
      }

      const stat = await fsp.stat(filePath).catch(() => null);
      if (!stat || !stat.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }

      sendFile(res, filePath);
    } catch (error) {
      logActivity('request_error', {
        method: req.method,
        url: req.url,
        error: error.message || 'Internal server error',
      });
      const statusCode = error.message === 'Payload too large' ? 413 : 500;
      jsonResponse(res, statusCode, { error: error.message || 'Internal server error' });
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, resolve);
  });

  console.log(`Video app running on http://localhost:${config.port}`);
  console.log(`videosDir: ${config.videosDir}`);
  console.log(`ytDlpPath: ${config.ytDlpPath}`);

  const shutdown = () => {
    server.close(() => process.exit(0));
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

if (require.main === module) {
  start().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}
```

Update `readBody()` in `server.js` so oversized payloads terminate safely:

```js
function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) {
        return;
      }
      body += chunk.toString();
      if (body.length > 2_000_000) {
        settled = true;
        reject(new Error('Payload too large'));
      }
    });

    req.on('end', () => {
      if (!settled) {
        resolve(body);
      }
    });

    req.on('error', (error) => {
      if (!settled) {
        settled = true;
        reject(error);
      }
    });
  });
}
```

Update `run-video-app.sh` to fail early when `config.json` is missing and to print a clearer startup banner:

```bash
#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"
CONFIG_FILE="${CONFIG_PATH:-$SCRIPT_DIR/config.json}"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: node is not installed or not in PATH." >&2
  exit 1
fi

if [[ ! -f "$CONFIG_FILE" ]]; then
  echo "Error: config file is missing at $CONFIG_FILE. Copy config.example.json to config.json first." >&2
  exit 1
fi

mkdir -p "$SCRIPT_DIR/videos" "$SCRIPT_DIR/captions" "$SCRIPT_DIR/data"

echo "Starting Video Download App from $SCRIPT_DIR using $CONFIG_FILE"
exec env CONFIG_PATH="$CONFIG_FILE" node "$SCRIPT_DIR/server.js"
```

- [ ] **Step 4: Run the tests to verify the HTTP surface passes**

Run: `node --test test/server.test.js`

Expected: PASS with 3 passing tests.

- [ ] **Step 5: Commit**

Run:

```bash
sgit add server.js run-video-app.sh test/server.test.js
sgit commit -m "test: cover server startup and api responses"
```

Expected: commit created with server coverage and startup hardening.

### Task 3: Add Theme Preference Logic And A Subtle UI Switch

**Files:**
- Create: `public/theme.js`
- Create: `test/theme.test.js`
- Modify: `public/index.html`
- Modify: `public/app.js`
- Modify: `public/styles.css`

- [ ] **Step 1: Write the failing theme tests**

Create `test/theme.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  THEME_STORAGE_KEY,
  normalizeThemePreference,
  resolveActiveTheme,
  nextThemePreference,
} = require('../public/theme.js');

test('normalizeThemePreference accepts only system, light, and dark', () => {
  assert.equal(THEME_STORAGE_KEY, 'video-download-app.theme');
  assert.equal(normalizeThemePreference('light'), 'light');
  assert.equal(normalizeThemePreference('dark'), 'dark');
  assert.equal(normalizeThemePreference('system'), 'system');
  assert.equal(normalizeThemePreference('bogus'), 'system');
});

test('resolveActiveTheme follows system preference when override is system', () => {
  assert.equal(resolveActiveTheme('system', true), 'dark');
  assert.equal(resolveActiveTheme('system', false), 'light');
  assert.equal(resolveActiveTheme('dark', false), 'dark');
});

test('nextThemePreference rotates through the three states', () => {
  assert.equal(nextThemePreference('system'), 'light');
  assert.equal(nextThemePreference('light'), 'dark');
  assert.equal(nextThemePreference('dark'), 'system');
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/theme.test.js`

Expected: FAIL with `Cannot find module '../public/theme.js'`.

- [ ] **Step 3: Implement theme logic and UI wiring**

Create `public/theme.js`:

```js
(function initThemeModule(global, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
    return;
  }
  global.VideoTheme = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function factory() {
  const THEME_STORAGE_KEY = 'video-download-app.theme';

  function normalizeThemePreference(value) {
    return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
  }

  function resolveActiveTheme(preference, systemPrefersDark) {
    const normalized = normalizeThemePreference(preference);
    if (normalized === 'system') {
      return systemPrefersDark ? 'dark' : 'light';
    }
    return normalized;
  }

  function nextThemePreference(currentPreference) {
    const normalized = normalizeThemePreference(currentPreference);
    if (normalized === 'system') {
      return 'light';
    }
    if (normalized === 'light') {
      return 'dark';
    }
    return 'system';
  }

  return {
    THEME_STORAGE_KEY,
    normalizeThemePreference,
    resolveActiveTheme,
    nextThemePreference,
  };
});
```

Update `public/index.html` to add color-scheme metadata, load the theme helper first, and place the subtle control at the bottom of the sidebar:

```html
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light dark" />
  <title>Video Download Center</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Sora:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/plyr@3.7.8/dist/plyr.css" />
  <link rel="stylesheet" href="/styles.css" />
</head>
<body>
  <div class="app-shell">
    <aside class="sidebar">
      <!-- existing sidebar sections -->

      <div class="theme-control" aria-label="Color theme">
        <span class="theme-control-label">Theme</span>
        <button id="themeToggle" type="button" class="theme-toggle" aria-live="polite">
          System
        </button>
      </div>
    </aside>

    <!-- existing main content -->
  </div>

  <!-- existing dialogs -->

  <div id="toastContainer" class="toast-container" aria-live="polite" aria-atomic="true"></div>

  <script src="/theme.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/plyr@3.7.8/dist/plyr.polyfilled.min.js"></script>
  <script src="/app.js" defer></script>
</body>
```

Update `public/app.js` near the top to initialize theme preference before the rest of the interactions:

```js
const {
  THEME_STORAGE_KEY,
  normalizeThemePreference,
  resolveActiveTheme,
  nextThemePreference,
} = window.VideoTheme;

const themeToggleBtn = document.getElementById('themeToggle');
const themeMediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

let themePreference = 'system';
try {
  themePreference = normalizeThemePreference(localStorage.getItem(THEME_STORAGE_KEY));
} catch {
  themePreference = 'system';
}

function applyThemePreference() {
  const activeTheme = resolveActiveTheme(themePreference, themeMediaQuery.matches);
  document.documentElement.dataset.theme = activeTheme;
  themeToggleBtn.textContent = themePreference[0].toUpperCase() + themePreference.slice(1);
  themeToggleBtn.setAttribute('aria-label', `Theme: ${themePreference}`);
}

function persistThemePreference() {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, themePreference);
  } catch {
    // Continue with in-memory preference when storage is unavailable.
  }
  applyThemePreference();
}

themeToggleBtn.addEventListener('click', () => {
  themePreference = nextThemePreference(themePreference);
  persistThemePreference();
});

themeMediaQuery.addEventListener('change', () => {
  if (themePreference === 'system') {
    applyThemePreference();
  }
});

applyThemePreference();
```

Update `public/styles.css` to use theme-aware tokens and add the low-visibility footer control:

```css
:root {
  color-scheme: light;
  --bg: #f4f7fb;
  --panel: #ffffff;
  --panel-soft: #eef3fb;
  --text: #12253f;
  --text-dim: #5e708a;
  --accent: #0d9488;
  --accent-deep: #0f766e;
  --danger: #dc2626;
  --ok: #16a34a;
  --border: #d8e1ee;
  --shadow: 0 18px 42px rgba(15, 40, 78, 0.14);
  --theme-chip-bg: rgba(255, 255, 255, 0.72);
}

:root[data-theme='dark'] {
  color-scheme: dark;
  --bg: #0f1724;
  --panel: #142033;
  --panel-soft: #19273d;
  --text: #edf4ff;
  --text-dim: #9eb0c8;
  --accent: #3dd6c6;
  --accent-deep: #14998e;
  --danger: #ff7a7a;
  --ok: #5fe08b;
  --border: #28405b;
  --shadow: 0 20px 40px rgba(0, 0, 0, 0.35);
  --theme-chip-bg: rgba(20, 32, 51, 0.82);
}

.theme-control {
  margin-top: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding-top: 0.75rem;
  border-top: 1px solid var(--border);
}

.theme-control-label {
  color: var(--text-dim);
  font-size: 0.72rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.theme-toggle {
  border: 1px solid var(--border);
  background: var(--theme-chip-bg);
  color: var(--text);
  border-radius: 999px;
  padding: 0.32rem 0.7rem;
  font: inherit;
  font-size: 0.78rem;
  cursor: pointer;
}
```

- [ ] **Step 4: Run the tests to verify the theme module passes**

Run: `node --test test/theme.test.js`

Expected: PASS with 3 passing tests.

- [ ] **Step 5: Commit**

Run:

```bash
sgit add public/index.html public/app.js public/styles.css public/theme.js test/theme.test.js
sgit commit -m "feat: add theme preference support"
```

Expected: commit created with system theme support and manual override.

### Task 4: Clean Up Repository Artifacts And Rewrite Public-Facing Docs

**Files:**
- Create: `config.example.json`
- Create: `data/.gitkeep`
- Create: `videos/.gitkeep`
- Create: `test/repo-smoke.test.js`
- Delete: `data/access.log`
- Delete: `data/activity.log`
- Delete: `data/download-history.json`
- Modify: `.gitignore`
- Modify: `README.md`
- Modify: `package.json`
- Modify: `systemd/video-download-app.service`

- [ ] **Step 1: Write the failing repo smoke tests**

Create `test/repo-smoke.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');

test('config example is present for first-run setup', () => {
  const configExamplePath = path.join(rootDir, 'config.example.json');
  assert.equal(fs.existsSync(configExamplePath), true);
});

test('README contains quick start and configuration guidance', () => {
  const readme = fs.readFileSync(path.join(rootDir, 'README.md'), 'utf8');
  assert.match(readme, /## Quick Start/);
  assert.match(readme, /cp config\.example\.json config\.json/);
  assert.match(readme, /## Configuration/);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test test/repo-smoke.test.js`

Expected: FAIL because `config.example.json` does not exist and the README does not yet have the new quick-start flow.

- [ ] **Step 3: Implement the repo cleanup and docs rewrite**

Create `config.example.json`:

```json
{
  "port": 3000,
  "videosDir": "./videos",
  "captionsDir": "./captions",
  "ytDlpPath": "yt-dlp",
  "subtitleDownloadEnabled": true,
  "writeAutoSubtitles": true,
  "subtitleLanguages": ["en"],
  "historyFile": "./data/download-history.json",
  "accessLogFile": "./data/access.log",
  "activityLogFile": "./data/activity.log"
}
```

Create `data/.gitkeep` and `videos/.gitkeep` as empty files.

Delete these runtime files from the working tree so startup recreates them as needed:

```bash
rm -f data/access.log data/activity.log data/download-history.json
```

Update `.gitignore`:

```gitignore
node_modules/

videos/*
!videos/.gitkeep

captions/*
!captions/.gitkeep

data/*
!data/.gitkeep

.superpowers/
```

Update `package.json` scripts to include a friendlier local alias:

```json
"scripts": {
  "start": "node server.js",
  "dev": "./run-video-app.sh",
  "test": "node --test",
  "check": "node --check server.js && node --check public/app.js && node --check public/theme.js && npm test"
}
```

Update `systemd/video-download-app.service` so the comments match the new setup language:

```ini
[Service]
Type=simple
User=www-data
Group=www-data
WorkingDirectory=/opt/video-download-app
ExecStart=/opt/video-download-app/run-video-app.sh
Restart=always
RestartSec=3
Environment=NODE_ENV=production
# Optional:
# Environment=PORT=3000
# Environment=CONFIG_PATH=/opt/video-download-app/config.json
```

Rewrite `README.md` to this public-facing structure:

```md
# Video Download App

Self-hosted web UI for downloading videos with `yt-dlp`, browsing completed files, and playing them back with subtitle support.

## Features

- Bulk URL downloads through the browser
- Background queue support
- Local video library with delete actions
- Subtitle track discovery for WebVTT files
- Persistent download history with success and failure details
- Simple file-based storage with no database

## Requirements

- Node.js 18 or newer
- `yt-dlp` installed and available in `PATH` or configured explicitly in `config.json`

## Quick Start

```bash
cp config.example.json config.json
mkdir -p videos captions data
npm start
```

Then open `http://localhost:3000`.

Use `PORT=8080 npm start` to override the configured port for a single run.

## Configuration

Start from `config.example.json` and adjust these fields:

- `port`: listen port
- `videosDir`: download destination for video files
- `captionsDir`: destination for `.vtt` subtitle files
- `ytDlpPath`: executable name or full path
- `subtitleDownloadEnabled`: enable subtitle fetching
- `writeAutoSubtitles`: include auto-generated subtitles when available
- `subtitleLanguages`: language priority list for `yt-dlp --sub-langs`
- `historyFile`: persistent JSON history file
- `accessLogFile`: JSON-line access log
- `activityLogFile`: JSON-line activity log

## Development Checks

```bash
npm test
npm run check
```

## systemd

The Linux service template lives at `systemd/video-download-app.service`.
Copy the project to the target machine, adjust `User`, `Group`, `WorkingDirectory`, and `ExecStart`, then enable the service with `systemctl`.
```

- [ ] **Step 4: Run the tests to verify the repo smoke checks pass**

Run: `node --test test/repo-smoke.test.js`

Expected: PASS with 2 passing tests.

- [ ] **Step 5: Commit**

Run:

```bash
sgit add .gitignore README.md package.json systemd/video-download-app.service config.example.json data videos test/repo-smoke.test.js
sgit commit -m "docs: prepare repo for public publication"
```

Expected: commit created with public-facing docs and runtime-file cleanup.

### Task 5: Run Full Verification And Do Final Cleanup

**Files:**
- Modify: `server.js` (only if verification exposes a final targeted issue)
- Modify: `public/app.js` (only if verification exposes a final targeted issue)
- Modify: `public/styles.css` (only if verification exposes a final targeted issue)

- [ ] **Step 1: Run the full automated suite**

Run: `npm run check`

Expected: PASS with syntax checks succeeding and all `node --test` suites passing.

- [ ] **Step 2: Run a manual startup verification**

Run: `npm start`

Expected: startup log includes:

```text
Video app running on http://localhost:3000
videosDir: /.../videos
ytDlpPath: yt-dlp
```

Then verify manually in the browser:

- the app loads without console syntax errors
- the initial theme follows the OS light/dark preference
- the bottom theme toggle cycles `System -> Light -> Dark -> System`
- the chosen override persists after a reload
- download and history views still render

- [ ] **Step 3: Fix any final targeted issue exposed by verification**

If verification finds a concrete problem, patch only that file with the smallest possible change and re-run `npm run check`. Do not broaden scope during cleanup.

- [ ] **Step 4: Re-run the final automated check**

Run: `npm run check`

Expected: PASS again after any cleanup patch.

- [ ] **Step 5: Commit**

Run:

```bash
sgit add server.js public/app.js public/styles.css
sgit commit -m "chore: finish publication readiness pass"
```

Expected: final cleanup commit created only if Step 3 changed tracked files. If no files changed, skip this commit.
