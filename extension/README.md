# 红果短剧 Chrome 侧边栏（本机服务版）

Chrome 扩展本身不能直接运行 Node.js，也不能在安装扩展时静默安装本机程序。Chrome 支持 Native Messaging：用户在操作系统中一次性登记 Node Native Messaging Host 后，扩展就能按需启动随项目提供的本机 Node 服务。除 Chrome 本身外，不需要部署或连接外部 Web/NAS 服务；搜索、取源、下载队列与文件存储都在本机运行。

## 开发环境要求

- Chrome 116 或更高版本（Side Panel API）。
- Node.js 22.12 或更高版本。
- 项目依赖已安装：在仓库根目录运行 `npm ci`。
- 桌面媒体组件（FFmpeg、ffprobe、librempeg）按仓库现有服务构建/准备流程安装；服务不能凭空提供未安装的媒体组件。

## 安装与启动

1. 在仓库根目录运行 `npm ci`。
2. 打开 `chrome://extensions`，开启「开发者模式」，点击「加载已解压的扩展程序」，选择 `extension/`。
3. 复制扩展卡片显示的 ID。
4. 在仓库根目录运行一次：

   ```sh
   node scripts/install-chrome-host.cjs <扩展ID>
   ```

   该命令只为当前 Chrome 用户登记本机 Native Messaging Host；不会启动服务器，也不会保存 API 令牌。Node 运行时与仓库路径必须在该用户下保持可用。
5. 在 `chrome://extensions` 重新加载扩展，再点扩展图标打开侧边栏。扩展首次请求时启动 Node Host；Node Host 启动仓库自带的 `server/index.cjs` API 引擎，数据和下载文件保存至当前用户的应用数据目录。关闭侧边栏期间，扩展宿主进程/本机服务会随 Native Messaging 连接生命周期退出；已持久化任务会在下次启动后按服务规则恢复。

Windows/macOS/Linux 都可通过安装脚本登记 Host；此开发安装方案要求 Node、仓库源码与依赖可用。分发免源码的正式安装包仍需另做各平台 Native Host 打包/签名/安装器，不应把“加载未打包扩展”描述成可直接商店安装。

## 功能范围与限制

- 侧边栏提供本机红果搜索、完整目录、画质选择、下载队列、取消/重试、同剧已完成分集合并。
- 「保存视频」由 Native Host 检查已完成任务与文件身份后，签发一次性、120 秒失效的回环下载链接，再调用 Chrome 下载管理器流式保存；不会把大视频整体载入侧边栏内存。
- 不需要外置数据库、Docker、远端 API 服务、登录令牌或手工启动一个 Web 服务。服务数据只存本机；内容来源服务本身仍是短剧数据/媒体的来源。
- 可用来源、取源、播放和媒体编解码限制与现有 Node 服务相同；浏览器扩展尚未经过真实来源下载和 Chrome 实机验收，不宣称功能验收通过。
- 本扩展没有偷偷调用当前网页、注入脚本、读取标签页或申请任意站点权限。

## 重新加载与移除

修改扩展源文件后，在 `chrome://extensions` 点扩展刷新。要撤销 Native Host 注册，可删除对应系统位置的 `io.github.weijuer.hongguo_drama.json`，Windows 删除注册表项 `HKCU\Software\Google\Chrome\NativeMessagingHosts\io.github.weijuer.hongguo_drama`；再从扩展页面移除扩展。用户数据目录不会随移除自动删除。
