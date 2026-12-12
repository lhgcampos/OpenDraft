function registerWindowsIpc(handle, {
  editors, panels, createEditor, bringForward, rebuildMenu, setMenuLanguage, onScreen, screen, nativeTheme,
}) {
  function closeApproved(win) {
    if (win.isDestroyed()) return;
    editors.get(win).allowClose = true;
    win.close();
  }

  handle('window:setTitle', (win, { title }) => {
    win.setTitle(typeof title === 'string' && title.trim() ? title.slice(0, 512) : 'OpenDraft');
    rebuildMenu();
  });
  handle('window:setMenuLanguage', (_win, { lang }) => {
    setMenuLanguage(lang);
    rebuildMenu();
  });
  handle('window:create', win => { createEditor({ origin: win }); });
  handle('window:list', () => [...editors].map(([win, { label }]) => ({ label, title: win.getTitle() })));
  handle('window:focus', (_win, { label }) => {
    const result = [...editors].find(([, entry]) => entry.label === label);
    if (!bringForward(result?.[0])) throw new Error('That window has since been closed.');
  });
  handle('document:takeOpenedFile', win => {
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
  handle('window:closeApproved', win => { setImmediate(() => closeApproved(win)); });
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
  const panelFor = (owner, id) => [...panels].find(([, panel]) => panel.owner === owner && panel.id === id)?.[0];
  handle('panel:focus', (win, { id }) => bringForward(panelFor(win, id)));
  handle('panel:place', (win, { id, frame, content }) => {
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
  handle('panel:listFrames', win => [...panels].filter(([, panel]) => panel.owner === win)
    .map(([child, { id }]) => {
      const { x: left, y: top, width, height } = child.getBounds();
      return { id, left, top, width, height };
    }));
}

module.exports = { registerWindowsIpc };
