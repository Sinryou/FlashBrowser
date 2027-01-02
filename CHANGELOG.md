# Changelog

All notable changes to FlashBrowser will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.5] - 2027-01-02

### Changed

- The macOS Flash plugin `flashver/PepperFlashPlayer.plugin` is updated to the official `34.0.0.388` build, patched with the matching FlashPatch checks and re-signed ad-hoc. The macOS version in `flashversion.js`, the README and SECURITY.md now names `34.0.0.388`.
- The Windows Flash plugin `flashver/pepflashplayer.dll` is updated to the official `34.0.0.388` build, patched with the FlashPatch checks adapted to the shifted offsets of the new binary. The Windows fallback version in `flashversion.js` and the Windows version in README.md and SECURITY.md now name `34.0.0.388`.

## [1.0.4] - 2027-01-01

### Added

- A "Modern web compatibility" switch in the settings (General) controls whether the modern-page compatibility layer applies to web pages. It is enabled by default and takes effect after a restart, reusing the existing confirmed restart flow (which also clears the cache so responses match the selected mode). Flash compatibility stays enabled regardless of the switch.
- An About section in the settings shows the app icon, browser version, the MIT License and copyright notice, and a repository row naming the current maintainer (Sinryou) with a link that opens the repository in a new tab.

### Changed

- The right-click menus of web pages and of the browser UI's text fields (including the address bar) now use the same custom themed menu as the bookmarks bar and the tab strip instead of native menus. The menu actions (open link in new tab, search, cut/copy/paste/select all, spelling, save/copy image, copy link, inspect) and the guards for local-file links keep working; guest page menus are positioned at the cursor and close on navigation, tab close, key press, blur, or an outside click.
- Internal cleanup: the web compatibility layer (`src/main/web-compat.js`, about 1,800 lines) is split into the modules of `src/main/web-compat/`: response interception, the stylesheet pipeline, CSS scanning primitives, cascade layers, selectors, values, queries, import maps, and class static blocks. What is rewritten does not change, so the page cache is not refreshed again.
- Internal cleanup in the same layer: the selector scanners share one helper for the characters that end a compound selector (whitespace, combinators, commas) and use the identifier scanner for type selectors instead of a copy of it, and the response handler reads a body and answers a request through one pair of helpers instead of repeating the charset check, body fetch, and continue/fulfill branching for documents, stylesheets, and scripts.
- Internal cleanup: the five places that wrote a file through a temporary file and a rename (the preferences store, synchronously and deferred, the ad blocker cache, the Linux desktop entry, and its icon) share `src/main/atomic-file.js`. The temporary file now gets a name of its own per write, so the synchronous and the deferred writer of the store can no longer share one; what ends up on disk does not change.
- Internal cleanup: the confirmation dialogs of "Clear all favorites" and "Clear cache and restart" (`src/main/confirm-dialog.js`) share one helper for showing the box, taking the answer, and handling a box that cannot be shown.
- Documentation: the README directory tree lists `header-utils.js` and the new modules, and comments that had fallen behind the code were corrected — the header of the web compatibility layer counted two kinds of rewritten features where there are three, the comment on `isHttpUrl()` in `url-utils.js` described `normalizeAllowedAddress()` instead, and the window options said that only `electron-navigation` needs the remote module, which the window controls use as well.
- The web compatibility layer now converts modern media-query range syntax (such as `width>=768px` and `width<=calc(48rem - .02px)`), `resolution>=...`, lowers general `:is()`/`:where()` selectors and compound/list `:not()` selectors to forms Chromium 87 accepts, and approximates common `@container` rules with viewport media queries. GitHub repository pages such as `https://github.com/Sinryou/FlashBrowser` keep their desktop and mobile layout; the one-time page cache refresh runs again for stylesheets cached before this change.
- Anonymous loading of GitHub repository data now works as well: Import Map rewriting also applies to cross-origin asset scripts (GitHub serves its modules from `github.githubassets.com`), and class static initialization blocks (`static {}`) are lowered to static field initializers so Chromium 87 can execute modules such as `core`, `codespaces`, `repositories` and `react-core`. File commit summaries, relative times and sidebar data (Releases, Packages, Contributors) load instead of remaining skeleton placeholders. Login and account actions are not added; the cache version is bumped so previously cached scripts are fetched again.
- Clicking same-origin links on GitHub now performs a normal full-document navigation instead of GitHub's client-side/Turbo navigation, which stalled in Chromium 87 after changing the URL because GitHub's router uses CSS4 selector lists such as `:not([a], [b])` and `:modal` through DOM APIs. In-page Releases and release tag links now load like directly opened URLs; modifier/middle clicks, new-tab targets, downloads, external links and same-document hash links keep their native behavior.
- Packaging: the install tooling of the npm `electron` package (`lodash`, `@electron/get`, `got`, `global-agent` and 78 more packages, about 2.3 MB) is no longer shipped in the app. `electron-navigation` declares a dependency on `electron ^1.8.6`, and the `overrides` entry used to point it at the project's `electron`; electron-builder takes every declared dependency of a production package for a production dependency, so the tooling ended up in `app.asar`. The override now points it at the empty placeholder package `noop2`: inside Electron, `require('electron')` resolves to the built-in module and never reads `node_modules/electron`. `app.asar` shrinks from about 6.1 MB to 3.8 MB.
- Development: ESLint and `@eslint/js` move from 9.39.5 to 10.17.0 and `globals` from 16.5.0 to 17.15.1 (`eslint-plugin-html` 8.2.1 keeps linting the inline scripts). The `recommended` preset of ESLint 10 adds `no-useless-assignment`, which found three initial values that were always overwritten before being read — `currentUrl` in `canOpenLink()` of `src/main/context-menu.js`, `currentUrl` in the tab title fallback of `src/renderer/lib/navigation.js`, and `index` at the end-of-input exit of `unwrapCssLayers()` in `src/main/web-compat/css-layers.js`; they are removed without changing behavior. ESLint 10 requires Node.js `^20.19.0 || ^22.13.0 || >=24`, so the `engines` range becomes `^22.13.0 || >=24.0.0 <26.1.0` (22.12 and 23.x are no longer accepted). Documentation: the `npm audit` figure in SECURITY.md is refreshed (19: 11 moderate, 8 high, 0 critical).
- Development: `no-restricted-syntax` in the ESLint config rejects the three ES2022 constructs that `ecmaVersion: 2022` accepts but the V8 8.7 of Electron 11 cannot run — `static {}` blocks, `#field in object`, and the `/d` regular-expression flag — so the lint run reports them instead of a `SyntaxError` when the module loads. Class fields and private methods, which Chromium 87 supports, stay allowed.
- The web compatibility layer parses page scripts for class static blocks with the newest grammar acorn supports instead of ES2022. Scripts that mix `static {}` with newer syntax (a `/v` regular expression, regular-expression modifiers, `using` declarations, import attributes) are lowered as well instead of being left alone because acorn could not parse them. Such pages still need that other syntax to run on Chromium 87, so nothing visible changes yet.
- Packaging: the alternative builds that nothing loads are excluded from the package as well — the ESM build of `acorn`, the UMD, ESM and CJS browser bundles of `tldts-experimental`, and the UMD bundles of the `@cliqz/adblocker*` packages, about 650 KB in total. The CommonJS entry files stay; a packaged build with these settings was started with the ad blocker enabled and fetched its filter lists. `app.asar` is now about 3.1 MB (6.1 MB before the two packaging changes).

