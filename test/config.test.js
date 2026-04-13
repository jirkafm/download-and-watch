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
