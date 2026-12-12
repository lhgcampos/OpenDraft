const path = require('node:path');
const labels = require('./shared/desktop_menu_labels.json');

const supportedExtensions = new Set([
  '.fdx', '.fountain', '.fadein', '.highland', '.wdz', '.celtx', '.osf',
  '.odraft', '.pdf', '.txt', '.docx', '.wdt', '.rtf',
]);

function createDesktopShellRuntime({ app, BrowserWindow, dialog, Menu, navigation, windows, entry, authorizeOpenPath }) {
  const editors = new Map();
  const panels = new Map();
  let nextWindow = 2;
  let closeSequence = 0;
  let menuLanguage = 'en';

  function bringForward(window) {
    if (!window || window.isDestroyed()) return false;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    return true;
  }

  function setMenuLanguage(language) {
    menuLanguage = typeof language === 'string' && Object.hasOwn(labels, language) ? language : 'en';
  }

  function rebuildMenu() {
    if (process.platform !== 'darwin') {
      Menu.setApplicationMenu(null);
      return;
    }
    const dictionary = labels[menuLanguage];
    const role = (name, key) => ({ role: name, label: dictionary[key] });
    const separator = { type: 'separator' };
    const editorItems = [...editors.keys()].map(window => ({
      label: window.getTitle(), click: () => bringForward(window),
    }));
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: 'OpenDraft', submenu: [
        role('about', 'about'), separator, role('services', 'services'), separator,
        role('hide', 'hide'), role('hideOthers', 'hide_others'), role('unhide', 'show_all'),
        separator, role('quit', 'quit'),
      ] },
      { label: dictionary.edit, submenu: [
        role('undo', 'undo'), role('redo', 'redo'), separator, role('cut', 'cut'),
        role('copy', 'copy'), role('paste', 'paste'), role('selectAll', 'select_all'),
      ] },
      { label: dictionary.window, submenu: [
        role('minimize', 'minimize'), role('zoom', 'zoom'), separator,
        role('close', 'close_window'), ...(editorItems.length ? [separator, ...editorItems] : []),
      ] },
    ]));
  }

  function attachPanelWindows(window) {
    window.webContents.setWindowOpenHandler(({ url, frameName }) => {
      if (url !== 'about:blank' || !/^opendraft-panel-[a-z0-9]{1,16}-[0-9]{1,8}$/.test(frameName)) {
        return { action: 'deny' };
      }
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          parent: window,
          webPreferences: {
            // The editor renders its panel into the blank document. Chromium
            // drops the opener when the processes use different sandbox modes.
            preload: undefined, sandbox: false, contextIsolation: true,
            nodeIntegration: false, webviewTag: false, devTools: !app.isPackaged,
          },
        },
      };
    });
    window.webContents.on('did-create-window', (child, { frameName }) => {
      panels.set(child, { owner: window, id: frameName.slice('opendraft-panel-'.length) });
      navigation.attachToWebContents(child.webContents);
      child.once('closed', () => panels.delete(child));
    });
  }

  function attachCloseRequest(window, state) {
    function resetWatch() {
      clearTimeout(state.pending?.timeout);
      state.pending = null;
      state.watchClose = false;
    }

    window.on('close', event => {
      if (!state.watchClose || state.allowClose) {
        state.allowClose = false;
        return;
      }
      event.preventDefault();
      if (state.pending) return;
      const id = ++closeSequence;
      const timeout = setTimeout(() => { state.pending = null; }, 10_000);
      state.pending = { id, timeout };
      window.webContents.send('window:closeRequested', { id });
    });
    window.once('closed', resetWatch);
    window.webContents.on('render-process-gone', resetWatch);
    window.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
      if (isMainFrame && !isSameDocument) resetWatch();
    });
  }

  function createEditor({ origin, filename } = {}) {
    const label = editors.size ? 'main-' + nextWindow++ : 'main';
    const window = windows.createWindowWithPersist(label, {
      minWidth: 800, minHeight: 600, title: 'OpenDraft', show: false,
      autoHideMenuBar: true, backgroundColor: '#17191d',
      icon: path.resolve(__dirname, '../resources/icons/opendraft.png'),
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        additionalArguments: ['--opendraft-label=' + label],
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: false,
        webSecurity: true,
        webviewTag: false,
        spellcheck: false,
        enableBlinkFeatures: 'LangAttributeAwareFormControlUI',
        devTools: !app.isPackaged,
      },
    }, origin);
    const state = { label, filename, watchClose: false, allowClose: false, pending: null };
    editors.set(window, state);
    navigation.attachToWebContents(window.webContents);
    attachPanelWindows(window);
    attachCloseRequest(window, state);
    window.once('closed', () => {
      editors.delete(window);
      rebuildMenu();
    });
    window.once('ready-to-show', () => {
      if (process.env.OPENDRAFT_BACKGROUND === '1') window.showInactive();
      else window.show();
    });
    window.on('focus', rebuildMenu);
    void window.loadFile(entry).catch(error => {
      console.error('Could not load OpenDraft:', error.message);
      window.destroy();
      app.exit(1);
    });
    rebuildMenu();
    return window;
  }

  function isScreenplayPath(filename) {
    return typeof filename === 'string' && supportedExtensions.has(path.extname(filename).toLowerCase());
  }

  function filesFromArgs(argv, workingDirectory) {
    return argv.slice(app.isPackaged ? 1 : 2)
      .filter(value => !value.startsWith('-') && isScreenplayPath(value))
      .map(value => path.resolve(workingDirectory, value));
  }

  async function openFile(filename) {
    try {
      const approved = await authorizeOpenPath(filename);
      createEditor({ origin: BrowserWindow.getFocusedWindow() ?? editors.keys().next().value, filename: approved });
      app.addRecentDocument(approved);
    } catch (error) {
      console.error('Cannot open selected file:', error.message);
      dialog.showErrorBox('OpenDraft', 'The selected screenplay could not be opened.');
    }
  }

  return {
    editors, panels, createEditor, bringForward, rebuildMenu,
    setMenuLanguage, filesFromArgs, isScreenplayPath, openFile,
  };
}

module.exports = { createDesktopShellRuntime };
