// Shared localization dictionary for the main process and the browser UI.
// The start page keeps its own tiny inline dictionary because it runs as a
// <webview> guest without Node.js integration.

const SUPPORTED_LOCALES = ['en', 'zh-CN'];
const LANGUAGE_PREFERENCES = ['auto', ...SUPPORTED_LOCALES];

const MESSAGES = {
  en: {
    window: {
      minimize: 'Minimize',
      maximize: 'Maximize',
      restore: 'Restore',
      close: 'Close'
    },
    overlay: {
      close: 'Close',
      settingsTitle: 'Settings',
      general: 'General',
      privacy: 'Privacy and security',
      favorites: 'Favorites',
      bookmarksBar: 'Bookmarks bar',
      showBookmarksBar: 'Show bookmarks bar',
      showBookmarksBarDesc: 'Show saved favorites below the toolbar when favorites are available.',
      webCompat: 'Modern web compatibility',
      webCompatDesc: 'Apply modern CSS and JavaScript compatibility fixes to web pages. Changes take effect after restarting Flash Browser.',
      clearCache: 'Clear cache and restart',
      clearCacheDesc: 'Delete temporary browser data, then relaunch Flash Browser.',
      clearCacheAction: 'Clear cache',
      clearFavorites: 'Clear all favorites',
      clearFavoritesDesc: 'Remove every saved favorite from this browser.',
      clearFavoritesAction: 'Clear all',
      blockAds: 'Block ads and trackers',
      blockAdsDesc: 'Use filter lists to block ads, trackers, and other intrusive content.',
      language: 'Language',
      languageDesc: 'Choose the language used for menus and browser controls.',
      languageAuto: 'System default',
      theme: 'Theme',
      themeDesc: 'Follow the appearance of the system, or choose a light or dark appearance for the browser interface.',
      themeSystem: 'System default',
      themeLight: 'Light',
      themeDark: 'Dark',
      searchEngine: 'Search engine',
      searchEngineDesc: 'Choose the default search engine for the start page, address bar, and error page.',
      searchEngineGoogle: 'Google',
      searchEngineBaidu: 'Baidu',
      searchEngineBing: 'Bing',
      remove: 'Remove',
      noFavorites: 'No favorites saved yet',
      about: 'About',
      version: 'Version',
      license: 'License',
      repository: 'Repository (Maintainer: Sinryou)'
    },
    toolbar: {
      favorite: 'Set as Favorite',
      unfavorite: 'Remove from favorites',
      home: 'Set as homepage (empty address restores default)',
      zoomIn: 'Zoom In',
      zoomOut: 'Zoom Out',
      saveSwf: 'Save SWF',
      fullscreen: 'Full Screen',
      mute: 'Mute/Unmute',
      settings: 'Show/Hide Settings',
      downloads: 'Downloads'
    },
    toast: {
      favoriteAdded: 'Added to favorites',
      favoriteRemoved: 'Removed from favorites',
      homepageSet: 'Homepage set',
      homepageReset: 'Default start page restored',
      fullscreenEntered: 'Press F11 to exit full screen',
      fullscreenExited: 'Exited full screen',
      muted: 'Muted',
      unmuted: 'Unmuted',
      zoomLevel: 'Zoom: {zoom}%',
      saved: 'Saved {filename}',
      saveFailed: 'The file could not be saved'
    },
    downloads: {
      title: 'Downloads',
      waiting: 'Waiting for the save location…',
      completed: 'Completed',
      failed: 'Failed',
      cancel: 'Cancel download',
      cancelAll: 'Cancel all'
    },
    bookmarks: {
      hideBar: 'Hide bookmarks bar',
      addFavorite: 'Add new favorite',
      editAlias: 'Change alias',
      moveEarlier: 'Move earlier',
      moveLater: 'Move later',
      delete: 'Delete',
      addTitle: 'Add new favorite',
      editAliasTitle: 'Change alias',
      urlLabel: 'URL',
      aliasLabel: 'Alias',
      aliasPlaceholder: 'Optional name shown on the bookmarks bar',
      save: 'Save',
      cancel: 'Cancel',
      invalidUrl: 'Enter a valid http(s) or file URL'
    },
    adblock: {
      loading: 'Loading...',
      enabled: 'Enabled',
      failed: 'Failed: {message}',
      unknownError: 'unknown error'
    },
    nav: {
      back: 'Go back',
      forward: 'Go forward',
      reload: 'Reload page',
      address: 'Enter an address or search term',
      newTab: 'Add new tab'
    },
    tabs: {
      localFile: 'Local file'
    },
    tabMenu: {
      newTab: 'New tab',
      reload: 'Reload',
      duplicate: 'Duplicate tab',
      close: 'Close tab',
      closeOthers: 'Close other tabs',
      closeTabsToTheRight: 'Close tabs to the right'
    },
    errorPage: {
      title: 'This page failed to load',
      detail: 'ERROR [ {code}, {description} ]',
      checkAddress: 'Check the address: {url}',
      reloadLink: 'Reload the page',
      search: 'Search this address',
      reloadButton: 'Reload'
    },
    menu: {
      file: 'File',
      edit: 'Edit',
      view: 'View',
      window: 'Window',
      toggleFullScreen: 'Toggle Full Screen',
      about: 'About Flash Browser',
      services: 'Services',
      hide: 'Hide Flash Browser',
      hideOthers: 'Hide Others',
      unhide: 'Show All',
      quit: 'Quit Flash Browser',
      undo: 'Undo',
      redo: 'Redo',
      cut: 'Cut',
      copy: 'Copy',
      paste: 'Paste',
      delete: 'Delete',
      selectAll: 'Select All',
      minimize: 'Minimize',
      zoom: 'Zoom',
      front: 'Bring All to Front',
      close: 'Close Window'
    },
    contextMenu: {
      noGuesses: 'No Guesses Found',
      learnSpelling: 'Learn Spelling',
      lookUpSelection: 'Look Up “{selection}”',
      searchWithGoogle: 'Search with Google',
      searchWithBaidu: 'Search with Baidu',
      searchWithBing: 'Search with Bing',
      cut: 'Cut',
      copy: 'Copy',
      paste: 'Paste',
      selectAll: 'Select All',
      saveImage: 'Save Image',
      saveImageAs: 'Save Image As…',
      saveVideo: 'Save Video',
      saveVideoAs: 'Save Video As…',
      copyImage: 'Copy Image',
      copyImageAddress: 'Copy Image Address',
      copyVideoAddress: 'Copy Video Address',
      openLinkInNewTab: 'Open Link in New Tab',
      copyLink: 'Copy Link',
      saveLinkAs: 'Save Link As…',
      inspect: 'Inspect Element',
      services: 'Services'
    },
    dialog: {
      noSwfFound: 'No SWF file was found in the current tab.',
      ok: 'OK',
      saveImageAs: 'Save Image As',
      clearCacheTitle: 'Clear cache and restart?',
      clearCacheDetail: 'The cache will be cleared and Flash Browser will restart. Open tabs will be closed.',
      clearCacheConfirm: 'Clear and restart',
      webCompatRestartTitle: 'Restart to apply the change?',
      webCompatRestartDetail: 'The page cache will be cleared and Flash Browser will restart to apply the modern web compatibility change. Open tabs will be closed.',
      webCompatRestartConfirm: 'Restart',
      clearFavoritesTitle: 'Clear all favorites?',
      clearFavoritesDetail: 'All favorites ({count}) and their aliases will be removed. This cannot be undone.',
      cancel: 'Cancel'
    }
  },
  'zh-CN': {
    window: {
      minimize: '最小化',
      maximize: '最大化',
      restore: '还原',
      close: '关闭'
    },
    overlay: {
      close: '关闭',
      settingsTitle: '设置',
      general: '常规',
      privacy: '隐私和安全',
      favorites: '收藏夹',
      bookmarksBar: '书签栏',
      showBookmarksBar: '显示书签栏',
      showBookmarksBarDesc: '有收藏时在工具栏下方显示书签栏。',
      webCompat: '现代网页兼容',
      webCompatDesc: '为网页应用现代 CSS 和 JavaScript 兼容修正。更改将在重启 Flash Browser 后生效。',
      clearCache: '清除缓存并重启',
      clearCacheDesc: '删除临时浏览器数据，然后重新启动 Flash Browser。',
      clearCacheAction: '清除缓存',
      clearFavorites: '清除所有收藏',
      clearFavoritesDesc: '移除当前浏览器中保存的全部收藏。',
      clearFavoritesAction: '全部清除',
      blockAds: '拦截广告和跟踪器',
      blockAdsDesc: '使用过滤规则拦截广告、跟踪器及其他干扰内容。',
      language: '语言',
      languageDesc: '选择菜单和浏览器控件使用的语言。',
      languageAuto: '跟随系统',
      theme: '主题',
      themeDesc: '跟随系统的外观，或为浏览器界面选择亮色或暗色。',
      themeSystem: '系统',
      themeLight: '亮色',
      themeDark: '暗色',
      searchEngine: '搜索引擎',
      searchEngineDesc: '选择起始页、地址栏和错误页默认使用的搜索引擎。',
      searchEngineGoogle: '谷歌',
      searchEngineBaidu: '百度',
      searchEngineBing: '必应',
      remove: '移除',
      noFavorites: '暂无收藏',
      about: '关于',
      version: '版本',
      license: '许可证',
      repository: '仓库（维护者：Sinryou）'
    },
    toolbar: {
      favorite: '设为收藏',
      unfavorite: '取消收藏',
      home: '设为主页（地址栏为空时恢复默认）',
      zoomIn: '放大',
      zoomOut: '缩小',
      saveSwf: '保存 SWF',
      fullscreen: '全屏',
      mute: '静音/取消静音',
      settings: '显示/隐藏设置',
      downloads: '下载'
    },
    toast: {
      favoriteAdded: '收藏成功',
      favoriteRemoved: '已取消收藏',
      homepageSet: '已设为主页',
      homepageReset: '已恢复默认起始页',
      fullscreenEntered: '按F11退出全屏',
      fullscreenExited: '已退出全屏',
      muted: '已静音',
      unmuted: '退出静音',
      zoomLevel: '缩放：{zoom}%',
      saved: '已保存 {filename}',
      saveFailed: '文件保存失败'
    },
    downloads: {
      title: '下载',
      waiting: '等待选择保存位置…',
      completed: '已完成',
      failed: '下载失败',
      cancel: '取消下载',
      cancelAll: '全部取消'
    },
    bookmarks: {
      hideBar: '隐藏书签栏',
      addFavorite: '添加新收藏项',
      editAlias: '修改别名',
      moveEarlier: '前移收藏项',
      moveLater: '后移收藏项',
      delete: '删除',
      addTitle: '添加新收藏项',
      editAliasTitle: '修改别名',
      urlLabel: '网址',
      aliasLabel: '别名',
      aliasPlaceholder: '可选，显示在书签栏的名称',
      save: '保存',
      cancel: '取消',
      invalidUrl: '请输入有效的 http(s) 或 file 地址'
    },
    adblock: {
      loading: '加载中...',
      enabled: '已启用',
      failed: '失败：{message}',
      unknownError: '未知错误'
    },
    nav: {
      back: '后退',
      forward: '前进',
      reload: '刷新页面',
      address: '输入网址或搜索内容',
      newTab: '新建标签页'
    },
    tabs: {
      localFile: '本地文件'
    },
    tabMenu: {
      newTab: '新建标签页',
      reload: '重新加载',
      duplicate: '复制标签页',
      close: '关闭标签页',
      closeOthers: '关闭其他标签页',
      closeTabsToTheRight: '关闭右侧标签页'
    },
    errorPage: {
      title: '此页面加载失败',
      detail: '错误 [ {code}, {description} ]',
      checkAddress: '检查地址：{url}',
      reloadLink: '重新加载页面',
      search: '搜索此地址',
      reloadButton: '重新加载'
    },
    menu: {
      file: '文件',
      edit: '编辑',
      view: '视图',
      window: '窗口',
      toggleFullScreen: '切换全屏',
      about: '关于 Flash Browser',
      services: '服务',
      hide: '隐藏 Flash Browser',
      hideOthers: '隐藏其他',
      unhide: '全部显示',
      quit: '退出 Flash Browser',
      undo: '撤销',
      redo: '重做',
      cut: '剪切',
      copy: '复制',
      paste: '粘贴',
      delete: '删除',
      selectAll: '全选',
      minimize: '最小化',
      zoom: '缩放',
      front: '前置全部窗口',
      close: '关闭窗口'
    },
    contextMenu: {
      noGuesses: '没有拼写建议',
      learnSpelling: '学习拼写',
      lookUpSelection: '查询“{selection}”',
      searchWithGoogle: '使用谷歌搜索',
      searchWithBaidu: '使用百度搜索',
      searchWithBing: '使用必应搜索',
      cut: '剪切',
      copy: '复制',
      paste: '粘贴',
      selectAll: '全选',
      saveImage: '保存图像',
      saveImageAs: '图像另存为…',
      saveVideo: '保存视频',
      saveVideoAs: '视频另存为…',
      copyImage: '复制图像',
      copyImageAddress: '复制图像地址',
      copyVideoAddress: '复制视频地址',
      openLinkInNewTab: '在新标签页中打开链接',
      copyLink: '复制链接',
      saveLinkAs: '链接另存为…',
      inspect: '检查元素',
      services: '服务'
    },
    dialog: {
      noSwfFound: '当前标签页中未找到 SWF 文件。',
      ok: '确定',
      saveImageAs: '图像另存为',
      clearCacheTitle: '清除缓存并重启？',
      clearCacheDetail: '将清除缓存并重新启动 Flash Browser，所有打开的标签页都会被关闭。',
      clearCacheConfirm: '清除并重启',
      webCompatRestartTitle: '重启以应用更改？',
      webCompatRestartDetail: '将清除页面缓存并重新启动 Flash Browser，以应用现代网页兼容设置的更改。所有打开的标签页都会被关闭。',
      webCompatRestartConfirm: '重启',
      clearFavoritesTitle: '清除全部收藏？',
      clearFavoritesDetail: '将移除全部收藏（{count} 个）及其别名，此操作无法撤销。',
      cancel: '取消'
    }
  }
};

