const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');

test('Chrome side-panel manifest is MV3 and keeps access limited to the loopback bridge', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'extension/manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.permissions.includes('sidePanel'));
  assert.deepEqual(manifest.host_permissions, ['http://127.0.0.1:43127/*']);
  assert.equal(manifest.side_panel.default_path, 'sidepanel.html');
});

test('bridge uses loopback only, validates token and allows only known service routes', () => {
  const source = fs.readFileSync(path.join(root, 'scripts/chrome-bridge.cjs'), 'utf8');
  assert.match(source, /server\.listen\(PORT, HOST/);
  assert.match(source, /const HOST = '127\.0\.0\.1'/);
  assert.match(source, /timingSafeEqual/);
  assert.match(source, /function allowedRoute\(pathname\)/);
  assert.match(source, /chrome-extension:\\\/\\\//);
  assert.doesNotMatch(source, /Access-Control-Allow-Origin['"]?\s*:\s*['"]\*['"]/);
});

test('side panel exposes search, downloads, task retry/cancel and one-time save actions', () => {
  const html = fs.readFileSync(path.join(root, 'extension/sidepanel.html'), 'utf8');
  const js = fs.readFileSync(path.join(root, 'extension/sidepanel.js'), 'utf8');
  for (const label of ['搜索', '下载任务', '保存视频', '合并所选已完成分集']) assert.ok(html.includes(label) || js.includes(label));
  for (const route of ['/api/search', '/api/series/', '/api/downloads', '/api/merge', '/bridge/download-link']) assert.ok(js.includes(route));
});
