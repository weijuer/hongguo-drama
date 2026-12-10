const BRIDGE = 'http://127.0.0.1:43127';
const STATUS_LABELS = { queued: '排队中', running: '进行中', completed: '已完成', failed: '失败', cancelled: '已取消', interrupted: '已中断' };
const $ = selector => document.querySelector(selector);
const state = { token: '', series: null, tasks: [], timer: null, selectedTasks: new Set() };

function notice(message, kind = 'error') {
  const node = $('#notice'); node.textContent = message || ''; node.hidden = !message;
  node.className = `notice${kind === 'info' ? ' info' : ''}`;
  if (message) window.setTimeout(() => { if (node.textContent === message) node.hidden = true; }, 7000);
}
function escapeText(value) { return String(value ?? ''); }
function setConnected(value) { $('#connection-state').textContent = value ? '已连接本机桥接' : '尚未连接'; }
function requireToken() {
  if (state.token) return true;
  $('#connection-panel').hidden = false;
  notice('请先打开右上角连接设置，输入 Web 服务的访问令牌。');
  return false;
}
async function request(path, options = {}) {
  if (!requireToken()) throw new Error('尚未设置访问令牌');
  const response = await fetch(`${BRIDGE}${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${state.token}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers }
  });
  const type = response.headers.get('content-type') || '';
  const value = type.includes('application/json') ? await response.json() : null;
  if (!response.ok || value?.success === false) throw new Error(value?.error || `请求失败（HTTP ${response.status}）`);
  return value;
}
function showView(name) {
  document.querySelectorAll('.tab').forEach(button => button.classList.toggle('active', button.dataset.view === name));
  $('#view-search').hidden = name !== 'search'; $('#view-tasks').hidden = name !== 'tasks';
  if (name === 'tasks') loadTasks().catch(error => notice(error.message));
}
function empty(container, text) { container.innerHTML = ''; const p = document.createElement('p'); p.className = 'empty'; p.textContent = text; container.append(p); }

async function search(event) {
  event.preventDefault();
  const query = $('#query').value.trim(); if (!query) return;
  const results = $('#search-results'); empty(results, '正在搜索…'); $('#series-panel').hidden = true;
  try {
    const data = await request(`/api/search?q=${encodeURIComponent(query)}`);
    results.replaceChildren();
    const items = data.results || [];
    if (!items.length) return empty(results, '没有找到结果。');
    for (const item of items) {
      const card = document.createElement('article'); card.className = 'result-card';
      const title = document.createElement('span'); title.className = 'result-title'; title.textContent = escapeText(item.series_title || '未命名短剧');
      const open = document.createElement('button'); open.type = 'button'; open.className = 'quiet'; open.textContent = '查看分集';
      open.addEventListener('click', () => loadSeries(item.series_id));
      card.append(title, open); results.append(card);
    }
  } catch (error) { empty(results, error.message); }
}
async function loadSeries(id) {
  const panel = $('#series-panel'); panel.hidden = false; $('#series-title').textContent = '正在读取目录…'; $('#episodes').replaceChildren(); state.series = null;
  try {
    const data = await request(`/api/series/${encodeURIComponent(id)}`);
    const series = data.series;
    if (!series || !Array.isArray(series.episodes)) throw new Error('服务返回的分集目录格式无效');
    state.series = series; $('#series-title').textContent = series.series_title || '未命名短剧';
    const list = $('#episodes');
    series.episodes.forEach(episode => {
      const label = document.createElement('label'); label.className = 'episode';
      const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.value = String(episode.vid); checkbox.checked = true;
      const text = document.createElement('span'); text.textContent = `第${episode.vid_index || '?'}集${episode.title ? ` · ${episode.title}` : ''}`;
      label.append(checkbox, text); list.append(label);
    });
  } catch (error) { $('#series-title').textContent = '读取失败'; notice(error.message); }
}
async function downloadSelected() {
  if (!state.series) return;
  const episodeIds = [...$('#episodes').querySelectorAll('input:checked')].map(input => input.value);
  if (!episodeIds.length) return notice('请至少选择一集。');
  const button = $('#download-selected'); button.disabled = true;
  try {
    await request('/api/downloads', { method: 'POST', body: JSON.stringify({ seriesId: String(state.series.series_id), episodeIds, quality: $('#quality').value }) });
    notice(`已提交 ${episodeIds.length} 集到下载队列。`, 'info');
    loadTasks().catch(() => {});
  } catch (error) { notice(error.message); }
  finally { button.disabled = false; }
}
async function loadTasks() {
  if (!state.token) return;
  try {
    const data = await request('/api/tasks'); state.tasks = data.tasks || []; renderTasks();
  } catch (error) { notice(error.message); }
}
function renderTasks() {
  const list = $('#tasks-list'); list.replaceChildren();
  if (!state.tasks.length) { empty(list, '还没有任务。可以先搜索短剧并选择分集下载。'); return; }
  for (const task of state.tasks) {
    const card = document.createElement('article'); card.className = 'task-card';
    const row = document.createElement('div'); row.className = 'task-title-row';
    const copy = document.createElement('div'); copy.className = 'task-copy';
    const title = document.createElement('div'); title.className = 'task-title'; title.textContent = `${task.seriesTitle || '未命名短剧'}${task.type === 'download' ? ` · 第${task.episodeIndex || '?'}集` : ' · 合并文件'}`;
    const sub = document.createElement('div'); sub.className = 'task-sub'; sub.textContent = task.error || `${Math.round(task.progress || 0)}%`;
    copy.append(title, sub); row.append(copy);
    const status = document.createElement('span'); status.className = `status ${task.status}`; status.textContent = STATUS_LABELS[task.status] || task.status; row.append(status); card.append(row);
    const progress = document.createElement('div'); progress.className = 'progress'; const fill = document.createElement('span'); fill.style.width = `${Math.max(0, Math.min(100, Number(task.progress) || 0))}%`; progress.append(fill); card.append(progress);
    const actions = document.createElement('div'); actions.className = 'task-actions';
    if (task.status === 'completed' && task.type === 'download') {
      const check = document.createElement('input'); check.type = 'checkbox'; check.className = 'merge-check'; check.title = '选择合并'; check.checked = state.selectedTasks.has(task.id);
      check.addEventListener('change', () => check.checked ? state.selectedTasks.add(task.id) : state.selectedTasks.delete(task.id)); actions.append(check);
      const save = document.createElement('button'); save.type = 'button'; save.className = 'quiet'; save.textContent = '保存视频'; save.addEventListener('click', () => saveTask(task.id)); actions.append(save);
    }
    if (['queued', 'running'].includes(task.status)) addAction(actions, '取消', () => taskAction(task.id, 'cancel'));
    if (['failed', 'cancelled', 'interrupted'].includes(task.status)) addAction(actions, '重试', () => taskAction(task.id, 'retry'));
    card.append(actions); list.append(card);
  }
}
function addAction(parent, label, action) { const button = document.createElement('button'); button.type = 'button'; button.className = 'quiet'; button.textContent = label; button.addEventListener('click', action); parent.append(button); }
async function taskAction(id, action) {
  try { await request(`/api/tasks/${encodeURIComponent(id)}/${action}`, { method: 'POST', body: '{}' }); await loadTasks(); }
  catch (error) { notice(error.message); }
}
async function saveTask(taskId) {
  try {
    const result = await request('/bridge/download-link', { method: 'POST', body: JSON.stringify({ taskId }) });
    await chrome.downloads.download({ url: result.url, filename: `hongguo-${taskId}.mp4`, saveAs: true });
    notice('已交给 Chrome 下载；下载链接为一次性短时链接。', 'info');
  } catch (error) { notice(error.message || '无法启动视频下载'); }
}
async function mergeSelected() {
  const taskIds = [...state.selectedTasks].filter(id => state.tasks.some(task => task.id === id && task.status === 'completed' && task.type === 'download'));
  if (taskIds.length < 2) return notice('请至少勾选同一部剧中两集已完成的视频。');
  try { await request('/api/merge', { method: 'POST', body: JSON.stringify({ taskIds }) }); state.selectedTasks.clear(); await loadTasks(); notice('合并任务已加入队列。', 'info'); }
  catch (error) { notice(error.message); }
}

$('#settings-toggle').addEventListener('click', () => { $('#connection-panel').hidden = !$('#connection-panel').hidden; if (state.token) $('#token-input').value = state.token; });
$('#save-token').addEventListener('click', async () => {
  const token = $('#token-input').value.trim();
  if (token.length < 32 || /\s/.test(token)) return notice('访问令牌应为至少32个且不含空白字符。');
  state.token = token;
  try { await chrome.storage.local.set({ hongguoToken: token }); await request('/api/status'); setConnected(true); $('#connection-panel').hidden = true; notice('连接成功。', 'info'); await loadTasks(); }
  catch (error) { setConnected(false); notice(`连接失败：${error.message}`); }
});
$('#clear-token').addEventListener('click', async () => { state.token = ''; await chrome.storage.local.remove('hongguoToken'); $('#token-input').value = ''; setConnected(false); notice('已清除本机保存的令牌。', 'info'); });
$('#search-form').addEventListener('submit', search);
$('#download-selected').addEventListener('click', downloadSelected);
$('#close-series').addEventListener('click', () => { $('#series-panel').hidden = true; state.series = null; });
$('#select-all').addEventListener('click', () => { const inputs = [...$('#episodes').querySelectorAll('input')]; const check = inputs.some(input => !input.checked); inputs.forEach(input => { input.checked = check; }); });
$('#refresh-tasks').addEventListener('click', loadTasks);
$('#merge-selected').addEventListener('click', mergeSelected);
document.querySelectorAll('.tab').forEach(button => button.addEventListener('click', () => showView(button.dataset.view)));
chrome.storage.local.get('hongguoToken').then(({ hongguoToken }) => {
  if (typeof hongguoToken === 'string') state.token = hongguoToken;
  setConnected(false);
  if (state.token) request('/api/status').then(() => { setConnected(true); loadTasks(); }).catch(error => { setConnected(false); notice(`本机桥接不可用：${error.message}`); });
});
state.timer = window.setInterval(() => { if (!$('#view-tasks').hidden) loadTasks(); }, 2500);
