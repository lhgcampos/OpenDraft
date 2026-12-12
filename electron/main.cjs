const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, protocol, screen,
  session, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { registerStorage } = require('./storage.cjs');
const { registerSpeech, systemFontForText } = require('./system-services.cjs');
const labels = require('./menu-labels.json');

const APP_URL = 'app://opendraft/';
const rendererRoot = path.join(__dirname, '..', 'frontend', 'dist');
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob:",
  "media-src 'self' blob: data:",
  "connect-src 'self' blob: data:",
  "worker-src 'self' blob:",
  "frame-src 'self' blob: data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');
const MIME = {
  '.avif': 'image/avif', '.css': 'text/css; charset=utf-8', '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8', '.ico': 'image/x-icon', '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.otf': 'font/otf', '.pdf': 'application/pdf',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ttf': 'font/ttf',
  '.wasm': 'application/wasm', '.webp': 'image/webp', '.woff': 'font/woff', '.woff2': 'font/woff2',
};
const openable = new Set(['.fdx', '.fountain', '.fadein', '.highland', '.wdz', '.celtx', '.osf',
  '.odraft', '.pdf', '.txt', '.docx', '.wdt', '.rtf']);

const editors = new Map();
const panels = new Map();
const registered = new Map();
const launchFiles = [];
let nextWindow = 2;
let closeSequence = 0;
let menuLanguage = 'en';
let storage;
let ready = false;
let quitting = false;
let placement;

app.setName('OpenDraft');
const testProfile = process.env.OPENDRAFT_TEST_PROFILE;
if (testProfile && path.isAbsolute(testProfile)) {
  app.setPath('userData', testProfile);
}
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-component-extensions-with-background-pages');
app.commandLine.appendSwitch('no-pings');

protocol.registerSchemesAsPrivileged([{
  scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true },
}]);

function localUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'app:' && url.hostname === 'opendraft' &&
      !url.port && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

async function serveRenderer(request) {
  const url = localUrl(request.url);
  if (!url || (request.method !== 'GET' && request.method !== 'HEAD')) {
    return new Response(null, { status: 403 });
  }
  if (url.pathname === '/local-asset') {
    const response = await storage.serveAsset(request);
    const headers = new Headers(response.headers);
    headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(response.body, { status: response.status, headers });
  }
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return new Response(null, { status: 400 });
  }
  if (pathname.includes('\\') || pathname.includes('\0') ||
    pathname.split('/').includes('..')) return new Response(null, { status: 403 });
  // BrowserRouter uses this document for same-origin navigation.
  const relative = pathname === '/' || !path.extname(pathname) ? 'index.html' : pathname.slice(1);
  const file = path.resolve(rendererRoot, relative);
  if (!file.startsWith(rendererRoot + path.sep)) return new Response(null, { status: 403 });
  try {
    const body = await fs.readFile(file);
    const headers = {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': CSP,
    };
    return new Response(request.method === 'HEAD' ? null : body, { headers });
  } catch {
    return new Response(null, { status: 404 });
  }
}

function handle(command, handler) {
  if (registered.has(command)) throw new Error(`Duplicate desktop operation: ${command}`);
  registered.set(command, handler);
}

ipcMain.handle('opendraft:invoke', (event, command, args) => {
  const sender = event.sender;
  const win = BrowserWindow.fromWebContents(sender);
  if (!win || !editors.has(win) || event.senderFrame !== sender.mainFrame ||
      !localUrl(event.senderFrame.url)) {
    throw new Error('Untrusted desktop request');
  }
  const handler = registered.get(command);
  if (!handler) throw new Error('Unsupported desktop operation');
  if (args != null && (typeof args !== 'object' || Array.isArray(args))) {
    throw new Error('Invalid desktop arguments');
  }
  return handler(win, args ?? {});
});

function send(win, event, data) {
  if (!win.isDestroyed()) win.webContents.send(`opendraft:event:${event}`, data);
}

function bringForward(win) {
  if (!win || win.isDestroyed()) return false;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  return true;
}

