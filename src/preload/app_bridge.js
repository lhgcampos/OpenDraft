const appInvokeChannels = Object.freeze([
  'app:getVersion', 'app:openExternal',
  'clipboard:readText', 'clipboard:readHtml',
  'font:findForText',
  'speech:listVoices', 'speech:poll', 'speech:stop', 'speech:speak',
]);

function createAppBridge({ safeInvoke }) {
  return {
    getAppVersion: () => safeInvoke('app:getVersion'),
    openExternalUrl: payload => safeInvoke('app:openExternal', payload),
    readClipboardText: () => safeInvoke('clipboard:readText'),
    readClipboardHtml: () => safeInvoke('clipboard:readHtml'),
    findSystemFont: payload => safeInvoke('font:findForText', payload),
    listSystemVoices: () => safeInvoke('speech:listVoices'),
    pollSpeech: () => safeInvoke('speech:poll'),
    stopSpeech: () => safeInvoke('speech:stop'),
    speak: payload => safeInvoke('speech:speak', payload),
  };
}

module.exports = { appInvokeChannels, createAppBridge };
