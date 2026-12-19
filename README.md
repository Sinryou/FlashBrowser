# Flash Browser

> 本项目 fork 自 [radubirsan/FlashBrowser](https://github.com/radubirsan/FlashBrowser)，感谢原作者的工作。

## ⚠️ 安全警告 ⚠️

**本应用使用 Electron 11.5.0 和 Adobe Flash Player，二者均已停止维护（EOL），不再接收安全更新。**
- X
- **Electron 11.5.0**：2021 年 8 月停止支持（这是仍能加载 Flash 插件的最新 Electron 版本）- 没有可用的安全补丁
- **Adobe Flash Player**：2021 年 1 月 12 日停止维护（EOL）- Adobe 已不再提供支持
- **已知漏洞**：`npm audit` 报告了 20 个问题（15 个中危，5 个高危）

### ✅ 安全使用要求

**请仅在以下场景中使用 Flash Browser：**
- 在专用的虚拟机（VM）中运行
- 使用无法访问敏感数据的隔离网段
- 不涉及重要账户或个人信息
- 经典 Flash 游戏的保存与归档

**❌ 请勿：**
- 用于银行、邮箱或其他敏感账户
- 访问生产系统或重要数据
- 在未做虚拟机隔离的主电脑上运行
- 输入密码或个人信息

**完整的安全信息和最佳实践请参阅 [SECURITY.md](SECURITY.md)。**

---

## 安装说明

### 前置条件
- Node.js **22.12 至 26.0**（推荐使用 LTS 24 - 确切版本见 `.nvmrc`）。**Node.js 26.1 及更高版本无法安装 Electron 11**：其下载脚本在下载完前两个文件后就会停止，但退出码仍为 0，随后 `npm start` 会报错 “Electron failed to install correctly”。
- npm 8.3 或更高版本（项目在 `package.json` 中使用了 `overrides`）
- Flash Player 插件文件（不包含在源代码中 - 请从之前的构建版本中获取）

### 安装步骤

1. **下载并解压**源代码
2. **安装 Node.js**（如果尚未安装）
3. 使用命令行/终端**进入**解压后的文件夹
4. **安装依赖：**
   ```bash
   npm install
   ```
   注意：不需要额外的参数。如果 npm 输出 `EBADENGINE` / “Unsupported engine” 警告，说明你的 Node.js 版本超出了上述范围。

5. **运行应用：**
   ```bash
   npm run start
   ```

### Flash Player 插件文件

由于许可限制，Flash Player 插件文件**不包含**在源代码中。你可以通过以下途径获取：
- 之前的 Flash Browser 发行版
- 已归档的 Flash Player 发行包
- 你自己的 Flash Player 安装备份

各平台所需的文件：
- **Windows (x64)**：`flashver/pepflashplayer64.dll`
- **Windows (x86)**：`flashver/pepflashplayer32.dll`
- **Linux**：`flashver/libpepflashplayer.so`
- **macOS**：`flashver/PepperFlashPlayer.plugin`

---

## 下载

一款专注于支持 Adobe Flash 的浏览器。
可在以下系统的浏览器中运行 Flash Player：

Windows 10
:link: [下载安装程序](https://github.com/Sinryou/FlashBrowser/releases) (86 MB)

MacOS
:link: [下载安装程序](https://github.com/Sinryou/FlashBrowser/releases/tag/v0.2) (268 MB)

Linux（已在 Ubuntu 上测试）
:link: [下载安装程序](https://github.com/Sinryou/FlashBrowser/releases/tag/v0.01)（[在 Ubuntu 上运行 Flash 的教程](https://flash.pm/2021/09/23/run-flash-player-on-linux-ubuntu-with-flashbrowser-in-14-steps/)）

# 如何使用？

**起始页**：浏览器启动时会打开一个带搜索框的空白页。默认搜索引擎是 Google；点击“百度”或“必应”可切换（选择会被记住）。在搜索框中输入网址会直接打开该网址。“+”按钮会打开同一个页面。若想在启动时打开其他页面，请使用该页面上的“设为主页”按钮；在地址栏为空时点击该按钮，则会恢复这个默认起始页。

**语言**：设置面板中有语言选择器，支持 English、简体中文和“跟随系统”（自动检测）。所选语言会被保存，并应用到浏览器界面、菜单、对话框、错误页面和起始页。

如何在 Chrome 浏览器上启用 Adobe Flash Player？
如何安装 Flash Player 浏览器（视频）：

:movie_camera: Windows：
https://www.youtube.com/watch?v=Cv3umbqlw1g&t=1s

:movie_camera: Mac：
https://www.youtube.com/watch?v=NZFzMEZ9l-Y

你也可以通过命令行运行它（例如：FlashBrowser.exe D:\\Achilles.swf）：

---

## 重要安全提示

⚠️ **这是依赖项已停止维护的 Alpha 版软件**

**关键安全要求：**
- ✅ **仅在虚拟机（VM）中安装和运行**
- ✅ **使用无法访问重要数据的隔离网络**
- ✅ **不要登录任何重要账户**（邮箱、银行、社交媒体等）
- ✅ **不要输入密码或敏感信息**
- ✅ **不要访问生产系统或有价值的数据**

**已知安全问题：**
- Electron 11.5.0 已于 2021 年 8 月停止支持（没有安全补丁）
- Adobe Flash Player 已于 2021 年 1 月停止维护（没有更新）
- `npm audit` 报告依赖项中存在 20 个已知漏洞（15 个中危，5 个高危，0 个严重）- 主要是 Electron 本身和构建工具
- electron-navigation 包已无人维护，且依赖存在漏洞的 `url-regex`，而后者没有已修复的版本

**完整的安全信息、风险评估和最佳实践，请参阅 [SECURITY.md](SECURITY.md)**

**所有更改和更新，请参阅 [CHANGELOG.md](CHANGELOG.md)**
