const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');

test('systemd service artifacts use the download-and-watch name', () => {
  const readme = fs.readFileSync(path.join(rootDir, 'README.md'), 'utf8');
  const newServicePath = path.join(rootDir, 'systemd', 'download-and-watch.service');
  const oldServicePath = path.join(rootDir, 'systemd', 'video-download-app.service');

  assert.equal(fs.existsSync(newServicePath), true);
  assert.equal(fs.existsSync(oldServicePath), false);
  assert.match(readme, /systemd\/download-and-watch\.service/);
  assert.match(readme, /\/opt\/download-and-watch/);
});