function rebuildMenu() {
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null);
    return;
  }
  const t = labels[menuLanguage] || labels.en;
  const role = (name, label) => ({ role: name, label: t[label] });
  const separator = { type: 'separator' };
  const windows = [...editors].map(([win]) => ({ label: win.getTitle(), click: () => bringForward(win) }));
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'OpenDraft', submenu: [
      role('about', 'about'), separator, role('services', 'services'), separator,
      role('hide', 'hide'), role('hideOthers', 'hide_others'), role('unhide', 'show_all'),
      separator, role('quit', 'quit'),
    ] },
    { label: t.edit, submenu: [
      role('undo', 'undo'), role('redo', 'redo'), separator, role('cut', 'cut'),
      role('copy', 'copy'), role('paste', 'paste'), role('selectAll', 'select_all'),
    ] },
    { label: t.window, submenu: [
      role('minimize', 'minimize'), role('zoom', 'zoom'), separator,
      role('close', 'close_window'), ...(windows.length ? [separator, ...windows] : []),
    ] },
  ]));
}

function onScreen(bounds, minimum = { width: 800, height: 600 }) {
  const { workArea } = bounds ? screen.getDisplayMatching(bounds) : screen.getPrimaryDisplay();
  const width = Math.min(workArea.width, Math.max(minimum.width, bounds?.width ?? 1280));
  const height = Math.min(workArea.height, Math.max(minimum.height, bounds?.height ?? 800));
  const x = Math.min(Math.max(workArea.x, bounds?.x ?? workArea.x + (workArea.width - width) / 2),
    workArea.x + workArea.width - width);
  const y = Math.min(Math.max(workArea.y, bounds?.y ?? workArea.y + (workArea.height - height) / 2),
    workArea.y + workArea.height - height);
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

function guardNavigation(contents) {
  contents.on('will-navigate', (event) => event.preventDefault());
  contents.on('will-redirect', (event) => event.preventDefault());
  contents.on('will-attach-webview', (event) => event.preventDefault());
}

function allowPanelPopouts(win) {
  win.webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (url !== 'about:blank' || !/^opendraft-panel-[a-z0-9]{1,16}-[0-9]{1,8}$/.test(frameName)) {
      return { action: 'deny' };
    }
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        autoHideMenuBar: true,
        parent: win,
        webPreferences: { preload: undefined, sandbox: true, contextIsolation: true,
          nodeIntegration: false, webviewTag: false, devTools: !app.isPackaged },
      },
    };
  });
  win.webContents.on('did-create-window', (child, { frameName }) => {
    panels.set(child, { owner: win, id: frameName.slice('opendraft-panel-'.length) });
    guardNavigation(child.webContents);
    child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    child.on('closed', () => panels.delete(child));
  });
}

const placementFile = () => path.join(app.getPath('userData'), 'window-placement.json');

async function readPlacement() {
  try {
    const value = JSON.parse(await fs.readFile(placementFile(), 'utf8'));
    if (['x', 'y', 'width', 'height'].every(key => Number.isSafeInteger(value[key]))) return value;
  } catch {
    // First launch or incomplete window metadata.
  }
  return null;
}

