const windowsInvokeChannels = Object.freeze([
  'window:setTitle', 'window:setMenuLanguage', 'window:create', 'window:list', 'window:focus',
  'document:takeOpenedFile', 'window:setFullscreen', 'window:setTheme', 'window:watchClose',
  'window:closeResponse', 'window:closeApproved', 'window:innerPosition', 'window:outerPosition',
  'window:outerSize', 'window:scaleFactor', 'window:availableMonitors', 'window:print',
  'panel:focus', 'panel:place', 'panel:listFrames',
]);

const windowsEventChannels = Object.freeze(['window:closeRequested']);

function createWindowsBridge({ safeInvoke, safeOn }) {
  return {
    setWindowTitle: payload => safeInvoke('window:setTitle', payload),
    setMenuLanguage: payload => safeInvoke('window:setMenuLanguage', payload),
    createEditorWindow: () => safeInvoke('window:create'),
    listEditorWindows: () => safeInvoke('window:list'),
    focusEditorWindow: payload => safeInvoke('window:focus', payload),
    takeOpenedDocument: () => safeInvoke('document:takeOpenedFile'),
    setWindowFullscreen: payload => safeInvoke('window:setFullscreen', payload),
    setWindowTheme: payload => safeInvoke('window:setTheme', payload),
    watchWindowClose: payload => safeInvoke('window:watchClose', payload),
    respondWindowClose: payload => safeInvoke('window:closeResponse', payload),
    closeEditorWindow: () => safeInvoke('window:closeApproved'),
    getWindowInnerPosition: () => safeInvoke('window:innerPosition'),
    getWindowOuterPosition: () => safeInvoke('window:outerPosition'),
    getWindowOuterSize: () => safeInvoke('window:outerSize'),
    getWindowScaleFactor: () => safeInvoke('window:scaleFactor'),
    listMonitors: () => safeInvoke('window:availableMonitors'),
    printWindow: () => safeInvoke('window:print'),
    focusPanelWindow: payload => safeInvoke('panel:focus', payload),
    placePanelWindow: payload => safeInvoke('panel:place', payload),
    listPanelFrames: () => safeInvoke('panel:listFrames'),
    onWindowCloseRequested: callback => safeOn('window:closeRequested', callback),
  };
}

module.exports = { windowsInvokeChannels, windowsEventChannels, createWindowsBridge };
