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
const downloadQueue = [];
let downloadWorkerActive = false;
let historyLock = Promise.resolve();

function appendLog(filePath, line) {
  fs.appendFile(filePath, `${line}\n`, (error) => {
    if (error) {
      console.error(`Failed writing log ${filePath}:`, error.message);
    }
  });
}

function logAccess(req, res, durationMs) {
  const now = new Date().toISOString();
  const forwarded = req.headers['x-forwarded-for'];
  const remoteAddr = typeof forwarded === 'string' && forwarded.trim()
    ? forwarded.split(',')[0].trim()
    : (req.socket?.remoteAddress || '');
  const entry = {
    ts: now,
    type: 'access',
    method: req.method,
    url: req.url,
    status: res.statusCode,
    durationMs,
    remoteAddr,
    userAgent: req.headers['user-agent'] || '',
    referer: req.headers.referer || '',
  };
  appendLog(config.accessLogFile, JSON.stringify(entry));
}

function logActivity(event, details = {}) {
  const entry = {
    ts: new Date().toISOString(),
    type: 'activity',
    event,
    ...details,
  };
  appendLog(config.activityLogFile, JSON.stringify(entry));
}

function jsonResponse(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function sendFile(res, filePath) {
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  });

  const ext = path.extname(filePath).toLowerCase();
  const contentType = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.ico': 'image/x-icon',
    '.vtt': 'text/vtt; charset=utf-8',
  }[ext] || 'application/octet-stream';

  res.writeHead(200, { 'Content-Type': contentType });
  stream.pipe(res);
}

function getVideoMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const types = {
    '.mp4': 'video/mp4',
    '.mkv': 'video/x-matroska',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.avi': 'video/x-msvideo',
    '.m4v': 'video/x-m4v',
    '.flv': 'video/x-flv',
    '.wmv': 'video/x-ms-wmv',
    '.mpg': 'video/mpeg',
    '.mpeg': 'video/mpeg',
    '.ts': 'video/mp2t',
  };
  return types[ext] || 'application/octet-stream';
}

