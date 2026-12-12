const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, protocol, screen,
  session, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const { createDesktopShellRuntime } = require('./desktop_shell_runtime');
const { createMainWindowStateApi } = require('./main_window_state');
const { createWindowNavigationPolicy } = require('./window_navigation_policy');
const { createLegacyProfileImport } = require('./legacy_profile_import');
const { createIpcRegistrar } = require('./ipc/register_ipc');
const { registerAppIpc } = require('./ipc/app/register_app_ipc');
const { registerFilesIpc } = require('./ipc/files/register_files_ipc');
const { registerWindowsIpc } = require('./ipc/windows/register_windows_ipc');

app.setName('OpenDraft');
const profileOverride = process.env.OPENDRAFT_TEST_PROFILE;
if (profileOverride && path.isAbsolute(profileOverride)) app.setPath('userData', profileOverride);
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-component-extensions-with-background-pages');
app.commandLine.appendSwitch('no-pings');

const entry = path.join(__dirname, 'index.html');
const legacyProfile = createLegacyProfileImport({ BrowserWindow, protocol, profile: app.getPath('userData'), entry });
const schemes = [{ scheme: 'opendraft-asset', privileges: {
  standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true,
} }];
if (legacyProfile.shouldImport) schemes.push({ scheme: 'app', privileges: { standard: true, secure: true } });
protocol.registerSchemesAsPrivileged(schemes);

const windows = createMainWindowStateApi({ app, BrowserWindow, screen });
const navigation = createWindowNavigationPolicy(entry);
let files;
const desktop = createDesktopShellRuntime({
  app, BrowserWindow, dialog, Menu, windows, navigation, entry,
  authorizeOpenPath: filename => files.authorizeOpenPath(filename),
});
const register = createIpcRegistrar({
  ipcMain, BrowserWindow,
  isTrustedWindow: window => desktop.editors.has(window),
  isTrustedUrl: navigation.isEditorUrl,
});

const queuedFiles = desktop.filesFromArgs(process.argv, process.cwd());
let ready = false;
let quitting = false;

async function serveAsset(request) {
  const url = new URL(request.url);
  if (url.protocol !== 'opendraft-asset:' || url.hostname !== 'local' || url.port ||
      url.username || url.password || url.pathname !== '/') {
    return new Response(null, { status: 403 });
  }
  const response = await files.serveAsset(request);
  const headers = new Headers(response.headers);
  headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(response.body, { status: response.status, headers });
}

async function installSessionPolicy(browserSession) {
  const generated = await fs.realpath(path.join(__dirname, 'generated'));
  const editor = await fs.realpath(entry);
  browserSession.setPermissionCheckHandler(() => false);
  browserSession.setPermissionRequestHandler((_contents, _permission, complete) => complete(false));
  browserSession.webRequest.onBeforeRequest({
    urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*', 'file://*/*'],
  }, async (details, complete) => {
    if (!details.url.startsWith('file:') || legacyProfile.blocksScript(details)) {
      complete({ cancel: true });
      return;
    }
    let allowed = false;
    try {
      const filename = await fs.realpath(fileURLToPath(details.url));
      const relative = path.relative(generated, filename);
      allowed = filename === editor ||
        (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep));
    } catch {
      // Missing or malformed local URL.
    }
    complete({ cancel: !allowed });
  });
}

function openOrQueue(filename) {
  if (ready) void desktop.openFile(filename);
  else queuedFiles.push(filename);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('open-file', (event, filename) => {
    event.preventDefault();
    if (desktop.isScreenplayPath(filename)) openOrQueue(filename);
  });
  app.on('second-instance', (_event, argv, workingDirectory) => {
    const paths = desktop.filesFromArgs(argv, workingDirectory);
    if (paths.length) paths.forEach(openOrQueue);
    else if (ready && !desktop.bringForward(desktop.editors.keys().next().value)) desktop.createEditor();
  });
  app.on('window-all-closed', () => {
    if (ready && (process.platform !== 'darwin' || quitting)) app.quit();
  });
  app.on('before-quit', () => { quitting = true; });
  app.on('activate', () => {
    if (ready && !desktop.editors.size && !quitting) desktop.createEditor();
  });

  app.whenReady().then(async () => {
    await installSessionPolicy(session.defaultSession);
    const { registerLibraryIpc } = require('./data/register_library_ipc');
    const store = await registerLibraryIpc(register, { app, importLegacy: !profileOverride });
    files = await registerFilesIpc(register);
    protocol.handle('opendraft-asset', serveAsset);
    registerAppIpc(register, { app, clipboard, shell });
    registerWindowsIpc(register, { ...desktop, onScreen: windows.fitToDisplay, screen, nativeTheme });
    await legacyProfile.run(store).catch(error => console.error('Could not finish importing the previous profile:', error.message));
    await windows.loadWindowState();
    ready = true;
    for (const filename of new Set(queuedFiles.splice(0))) await desktop.openFile(filename);
    if (!desktop.editors.size) desktop.createEditor();
  }).catch(error => {
    console.error(error);
    dialog.showErrorBox('OpenDraft', 'OpenDraft could not start. See the application log for details.');
    app.exit(1);
  });
}
