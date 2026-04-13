const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');

test('package metadata uses the download-and-watch name', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  assert.equal(pkg.name, 'download-and-watch');
});

test('README and UI title use the download-and-watch product name', () => {
  const readme = fs.readFileSync(path.join(rootDir, 'README.md'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(rootDir, 'public', 'index.html'), 'utf8');
  const launcher = fs.readFileSync(path.join(rootDir, 'run-video-app.sh'), 'utf8');

  assert.match(readme, /^# download-and-watch/m);
  assert.match(indexHtml, /<title>download-and-watch<\/title>/);
  assert.match(indexHtml, /<h1>download-and-watch<\/h1>/);
  assert.match(launcher, /Starting download-and-watch from/);
});
