#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const hostName = 'io.github.weijuer.hongguo_drama';
const extensionId = String(process.argv[2] || '').trim();
if (!/^[a-p]{32}$/.test(extensionId)) {
  console.error('用法：node scripts/install-chrome-host.cjs <Chrome 扩展 ID>');
  process.exit(2);
}
const hostScript = path.resolve(__dirname, '../extension/native-host.cjs');
const manifest = { name: hostName, description: '红果短剧本机 Node 服务', path: process.execPath, type: 'stdio', args: [hostScript], allowed_origins: [`chrome-extension://${extensionId}/`] };
let manifestPath;
if (process.platform === 'win32') {
  const dir = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'HongguoDramaChrome', 'native-host');
  fs.mkdirSync(dir, { recursive: true }); manifestPath = path.join(dir, `${hostName}.json`);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  const key = `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${hostName}`;
  const result = spawnSync('reg.exe', ['add', key, '/ve', '/t', 'REG_SZ', '/d', manifestPath, '/f'], { stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status || 1);
} else {
  const dir = process.platform === 'darwin'
    ? path.join(os.homedir(), 'Library', 'Application Support', 'Google', 'Chrome', 'NativeMessagingHosts')
    : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'google-chrome', 'NativeMessagingHosts');
  fs.mkdirSync(dir, { recursive: true }); manifestPath = path.join(dir, `${hostName}.json`);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), { mode: 0o600 });
  fs.chmodSync(hostScript, 0o700);
}
console.log(`Native Messaging Host 已登记：${manifestPath}`);
console.log('请重新加载 chrome://extensions 中的扩展，然后打开侧边栏。');