function isPathInside(baseDir, targetPath) {
  const rel = path.relative(baseDir, targetPath);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

async function ensureDirectories() {
  await fsp.mkdir(config.videosDir, { recursive: true });
  await fsp.mkdir(config.captionsDir, { recursive: true });
  await fsp.mkdir(path.dirname(config.historyFile), { recursive: true });
  await fsp.mkdir(path.dirname(config.accessLogFile), { recursive: true });
  await fsp.mkdir(path.dirname(config.activityLogFile), { recursive: true });
  try {
    await fsp.access(config.historyFile);
  } catch {
    await fsp.writeFile(config.historyFile, '[]\n', 'utf8');
  }
  try {
    await fsp.access(config.accessLogFile);
  } catch {
    await fsp.writeFile(config.accessLogFile, '', 'utf8');
  }
  try {
    await fsp.access(config.activityLogFile);
  } catch {
    await fsp.writeFile(config.activityLogFile, '', 'utf8');
  }
}

async function readHistory() {
  try {
    const raw = await fsp.readFile(config.historyFile, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeHistory(entries) {
  await fsp.writeFile(config.historyFile, `${JSON.stringify(entries, null, 2)}\n`, 'utf8');
}

function withHistoryLock(task) {
  const run = historyLock.then(() => task());
  historyLock = run.catch(() => {});
  return run;
}

async function prependHistoryEntry(entry) {
  await withHistoryLock(async () => {
    const history = await readHistory();
    history.unshift(entry);
    await writeHistory(history);
  });
}

function isVideoFile(fileName) {
  const ext = path.extname(fileName).toLowerCase();
  return [
    '.mp4', '.mkv', '.webm', '.mov', '.avi', '.m4v', '.flv', '.wmv', '.mpg', '.mpeg', '.ts'
  ].includes(ext);
}

function isCaptionFile(fileName) {
  return path.extname(fileName).toLowerCase() === '.vtt';
}

function normalizeLang(lang) {
  if (!lang || lang === 'unknown') {
    return 'en';
  }
  return lang.toLowerCase();
}

function captionLangForVideo(videoStem, captionFileName) {
  if (!captionFileName.toLowerCase().endsWith('.vtt')) {
    return null;
  }
  const captionStem = captionFileName.slice(0, -4);
  if (!(captionStem === videoStem || captionStem.startsWith(`${videoStem}.`))) {
    return null;
  }
  if (captionStem === videoStem) {
    return 'unknown';
  }
  const tail = captionStem.slice(videoStem.length + 1);
  const lang = tail.split('.').find((chunk) => chunk.trim().length > 0);
  return lang || 'unknown';
}

function getTracksForVideo(videoName, captionFiles) {
  const videoStem = path.parse(videoName).name;
  const tracks = captionFiles
    .map((captionFileName) => {
      const lang = captionLangForVideo(videoStem, captionFileName);
      if (!lang) {
        return null;
      }
      return {
        kind: 'captions',
        label: lang === 'unknown' ? 'Captions' : `Captions (${lang})`,
        srclang: normalizeLang(lang),
        src: `/captions/${encodeURIComponent(captionFileName)}`,
        default: false,
      };
    })
    .filter(Boolean);

  if (tracks.length > 0) {
    const englishTrack = tracks.find((track) => track.srclang === 'en' || track.srclang.startsWith('en-'));
    if (englishTrack) {
      englishTrack.default = true;
    } else {
      tracks[0].default = true;
    }
  }
  return tracks;
}

async function getVideoList() {
  const [videoEntries, captionEntries] = await Promise.all([
    fsp.readdir(config.videosDir, { withFileTypes: true }),
    fsp.readdir(config.captionsDir, { withFileTypes: true }).catch(() => []),
  ]);

  const captionFiles = captionEntries
    .filter((entry) => entry.isFile() && isCaptionFile(entry.name))
    .map((entry) => entry.name);

  const files = videoEntries
    .filter((entry) => entry.isFile() && isVideoFile(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));

  return files.map((name) => {
    const encoded = encodeURIComponent(name);
    return {
      name,
      url: `/videos/${encoded}`,
      tracks: getTracksForVideo(name, captionFiles),
    };
  });
}

function tailAppend(current, incoming, maxLen = 4000) {
  const combined = `${current}${incoming}`;
  if (combined.length <= maxLen) {
    return combined;
  }
  return combined.slice(combined.length - maxLen);
}

function inferFailureReason(result) {
  const text = `${result.stderrTail || ''}\n${result.stdoutTail || ''}`.toLowerCase();
  if (text.includes('unsupported url')) {
    return 'Unsupported URL for yt-dlp.';
  }
  if (text.includes('video unavailable') || text.includes('this video is unavailable')) {
    return 'Video is unavailable at the source.';
  }
  if (text.includes('sign in to confirm your age')) {
    return 'Source requires age verification/login.';
  }
  if (text.includes('http error 403') || text.includes('forbidden')) {
    return 'Access denied by source (HTTP 403).';
  }
  if (text.includes('http error 429') || text.includes('too many requests')) {
    return 'Rate-limited by source (HTTP 429).';
  }
  if (text.includes('temporary failure in name resolution') || text.includes('name or service not known')) {
    return 'DNS/network resolution failure while contacting source.';
  }
  if (text.includes('ffmpeg is not installed') || text.includes('ffprobe and ffmpeg not found')) {
    return 'ffmpeg/ffprobe is missing; required for post-processing.';
  }
  if (result.error && result.error.toLowerCase().includes('enoent')) {
    return 'yt-dlp executable not found; check ytDlpPath.';
  }
  if (result.error) {
    return result.error;
  }
  if (Number.isInteger(result.exitCode)) {
    return `yt-dlp exited with code ${result.exitCode}.`;
  }
  return 'Unknown yt-dlp failure; inspect stderrTail/stdoutTail.';
}

async function runYtDlp(url) {
  const before = new Set(await fsp.readdir(config.videosDir));
  const beforeCaptions = new Set(await fsp.readdir(config.captionsDir).catch(() => []));

  return new Promise((resolve) => {
    const args = ['--paths', `home:${config.videosDir}`];
    if (config.subtitleDownloadEnabled) {
      if (config.captionsDir !== config.videosDir) {
        args.push('--paths', `subtitle:${config.captionsDir}`);
      }
      args.push('--write-subs', '--convert-subs', 'vtt');
      if (config.writeAutoSubtitles) {
        args.push('--write-auto-subs');
      }
      if (config.subtitleLanguages.length > 0) {
        args.push('--sub-langs', config.subtitleLanguages.join(','));
      }
    }
    args.push(url);
    const child = spawn(config.ytDlpPath, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdoutTail = '';
    let stderrTail = '';

    child.stdout.on('data', (chunk) => {
      stdoutTail = tailAppend(stdoutTail, chunk.toString());
    });

    child.stderr.on('data', (chunk) => {
      stderrTail = tailAppend(stderrTail, chunk.toString());
    });

    child.on('error', (error) => {
      resolve({
        success: false,
        error: error.message,
        exitCode: null,
        signal: null,
        stdoutTail,
        stderrTail,
        files: [],
        subtitleFiles: [],
      });
    });

    child.on('close', async (code, signal) => {
      try {
        const after = await fsp.readdir(config.videosDir);
        const afterCaptions = await fsp.readdir(config.captionsDir).catch(() => []);
        const newFiles = after.filter((name) => !before.has(name) && isVideoFile(name));
        const newCaptionFiles = afterCaptions.filter((name) => !beforeCaptions.has(name) && isCaptionFile(name));
        if (code === 0) {
          resolve({
            success: true,
            error: null,
            exitCode: code,
            signal: signal || null,
            stdoutTail,
            stderrTail,
            files: newFiles,
            subtitleFiles: newCaptionFiles,
          });
          return;
        }
        resolve({
          success: false,
          error: `yt-dlp exited with code ${code}`,
          exitCode: code,
          signal: signal || null,
          stdoutTail,
          stderrTail,
          files: newFiles,
          subtitleFiles: newCaptionFiles,
        });
      } catch (err) {
        resolve({
          success: false,
          error: err.message,
          exitCode: code,
          signal: signal || null,
          stdoutTail,
          stderrTail,
          files: [],
          subtitleFiles: [],
        });
      }
    });
  });
}

function buildHistoryEntry(url, result, startedAt, finishedAt) {
  const failureReason = result.success ? null : inferFailureReason(result);
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    url,
    status: result.success ? 'success' : 'failed',
    startedAt,
    finishedAt,
    files: result.files,
    subtitleFiles: result.subtitleFiles || [],
    error: result.success ? null : result.error,
    failureReason,
    exitCode: result.exitCode,
    signal: result.signal,
    stdoutTail: result.success ? null : result.stdoutTail,
    stderrTail: result.success ? null : result.stderrTail,
  };
}

async function executeDownload(url, mode) {
  const startedAt = new Date().toISOString();
  logActivity('download_started', { url, mode });
  const result = await runYtDlp(url);
  const finishedAt = new Date().toISOString();
  const historyEntry = buildHistoryEntry(url, result, startedAt, finishedAt);
  await prependHistoryEntry(historyEntry);
  logActivity('download_finished', {
    url,
    mode,
    status: historyEntry.status,
    files: historyEntry.files,
    subtitleFiles: historyEntry.subtitleFiles,
    error: historyEntry.error,
    failureReason: historyEntry.failureReason,
    exitCode: historyEntry.exitCode,
    signal: historyEntry.signal,
  });
  return historyEntry;
}

async function processDownloadUrls(urls, mode) {
  const created = [];
  for (const url of urls) {
    const historyEntry = await executeDownload(url, mode);
    created.push(historyEntry);
  }
  return created;
}

function queueDownloads(urls) {
  for (const url of urls) {
    downloadQueue.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      url,
      enqueuedAt: new Date().toISOString(),
    });
  }
  logActivity('download_queued', { queued: urls.length, queueSize: downloadQueue.length });
  startDownloadWorker().catch((error) => {
    logActivity('download_worker_error', { error: error.message });
  });
}

async function startDownloadWorker() {
  if (downloadWorkerActive) {
    return;
  }
  downloadWorkerActive = true;
  logActivity('download_worker_started', { queueSize: downloadQueue.length });
  try {
    while (downloadQueue.length > 0) {
      const item = downloadQueue.shift();
      if (!item) {
        break;
      }
      await executeDownload(item.url, 'background');
    }
  } finally {
    downloadWorkerActive = false;
    logActivity('download_worker_idle', { queueSize: downloadQueue.length });
  }
}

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

function resolvePublicPath(requestPath) {
  const normalized = requestPath === '/' ? '/index.html' : requestPath;
  const fullPath = path.resolve(publicDir, `.${normalized}`);
  if (!isPathInside(publicDir, fullPath)) {
    return null;
  }
  return fullPath;
}

function resolveVideoPath(requestPath) {
  const fileName = decodeURIComponent(requestPath.replace('/videos/', ''));
  const filePath = path.resolve(config.videosDir, fileName);
  if (!isPathInside(config.videosDir, filePath)) {
    return null;
  }
  return filePath;
}

function resolveCaptionPath(requestPath) {
  const fileName = decodeURIComponent(requestPath.replace('/captions/', ''));
  const filePath = path.resolve(config.captionsDir, fileName);
  if (!isPathInside(config.captionsDir, filePath)) {
    return null;
  }
  return filePath;
}

async function handleApi(req, res, pathname) {
  if (req.method === 'GET' && pathname === '/api/config') {
    jsonResponse(res, 200, {
      videosDir: config.videosDir,
      captionsDir: config.captionsDir,
      ytDlpPath: config.ytDlpPath,
      subtitleDownloadEnabled: config.subtitleDownloadEnabled,
      writeAutoSubtitles: config.writeAutoSubtitles,
      subtitleLanguages: config.subtitleLanguages,
    });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/videos') {
    const videos = await getVideoList();
    jsonResponse(res, 200, {
      count: videos.length,
      videos,
    });
    return true;
  }

  if (req.method === 'DELETE' && pathname.startsWith('/api/videos/')) {
    const fileName = decodeURIComponent(pathname.slice('/api/videos/'.length));
    if (!fileName) {
      jsonResponse(res, 400, { error: 'Missing video name' });
      return true;
    }
    const filePath = path.resolve(config.videosDir, fileName);
    if (!isPathInside(config.videosDir, filePath)) {
      jsonResponse(res, 400, { error: 'Invalid video path' });
      return true;
    }
    const stat = await fsp.stat(filePath).catch(() => null);
    if (!stat || !stat.isFile()) {
      jsonResponse(res, 404, { error: 'Video not found' });
      return true;
    }
    await fsp.unlink(filePath);
    logActivity('video_deleted', { fileName });
    jsonResponse(res, 200, { message: 'Video deleted', fileName });
    return true;
  }

  if (req.method === 'DELETE' && pathname.startsWith('/api/history/')) {
    const id = decodeURIComponent(pathname.slice('/api/history/'.length));
    if (!id) {
      jsonResponse(res, 400, { error: 'Missing history entry id' });
      return true;
    }
    let removed = false;
    await withHistoryLock(async () => {
      const history = await readHistory();
      const filtered = history.filter((entry) => entry.id !== id);
      removed = filtered.length !== history.length;
      if (removed) {
        await writeHistory(filtered);
      }
    });
    if (!removed) {
      jsonResponse(res, 404, { error: 'History entry not found' });
      return true;
    }
    logActivity('history_entry_deleted', { id });
    jsonResponse(res, 200, { message: 'History entry deleted', id });
    return true;
  }

  if (req.method === 'DELETE' && pathname === '/api/history') {
    await withHistoryLock(async () => {
      await writeHistory([]);
    });
    logActivity('history_cleared');
    jsonResponse(res, 200, { message: 'History cleared' });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/history') {
    const history = await readHistory();
    jsonResponse(res, 200, {
      count: history.length,
      history,
    });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/download') {
    const body = await readBody(req);
    let parsed;
    try {
      parsed = JSON.parse(body);
    } catch {
      jsonResponse(res, 400, { error: 'Invalid JSON' });
      return true;
    }

    let urls = [];
    if (Array.isArray(parsed.urls)) {
      urls = parsed.urls;
    } else if (typeof parsed.urlsText === 'string') {
      urls = parsed.urlsText.split(/\r?\n/);
    }

    const cleaned = urls.map((v) => String(v).trim()).filter(Boolean);

    if (cleaned.length === 0) {
      jsonResponse(res, 400, { error: 'No URLs provided' });
      return true;
    }

    const validHttp = cleaned.filter((u) => u.startsWith('http://') || u.startsWith('https://'));
    if (validHttp.length !== cleaned.length) {
      jsonResponse(res, 400, { error: 'Every line must be a valid http(s) URL' });
      return true;
    }

    const created = await processDownloadUrls(cleaned, 'foreground');
    const videos = await getVideoList();

    jsonResponse(res, 200, {
      message: `Processed ${cleaned.length} URL(s)`,
      results: created,
      videosCount: videos.length,
    });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/download/background') {
    const body = await readBody(req);
    let parsed;
    try {
      parsed = JSON.parse(body);
    } catch {
      jsonResponse(res, 400, { error: 'Invalid JSON' });
      return true;
    }

    let urls = [];
    if (Array.isArray(parsed.urls)) {
      urls = parsed.urls;
    } else if (typeof parsed.urlsText === 'string') {
      urls = parsed.urlsText.split(/\r?\n/);
    }
    const cleaned = urls.map((v) => String(v).trim()).filter(Boolean);
    if (cleaned.length === 0) {
      jsonResponse(res, 400, { error: 'No URLs provided' });
      return true;
    }
    const validHttp = cleaned.filter((u) => u.startsWith('http://') || u.startsWith('https://'));
    if (validHttp.length !== cleaned.length) {
      jsonResponse(res, 400, { error: 'Every line must be a valid http(s) URL' });
      return true;
    }

    queueDownloads(cleaned);
    jsonResponse(res, 202, {
      message: `Queued ${cleaned.length} URL(s)`,
      queued: cleaned.length,
      queueSize: downloadQueue.length,
      workerActive: downloadWorkerActive,
    });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/download/queue') {
    jsonResponse(res, 200, {
      queueSize: downloadQueue.length,
      workerActive: downloadWorkerActive,
      queue: downloadQueue,
    });
    return true;
  }

  return false;
}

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

        // Byte range support is required for seek in browser players.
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