### Fixed

- The "Select All" item of the web page context menu now selects the page content again: Electron 11's `webContents.selectAll()` did not execute the editing command on a guest webview, so the menu runs it in the page. The web page context menu now groups its items with separators only between non-empty sections (spelling, text/editing, link, image and inspect), with Select All always in the first section; Select All is also offered in page menus on macOS.

### Removed

- The `electron-context-menu` dependency; the page and UI context menus are now built by `src/main/context-menu.js` and rendered by the browser UI.
- Dead code in the start page: the search engine was still read from and written to `localStorage`, although the browser always passes the engine of the settings in the URL of the start page and takes the choice back through the URL fragment, so that code never ran.

## [1.0.3] - 2026-12-31

### Changed

- Internal cleanup: the browser UI shares its active-webview lookup and tab/local-title helpers, the main process shares case-insensitive response-header and URL scheme helpers, and the web compatibility layer uses one CSS token-skipping helper across its scanners.

### Fixed

- Starting the packaged Windows build from Explorer no longer flashes a console window when a Flash page loads for the first time. Flash Player's unsandboxed plugin runs `%COMSPEC% /c echo NOT SANDBOXED`; `COMSPEC` is now pointed at an existing non-executable file so that spawn fails without falling back to `cmd.exe`.
- The web compatibility layer now decodes intercepted UTF-8 response bodies once instead of decoding them twice, preserving a leading byte order mark in the returned text.
- CSS `@layer` preludes that contain comments or escaped characters are now handled correctly when unwrapping cascade layers.

## [1.0.2] - 2026-12-29

### Added

- Compatibility layer for modern pages running in Chromium 87: guest pages get polyfills for newer JavaScript APIs (`Object.hasOwn`, `Array.prototype.at`, `Promise.withResolvers`, and related ES2021+ methods), CSS cascade layers (`@layer`) are unwrapped, modern CSS gets old-browser fallbacks (`oklch()` colors are converted to sRGB, `color-mix()` opacity utilities keep their alpha through RGB companion custom properties, both Tailwind CSS 4 dark-variant selector forms (including pseudo-class suffixes), `space-x`/`space-y`/`divide` `:where()` wrappers (including responsive variants), `dvh`/`svh` viewport units and the `translate` utility are lowered), and simple import maps declared in a document are resolved before module scripts run. Pages built with modern tools such as Tailwind CSS 4 and Nuxt/Vite, including BrowserInsight, BrowserScan and DevKitLab, now keep their styles and scripts.
- The page cache is refreshed once after this compatibility layer is introduced or updated, so stylesheets and scripts cached by an older version are fetched through it again.

### Changed