function createEditor({ origin, filename } = {}) {
  const label = editors.size ? `main-${nextWindow++}` : 'main';
  const previous = origin?.getNormalBounds();
  const bounds = previous ? { ...previous, x: previous.x + 30, y: previous.y + 30 } : placement;
  const win = new BrowserWindow({
    ...onScreen(bounds), minWidth: 800, minHeight: 600, title: 'OpenDraft', show: false,
    autoHideMenuBar: true, backgroundColor: '#17191d',
    icon: path.join(__dirname, 'icons', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      additionalArguments: [`--opendraft-label=${label}`],
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });
  const state = { label, filename, watchClose: false, allowClose: false, pending: null };
  editors.set(win, state);
  guardNavigation(win.webContents);
  allowPanelPopouts(win);

  win.on('close', event => {
    if (!state.watchClose || state.allowClose) {
      state.allowClose = false;
      return;
    }
    event.preventDefault();
    if (state.pending) return;
    const id = ++closeSequence;
    const timeout = setTimeout(() => { state.pending = null; }, 10_000);
    state.pending = { id, timeout };
    send(win, 'window:closeRequested', { id });
  });
  win.on('closed', () => {
    clearTimeout(state.pending?.timeout);
    editors.delete(win);
    rebuildMenu();
  });
  const resetCloseWatch = () => {
    clearTimeout(state.pending?.timeout);
    state.pending = null;
    state.watchClose = false;
  };
  win.webContents.on('render-process-gone', resetCloseWatch);
  win.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) resetCloseWatch();
  });

  const rememberPlacement = () => {
    if (label !== 'main' || win.isDestroyed()) return;
    placement = win.getNormalBounds();
    // Window placement is independent from the user's screenplay/library.
    fs.writeFile(placementFile(), JSON.stringify(placement), { mode: 0o600 }).catch(console.error);
  };
  win.on('resized', rememberPlacement);
  win.on('moved', rememberPlacement);
  win.once('ready-to-show', () => {
    if (process.env.OPENDRAFT_BACKGROUND === '1') win.showInactive();
    else win.show();
  });
  win.on('focus', rebuildMenu);
  void win.loadURL(APP_URL).catch(error => {
    console.error('Could not load OpenDraft', error);
    win.destroy();
    app.exit(1);
  });
  rebuildMenu();
  return win;
}

function argvFiles(argv, workingDirectory) {
  return argv.slice(app.isPackaged ? 1 : 2)
    .filter(value => !value.startsWith('-') && openable.has(path.extname(value).toLowerCase()))
    .map(value => path.resolve(workingDirectory, value));
}

async function openFile(filename) {
  if (!ready) {
    launchFiles.push(filename);
    return;
  }
  try {
    const approved = await storage.authorizeOpenPath(filename);
    createEditor({ origin: BrowserWindow.getFocusedWindow() ?? editors.keys().next().value, filename: approved });
    app.addRecentDocument(approved);
  } catch {
    dialog.showErrorBox('OpenDraft', 'The selected screenplay could not be opened.');
  }
}

