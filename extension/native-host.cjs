// Native Messaging host: starts the existing local Web/API engine in-process.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const { createApp } = require('../server/index.cjs');

let input = Buffer.alloc(0);
let app;
let downloadServer;
let backendInfo;
const grants = new Map();
const MAX_MESSAGE = 1024 * 1024;
function send(message) {
  const body = Buffer.from(JSON.stringify(message));
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length, 0);
  process.stdout.write(Buffer.concat([header, body]));
}
function dataDirectory() {
  if (process.platform === 'win32') return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'HongguoDramaChrome');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'HongguoDramaChrome');
  return path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'hongguo-drama-chrome');
}
async function start() {
  if (app) return backendInfo;
  const base = dataDirectory();
  const token = crypto.randomBytes(32).toString('hex');
  app = createApp({ token, dataRoot: path.join(base, 'data'), downloadRoot: path.join(base, 'downloads'), autoStart: true });
  await new Promise((resolve, reject) => {
    app.server.once('error', reject);
    app.server.listen(0, '127.0.0.1', resolve);
  });
  const apiPort = app.server.address().port;
  downloadServer = http.createServer((request, response) => {
    const match = /^\/file\/([a-f0-9]{48})$/.exec(new URL(request.url, 'http://127.0.0.1').pathname);
    if (!match || request.method !== 'GET') { response.writeHead(404).end(); return; }
    const grant = grants.get(match[1]);
    grants.delete(match[1]);
    if (!grant || grant.expires < Date.now()) { response.writeHead(404).end('Link expired'); return; }
    try {
      const task = app.store.get(grant.taskId);
      if (task.status !== 'completed') { response.writeHead(409).end('File is not complete'); return; }
      const { file, stat } = app.store.artifact(task);
      response.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': stat.size,
        'Content-Disposition': `attachment; filename="hongguo-${task.id}.mp4"`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
      const stream = fs.createReadStream(file);
      response.once('close', () => stream.destroy());
      stream.on('error', () => response.destroy());
      stream.pipe(response);
    } catch {
      if (!response.headersSent) response.writeHead(404).end('File unavailable');
      else response.destroy();
    }
  });
  await new Promise((resolve, reject) => {
    downloadServer.once('error', reject);
    downloadServer.listen(0, '127.0.0.1', resolve);
  });
  backendInfo = { api: `http://127.0.0.1:${apiPort}`, token };
  return backendInfo;
}
async function handle(message) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) throw new Error('Invalid native message');
  if (message.type === 'start') {
    send({ type: 'ready', backend: await start() });
    return;
  }
  if (message.type === 'create-download-link') {
    if (!app) await start();
    if (typeof message.taskId !== 'string' || !/^[a-f0-9-]{36}$/.test(message.taskId)) throw new Error('任务标识无效');
    const task = app.store.get(message.taskId);
    if (task.status !== 'completed') throw new Error('任务尚未完成');
    app.store.artifact(task);
    for (const [key, value] of grants) if (value.expires < Date.now()) grants.delete(key);
    const id = crypto.randomBytes(24).toString('hex');
    grants.set(id, { taskId: task.id, expires: Date.now() + 120000 });
    send({ requestId: message.requestId, url: `http://127.0.0.1:${downloadServer.address().port}/file/${id}` });
    return;
  }
  throw new Error('Unsupported native message');
}
function stop() {
  Promise.allSettled([app?.close(), new Promise(resolve => downloadServer?.close(resolve))]).finally(() => process.exit(0));
}
process.stdin.on('data', chunk => {
  input = Buffer.concat([input, chunk]);
  while (input.length >= 4) {
    const size = input.readUInt32LE(0);
    if (size > MAX_MESSAGE) { console.error('Native message too large'); stop(); return; }
    if (input.length < size + 4) return;
    const body = input.subarray(4, size + 4);
    input = input.subarray(size + 4);
    try { handle(JSON.parse(body.toString('utf8'))).catch(error => send({ requestId: 'unknown', error: error.message || '本机服务启动失败' })); }
    catch (error) { send({ error: error.message || 'Invalid native message' }); }
  }
});
process.stdin.on('end', stop);
process.stdin.on('error', stop);
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, stop);
