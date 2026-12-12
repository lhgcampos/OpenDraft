const { registerSpeechIpc, systemFontForText } = require('./system_services');

function registerAppIpc(handle, { app, clipboard, shell }) {
  handle('app:getVersion', () => app.getVersion());
  handle('clipboard:readText', () => clipboard.readText() || null);
  handle('clipboard:readHtml', () => clipboard.readHTML() || null);
  handle('app:openExternal', async (_window, { url }) => {
    if (typeof url !== 'string' || url.length > 4096) throw new Error('Invalid external link');
    const target = new URL(url);
    if (!['http:', 'https:', 'mailto:'].includes(target.protocol)) throw new Error('Unsupported external link');
    await shell.openExternal(target.href);
  });
  handle('font:findForText', (_window, payload) => systemFontForText(payload));
  registerSpeechIpc(handle);
}

module.exports = { registerAppIpc };