- Closing any tab (including clicking a tab's close button or closing tabs via the tab context menu) now also closes the settings overlay when it is open.

### Fixed

- Local file tabs opened via `openFileInNewTab` now keep updating their title when the page reports one (or when navigating to another page or switching UI language) instead of remaining stuck on `"Local file"`.
- Switching to or closing a tab whose `<webview>` has not emitted `dom-ready` yet no longer throws uncaught exceptions when reading the URL or updating navigation controls.
- Find-in-page (`src/renderer/lib/find.js`) now adapts the active `<webview>` element directly and removes its `found-in-page` listener on `destroy()`, preventing listener and `remote` proxy leaks across tab switches and theme changes.
- Ad blocker initialization (`src/main/adblock.js`, `src/renderer/lib/settings.js`) now enforces a request timeout when downloading filter lists and keeps the settings toggle interactive so users can cancel while loading.
- Saving an SWF from a dynamic endpoint (such as `play.php?id=123` serving `application/x-shockwave-flash`) now saves with a `.swf` extension instead of keeping the server script extension.
- Tab favicons now display reliably across tabs: the main process fetches and validates candidate favicons through the guest session (`src/main/favicon.js`) and hands them to the browser UI as `data:` URLs (`img-src 'self' data:` in `browser.html`), while `navigation.js` keeps a uniform fallback globe SVG across all tab-creation paths, resets icons on main-frame navigation/load failure, and falls back cleanly when an icon cannot be loaded.
- Web compatibility rewriting (`src/main/web-compat.js`) now leaves non-UTF-8 responses untouched, continues unmodified documents/stylesheets/scripts instead of re-encoding them, rewrites viewport units only in declaration values so arbitrary-value class selectors such as `h-[100dvh]` keep matching, expands dark-variant selectors with pseudo-class suffixes and responsive/`space-x`/`space-y`/`divide` `:where()` wrappers, and scopes Import Maps per frame so a same-origin iframe cannot clear or replace the main document's map.
- Pages whose main stylesheet is wrapped in CSS `@layer` (for example `browserinsight.net/zh/kernel-check`) no longer render without styles, pages whose modules rely on an import map or newer JavaScript built-ins (for example `browserscan.net/zh/browser-checker`) no longer fail to render after startup, and pages whose Tailwind CSS 4 theme uses `oklch()`/`color-mix()` colors (for example `devkitlab.com/zh/tools/browser-compat-detector/`) no longer show transparent backgrounds, invisible text or lost color transparency.

## [1.0.1] - 2026-12-27

### Added

- A downloads panel shows every file that is being downloaded with its progress: the percentage, the bytes received and the total, and the speed. A file whose size the server does not tell only shows what was received so far, with a bar in motion. Each download can be cancelled from the panel, and all of them at once. The panel opens by itself when a download starts, a download button in the toolbar shows how many are running, and the entry of the window in the task bar shows the progress of all of them together. Nothing of it is kept: a finished download leaves the list a moment after it ended, and the button and the panel go with the last one.
- Downloads that a page starts are listed as well. They ask where to save the file, as before, and wait in the list as "Waiting for the save location…" until the place was chosen; nothing is written before that.
- Linux AppImage: on first launch, a `FlashBrowser.desktop` shortcut is created in `~/.local/share/applications/` and the application icon is installed in `~/.local/share/icons/hicolor/512x512/apps/`, then the icon cache and desktop database are refreshed. The desktop entry carries `X-FlashBrowser-Managed` and `X-FlashBrowser-AppId` ownership markers; only marked entries are refreshed on later launches, and updating one also refreshes the icon file under the same name. Existing files without those markers are left untouched, even if their contents differ.
- Several SWF files can be opened at once: every path or URL on the command line, and every file handed over by a second launch or opened through the system, gets a tab of its own; a query or fragment after the file name is kept.
- Right-click menu on tabs (new tab, reload, duplicate tab, close tab, close other tabs, close tabs to the right) and on the empty part of the tab row (new tab).
- The theme can follow the appearance of the system: "System default" joins "Light" and "Dark" in the settings. While it is chosen, a change of the appearance of Windows or macOS is applied while the browser runs, to the browser UI, the error page, the find bar and the start page. On Linux the appearance is read from the GTK theme when the browser starts, so a change is applied by the next start.

### Changed

- **Security:** the browser UI now runs in a session of its own, apart from the pages. The Flash compatibility script, the ad blocker, the request hooks and the permission handling only apply to pages, and the UI itself gets no permissions; "Save SWF" uses the pages' session and "Clear cache" empties both.
- **Security:** the browser UI page, which has Node.js integration, carries a Content Security Policy of its own: it runs no script but those of its folder, so that neither an inline script, a remote script, nor `eval` can run in it. The one script of the page is the new `boot.js`, which sets up the modules in `lib/`.
- The search item of the right-click menu searches with the search engine chosen in the settings and names that engine ("Search with Baidu", "Search with Bing", …); it used to search with Google whatever the settings said. The results open in a new tab of Flash Browser instead of the default browser of the system.
- A download that fails is reported with "The file could not be saved" instead of "Failed to save SWF", because "Save SWF" and "Save Image As…" now share their download.
- Pages are told that the browser is Chrome 87, in the reduced form of the User-Agent that Chrome has used since its User-Agent reduction: `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/87.0.0.0 Safari/537.36` on Linux, with the matching Windows and macOS platform part there. The default one contained `Electron/11.5.0` and the full Chromium build, which some Flash portals take for a browser they do not support.
- While "Save SWF" downloads a file, the file has the added extension `.part` and only gets its final name once it is complete, so that an unfinished file is never taken for a finished one. (Files of "Save Image As…" and of downloads started by a page are written where the save dialog put them; Electron 11 gives those their final name from the start.)
- When the browser is closed while files are being downloaded, they are cancelled and their partial files are removed before the browser goes; the same happens when the cache is cleared and the browser restarts. A download never outlives the browser, and no download history is kept anywhere.
- The "Saving…" notification is gone: the downloads panel shows a download from the moment it starts.
- Clearing all favorites asks for confirmation before they are removed; the confirming button is not the default one, and nothing is asked when there are no favorites.
- Split the browser UI stylesheets (`downloads.css` for the downloads panel, `overlays.css` for shared context menus and dialogs) and split `bookmarks.js` into `favorites.js`, `favorite-dialog.js`, and `bookmarks-bar.js`, moving the settings favorites list into `settings.js`.
- Updated `SECURITY.md` to reflect the current session isolation, navigation/IPC protections, and bundled Flash Player versions.
- The theme is "System default" on a new installation; it was dark. Where the system reports no dark appearance, the light theme is shown. The theme that an installation already has stored is kept.

### Removed

- Dead code and legacy artifacts: an unreachable branch in `Preferences.addFavorite()`, unused module exports and legacy `isAllowedAddress` re-exports, the unused `--chrome-divider` CSS variable, leftover `.fs-button` image rules, unused theme radio IDs, and stale `package.json` build exclusions (`jquery/external`, dev-only `lodash/fp`).

### Fixed

- "Save Image As…" in the right-click menu of a page shows the save dialog and saves the image where the user puts it. The item did nothing at all: its action could not work for the pages in tabs, and the failure was not reported.
- Two downloads of the same file at once no longer make the second one open a save dialog of the system, and no longer leave the first one with two reports of its end. Every download of the pages now goes through one place, where each gets a name and an entry of its own. For downloads that start together the names were also told apart by the file system alone, which does not know the files yet at that moment; they are kept apart by the browser itself now.
- A download whose connection is lost is reported as failed and what was received of the file is removed. Chromium often resumes such a download by itself right after, so it counts as failed only when nothing has happened for two seconds.

- The text context menu of the browser interface no longer appears where it has nothing to act on (tab strip, toolbar, window controls); it is only shown for editable fields and selected text.
- Addresses that contain a user name and password (`user@host`) are searched for instead of opened, and names that end in a file extension such as `.swf`, `.php` or `.xml` are searched for instead of being taken for host names. The start page now resolves what is typed into it exactly like the address bar, and keeps the search engine that was selected in it when it is reloaded.
- An open find bar no longer covers the settings page, the favorite dialog, the menus and the notifications. It keeps its place when the bookmarks bar or the full screen change the layout, and the found matches are cleared when it is closed. Esc closes the find bar, and the other open parts of the interface, before it leaves the full screen; Ctrl+F does not open it over the settings page or the favorite dialog.
- Favorites and the homepage are stored as normalized addresses, so the same page is recognized as the same favorite however its address was typed, and an alias that was stored for a differently written address is kept. Adding a page that is already a favorite no longer removes its alias, and the dialog that adds a favorite offers the alias the page already has.
- Linux AppImage: the version of the Flash plugin was read from the 16 MB plugin file at every start, because the cache was keyed by a path that changes each time the AppImage is mounted.
- **Security:** a web page can no longer make its tab navigate or redirect to a local file, and popups never get a window of their own in the main process; they open as tabs.
- A download without a save dialog ("Save SWF") whose name is taken by another file while it runs is saved under the next free name when it is complete. It replaced that file instead: renaming over a file that is there replaces it on every platform without any error, so the next free name was only picked when the renaming failed.
- The bar of a download whose size the server does not tell keeps moving. It started over every time the list was updated, because every update took the entries out of the list and put them back.
- A local path typed into the address bar or into the search box of the start page opens the file it names instead of being searched for, which told the search engine what is on the user's computer. A path starts with a drive letter of Windows (`C:\Games\Achilles.swf`, also the way the file browser copies it, in quotes), a network share of Windows (`\\nas\share\a.swf`), or, on Linux and macOS, a slash or a tilde (`/opt/games/a.swf`, `~/games/a.swf`); the home folder that "~" stands for comes to the start page through its URL. On Windows a path that starts with a slash is still no path, and words are still searched for.
- On Linux the new instance of "Clear cache and restart" was the program inside the mount of the AppImage, which goes away once the AppImage exits, so the app ended without starting again. The AppImage itself is started now, with the arguments of the old instance (such as `--no-sandbox`), and only once the old instance is gone; the mount of the old one is released. It is started directly instead of through `app.relaunch()`: on Linux that goes through a helper process that carries "no new privileges", which the AppImage inherits, so that its setuid `fusermount` could not mount it and "Cannot mount AppImage, please check your FUSE setup" was shown. Before that the lock of the single instance is released, so that the new instance cannot find the old one while it exits and quit as a second one.

## [1.0.0] - 2026-12-20

First release of this fork. The Linux AppImage was published as `v1.0.0-linux` on 2026-12-14; `v1.0.0` followed on 2026-12-20 with the installers for Linux, Windows and macOS. The sections below are its changes relative to upstream, newest first.

### 2026-12-20 (multi-platform installers, themes, bookmarks bar and security hardening)

#### Added

- Windows (NSIS) and macOS (DMG) installers; the CI workflow builds them together with the Linux AppImage, and a `v*` tag publishes all three as a GitHub Release.
- Light and dark theme switch in the settings; the choice is persisted and applied to the browser UI and the start page.
- Bookmarks bar below the toolbar that shows the favorites and can be hidden.
- Favorites can have an alias, which is shown instead of the address.
- Favorite button inside the address bar that shows and toggles the favorite state of the current page.
- Right-click menu on the bookmarks bar: add a favorite, hide the bar, change the alias of a bookmark, move it or delete it.
- Tooltips for the favorite, homepage, full screen and mute buttons; notifications are shown at the top of the page and report the zoom percentage.
- The search engine chosen on the start page (Google, Baidu or Bing) is saved and is used by the address bar and the error page as well.
- While the settings page or the favorite dialog is open, the keyboard focus stays inside it and returns to where it was when it closes; the window control buttons have accessible names.
- Windows Flash plugin `flashver/pepflashplayer.dll` added to the repository, and the plugins of all three platforms updated (Windows 34.0.0.376, Linux 34.0.0.137, macOS 34.0.0.372), all patched with [FlashPatch](https://github.com/darktohka/FlashPatch).

#### Changed

- The settings page was rebuilt in the style of Chrome and is always rendered from the current favorites; it closes when a favorite link in it is clicked.
- Search terms typed into the address bar are URL-encoded before they are searched.
- Clearing the cache asks for confirmation before the browser restarts.
- Ad blocking: filter lists that were refreshed in the background take effect immediately, and the app's own response header handling is kept while blocking is on.
- The Linux build uses the application icon.
- Repository metadata (homepage, author) now belongs to this fork instead of upstream; the funding link to upstream was removed.
- The user agent override for DarkOrbit and WhatsApp, inherited from upstream, was removed, as was the lookup of 32-bit plugins for which the repository ships no file.
- The source is organized by process: `src/main/` (main process), `src/preload/`, `src/renderer/` (the browser UI, its logic in `lib/` and its styles in `styles/`) and `src/shared/`; the application icons are in `resources/`. The entry point is `src/main/index.js`.
- The main process and the script of the browser UI, which used to be inline in `browser.html`, are each split into modules of one responsibility each; the stylesheet became `theme.css`, `browser.css` and `settings.css`. The layout of the UI is the same as before.
- IPC channel names and some ids follow one naming scheme and say what they do (`clear-cache`, `toggle-fullscreen`, `save-swf`, …).
- All text files use LF line endings; `.gitattributes` and `.editorconfig` were added.
- The window is shown once its page is ready to be displayed; it remembers its position as well as its size, and writes these bounds in one deferred write while it is moved or resized, so that the main process is not blocked.
- The version of the Flash plugin is read from the plugin file once and cached.
- Tabs keep the built-in icon: the favicons of pages are no longer loaded into the browser UI to color them.

#### Removed

- Dead code: an IPC channel and a listener that nothing used, leftover toolbar and settings code, an unused settings store, 24 unused icons, and style rules that matched no element.
- `electron-dl` as a direct dependency: "Save SWF" downloads by itself.

#### Fixed

- **Security:** a remote page could inject script into the browser UI through the address of a popup.
- **Security:** the browser UI page can no longer navigate away from its own file or open further windows, and a page in a tab can no longer get Node.js, the remote module or a preload script of its own.
- **Security:** the main process accepts requests only from the browser UI, and pages get no permission besides full screen (no camera, microphone, location or notifications).
- Windows: duplicated title bar buttons, and inverted values of the full screen state.
- Leaving the full screen of a page opened the settings panel and left the toolbar in a wrong state.
- The mute button icon now follows the active tab.
- "Save SWF" downloads the main SWF of the page (also of a local HTML page that embeds one), and the SWFs recorded for a tab are dropped when it navigates.
- The homepage is validated in the main process, and favorites that are not the address of a web page or a local file are dropped.
- Completion of favorites in the address bar.
- The load error page and the find bar follow the selected theme.
- The saved theme is applied as soon as the interface starts, instead of only after it was first drawn.
- The Linux and macOS packages were unnecessarily large: a platform-specific `files` rule had replaced the common list of what to ship.
- The comment on the injected Content Security Policy now describes what the policy really does.
- README, SECURITY.md and this file were brought back in line with the code: the bundled Flash plugins and their versions, the state of the ad blocker, the download links and the scripts.

### 2026-12-14 (Linux GitHub Actions build pipeline)

#### Added

- Added `.github/workflows/build-linux.yml` to install dependencies, run lint, build the Linux AppImage with electron-builder, and upload the AppImage and update metadata as workflow artifacts. Pushing a `v*` tag also publishes them to a GitHub Release. Windows and macOS builds are intentionally not included yet.
- `workflow_dispatch` now accepts an optional existing `tag` input so a release can be built and published from the Actions UI even if the tag was pushed while the workflow was first being registered.

### 2026-12-14 (Linux Flash plugin update)

#### Changed

- Replaced the bundled Linux x64 Pepper Flash plugin `flashver/libpepflashplayer.so` with Adobe Flash Player `32.0.0.465` patched using the Linux 64-bit Chrome PPAPI patch set from [FlashPatch](https://github.com/darktohka/FlashPatch) to bypass its post-EOL killswitch. Updated the Linux fallback version in `flashversion.js` to `32.0.0.465`.

#### Testing

- [x] `flashversion.js` reports `32.0.0.465` for the bundled plugin (SHA-256 `98d458d7feece05baa6bfa9b5e3ec12ca594588bf284aef13468e85c35ed82a1`)
- [x] `npm run lint` passes
- [x] Electron 11.5.0: test-flash-player, mole.61.com, seer2 play page, and both direct `Client.swf` URLs render normally with the patched plugin

### 2026-12-14 (English and Chinese localization)

#### Added

- Added shared localization dictionaries in `locales.js` for English and Simplified Chinese (`zh-CN`), with `auto` language preference resolving from the system locale (Chinese locales map to `zh-CN`, everything else to `en`).
- Added a language selector (`System default` / `简体中文` / `English`) to the settings overlay. The preference is stored in `user-preferences.json` and broadcast to the renderer.
- Localized the browser toolbar tooltips, settings overlay, window controls, navigation dependency tooltips, favorite removal labels, ad blocker statuses, load error page, application/dialog strings, native menu labels, and context menu labels.
- Localized `startpage.html` (title, search placeholder, and search engine names) through a `?lang=` parameter supplied by the browser UI; existing start page tabs reload when the language changes.

#### Testing

- [x] `npm run lint` passes
- [x] `locales.js` resolves `auto` to `zh-CN` for Chinese system locales and `en` for other locales; explicit preferences take precedence
- [x] Electron smoke test: switching between `zh-CN` and `en` updates the browser UI, toolbar/nav tooltips, menu labels, start page title/placeholder/engine names, and error page text; the preference persists across restarts

### 2026-12-14 (Sinryou fork repository and MIT license)

#### Changed

- Repository metadata, GitHub publish configuration, and README download/screenshot/statistics links now point to `Sinryou/FlashBrowser`.
- Relicensed the project under the MIT License and restored the root `LICENSE` file preserving the upstream attribution: `Copyright (c) 2021 DarkAlias`, `Copyright (c) 2021-2026 radubirsan`, and `Copyright (c) 2026 Sinryou`. Updated `package.json`/`package-lock.json` license metadata and included `LICENSE` in packaged files.

#### Testing

- [x] `npm run lint` passes
- [x] `package.json` repository/publish metadata and lockfile root license are consistent (`Sinryou/FlashBrowser`, MIT)

### 2026-12-14 (single-source preferences, ad blocker cache and build cleanup)

#### Changed

- Preferences are now owned only by the main process. `browser.html` no longer instantiates its own `Store` or reads `user-preferences.json`; it loads the initial snapshot through a synchronous `get-preferences` IPC and is updated through `preferences-changed`. Favorite, homepage and settings actions now use IPC instead of `remote.require('./index')`, and `store.js` only uses `electron.app`.
- The ad blocker engine is cached in `userData/adblock-engine.bin` (serialized `ElectronBlocker`) using atomic temp-file + rename writes. Cached engines load immediately without network access; caches older than 24 hours trigger a non-blocking background refresh, and unreadable or outdated caches are removed and rebuilt.
- Removed the legacy `electron-packager` scripts (`build1`-`build4`, `buildWin32`, `buildWin64`) and the `@electron/packager` devDependency, and pruned the corresponding `package-lock.json` entries. Added `buildMac` and made `publish` platform-independent (`electron-builder --publish always`).
- Aligned the GitHub publish configuration with the `repository` field (`Sinryou/FlashBrowser`), replacing the mismatched `comunity/FlashBrowser` owner.

#### Testing

- [x] `npm run lint` passes
- [x] Fresh-profile Electron smoke test: favorites added/removed/cleared, autocomplete, settings overlay refresh, and homepage set/clear all persist and sync through IPC with no renderer exceptions
- [x] Ad blocker cache created on first enable, loads in ~50 ms from cache on restart, refreshes a stale cache in the background, and leaves no temp files
- [x] `npm ci --dry-run --offline` reports the lockfile is up to date; `npm ls --depth=0` shows no `@electron/packager`
- [x] `electron-builder --linux --dir --publish never` succeeds and generated `app-update.yml` points to `Sinryou/FlashBrowser`

### 2026-12-14 (error page, window state and shortcut fixes)

#### Fixed

- Failed page loads now render a safe built-in error page instead of throwing `TypeError: this.executeJavaScript is not a function` inside `electron-navigation`; the internal guest-view rejection produced by failed navigations is also suppressed.
- Save SWF no longer accepts arbitrary `file://` URLs (which saved local pages such as `startpage.html`) and no longer falls back to a global last SWF from another tab; per-tab SWF records are removed when the guest is destroyed.
- Development logging switches now use valid Electron switch names (`enable-logging`, `log-level`).
- Flash plugin resource lookup uses `app.isPackaged`, and the browser UI is loaded with `pathToFileURL`.
- Window bounds now store maximized and fullscreen states separately (plus validated x/y position), and maximize is used consistently across platforms instead of restoring it as fullscreen on Linux/macOS.
- Replaced the minimal application menu with role-based menus (restoring standard Edit/Quit roles on macOS) and replaced `globalShortcut` with local `before-input-event` handling on the main window and guest pages. Added common shortcuts for new/close tab, reload, address bar, tab switching, back/forward, find, zoom, DevTools for the active page, and fullscreen.
- `Store` writes preferences atomically through a temp file and rename, logs write failures instead of crashing, and `uncaughtException` no longer force-exits the application.

#### Testing

- [x] `npm run lint` passes
- [x] Failed navigation shows the custom error page with no renderer exception
- [x] Ctrl+T/Ctrl+W/Ctrl+L/Ctrl+F/zoom shortcuts and F11/Esc work with focus in both the browser UI and a guest page
- [x] Fullscreen state is saved separately from maximized state, restored on restart, and `windowBounds` writes leave no temp files

### 2026-12-14 (reset custom homepage)

#### Added

- Clicking "Set as homepage" with an empty address bar now clears the saved `homepage` preference and restores the default local start page. `Store` gained a `delete(key)` method and `sethome('')` removes the key instead of saving an empty value.

#### Testing

- [x] With a custom `homepage` in `user-preferences.json`, opening a new default start page tab (empty address bar) and clicking "Set as homepage" removes the `homepage` key from the config file

### 2026-12-14 (dependency cleanup and linting)

#### Changed

- Removed the unused runtime dependencies `electron-version` and `resolve-dependencies` and regenerated `package-lock.json`. Removed the corresponding obsolete `electron-builder` file exclusions (including their transitive packages and dev-only `lodash`) from `package.json`.
- Removed leftover legacy code:
  - Deleted the tracked macOS AppleDouble metadata file `._package.json`.
  - Removed the obsolete `--enable-npapi` switch, the unused `fiae()` IA32 error helper, the invalid `x32` arch cases, and commented-out legacy flags/configuration in `index.js`.
  - Simplified the exported favorites/homepage helpers and modernized variable declarations in `index.js` without changing IPC behavior.
  - Replaced inline overlay `onclick` handlers in `browser.html` with event listeners, removed unused event parameters and the duplicate `controls` DOM reference, and dropped commented-out code.
  - Removed the large commented-out address bar CSS rule from `themes/chrome-like.css`.
  - Updated the non-ASCII hostname check in `startpage.html` to avoid a control-character regex.

#### Added

- Added ESLint 9 with a flat config (`eslint.config.mjs`, `@eslint/js`, `globals`, `eslint-plugin-html`) covering Node/CommonJS scripts, preload code, and inline scripts in `browser.html` and `startpage.html`.
- Added `npm run lint`.

#### Testing

- [x] `npm run lint` passes with no errors or warnings
- [x] `package-lock.json` only removes the two unused dependencies/their exclusive transitive modules and adds the lint dev dependencies; no existing dependency versions changed
- [x] Fresh-profile Electron smoke test: browser UI loads, 8 toolbar buttons render, settings overlay opens/closes via the new listeners, and no renderer exceptions are logged

### 2026-12-14 (Flash site compatibility and direct SWF display)

#### Fixed

- Added `preload.js`, injected into web pages before their own scripts through the default session, to work around customized Flash detection scripts that reject a working Flash Player 32 or a Linux `.so` plugin: `navigator.plugins["Shockwave Flash"]` now reports a legacy-compatible 31.x description and a `.dll` filename when needed. This fixes pages such as `http://mole.61.com/` and `http://43.138.190.6/seer2/play.html` showing a "Flash not supported" fallback instead of the game.
- Directly opened SWF documents (`Client.swf`, local SWF files) now get full-viewport CSS for the plugin document. Chromium 87 leaves `html`/`body` without a height in its built-in SWF viewer, so the `<embed>` collapsed to its 150px intrinsic height and only a flat strip of the SWF was visible. The stage now fills the viewport while preserving its aspect ratio.
- `preload.js` is included in packaged builds.

#### Testing

Verified on Linux x64 with Electron 11.5.0 and a fresh profile:

- [x] `http://mole.61.com/` and `http://43.138.190.6/seer2/play.html` render the SWF embed and game instead of the fallback iframe
- [x] `http://mole.61.com/Client.swf` and `http://seer2.61.com/Client.swf` fill the viewport with the complete stage (aspect ratio preserved)
- [x] `https://webbrowsertools.com/test-flash-player/` still plays Flash content normally

### 2026-12-14 (experience and stability fixes)

#### Fixed

- Favorites added or removed in the main process are pushed to the renderer so address bar autocomplete updates without restarting.
- Find in page (`Ctrl+F`) targets the active `<webview>` guest `WebContents` instead of the browser chrome and switches targets when tabs change.
- Keyboard zoom shortcuts zoom the active page, clamp the zoom factor to 0.25–5, and `Ctrl+0` resets page zoom.
- Window bounds persistence now reads/writes the same `max` flag (with legacy `isMax` support) and debounces disk writes.
- Windows custom window controls initialize before fullscreen styles are captured; removed invalid `display: true`/`display: visible` CSS and duplicate `fs-button` IDs.
- Closing the last tab now opens a normal closable start page tab; clicking the remaining tab no longer opens an extra tab.
- Title bar double-click now loads `remote` correctly and works outside macOS.
- Fullscreen state is synchronized from the main window via `enter-full-screen`/`leave-full-screen` events; F11/Escape handling and Esc menu guards were fixed.
- Command-line SWF paths/URLs, `open-file`, single-instance handoff, and proper file URL encoding were implemented.
- Save SWF now tracks SWF requests per tab (including MIME-detected responses) and reports when no SWF is available.
- Removed the unused broken `settings.html`.
- Global shortcuts check registration results, guard missing windows, and share the async clear-cache-and-restart path.
- Production logging flags are gated to development builds; noisy console logs and unused code were removed; uncaught exceptions no longer continue silently.
- CSP is only added to HTML document responses that do not already have a CSP, and no longer breaks WebSocket/worker policies.
- Ad blocking loads `@cliqz/adblocker-electron` and `cross-fetch` lazily, can be toggled in settings, and reports loading/enabled/error status.
- Flash plugin version detection distinguishes a missing plugin file and scans embedded version text without per-byte string allocations.
- Start page URL detection handles IPv6 and IDN hosts and treats ambiguous terms such as `node.js` as search queries.
- electron-builder now packages only runtime app files and required production modules (excluding docs, source maps, previews, unused images/dependencies, `flashver` duplicates and build output), and `extraResources` copies only the Flash plugin for the target platform. On Linux the test build's `app.asar` shrank from 32 MB to 4.1 MB and `resources/flashver` from 46 MB to 20 MB.

#### Testing

Verified on Linux x64 with Electron 11.5.0:

- [x] Fresh profile starts on the start page with no renderer exceptions
- [x] Favorites propagate to the renderer store immediately after the first click and address bar suggestions refresh
- [x] Zoom clamps to 0.25 and resets to 1; find box attaches to the active guest `WebContents`
- [x] Closing the last tab leaves one closable start page tab
- [x] Fullscreen state IPC hides/restores toolbar UI; settings overlay opens, shows favorites and ad-block toggle, and closes
- [x] Ad-block toggle dynamically loads the blocker, reports `Enabled`, then disables again
- [x] Second-instance launch with a `.swf` path opens that file in the existing window; initial CLI `.swf` launch opens it directly
- [x] Start page URL detection: `node.js` searches, IPv4/IPv6/IDN/`.xyz` open as URLs

### 2026-12-14 (bug fixes)

#### Fixed

- Window focus/blur cycles no longer register additional `fullScreen-click` and `clearChache-click` IPC listeners; the fullscreen button now toggles once per click. The listeners are registered once when the window is created (`index.js`).
- Toolbar buttons use inline SVG instead of emoji: Chromium 87 cannot render COLRv1 color emoji such as Noto Color Emoji, which left all 8 buttons blank. The swapped Zoom In / Zoom Out tooltips were also corrected (`browser.html`, `themes/chrome-like.css`).
- `store.js` now returns an object (or the supplied defaults) when the config file is missing or invalid. On a fresh profile, typing in the address bar no longer throws in `checkFavorites`.
- Right-click menus in page tabs work again: `electron-navigation`'s bundled `electron-context-menu@0.9.1` is disabled with `contextMenu: false`, and the main process attaches `electron-context-menu@3.6.1` to each `<webview>` guest `WebContents` through `did-attach-webview`.
- On a fresh profile the first click on "Set as Favorite" adds the page. Clicking it again for an existing favorite no longer clears the favorites list.
- The commented-out ad-blocker code in `index.js` imports `ElectronBlocker` from `@cliqz/adblocker-electron` instead of `@cliqz/adblocker`.
- The `CTRL+SHIFT+Q` shortcut handler sends an IPC message to the renderer and opens a new start page tab, instead of referencing the renderer-only `enav`/`NAV` in the main process.

#### Testing

Verified on Linux x64 with Electron 11.5.0 and a fresh profile:

- [x] 8 toolbar buttons render as non-empty inline SVGs with non-zero size; Zoom In / Zoom Out tooltips are correct
- [x] Typing in the address bar on a fresh profile raises no exception
- [x] First click on "Set as Favorite" persists the URL; duplicate clicks keep the list
- [x] `fullScreen-click` and `clearChache-click` listener counts stay at 1 after 4 focus/blur cycles
- [x] A context-menu listener is attached to the tab's guest `WebContents` (baseline 1 -> 2) and right-click input triggers it without errors
- [x] No renderer exceptions or error-level logs during the checks

### 2026-12-14 (later the same day)

#### Summary

The default page is now a local start page with a search box, and the Flash Player version that the browser reports is read from the installed plugin instead of being hard-coded.

#### Changed

##### Start page

`https://search.flash.pm/` (and every other `flash.pm` address, including `https://www.flash.pm/browser/preview`) now serves a "domain for sale" parking page. They are replaced by the new `startpage.html`:

- An empty page with one search box. Google is the default engine; 百度 and 必应 can be selected below the box, and the choice is remembered.
- A URL typed into the box opens directly (bare host names get `http://`, because many Flash sites have no https). Anything else goes to the selected engine.
- The page is a local file without any external resource: it makes no network request until something is searched.
- It opens on startup (when no SWF file is passed and no custom homepage is set), on the "+" button (was `http://www.google.com/`), and when the last tab is closed (was the `flash.pm` preview page).
- The address bar is empty while the start page is shown.
- Tab icon: `{icon: "clear"}` was never a valid value of `electron-navigation` (valid: `clean`, `default` or an image path). It fell through to the image path, which produced a broken image and a failed request for `file://…/FlashBrowser/clear`. The start page tabs use `clean`.

##### Flash Player version

- `index.js` passed `ppapi-flash-version=32.0.0.465`. That is not the version of any plugin that ships with Flash Browser: the Windows DLLs in the v0.81 installers are 32.0.0.363, the Linux plugin in this repository is 32.0.0.371 and the macOS plugin is 32.0.0.303.
- The switch only sets the version and description that Chromium reports for the plugin (`navigator.plugins`). Electron 11 does not read the plugin file for it (`shell/app/electron_content_client.cc`); without the switch the plugin is reported as 11.2.999.999. Loading the plugin does not depend on the value.
- New `flashversion.js` reads the version from the plugin file at startup: `Contents/Info.plist` for the macOS bundle, the `FileVersion` / `ProductVersion` string of the version resource for Windows DLLs (stored as UTF-16 and comma-separated, e.g. `32,0,0,363`), and the embedded `32.0.0.371 (64-bit)` text of the Linux, macOS and Windows x64 binaries. If none is found it falls back to the shipped versions above.

#### Testing

Verified on Linux x64 (Fedora 45, Electron 11.5.0). No `npm install` was needed; the app was started with Node.js 26.12.1.

- [x] `flashversion.js` against the Linux and macOS plugins in this repository, the two Windows DLLs extracted from the v0.81 installers, and 14 synthetic cases (padding variants, empty and truncated values, 32-bit marker, garbage, empty and missing files, bundles)
- [x] App driven through the DevTools protocol with a fresh profile: startup tab, empty address bar, tab title, Google / Baidu / Bing searches (submitted by script and by real key events), Back, engine choice kept across reload and tabs, URL handling, "+" button, last-tab fallback, Flash registered with version 32.0.0.371
- [x] Flash: a Pepper plugin process named "Shockwave Flash" maps `flashver/libpepflashplayer.so` and paints a test SWF
- [ ] Windows and macOS: not run (no host available). The Windows version lookup was only tested with the DLLs extracted from the v0.81 installers.

### 2026-12-14

#### Summary

Migration from Electron 9.4.4 to **Electron 11.5.0**, the newest Electron that can still load the PPAPI Flash Player plugin, plus updates of the remaining dependencies to the newest versions that work on Electron 11.

**Note:** Electron 11 reached end-of-support in August 2021. This application should only be used in isolated/sandboxed environments.

#### Changed

##### Dependencies

| Package | Before | After | Notes |
| --- | --- | --- | --- |
| `electron` | 9.4.4 | 11.5.0 | Chromium 87.0.4280.141, Node.js 12.18.3, V8 8.7.220.31. Do not go past 11.x: Pepper Flash support was removed in Electron 12. |
| `electron-builder` | 22.14.13 | 26.18.0 | |
| `electron-packager` | 15.5.2 | `@electron/packager` 20.3.1 | Renamed upstream ("no API change, just a package name change"). The command is still `electron-packager`. |
| `@cliqz/adblocker-electron` | 1.23.0 | 1.27.3 (exact) | Newest version that loads on Electron 11. 1.27.4+ and its successor `@ghostery/adblocker-electron` use `node:`-prefixed imports, which need Node.js 14.18+. |
| `cross-fetch` | 3.2.0 | 4.1.0 | |
| `electron-context-menu` | 3.6.1 | 3.6.1 | Unchanged. 4.x+ is ESM-only and needs Node.js 18+, so Electron 11 cannot load it. |
| `electron-dl` | 3.5.2 | 3.5.2 | Unchanged. 4.x+ is ESM-only and needs Node.js 18+. |
| `electron-find`, `electron-navigation`, `electron-version`, `resolve-dependencies` | | | Already at their latest published versions. |

##### Package Configuration

- `engines.node`: `>=12.14.0 <16.0.0` → `>=22.12.0 <26.1.0` (lower bound required by `@electron/packager`, upper bound see "Known issues").
- Added `.nvmrc` with Node.js 24.24.0 (LTS).
- Added `overrides` in `package.json`:
  - `@cliqz/adblocker-electron` → `electron: $electron`. The package declares `electron >11` (12 or newer) as a peer dependency; the override lets plain `npm install` resolve, so `--legacy-peer-deps` is no longer needed.
  - `electron-navigation` → `electron: $electron`. The package lists `electron ^1.8.6` as a regular dependency, which used to install a complete copy of Electron 1.8.8 (71 MB) under `node_modules/electron-navigation/node_modules/electron`.
- Added `build.files` to exclude `node_modules/electron` from the packaged app. Because of the overrides above, `electron` is reachable from production dependencies, and electron-builder 26 otherwise packs a second copy of the Electron runtime (181 MB) into `app.asar.unpacked`.
- Packager scripts (`build1`, `build2`, `build3`, `build4`, `buildWin32`, `buildWin64`) pass `--no-asar`. `@electron/packager` defaults to `asar: true` (the old `electron-packager` defaulted to `false`), and `index.js` looks for the Flash plugin under `resources/flashver` when it runs from an asar archive - a path the packager does not create, so Flash would stop working.
- `npm install` without flags now works, and `node_modules` shrinks from 471 MB to 333 MB.

#### Security

`npm audit` before → after: 44 vulnerabilities (5 critical, 24 high, 14 moderate, 1 low) → 20 (0 critical, 5 high, 15 moderate, 0 low).

The remaining findings are Electron 11.5.0 itself (dozens of advisories, none of which will ever be patched on this major), the abandoned `electron-navigation` / `url-regex`, and the install/build tooling.

#### Known Issues

##### Node.js 26.1.0 and newer cannot install Electron 11

The `electron` package downloads the runtime with its own install script (`extract-zip@1.7.0` / `yauzl@2.10.0`). On Node.js 26.1.0 and newer that script stops after the first two files of the archive, still exits with code 0 and leaves no `path.txt`, so `npm start` fails with "Electron failed to install correctly".

Checked with the same archive and the same install script:

| Node.js | Result |
| --- | --- |
| 18.20.8, 20.20.2, 22.24.0, 24.24.0, 25.9.0, 26.0.0 | Archive extracted completely |
| 26.1.0 up to 26.15.0 (every release in between) | Only 2 of 73 files extracted |

pnpm 12.29.0 and yarn 1.22.22 run the same script and fail the same way on Node.js 26.12.1, so switching the package manager does not help. Use Node.js 24 LTS (`.nvmrc`).

#### Testing

Verified on Linux x64 (Fedora 45, Node.js 24.24.0, npm 11.21.3):

- [x] `npm install` without extra flags; Electron 11.5.0 runtime fully extracted (73/73 files, identical to a reference extraction)
- [x] App starts on Electron 11.5.0: tabs (`electron-navigation`), toolbar, `remote.require`, IPC, settings overlay, homepage/favorites persistence (`store.js`), find bar (`electron-find`), download (`electron-dl`), `fetch` (`cross-fetch`)
- [x] Flash: a PPAPI plugin process loads `flashver/libpepflashplayer.so` and renders a test SWF inside a tab - in the dev run, in the `@electron/packager --no-asar` build and in the electron-builder AppImage
- [x] `@cliqz/adblocker-electron` 1.27.3 loads on Electron 11 and cancels tracker requests in a test session
- [x] `npm run buildLinux` (AppImage) and `electron-packager` with the scripts' flags on the linux target
- [ ] Windows and macOS: builds (`npm run build`, `build1`, `build2`, `buildWin32`, `buildWin64`) and the Flash plugins `pepflashplayer64.dll`, `pepflashplayer32.dll`, `PepperFlashPlayer.plugin` - not run, no Windows/macOS host available

#### Migration Notes

1. Switch to Node.js 24 LTS (`nvm use` picks it up from `.nvmrc`). Node.js 26.1+ will not work.
2. Delete `node_modules` and run `npm install`. `--legacy-peer-deps` is no longer needed.

### 2026-01-09

#### Summary

This update focuses on dependency updates and security hardening while maintaining PPAPI Flash Player plugin support on Electron 9.4.4 (the latest and final version supporting PPAPI plugins).

**Note:** Electron 9.4.4 reached end-of-life in March 2021. This application should only be used in isolated/sandboxed environments.

#### Changed

##### Dependencies Updated

**Build Tools:**
- `electron-builder`: 22.9.1 → 22.14.13 (latest Electron 9 compatible)
- `electron-packager`: 15.4.0 → 15.5.2 (latest Electron 9 compatible)

**Runtime Dependencies:**
- `electron-context-menu`: 3.1.1 → 3.6.1 (stay in v3; v4+ requires Electron 12+)
- `electron-dl`: 3.3.1 → 3.5.2 (stay in v3; v4+ requires Electron 12+)
- `cross-fetch`: 3.1.4 → 3.2.0 (avoid v4.x breaking changes)
- `resolve-dependencies`: 6.0.7 → 6.0.9 (patch update)

**Unchanged (Flash Compatibility):**
- `electron`: 9.4.4 (PPAPI support removed in v10+)
- `electron-navigation`: 6.6.6 (abandoned but core to navigation)
- `@cliqz/adblocker-electron`: 1.23.0 (peer dependency constraints)
- `electron-find`: 1.0.7 (stable and working)

##### Package Configuration

- Added `engines` field specifying Node.js version constraints: `>=12.14.0 <16.0.0`
- Updated installation to use `--legacy-peer-deps` flag for @cliqz/adblocker-electron peer dependency mismatch

#### Added

##### Security Improvements

**index.js:**
- Added try-catch block around Flash plugin path resolution
- Added comprehensive security documentation comments for all security-reducing flags
- Implemented URL validation for command-line arguments
  - HTTP/HTTPS URL format validation
  - Path traversal detection and warnings for local file paths
  - Error handling with safe fallback values
- Added Content Security Policy headers for non-Flash content via `onHeadersReceived` handler
- Enhanced error logging for Flash plugin loading failures

**browser.html:**
- Wrapped all `remote.require()` calls in try-catch blocks:
  - setFavorite() function
  - setHome() function
  - clearAllFavorites() function
  - showSettings() function
  - removeFav button onclick handler
  - handleDoubleClick() function for macOS
- Added URL input sanitization before setting favorites/homepage
  - Empty input validation
  - Protocol validation (http/https/file only)
  - Input trimming and formatting
- Added error handling for FindInPage initialization
- Added error handling for IPC communication (on-find event)
- Added security-focused console logging for debugging

##### Documentation

**SECURITY.md** (new file):
- Comprehensive security policy and vulnerability disclosure guidelines
- Detailed list of known security limitations and CVE references
- Risk assessment and recommended security practices
- VM isolation and network segmentation recommendations
- Explanation of required security-reducing flags
- Dependency vulnerability documentation (electron-navigation: 44 issues, etc.)
- Future migration path guidance

**CHANGELOG.md** (this file):
- Tracking all changes and updates
- Semantic versioning adoption
- Detailed dependency version changes

#### Security

##### Known Vulnerabilities

**Total: 29 vulnerabilities** (1 low, 9 moderate, 15 high, 4 critical)

These vulnerabilities are primarily due to:
- Electron 9.4.4 EOL status (no patches available)
- electron-navigation package (abandoned, 44 known issues)
- Transitive dependencies with no Electron 9 compatible fixes

##### Required Security Trade-offs

The following security-reducing flags are **required** for PPAPI Flash Player support and cannot be removed:

- `no-sandbox` - Required for plugin loading
- `disable-site-isolation-trials` - Required for plugin content access
- `ignore-certificate-errors` - Many Flash sites use expired certificates
- `allow-insecure-localhost` - Required for local Flash development
- `nodeIntegration: true` - Required for electron-navigation
- `contextIsolation: false` - Required for remote module access
- `enableRemoteModule: true` - Required for navigation features

See SECURITY.md for detailed explanations and mitigations.

#### Technical Notes

##### Installation

Due to peer dependency conflicts with @cliqz/adblocker-electron (requires Electron >11), installation now requires:

```bash
npm install --legacy-peer-deps
```

This is safe as version 1.23.0 works correctly with Electron 9.4.4 despite the peer dependency mismatch.

##### Deprecation Warnings

`electron-packager` is now deprecated in favor of `@electron/packager`. The package continues to work but shows a deprecation warning. No migration is planned to maintain Electron 9 compatibility.

##### Engine Compatibility

Node.js version 22.18.0 is being used for development, which exceeds the specified engine range (12.14.0 to <16.0.0). This is acceptable for development but production builds should use Node.js 12-15.

#### Testing

The following test areas should be validated after this update:

- [ ] Flash plugin loads successfully on Windows (x64/x86)
- [ ] Flash plugin loads successfully on macOS
- [ ] Flash plugin loads successfully on Linux
- [ ] Local SWF file loading via command-line
- [ ] Remote SWF URL loading via command-line
- [ ] Browser navigation and tab management
- [ ] Settings and favorites functionality
- [ ] Zoom controls
- [ ] Find in page (Ctrl+F)
- [ ] Cache clearing and restart
- [ ] Download SWF functionality
- [ ] Context menu operations
- [ ] Keyboard shortcuts
- [ ] Build process (npm run build, build1, build2)

#### Migration Notes

##### From Previous Versions

1. Delete `node_modules` directory
2. Delete `package-lock.json`
3. Run `npm install --legacy-peer-deps`
4. Test Flash plugin loading with a known-good SWF file

##### Future Considerations

When Flash support is no longer required, consider:
- Migrating to Electron LTS (latest supported version)
- Enabling modern security features (contextIsolation, sandbox mode)
- Replacing electron-navigation with modern alternatives
- Implementing Ruffle (WebAssembly Flash emulator) for legacy content
- Removing PPAPI-specific security trade-offs

#### Acknowledgments

This update maintains compatibility with PPAPI Flash Player while applying maximum possible security improvements within the constraints of Electron 9 EOL status.

**Contributors:**
- Security audit and recommendations: Claude Sonnet 4.5
- Implementation and testing: not recorded

## Before this fork

### Original release (upstream)

Initial release of Flash Browser with Electron 9.4.4 and PPAPI Flash Player support.

**Features:**
- Multi-platform Flash Player support (Windows, macOS, Linux)
- Tab-based browser interface
- Favorites and homepage management
- Zoom controls and find-in-page
- Cache management
- Download SWF files
- Context menus
- Keyboard shortcuts
