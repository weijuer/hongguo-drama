// Chrome Side Panel uses an installed Native Messaging Host to launch this local Node backend.
const NATIVE_HOST = 'io.github.weijuer.hongguo_drama';
let nativePort;
let backend;
let startupPromise;
const pending = new Map();
let nextId = 1;

function disconnectHost(error) {
  nativePort = null; backend = null; startupPromise = null;
  for (const [id, waiter] of pending) { pending.delete(id); clearTimeout(waiter.timer); waiter.reject(error); }
}
function ensureBackend() {
  if (backend && nativePort) return Promise.resolve(backend);
  if (startupPromise) return startupPromise;
  startupPromise = new Promise((resolve, reject) => {
    try { nativePort = chrome.runtime.connectNative(NATIVE_HOST); }
    catch (error) { startupPromise = null; reject(new Error(`无法启动本机 Node 服务：${error.message}`)); return; }
    const port = nativePort;
    const timer = setTimeout(() => { if (!backend) { startupPromise = null; reject(new Error('启动超时；请检查 Node.js、依赖和 Native Messaging Host 登记。')); } }, 30000);
    port.onMessage.addListener(message => {
      if (message?.type === 'ready' && message.backend) {
        backend = message.backend; clearTimeout(timer); resolve(backend); return;
      }
      const waiter = pending.get(message?.requestId);
      if (waiter) { pending.delete(message.requestId); clearTimeout(waiter.timer); message.error ? waiter.reject(new Error(message.error)) : waiter.resolve(message); }
    });
    port.onDisconnect.addListener(() => disconnectHost(new Error(chrome.runtime.lastError?.message || '本机 Node 服务已退出')));
    port.postMessage({ type: 'start' });
  });
  return startupPromise;
}
function nativeRequest(type, data = {}) {
  return ensureBackend().then(() => new Promise((resolve, reject) => {
    const requestId = String(nextId++);
    const timer = setTimeout(() => { pending.delete(requestId); reject(new Error('本机服务请求超时')); }, 20000);
    pending.set(requestId, { resolve, reject, timer });
    nativePort.postMessage({ type, requestId, ...data });
  }));
}
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'ensure-backend') {
    ensureBackend().then(value => sendResponse({ success: true, backend: value }), error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  if (message?.type === 'create-download-link') {
    nativeRequest('create-download-link', { taskId: message.taskId })
      .then(value => sendResponse({ success: true, url: value.url }), error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  return false;
});
