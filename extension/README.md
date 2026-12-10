# Chrome 侧边栏

这是一个独立的 Manifest V3 Chrome 扩展，使用 Chrome Side Panel API（Chrome 116+）。它提供短剧搜索、分集目录、下载队列、重试／取消、完成文件保存和同剧分集合并。它不是桌面 Electron 应用的替代构建；浏览器扩展通过本地桥接程序连接现有 Web 服务。

## 前置条件

1. 按 `server/` 的现有说明部署并启动红果 Web 服务，获得至少 32 个字符的 `HONGGUO_TOKEN`。
2. 在运行扩展的电脑上安装 Node.js 22 或更新版本。
3. 启动本机桥接程序（需要本机 Node 进程访问你的 Web 服务）：

   ```sh
   HONGGUO_URL=http://127.0.0.1:3000 HONGGUO_TOKEN='替换为你的令牌' node scripts/chrome-bridge.cjs
   ```

   Windows PowerShell：

   ```powershell
   $env:HONGGUO_URL='http://127.0.0.1:3000'
   $env:HONGGUO_TOKEN='替换为你的令牌'
   node scripts/chrome-bridge.cjs
   ```

   若 Web 服务在其他机器，将 `HONGGUO_URL` 改为该服务的 HTTPS 地址；桥接程序不接受非回环 HTTP 上游，以免明文发送访问令牌。桥接端口固定为 `127.0.0.1:43127`，不监听局域网网卡。

## 安装（开发版／未打包）

1. 打开 `chrome://extensions` 并开启「开发者模式」。
2. 点击「加载已解压的扩展程序」，选择仓库中的 `extension/` 文件夹。
3. 点击工具栏扩展图标打开侧边栏，在右上角设置中粘贴同一个令牌；验证成功后即可搜索和管理任务。

每次修改扩展源文件后，在 `chrome://extensions` 点击扩展卡片的刷新按钮。Node 桥接程序需要保持运行；关闭它不会影响 Web 服务中的持久化任务，但侧边栏操作会暂时不可用。

## 权限与安全边界

- 扩展只声明 `127.0.0.1:43127` 主机权限；不向内容网页注入脚本，也不读取当前标签页。
- 令牌保存在 Chrome `storage.local`，并在扩展到桥接程序、桥接程序到 Web 服务的请求中发送。不要在共享电脑使用或分享令牌。
- 桥接程序只绑定回环接口，校验令牌、限定 API 路由，并为 Chrome 扩展来源处理 CORS。它通过启动环境变量读取上游 URL 和令牌，不写入磁盘或日志。
- 远程 Web 服务请使用 HTTPS。任何已安装扩展或本机恶意软件风险不由此桥接程序消除。
- “保存视频”通过一次性、短时下载链接由 Chrome 流式下载，避免将整部视频读入侧边栏内存。
- 此版本不提供网页注入播放器、下载目录选择、账号登录、移动端或官方平台背书。红果来源是否可用仍取决于上游服务状态和部署端能力。

## 静态检查

```sh
node --test scripts/chrome-bridge.test.cjs
```

这组测试只验证桥接边界与路由，不代表真实红果来源、下载、浏览器安装或播放已通过验收。
