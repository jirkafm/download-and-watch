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

function parseBoolean(value, fallback, fieldName) {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== 'boolean') {
    throw new Error(`Invalid config: ${fieldName} must be true or false`);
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
  const configDir = path.dirname(configPath);
  const port = parsePort(env.PORT) ?? parsePort(config.port) ?? 3000;

  if (typeof config.ytDlpPath !== 'string' || config.ytDlpPath.trim().length === 0) {
    throw new Error('Invalid config: ytDlpPath must be a non-empty string');
  }

  return {
    port,
    videosDir: resolvePath(configDir, config.videosDir, './videos'),
    captionsDir: resolvePath(configDir, config.captionsDir, './captions'),
    ytDlpPath: config.ytDlpPath.trim(),
    subtitleDownloadEnabled: parseBoolean(config.subtitleDownloadEnabled, true, 'subtitleDownloadEnabled'),
    writeAutoSubtitles: parseBoolean(config.writeAutoSubtitles, true, 'writeAutoSubtitles'),
    subtitleLanguages: parseSubtitleLanguages(config.subtitleLanguages),
    historyFile: resolvePath(configDir, config.historyFile, './data/download-history.json'),
    accessLogFile: resolvePath(configDir, config.accessLogFile, './data/access.log'),
    activityLogFile: resolvePath(configDir, config.activityLogFile, './data/activity.log'),
  };
}

module.exports = {
  loadConfig,
};