function normalizeLanguagePreference(value) {
  return LANGUAGE_PREFERENCES.includes(value) ? value : 'auto';
}

function resolveLocale(preference, systemLocale) {
  if (SUPPORTED_LOCALES.includes(preference)) {
    return preference;
  }
  const system = String(systemLocale || '').toLowerCase();
  return system.startsWith('zh') ? 'zh-CN' : 'en';
}

function lookupMessage(locale, key) {
  const parts = String(key).split('.');
  let value = MESSAGES[locale] || MESSAGES.en;
  for (const part of parts) {
    if (!value || typeof value !== 'object') return undefined;
    value = value[part];
  }
  return value;
}

function createTranslator(locale) {
  const normalized = SUPPORTED_LOCALES.includes(locale) ? locale : 'en';
  return function t(key, vars) {
    let value = lookupMessage(normalized, key);
    if (typeof value !== 'string') {
      value = lookupMessage('en', key);
    }
    if (typeof value !== 'string') {
      value = key;
    }
    if (vars) {
      value = value.replace(/\{(\w+)\}/g, (match, name) => {
        return Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match;
      });
    }
    return value;
  };
}

module.exports = {
  LANGUAGE_PREFERENCES,
  normalizeLanguagePreference,
  resolveLocale,
  createTranslator
};
