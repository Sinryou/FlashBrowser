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

**起始页**：浏览器启动时会打开一个带搜索框的页面。默认搜索引擎是 Google，点击“百度”或“必应”可切换，选择会被记住。在搜索框中输入网址会直接打开该网址，输入本地路径会打开对应的文件（见下文“地址栏”）。“+”按钮会打开同一个页面。若想在启动时打开其他页面，请使用工具栏上的“主页”按钮（见下文）。

**地址栏**：输入网址直接打开。不带协议的主机名按 `http://` 打开（许多 Flash 站点没有 https），本地路径打开为本地文件：Windows 上的盘符路径（如 `C:\Games\Achilles.swf`、`D:/Games`，包括资源管理器“复制文件地址”得到的带引号形式）和网络共享路径（如 `\\nas\share\a.swf`），以及 Linux 和 macOS 上以 `/` 或 `~/` 开头的路径；路径不会被交给搜索引擎。其他内容作为搜索词交给当前选中的搜索引擎。输入的内容匹配某个收藏时会自动补全。

**标签页**：在标签页上右键可以新建标签页、重新加载、复制该标签页、关闭它，或关闭其他 / 右侧的标签页；在标签栏的空白处右键则新建标签页。

**收藏与书签栏**：地址栏右侧的星形按钮收藏或取消收藏当前页面。收藏会显示在工具栏下方的书签栏里，在书签栏空白处右键可以添加收藏或隐藏书签栏，在某个收藏上右键可以修改别名、调整顺序或删除。设置页的“收藏夹”中也可以修改别名、移除单个收藏或「全部清除」（「全部清除」会先要求确认）。

**主页**：点击工具栏的主页按钮，会把地址栏中的页面设为主页；地址栏为空时点击，则恢复默认起始页。

**广告拦截**：默认关闭，在“设置 → 隐私和安全”中开启。首次开启需要联网下载过滤规则，之后规则会缓存在本地并每天在后台更新。

**主题与语言**：主题默认“跟随系统”，随系统的亮色/暗色外观切换（系统没有报告暗色时为亮色），也可以固定为亮色或暗色。Windows 和 macOS 上，运行中切换系统外观会立即生效；Linux 上跟随的是 GTK 主题（桌面没有使用深色 GTK 主题时显示为亮色），切换后要重新启动浏览器才生效。语言可选 English、简体中文或“跟随系统”（自动检测）。选择会被保存，并应用到浏览器界面、菜单、对话框、错误页面和起始页。

**其他按钮**：保存 SWF 会下载当前标签页中的主 SWF 文件；静音按钮只作用于当前标签页；全屏按钮与 `F11` 相同。

**下载**：有文件在下载时，工具栏上会出现一个下载按钮，显示正在下载的数量，点击可展开或收起下载面板；面板在开始下载时自动打开，列出每个文件的名字、进度和速度，可以单独取消，也可以“全部取消”。面板用 `Esc` 或点击其他位置关闭，下载照常进行；任务栏图标显示所有下载的总体进度。不保留下载历史：下载完成后条目显示“已完成”，片刻后消失；关闭浏览器时未完成的下载会被取消，未完成的文件一并删除。“保存 SWF”下载的文件在完成前带 `.part` 后缀，完成后改为最终文件名；网页自己发起的下载会先弹出保存对话框，选择位置期间在面板中显示为“等待选择保存位置…”。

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

**命令行**：把 SWF 文件的路径或指向 SWF 的网址作为参数传入，会在新标签页中打开它，例如 `FlashBrowser.exe D:\Achilles.swf`。应用已经在运行时，文件会交给现有的窗口。

**浏览器标识**：网页看到的 User-Agent 与 Chrome 87 一致（UA 缩减后的格式，例如 Linux 上是 `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/87.0.0.0 Safari/537.36`），不包含 Electron 字样，以免 Flash 站点把它当成不支持的浏览器。

**现代网页兼容**：为了让 Chromium 87 能正常打开使用较新前端工具构建的页面，浏览器会向每个网页注入少量较新的 JavaScript API（如 `Object.hasOwn`、`Array.prototype.at`、`Promise.withResolvers` 等），解开样式表中的 `@layer` 包装，并把常见的现代 CSS 降级为旧浏览器可用的形式（如 `oklch()` 颜色转 sRGB、`color-mix()` 透明度、Tailwind 4 暗色变体选择器、`space-y`/`divide` 的 `:where()` 包装、`dvh`/`svh` 单位和 `translate` 工具类），同时支持页面里的简单 Import Map；升级到包含此兼容层的版本后首次启动会刷新一次页面缓存，避免继续使用旧缓存中的原始样式表或脚本。

**Linux 桌面快捷方式**：首次运行打包的 AppImage 时，会在 `~/.local/share/applications/` 创建 `FlashBrowser.desktop`，并在 `~/.local/share/icons/hicolor/512x512/apps/` 安装应用图标，同时刷新图标缓存与桌面数据库。只有带本应用所有权标记的 `FlashBrowser.desktop` 会在后续启动时更新，更新时同步更新同名图标文件；其他已存在的同名文件不会被修改或覆盖。

## 开发

### 前置条件

- Node.js **22.12 至 26.0**（推荐使用 LTS 24，确切版本见 `.nvmrc`）。**Node.js 26.1 及更高版本无法安装 Electron 11**：其下载脚本在下载完前两个文件后就会停止，但退出码仍为 0，随后 `npm start` 会报错 “Electron failed to install correctly”。
- npm 8.3 或更高版本（项目在 `package.json` 中使用了 `overrides`）

### 安装与运行

```bash
npm install
npm run start
```

`npm install` 不需要额外的参数。如果 npm 输出 `EBADENGINE` / “Unsupported engine” 警告，说明你的 Node.js 版本超出了上述范围。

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
│   ├── web-compat.js            现代网页兼容：解开 CSS @layer、降级现代 CSS/颜色、支持简单 Import Map 并处理缓存刷新
│   ├── adblock.js               广告拦截引擎的加载与开关
│   ├── menu.js                  应用菜单与页面右键菜单
│   ├── shortcuts.js             键盘快捷键
│   ├── flash-plugin.js          Flash 插件的路径与运行参数
│   ├── flashversion.js          从插件文件读取版本号
│   ├── desktop-integration.js   Linux AppImage 首次运行的桌面快捷方式与图标安装
│   ├── user-agent.js            网页看到的浏览器标识：Chrome 87 的缩减格式 User-Agent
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