function registerWindowOperations() {
  function closeApproved(win) {
    if (win.isDestroyed()) return;
    editors.get(win).allowClose = true;
    win.close();
  }

  handle('app:getVersion', () => app.getVersion());
  handle('set_window_title', (win, { title }) => {
    win.setTitle(typeof title === 'string' && title.trim() ? title.slice(0, 512) : 'OpenDraft');
    rebuildMenu();
  });
  handle('set_native_menu_language', (_win, { lang }) => {
    menuLanguage = typeof lang === 'string' && Object.hasOwn(labels, lang) ? lang : 'en';
    rebuildMenu();
  });
  handle('open_new_window', win => { createEditor({ origin: win }); });
  handle('list_windows', () => [...editors].map(([win, { label }]) => ({ label, title: win.getTitle() })));
  handle('focus_window', (_win, { label }) => {
    const result = [...editors].find(([, entry]) => entry.label === label);
    if (!bringForward(result?.[0])) throw new Error('That window has since been closed.');
  });
  handle('supports_multiple_windows', () => true);
  handle('get_opened_file', win => {
    const state = editors.get(win);
    const filename = state.filename ?? null;
    state.filename = undefined;
    return filename;
  });
  handle('window:setFullscreen', (win, { value }) => win.setFullScreen(value === true));
  handle('window:setTheme', (_win, { theme }) => {
    nativeTheme.themeSource = theme === 'dark' || theme === 'light' ? theme : 'system';
  });
  handle('window:watchClose', (win, { enabled }) => { editors.get(win).watchClose = enabled === true; });
  handle('window:closeResponse', (win, { id, prevented }) => {
    const entry = editors.get(win);
    if (entry.pending?.id !== id) return;
    clearTimeout(entry.pending.timeout);
    entry.pending = null;
    if (!prevented) setImmediate(() => closeApproved(win));
  });
  handle('window:destroy', win => { setImmediate(() => closeApproved(win)); });
  handle('window:innerPosition', win => {
    const { x, y } = win.getContentBounds();
    return { x, y };
  });
  handle('window:outerPosition', win => {
    const [x, y] = win.getPosition();
    return { x, y };
  });
  handle('window:outerSize', win => {
    const { width, height } = win.getBounds();
    return { width, height };
  });
  handle('window:scaleFactor', () => 1);
  handle('window:availableMonitors', () => screen.getAllDisplays().map(display => ({
    position: { x: display.bounds.x, y: display.bounds.y },
    size: { width: display.bounds.width, height: display.bounds.height },
    workArea: {
      position: { x: display.workArea.x, y: display.workArea.y },
      size: { width: display.workArea.width, height: display.workArea.height },
    },
    scaleFactor: 1,
  })));
  handle('window:print', win => new Promise((resolve, reject) => {
    win.webContents.print({ silent: false }, (ok, reason) => {
      if (ok || /cancel/i.test(reason ?? '')) resolve();
      else reject(new Error(reason || 'Printing failed.'));
    });
  }));
  handle('plugin:clipboard-manager|read_text', () => clipboard.readText() || null);
  handle('read_clipboard_html', () => clipboard.readHTML() || null);
  handle('opener:openUrl', async (_win, { url }) => {
    if (typeof url !== 'string' || url.length > 4096) throw new Error('Invalid external link');
    const target = new URL(url);
    if (!['http:', 'https:', 'mailto:'].includes(target.protocol)) throw new Error('Unsupported external link');
    await shell.openExternal(target.href);
  });
  handle('system_font_for_text', (_win, request) => systemFontForText(request));
  const panelFor = (owner, id) => [...panels].find(([, panel]) => panel.owner === owner && panel.id === id)?.[0];
  handle('focus_panel_window', (win, { id }) => bringForward(panelFor(win, id)));
  handle('panel_window_opened', (win, { id, frame, content }) => {
    const panel = panelFor(win, id);
    if (!panel) return false;
    if (frame && ['left', 'top', 'width', 'height'].every(key => Number.isFinite(frame[key]))) {
      const bounds = onScreen({ x: frame.left, y: frame.top, width: frame.width, height: frame.height },
        { width: 240, height: 180 });
      if (content) panel.setContentBounds(bounds);
      else panel.setBounds(bounds);
    }
    return true;
  });
  handle('panel_window_frames', win => [...panels].filter(([, panel]) => panel.owner === win)
    .map(([child, { id }]) => {
      const { x: left, y: top, width, height } = child.getBounds();
      return { id, left, top, width, height };
    }));
  handle('panel_window_log', () => undefined);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('open-file', (event, filename) => {
    event.preventDefault();
    if (openable.has(path.extname(filename).toLowerCase())) void openFile(filename);
  });
  app.on('second-instance', (_event, argv, workingDirectory) => {
    const files = argvFiles(argv, workingDirectory);
    if (files.length) files.forEach(filename => { void openFile(filename); });
    else if (ready && !bringForward(editors.keys().next().value)) createEditor();
  });
  launchFiles.push(...argvFiles(process.argv, process.cwd()));
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' || quitting) app.quit();
  });
  app.on('before-quit', () => { quitting = true; });
  app.on('activate', () => {
    if (ready && !editors.size && !quitting) createEditor();
  });
  app.on('will-quit', () => { storage?.close?.(); });
  app.whenReady().then(async () => {
    const browserSession = session.defaultSession;
    browserSession.setPermissionCheckHandler(() => false);
    browserSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    browserSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*', 'file://*/*'] },
      (_details, callback) => callback({ cancel: true }));
    storage = await registerStorage(handle, { importLegacy: !testProfile });
    protocol.handle('app', serveRenderer);
    registerWindowOperations();
    registerSpeech(handle);
    placement = await readPlacement();
    ready = true;
    if (launchFiles.length) {
      for (const filename of new Set(launchFiles.splice(0))) await openFile(filename);
    }
    if (!editors.size) createEditor();
  }).catch(error => {
    console.error(error);
    dialog.showErrorBox('OpenDraft', 'OpenDraft could not start. See the application log for details.');
    app.exit(1);
  });
}
