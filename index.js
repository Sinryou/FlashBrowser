const {
    app,
    BrowserWindow,
	globalShortcut,
    Menu,
    dialog
} = require('electron');
// fiae function for dynamic quick error changing
function fiae(platform) {
	console.error(new Error(`IA32 arch for platform "${platform}" is not supported`));
};
const path = require('path');
const { pathToFileURL } = require('url');
const Store = require('./store.js');
const getFlashVersion = require('./flashversion.js');
const contextMenu = require('electron-context-menu');
const { ipcMain } = require('electron');
const swfByWebContents = new Map();
let lastFallbackSwfURL = null;
function isSwfUrl(url) {
	return typeof url === 'string' && /\.swf(?:[?#]|$)/i.test(url);
}
function recordSwf(details) {
	if (!details || !details.url) return;
	if (!/^(https?:|file:)/i.test(details.url)) return;
	if (typeof details.webContentsId === 'number') {
		swfByWebContents.set(details.webContentsId, details.url);
	} else {
		lastFallbackSwfURL = details.url;
	}
}
const {download} = require('electron-dl');
const contextMenuOptions = {
	showSaveImageAs: true
};
contextMenu(contextMenuOptions);

let mainWindow;
let pendingOpenUrl = null;
let rendererReady = false;

function toSwfUrl(input, cwd) {
	if (typeof input !== 'string') return null;
	let value = input.trim();
	if (!value) return null;
	value = value.replace(/^FlashBrowser:/i, '');
	if (/^https?:\/\//i.test(value)) {
		return /\.swf(?:[?#].*)?$/i.test(value) ? value : null;
	}
	if (/^file:\/\//i.test(value)) {
		return /\.swf(?:[?#].*)?$/i.test(value) ? value : null;
	}
	const pathOnly = value.split(/[?#]/)[0];
	if (!/\.swf$/i.test(pathOnly)) return null;
	return pathToFileURL(path.resolve(cwd || process.cwd(), pathOnly)).href;
}

function findSwfArgument(argv, cwd) {
	for (let i = 1; i < argv.length; i++) {
		const arg = argv[i];
		if (!arg || arg.startsWith('-') || arg === '.' || arg === __dirname) continue;
		const swfUrl = toSwfUrl(arg, cwd);
		if (swfUrl) return swfUrl;
	}
	return null;
}

function openUrlInWindow(url) {
	if (!url) return;
	if (!mainWindow || mainWindow.isDestroyed() || !rendererReady) {
		pendingOpenUrl = url;
		return;
	}
	mainWindow.webContents.send('open-file', url);
	if (mainWindow.isMinimized()) mainWindow.restore();
	mainWindow.focus();
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
	app.quit();
} else {
	app.on('second-instance', (event, commandLine, workingDirectory) => {
		if (mainWindow && !mainWindow.isDestroyed()) {
			if (mainWindow.isMinimized()) mainWindow.restore();
			mainWindow.focus();
		}
		const swfUrl = findSwfArgument(commandLine, workingDirectory);
		if (swfUrl) openUrlInWindow(swfUrl);
	});
}

let pluginName = null; //put the right flash plugin in depending on the operating system.
switch (process.platform) {
	case 'win32':
		switch (process.arch) {
			case 'ia32':
				fiae('win32');
			case 'x32':
				pluginName = 'flashver/pepflashplayer32.dll'
				break
			case 'x64':
				pluginName = 'flashver/pepflashplayer64.dll'
				break
		}
		break
	case 'linux':
		switch (process.arch) {
			case 'ia32':
			case 'x32':
				pluginName = 'flashver/libpepflashplayer.so';
				break
			case 'x64':
				pluginName = 'flashver/libpepflashplayer.so';
				break
		}

		// SECURITY NOTE: no-sandbox is required for PPAPI Flash plugin support on Linux
		// This reduces security isolation. Only run in isolated/VM environment.
		app.commandLine.appendSwitch('no-sandbox');
		break
	case 'darwin':
		pluginName = 'flashver/PepperFlashPlayer.plugin'
		break
}
app.commandLine.appendSwitch("disable-renderer-backgrounding");
if (process.platform !== "darwin") {
	app.commandLine.appendSwitch('high-dpi-support', "1");
	//app.commandLine.appendSwitch('force-device-scale-factor', "1");
}
app.commandLine.appendSwitch("--enable-npapi");
if (!app.isPackaged) {
	app.commandLine.appendSwitch("--enable-logging");
	app.commandLine.appendSwitch("--log-level", 4);
}

// SECURITY NOTE: Load PPAPI Flash plugin with error handling
try {
	const isPackaged = __dirname.includes(".asar");
	// 基础资源路径：开发环境用 __dirname，打包后用 process.resourcesPath
	const baseResourcesPath = isPackaged ? process.resourcesPath : __dirname;
	const pluginPath = path.join(baseResourcesPath, pluginName);
	// 版本号只决定浏览器向网页报告的 Flash 版本（Electron 11 不会自己读插件文件，不传则报告 11.2.999.999）。
	// 各平台插件版本并不相同，所以从实际文件读取
	const flashVersion = getFlashVersion(pluginPath);
	if (flashVersion) {
		app.commandLine.appendSwitch('ppapi-flash-path', pluginPath);
		app.commandLine.appendSwitch('ppapi-flash-version', flashVersion);
		console.log(`Flash plugin loaded from: ${pluginPath} (version ${flashVersion})`);
	} else {
		console.warn(`Flash plugin not found: ${pluginPath}`);
	}
} catch (error) {
	console.error('Failed to load Flash plugin:', error);
}
//app.commandLine.appendSwitch('ppapi-flash-path', path.join(__dirname.includes(".asar") ? process.resourcesPath : __dirname, "plugins/" + pluginName));

// SECURITY WARNING: The following flags reduce security isolation and are required for Flash
// - disable-site-isolation-trials: Required for PPAPI plugin content access
// - no-sandbox: Required for PPAPI plugin loading (reduces process isolation)
// - ignore-certificate-errors: Allows Flash content on sites with invalid certificates
// - allow-insecure-localhost: Allows local Flash development
// RECOMMENDATION: Only use this application in an isolated VM or sandbox environment
app.commandLine.appendSwitch('disable-site-isolation-trials');
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('ignore-certificate-errors', 'true');
app.commandLine.appendSwitch('allow-insecure-localhost', 'true');

let sendWindow = (identifier, ...args) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(identifier, ...args);
    }
};

const store = new Store({
  configName: 'user-preferences',
  defaults: {
    windowBounds: { width: 1280, height: 720, max: false },
    adblockEnabled: false
  }
});

let adblocker = null;
let adblockLoadPromise = null;
let adblockState = { enabled: false, status: 'disabled', message: '' };

function updateAdblockState(patch) {
	adblockState = { ...adblockState, ...patch };
	sendWindow('adblock-state', { ...adblockState });
}

async function loadAdblocker() {
	if (adblocker) return adblocker;
	if (!adblockLoadPromise) {
		adblockLoadPromise = (async () => {
			const { ElectronBlocker } = require('@cliqz/adblocker-electron');
			const { fetch } = require('cross-fetch');
			return ElectronBlocker.fromPrebuiltAdsAndTracking(fetch);
		})();
	}
	try {
		adblocker = await adblockLoadPromise;
		adblockLoadPromise = null;
		return adblocker;
	} catch (error) {
		adblockLoadPromise = null;
		throw error;
	}
}

async function applyAdblockPreference() {
	if (!store.get('adblockEnabled')) {
		if (adblocker && mainWindow && !mainWindow.isDestroyed()) {
			try {
				const session = mainWindow.webContents.session;
				if (adblocker.isBlockingEnabled(session)) {
					adblocker.disableBlockingInSession(session);
				}
			} catch (error) {
				console.error('Failed to disable ad blocker:', error);
			}
		}
		updateAdblockState({ enabled: false, status: 'disabled', message: '' });
		return;
	}
	updateAdblockState({ enabled: true, status: 'loading', message: '' });
	try {
		const blocker = await loadAdblocker();
		if (!store.get('adblockEnabled')) {
			updateAdblockState({ enabled: false, status: 'disabled', message: '' });
			return;
		}
		if (!mainWindow || mainWindow.isDestroyed()) return;
		const session = mainWindow.webContents.session;
		if (!blocker.isBlockingEnabled(session)) {
			blocker.enableBlockingInSession(session);
		}
		updateAdblockState({ enabled: true, status: 'enabled', message: '' });
	} catch (error) {
		console.error('Failed to initialize ad blocker:', error);
		updateAdblockState({
			enabled: true,
			status: 'error',
			message: error && error.message ? error.message : String(error)
		});
	}
}

function setAdblockEnabled(enabled) {
	store.set('adblockEnabled', !!enabled);
	applyAdblockPreference();
}

// Add error handlers to catch any unhandled errors
process.on('uncaughtException', (error) => {
	console.error('UNCAUGHT EXCEPTION:', error);
	if (app.isReady()) {
		app.exit(1);
	} else {
		process.exit(1);
	}
});

process.on('unhandledRejection', (reason, promise) => {
	console.error('UNHANDLED REJECTION:', reason);
});

app.on('ready',   () => {
	if (!gotSingleInstanceLock) return;

	// Build and set menu inside ready event (required on macOS)
	const template = [
		{
		  label: 'Flash Browser',
		  visible:true,
		  submenu: [
			{
			  label: 'Exit FullScreen',
			  accelerator: "Esc",
			  visible:false,
			  click(item, focusedWindow) {
					const win = focusedWindow || mainWindow;
					if (win && win.isFullScreen()) {
						win.setFullScreen(false);
					}
				}
			}
		  ]
		}
	];

	try {
		const menu = Menu.buildFromTemplate(template);
		Menu.setApplicationMenu(menu);
	} catch (error) {
		console.error('ERROR building/setting menu:', error);
	}

    const windowBounds = store.get('windowBounds') || {};
    let { width, height, max } = windowBounds;
    let isMax = !!(max || windowBounds.isMax);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 100 || height < 100) {
        width = 1280;
        height = 720;
    }
    let filePath = pendingOpenUrl || findSwfArgument(process.argv, process.cwd()) || 'filePath';
    pendingOpenUrl = null;
    mainWindow = new BrowserWindow({
        width: width,
        height: height,
		titleBarStyle: 'hidden',
		frame: true,
		show:true,
		backgroundColor: '#202124',
        webPreferences: {
            nodeIntegration: true,
            webviewTag: true,
            plugins: true,
	    contextIsolation: false,
	    enableRemoteModule: true,
	    additionalArguments: [filePath]
        }
    });

    // electron-navigation's bundled electron-context-menu@0.9.1 calls the removed
    // webview.getWebContents(). Its menu is disabled in the renderer; attach the
    // main-process context menu to each guest webContents instead.
    mainWindow.webContents.on('did-attach-webview', (event, contents) => {
        const disposeContextMenu = contextMenu({
            ...contextMenuOptions,
            window: contents
        });
        contents.once('destroyed', disposeContextMenu);
    });

    // Inject the compatibility preload into every page loaded in this session
    // (including <webview> guests) before the page's own scripts run.
    mainWindow.webContents.session.setPreloads([path.join(__dirname, 'preload.js')]);

    mainWindow.loadURL(`file://${__dirname}/browser.html`);

	// Uncomment to open DevTools for debugging:
	// mainWindow.webContents.openDevTools();

	
	// Modify the user agent for DarkOrbit/WhatsApp requests and record SWF URLs.
	const filter = { urls: ['*://*/*'] };

	mainWindow.webContents.session.webRequest.onBeforeSendHeaders(filter, (details, callback) => {
		const url = details.url || '';
		if (isSwfUrl(url)) {
			recordSwf(details);
		} else {
			let hostname = '';
			try {
				hostname = new URL(url).hostname.toLowerCase();
			} catch (error) {
				hostname = '';
			}
			const isDarkOrbit = hostname === 'darkorbit.com' || hostname.endsWith('.darkorbit.com');
			const isWhatsApp = hostname === 'whatsapp.com' || hostname.endsWith('.whatsapp.com');
			if (isDarkOrbit || isWhatsApp) {
				details.requestHeaders['X-APP'] = app.getVersion();
				details.requestHeaders['User-Agent'] = isWhatsApp
					? "Mozilla/5.0 (Macintosh; Intel Mac OS X 11_2_1) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.0.3 Safari/605.1.15"
					: 'BigpointClient/1.4.6';
			}
		}
		callback({ requestHeaders: details.requestHeaders });
	});

	// SECURITY: Add Content Security Policy headers for HTML documents without one.
	mainWindow.webContents.session.webRequest.onHeadersReceived((details, callback) => {
		const responseHeaders = details.responseHeaders || {};
		const headerNames = Object.keys(responseHeaders);
		let contentType = '';
		for (const name of headerNames) {
			if (name.toLowerCase() === 'content-type') {
				contentType = (responseHeaders[name] || []).join(';').toLowerCase();
				break;
			}
		}
		if (isSwfUrl(details.url) || contentType.includes('application/x-shockwave-flash') || contentType.includes('application/futuresplash')) {
			recordSwf(details);
		}
		const isDocument = details.resourceType === 'mainFrame' || details.resourceType === 'subFrame';
		const hasCsp = headerNames.some(name => name.toLowerCase() === 'content-security-policy');
		if (isDocument && !hasCsp && !isSwfUrl(details.url) && /^https?:\/\//i.test(details.url || '')) {
			const csp = [
				"default-src 'self' data: blob: http: https:;",
				"script-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob: http: https:;",
				"style-src 'self' 'unsafe-inline' data: blob: http: https:;",
				"img-src 'self' data: blob: http: https:;",
				"media-src 'self' data: blob: http: https:;",
				"object-src 'self' data: blob: http: https:;",
				"connect-src 'self' data: blob: http: https: ws: wss:;",
				"frame-src 'self' data: blob: http: https:;"
			].join(' ');
			const nextHeaders = { ...responseHeaders };
			nextHeaders['Content-Security-Policy'] = [csp];
			callback({ responseHeaders: nextHeaders });
		} else {
			callback({ responseHeaders });
		}
	});
    
    mainWindow.on('closed', () => {
        rendererReady = false;
        mainWindow = null;
    });
	
	
	

	
	 
	mainWindow.once('ready-to-show', () => {
		if(isMax) {	
		if(process.platform === "win32"){
			mainWindow.maximize();
			
		}
		else{
			mainWindow.setFullScreen(true)
		}
		
		
	 }
     mainWindow.show()
     if (mainWindow.isFocused()) {
         registerAppShortcuts();
     }
	})
	mainWindow.on('enter-full-screen', sendFullscreenState);
	mainWindow.on('leave-full-screen', sendFullscreenState);
	mainWindow.webContents.on('did-finish-load', () => {
		rendererReady = true;
		sendFullscreenState();
		if (pendingOpenUrl) {
			const url = pendingOpenUrl;
			pendingOpenUrl = null;
			mainWindow.webContents.send('open-file', url);
		}
	});


	// Keep the browser UI zoom within the same range as web page zoom.
	mainWindow.webContents.setVisualZoomLevelLimits(1, 5).catch((err) => console.error('Failed to set zoom limits:', err));
   
   
	let boundsSaveTimer = null;
	function saveWindowBounds() {
		if (!mainWindow || mainWindow.isDestroyed()) return;
		const isMax = mainWindow.isMaximized() || mainWindow.isFullScreen();
		const stored = store.get('windowBounds') || {};
		let width = Number.isFinite(stored.width) ? stored.width : 1280;
		let height = Number.isFinite(stored.height) ? stored.height : 720;
		if (!isMax) {
			const bounds = mainWindow.getBounds();
			width = bounds.width;
			height = bounds.height;
		}
		store.set('windowBounds', { width, height, max: isMax });
	}
	function scheduleSaveWindowBounds() {
		if (boundsSaveTimer) clearTimeout(boundsSaveTimer);
		boundsSaveTimer = setTimeout(() => {
			boundsSaveTimer = null;
			saveWindowBounds();
		}, 250);
	}
	mainWindow.on('resize', scheduleSaveWindowBounds);
	mainWindow.on('maximize', scheduleSaveWindowBounds);
	mainWindow.on('unmaximize', scheduleSaveWindowBounds);
	mainWindow.on('enter-full-screen', scheduleSaveWindowBounds);
	mainWindow.on('leave-full-screen', scheduleSaveWindowBounds);
	mainWindow.on('close', () => {
		if (boundsSaveTimer) {
			clearTimeout(boundsSaveTimer);
			boundsSaveTimer = null;
		}
		saveWindowBounds();
	});


	
	ipcMain.on('download-button', async (event, info = {}) => {
		const webContentsId = info && typeof info.webContentsId === 'number' ? info.webContentsId : null;
		const activeUrl = info && typeof info.url === 'string' ? info.url : null;
		const url = (webContentsId !== null && swfByWebContents.get(webContentsId)) ||
			(activeUrl && (isSwfUrl(activeUrl) || /^file:\/\//i.test(activeUrl)) ? activeUrl : null) ||
			lastFallbackSwfURL;
		if (!url || !/^(https?:|file:)/i.test(url)) {
			console.warn('No SWF URL found for the current tab');
			if (mainWindow && !mainWindow.isDestroyed()) {
				dialog.showMessageBox(mainWindow, {
					type: 'info',
					message: 'No SWF file was found in the current tab.'
				});
			}
			return;
		}
		const winX = BrowserWindow.getFocusedWindow() || mainWindow;
		if (!winX) return;
		try {
			await download(winX, url);
		} catch (error) {
			console.error('Failed to download SWF:', error);
		}
	});


	ipcMain.on('fullScreen-click', toggleWindowFullScreen);
	ipcMain.on('exit-fullscreen', exitFullScreen);
	ipcMain.on('clearChache-click', clearCacheFunction);

	function sendFullscreenState() {
		if (mainWindow && !mainWindow.isDestroyed()) {
			mainWindow.webContents.send('fullscreen-state', mainWindow.isFullScreen());
		}
	}

	function toggleWindowFullScreen() {
		if (mainWindow && !mainWindow.isDestroyed()) {
			mainWindow.setFullScreen(!mainWindow.isFullScreen());
		}
	}

	function exitFullScreen() {
		if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen()) {
			mainWindow.setFullScreen(false);
		}
	}

	async function clearCacheFunction() {
		if (!mainWindow || mainWindow.isDestroyed()) {
			return;
		}
		try {
			await mainWindow.webContents.session.clearCache();
		} catch (error) {
			console.error('Failed to clear cache:', error);
			return;
		}
		app.relaunch();
		app.exit();
	}

	const appShortcuts = [
		['CTRL+SHIFT+q', () => sendWindow('new-tab')],
		['CommandOrControl+F', () => sendWindow('on-find')],
		['CTRL+SHIFT+I', () => {
			if (mainWindow && !mainWindow.isDestroyed()) {
				mainWindow.webContents.openDevTools();
			}
		}],
		['CmdOrCtrl+=', () => sendWindow('zoom-page', 0.2)],
		['CmdOrCtrl+-', () => sendWindow('zoom-page', -0.2)],
		['CmdOrCtrl+0', () => sendWindow('zoom-page', 0)],
		['CTRL+SHIFT+F10', () => clearCacheFunction()]
	];

	function registerAppShortcuts() {
		if (!mainWindow || mainWindow.isDestroyed()) return;
		for (const [accelerator, handler] of appShortcuts) {
			if (!globalShortcut.isRegistered(accelerator)) {
				const registered = globalShortcut.register(accelerator, handler);
				if (!registered) {
					console.warn('Failed to register shortcut:', accelerator);
				}
			}
		}
	}

	function unregisterAppShortcuts() {
		globalShortcut.unregisterAll();
	}

	app.on('browser-window-focus', registerAppShortcuts);
	app.on('browser-window-blur', unregisterAppShortcuts);

		
	mainWindow.webContents.zoomFactor = 1;

	ipcMain.on('get-adblock-state', (event) => {
		event.sender.send('adblock-state', { ...adblockState });
	});
	ipcMain.on('set-adblock', (event, enabled) => {
		setAdblockEnabled(!!enabled);
	});
	applyAdblockPreference();
});

app.on('open-file', (event, filePath) => {
    event.preventDefault();
    const swfUrl = toSwfUrl(filePath);
    if (swfUrl) openUrlInWindow(swfUrl);
});


exports.sethome = (a) => homeSetter(a);
	
function homeSetter(a){
     store.set('homepage', a );
};

exports.setFavorite = (a) => favoriteSetter(a);
	
function favoriteSetter(a){
     let fav = store.get('favorites');
	 if (!Array.isArray(fav)) {
		 fav = [];
	 }
	 if(fav.indexOf(a) === -1) {
	     fav.push(a);
		 store.set('favorites', fav);
		 settingsShow(true);
	 }
};

exports.removeAllFav = (a) => removeAllFav(a);

function removeAllFav(){
    
	 let fav2 = [] 
	
	 store.set('favorites', fav2);
	 settingsShow(true);
};


exports.removeFav = (a) => removeFav(a);

function removeFav(a){
     let fav = store.get('favorites');
	 if (!Array.isArray(fav)) {
		 fav = [];
	 }
	 let fav2 = [] 
	 for ( var i=0; i<fav.length; i++){
		if(i!=a && typeof fav[i] === 'string'){
			fav2.push(fav[i])
		}
	 }
	 store.set('favorites', fav2);
	 settingsShow(true);
};

exports.showSettings = (a) => settingsShow(a);
	
function settingsShow(a){
	let fav = store.get('favorites');
	if (!Array.isArray(fav)) {
		fav = [];
	}
	sendWindow('ping', fav, a);
};


app.on('window-all-closed', () => {
    //if (process.platform !== 'darwin') {
        app.quit();
    //}
});




