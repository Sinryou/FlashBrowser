
# Flash Browser  (please give us a :star:)

## ⚠️ SECURITY WARNING ⚠️

**This application uses Electron 11.5.0 and Adobe Flash Player, both of which reached end-of-life and are no longer receiving security updates.**
- X
- **Electron 11.5.0**: End-of-support August 2021 (the newest Electron that can still load the Flash plugin) - No security patches available
- **Adobe Flash Player**: EOL January 12, 2021 - No longer supported by Adobe
- **Known Vulnerabilities**: 20 issues reported by `npm audit` (15 moderate, 5 high)

### ✅ Safe Usage Requirements

**ONLY use Flash Browser in these scenarios:**
- Running inside a dedicated Virtual Machine (VM)
- Isolated network segment with no access to sensitive data
- No important accounts or personal information
- Legacy Flash game preservation and archival

**❌ DO NOT:**
- Use for banking, email, or sensitive accounts
- Access production systems or important data
- Run on your main computer without VM isolation
- Enter passwords or personal information

**See [SECURITY.md](SECURITY.md) for complete security information and best practices.**

---

## Setup Instructions

### Prerequisites
- Node.js **22.12 up to 26.0** (LTS 24 recommended - the exact version is in `.nvmrc`). **Node.js 26.1 and newer cannot install Electron 11**: its download script stops after the first two files, still exits with code 0, and `npm start` then fails with "Electron failed to install correctly".
- npm 8.3 or newer (the project uses `overrides` in `package.json`)
- Flash Player plugin files (not included in source code - obtain from previous builds)

### Installation Steps

1. **Download & unzip** the code
2. **Install Node.js** if not already installed
3. **Navigate** to the unzipped folder using command line/terminal
4. **Install dependencies:**
   ```bash
   npm install
   ```
   Note: no extra flags are needed. If npm prints an `EBADENGINE` / "Unsupported engine" warning, your Node.js version is outside the range above.

5. **Run the application:**
   ```bash
   npm run start
   ```

### Flash Player Plugin Files

Flash Player plugin files are **not included** in the source code due to licensing. You can obtain them from:
- Previous Flash Browser releases
- Archived Flash Player distributions
- Your own Flash Player installation backups

Required files by platform:
- **Windows (x64)**: `flashver/pepflashplayer64.dll`
- **Windows (x86)**: `flashver/pepflashplayer32.dll`
- **Linux**: `flashver/libpepflashplayer.so`
- **macOS**: `flashver/PepperFlashPlayer.plugin`

---

## Downloads

A browser dedicating to supporting adobe flash.
Run flash player in browser on:

Windows 10
:link: [Download Installer](https://github.com/Sinryou/FlashBrowser/releases) (86 MB) 

MacOS
:link: [Download Installer](https://github.com/Sinryou/FlashBrowser/releases/tag/v0.2) (268 MB) 

Linux (tested on Ubuntu)
:link: [Download Installer](https://github.com/Sinryou/FlashBrowser/releases/tag/v0.01) ([Run flash on Ubuntu tutorial](https://flash.pm/2021/09/23/run-flash-player-on-linux-ubuntu-with-flashbrowser-in-14-steps/)) 

# How do I use it?

**Start page:** the browser opens on an empty page with a search box. Google is the default search engine; click 百度 or 必应 to switch (the choice is remembered). A URL typed into the box opens directly. The "+" button opens the same page. To open a different page at startup, use the "Set as homepage" button on it; clicking that button with an empty address bar restores this default start page.

How to Enable Adobe Flash Player on Chrome Browser?
How to install flash player browser video:

:movie_camera: Windows:
https://www.youtube.com/watch?v=Cv3umbqlw1g&t=1s

:movie_camera: Mac:
https://www.youtube.com/watch?v=NZFzMEZ9l-Y

<br/>![Capture](https://wethegeek.com/wp-content/uploads/2021/07/Adobe-Flash-Player.png)
<br/>![Captures](https://images-na.ssl-images-amazon.com/images/I/A1p%2BBYQK5BL.png)
<br/>![Captures](https://github.com/Sinryou/FlashBrowser/blob/main/unnamed.png)

You can run it from the command line (ex: FlashBrowser.exe D:\\Achilles.swf ) :


# Socials:
- Twitter: https://twitter.com/BrowserFlash
- Telegram: https://t.me/Flash_EN
- Discord: https://discord.gg/8nR2J7EcrV
- Youtube https://www.youtube.com/@FlashisBack
- e-mail flashblockchain@gmail.com

# Flash Sites:

| Description  | Link |
| ------------- | ------------- |
| Turn based Ninja  | http://ninjasage.id  |
| Game Gallery  | http://coolbuddy.com/  |
| Game Gallery| https://flashstorage.games/ |
| Game Gallery| https://www.friv.cloud/swf/list_swf_file.txt|
| Game Gallery| https://gamaverse.com/|
| Game Gallery| http://fancyplanet.org/|
| Game Gallery| https://itch.io/games/flash |
| Game Gallery| http://mystreous.0fees.net/oyunlar/ |
| Game Gallery| http://www.kanogames.com/play/game/robokill |
| Game Gallery| http://www.stickpage.com |
| Game Gallery| https://dovga.com/games |
| Game Gallery| https://www.siftheadsgames.com/Sift-Heads-Renegade-2.html |
<!---| Game Gallery| http://web.archive.org/web/20140818215300/http://www.nitrome.com/games/bumpbattleroyale/#.U_J11DO286Q |-->



---

## Important Security Notice

⚠️ **This is Alpha Software with End-of-Life Dependencies**

**CRITICAL SECURITY REQUIREMENTS:**
- ✅ **Install and run ONLY in a Virtual Machine (VM)**
- ✅ **Use isolated network with no access to important data**
- ✅ **Do NOT log into any important accounts** (email, banking, social media, etc.)
- ✅ **Do NOT enter passwords or sensitive information**
- ✅ **Do NOT access production systems or valuable data**

**Known Security Issues:**
- Electron 11.5.0 reached end-of-support in August 2021 (no security patches)
- Adobe Flash Player reached end-of-life in January 2021 (no updates)
- 20 known vulnerabilities in dependencies reported by `npm audit` (15 moderate, 5 high, 0 critical) - mostly Electron itself and the build tools
- electron-navigation package is abandoned and depends on a vulnerable `url-regex` with no fixed release

**For complete security information, risk assessment, and best practices, see [SECURITY.md](SECURITY.md)**

**For all changes and updates, see [CHANGELOG.md](CHANGELOG.md)**

---

## License

MIT License — Copyright (c) 2021 DarkAlias, Copyright (c) 2021-2026 radubirsan, Copyright (c) 2026 Sinryou. See [LICENSE](LICENSE).

---

[Download Count](https://hanadigital.github.io/grev/?user=Sinryou&repo=FlashBrowser)

