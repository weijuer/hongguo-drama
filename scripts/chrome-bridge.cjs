// Local-only bridge for the Chrome side panel. It forwards a small allow-list to the existing Web API.
'use strict';
const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');
const { URL } = require('node:url');

const HOST = '127.0.0.1';
const PORT = 43127;
const token = process.env.HONGGUO_TOKEN || '';
const rawTarget = process.env.HONGGUO_URL || 'http://127.0.0.1:3000';
let target;
try { target = new URL(rawTarget); } catch { throw new Error('HONGGUO_URL must be an absolute HTTP(S) URL'); }
const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname);
if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password || target.search || target.hash || target.pathname !== '/' || (target.protocol === 'http:' && !loopback)) {
  throw new Error('HONGGUO_URL must be HTTPS, or HTTP on loopback; credentials and URL paths are not allowed');
}
if (token.length < 32 || token.length > 256 || /\s/.test(token)) throw new Error('HONGGUO_TOKEN must be 32-256 characters without whitespace');
const issuedLinks = new Map();
const EXTENSION_ORIGIN = /^chrome-extension:\/\/[a-p]{32}$/;
const TASK_ID = /^[a-f0-9-]{36}$/;
const ROUTES = [
  /^\/api\/status$/,
  /^\/api\/tasks$/,
  /^\/api\/search$/,
  /^\/api\/series\/\d{1,30}$/,
  /^\/api\/downloads$/,
  /^\/api\/merge$/,
  /^\/api\/tasks\/[a-f0-9-]{36}\/(?:retry|cancel)$/,
  /^\/api\/files\/[a-f0-9-]{36}$/
];
function authorized(value) {
  const expected = Buffer.from(`Bearer ${token}`);
  const actual = Buffer.from(String(value || ''));
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}
function sendJson(response, status, value, origin) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', ...(origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {})
  });
  response.end(JSON.stringify(value));
}
function allowedRoute(pathname) { return ROUTES.some(route => route.test(pathname)); }
function upstream(pathname, method, body, response) {
  const url = new URL(pathname, target);
  const client = url.protocol === 'https:' ? https : http;
  const request = client.request(url, {
    method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json', 'Content-Length': body.length } : {}) },
    timeout: 30000
  }, remote => {
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    for (const name of ['content-type', 'content-length', 'content-disposition', 'accept-ranges', 'content-range']) {
      if (remote.headers[name]) headers[name] = remote.headers[name];
    }
    response.writeHead(remote.statusCode || 502, headers);
    remote.pipe(response);
  });
  request.on('timeout', () => request.destroy(new Error('上游请求��时')));
  request.on('error', error => { if (!response.headersSent) sendJson(response, 502, { success: false, error: error.message === '上游请求超时' ? error.message : '无法连接红果 Web 服务' }); else response.destroy(); });
  if (body) request.write(body);
  request.end();
}
async function readBody(request) {
  const chunks = []; let size = 0;
  for await (const chunk of request) { size += chunk.length; if (size > 65536) throw Object.assign(new Error('请求内容过大'), { status: 413 }); chunks.push(chunk); }
  return Buffer.concat(chunks);
}
const server = http.createServer(async (request, response) => {
  const origin = request.headers.origin || '';
  if (origin && !EXTENSION_ORIGIN.test(origin)) return sendJson(response, 403, { success: false, error: '只允许 Chrome 扩展访问本机桥接' });
  if (request.method === 'OPTIONS') {
    if (!origin) return sendJson(response, 403, { success: false, error: '扩展来源无效' });
    response.writeHead(204, {
      'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '600', Vary: 'Origin'
    });
    return response.end();
  }
  if (request.headers.host !== `${HOST}:${PORT}` && request.headers.host !== `localhost:${PORT}`) return sendJson(response, 403, { success: false, error: '仅允许本机桥接地址' }, origin);
  if (!authorized(request.headers.authorization)) return sendJson(response, 401, { success: false, error: '访问令牌无效' }, origin);
  let url;
  try { url = new URL(request.url, `http://${HOST}:${PORT}`); } catch { return sendJson(response, 400, { success: false, error: '请求地址无效' }, origin); }
  if (url.pathname === '/bridge/download-link' && request.method === 'POST') {
    try {
      const payload = JSON.parse((await readBody(request)).toString('utf8'));
      if (!payload || Object.keys(payload).length !== 1 || !TASK_ID.test(String(payload.taskId || ''))) return sendJson(response, 400, { success: false, error: '任务标识无效' }, origin);
      const id = crypto.randomBytes(24).toString('hex'); issuedLinks.set(id, { taskId: payload.taskId, expires: Date.now() + 120000 });
      return sendJson(response, 200, { success: true, url: `http://${HOST}:${PORT}/bridge/file/${id}` }, origin);
    } catch (error) { return sendJson(response, error.status || 400, { success: false, error: error.status ? error.message : 'JSON 格式无效' }, origin); }
  }
  const file = /^\/bridge\/file\/([a-f0-9]{48})$/.exec(url.pathname);
  if (file && request.method === 'GET') {
    const grant = issuedLinks.get(file[1]); issuedLinks.delete(file[1]);
    if (!grant || grant.expires < Date.now()) return sendJson(response, 404, { success: false, error: '下载链接已失效，请重新生成' }, origin);
    return upstream(`/api/files/${grant.taskId}`, 'GET', null, response);
  }
  if (!allowedRoute(url.pathname) || !['GET', 'POST'].includes(request.method)) return sendJson(response, 404, { success: false, error: '接口不存在' }, origin);
  if (request.method === 'GET' && request.headers['content-length'] && Number(request.headers['content-length']) > 0) return sendJson(response, 400, { success: false, error: 'GET 请求不接受请求体' }, origin);
  try {
    const body = request.method === 'POST' ? await readBody(request) : null;
    upstream(`${url.pathname}${url.search}`, request.method, body, response);
  } catch (error) { sendJson(response, error.status || 400, { success: false, error: error.message || '请求无效' }, origin); }
});
server.headersTimeout = 10000;
server.requestTimeout = 35000;
server.maxConnections = 32;
server.on('error', error => { console.error(`Chrome bridge failed: ${error.code || 'unknown'}`); process.exitCode = 1; });
server.listen(PORT, HOST, () => console.log(`Chrome side-panel bridge listening on http://${HOST}:${PORT}`));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close(() => process.exit(0)));
