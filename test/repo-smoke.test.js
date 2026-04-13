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
