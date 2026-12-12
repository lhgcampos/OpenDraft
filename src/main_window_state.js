const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

function createMainWindowStateApi({ app, BrowserWindow, screen }) {
  const stateFile = path.join(app.getPath('userData'), 'window-placement.json');
  let placement = null;
  let writes = Promise.resolve();

  async function loadWindowState() {
    try {
      const value = JSON.parse(await fs.readFile(stateFile, 'utf8'));
      if (['x', 'y', 'width', 'height'].every(key => Number.isSafeInteger(value?.[key]))) placement = value;
    } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) console.warn('Could not read window position:', error.message);
    }
  }

  function fitToDisplay(bounds, minimum = { width: 800, height: 600 }) {
    const { workArea } = bounds ? screen.getDisplayMatching(bounds) : screen.getPrimaryDisplay();
    const width = Math.min(workArea.width, Math.max(minimum.width, bounds?.width ?? 1280));
    const height = Math.min(workArea.height, Math.max(minimum.height, bounds?.height ?? 800));
    const x = Math.min(Math.max(workArea.x, bounds?.x ?? workArea.x + (workArea.width - width) / 2),
      workArea.x + workArea.width - width);
    const y = Math.min(Math.max(workArea.y, bounds?.y ?? workArea.y + (workArea.height - height) / 2),
      workArea.y + workArea.height - height);
    return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
  }

  function remember(window) {
    placement = window.getNormalBounds();
    const contents = JSON.stringify(placement);
    writes = writes.then(async () => {
      const staging = stateFile + '.' + randomUUID() + '.tmp';
      try {
        await fs.writeFile(staging, contents, { mode: 0o600 });
        await fs.rename(staging, stateFile);
      } finally {
        await fs.rm(staging, { force: true });
      }
    }).catch(error => console.warn('Could not save window position:', error.message));
  }

  function createWindowWithPersist(label, options, origin) {
    const parent = origin?.getNormalBounds();
    const bounds = parent ? { ...parent, x: parent.x + 30, y: parent.y + 30 } : placement;
    const window = new BrowserWindow({ ...fitToDisplay(bounds), ...options });
    if (label === 'main') {
      window.on('resized', () => remember(window));
      window.on('moved', () => remember(window));
    }
    return window;
  }

  return { loadWindowState, createWindowWithPersist, fitToDisplay };
}

module.exports = { createMainWindowStateApi };
