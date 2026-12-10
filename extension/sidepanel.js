const $ = selector => document.querySelector(selector);
const STATUS_LABELS = { queued: '排队中', running: '进行中', completed: '已完成', failed: '失败', cancelled: '已取消', interrupted: '已中断' };
const state = { backend: null, series: null, tasks: [], selectedTasks: new Set(), pollTimer: null };
function notice(message, kind = 'error') { const node = $('#notice'); node.textContent = message || ''; node.hidden = !message; node.className = `notice${kind === 'info' ? ' info' : ''}`; }
function setConnected(value) { $('#connection-state').textContent = value ? '本机 Node 服务已连接' : '等待启动本机服务'; $('#connection-panel').hidden = value; }
async function connectBackend() {
  $('#start-service').disabled = true; $('#start-service').textContent = '正在启动 Node 服务…';
  try {
    const response = await chrome.runtime.sendMessage({ type: 'ensure-backend' });
    if (!response?.success) throw new Error(response?.error || 'Native Messaging Host 未启动');
    state.backend = response.backend; setConnected(true); notice('本机服务启动成功。', 'info');
    await loadTasks();
  } catch (error) { setConnected(false); notice(`${error.message} 请按 extension/README.md 完成一次性本机 Host 安装。`); }
  finally { $('#start-service').disabled = false; $('#start-service').textContent = '启动／连接本机服务'; }
}
async function request(path, options = {}) {
  if (!state.backend) await connectBackend();
  if (!state.backend) throw new Error('本机 Node 服务未连接');
  const response = await fetch(`${state.backend.api}${path}`, { ...options, headers: { Authorization: `Bearer ${state.backend.token}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers }, cache: 'no-store', credentials: 'omit', redirect: 'error' });
  const data = (response.headers.get('content-type') || '').includes('application/json') ? await response.json() : null;
  if (!response.ok || data?.success === false) throw new Error(data?.error || `请求失败（HTTP ${response.status}）`);
  return data;
}
function showView(name) { document.querySelectorAll('.tab').forEach(button => button.classList.toggle('active', button.dataset.view === name)); $('#view-search').hidden = name !== 'search'; $('#view-tasks').hidden = name !== 'tasks'; if (name === 'tasks') loadTasks(); }
function empty(container, text) { container.replaceChildren(); const p = document.createElement('p'); p.className = 'empty'; p.textContent = text; container.append(p); }
async function search(event) {
  event.preventDefault(); const query = $('#query').value.trim(); if (!query) return;
  const results = $('#search-results'); empty(results, '正在搜索…'); $('#series-panel').hidden = true;
  try { const data = await request(`/api/search?q=${encodeURIComponent(query)}`); results.replaceChildren();
    if (!data.results?.length) return empty(results, '没有找到结果。');
    for (const item of data.results) { const card = document.createElement('article'); card.className = 'result-card'; const title = document.createElement('span'); title.className = 'result-title'; title.textContent = item.series_title || '未命名短剧'; const open = document.createElement('button'); open.type = 'button'; open.className = 'quiet'; open.textContent = '��看分集'; open.addEventListener('click', () => loadSeries(item.series_id)); card.append(title, open); results.append(card); }
  } catch (error) { empty(results, error.message); }
}
async function loadSeries(id) {
  $('#series-panel').hidden = false; $('#series-title').textContent = '正在读取目录…'; $('#episodes').replaceChildren(); state.series = null;
  try { const data = await request(`/api/series/${encodeURIComponent(id)}`); const series = data.series; if (!Array.isArray(series?.episodes)) throw new Error('服务返回的分集目录格式无效'); state.series = series; $('#series-title').textContent = series.series_title || '未命名短剧';
    for (const episode of series.episodes) { const label = document.createElement('label'); label.className = 'episode'; const check = document.createElement('input'); check.type = 'checkbox'; check.value = String(episode.vid); check.checked = true; const text = document.createElement('span'); text.textContent = `第${episode.vid_index || '?'}集${episode.title ? ` · ${episode.title}` : ''}`; label.append(check, text); $('#episodes').append(label); }
  } catch (error) { $('#series-title').textContent = '读取失败'; notice(error.message); }
}
async function downloadSelected() {
  if (!state.series) return; const episodeIds = [...$('#episodes').querySelectorAll('input:checked')].map(input => input.value); if (!episodeIds.length) return notice('请至少选择一集。');
  const button = $('#download-selected'); button.disabled = true;
  try { await request('/api/downloads', { method: 'POST', body: JSON.stringify({ seriesId: String(state.series.series_id), episodeIds, quality: $('#quality').value }) }); notice(`已提交 ${episodeIds.length} 集到本机下载队列。`, 'info'); loadTasks(); }
  catch (error) { notice(error.message); } finally { button.disabled = false; }
}
async function loadTasks() { if (!state.backend) return; try { const data = await request('/api/tasks'); state.tasks = data.tasks || []; renderTasks(); } catch (error) { notice(error.message); } }
function actionButton(parent, title, action) { const button = document.createElement('button'); button.type = 'button'; button.className = 'quiet'; button.textContent = title; button.addEventListener('click', action); parent.append(button); }
function renderTasks() {
  const list = $('#tasks-list'); list.replaceChildren(); if (!state.tasks.length) { empty(list, '还没有任务。可以先搜索短剧并选择分集下载。'); return; }
  for (const task of state.tasks) { const card = document.createElement('article'); card.className = 'task-card'; const row = document.createElement('div'); row.className = 'task-title-row'; const copy = document.createElement('div'); copy.className = 'task-copy'; const title = document.createElement('div'); title.className = 'task-title'; title.textContent = `${task.seriesTitle || '未命名短剧'}${task.type === 'download' ? ` · 第${task.episodeIndex || '?'}集` : ' · 合并文件'}`; const sub = document.createElement('div'); sub.className = 'task-sub'; sub.textContent = task.error || `${Math.round(task.progress || 0)}%`; copy.append(title, sub); row.append(copy); const status = document.createElement('span'); status.className = `status ${task.status}`; status.textContent = STATUS_LABELS[task.status] || task.status; row.append(status); card.append(row);
    const progress = document.createElement('div'); progress.className = 'progress'; const fill = document.createElement('span'); fill.style.width = `${Math.max(0, Math.min(100, Number(task.progress) || 0))}%`; progress.append(fill); card.append(progress); const actions = document.createElement('div'); actions.className = 'task-actions';
    if (task.status === 'completed' && task.type === 'download') { const check = document.createElement('input'); check.type = 'checkbox'; check.className = 'merge-check'; check.title = '选择合并'; check.checked = state.selectedTasks.has(task.id); check.addEventListener('change', () => check.checked ? state.selectedTasks.add(task.id) : state.selectedTasks.delete(task.id)); actions.append(check); actionButton(actions, '保存视频', () => saveTask(task.id)); }
    if (['queued', 'running'].includes(task.status)) actionButton(actions, '取消', () => taskAction(task.id, 'cancel'));
    if (['failed', 'cancelled', 'interrupted'].includes(task.status)) actionButton(actions, '重试', () => taskAction(task.id, 'retry'));
    card.append(actions); list.append(card);
  }
}
async function taskAction(id, action) { try { await request(`/api/tasks/${encodeURIComponent(id)}/${action}`, { method: 'POST', body: '{}' }); await loadTasks(); } catch (error) { notice(error.message); } }
async function saveTask(taskId) {
  try { const result = await chrome.runtime.sendMessage({ type: 'create-download-link', taskId }); if (!result?.success) throw new Error(result?.error || '无法准备视频下载'); await chrome.downloads.download({ url: result.url, filename: `hongguo-${taskId}.mp4`, saveAs: true }); notice('Chrome 已开始保存视频。', 'info'); }
  catch (error) { notice(error.message); }
}
async function mergeSelected() {
  const taskIds = [...state.selectedTasks].filter(id => state.tasks.some(task => task.id === id && task.status === 'completed' && task.type === 'download')); if (taskIds.length < 2) return notice('请至少勾选两集已完成的视频。');
  try { await request('/api/merge', { method: 'POST', body: JSON.stringify({ taskIds }) }); state.selectedTasks.clear(); await loadTasks(); notice('合并任务已加入本机队列。', 'info'); } catch (error) { notice(error.message); }
}
$('#settings-toggle').addEventListener('click', connectBackend);
$('#start-service').addEventListener('click', connectBackend);
$('#search-form').addEventListener('submit', search);
$('#download-selected').addEventListener('click', downloadSelected);
$('#close-series').addEventListener('click', () => { $('#series-panel').hidden = true; state.series = null; });
$('#select-all').addEventListener('click', () => { const inputs = [...$('#episodes').querySelectorAll('input')]; const select = inputs.some(input => !input.checked); inputs.forEach(input => { input.checked = select; }); });
$('#refresh-tasks').addEventListener('click', loadTasks);
$('#merge-selected').addEventListener('click', mergeSelected);
document.querySelectorAll('.tab').forEach(button => button.addEventListener('click', () => showView(button.dataset.view)));
connectBackend();
state.pollTimer = window.setInterval(() => { if (!$('#view-tasks').hidden) loadTasks(); }, 3000);
