# <img src="resources/icon.png" width="25" height="25" alt="icon" /> Flash Browser

> 本项目 fork 自 [radubirsan/FlashBrowser](https://github.com/radubirsan/FlashBrowser)，感谢原作者的工作。

一款专门用来运行 Adobe Flash 内容（尤其是 Flash 网页游戏）的浏览器，基于 Electron 11.5.0——这是仍能加载 Flash 插件的最后一个 Electron 版本。支持 Linux、Windows 10 和 macOS。

## 软件界面

<img src="Interface.png" width="500" alt="Windows 界面">

## ⚠️ 安全警告

**本应用使用 Electron 11.5.0 和 Adobe Flash Player，二者均已停止维护（EOL），不再接收安全更新。**

- **Electron 11.5.0**：2021 年 8 月停止支持（这是仍能加载 Flash 插件的最新 Electron 版本），没有可用的安全补丁
- **Adobe Flash Player**：2021 年 1 月 12 日停止维护（EOL），Adobe 已不再提供支持
- **依赖漏洞**：`npm audit` 报告的已知漏洞主要是 Electron 本身和构建工具，统计见 [SECURITY.md](SECURITY.md)
- **降低隔离性的运行参数**：为了加载 Flash 插件，应用关闭了沙箱等保护，完整清单和原因见 [SECURITY.md](SECURITY.md)

**请仅在以下场景中使用 Flash Browser：**

- 在专用的虚拟机（VM）中运行
- 使用无法访问敏感数据的隔离网段
- 经典 Flash 游戏的保存与归档
- 不涉及重要账户或个人信息

**请勿：**

- 用于银行、邮箱或其他重要账户
- 访问生产系统或重要数据
- 在未做虚拟机隔离的主电脑上运行
- 输入密码或个人信息

完整的安全信息、风险评估和最佳实践请参阅 [SECURITY.md](SECURITY.md)。所有更改和更新见 [CHANGELOG.md](CHANGELOG.md)。

## 下载

在 [Releases](https://github.com/Sinryou/FlashBrowser/releases) 页面下载。

- **Linux（x64）**：AppImage，已在 Ubuntu 和 Fedora 上测试。
- **Windows（x64）**：NSIS 安装包。
- **macOS（x64）**：DMG 安装包。

## 使用

**起始页**：启动时打开带搜索框的起始页，默认 Google，可切换百度或必应并记住选择。输入网址直接打开，输入本地路径打开对应文件，其他内容作为搜索词；“+”按钮也打开该页。工具栏“主页”按钮把当前地址设为首页，地址栏为空时恢复默认起始页。

**地址栏**：网址直接打开，不带协议的主机名按 `http://` 处理；本地路径（Windows 盘符路径与网络共享路径、Linux/macOS 的 `/` 或 `~/` 路径，支持资源管理器“复制文件地址”的带引号形式）直接打开为本地文件；其他内容交给当前搜索引擎。匹配收藏时会自动补全。

**标签页**：在标签页上右键可新建、重新加载、复制、关闭，或关闭其他 / 右侧标签页；在标签栏空白处右键可新建标签页。

**收藏与书签栏**：地址栏右侧星形按钮收藏或取消收藏，收藏显示在书签栏。在书签栏空白处右键可添加收藏或隐藏书签栏，在收藏上右键可修改别名、调整顺序或删除；设置页“收藏夹”中也可修改别名、移除单个收藏或全部清除（需确认）。

**广告拦截**：默认关闭，可在“设置 → 隐私和安全”中开启。首次开启需联网下载过滤规则，之后缓存到本地并每天后台更新。

**主题与语言**：主题默认跟随系统，也可固定为亮色或暗色；Windows/macOS 上切换系统外观立即生效，Linux 跟随 GTK 主题，切换后需重启。语言可选 English、简体中文或跟随系统，应用于界面、菜单、对话框、错误页面和起始页。

**其他按钮**：保存 SWF 下载当前标签页的主 SWF 文件；静音只作用于当前标签页；全屏与 `F11` 相同。

**下载**：下载时工具栏显示下载按钮和数量，点击可展开或收起下载面板；面板显示文件名、进度和速度，支持取消单个或全部下载，开始下载时自动展开。面板用 `Esc` 或点击其他位置关闭，下载继续；任务栏图标显示总体进度。不保留下载历史，完成后条目短暂显示“已完成”；关闭浏览器会取消未完成下载并删除未完成文件。“保存 SWF”在完成前带 `.part` 后缀；网页发起的下载会弹出保存对话框，选择前显示“等待选择保存位置…”。

**快捷键**（macOS 上 Ctrl 对应 Cmd）：

| 快捷键 | 作用 |
| --- | --- |
| `Ctrl+T` / `Ctrl+W` | 新建 / 关闭标签页 |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | 下一个 / 上一个标签页 |
| `Ctrl+L` | 选中地址栏 |
| `Ctrl+R` / `F5` | 刷新页面 |
| `Alt+←` / `Alt+→` | 后退 / 前进 |
| `Ctrl+F` | 页内查找 |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | 放大 / 缩小 / 重置页面缩放（25% 到 500%） |
| `Ctrl+Shift+I` / `F12` | 打开当前页面的开发者工具 |
| `F11` / `Esc` | 进入或退出全屏 / 退出全屏（`Esc` 也关闭下载面板、菜单和对话框） |
| `Ctrl+Shift+F10` | 清除缓存并重启（会先确认） |
| `Ctrl+Shift+Q` | 新建标签页（保留的旧快捷键） |

**命令行**：传入 SWF 文件路径或指向 SWF 的网址会在新标签页打开，例如 `FlashBrowser.exe D:\Achilles.swf`；应用已运行时交给现有窗口。

**浏览器标识**：User-Agent 与 Chrome 87 一致（缩减格式），不含 Electron 字样，避免 Flash 站点误判。

**现代网页兼容**：为 Chromium 87 注入常用现代 JavaScript API（如 `Object.hasOwn`、`Array.prototype.at`、`Promise.withResolvers` 等），转换 `@layer`、`oklch()`、`color-mix()`、`dvh`/`svh`、媒体查询范围语法（如 `width>=768px`）、`:is()`/`:where()`/`:not()` 选择器和常见 `@container` 查询等现代 CSS，支持简单的 Import Map（含跨域模块脚本），并降级类静态初始化块 `static {}`；GitHub 仓库页等现代页面可正常加载匿名数据并保持排版，升级后首次启动会刷新一次页面缓存。该兼容层默认关闭；可在设置的“常规”中开启（重启后生效，不影响 Flash 兼容）；切换模式时也会刷新一次页面缓存。

**Linux 桌面快捷方式**：首次运行 AppImage 时创建 `~/.local/share/applications/FlashBrowser.desktop` 并安装图标、刷新相关缓存；后续只更新带应用所有权标记的快捷方式及其图标，不覆盖其他同名文件。

## 开发

### 前置条件

- Node.js **22.13 至 22.x，或 24.0 至 26.0**（推荐使用 LTS 24，确切版本见 `.nvmrc`）。**Node.js 26.1 及更高版本无法安装 Electron 11**：其下载脚本在下载完前两个文件后就会停止，但退出码仍为 0，随后 `npm start` 会报错 “Electron failed to install correctly”。
- npm 8.3 或更高版本（项目在 `package.json` 中使用了 `overrides`）

### 安装与运行

```bash
npm install
npm run start
```

`npm install` 不需要额外的参数。如果 npm 输出 `EBADENGINE` / “Unsupported engine” 警告，说明你的 Node.js 版本超出了上述范围。

`package.json` 里的两条 `overrides` 都不能删：

- `electron-navigation` 声明依赖旧版 `electron`（`^1.8.6`）。在 Electron 进程里 `require('electron')` 得到的是 Electron 内置模块，从不读取 `node_modules/electron`，所以这条 override 把它换成空壳包 `noop2`：既不会另外安装一份 Electron，也不会把 `electron` 包自带的安装工具链（`lodash`、`got` 等）当作生产依赖打进应用。
- `@cliqz/adblocker-electron` 声明的 peer 范围是 `electron >11`，这条 override 让它在 Electron 11 上通过安装，无需 `--legacy-peer-deps`。

### 目录结构

```
src/
├── main/                  主进程
│   ├── index.js                 启动顺序，以及把下面各模块装配起来
│   ├── browser-window.js        窗口的创建、状态保存与全屏
│   ├── preferences.js           偏好设置与收藏的读写、变更事件
│   ├── ipc.js                   界面与主进程之间的全部 IPC
│   ├── favicon.js               通过 guest 会话代理拉取、校验并转换标签页 Favicon
│   ├── downloads.js             所有下载的统一管理：进度列表、保存位置、取消，以及退出前的清理
│   ├── web-request.js           请求处理：记录页面里的 SWF（供“保存 SWF”）与回退 CSP
│   ├── header-utils.js          不区分大小写地读取 Electron 的响应头，供 web-request.js 与 favicon.js 使用
│   ├── web-compat/              现代网页兼容：index.js 是入口并处理缓存刷新，其余模块各管一块
│   │   ├── interceptor.js       通过 DevTools 协议拦截并改写文档、样式表和脚本的响应
│   │   ├── stylesheet.js        样式表改写流程与 HTML 内联样式
│   │   ├── css-tokens.js        CSS 扫描基元：跳过注释/字符串/转义、匹配括号、按块遍历
│   │   ├── css-layers.js        解开 CSS @layer
│   │   ├── css-selectors.js     降级 :is()/:where()/:not() 与 Tailwind 的选择器
│   │   ├── css-values.js        颜色函数、视口单位与 translate 的回退
│   │   ├── css-queries.js       媒体查询范围语法与 @container
│   │   ├── import-maps.js       Import Map 解析与裸说明符改写
│   │   └── static-blocks.js     类静态初始化块降级
│   ├── adblock.js               广告拦截引擎的加载与开关
│   ├── menu.js                  应用菜单
│   ├── context-menu.js          浏览器界面与网页的自定义右键菜单及其动作
│   ├── confirm-dialog.js        需要用户确认的操作对话框（取消即放弃），供 ipc.js 与 shortcuts.js 使用
│   ├── shortcuts.js             键盘快捷键
│   ├── flash-plugin.js          Flash 插件的路径与运行参数
│   ├── flashversion.js          从插件文件读取版本号
│   ├── desktop-integration.js   Linux AppImage 首次运行的桌面快捷方式与图标安装
│   ├── user-agent.js            网页看到的浏览器标识：Chrome 87 的缩减格式 User-Agent
│   ├── atomic-file.js           先写临时文件再改名的原子写入，供 store.js、adblock.js、desktop-integration.js 使用
│   └── store.js                 用户数据目录里 JSON 文件的读写
├── preload/               注入到每个网页的兼容脚本：flash-compat.js（Flash 兼容）与 web-compat.js（现代 JS API 补丁）
├── renderer/              浏览器界面
│   ├── browser.html             界面的标记
│   ├── boot.js                  界面页面唯一的脚本：加载 lib/index.js
│   ├── startpage.html           起始页
│   ├── lib/                     界面逻辑：index.js 是入口，其余模块各管一块功能
│   ├── styles/                  theme.css 主题变量、browser.css 界面框架、downloads.css 下载面板、settings.css 设置页、overlays.css 通用右键菜单与弹窗
│   └── assets/icons/            界面图标
└── shared/                共用模块：本地化词典 locales.js、URL 工具 url-utils.js
flashver/                 随应用打包的 Flash Player 插件
resources/                应用图标
```

界面页面开启了 Node.js 集成，`lib/` 下的模块用 `require` 直接加载；页面带有 Content Security Policy，只运行自身的脚本文件，内联脚本、远程脚本和 `eval` 都不会执行。除 `focus-trap.js` 在加载时监听全局 `keydown` 外，其余模块被加载时不做任何事，一律由 `index.js` 按顺序初始化。

### Flash Player 插件文件

`flashver/` 目录带有随应用打包的 Flash Player 插件，只有 64 位版本，均使用 [FlashPatch](https://github.com/darktohka/FlashPatch) 的补丁绕过禁用：

- **Windows (x64)**：`flashver/pepflashplayer.dll`（34.0.0.376）
- **Linux (x64)**：`flashver/libpepflashplayer.so`（34.0.0.137）
- **macOS**：`flashver/PepperFlashPlayer.plugin`（34.0.0.376）

浏览器向网页报告的版本号在启动时从插件文件中读取（`flashversion.js`）。

### 检查与构建

- `npm run lint`：运行 ESLint，CI 也会执行。
- `npm run buildLinux`：构建 Linux AppImage，输出在 `release/`。
- `npm run build`：为当前系统构建。
- `npm run buildWin` / `npm run buildMac`：构建 Windows（NSIS）/ macOS（DMG）安装包。
